# Detail bake (wiz-war-8ew.22, .5.1): a shared UV atlas and two maps for a kit model's parts, so fine detail
# (grain, folds, strands, hammering, engraving, weave) comes from textures rather than geometry.
# Driven by settings in the caller's globals; see wizard_bake.py and treasure_bake.py:
#   COLLECTION  the model's collection
#   PREFIX      image names: <PREFIX>-shade, <PREFIX>-normal
#   SIZE        map size (default 1024)
#   FLAT        materials left flat (glossy or glowing, nothing to paint)
#   DETAIL      material -> (kind, size, bump strength, shade contrast); kinds below
#   AO_DISTANCE how far the baked occlusion reaches (default 0.04)
#   AO_FLOOR    the darkest the occlusion may make a surface (default 0.45)
#   PACK_MARGIN, PACK_SHAPE  island packing (defaults 0.008 and Blender's default shape)
# Maps:
#   <PREFIX>-shade  - greyscale painted shading (ambient occlusion within each part, plus the detail's hollows),
#                     multiplied over each material's flat colour. Greyscale so "team" still tints.
#   <PREFIX>-normal - tangent-space normals for the detail.
# AO is local to each part (kit parts are swapped, so one must never shadow another).
# Each material needs its flat colour in m["flat"] (the model scripts set it).
#
# Detail kinds (object space, 1 unit = 1 board square):
#   "folds"   (count)                 stripes round the Z axis, wobbled: hanging cloth folds, or strands
#   "noise"   ((sx, sy, sz))          noise with that mapping scale: leather, stone, paint
#   "voronoi" (scale)                 cells: hammered metal, engraved gold, chiselled stone
#   "wave"    ((axis, scale, warp))   bands across an axis, warped by noise: wood grain, rope twist
#   "weave"   (scale)                 a fine criss-cross: sack cloth
import math

import bmesh
import bpy

g = globals()
SHARE = g.get("SHARE", "Y:/wiz-war-art")
COLLECTION = g["COLLECTION"]
PREFIX = g.get("PREFIX", COLLECTION)
SIZE = g.get("SIZE", 1024)
FLAT = set(g.get("FLAT", ()))
DETAIL = g["DETAIL"]
AO_DISTANCE = g.get("AO_DISTANCE", 0.04)
AO_FLOOR = g.get("AO_FLOOR", 0.45)
PACK_MARGIN = g.get("PACK_MARGIN", 0.008)
PACK_SHAPE = g.get("PACK_SHAPE")  # e.g. "CONCAVE": a tighter pack for kits of many small islands

col = bpy.data.collections[COLLECTION]
rig = next((o for o in col.objects if o.type == "ARMATURE"), None)
parts = [o for o in col.objects if o.type == "MESH"]
view = next(a for a in bpy.context.screen.areas if a.type == "VIEW_3D")
region = next(r for r in view.regions if r.type == "WINDOW")

# ---- one UV atlas over every part
if bpy.context.object and bpy.context.object.mode != "OBJECT":
    bpy.ops.object.mode_set(mode="OBJECT")
for o in parts:
    o.hide_set(False)
    o.hide_viewport = False
    me = o.data
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name="UVMap")
with bpy.context.temp_override(area=view, region=region):
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.mode_set(mode="EDIT")
    # only faces that get baked detail take room in the atlas: flat ones (glow, gems) collapse to one corner
    # texel, so the rest get more pixels each
    for o in parts:
        bm = bmesh.from_edit_mesh(o.data)
        uvl = bm.loops.layers.uv.verify()
        names = [m.name if m else "" for m in o.data.materials]
        for f in bm.faces:
            flat = names[f.material_index] in FLAT if f.material_index < len(names) else False
            f.select = not flat
            if flat:
                for l in f.loops:
                    l[uvl].uv = (0.001, 0.001)
        bmesh.update_edit_mesh(o.data)
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.002, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    # room for the bake margin, so islands don't bleed
    bpy.ops.uv.pack_islands(margin=PACK_MARGIN, rotate=True, **({"shape_method": PACK_SHAPE} if PACK_SHAPE else {}))
    bpy.ops.object.mode_set(mode="OBJECT")


def texel_density():
    """Atlas pixels per unit of surface (one board square), over the baked faces: tune detail sizes to it."""
    world = uv = 0.0
    for o in parts:
        me = o.data
        names = [m.name if m else "" for m in me.materials]
        layer = me.uv_layers.active.data
        for poly in me.polygons:
            if names[poly.material_index] in FLAT:
                continue
            world += poly.area
            pts = [layer[i].uv for i in poly.loop_indices]
            uv += abs(sum(pts[i].x * pts[i - 1].y - pts[i - 1].x * pts[i].y for i in range(len(pts)))) / 2
    return round(SIZE * math.sqrt(uv / world)) if world else 0


