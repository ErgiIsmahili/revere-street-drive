import type { BankName } from '../data/engineLoops';
import type { CarModelId } from './carModels';

/** How whatever drives it turns, and what is between that and the wheels (gearbox.ts). */
export interface Gears {
  idle: number;
  redline: number;
  /** How fast each gear goes at the redline (mph). */
  gears: readonly number[];
  /**
   * How far up it goes with the foot down before the next gear, as a part of the redline. An everyday automatic shifts
   * long before it, which is most of what makes it sound calm.
   */
  revs: number;
  /** Seconds a shift takes, and how much it goes on pulling through one: 0 with a clutch, more with an ordinary automatic. */
  shift: number;
  glide: number;
  /** Blips the throttle to match the revs on the way down through the gears. */
  blips: boolean;
}

/** What sits under the hood, for how it sounds (engineVoice.ts). */
export interface Engine extends Gears {
  /** The cylinders in the order they fire: when, as a part of two turns of the crank, and into which of the two pipes. */
  fires: readonly (readonly [when: number, pipe: 0 | 1])[];
  /** Pipes from the cylinders to where they meet, how much their lengths differ, and from there to the tailpipe (m). */
  header: number;
  uneven: number;
  tail: number;
  /** The muffler lets everything through below this (Hz), and this much of the rest. */
  muffler: number;
  open: number;
  /** How much of the two pipes mix on the way. */
  cross: number;
  /** How loud the air rushing in is, and at which pitch the airbox booms (Hz). */
  intake: number;
  airbox: number;
  /** Ticking of valves and injectors. */
  ticks: number;
  /** Whine of the gears: how often a turn, and how loud. */
  whine: readonly [teeth: number, loud: number];
  turbo?: { whistle: number; lag: number; blowOff: number; flutter: boolean };
  /** Cracks and pops after lifting off: 0 for none, 1 for a lot, and above that they are louder too. */
  pops: number;
  loud: number;
  /**
   * The recording of a real one (src/data/engineLoops.ts), how loud it is, above which note its body takes the edge off at
   * rest (Hz), and how much further up that is with the foot down at the redline.
   */
  tape: { bank: BankName; loud: number; tone: number; opens?: number };
}

/** An electric car: nothing burns, so nothing fires, idles, shifts or pops (motorVoice.ts). */
export interface Motor extends Gears {
  electric: true;
  /** Up to four. They turn a hair apart, which is what makes a hum of them. */
  motors: number;
  loud: number;
}

const evenly = (count: number, pipes: string): Engine['fires'] => [...pipes.repeat(count / pipes.length)].map((pipe, i) => [i / count, pipe === '1' ? 1 : 0]);

/** Two pipes that take turns: V6, straight six, flat six, V12 and a V8 with a flat crank. */
const SIX = evenly(6, '01');
const FLAT_CRANK = evenly(8, '01');
const TWELVE = evenly(12, '01');
/** With the usual crank of a V8, one side fires twice in a row now and then. That is the burble. */
const CHEVY = evenly(8, '01011010');
const AMG = evenly(8, '01001011');
/** Ninety degrees between the two cylinders of a Ducati: a short wait, then a long one. */
const TWIN: Engine['fires'] = [[0, 0], [0.375, 0]];

/**
 * Everyday cars are made to be quiet: a long, closed muffler, little noise from the intake, and shifts at half the redline.
 * This is the 2.5 liter four in most Camrys.
 */
const CAMRY: Engine = {
  fires: evenly(4, '0'), idle: 700, redline: 6600, gears: [36, 62, 96, 128, 155, 190], revs: 0.56, shift: 0.3, glide: 0.55, blips: false,
  header: 0.36, uneven: 0, tail: 2.9, muffler: 380, open: 0.07, cross: 0.5,
  intake: 0.24, airbox: 210, ticks: 0.22, whine: [11, 0.0008], pops: 0, loud: 1.5,
  tape: { bank: 'camry', loud: 0.64, tone: 900 },
};

