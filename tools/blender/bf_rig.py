# Totem and Draconic, stage 4: rig and animate (wiz-war-pjh.1.23, pjh.1.24). Run on source/bf-textured.blend
# (bf_bake.py, textures approved 2026-12-13), with the helpers of mythology_rig.py (build_rig, bind, make_clips,
# export; poses are rotations about WORLD axes at rest: X+ leans an upright bone forward, X- swings a hanging limb
# forward, X+ lowers a forward-pointing bone (neck, head, jaw); Y- lifts a left wing, Y+ a right one).
#   creature-totem-spirit  a biped: legs, arms, and thunderbird wings on the chest. Clips from data/art/clips.json
#                          "creature" plus the client's punch (= attack) and evade. It walks with a wooden waddle and
#                          dies by sinking in place, legs folding, wings drooping (it must settle inside its square,
#                          before the client's death ghost fades at about frame 50).
#   creature-drake         a quadruped: neck, head and jaw, a three-bone tail, four legs and two-bone wings. Its attack
#                          is the fire breath (jaw open frames 10-20, for the breath effect); special rears up, wings
#                          wide, roaring (guarding a treasure); summon-in drops from the sky with wing beats.
#   spirit-<animal>        board objects: an `idle` loop (the client plays it by default) of the spirit hovering a
#                          little above its stake and turning gently; the raven also beats its half-open wings.
# The Drake's body and belly are weighted by distance to the bones (bone heat fails on its voxel body).
# Exports export/models/<id>.raw.glb and saves source/bf-rigged.blend.
import math

import bpy
from mathutils import Vector

g = globals()
SHARE = g.get("SHARE", "Y:/wiz-war-art")
_R = open(f"{SHARE}/scripts/mythology_rig.py").read()
exec(_R[: _R.index("\nbpy.context.scene.render.fps = FPS")], g)

OFFSET = {"totem-spirit": -1.0, "drake": 1.0}
g["OFFSET"] = OFFSET
ANIMALS = ["bear", "cat", "owl", "raven", "serpent", "wolf"]
SPIRIT_X = {a: -2.75 + i * 1.1 for i, a in enumerate(ANIMALS)}

RIGS = {
    "totem-spirit": lr({
        "root": ((0, 0, 0), (0, 0.1, 0), None),
        "hips": ((0, 0, 0.14), (0, 0, 0.35), "root"),
        "spine": ((0, 0, 0.35), (0, 0, 0.55), "hips"),
        "chest": ((0, 0, 0.55), (0, 0, 0.7), "spine"),
        "head": ((0, 0, 0.7), (0, -0.02, 0.95), "chest"),
        "upperarm.L": ((0.2, 0, 0.58), (0.25, -0.04, 0.42), "chest"),
        "forearm.L": ((0.25, -0.04, 0.42), (0.24, -0.1, 0.3), "upperarm.L"),
        "hand.L": ((0.24, -0.1, 0.3), (0.24, -0.14, 0.24), "forearm.L"),
        "thigh.L": ((0.09, 0, 0.13), (0.1, -0.01, 0.07), "hips"),
        "shin.L": ((0.1, -0.01, 0.07), (0.1, -0.01, 0.03), "thigh.L"),
        "foot.L": ((0.1, -0.01, 0.03), (0.1, -0.09, 0.02), "shin.L"),
        "wing.L": ((0.14, 0.05, 0.74), (0.32, 0.07, 0.9), "chest"),
        "wingtip.L": ((0.32, 0.07, 0.9), (0.5, 0.1, 0.76), "wing.L"),
    }),
    "drake": lr({
        "root": ((0, 0, 0), (0, 0.1, 0), None),
        "hips": ((0, 0.15, 0.27), (0, 0.0, 0.3), "root"),
        "chest": ((0, 0.0, 0.3), (0, -0.14, 0.34), "hips"),
        "neck": ((0, -0.14, 0.34), (0, -0.26, 0.48), "chest"),
        "head": ((0, -0.26, 0.48), (0, -0.42, 0.57), "neck"),
        "jaw": ((0, -0.33, 0.54), (0, -0.42, 0.51), "head"),
        "tail.1": ((0, 0.22, 0.24), (0.05, 0.42, 0.16), "hips"),
        "tail.2": ((0.05, 0.42, 0.16), (0.14, 0.55, 0.08), "tail.1"),
        "tail.3": ((0.14, 0.55, 0.08), (0.26, 0.58, 0.05), "tail.2"),
        "upperarm.L": ((0.11, -0.1, 0.27), (0.16, -0.12, 0.15), "chest"),
        "forearm.L": ((0.16, -0.12, 0.15), (0.16, -0.13, 0.04), "upperarm.L"),
        "hand.L": ((0.16, -0.13, 0.04), (0.16, -0.2, 0.02), "forearm.L"),
        "thigh.L": ((0.11, 0.17, 0.27), (0.16, 0.21, 0.15), "hips"),
        "shin.L": ((0.16, 0.21, 0.15), (0.16, 0.15, 0.04), "thigh.L"),
        "foot.L": ((0.16, 0.15, 0.04), (0.16, 0.08, 0.02), "shin.L"),
        "wing.L": ((0.1, -0.05, 0.36), (0.32, 0.0, 0.55), "chest"),
        "wingtip.L": ((0.32, 0.0, 0.55), (0.48, 0.12, 0.5), "wing.L"),
    }),
}
g["RIGS"] = RIGS


