"""Oriented boxes of the kilns in picture coordinates, in the formats of SentinelKilnDB."""
import numpy as np

CLASSES = ("CFCBK", "FCBK", "Zigzag")


def area(p):
    x, y = p[:, 0], p[:, 1]
    return abs(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2


def clip(p, w, h):
    """Part of a polygon inside the picture (Sutherland and Hodgman)."""
    out = [tuple(q) for q in p]
    for axis, limit, sign in ((0, 0, 1), (0, w, -1), (1, 0, 1), (1, h, -1)):
        src, out = out, []
        for i, a in enumerate(src):
            b = src[(i + 1) % len(src)]
            da, db = (a[axis] - limit) * sign, (b[axis] - limit) * sign
            if da >= 0:
                out.append(a)
            if da * db < 0:
                t = da / (da - db)
                out.append(tuple(u + (v - u) * t for u, v in zip(a, b)))
    return np.array(out) if len(out) > 2 else np.zeros((3, 2))


def corners(w, grow=0.0):
    """Ground corners of the outer wall, enlarged by `grow` m on every side."""
    c, s = np.cos(w["yaw"]), np.sin(w["yaw"])
    q = np.array([(-1, 1), (1, 1), (1, -1), (-1, -1)]) * [w["ex"] + grow, w["ey"] + grow]
    return np.column_stack([w["x"] + c * q[:, 0] - s * q[:, 1], w["y"] + s * q[:, 0] + c * q[:, 1]])


def overhead(works, centre, gsd, size, phase=(0, 0), grow=0.0):
    out = []
    for w in works:
        q = corners(w, grow)
        p = np.column_stack([(q[:, 0] - centre[0]) / gsd + size / 2 - phase[0], (centre[1] - q[:, 1]) / gsd + size / 2 - phase[1]])
        share = area(clip(p, size, size)) / area(p)
        if share > .1:
            out.append(dict(cls=w["cls"], box=p, inside=round(float(share), 3)))
    return out


def yolo(boxes, w, h):
    return "\n".join(" ".join([str(CLASSES.index(b["cls"]))] + [f"{v:.6f}" for v in (b["box"] / [w, h]).ravel()]) for b in boxes)


def dota(boxes):
    return "\n".join(" ".join([f"{v:.2f}" for v in b["box"].ravel()] + [b["cls"], str(int(b["inside"] < .5))]) for b in boxes)
