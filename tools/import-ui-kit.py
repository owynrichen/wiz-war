"""Import the painted UI kit (specs/007-ui-redesign/painted-3/KIT.md) into assets/ui/ as 1x and 2x WebP.

Pieces with a full-size cut-out on the share are resized from it (trimmed the same way as painted-3/cut.py, so the
KIT.md slice insets hold); the rest come from the repo's 2x kit. Every cut-out is defringed: a hard alpha edge with
the rim's own colour bled into it, so no light matte shows over dark boards.

Derived pieces (wiz-war-830.7.5.3 review):
- btn: the ONE button base (from btn-normal). Hover, pressed, disabled and focus are CSS filters on it.
- frame-top: the top half of the frame (rim on three sides, open at the bottom) for a selected tab joined to its
  panel; slice it like the frame with a 0 bottom inset.
- tab-glass: the edge tab with the same translucent parchment, for an open tab joined to a glass panel.
- frame-glass: the frame with true alpha outside the gold rim and a translucent painted parchment inside
  (GLASS_ALPHA), feathered from the rim, for panels that float over the board.

uv run -p 3.12 --with pillow --with numpy --with scipy python tools/import-ui-kit.py [shareDir]
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).parents[1]
SHARE = Path(sys.argv[1] if len(sys.argv) > 1 else "/Volumes/Shared_Drive/wiz-war-art/review/ui/painted-3")
KIT = ROOT / "specs/007-ui-redesign/painted-3/kit"
OUT = ROOT / "assets/ui"
OUT.mkdir(parents=True, exist_ok=True)
# output name: (source piece, 2x width in image px; the CSS uses half of this)
PIECES = {"frame": ("frame", 512), "frame-glass": ("frame", 512), "frame-top": ("frame", 512), "tab-glass": ("tab", 160), "tab": ("tab", 160), "gem-pull": ("gem-pull", 160),
          "portrait-ring": ("portrait-ring", 256), "btn-cap": ("btn-cap", 160), "btn": ("btn-normal", 640),
          "corner": ("corner", 320), "clasp": ("clasp", 480), "bg-menu": ("bg-menu", 1920), "bg-game": ("bg-game", 1920),
          "scene": ("scene", 1280)}
# WebP quality per piece (wiz-war-830.7.5.10, FR-003's 400 KB for the 2x kit): the sliced frames and ornaments keep
# crisp rims; the soft painted backgrounds and the scene hold up at a lower quality.
QUALITY = {"*": 84, "bg-menu": 70, "bg-game": 70, "scene": 72}
# full-viewport backgrounds that also get a portrait crop for phones (name-portrait.webp, served by tokens.css)
PORTRAIT = {"bg-menu", "bg-game"}
# glass panels: parchment opacity inside the rim, and the rim / feather widths in 2x px
GLASS_ALPHA = 0.8
RIM, FEATHER = 11, 9


def trim(im):
    return im.crop(im.getchannel("A").point(lambda a: 255 if a > 24 else 0).getbbox())


def defringe(im):
    """Hard alpha edge (one antialiasing ramp) with the opaque colour bled outward, so edges carry no matte."""
    a = np.asarray(im, dtype=np.float32)
    alpha = np.clip((a[..., 3] - 64) / 160, 0, 1)
    solid = (a[..., 3] >= 240).astype(np.float32)
    rgb = a[..., :3]
    blur = lambda x: ndimage.uniform_filter(x, size=9)
    w = blur(solid)
    bled = np.stack([blur(rgb[..., c] * solid) for c in range(3)], -1) / np.maximum(w, 1e-4)[..., None]
    rgb = np.where((solid > 0)[..., None], rgb, np.where((w > 0)[..., None], bled, rgb))
    return Image.fromarray(np.dstack([rgb, alpha * 255]).clip(0, 255).astype(np.uint8), "RGBA")


def glass(im, width2x):
    """Inside the rim the parchment fades to GLASS_ALPHA; the rim and everything outside it keep their alpha."""
    a = np.asarray(im, dtype=np.float32).copy()
    k = im.width / width2x
    inside = ndimage.distance_transform_edt(a[..., 3] > 127) / k
    fade = np.clip((inside - RIM) / FEATHER, 0, 1)
    a[..., 3] *= 1 - fade * (1 - GLASS_ALPHA)
    return Image.fromarray(a.clip(0, 255).astype(np.uint8), "RGBA")


def glass_inset(im, width2x, block, inline):
    """Glass for sliced pieces with wide painted rims (the edge tab's vines): fade inside the slice insets."""
    a = np.asarray(im, dtype=np.float32).copy()
    k = im.width / width2x
    h, w = a.shape[:2]
    y = np.arange(h)[:, None] / k
    x = np.arange(w)[None, :] / k
    d = np.minimum(np.minimum(y - block, h / k - 1 - y - block), np.minimum(x - inline, w / k - 1 - x - inline))
    fade = np.clip(d / FEATHER, 0, 1)
    a[..., 3] *= 1 - fade * (1 - GLASS_ALPHA)
    return Image.fromarray(a.clip(0, 255).astype(np.uint8), "RGBA")


def resize(im, w):
    h = round(im.height * w / im.width)
    if im.mode != "RGBA":
        return im.resize((w, h), Image.LANCZOS)
    return im.convert("RGBa").resize((w, h), Image.LANCZOS).convert("RGBA")


for name, (src, w) in PIECES.items():
    cut = SHARE / "cut" / f"{src}.png"
    im = defringe(trim(Image.open(cut).convert("RGBA"))) if cut.exists() else Image.open(KIT / f"{src}.webp")
    if name == "frame-glass":
        im = glass(im, w)
    if name == "tab-glass":
        im = glass_inset(im, w, 48, 32)
    if name == "frame-top":
        im = im.crop((0, 0, im.width, im.height // 2))
    q = QUALITY.get(name, QUALITY["*"])
    for scale, out in ((1, f"{name}@2x.webp"), (2, f"{name}.webp")):
        resize(im, w // scale).save(OUT / out, quality=q, method=6, exact=True)
    if name in PORTRAIT:
        # the centre 3:4 of the 2x piece: what `cover` shows on a portrait screen, so it looks the same there
        big = resize(im, w)
        cw = round(big.height * 3 / 4)
        x = (big.width - cw) // 2
        big.crop((x, 0, x + cw, big.height)).save(OUT / f"{name}-portrait.webp", quality=q, method=6, exact=True)
    print(name, "share" if cut.exists() else "kit", im.size)
