# Mythology creature and relic blockouts (Bestial Forces, wiz-war-pjh.1.21): primitive shapes for proportion, size and
# silhouette review before modelling, texturing and rigging (each stage approved by Owyn). Chibi like the wizards
# (about 2.5 heads tall), facing -Y, origin at the base centre on the floor, 1 unit = 1 square. Each creature is a
# collection "creature-<kind>"; its parts are named for the bones they will follow (head, spine, arm.L, ...), so the
# rig in the next stage can weight them part by part. `team` marks the parts tinted with the controller's colour.
# Relics are "relic-<id>", dropped-item size (about 0.3 of a square). Run in Blender with SHARE set; renders to
# review/art/mythology/blockout/ and saves source/mythology-blockout.blend.
import math
import os

import bpy
from mathutils import Euler, Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
OUT = f"{SHARE}/review/art/mythology/blockout"
os.makedirs(OUT, exist_ok=True)


def srgb(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def mat(name, colour, rough=0.8, emit=0.0, metal=0.0):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*srgb(colour), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*srgb(colour), 1)
        b.inputs["Emission Strength"].default_value = emit
    return m


TEAM = None


class Kit:
    """Adds primitives to one collection; every part is named for the bone that will carry it."""

    def __init__(self, cid, x=0.0):
        self.col = bpy.data.collections.new(cid)
        bpy.context.scene.collection.children.link(self.col)
        self.x = x

    def _link(self, name, m, smooth=True):
        o = bpy.context.view_layer.objects.active
        o.name = name
        o.data.materials.append(m)
        if smooth:
            for p in o.data.polygons:
                p.use_smooth = True
        for c in o.users_collection:
            c.objects.unlink(o)
        self.col.objects.link(o)
        o.location.x += self.x
        return o

    def ball(self, name, m, at, r, scale=(1, 1, 1), rot=(0, 0, 0), segs=16):
        bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=at, rotation=tuple(math.radians(a) for a in rot), segments=segs, ring_count=max(6, segs // 2))
        o = self._link(name, m)
        o.scale = scale
        return o

    def limb(self, name, m, a, b, r0, r1=None, segs=10):
        """A tapered cylinder from a to b with rounded ends."""
        a, b = Vector(a), Vector(b)
        d = b - a
        bpy.ops.mesh.primitive_cone_add(vertices=segs, radius1=r0, radius2=r1 if r1 is not None else r0, depth=d.length, location=tuple((a + b) / 2), rotation=tuple(d.to_track_quat("Z", "Y").to_euler()))
        o = self._link(name, m)
        for p, r in ((a, r0), (b, r1 if r1 is not None else r0)):
            bpy.ops.mesh.primitive_uv_sphere_add(radius=r, location=tuple(p), segments=segs, ring_count=6)
            self._link(name + "-end", m)
        return o

    def box(self, name, m, at, size, rot=(0, 0, 0)):
        bpy.ops.mesh.primitive_cube_add(size=1, location=at, rotation=tuple(math.radians(a) for a in rot))
        o = self._link(name, m, smooth=False)
        o.scale = size
        return o

    def cone(self, name, m, at, r0, r1, depth, rot=(0, 0, 0), segs=12):
        bpy.ops.mesh.primitive_cone_add(vertices=segs, radius1=r0, radius2=r1, depth=depth, location=at, rotation=tuple(math.radians(a) for a in rot))
        return self._link(name, m)

    def torus(self, name, m, at, R, r, rot=(0, 0, 0)):
        bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=r, location=at, rotation=tuple(math.radians(a) for a in rot), major_segments=20, minor_segments=8)
        return self._link(name, m)


def eyes(k, z, y, dx, r, white="#f4efe2", pupil="#1b1410", glow=0.0):
    for s in (-1, 1):
        k.ball("head", mat("bo-eye-white" if not glow else "bo-eye-glow", white, 0.3, glow), (s * dx, y, z), r, scale=(1, 0.6, 1))
        k.ball("head", mat("bo-pupil", pupil, 0.3), (s * dx * 1.02, y - r * 0.55, z), r * 0.5, scale=(1, 0.5, 1))


