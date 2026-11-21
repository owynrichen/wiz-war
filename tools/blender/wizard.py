# Wizard miniature: mesh, rig and every animation clip (docs/3d-style-guide.md, wizwar-model and
# wizwar-rig-animate skills). Run inside Blender; deterministic. Builds collection "wizard" with an armature
# "wizard-rig" and a skinned mesh "wizard". Blender axes: the wizard faces -Y (exports as glTF +Z), Z up,
# 1 unit = 1 board square, origin at the centre of the base on the floor.
#
# Materials: team (tinted by the client: base, robe trim, hat), robe, skin, beard, gold, eye.
# Every part is weighted rigidly to one bone (the robe blends between hips and spine), so poses stay clean.
# Poses below are written in armature axes (X = the wizard's left, -Y = forward, Z = up) and converted to
# each bone's local axes, so "x: 30" always means "tilt forward/back about the left-right axis".
import math

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

FPS = 30
NAME = "wizard"

# ---------------------------------------------------------------------------------------------- materials


def material(name, rgb, rough=0.75, metal=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    m.diffuse_color = (*rgb, 1)
    return m


def srgb(h):
    """'#rrggbb' to linear RGB (Blender colour sockets are linear)."""
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


MATS = [
    material("team", srgb("#e8e8e8"), 0.7),
    material("robe", srgb("#6d73a3"), 0.85),
    material("skin", srgb("#efbd93"), 0.7),
    material("beard", srgb("#ece8df"), 0.9),
    material("gold", srgb("#d6a23c"), 0.4, 1.0),
    material("eye", srgb("#1a1a1f"), 0.4),
]
TEAM, ROBE, SKIN, BEARD, GOLD, EYE = range(6)

# ------------------------------------------------------------------------------------------------- bones
# name: (head, tail, parent)
BONES = {
    "root": ((0, 0, 0), (0, 0, 0.06), None),
    "hips": ((0, 0, 0.16), (0, 0, 0.27), "root"),
    "spine": ((0, 0, 0.27), (0, 0, 0.40), "hips"),
    "head": ((0, 0, 0.40), (0, 0, 0.52), "spine"),
    "hat": ((0, 0, 0.53), (0, 0, 0.70), "head"),
}
for s, x in (("L", 1), ("R", -1)):
    BONES[f"upperarm.{s}"] = ((0.11 * x, 0, 0.38), (0.125 * x, 0, 0.285), "spine")
    BONES[f"forearm.{s}"] = ((0.125 * x, 0, 0.285), (0.13 * x, 0, 0.195), f"upperarm.{s}")
    BONES[f"hand.{s}"] = ((0.13 * x, 0, 0.195), (0.13 * x, 0, 0.15), f"forearm.{s}")
    BONES[f"foot.{s}"] = ((0.06 * x, -0.09, 0.06), (0.06 * x, -0.17, 0.04), "hips")
GROUPS = list(BONES)

# ------------------------------------------------------------------------------------------------- mesh

bm = bmesh.new()
deform = bm.verts.layers.deform.verify()


def weigh(verts, weights):
    for v in verts:
        w = weights(v.co) if callable(weights) else {weights: 1.0}
        for g, x in w.items():
            if x > 0:
                v[deform][GROUPS.index(g)] = x


def lathe(profile, segs, mat, weights, transform=Matrix.Identity(4), cap_top=True, cap_bottom=True, bend=None):
    """Surface of revolution about Z from [(radius, z)], then transformed. bend(z) -> (dx, dy) offsets rings."""
    rings = []
    for r, z in profile:
        dx, dy = bend(z) if bend else (0, 0)
        ring = []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            ring.append(bm.verts.new(transform @ Vector((r * math.cos(a) + dx, r * math.sin(a) + dy, z))))
        rings.append(ring)
    faces = []
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(segs):
            faces.append(bm.faces.new((r0[i], r0[(i + 1) % segs], r1[(i + 1) % segs], r1[i])))
    for ring, on in ((rings[0], cap_bottom), (rings[-1], cap_top)):
        if on and profile[rings.index(ring)][0] > 1e-4:
            faces.append(bm.faces.new(ring[::-1] if ring is rings[0] else ring))
    for f in faces:
        f.material_index = mat
    weigh({v for ring in rings for v in ring}, weights)
    return faces


def sphere(center, radius, mat, group, scale=(1, 1, 1), segs=12, rings=8):
    m = Matrix.Translation(center) @ Matrix.Diagonal((*scale, 1))
    r = bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius, matrix=m)
    for f in {f for v in r["verts"] for f in v.link_faces}:
        f.material_index = mat
    weigh(r["verts"], group)


