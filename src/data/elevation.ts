import rawElevation from './revereElevation.json';

interface ElevationGridData {
  n: number;
  xMin: number;
  xMax: number;
  zMin: number;
  zMax: number;
  dm: number[]; // elevation in decimeters (0.1m units)
}

const GRID = rawElevation as ElevationGridData;
const N = GRID.n;
const X_MIN = GRID.xMin;
const Z_MIN = GRID.zMin;
const INV_X_SPAN = (N - 1) / (GRID.xMax - GRID.xMin);
const INV_Z_SPAN = (N - 1) / (GRID.zMax - GRID.zMin);
const DM = GRID.dm;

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
}

/** Level pads by map square. Heights are asked for millions of times, and most squares have no pad. */
const PAD_CELL = 64;
const padCells = new Map<number, FlatPad[]>();
const padKey = (cx: number, cz: number): number => (cx + 32768) * 65536 + (cz + 32768);

/**
 * Raw bilinearly-interpolated USGS 3DEP terrain elevation (meters above sea level)
 * for any (x, z) coordinate in Revere, MA. Zero allocations, O(1).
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
  const h00 = DM[row0];
  const h10 = DM[row0 + 1];
  const h01 = DM[row1];
  const h11 = DM[row1 + 1];

  const h0 = h00 + (h10 - h00) * fx;
  const h1 = h01 + (h11 - h01) * fx;
  return (h0 + (h1 - h0) * fz) * 0.1;
}

/**
 * Registers a level graded terrace pad (e.g., basketball court, tennis court, stadium field)
 * so athletic surfaces sit dead-level at their real-world elevation with a smooth hillside blend.
 */
export function registerLevelTerracePad(
  x: number,
  z: number,
  length: number,
  width: number,
  angleRad: number,
  feather = 12.0
): number {
  const y = Math.max(0.4, getRawTerrainHeight(x, z));
  const halfLen = length * 0.5 + 2.5;
  const halfWid = width * 0.5 + 2.5;
  const reach = Math.max(halfLen, halfWid) + feather;
  const pad: FlatPad = { x, z, halfLen, halfWid, cosA: Math.cos(angleRad), sinA: Math.sin(angleRad), feather, reach, y };
  for (let cx = Math.floor((x - reach) / PAD_CELL); cx <= Math.floor((x + reach) / PAD_CELL); cx++) {
    for (let cz = Math.floor((z - reach) / PAD_CELL); cz <= Math.floor((z + reach) / PAD_CELL); cz++) {
      const list = padCells.get(padKey(cx, cz));
      if (list) list.push(pad);
      else padCells.set(padKey(cx, cz), [pad]);
    }
  }
  return y;
}

/**
 * Ground elevation (meters) at world (x, z) including real USGS 3DEP hills
 * (Beachmont Hill ~28m, Overlook Ridge / West Revere ~56m, Revere Beach ~1-2m)
 * plus smooth level terrace pads for sports courts and Della Russo Stadium.
 */
export function getTerrainHeight(x: number, z: number): number {
  let h = getRawTerrainHeight(x, z);
  const pads = padCells.get(padKey(Math.floor(x / PAD_CELL), Math.floor(z / PAD_CELL)));
  if (!pads) return h;
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    const dx = x - p.x;
    const dz = z - p.z;
    if (Math.abs(dx) > p.reach || Math.abs(dz) > p.reach) continue;
    const lx = Math.abs(dx * p.cosA + dz * p.sinA);
    const lz = Math.abs(-dx * p.sinA + dz * p.cosA);
    const ox = lx - p.halfLen;
    const oz = lz - p.halfWid;
    if (ox <= 0 && oz <= 0) return p.y;
    const dist = Math.hypot(Math.max(0, ox), Math.max(0, oz));
    if (dist < p.feather) {
      const t = dist / p.feather;
      const w = 1 - t * t * (3 - 2 * t); // smoothstep blend
      h = h + (p.y - h) * w;
    }
  }
  return h;
}

const slopeScratch = { pitch: 0, roll: 0 };

/**
 * Computes terrain slope pitch (nose-up positive) and roll along a vehicle's heading
 * (where forward = (sin(heading), -cos(heading)), right = (cos(heading), sin(heading))).
 * Zero allocations (reuses module scratch object).
 */
export function getTerrainPitchRoll(
  x: number,
  z: number,
  heading: number,
  sampleDist = 2.2
): { pitch: number; roll: number } {
  const fx = Math.sin(heading);
  const fz = -Math.cos(heading);
  const rx = Math.cos(heading);
  const rz = Math.sin(heading);

  const hF = getTerrainHeight(x + fx * sampleDist, z + fz * sampleDist);
  const hB = getTerrainHeight(x - fx * sampleDist, z - fz * sampleDist);
  const hR = getTerrainHeight(x + rx * sampleDist, z + rz * sampleDist);
  const hL = getTerrainHeight(x - rx * sampleDist, z - rz * sampleDist);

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
