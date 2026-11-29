"""Cut the painted pieces out (tools/cutout.py, no mask) and trim them into the kit in kit/.

uv run -p 3.12 --no-build --with "rembg[cpu]" --with pillow --with numpy python cut.py
"""
import subprocess
import sys
from pathlib import Path

from PIL import Image

HERE = Path(__file__).parent
ROOT = HERE.parents[2]
P, C, K = HERE / "pieces", HERE / "cut", HERE / "kit"
C.mkdir(exist_ok=True)
K.mkdir(exist_ok=True)
CUT = ["panel-dark", "panel-parchment", "button-primary", "button-secondary", "banner", "plaque", "divider",
       "corner", "medallion"]

blank = C / "blank.png"
Image.new("RGBA", (8, 8)).save(blank)
args = []
for n in CUT:
    if not (C / f"{n}.png").exists():
        args += [str(P / f"{n}-7.png"), str(blank), str(C / f"{n}.png")]
if args:
    subprocess.run([sys.executable, str(ROOT / "tools/cutout.py"), *args], check=True)


def save(im, name, w=None):
    im = im.crop(im.getchannel("A").point(lambda a: 255 if a > 24 else 0).getbbox())
    if w:
        im = im.resize((w, round(im.height * w / im.width)), Image.LANCZOS)
    im.save(K / f"{name}.webp", quality=90)
    return im


for n in CUT:
    im = Image.open(C / f"{n}.png")
    if n.startswith("button"):
        h = im.height / 4
        for i, s in enumerate(["normal", "hover", "pressed", "disabled"]):
            save(im.crop((0, int(i * h), im.width, int((i + 1) * h))), f"{n}-{s}", 560)
    else:
        save(im, n, {"panel-dark": 900, "panel-parchment": 900, "divider": 1000}.get(n, 700))
for n, size in (("bg-menu", (1920, 1080)), ("bg-game", (1920, 1080))):
    Image.open(P / f"{n}-7.png").convert("RGB").resize(size, Image.LANCZOS).save(K / f"{n}.webp", quality=88)
print("kit ok")
