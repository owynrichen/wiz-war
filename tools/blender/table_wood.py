# The table (wiz-war-8ew.46, replacing the carved oak of wiz-war-8ew.33). Run inside Blender with TABLE_STYLE set
# to "oak", "walnut" or "inlay" (default "oak"). Deterministic. Builds collection "table":
#   "table-top"   planks, TABLE units square (1 unit = 1 board square, ~2 in), top surface at z = 0, centred on the
#                 origin; "inlay" adds a dark moulded border with a gold inlay line and corner rosettes.
#   "stain-ring", "stain-wax"  small decals (a cup ring, candle wax) centred on the origin; the client moves them
#                 next to the teacup and the candle (Tabletop3D.tsx), so they are hidden unless asked for.
# The wood is one painted 2048 atlas (<prefix>-wood, plus <prefix>-wood-normal), made here with numpy rather than
# baked: the top 3/4 is a seamless patch of planking WOOD_SPAN x 12 squares at 128 px a square (real scale: grain
# lines ~0.4 in apart, planks ~7 in wide); every plank samples its own spot of it, some turned end for end, so no
# repeat shows across the table. The bottom 1/4 holds the decals (with alpha). Worn edges and each plank's tone
# are vertex colours (COLOR_0), multiplied over the wood.
import math
import random

import bmesh
import bpy
import numpy as np

g = globals()
SHARE = g.get("SHARE", "Y:/wiz-war-art")
STYLE = g.get("TABLE_STYLE", "oak")
TABLE = 36.0
PX = 128  # atlas pixels per square
SIZE = 2048
WOOD_H = 1536  # rows of planking (V 0.25..1); 512 rows of decals below
WOOD_SPAN = SIZE / PX  # 16 squares along the grain
WOOD_ACROSS = WOOD_H / PX  # 12 squares across it

STYLES = {
    # palette dark -> light (sRGB), grain contrast, ray flecks, roughness, plank tone spread
    "oak": dict(ramp=("#74502f", "#8f6844", "#a57d57", "#b8936b"), grain=0.45, flecks=0.5, rough=0.72, spread=0.06, seed=11),
    "walnut": dict(ramp=("#3a2618", "#553a2a", "#6c4e39", "#83654c"), grain=0.5, flecks=0.0, rough=0.62, spread=0.07, seed=23),
    "inlay": dict(ramp=("#5e4a36", "#7a644c", "#917b61", "#a69276"), grain=0.42, flecks=0.35, rough=0.76, spread=0.08, seed=37),
}
S = STYLES[STYLE]


def srgb_rgb(h):
    return np.array([int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)])


def lin(h):
    return tuple(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in srgb_rgb(h))


# ---------------------------------------------------------------------------------------------- the atlas


def pnoise(h, w, sy, sx, seed):
    """Seamless (periodic) smooth noise, unit variance; sy, sx: feature size in px across rows and columns."""
    r = np.random.default_rng(seed).standard_normal((h, w))
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.fftfreq(w)[None, :]
    n = np.real(np.fft.ifft2(np.fft.fft2(r) * np.exp(-2 * math.pi**2 * ((fy * sy) ** 2 + (fx * sx) ** 2))))
    return (n - n.mean()) / (n.std() + 1e-9)


def blur(a, s):
    fy = np.fft.fftfreq(a.shape[0])[:, None]
    fx = np.fft.fftfreq(a.shape[1])[None, :]
    return np.real(np.fft.ifft2(np.fft.fft2(a) * np.exp(-2 * math.pi**2 * s * s * (fy**2 + fx**2))))


def ramp(t, cols):
    t = np.clip(t, 0, 1) * (len(cols) - 1)
    i = np.minimum(t.astype(int), len(cols) - 2)
    f = (t - i)[..., None]
    c = np.stack([srgb_rgb(h) for h in cols])
    return c[i] * (1 - f) + c[i + 1] * f


