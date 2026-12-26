import type { CarModelId } from './carModels';

/** What sits under the hood, for how it sounds (engineVoice.ts) and shifts (gearbox.ts). */
export interface Engine {
  /** The cylinders in the order they fire: when, as a part of two turns of the crank, and into which of the two pipes. */
  fires: readonly (readonly [when: number, pipe: 0 | 1])[];
  idle: number;
  redline: number;
  /** How fast each gear goes at the redline (mph). */
  gears: readonly number[];
  /** Seconds a shift takes. */
  shift: number;
  /** Blips the throttle to match the revs on the way down through the gears. */
  blips: boolean;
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
  /** Cracks and pops after lifting off, 0 to 1. */
  pops: number;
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

const CAMRY: Engine = {
  fires: SIX, idle: 680, redline: 6600, gears: [36, 62, 96, 128, 155, 190], shift: 0.2, blips: false,
  header: 0.42, uneven: 0.12, tail: 2.6, muffler: 620, open: 0.3, cross: 0.2,
  intake: 0.75, airbox: 290, ticks: 0.5, whine: [11, 0.004], pops: 0, loud: 1.35,
};

/** Cars from the street, by what they are. */
const FOUR: Engine = {
  ...CAMRY, fires: evenly(4, '0'), idle: 740, redline: 6300, header: 0.36, uneven: 0.2, tail: 2.9, muffler: 520, open: 0.26, cross: 0, airbox: 240,
};

const ENGINES: Record<Exclude<CarModelId, 'bicycle'>, Engine> = {
  // 3.5 liter V6
  camry: CAMRY,
  // 2JZ-GTE: 3 liter straight six, two turbos, a loud pipe and a five-speed manual or so
  supra: {
    fires: SIX, idle: 760, redline: 7000, gears: [41, 68, 101, 137, 178], shift: 0.24, blips: true,
    header: 0.5, uneven: 0.05, tail: 2.9, muffler: 1000, open: 0.5, cross: 0.34,
    intake: 0.6, airbox: 330, ticks: 0.45, whine: [13, 0.006], turbo: { whistle: 0.9, lag: 0.55, blowOff: 1, flutter: true }, pops: 0.55, loud: 1.1,
  },
  // 937 cc twin
  motorcycle: {
    fires: TWIN, idle: 1350, redline: 10000, gears: [62, 88, 112, 135, 156, 181], shift: 0.09, blips: true,
    header: 0.55, uneven: 0.15, tail: 0.8, muffler: 1500, open: 0.5, cross: 0,
    intake: 0.9, airbox: 420, ticks: 0.7, whine: [17, 0.008], pops: 0.35, loud: 1.4,
  },
  // 5.7 liter V8 from the time of carburetors
  chevyvan: {
    fires: CHEVY, idle: 620, redline: 4700, gears: [38, 65, 98, 132], shift: 0.32, blips: false,
    header: 0.4, uneven: 0.45, tail: 3.2, muffler: 560, open: 0.32, cross: 0.12,
    intake: 0.7, airbox: 180, ticks: 0.6, whine: [9, 0.004], pops: 0.05, loud: 1.25,
  },
  // 5.7 liter Hemi
  cruiser: {
    fires: CHEVY, idle: 640, redline: 5900, gears: [41, 68, 102, 142, 172], shift: 0.18, blips: false,
    header: 0.45, uneven: 0.3, tail: 2.7, muffler: 760, open: 0.4, cross: 0.15,
    intake: 0.8, airbox: 220, ticks: 0.45, whine: [11, 0.005], pops: 0.1, loud: 1.15,
  },
  // 3 liter straight six with a turbo
  bmwx5: {
    fires: SIX, idle: 660, redline: 6500, gears: [34, 56, 84, 110, 140, 168], shift: 0.13, blips: true,
    header: 0.4, uneven: 0.06, tail: 2.8, muffler: 700, open: 0.34, cross: 0.32,
    intake: 0.75, airbox: 270, ticks: 0.55, whine: [12, 0.004], turbo: { whistle: 0.35, lag: 0.35, blowOff: 0.35, flutter: false }, pops: 0.12, loud: 1.2,
  },
  // 3.6 liter flat six, two turbos
  porsche911: {
    fires: SIX, idle: 820, redline: 7200, gears: [44, 74, 108, 144, 182, 222], shift: 0.07, blips: true,
    header: 0.48, uneven: 0.18, tail: 1.1, muffler: 1150, open: 0.42, cross: 0.1,
    intake: 0.9, airbox: 380, ticks: 0.7, whine: [19, 0.01], turbo: { whistle: 0.6, lag: 0.4, blowOff: 0.5, flutter: false }, pops: 0.35, loud: 0.95,
  },
  // 4 liter V8, two turbos between the banks
  amggt: {
    fires: AMG, idle: 720, redline: 7000, gears: [45, 72, 104, 142, 178, 216], shift: 0.09, blips: true,
    header: 0.4, uneven: 0.25, tail: 2.1, muffler: 980, open: 0.5, cross: 0.06,
    intake: 0.65, airbox: 260, ticks: 0.4, whine: [13, 0.005], turbo: { whistle: 0.3, lag: 0.35, blowOff: 0.3, flutter: false }, pops: 0.9, loud: 1,
  },
  // 4.5 liter V8 with a flat crank, up to 9,000
  ferrari458: {
    fires: FLAT_CRANK, idle: 950, redline: 9000, gears: [48, 72, 100, 132, 168, 210], shift: 0.06, blips: true,
    header: 0.6, uneven: 0.03, tail: 1.3, muffler: 1900, open: 0.62, cross: 0.12,
    intake: 1, airbox: 460, ticks: 0.4, whine: [21, 0.008], pops: 0.4, loud: 0.85,
  },
  // 6.5 liter V12
  aventador: {
    fires: TWELVE, idle: 900, redline: 8500, gears: [49, 76, 108, 142, 182, 228], shift: 0.08, blips: true,
    header: 0.65, uneven: 0.05, tail: 1.1, muffler: 1800, open: 0.6, cross: 0.1,
    intake: 1, airbox: 400, ticks: 0.4, whine: [17, 0.009], pops: 0.7, loud: 0.72,
  },
  // 3.8 liter V8 with two turbos, and a race car's straight-cut gears
  mclarenp1: {
    fires: FLAT_CRANK, idle: 1050, redline: 8300, gears: [52, 80, 114, 150, 188, 232], shift: 0.05, blips: true,
    header: 0.45, uneven: 0.05, tail: 0.9, muffler: 1700, open: 0.66, cross: 0.08,
    intake: 0.7, airbox: 420, ticks: 0.35, whine: [23, 0.028], turbo: { whistle: 0.75, lag: 0.3, blowOff: 0.8, flutter: false }, pops: 0.6, loud: 0.85,
  },
};

/** Null for the bicycle. `street` is a car found on the street, which drives like a Camry. */
export function engineOf(id: CarModelId, street = false): Engine | null {
  if (id === 'bicycle') return null;
  return street ? FOUR : ENGINES[id];
}
