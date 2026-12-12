# Star sage beard tuning (wiz-war-0qpu, pass 2): after beard_reshape.py, what still meets the beard is (a) the free
# hand's sleeve crossing the chest in talk, think, surprised and cheer, and (b) the robe's front below the belt meeting
# the beard tip as the chest leans. This (1) lifts the beard tip a little further off the robe (TIP_GAP below TIP_Z),
# then (2) for every clip whose sleeves meet the beard, tries small extra rotations of that arm's upper arm (each local
# axis, a few angles) over the whole clip and keeps the smallest one that clears the most beard, written into the
# action's keys. Same counting as beard_check.py. Run on guide.blend after beard_reshape.py.
import math

import bpy
from mathutils import Quaternion, Vector
from mathutils.bvhtree import BVHTree

g = globals()
COL = bpy.data.collections[g.get("COLLECTION_NAME", "guide")]
RIG = bpy.data.objects[g.get("RIG_NAME", "guide-rig")]
TIP_Z, TIP_GAP = g.get("TIP_Z", 0.22), g.get("TIP_GAP", 0.022)
CLIPS = g.get("CLIPS", ["idle", "talk", "point-left", "point-right", "cheer", "think", "wave", "surprised"])
ANGLES = g.get("ANGLES", (6, 10, 15, 20))
sc = bpy.context.scene
face = next(o for o in COL.objects if o.type == "MESH" and o.name.split(".")[0].endswith("face"))
robe = [o for o in COL.objects if o.type == "MESH" and o.name.split(".")[0].endswith("robe")]
slots = {i for i, m in enumerate(face.data.materials) if m and m.name.endswith("beard")}
IDX = sorted({v for p in face.data.polygons if p.material_index in slots for v in p.vertices if face.data.vertices[v].co.z < 0.33})
BONE_OF = []
for o in robe:
    names = {vg.index: vg.name for vg in o.vertex_groups}
    for v in o.data.vertices:
        BONE_OF.append(names[max(v.groups, key=lambda x: x.weight).group] if v.groups else "-")


def robe_tree():
    dg = bpy.context.evaluated_depsgraph_get()
    verts, polys = [], []
    for o in robe:
        e = o.evaluated_get(dg)
        me = e.to_mesh()
        polys += [tuple(i + len(verts) for i in p.vertices) for p in me.polygons]
        verts += [o.matrix_world @ v.co for v in me.vertices]
        e.to_mesh_clear()
    return BVHTree.FromPolygons(verts, polys), polys


def beard_co():
    dg = bpy.context.evaluated_depsgraph_get()
    e = face.evaluated_get(dg)
    me = e.to_mesh()
    out = [face.matrix_world @ me.vertices[i].co for i in IDX]
    e.to_mesh_clear()
    return out


def hits(act, step=2):
    RIG.animation_data.action = act
    by, total = {}, 0
    for f in range(int(act.frame_range[0]), int(act.frame_range[1]) + 1, step):
        sc.frame_set(f)
        tree, polys = robe_tree()
        for co in beard_co():
            loc, nor, pi, _ = tree.find_nearest(co)
            if loc is not None and (co - loc).dot(nor) < 0:
                b = BONE_OF[polys[pi][0]]
                by[b] = by.get(b, 0) + 1
                total += 1
    return total, by


# (1) the beard tip off the robe front, at rest
RIG.animation_data.action = None
for pb in RIG.pose.bones:
    pb.rotation_quaternion, pb.location, pb.scale = (1, 0, 0, 0), (0, 0, 0), (1, 1, 1)
bpy.context.view_layer.update()
tree, _ = robe_tree()
inv = face.matrix_world.inverted()
lifted = 0
for i in IDX:
    v = face.data.vertices[i]
    co = face.matrix_world @ v.co
    if co.z > TIP_Z:
        continue
    loc, nor, _, _ = tree.find_nearest(co)
    gap = TIP_GAP * (1 - (co.z - 0.12) / (TIP_Z - 0.12) * 0.5)
    if loc is not None and (co - loc).dot(nor) < gap:
        v.co = inv @ (loc + nor * gap)
        lifted += 1
face.data.update()


def fcurves(act):
    """An action's F-curves (Blender 5 keeps them in layered actions' channel bags)."""
    if hasattr(act, "fcurves"):
        return act.fcurves
    return act.layers[0].strips[0].channelbag(act.slots[0]).fcurves


def rotate_bone(act, bone, q):
    """Post-multiply every key of the bone's rotation by q."""
    curves = [fcurves(act).find(f'pose.bones["{bone}"].rotation_quaternion', index=k) for k in range(4)]
    if any(c is None for c in curves):
        return False
    frames = sorted({kp.co.x for c in curves for kp in c.keyframe_points})
    for f in frames:
        old = Quaternion([c.evaluate(f) for c in curves])
        new = old @ q
        for k, c in enumerate(curves):
            c.keyframe_points.insert(f, new[k], options={"REPLACE"})
    return True


# (2) arms out of the beard
report = {"lifted": lifted}
for clip in CLIPS:
    act = bpy.data.actions.get(clip)
    if act is None:
        continue
    base, by = hits(act)
    sides = [s for s in ("L", "R") if by.get(f"forearm.{s}", 0) + by.get(f"upperarm.{s}", 0) > 0]
    chosen = []
    for s in sides:
        bone = f"upperarm.{s}"
        best = (hits(act)[0], None)
        for axis in ("X", "Y", "Z"):
            for sign in (1, -1):
                for a in ANGLES:
                    q = Quaternion(Vector({"X": (1, 0, 0), "Y": (0, 1, 0), "Z": (0, 0, 1)}[axis]), math.radians(a * sign))
                    rotate_bone(act, bone, q)
                    n = hits(act, step=3)[0]
                    rotate_bone(act, bone, q.inverted())
                    if n < best[0] or (n == best[0] and best[1] and a < best[1][2]):
                        best = (n, (axis, sign, a))
                    if n == 0:
                        break
        if best[1]:
            axis, sign, a = best[1]
            rotate_bone(act, bone, Quaternion(Vector({"X": (1, 0, 0), "Y": (0, 1, 0), "Z": (0, 0, 1)}[axis]), math.radians(a * sign)))
            chosen.append((bone, axis, sign * a))
    after, by2 = hits(act)
    report[clip] = {"before": base, "after": after, "arm": chosen, "by": by2}
RIG.animation_data.action = bpy.data.actions.get("idle")
result = report
