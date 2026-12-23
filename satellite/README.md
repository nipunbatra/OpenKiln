# Overhead imagery of brick kilns

One 3D brick works is built in Blender and then photographed by any camera: an oblique or vertical drone, 0.3 to 1 m satellite, or Sentinel-2 at 10 m. The aim and the experiments are in [PLAN.md](PLAN.md).

![The same three kilns by region, season and camera](images/contact-sheet.jpg)

| Punjab setting | West Bengal setting |
|---|---|
| ![Drone view, Punjab setting](images/drone-punjab.jpg) | ![Drone view, West Bengal setting](images/drone-bengal.jpg) |

## Known faults

- Colours, stripe spacing and densities were set by eye. Nothing has been measured against real tiles yet, and no detector has been trained on these images.
- Compared with real tiles, contrast and saturation are too high, and the ground round the kiln is too uniform and too salmon-coloured.
- The ramps outside the kiln wall cast weaker shadows than real ones.
- Plantations are almost black at 10 m.
- Works are always isolated and roughly aligned with the field grid. Real ones also stand at odd angles, in groups, and side by side along rivers.
- Clouds, wet-season cloud shadow, circular kilns (CFCBK), sheds over kilns and power lines are missing.
- Smoke is faint and can look detached from the chimney.

## Run

```bash
npm ci
pip install bpy opencv-python-headless numpy      # bpy 5.3 needs Python 3.13
npx tsx satellite/world/core.ts kilns.json        # kiln circuits and brick positions from the OpenKiln core
python3 satellite/world/render.py satellite/places/example.json kilns.json out/
python3 -m unittest discover -s satellite/tests
```

On two CPU cores a site takes about 1 minute to build, and a view 1 to 5 minutes. Allow 8 GB of memory; with less, give one view per run.

## Place file

| Key | Meaning |
|---|---|
| `region`, `day`, `hour` | Sun path, haze and default for every factor; local mean solar time |
| `factors` | Region for single factors: `kiln`, `yard`, `soil`, `fields`, `clutter`, `calendar` |
| `seed`, `kilns`, `focus` | Repeatable layout; kiln types (`fcbtk`, `ndzz`, `idzz`); the kiln that cameras point at |
| `views` | List of cameras, below |
| `grow` | Metres added to each side of the labelled box, for other label conventions |

| Camera `kind` | Keys |
|---|---|
| `drone` | `distance`, `pitch` (90 is straight down), `heading`, `size`, `lens`, `shift` |
| `vhr` | `gsd`, `size`, `off_nadir`, `azimuth`, `look`, `shift` |
| `sentinel2` | `gsd` 10, `size` |

Satellite views also write a YOLO oriented-box file and a DOTA file with the classes of SentinelKilnDB. Every view writes its full specification.

## Files

| File | Contents |
|---|---|
| `world/core.ts` | Reads the shared OpenKiln core |
| `world/regions.py` | Regional values, each marked SOURCED, SEEN (set by eye against real tiles) or ASSUMED |
| `world/plan.py` | Layout of the place, one random stream per factor |
| `world/maps.py` | Ground colour and relief |
| `world/shapes.py`, `world/build.py` | Brickwork, kiln, stacks, trees, huts, vehicles, people |
| `world/shoot.py`, `world/develop.py` | Light and cameras; haze, blur, sampling, noise, colour |
| `world/labels.py` | Oriented boxes |

No photograph or map tile is stored here.