def robe_weights(co):
    t = min(max((co.z - 0.2) / 0.12, 0), 1)
    return {"hips": 1 - t, "spine": t}


# base: a chunky round plinth, team coloured
lathe([(0.0, 0.0), (0.3, 0.0), (0.3, 0.032), (0.285, 0.045), (0.0, 0.045)], 28, TEAM, "root", cap_top=False, cap_bottom=False)
# robe: flared cone, trimmed in team colour at the hem
lathe([(0.175, 0.045), (0.178, 0.075)], 16, TEAM, "hips", cap_top=False, cap_bottom=True)
lathe([(0.17, 0.075), (0.155, 0.13), (0.135, 0.2), (0.115, 0.27), (0.1, 0.34), (0.085, 0.39), (0.045, 0.415), (0.0, 0.42)], 16, ROBE, robe_weights, cap_bottom=False)
# collar trim
lathe([(0.088, 0.375), (0.095, 0.392), (0.07, 0.405)], 16, TEAM, "spine", cap_top=False, cap_bottom=False)
# feet peeking out under the hem
for s, x in (("L", 1), ("R", -1)):
    sphere((0.06 * x, -0.14, 0.055), 0.04, ROBE, f"foot.{s}", scale=(0.8, 1.3, 0.55), segs=8, rings=6)
# arms: bell sleeves with team trim, hands
for s, x in (("L", 1), ("R", -1)):
    up = Matrix.Translation((0.11 * x, 0, 0.385))
    lathe([(0.032, 0.0), (0.04, -0.1)], 10, ROBE, f"upperarm.{s}", transform=up, cap_top=False, cap_bottom=False)
    fore = Matrix.Translation((0.125 * x, 0, 0.285))
    lathe([(0.04, 0.0), (0.05, -0.06), (0.062, -0.085)], 10, ROBE, f"forearm.{s}", transform=fore, cap_top=False, cap_bottom=False)
    lathe([(0.062, -0.085), (0.066, -0.098), (0.05, -0.1)], 10, TEAM, f"forearm.{s}", transform=fore, cap_top=False, cap_bottom=False)
    sphere((0.13 * x, -0.005, 0.175), 0.03, SKIN, f"hand.{s}", scale=(0.9, 1.0, 1.1), segs=8, rings=6)
# head: big and readable, with a nose, eyes and a long beard
sphere((0, 0, 0.475), 0.075, SKIN, "head", segs=14, rings=10)
sphere((0, -0.074, 0.468), 0.017, SKIN, "head", segs=8, rings=6)
for x in (0.028, -0.028):
    sphere((x, -0.064, 0.49), 0.011, EYE, "head", segs=6, rings=4)
beard = Matrix.Translation((0, -0.045, 0.455)) @ Matrix.Rotation(math.radians(200), 4, "X")
lathe([(0.0, -0.01), (0.062, 0.0), (0.05, 0.06), (0.03, 0.12), (0.0, 0.16)], 12, BEARD, "head", transform=beard, cap_top=False, cap_bottom=False)
# hat: a wide brim and a tall, slightly drooping cone, team coloured, with a gold band
lathe([(0.0, 0.525), (0.165, 0.52), (0.17, 0.535), (0.0, 0.545)], 20, TEAM, "hat", cap_top=False, cap_bottom=False)
lathe([(0.093, 0.54), (0.094, 0.575)], 16, GOLD, "hat", cap_top=False, cap_bottom=False)
lathe([(0.09, 0.545), (0.075, 0.6), (0.058, 0.66), (0.04, 0.72), (0.022, 0.77), (0.0, 0.81)], 16, TEAM, "hat",
      cap_bottom=False, bend=lambda z: (0, max(0, z - 0.62) ** 1.6 * 1.4))

bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
for f in bm.faces:
    f.smooth = True

# ------------------------------------------------------------------------------------------- objects

col = bpy.data.collections.get(NAME) or bpy.data.collections.new(NAME)
if col.name not in bpy.context.scene.collection.children:
    bpy.context.scene.collection.children.link(col)
for o in list(col.objects):
    bpy.data.objects.remove(o)

me = bpy.data.meshes.get(NAME) or bpy.data.meshes.new(NAME)
me.materials.clear()
for m in MATS:
    me.materials.append(m)
bm.to_mesh(me)
bm.free()
me.calc_loop_triangles()

arm_data = bpy.data.armatures.get(NAME + "-rig") or bpy.data.armatures.new(NAME + "-rig")
rig = bpy.data.objects.new(NAME + "-rig", arm_data)
col.objects.link(rig)
mesh = bpy.data.objects.new(NAME, me)
col.objects.link(mesh)
for g in GROUPS:
    mesh.vertex_groups.new(name=g)
mesh.parent = rig
mod = mesh.modifiers.new("rig", "ARMATURE")
mod.object = rig

bpy.context.view_layer.objects.active = rig
for o in bpy.context.view_layer.objects:
    o.select_set(o == rig)
bpy.ops.object.mode_set(mode="EDIT")
for b in list(arm_data.edit_bones):
    arm_data.edit_bones.remove(b)
for name, (h, t, parent) in BONES.items():
    eb = arm_data.edit_bones.new(name)
    eb.head, eb.tail, eb.roll = h, t, 0
    if parent:
        eb.parent = arm_data.edit_bones[parent]
bpy.ops.object.mode_set(mode="OBJECT")
for pb in rig.pose.bones:
    pb.rotation_mode = "QUATERNION"

# ---------------------------------------------------------------------------------------------- clips
# Each clip: (frames, loop, {frame: {bone: spec}}). spec keys: r = rotation in degrees about armature
# X (forward/back tilt; + tips an upright bone forward, a hanging arm backward), Y (sideways; + tips an
# upright bone toward the wizard's left, swings a hanging left arm inward), Z (turn; + turns left);
# l = offset in armature units; s = uniform scale. Unlisted bones are at rest.


def arms(x=0, y=0, fx=0, fy=0, side="LR"):
    """Both arms (mirrored sideways): upper-arm and forearm tilts."""
    out = {}
    for s, k in (("L", -1), ("R", 1)):
        if s in side:
            out[f"upperarm.{s}"] = {"r": (x, y * k, 0)}
            out[f"forearm.{s}"] = {"r": (fx, fy * k, 0)}
    return out


def merge(*ds):
    out = {}
    for d in ds:
        for k, v in d.items():
            out.setdefault(k, {}).update(v)
    return out


R = lambda **kw: kw  # noqa: E731

walk_a = lambda lean, swing, step, bob: merge(  # noqa: E731
    {"spine": R(r=(lean, 0, -4)), "hips": R(r=(0, 0, 4), l=(0, 0, 0)), "foot.L": R(l=(0, -step, 0)), "foot.R": R(l=(0, step, 0.025))},
    {"upperarm.L": R(r=(swing, 0, 0)), "upperarm.R": R(r=(-swing, 0, 0))},
)
walk_b = lambda lean, swing, step, bob: merge(  # noqa: E731
    {"spine": R(r=(lean, 0, 4)), "hips": R(r=(0, 0, -4)), "foot.L": R(l=(0, step, 0.025)), "foot.R": R(l=(0, -step, 0))},
    {"upperarm.L": R(r=(-swing, 0, 0)), "upperarm.R": R(r=(swing, 0, 0))},
)
walk_up = lambda lean, bob: {"spine": R(r=(lean, 0, 0)), "hips": R(l=(0, 0, bob))}  # noqa: E731


