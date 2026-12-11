# The tutorial guide wizard (wiz-war-3e3.4.2.7): a mentor built from the wizard kit (wizard.py) with its own
# look - big spectacles, a long beard with a visible mouth for lip sync, a star-patterned robe and an owl
# familiar - its own clips (data/art/clips.json "guide") and viseme shape keys. Run inside Blender:
#   g = {"SHARE": "Y:/wiz-war-art"}; exec(open(f"{SHARE}/scripts/guide.py").read(), g)
# Settings (globals): LOOKS (which concepts to build, default ["a"]), CLIPS_ON (build the clips, default True).
# Each look builds collection "guide" (one look) or "guide-<look>" (several) with armature "<collection>-rig".
# Viseme shape keys on the "mouth" mesh: viseme-A, viseme-E, viseme-O, viseme-MBP (the basis is rest).
import math

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

g = globals()
SHARE = g.get("SHARE", "Y:/wiz-war-art")
SRC = open(f"{SHARE}/scripts/wizard.py").read()
# the kit's definitions (materials, bones, Part, parts, grips) without building the wizard
exec(SRC[: SRC.index("\ncol = bpy.data.collections.get(NAME)")], g)
exec(SRC[SRC.index("def _rot(r):") : SRC.index("\nfor name in [n for n in CLIPS if")], g)  # held(): props stay in the grip
LOOKS_ON = g.get("LOOKS", ["a"])
CLIPS_ON = g.get("CLIPS_ON", True)

BONES["owl"] = ((0.13, 0.0, 0.34), (0.13, 0.0, 0.42), "spine")
GROUPS[:] = list(BONES)

# ---------------------------------------------------------------------------------------------- looks
LOOKS = {
    # Star sage: midnight robe and hat sprinkled with gold stars, staff, owl on the left shoulder
    "a": {"title": "Star sage", "hat": "pointed", "robe": "long", "prop": "staff", "robe_c": "#2e3a80", "hat_c": "#2e3a80",
          "trim_c": "#e6b94c", "stars": True, "owl": 1, "owl_c": "#8a6446"},
    # Lorekeeper: plum tunic, wide teal mushroom hat, a big spellbook, owl on the right shoulder
    "b": {"title": "Lorekeeper", "hat": "mushroom", "robe": "belted", "prop": "book", "robe_c": "#6e3b72", "hat_c": "#2f8a86",
          "trim_c": "#e0c27a", "stars": False, "owl": -1, "owl_c": "#a8a29a"},
    # Lantern hermit: moss-green robe and cloak, floppy russet hat, a crook lantern, owl on the left shoulder
    "c": {"title": "Lantern hermit", "hat": "floppy", "robe": "cloak", "prop": "lantern", "robe_c": "#4f6b3a", "hat_c": "#9a4f2c",
          "trim_c": "#d9b25a", "stars": False, "owl": 1, "owl_c": "#7a5a3c"},
}


