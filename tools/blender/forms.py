# Transformed forms (docs/3d-style-guide.md, "Transformed forms" and "Miniature look"): Big Man, Golem,
# Werewolf, Slime, Gnome and Mist. Run inside Blender after copying wizard.py next to this script; it reuses
# the wizard's materials, part builder, bones and every animation clip, so forms move like the wizard.
# Deterministic.
#
# Each form is collection "form-<id>" with armature "form-<id>-rig", the shared base ("base", the wizard's
# base with its team rim) and one skinned figure mesh ("figure"). Figures are built in the wizard's frame and
# then scaled about the top of the base by the form's size (Big Man and Golem overhang the base, the Gnome is
# about half height); the base stays the same. Clips are actions "<form>:<clip>" on NLA tracks named after
# the clip, so the export names them exactly as clips.json.
#
# Team colour: "team" (tinted by the client) and "team-glow" (glows in the owner's colour).
import math

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
_src = open(f"{SHARE}/scripts/wizard.py").read()
exec(_src[: _src.index("# ------------------------------------------------------------------------------------------- objects")], globals())
exec(_src[_src.index("# ---------------------------------------------------------------------------------------------- clips") : _src.index("# Prop variants of clips")], globals())

MATS += [
    material("team-glow", "#ffffff", 0.5, emit=2.0),
    material("fur", "#6b4a2e", 0.95),
    material("fur-light", "#b8946a", 0.95),
    material("claw", "#ece3cf", 0.5),
    material("wolf-eye", "#ffd23a", 0.4, emit=2.0),
    material("golem-stone", "#8a8b8f", 0.95),
    material("golem-dark", "#5d5e63", 0.95),
    material("slime", "#59d36b", 0.15, emit=0.25),
    material("mist", "#dfeaf5", 0.6, emit=0.35),
    material("ghost-eye", "#6fe9ff", 0.4, emit=3.0),
    material("tunic", "#6d4a8c", 0.85),
]
MI = {m.name: i for i, m in enumerate(MATS)}
for name, alpha in (("slime", 0.72), ("mist", 0.45)):
    m = bpy.data.materials[name]
    m.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = alpha
    if hasattr(m, "surface_render_method"):
        m.surface_render_method = "BLENDED"
    if hasattr(m, "blend_method"):
        m.blend_method = "BLEND"


def chain(s, lo=0.17, mid=0.24):
    """Weights down an arm by height: upper arm above the elbow, forearm below, the fist below the wrist."""

    def w(co):
        if co.z < lo - 0.01:
            return {f"hand.{s}": 1.0}
        t = min(max((mid + 0.02 - co.z) / 0.04, 0), 1)
        return {f"upperarm.{s}": 1 - t, f"forearm.{s}": t}

    return w


def form_bones(dx):
    """The wizard's bones, with the arms dx further out (broad-shouldered forms)."""
    out = {}
    for name, (h, t, parent) in BONES.items():
        if name.split(".")[0] in ("upperarm", "forearm", "hand"):
            k = 1 if name.endswith(".L") else -1
            h, t = (h[0] + dx * k, h[1], h[2]), (t[0] + dx * k, t[1], t[2])
        out[name] = (h, t, parent)
    return out


# ------------------------------------------------------------------------------------------------- forms


