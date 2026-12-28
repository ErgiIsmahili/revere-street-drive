import { REVERE_CITY, getEffectiveRoadWidth, getRoadSidewalkSpec, type RoadData } from '../data/revereCity';

/**
 * Where the map ends, and what keeps everyone inside. Barriers stand along all of it (mapEndBarriers.ts): around the
 * whole map, and across the main roads that come to an end before that.
 */

type Pt = readonly [number, number];

/** The barrier faces the map this far in from the edge of the ground (m). */
const INSET = 13;
export const END_X = REVERE_CITY.meta.worldW / 2 - INSET;
export const END_Z = REVERE_CITY.meta.worldD / 2 - INSET;

/** A straight stretch of barrier. Its near side runs from a to b, and `out` points away from the map. */
export interface Line {
  a: Pt;
  b: Pt;
  out: Pt;
  length: number;
  /** Where streets run into it, in meters from a. */
  streets: [number, number][];
}

/** Room past the last bit of pavement for turning around. */
const ROOM = 3;
/** Guardrail on both sides of a road that is closed before the edge of the map. */
const WING = 8;

/**
 * Main roads that go on in real life but stop inside the map, by where they stop. The two sides of a divided road
 * share a barrier. Smaller streets that stop are mostly real dead ends.
 */
export const ROAD_ENDS: readonly (readonly Pt[])[] = [
  [[138, -1848], [146, -1844]], // Salem Turnpike to Lynn
  [[2447, -2905], [2456, -2902]], // Lynnway
  [[-2788, 1705]], // Northeast Expressway to Boston
  [[-2659, 1634]],
  [[-2810, 1674], [-2796, 1651]], // Revere Beach Parkway to Everett
  [[-2845, 1574]], // Garfield Avenue
  [[-1422, 3024]], // McClellan Highway to the airport
  [[-2100, 2056]], // Broadway, Chelsea
  [[-2076, 2403]], // Crescent Avenue
  [[-603, 3057]], // Waldemar Avenue
  [[-2964, -1693]], // Beach Street, Malden
  [[-1287, -3044]], // Lincoln Avenue, Saugus
  [[-2616, -1339]], // Eastern Avenue, Malden
  [[-2449, -2003]], // Salem Street
  [[-2476, -1990]],
];

/** From the middle of a street to the outside of its wider sidewalk, and a bit. */
const halfOf = (r: RoadData): number => {
  const { leftW, rightW } = getRoadSidewalkSpec(r);
  return getEffectiveRoadWidth(r) / 2 + Math.max(leftW, rightW) + 0.6;
};

