"""Staging layouts for painted-2 (three variants: menu + gameplay concepts and every kit piece), plus jobs.json
for run.mjs. Pieces are staged on plain white and cut out afterwards.

uv run -p 3.12 --with pillow python stage.py <stagingDir>
"""
import json
import math
import random
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).parent
ROOT = HERE.parents[2]
ILL = ROOT / "assets/cards/illustrations"
BOARD = ROOT / "specs/007-ui-redesign/painted/src/board.webp"
OUT = Path(sys.argv[1])
W, H = 1600, 900
F = "/System/Library/Fonts/Supplemental/Georgia Bold.ttf"
GOLD, GOLD_D, GOLD_L = (212, 165, 70), (130, 90, 30), (255, 228, 150)
PARCH = (238, 224, 190)

V = {
    "emerald": dict(gem=(20, 150, 90), gems=[(20, 150, 90), (30, 90, 190), (150, 40, 140), (200, 150, 30)],
                    wash=[(90, 160, 110), (200, 170, 80), (70, 120, 160)], scene="windrider", side="left",
                    motif="slender gold vines with curling tendrils, tiny leaves and small emerald buds",
                    accent="emerald green and spring gold", place="a sunny hilltop wizard's garden with a winding path"),
    "sapphire": dict(gem=(40, 90, 200), gems=[(40, 90, 200), (110, 60, 170), (30, 150, 160), (210, 210, 230)],
                     wash=[(80, 110, 190), (150, 120, 200), (230, 190, 120)], scene="teleport", side="right",
                     motif="thin gold filigree of crescent moons, little stars and fine spiralling arcs, with small sapphire stars",
                     accent="sapphire blue, twilight violet and pale gold", place="a starlit observatory balcony at dusk"),
    "ruby": dict(gem=(185, 30, 55), gems=[(185, 30, 55), (220, 110, 30), (40, 130, 80), (120, 40, 120)],
                 wash=[(200, 90, 80), (230, 170, 90), (150, 100, 160)], scene="rosebush", side="left",
                 motif="delicate gold briar-rose stems with tiny thorns, curling leaves and small ruby rosebuds",
                 accent="ruby red, warm rose and amber gold", place="an autumn courtyard of climbing roses"),
}

STYLE = ("Repaint this rough layout in the same style as the fantasy card illustrations: a bold, saturated, slightly "
         "cartoonish, chibi-friendly digital painting with confident brushwork and warm light. Keep the exact layout, "
         "every element in its place and size, and keep all the lettering legible and spelled exactly as it is. ")
PIECE = ("Repaint this rough shape as one isolated hand-painted game-UI asset in the style of a fantasy card game: "
         "confident painterly brushwork, warm rim light, burnished gold. Keep its exact shape, size and position. "
         "No text, no letters, no characters, no creatures. The background stays plain flat pure white with nothing on "
         "it and no cast shadow. ")


def font(n):
    return ImageFont.truetype(F, n)


def ill(name, size):
    im = Image.open(ILL / f"{name}.webp").convert("RGB")
    s = max(size[0] / im.width, size[1] / im.height)
    im = im.resize((int(im.width * s) + 1, int(im.height * s) + 1))
    return im.crop((0, 0, *size))


def wash_bg(v, seed=1):
    random.seed(seed)
    im = Image.new("RGB", (W, H), PARCH)
    ov = Image.new("RGBA", (W, H))
    d = ImageDraw.Draw(ov)
    for _ in range(26):
        c = random.choice(v["wash"])
        x, y, r = random.randint(-100, W), random.randint(-100, H), random.randint(120, 380)
        d.ellipse((x - r, y - r * 0.6, x + r, y + r * 0.6), fill=(*c, 60))
    for _ in range(30):
        c = random.choice(v["wash"])
        x, y = random.randint(0, W), random.randint(0, H)
        d.line((x, y, x + random.randint(-300, 300), y + random.randint(-60, 60)), fill=(*c, 110), width=random.randint(8, 26))
    ov = ov.filter(ImageFilter.GaussianBlur(14))
    im.paste(ov, (0, 0), ov)
    return im.convert("RGBA")


