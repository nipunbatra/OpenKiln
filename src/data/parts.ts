import type { SourceKey } from './sources';
import type { KilnId } from '../sim/kilns';

export interface Part {
  title: string;
  body: string;
  /** Extra sentence for one technology. */
  only?: Partial<Record<KilnId, string>>;
  sources?: SourceKey[];
}

export const PARTS: Record<string, Part> = {
  trench: {
    title: 'Trench (dug)',
    body: 'The annular space in which bricks are stacked, fired and unloaded. It has no permanent roof: the stacked bricks carry a temporary cover of ash. All three kilns here use a 33 ft trench, so differences in the results come from the setting and the firing practice.',
    sources: ['CSE2017', 'CPCB2015'],
  },
  island: {
    title: 'Central island (miyan)',
    body: 'An earth-filled platform bounded by the inner trench wall. It carries the chimney and contains the flue ducts. Its length sets the number of chambers.',
    only: { ndzz: 'Here it is 192 ft long, which gives 32 chambers on each side.', idzz: 'Here it is 156 ft long, which gives 26 chambers on each side. An 18 ft width is enough because the chimney is smaller.' },
    sources: ['CSE2017'],
  },
  outerWall: {
    title: 'Outer wall and earth bank',
    body: 'A masonry wall backed by earth. The bank supports the wall, insulates the trench and gives workers a route to the top of the kiln.',
    sources: ['CSE2017', 'NEPAL'],
  },
  gate: {
    title: 'Wicket gate',
    body: 'An opening in the outer wall through which bricks enter and leave. It is bricked up while the adjoining chambers are in the fire circuit. A cavity filled with ash reduces heat loss and cold-air leakage.',
    sources: ['CSE2017', 'BEE2022'],
  },
  chimney: {
    title: 'Chimney',
    body: 'Hot gas is lighter than the surrounding air, so the column in the chimney draws air through the whole kiln. The draught grows with chimney height and with flue gas temperature.',
    only: {
      fcbtk: 'The kiln has no other source of draught. Its modest height is sufficient for a straight, open setting.',
      ndzz: 'The zigzag path needs more draught, so natural-draught kilns use a taller chimney, about 120 to 145 ft.',
      idzz: 'A fan supplies most of the pressure. The chimney mainly disperses the flue gas, and 90 ft is the regulatory minimum at this capacity.',
    },
    sources: ['CSE2017', 'GIZ2023'],
  },
  mainFlue: {
    title: 'Main flue (main nali)',
    body: 'The duct along the island that collects gas from the side flues and leads it to the chimney. Air leaking into it weakens the draught.',
    sources: ['CSE2017'],
  },
  sideFlue: {
    title: 'Side flue (side nali)',
    body: 'A duct from the inner trench wall to the main flue. Only the flues just ahead of the preheating zone are open. As the fire advances, the next flue is opened and the last one is closed, which produces the small steps visible in the pressure plot.',
    sources: ['CSE2017'],
  },
  shunt: {
    title: 'Shunt',
    body: 'A movable steel duct on the island that joins an open side flue to the main flue. Workers shift it as the fire advances. A closed joint matters, because leakage here dilutes the draught.',
    sources: ['CSE2017'],
  },
  damper: {
    title: 'Damper sheet',
    body: 'A sheet of metal, cloth, paper or plastic that closes the trench just beyond the open flues. It stops cold air from entering from the loading side, so that air must come through the cooling zone. It is moved forward about once a day.',
    sources: ['GIZ2023'],
  },
  ash: {
    title: 'Ash and brick-dust cover',
    body: 'A temporary roof laid on the stacked bricks. It insulates the kiln and seals it against cold air. Guidance for efficient kilns recommends a 10 in layer.',
    sources: ['BEE2022', 'GIZ2023'],
  },
  feedHole: {
    title: 'Fuel-feeding holes',
    body: 'Holes through the ash cover, closed by iron lids. Firemen lift the lid and drop measured quantities of fuel onto hot bricks, where it ignites. Rows in use glow in the model.',
    only: {
      fcbtk: 'Two or three rows are fed at a time, for 20 to 30 minutes in each hour. The feeding zone is only 3 to 6 ft long.',
      ndzz: 'Six chambers, about 36 ft, are fed in small quantities and almost continuously.',
      idzz: 'Six chambers, about 36 ft, are fed with powdered coal.',
    },
    sources: ['GIZ2023', 'CSE2017'],
  },
  bricks: {
    title: 'Brick setting',
    body: 'The stacking pattern is the heat exchanger. Gaps between bricks form the air passages and set the contact area, the air speed and the flow resistance.',
    only: {
      fcbtk: 'Columns stand in line with the direction of travel, so air passes straight between them. The model simplifies the column-blade pattern used in practice.',
      ndzz: 'Each 6 ft chamber has five lines of bricks with 5 in gaps. The last line is closed except at passages that alternate from side to side, in a triple zigzag.',
      idzz: 'Each 6 ft chamber has six lines with 3 in gaps, and one passage that alternates between the two walls. The dense setting raises output and flow resistance.',
    },
    sources: ['CSE2017'],
  },
  fan: {
    title: 'Induced-draught fan',
    body: 'Draws flue gas from the main flue and delivers it to the chimney. It provides roughly 50 mm of water column, several times what a chimney can supply, but it needs electricity or diesel.',
    sources: ['GIZ2023', 'NEPAL'],
  },
  feedZone: {
    title: 'Firing zone',
    body: 'Fuel burns among bricks at about 1000 °C. The bricks do not move. The zone advances 6 to 10 m a day because new rows are fed ahead and old rows are left to cool.',
    only: { fcbtk: 'Volatile matter has little time to mix and burn in this short zone.', ndzz: 'A zone six times longer gives volatile matter time to burn.', idzz: 'A zone six times longer gives volatile matter time to burn.' },
    sources: ['FACTSHEET', 'GKS2012', 'GIZ2023'],
  },
  preheat: {
    title: 'Preheating zone',
    body: 'Combustion gas passes through green bricks before leaving by the side flues. It drives off moisture and warms the bricks, so less fuel is needed when the fire reaches them.',
    sources: ['GKS2012'],
  },
  cooling: {
    title: 'Cooling zone',
    body: 'Fresh air enters through fired bricks. It cools them for unloading and arrives at the fire already hot. This recovery is the reason a moving-fire kiln uses far less fuel than a batch kiln.',
    sources: ['GKS2012'],
  },
  loading: {
    title: 'Loading',
    body: 'Green bricks are stacked by hand ahead of the fire. The stacking pattern is fixed here and cannot be corrected once the chamber is covered.',
    sources: ['FACTSHEET'],
  },
  unloading: {
    title: 'Unloading',
    body: 'Cooled bricks are removed behind the fire and sorted by quality. The open end of the stack is where combustion air enters.',
    sources: ['FACTSHEET', 'GIZ2023'],
  },
  clay: {
    title: 'Clay preparation',
    body: 'Clay is dug near the kiln, soaked and mixed to an even consistency.',
    sources: ['GIZ2023'],
  },
  moulding: {
    title: 'Moulding ground',
    body: 'Most kilns mould by hand. A fresh green brick holds about 25% water. In the model, bricks lighten as they dry.',
    sources: ['GIZ2023'],
  },
  drying: {
    title: 'Drying stacks',
    body: 'Green bricks dry in open lattice rows for 3 to 10 days, to about 10% moisture. The water that remains must be evaporated in the kiln at the expense of fuel.',
    sources: ['GIZ2023'],
  },
  stock: {
    title: 'Fired-brick yard',
    body: 'Fired bricks are graded and loaded for transport. Zigzag kilns report 80 to 90% class I bricks, against 50 to 60% for the FCBTK.',
    sources: ['BEEZZ'],
  },
  coal: {
    title: 'Coal store',
    body: 'Coal is broken or powdered before feeding. Fine fuel burns quickly and completely; lumps can fall to the floor and stay partly unburnt.',
    sources: ['BEEZZ'],
  },
  workers: {
    title: 'Workers',
    body: 'Moulders, loaders, firemen and unloaders work at the same time in different parts of the site. The number shown is illustrative.',
  },
  huts: { title: 'Worker housing and store', body: 'Illustrative buildings. Seasonal workers commonly live at the kiln during the dry-season campaign.' },
  yard: { title: 'Site', body: 'The surrounding fields, track and yard are illustrative. They are modelled on kilns in the Indo-Gangetic plain and do not depict a specific site.' },
};

