# Fire effects (specs/003-special-effects; wiz-war-txh.1): painted flipbooks and the fireball's core.
# Run inside Blender (it renders, so run it from a timer job, see the session notes). Deterministic.
#
# Outputs (shared folder, export/fx/):
#   fx-fire-burst.png  4 x 4 frames, 256 px each: a ball of flame bursting outward and burning away. Drawn
#                      additively by the client (black = nothing), so it is premultiplied light on black.
#   fx-smoke-puff.png  4 x 4 frames: a lit puff of smoke billowing out and thinning away. Drawn with normal
#                      alpha blending (straight alpha).
#   fx-fireball.raw.glb  the fireball's core: a molten, lumpy ball with flame tongues streaming back. Faces
#                      -Y (glTF +Z) in its direction of travel; origin at its centre; about 0.3 squares across.
# Frames are read left to right, top to bottom. The painted look comes from a Kuwahara (oil paint) filter run
# over each rendered frame, which flattens the render into brush-like patches of colour.
import math
import os

import bmesh
import bpy
import numpy as np
from mathutils import Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
OUT = f"{SHARE}/export/fx"
TMP = f"{SHARE}/review/fx-frames"
FRAMES = 16
CELL = 256
os.makedirs(OUT, exist_ok=True)
os.makedirs(TMP, exist_ok=True)


