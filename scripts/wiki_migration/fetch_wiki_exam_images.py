#!/usr/bin/env python3
"""Download raw wiki exam images that are NOT already in Burgieclan's documents storage.

Reads `migration_data/wiki_exams_assembled.json`, selects every image whose
`document_seafile_file_id` is null (or all images with `--all`), and streams them over SSH
from `WIKI_SSH_HOST` (default `it@nina`) into `migration_data/raw/wiki_exam_images/`.

Any `.svg` images are also rasterized to `<name>.svg.png` (using `rsvg-convert`, `inkscape`,
or macOS `qlmanage` if present) so `ExamImageStore` can accept them as PNGs.

Usage:
    python3 scripts/wiki_migration/fetch_wiki_exam_images.py
    python3 scripts/wiki_migration/fetch_wiki_exam_images.py --all
"""

from __future__ import annotations

import argparse
import io
import json
import os
import shutil
import subprocess
import sys
import tarfile
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
DATA_DIR = REPO_ROOT / "migration_data"
ASSEMBLED_FILE = DATA_DIR / "wiki_exams_assembled.json"
OUT_DIR = DATA_DIR / "raw" / "wiki_exam_images"


def rasterize_svg(svg_path: Path) -> bool:
    png_path = Path(str(svg_path) + ".png")
    if png_path.exists():
        return True
    if shutil.which("rsvg-convert"):
        subprocess.run(["rsvg-convert", "-w", "1600", "-o", str(png_path), str(svg_path)], check=True)
        return png_path.exists()
    if shutil.which("qlmanage"):
        subprocess.run(
            ["qlmanage", "-t", "-s", "1600", "-o", str(svg_path.parent), str(svg_path)],
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        return png_path.exists()
    return False


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--assembled", type=Path, default=ASSEMBLED_FILE)
    ap.add_argument("--out-dir", type=Path, default=OUT_DIR)
    ap.add_argument("--host", default=os.environ.get("WIKI_SSH_HOST", "it@nina"))
    ap.add_argument("--all", action="store_true", help="Fetch even images that already exist in Burgieclan documents")
    args = ap.parse_args()

    data = json.loads(args.assembled.read_text())
    wanted: dict[str, str] = {}
    containers = data.get("exams") or data.get("sections") or []
    for item in containers:
        for im in item.get("images", []):
            if not args.all and im.get("document_seafile_file_id"):
                continue
            rpath = im.get("wiki_remote_path")
            if rpath:
                wanted[rpath] = im["wiki_filename"]

    args.out_dir.mkdir(parents=True, exist_ok=True)
    missing = [
        rp for rp in sorted(wanted)
        if not (args.out_dir / Path(rp).name).exists()
    ]
    print(f"Wiki exam images needed from {args.host}: {len(wanted)} total, {len(missing)} not yet local.")
    if not missing:
        return

    # Stream selected files in a single tar-over-ssh call
    remote_paths_input = ("\n".join(missing) + "\n").encode("utf-8")
    proc = subprocess.run(
        ["ssh", "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", args.host, "tar -cf - --files-from=-"],
        input=remote_paths_input,
        capture_output=True,
    )
    if proc.returncode != 0 and not proc.stdout:
        sys.exit(f"ssh tar failed ({proc.returncode}): {proc.stderr.decode('utf-8', errors='replace')}")

    extracted = 0
    svgs = 0
    with tarfile.open(fileobj=io.BytesIO(proc.stdout), mode="r:") as tf:
        for member in tf.getmembers():
            if not member.isfile():
                continue
            fh = tf.extractfile(member)
            if fh is None:
                continue
            dest = args.out_dir / Path(member.name).name
            dest.write_bytes(fh.read())
            extracted += 1
            if dest.suffix.lower() == ".svg":
                if rasterize_svg(dest):
                    svgs += 1

    print(f"Extracted {extracted} image file(s) -> {args.out_dir} (SVGs rasterized to PNG: {svgs})")


if __name__ == "__main__":
    main()
