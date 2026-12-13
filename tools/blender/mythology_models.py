# Mythology creatures and relics, stage 1b (Bestial Forces, wiz-war-pjh.1.21): Owyn's blockout review asked for
# creatures that read as one connected piece, whole arms with proper hands and claws, a wispy smoke tail for the
# Genie, and more detail, keeping the forms. Each creature's body (head, torso, whole arms with fingered hands, legs) is
# built from overlapping primitives, joined and voxel-remeshed into ONE connected mesh, lightly smoothed, given a
# soft noise for muscle and hide breakup and decimated to its triangle target; clothes, hair, horns, claws and props
# are their own meshes over it (folded with pleats, shaggy with stretched noise). The Genie's smoke is a swept,
# tapered spiral with curling wisps. `team` marks the parts tinted with the controller's colour (red here). Renders to
# review/art/mythology/stage1b/ and saves source/mythology-models.blend. Uses the helpers in mythology_blockout.py.
import math
import os
import random

import bmesh
import bpy
from mathutils import Euler, Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
_SRC = open(f"{SHARE}/scripts/mythology_blockout.py").read()
exec(_SRC[: _SRC.index("def grendel(x):")], globals())  # srgb, mat, Kit, eyes
exec(_SRC[_SRC.index("def wizard_ref(x):") : _SRC.index("def tris(col):")], globals())
OUT = f"{SHARE}/review/art/mythology/{globals().get("MODELS_STAGE", "stage1b")}"
os.makedirs(OUT, exist_ok=True)
RNG = random.Random(11)
V = Vector


def unit(v):
    return V(v).normalized()


def hand(k, name, m, wrist, down, across, r=0.035, fingers=4, flen=1.0, curl=0.35, thumb=True, claw=None, claw_len=0.03, palm_dir=None, thumb_dir=None):
    """A chunky cartoon hand: a palm and `fingers` fingers along `down`, spread along `across`, curled in by `curl`
    towards the palm side (`palm_dir`, default the front), and a thumb on that side (or along `thumb_dir`); claw tips
    (separate meshes) if `claw` is given."""
    wrist, down, across = V(wrist), unit(down), unit(across)
    if palm_dir is not None:
        front = unit(palm_dir)
    else:
        front = down.cross(across).normalized()
        if front.y > 0:
            front = -front
    palm = wrist + down * r * 0.9
    k.ball(name, m, tuple(palm), r, scale=(1, 1, 1))
    tips = []
    for i in range(fingers):
        s = (i - (fingers - 1) / 2) / max(1, (fingers - 1) / 2)
        base = palm + across * s * r * 0.7 + down * r * 0.7
        mid = base + down * r * 0.9 * flen + across * s * r * 0.15
        tip = mid + (down * 0.6 + front * curl).normalized() * r * 0.75 * flen
        fr = r * (0.32 if fingers > 3 else 0.38)
        k.limb(name, m, tuple(base), tuple(mid), fr, fr * 0.9, segs=8)
        k.limb(name, m, tuple(mid), tuple(tip), fr * 0.9, fr * 0.8, segs=8)
        tips.append((tip, (down * 0.5 + front * curl).normalized(), fr))
    if thumb:
        tb = palm + front * r * 0.6 - across * 0.0 + down * r * 0.1
        side = across if (wrist.x > 0) == (across.x > 0) else -across
        tt = tb + (unit(thumb_dir) if thumb_dir is not None else (front * 0.7 + down * 0.5 - side * 0.3).normalized()) * r * 1.1
        k.limb(name, m, tuple(tb), tuple(tt), r * 0.36, r * 0.3, segs=8)
        tips.append((tt, (front + down).normalized(), r * 0.3))
    if claw:
        for tip, d, fr in tips:
            rot = d.to_track_quat("Z", "Y").to_euler()
            bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=fr * 0.8, radius2=0, depth=claw_len, location=tuple(tip + d * claw_len * 0.4), rotation=tuple(rot))
            k._link("claw", claw)


def objects_with(k, mats):
    return [o for o in k.col.objects if o.type == "MESH" and o.data.materials and o.data.materials[0].name in mats]


def select_only(objs, active):
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = active


def apply_all(o):
    select_only([o], o)
    for m in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=m.name)