def wings(a, tip=None):
    """Both wings: a < 0 lifts, a > 0 lowers; the tips follow (or `tip`)."""
    t = a * 0.6 if tip is None else tip
    return {"wing.L": R(("Y", a)), "wing.R": R(("Y", -a)), "wingtip.L": R(("Y", t)), "wingtip.R": R(("Y", -t))}


def totem_clips():
    rest_w = wings(0)
    c = {}
    c["idle"] = (60, True, {0: merge(wings(0), {"hips": R(("Z", -3))}),
                            30: merge(wings(-8), {"hips": R(("Z", 3)), "head": R(("Z", 5), ("X", -2)), "loc:hips": (0, 0, 0.004)}),
                            60: merge(wings(0), {"hips": R(("Z", -3))})})
    walk = {}
    for f in (0, 3, 6, 9, 12, 15, 18):
        t = f / 18 * 2 * math.pi
        walk[f] = merge(wings(-4 * math.sin(2 * t)), {
            "thigh.L": R(("X", -20 * math.cos(t))), "thigh.R": R(("X", 20 * math.cos(t))),
            "hips": R(("Y", 6 * math.cos(t)), ("Z", 6 * math.cos(t))),  # a wooden waddle: rocking over each foot
            "chest": R(("Y", -3 * math.cos(t - 0.4))),
            "upperarm.L": R(("X", 14 * math.cos(t - 0.4))), "upperarm.R": R(("X", -14 * math.cos(t - 0.4))),
            "loc:hips": (0.012 * math.cos(t), 0, 0.012 * (1 - math.cos(2 * t)) / 2)})
    c["walk"] = (18, True, walk)
    c["attack"] = (27, False, {0: {}, 8: merge(wings(-28), both("upperarm", "X", -130), {"spine": R(("X", -12)), "head": R(("X", -8)), "loc:hips": (0, 0.02, 0.02)}),
                               12: merge(wings(18), both("upperarm", "X", -40), {"spine": R(("X", 20)), "chest": R(("X", 6)), "loc:hips": (0, -0.03, -0.01)}),
                               17: merge(wings(8), both("upperarm", "X", -30), {"spine": R(("X", 16))}), 27: rest_w})
    c["punch"] = c["attack"]
    c["hit"] = (18, False, {0: {}, 3: merge(wings(-18), {"spine": R(("X", -14)), "head": R(("X", -10)), "upperarm.L": R(("Y", 20)), "upperarm.R": R(("Y", -20)), "loc:hips": (0, 0.03, 0)}),
                            8: merge(wings(6), {"spine": R(("X", 4))}), 18: {}})
    c["evade"] = (18, False, {0: {}, 6: merge(wings(-14), {"loc:hips": (0.08, 0, 0.03), "hips": R(("Y", 12))}), 18: {}})
    # death: it sinks where it stands, legs folding under, bowing forward, wings drooping; settled by frame 40
    down = merge(wings(40, 20), {"thigh.L": R(("X", -70)), "thigh.R": R(("X", -70)), "shin.L": R(("X", 95)), "shin.R": R(("X", 95)),
                                 "loc:hips": (0, 0.02, -0.1), "spine": R(("X", 22)), "head": R(("X", 18)),
                                 "upperarm.L": R(("Y", 12)), "upperarm.R": R(("Y", -12))})
    c["death"] = (66, False, {0: {}, 8: merge(wings(-12), {"spine": R(("X", -10)), "head": R(("X", -14))}),
                              24: merge(wings(25, 10), {"thigh.L": R(("X", -40)), "thigh.R": R(("X", -45)), "shin.L": R(("X", 50)), "shin.R": R(("X", 55)), "loc:hips": (0, 0.01, -0.05), "spine": R(("X", 12))}),
                              36: merge(down, {"loc:hips": (0, 0.02, -0.105)}), 40: down, 66: down})
    c["summon-in"] = (27, False, {0: merge(wings(30), {"scale:root": 0.05, "root": R(("Z", -180))}), 14: merge(wings(-30), {"scale:root": 1.1, "root": R(("Z", -20))}),
                                  20: merge(wings(-10), {"scale:root": 0.97}), 27: {}})
    c["stunned"] = (48, True, {0: {"head": R(("Y", 10)), "chest": R(("Y", 4))}, 24: merge(wings(10), {"head": R(("Y", -10)), "chest": R(("Y", -4))}), 48: {"head": R(("Y", 10)), "chest": R(("Y", 4))}})
    return c


