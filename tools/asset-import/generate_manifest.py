#!/usr/bin/env python3
"""Generate assets/manifest.json from the repo asset inventory.

The generator prefers the existing assets list when present and preserves the
current manifest shape used by the backend:
- id
- image_path
- ocr_path
- source
- card_id
- name
- notes

It also writes assets/manifest-report.json for reconciliation.
"""

from __future__ import annotations

import argparse
import json
import os
import re
from pathlib import Path


def normalize_name(s: str) -> str:
    s = (s or "").lower()
    s = re.sub(r"[^a-z0-9]+", "-", s)
    return re.sub(r"-+", "-", s).strip("-")


def read_lines(path: Path) -> list[str]:
    if not path.exists():
        return []
    return [line.strip() for line in path.read_text(encoding="utf-8").splitlines() if line.strip()]


def read_assets_list(path: Path) -> list[str]:
    entries: list[str] = []
    for line in read_lines(path):
        parts = line.split()
        entries.append(parts[-1])
    return entries


def read_cards_json(path: Path) -> list[dict]:
    if not path.exists():
        return []
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return []
    if isinstance(data, dict) and isinstance(data.get("cards"), list):
        return data["cards"]
    if isinstance(data, list):
        return data
    return []


def choose_best(paths: list[Path]) -> Path | None:
    if not paths:
        return None
    return sorted(paths, key=lambda p: ("ocr" not in str(p).lower(), len(str(p))))[0]


def find_files(spec_dir: Path):
    images: dict[str, list[Path]] = {}
    ocrs: dict[str, list[Path]] = {}
    for root, _dirs, files in os.walk(spec_dir):
        for fn in files:
            p = Path(root) / fn
            lower = fn.lower()
            if lower.endswith((".png", ".jpg", ".jpeg", ".gif", ".webp")):
                images.setdefault(p.stem, []).append(p)
            elif lower.endswith(".txt"):
                ocrs.setdefault(p.stem, []).append(p)
    return images, ocrs


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--spec-dir", default="specs/001-wizwar-multiplayer/sources")
    parser.add_argument("--out", default="assets/manifest.json")
    parser.add_argument("--assets-list", default="assets/assets_list.txt")
    parser.add_argument("--cards-json", default="assets/cards.json")
    args = parser.parse_args()

    spec_dir = Path(args.spec_dir)
    out_path = Path(args.out)
    if not spec_dir.exists():
        print(f"Spec dir not found: {spec_dir}")
        return 1

    images, ocrs = find_files(spec_dir)
    assets_list = read_assets_list(Path(args.assets_list))
    cards = read_cards_json(Path(args.cards_json))

    disk_files = {str(p).replace("\\", "/") for paths in images.values() for p in paths}
    disk_basename_map: dict[str, list[str]] = {}
    disk_norm_map: dict[str, list[str]] = {}
    for f in disk_files:
        disk_basename_map.setdefault(Path(f).name.lower(), []).append(f)
        disk_norm_map.setdefault(normalize_name(Path(f).stem), []).append(f)

    def norm(p: Path) -> str:
        return str(p).replace("\\", "/")

    manifest: list[dict] = []
    report: dict = {
        "missing_on_disk": [],
        "in_assets_list_only": [],
        "in_cards_json_only": [],
        "entries": 0,
    }

    seen: set[str] = set()
    source = str(spec_dir.resolve())

    def make_entry(image_path: str, matched_key: str | None = None) -> dict:
        key = matched_key or Path(image_path).stem
        ocr = choose_best(ocrs.get(key, []))
        return {
            "id": key,
            "image_path": image_path,
            "ocr_path": norm(ocr) if ocr else None,
            "source": source,
            "card_id": key,
            "name": Path(image_path).stem,
            "notes": "",
        }

    if assets_list:
        for rel in assets_list:
            rel_path = Path(rel)
            if rel_path.exists():
                image_path = norm(rel_path)
                manifest.append(make_entry(image_path))
                seen.add(image_path)
                continue

            basename = rel_path.name.lower()
            stem_norm = normalize_name(rel_path.stem)
            matched: str | None = None
            if basename in disk_basename_map:
                matched = disk_basename_map[basename][0]
            elif stem_norm in disk_norm_map:
                matched = disk_norm_map[stem_norm][0]
            else:
                for bname, flist in disk_basename_map.items():
                    if rel_path.stem.lower() in bname or bname in rel_path.stem.lower():
                        matched = flist[0]
                        break

            if matched:
                manifest.append(make_entry(matched))
                seen.add(matched)
            else:
                report["missing_on_disk"].append(str(rel_path))

    for key, paths in images.items():
        best = choose_best(paths)
        if not best:
          continue
        image_path = norm(best)
        if image_path in seen:
            continue
        manifest.append(make_entry(image_path, key))

    manifest_ids = {entry["id"] for entry in manifest}
    for card in cards:
        cid = card.get("id") or normalize_name(card.get("name", ""))
        if cid and cid not in manifest_ids:
            report["in_cards_json_only"].append(cid)

    report["entries"] = len(manifest)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    report_path = out_path.parent / "manifest-report.json"
    report_path.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")

    print(f"Wrote {len(manifest)} manifest entries to {out_path}")
    print(f"Wrote reconciliation report to {report_path}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