def grendel(x):
    # a hulking, hunched swamp brute: huge shoulders and long knuckle-dragging arms with claws, a small head low
    # between the shoulders, shaggy hair down the back, an underbite with tusks, a team-coloured rope belt
    k = Kit("creature-grendel", x)
    skin, hair, claw, cloth = mat("bo-grendel-skin", "#6f8a5a"), mat("bo-grendel-hair", "#3b3a2a"), mat("bo-claw", "#e6dcc0", 0.5), mat("bo-hide", "#5a4632")
    k.ball("hips", skin, (0, 0.02, 0.3), 0.17, scale=(1.1, 0.95, 0.9))
    k.ball("spine", skin, (0, 0.0, 0.5), 0.24, scale=(1.35, 1.0, 0.95), rot=(18, 0, 0))  # massive hunched chest
    k.ball("spine", hair, (0, 0.1, 0.6), 0.2, scale=(1.3, 0.8, 0.8))  # shaggy back
    k.ball("head", skin, (0, -0.14, 0.58), 0.12, scale=(1.05, 1.0, 0.95))
    k.ball("head", skin, (0, -0.22, 0.53), 0.07, scale=(1.4, 0.8, 0.7))  # jutting jaw
    for s in (-1, 1):
        k.cone("head", claw, (s * 0.045, -0.27, 0.58), 0.014, 0.0, 0.05)  # tusks
    eyes(k, 0.61, -0.24, 0.045, 0.022, white="#f2d36a", glow=1.5)
    k.ball("head", hair, (0, -0.05, 0.69), 0.1, scale=(1.3, 1.1, 0.6))
    k.torus("hips", TEAM, (0, 0.0, 0.33), 0.17, 0.022, rot=(0, 0, 0))  # rope belt
    k.box("hips", cloth, (0, -0.12, 0.22), (0.22, 0.04, 0.16))  # hide loincloth
    for s in (-1, 1):
        k.ball(f"upperarm.{'L' if s > 0 else 'R'}", skin, (s * 0.3, -0.02, 0.6), 0.11)  # shoulders
        k.limb(f"upperarm.{'L' if s > 0 else 'R'}", skin, (s * 0.32, -0.04, 0.56), (s * 0.36, -0.08, 0.34), 0.08, 0.07)
        k.limb(f"forearm.{'L' if s > 0 else 'R'}", skin, (s * 0.36, -0.08, 0.34), (s * 0.36, -0.12, 0.12), 0.075, 0.09)
        k.ball(f"hand.{'L' if s > 0 else 'R'}", skin, (s * 0.36, -0.14, 0.07), 0.08, scale=(1, 1.1, 0.8))
        for c in range(3):
            k.cone(f"hand.{'L' if s > 0 else 'R'}", claw, (s * (0.32 + c * 0.04), -0.21, 0.04), 0.012, 0.0, 0.06, rot=(70, 0, 0))
        k.limb(f"thigh.{'L' if s > 0 else 'R'}", skin, (s * 0.1, 0.0, 0.26), (s * 0.13, -0.01, 0.08), 0.075, 0.065)
        k.ball(f"foot.{'L' if s > 0 else 'R'}", skin, (s * 0.14, -0.05, 0.04), 0.07, scale=(1, 1.4, 0.6))
    return k


