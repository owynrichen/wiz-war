# Wizard miniature kit: one rig, every animation clip, and interchangeable parts (docs/3d-style-guide.md,
# wizwar-model and wizwar-rig-animate skills). Run inside Blender; deterministic.
#
# Builds collection "wizard" with armature "wizard-rig" and one skinned mesh object per part. Parts are
# named <slot>-<variant>; the client shows one variant per slot (WizardLook). Shared parts are always shown.
#   shared: base, head, hands, boots
#   body:   body-male (beard, moustache, big nose), body-female (long hair, braid, side locks)
#   hat:    hat-pointed (tall, crumpled, curled tip), hat-floppy (flops to one side), hat-mushroom (wide dome)
#   robe:   robe-long (folds to the floor), robe-cloak (robe and a cloak), robe-belted (tunic, belt, pouches)
#   prop:   prop-staff (twisted staff, orb), prop-lantern (crook staff, hanging lantern) in the right hand;
#           prop-flame (a flame over the palm), prop-book (spellbook) in the left
# Clips that change with the prop are extra actions named <clip>@<prop> (cast@staff); the client plays
# them when that prop is shown, and the plain clip otherwise.
# The variant lists are also in data/art/wizard-kit.json, which the game reads.
#
# Chibi proportions (about 2.5 heads tall, oversized hat and head) after tabletop wizard miniatures.
# Blender axes: the wizard faces -Y (exports as glTF +Z), Z up, 1 unit = 1 board square, origin at the
# centre of the base on the floor. Poses (clips, below) are written in armature axes (X = the wizard's left,
# -Y = forward, Z = up) and converted to each bone's local axes.
import math

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

FPS = 30
NAME = "wizard"

# ---------------------------------------------------------------------------------------------- materials


