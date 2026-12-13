# Magical table artifacts (wiz-war-8ew.43.1): a kit of painted props that pile round the table's edge.
# Run inside Blender (through table_artifacts_job.py). Deterministic. Blender axes: Z up, -Y toward the viewer
# (glTF +Z); 1 unit = 1 board square = 2 in, and every artifact is built at real size (like prop-book).
# Reuses the table props' builders (table_props.py) so the two sets share their look.
#
# One collection, "artifacts", one mesh object per artifact named artifact-<name> (data/art/artifact-kit.json),
# each with its origin at the centre of its footprint on the table (z = 0) and placed at the world origin, so
# the client can instance any node by name. Names never reuse a wizard kit part (data/art/wizard-kit.json):
# the client hides those unless chosen (the spellbook once vanished that way). While modelling every face
# keeps a flat painted material; table_artifacts_bake.py then bakes them all into one shared atlas and swaps
# them for two materials, "artifact" and "artifact-glow" (glowing liquids, crystals, flames, runes), so a
# pile of artifacts draws in a few calls.
import math

import bmesh
import bpy
from mathutils import Matrix, Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
_g = {"RUN": False, "__name__": "table_props"}
exec(open(f"{SHARE}/scripts/table_props.py").read(), _g)
Part, rot, at, gem_points, collection = _g["Part"], _g["rot"], _g["at"], _g["gem_points"], _g["collection"]

ARTIFACTS = [
    "potion-round", "potion-tall", "potion-flask", "tomes", "scrolls", "crystals", "orb", "skull-candle", "orrery",
    "wands", "staff", "rune-stones", "hourglass", "hoard", "mushrooms", "quills", "cauldron", "map", "moth-cage",
]

# glow colours: the school accents (docs/3d-style-guide.md)
GLOW = {"green": "#7cd67c", "purple": "#c77dff", "blue": "#4fc3f7", "orange": "#ff8a3d", "gold": "#ffd54f", "pale": "#bfeeff", "orb": "#6fb8e8", "flame": "#ffc457"}


def glass(p):
    return p.m("art-glass", "#9fc4c8", 0.15)


def cork(p):
    return p.m("art-cork", "#a57a4c", 0.85)


def glow(p, colour):
    return p.m(f"art-glow-{colour}", GLOW[colour], 0.3, 0.0, 3.0)


def lying(x, y, z, turn):
    """Lay a shape built along Z down along X (turned by `turn` degrees about Z), its axis at height z."""
    return at(x, y, z) @ rot(turn, "Z") @ rot(90, "Y")


# ---------------------------------------------------------------------------------------------- potions


def potion_round(col):
    """A round-bellied flask of green potion, 5 in tall, corked."""
    p = Part("artifact-potion-round", 101)
    liquid, gl, ck = glow(p, "green"), glass(p), cork(p)
    p.lathe([(0.0, 0.0), (0.45, 0.0), (0.72, 0.15), (0.86, 0.5), (0.85, 0.85)], 14, liquid, caps=False)
    p.lathe([(0.85, 0.85), (0.74, 1.25), (0.48, 1.5), (0.24, 1.66), (0.22, 2.05), (0.3, 2.12), (0.26, 2.18), (0.0, 2.18)], 14, gl, caps=False)
    p.lathe([(0.0, 2.1), (0.2, 2.1), (0.23, 2.3), (0.2, 2.42), (0.0, 2.44)], 10, ck, wob=0.05)
    return p.finish(col)


def potion_tall(col):
    """A tall square-shouldered bottle of violet potion, 7 in, with a wax-sealed cork and a parchment tag."""
    p = Part("artifact-potion-tall", 102)
    liquid, gl, ck = glow(p, "purple"), glass(p), cork(p)
    wax = p.m("art-wax-red", "#a8322a", 0.6)
    tag = p.m("art-parchment", "#e6d3a3", 0.85)
    p.lathe([(0.0, 0.0), (0.4, 0.0), (0.46, 0.08), (0.47, 1.9)], 8, liquid, M=rot(22.5, "Z"), caps=False)
    p.lathe([(0.47, 1.9), (0.47, 2.35), (0.3, 2.6), (0.16, 2.72), (0.15, 3.1), (0.21, 3.15), (0.0, 3.16)], 8, gl, M=rot(22.5, "Z"), caps=False)
    p.lathe([(0.0, 3.1), (0.14, 3.1), (0.16, 3.3), (0.2, 3.34), (0.19, 3.44), (0.0, 3.47)], 8, wax, wob=0.08)
    # a small tag tied at the neck, hanging flat against the front of the shoulder
    tilt = at(0, 0, 0) @ rot(-6, "Y")
    p.slab(-0.14, 0.14, -0.47, -0.445, 1.98, 2.3, tag, 0.0, tilt)
    p.lathe([(0.17, 2.66), (0.175, 2.7)], 8, tag, caps=False)
    return p.finish(col)


