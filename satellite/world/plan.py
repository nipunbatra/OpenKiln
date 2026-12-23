"""Plan of one place: works, drying yards, fields, water, houses, trees.

Nothing here draws. Every factor takes its own region and its own random streams, so the
same place can be repeated with one factor changed. Axes: x east, y north, metres.
"""
import zlib
from math import atan2, cos, hypot, pi, sin

import numpy as np

import regions as R

FACTORS = ("kiln", "yard", "soil", "fields", "clutter", "calendar")
CLASS = dict(fcbtk="FCBK", ndzz="Zigzag", idzz="Zigzag")
WALL, WALK, SLOPE = .6, 1.0, 1.5


def stream(seed, name):
    return np.random.default_rng([seed, zlib.crc32(name.encode())])


def mix(a, b, t):
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def scale(a, k):
    return tuple(x * k for x in a)


def rect(x, y, hx, hy, yaw):
    c, s = cos(yaw), sin(yaw)
    return np.array([[x + c * a * hx - s * b * hy, y + s * a * hx + c * b * hy] for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))])


def blob(x, y, hx, hy, yaw, power, waver, r, n=64):
    """Closed outline between an ellipse (power 2) and a rectangle, with a wavering edge."""
    a = np.arange(n) / n * 2 * pi
    p = r.random(4) * 6.283
    e = (abs(np.cos(a)) ** power + abs(np.sin(a)) ** power) ** (-1 / power)
    k = e * (1 + waver * (.5 * np.sin(2 * a + p[0]) + .35 * np.sin(5 * a + p[1]) + .25 * np.sin(11 * a + p[2]) + .2 * np.sin(23 * a + p[3])))
    u, v, c, s = np.cos(a) * hx * k, np.sin(a) * hy * k, cos(yaw), sin(yaw)
    return np.stack([x + c * u - s * v, y + s * u + c * v], 1)


def inside(poly, x, y):
    x, y = np.asarray(x, float), np.asarray(y, float)
    hit = np.zeros(x.shape, bool)
    a, b = poly, np.roll(poly, 1, 0)
    for (x0, y0), (x1, y1) in zip(a, b):
        if y0 != y1:
            hit ^= ((y0 > y) != (y1 > y)) & (x < (x1 - x0) * (y - y0) / (y1 - y0) + x0)
    return hit


def area(p):
    return abs(np.dot(p[:, 0], np.roll(p[:, 1], -1)) - np.dot(p[:, 1], np.roll(p[:, 0], -1))) / 2


def divide(p, target, irregular, r, out):
    """Cut land across its longer direction until the parcels are small enough."""
    if len(p) < 3 or area(p) < target * (.75 + .9 * r.random() * (.3 + irregular)):
        out.append(p)
        return
    q = np.roll(p, -1, 0)
    d = q - p
    l = np.hypot(d[:, 0], d[:, 1])
    k = int(l.argmax())
    m = p[k] + d[k] * (.5 + (r.random() - .5) * .5 * irregular)
    t = (r.random() - .5) * .7 * irregular
    n = d[k] / l[k]
    n = np.array([cos(t) * n[0] - sin(t) * n[1], sin(t) * n[0] + cos(t) * n[1]])
    s = (p - m) @ n
    one, two = [], []
    for i in range(len(p)):
        a, b = s[i], s[(i + 1) % len(p)]
        (one if a >= 0 else two).append(p[i])
        if a * b < 0:
            x = p[i] + d[i] * a / (a - b)
            one.append(x), two.append(x)
    if len(one) < 3 or len(two) < 3:
        out.append(p)
        return
    divide(np.array(one), target, irregular, r, out)
    divide(np.array(two), target, irregular, r, out)


