# Table artifacts bake (wiz-war-8ew.43.1). Run after table_artifacts.py (from table_artifacts_job.py).
# 1. detail_bake.py lays one UV atlas over every artifact and bakes painted shading (occlusion, grain,
#    hammering) and a normal map for it.
# 2. Each flat material x its shading is baked into one colour atlas, and its roughness and metalness into a
#    metallic-roughness map, so every artifact can share...
# 3. ...two materials: "artifact" (colour, metallic-roughness and normal maps) and "artifact-glow" (the same
#    colour map, emitted: liquids, crystals, flames, runes). A pile of artifacts draws in a few calls.
import bpy

g = globals()
SHARE = g.get("SHARE", "Y:/wiz-war-art")
COLLECTION = PREFIX = "artifacts"
SIZE = 2048  # colour and normal; the metallic-roughness map is flat, MR_SIZE
MR_SIZE = 512
PACK_MARGIN = 0.003  # 6 px at 2048
PACK_SHAPE = "CONCAVE"
FLAT = set()  # glowing faces get atlas room too: they share the colour map
AO_DISTANCE = 0.25  # real size: an artifact is a few squares across
AO_FLOOR = 0.55
GLOW_STRENGTH = 2.0


def detail(name):
    """Detail per material family, at real size (~100 px per square), like prop-book's."""
    if name.startswith(("art-wood", "art-stem")):
        return ("wave", ("Z", 6, 2.5), 0.35, 0.18)
    if name.startswith(("art-leather", "art-cork")):
        return ("noise", (9, 9, 9), 0.4, 0.18)
    if name.startswith(("art-brass", "art-gold", "art-iron", "art-steel")):
        return ("voronoi", 8, 0.3, 0.16)
    if name.startswith(("art-parchment", "art-pages", "art-map")):
        return ("noise", (4, 4, 4), 0.2, 0.16)
    if name.startswith(("art-rock", "art-stone", "art-bone", "art-moss")):
        return ("noise", (5, 5, 5), 0.45, 0.2)
    if name.startswith("art-feather"):
        return ("folds", 40, 0.3, 0.14)
    if name.startswith(("art-glass", "art-glow", "art-gem", "art-crystal", "art-ink")):
        return ("noise", (3, 3, 3), 0.05, 0.1)
    return ("noise", (6, 6, 6), 0.25, 0.12)


col = bpy.data.collections[COLLECTION]
parts = [o for o in col.objects if o.type == "MESH"]
mats = {m.name: m for o in parts for m in o.data.materials if m}
DETAIL = {n: detail(n) for n in mats}
# flat values, kept before detail_bake rewires the trees
props = {n: (m["flat"], m.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value, m.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value,
             m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value > 0) for n, m in mats.items()}

exec(open(f"{SHARE}/scripts/detail_bake.py").read(), g)
detail_result = g["result"]
view = next(a for a in bpy.context.screen.areas if a.type == "VIEW_3D")
region = next(r for r in view.regions if r.type == "WINDOW")


def image(name, data, size):
    img = bpy.data.images.get(name)
    if img:
        bpy.data.images.remove(img)
    img = bpy.data.images.new(name, size, size, alpha=False)
    img.colorspace_settings.name = "Non-Color" if data else "sRGB"
    return img


def bake_into(img, emit_of):
    """Emit bake: each material's emission is wired to emit_of(material), into img."""
    for name, m in mats.items():
        nt = m.node_tree
        for nd in [nd for nd in nt.nodes if nd.name in ("bake-emit", "bake-target")]:
            nt.nodes.remove(nd)
        out = next(nd for nd in nt.nodes if nd.type == "OUTPUT_MATERIAL")
        em = nt.nodes.new("ShaderNodeEmission")
        em.name = "bake-emit"
        emit_of(name, m, nt, em)
        nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
        ti = nt.nodes.new("ShaderNodeTexImage")
        ti.name = "bake-target"
        ti.image = img
        nt.nodes.active = ti
    with bpy.context.temp_override(area=view, region=region):
        bpy.ops.object.select_all(action="DESELECT")
        for o in parts:
            o.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        bpy.ops.object.bake(type="EMIT", uv_layer="UVMap")


def colour(name, m, nt, em):
    mix = next(nd for nd in nt.nodes if nd.type == "MIX")
    nt.links.new(mix.outputs[2], em.inputs["Color"])


def metal_rough(name, m, nt, em):
    _, rough, metal, _ = props[name]
    em.inputs["Color"].default_value = (1.0, rough, metal, 1.0)


scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.samples = 1
scene.render.bake.margin = 8
scene.render.bake.use_clear = True
colour_img = image("artifacts-color", False, SIZE)
mr_img = image("artifacts-mr", True, MR_SIZE)
bake_into(colour_img, colour)
bake_into(mr_img, metal_rough)
normal_img = bpy.data.images["artifacts-normal"]
shade = bpy.data.images.get("artifacts-shade")


# ---- the two shared materials
def shared(name, glow):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for nd in list(nt.nodes):
        nt.nodes.remove(nd)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    tc = nt.nodes.new("ShaderNodeTexImage")
    tc.image = colour_img
    nt.links.new(tc.outputs["Color"], bsdf.inputs["Base Color"])
    if glow:
        nt.links.new(tc.outputs["Color"], bsdf.inputs["Emission Color"])
        bsdf.inputs["Emission Strength"].default_value = GLOW_STRENGTH
        bsdf.inputs["Roughness"].default_value = 0.3
    else:
        tm = nt.nodes.new("ShaderNodeTexImage")
        tm.image = mr_img
        sep = nt.nodes.new("ShaderNodeSeparateColor")
        nt.links.new(tm.outputs["Color"], sep.inputs["Color"])
        nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
        nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
        tn = nt.nodes.new("ShaderNodeTexImage")
        tn.image = normal_img
        nm = nt.nodes.new("ShaderNodeNormalMap")
        nt.links.new(tn.outputs["Color"], nm.inputs["Color"])
        nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
    return m


base, lit = shared("artifact", False), shared("artifact-glow", True)
for o in parts:
    me = o.data
    names = [m.name if m else "" for m in me.materials]
    glowing = [props.get(names[p.material_index], (0, 0, 0, False))[3] for p in me.polygons]
    me.materials.clear()
    me.materials.append(base)
    if any(glowing):
        me.materials.append(lit)
    for p, gl in zip(me.polygons, glowing):
        p.material_index = 1 if gl else 0
for m in list(mats.values()):
    bpy.data.materials.remove(m)
if shade:
    bpy.data.images.remove(shade)
for img in (colour_img, mr_img, normal_img):
    img.filepath_raw = f"{SHARE}/source/{img.name}.png"
    img.file_format = "PNG"
    img.save()
    img.pack()
result = {"px_per_unit": detail_result["px_per_unit"], "materials": len(mats)}
