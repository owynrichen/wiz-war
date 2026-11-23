# Treasure kit detail bake (wiz-war-8ew.5.1). Run after treasure.py, which rebuilds the meshes and drops their
# UVs. The bake itself is detail_bake.py (on the share next to this script); these are the treasure's settings.
SHARE = globals().get("SHARE", "Y:/wiz-war-art")
COLLECTION = "treasure"
PREFIX = "treasure"
FLAT = {"rune-glow", "rune-halo", "gem-red", "gem-blue", "gem-green"}
AO_DISTANCE = 0.015  # small pieces packed close (coins, posts on the body): keep occlusion short and soft
AO_FLOOR = 0.65
# material: (kind, size, bump strength, shade contrast); kinds in detail_bake.py. Keep detail coarser than the
# atlas resolution (the bake reports px_per_unit): finer patterns alias into blocks and moire stripes.
DETAIL = {
    # sized for the atlas's ~250 px per board square (the bake reports px_per_unit): every feature at least
    # 5-8 px, or it aliases into blocks and moire. Wave bands repeat every 2pi/(10 x scale) units; Voronoi
    # cells are 1/scale; noise features about 1/scale.
    "wood": ("wave", ("X", 26, 2), 0.35, 0.16),  # grain along the chest's length, ~6 px bands
    "wood-dark": ("noise", (40, 40, 40), 0.3, 0.15),
    "iron": ("voronoi", 40, 0.15, 0.08),  # a gentle hammered finish, ~6 px cells
    "gold": ("voronoi", 45, 0.25, 0.12),  # beaten gold
    "stone": ("voronoi", 38, 0.6, 0.25),  # chisel marks
    "stone-dark": ("voronoi", 38, 0.6, 0.25),
    "team": ("noise", (45, 45, 45), 0.15, 0.08),  # brushed enamel paint
    "rope": ("wave", ("Z", 30, 2), 0.5, 0.25),  # twist
}
exec(open(f"{SHARE}/scripts/detail_bake.py").read(), globals())