def walk(lean, swing, step, bob):
    a, b = walk_a(lean, swing, step, bob), walk_b(lean, swing, step, bob)
    return {0: a, 3: walk_up(lean, bob), 5: b, 8: walk_up(lean, bob), 10: a}


def spin(frames, start_scale, end_scale, turns, rise):
    """Whole body (hips) spinning and scaling, in quarter turns so quaternions don't take the short way."""
    keys = {}
    steps = max(1, int(turns * 4))
    for i in range(steps + 1):
        t = i / steps
        f = round(frames[0] + (frames[1] - frames[0]) * t)
        keys[f] = {"hips": R(r=(0, 0, 90 * i), s=start_scale + (end_scale - start_scale) * t, l=(0, 0, rise * t))}
    return keys


arms_up = arms(-165, 15)
CLIPS = {
    "idle": (60, True, {0: {}, 30: merge({"spine": R(r=(2, 0, 0)), "head": R(r=(-3, 0, 3)), "hat": R(r=(0, 0, 3)), "hips": R(l=(0, 0, -0.004))}, arms(-4)), 60: {}}),
    "walk": (10, True, walk(5, 18, 0.035, 0.012)),
    "walk-carrying": (10, True, walk(14, 9, 0.03, 0.008)),
    "knockback": (20, False, {0: {}, 4: merge({"spine": R(r=(-25, 0, 0)), "head": R(r=(-12, 0, 0)), "hips": R(l=(0, 0.08, 0))}, arms(25, -45)),
                              10: merge({"spine": R(r=(-10, 0, 0)), "hips": R(l=(0, 0.04, 0))}, arms(10, -20)), 20: {}}),
    "teleport-out": (24, False, {0: {}, 6: merge({"spine": R(r=(-6, 0, 0))}, arms_up), **{f: merge(v, arms_up) for f, v in spin((8, 24), 1.0, 0.03, 2, 0.15).items()}}),
    "teleport-in": (24, False, {**{f: merge(v, arms_up) for f, v in spin((0, 16), 0.03, 1.0, 2, 0.0).items()}, 0: merge(spin((0, 16), 0.03, 1, 2, 0)[0], arms_up), 24: {}}),
    "portal": (24, False, {0: {}, 8: merge({"spine": R(r=(18, 0, 0)), "hips": R(l=(0, -0.06, 0))}, arms(-70)),
                           16: merge({"spine": R(r=(20, 0, 0)), "hips": R(l=(0, -0.2, 0.02), s=0.25)}, arms(-90)), 17: {"hips": R(s=0.25)}, 24: {}}),
    "punch": (20, False, {0: {}, 6: merge({"spine": R(r=(0, 0, -18))}, arms(30, 0, -40, side="R"), arms(-20, 0, -60, side="L")),
                          10: merge({"spine": R(r=(10, 0, 22))}, arms(-95, 0, 0, side="R"), arms(10, side="L")), 14: merge({"spine": R(r=(8, 0, 18))}, arms(-90, side="R")), 20: {}}),
    "weapon-attack": (24, False, {0: {}, 7: merge({"spine": R(r=(-10, 0, -10))}, arms(-170, 0, -20, side="R")), 12: merge({"spine": R(r=(18, 0, 10))}, arms(-45, 0, 0, side="R")),
                                  16: merge({"spine": R(r=(14, 0, 8))}, arms(-40, side="R")), 24: {}}),
    "kick": (20, False, {0: {}, 6: {"spine": R(r=(-8, 0, 0)), "foot.R": R(l=(0, 0.03, 0.03))}, 10: {"spine": R(r=(-14, 0, 0)), "foot.R": R(l=(0, -0.08, 0.07))}, 14: {"spine": R(r=(-8, 0, 0)), "foot.R": R(l=(0, -0.06, 0.04))}, 20: {}}),
    "throw": (24, False, {0: {}, 8: merge({"spine": R(r=(-12, 0, -22))}, arms(70, 0, -50, side="R")), 13: merge({"spine": R(r=(12, 0, 16))}, arms(-120, 0, 0, side="R")),
                          17: merge({"spine": R(r=(10, 0, 12))}, arms(-80, side="R")), 24: {}}),
    "block": (20, False, {0: {}, 6: merge({"spine": R(r=(-6, 0, 0)), "head": R(r=(10, 0, 0))}, arms(-80, -25, -60, -20)), 14: merge({"spine": R(r=(-6, 0, 0)), "head": R(r=(10, 0, 0))}, arms(-80, -25, -60, -20)), 20: {}}),
    "evade": (20, False, {0: {}, 6: merge({"spine": R(r=(0, -25, 0)), "hips": R(l=(-0.08, 0, -0.01)), "head": R(r=(0, 10, 0))}, arms(0, -40, side="L")),
                          13: merge({"spine": R(r=(0, -22, 0)), "hips": R(l=(-0.07, 0, -0.01))}, arms(0, -35, side="L")), 20: {}}),
    "cast": (24, False, {0: {}, 8: merge({"spine": R(r=(-8, 0, 0)), "head": R(r=(-12, 0, 0))}, arms(-125, -20, -20)), 14: merge({"spine": R(r=(12, 0, 0)), "head": R(r=(4, 0, 0))}, arms(-85, -5)),
                         18: merge({"spine": R(r=(10, 0, 0))}, arms(-80)), 24: {}}),
    "cast-target": (24, False, {0: {}, 8: merge({"spine": R(r=(0, 0, -12))}, arms(-35, 0, -70, side="R")), 13: merge({"spine": R(r=(8, 0, 10)), "head": R(r=(5, 0, 0))}, arms(-92, 0, 0, side="R"), arms(15, -10, side="L")),
                                20: merge({"spine": R(r=(8, 0, 10))}, arms(-90, side="R")), 24: {}}),
    "counterspell": (24, False, {0: {}, 6: merge({"spine": R(r=(-8, 0, 0)), "head": R(r=(-8, 0, 0))}, arms(-95, 0, -30, side="L"), arms(-40, -30, side="R")),
                                 10: merge({"spine": R(r=(-8, 0, 5))}, arms(-95, 8, -30, side="L"), arms(-40, -30, side="R")), 14: merge({"spine": R(r=(-8, 0, -5))}, arms(-95, -8, -30, side="L"), arms(-40, -30, side="R")),
                                 18: merge({"spine": R(r=(-8, 0, 0))}, arms(-95, 0, -30, side="L"), arms(-40, -30, side="R")), 24: {}}),
    "dispel": (24, False, {0: {}, 6: merge({"spine": R(r=(4, 0, -28))}, arms(-90, 0, 0, side="R")), 16: merge({"spine": R(r=(4, 0, 30))}, arms(-90, 0, 0, side="R")), 24: {}}),
    "boost": (24, False, {0: {}, 8: merge({"spine": R(r=(-10, 0, 0)), "hips": R(l=(0, 0, 0.03)), "head": R(r=(-15, 0, 0))}, arms(-170, -10)),
                          14: merge({"spine": R(r=(-6, 0, 0)), "hips": R(l=(0, 0, 0.01))}, arms(-20, -80)), 24: {}}),
    "maintain": (48, True, {0: merge({"head": R(r=(-4, 0, 0))}, arms(-100, 0, -30, side="R")), 24: merge({"spine": R(r=(2, 0, 3)), "head": R(r=(-6, 0, 0))}, arms(-105, 5, -25, side="R")),
                            48: merge({"head": R(r=(-4, 0, 0))}, arms(-100, 0, -30, side="R"))}),
    "open-door": (24, False, {0: {}, 8: merge({"spine": R(r=(12, 0, 0))}, arms(-75, 0, 0, side="R")), 14: merge({"spine": R(r=(14, 0, -10)), "hips": R(l=(0, -0.03, 0))}, arms(-80, -25, 0, side="R")), 24: {}}),
    "close-door": (24, False, {0: {}, 8: merge({"spine": R(r=(6, 0, 25))}, arms(-60, -50, 0, side="R")), 14: merge({"spine": R(r=(10, 0, -10))}, arms(-75, 10, 0, side="R")), 24: {}}),
    "hold-door": (40, True, {0: merge({"spine": R(r=(10, 0, 0))}, arms(-82, 0, -10, side="R")), 20: merge({"spine": R(r=(12, 0, 2)), "hips": R(l=(0, 0, -0.004))}, arms(-80, 0, -14, side="R")),
                             40: merge({"spine": R(r=(10, 0, 0))}, arms(-82, 0, -10, side="R"))}),
    "pick-up": (24, False, {0: {}, 10: merge({"spine": R(r=(45, 0, 0)), "head": R(r=(10, 0, 0)), "hips": R(l=(0, 0, -0.03))}, arms(-55, 0, -20)), 15: merge({"spine": R(r=(42, 0, 0)), "hips": R(l=(0, 0, -0.03))}, arms(-60, 0, -40)), 24: {}}),
    "drop": (20, False, {0: {}, 6: merge({"spine": R(r=(10, 0, 0))}, arms(-60, 0, -40, side="R")), 10: merge({"spine": R(r=(12, 0, 0))}, arms(-35, 0, 0, side="R")), 20: {}}),
    "use-item": (24, False, {0: {}, 8: merge({"head": R(r=(10, 0, 0))}, arms(-70, 0, -75, side="R")), 16: merge({"head": R(r=(12, 0, 0))}, arms(-75, 0, -80, side="R")), 24: {}}),
    "read": (24, False, {0: {}, 8: merge({"head": R(r=(25, 0, 0)), "spine": R(r=(6, 0, 0))}, arms(-50, -15, -40)), 16: merge({"head": R(r=(25, 0, 5)), "spine": R(r=(6, 0, 0))}, arms(-50, -15, -40)), 24: {}}),
    "hit": (20, False, {0: {}, 3: merge({"spine": R(r=(-18, 0, 0)), "head": R(r=(-15, 0, 0)), "hips": R(l=(0, 0.03, 0))}, arms(10, -20)), 10: merge({"spine": R(r=(-6, 0, 0))}, arms(4, -6)), 20: {}}),
    "hit-heavy": (27, False, {0: {}, 4: merge({"spine": R(r=(-35, 0, 0)), "head": R(r=(-25, 0, 0)), "hips": R(l=(0, 0.07, -0.02))}, arms(20, -50)), 12: merge({"spine": R(r=(-15, 0, 0)), "hips": R(l=(0, 0.04, -0.01))}, arms(8, -20)), 27: {}}),
    "stunned": (48, True, {0: merge({"spine": R(r=(10, 0, 0)), "head": R(r=(8, 0, 10)), "hat": R(r=(0, 10, 0))}, arms(0, -8)),
                           12: merge({"spine": R(r=(10, 6, 0)), "head": R(r=(8, 12, 0)), "hat": R(r=(8, 0, 0))}, arms(0, -8)),
                           24: merge({"spine": R(r=(10, 0, 0)), "head": R(r=(8, 0, -10)), "hat": R(r=(0, -10, 0))}, arms(0, -8)),
                           36: merge({"spine": R(r=(10, -6, 0)), "head": R(r=(8, -12, 0)), "hat": R(r=(-8, 0, 0))}, arms(0, -8)),
                           48: merge({"spine": R(r=(10, 0, 0)), "head": R(r=(8, 0, 10)), "hat": R(r=(0, 10, 0))}, arms(0, -8))}),
    "heal": (24, False, {0: {}, 8: merge({"head": R(r=(-15, 0, 0)), "hips": R(l=(0, 0, 0.02))}, arms(-55, 30, -70, 30)), 16: merge({"head": R(r=(-18, 0, 0)), "hips": R(l=(0, 0, 0.025))}, arms(-55, 30, -70, 30)), 24: {}}),
    "transform-in": (24, False, {**spin((0, 18), 0.2, 1.0, 1.5, 0.0), 24: {}}),
    "transform-out": (24, False, {0: {}, **{f + 6: v for f, v in spin((0, 18), 1.0, 0.2, 1.5, 0.0).items()}}),
    "death": (66, False, {0: {}, 8: merge({"spine": R(r=(-15, 0, 0)), "head": R(r=(-10, 0, 0))}, arms(15, -20)), 20: merge({"spine": R(r=(22, 0, 0)), "hips": R(l=(0, 0, -0.04))}, arms(-20, -10)),
                          40: merge({"hips": R(r=(-82, 0, 0), l=(0, 0.06, 0.0)), "head": R(r=(-10, 0, 0)), "hat": R(r=(-25, 0, 0))}, arms(-60, -40)),
                          48: merge({"hips": R(r=(-76, 0, 0), l=(0, 0.06, 0.01)), "head": R(r=(-10, 0, 0)), "hat": R(r=(-25, 0, 0))}, arms(-60, -40)),
                          56: merge({"hips": R(r=(-82, 0, 0), l=(0, 0.06, 0.0)), "head": R(r=(-12, 0, 8)), "hat": R(r=(-30, 0, 0))}, arms(-60, -45)),
                          66: merge({"hips": R(r=(-82, 0, 0), l=(0, 0.06, 0.0)), "head": R(r=(-12, 0, 8)), "hat": R(r=(-30, 0, 0))}, arms(-60, -45))}),
    "victory": (48, False, {0: {}, 10: merge({"hips": R(l=(0, 0, 0.05)), "head": R(r=(-12, 0, 0))}, arms(-165, 20)), 16: merge({"hips": R(l=(0, 0, 0.0))}, arms(-160, 25)),
                            24: merge({"hips": R(l=(0, 0, 0.05)), "head": R(r=(-12, 0, 0))}, arms(-165, 20)), 32: merge({"hips": R(l=(0, 0, 0.0))}, arms(-160, 25)), 48: {}}),
}


