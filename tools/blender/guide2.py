# The second tutor (wiz-war-3e3.4.2.9.1): a female mentor built from the wizard kit like the Star sage (guide.py),
# with a woman's face (big lashed eyes, a small nose, freckles or spectacles), her own hair styles, her own
# looks and small familiars. Reuses guide.py's clips (data/art/clips.json "guide") and viseme shape keys.
# Run inside Blender:
#   g = {"SHARE": "Y:/wiz-war-art", "LOOKS2": ["a", "b", "c"]}; exec(open(f"{SHARE}/scripts/guide2.py").read(), g)
# Settings (globals): LOOKS2 (which concepts to build, default ["a"]), CLIPS_ON (default True), NAME (build the one
# look as that model: Owyn picked a, the Moon aunt, as "guide-moon" - assets/models/guide-moon.glb).
# Each look builds collection "guide2" (one look) or "guide2-<look>" (several).
import math

from mathutils import Euler, Vector

g = globals()
SHARE = g.get("SHARE", "Y:/wiz-war-art")
LOOKS2_ON = g.get("LOOKS2", ["a"])
NAME2 = g.get("NAME")  # one look built as a named model (the chosen tutor: "guide-moon")
g["LOOKS"] = []  # load guide.py's definitions without building the Star sage
exec(open(f"{SHARE}/scripts/guide.py").read(), g)
g["LOOKS_ON"] = LOOKS2_ON
del BONES["owl"]
BONES["pet"] = ((0.13, 0.0, 0.34), (0.13, 0.0, 0.42), "spine")
GROUPS[:] = list(BONES)
for _clip in GUIDE_CLIPS.values():  # the owl's keys drive the familiar
    for _pose in _clip[2].values():
        if "owl" in _pose:
            _pose["pet"] = _pose.pop("owl")

LOOKS = {
    # Moon aunt: silver hair in soft waves and a low bun, round spectacles, a teal robe with crescent moons,
    # a moon staff, a grey cat curled on her shoulder
    "a": {"title": "Moon aunt", "hat": "pointed", "robe": "long", "prop": "staff", "robe_c": "#2f6f78", "hat_c": "#24525c",
          "trim_c": "#e3c070", "hair": "bun", "hair_c": "#dfe0e6", "skin_c": "#f2c7a5", "glasses": True, "freckles": False,
          "moons": True, "pet": "cat", "pet_c": "#6e6a72", "side": 1},
    # Hedge witch: copper twin braids and freckles, a moss cloak, a floppy hat with flowers, a lantern, a frog
    "b": {"title": "Hedge witch", "hat": "floppy", "robe": "cloak", "prop": "lantern", "robe_c": "#c06a3a", "hat_c": "#5e7a3a",
          "trim_c": "#e6c06a", "hair": "braids", "hair_c": "#c4602c", "skin_c": "#f4cfae", "glasses": False, "freckles": True,
          "flowers": True, "pet": "frog", "pet_c": "#7cb24a", "side": -1},
    # Rose scholar: dark curls under a wide mushroom hat, half-moon spectacles, a rose tunic, a spellbook,
    # a glowing moth on her shoulder
    "c": {"title": "Rose scholar", "hat": "mushroom", "robe": "belted", "prop": "book", "robe_c": "#b04a6a", "hat_c": "#4a3a78",
          "trim_c": "#e8c66e", "hair": "curls", "hair_c": "#3a2a2a", "skin_c": "#c98c64", "glasses": True, "freckles": False,
          "pet": "moth", "pet_c": "#efe2b4", "side": 1},
}
g["LOOKS"] = LOOKS


