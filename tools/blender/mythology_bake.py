# Mythology creatures and relics, stage 2: texture pass (wiz-war-pjh.1.21). Run on source/mythology-models.blend
# (mythology_models.py). For each piece: its materials shared with another piece are copied so each bake owns its
# trees; the flat colours are kept; detail_bake.py bakes one UV atlas with a greyscale painted-shade map (occlusion and
# the material's detail: fur strands, mottled skin, hide grain, cloth weave and folds, hammered metal, wood grain)
# and a normal map, multiplied over each flat colour, so the `team` parts still tint. The Genie's smoke is a soft
# translucent gradient (a colour attribute: pale and faint at the lamp, denser and warmer at the waist) and isn't
# baked. Each piece is moved to the origin and exported to export/models/<id>.raw.glb, and saved as source/<id>.blend.
# Settings: PIECES (collection names, default all eight), SIZE_CREATURE (1024), SIZE_RELIC (256).
import math

import bpy

g = globals()
SHARE = g.get("SHARE", "Y:/wiz-war-art")
PIECES = g.get("PIECES", ["creature-grendel", "creature-genie", "creature-boggart", "creature-minotaur",
                          "relic-eye-of-horus", "relic-hermes-sandals", "relic-astrolabe", "relic-thors-hammer"])
OFFSET = {"creature-grendel": (-1.6, 0), "creature-genie": (-0.55, 0), "creature-boggart": (0.45, 0), "creature-minotaur": (1.4, 0),
          "relic-eye-of-horus": (-1.2, 1.4), "relic-hermes-sandals": (-0.7, 1.4), "relic-astrolabe": (-0.2, 1.4), "relic-thors-hammer": (0.3, 1.4)}
# the game's model ids: creatures as creature-<kind> (clips.json "creature"); relics as the dropped-item model of
# their card (item-<card>, the card id without its school)
MODEL_ID = {"relic-eye-of-horus": "item-eye-of-horus", "relic-hermes-sandals": "item-hermes-sandals",
            "relic-astrolabe": "item-ilmarinens-astrolabe", "relic-thors-hammer": "item-thors-hammer"}
FLAT_KEYS = ("eye", "pupil", "gem", "rune", "star", "smoke", "glow")


def detail_for(name):
    """The painted detail for a material, by what it is (kind, size, bump strength, shade contrast)."""
    n = name.lower()
    rules = [
        (("hair", "fur"), ("folds", 95, 0.8, 0.32)),  # strands
        (("beard",), ("folds", 110, 0.8, 0.3)),
        (("skin", "muzzle"), ("noise", (22, 22, 22), 0.35, 0.18)),  # mottled, a little warty
        (("hide", "leather", "sack", "patch"), ("noise", (60, 60, 60), 0.45, 0.2)),
        (("coat",), ("weave", 70, 0.4, 0.18)),
        (("claw", "tooth", "horn"), ("wave", ("Z", 30, 2), 0.3, 0.15)),
        (("gold", "brass", "bronze", "iron"), ("voronoi", 45, 0.25, 0.12)),  # hammered
        (("wood",), ("wave", ("Z", 26, 2), 0.35, 0.16)),
        (("rope",), ("wave", ("Z", 30, 2), 0.5, 0.25)),
        (("feather",), ("folds", 80, 0.5, 0.2)),
        (("lapis", "night"), ("noise", (70, 70, 70), 0.15, 0.1)),
        (("team",), ("folds", 40, 0.5, 0.22)),  # cloth folds on the turban, sash, kilt, cap, belt
        (("dark", "white"), ("noise", (50, 50, 50), 0.2, 0.08)),
    ]
    for keys, d in rules:
        if any(k in n for k in keys):
            return d
    return ("noise", (50, 50, 50), 0.2, 0.08)


def own_materials(col):
    """Give this piece its own copy of every material another piece also uses (a bake rewires the tree)."""
    users = {}
    for c in bpy.data.collections:
        if c.name in OFFSET:
            for o in c.objects:
                if o.type == "MESH":
                    for m in o.data.materials:
                        if m:
                            users.setdefault(m.name, set()).add(c.name)
    copies = {}
    for o in [o for o in col.objects if o.type == "MESH"]:
        for i, m in enumerate(o.data.materials):
            if m and len(users.get(m.name, ())) > 1:
                if m.name not in copies:
                    copies[m.name] = m.copy()
                    copies[m.name].name = f"{m.name}@{col.name}"
                o.data.materials[i] = copies[m.name]
    return copies


