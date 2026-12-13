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
from mathutils import Euler, Matrix, Quaternion, Vector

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

# stage 3b (Owyn 2026-12-12): secondary bones for follow-through (Grendel's mane; the Boggart's ears, sack and cap),
# and the Minotaur's labrys as its own bone with no parent, held by a Child Of constraint ("grip", to hand.R) whose
# influence is keyed: it can follow a hand, or be let go (it drops and falls in his death)
RIGS["grendel"].update({"mane.1": ((0, 0.2, 0.64), (0, 0.27, 0.47), "chest"), "mane.2": ((0, 0.27, 0.47), (0, 0.3, 0.32), "mane.1")})
RIGS["boggart"].update({"ear.L": ((0.09, 0, 0.37), (0.18, 0.0, 0.38), "head"), "ear.R": ((-0.09, 0, 0.37), (-0.18, 0.0, 0.38), "head"),
                        "sack": ((0.05, 0.08, 0.31), (0.05, 0.12, 0.18), "chest"), "cap": ((0.01, 0.01, 0.42), (0.08, 0.08, 0.5), "head")})
RIGS["minotaur"]["axe"] = ((-0.3, -0.065, 0.19), (-0.3, -0.065, 0.45), None)
RIGID_BONE = {"cap": "cap", "sack": "sack", "axe": "axe", "axe-end": "axe", "axe-blade": "axe"}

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


