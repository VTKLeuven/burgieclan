#!/usr/bin/env python3
"""Shared MediaWiki -> TipTap JSON converter, deterministic exam parser, and plan validator.

Both the deterministic fast-path (`deterministic_clean` sections) and the local 33B MoE Qwen 4
line-index segmentator produce the *exact* same line-range segmentation plan format:

    {
      "section_id": "...",
      "classification": "exam | meta_comment | noise | mixed",
      "exams": [
        {
          "academic_year": "2019-2020",
          "period": "january | june | august | unknown",
          "period_source": "...",
          "sittings": [{"id": "s1", "label": "23 januari 2020"}],
          "blocks": [
            {"type": "heading | note | question", "title": "", "sittings": ["s1"], "start_line": 1, "end_line": 3}
          ]
        }
      ],
      "meta_comments": [
        {"start_line": 12, "end_line": 13, "academic_year": "2019-2020"}
      ],
      "noise_lines": [14],
      "sitting_header_lines": [6]
    }

Because the LLM only outputs line indices and metadata, this module slices the exact original
MediaWiki lines and deterministically builds schema-valid TipTap JSON (`doc`, `examQuestion`,
`paragraph`, `heading`, `bulletList`, `orderedList`, `listItem`, `inlineMath`, `blockMath`,
`examImage`, `hardBreak`, `bold`, `italic`, `code`, `link`, `strike`, `underline`).
"""

from __future__ import annotations

import html
import re
import urllib.parse
import uuid
from typing import Any

MAX_QUESTION_TITLE = 80
MAX_SITTING_LABEL = 40
IMAGE_EXTS = {"png", "jpg", "jpeg", "webp", "gif", "svg"}

WIKI_FILE_RE = re.compile(
    r"\[\[(?:File|Bestand|Image|Afbeelding):([^\]|]+)(?:\|([^\]]*))?\]\]",
    re.IGNORECASE,
)

# Deterministic namespace for stable UUIDs across re-runs (valid UUIDv5 / v4-compatible hex)
_UUID_NS = uuid.UUID("7f3b5c42-9a1e-4b8d-8e21-3c6d9f1a0e5b")


def stable_uuid(key: str) -> str:
    """Deterministic UUID matching ExamImage::UUID_PATTERN and ExamQuestion::UID_PATTERN."""
    return str(uuid.uuid5(_UUID_NS, key))


def normalize_wiki_filename(name: str) -> str:
    n = urllib.parse.unquote(name).strip().strip("\u200e\u200f")
    return n.replace(" ", "_").lower()


def split_raw_lines(raw: str) -> list[str]:
    """Return 0-indexed list of raw lines (line numbers in plans are 1-based)."""
    return raw.splitlines()


_MARKUP_ONLY_LINE_RE = re.compile(r"^[ \t]*[*#:;\-•]+[ \t]*$")


def is_effective_empty(line: str) -> bool:
    return not line.strip() or bool(_MARKUP_ONLY_LINE_RE.match(line))


def format_numbered_lines(raw: str) -> str:
    """Render raw wikitext with 1-based `L001:` prefixes for LLM line-range tagging."""
    lines = split_raw_lines(raw)
    width = max(3, len(str(len(lines))))
    return "\n".join(f"L{i:0{width}d}: {ln}" for i, ln in enumerate(lines, 1))


# --------------------------------------------------------------------------------------
# Plan validation (zero silent text loss)
# --------------------------------------------------------------------------------------

VALID_PERIODS = {"january", "june", "august", "unknown"}
VALID_CLASSIFICATIONS = {"exam", "meta_comment", "noise", "mixed"}
VALID_BLOCK_TYPES = {"question", "note", "heading"}


def expand_line_ranges(ranges: list[Any]) -> list[int]:
    out: list[int] = []
    for item in ranges or []:
        if isinstance(item, int):
            out.append(item)
        elif isinstance(item, list) and len(item) == 2 and all(isinstance(x, int) for x in item):
            a, b = item
            if a <= b:
                out.extend(range(a, b + 1))
        elif isinstance(item, dict) and isinstance(item.get("start_line"), int) and isinstance(item.get("end_line"), int):
            a, b = item["start_line"], item["end_line"]
            if a <= b:
                out.extend(range(a, b + 1))
    return out