def thin_frame(d, box, gem, w=5, r=14):
    x0, y0, x1, y1 = box
    d.rounded_rectangle(box, r, outline=GOLD_D, width=w + 2)
    d.rounded_rectangle((x0 + 1, y0 + 1, x1 - 1, y1 - 1), r, outline=GOLD, width=w)
    for cx, cy in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):
        d.arc((cx - 40, cy - 40, cx + 40, cy + 40), 0, 360, fill=GOLD, width=3)
        d.ellipse((cx - 10, cy - 10, cx + 10, cy + 10), fill=gem, outline=GOLD_L, width=2)


def panel(im, box, gem, fill=(246, 236, 210), alpha=235):
    ov = Image.new("RGBA", im.size)
    ImageDraw.Draw(ov).rounded_rectangle(box, 14, fill=(*fill, alpha))
    im.alpha_composite(ov)
    thin_frame(ImageDraw.Draw(im), box, gem)


def gem_button(d, box, color, text=None, size=34, state="normal"):
    x0, y0, x1, y1 = box
    m = (y0 + y1) / 2
    hw = (y1 - y0) / 2
    pts = [(x0, m), (x0 + hw, y0), (x1 - hw, y0), (x1, m), (x1 - hw, y1), (x0 + hw, y1)]
    rim = GOLD if state != "disabled" else (150, 145, 135)
    if state == "hover":
        d.polygon([(x - 12 if x < (x0 + x1) / 2 else x + 12, y - 12 if y < m else y + 12 if y > m else y) for x, y in pts],
                  fill=(255, 235, 160))
    d.polygon(pts, fill=rim)
    c = {"normal": color, "hover": tuple(min(255, int(k * 1.3) + 25) for k in color),
         "pressed": tuple(int(k * 0.6) for k in color), "disabled": (120, 118, 115)}[state]
    inner = [(x + (8 if x < (x0 + x1) / 2 else -8), y + (8 if y < m else -8 if y > m else 0)) for x, y in pts]
    d.polygon(inner, fill=c)
    hi = tuple(min(255, k + 70) for k in c)
    d.polygon([inner[1], inner[2], (inner[2][0] - 20, m - 6), (inner[1][0] + 20, m - 6)], fill=hi)
    if text:
        d.text(((x0 + x1) / 2, m), text, font=font(size), fill=(255, 250, 230), anchor="mm", stroke_width=3,
               stroke_fill=tuple(int(k * 0.4) for k in color))


def ribbon(d, box, color, text, size):
    x0, y0, x1, y1 = box
    d.rectangle(box, fill=color)
    d.line((x0, y0 + 4, x1, y0 + 4), fill=GOLD, width=3)
    d.line((x0, y1 - 4, x1, y1 - 4), fill=GOLD, width=3)
    d.text(((x0 + x1) / 2, (y0 + y1) / 2), text, font=font(size), fill=(255, 236, 170), anchor="mm", stroke_width=3,
           stroke_fill=tuple(int(k * 0.4) for k in color))


def menu(v):
    im = wash_bg(v)
    left = v["side"] == "left"
    px = 70 if left else W - 560
    sx = 600 if left else 60
    scene = ill(v["scene"], (940, 780)).convert("RGBA")
    m = Image.new("L", scene.size)
    ImageDraw.Draw(m).rounded_rectangle((30, 30, 910, 750), 60, fill=255)
    im.paste(scene, (sx, 60), m.filter(ImageFilter.GaussianBlur(24)))
    panel(im, (px, 50, px + 490, 850), v["gem"])
    d = ImageDraw.Draw(im)
    ribbon(d, (px + 40, 90, px + 450, 180), v["gem"], "WIZ-WAR", 64)
    d.rounded_rectangle((px + 50, 215, px + 440, 310), 10, fill=(250, 240, 215), outline=GOLD_D, width=2)
    d.text((px + 245, 262), "Welcome back, Owyn", font=font(28), fill=(70, 45, 20), anchor="mm")
    for i, t in enumerate(["Play", "Join a game", "My wizard", "Settings"]):
        gem_button(d, (px + 60, 350 + i * 115, px + 430, 440 + i * 115), v["gems"][i], t, 36)
    return im


def card(im, x, y, name, gem, title, w):
    h = int(w * 1.45)
    c = Image.new("RGBA", (w, h))
    d = ImageDraw.Draw(c)
    d.rounded_rectangle((0, 0, w - 1, h - 1), 10, fill=(246, 236, 210), outline=GOLD, width=4)
    d.text((w / 2, 20), title, font=font(18), fill=(60, 35, 15), anchor="mm")
    c.paste(ill(name, (w - 16, int((w - 16) / 1.88))), (8, 36))
    for i in range(3):
        d.line((16, h - 70 + i * 18, w - 16, h - 70 + i * 18), fill=(170, 150, 115), width=2)
    d.ellipse((w / 2 - 9, h - 18, w / 2 + 9, h), fill=gem)
    im.alpha_composite(c, (int(x), int(y)))


