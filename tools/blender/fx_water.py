# Water and acid effects (specs/003-special-effects; wiz-war-txh.2): the splash flipbook and the waterbolt's
# and Acid Bath's modelled pieces. Run inside Blender from a timer job (it renders). Deterministic.
# Uses the helpers in fx_fire.py (run it first in the same globals with ONLY=("-",), which loads its functions
# without rendering anything).
#
# Outputs (shared folder, export/fx/):
#   fx-splash.png        4 x 4 frames, 256 px: a heavy burst of liquid - a thick crown sheet, a column heaving up,
#                        fat droplets falling back under gravity and a wet puddle that lingers. Nearly white and
#                        lit, straight alpha: the client tints it (blue for water, green for acid).
#   fx-water-stream.png  8 rows of 512 x 128: a turbulent jet of liquid, each row tiling left to right (see stream()).
#   fx-flask.raw.glb     Acid Bath's flask: a round glass flask of glowing green acid with a cork; ~0.16 tall,
#                        origin at its centre (held in the hand, tipped to pour).
import math
import random

import numpy as np

import bmesh
import bpy
from mathutils import Vector

g = globals()


def splash_material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*g["srgb"]("#e4f2fa"), 1)
    b.inputs["Roughness"].default_value = 0.25
    b.inputs["Emission Color"].default_value = (*g["srgb"]("#cfe8f6"), 1)
    b.inputs["Emission Strength"].default_value = 0.35
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.35
    inv = nt.nodes.new("ShaderNodeMath")
    inv.operation = "SUBTRACT"
    inv.inputs[0].default_value = 1.0
    nt.links.new(lw.outputs["Facing"], inv.inputs[1])
    dens = nt.nodes.new("ShaderNodeValue")
    dens.name = "density"
    mul = nt.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    nt.links.new(inv.outputs[0], mul.inputs[0])
    nt.links.new(dens.outputs[0], mul.inputs[1])
    nt.links.new(mul.outputs[0], b.inputs["Alpha"])
    if hasattr(m, "surface_render_method"):
        m.surface_render_method = "BLENDED"
    return m, dens


