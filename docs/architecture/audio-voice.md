# Tutorial voice: Chatterbox pipeline and TTS research

Last reviewed: 2026-12-13

Bead wiz-war-nzy.4. Goal: voice every guide line in `data/locales/en.tutorial.json` (the basic and advanced
tutorials, 26 lines) with a warm, wise, slightly mischievous old wizard, on the art PC (RTX 2070, 8 GB; ComfyUI
Desktop 0.47, Python 3.13.12, torch 2.12.1+cu130), through ComfyUI's single queue, with lip-sync timings for the
guide's mouth shapes (`rest`, `A`, `E`, `O`, `MBP`; [tutorial.md](tutorial.md)). Researched 2026-12-02 from PyPI
metadata, the model cards and the GitHub repos. The game is never monetised, so non-commercial licences are
acceptable.

## Voice acting pipeline

What we actually run, checked on the art PC on 2026-12-07 (read-only: `/object_info`, ComfyUI-Manager's
`/v2/customnode/installed`, and the folders on disk).

| Piece | What we use |
| --- | --- |
| Custom node pack | **ComfyUI-ChatterboxTTS 2.0.6** (Comfy registry id `ComfyUI-ChatterboxTTS`, listed in Manager as "WM Chatterbox TTS Revised"), from [wildminder/ComfyUI-Chatterbox](https://github.com/wildminder/ComfyUI-Chatterbox). Installed through ComfyUI-Manager (a registry install, so no `.git`; version from its `pyproject.toml` and Manager) in `C:\Users\Owner\AppData\Local\Comfy-Desktop\ComfyUI-Installs\ComfyUI\ComfyUI\custom_nodes\ComfyUI-ChatterboxTTS`, Python module `custom_nodes.ComfyUI-ChatterboxTTS`, category `WMNodes/sound/tts`. |
| Node classes | `LoadAudio` (core) → **`ChatterboxTTS`** (English) or **`ChatterboxMTLTTS`** (other languages) → `SaveAudio` (core). The pack's other nodes (ChatterboxDialog, ChatterboxSRT, ChatterboxVC) are not used. |
| English model | Pack `chatterbox` = the official [ResembleAI/chatterbox](https://huggingface.co/ResembleAI/chatterbox) weights, in ComfyUI's shared models folder under `tts/chatterbox/` (the node's `CHATTERBOX_MODEL_SUBDIR`): `C:\Users\Owner\AppData\Local\Comfy-Desktop\ComfyUI-Shared\models\tts\chatterbox\chatterbox\` holds `t3_cfg.safetensors` (2.1 GB), `s3gen.safetensors` (1.06 GB), `ve.safetensors`, `tokenizer.json`, `conds.pt`; `tts\chatterbox\_shared\` holds shared copies of `s3gen` and `ve`. The node downloaded them from Hugging Face on first use. |
| Multilingual model | Same pack `chatterbox`, checkpoint `model_version` **`t3_mtl23ls_v3.safetensors`** (official, from the same repo), 23 languages. Not on disk yet: no non-English locale has been voiced, so the node downloads it into the same `tts\chatterbox\chatterbox\` folder on the first `ChatterboxMTLTTS` job. |
| Workflows (repo) | [`tools/comfy/workflows/chatterbox-tts.api.json`](../../tools/comfy/workflows/chatterbox-tts.api.json) (English) and [`tools/comfy/workflows/chatterbox-mtl-tts.api.json`](../../tools/comfy/workflows/chatterbox-mtl-tts.api.json) (others): node 1 LoadAudio, 2 the TTS node (`audio_prompt` = 1), 3 SaveAudio. Fixed in the file: `model_pack_name` `chatterbox`, `dtype` fp32 (the RTX 2070 has no bf16), `attention_mode` sdpa, `use_watermark` false. |
| Client | [`tools/voice-gen.mjs`](../../tools/voice-gen.mjs) on the dev machine, over ComfyUI's HTTP API (`COMFY_URL` in `tools/artpc.mjs`). |

**Inputs `voice-gen.mjs` sets per line:** node 1 `audio` = the reference clip it uploaded to ComfyUI's
`input/wizwar-voice-refs/`; node 2 `text` (the spoken text), `exaggeration`, `cfg_weight`, `temperature`, `seed`
(and `language` for ChatterboxMTLTTS, from `chatterboxLanguage(locale)`); node 3 `filename_prefix`
`wizwar/voice/<line id>`. The settings come from the chosen candidate:

| Guide | Candidates file | `chosen` | Reference clip | exaggeration | cfg_weight | temperature | seed |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Star sage (`guide`) | [`tools/audio/voice-candidates.json`](../../tools/audio/voice-candidates.json) | `yearsley@0.8` | `yearsley-alchemy` (Peter Yearsley, LibriVox) | 0.8 | 0.4 | 0.8 | 101 |
| Moon aunt (`guide-moon`, `--guide moon`) | [`tools/audio/voice2-candidates.json`](../../tools/audio/voice2-candidates.json) | `golding@0.5` | `golding-magicworld` (Ruth Golding, LibriVox) | 0.5 | 0.4 | 0.8 | 101 |

The reference clips are cut by `tools/audio/voice-refs.mjs` from [`tools/audio/voice-refs.json`](../../tools/audio/voice-refs.json)
into `audio/voice-refs/<id>.flac` on the share. Seed 0 means random in this node, so the client refuses it.

```mermaid
flowchart TD
  text["data/tutorial/*.json + data/locales/&lt;code&gt;.tutorial.json<br/>(voice-lines.mjs: spoken text, hash)"] --> vg
  refs["share audio/voice-refs/&lt;id&gt;.flac<br/>(voice-refs.mjs)"] --> vg
  cand["voice-candidates.json / voice2-candidates.json<br/>(chosen voice + settings)"] --> vg
  vg["tools/voice-gen.mjs run<br/>(idle-queue check, one line per job)"]
  subgraph pc[Art PC ComfyUI]
    la["LoadAudio<br/>input/wizwar-voice-refs/"] --> tts["ChatterboxTTS (en)<br/>ChatterboxMTLTTS (other)<br/>pack chatterbox"]
    tts --> sa["SaveAudio<br/>output/wizwar/voice/"]
  end
  vg -- "upload ref, POST /prompt<br/>chatterbox-*.api.json" --> la
  sa -- "/view" --> raw[("share audio/raw/voice/&lt;voice&gt;/&lt;locale&gt;/")]
  raw --> proc["process: trim, de-ess, -16 LUFS,<br/>Opus + AAC, envelope lip sync"]
  proc --> rev[("share audio/voice/ +<br/>review pages")]
  rev --> stage["stage (menu tour): voice-pending.json<br/>manifest status in-review"]
  stage --> ok{"Owyn approves"}
  ok -- yes --> imp["import: assets/audio/voice/&lt;locale&gt;/&lt;guide&gt;/<br/>data/audio/voice-lines.json"]
  ok -- "no: --redo --keys" --> vg
  imp --> man["npm run art:manifest<br/>node tools/check-audio.mjs"]
```

Step by step:

1. **Check the PC.** `npm run art:check-pc` (ComfyUI up, queue idle, share mounted), then
   `node tools/voice-gen.mjs check` (fails unless `ChatterboxTTS` and `LoadAudio` are on `/object_info` and the
   `chatterbox` pack is offered).
2. **See the lines.** `node tools/voice-gen.mjs lines [--locale <code>] [--set menu-tour]`: each line is
   `<text key>-<hash of the spoken text>`, so only changed text regenerates.
3. **(New voice only) design.** `design [id ...]` reads the sample lines with every candidate × exaggeration; Owyn
   listens on `review/audio/voice/index.html` (or `voice2/`) and sets `"chosen"`.
4. **Generate, one line per session.** `run [--guide moon] [--set menu-tour] --keys <key>` voices a line; afterwards
   the client `POST /free`s ComfyUI's models. **Workaround:** the Chatterbox node can fail on the second line in
   one loaded session (a CPU/GPU tensor mismatch), so run one `--keys` line per call (or rerun just the failed
   keys); each call loads the model fresh and unloads it at the end. Raw FLAC goes to
   `audio/raw/voice/<voice>/<locale>/` on the share.
5. **Process** (automatic after `run`; `process` redoes it without the GPU): trim, de-ess, -16 LUFS, Opus `.webm` +
   AAC `.m4a`, `<id>.lipsync.json` from the amplitude envelope, in `audio/voice/<voice>/<locale>/`.
6. **Review.** `final-review` writes `review/audio/voice/final/index.html` (every line with its caption). For the
   menu tour, `stage` copies the takes to `review/audio/menu-tour/<guide>/` and lists them in
   `data/audio/voice-pending.json`; `npm run art:manifest` then shows them as `in-review` while the game stays
   captions-only.
7. **Approve and import.** After Owyn approves, `import [--guide moon] [--set menu-tour] [--locale <code>]` copies
   the files to `assets/audio/voice/<locale>/<guide>/`, merges them into `data/audio/voice-lines.json` (with the
   voice, reference and licence under `guides.<guide>`) and drops them from the pending list.
8. **Manifest and checks.** `npm run art:manifest` (entries `voice-<locale>-<guide>-<key>`, with the Chatterbox and
   LibriVox licence), `node tools/check-audio.mjs` (both formats, lip sync, manifest entry, size budgets), then
   `npm test` and commit.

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

## Original decision (2026-12-02, superseded)

This was the first plan; the current route (below) replaced it and its code was removed (see the last section).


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

**Isolation (abandoned):** our own `wizwar_tts` node ran Chatterbox, Parler and Whisper as worker processes in
isolated Python 3.11 venvs, so ComfyUI's Python got nothing. It was never installed on the art PC and was removed on
2026-12-07 (last section).

## The client (`tools/voice-gen.mjs`)

It drives only the native ChatterboxTTS / ChatterboxMTLTTS nodes (see "Current route" below).

- `lines` lists the spoken lines (`tools/audio/voice-lines.mjs`): every `say` in `data/tutorial/*.json` (including
  `missed` and `fallen`), formatted with its step's params (names through `tutorial.name.<id>`, ICU plurals). Each
  is `<text key>-<first 10 hex of sha256(text)>`, so a line regenerates only when its spoken text changes.
- `design [id ...]`: every candidate in `tools/audio/voice-candidates.json` × each of its `exaggerations` reads the
  four `samples` lines, cloned from its reference clip, into `audio/raw/voice/candidates/<id>-x<exaggeration>/`;
  then processes them and writes the review page.
- `run [--voice <id>[@<exaggeration>]] [--keys ...] [--redo]`: every missing line for the chosen voice (default:
  `chosen` in the candidates file), raw FLAC in `audio/raw/voice/<id>-x<exaggeration>/en/`. One job at a time: the
  first check fails on a busy queue (unless `--force`), later jobs wait for it to empty; afterwards `POST /free`
  unloads the models.
- Post-processing (`process` redoes it without the GPU): trim silence at -45 dBFS (50 ms / 150 ms pads), 70 Hz
  high-pass, light `deesser`, short fades, two-pass `loudnorm` to -16 LUFS / -1.5 dBTP, 48 kHz mono Opus `.webm`
  (32 kbps) and AAC `.m4a` (64 kbps), and `<id>.lipsync.json` (`duration`, `source` `whisper` or `envelope`,
  `words`, `visemes: [{t, v}]` shifted by the trim) plus an `index.json`, in `audio/voice/<voice>/en/`.
- Lip sync: **the native node has no aligner, so every line uses the amplitude envelope**: RMS at
  30 fps relative to the clip's peak (> 0.55 A, > 0.3 O, > 0.1 E, else rest), 60 ms minimum hold. That opens and
  closes the mouth in time with the speech but doesn't shape real phonemes (no MBP closures). `processLine` still
  maps word timings (`<raw>.words.json`) to shapes if one is supplied, but nothing writes them now.

Bringing the chosen voice into `assets/` and playing it in the tutorial (the voice bus, captions, skip and replay)
is the next step of the bead, after Owyn picks a candidate. The art manifest (`data/art/manifest.json`) gets the
voice entries then, since it only lists files in `assets/`; each will carry the reference clip's provenance and
licence.

## Native nodes in ComfyUI Desktop's own Python (re-check, 2026-12-02)

Owyn asked whether any local voice node installs natively in Desktop 0.47 (Python 3.13.12, torch 2.12.1+cu130,
Windows, RTX 2070 8 GB). Checked without installing anything: each node's `requirements.txt`, `pyproject.toml` and
`install.py` on GitHub, and every compiled dependency's wheel list on PyPI (cp313 / abi3 / py3-none for win_amd64).
Baseline: ComfyUI v0.47.0 `requirements.txt` pins nothing that matters here (`torch`, `torchvision` unpinned,
`numpy>=1.25.0`, `transformers>=4.50.3`, `av>=17.1.0`, `comfy-aimdo==0.6.0`, `comfy-kitchen==0.2.42`); the actual
installed `transformers` and `numpy` on the art PC were then unknown (a dry-run script, since removed, checked them).
The partner (cloud) nodes built into ComfyUI (Breeze, ElevenLabs, Fish Audio, HeyGen) are the paid cloud
alternative and aren't considered.

| Node | Model(s) | Requirements (actual) | Wheels for cp313 win_amd64 | Replaces anything? | Old-wizard fit (cloning / design) | VRAM on 8 GB | Licence | Maintenance | Grade |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| [wildminder/ComfyUI-Chatterbox](https://github.com/wildminder/ComfyUI-Chatterbox) 2.0.6 | Chatterbox, Turbo (350M), Nano, Multilingual | `s3tokenizer` only (Chatterbox is vendored, so no `torch==2.6` pin); imports `soundfile` and `torchaudio` from the env | all: s3tokenizer pure, `onnx` cp312-abi3, soundfile pure | No (torch, transformers, numpy unpinned) | Same model as our pick: zero-shot cloning from an AUDIO input, `exaggeration`; Turbo adds tags like `[chuckle]`. No voice design | ~2.5–4 GB | node Apache-2.0, model MIT | 107 stars, pushed 2026-10, `requires-comfyui>=0.37` | **GREEN** (risk: `soundfile` must be present; an open 2025 issue about `aifc` on 3.13 predates the librosa-free rewrite; uses `models/tts/chatterbox`, our folder) |
| [flybirdxx/ComfyUI-Qwen-TTS](https://github.com/flybirdxx/ComfyUI-Qwen-TTS) 1.0.7 | Qwen3-TTS 0.6B / 1.7B Base, CustomVoice, **VoiceDesign** | `transformers>=4.57` (pyproject caps `<5`), `librosa`, `tiktoken`, `sentencepiece`, `sox`, `onnxruntime-openvino`, `scipy` | all present (`onnxruntime-openvino` 1.24.1 cp313; `sox` pure sdist) | `onnxruntime-openvino` shares the `onnxruntime` module with `onnxruntime(-gpu)`: installing it beside them breaks whichever loads second; librosa 1.0 needs numpy>=2.1 | Best fit on paper: describe-a-voice (VoiceDesign) **and** cloning (Base) in one family | 1.7B: ~4.5 GB fp16; the 2070 has no bf16, so fp16/fp32 (fp32 1.7B ~7 GB, tight) | Apache-2.0 | 2k stars, pushed 2026-11; open issues: transformers 5.8.1 incompatibility (#97), `pad_token_id` (#52, #112), v5 shim breaks 4.57.3 (#108) | **AMBER** (works only on some transformers versions; drop the `onnxruntime-openvino` line) |
| [Anonymzx/ComfyUI-Supertonic3TTS](https://github.com/Anonymzx/ComfyUI-Supertonic3TTS) 1.0.0 | Supertonic-3 (ONNX) | `supertonic>=1.3` (→ `onnxruntime>=1.20`), numpy, soundfile, librosa | all (onnxruntime 1.32 cp313) | Only if the env has `onnxruntime-gpu`: CPU `onnxruntime` beside it clashes | 10 preset voices, expression tags; no cloning, no design; not an old wizard | CPU / tiny | node MIT, model OpenRAIL-M | 2 stars, pushed 2026-07 | **GREEN** install, poor fit |
| kokoro-onnx 0.6.1 (in [Burgstall-labs/ComfyUI-BS_Kokoro-onnx](https://github.com/Burgstall-labs/ComfyUI-BS_Kokoro-onnx), or ours) | Kokoro-82M ONNX | `espeakng-loader`, `numpy>=2.0.2`, `onnxruntime>=1.20.1`, `phonemizer` | all (espeakng-loader py3 win_amd64) | numpy upgraded only if < 2.0.2; same onnxruntime clash | Preset voices (blendable), no cloning; the voices are narrators, none old | CPU / < 1 GB | Apache-2.0 (phonemizer GPL-3 code) | node stale (2025-01) | **GREEN** install, poor fit |
| [wildminder/ComfyUI-VibeVoice](https://github.com/wildminder/ComfyUI-VibeVoice) 2.12.3 | VibeVoice 1.5B / 7B | accelerate, torchaudio, huggingface_hub, soundfile, transformers (unbounded), diffusers, bitsandbytes | all (bitsandbytes py3 win_amd64) | None pinned; diffusers 0.43 wants huggingface-hub>=1.32 (may upgrade it) | Cloning from a clip; built for long conversations, single-line expressiveness is weaker | 1.5B ~6 GB, 7B needs 4-bit | MIT (Microsoft withdrew the official repo) | 614 stars, pushed 2026-10 | **AMBER** (huggingface-hub upgrade) |
| [Saganaki22/Zonos2_TTS-ComfyUI](https://github.com/Saganaki22/Zonos2_TTS-ComfyUI) 0.1.7 | ZONOS2 | accelerate, huggingface-hub, safetensors, tqdm; needs transformers 5.0–5.12 (never installs it) | all pure | No | Cloning, emotion | **15.5 GB BF16, 10.7 GB FP8** (its own pyproject) | node MIT | 13 stars, pushed 2026-06 | **RED** (doesn't fit 8 GB) |
| [Scenema/ComfyUI-ScenemaAudio](https://github.com/Scenema/ComfyUI-ScenemaAudio) 0.1.3 | Scenema (LTX-based), Kokoro, SeedVC | `transformers>=4.45,<5`, `kokoro>=0.9` (**requires Python <3.13**), faster-whisper, funasr, bitsandbytes, openimageio, diffusers, ... | kokoro has no 3.13 release: the resolver fails | Downgrades transformers 5.x to 4.x | Cloning and presets, claims 8 GB | 8 GB claimed | MIT | 15 stars, pushed 2026-08 | **RED** |
| [diodiogod/TTS-Audio-Suite](https://github.com/diodiogod/TTS-Audio-Suite) | ChatterBox (+ Multilingual), F5, IndexTTS 2/2.5, Higgs 2, VibeVoice, CosyVoice3, RVC, ... | ~60 packages in requirements.txt plus ~30 more from a 98 KB `install.py` (`--no-deps` for librosa, onnxruntime, gradio, opencv, descript-audio-codec, `mediapipe==1.2.0`, `numpy=={installed}`), `transformers>=5.3,<6` | `pyworld` has **no** cp313 wheel (last wheels cp38): built from source, needs MSVC; the rest present | Upgrades transformers to >= 5.3 if older; `--no-deps` installs leave unresolved deps; it moves "legacy transformers 4" engines into isolated runtimes itself | Everything: cloning, IndexTTS2 emotion vectors, F5, Chatterbox | per engine | NOASSERTION (mixed engine licences) | 1.3k stars, pushed 2026-12-01, 62 open issues | **AMBER→RED** (too much of the shared env changes; hard to roll back) |

Other 2026 nodes seen: IndexTTS2 wrappers (yolain, T8mars; bilibili non-commercial licence, ~8 GB+ with fp16 and
`ninja`/CUDA kernel builds), Fill-ChatterBox and other Qwen3-TTS forks (DarioFT, 1038lab GPL, filliptm). None
better than the two above.

### Recommendation

**wildminder/ComfyUI-Chatterbox is a green native option** and runs the same model as our isolated setup, so it can
replace the Chatterbox venv: it vendors Chatterbox and drops its `torch==2.6.0` / `transformers==5.2.0` pins, needs
only `s3tokenizer` (+ `soundfile`), takes a native AUDIO reference, and is maintained. Voice design (Parler) and
Whisper word timings still need a home: Qwen3-TTS VoiceDesign (amber, transformers-version sensitive) could replace
Parler natively once the dry run shows Desktop's transformers is in a range it supports; otherwise keep the Parler
venv for the one-off design step. Whisper timings can stay in a venv or move to the envelope fallback.

It was installed natively (via ComfyUI-Manager) after a pip dry run and a security review, and is what we use. To
reinstall: ComfyUI-Manager → Custom Nodes → ComfyUI-ChatterboxTTS 2.0.6 (or
`git clone https://github.com/wildminder/ComfyUI-Chatterbox` into `custom_nodes`), with ComfyUI closed and a
`pip freeze` snapshot taken first; afterwards check torch is unchanged and that `npm run art:check-pc` and
`node tools/voice-gen.mjs check` pass. Rollback: delete the node folder and `uv pip sync` the snapshot.

## Current route: native ChatterboxTTS + public-domain reference voices (2026-12-03)

Owyn installed wildminder ComfyUI-Chatterbox 2.0.6 natively after a security review. `/object_info` shows
ChatterboxTTS, ChatterboxMTLTTS, ChatterboxDialog, ChatterboxSRT and ChatterboxVC (category
`WMNodes/sound/tts`). There is no Parler (voice design) or Whisper (alignment).

Rules from the review, followed by `voice-gen.mjs`:

- Only **ChatterboxTTS** with `model_pack_name` **`chatterbox`** (the official `ResembleAI/chatterbox` weights). Not
  ChatterboxVC, not the pack's `register_model_path` route, not the other packs (Turbo, Nano, Flash, the
  multilingual ones).
- Reference clips live in folders we control: the share's `audio/voice-refs/` and, uploaded by the client,
  ComfyUI's `input/wizwar-voice-refs/`.

Workflow `tools/comfy/workflows/chatterbox-tts.api.json`: LoadAudio → ChatterboxTTS (`audio_prompt`) → SaveAudio.
Inputs used: `text`, `exaggeration` (0.25–2), `cfg_weight` (0.2–1, 0.4 here for slower pacing), `temperature`
0.8, `seed` (fixed and non-zero: 0 means random in this node), `dtype` fp32 (the RTX 2070 has no bf16),
`attention_mode` sdpa, `use_watermark` off, chunking on (400 characters); the Turbo/Flash-only inputs keep their
defaults and are ignored by the classic pack.

### Reference voices

With no Parler, the candidates clone public-domain LibriVox readings by older male narrators.
`tools/audio/voice-refs.json` records the provenance and `node tools/audio/voice-refs.mjs` reproduces the cuts: it
downloads the chapter MP3 from archive.org into `audio/voice-refs/src/`, finds the cleanest 8–12 s of continuous
narration in a window past the LibriVox preamble (pauses at both ends, no internal pause over 0.7 s), pins the
times, and writes `audio/voice-refs/<id>.flac` (mono, 60 Hz high-pass, -20 LUFS, 30 ms fades) and `credits.json`.

| Ref | Reader | Reading | Chapter, cut | Licence |
| --- | --- | --- | --- | --- |
| `chenevert-dolittle` | Phil Chenevert | *The Story of Doctor Dolittle* (Hugh Lofting), [storyofdrdolittle_pc_librivox](https://archive.org/details/storyofdrdolittle_pc_librivox) | 01 Puddleby, `storyofdoctordolittle_01_lofting_64kb.mp3` 266.15–275.44 s | CC0 1.0 |
| `yearsley-alchemy` | Peter Yearsley | *The Story of Alchemy and the Beginnings of Chemistry* (M. M. Pattison Muir), [storyofalchemy_0906](https://archive.org/details/storyofalchemy_0906) | 02 A sketch of alchemical theory, `storyofalchemy_02_muir_64kb.mp3` 142.73–153.50 s | Public domain |
| `hynes-wessex` | Tadhg Hynes | *Wessex Tales* (Thomas Hardy), [wessex_tales_th_librivox](https://archive.org/details/wessex_tales_th_librivox) | 02 The Three Strangers, `wessextales_02_hardy_64kb.mp3` 76.17–86.04 s | Public Domain Mark 1.0 |

The cuts were checked by pitch (median F0 about 138, 96 and 117 Hz, all adult male narration; chapter 1 of Dolittle
was used because chapter 2 has the parrot's voices), not by ear. The cloned samples keep each reference's pitch
(median 132, 100 and 113 Hz at exaggeration 0.5).

### Candidates and review

`tools/audio/voice-candidates.json`: `chenevert`, `yearsley` and `hynes`, each at exaggeration 0.5 and 0.8, seed
101, reading `tutorial.basic.welcome.say`, `tutorial.basic.counter.missed`, `tutorial.advanced.ambush.say` and
`tutorial.advanced.win.say`. `node tools/voice-gen.mjs design` made the 24 takes (about 15 s each on the 2070; the
first load took about a minute), and `review/audio/voice/index.html` on the share plays each reference with its
credit and settings beside the takes. Owyn picks with `"chosen": "<id>@<exaggeration>"`; then
`node tools/voice-gen.mjs run` voices all 26 lines.

## The voiced lines (2026-12-03)

Owyn picked **`yearsley@0.8`** (`"chosen"` in `tools/audio/voice-candidates.json`): Peter Yearsley's reference,
exaggeration 0.8, cfg_weight 0.4, temperature 0.8, seed 101. All 26 English lines (35 since the tutorial-sync lines of 2026-12-04: the new missed lines, voiced for both
guides with the same settings) are in
`assets/audio/voice/en/guide/` (Opus 32 kbps and AAC 48 kbps, mono 48 kHz, -16 LUFS, envelope lip sync; about
2.4 MB, largest file 95 KB), each with a manifest entry `voice-en-guide-<key>` (`status: in-review`, licence naming
Chatterbox and the LibriVox source) pending Owyn's approval. Spot-check page: `review/audio/voice/final/index.html`
on the share (every line, its caption and, where different, the spoken text).

### Spoken text vs captions

`spokenText()` (`tools/audio/voice-lines.mjs`) is what the narrator reads: punctuation that belongs to a card name
is dropped and hyphens become spaces ("Zot!" → "Zot", "Ka-Bong!" → "Ka Bong", "Yoink!" → "Yoink"), so the voice
doesn't exclaim mid-sentence. Only names from the card data (`data/cards/schools/*.json`, and card ids passed as
step params) are touched, so sentence punctuation ("Ouch!", "Wiz-War") stays; a name ending in `!`/`?` that also
ends the sentence keeps a full stop. Captions and the speech bubble keep the real names. The file hash is over the
spoken text, so changing what is said regenerates the line.

### Locales

Every `voice-gen.mjs` command takes `--locale <code>` (default `en`): it reads `data/locales/<code>.tutorial.json`,
writes raw and processed files under `<voice>/<code>/` on the share and `assets/audio/voice/<code>/<guide>/`, and
`import` rewrites only that locale in `data/audio/voice-lines.json`.

- **Model:** English uses ChatterboxTTS (`chatterbox-tts.api.json`). Other languages use the pack's
  **ChatterboxMTLTTS** node with the official multilingual weights (pack `chatterbox`, `t3_mtl23ls_v3` from
  `ResembleAI/chatterbox`; `chatterbox-mtl-tts.api.json`) and `language` from the locale (`chatterboxLanguage`:
  `pt-BR` → `pt`, `nb`/`nn` → `no`). Supported: ar, da, de, el, en, es, fi, fr, he, hi, it, ja, ko, ms, nl, no,
  pl, pt, ru, sv, sw, tr, zh.
- **Skips:** pseudo locales (`pseudo`, `pseudo-rtl`), locales without a tutorial file, and languages outside that
  list exit with "skipping locale <code>: <why>; the tutorial shows captions only".
- **Lookup** (`data/audio/voice-lines.json`): `lines[locale][guide][text key]` → `hash` (sha256 of the spoken text),
  `captionHash` (FNV-1a of the caption), `duration`, `files` (webm, m4a), `lipsync` (a small JSON of viseme
  keyframes). `guides.guide` records the voice, reference, settings and licence.
- **Client** (`packages/client/src/audio/voiceLines.ts`): `voiceLine(locale, key, caption, guide?)` returns the entry
  only when that locale and guide have the key **and** `captionHash(caption)` matches the caption on screen;
  otherwise null, and the UI shows captions only. It never falls back to English audio. `loadVisemes(entry)`
  fetches the keyframes, `visemeAt(keys, t)` gives the mouth shape at a time, and `speak(entry.files)` (the audio
  facade) plays the line on the voice bus (ducking music and ambience, one line at a time) and returns a handle with
  `time()` for lip sync, `stop()` for skip and `done`. Tests: `packages/client/test/voiceLines.test.ts` (lookup,
  stale caption, missing locale, no English fallback, hash parity with the generator, every current English line
  voiced) and `packages/server/test/voiceLines.test.ts` (spoken text, locale mapping, hashes).
- **Checks:** `tools/check-audio.mjs` checks every voiced line (both formats, lip-sync file, manifest entry,
  128 KB per file, counted in the 24 MB total); `npm run art:manifest` adds the entries.

### The Library's Tutorial voice section (wiz-war-nzy.11)

`/library/voice/<text key>` lists every spoken line, grouped by tutorial and lesson (heading "Basic tutorial ·
Welcome"), each with its caption and duration, or "Captions only, not voiced yet" (or "... an older caption" for a
stale recording). The nav adds two filters: **Guide** (the guides in `voice-lines.json`; a second tutor is planned,
wiz-war-3e3.4.2.9) and **Language** (the interface languages plus any voiced locale), with "n of m lines voiced".

- **Data** (`packages/client/src/voiceLibrary.ts`, pure, unit tested in `test/voiceLibrary.test.ts`):
  `spokenKeys()` walks `TUTORIALS` (each step's say, restart and missed lines, with the step's params); `captionIn`
  fills a caption as the generator does (wizard ids through `tutorial.name.<id>`, card ids by name: tested equal to
  `tutorialLines`), through `t()` for the active language; `voiceRows(locale, guide)` adds the status and entry;
  `groupRows`, `voiceGuides`, `voiceLocales`; `wordAt(caption, keys, t)` estimates the spoken word by spreading the
  caption's characters over the span from the first mouth shape to the last rest. It registers
  `en.tutorial.json` with `registerMessages` (i18n.ts), so tutorial text loads only with the Library chunk.
- **Detail** (`packages/client/src/LibraryVoice.tsx`), stacked so it fits the phone master-detail layout
  (wiz-war-830.7.5.6.6): the `GuideWizard` (lazy; the guide model loads only when a line opens) in the `talk` clip
  while playing and `idle` after, its mouth `visemeAt(keys, t)` from the line's lip-sync JSON; the caption in a
  speech bubble with the current word marked; `SoundPreview` with `voice` (waveform, playhead, spectrum, Play/Stop,
  Replay), whose `onPlayback` getter (the `speak()` handle's time) feeds the lip sync on the visualisers' one rAF loop
  (`ticker.ts`); and the credits: voice id, model, settings, and the reference clip (reader, book, chapter, excerpt,
  link, licence) from `guides.<guide>.reference`, which `voice-gen.mjs import` now writes.
- **Reduced motion:** the guide holds a still pose (`GuideWizard still`), the mouth stays at rest, and the elapsed
  time shows as text instead of a moving playhead; the word marker updates on a slow timer.
- **Tests:** the stage carries `data-viseme` and `data-talking`. Audio is muted under webdriver, so the playhead runs
  on the wall clock and `e2e/library.mjs` ('tutorial voice') checks the mouth goes through several shapes from the
  viseme data, a word is marked, both canvases draw and the guide returns to rest after Stop; the a11y journey audits
  `/library/voice/tutorial.basic.welcome.say`; the pseudo soak walks the section. Screenshots:
  `review/audio/voice/library/` on the share.

### Voicing a new language

Once `data/locales/<code>.tutorial.json` is translated:

1. `npm run art:check-pc` (the queue must be idle), then `node tools/voice-gen.mjs lines --locale <code>` to see the
   spoken lines (it says so and stops if the locale can't be voiced).
2. `node tools/voice-gen.mjs run --locale <code>`: one job at a time, the chosen voice cloned into that language by
   ChatterboxMTLTTS. A native-speaker reference clip (a public-domain or CC0 reading in `tools/audio/voice-refs.json`)
   with a candidate in `voice-candidates.json` sounds more natural than the English reference speaking the language;
   pass `--voice <id>@<exaggeration>`.
3. `node tools/voice-gen.mjs final-review --locale <code>` and listen; `--redo --keys <key>` re-takes a line.
4. `node tools/voice-gen.mjs import --locale <code>`, `npm run art:manifest`, `node tools/check-audio.mjs`, commit. The import refuses to delete files or lines of its set it does not write again (add `--allow-delete` when that is intended; [asset-pipeline.md](asset-pipeline.md#import-safety)).

A line whose translation changes later is stale (its caption hash no longer matches), so it falls silent with
captions until it is re-voiced.

## Line sets and approval (wiz-war-hmf)

`voice-gen.mjs --set menu-tour` works on the main menu tour's lines (`data/tutorial/menu-tour.json`) instead of the
tutorials'. New lines are not imported straight away: `stage` copies them to `review/audio/menu-tour/<guide>/` on the
share (with an index page) and lists them in `data/audio/voice-pending.json`, which `npm run art:manifest` turns into
in-review manifest entries. The game shows captions only until they are approved and `import --set menu-tour [--guide
moon]` merges them into `voice-lines.json` (each set's import keeps the other set's lines and files) and drops them from
the pending list. The menu tour's 20 lines (both tutors) were approved on 2026-12-06.

A **fix set** names a few tutorial lines (`SETS` in `voice-gen.mjs`, e.g. `--set tutorial-fix`: the basic tutorial's
`endTurn` line, wiz-war-n8h). Its lines leave the `tutorial` set, are staged in `review/audio/<set>/<guide>/`, and its
`import` replaces only its own lines and files (each key belongs to exactly one set), so approving a fix never re-imports
or drops the other tutorial lines. The ComfyUI Chatterbox node can fail on a second line in one loaded session (a CPU/GPU tensor mismatch);
running one `--keys` line per call avoids it.

`--set tutorial-expansions` voices the expansion lessons (`data/tutorial/malefic-curses.json`, keys `tutorial.mc.*`,
wiz-war-pjh.3). It works like the menu tour: `run` one key per call for each guide, `stage` into
`review/audio/tutorial-expansions/<guide>/` and `data/audio/voice-pending.json`, and `import --set
tutorial-expansions` only after Owyn approves. Card names come from `data/cards/schools` and `data/cards/expansions`.
`--set tutorial-bestial` voices the Bestial Forces lesson (`data/tutorial/bestial-forces.json`, keys `tutorial.bf.*`,
wiz-war-pjh.1.12) the same way, staged in `review/audio/tutorial-bestial/<guide>/`. Owyn approved its 16 lines for both tutors on
2026-12-12 and they are imported.
The art PC's share drive may be disconnected: the reference clips go through ComfyUI's input folder
(`/upload/image`) and the takes come back over its API, so the PC never needs the share.

## Removed: the custom `wizwar_tts` node (2026-12-07)

Bead wiz-war-q51. Before the native node was an option we wrote our own ComfyUI node, `wizwar_tts`: Chatterbox,
Parler-TTS (voice design) and Whisper (word timings) as worker processes in isolated Python 3.11 / torch 2.6 venvs,
so ComfyUI's Python was never touched. Once wildminder's ComfyUI-Chatterbox proved to install cleanly in Desktop's
own Python, we switched to it and the custom node was never installed on the art PC.

**Why Chatterbox through the supported node:** it is maintained upstream (registry releases, fixes we don't carry),
it runs the official ResembleAI weights we had already chosen for quality and expressiveness (`exaggeration`,
`cfg_weight`), it clones a voice from one short public-domain clip, its ChatterboxMTLTTS node covers 23 languages
for localized tutorials, and it runs inside ComfyUI's queue with no extra venvs, worker processes or install
scripts of ours to keep working. What we gave up: Parler voice design (public-domain reference readings replace it)
and Whisper word timings (the amplitude-envelope lip sync replaces them).

**Removed** in commit `ce736bd` ("Remove the unused wizwar_tts ComfyUI node ...", wiz-war-q51; if history was
rewritten, find it with git log --all -- tools/comfyui/wizwar_tts), all under tools/:

- comfyui/wizwar_tts/ (the node, `worker.py` and its unit tests),
- comfyui/workflows/tts.json and tts-design.json,
- install-tts.ps1, install-tts-node.ps1 and install-native-tts-check.ps1,
- `voice-gen.mjs --engine wizwar` (the client now only drives ChatterboxTTS / ChatterboxMTLTTS).

`tools/comfyui/` now holds only the MusicGen node (`wizwar_musicgen/`, `workflows/musicgen.json`; see
[audio.md](audio.md)); our API-format workflows for core and third-party nodes, Chatterbox included, are in
`tools/comfy/workflows/`.

**Art PC state (checked 2026-12-07, read-only):** `wizwar_tts` is not in ComfyUI's `custom_nodes` (which holds
only `ComfyUI-ChatterboxTTS` and `wizwar_musicgen`), no `WizWarTTS*` class is on `/object_info`, and Manager doesn't
list it. The empty `D:\comfyui-models\tts\` folder it would have used, and a stray copy of
`install-native-tts-check.ps1` in `D:\comfyui-models\`, are left for Owyn to delete.
