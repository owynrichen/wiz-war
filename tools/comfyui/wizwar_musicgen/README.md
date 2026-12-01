# wizwar_musicgen (ComfyUI custom node)

MusicGen for ComfyUI with Hugging Face `transformers` (no audiocraft, xformers or pinned torch). Written for the art
PC's 8 GB RTX 2070 (wiz-war-nzy.3). See `docs/architecture/audio-music-nodes.md` for why this exists.

## Nodes (category `audio/musicgen`)

- **MusicGen Loader (Wiz-War)**: `model_name` lists the subfolders of `<models>/musicgen` that hold a
  `config.json`. Loads fp16 on CUDA (fp32 on CPU), offline (`local_files_only`), cached between runs, and asks ComfyUI
  to unload its image models first. `force_reload` drops the cache.
- **MusicGen Generate (Wiz-War)**: prompt, duration (s), seed, guidance scale, temperature, top_k, `keep_loaded`,
  optional `melody` AUDIO (melody models only). Up to 30 s in one pass; longer runs continue in 30 s windows with a
  10 s overlap (the last 10 s is the audio prompt for the next window; melody models crossfade instead). Returns
  native AUDIO, so stock **SaveAudio** / **PreviewAudio** work. Unless `keep_loaded` is on, the model is unloaded and
  CUDA memory freed after each run.
- **MusicGen Unload (Wiz-War)**: frees the model on demand.

## Install

1. `tools/install-musicgen.ps1 -Python <ComfyUI python.exe>` (models + transformers, accelerate, scipy).
2. `tools/install-musicgen-node.ps1 -ComfyUI <ComfyUI folder>`, then restart ComfyUI.
3. If models aren't in `<ComfyUI>/models/musicgen`, add `musicgen: musicgen/` under the right base in
   `extra_model_paths.yaml` (or set `WIZWAR_MUSICGEN_DIR`).

## Tests (no GPU, transformers mocked)

    python -m unittest discover -s tools/comfyui/wizwar_musicgen/tests

Needs `torch` and `numpy<2` with torch 2.2 (any CPU build).

MusicGen weights are CC-BY-NC 4.0 (fine: the game isn't monetised).

Note: ComfyUI caches the loader's output, so after a job unloads the model (`keep_loaded` off) the next job receives
the same, now empty, handle; Generate reloads it in that case (fixed in wiz-war-nzy.3).