def drake_clips():
    c = {}
    c["idle"] = (60, True, {0: merge(wings(0), {"tail.2": R(("Z", -6)), "tail.3": R(("Z", -8))}),
                            20: merge(wings(-5), {"neck": R(("X", -5)), "head": R(("Z", 8)), "tail.2": R(("Z", 4)), "tail.3": R(("Z", 8)), "loc:hips": (0, 0, 0.005)}),
                            40: merge(wings(2), {"neck": R(("X", -2)), "head": R(("Z", -6)), "tail.2": R(("Z", 6)), "tail.3": R(("Z", 10))}),
                            60: merge(wings(0), {"tail.2": R(("Z", -6)), "tail.3": R(("Z", -8))})})
    walk = {}
    for f in (0, 3, 6, 9, 12, 15, 18):
        t = f / 18 * 2 * math.pi
        s = 24
        walk[f] = merge(wings(-3 * math.sin(2 * t)), {
            # a trot: the left fore and right hind together
            "upperarm.L": R(("X", -s * math.cos(t))), "thigh.R": R(("X", -s * math.cos(t))),
            "upperarm.R": R(("X", s * math.cos(t))), "thigh.L": R(("X", s * math.cos(t))),
            "forearm.L": R(("X", s * 0.8 * max(0.0, math.sin(t)))), "forearm.R": R(("X", s * 0.8 * max(0.0, -math.sin(t)))),
            "shin.R": R(("X", -s * 0.8 * max(0.0, math.sin(t)))), "shin.L": R(("X", -s * 0.8 * max(0.0, -math.sin(t)))),
            "hips": R(("Z", 5 * math.cos(t))), "chest": R(("Z", -6 * math.cos(t - 0.3))),
            "neck": R(("Z", 4 * math.cos(t - 0.8)), ("X", -2 * math.sin(2 * t))), "head": R(("X", 2 * math.sin(2 * t - 0.5))),
            "tail.1": R(("Z", -8 * math.cos(t - 0.8))), "tail.2": R(("Z", -10 * math.cos(t - 1.3))), "tail.3": R(("Z", -12 * math.cos(t - 1.8))),
            "loc:hips": (0, 0, 0.01 * (1 - math.cos(2 * t)) / 2)})
    c["walk"] = (18, True, walk)
    # attack: the fire breath. Rears back and draws in (wings lifting), then snaps the neck forward with the jaw
    # wide, holding the breath from frame 10 to 20
    breath = merge(wings(10), {"neck": R(("X", 16)), "head": R(("X", 6)), "jaw": R(("X", 32)), "chest": R(("X", 4)), "loc:hips": (0, -0.02, 0)})
    c["attack"] = (27, False, {0: {}, 7: merge(wings(-26), {"neck": R(("X", -24)), "head": R(("X", -14)), "chest": R(("X", -8)), "loc:hips": (0, 0.02, 0.01), "tail.1": R(("X", 8))}),
                               10: breath, 16: merge(breath, {"neck": R(("X", 14), ("Z", 6))}), 20: merge(breath, {"neck": R(("X", 12), ("Z", -6))}),
                               24: merge(wings(2), {"jaw": R(("X", 6))}), 27: {}})
    c["punch"] = c["attack"]
    c["hit"] = (18, False, {0: {}, 3: merge(wings(-22), {"neck": R(("X", -16)), "head": R(("X", -10)), "jaw": R(("X", 14)), "loc:hips": (0, 0.03, 0), "tail.2": R(("Z", 14))}),
                            9: merge(wings(6), {"neck": R(("X", 4))}), 18: {}})
    c["evade"] = (18, False, {0: {}, 6: merge(wings(-30), {"loc:hips": (0.08, 0, 0.04), "hips": R(("Y", 10))}), 18: {}})
    # death: legs buckle, it slumps onto its side in place, the neck and head sink to the floor, the wings fold
    # over and the tail curls; settled by frame 40
    down = merge(wings(32, 30), {"upperarm.L": R(("X", -40)), "upperarm.R": R(("X", -40)), "forearm.L": R(("X", 70)), "forearm.R": R(("X", 70)),
                                 "thigh.L": R(("X", 55)), "thigh.R": R(("X", 55)), "shin.L": R(("X", -90)), "shin.R": R(("X", -90)),
                                 "loc:hips": (0, 0, -0.13), "hips": R(("Y", 22)), "neck": R(("X", 34), ("Z", 20)), "head": R(("X", 16), ("Y", 20)),
                                 "jaw": R(("X", 10)), "tail.1": R(("Z", 20)), "tail.2": R(("Z", 25)), "tail.3": R(("Z", 30))})
    c["death"] = (66, False, {0: {}, 6: merge(wings(-28), {"neck": R(("X", -22)), "head": R(("X", -10)), "jaw": R(("X", 28))}),
                              20: merge(wings(15, 10), {"upperarm.L": R(("X", -20)), "upperarm.R": R(("X", -20)), "forearm.L": R(("X", 35)), "forearm.R": R(("X", 35)),
                                                        "thigh.L": R(("X", 25)), "thigh.R": R(("X", 25)), "shin.L": R(("X", -45)), "shin.R": R(("X", -45)),
                                                        "loc:hips": (0, 0, -0.06), "neck": R(("X", 20)), "jaw": R(("X", 12))}),
                              34: merge(down, {"loc:hips": (0, 0, -0.135), "neck": R(("X", 38), ("Z", 20))}), 40: down, 66: down})
    # summon-in: it drops from above with its wings beating, lands with a crouch and folds them
    c["summon-in"] = (27, False, {0: merge(wings(-35), {"loc:root": (0, 0, 0.5), "scale:root": 0.6}), 5: merge(wings(25), {"loc:root": (0, 0, 0.32), "scale:root": 0.85}),
                                  10: merge(wings(-30), {"loc:root": (0, 0, 0.14), "scale:root": 1.0}), 15: merge(wings(15), {"loc:root": (0, 0, 0.0), "loc:hips": (0, 0, -0.03), "neck": R(("X", 10))}),
                                  20: merge(wings(-6), {"neck": R(("X", -6))}), 27: {}})
    c["stunned"] = (48, True, {0: {"head": R(("Y", 12)), "neck": R(("Z", 6))}, 24: merge(wings(8), {"head": R(("Y", -12)), "neck": R(("Z", -6))}), 48: {"head": R(("Y", 12)), "neck": R(("Z", 6))}})
    # special: guarding a treasure, it rears up on its hind legs, wings wide, and roars
    c["special"] = (27, False, {0: {}, 10: merge(wings(-40), {"hips": R(("X", -22)), "chest": R(("X", -10)), "neck": R(("X", -18)), "head": R(("X", -8)), "jaw": R(("X", 34)),
                                                             "upperarm.L": R(("X", -50)), "upperarm.R": R(("X", -50)), "loc:hips": (0, 0.03, 0.05)}),
                                18: merge(wings(-36), {"hips": R(("X", -20)), "neck": R(("X", -14)), "jaw": R(("X", 30)), "upperarm.L": R(("X", -45)), "upperarm.R": R(("X", -45)), "loc:hips": (0, 0.03, 0.045)}),
                                27: {}})
    return c


