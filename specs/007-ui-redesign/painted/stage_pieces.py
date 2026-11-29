"""Rough staging for each UI piece on a plain white ground (repainted one by one, then cut out with tools/cutout.py).

uv run -p 3.12 --with pillow python stage_pieces.py
"""
from pathlib import Path

from PIL import Image, ImageDraw

from stage import GOLD, GOLD_D, GOLD_L, ill

HERE = Path(__file__).parent
OUT = HERE / "staging/pieces"
WHITE = (255, 255, 255)
RUBY, VIOLET, PARCH = (170, 30, 45), (55, 28, 80), (236, 220, 180)


def canvas(w, h):
    im = Image.new("RGB", (w, h), WHITE)
    return im, ImageDraw.Draw(im)


def frame(d, box, inner, jewel=RUBY, w=34):
    x0, y0, x1, y1 = box
    d.rounded_rectangle(box, 40, fill=GOLD_D)
    d.rounded_rectangle((x0 + 6, y0 + 6, x1 - 6, y1 - 6), 36, fill=GOLD)
    d.rounded_rectangle((x0 + w, y0 + w, x1 - w, y1 - w), 20, fill=GOLD_D)
    d.rounded_rectangle((x0 + w + 6, y0 + w + 6, x1 - w - 6, y1 - w - 6), 16, fill=inner)
    for cx, cy in ((x0 + 30, y0 + 30), (x1 - 30, y0 + 30), (x0 + 30, y1 - 30), (x1 - 30, y1 - 30)):
        d.ellipse((cx - 50, cy - 50, cx + 50, cy + 50), fill=GOLD, outline=GOLD_D, width=8)
        d.ellipse((cx - 26, cy - 26, cx + 26, cy + 26), fill=jewel, outline=GOLD_L, width=4)
    mx, my = (x0 + x1) / 2, (y0 + y1) / 2
    for cx, cy in ((mx, y0 + 17), (mx, y1 - 17), (x0 + 17, my), (x1 - 17, my)):
        d.ellipse((cx - 22, cy - 22, cx + 22, cy + 22), fill=jewel, outline=GOLD, width=6)


def panel(inner):
    im, d = canvas(1024, 1024)
    frame(d, (60, 60, 964, 964), inner)
    return im


def buttons(color):
    im, d = canvas(1024, 1024)
    dark = tuple(int(c * 0.5) for c in color)
    states = [color, tuple(min(255, int(c * 1.25) + 30) for c in color), tuple(int(c * 0.7) for c in color),
              (130, 125, 120)]
    for i, c in enumerate(states):
        y = 70 + i * 230
        pressed = i == 2
        d.rounded_rectangle((170, y, 854, y + 170), 70, fill=dark if i != 3 else (80, 78, 76))
        d.rounded_rectangle((170, y, 854, y + 170), 70, outline=GOLD if i != 3 else (150, 140, 120), width=12)
        top = y + (22 if pressed else 12)
        d.rounded_rectangle((188, top, 836, y + (158 if pressed else 140)), 56, fill=c)
        if i == 1:
            d.rounded_rectangle((150, y - 20, 874, y + 190), 85, outline=(255, 230, 150), width=6)
    return im


def banner(color):
    im, d = canvas(1600, 560)
    dark = tuple(int(c * 0.5) for c in color)
    for s in (-1, 1):
        ex = 120 if s < 0 else 1480
        bx = 330 if s < 0 else 1270
        d.polygon([(bx, 240), (ex, 240), (ex - s * 70, 340), (ex, 440), (bx, 440)], fill=dark)
    d.rectangle((300, 140, 1300, 380), fill=color)
    d.rectangle((300, 140, 1300, 380), outline=GOLD, width=16)
    return im


def plaque():
    im, d = canvas(1400, 560)
    d.rounded_rectangle((150, 120, 1250, 440), 90, fill=GOLD_D)
    d.rounded_rectangle((165, 135, 1235, 425), 80, fill=GOLD)
    d.rounded_rectangle((215, 180, 1185, 380), 50, fill=VIOLET)
    for cx in (190, 1210):
        d.ellipse((cx - 40, 240, cx + 40, 320), fill=RUBY, outline=GOLD_L, width=6)
    return im


def divider():
    im, d = canvas(1800, 400)
    d.line((120, 200, 1680, 200), fill=GOLD, width=16)
    d.line((120, 200, 1680, 200), fill=GOLD_L, width=4)
    for x in (120, 1680):
        d.ellipse((x - 20, 180, x + 20, 220), fill=GOLD)
    d.polygon([(900, 110), (990, 200), (900, 290), (810, 200)], fill=GOLD, outline=GOLD_D)
    d.ellipse((865, 165, 935, 235), fill=RUBY, outline=GOLD_L, width=4)
    return im


def corner():
    im, d = canvas(1024, 1024)
    d.rectangle((120, 120, 200, 900), fill=GOLD)
    d.rectangle((120, 120, 900, 200), fill=GOLD)
    d.arc((160, 160, 640, 640), 180, 270, fill=GOLD, width=26)
    d.ellipse((90, 90, 330, 330), fill=GOLD, outline=GOLD_D, width=10)
    d.ellipse((150, 150, 270, 270), fill=RUBY, outline=GOLD_L, width=6)
    return im


def medallion():
    im, d = canvas(1024, 1024)
    d.ellipse((130, 130, 894, 894), fill=GOLD_D)
    d.ellipse((150, 150, 874, 874), fill=GOLD)
    d.ellipse((240, 240, 784, 784), fill=GOLD_D)
    d.ellipse((260, 260, 764, 764), fill=(60, 40, 70))
    for a in range(8):
        import math
        x, y = 512 + 362 * math.cos(a * math.pi / 4), 512 + 362 * math.sin(a * math.pi / 4)
        d.ellipse((x - 26, y - 26, x + 26, y + 26), fill=RUBY if a % 2 else (30, 150, 100), outline=GOLD_L, width=4)
    return im


def parchment():
    im, d = canvas(1024, 1024)
    d.rectangle((0, 0, 1024, 1024), fill=PARCH)
    return im


def bg(name):
    return ill(name, (1600, 900))


PIECES = {
    "panel-dark": lambda: panel(VIOLET),
    "panel-parchment": lambda: panel(PARCH),
    "button-primary": lambda: buttons((225, 120, 30)),
    "button-secondary": lambda: buttons((40, 100, 190)),
    "banner": lambda: banner((160, 25, 45)),
    "plaque": plaque,
    "divider": divider,
    "corner": corner,
    "medallion": medallion,
    "parchment": parchment,
    "bg-menu": lambda: bg("psychic-storm"),
    "bg-game": lambda: bg("fog"),
}

if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    for n, f in PIECES.items():
        f().save(OUT / f"{n}.png")
    print("ok")
