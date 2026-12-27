import { boulevardCrossings, walkWidthAt } from '../data/beachBoulevard';
import { BROADWAY_HALF, broadwayCrossings } from '../data/broadway';
import { isUpperRoad } from '../data/crossings';
import { CROSSWALKS } from '../data/eliotCircle';
import { streetCrossings } from '../data/measuredStreets';
import { type RoadData, REVERE_CITY, getCoastXAtZ, getEffectiveRoadWidth, getRoadSidewalkSpec, getSegmentSidewalkWidths, getStreetRecord } from '../data/revereCity';
import { NORTHGATE_WALK, busyStreet } from '../data/streetLife';
import { type Crosswalk, cornerCrosswalks } from './streetSpots';
import { type Leg, type Spot, type TrafficPlan, pointAt, whereIs } from './trafficPlan';

/**
 * Where people on foot can go: along every sidewalk, over crosswalks when nothing comes, and along the beach. Plain
 * math without three.js, so that the checks can run it.
 */

export type PathKind = 'walk' | 'sand' | 'shops';

/** One sidewalk, or another line that people walk along. */
export interface Path {
  kind: PathKind;
  /** Points x, z, and how far along each of them is (m). */
  pts: Float32Array;
  at: Float32Array;
  len: number;
  /** How far to either side of the line there is room. */
  room: number;
  /** Which way the street is, seen while walking along: 1 to the right, -1 to the left, 0 for none. */
  curb: 1 | -1 | 0;
  /** Its street among REVERE_CITY.roads, or -1. */
  road: number;
  name: string | undefined;
  /** See busyStreet(). */
  busy: number;
  upper: boolean;
  /** For whoever goes through its pieces: when each came up last. */
  asked: Uint32Array;
}

export interface PathSpot {
  x: number;
  z: number;
  /** The way along the path. */
  ux: number;
  uz: number;
}

const CELL = 40;
const key = (i: number, j: number): number => (i + 2048) * 4096 + j + 2048;

/** Leaves out paths that are too short to walk along (m). */
const SHORTEST = 12;

function makePath(pts: number[], more: Omit<Path, 'pts' | 'at' | 'len' | 'asked'>): Path | null {
  const at = new Float32Array(pts.length / 2);
  for (let i = 1; i < at.length; i++) at[i] = at[i - 1] + Math.hypot(pts[i * 2] - pts[i * 2 - 2], pts[i * 2 + 1] - pts[i * 2 - 1]);
  const len = at[at.length - 1];
  return len >= SHORTEST ? { ...more, pts: Float32Array.from(pts), at, len, asked: new Uint32Array(at.length) } : null;
}

/** The middle of the sidewalk on one side of a street: `side` 1 is to the right along its points. */
function sidewalk(road: RoadData, index: number, side: 1 | -1): Path | null {
  const { p } = road;
  const half = getEffectiveRoadWidth(road) / 2;
  const pts: number[] = [];
  let room = Infinity;
  // Each point moves out by the mean of the pieces that meet there
  const pieces = p.slice(1).map((b, i) => {
    const l = Math.hypot(b[0] - p[i][0], b[1] - p[i][1]);
    return l > 0.4 ? { nx: -(b[1] - p[i][1]) / l, nz: (b[0] - p[i][0]) / l } : null;
  });
  for (let i = 0; i < p.length; i++) {
    const [a, b] = [pieces[i - 1] ?? pieces[i], pieces[i] ?? pieces[i - 1]];
    if (!a || !b) continue;
    const l = Math.hypot(a.nx + b.nx, a.nz + b.nz);
    if (l < 0.5) continue;
    const [nx, nz] = [(a.nx + b.nx) / l, (a.nz + b.nz) / l];
    const { leftW, rightW } = getSegmentSidewalkWidths(road, nx);
    if (side === 1 ? rightW <= 0.1 && leftW > 0.1 : leftW <= 0.1) return null;
    const [ex, ez] = [p[i][0] + nx * side * (half + 1), p[i][1] + nz * side * (half + 1)];
    const wide = Math.max(1.1, walkWidthAt(road, nx, side, ex, ez));
    room = Math.min(room, wide / 2 - 0.3);
    const out = (half + wide / 2) / Math.max(0.75, l / 2);
    pts.push(p[i][0] + nx * side * out, p[i][1] + nz * side * out);
  }
  if (pts.length < 4) return null;
  // Walking along the points, the street is on the left of the sidewalk on its right
  return makePath(pts, { kind: 'walk', room: Math.max(0.15, room), curb: side === 1 ? -1 : 1, road: index, name: road.n, busy: busyStreet(road.n, road.t), upper: p.some(([x, z]) => isUpperRoad(road, x, z)) });
}