def palette(look):
    L = LOOKS[look]
    p = f"guide-{look}-" if len(LOOKS_ON) > 1 else "guide-"
    mats = [
        ("team", material(p + "trim", L["trim_c"], 0.55, 0.6)),  # the kit's trim: gold braid here (never tinted)
        ("hatc", material(p + "hat", L["hat_c"], 0.85)),
        ("robe", material(p + "robe", L["robe_c"], 0.85)),
        ("cloth-dark", material(p + "cloth-dark", "#2a2638", 0.9)),
        ("skin", material(p + "skin", "#f0c09a", 0.7)),
        ("beard", material(p + "beard", "#f3f0e8", 0.9)),
        ("hair", material(p + "hair", "#d8d4cc", 0.85)),
        ("gold", material(p + "gold", "#d6a23c", 0.4, 1.0)),
        ("eye", material(p + "eye", "#1a1a1f", 0.3)),
        ("white", material(p + "white", "#fbf8f0", 0.4)),
        ("leather", material(p + "leather", "#7a4b2a", 0.8)),
        ("stone", material(p + "stone", "#8d9097", 0.9)),
        ("earth", material(p + "earth", "#4b3d2f", 0.95)),
        ("grass", material(p + "grass", "#5e8f3c", 0.85)),
        ("mushroom", material(p + "cheek", "#d9675a", 0.7)),
        ("wood", material(p + "wood", "#7a5634", 0.85)),
        ("orb", material(p + "orb", "#ffe9a0", 0.2, emit=1.5)),
        ("flame", material(p + "flame", "#ffa040", 0.6, emit=2.5)),
        ("page", material(p + "page", "#efe3c2", 0.9)),
        ("mouth", material(p + "mouth", "#5b2228", 0.6)),
        ("owl", material(p + "owl", L["owl_c"], 0.85)),
        ("owl-light", material(p + "owl-light", "#efe1c2", 0.85)),
        ("amber", material(p + "amber", "#ffb52e", 0.35)),
        ("star", material(p + "star", "#f2c94c", 0.45, 0.8)),
    ]
    return [m for _, m in mats], {k: i for i, (k, _) in enumerate(mats)}


def as_team(key, fn):
    """Build a kit part whose 'team' faces should use another material (the hat's own colour)."""
    old = MI["team"]
    MI["team"] = MI[key]
    try:
        return fn()
    finally:
        MI["team"] = old


# ---------------------------------------------------------------------------------------------- new parts


def star(p, centre, normal, size, mat, weights, up=Vector((0, 0, 1)), points=5):
    """A small raised five-pointed star lying on a surface: a low pyramid over a star outline."""
    n = Vector(normal).normalized()
    u = (up - n * up.dot(n)).normalized()
    v = n.cross(u)
    c = Vector(centre)
    rim = []
    for i in range(points * 2):
        a = math.pi * i / points
        r = size if i % 2 == 0 else size * 0.45
        rim.append(p.bm.verts.new(c + u * (r * math.cos(a)) + v * (r * math.sin(a))))
    top = p.bm.verts.new(c + n * size * 0.25)
    faces = [p.bm.faces.new((rim[i], rim[(i + 1) % len(rim)], top)) for i in range(len(rim))]
    for f in faces:
        f.material_index = MI[mat]
    p.weigh(rim + [top], weights)


def ring(p, centre, radius, minor, mat, weights, segs=16, tube=6):
    """A torus facing forward (-Y): spectacle rims."""
    at = Matrix.Translation(centre) @ Matrix.Rotation(math.radians(90), 4, "X")
    prof = [(radius + minor * math.cos(2 * math.pi * k / tube), minor * math.sin(2 * math.pi * k / tube)) for k in range(tube + 1)]
    p.lathe(prof, segs, mat, weights, at=at)


def beard_weights(co):
    """The beard below the jaw follows the chest more than the head (wiz-war-0qpu): fully on the head at the mouth,
    blending to the spine towards the tip, so a nod or a talking bob no longer swings it into the robe."""
    t = max(0.0, min(1.0, (co.z - BEARD_TIP_Z) / (BEARD_ROOT_Z - BEARD_TIP_Z)))
    return {"head": t, "spine": 1 - t} if t < 1 else {"head": 1.0}


BEARD_ROOT_Z, BEARD_TIP_Z = 0.33, 0.16


