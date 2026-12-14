#!/usr/bin/env python3
"""Run local 33B MoE Qwen 4 (or any OpenAI-compatible LLM endpoint) as a zero-loss
line-index segmentator over the `llm_needed` exam sections from `wiki_exams_extracted.json`.

The LLM NEVER rewrites or copies exam text: it only emits 1-based line ranges (`start_line`,
`end_line`), exam period/year splits, sitting tags, and classification into:
  - `exams[].blocks[]` (`question` | `note` | `heading`)
  - `meta_comments[]` (general exam commentary to move to Category 7 "Examen")
  - `noise_lines` (boilerplate / file-pointer noise to drop)
  - `sitting_header_lines` (standalone sitting/date headers captured in `exams[].sittings`)

Every output is strictly verified by `wiki_tiptap.validate_segmentation_plan` (100% coverage
of non-empty lines, zero overlaps, valid sitting IDs and enums). Failures automatically retry
once with the exact validator diagnostics; stubborn failures go to `wiki_exams_quarantine.json`.

Checkpoints after every section to `migration_data/wiki_exams_llm_plans.jsonl`, so it is safe
to Ctrl+C and resume anytime.

Examples:
    # Canary test on 20 sections against local llama-server / vLLM / Ollama:
    python3 scripts/wiki_migration/segment_wiki_exams_llm.py \
        --base-url http://localhost:8080/v1 \
        --model qwen4-33b-moe \
        --limit 20 --concurrency 4

    # Full run (resumes automatically):
    python3 scripts/wiki_migration/segment_wiki_exams_llm.py \
        --base-url http://localhost:11434/v1 \
        --model qwen4:33b-moe \
        --concurrency 6
"""

from __future__ import annotations

import argparse
import concurrent.futures
import json
import os
import re
import sys
import threading
import time
import urllib.error
import urllib.request
from collections import Counter
from datetime import datetime
from pathlib import Path
from typing import Any

SCRIPT_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(SCRIPT_DIR))
import wiki_tiptap as wt  # noqa: E402

REPO_ROOT = SCRIPT_DIR.parents[1]
DATA_DIR = REPO_ROOT / "migration_data"
EXTRACTED_FILE = DATA_DIR / "wiki_exams_extracted.json"
PLANS_JSONL = DATA_DIR / "wiki_exams_llm_plans.jsonl"
QUARANTINE_FILE = DATA_DIR / "wiki_exams_quarantine.json"

