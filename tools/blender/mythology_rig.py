# Mythology creatures, stage 3: rig and animate (wiz-war-pjh.1.21). Run on source/mythology-textured.blend (the
# approved stage 2b textures). Each creature gets a small armature (under 30 bones: root, hips, spine, chest, head,
# arms, hands, legs and feet; the Genie a smoke tail instead of legs and his lamp on the root), the body, clothes,
# hair and smoke weighted with automatic weights and the small rigid parts (claws, horns, eyes, jewellery, props)
# bound whole to their nearest bone. Clips follow data/art/clips.json "creature" (idle, walk, attack, hit, death,
# summon-in; optional special and stunned), plus the names the client asks for today (punch = attack, evade): one
# action each on its own NLA track, in place, 30 fps. Poses are written as rotations about WORLD axes at rest (X:
# +leans forward for upright bones, -swings a hanging arm forward), so they read the same on every rig. Exports
# export/models/creature-<kind>.raw.glb and saves source/mythology-rigged.blend.
import math

import bpy
from mathutils import Matrix, Quaternion, Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
FPS = 30
OFFSET = {"grendel": -1.6, "genie": -0.55, "boggart": 0.45, "minotaur": 1.4}
KINDS = globals().get("KINDS", list(OFFSET))


def lr(d):
    """Mirror a {name: (head, tail, parent)} dict for names with .L into .R."""
    out = {}
    for n, (h, t, p) in d.items():
        out[n] = (h, t, p)
        if n.endswith(".L"):
            out[n[:-2] + ".R"] = ((-h[0], h[1], h[2]), (-t[0], t[1], t[2]), p[:-2] + ".R" if p and p.endswith(".L") else p)
    return out


def biped(hips, spine, chest, head, shoulder, elbow, wrist, fingers, hip, knee, ankle, toe):
    return lr({
        "root": ((0, 0, 0), (0, 0.1, 0), None),
        "hips": (hips, spine, "root"),
        "spine": (spine, chest, "hips"),
        "chest": (chest, head[0], "spine"),
        "head": (head[0], head[1], "chest"),
        "upperarm.L": (shoulder, elbow, "chest"),
        "forearm.L": (elbow, wrist, "upperarm.L"),
        "hand.L": (wrist, fingers, "forearm.L"),
        "thigh.L": (hip, knee, "hips"),
        "shin.L": (knee, ankle, "thigh.L"),
        "foot.L": (ankle, toe, "shin.L"),
    })


RIGS = {
    "grendel": biped((0, 0.02, 0.26), (0, 0.0, 0.42), (0, -0.02, 0.55), ((0, -0.13, 0.6), (0, -0.17, 0.72)),
                     (0.3, -0.02, 0.6), (0.36, -0.07, 0.36), (0.36, -0.12, 0.15), (0.36, -0.17, 0.03),
                     (0.1, 0.0, 0.27), (0.12, -0.01, 0.16), (0.13, -0.02, 0.07), (0.14, -0.15, 0.03)),
    "boggart": biped((0, 0, 0.09), (0, 0, 0.17), (0, 0, 0.24), ((0, -0.02, 0.27), (0, -0.02, 0.44)),
                     (0.07, 0, 0.25), (0.12, -0.03, 0.17), (0.13, -0.05, 0.11), (0.13, -0.08, 0.06),
                     (0.04, 0, 0.08), (0.045, -0.005, 0.05), (0.05, -0.01, 0.02), (0.05, -0.09, 0.012)),
    "minotaur": biped((0, 0, 0.24), (0, 0, 0.38), (0, 0, 0.53), ((0, -0.04, 0.58), (0, -0.08, 0.8)),
                      (0.24, 0, 0.53), (0.29, -0.03, 0.36), (0.3, -0.05, 0.24), (0.3, -0.08, 0.13),
                      (0.08, 0, 0.19), (0.085, -0.005, 0.13), (0.09, -0.01, 0.06), (0.09, -0.08, 0.02)),
    "genie": lr({
        "root": ((0, 0, 0), (0, 0.1, 0), None),
        "lamp": ((0, 0.02, 0.0), (0, 0.02, 0.1), "root"),
        "tail.1": ((0, -0.15, 0.1), (0, -0.07, 0.24), "root"),
        "tail.2": ((0, -0.07, 0.24), (0, -0.02, 0.35), "tail.1"),
        "hips": ((0, -0.02, 0.35), (0, 0, 0.46), "tail.2"),
        "chest": ((0, 0, 0.46), (0, -0.01, 0.67), "hips"),
        "head": ((0, -0.01, 0.67), (0, -0.02, 0.92), "chest"),
        "upperarm.L": ((0.22, 0, 0.62), (0.21, -0.08, 0.47), "chest"),
        "forearm.L": ((0.21, -0.08, 0.47), (-0.08, -0.15, 0.52), "upperarm.L"),
        "hand.L": ((-0.08, -0.15, 0.52), (-0.15, -0.17, 0.54), "forearm.L"),
    }),
}

