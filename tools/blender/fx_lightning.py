# Lightning, force and dart effects (specs/003-special-effects; wiz-war-txh.2). Run inside Blender from a timer
# job (it renders). Deterministic. Needs the helpers of fx_fire.py and fx_water.py: run both first in the same
# globals with ONLY=("-",) and ONLY_W=("-",), which loads their functions without making anything.
#
# Outputs (shared folder, export/fx/):
#   fx-lightning.png   4 x 4 frames, 256 px: sixteen different jagged, branching bolts running left to right across
#                      the cell, white-hot cores in a blue-white halo. Additive (light on black). The client
#                      stretches a frame between caster and target and flickers between frames; it can tint it
#                      (gold for Zot!).
#   fx-shockwave.png   4 x 4 frames: a ring of force bursting outward and thinning away, seen face on. Additive and
#                      white, so the client tints it (purple for Mental Force).
#   fx-fire-dart.raw.glb  one of Fire Darts' darts: a slim, hot dart of flame with flickering tongues streaming
#                      back. Faces -Y (glTF +Z) in its direction of travel; origin at its centre; ~0.2 long.
import math
import random

import bmesh
import bpy
from mathutils import Vector

g = globals()


def glow_material(name, hexc, strength, alpha):
    """Emission fading to transparent at the silhouette (Layer Weight), so tubes read as soft beams of light."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.5
    inv = nt.nodes.new("ShaderNodeMath")
    inv.operation = "SUBTRACT"
    inv.inputs[0].default_value = 1.0
    nt.links.new(lw.outputs["Facing"], inv.inputs[1])
    fac = nt.nodes.new("ShaderNodeMath")
    fac.operation = "MULTIPLY"
    fac.inputs[1].default_value = alpha
    nt.links.new(inv.outputs[0], fac.inputs[0])
    heat = nt.nodes.new("ShaderNodeValue")
    heat.name = "heat"
    heat.outputs[0].default_value = 1.0
    fac2 = nt.nodes.new("ShaderNodeMath")
    fac2.operation = "MULTIPLY"
    nt.links.new(fac.outputs[0], fac2.inputs[0])
    nt.links.new(heat.outputs[0], fac2.inputs[1])
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*g["srgb"](hexc), 1)
    em.inputs["Strength"].default_value = strength
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(fac2.outputs[0], mix.inputs["Fac"])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    if hasattr(m, "surface_render_method"):
        m.surface_render_method = "BLENDED"
    return m, heat


def jagged(rnd, a, b, depth, rough):
    """Midpoint displacement: a jagged path from a to b (in the XZ plane)."""
    pts = [a, b]
    for d in range(depth):
        nxt = [pts[0]]
        for p, q in zip(pts, pts[1:]):
            mid = (p + q) / 2
            n = Vector((-(q - p).z, 0, (q - p).x)).normalized()
            nxt += [mid + n * rnd.uniform(-1, 1) * (q - p).length * rough, q]
        pts = nxt
    return pts


def tube(name, pts, radius, mat, taper=False):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = radius
    cu.bevel_resolution = 2
    sp = cu.splines.new("POLY")
    sp.points.add(len(pts) - 1)
    for i, p in enumerate(pts):
        if taper == "both":  # comes to a sharp point at each end (the hand and the target)
            k = min(i, len(pts) - 1 - i) / ((len(pts) - 1) * 0.12)
            w = min(1.0, k) ** 0.7
        else:
            w = 1.0 - 0.85 * (i / (len(pts) - 1)) if taper else 1.0
        sp.points[i].co = (p.x, p.y, p.z, 1)
        sp.points[i].radius = w
    ob = bpy.data.objects.new(name, cu)
    ob.data.materials.append(mat)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def lightning():
    rnd = random.Random(42)
    paths = []
    for f in range(1, g["FRAMES"] + 1):
        g["clear_scene"]()
        sc = g["setup_render"]()
        core, _ = glow_material("bolt-core", "#ffffff", 8.0, 1.0)
        halo, _ = glow_material("bolt-halo", "#7fb8ff", 4.0, 0.7)
        a, b = Vector((-1.2, 0, rnd.uniform(-0.12, 0.12))), Vector((1.2, 0, rnd.uniform(-0.12, 0.12)))
        main = jagged(rnd, a, b, 6, 0.32)
        tube("main", main, 0.016, core, taper="both")
        tube("main-halo", main, 0.08, halo, taper="both")
        # two or three forks off the main bolt, thinner and tapering out
        for k in range(rnd.randint(2, 3)):
            i = rnd.randint(len(main) // 6, len(main) * 3 // 4)
            start = main[i]
            end = start + Vector((rnd.uniform(0.3, 0.7), 0, rnd.choice((-1, 1)) * rnd.uniform(0.25, 0.55)))
            fork = jagged(rnd, start, end, 4, 0.3)
            tube(f"fork-{k}", fork, 0.01, core, taper=True)
            tube(f"fork-{k}-halo", fork, 0.035, halo, taper=True)
        sc.render.filepath = f"{g['TMP']}/bolt-{f:02d}.png"
        bpy.ops.render.render(write_still=True)
        paths.append(sc.render.filepath)
    return g["sheet"](paths, "fx-lightning", premultiply=True, radius=1, feather=False)


def shockwave():
    g["clear_scene"]()
    g["setup_render"]()
    frames = g["FRAMES"]
    bm = bmesh.new()
    seg, sides, R, r = 48, 8, 0.8, 0.06
    rings = []
    for i in range(seg):
        a = 2 * math.pi * i / seg
        c = Vector((math.cos(a), 0, math.sin(a)))
        rings.append([bm.verts.new(c * (R + r * math.cos(2 * math.pi * j / sides)) + Vector((0, r * math.sin(2 * math.pi * j / sides), 0))) for j in range(sides)])
    for i in range(seg):
        r0, r1 = rings[i], rings[(i + 1) % seg]
        for j in range(sides):
            bm.faces.new((r0[j], r0[(j + 1) % sides], r1[(j + 1) % sides], r1[j]))
    me = bpy.data.meshes.new("wave")
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    mat, heat = glow_material("wave", "#ffffff", 3.0, 1.0)
    # streaky, uneven energy around the ring
    nt = mat.node_tree
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.inputs["Scale"].default_value = 4.0
    nz.inputs["Detail"].default_value = 3.0
    mr = nt.nodes.new("ShaderNodeMapRange")
    mr.inputs["To Min"].default_value = 0.35
    mr.inputs["To Max"].default_value = 1.3
    nt.links.new(nz.outputs["Fac"], mr.inputs["Value"])
    em = next(n for n in nt.nodes if n.type == "EMISSION")
    nt.links.new(mr.outputs["Result"], em.inputs["Strength"])
    me.materials.append(mat)
    ob = bpy.data.objects.new("wave", me)
    bpy.context.scene.collection.objects.link(ob)
    # bursts out fast, then slows, flattening thin as it spreads
    for fr, s, th in ((1, 0.1, 2.5), (4, 0.75, 1.4), (9, 1.15, 0.8), (frames, 1.4, 0.35)):
        ob.scale = (s, th, s)
        ob.keyframe_insert("scale", frame=fr)
    g["key_value"](heat, [(1, 1.0), (5, 0.95), (11, 0.5), (frames, 0.0)])
    # an inner flash at the start
    flash = g["noisy_blob"]("flash", (0, 0, 0), 0.35, 5)
    fm, fheat = glow_material("flash", "#ffffff", 4.0, 1.0)
    flash.data.materials.append(fm)
    g["key_scale"](flash, [(1, 0.4), (3, 1.0), (6, 1.3), (frames, 1.4)])
    g["key_value"](fheat, [(1, 1.0), (3, 0.8), (6, 0.0), (frames, 0.0)])
    return g["sheet"](g["render_frames"]("wave"), "fx-shockwave", premultiply=True, radius=3)


def fire_dart():
    g["clear_scene"]()
    bm = bmesh.new()
    core = g["material"]("fx-dart-core", "#fff3c0", 5.0, rough=0.6)
    outer = g["material"]("fx-dart-outer", "#ff8a1e", 3.0, rough=0.6)
    # a slim teardrop along Y: sharp point at -Y, swelling, then tapering back
    prof = [(0.0, -0.11), (0.012, -0.09), (0.03, -0.05), (0.034, -0.02), (0.028, 0.02), (0.016, 0.06), (0.0, 0.09)]
    seg = 8
    rings = [[bm.verts.new((rr * math.cos(2 * math.pi * i / seg), y, rr * math.sin(2 * math.pi * i / seg))) for i in range(seg)] for rr, y in prof]
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(seg):
            bm.faces.new((r0[i], r0[(i + 1) % seg], r1[(i + 1) % seg], r1[i])).material_index = 0
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    g["tongues"](bm, 5, 0.024, 0.2, 0.02, 1, 0.5)
    return g["export"]("fx-fire-dart", bm, [core, outer])


STEPS_L = {"lightning": lightning, "shockwave": shockwave, "dart": fire_dart}
ONLY_L = g.get("ONLY_L")
result = {k: fn() for k, fn in STEPS_L.items() if not ONLY_L or k in ONLY_L}
