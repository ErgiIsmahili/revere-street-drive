import lotsFile from '../data/revereLots.json';

/**
 * Revere's parking lots as plain facts: outlines, entrances, rows of spaces and planted islands, read from
 * `revereLots.json`. No three.js, so that revereLots.ts can draw them and lotPaths.ts can find a way through them.
 */

export type Pt = [number, number];

interface RawLot {
  k: number;
  u: number;
  w: number;
  g: number;
  p: number[];
  f: string;
  h?: number[][];
  hf?: string[];
  r?: number[];
  i?: number[];
  e?: number[];
  d?: number[];
  s?: number[];
}

export interface Row {
  x: number;
  z: number;
  /** Along the row, and from the nose of the stalls toward the aisle. */
  u: Pt;
  v: Pt;
  count: number;
  /** Eighths of the row that were full in the photo, or 9 where no photo was checked. */
  full: number;
}

/** What runs lengthwise through a lot: a bed of mulch or grass with curbs, a paved footpath, its crosswalks, or the main drive. */
export enum StripKind { Mulch, Grass, Path, Crossing, Drive }
export interface Strip {
  a: Pt;
  b: Pt;
  half: number;
  kind: StripKind;
}

export interface Lot {
  parking: boolean;
  use: number;
  /** 0 is new black asphalt, 1 is old and gray. */
  wear: number;
  dirt: boolean;
  seed: number;
  rings: Pt[][];
  /** One letter per edge: 0 plain, 1 curb, 2 walk along a storefront. */
  edges: string[];
  rows: Row[];
  islands: { x: number; z: number; angle: number; a: number; b: number }[];
  mouths: { x: number; z: number; half: number }[];
  drives: { a: Pt; b: Pt; half: number }[];
  strips: Strip[];
  box: [number, number, number, number];
}

export const STALL = 2.7;
export const DEPTH = 5.2;
/** Depth of the walk along a storefront. */
export const WALK = 2.0;

/**
 * Paving the land cover map took for parking that is really a playground or schoolyard, by place in the file: the
 * Garfield School's turning circle, the playground at Neponset St, Ciarlone Tot Lot with the Whelan court, and
 * Harmon Park. Those are drawn by playgrounds.ts. They stay in the file so the look of every other lot, which goes
 * by its place, does not change. The next four are at Revere Beach station: the ground the health center stands on and
 * the path along the top of the station's wall. 640 is a piece of the Northern Strand trail, drawn by strandTrail.ts.
 */
const NOT_LOTS = new Set([89, 286, 352, 505, 153, 163, 579, 580, 640, 255, 256]);
/** The service road between the station and the health center, where nobody parks in rows, and the bare fenced square off Reservoir Avenue, which is empty in photos. */
const NO_ROWS = new Set([167, 200]);
/** Rows whose first space is in the lane to a court (see COURT_STOPS in courts.ts), by lot: nobody parks there. */
const LANE_FIRST: Record<number, number[]> = { 311: [0, 1, 8, 9, 10, 11, 12, 13], 420: [19], 513: [8, 9, 10] };

/** Buildings the map had left out, so that it took the ground under them for parking: middle, and half its length and depth. */
const BUILT_OVER = [[943.1, -521.2, 67.5, 25], [771.6, -210.8, 28.6, 27.3]];
const underBuilding = ({ x, z, u, count }: Row): boolean =>
  BUILT_OVER.some(([cx, cz, a, b]) =>
    [0, 0.25, 0.5, 0.75, 1].some((t) => {
      const [dx, dz] = [x + u[0] * count * STALL * t - cx, z + u[1] * count * STALL * t - cz];
      return Math.abs(dx * 0.519 - dz * 0.855) < a + 4 && Math.abs(dx * 0.855 + dz * 0.519) < b + 4;
    }),
  );

/** Gardens between the wings of Jack Satter House, by lot. */
const GARDENS: Record<number, Strip[]> = {
  420: [
    { a: [932.1, -499.2], b: [955.2, -485.2], half: 19.5, kind: StripKind.Grass },
    { a: [957.1, -551.9], b: [985.3, -534.8], half: 9, kind: StripKind.Grass },
  ],
};

export const hash = (n: number): number => {
  const s = Math.sin(n * 91.7 + 3.1) * 43758.5453;
  return s - Math.floor(s);
};

