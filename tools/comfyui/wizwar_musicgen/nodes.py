"""MusicGen nodes for ComfyUI (Wiz-War, wiz-war-nzy.3).

Loads facebook/musicgen-* models from local transformers folders under <models>/musicgen/<name> and returns
ComfyUI's native AUDIO ({'waveform': [B, C, T] float tensor, 'sample_rate': int}), so SaveAudio / PreviewAudio work.
"""
import gc
import os

import torch

try:
    import folder_paths  # ComfyUI
except ImportError:  # unit tests, or running outside ComfyUI
    folder_paths = None

FOLDER = "musicgen"
WINDOW_S = 30.0
OVERLAP_S = 10.0
MAX_DURATION_S = 300.0


def _sibling_roots():
    """A `musicgen` folder beside every models folder ComfyUI already knows (checkpoints, text_encoders, ...).

    ComfyUI Desktop keeps its model paths in a file it manages (instance-model-paths/*.yaml), so we can't rely on a
    `musicgen:` entry there; models in <models base>/musicgen are found this way instead."""
    roots = []
    for name in ("checkpoints", "text_encoders", "vae", "loras"):
        entry = folder_paths.folder_names_and_paths.get(name)
        if not entry:
            continue
        for p in entry[0]:
            cand = os.path.join(os.path.dirname(os.path.normpath(p)), FOLDER)
            if cand not in roots:
                roots.append(cand)
    return roots


def _register_folder():
    if folder_paths is None:
        return
    default = os.path.join(folder_paths.models_dir, FOLDER)
    if FOLDER in folder_paths.folder_names_and_paths:
        paths = folder_paths.folder_names_and_paths[FOLDER][0]
        if default not in paths:
            paths.append(default)
    else:
        folder_paths.folder_names_and_paths[FOLDER] = ([default], set())
    paths = folder_paths.folder_names_and_paths[FOLDER][0]
    for cand in _sibling_roots():
        if cand not in paths:
            paths.append(cand)
    extra = os.environ.get("WIZWAR_MUSICGEN_DIR")
    if extra and extra not in paths:
        paths.append(extra)


_register_folder()


def musicgen_roots():
    if folder_paths is not None:
        return list(folder_paths.folder_names_and_paths.get(FOLDER, ([], set()))[0])
    extra = os.environ.get("WIZWAR_MUSICGEN_DIR")
    return [extra] if extra else []


def list_models():
    names = set()
    for root in musicgen_roots():
        if os.path.isdir(root):
            for n in os.listdir(root):
                if os.path.isfile(os.path.join(root, n, "config.json")):
                    names.add(n)
    return sorted(names)


def resolve_model_dir(name):
    roots = musicgen_roots()
    for root in roots:
        d = os.path.join(root, name)
        if os.path.isfile(os.path.join(d, "config.json")):
            return d
    where = ", ".join(roots) or "(no musicgen folder registered)"
    raise FileNotFoundError(
        f"MusicGen model '{name}' not found. Looked for <folder>/{name}/config.json in: {where}. "
        "Run tools/install-musicgen.ps1 (it downloads into <models>\\musicgen\\<name>), or add a 'musicgen:' entry "
        "to ComfyUI's extra_model_paths.yaml, or set WIZWAR_MUSICGEN_DIR, then restart ComfyUI."
    )


def _device():
    return "cuda" if torch.cuda.is_available() else "cpu"


def _free_comfy_models():
    """Ask ComfyUI to unload image models first so MusicGen gets the whole 8 GB."""
    try:
        import comfy.model_management as mm
        mm.unload_all_models()
        mm.soft_empty_cache()
    except Exception:
        pass


def _empty_cache():
    gc.collect()
    if torch.cuda.is_available():
        torch.cuda.empty_cache()


_CACHE = {}


