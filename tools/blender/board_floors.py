# Sector board floors (wiz-war-830.7.1; docs/art-pipeline.md, docs/release/art-replacement-brief.md): builds a
# sector's floor exactly from data/boards/sectors.json and renders it straight down, edge to edge, as the base for
# the painted board (repainted in ComfyUI). Floors only: walls, doors, columns and portals are models drawn on
# top, so the floor shows only their footings (darker worn strips where they stand).
# Run inside Blender from a timer job, with SECTOR = "<sector id>" (default blue-A). Deterministic.
#   1 unit = 1 square; the 5 x 5 grid spans x 0..5, y 0..5 with row 0 at the top (+y up in Blender, so row r is
#   at y = 4.5 - r). Output: <share>/review/boards/<sector>.png, 2048 x 2048.
import json
import math
import os
import random

import bmesh
import bpy
from mathutils import Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
SECTOR = globals().get("SECTOR", "blue-A")
OUT = f"{SHARE}/review/boards"
os.makedirs(OUT, exist_ok=True)
SECTORS = json.load(open(f"{SHARE}/scripts/sectors.json"))["sectors"]
GLOW = {"blue": "#6fb8ff", "red": "#ff5a4a", "yellow": "#ffd54f", "purple": "#c77dff", "green": "#5fe08a"}


