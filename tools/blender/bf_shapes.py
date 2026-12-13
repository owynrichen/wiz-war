# Totem and Draconic, stage 2 shapes (Owyn 2026-12-13: wings grow from the body as one mesh, the Drake neck is one
# continuous form; more detail while trimming to ~2k spirits, <=6k Totem Spirit and Drake). From the blockouts
# (Bestial Forces, wiz-war-pjh.1.23 and pjh.1.24): stage 1 of blockout -> shapes ->
# texture -> animation, each approved by Owyn. Per his Mythology notes, even the blockouts are connected pieces (each
# body voxel-merged into one mesh, whole limbs), no stacks of spheres. Uses the helpers in mythology_models.py.
#   spirit-<animal>  the six Totem spirits, board objects one square across: a carved wooden totem stake with the
#                    animal's spirit perched on it, translucent in its spirit colour; a team-coloured band on the stake
#   creature-totem-spirit  the Totem Spirit creature: a walking carved totem (bear, owl and raven faces stacked) with
#                    whole arms and hands, stubby legs and thunderbird wings
#   creature-drake   the Drake: a small four-legged dragon with membrane wings, horns, a long tail, clawed feet
# Renders to review/art/totem/blockout/ and review/art/draconic/blockout/, saves source/bf-shapes.blend.
import math
import os

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
_M = open(f"{SHARE}/scripts/mythology_models.py").read()
exec(_M[: _M.index("\ndef grendel(x):")], globals())  # Kit, mat, eyes, hand, merge, garment, tris, wizard_ref ...
V = Vector


def wizard_ref(x):
    """The game's wizard, for scale (look: pointed hat, long robe, staff)."""
    with bpy.data.libraries.load(f"{SHARE}/source/wizard.blend", link=False) as (src, dst):
        dst.collections = ["wizard"]
    col = dst.collections[0]
    col.name = "ref-wizard"
    bpy.context.scene.collection.children.link(col)
    keep = {"head", "hands", "boots", "body-male", "hat-pointed", "robe-long", "prop-staff", "base"}
    for o in [o for o in col.all_objects if o is not None]:
        if o.type == "MESH":
            o.hide_render = o.hide_viewport = o.name.split(".")[0] not in keep
        if o.parent is None:
            o.location.x += x
    return col


TEAM = mat("team", "#c0392b", 0.6)
WOOD, WOOD_D = mat("bf-wood", "#7a5232", 0.85), mat("bf-wood-dark", "#4a2f1a", 0.9)
SPIRIT = {"bear": "#c98a4a", "cat": "#c87ce0", "owl": "#e8d27a", "raven": "#5a6cff", "serpent": "#5fd17a", "wolf": "#8fd0ff"}


def spirit_mat(animal):
    m = mat(f"spirit-{animal}", SPIRIT[animal], 0.4, 0.8)
    m.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = 0.8
    for a, v in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
        try:
            setattr(m, a, v)
        except Exception:
            pass
    return m


