# Star sage beard reshape (wiz-war-0qpu, pass 2): the beard was modelled sinking into the robe (about 160 of its 260
# vertices behind the robe's surface at rest), so any head or chest motion made the robe poke through it. With the rig
# at rest, every beard vertex below the mouth that is behind or within GAP of the robe is moved out to GAP in front of
# the robe's surface (along the surface normal), so the beard lies on the chest instead of inside it. Run on
# guide.blend after guide_beard_fix.py; then beard_check.py should find no beard vertex inside the robe in any frame.
import bpy
from mathutils.bvhtree import BVHTree

g = globals()
COL = bpy.data.collections[g.get("COLLECTION_NAME", "guide")]
RIG = bpy.data.objects[g.get("RIG_NAME", "guide-rig")]
GAP = g.get("GAP", 0.008)
PASSES = g.get("PASSES", 3)
RIG.animation_data.action = None
for pb in RIG.pose.bones:
    pb.rotation_quaternion = (1, 0, 0, 0)
    pb.location = (0, 0, 0)
    pb.scale = (1, 1, 1)
bpy.context.view_layer.update()
dg = bpy.context.evaluated_depsgraph_get()
robe = [o for o in COL.objects if o.type == "MESH" and o.name.split(".")[0].endswith("robe")]
verts, polys = [], []
for o in robe:
    e = o.evaluated_get(dg)
    me = e.to_mesh()
    polys += [tuple(i + len(verts) for i in p.vertices) for p in me.polygons]
    verts += [o.matrix_world @ v.co for v in me.vertices]
    e.to_mesh_clear()
tree = BVHTree.FromPolygons(verts, polys)
face = next(o for o in COL.objects if o.type == "MESH" and o.name.split(".")[0].endswith("face"))
slots = {i for i, m in enumerate(face.data.materials) if m and m.name.endswith("beard")}
idx = sorted({v for p in face.data.polygons if p.material_index in slots for v in p.vertices if face.data.vertices[v].co.z < 0.33})
inv = face.matrix_world.inverted()
moved = 0
for _ in range(PASSES):
    for i in idx:
        v = face.data.vertices[i]
        co = face.matrix_world @ v.co
        loc, nor, _, _ = tree.find_nearest(co)
        if loc is None:
            continue
        if (co - loc).dot(nor) < GAP:
            v.co = inv @ (loc + nor * GAP)
            moved += 1
face.data.update()
RIG.animation_data.action = bpy.data.actions.get("idle")
result = {"moved": moved, "beard_verts": len(idx)}
