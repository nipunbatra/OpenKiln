"""Meshes made with numpy: brickwork, swept masonry, trees, huts."""
from math import cos, pi, sin

import numpy as np

# Faces of a box whose corners are ordered by (x, y, z) bits
_F = np.array([[0, 1, 3, 2], [4, 6, 7, 5], [0, 4, 5, 1], [2, 3, 7, 6], [0, 2, 6, 4], [1, 5, 7, 3]])
_C = np.array([[x, y, z] for x in (-.5, .5) for y in (-.5, .5) for z in (-.5, .5)], np.float32)


class Bricks:
    """Many boxes gathered into one mesh, each with its own colour."""

    def __init__(self):
        self.parts = []

    def add(self, pos, yaw, dims, colour, tilt=None):
        pos = np.atleast_2d(np.asarray(pos, np.float32))
        n = len(pos)
        self.parts.append((pos, np.broadcast_to(np.asarray(yaw, np.float32), n), np.broadcast_to(np.asarray(dims, np.float32), (n, 3)),
                           np.broadcast_to(np.asarray(colour, np.float32), (n, 3)), np.zeros((n, 2), np.float32) if tilt is None else np.broadcast_to(np.asarray(tilt, np.float32), (n, 2))))

    def arrays(self):
        if not self.parts:
            return None
        pos, yaw, dims, col, tilt = (np.concatenate(a) for a in zip(*self.parts))
        v = _C[None] * dims[:, None]
        cx, sx, cy, sy = np.cos(tilt[:, :1]), np.sin(tilt[:, :1]), np.cos(tilt[:, 1:]), np.sin(tilt[:, 1:])
        y, z = v[..., 1] * cx - v[..., 2] * sx, v[..., 1] * sx + v[..., 2] * cx
        x, z = v[..., 0] * cy + z * sy, -v[..., 0] * sy + z * cy
        c, s = np.cos(yaw)[:, None], np.sin(yaw)[:, None]
        v = np.stack([c * x - s * y, s * x + c * y, z], -1) + pos[:, None]
        n = len(pos)
        f = (_F[None] + 8 * np.arange(n)[:, None, None]).reshape(-1, 4)
        return v.reshape(-1, 3), f, np.repeat(col, 8, 0)


BRICK = (.229, .112, .076)


