# Printed wall models: wall, wall-cracked, wall-broken (docs/3d-style-guide.md, wizwar-model skill).
# Run inside Blender after trim_sheet.py (needs the "trim-stone-wood" image). Deterministic: the same seeds
# always build the same walls. Blender axes: length along X, -Y is the front (exports as glTF +Z), Z up.
#
# Materials:
#   stone-trim     the shared trim sheet (tools/blender/trim_sheet.py)
#   sector-glow-a  glow on the front (+Z in glTF); tinted by the client with that side's sector colour
#   sector-glow-b  glow on the back (-Z in glTF)
# Each glow side is a thin strip along the base plus an "uplight" panel whose brightness fades upward.
import math
import random

import bmesh
import bpy

L, T = 1.12, 0.12
GAP = 0.008
S = 1024.0
UP_H = 0.24  # height of the uplight panels
# damage stages, each in three looks (wiz-war-8ew.30): "" the original, "-b" a different bond with moss at the
# foot, "-c" long overhanging coping slabs with moss on top and at the foot. The client picks a look per wall position.
STAGES = {"wall": 0, "wall-cracked": 1, "wall-broken": 2}
LOOKS = {"": 0, "-b": 1, "-c": 2}
VARIANTS = {f"{n}{s}": (st, lk) for n, st in STAGES.items() for s, lk in LOOKS.items()}


def material(name, setup):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    setup(m)
    return m


def stone_setup(m):
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tex = nt.nodes.get("trim") or nt.nodes.new("ShaderNodeTexImage")
    tex.name = "trim"
    tex.image = bpy.data.images["trim-stone-wood"]
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.85


def glow_gradient():
    im = bpy.data.images.get("glow-gradient")
    if im:
        return im
    w, h = 8, 128
    im = bpy.data.images.new("glow-gradient", w, h, alpha=True)
    px = []
    for y in range(h):
        g = (1 - y / (h - 1)) ** 1.8
        px += [g, g, g, g] * w
    im.pixels.foreach_set(px)
    im.pack()
    return im


