# Timer job for the table artifacts (wiz-war-8ew.43.1): reload an empty file on one tick, then build (and
# optionally bake, save and export) on the next, inside a window override. Run with exec(); STEPS in the
# globals picks the work (default: everything). Status in review/table/artifacts/job.txt.
#   build   table_artifacts.py      the meshes, flat painted materials
#   bake    table_artifacts_bake.py the shared atlas and the two final materials
#   save    source/artifacts.blend
#   export  export/models/artifacts.raw.glb
#   render  table_artifacts_render.py, review renders (not saved)
import time
import traceback

import bpy

S = globals().get("SHARE", "Y:/wiz-war-art")
STATUS = S + "/review/table/artifacts/job.txt"
_suffix = globals().get("SUFFIX", "")  # review render file names, e.g. "-v2"
_steps = tuple(globals().get("STEPS", ("build", "bake", "save", "export")))
open(STATUS, "w").write("queued %r\n" % (_steps,))


def _log(s):
    with open(STATUS, "a") as f:
        f.write(s + "\n")


_st = {"n": 0}


def _tick():
    _st["n"] += 1
    if _st["n"] == 1:
        if "build" in _steps:
            bpy.ops.wm.read_homefile(use_empty=True)
        else:
            bpy.ops.wm.open_mainfile(filepath=S + "/source/artifacts.blend")
        _log("reloaded")
        return 1.0
    try:
        w = bpy.context.window_manager.windows[0]
        area = next((a for a in w.screen.areas if a.type == "VIEW_3D"), None)
        if area is None:  # the empty file opens without a 3D view, which the bake's UV operators need
            area = max(w.screen.areas, key=lambda a: a.width * a.height)
            area.type = "VIEW_3D"
        region = next(r for r in area.regions if r.type == "WINDOW")
        with bpy.context.temp_override(window=w, screen=w.screen, area=area, region=region):
            g = {"SHARE": S, "__name__": "artjob", "SUFFIX": _suffix, "ONLY": globals().get("ONLY")}
            t0 = time.time()
            if "build" in _steps:
                exec(open(S + "/scripts/table_artifacts.py").read(), g)
                _log("built " + repr(g["result"]))
            if "bake" in _steps:
                exec(open(S + "/scripts/table_artifacts_bake.py").read(), g)
                _log("baked " + repr(g["result"]))
            if "save" in _steps:
                bpy.ops.wm.save_as_mainfile(filepath=S + "/source/artifacts.blend")
                _log("saved")
            if "export" in _steps:
                lc = bpy.context.view_layer.layer_collection.children["artifacts"]
                bpy.context.view_layer.active_layer_collection = lc
                bpy.ops.export_scene.gltf(filepath=S + "/export/models/artifacts.raw.glb", export_format="GLB", use_active_collection=True,
                                          export_yup=True, export_apply=True, export_animations=False, export_draco_mesh_compression_enable=False)
                _log("exported")
            if "render" in _steps:
                exec(open(S + "/scripts/table_artifacts_render.py").read(), g)
                _log("rendered " + repr(g["result"]))
            _log("%.0fs" % (time.time() - t0))
    except Exception:
        _log(traceback.format_exc())
    _log("DONE")
    return None


bpy.app.timers.register(_tick, first_interval=0.5, persistent=True)
result = {"registered": True, "steps": _steps}