function outline(steps: number[]): Pt[] {
  const out: Pt[] = [];
  let [x, z] = [0, 0];
  for (let i = 0; i < steps.length; i += 2) out.push([(x += steps[i]) / 10, (z += steps[i + 1]) / 10]);
  return out;
}

function groups(list: number[] | undefined, size: number): number[][] {
  const out: number[][] = [];
  for (let i = 0; list && i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

let lots: Lot[] | null = null;

export function readLots(): Lot[] {
  if (lots) return lots;
  lots = [];
  for (const [index, raw] of (lotsFile as { lots: RawLot[] }).lots.entries()) {
    if (NOT_LOTS.has(index)) continue;
    const rings = [outline(raw.p), ...(raw.h ?? []).map(outline)];
    const box: Lot['box'] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const [x, z] of rings[0]) {
      box[0] = Math.min(box[0], x);
      box[1] = Math.min(box[1], z);
      box[2] = Math.max(box[2], x);
      box[3] = Math.max(box[3], z);
    }
    const seed = Math.round(hash(index) * 511) / 512;
    lots.push({
      parking: raw.k === 1,
      use: raw.u,
      wear: raw.w < 0 ? 0.4 + seed * 0.4 : raw.w / 9,
      dirt: raw.k === 2 && raw.g >= 5,
      seed,
      rings,
      edges: [raw.f, ...(raw.hf ?? [])],
      rows: groups(NO_ROWS.has(index) ? [] : raw.r, 6).map(([x, z, deg, side, count, full], row): Row => {
        const a = (deg * Math.PI) / 180;
        const u: Pt = [Math.cos(a), Math.sin(a)];
        const gone = LANE_FIRST[index]?.includes(row) ? 1 : 0;
        return { x: x / 10 + u[0] * gone * STALL, z: z / 10 + u[1] * gone * STALL, u, v: [-u[1] * side, u[0] * side], count: count - gone, full };
      }).filter((r) => !underBuilding(r)),
      islands: groups(raw.i, 5).map(([x, z, deg, a, b]) => ({ x: x / 10, z: z / 10, angle: deg < 0 ? -1 : (deg * Math.PI) / 180, a: a / 10, b: b / 10 })),
      mouths: groups(raw.e, 3).map(([x, z, half]) => ({ x: x / 10, z: z / 10, half: half / 10 })),
      drives: groups(raw.d, 5).map(([ax, az, bx, bz, half]) => ({ a: [ax / 10, az / 10], b: [bx / 10, bz / 10], half: half / 10 })),
      strips: [
        ...groups(raw.s, 6).map(([ax, az, bx, bz, half, kind]): Strip => ({ a: [ax / 10, az / 10], b: [bx / 10, bz / 10], half: half / 10, kind })),
        ...(GARDENS[index] ?? []),
      ],
      box,
    });
  }
  return lots;
}

/** The strip of a lot that a circle touches, or undefined. */
export function stripAt(lot: Lot, x: number, z: number, r: number, solid = false): Strip | undefined {
  return lot.strips.find(({ a, b, half, kind }) => {
    if (solid && kind > StripKind.Path) return false;
    const [ux, uz] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ux + (z - a[1]) * uz) / (ux * ux + uz * uz)));
    return Math.hypot(x - a[0] - ux * t, z - a[1] - uz * t) < half + r;
  });
}

export function insideRings(x: number, z: number, rings: Pt[][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [ax, az] = ring[i];
      const [bx, bz] = ring[j];
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
    }
  }
  return inside;
}

const CELL = 60;
const index = new Map<string, Lot[]>();
export const cellKey = (x: number, z: number): string => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

export function put<T>(map: Map<string, T[]>, x0: number, z0: number, x1: number, z1: number, item: T): void {
  for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++) {
    for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const list = map.get(`${i},${j}`);
      if (list) list.push(item);
      else map.set(`${i},${j}`, [item]);
    }
  }
}

export function lotAt(x: number, z: number): Lot | null {
  if (index.size === 0) for (const lot of readLots()) put(index, ...lot.box, lot);
  for (const lot of index.get(cellKey(x, z)) ?? []) {
    if (x >= lot.box[0] && x <= lot.box[2] && z >= lot.box[1] && z <= lot.box[3] && insideRings(x, z, lot.rings)) return lot;
  }
  return null;
}
