# Shared stone/wood trim sheet for walls, columns and doors (docs/3d-style-guide.md, wizwar-texture skill).
# Run inside Blender (via blendermcp execute_blender_code, or the Text editor). Deterministic: the same seed
# always paints the same sheet. Writes an image datablock named "trim-stone-wood" and saves it to OUT.
#
# Layout (UV v from the bottom, 1024 px):
#   0-511     stone block faces: 4 x 4 tiles of 256 x 128 px (TILE_COLS x TILE_ROWS)
#   512-639   stone edge strip (block tops, bevels, ends)
#   640-703   mortar
#   704-959   wood planks (vertical grain along u)
#   960-1023  iron band
import numpy as np
import bpy

SIZE = 1024
TILE_COLS, TILE_ROWS, TILE_W, TILE_H = 4, 4, 256, 128
BANDS = {"stone": (0, 512), "edge": (512, 640), "mortar": (640, 704), "wood": (704, 960), "iron": (960, 1024)}
OUT = globals().get("OUT", "//trim-stone-wood.png")

rng = np.random.default_rng(3)


def noise(h, w, cells, octaves=3):
    """Smooth value noise in 0..1: random grids upsampled bilinearly, summed over octaves."""
    out = np.zeros((h, w))
    amp, total = 1.0, 0.0
    for o in range(octaves):
        cy, cx = max(2, cells[0] * 2**o), max(2, cells[1] * 2**o)
        g = rng.random((cy + 1, cx + 1))
        ys, xs = np.linspace(0, cy, h, endpoint=False), np.linspace(0, cx, w, endpoint=False)
        y0, x0 = ys.astype(int), xs.astype(int)
        fy, fx = (ys - y0)[:, None], (xs - x0)[None, :]
        fy, fx = fy * fy * (3 - 2 * fy), fx * fx * (3 - 2 * fx)
        a, b = g[y0][:, x0], g[y0][:, x0 + 1]
        c, d = g[y0 + 1][:, x0], g[y0 + 1][:, x0 + 1]
        out += amp * ((a * (1 - fx) + b * fx) * (1 - fy) + (c * (1 - fx) + d * fx) * fy)
        total += amp
        amp *= 0.5
    return out / total


def posterize(v, steps):
    """Painted look: band smooth values into a few flat tones."""
    return np.round(v * steps) / steps


img = np.zeros((SIZE, SIZE, 3))

# --- stone block tiles: cool grey, lit from the top, darker toward the base, painted blotches and chips
y0, y1 = BANDS["stone"]
for r in range(TILE_ROWS):
    for c in range(TILE_COLS):
        h, w = TILE_H, TILE_W
        base = np.array([0.30, 0.31, 0.35]) * rng.uniform(0.85, 1.15)
        blot = posterize(noise(h, w, (2, 4)), 5) - 0.5
        v = np.linspace(0, 1, h)[:, None]  # 0 at the bottom of the tile, 1 at the top
        light = 0.82 + 0.3 * v**2
        edge = np.minimum.reduce([np.linspace(0, 1, w)[None, :].repeat(h, 0), np.linspace(1, 0, w)[None, :].repeat(h, 0), v.repeat(w, 1), (1 - v).repeat(w, 1)])
        rim = np.clip(1 - edge / 0.06, 0, 1)  # a soft painted highlight round the rim
        tone = light + 0.18 * blot + 0.12 * rim * v
        tile = base[None, None, :] * tone[:, :, None]
        # chips: a few dark notches near the edges
        for _ in range(rng.integers(2, 5)):
            cy, cx = (rng.choice([rng.integers(4, 14), rng.integers(h - 14, h - 4)]), rng.integers(8, w - 8)) if rng.random() < 0.5 else (rng.integers(8, h - 8), rng.choice([rng.integers(4, 14), rng.integers(w - 14, w - 4)]))
            yy, xx = np.ogrid[:h, :w]
            m = ((yy - cy) / rng.uniform(3, 7)) ** 2 + ((xx - cx) / rng.uniform(5, 12)) ** 2 < 1
            tile[m] *= 0.55
        # a hairline crack on some blocks
        if rng.random() < 0.4:
            x = rng.integers(w // 4, 3 * w // 4)
            for yy in range(h // 5, h - h // 6):
                x = int(np.clip(x + rng.integers(-1, 2), 2, w - 3))
                tile[yy, x - 1 : x + 1] *= 0.45
        img[y0 + r * h : y0 + (r + 1) * h, c * w : (c + 1) * w] = tile

# --- edge strip: lighter, worn stone for block tops and bevels
y0, y1 = BANDS["edge"]
n = posterize(noise(y1 - y0, SIZE, (2, 16)), 6)
img[y0:y1] = np.array([0.40, 0.41, 0.46])[None, None, :] * (0.85 + 0.3 * n)[:, :, None]

# --- mortar: dark, slightly grainy
y0, y1 = BANDS["mortar"]
n = noise(y1 - y0, SIZE, (2, 32), 2)
img[y0:y1] = np.array([0.07, 0.07, 0.08])[None, None, :] * (0.8 + 0.4 * n)[:, :, None]

# --- wood planks: warm brown, grain along u, dark seams between planks
y0, y1 = BANDS["wood"]
h = y1 - y0
grain = posterize(noise(h, SIZE, (16, 3), 4), 6)
wood = np.array([0.36, 0.22, 0.12])[None, None, :] * (0.75 + 0.45 * grain)[:, :, None]
for s in range(0, h, h // 4):
    wood[s : s + 3] *= 0.35
img[y0:y1] = wood

# --- iron band: dark metal with painted highlight along the top and rivets
y0, y1 = BANDS["iron"]
h = y1 - y0
v = np.linspace(0, 1, h)[:, None]
iron = np.array([0.16, 0.16, 0.18])[None, None, :] * (0.8 + 0.5 * v**3 + 0.15 * noise(h, SIZE, (2, 16), 2))[:, :, None]
yy, xx = np.ogrid[:h, :SIZE]
for cx in range(32, SIZE, 64):
    iron[((yy - h // 2) ** 2 + (xx - cx) ** 2) < 49] = (0.42, 0.42, 0.45)
img[y0:y1] = iron

rgba = np.concatenate([np.clip(img, 0, 1), np.ones((SIZE, SIZE, 1))], axis=2).astype(np.float32)
im = bpy.data.images.get("trim-stone-wood") or bpy.data.images.new("trim-stone-wood", SIZE, SIZE, alpha=False)
im.scale(SIZE, SIZE)
im.pixels.foreach_set(rgba.ravel())
im.filepath_raw = OUT
im.file_format = "PNG"
im.save()
result = {"image": im.name, "path": bpy.path.abspath(im.filepath_raw)}