def big_man(p):
    """A hulking brute: bare barrel chest, a team-coloured kilt and headband, huge fists."""
    for s, x in (("L", 1), ("R", -1)):
        p.blob((0.065 * x, -0.005, 0.11), 0.05, "cloth-dark", "hips", scale=(1, 1, 1.2), segs=10, rings=7)
        p.blob((0.065 * x, -0.05, 0.07), 0.05, "leather", f"foot.{s}", scale=(0.95, 1.4, 0.6), segs=10, rings=6)
    folds_ = lambda a, z, r: r * (1 + 0.05 * math.sin(9 * a) + 0.02 * wobble(a, z, 1))  # noqa: E731
    p.lathe([(0.14, 0.085), (0.165, 0.1), (0.155, 0.16), (0.15, 0.205)], 20, "team", "hips", rmod=folds_)
    p.lathe([(0.15, 0.2), (0.158, 0.21), (0.15, 0.222)], 20, "leather", body_weights())
    p.blob((0, -0.155, 0.212), 0.022, "gold", body_weights(), scale=(1.2, 0.45, 0.9), segs=8, rings=5)
    at = Matrix.Diagonal((1, 0.82, 1, 1))
    p.lathe([(0.15, 0.215), (0.175, 0.25), (0.18, 0.29), (0.165, 0.33), (0.11, 0.36), (0.0, 0.37)], 20, "skin", body_weights(0.2, 0.32), at=at)
    # head: small for the body, heavy brow, stubble, a team headband with tails
    p.blob((0, -0.03, 0.405), 0.072, "skin", "head", scale=(1, 0.95, 1), segs=14, rings=9)
    for x in (0.026, -0.026):
        p.blob((x, -0.096, 0.41), 0.01, "eye", "head", segs=6, rings=4)
        p.spike((x * 0.4, -0.093, 0.426), (x * 1.6, -0.088, 0.43), 0.011, "hair", "head", segs=5, steps=2)
    p.blob((0, -0.104, 0.395), 0.018, "skin", "head", scale=(1, 1, 1.1), segs=8, rings=5)
    p.blob((0, -0.07, 0.365), 0.05, "hair", "head", scale=(1.1, 0.7, 0.55), segs=10, rings=6)
    p.lathe([(0.073, 0.42), (0.076, 0.432), (0.072, 0.444)], 16, "team", "head", at=Matrix.Translation((0, -0.03, 0)))
    for k in (-1, 1):
        p.spike((0.01 * k, 0.04, 0.432), (0.03 * k, 0.1, 0.39), 0.012, "team", "head", segs=5, steps=3, r1=0.004)
    for s, x in (("L", 1), ("R", -1)):
        p.blob((0.165 * x, 0, 0.32), 0.07, "skin", lambda co, s=s: {f"upperarm.{s}": 0.5, "spine": 0.5}, segs=12, rings=8)
        p.blob((0.185 * x, 0, 0.265), 0.058, "skin", f"upperarm.{s}", scale=(1, 1, 1.3), segs=10, rings=7)
        p.blob((0.195 * x, -0.01, 0.2), 0.055, "skin", f"forearm.{s}", scale=(1, 1, 1.3), segs=10, rings=7)
        p.lathe([(0.055, 0.165), (0.058, 0.175), (0.055, 0.185)], 12, "gold", f"forearm.{s}", at=Matrix.Translation((0.198 * x, -0.012, 0)))
        p.blob((0.2 * x, -0.02, 0.13), 0.055, "skin", f"hand.{s}", scale=(1, 1.05, 1), segs=10, rings=7)


