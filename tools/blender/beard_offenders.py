# Star sage beard, last pass (wiz-war-0qpu): finds the few beard vertices that still go behind the robe in any frame
# of any clip (beard_check.py's test) and nudges each of them at rest: towards the middle of the chest and forwards,
# a little more each round, until no frame of any clip has a beard vertex inside the robe (or ROUNDS run out).
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

g = globals()
COL = bpy.data.collections[g.get("COLLECTION_NAME", "guide")]
RIG = bpy.data.objects[g.get("RIG_NAME", "guide-rig")]
CLIPS = g.get("CLIPS", ["idle", "talk", "point-left", "point-right", "cheer", "think", "wave", "surprised"])
ROUNDS = g.get("ROUNDS", 6)
sc = bpy.context.scene
face = next(o for o in COL.objects if o.type == "MESH" and o.name.split(".")[0].endswith("face"))
robe = [o for o in COL.objects if o.type == "MESH" and o.name.split(".")[0].endswith("robe")]
slots = {i for i, m in enumerate(face.data.materials) if m and m.name.endswith("beard")}
IDX = sorted({v for p in face.data.polygons if p.material_index in slots for v in p.vertices if face.data.vertices[v].co.z < 0.33})


def offenders():
    bad = set()
    for clip in CLIPS:
        act = bpy.data.actions.get(clip)
        if act is None:
            continue
        RIG.animation_data.action = act
        for f in range(int(act.frame_range[0]), int(act.frame_range[1]) + 1):
            sc.frame_set(f)
            dg = bpy.context.evaluated_depsgraph_get()
            verts, polys = [], []
            for o in robe:
                e = o.evaluated_get(dg)
                me = e.to_mesh()
                polys += [tuple(i + len(verts) for i in p.vertices) for p in me.polygons]
                verts += [o.matrix_world @ v.co for v in me.vertices]
                e.to_mesh_clear()
            tree = BVHTree.FromPolygons(verts, polys)
            e = face.evaluated_get(dg)
            me = e.to_mesh()
            for i in IDX:
                co = face.matrix_world @ me.vertices[i].co
                loc, nor, _, _ = tree.find_nearest(co)
                if loc is not None and (co - loc).dot(nor) < 0:
                    bad.add(i)
            e.to_mesh_clear()
    return bad


rounds = []
for r in range(ROUNDS):
    bad = offenders()
    rounds.append(len(bad))
    if not bad:
        break
    k = 0.006 * (r + 1)
    for i in bad:
        v = face.data.vertices[i]
        v.co.x *= 1 - min(0.25, 0.08 * (r + 1))
        v.co.y -= k
    face.data.update()
RIG.animation_data.action = bpy.data.actions.get("idle")
result = {"offenders_per_round": rounds}
