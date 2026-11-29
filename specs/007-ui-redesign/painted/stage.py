"""Rough staging collages for the painted UI concepts (repainted by ComfyUI card-repaint).

uv run -p 3.12 --with pillow python stage.py
"""
from pathlib import Path

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).parent
ILL = HERE.parents[2] / "assets/cards/illustrations"
ICONS = HERE.parents[2] / "assets/cards/icons"
OUT = HERE / "staging"
W, H = 1600, 900
F = "/System/Library/Fonts/Supplemental/Georgia Bold.ttf"
GOLD, GOLD_D, GOLD_L = (212, 160, 60), (120, 80, 25), (255, 225, 140)


def font(n):
    return ImageFont.truetype(F, n)


def ill(name, size, blur=0):
    im = Image.open(ILL / f"{name}.webp").convert("RGB")
    s = max(size[0] / im.width, size[1] / im.height)
    im = im.resize((int(im.width * s) + 1, int(im.height * s) + 1))
    im = im.crop((0, 0, *size))
    return im.filter(ImageFilter.GaussianBlur(blur)) if blur else im


def gold_frame(d, box, w=10, jewel=None, r=18):
    x0, y0, x1, y1 = box
    d.rounded_rectangle(box, r, outline=GOLD_D, width=w + 4)
    d.rounded_rectangle((x0 + 2, y0 + 2, x1 - 2, y1 - 2), r, outline=GOLD, width=w)
    d.rounded_rectangle((x0 + 4, y0 + 4, x1 - 4, y1 - 4), r, outline=GOLD_L, width=2)
    for cx, cy in ((x0, y0), (x1, y0), (x0, y1), (x1, y1)):
        d.ellipse((cx - 22, cy - 22, cx + 22, cy + 22), fill=GOLD, outline=GOLD_D, width=4)
        if jewel:
            d.ellipse((cx - 11, cy - 11, cx + 11, cy + 11), fill=jewel, outline=GOLD_L, width=2)


def panel(im, box, fill, alpha=235, **k):
    ov = Image.new("RGBA", im.size)
    ImageDraw.Draw(ov).rounded_rectangle(box, 18, fill=(*fill, alpha))
    im.alpha_composite(ov)
    gold_frame(ImageDraw.Draw(im), box, **k)


def button(d, box, color, text, size=34):
    x0, y0, x1, y1 = box
    dark = tuple(int(c * 0.55) for c in color)
    d.rounded_rectangle(box, 22, fill=dark, outline=GOLD_D, width=6)
    d.rounded_rectangle((x0 + 5, y0 + 5, x1 - 5, y1 - 10), 18, fill=color, outline=GOLD, width=4)
    d.text(((x0 + x1) / 2, (y0 + y1) / 2 - 3), text, font=font(size), fill=(255, 248, 225), anchor="mm",
           stroke_width=3, stroke_fill=dark)


def banner(d, box, color, text, size=64):
    x0, y0, x1, y1 = box
    m = (y0 + y1) / 2
    dark = tuple(int(c * 0.5) for c in color)
    for s in (-1, 1):
        ex = x0 - 50 if s < 0 else x1 + 50
        bx = x0 + 10 if s < 0 else x1 - 10
        d.polygon([(bx, y0 + 18), (ex, y0 + 18), (ex + s * -30, m + 9), (ex, y1 + 18), (bx, y1 + 18)], fill=dark)
    d.rectangle(box, fill=color, outline=GOLD, width=6)
    d.text(((x0 + x1) / 2, m), text, font=font(size), fill=(255, 236, 170), anchor="mm", stroke_width=4,
           stroke_fill=dark)


def card(im, x, y, name, color, title, w=150, rot=0):
    h = int(w * 1.5)
    c = Image.new("RGBA", (w, h))
    d = ImageDraw.Draw(c)
    d.rounded_rectangle((0, 0, w - 1, h - 1), 10, fill=(70, 50, 30), outline=GOLD_D, width=3)
    d.rectangle((6, 6, w - 7, 30), fill=(232, 214, 170))
    d.text((w / 2, 18), title, font=font(13), fill=(40, 25, 10), anchor="mm")
    c.paste(ill(name, (w - 12, int((w - 12) / 1.88))), (6, 34))
    d.rectangle((6, 38 + int((w - 12) / 1.88), w - 7, h - 7), fill=(236, 222, 186))
    for i in range(4):
        d.line((14, h - 70 + i * 14, w - 14, h - 70 + i * 14), fill=(150, 130, 100), width=2)
    d.ellipse((w / 2 - 14, h - 22, w / 2 + 14, h + 6), fill=color)
    c = c.rotate(rot, expand=True, resample=Image.BICUBIC)
    im.alpha_composite(c, (int(x), int(y)))


