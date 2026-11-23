# Transformed forms (docs/3d-style-guide.md, "Transformed forms" and "Miniature look"): Big Man, Golem,
# Werewolf, Slime, Gnome and Mist. Run inside Blender after copying wizard.py next to this script; it reuses
# the wizard's materials, part builder, bones and every animation clip, so forms move like the wizard.
# Deterministic.
#
# Each form is collection "form-<id>" with armature "form-<id>-rig", the wizard's base ("<id>-base", team rim)
# and skinned figure meshes (see FORMS; Big Man has a body-male and a body-female figure). Arms are single
# smooth tubes (limb()), with the arm bones placed to match. Figures are built in the wizard's frame and
# then scaled about the top of the base by the form's size (Big Man and Golem overhang the base, the Gnome is
# about half height); the base stays the same. Clips are actions "<form>:<clip>" on NLA tracks named after
# the clip, so the export names them exactly as clips.json.
#
# Team colour: "team" (tinted by the client) and "team-glow" (glows in the owner's colour).
import math
import random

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
    material("fur-dark", "#45301e", 0.95),
    material("claw", "#ece3cf", 0.5),
    material("wolf-eye", "#ffd23a", 0.4, emit=2.0),
    material("golem-stone", "#8a8b8f", 0.95),
    material("golem-dark", "#5d5e63", 0.95),
    material("slime", "#59d36b", 0.15, emit=0.25),
    material("mist", "#cfd8e3", 0.8, emit=0.15),
    material("mist-core", "#e8eef5", 0.8, emit=0.3),
    material("ghost-eye", "#bfefff", 0.4, emit=1.5),
    material("tunic", "#6d4a8c", 0.85),
]
MI = {m.name: i for i, m in enumerate(MATS)}
for name, alpha in (("slime", 0.72), ("mist", 0.3), ("mist-core", 0.35)):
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


def form_bones(arm):
    """The wizard's bones; arm = (shoulder, elbow, wrist) for the left arm (mirrored for the right) puts the
    arm bones where the form's arms are, or None to keep the wizard's."""
    out = dict(BONES)
    if arm:
        sh, el, wr = (Vector(v) for v in arm)
        for side, k in (("L", 1), ("R", -1)):
            m = lambda v: tuple((v.x * k, v.y, v.z))  # noqa: E731
            out[f"upperarm.{side}"] = (m(sh), m(el), "spine")
            out[f"forearm.{side}"] = (m(el), m(wr), f"upperarm.{side}")
            out[f"hand.{side}"] = (m(wr), m(wr + Vector((0, -0.005, -0.04))), f"forearm.{side}")
    return out


def limb(p, arm, radii, mat, fist=None, rmod=None, segs=14):
    """Both arms as single smooth tubes (style guide: parts look like one piece): a rounded, closed shoulder cap
    sunk into the body and partly weighted to the spine, a curve through the elbow that blends between upper arm
    and forearm, closed at the wrist. fist = (radius, material, scale) adds a hand sunk into the wrist."""
    sh, el, wr = (Vector(v) for v in arm)
    r_sh, r_el, r_wr = radii
    cap = r_sh * 0.6
    top, bot = sh.z, wr.z
    zs = [top + cap * math.sin(math.pi / 2 * (1 - i / 4)) for i in range(4)] + [top - (top - bot) * i / 10 for i in range(11)]

    def radius(z):
        if z > top:
            return r_sh * math.sqrt(max(0.0, 1 - ((z - top) / cap) ** 2))
        t = (top - z) / (top - bot)
        te = (top - el.z) / (top - bot)
        if t < te:
            u = t / te
            return r_sh + (r_el - r_sh) * (0.5 - 0.5 * math.cos(math.pi * u))
        u = (t - te) / (1 - te)
        return r_el + (r_wr - r_el) * (0.5 - 0.5 * math.cos(math.pi * u))

    for side, k in (("L", 1), ("R", -1)):
        p0, p1, p2 = Vector((sh.x * k, sh.y, 0)), Vector((el.x * k, el.y, 0)), Vector((wr.x * k, wr.y, 0))
        # a quadratic curve through the elbow: control point so the curve passes through it at its height
        te = (top - el.z) / (top - bot)
        c = (p1 - p0 * (1 - te) ** 2 - p2 * te * te) / max(1e-6, 2 * te * (1 - te))

        def path(z, p0=p0, c=c, p2=p2, k=k):
            t = min(max((top - z) / (top - bot), 0), 1)
            v = p0 * (1 - t) ** 2 + c * 2 * t * (1 - t) + p2 * t * t
            lean = max(0.0, z - top) * 1.2  # the cap leans in toward the neck, into the body
            return (v.x - lean * k, v.y, 0)

        def w(co, side=side):
            t = min(max((el.z + 0.02 - co.z) / 0.04, 0), 1)
            sp = min(max((co.z - (top - 0.02)) / 0.04, 0), 1) * 0.6
            return {f"upperarm.{side}": (1 - t) * (1 - sp), f"forearm.{side}": t, "spine": sp}

        p.lathe([(radius(z), z) for z in zs], segs, mat, w, path=path, rmod=rmod, cap_top=True, cap_bottom=True)
        if fist:
            fr, fm, fs = fist
            p.blob((wr.x * k, wr.y - 0.01, wr.z - fr * 0.55), fr, fm, f"hand.{side}", scale=fs, segs=10, rings=7)