# ---------------------------------------------------------------------------------------------- clips
# A pose: {bone: ("X"/"Y"/"Z" world axis, degrees)} or a list of those, plus "loc:<bone>": (x, y, z) and
# "scale:<bone>": s. Keys: {frame: pose}; missing bones are at rest.
def R(*pairs):
    return list(pairs)


def both(name, axis, deg, mirror_sign=1):
    return {f"{name}.L": R((axis, deg)), f"{name}.R": R((axis, deg * mirror_sign))}


def merge(*ps):
    out = {}
    for p in ps:
        for k, v in p.items():
            out[k] = (out.get(k, []) + v) if isinstance(v, list) and isinstance(out.get(k), list) else v
    return out


def walk_cycle(stride, arm, bob, lean=4, frames=18):
    h = frames // 2
    a = merge({"thigh.L": R(("X", -stride)), "thigh.R": R(("X", stride)), "shin.L": R(("X", stride * 0.4)), "upperarm.L": R(("X", arm)),
               "upperarm.R": R(("X", -arm)), "spine": R(("X", lean), ("Z", 4)), "loc:hips": (0, 0, 0)})
    b = merge({"thigh.L": R(("X", stride)), "thigh.R": R(("X", -stride)), "shin.R": R(("X", stride * 0.4)), "upperarm.L": R(("X", -arm)),
               "upperarm.R": R(("X", arm)), "spine": R(("X", lean), ("Z", -4)), "loc:hips": (0, 0, 0)})
    up = lambda p: merge(p, {"loc:hips": (0, 0, bob)})  # noqa: E731
    return {0: a, h // 2: up(a), h: b, h + h // 2: up(b), frames: a}


def biped_clips(kind):
    heavy = kind in ("grendel", "minotaur")
    st = {"grendel": 22, "minotaur": 26, "boggart": 32}[kind]
    clips = {
        "idle": (60, True, {0: {}, 30: {"spine": R(("X", 3)), "chest": R(("X", 2)), "head": R(("X", -3), ("Z", 4)), "upperarm.L": R(("Y", 3)), "upperarm.R": R(("Y", -3)), "loc:hips": (0, 0, -0.004)}, 60: {}}),
        "walk": (18, True, walk_cycle(st, 18 if heavy else 26, 0.012 if heavy else 0.018, 8 if kind == "grendel" else 4)),
        "hit": (18, False, {0: {}, 4: {"spine": R(("X", -16)), "chest": R(("X", -8)), "head": R(("X", -14)), "upperarm.L": R(("Y", 18)), "upperarm.R": R(("Y", -18)), "loc:hips": (0, 0.04, 0)}, 18: {}}),
        "evade": (18, False, {0: {}, 6: {"loc:hips": (0.09, 0.02, -0.01), "spine": R(("Y", 14)), "head": R(("Y", -8))}, 18: {}}),
        "death": (66, False, {0: {}, 10: {"spine": R(("X", -12)), "head": R(("X", -20)), "upperarm.L": R(("Y", 30)), "upperarm.R": R(("Y", -30))},
                              30: {"root": R(("X", -45)), "spine": R(("X", -10)), "thigh.L": R(("X", -20)), "thigh.R": R(("X", -30)), "upperarm.L": R(("Y", 50)), "upperarm.R": R(("Y", -50))},
                              44: {"root": R(("X", -86)), "head": R(("X", -10), ("Z", 20)), "thigh.L": R(("X", -35)), "thigh.R": R(("X", -45)), "upperarm.L": R(("Y", 70)), "upperarm.R": R(("Y", -70))},
                              66: {"root": R(("X", -88)), "head": R(("X", -12), ("Z", 25)), "thigh.L": R(("X", -35)), "thigh.R": R(("X", -45)), "upperarm.L": R(("Y", 72)), "upperarm.R": R(("Y", -72))}}),
        "summon-in": (27, False, {0: {"scale:root": 0.05, "root": R(("Z", -180))}, 14: {"scale:root": 1.12, "root": R(("Z", -20))}, 20: {"scale:root": 0.96}, 27: {}}),
        "stunned": (48, True, {0: {"head": R(("Y", 10)), "spine": R(("Y", 4))}, 24: {"head": R(("Y", -10)), "spine": R(("Y", -4))}, 48: {"head": R(("Y", 10)), "spine": R(("Y", 4))}}),
    }
    if kind == "grendel":
        # attack: rears up and swipes both clawed arms down; special: a double-fisted smash (walls)
        clips["attack"] = (27, False, {0: {}, 9: merge(both("upperarm", "X", -150), {"spine": R(("X", -18)), "head": R(("X", -10))}), 14: merge(both("upperarm", "X", -40), both("forearm", "X", -20), {"spine": R(("X", 22))}), 27: {}})
        clips["special"] = (27, False, {0: {}, 10: merge(both("upperarm", "X", -170), {"spine": R(("X", -20)), "loc:hips": (0, 0, 0.03)}), 15: merge(both("upperarm", "X", -30), {"spine": R(("X", 30)), "loc:hips": (0, 0, -0.04)}), 27: {}})
    elif kind == "minotaur":
        # attack: a two-handed overhead chop with the labrys; special: the charge, head down, horns first
        clips["attack"] = (27, False, {0: {}, 10: merge(both("upperarm", "X", -160), {"spine": R(("X", -15)), "head": R(("X", -8))}), 15: merge(both("upperarm", "X", -35), {"spine": R(("X", 25))}), 27: {}})
        clips["special"] = (27, False, {0: {}, 6: merge(walk_cycle(40, 30, 0.03, 30)[0], {"head": R(("X", 28))}), 12: merge(walk_cycle(40, 30, 0.03, 30)[9], {"head": R(("X", 30))}),
                                        18: merge(walk_cycle(40, 30, 0.03, 30)[0], {"head": R(("X", 30))}), 27: {}})
    else:
        # attack: a quick scratch with the right hand; special: crouch and snatch something off the floor
        clips["attack"] = (27, False, {0: {}, 8: {"upperarm.R": R(("X", -120), ("Y", -20)), "spine": R(("X", -10), ("Z", 15))}, 13: {"upperarm.R": R(("X", -30)), "spine": R(("X", 20), ("Z", -10))}, 27: {}})
        clips["special"] = (27, False, {0: {}, 10: merge(both("upperarm", "X", -50), {"spine": R(("X", 40)), "thigh.L": R(("X", -40)), "thigh.R": R(("X", -40)), "shin.L": R(("X", 60)), "shin.R": R(("X", 60)), "loc:hips": (0, 0.02, -0.03)}), 27: {}})
    clips["punch"] = clips["attack"]
    return clips


def genie_clips():
    bob = lambda z: {"loc:hips": (0, 0, z)}  # noqa: E731
    sway = lambda d: {"tail.1": R(("Y", d)), "tail.2": R(("Y", -d * 1.3))}  # noqa: E731
    return {
        "idle": (60, True, {0: merge(bob(0), sway(6)), 30: merge(bob(0.025), sway(-6), {"head": R(("Z", 6))}), 60: merge(bob(0), sway(6))}),
        # drifting: he leans into the way he goes, the smoke trailing
        "walk": (18, True, {0: merge(bob(0.01), sway(10), {"tail.1": R(("X", -12)), "hips": R(("X", 10))}), 9: merge(bob(0.03), sway(-10), {"tail.1": R(("X", -14)), "hips": R(("X", 10))}),
                            18: merge(bob(0.01), sway(10), {"tail.1": R(("X", -12)), "hips": R(("X", 10))})}),
        # attack (a cast): he draws back, then thrusts his folded arms and chest forward with a lunge of smoke
        "attack": (27, False, {0: {}, 8: merge(bob(0.03), {"hips": R(("X", -14)), "head": R(("X", -6)), "upperarm.L": R(("Y", 18)), "upperarm.R": R(("Y", -18)), "tail.1": R(("X", 8))}),
                               14: merge(bob(0.0), {"hips": R(("X", 18)), "head": R(("X", 6)), "upperarm.L": R(("X", -40)), "upperarm.R": R(("X", -40)), "tail.1": R(("X", -16))}), 27: {}}),
        "hit": (18, False, {0: {}, 4: merge(bob(0.03), {"hips": R(("X", -14)), "head": R(("X", -12)), "tail.1": R(("X", 10))}), 18: {}}),
        "evade": (18, False, {0: {}, 6: {"tail.1": R(("Y", 25)), "hips": R(("Y", -15)), "loc:hips": (0.05, 0, 0.03)}, 18: {}}),
        # death: he spins down and is drawn back into his lamp
        "death": (66, False, {0: {}, 20: merge(bob(0.04), {"hips": R(("Z", 90))}), 45: {"hips": R(("Z", 300)), "scale:tail.1": 0.4, "loc:hips": (0, 0, -0.1)},
                              66: {"hips": R(("Z", 360)), "scale:tail.1": 0.02, "loc:hips": (0, 0, -0.1)}}),
        # summon-in: he pours up out of the lamp
        "summon-in": (27, False, {0: {"scale:tail.1": 0.02, "tail.1": R(("Z", -120))}, 16: {"scale:tail.1": 1.1, "tail.1": R(("Z", 20))}, 27: {}}),
        "stunned": (48, True, {0: merge(sway(12), {"head": R(("Y", 10))}), 24: merge(sway(-12), {"head": R(("Y", -10))}), 48: merge(sway(12), {"head": R(("Y", 10))})}),
        "special": None,
    }


def genie_all():
    c = genie_clips()
    c["punch"] = c["attack"]
    c["special"] = c["attack"]  # his special is a cast
    return c


# ---------------------------------------------------------------------------------------------- build
def build_rig(kind):
    col = bpy.data.collections[f"creature-{kind}"]
    for o in [o for o in col.objects if o.type == "ARMATURE"]:
        bpy.data.objects.remove(o)
    x = OFFSET[kind]
    arm = bpy.data.armatures.new(f"creature-{kind}-rig")
    rig = bpy.data.objects.new(f"creature-{kind}-rig", arm)
    rig.location = (x, 0, 0)
    col.objects.link(rig)
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    for n, (h, t, p) in RIGS[kind].items():
        eb = arm.edit_bones.new(n)
        eb.head, eb.tail, eb.roll = h, t, 0
    for n, (h, t, p) in RIGS[kind].items():
        if p:
            arm.edit_bones[n].parent = arm.edit_bones[p]
    bpy.ops.object.mode_set(mode="OBJECT")
    for b in arm.bones:
        b.use_deform = b.name not in ("root",)
    return col, rig


SOFT = ("body", "loincloth", "coat", "kilt", "hair", "smoke", "turban", "sash", "beard")


def bind(col, rig):
    meshes = [o for o in col.objects if o.type == "MESH"]
    soft = [o for o in meshes if o.name.split(".")[0] in SOFT]
    rigid = [o for o in meshes if o not in soft]
    # soft parts: automatic (bone heat) weights
    for o in bpy.context.view_layer.objects:
        o.select_set(False)
    for o in soft:
        o.select_set(True)
    rig.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    # rigid parts: whole to the nearest deforming bone
    bones = [(b.name, rig.matrix_world @ b.head_local, rig.matrix_world @ b.tail_local) for b in rig.data.bones if b.use_deform]

    def nearest(p):
        best = None
        for n, h, t in bones:
            d = t - h
            u = max(0.0, min(1.0, (p - h).dot(d) / max(1e-9, d.length_squared)))
            dist = (h + d * u - p).length
            if best is None or dist < best[0]:
                best = (dist, n)
        return best[1]

    for o in rigid:
        c = sum((o.matrix_world @ v.co for v in o.data.vertices), Vector()) / max(1, len(o.data.vertices))
        name = o.name.split(".")[0]
        bone = "lamp" if name == "lamp" else nearest(c)
        if name in ("axe", "axe-blade"):
            bone = "hand.R"
        mw = o.matrix_world.copy()
        o.parent = rig
        o.matrix_world = mw
        vg = o.vertex_groups.get(bone) or o.vertex_groups.new(name=bone)
        vg.add([v.index for v in o.data.vertices], 1.0, "REPLACE")
        m = o.modifiers.new("rig", "ARMATURE")
        m.object = rig
    return {"soft": [o.name for o in soft], "rigid": len(rigid)}


def pose_quat(rig, bone, rots):
    """Rotations about world axes at rest, as the pose bone's local quaternion."""
    b = rig.data.bones[bone]
    rest = (rig.matrix_world.to_3x3() @ b.matrix_local.to_3x3()).normalized()
    q = Quaternion()
    for axis, deg in rots:
        w = Vector({"X": (1, 0, 0), "Y": (0, 1, 0), "Z": (0, 0, 1)}[axis])
        local = (rest.inverted() @ w).normalized()
        q = Quaternion(local, math.radians(deg)) @ q
    return q


def make_clips(kind, rig):
    clips = genie_all() if kind == "genie" else biped_clips(kind)
    rig.animation_data_create()
    for t in list(rig.animation_data.nla_tracks):
        rig.animation_data.nla_tracks.remove(t)
    for pb in rig.pose.bones:
        pb.rotation_mode = "QUATERNION"
    made = []
    for cn, spec in clips.items():
        if spec is None:
            continue
        frames, loop, keys = spec
        old = bpy.data.actions.get(f"{kind}:{cn}")
        if old:
            bpy.data.actions.remove(old)
        act = bpy.data.actions.new(f"{kind}:{cn}")
        act.use_fake_user = True
        rig.animation_data.action = act
        prev = {}
        for f in sorted(keys):
            pose = keys[f]
            for pb in rig.pose.bones:
                rots = pose.get(pb.name, [])
                q = pose_quat(rig, pb.name, rots) if rots else Quaternion()
                if pb.name in prev and prev[pb.name].dot(q) < 0:
                    q = -q
                prev[pb.name] = q.copy()
                pb.rotation_quaternion = q
                loc = pose.get(f"loc:{pb.name}")
                if loc is not None:
                    # world offset to the bone's local space
                    rest = rig.data.bones[pb.name].matrix_local.to_3x3()
                    pb.location = rest.inverted() @ Vector(loc)
                else:
                    pb.location = (0, 0, 0)
                s = pose.get(f"scale:{pb.name}", 1.0)
                pb.scale = (s, s, s)
                for path in ("rotation_quaternion", "location", "scale"):
                    pb.keyframe_insert(path, frame=f)
        act.frame_range = (0, frames)
        act.use_frame_range = True
        rig.animation_data.action = None
        track = rig.animation_data.nla_tracks.new()
        track.name = cn
        track.strips.new(cn, 0, act)
        track.mute = True
        made.append(cn)
    for pb in rig.pose.bones:
        pb.rotation_quaternion, pb.location, pb.scale = (1, 0, 0, 0), (0, 0, 0), (1, 1, 1)
    rig.animation_data.action = bpy.data.actions[f"{kind}:idle"]
    return made


def export(kind, col, rig):
    x = OFFSET[kind]
    rig.location.x -= x
    roots = [o for o in col.objects if o.parent is None and o is not rig]
    for o in roots:
        o.location.x -= x
    # the team copy goes out as "team"
    team = next((m for o in col.objects if o.type == "MESH" for m in o.data.materials if m and m.name.startswith("team")), None)
    orig = bpy.data.materials.get("team")
    if team and team is not orig:
        if orig:
            orig.name = "team~"
        team.name = "team"
    # the actions go out under their clip names
    renamed = []
    for t in rig.animation_data.nla_tracks:
        for s in t.strips:
            if s.action and s.action.name.startswith(f"{kind}:"):
                renamed.append(s.action)
                s.action.name = t.name
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        o.select_set(o.name in col.objects)
    path = f"{SHARE}/export/models/creature-{kind}.raw.glb"
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=False,
                              export_animations=True, export_animation_mode="NLA_TRACKS", export_draco_mesh_compression_enable=False)
    for a in renamed:
        a.name = f"{kind}:{a.name}"
    if team and orig:
        team.name = f"team@creature-{kind}"
        orig.name = "team"
    rig.location.x += x
    for o in roots:
        o.location.x += x
    return path


bpy.context.scene.render.fps = FPS
result = {}
for kind in KINDS:
    col, rig = build_rig(kind)
    r = bind(col, rig)
    r["clips"] = make_clips(kind, rig)
    r["export"] = export(kind, col, rig)
    r["bones"] = len(rig.data.bones)
    result[kind] = r
bpy.ops.wm.save_as_mainfile(filepath=f"{SHARE}/source/mythology-rigged.blend")