def potion_flask(col):
    """A conical flask of blue potion, and a little vial of fire lying beside it."""
    p = Part("artifact-potion-flask", 103)
    blue, fire, gl, ck = glow(p, "blue"), glow(p, "orange"), glass(p), cork(p)
    p.lathe([(0.0, 0.0), (0.82, 0.0), (0.88, 0.08), (0.72, 0.6), (0.62, 0.95)], 12, blue, caps=False)
    p.lathe([(0.62, 0.95), (0.34, 1.65), (0.22, 1.95), (0.21, 2.4), (0.28, 2.46), (0.0, 2.47)], 12, gl, caps=False)
    p.lathe([(0.0, 2.4), (0.19, 2.4), (0.22, 2.62), (0.0, 2.66)], 10, ck)
    # the vial: 2.8 in long, lying along X with its cork toward the flask
    v = lying(0.95, -0.85, 0.2, 200)
    p.lathe([(0.0, -0.7), (0.16, -0.66), (0.2, -0.5), (0.2, 0.25)], 8, fire, v, caps=False)
    p.lathe([(0.2, 0.25), (0.2, 0.55), (0.14, 0.6), (0.0, 0.6)], 8, gl, v, caps=False)
    p.lathe([(0.0, 0.5), (0.12, 0.5), (0.14, 0.8), (0.0, 0.82)], 8, ck, v)
    return p.finish(col)


# ------------------------------------------------------------------------------------------- books, paper


def tomes(col):
    """Three old tomes stacked a little askew, a ribbon hanging from the middle one."""
    p = Part("artifact-tomes", 104)
    pages = p.m("art-pages", "#eadcb8", 0.9)
    gilt = p.m("art-brass", "#d0a443", 0.4, 0.8)
    ribbon = p.m("art-wax-red", "#a8322a", 0.6)
    z = 0.0
    for i, (w, d, h, turn, hexc) in enumerate(((2.3, 1.75, 0.62, 0, "#4a2f6b"), (2.0, 1.5, 0.55, 14, "#2f5a3a"), (1.7, 1.3, 0.48, -9, "#6b2a1e"))):
        leather = p.m(f"art-leather-{i}", hexc, 0.75)
        M = at(0.1 * i, -0.05 * i, z) @ rot(turn, "Z")
        c = 0.07
        p.slab(-w, w, -d, d, 0.0, c, leather, 0.02, M)
        p.slab(-w, w, -d, d, h - c, h, leather, 0.02, M)
        p.slab(-w + 0.12, w - 0.07, -d + 0.07, d - 0.07, c, h - c, pages, 0.0, M, bottom=False)
        # rounded spine along -X, with two gilt bands
        p.hull([M @ Vector((-w - 0.12 * math.sin(math.pi * k / 4), y, h / 2 - (h / 2) * math.cos(math.pi * k / 4))) for k in range(5) for y in (-d, d)]
               + [M @ Vector((-w + 0.12, y, zz)) for y in (-d, d) for zz in (0.0, h)], leather, smooth=True)
        for y in (-d * 0.55, d * 0.55):
            p.slab(-w - 0.14, -w + 0.05, y - 0.08, y + 0.08, 0.04, h - 0.04, gilt, 0.0, M)
        # a gilt corner plate on the front cover
        p.hull([M @ Vector(v) for v in ((w, -d, h), (w - 0.45, -d, h), (w, -d + 0.45, h), (w, -d, h + 0.03), (w - 0.4, -d, h + 0.03), (w, -d + 0.4, h + 0.03))], gilt)
        if i == 1:
            p.slab(w * 0.2, w * 0.2 + 0.18, -d - 0.6, -d + 0.1, 0.02, 0.05, ribbon, 0.0, M @ at(0, 0, -0.03) @ rot(-8, "X"))
        z += h
    return p.finish(col)


def scrolls(col):
    """Two loose scrolls, 10 in across, one tied with a sealed ribbon, the other half unrolled."""
    p = Part("artifact-scrolls", 105)
    parch = p.m("art-parchment", "#e6d3a3", 0.85)
    edge = p.m("art-parchment-old", "#cdb47f", 0.9)
    ribbon = p.m("art-wax-red", "#a8322a", 0.6)
    ink = p.m("art-ink", "#2b2420", 0.8)
    R, L = 0.38, 2.4
    roll = lying(-0.2, 0.9, R, 8)
    p.lathe([(R, -L), (R * 1.03, 0.0), (R, L)], 12, parch, roll, wob=0.02)
    # the rolled ends (wiz-war-so3w): a thin closed disc of older paper standing just proud of the roll's own end cap,
    # never coplanar with it (the old zero-thickness disc sat on the cap and z-fought)
    for s in (-1, 1):
        p.lathe([(0.0, 0.006), (R * 0.95, 0.006), (R * 0.95, 0.014), (0.0, 0.014)], 12, edge, roll @ at(0, 0, s * L) @ rot(90 - 90 * s, "X"))
    p.lathe([(R + 0.03, -0.16), (R + 0.03, 0.16)], 12, ribbon, roll, caps=False)
    p.lathe([(0.0, 0.0), (0.22, 0.0), (0.24, 0.07), (0.0, 0.09)], 10, ribbon, at(-0.2 + 0.02, 0.9 - R - 0.02, R) @ rot(90, "X") @ rot(0, "Z"))
    # the second: a rolled end and a sheet unrolled flat toward the viewer, with lines of writing
    roll2 = lying(0.0, -0.4, 0.3, -6)
    p.lathe([(0.3, -2.3), (0.31, 0.0), (0.3, 2.3)], 12, parch, roll2, wob=0.02)
    for s in (-1, 1):
        p.lathe([(0.0, 0.006), (0.28, 0.006), (0.28, 0.014), (0.0, 0.014)], 12, edge, roll2 @ at(0, 0, s * 2.3) @ rot(90 - 90 * s, "X"))
    M = at(0.0, -0.4, 0) @ rot(-6, "Z")
    p.slab(-2.3, 2.3, -2.6, -0.1, 0.0, 0.03, parch, 0.0, M)
    for k in range(5):
        y = -0.55 - k * 0.38
        x1 = 1.6 - (0.9 if k == 4 else 0.25 * (k % 2))
        p.slab(-1.8, x1, y - 0.05, y + 0.05, 0.03, 0.036, ink, 0.0, M, bottom=False)
    return p.finish(col)


