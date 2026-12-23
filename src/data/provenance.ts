import type { SourceKey } from './sources';

/**
 * How far a number can be trusted.
 *  measured   reported from field monitoring of operating kilns
 *  design     recommended or typical value in a design manual or guidance document
 *  derived    arithmetic on measured or design values (shown in the note)
 *  calibrated tuned here so that baseline kilns reproduce published values
 *  assumed    engineering estimate or illustrative choice; no kiln-specific source
 */
export type Evidence = 'measured' | 'design' | 'derived' | 'calibrated' | 'assumed';

export interface Provenance {
  group: 'Geometry' | 'Setting' | 'Operation' | 'Heat' | 'Airflow' | 'Combustion' | 'Emissions';
  name: string;
  value: string;
  evidence: Evidence;
  source?: SourceKey;
  where?: string;
  note?: string;
}

export const PROVENANCE: Provenance[] = [
  // Geometry
  { group: 'Geometry', name: 'Trench (dug) width', value: '33 ft (10.06 m), all three kilns', evidence: 'design', source: 'CSE2017', where: 'p. 10, 22', note: 'Held equal so that comparisons isolate setting and firing practice. CPCB 2015 reports 6.4–10.4 m for operating kilns.' },
  { group: 'Geometry', name: 'Wall height', value: '10.5 ft (3.2 m)', evidence: 'design', source: 'CSE2017', where: 'p. 11', note: 'Manual gives 10–11 ft.' },
  { group: 'Geometry', name: 'Central island, natural-draught zigzag', value: '192 × 26.5 ft, 32 chambers per side', evidence: 'design', source: 'CSE2017', where: 'p. 11', note: 'Width range 25–28 ft.' },
  { group: 'Geometry', name: 'Central island, induced-draught zigzag', value: '156 × 18 ft, 26 chambers per side', evidence: 'design', source: 'CSE2017', where: 'p. 11' },
  { group: 'Geometry', name: 'Gali (end passage) width', value: '16.5 ft, half the trench', evidence: 'design', source: 'CSE2017', where: 'p. 11–12' },
  { group: 'Geometry', name: 'FCBTK circuit length', value: '200 m on the centreline', evidence: 'design', source: 'FACTSHEET', note: 'Reported range 180–220 m. The 12 m island width is assumed.' },
  { group: 'Geometry', name: 'Chimney height', value: 'FCBTK 30 m; natural zigzag 145 ft (44.2 m); induced zigzag 90 ft (27.4 m)', evidence: 'design', source: 'CSE2017', where: 'p. 10, 19, 21', note: 'FCBTK value from GKS 2012, Table 7 (27–30 m).' },
  { group: 'Geometry', name: 'Side flue (nali) spacing', value: '18 ft, every third chamber', evidence: 'design', source: 'CSE2017', where: 'p. 11', note: 'Applied to the FCBTK as an assumption.' },
  { group: 'Geometry', name: 'Side flue inlet', value: '2.5 × 3 ft', evidence: 'design', source: 'CSE2017', where: 'p. 14–15' },
  { group: 'Geometry', name: 'Wicket gates', value: '6, three per side, about 10 ft wide', evidence: 'design', source: 'CSE2017', where: 'p. 18', note: 'Width from the Nepal manual, p. 27.' },
  // Setting
  { group: 'Setting', name: 'Brick', value: '9 × 4.5 × 3 in; 3.0 kg fired', evidence: 'design', source: 'CSE2017', where: 'p. 10', note: 'Mass: BEE 2022, p. 12, typical for northern India.' },
  { group: 'Setting', name: 'Chamber length', value: '6 ft (1.83 m)', evidence: 'design', source: 'CSE2017', where: 'p. 11' },
  { group: 'Setting', name: 'Lines per chamber', value: 'Natural 5 (5 in gap); induced 6 (3 in gap)', evidence: 'design', source: 'CSE2017', where: 'p. 27' },
  { group: 'Setting', name: 'Columns across the trench', value: 'Natural 4, 6×6, 10, 10, 6×6, 4; induced 4, 6, 6, 7×10, 6, 6, 4', evidence: 'design', source: 'CSE2017', where: 'p. 27–29', note: 'On-edge bricks 3 in thick plus 6 in gaps close to 33 ft, which confirms the reading of the figures.' },
  { group: 'Setting', name: 'Courses in height', value: '22, bricks on edge', evidence: 'derived', source: 'CSE2017', note: 'Not stated in the manual. 22 courses at four chambers per day gives 44,000 and 53,900 bricks/day, against the stated 44,000 and 55,000.' },
  { group: 'Setting', name: 'Zigzag passes across the trench', value: 'Natural: triple; induced: single', evidence: 'design', source: 'CSE2017', where: 'p. 27' },
  { group: 'Setting', name: 'Passage (gate) width at chamber ends', value: '20% of the strip width, at most 1 m', evidence: 'assumed' },
  { group: 'Setting', name: 'FCBTK column count', value: '26 across 33 ft', evidence: 'measured', source: 'CPCB2015', note: 'Reported 23–31 for 8.2–11.6 m trenches. The two- and three-brick column pattern is a simplification of column-blade setting.' },
  // Operation
  { group: 'Operation', name: 'Fire travel', value: '7.3 m/day (four chambers)', evidence: 'derived', source: 'FACTSHEET', note: 'Reported 6–10 m/day for the FCBTK.' },
  { group: 'Operation', name: 'Fuel-feeding zone', value: 'FCBTK 6 ft; zigzag 36 ft (six chambers)', evidence: 'design', source: 'GIZ2023', where: 'Sec. 3.3', note: 'CSE 2017, p. 29 also gives six chambers.' },
  { group: 'Operation', name: 'Feeding duty', value: 'FCBTK 25 min per hour; natural zigzag near continuous', evidence: 'measured', source: 'GIZ2023', where: 'Sec. 2.4.1', note: 'Induced zigzag 60% is assumed as good practice. The monitored kiln in GKS 2012 fed 5–10 min in every 20–30.' },
  { group: 'Operation', name: 'Cooling and preheating lengths', value: 'FCBTK 80 m and 40 m; zigzag 100 ft and 60 ft', evidence: 'design', source: 'NEPAL', where: 'Sec. 8.2.2', note: 'FCBTK lengths from Le Brun (figure caption).' },
  { group: 'Operation', name: 'Moisture of loaded bricks', value: '10% of fired mass', evidence: 'measured', source: 'GIZ2023', where: 'Sec. 2.2.4', note: 'Consistent with 0.24–0.28 MJ/kg moisture removal in BEE 2022, Table 12.' },
  { group: 'Operation', name: 'Peak brick temperature target', value: '1010 °C', evidence: 'measured', source: 'GKS2012', note: 'Monitored kilns: 975–1060 °C (FCBTK), 1000–1036 °C (zigzag).' },
  // Heat
  { group: 'Heat', name: 'Brick specific heat; conductivity', value: '1.0 kJ/kg K; 0.6 W/m K', evidence: 'assumed' },
  { group: 'Heat', name: 'Heat of clay reactions', value: '0.20 MJ/kg, 450–650 °C', evidence: 'assumed', note: 'Depends strongly on clay mineralogy.' },
  { group: 'Heat', name: 'Ash cover', value: '8 in (0.20 m), same for all kilns', evidence: 'assumed', note: 'BEE 2022, p. 34 recommends 10 in. Conductivity 0.25 W/m K is assumed.' },
  { group: 'Heat', name: 'Floor and wall storage; loss to ground', value: '0.25 m active layer; deep loss coefficient', evidence: 'calibrated', note: 'One deep-loss coefficient is shared by all three kilns.' },
  { group: 'Heat', name: 'Convective heat transfer', value: 'Slot-flow Nusselt correlations', evidence: 'assumed', note: 'Textbook correlations for smooth channels, applied to rough brick passages.' },
  { group: 'Heat', name: 'Brick surface in effective contact, straight setting', value: '45%, rising towards 100% with a longer path', evidence: 'calibrated', note: 'Represents gas that bypasses the bricks along the top and sides. It largely sets the predicted saving from a zigzag setting.' },
  // Airflow
  { group: 'Airflow', name: 'Chimney draught', value: 'Buoyancy, g H (ρ ambient − ρ gas)', evidence: 'derived', note: 'Reproduces the 8.24 mm water quoted in the Nepal manual for 35 m and a 75 °C difference.' },
  { group: 'Airflow', name: 'Induced-draught fan', value: '436 Pa at 5.06 m³/s, 495 rpm', evidence: 'design', source: 'NEPAL', where: 'Sec. 12.2.2', note: 'The curve shape through this point is assumed.' },
  { group: 'Airflow', name: 'Setting resistance', value: 'Friction and bend losses with one shared multiplier', evidence: 'calibrated', note: 'Set so that the natural-draught zigzag draws about three times stoichiometric air, as measured in GKS 2012, Table 4-5 (203% excess).' },
  { group: 'Airflow', name: 'Leakage of cold air', value: 'Proportional to local suction', evidence: 'assumed' },
  // Combustion
  { group: 'Combustion', name: 'Coal heating value', value: '5500 kcal/kg (23 MJ/kg)', evidence: 'design', source: 'NEPAL', where: 'Table 1' },
  { group: 'Combustion', name: 'Unburnt gases', value: 'Residence time and feeding duty', evidence: 'calibrated', source: 'GKS2012', note: 'Fitted to incomplete-combustion losses of about 3% (FCBTK), 0.86% (natural zigzag) and 3.6% (intermittently fed forced zigzag).' },
  { group: 'Combustion', name: 'Unburnt solid carbon', value: '6% (lump coal), 1.5% (powdered coal)', evidence: 'assumed', note: 'Unburnt coal on the FCBTK floor is described in the sources but not quantified.' },
  // Emissions
  { group: 'Emissions', name: 'CO, PM, PM2.5, black carbon per MJ', value: 'Interpolated between measured kilns', evidence: 'calibrated', source: 'GKS2012', where: 'Tables 3-12, 4-11', note: 'Three FCBTKs and two zigzag kilns. Reported standard deviations are close to the means.' },
  { group: 'Emissions', name: 'CO2 and SO2 per MJ', value: '92 g/MJ and 0.4 g/MJ', evidence: 'measured', source: 'GKS2012', where: 'Tables 3-12, 4-11', note: 'SO2 depends on coal sulphur, so one value is used for all kilns.' },
  { group: 'Emissions', name: 'Class I share', value: 'Spread of peak temperature across the section', evidence: 'calibrated', source: 'BEEZZ', where: 'p. 13', note: 'Matched to 50–60% (FCBTK) and 80–90% (zigzag). Illustrative.' },
];

/** Published ranges that the baseline kilns are compared with. */
export const TARGETS = {
  fcbtk: { sec: [1.1, 1.46], secMean: 1.34, flueT: [52, 128], classI: [0.5, 0.6] },
  ndzz: { sec: [1.02, 1.21], secMean: 1.11, flueT: [65, 163], classI: [0.8, 0.9] },
  idzz: { sec: [0.95, 1.2], secMean: 1.03, flueT: [100, 110], classI: [0.8, 0.9] },
} as const;
