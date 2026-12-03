"""TTS worker for the wizwar_tts ComfyUI nodes (Wiz-War, wiz-war-nzy.4).

Runs inside an isolated venv (Python 3.11, its own torch), never in ComfyUI's Python, so Chatterbox's and
Parler-TTS's pinned torch/transformers can't break ComfyUI. The node starts it as a subprocess from inside a ComfyUI
queue job and talks JSON lines over stdin/stdout:

    request  {"op": "speak" | "design" | "align" | "ping", ...}
    reply    @@WIZWAR@@ {"ok": true, ...}   or   @@WIZWAR@@ {"ok": false, "error": "..."}

Audio goes through 16-bit PCM WAV files named in the request. Library chatter goes to stderr. With WIZWAR_TTS_FAKE=1
no model is loaded and a tone is written instead (the GPU-free tests use this).
"""
import json
import os
import sys
import wave

MARK = "@@WIZWAR@@ "
FAKE = os.environ.get("WIZWAR_TTS_FAKE") == "1"

_out = os.fdopen(os.dup(sys.stdout.fileno()), "w", encoding="utf-8", buffering=1)
sys.stdout = sys.stderr  # anything a library prints must not corrupt the protocol

_models = {}


def reply(obj):
    _out.write(MARK + json.dumps(obj) + "\n")
    _out.flush()


def write_wav(path, samples, sr):
    import numpy as np

    a = np.clip(np.asarray(samples, dtype=np.float32).reshape(-1), -1.0, 1.0)
    with wave.open(path, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(int(sr))
        w.writeframes((a * 32767.0).astype("<i2").tobytes())
    return len(a) / float(sr)


def read_wav(path):
    import numpy as np

    with wave.open(path, "rb") as w:
        sr, ch, n = w.getframerate(), w.getnchannels(), w.getnframes()
        a = np.frombuffer(w.readframes(n), dtype="<i2").astype(np.float32) / 32768.0
    return a.reshape(-1, ch).mean(axis=1), sr


def seed_all(seed):
    import random

    random.seed(seed)
    try:
        import numpy as np

        np.random.seed(seed % (2**32))
    except Exception:
        pass
    if not FAKE:
        import torch

        torch.manual_seed(seed)
        if torch.cuda.is_available():
            torch.cuda.manual_seed_all(seed)


def device():
    import torch

    return "cuda" if torch.cuda.is_available() else "cpu"


def stretch(samples, speed):
    if abs(speed - 1.0) < 1e-3:
        return samples
    import librosa

    return librosa.effects.time_stretch(samples, rate=float(speed))


def fake_tone(seconds, sr=24000, hz=180.0):
    import numpy as np

    t = np.arange(int(seconds * sr)) / sr
    return 0.3 * np.sin(2 * np.pi * hz * t) * (0.5 + 0.5 * np.sin(2 * np.pi * 3 * t)), sr


def chatterbox(model_dir):
    m = _models.get(("chatterbox", model_dir))
    if m is None:
        from chatterbox.tts import ChatterboxTTS

        m = ChatterboxTTS.from_local(model_dir, device())
        _models[("chatterbox", model_dir)] = m
    return m


def op_speak(req):
    text = (req.get("text") or "").strip()
    if not text:
        raise ValueError("text is empty")
    seed_all(int(req.get("seed", 0)))
    if FAKE:
        wav, sr = fake_tone(0.06 * len(text) + 0.3)
    else:
        model = chatterbox(req["model_dir"])
        ref = req.get("ref") or None
        if ref and not os.path.isfile(ref):
            raise FileNotFoundError(f"reference clip not found: {ref}")
        out = model.generate(
            text,
            audio_prompt_path=ref,
            exaggeration=float(req.get("exaggeration", 0.5)),
            cfg_weight=float(req.get("cfg_weight", 0.5)),
            temperature=float(req.get("temperature", 0.8)),
        )
        wav, sr = out.squeeze(0).float().cpu().numpy(), model.sr
    wav = stretch(wav, float(req.get("speed", 1.0)))
    return {"duration": write_wav(req["out"], wav, sr), "sample_rate": sr}


def op_design(req):
    text = (req.get("text") or "").strip()
    desc = (req.get("description") or "").strip()
    if not text or not desc:
        raise ValueError("both text and description are required")
    seed_all(int(req.get("seed", 0)))
    if FAKE:
        wav, sr = fake_tone(0.06 * len(text) + 0.3, hz=140.0)
    else:
        key = ("parler", req["model_dir"])
        if key not in _models:
            import torch
            from parler_tts import ParlerTTSForConditionalGeneration
            from transformers import AutoTokenizer

            dev = device()
            dtype = torch.float16 if dev == "cuda" else torch.float32
            model = ParlerTTSForConditionalGeneration.from_pretrained(req["model_dir"], torch_dtype=dtype).to(dev)
            tok = AutoTokenizer.from_pretrained(req["model_dir"])
            _models[key] = (model, tok, dev)
        model, tok, dev = _models[key]
        import torch

        d = tok(desc, return_tensors="pt").to(dev)
        p = tok(text, return_tensors="pt").to(dev)
        with torch.inference_mode():
            gen = model.generate(input_ids=d.input_ids, attention_mask=d.attention_mask,
                                 prompt_input_ids=p.input_ids, prompt_attention_mask=p.attention_mask)
        wav, sr = gen.float().cpu().numpy().squeeze(), model.config.sampling_rate
    return {"duration": write_wav(req["out"], wav, sr), "sample_rate": sr}


def op_align(req):
    """Word timestamps with Whisper (transformers pipeline). Returns [{word, start, end}] in seconds."""
    if FAKE:
        words = (req.get("text") or "").split()
        return {"words": [{"word": w, "start": i * 0.4, "end": i * 0.4 + 0.3} for i, w in enumerate(words)]}
    key = ("whisper", req["model_dir"])
    if key not in _models:
        import torch
        from transformers import pipeline

        dev = device()
        _models[key] = pipeline("automatic-speech-recognition", model=req["model_dir"], device=dev,
                                torch_dtype=torch.float16 if dev == "cuda" else torch.float32)
    asr = _models[key]
    samples, sr = read_wav(req["wav"])
    res = asr({"raw": samples, "sampling_rate": sr}, return_timestamps="word", generate_kwargs={"language": "en"})
    words = []
    for c in res.get("chunks", []):
        a, b = c.get("timestamp") or (None, None)
        if a is None:
            continue
        words.append({"word": c["text"].strip(), "start": float(a), "end": float(b if b is not None else a + 0.2)})
    return {"words": words, "transcript": res.get("text", "").strip()}


OPS = {"speak": op_speak, "design": op_design, "align": op_align, "ping": lambda _r: {"pong": True, "fake": FAKE}}


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
            if req.get("op") == "quit":
                break
            fn = OPS.get(req.get("op"))
            if fn is None:
                raise ValueError(f"unknown op {req.get('op')!r}")
            reply({"ok": True, **fn(req)})
        except Exception as e:  # report, keep serving
            import traceback

            traceback.print_exc()
            reply({"ok": False, "error": f"{type(e).__name__}: {e}"})


if __name__ == "__main__":
    main()