def validate_segmentation_plan(raw: str, plan: dict[str, Any]) -> list[str]:
    """Validate a line-index segmentation plan against `raw`. Returns list of error strings."""
    errors: list[str] = []
    if not isinstance(plan, dict):
        return ["plan must be a JSON object"]

    lines = split_raw_lines(raw)
    n_lines = len(lines)
    non_empty = {i for i, ln in enumerate(lines, 1) if not is_effective_empty(ln)}

    cls = plan.get("classification")
    if cls not in VALID_CLASSIFICATIONS:
        errors.append(f"invalid classification: {cls!r}")

    covered: dict[int, str] = {}

    def claim(line_no: int, owner: str) -> None:
        if line_no < 1 or line_no > n_lines:
            errors.append(f"{owner} references out-of-range line {line_no} (max {n_lines})")
            return
        if line_no not in non_empty:
            return
        if line_no in covered:
            errors.append(f"line {line_no} claimed twice ({covered[line_no]} and {owner})")
        else:
            covered[line_no] = owner

    exams = plan.get("exams")
    if exams is None:
        exams = []
    if not isinstance(exams, list):
        errors.append("exams must be a list")
        exams = []

    if cls in ("exam", "mixed") and len(exams) == 0:
        errors.append(f"classification={cls!r} requires at least one exam")
    if cls in ("meta_comment", "noise") and len(exams) > 0:
        errors.append(f"classification={cls!r} must not contain exams")

    for ei, ex in enumerate(exams):
        if not isinstance(ex, dict):
            errors.append(f"exams[{ei}] must be an object")
            continue
        period = ex.get("period")
        if period not in VALID_PERIODS:
            errors.append(f"exams[{ei}].period invalid: {period!r}")
        ay = ex.get("academic_year")
        if ay is not None:
            m_ay = re.fullmatch(r"(20\d{2})-(20\d{2})", str(ay))
            if not m_ay or int(m_ay.group(2)) != int(m_ay.group(1)) + 1:
                errors.append(f"exams[{ei}].academic_year invalid: {ay!r} (expected consecutive YYYY-YYYY or null)")
        sittings = ex.get("sittings") or []
        if not isinstance(sittings, list):
            errors.append(f"exams[{ei}].sittings must be a list")
            sittings = []
        sitting_ids: set[str] = set()
        for si, sit in enumerate(sittings):
            if not isinstance(sit, dict) or not isinstance(sit.get("id"), str) or not isinstance(sit.get("label"), str):
                errors.append(f"exams[{ei}].sittings[{si}] must have string id and label")
                continue
            if not sit["id"].strip() or not sit["label"].strip():
                errors.append(f"exams[{ei}].sittings[{si}] has empty id or label")
            sitting_ids.add(sit["id"])

        blocks = ex.get("blocks") or []
        if not isinstance(blocks, list) or len(blocks) == 0:
            errors.append(f"exams[{ei}].blocks must be a non-empty list")
            continue
        has_q = False
        for bi, blk in enumerate(blocks):
            if not isinstance(blk, dict):
                errors.append(f"exams[{ei}].blocks[{bi}] must be an object")
                continue
            btype = blk.get("type")
            if btype not in VALID_BLOCK_TYPES:
                errors.append(f"exams[{ei}].blocks[{bi}].type invalid: {btype!r}")
            if btype == "question":
                has_q = True
            s_ln = blk.get("start_line")
            e_ln = blk.get("end_line")
            if not isinstance(s_ln, int) or not isinstance(e_ln, int) or s_ln > e_ln:
                errors.append(f"exams[{ei}].blocks[{bi}] invalid start_line/end_line: {s_ln}..{e_ln}")
                continue
            for ln in range(s_ln, e_ln + 1):
                claim(ln, f"exam[{ei}].block[{bi}]")
            blk_sits = blk.get("sittings") or []
            if not isinstance(blk_sits, list):
                errors.append(f"exams[{ei}].blocks[{bi}].sittings must be a list")
            else:
                for sid in blk_sits:
                    if sid not in sitting_ids:
                        errors.append(f"exams[{ei}].blocks[{bi}] unknown sitting id {sid!r}")
        if not has_q:
            errors.append(f"exams[{ei}] has no question blocks (only notes/headings — should probably be meta_comment)")

    meta_comments = plan.get("meta_comments") or []
    if not isinstance(meta_comments, list):
        errors.append("meta_comments must be a list")
        meta_comments = []
    if cls in ("meta_comment", "mixed") and len(meta_comments) == 0:
        errors.append(f"classification={cls!r} requires at least one meta_comments entry")
    for mi, mc in enumerate(meta_comments):
        if not isinstance(mc, dict) or not isinstance(mc.get("start_line"), int) or not isinstance(mc.get("end_line"), int):
            errors.append(f"meta_comments[{mi}] invalid start_line/end_line")
            continue
        if mc["start_line"] > mc["end_line"]:
            errors.append(f"meta_comments[{mi}] start_line > end_line")
            continue
        for ln in range(mc["start_line"], mc["end_line"] + 1):
            claim(ln, f"meta_comment[{mi}]")

    for ln in expand_line_ranges(plan.get("noise_lines") or []):
        claim(ln, "noise")
    for ln in expand_line_ranges(plan.get("sitting_header_lines") or []):
        claim(ln, "sitting_header")

    missing = sorted(non_empty - set(covered.keys()))
    if missing:
        preview = ", ".join(str(x) for x in missing[:15])
        more = f" (+{len(missing) - 15} more)" if len(missing) > 15 else ""
        errors.append(f"uncovered non-empty lines: {preview}{more}")

    return errors


# --------------------------------------------------------------------------------------
# Deterministic parser for `deterministic_clean` sections
# --------------------------------------------------------------------------------------

