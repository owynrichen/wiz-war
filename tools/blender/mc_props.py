# Malefic Curses board props (wiz-war-pjh.1.18): Boneyard (Necromancy; blocks line of sight, a crack destroys it),
# Skull Servant (Necromancy; its owner casts line-of-sight spells from it) and one square of Prismatic Mist (Chaos;
# drawn on each square of the mist). Chunky, hand-made shapes that read from above (the 2D board draws them
# top-down). Origin at the centre of the square, floor level, facing -Y. Each is its own collection named with its
# manifest id and exports to export/models/<id>.glb; source/mc-props.blend. Run in Blender with SHARE set.
import math
import os
import random

import bpy
from mathutils import Euler, Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
OUT = f"{SHARE}/export/models"
os.makedirs(OUT, exist_ok=True)
IDS = ("boneyard", "skull-servant", "prismatic-mist")


def srgb(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def material(name, colour, rough=0.85, emit=0.0, alpha=1.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*srgb(colour), 1)
    b.inputs["Roughness"].default_value = rough
    if emit:
        b.inputs["Emission Color"].default_value = (*srgb(colour), 1)
        b.inputs["Emission Strength"].default_value = emit
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
        for attr, value in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
            if hasattr(m, attr):
                try:
                    setattr(m, attr, value)
                except Exception:
                    pass
    return m


def add(col, op, mat, loc, rot=(0, 0, 0), scale=(1, 1, 1), name="part", smooth=True, **kw):
    op(location=loc, rotation=rot, **kw)
    o = bpy.context.view_layer.objects.active
    o.name = name
    o.scale = scale
    o.data.materials.append(mat)
    if smooth:
        bpy.ops.object.shade_smooth()
    for c in o.users_collection:
        c.objects.unlink(o)
    col.objects.link(o)
    return o


def bone(col, mat, a, b, r=0.018):
    a, b = Vector(a), Vector(b)
    d = b - a
    rot = d.to_track_quat("Z", "Y").to_euler()
    add(col, bpy.ops.mesh.primitive_cylinder_add, mat, tuple((a + b) / 2), tuple(rot), name="bone", vertices=5, radius=r, depth=d.length)
    for end in (a, b):
        for s in (-1, 1):
            side = Vector((0, 0, 1)).cross(d).normalized() if abs(d.z) < 0.99 * d.length else Vector((1, 0, 0))
            add(col, bpy.ops.mesh.primitive_uv_sphere_add, mat, tuple(end + side * r * 0.9 * s), name="knob", segments=5, ring_count=3, radius=r * 1.25)


def skull(col, bonem, dark, at, size=1.0, turn=0.0, eyes=None):
    at = Vector(at)
    rz = Euler((0, 0, math.radians(turn))).to_matrix()
    def p(x, y, z):
        return tuple(at + rz @ (Vector((x, y, z)) * size))
    add(col, bpy.ops.mesh.primitive_uv_sphere_add, bonem, p(0, 0, 0.06), (0, 0, math.radians(turn)), (size, size * 1.1, size * 0.95), "skull", segments=12, ring_count=7, radius=0.075)
    add(col, bpy.ops.mesh.primitive_cube_add, bonem, p(0, -0.05, -0.005), (0, 0, math.radians(turn)), (0.045 * size, 0.035 * size, 0.03 * size), "jaw", smooth=False, size=1.0)
    for s in (-1, 1):
        add(col, bpy.ops.mesh.primitive_uv_sphere_add, dark, p(0.03 * s, -0.062, 0.065), name="socket", segments=6, ring_count=4, radius=0.022 * size)
        if eyes:
            add(col, bpy.ops.mesh.primitive_uv_sphere_add, eyes, p(0.03 * s, -0.072, 0.065), name="eye", segments=8, ring_count=5, radius=0.012 * size)
    add(col, bpy.ops.mesh.primitive_cone_add, dark, p(0, -0.075, 0.035), (math.radians(-90), 0, math.radians(turn)), name="nose", vertices=3, radius1=0.012 * size, depth=0.02 * size)


def boneyard(col):
    rnd = random.Random(13)
    bonem = material("bone", "#e8dcc0", 0.8)
    dark = material("bone-dark", "#2a2420", 0.9)
    dirt = material("grave-dirt", "#4a3b2e", 1.0)
    stone = material("grave-stone", "#7c7a80", 0.95)
    moss = material("grave-moss", "#4f6b3a", 1.0)
    # a low mound of earth
    add(col, bpy.ops.mesh.primitive_uv_sphere_add, dirt, (0, 0, -0.02), scale=(1, 0.95, 0.28), name="mound", segments=16, ring_count=8, radius=0.4)
    # crooked little gravestones at the back (tall enough to block sight)
    for x, y, h, t in ((-0.2, 0.18, 0.38, 8), (0.16, 0.22, 0.3, -12), (0.02, 0.3, 0.44, 3)):
        rot = Euler((math.radians(rnd.uniform(-8, 8)), math.radians(t), math.radians(rnd.uniform(-15, 15))))
        # the slab, h tall, with its rounded top sitting on it (turned and tilted with it)
        base = Vector((x, y, -0.02))
        add(col, bpy.ops.mesh.primitive_cube_add, stone, tuple(base + rot.to_matrix() @ Vector((0, 0, h / 2))), tuple(rot), (0.14, 0.05, h), "stone", smooth=False, size=1.0)
        top = rot.to_matrix() @ Euler((math.radians(90), 0, 0)).to_matrix()
        add(col, bpy.ops.mesh.primitive_cylinder_add, stone, tuple(base + rot.to_matrix() @ Vector((0, 0, h))), tuple(top.to_euler()), (1, 1, 1), "stone-top", vertices=10, radius=0.07, depth=0.05)
        add(col, bpy.ops.mesh.primitive_uv_sphere_add, moss, (x + 0.03, y - 0.02, 0.04), scale=(1, 1, 0.4), name="moss", segments=6, ring_count=4, radius=0.05)
    # a heap of bones and skulls at the front
    for _ in range(7):
        c = Vector((rnd.uniform(-0.25, 0.25), rnd.uniform(-0.25, 0.08), rnd.uniform(0.06, 0.14)))
        a = rnd.uniform(0, math.pi)
        d = Vector((math.cos(a), math.sin(a), rnd.uniform(-0.3, 0.3))).normalized() * rnd.uniform(0.09, 0.14)
        bone(col, bonem, c - d, c + d)
    skull(col, bonem, dark, (-0.08, -0.16, 0.08), 1.0, -15)
    skull(col, bonem, dark, (0.17, -0.06, 0.1), 0.8, 25)
    # a ribcage arching out of the dirt
    for i in range(4):
        y = -0.02 + i * 0.05
        bpy.ops.mesh.primitive_torus_add(major_radius=0.08 - i * 0.008, minor_radius=0.012, location=(-0.22, y, 0.05), rotation=(math.radians(90), 0, 0), major_segments=10, minor_segments=4)
        o = bpy.context.view_layer.objects.active
        o.data.materials.append(bonem)
        for c in o.users_collection:
            c.objects.unlink(o)
        col.objects.link(o)


def skull_servant(col):
    bonem = material("bone", "#e8dcc0", 0.8)
    dark = material("bone-dark", "#2a2420", 0.9)
    eyes = material("servant-eyes", "#7dff9e", 0.4, 6.0)
    team = material("team", "#e8e4dc", 0.6)
    # a skull hovering at about knee height over a ring of witchfire in its owner's colour
    skull(col, bonem, dark, (0, 0, 0.3), 1.9, 0, eyes)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.17, minor_radius=0.02, location=(0, 0, 0.01), major_segments=24, minor_segments=6)
    o = bpy.context.view_layer.objects.active
    o.data.materials.append(team)
    for c in o.users_collection:
        c.objects.unlink(o)
    col.objects.link(o)
    for k in range(8):  # little flames on the ring
        a = k * math.pi / 4
        add(col, bpy.ops.mesh.primitive_cone_add, team, (0.17 * math.cos(a), 0.17 * math.sin(a), 0.05), name="flame", vertices=6, radius1=0.03, depth=0.09)
    # wisps trailing under the jaw
    for k, (x, z) in enumerate(((0, 0.2), (0.03, 0.14), (-0.02, 0.09))):
        add(col, bpy.ops.mesh.primitive_uv_sphere_add, eyes, (x, 0.02, z), scale=(1, 1, 1.4), name="wisp", segments=8, ring_count=5, radius=0.025 - k * 0.005)


