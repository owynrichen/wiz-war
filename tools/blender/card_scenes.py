# Card illustration staging (wiz-war-830.7.2 pilot): builds a scene per card from the game's own models, lights
# it dramatically and renders it, as the base for the painted card illustration (the render is then repainted,
# keeping its composition and characters). Run inside Blender from a timer job. Deterministic.
# Renders go to <share>/review/cards/<name>.png at 1600 x 850 (the card's illustration window is 670 x 357,
# about 1.88:1). Variant scenes vary the camera (angle, distance), the scale of the subjects and leave the
# setting open (no walls), so the repaint can place the scene anywhere.
#
# Scenes are made of: wizards (the wizard kit: look parts chosen per wizard, own team colour, posed on a frame of
# one of the kit's clips), forms, walls, the fireball effect's core, simple stone floors and glows.
import json
import math
import os

import bpy
from mathutils import Euler, Vector

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
SRC = f"{SHARE}/source"
OUT = f"{SHARE}/review/cards"
os.makedirs(OUT, exist_ok=True)


def srgb(h):
    c = [int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)]
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c)


def reset():
    # a timer job empties the file on the tick before (Blender loses its window context right after a reload)
    if not globals().get("FRESH"):
        bpy.ops.wm.read_homefile(use_empty=True)
    sc = bpy.context.scene
    sc.render.engine = "BLENDER_EEVEE"
    # the card's illustration window is about 670 x 357 (1.88:1); keep subjects inside its middle ~90%
    sc.render.resolution_x, sc.render.resolution_y = 1600, 850
    sc.render.film_transparent = False
    sc.view_settings.view_transform = "AgX"
    sc.view_settings.look = "AgX - Punchy" if "AgX - Punchy" in [i.identifier for i in sc.view_settings.bl_rna.properties["look"].enum_items] else "None"
    sc.world = bpy.data.worlds.new("world")
    sc.world.use_nodes = True
    sc.world.node_tree.nodes["Background"].inputs["Color"].default_value = (*srgb("#0d0a12"), 1)
    sc.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.6
    return sc


def append(blend, collection):
    """Append a collection from a source file; returns its new objects."""
    with bpy.data.libraries.load(f"{SRC}/{blend}", link=False) as (src, dst):
        dst.collections = [collection]
    col = dst.collections[0]
    bpy.context.scene.collection.children.link(col)
    return col


def recolour(col, team_hex, tag):
    """Give a model its own team material in this colour (copies, so two wizards can differ)."""
    mats = {}
    for o in [x for x in col.all_objects if x is not None]:
        if o.type != "MESH":
            continue
        for slot in o.material_slots:
            m = slot.material
            base = m.name.split(".")[0].split("@")[0] if m else ""  # creature files keep "team@creature-<kind>"
            if m and base in ("team", "team-glow"):
                key = m.name
                if key not in mats:
                    c = m.copy()
                    c.name = f"{base}-{tag}"
                    b = c.node_tree.nodes.get("Principled BSDF")
                    if b:
                        if c.name.startswith("team-glow"):
                            b.inputs["Emission Color"].default_value = (*srgb(team_hex), 1)
                        else:
                            # the baked shade multiplies over the flat colour, held in the Mix node's colour input
                            for n in c.node_tree.nodes:
                                if n.type == "MIX":
                                    for i in n.inputs:
                                        if i.name == "A" and not i.is_linked and i.type == "RGBA":
                                            i.default_value = (*srgb(team_hex), 1)
                            if not b.inputs["Base Color"].is_linked:
                                b.inputs["Base Color"].default_value = (*srgb(team_hex), 1)
                    mats[key] = c
                slot.material = mats[key]


def find_action(clip, tag):
    """The clip's action: "<tag>:<clip>" (also with a ".001"-style suffix), else the plain name (the wizard's)."""
    own = bpy.data.actions.get(f"{tag}:{clip}") or next((a for a in bpy.data.actions if a.name.split(".")[0] == f"{tag}:{clip}"), None)
    return own or bpy.data.actions.get(clip)


def pose(col, clip, frame, tag):
    rig = next(o for o in col.all_objects if o.type == "ARMATURE")
    act = find_action(clip, tag)
    rig.animation_data_create()
    for t in rig.animation_data.nla_tracks:
        t.mute = True
    rig.animation_data.action = act
    if hasattr(rig.animation_data, "action_slot") and act and act.slots:
        rig.animation_data.action_slot = act.slots[0]
    bpy.context.scene.frame_set(frame)
    return rig


def wizard(tag, team, look, clip, frame, at, turn):
    col = append("wizard.blend", "wizard")
    col.name = f"wizard-{tag}"
    keep = {"head", "hands", "boots"} | {f"{s}-{v}" for s, v in look.items()}  # no base: figures stand in the scene
    for o in [x for x in col.all_objects if x is not None]:
        if o.type == "MESH":
            o.hide_render = o.hide_viewport = o.name.split(".")[0] not in keep
    recolour(col, team, tag)
    rig = pose(col, clip, frame, tag)
    rig.location = at
    rig.rotation_euler = (0, 0, math.radians(turn))
    return col