def load_model(name, force_reload=False):
    path = resolve_model_dir(name)
    key = (path, _device())
    if key in _CACHE and not force_reload:
        return _CACHE[key]
    unload_all()
    _free_comfy_models()
    import transformers

    cfg = transformers.AutoConfig.from_pretrained(path, local_files_only=True)
    melody = getattr(cfg, "model_type", "") == "musicgen_melody"
    cls = transformers.MusicgenMelodyForConditionalGeneration if melody else transformers.MusicgenForConditionalGeneration
    device = _device()
    dtype = torch.float16 if device == "cuda" else torch.float32
    model = cls.from_pretrained(path, torch_dtype=dtype, local_files_only=True).to(device)
    model.eval()
    processor = transformers.AutoProcessor.from_pretrained(path, local_files_only=True)
    enc = model.config.audio_encoder
    handle = {
        "name": name,
        "path": path,
        "model": model,
        "processor": processor,
        "melody": melody,
        "device": device,
        "dtype": dtype,
        "sample_rate": int(enc.sampling_rate),
        "frame_rate": float(getattr(enc, "frame_rate", 50)),
        "key": key,
    }
    _CACHE[key] = handle
    return handle


def unload_all():
    for h in list(_CACHE.values()):
        try:
            h["model"].to("cpu")
        except Exception:
            pass
        h["model"] = None
    _CACHE.clear()
    _empty_cache()


def _to_mono(waveform, sr, target_sr):
    """[B, C, T] or [C, T] tensor -> 1-D float32 at target_sr (linear resample, fine for melody chroma)."""
    w = waveform
    if w.dim() == 3:
        w = w[0]
    w = w.float().mean(dim=0)
    if sr != target_sr:
        n = max(1, int(round(w.shape[-1] * target_sr / sr)))
        w = torch.nn.functional.interpolate(w[None, None], size=n, mode="linear", align_corners=False)[0, 0]
    return w


def _crossfade_append(acc, new, overlap):
    """Append new [C, T] onto acc [C, T], crossfading `overlap` samples."""
    overlap = min(overlap, acc.shape[-1], new.shape[-1])
    if overlap <= 0:
        return torch.cat([acc, new], dim=-1)
    fade = torch.linspace(0, 1, overlap)
    mixed = acc[..., -overlap:] * (1 - fade) + new[..., :overlap] * fade
    return torch.cat([acc[..., :-overlap], mixed, new[..., overlap:]], dim=-1)


def generate(handle, prompt, duration, seed, guidance_scale, temperature, top_k, melody=None):
    if handle.get("model") is None:
        # ComfyUI caches the loader's output, so after an unload the next job gets this stale handle: reload it.
        handle.update(load_model(handle["name"]))
        # register this handle itself, so the next unload_all clears it (and the next job reloads again)
        _CACHE[handle["key"]] = handle
    if not prompt or not prompt.strip():
        raise ValueError("MusicGen prompt is empty.")
    duration = float(max(1.0, min(duration, MAX_DURATION_S)))
    model, proc = handle["model"], handle["processor"]
    sr, fr, device = handle["sample_rate"], handle["frame_rate"], handle["device"]

    torch.manual_seed(seed)
    if torch.cuda.is_available():
        torch.cuda.manual_seed_all(seed)

    melody_mono = None
    if melody is not None:
        if not handle["melody"]:
            raise ValueError(f"Model '{handle['name']}' is not a melody model; use musicgen-melody or musicgen-stereo-melody, or disconnect the melody input.")
        melody_mono = _to_mono(melody["waveform"], int(melody["sample_rate"]), sr)

    gen_kwargs = dict(do_sample=True, guidance_scale=float(guidance_scale), temperature=float(temperature), top_k=int(top_k))

    def run(seconds, audio_prompt=None, melody_seg=None):
        kw = {"text": [prompt], "padding": True, "return_tensors": "pt"}
        if audio_prompt is not None:
            kw["audio"] = [audio_prompt.float().cpu().numpy()]
            kw["sampling_rate"] = sr
        elif melody_seg is not None:
            kw["audio"] = [melody_seg.cpu().numpy()]
            kw["sampling_rate"] = sr
        inputs = proc(**kw)
        inputs = {k: (v.to(device) if hasattr(v, "to") else v) for k, v in dict(inputs).items()}
        for k in ("input_values", "input_features"):
            if k in inputs and torch.is_floating_point(inputs[k]):
                inputs[k] = inputs[k].to(handle["dtype"])
        with torch.inference_mode():
            out = model.generate(**inputs, max_new_tokens=max(1, int(round(seconds * fr))), **gen_kwargs)
        return out[0].float().cpu()  # [C, T]

    def melody_slice(start_s, seconds):
        if melody_mono is None:
            return None
        a, b = int(start_s * sr), int((start_s + seconds) * sr)
        seg = melody_mono[a:b]
        return seg if seg.numel() > sr // 2 else melody_mono[: int(seconds * sr)]

    first = min(duration, WINDOW_S)
    acc = run(first, melody_seg=melody_slice(0, first))
    produced = first
    overlap_n = int(OVERLAP_S * sr)
    while produced < duration - 1e-3:
        step = min(WINDOW_S - OVERLAP_S, duration - produced)
        if handle["melody"]:
            # Melody models condition on chroma, not an audio prompt: generate a fresh window and crossfade.
            new = run(step + OVERLAP_S, melody_seg=melody_slice(produced - OVERLAP_S, step + OVERLAP_S))
            acc = _crossfade_append(acc, new, overlap_n)
        else:
            tail = acc[..., -overlap_n:]
            prompt_audio = tail if tail.shape[0] > 1 else tail[0]
            out = run(step, audio_prompt=prompt_audio)
            # transformers returns the audio prompt followed by the continuation; keep only the new part.
            new = out[..., tail.shape[-1]:] if out.shape[-1] > tail.shape[-1] else out
            acc = torch.cat([acc, new], dim=-1)
        produced += step

    acc = acc[..., : int(round(duration * sr))]
    return {"waveform": acc.unsqueeze(0).contiguous(), "sample_rate": sr}