DENSITY = texel_density()


# ---- images: made fresh every run. Re-saving an image that's already packed into the .blend leaves the old
# packed copy in place, and the glTF exporter embeds that copy, pairing a stale texture with the new UV layout.
def image(name, colour, data):
    img = bpy.data.images.get(name)
    if img:
        bpy.data.images.remove(img)
    img = bpy.data.images.new(name, SIZE, SIZE, alpha=False)
    img.colorspace_settings.name = "Non-Color" if data else "sRGB"
    img.generated_color = colour
    # start from the neutral colour everywhere (the bake doesn't clear, see below)
    img.pixels.foreach_set(list(colour) * (SIZE * SIZE))
    return img


shade = image(f"{PREFIX}-shade", (1, 1, 1, 1), False)
normal = image(f"{PREFIX}-normal", (0.5, 0.5, 1, 1), True)


# ---- material trees: rebuilt from the flat colour each run
def detail_nodes(nt, kind, size):
    """A 0..1 height for the detail kind (see the header). Returns the output socket."""
    n, ln = nt.nodes, nt.links.new
    tc = n.new("ShaderNodeTexCoord")

    def op(kind_, a, b=None):
        m = n.new("ShaderNodeMath")
        m.operation = kind_
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                m.inputs[i].default_value = v
            else:
                ln(v, m.inputs[i])
        return m.outputs["Value"]

    def noise(scale, detail=4.0, vec=None):
        nz = n.new("ShaderNodeTexNoise")
        nz.inputs["Detail"].default_value = detail
        nz.inputs["Roughness"].default_value = 0.55
        nz.inputs["Scale"].default_value = scale
        ln(vec or tc.outputs["Object"], nz.inputs["Vector"])
        return nz.outputs["Fac"]

    if kind == "noise":
        mp = n.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = size
        ln(tc.outputs["Object"], mp.inputs["Vector"])
        return noise(1.0, vec=mp.outputs["Vector"])
    if kind == "voronoi":
        vo = n.new("ShaderNodeTexVoronoi")
        vo.feature = "F1"
        vo.inputs["Scale"].default_value = size
        ln(tc.outputs["Object"], vo.inputs["Vector"])
        # shallow dents with sharp ridges between them
        return op("POWER", vo.outputs["Distance"], 0.6)
    if kind == "wave":
        axis, scale, warp = size
        wv = n.new("ShaderNodeTexWave")
        wv.wave_type = "BANDS"
        wv.bands_direction = axis
        wv.inputs["Scale"].default_value = scale
        wv.inputs["Distortion"].default_value = warp
        wv.inputs["Detail"].default_value = 3.0
        ln(tc.outputs["Object"], wv.inputs["Vector"])
        return wv.outputs["Fac"]
    if kind == "weave":
        # threads over and under: the product of two crossing sine waves, a little noise for irregular yarn
        sp = n.new("ShaderNodeSeparateXYZ")
        ln(tc.outputs["Object"], sp.inputs["Vector"])
        a = op("SINE", op("MULTIPLY", op("ADD", sp.outputs["X"], sp.outputs["Z"]), size))
        b = op("SINE", op("MULTIPLY", op("ADD", sp.outputs["Y"], sp.outputs["Z"]), size))
        return op("ADD", op("MULTIPLY", op("ADD", op("MULTIPLY", a, b), noise(40.0, 2.0)), 0.4), 0.3)
    # folds: sin(angle round Z * count * 2pi + wobble), the angle from a radial gradient (0..1)
    gr = n.new("ShaderNodeTexGradient")
    gr.gradient_type = "RADIAL"
    ln(tc.outputs["Object"], gr.inputs["Vector"])
    phase = op("ADD", op("MULTIPLY", gr.outputs["Fac"], size * 2 * math.pi), op("MULTIPLY", noise(9.0), 4.0 if size >= 50 else 1.2))
    return op("ADD", op("MULTIPLY", op("SINE", phase), 0.5), 0.5)