SYSTEM_PROMPT = """\
Je bent een precieze data-segmentator die historische KU Leuven VTK-vakwiki examensecties \
omzet naar een compact lijnnummer-plan voor Burgieclan Exam Reconstructions.

BELANGRIJKSTE REGEL:
- Herschrijf of kopieer NOOIT de tekst van examenvragen.
- Geef ENKEL 1-gebaseerde lijnnummers (`start_line`, `end_line`) en gestructureerde metadata terug.
- ELKE niet-lege lijn (behalve puur opmaaklijnen zoals `#` of `*`) moet in PRECIES ÉÉN categorie vallen:
  1. `exams[].blocks[]` (`type`: "question", "note", of "heading")
  2. `meta_comments[]` (algemene mening/tip/examenbeleid die naar categorie "Examen" verhuist)
  3. `noise_lines` (zinloze ruis/placeholders zoals "Zie bestanden onderaan", "Check Wina wiki", "Voorbeeldexamen onderaan")
  4. `sitting_header_lines` (losse kopregels die ENKEL een zitting/dag/reeks/kleur benoemen zoals `'''08/06/2012 (voormiddag)'''` of `(rode vragen)`, waarvan het label in `exams[].sittings` staat)

REGELS VOOR CLASSIFICATIE:
- `classification`:
  - `"exam"`: bevat examenvragen (en eventueel korte ruis/zitting-koppen), geen losse meta-comments.
  - `"meta_comment"`: bevat GEEN examenvragen, enkel bruikbare algemene uitleg/oordeel/tip over het examen van het vak (bv. "Examen is gesloten boek geworden", "Examenvragen van prof X zijn niet representatief", "Permanente evaluatie").
  - `"noise"`: bevat enkel ruis/placeholders/verwijzingen zonder eigenlijke vragen of bruikbare feedback (bv. "Zie bestanden", "See pdf below", "Succes ermee!").
  - `"mixed"`: bevat zowel examenvragen ALS een echte algemene vak-/examenbeoordeling die losstaat van individuele vragen (bv. "Zeer vriendelijke prof op het mondeling").
- LET OP voor `meta_comments`:
  - Een opmerking, hint of antwoord bij een SPECIFIEKE vraag hoort BINNEN dat `"question"`-blok, NIET in `meta_comments`.
  - Korte groeten/afsluitingen zoals `"succes ermee!"` of `"veel succes"` zijn `noise_lines`, GEEN `meta_comments`.

REGELS VOOR EXAMENS & PERIODES:
- `period` is één van: `"january"` (dec/jan/feb), `"june"` (mei/jun/jul), `"august"` (aug/sep/herexamen/resit/2e of 3e zit), of `"unknown"` (enkel als er echt geen periode af te leiden valt).
- Gebruik de meegegeven context (`academic_year`, `period`, `sitting_label`, `course_semesters`), tenzij de tekst zelf expliciet een ANDERE periode of MEERDERE periodes/jaren bevat: splits dan in aparte objecten in `exams[]`.
- `academic_year` heeft formaat `"YYYY-YYYY"` (bv. `"2019-2020"`). Let op: januari/juni/augustus 2020 horen bij `"2019-2020"`; december 2019 hoort ook bij `"2019-2020"`.

REGELS VOOR ZITTINGEN (`sittings`):
- Maak enkel `sittings` aan als er expliciete examendagen, tijdsloten, reeksen, groepen of kleuren zijn (bv. `"08/06/2012 (voormiddag)"`, `"Rode vragen"`, `"Reeks 1"`, of de meegegeven `sitting_label`).
- Houd elk sitting `label` kort (max 40 tekens) en geef korte IDs (`"s1"`, `"s2"`, ...).
- Tag elke `"question"` met de bijhorende `sittings` IDs (of `[]` als het examen geen zittingen heeft).

REGELS VOOR BLOKKEN (`blocks`):
- `"question"`: één volledige examenvraag, INCLUSIEF al haar deelvragen (`a)`, `b)`, `##`, `**`), meerkeuze-opties, opmerkingen/antwoorden bij die vraag, codeblokken, formules en bijhorende `[[File:...]]` afbeeldingen! Splits deelvragen of meerkeuze-opties NOOIT op in aparte `"question"`-blokken.
- `"title"`: laat standaard `""`! Vul enkel een korte titel in (max 80 tekens) als de originele tekst zelf expliciet een korte kop/onderwerptitel boven die vraag zet. Verzin GEEN eigen samenvattingstitels.
- `"heading"`: een korte deelkop binnen het examen (bv. `"Deel 1: Theorie"`, `"Oefeningen"`, `"Prof. Hughes"`). Zet `sittings` altijd op `[]` voor headings en notes.
- `"note"`: algemene exameninformatie die bij DAT examen hoort (bv. `"Gesloten boek, 3u tijd, mondeling met schriftelijke voorbereiding"`, `"20 min voorbereiding"`).
- Een `exams[]`-item MOET minstens één `"question"`-blok bevatten. Als er geen enkele vraag is, gebruik `"meta_comment"` of `"noise"`.
"""

RESPONSE_SCHEMA: dict[str, Any] = {
    "type": "object",
    "additionalProperties": False,
    "required": ["classification", "exams", "meta_comments", "noise_lines", "sitting_header_lines"],
    "properties": {
        "classification": {"type": "string", "enum": ["exam", "meta_comment", "noise", "mixed"]},
        "exams": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["academic_year", "period", "sittings", "blocks"],
                "properties": {
                    "academic_year": {"type": ["string", "null"]},
                    "period": {"type": "string", "enum": ["january", "june", "august", "unknown"]},
                    "sittings": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": False,
                            "required": ["id", "label"],
                            "properties": {
                                "id": {"type": "string"},
                                "label": {"type": "string"},
                            },
                        },
                    },
                    "blocks": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "additionalProperties": False,
                            "required": ["type", "title", "sittings", "start_line", "end_line"],
                            "properties": {
                                "type": {"type": "string", "enum": ["question", "note", "heading"]},
                                "title": {"type": "string"},
                                "sittings": {"type": "array", "items": {"type": "string"}},
                                "start_line": {"type": "integer", "minimum": 1},
                                "end_line": {"type": "integer", "minimum": 1},
                            },
                        },
                    },
                },
            },
        },
        "meta_comments": {
            "type": "array",
            "items": {
                "type": "object",
                "additionalProperties": False,
                "required": ["start_line", "end_line", "academic_year"],
                "properties": {
                    "start_line": {"type": "integer", "minimum": 1},
                    "end_line": {"type": "integer", "minimum": 1},
                    "academic_year": {"type": ["string", "null"]},
                },
            },
        },
        "noise_lines": {
            "type": "array",
            "items": {"type": "integer", "minimum": 1},
        },
        "sitting_header_lines": {
            "type": "array",
            "items": {"type": "integer", "minimum": 1},
        },
    },
}