def srgb(h):
    """'#rrggbb' to linear RGB (Blender colour sockets are linear)."""
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def material(name, hexc, rough=0.75, metal=0.0, emit=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    rgb = srgb(hexc)
    b.inputs["Base Color"].default_value = (*rgb, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Emission Color"].default_value = (*rgb, 1)
    b.inputs["Emission Strength"].default_value = emit
    m.diffuse_color = (*rgb, 1)
    return m


MATS = [
    material("team", "#e8e8e8", 0.7),
    material("robe", "#6d73a3", 0.85),
    material("cloth-dark", "#3f3a55", 0.9),
    material("skin", "#efbd93", 0.7),
    material("beard", "#ece8df", 0.9),
    material("hair", "#b8572e", 0.8),
    material("gold", "#d6a23c", 0.4, 1.0),
    material("eye", "#1a1a1f", 0.4),
    material("leather", "#7a4b2a", 0.8),
    material("stone", "#8d9097", 0.9),
    material("earth", "#4b3d2f", 0.95),
    material("grass", "#5e8f3c", 0.85),
    material("mushroom", "#c8473a", 0.7),
    material("wood", "#7a5634", 0.85),
    material("orb", "#8fdcff", 0.2, emit=1.5),
    material("flame", "#ffa040", 0.6, emit=2.5),
    material("page", "#efe3c2", 0.9),
]
MI = {m.name: i for i, m in enumerate(MATS)}

# ------------------------------------------------------------------------------------------------- bones
# name: (head, tail, parent). Chibi: short body, big head.
BONES = {
    "root": ((0, 0, 0), (0, 0, 0.06), None),
    "hips": ((0, 0, 0.13), (0, 0, 0.22), "root"),
    "spine": ((0, 0, 0.22), (0, 0, 0.33), "hips"),
    "head": ((0, 0, 0.33), (0, 0, 0.47), "spine"),
    "hat": ((0, 0, 0.48), (0, 0, 0.62), "head"),
}
for s, x in (("L", 1), ("R", -1)):
    BONES[f"upperarm.{s}"] = ((0.1 * x, 0, 0.31), (0.12 * x, 0, 0.24), "spine")
    BONES[f"forearm.{s}"] = ((0.12 * x, 0, 0.24), (0.13 * x, -0.01, 0.17), f"upperarm.{s}")
    BONES[f"hand.{s}"] = ((0.13 * x, -0.01, 0.17), (0.13 * x, -0.015, 0.13), f"forearm.{s}")
    BONES[f"foot.{s}"] = ((0.055 * x, -0.08, 0.05), (0.055 * x, -0.15, 0.035), "hips")
GROUPS = list(BONES)

# ---------------------------------------------------------------------------------------------- geometry


def wobble(a, z, k):
    """Deterministic 'hand-made' irregularity: a few sines of angle and height."""
    return math.sin(3 * a + 7 * z + k) * 0.5 + math.sin(5 * a - 11 * z + 2 * k) * 0.3 + math.sin(2 * a + 23 * z + 3 * k) * 0.2


# Smoothness (wiz-war-8ew.23): more segments round every shape, and lathe outlines drawn through a smooth
# curve (Catmull-Rom) instead of straight steps between their few points. Square shapes (4 segments) and
# short trims (under 4 points) keep their hard edges. Tuned so any one combination stays under 8k triangles.
SEG = 1.15  # segment multiplier round lathes, blobs and spikes
SUB = 1  # extra outline points between each pair of lathe profile points
SEG_BLOB = 1.1  # the same for spheres (heads, hair, hands), which need fewer extra segments


def smooth_profile(profile, sub=SUB):
    """Catmull-Rom through [(r, z)] points, adding `sub` points per span; ends are kept."""
    if len(profile) < 4 or sub < 1:
        return profile
    pts = [profile[0]] + list(profile) + [profile[-1]]
    out = []
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
        out.append(p1)
        for k in range(1, sub + 1):
            t = k / (sub + 1)
            t2, t3 = t * t, t * t * t
            out.append(tuple(0.5 * (2 * p1[j] + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3) for j in (0, 1)))
    out.append(profile[-1])
    return [(max(0.0, r), z) for r, z in out]


class Part:
    """One mesh object: a bmesh with vertex-group weights, built from primitives."""

    def __init__(self, name, detail=1.0):
        self.name = name
        self.detail = detail  # scales the extra smoothness (SEG) for parts seen mostly from afar
        self.bm = bmesh.new()
        self.deform = self.bm.verts.layers.deform.verify()

    def weigh(self, verts, weights):
        for v in verts:
            w = weights(v.co) if callable(weights) else {weights: 1.0}
            for g, x in w.items():
                if x > 0:
                    v[self.deform][GROUPS.index(g)] = x

    def lathe(self, profile, segs, mat, weights, at=Matrix.Identity(4), rmod=None, zmod=None, path=None, arc=None, cap_bottom=False, cap_top=False):
        """Rings from [(radius, z)] about Z. rmod(a, z, r) / zmod(a, z, r) reshape each vertex; path(z) offsets
        each ring's centre (dx, dy, dz) for bends and curls; arc=(a0, a1) makes an open sheet instead of a ring."""
        if segs > 4:
            segs = round(segs * (1 + (SEG - 1) * self.detail))
        profile = smooth_profile(profile) if self.detail >= 1 else profile
        rings = []
        n = segs + 1 if arc else segs
        for r, z in profile:
            c = path(z) if path else (0, 0, 0)
            ring = []
            for i in range(n):
                a = (arc[0] + (arc[1] - arc[0]) * i / segs) if arc else 2 * math.pi * i / segs
                rr = rmod(a, z, r) if rmod else r
                zz = z + (zmod(a, z, r) if zmod else 0)
                ring.append(self.bm.verts.new(at @ Vector((rr * math.cos(a) + c[0], rr * math.sin(a) + c[1], zz + c[2]))))
            rings.append(ring)
        faces = []
        for r0, r1 in zip(rings, rings[1:]):
            for i in range(segs):
                j = i + 1 if arc else (i + 1) % segs
                if r0[i] is r1[i]:
                    continue
                faces.append(self.bm.faces.new((r0[i], r0[j], r1[j], r1[i])))
        if cap_bottom and not arc:
            faces.append(self.bm.faces.new(rings[0][::-1]))
        if cap_top and not arc:
            faces.append(self.bm.faces.new(rings[-1]))
        for f in faces:
            f.material_index = MI[mat]
        self.weigh({v for ring in rings for v in ring}, weights)
        return rings

    def blob(self, center, radius, mat, weights, scale=(1, 1, 1), segs=10, rings=7, rot=None):
        k = 1 + (SEG_BLOB - 1) * self.detail
        segs, rings = round(segs * k), round(rings * k)
        m = Matrix.Translation(center) @ (rot.to_4x4() if rot else Matrix.Identity(4)) @ Matrix.Diagonal((*scale, 1))
        r = bmesh.ops.create_uvsphere(self.bm, u_segments=segs, v_segments=rings, radius=radius, matrix=m)
        for f in {f for v in r["verts"] for f in v.link_faces}:
            f.material_index = MI[mat]
        self.weigh(r["verts"], weights)

    def spike(self, base, tip, r0, mat, weights, segs=7, bend=(0, 0, 0), steps=5, r1=0.0):
        """A tapered, optionally bent cone from base to tip: beard clumps, locks, grass, curled hat tips."""
        base, tip, bend = Vector(base), Vector(tip), Vector(bend)
        if segs > 4:
            segs = round(segs * (1 + (SEG - 1) * self.detail))
            steps = steps + (steps // 2 if self.detail >= 1 else 0)
        axis = tip - base
        q = axis.to_track_quat("Z", "Y")
        rings = []
        for k in range(steps + 1):
            t = k / steps
            c = base + axis * t + bend * math.sin(math.pi * t) * t
            r = r0 + (r1 - r0) * t
            ring = []
            for i in range(segs):
                a = 2 * math.pi * i / segs
                ring.append(self.bm.verts.new(c + q @ Vector((r * math.cos(a), r * math.sin(a), 0))))
            rings.append(ring)
        tip_v = self.bm.verts.new(base + axis * 1.02 + bend * 0)
        faces = [self.bm.faces.new(rings[0][::-1])]
        for r0_, r1_ in zip(rings, rings[1:]):
            for i in range(segs):
                faces.append(self.bm.faces.new((r0_[i], r0_[(i + 1) % segs], r1_[(i + 1) % segs], r1_[i])))
        if r1 == 0.0:
            for i in range(segs):
                faces.append(self.bm.faces.new((rings[-1][i], rings[-1][(i + 1) % segs], tip_v)))
        else:
            self.bm.verts.remove(tip_v)
            faces.append(self.bm.faces.new(rings[-1]))
        for f in faces:
            f.material_index = MI[mat]
        self.weigh({v for ring in rings for v in ring} | ({tip_v} if r1 == 0.0 else set()), weights)

    def prism(self, pts, z0, z1, mat, weights):
        """A flat stone: polygon pts [(x, y)] extruded from z0 to z1, with a slightly smaller top."""
        cx = sum(p[0] for p in pts) / len(pts)
        cy = sum(p[1] for p in pts) / len(pts)
        lo = [self.bm.verts.new((x, y, z0)) for x, y in pts]
        hi = [self.bm.verts.new((cx + (x - cx) * 0.85, cy + (y - cy) * 0.85, z1)) for x, y in pts]
        faces = [self.bm.faces.new(hi)]
        for i in range(len(pts)):
            j = (i + 1) % len(pts)
            faces.append(self.bm.faces.new((lo[i], lo[j], hi[j], hi[i])))
        for f in faces:
            f.material_index = MI[mat]
        self.weigh(lo + hi, weights)


def body_weights(lo=0.15, hi=0.27):
    """Robe and cloak: hips below, spine above, blended between."""

    def w(co):
        t = min(max((co.z - lo) / (hi - lo), 0), 1)
        return {"hips": 1 - t, "spine": t}

    return w


def arm_parts(p, sleeve_r, cuff_mat="team"):
    """Sleeves for a robe: upper sleeve and a flared forearm sleeve with a trimmed cuff."""
    for s, x in (("L", 1), ("R", -1)):
        p.lathe([(sleeve_r[0], 0.315), (sleeve_r[1], 0.24)], 10, "robe", f"upperarm.{s}", at=Matrix.Translation((0.105 * x, 0, 0)))
        fore = Matrix.Translation((0.125 * x, -0.005, 0))
        p.lathe([(sleeve_r[1], 0.245), (sleeve_r[2], 0.2), (sleeve_r[3], 0.175)], 10, "robe", f"forearm.{s}", at=fore)
        p.lathe([(sleeve_r[3], 0.175), (sleeve_r[3] + 0.004, 0.163), (sleeve_r[3] - 0.012, 0.16)], 10, cuff_mat, f"forearm.{s}", at=fore)


# --- shared parts -------------------------------------------------------------------------------------


def build_base():
    p = Part("base", detail=0.3)
    rim = lambda a, z, r: r  # noqa: E731
    p.lathe([(0.3, 0.0), (0.3, 0.034), (0.288, 0.048)], 32, "team", "root", rmod=rim)
    p.lathe([(0.288, 0.048), (0.0, 0.05)], 32, "earth", "root", cap_top=False)
    # flagstones round the edge (feet stand on the earth in the middle)
    stones = [(-2.4, 0.07), (-1.5, 0.06), (-0.4, 0.075), (0.6, 0.065), (1.6, 0.07), (2.6, 0.06)]
    for i, (a, s) in enumerate(stones):
        cx, cy, d = 0.2 * math.cos(a), 0.2 * math.sin(a), s
        pts = [(cx + d * math.cos(t + i) * (0.8 + 0.3 * math.sin(3 * t + i)), cy + d * 0.75 * math.sin(t + i)) for t in [k * 2 * math.pi / 6 for k in range(6)]]
        p.prism(pts, 0.048, 0.062 + 0.004 * (i % 2), "stone", "root")
    # two little mushrooms and a few grass tufts
    for (x, y, h) in ((0.2, 0.12, 0.05), (0.235, 0.06, 0.035)):
        p.lathe([(0.008, 0.05), (0.007, 0.05 + h)], 6, "beard", "root", at=Matrix.Translation((x, y, 0)))
        p.lathe([(0.0, 0.05 + h - 0.006), (0.028 * h / 0.05, 0.05 + h - 0.004), (0.02 * h / 0.05, 0.05 + h + 0.008), (0.0, 0.05 + h + 0.014)], 8, "mushroom", "root", at=Matrix.Translation((x, y, 0)))
    for (x, y) in ((-0.21, 0.1), (-0.16, -0.18), (0.12, -0.2), (-0.24, -0.05)):
        for k in range(3):
            a = k * 2.1 + x * 10
            p.spike((x + 0.008 * math.cos(a), y + 0.008 * math.sin(a), 0.05), (x + 0.03 * math.cos(a), y + 0.03 * math.sin(a), 0.1 + 0.015 * k), 0.007, "grass", "root", segs=4, steps=2)
    return p


def build_head():
    p = Part("head")
    p.blob((0, 0, 0.405), 0.09, "skin", "head", scale=(1, 0.95, 1), segs=16, rings=10)
    for x in (0.032, -0.032):
        p.blob((x, -0.078, 0.418), 0.012, "eye", "head", segs=8, rings=5)
        p.blob((x * 2.85, 0, 0.405), 0.022, "skin", "head", scale=(0.5, 1, 1.2), segs=8, rings=5)  # ears
    return p


def build_hands():
    p = Part("hands")
    for s, x in (("L", 1), ("R", -1)):
        p.blob((0.132 * x, -0.015, 0.145), 0.03, "skin", f"hand.{s}", scale=(0.85, 1.0, 1.15), segs=8, rings=6)
        p.blob((0.118 * x, -0.035, 0.155), 0.012, "skin", f"hand.{s}", segs=6, rings=4)  # thumb
    return p


def build_boots():
    p = Part("boots")
    for s, x in (("L", 1), ("R", -1)):
        p.blob((0.055 * x, -0.1, 0.07), 0.04, "leather", f"foot.{s}", scale=(0.85, 1.35, 0.6), segs=10, rings=6)
    return p


# --- bodies ---------------------------------------------------------------------------------------------


def build_body_male():
    p = Part("body-male")
    p.blob((0, -0.09, 0.392), 0.022, "skin", "head", scale=(1, 1, 1.15), segs=8, rings=6)  # big nose
    # brows
    for x in (0.035, -0.035):
        p.spike((x, -0.08, 0.437), (x + 0.03 * (1 if x > 0 else -1), -0.07, 0.447), 0.009, "beard", "head", segs=5, steps=2)
    # moustache: two curls
    for x in (1, -1):
        p.spike((0.008 * x, -0.092, 0.372), (0.07 * x, -0.07, 0.355), 0.014, "beard", "head", segs=6, steps=4, bend=(0, 0, -0.02))
    # beard: overlapping tapered clumps from the chin down over the chest
    for k, (x, length, ang) in enumerate(((0.0, 0.2, 0), (0.035, 0.17, 0.25), (-0.035, 0.17, -0.25), (0.06, 0.12, 0.5), (-0.06, 0.12, -0.5), (0.018, 0.19, 0.1), (-0.018, 0.19, -0.1))):
        top = (x * 1.1, -0.06 - 0.01 * (k % 2), 0.37)
        tip = (x + math.sin(ang) * 0.05, -0.1 - 0.02 * math.cos(ang), 0.37 - length)
        p.spike(top, tip, 0.038 - 0.004 * (k % 3), "beard", "head", segs=7, steps=5, bend=(0, -0.025, 0.0))
    return p


def build_body_female():
    p = Part("body-female")
    p.blob((0, -0.088, 0.398), 0.014, "skin", "head", segs=8, rings=5)  # small nose
    for x in (0.045, -0.045):
        p.blob((x, -0.074, 0.385), 0.012, "mushroom", "head", scale=(1, 0.4, 0.7), segs=6, rings=4)  # rosy cheeks
        p.spike((x * 0.75, -0.08, 0.437), (x * 1.35, -0.07, 0.442), 0.006, "hair", "head", segs=4, steps=2)  # brows
    # hair: a cap over the back and top of the head, side locks, and a long braid down the back
    p.blob((0, 0.012, 0.418), 0.097, "hair", "head", scale=(1.02, 1.0, 1.0), segs=16, rings=10)
    for x in (1, -1):
        p.spike((0.075 * x, -0.04, 0.43), (0.085 * x, -0.055, 0.29), 0.025, "hair", "head", segs=7, steps=5, bend=(0.01 * x, -0.01, 0))
    y, z = 0.08, 0.37
    for k in range(7):
        r = 0.03 - k * 0.0025
        p.blob((0, y, z), r, "hair", "spine" if k > 2 else "head", scale=(1, 0.9, 1.25), segs=8, rings=6)
        y, z = y + 0.012, z - 0.033
    p.blob((0, y - 0.006, z + 0.022), 0.014, "gold", "spine", segs=8, rings=5)  # braid tie
    p.spike((0, y - 0.006, z + 0.015), (0, y + 0.01, z - 0.03), 0.018, "hair", "spine", segs=6, steps=3)
    return p


# --- hats (team coloured, gold band) ----------------------------------------------------------------------


def brim(p, r, z, droop, waves=3, k=0.0):
    zmod = lambda a, zz, rr: -droop * (rr / r) ** 2 * (0.6 + 0.4 * math.sin(waves * a + k))  # noqa: E731
    p.lathe([(0.0, z + 0.012), (r * 0.55, z + 0.01), (r, z), (r + 0.006, z + 0.012), (r * 0.55, z + 0.02), (0.0, z + 0.022)], 28, "team", "hat", zmod=zmod)


def build_hat_pointed():
    p = Part("hat-pointed")
    brim(p, 0.185, 0.47, 0.018)
    p.lathe([(0.098, 0.488), (0.1, 0.515)], 18, "gold", "hat")
    crumple = lambda a, z, r: r * (1 + 0.1 * wobble(a, z, 1.0))  # noqa: E731
    curl = lambda z: (0, 3.2 * max(0, z - 0.6) ** 1.7, -2.4 * max(0, z - 0.7) ** 1.3)  # noqa: E731
    prof = [(0.096, 0.49), (0.09, 0.53), (0.078, 0.58), (0.062, 0.63), (0.046, 0.675), (0.032, 0.71), (0.021, 0.74), (0.013, 0.765), (0.006, 0.785), (0.0, 0.8)]
    p.lathe(prof, 16, "team", "hat", rmod=crumple, path=curl)
    return p


def build_hat_floppy():
    p = Part("hat-floppy")
    brim(p, 0.175, 0.47, 0.035, waves=2, k=1.2)
    p.lathe([(0.096, 0.485), (0.097, 0.51)], 18, "gold", "hat")
    crumple = lambda a, z, r: r * (1 + 0.12 * wobble(a, z, 2.0))  # noqa: E731
    flop = lambda z: (-2.6 * max(0, z - 0.55) ** 1.4, 0.4 * max(0, z - 0.55) ** 1.5, -3.6 * max(0, z - 0.62) ** 1.3)  # noqa: E731
    prof = [(0.094, 0.488), (0.09, 0.53), (0.08, 0.57), (0.066, 0.61), (0.05, 0.645), (0.035, 0.675), (0.022, 0.7), (0.011, 0.72), (0.0, 0.735)]
    p.lathe(prof, 16, "team", "hat", rmod=crumple, path=flop)
    return p


def build_hat_mushroom():
    p = Part("hat-mushroom")
    dome = lambda a, z, r: r * (1 + 0.03 * wobble(a, z, 3.0))  # noqa: E731
    p.lathe([(0.0, 0.462), (0.21, 0.455), (0.222, 0.47), (0.205, 0.505), (0.175, 0.545), (0.13, 0.58), (0.075, 0.602), (0.0, 0.612)], 30, "team", "hat", rmod=dome)
    p.lathe([(0.098, 0.468), (0.1, 0.49)], 18, "gold", "hat")
    # pale spots on the cap
    for k, (a, z, s) in enumerate(((0.3, 0.57, 0.022), (1.4, 0.54, 0.018), (2.5, 0.585, 0.02), (3.6, 0.55, 0.024), (4.7, 0.575, 0.017), (5.6, 0.53, 0.02), (1.0, 0.6, 0.015))):
        rr = 0.205 - (z - 0.5) * 1.4
        p.blob((rr * math.cos(a), rr * math.sin(a), z + 0.004), s, "beard", "hat", scale=(1, 1, 0.35), segs=8, rings=4,
               rot=Vector((math.cos(a), math.sin(a), 1.2)).to_track_quat("Z", "Y").to_matrix())
    # a tiny mushroom sprouting from the top
    p.lathe([(0.007, 0.605), (0.006, 0.64)], 6, "beard", "hat")
    p.lathe([(0.0, 0.632), (0.024, 0.635), (0.018, 0.65), (0.0, 0.656)], 8, "mushroom", "hat")
    return p


# --- robes (team trim) ------------------------------------------------------------------------------------


def folds(n, depth, hem_wave, k):
    rmod = lambda a, z, r: r * (1 + depth * math.sin(n * a + k) * max(0, 1 - (z - 0.05) / 0.22) + 0.02 * wobble(a, z, k))  # noqa: E731
    zmod = lambda a, z, r: hem_wave * math.sin(5 * a + k) if z < 0.07 else 0  # noqa: E731
    return rmod, zmod


def robe_body(p, hem, mat="robe", flare=0.17, k=0.0):
    rmod, zmod = folds(9, 0.07, 0.01, k)
    p.lathe([(flare + 0.004, hem), (flare + 0.004, hem + 0.022)], 28, "team", body_weights(), rmod=rmod, zmod=zmod)
    prof = [(flare, hem + 0.022), (flare - 0.02, 0.11), (0.125, 0.17), (0.108, 0.22), (0.096, 0.27), (0.085, 0.305), (0.06, 0.33), (0.0, 0.34)]
    prof = [(r, z) for r, z in prof if z >= hem + 0.022 or r == flare]
    p.lathe(prof, 28, mat, body_weights(), rmod=rmod, zmod=zmod)
    p.lathe([(0.072, 0.315), (0.08, 0.33), (0.055, 0.345)], 16, "team", "spine")  # collar


def build_robe_long():
    p = Part("robe-long")
    robe_body(p, 0.05)
    arm_parts(p, (0.03, 0.04, 0.052, 0.062))
    return p


def build_robe_cloak():
    p = Part("robe-cloak")
    robe_body(p, 0.055, flare=0.155, k=1.0)
    arm_parts(p, (0.03, 0.038, 0.046, 0.054))
    # cloak: an open sheet over the shoulders and back, hanging to the floor, lined in team colour
    back = (math.pi / 2 - 2.1, math.pi / 2 + 2.1)  # centred on +Y (behind)
    rmod = lambda a, z, r: r * (1 + 0.08 * math.sin(7 * a) * max(0, 1 - (z - 0.06) / 0.2))  # noqa: E731
    prof = [(0.2, 0.055), (0.17, 0.12), (0.14, 0.2), (0.12, 0.27), (0.1, 0.32), (0.085, 0.345)]
    p.lathe(prof, 20, "cloth-dark", body_weights(0.12, 0.3), rmod=rmod, arc=back)
    p.lathe([(0.205, 0.05), (0.2, 0.06)], 20, "team", body_weights(0.12, 0.3), rmod=rmod, arc=back)
    # a gathered hood at the neck
    p.lathe([(0.075, 0.33), (0.1, 0.35), (0.095, 0.375), (0.07, 0.385)], 16, "cloth-dark", "spine", arc=(math.pi / 2 - 1.6, math.pi / 2 + 1.6))
    p.blob((0, -0.085, 0.33), 0.016, "gold", "spine", segs=8, rings=5)  # clasp
    return p


def build_robe_belted():
    p = Part("robe-belted")
    # trousers to the boots, then a tunic-length robe
    for s, x in (("L", 1), ("R", -1)):
        p.lathe([(0.032, 0.06), (0.036, 0.13)], 8, "cloth-dark", f"foot.{s}", at=Matrix.Translation((0.055 * x, -0.03, 0)))
    rmod, zmod = folds(7, 0.06, 0.008, 2.0)
    p.lathe([(0.15, 0.115), (0.152, 0.135)], 24, "team", body_weights(), rmod=rmod)
    p.lathe([(0.148, 0.135), (0.13, 0.17), (0.11, 0.22), (0.097, 0.27), (0.085, 0.305), (0.06, 0.33), (0.0, 0.34)], 24, "robe", body_weights(), rmod=rmod)
    p.lathe([(0.072, 0.315), (0.08, 0.33), (0.055, 0.345)], 16, "team", "spine")
    # belt, buckle and two pouches
    p.lathe([(0.118, 0.19), (0.12, 0.215)], 24, "leather", body_weights())
    p.blob((0, -0.12, 0.202), 0.02, "gold", "hips", scale=(1.2, 0.4, 1), segs=8, rings=4)
    for x in (1, -1):
        p.blob((0.1 * x, -0.07, 0.17), 0.03, "leather", "hips", scale=(0.8, 0.6, 1), segs=8, rings=6)
        p.blob((0.1 * x, -0.085, 0.192), 0.012, "gold", "hips", segs=6, rings=4)
    arm_parts(p, (0.028, 0.034, 0.038, 0.042), cuff_mat="leather")
    return p



# --- props (held) -----------------------------------------------------------------------------------------
# Each prop has a holding pose (HOLD: arm and hand rotations, written like clip poses). A prop is built where
# it belongs with the rig in that pose (a staff through the fist, a flame on the upturned palm), then moved to
# the hand's rest pose using the hand bone's real transforms, so it is rigid on the hand and exactly in the
# grip whenever the clips put the hand in its holding orientation (see held() below).
HOLD = {
    # fist at chest height, forearm raised and a little out; the staff planted on the base through the fist
    "staff": ("R", {"upperarm.R": (-20, 30, 0), "forearm.R": (-55, 0, 0)}),
    "lantern": ("R", {"upperarm.R": (-20, 30, 0), "forearm.R": (-55, 0, 0)}),
    # palm turned up in front of the chest
    "flame": ("L", {"forearm.L": (-70, 0, 0), "hand.L": (-10, 0, 0)}),
    "book": ("L", {"forearm.L": (-60, 0, 0), "hand.L": (-10, 0, 0)}),
}
STAFF_TILT = 12  # degrees outward from vertical, so the top clears the widest hat brim
PALM = {"R": Vector((-0.132, -0.015, 0.145)), "L": Vector((0.132, -0.015, 0.145))}  # centre of each mitten at rest


def pose_rig(spec):
    """Pose the rig (bone: armature-axis rotation in degrees, as in the clips) and update it."""
    for pb in rig.pose.bones:
        B = pb.bone.matrix_local.to_3x3()
        r = spec.get(pb.name, (0, 0, 0))
        pb.rotation_quaternion = (B.inverted() @ Euler([math.radians(x) for x in r], "XYZ").to_matrix() @ B).to_quaternion()
        pb.location = (0, 0, 0)
        pb.scale = (1, 1, 1)
    bpy.context.view_layer.update()


class Grip:
    """The holding pose of a prop: where the palm is, and how to move geometry built there back to rest."""

    def __init__(self, prop):
        side, spec = HOLD[prop]
        self.bone = f"hand.{side}"
        pose_rig(spec)
        held = rig.pose.bones[self.bone].matrix.copy()
        rest = rig.data.bones[self.bone].matrix_local.copy()
        pose_rig({})
        self.to_rest = rest @ held.inverted()
        self.palm = held @ rest.inverted() @ PALM[side]

    def place(self, p):
        bmesh.ops.transform(p.bm, matrix=self.to_rest, verts=list(p.bm.verts))


def staff_frame(g, top=0.6):
    """Matrix for a staff along local Z from the base floor (z = 0.055) up through the fist, leaning outward."""
    d = Vector((-math.sin(math.radians(STAFF_TILT)), 0, math.cos(math.radians(STAFF_TILT))))
    foot = g.palm + d * ((0.055 - g.palm.z) / d.z)
    return Matrix.Translation(foot) @ d.to_track_quat("Z", "Y").to_matrix().to_4x4()


def staff_shaft(p, at, length):
    twist = lambda a, z, r: r * (1 + 0.25 * math.sin(3 * a + z * 40))  # noqa: E731
    sway = lambda z: (0.004 * math.sin(z * 22), 0.004 * math.cos(z * 17), 0)  # noqa: E731
    p.lathe([(0.012, 0.0), (0.013, 0.15), (0.011, 0.35), (0.012, length)], 8, "wood", "hand.R", at=at, rmod=twist, path=sway, cap_bottom=True, cap_top=True)


def build_prop_staff():
    p = Part("prop-staff")
    g = Grip("staff")
    at = staff_frame(g)
    L = 0.6
    staff_shaft(p, at, L)
    # three carved prongs curling up round an orb
    for k in range(3):
        a = k * 2 * math.pi / 3 + 0.4
        p.spike(at @ Vector((0, 0, L - 0.005)), at @ Vector((0.03 * math.cos(a), 0.03 * math.sin(a), L + 0.09)), 0.01, "wood", "hand.R", segs=5, steps=4,
                bend=at.to_3x3() @ Vector((0.025 * math.cos(a), 0.025 * math.sin(a), -0.01)))
    p.blob(at @ Vector((0, 0, L + 0.04)), 0.03, "orb", "hand.R", segs=12, rings=8)
    g.place(p)
    return p


def build_prop_lantern():
    p = Part("prop-lantern")
    g = Grip("lantern")
    at = staff_frame(g)
    L = 0.6
    staff_shaft(p, at, L)
    # a crook curling forward (-Y), with a lantern hanging straight down from it
    tip = at @ Vector((0, -0.09, L + 0.02))
    p.spike(at @ Vector((0, 0, L - 0.005)), tip, 0.011, "wood", "hand.R", segs=6, steps=5, bend=(0, 0, 0.05), r1=0.008)
    hx, hy, hz = tip.x, tip.y + 0.002, tip.z - 0.005
    p.spike((hx, hy, hz), (hx, hy, hz - 0.05), 0.003, "gold", "hand.R", segs=4, steps=1, r1=0.003)
    top = hz - 0.05
    box = Matrix.Translation((hx, hy, top - 0.565)) @ Matrix.Rotation(math.pi / 4, 4, "Z")
    p.lathe([(0.0, 0.565), (0.022, 0.562), (0.03, 0.555)], 4, "gold", "hand.R", at=box)
    p.lathe([(0.026, 0.555), (0.026, 0.51)], 4, "flame", "hand.R", at=box)
    p.lathe([(0.03, 0.51), (0.022, 0.503), (0.0, 0.5)], 4, "gold", "hand.R", at=box)
    for k in range(4):
        a = k * math.pi / 2 + math.pi / 2
        x, y = hx + 0.029 * math.cos(a), hy + 0.029 * math.sin(a)
        p.spike((x, y, top - 0.057), (x, y, top - 0.008), 0.004, "gold", "hand.R", segs=4, steps=1, r1=0.004)
    g.place(p)
    return p


def build_prop_flame():
    p = Part("prop-flame", detail=0.0)
    g = Grip("flame")
    c = g.palm + Vector((0, 0, 0.035))  # just above the upturned palm
    p.blob(c, 0.022, "flame", "hand.L", segs=10, rings=7)
    for k, (dx, dy, h) in enumerate(((0, 0, 0.075), (0.014, 0.006, 0.05), (-0.012, -0.008, 0.055), (0.004, -0.014, 0.045))):
        p.spike(c + Vector((dx * 0.5, dy * 0.5, 0)), c + Vector((dx, dy, h)), 0.016, "flame", "hand.L", segs=7, steps=4, bend=(0.006 * (k - 1.5), 0, 0))
    g.place(p)
    return p


def build_prop_book():
    p = Part("prop-book")
    g = Grip("book")
    c = g.palm + Vector((-0.012, -0.012, 0.05))  # standing on the palm, in front of the belly
    w, t, h = 0.08, 0.024, 0.095  # width (x), thickness (y), height (z)
    rect = lambda hw, ht: [(c.x - hw, c.y - ht), (c.x + hw, c.y - ht), (c.x + hw, c.y + ht), (c.x - hw, c.y + ht)]  # noqa: E731
    p.prism(rect(w / 2, t / 2), c.z - h / 2, c.z + h / 2, "leather", "hand.L")
    p.prism(rect(w / 2 - 0.002, t / 2 - 0.003), c.z - h / 2 + 0.004, c.z + h / 2 + 0.002, "page", "hand.L")
    p.blob((c.x, c.y - t / 2 - 0.002, c.z + 0.01), 0.012, "gold", "hand.L", scale=(1, 0.3, 1), segs=8, rings=4)  # clasp
    g.place(p)
    return p


PARTS = [build_base, build_head, build_hands, build_boots, build_body_male, build_body_female,
         build_hat_pointed, build_hat_floppy, build_hat_mushroom, build_robe_long, build_robe_cloak, build_robe_belted,
         build_prop_staff, build_prop_lantern, build_prop_flame, build_prop_book]

# ------------------------------------------------------------------------------------------- objects

col = bpy.data.collections.get(NAME) or bpy.data.collections.new(NAME)
if col.name not in bpy.context.scene.collection.children:
    bpy.context.scene.collection.children.link(col)
for o in list(col.objects):
    bpy.data.objects.remove(o)
for me in [m for m in bpy.data.meshes if m.users == 0]:
    bpy.data.meshes.remove(me)

arm_data = bpy.data.armatures.get(NAME + "-rig") or bpy.data.armatures.new(NAME + "-rig")
rig = bpy.data.objects.new(NAME + "-rig", arm_data)
col.objects.link(rig)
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

TRIS = {}
for build in PARTS:
    part = build()
    bmesh.ops.recalc_face_normals(part.bm, faces=part.bm.faces)
    for f in part.bm.faces:
        f.smooth = True
    me = bpy.data.meshes.new(part.name)
    for m in MATS:
        me.materials.append(m)
    part.bm.to_mesh(me)
    part.bm.free()
    me.calc_loop_triangles()
    TRIS[part.name] = len(me.loop_triangles)
    ob = bpy.data.objects.new(part.name, me)
    col.objects.link(ob)
    for g in GROUPS:
        ob.vertex_groups.new(name=g)
    ob.parent = rig
    ob.modifiers.new("rig", "ARMATURE").object = rig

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
            if isinstance(v, dict):
                out.setdefault(k, {}).update(v)
            else:
                out[k] = v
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


# Prop variants of clips (<clip>@<prop>). The staff and lantern are in the right hand, the flame and book in
# the left. Unlisted clips play as usual with the prop simply held.
staff_smash = {0: {}, 7: merge({"spine": R(r=(-12, 0, -12)), "staff": -25}, arms(-125, 45, -10, side="R"), arms(-90, 20, -20, side="L")),
               12: merge({"spine": R(r=(22, 0, 0)), "hips": R(l=(0, -0.02, 0)), "staff": 75}, arms(-60, 0, 0, side="R"), arms(-50, 15, 0, side="L")),
               16: merge({"spine": R(r=(18, 0, 0)), "staff": 65}, arms(-55, side="R"), arms(-45, 10, side="L")), 24: {}}
CLIPS.update({
    "weapon-attack@staff": (24, False, staff_smash),
    "weapon-attack@lantern": (24, False, staff_smash),
    "cast@staff": (24, False, {0: {}, 8: merge({"spine": R(r=(-8, 0, 0)), "head": R(r=(-14, 0, 0))}, arms(-165, 0, 0, side="R"), arms(-40, -35, side="L")),
                               14: merge({"spine": R(r=(6, 0, 0)), "hips": R(l=(0, 0, 0.015))}, arms(-150, 0, 0, side="R"), arms(-60, -40, side="L")), 18: merge({"spine": R(r=(4, 0, 0))}, arms(-140, side="R")), 24: {}}),
    "cast-target@staff": (24, False, {0: {}, 8: merge({"spine": R(r=(-6, 0, -10)), "staff": 15}, arms(-120, 0, 0, side="R")), 13: merge({"spine": R(r=(10, 0, 10)), "staff": 55}, arms(-88, 0, 0, side="R"), arms(10, -20, side="L")),
                                      20: merge({"spine": R(r=(10, 0, 10)), "staff": 50}, arms(-85, side="R")), 24: {}}),
    "cast@lantern": (24, False, {0: {}, 9: merge({"head": R(r=(-20, 0, 0)), "hips": R(l=(0, 0, 0.02))}, arms(-170, 10, 0, side="R"), arms(-30, -30, side="L")),
                                 16: merge({"head": R(r=(-18, 0, 0)), "hips": R(l=(0, 0, 0.02))}, arms(-165, 5, 0, side="R"), arms(-30, -30, side="L")), 24: {}}),
    "cast@flame": (24, False, {0: {}, 7: merge({"spine": R(r=(-6, 0, 15))}, arms(-40, 0, -80, side="L")), 12: merge({"spine": R(r=(12, 0, -12))}, arms(-95, 0, 0, side="L")),
                               17: merge({"spine": R(r=(10, 0, -10))}, arms(-90, side="L")), 24: {}}),
    "cast-target@flame": (24, False, {0: {}, 7: merge({"spine": R(r=(-10, 0, 20))}, arms(40, 0, -60, side="L")), 12: merge({"spine": R(r=(14, 0, -18))}, arms(-110, 0, 0, side="L")),
                                      17: merge({"spine": R(r=(10, 0, -12))}, arms(-80, side="L")), 24: {}}),
    "cast@book": (24, False, {0: {}, 8: merge({"head": R(r=(18, 0, 0)), "spine": R(r=(4, 0, 0))}, arms(-60, 10, -70, side="L"), arms(-50, -20, -30, side="R")),
                              14: merge({"head": R(r=(-6, 0, 0)), "spine": R(r=(-6, 0, 0))}, arms(-60, 10, -70, side="L"), arms(-130, -25, 0, side="R")),
                              18: merge({"head": R(r=(-4, 0, 0))}, arms(-55, 10, -65, side="L"), arms(-120, -20, side="R")), 24: {}}),
})


# Held props stay upright: the holding hand cancels the arm's rotation, plus an optional extra tilt per pose
# ("staff": degrees, + tips the top forward). Applied to the explicit prop clips above, and generated for
# every other clip that lifts the holding arm a lot, so a staff or flame never turns upside down.
def _rot(r):
    return Euler([math.radians(x) for x in r], "XYZ").to_matrix()


def held(keys, prop):
    """A clip with a prop held. Where the clip leaves the holding arm hanging, it takes the holding pose
    (HOLD). The hand then turns so that the arm and hand together match the holding pose's orientation
    exactly (solved with rotation matrices), so the prop stays in the grip at its holding angle whatever the
    arm does. "staff" in a pose adds a deliberate forward (+) or backward tilt, in degrees."""
    side, spec = HOLD[prop]
    up, fore, hand_b = f"upperarm.{side}", f"forearm.{side}", f"hand.{side}"
    target = _rot(spec.get(up, (0, 0, 0))) @ _rot(spec.get(fore, (0, 0, 0))) @ _rot(spec.get(hand_b, (0, 0, 0)))
    low = lift(keys, side) < 35
    out = {}
    for f, pose in keys.items():
        pose = {k: (dict(v) if isinstance(v, dict) else v) for k, v in pose.items()}
        extra = pose.pop("staff", 0)
        if low:
            for bone in (up, fore):
                if bone in spec:
                    b = pose.setdefault(bone, {})
                    r = b.get("r", (0, 0, 0))
                    b["r"] = tuple(x + y for x, y in zip(r, spec[bone]))
        arm = _rot(pose.get(up, {}).get("r", (0, 0, 0))) @ _rot(pose.get(fore, {}).get("r", (0, 0, 0)))
        rh = arm.inverted() @ _rot((extra, 0, 0)) @ target
        pose.setdefault(hand_b, {})["r"] = tuple(math.degrees(x) for x in rh.to_euler("XYZ"))
        out[f] = pose
    return out


def lift(keys, side):
    return max((abs(p.get(f"upperarm.{side}", {}).get("r", (0, 0, 0))[0] + p.get(f"forearm.{side}", {}).get("r", (0, 0, 0))[0]) for p in keys.values()), default=0)


for name in [n for n in CLIPS if "@" in n]:
    frames, loop, keys = CLIPS[name]
    CLIPS[name] = (frames, loop, held(keys, name.split("@")[1]))
for name in [n for n in list(CLIPS) if "@" not in n]:
    frames, loop, keys = CLIPS[name]
    for prop in HOLD:
        # every clip: the holding arm pose changes how the arm hangs, and the hand must keep its grip
        if f"{name}@{prop}" not in CLIPS:
            CLIPS[f"{name}@{prop}"] = (frames, loop, held(keys, prop))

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

SLOTS = {"body": ["male", "female"], "hat": ["pointed", "floppy", "mushroom"], "robe": ["long", "cloak", "belted"], "prop": ["staff", "lantern", "flame", "book"]}
shared = sum(TRIS[n] for n in ("base", "head", "hands", "boots"))
worst = shared + sum(max(TRIS[f"{s}-{v}"] for v in vs) for s, vs in SLOTS.items())
result = {"tris": TRIS, "worst_combo": worst, "bones": len(BONES), "clips": len(CLIPS)}