def palette(look):
    L = LOOKS[look]
    p = f"{NAME2}-" if NAME2 else f"guide2-{look}-" if len(LOOKS2_ON) > 1 else "guide2-"
    mats = [
        ("team", material(p + "trim", L["trim_c"], 0.55, 0.6)),
        ("hatc", material(p + "hat", L["hat_c"], 0.85)),
        ("robe", material(p + "robe", L["robe_c"], 0.85)),
        ("cloth-dark", material(p + "cloth-dark", "#3a3044", 0.9)),
        ("skin", material(p + "skin", L["skin_c"], 0.7)),
        ("beard", material(p + "light", "#f6efe0", 0.9)),
        ("hair", material(p + "hair", L["hair_c"], 0.8)),
        ("gold", material(p + "gold", "#d6a23c", 0.4, 1.0)),
        ("eye", material(p + "eye", "#1e1a24", 0.3)),
        ("white", material(p + "white", "#fbf8f0", 0.4)),
        ("leather", material(p + "leather", "#7a4b2a", 0.8)),
        ("stone", material(p + "stone", "#8d9097", 0.9)),
        ("earth", material(p + "earth", "#4b3d2f", 0.95)),
        ("grass", material(p + "grass", "#5e8f3c", 0.85)),
        ("mushroom", material(p + "cheek", "#e07a70", 0.7)),
        ("wood", material(p + "wood", "#7a5634", 0.85)),
        ("orb", material(p + "orb", "#fff1c0", 0.2, emit=1.5)),
        ("flame", material(p + "flame", "#ffa040", 0.6, emit=2.5)),
        ("page", material(p + "page", "#efe3c2", 0.9)),
        ("mouth", material(p + "mouth", "#7a2c36", 0.6)),
        ("owl", material(p + "pet", L["pet_c"], 0.85)),
        ("owl-light", material(p + "pet-light", "#f0e6d6", 0.85)),
        ("amber", material(p + "iris", "#3f8a6a" if look != "c" else "#7a4a2a", 0.35)),
        ("star", material(p + "star", "#f2d98a", 0.45, 0.8)),
        ("freckle", material(p + "freckle", "#b0603a", 0.8)),
        ("petal", material(p + "petal", "#f08ab0", 0.8)),
        ("glow", material(p + "glow", "#9fd4f0", 0.3, emit=0.5)),
    ]
    return [m for _, m in mats], {k: i for i, (k, _) in enumerate(mats)}


g["palette"] = palette
MOUTH_C = Vector((0, -0.074, 0.362))
g["MOUTH_C"] = MOUTH_C


def build_face(look):
    """Big lashed eyes with coloured irises, arched brows, a button nose, rosy cheeks, freckles, spectacles."""
    L = LOOKS[look]
    p = Part("face")
    for x in (0.034, -0.034):
        s = 1 if x > 0 else -1
        p.blob((x, -0.07, 0.414), 0.021, "white", "head", scale=(1, 0.5, 1.15), segs=10, rings=6)
        p.blob((x * 0.97, -0.079, 0.412), 0.014, "amber", "head", scale=(1, 0.55, 1.15), segs=8, rings=5)  # iris
        p.blob((x * 0.97, -0.084, 0.412), 0.008, "eye", "head", scale=(1, 0.5, 1.15), segs=8, rings=5)
        p.blob((x * 0.86, -0.088, 0.42), 0.0045, "white", "head", segs=6, rings=4)  # catchlight
        # upper lid line and three lashes flicking out at the corner
        p.spike((x * 0.45, -0.084, 0.433), (x * 1.55, -0.074, 0.43), 0.0035, "eye", "head", segs=4, steps=4, bend=(0, -0.004, 0.006), r1=0.002)
        for k in range(3):
            base = Vector((x * (1.25 + 0.15 * k), -0.077 + 0.002 * k, 0.43 - 0.004 * k))
            p.spike(base, base + Vector((0.012 * s, 0.002, 0.008 - 0.004 * k)), 0.0022, "eye", "head", segs=4, steps=1)
        # thin, high arched brows: kind and a little mischievous
        p.spike((x * 0.55, -0.085, 0.452), (x * 1.6, -0.074, 0.458), 0.0035, "hair", "head", segs=5, steps=4, bend=(0, -0.002, 0.007), r1=0.002)
        p.blob((x * 1.42, -0.07, 0.384), 0.015, "mushroom", "head", scale=(1, 0.35, 0.7), segs=6, rings=4)  # cheeks
        if L["freckles"]:
            for k, (dx, dz) in enumerate(((0.0, 0.0), (0.009, 0.006), (-0.008, 0.005), (0.004, -0.006), (0.012, -0.002))):
                p.blob((x * 1.1 + dx * s, -0.081, 0.392 + dz), 0.0022, "freckle", "head", scale=(1, 0.4, 1), segs=5, rings=3)
        if L["glasses"]:
            ring(p, (x, -0.094, 0.412), 0.025, 0.003, "gold", "head")
            p.spike((x * 1.6, -0.09, 0.414), (x * 2.55, -0.01, 0.42), 0.0022, "gold", "head", segs=4, steps=1, r1=0.0022)
    if L["glasses"]:
        p.spike((-0.01, -0.094, 0.412), (0.01, -0.094, 0.412), 0.0028, "gold", "head", segs=4, steps=2, bend=(0, 0, 0.005), r1=0.0028)
    p.blob((0, -0.09, 0.392), 0.011, "skin", "head", scale=(1, 1, 0.95), segs=8, rings=5)  # button nose
    return p


