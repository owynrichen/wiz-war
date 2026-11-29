# Spell effect art (specs/003-special-effects; wiz-war-txh.9): painted flipbooks and small meshes for the
# casting, shield, shatter and area effects. Run inside Blender from a timer job (it renders). Deterministic.
# Needs the helpers of fx_fire.py, fx_water.py and fx_lightning.py: run them first in the same globals with
# ONLY=("-",), ONLY_W=("-",) and ONLY_L=("-",), which loads their functions without making anything.
# ONLY_S picks steps (default: all).
#
# Outputs (shared folder, export/fx/), all white or nearly so, so the client tints them:
#   fx-runes.png     4 x 4 cells, 256 px: sixteen rune circles (additive light on black), one per use:
#                    0 cast, 1 Elemental, 2 Mentalism, 3 Mutation, 4 Conjuring, 5 Thaumaturgy, 6 Alchemy,
#                    7 Cantrip, 8 ward, 9 seal (doors), 10 dispel, 11 trap, 12 meditate, 13 mark, 14 gravity,
#                    15 decay (disease, slow death). The client turns and scales them.
#   fx-hex.png       4 x 4 frames: a hexagonal lattice with a shimmer sweeping across it; each frame tiles in
#                    both directions and the sweep loops (frame 16 runs into frame 1). Additive.
#   fx-shatter.png   4 x 4 frames: a crack star bursting out and glass fragments flying off, fading. Additive.
#   fx-shard.raw.glb one glassy shard (~0.1 long), origin at its centre, for instanced bursts.
#   fx-vortex.png    4 x 4 frames: a spiral of psychic force seen from above, with lightning flecks crackling
#                    along its arms; the arms turn a third of a turn over the loop (three arms: it loops). Additive.
#   fx-fog.png       4 x 4 frames: a low bank of mist churning (loops). Straight alpha, lit, nearly white.
#   fx-wave.png      4 x 4 frames: a wave of water heaving up, curling over and crashing into foam (side on).
#                    Straight alpha, lit, nearly white (tinted blue).
#   fx-rocks.raw.glb four broken stone chunks (meshes rock-0..3, ~0.08 across, origins at their centres).
#   fx-coin.raw.glb / fx-feather.raw.glb / fx-link.raw.glb / fx-ghost.raw.glb  small meshes for Fool's Gold,
#                    Featherweight, Pain Link's chain and Astral Projection's spirit.
#   fx-vines.raw.glb two sprigs (meshes vine and thorn) for Rosebush and Thornbush.
#   fx-gravity.png   4 x 4 frames: a dark crushing well with rings of force sliding inward (loops). Straight alpha.
#   fx-glue.png      4 x 4 frames: a sticky splat landing, spreading and dripping. Straight alpha, nearly white.
#   fx-wind.png      4 x 4 frames: speed lines and curling gusts sweeping across (loops). Additive.
#   fx-door.png      4 x 4 frames: an arched doorway gathering out of sparks, filling with light, flaring. Additive.
#   fx-pain-orb / fx-mallet / fx-fly .raw.glb  Globe of Pain's thorned orb, Ka-Bong!'s mallet, Disease's flies.
#   fx-slash.png     4 x 4 frames: a sword's crescent slash sweeping across (Wizardblade). Additive.
#   fx-foam.png      one tileable 512 px image of foam and ripple lines on water (scrolled over Flood).
import math
import random

# Conversion (on the Mac, in the share's export/fx): additive sheets `cwebp -q 85 -noalpha` (fx-runes -q 70),
# straight-alpha ones `cwebp -q 80 -alpha_q 85`; fx-gravity is halved first (`magick -resize 50%`, 128 px
# cells: it is soft and large on the floor). Meshes: gltf-transform optimize as in the wizwar-export skill.
# The timer job that runs this is fx_job.py.
import bmesh
import bpy
from mathutils import Vector

g = globals()
TAU = 2 * math.pi


def P(x, z):
    """A point in the camera's picture plane (the camera looks along +Y at the XZ plane)."""
    return Vector((x, 0, z))


def polar(r, a):
    return P(r * math.cos(a), r * math.sin(a))


def stroke(name, pts, core, halo, width=1.0, closed=False):
    """A glowing line: a thin white-hot core inside a softer halo."""
    if closed:
        pts = list(pts) + [pts[0]]
    g["tube"](name, pts, 0.011 * width, core)
    g["tube"](name + "-halo", pts, 0.032 * width, halo)


def circle(r, n=96, wob=None):
    return [polar(r * (1 + (wob(i / n) if wob else 0)), TAU * i / n) for i in range(n)]


def arc_pts(r, a0, a1, n=24):
    return [polar(r, a0 + (a1 - a0) * i / (n - 1)) for i in range(n)]


def star(r, k, step):
    return [polar(r, TAU * ((i * step) % k) / k - math.pi / 2) for i in range(k + 1)]


def glyph_band(rnd, r, n, kinds, core, halo, tag):
    """A band of small glyphs set around a ring: each a few strokes, turned to face outward."""
    for i in range(n):
        a = TAU * i / n
        k = rnd.choice(kinds)
        t = Vector((-math.sin(a), 0, math.cos(a)))  # along the ring
        o = Vector((math.cos(a), 0, math.sin(a)))  # outward
        c = polar(r, a)
        s = 0.045
        shapes = {
            "v": [[c - t * s + o * s, c - o * s, c + t * s + o * s]],
            "bar": [[c - o * s, c + o * s], [c - t * s * 0.7, c + t * s * 0.7]],
            "hook": [[c - o * s, c + o * s, c + o * s + t * s * 0.8]],
            "dot": [[c + o * s * 0.2 + t * 0.012 * math.cos(b) + o * 0.012 * math.sin(b) for b in (TAU * j / 6 for j in range(7))]],
            "tri": [[c - t * s - o * s * 0.6, c + o * s, c + t * s - o * s * 0.6, c - t * s - o * s * 0.6]],
            "flame": [[c - t * s * 0.6 - o * s, c + t * s * 0.2, c - t * s * 0.1 + o * s * 1.2, c + t * s * 0.6 - o * s * 0.2, c + t * s * 0.3 - o * s]],
            "eye": [[c - t * s + t * 2 * s * j / 8 + o * s * 0.6 * math.sin(math.pi * j / 8) for j in range(9)], [c - t * s + t * 2 * s * j / 8 - o * s * 0.6 * math.sin(math.pi * j / 8) for j in range(9)]],
            "leaf": [[c - o * s + t * s * 0.5 * math.sin(math.pi * j / 6) + o * 2 * s * j / 6 for j in range(7)], [c - o * s - t * s * 0.5 * math.sin(math.pi * j / 6) + o * 2 * s * j / 6 for j in range(7)]],
            "cross": [[c - o * s, c + o * s], [c - t * s, c + t * s]],
            "wave": [[c - t * s + t * 2 * s * j / 8 + o * s * 0.5 * math.sin(TAU * j / 8) for j in range(9)]],
            "spark": [[c - o * s, c + o * s], [c - t * s * 0.6 - o * s * 0.6, c + t * s * 0.6 + o * s * 0.6], [c + t * s * 0.6 - o * s * 0.6, c - t * s * 0.6 + o * s * 0.6]],
        }
        for j, pts in enumerate(shapes[k]):
            stroke(f"{tag}-g{i}-{j}", pts, core, halo, 0.8)


