/**
 * Where Revere's water is: the sea, the Pines River and its creeks, Chelsea Creek, Belle Isle and the ponds.
 * `revereWater.json` holds the outlines; this file answers "is this spot wet, and how deep?" quickly.
 */
import raw from './revereWater.json';
import real from './realGround.json';

export type Pt = [number, number];

export interface Shore {
  points: Pt[];
  /** How far the bank reaches into the water at each point. */
  reach: number[];
  /** One digit per edge: 0 open, 1 bank, 2 mudflat. */
  edges: string;
}

export interface WaterBody {
  kind: 'river' | 'pond' | 'sea';
  /** The outline first, then islands. */
  shores: Shore[];
  /** Fixed level, or null where it follows the tide. */
  level: number | null;
  box: [number, number, number, number];
}

interface RawBody {
  k: number;
  p: number[];
  i?: number[];
  f?: string;
  h?: number[][];
  hi?: number[][];
  hf?: string[];
  y?: number;
}

/** Level of the open sea. Half tide, so the beach is wide and the creek banks show. */
export const SEA_LEVEL = -0.14;

const HALF_W = 3061.15;
const HALF_D = 3228.25;
const file = raw as unknown as { bodies: RawBody[]; bridges: number[][]; docks: number[][]; reeds: string; ground: number[] };

function outline(steps: number[]): Pt[] {
  const out: Pt[] = [];
  let [x, z] = [0, 0];
  for (let i = 0; i < steps.length; i += 2) out.push([(x += steps[i]) / 10, (z += steps[i + 1]) / 10]);
  return out;
}

export const WATER: WaterBody[] = file.bodies.map((b) => {
  const shore = (p: number[], i?: number[], f?: string): Shore => ({ points: outline(p), reach: (i ?? []).map((v) => v / 10), edges: f ?? '' });
  const shores = [shore(b.p, b.i, b.f), ...(b.h ?? []).map((h, k) => shore(h, b.hi?.[k], b.hf?.[k]))];
  const box: WaterBody['box'] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, z] of shores[0].points) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], z);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], z);
  }
  return { kind: b.k === 1 ? 'river' : b.k === 2 ? 'pond' : 'sea', shores, level: b.y === undefined ? null : b.y / 100, box };
});

export interface Bridge {
  rail: boolean;
  a: Pt;
  b: Pt;
  half: number;
  /** How much higher the middle is than the land at its ends. */
  rise: number;
  /** Height of the deck at `a` and `b` where its banks are real ground that climbs to it. Then only the bridge itself rises. */
  ends: [number, number] | null;
}
export const BRIDGES: Bridge[] = (file.bridges as number[][]).map(([rail, ax, az, bx, bz, half, rise, ya, yb]) => ({ rail: rail === 1, a: [ax / 10, az / 10], b: [bx / 10, bz / 10], half: half / 10, rise: (rise ?? 0) / 10, ends: ya === undefined ? null : [ya / 100, yb / 100] }));

export const DOCKS: { a: Pt; b: Pt; width: number }[] = file.docks.map(([ax, az, bx, bz, w]) => ({ a: [ax / 10, az / 10], b: [bx / 10, bz / 10], width: w / 10 }));