def hair_cap(p, L):
    """The shared base: a cap over the back of the head and a fringe swept to one side under the brim."""
    p.blob((0, 0.012, 0.42), 0.097, "hair", "head", scale=(1.03, 1.0, 1.0), segs=16, rings=10)
    for k, (x0, x1) in enumerate(((-0.07, 0.0), (-0.03, 0.045), (0.02, 0.075))):
        p.spike((x0, -0.06, 0.49), (x1, -0.085, 0.455), 0.02, "hair", "head", segs=6, steps=4, bend=(0, -0.012, 0.006))
    for x in (1, -1):  # locks framing the face
        p.spike((0.078 * x, -0.035, 0.45), (0.088 * x, -0.06, 0.33), 0.022, "hair", "head", segs=7, steps=5, bend=(0.012 * x, -0.012, 0))


def build_hair(look):
    L = LOOKS[look]
    p = Part("hair")
    hair_cap(p, L)
    if L["hair"] == "bun":
        # soft waves down the back and a low round bun with two gold pins
        for x in (0.05, 0.0, -0.05):
            p.spike((x, 0.07, 0.43), (x * 1.3, 0.1, 0.32), 0.03, "hair", "head", segs=7, steps=5, bend=(0, 0.015, 0))
        p.blob((0, 0.1, 0.36), 0.045, "hair", "head", scale=(1.1, 0.85, 0.95), segs=12, rings=8)
        for s in (1, -1):
            p.spike((0.03 * s, 0.11, 0.37), (0.07 * s, 0.13, 0.41), 0.004, "gold", "head", segs=4, steps=1, r1=0.004)
            p.blob((0.072 * s, 0.132, 0.412), 0.007, "star", "head", segs=6, rings=4)
    elif L["hair"] == "braids":
        # two thick braids over the shoulders, tied with ribbons
        for s in (1, -1):
            x, y, z = 0.082 * s, -0.015, 0.36
            for k in range(6):
                r = 0.026 - k * 0.0022
                p.blob((x, y, z), r, "hair", "head" if k < 2 else "spine", scale=(1, 0.95, 1.2), segs=8, rings=6)
                x, y, z = x + 0.006 * s, y - 0.013, z - 0.028
            p.blob((x - 0.004 * s, y + 0.008, z + 0.018), 0.012, "petal", "spine", scale=(1.3, 1, 0.8), segs=8, rings=5)
            p.spike((x - 0.004 * s, y + 0.008, z + 0.012), (x, y - 0.004, z - 0.03), 0.016, "hair", "spine", segs=6, steps=3)
    else:
        # a cloud of curls round the back and sides
        for k in range(14):
            a = math.pi * (0.05 + 0.9 * (k % 7) / 6)
            z = 0.42 - 0.05 * (k // 7)
            r = 0.098 + 0.004 * (k % 3)
            p.blob((r * math.cos(a), r * math.sin(a) * 0.9 + 0.012, z), 0.03, "hair", "head", segs=8, rings=6)
        for k in range(5):
            a = math.pi * (0.2 + 0.6 * k / 4)
            p.blob((0.07 * math.cos(a), 0.07 * math.sin(a) + 0.03, 0.335), 0.026, "hair", "head", segs=8, rings=6)
    return p


def build_cat(side):
    """A grey cat curled on a shoulder, tail wrapped round, ears up, sleepy green eyes."""
    p = Part("pet")
    x = 0.12 * side
    b = Vector((x, 0.01, 0.355))
    p.blob(b, 0.034, "owl", "pet", scale=(1.15, 1.0, 0.75), segs=10, rings=7)
    h = b + Vector((-0.008 * side, -0.026, 0.026))
    p.blob(h, 0.024, "owl", "pet", scale=(1.15, 1.0, 0.95), segs=10, rings=7)
    p.blob(h + Vector((0, -0.02, -0.006)), 0.01, "owl-light", "pet", scale=(1.3, 0.6, 0.8), segs=8, rings=5)  # muzzle
    p.blob(h + Vector((0, -0.027, -0.002)), 0.003, "mushroom", "pet", segs=6, rings=4)  # nose
    for s in (1, -1):
        p.spike(h + Vector((0.014 * s, 0.0, 0.016)), h + Vector((0.02 * s, 0.002, 0.038)), 0.009, "owl", "pet", segs=4, steps=1)
        p.spike((h + Vector((0.01 * s, -0.021, 0.006))), h + Vector((0.016 * s, -0.022, 0.004)), 0.0025, "eye", "pet", segs=4, steps=2, bend=(0, 0, 0.003))
    p.spike(b + Vector((0.02 * side, 0.02, -0.01)), b + Vector((-0.03 * side, -0.03, -0.018)), 0.009, "owl", "pet", segs=6, steps=6, bend=(0.03 * side, 0.0, 0.0), r1=0.006)
    return p


def build_frog(side):
    """A round little frog with a tiny gold crown sitting on a shoulder."""
    p = Part("pet")
    b = Vector((0.12 * side, 0.0, 0.36))
    p.blob(b, 0.03, "owl", "pet", scale=(1.2, 1.0, 0.8), segs=10, rings=7)
    p.blob(b + Vector((0, -0.016, -0.006)), 0.022, "owl-light", "pet", scale=(1.1, 0.6, 0.7), segs=8, rings=5)
    for s in (1, -1):
        e = b + Vector((0.016 * s, -0.012, 0.024))
        p.blob(e, 0.011, "owl", "pet", segs=8, rings=5)
        p.blob(e + Vector((0, -0.008, 0.002)), 0.0055, "eye", "pet", segs=6, rings=4)
        p.blob(b + Vector((0.03 * s, -0.018, -0.02)), 0.01, "owl", "pet", scale=(1.2, 1.4, 0.5), segs=6, rings=4)  # feet
    p.spike(b + Vector((-0.014, -0.027, 0.002)), b + Vector((0.014, -0.027, 0.002)), 0.002, "mouth", "pet", segs=4, steps=3, bend=(0, -0.002, -0.004), r1=0.002)
    p.lathe([(0.012, 0.0), (0.012, 0.01)], 8, "gold", "pet", at=Matrix.Translation(b + Vector((0, 0.004, 0.024))))
    for k in range(5):
        a = 2 * math.pi * k / 5
        c = b + Vector((0.012 * math.cos(a), 0.004 + 0.012 * math.sin(a), 0.034))
        p.spike(c, c + Vector((0, 0, 0.008)), 0.003, "gold", "pet", segs=4, steps=1)
    return p


def build_moth(side):
    """A fluffy glowing moth perched on a shoulder, wings up."""
    p = Part("pet")
    b = Vector((0.12 * side, 0.0, 0.362))
    p.blob(b, 0.014, "owl", "pet", scale=(1, 1, 1.6), segs=8, rings=6)
    p.blob(b + Vector((0, -0.006, 0.026)), 0.012, "owl-light", "pet", segs=8, rings=6)
    for s in (1, -1):
        p.blob(b + Vector((0.006 * s, -0.016, 0.03)), 0.004, "eye", "pet", segs=6, rings=4)
        p.spike(b + Vector((0.004 * s, -0.012, 0.036)), b + Vector((0.016 * s, -0.016, 0.062)), 0.002, "owl", "pet", segs=4, steps=3, bend=(0.004 * s, 0, 0))
        p.blob(b + Vector((0.03 * s, 0.006, 0.02)), 0.024, "glow", "pet", scale=(1.2, 0.18, 1.0), segs=10, rings=6, rot=Euler((0, 0.5 * s, 0)).to_matrix())
        p.blob(b + Vector((0.022 * s, 0.006, -0.008)), 0.014, "glow", "pet", scale=(1.2, 0.18, 1.0), segs=8, rings=5, rot=Euler((0, -0.4 * s, 0)).to_matrix())
    return p


def hat_moons(p):
    for k, (a, z, s) in enumerate(((-1.57, 0.56, 0.018), (-0.6, 0.6, 0.012), (-2.5, 0.59, 0.013), (0.9, 0.57, 0.014), (2.4, 0.56, 0.015))):
        r = (0.09 - (z - 0.53) * 0.24) * 1.12 + 0.003
        c = Vector((r * math.cos(a), r * math.sin(a), z))
        n = Vector((math.cos(a), math.sin(a), 0))
        star(p, c, n + Vector((0, 0, 0.25)), s * (1.1 if k == 0 else 0.75), "star", "hat", points=4 if k else 5)


def hat_flowers(p):
    for k, a in enumerate((-2.0, -1.5, -1.05)):
        c = Vector((0.1 * math.cos(a), 0.1 * math.sin(a), 0.5))
        for j in range(5):
            b = 2 * math.pi * j / 5
            o = Vector((math.cos(a) * 0.006, math.sin(a) * 0.006, 0)) + Vector((-math.sin(a) * math.cos(b), math.cos(a) * math.cos(b), math.sin(b))) * 0.011
            p.blob(c + o, 0.008, "petal" if k != 1 else "beard", "hat", scale=(1, 1, 1), segs=6, rings=4)
        p.blob(c + Vector((math.cos(a), math.sin(a), 0)) * 0.01, 0.006, "star", "hat", segs=6, rings=4)


def robe_moons(p):
    prof = [(0.05, 0.17), (0.11, 0.15), (0.17, 0.125), (0.22, 0.108), (0.27, 0.096), (0.305, 0.085)]

    def radius(z):
        for (z0, r0), (z1, r1) in zip(prof, prof[1:]):
            if z <= z1:
                return r0 + (r1 - r0) * (z - z0) / (z1 - z0)
        return prof[-1][1]

    for k in range(14):
        a = (k * 2.399 + 0.9) % (2 * math.pi)
        z = 0.075 + ((k * 0.618) % 1) * 0.18
        r = radius(z) * 1.075 + 0.004
        n = Vector((math.cos(a), math.sin(a), 0.3))
        star(p, (r * math.cos(a), r * math.sin(a), z), n, 0.008 + 0.003 * (k % 3), "star", body_weights(), points=4)


_build_orig = build
PETS = {"cat": build_cat, "frog": build_frog, "moth": build_moth}


def build2(look, name):
    L = LOOKS[look]
    L.setdefault("stars", False)
    L["owl"] = 0  # the familiar is added below instead
    hats = {"pointed": build_hat_pointed, "floppy": build_hat_floppy, "mushroom": build_hat_mushroom}
    robes = {"long": build_robe_long, "cloak": build_robe_cloak, "belted": build_robe_belted}

    def hat():
        p = as_team("hatc", hats[L["hat"]])
        if L.get("moons"):
            hat_moons(p)
        if L.get("flowers"):
            hat_flowers(p)
        p.name = "hat"
        return p

    def robe():
        p = robes[L["robe"]]()
        if L.get("moons"):
            robe_moons(p)
        p.name = "robe"
        return p

    # guide.py's build() looks the kit's hat and robe builders up by name; swap ours in for this build
    saved = {k: g[k] for k in ("build_hat_pointed", "build_hat_floppy", "build_hat_mushroom", "build_robe_long", "build_robe_cloak", "build_robe_belted")}
    try:
        g["build_hat_" + L["hat"]] = lambda: _restore_build(saved, hat)
        g["build_robe_" + L["robe"]] = lambda: _restore_build(saved, robe)
        out = _build_orig(look, name)
    finally:
        g.update(saved)
    # the hair and the familiar, rigged like the other parts
    extra = {}
    for part in (build_hair(look), PETS[L["pet"]](L["side"])):
        bmesh.ops.recalc_face_normals(part.bm, faces=part.bm.faces)
        for f in part.bm.faces:
            f.smooth = True
        me = bpy.data.meshes.new(f"{name}-{part.name}")
        for m in MATS:
            me.materials.append(m)
        part.bm.to_mesh(me)
        part.bm.free()
        me.calc_loop_triangles()
        extra[part.name] = len(me.loop_triangles)
        ob = bpy.data.objects.new(f"{name}-{part.name}", me)
        bpy.data.collections[name].objects.link(ob)
        for gname in GROUPS:
            ob.vertex_groups.new(name=gname)
        rig = bpy.data.objects[name + "-rig"]
        ob.parent = rig
        ob.modifiers.new("rig", "ARMATURE").object = rig
    for ob in bpy.data.collections[name].objects:
        if ob.data and getattr(ob.data, "shape_keys", None):
            for kb in ob.data.shape_keys.key_blocks:
                kb.value = 0.0
    out["tris"].update(extra)
    out["total"] = sum(out["tris"].values())
    return out


def _restore_build(saved, fn):
    """Run our hat/robe builder with the kit's original functions back in place (they call each other)."""
    cur = {k: g[k] for k in saved}
    g.update(saved)
    try:
        return fn()
    finally:
        g.update(cur)


RESULT = {}
for lk in LOOKS2_ON:
    RESULT[lk] = build2(lk, NAME2 or ("guide2" if len(LOOKS2_ON) == 1 else f"guide2-{lk}"))
result = RESULT