def rune_circle(idx, core, halo):
    rnd = random.Random(100 + idx)
    tag = f"r{idx}"
    S = lambda name, pts, w=1.0, closed=False: stroke(f"{tag}-{name}", pts, core, halo, w, closed)  # noqa: E731
    # every circle: a heavy outer ring and a thin one inside it, with a band of glyphs between
    S("outer", circle(1.0), 1.5, True)
    if idx != 10:
        S("inner", circle(0.8), 0.9, True)
    kinds = {
        0: ["v", "bar", "hook", "dot"],
        1: ["flame", "tri", "flame", "v"],
        2: ["eye", "dot", "wave"],
        3: ["leaf", "wave", "leaf", "dot"],
        4: ["spark", "dot", "cross"],
        5: ["bar", "dot", "spark"],
        6: ["tri", "cross", "dot", "hook"],
        7: ["dot", "spark"],
        8: ["bar", "v", "bar"],
        9: ["cross", "bar", "hook"],
        10: ["v", "hook"],
        11: ["v", "tri"],
        12: ["dot", "leaf"],
        13: ["bar"],
        14: ["v", "dot"],
        15: ["hook", "dot", "v"],
    }[idx]
    glyph_band(rnd, 0.9, 16 if idx not in (7, 13) else 12, kinds, core, halo, tag)
    # the centre: the school's or the use's own figure
    if idx == 0:
        S("star", star(0.78, 7, 3))
    elif idx == 1:  # Elemental: fire and water triangles, flame tongues inside
        S("up", star(0.62, 3, 1))
        S("down", [polar(0.62, TAU * i / 3 + math.pi / 2) for i in range(4)])
        for k in range(6):
            a = TAU * k / 6
            S(f"tongue{k}", [polar(0.18, a - 0.25), polar(0.34, a + 0.05), polar(0.3, a - 0.05), polar(0.45, a + 0.12)], 0.8)
    elif idx == 2:  # Mentalism: an eye in a spiral
        S("lid-a", [P(-0.6 + 1.2 * i / 24, 0.3 * math.sin(math.pi * i / 24)) for i in range(25)])
        S("lid-b", [P(-0.6 + 1.2 * i / 24, -0.3 * math.sin(math.pi * i / 24)) for i in range(25)])
        S("iris", circle(0.18), 1.0, True)
        S("pupil", circle(0.06, 16), 1.4, True)
        S("spiral", [polar(0.32 + 0.4 * i / 80, -TAU * 1.5 * i / 80) for i in range(81)], 0.7)
    elif idx == 3:  # Mutation: a vine that winds round, sprouting leaves
        S("vine", circle(0.58, 120, lambda u: 0.12 * math.sin(TAU * 6 * u)), 1.0, True)
        for k in range(6):
            a = TAU * (k + 0.25) / 6
            c = polar(0.58, a)
            o = Vector((math.cos(a), 0, math.sin(a)))
            t = Vector((-math.sin(a), 0, math.cos(a)))
            S(f"leaf{k}", [c - o * 0.22 + t * 0.07 * math.sin(math.pi * j / 6) + o * 0.3 * j / 6 for j in range(7)] + [c - o * 0.22 - t * 0.07 * math.sin(math.pi * (6 - j) / 6) + o * 0.3 * (6 - j) / 6 for j in range(7)], 0.8)
        S("seed", circle(0.12, 24), 1.0, True)
    elif idx == 4:  # Conjuring: a five-point star with a small circle on each point
        S("star", star(0.76, 5, 2))
        for k in range(5):
            c = polar(0.76, TAU * k / 5 - math.pi / 2)
            S(f"node{k}", [c + polar(0.07, TAU * j / 16) for j in range(16)], 0.8, True)
        S("core", circle(0.22, 32), 1.0, True)
    elif idx == 5:  # Thaumaturgy: a sun of twelve rays
        S("sun", circle(0.3, 48), 1.3, True)
        for k in range(12):
            a = TAU * k / 12
            S(f"ray{k}", [polar(0.38, a), polar(0.72 if k % 2 == 0 else 0.58, a)], 1.0)
    elif idx == 6:  # Alchemy: square in circle, triangle, cross
        S("square", [polar(0.74, TAU * i / 4 + math.pi / 4) for i in range(5)])
        S("tri", star(0.52, 3, 1))
        S("ring", circle(0.26, 40), 0.9, True)
        S("cross-v", [P(0, -0.5), P(0, 0.5)], 0.8)
        S("cross-h", [P(-0.5, 0), P(0.5, 0)], 0.8)
    elif idx == 7:  # Cantrip: four sparkles in a dotted ring
        for k in range(24):
            a = TAU * k / 24
            S(f"dot{k}", [polar(0.55, a - 0.04), polar(0.55, a + 0.04)], 1.2)
        for k in range(4):
            c = polar(0.3, TAU * k / 4 + math.pi / 4)
            S(f"sp{k}a", [c + P(0, -0.1), c + P(0, 0.1)])
            S(f"sp{k}b", [c + P(-0.1, 0), c + P(0.1, 0)])
    elif idx == 8:  # ward: two hexagons and a ring of ticks
        S("hex-a", [polar(0.72, TAU * i / 6) for i in range(7)], 1.2)
        S("hex-b", [polar(0.72, TAU * i / 6 + math.pi / 6) for i in range(7)], 0.8)
        S("ring", circle(0.36, 48), 1.0, True)
    elif idx == 9:  # seal: a lock with a keyhole, barred across
        S("box", [P(-0.4, -0.45), P(0.4, -0.45), P(0.4, 0.2), P(-0.4, 0.2), P(-0.4, -0.45)], 1.2)
        S("shackle", [P(-0.26 + 0.52 * i / 20, 0.2 + 0.36 * math.sin(math.pi * i / 20)) for i in range(21)], 1.2)
        S("hole", circle(0.08, 20), 1.0, True)
        S("slot", [P(0, -0.1), P(0, -0.3)], 1.2)
        S("bar-a", [polar(0.78, math.pi * 0.75), polar(0.78, -math.pi * 0.25)], 0.7)
    elif idx == 10:  # dispel: a ring broken open, arrows flying out
        for k in range(6):
            a = TAU * k / 6
            S(f"seg{k}", arc_pts(0.72, a + 0.12, a + TAU / 6 - 0.12), 1.0)
            S(f"arrow{k}", [polar(0.3, a + 0.52), polar(0.6, a + 0.52)], 0.9)
            S(f"head{k}", [polar(0.52, a + 0.42), polar(0.6, a + 0.52), polar(0.52, a + 0.62)], 0.9)
    elif idx == 11:  # trap: a ring of teeth closing in
        S("teeth", [polar(0.72 if i % 2 == 0 else 0.5, TAU * i / 28) for i in range(29)], 1.1)
        S("core", circle(0.2, 32), 1.0, True)
    elif idx == 12:  # meditate: a lotus of eight petals
        for k in range(8):
            a = TAU * k / 8
            o = Vector((math.cos(a), 0, math.sin(a)))
            t = Vector((-math.sin(a), 0, math.cos(a)))
            S(f"petal{k}", [o * (0.15 + 0.55 * j / 12) + t * 0.13 * math.sin(math.pi * j / 12) for j in range(13)] + [o * (0.15 + 0.55 * (12 - j) / 12) - t * 0.13 * math.sin(math.pi * (12 - j) / 12) for j in range(13)], 0.9)
        S("seed", circle(0.12, 24), 1.0, True)
    elif idx == 13:  # mark: a crosshair
        for k in range(4):
            a = TAU * k / 4
            S(f"tick{k}", [polar(0.25, a), polar(0.7, a)], 1.2)
        S("ring", circle(0.42, 48), 1.0, True)
        S("dot", circle(0.05, 12), 1.4, True)
    elif idx == 14:  # gravity: rings pulled inward by arrows
        S("ring-a", circle(0.55, 64), 0.9, True)
        S("ring-b", circle(0.3, 48), 0.9, True)
        for k in range(8):
            a = TAU * k / 8
            S(f"in{k}", [polar(0.72, a), polar(0.38, a)], 0.8)
            S(f"tip{k}", [polar(0.44, a - 0.12), polar(0.38, a), polar(0.44, a + 0.12)], 0.8)
    elif idx == 15:  # decay: thorns pointing inward, a cracked core
        for k in range(10):
            a = TAU * k / 10
            S(f"thorn{k}", [polar(0.75, a - 0.1), polar(0.42, a), polar(0.75, a + 0.1)], 0.9)
        S("core", circle(0.22, 32), 1.0, True)
        S("crack", [P(-0.12, 0.15), P(0.02, 0.02), P(-0.04, -0.05), P(0.1, -0.16)], 0.8)


def glow_sheet(paths, name, radius=1, bloom=0.9):
    """Like fx_fire's sheet() for additive line art: a light Kuwahara pass (heavier ones emboss thin lines),
    then a soft bloom around every line, premultiplied on black."""
    np_ = g["np"]
    cell = g["CELL"]
    out = np_.zeros((4 * cell, 4 * cell, 4), dtype=np_.float32)
    for i, p in enumerate(paths):
        a = g["kuwahara"](g["load_rgba"](p), radius) if radius else g["load_rgba"](p)
        rgb = a[..., :3] * a[..., 3:4]
        soft = g["box"](g["box"](g["box"](rgb, 4), 4), 3)
        rgb = np_.clip(rgb + bloom * soft, 0, 1)
        r, c = divmod(i, 4)
        out[r * cell : (r + 1) * cell, c * cell : (c + 1) * cell, :3] = rgb
        out[r * cell : (r + 1) * cell, c * cell : (c + 1) * cell, 3] = 1.0
    return g["save_png"](out, name)


