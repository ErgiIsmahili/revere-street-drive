import parkway from './parkwayBridge.json';
import broadway from './broadwayBridge.json';
import blueLineCut from './blueLineCut.json';
import revereStreet from './revereStreetBridge.json';

/**
 * Places where a street crosses over tracks or over another street on a bridge. These are the few places where one spot
 * on the map has two heights: the ground, and the deck above it. Bank, cut and deck heights come from the USGS lidar
 * height map (public domain).
 */
type Pt = [number, number];

export interface Deck {
  /** The street that runs over it. Every other street goes under, and so do its ramps when `mainOnly` is set. */
  street: string;
  mainOnly: boolean;
  /** Edges, from west to east. */
  north: Pt[];
  south: Pt[];
  /** From each edge to the curb: the railing and the sidewalk. */
  walk: [north: number, south: number];
  outline: Pt[];
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Which way the deck runs, and which way what is under it runs. */
  along: Pt;
  under: Pt;
}

export interface Crossing {
  id: string;
  /** The part of the map this covers. Its sides lie on the ground's own grid lines, and nothing changes at them. */
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  /** Corner [x, z] of that part that is left out: everything west of x and south of z. */
  notch: Pt | null;
  /** Where the walls on both sides of the cut stand, at a distance north or south. */
  west: (z: number) => number;
  east: (z: number) => number;
  /** Height of the bank, or of the deck carried on from it, where `raw` is the ground of the height map. */
  high: (x: number, z: number, raw: number) => number;
  /** Height of the bottom of the cut, and how much of it counts (0 is the ground of the height map). Null where the cut is at that ground. */
  floor: ((z: number) => [number, number]) | null;
  decks: Deck[];
  /** Only trains run in the cut, so nothing may be put there. */
  rails: boolean;
}

interface Raw {
  x0: number;
  x1: number;
  z0: number;
  z1: number;
  notch?: number[];
  step: number;
  nx: number;
  west: number[][];
  east: number[][];
  floor?: number[][];
  /** Row by row, `step` apart: either cm above the ground of the height map, or height above sea level in 5 mm units. */
  rise?: number[];
  top?: number[];
}

/** Value at `z` on a list of [z, value, ...], in column `k`. */
const along = (line: number[][], z: number, k = 1): number => {
  if (z <= line[0][0]) return line[0][k];
  for (let i = 1; i < line.length; i++) {
    const b = line[i];
    if (z > b[0]) continue;
    const a = line[i - 1];
    return a[k] + ((b[k] - a[k]) * (z - a[0])) / (b[0] - a[0]);
  }
  return line[line.length - 1][k];
};

function makeDeck(street: string, n: number[][], s: number[][], walk: [number, number], under: Pt, mainOnly = false): Deck {
  const [north, south] = [n, s].map((e) => (e as Pt[]).slice().sort((a, b) => a[0] - b[0]));
  const outline = [...north, ...south.slice().reverse()];
  const [xs, zs] = [outline.map((p) => p[0]), outline.map((p) => p[1])];
  const [a, b] = [north[0], north[north.length - 1]];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return { street, mainOnly, north, south, walk, outline, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), along: [(b[0] - a[0]) / l, (b[1] - a[1]) / l], under };
}

function makeCrossing(id: string, raw: Raw, rails: boolean, decks: Deck[]): Crossing {
  const { x0, x1, z0, z1, step, nx, floor } = raw;
  const above = raw.top === undefined;
  const grid = Float32Array.from(raw.top ?? raw.rise!, (v) => v / (above ? 100 : 200));
  return {
    id,
    x0,
    x1,
    z0,
    z1,
    notch: (raw.notch as Pt | undefined) ?? null,
    west: (z) => along(raw.west, z),
    east: (z) => along(raw.east, z),
    high: (x, z, ground) => {
      const u = Math.min(nx - 1.001, Math.max(0, (x - x0) / step));
      const v = Math.min(grid.length / nx - 1.001, Math.max(0, (z - z0) / step));
      const [i, j] = [u | 0, v | 0];
      const [f, g] = [u - i, v - j];
      const k = j * nx + i;
      const a = grid[k] + (grid[k + 1] - grid[k]) * f;
      const b = grid[k + nx] + (grid[k + nx + 1] - grid[k + nx]) * f;
      return a + (b - a) * g + (above ? ground : 0);
    },
    floor: floor ? (z) => [along(floor, z), along(floor, z, 2)] : null,
    decks,
    rails,
  };
}

/** From the edge of the parkway's deck to the curb. */
const PARKWAY_WALK = 2.15;