def see_through(col, alpha=0.25, tint="#cfe8ff", glow=0.4, tag="ghost"):
    """Make a figure see-through (invisible wizards, glass statues): one translucent, faintly glowing material."""
    m = bpy.data.materials.new(f"see-through-{tag}")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*srgb(tint), 1)
    b.inputs["Alpha"].default_value = alpha
    b.inputs["Roughness"].default_value = 0.05
    b.inputs["Emission Color"].default_value = (*srgb(tint), 1)
    b.inputs["Emission Strength"].default_value = glow
    if "Transmission Weight" in b.inputs:
        b.inputs["Transmission Weight"].default_value = 0.8
    for attr, value in (("surface_render_method", "BLENDED"), ("blend_method", "BLEND")):
        if hasattr(m, attr):
            try:
                setattr(m, attr, value)
            except Exception:
                pass
    for o in [x for x in col.all_objects if x is not None and x.type == "MESH"]:
        for slot in o.material_slots:
            slot.material = m


def ring(at, radius, colour, flat=False, turn=0.0, strength=10):
    """A glowing ring with a bright swirling disc: a portal standing upright (facing `turn` degrees), or a hole in
    the floor when `flat`."""
    rot = (0, 0, math.radians(turn)) if flat else (math.radians(90), 0, math.radians(turn))
    bpy.ops.mesh.primitive_torus_add(major_radius=radius, minor_radius=radius * 0.09, location=at, rotation=rot)
    t = bpy.context.object
    bpy.ops.mesh.primitive_circle_add(radius=radius * 0.95, fill_type="NGON", location=at, rotation=rot)
    d = bpy.context.object
    for o, k in ((t, 1.0), (d, 0.45)):
        m = bpy.data.materials.new("ring")
        m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*srgb(colour), 1)
        b.inputs["Emission Color"].default_value = (*srgb(colour), 1)
        b.inputs["Emission Strength"].default_value = strength * k
        o.data.materials.append(m)
    return t, d