/** Where tall reeds grow along the edges of the marsh. */
export function reedSpots(): Pt[] {
  const bytes = Uint8Array.from(atob(file.reeds), (c) => c.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  return Array.from({ length: bytes.length >> 2 }, (_, i): Pt => [view.getInt16(i * 4, true), view.getInt16(i * 4 + 2, true)]);
}

/**
 * Changes to the height grid, for `elevation.ts`: calls back with a point's number and its height in meters.
 * First the shores of the coarse height map, then the real ground of the regions that have it.
 */
export function eachGroundChange(change: (point: number, height: number) => void): void {
  let at = 0;
  for (let i = 0; i < file.ground.length; ) {
    at += file.ground[i++];
    const n = file.ground[i++];
    for (let k = 0; k < n; k++) change(at + k, file.ground[i++] / 100);
  }
  // Here each height but the first of a run is the difference from the one before
  const list = real.ground;
  at = 0;
  for (let i = 0; i < list.length; ) {
    at += list[i++];
    const n = list[i++];
    for (let k = 0, h = 0; k < n; k++) change(at + k, (h += list[i++]) / 100);
  }
}

/**
 * Tidal water level. The tide runs a little higher up the creeks than at the river's mouth, so banks in the
 * marsh are not too tall to see over. The change is spread over a mile and a half and cannot be noticed.
 */
export function tideLevel(x: number, z: number): number {
  const far = Math.min(1, Math.max(0, (Math.hypot(x - 2420, z + 2750) - 350) / 2100));
  return SEA_LEVEL + 0.01 + 0.62 * far;
}

export const waterLevel = (body: WaterBody, x: number, z: number): number => body.level ?? tideLevel(x, z);

// ------------------------------------------------------------ a picture of the water, 3 m a cell

const CELL = 3;
const COLS = Math.ceil((HALF_W * 2) / CELL);
const ROWS = Math.ceil((HALF_D * 2) / CELL);
/** 0 on land, 1 in the sea, 2 in a river or pond. */
const wet = new Uint8Array(COLS * ROWS);

function flood(): void {
  const rows: number[][] = Array.from({ length: ROWS }, () => []);
  for (const body of WATER) {
    for (const { points } of body.shores) {
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [ax, az] = points[j];
        const [bx, bz] = points[i];
        if (az === bz) continue;
        const from = Math.max(0, Math.ceil((Math.min(az, bz) + HALF_D) / CELL - 0.5));
        const to = Math.min(ROWS - 1, Math.ceil((Math.max(az, bz) + HALF_D) / CELL - 0.5) - 1);
        for (let r = from; r <= to; r++) rows[r].push(ax + (((r + 0.5) * CELL - HALF_D - az) / (bz - az)) * (bx - ax));
      }
    }
    const first = Math.max(0, Math.floor((body.box[1] + HALF_D) / CELL));
    const last = Math.min(ROWS - 1, Math.ceil((body.box[3] + HALF_D) / CELL));
    const code = body.kind === 'sea' ? 1 : 2;
    for (let r = first; r <= last; r++) {
      const xs = rows[r].sort((p, q) => p - q);
      for (let k = 0; k + 1 < xs.length; k += 2) {
        const from = Math.max(0, Math.ceil((xs[k] + HALF_W) / CELL - 0.5));
        const to = Math.min(COLS - 1, Math.ceil((xs[k + 1] + HALF_W) / CELL - 0.5) - 1);
        if (to >= from) wet.fill(code, r * COLS + from, r * COLS + to + 1);
      }
      rows[r] = [];
    }
  }
}
flood();

const codeAt = (x: number, z: number): number => {
  const c = Math.floor((x + HALF_W) / CELL);
  const r = Math.floor((z + HALF_D) / CELL);
  if (c >= 0 && c < COLS && r >= 0 && r < ROWS) return wet[r * COLS + c];
  return x > HALF_W || (z > HALF_D && x > 1260) ? 1 : 0;
};

/** Whether the ground is cut away here for a river or pond, even under a bridge. */
export const isInlandWater = (x: number, z: number): boolean => codeAt(x, z) > 1;
export const isSea = (x: number, z: number): boolean => codeAt(x, z) === 1;

const decks = new Map<number, Bridge[]>();
const deckKey = (x: number, z: number): number => (Math.floor(x / 40) + 4096) * 8192 + Math.floor(z / 40) + 4096;
for (const b of BRIDGES) {
  const m = b.half + 8;
  const keys = new Set<number>();
  const n = Math.ceil(Math.hypot(b.b[0] - b.a[0], b.b[1] - b.a[1]) / 10) + 1;
  for (let i = 0; i <= n; i++) {
    const [x, z] = [b.a[0] + ((b.b[0] - b.a[0]) * i) / n, b.a[1] + ((b.b[1] - b.a[1]) * i) / n];
    for (const dx of [-m, 0, m]) for (const dz of [-m, 0, m]) keys.add(deckKey(x + dx, z + dz));
  }
  for (const k of keys) decks.set(k, [...(decks.get(k) ?? []), b]);
}

