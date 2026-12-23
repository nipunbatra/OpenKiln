"""Generate the tileable surface textures in src/assets.

    python scripts/textures/make_textures.py

Everything is synthetic: no photographs are used. Each surface starts from a
height field, from which both the colour map and the normal map are derived, so
that dirt collects in recesses and light falls on real relief.
"""
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

OUT = Path(__file__).resolve().parents[2] / "src" / "assets"
N = 1024


def spectral(rng, beta, lo=1.0, hi=1e9, n=N):
    """Tileable noise with a power-law spectrum, zero mean and unit deviation."""
    fy, fx = np.fft.fftfreq(n) * n, np.fft.rfftfreq(n) * n
    f = np.hypot(fy[:, None], fx[None, :])
    amp = np.where((f >= lo) & (f <= hi), np.maximum(f, 1) ** (-beta), 0)
    z = np.fft.irfft2(np.fft.rfft2(rng.standard_normal((n, n))) * amp, s=(n, n))
    return (z - z.mean()) / z.std()


def cells(rng, count, n=N):
    """Tileable cellular noise: distances to the two nearest points, and the cell index."""
    p = rng.random((count, 2)) * n
    tiled = np.concatenate([p + [i * n, j * n] for i in (-1, 0, 1) for j in (-1, 0, 1)])
    yy, xx = np.mgrid[0:n, 0:n]
    d, i = cKDTree(tiled).query(np.stack([yy.ravel(), xx.ravel()], 1), k=2)
    return d[:, 0].reshape(n, n), d[:, 1].reshape(n, n), (i[:, 0] % count).reshape(n, n)


def step(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t[..., None]


def rgb(*c):
    return np.array(c, float)


def normal_map(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-dx, dy, np.ones_like(h)], -1)
    return (n / np.linalg.norm(n, axis=-1, keepdims=True) * 0.5 + 0.5) * 255


def cavity(h, r):
    """Darkening of recesses, a cheap stand-in for ambient occlusion."""
    d = gaussian_filter(h, r, mode="wrap") - h
    return np.clip(1 - np.clip(d / (np.percentile(np.abs(d), 98) + 1e-9), 0, 1) * 0.45, 0, 1)


def save(name, a, quality=84):
    Image.fromarray(np.clip(a, 0, 255).astype(np.uint8)).save(OUT / name, quality=quality)


def masonry():
    """Hand-made brick in mud mortar. One tile is 1.92 × 1.92 m."""
    rng = np.random.default_rng(4)
    cols, rows = 8, 22
    yy, xx = np.mgrid[0:N, 0:N].astype(float)
    wob = spectral(rng, 1.6, 6, 60) * 2.0
    wob2 = spectral(rng, 1.6, 6, 60) * 1.6
    x, y = xx + wob, yy + wob2
    bh, bw = N / rows, N / cols
    row = np.floor(y / bh).astype(int) % rows
    off = (row % 2) * 0.5 + rng.uniform(-0.06, 0.06, rows)[row]
    cx = x / bw + off
    col = np.floor(cx).astype(int) % cols
    idx = row * cols + col
    k = rows * cols
    u, v = (cx % 1) * bw, (y % bh)
    # Rounded rectangle, with its own size and tilt for each brick
    joint = rng.uniform(3.2, 6.0, k)[idx]
    dx, dy = np.minimum(u, bw - u) - joint, np.minimum(v, bh - v) - joint * 0.72
    r = rng.uniform(3, 8, k)[idx]
    qx, qy = np.maximum(r - dx, 0), np.maximum(r - dy, 0)
    d = r - np.hypot(qx, qy)
    d = np.where((dx > r) & (dy > r), np.minimum(dx, dy), d)
    face = step(d + spectral(rng, 1.0, 30, 300) * 1.1, 0, 4.5)
    fine, mid, big = spectral(rng, 0.9, 40), spectral(rng, 1.5, 10, 120), spectral(rng, 2.0, 1, 12)
    pits = np.clip(spectral(rng, 0.7, 60) - 1.7, 0, 2)
    tilt = (u / bw - 0.5) * rng.uniform(-1, 1, k)[idx] + (v / bh - 0.5) * rng.uniform(-1, 1, k)[idx]
    height = face * (1.0 + rng.uniform(-0.28, 0.18, k)[idx] + 0.16 * tilt + 0.06 * mid + 0.035 * fine - 0.16 * pits) \
        + (1 - face) * (0.18 + 0.07 * mid + 0.05 * fine)
    # Colour: under-burnt to over-burnt bricks, streaks of ash and lime
    ramp = np.array([[186, 134, 106], [172, 114, 88], [160, 99, 76], [146, 87, 68], [126, 75, 62], [97, 65, 58]], float)
    pick = np.clip(rng.normal(2.1, 1.05, k), 0, 4.99)
    lo = pick.astype(int)
    tone = ramp[lo] + (ramp[lo + 1] - ramp[lo]) * (pick - lo)[:, None]
    a = tone[idx] * (1 + 0.07 * mid + 0.05 * fine)[..., None]
    a = mix(a, rgb(186, 132, 100), 0.5 * step(mid + 0.5 * fine, 0.9, 2.4))
    a = mix(a, rgb(74, 52, 47), 0.55 * step(-mid + 0.4 * fine, 1.2, 2.6))
    mortar = rgb(142, 122, 100) * (1 + 0.09 * fine + 0.06 * mid)[..., None]
    a = mix(mortar, a, face)
    a = mix(a, rgb(196, 182, 162), 0.38 * step(big + 0.35 * mid, 0.9, 2.3) * (0.5 + 0.5 * face))
    a = mix(a, rgb(120, 98, 78), 0.32 * step(-big + 0.3 * mid, 0.5, 2.2))
    a *= cavity(height, 5)[..., None]
    save("masonry.jpg", a); save("masonry_n.jpg", normal_map(gaussian_filter(height, 0.7, mode="wrap"), 5.2), 88)


