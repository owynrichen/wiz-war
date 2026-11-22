# Door model: banded oak door in a stone frame, with a seal (docs/3d-style-guide.md, wizwar-model skill).
# Run inside Blender with the trim sheet available (source/trim-stone-wood.png, from trim_sheet.py).
# Deterministic. Blender axes: the door spans X across the gap between two columns, -Y is the front
# (exports as glTF +Z), Z up, origin at the centre of the doorway on the floor.
#
# Nodes the client drives (packages/client/src/Gltf.tsx):
#   hinge  an empty at the hinge (left) edge; the leaf is its child. The client turns it about Z (glTF Y)
#          to open and close the door, so there are no baked clips.
#   seal   chains, padlock and ward; the client shows it (growing in) only while the door is sealed.
#
# Materials:
#   stone-trim  the shared trim sheet: stone frame, wood planks and iron bands are all regions of it
#   seal-glow   the ward's purple rune light (emissive)
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
S = 1024.0
NAME = "door"
HALF = 0.39  # leaf half-width; the columns (shaft half-width ~0.09) stand at +-0.5
LEAF_H = 0.37
LEAF_T = 0.05
STONE_V = (0, 512)
EDGE_V = (516, 636)
WOOD_V = (708, 956)
IRON_V = (962, 1022)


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


def glow_material():
    m = bpy.data.materials.get("seal-glow") or bpy.data.materials.new("seal-glow")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    c = (0.45, 0.25, 1.0, 1)
    b.inputs["Base Color"].default_value = c
    b.inputs["Emission Color"].default_value = c
    b.inputs["Emission Strength"].default_value = 3.0
    b.inputs["Roughness"].default_value = 1.0
    m.diffuse_color = c
    return m


