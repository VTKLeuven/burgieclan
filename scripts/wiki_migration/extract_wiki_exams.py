#!/usr/bin/env python3
"""Extract raw exam-reconstruction sections from the legacy VTK MediaWiki dump.

Unlike `extract_wiki_comments.py` (which flattened nested lists, stripped <math> and
[[File:...]] images, and merged January/June/August of the same academic year into one
comment), this script preserves the full MediaWiki structure:

  - Exact heading hierarchy (session year, ExamPeriod, sitting date/reeks, part heading)
  - Nested lists (`#` / `##`, `*` / `**`) and inline formatting (`'''`, `''`, `<math>`)
  - Inline image references (`[[File:...]]`) linked to `wiki_documents_final_import_plan.json`
    and `wiki_db_images.json`
  - Unreferenced dated exam image documents from `wiki_documents_final_import_plan.json`
  - Period inference (Option 1): explicit heading -> explicit body -> course semester +
    revision first-seen date -> genuinely ambiguous (`unknown`)

Stage 1 output (`migration_data/wiki_exams_extracted.json`) feeds into:
  - Deterministic parser for clean single-period structured sections
  - Local 33B MoE Qwen 4 line-index segmentator for messy/ambiguous/multi-sitting/meta sections

Usage:
    python3 scripts/wiki_migration/extract_wiki_exams.py
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
import urllib.parse
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
import extract_wiki_comments as ewc  # noqa: E402

REPO_ROOT = SCRIPT_DIR.parents[1]
DATA_DIR = REPO_ROOT / "migration_data"
RAW_DIR = DATA_DIR / "raw"

COURSES_SEMESTERS_FILE = DATA_DIR / "course_semesters_fixed.json"
WIKI_DOCS_PLAN_FILE = DATA_DIR / "wiki_documents_final_import_plan.json"
WIKI_DB_IMAGES_FILE = RAW_DIR / "wiki_db_images.json"
WIKI_FILE_SHA256_FILE = RAW_DIR / "wiki_file_sha256.json"
COMMENTS_IMPORT_FILE = DATA_DIR / "wiki_comments_import.json"

OUT_EXTRACTED = DATA_DIR / "wiki_exams_extracted.json"
OUT_REPORT = DATA_DIR / "wiki_exams_extract_report.json"

IMAGE_EXTS = {"png", "jpg", "jpeg", "webp", "gif", "svg"}
MAX_SITTING_LABEL = 40

# --------------------------------------------------------------------------------------
# Period & sitting detection
# --------------------------------------------------------------------------------------

MONTH_TO_PERIOD = {
    12: "january",
    1: "january",
    2: "january",
    5: "june",
    6: "june",
    7: "june",
    8: "august",
    9: "august",
}

MONTH_NAME_TO_NUM = {
    "januari": 1, "january": 1, "jan": 1,
    "februari": 2, "february": 2, "feb": 2,
    "maart": 3, "march": 3, "mrt": 3, "mar": 3,
    "april": 4, "apr": 4,
    "mei": 5, "may": 5,
    "juni": 6, "june": 6, "jun": 6,
    "juli": 7, "july": 7, "jul": 7,
    "augustus": 8, "august": 8, "aug": 8,
    "september": 9, "sept": 9, "sep": 9,
    "oktober": 10, "october": 10, "okt": 10, "oct": 10,
    "november": 11, "nov": 11,
    "december": 12, "dec": 12,
}
_MONTH_ALT = "|".join(sorted(MONTH_NAME_TO_NUM, key=len, reverse=True))

RESIT_RE = re.compile(
    r"\b(?:herexamen\w*|resits?|retakes?|tweede\s+zit|derde\s+zit|"
    r"2(?:e|de|nd)\s+zit|3(?:e|de|rd)\s+zit|september\s*zit)\b",
    re.IGNORECASE,
)
FIRST_ZIT_RE = re.compile(
    r"\b(?:eerste\s+zit|1(?:e|ste|st)\s+zit|first\s+(?:exam\s+)?session)\b",
    re.IGNORECASE,
)

# Explicit month name with word boundary (avoid "may" as English modal verb unless paired with day/year!)
MONTH_WITH_DATE_OR_STRONG_RE = re.compile(
    rf"(?:"
    rf"\b(\d{{1,2}})(?:st|nd|rd|th)?\s+({_MONTH_ALT})\b"
    rf"|\b({_MONTH_ALT})\s+(\d{{1,2}})(?:st|nd|rd|th)?\b"
    rf"|\b({_MONTH_ALT})\s*,?\s*(20\d{{2}}|'\d{{2}})\b"
    rf"|\b(januari|january|februari|february|juni|june|juli|july|augustus|august|september|december)\b"
    rf")",
    re.IGNORECASE,
)

# Numeric dates: DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY, DD/MM/YY, YYYY-MM-DD
NUM_DATE_DMY_RE = re.compile(
    r"(?<!\d)(\d{1,2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(20\d{2}|\d{2})(?!\d)"
)
NUM_DATE_YMD_RE = re.compile(
    r"(?<!\d)(20\d{2})\s*[/.\-]\s*(\d{1,2})\s*[/.\-]\s*(\d{1,2})(?!\d)"
)
# Short DD/MM date (only when clearly a date, not grades like 15/20 or fractions)
NUM_DATE_DM_RE = re.compile(
    r"(?<!\d)(\d{1,2})/(\d{1,2})(?![/\d])"
)

SPECIFIC_DAY_HEADING_RE = re.compile(
    rf"(?:"
    rf"\b\d{{1,2}}(?:st|nd|rd|th)?\s+(?:{_MONTH_ALT})\b"
    rf"|\b(?:{_MONTH_ALT})\s+\d{{1,2}}(?:st|nd|rd|th)?\b"
    rf"|\b\d{{1,2}}[/.\-]\d{{1,2}}(?:[/.\-](?:20)?\d{{2}})?\b"
    rf"|\b20\d{{2}}[/.\-]\d{{1,2}}[/.\-]\d{{1,2}}\b"
    rf"|\b(?:maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|"
    rf"monday|tuesday|wednesday|thursday|friday|saturday)\b"
    rf"|\b(?:voormiddag|namiddag|morning|afternoon|vm|nm|am|pm|\d{{1,2}}[uh:]\d{{2}})\b"
    rf"|\b(?:reeks|groep|group|sessie|session|shift|slot|variant|versie|kleur)\s*[A-Z0-9]+\b"
    rf"|\b(?:rode|witte|gele|blauwe|groene)\s+vragen\b"
    rf")",
    re.IGNORECASE,
)

SINGLE_QUESTION_HEADING_RE = re.compile(
    r"^\s*(?:vraag|question|oefening|exercise|opgave|probleem|problem|q)\s*\d+",
    re.IGNORECASE,
)

TOPIC_PART_HEADING_RE = re.compile(
    r"^\s*(?:theorie|theory|oefeningen?|exercises?|open\s+vragen?|meerkeuze\w*|mcq|"
    r"multiple\s*choice|mondeling|schriftelijk|oral|written|deel\s*\d+|part\s*\d+|"
    r"hoofdstuk|chapter|prof\.?\s+\w+|algemeen|general|opmerkingen|notes?)\b",
    re.IGNORECASE,
)

# Inline sitting/reeks markers inside raw body text
INLINE_SITTING_RE = re.compile(
    rf"(?m)^[ \t]*(?:'{{2,3}})?\s*(?:"
    rf"\d{{1,2}}[/.\-]\d{{1,2}}(?:[/.\-](?:20)?\d{{2}})?\b"
    rf"|\d{{1,2}}(?:st|nd|rd|th)?\s+(?:{_MONTH_ALT})\b"
    rf"|(?:maandag|dinsdag|woensdag|donderdag|vrijdag|zaterdag|"
    rf"monday|tuesday|wednesday|thursday|friday|saturday)\b"
    rf"|(?:reeks|groep|group|sessie|session|voormiddag|namiddag|morning|afternoon)\b"
    rf"|\((?:de\s+)?(?:rode|witte|gele|blauwe|groene)\s+vragen\)"
    rf"|(?:rode|witte|gele|blauwe|groene|groen|rood|wit|geel|blauw)\s*:?"
    rf")",
    re.IGNORECASE,
)

# Meta-commentary / noise cues (things that might belong in Cat 7 or be skipped)
META_CUE_RE = re.compile(
    r"\b(?:gesloten\s+boek|open\s+boek|closed[\s\-]book|open[\s\-]book|"
    r"niet\s+representatief|nieuwe\s+prof|vorige\s+prof|oude\s+vtk\s+vakwiki|"
    r"write\s+them\s+in\s+english|geen\s+examen|zie\s+bestanden|onder\s+\"?bestanden\"?|"
    r"voorbeeld\s*examen\s+onderaan|check\s+the\s+wiki\s+of|wina|"
    r"te\s+vinden\s+onder|at\s+the\s+bottom|see\s+['\"][^'\"]+\.pdf|"
    r"niet\s+direct\s+recente\s+examens|same\s+as\s+\d|gelijkaardig\s+aan|"
    r"puntenverdeling|mondeling\s+met\s+schriftelijke|tijd\s+genoeg)\b",
    re.IGNORECASE,
)

WIKI_FILE_RE = re.compile(
    r"\[\[(?:File|Bestand|Image|Afbeelding):([^\]|]+)(?:\|([^\]]*))?\]\]",
    re.IGNORECASE,
)


def extract_periods_from_text(text: str, semesters: list[str] | None = None) -> set[str]:
    """Return every ExamPeriod explicitly named in `text`."""
    periods: set[str] = set()
    if not text:
        return periods

    if RESIT_RE.search(text):
        periods.add("august")

    for m in MONTH_WITH_DATE_OR_STRONG_RE.finditer(text):
        month_str = (m.group(2) or m.group(3) or m.group(5) or m.group(7) or "").lower()
        mnum = MONTH_NAME_TO_NUM.get(month_str)
        if mnum in MONTH_TO_PERIOD:
            periods.add(MONTH_TO_PERIOD[mnum])

    # Mask grades/academic-year-like tokens before numeric date parsing
    probe = re.sub(r"\b20\d{2}\s*[-–]\s*20\d{2}\b", " ", text)
    probe = re.sub(r"\b(?:[01]?\d|20)\s*/\s*20\b", " ", probe)

    for m in NUM_DATE_YMD_RE.finditer(probe):
        mo, dy = int(m.group(2)), int(m.group(3))
        if 1 <= mo <= 12 and 1 <= dy <= 31 and mo in MONTH_TO_PERIOD:
            periods.add(MONTH_TO_PERIOD[mo])

    for m in NUM_DATE_DMY_RE.finditer(probe):
        dy, mo, yr = int(m.group(1)), int(m.group(2)), int(m.group(3))
        if yr < 100:
            yr += 2000
        if 2003 <= yr <= 2027 and 1 <= dy <= 31 and 1 <= mo <= 12 and mo in MONTH_TO_PERIOD:
            periods.add(MONTH_TO_PERIOD[mo])

    for m in NUM_DATE_DM_RE.finditer(probe):
        # Skip if part of a longer DD/MM/YY(YY) date (avoid matching "01/09" inside "19/01/09")
        if m.start() > 0 and probe[m.start() - 1] in "/.-":
            continue
        dy, mo = int(m.group(1)), int(m.group(2))
        # Only accept unambiguous exam dates (month in exam windows, day 1-31, not year-like 18/19)
        if 1 <= dy <= 31 and mo in MONTH_TO_PERIOD and not (dy >= 10 and mo == dy + 1):
            periods.add(MONTH_TO_PERIOD[mo])

    if not periods and FIRST_ZIT_RE.search(text) and semesters:
        sem_p = period_from_semesters(semesters)
        if sem_p:
            periods.add(sem_p)

    return periods


def period_from_semesters(semesters: list[str]) -> str | None:
    norm = {s.strip().lower() for s in semesters if s and s.strip()}
    has_1 = any("1" in s for s in norm)
    has_2 = any("2" in s for s in norm)
    if has_1 and not has_2:
        return "january"
    if has_2 and not has_1:
        return "june"
    return None


def period_from_revision_dt(dt_str: str | None) -> str | None:
    """Infer exam period from an exact MediaWiki first-seen revision timestamp."""
    if not dt_str:
        return None
    try:
        dt = datetime.strptime(dt_str[:19], "%Y-%m-%d %H:%M:%S")
    except ValueError:
        return None
    m, d = dt.month, dt.day
    # Exam windows (+ ~3 weeks after each period when students post reconstructions)
    if (m == 12 and d >= 15) or m == 1 or (m == 2 and d <= 25):
        return "january"
    if (m == 5 and d >= 20) or m == 6 or (m == 7 and d <= 20):
        return "june"
    if (m == 8 and d >= 10) or (m == 9 and d <= 30):
        return "august"
    return None


def infer_period(
    heading: str,
    inherited_period: str | None,
    raw_body: str,
    semesters: list[str],
    first_seen_ts: str | None,
) -> tuple[str | None, str, set[str]]:
    """Return (period, source, all_body_periods)."""
    heading_periods = extract_periods_from_text(heading, semesters)
    body_periods = extract_periods_from_text(raw_body, semesters)

    if len(heading_periods) == 1:
        p = next(iter(heading_periods))
        return p, "explicit_heading", body_periods
    if len(heading_periods) > 1:
        return None, "ambiguous_heading_multi_period", heading_periods | body_periods

    if inherited_period:
        return inherited_period, "inherited_heading", body_periods

    if len(body_periods) == 1:
        return next(iter(body_periods)), "explicit_body", body_periods
    if len(body_periods) > 1:
        return None, "multi_period_in_body", body_periods

    # Option 1: course semester + wiki first-seen revision date
    sem_p = period_from_semesters(semesters)
    rev_p = period_from_revision_dt(first_seen_ts)

    if sem_p and rev_p:
        if rev_p == sem_p:
            return sem_p, "inferred_semester_and_revision", body_periods
        if rev_p == "august":
            # A revision written in Aug/Sep for a Sem 1/2 course is very likely a resit
            return "august", "inferred_resit_from_revision", body_periods
        # Revision written during the *other* regular exam period (e.g. student copied old exam
        # during the opposite semester, or course moved semester): prefer semester if single-sem
        return sem_p, "inferred_semester_revision_mismatch", body_periods

    if rev_p:
        return rev_p, "inferred_revision_only", body_periods
    if sem_p:
        return sem_p, "inferred_semester_only", body_periods

    return None, "unknown", body_periods


def extract_sitting_label(heading: str) -> str | None:
    """If `heading` names a specific exam sitting (day/time/reeks), return a clean <=40 char label."""
    h = re.sub(r"'{2,5}", "", heading).strip()
    h = re.sub(r"\s+", " ", h)
    # Strip generic leading words like "Examenvragen", "Exam", "Examen"
    cleaned = re.sub(
        r"^(?:examenvragen|exam\s+questions?|examen|exam|herexamen|resit)\s*[:\-–]?\s*",
        "",
        h,
        flags=re.IGNORECASE,
    ).strip()
    if not cleaned:
        return None
    if SINGLE_QUESTION_HEADING_RE.match(cleaned) or TOPIC_PART_HEADING_RE.match(cleaned):
        return None
    if not SPECIFIC_DAY_HEADING_RE.search(cleaned):
        return None
    return cleaned[:MAX_SITTING_LABEL].strip()


def classify_heading_role(heading: str, has_session_year: bool, sitting_label: str | None) -> str:
    if SINGLE_QUESTION_HEADING_RE.match(heading):
        return "single_question"
    if TOPIC_PART_HEADING_RE.match(heading) and not sitting_label and not has_session_year:
        return "topic_part"
    if sitting_label:
        return "sitting"
    if has_session_year:
        return "session"
    return "generic"


def normalize_wiki_filename(name: str) -> str:
    n = urllib.parse.unquote(name).strip().strip("\u200e\u200f")
    return n.replace(" ", "_").lower()


def load_image_indexes() -> tuple[dict[str, dict], dict[str, dict], dict[str, str]]:
    """Return (plan_by_norm_name, db_img_by_norm_name, sha_path_by_norm_name)."""
    plan = json.loads(WIKI_DOCS_PLAN_FILE.read_text())
    plan_by_raw: dict[str, dict] = {}
    for rec in plan.get("records", []):
        rf = rec.get("raw_filename") or ""
        if rf:
            plan_by_raw[normalize_wiki_filename(rf)] = rec
        for m in rec.get("members") or []:
            mrf = m.get("raw_filename") or ""
            if mrf:
                plan_by_raw[normalize_wiki_filename(mrf)] = rec

    db_imgs = json.loads(WIKI_DB_IMAGES_FILE.read_text())
    db_by_name: dict[str, dict] = {}
    for row in db_imgs.get("images", []):
        db_by_name[normalize_wiki_filename(row["img_name"])] = row

    sha_data = json.loads(WIKI_FILE_SHA256_FILE.read_text())
    sha_by_name: dict[str, str] = {}
    for remote_path in sha_data:
        fname = remote_path.rsplit("/", 1)[-1]
        sha_by_name[normalize_wiki_filename(fname)] = remote_path

    return plan_by_raw, db_by_name, sha_by_name


def extract_section_images(
    raw: str,
    plan_by_raw: dict[str, dict],
    db_by_name: dict[str, dict],
    sha_by_name: dict[str, str],
) -> list[dict[str, Any]]:
    images = []
    for m in WIKI_FILE_RE.finditer(raw):
        raw_name = urllib.parse.unquote(m.group(1)).strip().strip("\u200e\u200f")
        ext = raw_name.rsplit(".", 1)[-1].lower() if "." in raw_name else ""
        if ext not in IMAGE_EXTS:
            continue
        key = normalize_wiki_filename(raw_name)
        plan_rec = plan_by_raw.get(key)
        db_rec = db_by_name.get(key)
        remote_path = (
            (plan_rec.get("remote_path") if plan_rec else None)
            or sha_by_name.get(key)
        )
        images.append({
            "wiki_filename": raw_name,
            "norm_key": key,
            "ext": ext,
            "in_document_plan": plan_rec is not None,
            "document_seafile_file_id": plan_rec.get("seafile_file_id") if plan_rec else None,
            "document_s3_file_name": plan_rec.get("s3_file_name") if plan_rec else None,
            "document_course_id": plan_rec.get("course_id") if plan_rec else None,
            "wiki_db_img_name": db_rec.get("img_name") if db_rec else None,
            "wiki_remote_path": remote_path,
        })
    return images


def strip_boilerplate_lines(raw: str) -> str:
    """Lightly remove HTML comments, signatures, and known wiki template boilerplate while
    preserving MediaWiki structure."""
    text = re.sub(r"<!--.*?-->", "", raw, flags=re.DOTALL)
    # Remove MediaWiki signature stamps (r-numbers)
    text = re.sub(
        r"\s*\b\w+\s*\(talk\)\s*\d{1,2}:\d{2},\s*\d{1,2}\s+\w+\s+\d{4}\s*\([A-Z]{2,4}\)",
        "",
        text,
        flags=re.IGNORECASE,
    )
    # Remove scraper SQL artifacts if any
    text = re.sub(r";\s*INSERT INTO \w+ \([^)]*\) VALUES\s*", " ", text, flags=re.IGNORECASE)
    # Strip known VTK coursewiki template boilerplate lines
    cleaned_lines = []
    for line in text.splitlines():
        plain = re.sub(r"'{2,5}", "", line).strip()
        low = plain.lower()
        if (
            low.startswith("de vragen hieronder werden toegevoegd op het oude vtk")
            or low.startswith("the questions below have been originally added on the old vtk")
            or low in (
                "add new questions here.",
                "add new questions here",
                "nieuwe vragen hier toevoegen.",
                "nieuwe vragen hier toevoegen",
                "voeg hier nieuwe vragen toe.",
                "voeg hier nieuwe vragen toe",
                "please write them in english.",
                "please write them in english",
            )
        ):
            continue
        cleaned_lines.append(line)
    return "\n".join(cleaned_lines).strip()


def has_meaningful_content(raw: str) -> bool:
    """Check whether raw section holds real text, math, or an image (not just placeholders)."""
    if WIKI_FILE_RE.search(raw) or "<math" in raw.lower():
        return True
    cleaned = ewc.clean_wikitext(raw)
    if not cleaned or ewc.is_placeholder(cleaned):
        return False
    # Strip leading bare year/bullet-only noise
    body = ewc.strip_leading_year(cleaned)
    return len(body) >= 10


def assess_triage(
    sec: dict[str, Any],
    semesters: list[str],
) -> tuple[str, list[str]]:
    """Decide whether a section is `deterministic_clean`, `llm_needed`, or `special_skip`.

    Returns (bucket, reasons).
    """
    reasons: list[str] = []
    raw = sec["raw"]
    cleaned = sec["cleaned_preview"]

    # Special undated question bank subpage
    if sec["is_vragen_subpage"]:
        return "special_undated_bank", ["vragen_subpage_question_bank"]

    # Pure wiki template / empty / placeholder
    if not has_meaningful_content(raw):
        return "skip_empty_or_placeholder", ["empty_or_placeholder"]

    if not sec["academic_year"] or not sec["year_is_explicit"]:
        reasons.append(f"weak_year:{sec['year_source']}")

    if sec["period"] is None:
        reasons.append(f"missing_period:{sec['period_source']}")
    elif sec["period_source"] in (
        "ambiguous_heading_multi_period",
        "multi_period_in_body",
        "inferred_semester_revision_mismatch",
    ):
        reasons.append(f"uncertain_period:{sec['period_source']}")

    # Multiple different periods mentioned inside the raw body
    if len(sec["body_periods"]) > 1:
        reasons.append(f"multi_period_body:{sorted(sec['body_periods'])}")
    elif len(sec["body_periods"]) == 1 and sec["period"] and next(iter(sec["body_periods"])) != sec["period"]:
        reasons.append(f"body_period_differs:{next(iter(sec['body_periods']))}!={sec['period']}")

    # Short or meta-commentary candidates
    if len(cleaned) < 180:
        reasons.append("short_section")
    if META_CUE_RE.search(cleaned):
        reasons.append("meta_cue_present")

    # Inline sitting/reeks markers inside the body
    if INLINE_SITTING_RE.search(raw):
        reasons.append("inline_sitting_markers")

    # Check MediaWiki list cleanliness:
    # A clean deterministic section has top-level `#` or `*` items (or numbered `1.` items)
    # covering virtually all non-empty lines, with >= 2 top-level items (or single_question heading).
    lines = [ln for ln in raw.splitlines() if ln.strip()]
    wiki_list_lines = sum(1 for ln in lines if re.match(r"^[ \t]*[*#]+", ln))
    numbered_lines = sum(1 for ln in lines if re.match(r"^[ \t]*\d+[.):]\s+", ln))
    top_items = sum(
        1 for ln in lines
        if re.match(r"^[ \t]*(?:[*#](?![*#])|\d+[.):]\s+)", ln)
    )
    non_list_lines = len(lines) - max(wiki_list_lines, numbered_lines)

    if sec["heading_role"] == "single_question":
        # A heading like "==== Vraag 1 ====" is already one clean question block!
        pass
    else:
        if top_items < 2:
            reasons.append(f"few_list_items:{top_items}")
        if non_list_lines > 0 and non_list_lines / max(len(lines), 1) > 0.25:
            reasons.append(f"prose_ratio:{non_list_lines}/{len(lines)}")
        if len(raw) > 4000:
            reasons.append("long_section")
        if "{|" in raw:
            reasons.append("wiki_table")
        if re.search(r"^[ \t]*[*#]+;", raw, re.MULTILINE):
            reasons.append("wiki_def_list")
        # Route prose-mixed-with-list sections (e.g. MCQ stems followed by `* option A`) and
        # header-like top-level bullets (e.g. `* '''Theorie:'''`, `# Vraag 1:`) to Qwen so
        # options are grouped with their stem and headings are never turned into empty questions.
        has_mixed_prose = any(
            not re.match(r"^[ \t]*[*#]", ln)
            and not re.match(r"^[ \t]*\d+[.):]\s+", ln)
            and not re.fullmatch(r"'{3}[^']+?'{3}:?", ln.strip())
            for ln in lines
        )
        if has_mixed_prose:
            reasons.append("mixed_prose_and_list")
        header_bullet_re = re.compile(
            r"^[ \t]*[*#][ \t]*(?:'{2,3})?(?:"
            r"(?:theorie|theory|oefeningen?|exercises?|open\s+vragen?|meerkeuze\w*|mcq|"
            r"mondeling|schriftelijk|oral|written|deel\s*\d+|part\s*\d+|prof\.?\s+\w+|"
            r"vraag\s*\d+|question\s*\d+|opgave\s*\d+|algemeen|opmerkingen|algemene\s+info|"
            r"korte\s+vragen|lange\s+vragen|meerkeuzevragen|juist\s*/\s*fout)"
            r")(?:'{2,3})?[ \t]*:?[ \t]*(?:'{2,3})?[ \t]*$",
            re.IGNORECASE,
        )
        bold_colon_bullet_re = re.compile(r"^[ \t]*[*#][ \t]*'{3}[^']{1,60}'{3}[ \t]*:?[ \t]*$")
        if any(header_bullet_re.match(ln) or bold_colon_bullet_re.match(ln) for ln in lines):
            reasons.append("header_bullet_in_list")

    if reasons:
        return "llm_needed", reasons
    return "deterministic_clean", []


def main() -> None:
    pages, courses = ewc.load_cache()
    by_code = {c["code"].strip().upper(): c for c in courses}
    whole_aliases, year_aliases = ewc.load_aliases(by_code)
    for old, (new, _) in whole_aliases.items():
        by_code[old] = by_code[new]

    # Merge semester info from burgieclan_courses.json and course_semesters_fixed.json
    semesters_by_code: dict[str, list[str]] = {}
    for c in courses:
        code = c["code"].strip().upper()
        sems = c.get("semesters") or []
        if sems:
            semesters_by_code[code] = list(sems)
    if COURSES_SEMESTERS_FILE.exists():
        fixed_sems = json.loads(COURSES_SEMESTERS_FILE.read_text())
        for code, info in fixed_sems.items():
            c_up = code.strip().upper()
            if c_up not in semesters_by_code or not semesters_by_code[c_up]:
                sems = info.get("new_semesters") or info.get("old_semesters") or []
                if sems:
                    semesters_by_code[c_up] = list(sems)

    line_dates = (
        json.loads(ewc.LINE_DATES_CACHE.read_text())
        if ewc.LINE_DATES_CACHE.exists()
        else {}
    )
    plan_by_raw, db_by_name, sha_by_name = load_image_indexes()

    # Build fallback page -> course map from wiki_comments_import.json for the 9 code-less
    # wiki pages (e.g. Neural_Computing, 6G_Communication_Networks) that were manually mapped.
    comments_all = json.loads(COMMENTS_IMPORT_FILE.read_text()) if COMMENTS_IMPORT_FILE.exists() else []
    page_fallback_course: dict[str, dict[str, Any]] = {}
    by_id = {c["id"]: c for c in courses}
    for r in comments_all:
        sp = r.get("source_page")
        cid = r.get("course_id")
        if sp and cid in by_id and sp not in page_fallback_course:
            page_fallback_course[sp] = by_id[cid]

    sections: list[dict[str, Any]] = []
    stats = Counter()
    all_referenced_image_keys: set[str] = set()

    for page in pages:
        title = page.get("title") or ""
        wikitext = page.get("text") or ""
        course, how = ewc.match_course(title, by_code)
        if course is None:
            course = page_fallback_course.get(title)
            how = "comments_import_fallback" if course is not None else how
        if course is None:
            continue

        rev_dt = None
        ts = (page.get("timestamp") or "").strip()
        if ts:
            for fmt in ("%Y-%m-%d %H:%M:%S", "%Y%m%d%H%M%S"):
                try:
                    rev_dt = datetime.strptime(ts[:19] if "-" in ts else ts[:14], fmt)
                    break
                except ValueError:
                    continue
        if rev_dt is None:
            continue

        page_dates = line_dates.get(title, {})
        headings = list(ewc.HEADING_RE.finditer(wikitext))
        if not headings:
            continue

        is_vragen_subpage = bool(re.search(r"_(?:Vragen|Examenvragen)\b", title, re.IGNORECASE))
        # stack entries: (level, category, session_year, session_period, sitting_label, path)
        stack: list[tuple[int, int | None, str | None, str | None, str | None, str]] = (
            [(0, ewc.CAT_EXAM_QUESTIONS, None, None, None, "")] if is_vragen_subpage else []
        )

        # Also check pre-heading text on _Vragen subpage
        if is_vragen_subpage and headings and wikitext[:headings[0].start()].strip():
            stats["vragen_subpage_intro"] += 1

        for idx, h in enumerate(headings):
            level = len(h.group(1))
            heading = h.group(2).strip()
            if not re.search(r"\w", heading):
                continue
            start = h.end()
            end = headings[idx + 1].start() if idx + 1 < len(headings) else len(wikitext)
            raw_section = strip_boilerplate_lines(wikitext[start:end])

            while stack and stack[-1][0] >= level:
                stack.pop()
            inh_cat = stack[-1][1] if stack else None
            inh_year = stack[-1][2] if stack else None
            inh_period = stack[-1][3] if stack else None
            inh_sitting = stack[-1][4] if stack else None
            inh_path = stack[-1][5] if stack else ""

            cat = ewc.resolve_category(heading)
            heading_is_session = ewc.looks_like_session_heading(heading)
            sems_for_heading = semesters_by_code.get(course["code"].strip().upper(), [])
            heading_periods = extract_periods_from_text(heading, sems_for_heading)
            heading_period = next(iter(heading_periods)) if len(heading_periods) == 1 else None

            if cat is not None:
                if cat == ewc.CAT_EXAM_FEEDBACK and heading_is_session:
                    cat = ewc.CAT_EXAM_QUESTIONS
                cur_cat = cat
                session_year = ewc.extract_year(heading)[0] if heading_is_session else None
                session_period = heading_period if heading_is_session else None
            elif heading_is_session:
                cur_cat = (
                    ewc.CAT_EXAM_QUESTIONS
                    if inh_cat in (None, ewc.CAT_EXAM_FEEDBACK)
                    else inh_cat
                )
                session_year = ewc.extract_year(heading)[0] or inh_year
                session_period = heading_period or inh_period
            else:
                cur_cat = inh_cat
                session_year = inh_year
                session_period = heading_period or inh_period

            sitting_here = extract_sitting_label(heading)
            cur_sitting = sitting_here or (inh_sitting if not heading_is_session else None)
            path = f"{inh_path} > {heading}" if inh_path else heading
            stack.append((level, cur_cat, session_year, session_period, cur_sitting, path))

            if cur_cat != ewc.CAT_EXAM_QUESTIONS or ewc.NON_CONTENT_RE.match(heading):
                continue
            if not raw_section:
                continue

            # Resolve year & first_seen timestamp
            cleaned_preview = ewc.clean_wikitext(raw_section)
            written = ewc.first_written(raw_section, page_dates)

            if session_year:
                year, year_source = session_year, "session_heading"
            else:
                year, year_source = ewc.extract_year(cleaned_preview)

            if year is None and written:
                wd = datetime.strptime(written, "%Y-%m-%d %H:%M:%S")
                year, year_source = ewc.academic_year(wd.year, wd.month), "first_revision"
            if year is None:
                year = ewc.academic_year(rev_dt.year, rev_dt.month)
                year_source = "revision_timestamp_fallback"

            year_is_explicit = year_source != "revision_timestamp_fallback"

            # Apply year-split course alias (same rule as extract_wiki_comments.py)
            target = course
            rule = year_aliases.get(course["code"].strip().upper())
            if rule and year >= rule[1]:
                target = by_code[rule[0]]

            target_code = target["code"].strip().upper()
            sems = semesters_by_code.get(target_code) or semesters_by_code.get(course["code"].strip().upper(), [])

            period, period_source, body_periods = infer_period(
                heading=heading,
                inherited_period=inh_period,
                raw_body=raw_section,
                semesters=sems,
                first_seen_ts=written,
            )

            # Edge case: academic_year derived from bare year (e.g. "2018") uses June by default
            # (2017-2018), which matches Jan/Jun/Aug 2018. What if heading was "December 2018"?
            # extract_year already handles December -> 2018-2019!

            sec_images = extract_section_images(raw_section, plan_by_raw, db_by_name, sha_by_name)
            for im in sec_images:
                all_referenced_image_keys.add(im["norm_key"])

            heading_role = classify_heading_role(heading, session_year is not None, sitting_here)
            sec_id = hashlib.sha1(
                f"{title}|{idx}|{heading}|{raw_section[:200]}".encode()
            ).hexdigest()[:12]

            sec = {
                "section_id": sec_id,
                "page": title,
                "section_index": idx,
                "course_id": target["id"],
                "course_code": target["code"],
                "course_name": target["name"],
                "course_semesters": sems,
                "is_vragen_subpage": is_vragen_subpage,
                "level": level,
                "heading": heading,
                "heading_path": path,
                "heading_role": heading_role,
                "sitting_label": cur_sitting,
                "academic_year": year,
                "academic_year_display": ewc.to_display_year(year) if year_is_explicit else None,
                "year_source": year_source,
                "year_is_explicit": year_is_explicit,
                "period": period,
                "period_source": period_source,
                "body_periods": sorted(body_periods),
                "first_seen": written,
                "rev_timestamp": written or rev_dt.strftime("%Y-%m-%d %H:%M:%S"),
                "date_source": "first_revision" if written else "page_last_edit",
                "has_math": "<math" in raw_section.lower(),
                "images": sec_images,
                "raw": raw_section,
                "cleaned_preview": cleaned_preview,
                "char_len": len(raw_section),
            }

            bucket, reasons = assess_triage(sec, sems)
            sec["triage"] = bucket
            sec["triage_reasons"] = reasons
            sections.append(sec)

            stats[f"triage:{bucket}"] += 1
            stats[f"period:{period or 'NONE'}"] += 1
            stats[f"period_source:{period_source}"] += 1

    # Also catalog unreferenced image documents from wiki_documents_final_import_plan.json
    # that appear to be exam photos/schemas (for attaching to exams & removing from document)
    plan = json.loads(WIKI_DOCS_PLAN_FILE.read_text())
    unreferenced_exam_image_candidates = []
    for rec in plan.get("records", []):
        rf = rec.get("raw_filename") or ""
        ext = rf.rsplit(".", 1)[-1].lower() if "." in rf else ""
        if ext not in IMAGE_EXTS:
            continue
        key = normalize_wiki_filename(rf)
        if key in all_referenced_image_keys:
            continue
        title_and_name = f"{rec.get('display_title') or ''} {rf}"
        is_exam_cat = rec.get("category_id") == 2
        periods_found = extract_periods_from_text(title_and_name)
        yr_found, _ = ewc.extract_year(title_and_name)
        looks_exam = bool(
            is_exam_cat
            or re.search(r"\b(?:exam\w*|vraag|question|opgave|schema|herexamen)\b", title_and_name, re.I)
            or periods_found
        )
        if looks_exam:
            unreferenced_exam_image_candidates.append({
                "course_id": rec["course_id"],
                "course_code": rec["course_code"],
                "category_id": rec["category_id"],
                "display_title": rec.get("display_title"),
                "academic_year": rec.get("academic_year") or (ewc.to_display_year(yr_found) if yr_found else None),
                "inferred_periods": sorted(periods_found),
                "raw_filename": rf,
                "s3_file_name": rec.get("s3_file_name"),
                "seafile_file_id": rec.get("seafile_file_id"),
                "remote_path": rec.get("remote_path"),
                "ext": ext,
            })

    # Compute candidate exam count (unique (course_id, academic_year, period) for non-skip)
    non_skip = [s for s in sections if s["triage"] not in ("skip_empty_or_placeholder", "special_undated_bank")]
    exam_keys = {
        (s["course_id"], s["academic_year"], s["period"])
        for s in non_skip
        if s["academic_year"] and s["year_is_explicit"] and s["period"]
    }
    llm_secs = [s for s in sections if s["triage"] == "llm_needed"]
    det_secs = [s for s in sections if s["triage"] == "deterministic_clean"]

    # Breakdown of triage reasons
    reason_counts = Counter()
    for s in llm_secs:
        for r in s["triage_reasons"]:
            reason_counts[r.split(":")[0]] += 1

    # Check how many wiki_comments_import.json Cat 10 rows correspond to these courses
    cat10_comments = [
        r for r in json.loads(COMMENTS_IMPORT_FILE.read_text())
        if r.get("category_id") == 10
    ]

    output = {
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "sections": sections,
        "unreferenced_exam_image_candidates": unreferenced_exam_image_candidates,
    }
    OUT_EXTRACTED.write_text(json.dumps(output, indent=2, ensure_ascii=False))

    report = {
        "generated_at": output["generated_at"],
        "totals": {
            "raw_exam_sections": len(sections),
            "non_skip_sections": len(non_skip),
            "deterministic_clean": len(det_secs),
            "llm_needed": len(llm_secs),
            "llm_total_chars": sum(s["char_len"] for s in llm_secs),
            "llm_approx_input_tokens": sum(s["char_len"] for s in llm_secs) // 4,
            "skip_empty_or_placeholder": stats["triage:skip_empty_or_placeholder"],
            "special_undated_bank": stats["triage:special_undated_bank"],
            "candidate_unique_exams": len(exam_keys),
            "distinct_courses_non_skip": len({s["course_code"] for s in non_skip}),
            "cat10_comments_in_import_json": len(cat10_comments),
            "inline_image_refs": sum(len(s["images"]) for s in non_skip),
            "inline_unique_images": len(all_referenced_image_keys),
            "inline_images_in_doc_plan": len({
                im["document_seafile_file_id"]
                for s in non_skip
                for im in s["images"]
                if im["document_seafile_file_id"]
            }),
            "unreferenced_exam_image_candidates": len(unreferenced_exam_image_candidates),
            "sections_with_math": sum(1 for s in non_skip if s["has_math"]),
        },
        "by_period": {
            k.split(":", 1)[1]: v for k, v in sorted(stats.items()) if k.startswith("period:")
        },
        "by_period_source": {
            k.split(":", 1)[1]: v for k, v in sorted(stats.items()) if k.startswith("period_source:")
        },
        "llm_reason_counts": dict(reason_counts.most_common()),
        "unknown_period_samples": [
            {
                "section_id": s["section_id"],
                "course_code": s["course_code"],
                "semesters": s["course_semesters"],
                "academic_year": s["academic_year"],
                "heading_path": s["heading_path"],
                "first_seen": s["first_seen"],
                "char_len": s["char_len"],
                "preview": s["cleaned_preview"][:200],
            }
            for s in non_skip
            if s["period"] is None
        ][:40],
    }
    OUT_REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False))

    print(json.dumps(report["totals"], indent=2))
    print("\nBy period:", report["by_period"])
    print("By period_source:", json.dumps(report["by_period_source"], indent=2))
    print("LLM triage reasons:", json.dumps(report["llm_reason_counts"], indent=2))
    print(f"\nWrote {OUT_EXTRACTED} and {OUT_REPORT}")


if __name__ == "__main__":
    main()
