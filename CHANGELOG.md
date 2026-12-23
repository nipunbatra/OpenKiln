# Changelog

Newest version first. Every version has an entry here and a set of measurements in `src/data/quality.json`. Both are shown at <https://nipunbatra.github.io/OpenKiln/progress.html>.

## 0.4.0 (2026-12-23)

A working yard. Its arrangement follows photographs of operating kilns, chiefly the aerial view [Brickfield on the bank of Surma](https://commons.wikimedia.org/wiki/File:Brickfield_on_the_bank_of_Surma.jpg).

### Added
- Sale stacks that fill the ground round the kiln and leave lanes between them, with part courses on top and fallen bricks at the foot.
- A drying field larger than the kiln, in plots of long rows at different stages of drying.
- Water drums, clay pots, moulds, sand and sacks beside the moulders.
- A village, a road with a power line, trees along the edge of the yard, and smaller fields with scrub on the bunds.

### Changed
- Fired bricks in lighter shades of salmon and orange, and ground covered with brick dust where they are handled.
- Chimney with bleached and lime-washed masonry below the soot.
- Thicker, cooler haze.
- Bare ground with smooth trodden patches between loose soil.

### Known faults
- The distance from photographs rose slightly, although the yard is closer to real ones. The measure compares texture and colour, and cannot tell what a scene contains.
- The moulding and plan views remain furthest from photographs.
- The number and position of stacks are illustrative. They are not taken from a surveyed kiln.
- Flue gas of the induced-draught kiln is still too hot, about 170 °C against a published 100 to 110 °C.

## 0.3.0 (2026-12-23)

Realism, guided for the first time by measurements.

### Added
- Progress page with this changelog, measurements of every version and before-and-after renders.
- Measurement script (`npm run quality`). It renders eight fixed views and compares their image statistics with those of 500 photographs.
- Workers modelled as jointed figures in three kinds of dress. They squat to mould, feed fuel with a ladle, dig, push carts and carry bricks on the head.
- Eucalyptus rows and a distant tree line.

### Changed
- Stronger sun relative to the light from the sky, which deepens shadows.
- Ash cover with drifts, brick dust and spilt coal in place of an even speckle. Feeding holes no longer sit on a perfect grid.
- Moulding ground with close rows of fresh bricks, 1,500 in place of 520.
- Trench floor of trodden ash and brick dust.
- Stacked bricks with worn edges and a film of dust.
- Soil and bank textures with less fine grain.
- Truck, huts, carts and workers drawn with far fewer draw calls.

### Fixed
- The ash cover cast its shadow over the empty part of the trench, so the floor there was almost black in all earlier versions.

### Known faults
- The cutaway view measures further from photographs than in 0.2.
- Flue gas of the induced-draught kiln is about 170 °C in the simulator, against a published 100 to 110 °C.
- The yard layout and the surroundings are illustrative and not specific to a region.

## 0.2.1 (2026-12-23)

### Changed
- Cheaper noise in the shaders, simpler shadows for the drying rows, and a finer ladder of detail levels for slow computers.

## 0.2.0 (2026-12-23)

### Added
- Surface textures with relief for masonry, soil, bank and ash. All are generated; no photographs are used.
- Light from the sky, trees and grass, loose bricks and rubble, and ground with wheel ruts and dust.

### Changed
- Uneven bank and ash cover, brick-by-brick stacks, a sooted chimney and a new smoke plume.

### Known faults
- The firing view moved away from photographs because the new ash cover was too evenly speckled.
- Frame rate fell, most of all in the plan view.

## 0.1.0 (2026-12-23)

First public version: three kilns, five views, the moving-fire simulator, comparison of two kilns, live plots, and the origin of every parameter.