# ------------------------------------------------------------------------------------------------- forms


BIG_ARM = ((0.165, 0.0, 0.31), (0.19, 0.0, 0.235), (0.2, -0.015, 0.165))


def big_man(p, female=False):
    """A hulking brute: barrel chest, a team-coloured kilt and headband, huge fists. The female figure has a
    team wrap over the chest, a high ponytail and a softer face instead of the stubble."""
    for s, x in (("L", 1), ("R", -1)):
        p.blob((0.065 * x, -0.005, 0.11), 0.05, "cloth-dark", "hips", scale=(1, 1, 1.2), segs=10, rings=7)
        p.blob((0.065 * x, -0.05, 0.07), 0.05, "leather", f"foot.{s}", scale=(0.95, 1.4, 0.6), segs=10, rings=6)
    folds_ = lambda a, z, r: r * (1 + 0.05 * math.sin(9 * a) + 0.02 * wobble(a, z, 1))  # noqa: E731
    p.lathe([(0.14, 0.085), (0.165, 0.1), (0.155, 0.16), (0.15, 0.205)], 20, "team", "hips", rmod=folds_)
    p.lathe([(0.15, 0.2), (0.158, 0.21), (0.15, 0.222)], 20, "leather", body_weights())
    p.blob((0, -0.155, 0.212), 0.022, "gold", body_weights(), scale=(1.2, 0.45, 0.9), segs=8, rings=5)
    at = Matrix.Diagonal((1, 0.82, 1, 1))
    p.lathe([(0.15, 0.215), (0.175, 0.25), (0.18, 0.29), (0.165, 0.33), (0.11, 0.36), (0.0, 0.37)], 20, "skin", body_weights(0.2, 0.32), at=at)
    if female:
        # a team wrap round the chest, knotted at the front
        p.lathe([(0.183, 0.262), (0.188, 0.28), (0.186, 0.31), (0.172, 0.325)], 20, "team", "spine", at=at, rmod=lambda a, z, r: r * (1 + 0.015 * math.sin(6 * a)))
        p.blob((0, -0.158, 0.295), 0.02, "team", "spine", scale=(1.3, 0.6, 1), segs=8, rings=5)
    # head: small for the body, a team headband
    p.blob((0, -0.03, 0.405), 0.072, "skin", "head", scale=(1, 0.95, 1), segs=14, rings=9)
    for x in (0.026, -0.026):
        p.blob((x, -0.096, 0.41), 0.01, "eye", "head", segs=6, rings=4)
        if female:
            p.spike((x * 0.6, -0.094, 0.428), (x * 1.5, -0.09, 0.433), 0.005, "hair", "head", segs=4, steps=2)
            p.blob((x * 1.6, -0.085, 0.39), 0.011, "mushroom", "head", scale=(1, 0.4, 0.7), segs=6, rings=4)
        else:
            p.spike((x * 0.4, -0.093, 0.426), (x * 1.6, -0.088, 0.43), 0.011, "hair", "head", segs=5, steps=2)
    p.blob((0, -0.104, 0.395), 0.018 if not female else 0.013, "skin", "head", scale=(1, 1, 1.1), segs=8, rings=5)
    if female:
        # hair over the top and back, a high ponytail
        p.blob((0, -0.015, 0.425), 0.074, "hair", "head", scale=(1.02, 0.98, 0.8), segs=14, rings=8)
        p.spike((0, 0.04, 0.46), (0, 0.13, 0.33), 0.03, "hair", "head", segs=7, steps=5, bend=(0, 0.04, 0.03))
    else:
        p.blob((0, -0.07, 0.365), 0.05, "hair", "head", scale=(1.1, 0.7, 0.55), segs=10, rings=6)
    p.lathe([(0.073, 0.42), (0.076, 0.432), (0.072, 0.444)], 16, "team", "head", at=Matrix.Translation((0, -0.03, 0)))
    for k in (-1, 1):
        p.spike((0.01 * k, 0.04, 0.432), (0.03 * k, 0.1, 0.39), 0.012, "team", "head", segs=5, steps=3, r1=0.004)
    limb(p, BIG_ARM, (0.068, 0.056, 0.048), "skin", fist=(0.052, "skin", (1, 1.05, 1)))
    for s, x in (("L", 1), ("R", -1)):
        p.lathe([(0.05, 0.17), (0.053, 0.18), (0.05, 0.19)], 12, "gold", f"forearm.{s}", at=Matrix.Translation((0.199 * x, -0.013, 0)))