def golem(p):
    """Rough-hewn stone, mossy, runes and eyes glowing in the owner's colour, a team-coloured loincloth."""
    rock = lambda a, z, r: r * (1 + 0.07 * wobble(a, z * 3, 2))  # noqa: E731
    for s, x in (("L", 1), ("R", -1)):
        p.lathe([(0.06, 0.06), (0.068, 0.11), (0.055, 0.16)], 9, "golem-stone", "hips", rmod=rock, at=Matrix.Translation((0.075 * x, 0, 0)), cap_top=True)
        p.blob((0.075 * x, -0.045, 0.075), 0.055, "golem-dark", f"foot.{s}", scale=(1, 1.3, 0.6), segs=8, rings=5)
    p.blob((0, 0, 0.165), 0.1, "golem-dark", "hips", scale=(1.35, 1, 0.7), segs=10, rings=6)
    p.lathe([(0.0, 0.18), (0.15, 0.19), (0.18, 0.24), (0.185, 0.3), (0.14, 0.355), (0.0, 0.37)], 12, "golem-stone", body_weights(0.18, 0.3), rmod=rock, at=Matrix.Diagonal((1.1, 0.82, 1, 1)))
    # a team loincloth hanging at the front, a glowing rune on the chest
    p.lathe([(0.152, 0.2), (0.15, 0.15), (0.14, 0.09)], 6, "team", "hips", arc=(-math.pi / 2 - 0.45, -math.pi / 2 + 0.45), rmod=lambda a, z, r: r * 0.86)
    for (a, b) in (((0, 0.31), (0, 0.24)), ((-0.03, 0.29), (0.03, 0.29)), ((-0.022, 0.255), (0, 0.24)), ((0.022, 0.255), (0, 0.24))):
        p.spike((a[0], -0.157, a[1]), (b[0], -0.157, b[1]), 0.008, "team-glow", "spine", segs=4, steps=1, r1=0.008)
    # head sunk between the shoulders, glowing eyes under a heavy brow
    p.blob((0, -0.045, 0.375), 0.062, "golem-stone", "head", scale=(1.15, 1, 0.85), segs=10, rings=7)
    p.blob((0, -0.09, 0.4), 0.03, "golem-dark", "head", scale=(2.0, 0.7, 0.55), segs=8, rings=5)
    for x in (0.024, -0.024):
        p.blob((x, -0.098, 0.378), 0.012, "team-glow", "head", scale=(1.3, 0.6, 0.8), segs=6, rings=4)
    for s, x in (("L", 1), ("R", -1)):
        p.blob((0.175 * x, 0, 0.325), 0.075, "golem-stone", lambda co, s=s: {f"upperarm.{s}": 0.5, "spine": 0.5}, scale=(1, 0.9, 0.85), segs=9, rings=6)
        p.blob((0.19 * x, 0, 0.26), 0.05, "golem-dark", f"upperarm.{s}", segs=8, rings=5)
        p.blob((0.2 * x, -0.01, 0.195), 0.06, "golem-stone", f"forearm.{s}", scale=(1, 1, 1.25), segs=9, rings=6)
        p.blob((0.205 * x, -0.02, 0.12), 0.06, "golem-dark", f"hand.{s}", scale=(1.05, 1.1, 0.95), segs=9, rings=6)
        for k in range(3):  # moss on the shoulders
            a = k * 2.2 + x
            c = (0.175 * x + 0.025 * math.cos(a), 0.025 * math.sin(a), 0.385)
            p.spike(c, (c[0] + 0.01 * math.cos(a), c[1] + 0.01 * math.sin(a), c[2] + 0.025), 0.012, "grass", "spine", segs=4, steps=2)