/** Side streets that the state lists without sidewalks have people walking along the edge. */
function walkedOn(road: RoadData): boolean {
  return road.p.length > 1 && (getRoadSidewalkSpec(road).hasSidewalk || (road.t === 2 && getStreetRecord(road).known));
}

export class Paths {
  public readonly list: Path[] = [];
  /** Goes up each time somebody looks through them, see `Path.asked`. */
  public round = 0;
  private readonly cells = new Map<number, { path: Path; piece: number }[]>();

  /** Lays them all out, with a `rest` every couple of milliseconds, since the game is already running by then. */
  public static async lay(rest: () => void | Promise<void>): Promise<Paths> {
    const paths = new Paths();
    const { roads } = REVERE_CITY;
    for (let i = 0; i < roads.length; i++) {
      if (i % 50 === 49) await rest();
      if (walkedOn(roads[i])) for (const side of [1, -1] as const) paths.add(sidewalk(roads[i], i, side));
    }
    return paths;
  }

  private constructor() {
    // Three lines along the sand, from the water to the wall
    for (const off of [22, 30, 38]) {
      const pts: number[] = [];
      for (let z = 1700; z > -1500; z -= 40) pts.push(getCoastXAtZ(z) - off, z);
      this.add(makePath(pts, { kind: 'sand', room: 3, curb: 0, road: -1, name: undefined, busy: 0, upper: false }));
    }
    this.add(makePath(NORTHGATE_WALK.flat(), { kind: 'shops', room: 0.7, curb: 0, road: -1, name: 'Northgate', busy: 6, upper: false }));
  }

  private add(path: Path | null): void {
    if (!path) return;
    this.list.push(path);
    const { pts } = path;
    for (let i = 0; i + 1 < pts.length / 2; i++) {
      const [ax, az, bx, bz] = [pts[i * 2], pts[i * 2 + 1], pts[i * 2 + 2], pts[i * 2 + 3]];
      for (let x = Math.floor(Math.min(ax, bx) / CELL); x <= Math.floor(Math.max(ax, bx) / CELL); x++) {
        for (let z = Math.floor(Math.min(az, bz) / CELL); z <= Math.floor(Math.max(az, bz) / CELL); z++) {
          const list = this.cells.get(key(x, z));
          if (list) list.push({ path, piece: i });
          else this.cells.set(key(x, z), [{ path, piece: i }]);
        }
      }
    }
  }

  /** Every piece of a path in the squares within `reach` of a place, once or more. */
  public near(x: number, z: number, reach: number, visit: (path: Path, piece: number) => void): void {
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
      for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) {
        const list = this.cells.get(key(i, j));
        if (list) for (let k = 0; k < list.length; k++) visit(list[k].path, list[k].piece);
      }
    }
  }

  /** The path closest to a place that `may` be taken from there, and how far along it that is. Null when none is within `reach`. */
  public closest(x: number, z: number, reach: number, may: (path: Path, x: number, z: number) => boolean): { path: Path; s: number; d: number } | null {
    let best: { path: Path; s: number; d: number } | null = null;
    this.near(x, z, reach, (path, i) => {
      if (best && best.path === path && best.d < 0.5) return;
      const { pts, at } = path;
      const [ax, az] = [pts[i * 2], pts[i * 2 + 1]];
      const [ex, ez] = [pts[i * 2 + 2] - ax, pts[i * 2 + 3] - az];
      const l2 = ex * ex + ez * ez;
      if (l2 < 1e-6) return;
      const t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / l2));
      const d = Math.hypot(x - ax - ex * t, z - az - ez * t);
      if (d < (best?.d ?? reach) && may(path, ax + ex * t, az + ez * t)) best = { path, s: at[i] + (at[i + 1] - at[i]) * t, d };
    });
    return best;
  }
}

