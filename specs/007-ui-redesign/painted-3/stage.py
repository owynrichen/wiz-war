"""Staging for painted-3 (Emerald kit, 9-slice-ready pieces and new painterly backgrounds) and jobs.json for
painted-2/run.mjs. Pieces are staged on plain white and cut out afterwards.

uv run -p 3.12 --with pillow python stage.py <stagingDir>
"""
import json
import math
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter

OUT = Path(sys.argv[1])
GOLD, GOLD_D, GOLD_L = (212, 165, 70), (130, 90, 30), (255, 228, 150)
PARCH, CREAM = (238, 224, 190), (246, 236, 210)
GEM = (20, 150, 90)
MOTIF = "slender gold vines with curling tendrils, tiny leaves and small emerald buds"

PIECE = ("Repaint this rough shape as one isolated hand-painted game-UI asset in the style of a fantasy card game: "
         "confident painterly brushwork, warm rim light, burnished gold. Keep its exact shape, size and position. "
         "No text, no letters, no characters, no creatures. The background stays plain flat pure white with nothing on "
         "it and no cast shadow. ")
PLAIN = ("The edges must be perfectly even and uniform along their whole length so the piece can be stretched as a "
         "9-slice: no ornaments, no gems, no rings, no knots or bumps anywhere on the edges or corners. ")


def brush_bg(seed, tones, w=1600, h=900):
    """Loose layered glazes and bristle strokes (no closed blob shapes)."""
    random.seed(seed)
    im = Image.new("RGB", (w, h), PARCH)
    for layer in range(3):
        ov = Image.new("RGBA", (w, h))
        d = ImageDraw.Draw(ov)
        for _ in range((10, 16, 26)[layer]):
            c = random.choice(tones)
            x, y = random.uniform(-200, w), random.uniform(-100, h)
            ang = random.uniform(-0.5, 0.5) + random.choice([0, math.pi / 2.6])
            length, width = random.uniform(400, 1100), random.uniform(90, 280) / (layer + 1)
            n = max(6, int(width / 3))
            for b in range(n):  # bristles
                off = (b - n / 2) * width / n
                ox, oy = -math.sin(ang) * off, math.cos(ang) * off
                pts, L = [], length * random.uniform(0.6, 1.0)
                for t in range(12):
                    s = t / 11 * L
                    pts.append((x + ox + math.cos(ang) * s, y + oy + math.sin(ang) * s + math.sin(s / 260) * 120 + math.sin(s / 40 + b) * 3))
                d.line(pts, fill=(*c, random.randint(10, 34)), width=random.randint(3, 7))
        ov = ov.filter(ImageFilter.GaussianBlur(3 - layer))
        im.paste(ov, (0, 0), ov)
    return im


def gem_bar(d, box, color, state):
    x0, y0, x1, y1 = box
    m, hw = (y0 + y1) / 2, (y1 - y0) / 2
    pts = [(x0, m), (x0 + hw, y0), (x1 - hw, y0), (x1, m), (x1 - hw, y1), (x0 + hw, y1)]
    rim = GOLD if state != "disabled" else (160, 150, 130)
    if state == "hover":
        d.polygon([(x - 14 if x < (x0 + x1) / 2 else x + 14, y - 14 if y < m else y + 14 if y > m else y) for x, y in pts],
                  fill=(255, 240, 170))
    d.polygon(pts, fill=rim)
    c = {"normal": color, "hover": tuple(min(255, int(k * 1.3) + 25) for k in color),
         "pressed": tuple(int(k * 0.6) for k in color), "disabled": (125, 122, 118)}[state]
    inner = [(x + (10 if x < (x0 + x1) / 2 else -10), y + (10 if y < m else -10 if y > m else 0)) for x, y in pts]
    d.polygon(inner, fill=c)
    d.polygon([inner[1], inner[2], (inner[2][0] - 20, m - 6), (inner[1][0] + 20, m - 6)],
              fill=tuple(min(255, k + 70) for k in c))


BTN = {
    "normal": "plain, bright glossy emerald",
    "hover": "lit up brighter with an inner glow and a soft golden halo around it (hovered)",
    "pressed": "pushed in, darker and deeper green with shadowed facets (pressed)",
    "disabled": "dull clouded grey stone in a tarnished pale gold bezel (disabled)",
}