def floor(size=12, hexc="#5d5a63"):
    bpy.ops.mesh.primitive_plane_add(size=size)
    f = bpy.context.object
    m = bpy.data.materials.new("floor")
    m.use_nodes = True
    nt = m.node_tree
    b = nt.nodes["Principled BSDF"]
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 3.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*srgb("#2b2830"), 1)
    ramp.color_ramp.elements[1].color = (*srgb(hexc), 1)
    ramp.color_ramp.elements[0].position = 0.02
    ramp.color_ramp.elements[1].position = 0.08
    nt.links.new(vor.outputs["Distance"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.9
    f.data.materials.append(m)
    return f


def walls(spots):
    """Printed walls from the wall model: spots are (x, y, angle in degrees)."""
    col = append("wall.blend", "wall")
    bpy.context.scene.collection.children.unlink(col)  # not drawn itself; the instances below draw it
    out = []
    for x, y, a in spots:
        e = bpy.data.objects.new("wall-inst", None)
        e.instance_type = "COLLECTION"
        e.instance_collection = col
        e.location = (x, y, 0)
        e.rotation_euler = (0, 0, math.radians(a))
        bpy.context.scene.collection.objects.link(e)
        out.append(e)
    return out


def light(kind, at, colour, energy, size=0.3, aim=None):
    l = bpy.data.objects.new(f"{kind}-light", bpy.data.lights.new(f"{kind}-light", kind))
    l.data.color = srgb(colour)
    l.data.energy = energy
    if kind in ("POINT", "SPOT", "AREA"):
        l.data.shadow_soft_size = size
    l.location = at
    if aim:
        l.rotation_euler = (Vector(aim) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(l)
    return l


def glow_ball(at, radius, colour, strength):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=radius, location=at, segments=24, ring_count=12)
    o = bpy.context.object
    m = bpy.data.materials.new("glow")
    m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Emission Color"].default_value = (*srgb(colour), 1)
    b.inputs["Emission Strength"].default_value = strength
    b.inputs["Base Color"].default_value = (*srgb(colour), 1)
    o.data.materials.append(m)
    return o


def camera(at, aim, lens=40):
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.lens = lens
    cam.location = at
    cam.rotation_euler = (Vector(aim) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam


def render(name):
    sc = bpy.context.scene
    sc.render.filepath = f"{OUT}/{name}.png"
    bpy.ops.render.render(write_still=True)
    return sc.render.filepath


# ---------------------------------------------------------------------------------------------- scenes


def fireball():
    reset()
    floor()
    walls([(-0.5, 1.6, 0), (0.5, 1.6, 0), (1.5, 1.6, 0), (2.0, 1.1, 90), (-1.0, 1.1, 90)])
    # the caster, flinging the fireball; the target recoiling across the corridor
    wizard("a", "#c0392b", {"body": "male", "hat": "pointed", "robe": "cloak", "prop": "staff"}, "cast-target", 13, (-0.65, 0, 0), 70)
    wizard("b", "#2e6fd8", {"body": "female", "hat": "floppy", "robe": "long", "prop": "book"}, "hit-heavy", 4, (1.05, 0.3, 0), -110)
    with bpy.data.libraries.load(f"{SRC}/fx-fire.blend", link=False) as (src, dst):
        dst.objects = ["fx-fireball"]
    ball = dst.objects[0]
    bpy.context.scene.collection.objects.link(ball)
    ball.location = (0.35, 0.15, 0.5)
    ball.scale = (1.1, 1.1, 1.1)
    ball.rotation_euler = (Vector((-0.65, 0, 0.45)) - Vector(ball.location)).to_track_quat("Y", "Z").to_euler()  # tongues trail back to the caster
    glow_ball((0.35, 0.15, 0.5), 0.12, "#ffb347", 25)
    light("POINT", (0.35, 0.0, 0.6), "#ff8a2a", 120, 0.2)
    light("SUN", (0, 0, 5), "#8fa6ff", 0.6, aim=(0.5, 1, 0))
    light("AREA", (-2, -2, 2.5), "#ffd9a8", 60, 2.0, aim=(0, 0.3, 0.3))
    camera((0.1, -2.1, 0.75), (0.2, 0.3, 0.38), 34)
    return render("elemental-fireball")


def create_wall():
    reset()
    floor()
    walls([(-1.5, 1.6, 0), (2.5, 1.6, 0)])
    wizard("a", "#27ae60", {"body": "female", "hat": "mushroom", "robe": "belted", "prop": "lantern"}, "cast", 9, (-0.8, -0.2, 0), 60)
    # the wall, rising out of the floor in a burst of magic
    col = append("wall.blend", "wall")
    for o in [x for x in col.all_objects if x is not None]:
        o.location.z -= 0.12
        o.location.x += 0.6
        o.location.y += 0.3
        o.rotation_euler.z = math.radians(90)
    for k, (x, y, z) in enumerate(((0.45, 0.0, 0.05), (0.7, 0.6, 0.08), (0.55, -0.3, 0.03), (0.8, 0.1, 0.15))):
        glow_ball((x, y, z), 0.04 + 0.015 * k, "#7fd4ff", 15)
    light("POINT", (0.4, 0.0, 0.4), "#6fc3ff", 90, 0.4)
    light("SUN", (0, 0, 5), "#ffd6a0", 1.2, aim=(1, 1, 0))
    light("AREA", (-2, -2, 2.5), "#ffe2c0", 50, 2.0, aim=(0, 0.3, 0.3))
    camera((-0.6, -2.4, 0.9), (0.2, 0.3, 0.35), 36)
    return render("conjuring-create-wall")


def golem_form():
    reset()
    floor(hexc="#5f6658")
    walls([(-1.0, 1.4, 0), (0.0, 1.4, 0), (1.0, 1.4, 0)])
    col = append("forms-golem.blend", "form-golem")
    for o in [x for x in col.all_objects if x is not None]:
        if o.name.split(".")[0].endswith("base"):
            o.hide_render = o.hide_viewport = True
    recolour(col, "#d68910", "g")
    pose(col, "victory", 10, "golem")
    # transformation magic swirling round it
    for k in range(10):
        a = k * 2 * math.pi / 10
        glow_ball((math.cos(a) * 0.45, math.sin(a) * 0.45, 0.15 + 0.06 * k), 0.025, "#b8f27a", 18)
    light("POINT", (0, -0.4, 0.5), "#9cff6a", 80, 0.5)
    light("SUN", (0, 0, 5), "#ffd6a0", 1.0, aim=(0.5, 1, 0))
    light("AREA", (1.5, -2, 2.5), "#ffe2c0", 60, 2.0, aim=(0, 0, 0.4))
    camera((0.6, -2.2, 0.55), (0, 0.1, 0.45), 40)
    return render("mutation-golem-form")


# ---------------------------------------------------------------------------------------------- variants
# Dynamic compositions: strong camera angles, near/far scale contrast, open settings.


def fireball_core(at, trail_to, scale=1.0, glow=False):
    """The fireball effect's core at `at`, its flame tongues streaming back toward `trail_to` (where it came from)."""
    with bpy.data.libraries.load(f"{SRC}/fx-fire.blend", link=False) as (src, dst):
        dst.objects = ["fx-fireball"]
    ball = dst.objects[0]
    bpy.context.scene.collection.objects.link(ball)
    ball.location = at
    ball.scale = (scale, scale, scale)
    # the model's tongues trail along its local +Y
    ball.rotation_euler = (Vector(trail_to) - Vector(at)).to_track_quat("Y", "Z").to_euler()
    if glow:  # an opaque glowing sphere; leave it off when it would hide what's behind the ball
        glow_ball(at, 0.1 * scale, "#ffb347", 25)
    return ball


def fireball_over_shoulder():
    """Over the caster's shoulder: the caster huge in the near left, the fireball mid-frame, the target small and far."""
    reset()
    floor(16)
    wizard("a", "#c0392b", {"body": "male", "hat": "pointed", "robe": "cloak", "prop": "staff"}, "cast-target", 13, (0, 0, 0), 40)
    wizard("b", "#2e6fd8", {"body": "female", "hat": "floppy", "robe": "long", "prop": "book"}, "block", 8, (1.6, 2.6, 0), -150)
    fireball_core((0.75, 1.05, 0.45), (0.15, 0.25, 0.4), 1.4)
    light("POINT", (0.75, 0.95, 0.5), "#ff8a2a", 150, 0.2)
    light("AREA", (-1.5, -1.5, 2.0), "#9fb6ff", 40, 2.0, aim=(0.5, 1, 0.3))
    camera((-1.15, -0.45, 0.55), (0.9, 1.6, 0.3), 30)
    return render("fireball-over-shoulder")


def fireball_incoming():
    """Low and in front: the fireball rushing at the viewer, big in the foreground, the caster behind it."""
    reset()
    floor(16)
    wizard("a", "#c0392b", {"body": "male", "hat": "pointed", "robe": "cloak", "prop": "staff"}, "cast-target", 13, (0.55, 2.0, 0), 200)
    fireball_core((-0.2, 0.6, 0.36), (0.45, 1.85, 0.42), 1.6)
    light("POINT", (0.05, 0.4, 0.45), "#ff8a2a", 160, 0.2)
    light("AREA", (1.5, 3.5, 2.0), "#9fb6ff", 50, 2.0, aim=(0.3, 2.2, 0.3))
    camera((-0.15, -0.75, 0.22), (0.2, 1.3, 0.4), 28)
    return render("fireball-incoming")


def create_wall_ground():
    """Worm's-eye view at floor level: the wall bursting up right in front of the viewer, the caster small behind it."""
    reset()
    floor(16)
    wizard("a", "#27ae60", {"body": "female", "hat": "mushroom", "robe": "belted", "prop": "lantern"}, "cast", 9, (-0.75, 1.7, 0), 200)
    col = append("wall.blend", "wall")
    for o in [x for x in col.all_objects if x is not None]:
        o.location = (0.35, 0.75, -0.08)
        o.rotation_euler = (0, math.radians(4), math.radians(8))
    light("POINT", (0.1, 0.3, 0.15), "#6fc3ff", 70, 0.4)
    light("AREA", (-1.5, 3.0, 2.0), "#ffe2c0", 50, 2.0, aim=(-0.4, 1.8, 0.3))
    camera((0.2, -0.7, 0.07), (-0.2, 1.3, 0.3), 24)
    return render("create-wall-ground")


def create_wall_overhead():
    """High overhead: the wall rising across a corridor between the caster and a rival charging at them."""
    reset()
    floor(16)
    walls([(-1.0, 1.0, 90), (-1.0, 0.0, 90), (1.0, 1.0, 90), (1.0, 0.0, 90)])
    wizard("a", "#27ae60", {"body": "female", "hat": "mushroom", "robe": "belted", "prop": "lantern"}, "cast", 9, (0.0, -0.5, 0), 0)
    wizard("b", "#8e44ad", {"body": "male", "hat": "floppy", "robe": "cloak", "prop": "flame"}, "walk", 3, (0.1, 1.3, 0), 180)
    col = append("wall.blend", "wall")
    for o in [x for x in col.all_objects if x is not None]:
        o.location = (0.0, 0.4, -0.1)
    light("POINT", (0.0, 0.4, 0.3), "#6fc3ff", 80, 0.4)
    light("SUN", (0, 0, 5), "#ffd6a0", 1.4, aim=(0.4, 0.8, 0))
    camera((0.9, -1.5, 2.6), (0.0, 0.45, 0.0), 30)
    return render("create-wall-overhead")


def golem_towering():
    """Extreme low angle: the golem towering over the viewer, fists raised against the sky."""
    reset()
    floor(16, hexc="#5f6658")
    col = append("forms-golem.blend", "form-golem")
    for o in [x for x in col.all_objects if x is not None]:
        if o.name.split(".")[0].endswith("base"):
            o.hide_render = o.hide_viewport = True
    recolour(col, "#d68910", "g")
    pose(col, "victory", 10, "golem")
    for k in range(14):
        a = k * 2 * math.pi / 14
        glow_ball((math.cos(a) * (0.35 + 0.02 * k), math.sin(a) * (0.35 + 0.02 * k), 0.1 + 0.05 * k), 0.022, "#b8f27a", 18)
    light("POINT", (0, -0.4, 0.3), "#9cff6a", 90, 0.5)
    light("AREA", (1.2, -1.5, 1.5), "#ffe2c0", 60, 2.0, aim=(0, 0, 0.5))
    camera((0.25, -0.75, 0.05), (0.0, 0.0, 0.55), 22)
    return render("golem-towering")


def golem_scale():
    """Scale contrast: a small wizard in the near foreground looking up at the newly made golem looming behind."""
    reset()
    floor(16, hexc="#5f6658")
    col = append("forms-golem.blend", "form-golem")
    for o in [x for x in col.all_objects if x is not None]:
        if o.name.split(".")[0].endswith("base"):
            o.hide_render = o.hide_viewport = True
    recolour(col, "#d68910", "g")
    pose(col, "victory", 10, "golem")
    for o in [x for x in col.all_objects if x is not None]:
        if o.type == "ARMATURE":
            o.location = (0.4, 1.1, 0)
            o.scale = (1.5, 1.5, 1.5)
            o.rotation_euler = (0, 0, math.radians(-15))
    wizard("a", "#2e86c1", {"body": "male", "hat": "pointed", "robe": "long", "prop": "staff"}, "stunned", 6, (-0.45, 0.0, 0), 150)
    for k in range(12):
        a = k * 2 * math.pi / 12
        glow_ball((0.4 + math.cos(a) * 0.6, 1.1 + math.sin(a) * 0.6, 0.2 + 0.07 * k), 0.025, "#b8f27a", 18)
    light("POINT", (0.4, 0.7, 0.6), "#9cff6a", 120, 0.6)
    light("AREA", (-1.5, -1.0, 2.0), "#ffe2c0", 50, 2.0, aim=(0, 0.5, 0.4))
    camera((-0.75, -0.75, 0.3), (0.25, 1.0, 0.6), 26)
    return render("golem-scale")


# ---------------------------------------------------------------------------------------------- every card
# stage_card(key, spec) builds a card's scene from its spec in data/art/card-illustrations.json ("illustrations"):
# a layout (duel, solo, item, wall, door, form), a camera preset, the caster (and target) looks, colours and
# clips, and props from the game's .blend files. Renders review/cards/ill-<slug>.png.

KIT_KEEP = {"treasure": {"chest-banded"}, "door": set(), "created-wall": set()}
KIT_HIDE = {"treasure": ("chest-", "sack"), "door": ("seal",), "created-wall": ("crack-",)}


def face(at, to):
    """Turn (degrees) for a figure at `at` to face `to` (figures face -Y at rest)."""
    return math.degrees(math.atan2(to[0] - at[0], -(to[1] - at[1])))


def mid_frame(clip, tag="wizard"):
    act = find_action(clip, tag)
    return int(act.frame_range[1] * 0.5) if act else 1


def prop(blend, collection, x, y, rot, scale):
    """A prop from a game model: forms are appended and posed (instances don't carry poses); the rest are instances."""
    if collection.startswith(("form-", "creature-")):
        # forms and Bestial Forces creatures (mythology-rigged.blend) are appended and posed, rig moved into place
        col = append(blend, collection)
        for o in [x for x in col.all_objects if x is not None]:
            if o.name.split(".")[0].endswith("base"):
                o.hide_render = o.hide_viewport = True
            if o.type == "ARMATURE":
                o.location, o.rotation_euler, o.scale = (x, y, 0), (0, 0, math.radians(rot)), (scale, scale, scale)
        return col
    col = bpy.data.collections.get(collection) or append(blend, collection)
    if col.name in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.unlink(col)
    if collection.startswith(("relic-", "spirit-")):
        # the relics and the Totem spirits sit side by side in their files: instance each about its own centre
        # (centre on the vertices; matrix_world is not evaluated yet on appended objects)
        pts = [o.matrix_basis @ v.co for o in col.all_objects if o is not None and o.type == "MESH" and o.parent is None for v in o.data.vertices]
        if pts:
            c = sum(pts, Vector()) / len(pts)
            # relics lie at floor level: float them, glowing, at chest height (x the prop scale, ~1.3); the spirits
            # stand on their stakes on the floor
            col.instance_offset = (c.x, c.y, 0 if collection.startswith("spirit-") else c.z - 0.25)
    hide = KIT_HIDE.get(collection, ())
    for o in [x for x in col.all_objects if x is not None]:
        n = o.name.split(".")[0]
        if any(n.startswith(h) for h in hide) and n not in KIT_KEEP.get(collection, set()):
            o.hide_render = o.hide_viewport = True
    e = bpy.data.objects.new(f"prop-{collection}", None)
    e.instance_type = "COLLECTION"
    e.instance_collection = col
    if collection.startswith("item-") or collection == "dropped-item":
        # dropped items are modelled in their square's front-left corner (-0.22, -0.22): centre them on (x, y)
        a = math.radians(rot)
        dx, dy = 0.22 * scale, 0.22 * scale
        x, y = x + dx * math.cos(a) - dy * math.sin(a), y + dx * math.sin(a) + dy * math.cos(a)
    e.location, e.rotation_euler, e.scale = (x, y, 0), (0, 0, math.radians(rot)), (scale, scale, scale)
    bpy.context.scene.collection.objects.link(e)
    return e


CAMERAS = {
    # name: (location, aim, lens); figures stand round the origin, the duel's target up the +Y axis
    "duel": {"over": ((-1.15, -0.45, 0.55), (0.9, 1.6, 0.3), 30), "side": ((-1.45, 0.95, 0.4), (0.5, 1.05, 0.33), 34),
             "incoming": ((-0.15, -0.8, 0.22), (0.25, 1.3, 0.4), 28), "wide": ((0.35, -2.4, 0.95), (0.45, 1.0, 0.32), 30),
             "close": ((0.6, -0.9, 0.45), (0.3, 0.9, 0.35), 34)},
    "solo": {"low": ((0.25, -0.85, 0.08), (0.0, 0.0, 0.42), 22), "side": ((-1.2, -0.6, 0.4), (0.15, 0.25, 0.35), 30),
             "close": ((0.15, -0.72, 0.42), (0.0, 0.0, 0.35), 35), "wide": ((0.4, -2.4, 0.9), (0.0, 0.5, 0.3), 30),
             "overhead": ((0.9, -1.5, 2.6), (0.0, 0.45, 0.0), 30), "over": ((-0.8, -0.8, 0.55), (0.3, 0.6, 0.3), 30),
             "incoming": ((-0.15, -0.8, 0.22), (0.1, 0.8, 0.4), 28)},
    "item": {"close": ((0.05, -1.0, 0.2), (0.0, -0.05, 0.26), 28), "low": ((0.2, -0.95, 0.08), (0.0, 0.1, 0.35), 24),
             "overhead": ((0.7, -1.3, 2.2), (0.0, 0.35, 0.0), 30)},
}


def free_camera(focus, cam, facing=(0.0, -1.0), scale=1.0):
    """A camera `dist` (x `scale`) from `focus`, at `az` degrees round it measured from `facing` (0 = in front of
    the caster) and `el` above the horizon, with a `lens` and the frame tilted by `roll` degrees."""
    base = math.atan2(facing[0], -facing[1])
    az, el = base + math.radians(cam["az"]), math.radians(cam["el"])
    f = Vector(focus)
    d = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    loc = f + d * cam["dist"] * scale
    loc.z = max(loc.z, 0.03)
    camera(tuple(loc), tuple(f), cam["lens"])
    c = bpy.context.scene.camera
    c.rotation_euler = (c.rotation_euler.to_matrix() @ Euler((0, 0, math.radians(cam["roll"]))).to_matrix()).to_euler()
    return loc


def stage_extras(v, cast):
    """Extra staging a restaged pass can ask for (each optional):
    a_z / b_z: raise or sink a wizard (negative: half into a hole); ghost: ["a"] wizards made see-through;
    rings: [{at, radius, colour, flat, turn}] portals and holes; extra: [{colour, look, clip, at, face, z}] more
    wizards; statue: {look, at, face, scale, clip} a giant glass wizard; walls: [[x, y, angle]] printed walls."""
    for tag in ("a", "b"):
        col = bpy.data.collections.get(f"wizard-{tag}")
        if col is None:
            continue
        rig = next(o for o in col.all_objects if o.type == "ARMATURE")
        if f"{tag}_z" in v:
            rig.location.z = v[f"{tag}_z"]
        if tag in v.get("ghost", []):
            see_through(col, tag=tag)
    for r in v.get("rings", []):
        ring(tuple(r["at"]), r["radius"], r["colour"], r.get("flat", False), r.get("turn", 0.0))
    for i, x in enumerate(v.get("extra", [])):
        at, to = tuple(x["at"]), tuple(x.get("face", (0.0, 0.0)))
        col = wizard(f"x{i}", x["colour"], x["look"], x.get("clip", "idle"), mid_frame(x.get("clip", "idle")), (*at, x.get("z", 0.0)), face(at, to))
    st = v.get("statue")
    if st:
        at, to = tuple(st["at"]), tuple(st.get("face", (0.0, 0.0)))
        col = wizard("statue", "#bfe6ff", st["look"], st.get("clip", "idle"), mid_frame(st.get("clip", "idle")), (*at, 0.0), face(at, to))
        rig = next(o for o in col.all_objects if o.type == "ARMATURE")
        rig.scale = (st["scale"],) * 3
        see_through(col, alpha=0.45, tint="#bfe6ff", glow=0.25, tag="glass")
        if st.get("headless"):
            # the head (and its hat) already burst away: hide them, leaving the shards
            for o in [x for x in col.all_objects if x is not None and x.type == "MESH"]:
                if o.name.split(".")[0] == "head" or o.name.split(".")[0].startswith("hat-"):
                    o.hide_render = o.hide_viewport = True
    for sh in v.get("shards", []):
        # glass fragments flying from a point: small see-through slabs, scattered and tumbling
        import random
        rnd = random.Random(sh.get("seed", 7))
        m = bpy.data.materials.new("shard")
        m.use_nodes = True
        b = m.node_tree.nodes["Principled BSDF"]
        b.inputs["Base Color"].default_value = (*srgb("#d8f0ff"), 1)
        b.inputs["Emission Color"].default_value = (*srgb("#d8f0ff"), 1)
        b.inputs["Emission Strength"].default_value = 0.6
        b.inputs["Roughness"].default_value = 0.05
        for _ in range(sh.get("count", 40)):
            c = Vector(sh["at"]) + Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), abs(rnd.gauss(0, 1)))) * sh.get("spread", 0.35)
            size = sh.get("size", 0.05) * rnd.uniform(0.4, 1.4)
            bpy.ops.mesh.primitive_cone_add(vertices=3, radius1=size, depth=size * 2.2, location=tuple(c),
                                            rotation=(rnd.uniform(0, 6.3), rnd.uniform(0, 6.3), rnd.uniform(0, 6.3)))
            bpy.context.object.data.materials.append(m)
    lb = v.get("limb")
    if lb:
        # a stretched arm: a smooth tube along a gentle arc from the caster's shoulder to `to`, ending in a hand
        a = bpy.data.collections.get("wizard-a")
        rig = next(o for o in a.all_objects if o.type == "ARMATURE")
        start = rig.location + Vector((0, 0, 0.32)) + Vector(lb.get("from_offset", (0.08, 0.05, 0.0)))
        end = Vector(lb["to"])
        cu = bpy.data.curves.new("limb", "CURVE")
        cu.dimensions = "3D"
        cu.bevel_depth = lb.get("radius", 0.035)
        cu.bevel_resolution = 6
        sp = cu.splines.new("BEZIER")
        n = 6
        sp.bezier_points.add(n - 1)
        for i, bp in enumerate(sp.bezier_points):
            t = i / (n - 1)
            pt = start.lerp(end, t)
            pt.z += lb.get("height", 0.1) * 4 * t * (1 - t) + lb.get("wave", 0.06) * math.sin(t * math.pi * 3)
            bp.co = pt
            bp.handle_left_type = bp.handle_right_type = "AUTO"
        ob = bpy.data.objects.new("limb", cu)
        bpy.context.scene.collection.objects.link(ob)
        m = bpy.data.materials.new("sleeve")
        m.use_nodes = True
        m.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*srgb(lb.get("colour", "#c0392b")), 1)
        ob.data.materials.append(m)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=cu.bevel_depth * 1.9, location=tuple(end))
        hand = bpy.context.object
        mh = bpy.data.materials.new("hand")
        mh.use_nodes = True
        mh.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (*srgb("#f0c8a0"), 1)
        hand.data.materials.append(mh)
    if v.get("walls"):
        walls([tuple(w) for w in v["walls"]])