def build_user_prompt(sec: dict[str, Any]) -> str:
    numbered = wt.format_numbered_lines(sec["raw"])
    lines = wt.split_raw_lines(sec["raw"])
    non_empty_nums = [i for i, ln in enumerate(lines, 1) if not wt.is_effective_empty(ln)]
    meta = {
        "course_code": sec["course_code"],
        "course_name": sec["course_name"],
        "course_semesters": sec["course_semesters"],
        "heading_path": sec["heading_path"],
        "heading_role": sec["heading_role"],
        "default_academic_year": sec["academic_year"],
        "default_period": sec["period"] or "unknown",
        "period_source": sec["period_source"],
        "default_sitting_label": sec["sitting_label"],
        "first_seen_revision": sec["first_seen"],
        "total_lines": len(lines),
        "non_empty_line_count": len(non_empty_nums),
    }
    return (
        "CONTEXT:\n"
        + json.dumps(meta, ensure_ascii=False, indent=2)
        + "\n\nGENUMMERDE WIKITEXT LIJNEN (dek ALLE niet-lege lijnen exact één keer):\n"
        + numbered
    )


def extract_json_from_content(text: str) -> dict[str, Any]:
    """Parse JSON even if wrapped in ```json fences or preceded by <think>...</think>."""
    cleaned = re.sub(r"<think>.*?</think>", "", text, flags=re.DOTALL).strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*", "", cleaned)
        cleaned = re.sub(r"\s*```$", "", cleaned)
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        m = re.search(r"\{.*\}", cleaned, flags=re.DOTALL)
        if m:
            return json.loads(m.group(0))
        raise