/** The spot so many meters along a path, `side` meters to the right of it. */
export function along({ pts, at, len }: Path, s: number, side: number, out: PathSpot): void {
  const d = Math.min(len, Math.max(0, s));
  let lo = 0;
  let hi = at.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (at[mid] <= d) lo = mid;
    else hi = mid;
  }
  const l = Math.max(1e-6, at[hi] - at[lo]);
  const f = (d - at[lo]) / l;
  const ax = pts[lo * 2];
  const az = pts[lo * 2 + 1];
  const bx = pts[hi * 2];
  const bz = pts[hi * 2 + 1];
  out.ux = (bx - ax) / l;
  out.uz = (bz - az) / l;
  out.x = ax + (bx - ax) * f - out.uz * side;
  out.z = az + (bz - az) * f + out.ux * side;
}

/** All crosswalks of the city, by the squares they are in. */
export class Crosswalks {
  private readonly cells = new Map<number, Crosswalk[]>();

  constructor() {
    for (const { north: [ax, az], south: [bx, bz] } of streetCrossings()) this.add({ ax, az, bx, bz });
    for (const { west: w, east: e } of broadwayCrossings()) {
      this.add({ ax: w.x - w.n[0] * BROADWAY_HALF, az: w.z - w.n[1] * BROADWAY_HALF, bx: e.x + e.n[0] * BROADWAY_HALF, bz: e.z + e.n[1] * BROADWAY_HALF });
    }
    for (const c of boulevardCrossings()) this.add({ ax: c.x - c.n[0] * 6.1, az: c.z - c.n[1] * 6.1, bx: c.x + c.n[0] * 6.1, bz: c.z + c.n[1] * 6.1 });
    for (const { a, b } of CROSSWALKS) this.add({ ax: (a[0][0] + b[0][0]) / 2, az: (a[0][1] + b[0][1]) / 2, bx: (a[1][0] + b[1][0]) / 2, bz: (a[1][1] + b[1][1]) / 2 });
    for (const c of cornerCrosswalks) this.add(c);
  }

  private add(c: Crosswalk): void {
    const long = Math.hypot(c.bx - c.ax, c.bz - c.az);
    if (long < 3 || long > 26) return;
    const k = key(Math.floor((c.ax + c.bx) / 2 / CELL), Math.floor((c.az + c.bz) / 2 / CELL));
    const list = this.cells.get(k);
    if (list) list.push(c);
    else this.cells.set(k, [c]);
  }

  /** A crosswalk that starts within `reach` of a place, turned so that it does. */
  public from(x: number, z: number, reach: number): Crosswalk | null {
    let best: Crosswalk | null = null;
    let least = reach;
    for (let i = Math.floor((x - 20) / CELL); i <= Math.floor((x + 20) / CELL); i++) {
      for (let j = Math.floor((z - 20) / CELL); j <= Math.floor((z + 20) / CELL); j++) {
        for (const c of this.cells.get(key(i, j)) ?? []) {
          const [a, b] = [Math.hypot(c.ax - x, c.az - z), Math.hypot(c.bx - x, c.bz - z)];
          if (Math.min(a, b) >= least) continue;
          least = Math.min(a, b);
          best = a <= b ? c : { ax: c.bx, az: c.bz, bx: c.ax, bz: c.az };
        }
      }
    }
    return best;
  }
}

// ---------------------------------------------------------------- is it safe to cross?

/** A car that is not where the plan has it, or that somebody drives themselves. */
export interface Mover {
  x: number;
  z: number;
  heading: number;
  speed: number;
}

const SIZE = { long: 2.6, bus: 8.2, wide: 1.05 };
/** Room that people want between themselves and a car: beside it (m), and before one that comes (s). */
const BESIDE = 0.75;
const BEFORE = 1.5;
/** How often it looks at where the cars will be (s). Between two looks a car at 45 km/h drives five meters. */
const LOOK = 0.4;
/** Seconds after getting across for which nothing may come too close either. */
const AFTER = 0.9;