class Mesh:
    def __init__(self, seed):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.verify()
        self.rnd = random.Random(seed)

    def box(self, x0, x1, y0, y1, z0, z1, region, jit=0.0, bottom=False, mat=0, k=0):
        """A box; region picks the trim-sheet band: 'stone' tiles, 'edge', 'wood' (grain along Z), 'iron'."""
        j = lambda: self.rnd.uniform(-jit, jit)  # noqa: E731
        vs = [self.bm.verts.new((x + j(), y + j() * 0.5, z + (j() if z == z1 else 0))) for z in (z0, z1) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
        idx = [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)] + ([(0, 3, 2, 1)] if bottom else [])
        fs = [self.bm.faces.new([vs[n] for n in i]) for i in idx]
        self.bm.normal_update()
        for i, f in enumerate(fs):
            f.material_index = mat
            self.map(f, region, k + i)
        return fs

    def map(self, f, region, k=0):
        n = f.normal
        # the face's two in-plane axes
        if abs(n.z) > 0.7:
            ax = (lambda p: p.x, lambda p: p.y)
        elif abs(n.y) > abs(n.x):
            ax = (lambda p: p.x, lambda p: p.z)
        else:
            ax = (lambda p: p.y, lambda p: p.z)
        a = [ax[0](l.vert.co) for l in f.loops]
        b = [ax[1](l.vert.co) for l in f.loops]
        na = lambda v: (v - min(a)) / max(max(a) - min(a), 1e-6)  # noqa: E731
        nb = lambda v: (v - min(b)) / max(max(b) - min(b), 1e-6)  # noqa: E731
        for l in f.loops:
            p = l.vert.co
            if region == "stone":
                tc, tr = k % 4, (k // 4) % 4
                u = (tc * 256 + 4 + 248 * na(ax[0](p))) / S
                v = (tr * 128 + 4 + 120 * nb(ax[1](p))) / S
            elif region == "wood":
                # grain runs along u in the sheet; lay it along the plank's height
                u = (16 + 980 * nb(ax[1](p))) / S if abs(n.z) < 0.7 else 0.5
                v = (WOOD_V[0] + (WOOD_V[1] - WOOD_V[0]) * na(ax[0](p))) / S
            else:
                v0, v1 = IRON_V if region == "iron" else EDGE_V
                u = 0.02 + 0.96 * na(ax[0](p))
                v = (v0 + (v1 - v0) * nb(ax[1](p))) / S
            l[self.uv].uv = (u, v)

    def finish(self, name, mats, parent=None, at=(0, 0, 0)):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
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
        ob.location = at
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


def frame():
    """Stone jambs against the columns and a lintel over the leaf."""
    m = Mesh(21)
    top = []
    for s in (-1, 1):
        top += [f for f in m.box(s * HALF - 0.03 if s < 0 else HALF + 0.005, s * HALF - 0.005 if s < 0 else HALF + 0.03, -0.07, 0.07, 0.0, LEAF_H + 0.01, "stone", jit=0.003, k=4 + s) if f.normal.z > 0.5]
    top += [f for f in m.box(-HALF - 0.05, HALF + 0.05, -0.075, 0.075, LEAF_H + 0.01, LEAF_H + 0.07, "stone", jit=0.004, bottom=True, k=9) if f.normal.z > 0.5]
    # a keystone proud of the lintel
    m.box(-0.045, 0.045, -0.085, 0.085, LEAF_H + 0.005, LEAF_H + 0.085, "edge", jit=0.002)
    bmesh.ops.bevel(m.bm, geom=list({e for f in top for e in f.edges}), offset=0.008, offset_type="OFFSET", segments=1, profile=0.5, affect="EDGES", clamp_overlap=True)
    return m.finish("door-frame", [stone, glow])


def leaf(hinge):
    """Planks, two iron bands with studs, hinge straps and a ring pull. Built hinge-relative (x from 0)."""
    m = Mesh(22)
    w = 2 * HALF - 0.01
    planks = 4
    for i in range(planks):
        x0, x1 = w * i / planks + 0.003, w * (i + 1) / planks - 0.003
        m.box(x0, x1, -LEAF_T / 2, LEAF_T / 2, 0.012, LEAF_H - m.rnd.uniform(0, 0.006), "wood", jit=0.002, bottom=True, k=i)
    # a backing board so the gaps between planks read as dark seams, not holes
    m.box(0.01, w - 0.01, -LEAF_T / 2 + 0.008, LEAF_T / 2 - 0.008, 0.02, LEAF_H - 0.02, "iron")
    for z in (0.07, LEAF_H - 0.08):
        m.box(-0.004, w + 0.004, -LEAF_T / 2 - 0.006, LEAF_T / 2 + 0.006, z, z + 0.032, "iron")
        # studs along each band, both faces: low four-sided pyramids
        for x in (0.12, 0.3, 0.48, 0.66):
            for side in (-1, 1):
                stud(m, Vector((x, side * (LEAF_T / 2 + 0.006), z + 0.016)), side)
    # hinge straps reaching across from the hinge edge, both faces
    for z in (0.11, LEAF_H - 0.12):
        for side in (-1, 1):
            y0, y1 = sorted((side * (LEAF_T / 2 + 0.002), side * (LEAF_T / 2 + 0.009)))
            m.box(-0.012, 0.2, y0, y1, z, z + 0.024, "iron")
    # ring pulls near the latch edge, one on each face, each on a mount plate
    for side in (-1, 1):
        c = Vector((w - 0.1, side * (LEAF_T / 2 + 0.016), LEAF_H * 0.48))
        ring(m, c, segs=6)
        y0, y1 = sorted((side * (LEAF_T / 2 + 0.002), side * (LEAF_T / 2 + 0.01)))
        m.box(c.x - 0.022, c.x + 0.022, y0, y1, c.z + 0.02, c.z + 0.06, "iron")
    return m.finish("door-leaf", [stone, glow], parent=hinge)


def stud(m, c, side, r=0.011, h=0.01):
    base = [m.bm.verts.new(c + Vector((dx, 0, dz))) for dx, dz in ((-r, -r), (r, -r), (r, r), (-r, r))]
    tip = m.bm.verts.new(c + Vector((0, side * h, 0)))
    for i in range(4):
        f = m.bm.faces.new((base[i], base[(i + 1) % 4], tip))
        f.material_index = 0
        for l in f.loops:
            l[m.uv].uv = (0.5, (IRON_V[0] + 40) / S)


def ring(m, c, segs=6, R=0.035, r=0.007):
    """A low-poly torus standing upright (in the XZ plane), centred at c: segs x 3 sides."""
    rings = []
    for i in range(segs):
        a = 2 * math.pi * i / segs
        rc = c + Vector((math.cos(a) * R, 0, math.sin(a) * R))
        rings.append([m.bm.verts.new(rc + Vector((math.cos(a) * math.cos(b) * r, math.sin(b) * r, math.sin(a) * math.cos(b) * r))) for b in (0, 2 * math.pi / 3, 4 * math.pi / 3)])
    for i in range(segs):
        r0, r1 = rings[i], rings[(i + 1) % segs]
        for j in range(3):
            f = m.bm.faces.new((r0[j], r0[(j + 1) % 3], r1[(j + 1) % 3], r1[j]))
            f.material_index = 0
            for l in f.loops:
                l[m.uv].uv = (0.5, (IRON_V[0] + 30) / S)


def seal():
    """Crossed chains on both faces of the closed door, a padlock where they cross, and a glowing ward."""
    m = Mesh(23)
    cz = LEAF_H / 2
    for side in (-1, 1):
        y = side * (LEAF_T / 2 + 0.03)
        for s in (1, -1):
            ang = s * math.atan2(LEAF_H * 0.8, 2 * HALF)
            d = Vector((math.cos(ang), 0, math.sin(ang)))
            n_links = 7
            span = (2 * HALF) / math.cos(ang) * 0.98
            rot = Matrix.Rotation(-ang, 4, "Y")
            for i in range(n_links):
                t = (i + 0.5) / n_links - 0.5
                p = Vector((0, y - 0.004 * s * side, cz)) + d * (t * span)
                # alternate links face out and edge-on, like real chain; each shows its outer face and top
                flat = i % 2 == 0
                hw, hh, hd = span / n_links * 0.6, (0.016 if flat else 0.006), (0.006 if flat else 0.016)
                vs = [m.bm.verts.new(p + (rot @ Vector((x, yy, z)))) for z in (-hh, hh) for x, yy in ((-hw, -hd), (hw, -hd), (hw, hd), (-hw, hd))]
                outer = (0, 1, 5, 4) if side < 0 else (2, 3, 7, 6)
                for idx in ((4, 5, 6, 7), outer):
                    f = m.bm.faces.new([vs[n] for n in idx])
                    f.material_index = 0
                    for l in f.loops:
                        l[m.uv].uv = (0.3 + 0.4 * (i % 2), (IRON_V[0] + 20) / S)
        # padlock where the chains cross
        y0, y1 = sorted((side * (LEAF_T / 2 + 0.035), side * (LEAF_T / 2 + 0.06)))
        m.box(-0.03, 0.03, y0, y1, cz - 0.055, cz - 0.005, "iron")
    # ward: a hexagonal rune ring on the face of the door, both sides glowing
    for side in (-1, 1):
        yy = side * (LEAF_T / 2 + 0.012)
        outer = [m.bm.verts.new((math.cos(a) * 0.11, yy, cz + 0.04 + math.sin(a) * 0.11)) for a in (math.pi / 6 + i * math.pi / 3 for i in range(6))]
        inner = [m.bm.verts.new((math.cos(a) * 0.08, yy, cz + 0.04 + math.sin(a) * 0.08)) for a in (math.pi / 6 + i * math.pi / 3 for i in range(6))]
        for i in range(6):
            j = (i + 1) % 6
            f = m.bm.faces.new((outer[i], outer[j], inner[j], inner[i]))
            f.material_index = 1
            f.normal_update()
            if f.normal.y * side < 0:
                f.normal_flip()
            for l in f.loops:
                l[m.uv].uv = (0.5, 0.5)
    ob, tris = m.finish("seal", [stone, glow])
    return ob, tris


stone, glow = stone_material(), glow_material()
for n in ("door-frame", "door-leaf", "seal", "hinge"):
    o = bpy.data.objects.get(n)
    if o:
        bpy.data.objects.remove(o, do_unlink=True)
hinge = bpy.data.objects.new("hinge", None)
hinge.empty_display_type = "ARROWS"
hinge.empty_display_size = 0.1
hinge.location = (-HALF + 0.005, 0, 0)
link(hinge)
tris = {}
_, tris["frame"] = frame()
_, tris["leaf"] = leaf(hinge)
_, tris["seal"] = seal()
result = {"tris": tris, "total": sum(tris.values())}