def smoke_gradient(col):
    for o in [o for o in col.objects if o.type == "MESH" and o.name.split(".")[0] == "smoke"]:
        if len(o.data.polygons) > 900:
            d = o.modifiers.new("trim", "DECIMATE")
            d.ratio = 900 / len(o.data.polygons)
            bpy.context.view_layer.objects.active = o
            bpy.ops.object.modifier_apply(modifier=d.name)
        zs = [v.co.z for v in o.data.vertices]
        z0, z1 = min(zs), max(zs)
        attr = o.data.color_attributes.get("smoke") or o.data.color_attributes.new("smoke", "BYTE_COLOR", "POINT")
        for v in o.data.vertices:
            t = (v.co.z - z0) / max(1e-6, z1 - z0)
            # pale gold and faint at the lamp, warm amber and denser at the waist
            c = (0.98 - 0.12 * t, 0.86 - 0.3 * t, 0.62 - 0.4 * t)
            attr.data[v.index].color = (*c, 0.28 + 0.55 * t)
        m = o.data.materials[0]
        nt = m.node_tree
        bsdf = nt.nodes["Principled BSDF"]
        for nd in list(nt.nodes):
            if nd.type not in ("BSDF_PRINCIPLED", "OUTPUT_MATERIAL"):
                nt.nodes.remove(nd)
        ca = nt.nodes.new("ShaderNodeVertexColor")
        ca.layer_name = "smoke"
        nt.links.new(ca.outputs["Color"], bsdf.inputs["Base Color"])
        nt.links.new(ca.outputs["Alpha"], bsdf.inputs["Alpha"])
        bsdf.inputs["Roughness"].default_value = 0.9
        bsdf.inputs["Emission Strength"].default_value = 0.0
        for attr_, value in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
            try:
                setattr(m, attr_, value)
            except Exception:
                pass


def export(col, model_id):
    ox, oy = OFFSET[col.name]
    roots = [o for o in col.objects if o.parent is None]
    for o in roots:
        o.location.x -= ox
        o.location.y -= oy
    # the `team` copy goes out under the name the client tints
    team = next((m for o in col.objects if o.type == "MESH" for m in o.data.materials if m and m.name.startswith("team")), None)
    orig = bpy.data.materials.get("team")
    if team and team is not orig:
        if orig:
            orig.name = "team~"
        team.name = "team"
    bpy.context.view_layer.update()
    for o in bpy.context.view_layer.objects:
        o.select_set(o.name in col.objects and o.type in ("MESH", "CURVE"))
    path = f"{SHARE}/export/models/{model_id}.raw.glb"
    bpy.ops.export_scene.gltf(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_apply=True,
                              export_animations=False, export_draco_mesh_compression_enable=False)
    if team and orig:
        team.name = f"team@{col.name}"
        orig.name = "team"
    for o in roots:
        o.location.x += ox
        o.location.y += oy
    return path


result = {}
for name in PIECES:
    col = bpy.data.collections[name]
    # curves (the relics' tubes) become meshes so they get UVs and the bake
    for o in [o for o in col.objects if o.type == "CURVE"]:
        for x in bpy.context.view_layer.objects:
            x.select_set(False)
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.object.convert(target="MESH")
    own_materials(col)
    mats = {m.name: m for o in col.objects if o.type == "MESH" for m in o.data.materials if m}
    for m in mats.values():
        m["flat"] = list(m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value)
    flat = {n for n in mats if any(k in n.lower() for k in FLAT_KEYS)}
    relic = name.startswith("relic-")
    bake = {"SHARE": SHARE, "COLLECTION": name, "PREFIX": name, "SIZE": g.get("SIZE_RELIC", 256) if relic else g.get("SIZE_CREATURE", 1024),
            "FLAT": flat, "DETAIL": {n: detail_for(n) for n in mats}, "AO_DISTANCE": 0.015 if relic else 0.04, "AO_FLOOR": 0.6 if relic else 0.45}
    exec(open(f"{SHARE}/scripts/detail_bake.py").read(), bake)
    if name == "creature-genie":
        smoke_gradient(col)
    model_id = MODEL_ID.get(name, name)
    result[name] = {"bake": bake["result"], "export": export(col, model_id),
                    "tris": sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in col.objects if o.type == "MESH")}
bpy.ops.wm.save_as_mainfile(filepath=f"{SHARE}/source/mythology-textured.blend")
