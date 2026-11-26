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

    def crack(self, start, steps, mat, z):
        """A wandering crack: a chain of short strips, thinning as it goes."""
        p = Vector(start)
        ang = self.rnd.uniform(0, 2 * math.pi)
        for k in range(steps):
            ang += self.rnd.uniform(-0.7, 0.7)
            q = p + Vector((math.cos(ang), math.sin(ang), 0)) * self.rnd.uniform(0.08, 0.16)
            q.x, q.y = min(max(q.x, 0.02), 4.98), min(max(q.y, 0.02), 4.98)
            self.strip(p, q, 0.022 * (1 - k / (steps + 2)) + 0.006, z, mat)
            p = q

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
    stone = material("floor-stone", "#4b5258", 0.9, noise=("#3a4046", "#646c70", 4.0))
    grout = material("floor-grout", "#16181b", 1.0)
    crack = material("floor-crack", glow, 0.5, emit=4.0)
    rune = material("floor-rune", glow, 0.4, emit=6.0)
    footing = material("floor-footing", "#22262a", 1.0)
    pad = material("floor-pad", "#3c6b55", 0.6, emit=0.6)
    f = Floor(sum(ord(ch) * (i + 1) for i, ch in enumerate(sector)))  # stable across runs (hash() is not)
    # grout under everything, then one flagstone per square (with a seam halfway on some, for variety)
    f.slab(2.5, 2.5, 2.5, -0.02, grout, bevel=0.0, tilt=0.0)
    for r in range(5):
        for c in range(5):
            p = cell(c, r)
            f.slab(p.x, p.y, 0.47, 0.0, stone)
    # footings: where a wall or door stands on a border, a dark worn strip (the model covers the rest)
    z = 0.006
    for r, row in enumerate(s["hWalls"]):
        for c, e in enumerate(row):
            if e != "open":
                y = 5 - r
                f.strip((c, y), (c + 1, y), 0.14 if e == "wall" else 0.1, z, footing)
    for r, row in enumerate(s["vWalls"]):
        for c, e in enumerate(row):
            if e != "open":
                y = 4.5 - r
                f.strip((c, y + 0.5), (c, y - 0.5), 0.14 if e == "wall" else 0.1, z, footing)
    # cracks glowing in the sector colour: thicker round the home base, a few across the rest
    home = cell(*s["home"])
    for k in range(10):
        a = 2 * math.pi * k / 10
        f.crack(home + Vector((math.cos(a) * 0.45, math.sin(a) * 0.45, 0)), 9, crack, z + 0.001)
    for k in range(14):
        f.crack((f.rnd.uniform(0.2, 4.8), f.rnd.uniform(0.2, 4.8), 0), 6, crack, z + 0.001)
    # the home base: a rune circle with a triangle and a hexagram of lines
    for r0, r1 in ((0.38, 0.41), (0.3, 0.315), (0.08, 0.1)):
        f.ring(home, r0, r1, z + 0.002, rune)
    tri = [home + Vector((math.cos(a) * 0.3, math.sin(a) * 0.3, 0)) for a in (math.pi / 2 + 2 * math.pi * i / 3 for i in range(3))]
    for i in range(3):
        f.strip(tri[i], tri[(i + 1) % 3], 0.012, z + 0.002, rune)
    # treasure starts: a carved square pad with a ring in it
    for t in s["treasureStarts"]:
        p = cell(*t)
        f.slab(p.x, p.y, 0.17, 0.012, pad, bevel=0.02, tilt=0.0)
        f.ring(p + Vector((0, 0, 0)), 0.06, 0.075, 0.02, rune)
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
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(35), 0, math.radians(-40))  # raking light from the top left
    sc.collection.objects.link(sun)
    sc.render.filepath = f"{OUT}/{sector}.png"
    bpy.ops.render.render(write_still=True)
    return sc.render.filepath


build(SECTOR)
result = {"render": render(SECTOR)}
