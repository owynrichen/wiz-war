"""Cut the painted-2 pieces out (tools/cutout.py, no mask), trim them, and write the WebP kit and concept previews.

uv run -p 3.12 --no-build --with "rembg[cpu]" --with pillow --with numpy python cut.py <rawDir> <cutDir>
"""
import subprocess
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).parent
ROOT = HERE.parents[2]
RAW, CUT = Path(sys.argv[1]), Path(sys.argv[2])
CUT.mkdir(parents=True, exist_ok=True)
VARIANTS = ["emerald", "sapphire", "ruby"]
PIECES = {"frame": 900, "corner": 400, "clasp": 600, "tab": 240,
          "btn-normal": 640, "btn-hover": 640, "btn-pressed": 640, "btn-disabled": 640}

blank = CUT / "blank.png"
Image.new("RGBA", (8, 8)).save(blank)
args = []
for v in VARIANTS:
    for p in PIECES:
        if (RAW / f"{v}-{p}-7.png").exists() and not (CUT / f"{v}-{p}.png").exists():
            args += [str(RAW / f"{v}-{p}-7.png"), str(blank), str(CUT / f"{v}-{p}.png")]
if args:
    subprocess.run([sys.executable, str(ROOT / "tools/cutout.py"), *args], check=True)

for v in VARIANTS:
    kit = HERE / "kit" / v
    kit.mkdir(parents=True, exist_ok=True)
    for p, w in PIECES.items():
        f = CUT / f"{v}-{p}.png"
        if not f.exists():
            continue
        im = Image.open(f)
        im = im.crop(im.getchannel("A").point(lambda a: 255 if a > 24 else 0).getbbox())
        im.resize((w, round(im.height * w / im.width)), Image.LANCZOS).save(kit / f"{p}.webp", quality=88)
    for p, size in (("bg", (1920, 1080)), ("scene", (1280, 720))):
        f = RAW / f"{v}-{p}-7.png"
        if f.exists():
            Image.open(f).convert("RGB").resize(size, Image.LANCZOS).save(kit / f"{p}.webp", quality=85)
    (HERE / "concepts").mkdir(exist_ok=True)
    for p in ("menu", "game"):
        f = RAW / f"{v}-{p}-7.png"
        if f.exists():
            Image.open(f).convert("RGB").resize((1920, 1080), Image.LANCZOS).save(HERE / "concepts" / f"{v}-{p}.webp",
                                                                                  quality=85)
print("kit ok")
