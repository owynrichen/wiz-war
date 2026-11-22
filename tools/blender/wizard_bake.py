# Wizard kit detail bake (wiz-war-8ew.22). Run after wizard.py, which rebuilds the meshes and drops their UVs:
#   exec(open("<share>/scripts/wizard_bake.py").read(), g)
# The bake itself is detail_bake.py (on the share next to this script); these are the wizard's settings.
SHARE = globals().get("SHARE", "Y:/wiz-war-art")
COLLECTION = "wizard"
PREFIX = "wizard"
FLAT = {"eye", "orb", "flame"}
# material: (kind, size, bump strength, shade contrast); kinds in detail_bake.py
DETAIL = {
    "robe": ("folds", 11, 1.0, 0.35),
    "cloth-dark": ("folds", 11, 1.0, 0.35),
    "team": ("folds", 11, 0.6, 0.18),
    "beard": ("folds", 110, 0.9, 0.3),
    "hair": ("folds", 110, 0.9, 0.3),
    "wood": ("noise", (300, 300, 18), 0.6, 0.25),
    "leather": ("noise", (120, 120, 120), 0.3, 0.12),
    "page": ("noise", (400, 400, 400), 0.15, 0.06),
    "stone": ("noise", (60, 60, 60), 0.4, 0.15),
    "earth": ("noise", (90, 90, 90), 0.5, 0.2),
    "grass": ("noise", (200, 200, 20), 0.3, 0.12),
    "mushroom": ("noise", (80, 80, 80), 0.15, 0.06),
    "skin": ("noise", (40, 40, 40), 0.05, 0.03),
    "gold": ("noise", (150, 150, 150), 0.1, 0.05),
}
exec(open(f"{SHARE}/scripts/detail_bake.py").read(), globals())
