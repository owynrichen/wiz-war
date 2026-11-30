# Review renders for the table artifacts (wiz-war-8ew.43.1): a lineup of the whole kit and a close-up of each,
# into review/table/artifacts/. Moves the artifacts apart for the lineup and back to the origin afterwards (the
# export needs every one at the origin). Eevee, so it's quick; run from table_artifacts_job.py ("render").
import math

import bpy
from mathutils import Vector

S = globals().get("SHARE", "Y:/wiz-war-art")
OUT = S + "/review/table/artifacts"
SUFFIX = globals().get("SUFFIX", "")
ONLY = globals().get("ONLY")
scene = bpy.context.scene
col = bpy.data.collections["artifacts"]
obs = [o for o in col.objects if o.type == "MESH"]
obs.sort(key=lambda o: o.name)

scene.render.engine = "BLENDER_EEVEE"
scene.render.resolution_x, scene.render.resolution_y = 1600, 1000
scene.render.film_transparent = False
scene.view_settings.view_transform = "Standard"
w = scene.world or bpy.data.worlds.new("World")
scene.world = w
w.use_nodes = True
w.node_tree.nodes["Background"].inputs["Color"].default_value = (0.05, 0.04, 0.035, 1)
w.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0


def obj(name, data):
    o = bpy.data.objects.get(name)
    if o is None:
        o = bpy.data.objects.new(name, data)
        scene.collection.objects.link(o)
    return o


# a tabletop of dark wood, a key light and a fill
floor_me = bpy.data.meshes.get("review-floor") or bpy.data.meshes.new("review-floor")
if not floor_me.vertices:
    floor_me.from_pydata([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [], [(0, 1, 2, 3)])
fm = bpy.data.materials.get("review-floor") or bpy.data.materials.new("review-floor")
fm.use_nodes = True
fm.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.09, 0.05, 0.03, 1)
fm.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.7
if not floor_me.materials:
    floor_me.materials.append(fm)
obj("review-floor", floor_me)
key = obj("review-key", bpy.data.lights.get("review-key") or bpy.data.lights.new("review-key", "SUN"))
key.data.energy = 3.5
key.rotation_euler = (math.radians(50), 0, math.radians(30))
fill = obj("review-fill", bpy.data.lights.get("review-fill") or bpy.data.lights.new("review-fill", "SUN"))
fill.data.energy = 1.0
fill.rotation_euler = (math.radians(60), 0, math.radians(-150))
cam = obj("review-cam", bpy.data.cameras.get("review-cam") or bpy.data.cameras.new("review-cam"))
scene.camera = cam


def aim(target, dist, elev, azim, lens=50):
    cam.data.lens = lens
    d = Vector((math.cos(math.radians(elev)) * math.sin(math.radians(azim)), -math.cos(math.radians(elev)) * math.cos(math.radians(azim)), math.sin(math.radians(elev))))
    cam.location = target + d * dist
    cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()


def size(o):
    return max(o.dimensions.x, o.dimensions.y, o.dimensions.z)


done = []
# close-ups: each artifact alone at the origin
for o in obs:
    if ONLY and o.name not in ONLY:
        continue
    for x in obs:
        x.hide_render = x is not o
    s = size(o)
    aim(Vector((0, 0, o.dimensions.z * 0.4)), s * 3.0, 35, 20)
    scene.render.filepath = f"{OUT}/{o.name}{SUFFIX}.png"
    bpy.ops.render.render(write_still=True)
    done.append(o.name)

# the lineup: four rows across, sorted by name, each artifact in its own slot
for x in obs:
    x.hide_render = False
cols, gap = 5, 0.8
rows, xs = [], []
for i in range(0, len(obs), cols):
    rows.append(obs[i : i + cols])
y = 0.0
for row in rows:
    depth = max(o.dimensions.y for o in row)
    widths = [o.dimensions.x for o in row]
    total = sum(widths) + gap * (len(row) - 1)
    x = -total / 2
    for o, wd in zip(row, widths):
        o.location = (x + wd / 2, y, 0)
        x += wd + gap
    y += depth + gap
centre = Vector((0, (y - gap) / 2 - 1, 0))
aim(centre, 42, 40, 0, 50)
scene.render.filepath = f"{OUT}/lineup{SUFFIX}.png"
bpy.ops.render.render(write_still=True)
aim(centre, 40, 89, 0, 50)
scene.render.filepath = f"{OUT}/lineup-top{SUFFIX}.png"
bpy.ops.render.render(write_still=True)
for o in obs:
    o.location = (0, 0, 0)
for n in ("review-floor", "review-key", "review-fill", "review-cam"):
    o = bpy.data.objects.get(n)
    if o:
        bpy.data.objects.remove(o, do_unlink=True)
result = {"closeups": len(done), "lineup": True}