/** Whether a bridge carries you over the water here. */
export function onBridge(x: number, z: number): boolean {
  for (const { rail, a, b, half } of decks.get(deckKey(x, z)) ?? []) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
    const along = (x - a[0]) * ux + (z - a[1]) * uz;
    if (along > -5 && along < len + 5 && Math.abs((x - a[0]) * uz - (z - a[1]) * ux) < half + (rail ? 0.3 : 2.4)) return true;
  }
  return false;
}

/** Whether you would get wet here. */
export const isWater = (x: number, z: number): boolean => {
  const code = codeAt(x, z);
  return code === 1 || (code > 1 && !onBridge(x, z));
};

// ------------------------------------------------------------ how far from the shore

export const FIELD = 1024;
const FIELD_STEP = 0.5;
let field: Uint8Array | null = null;

/** Meters of water between each spot and the closest shore, at `FIELD_STEP` a unit, over the whole map. */
export function shoreField(): Uint8Array {
  if (field) return field;
  const [sx, sz] = [(HALF_W * 2) / FIELD, (HALF_D * 2) / FIELD];
  const far = 255 * FIELD_STEP;
  const d = new Float32Array(FIELD * FIELD);
  for (let r = 0; r < FIELD; r++) for (let c = 0; c < FIELD; c++) d[r * FIELD + c] = codeAt((c + 0.5) * sx - HALF_W, (r + 0.5) * sz - HALF_D) ? far : 0;
  const diagonal = Math.hypot(sx, sz);
  const step = (at: number, from: number, by: number) => {
    if (d[from] + by < d[at]) d[at] = d[from] + by;
  };
  for (let r = 0; r < FIELD; r++) {
    for (let c = 0; c < FIELD; c++) {
      const i = r * FIELD + c;
      if (d[i] === 0) continue;
      if (c > 0) step(i, i - 1, sx);
      if (r > 0) step(i, i - FIELD, sz);
      if (r > 0 && c > 0) step(i, i - FIELD - 1, diagonal);
      if (r > 0 && c < FIELD - 1) step(i, i - FIELD + 1, diagonal);
    }
  }
  for (let r = FIELD - 1; r >= 0; r--) {
    for (let c = FIELD - 1; c >= 0; c--) {
      const i = r * FIELD + c;
      if (d[i] === 0) continue;
      if (c < FIELD - 1) step(i, i + 1, sx);
      if (r < FIELD - 1) step(i, i + FIELD, sz);
      if (r < FIELD - 1 && c < FIELD - 1) step(i, i + FIELD + 1, diagonal);
      if (r < FIELD - 1 && c > 0) step(i, i + FIELD - 1, diagonal);
    }
  }
  field = new Uint8Array(FIELD * FIELD);
  for (let i = 0; i < d.length; i++) field[i] = Math.round(d[i] / FIELD_STEP);
  return field;
}

/** Level of the river or pond at a spot. */
function levelAt(x: number, z: number): number {
  for (const body of WATER) {
    if (body.level === null || x < body.box[0] || x > body.box[2] || z < body.box[1] || z > body.box[3]) continue;
    return body.level;
  }
  return tideLevel(x, z);
}

/**
 * How far below the surrounding ground something stands when it goes into a river or pond here.
 * It is 0 on land and on bridges, and grows over the first few meters from the bank.
 */
export function wadeDepth(x: number, z: number, ground: number): number {
  const code = codeAt(x, z);
  if (code < 2 || onBridge(x, z)) return 0;
  const f = shoreField();
  const [u, v] = [((x + HALF_W) / (HALF_W * 2)) * FIELD - 0.5, ((z + HALF_D) / (HALF_D * 2)) * FIELD - 0.5];
  const [c, r] = [Math.max(0, Math.min(FIELD - 2, Math.floor(u))), Math.max(0, Math.min(FIELD - 2, Math.floor(v)))];
  const [p, q] = [u - c, v - r];
  const at = (i: number, j: number) => f[(r + j) * FIELD + c + i];
  const d = ((at(0, 0) * (1 - p) + at(1, 0) * p) * (1 - q) + (at(0, 1) * (1 - p) + at(1, 1) * p) * q) * FIELD_STEP;
  const t = Math.min(1, d / 5);
  return Math.max(0, ground - (levelAt(x, z) - 0.75)) * t * t * (3 - 2 * t);
}
