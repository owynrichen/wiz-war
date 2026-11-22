# Board object models: stone block, rosebush, thornbush, tacks (docs/3d-style-guide.md, wizwar-model skill).
# Run inside Blender with the trim sheet available (source/trim-stone-wood.png, from trim_sheet.py).
# Deterministic. Blender axes: Z up, -Y the front (glTF +Z), origin at the centre of the square on the floor.
# Each object fills at most one square (1 x 1) and stays clear of the walls round it (inside 0.9 x 0.9).
# Sold as miniatures: chunky, faceted, slightly irregular, flat colours with painted-looking variation.
#
# Collections (one .glb each): stone-block, rosebush, thornbush, tacks. (The dust cloud stays an animated
# effect in the client: drifting puffs read better than any static model.)
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
S = 1024.0
ONLY = globals().get("ONLY")  # build just these collections (a list of names), or all


def trim_image():
    im = bpy.data.images.get("trim-stone-wood")
    if not im:
        im = bpy.data.images.load(f"{SHARE}/source/trim-stone-wood.png")
        im.name = "trim-stone-wood"
    im.pack()
    return im


def stone_material():
    m = bpy.data.materials.get("stone-trim") or bpy.data.materials.new("stone-trim")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tex = nt.nodes.get("trim") or nt.nodes.new("ShaderNodeTexImage")
    tex.name = "trim"
    tex.image = trim_image()
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.85
    return m


