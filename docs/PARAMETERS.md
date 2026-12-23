# Parameters and their origin

This file is generated from `src/data/provenance.ts` by `npm run docs:parameters`.

| Label | Meaning |
|---|---|
| measured | Reported from field monitoring of operating kilns |
| design | Recommended or typical value in a manual or guidance document |
| derived | Arithmetic on measured or design values |
| calibrated | Tuned here so that baseline kilns reproduce published values |
| assumed | Engineering estimate or illustrative choice without a kiln-specific source |

## Geometry

| Parameter | Value | Label | Source | Note |
|---|---|---|---|---|
| Trench (dug) width | 33 ft (10.06 m), all three kilns | design | CSE 2017, p. 10, 22 | Held equal so that comparisons isolate setting and firing practice. CPCB 2015 reports 6.4–10.4 m for operating kilns. |
| Wall height | 10.5 ft (3.2 m) | design | CSE 2017, p. 11 | Manual gives 10–11 ft. |
| Central island, natural-draught zigzag | 192 × 26.5 ft, 32 chambers per side | design | CSE 2017, p. 11 | Width range 25–28 ft. |
| Central island, induced-draught zigzag | 156 × 18 ft, 26 chambers per side | design | CSE 2017, p. 11 |  |
| Gali (end passage) width | 16.5 ft, half the trench | design | CSE 2017, p. 11–12 |  |
| FCBTK circuit length | 200 m on the centreline | design | SDC factsheet 1 | Reported range 180–220 m. The 12 m island width is assumed. |
| Chimney height | FCBTK 30 m; natural zigzag 145 ft (44.2 m); induced zigzag 90 ft (27.4 m) | design | CSE 2017, p. 10, 19, 21 | FCBTK value from GKS 2012, Table 7 (27–30 m). |
| Side flue (nali) spacing | 18 ft, every third chamber | design | CSE 2017, p. 11 | Applied to the FCBTK as an assumption. |
| Side flue inlet | 2.5 × 3 ft | design | CSE 2017, p. 14–15 |  |
| Wicket gates | 6, three per side, about 10 ft wide | design | CSE 2017, p. 18 | Width from the Nepal manual, p. 27. |

## Setting

| Parameter | Value | Label | Source | Note |
|---|---|---|---|---|
| Brick | 9 × 4.5 × 3 in; 3.0 kg fired | design | CSE 2017, p. 10 | Mass: BEE 2022, p. 12, typical for northern India. |
| Chamber length | 6 ft (1.83 m) | design | CSE 2017, p. 11 |  |
| Lines per chamber | Natural 5 (5 in gap); induced 6 (3 in gap) | design | CSE 2017, p. 27 |  |
| Columns across the trench | Natural 4, 6×6, 10, 10, 6×6, 4; induced 4, 6, 6, 7×10, 6, 6, 4 | design | CSE 2017, p. 27–29 | On-edge bricks 3 in thick plus 6 in gaps close to 33 ft, which confirms the reading of the figures. |
| Courses in height | 22, bricks on edge | derived | CSE 2017 | Not stated in the manual. 22 courses at four chambers per day gives 44,000 and 53,900 bricks/day, against the stated 44,000 and 55,000. |
| Zigzag passes across the trench | Natural: triple; induced: single | design | CSE 2017, p. 27 |  |
| Passage (gate) width at chamber ends | 20% of the strip width, at most 1 m | assumed |  |  |
| FCBTK column count | 26 across 33 ft | measured | CPCB 2015 | Reported 23–31 for 8.2–11.6 m trenches. The two- and three-brick column pattern is a simplification of column-blade setting. |

## Operation

| Parameter | Value | Label | Source | Note |
|---|---|---|---|---|
| Fire travel | 7.3 m/day (four chambers) | derived | SDC factsheet 1 | Reported 6–10 m/day for the FCBTK. |
| Fuel-feeding zone | FCBTK 6 ft; zigzag 36 ft (six chambers) | design | GIZ 2023, Sec. 3.3 | CSE 2017, p. 29 also gives six chambers. |
| Feeding duty | FCBTK 25 min per hour; natural zigzag near continuous | measured | GIZ 2023, Sec. 2.4.1 | Induced zigzag 60% is assumed as good practice. The monitored kiln in GKS 2012 fed 5–10 min in every 20–30. |
| Cooling and preheating lengths | FCBTK 80 m and 40 m; zigzag 100 ft and 60 ft | design | Nepal manual, Sec. 8.2.2 | FCBTK lengths from Le Brun (figure caption). |
| Moisture of loaded bricks | 10% of fired mass | measured | GIZ 2023, Sec. 2.2.4 | Consistent with 0.24–0.28 MJ/kg moisture removal in BEE 2022, Table 12. |
| Peak brick temperature target | 1010 °C | measured | GKS 2012 | Monitored kilns: 975–1060 °C (FCBTK), 1000–1036 °C (zigzag). |

## Heat