def tube(k, name, m, pts, r0, r1, bevel=1.0):
    """A tapered swept tube through pts (a curve converted to a mesh), offset by the kit's x."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions, cu.bevel_depth, cu.bevel_resolution = "3D", bevel, 3
    sp = cu.splines.new("NURBS")
    sp.points.add(len(pts) - 1)
    for i, (p, cp) in enumerate(zip(pts, sp.points)):
        t = i / (len(pts) - 1)
        cp.co = (*p, 1.0)
        cp.radius = r0 + (r1 - r0) * t
    sp.use_endpoint_u, sp.order_u = True, min(4, len(pts))
    ob = bpy.data.objects.new(name, cu)
    ob.location.x = k.x
    k.col.objects.link(ob)
    ob.data.materials.append(m)
    select_only([ob], ob)
    bpy.ops.object.convert(target="MESH")
    return bpy.context.view_layer.objects.active


def membrane(k, name, m, root, tips, sag=0.25, thick=0.006):
    """A wing membrane: a fan of faces from a root point through finger tips, the trailing edge scalloped between
    them (sagging toward the root), given a little thickness."""
    bm = bmesh.new()
    r = bm.verts.new(V(root) + V((k.x, 0, 0)))
    edge = []
    for i, t in enumerate(tips):
        edge.append(bm.verts.new(V(t) + V((k.x, 0, 0))))
        if i < len(tips) - 1:
            mid = (V(t) + V(tips[i + 1])) / 2
            edge.append(bm.verts.new(mid.lerp(V(root), sag) + V((k.x, 0, 0))))
    for a, b in zip(edge, edge[1:]):
        bm.faces.new((r, a, b))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    k.col.objects.link(ob)
    ob.data.materials.append(m)
    sol = ob.modifiers.new("thick", "SOLIDIFY")
    sol.thickness = thick
    sub = ob.modifiers.new("soft", "SUBSURF")
    sub.levels = 1
    apply_all(ob)
    return ob


def stake(k, h=0.2):
    """The carved totem stake the spirits sit on: a squared post with notched rings, a team band and a base."""
    k.cone("stake", WOOD, (0, 0, 0.02), 0.2, 0.18, 0.04, segs=8)
    k.cone("stake", WOOD, (0, 0, 0.04 + h / 2), 0.11, 0.09, h, segs=8)
    for z in (0.07, 0.12):
        k.torus("stake", WOOD, (0, 0, z), 0.1, 0.012)
    for a in range(4):  # carved chevrons and a little face notched into the post
        ang = math.radians(a * 90 + 45)
        k.box("stake", WOOD, (math.cos(ang) * 0.1, math.sin(ang) * 0.1, 0.095), (0.04, 0.02, 0.012), rot=(0, 0, math.degrees(ang) + 90))
    bpy.ops.mesh.primitive_torus_add(major_radius=0.098, minor_radius=0.016, location=(0, 0, 0.17), major_segments=16, minor_segments=6)
    k._link("band", TEAM)
    k.cone("stake", WOOD, (0, 0, 0.04 + h + 0.01), 0.12, 0.1, 0.02, segs=8)
    merge(k, objects_with(k, {"bf-wood"}), "stake", voxel=0.006, smooth=1, noise=(0.02, 0.004), target=500, stretch=(0.3, 0.3, 3.0), texture="STUCCI")
    return 0.04 + h + 0.02


FUR = {"bear": ((0.015, 0.006), (0.4, 0.4, 2.0)), "wolf": ((0.015, 0.006), (0.4, 0.4, 2.0)), "cat": ((0.012, 0.003), (0.5, 0.5, 1.6)),
       "owl": ((0.01, 0.005), (1.0, 1.0, 0.4)), "raven": ((0.01, 0.005), (1.0, 1.0, 0.4)), "serpent": ((0.01, 0.003), (1.0, 1.0, 1.0))}


def body(k, animal):
    """The spirit's one connected body (wings included), with fur, feather or scale breakup in the noise."""
    n, st = FUR[animal]
    return merge(k, objects_with(k, {f"spirit-{animal}"}), "spirit", voxel=0.004, smooth=2, noise=n, target=1400, stretch=st, texture="STUCCI")


def bear(x):
    k = Kit("spirit-bear", x)
    top = stake(k)
    m = spirit_mat("bear")
    z = top
    k.ball("s", m, (0, 0.02, z + 0.1), 0.12, scale=(1, 0.9, 1.05))  # seated body
    k.ball("s", m, (0, -0.04, z + 0.07), 0.09, scale=(1.1, 0.9, 0.8))  # belly
    k.ball("s", m, (0, -0.04, z + 0.25), 0.08)  # head
    k.ball("s", m, (0, -0.11, z + 0.23), 0.04, scale=(1, 1.1, 0.8))  # muzzle
    for s in (-1, 1):
        k.ball("s", m, (s * 0.06, -0.02, z + 0.31), 0.025, scale=(1, 0.6, 1))  # ears
        k.limb("s", m, (s * 0.08, -0.06, z + 0.16), (s * 0.07, -0.12, z + 0.03), 0.035, 0.03)  # forelegs
        k.ball("s", m, (s * 0.07, -0.13, z + 0.02), 0.035, scale=(1, 1.3, 0.6))
        k.ball("s", m, (s * 0.1, 0.0, z + 0.05), 0.06, scale=(1, 1.2, 0.8))  # haunches
        k.ball("s", m, (s * 0.11, -0.09, z + 0.02), 0.035, scale=(1, 1.5, 0.6))  # hind paws
    body(k, "bear")
    return k