def glow_setup(m):
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tex = nt.nodes.get("grad") or nt.nodes.new("ShaderNodeTexImage")
    tex.name = "grad"
    tex.image = glow_gradient()
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], b.inputs["Alpha"])
    nt.links.new(tex.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 1.0
    b.inputs["Roughness"].default_value = 1.0
    m.surface_render_method = "BLENDED"


def layout(look=0):
    """The undamaged wall: rows of blocks as (x0, x1, z0, z1, row)."""
    rnd = random.Random(3 + 11 * look)
    blocks = []
    for r, (z0, z1) in enumerate([(0.0, 0.135), (0.135, 0.265), (0.265, None)]):
        x = -L / 2 - (0.0 if r % 2 == 0 else 0.12) - (0.05 if look == 1 else 0)
        while x < L / 2 - 0.02:
            w = rnd.uniform(0.42, 0.56) if look == 2 and r == 2 else rnd.uniform(0.22, 0.34) if look != 1 else rnd.uniform(0.17, 0.3)
            x0, x1 = max(x, -L / 2), min(x + w, L / 2)
            if x1 - x0 > 0.06:
                top = z1 if z1 else (0.415 if look == 2 else rnd.choice([0.40, 0.42, 0.405, 0.415]))
                blocks.append([x0, x1, z0, top, r])
            x += w
    return blocks


def build(name, stage, look=0):
    rnd = random.Random(10 + stage + 31 * look)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()
    STONE, GA, GB, MOSS = 0, 1, 2, 3

    def tile_uv(f, k):
        tc, tr = k % 4, (k // 4) % 4
        u0, u1 = (tc * 256 + 4) / S, ((tc + 1) * 256 - 4) / S
        v0, v1 = (tr * 128 + 4) / S, ((tr + 1) * 128 - 4) / S
        xs = [l.vert.co.x for l in f.loops]
        zs = [l.vert.co.z for l in f.loops]
        for l in f.loops:
            a = (l.vert.co.x - min(xs)) / max(max(xs) - min(xs), 1e-6)
            b = (l.vert.co.z - min(zs)) / max(max(zs) - min(zs), 1e-6)
            l[uv].uv = (u0 + (u1 - u0) * a, v0 + (v1 - v0) * b)

    def strip_uv(f, v0, v1):
        for l in f.loops:
            p = l.vert.co
            a = min(max((p.x + L / 2) / L, 0), 1)
            b = min(max(p.z / 0.45 + (p.y + 0.1) / 2, 0), 1)
            l[uv].uv = (0.02 + 0.96 * a, v0 + (v1 - v0) * b)

    def box(x0, x1, y0, y1, z0, z1, jit=0.0, tilt=0.0, shift=(0, 0, 0), spin=0.0, k=0, bottom=False):
        cx, cz = (x0 + x1) / 2, z0
        vs = []
        for z in (z0, z1):
            for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1)):
                j = lambda: rnd.uniform(-jit, jit)
                px, py, pz = x + j(), y + j() * 0.6, z + (j() if z == z1 else 0)
                # tilt about the block's base edge (X axis), spin about Z
                dy, dz = py, pz - cz
                py, pz = dy * math.cos(tilt) - dz * math.sin(tilt), cz + dy * math.sin(tilt) + dz * math.cos(tilt)
                dx, dy = px - cx, py
                px, py = cx + dx * math.cos(spin) - dy * math.sin(spin), dx * math.sin(spin) + dy * math.cos(spin)
                vs.append(bm.verts.new((px + shift[0], py + shift[1], pz + shift[2])))
        faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
        if not bottom:
            faces = faces[1:]
        out = []
        for i, idx in enumerate(faces):
            f = bm.faces.new([vs[n] for n in idx])
            f.material_index = STONE
            out.append(f)
        bm.normal_update()
        for f in out:
            if abs(f.normal.y) > 0.6:
                tile_uv(f, k + (f.normal.y > 0) * 7)
            else:
                strip_uv(f, 516 / S, 636 / S)
        return out

    blocks = layout(look)
    top_row = [b for b in blocks if b[4] == 2]
    top_row = top_row + top_row  # damage picks blocks by index; the long coping row of look -c has fewer
    mid_row = [b for b in blocks if b[4] == 1]
    removed, lowered, tilted = set(), {}, {}
    rubble = 0
    if stage == 1:
        lowered[id(top_row[1])] = 0.07
        tilted[id(top_row[3])] = (0.10, 0.012)
        tilted[id(blocks[1])] = (-0.06, -0.008)
        rubble = 4
    elif stage == 2:
        removed = {id(top_row[1]), id(top_row[2])}
        mid = mid_row
        lowered[id(mid[2])] = 0.06
        lowered[id(top_row[3])] = 0.10
        tilted[id(top_row[0])] = (0.18, 0.02)
        tilted[id(mid[0])] = (-0.10, -0.012)
        tilted[id(blocks[2])] = (0.07, 0.01)
        rubble = 9

    # mortar core, stepped down under missing or lowered top blocks
    for b in top_row[: len(top_row) // 2]:
        top = b[3] - 0.035
        if id(b) in removed:
            top = 0.24
        elif id(b) in lowered:
            top -= lowered[id(b)]
        for f in box(b[0] + 0.002, b[1] - 0.002, -T / 2 + 0.012, T / 2 - 0.012, 0.0, top):
            strip_uv(f, 648 / S, 696 / S)

    edges = []
    for i, (x0, x1, z0, z1, r) in enumerate(blocks):
        if id(blocks[i]) in removed:
            continue
        top = z1 - lowered.get(id(blocks[i]), 0)
        tilt, dy = tilted.get(id(blocks[i]), (0, 0))
        jit = 0.006 if stage == 0 else 0.012
        over = 0.014 if look == 2 and r == 2 else 0
        fs = box(x0 + GAP / 2, x1 - GAP / 2, -T / 2 - over + rnd.uniform(0, 0.006), T / 2 + over - rnd.uniform(0, 0.006), z0 + GAP / 2, top - (GAP / 2 if r < 2 else 0), jit=jit, tilt=tilt, shift=(0, dy, 0), k=i * 5)
        edges += [e for f in fs if f.normal.z > 0.9 for e in f.edges]

    # rubble: small chunks on the floor at the foot of the wall, both sides
    for n in range(rubble):
        s = rnd.uniform(0.03, 0.06) * (1.3 if stage == 2 else 1)
        x = rnd.uniform(-0.4, 0.4) if stage == 1 else rnd.uniform(-0.3, 0.15)
        side = -1 if n % 2 == 0 else 1
        y = side * (T / 2 + rnd.uniform(0.02, 0.09))
        box(x - s / 2, x + s / 2, y - s / 2, y + s / 2, 0.0, s * rnd.uniform(0.6, 1.0), jit=s * 0.15, spin=rnd.uniform(0, 3.14), k=n * 3)

    # moss: low tufts at the foot of the wall (looks -b and -c) and on the coping (-c)
    if look:
        spots = [(-0.38, -1, 0), (0.05, 1, 0), (0.33, -1, 0)] + ([(-0.2, 0, 1), (0.28, 0, 1)] if look == 2 else [])
        for x, side, on_top in spots:
            if on_top and any(id(b) in removed for b in top_row):
                continue
            res = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
            sx, sy, sz = rnd.uniform(0.05, 0.08), rnd.uniform(0.025, 0.035), rnd.uniform(0.014, 0.02)
            cy, cz = (side * (T / 2 + 0.01), 0.0) if not on_top else (rnd.uniform(-0.02, 0.02), 0.41)
            for v in res["verts"]:
                v.co.x, v.co.y, v.co.z = x + v.co.x * sx, cy + v.co.y * sy, cz + max(v.co.z, -0.3) * sz
            for f in {f for v in res["verts"] for f in v.link_faces}:
                f.material_index = MOSS
                for l in f.loops:
                    l[uv].uv = (0.5, 0.5)

    bmesh.ops.bevel(bm, geom=list(set(edges)), offset=0.012, offset_type="OFFSET", segments=1, profile=0.5, affect="EDGES", clamp_overlap=True)

    # glow: a strip along the base and a fading uplight panel on each side
    for side, mi in ((-1, GA), (1, GB)):
        y_out = side * (T / 2 + 0.012)
        x = L / 2 * 0.96
        strip = [bm.verts.new(p) for p in ((-x, 0, 0), (x, 0, 0), (x, y_out, 0), (-x, y_out, 0), (-x, 0, 0.018), (x, 0, 0.018), (x, y_out, 0.018), (-x, y_out, 0.018))]
        centre = sum((v.co for v in strip), strip[0].co * 0) / 8
        for idx in ((4, 5, 6, 7), (2, 3, 7, 6), (0, 3, 7, 4), (1, 2, 6, 5)):
            f = bm.faces.new([strip[n] for n in idx])
            f.material_index = mi
            f.normal_update()
            if f.normal.dot(f.calc_center_median() - centre) < 0:
                f.normal_flip()
            for l in f.loops:
                l[uv].uv = (0.5, 0.01)
        y_p = side * (T / 2 + 0.009)
        x = L / 2 * 0.97
        f = bm.faces.new([bm.verts.new(p) for p in ((-x, y_p, 0.0), (x, y_p, 0.0), (x, y_p, UP_H), (-x, y_p, UP_H))])
        f.material_index = mi
        f.normal_update()
        if f.normal.y * side < 0:
            f.normal_flip()
        for l in f.loops:
            l[uv].uv = (0.5 if l.vert.co.x < 0 else 0.6, l.vert.co.z / UP_H)

    bmesh.ops.recalc_face_normals(bm, faces=[f for f in bm.faces if f.material_index in (STONE, MOSS)])
    me = bpy.data.meshes.get(name) or bpy.data.meshes.new(name)
    # set the slots first: clearing materials afterwards would reset every face to slot 0
    me.materials.clear()
    for m in mats if look else mats[:3]:
        me.materials.append(m)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.get(name) or bpy.data.objects.new(name, me)
    ob.data = me
    col = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    if ob.name not in col.objects:
        for c in ob.users_collection:
            c.objects.unlink(ob)
        col.objects.link(ob)
    me.calc_loop_triangles()
    return len(me.loop_triangles)


def moss_setup(m):
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (0.09, 0.2, 0.05, 1)
    b.inputs["Roughness"].default_value = 0.95
    m.diffuse_color = (0.09, 0.2, 0.05, 1)


mats = [material("stone-trim", stone_setup), material("sector-glow-a", glow_setup), material("sector-glow-b", glow_setup), material("moss", moss_setup)]
# gltf-transform optimize merges identical materials, which would lose the "-b" name the client tints by;
# a different roughness (invisible on an emissive glow) keeps them distinct
mats[2].node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.99
old = bpy.data.materials.get("sector-glow")
if old and old.users == 0:
    bpy.data.materials.remove(old)
ONLY = globals().get("ONLY")
result = {name: build(name, st, lk) for name, (st, lk) in VARIANTS.items() if not ONLY or name in ONLY}
