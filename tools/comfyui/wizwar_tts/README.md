# wizwar_tts (ComfyUI custom node)

Text to speech for the tutorial guide (wiz-war-nzy.4): Chatterbox speaks, Parler-TTS designs voices, Whisper gives
word timings for lip sync. The models run in isolated Python 3.11 venvs (`worker.py` as a subprocess), never in
ComfyUI's Python. Why and how: `docs/architecture/audio-voice.md`.

## Nodes (category `audio/tts`)

- **TTS Voice (Wiz-War)**: a clip from `<tts>/voices`, an `audio` input, or the default voice.
- **TTS Speak, Chatterbox (Wiz-War)**: text, exaggeration, cfg_weight, temperature, speed, seed, keep_loaded → AUDIO.
- **TTS Voice Design, Parler (Wiz-War)**: description + text → AUDIO (use it as a reference clip).
- **TTS Word Timings, Whisper (Wiz-War)**: AUDIO + text → words JSON (STRING).
- **Text Output (Wiz-War)**: shows a STRING and puts it in the job history for API clients.
- **TTS Unload (Wiz-War)**: stops the worker (frees its VRAM).

Unless `keep_loaded` is on, the worker exits after each node, so ComfyUI's queue keeps the GPU to itself.

## Install

1. `tools/install-tts.ps1` (venvs with uv, models into `D:\comfyui-models\tts`, a GPU smoke test).
2. `tools/install-tts-node.ps1 -ComfyUI <ComfyUI base folder>`, then restart ComfyUI.

## Tests (no GPU)

`python -m unittest discover -s tools/comfyui/wizwar_tts/tests` (numpy; torch optional).
