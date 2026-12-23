"""Build one place and photograph it with any number of cameras.

    npx tsx satellite/world/core.ts kilns.json
    python3 satellite/world/render.py place.json kilns.json out/

Needs the `bpy` package (Blender 5), numpy and OpenCV. See README.md for the place file.
"""
import json
import sys
import time
from pathlib import Path

import cv2
import numpy as np

import develop as D
import labels as LB
import regions as R
import shoot
import sun
from build import World
from plan import FACTORS, Plan, stream


def spec_of(place):
    region = place.get("region", "punjab")
    f = {k: place.get("factors", {}).get(k, region) for k in FACTORS}
    return dict(seed=place.get("seed", 1), day=place["day"], factors=f, extent=place.get("extent", 1300), kilns=place.get("kilns"), turn=place.get("turn", 0), smoke=place.get("smoke", True))


def main(place, core, out):
    out.mkdir(parents=True, exist_ok=True)
    spec = spec_of(place)
    plan = Plan(spec, core)
    t = time.time()
    world = World(plan, place.get("focus", 0), place.get("near", 300), tmp=out)
    print(f"built in {time.time() - t:.0f} s", flush=True)
    region = place.get("region", "punjab")
    _, lat, lon = R.PLACE[region]
    el, az = sun.sun_at(sun.at_solar_time(place["day"], place.get("hour", 10.5), lon), lat, lon)
    haze = place.get("haze", R.HAZE[region][plan.season])
    shoot.light(el, az, haze)
    scale = place.get("scale", 1.0)
    for i, v in enumerate(place["views"]):
        t, name, kind = time.time(), v["name"], v["kind"]
        r = stream(spec["seed"] * 100 + i, "sensor")
        c = np.array(world.c) + v.get("shift", (0, 0))
        meta = dict(place=place, factors=spec["factors"], season=plan.season, sun=dict(elevation=el, azimuth=az), haze=haze, view=v)
        if kind == "drone":
            size = tuple(int(q * scale) for q in v.get("size", (1600, 1000)))
            cam = shoot.drone((*c, v.get("height", 3)), v["distance"], v["pitch"], v["heading"], size, v.get("lens", 24))
            img = shoot.take(cam, str(out / "raw.exr"), v.get("samples", 48))
            pic = D.handheld(img, D.ground_distance(cam[0], size), haze, r)
        else:
            gsd, size = v["gsd"], v["size"]
            fine = v.get("fine", min(gsd / 2, 1.0) if kind == "sentinel2" else gsd / 2)
            side = gsd * (size + 8)
            px = round(side / fine)
            img = shoot.take(shoot.overhead(c, side, px, v.get("off_nadir", 0), v.get("azimuth", 100)), str(out / "raw.exr"), v.get("samples", 32))
            phase = r.uniform(-.5, .5, 2)
            pic = D.sentinel2(img, side / px, size, haze, r, phase) if kind == "sentinel2" else D.vhr(img, side / px, gsd, size, haze, r, phase, v.get("look", "cool"))
            boxes = LB.overhead(plan.works, c, gsd, size, phase, place.get("grow", 0))
            (out / f"{name}.txt").write_text(LB.yolo(boxes, size, size) + "\n")
            (out / f"{name}.dota.txt").write_text(LB.dota(boxes) + "\n")
            meta["phase"] = list(map(float, phase))
        if v.get("keep"):
            np.savez_compressed(out / f"{name}.npz", img=img.astype(np.float16))
        cv2.imwrite(str(out / f"{name}.png"), pic[..., ::-1])
        (out / f"{name}.json").write_text(json.dumps(meta, indent=1))
        print(f"{name}: {time.time() - t:.0f} s", flush=True)
    for f in ("raw.exr", "near.png", "far.png"):
        (out / f).unlink(missing_ok=True)


if __name__ == "__main__":
    if len(sys.argv) != 4:
        raise SystemExit("usage: render.py place.json kilns.json out/")
    main(json.loads(Path(sys.argv[1]).read_text()), json.loads(Path(sys.argv[2]).read_text()), Path(sys.argv[3]))