def cat(x):
    k = Kit("spirit-cat", x)
    z = stake(k)
    m = spirit_mat("cat")
    k.ball("s", m, (0, 0.02, z + 0.08), 0.07, scale=(1, 1.1, 1.3))
    k.limb("s", m, (0, -0.01, z + 0.14), (0, -0.03, z + 0.22), 0.04, 0.035)  # neck
    k.ball("s", m, (0, -0.04, z + 0.24), 0.05, scale=(1.1, 1, 0.9))
    k.ball("s", m, (0, -0.085, z + 0.23), 0.02, scale=(1.2, 0.8, 0.7))
    for s in (-1, 1):
        k.cone("s", m, (s * 0.03, -0.03, z + 0.29), 0.02, 0.002, 0.04, rot=(0, s * 15, 0))  # ears
        k.limb("s", m, (s * 0.03, -0.04, z + 0.12), (s * 0.03, -0.06, z + 0.01), 0.018, 0.016)
        k.ball("s", m, (s * 0.03, -0.07, z + 0.008), 0.02, scale=(1, 1.4, 0.6))
        k.ball("s", m, (s * 0.05, 0.03, z + 0.03), 0.04, scale=(1, 1.3, 0.8))
    tube(k, "s", m, [(0.0, 0.08, z + 0.02), (0.08, 0.06, z + 0.0), (0.1, -0.04, z + 0.02), (0.07, -0.09, z + 0.05)], 1.0, 0.6, bevel=0.014)
    body(k, "cat")
    return k


def owl(x):
    k = Kit("spirit-owl", x)
    z = stake(k)
    m = spirit_mat("owl")
    k.ball("s", m, (0, 0, z + 0.1), 0.09, scale=(1, 0.9, 1.2))
    k.ball("s", m, (0, -0.01, z + 0.21), 0.075, scale=(1.15, 1, 0.9))  # big round head
    k.cone("s", m, (0, -0.08, z + 0.2), 0.015, 0.0, 0.03, rot=(-80, 0, 0))  # beak
    for s in (-1, 1):
        k.cone("s", m, (s * 0.05, 0, z + 0.28), 0.02, 0.0, 0.05, rot=(0, s * 20, 0))  # ear tufts
        k.ball("s", m, (s * 0.075, 0.01, z + 0.1), 0.05, scale=(0.4, 1, 1.4), rot=(0, s * -10, 0))  # folded wings
        for t in range(3):  # talons on the stake
            k.limb("s", m, (s * 0.03, -0.03, z + 0.02), (s * (0.02 + t * 0.012), -0.07, z + 0.0), 0.008, 0.005)
    tube(k, "s", m, [(0, 0.06, z + 0.06), (0, 0.11, z + 0.01)], 1.0, 0.5, bevel=0.03)  # tail
    body(k, "owl")
    return k


