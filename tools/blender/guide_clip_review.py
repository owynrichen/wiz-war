# Review renders for a tutor's clips (wiz-war-0qpu): for each clip, a still at its most head-moving frame from the
# side (where the beard meets the robe) and from the front, and the clip's frames from a three-quarter view (joined into an MP4 on the Mac).
# Run inside Blender on a file with the tutor's rig (guide.blend, guide-moon.blend), from a timer job:
#   g = {"SHARE": ..., "RIG": "guide-rig", "TAG": "before", "OUT": "<share>/review/art/tutor-beard/star-sage"}
# Clips without the head moving are skipped by MOVING (all of the guide clips move the head).
import math
import os

import bpy
from mathutils import Vector

g = globals()
RIG = bpy.data.objects[g.get("RIG", "guide-rig")]
TAG = g.get("TAG", "before")
OUT = g["OUT"]
PREFIX = g.get("PREFIX", "")  # action name prefix ("guide-moon:" when several looks share a file)
CLIPS = g.get("CLIPS", ["idle", "talk", "point-left", "point-right", "cheer", "think", "wave", "surprised"])
os.makedirs(OUT, exist_ok=True)
sc = bpy.context.scene
sc.render.engine = "BLENDER_EEVEE"
sc.render.fps = 30
sc.render.film_transparent = False
if sc.world is None:
    sc.world = bpy.data.worlds.new("review")
sc.world.use_nodes = True
sc.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.08, 0.08, 0.1, 1)
sc.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
for o in [o for o in sc.objects if o.name.startswith("review-")]:
    bpy.data.objects.remove(o)
key = bpy.data.objects.new("review-key", bpy.data.lights.new("review-key", "SUN"))
key.data.energy = 3.5
key.rotation_euler = (math.radians(50), 0, math.radians(30))
sc.collection.objects.link(key)
cam = bpy.data.objects.new("review-cam", bpy.data.cameras.new("review-cam"))
cam.data.lens = 60
sc.collection.objects.link(cam)
sc.camera = cam
AIM = Vector((0, 0, 0.32))


def look(az, el=8, dist=1.25):
    a, e = math.radians(az), math.radians(el)
    cam.location = AIM + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * dist
    cam.rotation_euler = (AIM - cam.location).to_track_quat("-Z", "Y").to_euler()


def head_frame(act):
    """The frame where the head is turned furthest from rest."""
    best, bf = -1, int(act.frame_range[0])
    for f in range(int(act.frame_range[0]), int(act.frame_range[1]) + 1, 2):
        sc.frame_set(f)
        q = RIG.pose.bones["head"].rotation_quaternion
        ang = 2 * math.acos(min(1.0, abs(q.w)))
        if ang > best:
            best, bf = ang, f
    return bf


result = {}
RIG.animation_data_create()
for clip in CLIPS:
    act = bpy.data.actions.get(PREFIX + clip)
    if act is None:
        continue
    RIG.animation_data.action = act
    for t in RIG.animation_data.nla_tracks:
        t.mute = True
    f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
    f = head_frame(act)
    sc.frame_set(f)
    sc.render.resolution_x = sc.render.resolution_y = 720
    sc.render.image_settings.file_format = "PNG"
    for view, az in (("side", 90), ("front", 0)):
        look(az)
        sc.render.filepath = f"{OUT}/{clip}-{view}-{TAG}.png"
        bpy.ops.render.render(write_still=True)
    # the clip as videos from the front and at three-quarters, the robe in view (frames joined into MP4s on the Mac)
    sc.render.resolution_x = sc.render.resolution_y = 540
    sc.render.image_settings.file_format = "JPEG"
    sc.frame_start, sc.frame_end = f0, f1
    for view, az, el, dist in (("front", 0, 6, 1.2), ("34", 45, 10, 1.25)):
        look(az, el, dist)
        sc.render.filepath = f"{OUT}/frames/{clip}-{view}-{TAG}/"
        bpy.ops.render.render(animation=True)
    result[clip] = f
for o in [o for o in sc.objects if o.name.startswith("review-")]:
    bpy.data.objects.remove(o)