def wood(seed):
    """Painted planking, rows across the grain, columns along it: returns sRGB colour and height."""
    h, w = WOOD_H, SIZE
    # grain lines ~26 px (0.4 in) apart, wandering along the board, crowding and spreading
    warp = 55 * pnoise(h, w, 90, 520, seed) + 14 * pnoise(h, w, 24, 160, seed + 1)
    rows = np.arange(h)[:, None] + warp
    spacing = 26 * (1 + 0.25 * pnoise(h, w, 200, 900, seed + 2))
    ring = (rows / spacing) % 1.0
    # latewood: a soft dark band at the end of each ring, broken up so lines fade in and out like brushwork
    late = np.clip((ring - 0.62) / 0.22, 0, 1) * np.clip((1.0 - ring) / 0.12, 0, 1)
    late *= np.clip(0.75 + 0.5 * pnoise(h, w, 30, 220, seed + 3), 0, 1)
    tone = 0.62 - S["grain"] * 0.55 * late
    tone += 0.10 * pnoise(h, w, 260, 900, seed + 4)  # broad light and dark
    tone += 0.05 * pnoise(h, w, 2.0, 70, seed + 5)  # long brush strokes along the grain
    tone += 0.05 * pnoise(h, w, 7, 45, seed + 9)  # dabs of a broader brush
    tone += 0.03 * pnoise(h, w, 0.8, 9, seed + 6)  # pores
    if S["flecks"]:
        fl = pnoise(h, w, 3, 14, seed + 7)
        tone += S["flecks"] * 0.12 * np.clip(fl - 2.3, 0, 1)
    # painted: pulled toward a few flat tones, then softened so the steps read as brush edges, not banding
    q = np.round(tone * 6) / 6
    tone = blur(0.7 * q + 0.3 * tone, 1.6)
    colour = ramp(tone, S["ramp"])
    # a faint warm/cool drift across the patch, as a painter mixes each stroke a little differently
    colour *= 1 + 0.025 * np.stack([pnoise(h, w, 120, 400, seed + 8 + k) for k in range(3)], -1)
    height = blur(-late, 1.5) + 0.15 * pnoise(h, w, 1.5, 50, seed + 5)
    return np.clip(colour, 0, 1), height


def decals(seed):
    """512 rows of decals: a cup ring (cols 0-511) and candle wax (cols 512-1023); colour + alpha."""
    h, w = 512, SIZE
    rgba = np.zeros((h, w, 4))
    rnd = np.random.default_rng(seed)
    yy, xx = np.mgrid[0:h, 0:512].astype(float)
    # cup ring: a tea-coloured ring with the dark rim of a dried drip, and a fainter second ring offset by a nudge
    alpha = np.zeros((h, 512))
    for cx, cy, r, a, arc in ((256, 256, 112, 0.42, None), (290, 226, 108, 0.2, (0.3, 3.6))):
        d = np.hypot(xx - cx, yy - cy)
        ang = np.arctan2(yy - cy, xx - cx)
        rr = r * (1 + 0.025 * pnoise(h, 512, 20, 20, int(rnd.integers(1e6))))
        band = np.exp(-(((d - rr) / 5.5) ** 2)) + 0.35 * np.exp(-(((d - rr + 9) / 9) ** 2))
        fill = 0.12 * np.clip((rr - d) / 30, 0, 1)
        m = a * (band + fill) * np.clip(0.7 + 0.4 * pnoise(h, 512, 25, 25, int(rnd.integers(1e6))), 0, 1)
        if arc:
            t = (ang - arc[0]) % (2 * math.pi)
            m *= np.clip((arc[1] - t) / 0.6, 0, 1) * np.clip(t / 0.6, 0, 1)
        alpha = np.maximum(alpha, m)
    rgba[:, :512, :3] = srgb_rgb("#3a2212")
    rgba[:, :512, 3] = np.clip(alpha, 0, 0.5)
    # wax: pale drips and splashes, thicker in the middle of each, with a faint greasy halo round the cluster
    wax = np.zeros((h, 512))
    for _ in range(9):
        cx, cy = 256 + rnd.normal(0, 70), 256 + rnd.normal(0, 70)
        r = rnd.uniform(10, 34)
        d = np.hypot(xx - cx, yy - cy) / r + 0.18 * pnoise(h, 512, 8, 8, int(rnd.integers(1e6)))
        wax = np.maximum(wax, np.clip((1 - d) * 3, 0, 1))
    for _ in range(26):
        cx, cy = 256 + rnd.normal(0, 110), 256 + rnd.normal(0, 110)
        d = np.hypot(xx - cx, yy - cy) / rnd.uniform(3, 8)
        wax = np.maximum(wax, np.clip((1 - d) * 3, 0, 1) * 0.9)
    halo = 0.12 * np.exp(-((np.hypot(xx - 256, yy - 256) / 150) ** 2))
    col = np.where(wax[..., None] > 0.02, srgb_rgb("#eadcb8") * (0.92 + 0.08 * wax[..., None]), srgb_rgb("#2a1a10"))
    rgba[:, 512:1024, :3] = col
    rgba[:, 512:1024, 3] = np.maximum(wax * 0.92, halo)
    # keep the edges of each decal fully clear
    edge = np.clip(np.minimum.reduce([xx, yy, 511 - xx, 511 - yy]) / 12, 0, 1)
    rgba[:, :512, 3] *= edge
    rgba[:, 512:1024, 3] *= edge
    rgba[:, 1024:, :3] = srgb_rgb("#3a2212")
    return rgba


