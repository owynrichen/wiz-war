# Column model: a stacked-stone corner post (docs/3d-style-guide.md, wizwar-model skill).
# Run inside Blender with the trim sheet available (source/trim-stone-wood.png, from trim_sheet.py).
# Deterministic. Blender axes: Z up, origin at the centre of the post on the floor. Square in plan, so the
# client can turn each instance by a multiple of 90 degrees for variety.
#
# Courses line up with the printed walls (tools/blender/wall.py): drums at 0.07-0.2, 0.2-0.33, 0.33-0.44,
# a capital slab just above the wall tops (0.42), and a plinth wider than the 0.12 wall ends it covers.
#
# Materials:
#   stone-trim  the shared trim sheet (same name and image as the walls)
#   moss        a few tufts on the plinth
import math
import random

import bmesh
import bpy

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
S = 1024.0
# looks (wiz-war-8ew.30): the original post, "column-b" a broken-top post (top drum cracked off, the capital
# chunk propped against the shaft foot), "column-c" an octagonal carved pillar with heavier moss. The client picks one per
# position and turns it by quarter turns.
VARIANTS = {"column": 0, "column-b": 1, "column-c": 2}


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


def flat_material(name, rgb, rough):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    m.diffuse_color = (*rgb, 1)
    return m


def build(NAME, look=0):
    rnd = random.Random(7 + 13 * look)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    STONE, MOSS = 0, 1

    def tile_uv(f, k):
        # a stone tile from the 4 x 4 block area, mapped along the face's horizontal direction
        tc, tr = k % 4, (k // 4) % 4
        u0, u1 = (tc * 256 + 4) / S, ((tc + 1) * 256 - 4) / S
        v0, v1 = (tr * 128 + 4) / S, ((tr + 1) * 128 - 4) / S
        along = (lambda p: p.x) if abs(f.normal.y) > abs(f.normal.x) else (lambda p: p.y)
        hs = [along(l.vert.co) for l in f.loops]
        zs = [l.vert.co.z for l in f.loops]
        for l in f.loops:
            a = (along(l.vert.co) - min(hs)) / max(max(hs) - min(hs), 1e-6)
            b = (l.vert.co.z - min(zs)) / max(max(zs) - min(zs), 1e-6)
            l[uv].uv = (u0 + (u1 - u0) * a, v0 + (v1 - v0) * b)

    def top_uv(f, v0, v1):
        # worn edge strip for tops and bevels
        for l in f.loops:
            p = l.vert.co
            l[uv].uv = (0.3 + 1.6 * (p.x + 0.15), v0 + (v1 - v0) * min(max(p.y / 0.3 + 0.5, 0), 1))

    def block(w, z0, z1, k, spin=0.0, jit=0.0, top_w=None, bottom=False):
        """A square stone block, w wide, optionally narrower on top (top_w), turned by spin about Z."""
        vs = []
        for z, half in ((z0, w / 2), (z1, (top_w or w) / 2)):
            for x, y in ((-half, -half), (half, -half), (half, half), (-half, half)):
                j = (lambda: rnd.uniform(-jit, jit))
                px, py = x + j(), y + j()
                c, s = math.cos(spin), math.sin(spin)
                vs.append(bm.verts.new((px * c - py * s, px * s + py * c, z + (j() * 0.5 if z == z1 else 0))))
        faces = [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)] + ([(0, 3, 2, 1)] if bottom else [])
        out = [bm.faces.new([vs[n] for n in idx]) for idx in faces]
        bm.normal_update()
        for i, f in enumerate(out):
            f.material_index = STONE
            if f.normal.z > 0.5:
                top_uv(f, 516 / S, 636 / S)
            else:
                tile_uv(f, k + i * 3)
        return out

    def octa(r, z0, z1, k, spin=0.0):
        """An octagonal drum of radius r (look -c)."""
        n = 8
        ring = lambda z: [bm.verts.new((r * math.cos(spin + (i + 0.5) * math.tau / n), r * math.sin(spin + (i + 0.5) * math.tau / n), z)) for i in range(n)]
        lo, hi = ring(z0), ring(z1)
        out = [bm.faces.new(hi)]
        out += [bm.faces.new((lo[i], lo[(i + 1) % n], hi[(i + 1) % n], hi[i])) for i in range(n)]
        bm.normal_update()
        for i, f in enumerate(out):
            f.material_index = STONE
            if f.normal.z > 0.5:
                top_uv(f, 516 / S, 636 / S)
            else:
                tile_uv(f, k + i)
        return out

    tops = []
    # plinth, three drums (each turned a little), capital slab, low pyramid cap
    tops += [f for f in block(0.25, 0.0, 0.07, 1, jit=0.004, top_w=0.24) if f.normal.z > 0.5]
    drums = ((0.07, 0.2), (0.2, 0.33), (0.33, 0.44))
    if look == 1:
        drums = drums[:2] + ((0.33, 0.41),)
    for i, (z0, z1) in enumerate(drums):
        gap = 0.004
        if look == 2:
            tops += [f for f in octa(0.1 - 0.003 * i, z0 + gap, z1, 5 + i * 4, spin=rnd.uniform(-0.05, 0.05)) if f.normal.z > 0.5]
            continue
        tilt_j = 0.02 if look == 1 and i == 2 else 0.005
        tops += [f for f in block(0.185 - 0.006 * i, z0 + gap, z1, 5 + i * 4, spin=rnd.uniform(-0.07, 0.07), jit=tilt_j) if f.normal.z > 0.5]
    if look == 1:
        # a chunk of the capital, fallen and propped steeply against the shaft's foot, so it only
        # overhangs the plinth a little (~20% of the post width) and reads from above as part of the post
        fs = block(0.16, 0.0, 0.05, 11, spin=0.0, jit=0.006)
        b, sp = math.radians(76), 0.15
        for v in {v for f in fs for v in f.verts}:
            x, y, z = v.co
            x, z = x * math.cos(b) + z * math.sin(b), -x * math.sin(b) + z * math.cos(b) + 0.078
            x, y = x * math.cos(sp) - y * math.sin(sp), x * math.sin(sp) + y * math.cos(sp)
            v.co = (x + 0.1, y - 0.02, z)
        tops += [f for f in fs if f.normal.z > 0.5]
    else:
        tops += [f for f in block(0.245, 0.44, 0.495, 11, spin=rnd.uniform(-0.04, 0.04), jit=0.004, top_w=0.235) if f.normal.z > 0.5]
        # cap: a shallow pyramid on the capital (a taller spire on the carved pillar)
        h = 0.11
        base = [bm.verts.new((x, y, 0.495)) for x, y in ((-h, -h), (h, -h), (h, h), (-h, h))]
        apex = bm.verts.new((0, 0, 0.58 if look == 2 else 0.54))
        for i in range(4):
            f = bm.faces.new((base[i], base[(i + 1) % 4], apex))
            f.material_index = STONE
            top_uv(f, 516 / S, 636 / S)
    # mortar-dark core between drums so gaps read as joints, not holes
    core = block(0.15 if look != 2 else 0.13, 0.06, 0.45 if look != 1 else 0.4, 2)
    for f in core:
        for l in f.loops:
            l[uv].uv = (0.5 + l.vert.co.x, (648 + 40 * (l.vert.co.z / 0.45)) / S)

    edges = list({e for f in tops for e in f.edges})
    bmesh.ops.bevel(bm, geom=edges, offset=0.01, offset_type="OFFSET", segments=1, profile=0.5, affect="EDGES", clamp_overlap=True)

    # moss: a few low tufts on the plinth top, against the shaft
    spots = ((0.6, 0.105), (2.3, 0.11), (4.4, 0.1))
    if look == 2:
        spots += ((1.4, 0.11), (3.4, 0.105), (5.5, 0.11))
    for n, (a, r) in enumerate(spots):
        if rnd.random() < (0.15 if look == 0 else 0.0):
            continue
        res = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
        sx, sy, sz = rnd.uniform(0.045, 0.06), rnd.uniform(0.03, 0.04), rnd.uniform(0.016, 0.022)
        cx, cy = r * math.cos(a), r * math.sin(a)
        for v in res["verts"]:
            v.co.x, v.co.y, v.co.z = cx + v.co.x * sx, cy + v.co.y * sy, 0.07 + max(v.co.z, -0.3) * sz
        for f in {f for v in res["verts"] for f in v.link_faces}:
            f.material_index = MOSS
            for l in f.loops:
                l[uv].uv = (0.5, 0.5)

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.get(NAME) or bpy.data.meshes.new(NAME)
    # set the slots first: clearing materials afterwards would reset every face to slot 0
    me.materials.clear()
    for m in mats:
        me.materials.append(m)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.get(NAME) or bpy.data.objects.new(NAME, me)
    ob.data = me
    col = bpy.data.collections.get(NAME) or bpy.data.collections.new(NAME)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    if ob.name not in col.objects:
        for c in ob.users_collection:
            c.objects.unlink(ob)
        col.objects.link(ob)
    me.calc_loop_triangles()
    return len(me.loop_triangles)


mats = [stone_material(), flat_material("moss", (0.09, 0.2, 0.05), 0.95)]
ONLY = globals().get("ONLY")
result = {name: build(name, look) for name, look in VARIANTS.items() if not ONLY or name in ONLY}