_TOP_WIKI_LIST_RE = re.compile(r"^[ \t]*([*#])(?![*#:;])[ \t]*\S")
_BARE_HASH_RE = re.compile(r"^[ \t]*#[ \t]*$")
_SUB_WIKI_LIST_RE = re.compile(r"^[ \t]*([*#]{2,}|[*#][:;]+)[ \t]*")
_TOP_NUM_LIST_RE = re.compile(r"^[ \t]*\d+[.):][ \t]+")


def parse_deterministic_section(sec: dict[str, Any]) -> dict[str, Any]:
    """Deterministically build a validated line-index plan for a `deterministic_clean` section."""
    raw = sec["raw"]
    lines = split_raw_lines(raw)
    n = len(lines)

    sittings: list[dict[str, str]] = []
    sitting_ids: list[str] = []
    if sec.get("sitting_label"):
        sittings.append({"id": "s1", "label": sec["sitting_label"][:MAX_SITTING_LABEL]})
        sitting_ids = ["s1"]

    blocks: list[dict[str, Any]] = []
    heading_role = sec.get("heading_role", "generic")

    # Case 1: The heading itself is "==== Vraag 1 ====" -> whole section is one question
    if heading_role == "single_question":
        # Find first and last non-empty line
        non_empty = [i for i, ln in enumerate(lines, 1) if ln.strip()]
        if non_empty:
            title = re.sub(
                r"^\s*(?:vraag|question|oefening|exercise|opgave|probleem|problem|q)\s*\d+\s*[:.\-–]?\s*",
                "",
                sec["heading"],
                flags=re.IGNORECASE,
            ).strip()[:MAX_QUESTION_TITLE]
            blocks.append({
                "type": "question",
                "title": title,
                "sittings": sitting_ids,
                "start_line": non_empty[0],
                "end_line": non_empty[-1],
            })
    else:
        # Walk lines: leading non-list lines before the first list item become a heading/note block;
        # each top-level list item (`#`, `*`, or `1.`) starts a new question block, absorbing its
        # nested sub-items (`##`, `**`, `#:`, `*:`) and continuation lines until the next top-level item.
        uses_wiki_list = any(_TOP_WIKI_LIST_RE.match(ln) or _BARE_HASH_RE.match(ln) for ln in lines)

        def next_nonempty_is_sub(line_idx_1based: int) -> bool:
            for k in range(line_idx_1based, n):
                if lines[k].strip():
                    return bool(_SUB_WIKI_LIST_RE.match(lines[k]))
            return False

        def is_top_item(ln: str, idx_1based: int) -> bool:
            if uses_wiki_list:
                if _TOP_WIKI_LIST_RE.match(ln):
                    return True
                # Bare `#` immediately before `##` or `#*` starts a multi-part question
                if _BARE_HASH_RE.match(ln) and next_nonempty_is_sub(idx_1based):
                    return True
                return False
            return bool(_TOP_NUM_LIST_RE.match(ln))

        def is_sub_item(ln: str) -> bool:
            return bool(_SUB_WIKI_LIST_RE.match(ln))

        # Check for bold standalone section headers between list items (e.g., '''Deel D. Hughes''')
        def is_standalone_bold_header(ln: str) -> bool:
            s = ln.strip()
            return bool(re.fullmatch(r"'{3}[^']+?'{3}:?", s)) and len(s) <= 90

        cur_type: str | None = None
        cur_start: int | None = None
        cur_end: int | None = None

        def flush() -> None:
            nonlocal cur_type, cur_start, cur_end
            if cur_type is not None and cur_start is not None and cur_end is not None:
                blocks.append({
                    "type": cur_type,
                    "title": "",
                    "sittings": sitting_ids if cur_type == "question" else [],
                    "start_line": cur_start,
                    "end_line": cur_end,
                })
            cur_type = None
            cur_start = None
            cur_end = None

        for idx, ln in enumerate(lines, 1):
            if is_top_item(ln, idx):
                flush()
                cur_type = "question"
                cur_start = idx
                cur_end = idx
            elif is_effective_empty(ln):
                continue
            elif is_standalone_bold_header(ln):
                flush()
                blocks.append({
                    "type": "heading",
                    "title": "",
                    "sittings": [],
                    "start_line": idx,
                    "end_line": idx,
                })
            elif cur_type == "question":
                # Sub-item (## / ** / #: / *:) or continuation line belongs to current question
                cur_end = idx
            else:
                if cur_type != "note":
                    flush()
                    cur_type = "note"
                    cur_start = idx
                cur_end = idx
        flush()

    plan: dict[str, Any] = {
        "section_id": sec["section_id"],
        "classification": "exam",
        "exams": [
            {
                "academic_year": sec["academic_year"],
                "period": sec["period"] or "unknown",
                "period_source": sec["period_source"],
                "sittings": sittings,
                "blocks": blocks,
            }
        ],
        "meta_comments": [],
        "noise_lines": [],
        "sitting_header_lines": [],
    }
    return plan


# --------------------------------------------------------------------------------------
# MediaWiki -> TipTap JSON conversion
# --------------------------------------------------------------------------------------

_SUB_MAP = str.maketrans("0123456789+-=()aeoxhklmnpst", "₀₁₂₃₄₅₆₇₈₉₊₋₌₍₎ₐₑₒₓₕₖₗₘₙₚₛₜ")
_SUP_MAP = str.maketrans("0123456789+-=()in", "⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁼⁽⁾ⁱⁿ")

