/** Property correlations and closures. All temperatures in °C unless noted. */
import { hydraulics, type Hydraulics, type Setting } from './setting';

export const SIGMA = 5.670e-8;
export const G = 9.81;
export const LHV = 23.0e6; // J/kg coal
export const AIR_PER_J = 0.335e-6; // kg stoichiometric air per J of coal
export const CP_GAS = 1090;
export const CP_BRICK = 1000;
export const K_BRICK = 0.6;
export const H_FG = 2.5e6;
export const REACTION = 0.20e6;
export const DRY: [number, number] = [60, 130];
export const REACT: [number, number] = [450, 650];

/** Constants tuned against published values. See docs/MODEL.md. */
export const CAL = {
  friction: 1.0,
  deepLoss: 1.5, // W/m²K from floor and walls to the ground
  leak: 7.0e-4, // kg/s per metre of trench per Pa^0.5 of suction (orifice law)
  nusselt: 1.0,
  contactStraight: 0.45, // share of brick surface in effective contact, straight passage
  burnRef: 2.6, // Damköhler-type group for the baseline FCBTK
  trappedLump: 0.06,
  trappedPowder: 0.015,
};

export const density = (T: number): number => 352.9 / (T + 273.15);
export const viscosity = (T: number): number => 1.716e-5 * Math.pow((T + 273.15) / 273.15, 0.7);
export const conductivity = (T: number): number => 0.0242 * Math.pow((T + 273.15) / 273.15, 0.82);

/** Overall gas-to-brick coefficient for a channel, W/m²K. */
export function gasBrickU(h: Hydraulics, flow: number, T: number, products: number): number {
  const mu = viscosity(T), k = conductivity(T);
  const Re = Math.max(1, flow * h.Dh / (h.area * mu));
  const Pr = 0.7, x = h.Dh / h.runLength;
  const gz = x * Re * Pr;
  const lam = 7.54 + 0.03 * gz / (1 + 0.016 * Math.pow(gz, 2 / 3));
  const turb = 0.023 * Math.pow(Re, 0.8) * Math.pow(Pr, 0.4) * (1 + Math.pow(x, 2 / 3));
  const Nu = Math.pow(lam ** 4 + turb ** 4, 0.25) * CAL.nusselt;
  const emissivity = Math.min(0.2, 0.10 * Math.sqrt(h.Dh / 0.25)) * products;
  const TK = T + 273.15;
  const hTot = Nu * k / h.Dh + 4 * SIGMA * emissivity * TK ** 3;
  return 1 / (1 / hTot + h.halfThickness / (3 * K_BRICK));
}

/**
 * Share of the swept surface that exchanges heat effectively. In a straight
 * setting much of the gas runs along the top and side passages; every turn of a
 * zigzag remixes the stream.
 */
export const contact = (tortuosity: number): number => 1 - (1 - CAL.contactStraight) / tortuosity ** 2;

/** Pressure gradient in the setting, Pa per metre of trench. */
export function pressureGradient(h: Hydraulics, flow: number, T: number): number {
  const rho = density(T), v = flow / (rho * h.area);
  const Re = Math.max(20, rho * v * h.Dh / viscosity(T));
  const f = 96 / Re + 0.04; // slot laminar term plus rough-wall term
  return CAL.friction * 0.5 * rho * v * v * (f * h.tortuosity / h.Dh + h.minorPerM);
}

/** Chimney draught, Pa. */
export const chimneyDraught = (height: number, Tgas: number, Tamb: number): number =>
  Math.max(0, G * height * (density(Tamb) - density(Tgas)));

/** Fan pressure rise, Pa, through 436 Pa at 5.06 m³/s at the design speed. */
export function fanPressure(speed: number, Q: number): number {
  if (speed <= 0) return 0;
  const shutOff = 650, b = (650 - 436) / 5.06 ** 2;
  return Math.max(0, shutOff * speed * speed - b * Q * Q);
}

/** Fraction of fuel energy that leaves as unburnt gas. */
export function unburntGas(h: Hydraulics, flow: number, T: number, feedLength: number, duty: number, lambda: number): number {
  const v = flow / (density(T) * h.area);
  const residence = Math.max(0.05, h.tortuosity * feedLength / v);
  const Da = CAL.burnRef * Math.pow(residence / 1.75, 0.12) * Math.pow(Math.max(0.05, duty) / (25 / 60), 0.2);
  const starved = Math.max(0, 1.3 - lambda) * 0.6;
  return Math.min(0.4, 0.4 * Math.exp(-Da) + starved);
}

/** Relative capture of particles in the setting; 1 for a straight path. */
export const capture = (tortuosity: number): number => Math.pow(tortuosity, -1);

export interface Emissions { co2: number; co: number; pm: number; pm25: number; bc: number; so2: number }

/** Emission factors in g per MJ of fuel. Interpolates between monitored kilns. */
export function emissionFactors(unburnt: number, tortuosity: number): Emissions {
  const c = unburnt * capture(tortuosity);
  return {
    co2: 92 * (1 - unburnt * 0.6),
    co: 59 * unburnt,
    pm: 0.10 + 18 * c,
    pm25: 0.11 + 1.0 * c,
    bc: 0.02 + 2.65 * c,
    so2: 0.4,
  };
}

/** Standard deviation of peak temperature over the trench section, °C. */
export const sectionSpread = (tortuosity: number): number => 63 * Math.pow(Math.min(tortuosity, 3), -0.6);

const erf = (x: number): number => {
  const t = 1 / (1 + 0.3275911 * Math.abs(x));
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x);
  return x >= 0 ? y : -y;
};

/** Share of bricks whose peak falls within 50 °C of the ideal 1010 °C. */
export function classIShare(peak: number, tortuosity: number): number {
  const sd = sectionSpread(tortuosity) * Math.SQRT2;
  const share = 0.5 * (erf((1060 - peak) / sd) - erf((960 - peak) / sd));
  return Math.min(0.92, Math.max(0, share));
}

export const settingHydraulics = (setting: Setting, width: number, straight: boolean): Hydraulics =>
  hydraulics(straight ? { arrangement: 'straight', lines: setting.lines, columnGap: 7.7 * 0.0254 } : setting, width);