def map_(col):
    """A map 16 x 11 in, curling at both ends, inked coasts and a route, pinned with four coloured pins."""
    p = Part("artifact-map", 106)
    parch = p.m("art-parchment", "#e6d3a3", 0.85)
    land = p.m("art-map-land", "#b9a56a", 0.9)
    sea = p.m("art-map-sea", "#9cb3a6", 0.9)
    ink = p.m("art-ink", "#2b2420", 0.8)
    steel = p.m("art-steel", "#b8bcc2", 0.35, 0.9)
    W, D = 4.0, 2.75
    # the sheet: flat in the middle, each short end rolling up into a loose curl
    xs = [-W - 0.25, -W, -W + 0.5, -W + 1.3, 0.0, W - 1.3, W - 0.5, W, W + 0.25]
    curl = {0: 0.42, 1: 0.18, 2: 0.03, 6: 0.03, 7: 0.18, 8: 0.42}
    inset = {0: 0.35, 8: -0.35}
    top = []
    for i, x in enumerate(xs):
        top.append([p.bm.verts.new((x + inset.get(i, 0), y, curl.get(i, 0.0) + 0.02)) for y in (-D, -D / 3, D / 3, D)])
    fs = []
    for i in range(len(xs) - 1):
        for j in range(3):
            fs.append(p.bm.faces.new((top[i][j], top[i + 1][j], top[i + 1][j + 1], top[i][j + 1])))
    p.paint(fs, parch, True)
    # under side, so the curls aren't hollow from below
    bot = [[p.bm.verts.new(v.co - Vector((0, 0, 0.02))) for v in row] for row in top]
    fs = [p.bm.faces.new((bot[i][j + 1], bot[i + 1][j + 1], bot[i + 1][j], bot[i][j])) for i in range(len(xs) - 1) for j in range(3)]
    p.paint(fs, parch, True)
    # the sea and two islands, then a dotted route and a compass star (a hair above the sheet)
    p.slab(-W + 1.0, W - 1.0, -D + 0.3, D - 0.3, 0.02, 0.025, sea, 0.0, bottom=False)
    for cx, cy, pts in ((-1.3, 0.6, 7), (1.4, -0.7, 6)):
        rr = [1.0, 1.25, 0.8, 1.1, 0.9, 1.3, 0.85][:pts]
        poly = [(cx + math.cos(2 * math.pi * k / pts) * rr[k] * 1.1, cy + math.sin(2 * math.pi * k / pts) * rr[k] * 0.75) for k in range(pts)]
        p.hull([Vector((x, y, z)) for x, y in poly for z in (0.025, 0.035)], land)
    for k in range(7):
        t = k / 6
        x, y = -1.3 + 2.7 * t, 0.6 - 1.3 * t + 0.5 * math.sin(t * math.pi)
        p.slab(x - 0.08, x + 0.08, y - 0.05, y + 0.05, 0.035, 0.042, ink, 0.0, bottom=False)
    cx, cy = W - 1.7, D - 1.0
    star = []
    for k in range(8):
        a = math.pi * k / 4
        r = 0.5 if k % 2 == 0 else 0.16
        star.append(Vector((cx + math.cos(a) * r, cy + math.sin(a) * r, 0.03)))
    for k in range(0, 8, 2):
        p.hull([Vector((cx, cy, 0.03)), star[k], star[k - 1], star[(k + 1) % 8], Vector((cx, cy, 0.045))], ink)
    # pins with coloured heads, pushed in at the corners of the flat part
    for (x, y), hexc in zip(((-W + 1.1, D - 0.3), (W - 1.1, D - 0.3), (-W + 1.1, -D + 0.3), (W - 1.1, -D + 0.3)), ("#c83c30", "#3d64a8", "#e8b83a", "#7a4aa8")):
        head = p.m(f"art-pin-{hexc[1:]}", hexc, 0.35)
        p.lathe([(0.0, 0.0), (0.025, 0.0), (0.025, 0.42), (0.0, 0.42)], 4, steel, at(x, y, 0.0) @ rot(8, "X"))
        p.blob(at(x, y, 0) @ rot(8, "X") @ Vector((0, 0, 0.5)), (0.14, 0.14, 0.14), head, subdiv=1, jit=0.0)
    return p.finish(col)


# ------------------------------------------------------------------------------------------------ crystal


def crystal_points(base, axis, r, length, turn):
    """A six-sided crystal growing from `base` along `axis`: a prism with a pointed tip."""
    q = Vector((0, 0, 1)).rotation_difference(axis.normalized()).to_matrix().to_4x4()
    M = Matrix.Translation(base) @ q @ rot(turn, "Z")
    pts = []
    for k in range(6):
        a = math.pi * k / 3
        for z in (-0.2, length * 0.75):
            pts.append(M @ Vector((math.cos(a) * r, math.sin(a) * r, z)))
    pts.append(M @ Vector((0, 0, length)))
    return pts


