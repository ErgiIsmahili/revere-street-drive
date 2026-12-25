/** What the loose pieces of the source model are: where they go, what they move with and what they are made of. */
import { count, each3 } from './shapes.mjs';

// In meters: nose toward -Z, tires on y = 0, the axles equally far from the middle

/** Brings the model to its real wheelbase, 1.478 m, and its middle to 0. */
const SCALE = 1.0193;
const MIDDLE = 0.018;
export const FRONT = { y: 0.2976, z: -0.739, radius: 0.2981 };
export const REAR = { y: 0.317, z: 0.739, radius: 0.3195 };
/** The steering axis runs through the steering head, parallel to the fork: 22.6 degrees off upright. */
export const RAKE = 0.3942;
export const HEAD = [0, 0.8389, -0.4862];

/** Turns a piece around, nose to the front, and measures it. */
export function intoPlace(piece) {
  const position = each3(piece.position, ([x, y, z]) => [-x * SCALE, y * SCALE, (MIDDLE - z) * SCALE]);
  const low = [9, 9, 9];
  const high = [-9, -9, -9];
  position.forEach((v, i) => {
    low[i % 3] = Math.min(low[i % 3], v);
    high[i % 3] = Math.max(high[i % 3], v);
  });
  const center = low.map((v, a) => (v + high[a]) / 2);
  return { ...piece, position, normal: each3(piece.normal, ([x, y, z]) => [-x, y, -z]), center, size: Math.max(...low.map((v, a) => high[a] - v)) };
}

// ---- What moves with what ----

const list = (material, ...numbers) => numbers.map((n) => `${material}:${n}`);
/** Turns with the bars although it hangs somewhere between the fork and the frame: clamps, fender, cables, reflectors. */
const TURNS_TOO = new Set([
  'carpaint_red:1', 'metal_frey:0', 'plastic_rough_black_plus:0',
  ...list('chrome', 475, 476, 675, 676), ...list('glass_orange', 0, 1), ...list('plastic_rough_grey', 9, 10, 71, 72, 73, 74, 75),
]);
/** Turns with the front wheel although it is off its center: valve and balance weight. */
const ON_FRONT_RIM = new Set(['plastic_rough_grey:38', 'chrome:440', 'chrome:432']);

export function groupOf({ id, material, center: [x, y, z], position }) {
  if (id === 'metal_black:123') return 'stand';
  const from = (axle) => Math.hypot(y - axle.y, z - axle.z);
  const within = (axle) => {
    for (let i = 0; i < position.length; i += 3) {
      if (Math.hypot(position[i + 1] - axle.y, position[i + 2] - axle.z) > axle.radius) return false;
    }
    return true;
  };
  if (within(FRONT)) {
    const buttons = material === 'chrome' && Math.abs(from(FRONT) - 0.1136) < 0.003 && Math.abs(x) < 0.062;
    const round = material !== 'chrome' && from(FRONT) < 0.048;
    return buttons || round || ON_FRONT_RIM.has(id) ? 'wheel_f' : 'steer';
  }
  if (within(REAR) && from(REAR) < 0.059) return 'wheel_r';
  if (TURNS_TOO.has(id)) return 'steer';
  // The fork legs with what is clamped to them, and everything on the bars
  const behindFork = Math.abs(z - (HEAD[2] - 0.04 + (y - HEAD[1]) * Math.tan(RAKE)));
  if (Math.abs(Math.abs(x) - 0.1) < 0.02 && behindFork < 0.05 && y > 0.4) return 'steer';
  if (Math.abs(x) > 0.05 && y > 0.9 && z < -0.32 && z > -0.53) return 'steer';
  return 'body';
}

// ---- What each piece is made of ----

/** Plain surfaces: red, green, blue (linear), roughness, metalness. They share one material, so they are one draw. */
export const SURFACES = {
  steel: [0.5, 0.5, 0.51, 0.34, 1],
  cast: [0.4, 0.4, 0.41, 0.45, 1],
  silencer: [0.7, 0.7, 0.71, 0.3, 1],
  iron: [0.06, 0.06, 0.065, 0.48, 1],
  magnesium: [0.045, 0.045, 0.05, 0.55, 1],
  plastic: [0.018, 0.018, 0.019, 0.5, 0],
  matte: [0.006, 0.006, 0.006, 0.7, 0],
  gold: [0.6, 0.4, 0.13, 0.33, 1],
  brass: [0.42, 0.25, 0.08, 0.5, 1],
  spring: [0.93, 0.66, 0.1, 0.38, 0],
  anodized: [0.3, 0.33, 0.55, 0.3, 1],
  fluid: [0.2, 0.176, 0.106, 0.2, 0],
  switch: [0.71, 0.03, 0.03, 0.4, 0],
  disc: [0.55, 0.55, 0.55, 0.42, 0.75],
  amber: [0.95, 0.25, 0.01, 0.15, 0],
  mirror: [0.8, 0.82, 0.85, 0.03, 1],
  reflector: [0.85, 0.85, 0.86, 0.08, 1],
};

/** The source's materials, and what they become. Looks that are not in SURFACES are materials of their own. */
const BECOMES = {
  carpaint_red: 'paint',
  paintRed: 'paint',
  leather_black: 'leather',
  tire_sw: 'rubber',
  decals: 'decal',
  glass_clear: 'lens',
  glass_red: 'tail',
  glass_orange: 'amber',
  chrome: 'steel',
  metal_rough: 'silencer',
  metal_rough_plus: 'cast',
  metal_black: 'iron',
  metal_frey: 'magnesium',
  plastic_rough_grey: 'plastic',
  plastic_rough_black_plus: 'matte',
  paintGoldSemi: 'gold',
  goldChrome: 'brass',
  plasticOrange: 'spring',
  metal_blue: 'anodized',
  plasticBrown: 'fluid',
  plasticRed: 'switch',
};
const EXCEPT = new Map(
  Object.entries({
    glass: list('glass_clear', 23), // the windscreen
    amber: list('glass_clear', 15, 16),
    head: [...list('chrome', 699), ...list('glass_clear', 21, 22)], // the light guide and the bulbs
    reflector: list('chrome', 697, 698, 701, 703, 704),
    mirror: list('chrome', 678, 687),
  }).flatMap(([look, ids]) => ids.map((id) => [id, look]))
);
/**
 * Left out: a European fuel sticker, brake discs with torn holes, what is behind the amber glass of the indicators,
 * and raised letters on the exhaust that nobody can read.
 */
const LEFT_OUT = new Set([
  'decals:9', ...list('brakes', 0, 1, 2), ...list('glass_clear', 13, 14), ...list('glass_orange', 2, 3),
  ...list('chrome', 501, 502, 595, 596, 597, 598, 713, 714, 715, 716),
]);

/** What a piece is made of, or null when it is left out. */
export function lookOf({ id, material }) {
  return LEFT_OUT.has(id) ? null : (EXCEPT.get(id) ?? BECOMES[material]);
}

export const seeThrough = ({ look }) => ['lens', 'glass', 'decal'].includes(look);

export function report(label, pieces) {
  console.log(`${label}: ${pieces.length} pieces, ${count(pieces)} triangles`);
}
