# Star sage beard fix (wiz-war-0qpu) on the existing guide.blend, without rebuilding or re-baking: the beard's
# vertices below the jaw are re-weighted from the head to a head/spine blend (guide.py beard_weights, which new
# builds use), so head nods and the talking bob no longer push the beard tips into the robe. Run on guide.blend.
import bpy

ROOT, TIP = globals().get("ROOT", 0.33), globals().get("TIP", 0.16)
changed = 0
for ob in [o for o in bpy.data.collections["guide"].objects if o.type == "MESH"]:
    beard = [i for i, m in enumerate(ob.data.materials) if m and m.name.endswith("beard")]
    if not beard or "head" not in ob.vertex_groups or "spine" not in ob.vertex_groups:
        continue
    head, spine = ob.vertex_groups["head"], ob.vertex_groups["spine"]
    verts = {v for p in ob.data.polygons if p.material_index in beard for v in p.vertices}
    for i in verts:
        z = ob.data.vertices[i].co.z
        t = max(0.0, min(1.0, (z - TIP) / (ROOT - TIP)))
        if t >= 1:
            continue
        head.add([i], t, "REPLACE")
        spine.add([i], 1 - t, "REPLACE")
        changed += 1
result = {"reweighted": changed}
