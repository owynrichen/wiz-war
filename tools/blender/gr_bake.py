# Classic Grimoire models, stage 3: lighter veil, textures and export (wiz-war-420k.11; shapes approved by Owyn
# 2026-12-14). Run on source/gr-shapes.blend (gr_shapes.py).
#   edge-shadow   rebuilt lighter (Owyn: 4.1k triangles was too many): two curtains instead of three on a coarser grid,
#                 single-sided (no solidify, the material draws both faces), four low-sided tendrils, small wisps and
#                 a decimated mist pool. The ripple's finer detail moves into a painted RGBA texture: dark at the
#                 foot, smoky streaks rising, a violet glow along the top and alpha fading out through the swells.
#   item-grimoire-dagger, item-grimoire-shadowstone
#                 baked with detail_bake.py (a painted-shade map and a normal map over each flat colour), as the
#                 other items; the game names an expansion item's model item-<card id>.
# Exports export/models/<id>.raw.glb (each at the origin: the veil centred on its edge, the items in the item
# corner as modelled), renders review/art/grimoire/texture/ (and the old and new veil side by side), saves
# source/gr-textured.blend.
import math
import os
import random

import bmesh
import bpy
from mathutils import Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
OUT = f"{SHARE}/review/art/grimoire/texture"
X = {"edge-shadow": -1.3, "item-dagger": 0.3, "item-shadowstone": 1.3}
MODEL_ID = {"edge-shadow": "edge-shadow", "item-dagger": "item-grimoire-dagger", "item-shadowstone": "item-grimoire-shadowstone"}


def srgb(h):
    h = h.lstrip("#")
    return [(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4) for c in (int(h[i : i + 2], 16) / 255 for i in (0, 2, 4))]


def active():
    return bpy.context.view_layer.objects.active


def tris(col):
    dg = bpy.context.evaluated_depsgraph_get()
    return sum(len(p.vertices) - 2 for o in col.objects if o.type in ("MESH", "CURVE") for p in o.evaluated_get(dg).to_mesh().polygons)


# ---------------------------------------------------------------------------------------------- the lighter veil
def veil_image(name, w=128, h=256):
    """The veil's paint: dark smoke at the foot rising in streaks, a violet glow along the top, alpha fading out in
    the top swells and at the very ends (RGBA, v = height)."""
    rnd = random.Random(11)
    streak = [rnd.uniform(0, 1) for _ in range(w)]
    for _ in range(3):  # soften the streak noise sideways
        streak = [(streak[i - 1] + streak[i] * 2 + streak[(i + 1) % w]) / 4 for i in range(w)]
    img = bpy.data.images.new(name, w, h, alpha=True)
    px = []
    # the image is sRGB: its pixels take the hex values as they are, not linearised
    raw = lambda h: [int(h.lstrip("#")[i : i + 2], 16) / 255 for i in (0, 2, 4)]  # noqa: E731
    dark, mid, rim = raw("#140b1e"), raw("#3a1f58"), raw("#9a5cf0")
    for j in range(h):
        v = j / (h - 1)
        for i in range(w):
            u = i / (w - 1)
            s = streak[i]
            k = min(1.0, max(0.0, (v - 0.35) / 0.5)) * (0.6 + 0.4 * s)  # how much the mid violet shows, rising
            c = [dark[n] * (1 - k) + mid[n] * k for n in range(3)]
            g = max(0.0, (v - 0.78) / 0.22) ** 1.5  # the violet glow along the top
            c = [c[n] * (1 - g) + rim[n] * g for n in range(3)]
            a = 0.92 - 0.25 * v * (1 - s)  # thinner smoke higher up, in streaks
            a *= min(1.0, (1.0 - v) / 0.12) ** 0.7  # fading out through the top swells
            a *= min(1.0, u / 0.06, (1 - u) / 0.06)  # and at the very ends
            px += [*c, max(0.0, a)]
    img.pixels = px
    img.filepath_raw = f"{SHARE}/source/{name}.png"
    img.file_format = "PNG"
    img.save()
    img.pack()
    return img