def srgb(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def clear_scene():
    for o in list(bpy.data.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    for coll in (bpy.data.meshes, bpy.data.materials, bpy.data.lights, bpy.data.cameras, bpy.data.textures):
        for d in list(coll):
            if d.users == 0:
                coll.remove(d)


def setup_render():
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    sc.render.resolution_x = sc.render.resolution_y = CELL
    sc.render.resolution_percentage = 100
    sc.render.film_transparent = True
    sc.render.image_settings.file_format = "PNG"
    sc.render.image_settings.color_mode = "RGBA"
    sc.view_settings.view_transform = "Standard"
    sc.view_settings.look = "None"
    sc.frame_start, sc.frame_end = 1, FRAMES
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 2.4
    cam.location = (0, -6, 0)
    cam.rotation_euler = (math.pi / 2, 0, 0)
    sc.collection.objects.link(cam)
    sc.camera = cam
    if sc.world is None:
        sc.world = bpy.data.worlds.new("world")
    sc.world.use_nodes = True
    bg = sc.world.node_tree.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.02, 0.02, 0.025, 1)
    bg.inputs["Strength"].default_value = 1.0
    return sc


def noisy_blob(name, centre, radius, seed):
    """A lumpy ball whose surface churns over the animation (displacement by moving noise)."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=radius)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    ob.location = centre
    bpy.context.scene.collection.objects.link(ob)
    tex = bpy.data.textures.new(f"{name}-noise", "CLOUDS")
    tex.noise_scale = 0.22
    tex.noise_depth = 3
    mod = ob.modifiers.new("churn", "DISPLACE")
    mod.texture = tex
    mod.texture_coords = "OBJECT"
    empty = bpy.data.objects.new(f"{name}-flow", None)
    bpy.context.scene.collection.objects.link(empty)
    mod.texture_coords_object = empty
    mod.strength = radius * 1.1
    mod.mid_level = 0.5
    # the noise flows upward and turns, so the surface boils
    empty.location = (seed * 1.7, seed * 0.9, 0)
    empty.keyframe_insert("location", frame=1)
    empty.location = (seed * 1.7 + 0.3, seed * 0.9 - 0.2, -1.4)
    empty.keyframe_insert("location", frame=FRAMES)
    return ob


def flame_material(name, core, rim, strength):
    """Emission that is hottest where the surface faces the camera and fades to transparent at the edges; a
    'heat' value (keyframed on the node) cools it from white-gold to deep red and fades it out."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.45
    heat = nt.nodes.new("ShaderNodeValue")
    heat.name = "heat"
    mul = nt.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    inv = nt.nodes.new("ShaderNodeMath")
    inv.operation = "SUBTRACT"
    inv.inputs[0].default_value = 1.0
    nt.links.new(lw.outputs["Facing"], inv.inputs[1])
    # moving noise streaks the flame: hotter tongues and cooler gaps, drifting over the animation
    tc = nt.nodes.new("ShaderNodeTexCoord")
    nz = nt.nodes.new("ShaderNodeTexNoise")
    nz.name = "streaks"
    nz.noise_dimensions = "4D"
    nz.inputs["Scale"].default_value = 2.6
    nz.inputs["Detail"].default_value = 4.0
    nz.inputs["Roughness"].default_value = 0.6
    nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
    streak = nt.nodes.new("ShaderNodeMapRange")
    streak.inputs["From Min"].default_value = 0.3
    streak.inputs["From Max"].default_value = 0.7
    streak.inputs["To Min"].default_value = 0.45
    streak.inputs["To Max"].default_value = 1.25
    nt.links.new(nz.outputs["Fac"], streak.inputs["Value"])
    mul2 = nt.nodes.new("ShaderNodeMath")
    mul2.operation = "MULTIPLY"
    nt.links.new(inv.outputs[0], mul2.inputs[0])
    nt.links.new(streak.outputs["Result"], mul2.inputs[1])
    nt.links.new(mul2.outputs[0], mul.inputs[0])
    nt.links.new(heat.outputs[0], mul.inputs[1])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = 0.0, (*srgb("#2a0401"), 1)
    els[1].position, els[1].color = 1.0, (*srgb(core), 1)
    for pos, hexc in ((0.25, "#9e1a06"), (0.5, rim), (0.75, "#ffc23a")):
        els.new(pos).color = (*srgb(hexc), 1)
    nt.links.new(mul.outputs[0], ramp.inputs["Fac"])
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = strength
    nt.links.new(ramp.outputs["Color"], em.inputs["Color"])
    tr = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    alpha = nt.nodes.new("ShaderNodeMath")
    alpha.operation = "POWER"
    alpha.inputs[1].default_value = 0.8
    nt.links.new(mul.outputs[0], alpha.inputs[0])
    nt.links.new(alpha.outputs[0], mix.inputs["Fac"])
    nt.links.new(tr.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    if hasattr(m, "surface_render_method"):
        m.surface_render_method = "BLENDED"
    return m, heat, nz


def smoke_material(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*srgb("#8b8178"), 1)
    b.inputs["Roughness"].default_value = 1.0
    lw = nt.nodes.new("ShaderNodeLayerWeight")
    lw.inputs["Blend"].default_value = 0.5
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


def key_value(node, frames_values):
    for f, v in frames_values:
        node.outputs[0].default_value = v
        node.outputs[0].keyframe_insert("default_value", frame=f)


def key_scale(ob, frames_values):
    for f, v in frames_values:
        ob.scale = (v, v, v)
        ob.keyframe_insert("scale", frame=f)


def render_frames(prefix):
    sc = bpy.context.scene
    paths = []
    for f in range(1, FRAMES + 1):
        sc.frame_set(f)
        sc.render.filepath = f"{TMP}/{prefix}-{f:02d}.png"
        bpy.ops.render.render(write_still=True)
        paths.append(sc.render.filepath)
    return paths


# --------------------------------------------------------------------------------------- painting


def box(a, r):
    """Mean of a over a (2r+1)^2 window (edges clamped), via summed-area tables."""
    p = np.pad(a, ((r + 1, r), (r + 1, r)) + ((0, 0),) * (a.ndim - 2), mode="edge")
    s = p.cumsum(0).cumsum(1)
    k = 2 * r + 1
    return (s[k:, k:] - s[:-k, k:] - s[k:, :-k] + s[:-k, :-k]) / (k * k)


def kuwahara(img, r):
    """Kuwahara filter on an RGBA float image: each pixel takes the mean colour of whichever of its four
    overlapping quadrants is most uniform, which turns detail into flat, brush-like patches."""
    h, w, _ = img.shape
    lum = img[..., :3].mean(-1)
    means = box(img, r)
    var = box(lum[..., None] ** 2, r)[..., 0] - box(lum[..., None], r)[..., 0] ** 2
    best = None
    best_var = None
    for dy in (-r, r):
        for dx in (-r, r):
            m = np.roll(np.roll(means, dy, 0), dx, 1)
            v = np.roll(np.roll(var, dy, 0), dx, 1)
            if best is None:
                best, best_var = m.copy(), v.copy()
            else:
                take = v < best_var
                best[take] = m[take]
                best_var[take] = v[take]
    return best


def load_rgba(path):
    im = bpy.data.images.load(path, check_existing=False)
    a = np.array(im.pixels[:], dtype=np.float32).reshape(im.size[1], im.size[0], 4)[::-1]  # top-down
    bpy.data.images.remove(im)
    return a


def sheet(paths, name, premultiply, radius, feather=True):
    cols = 4
    rows = (len(paths) + cols - 1) // cols
    out = np.zeros((rows * CELL, cols * CELL, 4), dtype=np.float32)
    for i, p in enumerate(paths):
        a = load_rgba(p)
        a = kuwahara(a, radius)
        # feather the silhouette so the sprite's edge melts into the board rather than reading as a cut-out
        if feather:  # (thin strokes such as lightning skip it: it would wash them out)
            a[..., 3] = box(box(a[..., 3:4], 3), 3)[..., 0]
        if premultiply:  # additive: light on black, alpha unused
            a[..., :3] *= a[..., 3:4]
            a[..., 3] = 1.0
        r, c = divmod(i, cols)
        out[r * CELL : (r + 1) * CELL, c * CELL : (c + 1) * CELL] = a
    im = bpy.data.images.new(name, cols * CELL, rows * CELL, alpha=True)
    im.pixels.foreach_set(np.ascontiguousarray(out[::-1]).ravel())
    im.filepath_raw = f"{OUT}/{name}.png"
    im.file_format = "PNG"
    im.save()
    bpy.data.images.remove(im)
    return f"{OUT}/{name}.png"


# --------------------------------------------------------------------------------------- the effects


def fire_burst():
    clear_scene()
    setup_render()
    mats = [flame_material(f"flame-{k}", "#fff6d8", "#ff7a14", 1.6) for k in range(3)]
    lumps = [((0, 0, 0), 0.5), ((0.35, 0.1, 0.25), 0.36), ((-0.3, 0.05, 0.3), 0.34), ((0.1, -0.1, -0.3), 0.32), ((-0.2, 0, -0.25), 0.3),
             ((0.05, 0.05, 0.5), 0.26), ((0.42, 0, -0.1), 0.24), ((-0.45, 0, 0.0), 0.24)]
    for k, (c, r) in enumerate(lumps):
        ob = noisy_blob(f"burst-{k}", c, r, k + 1)
        mat, heat, streaks = mats[k % 3]
        ob.data.materials.append(mat)
        # bursts out fast, then keeps swelling slowly as it burns away and rises
        key_scale(ob, [(1, 0.15), (4, 0.9 + 0.05 * k), (10, 1.15), (FRAMES, 1.3)])
        ob.location = c
        ob.keyframe_insert("location", frame=1)
        ob.location = (c[0] * 1.6, c[1], c[2] * 1.4 + 0.35)
        ob.keyframe_insert("location", frame=FRAMES)
        key_value(heat, [(1, 1.25), (4, 1.05), (9, 0.75), (13, 0.45), (FRAMES, 0.0)])
        for f, w in ((1, 0.0 + k), (FRAMES, 1.8 + k)):
            streaks.inputs["W"].default_value = w
            streaks.inputs["W"].keyframe_insert("default_value", frame=f)
    return sheet(render_frames("burst"), "fx-fire-burst", premultiply=True, radius=4)


def smoke_puff():
    clear_scene()
    setup_render()
    sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
    sun.data.energy = 4.0
    sun.rotation_euler = (math.radians(50), math.radians(-30), math.radians(20))
    bpy.context.scene.collection.objects.link(sun)
    mat, dens = smoke_material("smoke")
    lumps = [((0, 0, 0), 0.45), ((0.3, 0.1, 0.2), 0.34), ((-0.28, 0.05, 0.22), 0.32), ((0.05, 0, 0.42), 0.28), ((0.35, 0, -0.15), 0.24), ((-0.32, 0, -0.12), 0.25)]
    for k, (c, r) in enumerate(lumps):
        ob = noisy_blob(f"smoke-{k}", c, r, k + 11)
        ob.data.materials.append(mat)
        key_scale(ob, [(1, 0.35), (6, 0.9), (FRAMES, 1.35)])
        ob.location = c
        ob.keyframe_insert("location", frame=1)
        ob.location = (c[0] * 1.5, c[1], c[2] + 0.4)
        ob.keyframe_insert("location", frame=FRAMES)
    key_value(dens, [(1, 0.0), (3, 0.95), (8, 0.85), (13, 0.4), (FRAMES, 0.0)])
    return sheet(render_frames("smoke"), "fx-smoke-puff", premultiply=False, radius=4)


def fireball_core():
    """The modelled core: a molten ball, with flame tongues streaming back (+Y) from its travel direction."""
    clear_scene()
    bm = bmesh.new()

    def mat_index(name, hexc, emit):
        m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
        m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*srgb(hexc), 1)
        b.inputs["Emission Color"].default_value = (*srgb(hexc), 1)
        b.inputs["Emission Strength"].default_value = emit
        b.inputs["Roughness"].default_value = 0.6
        return m

    core = mat_index("fx-fire-core", "#fff0b0", 5.0)
    outer = mat_index("fx-fire-outer", "#ff7a18", 3.0)
    r = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.1)
    for v in r["verts"]:
        n = v.co.normalized()
        k = 1 + 0.12 * math.sin(7 * n.x + 3) * math.sin(5 * n.z + 1) + 0.08 * math.sin(9 * n.y)
        v.co = n * 0.1 * k
    for f in bm.faces:
        f.material_index = 0
    # flame tongues: curved cones swept back from the ball
    for k in range(9):
        a = 2 * math.pi * k / 9
        base = Vector((math.cos(a) * 0.07, 0.02, math.sin(a) * 0.07))
        tip = Vector((math.cos(a) * 0.1, 0.22 + 0.06 * math.sin(3 * a), math.sin(a) * 0.1))
        rings = []
        for s in range(5):
            t = s / 4
            c = base.lerp(tip, t) + Vector((0, 0, 0.02 * math.sin(math.pi * t)))
            rad = 0.04 * (1 - t) + 0.002
            ring = [bm.verts.new(c + Vector((math.cos(b) * rad, 0, math.sin(b) * rad))) for b in (2 * math.pi * i / 6 for i in range(6))]
            rings.append(ring)
        for r0, r1 in zip(rings, rings[1:]):
            for i in range(6):
                f = bm.faces.new((r0[i], r0[(i + 1) % 6], r1[(i + 1) % 6], r1[i]))
                f.material_index = 1
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new("fx-fireball")
    me.materials.append(core)
    me.materials.append(outer)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    col = bpy.data.collections.get("fx-fireball") or bpy.data.collections.new("fx-fireball")
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    ob = bpy.data.objects.new("fx-fireball", me)
    col.objects.link(ob)
    lc = next(c for c in bpy.context.view_layer.layer_collection.children if c.name == "fx-fireball")
    bpy.context.view_layer.active_layer_collection = lc
    bpy.ops.export_scene.gltf(filepath=f"{OUT}/fx-fireball.raw.glb", export_format="GLB", use_active_collection=True, export_yup=True,
                              export_apply=True, export_animations=False, export_draco_mesh_compression_enable=False)
    me.calc_loop_triangles()
    return len(me.loop_triangles)


STEPS = {"burst": fire_burst, "smoke": smoke_puff, "core": fireball_core}
ONLY = globals().get("ONLY")
result = {k: fn() for k, fn in STEPS.items() if not ONLY or k in ONLY}