def ground(name, seed, dark, light, clods, crumbs, strength, tint, grit_max=5.2, share=0.55, soft=0.0):
    rng = np.random.default_rng(seed)
    big, mid, fine = spectral(rng, 1.9, 1, 10), spectral(rng, 1.5, 8, 90), spectral(rng, 0.75, 60)
    f1, f2, idx = cells(rng, clods)
    lump = np.clip(1 - f1 / np.percentile(f1, 58), 0, 1) ** 0.7 * rng.uniform(0, 1, clods)[idx] ** 2.2
    height = 0.30 * big + 0.34 * mid + 0.15 * fine + 1.6 * lump
    if soft:  # powder: smooth drifts with sparse grit
        height = 0.75 * spectral(rng, 2.3, 2, 60) + 0.16 * mid + 0.05 * fine + 0.5 * lump * (1 - soft)
    t = np.clip(0.5 + 0.2 * mid + 0.16 * big + (0.09 - 0.05 * bool(soft)) * fine, 0, 1)
    a = mix(np.broadcast_to(dark, (N, N, 3)).astype(float), light, t)
    a *= (1 + (0.05 - 0.025 * bool(soft)) * fine + 0.14 * (lump - 0.12))[..., None]
    # Crumbs of broken brick and grit
    g1, _, gi = cells(rng, crumbs)
    size = rng.uniform(1.0, grit_max, crumbs)[gi] * (rng.random(crumbs) < share)[gi]
    grit = step(size - g1 + 0.6 * fine, 0, 1.3)
    ctone = np.array(tint, float)[rng.integers(0, len(tint), crumbs)] * rng.uniform(0.75, 1.15, (crumbs, 1))
    a = mix(a, ctone[gi], 0.85 * grit)
    height += grit * 1.1
    a *= cavity(height, 4)[..., None]
    save(f"{name}.jpg", a); save(f"{name}_n.jpg", normal_map(gaussian_filter(height, 0.8, mode="wrap"), strength), 86)


