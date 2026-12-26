import rawElevation from './revereElevation.json';
import { BRIDGES, eachGroundChange } from './water';
import { crossingAt, deckAt, goesOver, inCut, onDeck } from './crossings';

interface ElevationGridData {
  n: number;
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  dm: number[]; // elevation in decimeters (0.1m units)
}

const GRID = rawElevation as ElevationGridData;
/** The survey grid is drawn four times finer, so beaches and river banks can have a shape of their own. */
const FINER = 4;
const N = (GRID.n - 1) * FINER + 1;
const X_MIN = GRID.xMin;
const Z_MIN = GRID.zMin;
const INV_X_SPAN = (N - 1) / (GRID.xMax - GRID.xMin);
const INV_Z_SPAN = (N - 1) / (GRID.zMax - GRID.zMin);
/** Heights in meters. */
const HEIGHTS = new Float32Array(N * N);
for (let j = 0; j < N; j++) {
  const row = Math.min(GRID.n - 2, Math.floor(j / FINER));
  const v = j / FINER - row;
  for (let i = 0; i < N; i++) {
    const col = Math.min(GRID.n - 2, Math.floor(i / FINER));
    const u = i / FINER - col;
    const at = row * GRID.n + col;
    const near = GRID.dm[at] + (GRID.dm[at + 1] - GRID.dm[at]) * u;
    const far = GRID.dm[at + GRID.n] + (GRID.dm[at + GRID.n + 1] - GRID.dm[at + GRID.n]) * u;
    HEIGHTS[j * N + i] = (near + (far - near) * v) * 0.1;
  }
}
eachGroundChange((point, height) => {
  HEIGHTS[point] = height;
});

interface FlatPad {
  x: number;
  z: number;
  halfLen: number;
  halfWid: number;
  cosA: number;
  sinA: number;
  feather: number;
  /** No farther than this from the middle does the pad change anything. */
  reach: number;
  y: number;
  /** Set on bridges, which run from one height to another and may rise in the middle. */
  deck?: { from: number; to: number; rise: number; ramp: number; banked: boolean };
}

/** Level ground under a court: its paving, and `around` it as far as the level part goes. */
interface CourtPad extends FlatPad {
  paving: [halfLen: number, halfWid: number];
}

/** Level pads and bridges by map square. Heights are asked for millions of times, and most squares have no pad. */
const PAD_CELL = 64;
const padCells = new Map<number, FlatPad[]>();
/** The same for courts, which come last: the ground around them goes from one to the next, and to whatever else is there. */
const courtCells = new Map<number, CourtPad[]>();
const padKey = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);

/**
 * Raw USGS 3DEP terrain elevation (meters above sea level) for any (x, z) coordinate
 * in Revere, MA, straight between the points of the grid. Zero allocations, O(1).
 */
export function getRawTerrainHeight(x: number, z: number): number {
  let gx = (x - X_MIN) * INV_X_SPAN;
  let gz = (z - Z_MIN) * INV_Z_SPAN;
  if (gx < 0) gx = 0;
  else if (gx > N - 1.0001) gx = N - 1.0001;
  if (gz < 0) gz = 0;
  else if (gz > N - 1.0001) gz = N - 1.0001;

  const ix = gx | 0;
  const iz = gz | 0;
  const fx = gx - ix;
  const fz = gz - iz;

  const row0 = iz * N + ix;
  const row1 = row0 + N;
  const h00 = HEIGHTS[row0];
  const h10 = HEIGHTS[row0 + 1];
  const h01 = HEIGHTS[row1];
  const h11 = HEIGHTS[row1 + 1];

  // The two flat triangles the ground is drawn with, so nothing sinks into it or floats over it
  return fx + fz <= 1 ? h00 + (h10 - h00) * fx + (h01 - h00) * fz : h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
}

/** Whether a spot has finer ground of its own, with no bridges, on which courts and fields are level already. */
export function onLevelGround(x: number, z: number): boolean {
  return crossingAt(x, z)?.decks.length === 0;
}

/**
 * Registers a level graded terrace pad for a ball field, so that it sits dead-level at its real-world elevation with a
 * smooth hillside blend.
 */