def big_man_female(p):
    big_man(p, female=True)


GOLEM_ARM = ((0.17, 0.0, 0.32), (0.195, 0.0, 0.245), (0.205, -0.015, 0.165))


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
    p.blob((0, -0.05, 0.395), 0.075, "golem-stone", "head", scale=(1.1, 1, 0.9), segs=11, rings=8)
    p.blob((0, -0.1, 0.425), 0.034, "golem-dark", "head", scale=(2.0, 0.7, 0.55), segs=8, rings=5)
    for x in (0.026, -0.026):
        p.blob((x, -0.112, 0.4), 0.013, "team-glow", "head", scale=(1.3, 0.6, 0.8), segs=6, rings=4)
    limb(p, GOLEM_ARM, (0.075, 0.058, 0.058), "golem-stone", fist=(0.062, "golem-dark", (1.05, 1.1, 0.95)), rmod=rock, segs=11)
    for s, x in (("L", 1), ("R", -1)):
        for k in range(3):  # moss on the shoulders
            a = k * 2.2 + x
            c = (0.175 * x + 0.025 * math.cos(a), 0.025 * math.sin(a), 0.385)
            p.spike(c, (c[0] + 0.01 * math.cos(a), c[1] + 0.01 * math.sin(a), c[2] + 0.025), 0.012, "grass", "spine", segs=4, steps=2)


WOLF_ARM = ((0.15, 0.0, 0.3), (0.175, 0.0, 0.23), (0.178, -0.012, 0.16))