mats = {m.name: m for o in parts for m in o.data.materials if m}
for name, m in mats.items():
    nt = m.node_tree
    flat = tuple(m.get("flat", m.diffuse_color))
    for nd in list(nt.nodes):
        if nd.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL"):
            nt.nodes.remove(nd)
    bsdf = nt.nodes["Principled BSDF"]
    out = next(nd for nd in nt.nodes if nd.type == "OUTPUT_MATERIAL")
    bsdf.inputs["Base Color"].default_value = flat
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    m["bake"] = name not in FLAT
    ti = nt.nodes.new("ShaderNodeTexImage")
    ti.name = "shade"
    ti.image = shade
    tn = nt.nodes.new("ShaderNodeTexImage")
    tn.name = "normal"
    tn.image = normal
    if name in FLAT:
        continue
    kind, size, strength, contrast = DETAIL.get(name, ("noise", (50, 50, 50), 0.2, 0.08))
    height = detail_nodes(nt, kind, size)
    bump = nt.nodes.new("ShaderNodeBump")
    bump.name = "bump"
    bump.inputs["Strength"].default_value = strength
    bump.inputs["Distance"].default_value = 0.025 if kind == "folds" and size < 50 else 0.01  # broad folds go deeper
    nt.links.new(height, bump.inputs["Height"])
    # shade = AO (this part only), darkened in the detail's hollows
    ao = nt.nodes.new("ShaderNodeAmbientOcclusion")
    ao.only_local = True
    ao.samples = 16
    ao.inputs["Distance"].default_value = AO_DISTANCE
    lift = nt.nodes.new("ShaderNodeMapRange")  # AO 0..1 -> AO_FLOOR..1, so hollows read but never go black
    lift.inputs["To Min"].default_value = AO_FLOOR
    nt.links.new(ao.outputs["AO"], lift.inputs["Value"])
    dv = nt.nodes.new("ShaderNodeMapRange")  # detail 0.3..0.7 -> (1 - contrast)..1
    dv.inputs["From Min"].default_value = 0.3
    dv.inputs["From Max"].default_value = 0.7
    dv.inputs["To Min"].default_value = 1 - contrast
    nt.links.new(height, dv.inputs["Value"])
    mul = nt.nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    mul.use_clamp = True
    nt.links.new(lift.outputs["Result"], mul.inputs[0])
    nt.links.new(dv.outputs["Result"], mul.inputs[1])
    em = nt.nodes.new("ShaderNodeEmission")
    em.name = "shade-emit"
    nt.links.new(mul.outputs["Value"], em.inputs["Color"])

# ---- bake (rest pose, Cycles)
scene = bpy.context.scene
engine, pose = scene.render.engine, rig.data.pose_position if rig else None
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 64
if rig:
    rig.data.pose_position = "REST"
bake = scene.render.bake
bake.margin = 4
# the images start neutral (white shade, flat normal) and aren't cleared to black, so the space between
# islands bleeds nothing dark into their edges or the distant mipmaps
bake.use_clear = False
bake.use_selected_to_active = False


def run(kind, node_name, wire):
    for m in mats.values():
        nt = m.node_tree
        out = next(nd for nd in nt.nodes if nd.type == "OUTPUT_MATERIAL")
        bsdf = nt.nodes["Principled BSDF"]
        wire(m, nt, out, bsdf)
        nt.nodes.active = nt.nodes[node_name]
    with bpy.context.temp_override(area=view, region=region):
        bpy.ops.object.select_all(action="DESELECT")
        for o in parts:
            o.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        if kind == "NORMAL":
            bpy.ops.object.bake(type="NORMAL", normal_space="TANGENT", uv_layer="UVMap")
        else:
            bpy.ops.object.bake(type="EMIT", uv_layer="UVMap")


def wire_shade(m, nt, out, bsdf):
    if m["bake"]:
        nt.links.new(nt.nodes["shade-emit"].outputs["Emission"], out.inputs["Surface"])


def wire_normal(m, nt, out, bsdf):
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    if m["bake"]:
        nt.links.new(nt.nodes["bump"].outputs["Normal"], bsdf.inputs["Normal"])


run("EMIT", "shade", wire_shade)
run("NORMAL", "normal", wire_normal)
scene.render.engine = engine
if rig:
    rig.data.pose_position = pose

# ---- final, exportable trees: flat colour x shade map, normal map; procedural nodes removed
for name, m in mats.items():
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    out = next(nd for nd in nt.nodes if nd.type == "OUTPUT_MATERIAL")
    keep = {"Principled BSDF", out.name} | ({"shade", "normal"} if m["bake"] else set())
    for nd in list(nt.nodes):
        if nd.name not in keep:
            nt.nodes.remove(nd)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    if not m["bake"]:
        continue
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = "MULTIPLY"
    mix.inputs["Factor"].default_value = 1.0
    # ShaderNodeMix sockets share names across data types; the colour ones are A=6, B=7, Result=2
    mix.inputs[6].default_value = tuple(m["flat"])
    nt.links.new(nt.nodes["shade"].outputs["Color"], mix.inputs[7])
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    nm = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(nt.nodes["normal"].outputs["Color"], nm.inputs["Color"])
    nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])

for img in (shade, normal):
    img.filepath_raw = f"{SHARE}/source/{img.name}.png"
    img.file_format = "PNG"
    img.save()
    img.pack()

result = {"parts": len(parts), "materials": len(mats), "baked": [n for n, m in mats.items() if m["bake"]], "px_per_unit": DENSITY}