/** Cars from the street, by what they are. */
const STREET: Record<string, Engine> = {
  // 2 liters, and a little busier
  sedan: { ...CAMRY, idle: 730, redline: 6300, revs: 0.58, tail: 2.7, muffler: 410, open: 0.08, airbox: 230, ticks: 0.26, loud: 1.48, tape: { bank: 'four', loud: 0.7, tone: 850 } },
  hatchback: { ...CAMRY, idle: 760, redline: 6400, revs: 0.6, tail: 2.4, muffler: 450, open: 0.1, airbox: 260, ticks: 0.3, loud: 1.45, tape: { bank: 'four', loud: 0.66, tone: 1200 } },
  // V6
  suv: { ...CAMRY, fires: SIX, idle: 680, redline: 6300, revs: 0.56, header: 0.42, tail: 2.8, muffler: 420, open: 0.08, cross: 0.4, airbox: 200, intake: 0.3, loud: 1.2, tape: { bank: 'six', loud: 0.48, tone: 750 } },
  minivan: { ...CAMRY, fires: SIX, idle: 700, redline: 5800, revs: 0.6, header: 0.4, uneven: 0.1, tail: 3.1, muffler: 440, open: 0.1, cross: 0.4, airbox: 190, intake: 0.3, ticks: 0.36, loud: 1.15, tape: { bank: 'six', loud: 0.48, tone: 900 } },
  // V6 as well, with a longer pipe and a tin box around it
  van: { ...CAMRY, fires: SIX, idle: 690, redline: 5900, revs: 0.6, header: 0.42, uneven: 0.12, tail: 3.6, muffler: 430, open: 0.12, cross: 0.4, airbox: 180, intake: 0.32, ticks: 0.4, loud: 1.18, tape: { bank: 'six', loud: 0.5, tone: 850 } },
  // V8
  pickup: { ...CAMRY, fires: CHEVY, idle: 600, redline: 5600, revs: 0.58, header: 0.42, uneven: 0.2, tail: 3.2, muffler: 470, open: 0.12, cross: 0.25, intake: 0.4, airbox: 170, ticks: 0.3, loud: 1.15, tape: { bank: 'v8', loud: 0.55, tone: 850 } },
};

