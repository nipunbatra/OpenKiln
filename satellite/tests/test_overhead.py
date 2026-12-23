"""python3 -m unittest discover -s satellite/tests   (needs numpy, OpenCV and Node for the core export)"""
import json
import subprocess
import sys
import tempfile
import unittest
from datetime import datetime, timedelta, timezone
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "world"))
import develop as D  # noqa: E402
import labels as LB  # noqa: E402
import regions as R  # noqa: E402
import sun  # noqa: E402
from plan import FACTORS, Plan, inside  # noqa: E402

KILNS = ["fcbtk", "ndzz", "idzz"]


def core():
    out = Path(tempfile.mkdtemp()) / "kilns.json"
    subprocess.run(["npx", "tsx", str(ROOT / "world/core.ts"), str(out)], check=True, cwd=ROOT.parent)
    return json.loads(out.read_text())


CORE = core()


def plan(day="2024-01-15", base="punjab", **swap):
    return Plan(dict(seed=1, day=day, extent=1300, kilns=KILNS, factors={**dict.fromkeys(FACTORS, base), **swap}), CORE)


def pose(p):
    return [(w["x"], w["y"], w["yaw"], w["front"], tuple(map(tuple, w["teeth"]))) for w in p.works]


class Sun(unittest.TestCase):
    def test_noon_heights(self):
        self.assertGreater(sun.sun_at(datetime(2024, 6, 20, 12, 1, 45, tzinfo=timezone.utc), 23.44, 0)[0], 89.4)
        t = datetime(2024, 12, 21, 6, tzinfo=timezone.utc)
        best = max(sun.sun_at(t + timedelta(minutes=i), 30.9, 75.8)[0] for i in range(120))
        self.assertAlmostEqual(best, 90 - 30.9 - 23.44, delta=.05)

    def test_morning_sun_is_south_east(self):
        a, b = (sun.sun_at(sun.at_solar_time("2024-01-15", h, 88.6), 22.7, 88.6)[1] for h in (9, 10.5))
        self.assertTrue(110 < a < b < 180)


class Sensor(unittest.TestCase):
    def test_modulation_at_nyquist(self):
        x = np.arange(600) * 1.0
        img = np.repeat((.2 + .1 * np.cos(2 * np.pi * x / 20))[None, :, None], 600, 0).repeat(3, 2).astype(np.float32)
        out = D.sample(img, 1.0, 1.0, tuple(m for m in D.S2_MTF), (0, 0), 200)
        # the blur is set for 10 m samples, so apply it at that width and read finely
        import cv2
        for b, m in enumerate(D.S2_MTF):
            row = cv2.GaussianBlur(img[..., b], (0, 0), D.psf_sigma(m, 10))[300, 200:400]
            self.assertAlmostEqual((row.max() - row.min()) / .2, m, delta=.012)
        self.assertEqual(out.shape, (200, 200, 3))

    def test_noise(self):
        v = D.noise(np.full((300, 300, 3), .1), (50, 50, 50), np.random.default_rng(1))
        self.assertAlmostEqual(v.std(), .1 / 50 * 1.05 ** .5, delta=1e-4)


class Labels(unittest.TestCase):
    def test_box_follows_the_kiln(self):
        w = dict(x=10, y=20, yaw=.3, ex=50, ey=20, cls="Zigzag")
        b = LB.overhead([w], (10, 20), 2.0, 200)[0]
        self.assertAlmostEqual(LB.area(b["box"]), 100 * 40 / 4, places=6)
        np.testing.assert_allclose(b["box"].mean(0), [100, 100])
        # yaw is counter-clockwise on the ground, so the long side rises to the right: y falls in the picture
        d = b["box"][1] - b["box"][0]
        self.assertAlmostEqual(d[1] / d[0], -np.tan(.3), places=6)

    def test_formats(self):
        b = [dict(cls="Zigzag", box=np.array([[0, 0], [64, 0], [64, 32], [0, 32]], float), inside=.4)]
        self.assertEqual(LB.yolo(b, 128, 128), "2 0.000000 0.000000 0.500000 0.000000 0.500000 0.250000 0.000000 0.250000")
        self.assertEqual(LB.dota(b), "0.00 0.00 64.00 0.00 64.00 32.00 0.00 32.00 Zigzag 1")


class Factors(unittest.TestCase):
    def test_same_specification_same_place(self):
        a, b = plan(), plan()
        self.assertEqual(pose(a), pose(b))
        self.assertEqual([(t["x"], t["y"]) for t in a.trees], [(t["x"], t["y"]) for t in b.trees])

    def test_one_factor_leaves_the_others(self):
        a = plan()
        for f in ("yard", "soil", "fields", "clutter", "calendar"):
            self.assertEqual(pose(plan(**{f: "bengal"})), pose(a), f)
        s = plan(soil="bengal")
        self.assertEqual([(q["crop"], tuple(q["poly"].ravel())) for q in s.parcels], [(q["crop"], tuple(q["poly"].ravel())) for q in a.parcels])
        self.assertEqual([(q["x"], q["w"]) for q in s.stacks], [(q["x"], q["w"]) for q in a.stacks])
        self.assertEqual(len(s.strips), len(a.strips))
        self.assertEqual(len(s.trees), len(a.trees))
        self.assertNotEqual(s.soil["dust"], a.soil["dust"])
        self.assertGreater(len(plan(fields="bengal").parcels), 2 * len(a.parcels))
        y = plan(yard="bengal")
        self.assertGreater(len(y.strips), 2 * len(a.strips))
        self.assertEqual([(q["x"], q["w"]) for q in y.stacks], [(q["x"], q["w"]) for q in a.stacks])

    def test_firing_season(self):
        self.assertEqual([R.is_firing("punjab", d) for d in ("2024-12-01", "2024-06-01", "2024-08-20")], [False, True, False])
        self.assertEqual([R.is_firing("bengal", d) for d in ("2024-12-01", "2024-06-01", "2024-08-20")], [True, False, False])

    def test_houses_stay_off_the_works(self):
        for region in ("punjab", "bengal"):
            p = plan(base=region)
            for h in p.houses:
                for w in p.works:
                    self.assertFalse(any(inside(q, h["x"], h["y"]) for q in w["occupied"]))


if __name__ == "__main__":
    unittest.main()