def srgb(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def mix(a, b, t):
    """Blend two '#rrggbb' colours (t = 0 gives a, 1 gives b)."""
    ca = [int(a[i : i + 2], 16) for i in (1, 3, 5)]
    cb = [int(b[i : i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(ca, cb))


def material(name, hexc, rough=0.85, emit=0.0, noise=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*srgb(hexc), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Emission Color"].default_value = (*srgb(hexc), 1)
    b.inputs["Emission Strength"].default_value = emit
    if noise:  # mottled stone: two tones blended by noise
        n = nt.nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = noise[2]
        n.inputs["Detail"].default_value = 6
        r = nt.nodes.new("ShaderNodeValToRGB")
        r.color_ramp.elements[0].color = (*srgb(noise[0]), 1)
        r.color_ramp.elements[1].color = (*srgb(noise[1]), 1)
        nt.links.new(n.outputs["Fac"], r.inputs["Fac"])
        nt.links.new(r.outputs["Color"], b.inputs["Base Color"])
    return m


def cell(c, r):
    """Centre of the square in column c, row r."""
    return Vector((c + 0.5, 4.5 - r, 0))


class Floor:
    def __init__(self, seed):
        self.bm = bmesh.new()
        self.rnd = random.Random(seed)
        self.mats = []

    def mi(self, m):
        if m not in self.mats:
            self.mats.append(m)
        return self.mats.index(m)

    def slab(self, cx, cy, half, top, mat, bevel=0.04, tilt=0.008):
        """A flagstone: a square block with bevelled top edges, tilted a hair (worn, hand-laid)."""
        dz = [self.rnd.uniform(-tilt, tilt) for _ in range(4)]
        corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        lo = [self.bm.verts.new((cx + sx * half, cy + sy * half, top - 0.1)) for sx, sy in corners]
        mid = [self.bm.verts.new((cx + sx * half, cy + sy * half, top - bevel + d)) for (sx, sy), d in zip(corners, dz)]
        hi = [self.bm.verts.new((cx + sx * (half - bevel), cy + sy * (half - bevel), top + d)) for (sx, sy), d in zip(corners, dz)]
        fs = [self.bm.faces.new(hi)]
        for i in range(4):
            j = (i + 1) % 4
            fs.append(self.bm.faces.new((lo[i], lo[j], mid[j], mid[i])))
            fs.append(self.bm.faces.new((mid[i], mid[j], hi[j], hi[i])))
        for f in fs:
            f.material_index = self.mi(mat)

    def slab_rect(self, cx, cy, hx, hy, top, mat, bevel=0.035, tilt=0.008):
        """A rectangular flagstone (half sizes hx, hy)."""
        dz = [self.rnd.uniform(-tilt, tilt) for _ in range(4)]
        corners = [(-1, -1), (1, -1), (1, 1), (-1, 1)]
        lo = [self.bm.verts.new((cx + sx * hx, cy + sy * hy, top - 0.1)) for sx, sy in corners]
        mid = [self.bm.verts.new((cx + sx * hx, cy + sy * hy, top - bevel + d)) for (sx, sy), d in zip(corners, dz)]
        hi = [self.bm.verts.new((cx + sx * (hx - bevel), cy + sy * (hy - bevel), top + d)) for (sx, sy), d in zip(corners, dz)]
        fs = [self.bm.faces.new(hi)]
        for i in range(4):
            j = (i + 1) % 4
            fs.append(self.bm.faces.new((lo[i], lo[j], mid[j], mid[i])))
            fs.append(self.bm.faces.new((mid[i], mid[j], hi[j], hi[i])))
        for f in fs:
            f.material_index = self.mi(mat)

    def strip(self, a, b, w, z, mat):
        """A flat strip from a to b (a crack, a footing, a rune line), facing up."""
        a, b = Vector((a[0], a[1], 0)), Vector((b[0], b[1], 0))
        d = (b - a).normalized()
        n = Vector((-d.y, d.x, 0)) * w / 2
        f = self.bm.faces.new([self.bm.verts.new((p.x, p.y, z)) for p in (a - n, b - n, b + n, a + n)])
        f.normal_update()
        if f.normal.z < 0:
            f.normal_flip()
        f.material_index = self.mi(mat)

    def ring(self, c, r0, r1, z, mat, segs=48):
        c = Vector(c)
        a = [self.bm.verts.new(c + Vector((math.cos(t) * r0, math.sin(t) * r0, z))) for t in (2 * math.pi * i / segs for i in range(segs))]
        b = [self.bm.verts.new(c + Vector((math.cos(t) * r1, math.sin(t) * r1, z))) for t in (2 * math.pi * i / segs for i in range(segs))]
        for i in range(segs):
            f = self.bm.faces.new((a[i], a[(i + 1) % segs], b[(i + 1) % segs], b[i]))
            f.normal_update()
            if f.normal.z < 0:
                f.normal_flip()
            f.material_index = self.mi(mat)

    def crack(self, start, steps, mat, z, fissure=None, width=0.022, ang=None, wander=0.7):
        """A wandering crack cut into the stone: a dark fissure with a thin glowing core, thinning as it goes."""
        p = Vector((start[0], start[1], 0))
        ang = self.rnd.uniform(0, 2 * math.pi) if ang is None else ang
        for k in range(steps):
            ang += self.rnd.uniform(-wander, wander)
            q = p + Vector((math.cos(ang), math.sin(ang), 0)) * self.rnd.uniform(0.08, 0.16)
            q.x, q.y = min(max(q.x, 0.02), 4.98), min(max(q.y, 0.02), 4.98)
            w = width * (1 - k / (steps + 2)) + 0.006
            if fissure is not None:
                self.strip(p, q, w * 1.8, z, fissure)
            self.strip(p, q, w * 0.45, z + 0.0005, mat)
            p = q

    def coin(self, c, r, z, mat, segs=10):
        """A gold coin lying flat: a short disc."""
        c = Vector((c[0], c[1], 0))
        lo = [self.bm.verts.new(c + Vector((math.cos(t) * r, math.sin(t) * r, z))) for t in (2 * math.pi * i / segs for i in range(segs))]
        hi = [self.bm.verts.new(c + Vector((math.cos(t) * r, math.sin(t) * r, z + 0.006))) for t in (2 * math.pi * i / segs for i in range(segs))]
        fs = [self.bm.faces.new(hi), self.bm.faces.new(lo[::-1])]
        fs += [self.bm.faces.new((lo[i], lo[(i + 1) % segs], hi[(i + 1) % segs], hi[i])) for i in range(segs)]
        for f in fs:
            f.material_index = self.mi(mat)

    def gem(self, c, r, z, mat):
        """A cut gem: an octahedron, a little flattened."""
        r_ = bmesh.ops.create_cone(self.bm, cap_ends=True, segments=6, radius1=r, radius2=0, depth=r * 1.2)
        for v in r_["verts"]:
            v.co = Vector((c[0], c[1], z)) + Vector((v.co.x, v.co.y, v.co.z + r * 0.6))
        for f in {f for v in r_["verts"] for f in v.link_faces}:
            f.material_index = self.mi(mat)

    def finish(self, name):
        me = bpy.data.meshes.new(name)
        for m in self.mats:
            me.materials.append(m)
        self.bm.to_mesh(me)
        self.bm.free()
        ob = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(ob)
        return ob


def build(sector):
    s = next(x for x in SECTORS if x["id"] == sector)
    glow = GLOW[s["color"]]
    # stone washed toward the sector's colour, in three tones so the slabs vary
    stones = [material(f"floor-stone-{k}", mix(base, glow, w), 0.9, noise=(mix(dark, glow, w * 0.8), mix(light, glow, w), 3.0 + k))
              for k, (base, dark, light, w) in enumerate((("#4b5258", "#2e343a", "#5d666c", 0.09), ("#484f55", "#2c3237", "#5a6268", 0.12), ("#4e555a", "#30363b", "#60686c", 0.07)))]
    grout = material("floor-grout", mix("#121416", glow, 0.08), 1.0)
    fissure = material("floor-fissure", mix("#0c0d0f", glow, 0.12), 1.0)
    crack = material("floor-crack", glow, 0.5, emit=2.0)
    sill = material("floor-sill", "#8a5a2e", 0.7)
    worn = material("floor-worn", "#6b6a66", 0.95)
    bronze = material("floor-bronze", "#b08440", 0.4)
    gold = material("floor-gold", "#e8bb52", 0.3)
    gems = [material(f"floor-gem-{k}", hexc, 0.2, emit=0.3) for k, hexc in enumerate(("#d8283c", "#2f7de0", "#2fbf71", "#9b5de5"))]
    rune = material("floor-rune", glow, 0.4, emit=2.2)
    footing = material("floor-footing", mix("#1b1e22", glow, 0.05), 1.0)  # cool dark stone groove (doors alone get wood)
    pad = material("floor-pad", "#3c6b55", 0.6, emit=0.4)
    f = Floor(sum(ord(ch) * (i + 1) for i, ch in enumerate(sector)))  # stable across runs (hash() is not)
    # grout under everything, then one flagstone per square (with a seam halfway on some, for variety)
    f.slab(2.5, 2.5, 2.5, -0.02, grout, bevel=0.0, tilt=0.0)
    for r in range(5):
        for c in range(5):
            p = cell(c, r)
            if (c, r) == tuple(s["home"]) or [c, r] in s["treasureStarts"]:
                f.slab(p.x, p.y, 0.47, 0.0, stones[0])  # marked squares stay one whole stone
                continue
            split = f.rnd.choice((1, 1, 2, 2, 4))
            if split == 1:
                f.slab(p.x, p.y, 0.47, 0.0, f.rnd.choice(stones))
            elif split == 2:  # two long slabs, side by side or one above the other
                across = f.rnd.random() < 0.5
                for k in (-1, 1):
                    if across:
                        f.slab_rect(p.x + k * 0.235, p.y, 0.225, 0.47, 0.0, f.rnd.choice(stones))
                    else:
                        f.slab_rect(p.x, p.y + k * 0.235, 0.47, 0.225, 0.0, f.rnd.choice(stones))
            else:
                for kx in (-1, 1):
                    for ky in (-1, 1):
                        f.slab(p.x + kx * 0.235, p.y + ky * 0.235, 0.225, 0.0, f.rnd.choice(stones), bevel=0.03)
    # footings: where a wall or door stands on a border, a dark worn strip (the model covers the rest)
    z = 0.006
    def threshold(a, b):
        """A door's threshold: a wooden sill with bronze studs, on a worn strip of stone."""
        a, b = Vector((a[0], a[1], 0)), Vector((b[0], b[1], 0))
        f.strip(a, b, 0.22, z, worn)
        d = (b - a).normalized()
        f.strip(a + d * 0.05, b - d * 0.05, 0.12, z + 0.004, sill)
        for t in (0.15, 0.5, 0.85):
            c = a.lerp(b, t)
            f.ring(c, 0.0, 0.014, z + 0.006, bronze, segs=10)

    for r, row in enumerate(s["hWalls"]):
        for c, e in enumerate(row):
            y = 5 - r
            if e == "wall":
                f.strip((c, y), (c + 1, y), 0.14, z, footing)
            elif e == "door":
                threshold((c, y), (c + 1, y))
    for r, row in enumerate(s["vWalls"]):
        for c, e in enumerate(row):
            y = 4.5 - r
            if e == "wall":
                f.strip((c, y + 0.5), (c, y - 0.5), 0.14, z, footing)
            elif e == "door":
                threshold((c, y + 0.5), (c, y - 0.5))
    # cracks glowing in the sector colour: thicker round the home base, a few across the rest
    home = cell(*s["home"])
    for k in range(8):  # cracks radiating from the home base
        a = 2 * math.pi * k / 8 + f.rnd.uniform(-0.2, 0.2)
        f.crack(home + Vector((math.cos(a) * 0.45, math.sin(a) * 0.45, 0)), 8, crack, z + 0.001, fissure, ang=a, wander=0.5)
    for k in range(3):  # a few long fractures running across the floor
        a = f.rnd.uniform(0, 2 * math.pi)
        f.crack(home + Vector((math.cos(a) * 0.5, math.sin(a) * 0.5, 0)), 20, crack, z + 0.001, fissure, width=0.03, ang=a, wander=0.35)
    for k in range(6):  # short stray cracks
        f.crack((f.rnd.uniform(0.2, 4.8), f.rnd.uniform(0.2, 4.8), 0), 4, crack, z + 0.001, fissure, width=0.016)
    # the home base: a rune circle with a triangle and a hexagram of lines
    zr = z + 0.002
    for r0, r1 in ((0.4, 0.42), (0.33, 0.34), (0.2, 0.21), (0.07, 0.09)):
        f.ring(home, r0, r1, zr, rune)
    for k in range(24):  # rune ticks between the outer rings
        a = 2 * math.pi * k / 24
        d = Vector((math.cos(a), math.sin(a), 0))
        f.strip(home + d * 0.345, home + d * (0.395 if k % 3 else 0.4), 0.012 if k % 3 else 0.02, zr, rune)
    for rot in (math.pi / 2, -math.pi / 2):  # a hexagram: two triangles
        tri = [home + Vector((math.cos(a) * 0.33, math.sin(a) * 0.33, 0)) for a in (rot + 2 * math.pi * i / 3 for i in range(3))]
        for i in range(3):
            f.strip(tri[i], tri[(i + 1) % 3], 0.012, zr, rune)
    for k in range(6):  # small circles on the hexagram's points
        a = math.pi / 2 + k * math.pi / 3
        f.ring(home + Vector((math.cos(a) * 0.33, math.sin(a) * 0.33, 0)), 0.02, 0.03, zr, rune)
    # treasure starts: a carved square pad with a ring in it
    for t in s["treasureStarts"]:
        p = cell(*t)
        f.slab(p.x, p.y, 0.17, 0.012, pad, bevel=0.02, tilt=0.0)
        f.ring(p + Vector((0, 0, 0)), 0.06, 0.075, 0.02, rune)
        # treasure strewn round the pad: coins (some in little piles) and a few gems
        for k in range(18):
            a = f.rnd.uniform(0, 2 * math.pi)
            d = f.rnd.uniform(0.2, 0.4)
            q = p + Vector((math.cos(a) * d, math.sin(a) * d, 0))
            for h in range(f.rnd.choice((1, 1, 1, 2, 3))):
                f.coin(q + Vector((f.rnd.uniform(-0.01, 0.01), f.rnd.uniform(-0.01, 0.01), 0)), 0.03, z + 0.004 + 0.008 * h, gold)
        for k in range(4):
            a = f.rnd.uniform(0, 2 * math.pi)
            d = f.rnd.uniform(0.22, 0.38)
            f.gem(p + Vector((math.cos(a) * d, math.sin(a) * d, 0)), 0.028, z + 0.02, f.rnd.choice(gems))
    return f.finish(f"floor-{sector}")


def render(sector):
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = sc.render.resolution_y = 2048
    sc.view_settings.view_transform = "AgX"
    sc.world = bpy.data.worlds.new("world")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.3
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 5.0  # the grid fills the frame edge to edge
    cam.location = (2.5, 2.5, 10)
    sc.collection.objects.link(cam)
    sc.camera = cam
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 2.2
    sun.rotation_euler = (math.radians(35), 0, math.radians(-40))  # raking light from the top left
    sc.collection.objects.link(sun)
    # the sector's light pooling round the home base, and a faint wash over the whole floor
    s = next(x for x in SECTORS if x["id"] == sector)
    home = cell(*s["home"])
    pool = bpy.data.objects.new("pool", bpy.data.lights.new("pool", "POINT"))
    pool.data.color = srgb(GLOW[s["color"]])
    pool.data.energy = 300
    pool.data.shadow_soft_size = 1.0
    pool.location = (home.x, home.y, 1.4)
    sc.collection.objects.link(pool)
    wash = bpy.data.objects.new("wash", bpy.data.lights.new("wash", "AREA"))
    wash.data.color = srgb(GLOW[s["color"]])
    wash.data.energy = 40
    wash.data.size = 6
    wash.location = (2.5, 2.5, 4)
    sc.collection.objects.link(wash)
    sc.render.filepath = f"{OUT}/{sector}.png"
    bpy.ops.render.render(write_still=True)
    return sc.render.filepath


build(SECTOR)
result = {"render": render(SECTOR)}