def genie(x):
    # a floating djinn of smoke and ember: copper-bronze skin, a big team-coloured turban with a gem, a curled beard,
    # arms folded with gold bracers, his body tapering into a swirl of amber smoke rising from a small brass lamp
    # (deliberately not blue and topknotted, so he reads as our own design)
    k = Kit("creature-genie", x)
    skin, smoke, gold, cloth = mat("bo-genie-skin", "#b9744a"), mat("bo-genie-smoke", "#f0c27a", 0.4, 0.6), mat("bo-gold", "#e2b54a", 0.35, 0, 0.8), mat("bo-genie-hair", "#1d1b2e")
    k.ball("lamp", gold, (0, -0.02, 0.05), 0.08, scale=(1.4, 0.9, 0.6))  # brass lamp
    k.cone("lamp", gold, (0, -0.15, 0.08), 0.025, 0.01, 0.12, rot=(-70, 0, 0))  # spout
    k.torus("lamp", gold, (0, 0.11, 0.07), 0.035, 0.01, rot=(90, 0, 90))  # handle
    for i, (z, r) in enumerate(((0.14, 0.04), (0.22, 0.06), (0.31, 0.08), (0.39, 0.1))):  # the smoke tail
        k.ball("hips", smoke, (0.02 * math.sin(i * 1.7), -0.02 + 0.01 * i, z), r, scale=(1.1, 1, 0.9))
    k.ball("spine", skin, (0, 0.0, 0.53), 0.17, scale=(1.35, 0.95, 1.0))
    k.torus("hips", TEAM, (0, 0.0, 0.42), 0.13, 0.03)  # sash
    k.ball("head", skin, (0, -0.02, 0.76), 0.11)
    k.ball("head", TEAM, (0, 0.0, 0.85), 0.11, scale=(1.15, 1.1, 0.75))  # turban
    k.ball("head", mat("bo-gem", "#4fe0c0", 0.2, 1.0), (0, -0.115, 0.85), 0.022)  # turban gem
    eyes(k, 0.78, -0.11, 0.04, 0.02)
    k.ball("head", cloth, (0, -0.1, 0.68), 0.05, scale=(1.3, 0.8, 1.1))  # curled beard
    k.cone("head", cloth, (0, -0.12, 0.61), 0.03, 0.0, 0.06, rot=(180, 0, 0))
    for s in (-1, 1):
        k.torus("head", gold, (s * 0.11, -0.01, 0.73), 0.018, 0.005, rot=(0, 90, 0))
        k.ball(f"upperarm.{'L' if s > 0 else 'R'}", skin, (s * 0.22, 0.0, 0.62), 0.07)
        k.limb(f"upperarm.{'L' if s > 0 else 'R'}", skin, (s * 0.23, -0.01, 0.6), (s * 0.2, -0.08, 0.47), 0.055, 0.05)
        k.limb(f"forearm.{'L' if s > 0 else 'R'}", skin, (s * 0.2, -0.09, 0.47), (-s * 0.06, -0.14, 0.52), 0.048, 0.045)  # folded
        k.torus(f"forearm.{'L' if s > 0 else 'R'}", gold, (s * 0.1, -0.12, 0.5), 0.05, 0.012, rot=(0, 90, 0))  # bracers
    return k