class Plan:
    """spec: seed, day, factors (region per factor), extent (m), kilns (ids), core (dict from core.ts)."""

    def __init__(self, spec, core):
        self.spec, self.core = spec, core
        f = self.factors = {k: spec["factors"][k] for k in FACTORS}
        self.seed, self.extent, self.day = spec["seed"], spec["extent"], spec["day"]
        self.season = R.season_of(self.day)
        self.rain = self.season == "monsoon"
        soil = dict(R.SOIL[f["soil"]])
        if self.rain:  # damp ground is darker
            for k in ("yard", "field", "dust", "bank", "ash"):
                soil[k] = mix(soil[k], soil["wet"], .4)
        self.soil, self.field, self.clutter, self.yard = soil, R.FIELDS[f["fields"]], R.CLUTTER[f["clutter"]], R.YARD[f["yard"]]
        self.works, self.parcels, self.roads, self.ponds, self.pits, self.mounds, self.stains, self.tracks = [], [], [], [], [], [], [], []
        self.strips, self.stacks, self.huts, self.houses, self.sheds, self.trees, self.pads, self.aprons, self.hamlets, self.people, self.vehicles = ([] for _ in range(11))
        self._works(), self._land(), self._clutter()

    # ---- works -----------------------------------------------------------
    def _works(self):
        r, f, E = stream(self.seed, "kiln"), self.factors, self.extent
        ids = self.spec.get("kilns") or [("ndzz", "idzz")[r.integers(2)] if r.random() < R.ZIGZAG_SHARE[f["kiln"]] else "fcbtk" for _ in range(3)]
        slots = [(0, 0), (.30, .24), (-.27, .30), (.05, -.36)]
        self.lay = r.uniform(-.06, .06) + self.spec.get("turn", 0)
        firing = R.is_firing(f["calendar"], self.day)
        for i, k in enumerate(ids):
            c = self.core["circuits"][k]
            x, y = (slots[i][0] * E + (r.uniform(-20, 20) if i else 0), slots[i][1] * E + (r.uniform(-20, 20) if i else 0))
            yaw = self.lay + (pi / 2 if i % 2 else 0) + r.uniform(-.1, .1)
            w = dict(id=k, cls=CLASS[k], x=x, y=y, yaw=yaw, seed=self.seed * 10 + i, firing=firing, flooded=self.rain,
                     ex=c["halfX"] + WALL + WALK + SLOPE, ey=c["halfY"] + WALL + WALK + SLOPE, front=r.random() * c["length"],
                     cool=c["length"] * (r.uniform(.12, .40) if k == "fcbtk" else r.uniform(.36, .60)), preheat=c["length"] * r.uniform(.10, .22), bare=r.uniform(6, 22))
            # The open ends of the setting lie on the long sides, where bricks are drawn and set
            ring, n = np.array(c["inner"]), len(c["inner"])
            for _ in range(200):
                ends = [ring[int((w["front"] + d) % c["length"] / c["length"] * n) % n] for d in (-w["cool"], -w["cool"] + w["bare"], w["preheat"], w["preheat"] - 5)]
                if all(abs(q[0]) < c["leg"] / 2 - 2 for q in ends):
                    break
                w["front"], w["bare"] = r.random() * c["length"], r.uniform(6, 18)
            self.works.append(w)
            self._yard(w, c)

    def _yard(self, w, c):
        soil, st = self.soil, self.yard
        cy, sy = cos(w["yaw"]), sin(w["yaw"])
        at = lambda u, v: np.array([w["x"] + cy * u - sy * v, w["y"] + sy * u + cy * v])
        ex, ey, yaw = w["ex"], w["ey"], w["yaw"]
        side = lambda poly: np.array([at(*p) for p in poly])

        # Brick dust colours the ground well beyond the walls
        r = stream(w["seed"], "apron")
        ax, ay = ex + r.uniform(14, 21), ey + r.uniform(19, 25)
        w["apron"] = blob(w["x"], w["y"], ax, ay, yaw, 5, .07, r, 96)
        self.aprons.append(dict(poly=w["apron"], seed=w["seed"]))
        ring = [at(cos(a) * (abs(cos(a)) ** 6 + abs(sin(a)) ** 6) ** (-1 / 6) * (ex + 9.5), sin(a) * (abs(cos(a)) ** 6 + abs(sin(a)) ** 6) ** (-1 / 6) * (ey + 9.5)) for a in np.linspace(0, 2 * pi, 61)]
        self.tracks.append(dict(pts=np.array(ring), width=5, passes=26))

        # Ramps and stub walls between the loading bays, round the whole outer wall
        r, L = stream(w["seed"], "teeth"), c["length"]
        n = round(L * 1.12 / r.uniform(9, 11.5))
        w["teeth"] = [((i + r.uniform(-.18, .18)) * L / n % L, r.uniform(3.2, 6.2), r.uniform(1.0, 2.1), r.uniform(.45, 1.0), r.random() < .16) for i in range(n)]

        # Fired stacks along both long sides, and larger lots of finished brick
        r = stream(w["seed"], "stacks")
        busy = []
        for s in (-1, 1):
            u = -ex - 6
            while u < ex + 6:
                a, b = r.uniform(2.6, 9.5), r.uniform(1.8, 4.4)
                if r.random() < (.85 if w["firing"] else .35):
                    v = s * (ey + r.uniform(12.5, 15.5))
                    self._stack(at(u + a / 2, v), a, b, r.uniform(1.2, 2.1), yaw + r.normal(0, .05), r)
                    busy.append((u + a / 2, v, a))
                if r.random() < (.6 if w["firing"] else .25):  # a second row behind
                    self._stack(at(u + a / 2 + r.uniform(-1, 1), s * (ey + r.uniform(17.5, 21))), r.uniform(2.5, 9), r.uniform(1.8, 3.4), r.uniform(.8, 2.0), yaw + r.normal(0, .07), r)
                if r.random() < .34:
                    self._stack(at(u + a / 2, s * (ey + r.uniform(4, 6.5))), r.uniform(2, 5), r.uniform(1.3, 2.4), r.uniform(.8, 1.7), yaw + r.normal(0, .12), r)
                u += a + r.uniform(.6, 4)
        for _ in range(r.integers(1, 4)):
            s, a, b = r.choice([-1, 1]), r.uniform(9, 17), r.uniform(6, 11)
            self._stack(at(s * (ex + 12 + a / 2), r.uniform(-ey, ey)), a, b, r.uniform(1.3, 1.9), yaw + r.normal(0, .04), r, True)

        # People and vehicles where the work is
        r = stream(w["seed"], "people")
        if w["firing"]:
            c0 = np.array([w["x"], w["y"]])
            for _ in range(int(r.integers(24, 46))):
                s = r.choice([-1, 1])
                self.people.append(dict(p=at(r.uniform(-ex, ex), s * (ey + r.uniform(2, 22))), z=0, yaw=r.random() * 6.3, seed=int(r.integers(1e6))))
            for _ in range(5):
                self.people.append(dict(p=at(r.uniform(-.3, .3) * ex, r.uniform(-.1, .1) * ey), z=c["height"], yaw=r.random() * 6.3, seed=int(r.integers(1e6))))
        for _ in range(int(r.integers(3, 7)) if w["firing"] else 1):
            s = r.choice([-1, 1])
            self.vehicles.append(dict(p=at(r.uniform(-ex - 6, ex + 6), s * (ey + r.uniform(8.5, 10.5))), yaw=yaw + (pi if r.random() < .5 else 0) + r.normal(0, .12), kind=("truck", "tractor", "tractor")[r.integers(3)], load=("fired", "none", "green")[r.integers(3)], seed=int(r.integers(1e6))))

        # Coal, ash and broken brick near the kiln
        r = stream(w["seed"], "heaps")
        for kind, col in (("coal", (.018, .017, .017)), ("coal", (.024, .022, .021)), ("ash", scale(soil["ash"], .8)), ("bats", scale(soil["fired"], .8)), ("bats", scale(soil["fired"], .9))):
            s, q = r.choice([-1, 1]), r.uniform(2, 5)
            p = at(r.uniform(-ex, ex), s * (ey + r.uniform(5, 11)))
            self.mounds.append(dict(x=p[0], y=p[1], rx=q * r.uniform(.9, 1.6), ry=q, h=q * .34, yaw=yaw + r.uniform(-.4, .4), colour=col, gully=.12, seed=int(r.integers(1e6))))
            self.stains.append(dict(x=p[0], y=p[1], r=q * 2.6, colour=col, a=.75))

        # Drying yards
        r = stream(w["seed"], "drying")
        reach, blocks = ay + 1.5, []
        if st["style"] == "delta":
            for s in (-1, 1):
                d, x0, x1 = r.uniform(48, 84), -ax - r.uniform(-14, 22), ax + r.uniform(-14, 22)
                cut = r.integers(2, 4)
                depth = np.linspace(reach, reach + d, cut + 1)
                for j in range(cut):
                    split = r.uniform(.3, .7)
                    xm = x0 + (x1 - x0) * split
                    blocks += [(x0 + r.uniform(-4, 4), xm - 1.4, s, depth[j] + 1, depth[j + 1] - 1), (xm + 1.4, x1 + r.uniform(-4, 4), s, depth[j] + 1, depth[j + 1] - 1)]
        else:
            s = r.choice([-1, 1])
            x0 = r.uniform(-ax, -ax * .2)
            for j in range(st["blocks"]):
                d, l = r.uniform(34, 52), r.uniform(48, 80)
                blocks.append((x0, x0 + l, s, reach + 6, reach + 6 + d))
                x0 += l + 7
            blocks.append((-ax * r.uniform(.3, .9), ax * r.uniform(.1, .5), -s, reach + 8, reach + r.uniform(36, 50)))
        works = [side([(-ax, -ay), (ax, -ay), (ax, ay), (-ax, ay)])]
        for (u0, u1, s, v0, v1) in blocks:
            jag = r.uniform(-2.5, 2.5, 4)
            pad = side([(u0, s * v0), (u1, s * v0), (u1 + jag[0], s * (v1 + jag[1])), (u0 + jag[2], s * (v1 + jag[3]))])
            tone = r.uniform(.86, 1.1)
            self.pads.append(dict(poly=pad, tone=tone)), works.append(pad)
            pitch, fill = r.uniform(*st["pitch"]), r.uniform(.55, 1) if st["style"] == "north" else (r.uniform(.86, 1) if r.random() < .8 else r.uniform(.1, .5))
            u = u0 + 2
            while u < u1 - 2:
                gone, wide = r.random(), r.uniform(*st["band"])
                if gone < fill:
                    a, b = v0 + 2 + (r.random() < .2) * r.uniform(0, 12), v1 - 2 - (r.random() < .25) * r.uniform(0, 18)
                    if b - a > 5:
                        p, q = at(u, s * a), at(u + jag[0] * .0, s * b)
                        self.strips.append(dict(a=p, b=q, width=wide, h=r.uniform(.55, 1.05), live=w["firing"], tarp=r.random() < st["tarp"], tone=r.uniform(.8, 1.15), seed=int(r.integers(1e6))))
                u += pitch * (r.uniform(.8, 1.25) if st["style"] == "north" else r.uniform(.95, 1.05))
            for k in range(3):  # paths
                self.tracks.append(dict(pts=np.array([at(u0, s * (v0 + r.uniform(-1, 1))), at(u1, s * (v0 + r.uniform(-1, 1)))]), width=2.4, passes=5))
        w["reach"] = max(b[4] for b in blocks) + 6

        # Clay: gullied mounds near the yards, and shallow diggings
        r = stream(w["seed"], "clay")
        spots = [(sx * (ax + r.uniform(4, 22)), sv * r.uniform(ay + 4, ay + 42)) for sx in (-1, 1) for sv in (-1, 1)]
        r.shuffle(spots)
        for k, (u, v) in enumerate(spots):
            if k < st["mounds"]:
                for _ in range(r.integers(2, 5)):
                    p, q = at(u + r.uniform(-10, 10), v + r.uniform(-9, 9)), r.uniform(5, 11)
                    self.mounds.append(dict(x=p[0], y=p[1], rx=q * r.uniform(1, 1.7), ry=q, h=q * r.uniform(.24, .4), yaw=r.uniform(0, 3), colour=mix(soil["yard"], soil["wet"], r.uniform(.1, .4)), gully=1, seed=int(r.integers(1e6))))
            elif k < st["mounds"] + st["pits"]:
                hx, hy, shape = r.uniform(16, 28), r.uniform(12, 22), r.integers(1e6)
                for far in (14, 30, 48, 70):  # beside the drying yards, never across them
                    q = side(rect(u + np.sign(u) * far, v, hx + 3, hy + 3, 0))
                    if not any(inside(p, *c).any() for p in works for c in [q.T]) and not any(inside(q, *p.T).any() for p in works):
                        p = at(u + np.sign(u) * far, v)
                        self.pits.append(dict(poly=blob(p[0], p[1], hx, hy, yaw, 5, .09, np.random.default_rng(shape)), depth=r.uniform(1.1, 2.2), water=(1.0 if self.rain else .35), seed=int(r.integers(1e6))))
                        break

        # Workers' huts in rows, a shed with a metal roof
        r = stream(w["seed"], "huts")
        for _ in range(r.integers(1, 3)):
            su, sv, n = r.choice([-1, 1]), r.choice([-1, 1]), r.integers(5, 12)
            u, v = su * (ax + r.uniform(7, 13)), sv * r.uniform(0, 14)
            for j in range(n):
                p = at(u, v + (j - n / 2) * 3.3)
                if not any(inside(q, *p) for q in works[1:]):
                    self.huts.append(dict(x=p[0], y=p[1], w=3.6, d=3.2, h=r.uniform(2, 2.5), yaw=yaw, tin=r.random() < .55, seed=int(r.integers(1e6))))
        if r.random() < st["shed"]:
            p = at(r.choice([-1, 1]) * (ax + 16), r.uniform(-ey, ey) * .4)
            self.sheds.append(dict(x=p[0], y=p[1], w=r.uniform(9, 15), d=r.uniform(20, 30), h=r.uniform(4.2, 6), yaw=yaw, colour=[(.055, .125, .36), (.36, .37, .38), (.055, .125, .36)][r.integers(3)]))
        w["occupied"] = works

    def _stack(self, p, a, b, h, yaw, r, lot=False):
        t = r.random()
        self.stacks.append(dict(x=p[0], y=p[1], w=a, d=b, h=h, yaw=yaw, tone=r.uniform(.8, 1.15), kind="fired" if t < .84 else "dusty" if t < .95 else "burnt", lot=lot, seed=int(r.integers(1e6))))

    # ---- land ------------------------------------------------------------
    def clear(self, x, y, m=0):
        """True away from every works."""
        for w in self.works:
            if hypot(x - w["x"], y - w["y"]) > 190 + m:
                continue
            for p in w["occupied"]:
                q = p.mean(0) + (p - p.mean(0)) * (1 + m / 45)
                if inside(q, x, y):
                    return False
        return True

    def _land(self):
        E, F = self.extent, self.field
        r, rc = stream(self.seed, "fields"), stream(self.seed, f"crops/{self.season}")
        cell, half, polys = F["cell"], E / 2, []
        n = int(half / cell) + 2
        c, s = cos(self.lay), sin(self.lay)

        def corner(i, j):
            q = (stream(self.seed, f"corner{i}/{j}").random(2) - .5) * cell * .5 * F["irregular"]
            x, y = i * cell + 41, j * cell + 23
            return [c * x - s * y + q[0], s * x + c * y + q[1]]
        for i in range(-n, n):
            for j in range(-n, n):
                divide(np.array([corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)]), F["parcel"], F["irregular"], r, polys)
        mixd = F["crops"][self.season]
        names, w = list(mixd), np.array(list(mixd.values()), float)
        last = names[0]
        for p in polys:
            crop = last if rc.random() < .4 else names[rc.choice(len(names), p=w / w.sum())]
            last = crop
            d = np.roll(p, -1, 0) - p
            k = np.hypot(d[:, 0], d[:, 1]).argmax()
            self.parcels.append(dict(poly=p, crop=crop, dir=atan2(d[k, 1], d[k, 0]), tone=rc.uniform(.82, 1.2), warm=rc.normal(0, .05), cover=rc.uniform(.86, 1.06), off=rc.random(2)))
        # Roads follow the block edges
        rr = stream(self.seed, "roads")
        for k in range(2):
            a = self.lay + k * pi / 2
            o = (150 + 12 * rr.random()) * (1 if k else -1)
            t = np.linspace(-.75, .75, 90) * E
            wob = (np.sin(t / 130 + k) * 9 + np.sin(t / 47) * 3) * (.12 if F["irregular"] < .3 else .8)
            self.roads.append(dict(pts=np.stack([cos(a) * t - sin(a) * (o + wob), sin(a) * t + cos(a) * (o + wob)], 1), width=6.5 if k == 0 else 4.5, paved=k == 0))
        for w in self.works:  # a track from the nearest road
            q = np.concatenate([x["pts"] for x in self.roads])
            g = q[np.hypot(q[:, 0] - w["x"], q[:, 1] - w["y"]).argmin()]
            e = np.array([w["x"], w["y"]]) + (g - [w["x"], w["y"]]) * .28
            m = (g + e) / 2 + rr.uniform(-9, 9, 2)
            self.tracks.append(dict(pts=np.array([g, (g + m) / 2 + rr.uniform(-2, 2, 2), m, (m + e) / 2 + rr.uniform(-2, 2, 2), e]), width=5.2, passes=30))

    # ---- houses, water, trees --------------------------------------------
    def near_road(self, x, y, d):
        return any((np.hypot(q["pts"][:, 0] - x, q["pts"][:, 1] - y) < d + self.extent * .009).any() for q in self.roads)

    def _tree(self, x, y, kind, size, r):
        self.trees.append(dict(x=x, y=y, kind=kind, s=size, yaw=r.random() * 6.283, tone=r.uniform(.7, 1.3)))

    def _kind(self, r):
        sp = self.clutter["species"]
        return list(sp)[r.choice(3, p=np.array(list(sp.values())) / sum(sp.values()))]

    def _clutter(self):
        C, r, half = self.clutter, stream(self.seed, "clutter"), self.extent / 2
        km2 = (self.extent / 1000) ** 2
        used = [p["poly"] for p in self.pits]

        def pond(x, y, hx, hy, yaw):
            green = r.random() ** 2
            self.ponds.append(dict(poly=blob(x, y, hx, hy, yaw, 5, .05, r, 48), colour=mix(self.soil["water"], (.030, .075, .022), green * .8)))
            used.append(self.ponds[-1]["poly"])
        k = 0
        for _ in range(4000):
            if k >= max(1, round(C["hamlets"] * km2)):
                break
            x, y = r.uniform(-half, half, 2)
            spread = 5.6 * C["houses"] ** .5 * C["house"] / 9 * r.uniform(.9, 1.3)
            if not self.clear(x, y, spread * .75):
                continue
            k += 1
            a0, long, taken = self.lay + r.uniform(-.3, .3), r.uniform(1, 2), []
            self.hamlets.append(dict(poly=blob(x, y, spread * 1.12 * long ** .5, spread * 1.12 / long ** .5, a0, 2.4, .22, r), shade=C["grove"]))
            if C["ponds"] > 5:
                for _ in range(2):
                    b = r.random() * 6.283
                    q = x + cos(b) * spread * 1.0, y + sin(b) * spread * 1.0
                    if self.clear(*q, 14) and not self.near_road(*q, 14):
                        pond(*q, r.uniform(9, 17), r.uniform(7, 13), a0)
            for _ in range(int(C["houses"] * r.uniform(1.2, 3))):
                q, b = r.random() ** .5 * spread, r.random() * 6.283
                u, v = cos(b) * q * long ** .5, sin(b) * q / long ** .5
                hx, hy, w = x + cos(a0) * u - sin(a0) * v, y + sin(a0) * u + cos(a0) * v, C["house"] * r.uniform(.6, 1.4)
                if any(hypot(hx - p, hy - o) < C["house"] * 1.1 for p, o in taken) or self.near_road(hx, hy, 5) or not self.clear(hx, hy, 4) or any(inside(p, hx, hy) for p in used):
                    continue
                taken.append((hx, hy))
                tin = r.random() < C["tin"]
                self.houses.append(dict(x=hx, y=hy, w=w, d=w * r.uniform(.55, .95), h=r.uniform(2.6, 3.3) if tin else (3.3 if r.random() < .6 else 6.5), yaw=a0 + (pi / 2 if r.random() < .5 else 0) + r.normal(0, .05), tin=tin, seed=int(r.integers(1e6))))
            for _ in range(int(spread * spread * .085 * C["grove"])):
                q, b = r.random() ** .5 * spread * 1.25, r.random() * 6.283
                self._tree(x + cos(b) * q * long ** .5, y + sin(b) * q / long ** .5, self._kind(r), r.uniform(.7, 1.45), r)
        for _ in range(round(C["ponds"] * km2)):
            x, y = r.uniform(-half, half, 2)
            if self.clear(x, y, 25) and not self.near_road(x, y, 22):
                pond(x, y, r.uniform(9, 26), r.uniform(7, 19), self.lay + r.uniform(-.4, .4))
        k = 0
        for _ in range(600):  # planted blocks of poplar or eucalyptus
            if k >= round(C["plantations"] * km2):
                break
            x, y, w, d = *r.uniform(-half, half, 2), r.uniform(25, 60), r.uniform(20, 45)
            if not self.clear(x, y, 38) or self.near_road(x, y, 34):
                continue
            k += 1
            gap = r.uniform(3.4, 4.6)
            for u in np.arange(-w, w, gap):
                for v in np.arange(-d, d, gap * .8):
                    if r.random() < .94:
                        self._tree(x + cos(self.lay) * u - sin(self.lay) * v + r.normal(0, .25), y + sin(self.lay) * u + cos(self.lay) * v + r.normal(0, .25), "tall", r.uniform(.7, 1.05), r)
        for _ in range(round(C["singles"] * km2)):
            p = self.parcels[r.integers(len(self.parcels))]["poly"]
            e = r.integers(len(p))
            a, b, n = p[e], p[(e + 1) % len(p)], r.integers(1, 6)
            t0 = r.random()
            kind = self._kind(r)
            for j in range(n):
                q = a + (b - a) * ((t0 + j * .11) % 1) + r.normal(0, .7, 2)
                self._tree(*q, kind if r.random() < .7 else "broad", r.uniform(.55, 1.3), r)
        for w in self.works:  # a few beside the works
            for _ in range(int(r.integers(5, 14))):
                b, q = r.random() * 6.283, r.uniform(1.12, 1.3)
                p = w["apron"][int(b / 6.283 * len(w["apron"])) % len(w["apron"])]
                self._tree(w["x"] + (p[0] - w["x"]) * q, w["y"] + (p[1] - w["y"]) * q, self._kind(r), r.uniform(.5, 1.0), r)
        blockers = used + [rect(h["x"], h["y"], h["w"] / 2 + .8, h["d"] / 2 + .8, h["yaw"]) for h in self.houses + self.huts + self.sheds]
        if self.trees:
            xy = np.array([(t["x"], t["y"]) for t in self.trees])
            ok = np.ones(len(xy), bool)
            for b in blockers:
                near = np.hypot(*(xy - b.mean(0)).T) < 60
                if near.any():
                    ok[near] &= ~inside(b, xy[near, 0], xy[near, 1])
            for q in self.roads:
                for i in range(0, len(q["pts"])):
                    ok &= np.hypot(*(xy - q["pts"][i]).T) > q["width"] / 2 + 1.5
            for w in self.works:
                for p in w["occupied"][1:] + [w["apron"]]:
                    ok &= ~inside(p, xy[:, 0], xy[:, 1])
            self.trees = [t for t, k in zip(self.trees, ok) if k]