def crystals(col):
    """A cluster of violet crystals, 5 in tall, growing from a lump of rock."""
    p = Part("artifact-crystals", 107)
    rock = p.m("art-rock", "#6d6a72", 0.9)
    lit = glow(p, "purple")
    pale = p.m("art-crystal", "#8a5fb8", 0.2)
    p.blob((0, 0, 0.2), (1.2, 0.95, 0.5), rock, subdiv=2, jit=0.15, floor=0.0)
    spikes = ((0.0, 0.0, 0, 0, 1, 0.42, 2.5, lit), (0.5, 0.2, 0.45, 0.2, 1, 0.3, 1.6, pale), (-0.45, 0.25, -0.5, 0.25, 1, 0.32, 1.8, lit),
              (0.1, -0.45, 0.1, -0.55, 1, 0.26, 1.3, pale), (-0.3, -0.3, -0.6, -0.5, 1, 0.22, 1.1, lit), (0.55, -0.3, 0.8, -0.4, 1, 0.2, 0.9, lit),
              (-0.1, 0.55, -0.1, 0.7, 1, 0.24, 1.2, pale))
    for i, (x, y, ax, ay, az, r, h, mi) in enumerate(spikes):
        p.hull(crystal_points(Vector((x, y, 0.35)), Vector((ax, ay, az)), r, h, 17 * i), mi)
    return p.finish(col)


def orb(col):
    """A scrying orb, 4 in across, held in a brass claw stand."""
    p = Part("artifact-orb", 108)
    brass = p.m("art-brass", "#d0a443", 0.4, 0.8)
    wood = p.m("art-wood-dark", "#4a2c17", 0.7)
    lit = glow(p, "orb")
    p.lathe([(0.0, 0.0), (0.95, 0.0), (1.0, 0.12), (0.9, 0.3), (0.0, 0.3)], 16, wood)
    p.lathe([(0.0, 0.3), (0.55, 0.3), (0.5, 0.42), (0.3, 0.5), (0.26, 0.7), (0.38, 0.78), (0.0, 0.8)], 12, brass)
    for k in range(3):
        a = 2 * math.pi * k / 3
        c, s = math.cos(a), math.sin(a)
        claw = [(0.3, 0.72), (0.72, 0.95), (0.86, 1.35), (0.7, 1.62)]
        pts = []
        for (r0, z0) in claw:
            for w in (-0.08, 0.08):
                pts.append(Vector((c * r0 - s * w, s * r0 + c * w, z0)))
        for (r0, z0), (r1, z1) in zip(claw, claw[1:]):
            p.hull([pt for pt in pts if abs(pt.z - z0) < 1e-6 or abs(pt.z - z1) < 1e-6] + [pt + Vector((c * 0.07, s * 0.07, 0)) for pt in pts if abs(pt.z - z0) < 1e-6 or abs(pt.z - z1) < 1e-6], brass)
    p.blob((0, 0, 1.6), (0.98, 0.98, 0.98), lit, subdiv=2, jit=0.0)
    return p.finish(col)


# ------------------------------------------------------------------------------------------------- skull


def skull_candle(col):
    """An old skull, 6 in long, with a guttering candle stub stuck on its crown."""
    p = Part("artifact-skull-candle", 109)
    bone = p.m("art-bone", "#e3d6b8", 0.8)
    dark = p.m("art-socket", "#2a1f1a", 0.95)
    wax = p.m("art-wax", "#f0dfb4", 0.65)
    wick = p.m("art-wick", "#2a1a10", 0.9)
    flame = glow(p, "flame")
    p.blob((0, 0.1, 1.05), (0.95, 1.1, 0.9), bone, subdiv=2, jit=0.03, floor=0.0)  # cranium
    p.blob((0, -0.75, 0.75), (0.85, 0.75, 0.7), bone, subdiv=2, jit=0.03, floor=0.0)  # face
    p.blob((0, -0.95, 0.22), (0.62, 0.5, 0.25), bone, subdiv=1, jit=0.03, floor=0.0)  # jaw
    for s in (-1, 1):
        p.blob((s * 0.42, -1.33, 1.0), (0.26, 0.12, 0.24), dark, subdiv=1, jit=0.0)  # sockets
        p.blob((s * 0.62, -0.7, 1.05), (0.18, 0.2, 0.2), bone, subdiv=1, jit=0.02)  # cheekbones
    p.hull([Vector(v) for v in ((-0.12, -1.5, 0.72), (0.12, -1.5, 0.72), (0.0, -1.56, 0.9), (0.0, -1.4, 0.62), (-0.1, -1.4, 0.7), (0.1, -1.4, 0.7))], dark)
    for k in range(6):  # teeth
        x = -0.38 + k * 0.152
        p.slab(x - 0.06, x + 0.06, -1.52, -1.3, 0.28, 0.5, bone, 0.02)
    # the candle stub on the crown, wax running down over the bone
    p.lathe([(0.0, 1.88), (0.34, 1.93), (0.33, 2.38), (0.35, 2.6), (0.28, 2.64), (0.2, 2.58), (0.0, 2.57)], 12, wax, at(0.1, 0.3, 0), wob=0.04)
    p.blob((0.1, 0.3, 2.0), (0.5, 0.45, 0.1), wax, subdiv=1, jit=0.15)
    for a, h in ((0.6, 1.7), (2.7, 1.8), (4.4, 1.62)):
        p.blob((0.1 + math.cos(a) * 0.42, 0.3 + math.sin(a) * 0.42, h), (0.09, 0.09, 0.3), wax, subdiv=1, jit=0.1)
    p.slab(0.08, 0.12, 0.28, 0.32, 2.56, 2.73, wick)
    p.lathe([(0.0, 2.68), (0.09, 2.74), (0.12, 2.86), (0.08, 3.03), (0.03, 3.16), (0.0, 3.22)], 8, flame, at(0.1, 0.3, 0))
    return p.finish(col)


# --------------------------------------------------------------------------------------------------- orrery


