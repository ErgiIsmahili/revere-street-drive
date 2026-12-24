import raw from './parkwayBridge.json';

/**
 * Revere Beach Parkway beside the Blue Line. The road climbs a bank and crosses the tracks and State Road on a bridge,
 * so this is one of the few places where one spot on the map has two heights: the ground, and the deck above it.
 * Bank and deck heights come from the USGS lidar height map (public domain).
 */
type Pt = [number, number];

/** The part of the map this covers. Its sides lie on the ground's own grid lines, and nothing changes at them. */
export const BRIDGE_BOX = { x0: raw.x0, x1: raw.x1, z0: raw.z0, z1: raw.z1 };
/** Edges of the deck, from west to east. */
export const DECK_NORTH = (raw.north as Pt[]).slice().sort((a, b) => a[0] - b[0]);
export const DECK_SOUTH = (raw.south as Pt[]).slice().sort((a, b) => a[0] - b[0]);
const DECK = [...DECK_NORTH, ...DECK_SOUTH.slice().reverse()];
const RISE = Float32Array.from(raw.rise, (v) => v / 100);

const along = (line: number[][], z: number): number => {
  if (z <= line[0][0]) return line[0][1];
  for (let i = 1; i < line.length; i++) {
    const [z1, x1] = line[i];
    if (z > z1) continue;
    const [z0, x0] = line[i - 1];
    return x0 + ((x1 - x0) * (z - z0)) / (z1 - z0);
  }
  return line[line.length - 1][1];
};
/** Where the wall west of the tracks and the one east of State Road stand, at a distance north or south. */
export const westWall = (z: number): number => along(raw.west, z);
export const eastWall = (z: number): number => along(raw.east, z);

export const inBridgeBox = (x: number, z: number): boolean => x > raw.x0 && x < raw.x1 && z > raw.z0 && z < raw.z1;
/** Between the two walls, where the tracks and State Road run. */
export const inCut = (x: number, z: number): boolean => inBridgeBox(x, z) && x > westWall(z) && x < eastWall(z);

/** How far the bank, or the deck carried on from it, stands above the ground of the height map. */
export function bankRise(x: number, z: number): number {
  const u = Math.min(raw.nx - 1.001, Math.max(0, (x - raw.x0) / raw.step));
  const v = Math.min(RISE.length / raw.nx - 1.001, Math.max(0, (z - raw.z0) / raw.step));
  const [i, j] = [u | 0, v | 0];
  const [f, g] = [u - i, v - j];
  const k = j * raw.nx + i;
  const a = RISE[k] + (RISE[k + 1] - RISE[k]) * f;
  const b = RISE[k + raw.nx] + (RISE[k + raw.nx + 1] - RISE[k + raw.nx]) * f;
  return a + (b - a) * g;
}

/** Whether a spot is on the bridge deck, over the tracks or State Road. */
export function onDeck(x: number, z: number): boolean {
  if (x < 295 || x > 345 || z < 2130 || z > 2220 || !inCut(x, z)) return false;
  let inside = false;
  for (let i = 0, j = DECK.length - 1; i < DECK.length; j = i++) {
    const [[xi, zi], [xj, zj]] = [DECK[i], DECK[j]];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

const nearLine = (line: Pt[], x: number, z: number): number => {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [[ax, az], [bx, bz]] = [line[i - 1], line[i]];
    const [ex, ez] = [bx - ax, bz - az];
    const t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
    best = Math.min(best, Math.hypot(x - ax - ex * t, z - az - ez * t));
  }
  return best;
};
/** From the edge of the deck to the curb: the railing and the sidewalk. */
export const DECK_WALK = 2.15;
/** How far above the deck people walk: the sidewalk along both edges, the road in between. */
export const deckStep = (x: number, z: number): number => (Math.min(nearLine(DECK_NORTH, x, z), nearLine(DECK_SOUTH, x, z)) < DECK_WALK ? 0.2 : 0.1);

/** Ground where nothing may be put: under the deck, and on it. */
export const nearDeck = (x: number, z: number, r = 0): boolean =>
  x > 290 && x < 350 && z > 2125 && z < 2225 && [[0, 0], [r + 1.2, 0], [-r - 1.2, 0], [0, r + 1.2], [0, -r - 1.2]].some(([a, b]) => onDeck(x + a, z + b));

interface Road {
  n?: string;
  p: [number, number][];
}
const upper = new WeakMap<Road, boolean>();
/** Whether a street goes over the bridge. State Road and everything else goes under it. */
export function isUpperRoad(road: Road): boolean {
  let is = upper.get(road);
  if (is === undefined) upper.set(road, (is = road.n === 'Revere Beach Parkway' && road.p.some(([x, z]) => x > 280 && x < 360 && z > 2120 && z < 2230)));
  return is;
}