def stage_card(key, spec, variant=None):
    reset()
    floor(16)
    layout = spec["layout"]
    cast = spec["caster"]
    if layout == "duel":
        a_at, b_at = (0.0, 0.0), (1.0, 2.2)
        if spec["camera"] == "incoming":  # the caster faces the viewer from far; the target near, seen from behind
            a_at, b_at = (0.5, 2.0), (-0.45, -0.1)
        a_at, b_at = tuple((variant or {}).get("a_at", a_at)), tuple((variant or {}).get("b_at", b_at))
        tgt = dict(spec["target"], clip=(variant or {}).get("target_clip", spec["target"]["clip"]))
        cast = dict(cast, clip=(variant or {}).get("caster_clip", cast["clip"]))
        wizard("a", cast["colour"], cast["look"], cast["clip"], mid_frame(cast["clip"]), (*a_at, 0), face(a_at, b_at))
        wizard("b", tgt["colour"], tgt["look"], tgt["clip"], mid_frame(tgt["clip"]), (*b_at, 0), face(b_at, a_at))
        cams = CAMERAS["duel"]
    elif layout == "form":
        cams = CAMERAS["solo"]
    else:
        props_at = [(p[2], p[3]) for p in spec["props"]] or [(0.3, 0.6)]
        a_at = (0.0, 0.55) if layout == "item" else (-0.35, -0.1)
        a_at = tuple((variant or {}).get("a_at", a_at))
        target = props_at[0] if layout in ("wall", "door") else (0.0, -2.0)
        target = tuple((variant or {}).get("a_face", target))
        wizard("a", cast["colour"], cast["look"], cast["clip"], mid_frame(cast["clip"]), (*a_at, 0), face(a_at, target))
        cams = CAMERAS["item"] if layout == "item" else CAMERAS["solo"]
    # a restaged pass adds props, or replaces the original ones (`replace_props`)
    own = [] if (variant or {}).get("replace_props") else spec["props"]
    for entry in own + (variant or {}).get("props", []):
        blend, collection, x, y, rot, scale = entry[:6]
        col = prop(blend, collection, x, y, rot, scale)
        if collection.startswith("form-"):
            fid = collection[len("form-"):]
            recolour(col, cast["colour"], "f")
            pose(col, cast["clip"], mid_frame(cast["clip"], fid), fid)
        elif collection.startswith("creature-"):
            # a creature in its summoner's colour, posed on a frame of one of its clips (entry[6], default idle;
            # entry[7], the frame, default the middle)
            kind = collection[len("creature-"):]
            clip = entry[6] if len(entry) > 6 else "idle"
            recolour(col, cast["colour"], f"c-{kind}")
            pose(col, clip, entry[7] if len(entry) > 7 else mid_frame(clip, kind), kind)
    if variant:
        stage_extras(variant, cast)
    if variant and variant.get("arc") and (layout == "duel" or "to" in variant["arc"]):
        # a stream of energy (acid, a bolt, a stretched arm...) from the caster's hand to the target (or `to`):
        # beads along a parabola; `reverse` runs it from the target to the caster
        arc = variant["arc"]
        h0 = Vector((a_at[0] + 0.12, a_at[1] + 0.15, 0.42))
        h1 = Vector(arc["to"]) if "to" in arc else Vector((b_at[0], b_at[1] - 0.1, 0.45))
        if arc.get("reverse"):
            h0, h1 = h1, h0
        n = arc.get("beads", 12)
        if arc.get("tube"):
            # one continuous glowing tether (beads read as a row of balls after the repaint): a soft emissive tube
            # along the same parabola, thin at the caster and thicker where it grips
            cu = bpy.data.curves.new("tether", "CURVE")
            cu.dimensions = "3D"
            cu.bevel_depth = arc.get("radius", 0.02)
            cu.bevel_resolution = 4
            sp = cu.splines.new("NURBS")
            sp.points.add(n - 1)
            for i, cp in enumerate(sp.points):
                t = i / (n - 1)
                pt = h0.lerp(h1, t)
                pt.z += arc.get("height", 0.45) * 4 * t * (1 - t)
                cp.co = (*pt, 1.0)
                cp.radius = 0.5 + t
            sp.use_endpoint_u = True
            sp.order_u = 4
            ob = bpy.data.objects.new("tether", cu)
            bpy.context.scene.collection.objects.link(ob)
            m = bpy.data.materials.new("tether")
            m.use_nodes = True
            b = m.node_tree.nodes["Principled BSDF"]
            b.inputs["Base Color"].default_value = (*srgb(arc["colour"]), 1)
            b.inputs["Emission Color"].default_value = (*srgb(arc["colour"]), 1)
            b.inputs["Emission Strength"].default_value = arc.get("strength", 4)
            ob.data.materials.append(m)
            n = 0
        for i in range(n):
            t = i / (n - 1)
            pt = h0.lerp(h1, t)
            pt.z += arc.get("height", 0.45) * 4 * t * (1 - t)
            glow_ball(tuple(pt), arc.get("radius", 0.05) * (0.7 + 0.6 * t), arc["colour"], arc.get("strength", 12))
    loc, aim, lens = cams.get(spec["camera"]) or next(iter(cams.values()))
    if variant:
        # the restaged passes: a free camera round the caster, the target or the middle of the scene
        cam = variant["camera"]
        caster_at = a_at if layout != "form" else (0.0, 0.0)
        target_at = b_at if layout == "duel" else caster_at
        focus = {"caster": (*caster_at, 0.4), "target": (*target_at, 0.4)}.get(cam["focus"], ((caster_at[0] + target_at[0]) / 2, (caster_at[1] + target_at[1]) / 2, 0.3))
        focus = tuple(cam.get("aim", focus))
        loc = tuple(Vector(focus) + Vector((0, -1, 0.5)))
        aim = focus
    # key light, a cool fill and a warm rim, plus a glow in the caster's colour at their hands
    light("AREA", (loc[0] - 1.2, loc[1] - 0.5, 2.2), "#ffe2c0", 160, 2.0, aim=aim)
    light("AREA", (1.6, 2.6, 1.6), "#9fb6ff", 70, 2.0, aim=(0, 0.5, 0.3))
    light("POINT", (0.0, 0.25, 0.45), cast["colour"], 40, 0.4)
    if variant:
        cam = variant["camera"]
        # 0 degrees is in front of the caster: toward the target in a duel, toward -Y otherwise
        facing = (b_at[0] - a_at[0], b_at[1] - a_at[1]) if layout == "duel" else (0.0, -1.0)
        wide = layout == "duel" and cam["shot"] != "close-up"  # two figures 2.4 squares apart need more room
        free_camera(aim, cam, facing, 1.5 if wide else 1.0)
    else:
        camera(loc, aim, lens)
    slug = "".join(ch if ch.isalnum() else "-" for ch in key.lower()).strip("-")
    return render(f"ill-{slug}-{variant['id']}" if variant else f"ill-{slug}")


SCENES = {"fireball": fireball, "create-wall": create_wall, "golem-form": golem_form,
          "fireball-over-shoulder": fireball_over_shoulder, "fireball-incoming": fireball_incoming,
          "create-wall-ground": create_wall_ground, "create-wall-overhead": create_wall_overhead,
          "golem-towering": golem_towering, "golem-scale": golem_scale}
ONLY = globals().get("ONLY")
CARD = globals().get("CARD")
if CARD:  # one card illustration's staging, from data/art/card-illustrations.json (copied to scripts/)
    SPECS = json.load(open(f"{SHARE}/scripts/card-illustrations.json"))["illustrations"]
    V = globals().get("VARIANT")
    variant = next((v for v in SPECS[CARD].get("variants", []) if v["id"] == V), None) if V else None
    result = {CARD: stage_card(CARD, SPECS[CARD], variant)}
else:
    result = {k: fn() for k, fn in SCENES.items() if not ONLY or k in ONLY}