def jobs():
    out = []
    tones = [(70, 130, 70), (120, 160, 80), (200, 165, 70), (160, 120, 50), (60, 110, 100)]
    for i, name in enumerate(["bg-menu", "bg-game"]):
        brush_bg(10 + i, tones).save(OUT / f"{name}.png")
        out.append({"name": name, "prompt": (
            "Repaint this as a full-frame background: aged, warm cream parchment paper covered in loose, confident "
            "painterly brushwork in gold-green tones (sap green, olive, moss, ochre and gold leaf): layered transparent "
            "glazes, visible dry-bristle strokes with split hairs, soft watercolour blooms and back-runs, feathered soft "
            "edges, a few spattered drops, paper grain showing through. Expressive and directional like an illustrator's "
            "sketchbook page; no closed blob or circle shapes, no outlines. "
            + ("Keep a calmer, lighter open area in the middle." if i else "Slightly richer at the edges.")
            + " Abstract paint only: no characters, figures, creatures, objects, text or frame. Edge to edge.")})

    im = Image.new("RGB", (1024, 1024), "white")
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((110, 110, 914, 914), 30, fill=CREAM)
    d.rounded_rectangle((110, 110, 914, 914), 30, outline=GOLD_D, width=12)
    d.rounded_rectangle((113, 113, 911, 911), 28, outline=GOLD, width=7)
    im.save(OUT / "frame.png")
    out.append({"name": "frame", "prompt": PIECE + PLAIN + (
        "A rectangular panel: a single slender burnished-gold rim of even width with softly rounded corners, a fine "
        "highlight along it; the inside is smooth aged cream parchment with a faint soft painted texture, evenly toned ""and slightly lighter in the middle, no writing.")})

    im = Image.new("RGB", (800, 1200), "white")
    d = ImageDraw.Draw(im)
    d.rounded_rectangle((200, 150, 600, 1050), 70, fill=CREAM, outline=GOLD, width=14)
    for y in range(220, 1000, 90):
        d.arc((560, y, 640, y + 80), 90, 270, fill=GOLD, width=6)
        d.arc((160, y, 240, y + 80), 270, 90, fill=GOLD, width=6)
    im.save(OUT / "tab.png")
    out.append({"name": "tab", "prompt": PIECE + (
        "A tall rounded edge-handle tab for a sliding panel: cream parchment body, its rim a slender gold band wrapped "
        f"with an evenly repeating pattern of {MOTIF}, the same small repeat all the way along both long sides so it "
        "can tile; the top and bottom ends simple and rounded. Plain middle, no gem, no writing, no arrow.")})

    im = Image.new("RGB", (1024, 1024), "white")
    d = ImageDraw.Draw(im)
    d.ellipse((380, 380, 644, 644), fill=GOLD, outline=GOLD_D, width=10)
    d.ellipse((430, 430, 594, 594), fill=GEM, outline=GOLD_L, width=6)
    for s in (-1, 1):
        d.arc((512 + s * 140 - 110, 420, 512 + s * 140 + 110, 640), 200 if s < 0 else -20, 340 if s < 0 else 160,
              fill=GOLD, width=10)
    d.polygon([(490, 690), (534, 690), (512, 740)], fill=GOLD)
    im.save(OUT / "gem-pull.png")
    out.append({"name": "gem-pull", "prompt": PIECE + (
        "A small round pull-handle ornament: a glossy faceted emerald cabochon in a fine gold setting, with two little "
        f"curls of {MOTIF} sweeping out from its sides and a tiny gold chevron below it.")})

    im = Image.new("RGB", (1024, 1024), "white")
    d = ImageDraw.Draw(im)
    d.ellipse((200, 200, 824, 824), fill=GOLD_D)
    d.ellipse((215, 215, 809, 809), fill=GOLD)
    d.ellipse((255, 255, 769, 769), fill=(30, 70, 45))
    d.ellipse((485, 790, 539, 844), fill=GEM, outline=GOLD_L, width=4)
    im.save(OUT / "portrait-ring.png")
    out.append({"name": "portrait-ring", "prompt": PIECE + (
        f"A round portrait frame: a slender gold ring twined with {MOTIF}, one small emerald set at the bottom. The "
        "centre is a flat, plain, dark forest-green disc with nothing in it.")})

    for state, text in BTN.items():
        im = Image.new("RGB", (1600, 520), "white")
        gem_bar(ImageDraw.Draw(im), (200, 160, 1400, 360), GEM, state)
        im.save(OUT / f"btn-{state}.png")
        out.append({"name": f"btn-{state}", "prompt": PIECE + (
            "A single wide game button shaped like a long faceted gemstone bar with pointed ends, set in a slender plain "
            "gold bezel of even width. The long top and bottom edges are straight and identical along the whole length "
            "(it will be stretched horizontally), with the facets running lengthwise; no vines, no ornaments, no label. "
            f"The gem is {text}.")})

    im = Image.new("RGB", (1024, 1024), "white")
    d = ImageDraw.Draw(im)
    for k in range(3):
        d.arc((300 + k * 90, 380 - k * 40, 520 + k * 90, 600 - k * 40), 120, 330, fill=GOLD, width=9)
    d.ellipse((330, 470, 400, 540), fill=GEM, outline=GOLD_L, width=5)
    im.save(OUT / "btn-cap.png")
    out.append({"name": "btn-cap", "prompt": PIECE + (
        f"A small ornament sprig to sit on the left end of a button: {MOTIF}, curling out to the right from one small "
        "emerald in a fine gold setting on the left. Light and airy, fine lines.")})
    return out


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    j = jobs()
    (OUT / "jobs.json").write_text(json.dumps(j, indent=1))
    print(len(j), "jobs")