def tab(d, x, y, w, h, gem, label=None, vertical=True):
    d.rounded_rectangle((x, y, x + w, y + h), 12, fill=(246, 236, 210), outline=GOLD, width=4)
    d.ellipse((x + w / 2 - 9, y + 10, x + w / 2 + 9, y + 28), fill=gem)
    if label:
        t = Image.new("RGBA", (h - 40, w), (0, 0, 0, 0))
        ImageDraw.Draw(t).text(((h - 40) / 2, w / 2), label, font=font(20), fill=(70, 45, 20), anchor="mm")
        return t.rotate(90, expand=True)


def game(v, layout):
    im = wash_bg(v, 2)
    board = Image.open(BOARD).convert("RGBA").resize((610, 610))
    bx = (W - 610) // 2
    im.alpha_composite(board, (bx, 30))
    thin_frame(ImageDraw.Draw(im), (bx - 4, 26, bx + 614, 644), v["gem"], r=4)
    for i, (n, t) in enumerate([("fireball", "Fireball"), ("lightning-bolt", "Lightning"), ("shield", "Shield"),
                                ("teleport", "Teleport"), ("stone-dead", "Stone Dead"), ("zot", "Zot")]):
        card(im, 345 + i * 155, 600 if i != 2 else 570, n, v["gem"], t, 150)
    d = ImageDraw.Draw(im)
    gem = v["gem"]

    def wizards(x, y):
        panel(im, (x, y, x + 330, y + 400), gem)
        d = ImageDraw.Draw(im)
        d.text((x + 165, y + 30), "Wizards", font=font(28), fill=(70, 45, 20), anchor="mm")
        for i, (n, c, hp) in enumerate([("Owyn", (200, 40, 40), 15), ("Mira", (40, 110, 200), 11),
                                        ("Tobble", (60, 160, 70), 7), ("Zed", (220, 190, 40), 13)]):
            yy = y + 70 + i * 80
            d.ellipse((x + 20, yy, x + 80, yy + 60), fill=c, outline=GOLD, width=4)
            d.text((x + 95, yy + 4), n, font=font(24), fill=(60, 35, 15))
            d.text((x + 310, yy + 4), f"{hp}", font=font(24), fill=(170, 30, 40), anchor="ra")
            d.rounded_rectangle((x + 95, yy + 38, x + 310, yy + 52), 7, fill=(90, 40, 30))
            d.rounded_rectangle((x + 95, yy + 38, x + 95 + hp * 13, yy + 52), 7, fill=(200, 50, 50))

    def chronicle(x, y):
        panel(im, (x, y, x + 340, y + 360), gem)
        d = ImageDraw.Draw(im)
        d.text((x + 170, y + 30), "Chronicle", font=font(28), fill=(70, 45, 20), anchor="mm")
        for i, t in enumerate(["Owyn cast Fireball", "Mira took 4 damage", "Tobble moved 2", "Zed drew a card",
                               "Your turn"]):
            d.text((x + 25, y + 70 + i * 55), t, font=font(22), fill=(60, 35, 15))
            d.line((x + 25, y + 102 + i * 55, x + 315, y + 102 + i * 55), fill=GOLD, width=2)

    def camera(x, y):
        panel(im, (x, y, x + 200, y + 80), gem)
        d = ImageDraw.Draw(im)
        for k, s in enumerate(["-", "o", "+"]):
            d.ellipse((x + 20 + k * 60, y + 15, x + 70 + k * 60, y + 65), fill=(250, 240, 215), outline=GOLD, width=3)
            d.text((x + 45 + k * 60, y + 40), s, font=font(26), fill=(70, 45, 20), anchor="mm")

    def edge_tab(x, y, label, right):
        d = ImageDraw.Draw(im)
        tab(d, x, y, 50, 170, gem)
        t = Image.new("RGBA", (130, 50))
        ImageDraw.Draw(t).text((65, 25), label, font=font(20), fill=(70, 45, 20), anchor="mm")
        im.alpha_composite(t.rotate(90 if not right else -90, expand=True), (x, y + 36))

    def prompt(y):
        panel(im, (530, y, 1070, y + 70), gem)
        ImageDraw.Draw(im).text((800, y + 35), "Choose a wizard to target", font=font(26), fill=(70, 45, 20),
                                anchor="mm")

    def actions(x, y):
        panel(im, (x, y, x + 280, y + 220), gem)
        d = ImageDraw.Draw(im)
        gem_button(d, (x + 25, y + 25, x + 255, y + 100), v["gems"][0], "End turn", 30)
        gem_button(d, (x + 25, y + 120, x + 255, y + 195), (120, 118, 115), "Undo", 28, "disabled")

    if layout == 0:  # wizards open left, chronicle collapsed to a right tab, camera open, prompt top
        wizards(30, 120); edge_tab(W - 50, 200, "Chronicle", True); camera(30, 560); prompt(20); actions(1290, 650)
    elif layout == 1:  # chronicle open right, wizards collapsed to portrait handles left, camera collapsed
        chronicle(1230, 140); actions(1290, 650); prompt(20)
        for i, c in enumerate([(200, 40, 40), (40, 110, 200), (60, 160, 70), (220, 190, 40)]):
            d = ImageDraw.Draw(im)
            d.rounded_rectangle((-20, 150 + i * 90, 80, 225 + i * 90), 30, fill=(246, 236, 210), outline=GOLD, width=4)
            d.ellipse((12, 157 + i * 90, 72, 217 + i * 90), fill=c, outline=GOLD, width=3)
        edge_tab(0, 560, "Camera", False)
    else:  # both open on the right, stacked; camera collapsed top-left; action bar along the bottom-left
        wizards(1240, 20); chronicle(1230, 440); edge_tab(0, 60, "Camera", False); prompt(20); actions(30, 650)
    return im


