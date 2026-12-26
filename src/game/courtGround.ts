import * as THREE from 'three';
import { REVERE_BASKETBALL_COURTS, REVERE_TENNIS_COURTS, slabOf } from '../data/courts';
import { crossingAt } from '../data/crossings';
import { getTerrainHeight } from '../data/elevation';
import { REVERE_CITY, getEffectiveRoadWidth } from '../data/revereCity';
import type { CutGround } from './revereWater';

/** A square of the ground is drawn in this many parts along each of its sides, which makes them about 2 m. */
const PARTS = 8;
const ROW = PARTS + 1;
/** Around a court, up to this far from its paving, the ground is on its way from the level of the court to the real one (m). */
const AROUND = 22;
/** Squares where the drawn ground is closer than this to the real one stay as they are (m). */
const CLOSE_ENOUGH = 0.02;
/** Ground under streets stays this far below them (m). */
const UNDER_STREETS = 0.14;

interface CourtGround extends CutGround {
  /** Height of the finer ground at a spot on the edge of it, or null where the ground is coarse on all sides. */
  beside: (x: number, z: number) => number | null;
}

/**
 * The ground is drawn flat between points 17 m apart. Next to a court on a slope that is too coarse: grass came up
 * through the corners of the court, and people stood in the ground or above it. Here the squares around courts are drawn
 * in finer pieces, which follow the level ground of the court and the slope around it. `h` are the heights of the points
 * on the lines `xs` and `zs`.
 */