def orrery(col):
    """A brass orrery, 8 in tall: a glowing sun on a column, two tilted rings carrying their planets."""
    p = Part("artifact-orrery", 110)
    brass = p.m("art-brass", "#d0a443", 0.4, 0.8)
    wood = p.m("art-wood-dark", "#4a2c17", 0.7)
    sun = glow(p, "gold")
    planets = [p.m(f"art-planet-{h[1:]}", h, 0.5) for h in ("#5d8fd6", "#c4563a", "#8ac27a")]
    p.lathe([(0.0, 0.0), (1.2, 0.0), (1.25, 0.15), (1.1, 0.32), (0.0, 0.32)], 16, wood)
    p.lathe([(0.0, 0.32), (0.6, 0.32), (0.5, 0.45), (0.15, 0.6), (0.11, 2.6), (0.2, 2.7), (0.0, 2.72)], 12, brass)
    S = 3.3
    p.blob((0, 0, S), (0.45, 0.45, 0.45), sun, subdiv=2, jit=0.0)
    for R, tilt, turn, k in ((1.2, 18, 0, 0), (1.8, -12, 40, 1)):
        M = at(0, 0, S) @ rot(turn, "Z") @ rot(tilt, "X")
        p.torus(R, 0.045, 24, 5, brass, M)
        a = 1.0 + 2.2 * k
        p.blob(M @ Vector((math.cos(a) * R, math.sin(a) * R, 0)), (0.2 + 0.06 * k,) * 3, planets[k], subdiv=1, jit=0.0)
        # a spoke from the column to the ring
        p.hull([at(0, 0, S) @ Vector((0, 0, -0.5)) + Vector((dx, dy, 0)) for dx in (-0.03, 0.03) for dy in (-0.03, 0.03)]
               + [M @ Vector((-R, 0, 0)) + Vector((dx, dy, 0)) for dx in (-0.03, 0.03) for dy in (-0.03, 0.03)], brass)
    # a moon on its own little arm
    p.blob((2.0, -0.9, 2.2), (0.14, 0.14, 0.14), planets[2], subdiv=1, jit=0.0)
    p.hull([Vector((0, 0, 2.2)) + Vector((0, dy, dz)) for dy in (-0.03, 0.03) for dz in (-0.03, 0.03)]
           + [Vector((2.0, -0.9, 2.2)) + Vector((0, dy, dz)) for dy in (-0.03, 0.03) for dz in (-0.03, 0.03)], brass)
    return p.finish(col)


# ----------------------------------------------------------------------------------------- wands, staff


def wand_profile(L, r0, r1):
    return [(0.0, 0.0), (r0, 0.02), (r0 * 1.15, 0.5), (r0, 0.9), (r0 * 1.1, 1.1), (r0 * 0.85, 1.3), ((r0 + r1) / 2, L * 0.6), (r1, L - 0.05), (0.0, L)]


def wands(col):
    """Two wands lying crossed, 12 in long: a pale birch one with a crystal tip and a dark knotted one."""
    p = Part("artifact-wands", 111)
    birch = p.m("art-wood-pale", "#c9b48a", 0.65)
    dark = p.m("art-wood-dark", "#4a2c17", 0.7)
    grip = p.m("art-leather-0", "#4a2f6b", 0.75)
    tip = glow(p, "blue")
    L = 6.0
    a = lying(-3.0, -0.4, 0.14, 8)
    p.lathe(wand_profile(L, 0.14, 0.06), 8, birch, a)
    p.lathe([(0.16, 0.1), (0.17, 0.45), (0.16, 0.8)], 8, grip, a, caps=False)
    p.hull(crystal_points(a @ Vector((0, 0, L - 0.1)), (a.to_3x3() @ Vector((0, 0, 1))), 0.09, 0.45, 0), tip)
    b = lying(-2.6, 0.9, 0.36, -14) @ rot(-4, "Y")
    p.lathe(wand_profile(L - 0.4, 0.15, 0.07), 8, dark, b, wob=0.1)
    for z in (2.0, 3.6):
        p.blob(b @ Vector((0.12, 0, z)), (0.1, 0.1, 0.16), dark, subdiv=1, jit=0.1)
    return p.finish(col)


def staff(col):
    """A short gnarled staff, 20 in, lying on the table, its claw head gripping a glowing ember stone."""
    p = Part("artifact-staff", 112)
    wood = p.m("art-wood", "#6b4423", 0.7)
    wrap = p.m("art-leather-0", "#4a2f6b", 0.75)
    ember = glow(p, "orange")
    L = 10.0
    tilt = math.degrees(math.atan2(0.42 - 0.2, L))
    M = at(-5.0, 0.0, 0.2) @ rot(90 - tilt, "Y")
    prof = [(0.0, 0.0), (0.16, 0.02)] + [(0.2 - 0.03 * math.sin(k * 1.7), L * k / 8) for k in range(1, 8)] + [(0.24, L - 0.6), (0.3, L - 0.3)]
    p.lathe(prof, 8, wood, M, wob=0.08, caps=True)
    p.lathe([(0.23, L * 0.55), (0.24, L * 0.62), (0.23, L * 0.68)], 8, wrap, M, caps=False)
    head = M @ Vector((0, 0, L))
    p.blob(head + Vector((0.32, 0, 0.02)), (0.32, 0.32, 0.32), ember, subdiv=2, jit=0.0)
    ax = (M.to_3x3() @ Vector((0, 0, 1))).normalized()
    for k in range(3):
        a = 2 * math.pi * k / 3 + 0.4
        side = Vector((0, math.cos(a), math.sin(a)))
        base = head - ax * 0.15 + side * 0.2
        p.hull([base + Vector(d) for d in ((0, 0.05, 0), (0, -0.05, 0), (0, 0, 0.05))]
               + [head + ax * 0.55 + side * 0.22 + Vector(d) for d in ((0, 0.03, 0), (0, -0.03, 0))], wood)
    for v in p.bm.verts:
        v.co.z = max(v.co.z, 0.0)
    return p.finish(col)