export function registerLevelTerracePad(
  x: number,
  z: number,
  length: number,
  width: number,
  angleRad: number,
  feather = 12.0,
  /** Height to level to; the height of the ground at the middle if left out. */
  level?: number
): number {
  if (onLevelGround(x, z)) return getCrossingHeight(x, z, false);
  const y = level ?? Math.max(0.4, getRawTerrainHeight(x, z));
  const halfLen = length * 0.5 + 2.5;
  const halfWid = width * 0.5 + 2.5;
  addPad({ x, z, halfLen, halfWid, cosA: Math.cos(angleRad), sinA: Math.sin(angleRad), feather, reach: Math.hypot(halfLen, halfWid) + feather, y });
  return y;
}

/**
 * Levels the ground under a court whose paving is `length` by `width`, and up to `around` meters from it, at the height
 * `level`. From there it slopes to the ground nearby within `feather` meters. Courts on ground that is level already
 * stay as they are.
 */
export function registerCourtPad({ x, z, angle }: { x: number; z: number; angle: number }, [length, width]: [number, number], around: number, feather: number, level: number): void {
  if (onLevelGround(x, z)) return;
  const [halfLen, halfWid] = [length / 2 + around, width / 2 + around];
  const pad: CourtPad = { x, z, halfLen, halfWid, cosA: Math.cos(angle), sinA: Math.sin(angle), feather, reach: Math.hypot(halfLen, halfWid) + feather, y: Math.max(0.4, level), paving: [length / 2, width / 2] };
  addPad(pad, courtCells);
}

/** Digs out a bank next to a court down to the level of the court: `along` and `across` are from and to, from its middle (m). */
export function levelBank(court: { x: number; z: number; angle: number }, along: [number, number], across: [number, number], feather: number): void {
  const [cosA, sinA] = [Math.cos(court.angle), Math.sin(court.angle)];
  const [u, v] = [(along[0] + along[1]) / 2, (across[0] + across[1]) / 2];
  const [halfLen, halfWid] = [(along[1] - along[0]) / 2, (across[1] - across[0]) / 2];
  const y = getTerrainHeight(court.x, court.z);
  addPad({ x: court.x + u * cosA - v * sinA, z: court.z + u * sinA + v * cosA, halfLen, halfWid, cosA, sinA, feather, reach: Math.hypot(halfLen, halfWid) + feather, y });
}

function addPad<P extends FlatPad>(pad: P, cells: Map<number, P[]> = padCells as Map<number, P[]>): void {
  const { x, z, reach } = pad;
  for (let cx = Math.floor((x - reach) / PAD_CELL); cx <= Math.floor((x + reach) / PAD_CELL); cx++) {
    for (let cz = Math.floor((z - reach) / PAD_CELL); cz <= Math.floor((z + reach) / PAD_CELL); cz++) {
      const list = cells.get(padKey(cx, cz));
      if (list) list.push(pad);
      else cells.set(padKey(cx, cz), [pad]);
    }
  }
}

// Bridges keep their roads and tracks level from bank to bank, whatever the ground does under them
for (const { a, b, half, rise, ends } of BRIDGES) {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const ramp = ends ? 30 : Math.min(80, len * 0.3);
  addPad({
    x: (a[0] + b[0]) / 2,
    z: (a[1] + b[1]) / 2,
    halfLen: len / 2 + (rise > 0 ? ramp : 4),
    halfWid: half + 2.6,
    cosA: ux,
    sinA: uz,
    feather: rise > 3 ? 11 : 5,
    reach: len / 2 + half + ramp + 14,
    y: 0,
    deck: {
      from: ends?.[0] ?? Math.max(1.2, getRawTerrainHeight(a[0] - ux * 12, a[1] - uz * 12)),
      to: ends?.[1] ?? Math.max(1.2, getRawTerrainHeight(b[0] + ux * 12, b[1] + uz * 12)),
      rise,
      ramp,
      banked: ends !== null,
    },
  });
}

type Street = { n?: string; t?: number; p: [number, number][] };
/** Between the walls of the crossings that this street goes over, heights are those of the deck, not of the ground below. */
let measured: Street | null = null;