def merge(k, objs, name, voxel=0.005, smooth=4, noise=(0.035, 0.004), target=3500, stretch=None, texture="CLOUDS"):
    """Join objs, voxel-remesh them into one connected mesh, smooth, add soft noise, decimate to about `target` tris."""
    if not objs:
        return None
    bpy.context.view_layer.update()
    select_only(objs, objs[0])
    bpy.ops.object.join()
    o = bpy.context.view_layer.objects.active
    o.name = name
    # bake each part's scale into its geometry before remeshing (join keeps the active object's transform)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    r = o.modifiers.new("remesh", "REMESH")
    r.mode, r.voxel_size, r.adaptivity = "VOXEL", voxel, 0.0
    r.use_smooth_shade = True
    if smooth:
        s = o.modifiers.new("smooth", "LAPLACIANSMOOTH")
        s.iterations, s.lambda_factor = smooth, 0.4
    if noise:
        t = bpy.data.textures.new(f"{name}-noise", texture)
        t.noise_scale = noise[0]
        if texture == "CLOUDS":
            t.noise_depth = 2
        d = o.modifiers.new("detail", "DISPLACE")
        d.texture, d.strength, d.mid_level = t, noise[1], 0.5
        d.texture_coords = "OBJECT" if stretch else "LOCAL"
        if stretch:
            e = bpy.data.objects.new(f"{name}-noise-space", None)
            e.scale = stretch
            k.col.objects.link(e)
            d.texture_coords_object = e
    apply_all(o)
    faces = sum(len(p.vertices) - 2 for p in o.data.polygons)
    if faces > target:
        dm = o.modifiers.new("decimate", "DECIMATE")
        dm.ratio = target / faces
        apply_all(o)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def pleat(o, n=12, amp=0.06, axis_c=(0, 0), fall=True):
    """Fold a garment: push its vertices in and out round the vertical axis, more towards the hem."""
    zs = [v.co.z for v in o.data.vertices]
    z0, z1 = min(zs), max(zs)
    for v in o.data.vertices:
        dx, dy = v.co.x - axis_c[0], v.co.y - axis_c[1]
        a = math.atan2(dy, dx)
        h = (z1 - v.co.z) / max(1e-6, z1 - z0) if fall else 1.0
        f = 1 + amp * math.sin(n * a + 0.7 * math.sin(3 * a)) * (0.3 + 0.7 * h)
        v.co.x, v.co.y = axis_c[0] + dx * f, axis_c[1] + dy * f


def garment(k, name, m, maker, n=12, amp=0.06, subdiv=2):
    o = maker()
    o.name = name
    select_only([o], o)
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    s = o.modifiers.new("sub", "SUBSURF")
    s.levels = subdiv
    apply_all(o)
    pleat(o, n, amp)
    for p in o.data.polygons:
        p.use_smooth = True
    return o


def fit(k, total, keep=("body", "smoke")):
    """Decimate the accessories (everything but the merged body and smoke) so the whole piece is about `total` tris."""
    meshes = [o for o in k.col.objects if o.type == "MESH"]
    fixed = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in meshes if o.name.split(".")[0] in keep)
    rest = [o for o in meshes if o.name.split(".")[0] not in keep]
    have = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in rest)
    room = max(400, total - fixed)
    if have <= room:
        return
    for o in rest:
        apply_all(o)
        d = o.modifiers.new("fit", "DECIMATE")
        d.ratio = max(0.25, room / have)
        apply_all(o)


def tris(col):
    return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in col.objects if o.type == "MESH")


# ---------------------------------------------------------------------------------------------- creatures


