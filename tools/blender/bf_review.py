# Review renders for the Totem and Draconic clips (wiz-war-pjh.1.23, pjh.1.24, stage 4), on source/bf-rigged.blend:
# the creatures' clips through creature_clip_review.py into review/art/<totem|draconic>/anim/frames/, and each
# spirit's idle loop at three-quarters into review/art/totem/anim/frames/spirit-<animal>-idle-34/.
import math

import bpy
from mathutils import Vector

g = globals()
SHARE = g.get("SHARE", "Y:/wiz-war-art")
for kind, area in (("totem-spirit", "totem"), ("drake", "draconic")):
    exec(open(f"{SHARE}/scripts/creature_clip_review.py").read(),
         {"SHARE": SHARE, "REVIEW_KINDS": [kind], "REVIEW_OFFSET": {"totem-spirit": -1.0, "drake": 1.0}, "REVIEW_OUT": f"{SHARE}/review/art/{area}/anim/frames"})
sc = bpy.context.scene
cam = bpy.data.objects["clip-cam"]
sc.camera = cam
xs = {a: -2.75 + i * 1.1 for i, a in enumerate(["bear", "cat", "owl", "raven", "serpent", "wolf"])}
for a, x in xs.items():
    for c in bpy.data.collections:
        if c.name.startswith(("creature-", "relic-", "ref-", "spirit-")):
            c.hide_render = c.name != f"spirit-{a}"
    sc.frame_start, sc.frame_end = 0, 60
    aim = Vector((x, 0, 0.3))
    cam.location = aim + Vector((math.sin(math.radians(40)), -math.cos(math.radians(40)), 0.45)) * 1.4
    cam.rotation_euler = (aim - cam.location).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = f"{SHARE}/review/art/totem/anim/frames/spirit-{a}-idle-34/"
    bpy.ops.render.render(animation=True)
for c in bpy.data.collections:
    c.hide_render = False
result = {"ok": True}