# Inline tokenizer: matches <math>...</math>, '''bold''', ''italic'', HTML tags, links, inline $...$
_INLINE_TOKEN_RE = re.compile(
    r"(?P<math><math\b[^>]*>.*?</math>)"
    r"|(?P<br></?br\s*[/\\]?>)"
    r"|(?P<wikifile>\[\[(?:File|Bestand|Image|Afbeelding):[^\]]+\]\])"
    r"|(?P<wikicat>\[\[(?:Category|Categorie):[^\]]+\]\])"
    r"|(?P<wikilink>\[\[[^\]]+\]\])"
    r"|(?P<extlink>\[https?://[^\s\]]+(?:\s+[^\]]+)?\])"
    r"|(?P<html_bold><(?:b|strong)\b[^>]*>.*?</(?:b|strong)>)"
    r"|(?P<html_italic><(?:i|em)\b[^>]*>.*?</(?:i|em)>)"
    r"|(?P<html_code><(?:code|tt)\b[^>]*>.*?</(?:code|tt)>)"
    r"|(?P<html_u><u\b[^>]*>.*?</u>)"
    r"|(?P<html_s><(?:s|del|strike)\b[^>]*>.*?</(?:s|del|strike)>)"
    r"|(?P<html_sub><sub\b[^>]*>.*?</sub>)"
    r"|(?P<html_sup><sup\b[^>]*>.*?</sup>)"
    r"|(?P<bolditalic>'{5}(?P<bi_inner>.+?)'{5})"
    r"|(?P<bold>'{3}(?!')(?P<b_inner>.+?)'{3})"
    r"|(?P<italic>'{2}(?!')(?P<i_inner>.+?)'{2})"
    r"|(?P<dollar_math>(?<![$\\])\$(?P<dm_inner>[^\s$](?:[^$\n]*?[^\s$\\])?)\$(?!\$))",
    re.IGNORECASE | re.DOTALL,
)


def _normalize_latex_for_katex(latex: str) -> str:
    """Fix common MediaWiki LaTeX shortcuts that KaTeX rejects (e.g. R_\\max -> R_{\\max})."""
    s = html.unescape(latex).strip()
    # Unbraced macro as subscript/superscript: _\max, _\min, ^\infty, _\text{...} -> _{\max}, etc.
    s = re.sub(r"([_^])(\\(?:max|min|sup|inf|lim|sin|cos|tan|log|ln|exp|det|arg|deg|dim|hom|ker|Pr|gcd|text|mathrm|mathbf|mathit|rm)\b(?:\{[^{}]*\})?)", r"\1{\2}", s)
    return s


def _strip_residual_html(text: str) -> str:
    text = re.sub(r"\{\{[^{}]*\}\}", "", text)
    text = re.sub(
        r"</?(?:span|div|p|font|small|big|center|nowiki|ref|abbr|table|tbody|thead|tr|td|th|"
        r"ol|ul|li|dl|dd|dt|hr|pre|b|strong|i|em|u|s|del|strike|code|tt|sub|sup)\b[^>]*>",
        "",
        text,
        flags=re.IGNORECASE,
    )
    text = re.sub(r"</?(?:math|gallery|filelist|source|syntaxhighlight)\b[^>]*>", "", text, flags=re.IGNORECASE)
    text = html.unescape(text)
    # Clean stray unmatched apostrophe runs like ''''22
    text = re.sub(r"'{2,}", lambda m: "'" if len(m.group(0)) == 4 else ("" if len(m.group(0)) <= 5 else "'" * (len(m.group(0)) - 5)), text)
    return text


def _merge_marks(base: list[dict[str, Any]], extra: dict[str, Any]) -> list[dict[str, Any]]:
    types = {m["type"] for m in base}
    if extra["type"] in types:
        return base
    return [*base, extra]


def _append_text(nodes: list[dict[str, Any]], text: str, marks: list[dict[str, Any]]) -> None:
    cleaned = _strip_residual_html(text)
    if not cleaned:
        return
    if nodes and nodes[-1].get("type") == "text" and nodes[-1].get("marks", []) == marks:
        nodes[-1]["text"] += cleaned
    else:
        node: dict[str, Any] = {"type": "text", "text": cleaned}
        if marks:
            node["marks"] = marks
        nodes.append(node)