def smooth_walk(kind):
    """An 18-frame in-place cycle with the same contacts as before (left foot forward at 0, right at 9), built from
    phase-shifted waves so everything overlaps: hip bob (low at the contacts), sway over the stance foot, hip turn
    with the chest counter-turning, arms swinging opposite the legs and lagging, elbows flexing as the arm comes
    forward, the head steadying a beat late, and secondary parts (mane, ears, sack, cap) trailing further behind."""
    P = {"grendel": dict(S=22, A=16, E=14, F=26, B=0.014, W=0.016, H=6, lean=10, M=10),
         "boggart": dict(S=32, A=28, E=10, F=36, B=0.02, W=0.012, H=8, lean=4, M=16),
         "minotaur": dict(S=26, A=18, E=10, F=20, B=0.012, W=0.012, H=5, lean=4, M=0)}[kind]
    keys = {}
    for f in (0, 2, 4, 6, 8, 9, 10, 12, 14, 16, 18):
        t = f / 18 * 2 * math.pi
        lag = 0.5
        pose = {
            "thigh.L": R(("X", -P["S"] * math.cos(t))), "thigh.R": R(("X", P["S"] * math.cos(t))),
            "shin.L": R(("X", P["S"] * 0.9 * max(0.0, -math.sin(t)))), "shin.R": R(("X", P["S"] * 0.9 * max(0.0, math.sin(t)))),
            "foot.L": R(("X", -6 * math.sin(t))), "foot.R": R(("X", 6 * math.sin(t))),
            "hips": R(("Z", P["H"] * math.cos(t)), ("Y", -2 * math.sin(t))),
            "spine": R(("X", P["lean"] * 0.6), ("Z", -P["H"] * 1.4 * math.cos(t - 0.3))),
            "chest": R(("X", P["lean"] * 0.4 + 2 * math.sin(2 * t - 0.6))),
            "head": R(("X", -2 * math.sin(2 * t - 1.0)), ("Z", P["H"] * 0.8 * math.cos(t - 0.9))),
            "upperarm.L": R(("X", P["A"] * math.cos(t - lag))), "upperarm.R": R(("X", -P["A"] * math.cos(t - lag))),
            "forearm.L": R(("X", -(P["E"] + P["F"] * max(0.0, -math.cos(t - lag - 0.5))))),
            "forearm.R": R(("X", -(P["E"] + P["F"] * max(0.0, math.cos(t - lag - 0.5))))),
            "loc:hips": (P["W"] * math.sin(t), 0, P["B"] * 0.5 * (1 - math.cos(2 * t))),
        }
        if kind == "grendel":
            pose["mane.1"] = R(("X", P["M"] * math.sin(2 * t - 1.2)), ("Z", 4 * math.sin(t - 1.2)))
            pose["mane.2"] = R(("X", P["M"] * 1.4 * math.sin(2 * t - 1.9)))
        if kind == "boggart":
            pose["ear.L"] = R(("Y", P["M"] * math.sin(2 * t - 1.3)))
            pose["ear.R"] = R(("Y", -P["M"] * math.sin(2 * t - 1.3)))
            pose["sack"] = R(("X", 10 * math.sin(2 * t - 1.5)), ("Y", 6 * math.sin(t - 1.5)))
            # the nightcap trails without folding into his head (Owyn 2026-12-13): a small sway and a backward-only flop
            pose["cap"] = R(("Y", 6 * math.sin(t - 1.1)), ("X", -3 - 3 * max(0.0, math.sin(2 * t - 1.4))))
        keys[f] = pose
    return keys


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
    if kind in ("grendel", "boggart"):
        clips["walk"] = (18, True, smooth_walk(kind))
    if kind == "grendel":
        # elbows that bend: a soft bend at rest, the forearms leading and trailing in every move (Owyn 2026-12-12)
        mane = lambda a: {"mane.1": R(("X", a)), "mane.2": R(("X", a * 1.5))}  # noqa: E731
        clips["idle"] = (60, True, {0: merge(both("forearm", "X", -12), mane(0)),
                                    30: merge(both("forearm", "X", -18), mane(4), {"spine": R(("X", 3)), "chest": R(("X", 2)), "head": R(("X", -3), ("Z", 4)), "upperarm.L": R(("Y", 3)), "upperarm.R": R(("Y", -3)), "loc:hips": (0, 0, -0.004)}),
                                    60: merge(both("forearm", "X", -12), mane(0))})
        clips["attack"] = (27, False, {0: both("forearm", "X", -12),
                                       9: merge(both("upperarm", "X", -150), both("forearm", "X", -75), mane(-12), {"spine": R(("X", -18)), "head": R(("X", -10))}),
                                       14: merge(both("upperarm", "X", -40), both("forearm", "X", -8), mane(14), {"spine": R(("X", 22))}),
                                       18: merge(both("upperarm", "X", -22), both("forearm", "X", -38), mane(6), {"spine": R(("X", 25))}),
                                       27: both("forearm", "X", -12)})
        clips["hit"] = (18, False, {0: both("forearm", "X", -12),
                                    3: merge(both("forearm", "X", -45), mane(-10), {"spine": R(("X", -16)), "chest": R(("X", -8)), "head": R(("X", -14)), "upperarm.L": R(("Y", 25)), "upperarm.R": R(("Y", -25)), "loc:hips": (0, 0.04, 0)}),
                                    8: merge(both("forearm", "X", -20), mane(8), {"spine": R(("X", 5))}), 18: both("forearm", "X", -12)})
        # death: he staggers, falls back and comes to rest with his arms folded over his chest, laid to rest
        # (lying on his back, "forward" is up: the forearms flex forward, then turn about Z to lie across the chest)
        fold = {"upperarm.L": R(("Y", 10), ("X", -22)), "upperarm.R": R(("Y", -10), ("X", -22)),
                "forearm.L": R(("X", -88), ("Z", -72)), "forearm.R": R(("X", -84), ("Z", 68)), "head": R(("X", -6))}
        clips["death"] = (66, False, {0: both("forearm", "X", -12),
                                      10: merge(both("forearm", "X", -40), {"spine": R(("X", -12)), "head": R(("X", -20)), "upperarm.L": R(("Y", 30)), "upperarm.R": R(("Y", -30))}),
                                      30: merge(both("forearm", "X", -60), {"root": R(("X", -45)), "spine": R(("X", -10)), "thigh.L": R(("X", -20)), "thigh.R": R(("X", -30)), "upperarm.L": R(("Y", 25), ("X", -10)), "upperarm.R": R(("Y", -25), ("X", -10))}),
                                      46: merge(fold, {"root": R(("X", -86)), "thigh.L": R(("X", -30)), "thigh.R": R(("X", -35))}),
                                      66: merge(fold, {"root": R(("X", -88)), "thigh.L": R(("X", -30)), "thigh.R": R(("X", -35))})})
    if kind == "minotaur":
        # the labrys has intent (Owyn 2026-12-12): rests on his shoulder and gets its edge checked; carried over the
        # shoulder with a bounce; a two-handed overhead chop; jolts when he's hit; let go and falls in his death;
        # spun in a flourish as he's summoned. "axe" rotations are in the gripping hand's space.
        # the labrys held in front of him, the haft diagonal across his body, head up and to his left, clear of his
        # arm and shoulder (Owyn 2026-12-13); the left hand steadies the haft low
        hold = {"upperarm.R": R(("X", -30), ("Y", -18)), "forearm.R": R(("X", -55), ("Z", 20)), "axe": R(("Y", -45), ("X", 15)),
                "upperarm.L": R(("X", -25), ("Y", 22)), "forearm.L": R(("X", -45), ("Z", -25))}
        look = {"upperarm.R": R(("X", -45), ("Y", -18)), "forearm.R": R(("X", -80), ("Z", 20)), "axe": R(("Y", -20), ("X", 10)),
                "upperarm.L": R(("X", -40), ("Y", 25)), "forearm.L": R(("X", -70), ("Z", -20)), "head": R(("X", 14), ("Z", 12))}
        clips["idle"] = (60, True, {0: merge(hold, {"loc:hips": (0.008, 0, 0)}),
                                    16: merge(hold, {"loc:hips": (-0.008, 0, -0.004), "spine": R(("Z", 3))}),
                                    30: merge(look, {"loc:hips": (-0.008, 0, -0.004)}),
                                    40: merge(look, {"axe": R(("Y", -28), ("X", 10)), "loc:hips": (-0.004, 0, -0.002)}),
                                    50: merge(hold, {"loc:hips": (0.004, 0, 0), "spine": R(("Z", -2))}),
                                    60: merge(hold, {"loc:hips": (0.008, 0, 0)})})
        w = smooth_walk("minotaur")
        for f, pose in w.items():
            t = f / 18 * 2 * math.pi
            for k in ("upperarm.R", "forearm.R", "upperarm.L", "forearm.L"):
                pose[k] = hold[k] + [("X", 4 * math.sin(t - 1.0))]
            pose["axe"] = hold["axe"] + [("X", 5 * math.sin(2 * t - 1.2))]  # it bobs a beat behind his steps
        clips["walk"] = (18, True, w)
        clips["attack"] = (27, False, {0: {}, 8: merge(both("upperarm", "X", -165), both("forearm", "X", -45), {"spine": R(("X", -15)), "head": R(("X", -8)), "axe": R(("X", -10))}),
                                       11: merge(both("upperarm", "X", -170), both("forearm", "X", -55), {"spine": R(("X", -18)), "loc:hips": (0, 0, 0.01)}),
                                       14: merge(both("upperarm", "X", -40), both("forearm", "X", -5), {"spine": R(("X", 28)), "loc:hips": (0, 0, -0.03), "axe": R(("X", 15))}),
                                       18: merge(both("upperarm", "X", -35), both("forearm", "X", -8), {"spine": R(("X", 30)), "loc:hips": (0, 0, -0.035)}), 27: {}})
        clips["hit"] = (18, False, {0: {}, 3: {"spine": R(("X", -16)), "head": R(("X", -14)), "upperarm.R": R(("Y", -30)), "forearm.R": R(("X", -30)), "axe": R(("X", 28), ("Z", 15)), "loc:hips": (0, 0.04, 0)},
                                    7: {"spine": R(("X", -6)), "upperarm.R": R(("Y", -12)), "axe": R(("X", -14))}, 11: {"axe": R(("X", 6))}, 18: {}})
        clips["summon-in"] = (27, False, {0: {"scale:root": 0.05, "root": R(("Z", -180))}, 10: {"scale:root": 0.9, "upperarm.R": R(("X", -150)), "axe": R(("Z", 180))},
                                          14: {"scale:root": 1.12, "root": R(("Z", -20)), "upperarm.R": R(("X", -160)), "axe": R(("Z", 359))},
                                          20: {"scale:root": 0.96, "upperarm.R": R(("X", -60)), "forearm.R": R(("X", -60))}, 27: {}})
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
        # attack (Owyn 2026-12-13: no stretching clap): only motion his rig and mesh take well. A coiled wind-up
        # (twist and lean back, rising, the smoke tail recoiling), then a fast lunge forward with the folded arms
        # pushed out together, the tail surging, an overshoot and a float back. The impact is frame 10.
        "attack": (27, False, {0: {},
                               6: merge({"loc:hips": (0, 0.03, 0.05)}, {"tail.1": R(("X", -14), ("Z", -10)), "tail.2": R(("X", -10)), "hips": R(("Z", 20), ("X", -10)), "chest": R(("Z", 15), ("X", -8)),
                                                                         "head": R(("Z", -10), ("X", -6)), "upperarm.L": R(("X", 15)), "upperarm.R": R(("X", 15))}),
                               8: merge({"loc:hips": (0, 0.035, 0.055)}, {"tail.1": R(("X", -16), ("Z", -12)), "tail.2": R(("X", -12)), "hips": R(("Z", 24), ("X", -12)), "chest": R(("Z", 18), ("X", -10)),
                                                                          "head": R(("Z", -12), ("X", -8)), "upperarm.L": R(("X", 18)), "upperarm.R": R(("X", 18))}),
                               10: merge({"loc:hips": (0, -0.07, 0.0)}, {"tail.1": R(("X", 9)), "tail.2": R(("X", 5)), "hips": R(("Z", -6), ("X", -4)), "chest": R(("Z", -4), ("X", 6)),
                                                                           "head": R(("X", 6)), "upperarm.L": R(("X", -38)), "upperarm.R": R(("X", -38)), "scale:chest": 1.04}),
                               13: merge({"loc:hips": (0, -0.08, -0.01)}, {"tail.1": R(("X", 11)), "tail.2": R(("X", 6)), "hips": R(("Z", -10), ("X", -4)), "chest": R(("Z", -6), ("X", 8)),
                                                                            "upperarm.L": R(("X", -42)), "upperarm.R": R(("X", -42))}),
                               19: merge({"loc:hips": (0, -0.03, 0.02)}, {"tail.1": R(("X", 4)), "hips": R(("Z", 2)), "upperarm.L": R(("X", -8)), "upperarm.R": R(("X", -8))}),
                               27: {}}),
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
    # the labrys's bone moves only the labrys: kept out of the body's automatic weights
    free = [b for b in rig.data.bones if b.name == "axe"]
    for b in free:
        b.use_deform = False
    bpy.ops.object.parent_set(type="ARMATURE_AUTO")
    for b in free:
        b.use_deform = True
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
        bone = "lamp" if name == "lamp" else RIGID_BONE.get(name) if (RIGID_BONE.get(name) or "") in rig.data.bones else nearest(c)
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


