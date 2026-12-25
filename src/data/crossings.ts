import parkway from './parkwayBridge.json';
import broadway from './broadwayBridge.json';
import blueLineCut from './blueLineCut.json';
import revereStreet from './revereStreetBridge.json';
import parkwayRail from './parkwayRail.json';
import burbankRail from './burbankRail.json';
import vfwRail from './vfwRail.json';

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
  /** Where that part is not a rectangle: how far it reaches west and east in each row of the ground's own grid. */
  rows: Pt[] | null;
  /** Where the walls on both sides of the cut stand, at a distance north or south. */
  west: (z: number) => number;
  east: (z: number) => number;
  /** Height of the bank, or of the deck carried on from it, where `raw` is the ground of the height map. */
  high: (x: number, z: number, raw: number) => number;
  /** Height of the bottom of the cut, below the decks. */
  low: (x: number, z: number, raw: number) => number;
  decks: Deck[];
  /** Middle lines of the piers under the decks. */
  piers: ((z: number) => number)[];
  /** Only trains run in the cut. */
  rails: boolean;
  /** Edges of the gravel under the tracks, where nothing may be put. */
  bed: { west: (z: number) => number; east: (z: number) => number } | null;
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
  const [north, south] = [n, s] as Pt[][];
  const outline = [...north, ...south.slice().reverse()];
  const [xs, zs] = [outline.map((p) => p[0]), outline.map((p) => p[1])];
  const [a, b] = [north[0], north[north.length - 1]];
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return { street, mainOnly, north, south, walk, outline, x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs), along: [(b[0] - a[0]) / l, (b[1] - a[1]) / l], under };
}

function makeCrossing(id: string, raw: Raw, rails: boolean, decks: Deck[]): Crossing {
  const { x0, x1, z0, z1, step, nx, floor } = raw;
  const [west, east] = [raw.west, raw.east].map((line) => (z: number): number => along(line, z));
  const above = raw.top === undefined;
  const grid = Float32Array.from(raw.top ?? raw.rise!, (v) => v / (above ? 100 : 200));
  return {
    id,
    x0,
    x1,
    z0,
    z1,
    notch: (raw.notch as Pt | undefined) ?? null,
    rows: null,
    west,
    east,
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
    low: floor ? (_x, z, ground) => ground + (along(floor, z) - ground) * along(floor, z, 2) : (_x, _z, ground) => ground,
    decks,
    piers: [],
    rails,
    bed: rails ? { west, east } : null,
  };
}

/** Squares of the ground's own grid (m), and into how many parts the long strips divide them. */
const CELL_X = 16.67265625;
const CELL_Z = 17.54296875;
const PARTS = 7;

interface Strip {
  x0: number;
  z0: number;
  /** First and last square of each row. */
  rows: number[][];
  west: number[][];
  east: number[][];
  bed: number[][][];
  under: number[];
  piers: number[][][];
  deck: { street: string; walk: number[]; north: number[][]; south: number[][] };
  /** Heights in 5 mm units, row by row. Each but the first of a row is the difference from the one before. */
  top: number[];
  low: { i: number; j: number; nx: number; h: number[] };
}

