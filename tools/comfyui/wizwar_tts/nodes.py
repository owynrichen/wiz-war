"""Text-to-speech nodes for ComfyUI (Wiz-War, wiz-war-nzy.4).

The models run in isolated Python 3.11 venvs (made by tools/install-tts.ps1), never in ComfyUI's own Python:
Chatterbox pins torch 2.6 and transformers 5.2, Parler-TTS pins transformers 4.46.1, and either would break ComfyUI
Desktop's torch 2.12 / Python 3.13. Each node call runs inside a ComfyUI queue job, so ComfyUI's single queue still
owns the GPU: the node unloads ComfyUI's models, sends the job to a worker subprocess (worker.py) and, unless
keep_loaded, stops the worker afterwards, which frees all its VRAM.

Folder layout, <tts> = a `tts` folder beside ComfyUI's model folders (e.g. D:\\comfyui-models\\tts):
    <tts>/chatterbox/            Chatterbox weights (t3_cfg.safetensors, s3gen, ve, tokenizer.json, conds.pt)
    <tts>/parler-tts-*/          Parler-TTS (config.json, model_type parler_tts)
    <tts>/whisper-*/             Whisper for word timestamps (config.json, model_type whisper)
    <tts>/voices/*.wav|flac      reference clips for cloning
    <tts>/envs/chatterbox, envs/parler   the venvs (chatterbox also runs Whisper)
"""
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import wave

import numpy as np

try:
    import torch
except ImportError:  # tests without torch
    torch = None

try:
    import folder_paths  # ComfyUI
except ImportError:
    folder_paths = None

FOLDER = "tts"
MARK = "@@WIZWAR@@ "
HERE = os.path.dirname(os.path.abspath(__file__))
WORKER = os.path.join(HERE, "worker.py")
AUDIO_EXT = (".wav", ".flac", ".mp3", ".ogg")
ENV_FOR = {"chatterbox": "chatterbox", "whisper": "chatterbox", "parler": "parler"}
JOB_TIMEOUT_S = 600


# --- folders -----------------------------------------------------------------------------------------------------

def _register_folder():
    if folder_paths is None:
        return
    default = os.path.join(folder_paths.models_dir, FOLDER)
    if FOLDER not in folder_paths.folder_names_and_paths:
        folder_paths.folder_names_and_paths[FOLDER] = ([default], set())
    paths = folder_paths.folder_names_and_paths[FOLDER][0]
    if default not in paths:
        paths.append(default)
    # ComfyUI Desktop manages its own model-path yaml, so also look beside every folder it already knows
    for name in ("checkpoints", "text_encoders", "vae", "loras"):
        entry = folder_paths.folder_names_and_paths.get(name)
        for p in (entry[0] if entry else []):
            cand = os.path.join(os.path.dirname(os.path.normpath(p)), FOLDER)
            if cand not in paths:
                paths.append(cand)


_register_folder()


def tts_roots():
    roots = []
    extra = os.environ.get("WIZWAR_TTS_DIR")
    if extra:
        roots.append(extra)
    if folder_paths is not None:
        roots += [r for r in folder_paths.folder_names_and_paths.get(FOLDER, ([], set()))[0] if r not in roots]
    return roots


def engine_of(path):
    """'chatterbox', 'parler', 'whisper' or None for a model folder."""
    if os.path.isfile(os.path.join(path, "t3_cfg.safetensors")):
        return "chatterbox"
    cfg = os.path.join(path, "config.json")
    if os.path.isfile(cfg):
        try:
            with open(cfg, encoding="utf-8") as f:
                mt = json.load(f).get("model_type", "")
        except (OSError, ValueError):
            return None
        if mt == "parler_tts":
            return "parler"
        if mt == "whisper":
            return "whisper"
    return None


def list_models(engine):
    names = set()
    for root in tts_roots():
        if os.path.isdir(root):
            for n in os.listdir(root):
                if n not in ("voices", "envs") and engine_of(os.path.join(root, n)) == engine:
                    names.add(n)
    return sorted(names)


def resolve_model(name, engine):
    for root in tts_roots():
        d = os.path.join(root, name)
        if engine_of(d) == engine:
            return d
    where = ", ".join(tts_roots()) or "(no tts folder registered)"
    raise FileNotFoundError(
        f"{engine} model '{name}' not found in: {where}. Run tools/install-tts.ps1 (it downloads into "
        "<models>\\tts\\<name>), or set WIZWAR_TTS_DIR, then restart ComfyUI."
    )