def image(name, px, colour=True):
    img = bpy.data.images.get(name)
    if img:
        bpy.data.images.remove(img)
    img = bpy.data.images.new(name, SIZE, SIZE, alpha=True)
    img.colorspace_settings.name = "sRGB" if colour else "Non-Color"
    img.pixels.foreach_set(px.astype(np.float32).ravel())
    img.filepath_raw = f"{SHARE}/source/{name}.png"
    img.file_format = "PNG"
    img.save()
    img.pack()
    return img


def atlas():
    colour, height = wood(S["seed"])
    rgba = np.ones((SIZE, SIZE, 4))
    rgba[512:, :, :3] = colour
    rgba[:512] = decals(S["seed"] + 100)
    # tangent-space normals from the grain height (wood only; the decals lie flat)
    gy, gx = np.gradient(height)
    k = 1.2
    n = np.dstack([-gx * k, -gy * k, np.ones_like(gx)])
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    nrm = np.ones((SIZE, SIZE, 4))
    nrm[:, :, :3] = (0.5, 0.5, 1.0)
    nrm[512:, :, :3] = n * 0.5 + 0.5
    pre = f"table-{STYLE}"
    return image(f"{pre}-wood", rgba), image(f"{pre}-wood-normal", nrm, colour=False)


# ---------------------------------------------------------------------------------------------- materials


def wood_material(name, base, nrm, rough, metal=0.0, flat=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs["BSDF"], out.inputs["Surface"])
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if flat:
        b.inputs["Base Color"].default_value = (*lin(flat), 1)
        m.diffuse_color = (*lin(flat), 1)
        return m
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = base
    vc = nt.nodes.new("ShaderNodeVertexColor")
    vc.layer_name = "Col"
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    nt.links.new(tex.outputs["Color"], mul.inputs["A"])
    nt.links.new(vc.outputs["Color"], mul.inputs["B"])
    nt.links.new(mul.outputs["Result"], b.inputs["Base Color"])
    nm = nt.nodes.new("ShaderNodeTexImage")
    nm.image = nrm
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nt.links.new(nm.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], b.inputs["Normal"])
    return m


def decal_material(name, base, rough):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    b = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(b.outputs["BSDF"], out.inputs["Surface"])
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = base
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(tex.outputs["Alpha"], b.inputs["Alpha"])
    b.inputs["Roughness"].default_value = rough
    m.surface_render_method = "BLENDED"
    return m


# ---------------------------------------------------------------------------------------------- geometry


