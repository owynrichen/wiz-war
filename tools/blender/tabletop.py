# Tabletop pieces (docs/3d-style-guide.md, wiz-war-8ew.33): the table, the d4 and the life dial. Run inside
# Blender. Deterministic. Blender axes: Z up, -Y toward the viewer (glTF +Z).
#
# Collection "table": an oak table top, TABLE units square (1 unit = 1 board square), its top surface at z = 0 and
#   centred on the origin. The client centres it under the board and scales it up for big boards. Planks in
#   three tones with chamfered edges and seams, framed by a carved border with a gold inlay and corner rosettes.
#   Grain comes from the detail bake (tabletop_bake.py).
# Collection "die": a d4 with softened edges, ivory with inked numbers (three per face, the standard d4 layout:
#   each corner's number is printed near that corner on the three faces that meet there). Origin at its centre.
# Collection "life-dial": a round wooden dial with a parchment face numbered 0-20 and a ring in the owner's colour
#   ("team"); the pointer is an empty, "pointer", at the hub (the arrow mesh is its child), which the client turns about the vertical axis: life v
#   points at angle v / 21 of a turn, anticlockwise seen from above, starting toward the back (-glTF Z).
import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

TABLE = 36.0


def srgb(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def flat(name, hexc, rough=0.8, metal=0.0, emit=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    rgb = srgb(hexc)
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Emission Color"].default_value = (*rgb, 1)
    b.inputs["Emission Strength"].default_value = emit
    m.diffuse_color = (*rgb, 1)
    m["flat"] = (*rgb, 1)
    return m


class Part:
    def __init__(self, name, seed=1):
        self.name = name
        self.bm = bmesh.new()
        self.rnd = random.Random(seed)
        self.mats = []
        self.fixed = set()  # flat printed faces, already facing the right way

    def m(self, name, *a, **k):
        mat = flat(name, *a, **k)
        if mat not in self.mats:
            self.mats.append(mat)
        return self.mats.index(mat)

    def paint(self, fs, mi, smooth=False):
        for f in fs:
            f.material_index = mi
            f.smooth = smooth
        return fs

    def slab(self, x0, x1, y0, y1, z0, z1, mi, chamfer=0.0, wob=0.0, bottom=True):
        """A box whose top edges are chamfered (a plank, a moulding); wob tilts the top a hair, hand-laid.
        bottom=False leaves out the underside (never seen; keeps the baked atlas for the visible faces)."""
        c = chamfer
        dz = [self.rnd.uniform(-wob, wob) for _ in range(4)]
        lo = [self.bm.verts.new(p) for p in ((x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0))]
        mid = [self.bm.verts.new((p[0], p[1], z1 - c + d)) for p, d in zip(((x0, y0), (x1, y0), (x1, y1), (x0, y1)), dz)]
        top = [self.bm.verts.new((p[0], p[1], z1 + d)) for p, d in zip(((x0 + c, y0 + c), (x1 - c, y0 + c), (x1 - c, y1 - c), (x0 + c, y1 - c)), dz)]
        fs = [self.bm.faces.new(top)] + ([self.bm.faces.new(lo[::-1])] if bottom else [])
        for i in range(4):
            j = (i + 1) % 4
            fs.append(self.bm.faces.new((lo[i], lo[j], mid[j], mid[i])))
            fs.append(self.bm.faces.new((mid[i], mid[j], top[j], top[i])))
        return self.paint(fs, mi)

    def lathe(self, profile, segs, mi, at=Matrix.Identity(4), smooth=True, caps=True):
        rings = [[self.bm.verts.new(at @ Vector((math.cos(a) * r, math.sin(a) * r, z))) for a in (2 * math.pi * i / segs for i in range(segs))] for r, z in profile]
        fs = [self.bm.faces.new((r0[i], r0[(i + 1) % segs], r1[(i + 1) % segs], r1[i])) for r0, r1 in zip(rings, rings[1:]) for i in range(segs)]
        if caps and profile[0][0] > 0:
            fs.append(self.bm.faces.new(rings[0][::-1]))
        if caps and profile[-1][0] > 0:
            fs.append(self.bm.faces.new(rings[-1]))
        return self.paint(fs, mi, smooth)

    def text(self, s, at, size, mi, depth=0.0):
        """Flat (or slightly raised) glyphs from Blender's built-in font, laid in the XY plane of `at`."""
        cu = bpy.data.curves.new("tmp-text", "FONT")
        cu.body = s
        cu.size = size
        cu.align_x = "CENTER"
        cu.align_y = "CENTER"
        cu.resolution_u = 2
        cu.extrude = depth
        ob = bpy.data.objects.new("tmp-text", cu)
        bpy.context.scene.collection.objects.link(ob)
        bpy.context.view_layer.update()
        me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
        tmp = bmesh.new()
        tmp.from_mesh(me)
        bmesh.ops.triangulate(tmp, faces=tmp.faces)
        n0 = len(self.bm.verts)
        tmp.transform(at)
        me2 = bpy.data.meshes.new("tmp-text")
        tmp.to_mesh(me2)
        tmp.free()
        ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh_clear()
        bpy.data.objects.remove(ob)
        bpy.data.curves.remove(cu)
        self.bm.from_mesh(me2)
        bpy.data.meshes.remove(me2)
        self.bm.verts.ensure_lookup_table()
        new = {f for v in self.bm.verts[n0:] for f in v.link_faces}
        self.fixed |= new
        return self.paint(list(new), mi)

    def finish(self, col, name=None, recalc=True):
        if recalc:
            bmesh.ops.recalc_face_normals(self.bm, faces=[f for f in self.bm.faces if f not in self.fixed])
        me = bpy.data.meshes.get(name or self.name) or bpy.data.meshes.new(name or self.name)
        me.materials.clear()  # slots before to_mesh: clearing afterwards resets every face to slot 0
        for mat in self.mats:
            me.materials.append(mat)
        self.bm.to_mesh(me)
        self.bm.free()
        ob = bpy.data.objects.new(name or self.name, me)
        col.objects.link(ob)
        me.calc_loop_triangles()
        return ob, len(me.loop_triangles)


def collection(name):
    col = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    for o in list(col.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    return col


# ---------------------------------------------------------------------------------------------- table


def table():
    p = Part("table", 3)
    oak = [p.m("oak-a", "#8a5a34", 0.7), p.m("oak-b", "#7a4c2a", 0.7), p.m("oak-c", "#946540", 0.7)]
    dark = p.m("oak-dark", "#4a2c18", 0.75)
    gold = p.m("table-gold", "#d6a23c", 0.35, metal=1.0)
    half, border = TABLE / 2, 1.4
    inner = half - border
    # planks running left-right, staggered butt joints, each a slightly different tone
    w = 1.6
    y = -inner
    row = 0
    while y < inner - 1e-6:
        y1 = min(inner, y + w)
        x = -inner
        lengths = (7.0, 11.0, 9.0, 13.0)
        k = row
        x += (row % 3) * 2.3 - 4.0 if row % 2 else 0
        x = max(-inner, x)
        start = -inner
        while start < inner - 1e-6:
            L = lengths[k % 4]
            end = min(inner, start + L if start > -inner else x + L)
            p.slab(start + 0.01, end - 0.01, y + 0.012, y1 - 0.012, -0.18, 0.0, oak[(row + k) % 3], chamfer=0.035, wob=0.006, bottom=False)
            start, k = end, k + 1
        y, row = y1, row + 1
    # the border: a dark moulding all round, raised a little, with a gold inlay line and corner rosettes
    for x0, x1, y0, y1 in ((-half, half, -half, -inner), (-half, half, inner, half), (-half, -inner, -inner, inner), (inner, half, -inner, inner)):
        p.slab(x0, x1, y0, y1, -0.3, 0.05, dark, chamfer=0.08, bottom=False)
    inlay = inner + border * 0.45
    for x0, x1, y0, y1 in ((-inlay, inlay, -inlay - 0.05, -inlay + 0.05), (-inlay, inlay, inlay - 0.05, inlay + 0.05), (-inlay - 0.05, -inlay + 0.05, -inlay, inlay), (inlay - 0.05, inlay + 0.05, -inlay, inlay)):
        p.slab(x0, x1, y0, y1, 0.0, 0.058, gold, chamfer=0.01, bottom=False)
    for sx in (-1, 1):
        for sy in (-1, 1):
            c = Matrix.Translation((sx * (half - border / 2), sy * (half - border / 2), 0.05))
            p.lathe([(0.0, 0.0), (0.5, 0.0), (0.46, 0.06), (0.3, 0.09), (0.12, 0.13), (0.0, 0.14)], 16, gold, at=c)
            # eight petals round each rosette
            for k in range(8):
                a = k * math.pi / 4
                q = c @ Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((0.5, 0, 0))
                n0 = len(p.bm.verts)
                p.slab(-0.06, 0.16, -0.06, 0.06, 0.0, 0.05, gold, chamfer=0.02)
                p.bm.verts.ensure_lookup_table()
                bmesh.ops.transform(p.bm, matrix=q, verts=p.bm.verts[n0:])
    return p


# ---------------------------------------------------------------------------------------------- die

D4_R = 0.17  # centre to corner


def die():
    p = Part("die", 5)
    bone = p.m("die-ivory", "#efe4c8", 0.45)
    ink = p.m("die-ink", "#2a1a10", 0.6)
    # a tetrahedron with every corner and edge shaved off: a truncated, rounded d4
    raw = [Vector((1, 1, 1)), Vector((1, -1, -1)), Vector((-1, 1, -1)), Vector((-1, -1, 1))]
    # turn it so a face sits flat on the table (normal -Z) and one corner points up
    up = -(raw[1] + raw[2] + raw[3]).normalized()
    q = up.rotation_difference(Vector((0, 0, 1)))
    corners = [(q @ v).normalized() * D4_R for v in raw]
    pts = []
    for i, c in enumerate(corners):
        for j, d in enumerate(corners):
            if i != j:
                pts.append(c.lerp(d, 0.14))
    res = bmesh.ops.convex_hull(p.bm, input=[p.bm.verts.new(v) for v in pts])
    faces = [g for g in res["geom"] if isinstance(g, bmesh.types.BMFace)]
    p.paint(faces, bone)
    bmesh.ops.bevel(p.bm, geom=[e for e in p.bm.edges], offset=0.006, segments=2, affect="EDGES")
    for f in p.bm.faces:
        f.material_index = bone
        f.smooth = True
    # numbers: corner i is numbered i + 1; on each face, a corner's number sits near that corner, upright
    # toward it (so the number at the top corner reads the roll)
    for fi in range(4):
        tri = [c for i, c in enumerate(corners) if i != fi]
        idx = [i for i in range(4) if i != fi]
        centre = sum(tri, Vector()) / 3
        n = centre.normalized()
        for i, c in zip(idx, tri):
            upv = (c - centre).normalized()
            right = upv.cross(n).normalized()
            pos = centre + (c - centre) * 0.5 + n * 0.0008
            M = Matrix((right, upv, n)).transposed().to_4x4()
            M.translation = pos
            p.text(str(i + 1), M, 0.055, ink)
    return p


# ---------------------------------------------------------------------------------------------- life dial

DIAL_R = 0.37


def life_dial():
    base = Part("dial", 7)
    wood = base.m("dial-wood", "#6b4426", 0.7)
    face = base.m("dial-face", "#ecdcb4", 0.85)
    ink = base.m("dial-ink", "#3a2618", 0.8)
    team = base.m("team", "#e8e8e8", 0.6)
    gold = base.m("dial-gold", "#d6a23c", 0.35, metal=1.0)
    # a turned wooden base with a moulded rim, the parchment face set into it, a team ring inside the numbers
    base.lathe([(0.0, 0.0), (DIAL_R, 0.0), (DIAL_R + 0.01, 0.02), (DIAL_R, 0.045), (DIAL_R - 0.02, 0.06), (DIAL_R - 0.035, 0.055)], 48, wood, caps=False)
    base.lathe([(DIAL_R - 0.035, 0.055), (0.0, 0.056)], 48, face, caps=False)
    base.lathe([(0.205, 0.057), (0.215, 0.0585), (0.245, 0.0585), (0.255, 0.057)], 48, team, caps=False)
    # numbers 0-20 round the edge, reading outward; a tick between each
    for v in range(21):
        a = v / 21 * 2 * math.pi
        d = Vector((-math.sin(a), math.cos(a), 0))
        right = Vector((d.y, -d.x, 0))
        M = Matrix((right, d, Vector((0, 0, 1)))).transposed().to_4x4()
        M.translation = d * 0.3 + Vector((0, 0, 0.0575))
        base.text(str(v), M, 0.05 if v < 10 else 0.045, ink)
        b = v + 0.5
        a2 = b / 21 * 2 * math.pi
        d2 = Vector((-math.sin(a2), math.cos(a2), 0))
        r2 = Vector((d2.y, -d2.x, 0))
        c = d2 * 0.3 + Vector((0, 0, 0.0575))
        f = base.bm.faces.new([base.bm.verts.new(c + r2 * sx * 0.003 + d2 * sy * 0.02) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
        f.normal_update()
        if f.normal.z < 0:
            f.normal_flip()
        base.fixed.add(f)
        base.paint([f], ink)
    # the heart in the middle: a gold boss the pointer turns on
    base.lathe([(0.06, 0.057), (0.058, 0.07), (0.04, 0.08), (0.0, 0.082)], 20, gold, caps=False)

    ptr = Part("pointer", 8)
    pgold = ptr.m("dial-gold", "#d6a23c", 0.35, metal=1.0)
    gem = ptr.m("dial-gem", "#b0182c", 0.2)
    pteam = ptr.m("team", "#e8e8e8", 0.6)
    # an ornate arrow from the hub out to the numbers, pointing toward +Y (glTF -Z) at rest, with a tail and a gem
    z0, z1 = 0.082, 0.092
    outline = [(0.0, 0.25), (0.03, 0.2), (0.012, 0.19), (0.012, 0.06), (0.03, 0.04), (0.03, -0.04), (0.018, -0.1), (0.0, -0.085)]
    pts = outline + [(-x, y) for x, y in reversed(outline[1:-1])]
    lo = [ptr.bm.verts.new((x, y, z0)) for x, y in pts]
    hi = [ptr.bm.verts.new((x * 0.92, y * 0.98, z1)) for x, y in pts]
    fs = [ptr.bm.faces.new(hi), ptr.bm.faces.new(lo[::-1])]
    n = len(pts)
    fs += [ptr.bm.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i])) for i in range(n)]
    ptr.paint(fs, pgold)
    ptr.lathe([(0.026, z1), (0.022, z1 + 0.012), (0.0, z1 + 0.016)], 12, gem, at=Matrix.Translation((0, 0.0, 0)))
    ptr.lathe([(0.012, z1), (0.008, z1 + 0.006), (0.0, z1 + 0.008)], 8, pteam, at=Matrix.Translation((0, 0.2, 0)))
    return base, ptr


result = {}
col = collection("table")
_, result["table"] = table().finish(col)
col = collection("die")
_, result["die"] = die().finish(col)
col = collection("life-dial")
b, ptr = life_dial()
_, result["dial"] = b.finish(col)
# the pointer turns on an empty at the hub: compression stores each mesh in a normalised box with an offset on
# its node, so turning the mesh's own node would pivot it about that box's centre instead of the hub
ob, result["pointer"] = ptr.finish(col, name="pointer-arrow")
pivot = bpy.data.objects.new("pointer", None)
col.objects.link(pivot)
ob.parent = pivot
