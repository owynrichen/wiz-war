# Review renders for the Mythology pieces at any stage (wiz-war-pjh.1.21): the line-ups, each creature from four sides
# on its own, and the relics, from the shots in mythology_blockout.py, into review/art/mythology/<STAGE>/. Run on the
# stage's .blend (mythology-textured.blend for stage 2), with STAGE set.
import bpy

SHARE = globals().get("SHARE", "Y:/wiz-war-art")
STAGE = globals().get("STAGE", "stage2")
_SRC = open(f"{SHARE}/scripts/mythology_blockout.py").read()
exec(_SRC[: _SRC.index("def grendel(x):")], globals())
OUT = f"{SHARE}/review/art/mythology/{STAGE}"
import os

os.makedirs(OUT, exist_ok=True)
for o in [o for o in bpy.data.objects if o.type in ("CAMERA", "LIGHT") or o.name.startswith(("Plane",))]:
    bpy.data.objects.remove(o)
cols = {n: bpy.data.collections[f"creature-{n}"] for n in ("grendel", "genie", "boggart", "minotaur")}
others = [c for c in bpy.data.collections if c.name.startswith(("relic-", "ref-"))]
shots = _SRC[_SRC.index("# ---- review renders") : _SRC.index("bpy.ops.wm.save_as_mainfile")]
shots = shots.replace("""for n, cx in (("grendel", -1.6), ("genie", -0.55), ("boggart", 0.45), ("minotaur", 1.4)):
    for v, az in""", """for n, cx in (("grendel", -1.6), ("genie", -0.55), ("boggart", 0.45), ("minotaur", 1.4)):
    for c in list(cols.values()) + others:
        c.hide_render = c is not cols[n]
    for v, az in""")
shots = shots.replace('shot("relics"', 'for c in list(cols.values()) + others:\n    c.hide_render = False\nshot("relics"')
exec(shots, globals())
result = {"out": OUT}