# ---------------------------------------------------------------------------------------------- rune stones


RUNES = [((-0.2, -0.2, 0.2, 0.2), (0.2, -0.2, -0.2, 0.2)), ((0.0, -0.25, 0.0, 0.25), (0.0, 0.05, 0.2, 0.22)), ((-0.18, -0.22, 0.0, 0.22), (0.0, 0.22, 0.18, -0.22)),
         ((0.0, -0.25, 0.0, 0.25), (-0.18, 0.0, 0.18, 0.0)), ((-0.15, 0.25, -0.15, -0.25), (-0.15, 0.0, 0.18, 0.22)), ((-0.18, 0.2, 0.18, 0.2), (0.0, 0.2, 0.0, -0.25))]


def rune_stones(col):
    """Six river pebbles, 1.5 in across, each cut with a glowing rune, scattered from a little leather bag."""
    p = Part("artifact-rune-stones", 113)
    stone = p.m("art-stone", "#8a8f96", 0.85)
    bag = p.m("art-leather-tan", "#8a5a33", 0.8)
    cord = p.m("art-brass", "#d0a443", 0.4, 0.8)
    lit = glow(p, "gold")
    spots = ((0.0, 0.0, 10), (0.95, 0.3, 50), (-0.8, 0.45, 100), (0.4, -0.85, 150), (-0.55, -0.7, 210), (1.25, -0.6, 280))
    for (x, y, turn), rune in zip(spots, RUNES):
        H = 0.28
        p.blob((x, y, H / 2), (0.42, 0.34, H / 2), stone, subdiv=1, jit=0.08, floor=0.0)
        M = at(x, y, H - 0.005) @ rot(turn, "Z")
        for x0, y0, x1, y1 in rune:
            d = Vector((x1 - x0, y1 - y0, 0))
            n = Vector((-d.y, d.x, 0)).normalized() * 0.035
            a, b = Vector((x0, y0, 0)), Vector((x1, y1, 0))
            p.hull([M @ (v + Vector((0, 0, dz))) for v in (a + n, a - n, b + n, b - n) for dz in (0.0, 0.03)], lit)
    p.lathe([(0.0, 0.0), (0.45, 0.0), (0.6, 0.25), (0.55, 0.55), (0.3, 0.75), (0.2, 0.8), (0.32, 0.98), (0.0, 0.95)], 10, bag, at(-1.4, 1.3, 0), wob=0.1)
    p.torus(0.22, 0.04, 10, 4, cord, at(-1.4, 1.3, 0.8))
    return p.finish(col)


# ------------------------------------------------------------------------------------------------ hourglass


def hourglass(col):
    """An hourglass, 7 in tall, in a turned wooden frame, its sand glowing faintly gold."""
    p = Part("artifact-hourglass", 114)
    wood = p.m("art-wood", "#6b4423", 0.7)
    gl = glass(p)
    sand = glow(p, "gold")
    for z0, z1 in ((0.0, 0.28), (3.22, 3.5)):
        p.lathe([(0.0, z0), (0.95, z0), (1.0, z0 + 0.06), (1.0, z1 - 0.06), (0.95, z1), (0.0, z1)], 6, wood, rot(30, "Z"))
    for k in range(3):
        a = 2 * math.pi * k / 3
        p.lathe([(0.0, 0.28), (0.11, 0.28), (0.07, 0.9), (0.12, 1.75), (0.07, 2.6), (0.11, 3.22), (0.0, 3.22)], 6, wood, at(math.cos(a) * 0.78, math.sin(a) * 0.78, 0))
    # bulbs: the sand shows through the glass where it lies, so those bands of the shell are sand
    p.lathe([(0.0, 0.28), (0.35, 0.28), (0.6, 0.55), (0.64, 0.95), (0.52, 1.25)], 12, sand, caps=False)
    p.lathe([(0.52, 1.25), (0.3, 1.55), (0.08, 1.75), (0.07, 1.8)], 12, gl, caps=False)
    p.lathe([(0.07, 1.8), (0.1, 1.86), (0.25, 2.0)], 12, sand, caps=False)
    p.lathe([(0.25, 2.0), (0.55, 2.3), (0.64, 2.65), (0.6, 2.95), (0.35, 3.22), (0.0, 3.22)], 12, gl, caps=False)
    return p.finish(col)


# ----------------------------------------------------------------------------------------------------- hoard