/** Joins stretches that overlap or nearly touch. */
function joined(list: [number, number][]): [number, number][] {
  const out: [number, number][] = [];
  for (const [from, to] of list.sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && from < last[1] + 5) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

function around(): Line[] {
  const [X, Z] = [END_X, END_Z];
  const sides: [Pt, Pt, Pt][] = [
    [[-X, -Z], [X, -Z], [0, -1]],
    [[X, -Z], [X, Z], [1, 0]],
    [[X, Z], [-X, Z], [0, 1]],
    [[-X, Z], [-X, -Z], [-1, 0]],
  ];
  return sides.map(([a, b, out]) => {
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const along: Pt = [(b[0] - a[0]) / length, (b[1] - a[1]) / length];
    const streets: [number, number][] = [];
    for (const r of REVERE_CITY.roads) {
      for (let i = 1; i < r.p.length; i++) {
        const [p, q] = [r.p[i - 1], r.p[i]];
        const [from, to] = [p, q].map(([x, z]) => (x - a[0]) * out[0] + (z - a[1]) * out[1]);
        if (from * to > 0 || from === to) continue;
        const t = from / (from - to);
        const s = (p[0] + (q[0] - p[0]) * t - a[0]) * along[0] + (p[1] + (q[1] - p[1]) * t - a[1]) * along[1];
        if (s < 0 || s > length) continue;
        // A street that comes in at an angle takes up more of the barrier
        const half = halfOf(r) / Math.max(0.35, Math.abs(to - from) / Math.hypot(q[0] - p[0], q[1] - p[1]));
        streets.push([Math.max(0, s - half), Math.min(length, s + half)]);
      }
    }
    return { a, b, out, length, streets: joined(streets) };
  });
}

/** The barrier across a road that stops at these points. Null if no road stops there any more. */
export function acrossRoad(ends: readonly Pt[]): Line | null {
  const found: { x: number; z: number; ux: number; uz: number; half: number }[] = [];
  for (const [x, z] of ends) {
    for (const r of REVERE_CITY.roads) {
      for (const [p, q] of [[r.p[0], r.p[1]], [r.p[r.p.length - 1], r.p[r.p.length - 2]]]) {
        if (Math.hypot(p[0] - x, p[1] - z) > 3) continue;
        const len = Math.hypot(p[0] - q[0], p[1] - q[1]);
        found.push({ x: p[0], z: p[1], ux: (p[0] - q[0]) / len, uz: (p[1] - q[1]) / len, half: halfOf(r) });
      }
    }
  }
  if (!found.length) return null;
  const [sx, sz] = found.reduce(([x, z], f) => [x + f.ux, z + f.uz], [0, 0]);
  const len = Math.hypot(sx, sz);
  const out: Pt = [sx / len, sz / len];
  const along: Pt = [-out[1], out[0]];
  const far = Math.max(...found.map((f) => f.x * out[0] + f.z * out[1])) + ROOM;
  const at = found.map((f) => f.x * along[0] + f.z * along[1]);
  const from = Math.min(...found.map((f, i) => at[i] - f.half)) - WING;
  const to = Math.max(...found.map((f, i) => at[i] + f.half)) + WING;
  const point = (s: number): Pt => [along[0] * s + out[0] * far, along[1] * s + out[1] * far];
  return { a: point(from), b: point(to), out, length: to - from, streets: [[WING, to - from - WING]] };
}

let lines: Line[] | null = null;
let closed: Line[] = [];

/** All the barriers: the four sides of the map first, then the roads that stop before that. */
export function mapEndLines(): readonly Line[] {
  if (!lines) {
    closed = ROAD_ENDS.map(acrossRoad).filter((l) => l !== null);
    lines = [...around(), ...closed];
  }
  return lines;
}

export interface Held {
  x: number;
  z: number;
  /** Points away from the barrier that was touched. */
  nx: number;
  nz: number;
}

/** How thick the barriers are (m). */
export const THICK = 0.6;
const held: Held = { x: 0, z: 0, nx: 0, nz: 0 };

/**
 * Keeps something on its side of the barriers: a person, or a car with this heading and half its length and width.
 * `wasX` and `wasZ` are where it came from, a step ago. Returns null when it does not touch any.
 */
export function holdInside(x: number, z: number, wasX: number, wasZ: number, halfLength: number, halfWidth = halfLength, heading = 0): Held | null {
  if (!lines) mapEndLines();
  const [fx, fz] = [Math.sin(heading), -Math.cos(heading)];
  // How far it reaches in a direction
  const reach = (ux: number, uz: number): number => (halfLength === halfWidth ? halfLength : Math.abs(fx * ux + fz * uz) * halfLength + Math.abs(fz * ux - fx * uz) * halfWidth);
  held.x = x;
  held.z = z;
  held.nx = held.nz = 0;
  const [limitX, limitZ] = [END_X - reach(1, 0), END_Z - reach(0, 1)];
  if (Math.abs(x) > limitX) {
    held.nx = -Math.sign(x);
    held.x = Math.sign(x) * limitX;
  }
  if (Math.abs(z) > limitZ) {
    held.nz = -Math.sign(z);
    held.z = Math.sign(z) * limitZ;
  }
  for (const { a, b, out, length } of closed) {
    const [dx, dz] = [held.x - a[0], held.z - a[1]];
    const past = dx * out[0] + dz * out[1];
    if (past < -4 || past > 4) continue;
    const s = (dx * (b[0] - a[0]) + dz * (b[1] - a[1])) / length;
    if (s < -0.3 || s > length + 0.3) continue;
    const r = reach(out[0], out[1]);
    const back = (wasX - a[0]) * out[0] + (wasZ - a[1]) * out[1] < THICK / 2;
    if (back ? past <= -r : past >= THICK + r) continue;
    const move = back ? -r - past : THICK + r - past;
    held.x += out[0] * move;
    held.z += out[1] * move;
    held.nx = back ? -out[0] : out[0];
    held.nz = back ? -out[1] : out[1];
  }
  if (!held.nx && !held.nz) return null;
  const n = Math.hypot(held.nx, held.nz);
  held.nx /= n;
  held.nz /= n;
  return held;
}

/** Whether the barrier there is concrete, as it is wherever a street runs into it, and not a guardrail. */
export const isBlock = (x: number, z: number): boolean =>
  mapEndLines().some(({ a, b, out, length, streets }) => {
    const [dx, dz] = [x - a[0], z - a[1]];
    const s = (dx * (b[0] - a[0]) + dz * (b[1] - a[1])) / length;
    return Math.abs(dx * out[0] + dz * out[1]) < 6 && streets.some(([from, to]) => s > from && s < to);
  });

/** Whether something this big (m, from its middle) would stand in a barrier. */
export function inBarrier(x: number, z: number, radius: number): boolean {
  return mapEndLines().some(({ a, b, out, length }) => {
    const [dx, dz] = [x - a[0], z - a[1]];
    const past = dx * out[0] + dz * out[1];
    if (past < -radius || past > THICK + radius) return false;
    const s = (dx * (b[0] - a[0]) + dz * (b[1] - a[1])) / length;
    return s > -radius && s < length + radius;
  });
}

/** How far past the end of the map this is (m), below 0 inside of it. */
export const pastMapEnd = (x: number, z: number): number => Math.max(Math.abs(x) - END_X, Math.abs(z) - END_Z);

/** Whether a spot is at the very edge of the map, within `room` meters of the barrier, or beyond. */
export const atMapEnd = (x: number, z: number, room = 0): boolean => pastMapEnd(x, z) > -room;