def runes():
    paths = []
    for idx in range(16):
        g["clear_scene"]()
        for c in list(bpy.data.curves):
            if c.users == 0:
                bpy.data.curves.remove(c)
        sc = g["setup_render"]()
        sc.camera.data.ortho_scale = 2.2
        core, _ = g["glow_material"]("rune-core", "#ffffff", 6.0, 1.0)
        halo, _ = g["glow_material"]("rune-halo", "#e9e4ff", 1.2, 0.3)
        rune_circle(idx, core, halo)
        sc.render.filepath = f"{g['TMP']}/rune-{idx:02d}.png"
        bpy.ops.render.render(write_still=True)
        paths.append(sc.render.filepath)
    return glow_sheet(paths, "fx-runes", radius=1, bloom=0.8)


def wave_material(name, period, strength):
    """Emission whose strength is a bright band sweeping diagonally across the picture (periodic over
    `period`, so a tile stays seamless), over a dim base; a 'phase' value node moves the band."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Object"], sep.inputs[0])
    add = nt.nodes.new("ShaderNodeMath")
    add.operation = "ADD"
    nt.links.new(sep.outputs["X"], add.inputs[0])
    nt.links.new(sep.outputs["Z"], add.inputs[1])
    mul = nt.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    mul.inputs[1].default_value = TAU / period
    nt.links.new(add.outputs[0], mul.inputs[0])
    phase = nt.nodes.new("ShaderNodeValue")
    phase.name = "phase"
    sub = nt.nodes.new("ShaderNodeMath")
    sub.operation = "SUBTRACT"
    nt.links.new(mul.outputs[0], sub.inputs[0])
    nt.links.new(phase.outputs[0], sub.inputs[1])
    sin = nt.nodes.new("ShaderNodeMath")
    sin.operation = "SINE"
    nt.links.new(sub.outputs[0], sin.inputs[0])
    # 0.5 + 0.5 sin, sharpened into a band
    half = nt.nodes.new("ShaderNodeMapRange")
    half.inputs["From Min"].default_value = -1
    half.inputs["From Max"].default_value = 1
    nt.links.new(sin.outputs[0], half.inputs["Value"])
    pw = nt.nodes.new("ShaderNodeMath")
    pw.operation = "POWER"
    pw.inputs[1].default_value = 5.0
    nt.links.new(half.outputs["Result"], pw.inputs[0])
    gain = nt.nodes.new("ShaderNodeMapRange")
    gain.inputs["To Min"].default_value = 0.2
    gain.inputs["To Max"].default_value = 1.0
    nt.links.new(pw.outputs[0], gain.inputs["Value"])
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (1, 1, 1, 1)
    nt.links.new(gain.outputs["Result"], em.inputs["Strength"])
    scale = nt.nodes.new("ShaderNodeMath")
    scale.operation = "MULTIPLY"
    scale.inputs[1].default_value = strength
    nt.links.new(gain.outputs["Result"], scale.inputs[0])
    nt.links.new(scale.outputs[0], em.inputs["Strength"])
    nt.links.new(em.outputs[0], out.inputs["Surface"])
    return m, phase


def hexes():
    """A tileable hexagonal lattice with a shimmer sweeping across it."""
    g["clear_scene"]()
    sc = g["setup_render"]()
    # pointy-top hexes of side s: columns every sqrt(3) s, rows every 1.5 s; a tile 4 columns by 4 rows is
    # 4 sqrt(3) s wide and 6 s tall, squashed to a square (the shield maps it however it likes)
    W = 2.2
    s = W / (4 * math.sqrt(3))
    sq = W / (6 * s)  # vertical squash so 6 s fills W
    sc.camera.data.ortho_scale = W
    edge, phase = wave_material("hex-edge", W, 1.4)
    fill, phase2 = wave_material("hex-fill", W, 0.035)
    bm = bmesh.new()
    fbm = bmesh.new()
    lw = 0.012
    for row in range(-2, 7):
        for col in range(-2, 7):
            cx = (col + (0.5 if row % 2 else 0)) * math.sqrt(3) * s - W / 2
            cz = row * 1.5 * s * sq - W / 2
            corners = [Vector((cx + s * math.cos(TAU * k / 6 + math.pi / 6), 0, cz + s * math.sin(TAU * k / 6 + math.pi / 6) * sq)) for k in range(6)]
            # each edge a thin flat strip facing the camera
            for k in range(6):
                a, b = corners[k], corners[(k + 1) % 6]
                d = (b - a).normalized()
                n = Vector((-d.z, 0, d.x)) * lw
                bm.faces.new([bm.verts.new(a - n), bm.verts.new(b - n), bm.verts.new(b + n), bm.verts.new(a + n)])
            # the cell, faintly filled and inset
            c = Vector((cx, 0, cz))
            fbm.faces.new([fbm.verts.new(c + (p - c) * 0.86 + Vector((0, 0.01, 0))) for p in corners])
    for b_, name, mat in ((bm, "hex-edges", edge), (fbm, "hex-cells", fill)):
        me = bpy.data.meshes.new(name)
        b_.to_mesh(me)
        b_.free()
        me.materials.append(mat)
        sc.collection.objects.link(bpy.data.objects.new(name, me))
    frames = g["FRAMES"]
    paths = []
    for f in range(frames):
        phase.outputs[0].default_value = TAU * f / frames
        phase2.outputs[0].default_value = TAU * f / frames
        sc.render.filepath = f"{g['TMP']}/hex-{f + 1:02d}.png"
        bpy.ops.render.render(write_still=True)
        paths.append(sc.render.filepath)
    return glow_sheet(paths, "fx-hex", radius=0, bloom=0.5)


def shatter():
    """A crack star bursting out from the centre and glass fragments flying off, fading."""
    rnd = random.Random(7)
    frames = g["FRAMES"]
    cracks = []
    for k in range(9):
        a = TAU * k / 9 + rnd.uniform(-0.2, 0.2)
        end = polar(rnd.uniform(0.7, 1.0), a)
        cracks.append(g["jagged"](rnd, P(0, 0), end, 4, 0.18))
    frags = []
    for k in range(22):
        a = rnd.uniform(0, TAU)
        frags.append((a, rnd.uniform(0.5, 1.15), rnd.uniform(0.03, 0.08), rnd.uniform(0, TAU), rnd.uniform(-8, 8)))
    paths = []
    for f in range(1, frames + 1):
        g["clear_scene"]()
        for c in list(bpy.data.curves):
            if c.users == 0:
                bpy.data.curves.remove(c)
        sc = g["setup_render"]()
        u = (f - 1) / (frames - 1)
        fade = max(0.0, 1 - max(0.0, u - 0.35) / 0.65)
        core, _ = g["glow_material"]("sh-core", "#ffffff", 7.0 * fade, 1.0)
        halo, _ = g["glow_material"]("sh-halo", "#e6f4ff", 3.0 * fade, 0.6)
        grow = min(1.0, u / 0.25)
        for k, pts in enumerate(cracks):
            n = max(2, int(len(pts) * grow))
            if u < 0.75:
                stroke(f"crack{k}", pts[:n], core, halo, 1.0 - 0.6 * u)
        # a flash at the centre, early on
        if u < 0.3:
            stroke("flash", circle(0.12 + u * 0.8, 32), core, halo, 2.5 * (1 - u / 0.3), True)
        # fragments: little triangles thrown out and spinning
        for k, (a, sp, sz, rot, spin) in enumerate(frags):
            d = sp * (1 - (1 - u) ** 2)
            c = polar(d, a)
            r = rot + spin * u
            tri = [c + polar(sz, r), c + polar(sz * 0.7, r + 2.3), c + polar(sz * 0.9, r + 4.1)]
            stroke(f"frag{k}", tri, core, halo, 0.7, True)
        sc.render.filepath = f"{g['TMP']}/shatter-{f:02d}.png"
        bpy.ops.render.render(write_still=True)
        paths.append(sc.render.filepath)
    return glow_sheet(paths, "fx-shatter", radius=1, bloom=0.8)


def shard():
    """One glassy shard: a long, irregular, faceted splinter (~0.1 long), pale and slightly glowing."""
    g["clear_scene"]()
    bm = bmesh.new()
    tip_a = bm.verts.new((0, 0.055, 0))
    tip_b = bm.verts.new((0.004, -0.05, 0.002))
    mid = [bm.verts.new((0.018 * math.cos(a), 0.008 * math.sin(a * 2), 0.012 * math.sin(a))) for a in (0.2, 1.9, 3.3, 4.8)]
    for i in range(4):
        bm.faces.new((tip_a, mid[i], mid[(i + 1) % 4]))
        bm.faces.new((tip_b, mid[(i + 1) % 4], mid[i]))
    glass = g["material"]("fx-shard-glass", "#eaf6ff", 1.2, alpha=0.85, rough=0.05)
    return g["export"]("fx-shard", bm, [glass])


def vortex():
    """A spiral of psychic force seen from above: three arms of light winding in, lightning flecks crackling
    along them. The arms turn a third of a turn over the loop, so frame 16 runs into frame 1."""
    frames = g["FRAMES"]
    paths = []
    for f in range(frames):
        rnd = random.Random(300 + f)
        g["clear_scene"]()
        for c in list(bpy.data.curves):
            if c.users == 0:
                bpy.data.curves.remove(c)
        sc = g["setup_render"]()
        core, _ = g["glow_material"]("vx-core", "#ffffff", 5.0, 1.0)
        halo, _ = g["glow_material"]("vx-halo", "#efe2ff", 2.6, 0.5)
        wide, _ = g["glow_material"]("vx-wide", "#d9c2ff", 1.2, 0.3)
        turn = (TAU / 3) * f / frames
        for arm in range(3):
            pts = []
            for i in range(60):
                u = i / 59
                r = 0.08 + 1.0 * u
                a = turn + arm * TAU / 3 + 2.6 * math.log(1 + 3 * u)
                pts.append(polar(r, -a))
            g["tube"](f"arm{arm}", pts, 0.012, core, taper=True)
            g["tube"](f"arm{arm}-halo", pts, 0.04, halo, taper=True)
            g["tube"](f"arm{arm}-wide", pts, 0.11, wide, taper=True)
            # flecks of lightning crackling off the arm (different every frame: they flicker)
            for k in range(2):
                i = rnd.randint(10, 50)
                a0 = pts[i]
                out = a0 + polar(rnd.uniform(0.12, 0.3), rnd.uniform(0, TAU))
                fleck = g["jagged"](rnd, a0, out, 3, 0.35)
                g["tube"](f"fl{arm}-{k}", fleck, 0.007, core, taper=True)
                g["tube"](f"fl{arm}-{k}-h", fleck, 0.022, halo, taper=True)
        # the eye of the storm
        stroke("eye", circle(0.1, 24), core, halo, 1.4, True)
        sc.render.filepath = f"{g['TMP']}/vortex-{f + 1:02d}.png"
        bpy.ops.render.render(write_still=True)
        paths.append(sc.render.filepath)
    return glow_sheet(paths, "fx-vortex", radius=1, bloom=0.7)


def fog():
    """fx-fog: a low, wide bank of mist, lit from above, its surface churning; the churn runs round a circle
    over the 16 frames, so the loop is seamless. Straight alpha, nearly white (tinted grey-blue)."""
    g["clear_scene"]()
    sc = g["setup_render"]()
    g["tilt_camera"](14)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(35), math.radians(-25), math.radians(10))
    sc.collection.objects.link(sun)
    mat, dens = g["smoke_material"]("fog")
    b = mat.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*g["srgb"]("#eef1f4"), 1)
    dens.outputs[0].default_value = 0.55
    lumps = [(-0.45, 0.0, 0.36), (0.0, 0.08, 0.44), (0.42, -0.05, 0.36), (0.68, 0.05, 0.24), (-0.72, 0.1, 0.22), (0.15, -0.1, 0.3)]
    flows = []
    for k, (x, y, r) in enumerate(lumps):
        ob = g["noisy_blob"](f"fog-{k}", (x, y, -0.25), r, k + 21)
        ob.data.materials.append(mat)
        ob.scale = (1.25, 1.1, 0.8)
        flow = bpy.data.objects[f"fog-{k}-flow"]
        flow.animation_data_clear()
        flows.append((flow, k))
    paths = []
    frames = g["FRAMES"]
    for f in range(frames):
        th = TAU * f / frames
        for flow, k in flows:
            flow.location = (k * 1.7 + 0.35 * math.cos(th + k), k * 0.9 + 0.35 * math.sin(th + k), 0.25 * math.sin(th))
        sc.render.filepath = f"{g['TMP']}/fog-{f + 1:02d}.png"
        bpy.ops.render.render(write_still=True)
        paths.append(sc.render.filepath)
    return g["sheet"](paths, "fx-fog", premultiply=False, radius=4)


def wave():
    """fx-wave: a breaking wave seen side on (turned a little toward the camera): the water heaves up into a crest,
    the lip pitches forward and curls over, plunges in a burst of spray, and collapses into a spreading band of
    foam. Nearly white and lit, straight alpha: tinted blue for Flood. The crest is rebuilt every frame from a
    curling profile, so the curl reads clearly."""
    g["clear_scene"]()
    sc = g["setup_render"]()
    g["tilt_camera"](12)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4.0
    sun.rotation_euler = (math.radians(45), math.radians(-35), 0)
    sc.collection.objects.link(sun)
    fill = bpy.data.objects.new("fill", bpy.data.lights.new("fill", "SUN"))
    fill.data.energy = 1.5
    fill.rotation_euler = (math.radians(-110), 0, 0)
    sc.collection.objects.link(fill)
    frames = g["FRAMES"]
    floor = -0.55
    rnd = random.Random(51)
    mat, d = g["splash_material"]("crest")
    d.outputs[0].default_value = 1.0
    fmat, fd = g["splash_material"]("foam")
    drop_mat, drop_d = g["plain_material"]("spray", "#eef8fd", 0.35)
    tex = bpy.data.textures.new("crest-noise", "CLOUDS")
    tex.noise_scale = 0.1
    tex.noise_depth = 3
    flow = bpy.data.objects.new("crest-flow", None)
    sc.collection.objects.link(flow)

    def profile(p):
        """(x, z) points of the wave's cross-section at phase p (0..1), back foot to the tip of the lip."""
        rise = math.sin(math.pi * min(1.0, p * 1.5) / 2)
        fall = 1 - smooth01((p - 0.7) / 0.3)
        H = 0.95 * rise * (0.25 + 0.75 * fall)
        curl = smooth01((p - 0.25) / 0.45)
        r = 0.26 * H + 0.02
        pts = [(-1.0, 0.0), (-0.55, 0.25 * H), (-0.2, 0.7 * H), (0.0, H)]
        cx, cz = 0.05 + 0.25 * curl, H - r
        n = 10
        for k in range(1, n + 1):
            a = math.pi / 2 - (math.pi * 1.35 * curl + 0.2) * k / n
            pts.append((cx + r * math.cos(a) + 0.12 * curl * k / n, cz + r * math.sin(a) + 0.04))
        return pts, H, curl

    def smooth01(x):
        x = min(1.0, max(0.0, x))
        return x * x * (3 - 2 * x)

    g["smooth01"] = smooth01
    crest = None
    drops = []
    for k in range(18):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=rnd.uniform(0.025, 0.05))
        me = bpy.data.meshes.new(f"spray-{k}")
        bm.to_mesh(me)
        bm.free()
        me.materials.append(drop_mat)
        ob = bpy.data.objects.new(f"spray-{k}", me)
        sc.collection.objects.link(ob)
        drops.append((ob, rnd.uniform(-0.8, 0.8), rnd.uniform(0.6, 1.6), rnd.uniform(0.3, 1.0)))
    foam = g["noisy_blob"]("foam", (0.3, 0, floor), 0.2, 41)
    foam.data.materials.append(fmat)
    body, dr = [], []
    for f in range(frames):
        p = 0.08 + 0.92 * f / (frames - 1)
        pts, H, curl = profile(p)
        if crest:
            bpy.data.objects.remove(crest, do_unlink=True)
        bm = bmesh.new()
        ny = 30
        rows = []
        for j in range(ny):
            y = -0.95 + 1.9 * j / (ny - 1)
            h = 1 - abs(y) ** 3 * 0.5
            lag = 0.08 * math.sin(2.2 * y + 1)  # the wave breaks a little unevenly along its length
            rows.append([bm.verts.new((x + lag, y, floor + z * h)) for x, z in pts])
        for r0, r1 in zip(rows, rows[1:]):
            for i in range(len(pts) - 1):
                bm.faces.new((r0[i], r0[i + 1], r1[i + 1], r1[i]))
        me = bpy.data.meshes.new("crest")
        bm.to_mesh(me)
        bm.free()
        for poly in me.polygons:
            poly.use_smooth = True
        me.materials.append(mat)
        crest = bpy.data.objects.new("crest", me)
        sc.collection.objects.link(crest)
        crest.rotation_euler = (0, 0, math.radians(-25))
        sol = crest.modifiers.new("thick", "SOLIDIFY")
        sol.thickness = 0.07
        mod = crest.modifiers.new("churn", "DISPLACE")
        mod.texture = tex
        mod.texture_coords = "OBJECT"
        mod.texture_coords_object = flow
        mod.strength = 0.1 + 0.08 * curl
        flow.location = (f * 0.07, 0, -f * 0.05)
        d.outputs[0].default_value = 1.0 if p < 0.85 else max(0.0, 1 - (p - 0.85) / 0.15)
        # spray: thrown up and forward off the lip as it pitches and plunges
        for ob, y, sp, up in drops:
            u = max(0.0, (p - 0.45) / 0.55)
            ob.hide_render = u <= 0 or u >= 0.95
            lip = pts[-1]
            ob.location = (lip[0] + sp * u * 0.6, y * 0.8, floor + max(0.0, lip[1] * 0.6 + up * u - 1.6 * u * u))
            ob.rotation_euler = (0, 0, math.radians(-25))
        drop_d.outputs[0].default_value = 1.0 if p < 0.9 else 0.4
        # foam: a churning band at the foot, spreading out as the wave collapses
        k = smooth01((p - 0.55) / 0.45)
        foam.scale = (1 + 4 * k, 4.5, 0.2 + 0.9 * k)
        foam.location = (0.3 + 0.4 * k, 0, floor)
        fd.outputs[0].default_value = 0.15 + 0.85 * k if p < 0.95 else 0.6
        for hide, shown, out, tag in (([o for o, *_ in drops], [crest, foam], body, "b"), ([crest, foam], [o for o, *_ in drops if True], dr, "d")):
            saved = {o: o.hide_render for o in hide + shown}
            for o in hide:
                o.hide_render = True
            sc.render.filepath = f"{g['TMP']}/wave-{tag}-{f + 1:02d}.png"
            bpy.ops.render.render(write_still=True)
            out.append(sc.render.filepath)
            for o, v in saved.items():
                o.hide_render = v
    return g["two_pass_sheet"](body, dr, "fx-wave", radius=3)


