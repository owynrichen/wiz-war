# Review renders for the Mythology creatures' clips (wiz-war-pjh.1.21 stage 3): for each creature on its own and each
# of its clips, every frame from the front and at three-quarters into review/art/mythology/stage3/frames/<kind>-<clip>-<view>/
# (the Mac joins them into MP4s). Run on source/mythology-rigged.blend. Settings: KINDS, STAGE; REVIEW_OFFSET and
# REVIEW_OUT for other creatures (bf_review.py).
import math
import os

import bpy
from mathutils import Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
STAGE = globals().get("STAGE", "stage3")
OFFSET = globals().get("REVIEW_OFFSET", {"grendel": -1.6, "genie": -0.55, "boggart": 0.45, "minotaur": 1.4})
KINDS = globals().get("REVIEW_KINDS", globals().get("KINDS", list(OFFSET)))
OUT = globals().get("REVIEW_OUT", f"{SHARE}/review/art/mythology/{STAGE}/frames")
sc = bpy.context.scene
sc.render.engine = "BLENDER_EEVEE"
sc.render.fps = 30
sc.render.resolution_x = sc.render.resolution_y = 480
sc.render.image_settings.file_format = "JPEG"
for o in [o for o in sc.objects if o.name.startswith("clip-")]:
    bpy.data.objects.remove(o)
cam = bpy.data.objects.new("clip-cam", bpy.data.cameras.new("clip-cam"))
cam.data.lens = 50
sc.collection.objects.link(cam)
sc.camera = cam
sun = bpy.data.objects.new("clip-sun", bpy.data.lights.new("clip-sun", "SUN"))
sun.data.energy = 3.0
sun.rotation_euler = (math.radians(45), 0, math.radians(25))
sc.collection.objects.link(sun)
result = {}
for kind in KINDS:
    x = OFFSET[kind]
    for c in bpy.data.collections:
        if c.name.startswith(("creature-", "relic-", "ref-", "spirit-")):
            c.hide_render = c.name != f"creature-{kind}"
    rig = bpy.data.objects[f"creature-{kind}-rig"]
    aim = Vector((x, 0, 0.38))
    done = []
    for t in rig.animation_data.nla_tracks:
        if t.name == "punch":  # the same action as attack
            continue
        act = t.strips[0].action
        rig.animation_data.action = act
        f0, f1 = int(act.frame_range[0]), int(act.frame_range[1])
        sc.frame_start, sc.frame_end = f0, f1
        for view, az, el, dist in (("front", 0, 10, 2.2), ("34", 40, 14, 2.3)):
            a, e = math.radians(az), math.radians(el)
            cam.location = aim + Vector((math.sin(a) * math.cos(e), -math.cos(a) * math.cos(e), math.sin(e))) * dist
            cam.rotation_euler = (aim - cam.location).to_track_quat("-Z", "Y").to_euler()
            sc.render.filepath = f"{OUT}/{kind}-{t.name}-{view}/"
            bpy.ops.render.render(animation=True)
        done.append(t.name)
    rig.animation_data.action = bpy.data.actions.get(f"{kind}:idle")
    result[kind] = done
for c in bpy.data.collections:
    c.hide_render = False