def veil_material():
    m = bpy.data.materials.new("shadow-veil")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = veil_image("edge-shadow-paint")
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], b.inputs["Alpha"])
    nt.links.new(tex.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 0.6
    b.inputs["Roughness"].default_value = 0.9
    for a, val in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND"), ("use_backface_culling", False)):
        try:
            setattr(m, a, val)
        except Exception:
            pass
    return m


def rebuild_veil():
    col = bpy.data.collections["edge-shadow"]
    keep_x = X["edge-shadow"]
    for o in list(col.objects):
        bpy.data.objects.remove(o)
    m = veil_material()
    rim = bpy.data.materials.get("shadow-rim")
    for layer, (dy, hgt, phase) in enumerate(((0.025, 0.44, 0.0), (-0.02, 0.38, 1.6))):
        bpy.ops.mesh.primitive_grid_add(x_subdivisions=20, y_subdivisions=5, size=1.0, location=(keep_x, dy, hgt / 2), rotation=(math.radians(90), 0, 0))
        v = active()
        for c in list(v.users_collection):
            c.objects.unlink(v)
        col.objects.link(v)
        v.name = "veil"
        v.data.materials.append(m)
        v.scale = (1.1 - layer * 0.05, hgt, 1)
        bpy.ops.object.transform_apply(scale=True, rotation=True)
        for p in v.data.vertices:
            u = (p.co.x + 0.55) / 1.1
            h = (p.co.z - 0) / (hgt / 2)
            p.co.y += 0.03 * math.sin(u * 5 * math.pi + phase) * (0.4 + 0.6 * (h + 1) / 2)
            if h > 0.4:
                p.co.z += 0.04 * (0.5 + 0.5 * math.sin(u * (5 + layer) * math.pi + phase)) ** 2 * (h - 0.4) / 0.6
        for poly in v.data.polygons:
            poly.use_smooth = True
    rnd = random.Random(3)
    for i in range(4):  # four low-sided tendrils curling up off the top, a wisp at each tip
        u = -0.4 + i * 0.27 + rnd.uniform(-0.04, 0.04)
        z0 = 0.42
        pts = [(keep_x + u, 0.0, z0), (keep_x + u + 0.03, -0.02, z0 + 0.06), (keep_x + u, -0.03, z0 + 0.12), (keep_x + u - 0.04, -0.01, z0 + 0.15)]
        cu = bpy.data.curves.new("tendril", "CURVE")
        cu.dimensions, cu.bevel_depth, cu.bevel_resolution, cu.resolution_u = "3D", 1.0, 0, 4
        sp = cu.splines.new("NURBS")
        sp.points.add(len(pts) - 1)
        for k, (p, cp) in enumerate(zip(pts, sp.points)):
            cp.co = (*p, 1.0)
            cp.radius = 0.011 - 0.008 * k / (len(pts) - 1)
        sp.use_endpoint_u, sp.order_u = True, 4
        ob = bpy.data.objects.new("tendril", cu)
        col.objects.link(ob)
        ob.data.materials.append(bpy.data.materials.get("shadow-core"))
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.011, location=pts[-1])
        w = active()
        for c in list(w.users_collection):
            c.objects.unlink(w)
        col.objects.link(w)
        w.name = "wisp"
        w.data.materials.append(rim)
    # the mist pool: a low lumpy disc, decimated
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=6, radius=1, location=(keep_x, 0, 0.0))
    p = active()
    for c in list(p.users_collection):
        c.objects.unlink(p)
    col.objects.link(p)
    p.name = "pool"
    p.scale = (0.62, 0.15, 0.04)
    p.data.materials.append(bpy.data.materials.get("shadow-core"))
    d = p.modifiers.new("lumps", "DISPLACE")
    t = bpy.data.textures.new("pool-noise2", "CLOUDS")
    t.noise_scale = 0.12
    d.texture, d.strength = t, 0.4
    p.modifiers.new("less", "DECIMATE").ratio = 0.5
    # curves and modifiers become plain meshes for the export
    for o in list(col.objects):
        for x in bpy.context.view_layer.objects:
            x.select_set(False)
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.convert(target="MESH")
    return col


# ---------------------------------------------------------------------------------------------- items
DETAIL = {
    "dagger-steel": ("noise", (90, 90, 90), 0.15, 0.08),
    "dagger-brass": ("voronoi", 45, 0.25, 0.12),
    "dagger-grip": ("wave", ("X", 40, 2), 0.45, 0.22),
    "shadowstone": ("voronoi", 30, 0.35, 0.14),
    "shadowstone-groove": ("noise", (60, 60, 60), 0.2, 0.08),
}
FLAT = {"dagger-gem", "shadowstone-glow"}


def bake_item(name):
    col = bpy.data.collections[name]
    mats = {m.name: m for o in col.objects if o.type == "MESH" for m in o.data.materials if m}
    for m in mats.values():
        m["flat"] = list(m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value)
    g = {"SHARE": SHARE, "COLLECTION": name, "PREFIX": MODEL_ID[name], "SIZE": 256, "FLAT": {n for n in mats if n in FLAT},
         "DETAIL": {n: DETAIL.get(n, ("noise", (50, 50, 50), 0.2, 0.08)) for n in mats if n not in FLAT}, "AO_DISTANCE": 0.01, "AO_FLOOR": 0.6}
    exec(open(f"{SHARE}/scripts/detail_bake.py").read(), g)
    return g["result"]


def export(name):
    col = bpy.data.collections[name]
    x = X[name]
    roots = [o for o in col.objects if o.parent is None]
    for o in roots:
        o.location.x -= x
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        o.select_set(o.name in col.objects)
    path = f"{SHARE}/export/models/{MODEL_ID[name]}.raw.glb"
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
                              export_animations=False, export_draco_mesh_compression_enable=False)
    for o in roots:
        o.location.x += x
    return path


# ---------------------------------------------------------------------------------------------- run
sc = bpy.context.scene
cam = bpy.data.objects["cam"]


def shot(path, loc, aim, lens=50, res=(800, 800)):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sc.render.resolution_x, sc.render.resolution_y = res
    cam.data.lens = lens
    cam.location = loc
    cam.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = path
    bpy.ops.render.render(write_still=True)


def views(name, tag):
    aim = {"edge-shadow": (-1.3, 0.3, 0.22), "item-dagger": (0.13, -0.05, 0.02), "item-shadowstone": (1.1, -0.05, 0.04)}[name]
    dist = {"edge-shadow": 2.0, "item-dagger": 1.0, "item-shadowstone": 0.9}[name]
    for v, az, el, f in (("front", 0, 15, 1.0), ("34", 40, 30, 1.0), ("close", 25, 20, 0.5)):
        a, e = math.radians(az), math.radians(el)
        loc = Vector(aim) + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * dist * f
        shot(f"{OUT}/{name}-{v}{tag}.png", loc, aim, 50 if name == "edge-shadow" else 60)


result = {"before": tris(bpy.data.collections["edge-shadow"])}
views("edge-shadow", "-before")
rebuild_veil()
result["after"] = tris(bpy.data.collections["edge-shadow"])
for n in ("item-dagger", "item-shadowstone"):
    result[n] = {"bake": bake_item(n), "tris": tris(bpy.data.collections[n])}
for n in X:
    views(n, "")
    result[f"export:{n}"] = export(n)
bpy.ops.wm.save_as_mainfile(filepath=f"{SHARE}/source/gr-textured.blend")