def build_face(look):
    """Spectacles over big eyes, bushy brows, nose, moustache, rosy cheeks and a long beard below the mouth."""
    p = Part("face")
    for x in (0.034, -0.034):
        s = 1 if x > 0 else -1
        p.blob((x, -0.07, 0.418), 0.02, "white", "head", scale=(1, 0.5, 1.1), segs=10, rings=6)  # whites, magnified
        p.blob((x * 0.97, -0.08, 0.416), 0.012, "eye", "head", scale=(1, 0.6, 1.1), segs=8, rings=5)
        p.blob((x * 0.9, -0.087, 0.423), 0.004, "white", "head", segs=6, rings=4)  # catchlight
        ring(p, (x, -0.094, 0.418), 0.024, 0.0035, "gold", "head")
        p.spike((x * 1.6, -0.09, 0.42), (x * 2.55, -0.01, 0.425), 0.0025, "gold", "head", segs=4, steps=1, r1=0.0025)  # arms
        # bushy brows over the rims, lifted at the outside
        p.spike((x * 0.5, -0.09, 0.448), (x * 1.75, -0.08, 0.462), 0.011, "beard", "head", segs=6, steps=3, bend=(0, -0.006, 0.006))
        p.blob((x * 1.45, -0.068, 0.383), 0.014, "mushroom", "head", scale=(1, 0.35, 0.7), segs=6, rings=4)  # cheeks
        # moustache curls above the mouth
        p.spike((0.006 * s, -0.094, 0.381), (0.064 * s, -0.072, 0.376), 0.01, "beard", "head", segs=6, steps=4, bend=(0, 0, 0.012))
    p.spike((-0.01, -0.094, 0.418), (0.01, -0.094, 0.418), 0.003, "gold", "head", segs=4, steps=2, bend=(0, 0, 0.006), r1=0.003)  # bridge
    p.blob((0, -0.095, 0.397), 0.019, "skin", "head", scale=(1, 1, 1.1), segs=8, rings=6)  # nose
    # beard: clumps from the jaw and chin, under the mouth, down over the chest
    for k, (x, length, ang) in enumerate(((0.0, 0.21, 0), (0.03, 0.18, 0.22), (-0.03, 0.18, -0.22), (0.058, 0.13, 0.5), (-0.058, 0.13, -0.5), (0.016, 0.2, 0.1), (-0.016, 0.2, -0.1))):
        top = (x * 1.15, -0.05 + abs(x) * 0.3, 0.322 + abs(x) * 0.6)
        tip = (x + math.sin(ang) * 0.05, -0.1 - 0.02 * math.cos(ang), 0.33 - length)
        p.spike(top, tip, 0.033 - 0.003 * (k % 3), "beard", beard_weights, segs=7, steps=5, bend=(0, -0.025, 0.0))
    # sideburns joining the beard to the hair under the hat
    for x in (1, -1):
        p.spike((0.08 * x, -0.02, 0.44), (0.07 * x, -0.05, 0.33), 0.022, "beard", "head", segs=6, steps=4, bend=(0.008 * x, -0.01, 0))
    return p


MOUTH_C = Vector((0, -0.077, 0.353))
VISEMES = {  # (half width, half height, forward) of the opening; the basis (rest) is a closed smile line
    "rest": (0.018, 0.0045, 0.0),
    "A": (0.017, 0.02, 0.002),
    "E": (0.023, 0.01, 0.0),
    "O": (0.011, 0.016, 0.005),
    "MBP": (0.019, 0.002, 0.0),
}


def mouth_shape(co, key):
    """Where a mouth vertex goes for a viseme: the rest disc rescaled about the mouth centre."""
    w0, h0, _ = VISEMES["rest"]
    w, h, fwd = VISEMES[key]
    d = co - MOUTH_C
    x, z = d.x / w0 * w, d.z / h0 * h
    # follow the face's curve sideways, so the corners don't stick out of the cheeks
    y = d.y - (x * x) * 2.2 + (d.x * d.x) * 2.2 - fwd
    return MOUTH_C + Vector((x, y, z))


def build_mouth():
    p = Part("mouth")
    w, h, _ = VISEMES["rest"]
    p.blob(MOUTH_C, 1.0, "mouth", "head", scale=(w, 0.006, h), segs=12, rings=6)
    for v in p.bm.verts:  # a slight smile, curved round the face
        d = v.co - MOUTH_C
        v.co.y -= -(d.x * d.x) * 2.2
        v.co.z += (d.x / w) ** 2 * 0.002
    return p