def grendel(x):
    k = Kit("creature-grendel", x)
    skin, hair, claw, hide = mat("gr-skin", "#6f8a5a"), mat("gr-hair", "#3b3a2a"), mat("gr-claw", "#e6dcc0", 0.5), mat("gr-hide", "#5a4632")
    tooth = mat("gr-tooth", "#efe6cc", 0.4)
    # body: hunched barrel chest, pot belly, thick neck into a small head with a heavy jaw and brow
    k.ball("body", skin, (0, 0.02, 0.3), 0.17, scale=(1.1, 0.95, 0.9))
    k.ball("body", skin, (0, 0.0, 0.5), 0.24, scale=(1.35, 1.0, 0.95), rot=(18, 0, 0))
    k.ball("body", skin, (0, -0.1, 0.36), 0.14, scale=(1.15, 0.9, 0.9))  # belly
    for s in (-1, 1):
        k.ball("body", skin, (s * 0.1, -0.16, 0.52), 0.09, scale=(1.1, 0.6, 0.8))  # pecs
    k.ball("body", skin, (0, -0.12, 0.6), 0.1)  # neck
    k.ball("body", skin, (0, -0.15, 0.6), 0.115, scale=(1.05, 1.0, 0.95))  # head
    k.ball("body", skin, (0, -0.22, 0.555), 0.072, scale=(1.45, 0.85, 0.7))  # jaw
    k.ball("body", skin, (0, -0.24, 0.64), 0.05, scale=(1.9, 0.6, 0.45))  # brow ridge
    k.ball("body", skin, (0, -0.27, 0.6), 0.026, scale=(1.2, 1, 0.9))  # nose
    for s in (-1, 1):
        sd = "L" if s > 0 else "R"
        k.ball("body", skin, (s * 0.3, -0.02, 0.6), 0.115)  # shoulder
        k.limb("body", skin, (s * 0.31, -0.03, 0.58), (s * 0.36, -0.07, 0.36), 0.085, 0.075)  # upper arm
        k.ball("body", skin, (s * 0.36, -0.07, 0.36), 0.075)  # elbow
        k.limb("body", skin, (s * 0.36, -0.07, 0.36), (s * 0.36, -0.12, 0.15), 0.08, 0.06)  # forearm
        hand(k, "body", skin, (s * 0.36, -0.12, 0.15), (0, -0.25, -1), (1, 0, 0), r=0.06, fingers=3, curl=0.45, claw=claw, claw_len=0.045)
        k.limb("body", skin, (s * 0.1, 0.0, 0.27), (s * 0.13, -0.02, 0.1), 0.08, 0.065)  # thigh
        k.ball("body", skin, (s * 0.13, -0.02, 0.1), 0.065)
        k.ball("body", skin, (s * 0.14, -0.07, 0.035), 0.06, scale=(1.05, 1.5, 0.55))  # foot
        for t in range(3):
            k.ball("body", skin, (s * (0.11 + t * 0.03), -0.15, 0.03), 0.022)  # toes
            bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=0.012, radius2=0, depth=0.03, location=(s * (0.11 + t * 0.03), -0.175, 0.03), rotation=(math.radians(90), 0, 0))
            k._link("claw", claw)
    body = merge(k, objects_with(k, {"gr-skin"}), "body", voxel=0.006, noise=(0.04, 0.006), target=3600)
    # face details on top of the merged head
    eyes(k, 0.62, -0.245, 0.045, 0.02, white="#f2d36a", glow=1.5)
    for s in (-1, 1):
        k.cone("tusk", tooth, (s * 0.045, -0.275, 0.585), 0.013, 0.0, 0.05, rot=(-10, s * 15, 0))
    # shaggy mane down the back and shoulders: long clumps, merged and given stretched fur noise
    # uneven clumps (Owyn 2026-12-12: "too uniform"): irregular spacing, length, thickness and curl, some split
    # into tattered tips, so no two read as copies
    a = -1.25
    while a < 1.3:
        a += RNG.uniform(0.12, 0.26)
        ln = RNG.uniform(0.7, 1.4)
        r0 = RNG.uniform(0.038, 0.068)
        at = V((math.sin(a) * 0.24, 0.17 + math.cos(a) * 0.06, 0.7 - abs(a) * 0.1 + RNG.uniform(-0.03, 0.03)))
        mid = at + V((math.sin(a) * 0.035 + RNG.uniform(-0.02, 0.02), 0.07 * ln, (-0.12 + abs(a) * 0.03) * ln))
        k.limb("hair", hair, tuple(at), tuple(mid), r0, r0 * 0.6, segs=8)
        for t in range(RNG.choice((1, 1, 2, 3))):
            tip = mid + V((RNG.uniform(-0.04, 0.04) + math.sin(a) * 0.02, RNG.uniform(0.02, 0.06), RNG.uniform(-0.14, -0.07) * ln))
            k.limb("hair", hair, tuple(mid), tuple(tip), r0 * RNG.uniform(0.35, 0.55), 0.008, segs=6)
    k.ball("hair", hair, (0, -0.07, 0.69), 0.09, scale=(1.3, 1.2, 0.55))
    merge(k, objects_with(k, {"gr-hair"}), "hair", voxel=0.006, smooth=2, noise=(0.012, 0.012), target=900, stretch=(0.3, 0.3, 3.0), texture="STUCCI")
    # a team-coloured rope belt and a folded hide loincloth
    bpy.ops.mesh.primitive_torus_add(major_radius=0.18, minor_radius=0.02, location=(0, -0.01, 0.33), major_segments=28, minor_segments=8)
    k._link("belt", TEAM)
    garment(k, "loincloth", hide, lambda: k.cone("loincloth", hide, (0, -0.02, 0.24), 0.2, 0.17, 0.16, segs=20), n=9, amp=0.08)
    return k


