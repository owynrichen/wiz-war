# Treasure kit detail bake (wiz-war-8ew.5.1). Run after treasure.py, which rebuilds the meshes and drops their
# UVs. The bake itself is detail_bake.py (on the share next to this script); these are the treasure's settings.
SHARE = globals().get("SHARE", "Y:/wiz-war-art")
COLLECTION = "treasure"
PREFIX = "treasure"
FLAT = {"rune-glow", "gem-red", "gem-blue", "gem-green"}
AO_DISTANCE = 0.03
# material: (kind, size, bump strength, shade contrast); kinds in detail_bake.py
DETAIL = {
    "wood": ("wave", ("X", 22, 7), 0.9, 0.35),  # grain along the chest's length
    "wood-dark": ("noise", (60, 60, 60), 0.4, 0.2),
    "iron": ("voronoi", 90, 0.6, 0.25),  # hammered
    "gold": ("voronoi", 170, 0.4, 0.2),  # beaten and engraved
    "stone": ("voronoi", 45, 0.7, 0.3),  # chisel marks
    "stone-dark": ("voronoi", 65, 0.7, 0.3),
    "team": ("noise", (140, 140, 140), 0.2, 0.1),  # brushed enamel paint
    "rope": ("wave", ("Z", 140, 4), 0.7, 0.35),  # twist
}
exec(open(f"{SHARE}/scripts/detail_bake.py").read(), globals())