PIECES = {
    "frame": "A 9-slice panel frame: a slender gold filigree border, thin and delicate like fine jewellery wire, with "
             "PLAIN even straight edges along all four sides (no ornaments in the middle of the edges), a tiny {g} gem at "
             "each of the four corners; the inside is smooth aged cream parchment, evenly toned, no writing.",
    "corner": "A single delicate corner flourish for the top-left corner of a panel: {motif}, sweeping out of the "
              "corner along both edges, with one small {g} gem at the joint. Light and airy, fine lines, no frame.",
    "clasp": "A small horizontal ornament to sit on the middle of a panel's top edge: {motif}, symmetrical, curling "
             "out to both sides from one small {g} gem in a fine gold setting.",
    "tab": "A small edge-handle tab for a sliding panel: a rounded parchment tab with a slender gold filigree rim, a "
           "tiny {g} gem at the top and a small gold chevron arrow, plain middle with no writing.",
    "btn-normal": "A single wide game button shaped like a long faceted {g} gemstone cut with pointed ends, set in a "
                  "slender gold filigree bezel with {motif} at the ends. Glossy facets, bright sparkle, no label.",
    "btn-hover": "A single wide game button shaped like a long faceted {g} gemstone with pointed ends, set in a slender "
                 "gold filigree bezel with {motif} at the ends; it is lit up brighter with an inner glow and a soft "
                 "golden halo around it (hovered). No label.",
    "btn-pressed": "A single wide game button shaped like a long faceted {g} gemstone with pointed ends, set in a "
                   "slender gold filigree bezel with {motif} at the ends; it is pushed in, darker and deeper in tone "
                   "with the facets shadowed (pressed). No label.",
    "btn-disabled": "A single wide game button shaped like a long faceted gemstone with pointed ends, but dull grey "
                    "clouded stone in a tarnished pale gold bezel with {motif} at the ends (disabled). No label.",
}