def srgb(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def flat(name, hexc, rough=0.8, metal=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    rgb = srgb(hexc)
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    m.diffuse_color = (*rgb, 1)
    return m


class Mesh:
    def __init__(self, name, mats, seed):
        self.name, self.mats = name, mats
        self.mi = {m.name: i for i, m in enumerate(mats)}
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.verify()
        self.rnd = random.Random(seed)

    def faces(self, fs, mat, smooth=False):
        for f in fs:
            f.material_index = self.mi[mat]
            f.smooth = smooth
            for l in f.loops:
                l[self.uv].uv = (0.5, 0.5)
        return fs

    def blob(self, c, size, mat, subdiv=1, jit=0.18, smooth=False, squash_bottom=True):
        """A lumpy low-poly ball (icosphere with its vertices pushed in and out), flattened where it meets the
        floor so it sits down rather than balancing on a point."""
        r = bmesh.ops.create_icosphere(self.bm, subdivisions=subdiv, radius=1.0)
        for v in r["verts"]:
            k = 1 + self.rnd.uniform(-jit, jit)
            p = Vector((v.co.x * size.x * k, v.co.y * size.y * k, v.co.z * size.z * k))
            v.co = c + p
            if squash_bottom and v.co.z < 0.005:
                v.co.z = 0.005
        return self.faces({f for v in r["verts"] for f in v.link_faces}, mat, smooth)

    def cone(self, base, tip, r, mat, segs=5, bend=Vector()):
        """A tapered spike from base to tip (a thorn, a tack point, a twig), optionally bent sideways."""
        base, tip = Vector(base), Vector(tip)
        axis = tip - base
        q = axis.to_track_quat("Z", "Y")
        mid = base + axis * 0.5 + bend
        ring0 = [self.bm.verts.new(base + q @ Vector((math.cos(a) * r, math.sin(a) * r, 0))) for a in (2 * math.pi * i / segs for i in range(segs))]
        ring1 = [self.bm.verts.new(mid + q @ Vector((math.cos(a) * r * 0.55, math.sin(a) * r * 0.55, 0))) for a in (2 * math.pi * i / segs for i in range(segs))]
        t = self.bm.verts.new(tip)
        fs = []
        for i in range(segs):
            j = (i + 1) % segs
            fs.append(self.bm.faces.new((ring0[i], ring0[j], ring1[j], ring1[i])))
            fs.append(self.bm.faces.new((ring1[i], ring1[j], t)))
        return self.faces(fs, mat)

    def finish(self):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        me = bpy.data.meshes.get(self.name) or bpy.data.meshes.new(self.name)
        me.materials.clear()  # slots before to_mesh: clearing afterwards resets every face to slot 0
        for m in self.mats:
            me.materials.append(m)
        self.bm.to_mesh(me)
        self.bm.free()
        ob = bpy.data.objects.get(self.name) or bpy.data.objects.new(self.name, me)
        ob.data = me
        col = bpy.data.collections.get(self.name) or bpy.data.collections.new(self.name)
        if col.name not in bpy.context.scene.collection.children:
            bpy.context.scene.collection.children.link(col)
        if ob.name not in col.objects:
            for c in ob.users_collection:
                c.objects.unlink(ob)
            col.objects.link(ob)
        me.calc_loop_triangles()
        return len(me.loop_triangles)


# ---------------------------------------------------------------------------------------------------- stone


def stone_block():
    """A conjured block of fitted stone that fills the square: four big stones on four, chipped and a touch
    uneven, on the same stone as the walls."""
    m = Mesh("stone-block", [stone_material()], 51)
    rnd = m.rnd
    H, W = 0.56, 0.86
    tops = []

    def tile(f, k):
        n = f.normal
        if abs(n.z) > 0.7:  # tops: worn edge strip
            ax, box = (lambda p: p.x, lambda p: p.y), (8, 516, 1008, 120)
        else:
            ax = (lambda p: p.x, lambda p: p.z) if abs(n.y) > abs(n.x) else (lambda p: p.y, lambda p: p.z)
            tc, tr = k % 4, (k // 4) % 4
            box = (tc * 256 + 4, tr * 128 + 4, 248, 120)
        a = [ax[0](l.vert.co) for l in f.loops]
        b = [ax[1](l.vert.co) for l in f.loops]
        for l in f.loops:
            p = l.vert.co
            ua = (ax[0](p) - min(a)) / max(max(a) - min(a), 1e-6)
            vb = (ax[1](p) - min(b)) / max(max(b) - min(b), 1e-6)
            l[m.uv].uv = ((box[0] + box[2] * ua) / S, (box[1] + box[3] * vb) / S)

    k = 0
    for layer, (z0, z1) in enumerate(((0.0, H * 0.5), (H * 0.5, H))):
        # two courses of 2 x 2 stones, the upper course turned so the joints don't line up
        split = 0.5 + rnd.uniform(-0.08, 0.08)
        for i in range(2):
            for j in range(2):
                gap = 0.006
                xa = -W / 2 + (W * split if i else 0) + gap
                xb = (-W / 2 + W * split if not i else W / 2) - gap
                ya, yb = (-W / 2 + gap, -gap) if j == 0 else (gap, W / 2 - gap)
                if layer == 1:
                    xa, xb, ya, yb = ya, yb, xa, xb
                jit = 0.006
                zt = z1 - (rnd.uniform(0, 0.02) if layer == 1 else 0.004)
                lo = [Vector((x, y, z0 + 0.004)) for x, y in ((xa, ya), (xb, ya), (xb, yb), (xa, yb))]
                hi = [Vector((x + rnd.uniform(-jit, jit), y + rnd.uniform(-jit, jit), zt + rnd.uniform(-jit, jit))) for x, y in ((xa, ya), (xb, ya), (xb, yb), (xa, yb))]
                vs = [m.bm.verts.new(p) for p in lo + hi]
                idx = [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
                fs = [m.bm.faces.new([vs[n] for n in ix]) for ix in idx]
                m.bm.normal_update()
                for n, f in enumerate(fs):
                    f.material_index = 0
                    tile(f, k + n)
                tops += [f for f in fs if f.normal.z > 0.7]
                k += 5
    # a dark core so the joints read as mortar lines, not see-through gaps
    core = [m.bm.verts.new((x, y, z)) for z in (0.01, H - 0.03) for x, y in ((-W / 2 + 0.03, -W / 2 + 0.03), (W / 2 - 0.03, -W / 2 + 0.03), (W / 2 - 0.03, W / 2 - 0.03), (-W / 2 + 0.03, W / 2 - 0.03))]
    for ix in ((4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)):
        f = m.bm.faces.new([core[n] for n in ix])
        f.material_index = 0
        for l in f.loops:
            l[m.uv].uv = (0.5, 672 / S)
    bmesh.ops.bevel(m.bm, geom=list({e for f in tops for e in f.edges}), offset=0.014, offset_type="OFFSET", segments=1, profile=0.5, affect="EDGES", clamp_overlap=True)
    return m.finish()


# ---------------------------------------------------------------------------------------------------- bushes


def rosebush():
    """A round, fragrant rosebush filling most of the square: leafy clumps in two greens, red roses dotted
    over it, and a few thorny canes at the base."""
    mats = [flat("leaf", "#3f7d3a", 0.85), flat("leaf-dark", "#2a5a2c", 0.9), flat("rose", "#c8283a", 0.6), flat("rose-dark", "#8e1426", 0.7), flat("cane", "#5a4a2a", 0.9)]
    m = Mesh("rosebush", mats, 61)
    rnd = m.rnd
    clumps = []
    # a dome of clumps: a ring low down, a ring higher, one on top
    for ring, (n, rad, z, size) in enumerate(((7, 0.28, 0.12, 0.15), (5, 0.17, 0.27, 0.15), (1, 0.0, 0.4, 0.14))):
        for i in range(n):
            a = 2 * math.pi * i / n + ring * 0.6 + rnd.uniform(-0.15, 0.15)
            c = Vector((math.cos(a) * rad, math.sin(a) * rad, z + rnd.uniform(-0.02, 0.02)))
            s = size * rnd.uniform(0.9, 1.15)
            m.blob(c, Vector((s, s, s * 0.85)), "leaf" if (i + ring) % 3 else "leaf-dark", jit=0.16, smooth=True)
            clumps.append((c, s))
    # roses: a cupped bloom of two rings of petals, on the outside of the dome
    for i, (c, s) in enumerate(clumps):
        if i % 3 == 2:
            continue
        out = Vector((c.x, c.y, c.z + 0.05)).normalized() if c.length > 0.01 else Vector((0, 0, 1))
        p = c + out * s * 0.95
        q = out.to_track_quat("Z", "Y")
        for ring, (r, h, mat) in enumerate(((0.07, 0.0, "rose-dark"), (0.046, 0.022, "rose"))):
            petals = 5
            for k in range(petals):
                a = 2 * math.pi * k / petals + ring * 0.6
                a2 = a + 2 * math.pi / petals * 0.9
                v0 = m.bm.verts.new(p + q @ Vector((0, 0, h)))
                v1 = m.bm.verts.new(p + q @ Vector((math.cos(a) * r, math.sin(a) * r, h + 0.02)))
                v2 = m.bm.verts.new(p + q @ Vector((math.cos(a2) * r, math.sin(a2) * r, h + 0.02)))
                m.faces([m.bm.faces.new((v0, v1, v2))], mat)
        m.blob(p + q @ Vector((0, 0, 0.026)), Vector((0.024, 0.024, 0.018)), "rose", subdiv=1, jit=0.1, smooth=True, squash_bottom=False)
    # canes at the base, poking out between the low clumps, with a thorn or two
    for i in range(5):
        a = 2 * math.pi * i / 5 + 0.3
        base = Vector((math.cos(a) * 0.2, math.sin(a) * 0.2, 0.0))
        tip = Vector((math.cos(a) * 0.36, math.sin(a) * 0.36, 0.14))
        m.cone(base, tip, 0.012, "cane", segs=4)
        t0 = base.lerp(tip, 0.6)
        m.cone(t0, t0 + Vector((-math.sin(a), math.cos(a), 0.4)).normalized() * 0.03, 0.005, "cane", segs=3)
    return m.finish()


def thornbush():
    """A tangle of dark, thorny branches arching out of the ground, so the square reads as 'don't step here':
    no flowers, just brambles and long thorns."""
    mats = [flat("bramble", "#3b3320", 0.9), flat("bramble-green", "#4a5a26", 0.85), flat("thorn", "#8f7f58", 0.6), flat("bramble-leaf", "#2f4a22", 0.9)]
    m = Mesh("thornbush", mats, 71)
    rnd = m.rnd

    def branch(base, d, length, r, depth):
        # a branch is a few bent segments; each joint may fork, and every segment carries thorns
        p = Vector(base)
        for seg in range(3):
            d = (d + Vector((rnd.uniform(-0.35, 0.35), rnd.uniform(-0.35, 0.35), rnd.uniform(-0.25, 0.15)))).normalized()
            q = p + d * length / 3
            q.z = max(q.z, 0.02)
            # keep it inside the square (clear of the walls)
            q.x, q.y = max(-0.42, min(0.42, q.x)), max(-0.42, min(0.42, q.y))
            m.cone(p, q, r * (1 - seg * 0.25), "bramble" if depth == 0 else "bramble-green", segs=4)
            at = p.lerp(q, 0.55)
            side = d.cross(Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))).normalized()
            m.cone(at, at + side * 0.04 + d * 0.012, 0.008, "thorn", segs=3)
            if depth < 1 and seg == 1:
                branch(q, (d + Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0.3))).normalized(), length * 0.6, r * 0.7, depth + 1)
            p = q

    for i in range(12):
        a = 2 * math.pi * i / 12 + rnd.uniform(-0.2, 0.2)
        base = Vector((math.cos(a) * 0.08, math.sin(a) * 0.08, 0.0))
        d = Vector((math.cos(a) * 0.9, math.sin(a) * 0.9, 0.8)).normalized()
        branch(base, d, rnd.uniform(0.4, 0.5), 0.03, 0)
    # dark, ragged leaf clumps tangled in the branches give the thicket its mass (it blocks sight)
    for i in range(7):
        a = 2 * math.pi * i / 7 + 0.4
        rad = 0.2 if i % 2 else 0.12
        c = Vector((math.cos(a) * rad, math.sin(a) * rad, rnd.uniform(0.12, 0.28)))
        sz = rnd.uniform(0.09, 0.13)
        m.blob(c, Vector((sz, sz, sz * 0.7)), "bramble-leaf", jit=0.35)
    # a knot of roots where the branches meet the ground
    m.blob(Vector((0, 0, 0.02)), Vector((0.1, 0.1, 0.05)), "bramble", jit=0.25)
    return m.finish()