class Top:
    def __init__(self, seed):
        self.bm = bmesh.new()
        self.uv = self.bm.loops.layers.uv.new("UVMap")
        self.col = self.bm.loops.layers.color.new("Col")
        self.rnd = random.Random(seed)

    def plank(self, x0, x1, y0, y1, z0, z1, mi, chamfer, outer=(), edge_wear=1.0):
        """A plank (or moulding) with chamfered top edges, mapped onto its own spot of the wood patch.
        outer: sides ("x0", "x1", "y0", "y1") on the table's edge, which wear more."""
        c = chamfer
        L, W = x1 - x0, y1 - y0
        flip = self.rnd.random() < 0.5
        u0 = self.rnd.uniform(0, max(0.0, WOOD_SPAN - L - 0.2))
        v0 = self.rnd.uniform(0, max(0.0, WOOD_ACROSS - W - 0.4))
        tone = 1 + self.rnd.uniform(-S["spread"], S["spread"])
        warm = self.rnd.uniform(-0.02, 0.02)
        tint = (tone * (1 + warm), tone, tone * (1 - warm))

        def uv(x, y, z, kind):
            # planar map onto the patch: the top and chamfers from above, the long sides from the side, the ends
            # end on (along the grain = x)
            if kind == "top":
                a, b = x - x0, y - y0
            elif kind == "y":
                a, b = x - x0, (z - z0) * 2
            else:
                a, b = y - y0, (z - z0) * 2
            if flip:
                a, b = L - a, W - b
            return ((u0 + a) / SIZE * PX, 0.25 + (v0 + 0.2 + b) / SIZE * PX)

        lo = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)]
        mid = [(x0, y0, z1 - c), (x1, y0, z1 - c), (x1, y1, z1 - c), (x0, y1, z1 - c)]
        top = [(x0 + c, y0 + c, z1), (x1 - c, y0 + c, z1), (x1 - c, y1 - c, z1), (x0 + c, y1 - c, z1)]
        sides = ("y0", "x1", "y1", "x0")
        quads = [(top, None, "top")]
        for i in range(4):
            j = (i + 1) % 4
            ax = "y" if i % 2 == 0 else "x"
            quads.append(((lo[i], lo[j], mid[j], mid[i]), sides[i], ax))
            quads.append(((mid[i], mid[j], top[j], top[i]), sides[i], "bevel"))
        for pts, side, kind in quads:
            f = self.bm.faces.new([self.bm.verts.new(p) for p in pts])
            f.material_index = mi
            # worn: the table's edge rubbed lighter; inner chamfers and sides in shadow, so seams read dark
            if kind == "bevel":
                k = 1.0 + 0.14 * edge_wear if side in outer else 0.8
            elif kind == "top":
                k = 1.0
            else:
                k = 0.62
            for loop in f.loops:
                x, y, z = loop.vert.co
                loop[self.uv].uv = uv(x, y, z, "top" if kind in ("top", "bevel") else kind)
                loop[self.col] = (min(1, tint[0] * k), min(1, tint[1] * k), min(1, tint[2] * k), 1)
        return self

    def gold_slab(self, x0, x1, y0, y1, z0, z1, mi):
        pts = [(x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        lo = [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0)]
        fs = [pts]
        for i in range(4):
            j = (i + 1) % 4
            fs.append((lo[i], lo[j], pts[j], pts[i]))
        for q in fs:
            f = self.bm.faces.new([self.bm.verts.new(p) for p in q])
            f.material_index = mi
            for loop in f.loops:
                loop[self.uv].uv = (0.9, 0.1)
                loop[self.col] = (1, 1, 1, 1)


def planks(t, x0, x1, y0, y1, n, mi, outer_all):
    """Rows of planks along X, n across, butt joints staggered from row to row."""
    w = (y1 - y0) / n
    rnd = random.Random(5)
    for r in range(n):
        ya, yb = y0 + r * w, y0 + (r + 1) * w
        x = x0
        first = True
        while x < x1 - 1e-6:
            L = rnd.uniform(9.0, 15.0) if not first else rnd.uniform(4.0, 13.0)
            end = min(x1, x + L)
            if x1 - end < 3.0:
                end = x1
            outer = [s for s, on in (("y0", r == 0), ("y1", r == n - 1), ("x0", x == x0), ("x1", end == x1)) if on and outer_all]
            t.plank(x + 0.008, end - 0.008, ya + 0.01, yb - 0.01, -0.18, 0.0, mi, 0.05, outer)
            x, first = end, False


def finish(bm, name, mats, col):
    me = bpy.data.meshes.get(name) or bpy.data.meshes.new(name)
    me.materials.clear()  # slots before to_mesh: clearing afterwards resets every face to slot 0
    for m in mats:
        me.materials.append(m)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    col.objects.link(ob)
    me.calc_loop_triangles()
    return ob, len(me.loop_triangles)


def collection(name):
    col = bpy.data.collections.get(name) or bpy.data.collections.new(name)
    if col.name not in bpy.context.scene.collection.children:
        bpy.context.scene.collection.children.link(col)
    for o in list(col.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    return col


def build():
    base, nrm = atlas()
    col = collection("table")
    wood_m = wood_material(f"table-wood", base, nrm, S["rough"])
    mats = [wood_m]
    t = Top(3)
    half = TABLE / 2
    if STYLE == "inlay":
        border_m = wood_material("table-border", base, nrm, S["rough"] + 0.04)
        gold = wood_material("table-gold", None, None, 0.38, metal=1.0, flat="#c9993c")
        mats += [border_m, gold]
        border = 1.6
        inner = half - border
        planks(t, -inner, inner, -inner, inner, 9, 0, False)
        # the border: darker boards (walnut tones come from the vertex colour), mitred visually by the corners
        dark = 0.62
        for x0, x1, y0, y1, o in ((-half, half, -half, -inner, "y0"), (-half, half, inner, half, "y1"), (-half, -inner, -inner, inner, "x0"), (inner, half, -inner, inner, "x1")):
            t.plank(x0, x1, y0, y1, -0.3, 0.04, 1, 0.09, (o,), edge_wear=1.4)
        for f in t.bm.faces:
            if f.material_index == 1:
                for loop in f.loops:
                    c = loop[t.col]
                    loop[t.col] = (c[0] * dark, c[1] * dark * 0.96, c[2] * dark * 0.92, 1)
        il = inner + border * 0.42
        for x0, x1, y0, y1 in ((-il, il, -il - 0.045, -il + 0.045), (-il, il, il - 0.045, il + 0.045), (-il - 0.045, -il + 0.045, -il, il), (il - 0.045, il + 0.045, -il, il)):
            t.gold_slab(x0, x1, y0, y1, 0.0, 0.046, 2)
        for sx in (-1, 1):
            for sy in (-1, 1):
                cx, cy = sx * (half - border / 2), sy * (half - border / 2)
                for k in range(8):
                    a = k * math.pi / 4
                    pts = [(cx + math.cos(a + d) * r, cy + math.sin(a + d) * r) for r, d in ((0.06, -0.9), (0.42, -0.12), (0.5, 0), (0.42, 0.12), (0.06, 0.9))]
                    f = t.bm.faces.new([t.bm.verts.new((x, y, 0.047)) for x, y in pts])
                    f.material_index = 2
                    for loop in f.loops:
                        loop[t.uv].uv = (0.9, 0.1)
                        loop[t.col] = (1, 1, 1, 1)
    else:
        planks(t, -half, half, -half, half, 10, 0, True)
    ob, tris = finish(t.bm, "table-top", mats, col)
    # the decals: 3 squares (6 in) across, just above the wood
    deco = decal_material("table-stain", base, 0.55)
    out = {"table-top": tris}
    for name, u0, size in (("stain-ring", 0.0, 3.0), ("stain-wax", 0.25, 2.6)):
        bm = bmesh.new()
        uvl = bm.loops.layers.uv.new("UVMap")
        h = size / 2
        f = bm.faces.new([bm.verts.new(p) for p in ((-h, -h, 0.012), (h, -h, 0.012), (h, h, 0.012), (-h, h, 0.012))])
        for loop, (a, b) in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            loop[uvl].uv = (u0 + a * 0.25, b * 0.25)
        _, out[name] = finish(bm, name, [deco], col)
    return out


result = {"style": STYLE, **build()}
