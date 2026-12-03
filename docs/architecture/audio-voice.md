# Tutorial voice: TTS research and the `wizwar_tts` node

Last reviewed: 2026-12-02

Bead wiz-war-nzy.4. Goal: voice every guide line in `data/locales/en.tutorial.json` (the basic and advanced
tutorials, 26 lines) with a warm, wise, slightly mischievous old wizard, on the art PC (RTX 2070, 8 GB; ComfyUI
Desktop 0.47, Python 3.13.12, torch 2.12.1+cu130), through ComfyUI's single queue, with lip-sync timings for the
guide's mouth shapes (`rest`, `A`, `E`, `O`, `MBP`; [tutorial.md](tutorial.md)). Researched 2026-12-02 from PyPI
metadata, the model cards and the GitHub repos. The game is never monetised, so non-commercial licences are
acceptable.

## Models

| Model | Python / torch pins (PyPI) | VRAM | Expressive character voice | Cloning | Speed (2070, est.) | Licence |
| --- | --- | --- | --- | --- | --- | --- |
| **Chatterbox** (Resemble AI, `chatterbox-tts` 0.1.7) | `>=3.10`, but **`torch==2.6.0`, `torchaudio==2.6.0`** on Python < 3.14, `transformers==5.2.0`, `diffusers==0.29.0`, `gradio==6.8.0`, numpy < 2 on 3.12 and below; pure-Python wheel | ~3–4 GB (0.5 B Llama backbone + S3Gen flow vocoder) | Best of the five: `exaggeration` (emotion intensity) and `cfg_weight` (pacing); beat ElevenLabs in Resemble's blind test | Zero-shot from a 5–15 s clip (uses the first 10 s) | ~1× real time, a few seconds a line | MIT (outputs carry Resemble's inaudible Perth watermark) |
| F5-TTS (`f5-tts` 1.2.0) | no `requires-python`; `torch>=2.0`, but pulls `torchcodec` (compiled, tied to the torch version), `bitsandbytes`, `wandb`, `gradio>=6.15` | ~3 GB | Natural, but expression comes only from the reference clip; no emotion control | Zero-shot, needs a clip **and its transcript** (< 12 s) | Fast (flow matching, 32 steps) | Code MIT, weights **CC-BY-NC 4.0** (acceptable) |
| XTTS-v2 (`coqui-tts` 0.28.0, the Idiap fork) | `>=3.10,<3.15`, `transformers>=4.57`, numba, `monotonic-alignment-search` (compiled) | ~3–4 GB | Good, a little flat; no emotion control | Zero-shot from a ~6 s clip | ~1× real time | Coqui Public Model Licence, **non-commercial** (acceptable) |
| Kokoro-82M (`kokoro` 0.9.4) | **`<3.13`** (also `misaki`), so not in Desktop's Python | < 1 GB | Clean and fast, but fixed preset voices, narrator-like; no old-wizard voice | **None** (54 preset voices only) | Very fast | Apache-2.0 |
| Parler-TTS (`parler-tts` 0.2.3) | **`transformers==4.46.1`** (exact), sdist only, `descript-audio-codec` | mini 880 M ~2 GB; large 2.3 B ~5 GB fp16 | Voice from a text description ("an old man with a warm, raspy voice..."); fair quality, less lively than Chatterbox | No cloning; the description is the voice (not stable across lines from seed alone) | ~1–2× real time | Apache-2.0 |

Notes:

- **None of them can go into Desktop's Python safely.** Chatterbox would downgrade torch from 2.12/cu130 to 2.6 (and
  transformers to 5.2.0, a pin that also fights other nodes); Parler pins transformers 4.46.1, which would break
  current ComfyUI nodes that need newer transformers (our MusicGen node among them); Kokoro refuses Python 3.13;
  F5-TTS's `torchcodec` must match torch exactly; XTTS adds numba and compiled extensions to the shared env.
- RTX 2070 (Turing, sm_75) is supported by the torch 2.6 cu124 wheels. No flash-attention or bf16 needed.

## ComfyUI TTS nodes