def list_voices():
    names = set()
    for root in tts_roots():
        d = os.path.join(root, "voices")
        if os.path.isdir(d):
            names.update(n for n in os.listdir(d) if n.lower().endswith(AUDIO_EXT))
    return sorted(names)


def resolve_voice(name):
    for root in tts_roots():
        p = os.path.join(root, "voices", name)
        if os.path.isfile(p):
            return p
    raise FileNotFoundError(f"voice clip '{name}' not found in <tts>/voices ({', '.join(tts_roots())}).")


def env_python(env):
    override = os.environ.get(f"WIZWAR_TTS_PYTHON_{env.upper()}") or os.environ.get("WIZWAR_TTS_PYTHON")
    if override:
        return override
    for root in tts_roots():
        for rel in (("Scripts", "python.exe"), ("bin", "python")):
            p = os.path.join(root, "envs", env, *rel)
            if os.path.isfile(p):
                return p
    raise FileNotFoundError(
        f"No '{env}' TTS venv found (looked for <tts>/envs/{env}/Scripts/python.exe in {', '.join(tts_roots())}). "
        "Run tools/install-tts.ps1, which creates it."
    )


# --- audio <-> wav -----------------------------------------------------------------------------------------------

def write_wav(path, audio):
    """ComfyUI AUDIO -> mono 16-bit WAV."""
    w = audio["waveform"]
    a = w.detach().float().cpu().numpy() if hasattr(w, "detach") else np.asarray(w, dtype=np.float32)
    if a.ndim == 3:
        a = a[0]
    if a.ndim == 2:
        a = a.mean(axis=0)
    a = np.clip(a, -1.0, 1.0)
    with wave.open(path, "wb") as f:
        f.setnchannels(1)
        f.setsampwidth(2)
        f.setframerate(int(audio["sample_rate"]))
        f.writeframes((a * 32767.0).astype("<i2").tobytes())


def read_wav(path):
    """16-bit WAV -> ComfyUI AUDIO {'waveform': [1, C, T], 'sample_rate'}."""
    with wave.open(path, "rb") as f:
        sr, ch, n = f.getframerate(), f.getnchannels(), f.getnframes()
        a = np.frombuffer(f.readframes(n), dtype="<i2").astype(np.float32) / 32768.0
    a = a.reshape(-1, ch).T.copy()
    wf = torch.from_numpy(a).unsqueeze(0) if torch is not None else a[None]
    return {"waveform": wf, "sample_rate": sr}


# --- worker processes --------------------------------------------------------------------------------------------

class WorkerError(RuntimeError):
    pass


class Worker:
    def __init__(self, env):
        self.env = env
        self.python = env_python(env)
        self.log = tempfile.NamedTemporaryFile(prefix=f"wizwar-tts-{env}-", suffix=".log", delete=False)
        envvars = dict(os.environ, PYTHONIOENCODING="utf-8", PYTHONUNBUFFERED="1")
        envvars.pop("PYTHONPATH", None)  # never let ComfyUI's packages leak into the venv
        self.proc = subprocess.Popen(
            [self.python, "-u", WORKER], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=self.log,
            text=True, encoding="utf-8", env=envvars, cwd=HERE,
        )

    def log_tail(self, n=3000):
        try:
            with open(self.log.name, encoding="utf-8", errors="replace") as f:
                return f.read()[-n:]
        except OSError:
            return ""

    def call(self, req, timeout=JOB_TIMEOUT_S):
        if self.proc.poll() is not None:
            raise WorkerError(f"TTS worker ({self.env}) exited with {self.proc.returncode}:\n{self.log_tail()}")
        self.proc.stdin.write(json.dumps(req) + "\n")
        self.proc.stdin.flush()
        result = {}

        def read():
            for line in self.proc.stdout:
                if line.startswith(MARK):
                    result["reply"] = json.loads(line[len(MARK):])
                    return

        t = threading.Thread(target=read, daemon=True)
        t.start()
        t.join(timeout)
        if "reply" not in result:
            alive = self.proc.poll() is None
            self.close()
            why = f"timed out after {timeout} s" if alive else f"exited with {self.proc.returncode}"
            raise WorkerError(f"TTS worker ({self.env}) {why} during '{req.get('op')}':\n{self.log_tail()}")
        r = result["reply"]
        if not r.get("ok"):
            raise WorkerError(f"TTS {req.get('op')} failed: {r.get('error')}\n(worker log: {self.log.name})")
        return r

    def close(self):
        if self.proc.poll() is None:
            try:
                self.proc.stdin.write('{"op": "quit"}\n')
                self.proc.stdin.flush()
                self.proc.wait(timeout=10)
            except Exception:
                self.proc.kill()
                self.proc.wait()
        for f in (self.proc.stdin, self.proc.stdout, self.log):
            try:
                f.close()
            except Exception:
                pass