def pain_orb():
    """fx-pain-orb: Globe of Pain's projectile: a crackling golden sphere bristling with red-gold thorns (~0.2
    across), origin at its centre."""
    g["clear_scene"]()
    core = g["material"]("fx-orb-core", "#ffcf5a", 3.0, rough=0.3)
    thorn = g["material"]("fx-orb-thorn", "#ff5a3a", 1.6, rough=0.4)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.065)
    for f in bm.faces:
        f.material_index = 0
    # thorns on the vertices of an icosahedron and its face centres
    dirs = []
    ico = bmesh.new()
    bmesh.ops.create_icosphere(ico, subdivisions=1, radius=1)
    dirs = [v.co.normalized() for v in ico.verts]
    ico.free()
    rnd = random.Random(61)
    for dvec in dirs:
        t = dvec.orthogonal().normalized()
        b = dvec.cross(t)
        base = [bm.verts.new(dvec * 0.058 + (t * math.cos(a) + b * math.sin(a)) * 0.016) for a in (0, TAU / 3, 2 * TAU / 3)]
        tip = bm.verts.new(dvec * (0.1 + rnd.uniform(0, 0.03)) + t * 0.01)
        for i in range(3):
            bm.faces.new((base[i], base[(i + 1) % 3], tip)).material_index = 1
    return g["export"]("fx-pain-orb", bm, [core, thorn])


