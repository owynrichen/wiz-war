# Staging for the Swap Sectors card illustration, second concept (Owyn 2026-12-14, wiz-war-420k.11): an aerial view
# of the whole dungeon, four sector boards on a plateau with cliffs dropping away on every side. Two sectors (the
# north-west and the south-east) are torn loose and swap places in mid-air, their walls, wizards, a creature, a
# treasure and items riding on them, while more wizards and items tumble through the air between them.
# Renders review/cards/ill-swap-sectors-v3.png (a high three-quarter view) and -v4.png (lower and closer, looking
# across the lifted chunks), the staging the v3 and v4 variants in data/art/card-illustrations.json are painted from.
import math
import random

import bpy
from mathutils import Euler, Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
rnd = random.Random(7)
S = 5.14  # a sector board, edge to edge


def srgb(h):
    h = h.lstrip("#")
    return [(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4) for c in (int(h[i : i + 2], 16) / 255 for i in (0, 2, 4))]


def mat(name, hexc, rough=0.9):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*srgb(hexc), 1)
    b.inputs["Roughness"].default_value = rough
    return m


def load_obj(blend, name):
    with bpy.data.libraries.load(f"{SHARE}/source/{blend}", link=False) as (src, dst):
        dst.objects = [name]
    o = dst.objects[0]
    bpy.context.scene.collection.objects.link(o)
    return o


def load_col(blend, name):
    col = bpy.data.collections.get(name)
    if col is None:
        with bpy.data.libraries.load(f"{SHARE}/source/{blend}", link=False) as (src, dst):
            dst.collections = [name]
        col = dst.collections[0]
    return col


def instance(col, parent, loc, rot=(0, 0, 0), scale=1.0):
    e = bpy.data.objects.new(f"i-{col.name}", None)
    e.instance_type, e.instance_collection = "COLLECTION", col
    bpy.context.scene.collection.objects.link(e)
    e.parent = parent
    e.location, e.rotation_euler, e.scale = loc, Euler([math.radians(a) for a in rot]), (scale,) * 3
    return e


# the wizard, shown as a few looks (kit parts by name), each its own copy of the collection
def wizard(look, colour):
    with bpy.data.libraries.load(f"{SHARE}/source/wizard.blend", link=False) as (src, dst):
        dst.collections = ["wizard"]
    col = dst.collections[0]
    keep = {"head", "hands", "boots", "base"} | set(look)
    for o in [o for o in col.all_objects if o is not None]:
        n = o.name.split(".")[0]
        if o.type == "MESH":
            o.hide_render = n not in keep and not n.startswith("body-")
            if n.startswith("body-") and n != look[0]:
                o.hide_render = True
            if n == "base":
                o.hide_render = True
            for s in o.material_slots:
                if s.material and s.material.name.split(".")[0] == "team":
                    m = s.material.copy()
                    m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*srgb(colour), 1)
                    s.material = m
    return col


LOOKS = [(("body-male", "hat-pointed", "robe-long", "prop-staff"), "#c0392b"), (("body-female", "hat-floppy", "robe-belted", "prop-book"), "#2e86c1"),
         (("body-male", "hat-mushroom", "robe-cloak", "prop-lantern"), "#27ae60"), (("body-female", "hat-pointed", "robe-cloak", "prop-staff"), "#d68910"),
         (("body-male", "hat-floppy", "robe-belted", "prop-flame"), "#8e44ad")]
wiz = [wizard(l, c) for l, c in LOOKS]
wall = load_col("wall.blend", "wall")
treasure = load_col("treasure.blend", "treasure")
rock = load_col("items.blend", "item-large-rock")
blade = load_col("items.blend", "item-wizardblade")
gem = load_col("items.blend", "item-powerstone")
grendel = load_col("mythology-rigged.blend", "creature-grendel")
boggart = load_col("mythology-rigged.blend", "creature-boggart")
for c in (wall, treasure, rock, blade, gem, grendel, boggart, *wiz):
    if c.name in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.unlink(c)

# the four sectors: (floor, centre); NW and SE lift and swap
floors = [("board-blue-A.blend", "floor-blue-A", (-S / 2, S / 2)), ("board-red-B.blend", "floor-red-B", (S / 2, S / 2)),
          ("board-green-A.blend", "floor-green-A", (-S / 2, -S / 2)), ("board-yellow-B.blend", "floor-yellow-B", (S / 2, -S / 2))]
sectors = []
for blend, name, (cx, cy) in floors:
    root = bpy.data.objects.new(f"sector-{name}", None)
    bpy.context.scene.collection.objects.link(root)
    root.location = (cx, cy, 0)
    f = load_obj(blend, name)
    f.parent, f.location = root, (0, 0, 0)
    sectors.append(root)
    # its walls: a few on its square edges
    for i in range(5):
        ax = rnd.random() < 0.5
        k = rnd.randint(-2, 2)
        j = rnd.randint(-2, 1) + 0.5
        instance(wall, root, ((k, j, 0.09) if ax else (j, k, 0.09)), (0, 0, 90 if ax else 0))