| Parameter | Value | Label | Source | Note |
|---|---|---|---|---|
| Brick specific heat; conductivity | 1.0 kJ/kg K; 0.6 W/m K | assumed |  |  |
| Heat of clay reactions | 0.20 MJ/kg, 450–650 °C | assumed |  | Depends strongly on clay mineralogy. |
| Ash cover | 8 in (0.20 m), same for all kilns | assumed |  | BEE 2022, p. 34 recommends 10 in. Conductivity 0.25 W/m K is assumed. |
| Floor and wall storage; loss to ground | 0.25 m active layer; deep loss coefficient | calibrated |  | One deep-loss coefficient is shared by all three kilns. |
| Convective heat transfer | Slot-flow Nusselt correlations | assumed |  | Textbook correlations for smooth channels, applied to rough brick passages. |
| Brick surface in effective contact, straight setting | 45%, rising towards 100% with a longer path | calibrated |  | Represents gas that bypasses the bricks along the top and sides. It largely sets the predicted saving from a zigzag setting. |

## Airflow

| Parameter | Value | Label | Source | Note |
|---|---|---|---|---|
| Chimney draught | Buoyancy, g H (ρ ambient − ρ gas) | derived |  | Reproduces the 8.24 mm water quoted in the Nepal manual for 35 m and a 75 °C difference. |
| Induced-draught fan | 436 Pa at 5.06 m³/s, 495 rpm | design | Nepal manual, Sec. 12.2.2 | The curve shape through this point is assumed. |
| Setting resistance | Friction and bend losses with one shared multiplier | calibrated |  | Set so that the natural-draught zigzag draws about three times stoichiometric air, as measured in GKS 2012, Table 4-5 (203% excess). |
| Leakage of cold air | Proportional to local suction | assumed |  |  |

## Combustion

| Parameter | Value | Label | Source | Note |
|---|---|---|---|---|
| Coal heating value | 5500 kcal/kg (23 MJ/kg) | design | Nepal manual, Table 1 |  |
| Unburnt gases | Residence time and feeding duty | calibrated | GKS 2012 | Fitted to incomplete-combustion losses of about 3% (FCBTK), 0.86% (natural zigzag) and 3.6% (intermittently fed forced zigzag). |
| Unburnt solid carbon | 6% (lump coal), 1.5% (powdered coal) | assumed |  | Unburnt coal on the FCBTK floor is described in the sources but not quantified. |

## Emissions

| Parameter | Value | Label | Source | Note |
|---|---|---|---|---|
| CO, PM, PM2.5, black carbon per MJ | Interpolated between measured kilns | calibrated | GKS 2012, Tables 3-12, 4-11 | Three FCBTKs and two zigzag kilns. Reported standard deviations are close to the means. |
| CO2 and SO2 per MJ | 92 g/MJ and 0.4 g/MJ | measured | GKS 2012, Tables 3-12, 4-11 | SO2 depends on coal sulphur, so one value is used for all kilns. |
| Class I share | Spread of peak temperature across the section | calibrated | Cleaner Kilns, p. 13 | Matched to 50–60% (FCBTK) and 80–90% (zigzag). Illustrative. |

## References

- **CSE 2017.** Yadav N. K., Kumar R. (2017). Zigzag Kilns: A Design Manual. Centre for Science and Environment, New Delhi. <https://www.cseindia.org/zigzag-kilns-a-design-manual-8525>
- **BEE 2022.** Greentech Knowledge Solutions, EGSPL (2022). Energy & Resource Mapping of MSME Brick Sector. Bureau of Energy Efficiency, New Delhi. <https://beeindia.gov.in/sites/default/files/Brick_sector_Energy_Mapping.pdf>
- **GKS 2012.** Greentech Knowledge Solutions, Enzen, University of Illinois (2012). Brick Kilns Performance Assessment: A Roadmap for Cleaner Brick Production in India. <https://www.catf.us/wp-content/uploads/2019/10/Brick_Kilns_Performance_Assessment.pdf>
- **Nepal manual.** Design Manual for Improved Brick Kilns in Nepal: induced and natural draught zigzag kilns. <https://weadapt.org/wp-content/uploads/2023/05/design_manual_brick_kilns_nepal.pdf>
- **GIZ 2023.** GIZ (2023). Guidance Document on Environmental Technologies for Brick Kilns in India. <https://www.giz.de/sites/default/files/media/pkb-document/2025-11/2023-brick-kilns-india-guidance-document.pdf>
- **SDC factsheet 1.** Factsheets about Brick Kilns in South and South-East Asia, No. 1: Fixed Chimney Bull’s Trench Kiln. <https://www.shareweb.ch/site/Climate-Change-and-Environment/about%20us/about%20gpcc/Documents/01%20Fixed%20Chimney%20Bulls%20Trench%20Kiln%20(FCBTK).pdf>
- **CPCB 2015.** Kamyotra J. S. (2015). Brick Kilns in India. Central Pollution Control Board, presentation at the Anil Agarwal Dialogue. <https://cdn.cseindia.org/docs/aad2015/11.03.2015%20Brick%20Presentation.pdf>
- **Cleaner Kilns.** Towards Cleaner Brick Kilns in India: a win-win approach based on Zigzag firing technology. Greentech Knowledge Solutions (hosted by BEE SIDHIEE). <https://sidhiee.beeindia.gov.in/pdf/bricks/7.pdf>
- **Le Brun.** Framework for the Energetic Assessment of South and South-East Asia Fixed Chimney Bull’s Trench Kiln (abstract and figure captions consulted). <https://www.researchgate.net/publication/305790589>