def mallet():
    """fx-mallet: Ka-Bong!'s mallet: a wooden handle (~0.22 long, along Y) with a fat brass-banded head at +Y;
    origin at the grip end, so it swings about the hand."""
    g["clear_scene"]()
    wood = g["material"]("fx-mallet-wood", "#a8743e", 0.05, rough=0.8)
    brass = g["material"]("fx-mallet-brass", "#e0b450", 0.2, rough=0.35)
    bm = bmesh.new()
    seg = 10

    def cyl(r0, r1, y0, y1, axis, idx, c=(0, 0, 0)):
        rings = []
        for rr, yy in ((r0, y0), (r1, y1)):
            ring = []
            for i in range(seg):
                a = TAU * i / seg
                u, v = rr * math.cos(a), rr * math.sin(a)
                pt = (c[0] + u, c[1] + yy, c[2] + v) if axis == "y" else (c[0] + yy, c[1] + u, c[2] + v)
                ring.append(bm.verts.new(pt))
            rings.append(ring)
        for i in range(seg):
            bm.faces.new((rings[0][i], rings[0][(i + 1) % seg], rings[1][(i + 1) % seg], rings[1][i])).material_index = idx
        bm.faces.new(rings[0][::-1]).material_index = idx
        bm.faces.new(rings[1]).material_index = idx

    cyl(0.011, 0.013, 0.0, 0.2, "y", 0)
    cyl(0.045, 0.045, -0.06, 0.06, "x", 0, (0, 0.22, 0))
    cyl(0.048, 0.048, -0.065, -0.045, "x", 1, (0, 0.22, 0))
    cyl(0.048, 0.048, 0.045, 0.065, "x", 1, (0, 0.22, 0))
    return g["export"]("fx-mallet", bm, [wood, brass])


def fly():
    """fx-fly: a tiny buzzing fly (~0.03 long, along Y): a dark body and two glassy wings."""
    g["clear_scene"]()
    body = g["material"]("fx-fly-body", "#1d1a14", 0.0, rough=0.6)
    wing = g["material"]("fx-fly-wing", "#cfd8c8", 0.3, alpha=0.5, rough=0.2)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.009)
    for v in bm.verts:
        v.co.y *= 1.6
    for side in (-1, 1):
        a = bm.verts.new((0.002 * side, 0.002, 0.006))
        b = bm.verts.new((0.016 * side, -0.004, 0.009))
        c = bm.verts.new((0.012 * side, -0.012, 0.007))
        bm.faces.new((a, b, c) if side > 0 else (a, c, b)).material_index = 1
    return g["export"]("fx-fly", bm, [body, wing])


def slash():
    """fx-slash: a sword's slash: a bright crescent sweeping across, its trail thinning and fading. Additive."""
    frames = g["FRAMES"]
    paths = []
    for f in range(frames):
        g["clear_scene"]()
        for c in list(bpy.data.curves):
            if c.users == 0:
                bpy.data.curves.remove(c)
        sc = g["setup_render"]()
        u = f / (frames - 1)
        head = min(1.0, u / 0.45)
        tail = max(0.0, (u - 0.25) / 0.75)
        fade = 1.0 if u < 0.6 else max(0.0, 1 - (u - 0.6) / 0.4)
        core, _ = g["glow_material"]("sl-core", "#ffffff", 6.0 * fade, 1.0)
        halo, _ = g["glow_material"]("sl-halo", "#e8f2ff", 2.2 * fade, 0.5)
        a0 = math.radians(200) - math.radians(220) * tail
        a1 = math.radians(200) - math.radians(220) * head
        if a0 - a1 > 0.02:
            pts = [polar(0.85 - 0.08 * math.sin(math.pi * i / 39), a0 + (a1 - a0) * i / 39) for i in range(40)]
            g["tube"]("slash", pts, 0.035, core, taper=True)
            g["tube"]("slash-h", pts, 0.09, halo, taper=True)
        sc.render.filepath = f"{g['TMP']}/slash-{f + 1:02d}.png"
        bpy.ops.render.render(write_still=True)
        paths.append(sc.render.filepath)
    return glow_sheet(paths, "fx-slash", radius=1, bloom=0.7)