def grip_axe(rig):
    """The labrys bone follows hand.R through a Child Of constraint set at rest (Owyn 2026-12-12)."""
    pb = rig.pose.bones["axe"]
    for c in list(pb.constraints):
        pb.constraints.remove(c)
    for b in rig.pose.bones:
        b.rotation_mode = "QUATERNION"
        b.rotation_quaternion, b.location, b.scale = (1, 0, 0, 0), (0, 0, 0), (1, 1, 1)
    bpy.context.view_layer.update()
    c = pb.constraints.new("CHILD_OF")
    c.name, c.target, c.subtarget = "grip", rig, "hand.R"
    c.inverse_matrix = rig.pose.bones["hand.R"].matrix.inverted()  # same armature: pose space


def axe_drop(rig, act, grip):
    """Death: at frame 14 he lets go; the labrys keeps where it was, then drops, hits the floor beside him, bounces
    and settles (keys on the free bone in armature space)."""
    sc = bpy.context.scene
    pb = rig.pose.bones["axe"]
    sc.frame_set(14)
    bpy.context.view_layer.update()
    held = pb.matrix.copy()
    for f in range(15, 67):  # the clip's own keys held the grip on (stage 3b bug: it snapped back into his hand)
        try:
            grip.keyframe_delete("influence", frame=f)
        except RuntimeError:
            pass
    grip.influence = 1.0
    grip.keyframe_insert("influence", frame=14)
    grip.influence = 0.0
    for f in (15, 66):
        grip.keyframe_insert("influence", frame=f)
    for f in range(15, 67):  # the body's own death keys left the axe at rest in his hand: clear them after the release
        for path in ("location", "rotation_quaternion", "scale"):
            try:
                pb.keyframe_delete(path, frame=f)
            except RuntimeError:
                pass
    rest = rig.data.bones["axe"].matrix_local
    # lying flat on its side: the haft (bone Y) and blades (bone X) level, the blades' flat (bone Z) up; the haft's
    # radius (0.014) above the floor, z = 0 in the creature's space. It lands blade-first, bounces, rolls a little
    # about the haft and settles beside him, inside his square (x, y within +-0.45)
    flat = lambda yaw, roll=0.0, tilt=0.0: (Euler((0, 0, math.radians(yaw))).to_matrix() @ Euler((math.radians(tilt), math.radians(roll), 0)).to_matrix()).to_4x4()  # noqa: E731
    T = lambda x, y, z: Matrix.Translation((x, y, z))  # noqa: E731
    R0 = 0.014
    path = [(15, held),
            (20, T(-0.36, -0.1, 0.16) @ flat(20, 30, 40)),
            (23, T(-0.39, -0.13, R0 + 0.01) @ flat(30, 12, 8)),   # first hit, the blade end
            (26, T(-0.41, -0.15, 0.07) @ flat(36, -10, -6)),      # bounce
            (29, T(-0.42, -0.16, R0) @ flat(38, -4, 0)),          # second touch
            (32, T(-0.425, -0.165, R0 + 0.012) @ flat(39, 6, 0)), # small hop, rolling on the haft
            (36, T(-0.43, -0.17, R0) @ flat(40, 0, 0)),           # rest, flat
            (66, T(-0.43, -0.17, R0) @ flat(40, 0, 0))]
    for f, m in path:
        basis = rest.inverted() @ m
        loc, rot, _ = basis.decompose()
        pb.location, pb.rotation_quaternion = loc, rot
        pb.keyframe_insert("location", frame=f)
        pb.keyframe_insert("rotation_quaternion", frame=f)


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
        if "axe" in rig.pose.bones:
            grip = rig.pose.bones["axe"].constraints["grip"]
            for f in sorted(keys):
                grip.influence = 1.0
                grip.keyframe_insert("influence", frame=f)
            if cn == "death":
                axe_drop(rig, act, grip)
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
    if "axe" in rig.data.bones:
        grip_axe(rig)
    r["clips"] = make_clips(kind, rig)
    r["export"] = export(kind, col, rig)
    r["bones"] = len(rig.data.bones)
    result[kind] = r
bpy.ops.wm.save_as_mainfile(filepath=f"{SHARE}/source/mythology-rigged.blend")