def build_owl(side):
    """A small owl familiar perched on a shoulder (bone 'owl')."""
    p = Part("owl")
    x = 0.128 * side
    b = Vector((x, 0.005, 0.358))
    p.blob(b, 0.03, "owl", "owl", scale=(1, 0.92, 1.2), segs=10, rings=7)
    p.blob(b + Vector((0, -0.017, -0.004)), 0.02, "owl-light", "owl", scale=(1, 0.5, 1.1), segs=8, rings=5)  # breast
    h = b + Vector((0, -0.004, 0.045))
    p.blob(h, 0.026, "owl", "owl", scale=(1.15, 0.95, 0.95), segs=10, rings=7)
    for s in (1, -1):
        p.blob(h + Vector((0.011 * s, -0.021, 0.002)), 0.0095, "owl-light", "owl", scale=(1, 0.45, 1), segs=8, rings=5)  # face discs
        p.blob(h + Vector((0.011 * s, -0.025, 0.003)), 0.006, "amber", "owl", scale=(1, 0.5, 1), segs=6, rings=4)
        p.blob(h + Vector((0.011 * s, -0.028, 0.003)), 0.003, "eye", "owl", segs=6, rings=4)
        p.spike(h + Vector((0.016 * s, 0, 0.018)), h + Vector((0.026 * s, 0.004, 0.04)), 0.007, "owl", "owl", segs=5, steps=2)  # ear tufts
        p.blob(b + Vector((0.026 * s, 0.004, 0.0)), 0.012, "owl", "owl", scale=(0.5, 1.1, 1.9), segs=6, rings=5,
               rot=Euler((0.2, 0, -0.25 * s)).to_matrix())  # wings
        p.spike(b + Vector((0.008 * s, -0.012, -0.03)), b + Vector((0.009 * s, -0.026, -0.036)), 0.004, "amber", "owl", segs=4, steps=1)  # toes
    p.spike(h + Vector((0, -0.024, -0.002)), h + Vector((0, -0.034, -0.01)), 0.005, "amber", "owl", segs=4, steps=2)  # beak
    return p


def robe_stars(p, look):
    """Gold stars scattered over a long robe (deterministic)."""
    prof = [(0.05, 0.17), (0.11, 0.15), (0.17, 0.125), (0.22, 0.108), (0.27, 0.096), (0.305, 0.085)]

    def radius(z):
        for (z0, r0), (z1, r1) in zip(prof, prof[1:]):
            if z <= z1:
                return r0 + (r1 - r0) * (z - z0) / (z1 - z0)
        return prof[-1][1]

    for k in range(26):
        a = (k * 2.399 + 0.3) % (2 * math.pi)
        z = 0.075 + ((k * 0.618) % 1) * 0.2
        r = radius(z) * 1.075 + 0.004
        n = Vector((math.cos(a), math.sin(a), (0.17 - 0.085) / 0.26))
        star(p, (r * math.cos(a), r * math.sin(a), z), n, 0.011 + 0.004 * (k % 3), "star", body_weights())


def hat_stars(p):
    for k, (a, z, s) in enumerate(((-1.57, 0.55, 0.016), (-0.9, 0.6, 0.011), (-2.3, 0.585, 0.012), (0.5, 0.56, 0.013), (2.6, 0.55, 0.014), (1.6, 0.6, 0.011), (-1.45, 0.645, 0.01))):
        r = (0.09 - (z - 0.53) * 0.24) * 1.12 + 0.003
        star(p, (r * math.cos(a), r * math.sin(a), z), (math.cos(a), math.sin(a), 0.25), s, "star", "hat")
    # a crescent moon on the front
    c = Vector((0.0, -0.104, 0.52))
    p.spike(c + Vector((0.016, -0.002, 0.012)), c + Vector((0.012, -0.002, -0.014)), 0.007, "star", "hat", segs=5, steps=4, bend=(-0.012, -0.002, 0))