def boggart(x):
    # a small, sly household goblin: big bat ears, a long nose, a team-coloured nightcap with a bobble, a patched coat,
    # bare long-toed feet and a sack over the shoulder (for the treasure it carries)
    k = Kit("creature-boggart", x)
    skin, coat, sack = mat("bo-boggart-skin", "#9aa25a"), mat("bo-boggart-coat", "#6b4a33"), mat("bo-sack", "#c9a86a")
    k.ball("hips", coat, (0, 0, 0.13), 0.1, scale=(1, 0.9, 1.0))
    k.ball("spine", coat, (0, 0, 0.21), 0.09, scale=(1.05, 0.9, 1))
    k.ball("head", skin, (0, -0.02, 0.33), 0.1, scale=(1.05, 1, 0.95))
    k.cone("head", skin, (0, -0.13, 0.32), 0.025, 0.008, 0.07, rot=(-80, 0, 0))  # long nose
    eyes(k, 0.355, -0.085, 0.04, 0.024, white="#f6e98a")
    for s in (-1, 1):
        k.ball("head", skin, (s * 0.12, 0.0, 0.36), 0.06, scale=(1.4, 0.3, 1), rot=(0, s * -20, 0))  # ears
    k.cone("head", TEAM, (0.02, 0.02, 0.45), 0.09, 0.0, 0.16, rot=(-25, 0, 0))  # nightcap
    k.ball("head", mat("bo-white", "#f2efe6"), (0.02, 0.09, 0.51), 0.025)
    k.ball("back", sack, (0.06, 0.1, 0.26), 0.08, scale=(1, 0.9, 1.1))
    for s in (-1, 1):
        k.limb(f"upperarm.{'L' if s > 0 else 'R'}", skin, (s * 0.09, -0.0, 0.24), (s * 0.13, -0.04, 0.14), 0.022)
        k.ball(f"hand.{'L' if s > 0 else 'R'}", skin, (s * 0.13, -0.05, 0.12), 0.03)
        k.limb(f"thigh.{'L' if s > 0 else 'R'}", skin, (s * 0.04, 0, 0.07), (s * 0.05, -0.01, 0.02), 0.022)
        k.ball(f"foot.{'L' if s > 0 else 'R'}", skin, (s * 0.05, -0.04, 0.015), 0.03, scale=(1, 1.8, 0.5))
    return k


def minotaur(x):
    # a stocky chibi bull-man: a big bull head with wide curved horns and a brass nose ring, a deep chest, a
    # team-coloured kilt with a bronze belt, hooves, and a heavy labrys (double axe) in one hand
    k = Kit("creature-minotaur", x)
    fur, dark, horn, bronze = mat("bo-mino-fur", "#7a4a30"), mat("bo-mino-dark", "#3c261a"), mat("bo-horn", "#efe3c4", 0.5), mat("bo-bronze", "#b8873a", 0.35, 0, 0.8)
    k.ball("hips", fur, (0, 0, 0.27), 0.14)
    k.ball("spine", fur, (0, 0, 0.45), 0.2, scale=(1.25, 0.95, 1.0))
    k.cone("hips", TEAM, (0, 0, 0.22), 0.17, 0.14, 0.14)  # kilt
    k.torus("hips", bronze, (0, 0, 0.3), 0.14, 0.02)
    k.ball("head", fur, (0, -0.06, 0.66), 0.13, scale=(1.0, 1.05, 0.95))
    k.ball("head", mat("bo-muzzle", "#d1a98a"), (0, -0.17, 0.62), 0.07, scale=(1.2, 0.8, 0.8))
    k.torus("head", bronze, (0, -0.22, 0.59), 0.025, 0.006, rot=(90, 0, 0))  # nose ring
    eyes(k, 0.69, -0.15, 0.06, 0.02, white="#f8e9d0")
    for s in (-1, 1):
        # horns: out and up
        k.limb("head", horn, (s * 0.11, -0.04, 0.73), (s * 0.24, -0.02, 0.8), 0.03, 0.02)
        k.cone("head", horn, (s * 0.27, -0.02, 0.86), 0.02, 0.0, 0.1, rot=(0, s * 20, 0))
        k.ball("head", fur, (s * 0.13, -0.0, 0.66), 0.035, scale=(1.4, 0.4, 0.8))  # ears
        k.ball(f"upperarm.{'L' if s > 0 else 'R'}", fur, (s * 0.24, 0, 0.53), 0.08)
        k.limb(f"upperarm.{'L' if s > 0 else 'R'}", fur, (s * 0.25, 0, 0.5), (s * 0.29, -0.04, 0.34), 0.06, 0.055)
        k.ball(f"hand.{'L' if s > 0 else 'R'}", dark, (s * 0.3, -0.06, 0.3), 0.05)
        k.limb(f"thigh.{'L' if s > 0 else 'R'}", fur, (s * 0.08, 0, 0.18), (s * 0.09, -0.01, 0.06), 0.06, 0.05)
        k.cone(f"foot.{'L' if s > 0 else 'R'}", dark, (s * 0.09, -0.02, 0.03), 0.055, 0.05, 0.06)  # hooves
    # labrys in the right hand
    k.limb("hand.R", mat("bo-wood", "#6b4a2a"), (-0.3, -0.06, 0.12), (-0.3, -0.06, 0.62), 0.015)
    for s in (-1, 1):
        k.box("hand.R", bronze, (-0.3 + s * 0.07, -0.06, 0.56), (0.1, 0.02, 0.14))
    return k