_WORKERS = {}


def _free_comfy_models():
    try:
        import comfy.model_management as mm

        mm.unload_all_models()
        mm.soft_empty_cache()
    except Exception:
        pass


def worker(env):
    w = _WORKERS.get(env)
    if w is None or w.proc.poll() is not None:
        # only one model family on the GPU at a time
        unload_all()
        _free_comfy_models()
        w = _WORKERS[env] = Worker(env)
    return w


def unload_all():
    for w in list(_WORKERS.values()):
        w.close()
    _WORKERS.clear()


def run(engine, req, keep_loaded=False):
    try:
        return worker(ENV_FOR[engine]).call(req)
    finally:
        if not keep_loaded:
            unload_all()


def _tmp_wav(tag):
    fd, p = tempfile.mkstemp(prefix=f"wizwar-tts-{tag}-", suffix=".wav")
    os.close(fd)
    return p


# --- nodes -------------------------------------------------------------------------------------------------------

class WizWarTTSVoice:
    CATEGORY = "audio/tts"
    RETURN_TYPES = ("TTS_VOICE",)
    RETURN_NAMES = ("voice",)
    FUNCTION = "load"

    @classmethod
    def INPUT_TYPES(cls):
        voices = ["(default voice)"] + list_voices()
        return {
            "required": {"clip": (voices, {"tooltip": "A reference clip in <tts>/voices (5-15 s of clean speech)."})},
            "optional": {"audio": ("AUDIO", {"tooltip": "Use this audio as the reference instead (e.g. a Parler design)."})},
        }

    def load(self, clip, audio=None):
        if audio is not None:
            p = _tmp_wav("ref")
            write_wav(p, audio)
            secs = audio["waveform"].shape[-1] / float(audio["sample_rate"])
            if secs < 3:
                raise ValueError(f"reference audio is only {secs:.1f} s; give at least 5 s of speech")
            return ({"ref": p, "name": "audio-input"},)
        if clip == "(default voice)":
            return ({"ref": None, "name": "default"},)
        return ({"ref": resolve_voice(clip), "name": clip},)


class WizWarTTSSpeak:
    CATEGORY = "audio/tts"
    RETURN_TYPES = ("AUDIO",)
    RETURN_NAMES = ("audio",)
    FUNCTION = "speak"

    @classmethod
    def INPUT_TYPES(cls):
        models = list_models("chatterbox") or ["(no chatterbox model in <models>/tts)"]
        return {
            "required": {
                "voice": ("TTS_VOICE",),
                "model": (models,),
                "text": ("STRING", {"multiline": True, "default": "Welcome, apprentice!"}),
                "exaggeration": ("FLOAT", {"default": 0.6, "min": 0.25, "max": 2.0, "step": 0.05,
                                           "tooltip": "Emotion intensity; 0.5 neutral, 0.7+ dramatic."}),
                "cfg_weight": ("FLOAT", {"default": 0.4, "min": 0.0, "max": 1.0, "step": 0.05,
                                         "tooltip": "Lower is slower, more deliberate pacing (pair with high exaggeration)."}),
                "temperature": ("FLOAT", {"default": 0.8, "min": 0.05, "max": 2.0, "step": 0.05}),
                "speed": ("FLOAT", {"default": 1.0, "min": 0.7, "max": 1.4, "step": 0.05,
                                    "tooltip": "Time-stretch after generation (pitch kept)."}),
                "seed": ("INT", {"default": 0, "min": 0, "max": 0xFFFFFFFF}),
                "keep_loaded": ("BOOLEAN", {"default": False, "tooltip": "Keep the worker and model on the GPU."}),
            }
        }

    def speak(self, voice, model, text, exaggeration, cfg_weight, temperature, speed, seed, keep_loaded=False):
        if not text.strip():
            raise ValueError("text is empty")
        out = _tmp_wav("speak")
        try:
            run("chatterbox", {
                "op": "speak", "model_dir": resolve_model(model, "chatterbox"), "ref": voice.get("ref"),
                "text": text, "exaggeration": exaggeration, "cfg_weight": cfg_weight, "temperature": temperature,
                "speed": speed, "seed": seed, "out": out,
            }, keep_loaded)
            return (read_wav(out),)
        finally:
            _rm(out)