# ---------------------------------------------------------------------------------------------- clips
# Written like wizard.py's (armature axes, degrees): r = rotation, l = offset, s = scale. Point-left is the
# viewer's left, the guide's right (-X): the guide faces the camera.


def arms(x=0, y=0, fx=0, fy=0, side="LR"):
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
breath = lambda k: merge({"spine": R(r=(2 * k, 0, 0)), "hips": R(l=(0, 0, -0.004 * k)), "owl": R(r=(0, 0, 0))}, arms(-4 * k))  # noqa: E731
# a hand raised to the chin
chin_L = arms(-40, -20, -120, 25, side="L")
GUIDE_CLIPS = {
    # breathing, a slow look round, the owl turning its head
    "idle": (72, True, {0: {}, 24: merge(breath(1), {"head": R(r=(-3, 0, 4)), "owl": R(r=(0, 0, 25))}),
                        48: merge(breath(0.6), {"head": R(r=(-1, 0, -3)), "owl": R(r=(0, 0, -15))}), 72: {}}),
    # explaining: the free hand opens and turns, the head nods
    "talk": (48, True, {0: merge(arms(-35, -10, -45, side="L"), {"head": R(r=(3, 0, 0))}),
                        12: merge(arms(-55, -30, -30, side="L"), {"head": R(r=(-4, 0, 5)), "spine": R(r=(-2, 0, 4))}),
                        24: merge(arms(-40, -5, -60, side="L"), {"head": R(r=(4, 0, -3)), "spine": R(r=(2, 0, -3))}),
                        36: merge(arms(-60, -35, -20, side="L"), {"head": R(r=(-3, 0, 2)), "owl": R(r=(0, 10, 0))}),
                        48: merge(arms(-35, -10, -45, side="L"), {"head": R(r=(3, 0, 0))})}),
    # pointing at something on screen (loops while the highlight is shown)
    "point-left": (40, True, {0: merge({"spine": R(r=(0, 0, -16)), "head": R(r=(0, 0, -18))}, arms(-40, 80, -10, side="R"), arms(-10, -8, side="L")),
                              20: merge({"spine": R(r=(0, 0, -18)), "head": R(r=(0, 0, -20))}, arms(-44, 86, -10, side="R"), arms(-10, -8, side="L")),
                              40: merge({"spine": R(r=(0, 0, -16)), "head": R(r=(0, 0, -18))}, arms(-40, 80, -10, side="R"), arms(-10, -8, side="L"))}),
    "point-right": (40, True, {0: merge({"spine": R(r=(0, 0, 16)), "head": R(r=(0, 0, 18))}, arms(-30, 80, -10, side="L")),
                               20: merge({"spine": R(r=(0, 0, 18)), "head": R(r=(0, 0, 20))}, arms(-34, 86, -10, side="L")),
                               40: merge({"spine": R(r=(0, 0, 16)), "head": R(r=(0, 0, 18))}, arms(-30, 80, -10, side="L"))}),
    # lesson complete: a hop with the free arm thrown up, the owl flaps
    "cheer": (36, False, {0: {}, 8: merge({"hips": R(l=(0, 0, -0.015)), "spine": R(r=(6, 0, 0))}, arms(-20, -10, -40, side="L")),
                          14: merge({"hips": R(l=(0, 0, 0.05)), "head": R(r=(-14, 0, 0)), "hat": R(r=(-8, 0, 0)), "owl": R(l=(0, 0, 0.03), s=1.1)}, arms(-170, -20, 0, side="L")),
                          20: merge({"hips": R(l=(0, 0, 0.0)), "head": R(r=(-10, 0, 0)), "owl": R(l=(0, 0, 0.0))}, arms(-160, -25, 0, side="L")),
                          26: merge({"hips": R(l=(0, 0, 0.02)), "head": R(r=(-8, 0, 0)), "owl": R(l=(0, 0, 0.015))}, arms(-165, -20, 0, side="L")), 36: {}}),
    # pondering: hand to the beard, head tilted, a slow stroke (loop)
    "think": (60, True, {0: merge({"head": R(r=(-6, 8, 6)), "spine": R(r=(3, 0, 0)), "owl": R(r=(0, 15, 0))}, chin_L),
                         30: merge({"head": R(r=(-8, 10, 10)), "spine": R(r=(4, 0, 2)), "owl": R(r=(0, -15, 0))}, arms(-42, -22, -112, 25, side="L")),
                         60: merge({"head": R(r=(-6, 8, 6)), "spine": R(r=(3, 0, 0)), "owl": R(r=(0, 15, 0))}, chin_L)}),
    # hello and goodbye: the free hand up, three waves
    "wave": (40, False, {0: {}, 6: merge({"head": R(r=(0, -6, 0))}, arms(-150, -25, 0, -10, side="L")),
                         12: merge({"head": R(r=(0, -6, 0))}, arms(-150, -25, 0, 25, side="L")), 18: merge({"head": R(r=(0, -6, 0))}, arms(-150, -25, 0, -10, side="L")),
                         24: merge({"head": R(r=(0, -6, 0))}, arms(-150, -25, 0, 25, side="L")), 30: merge({"head": R(r=(0, -4, 0))}, arms(-150, -25, 0, -10, side="L")), 40: {}}),
    # taken aback: a jolt back, hands up, the hat and the owl jump
    "surprised": (27, False, {0: {}, 4: merge({"spine": R(r=(-16, 0, 0)), "head": R(r=(-12, 0, 0)), "hat": R(r=(-10, 0, 0), l=(0, 0, 0.025)), "hips": R(l=(0, 0.02, 0.01)),
                                              "owl": R(l=(0, 0, 0.04), s=1.15)}, arms(-70, -45, -60)),
                              12: merge({"spine": R(r=(-12, 0, 0)), "head": R(r=(-8, 0, 0)), "hat": R(r=(-4, 0, 0)), "owl": R(l=(0, 0, 0.0))}, arms(-65, -40, -55)), 27: {}}),
}