def icon(im, name, xy, size):
    i = Image.open(ICONS / f"{name}.webp").convert("RGBA").resize((size, size))
    im.alpha_composite(i, xy)


def menu_a():  # Grimoire altar: open book in the middle, two oval portrait windows, jewel night
    im = ill("psychic-storm", (W, H), blur=6).convert("RGBA")
    im.alpha_composite(Image.new("RGBA", (W, H), (30, 10, 60, 120)))
    d = ImageDraw.Draw(im)
    for cx, n in ((260, "gnome-form"), (1340, "fire-cloak")):
        win = ill(n, (300, 420)).convert("RGBA")
        m = Image.new("L", (300, 420))
        ImageDraw.Draw(m).ellipse((0, 0, 299, 419), fill=255)
        im.paste(win, (cx - 150, 260), m)
        d.ellipse((cx - 156, 254, cx + 156, 686), outline=GOLD, width=14)
        d.ellipse((cx - 20, 230, cx + 20, 270), fill=(30, 140, 90), outline=GOLD, width=5)
    panel(im, (520, 200, 1080, 820), (240, 225, 185), jewel=(180, 30, 50))
    d = ImageDraw.Draw(im)
    d.line((800, 215, 800, 805), fill=(160, 130, 90), width=4)
    banner(d, (540, 70, 1060, 170), (150, 25, 45), "WIZ-WAR", 80)
    for i, (c, t) in enumerate([((40, 140, 80), "Play"), ((40, 80, 170), "Join a game"),
                                ((110, 50, 160), "My wizard"), ((150, 110, 40), "Settings")]):
        button(d, (590, 260 + i * 130, 1010, 360 + i * 130), c, t, 40)
    return im


def menu_b():  # Painted stage: red curtains, bright spotlight, chunky buttons on a wooden stage
    im = ill("windrider", (W, H)).convert("RGBA")
    d = ImageDraw.Draw(im)
    for x0, x1 in ((0, 230), (1370, 1600)):
        for k in range(6):
            xs = x0 + k * (x1 - x0) / 6
            d.rectangle((xs, 0, xs + (x1 - x0) / 6, H), fill=(150 + (k % 2) * 30, 20, 30))
    d.rectangle((0, 0, W, 80), fill=(170, 25, 35))
    for k in range(16):
        d.pieslice((k * 100, 30, k * 100 + 100, 130), 0, 180, fill=(170, 25, 35), outline=GOLD, width=4)
    d.polygon([(0, 780), (W, 780), (W, H), (0, H)], fill=(120, 70, 35))
    for k in range(9):
        d.line((0, 790 + k * 14, W, 790 + k * 14), fill=(90, 50, 25), width=3)
    banner(d, (480, 150, 1120, 270), (30, 110, 170), "WIZ-WAR", 96)
    panel(im, (600, 330, 1000, 760), (60, 30, 90), jewel=(40, 170, 220))
    d = ImageDraw.Draw(im)
    for i, (c, t) in enumerate([((230, 120, 30), "Play"), ((40, 160, 90), "Join a game"),
                                ((40, 120, 210), "My wizard")]):
        button(d, (640, 370 + i * 125, 960, 470 + i * 125), c, t, 40)
    return im


def menu_c():  # Tower window: scene fills the screen, gilded side column with a parchment scroll
    im = ill("lightning-bolt", (W, H)).convert("RGBA")
    panel(im, (60, 60, 560, 840), (35, 40, 70), jewel=(30, 150, 110))
    d = ImageDraw.Draw(im)
    banner(d, (110, 100, 510, 200), (110, 30, 110), "WIZ-WAR", 70)
    d.rounded_rectangle((110, 240, 510, 360), 10, fill=(236, 220, 180), outline=GOLD_D, width=4)
    d.text((310, 300), "Welcome back, Owyn", font=font(28), fill=(60, 35, 15), anchor="mm")
    for i, (c, t) in enumerate([((200, 60, 40), "Play"), ((40, 110, 180), "Join a game"),
                                ((60, 140, 70), "My wizard"), ((120, 90, 60), "Settings")]):
        button(d, (130, 400 + i * 105, 490, 485 + i * 105), c, t, 36)
    icon(im, "school-alchemy", (1380, 40), 160)
    return im