def raven(x):
    k = Kit("spirit-raven", x)
    z = stake(k)
    m = spirit_mat("raven")
    k.ball("s", m, (0, 0.01, z + 0.1), 0.07, scale=(1, 1.4, 1.0), rot=(-20, 0, 0))
    k.limb("s", m, (0, -0.06, z + 0.15), (0, -0.08, z + 0.2), 0.04, 0.035)
    k.ball("s", m, (0, -0.09, z + 0.22), 0.045)
    k.cone("s", m, (0, -0.15, z + 0.21), 0.018, 0.0, 0.08, rot=(-95, 0, 0))  # long beak
    for s in (-1, 1):
        k.limb("s", m, (s * 0.02, -0.02, z + 0.04), (s * 0.03, -0.04, z + 0.0), 0.01, 0.008)
    tube(k, "s", m, [(0, 0.08, z + 0.08), (0, 0.17, z + 0.03)], 1.0, 0.4, bevel=0.03)
    for s_ in (-1, 1):  # wings grow from the shoulders: a shoulder joint, an arm along the leading edge, feathers
        sh = (s_ * 0.045, -0.02, z + 0.15)
        k.ball("s", m, sh, 0.03)
        k.limb("s", m, sh, (s_ * 0.14, -0.02, z + 0.24), 0.022, 0.012)
        k.limb("s", m, (s_ * 0.14, -0.02, z + 0.24), (s_ * 0.25, 0.04, z + 0.22), 0.012, 0.007)
        membrane(k, "s", m, (s_ * 0.04, 0.0, z + 0.13), [(s_ * 0.14, -0.02, z + 0.24), (s_ * 0.24, 0.04, z + 0.22), (s_ * 0.27, 0.1, z + 0.14), (s_ * 0.2, 0.12, z + 0.08), (s_ * 0.08, 0.08, z + 0.07)], sag=0.2, thick=0.012)
    body(k, "raven")
    return k


def serpent(x):
    k = Kit("spirit-serpent", x)
    z = stake(k)
    m = spirit_mat("serpent")
    pts = []
    for i in range(18):
        t = i / 17
        a = t * 4.2 * math.pi
        r = 0.13 * (1 - 0.55 * t)
        pts.append((math.cos(a) * r, math.sin(a) * r, z + 0.025 + t * 0.12))
    pts += [(0.0, -0.03, z + 0.22), (0.0, -0.06, z + 0.28)]
    for i in range(len(pts) - 1):  # the coil as a chain of tapered segments, merged into one body
        r0 = 0.016 + 0.012 * i / len(pts)
        k.limb("s", m, pts[i], pts[i + 1], r0, r0 + 0.0007, segs=10)
    k.ball("s", m, (0.0, -0.08, z + 0.3), 0.04, scale=(1.2, 1.5, 0.8))  # head
    body(k, "serpent")
    k.cone("tongue", mat("bf-tongue", "#d24a6a"), (0, -0.14, z + 0.295), 0.005, 0.001, 0.04, rot=(-90, 0, 0))
    return k


def wolf(x):
    k = Kit("spirit-wolf", x)
    z = stake(k)
    m = spirit_mat("wolf")
    k.ball("s", m, (0, 0.03, z + 0.09), 0.08, scale=(0.9, 1.2, 1.1))
    k.limb("s", m, (0, -0.02, z + 0.15), (0, -0.05, z + 0.24), 0.05, 0.04)  # neck up
    k.ball("s", m, (0, -0.05, z + 0.27), 0.05)
    k.limb("s", m, (0, -0.08, z + 0.29), (0, -0.12, z + 0.36), 0.03, 0.018)  # muzzle raised, howling
    for s in (-1, 1):
        k.cone("s", m, (s * 0.03, -0.02, z + 0.32), 0.018, 0.002, 0.05, rot=(15, s * 15, 0))
        k.limb("s", m, (s * 0.035, -0.04, z + 0.13), (s * 0.035, -0.07, z + 0.01), 0.02, 0.016)
        k.ball("s", m, (s * 0.035, -0.08, z + 0.008), 0.022, scale=(1, 1.4, 0.6))
        k.ball("s", m, (s * 0.055, 0.04, z + 0.04), 0.05, scale=(1, 1.4, 0.8))
    tube(k, "s", m, [(0, 0.12, z + 0.05), (0.04, 0.17, z + 0.02), (0.08, 0.12, z + 0.01)], 1.0, 0.5, bevel=0.03)
    body(k, "wolf")
    return k


