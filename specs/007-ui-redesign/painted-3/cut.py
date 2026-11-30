"""Cut the painted-3 pieces out (tools/cutout.py, no mask), trim them and write the 2x WebP kit to kit/.

uv run -p 3.12 --no-build --with "rembg[cpu]" --with pillow --with numpy python cut.py <rawDir> <cutDir>
"""
import subprocess
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).parent
ROOT = HERE.parents[2]
RAW, CUT = Path(sys.argv[1]), Path(sys.argv[2])
KIT = HERE / "kit"
CUT.mkdir(parents=True, exist_ok=True)
KIT.mkdir(exist_ok=True)
# kit width in px (2x: the CSS uses half of this)
PIECES = {"frame": 512, "tab": 160, "gem-pull": 160, "portrait-ring": 256, "btn-cap": 160,
          "btn-normal": 640, "btn-hover": 640, "btn-pressed": 640, "btn-disabled": 640}
REUSE = {"corner": 320, "clasp": 480}  # Emerald corner flourish and clasp from painted-2

blank = CUT / "blank.png"
Image.new("RGBA", (8, 8)).save(blank)
args = []
for p in PIECES:
    if (RAW / f"{p}-7.png").exists() and not (CUT / f"{p}.png").exists():
        args += [str(RAW / f"{p}-7.png"), str(blank), str(CUT / f"{p}.png")]
if args:
    subprocess.run([sys.executable, str(ROOT / "tools/cutout.py"), *args], check=True)


def trim(im):
    return im.crop(im.getchannel("A").point(lambda a: 255 if a > 24 else 0).getbbox())


for p, w in PIECES.items():
    f = CUT / f"{p}.png"
    if f.exists():
        im = trim(Image.open(f))
        im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
        im.save(KIT / f"{p}.webp", quality=90)
        print(p, im.size)
for p, w in REUSE.items():
    im = Image.open(HERE.parent / "painted-2/kit/emerald" / f"{p}.webp")
    im.resize((w, round(im.height * w / im.width)), Image.LANCZOS).save(KIT / f"{p}.webp", quality=90)
for p in ("bg-menu", "bg-game"):
    f = RAW / f"{p}-7.png"
    if f.exists():
        Image.open(f).convert("RGB").resize((1920, 1080), Image.LANCZOS).save(KIT / f"{p}.webp", quality=85)
Image.open(HERE.parent / "painted-2/kit/emerald/scene.webp").save(KIT / "scene.webp", quality=85)
print("kit ok")
