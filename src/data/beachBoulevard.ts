/**
 * Revere Beach Boulevard as measured on the state's 2025 aerial photo (MassGIS, 15 cm, free to use): one width all along,
 * a parking lane on both sides, the promenade up to its wall, and the crosswalks, at many of which the curb stands out
 * into the parking lanes. No three.js, so that the checks can load it. The numbers are in `beachBoulevard.json`.
 */
import { PARKING_LANE, getRoadLaneSpec, getSegmentSidewalkWidths, isBeachBoulevard, type RoadData } from './revereCity';
import { MeasuredLine, type Pt, type Spot } from './measuredLine';
import measured from './beachBoulevard.json';

const street = new MeasuredLine(isBeachBoulevard);

/** Reads a list of [z, value] that runs from south to north. */
function along(list: number[][], z: number): number {
  let [lo, hi] = [0, list.length - 1];
  if (z >= list[0][0]) return list[0][1];
  if (z <= list[hi][0]) return list[hi][1];
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (list[mid][0] >= z) lo = mid;
    else hi = mid;
  }
  const [a, b] = [list[lo], list[hi]];
  return a[1] + ((b[1] - a[1]) * (a[0] - z)) / Math.max(1e-6, a[0] - b[0]);
}

/** From the middle of the street to the outer edge of the promenade, which is the wall wherever there is one. */
export const promenadeEdge = (z: number): number => along(measured.edge, z);

/** A spot on the middle of the street, with the way north `u` and the way to the ocean `n`. */
export const onMiddle = (z: number): Spot => street.at(z);
const place = (x: number, z: number): { z: number; off: number } | null => street.place(x, z);

/** Width of a street's sidewalk beside a point. The promenade is as wide as it is at that spot. */
export function walkWidthAt(road: RoadData, nx: number, side: 1 | -1, x: number, z: number): number {
  const { leftW, rightW } = getSegmentSidewalkWidths(road, nx);
  if (!isBeachBoulevard(road) || nx * side < 0) return side === 1 ? rightW : leftW;
  return Math.max(1.6, promenadeEdge(place(x, z)?.z ?? z) - getRoadLaneSpec(road).effW / 2);
}

/** Walls between the promenade and the sand, as lines from south to north. */
export function promenadeWalls(step = 9): Pt[][] {
  return measured.walls.map(([from, to]) => {
    const n = Math.max(1, Math.round((from - to) / step));
    return Array.from({ length: n + 1 }, (_, i): Pt => {
      const m = onMiddle(from + ((to - from) * i) / n);
      const off = promenadeEdge(m.z);
      return [m.x + m.n[0] * off, m.z + m.n[1] * off];
    });
  });
}
/** Whether a wall, a plaza or a pavilion stands at the outer edge of the promenade there, and not just sand. */
export const promenadeHasEnd = (z: number): boolean => z > measured.walls[measured.walls.length - 1][1];
/** North and south of these the boulevard is no more, and the wall is drawn as on the rest of the shore. */
export const PROMENADE_ENDS = { south: measured.walls[0][0], north: measured.edge[measured.edge.length - 1][0] };

/** Stripes in the parking lanes where nobody may stop: x, z and the way north and to the curb, one for each stripe. */
export function hatching(step = 1.7): { x: number; z: number; u: Pt; n: Pt }[] {
  return measured.hatched.flatMap(([from, to]) => {
    const count = Math.floor((from - to) / step);
    return Array.from({ length: count }, (_, i) => onMiddle(from - (i + 0.5) * step));
  });
}

// ---------------------------------------------------------------- crosswalks, and the curb that stands out beside them

/** How far the curb stands out into the parking lane, half its length there, and the slant at both ends. */
export const BUMP = { deep: PARKING_LANE - 0.4, half: 2.9, slant: 2.6 };

export interface Crossing extends Spot {
  /** Whether the curb stands out on the west and on the east side. */
  out: [boolean, boolean];
}
let crossings: Crossing[] | null = null;
export const boulevardCrossings = (): Crossing[] => (crossings ??= measured.crossings.map(([z, west, east]) => ({ ...onMiddle(z), out: [west === 1, east === 1] })));

/** Whether a point is on a piece of curb that stands out into a parking lane. */
export function onBump(x: number, z: number): boolean {
  if (x < 280 || x > 2130 || z < -1830 || z > 1830) return false;
  for (const c of boulevardCrossings()) {
    if (Math.abs(x - c.x) > 9 || Math.abs(z - c.z) > 9) continue;
    const [a, off] = [Math.abs((x - c.x) * c.u[0] + (z - c.z) * c.u[1]), (x - c.x) * c.n[0] + (z - c.z) * c.n[1]];
    if (!c.out[off > 0 ? 1 : 0] || a > BUMP.half + BUMP.slant) continue;
    const deep = BUMP.deep * Math.min(1, (BUMP.half + BUMP.slant - a) / BUMP.slant);
    const curb = 6.1;
    if (Math.abs(off) > curb - deep && Math.abs(off) <= curb + 0.05) return true;
  }
  return false;
}

/** Whether nobody may park here: near a crosswalk, by the circle, and where the parking lane is hatched or missing. */
export function closedToParking(x: number, z: number): boolean {
  const at = place(x, z);
  if (!at) return false;
  const side = at.off > 0 ? 1 : 0;
  for (const c of boulevardCrossings()) if (Math.hypot(c.x - x, c.z - z) < 12 && Math.abs((x - c.x) * c.u[0] + (z - c.z) * c.u[1]) < (c.out[side] ? BUMP.half + BUMP.slant + 2.6 : 5.2)) return true;
  return measured.closed.some(([from, to, s]) => at.z <= from && at.z >= to && s === (side ? 1 : -1));
}