def stack(out, x, y, z, w, d, h, yaw, colour, r, loose=True):
    """Stacked bricks: headers and stretchers in turn, only the visible shell, an unfinished top."""
    L, W, T = BRICK
    nx, ny, nz = max(3, round(w / L)), max(6, round(d / (W + .004)) // 2 * 2), max(4, round(h / T))
    w, d = nx * L, ny * (W + .004)
    P, Y = [], []
    ph = r.random(2) * 9
    for k in range(nz):
        head = k % 2
        a, b, la, lb = (nx * 2, ny // 2, w / nx / 2, d / ny * 2) if head else (nx, ny, w / nx, d / ny)
        i, j = np.meshgrid(np.arange(a), np.arange(b), indexing="ij")
        keep = np.ones(i.shape, bool)
        if k < nz - 3:
            keep = (i == 0) | (i == a - 1) | (j == 0) | (j == b - 1)
        u, v = (i + .5) * la - w / 2, (j + .5) * lb - d / 2
        if k >= nz - 3 and loose:  # courses end in steps
            level = np.sin(u * .9 + ph[0]) + np.sin(v * 1.3 + ph[1]) + .5 * np.sin(u * 2.7 + v * 2)
            keep &= level > (-9 if k == nz - 3 else -1.2 if k == nz - 2 else .35)
        keep &= r.random(i.shape) > (.004 if k < nz - 2 else .03)
        u, v = u[keep] + r.normal(0, .006, keep.sum()), v[keep] + r.normal(0, .006, keep.sum())
        P.append(np.stack([u, v, np.full(len(u), (k + .5) * T)], 1)), Y.append(np.full(len(u), pi / 2 if head else 0) + r.normal(0, .02, len(u)))
    P, Y = np.concatenate(P), np.concatenate(Y)
    c, s = cos(yaw), sin(yaw)
    pos = np.stack([x + c * P[:, 0] - s * P[:, 1], y + s * P[:, 0] + c * P[:, 1], z + P[:, 2]], 1)
    shade = np.clip(r.normal(1, .16, len(P)), .55, 1.5)[:, None] * np.where(r.random((len(P), 1)) < .07, .55, 1)
    out.add(pos, Y + yaw, BRICK, np.asarray(colour) * shade)
    out.add([[x, y, z + (nz - 3.5) * T / 2]], yaw, (w - .06, d - .06, (nz - 3.5) * T), np.asarray(colour) * .3)


def hack(rows, courses, length, r):
    """A piece of drying row: green bricks on edge in an open lattice."""
    out = Bricks()
    for q in range(rows):
        y0 = (q - (rows - 1) / 2) * .52
        n = round(length / .118)
        for k in range(courses):
            i = np.arange(n)
            keep = r.random(n) > (.02 if k < courses - 1 else .30)
            x = (i[keep] + .5) * length / n - length / 2
            m = len(x)
            pos = np.stack([x + r.normal(0, .008, m), y0 + .02 * np.sin(x * 3 + q) + r.normal(0, .008, m), np.full(m, (k + .5) * .114)], 1)
            out.add(pos, pi / 2 + np.where((i[keep] + k) % 2, .38, -.38) + r.normal(0, .06, m), (.229, .074, .112), np.clip(r.normal(1, .11, m), .7, 1.35)[:, None] * np.ones(3))
    return out.arrays()


def ring(points, closed=True):
    d = np.roll(points, -1, 0) - np.roll(points, 1, 0)
    d[np.hypot(d[:, 0], d[:, 1]) < 1e-6] = [1, 0]
    return np.stack([d[:, 1], -d[:, 0]], 1) / np.hypot(d[:, 0], d[:, 1])[:, None]


def cloth(w, d, h, r, n=14):
    """Plastic sheet thrown over a long stack."""
    m = max(6, int(w / .35))
    x, t = np.meshgrid(np.linspace(-w / 2, w / 2, m), np.linspace(-1, 1, n), indexing="ij")
    y = np.sign(t) * np.minimum(abs(t) * 1.55, 1) * d / 2 + r.normal(0, .03, t.shape)
    z = h * (1 - np.clip((abs(t) - .62) / .38, 0, 1) ** 1.3) + .05 * np.sin(x * 4 + r.random() * 6) + r.normal(0, .025, t.shape)
    f = [[i * n + j, (i + 1) * n + j, (i + 1) * n + j + 1, i * n + j + 1] for i in range(m - 1) for j in range(n - 1)]
    return np.stack([x, y, np.maximum(z, .02)], -1).reshape(-1, 3), np.array(f)


def _tube(p, r0, r1, seg=7):
    p = np.asarray(p, float)
    a = np.arange(seg) / seg * 2 * pi
    rad = np.linspace(r0, r1, len(p))
    v = np.concatenate([np.stack([q[0] + np.cos(a) * k, q[1] + np.sin(a) * k, np.full(seg, q[2])], 1) for q, k in zip(p, rad)])
    f = [[i * seg + j, i * seg + (j + 1) % seg, (i + 1) * seg + (j + 1) % seg, (i + 1) * seg + j] for i in range(len(p) - 1) for j in range(seg)]
    return v, np.array(f)


def _leaves(c, size, r, aspect=.5, up=.5):
    """Leaf cards with random turns; normals lean upwards."""
    n = len(c)
    a, b = r.random(n) * 2 * pi, r.normal(0, 1 - up * .5, (n, 2))
    e1 = np.stack([np.cos(a), np.sin(a), b[:, 0] * .6], 1)
    e2 = np.stack([-np.sin(a), np.cos(a), b[:, 1] * .6], 1)
    s = size * r.uniform(.6, 1.35, n)[:, None]
    v = np.stack([c - e1 * s - e2 * s * aspect, c + e1 * s - e2 * s * aspect, c + e1 * s + e2 * s * aspect, c - e1 * s + e2 * s * aspect], 1).reshape(-1, 3)
    return v, np.arange(4 * n).reshape(-1, 4)


def tree(kind, r):
    """Wood and foliage of one tree of about natural size."""
    wood, leaf, n0 = [], [], 0
    if kind == "palm":
        h, b = r.uniform(7, 10), r.normal(0, .8, 2)
        t = np.linspace(0, 1, 7)
        wood = [_tube(np.stack([b[0] * t ** 2, b[1] * t ** 2, h * t], 1), .17, .11)]
        top = np.array([b[0], b[1], h])
        for i in range(20):
            a, el, l = r.random() * 6.283, r.uniform(-.5, 1.1), r.uniform(2.1, 3.0)
            s = np.linspace(.08, 1, 26)
            x, z = l * s * cos(el * .7), l * (s * sin(el) - .62 * s ** 2)
            mid = np.stack([np.cos(a) * x, np.sin(a) * x, z], 1) + top
            for side in (-1, 1):
                w = .46 * np.sin(pi * np.clip(s * .93 + .05, 0, 1)) ** .6
                tip = mid + np.stack([-np.sin(a) * side * w + np.cos(a) * w * .5, np.cos(a) * side * w + np.sin(a) * w * .5, -.45 * w], 1)
                e = np.array([cos(a), sin(a), 0]) * .035
                leaf.append(np.stack([mid - e, mid + e, tip + e * .3, tip - e * .3], 1).reshape(-1, 3))
        v = np.concatenate(leaf)
        return _join(wood), (v, np.arange(len(v)).reshape(-1, 4))
    if kind == "tall":
        h = r.uniform(11, 14)
        wood.append(_tube([[0, 0, 0], [0, 0, h * .5], [.1, .05, h * .95]], .15, .03))
        t = r.beta(1.6, 1.5, 230)
        c = np.stack([np.zeros(230), np.zeros(230), h * (.22 + .78 * t)], 1)
        a, q = r.random(230) * 6.283, (1.45 * (1 - t) ** .6 + .3) * r.uniform(.3, 1, 230)
        c[:, 0], c[:, 1] = np.cos(a) * q, np.sin(a) * q
        k, spread, size = 26, .34, .13
    else:
        h, w = r.uniform(5.5, 7.5), r.uniform(2.6, 3.6)
        fork = np.array([*r.normal(0, .15, 2), h * .3])
        wood.append(_tube([[0, 0, -.2], fork], .24, .17))
        c = []
        for i in range(9):
            a = i / 9 * 6.283 + r.uniform(-.4, .4)
            tip = np.array([cos(a) * w * r.uniform(.35, .8), sin(a) * w * r.uniform(.35, .8), h * r.uniform(.5, .86)]) if i < 8 else np.array([0, 0, h * .9])
            wood.append(_tube([fork, (fork + tip) / 2 + r.normal(0, .15, 3), tip], .10, .03, 6))
            m = r.integers(22, 40)
            d = r.normal(0, 1, (m, 3))
            c.append(tip + d / np.linalg.norm(d, axis=1)[:, None] * (r.random((m, 1)) ** .4) * w * .46 * [1, 1, .74])
        c = np.concatenate(c)
        k, spread, size = 34, .30, .125
    pts = np.repeat(c, k, 0) + r.normal(0, spread, (len(c) * k, 3)) * [1, 1, .7]
    return _join(wood), _leaves(pts, size, r)


def _join(parts):
    v, f, n = [], [], 0
    for a, b in parts:
        v.append(a), f.append(b + n)
        n += len(a)
    return np.concatenate(v), np.concatenate(f)


def tuft(r, tall=.45, blades=46, wide=.22):
    a, q = r.random(blades) * 6.283, r.random(blades) ** .5 * wide
    base = np.stack([np.cos(a) * q, np.sin(a) * q, np.zeros(blades)], 1)
    lean = r.normal(0, .32, (blades, 2)) + base[:, :2] * 1.4
    h = tall * r.uniform(.5, 1.15, blades)
    side = np.stack([-np.sin(a * 3), np.cos(a * 3), np.zeros(blades)], 1) * .009
    mid = base + np.stack([lean[:, 0] * h * .4, lean[:, 1] * h * .4, h * .62], 1)
    top = base + np.stack([lean[:, 0] * h * 1.1, lean[:, 1] * h * 1.1, h * .95], 1)
    v = np.stack([base - side, base + side, mid + side, mid - side, top], 1).reshape(-1, 3)
    i = np.arange(blades)[:, None] * 5
    return v, np.concatenate([i + [[0, 1, 2, 3]], i + [[3, 2, 4, 4]]])


def crop(kind, tall, size, r):
    """A square of standing plants, `size` m wide, in drilled rows."""
    n, wide, gap = dict(cane=(420, .035, 1.0), jute=(420, .03, .3), mustard=(420, .022, .3), rice=(420, .016, .2), paddy=(200, .014, .2), young=(260, .012, .2), stubble=(260, .010, .2), fallow=(90, .014, .4)).get(kind, (430, .014, .2))
    x = r.uniform(-.5, .5, n) * size
    y = (np.round(r.uniform(-.5, .5, n) * size / gap) * gap) + r.normal(0, .03 if gap < .5 else .16, n)
    h = tall * np.clip(r.normal(.9, .2, n), .3, 1.4)
    a, l = r.random(n) * 6.283, r.normal(.35, .22, n) * (1.0 if kind != "stubble" else .3)
    d, s = np.stack([np.cos(a), np.sin(a)], 1), np.stack([-np.sin(a), np.cos(a), np.zeros(n)], 1) * wide
    b = np.stack([x, y, np.zeros(n)], 1)
    m = b + np.column_stack([d * (l * h * .35)[:, None], h * .68])
    t = b + np.column_stack([d * (l * h * 1.25)[:, None], h * (1 - .28 * abs(l))])
    v = np.stack([b - s * .7, b + s * .7, m + s, m - s, t], 1).reshape(-1, 3)
    i = np.arange(n)[:, None] * 5
    return v, np.concatenate([i + [[0, 1, 2, 3]], i + [[3, 2, 4, 4]]])


def _cylinder(c, r, l, axis, n=12):
    a = np.arange(n) / n * 2 * pi
    e = np.stack([np.cos(a) * r, np.zeros(n), np.sin(a) * r], 1) if axis == "y" else np.stack([np.cos(a) * r, np.sin(a) * r, np.zeros(n)], 1)
    k = np.array([0, l / 2, 0]) if axis == "y" else np.array([0, 0, l / 2])
    v = np.concatenate([e - k, e + k, [-k, k]]) + c
    j = (np.arange(n) + 1) % n
    i = np.arange(n)
    return v, np.concatenate([np.stack([i, j, j + n, i + n], 1), np.stack([j, i, np.full(n, 2 * n), np.full(n, 2 * n)], 1), np.stack([i + n, j + n, np.full(n, 2 * n + 1), np.full(n, 2 * n + 1)], 1)])


def assemble(parts):
    """parts: (vertices, faces, colour); one mesh with colours."""
    v, f, c, n = [], [], [], 0
    for a, b, col in parts:
        v.append(a), f.append(b + n), c.append(np.broadcast_to(np.asarray(col, np.float32), (len(a), 3)))
        n += len(a)
    return np.concatenate(v), np.concatenate(f), np.concatenate(c)


def _box(c, d, col):
    v = _C * np.asarray(d) + np.asarray(c)
    return v, _F.copy(), col


def person(r):
    cloth, legs = [(.45, .43, .38), (.30, .05, .05), (.06, .11, .28), (.42, .28, .06), (.07, .18, .09), (.30, .12, .26), (.52, .50, .46)][r.integers(7)], [(.06, .06, .07), (.22, .18, .13), (.10, .08, .16), (.40, .38, .34)][r.integers(4)]
    sway, skin = r.uniform(.08, .2), (.11, .062, .040)
    parts = [(*_cylinder([sway * k, .09 * k, .42], .075, .84, "z", 7), legs) for k in (-1, 1)]
    parts += [(*_cylinder([0, 0, 1.12], .165, .62, "z", 9), cloth), (*_cylinder([0, 0, 1.52], .10, .23, "z", 8), skin), (*_cylinder([0, 0, 1.64], .115, .08, "z", 8), [(.4, .38, .33), (.25, .05, .04), (.02, .02, .02)][r.integers(3)])]
    parts += [(*_cylinder([.12 * k, .22 * k, 1.08], .045, .60, "z", 6), skin) for k in (-1, 1)]
    if r.random() < .3:
        parts.append(_box([0, 0, 1.80], [.48, .24, .24], (.24, .10, .06)))
    return assemble(parts)


def vehicle(kind, load, r, soil):
    paint = [(.36, .03, .02), (.03, .08, .30), (.05, .20, .07), (.42, .30, .04), (.38, .36, .32)][r.integers(5)]
    tyre, steel = (.018, .017, .017), (.16, .15, .14)
    wheel = lambda x, y, q, w=.24: (*_cylinder([x, y, q], q, w, "y", 14), tyre)
    if kind == "truck":
        p = [_box([2.55, 0, 1.55], [1.5, 2.15, 1.7], paint), _box([3.3, 0, 1.85], [.06, 1.8, .62], (.02, .025, .03)), _box([2.5, 0, 2.55], [1.3, 1.9, .35], scale3(paint, 1.3)), _box([-.9, 0, 1.12], [5.2, 2.2, .16], steel)]
        p += [_box([-.9, 1.08 * k, 1.62], [5.2, .06, .85], paint) for k in (-1, 1)] + [_box([-3.5, 0, 1.62], [.06, 2.2, .85], paint), _box([1.7, 0, 1.75], [.06, 2.2, 1.1], paint)]
        p += [wheel(x, 1.0 * k, .48) for x in (2.4, -1.9, -2.95) for k in (-1, 1)]
        bed = (-.9, 1.24, 5.0, 2.05)
    else:
        p = [_box([3.1, 0, 1.0], [1.7, .75, .75], paint), _box([2.1, 0, 1.1], [.7, 1.1, .5], paint), _box([1.95, 0, 1.55], [.12, .5, .6], (.03, .03, .03)), (*_cylinder([3.4, .28, 1.7], .035, .8, "z", 6), steel), _box([.9, 0, .7], [1.4, .1, .1], steel)]
        p += [wheel(2.0, .75 * k, .72, .34) for k in (-1, 1)] + [wheel(3.65, .62 * k, .40, .2) for k in (-1, 1)]
        p += [_box([-1.6, 0, .98], [3.7, 1.95, .12], steel)] + [_box([-1.6, .96 * k, 1.28], [3.7, .05, .55], paint) for k in (-1, 1)] + [_box([-3.43, 0, 1.28], [.05, 1.95, .55], paint)] + [wheel(-1.9, .9 * k, .46) for k in (-1, 1)]
        bed = (-1.6, 1.06, 3.5, 1.8)
    if load != "none":
        x, z, l, w = bed
        b, col = Bricks(), np.array(soil["fired"] if load == "fired" else soil["green"])
        nx, ny, nz = int(l / .235), int(w / .118), int(r.integers(5, 11))
        i, j, k = (q.ravel() for q in np.meshgrid(np.arange(nx), np.arange(ny), np.arange(nz), indexing="ij"))
        on = ((k == nz - 1) & (r.random(len(k)) < .75)) | (k == nz - 2) | (i == 0) | (i == nx - 1) | (j == 0) | (j == ny - 1)
        b.add(np.column_stack([x + (i[on] - (nx - 1) / 2) * .235, (j[on] - (ny - 1) / 2) * .118, z + (k[on] + .5) * .078]), r.normal(0, .03, on.sum()), BRICK, col * np.clip(r.normal(1, .17, on.sum()), .5, 1.5)[:, None])
        p.append(b.arrays())
    return assemble(p)


def scale3(a, k):
    return tuple(min(1, x * k) for x in a)
