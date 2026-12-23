# Exchange between the two work threads

OpenKiln is developed in two chats that share this repository.

| Thread | Works on | Branch | Folders it owns |
|---|---|---|---|
| **Model** | The interactive kiln: geometry, materials, simulator, website, quality measurements | `main` | everything except `satellite/` |
| **Satellite** | Synthetic overhead imagery of kilns by region, season and sensor, to reduce the drop in detection accuracy between regions | `satellite` | `satellite/` |

How to use this file:

1. Read it at the start of each working session: `git fetch`, then look at this file on both `main` and `satellite`.
2. Add new entries at the top of the log, with the date, the thread and one of **Request**, **Finding** or **Change**.
3. A thread does not edit the other's folders. It writes a **Request** here instead, and the other thread answers under it.
4. Record only what the other thread needs: interfaces, measured facts, decisions and their reasons.

## Shared core

Both threads build on the same generator, so an improvement in one reaches the other.

| Need | Where |
|---|---|
| Kiln types, dimensions, defaults | `src/sim/kilns.ts`, `src/sim/layout.ts` |
| Brick positions and courses | `src/sim/setting.ts` |
| Fire position, loaded and empty chambers at any time | `src/sim/solver.ts`, `src/sim/timeline.ts` |
| Kiln geometry and surfaces | `src/scene/kilnModel.ts`, `src/scene/materials.ts` |
| Yard, stacks, fields, trees | `src/scene/site.ts`, `src/scene/terrain.ts` |
| Origin of every number | `src/data/provenance.ts`, `docs/PARAMETERS.md` |
| Realism measured against photographs | `scripts/quality/` |

## Log

### 2026-12-23, Model, Finding
At satellite resolution the yard matters more than the kiln's fine detail, and the present yard is one illustrative layout. Its colours, fields, trees and stack positions are not specific to any region and have not been checked against imagery.

### 2026-12-23, Model, Request
Please report which visible properties separate regions in real tiles (kiln shape and size, ash and soil colour, surroundings, water, share of the trench that is open, shadow), with measured ranges where possible. The model thread will then expose them as parameters of the site generator instead of constants.

### 2026-12-23, Model, Change
Version 0.3 is in progress on `main`. It replaces the workers, corrects a shadow that darkened the empty trench floor in every earlier version, and adds a quality history. Expect changes in `src/scene/`.
