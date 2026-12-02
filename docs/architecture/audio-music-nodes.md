# ComfyUI MusicGen nodes: survey and decision

Last reviewed: 2026-12-02

Bead wiz-war-nzy.3.1. Surveyed 2026-12-01 (GitHub search + repo contents). Goal: music generation as ComfyUI API jobs
on the art PC (RTX 2070, 8 GB), through ComfyUI's single queue, using the MusicGen folders that
`tools/install-musicgen.ps1` downloads (transformers format, default `musicgen-stereo-medium`).

| Node | Maintenance | Dependencies | Native AUDIO | Local model folders | VRAM | Licence |
| --- | --- | --- | --- | --- | --- | --- |
| [ebrinz/ComfyUI-MusicGen-HF](https://github.com/ebrinz/ComfyUI-MusicGen-HF) | 11 stars, 2 open issues, last push 2025-11 | transformers, accelerate, scipy, torchaudio, av (light) | Yes (`AUDIO`, `STRING`) | No: `model_size` dropdown small/medium/large mapped to `facebook/musicgen-*` hub ids with a HF cache dir; no stereo or melody variants | fp16 on CUDA, `empty_cache` before large loads; no unload option | None stated (all rights reserved) |
| [MixLabPro/comfyui-sound-lab](https://github.com/MixLabPro/comfyui-sound-lab) | 145 stars, 14 open issues, last push 2024-07 (stale) | heavy: stable-audio stack, k-diffusion, x-transformers pin, descript-audio-codec, encodec | Its own audio type in the 2024 code, predates core AUDIO | Fixed folder names under models/musicgen | No explicit handling | None stated |
| [eigenpunk/ComfyUI-audio](https://github.com/eigenpunk/ComfyUI-audio) | 106 stars, 4 open issues, last push 2025-08 | audiocraft from git (pins torch/xformers), VALL-E-X, tortoise-tts, deepspeed | Own types (pre-core AUDIO) | audiocraft checkpoints, not transformers folders | Has unload; audiocraft needs much more VRAM headroom | GPL-3.0 |
| badgids/ComfyUI-MusicGen | 0 stars, last push 2024-05 | audiocraft | No | No | No | None |
| UnlimitedEditing/ComfyUI-MusicGenMelody | 0 stars, new single-author repo | unknown, unreviewed | - | - | - | None |

Other audio packs found (Stable Audio, ACE-Step, VibeVoice, audio separation, AudioTools) don't do MusicGen.

## Decision: write our own

No candidate passes all five tests. The closest, ebrinz/ComfyUI-MusicGen-HF, is light and native-AUDIO but has no
licence, little use, and loads only hub ids (no `musicgen-stereo-medium`, no offline local folders). The others
are stale, pull in audiocraft (which pins torch and xformers and would risk ComfyUI's own torch), or are GPL.

Our node is `tools/comfyui/wizwar_musicgen` (about 300 lines, transformers only, which install-musicgen.ps1 already
installs): local-folder dropdown via `folder_paths` (`musicgen`), fp16 on CUDA, cached, unloads ComfyUI's models
before loading and frees CUDA memory after each run unless `keep_loaded`, 30 s windows with 10 s overlap for longer
pieces, optional melody input, native AUDIO out. Client: `tools/music-gen.mjs` (checks `/queue` is idle, queues
`tools/comfyui/workflows/musicgen.json`, saves to the share's `audio/raw/music`).

VRAM: musicgen-stereo-medium (1.5 B params) is about 3 GB of weights in fp16, plus the KV cache and EnCodec decode for
a 30 s window, which fits 8 GB. musicgen-large (3.3 B) would be tight and isn't installed.

Model licence: MusicGen weights are CC-BY-NC 4.0. Fine, because the game won't be monetised.