export function refineAroundCourts({ geometry, heightAt }: CutGround, xs: number[], zs: number[], h: Float32Array): CourtGround {
  const nx = xs.length;
  const line = (lines: number[], v: number): number => {
    let lo = 0;
    for (let hi = lines.length - 2; lo < hi; ) {
      const mid = (lo + hi + 1) >> 1;
      if (lines[mid] <= v) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  /** Between the corners of square `a`, on the two flat triangles it is drawn with. */
  const flat = (at: (k: number) => number, a: number, u: number, v: number): number =>
    u + v <= 1 ? at(a) + (at(a + 1) - at(a)) * u + (at(a + nx) - at(a)) * v : at(a + nx + 1) + (at(a + nx) - at(a + nx + 1)) * (1 - u) + (at(a + 1) - at(a + nx + 1)) * (1 - v);
  /** How far a point was lowered to stay under a street. */
  const lowered = (k: number): number => h[k] - getTerrainHeight(xs[k % nx], zs[Math.floor(k / nx)]);
  const drawn = (k: number): number => h[k];

  const squares = new Set<number>();
  const courts = [...REVERE_BASKETBALL_COURTS, ...REVERE_TENNIS_COURTS];
  for (const c of courts) {
    const reach = Math.hypot(...slabOf(c)) / 2 + AROUND;
    for (let j = line(zs, c.z - reach); j <= line(zs, c.z + reach); j++) {
      for (let i = line(xs, c.x - reach); i <= line(xs, c.x + reach); i++) {
        // Crossings have finer ground of their own, which meets the squares around it
        const parts = [0.06, 0.3, 0.5, 0.7, 0.94];
        if (!parts.some((u) => parts.some((v) => crossingAt(xs[i] + (xs[i + 1] - xs[i]) * u, zs[j] + (zs[j + 1] - zs[j]) * v)))) squares.add(j * nx + i);
      }
    }
  }

  // Of these, the ones that no water runs through, and where it makes a difference
  const index = geometry.getIndex()!.array;
  const squareOf = (q: number): number => {
    const [a, b, c] = [index[q], index[q + 1], index[q + 2]];
    if (a >= h.length || b >= h.length || c >= h.length) return -1;
    return b === a + nx && c === a + 1 ? a : b === a + 1 && c === a + 1 - nx ? a - nx : -1;
  };
  const whole = new Map<number, number>();
  for (let q = 0; q < index.length; q += 3) {
    const a = squareOf(q);
    if (squares.has(a)) whole.set(a, (whole.get(a) ?? 0) + 1);
  }
  const place = (a: number, u: number, v: number): [x: number, z: number] => {
    const [i, j] = [a % nx, Math.floor(a / nx)];
    return [xs[i] + (xs[i + 1] - xs[i]) * u, zs[j] + (zs[j + 1] - zs[j]) * v];
  };
  const fine = new Map<number, Float32Array>();
  for (const [a, triangles] of whole) {
    if (triangles !== 2) continue;
    const ys = new Float32Array(ROW * ROW);
    let most = 0;
    for (let k = 0; k < ys.length; k++) {
      const [u, v] = [(k % ROW) / PARTS, Math.floor(k / ROW) / PARTS];
      ys[k] = getTerrainHeight(...place(a, u, v)) + flat(lowered, a, u, v);
      most = Math.max(most, Math.abs(ys[k] - flat(drawn, a, u, v)));
    }
    if (most > CLOSE_ENOUGH) fine.set(a, ys);
  }

  const { worldW, worldD } = REVERE_CITY.meta;
  const all = allStreets();
  const streets = courts.flatMap((c) => streetsNear(c.x, c.z, 90, all));
  const [pos, nor, uvs, idx]: number[][] = [[], [], [], []];
  for (let q = 0; q < index.length; q += 3) if (!fine.has(squareOf(q))) idx.push(index[q], index[q + 1], index[q + 2]);
  const first = geometry.getAttribute('position').count;
  for (const [a, ys] of fine) {
    const base = first + pos.length / 3;
    const near = streetsNear(...place(a, 0.5, 0.5), xs[2] - xs[1], streets);
    for (let k = 0; k < ys.length; k++) {
      const [p, q] = [k % ROW, Math.floor(k / ROW)];
      const [u, v] = [p / PARTS, q / PARTS];
      const [x, z] = place(a, u, v);
      // On the edge to a square that stays coarse it has to meet that one. The finer ground of a crossing comes to meet this
      const coarse = (square: number, dx: number, dz: number): boolean => !fine.has(square) && !crossingAt(x + dx, z + dz);
      const rim = (p === 0 && coarse(a - 1, -0.1, 0)) || (p === PARTS && coarse(a + 1, 0.1, 0)) || (q === 0 && coarse(a - nx, 0, -0.1)) || (q === PARTS && coarse(a + nx, 0, 0.1));
      if (rim) ys[k] = flat(drawn, a, u, v);
      else if (onStreet(x, z, near)) ys[k] = Math.min(ys[k], getTerrainHeight(x, z) - UNDER_STREETS);
      pos.push(x, ys[k], z);
      uvs.push(x / worldW + 0.5, 0.5 - z / worldD);
      // The shape of the ground itself, so that no seams show
      const slope = [getTerrainHeight(x - 1, z) - getTerrainHeight(x + 1, z), 2, getTerrainHeight(x, z - 1) - getTerrainHeight(x, z + 1)];
      const l = Math.hypot(...slope);
      nor.push(slope[0] / l, slope[1] / l, slope[2] / l);
      if (p < PARTS && q < PARTS) idx.push(base + k, base + k + ROW, base + k + 1, base + k + ROW, base + k + ROW + 1, base + k + 1);
    }
  }

  const joined = new THREE.BufferGeometry();
  for (const [name, more, size] of [['position', pos, 3], ['normal', nor, 3], ['uv', uvs, 2]] as const) {
    const own = geometry.getAttribute(name).array as Float32Array;
    const all = new Float32Array(own.length + more.length);
    all.set(own);
    all.set(more, own.length);
    joined.setAttribute(name, new THREE.BufferAttribute(all, size));
  }
  joined.setIndex(idx);
  geometry.dispose();

  /** Height at a spot in square (i, j), or null where that one is coarse. */
  const finer = (i: number, j: number, x: number, z: number): number | null => {
    const ys = fine.get(j * nx + i);
    if (!ys) return null;
    const [u, v] = [((x - xs[i]) / (xs[i + 1] - xs[i])) * PARTS, ((z - zs[j]) / (zs[j + 1] - zs[j])) * PARTS];
    const [p, q] = [Math.max(0, Math.min(PARTS - 1, Math.floor(u))), Math.max(0, Math.min(PARTS - 1, Math.floor(v)))];
    const [s, t, k] = [u - p, v - q, q * ROW + p];
    return s + t <= 1 ? ys[k] + (ys[k + 1] - ys[k]) * s + (ys[k + ROW] - ys[k]) * t : ys[k + ROW + 1] + (ys[k + ROW] - ys[k + ROW + 1]) * (1 - s) + (ys[k + 1] - ys[k + ROW + 1]) * (1 - t);
  };
  return {
    geometry: joined,
    heightAt: (x, z) => finer(line(xs, x), line(zs, z), x, z) ?? heightAt(x, z),
    beside: (x, z) => {
      for (const [dx, dz] of [[0.05, 0], [-0.05, 0], [0, 0.05], [0, -0.05]]) {
        const y = finer(line(xs, x + dx), line(zs, z + dz), x, z);
        if (y !== null) return y;
      }
      return null;
    },
  };
}

type Piece = [ax: number, az: number, bx: number, bz: number, half: number];

/** The straight pieces of streets that come close to a spot, by `reach` meters. */
function streetsNear(x: number, z: number, reach: number, among: readonly Piece[]): Piece[] {
  return among.filter(([ax, az, bx, bz, half]) => {
    const r = reach + half;
    return x > Math.min(ax, bx) - r && x < Math.max(ax, bx) + r && z > Math.min(az, bz) - r && z < Math.max(az, bz) + r;
  });
}

const allStreets = (): Piece[] =>
  REVERE_CITY.roads.flatMap((road) => {
    const half = getEffectiveRoadWidth(road) / 2 + 0.3;
    return road.p.slice(1).map(([bx, bz], k): Piece => [...road.p[k], bx, bz, half]);
  });

const onStreet = (x: number, z: number, streets: readonly Piece[]): boolean =>
  streets.some(([ax, az, bx, bz, half]) => {
    const [ex, ez] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    return Math.hypot(x - ax - ex * t, z - az - ez * t) < half;
  });
