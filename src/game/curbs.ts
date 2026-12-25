import { REVERE_CITY, getEffectiveRoadWidth, getRoadSidewalkSpec, getStreetRecord, type RoadData } from '../data/revereCity';
import { inRailCut, nearDeck } from '../data/crossings';
import { isWater, onBridge } from '../data/water';
import { headingOf, joinStreets } from './streetNetwork';

/**
 * Where a car can pull over and somebody can wait for it: on a street with room for people beside it, away from
 * corners, bridges, ramps and rotaries. Plain math (no three.js), checked by `npm run verify:rides`.
 */
export interface Curb {
  /** On the middle line of the street, which is what the GPS goes by. */
  x: number;
  z: number;
  /** Which street, by its place in the city's list. */
  road: number;
  /** The way the street's points run here. Two-way streets are driven the other way too. */
  heading: number;
  oneWay: boolean;
  /** From the middle of the street to its edge (m). */
  half: number;
}

/** A spot beside the street, and the way somebody there looks to face it. */
export interface CurbSide {
  x: number;
  z: number;
  facing: number;
}

/** Clear of a corner by this much, plus half the street that crosses (m). */
const CORNER = 9;
/** Clear of a dead end (m). */
const DEAD_END = 9;
/** Narrower streets leave no way past a stopped car (m). */
const NARROWEST = 6;
/** How far off the pavement people wait: at the very edge, where no pole or tree stands in front of them (m). */
const STAND_BACK = 0.35;

/** Part of a street between two corners where stopping is fine, in meters from the street's first point. */
interface Stretch {
  road: number;
  from: number;
  to: number;
  /** The points of the street it lies between, and the middle and reach of those, to rule it out quickly. */
  first: number;
  last: number;
  x: number;
  z: number;
  reach: number;
}

/** Streets meet where their points agree to 10 cm, as in streetNetwork.ts. */
const keyOf = (p: [number, number]) => (Math.round(p[0] * 10) + 65536) * 131072 + Math.round(p[1] * 10) + 65536;

/** Streets people wait on: the same ones the game's passers-by walk along. */
function suits(road: RoadData): boolean {
  if (!road.n || (road.ow && /\bCircle$/.test(road.n)) || getEffectiveRoadWidth(road) < NARROWEST) return false;
  return getRoadSidewalkSpec(road).hasSidewalk || (road.t === 2 && getStreetRecord(road).known);
}

export class Curbs {
  private readonly streets: RoadData[];
  private readonly far: number[][];
  private readonly stretches: Stretch[] = [];

  constructor(private readonly roads: RoadData[] = REVERE_CITY.roads) {
    this.streets = joinStreets(roads);
    this.far = this.streets.map(({ p }) => {
      const far = [0];
      for (let i = 1; i < p.length; i++) far.push(far[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
      return far;
    });
    const meets = new Map<number, number[]>();
    this.streets.forEach((r, road) => {
      for (const p of r.p) {
        const here = meets.get(keyOf(p));
        if (here) here.push(road);
        else meets.set(keyOf(p), [road]);
      }
    });
    this.streets.forEach((r, road) => {
      if (!suits(roads[road])) return;
      const far = this.far[road];
      const { n } = roads[road];
      let from = 0;
      r.p.forEach((p, i) => {
        const others = meets.get(keyOf(p))!.filter((o) => o !== road);
        if (others.length === 0 && i > 0 && i < r.p.length - 1) return;
        // Where the same street simply carries on under another number there is no corner
        const goesOn = others.length > 0 && others.every((o) => roads[o].n === n);
        const widest = others.reduce((w, o) => Math.max(w, getEffectiveRoadWidth(roads[o]) / 2), 0);
        const room = others.length === 0 ? DEAD_END : goesOn ? 2 : CORNER + widest;
        if (far[i] - room - from > 4) this.add(road, from, far[i] - room);
        from = far[i] + room;
      });
    });
  }

  private add(road: number, from: number, to: number): void {
    const { p } = this.streets[road];
    const far = this.far[road];
    let first = 0;
    while (far[first + 1] < from) first++;
    let last = first + 1;
    while (far[last] < to) last++;
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (let i = first; i <= last; i++) {
      x0 = Math.min(x0, p[i][0]);
      x1 = Math.max(x1, p[i][0]);
      z0 = Math.min(z0, p[i][1]);
      z1 = Math.max(z1, p[i][1]);
    }
    this.stretches.push({ road, from, to, first, last, x: (x0 + x1) / 2, z: (z0 + z1) / 2, reach: Math.hypot(x1 - x0, z1 - z0) / 2 });
  }

  /**
   * The closest place to pull over, on the named street if one is given. Null when there is none within `reach`
   * meters.
   */
  public near(x: number, z: number, street?: string, reach = 90): Curb | null {
    let best = reach;
    let found: { road: number; at: number } | null = null;
    for (const s of this.stretches) {
      if (Math.abs(s.x - x) > s.reach + best || Math.abs(s.z - z) > s.reach + best) continue;
      const { road, from, to } = s;
      if (street && this.roads[road].n !== street) continue;
      const { p } = this.streets[road];
      const far = this.far[road];
      for (let i = s.first; i < s.last; i++) {
        const [ax, az] = p[i];
        const l = far[i + 1] - far[i];
        if (l < 0.01) continue;
        const ux = (p[i + 1][0] - ax) / l;
        const uz = (p[i + 1][1] - az) / l;
        const at = Math.max(from, Math.min(to, far[i] + Math.max(0, Math.min(l, (x - ax) * ux + (z - az) * uz))));
        const t = Math.max(0, Math.min(l, at - far[i]));
        const d = Math.hypot(ax + ux * t - x, az + uz * t - z);
        if (d < best) [best, found] = [d, { road, at: far[i] + t }];
      }
    }
    if (!found) return null;
    const curb = this.at(found.road, found.at);
    return onBridge(curb.x, curb.z) || isWater(curb.x, curb.z) || nearDeck(curb.x, curb.z, 8) || inRailCut(curb.x, curb.z, 8) ? null : curb;
  }

  /** The place this far along a street (m). */
  private at(road: number, meters: number): Curb {
    const { p } = this.streets[road];
    const far = this.far[road];
    let i = 0;
    while (i < p.length - 2 && far[i + 1] < meters) i++;
    const l = Math.max(0.01, far[i + 1] - far[i]);
    const t = (meters - far[i]) / l;
    return {
      x: p[i][0] + (p[i + 1][0] - p[i][0]) * t,
      z: p[i][1] + (p[i + 1][1] - p[i][1]) * t,
      road,
      heading: headingOf(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]),
      oneWay: Boolean(this.roads[road].ow),
      half: getEffectiveRoadWidth(this.roads[road]) / 2,
    };
  }
}

/** The way traffic runs past a curb for a car that comes along at `heading`. */
export const lanePast = (curb: Curb, heading: number): number =>
  curb.oneWay || Math.cos(curb.heading - heading) >= 0 ? curb.heading : curb.heading + Math.PI;

/**
 * Beside the right-hand lane, for cars that come past at `heading`. `along` moves it further down the street and
 * `out` toward the middle of it (m).
 */
export function curbSide(curb: Curb, heading: number, along = 0, out = 0): CurbSide {
  const lane = lanePast(curb, heading);
  const off = curb.half + STAND_BACK - out;
  return {
    x: curb.x + Math.cos(lane) * off + Math.sin(lane) * along,
    z: curb.z + Math.sin(lane) * off - Math.cos(lane) * along,
    facing: lane - Math.PI / 2,
  };
}
