# Detail bake for the second tutor, the Moon aunt (wiz-war-3e3.4.2.9.1). Run after guide2.py with NAME="guide-moon":
#   exec(open("<share>/scripts/guide_moon_bake.py").read(), g)
# Settings for detail_bake.py, like guide_bake.py's for the Star sage.
SHARE = globals().get("SHARE", "Y:/wiz-war-art")
COLLECTION = "guide-moon"
PREFIX = "guide-moon"
P = "guide-moon-"
FLAT = {P + k for k in ("eye", "orb", "flame", "mouth", "iris", "white", "glow")}
DETAIL = {
    P + "robe": ("folds", 11, 1.0, 0.35),
    P + "hat": ("folds", 11, 0.6, 0.2),
    P + "cloth-dark": ("folds", 11, 1.0, 0.35),
    P + "trim": ("voronoi", 260, 0.2, 0.1),
    P + "hair": ("folds", 110, 0.9, 0.3),
    P + "light": ("folds", 110, 0.9, 0.3),
    P + "pet": ("noise", (220, 220, 400), 0.5, 0.25),
    P + "pet-light": ("noise", (220, 220, 400), 0.4, 0.2),
    P + "wood": ("noise", (300, 300, 18), 0.6, 0.25),
    P + "leather": ("noise", (120, 120, 120), 0.3, 0.12),
    P + "stone": ("noise", (60, 60, 60), 0.4, 0.15),
    P + "earth": ("noise", (90, 90, 90), 0.5, 0.2),
    P + "grass": ("noise", (200, 200, 20), 0.3, 0.12),
    P + "cheek": ("noise", (80, 80, 80), 0.15, 0.06),
    P + "skin": ("noise", (40, 40, 40), 0.05, 0.03),
    P + "gold": ("noise", (150, 150, 150), 0.1, 0.05),
    P + "star": ("noise", (150, 150, 150), 0.1, 0.05),
    P + "freckle": ("noise", (80, 80, 80), 0.1, 0.05),
    P + "petal": ("noise", (80, 80, 80), 0.1, 0.05),
}
exec(open(f"{SHARE}/scripts/detail_bake.py").read(), globals())