def werewolf(p):
    """Hunched, shaggy wolf-man: snout, ears, yellow eyes, claws, a tail, and a torn team cloak and cuffs."""
    shag = lambda a, z, r: r * (1 + 0.06 * math.sin(11 * a + z * 40) + 0.03 * wobble(a, z, 3))  # noqa: E731
    for s, x in (("L", 1), ("R", -1)):
        p.blob((0.065 * x, 0.0, 0.12), 0.055, "fur", "hips", scale=(1, 1.1, 1.1), segs=10, rings=7)
        p.blob((0.065 * x, -0.055, 0.065), 0.045, "fur", f"foot.{s}", scale=(0.9, 1.5, 0.55), segs=9, rings=6)
        for k in (-1, 0, 1):
            p.spike((0.065 * x + 0.02 * k, -0.115, 0.06), (0.065 * x + 0.025 * k, -0.14, 0.045), 0.007, "claw", f"foot.{s}", segs=4, steps=2)
    p.lathe([(0.0, 0.11), (0.13, 0.12), (0.15, 0.2), (0.16, 0.27), (0.14, 0.32), (0.08, 0.35), (0.0, 0.36)], 16, "fur", body_weights(0.16, 0.3), rmod=shag, at=Matrix.Diagonal((1, 0.85, 1, 1)))
    p.blob((0, -0.1, 0.26), 0.08, "fur-light", "spine", scale=(1, 0.5, 1.1), segs=10, rings=7)
    # the head, pushed forward: skull, snout, nose, jaw with fangs, ears, ruff
    p.blob((0, -0.05, 0.39), 0.075, "fur", "head", scale=(1, 1, 0.95), segs=14, rings=9)
    p.spike((0, -0.08, 0.38), (0, -0.19, 0.37), 0.045, "fur", "head", segs=8, steps=4, r1=0.022)
    p.blob((0, -0.195, 0.375), 0.016, "eye", "head", segs=6, rings=4)
    p.spike((0, -0.08, 0.35), (0, -0.165, 0.348), 0.032, "fur-light", "head", segs=7, steps=3, r1=0.016)
    for x in (0.017, -0.017):
        p.spike((x, -0.16, 0.36), (x, -0.16, 0.345), 0.005, "claw", "head", segs=4, steps=1)
        p.blob((x * 1.7, -0.12, 0.41), 0.012, "wolf-eye", "head", scale=(1.2, 0.6, 0.8), segs=6, rings=4)
        p.spike((x * 2.6, -0.03, 0.44), (x * 3.6, -0.01, 0.53), 0.026, "fur", "head", segs=5, steps=3)
    for k in range(9):
        a = math.pi * (0.1 + 0.8 * k / 8)
        p.spike((0.08 * math.cos(a), 0.05 * math.sin(a) - 0.02, 0.34), (0.11 * math.cos(a), 0.08 * math.sin(a) - 0.01, 0.31), 0.03, "fur", "head", segs=5, steps=2)
    # tail
    p.spike((0, 0.1, 0.15), (0, 0.24, 0.1), 0.04, "fur", "hips", segs=7, steps=5, bend=(0, 0, 0.05))
    # arms: long and shaggy, clawed hands
    for s, x in (("L", 1), ("R", -1)):
        p.blob((0.155 * x, 0, 0.3), 0.062, "fur", lambda co, s=s: {f"upperarm.{s}": 0.5, "spine": 0.5}, segs=10, rings=7)
        p.lathe([(0.048, 0.3), (0.045, 0.24), (0.04, 0.2), (0.036, 0.16)], 10, "fur", chain(s), rmod=shag, at=Matrix.Translation((0.175 * x, -0.005, 0)))
        p.blob((0.177 * x, -0.015, 0.13), 0.04, "fur", f"hand.{s}", scale=(1, 1.1, 1.1), segs=8, rings=6)
        for k in (-1, 0, 1):
            p.spike((0.177 * x + 0.015 * k, -0.04, 0.11), (0.177 * x + 0.02 * k, -0.06, 0.085), 0.007, "claw", f"hand.{s}", segs=4, steps=2)
        p.lathe([(0.042, 0.165), (0.045, 0.18), (0.042, 0.195)], 10, "team", f"forearm.{s}", at=Matrix.Translation((0.175 * x, -0.005, 0)))
    # a torn team cloak over the shoulders and back
    hem = lambda a, z, r: r  # noqa: E731
    p.lathe([(0.11, 0.35), (0.17, 0.3), (0.2, 0.2), (0.21, 0.14)], 12, "team", body_weights(0.16, 0.3), arc=(0.15, math.pi - 0.15), rmod=hem,
            zmod=lambda a, z, r: (0.03 * abs(math.sin(5 * a)) if z < 0.2 else 0))


def slime(p):
    """A wobbling jelly with the wizard's hat on top: translucent green, big eyes, pseudopod arms."""
    drip = lambda a, z, r: r * (1 + 0.05 * math.sin(5 * a + 1) + (0.08 * max(0, math.sin(7 * a)) if z < 0.1 else 0))  # noqa: E731

    def w(co):
        t = min(max((co.z - 0.12) / 0.2, 0), 1)
        return {"hips": 1 - t, "spine": t * (1 - t) * 2, "head": t * t}

    p.lathe([(0.0, 0.05), (0.24, 0.052), (0.255, 0.08), (0.24, 0.15), (0.2, 0.23), (0.14, 0.3), (0.07, 0.34), (0.0, 0.35)], 22, "slime", w, rmod=drip)
    for x in (0.05, -0.05):
        p.blob((x, -0.17, 0.25), 0.035, "beard", "head", scale=(1, 0.6, 1.1), segs=10, rings=7)
        p.blob((x * 0.95, -0.19, 0.25), 0.017, "eye", "head", scale=(1, 0.6, 1.1), segs=8, rings=5)
    p.blob((0, -0.21, 0.19), 0.025, "eye", "spine", scale=(1.5, 0.4, 0.5), segs=8, rings=5)
    # a few bubbles inside
    for c, r in (((0.08, 0.05, 0.12), 0.02), ((-0.1, 0.02, 0.17), 0.015), ((0.02, 0.09, 0.22), 0.012)):
        p.blob(c, r, "beard", "hips", segs=6, rings=4)
    for s, x in (("L", 1), ("R", -1)):
        p.spike((0.17 * x, -0.03, 0.2), (0.26 * x, -0.04, 0.15), 0.05, "slime", chain(s, lo=0.0, mid=0.3), segs=8, steps=4, bend=(0, 0, 0.03), r1=0.03)
        p.blob((0.26 * x, -0.04, 0.15), 0.03, "slime", f"hand.{s}", segs=8, rings=6)
    # the hat, slumped on top
    p.lathe([(0.15, 0.33), (0.155, 0.338), (0.09, 0.345)], 18, "team", "head", rmod=lambda a, z, r: r * (1 + 0.04 * math.sin(3 * a)))
    p.lathe([(0.085, 0.345), (0.06, 0.42), (0.035, 0.5), (0.008, 0.56)], 12, "team", "hat", path=lambda z: (0, 0.12 * max(0, z - 0.42) ** 1.0, -0.0), cap_bottom=True)
    p.lathe([(0.087, 0.345), (0.084, 0.37)], 18, "gold", "head")