def werewolf(p):
    """Hunched, shaggy wolf-man: snout, ears, yellow eyes, claws, a tail, and a torn team cloak and cuffs."""
    shag = lambda a, z, r: r * (1 + 0.07 * math.sin(11 * a + z * 40) + 0.05 * math.sin(17 * a - z * 65) + 0.05 * wobble(a, z, 3))  # noqa: E731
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
    # tail, bushy: a few clumps fanning off it
    p.spike((0, 0.1, 0.15), (0, 0.24, 0.1), 0.04, "fur", "hips", segs=7, steps=5, bend=(0, 0, 0.05))
    for k in range(4):
        t = 0.3 + 0.18 * k
        c = (0, 0.1 + 0.14 * t, 0.15 - 0.05 * t + 0.05 * math.sin(math.pi * t))
        p.spike(c, (0.035 * (1 if k % 2 else -1), c[1] + 0.06, c[2] + 0.015 * (k % 3) - 0.01), 0.022, "fur-dark" if k % 2 else "fur", "hips", segs=5, steps=2)
    # wild, shaggy tufts all over the body: uneven lengths, angles and shades, thickest on the shoulders and back
    rnd = random.Random(7)
    prof = [(0.11, 0.12), (0.2, 0.15), (0.27, 0.16), (0.32, 0.14)]

    def body_r(z):
        for (z0, r0), (z1, r1) in zip(prof, prof[1:]):
            if z <= z1:
                return r0 + (r1 - r0) * (z - z0) / (z1 - z0)
        return prof[-1][1]

    for k in range(46):
        z = rnd.uniform(0.13, 0.33)
        a = rnd.uniform(0, 2 * math.pi)
        if math.sin(a) < -0.6 and 0.18 < z < 0.31 and rnd.random() < 0.7:
            continue  # keep the lighter chest mostly clear
        r = body_r(z) * 0.93
        base = Vector((math.cos(a) * r, math.sin(a) * r * 0.85, z))
        out = Vector((math.cos(a), math.sin(a) * 0.85, 0)).normalized()
        length = rnd.uniform(0.03, 0.065) * (1.3 if z > 0.27 else 1.0)
        tip = base + out * length * 0.8 + Vector((rnd.uniform(-0.015, 0.015), rnd.uniform(-0.015, 0.015), -length * rnd.uniform(0.3, 0.8)))
        mat = rnd.choice(("fur", "fur", "fur-dark", "fur-light"))
        p.spike(base, tip, rnd.uniform(0.014, 0.022), mat, body_weights(0.16, 0.3), segs=4, steps=2, bend=(0, 0, rnd.uniform(-0.01, 0.01)))
    # tufts on the arms, flaring at the elbows and wrists
    sh, el, wr = (Vector(v) for v in WOLF_ARM)
    for side, x in (("L", 1), ("R", -1)):
        for k in range(9):
            t = rnd.uniform(0.15, 1.0)
            c = sh.lerp(el, t * 2) if t < 0.5 else el.lerp(wr, (t - 0.5) * 2)
            c = Vector((c.x * x, c.y, c.z))
            a = rnd.uniform(-1.2, 1.2)
            out = Vector((math.cos(a) * x, math.sin(a), 0))
            base = c + out * 0.035
            tip = base + out * rnd.uniform(0.025, 0.045) + Vector((0, 0.01, -0.025))
            wgt = (lambda co, side=side: {f"upperarm.{side}": 1.0}) if t < 0.5 else (lambda co, side=side: {f"forearm.{side}": 1.0})
            p.spike(base, tip, rnd.uniform(0.012, 0.018), rnd.choice(("fur", "fur-dark")), wgt, segs=4, steps=2)
    # arms: long and shaggy, clawed hands
    limb(p, WOLF_ARM, (0.062, 0.046, 0.037), "fur", fist=(0.04, "fur", (1, 1.1, 1.1)), rmod=shag, segs=12)
    for s, x in (("L", 1), ("R", -1)):
        for k in (-1, 0, 1):
            p.spike((0.178 * x + 0.015 * k, -0.045, 0.125), (0.178 * x + 0.02 * k, -0.065, 0.1), 0.007, "claw", f"hand.{s}", segs=4, steps=2)
        p.lathe([(0.04, 0.17), (0.043, 0.182), (0.04, 0.194)], 10, "team", f"forearm.{s}", at=Matrix.Translation((0.177 * x, -0.01, 0)))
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
        bmesh.ops.recalc_face_normals(q.bm, faces=q.bm.faces)
        tmp = bpy.data.meshes.new("tmp")
        q.bm.to_mesh(tmp)
        q.bm.free()
        p.bm.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)
    # a big round nose and rosy cheeks
    p.blob((0, -0.1, 0.39), 0.028, "mushroom", "head", segs=10, rings=7)


