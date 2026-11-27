"""Cut painted icons out of their parchment background.

Keeps what a background-removal model (BiRefNet via rembg) finds, plus any part of the icon's base shape (its mask,
from tools/icon-bases.mjs --masks) that isn't parchment-coloured: the model sometimes drops a medallion's rim, and
a painting that came out smaller than its base must not keep a parchment ring (light, dull pixels).

Usage (tools/import-icons.mjs runs it):
  uv run -p 3.12 --no-build --with "rembg[cpu]" --with pillow --with numpy python tools/cutout.py \
    <in.png> <mask.png> <out.png> [...]
"""
import sys

import numpy as np
from PIL import Image, ImageFilter
from rembg import new_session, remove

session = new_session("birefnet-general")
args = sys.argv[1:]
for src, mask_path, dst in zip(args[0::3], args[1::3], args[2::3]):
    im = Image.open(src).convert("RGB")
    model = np.asarray(remove(im, session=session).getchannel("A"), dtype=np.float32) / 255
    mask = Image.open(mask_path).getchannel("A").resize(im.size).filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(2))
    shape = np.asarray(mask, dtype=np.float32) / 255
    rgb = np.asarray(im, dtype=np.float32)
    # painted, not parchment: parchment is light and dull; rims and motifs are darker or more saturated
    lum = (0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]) / 255
    sat = (rgb.max(axis=2) - rgb.min(axis=2)) / np.maximum(rgb.max(axis=2), 1)
    painted = np.maximum(np.clip((0.72 - lum) / 0.10, 0, 1), np.clip((sat - 0.45) / 0.12, 0, 1))
    alpha = np.maximum(model, shape * painted)
    out = np.dstack([rgb, alpha * 255]).astype(np.uint8)
    Image.fromarray(out, "RGBA").save(dst)
    print(f"cut {dst}")