def hoard(col):
    """A heap of gold coins, 6 in across, with cut jewels and a jewelled ring in it."""
    p = Part("artifact-hoard", 115)
    gold = p.m("art-gold", "#e2b443", 0.35, 0.85)
    gems = [p.m(f"art-gem-{h[1:]}", h, 0.12) for h in ("#d23a4a", "#3fbf6a", "#4f8fe6", "#b05ee0")]
    p.blob((0, 0, 0.0), (1.5, 1.25, 0.85), gold, subdiv=2, jit=0.12, floor=0.0)
    R, T = 0.5, 0.08
    prof = [(0.0, 0.0), (R * 0.93, 0.0), (R, T * 0.5), (R * 0.93, T), (0.0, T)]
    for i in range(14):
        a = i * 2.39996
        r = 0.4 + 0.12 * i
        x, y = math.cos(a) * r * 1.1, math.sin(a) * r * 0.95
        h = max(0.0, 0.85 * (1 - (x / 1.6) ** 2 - (y / 1.35) ** 2)) ** 0.5 * 0.85 if r < 1.5 else 0.0
        tilt = p.rnd.uniform(5, 35) if h > 0.05 else p.rnd.uniform(0, 6)
        p.lathe(prof, 10, gold, at(x, y, max(h - 0.08, 0.0) + math.sin(math.radians(tilt)) * R * 0.6) @ rot(math.degrees(a), "Z") @ rot(tilt, "X"), smooth=False)
    for i, (x, y, r) in enumerate(((0.3, 0.2, 0.28), (-0.5, -0.3, 0.24), (0.7, -0.6, 0.22), (-0.2, 0.75, 0.2), (1.6, 0.5, 0.2))):
        z = max(0.0, 0.85 * (1 - (x / 1.6) ** 2 - (y / 1.35) ** 2)) ** 0.5 * 0.85
        p.hull(gem_points((x, y, z + r * 0.6), r, r * 1.5, 41 * i), gems[i % 4])
    p.torus(0.28, 0.06, 12, 5, gold, at(-1.5, -0.9, 0.06))
    p.hull(gem_points((-1.5, -1.2, 0.18), 0.12, 0.18, 0), gems[3])
    return p.finish(col)


# ------------------------------------------------------------------------------------------------- mushrooms


def mushrooms(col):
    """A clump of toadstools, 3 in tall, on a mossy tuft, two of them glowing."""
    p = Part("artifact-mushrooms", 116)
    moss = p.m("art-moss", "#4f6b33", 0.95)
    stem = p.m("art-stem", "#e8dcc0", 0.8)
    red = p.m("art-cap-red", "#b8392c", 0.6)
    spot = p.m("art-cap-spot", "#f4efe2", 0.7)
    lit = glow(p, "green")
    p.blob((0, 0, 0.0), (1.0, 0.8, 0.28), moss, subdiv=2, jit=0.2, floor=0.0)
    for i, (x, y, h, r, lean, mi) in enumerate(((0.0, 0.0, 1.5, 0.55, 0, red), (0.5, 0.25, 1.05, 0.4, 14, red), (-0.45, 0.2, 0.9, 0.35, -18, lit),
                                                 (0.2, -0.45, 0.65, 0.3, 10, lit), (-0.2, -0.35, 0.45, 0.22, -8, red))):
        M = at(x, y, 0.1) @ rot(lean, "Y") @ rot(37 * i, "Z") @ rot(lean * 0.5, "X")
        p.lathe([(0.0, 0.0), (r * 0.3, 0.0), (r * 0.24, h * 0.5), (r * 0.27, h - 0.05), (0.0, h - 0.05)], 8, stem, M)
        p.lathe([(0.0, h - 0.12), (r, h - 0.1), (r * 1.02, h), (r * 0.8, h + r * 0.5), (r * 0.4, h + r * 0.75), (0.0, h + r * 0.8)], 10, mi, M)
        if mi == red:
            for k in range(4):
                a = 1.3 * k + i
                p.blob(M @ Vector((math.cos(a) * r * 0.55, math.sin(a) * r * 0.55, h + r * 0.58)), (r * 0.14, r * 0.14, r * 0.07), spot, subdiv=1, jit=0.0)
    return p.finish(col)


# --------------------------------------------------------------------------------------------------- quills


def quills(col):
    """A quill set: a squat glass inkwell with two quills standing in it and one lying beside, 10 in quills."""
    p = Part("artifact-quills", 117)
    inkglass = p.m("art-ink-glass", "#1e2c3c", 0.15)
    brass = p.m("art-brass", "#d0a443", 0.4, 0.8)
    white = p.m("art-feather", "#f3eee4", 0.8)
    teal = p.m("art-feather-teal", "#2f7f86", 0.75)
    nib = p.m("art-steel", "#b8bcc2", 0.35, 0.9)
    p.lathe([(0.0, 0.0), (0.62, 0.0), (0.66, 0.12), (0.6, 0.5), (0.36, 0.66), (0.25, 0.7), (0.0, 0.68)], 12, inkglass)
    p.lathe([(0.25, 0.66), (0.32, 0.7), (0.32, 0.8), (0.22, 0.82), (0.0, 0.76)], 12, brass)
    vane = [(0.0, 1.0), (0.18, 1.6), (0.3, 2.6), (0.26, 3.8), (0.12, 4.6), (0.0, 4.9)]
    for k, (mi, tx, ty) in enumerate(((white, -18, 10), (teal, 14, -16))):
        q = at(0, 0, 0.3) @ rot(tx, "X") @ rot(ty, "Y")
        p.lathe([(0.0, 0.0), (0.035, 0.0), (0.035, 4.6), (0.0, 4.7)], 5, white, q)
        p.lathe(vane, 8, mi, q @ Matrix.Diagonal((1.0, 0.15, 1.0, 1.0)) @ rot(30 * k, "Z"))
    # the third, lying on the table with its steel nib toward the pot
    q = lying(1.2, -0.6, 0.06, 160)
    p.lathe([(0.0, 0.0), (0.04, 0.2), (0.04, 0.4)], 5, nib, q)
    p.lathe([(0.04, 0.4), (0.04, 4.6), (0.0, 4.7)], 5, white, q)
    p.lathe(vane, 8, white, q @ rot(90, "Z") @ Matrix.Diagonal((1.0, 0.12, 1.0, 1.0)))
    for v in p.bm.verts:
        v.co.z = max(v.co.z, 0.0)
    return p.finish(col)