def totem_spirit(x):
    k = Kit("creature-totem-spirit", x)
    wd, wl = mat("ts-wood", "#8a5a34"), mat("ts-wood-dark", "#4e321c")
    paint_r, paint_b, paint_w = mat("ts-paint-red", "#b33a2a"), mat("ts-paint-teal", "#2f8a86"), mat("ts-paint-white", "#efe6d2")
    # the trunk: three carved faces stacked (bear, owl, raven beak at the top), legs and whole arms, all one piece
    k.cone("b", wd, (0, 0, 0.42), 0.17, 0.15, 0.56, segs=12)
    k.ball("b", wd, (0, 0, 0.14), 0.17, scale=(1, 0.9, 0.6))  # hips
    for s in (-1, 1):
        k.limb("b", wd, (s * 0.09, 0, 0.12), (s * 0.1, -0.01, 0.03), 0.06, 0.055)  # stubby legs
        k.ball("b", wd, (s * 0.1, -0.05, 0.025), 0.06, scale=(1, 1.4, 0.5))
        k.ball("b", wd, (s * 0.19, 0, 0.6), 0.07)  # shoulders
        k.limb("b", wd, (s * 0.2, 0, 0.58), (s * 0.25, -0.04, 0.42), 0.05, 0.045)
        k.limb("b", wd, (s * 0.25, -0.04, 0.42), (s * 0.24, -0.1, 0.3), 0.045, 0.04)
        hand(k, "b", wd, (s * 0.24, -0.1, 0.3), (0, -0.3, -1), (1, 0, 0), r=0.04, fingers=3, curl=0.5)
    k.ball("b", wd, (0, -0.02, 0.76), 0.14, scale=(1, 0.95, 0.85))  # raven head block
    k.cone("b", wd, (0, -0.2, 0.74), 0.05, 0.0, 0.18, rot=(-95, 0, 0))  # the beak
    for s_ in (-1, 1):  # thunderbird wings carved from the same trunk: a shoulder boss, a wing arm and the feathered plank
        k.ball("b", wd, (s_ * 0.15, 0.04, 0.74), 0.06)
        k.limb("b", wd, (s_ * 0.15, 0.04, 0.74), (s_ * 0.3, 0.06, 0.96), 0.04, 0.02)
        membrane(k, "b", wd, (s_ * 0.1, 0.05, 0.72), [(s_ * 0.3, 0.06, 0.98), (s_ * 0.45, 0.08, 0.9), (s_ * 0.5, 0.1, 0.76), (s_ * 0.42, 0.1, 0.64), (s_ * 0.2, 0.08, 0.6)], sag=0.25, thick=0.018)
    for z in (0.39, 0.66):  # carved grooves between the faces
        k.torus("b", wd, (0, 0, z), 0.165, 0.012)
    merge(k, objects_with(k, {"ts-wood"}), "body", voxel=0.005, smooth=2, noise=(0.02, 0.005), target=3100, stretch=(0.3, 0.3, 3.0), texture="STUCCI")
    # carved and painted faces: brows, eyes, mouths (separate inlays)
    for z, (col1, col2) in ((0.28, (paint_r, paint_w)), (0.5, (paint_b, paint_w)), (0.8, (paint_r, paint_w))):
        for s in (-1, 1):
            k.ball("face", col2, (s * 0.06, -0.15, z), 0.035, scale=(1.2, 0.4, 0.8))
            k.ball("face", wl, (s * 0.06, -0.165, z), 0.015, scale=(1, 0.4, 1))
            k.box("face", col1, (s * 0.06, -0.15, z + 0.05), (0.07, 0.015, 0.015), rot=(0, s * -12, 0))
        k.box("face", col1, (0, -0.16, z - 0.07), (0.1, 0.015, 0.02))
    bpy.ops.mesh.primitive_torus_add(major_radius=0.16, minor_radius=0.02, location=(0, 0, 0.62), major_segments=20, minor_segments=6)
    k._link("band", TEAM)
    return k


