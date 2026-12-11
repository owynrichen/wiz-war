# Timer job: open a .blend on one tick, then run scripts on the next inside a window override (a reload loses
# Blender's window context). Run with exec() and BLEND (a path, or None to keep the open file), SCRIPTS (paths) and
# ARGS (globals for the scripts) set; status in <SHARE>/review/file-job.txt.
import time
import traceback

import bpy

S = globals().get("SHARE", "Y:/wiz-war-art")
STATUS = S + "/review/file-job.txt"
_blend, _scripts, _args = BLEND, list(SCRIPTS), dict(ARGS)  # noqa: F821
open(STATUS, "w").write("queued\n")


def _log(s):
    with open(STATUS, "a") as f:
        f.write(s + "\n")


_st = {"n": 0}


def _tick():
    _st["n"] += 1
    if _st["n"] == 1 and _blend:
        bpy.ops.wm.open_mainfile(filepath=_blend)
        _log("opened " + _blend)
        return 1.0
    try:
        w = bpy.context.window_manager.windows[0]
        area = next((a for a in w.screen.areas if a.type == "VIEW_3D"), w.screen.areas[0])
        with bpy.context.temp_override(window=w, screen=w.screen, area=area):
            g = {"SHARE": S, "__name__": "filejob", **_args}
            t0 = time.time()
            for p in _scripts:
                exec(open(p).read(), g)
            _log("ok " + repr(g.get("result")) + " %.0fs" % (time.time() - t0))
    except Exception:
        _log(traceback.format_exc())
    _log("DONE")
    return None


bpy.app.timers.register(_tick, first_interval=0.5, persistent=True)
result = {"registered": True}