def biped_clips(kind):  # noqa: F811 (make_clips asks for this by name)
    return totem_clips() if kind == "totem-spirit" else drake_clips()


g["biped_clips"] = biped_clips


def distance_weights(o, rig, falloff=4.0, n=3):
    """Weights by distance to each deforming bone (its segment), blended over the nearest n bones. For meshes where
    bone heat fails silently (the Drake's voxel body came out unweighted, so it didn't move)."""
    bones = [(b.name, rig.matrix_world @ b.head_local, rig.matrix_world @ b.tail_local) for b in rig.data.bones if b.use_deform]
    for vg in list(o.vertex_groups):
        o.vertex_groups.remove(vg)
    groups = {b[0]: o.vertex_groups.new(name=b[0]) for b in bones}
    mw = o.matrix_world
    for v in o.data.vertices:
        p = mw @ v.co
        ds = []
        for name, h, t in bones:
            d = t - h
            u = max(0.0, min(1.0, (p - h).dot(d) / max(1e-9, d.length_squared)))
            ds.append(((h + d * u - p).length, name))
        ds.sort()
        ws = [(1.0 / max(1e-4, d) ** falloff, name) for d, name in ds[:n]]
        tot = sum(w for w, _ in ws)
        for w, name in ws:
            groups[name].add([v.index], w / tot, "REPLACE")
    if not any(m.type == "ARMATURE" for m in o.modifiers):
        m = o.modifiers.new("rig", "ARMATURE")
        m.object = rig
    if o.parent is not rig:
        keep = o.matrix_world.copy()
        o.parent = rig
        o.matrix_world = keep