def foam():
    """fx-foam: a tileable sheet of churning foam and ripple lines on water (one 512 px image, not a flipbook),
    nearly white with straight alpha; the client scrolls two copies of it across the flood."""
    g["clear_scene"]()
    sc = g["setup_render"]()
    sc.render.resolution_x = sc.render.resolution_y = 512
    sc.camera.data.ortho_scale = 2.0
    m = bpy.data.materials.new("foam-lines")
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    tc = nt.nodes.new("ShaderNodeTexCoord")
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = 5.0
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 3.0
    nz.inputs["Detail"].default_value = 6.0
    warp = nt.nodes.new("ShaderNodeVectorMath")
    warp.operation = "ADD"
    sc_ = nt.nodes.new("ShaderNodeVectorMath")
    sc_.operation = "SCALE"
    sc_.inputs["Scale"].default_value = 0.35
    nt.links.new(nz.outputs["Color"], sc_.inputs[0])
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    nt.links.new(tc.outputs["Object"], warp.inputs[0])
    nt.links.new(sc_.outputs[0], warp.inputs[1])
    nt.links.new(warp.outputs[0], vor.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeMapRange")
    ramp.inputs["From Min"].default_value = 0.0
    ramp.inputs["From Max"].default_value = 0.06
    ramp.inputs["To Min"].default_value = 1.0
    ramp.inputs["To Max"].default_value = 0.0
    nt.links.new(vor.outputs["Distance"], ramp.inputs["Value"])
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(ramp.outputs["Result"], em.inputs["Strength"])
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(ramp.outputs["Result"], mix.inputs["Fac"])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    if hasattr(m, "surface_render_method"):
        m.surface_render_method = "BLENDED"
    bm = bmesh.new()
    bm.faces.new([bm.verts.new(v) for v in ((-1, 0, -1), (1, 0, -1), (1, 0, 1), (-1, 0, 1))])
    me = bpy.data.meshes.new("foam-plane")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(m)
    sc.collection.objects.link(bpy.data.objects.new("foam-plane", me))
    sc.render.filepath = f"{g['TMP']}/foam.png"
    bpy.ops.render.render(write_still=True)
    np_ = g["np"]
    a = g["kuwahara"](g["load_rgba"](sc.render.filepath), 2)
    # tile it: cross-fade with copies shifted by half in each direction
    n = a.shape[0]
    x = np_.arange(n) / (n - 1)
    w = 1 - np_.abs(2 * x - 1)
    a = a * w[None, :, None] + np_.roll(a, n // 2, 1) * (1 - w[None, :, None])
    a = a * w[:, None, None] + np_.roll(a, n // 2, 0) * (1 - w[:, None, None])
    a[..., :3] = 1.0
    return g["save_png"](a.astype(np_.float32), "fx-foam")


def rocks():
    """fx-rocks: four broken stone chunks (separate meshes rock-0..3, each ~0.08 across, origin at its centre)
    for walls rising and being smashed; the client tints them with the wall's stone colour."""
    g["clear_scene"]()
    stone = g["material"]("fx-rock-stone", "#d8d2c8", 0.0, rough=0.95)
    col = bpy.data.collections.new("fx-rocks")
    bpy.context.scene.collection.children.link(col)
    rnd = random.Random(17)
    tris = 0
    for k in range(4):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=1, radius=0.045)
        # chip it: push vertices in and out, flatten a side or two (broken faces)
        for v in bm.verts:
            v.co *= rnd.uniform(0.75, 1.2)
            v.co.z *= 0.7 + 0.1 * k
        for _ in range(2):
            n = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))).normalized()
            for v in bm.verts:
                d = v.co.dot(n) - 0.02
                if d > 0:
                    v.co -= n * d
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.004)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(f"rock-{k}")
        me.materials.append(stone)
        bm.to_mesh(me)
        bm.free()
        me.calc_loop_triangles()
        tris += len(me.loop_triangles)
        col.objects.link(bpy.data.objects.new(f"rock-{k}", me))
    lc = next(c for c in bpy.context.view_layer.layer_collection.children if c.name == "fx-rocks")
    bpy.context.view_layer.active_layer_collection = lc
    bpy.ops.export_scene.gltf(filepath=f"{g['OUT']}/fx-rocks.raw.glb", export_format="GLB", use_active_collection=True, export_yup=True,
                              export_apply=True, export_animations=False, export_draco_mesh_compression_enable=False)
    return tris


def coin():
    """fx-coin: a small gold coin (~0.09 across), rimmed, a raised boss on each face; origin at its centre,
    lying flat (Blender Z = glTF Y)."""
    g["clear_scene"]()
    gold = g["material"]("fx-coin-gold", "#ffcf4a", 0.25, rough=0.3)
    gold.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value = 1.0
    bm = bmesh.new()
    seg = 14
    prof = [(0.0, 0.009), (0.022, 0.009), (0.026, 0.006), (0.036, 0.006), (0.045, 0.008), (0.047, 0.0), (0.045, -0.008), (0.036, -0.006), (0.026, -0.006), (0.022, -0.009), (0.0, -0.009)]
    rings = [[bm.verts.new((r * math.cos(TAU * i / seg), r * math.sin(TAU * i / seg), z)) if r > 0 else None for i in range(seg)] for r, z in prof]
    top = bm.verts.new((0, 0, prof[0][1]))
    bot = bm.verts.new((0, 0, prof[-1][1]))
    rings[0] = [top] * seg
    rings[-1] = [bot] * seg
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(seg):
            vs = [r0[i], r1[i], r1[(i + 1) % seg], r0[(i + 1) % seg]]
            uniq = list(dict.fromkeys(vs))
            if len(uniq) >= 3:
                bm.faces.new(uniq)
    return g["export"]("fx-coin", bm, [gold])


def feather():
    """fx-feather: a soft white feather (~0.14 long) along Y: a quill and a curved, notched vane."""
    g["clear_scene"]()
    white = g["material"]("fx-feather-white", "#f6f4ef", 0.15, rough=0.8)
    bm = bmesh.new()
    n = 9
    left, mid, right = [], [], []
    for i in range(n):
        u = i / (n - 1)
        y = -0.07 + 0.14 * u
        w = 0.026 * math.sin(math.pi * min(1, u * 1.15)) ** 0.7 * (0.6 if i == 4 else 1.0)  # a notch in one side
        bend = 0.012 * math.sin(math.pi * u)
        mid.append(bm.verts.new((0, y, bend)))
        left.append(bm.verts.new((-w, y + 0.008, bend - 0.004)))
        right.append(bm.verts.new((w * (0.75 if i == 5 else 1), y + 0.008, bend - 0.004)))
    for i in range(n - 1):
        bm.faces.new((mid[i], mid[i + 1], left[i + 1], left[i]))
        bm.faces.new((mid[i], right[i], right[i + 1], mid[i + 1]))
    q0, q1 = bm.verts.new((-0.002, -0.095, 0)), bm.verts.new((0.002, -0.095, 0))
    bm.faces.new((q0, q1, mid[0]))
    return g["export"]("fx-feather", bm, [white])


def chain_link():
    """fx-link: one spectral chain link (~0.1 long, a rounded oblong ring), glowing and translucent, matching the
    Pain Link card; origin at its centre, long axis along Y."""
    g["clear_scene"]()
    glow = g["material"]("fx-link-glow", "#d9ccff", 2.0, alpha=0.75, rough=0.2)
    bm = bmesh.new()
    seg, sides, rr = 20, 6, 0.011
    path = []
    for i in range(seg):
        a = TAU * i / seg
        x, y = 0.026 * math.cos(a), 0.026 * math.sin(a)
        y += 0.022 * (1 if math.sin(a) > 0 else -1) if abs(math.sin(a)) > 0.01 else 0
        path.append(Vector((x, y, 0)))
    rings = []
    for i, c in enumerate(path):
        t = (path[(i + 1) % seg] - path[i - 1]).normalized()
        n = Vector((0, 0, 1))
        b = t.cross(n).normalized()
        rings.append([bm.verts.new(c + (b * math.cos(TAU * j / sides) + n * math.sin(TAU * j / sides)) * rr) for j in range(sides)])
    for i in range(seg):
        r0, r1 = rings[i], rings[(i + 1) % seg]
        for j in range(sides):
            bm.faces.new((r0[j], r1[j], r1[(j + 1) % sides], r0[(j + 1) % sides]))
    return g["export"]("fx-link", bm, [glow])


