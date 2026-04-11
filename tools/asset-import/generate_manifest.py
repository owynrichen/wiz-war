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
import re


def normalize_name(s: str) -> str:
    s = s or ""
    s = s.lower()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    s = re.sub(r"-+", "-", s).strip("-")
    return s


def read_assets_list(path: Path):
    entries = []
    if not path.exists():
        return entries
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line:
            continue
        parts = line.split()
        candidate = parts[-1]
        entries.append(candidate)
    return entries


def read_cards_json(path: Path):
    if not path.exists():
        return []
    try:
        with open(path, "r", encoding="utf-8") as f:
            data = json.load(f)
            if isinstance(data, dict) and "cards" in data:
                return data["cards"]
            if isinstance(data, list):
                return data
    except Exception:
        return []
    return []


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
    p.add_argument(
        "--assets-list",
        required=False,
        default="specs/001-wizwar-multiplayer/sources/assets_list.txt",
    )
    p.add_argument(
        "--cards-json",
        required=False,
        default="specs/001-wizwar-multiplayer/cards.json",
    )
    args = p.parse_args()

    spec_dir = Path(args.spec_dir)
    out_path = Path(args.out)
    if not spec_dir.exists():
        print(f"Spec dir not found: {spec_dir}")
        raise SystemExit(1)

    images, ocrs = find_files(spec_dir)

    # Read assets_list and cards.json to reconcile
    assets_list = read_assets_list(Path(args.assets_list))
    cards = read_cards_json(Path(args.cards_json))

    manifest = []
    report = {
        "missing_on_disk": [],
        "in_assets_list_only": [],
        "in_cards_json_only": [],
        "entries": 0,
    }

    # Build a set of actual files on disk for quick lookup
    disk_files = set()
    for paths in images.values():
        for p in paths:
            disk_files.add(str(p).replace("\\", "/"))

    # Helper: normalize path strings
    def norm(p):
        return str(p).replace("\\", "/")

    # Use assets_list as authoritative ordering if present
    seen = set()
    # Build helper maps for fuzzy matching from disk files
    disk_basename_map = {}
    disk_norm_map = {}
    for f in disk_files:
        b = Path(f).name.lower()
        disk_basename_map.setdefault(b, []).append(f)
        n = normalize_name(Path(f).stem)
        disk_norm_map.setdefault(n, []).append(f)

    if assets_list:
        for rel in assets_list:
            rel_path = Path(rel)
            image_path = Path(rel_path)
            if image_path.exists():
                key = image_path.stem
                ocr = None
                if key in ocrs:
                    ocr = choose_best(ocrs[key])
                manifest.append(
                    {
                        "id": key,
                        "image_path": norm(image_path),
                        "ocr_path": norm(ocr) if ocr is not None else None,
                        "source": str(spec_dir.resolve()),
                    }
                )
                seen.add(norm(image_path))
            else:
                # attempt fuzzy matches: basename, normalized stem, partial
                basename = image_path.name.lower()
                stem_norm = normalize_name(image_path.stem)
                matched = None
                if basename in disk_basename_map:
                    matched = disk_basename_map[basename][0]
                    report.setdefault("matched_via_basename", []).append(
                        {
                            "requested": rel,
                            "matched": matched,
                        }
                    )
                elif stem_norm in disk_norm_map:
                    matched = disk_norm_map[stem_norm][0]
                    report.setdefault("matched_via_normalized", []).append(
                        {
                            "requested": rel,
                            "matched": matched,
                        }
                    )
                else:
                    # partial substring match against basenames
                    for bname, flist in disk_basename_map.items():
                        if (
                            image_path.stem.lower() in bname
                            or bname in image_path.stem.lower()
                        ):
                            matched = flist[0]
                            report.setdefault("matched_via_partial", []).append(
                                {
                                    "requested": rel,
                                    "matched": matched,
                                }
                            )
                            break

                if matched:
                    key = Path(matched).stem
                    ocr = None
                    if key in ocrs:
                        ocr = choose_best(ocrs[key])
                    manifest.append(
                        {
                            "id": key,
                            "image_path": matched,
                            "ocr_path": norm(ocr) if ocr is not None else None,
                            "source": str(spec_dir.resolve()),
                        }
                    )
                    seen.add(matched)
                else:
                    report["missing_on_disk"].append(str(image_path))

    # Include any remaining disk images not listed in assets_list
    for key, paths in images.items():
        p = choose_best(paths)
        np = norm(p)
        if np in seen:
            continue
        ocr = choose_best(ocrs.get(key, []))
        manifest.append(
            {
                "id": key,
                "image_path": np,
                "ocr_path": norm(ocr) if ocr is not None else None,
                "source": str(spec_dir.resolve()),
            }
        )

    # Detect cards.json entries not in manifest
    manifest_ids = {e["id"] for e in manifest}
    if cards:
        for c in cards:
            cid = c.get("id") or normalize_name(c.get("name", ""))
            if cid and cid not in manifest_ids:
                report["in_cards_json_only"].append(cid)

    report["entries"] = len(manifest)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2, ensure_ascii=False)

    # write a reconciliation report
    report_path = out_path.parent / "manifest-report.json"
    with open(report_path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)

    print(f"Wrote {len(manifest)} manifest entries to {out_path}")
    print(f"Wrote reconciliation report to {report_path}")


if __name__ == "__main__":
    main()
