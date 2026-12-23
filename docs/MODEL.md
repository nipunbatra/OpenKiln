# Model

## Scope

The model resolves one dimension, the distance `s` along the kiln circuit, and time. Each cell is about 0.6 m long and holds the temperatures of bricks, gas and structure. Bricks and structure are stationary. The fuel zone moves along the circuit at a prescribed speed.

Gas passes through the kiln in minutes, while bricks change temperature over hours. Gas is therefore treated as quasi-steady and is marched from the unloading end to the open side flues at every step.

## Equations

**Gas to bricks.** In a cell with mass flow `m`, brick temperature `Ts` and combustion heat `q`:

```
T_in' = T_in + q / (m cp)
T_out = Ts + (T_in' − Ts) exp(−NTU)
NTU   = U A κ / (m cp)
```

`U` combines slot convection (laminar, developing and turbulent terms), gas radiation and conduction into the brickwork. `A` is the swept brick surface from the setting geometry. `κ` is the share of that surface in effective contact:

```
κ = 1 − (1 − κ₀) / τ²
```

`τ` is the air path length divided by the trench length, and `κ₀ = 0.45` is calibrated. This term represents gas that runs along the top and sides of a straight setting without mixing. The FCBTK sources describe uneven temperature across the section, but none gives a value for `κ₀`.

**Bricks.**

```
M c dTs/dt = Q_gas − Q_top − Q_wall + Q_axial
```

Moisture evaporation (60–130 °C) and clay reactions (450–650 °C) raise the effective heat capacity while a brick is heated for the first time. `Q_axial` is radiation along the open passages. It is stronger in a straight setting because one can see further along it.

**Structure.** Floor and walls form a 0.25 m layer that exchanges heat with the bricks and loses heat to the ground.

**Fuel.** Coal is split into volatile matter (45% of the heat), which burns where it is fed, and char, which burns over hours. Unburnt gas follows a residence-time group:

```
f = 0.4 exp(−Da),   Da = 2.6 (t/1.75 s)^0.12 (duty / 0.417)^0.2
```

Its three constants are fitted to three reported heat balances (GKS 2012): FCBTK, natural zigzag, and an intermittently fed forced-draught zigzag kiln. Three constants and three points leave no independent check.

**Draught.** Chimney buoyancy plus fan pressure balances friction, bends and gate losses in the setting, and the flue losses. In regulated mode the damper is trimmed to hold a target excess air. If the draught cannot supply that air, the damper stays fully open and the air flow falls.

**Fuel control.** In automatic mode a proportional-integral controller holds the peak brick temperature. Energy use is then a result, not an input.

**Emissions.** CO, PM, PM2.5 and black carbon per MJ are linear in unburnt gas, and the particle terms are reduced by the path length `τ`. Coefficients interpolate between the emission factors in GKS 2012. CO₂ and SO₂ per MJ are fixed.

## Setting geometry

The CSE manual gives brick counts for a 33 ft trench. Two checks support the interpretation used here:

- Along the chamber: 5 lines × 9 in + 5 gaps × 5.4 in = 6 ft, and 6 × 9 in + 6 × 3 in = 6 ft.
- Across the trench: 100 bricks × 3 in + 16 gaps × 6 in = 33 ft, so bricks stand on edge.

The number of courses is not stated. With 22 courses and four chambers a day, output is about 45,000 (natural) and 56,000 (induced) bricks a day. The design cases in the manual are 44,000 and 55,000.

The passages at chamber ends are simplified. Their width is an assumption.

## Calibration

| Constant | Value | Basis |
|---|---|---|
| Contact share κ₀ | 0.45 | FCBTK energy use, 1.34 MJ/kg |
| Deep-loss coefficient | 1.5 W/m² K | Natural zigzag energy use, 1.11 MJ/kg |
| Combustion constants | see above | Three heat balances |
| Leakage coefficient | 7 × 10⁻⁴ | Assumed; gives a flue-gas dilution of the reported order in the induced kiln |
| Trapped carbon | 6% lump, 1.5% powder | Assumed |

All three kilns use the same constants. They differ only in geometry, setting and firing practice.

Without the contact term (κ = 1), the model gives almost equal energy use for the FCBTK and the natural zigzag kiln, 1.05 and 1.06 MJ/kg, contrary to measurement. The size of the predicted saving therefore rests on this calibration. The model does not derive it from first principles.

## Known discrepancies

- **Induced zigzag flue gas** averages about 170 °C, against 102 °C measured in one kiln. On the long legs the model gives about 90–100 °C. The excess arises when the fire crosses the end passages, where bricks are set straight.
- **Pressure drop in natural-draught kilns** is about 4 to 11 Pa in the setting. Reports quote 80 to 100 Pa of negative pressure for natural zigzag kilns. The remainder appears in the model as damper and flue loss.
- **Induced zigzag saving.** The model gives slightly higher energy use than for the natural zigzag, while two field studies report slightly lower values.

## Limits

- Temperature is uniform across each section. Wall, floor and roof gradients are absent.
- Airflow markers are drawn along the passages at an exaggerated speed. They are not a solution of the flow field.
- Class I share is an illustrative function of the path length and the peak temperature.
- Condensation in the preheating zone, brick shrinkage, fuel moisture and wind are ignored.
- Results use lower heating value. Some sources do not state which heating value they use.

## A note on one source

Table 12 of BEE (2022) lists a total heat input of 3.09 MJ/kg for the FCBTK. The same report gives 1.33 to 1.34 MJ/kg elsewhere, and 3.09 MJ/kg is its value for the downdraft kiln. The entry appears to be a copying error, so that column was not used.