def piece_stage(kind, v):
    if kind.startswith("btn"):
        im = Image.new("RGB", (1600, 520), "white")
        gem_button(ImageDraw.Draw(im), (200, 160, 1400, 360), v["gem"], state=kind[4:])
        return im
    im = Image.new("RGB", (1024, 1024), "white")
    d = ImageDraw.Draw(im)
    if kind == "frame":
        d.rounded_rectangle((100, 100, 924, 924), 24, fill=(246, 236, 210))
        thin_frame(d, (100, 100, 924, 924), v["gem"], w=10, r=24)
    elif kind == "corner":
        d.line((200, 200, 820, 200), fill=GOLD, width=10)
        d.line((200, 200, 200, 820), fill=GOLD, width=10)
        for k in range(3):
            d.arc((200 + k * 140, 140, 360 + k * 140, 300), 180, 360, fill=GOLD, width=6)
            d.arc((140, 200 + k * 140, 300, 360 + k * 140), 90, 270, fill=GOLD, width=6)
        d.ellipse((170, 170, 230, 230), fill=v["gem"], outline=GOLD_L, width=4)
    elif kind == "clasp":
        im = Image.new("RGB", (1600, 520), "white")
        d = ImageDraw.Draw(im)
        for s in (-1, 1):
            for k in range(3):
                cx = 800 + s * (120 + k * 150)
                d.arc((cx - 70, 200, cx + 70, 340), 0 if s > 0 else 180, 180 if s > 0 else 360, fill=GOLD, width=8)
        d.ellipse((750, 210, 850, 310), fill=v["gem"], outline=GOLD, width=10)
    elif kind == "tab":
        im = Image.new("RGB", (800, 1200), "white")
        d = ImageDraw.Draw(im)
        d.rounded_rectangle((250, 200, 560, 1000), 60, fill=(246, 236, 210), outline=GOLD, width=10)
        d.ellipse((380, 250, 430, 300), fill=v["gem"])
        d.polygon([(380, 560), (440, 600), (380, 640)], fill=GOLD)
    return im


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    jobs = []
    for i, (name, v) in enumerate(V.items()):
        g = f"{name}"
        menu(v).convert("RGB").save(OUT / f"{name}-menu.png")
        jobs.append({"name": f"{name}-menu", "prompt": STYLE + (
            f"Main menu screen. The whole background is aged parchment paper with loose painted watercolour washes "
            f"and expressive brushstrokes in {v['accent']} over it. On the {v['side']} a tall panel with a slender, "
            f"delicate gold filigree frame of {v['motif']} and small {g} gems at the joins holds a {g} ribbon banner "
            f"reading 'WIZ-WAR', a parchment greeting 'Welcome back, Owyn' and four faceted gemstone buttons in fine gold "
            f"settings ('Play', 'Join a game', 'My wizard', 'Settings'). The rest of the screen is a painted vignette "
            f"of the scene, fading softly into the parchment at its edges, set in {v['place']}. Frames are thin and "
            f"elegant, never thick or chunky.")})
        game(v, i).convert("RGB").save(OUT / f"{name}-game.png")
        jobs.append({"name": f"{name}-game", "prompt": STYLE + (
            f"Gameplay screen. The background is aged parchment with loose painted washes and brushstrokes in "
            f"{v['accent']}. The square stone labyrinth game board and the hand of cards below it fill most of the "
            f"screen. Small floating overlay panels and collapsed edge tabs sit on top, each a cream parchment card with "
            f"a slender delicate gold filigree frame of {v['motif']} and tiny {g} gems at the corners, with soft drop "
            f"shadows so they read as floating. Frames are thin and elegant, never thick or chunky.")})
        bg = wash_bg(v, 3).convert("RGB")
        bg.save(OUT / f"{name}-bg.png")
        jobs.append({"name": f"{name}-bg", "prompt": (
            f"Repaint this as a full-frame background of aged cream parchment paper with loose, expressive painted "
            f"watercolour washes and dry brushstrokes in {v['accent']}, bold and saturated like a fantasy card "
            f"illustrator's sketchbook page. Abstract paint only: no characters, no figures, no creatures, no objects, "
            f"no text, no frame. Fill the whole image edge to edge.")})
        sc = ill(v["scene"], (1600, 900))
        sc.save(OUT / f"{name}-scene.png")
        jobs.append({"name": f"{name}-scene", "prompt": (
            f"Repaint this as a fantasy card illustration in a bold, saturated, slightly cartoonish chibi-friendly "
            f"painting with confident brushwork; keep the characters and their poses, set in {v['place']}. Paint it as a "
            f"vignette on aged parchment: the painting fades out into loose brushstrokes and bare cream paper toward all "
            f"four edges. No text, no frame.")})
        for kind, text in PIECES.items():
            piece_stage(kind, v).save(OUT / f"{name}-{kind}.png")
            jobs.append({"name": f"{name}-{kind}", "prompt": PIECE + text.format(g=f"{name}", motif=v["motif"])})
    (OUT / "jobs.json").write_text(json.dumps(jobs, indent=1))
    print(len(jobs), "jobs")