def ghost():
    """fx-ghost: a wizard's spirit for Astral Projection: a hooded robe flaring into a wispy hem, a pointed hat;
    ~0.62 tall, origin at its middle. The client draws it with a glowing rim."""
    g["clear_scene"]()
    pale = g["material"]("fx-ghost", "#cfe8ff", 1.0, alpha=0.6, rough=0.5)
    bm = bmesh.new()
    seg = 16
    # (radius, height) bottom to top: wispy hem, robe, shoulders, head, hat brim, hat cone
    prof = [(0.17, -0.3), (0.15, -0.22), (0.12, -0.08), (0.11, 0.04), (0.085, 0.09), (0.06, 0.12), (0.07, 0.17), (0.06, 0.2), (0.13, 0.21), (0.12, 0.225), (0.055, 0.25), (0.02, 0.31), (0.0, 0.33)]
    rings = []
    for j, (r, z) in enumerate(prof):
        ring = []
        for i in range(seg):
            a = TAU * i / seg
            rj = r * (1 + (0.18 * math.sin(5 * a) if j == 0 else 0))  # the hem trails off in wisps
            zj = z + (0.04 * math.sin(3 * a + 1) if j == 0 else 0)
            ring.append(bm.verts.new((rj * math.cos(a), rj * math.sin(a), zj)))
        rings.append(ring)
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(seg):
            bm.faces.new((r0[i], r0[(i + 1) % seg], r1[(i + 1) % seg], r1[i]))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    return g["export"]("fx-ghost", bm, [pale])


def vines():
    """fx-vines: two sprigs for Rosebush and Thornbush (meshes vine and thorn, ~0.3 long, growing up +Z from
    the origin): a curling stem with leaves (and a rosebud), and a barbed stem bristling with thorns."""
    g["clear_scene"]()
    green = g["material"]("fx-vine-green", "#5fa84a", 0.05, rough=0.8)
    leaf_m = g["material"]("fx-vine-leaf", "#7cc65c", 0.08, rough=0.7)
    rose = g["material"]("fx-vine-rose", "#d8405a", 0.2, rough=0.6)
    bark = g["material"]("fx-thorn-bark", "#5d6b2a", 0.0, rough=0.9)
    col = bpy.data.collections.new("fx-vines")
    bpy.context.scene.collection.children.link(col)
    tris = 0
    for name, thorny in (("vine", False), ("thorn", True)):
        bm = bmesh.new()
        n, sides = 10, 5
        pts = [Vector((0.03 * math.sin(2.2 * i / (n - 1) * math.pi), 0.02 * math.cos(1.7 * i / (n - 1) * math.pi) - 0.02, 0.3 * i / (n - 1))) for i in range(n)]
        rings = []
        for i, c in enumerate(pts):
            r = 0.012 * (1 - 0.75 * i / (n - 1))
            rings.append([bm.verts.new(c + Vector((r * math.cos(TAU * j / sides), r * math.sin(TAU * j / sides), 0))) for j in range(sides)])
        for r0, r1 in zip(rings, rings[1:]):
            for j in range(sides):
                bm.faces.new((r0[j], r0[(j + 1) % sides], r1[(j + 1) % sides], r1[j])).material_index = 0
        for k in range(2, n - 1):
            c = pts[k]
            a = 2.4 * k
            o = Vector((math.cos(a), math.sin(a), 0.3)).normalized()
            if thorny:  # a sharp barb
                b = [bm.verts.new(c + Vector((math.cos(a + d), math.sin(a + d), 0.4 * math.sin(d))) * 0.009) for d in (1.6, -1.6, math.pi)]
                tip = bm.verts.new(c + o * 0.045)
                for j in range(3):
                    bm.faces.new((b[j], b[(j + 1) % 3], tip)).material_index = 0
            elif k % 2 == 0:  # a leaf
                t = Vector((-math.sin(a), math.cos(a), 0))
                base = bm.verts.new(c)
                l1 = bm.verts.new(c + o * 0.035 + t * 0.016)
                l2 = bm.verts.new(c + o * 0.035 - t * 0.016)
                tip = bm.verts.new(c + o * 0.065)
                bm.faces.new((base, l1, tip, l2)).material_index = 1
        if not thorny:  # a rosebud at the tip
            top = pts[-1]
            bud = [bm.verts.new(top + Vector((0.018 * math.cos(TAU * j / 6), 0.018 * math.sin(TAU * j / 6), 0.012))) for j in range(6)]
            cap = bm.verts.new(top + Vector((0, 0, 0.04)))
            base = bm.verts.new(top)
            for j in range(6):
                bm.faces.new((base, bud[j], bud[(j + 1) % 6])).material_index = 2
                bm.faces.new((bud[j], cap, bud[(j + 1) % 6])).material_index = 2
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        me = bpy.data.meshes.new(name)
        for m in ((bark, leaf_m, rose) if thorny else (green, leaf_m, rose)):
            me.materials.append(m)
        bm.to_mesh(me)
        bm.free()
        me.calc_loop_triangles()
        tris += len(me.loop_triangles)
        col.objects.link(bpy.data.objects.new(name, me))
    lc = next(c for c in bpy.context.view_layer.layer_collection.children if c.name == "fx-vines")
    bpy.context.view_layer.active_layer_collection = lc
    bpy.ops.export_scene.gltf(filepath=f"{g['OUT']}/fx-vines.raw.glb", export_format="GLB", use_active_collection=True, export_yup=True,
                              export_apply=True, export_animations=False, export_draco_mesh_compression_enable=False)
    return tris


def gravity():
    """fx-gravity: a crushing lens seen from above: a dark, violet-rimmed well with rings of force sliding in
    toward its centre (they loop: 16 frames move them one ring inward). Straight alpha: dark, so it shades the
    floor it presses on."""
    frames = g["FRAMES"]
    paths = []
    np_ = g["np"]
    cell = g["CELL"]
    yy, xx = np_.mgrid[0:cell, 0:cell]
    r = np_.hypot(xx - cell / 2 + 0.5, yy - cell / 2 + 0.5) / (cell / 2)
    for f in range(frames):
        g["clear_scene"]()
        for c in list(bpy.data.curves):
            if c.users == 0:
                bpy.data.curves.remove(c)
        sc = g["setup_render"]()
        sc.camera.data.ortho_scale = 2.2
        core, _ = g["glow_material"]("gv-core", "#e8dcff", 3.0, 1.0)
        halo, _ = g["glow_material"]("gv-halo", "#9a7ad8", 1.5, 0.5)
        for k in range(5):
            u = (k + 1 - f / frames) / 5  # 1 at the rim, sliding in
            rr = 0.08 + 0.92 * u ** 1.3
            wob = random.Random(500 + k)
            pts = [polar(rr * (1 + 0.025 * math.sin(6 * a + wob.uniform(0, TAU))), a) for a in (TAU * i / 80 for i in range(80))]
            stroke(f"ring{k}", pts, core, halo, 0.6 + 0.8 * u, True)
        sc.render.filepath = f"{g['TMP']}/gravity-{f + 1:02d}.png"
        bpy.ops.render.render(write_still=True)
        paths.append(sc.render.filepath)
    out = np_.zeros((4 * cell, 4 * cell, 4), dtype=np_.float32)
    # the well: darkest in the middle, its edge soft; rings of light over it, fading as they near the centre
    well = np_.clip(1.1 - r, 0, 1) ** 0.8 * (r < 1)
    for i, p in enumerate(paths):
        a = g["kuwahara"](g["load_rgba"](p), 1)
        light = (a[..., :3] * a[..., 3:4]).mean(-1) * np_.clip(r * 1.6, 0, 1)
        alpha = np_.clip(0.75 * well + light, 0, 1)
        rgb = np_.stack([0.11 + 0.85 * light, 0.06 + 0.75 * light, 0.2 + 0.8 * light], -1)
        rr_, cc_ = divmod(i, 4)
        out[rr_ * cell : (rr_ + 1) * cell, cc_ * cell : (cc_ + 1) * cell, :3] = np_.clip(rgb, 0, 1)
        out[rr_ * cell : (rr_ + 1) * cell, cc_ * cell : (cc_ + 1) * cell, 3] = alpha
    return g["save_png"](out, "fx-gravity")


