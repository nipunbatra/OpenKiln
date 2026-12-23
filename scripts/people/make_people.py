"""Model the workers and write src/assets/people.ts.

    pip install numpy scikit-image fast-simplification
    python3 scripts/people/make_people.py

Each figure is a signed distance field built from anatomical parts, with looser
layers for clothes. It is turned into one mesh, reduced, and bound to a
14-joint skeleton. Units are metres; the figure stands on y = 0 and faces +z.
"""
import base64
import pathlib

import fast_simplification
import numpy as np
from skimage.measure import marching_cubes

OUT = pathlib.Path(__file__).resolve().parents[2] / 'src/assets/people.ts'
STEP = 0.0085
LO, HI = np.array([-0.46, -0.02, -0.30]), np.array([0.46, 1.74, 0.30])
SKIN, TOP, LOWER, CLOTH, HAIR, SHOE = range(6)
JOINTS = [  # name, parent, position
    ('hips', -1, (0, 0.90, 0)), ('spine', 0, (0, 1.04, -0.005)), ('chest', 1, (0, 1.20, -0.01)), ('head', 2, (0, 1.41, -0.005)),
    ('armL', 2, (0.172, 1.345, -0.012)), ('foreL', 4, (0.262, 1.085, -0.020)), ('armR', 2, (-0.172, 1.345, -0.012)), ('foreR', 6, (-0.262, 1.085, -0.020)),
    ('legL', 0, (0.088, 0.87, 0)), ('shinL', 8, (0.098, 0.475, 0.012)), ('footL', 9, (0.102, 0.075, -0.015)),
    ('legR', 0, (-0.088, 0.87, 0)), ('shinR', 11, (-0.098, 0.475, 0.012)), ('footR', 12, (-0.102, 0.075, -0.015)),
]
J = {n: np.array(p, float) for n, _, p in JOINTS}