def drake(x):
    k = Kit("creature-drake", x)
    sc, belly, horn, claw = mat("dr-scales", "#3f7d4a"), mat("dr-belly", "#d8c27a"), mat("dr-horn", "#e8dcc0", 0.5), mat("dr-claw", "#2a2420", 0.5)
    wingm = mat("dr-wing", "#7a2f2a", 0.7)
    # body on four legs, a long neck curving up to the head, the tail sweeping back: one connected piece
    k.ball("b", sc, (0, 0.05, 0.26), 0.15, scale=(0.95, 1.5, 0.95))
    k.ball("b", sc, (0, -0.12, 0.3), 0.11, scale=(0.9, 1.1, 1.0))  # chest
    neck = [(0, -0.08, 0.32), (0, -0.17, 0.36), (0, -0.24, 0.44), (0, -0.28, 0.52), (0, -0.31, 0.58)]  # chest into the skull
    for a, b, r in zip(neck, neck[1:], (0.1, 0.08, 0.065, 0.058)):
        k.limb("b", sc, a, b, r, r * 0.88)
    k.ball("b", sc, (0, -0.15, 0.36), 0.085)  # the neck root over the shoulders
    k.ball("b", sc, (0, -0.31, 0.58), 0.07, scale=(0.9, 1.2, 0.85))  # head
    k.ball("b", sc, (0, -0.41, 0.56), 0.045, scale=(0.8, 1.4, 0.6))  # snout
    k.ball("b", sc, (0, -0.39, 0.52), 0.035, scale=(0.8, 1.3, 0.5))  # jaw
    tube(k, "b", sc, [(0, 0.25, 0.24), (0.05, 0.42, 0.16), (0.14, 0.55, 0.08), (0.26, 0.58, 0.05)], 1.0, 0.15, bevel=0.07)  # tail
    for s in (-1, 1):
        for y0, front in ((-0.1, True), (0.17, False)):
            hip = V((s * 0.11, y0, 0.27))
            knee = V((s * 0.16, y0 - (0.02 if front else -0.04), 0.15))
            foot = V((s * 0.16, y0 - 0.03, 0.03))
            k.limb("b", sc, tuple(hip), tuple(knee), 0.055, 0.04)
            k.limb("b", sc, tuple(knee), tuple(foot), 0.04, 0.032)
            hand(k, "b", sc, tuple(foot + V((0, 0, 0.02))), (0, -1, -0.15), (1, 0, 0), r=0.035, fingers=3, curl=0.2, thumb=False, claw=claw, claw_len=0.03)
    for s_ in (-1, 1):  # wings from the shoulder blades: a joint, the arm along the leading edge, finger bones, membrane
        sh, wrist = V((s_ * 0.1, -0.05, 0.36)), V((s_ * 0.32, 0.0, 0.55))
        k.ball("b", sc, tuple(sh), 0.05)
        k.limb("b", sc, tuple(sh), tuple(wrist), 0.03, 0.016)
        tips = [tuple(wrist), (s_ * 0.48, 0.12, 0.5), (s_ * 0.44, 0.24, 0.36), (s_ * 0.3, 0.3, 0.3), (s_ * 0.12, 0.18, 0.3)]
        for t in tips[1:4]:
            k.limb("b", sc, tuple(wrist), t, 0.012, 0.005)
        membrane(k, "b", sc, (s_ * 0.06, 0.0, 0.33), tips, sag=0.22, thick=0.012)
    ridge = [(-0.27, 0.64), (-0.22, 0.5), (-0.14, 0.42), (-0.05, 0.41), (0.04, 0.41), (0.13, 0.39), (0.22, 0.36), (0.32, 0.3), (0.42, 0.24)]
    for y, zz in ridge:  # a ridge of spines from the skull down the tail, their bases sunk into the hide
        k.cone("b", sc, (0, y, zz), 0.022, 0.0, 0.06, rot=(-25, 0, 0))
    merge(k, objects_with(k, {"dr-scales"}), "body", voxel=0.0045, smooth=2, noise=(0.008, 0.004), target=4300, texture="VORONOI")
    k.ball("belly", belly, (0, -0.02, 0.2), 0.13, scale=(0.8, 1.6, 0.5))
    for s in (-1, 1):
        k.limb("horn", horn, (s * 0.04, -0.28, 0.63), (s * 0.08, -0.2, 0.72), 0.016, 0.004)
        k.ball("eye", mat("dr-eye", "#ffcc33", 0.3, 2.0), (s * 0.045, -0.36, 0.6), 0.013)
    return k