def mist(p):
    """A hooded wraith of mist: layered translucent veils (a denser core inside a thin outer shroud) trailing into
    tendrils on the ground, a dark hollow under the hood with two faint points of light, long trailing sleeves,
    wisps curling off the top, and a thread of light in the owner's colour coiling up inside."""

    def w(co):
        t = min(max((co.z - 0.1) / 0.25, 0), 1)
        return {"hips": 1 - t, "spine": t * (1 - t) * 2, "head": t * t}

    swirl = lambda z: (0.02 * math.sin(z * 18), 0.015 * math.cos(z * 14), 0)  # noqa: E731
    ragged = lambda a, z, r: r * (1 + 0.1 * math.sin(5 * a + z * 25) + 0.06 * wobble(a, z, 4) + (0.25 * max(0, math.sin(6 * a + 1)) if z < 0.12 else 0))  # noqa: E731
    hem = lambda a, z, r: (0.03 * math.sin(6 * a + 1) - 0.02) if z < 0.12 else 0  # noqa: E731
    # the inner core, then the outer shroud rising into a hood
    p.lathe([(0.03, 0.07), (0.09, 0.1), (0.12, 0.18), (0.12, 0.28), (0.1, 0.36), (0.0, 0.42)], 14, "mist-core", w, rmod=ragged, path=swirl, cap_bottom=True)
    hood = lambda a, z, r: r * (0.8 if (z > 0.36 and math.sin(a) < -0.5) else 1)  # noqa: E731
    p.lathe([(0.2, 0.09), (0.18, 0.15), (0.165, 0.24), (0.15, 0.31), (0.12, 0.36), (0.125, 0.41), (0.1, 0.46), (0.05, 0.5), (0.0, 0.52)], 20, "mist", w,
            rmod=lambda a, z, r: hood(a, z, ragged(a, z, r)), zmod=hem, path=swirl)
    # the hollow under the hood: dark, with two faint lights
    p.blob((0, -0.085, 0.4), 0.06, "cloth-dark", "head", scale=(1, 0.5, 0.9), segs=10, rings=7)
    for x in (0.022, -0.022):
        p.blob((x, -0.112, 0.405), 0.008, "ghost-eye", "head", scale=(1, 0.5, 0.7), segs=6, rings=4)
    # trailing tendrils on the ground
    for k in range(6):
        a = k * math.pi / 3 + 0.3
        p.spike((0.13 * math.cos(a), 0.13 * math.sin(a), 0.09), (0.27 * math.cos(a + 0.4), 0.27 * math.sin(a + 0.4), 0.06), 0.035, "mist", "hips", segs=6, steps=4, bend=(0, 0, 0.03))
    # wisps curling up off the hood and shoulders
    for c, tip in (((0.0, 0.03, 0.5), (-0.04, 0.09, 0.6)), ((0.1, 0.02, 0.36), (0.15, 0.06, 0.45)), ((-0.1, 0.03, 0.35), (-0.14, 0.08, 0.43))):
        p.spike(c, tip, 0.025, "mist", "head" if c[2] > 0.45 else "spine", segs=6, steps=4, bend=(0.02, 0, 0))
    # a thin thread of team light coiling up inside
    for k in range(16):
        t0, t1 = k / 16, (k + 1) / 16
        a0, a1 = t0 * 5 * math.pi, t1 * 5 * math.pi
        r0, r1 = 0.04 + 0.05 * math.sin(math.pi * t0), 0.04 + 0.05 * math.sin(math.pi * t1)
        p.spike((r0 * math.cos(a0), r0 * math.sin(a0), 0.1 + 0.3 * t0), (r1 * math.cos(a1), r1 * math.sin(a1), 0.1 + 0.3 * t1), 0.005, "team-glow", w, segs=4, steps=1, r1=0.005)
    # long sleeves trailing into wisps
    limb(p, MIST_ARM, (0.05, 0.045, 0.03), "mist", rmod=lambda a, z, r: r * (1 + 0.12 * math.sin(4 * a + z * 30)), segs=10)


MIST_ARM = ((0.12, 0.0, 0.33), (0.16, -0.01, 0.25), (0.19, -0.04, 0.15))


# id: (figures {mesh name: builder}, size, arm (shoulder, elbow, wrist) or None for the wizard's arms).
# Figures named after wizard body variants ("body-male", "body-female") are kit parts: the client shows the one
# matching the wizard's look.
FORMS = {
    "big-man": ({"body-male": big_man, "body-female": big_man_female}, 1.35, BIG_ARM),
    "golem": ({"golem-figure": golem}, 1.15, GOLEM_ARM),
    "werewolf": ({"werewolf-figure": werewolf}, 1.15, WOLF_ARM),
    "slime": ({"slime-figure": slime}, 1.0, ((0.17, -0.03, 0.2), (0.22, -0.035, 0.175), (0.26, -0.04, 0.15))),
    "gnome": ({"gnome-figure": gnome}, 0.55, None),
    "mist": ({"mist-figure": mist}, 1.05, MIST_ARM),
}

# ------------------------------------------------------------------------------------------- objects


def to_object(part, col, rig, recalc=True):
    if recalc:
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
    figures, K, arm = FORMS[fid]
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
    for bname, (h, t, parent) in form_bones(arm).items():
        eb = arm_data.edit_bones.new(bname)
        eb.head, eb.tail, eb.roll = (S @ Vector(h)) if bname != "root" else Vector(h), (S @ Vector(t)) if bname != "root" else Vector(t), 0
        if parent:
            eb.parent = arm_data.edit_bones[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in rig.pose.bones:
        pb.rotation_mode = "QUATERNION"

    tris = {}
    base = build_base()
    base.name = f"{fid}-base"
    ob, tris["base"] = to_object(base, col, rig)
    for mesh_name, build in figures.items():
        fig = Part(mesh_name)
        build(fig)
        bmesh.ops.transform(fig.bm, matrix=S, verts=list(fig.bm.verts))
        ob, tris[mesh_name] = to_object(fig, col, rig, recalc=build is not gnome)
        ob.name = mesh_name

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