def parse_inline_to_segments(
    text: str,
    image_map: dict[str, dict[str, Any]],
    marks: list[dict[str, Any]] | None = None,
) -> list[dict[str, Any]]:
    """Parse MediaWiki inline markup into a sequence of inline TipTap nodes AND block sentinels.

    Block sentinels (`{"_block": <TipTap block node>}`) are emitted for `examImage` and display
    math so callers can split a paragraph around block-level atoms cleanly.
    """
    active_marks = list(marks or [])
    out: list[dict[str, Any]] = []
    pos = 0

    for m in _INLINE_TOKEN_RE.finditer(text):
        if m.start() > pos:
            _append_text(out, text[pos:m.start()], active_marks)
        pos = m.end()

        kind = m.lastgroup
        raw_tok = m.group(0)

        if kind == "math":
            inner = _normalize_latex_for_katex(re.sub(r"^<math\b[^>]*>|</math>$", "", raw_tok, flags=re.IGNORECASE))
            if inner:
                out.append({"type": "inlineMath", "attrs": {"latex": inner}})
        elif kind == "dollar_math":
            inner = _normalize_latex_for_katex(m.group("dm_inner") or "")
            # Guard against currency like "$100 to $200" (if inner has spaces + words with no math ops)
            if inner and (len(inner) <= 3 or re.search(r"[\\^_{}=+\-*/<>()\[\]|]", inner)):
                out.append({"type": "inlineMath", "attrs": {"latex": inner}})
            else:
                _append_text(out, raw_tok, active_marks)
        elif kind == "br":
            out.append({"type": "hardBreak"})
        elif kind == "wikicat":
            continue
        elif kind == "wikifile":
            fm = WIKI_FILE_RE.match(raw_tok)
            if fm:
                fname = urllib.parse.unquote(fm.group(1)).strip().strip("\u200e\u200f")
                ext = fname.rsplit(".", 1)[-1].lower() if "." in fname else ""
                key = normalize_wiki_filename(fname)
                if ext in IMAGE_EXTS and key in image_map:
                    im = image_map[key]
                    attrs: dict[str, Any] = {"uuid": im["uuid"]}
                    if im.get("width"):
                        attrs["width"] = im["width"]
                    if im.get("height"):
                        attrs["height"] = im["height"]
                    out.append({"_block": {"type": "examImage", "attrs": attrs}})
                else:
                    # Non-image attachment (PDF/DOCX) or missing image: keep readable reference
                    _append_text(out, f"({fname})", active_marks)
        elif kind == "wikilink":
            inner = raw_tok[2:-2].strip()
            if re.match(r"^https?://", inner, re.IGNORECASE):
                parts = re.split(r"\s*\|\s*", inner, maxsplit=1) if "|" in inner else inner.split(None, 1)
                href = parts[0].strip()
                label = parts[1].strip() if len(parts) > 1 and parts[1].strip() else href
                link_marks = _merge_marks(active_marks, {"type": "link", "attrs": {"href": href}})
                _append_text(out, label, link_marks)
            else:
                label = inner.split("|", 1)[1] if "|" in inner else inner
                _append_text(out, label, active_marks)
        elif kind == "extlink":
            inner = raw_tok[1:-1].strip()
            parts = inner.split(None, 1)
            href = parts[0]
            label = parts[1] if len(parts) > 1 else href
            link_marks = _merge_marks(active_marks, {"type": "link", "attrs": {"href": href}})
            _append_text(out, label, link_marks)
        elif kind == "html_bold":
            inner = re.sub(r"^<(?:b|strong)\b[^>]*>|</(?:b|strong)>$", "", raw_tok, flags=re.IGNORECASE)
            out.extend(parse_inline_to_segments(inner, image_map, _merge_marks(active_marks, {"type": "bold"})))
        elif kind == "html_italic":
            inner = re.sub(r"^<(?:i|em)\b[^>]*>|</(?:i|em)>$", "", raw_tok, flags=re.IGNORECASE)
            out.extend(parse_inline_to_segments(inner, image_map, _merge_marks(active_marks, {"type": "italic"})))
        elif kind == "html_code":
            inner = re.sub(r"^<(?:code|tt)\b[^>]*>|</(?:code|tt)>$", "", raw_tok, flags=re.IGNORECASE)
            _append_text(out, inner, _merge_marks(active_marks, {"type": "code"}))
        elif kind == "html_u":
            inner = re.sub(r"^<u\b[^>]*>|</u>$", "", raw_tok, flags=re.IGNORECASE)
            out.extend(parse_inline_to_segments(inner, image_map, _merge_marks(active_marks, {"type": "underline"})))
        elif kind == "html_s":
            inner = re.sub(r"^<(?:s|del|strike)\b[^>]*>|</(?:s|del|strike)>$", "", raw_tok, flags=re.IGNORECASE)
            out.extend(parse_inline_to_segments(inner, image_map, _merge_marks(active_marks, {"type": "strike"})))
        elif kind == "html_sub":
            inner = re.sub(r"^<sub\b[^>]*>|</sub>$", "", raw_tok, flags=re.IGNORECASE)
            _append_text(out, inner.translate(_SUB_MAP), active_marks)
        elif kind == "html_sup":
            inner = re.sub(r"^<sup\b[^>]*>|</sup>$", "", raw_tok, flags=re.IGNORECASE)
            _append_text(out, inner.translate(_SUP_MAP), active_marks)
        elif kind == "bolditalic":
            inner = m.group("bi_inner") or ""
            m2 = _merge_marks(_merge_marks(active_marks, {"type": "bold"}), {"type": "italic"})
            out.extend(parse_inline_to_segments(inner, image_map, m2))
        elif kind == "bold":
            inner = m.group("b_inner") or ""
            out.extend(parse_inline_to_segments(inner, image_map, _merge_marks(active_marks, {"type": "bold"})))
        elif kind == "italic":
            inner = m.group("i_inner") or ""
            out.extend(parse_inline_to_segments(inner, image_map, _merge_marks(active_marks, {"type": "italic"})))

    if pos < len(text):
        _append_text(out, text[pos:], active_marks)

    return out


