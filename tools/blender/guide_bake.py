# Guide wizard detail bake (wiz-war-3e3.4.2.7). Run after guide.py, which rebuilds the meshes and drops their UVs:
#   exec(open("<share>/scripts/guide_bake.py").read(), g)
# The bake itself is detail_bake.py (on the share next to this script); these are the guide's settings.
SHARE = globals().get("SHARE", "Y:/wiz-war-art")
COLLECTION = "guide"
PREFIX = "guide"
FLAT = {"guide-eye", "guide-orb", "guide-flame", "guide-mouth", "guide-amber", "guide-white"}
# material: (kind, size, bump strength, shade contrast); kinds in detail_bake.py
DETAIL = {
    "guide-robe": ("folds", 11, 1.0, 0.35),
    "guide-hat": ("folds", 11, 0.6, 0.2),
    "guide-cloth-dark": ("folds", 11, 1.0, 0.35),
    "guide-trim": ("voronoi", 260, 0.2, 0.1),
    "guide-beard": ("folds", 110, 0.9, 0.3),
    "guide-hair": ("folds", 110, 0.9, 0.3),
    "guide-owl": ("noise", (220, 220, 400), 0.5, 0.25),
    "guide-owl-light": ("noise", (220, 220, 400), 0.4, 0.2),
    "guide-wood": ("noise", (300, 300, 18), 0.6, 0.25),
    "guide-leather": ("noise", (120, 120, 120), 0.3, 0.12),
    "guide-stone": ("noise", (60, 60, 60), 0.4, 0.15),
    "guide-earth": ("noise", (90, 90, 90), 0.5, 0.2),
    "guide-grass": ("noise", (200, 200, 20), 0.3, 0.12),
    "guide-cheek": ("noise", (80, 80, 80), 0.15, 0.06),
    "guide-skin": ("noise", (40, 40, 40), 0.05, 0.03),
    "guide-gold": ("noise", (150, 150, 150), 0.1, 0.05),
    "guide-star": ("noise", (150, 150, 150), 0.1, 0.05),
}
exec(open(f"{SHARE}/scripts/detail_bake.py").read(), globals())
