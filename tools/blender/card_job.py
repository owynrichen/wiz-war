# Timer job for card illustration stagings (card_scenes.py): for each (card key, variant id) in JOBS, empty the file
# on one tick and stage and render on the next, inside a window override (a reload loses Blender's window context).
# Run with exec() and JOBS = [[key, variant or None], ...] set in the globals; status in review/cards/card-job.txt.
import time
import traceback

import bpy

S = globals().get("SHARE", "Y:/wiz-war-art")
STATUS = S + "/review/cards/card-job.txt"
_jobs = list(JOBS)  # noqa: F821
open(STATUS, "w").write(f"queued {len(_jobs)}\n")


def _log(s):
    with open(STATUS, "a") as f:
        f.write(s + "\n")


_st = {"i": 0, "fresh": False}


def _tick():
    if _st["i"] >= len(_jobs):
        _log("DONE")
        return None
    if not _st["fresh"]:
        bpy.ops.wm.read_homefile(use_empty=True)
        _st["fresh"] = True
        return 0.5
    key, variant = _jobs[_st["i"]]
    try:
        w = bpy.context.window_manager.windows[0]
        with bpy.context.temp_override(window=w, screen=w.screen):
            g = {"SHARE": S, "CARD": key, "VARIANT": variant, "FRESH": True, "__name__": "cardjob"}
            t0 = time.time()
            exec(open(S + "/scripts/card_scenes.py").read(), g)
            _log(f"ok {key} {variant} {g['result']} {time.time() - t0:.0f}s")
    except Exception:
        _log(f"fail {key} {variant}\n{traceback.format_exc()}")
    _st["i"] += 1
    _st["fresh"] = False
    return 0.5


bpy.app.timers.register(_tick, first_interval=0.5, persistent=True)
result = {"registered": len(_jobs)}