def relics(x):
    out = []
    gold, blue, leather, wing = mat("bo-gold", "#e2b54a", 0.35, 0, 0.8), mat("bo-lapis", "#2a4fa8", 0.4), mat("bo-leather", "#8a5a34"), mat("bo-feather", "#f4f1e8")
    iron, wood, brass = mat("bo-iron", "#7c8088", 0.4, 0, 0.7), mat("bo-wood", "#6b4a2a"), mat("bo-brass", "#c99a3e", 0.35, 0, 0.8)
    # Eye of Horus: a gold amulet disc with the eye in lapis, on a short chain loop
    k = Kit("relic-eye-of-horus", x)
    k.cone("item", gold, (0, 0, 0.012), 0.11, 0.11, 0.024, segs=24)
    k.ball("item", blue, (0, 0, 0.03), 0.06, scale=(1.4, 0.7, 0.15))
    k.ball("item", gold, (0, 0, 0.034), 0.022, scale=(1, 1, 0.2))
    k.torus("item", gold, (0, 0.14, 0.01), 0.04, 0.008)
    out.append(k)
    # Hermes' Sandals: a pair of sandals with little white wings at the heels
    k = Kit("relic-hermes-sandals", x + 0.5)
    for s in (-1, 1):
        k.box("item", leather, (s * 0.06, 0, 0.01), (0.07, 0.18, 0.02))
        for z in (0.03, 0.05):
            k.box("item", leather, (s * 0.06, -0.03 + z, 0.03), (0.075, 0.012, 0.04))
        k.ball("item", wing, (s * 0.11, 0.06, 0.06), 0.045, scale=(0.3, 1, 0.6), rot=(30, 0, 0))
    out.append(k)
    # Ilmarinen's Astrolabe: a brass disc with an engraved rim, a rotating star map and a pointer
    k = Kit("relic-astrolabe", x + 1.0)
    k.cone("item", brass, (0, 0, 0.01), 0.12, 0.12, 0.02, segs=28)
    k.torus("item", brass, (0, 0, 0.022), 0.105, 0.01)
    k.cone("item", mat("bo-night", "#1d2a55", 0.4), (0, 0, 0.024), 0.085, 0.085, 0.006, segs=24)
    k.box("item", brass, (0, 0, 0.03), (0.2, 0.012, 0.006), rot=(0, 0, 30))
    k.torus("item", brass, (0, 0.14, 0.01), 0.025, 0.007, rot=(90, 0, 0))
    out.append(k)
    # Thor's Hammer: a short-handled war hammer with a chunky runed iron head, lying on its side
    k = Kit("relic-thors-hammer", x + 1.5)
    k.box("item", iron, (0, 0.06, 0.05), (0.18, 0.09, 0.09))
    k.limb("item", wood, (0, 0.0, 0.03), (0, -0.16, 0.03), 0.018)
    k.torus("item", leather, (0, -0.17, 0.03), 0.02, 0.006, rot=(90, 0, 0))
    k.box("item", mat("bo-rune", "#6fd3ff", 0.4, 2.0), (0, 0.015, 0.05), (0.06, 0.002, 0.04))
    out.append(k)
    return out