def apply(pb, spec):
    B = pb.bone.matrix_local.to_3x3()
    Bi = B.inverted()
    r = spec.get("r", (0, 0, 0))
    pb.rotation_quaternion = (Bi @ Euler([math.radians(a) for a in r], "XYZ").to_matrix() @ B).to_quaternion()
    pb.location = Bi @ Vector(spec.get("l", (0, 0, 0)))
    s = spec.get("s", 1.0)
    pb.scale = (s, s, s)


rig.animation_data_create()
for t in list(rig.animation_data.nla_tracks):
    rig.animation_data.nla_tracks.remove(t)
for name, (frames, loop, keys) in CLIPS.items():
    old = bpy.data.actions.get(name)
    if old:
        bpy.data.actions.remove(old)
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    rig.animation_data.action = act
    prev_q = {}
    for f in sorted(keys):
        pose = keys[f]
        for pb in rig.pose.bones:
            apply(pb, pose.get(pb.name, {}))
            q = pb.rotation_quaternion
            # keep neighbouring keys in the same hemisphere so interpolation takes the short way
            if pb.name in prev_q and prev_q[pb.name].dot(q) < 0:
                pb.rotation_quaternion = -q
            prev_q[pb.name] = pb.rotation_quaternion.copy()
            for path in ("rotation_quaternion", "location", "scale"):
                pb.keyframe_insert(path, frame=f)
    act.frame_range = (0, frames)
    act.use_frame_range = True
    rig.animation_data.action = None
    track = rig.animation_data.nla_tracks.new()
    track.name = name
    track.strips.new(name, 0, act)
    track.mute = True
for pb in rig.pose.bones:
    apply(pb, {})

bpy.context.scene.render.fps = FPS
result = {"tris": len(me.loop_triangles), "bones": len(BONES), "clips": len(CLIPS), "verts": len(me.vertices)}