def prismatic_mist(col):
    rnd = random.Random(5)
    colours = ("#ff9ad5", "#9ad8ff", "#fff09a", "#b6ff9a", "#d0a8ff", "#ffc39a")
    mats = [material(f"mist-{i}", c, 0.3, 0.6, 0.55) for i, c in enumerate(colours)]
    for i in range(11):
        a = i * 2.4
        r = 0.08 + 0.2 * ((i * 0.37) % 1)
        add(col, bpy.ops.mesh.primitive_uv_sphere_add, mats[i % len(mats)], (r * math.cos(a), r * math.sin(a), 0.12 + rnd.uniform(0, 0.16)), scale=(1, 1, 0.7), name="puff", segments=12, ring_count=7, radius=rnd.uniform(0.13, 0.19))


def export(col):
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        o.select_set(o.name in col.objects)
    path = f"{OUT}/{col.name}.glb"
    bpy.ops.export_scene.gltf(filepath=path, use_selection=True, export_format="GLB", export_apply=True, export_yup=True)
    return path


for c in list(bpy.data.collections):
    if c.name in IDS:
        for o in list(c.objects):
            bpy.data.objects.remove(o)
        bpy.data.collections.remove(c)
cols = []
for cid, fn in zip(IDS, (boneyard, skull_servant, prismatic_mist)):
    col = bpy.data.collections.new(cid)
    bpy.context.scene.collection.children.link(col)
    fn(col)
    cols.append(col)
result = {}
for col in cols:
    result[col.name] = export(col)
    result[col.name + "-tris"] = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in col.objects if o.type == "MESH")
for i, col in enumerate(cols):  # side by side for review
    for o in col.objects:
        o.location.x += (i - 1) * 1.2
if globals().get("SAVE", True):
    bpy.ops.wm.save_as_mainfile(filepath=f"{SHARE}/source/mc-props.blend")