def call_openai_compatible(
    base_url: str,
    api_key: str,
    model: str,
    messages: list[dict[str, str]],
    *,
    use_json_schema: bool,
    enable_thinking: bool,
    timeout: int,
    max_tokens: int,
    temperature: float,
) -> tuple[str, dict[str, Any]]:
    url = base_url.rstrip("/") + "/chat/completions"
    payload: dict[str, Any] = {
        "model": model,
        "messages": messages,
        "temperature": temperature,
        "max_tokens": max_tokens,
    }
    if use_json_schema:
        payload["response_format"] = {
            "type": "json_schema",
            "json_schema": {
                "name": "wiki_exam_segmentation_plan",
                "strict": True,
                "schema": RESPONSE_SCHEMA,
            },
        }
    else:
        payload["response_format"] = {"type": "json_object"}

    # Qwen 3/4 hybrid-thinking control (supported by vLLM, SGLang, llama-server, Ollama >=0.9)
    if not enable_thinking:
        payload["chat_template_kwargs"] = {"enable_thinking": False}
        payload["reasoning_effort"] = "none"

    data = json.dumps(payload).encode("utf-8")
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    req = urllib.request.Request(url, data=data, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        err_body = exc.read().decode("utf-8", errors="replace")
        # Fallback if server rejects chat_template_kwargs / reasoning_effort / strict json_schema
        if exc.code in (400, 422) and ("chat_template_kwargs" in err_body or "reasoning_effort" in err_body or "json_schema" in err_body):
            payload.pop("chat_template_kwargs", None)
            payload.pop("reasoning_effort", None)
            if "json_schema" in err_body:
                payload["response_format"] = {"type": "json_object"}
            req2 = urllib.request.Request(url, data=json.dumps(payload).encode("utf-8"), headers=headers, method="POST")
            with urllib.request.urlopen(req2, timeout=timeout) as resp2:
                body = json.loads(resp2.read().decode("utf-8"))
        else:
            raise RuntimeError(f"HTTP {exc.code}: {err_body[:500]}") from exc

    choice = body["choices"][0]
    content = choice["message"].get("content") or ""
    usage = body.get("usage") or {}
    return content, usage


def normalize_plan_defaults(sec: dict[str, Any], plan: dict[str, Any]) -> dict[str, Any]:
    """Fill safe defaults (section_id, fallback academic_year/period if omitted) without hiding errors."""
    plan = dict(plan)
    plan["section_id"] = sec["section_id"]
    for ex in plan.get("exams") or []:
        if not ex.get("academic_year"):
            ex["academic_year"] = sec["academic_year"]
        if not ex.get("period"):
            ex["period"] = sec["period"] or "unknown"
        ex["period_source"] = "llm_segmented"
        for sit in ex.get("sittings") or []:
            if isinstance(sit.get("label"), str):
                sit["label"] = sit["label"].strip()[:wt.MAX_SITTING_LABEL]
        for blk in ex.get("blocks") or []:
            if isinstance(blk.get("title"), str):
                blk["title"] = blk["title"].strip()[:wt.MAX_QUESTION_TITLE]
    for mc in plan.get("meta_comments") or []:
        if not mc.get("academic_year"):
            mc["academic_year"] = sec["academic_year"]
    return plan


def process_section(
    sec: dict[str, Any],
    args: argparse.Namespace,
) -> tuple[str, dict[str, Any] | None, dict[str, Any] | None, dict[str, int]]:
    """Run up to 2 attempts on `sec`. Returns (status, valid_plan, quarantine_entry, token_usage)."""
    messages = [
        {"role": "system", "content": SYSTEM_PROMPT},
        {"role": "user", "content": build_user_prompt(sec)},
    ]
    total_usage = {"prompt_tokens": 0, "completion_tokens": 0}
    last_raw = ""
    last_errors: list[str] = []

    n_lines = len(wt.split_raw_lines(sec["raw"]))
    for attempt in range(1, args.retries + 2):
        enable_thinking = (
            args.thinking == "on"
            or (args.thinking == "auto" and attempt > 1)
        )
        # With thinking enabled, vLLM counts reasoning_content + content against max_tokens.
        # Give generous headroom (up to 32k on 262k-context models) so JSON is never truncated.
        if enable_thinking:
            max_toks = min(32768, max(args.max_tokens, 8192, n_lines * 100))
        else:
            max_toks = min(16384, max(args.max_tokens, n_lines * 45))
        try:
            raw_content, usage = call_openai_compatible(
                base_url=args.base_url,
                api_key=args.api_key,
                model=args.model,
                messages=messages,
                use_json_schema=not args.no_json_schema,
                enable_thinking=enable_thinking,
                timeout=args.timeout,
                max_tokens=max_toks,
                temperature=(0.4 if enable_thinking else (0.0 if attempt == 1 else 0.15)),
            )
            total_usage["prompt_tokens"] += int(usage.get("prompt_tokens", 0))
            total_usage["completion_tokens"] += int(usage.get("completion_tokens", 0))
            last_raw = raw_content
            parsed = extract_json_from_content(raw_content)
            parsed = normalize_plan_defaults(sec, parsed)
            errors = wt.validate_segmentation_plan(sec["raw"], parsed)
            if not errors:
                parsed["_attempts"] = attempt
                parsed["_model"] = args.model
                return "ok", parsed, None, total_usage
            last_errors = errors
        except Exception as exc:
            last_errors = [f"exception: {exc}"]

        # Feed exact validator errors back for retry
        if attempt <= args.retries:
            messages.append({"role": "assistant", "content": last_raw[:4000] or "{}"})
            messages.append({
                "role": "user",
                "content": (
                    "Je vorige JSON had validatiefouten:\n- "
                    + "\n- ".join(last_errors[:12])
                    + "\n\nHerstel ALLE fouten en geef opnieuw een volledig geldig JSON-plan terug "
                    "waarin elke niet-lege lijn precies één keer voorkomt."
                ),
            })

    quarantine = {
        "section_id": sec["section_id"],
        "course_code": sec["course_code"],
        "heading_path": sec["heading_path"],
        "academic_year": sec["academic_year"],
        "period": sec["period"],
        "triage_reasons": sec["triage_reasons"],
        "errors": last_errors,
        "last_raw_response": last_raw[:4000],
    }
    return "quarantine", None, quarantine, total_usage


def load_existing_plans(path: Path) -> dict[str, dict[str, Any]]:
    done: dict[str, dict[str, Any]] = {}
    if not path.exists():
        return done
    for line in path.read_text().splitlines():
        if not line.strip():
            continue
        obj = json.loads(line)
        sid = obj.get("section_id")
        if sid:
            done[sid] = obj
    return done


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base-url", default=os.environ.get("LLM_BASE_URL", "http://localhost:8080/v1"))
    ap.add_argument("--api-key", default=os.environ.get("LLM_API_KEY", ""))
    ap.add_argument("--model", default=os.environ.get("LLM_MODEL", "qwen4"))
    ap.add_argument("--concurrency", type=int, default=4)
    ap.add_argument("--timeout", type=int, default=180)
    ap.add_argument("--max-tokens", type=int, default=3072)
    ap.add_argument("--retries", type=int, default=1)
    ap.add_argument("--thinking", choices=("auto", "off", "on"), default="on")
    ap.add_argument("--no-json-schema", action="store_true", help="Use json_object instead of strict json_schema")
    ap.add_argument("--limit", type=int, default=0, help="Process at most N pending sections (0 = all)")
    ap.add_argument("--only-ids", default="", help="Comma-separated section_ids to run")
    ap.add_argument("--retry-quarantine", action="store_true", help="Only re-run sections currently in quarantine")
    ap.add_argument("--input", type=Path, default=EXTRACTED_FILE)
    ap.add_argument("--output", type=Path, default=PLANS_JSONL)
    ap.add_argument("--quarantine", type=Path, default=QUARANTINE_FILE)
    args = ap.parse_args()

    extracted = json.loads(args.input.read_text())
    all_llm = [s for s in extracted["sections"] if s["triage"] == "llm_needed"]
    done = load_existing_plans(args.output)

    if args.only_ids:
        wanted = {x.strip() for x in args.only_ids.split(",") if x.strip()}
        pending = [s for s in all_llm if s["section_id"] in wanted]
    elif args.retry_quarantine and args.quarantine.exists():
        q_ids = {x["section_id"] for x in json.loads(args.quarantine.read_text())}
        pending = [s for s in all_llm if s["section_id"] in q_ids and s["section_id"] not in done]
    else:
        pending = [s for s in all_llm if s["section_id"] not in done]

    # Sort shortest-first so progress is immediately visible and big outliers finish cleanly
    pending.sort(key=lambda s: s["char_len"])
    if args.limit > 0:
        pending = pending[: args.limit]

    print(
        f"LLM queue: {len(pending)} pending (already done: {len(done)} / {len(all_llm)} total llm_needed)\n"
        f"Endpoint : {args.base_url}  model={args.model}  concurrency={args.concurrency}  thinking={args.thinking}",
        flush=True,
    )
    if not pending:
        print("Nothing to process.")
        return

    existing_quarantine: dict[str, dict[str, Any]] = {}
    if args.quarantine.exists():
        for entry in json.loads(args.quarantine.read_text()):
            if entry["section_id"] not in done:
                existing_quarantine[entry["section_id"]] = entry

    lock = threading.Lock()
    stats = Counter()
    tokens = Counter()
    started = time.time()

    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("a", encoding="utf-8") as out_fh:
        with concurrent.futures.ThreadPoolExecutor(max_workers=args.concurrency) as pool:
            futs = {pool.submit(process_section, sec, args): sec for sec in pending}
            for i, fut in enumerate(concurrent.futures.as_completed(futs), 1):
                sec = futs[fut]
                status, plan, q_entry, usage = fut.result()
                with lock:
                    stats[status] += 1
                    tokens["prompt"] += usage["prompt_tokens"]
                    tokens["completion"] += usage["completion_tokens"]
                    if status == "ok" and plan is not None:
                        stats[f"cls:{plan['classification']}"] += 1
                        out_fh.write(json.dumps(plan, ensure_ascii=False) + "\n")
                        out_fh.flush()
                        existing_quarantine.pop(sec["section_id"], None)
                    elif q_entry is not None:
                        existing_quarantine[sec["section_id"]] = q_entry

                    if i % 10 == 0 or i == len(pending):
                        elapsed = max(time.time() - started, 0.1)
                        rate = i / elapsed
                        eta = (len(pending) - i) / max(rate, 1e-6)
                        print(
                            f"[{i}/{len(pending)}] ok={stats['ok']} quarantine={stats['quarantine']} "
                            f"({rate:.2f} sec/s, ETA {eta/60:.1f}m) "
                            f"tok_in={tokens['prompt']:,} tok_out={tokens['completion']:,}",
                            flush=True,
                        )

    args.quarantine.write_text(
        json.dumps(list(existing_quarantine.values()), indent=2, ensure_ascii=False)
    )
    print(f"\nDone at {datetime.now().isoformat(timespec='seconds')}.")
    print("Stats:", dict(stats))
    print(f"Quarantine size: {len(existing_quarantine)} -> {args.quarantine}")


if __name__ == "__main__":
    main()