def smin(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def smax(a, b, k):
    return -smin(-a, -b, k)


class Field:
    """Primitives evaluated at points P (n x 3)."""
    def __init__(self, P): self.P = P

    def cone(self, a, b, ra, rb, flat=1.0):
        """Capsule whose radius changes from ra to rb; flat < 1 thins it front to back."""
        P = self.P * [1, 1, 1 / flat]; a, b = np.array(a, float) * [1, 1, 1 / flat], np.array(b, float) * [1, 1, 1 / flat]
        d = b - a; t = np.clip(((P - a) @ d) / (d @ d), 0, 1)
        return (np.linalg.norm(P - a - t[:, None] * d, axis=1) - (ra + (rb - ra) * t)) * min(1, flat)

    def ball(self, c, r):
        r = np.array(r, float); q = (self.P - c) / r; k0 = np.linalg.norm(q, axis=1); k1 = np.linalg.norm(q / r, axis=1) + 1e-9
        return k0 * (k0 - 1) / k1

    def path(self, pts, k=0.02, flat=1.0):
        out = None
        for (a, ra), (b, rb) in zip(pts[:-1], pts[1:]):
            c = self.cone(a, b, ra, rb, flat); out = c if out is None else smin(out, c, k)
        return out


def ripple(P, n, seed):
    """Soft folds running down the cloth, varying round the body."""
    a = np.arctan2(P[:, 0], P[:, 2] + 0.02)
    return np.sin(a * n + seed + 5 * np.sin(P[:, 1] * 6 + seed)) * 0.6 + np.sin(a * (n * 1.7) + 2.1 * seed + P[:, 1] * 13) * 0.4


def figure(P, kind):
    """Distance to each material layer."""
    f = Field(P); x, y, z = P.T; ax = np.abs(x)
    M = P.copy(); M[:, 0] = ax; g = Field(M)  # mirrored field for paired parts
    v = lambda *a: np.array(a, float)
    woman = kind == 2
    # Body
    sh = 0.158 if woman else 0.172
    torso = f.path([(v(0, 0.90, -0.005), 0.128), (v(0, 1.03, 0.0), 0.112), (v(0, 1.20, -0.004), 0.132), (v(0, 1.31, -0.012), 0.118)], 0.05, 0.74)
    shoulder = g.cone((0.03, 1.352, -0.014), (sh, 1.342, -0.012), 0.060, 0.050)
    arm = g.path([(v(sh, 1.34, -0.012), 0.047), (v(0.225, 1.20, -0.018), 0.041), (v(0.262, 1.085, -0.020), 0.034), (v(0.285, 1.015, -0.004), 0.036), (v(0.325, 0.865, 0.030), 0.0235)], 0.02)
    palm = g.cone((0.331, 0.838, 0.038), (0.342, 0.785, 0.048), 0.024, 0.023, 0.8)
    fingers = np.minimum.reduce([g.cone((0.338 + 0.004 * i, 0.775, 0.028 + 0.016 * i), (0.340 + 0.003 * i, 0.708 - 0.006 * (1.5 - abs(i - 1.5)), 0.046 + 0.013 * i), 0.0095, 0.0075) for i in range(4)])
    thumb = g.cone((0.325, 0.825, 0.055), (0.318, 0.765, 0.084), 0.012, 0.0085)
    hand = smin(smin(palm, fingers, 0.012), thumb, 0.012)
    neck = f.cone((0, 1.33, -0.018), (0, 1.47, 0.004), 0.056, 0.050)
    skull = f.ball((0, 1.572, -0.006), (0.073, 0.094, 0.092))
    jaw = f.ball((0, 1.505, 0.028), (0.052, 0.058, 0.060))
    face = smin(skull, jaw, 0.035)
    face = smin(face, f.cone((0, 1.555, 0.083), (0, 1.523, 0.101), 0.008, 0.0135), 0.016)          # nose
    face = smin(face, g.cone((0.012, 1.572, 0.082), (0.044, 1.570, 0.068), 0.008, 0.007), 0.014)    # brow
    face = smin(face, g.ball((0.036, 1.527, 0.062), (0.018, 0.016, 0.014)), 0.020)                  # cheek
    face = smin(face, f.ball((0, 1.488, 0.081), (0.022, 0.010, 0.010)), 0.010)                      # lips
    face = smin(face, g.ball((0.075, 1.540, -0.008), (0.011, 0.028, 0.017)), 0.010)                 # ears
    leg = g.path([(v(0.088, 0.87, 0), 0.080), (v(0.094, 0.66, 0.010), 0.064), (v(0.098, 0.475, 0.012), 0.047), (v(0.100, 0.36, -0.014), 0.050), (v(0.102, 0.12, -0.012), 0.029)], 0.025)
    foot = smin(g.cone((0.102, 0.052, -0.035), (0.112, 0.032, 0.105), 0.032, 0.024, 1.0), g.cone((0.102, 0.10, -0.018), (0.108, 0.045, 0.05), 0.030, 0.026), 0.02)
    skin = smin(smin(torso, shoulder, 0.05), arm, 0.025); skin = smin(skin, hand, 0.010); skin = smin(skin, neck, 0.03); skin = smin(skin, face, 0.015); skin = smin(skin, leg, 0.03); skin = smin(skin, foot, 0.02)
    sole = smax(g.cone((0.102, 0.012, -0.05), (0.113, 0.012, 0.115), 0.044, 0.046), np.abs(y - 0.012) - 0.012, 0.004)
    strap = smax(smin(g.cone((0.102, 0.052, -0.035), (0.112, 0.032, 0.105), 0.038, 0.030), 1e3, 0.01), np.abs(z - 0.055 + 0.5 * (y - 0.03)) - 0.011, 0.004)
    shoe = np.minimum(sole, strap)
    hair = smax(smin(f.ball((0, 1.582, -0.014), (0.081, 0.099, 0.097)), 1e3, 0.01), 0.55 * (z - 0.040) - (y - 1.578), 0.012) if True else None
    eyes = g.ball((0.030, 1.553, 0.0735), (0.0125, 0.0065, 0.0095))
    hair = np.minimum(hair, eyes)
    if kind == 0: hair = np.minimum(hair, smax(f.ball((0, 1.503, 0.083), (0.027, 0.0065, 0.013)), -1e3 * np.ones(len(P)), 0.01))  # moustache
    big = np.full(len(P), 9.0); top, lower, cloth = big, big, big

    if kind == 0:  # half-sleeved shirt outside trousers rolled at the ankle, cloth tied round the head
        d = np.clip((1.30 - y) / 0.45, 0, 1)
        body = f.path([(v(0, 0.80, 0), 0.170), (v(0, 0.92, 0), 0.158), (v(0, 1.05, 0.002), 0.146), (v(0, 1.20, -0.004), 0.152), (v(0, 1.31, -0.012), 0.134)], 0.05, 0.75)
        body = smin(body, g.cone((0.03, 1.352, -0.014), (0.170, 1.342, -0.012), 0.072, 0.063), 0.05)
        slv = smax(g.path([(v(0.168, 1.34, -0.012), 0.063), (v(0.225, 1.20, -0.018), 0.062), (v(0.262, 1.085, -0.02), 0.064)], 0.02), (1.145 - y) - 0.35 * (ax - 0.24), 0.006)
        top = smin(body, slv, 0.02) + ripple(P, 5, 1.3) * 0.0085 * d ** 1.4
        top = smax(top, 0.775 + 0.012 * np.sin(np.arctan2(x, z) * 2) - y, 0.008)
        top = smax(top, -f.cone((0, 1.40, 0.055), (0, 1.33, 0.13), 0.036, 0.018), 0.006)  # open collar
        top = smin(top, smax(f.ball((0, 1.392, -0.006), (0.078, 0.024, 0.074)), -f.ball((0, 1.40, 0.004), (0.060, 0.06, 0.060)), 0.006), 0.012)
        lower = smin(g.path([(v(0.088, 0.88, 0), 0.098), (v(0.096, 0.66, 0.008), 0.086), (v(0.100, 0.475, 0.012), 0.073), (v(0.104, 0.17, -0.008), 0.062)], 0.03), f.path([(v(0, 0.98, 0), 0.142), (v(0, 0.86, 0), 0.148)], 0.02, 0.76), 0.03)
        bunch = np.exp(-((y - 0.20) / 0.07) ** 2) + 0.7 * np.exp(-((y - 0.47) / 0.08) ** 2)
        lower = lower + np.sin(y * 150 + 3 * np.sin(np.arctan2(ax - 0.1, z) * 2) + 2 * np.sign(x)) * 0.0042 * bunch
        lower = smax(lower, 0.155 - y, 0.006)
        wrap = f.path([(v(-0.062, 1.612, 0.030), 0.034), (v(0.0, 1.632, 0.066), 0.033), (v(0.062, 1.618, 0.030), 0.034), (v(0.072, 1.606, -0.040), 0.034), (v(0.0, 1.600, -0.092), 0.036), (v(-0.072, 1.606, -0.040), 0.034), (v(-0.062, 1.612, 0.030), 0.034)], 0.02)
        wrap = smin(wrap, f.ball((0, 1.625, -0.010), (0.083, 0.066, 0.094)), 0.02)
        a = np.arctan2(x, z); wrap = wrap + 0.0045 * np.sin(y * 170 + 2.2 * np.sin(a) + 1.2 * a)
        cloth = smin(wrap, f.path([(v(0.055, 1.60, -0.085), 0.022), (v(0.062, 1.53, -0.105), 0.020), (v(0.052, 1.45, -0.098), 0.015)], 0.01, 0.7), 0.015)
    elif kind == 1:  # vest and folded lungi, cloth over one shoulder
        body = f.path([(v(0, 0.95, 0), 0.142), (v(0, 1.05, 0.002), 0.128), (v(0, 1.20, -0.004), 0.142), (v(0, 1.30, -0.012), 0.126)], 0.05, 0.75)
        top = smin(body, g.cone((0.05, 1.37, -0.014), (0.105, 1.362, -0.012), 0.062, 0.056), 0.04) + ripple(P, 4, 0.4) * 0.004 * np.clip((1.2 - y) / 0.3, 0, 1)
        top = smax(top, ax - 0.118 - 0.30 * np.clip(1.20 - y, 0, 0.2) - 0.35 * np.clip(y - 1.40, 0, 1), 0.006)
        top = smax(top, -f.cone((0, 1.44, 0.06), (0, 1.31, 0.13), 0.060, 0.034), 0.006); top = smax(top, 0.90 - y, 0.006)
        skirt = f.path([(v(0, 1.0, 0), 0.150), (v(0, 0.86, 0), 0.172), (v(0, 0.70, 0.004), 0.182), (v(0, 0.44, 0.010), 0.196)], 0.05, 0.78)
        lower = skirt + ripple(P, 6, 2.2) * 0.011 * np.clip((0.98 - y) / 0.35, 0, 1)
        lower = smax(lower, 0.475 + 0.02 * np.sin(np.arctan2(x, z)) - y, 0.006); lower = smax(lower, y - 1.02, 0.006)
        lower = smin(lower, smax(f.path([(v(0, 1.0, 0), 0.157), (v(0, 0.975, 0), 0.158)], 0.02, 0.78), np.abs(y - 0.985) - 0.024, 0.01), 0.012)
        lower = smin(lower, f.ball((0.03, 0.985, 0.124), (0.032, 0.026, 0.022)), 0.015)
        lower = smax(lower, -smax(f.cone((0, 0.30, 0.01), (0, 0.66, 0.0), 0.165, 0.13, 0.74), y - 0.72, 0.02), 0.008)
        t = f.path([(v(0.085, 1.08, 0.118), 0.034), (v(0.095, 1.25, 0.106), 0.036), (v(0.092, 1.385, 0.045), 0.036), (v(0.092, 1.415, -0.03), 0.036), (v(0.098, 1.28, -0.112), 0.038), (v(0.10, 1.05, -0.118), 0.042)], 0.02, 1.0)
        shell = np.minimum(np.minimum(skin, top), 9)
        cloth = smax(t, shell - 0.017, 0.006) + 0.0035 * np.sin(x * 260)
    else:  # long tunic, loose trousers, and a scarf drawn over the head
        body = f.path([(v(0, 0.52, 0.0), 0.212), (v(0, 0.74, 0), 0.186), (v(0, 0.92, 0), 0.166), (v(0, 1.05, 0.002), 0.138), (v(0, 1.21, 0.010), 0.150), (v(0, 1.31, -0.010), 0.128)], 0.05, 0.76)
        body = smin(body, g.cone((0.03, 1.350, -0.014), (0.158, 1.342, -0.012), 0.066, 0.058), 0.05)
        slv = smax(g.path([(v(0.158, 1.34, -0.012), 0.058), (v(0.225, 1.20, -0.018), 0.054), (v(0.262, 1.085, -0.02), 0.050), (v(0.30, 0.96, 0.01), 0.046)], 0.02), 1.02 - y, 0.006)
        top = smin(body, slv, 0.02) + ripple(P, 6, 0.9) * 0.012 * np.clip((1.02 - y) / 0.45, 0, 1) ** 1.2
        top = smax(top, 0.50 + 0.012 * np.sin(3 * np.arctan2(x, z)) - y, 0.006)
        lower = g.path([(v(0.088, 0.80, 0), 0.100), (v(0.100, 0.475, 0.010), 0.090), (v(0.104, 0.24, -0.004), 0.082), (v(0.104, 0.10, -0.012), 0.048)], 0.03)
        lower = lower + np.sin(np.arctan2(ax - 0.1, z) * 7 + 9 * y) * 0.006 * np.clip((0.6 - y) / 0.3, 0, 1)
        lower = smax(lower, 0.085 - y, 0.006)
        hood = smin(f.ball((0, 1.585, -0.016), (0.094, 0.110, 0.108)), f.path([(v(0, 1.52, -0.050), 0.090), (v(0, 1.40, -0.060), 0.110), (v(0, 1.28, -0.066), 0.140)], 0.05, 0.80), 0.05)
        hood = smin(hood, g.path([(v(0.075, 1.40, -0.01), 0.062), (v(0.120, 1.372, -0.02), 0.064)], 0.03), 0.04)
        hood = smin(hood, f.path([(v(-0.11, 1.375, 0.03), 0.040), (v(0.0, 1.335, 0.092), 0.040), (v(0.11, 1.375, 0.03), 0.040)], 0.03), 0.04)
        open_ = f.path([(v(0, 1.535, 0.075), 0.064), (v(0, 1.535, 0.16), 0.080)], 0.02)
        hood = smax(hood, -open_, 0.010); hood = smax(hood, 1.13 + 0.25 * np.clip(z + 0.05, 0, 1) - y, 0.008)
        cloth = hood + ripple(P, 5, 3.0) * 0.0075 * np.clip((1.50 - y) / 0.25, 0, 1)
    # Inner layers stay inside the clothes that cover them
    if kind == 0:
        lower = np.where(y > 0.790, np.maximum(lower, top + 0.006), lower)
        skin = np.where((y > 0.175) & (y < 0.86) & (ax < 0.25), np.maximum(skin, lower + 0.006), skin)
        skin = np.where((y > 0.80) & (y < 1.27) & (ax < 0.17), np.maximum(skin, top + 0.006), skin)
    if kind == 2:
        lower = np.where(y > 0.53, np.maximum(lower, top + 0.006), lower)
        skin = np.where((y > 0.12) & (y < 1.27) & (ax < 0.20 + 0.06 * (y < 0.75)), np.maximum(skin, np.minimum(top, lower) + 0.006), skin)
    return np.stack([skin, top, lower, cloth, hair, shoe], 1)


def build(kind, target):
    n = np.ceil((HI - LO) / STEP).astype(int) + 1
    ax = [LO[i] + STEP * np.arange(n[i]) for i in range(3)]
    P = np.stack(np.meshgrid(*ax, indexing='ij'), -1).reshape(-1, 3)
    d = figure(P, kind).min(1).reshape(n)
    V, F, _, _ = marching_cubes(d, 0, spacing=(STEP,) * 3); V = V + LO
    # Keep more triangles on the head and hands
    V, F = fast_simplification.simplify(V.astype(np.float32), F.astype(np.int32)[:, ::-1], target_count=target, agg=4)
    e = 0.004
    at = lambda Q: figure(Q, kind).min(1)
    for _ in range(2):  # settle vertices on the surface
        N = np.stack([at(V + np.eye(3)[i] * e) - at(V - np.eye(3)[i] * e) for i in range(3)], 1); N /= np.linalg.norm(N, axis=1, keepdims=True) + 1e-9
        V = V - N * np.clip(at(V), -0.004, 0.004)[:, None]
    mat = figure(V + N * 0.001, kind).argmin(1)
    ao = np.clip(0.30 + 0.70 * np.mean([np.clip(at(V + N * h) / h, 0, 1) for h in (0.015, 0.04, 0.09, 0.16)], 0) ** 1.1, 0, 1)
    ao *= 0.86 + 0.14 * np.clip(N[:, 1] + 0.6, 0, 1)
    # Orientation check: faces should agree with the field
    fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    if (fn * N[F[:, 0]]).sum(1).mean() < 0: F = F[:, ::-1]
    W, I = skin_weights(V, mat, kind)
    return V, N, F, mat, ao, W, I


ENDS = {'hips': (0, 0.98, 0), 'spine': (0, 1.18, -0.01), 'chest': (0, 1.36, -0.01), 'head': (0, 1.66, 0), 'armL': J['foreL'], 'foreL': (0.345, 0.72, 0.05), 'armR': J['foreR'], 'foreR': (-0.345, 0.72, 0.05),
        'legL': J['shinL'], 'shinL': J['footL'], 'footL': (0.112, 0.03, 0.11), 'legR': J['shinR'], 'shinR': J['footR'], 'footR': (-0.112, 0.03, 0.11)}


def skin_weights(V, mat, kind):
    D = []
    for n, _, p in JOINTS:
        a, b = np.array(p, float), np.array(ENDS[n], float); d = b - a; t = np.clip(((V - a) @ d) / (d @ d), 0, 1)
        q = np.linalg.norm(V - a - t[:, None] * d, axis=1)
        side = np.sign(a[0])
        limb = n[:-1] if n[-1] in 'LR' else n
        if limb in ('arm', 'fore'):  # arms never pull the trunk
            line = 0.150 + 0.17 * np.clip((1.30 - V[:, 1]) / 0.35, 0, 1)
            q = q + 0.6 * np.clip(line - V[:, 0] * side, 0, 1) + 9 * (V[:, 1] > 1.44)
        elif limb in ('leg', 'shin', 'foot'):
            q = q + 1.2 * np.clip(-V[:, 0] * side + 0.0, 0, 1) + 9 * (V[:, 1] > 1.0)
        else:
            q = q + 0.9 * np.clip(np.abs(V[:, 0]) - 0.19, 0, 1) * (V[:, 1] > 0.7)
            if n == 'head': q = q + 9 * (V[:, 1] < 1.33)
            if n == 'chest': q = q + 9 * (V[:, 1] > 1.52)
            if n == 'hips': q = q + 0.35 * np.clip(0.80 - V[:, 1], 0, 1)
        D.append(q)
    D = np.stack(D, 1); w = 1 / (D + 0.012) ** 5
    # Skirts follow both legs evenly near the middle, which keeps the cloth whole
    I = np.argsort(-w, 1)[:, :4]; W = np.take_along_axis(w, I, 1); W /= W.sum(1, keepdims=True)
    return W, I


def pack(V, N, F, mat, ao, W, I):
    q = np.round((V - LO) / (HI - LO) * 65535).astype('<u2')
    w = np.round(W * 255).astype(int); w[:, 0] += 255 - w.sum(1)
    b = [q.tobytes(), np.round(N * 127).astype('i1').tobytes(), mat.astype('u1').tobytes(), np.round(ao * 255).astype('u1').tobytes(), I.astype('u1').tobytes(), w.astype('u1').tobytes(), F.astype('<u2').tobytes()]
    return base64.b64encode(b''.join(b)).decode()


if __name__ == '__main__':
    out = []
    for kind, target in ((0, 5200), (1, 5000), (2, 5200)):
        m = build(kind, target); out.append((len(m[0]), len(m[2]), pack(*m)))
        print(kind, len(m[0]), 'vertices', len(m[2]), 'triangles', np.bincount(m[3], minlength=6))
        np.savez(f'/tmp/person{kind}.npz', V=m[0], N=m[1], F=m[2], mat=m[3], ao=m[4])
    joints = ', '.join(f"['{n}', {p}, {', '.join(f'{c:g}' for c in q)}]" for n, p, q in JOINTS)
    OUT.write_text('/** Generated by scripts/people/make_people.py. */\n'
        f'export const JOINTS: [string, number, number, number, number][] = [{joints}];\n'
        f'export const BOUNDS = [{", ".join(f"{c:g}" for c in [*LO, *HI])}];\n'
        '/** Vertices, triangles, packed data. */\nexport const FIGURES: [number, number, string][] = [\n' + ''.join(f"  [{a}, {b}, '{c}'],\n" for a, b, c in out) + '];\n')
    print(OUT, OUT.stat().st_size // 1024, 'kB')
