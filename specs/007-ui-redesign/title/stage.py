"""Staging for the painted "Wiz-War" title (wiz-war-830.7.5.9): rough gold lettering on plain white, one per
option, and jobs.json for painted-2/run.mjs (ComfyUI card-repaint). Cut out with cut.py afterwards.

uv run -p 3.12 --with pillow --with "fonttools[woff]" python stage.py <stagingDir>
"""
import io
import json
import math
import sys
from pathlib import Path

from fontTools.ttLib import TTFont
from PIL import Image, ImageDraw, ImageFont

OUT = Path(sys.argv[1])
OUT.mkdir(parents=True, exist_ok=True)
ROOT = Path(__file__).parents[3]
FONTS = ROOT / "packages/client/src/ui/fonts"
SUPP = Path("/System/Library/Fonts/Supplemental")
W, H = 2048, 768
GOLD, GOLD_D, GOLD_L, GEM = (214, 168, 72), (110, 74, 24), (255, 232, 160), (24, 150, 92)


def woff(name):
    f = TTFont(FONTS / name)
    f.flavor = None
    b = io.BytesIO()
    f.save(b)
    b.seek(0)
    return b


BASE = ('Repaint this rough lettering as the ornate hand-painted title logo of a fantasy board game, in the style of '
        'an illuminated fantasy card game: confident painterly brushwork, burnished gold with warm rim light. The '
        'word must read exactly "Wiz-War" with the same letters, spacing and position, crisp and clearly legible, '
        'bold strokes with dark outlines so it stays readable when small. The background stays plain flat pure '
        'white with nothing on it and no cast shadow. No other text. ')
OPTIONS = {
    "filigree": ("Baskerville.ttc", 330,
                 "Slender gold filigree scrollwork curling from the letter ends, small round emerald gems set in the "
                 "W's and the hyphen, deep emerald-green inner bevel on each letter."),
    "vines": ("Luminari.ttf", 330,
              "Slender gold vines with curling tendrils and tiny emerald leaves wind around and between the letters, "
              "the letters are polished gold with a green enamel inlay."),
    "gems": ("cinzel-600-latin.woff2", 320,
             "Faceted gold capitals edged with a thin dark-green enamel line, a row of tiny emerald and amber gems "
             "along the crossbar, small gold vine curls sprouting from the first W and the last R."),
    "uncial": ("Herculanum.ttf", 330,
               "Rounded medieval uncial gold letters with an emerald enamel face, fine gold filigree flourishes "
               "under the word, a single emerald gem in the hyphen, small vine curls at each end."),
}


def stage(name, font_file, size, extra):
    src = woff(font_file) if font_file.endswith("woff2") else SUPP / font_file
    font = ImageFont.truetype(src, size)
    im = Image.new("RGB", (W, H), "white")
    d = ImageDraw.Draw(im)
    text = "Wiz-War"
    box = d.textbbox((0, 0), text, font=font, stroke_width=10)
    x, y = (W - (box[2] - box[0])) / 2 - box[0], (H - (box[3] - box[1])) / 2 - box[1]
    # a soft vertical gold gradient through the letters, with a dark outline
    mask = Image.new("L", (W, H))
    ImageDraw.Draw(mask).text((x, y), text, font=font, fill=255)
    grad = Image.new("RGB", (W, H))
    gd = ImageDraw.Draw(grad)
    for j in range(H):
        t = (j - y - box[1]) / max(1, box[3] - box[1])
        c = GOLD_L if t < 0.35 else GOLD
        c = tuple(int(a + (b - a) * min(1, max(0, (t - 0.35) * 1.6))) for a, b in zip(GOLD_L, GOLD_D)) if t >= 0.35 else c
        gd.line([(0, j), (W, j)], fill=c)
    d.text((x, y), text, font=font, fill=GOLD_D, stroke_width=10, stroke_fill=(70, 46, 16))
    im.paste(grad, (0, 0), mask)
    # rough curls under the word and small gem dots, as hints for the painter
    cx, by = W / 2, y + box[3] + 30
    for s in (1, -1):
        pts = [(cx + s * (60 + 520 * t), by - 10 + 26 * math.sin(t * math.pi * 2.2)) for t in [k / 40 for k in range(41)]]
        d.line(pts, fill=GOLD, width=8)
    d.ellipse((cx - 18, by - 28, cx + 18, by + 8), fill=GEM, outline=GOLD_D, width=4)
    im.save(OUT / f"{name}.png")
    return {"name": name, "prompt": BASE + extra}


jobs = [stage(n, *o) for n, o in OPTIONS.items()]
(OUT / "jobs.json").write_text(json.dumps(jobs, indent=1))
print("staged", [j["name"] for j in jobs])