def genie(x):
    k = Kit("creature-genie", x)
    skin, smoke, gold, beard = mat("ge-skin", "#b9744a"), mat("ge-smoke", "#f0c27a", 0.4, 0.8), mat("ge-gold", "#e2b54a", 0.35, 0, 0.8), mat("ge-beard", "#1d1b2e")
    b = smoke.node_tree.nodes["Principled BSDF"]
    b.inputs["Alpha"].default_value = 0.78
    for attr, value in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
        try:
            setattr(smoke, attr, value)
        except Exception:
            pass
    # torso and whole arms folded across the chest, hands with fingers resting on the opposite upper arm
    k.ball("body", skin, (0, 0.0, 0.53), 0.17, scale=(1.35, 0.95, 1.0))
    for s in (-1, 1):
        k.ball("body", skin, (s * 0.09, -0.13, 0.57), 0.08, scale=(1.1, 0.6, 0.8))  # pecs
    k.ball("body", skin, (0, 0.0, 0.43), 0.12, scale=(1.1, 0.95, 0.7))  # waist
    k.ball("body", skin, (0, -0.01, 0.68), 0.07)  # neck
    k.ball("body", skin, (0, -0.02, 0.76), 0.11)  # head
    k.ball("body", skin, (0, -0.12, 0.76), 0.025)  # nose
    for s in (-1, 1):
        k.ball("body", skin, (s * 0.12, -0.0, 0.75), 0.025, scale=(0.5, 1, 1.4))  # ears
        k.ball("body", skin, (s * 0.22, 0.0, 0.62), 0.075)  # shoulder
        k.limb("body", skin, (s * 0.23, -0.0, 0.6), (s * 0.21, -0.08, 0.47), 0.058, 0.05)
        k.ball("body", skin, (s * 0.21, -0.08, 0.47), 0.05)
        k.limb("body", skin, (s * 0.21, -0.09, 0.47), (-s * 0.1, -0.15, 0.52), 0.05, 0.045)  # forearm across
        # folded arms (Owyn 2026-12-12: the hands were backwards): the fingers carry on from the forearm and wrap
        # round the other arm, palms towards the chest, thumbs up
        hand(k, "body", skin, (-s * 0.1, -0.15, 0.52), (-s, -0.1, 0.1), (0, 0.2, 1), r=0.035, fingers=4, curl=0.7, palm_dir=(0, 1, 0), thumb_dir=(-s * 0.3, 0.2, 1))
    merge(k, objects_with(k, {"ge-skin"}), "body", voxel=0.0045, noise=(0.04, 0.003), target=3200)
    eyes(k, 0.78, -0.11, 0.04, 0.02)
    for s in (-1, 1):
        k.torus("bracer", gold, (s * 0.06, -0.13, 0.5), 0.05, 0.013, rot=(0, 90, s * -15))
        k.torus("earring", gold, (s * 0.125, -0.01, 0.72), 0.018, 0.005, rot=(0, 90, 0))
    # turban: a wrapped cloth (a twisted torus stack) in team colour, with a gem and a feather
    for i, (z, r) in enumerate(((0.83, 0.1), (0.86, 0.095), (0.89, 0.08), (0.915, 0.055))):
        bpy.ops.mesh.primitive_torus_add(major_radius=r, minor_radius=0.03, location=(0, 0.0, z), rotation=(math.radians(8 * (-1) ** i), 0, 0), major_segments=24, minor_segments=8)
        k._link("turban", TEAM)
    k.ball("turban", TEAM, (0, 0.0, 0.88), 0.085, scale=(1, 1, 0.6))
    k.ball("gem", mat("ge-gem", "#4fe0c0", 0.2, 1.0), (0, -0.115, 0.86), 0.022)
    k.limb("feather", mat("ge-feather", "#f6f2e6"), (0.0, -0.08, 0.88), (0.05, -0.02, 1.0), 0.012, 0.004)
    # curled beard and moustache
    k.limb("beard", beard, (0, -0.1, 0.71), (0, -0.12, 0.62), 0.035, 0.012)
    k.torus("beard", beard, (0, -0.13, 0.625), 0.016, 0.006, rot=(90, 0, 0))
    for s in (-1, 1):
        k.limb("beard", beard, (0, -0.12, 0.735), (s * 0.05, -0.11, 0.725), 0.01, 0.004)
    # the sash where the smoke begins (team colour), knotted at the side
    bpy.ops.mesh.primitive_torus_add(major_radius=0.12, minor_radius=0.03, location=(0, 0.0, 0.42), major_segments=28, minor_segments=8)
    k._link("sash", TEAM)
    k.ball("sash", TEAM, (0.12, -0.05, 0.4), 0.03)
    k.limb("sash", TEAM, (0.12, -0.05, 0.4), (0.15, -0.06, 0.32), 0.022, 0.008)
    # the brass lamp
    lamp = mat("ge-brass", "#c99a3e", 0.3, 0, 0.9)
    k.ball("lamp", lamp, (0, 0.02, 0.05), 0.08, scale=(1.4, 0.9, 0.55))
    k.cone("lamp", lamp, (0, 0.03, 0.1), 0.035, 0.02, 0.03)
    k.ball("lamp", lamp, (0, 0.03, 0.125), 0.02)
    k.limb("lamp", lamp, (0, -0.07, 0.06), (0, -0.16, 0.1), 0.02, 0.009)  # spout
    k.torus("lamp", lamp, (0, 0.13, 0.07), 0.035, 0.009, rot=(90, 0, 90))
    # the smoke: a swept spiral from the spout up into the sash, tapered, with three curling wisps, soft noise
    def sweep(name, pts, r0, r1, bevel=0.06):
        cu = bpy.data.curves.new(name, "CURVE")
        cu.dimensions = "3D"
        cu.bevel_depth, cu.bevel_resolution = bevel, 3
        sp = cu.splines.new("NURBS")
        sp.points.add(len(pts) - 1)
        for i, (p, cp) in enumerate(zip(pts, sp.points)):
            t = i / (len(pts) - 1)
            cp.co = (*p, 1.0)
            cp.radius = r0 + (r1 - r0) * t ** 1.6
        sp.use_endpoint_u, sp.order_u = True, 4
        ob = bpy.data.objects.new(name, cu)
        ob.location.x = k.x
        k.col.objects.link(ob)
        ob.data.materials.append(smoke)
        select_only([ob], ob)
        bpy.ops.object.convert(target="MESH")
        return bpy.context.view_layer.objects.active

    main = []
    for i in range(11):
        t = i / 10
        a = t * 4.4
        main.append((math.sin(a) * 0.08 * (1 - t) ** 0.7, -0.16 + 0.16 * t + math.cos(a) * 0.05 * (1 - t), 0.1 + 0.33 * t))
    tail = [sweep("smoke", main, 0.1, 1.0, bevel=0.095)]
    # curling wisps peeling off the column and fading to points
    for j, (at, a0, side, size) in enumerate(((3, 0.8, 1, 1.0), (5, 2.6, -1, 1.2), (7, 4.4, 1, 0.9), (4, 3.6, -1, 0.7), (8, 1.4, -1, 0.8))):
        st = V(main[at])
        pts = [tuple(st + V((side * math.sin(a0 + u * 3.2) * 0.085 * u * size, math.cos(a0 + u * 3.2) * 0.07 * u * size - 0.01, (0.05 + 0.06 * u) * u * size))) for u in [q / 7 for q in range(8)]]
        tail.append(sweep(f"wisp{j}", pts, 0.6, 0.04, bevel=0.034 * size))
    # joined as swept (no remesh: voxels this thin would break the wisps up), with a soft cloudy noise
    select_only(tail, tail[0])
    bpy.ops.object.join()
    sm = bpy.context.view_layer.objects.active
    sm.name = "smoke"
    t = bpy.data.textures.new("smoke-noise", "CLOUDS")
    t.noise_scale = 0.03
    d = sm.modifiers.new("soft", "DISPLACE")
    d.texture, d.strength, d.mid_level = t, 0.012, 0.5
    apply_all(sm)
    faces = sum(len(p.vertices) - 2 for p in sm.data.polygons)
    if faces > 1400:
        dm = sm.modifiers.new("decimate", "DECIMATE")
        dm.ratio = 1400 / faces
        apply_all(sm)
    for p in sm.data.polygons:
        p.use_smooth = True
    return k