export const CROSSINGS: Crossing[] = [
  makeCrossing('parkway', parkway, false, [makeDeck('Revere Beach Parkway', parkway.north, parkway.south, [PARKWAY_WALK, PARKWAY_WALK], [0, 1])]),
  makeCrossing('broadway', broadway, false, broadway.decks.map((d) => makeDeck(d.street, d.north, d.south, d.walk as Pt, broadway.under as Pt, true))),
  makeCrossing('blue-line-cut', blueLineCut, true, blueLineCut.decks.map((d) => makeDeck(d.street, d.north, d.south, d.walk as Pt, [0, 1]))),
  makeCrossing('revere-street', revereStreet, true, revereStreet.decks.map((d) => makeDeck(d.street, d.north, d.south, d.walk as Pt, revereStreet.under as Pt))),
];
export const crossing = (id: string): Crossing => CROSSINGS.find((c) => c.id === id)!;

/** The crossing whose part of the map a spot is in, if any. */
export function crossingAt(x: number, z: number): Crossing | null {
  for (let i = 0; i < CROSSINGS.length; i++) {
    const c = CROSSINGS[i];
    if (x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1 && !(c.notch && x <= c.notch[0] && z >= c.notch[1])) return c;
  }
  return null;
}
/** Between the two walls, where the tracks or the lower street run. */
export const inCut = (c: Crossing, x: number, z: number): boolean => x > c.west(z) && x < c.east(z);

/** The bridge deck at a spot, over the tracks or the lower street, or null. */
export function deckAt(x: number, z: number): Deck | null {
  const c = crossingAt(x, z);
  if (!c) return null;
  for (const d of c.decks) {
    if (x < d.x0 || x > d.x1 || z < d.z0 || z > d.z1 || !inCut(c, x, z)) continue;
    let inside = false;
    const p = d.outline;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const [[xi, zi], [xj, zj]] = [p[i], p[j]];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
    if (inside) return d;
  }
  return null;
}
export const onDeck = (x: number, z: number): boolean => deckAt(x, z) !== null;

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
/** How far above the deck people walk: the sidewalk along both edges, the road in between. */
export function deckStep(x: number, z: number): number {
  const d = deckAt(x, z);
  return d && (nearLine(d.north, x, z) < d.walk[0] || nearLine(d.south, x, z) < d.walk[1]) ? 0.2 : 0.1;
}

/** Ground where nothing may be put: under a deck, and on it. */
export function nearDeck(x: number, z: number, r = 0): boolean {
  const e = r + 1.2;
  if (!CROSSINGS.some((c) => c.decks.some((d) => x > d.x0 - e && x < d.x1 + e && z > d.z0 - e && z < d.z1 + e))) return false;
  return onDeck(x, z) || onDeck(x + e, z) || onDeck(x - e, z) || onDeck(x, z + e) || onDeck(x, z - e);
}
/** In a cut that only trains use, or within `r` of it. */
export function inRailCut(x: number, z: number, r = 0): boolean {
  const c = crossingAt(x, z);
  return c !== null && c.rails && x > c.west(z) - r && x < c.east(z) + r;
}

interface Road {
  n?: string;
  /** 0 for main roads. */
  t?: number;
  p: Pt[];
}
const upper = new WeakMap<Road, boolean>();
/** Whether a street goes over one of the bridges. Everything else goes under them. */
export function isUpperRoad(road: Road): boolean {
  let is = upper.get(road);
  if (is === undefined) {
    is = CROSSINGS.some((c) =>
      c.decks.some((d) => {
        if (road.n !== d.street || (d.mainOnly && road.t !== 0)) return false;
        const by = (x: number, z: number): boolean => x > d.x0 - 10 && x < d.x1 + 10 && z > d.z0 - 10 && z < d.z1 + 10;
        return road.p.some(([x, z], i) => {
          if (by(x, z)) return true;
          const q = road.p[i + 1];
          if (!q) return false;
          const n = Math.ceil(Math.hypot(q[0] - x, q[1] - z) / 6);
          for (let k = 1; k < n; k++) if (by(x + ((q[0] - x) * k) / n, z + ((q[1] - z) * k) / n)) return true;
          return false;
        });
      })
    );
    upper.set(road, is);
  }
  return is;
}

/** How far down the wire over the tracks comes (share of the way) to pass under a street. */
const LOW_WIRE: [z0: number, z1: number, x0: number, x1: number][] = [
  [2152, 2204, 280, 345],
  [1206, 1382, 195, 255],
];
export function wireShare(x: number, z: number): number {
  for (const [from, to, x0, x1] of LOW_WIRE) {
    if (z < from - 65 || z > to + 65 || x < x0 || x > x1) continue;
    const u = Math.max(0, 1 - Math.max(0, from - z, z - to) / 65);
    return u * u * (3 - 2 * u);
  }
  return 0;
}