def _trim_inline_nodes(nodes: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Trim leading/trailing whitespace-only text nodes and strip outer spaces."""
    nodes = [n for n in nodes if not (n.get("type") == "text" and not n.get("text"))]
    while nodes and nodes[0].get("type") == "text" and not nodes[0]["text"].strip():
        nodes.pop(0)
    while nodes and nodes[-1].get("type") == "text" and not nodes[-1]["text"].strip():
        nodes.pop()
    if nodes and nodes[0].get("type") == "text":
        nodes[0] = {**nodes[0], "text": nodes[0]["text"].lstrip()}
        if not nodes[0]["text"]:
            nodes.pop(0)
    if nodes and nodes[-1].get("type") == "text":
        nodes[-1] = {**nodes[-1], "text": nodes[-1]["text"].rstrip()}
        if not nodes[-1]["text"]:
            nodes.pop()
    return nodes


def segments_to_blocks(
    segments: list[dict[str, Any]],
    wrapper_type: str = "paragraph",
    wrapper_attrs: dict[str, Any] | None = None,
) -> list[dict[str, Any]]:
    """Split inline segments around `_block` sentinels into valid TipTap block nodes."""
    blocks: list[dict[str, Any]] = []
    buf: list[dict[str, Any]] = []

    def flush_buf() -> None:
        nonlocal buf
        cleaned = _trim_inline_nodes(buf)
        buf = []
        if not cleaned:
            return
        # If the entire paragraph is a single inlineMath, promote to blockMath only when caller wants paragraph
        blk: dict[str, Any] = {"type": wrapper_type, "content": cleaned}
        if wrapper_attrs:
            blk["attrs"] = wrapper_attrs
        blocks.append(blk)

    for seg in segments:
        if "_block" in seg:
            flush_buf()
            blocks.append(seg["_block"])
        else:
            buf.append(seg)
    flush_buf()
    return blocks


def _parse_wiki_table_lines(table_lines: list[str], image_map: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """Flatten a MediaWiki `{| ... |}` table into readable TipTap paragraphs/bullets."""
    rows: list[list[str]] = []
    cur_row: list[str] = []
    for ln in table_lines:
        s = ln.strip()
        if s.startswith("{|") or s.startswith("|}") or s.startswith("|+"):
            continue
        if s.startswith("|-"):
            if cur_row:
                rows.append(cur_row)
                cur_row = []
            continue
        if s.startswith("!") or s.startswith("|"):
            sep = "!!" if s.startswith("!") else "||"
            body = s[1:]
            for cell in body.split(sep):
                # Strip cell style attributes before single '|'
                if "|" in cell and "[[" not in cell.split("|", 1)[0]:
                    cell = cell.split("|", 1)[1]
                cell = cell.strip()
                if cell:
                    cur_row.append(cell)
        elif cur_row:
            cur_row[-1] += " " + s
    if cur_row:
        rows.append(cur_row)

    blocks: list[dict[str, Any]] = []
    for row in rows:
        joined = " | ".join(row)
        segs = parse_inline_to_segments(joined, image_map)
        blocks.extend(segments_to_blocks(segs))
    return blocks


_QUESTION_PREFIX_RE = re.compile(
    r"^(?:"
    r"(?:vraag|question|oefening|exercise|opgave|probleem|problem|q)\s*\d+\s*[:.\-–)]\s*"
    r"|\d{1,2}\s*[.)]\s+"
    r"|\d{1,2}\s*:\s+"
    r")",
    re.IGNORECASE,
)


def _strip_outer_question_marker(line: str) -> str:
    """Strip outer list bullet or leading '1.' / 'Vraag 1:' from the first line of a question."""
    s = re.sub(r"^[ \t]*[*#•\-][ \t]*[:;]*[ \t]*", "", line)
    # Strip leading bold-wrapped "Vraag 1:" or plain "1." / "1)" / "Vraag 1:"
    s = re.sub(
        r"^(?:'{2,3})?(?:vraag|question|oefening|exercise|opgave|probleem|problem|q)\s*\d+\s*[:.\-–)]?(?:'{2,3})?\s*[:.\-–]?\s*",
        "",
        s,
        flags=re.IGNORECASE,
    )
    s = _QUESTION_PREFIX_RE.sub("", s, count=1)
    return s.strip()


def _parse_nested_list(
    list_entries: list[tuple[int, str, str]],
    image_map: dict[str, dict[str, Any]],
) -> list[dict[str, Any]]:
    """Convert `(depth, kind ['*'|'#'], text)` entries into nested TipTap bulletList/orderedList."""
    if not list_entries:
        return []

    def build_level(idx: int, min_depth: int) -> tuple[list[dict[str, Any]], int]:
        lists: list[dict[str, Any]] = []
        cur_list_type: str | None = None
        cur_items: list[dict[str, Any]] = []

        def flush_list() -> None:
            nonlocal cur_list_type, cur_items
            if cur_list_type and cur_items:
                lists.append({"type": cur_list_type, "content": cur_items})
            cur_list_type = None
            cur_items = []

        while idx < len(list_entries):
            depth, kind, text = list_entries[idx]
            if depth < min_depth:
                break
            list_type = "orderedList" if kind == "#" else "bulletList"
            if depth > min_depth:
                # Attach deeper nested list to the previous listItem (or create wrapper item)
                sub_lists, idx = build_level(idx, depth)
                if cur_items:
                    cur_items[-1]["content"].extend(sub_lists)
                else:
                    if cur_list_type is None:
                        cur_list_type = list_type
                    cur_items.append({
                        "type": "listItem",
                        "content": [{"type": "paragraph", "content": [{"type": "text", "text": "…"}]}, *sub_lists],
                    })
                continue

            if cur_list_type is not None and cur_list_type != list_type:
                flush_list()
            cur_list_type = list_type

            item_blocks = _line_to_blocks(text, image_map)
            if not item_blocks:
                item_blocks = [{"type": "paragraph", "content": [{"type": "text", "text": "…"}]}]
            elif item_blocks[0].get("type") == "blockMath":
                # StarterKit's listItem schema requires `paragraph block*` as its first child.
                # Inside a list item, render standalone math as inlineMath inside a paragraph.
                latex = (item_blocks[0].get("attrs") or {}).get("latex") or ""
                item_blocks[0] = {
                    "type": "paragraph",
                    "content": [{"type": "inlineMath", "attrs": {"latex": latex}}],
                }
            elif item_blocks[0].get("type") != "paragraph":
                # E.g. examImage as first block inside a listItem -> prepend an empty paragraph.
                item_blocks = [{"type": "paragraph"}, *item_blocks]
            cur_items.append({"type": "listItem", "content": item_blocks})
            idx += 1

        flush_list()
        return lists, idx

    min_d = min(d for d, _, _ in list_entries)
    out, _ = build_level(0, min_d)
    return out


def _line_to_blocks(line: str, image_map: dict[str, dict[str, Any]]) -> list[dict[str, Any]]:
    """Convert a single non-list content line into TipTap block(s), promoting standalone math."""
    s = re.sub(r"^[ \t]*[:;]+[ \t]*", "", line).strip()
    if not s:
        return []

    # Standalone <math>...</math> or $$...$$ line -> blockMath
    m_math = re.fullmatch(r"<math\b[^>]*>(.*?)</math>", s, flags=re.IGNORECASE | re.DOTALL)
    if m_math:
        latex = _normalize_latex_for_katex(m_math.group(1))
        if latex:
            return [{"type": "blockMath", "attrs": {"latex": latex}}]
    m_disp = re.fullmatch(r"\$\$(.+?)\$\$", s, flags=re.DOTALL)
    if m_disp:
        latex = _normalize_latex_for_katex(m_disp.group(1))
        if latex:
            return [{"type": "blockMath", "attrs": {"latex": latex}}]

    segs = parse_inline_to_segments(s, image_map)
    return segments_to_blocks(segs)


def wikitext_lines_to_blocks(
    raw_lines: list[str],
    image_map: dict[str, dict[str, Any]],
    *,
    is_question: bool = False,
    as_heading: bool = False,
) -> list[dict[str, Any]]:
    """Convert a slice of raw MediaWiki lines into valid TipTap block nodes."""
    # Pre-process multiline <math>...</math> and wiki tables `{| ... |}`
    joined = "\n".join(raw_lines)
    # Collapse multiline <math> onto single lines so line-by-line parsing keeps them intact
    joined = re.sub(
        r"<math\b[^>]*>.*?</math>",
        lambda m: re.sub(r"\s*\n\s*", " ", m.group(0)),
        joined,
        flags=re.IGNORECASE | re.DOTALL,
    )
    lines = joined.splitlines()

    if as_heading:
        text = " ".join(re.sub(r"^[ \t]*[*#:;]+[ \t]*", "", ln).strip() for ln in lines if ln.strip())
        # Strip outer '''bold''' wrapper on headings so heading isn't double-bolded
        text = re.sub(r"^'{2,3}(.+?)'{2,3}:?$", r"\1", text.strip()).rstrip(":")
        segs = parse_inline_to_segments(text, image_map)
        blocks = segments_to_blocks(segs, wrapper_type="heading", wrapper_attrs={"level": 3})
        return blocks

    blocks: list[dict[str, Any]] = []
    list_buf: list[tuple[int, str, str]] = []
    table_buf: list[str] | None = None
    code_buf: list[str] | None = None
    first_content_seen = False
    outer_list_depth = 0

    def flush_lists() -> None:
        nonlocal list_buf
        if list_buf:
            blocks.extend(_parse_nested_list(list_buf, image_map))
            list_buf = []

    for ln in lines:
        s = ln.rstrip()

        # <pre> / <syntaxhighlight> / <source> code blocks
        if code_buf is not None:
            clean_ln = re.sub(r"^[ \t]*[*#:;]+", "", s)
            m_end = re.search(r"</(?:pre|syntaxhighlight|source)\s*>", clean_ln, flags=re.IGNORECASE)
            if m_end:
                before = clean_ln[:m_end.start()]
                if before:
                    code_buf.append(before)
                code_text = html.unescape("\n".join(code_buf)).strip("\n")
                if code_text:
                    blocks.append({"type": "codeBlock", "content": [{"type": "text", "text": code_text}]})
                code_buf = None
            else:
                code_buf.append(clean_ln)
            continue

        m_code_start = re.match(
            r"^[ \t]*[*#:;]*[ \t]*<(?:pre|syntaxhighlight|source)\b[^>]*>(.*)$",
            s,
            flags=re.IGNORECASE,
        )
        if m_code_start:
            flush_lists()
            rest = m_code_start.group(1)
            m_inline_end = re.search(r"</(?:pre|syntaxhighlight|source)\s*>", rest, flags=re.IGNORECASE)
            if m_inline_end:
                code_text = html.unescape(rest[:m_inline_end.start()]).strip("\n")
                if code_text:
                    blocks.append({"type": "codeBlock", "content": [{"type": "text", "text": code_text}]})
            else:
                code_buf = [rest] if rest else []
            first_content_seen = True
            continue

        if is_effective_empty(s):
            # A bare `#` at the very start of a question sets outer_list_depth=1 so following `##` become depth 1
            if is_question and not first_content_seen and _BARE_HASH_RE.match(s):
                outer_list_depth = 1
                first_content_seen = True
            else:
                flush_lists()
            continue

        # Wiki table handling
        if table_buf is not None:
            table_buf.append(s)
            if s.strip().startswith("|}"):
                blocks.extend(_parse_wiki_table_lines(table_buf, image_map))
                table_buf = None
            continue
        if s.strip().startswith("{|"):
            flush_lists()
            table_buf = [s]
            continue

        # Continuation lines `#:` / `*:` inside a list item are plain paragraphs, not new list bullets
        m_cont = re.match(r"^[ \t]*[*#]+[:;]+[ \t]*(.*)$", s)
        if m_cont:
            flush_lists()
            first_content_seen = True
            blocks.extend(_line_to_blocks(m_cont.group(1), image_map))
            continue

        m_list = re.match(r"^[ \t]*([*#]+)[ \t]*(.*)$", s)
        m_dash = re.match(r"^[ \t]*[-•][ \t]+(.*)$", s) if not m_list else None

        if is_question and not first_content_seen:
            first_content_seen = True
            if m_list:
                outer_list_depth = len(m_list.group(1))
            cleaned_first = _strip_outer_question_marker(s)
            blocks.extend(_line_to_blocks(cleaned_first, image_map))
            continue

        first_content_seen = True

        if m_list:
            markers = m_list.group(1)
            body = m_list.group(2).strip()
            depth = len(markers)
            kind = markers[-1]
            # If the question itself started with `#` (outer_list_depth=1), a `##` sub-item
            # becomes a depth-1 list inside the question card!
            eff_depth = max(1, depth - outer_list_depth) if is_question and depth > outer_list_depth else depth
            list_buf.append((eff_depth, kind, body))
        elif m_dash:
            list_buf.append((1, "*", m_dash.group(1).strip()))
        else:
            flush_lists()
            blocks.extend(_line_to_blocks(s, image_map))

    if code_buf is not None:
        code_text = html.unescape("\n".join(code_buf)).strip("\n")
        if code_text:
            blocks.append({"type": "codeBlock", "content": [{"type": "text", "text": code_text}]})
    if table_buf is not None:
        blocks.extend(_parse_wiki_table_lines(table_buf, image_map))
    flush_lists()

    return blocks


def build_exam_question_node(
    uid: str,
    title: str,
    sittings: list[str],
    content_blocks: list[dict[str, Any]],
) -> dict[str, Any] | None:
    """Assemble a valid TipTap `examQuestion` node, ensuring non-empty `block+` content."""
    if not content_blocks:
        return None
    attrs: dict[str, Any] = {
        "id": uid,
        "title": (title or "").strip()[:MAX_QUESTION_TITLE],
        "sittings": list(dict.fromkeys(sittings)),
    }
    return {
        "type": "examQuestion",
        "attrs": attrs,
        "content": content_blocks,
    }


def extract_plain_meta_comment(raw_lines: list[str]) -> str:
    """Convert raw MediaWiki meta-comment lines into clean plain text for Category 7 (Examen)."""
    import extract_wiki_comments as ewc

    raw = "\n".join(raw_lines)
    # Handle accidental double-bracket external links like [[https://docs.google.com/...|label]]
    raw = re.sub(
        r"\[\[\s*(https?://[^|\]]+?)\s*\|\s*([^\]]+?)\s*\]\]",
        r"[\1 \2]",
        raw,
        flags=re.IGNORECASE,
    )
    raw = re.sub(r"\[\[\s*(https?://[^\]]+?)\s*\]\]", r"\1", raw, flags=re.IGNORECASE)
    cleaned = ewc.clean_wikitext(raw)
    return ewc.strip_leading_year(cleaned).strip()