# rock under each lifted sector: a ragged earth chunk hanging beneath it; the holes they left are dark pits
earth = mat("earth", "#4a3a2c")
for root in (sectors[0], sectors[3]):
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=S * 0.5, radius2=S * 0.12, depth=1.4, location=(0, 0, -0.8), rotation=(math.radians(180), 0, math.radians(22.5)))
    c = bpy.context.view_layer.objects.active
    c.data.materials.append(earth)
    c.parent = root
    c.location = (0, 0, -0.8)
    bpy.ops.mesh.primitive_plane_add(size=S, location=(root.location.x, root.location.y, -0.02))
    bpy.context.view_layer.objects.active.data.materials.append(mat("pit", "#0d0a10"))

# the plateau: one rough rock block under the whole board, its sides dropping away as cliffs on all four sides
rockm = mat("cliff", "#6b5a4a")
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, -3.06))
c = bpy.context.view_layer.objects.active
c.scale = (S * 2 + 0.6, S * 2 + 0.6, 6.0)
c.data.materials.append(rockm)
c.modifiers.new("sub", "SUBSURF").levels = 4
c.modifiers["sub"].subdivision_type = "SIMPLE"
d = c.modifiers.new("rough", "DISPLACE")
t = bpy.data.textures.new("cliff-noise", "CLOUDS")
t.noise_scale = 0.9
d.texture, d.strength, d.direction = t, 0.45, "X"
bpy.ops.mesh.primitive_plane_add(size=60, location=(0, 0, -6))
bpy.context.view_layer.objects.active.data.materials.append(mat("mist", "#8a93a8"))

# who stands where: wizards, a creature and things on every sector
for i, root in enumerate(sectors):
    instance(wiz[i], root, (rnd.uniform(-1.6, 1.6), rnd.uniform(-1.6, 1.6), 0.09), (0, 0, rnd.uniform(0, 360)), 1.0)
    instance(treasure if i % 2 else rock, root, (rnd.uniform(-2, 2), rnd.uniform(-2, 2), 0.09), (0, 0, rnd.uniform(0, 360)))
instance(grendel, sectors[0], (1.2, -0.8, 0.09), (0, 0, 200))
instance(boggart, sectors[3], (-1.0, 1.1, 0.09), (0, 0, 30))

# the swap: NW rises and sweeps toward SE, SE toward NW, passing each other in mid-air, tilting and turning
nw, se = sectors[0], sectors[3]
nw.location = (-S * 0.42, S * 0.28, 3.2)
nw.rotation_euler = Euler((math.radians(8), math.radians(-12), math.radians(28)))
se.location = (S * 0.45, -S * 0.38, 1.3)
se.rotation_euler = Euler((math.radians(-10), math.radians(9), math.radians(-24)))
# everybody else in the air: wizards, items and loose walls flying between them
for i, (c, sc) in enumerate(((wiz[4], 1.0), (blade, 1.3), (gem, 1.4), (rock, 1.2), (wall, 0.7), (treasure, 0.9), (wiz[1], 1.0))):
    t = (i + 1) / 8
    p = Vector((-S * 0.6 + S * 1.3 * t + rnd.uniform(-0.6, 0.6), S * 0.4 - S * 0.9 * t + rnd.uniform(-0.6, 0.6), 1.2 + 2.2 * math.sin(math.pi * t) + rnd.uniform(-0.3, 0.3)))
    instance(c, None, p, (rnd.uniform(-60, 60), rnd.uniform(-60, 60), rnd.uniform(0, 360)), sc)

# light, sky and the cameras
sc = bpy.context.scene
sc.render.engine = "BLENDER_EEVEE"
sc.world = sc.world or bpy.data.worlds.new("w")
sc.world.use_nodes = True
sc.world.node_tree.nodes["Background"].inputs["Color"].default_value = (*srgb("#9fb3d6"), 1)
sc.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.8
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 3.5
sun.rotation_euler = (math.radians(40), 0, math.radians(35))
sc.collection.objects.link(sun)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
sc.camera = cam
sc.render.resolution_x, sc.render.resolution_y = 1340, 714
for vid, loc, aim, lens in (("v3", (9.5, -12.5, 13.5), (0, 0, 0.8), 24), ("v4", (6.5, -8.5, 4.2), (0, 0.5, 1.6), 20)):
    cam.location = loc
    cam.data.lens = lens
    cam.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = f"{SHARE}/review/cards/ill-swap-sectors-{vid}.png"
    bpy.ops.render.render(write_still=True)
result = {"ok": True}
