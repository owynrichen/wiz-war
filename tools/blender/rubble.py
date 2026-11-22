# Rubble model: what's left where a printed wall was destroyed (docs/3d-style-guide.md, wizwar-model skill).
# Run inside Blender with the trim sheet available (source/trim-stone-wood.png, from trim_sheet.py).
# Deterministic. Blender axes: along X (the old wall's line), -Y the front (glTF +Z), Z up, origin on the
# floor at the centre of the edge. The edge is open now, so everything stays low (under the old wall's
# bottom course): a few broken stumps of that course, whole blocks fallen to both sides, small chunks.
#
# Materials:
#   stone-trim  the shared trim sheet, same stone as the printed walls (tools/blender/wall.py)
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
S = 1024.0
NAME = "rubble"
L, T = 1.12, 0.12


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


def build():
    rnd = random.Random(17)
    bm = bmesh.new()
    uv = bm.loops.layers.uv.verify()

    def block(size, at, jit, k, broken_top=False, bottom=False):
        """A stone block built in its own frame (so its faces map to stone tiles by local axes), then placed
        by the matrix `at`. broken_top drops the top corners unevenly, like a sheared course."""
        sx, sy, sz = size
        j = lambda: rnd.uniform(-jit, jit)  # noqa: E731
        local = []
        for z in (0, sz):
            for x, y in ((-sx / 2, -sy / 2), (sx / 2, -sy / 2), (sx / 2, sy / 2), (-sx / 2, sy / 2)):
                dz = (rnd.uniform(-0.45, 0) * sz if broken_top and z else 0) + (j() if z else 0)
                local.append(Vector((x + j(), y + j(), z + dz)))
        vs = [bm.verts.new(at @ p) for p in local]
        idx = [(4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)] + ([(0, 3, 2, 1)] if bottom else [])
        for n, face in enumerate(idx):
            f = bm.faces.new([vs[i] for i in face])
            f.material_index = 0
            lp = [local[i] for i in face]
            # local axes of this face: tops use x/y, the long faces x/z, the ends y/z
            if n == 0 or n == 5:
                ax = (0, 1)
            elif n in (1, 3):
                ax = (0, 2)
            else:
                ax = (1, 2)
            a = [p[ax[0]] for p in lp]
            b = [p[ax[1]] for p in lp]
            if n == 0:  # top: worn edge strip
                box = (8, 516, 1008, 120)
            else:
                tc, tr = (k + n) % 4, ((k + n) // 4) % 4
                box = (tc * 256 + 4, tr * 128 + 4, 248, 120)
            for l, p in zip(f.loops, lp):
                ua = (p[ax[0]] - min(a)) / max(max(a) - min(a), 1e-6)
                vb = (p[ax[1]] - min(b)) / max(max(b) - min(b), 1e-6)
                l[uv].uv = ((box[0] + box[2] * ua) / S, (box[1] + box[3] * vb) / S)

    def place(x, y, spin=0.0, tilt=(0.0, 0.0), z=0.0):
        return Matrix.Translation((x, y, z)) @ Matrix.Rotation(spin, 4, "Z") @ Matrix.Rotation(tilt[0], 4, "X") @ Matrix.Rotation(tilt[1], 4, "Y")

    # stumps of the bottom course, still roughly in line, broken off at uneven heights
    x = -L / 2 + 0.02
    k = 0
    while x < L / 2 - 0.08:
        w = rnd.uniform(0.2, 0.3)
        if rnd.random() < 0.75:
            h = rnd.uniform(0.04, 0.1)
            block((min(w, L / 2 - x) - 0.01, T * rnd.uniform(0.85, 1.0), h), place(x + w / 2, rnd.uniform(-0.01, 0.01), rnd.uniform(-0.06, 0.06)), 0.004, k, broken_top=True)
        x += w
        k += 3
    # whole blocks fallen to both sides, lying at angles; one propped on another
    for i in range(5):
        side = -1 if i % 2 == 0 else 1
        w = rnd.uniform(0.18, 0.28)
        cx = -0.4 + i * 0.2 + rnd.uniform(-0.05, 0.05)
        cy = side * rnd.uniform(0.13, 0.22)
        tilt = (side * rnd.uniform(0.1, 0.35), rnd.uniform(-0.15, 0.15))
        block((w, 0.12, 0.11), place(cx, cy, rnd.uniform(-0.5, 0.5), tilt, z=-0.01), 0.004, 20 + i * 3)
    # small chunks scattered round the line
    for i in range(9):
        side = -1 if i % 2 == 0 else 1
        sz = rnd.uniform(0.035, 0.06)
        block((sz, sz * rnd.uniform(0.7, 1.1), sz * rnd.uniform(0.5, 0.8)), place(rnd.uniform(-0.5, 0.5), side * rnd.uniform(0.02, 0.3), rnd.uniform(0, 3.1), (rnd.uniform(-0.4, 0.4), rnd.uniform(-0.4, 0.4))), sz * 0.15, 40 + i)

    bm.normal_update()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.get(NAME) or bpy.data.meshes.new(NAME)
    me.materials.clear()  # slots before to_mesh: clearing afterwards resets every face to slot 0
    me.materials.append(stone)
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


stone = stone_material()
result = {NAME: build()}