# ---------------------------------------------------------------------------------------------------- tacks


def tacks():
    """A square strewn with tacks: flat round heads and sharp points, scattered at angles, most point-up."""
    # bright and only partly metallic (full metal renders black without reflections to show), so the scatter
    # reads on the dark floor, from above too
    mats = [flat("tack", "#dfe6ee", 0.35, metal=0.3), flat("tack-head", "#e0b54e", 0.4, metal=0.3)]
    m = Mesh("tacks", mats, 81)
    rnd = m.rnd
    placed = []
    while len(placed) < 16:
        p = Vector((rnd.uniform(-0.38, 0.38), rnd.uniform(-0.38, 0.38), 0))
        if any((p - q).length < 0.13 for q in placed):
            continue
        placed.append(p)
        up = rnd.random() < 0.75
        if up:
            # resting on its head, point up (the nasty way), tipped a little
            tilt = Matrix.Rotation(rnd.uniform(-0.35, 0.35), 4, "X") @ Matrix.Rotation(rnd.uniform(-0.35, 0.35), 4, "Y")
            axis = (tilt @ Vector((0, 0, 1)).to_4d()).to_3d().normalized()
            base = p + Vector((0, 0, 0.008))
        else:
            # lying on its side
            a = rnd.uniform(0, 2 * math.pi)
            axis = Vector((math.cos(a), math.sin(a), 0.08)).normalized()
            base = p + Vector((0, 0, 0.034))
        q = axis.to_track_quat("Z", "Y")
        # head: a flat 6-sided disc
        r, t = 0.036, 0.009
        ring_lo = [m.bm.verts.new(base + q @ Vector((math.cos(a) * r, math.sin(a) * r, -t))) for a in (i * math.pi / 3 for i in range(6))]
        ring_hi = [m.bm.verts.new(base + q @ Vector((math.cos(a) * r, math.sin(a) * r, 0))) for a in (i * math.pi / 3 for i in range(6))]
        fs = [m.bm.faces.new(ring_hi), m.bm.faces.new(ring_lo[::-1])]
        fs += [m.bm.faces.new((ring_lo[i], ring_lo[(i + 1) % 6], ring_hi[(i + 1) % 6], ring_hi[i])) for i in range(6)]
        m.faces(fs, "tack-head")
        m.cone(base, base + axis * 0.075, 0.009, "tack", segs=4)
    return m.finish()


BUILD = {"stone-block": stone_block, "rosebush": rosebush, "thornbush": thornbush, "tacks": tacks}
result = {}
for name, fn in BUILD.items():
    if ONLY and name not in ONLY:
        continue
    o = bpy.data.objects.get(name)
    if o:
        bpy.data.objects.remove(o, do_unlink=True)
    result[name] = fn()
