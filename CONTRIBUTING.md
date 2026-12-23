# Contributing

## Every change to the scene or the simulator

1. Raise `version` in `package.json`: the last number for repairs and speed, the middle one for visible changes.
2. Add an entry at the top of `CHANGELOG.md`, under Added, Changed, Fixed and Known faults. Record what became worse as well.
3. Run `npm run quality`. It builds the site, renders eight fixed views, measures them and adds the version to `src/data/quality.json` and `public/quality/`. It needs `pip install playwright opencv-python-headless numpy scipy` and `playwright install chromium`, and takes about five minutes without a graphics card. Add `-- --trial` to measure without recording.
4. Look at the eight renders. The numbers find grain, blur and flat colour, but not a wrong shape or an implausible scene.
5. Run `npm test`. It fails if a step above was skipped.

Frame rates come from a real computer. After publishing, enter them as `speed` for the version in `src/data/quality.json`.

## Choosing what to improve

Start with the view that is furthest from photographs on the [progress page](https://nipunbatra.github.io/OpenKiln/progress.html) and with the known faults of the latest version. Do not tune towards the measure alone: a change that lowers the distance but looks worse is a regression.

## Two threads

`docs/EXCHANGE.md` describes how work on the model and on satellite imagery is divided.
