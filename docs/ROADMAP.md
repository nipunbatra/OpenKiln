# Roadmap

| Version | Scope | Status |
|---|---|---|
| V1 | Animated educational 3D model | Implemented |
| V2 | Interactive reduced-order simulation | Implemented |
| V3 | Simulator calibrated with field measurements and CFD | Open |

## Data needed for V3

1. **Temperature histories** of bricks at the top, middle and floor of at least three chambers, from loading to unloading. These would replace the calibrated contact share with a measured one.
2. **Draught and flue gas composition** (O₂, CO₂, CO, temperature) at the side flue and in the chimney, over several flue changes.
3. **Fuel log** by chamber and hour, with proximate analysis and heating value.
4. **Brick mass, moisture and setting count** per chamber.
5. **Leakage**, from the change in O₂ between the firing zone and the flue.

## CFD

Resolved simulations of two or three chambers for each setting would give friction and heat transfer correlations. They would replace the textbook slot correlations in `src/sim/physics.ts`. The brick positions can be exported with `npm run export:setting`.

## Validation protocol

Calibrate on one set of kilns and report errors on others. Keep the assumed and calibrated labels in `src/data/provenance.ts` until a parameter has been measured.

## Link with satellite mapping

Kiln type and position from a detection dataset such as SentinelKilnDB could select the circuit, size and orientation. Emission estimates would then need uncertainty ranges, which the present model does not provide.
