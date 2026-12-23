# OpenKiln

An interactive 3D model and reduced-order simulator of South Asian brick kilns. It runs entirely in the browser: <https://nipunbatra.github.io/OpenKiln/>

![Site view of an FCBTK and a natural-draught zigzag kiln](docs/images/site.jpg)

The [progress page](https://nipunbatra.github.io/OpenKiln/progress.html) shows the changelog and the quality measurements of every version.

Three kilns are included:

- fixed chimney Bull's trench kiln (FCBTK)
- natural-draught zigzag kiln
- induced-draught zigzag kiln

OpenKiln is a teaching model. It is not a validated design tool, and its airflow display is schematic, not computational fluid dynamics. See [docs/MODEL.md](docs/MODEL.md) for equations, calibration and limits.

## Run

```bash
npm install
npm run dev        # development server
npm test           # physics, geometry, solver and data tests
npm run build      # static site in dist/
npm run build:single   # one self-contained HTML file in dist-single/
npm run quality    # measure the current version, see CONTRIBUTING.md
```

Node 22 or later is needed for development. Users need a browser with WebGL 2.

## Use

| View | Shows |
|---|---|
| Site | Kiln, yard, fields, people and chimney plume |
| Cutaway | Lengthwise cut through the trench, with an adjustable depth |
| Section | Cross-section at a chosen distance from the fire |
| Plan | Vertical view with the ash cover removed, brick pattern, flues and air paths |
| Process | Eight stages from clay preparation to unloading |

![Cutaway view with temperature](docs/images/cutaway.jpg)

![Plan view with air paths](docs/images/plan.jpg)

- Click a component, or its label, for an explanation and live values.
- **Compare** gives results averaged over one full circuit of the fire. The brick arrangement of either kiln can be changed there.
- **Controls** changes setting, fuel, draught, heat losses and fire travel while the kiln runs.
- **Plots** follows temperature, fuel, heat transfer, pressure drop and emissions.
- **Model** lists every parameter with its origin.
- The timeline can be paused, accelerated and rewound. Both kilns share one clock. Rewinding restores temperatures but keeps the current parameter values.

## Baselines

Averages over one full circuit, from `src/sim/evaluate.ts`:

| | FCBTK | Natural zigzag | Induced zigzag |
|---|---|---|---|
| Energy use, MJ/kg fired | 1.33 | 1.13 | 1.15 |
| Published benchmark | 1.34 | 1.11 | 1.11 (both zigzag types) |

The benchmarks are the 2022 national values in BEE (2022), Table 8. The first two kilns were used for calibration. The induced-draught kiln uses the same constants without further tuning.

## Structure

```
src/sim      layout, brick setting, physics, solver, timeline, evaluation (no rendering code)
src/scene    3D geometry, materials, airflow markers, site, cameras
src/ui       panel, controls, charts, setting plan
src/data     bibliography, parameter provenance, component texts
src/assets   generated textures and figures
scripts      textures, people, quality measurements, documentation and Blender export
tests        automated tests
```

The solver and the 3D scene share `layout.ts` and `setting.ts`. The bricks that are drawn are therefore the bricks that set the flow resistance and the heat exchange surface.

Surface textures (masonry, soil, ash, foliage, smoke) are synthetic. `scripts/textures/make_textures.py` generates them from height fields; no photographs are used.

The workers are modelled as distance fields by `scripts/people/make_people.py` and posed in `src/scene/people.ts`.

Chambers near the point of interest are drawn brick by brick with GPU instancing. More distant chambers use one instance per column block, and a shader draws the joints.

## Blender

The application generates all its geometry in code. For print figures, `scripts/blender/chamber.py` builds chambers from the same brick positions:

```bash
npm run export:setting -- ndzz 3 chamber.json
blender --background --python scripts/blender/chamber.py -- chamber.json out/ --render
```

![Two natural zigzag chambers rendered in Blender](docs/images/blender-chamber.jpg)

## Deploy

The site is served from the `gh-pages` branch, which holds the output of `npm run build`.

To deploy automatically on each push to `main`, copy `docs/github-pages-workflow.yml` to `.github/workflows/deploy.yml` and set the Pages source to "GitHub Actions" in the repository settings. The workflow runs the tests, builds the site and publishes it.

## Contribute

[CONTRIBUTING.md](CONTRIBUTING.md) lists the steps for every change: version, changelog, measurement, tests.

## Further work

[docs/ROADMAP.md](docs/ROADMAP.md) describes calibration with field measurements and CFD.

## Licence

MIT. The cited reports remain the property of their publishers. No figures from them are reproduced here.