const legs: Leg[] = [];
const keepLeg = (leg: Leg): void => void legs.push(leg);
const spot = { leg: null as unknown as Leg, s: 0, v: 0 } as Spot;
const [here, ahead] = [{ x: 0, z: 0 }, { x: 0, z: 0 }];
/** Seconds after which it also looks where a car has got to by then, since on a corner that is not straight ahead. */
const SOON = 0.9;

/** Whether somebody at (x, z) is on the way of a car, or closer to it than they like. */
function tooClose(x: number, z: number, cx: number, cz: number, fx: number, fz: number, speed: number, back: number): boolean {
  const [dx, dz] = [x - cx, z - cz];
  const front = dx * fx + dz * fz;
  return front > -back - 0.4 && front < SIZE.long + 0.5 + speed * BEFORE && Math.abs(dx * fz - dz * fx) < SIZE.wide + BESIDE;
}

/**
 * Whether one can walk from one curb to the other, starting now, without any car coming near: `clock` is the one that
 * traffic runs on, and `tail` is how many seconds later the last of those who go together comes. The plan says where
 * every car will be, and nobody has to stop.
 */
export function isClear(plan: TrafficPlan, clock: number, { ax, az, bx, bz }: Crosswalk, speed: number, tail: number, movers: readonly Mover[]): boolean {
  const long = Math.hypot(bx - ax, bz - az);
  const alone = long / speed;
  const takes = alone + tail;
  const [mx, mz] = [(ax + bx) / 2, (az + bz) / 2];
  // Whoever is off the plan or drives themselves may do anything: they have to be far, or going away
  for (let i = 0; i < movers.length; i++) {
    const m = movers[i];
    const [dx, dz] = [mx - m.x, mz - m.z];
    const d = Math.hypot(dx, dz);
    if (d > 130) continue;
    const toward = (dx * Math.sin(m.heading) - dz * Math.cos(m.heading)) / Math.max(1, d);
    if (d < long / 2 + 7 || (toward > 0.35 && d < long / 2 + 8 + (m.speed + 3) * (takes + 1.5))) return false;
  }
  legs.length = 0;
  plan.near(mx, mz, 48, keepLeg);
  let clear = true;
  const cars = [0, 1];
  for (let t = 0; t <= takes + AFTER && clear; t += LOOK) {
    // The first of them, and the last
    const [first, last] = [Math.min(1, t / alone), Math.min(1, Math.max(0, t - tail) / alone)];
    const [x, z] = [ax + (bx - ax) * first, az + (bz - az) * first];
    const [lx, lz] = [ax + (bx - ax) * last, az + (bz - az) * last];
    const now = clock + t;
    for (let i = 0; i < legs.length && clear; i++) {
      plan.groupsOn(legs[i], now, ({ round }, group) => {
        for (const number of cars) {
          if (number >= round.cars) break;
          whereIs(round, group, number, now, null, spot);
          pointAt(spot.leg, spot.s, 0, here);
          if (Math.abs(here.x - x) > 40 || Math.abs(here.z - z) > 40) continue;
          pointAt(spot.leg, spot.s + 0.8, 0, ahead);
          const l = Math.hypot(ahead.x - here.x, ahead.z - here.z) || 1;
          const [fx, fz] = [(ahead.x - here.x) / l, (ahead.z - here.z) / l];
          pointAt(spot.leg, spot.s + spot.v * SOON, 0, ahead);
          // Any group may be a bus, which reaches further back
          const back = number === 0 ? SIZE.bus : SIZE.long;
          const near = (px: number, pz: number): boolean => tooClose(px, pz, here.x, here.z, fx, fz, spot.v, back) || Math.hypot(ahead.x - px, ahead.z - pz) < SIZE.long + 0.3;
          if (near(x, z) || (tail > 0 && near(lx, lz))) {
            clear = false;
            return;
          }
        }
      });
    }
  }
  return clear;
}