class WizWarTTSDesign:
    CATEGORY = "audio/tts"
    RETURN_TYPES = ("AUDIO",)
    RETURN_NAMES = ("audio",)
    FUNCTION = "design"

    @classmethod
    def INPUT_TYPES(cls):
        models = list_models("parler") or ["(no parler model in <models>/tts)"]
        return {
            "required": {
                "model": (models,),
                "description": ("STRING", {"multiline": True, "default":
                    "An old man with a warm, deep, slightly raspy voice speaks slowly and playfully, "
                    "with a very close recording that has almost no background noise."}),
                "text": ("STRING", {"multiline": True, "default": "Welcome, apprentice! Let's see what you can do."}),
                "seed": ("INT", {"default": 0, "min": 0, "max": 0xFFFFFFFF}),
                "keep_loaded": ("BOOLEAN", {"default": False}),
            }
        }

    def design(self, model, description, text, seed, keep_loaded=False):
        out = _tmp_wav("design")
        try:
            run("parler", {"op": "design", "model_dir": resolve_model(model, "parler"), "description": description,
                           "text": text, "seed": seed, "out": out}, keep_loaded)
            return (read_wav(out),)
        finally:
            _rm(out)


class WizWarTTSAlign:
    CATEGORY = "audio/tts"
    RETURN_TYPES = ("STRING",)
    RETURN_NAMES = ("words_json",)
    FUNCTION = "align"

    @classmethod
    def INPUT_TYPES(cls):
        models = list_models("whisper") or ["(no whisper model in <models>/tts)"]
        return {
            "required": {
                "audio": ("AUDIO",),
                "model": (models,),
                "text": ("STRING", {"multiline": True, "default": "", "tooltip": "The script (kept in the JSON)."}),
                "keep_loaded": ("BOOLEAN", {"default": False}),
            }
        }

    def align(self, audio, model, text, keep_loaded=False):
        wav = _tmp_wav("align")
        try:
            write_wav(wav, audio)
            r = run("whisper", {"op": "align", "model_dir": resolve_model(model, "whisper"), "wav": wav, "text": text},
                    keep_loaded)
            duration = audio["waveform"].shape[-1] / float(audio["sample_rate"])
            return (json.dumps({"text": text, "transcript": r.get("transcript", ""), "duration": duration,
                                "words": r["words"]}),)
        finally:
            _rm(wav)


class WizWarTTSText:
    """Puts a string in the job's history outputs (outputs[<id>].text), where API clients read it."""
    CATEGORY = "audio/tts"
    RETURN_TYPES = ()
    FUNCTION = "show"
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"text": ("STRING", {"forceInput": True})}}

    def show(self, text):
        return {"ui": {"text": [text]}}


class WizWarTTSUnload:
    CATEGORY = "audio/tts"
    RETURN_TYPES = ()
    FUNCTION = "unload"
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {}}

    def unload(self):
        unload_all()
        return ()


def _rm(p):
    try:
        os.remove(p)
    except OSError:
        pass


NODE_CLASS_MAPPINGS = {
    "WizWarTTSVoice": WizWarTTSVoice,
    "WizWarTTSSpeak": WizWarTTSSpeak,
    "WizWarTTSDesign": WizWarTTSDesign,
    "WizWarTTSAlign": WizWarTTSAlign,
    "WizWarTTSText": WizWarTTSText,
    "WizWarTTSUnload": WizWarTTSUnload,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "WizWarTTSVoice": "TTS Voice (Wiz-War)",
    "WizWarTTSSpeak": "TTS Speak, Chatterbox (Wiz-War)",
    "WizWarTTSDesign": "TTS Voice Design, Parler (Wiz-War)",
    "WizWarTTSAlign": "TTS Word Timings, Whisper (Wiz-War)",
    "WizWarTTSText": "Text Output (Wiz-War)",
    "WizWarTTSUnload": "TTS Unload (Wiz-War)",
}