def spirit_idle(animal):
    """The spirit hovers a little over its stake and turns gently (an object action, `idle`, 60 frames)."""
    col = bpy.data.collections[f"spirit-{animal}"]
    body = next(o for o in col.objects if o.name.startswith("spirit"))
    # turn about the stake's axis: move the body's origin onto it, and carry the serpent's tongue along
    sc = bpy.context.scene
    sc.cursor.location = (SPIRIT_X[animal], 0, body.location.z)
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    body.select_set(True)
    bpy.context.view_layer.objects.active = body
    bpy.ops.object.origin_set(type="ORIGIN_CURSOR")
    for o in [o for o in col.objects if o.name.startswith("tongue")]:
        mw = o.matrix_world.copy()
        o.parent = body
        o.matrix_world = mw
    parts = [body]
    acts = []
    for o in parts:
        o.animation_data_clear()
        o.animation_data_create()
        old = bpy.data.actions.get(f"{o.name}:idle")
        if old:
            bpy.data.actions.remove(old)
        act = bpy.data.actions.new(f"{o.name}:idle")
        o.animation_data.action = act
        z0, r0 = o.location.z, o.rotation_euler.z
        # turn about the stake's axis: the object's origin is at the stake (merge() keeps the kit origin)
        for f, dz, rz in ((0, 0.0, -5), (15, 0.012, 0), (30, 0.02, 5), (45, 0.012, 0), (60, 0.0, -5)):
            o.location.z = z0 + dz
            o.rotation_euler.z = r0 + math.radians(rz)
            o.keyframe_insert("location", index=2, frame=f)
            o.keyframe_insert("rotation_euler", index=2, frame=f)
        o.location.z, o.rotation_euler.z = z0, r0
        act.frame_range = (0, 60)
        o.animation_data.action = None
        tr = o.animation_data.nla_tracks.new()
        tr.name = "idle"
        tr.strips.new("idle", 0, act)
        acts.append(act)
    return acts


def export_spirit(animal):
    col = bpy.data.collections[f"spirit-{animal}"]
    x = SPIRIT_X[animal]
    roots = [o for o in col.objects if o.parent is None]
    for o in roots:
        o.location.x -= x
    team = next((m for o in col.objects if o.type == "MESH" for m in o.data.materials if m and m.name.startswith("team")), None)
    orig = bpy.data.materials.get("team")
    if team and team is not orig:
        if orig:
            orig.name = "team~"
        team.name = "team"
    acts = {}
    for o in col.objects:
        if o.animation_data:
            for t in o.animation_data.nla_tracks:
                for s in t.strips:
                    acts[s.action] = s.action.name
                    s.action.name = "idle"
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        o.select_set(o.name in col.objects)
    path = f"{SHARE}/export/models/spirit-{animal}.raw.glb"
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=False,
                              export_animations=True, export_animation_mode="NLA_TRACKS", export_draco_mesh_compression_enable=False)
    for a, n in acts.items():
        a.name = n
    if team and orig:
        team.name = f"team@spirit-{animal}"
        orig.name = "team"
    for o in roots:
        o.location.x += x
    return path


bpy.context.scene.render.fps = FPS
# the creatures stood behind the spirits (y = 1.6) for review: put them on y = 0, where build_rig expects them
for kind in OFFSET:
    for o in bpy.data.collections[f"creature-{kind}"].objects:
        if o.parent is None and o.location.y > 0.8:
            o.location.y -= 1.6
result = {}
for kind in g.get("KINDS_BF", list(OFFSET)):
    col, rig = build_rig(kind)
    r = bind(col, rig)
    if kind == "drake":
        for o in [o for o in col.objects if o.type == "MESH" and o.name.split(".")[0] in ("body", "belly")]:
            distance_weights(o, rig)
    r["clips"] = make_clips(kind, rig)
    r["export"] = export(kind, col, rig)
    r["bones"] = len(rig.data.bones)
    result[kind] = r
for a in ANIMALS:
    spirit_idle(a)
    result[f"spirit-{a}"] = export_spirit(a)
bpy.ops.wm.save_as_mainfile(filepath=f"{SHARE}/source/bf-rigged.blend")