const ENGINES: Record<Exclude<CarModelId, 'bicycle' | 'yangwangu9'>, Engine> = {
  camry: CAMRY,
  // 2JZ-GTE: 3 liter straight six, two turbos, a loud pipe and a five-speed manual or so
  supra: {
    fires: SIX, idle: 760, redline: 7000, gears: [41, 68, 101, 137, 178], revs: 0.975, shift: 0.24, glide: 0, blips: true,
    header: 0.5, uneven: 0.05, tail: 2.9, muffler: 1000, open: 0.5, cross: 0.34,
    intake: 0.6, airbox: 330, ticks: 0.45, whine: [13, 0.006], turbo: { whistle: 0.9, lag: 0.55, blowOff: 1, flutter: true }, pops: 0.55, loud: 1.1,
    tape: { bank: 'supra', loud: 1, tone: 3200, opens: 0.8 },
  },
  // 937 cc twin
  motorcycle: {
    fires: TWIN, idle: 1350, redline: 10000, gears: [62, 88, 112, 135, 156, 181], revs: 0.975, shift: 0.09, glide: 0, blips: true,
    header: 0.55, uneven: 0.15, tail: 0.8, muffler: 1500, open: 0.5, cross: 0,
    intake: 0.9, airbox: 420, ticks: 0.7, whine: [17, 0.008], pops: 0.35, loud: 1.4,
    tape: { bank: 'ducati', loud: 1, tone: 3400, opens: 0.8 },
  },
  // 5.7 liter V8 from the time of carburetors
  chevyvan: {
    fires: CHEVY, idle: 620, redline: 4700, gears: [38, 65, 98, 132], revs: 0.68, shift: 0.38, glide: 0.4, blips: false,
    header: 0.4, uneven: 0.45, tail: 3.2, muffler: 480, open: 0.16, cross: 0.12,
    intake: 0.55, airbox: 170, ticks: 0.6, whine: [9, 0.003], pops: 0, loud: 1.15,
    tape: { bank: 'v8', loud: 0.56, tone: 900 },
  },
  // 5.7 liter Hemi
  cruiser: {
    fires: CHEVY, idle: 640, redline: 5900, gears: [41, 68, 102, 142, 172], revs: 0.78, shift: 0.2, glide: 0.25, blips: false,
    header: 0.45, uneven: 0.3, tail: 2.7, muffler: 600, open: 0.22, cross: 0.2,
    intake: 0.7, airbox: 210, ticks: 0.4, whine: [11, 0.003], pops: 0, loud: 1.05,
    tape: { bank: 'v8', loud: 0.6, tone: 1400 },
  },
  // 3 liter straight six with a turbo
  bmwx5: {
    fires: SIX, idle: 660, redline: 6500, gears: [34, 56, 84, 110, 140, 168], revs: 0.64, shift: 0.2, glide: 0.5, blips: false,
    header: 0.4, uneven: 0.02, tail: 2.8, muffler: 480, open: 0.12, cross: 0.42,
    intake: 0.45, airbox: 240, ticks: 0.35, whine: [12, 0.002], turbo: { whistle: 0.2, lag: 0.35, blowOff: 0.15, flutter: false }, pops: 0, loud: 1.1,
    tape: { bank: 'six', loud: 0.48, tone: 1100 },
  },
  // 3.6 liter flat six, two turbos
  porsche911: {
    fires: SIX, idle: 820, redline: 7200, gears: [44, 74, 108, 144, 182, 222], revs: 0.975, shift: 0.07, glide: 0, blips: true,
    header: 0.48, uneven: 0.18, tail: 1.1, muffler: 1150, open: 0.42, cross: 0.1,
    intake: 0.9, airbox: 380, ticks: 0.7, whine: [19, 0.01], turbo: { whistle: 0.6, lag: 0.4, blowOff: 0.5, flutter: false }, pops: 0.35, loud: 0.95,
    tape: { bank: 'porsche', loud: 1.05, tone: 3400, opens: 0.8 },
  },
  // 4 liter V8, two turbos between the banks
  amggt: {
    fires: AMG, idle: 720, redline: 7000, gears: [45, 72, 104, 142, 178, 216], revs: 0.975, shift: 0.09, glide: 0, blips: true,
    header: 0.4, uneven: 0.25, tail: 2.1, muffler: 980, open: 0.5, cross: 0.06,
    intake: 0.65, airbox: 260, ticks: 0.4, whine: [13, 0.005], turbo: { whistle: 0.3, lag: 0.35, blowOff: 0.3, flutter: false }, pops: 0.9, loud: 1,
    tape: { bank: 'amg', loud: 1.05, tone: 3000, opens: 0.8 },
  },
  // 4.5 liter V8 with a flat crank, up to 9,000
  ferrari458: {
    fires: FLAT_CRANK, idle: 950, redline: 9000, gears: [48, 72, 100, 132, 168, 210], revs: 0.975, shift: 0.06, glide: 0, blips: true,
    header: 0.6, uneven: 0.03, tail: 1.3, muffler: 1900, open: 0.62, cross: 0.12,
    intake: 1, airbox: 460, ticks: 0.4, whine: [21, 0.008], pops: 0.4, loud: 0.85,
    tape: { bank: 'ferrari', loud: 1.1, tone: 3800, opens: 0.9 },
  },
  // 6.5 liter V12
  aventador: {
    fires: TWELVE, idle: 900, redline: 8500, gears: [49, 76, 108, 142, 182, 228], revs: 0.975, shift: 0.08, glide: 0, blips: true,
    header: 0.65, uneven: 0.05, tail: 1.1, muffler: 1800, open: 0.6, cross: 0.1,
    intake: 1, airbox: 400, ticks: 0.4, whine: [17, 0.009], pops: 0.7, loud: 0.72,
    tape: { bank: 'lambo', loud: 1.15, tone: 3400, opens: 0.8 },
  },
  // 3.8 liter V8 with two turbos, and a race car's straight-cut gears
  mclarenp1: {
    fires: FLAT_CRANK, idle: 1050, redline: 8300, gears: [52, 80, 114, 150, 188, 232], revs: 0.975, shift: 0.05, glide: 0, blips: true,
    header: 0.45, uneven: 0.05, tail: 0.9, muffler: 1700, open: 0.66, cross: 0.08,
    intake: 0.7, airbox: 420, ticks: 0.35, whine: [23, 0.028], turbo: { whistle: 0.75, lag: 0.3, blowOff: 0.8, flutter: false }, pops: 0.6, loud: 0.85,
    tape: { bank: 'mclaren', loud: 1.15, tone: 3400, opens: 0.8 },
  },
  // 5.2 liter V8 with a supercharger and the usual crank, and two clutches
  shelbygt500: {
    fires: CHEVY, idle: 760, redline: 7500, gears: [50, 78, 108, 142, 178, 212, 250], revs: 0.975, shift: 0.08, glide: 0, blips: true,
    header: 0.42, uneven: 0.35, tail: 2.6, muffler: 900, open: 0.5, cross: 0.1,
    intake: 0.8, airbox: 230, ticks: 0.45, whine: [15, 0.006], pops: 0.6, loud: 1,
    tape: { bank: 'shelby', loud: 1.1, tone: 2900, opens: 0.8 },
  },
  // 5 liter V8 with a supercharger, and an automatic
  jaguarftype: {
    fires: AMG, idle: 680, redline: 6500, gears: [43, 65, 97, 122, 158, 204, 243, 290], revs: 0.975, shift: 0.14, glide: 0.15, blips: true,
    header: 0.45, uneven: 0.3, tail: 2.3, muffler: 1100, open: 0.55, cross: 0.08,
    intake: 0.6, airbox: 240, ticks: 0.35, whine: [13, 0.005], pops: 1.6, loud: 1,
    tape: { bank: 'jaguar', loud: 1.05, tone: 2900, opens: 0.8 },
  },
};