def boggart(x):
    k = Kit("creature-boggart", x)
    skin, coat, sack = mat("bg-skin", "#9aa25a"), mat("bg-coat", "#6b4a33"), mat("bg-sack", "#c9a86a")
    # body: one connected figure (the coat goes over it)
    k.ball("body", skin, (0, 0, 0.14), 0.085, scale=(1, 0.9, 1.1))
    k.ball("body", skin, (0, 0, 0.23), 0.07)
    k.ball("body", skin, (0, -0.02, 0.33), 0.1, scale=(1.05, 1, 0.95))  # head
    k.limb("body", skin, (0, -0.1, 0.33), (0, -0.17, 0.31), 0.025, 0.012)  # long nose
    k.ball("body", skin, (0, -0.06, 0.28), 0.04, scale=(1.4, 0.8, 0.5))  # grin
    for s in (-1, 1):
        sd = "L" if s > 0 else "R"
        k.ball("body", skin, (s * 0.13, 0.0, 0.37), 0.065, scale=(1.4, 0.3, 1.0), rot=(0, s * -25, 0))  # bat ears
        k.limb("body", skin, (s * 0.07, 0.0, 0.25), (s * 0.12, -0.03, 0.17), 0.022, 0.02)
        k.limb("body", skin, (s * 0.12, -0.03, 0.17), (s * 0.13, -0.05, 0.11), 0.02, 0.018)
        hand(k, "body", skin, (s * 0.13, -0.05, 0.11), (0, -0.2, -1), (1, 0, 0), r=0.022, fingers=3, curl=0.5)
        k.limb("body", skin, (s * 0.04, 0, 0.08), (s * 0.05, -0.01, 0.025), 0.022, 0.018)
        k.ball("body", skin, (s * 0.05, -0.04, 0.015), 0.028, scale=(1, 1.9, 0.5))
        for t in range(3):
            k.ball("body", skin, (s * (0.035 + t * 0.014), -0.09, 0.012), 0.01)
    merge(k, objects_with(k, {"bg-skin"}), "body", voxel=0.0035, noise=(0.03, 0.002), target=2800)
    eyes(k, 0.355, -0.085, 0.04, 0.024, white="#f6e98a")
    # patched coat with a ragged hem, rolled sleeves
    garment(k, "coat", coat, lambda: k.cone("coat", coat, (0, 0, 0.18), 0.105, 0.075, 0.16, segs=20), n=7, amp=0.12)
    for s in (-1, 1):
        k.torus("coat", coat, (s * 0.12, -0.03, 0.17), 0.026, 0.01, rot=(0, 90, 0))
    k.box("coat", mat("bg-patch", "#a0522d"), (0.04, -0.095, 0.2), (0.035, 0.008, 0.035), rot=(0, 0, 12))
    # nightcap (team) with a bobble, flopping to one side
    k.cone("cap", TEAM, (0.01, 0.01, 0.43), 0.085, 0.03, 0.12, rot=(-15, 10, 0))
    k.limb("cap", TEAM, (0.02, 0.03, 0.49), (0.08, 0.08, 0.5), 0.03, 0.012)
    k.ball("cap", mat("bg-white", "#f2efe6"), (0.09, 0.09, 0.49), 0.022)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.09, minor_radius=0.014, location=(0, 0.0, 0.385), major_segments=24, minor_segments=6)
    k._link("cap", TEAM)
    # sack on the back with a tied neck
    k.ball("sack", sack, (0.04, 0.1, 0.24), 0.075, scale=(1, 0.9, 1.15))
    k.cone("sack", sack, (0.05, 0.11, 0.33), 0.03, 0.012, 0.05)
    k.torus("sack", mat("bg-rope", "#5b4630"), (0.05, 0.11, 0.315), 0.022, 0.006)
    return k