def foliage():
    """Alpha cards: a leafy branch cluster and a grass tuft."""
    rng = np.random.default_rng(12)
    S = 1024
    img = Image.new("RGBA", (S, S), (70, 84, 40, 0))
    dr = ImageDraw.Draw(img)
    c = S / 2
    for _ in range(26):  # twigs
        a, l = rng.uniform(0, 2 * np.pi), rng.uniform(0.2, 0.44) * S
        dr.line([c, c, c + np.cos(a) * l, c + np.sin(a) * l], fill=(74, 58, 40, 255), width=int(rng.integers(3, 8)))
    # Leaves gather around side shoots, which leaves gaps and an uneven outline
    shoots = [(rng.uniform(0.08, 0.36) * S, rng.uniform(0, 2 * np.pi)) for _ in range(24)]
    pts = []
    while len(pts) < 5200:
        r0, a0 = shoots[rng.integers(len(shoots))]
        x, y = c + np.cos(a0) * r0 + rng.normal(0, 40), c + np.sin(a0) * r0 + rng.normal(0, 40)
        if np.hypot(x - c, y - c) < 0.47 * S:
            pts.append((x, y))
    for i, (x, y) in enumerate(pts):
        a = np.arctan2(y - c, x - c)
        ln, wd, t = rng.uniform(15, 29), rng.uniform(6, 11), a + rng.normal(0, 1.0)
        lit = 0.80 + 0.22 * i / len(pts) + rng.normal(0, 0.13) - 0.10 * np.sin(a)
        base = np.array([rng.uniform(80, 116), rng.uniform(100, 128), rng.uniform(42, 62)]) * lit
        ca, sa = np.cos(t), np.sin(t)
        shape = [(0, 0), (0.3, 0.5), (0.65, 0.42), (1, 0), (0.65, -0.42), (0.3, -0.5)]
        poly = [(x + ca * p * ln - sa * q * wd, y + sa * p * ln + ca * q * wd) for p, q in shape]
        dr.polygon(poly, fill=(*[int(np.clip(v, 0, 255)) for v in base], 255))
        dr.line([poly[0], poly[3]], fill=(*[int(np.clip(v * 1.16, 0, 255)) for v in base], 255), width=1)
    img.resize((512, 512), Image.LANCZOS).save(OUT / "leaves.webp", quality=84, method=6)

    img = Image.new("RGBA", (S, S // 2), (110, 112, 62, 0))
    dr = ImageDraw.Draw(img)
    for i in range(420):
        x0 = rng.normal(S / 2, S * 0.17)
        ht, lean = rng.uniform(0.35, 0.97) * S / 2 * np.exp(-((x0 - S / 2) / (S * 0.36)) ** 2), rng.normal(0, 90) + (x0 - S / 2) * 0.5
        dry, lit = rng.random() < 0.4, rng.uniform(0.62, 1.12)
        col = np.array([172, 152, 96] if dry else [108, 122, 58]) * lit
        w = rng.uniform(4, 8)
        path = [(x0 + lean * t ** 1.8, S / 2 - ht * t, w * (1 - t) + 0.8) for t in np.linspace(0, 1, 8)]
        dr.polygon([(x - q, y) for x, y, q in path] + [(x + q, y) for x, y, q in path[::-1]], fill=(*[int(v) for v in np.clip(col, 0, 255)], 255))
    img.resize((512, 256), Image.LANCZOS).save(OUT / "grass.webp", quality=84, method=6)


def smoke():
    """Four billow shapes on one sheet; red holds density, green holds lighting."""
    sheet = np.zeros((512, 512, 3))
    yy, xx = np.mgrid[-1:1:256j, -1:1:256j]
    for k in range(4):
        rng = np.random.default_rng(80 + k)
        n1, n2 = spectral(rng, 1.7, 2, 40, 256), spectral(rng, 1.2, 8, 90, 256)
        r = np.hypot(xx, yy) + 0.13 * n1 + 0.045 * n2
        dens = step(-r, -0.86, -0.12) * np.clip(0.80 + 0.17 * n1 + 0.09 * n2, 0, 1) * step(-np.hypot(xx, yy), -0.98, -0.8)
        relief = gaussian_filter(dens, 3)
        gy, gx = np.gradient(relief)
        light = np.clip(0.55 - 0.30 * yy + 9.0 * (gy - 0.6 * gx) + 0.06 * n2, 0, 1)
        oy, ox = divmod(k, 2)
        sheet[oy * 256:(oy + 1) * 256, ox * 256:(ox + 1) * 256, 0] = dens * 255
        sheet[oy * 256:(oy + 1) * 256, ox * 256:(ox + 1) * 256, 1] = light * 255
    save("smoke.png", sheet)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    masonry()
    brick = [(168, 98, 72), (150, 82, 62), (128, 70, 56), (178, 160, 138), (92, 80, 70)]
    ground("soil", 21, rgb(146, 125, 100), rgb(180, 158, 130), 500, 1500, 1.9, brick, 4.2, 0.30, 0.45)
    ground("bank", 33, rgb(128, 107, 83), rgb(166, 142, 114), 520, 1200, 2.0, brick, 4.6, 0.35, 0.35)
    ground("ash", 47, rgb(132, 118, 104), rgb(176, 161, 144), 700, 2600, 2.2, [(160, 104, 82), (142, 92, 74), (100, 92, 86), (190, 178, 162), (72, 65, 61)], 3.4, 0.30, 0.6)
    foliage()
    smoke()
    for p in sorted(OUT.iterdir()):
        print(f"{p.name:16} {p.stat().st_size / 1024:7.0f} kB")