/** Four motors, one at each wheel, and one gear for all of it. */
const YANGWANG: Motor = { electric: true, motors: 4, idle: 300, redline: 21000, gears: [194], revs: 1, shift: 0, glide: 1, blips: false, loud: 1.75 };

/** One for the front wheels and one for the rear ones, and one gear as well. Made for getting around: quieter than that. */
const TESLA: Motor = { electric: true, motors: 2, idle: 260, redline: 18000, gears: [162], revs: 1, shift: 0, glide: 1, blips: false, loud: 1.5 };
/** Cars found on the street that run on it. */
const TESLAS: readonly string[] = ['sedan_model3', 'suv_modely'];

/** Whether a car has no engine, and so no exhaust either. */
export const isElectric = (id: CarModelId, street?: string): boolean => {
  const engine = engineOf(id, street);
  return engine !== null && 'electric' in engine;
};

const longer = new Map<Engine | Motor, Map<number, Engine | Motor>>();

/** With gears long enough for a car that is tuned to go `top` mph: the first stays as it is, and the last is just enough. */
function geared<E extends Engine | Motor>(engine: E, top: number): E {
  const { gears } = engine;
  const last = gears.length - 1;
  const more = (top * 1.04) / gears[last] - 1;
  if (more <= 0) return engine;
  let known = longer.get(engine);
  if (!known) longer.set(engine, (known = new Map()));
  let own = known.get(top);
  if (!own) known.set(top, (own = { ...engine, gears: gears.map((mph, i) => mph * (1 + (more * (last ? i : 1)) / (last || 1))) }));
  return own as E;
}

/**
 * Null for the bicycle. `street` is the car found on the street (npcVehicleFleet.ts), which only drives like `id`. `top` is
 * how fast it goes (mph), for one that may be tuned.
 */
export function engineOf(id: CarModelId, street?: string, top = 0): Engine | Motor | null {
  if (id === 'bicycle') return null;
  if (id === 'yangwangu9') return geared(YANGWANG, top);
  if (street && TESLAS.includes(street)) return TESLA;
  return street ? (STREET[street.split('_')[0]] ?? STREET.sedan) : geared(ENGINES[id], top);
}