def wizard_ref(x):
    """The game's wizard, for scale (look: pointed hat, long robe, staff)."""
    with bpy.data.libraries.load(f"{SHARE}/source/wizard.blend", link=False) as (src, dst):
        dst.collections = ["wizard"]
    col = dst.collections[0]
    col.name = "ref-wizard"
    bpy.context.scene.collection.children.link(col)
    keep = {"head", "hands", "boots", "body-male", "hat-pointed", "robe-long", "prop-staff", "base"}
    for o in col.all_objects:
        if o.type == "MESH":
            o.hide_render = o.hide_viewport = o.name.split(".")[0] not in keep
        if o.parent is None:
            o.location.x += x
    return col


def tris(col):
    return sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in col.objects if o.type == "MESH")


TEAM = mat("team", "#c0392b", 0.6)  # shown red in review; the client tints it
cols = {"grendel": grendel(-1.6), "genie": genie(-0.55), "boggart": boggart(0.45), "minotaur": minotaur(1.4)}
ref = wizard_ref(2.4)
rel = relics(-1.2)
for k in rel:
    for o in k.col.objects:
        o.location.y += 1.4
result = {"tris": {n: tris(k.col) for n, k in cols.items()}, "relic_tris": {k.col.name: tris(k.col) for k in rel}}

# ---- review renders
sc = bpy.context.scene
sc.render.engine = "BLENDER_EEVEE"
sc.world = sc.world or bpy.data.worlds.new("w")
sc.world.use_nodes = True
sc.world.node_tree.nodes["Background"].inputs["Color"].default_value = (*srgb("#2b2830"), 1)
sc.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 1.0
bpy.ops.mesh.primitive_plane_add(size=12, location=(0, 0.5, 0))
fl = bpy.context.view_layer.objects.active
fl.data.materials.append(mat("bo-floor", "#4a4650", 0.95))
# a 1-square grid under each creature, so their footprint reads
for cx in (-1.6, -0.55, 0.45, 1.4, 2.4):
    bpy.ops.mesh.primitive_plane_add(size=1, location=(cx, 0, 0.001))
    t = bpy.context.view_layer.objects.active
    t.data.materials.append(mat("bo-tile", "#5e5a66", 0.95))
    t.scale = (0.97, 0.97, 1)
sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
sun.data.energy = 3.0
sun.rotation_euler = (math.radians(45), 0, math.radians(25))
sc.collection.objects.link(sun)
cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
sc.collection.objects.link(cam)
sc.camera = cam


def shot(name, loc, aim, lens=50, ortho=None, res=(1800, 700)):
    sc.render.resolution_x, sc.render.resolution_y = res
    if ortho:
        cam.data.type, cam.data.ortho_scale = "ORTHO", ortho
    else:
        cam.data.type, cam.data.lens = "PERSP", lens
    cam.location = loc
    cam.rotation_euler = (Vector(aim) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    sc.render.filepath = f"{OUT}/{name}.png"
    bpy.ops.render.render(write_still=True)


shot("lineup-front", (0.4, -6.5, 1.3), (0.4, 0, 0.4), 45)
shot("lineup-34", (3.8, -5.0, 2.2), (0.4, 0, 0.35), 40)
shot("lineup-top", (0.4, 0, 6), (0.4, 0, 0), ortho=5.2, res=(1800, 520))
for n, cx in (("grendel", -1.6), ("genie", -0.55), ("boggart", 0.45), ("minotaur", 1.4)):
    for v, az in (("front", 0), ("34", 40), ("side", 90), ("back", 180)):
        a = math.radians(az)
        shot(f"{n}-{v}", (cx + math.sin(a) * 2.6, -math.cos(a) * 2.6, 1.0), (cx, 0, 0.36), 75, res=(900, 900))
shot("relics", (-0.45, 1.4, 2.2), (-0.45, 1.4, 0.0), ortho=2.0, res=(1600, 600))
bpy.ops.wm.save_as_mainfile(filepath=f"{SHARE}/source/mythology-blockout.blend")