def plain_material(name, hexc, emit):
    """Lit, translucent liquid with a keyframable opacity (a 'density' value node)."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*g["srgb"](hexc), 1)
    b.inputs["Roughness"].default_value = 0.15
    b.inputs["Emission Color"].default_value = (*g["srgb"](hexc), 1)
    b.inputs["Emission Strength"].default_value = emit
    dens = nt.nodes.new("ShaderNodeValue")
    dens.name = "density"
    nt.links.new(dens.outputs[0], b.inputs["Alpha"])
    if hasattr(m, "surface_render_method"):
        m.surface_render_method = "BLENDED"
    return m, dens


def link(ob):
    bpy.context.scene.collection.objects.link(ob)
    return ob


def lathe_mesh(name, profile, seg, top_jitter=None):
    """A surface of revolution about Z from (radius, height) pairs; `top_jitter(i)` lifts the top ring's
    vertices (the spiky rim of a crown)."""
    bm = bmesh.new()
    rings = []
    for j, (rr, z) in enumerate(profile):
        ring = []
        for i in range(seg):
            a = 2 * math.pi * i / seg
            dz = top_jitter(i) if top_jitter and j == len(profile) - 1 else 0
            ring.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a), z + dz)))
        rings.append(ring)
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(seg):
            bm.faces.new((r0[i], r0[(i + 1) % seg], r1[(i + 1) % seg], r1[i]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    return me


def tilt_camera(deg):
    """Looks down on the splash a little, so its crown and puddle read (sprites face the camera anyway)."""
    cam = bpy.context.scene.camera
    cam.rotation_euler = (math.radians(90 - deg), 0, 0)
    cam.location = (0, -6 * math.cos(math.radians(deg)), 6 * math.sin(math.radians(deg)) - 0.15)


def straight_over(top, bottom):
    """Straight-alpha 'over' of two RGBA images."""
    ta, ba = top[..., 3:4], bottom[..., 3:4]
    oa = ta + ba * (1 - ta)
    rgb = (top[..., :3] * ta + bottom[..., :3] * ba * (1 - ta)) / np.maximum(oa, 1e-6)
    return np.concatenate([rgb, oa], -1)


def two_pass_sheet(body_paths, drop_paths, name, radius):
    """Paints the body (Kuwahara + feathered edge) but only softens the droplets, which the filter would turn
    into little crosses, then lays the droplets over the body."""
    np_ = g["np"]
    cell = g["CELL"]
    out = np_.zeros((4 * cell, 4 * cell, 4), dtype=np_.float32)
    for i, (pb, pd) in enumerate(zip(body_paths, drop_paths)):
        a = g["kuwahara"](g["load_rgba"](pb), radius)
        a[..., 3] = g["box"](g["box"](a[..., 3:4], 3), 3)[..., 0]
        d = g["box"](g["load_rgba"](pd), 1)
        r, c = divmod(i, 4)
        out[r * cell : (r + 1) * cell, c * cell : (c + 1) * cell] = straight_over(d, a)
    return save_png(out, name)


def save_png(out, name):
    im = bpy.data.images.new(name, out.shape[1], out.shape[0], alpha=True)
    im.pixels.foreach_set(g["np"].ascontiguousarray(out[::-1]).ravel())
    im.filepath_raw = f"{g['OUT']}/{name}.png"
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im)
    return f"{g['OUT']}/{name}.png"


def render_split(prefix, drops):
    """Renders every frame twice: the body without the droplets, and the droplets alone."""
    sc = bpy.context.scene
    others = [o for o in sc.objects if o.type == "MESH" and o not in drops]
    body, dr = [], []
    for f in range(1, g["FRAMES"] + 1):
        sc.frame_set(f)
        for hide, shown, out in ((drops, others, body), (others, drops, dr)):
            for o in hide:
                o.hide_render = True
            for o in shown:
                o.hide_render = False
            sc.render.filepath = f"{g['TMP']}/{prefix}-{'b' if out is body else 'd'}-{f:02d}.png"
            bpy.ops.render.render(write_still=True)
            out.append(sc.render.filepath)
    return body, dr


def splash():
    """A heavy burst of liquid: a thick crown sheet that rises and collapses, a column heaving up from the
    middle, fat droplets thrown out and falling back under gravity, and a wet puddle spreading and lingering."""
    g["clear_scene"]()
    g["setup_render"]()
    tilt_camera(18)
    frames = g["FRAMES"]
    sun = link(bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")))
    sun.data.energy = 4.5
    sun.rotation_euler = (math.radians(40), math.radians(-35), math.radians(15))
    floor = -0.55
    # the crown: a thick, open sheet of liquid, its rim torn into points
    rnd = random.Random(11)
    jit = [rnd.uniform(0.0, 0.16) for _ in range(28)]
    crown_me = lathe_mesh("crown", [(0.3, 0.0), (0.33, 0.12), (0.4, 0.26), (0.5, 0.36)], 28, lambda i: jit[i])
    crown_mat, crown_d = g["splash_material"]("crown")
    crown_me.materials.append(crown_mat)
    crown = link(bpy.data.objects.new("crown", crown_me))
    crown.location = (0, 0, floor)
    for fr, sx, sz in ((1, 0.3, 0.15), (3, 0.8, 1.2), (6, 1.15, 1.45), (10, 1.45, 0.9), (frames, 1.7, 0.25)):
        crown.scale = (sx, sx, sz)
        crown.keyframe_insert("scale", frame=fr)
    g["key_value"](crown_d, [(1, 0.0), (2, 1.0), (8, 1.0), (12, 0.55), (frames, 0.0)])
    # the column heaving up from the middle, then slumping back
    col_mat, col_d = g["splash_material"]("column")
    column = g["noisy_blob"]("column", (0, 0, floor + 0.2), 0.2, 31)
    column.data.materials.append(col_mat)
    for fr, sxy, sz, z in ((1, 0.4, 0.4, floor + 0.05), (4, 0.9, 2.3, floor + 0.45), (8, 1.0, 2.0, floor + 0.5), (12, 1.2, 0.9, floor + 0.15), (frames, 1.3, 0.3, floor)):
        column.scale = (sxy, sxy, sz)
        column.location = (0, 0, z)
        column.keyframe_insert("scale", frame=fr)
        column.keyframe_insert("location", frame=fr)
    g["key_value"](col_d, [(1, 0.0), (2, 1.0), (9, 0.9), (13, 0.3), (frames, 0.0)])
    # the puddle: a wet disc that spreads and lingers, its edge brighter (the wet ring)
    pud_mat, pud_d = plain_material("puddle", "#d8ecf6", 0.25)
    puddle = link(bpy.data.objects.new("puddle", lathe_mesh("puddle", [(0.0, 0.0), (0.7, 0.0), (0.92, 0.02), (1.0, 0.0)], 40)))
    puddle.data.materials.append(pud_mat)
    puddle.location = (0, 0, floor)
    for fr, sc_ in ((1, 0.2), (5, 0.8), (10, 1.05), (frames, 1.15)):
        puddle.scale = (sc_, sc_, 1)
        puddle.keyframe_insert("scale", frame=fr)
    g["key_value"](pud_d, [(1, 0.0), (3, 0.55), (12, 0.5), (frames, 0.3)])
    # fat droplets, thrown out ballistically and falling back
    drop_mat, drop_d = plain_material("drops", "#eaf6fc", 0.35)
    drops = []
    for k in range(30):
        bm = bmesh.new()
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=rnd.uniform(0.07, 0.13))
        me = bpy.data.meshes.new(f"drop-{k}")
        bm.to_mesh(me)
        bm.free()
        for p in me.polygons:
            p.use_smooth = True
        me.materials.append(drop_mat)
        ob = link(bpy.data.objects.new(f"drop-{k}", me))
        drops.append(ob)
        a = rnd.uniform(0, 2 * math.pi)
        out = rnd.uniform(0.9, 1.9)
        up = rnd.uniform(2.6, 3.8)
        vx, vy = math.cos(a) * out, math.sin(a) * out
        for f in range(1, frames + 1):
            t = (f - 1) / (frames - 1) * 0.8
            z = max(floor, floor + 0.1 + up * t - 5.0 * t * t)
            ob.location = (vx * t, vy * t, z)
            ob.keyframe_insert("location", frame=f)
            # stretched along their flight while fast; flattened into a dot on landing
            s = 0.3 if f == 1 else 1.0
            ob.scale = (s * 0.85, s * 0.85, s * 1.35) if z > floor + 0.01 else (s * 1.3, s * 1.3, 0.25)
            ob.keyframe_insert("scale", frame=f)
    g["key_value"](drop_d, [(1, 0.0), (2, 1.0), (11, 1.0), (14, 0.5), (frames, 0.0)])
    body, dr = render_split("splash", drops)
    return two_pass_sheet(body, dr, "fx-splash", radius=3)


STREAM_ROWS = 8
STREAM_W, STREAM_H = 512, 128


def stream():
    """fx-water-stream: a turbulent jet of liquid running left to right, 8 frames stacked in rows (512 x 128
    each). Each frame tiles left to right, so the client repeats it along a stream of any length and scrolls
    it to make the water flow. Nearly white, straight alpha: tinted blue for water, green for acid."""
    np_ = g["np"]
    g["clear_scene"]()
    sc = g["setup_render"]()
    sc.render.resolution_x, sc.render.resolution_y = STREAM_W, STREAM_H
    sc.camera.data.ortho_scale = 2.4
    sun = link(bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN")))
    sun.data.energy = 4.0
    sun.rotation_euler = (math.radians(55), math.radians(-20), 0)
    # a fill from below and in front, so the jet's underside reads as clear water rather than a grey shadow
    fill = link(bpy.data.objects.new("fill", bpy.data.lights.new("fill", "SUN")))
    fill.data.energy = 2.5
    fill.rotation_euler = (math.radians(-120), 0, 0)
    # the jet: a long tube churned by noise flowing along it
    bm = bmesh.new()
    seg, sides = 120, 14
    rings = [[bm.verts.new((-1.6 + 3.2 * i / (seg - 1), 0.085 * math.cos(2 * math.pi * j / sides), 0.085 * math.sin(2 * math.pi * j / sides))) for j in range(sides)] for i in range(seg)]
    for r0, r1 in zip(rings, rings[1:]):
        for j in range(sides):
            bm.faces.new((r0[j], r0[(j + 1) % sides], r1[(j + 1) % sides], r1[j]))
    me = bpy.data.meshes.new("jet")
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    mat, dens = g["splash_material"]("jet")
    dens.outputs[0].default_value = 1.0
    me.materials.append(mat)
    jet = link(bpy.data.objects.new("jet", me))
    tex = bpy.data.textures.new("jet-noise", "CLOUDS")
    tex.noise_scale = 0.18
    tex.noise_depth = 3
    mod = jet.modifiers.new("churn", "DISPLACE")
    mod.texture = tex
    mod.texture_coords = "OBJECT"
    flow = link(bpy.data.objects.new("jet-flow", None))
    mod.texture_coords_object = flow
    mod.strength = 0.11
    # a sheath of spray: a thinner, wider, broken tube
    spray_me = me.copy()
    spray = link(bpy.data.objects.new("spray", spray_me))
    spray.scale = (1, 2.1, 2.1)
    smat, sdens = g["splash_material"]("spray")
    sdens.outputs[0].default_value = 0.45
    spray_me.materials.clear()
    spray_me.materials.append(smat)
    smod = spray.modifiers.new("churn", "DISPLACE")
    stex = bpy.data.textures.new("spray-noise", "CLOUDS")
    stex.noise_scale = 0.09
    smod.texture = stex
    smod.texture_coords = "OBJECT"
    smod.texture_coords_object = flow
    smod.strength = 0.12
    rnd = random.Random(5)
    out = np_.zeros((STREAM_ROWS * STREAM_H, STREAM_W, 4), dtype=np_.float32)
    x = np_.arange(STREAM_W) / (STREAM_W - 1)
    w = (1 - np_.abs(2 * x - 1))[None, :, None]  # 1 in the middle, 0 at the edges
    for f in range(STREAM_ROWS):
        flow.location = (f * 0.11, rnd.uniform(-0.5, 0.5), rnd.uniform(-0.5, 0.5))
        sc.render.filepath = f"{g['TMP']}/stream-{f:02d}.png"
        bpy.ops.render.render(write_still=True)
        a = g["kuwahara"](g["load_rgba"](sc.render.filepath), 2)
        # make it tile left to right: cross-fade with itself shifted by half, so both edges hold the same water
        a = a * w + np_.roll(a, STREAM_W // 2, 1) * (1 - w)
        out[f * STREAM_H : (f + 1) * STREAM_H] = a
    return save_png(out, "fx-water-stream")


def material(name, hexc, emit, alpha=1.0, rough=0.2):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*g["srgb"](hexc), 1)
    b.inputs["Emission Color"].default_value = (*g["srgb"](hexc), 1)
    b.inputs["Emission Strength"].default_value = emit
    b.inputs["Roughness"].default_value = rough
    b.inputs["Alpha"].default_value = alpha
    if alpha < 1 and hasattr(m, "surface_render_method"):
        m.surface_render_method = "BLENDED"
    return m


def export(name, bm, mats):
    """Writes the bmesh as <name>.raw.glb (one object in a collection named for it); returns its triangles."""
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    for m in mats:
        me.materials.append(m)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    col = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    lc = next(c for c in bpy.context.view_layer.layer_collection.children if c.name == name)
    bpy.context.view_layer.active_layer_collection = lc
    bpy.ops.export_scene.gltf(filepath=f"{g['OUT']}/{name}.raw.glb", export_format="GLB", use_active_collection=True, export_yup=True,
                              export_apply=True, export_animations=False, export_draco_mesh_compression_enable=False)
    me.calc_loop_triangles()
    return len(me.loop_triangles)


def tongues(bm, count, base_r, length, rad, mat_index, seed):
    """Swept cones streaming back (+Y) from a ball: flame tongues or spray."""
    for k in range(count):
        a = 2 * math.pi * k / count + seed
        base = Vector((math.cos(a) * base_r, 0.02, math.sin(a) * base_r))
        tip = Vector((math.cos(a) * base_r * 1.4, length + 0.05 * math.sin(3 * a), math.sin(a) * base_r * 1.4))
        rings = []
        for s in range(5):
            t = s / 4
            c = base.lerp(tip, t) + Vector((0, 0, 0.02 * math.sin(math.pi * t)))
            rr = rad * (1 - t) + 0.002
            rings.append([bm.verts.new(c + Vector((math.cos(b) * rr, 0, math.sin(b) * rr))) for b in (2 * math.pi * i / 6 for i in range(6))])
        for r0, r1 in zip(rings, rings[1:]):
            for i in range(6):
                bm.faces.new((r0[i], r0[(i + 1) % 6], r1[(i + 1) % 6], r1[i])).material_index = mat_index


def flask():
    g["clear_scene"]()
    bm = bmesh.new()
    glass = material("fx-flask-glass", "#bfe8d0", 0.2, alpha=0.45, rough=0.05)
    acid = material("fx-flask-acid", "#8cff4a", 2.2)
    cork = material("fx-flask-cork", "#8a5a34", 0.0, rough=0.9)
    # lathe profile (radius, height), bottom to top: round body, neck, lip
    prof = [(0.0, -0.08), (0.035, -0.077), (0.058, -0.06), (0.066, -0.035), (0.06, -0.01), (0.04, 0.012), (0.02, 0.03), (0.018, 0.06), (0.024, 0.066)]
    seg = 12

    def lathe(profile, idx, cap_top=False):
        rings = [[bm.verts.new((rr * math.cos(2 * math.pi * i / seg), rr * math.sin(2 * math.pi * i / seg), z)) for i in range(seg)] for rr, z in profile]
        for r0, r1 in zip(rings, rings[1:]):
            for i in range(seg):
                bm.faces.new((r0[i], r0[(i + 1) % seg], r1[(i + 1) % seg], r1[i])).material_index = idx
        if cap_top:
            bm.faces.new(rings[-1]).material_index = idx
        return rings

    lathe(prof, 0)
    # the glowing acid inside, filling the body (slightly inset so it reads through the glass)
    lathe([(0.0, -0.072), (0.03, -0.07), (0.05, -0.055), (0.057, -0.035), (0.052, -0.012), (0.04, 0.0)], 1, cap_top=True)
    lathe([(0.016, 0.05), (0.02, 0.07), (0.021, 0.09), (0.0, 0.092)], 2)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    # Blender is Z-up; the flask stands along +Z with its origin at its centre (it tumbles in flight)
    return export("fx-flask", bm, [glass, acid, cork])


STEPS_W = {"splash": splash, "stream": stream, "flask": flask}
ONLY_W = g.get("ONLY_W")
result = {k: fn() for k, fn in STEPS_W.items() if not ONLY_W or k in ONLY_W}
