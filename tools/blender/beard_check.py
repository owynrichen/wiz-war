# Beard/robe intersection check (wiz-war-0qpu): for every frame of every clip, how many of the beard's vertices sit
# inside the robe (and the body under it). Uses the evaluated (posed) meshes: a beard vertex is inside when the
# nearest point on the robe/body faces away from it (the vertex is behind that surface). Run on guide.blend with the
# rig and collection names set; result: {clip: {"worst": n, "frames": {frame: n}}} for frames with n > 0, plus the
# beard vertex count. MARGIN counts vertices closer than this to the surface (in front) as touching.
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

g = globals()
COL = bpy.data.collections[g.get("COLLECTION_NAME", "guide")]
RIG = bpy.data.objects[g.get("RIG_NAME", "guide-rig")]
PREFIX = g.get("PREFIX", "")
MARGIN = g.get("MARGIN", 0.002)
CLIPS = g.get("CLIPS", ["idle", "talk", "point-left", "point-right", "cheer", "think", "wave", "surprised"])
STEP = g.get("STEP", 1)
PARTS = g.get("PARTS", ("robe",))  # meshes the beard must stay outside of (add "hands" to check the hands too)
sc = bpy.context.scene


def evaluated(ob, dg):
    e = ob.evaluated_get(dg)
    me = e.to_mesh()
    verts = [ob.matrix_world @ v.co for v in me.vertices]
    polys = [tuple(p.vertices) for p in me.polygons]
    mats = [p.material_index for p in me.polygons]
    e.to_mesh_clear()
    return verts, polys, mats


face = next(o for o in COL.objects if o.type == "MESH" and o.name.split(".")[0].endswith("face"))
beard_slots = {i for i, m in enumerate(face.data.materials) if m and m.name.endswith("beard")}
beard_idx = sorted({v for p in face.data.polygons if p.material_index in beard_slots for v in p.vertices if face.data.vertices[v].co.z < 0.33})
robe = [o for o in COL.objects if o.type == "MESH" and o.name.split(".")[0].endswith(tuple(PARTS))]
# which bone moves each robe vertex most (sleeves follow the arms): reports which part of the robe the beard meets
BONE_OF = []
for o in robe:
    names = {vg.index: vg.name for vg in o.vertex_groups}
    for v in o.data.vertices:
        BONE_OF.append(names[max(v.groups, key=lambda x: x.weight).group] if v.groups else "-")
RIG.animation_data_create()
for t in RIG.animation_data.nla_tracks:
    t.mute = True
out = {"beard_verts": len(beard_idx)}
for clip in CLIPS:
    act = bpy.data.actions.get(PREFIX + clip)
    if act is None:
        continue
    RIG.animation_data.action = act
    frames = {}
    by = {}
    for f in range(int(act.frame_range[0]), int(act.frame_range[1]) + 1, STEP):
        sc.frame_set(f)
        dg = bpy.context.evaluated_depsgraph_get()
        fv, _, _ = evaluated(face, dg)
        verts, polys = [], []
        for o in robe:
            v, p, _ = evaluated(o, dg)
            polys += [tuple(i + len(verts) for i in q) for q in p]
            verts += v
        tree = BVHTree.FromPolygons(verts, polys)
        n = 0
        polys_all = polys
        for i in beard_idx:
            co = fv[i]
            loc, nor, pi, dist = tree.find_nearest(co)
            if loc is None:
                continue
            if (co - loc).dot(nor) < MARGIN:
                n += 1
                by[BONE_OF[polys_all[pi][0]]] = by.get(BONE_OF[polys_all[pi][0]], 0) + 1
        if n:
            frames[f] = n
    out[clip] = {"by": by, "worst": max(frames.values()) if frames else 0, "frames_hit": len(frames), "frames": dict(list(frames.items())[:80])}
RIG.animation_data.action = bpy.data.actions.get(PREFIX + "idle")
result = out
