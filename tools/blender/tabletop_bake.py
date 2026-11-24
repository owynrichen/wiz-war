# Table detail bake (wiz-war-8ew.33). Run after tabletop.py. The bake itself is detail_bake.py; these are the
# table's settings. The table is 36 squares across on a 2048 atlas, so roughly 45-55 px per square (the bake
# reports px_per_unit): keep grain features coarser than ~6 px.
SHARE = globals().get("SHARE", "Y:/wiz-war-art")
COLLECTION = "table"
PREFIX = "table"
SIZE = 2048
FLAT = set()
AO_DISTANCE = 0.12
AO_FLOOR = 0.55
DETAIL = {
    # long grain along the planks (bands across Y), warped into the odd wavy figure
    "oak-a": ("wave", ("Y", 2, 3), 0.45, 0.22),
    "oak-b": ("wave", ("Y", 2.3, 4), 0.45, 0.22),
    "oak-c": ("wave", ("Y", 1.8, 2.5), 0.45, 0.22),
    "oak-dark": ("wave", ("Y", 2, 3), 0.35, 0.18),
    "table-gold": ("voronoi", 4, 0.2, 0.08),
}
exec(open(f"{SHARE}/scripts/detail_bake.py").read(), globals())