/** Measures heights the way a street that goes over the bridge has them. Everything else is measured on the ground. */
export function measureFor(road: Street | null): void {
  measured = road;
}

/** Height of the ground at a crossing: the bank and the deck carried on from it, or the bottom of the cut when `low`. */
export function getCrossingHeight(x: number, z: number, low: boolean): number {
  const raw = getRawTerrainHeight(x, z);
  const c = crossingAt(x, z);
  if (!c) return raw;
  return low ? c.low(x, z, raw) : c.high(x, z, raw);
}

/** Height of the deck of a bridge at a spot, or null where there is none. */
export function getDeckHeight(x: number, z: number): number | null {
  return onDeck(x, z) ? getCrossingHeight(x, z, false) : null;
}

/** What something at height `y` stands on: the bridge deck when it is up there, the ground otherwise. */
export function getHeightNear(x: number, z: number, y: number): number {
  const ground = getTerrainHeight(x, z);
  const deck = getDeckHeight(x, z);
  return deck !== null && y > ground + (deck - ground) * 0.35 ? deck : ground;
}

/** Where something put down on the map starts out: on a bridge deck when it faces along the deck, else on the ground. */
export function getStartHeight(x: number, z: number, heading: number): number {
  const d = deckAt(x, z);
  if (!d) return getTerrainHeight(x, z);
  const [fx, fz] = [Math.sin(heading), -Math.cos(heading)];
  const facing = ([ax, az]: [number, number]): number => Math.abs(fx * ax + fz * az);
  return facing(d.along) >= facing(d.under) || crossingAt(x, z)!.rails ? getDeckHeight(x, z)! : getTerrainHeight(x, z);
}

/**
 * Ground elevation (meters) at world (x, z) including real USGS 3DEP hills
 * (Beachmont Hill ~28m, Overlook Ridge / West Revere ~56m, Revere Beach ~1-2m)
 * plus smooth level terrace pads for sports courts and Della Russo Stadium.
 */
export function getTerrainHeight(x: number, z: number): number {
  const c = crossingAt(x, z);
  return levelPads(x, z, c ? getCrossingHeight(x, z, !(measured && goesOver(measured, c, x, z)) && inCut(c, x, z)) : getRawTerrainHeight(x, z));
}

/** Height `h` of the ground at a spot, with the level courts and fields and the bridges over water worked in. */
export function levelPads(x: number, z: number, h: number): number {
  const key = padKey(Math.floor(x / PAD_CELL), Math.floor(z / PAD_CELL));
  const pads = padCells.get(key);
  const courts = courtCells.get(key);
  if (pads) h = levelFields(pads, x, z, h);
  return courts ? levelCourts(courts, x, z, h) : h;
}

/** Between two courts the one whose paving is closer counts more, so each lies level and no step runs between them. */
function levelCourts(courts: CourtPad[], x: number, z: number, h: number): number {
  let [level, weights, most] = [0, 0, 0];
  for (const p of courts) {
    const [dx, dz] = [x - p.x, z - p.z];
    if (Math.abs(dx) > p.reach || Math.abs(dz) > p.reach) continue;
    const lx = Math.abs(dx * p.cosA + dz * p.sinA);
    const lz = Math.abs(-dx * p.sinA + dz * p.cosA);
    const far = Math.hypot(Math.max(0, lx - p.halfLen), Math.max(0, lz - p.halfWid)) / p.feather;
    if (far >= 1) continue;
    const off = Math.hypot(Math.max(0, lx - p.paving[0]), Math.max(0, lz - p.paving[1]));
    if (off === 0) return p.y;
    const w = 1 - far * far * (3 - 2 * far); // smoothstep blend
    const counts = w / (off * off);
    level += p.y * counts;
    weights += counts;
    most = Math.max(most, w);
  }
  return weights > 0 ? h + (level / weights - h) * most : h;
}

