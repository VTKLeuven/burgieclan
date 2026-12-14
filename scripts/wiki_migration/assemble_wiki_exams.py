#!/usr/bin/env python3
"""Assemble validated deterministic + LLM segmentation plans into TipTap JSON exams and cleanup manifests.

Inputs:
    migration_data/wiki_exams_extracted.json      (from extract_wiki_exams.py)
    migration_data/wiki_exams_llm_plans.jsonl     (from segment_wiki_exams_llm.py, optional for --det-only)
    migration_data/wiki_exams_overrides.json      (optional manual/subagent overrides by section_id)

Outputs:
    migration_data/wiki_exams_assembled.json      exams with TipTap JSON + sittings + image refs
    migration_data/wiki_exams_cleanup.json        meta_comments -> Cat 7, Cat 10 groups to delete,
                                                  standalone wiki image documents to delete
    migration_data/wiki_exams_assemble_report.json

Usage:
    python3 scripts/wiki_migration/assemble_wiki_exams.py
    python3 scripts/wiki_migration/assemble_wiki_exams.py --det-only   # test deterministic subset only
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
import extract_wiki_comments as ewc  # noqa: E402
import wiki_tiptap as wt  # noqa: E402

REPO_ROOT = SCRIPT_DIR.parents[1]
DATA_DIR = REPO_ROOT / "migration_data"

EXTRACTED_FILE = DATA_DIR / "wiki_exams_extracted.json"
LLM_PLANS_FILE = DATA_DIR / "wiki_exams_llm_plans.jsonl"
OVERRIDES_FILE = DATA_DIR / "wiki_exams_overrides.json"
COMMENTS_IMPORT_FILE = DATA_DIR / "wiki_comments_import.json"

OUT_ASSEMBLED = DATA_DIR / "wiki_exams_assembled.json"
OUT_CLEANUP = DATA_DIR / "wiki_exams_cleanup.json"
OUT_REPORT = DATA_DIR / "wiki_exams_assemble_report.json"

# Wiki image documents already deleted on production in phase1_placement_cleanup_2026-12-04_apply.sql
# (e.g. doc #17166 on H05G8A was a wrong-course duplicate of Digital IC H09I5A).
EXCLUDED_DOCUMENT_SEAFILE_IDS = {
    "wiki:ab73032e9e4ebaa04d8dc8bd15d715664b4",
}

EXTERNAL_URL_RE = re.compile(r"https?://[^\s\])>\"']+", re.IGNORECASE)


def has_rescuable_external_url(text: str) -> bool:
    """True when `text` contains a real external URL (excluding dead legacy wiki.vtk.be links)."""
    for m in EXTERNAL_URL_RE.finditer(text):
        url = m.group(0).lower()
        if "://wiki.vtk.be" in url or "://www.wiki.vtk.be" in url:
            continue
        return True
    return False


def normalize_sitting_label(label: str) -> str:
    return re.sub(r"\s+", " ", label.strip()).lower()


def load_llm_plans(path: Path) -> dict[str, dict[str, Any]]:
    plans: dict[str, dict[str, Any]] = {}
    if not path.exists():
        return plans
    for line in path.read_text().splitlines():
        if not line.strip():
            continue
        obj = json.loads(line)
        sid = obj.get("section_id")
        if sid:
            plans[sid] = obj
    return plans


def load_overrides(path: Path) -> dict[str, dict[str, Any]]:
    if not path.exists():
        return {}
    raw = json.loads(path.read_text())
    if isinstance(raw, list):
        return {item["section_id"]: item for item in raw if isinstance(item, dict) and item.get("section_id")}
    if isinstance(raw, dict):
        return {k: v for k, v in raw.items() if not k.startswith("_") and isinstance(v, dict)}
    return {}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--det-only", action="store_true", help="Assemble only deterministic_clean sections (ignore missing LLM plans)")
    ap.add_argument("--extracted", type=Path, default=EXTRACTED_FILE)
    ap.add_argument("--llm-plans", type=Path, default=LLM_PLANS_FILE)
    ap.add_argument("--overrides", type=Path, default=OVERRIDES_FILE)
    args = ap.parse_args()

    extracted = json.loads(args.extracted.read_text())
    sections: list[dict[str, Any]] = extracted["sections"]
    llm_plans = {} if args.det_only else load_llm_plans(args.llm_plans)
    overrides = load_overrides(args.overrides)

    # Production course routing from wiki_comments_import.json:
    # When a wiki course was renumbered (e.g. H01B2A -> H01B2B from 2016-2017 onward, or
    # G0K31A -> G0K31B for all years), wiki_comments_import.json already holds the exact
    # audited (source_page, academic_year) -> (course_id, course_code, course_name) mapping.
    all_wiki_comments = json.loads(COMMENTS_IMPORT_FILE.read_text()) if COMMENTS_IMPORT_FILE.exists() else []
    page_year_course: dict[tuple[str, str], tuple[int, str, str]] = {}
    page_year_timeline: dict[str, list[tuple[str, tuple[int, str, str]]]] = defaultdict(list)
    for r in all_wiki_comments:
        sp = r.get("source_page")
        ay = r.get("academic_year")
        if sp and ay:
            tup = (int(r["course_id"]), str(r["course_code"]), str(r["course_name"]))
            page_year_course[(sp, ay)] = tup
    for (sp, ay), tup in sorted(page_year_course.items()):
        page_year_timeline[sp].append((ay, tup))

    def resolve_course_for_page_year(
        page: str,
        ay_compact: str,
        fallback: tuple[int, str, str],
    ) -> tuple[int, str, str]:
        exact = page_year_course.get((page, ay_compact))
        if exact is not None:
            return exact
        timeline = page_year_timeline.get(page)
        if not timeline:
            return fallback
        # Monotonic nearest-cutoff routing: if page maps to a single course across all years,
        # use it; if it splits by year, pick the course active at or just before `ay_compact`
        # (or earliest known if `ay_compact` precedes all comment years).
        unique_targets = {tup for _, tup in timeline}
        if len(unique_targets) == 1:
            return next(iter(unique_targets))
        chosen = timeline[0][1]
        for yr, tup in timeline:
            if yr <= ay_compact:
                chosen = tup
            else:
                break
        return chosen

    # Track resolution per (course_id, academic_year_compact) AND per source_page so we only
    # delete Cat 10 wiki comments when 100% of their raw exam sections resolved cleanly.
    # Also record every produced (course_id, academic_year_display, period) exam per
    # (course_id, academic_year_display) and per source_page so cleanup verifies every
    # expected exam actually landed in DB (not skipped due to an existing student exam!).
    group_unresolved: dict[tuple[int, str], list[str]] = defaultdict(list)
    group_resolved_count: Counter[tuple[int, str]] = Counter()
    page_unresolved: dict[str, list[str]] = defaultdict(list)
    page_resolved_count: Counter[str] = Counter()
    produced_exams_by_group: dict[tuple[int, str], set[tuple[int, str, str]]] = defaultdict(set)
    produced_exams_by_page_course: dict[tuple[str, int], set[tuple[int, str, str]]] = defaultdict(set)

    # Aggregators keyed by (course_id, academic_year_display, period)
    exams_acc: dict[tuple[int, str, str], dict[str, Any]] = {}
    meta_comments: list[dict[str, Any]] = []
    seen_meta_keys: set[tuple[int, str | None, str]] = set()
    meta_index_by_course_norm: dict[tuple[int, str], int] = {}
    embedded_doc_removals: dict[tuple[str, int], dict[str, Any]] = {}
    stats = Counter()
    unresolved_sections: list[dict[str, Any]] = []

    def add_doc_removal(
        seafile_file_id: str,
        course_id: int,
        s3_file_name: str | None,
        wiki_filename: str,
        exam_image_uuid: str,
        moved_to_exam: str,
    ) -> None:
        rem_key = (seafile_file_id, course_id)
        entry = embedded_doc_removals.get(rem_key)
        if entry is None:
            embedded_doc_removals[rem_key] = {
                "seafile_file_id": seafile_file_id,
                "course_id": course_id,
                "s3_file_name": s3_file_name,
                "wiki_filename": wiki_filename,
                "exam_image_uuids": [exam_image_uuid],
                "moved_to_exams": [moved_to_exam],
            }
        else:
            if exam_image_uuid not in entry["exam_image_uuids"]:
                entry["exam_image_uuids"].append(exam_image_uuid)
            if moved_to_exam not in entry["moved_to_exams"]:
                entry["moved_to_exams"].append(moved_to_exam)

    def add_meta_comment(
        course_id: int,
        course_code: str,
        ay_compact_or_none: str | None,
        created_at: str,
        raw_lines: list[str],
        source_section_id: str,
    ) -> bool:
        plain = wt.extract_plain_meta_comment(raw_lines)
        if len(plain) < 10:
            return False
        ay_valid = bool(
            ay_compact_or_none and re.fullmatch(r"(20\d{2})-(20\d{2})", str(ay_compact_or_none))
        )
        ay_d = ewc.to_display_year(str(ay_compact_or_none)) if ay_valid else None
        norm = ewc.normalize_for_dedup(plain)
        dedup_key = (course_id, ay_d, norm)
        if dedup_key in seen_meta_keys:
            return False
        # If the exact same meta-comment already exists for this course with a year, skip a duplicate
        # without year (and if we previously stored it without a year, upgrade it to the dated one).
        existing_idx = meta_index_by_course_norm.get((course_id, norm))
        if existing_idx is not None:
            existing_ay = meta_comments[existing_idx]["academic_year"]
            if ay_d is None:
                return False
            if existing_ay is None:
                meta_comments[existing_idx]["academic_year"] = ay_d
                seen_meta_keys.add(dedup_key)
                return False
        seen_meta_keys.add(dedup_key)
        meta_index_by_course_norm[(course_id, norm)] = len(meta_comments)
        meta_comments.append({
            "course_id": course_id,
            "course_code": course_code,
            "category_id": ewc.CAT_EXAM_FEEDBACK,  # 7 = Examen
            "academic_year": ay_d,
            "created_at": created_at,
            "content": plain,
            "source_section_id": source_section_id,
        })
        return True

    def get_or_create_exam(
        course_id: int,
        course_code: str,
        course_name: str,
        ay_compact: str,
        period: str,
        created_at: str,
    ) -> dict[str, Any]:
        ay_disp = ewc.to_display_year(ay_compact)
        key = (course_id, ay_disp, period)
        if key not in exams_acc:
            exams_acc[key] = {
                "course_id": course_id,
                "course_code": course_code,
                "course_name": course_name,
                "academic_year": ay_disp,
                "academic_year_compact": ay_compact,
                "period": period,
                "created_at": created_at,
                "sittings": [],          # list of {"id": uuid, "label": str}
                "_sitting_by_norm": {},  # norm_label -> uuid
                "content_nodes": [],     # top-level TipTap nodes
                "images": {},            # uuid -> image spec dict
                "source_sections": [],
            }
        else:
            if created_at and created_at < exams_acc[key]["created_at"]:
                exams_acc[key]["created_at"] = created_at
        return exams_acc[key]

    def ensure_sitting(exam_rec: dict[str, Any], label: str) -> str:
        clean = re.sub(r"\s+", " ", label.strip())[: wt.MAX_SITTING_LABEL]
        norm = normalize_sitting_label(clean)
        existing = exam_rec["_sitting_by_norm"].get(norm)
        if existing:
            return existing
        sid = wt.stable_uuid(
            f"sitting:{exam_rec['course_id']}:{exam_rec['academic_year']}:{exam_rec['period']}:{norm}"
        )
        exam_rec["_sitting_by_norm"][norm] = sid
        exam_rec["sittings"].append({"id": sid, "label": clean})
        return sid

    for sec in sections:
        sid = sec["section_id"]
        triage = sec["triage"]
        page_name = sec["page"]
        def_course = resolve_course_for_page_year(
            page_name,
            sec["academic_year"],
            (sec["course_id"], sec["course_code"], sec["course_name"]),
        )
        grp_key = (def_course[0], sec["academic_year"])

        if triage == "skip_empty_or_placeholder":
            stats["skipped_empty"] += 1
            group_resolved_count[grp_key] += 1
            page_resolved_count[page_name] += 1
            continue

        if triage == "special_undated_bank":
            stats["skipped_special_bank"] += 1
            group_unresolved[grp_key].append(f"{sid}:special_undated_bank")
            page_unresolved[page_name].append(f"{sid}:special_undated_bank")
            continue

        # Select plan: manual override > deterministic_clean > LLM plan
        plan: dict[str, Any] | None = None
        plan_source = ""
        if sid in overrides:
            plan = overrides[sid]
            plan_source = "override"
        elif triage == "deterministic_clean":
            plan = wt.parse_deterministic_section(sec)
            plan_source = "deterministic"
        elif sid in llm_plans:
            plan = llm_plans[sid]
            plan_source = "llm"
        else:
            stats["missing_llm_plan"] += 1
            group_unresolved[grp_key].append(f"{sid}:missing_llm_plan")
            page_unresolved[page_name].append(f"{sid}:missing_llm_plan")
            if not args.det_only:
                unresolved_sections.append({
                    "section_id": sid,
                    "course_code": def_course[1],
                    "heading_path": sec["heading_path"],
                    "reason": "missing_llm_plan",
                })
            continue

        errs = wt.validate_segmentation_plan(sec["raw"], plan)
        if errs:
            stats["invalid_plan"] += 1
            group_unresolved[grp_key].append(f"{sid}:invalid_plan")
            page_unresolved[page_name].append(f"{sid}:invalid_plan")
            unresolved_sections.append({
                "section_id": sid,
                "course_code": def_course[1],
                "heading_path": sec["heading_path"],
                "reason": "invalid_plan",
                "errors": errs,
            })
            continue

        # Check if any exam inside this plan has `period == "unknown"` or missing/non-consecutive academic_year
        plan_exams = plan.get("exams") or []

        def is_valid_consec_year(val: Any) -> bool:
            m = re.fullmatch(r"(20\d{2})-(20\d{2})", str(val or ""))
            return bool(m and int(m.group(2)) == int(m.group(1)) + 1)

        has_unknown_exam = any(
            (ex.get("period") not in ("january", "june", "august"))
            or not is_valid_consec_year(ex.get("academic_year"))
            for ex in plan_exams
        )
        if has_unknown_exam:
            stats["unknown_period_or_year_kept_as_comment"] += 1
            group_unresolved[grp_key].append(f"{sid}:unknown_period_or_year")
            page_unresolved[page_name].append(f"{sid}:unknown_period_or_year")
            unresolved_sections.append({
                "section_id": sid,
                "course_code": def_course[1],
                "heading_path": sec["heading_path"],
                "reason": "unknown_period_or_year",
            })
            continue

        lines = wt.split_raw_lines(sec["raw"])

        # Prepare image map for this section (only valid raster/svg images that have a source path or doc)
        sec_image_map: dict[str, dict[str, Any]] = {}
        for im in sec.get("images") or []:
            if not im.get("document_s3_file_name") and not im.get("wiki_remote_path"):
                continue
            sec_image_map[im["norm_key"]] = {
                **im,
                "uuid": "",  # populated per-exam below so ExamImage UUID is unique per exam!
            }

        # Process each exam in this plan
        sec_migrated_ok = True
        built_exam_recs: list[dict[str, Any]] = []
        for ex_idx, ex in enumerate(plan_exams):
            ay_compact = str(ex["academic_year"])
            period = str(ex["period"])
            ex_cid, ex_code, ex_name = resolve_course_for_page_year(
                page_name,
                ay_compact,
                (sec["course_id"], sec["course_code"], sec["course_name"]),
            )
            exam_rec = get_or_create_exam(
                course_id=ex_cid,
                course_code=ex_code,
                course_name=ex_name,
                ay_compact=ay_compact,
                period=period,
                created_at=sec["rev_timestamp"],
            )
            built_exam_recs.append(exam_rec)
            group_resolved_count[(ex_cid, ay_compact)] += 1
            exam_triple = (ex_cid, exam_rec["academic_year"], period)
            produced_exams_by_group[(ex_cid, exam_rec["academic_year"])].add(exam_triple)
            if re.fullmatch(r"20\d{2}-20\d{2}", str(sec.get("academic_year") or "")):
                sec_ay_disp = ewc.to_display_year(str(sec["academic_year"]))
                produced_exams_by_group[(def_course[0], sec_ay_disp)].add(exam_triple)
            produced_exams_by_page_course[(page_name, ex_cid)].add(exam_triple)
            produced_exams_by_page_course[(page_name, def_course[0])].add(exam_triple)
            exam_rec["source_sections"].append({
                "section_id": sid,
                "heading_path": sec["heading_path"],
                "plan_source": plan_source,
            })

            # Map local sitting IDs -> canonical exam sitting UUIDs
            local_to_global_sitting: dict[str, str] = {}
            for sit in ex.get("sittings") or []:
                local_to_global_sitting[sit["id"]] = ensure_sitting(exam_rec, sit["label"])

            # Per-exam image map (unique UUID per (exam, norm_key) since ExamImage.uuid is globally unique!)
            exam_image_map: dict[str, dict[str, Any]] = {}
            for norm_key, im in sec_image_map.items():
                im_uuid = wt.stable_uuid(
                    f"exam-img:{exam_rec['course_id']}:{exam_rec['academic_year']}:{exam_rec['period']}:{norm_key}"
                )
                exam_image_map[norm_key] = {
                    **im,
                    "uuid": im_uuid,
                    "width": None,
                    "height": None,
                }

            # Optional topic sub-heading if this section was a `topic_part` like "Theorie" / "Oefeningen"
            if sec.get("heading_role") == "topic_part" and sec.get("heading"):
                h_segs = wt.parse_inline_to_segments(sec["heading"], exam_image_map)
                h_blocks = wt.segments_to_blocks(h_segs, wrapper_type="heading", wrapper_attrs={"level": 3})
                exam_rec["content_nodes"].extend(h_blocks)

            used_image_uuids: set[str] = set()

            def collect_used_images(nodes: list[dict[str, Any]]) -> None:
                for n in nodes:
                    if n.get("type") == "examImage":
                        u = (n.get("attrs") or {}).get("uuid")
                        if u:
                            used_image_uuids.add(u)
                    if isinstance(n.get("content"), list):
                        collect_used_images(n["content"])

            for blk_idx, blk in enumerate(ex.get("blocks") or []):
                sub_lines = lines[blk["start_line"] - 1 : blk["end_line"]]
                btype = blk["type"]
                if btype == "heading":
                    h_nodes = wt.wikitext_lines_to_blocks(sub_lines, exam_image_map, as_heading=True)
                    collect_used_images(h_nodes)
                    exam_rec["content_nodes"].extend(h_nodes)
                elif btype == "note":
                    n_nodes = wt.wikitext_lines_to_blocks(sub_lines, exam_image_map, is_question=False)
                    collect_used_images(n_nodes)
                    exam_rec["content_nodes"].extend(n_nodes)
                elif btype == "question":
                    q_blocks = wt.wikitext_lines_to_blocks(sub_lines, exam_image_map, is_question=True)
                    if not q_blocks:
                        continue
                    collect_used_images(q_blocks)
                    q_sittings = [
                        local_to_global_sitting[s_id]
                        for s_id in (blk.get("sittings") or [])
                        if s_id in local_to_global_sitting
                    ]
                    q_uid = wt.stable_uuid(
                        f"q:{exam_rec['course_id']}:{exam_rec['academic_year']}:{exam_rec['period']}:{sid}:{ex_idx}:{blk_idx}"
                    )
                    q_node = wt.build_exam_question_node(
                        uid=q_uid,
                        title=blk.get("title") or "",
                        sittings=q_sittings,
                        content_blocks=q_blocks,
                    )
                    if q_node:
                        exam_rec["content_nodes"].append(q_node)
                        stats["questions_assembled"] += 1

            # Register images actually referenced in this exam's TipTap nodes
            for im in exam_image_map.values():
                if im["uuid"] in used_image_uuids:
                    exam_rec["images"][im["uuid"]] = {
                        "uuid": im["uuid"],
                        "wiki_filename": im["wiki_filename"],
                        "norm_key": im["norm_key"],
                        "ext": im["ext"],
                        "document_seafile_file_id": im.get("document_seafile_file_id"),
                        "document_s3_file_name": im.get("document_s3_file_name"),
                        "document_course_id": im.get("document_course_id"),
                        "wiki_remote_path": im.get("wiki_remote_path"),
                    }
                    if im.get("document_seafile_file_id"):
                        add_doc_removal(
                            seafile_file_id=im["document_seafile_file_id"],
                            course_id=im["document_course_id"] or sec["course_id"],
                            s3_file_name=im.get("document_s3_file_name"),
                            wiki_filename=im["wiki_filename"],
                            exam_image_uuid=im["uuid"],
                            moved_to_exam=f"{exam_rec['course_code']} {exam_rec['academic_year']} {exam_rec['period']}",
                        )

        # Rescue real external URLs (Google Docs/Drive, Overleaf, Dropbox, GitHub, etc.) that
        # were labeled as `noise` so student solution links are never lost!
        if plan.get("classification") == "noise" and has_rescuable_external_url(sec["raw"]):
            if add_meta_comment(
                course_id=def_course[0],
                course_code=def_course[1],
                ay_compact_or_none=sec["academic_year"] if sec.get("year_is_explicit") else None,
                created_at=sec["rev_timestamp"],
                raw_lines=lines,
                source_section_id=sid,
            ):
                stats["noise_url_sections_rescued_to_cat7"] += 1
        else:
            rescued_noise_lines = [
                lines[nln - 1]
                for nln in wt.expand_line_ranges(plan.get("noise_lines") or [])
                if 1 <= nln <= len(lines) and has_rescuable_external_url(lines[nln - 1])
            ]
            if rescued_noise_lines:
                if len(built_exam_recs) == 1:
                    note_nodes = wt.wikitext_lines_to_blocks(rescued_noise_lines, {}, is_question=False)
                    if note_nodes:
                        built_exam_recs[0]["content_nodes"].extend(note_nodes)
                        stats["noise_url_lines_rescued_to_exam_note"] += 1
                else:
                    if add_meta_comment(
                        course_id=def_course[0],
                        course_code=def_course[1],
                        ay_compact_or_none=sec["academic_year"] if sec.get("year_is_explicit") else None,
                        created_at=sec["rev_timestamp"],
                        raw_lines=rescued_noise_lines,
                        source_section_id=sid,
                    ):
                        stats["noise_url_lines_rescued_to_cat7"] += 1

        # Process meta_comments -> Category 7 (Examen)
        for mc in plan.get("meta_comments") or []:
            sub_lines = lines[mc["start_line"] - 1 : mc["end_line"]]
            ay_c = mc.get("academic_year") or sec["academic_year"]
            ay_valid = bool(ay_c and re.fullmatch(r"(20\d{2})-(20\d{2})", str(ay_c)))
            mc_cid, mc_code, _ = resolve_course_for_page_year(
                page_name,
                str(ay_c) if ay_valid else sec["academic_year"],
                def_course,
            )
            if add_meta_comment(
                course_id=mc_cid,
                course_code=mc_code,
                ay_compact_or_none=str(ay_c) if ay_valid else None,
                created_at=sec["rev_timestamp"],
                raw_lines=sub_lines,
                source_section_id=sid,
            ):
                stats["meta_comments_moved_to_cat7"] += 1

        if sec_migrated_ok:
            stats[f"resolved:{plan_source}:{plan['classification']}"] += 1
            group_resolved_count[grp_key] += 1
            page_resolved_count[page_name] += 1

    # Attach unambiguous unreferenced dated exam image docs from wiki_documents_final_import_plan.json
    # Supports space-separated dates ("23 01 2009", "2013 08 21"), compact month names ("7juni2019",
    # "StochasticExamAug2021"), and single-semester course fallback when year is explicit.
    courses_semesters: dict[int, list[str]] = {}
    for s in sections:
        if s.get("course_semesters"):
            courses_semesters[s["course_id"]] = s["course_semesters"]

    _SPACE_DMY_RE = re.compile(r"\b(\d{1,2})\s+(\d{1,2})\s+(20\d{2}|\d{2})\b")
    _SPACE_YMD_RE = re.compile(r"\b(20\d{2})\s+(\d{1,2})\s+(\d{1,2})\b")
    _COMPACT_MONTH_RE = re.compile(
        r"(?:(\d{1,2})\s*)?(januari|january|jan|februari|february|feb|juni|june|jun|"
        r"augustus|august|aug|september|sept)\s*(20\d{2}|\d{2})\b",
        re.IGNORECASE,
    )
    _MONTH_NUM = {
        "januari": 1, "january": 1, "jan": 1, "februari": 2, "february": 2, "feb": 2,
        "juni": 6, "june": 6, "jun": 6, "augustus": 8, "august": 8, "aug": 8,
        "september": 9, "sept": 9,
    }
    _MONTH_PERIOD = {12: "january", 1: "january", 2: "january", 5: "june", 6: "june", 7: "june", 8: "august", 9: "august"}

    def resolve_image_year_period(cand: dict[str, Any]) -> tuple[str | None, str | None]:
        text = f"{cand.get('display_title') or ''} {cand.get('raw_filename') or ''}".replace("_", " ")
        ay_disp = cand.get("academic_year")
        ay_compact: str | None = None
        if isinstance(ay_disp, str):
            m_ay = re.fullmatch(r"(20\d{2})\s*-\s*(20\d{2})", ay_disp.strip())
            if m_ay:
                ay_compact = f"{m_ay.group(1)}-{m_ay.group(2)}"

        periods = list(cand.get("inferred_periods") or [])
        period = periods[0] if len(periods) == 1 else None

        # Try space-separated YYYY MM DD or DD MM YY(YY)
        if not period or not ay_compact:
            m = _SPACE_YMD_RE.search(text)
            if m:
                yr, mo, dy = int(m.group(1)), int(m.group(2)), int(m.group(3))
                if 2002 <= yr <= 2027 and 1 <= dy <= 31 and mo in _MONTH_PERIOD:
                    period = period or _MONTH_PERIOD[mo]
                    ay_compact = ay_compact or ewc.academic_year(yr, mo)
            else:
                m = _SPACE_DMY_RE.search(text)
                if m:
                    dy, mo, yr = int(m.group(1)), int(m.group(2)), int(m.group(3))
                    if yr < 100:
                        yr += 2000
                    if 2002 <= yr <= 2027 and 1 <= dy <= 31 and mo in _MONTH_PERIOD:
                        period = period or _MONTH_PERIOD[mo]
                        ay_compact = ay_compact or ewc.academic_year(yr, mo)

        # Try compact month-year like "7juni2019" or "StochasticExamAug2021"
        if not period or not ay_compact:
            m = _COMPACT_MONTH_RE.search(text)
            if m:
                mo = _MONTH_NUM[m.group(2).lower()]
                yr = int(m.group(3))
                if yr < 100:
                    yr += 2000
                if 2002 <= yr <= 2027 and mo in _MONTH_PERIOD:
                    period = period or _MONTH_PERIOD[mo]
                    ay_compact = ay_compact or ewc.academic_year(yr, mo)

        # Fallback: single-semester course when academic_year is known and category == 2 (Examens)
        if ay_compact and not period and cand.get("category_id") == 2:
            sems = courses_semesters.get(cand["course_id"], [])
            norm = {x.strip().lower() for x in sems}
            has1, has2 = any("1" in x for x in norm), any("2" in x for x in norm)
            if has1 and not has2:
                period = "january"
            elif has2 and not has1:
                period = "june"

        return ay_compact, period

    unreferenced_attached = 0
    for cand in extracted.get("unreferenced_exam_image_candidates") or []:
        if cand.get("seafile_file_id") in EXCLUDED_DOCUMENT_SEAFILE_IDS:
            stats["excluded_deleted_prod_doc"] += 1
            continue
        ay_compact, period = resolve_image_year_period(cand)
        if not ay_compact or not period:
            continue
        course_id = cand["course_id"]
        course_code = cand["course_code"]

        # Only attach if an exam already exists OR it's explicitly Category 2 (Examens)
        key = (course_id, ewc.to_display_year(ay_compact), period)
        if key not in exams_acc and cand.get("category_id") != 2:
            continue

        exam_rec = get_or_create_exam(
            course_id=course_id,
            course_code=course_code,
            course_name="",
            ay_compact=ay_compact,
            period=period,
            created_at=datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        )
        norm_key = wt.normalize_wiki_filename(cand["raw_filename"])
        im_uuid = wt.stable_uuid(
            f"exam-img:{course_id}:{exam_rec['academic_year']}:{period}:{norm_key}"
        )
        exam_rec["images"][im_uuid] = {
            "uuid": im_uuid,
            "wiki_filename": cand["raw_filename"],
            "norm_key": norm_key,
            "ext": cand["ext"],
            "document_seafile_file_id": cand.get("seafile_file_id"),
            "document_s3_file_name": cand.get("s3_file_name"),
            "document_course_id": course_id,
            "wiki_remote_path": cand.get("remote_path"),
        }
        title = (cand.get("display_title") or cand["raw_filename"]).strip()[: wt.MAX_QUESTION_TITLE]
        q_uid = wt.stable_uuid(f"q-img:{course_id}:{exam_rec['academic_year']}:{period}:{norm_key}")
        q_node = wt.build_exam_question_node(
            uid=q_uid,
            title=title,
            sittings=[],
            content_blocks=[{"type": "examImage", "attrs": {"uuid": im_uuid}}],
        )
        if q_node:
            exam_rec["content_nodes"].append(q_node)
            unreferenced_attached += 1
            if cand.get("seafile_file_id"):
                add_doc_removal(
                    seafile_file_id=cand["seafile_file_id"],
                    course_id=course_id,
                    s3_file_name=cand.get("s3_file_name"),
                    wiki_filename=cand["raw_filename"],
                    exam_image_uuid=im_uuid,
                    moved_to_exam=f"{course_code} {exam_rec['academic_year']} {period}",
                )

    # Finalize exam list (drop any exam with 0 content nodes, strip internal fields)
    final_exams: list[dict[str, Any]] = []
    for key in sorted(exams_acc.keys()):
        rec = exams_acc[key]
        if not rec["content_nodes"]:
            continue
        q_count = sum(1 for n in rec["content_nodes"] if n.get("type") == "examQuestion")
        if q_count == 0:
            stats["dropped_empty_exam"] += 1
            continue
        final_exams.append({
            "course_id": rec["course_id"],
            "course_code": rec["course_code"],
            "course_name": rec["course_name"],
            "academic_year": rec["academic_year"],
            "period": rec["period"],
            "created_at": rec["created_at"],
            "question_count": q_count,
            "sittings": rec["sittings"],
            "content": {"type": "doc", "content": rec["content_nodes"]},
            "images": list(rec["images"].values()),
            "source_sections": rec["source_sections"],
        })

    # Determine which Category 10 (course_id, academic_year_confirmed) groups are 100% safe to delete.
    # Safe when:
    #   (a) the specific (course_id, academic_year) group had >=1 resolved section and 0 unresolved, OR
    #   (b) EVERY raw section on that comment's source_page resolved cleanly (handles multi-year
    #       splits inside a single `== Examenvragen ==` section and stripped boilerplate rows).
    cat10_comments = [r for r in all_wiki_comments if r.get("category_id") == 10]
    cat10_pages_per_ckey: dict[tuple[int, str | None], set[str]] = defaultdict(set)
    cat10_meta_per_ckey: dict[tuple[int, str | None], tuple[str, str]] = {}
    for c in cat10_comments:
        ckey = (c["course_id"], c.get("academic_year_confirmed"))
        cat10_pages_per_ckey[ckey].add(c["source_page"])
        cat10_meta_per_ckey[ckey] = (c["course_code"], c["academic_year"])

    cat10_groups_to_delete: list[dict[str, Any]] = []
    cat10_groups_kept: list[dict[str, Any]] = []
    final_exam_keys = {(e["course_id"], e["academic_year"], e["period"]) for e in final_exams}
    for (cid, ay_disp), spages in sorted(cat10_pages_per_ckey.items(), key=lambda kv: (kv[0][0], kv[0][1] or "")):
        ccode, ay_compact = cat10_meta_per_ckey[(cid, ay_disp)]
        gkey = (cid, ay_compact)
        group_ok = (gkey in group_resolved_count and not group_unresolved.get(gkey))
        # A source_page with 0 unresolved sections AND (either >=1 resolved section or all sections
        # stripped as pure boilerplate) is cleanly covered — EXCEPT never auto-delete if --det-only.
        pages_ok = (
            not args.det_only
            and all(not page_unresolved.get(p) for p in spages)
            and any(page_resolved_count.get(p, 0) > 0 for p in spages)
        )
        # Also attach expected_exams so ImportWikiExamsCommand::runCleanup() never deletes a
        # Cat 10 comment if any of its expected wiki exams was skipped (e.g. existing student exam).
        expected_set: set[tuple[int, str, str]] = set()
        if ay_disp is not None:
            expected_set |= produced_exams_by_group.get((cid, ay_disp), set())
        else:
            for p in spages:
                expected_set |= produced_exams_by_page_course.get((p, cid), set())
        expected_exams = [
            {"course_id": ec, "academic_year": ey, "period": ep}
            for ec, ey, ep in sorted(expected_set)
            if (ec, ey, ep) in final_exam_keys
        ]

        if group_ok or pages_ok:
            cat10_groups_to_delete.append({
                "course_id": cid,
                "course_code": ccode,
                "academic_year": ay_disp,
                "expected_exams": expected_exams,
            })
        else:
            reasons = list(group_unresolved.get(gkey, []))
            for p in sorted(spages):
                reasons.extend(page_unresolved.get(p, []))
            cat10_groups_kept.append({
                "course_id": cid,
                "course_code": ccode,
                "academic_year": ay_disp,
                "reasons": sorted(set(reasons)) or ["no_matching_raw_section"],
            })

    assembled = {
        "generated_at": datetime.now().isoformat(timespec="seconds"),
        "det_only": args.det_only,
        "exam_count": len(final_exams),
        "exams": final_exams,
    }
    cleanup = {
        "generated_at": assembled["generated_at"],
        "meta_comments_to_cat7": meta_comments,
        "cat10_groups_to_delete": cat10_groups_to_delete,
        "documents_to_remove": list(embedded_doc_removals.values()),
    }
    report = {
        "generated_at": assembled["generated_at"],
        "det_only": args.det_only,
        "totals": {
            "exams_assembled": len(final_exams),
            "questions_assembled": sum(e["question_count"] for e in final_exams),
            "exams_with_sittings": sum(1 for e in final_exams if e["sittings"]),
            "total_sittings": sum(len(e["sittings"]) for e in final_exams),
            "total_exam_images": sum(len(e["images"]) for e in final_exams),
            "unreferenced_exam_images_attached": unreferenced_attached,
            "documents_to_remove": len(embedded_doc_removals),
            "meta_comments_to_cat7": len(meta_comments),
            "cat10_groups_to_delete": len(cat10_groups_to_delete),
            "cat10_groups_kept": len(cat10_groups_kept),
            "unresolved_sections": len(unresolved_sections),
        },
        "stats": dict(stats),
        "unresolved_sections": unresolved_sections[:200],
    }

    OUT_ASSEMBLED.write_text(json.dumps(assembled, indent=2, ensure_ascii=False))
    OUT_CLEANUP.write_text(json.dumps(cleanup, indent=2, ensure_ascii=False))
    OUT_REPORT.write_text(json.dumps(report, indent=2, ensure_ascii=False))

    print(json.dumps(report["totals"], indent=2))
    print(f"\nWrote:\n  {OUT_ASSEMBLED}\n  {OUT_CLEANUP}\n  {OUT_REPORT}")


if __name__ == "__main__":
    main()
