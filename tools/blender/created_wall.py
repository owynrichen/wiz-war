# Created wall model: a conjured wall of translucent, glowing crystal (docs/3d-style-guide.md, wizwar-model).
# Deterministic. Blender axes: length along X, -Y is the front (glTF +Z), Z up, origin at the wall's centre
# on the floor. A row of tall pointed crystal prisms, about as long and high as a printed wall, so it reads
# as magic rather than masonry. No textures: the client colours it.
#
# Damage is structural, not painted on: crystals shear (the top tilts and slides off a slanted break) or snap
# (a jagged stump, the top in shards on the floor), and every break shows the glowing core. Nodes the client
# drives (packages/client/src/Gltf.tsx), by cracks taken:
#   whole-n  the intact crystals that break at n cracks; shown only below n
#   crack-n  those crystals broken, and their shards; shown from n on
#     1: one crystal shears
#     2: one snaps, another shears
#     3: another snaps, and one shears hard (the client also dims the wall and makes it flicker)
#
# Materials (all tinted by the client with the casting wizard's colour):
#   wall-energy  translucent crystal, glowing from within; dims and flickers as the wall is damaged
#   rune-glow    runes, the glow along the base and the exposed core at every break, drawn as light
import math
import random

import bmesh
import bpy
from mathutils import Vector

NAME = "created-wall"
L, T = 1.12, 0.14
N = 7  # crystals along the wall
# crack stage -> crystals that break then: (index, "shear" or "snap", break height as a fraction, tilt in degrees)
DAMAGE = {1: [(4, "shear", 0.5, 9)], 2: [(2, "snap", 0.6, 0), (0, "shear", 0.45, 12)], 3: [(5, "snap", 0.55, 0), (6, "shear", 0.4, 20)]}
BREAKS = {i: n for n, ds in DAMAGE.items() for i, *_ in ds}  # crystal -> the stage it breaks at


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


def ring_at(m, k, z_of):
    """A hexagonal ring round crystal k, each vertex at the height z_of(x) (a flat or slanted cut). The
    crystal tapers to 0.82 of its width at 0.8 of its height and leans with height."""
    vs = []
    for i in range(6):
        a = i * math.pi / 3 + k["spin"]
        z = z_of(k["c"].x + math.cos(a) * k["rx"])
        t = min(z / (0.8 * k["h"]), 1)
        c = k["c"] + k["lean"] * t
        sc = 1 - 0.18 * t
        vs.append(m.bm.verts.new((c.x + math.cos(a) * k["rx"] * sc, c.y + math.sin(a) * k["ry"] * sc, z)))
    return vs


def cap(m, ring, mat, apex=None):
    """Close a ring: a flat fan (a cut face), or up to an apex point."""
    centre = m.bm.verts.new(apex if apex is not None else sum((v.co for v in ring), Vector()) / len(ring))
    for i in range(6):
        f = m.bm.faces.new((ring[i], ring[(i + 1) % 6], centre))
        f.material_index = mat
        f.smooth = False
    return centre


def crystal(m, k):
    """An intact crystal: base ring, shoulder ring at 0.8 of its height, point at the top."""
    lo = ring_at(m, k, lambda x: 0.0)
    hi = ring_at(m, k, lambda x: 0.8 * k["h"])
    m.prism(lo, hi)
    cap(m, hi, 0, apex=k["c"] + k["lean"] * 1.25 + Vector((0, 0, k["h"])))


def shear(m, k, frac, tilt):
    """Broken through on a slanted line: the top tilts away about the high end of the break and slides
    down it, opening a wedge; both broken faces show the glowing core."""
    z0, slope = frac * k["h"], 0.35 * (1 if k["c"].x < 0 else -1)
    cut = lambda x: z0 + slope * (x - k["c"].x)  # noqa: E731
    lo = ring_at(m, k, lambda x: 0.0)
    a = ring_at(m, k, cut)
    m.prism(lo, a)
    cap(m, a, 1)
    # the top piece, built in place, then turned about the break's high edge
    b = ring_at(m, k, cut)
    hi = ring_at(m, k, lambda x: 0.8 * k["h"])
    m.prism(b, hi)
    apex = cap(m, hi, 0, apex=k["c"] + k["lean"] * 1.25 + Vector((0, 0, k["h"])))
    core = cap(m, b, 1)
    piece = set(b) | set(hi) | {apex, core}
    hinge = max((v.co for v in b), key=lambda p: p.z)
    ang = math.radians(tilt) * (1 if slope < 0 else -1)
    c, s_ = math.cos(ang), math.sin(ang)
    slide = Vector((-slope, 0, -0.012)).normalized() * 0.018
    for v in piece:
        d = v.co - hinge
        v.co = hinge + Vector((d.x * c - d.z * s_, d.y, d.x * s_ + d.z * c)) + slide


