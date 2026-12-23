"""Ground of a plan as two rasters: linear reflectance and height in metres.

Row 0 is the northern edge. Every outline is bent by small smooth displacements before it
is used, so no edge in the picture is a drawn straight line.
"""
from math import cos, sin

import cv2
import numpy as np

import regions as R

F32 = np.float32


def fbm(shape, step, metres, octaves, rng, gain=.55):
    """Layered smooth noise with unit spread; the largest features are `metres` wide."""
    h, w = shape
    out, amp, tot = np.zeros(shape, F32), 1.0, 0
    for _ in range(octaves):
        k = max(metres / step, 1.0)
        g = rng.standard_normal((int(h / k) + 4, int(w / k) + 4)).astype(F32)
        a, b = rng.random(2)
        M = np.float32([[k, 0, -(1 + a) * k], [0, k, -(1 + b) * k]])
        out += amp * cv2.warpAffine(g, M, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REFLECT)
        tot += amp * amp * .5
        amp *= gain
        metres /= 2.1
        if metres < step * .8:
            break
    return out / tot ** .5


def smooth(e0, e1, x):
    t = np.clip((x - e0) / (e1 - e0), 0, 1)
    return t * t * (3 - 2 * t)


class Ground:
    def __init__(self, plan, cx, cy, side, n, seed=0):
        self.p, self.cx, self.cy, self.side, self.n, self.step = plan, cx, cy, side, n, side / n
        self.rng = np.random.default_rng([plan.seed, seed, int(side)])
        s = self.step
        self.gx, self.gy = np.meshgrid(np.arange(n, dtype=F32), np.arange(n, dtype=F32))
        # Bends: broad wander, and fraying at the scale of a spade
        self.bx = (fbm((n, n), s, 14, 3, self.rng) * .55 + fbm((n, n), s, 1.6, 3, self.rng) * .16) / s
        self.by = (fbm((n, n), s, 14, 3, self.rng) * .55 + fbm((n, n), s, 1.6, 3, self.rng) * .16) / s
        self.big, self.mid, self.fine = fbm((n, n), s, 60, 5, self.rng), fbm((n, n), s, 9, 5, self.rng), fbm((n, n), s, 1.3, 4, self.rng)
        self.A = np.zeros((n, n, 3), F32)
        self.Z = np.zeros((n, n), F32)
        self.fields(), self.hamlets(), self.roads(), self.works(), self.earth(), self.tracks(), self.water(), self.finish()

    # ---- drawing helpers ---------------------------------------------------
    def px(self, pts):
        p = np.asarray(pts, float)
        return np.stack([(p[:, 0] - self.cx + self.side / 2) / self.step, (self.cy + self.side / 2 - p[:, 1]) / self.step], 1)

    def box(self, pts, m):
        q = self.px(pts)
        k = m / self.step + 3
        x0, y0 = np.floor(q.min(0) - k).astype(int)
        x1, y1 = np.ceil(q.max(0) + k).astype(int)
        x0, y0, x1, y1 = max(x0, 0), max(y0, 0), min(x1, self.n), min(y1, self.n)
        return None if x1 - x0 < 2 or y1 - y0 < 2 else (slice(int(y0), int(y1)), slice(int(x0), int(x1)))

    def bend(self, m, w, k=1.0):
        return cv2.remap(m, (self.gx[w] - w[1].start + self.bx[w] * k).astype(F32), (self.gy[w] - w[0].start + self.by[w] * k).astype(F32), cv2.INTER_LINEAR)

    def fill(self, pts, pad=3.0, k=1.0):
        """Window and coverage (0 to 1) of a polygon with frayed edges."""
        w = self.box(pts, pad)
        if w is None:
            return None, None
        m = np.zeros((w[0].stop - w[0].start, w[1].stop - w[1].start), np.uint8)
        q = np.round((self.px(pts) - [w[1].start, w[0].start]) * 16).astype(np.int32)
        cv2.fillPoly(m, [q], 255, cv2.LINE_AA, 4)
        return w, self.bend(m.astype(F32) / 255, w, k)

    def stroke(self, pts, width, pad=2.0, k=1.0):
        w = self.box(pts, pad + width)
        if w is None:
            return None, None
        m = np.zeros((w[0].stop - w[0].start, w[1].stop - w[1].start), np.uint8)
        q = np.round((self.px(pts) - [w[1].start, w[0].start]) * 16).astype(np.int32)
        cv2.polylines(m, [q], False, 255, max(1, round(width / self.step)), cv2.LINE_AA, 4)
        a = m.astype(F32) / 255 * min(1, width / self.step)
        return w, self.bend(a, w, k)

    def depth(self, m):
        """Distance inside the edge of a mask, m."""
        return cv2.distanceTransform((m > .5).astype(np.uint8), cv2.DIST_L2, 5) * F32(self.step)

    def paint(self, w, a, colour):
        c = np.asarray(colour, F32)
        self.A[w] += (c - self.A[w]) * a[..., None]

    # ---- layers --------------------------------------------------------------
    def fields(self):
        p, n, soil = self.p, self.n, self.p.soil
        idx = np.zeros((n, n), np.int32)
        for i, q in enumerate(p.parcels):
            cv2.fillPoly(idx, [np.round(self.px(q["poly"]) * 16).astype(np.int32)], i + 1, cv2.LINE_8, 4)
        # Neighbours differ, so the parcel map shows its own borders
        idx = cv2.remap(idx.astype(F32), self.gx + self.bx * .7, self.gy + self.by * .7, cv2.INTER_NEAREST).astype(np.int32)
        edge = np.zeros((n, n), np.uint8)
        edge[:, 1:] |= idx[:, 1:] != idx[:, :-1]
        edge[1:] |= idx[1:] != idx[:-1]
        away = cv2.distanceTransform(1 - edge, cv2.DIST_L2, 5) * F32(self.step)

        P, C = p.parcels, R.CROPS
        tab = lambda f: np.array([f(P[0])] + [f(q) for q in P], F32)
        leaf, cover, wet = tab(lambda q: C[q["crop"]][0]), tab(lambda q: C[q["crop"]][1] * q["cover"]), tab(lambda q: C[q["crop"]][2])
        rows, patch, tall = tab(lambda q: C[q["crop"]][3]), tab(lambda q: C[q["crop"]][4]), tab(lambda q: C[q["crop"]][5])
        tone, warm, ang = tab(lambda q: q["tone"]), tab(lambda q: q["warm"]), tab(lambda q: q["dir"])
        x = (self.gx + self.bx * .25) * self.step - self.side / 2 + self.cx
        y = self.cy + self.side / 2 - (self.gy + self.by * .25) * self.step
        across, along = -np.sin(ang)[idx] * x + np.cos(ang)[idx] * y, np.cos(ang)[idx] * x + np.sin(ang)[idx] * y
        # Uneven growth: broad patches, streaks along the direction of work, thin clumps
        streak = cv2.remap(fbm((1024, 1024), .25, 5, 4, self.rng), (along / 6 / .25) % 1023, (across * 1.0 / .25) % 1023, cv2.INTER_LINEAR)
        uneven = (.62 * self.big + .20 * self.mid + .30 * streak + .16 * self.fine) * patch[idx]
        cov = np.clip(cover[idx] * (1 + uneven * .8), 0, 1)
        rw = np.maximum(rows[idx], .1)
        line = np.where(rows[idx] > 0, .5 + .5 * np.sin(across / rw * 6.2832 + self.fine * .4), .5).astype(F32)
        fade = np.clip(rw / (3 * self.step) - .7, 0, 1) * (rows[idx] > 0)
        cov = np.clip(cov * (1 - .45 * fade * (1 - line)), 0, 1)
        wetness = np.clip(wet[idx] * (1 + .35 * self.big), 0, 1.6)[..., None]
        bare = np.asarray(soil["field"], F32) * np.clip(1 - wetness, 0, 1) + np.asarray(soil["wet"], F32) * np.clip(wetness, 0, 1)
        flood = np.clip(wetness - 1, 0, .6) / .6
        bare = bare * (1 - flood * .7) + np.asarray(soil["water"], F32) * flood * .7
        bare = bare * (1 + .05 * self.mid[..., None] + .07 * self.fine[..., None])
        A = bare + (leaf[idx] * (1 + .30 * uneven + .16 * self.fine)[..., None] - bare) * cov[..., None]
        A *= tone[idx][..., None] * np.stack([1 + warm[idx], np.ones_like(tone[idx]), 1 - warm[idx]], -1)
        # Grassy bunds with a trodden crest
        b = p.field["bund"]
        w = np.clip(b * (1 + .5 * self.mid), .2, 3)
        bund = 1 - smooth(w * .35, w, away)
        grass = np.array([.075, .092, .036], F32) if p.season != "monsoon" else np.array([.050, .085, .026], F32)
        crest = np.asarray(soil["field"], F32) * .95
        mixb = np.clip(.55 + .5 * self.fine + .4 * self.mid, 0, 1)[..., None]
        A += ((grass * mixb + crest * (1 - mixb)) - A) * (bund * .85)[..., None]
        self.A[:] = np.maximum(A, .004)
        clump = np.clip(1 + .35 * self.fine, .3, 2)
        self.Z += tall[idx] * cov * (1 - bund) * clump * .8 + .16 * bund + self.big * .06 + self.mid * .03
        self.crop = np.where(away > w * .8, idx, 0).astype(np.int32)  # parcel number where plants stand

    def hamlets(self):
        soil = self.p.soil
        for h in self.p.hamlets:
            w, m = self.fill(h["poly"], 12)
            if w is None:
                continue
            m = smooth(.0, 1, cv2.GaussianBlur(m, (0, 0), 3 / self.step) + .28 * self.mid[w] * (m > 0)) * 0.95
            green = np.clip(h["shade"] * .55 + .45 * self.mid[w], 0, 1)[..., None]
            c = np.asarray(soil["yard"], F32) * .72 * (1 - green) + np.array([.055, .070, .030], F32) * green
            self.paint(w, np.clip(m, 0, 1), c * (1 + .2 * self.fine[w])[..., None])
            self.Z[w] *= 1 - m
            self.crop[w][m > .3] = 0

    def roads(self):
        soil = self.p.soil
        for q in self.p.roads:
            w, m = self.stroke(q["pts"], q["width"] + 5, 5)
            if w is None:
                continue
            self.paint(w, np.clip(m * (.75 + .3 * self.mid[w]), 0, 1), np.asarray(soil["yard"], F32) * (.62 + .10 * self.fine[w])[..., None])
            self.Z[w] = self.Z[w] * (1 - m) + .22 * m
            self.crop[w][m > .2] = 0
            w, m = self.stroke(q["pts"], q["width"], 5, .35)
            col = np.array([.135, .128, .120], F32) if q["paved"] else np.asarray(soil["yard"], F32) * .98
            self.paint(w, np.clip(m * (1 + .1 * self.fine[w]), 0, 1), col * (1 + .07 * self.mid[w] + .05 * self.fine[w])[..., None])
            if not q["paved"]:
                self.ruts(q["pts"], q["width"] * .5, 14)

    def ruts(self, pts, spread, passes):
        """Wheel tracks: many pairs of thin, slightly different lines."""
        r, soil = self.rng, self.p.soil
        p = np.asarray(pts, float)
        d = np.gradient(p, axis=0)
        nrm = np.stack([-d[:, 1], d[:, 0]], 1) / (np.hypot(d[:, 0], d[:, 1])[:, None] + 1e-6)
        w = self.box(p, spread + 3)
        if w is None or self.step > .5:
            return
        dark, pale = (np.zeros((w[0].stop - w[0].start, w[1].stop - w[1].start), F32) for _ in range(2))
        for _ in range(passes):
            o = r.normal(0, spread * .55) + np.cumsum(r.normal(0, .12, len(p)))
            t = np.zeros(dark.shape, np.uint8)
            for s in (-.8, .8):
                q = np.round((self.px(p + nrm * (o + s)[:, None]) - [w[1].start, w[0].start]) * 16).astype(np.int32)
                cv2.polylines(t, [q], False, 255, max(1, round(r.uniform(.16, .36) / self.step)), cv2.LINE_AA, 4)
            (dark if r.random() < .55 else pale)[:] += t.astype(F32) / 255 * r.uniform(.12, .34)
        dark, pale = self.bend(np.clip(dark, 0, .75), w, .5), self.bend(np.clip(pale, 0, .7), w, .5)
        self.A[w] *= (1 - .42 * dark + .22 * pale)[..., None]
        self.Z[w] -= .05 * dark

    def works(self):
        p, soil = self.p, self.p.soil
        yard, dust, grass = (np.asarray(c, F32) for c in (soil["yard"], soil["dust"], (.060, .080, .030)))
        weeds = .55 if p.rain else .12
        # Worn land between the yards of one works
        for q in p.works:
            hull = cv2.convexHull(np.concatenate(q["occupied"]).astype(F32))[:, 0]
            w, m = self.fill(hull, 14)
            if w is None:
                continue
            soft = np.clip(cv2.GaussianBlur(m, (0, 0), 2.5 / self.step) + .25 * self.mid[w] - .1, 0, 1) * (m > .02)
            rough = np.clip(.30 + .40 * self.mid[w] + .2 * self.big[w] + weeds, 0, 1)[..., None]
            self.paint(w, np.clip(soft, 0, 1) * .92, (yard * .72 * (1 - rough) + grass * 1.25 * rough) * (1 + .16 * self.fine[w])[..., None])
            clear = np.clip(cv2.GaussianBlur(m, (0, 0), 1.2 / self.step) * 3, 0, 1)
            self.Z[w] = self.Z[w] * (1 - clear) + clear * (.05 * self.mid[w] + .03 * self.fine[w])
            self.crop[w][clear > .3] = 0
        for q in p.pads:
            w, m = self.fill(q["poly"], 3)
            if w is None:
                continue
            blot = 1 + .09 * self.big[w] + .05 * self.mid[w] + .09 * self.fine[w]
            self.paint(w, m * .97, yard * (q["tone"] * blot)[..., None])
            if p.rain:
                self.paint(w, m * np.clip(.3 + .8 * self.mid[w] + .3 * self.fine[w], 0, .9), grass)
            rim = m * (1 - smooth(.4, 1.5, self.depth(m)))
            self.paint(w, rim * .5, grass * (1.1 + .4 * self.fine[w])[..., None])
            self.Z[w] = self.Z[w] * (1 - m) + m * .02 * self.mid[w] + rim * .12
        for q in p.aprons:
            w, m = self.fill(q["poly"], 26)
            if w is None:
                continue
            # Dust fades outwards in tongues; paler where it is trodden
            reach = cv2.GaussianBlur(m, (0, 0), 6.5 / self.step)
            a = np.clip(smooth(.06, .80, reach + .10 * self.big[w] * (reach > .01) + .06 * self.mid[w] + .035 * self.fine[w]), 0, 1)
            pale = np.clip(.38 + .15 * self.big[w] + .07 * self.mid[w] + .05 * self.fine[w], 0, .85)[..., None]
            c = dust * (1 - pale) + (yard * .35 + dust * .75) * pale
            speck = np.clip(1 + .05 * self.mid[w] + .07 * self.fine[w], .45, 1.7)[..., None]
            self.paint(w, a, c * speck)
            if p.rain:
                self.paint(w, a * np.clip(-.1 + .7 * self.mid[w] + .3 * self.fine[w], 0, .8), grass)
            self.Z[w] = self.Z[w] * (1 - a) + a * (.05 * self.mid[w] + .035 * self.fine[w])
        for q in p.stains:
            pts = np.array([[q["x"] - q["r"], q["y"] - q["r"]], [q["x"] + q["r"], q["y"] + q["r"]]])
            w = self.box(pts, 3)
            if w is None:
                continue
            d = np.hypot((self.gx[w] - self.px([[q["x"], q["y"]]])[0, 0]), (self.gy[w] - self.px([[q["x"], q["y"]]])[0, 1])) * self.step / q["r"]
            self.paint(w, np.clip((1 - d) * 1.4 + .30 * self.mid[w] + .2 * self.fine[w] - .1, 0, 1) * q["a"] * (d < 1.3), q["colour"])
        # Ground below drying bricks is damp and littered with clay crumbs
        for q in p.strips:
            w, m = self.stroke(np.stack([q["a"], q["b"]]), q["width"] + .5, 1)
            if w is not None:
                live = q["live"]
                self.paint(w, np.clip(m * (.55 if live else .35) * (1 + .5 * self.mid[w]), 0, 1), np.asarray(soil["green"], F32) * (.95 if live else 1.15))

    def earth(self):
        for q in self.p.mounds:
            e = max(q["rx"], q["ry"]) * 1.35
            w = self.box(np.array([[q["x"] - e, q["y"] - e], [q["x"] + e, q["y"] + e]]), 1)
            if w is None:
                continue
            c = self.px([[q["x"], q["y"]]])[0]
            dx, dy = (self.gx[w] - c[0]) * self.step, -(self.gy[w] - c[1]) * self.step
            u, v = (cos(q["yaw"]) * dx + sin(q["yaw"]) * dy) / q["rx"], (-sin(q["yaw"]) * dx + cos(q["yaw"]) * dy) / q["ry"]
            d, a = np.hypot(u, v), np.arctan2(v, u)
            d = d * (1 + .13 * self.mid[w] + .05 * self.fine[w])
            r = np.random.default_rng(q["seed"])
            # Rain cuts gullies that run down the slope
            ph = r.random(4) * 6.28
            g = (np.abs(np.sin(a * 5.5 + ph[0] + d * 1.3 + .35 * self.mid[w])) ** .5 + .6 * np.abs(np.sin(a * 12.5 + ph[1] - d * 2 + .5 * self.mid[w])) ** .5) / 1.6
            z = q["h"] * np.clip(1 - d, 0, 1) ** .85 * (1 - .34 * q["gully"] * (1 - g) * smooth(.15, .6, d))
            z += (.10 * self.fine[w] + .16 * self.mid[w]) * np.clip((1 - d) * 4, 0, 1) * min(1, q["h"])
            z = np.maximum(z, 0)
            self.Z[w] = np.maximum(self.Z[w], z)
            self.crop[w][d < 1.2] = 0
            m = smooth(1.12, .92, d)
            col = np.asarray(q["colour"], F32) * (.80 + .22 * g + .10 * self.fine[w] + .06 * self.mid[w])[..., None]
            self.paint(w, m, col)
        soil = self.p.soil
        for q in self.p.pits:
            w, m = self.fill(q["poly"], 4)
            if w is None:
                continue
            d = self.depth(m)
            # Cut in benches with ragged faces
            bench = np.clip(d * (1 + .3 * self.mid[w]), 0, 9)
            z = -q["depth"] * (.55 * smooth(.0, .7, bench) + .45 * smooth(3.5, 4.4, bench + .8 * self.mid[w])) + .10 * self.mid[w] * m + .06 * self.fine[w] * m
            self.Z[w] = self.Z[w] * (1 - m) + z * m
            self.crop[w][m > .1] = 0
            damp = np.clip(.35 + .45 * smooth(3, 5, bench) + .3 * self.big[w], 0, 1)[..., None]
            self.paint(w, m, (np.asarray(soil["yard"], F32) * .85 * (1 - damp) + np.asarray(soil["wet"], F32) * damp) * (1 + .14 * self.fine[w])[..., None])

    def tracks(self):
        soil = self.p.soil
        for q in self.p.tracks:
            w, m = self.stroke(q["pts"], q["width"], 4)
            if w is None:
                continue
            m = np.clip(m * (.62 + .25 * self.mid[w]), 0, 1)
            self.paint(w, m * .55, np.asarray(soil["yard"], F32) * 1.04)
            self.Z[w] *= 1 - m * .8
            self.crop[w][m > .25] = 0
            self.ruts(q["pts"], q["width"] * .42, q["passes"])

    def water(self):
        """Basins only; the water itself is a surface in the world."""
        soil = self.p.soil
        for q in self.p.ponds:
            w, m = self.fill(q["poly"], 6)
            if w is None:
                continue
            d = self.depth(m)
            lip = np.clip(cv2.GaussianBlur(m, (0, 0), 1.6 / self.step) * 2, 0, 1) * (1 - m)
            self.Z[w] = self.Z[w] * (1 - m) + m * (-1.3 * smooth(0, 2.6, d) - .2) + lip * .35
            self.crop[w][(m > .1) | (lip > .2)] = 0
            self.paint(w, np.clip(lip, 0, 1) * .7, (np.asarray(soil["field"], F32) * .75) * (1 + .3 * self.fine[w])[..., None])
            self.paint(w, m, np.asarray(soil["wet"], F32) * .8)

    def finish(self):
        # Hollows gather damp and shade, crests dry out
        s = 1.2 / self.step
        if s > .6:
            c = np.clip((self.Z - cv2.GaussianBlur(self.Z, (0, 0), s)) / .12, -1, 1)
            self.A *= (1 + .13 * c)[..., None]
        self.A *= (1 + .05 * self.big + .025 * self.mid + .045 * self.fine)[..., None]
        np.clip(self.A, .004, .9, out=self.A)
        for k in ("gx", "gy", "bx", "by", "big", "mid", "fine"):  # no longer needed, and large
            delattr(self, k)

    def height_at(self, x, y):
        q = self.px(np.stack([np.atleast_1d(x), np.atleast_1d(y)], 1)).round().astype(int)
        q = np.clip(q, 0, self.n - 1)
        return self.Z[q[:, 1], q[:, 0]]


def srgb8(a):
    a = np.clip(a, 0, 1)
    return np.round(255 * np.where(a <= .0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - .055)).astype(np.uint8)