export interface ProcessStage { key: 'clay' | 'moulding' | 'drying' | 'loading' | 'preheating' | 'firing' | 'cooling' | 'unloading'; title: string; part: string; text: string }

export const STAGES: ProcessStage[] = [
  { key: 'clay', title: 'Clay preparation', part: 'clay', text: 'Clay is dug close to the kiln, soaked and mixed.' },
  { key: 'moulding', title: 'Moulding', part: 'moulding', text: 'Bricks are moulded by hand at about 25% moisture and left on the ground to firm up.' },
  { key: 'drying', title: 'Drying', part: 'drying', text: 'Open rows air-dry for 3 to 10 days, to about 10% moisture.' },
  { key: 'loading', title: 'Loading', part: 'loading', text: 'Green bricks are stacked ahead of the fire in the pattern that will guide the air.' },
  { key: 'preheating', title: 'Preheating', part: 'preheat', text: 'Flue gas dries and heats the bricks before it leaves through the side flues.' },
  { key: 'firing', title: 'Firing', part: 'feedZone', text: 'Fuel is fed from above. Bricks stay in place while the fire moves past them.' },
  { key: 'cooling', title: 'Cooling', part: 'cooling', text: 'Incoming air cools the fired bricks and carries their heat back to the fire.' },
  { key: 'unloading', title: 'Unloading', part: 'unloading', text: 'Cooled bricks are taken out, and the empty trench is ready to be loaded again.' },
];