def snap(m, k, frac):
    """Snapped off: a stump with a jagged, glowing break, and the top in shards at its foot."""
    lo = ring_at(m, k, lambda x: 0.0)
    rnd = random.Random(int(k["c"].x * 1000))
    top = ring_at(m, k, lambda x: frac * k["h"] + rnd.uniform(-0.03, 0.03))
    m.prism(lo, top)
    cap(m, top, 1, apex=k["c"] + k["lean"] * frac + Vector((k["rx"] * 0.4, 0, frac * k["h"] + 0.04)))
    for j in range(4):
        side = -1 if j % 2 == 0 else 1
        c = Vector((k["c"].x + rnd.uniform(-0.14, 0.14), side * (T / 2 + rnd.uniform(0.04, 0.14)), 0.012))
        m.shard(c, rnd.uniform(0.04, 0.07), rnd.uniform(0, math.pi))


def body(cs):
    m = Mesh(42)
    for i, k in enumerate(cs):
        if i not in BREAKS:
            crystal(m, k)
    # glow along the base, both sides
    for side in (-1, 1):
        y0, y1 = side * (T / 2 + 0.005), side * (T / 2 + 0.05)
        m.quad([Vector((-L / 2, y0, 0.003)), Vector((L / 2, y0, 0.003)), Vector((L / 2, y1, 0.003)), Vector((-L / 2, y1, 0.003))], 1)
    return m.finish(NAME)


def stages(cs, parent):
    out = {}
    for n, ds in DAMAGE.items():
        whole, broken = Mesh(50 + n), Mesh(60 + n)
        for i, kind, frac, tilt in ds:
            crystal(whole, cs[i])
            if kind == "shear":
                shear(broken, cs[i], frac, tilt)
                for j in range(2):  # a few chips knocked off
                    c = Vector((cs[i]["c"].x + broken.rnd.uniform(-0.08, 0.08), (-1) ** j * (T / 2 + broken.rnd.uniform(0.03, 0.08)), 0.01))
                    broken.shard(c, broken.rnd.uniform(0.025, 0.04), broken.rnd.uniform(0, math.pi))
            else:
                snap(broken, cs[i], frac)
        out[f"whole-{n}"] = whole.finish(f"whole-{n}", parent)[1]
        out[f"crack-{n}"] = broken.finish(f"crack-{n}", parent)[1]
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


mats = [
    flat_material("wall-energy", (0.75, 0.85, 1.0), 0.2, emit=0.6, alpha=0.55),
    flat_material("rune-glow", (1, 1, 1), 1.0, emit=1.5),
]
for nm in (NAME, "runes", "crack-1", "crack-2", "crack-3", "whole-1", "whole-2", "whole-3"):
    o = bpy.data.objects.get(nm)
    if o:
        bpy.data.objects.remove(o, do_unlink=True)
for nm in ("stone-trim", "fissure"):
    mt = bpy.data.materials.get(nm)
    if mt and mt.users == 0:
        bpy.data.materials.remove(mt)
cs = crystals()
wall, t_body = body(cs)
counts = {"wall": t_body}
counts.update(stages(cs, wall))
# runes inside the two crystals that never break, and low in the stump of one that snaps
rm = Mesh(70)
runes(rm, [(cs[1]["c"].x, 0.18), (cs[3]["c"].x, 0.2), ((cs[1]["c"].x + cs[2]["c"].x) / 2, 0.09)])
counts["runes"] = rm.finish("runes", wall)[1]
result = {"tris": counts, "total": sum(counts.values())}
