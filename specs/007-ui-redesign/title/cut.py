"""Cut the painted titles out (tools/cutout.py, no mask), trim them and write 2x WebPs (960 px wide = 480 CSS px).

uv run -p 3.12 --no-build --with "rembg[cpu]" --with pillow --with numpy python cut.py <rawDir> <cutDir>
"""
import subprocess
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).parents[3]
RAW, CUT = Path(sys.argv[1]), Path(sys.argv[2])
CUT.mkdir(parents=True, exist_ok=True)
NAMES = ["filigree", "vines", "gems", "uncial"]
blank = CUT / "blank.png"
Image.new("RGBA", (8, 8)).save(blank)
args = []
for n in NAMES:
    if (RAW / f"{n}-7.png").exists() and not (CUT / f"{n}.png").exists():
        args += [str(RAW / f"{n}-7.png"), str(blank), str(CUT / f"{n}.png")]
if args:
    subprocess.run([sys.executable, str(ROOT / "tools/cutout.py"), *args], check=True)
for n in NAMES:
    im = Image.open(CUT / f"{n}.png").convert("RGBA")
    # drop the white background the model kept inside closed curls (light and unsaturated: never gold or gem)
    a = np.asarray(im, dtype=np.float32)
    lum = a[..., :3].mean(axis=2) / 255
    sat = (a[..., :3].max(axis=2) - a[..., :3].min(axis=2)) / np.maximum(a[..., :3].max(axis=2), 1)
    a[..., 3] *= 1 - np.clip((lum - 0.86) / 0.06, 0, 1) * np.clip((0.14 - sat) / 0.06, 0, 1)
    im = Image.fromarray(a.astype(np.uint8), "RGBA")
    im = im.crop(im.getchannel("A").point(lambda a: 255 if a > 24 else 0).getbbox())
    im = im.resize((960, round(im.height * 960 / im.width)), Image.LANCZOS)
    im.save(CUT / f"{n}.webp", quality=90)
    print(n, im.size)