def apply(pb, spec):
    B = pb.bone.matrix_local.to_3x3()
    Bi = B.inverted()
    r = spec.get("r", (0, 0, 0))
    pb.rotation_quaternion = (Bi @ Euler([math.radians(a) for a in r], "XYZ").to_matrix() @ B).to_quaternion()
    pb.location = Bi @ Vector(spec.get("l", (0, 0, 0)))
    s = spec.get("s", 1.0)
    pb.scale = (s, s, s)


# ---------------------------------------------------------------------------------------------- build


def build(look, name):
    global rig, MATS, MI
    L = LOOKS[look]
    MATS, MI = palette(look)
    col = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    for o in list(col.objects):
        bpy.data.objects.remove(o)
    arm_data = bpy.data.armatures.get(name + "-rig") or bpy.data.armatures.new(name + "-rig")
    rig = bpy.data.objects.new(name + "-rig", arm_data)
    g["rig"] = rig
    col.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    for o in bpy.context.view_layer.objects:
        o.select_set(o == rig)
    bpy.ops.object.mode_set(mode="EDIT")
    for b in list(arm_data.edit_bones):
        arm_data.edit_bones.remove(b)
    for bn, (h, t, parent) in BONES.items():
        eb = arm_data.edit_bones.new(bn)
        eb.head, eb.tail, eb.roll = h, t, 0
        if parent:
            eb.parent = arm_data.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in rig.pose.bones:
        pb.rotation_mode = "QUATERNION"

    hats = {"pointed": build_hat_pointed, "floppy": build_hat_floppy, "mushroom": build_hat_mushroom}
    robes = {"long": build_robe_long, "cloak": build_robe_cloak, "belted": build_robe_belted}
    props = {"staff": build_prop_staff, "lantern": build_prop_lantern, "flame": build_prop_flame, "book": build_prop_book}

    def hat():
        p = as_team("hatc", hats[L["hat"]])
        p.name = "hat"
        if L["stars"]:
            hat_stars(p)
        return p

    def robe():
        p = build_robe_long() if L["robe"] == "long" else robes[L["robe"]]()
        p.name = "robe"
        if L["stars"]:
            robe_stars(p, look)
        return p

    def prop():
        p = props[L["prop"]]()
        p.name = "prop"
        return p

    def base():
        p = as_team("wood", build_base)
        return p

    builders = [base, build_head, build_hands, build_boots, lambda: build_face(look), build_mouth, hat, robe, prop]
    if L["owl"]:
        builders.append(lambda: build_owl(L["owl"]))
    tris = {}
    for b in builders:
        part = b()
        bmesh.ops.recalc_face_normals(part.bm, faces=part.bm.faces)
        for f in part.bm.faces:
            f.smooth = True
        me = bpy.data.meshes.new(f"{name}-{part.name}")
        for m in MATS:
            me.materials.append(m)
        part.bm.to_mesh(me)
        part.bm.free()
        me.calc_loop_triangles()
        tris[part.name] = len(me.loop_triangles)
        ob = bpy.data.objects.new(part.name if name == "guide" else f"{name}-{part.name}", me)
        col.objects.link(ob)
        for gname in GROUPS:
            ob.vertex_groups.new(name=gname)
        ob.parent = rig
        ob.modifiers.new("rig", "ARMATURE").object = rig
        if part.name == "mouth":
            ob.shape_key_add(name="rest", from_mix=False)
            for key in ("A", "E", "O", "MBP"):
                sk = ob.shape_key_add(name=f"viseme-{key}", from_mix=False)
                for i, v in enumerate(me.vertices):
                    sk.data[i].co = mouth_shape(v.co.copy(), key)
    out = {"tris": tris, "total": sum(tris.values())}

    if CLIPS_ON:
        prop_name = L["prop"]
        clips = {}
        for cn, (frames, loop, keys) in GUIDE_CLIPS.items():
            # the guide always holds its prop: every clip keeps it in the grip (wizard.py's held())
            clips[cn] = (frames, loop, held(keys, prop_name))
        rig.animation_data_create()
        for t in list(rig.animation_data.nla_tracks):
            rig.animation_data.nla_tracks.remove(t)
        for cn, (frames, loop, keys) in clips.items():
            an = cn if name == "guide" else f"{name}:{cn}"
            old = bpy.data.actions.get(an)
            if old:
                bpy.data.actions.remove(old)
            act = bpy.data.actions.new(an)
            act.use_fake_user = True
            rig.animation_data.action = act
            prev_q = {}
            for f in sorted(keys):
                pose = keys[f]
                for pb in rig.pose.bones:
                    apply(pb, pose.get(pb.name, {}))
                    q = pb.rotation_quaternion
                    if pb.name in prev_q and prev_q[pb.name].dot(q) < 0:
                        pb.rotation_quaternion = -q
                    prev_q[pb.name] = pb.rotation_quaternion.copy()
                    for path in ("rotation_quaternion", "location", "scale"):
                        pb.keyframe_insert(path, frame=f)
            act.frame_range = (0, frames)
            act.use_frame_range = True
            rig.animation_data.action = None
            track = rig.animation_data.nla_tracks.new()
            track.name = cn
            track.strips.new(cn, 0, act)
            track.mute = True
        for pb in rig.pose.bones:
            apply(pb, {})
        # show the idle pose (the prop in the grip) when nothing is playing
        rig.animation_data.action = bpy.data.actions["idle" if name == "guide" else f"{name}:idle"]
        out["clips"] = list(clips)
    return out


bpy.context.scene.render.fps = FPS
RESULT = {}
for lk in LOOKS_ON:
    RESULT[lk] = build(lk, "guide" if len(LOOKS_ON) == 1 else f"guide-{lk}")
result = RESULT