def gnome(p):
    """A little bearded gnome: the wizard's head and beard, a belted tunic, a tall team-coloured hat."""
    for build in (build_head, build_hands, build_boots, build_body_male, build_hat_pointed, build_robe_belted):
        q = build()
        tmp = bpy.data.meshes.new("tmp")
        q.bm.to_mesh(tmp)
        q.bm.free()
        p.bm.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)
    # a big round nose and rosy cheeks
    p.blob((0, -0.1, 0.39), 0.028, "mushroom", "head", segs=10, rings=7)


def mist(p):
    """A ghostly column of mist with a face and trailing wisp arms, swirling with team-coloured light."""

    def w(co):
        t = min(max((co.z - 0.1) / 0.25, 0), 1)
        return {"hips": 1 - t, "spine": t * (1 - t) * 2, "head": t * t}

    swirl = lambda z: (0.025 * math.sin(z * 18), 0.02 * math.cos(z * 14), 0)  # noqa: E731
    lumpy = lambda a, z, r: r * (1 + 0.12 * math.sin(4 * a + z * 30) + 0.05 * wobble(a, z, 4))  # noqa: E731
    p.lathe([(0.02, 0.08), (0.08, 0.1), (0.13, 0.16), (0.16, 0.24), (0.15, 0.31), (0.12, 0.37), (0.13, 0.42), (0.1, 0.47), (0.0, 0.5)], 18, "mist", w, rmod=lumpy, path=swirl)
    p.lathe([(0.0, 0.05), (0.05, 0.08), (0.02, 0.1)], 10, "mist", "hips")
    # a ribbon of team light spiralling up inside the mist
    for k in range(14):
        t0, t1 = k / 14, (k + 1) / 14
        a0, a1 = t0 * 4 * math.pi, t1 * 4 * math.pi
        r0, r1 = 0.06 + 0.06 * math.sin(math.pi * t0), 0.06 + 0.06 * math.sin(math.pi * t1)
        p.spike((r0 * math.cos(a0), r0 * math.sin(a0), 0.1 + 0.33 * t0), (r1 * math.cos(a1), r1 * math.sin(a1), 0.1 + 0.33 * t1), 0.009, "team-glow", w, segs=4, steps=1, r1=0.009)
    for x in (0.035, -0.035):
        p.blob((x, -0.12, 0.42), 0.017, "ghost-eye", "head", scale=(1, 0.5, 1.3), segs=8, rings=5)
    p.blob((0, -0.13, 0.37), 0.02, "eye", "head", scale=(1, 0.5, 1.4), segs=8, rings=5)
    for s, x in (("L", 1), ("R", -1)):
        p.spike((0.12 * x, -0.01, 0.31), (0.2 * x, -0.04, 0.16), 0.045, "mist", chain(s, lo=0.12, mid=0.24), segs=8, steps=5, bend=(0.02 * x, -0.02, 0.0))
        p.blob((0.2 * x, -0.04, 0.15), 0.022, "mist", f"hand.{s}", segs=6, rings=4)


# id: (builder, size, arm offset)
FORMS = {
    "big-man": (big_man, 1.35, 0.07),
    "golem": (golem, 1.15, 0.075),
    "werewolf": (werewolf, 1.15, 0.045),
    "slime": (slime, 1.0, 0.13),
    "gnome": (gnome, 0.55, 0.0),
    "mist": (mist, 1.05, 0.08),
}