def glue():
    """fx-glue: a sticky splat seen from above at a slant: a blob lands, spreads into a puddle with splatter,
    then strings and drips sag from it and it settles. Nearly white and glossy, straight alpha (tinted cream for
    Glue, acid green for Universal Solvent, which plays it backward: dissolving)."""
    g["clear_scene"]()
    sc = g["setup_render"]()
    g["tilt_camera"](50)
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4.0
    sun.rotation_euler = (math.radians(35), math.radians(-30), 0)
    sc.collection.objects.link(sun)
    frames = g["FRAMES"]
    floor = -0.3
    mat, d = g["plain_material"]("glue", "#f4f1e6", 0.25)
    rnd = random.Random(23)
    blobs = []
    for k in range(9):
        a = rnd.uniform(0, TAU)
        dist = 0 if k == 0 else rnd.uniform(0.25, 0.7)
        ob = g["noisy_blob"](f"glue-{k}", (math.cos(a) * dist, math.sin(a) * dist, floor), 0.32 if k == 0 else rnd.uniform(0.05, 0.11), 60 + k)
        ob.data.materials.append(mat)
        ob.modifiers["churn"].strength *= 0.4
        blobs.append((ob, k, a, dist))
    for ob, k, a, dist in blobs:
        if k == 0:  # the main splat: drops in, squashes flat and spreads
            for fr, sxy, sz, z in ((1, 0.3, 1.4, floor + 0.7), (3, 0.6, 0.9, floor + 0.15), (5, 1.4, 0.25, floor), (9, 1.6, 0.22, floor), (frames, 1.65, 0.2, floor)):
                ob.scale = (sxy, sxy, sz)
                ob.location = (0, 0, z)
                ob.keyframe_insert("scale", frame=fr)
                ob.keyframe_insert("location", frame=fr)
        else:  # splatter thrown out on impact, flattening where it lands
            for fr, u in ((1, 0.0), (4, 0.0), (7, 1.0), (frames, 1.05)):
                s = 0.01 if fr < 4 else 1.0
                ob.scale = (s, s, s * (0.4 if u >= 1 else 1))
                ob.location = (math.cos(a) * dist * u, math.sin(a) * dist * u, floor + 0.15 * math.sin(math.pi * min(u, 1)))
                ob.keyframe_insert("scale", frame=fr)
                ob.keyframe_insert("location", frame=fr)
    # drips: strings sagging from the rim toward the viewer, stretching and thinning
    for k in range(4):
        a = -math.pi / 2 + rnd.uniform(-0.8, 0.8)
        ob = g["noisy_blob"](f"drip-{k}", (math.cos(a) * 0.45, math.sin(a) * 0.45, floor), 0.05, 80 + k)
        ob.data.materials.append(mat)
        for fr, sz, z in ((1, 0.01, floor), (7, 0.01, floor), (10, 2.5, floor - 0.1), (13, 4.0, floor - 0.2), (frames, 3.2, floor - 0.25)):
            ob.scale = (1, 1, sz)
            ob.location = (math.cos(a) * 0.45, math.sin(a) * 0.45, z)
            ob.keyframe_insert("scale", frame=fr)
            ob.keyframe_insert("location", frame=fr)
    g["key_value"](d, [(1, 1.0), (frames, 0.9)])
    return g["sheet"](g["render_frames"]("glue"), "fx-glue", premultiply=False, radius=3)


def wind():
    """fx-wind: speed lines swooshing left to right in curling gusts, additive white. 16 frames, looping (each
    streak runs one full pass of the cell over the loop)."""
    frames = g["FRAMES"]
    paths = []
    rnd = random.Random(31)
    streaks = [(rnd.uniform(-0.7, 0.7), rnd.uniform(0.35, 0.8), rnd.uniform(0, 1), rnd.uniform(-0.25, 0.25), rnd.choice((1, 2))) for _ in range(9)]
    for f in range(frames):
        g["clear_scene"]()
        for c in list(bpy.data.curves):
            if c.users == 0:
                bpy.data.curves.remove(c)
        sc = g["setup_render"]()
        core, _ = g["glow_material"]("wd-core", "#ffffff", 3.5, 1.0)
        halo, _ = g["glow_material"]("wd-halo", "#e6f6ff", 1.4, 0.4)
        for k, (z, length, phase, curl, speed) in enumerate(streaks):
            head = ((f / frames) * speed + phase) % 1 * 3.2 - 1.6
            pts = []
            for i in range(24):
                u = i / 23
                x = head - length * (1 - u)
                pts.append(P(x, z + curl * math.sin(math.pi * u) + 0.05 * math.sin(6 * u + k)))
            # a gust curls into a loop at its head now and then
            if k % 3 == 0:
                c = pts[-1]
                pts += [c + polar(0.08, -math.pi / 2 + TAU * j / 12) + P(0, 0.08) for j in range(1, 10)]
            g["tube"](f"s{k}", pts[::-1], 0.012, core, taper=True)
            g["tube"](f"s{k}h", pts[::-1], 0.03, halo, taper=True)
        sc.render.filepath = f"{g['TMP']}/wind-{f + 1:02d}.png"
        bpy.ops.render.render(write_still=True)
        paths.append(sc.render.filepath)
    return glow_sheet(paths, "fx-wind", radius=1, bloom=0.6)


def door():
    """fx-door: a doorway materialising: sparks gather into the outline of an arched door, it fills with a
    shimmering pane of light, then flares and fades. Additive white, seen face on (the door stands in the
    picture plane)."""
    frames = g["FRAMES"]
    paths = []
    rnd = random.Random(41)
    arch = [P(-0.5, -1.0), P(-0.5, 0.35)] + [P(-0.5 * math.cos(math.pi * i / 16), 0.35 + 0.5 * math.sin(math.pi * i / 16)) for i in range(1, 16)] + [P(0.5, 0.35), P(0.5, -1.0)]
    sparks = [(rnd.uniform(0, TAU), rnd.uniform(0.6, 1.1), rnd.randint(0, len(arch) - 1)) for _ in range(30)]
    for f in range(frames):
        g["clear_scene"]()
        for c in list(bpy.data.curves):
            if c.users == 0:
                bpy.data.curves.remove(c)
        sc = g["setup_render"]()
        u = f / (frames - 1)
        fade = 1.0 if u < 0.75 else max(0.0, 1 - (u - 0.75) / 0.25)
        flare = 1 + 1.5 * math.exp(-(((u - 0.62) / 0.06) ** 2))
        core, _ = g["glow_material"]("dr-core", "#ffffff", 4.0 * fade * flare, 1.0)
        halo, _ = g["glow_material"]("dr-halo", "#e0fbff", 1.6 * fade * flare, 0.45)
        pane, _ = g["glow_material"]("dr-pane", "#c8f4ff", 0.6 * fade * flare, 0.35)
        # sparks fly in from around and settle onto the outline
        if u < 0.45:
            k = min(1.0, u / 0.4)
            for j, (a, d, idx) in enumerate(sparks):
                tgt = arch[idx]
                pos = tgt.lerp(polar(d, a) + P(0, -0.2), (1 - k) ** 2)
                stroke(f"sp{j}", [pos, pos + P(0.02, 0.02)], core, halo, 1.4)
        # the outline traces round from both feet
        grow = min(1.0, max(0.0, (u - 0.2) / 0.3))
        n = max(2, int(len(arch) / 2 * grow) + 1)
        if grow > 0:
            stroke("left", arch[:n], core, halo, 1.3)
            stroke("right", arch[::-1][:n], core, halo, 1.3)
        # the pane: a shimmering fill, banded
        if u > 0.45:
            for b in range(7):
                z = -0.95 + b * 0.2 + 0.05 * math.sin(f + b)
                w = 0.46 if z < 0.35 else 0.46 * math.sqrt(max(0.0, 1 - ((z - 0.35) / 0.5) ** 2))
                if w > 0.02:
                    g["tube"](f"band{b}", [P(-w, z), P(w, z + 0.03)], 0.06, pane)
        sc.render.filepath = f"{g['TMP']}/door-{f + 1:02d}.png"
        bpy.ops.render.render(write_still=True)
        paths.append(sc.render.filepath)
    return glow_sheet(paths, "fx-door", radius=1, bloom=0.7)


STEPS_S = {"runes": runes, "hex": hexes, "shatter": shatter, "shard": shard, "vortex": vortex, "fog": fog, "wave": wave, "rocks": rocks,
           "coin": coin, "feather": feather, "link": chain_link, "ghost": ghost, "vines": vines, "gravity": gravity, "glue": glue, "wind": wind, "door": door,
           "orb": pain_orb, "mallet": mallet, "fly": fly, "slash": slash, "foam": foam}
ONLY_S = g.get("ONLY_S")
result = {k: fn() for k, fn in STEPS_S.items() if not ONLY_S or k in ONLY_S}