class WizWarMusicGenLoader:
    CATEGORY = "audio/musicgen"
    RETURN_TYPES = ("MUSICGEN_MODEL",)
    RETURN_NAMES = ("model",)
    FUNCTION = "load"

    @classmethod
    def INPUT_TYPES(cls):
        models = list_models() or ["(no models in <models>/musicgen)"]
        default = "musicgen-stereo-medium" if "musicgen-stereo-medium" in models else models[0]
        return {
            "required": {
                "model_name": (models, {"default": default}),
                "force_reload": ("BOOLEAN", {"default": False, "tooltip": "Unload any cached MusicGen model and load again."}),
            }
        }

    def load(self, model_name, force_reload=False):
        return (load_model(model_name, force_reload),)


class WizWarMusicGenGenerate:
    CATEGORY = "audio/musicgen"
    RETURN_TYPES = ("AUDIO",)
    RETURN_NAMES = ("audio",)
    FUNCTION = "generate"

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "model": ("MUSICGEN_MODEL",),
                "prompt": ("STRING", {"multiline": True, "default": "dark fantasy dungeon ambience, low strings, slow"}),
                "duration": ("FLOAT", {"default": 30.0, "min": 1.0, "max": MAX_DURATION_S, "step": 1.0,
                                       "tooltip": "Seconds. Over 30 s continues in 30 s windows with a 10 s overlap."}),
                "seed": ("INT", {"default": 0, "min": 0, "max": 0xFFFFFFFF}),
                "guidance_scale": ("FLOAT", {"default": 3.0, "min": 1.0, "max": 15.0, "step": 0.1}),
                "temperature": ("FLOAT", {"default": 1.0, "min": 0.05, "max": 2.0, "step": 0.05}),
                "top_k": ("INT", {"default": 250, "min": 1, "max": 2048}),
                "keep_loaded": ("BOOLEAN", {"default": False, "tooltip": "Keep the model on the GPU after generating."}),
            },
            "optional": {"melody": ("AUDIO",)},
        }

    def generate(self, model, prompt, duration, seed, guidance_scale, temperature, top_k, keep_loaded=False, melody=None):
        try:
            audio = generate(model, prompt, duration, seed, guidance_scale, temperature, top_k, melody)
        finally:
            if not keep_loaded:
                unload_all()
        return (audio,)


class WizWarMusicGenUnload:
    CATEGORY = "audio/musicgen"
    RETURN_TYPES = ()
    FUNCTION = "unload"
    OUTPUT_NODE = True

    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {}}

    def unload(self):
        unload_all()
        return ()


NODE_CLASS_MAPPINGS = {
    "WizWarMusicGenLoader": WizWarMusicGenLoader,
    "WizWarMusicGenGenerate": WizWarMusicGenGenerate,
    "WizWarMusicGenUnload": WizWarMusicGenUnload,
}
NODE_DISPLAY_NAME_MAPPINGS = {
    "WizWarMusicGenLoader": "MusicGen Loader (Wiz-War)",
    "WizWarMusicGenGenerate": "MusicGen Generate (Wiz-War)",
    "WizWarMusicGenUnload": "MusicGen Unload (Wiz-War)",
}