# ------------------------------------------------------------------------------------------- objects


def to_object(part, col, rig, extra_groups=()):
    bmesh.ops.recalc_face_normals(part.bm, faces=part.bm.faces)
    for f in part.bm.faces:
        f.smooth = True
    # only the materials it uses (keeps the export small); slots go on before to_mesh, which keeps the indices
    used = sorted({f.material_index for f in part.bm.faces})
    remap = {old: new for new, old in enumerate(used)}
    for f in part.bm.faces:
        f.material_index = remap[f.material_index]
    me = bpy.data.meshes.new(part.name)
    for i in used:
        me.materials.append(MATS[i])
    part.bm.to_mesh(me)
    part.bm.free()
    me.calc_loop_triangles()
    ob = bpy.data.objects.new(part.name, me)
    col.objects.link(ob)
    for g in GROUPS:
        ob.vertex_groups.new(name=g)
    ob.parent = rig
    ob.modifiers.new("rig", "ARMATURE").object = rig
    return ob, len(me.loop_triangles)


def build_form(fid):
    build, K, dx = FORMS[fid]
    name = f"form-{fid}"
    col = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    for o in list(col.objects):
        bpy.data.objects.remove(o)
    S = Matrix.Translation((0, 0, 0.05)) @ Matrix.Diagonal((K, K, K, 1)) @ Matrix.Translation((0, 0, -0.05))
    arm_data = bpy.data.armatures.get(name + "-rig") or bpy.data.armatures.new(name + "-rig")
    rig = bpy.data.objects.new(name + "-rig", arm_data)
    col.objects.link(rig)
    bpy.context.view_layer.objects.active = rig
    for o in bpy.context.view_layer.objects:
        o.select_set(o == rig)
    bpy.ops.object.mode_set(mode="EDIT")
    for b in list(arm_data.edit_bones):
        arm_data.edit_bones.remove(b)
    for bname, (h, t, parent) in form_bones(dx).items():
        eb = arm_data.edit_bones.new(bname)
        eb.head, eb.tail, eb.roll = (S @ Vector(h)) if bname != "root" else Vector(h), (S @ Vector(t)) if bname != "root" else Vector(t), 0
        if parent:
            eb.parent = arm_data.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in rig.pose.bones:
        pb.rotation_mode = "QUATERNION"

    tris = {}
    base = build_base()
    ob, tris["base"] = to_object(base, col, rig)
    fig = Part("figure")
    build(fig)
    bmesh.ops.transform(fig.bm, matrix=S, verts=list(fig.bm.verts))
    ob, tris["figure"] = to_object(fig, col, rig)
    ob.name = f"{fid}-figure"

    rig.animation_data_create()
    for t in list(rig.animation_data.nla_tracks):
        rig.animation_data.nla_tracks.remove(t)
    for clip, (frames, loop, keys) in CLIPS.items():
        aname = f"{fid}:{clip}"
        old = bpy.data.actions.get(aname)
        if old:
            bpy.data.actions.remove(old)
        act = bpy.data.actions.new(aname)
        act.use_fake_user = True
        rig.animation_data.action = act
        prev_q = {}
        for f in sorted(keys):
            pose = keys[f]
            for pb in rig.pose.bones:
                spec = dict(pose.get(pb.name, {}))
                if "l" in spec:
                    spec["l"] = tuple(x * K for x in spec["l"])
                apply(pb, spec)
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
        track.name = clip
        track.strips.new(aname, 0, act)
        track.mute = True
    for pb in rig.pose.bones:
        apply(pb, {})
    return tris


def apply(pb, spec):
    B = pb.bone.matrix_local.to_3x3()
    Bi = B.inverted()
    r = spec.get("r", (0, 0, 0))
    pb.rotation_quaternion = (Bi @ Euler([math.radians(a) for a in r], "XYZ").to_matrix() @ B).to_quaternion()
    pb.location = Bi @ Vector(spec.get("l", (0, 0, 0)))
    s = spec.get("s", 1.0)
    pb.scale = (s, s, s)


bpy.context.scene.render.fps = FPS
ONLY = globals().get("ONLY")
result = {fid: build_form(fid) for fid in FORMS if not ONLY or fid in ONLY}
