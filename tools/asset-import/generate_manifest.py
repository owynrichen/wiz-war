#!/usr/bin/env python3
"""
Generate a canonical assets/manifest.json by scanning the feature's sources.

Usage: run from repo root:
  python3 tools/asset-import/generate_manifest.py \
    --spec-dir specs/001-wizwar-multiplayer/sources \
    --out assets/manifest.json

The script finds image files and associated OCR/text files and emits a
JSON array of manifest entries with fields: id, image_path, ocr_path (optional), source.
Paths in the manifest are repository-relative.
"""

import argparse
import json
import os
from pathlib import Path


def find_files(spec_dir: Path):
    images = {}
    ocrs = {}
    for root, dirs, files in os.walk(spec_dir):
        for fn in files:
            p = Path(root) / fn
            lower = fn.lower()
            if lower.endswith((".png", ".jpg", ".jpeg", ".gif", ".webp")):
                key = p.stem
                images.setdefault(key, []).append(p)
            elif lower.endswith(".txt"):
                # consider as OCR or excerpt; map by stem
                key = p.stem
                ocrs.setdefault(key, []).append(p)
    return images, ocrs


def choose_best(paths):
    # prefer file in ocr/ subdir or longest filename
    if not paths:
        return None
    paths = sorted(
        paths, key=lambda p: ("ocr" in str(p).lower(), len(str(p))), reverse=True
    )
    return paths[0]


def main():
    p = argparse.ArgumentParser()
    p.add_argument(
        "--spec-dir", required=False, default="specs/001-wizwar-multiplayer/sources"
    )
    p.add_argument("--out", required=False, default="assets/manifest.json")
    args = p.parse_args()

    spec_dir = Path(args.spec_dir)
    out_path = Path(args.out)
    if not spec_dir.exists():
        print(f"Spec dir not found: {spec_dir}")
        raise SystemExit(1)

    images, ocrs = find_files(spec_dir)

    manifest = []
    seen_ids = set()
    for key, img_paths in images.items():
        img = choose_best(img_paths)
        ocr = None
        # try direct match or entries in ocrs
        if key in ocrs:
            ocr = choose_best(ocrs[key])
        else:
            # try similar names
            for ok, v in ocrs.items():
                if ok.startswith(key) or key.startswith(ok):
                    ocr = choose_best(v)
                    break

        entry_id = key
        if entry_id in seen_ids:
            # disambiguate
            entry_id = f"{entry_id}-{len(seen_ids)}"
        seen_ids.add(entry_id)

        manifest.append(
            {
                "id": entry_id,
                "image_path": str(img.relative_to(Path.cwd())),
                "ocr_path": str(ocr.relative_to(Path.cwd()))
                if ocr is not None
                else None,
                "source": str(spec_dir.relative_to(Path.cwd())),
            }
        )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)

    print(f"Wrote {len(manifest)} manifest entries to {out_path}")


if __name__ == "__main__":
    main()
