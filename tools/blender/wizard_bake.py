# Wizard kit detail bake (wiz-war-8ew.22). Run after wizard.py, which rebuilds the meshes and drops their UVs:
#   exec(open("<share>/scripts/wizard_bake.py").read(), g)
#
# All kit parts share one UV atlas and two 1024² maps:
#   wizard-shade  - greyscale painted shading (ambient occlusion within each part, plus cloth, strand and
#                   grain detail), multiplied over each material's flat colour. Greyscale so "team" still tints.
#   wizard-normal - tangent-space normals for cloth folds, beard and hair strands, wood grain and leather.
# AO is local to each part (parts are swapped, so one must never shadow another).
import math

import bpy

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
SIZE = 1024
FLAT = {"eye", "orb", "flame"}  # left flat: glossy or glowing, nothing to paint
# material: (kind, size, bump strength, shade contrast). kind "folds": `size` vertical stripes around the
# body's axis, wobbled by noise - hanging cloth folds, or (many) beard and hair strands. kind "noise":
# object-space noise with mapping scale `size` (x, y, z) - grain, leather, stone. 1 unit = 1 board square.
DETAIL = {
    "robe": ("folds", 11, 1.0, 0.35),
    "cloth-dark": ("folds", 11, 1.0, 0.35),
    "team": ("folds", 11, 0.6, 0.18),
    "beard": ("folds", 110, 0.9, 0.3),
    "hair": ("folds", 110, 0.9, 0.3),
    "wood": ("noise", (300, 300, 18), 0.6, 0.25),
    "leather": ("noise", (120, 120, 120), 0.3, 0.12),
    "page": ("noise", (400, 400, 400), 0.15, 0.06),
    "stone": ("noise", (60, 60, 60), 0.4, 0.15),
    "earth": ("noise", (90, 90, 90), 0.5, 0.2),
    "grass": ("noise", (200, 200, 20), 0.3, 0.12),
    "mushroom": ("noise", (80, 80, 80), 0.15, 0.06),
    "skin": ("noise", (40, 40, 40), 0.05, 0.03),
    "gold": ("noise", (150, 150, 150), 0.1, 0.05),
}

col = bpy.data.collections["wizard"]
rig = next(o for o in col.objects if o.type == "ARMATURE")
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
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.002, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.pack_islands(margin=0.003, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")


# ---- images
def image(name, colour, data):
    img = bpy.data.images.get(name)
    if img and tuple(img.size) != (SIZE, SIZE):
        bpy.data.images.remove(img)
        img = None
    img = img or bpy.data.images.new(name, SIZE, SIZE, alpha=False)
    img.colorspace_settings.name = "Non-Color" if data else "sRGB"
    img.generated_color = colour
    img.source = "GENERATED"
    return img


shade = image("wizard-shade", (1, 1, 1, 1), False)
normal = image("wizard-normal", (0.5, 0.5, 1, 1), True)


# ---- material trees: rebuilt from the flat colour each run
def detail_nodes(nt, kind, size):
    """A 0..1 height: hanging folds / strands, or plain noise. Returns the output socket."""
    n, ln = nt.nodes, nt.links.new
    tc = n.new("ShaderNodeTexCoord")
    nz = n.new("ShaderNodeTexNoise")
    nz.inputs["Detail"].default_value = 4.0
    nz.inputs["Roughness"].default_value = 0.55
    if kind == "noise":
        mp = n.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = size
        nz.inputs["Scale"].default_value = 1.0
        ln(tc.outputs["Object"], mp.inputs["Vector"])
        ln(mp.outputs["Vector"], nz.inputs["Vector"])
        return nz.outputs["Fac"]
    # folds: sin(angle round Z * count * 2pi + wobble), the angle from a radial gradient (0..1)
    gr = n.new("ShaderNodeTexGradient")
    gr.gradient_type = "RADIAL"
    ln(tc.outputs["Object"], gr.inputs["Vector"])
    nz.inputs["Scale"].default_value = 9.0
    ln(tc.outputs["Object"], nz.inputs["Vector"])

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

    phase = op("ADD", op("MULTIPLY", gr.outputs["Fac"], size * 2 * math.pi), op("MULTIPLY", nz.outputs["Fac"], 4.0 if size >= 50 else 1.2))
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
    ao.inputs["Distance"].default_value = 0.04
    lift = nt.nodes.new("ShaderNodeMapRange")  # AO 0..1 -> 0.45..1, so hollows read but never go black
    lift.inputs["To Min"].default_value = 0.45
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
engine, pose = scene.render.engine, rig.data.pose_position
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 64
rig.data.pose_position = "REST"
bake = scene.render.bake
bake.margin = 6
bake.use_clear = True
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
scene.render.engine, rig.data.pose_position = engine, pose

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

result = {"parts": len(parts), "materials": len(mats), "baked": [n for n, m in mats.items() if m["bake"]]}