function levelFields(pads: FlatPad[], x: number, z: number, h: number): number {
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    const dx = x - p.x;
    const dz = z - p.z;
    if (Math.abs(dx) > p.reach || Math.abs(dz) > p.reach) continue;
    const lx = Math.abs(dx * p.cosA + dz * p.sinA);
    const lz = Math.abs(-dx * p.sinA + dz * p.cosA);
    const ox = lx - p.halfLen;
    const oz = lz - p.halfWid;
    let y = p.y;
    if (p.deck) {
      const { from, to, rise, ramp, banked } = p.deck;
      const along = dx * p.cosA + dz * p.sinA;
      const half = p.halfLen - (rise > 0 ? ramp : 4);
      const u = Math.min(1, Math.max(0, along / (half * 2) + 0.5));
      const t = Math.min(1, Math.max(0, banked ? (half - lx) / half : (half - lx + ramp) / (ramp * 2)));
      y = from + (to - from) * u + rise * t * t * (3 - 2 * t);
      // Past the ends the deck hands over to the land
      if (lx > half) y = h + (y - h) * Math.max(0, 1 - (lx - half) / (p.halfLen - half));
    }
    if (ox <= 0 && oz <= 0) {
      if (!p.deck) return y;
      h = y;
      continue;
    }
    const dist = Math.hypot(Math.max(0, ox), Math.max(0, oz));
    if (dist < p.feather) {
      const t = dist / p.feather;
      const w = 1 - t * t * (3 - 2 * t); // smoothstep blend
      h = h + (y - h) * w;
    }
  }
  return h;
}

const slopeScratch = { pitch: 0, roll: 0 };

/**
 * Computes terrain slope pitch (nose-up positive) and roll along a vehicle's heading
 * (where forward = (sin(heading), -cos(heading)), right = (cos(heading), sin(heading))).
 * With a height `y`, the slope is that of the level there: a bridge or what is under it.
 */
export function getTerrainPitchRoll(
  x: number,
  z: number,
  heading: number,
  sampleDist = 2.2,
  y?: number
): { pitch: number; roll: number } {
  const fx = Math.sin(heading);
  const fz = -Math.cos(heading);
  const rx = Math.cos(heading);
  const rz = Math.sin(heading);

  const at = y === undefined ? getTerrainHeight : (px: number, pz: number): number => getHeightNear(px, pz, y);
  const hF = at(x + fx * sampleDist, z + fz * sampleDist);
  const hB = at(x - fx * sampleDist, z - fz * sampleDist);
  const hR = at(x + rx * sampleDist, z + rz * sampleDist);
  const hL = at(x - rx * sampleDist, z - rz * sampleDist);

  slopeScratch.pitch = Math.atan2(hF - hB, sampleDist * 2);
  slopeScratch.roll = Math.atan2(hL - hR, sampleDist * 2);
  return slopeScratch;
}

/**
 * Computes minimum and maximum terrain height across a 2D polygon footprint (for building foundation skirts).
 */
export function getFootprintElevationRange(pts: [number, number][]): {
  minY: number;
  maxY: number;
  avgY: number;
} {
  if (!pts || pts.length === 0) return { minY: 0, maxY: 0, avgY: 0 };
  let minY = Infinity;
  let maxY = -Infinity;
  let sum = 0;
  for (let i = 0; i < pts.length; i++) {
    const h = getTerrainHeight(pts[i][0], pts[i][1]);
    if (h < minY) minY = h;
    if (h > maxY) maxY = h;
    sum += h;
  }
  return { minY, maxY, avgY: sum / pts.length };
}

/**
 * Grid lines for drawing the ground. They pass through every elevation sample, with `parts` steps
 * in between, so the drawn surface agrees with getTerrainHeight() and never cuts through a road.
 */
export function getTerrainGridLines(parts: number, halfW: number, halfD: number): { xs: number[]; zs: number[] } {
  const lines = (min: number, step: number, half: number): number[] => {
    const out = [-half];
    for (let i = 0; i < (N - 1) * parts + 1; i++) {
      const v = min + (i * step) / parts;
      if (v > -half + 0.5 && v < half - 0.5) out.push(v);
    }
    out.push(half);
    return out;
  };
  return { xs: lines(X_MIN, 1 / INV_X_SPAN, halfW), zs: lines(Z_MIN, 1 / INV_Z_SPAN, halfD) };
}