| Node | Maintenance | Dependencies | Native AUDIO | Local model folders | Verdict |
| --- | --- | --- | --- | --- | --- |
| [diodiogod/TTS-Audio-Suite](https://github.com/diodiogod/TTS-Audio-Suite) | Very active (1.3k stars, pushed 2026-12-01, 62 issues) | Huge multi-engine install into ComfyUI's Python via its own `install.py` (selective `--no-deps`, numpy/numba juggling, `transformers>=5.3`, phonemizer + espeak, mediapipe) | Yes | Yes (`models/TTS/...`) | Powerful, but it rewrites ComfyUI's environment and is a moving target; no clear licence (NOASSERTION) |
| [wildminder/ComfyUI-Chatterbox](https://github.com/wildminder/ComfyUI-Chatterbox) | Active (107 stars, pushed 2026-10) | Vendored Chatterbox into ComfyUI's Python (`s3tokenizer`, etc.) | Yes | Yes | Closest fit, but runs in-process, so it shares the env risk; Apache-2.0 |
| [filliptm/ComfyUI_Fill-ChatterBox](https://github.com/filliptm/ComfyUI_Fill-ChatterBox) | 244 stars, pushed 2026-08 | Installs into ComfyUI's Python | Yes | HF cache | No licence |
| [niknah/ComfyUI-F5-TTS](https://github.com/niknah/ComfyUI-F5-TTS) | 278 stars, pushed 2026-11 | `f5-tts` into ComfyUI's Python (torchcodec) | Yes | Yes | F5 only; MIT |
| [stavsap/comfyui-kokoro](https://github.com/stavsap/comfyui-kokoro) | 67 stars, pushed 2026-02 | kokoro / misaki (Python < 3.13) | Yes | Yes | Won't install on 3.13; no cloning |
| [smthemex/ComfyUI_ParlerTTS](https://github.com/smthemex/ComfyUI_ParlerTTS) | 52 stars, pushed 2026-11 | parler-tts (transformers 4.46.1 pin) | Yes | Yes | Would downgrade transformers |

## Decision

- **Chatterbox speaks every line**, cloned from one reference clip per voice: the best expressiveness on the card
  (`exaggeration` for the mischievous lines, `cfg_weight` around 0.3–0.4 for an unhurried old man), MIT, fits 8 GB.
- **Parler-TTS (mini v1.1) designs the candidate voices**: a text description reads a ~12 s reference script, and
  that clip becomes Chatterbox's cloning reference, so the voice stays the same on every line. A CC0 recording can
  be used instead (`ref` in `tools/audio/voice-candidates.json`).
- **Whisper base.en word timestamps** (MIT, ~150 MB of VRAM, in the Chatterbox venv's transformers) give the lip
  sync; words are mapped to the five mouth shapes. If Whisper's words don't match the script closely enough, the
  amplitude envelope is used.
- Rejected: F5-TTS (no emotion control, needs transcripts), XTTS-v2 (flatter, heavier env), Kokoro (no cloning, no
  old-man voice), and the surveyed nodes (all install into ComfyUI's Python).

**Isolation: our own node, isolated venvs, workers inside ComfyUI's queue.** `tools/install-tts.ps1` makes two
Python 3.11 venvs with uv under `<models>\tts\envs` (`chatterbox`: chatterbox-tts 0.1.7 + Whisper; `parler`:
parler-tts 0.2.3), each with torch 2.6.0+cu124. ComfyUI's Python gets nothing. The `wizwar_tts` node (in
ComfyUI's process, only numpy and torch) runs a job by starting `worker.py` in the right venv and talking JSON lines
over stdin/stdout, with audio as temporary WAV files. Because the node runs inside a ComfyUI job, the queue still
owns the GPU: the node first asks ComfyUI to unload its models, only one worker runs at a time (switching engines
stops the other), and the worker exits after the job (`keep_loaded` keeps it for a batch; `TTS Unload` or the next
non-keep job ends it), which frees all its VRAM. A subprocess per engine was preferred over an HTTP worker: no
port, no service to keep running, and nothing can use the GPU outside the queue.

```mermaid
flowchart LR
  client["tools/voice-gen.mjs<br/>(dev machine)"] -- "idle /queue, POST /prompt,<br/>/upload/image, /history, /view" --> comfy
  subgraph artpc[Art PC]
    comfy["ComfyUI Desktop<br/>Python 3.13, torch 2.12"]
    node["wizwar_tts nodes<br/>(in ComfyUI's process)"]
    cb["envs/chatterbox<br/>Py 3.11, torch 2.6<br/>Chatterbox + Whisper"]
    pa["envs/parler<br/>Py 3.11, torch 2.6<br/>Parler-TTS"]
    comfy --> node
    node -- "worker.py, JSON lines + WAV" --> cb
    node -- "worker.py, JSON lines + WAV" --> pa
  end
  client -- "raw FLAC + words JSON" --> share[("share audio/raw/voice/")]
  client -- "trim, de-ess, -16 LUFS,<br/>Opus + AAC, lip-sync JSON" --> out[("share audio/voice/,<br/>review/audio/voice/")]
```

## The node (`tools/comfyui/wizwar_tts`, category `audio/tts`)

- **TTS Voice**: a reference clip from `<tts>/voices` or an `audio` input (at least 3 s; 5–15 s of clean speech is
  best), or `(default voice)` (Chatterbox's built-in voice).
- **TTS Speak, Chatterbox**: voice, model, text, `exaggeration`, `cfg_weight`, `temperature`, `speed` (time-stretch
  after generation, pitch kept), seed, `keep_loaded` → native AUDIO.
- **TTS Voice Design, Parler**: model, description, text, seed → AUDIO (feed it to TTS Voice's `audio`).
- **TTS Word Timings, Whisper**: AUDIO + script → STRING (`{text, transcript, duration, words: [{word, start, end}]}`);
  **Text Output** puts a string in the job history (`outputs[id].text`) for API clients. **TTS Unload** stops the
  worker.
- Models are found in `<tts>` = a `tts` folder beside ComfyUI's known model folders (so `D:\comfyui-models\tts` with
  Desktop's registered `D:\comfyui-models`), or `WIZWAR_TTS_DIR`. The engine is detected from the folder
  (`t3_cfg.safetensors`, or `config.json` `model_type` `parler_tts` / `whisper`). Venvs: `<tts>/envs/<env>`, or
  `WIZWAR_TTS_PYTHON[_<ENV>]`.
- Errors name what's missing and the script that fixes it; a worker crash or timeout (10 min) raises with the tail
  of its log.
- Tests without a GPU: `python -m unittest discover -s tools/comfyui/wizwar_tts/tests` (needs numpy, optionally
  torch) run the real worker with `WIZWAR_TTS_FAKE=1`, which writes tones instead of loading models.

## The client (`tools/voice-gen.mjs`)

- `lines` lists the spoken lines (`tools/audio/voice-lines.mjs`): every `say` in `data/tutorial/*.json` (including
  `missed` and `fallen`), formatted with its step's params (names through `tutorial.name.<id>`, ICU plurals). Each
  is `<text key>-<first 10 hex of sha256(text)>`, so a line regenerates only when its spoken text changes.
- `design [id ...]`: for each candidate in `tools/audio/voice-candidates.json`, Parler reads `refScript` with the
  candidate's description and seed (`audio/raw/voice/candidates/<id>/ref.flac` on the share), then Chatterbox reads
  the four `samples` lines cloned from it; `review/audio/voice/index.html` plays them side by side.
- `run [--voice <id>] [--keys ...] [--redo]`: every missing line for the chosen voice, raw FLAC and Whisper words in
  `audio/raw/voice/<voice>/en/`. One job at a time: the first check fails on a busy queue (unless `--force`), later
  jobs wait for it to empty; the worker stays loaded across the batch and an Unload job ends it.
- Post-processing (`process` redoes it without the GPU): trim silence at -45 dBFS (50 ms / 150 ms pads), 70 Hz
  high-pass, light `deesser`, short fades, two-pass `loudnorm` to -16 LUFS / -1.5 dBTP, 48 kHz mono Opus `.webm`
  (32 kbps) and AAC `.m4a` (64 kbps), and `<id>.lipsync.json` (`duration`, `source` `whisper` or `envelope`,
  `words`, `visemes: [{t, v}]` shifted by the trim) plus an `index.json`, in `audio/voice/<voice>/en/`.
- Lip sync: each word's letters map to shapes (a → A; e, i, y → E; o, u, w → O; m, b, p → MBP; other consonants fold
  into their neighbours) spread over the word's span, with `rest` in pauses over 150 ms and at the end. Envelope
  fallback: RMS at 30 fps, relative to the clip's peak (> 0.55 A, > 0.3 O, > 0.1 E, else rest), 60 ms minimum hold.

Bringing the chosen voice into `assets/` and playing it in the tutorial (the voice bus, captions, skip and replay)
is the next step of the bead, after Owyn picks a candidate.