# ---------------------------------------------------------------------------------------------- build and render
pieces = [("bear", bear), ("cat", cat), ("owl", owl), ("raven", raven), ("serpent", serpent), ("wolf", wolf)]
cols = {}
for i, (n, fn) in enumerate(pieces):
    cols[f"spirit-{n}"] = fn(-2.75 + i * 1.1)
cols["creature-totem-spirit"] = totem_spirit(-1.0)
cols["creature-drake"] = drake(1.0)
for c in ("creature-totem-spirit", "creature-drake"):
    for o in cols[c].col.objects:
        o.location.y += 1.6
for k in cols.values():
    for o in [o for o in k.col.objects if o.type == "EMPTY"]:
        bpy.data.objects.remove(o)
ref = wizard_ref(2.6)
for o in [o for o in ref.all_objects if o is not None]:
    if o.parent is None:
        o.location.y += 1.6
result = {n: tris(k.col) for n, k in cols.items()}

sc = bpy.context.scene
sc.render.engine = "BLENDER_EEVEE"
sc.world = sc.world or bpy.data.worlds.new("w")
sc.world.use_nodes = True
sc.world.node_tree.nodes["Background"].inputs["Color"].default_value = (*srgb("#2b2830"), 1)
bpy.ops.mesh.primitive_plane_add(size=14, location=(0, 0.8, 0))
bpy.context.view_layer.objects.active.data.materials.append(mat("bf-floor", "#4a4650", 0.95))
for cx, cy in [(-2.75 + i * 1.1, 0) for i in range(6)] + [(-1.0, 1.6), (1.0, 1.6), (2.6, 1.6)]:
    bpy.ops.mesh.primitive_plane_add(size=0.97, location=(cx, cy, 0.001))
    bpy.context.view_layer.objects.active.data.materials.append(mat("bf-tile", "#5e5a66", 0.95))
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 3.0
sun.rotation_euler = (math.radians(45), 0, math.radians(25))
sc.collection.objects.link(sun)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
sc.camera = cam


def shot(path, loc, aim, lens=50, ortho=None, res=(1600, 700)):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sc.render.resolution_x, sc.render.resolution_y = res
    cam.data.type = "ORTHO" if ortho else "PERSP"
    if ortho:
        cam.data.ortho_scale = ortho
    else:
        cam.data.lens = lens
    cam.location = loc
    cam.rotation_euler = (V(aim) - V(loc)).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


T = f"{SHARE}/review/art/totem/shapes"
D = f"{SHARE}/review/art/draconic/shapes"
spirits = [c for n, c in cols.items() if n.startswith("spirit-")]
everything = [k.col for k in cols.values()] + [ref]
for c in everything:
    c.hide_render = False
shot(f"{T}/spirits-34.png", (1.5, -5.5, 2.4), (0.0, 0, 0.25), 40)
shot(f"{T}/spirits-top.png", (0.0, 0, 6), (0.0, 0, 0), ortho=7.0, res=(1600, 400))
for name, kit in cols.items():
    for c in everything:
        c.hide_render = c is not kit.col and not (name.startswith("creature") and c is ref)
    cx = kit.x
    cy = 1.6 if name.startswith("creature") else 0
    base = D if name == "creature-drake" else T
    for v, az in (("front", 0), ("34", 40), ("side", 90), ("back", 180)):
        a = math.radians(az)
        dist = 2.6 if name.startswith("creature") else 1.8
        shot(f"{base}/{name}-{v}.png", (cx + math.sin(a) * dist, cy - math.cos(a) * dist, 0.9 if name.startswith("creature") else 0.6),
             (cx, cy, 0.38 if name.startswith("creature") else 0.24), 50, res=(800, 800))
    shot(f"{base}/{name}-top.png", (cx, cy, 4), (cx, cy, 0), ortho=1.3, res=(600, 600))
for c in everything:
    c.hide_render = False
bpy.ops.wm.save_as_mainfile(filepath=f"{SHARE}/source/bf-shapes.blend")
