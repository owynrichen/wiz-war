# Created wall model: a conjured wall of translucent, glowing crystal (docs/3d-style-guide.md, wizwar-model).
# Deterministic. Blender axes: length along X, -Y is the front (glTF +Z), Z up, origin at the wall's centre
# on the floor. A row of tall pointed crystal prisms, about as long and high as a printed wall, so it reads
# as magic rather than masonry. No textures: the client colours it.
#
# Nodes the client drives (packages/client/src/Gltf.tsx), by damage (cracks taken):
#   crack-1  dark fracture lines across both faces
#   crack-2  more fractures, the snapped stump of one crystal, and shards of it on the floor
#   crack-3  more again, a second stump and its shards
#   whole-2, whole-3  the crystal tops that snap off at 2 and 3 cracks; shown only below that
#
# Materials (all tinted by the client with the casting wizard's colour):
#   wall-energy  translucent crystal, glowing from within; dims and flickers as the wall is damaged
#   rune-glow    runes on both faces and the glow along the base, drawn as light
#   fissure      the dark inside of a fracture
import math
import random

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

NAME = "created-wall"
L, T = 1.12, 0.14
N = 7  # crystals along the wall
BREAK = {2: 2, 3: 5}  # crack stage -> which crystal snaps


def flat_material(name, rgb, rough, emit=0.0, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Emission Color"].default_value = (*rgb, 1)
    b.inputs["Emission Strength"].default_value = emit
    b.inputs["Alpha"].default_value = alpha
    if alpha < 1:
        m.surface_render_method = "BLENDED"
    m.use_backface_culling = False
    m.diffuse_color = (*rgb, alpha)
    return m


class Mesh:
    def __init__(self, seed):
        self.bm = bmesh.new()
        self.rnd = random.Random(seed)

    def ring(self, c, rx, ry, z, spin):
        return [self.bm.verts.new((c.x + math.cos(a + spin) * rx, c.y + math.sin(a + spin) * ry, z)) for a in (i * math.pi / 3 for i in range(6))]

    def prism(self, lo, hi, cap=None, jag=None, mat=0):
        """Sides between two hexagonal rings; cap: an apex point (pointed top); jag: a broken, jagged top."""
        fs = [self.bm.faces.new((lo[i], lo[(i + 1) % 6], hi[(i + 1) % 6], hi[i])) for i in range(6)]
        if cap is not None:
            apex = self.bm.verts.new(cap)
            fs += [self.bm.faces.new((hi[i], hi[(i + 1) % 6], apex)) for i in range(6)]
        if jag is not None:
            # a snapped top: a low off-centre point, so the break looks sheared
            mid = self.bm.verts.new(jag)
            fs += [self.bm.faces.new((hi[i], hi[(i + 1) % 6], mid)) for i in range(6)]
        for f in fs:
            f.material_index = mat
            f.smooth = False
        return fs

    def shard(self, c, size, spin):
        """A small fallen crystal: a hexagonal bipyramid lying on the floor."""
        ring = [self.bm.verts.new(c + Vector((math.cos(a + spin) * size * 0.35, math.sin(a + spin) * size * 0.35, 0.0))) for a in (i * math.pi / 3 for i in range(6))]
        d = Vector((math.cos(spin), math.sin(spin), 0.15)) * size
        for tip in (c + d, c - d * 0.6):
            t = self.bm.verts.new(tip)
            for i in range(6):
                f = self.bm.faces.new((ring[i], ring[(i + 1) % 6], t))
                f.material_index = 0
                f.smooth = False

    def quad(self, pts, mat, side=None):
        f = self.bm.faces.new([self.bm.verts.new(p) for p in pts])
        f.material_index = mat
        f.normal_update()
        if side is not None and f.normal.y * side < 0:
            f.normal_flip()
        return f

    def finish(self, name, parent=None):
        bmesh.ops.recalc_face_normals(self.bm, faces=[f for f in self.bm.faces if f.material_index == 0])
        me = bpy.data.meshes.get(name) or bpy.data.meshes.new(name)
        me.materials.clear()  # slots before to_mesh: clearing afterwards resets every face to slot 0
        for m in mats:
            me.materials.append(m)
        self.bm.to_mesh(me)
        self.bm.free()
        ob = bpy.data.objects.get(name) or bpy.data.objects.new(name, me)
        ob.data = me
        link(ob)
        ob.parent = parent
        me.calc_loop_triangles()
        return ob, len(me.loop_triangles)


def link(ob):
    col = bpy.data.collections.get(NAME) or bpy.data.collections.new(NAME)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    if ob.name not in col.objects:
        for c in ob.users_collection:
            c.objects.unlink(ob)
        col.objects.link(ob)


def crystals():
    """Each crystal: centre, radii, height, spin and lean, the same for every run."""
    rnd = random.Random(41)
    out = []
    for i in range(N):
        x = -L / 2 + 0.08 + i * (L - 0.16) / (N - 1) + rnd.uniform(-0.02, 0.02)
        h = 0.36 + 0.12 * math.sin(i * 1.7 + 0.4) + rnd.uniform(-0.03, 0.03)
        out.append(dict(c=Vector((x, rnd.uniform(-0.008, 0.008), 0)), rx=rnd.uniform(0.085, 0.1), ry=T / 2 * rnd.uniform(0.9, 1.05), h=h, spin=rnd.uniform(0, 0.5), lean=Vector((rnd.uniform(-0.03, 0.03), rnd.uniform(-0.012, 0.012), 0))))
    return out


SNAP = 0.62  # crystals that break snap at this fraction of their height


def body(cs):
    m = Mesh(42)
    for i, k in enumerate(cs):
        lo = m.ring(k["c"], k["rx"], k["ry"], 0.0, k["spin"])
        top_c = k["c"] + k["lean"]
        if i in BREAK.values():
            # only the lower part here; the top (whole-n) and its broken stump (crack-n) are separate nodes
            hi = m.ring(k["c"] + k["lean"] * SNAP, k["rx"] * 0.9, k["ry"] * 0.9, k["h"] * SNAP, k["spin"])
            m.prism(lo, hi)
            k["snap_ring"] = [v.co.copy() for v in hi]
            continue
        hi = m.ring(top_c, k["rx"] * 0.82, k["ry"] * 0.82, k["h"] * 0.8, k["spin"])
        m.prism(lo, hi, cap=top_c + Vector((0, 0, k["h"])))
    # glow along the base, both sides
    for side in (-1, 1):
        y0, y1 = side * (T / 2 + 0.005), side * (T / 2 + 0.04)
        m.quad([Vector((-L / 2, y0, 0.003)), Vector((L / 2, y0, 0.003)), Vector((L / 2, y1, 0.003)), Vector((-L / 2, y1, 0.003))], 1)
    ob, tris = m.finish(NAME)
    return ob, tris


def tops(cs, parent):
    """whole-n: the crystal that snaps at n cracks, from the snap line to its point."""
    out = {}
    for n, i in BREAK.items():
        k = cs[i]
        m = Mesh(50 + n)
        lo = [m.bm.verts.new(p) for p in k["snap_ring"]]
        top_c = k["c"] + k["lean"]
        hi = m.ring(top_c, k["rx"] * 0.82, k["ry"] * 0.82, k["h"] * 0.8, k["spin"])
        m.prism(lo, hi, cap=top_c + Vector((0, 0, k["h"])))
        out[n] = m.finish(f"whole-{n}", parent)[1]
    return out


def runes(m, ks):
    """Runes floating inside the crystal, on its centre plane: seen through either face, never doubled."""
    shapes = [
        [((0, -1), (0, 1)), ((0, 0.3), (0.7, 0.9)), ((0, -0.2), (0.7, 0.4))],
        [((-0.6, -1), (0, 1)), ((0, 1), (0.6, -1)), ((-0.35, -0.2), (0.35, -0.2))],
        [((0, -1), (0, 1)), ((-0.6, 0.6), (0.6, -0.6)), ((-0.6, -0.6), (0.6, 0.6))],
    ]
    s = 0.035
    for j, (x, z) in enumerate(ks):
        for (x0, z0), (x1, z1) in shapes[j % 3]:
            a, b = Vector((x + x0 * s, 0, z + z0 * s)), Vector((x + x1 * s, 0, z + z1 * s))
            d = (b - a).normalized()
            w = Vector((-d.z, 0, d.x)) * 0.007
            m.quad([a - w, b - w, b + w, a + w], 1)


def fracture(m, bvh, side, x, z_top, z_bot, wdt, rnd):
    """A dark zigzag fracture down a face, kept on the crystal surface."""
    pts = []
    z = z_top
    while z > z_bot:
        pts.append((x, z))
        x += rnd.uniform(-0.035, 0.035)
        z -= rnd.uniform(0.04, 0.07)
    pts.append((x, z_bot))
    for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
        q = [Vector((x0 - wdt, 0, z0)), Vector((x1 - wdt, 0, z1)), Vector((x1 + wdt, 0, z1)), Vector((x0 + wdt, 0, z0))]
        ys = []
        for p in q:
            hit = bvh.ray_cast(Vector((p.x, side * 1.0, p.z)), Vector((0, -side, 0)))[0]
            ys.append(hit.y if hit else None)
        if None in ys:
            continue
        for p, y in zip(q, ys):
            p.y = y + side * 0.003
        m.quad(q, 2, side=side)
        # short branches off the main line
        if rnd.random() < 0.4:
            bx, bz = x1 + rnd.choice((-1, 1)) * 0.04, z1 - 0.03
            hit = bvh.ray_cast(Vector((bx, side * 1.0, bz)), Vector((0, -side, 0)))[0]
            if hit is not None:
                a, b = Vector((x1, ys[1], z1)), Vector((bx, hit.y + side * 0.003, bz))
                d = (b - a).normalized()
                n = Vector((-d.z, 0, d.x)) * wdt * 0.7
                m.quad([a - n, b - n, b + n, a + n], 2, side=side)


def cracks(cs, wall):
    out = {}
    bpy.context.view_layer.update()
    bvh = BVHTree.FromObject(wall, bpy.context.evaluated_depsgraph_get())
    lines = {1: [(0.05, 0.4)], 2: [(-0.3, 0.36), (0.36, 0.3)], 3: [(-0.12, 0.42), (0.22, 0.38), (-0.44, 0.3)]}
    for n in (1, 2, 3):
        m = Mesh(60 + n)
        wdt = 0.008 + 0.003 * n  # wider fractures as the damage grows
        for side in (-1, 1):
            for x, zt in lines[n]:
                fracture(m, bvh, side, x, zt, 0.02, wdt, random.Random(100 * n + int(x * 100)))  # same line on both faces
        if n in BREAK:
            k = cs[BREAK[n]]
            # the jagged stump where the crystal snapped, and the broken top in pieces at its foot
            lo = [m.bm.verts.new(p) for p in k["snap_ring"]]
            mid = k["c"] + k["lean"] * SNAP + Vector((k["rx"] * 0.4, 0, k["h"] * SNAP + 0.05))
            # duplicate ring so the stump is its own closed piece over the body's open top
            hi = [m.bm.verts.new(p + Vector((0, 0, m.rnd.uniform(0.0, 0.03)))) for p in k["snap_ring"]]
            m.prism(lo, hi, jag=mid)
            for j in range(4):
                side = -1 if j % 2 == 0 else 1
                c = Vector((k["c"].x + m.rnd.uniform(-0.12, 0.12), side * (T / 2 + m.rnd.uniform(0.05, 0.13)), 0.012))
                m.shard(c, m.rnd.uniform(0.04, 0.065), m.rnd.uniform(0, math.pi))
        out[n] = m.finish(f"crack-{n}", wall)[1]
    return out


mats = [
    flat_material("wall-energy", (0.75, 0.85, 1.0), 0.2, emit=0.6, alpha=0.55),
    flat_material("rune-glow", (1, 1, 1), 1.0, emit=1.5),
    flat_material("fissure", (0.02, 0.02, 0.03), 1.0),
]
for nm in (NAME, "runes", "crack-1", "crack-2", "crack-3", "whole-2", "whole-3"):
    o = bpy.data.objects.get(nm)
    if o:
        bpy.data.objects.remove(o, do_unlink=True)
for nm in ("stone-trim",):
    mt = bpy.data.materials.get(nm)
    if mt and mt.users == 0:
        bpy.data.materials.remove(mt)
cs = crystals()
wall, t_body = body(cs)
counts = {"wall": t_body}
counts.update({f"whole-{n}": t for n, t in tops(cs, wall).items()})
# runes inside the crystals, below where any of them snap
rm = Mesh(70)
runes(rm, [(-0.33, 0.17), (0.0, 0.2), (0.3, 0.15)])
counts["runes"] = rm.finish("runes", wall)[1]
counts.update({f"crack-{n}": t for n, t in cracks(cs, wall).items()})
result = {"tris": counts, "total": sum(counts.values())}