def minotaur(x):
    k = Kit("creature-minotaur", x)
    fur, dark, horn, bronze = mat("mi-fur", "#7a4a30"), mat("mi-dark", "#3c261a"), mat("mi-horn", "#efe3c4", 0.5), mat("mi-bronze", "#b8873a", 0.35, 0, 0.8)
    muzzle = mat("mi-muzzle", "#d1a98a")
    k.ball("body", fur, (0, 0, 0.27), 0.14)
    k.ball("body", fur, (0, 0, 0.45), 0.2, scale=(1.25, 0.95, 1.0))
    for s in (-1, 1):
        k.ball("body", fur, (s * 0.1, -0.13, 0.5), 0.09, scale=(1.1, 0.6, 0.85))  # pecs
    k.ball("body", fur, (0, -0.03, 0.6), 0.11)  # bull neck hump
    k.ball("body", fur, (0, -0.06, 0.66), 0.13, scale=(1.0, 1.05, 0.95))  # head
    k.ball("body", fur, (0, -0.16, 0.62), 0.075, scale=(1.2, 0.85, 0.85))  # snout base
    for s in (-1, 1):
        k.ball("body", fur, (s * 0.15, -0.02, 0.67), 0.04, scale=(1.5, 0.45, 0.8))  # ears
        k.ball("body", fur, (s * 0.24, 0, 0.53), 0.09)
        k.limb("body", fur, (s * 0.25, 0, 0.5), (s * 0.29, -0.03, 0.36), 0.065, 0.058)
        k.ball("body", fur, (s * 0.29, -0.03, 0.36), 0.058)
        k.limb("body", fur, (s * 0.29, -0.03, 0.36), (s * 0.3, -0.05, 0.24), 0.06, 0.048)
        hand(k, "body", fur, (s * 0.3, -0.05, 0.24), (0, -0.15, -1), (1, 0, 0), r=0.045, fingers=4, curl=0.8 if s < 0 else 0.4)
        k.limb("body", fur, (s * 0.08, 0, 0.18), (s * 0.09, -0.01, 0.07), 0.065, 0.05)
    merge(k, objects_with(k, {"mi-fur"}), "body", voxel=0.005, noise=(0.02, 0.005), target=3500, stretch=(0.5, 0.5, 1.5), texture="STUCCI")
    k.ball("muzzle", muzzle, (0, -0.19, 0.61), 0.06, scale=(1.25, 0.8, 0.75))
    for s in (-1, 1):
        k.ball("muzzle", dark, (s * 0.025, -0.235, 0.62), 0.012)  # nostrils
        k.cone("hoof", dark, (s * 0.09, -0.02, 0.035), 0.055, 0.048, 0.07)
        k.box("hoof", dark, (s * 0.09, -0.07, 0.025), (0.006, 0.03, 0.05))  # cleft
        # horns: swept out, up and forward, tapering and ridged
        pts = [V((s * 0.1, -0.04, 0.72)), V((s * 0.2, -0.04, 0.76)), V((s * 0.26, -0.06, 0.83)), V((s * 0.27, -0.1, 0.9))]
        for i in range(3):
            k.limb("horn", horn, tuple(pts[i]), tuple(pts[i + 1]), 0.035 - i * 0.01, 0.025 - i * 0.009, segs=10)
        for i in range(3):
            k.torus("horn", mat("mi-horn-ring", "#cdbf9c", 0.6), tuple(pts[0].lerp(pts[1], 0.3 + i * 0.25)), 0.033 - i * 0.002, 0.004, rot=(0, 90, 0))
    k.torus("ring", bronze, (0, -0.245, 0.585), 0.025, 0.006, rot=(90, 0, 0))
    eyes(k, 0.69, -0.15, 0.06, 0.02, white="#f8e9d0")
    # kilt (team) with folds, a bronze belt with a buckle and studs
    garment(k, "kilt", TEAM, lambda: k.cone("kilt", TEAM, (0, 0, 0.22), 0.175, 0.145, 0.15, segs=24), n=14, amp=0.07)
    k.torus("belt", bronze, (0, 0, 0.3), 0.145, 0.02)
    k.box("belt", bronze, (0, -0.15, 0.3), (0.05, 0.015, 0.045))
    # labrys in the right hand: a long haft with leather wrap and two crescent blades
    wood, leather = mat("mi-wood", "#6b4a2a"), mat("mi-leather", "#4a3020")
    k.limb("axe", wood, (-0.3, -0.08, 0.08), (-0.3, -0.08, 0.66), 0.014)
    for i in range(4):
        k.torus("axe", leather, (-0.3, -0.08, 0.2 + i * 0.03), 0.017, 0.005)
    for s in (-1, 1):
        bm = bmesh.new()
        pts = [(s * (0.02 + 0.11 * math.sin(math.pi * t)), 0, 0.07 * math.cos(math.pi * t) * 1.4) for t in [i / 10 for i in range(11)]]
        inner = [(s * 0.02, 0, 0.07 * math.cos(math.pi * t) * 1.4 * 0.5) for t in [i / 10 for i in range(11)]]
        vs = [bm.verts.new((px, -0.006, pz)) for px, _, pz in pts + inner[::-1]]
        bm.faces.new(vs)
        r = bmesh.ops.extrude_face_region(bm, geom=bm.faces[:])
        bmesh.ops.translate(bm, vec=(0, 0.012, 0), verts=[e for e in r["geom"] if isinstance(e, bmesh.types.BMVert)])
        me = bpy.data.meshes.new("blade")
        bm.to_mesh(me)
        bm.free()
        ob = bpy.data.objects.new("axe-blade", me)
        ob.data.materials.append(bronze)
        ob.location = (-0.3 + x, -0.08, 0.58)
        k.col.objects.link(ob)
    return k


