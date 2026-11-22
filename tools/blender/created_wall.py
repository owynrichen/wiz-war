# Created wall model: rough, freshly conjured rock with glowing runes (docs/3d-style-guide.md, wizwar-model).
# Run inside Blender with the trim sheet available (source/trim-stone-wood.png, from trim_sheet.py).
# Deterministic. Blender axes: length along X, -Y is the front (glTF +Z), Z up, origin at the wall's centre
# on the floor. A touch taller and thicker than printed walls (tools/blender/wall.py), and jagged rather
# than fitted, so the two never look alike.
#
# Nodes the client drives (packages/client/src/Gltf.tsx):
#   crack-1, crack-2, crack-3  a fissure across both faces and a little rubble at the base; the client shows
#                              crack-n once the wall has taken n cracks
#
# Materials:
#   stone-trim  the shared trim sheet (stone tiles, faceted)
#   rune-glow   runes on both faces; the client tints them with the caster's school colour, as light
#   fissure     the dark inside of a crack
import math
import random

import bmesh
import bpy
from mathutils import Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
S = 1024.0
NAME = "created-wall"
L, H, T = 1.12, 0.46, 0.15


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
    b.inputs["Roughness"].default_value = 0.9
    return m


def flat_material(name, rgb, rough, emit=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Emission Color"].default_value = (*rgb, 1)
    b.inputs["Emission Strength"].default_value = emit
    m.diffuse_color = (*rgb, 1)
    return m


class Mesh:
    def __init__(self, seed):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.verify()
        self.rnd = random.Random(seed)

    def boulder(self, c, size, k, points=16):
        """A jagged rock: the convex hull of points scattered over an ellipsoid, faceted (flat shaded)."""
        rnd = self.rnd
        pts = []
        for _ in range(points):
            z = rnd.uniform(-1, 1)
            a = rnd.uniform(0, 2 * math.pi)
            r = math.sqrt(1 - z * z)
            s = rnd.uniform(0.8, 1.05)
            pts.append(Vector((c.x + math.cos(a) * r * size.x * s, c.y + math.sin(a) * r * size.y * s, c.z + z * size.z * s)))
        vs = [self.bm.verts.new(p) for p in pts]
        hull = bmesh.ops.convex_hull(self.bm, input=vs)
        faces = [g for g in hull["geom"] if isinstance(g, bmesh.types.BMFace)]
        for g in hull["geom_interior"] + hull["geom_unused"]:
            if isinstance(g, bmesh.types.BMVert) and g.is_valid and not g.link_faces:
                self.bm.verts.remove(g)
        self.bm.normal_update()
        for i, f in enumerate(faces):
            f.material_index = 0
            f.smooth = False
            self.tile(f, k + i)
        return faces

    def tile(self, f, k):
        n = f.normal
        ax = (lambda p: p.x, lambda p: p.z) if abs(n.y) >= max(abs(n.x), abs(n.z)) else ((lambda p: p.y, lambda p: p.z) if abs(n.x) >= abs(n.z) else (lambda p: p.x, lambda p: p.y))
        tc, tr = k % 4, (k // 4) % 4
        for l in f.loops:
            p = l.vert.co
            # world-scaled projection into one stone tile, so texel size matches across facets
            u = (tc * 256 + 4 + ((ax[0](p) * 900) % 248)) / S
            v = (tr * 128 + 4 + ((ax[1](p) * 900) % 120)) / S
            l[self.uv].uv = (u, v)

    def quad(self, pts, mat, uv=(0.5, 0.5), side=None):
        f = self.bm.faces.new([self.bm.verts.new(p) for p in pts])
        f.material_index = mat
        f.normal_update()
        if side is not None and f.normal.y * side < 0:
            f.normal_flip()
        for l in f.loops:
            l[self.uv].uv = uv
        return f

    def finish(self, name, parent=None):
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


def surface_y(m, x, z, side):
    """How far out the rock face is at (x, z) on one side: cast a ray inward against the boulders."""
    from mathutils.bvhtree import BVHTree

    if not hasattr(m, "_bvh"):
        m._bvh = BVHTree.FromBMesh(m.bm)
    hit = m._bvh.ray_cast(Vector((x, side * 1.0, z)), Vector((0, -side, 0)))
    return hit[0].y if hit[0] else None


def rune(m, c, side, k):
    """A rune of three glowing strokes, laid flat on the rock facet at its centre, just proud of it."""
    from mathutils.bvhtree import BVHTree

    if not hasattr(m, "_bvh"):
        m._bvh = BVHTree.FromBMesh(m.bm)
    hit, nrm, _, _ = m._bvh.ray_cast(Vector((c.x, side * 1.0, c.z)), Vector((0, -side, 0)))
    if hit is None:
        return
    if nrm.y * side < 0:
        nrm = -nrm
    across = Vector((0, 0, 1)).cross(nrm).normalized()  # horizontal, in the facet
    up = nrm.cross(across).normalized()
    if up.z < 0:
        up = -up
    shapes = [
        [((0, -1), (0, 1)), ((0, 0.3), (0.7, 0.9)), ((0, -0.2), (0.7, 0.4))],  # a branch
        [((-0.6, -1), (0, 1)), ((0, 1), (0.6, -1)), ((-0.35, -0.2), (0.35, -0.2))],  # an arrowhead
        [((0, -1), (0, 1)), ((-0.6, 0.6), (0.6, -0.6)), ((-0.6, -0.6), (0.6, 0.6))],  # a star
        [((-0.5, -1), (-0.5, 1)), ((-0.5, 1), (0.5, 0.3)), ((0.5, 0.3), (-0.5, -0.3))],  # a hook
    ]
    s = 0.032
    at = lambda x, z: hit + nrm * 0.004 + across * (x * s) + up * (z * s)  # noqa: E731
    for (x0, z0), (x1, z1) in shapes[k % len(shapes)]:
        a, b = at(x0, z0), at(x1, z1)
        w = (b - a).normalized().cross(nrm) * 0.006
        m.quad([a - w, b - w, b + w, a + w], 1, side=side)


def body():
    m = Mesh(41)
    rnd = m.rnd
    # a row of fused boulders along the length, plus a few on top so the crest is broken and uneven
    x = -L / 2 + 0.1
    k = 0
    while x < L / 2 - 0.05:
        w = rnd.uniform(0.17, 0.24)
        m.boulder(Vector((x, rnd.uniform(-0.01, 0.01), H * 0.42)), Vector((w * 0.78, T / 2 * rnd.uniform(1.0, 1.15), H * 0.47)), k * 7)
        k += 1
        x += w * 0.68
    for i in range(4):
        cx = -L / 2 + 0.18 + i * (L - 0.36) / 3 + rnd.uniform(-0.04, 0.04)
        m.boulder(Vector((cx, rnd.uniform(-0.01, 0.01), H * 0.82)), Vector((rnd.uniform(0.08, 0.12), T * 0.38, rnd.uniform(0.07, 0.1))), 50 + i * 5, points=12)
    # runes on both faces, at a few heights along the wall
    for side in (-1, 1):
        for i, (rx, rz) in enumerate(((-0.3, 0.22), (0.02, 0.26), (0.31, 0.2))):
            rune(m, Vector((rx * (1 if side < 0 else -1), 0, rz)), side, i + (3 if side > 0 else 0))
    return m.finish(NAME)


def crack(n, parent):
    """Crack n: a zigzag fissure down both faces at its own spot, and a few chunks of rubble at the foot."""
    m = Mesh(60 + n)
    rnd = m.rnd
    from mathutils.bvhtree import BVHTree

    m._bvh = BVHTree.FromObject(parent, bpy.context.evaluated_depsgraph_get())
    xs = {1: 0.18, 2: -0.27, 3: 0.4}
    for side in (-1, 1):
        x = xs[n] * (1 if side < 0 else -1)
        z = H * 0.8
        pts = []
        while z > 0.05:
            pts.append((x, z))
            x += rnd.uniform(-0.04, 0.04)
            z -= rnd.uniform(0.06, 0.1)
        pts.append((x, 0.02))
        for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
            wdt = 0.012
            q = [Vector((x0 - wdt, 0, z0)), Vector((x1 - wdt, 0, z1)), Vector((x1 + wdt, 0, z1)), Vector((x0 + wdt, 0, z0))]
            ys = [surface_y(m, p.x, p.z, side) for p in q]
            if None in ys:
                continue
            for p, y in zip(q, ys):
                p.y = y + side * 0.003
            m.quad(q, 2, side=side)
        # rubble at the foot of the crack on this side
        for j in range(2):
            c = Vector((x + rnd.uniform(-0.08, 0.08), side * (T / 2 + rnd.uniform(0.03, 0.09)), 0.02))
            sz = rnd.uniform(0.025, 0.04)
            m.boulder(c, Vector((sz, sz * 0.9, sz * 0.7)), 80 + n * 10 + j, points=8)
    ob, tris = m.finish(f"crack-{n}", parent=parent)
    return ob, tris


mats = [stone_material(), flat_material("rune-glow", (1, 1, 1), 1.0, emit=1.0), flat_material("fissure", (0.03, 0.03, 0.04), 1.0)]
for nm in (NAME, "crack-1", "crack-2", "crack-3"):
    o = bpy.data.objects.get(nm)
    if o:
        bpy.data.objects.remove(o, do_unlink=True)
wall, tris = body()
counts = {"wall": tris}
for n in (1, 2, 3):
    _, counts[f"crack-{n}"] = crack(n, wall)
result = {"tris": counts, "total": sum(counts.values())}