def game(variant):
    bgs = {"a": ("fog", (25, 15, 50)), "b": ("thornbush", (20, 60, 40)), "c": ("flood", (20, 35, 70))}
    bg, tint = bgs[variant]
    im = ill(bg, (W, H), blur=8).convert("RGBA")
    im.alpha_composite(Image.new("RGBA", (W, H), (*tint, 150)))
    board = Image.open(HERE / "src/board.webp").convert("RGBA").resize((560, 560))
    im.alpha_composite(board, (520, 70))
    gold_frame(ImageDraw.Draw(im), (512, 62, 1088, 638), w=12, jewel=(170, 30, 40), r=6)
    jewel = {"a": (170, 30, 40), "b": (30, 160, 90), "c": (40, 120, 220)}[variant]
    fill = {"a": (50, 25, 70), "b": (240, 225, 185), "c": (30, 45, 80)}[variant]
    ink = (60, 35, 15) if variant == "b" else (250, 235, 200)
    panel(im, (30, 60, 450, 640), fill, jewel=jewel)
    d = ImageDraw.Draw(im)
    banner(d, (90, 30, 390, 90), (150, 25, 45), "Wizards", 34)
    for i, (n, c) in enumerate([("Owyn", (200, 40, 40)), ("Mira", (40, 110, 200)),
                                ("Tobble", (60, 160, 70)), ("Zed", (220, 190, 40))]):
        y = 120 + i * 125
        d.ellipse((60, y, 160, y + 100), fill=c, outline=GOLD, width=6)
        d.text((180, y + 25), n, font=font(30), fill=ink)
        d.rounded_rectangle((180, y + 62, 420, y + 82), 8, fill=(60, 20, 20), outline=GOLD_D, width=2)
        d.rounded_rectangle((182, y + 64, 182 + 200 - i * 35, y + 80), 8, fill=(200, 40, 50))
    panel(im, (1150, 60, 1570, 640), (236, 222, 186) if variant != "b" else (50, 25, 70), jewel=jewel)
    d = ImageDraw.Draw(im)
    banner(d, (1210, 30, 1510, 90), (30, 90, 150), "Chronicle", 34)
    log_ink = (60, 35, 15) if variant != "b" else (250, 235, 200)
    for i, t in enumerate(["Owyn cast Fireball", "Mira took 3 damage", "Tobble moved 2", "Zed drew a card",
                           "Owyn opened a door", "Your turn"]):
        d.text((1190, 130 + i * 70), t, font=font(26), fill=log_ink)
        d.line((1190, 170 + i * 70, 1530, 170 + i * 70), fill=GOLD_D, width=2)
    d.rectangle((0, 670, W, H), fill=(*tuple(int(c * 0.7) for c in tint), 255))
    d.line((0, 670, W, 670), fill=GOLD, width=10)
    for i, (n, t) in enumerate([("fireball", "Fireball"), ("lightning-bolt", "Lightning"), ("shield", "Shield"),
                                ("teleport", "Teleport"), ("stone-dead", "Stone Dead")]):
        card(im, 380 + i * 165, 690 if i != 2 else 665, n, jewel, t, w=150)
    d = ImageDraw.Draw(im)
    button(d, (1250, 720, 1560, 800), (230, 120, 30), "End turn", 36)
    button(d, (1250, 815, 1560, 880), (90, 80, 90), "Undo", 30)
    for k in range(3):
        d.ellipse((60 + k * 90, 730, 140 + k * 90, 810), fill=(40, 120, 200), outline=GOLD, width=6)
        d.text((100 + k * 90, 770), str(k + 2), font=font(36), fill="white", anchor="mm")
    return im


if __name__ == "__main__":
    OUT.mkdir(exist_ok=True)
    for n, f in [("menu-a", menu_a), ("menu-b", menu_b), ("menu-c", menu_c)]:
        f().convert("RGB").save(OUT / f"{n}.png")
    for v in "abc":
        game(v).convert("RGB").save(OUT / f"game-{v}.png")
    print("ok")
