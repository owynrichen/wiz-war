# Table dressing detail bake (wiz-war-8ew.40). Run after table_props.py, which rebuilds the meshes and drops their
# UVs. The bake itself is detail_bake.py; these are each prop's settings: one 512² atlas per prop.
SHARE = globals().get("SHARE", "Y:/wiz-war-art")
PROPS = ["prop-candle", "prop-coins", "prop-book", "prop-gems", "prop-teacup", "prop-dice-tray", "prop-scroll", "prop-marker"]
# glossy, glowing or tiny: nothing to paint
FLAT = {"candle-flame", "candle-wick", "gem-blue", "gem-amber", "cup-tea", "scroll-ink", "tray-die"}
# sized for ~400-600 px per board square at 512² (the bake reports px_per_unit): features at least 5-8 px
DETAIL = {
    "candle-brass": ("voronoi", 60, 0.25, 0.12),  # hammered
    "candle-wax": ("noise", (40, 40, 12), 0.25, 0.1),  # soft runs down the column
    "coin-gold": ("voronoi", 70, 0.3, 0.14),  # worn stamping
    # the book is built at real size (~110 px per square at 1024²): coarser frequencies than the miniatures
    "book-leather": ("noise", (9, 9, 9), 0.4, 0.18),  # grained hide
    "book-tooling": ("voronoi", 14, 0.35, 0.16),  # punched tooling
    "book-pages": ("wave", ("Z", 70, 0.4), 0.35, 0.18),  # page edges, ~6 px apart
    "book-brass": ("voronoi", 10, 0.3, 0.14),
    "gems-velvet": ("noise", (40, 40, 40), 0.25, 0.14),
    "gems-cord": ("wave", ("Z", 60, 2), 0.4, 0.2),
    "cup-china": ("noise", (20, 20, 20), 0.05, 0.05),  # glaze, nearly smooth
    "cup-band": ("noise", (20, 20, 20), 0.05, 0.05),
    "tray-wood": ("wave", ("X", 40, 2.5), 0.35, 0.18),  # grain along the tray
    "tray-felt": ("noise", (90, 90, 90), 0.2, 0.12),
    "scroll-parchment": ("noise", (30, 30, 30), 0.2, 0.14),
    "scroll-ribbon": ("wave", ("X", 80, 1), 0.2, 0.1),
    "scroll-wood": ("wave", ("Z", 50, 2), 0.3, 0.16),
    "scroll-feather": ("folds", 40, 0.3, 0.14),  # barbs
    "team": ("noise", (45, 45, 45), 0.15, 0.08),  # brushed enamel paint
    "marker-wood": ("wave", ("Z", 50, 2), 0.3, 0.16),
}
SIZE = 512
AO_DISTANCE = 0.03
AO_FLOOR = 0.6
BAKED = {}
# the book is real size, so it gets a bigger atlas (Owyn, wiz-war-8ew.40)
SIZES = {"prop-book": 1024}
ONLY = globals().get("ONLY")  # bake just these props (the others keep their approved bake)
for _pid in [x for x in PROPS if not ONLY or x in ONLY]:
    COLLECTION = _pid
    PREFIX = _pid
    SIZE = SIZES.get(_pid, 512)
    exec(open(f"{SHARE}/scripts/detail_bake.py").read(), globals())
    BAKED[_pid] = result
result = BAKED