/** A stretch of railroad with its banks and one bridge, following the tracks. Strips join on to each other. */
function makeStrip(id: string, raw: Strip, rails: boolean): Crossing {
  const { x0, z0, rows, low } = raw;
  const nx = Math.max(...rows.map((r) => r[1])) * PARTS + 1;
  const nz = rows.length * PARTS + 1;
  const top = new Float32Array(nx * nz);
  for (let j = 0, at = 0; j < nz; j++) {
    const beside = [rows[Math.min(rows.length - 1, Math.floor(j / PARTS))], rows[Math.max(0, Math.floor((j - 1) / PARTS))]];
    const [from, to] = [Math.min(beside[0][0], beside[1][0]) * PARTS, Math.max(beside[0][1], beside[1][1]) * PARTS];
    for (let i = from, h = 0; i <= to; i++) top[j * nx + i] = (h += raw.top[at++]) / 200;
  }
  const under = top.slice();
  for (let k = 0, h = 0; k < low.h.length; k++) {
    h = k % low.nx ? h + low.h[k] : low.h[k];
    under[(low.j + Math.floor(k / low.nx)) * nx + low.i + (k % low.nx)] = h / 200;
  }
  const read = (grid: Float32Array) => (x: number, z: number): number => {
    const u = Math.min(nx - 1.001, Math.max(0, ((x - x0) / CELL_X) * PARTS));
    const v = Math.min(nz - 1.001, Math.max(0, ((z - z0) / CELL_Z) * PARTS));
    const [i, j] = [u | 0, v | 0];
    const [f, g] = [u - i, v - j];
    const k = j * nx + i;
    const a = grid[k] + (grid[k + 1] - grid[k]) * f;
    const b = grid[k + nx] + (grid[k + nx + 1] - grid[k + nx]) * f;
    return a + (b - a) * g;
  };
  const line = (l: number[][]) => (z: number): number => along(l, z);
  return {
    id,
    x0: x0 + Math.min(...rows.map((r) => r[0])) * CELL_X,
    x1: x0 + ((nx - 1) / PARTS) * CELL_X,
    z0,
    z1: z0 + rows.length * CELL_Z,
    notch: null,
    rows: rows.map((r) => [x0 + r[0] * CELL_X, x0 + r[1] * CELL_X]),
    west: line(raw.west),
    east: line(raw.east),
    high: read(top),
    low: read(under),
    decks: [makeDeck(raw.deck.street, raw.deck.north, raw.deck.south, raw.deck.walk as Pt, raw.under as Pt)],
    piers: raw.piers.map(line),
    rails,
    bed: { west: line(raw.bed[0]), east: line(raw.bed[1]) },
  };
}

const eastward = (edge: number[][]): number[][] => edge.slice().sort((a, b) => a[0] - b[0]);
/** From the edge of the parkway's deck to the curb. */
const PARKWAY_WALK = 2.15;

export const CROSSINGS: Crossing[] = [
  makeCrossing('parkway', parkway, false, [makeDeck('Revere Beach Parkway', eastward(parkway.north), eastward(parkway.south), [PARKWAY_WALK, PARKWAY_WALK], [0, 1])]),
  makeCrossing('broadway', broadway, false, broadway.decks.map((d) => makeDeck(d.street, d.north, d.south, d.walk as Pt, broadway.under as Pt, true))),
  makeCrossing('blue-line-cut', blueLineCut, true, blueLineCut.decks.map((d) => makeDeck(d.street, d.north, d.south, d.walk as Pt, [0, 1]))),
  makeCrossing('revere-street', revereStreet, true, revereStreet.decks.map((d) => makeDeck(d.street, d.north, d.south, d.walk as Pt, revereStreet.under as Pt))),
  makeStrip('parkway-rail', parkwayRail, true),
  makeStrip('burbank-rail', burbankRail, false),
  makeStrip('vfw-rail', vfwRail, true),
];
CROSSINGS[0].piers = [() => 321];
export const crossing = (id: string): Crossing => CROSSINGS.find((c) => c.id === id)!;

/** The crossing whose part of the map a spot is in, if any. */
export function crossingAt(x: number, z: number): Crossing | null {
  for (let i = 0; i < CROSSINGS.length; i++) {
    const c = CROSSINGS[i];
    if (x <= c.x0 || x >= c.x1 || z < c.z0 || z >= c.z1 || (c.notch && x <= c.notch[0] && z >= c.notch[1])) continue;
    if (!c.rows) return c;
    const [from, to] = c.rows[Math.min(c.rows.length - 1, Math.floor((z - c.z0) / CELL_Z))];
    if (x > from && x < to) return c;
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
  const bed = crossingAt(x, z)?.bed;
  return !!bed && x > bed.west(z) - r && x < bed.east(z) + r;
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