def relics(x):
    out = []
    gold, lapis = mat("re-gold", "#e2b54a", 0.3, 0, 0.9), mat("re-lapis", "#2a4fa8", 0.35)
    leather, wing = mat("re-leather", "#8a5a34"), mat("re-feather", "#f4f1e8", 0.7)
    iron, wood, brass, night = mat("re-iron", "#7c8088", 0.4, 0, 0.8), mat("re-wood", "#6b4a2a"), mat("re-brass", "#c99a3e", 0.3, 0, 0.9), mat("re-night", "#1d2a55", 0.4)
    rune = mat("re-rune", "#6fd3ff", 0.4, 2.5)

    def tube(k, name, m, pts, r):
        cu = bpy.data.curves.new(name, "CURVE")
        cu.dimensions = "3D"
        cu.bevel_depth, cu.bevel_resolution = r, 2
        sp = cu.splines.new("NURBS")
        sp.points.add(len(pts) - 1)
        for p, cp in zip(pts, sp.points):
            cp.co = (*p, 1.0)
        sp.use_endpoint_u = True
        ob = bpy.data.objects.new(name, cu)
        ob.location.x = k.x
        k.col.objects.link(ob)
        ob.data.materials.append(m)
        return ob

    # Eye of Horus: a bevelled gold medallion, a lapis field, the eye in gold relief (almond, pupil, brow, the spiral
    # and the teardrop line), and a few chain links
    k = Kit("relic-eye-of-horus", x)
    k.cone("item", gold, (0, 0, 0.01), 0.11, 0.105, 0.02, segs=32)
    k.torus("item", gold, (0, 0, 0.02), 0.103, 0.008)
    k.cone("item", lapis, (0, 0, 0.021), 0.094, 0.094, 0.004, segs=32)
    k.torus("item", gold, (0.0, 0.01, 0.026), 0.045, 0.006).scale = (1, 0.5, 1)
    k.ball("item", gold, (0.0, 0.01, 0.026), 0.016, scale=(1, 1, 0.4))
    tube(k, "brow", gold, [(-0.05, 0.045, 0.026), (0.0, 0.055, 0.026), (0.055, 0.042, 0.026)], 0.005)
    tube(k, "spiral", gold, [(0.0, -0.01, 0.026), (0.01, -0.05, 0.026), (0.04, -0.07, 0.026), (0.055, -0.05, 0.026), (0.04, -0.04, 0.026)], 0.004)
    tube(k, "tear", gold, [(-0.015, -0.01, 0.026), (-0.02, -0.04, 0.026), (-0.03, -0.065, 0.026)], 0.004)
    for i in range(3):
        k.torus("item", gold, (0, 0.12 + i * 0.022, 0.008), 0.012, 0.003, rot=(0 if i % 2 else 90, 0, 90 if i % 2 else 0))
    out.append(k)
    # Hermes' Sandals: shaped soles, criss-cross straps, heel loops and layered feathered wings
    k = Kit("relic-hermes-sandals", x + 0.5)
    for s in (-1, 1):
        sole = k.cone("item", leather, (s * 0.06, 0, 0.008), 0.045, 0.045, 0.016, segs=20)
        sole.scale = (0.8, 2.0, 1)
        for j in range(3):
            k.limb("item", leather, (s * 0.06 - 0.032, -0.06 + j * 0.04, 0.018), (s * 0.06 + 0.032, -0.03 + j * 0.04, 0.03), 0.005)
            k.limb("item", leather, (s * 0.06 + 0.032, -0.06 + j * 0.04, 0.018), (s * 0.06 - 0.032, -0.03 + j * 0.04, 0.03), 0.005)
        k.torus("item", leather, (s * 0.06, 0.075, 0.03), 0.028, 0.005, rot=(90, 0, 90))
        for f in range(RNG.choice((4, 5))):  # uneven feathers: size, spread, angle and length vary
            k.ball("wing", wing, (s * (0.1 + f * 0.006 + RNG.uniform(-0.004, 0.004)), 0.07 + f * RNG.uniform(0.009, 0.015), 0.045 + f * RNG.uniform(0.012, 0.02)),
                   (0.03 - f * 0.003) * RNG.uniform(0.8, 1.2), scale=(0.22, RNG.uniform(1.0, 1.6), 0.45), rot=(35 + f * RNG.uniform(7, 14), RNG.uniform(-8, 8), s * RNG.uniform(6, 18)))
    out.append(k)
    # Ilmarinen's Astrolabe: a brass mater with hour ticks, a night-blue plate with star pointers on a pierced rete,
    # an alidade, and a throne and ring to hang it by
    k = Kit("relic-astrolabe", x + 1.0)
    k.cone("item", brass, (0, 0, 0.008), 0.12, 0.12, 0.016, segs=36)
    k.torus("item", brass, (0, 0, 0.018), 0.112, 0.008)
    k.cone("item", night, (0, 0, 0.019), 0.098, 0.098, 0.004, segs=32)
    for i in range(24):
        a = i * math.pi / 12
        k.box("item", brass, (math.cos(a) * 0.105, math.sin(a) * 0.105, 0.022), (0.012 if i % 2 else 0.018, 0.003, 0.003), rot=(0, 0, math.degrees(a)))
    k.torus("item", brass, (0.0, 0.02, 0.024), 0.06, 0.004)
    for i in range(6):
        a = i * math.pi / 3 + 0.3
        k.limb("item", brass, (0, 0, 0.024), (math.cos(a) * 0.09, math.sin(a) * 0.09, 0.024), 0.003)
        k.ball("item", mat("re-star", "#fff2b0", 0.3, 2.0), (math.cos(a) * 0.085, math.sin(a) * 0.085, 0.026), 0.006)
    k.box("item", brass, (0, 0, 0.03), (0.22, 0.012, 0.005), rot=(0, 0, 30))
    k.ball("item", brass, (0, 0, 0.032), 0.01)
    k.cone("item", brass, (0, 0.13, 0.008), 0.025, 0.018, 0.016, segs=12)
    k.torus("item", brass, (0, 0.16, 0.012), 0.02, 0.005, rot=(90, 0, 0))
    out.append(k)
    # Thor's Hammer: a bevelled iron head with glowing runes, a leather-wrapped handle and a pommel with a loop
    k = Kit("relic-thors-hammer", x + 1.5)
    head = k.box("item", iron, (0, 0.07, 0.05), (0.18, 0.09, 0.09))
    bv = head.modifiers.new("bevel", "BEVEL")
    bv.width, bv.segments = 0.012, 2
    for s in (-1, 1):
        k.box("item", iron, (s * 0.095, 0.07, 0.05), (0.012, 0.1, 0.1))  # flared faces
        k.box("rune", rune, (s * 0.04, 0.07, 0.096), (0.006, 0.05, 0.002), rot=(0, 0, s * 20))
    k.box("rune", rune, (0, 0.07, 0.096), (0.05, 0.006, 0.002))
    k.limb("item", wood, (0, 0.02, 0.05), (0, -0.16, 0.05), 0.017)
    for i in range(6):
        k.torus("item", leather, (0, -0.04 - i * 0.02, 0.05), 0.02, 0.006, rot=(90, 0, 0))
    k.ball("item", iron, (0, -0.17, 0.05), 0.022)
    k.torus("item", leather, (0, -0.2, 0.05), 0.018, 0.004, rot=(0, 90, 0))
    out.append(k)
    return out