# ------------------------------------------------------------------------------------------------- cauldron


def cauldron(col):
    """A black iron cauldron, 8 in across, on three stubby feet, a bubbling green brew inside."""
    p = Part("artifact-cauldron", 118)
    iron = p.m("art-iron", "#3a3a3e", 0.55, 0.7)
    brew = glow(p, "green")
    p.lathe([(0.0, 0.3), (0.9, 0.32), (1.6, 0.7), (1.95, 1.4), (1.9, 2.1), (1.6, 2.55), (1.68, 2.62), (1.72, 2.72), (1.58, 2.76), (1.48, 2.6), (1.5, 2.35)], 16, iron, caps=False)
    p.lathe([(1.5, 2.35), (0.0, 2.35)], 16, brew, smooth=False)
    for k, (x, y, s) in enumerate(((0.4, 0.3, 0.3), (-0.6, -0.2, 0.22), (0.2, -0.7, 0.18), (-0.3, 0.7, 0.14))):
        p.blob((x, y, 2.35), (s, s, s * 0.7), brew, subdiv=1, jit=0.05)
    for k in range(3):
        a = 2 * math.pi * k / 3 + math.pi / 2
        x, y = math.cos(a) * 1.05, math.sin(a) * 1.05
        p.lathe([(0.0, 0.0), (0.26, 0.0), (0.3, 0.2), (0.24, 0.55), (0.0, 0.55)], 6, iron, at(x, y, 0))
    for s in (-1, 1):
        p.torus(0.32, 0.06, 12, 5, iron, at(s * 1.82, 0, 2.25) @ rot(90, "X") @ rot(s * 15, "Y"))
    return p.finish(col)


# ------------------------------------------------------------------------------------------------- moth cage


def moth_cage(col):
    """A brass cage, 6 in tall, with a glowing moth inside it."""
    p = Part("artifact-moth-cage", 119)
    brass = p.m("art-brass", "#d0a443", 0.4, 0.8)
    dark = p.m("art-brass-dark", "#8c6a2a", 0.5, 0.8)
    moth = glow(p, "pale")
    wing = glow(p, "blue")
    p.lathe([(0.0, 0.0), (0.88, 0.0), (0.92, 0.12), (0.82, 0.3), (0.0, 0.3)], 12, dark)
    p.lathe([(0.0, 2.35), (0.82, 2.35), (0.7, 2.7), (0.4, 2.9), (0.16, 2.98), (0.0, 3.0)], 12, brass)
    p.torus(0.2, 0.05, 10, 4, brass, at(0, 0, 3.15) @ rot(90, "X"))
    for k in range(10):
        a = 2 * math.pi * k / 10
        p.lathe([(0.04, 0.3), (0.04, 2.36)], 4, brass, at(math.cos(a) * 0.74, math.sin(a) * 0.74, 0) @ rot(45, "Z"), caps=False)
    p.torus(0.75, 0.035, 20, 4, brass, at(0, 0, 1.35))
    # the moth, hovering mid-cage, wings spread
    p.blob((0, 0, 1.55), (0.07, 0.24, 0.07), moth, subdiv=1, jit=0.0)
    for s in (-1, 1):
        p.hull([Vector(v) for v in ((s * 0.05, 0.12, 1.56), (s * 0.5, 0.32, 1.72), (s * 0.55, 0.0, 1.66), (s * 0.05, -0.05, 1.56), (s * 0.05, 0.12, 1.58), (s * 0.5, 0.32, 1.74), (s * 0.55, 0.0, 1.68))], wing)
        p.hull([Vector(v) for v in ((s * 0.05, -0.02, 1.55), (s * 0.4, -0.05, 1.62), (s * 0.3, -0.35, 1.6), (s * 0.05, -0.2, 1.55), (s * 0.05, -0.02, 1.57), (s * 0.4, -0.05, 1.64), (s * 0.3, -0.35, 1.62))], wing)
    return p.finish(col)


BUILD = {
    "potion-round": potion_round, "potion-tall": potion_tall, "potion-flask": potion_flask, "tomes": tomes, "scrolls": scrolls,
    "crystals": crystals, "orb": orb, "skull-candle": skull_candle, "orrery": orrery, "wands": wands, "staff": staff,
    "rune-stones": rune_stones, "hourglass": hourglass, "hoard": hoard, "mushrooms": mushrooms, "quills": quills,
    "cauldron": cauldron, "map": map_, "moth-cage": moth_cage,
}


def build():
    col = collection("artifacts")
    out = {}
    for name in ARTIFACTS:
        ob, n = BUILD[name](col)
        floor = min(v.co.z for v in ob.data.vertices)  # rest exactly on the table (wobble, tilted coins)
        for v in ob.data.vertices:
            v.co.z -= floor
        # faces flat on the table are never seen: drop them, so they take no room in the atlas
        bm = bmesh.new()
        bm.from_mesh(ob.data)
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.99 and all(v.co.z < 1e-4 for v in f.verts)], context="FACES_ONLY")
        bm.to_mesh(ob.data)
        bm.free()
        ob.data.calc_loop_triangles()
        n = len(ob.data.loop_triangles)
        lo = [min(v.co[i] for v in ob.data.vertices) for i in range(3)]
        hi = [max(v.co[i] for v in ob.data.vertices) for i in range(3)]
        out[name] = {"tris": n, "size": [round(hi[i] - lo[i], 2) for i in range(3)], "floor": round(lo[2], 3)}
    return out


if globals().get("RUN", True):
    result = {"artifacts": build()}
