# Timer job for the effects scripts: reload on one tick, render on the next (inside a window override).
# Run with exec() and ONLY_S (and optionally SCRIPTS) set in the globals; status in review/fx3-job.txt.
import bpy, traceback, time
S = "Y:/wiz-war-art"
STATUS = S + "/review/fx3-job.txt"
open(STATUS, "w").write("queued\n")
_only = ONLY_S  # noqa: F821
_save = globals().get("SAVE")
_scripts = globals().get("SCRIPTS", ("fx_fire", "fx_water", "fx_lightning", "fx_spells"))
def _log(s):
    with open(STATUS, "a") as f:
        f.write(s + "\n")
_st = {"n": 0}
def _tick():
    _st["n"] += 1
    if _st["n"] == 1:
        bpy.ops.wm.read_homefile(use_empty=True)
        _log("reloaded")
        return 1.0
    try:
        w = bpy.context.window_manager.windows[0]
        with bpy.context.temp_override(window=w, screen=w.screen):
            g = {"SHARE": S, "ONLY": ("-",), "ONLY_W": ("-",), "ONLY_L": ("-",), "ONLY_S": _only, "ONLY_T": _only, "__name__": "fxjob"}
            t0 = time.time()
            for f in _scripts:
                exec(open(S + "/scripts/" + f + ".py").read(), g)
            _log("ok " + repr(g["result"]) + " %.0fs" % (time.time() - t0))
            if _save:
                bpy.ops.wm.save_as_mainfile(filepath=S + "/source/" + _save)
                _log("saved " + _save)
    except Exception:
        _log(traceback.format_exc())
    _log("DONE")
    return None
bpy.app.timers.register(_tick, first_interval=0.5, persistent=True)
result = {"registered": True}