bpy.context.scene.render.engine = "BLENDER_EEVEE"
TEAM = mat("team", "#c0392b", 0.6)  # shown red in review; the client tints it
cols = {"grendel": grendel(-1.6), "genie": genie(-0.55), "boggart": boggart(0.45), "minotaur": minotaur(1.4)}
ref = wizard_ref(2.4)
rel = relics(-1.2)
for k in rel:
    for o in k.col.objects:
        o.location.y += 1.4
for k, budget in [(c, 5800) for c in cols.values()] + [(r, 1000) for r in rel]:
    fit(k, budget, keep=("body", "smoke") if k in cols.values() else ())
for k in list(cols.values()) + rel:  # noise spaces are helpers, not part of the model
    for o in [o for o in k.col.objects if o.type == "EMPTY"]:
        bpy.data.objects.remove(o)
result = {"tris": {n: tris(k.col) for n, k in cols.items()}, "relic_tris": {k.col.name: tris(k.col) for k in rel},
          "bodies": {n: len([o for o in k.col.objects if o.name.startswith("body")]) for n, k in cols.items()}}
SOLO = {n: k.col for n, k in cols.items()}
_shots = _SRC[_SRC.index("# ---- review renders") :]
_shots = _shots.replace("""for n, cx in (("grendel", -1.6), ("genie", -0.55), ("boggart", 0.45), ("minotaur", 1.4)):
    for v, az in""", """for n, cx in (("grendel", -1.6), ("genie", -0.55), ("boggart", 0.45), ("minotaur", 1.4)):
    for c in list(SOLO.values()) + [ref] + [r.col for r in rel]:
        c.hide_render = c is not SOLO[n]
    for v, az in""")
_shots = _shots.replace('shot("relics"', 'for c in list(SOLO.values()) + [ref] + [r.col for r in rel]:\n    c.hide_render = False\nshot("relics"')
exec(_shots.replace('source/mythology-blockout.blend', 'source/mythology-models.blend'), globals())
