import data from '../data/trafficPlan.json';
import pickups from '../data/trashPickups.json';
import { type RoadData } from '../data/revereCity';
import { joinStreets } from './streetNetwork';
import { type Stop, type Track, type Turn, type Way, bearing, cornerTrack, laneTrack, layWay } from './trafficTracks';
import { Drive, FOLLOW, type Hop, type Pickup, makeHop, stopOnTheWay } from './trafficTimes';

/**
 * Where the city's traffic is at any moment. scripts/plan-traffic.mjs worked out rounds along the streets, timed to
 * the lights, on which small groups of cars follow each other all day. Every player's game reads the same rounds, and
 * so everyone in a room sees the same cars without anything being sent.
 */

interface File {
  /** Points added to streets where they cross a faster one that the map does not join them to: street, point before, x, z. */
  cut: number[][];
  /** Street, first and last point, how much of either end belongs to the corner (dm), and what stops cars there. */
  ways: number[][];
  /** Ways that a turn passes over in between, by the two it joins. -1 for turning around at the edge of the map. */
  via: Record<string, number[] | -1>;
  rounds: { cars: number; every: number; start: number; lap: number; legs: (number | null)[] }[];
}

const STOPS: Stop[] = ['none', 'sign', 'light0', 'light1'];
/** Numbers that each leg has in the file. */
const LEG = 7;

/** A spot on a round. */
export interface Spot {
  leg: Leg;
  /** Meters from the start of the leg. */
  s: number;
  v: number;
}

/** A street on a round, and the corner at its end. */
export class Leg {
  public lane!: Track;
  public corner!: Track;
  /** Speeds and places, see trafficTimes.ts. */
  public hop!: Hop;
  public next!: Leg;
  public before!: Leg;
  /** Where a garbage truck stops for a house, if one picks up trash here. */
  public pickups: Pickup[] | null = null;
  /** For near(): the last time it came up. */
  public asked = 0;
  private times: Float32Array | null = null;
  private readonly turn: Turn;

  constructor(
    public readonly round: Round,
    public readonly way: Way,
    turn: Turn,
    /** Which of the lanes of the way it is, from the left, and which one it leads to. */
    public readonly inLane: number,
    private readonly outLane: number,
    /** How it is driven, see Drive.run(). `wait` is null where nobody ever stops. */
    private readonly pace: number,
    private readonly wait: number | null,
    /** Seconds from the start of the round until a group comes in, how long it takes, and its speed on coming in. */
    public readonly from: number,
    public readonly takes: number,
    /** How much of that a garbage truck stands in front of houses. */
    private readonly extra: number,
    private readonly speed: number,
    /** 1 where cars give way to others at the corner. 2 if the plan leaves it to them to sort that out. */
    public readonly gives: number
  ) {
    this.turn = turn;
  }

  /** Works out the tracks and the timetable. Only streets near the player ever need them. */
  public lay(): void {
    if (this.times) return;
    const { way, turn, inLane, outLane, wait } = this;
    const lane = laneTrack(way, inLane, inLane);
    const corner = cornerTrack(turn, inLane, outLane);
    if (!lane || !corner) throw new Error('The traffic plan does not fit the streets any more: npm run plan:traffic');
    this.lane = lane;
    this.corner = corner;
    this.hop = makeHop(lane, corner, turn.to.len - turn.to.start - turn.to.end);
    const [open, dwell] = way.stop === 'sign' ? [Infinity, wait ?? 0] : [wait ?? -Infinity, 0];
    drive.run(this.hop, 0, this.speed, this.pace, open, dwell);
    const times = new Float32Array(drive.n * 3);
    for (let i = 0; i < drive.n; i++) times.set([drive.t[i], drive.at[i], drive.v[i]], i * 3);
    // What is rounded in the file, or a street measured anew since, must not make cars jump at the end: the difference
    // is spread over the time since they last stood still
    let from = 0;
    for (let i = 0; i < drive.n - 1; i++) if (times[i * 3 + 2] < 0.05) from = i;
    const since = times[from * 3];
    const takes = this.takes - this.extra;
    const pace = (takes - since) / Math.max(0.01, times[(drive.n - 1) * 3] - since);
    if (pace > 0.8 && pace < 1.25) for (let i = from + 1; i < drive.n; i++) times[i * 3] = since + (times[i * 3] - since) * pace;
    times[(drive.n - 1) * 3] = takes;
    this.times = this.pickups ? stopOnTheWay(times, this.pickups) : times;
    this.times[this.times.length - 3] = this.takes;
  }

  public get len(): number {
    return this.hop.len;
  }

  /** Where the first car of a group is, so many seconds after it came in, and how fast. */
  public at(t: number, out: Spot): void {
    const times = this.times!;
    let lo = 0;
    let hi = times.length / 3 - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (times[mid * 3] <= t) lo = mid;
      else hi = mid;
    }
    const t0 = times[lo * 3];
    const s0 = times[lo * 3 + 1];
    const v0 = times[lo * 3 + 2];
    const s1 = times[hi * 3 + 1];
    const v1 = times[hi * 3 + 2];
    const f = Math.min(1, Math.max(0, (t - t0) / Math.max(1e-6, times[hi * 3] - t0)));
    out.leg = this;
    // Speed changes evenly in between, and the end is reached exactly
    out.v = v0 + (v1 - v0) * f;
    out.s = s0 + (s1 - s0) * (v0 + v1 > 1e-6 ? (f * (2 * v0 + (v1 - v0) * f)) / (v0 + v1) : f);
  }

  /** The most one can do here (m/s). */
  public limit(s: number): number {
    const { at, limit } = this.hop;
    let lo = 0;
    let hi = at.length - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (at[mid] <= s) lo = mid;
      else hi = mid;
    }
    return limit[lo] + (limit[hi] - limit[lo]) * Math.min(1, Math.max(0, (s - at[lo]) / Math.max(1e-6, at[hi] - at[lo])));
  }

  public get bearing(): { cos: number; sin: number } {
    return (this.turning ??= bearing(this.turn));
  }
  private turning: { cos: number; sin: number } | null = null;
}

const drive = new Drive(8192);

/** A way around the city, back to where it began, on which groups of cars follow each other. */
export interface Round {
  id: number;
  /** The most cars in a group, how many seconds apart groups are, and how long it takes to get around. */
  cars: number;
  every: number;
  lap: number;
  /** When the first group sets out. */
  start: number;
  groups: number;
  legs: Leg[];
  /** One garbage truck goes around here from house to house, and nobody else. */
  pickup: boolean;
}

/** The rounds of the garbage trucks, by number: for each leg with stops how much longer it takes, then where and how long each of them is. */
const collected = new Map(pickups.rounds.map(({ round, legs }) => [round, legs as Record<string, number[] | undefined>]));

const within = (t: number, span: number): number => ((t % span) + span) % span;
const CELL = 110;
const cellKey = (i: number, j: number): number => (i + 512) * 1024 + j + 512;

export class TrafficPlan {
  public readonly rounds: Round[] = [];
  /** Which legs run through each square of the map. */
  private readonly cells = new Map<number, Leg[]>();
  private asked = 0;

  constructor(roads: RoadData[]) {
    const { cut, ways, via, rounds } = data as unknown as File;
    const streets = joinStreets(roads).slice();
    // In the order in which they lie along the street, so later points keep their numbers until it is their turn
    for (let k = cut.length - 1; k >= 0; k--) {
      const [street, after, x, z] = cut[k];
      const road = streets[street];
      streets[street] = { ...road, p: [...road.p.slice(0, after + 1), [x, z], ...road.p.slice(after + 1)] };
    }
    const laid = ways.map(([street, first, last, start, end, stop], id) => {
      const way = layWay(id, streets[street], street, first, last);
      return Object.assign(way, { start: start / 10, end: end / 10, stop: STOPS[stop] });
    });
    rounds.forEach((r, id) => {
      const round: Round = { id, cars: r.cars, every: r.every, lap: r.lap, start: r.start, groups: Math.round(r.lap / r.every), legs: [], pickup: collected.has(id) };
      const stops = collected.get(id);
      const count = r.legs.length / LEG;
      const of = (k: number, i: number): number | null => r.legs[(within(k, count) * LEG + i) as number];
      for (let k = 0, from = 0; k < count; k++) {
        const [way, next] = [laid[of(k, 0)!], laid[of(k + 1, 0)!]];
        const between = via[`${way.id}-${next.id}`];
        const turn: Turn = { from: way, to: next, via: between && between !== -1 ? between.map((w) => laid[w]) : [], about: between === -1 };
        const wait = of(k, 3);
        const [extra = 0, ...places] = stops?.[k] ?? [];
        const takes = of(k, 4)! / 100 + extra;
        const leg = new Leg(round, way, turn, of(k, 1)!, of(k + 1, 1)!, of(k, 2)! / 1000, wait === null ? null : wait / 100, from, takes, extra, of(k - 1, 5)! / 100, of(k, 6)!);
        if (extra > 0) leg.pickups = Array.from({ length: places.length / 2 }, (_, i) => ({ s: places[i * 2], stay: places[i * 2 + 1], at: 0 }));
        round.legs.push(leg);
        from += takes;
      }
      // It has the whole way for itself, and is back when all its stops are done
      if (stops) {
        const lap = r.lap + Object.values(stops).reduce((sum, leg) => sum + leg![0], 0);
        Object.assign(round, { lap, every: lap, groups: 1 });
      }
      round.legs.forEach((leg, k) => {
        leg.next = round.legs[(k + 1) % count];
        leg.next.before = leg;
        this.file(leg);
      });
      this.rounds.push(round);
    });
  }

  private file(leg: Leg): void {
    const { line } = leg.way;
    for (let i = 1; i < line.length; i++) {
      const [[ax, az], [bx, bz]] = [line[i - 1], line[i]];
      const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / (CELL / 3)));
      for (let k = 0; k <= n; k++) {
        const key = cellKey(Math.floor((ax + ((bx - ax) * k) / n) / CELL), Math.floor((az + ((bz - az) * k) / n) / CELL));
        const list = this.cells.get(key);
        if (!list) this.cells.set(key, [leg]);
        else if (list[list.length - 1] !== leg) list.push(leg);
      }
    }
  }

  /** Every leg that comes within about `reach` meters of a place. */
  public near(x: number, z: number, reach: number, visit: (leg: Leg) => void): void {
    this.asked++;
    for (let i = Math.floor((x - reach) / CELL); i <= Math.floor((x + reach) / CELL); i++) {
      for (let j = Math.floor((z - reach) / CELL); j <= Math.floor((z + reach) / CELL); j++) {
        // The corner of the square that is closest
        const dx = Math.max(0, i * CELL - x, x - (i + 1) * CELL);
        const dz = Math.max(0, j * CELL - z, z - (j + 1) * CELL);
        const legs = dx * dx + dz * dz > reach * reach ? undefined : this.cells.get(cellKey(i, j));
        if (!legs) continue;
        for (const leg of legs) {
          if (leg.asked === this.asked) continue;
          leg.asked = this.asked;
          visit(leg);
        }
      }
    }
  }

  /** Calls `visit` with the number of every group whose first car is on a leg. */
  public groupsOn(leg: Leg, clock: number, visit: (leg: Leg, group: number) => void): void {
    const { lap, every, start, groups } = leg.round;
    const t = within(clock - start - leg.from, lap);
    const newest = Math.floor(t / every);
    for (let age = t - newest * every, n = newest; age < leg.takes; age += every, n--) visit(leg, within(n, groups));
  }
}

/**
 * Finds a car on its round at a moment: `number` 0 is the first of its group. `from` is the leg it was on last, if it
 * was asked for a moment ago.
 */
export function whereIs(round: Round, group: number, number: number, clock: number, from: Leg | null, out: Spot): void {
  const t = within(clock - round.start - group * round.every - number * FOLLOW.time, round.lap);
  let leg = from ?? findLeg(round, t);
  // Time only goes on, and on to the next leg now and then
  if (from) {
    for (let k = 0; k < 4 && within(t - leg.from, round.lap) >= leg.takes; k++) leg = leg.next;
    if (within(t - leg.from, round.lap) >= leg.takes) leg = findLeg(round, t);
  }
  leg.lay();
  leg.at(within(t - leg.from, round.lap), out);
  // The others do what the first did, a little later and shorter
  out.s -= number * FOLLOW.gap;
  while (out.s < 0) {
    out.leg = out.leg.before;
    out.leg.lay();
    out.s += out.leg.len;
  }
}

/** Seconds since a garbage truck got to one of its stops on a leg, by the timetable. */
export function sinceStop(leg: Leg, stop: number, clock: number): number {
  const { round } = leg;
  leg.lay();
  return within(clock - round.start - leg.from, round.lap) - leg.pickups![stop].at;
}

function findLeg(round: Round, t: number): Leg {
  let lo = 0;
  let hi = round.legs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (round.legs[mid].from <= t) lo = mid;
    else hi = mid - 1;
  }
  return round.legs[lo];
}

/** The point of a track so many meters along, moved to the right by `side`. */
export function pointOn(track: Track, s: number, side: number, out: { x: number; z: number }): void {
  const { pts, step } = track;
  const last = pts.length / 2 - 1;
  const at = Math.min(last - 1e-6, Math.max(0, s / step));
  const i = Math.floor(at);
  const f = at - i;
  const ax = pts[i * 2];
  const az = pts[i * 2 + 1];
  const bx = pts[i * 2 + 2];
  const bz = pts[i * 2 + 3];
  out.x = ax + (bx - ax) * f;
  out.z = az + (bz - az) * f;
  if (side === 0) return;
  out.x -= ((bz - az) / step) * side;
  out.z += ((bx - ax) / step) * side;
}

/** The point so many meters from the start of a leg, or before or after it. */
export function pointAt(leg: Leg, s: number, side: number, out: { x: number; z: number }): void {
  while (s < 0) {
    leg = leg.before;
    leg.lay();
    s += leg.len;
  }
  while (s >= leg.len) {
    s -= leg.len;
    leg = leg.next;
    leg.lay();
  }
  if (s < leg.lane.len) pointOn(leg.lane, s, side, out);
  else pointOn(leg.corner, s - leg.lane.len, side, out);
}

/** A number from 0 to 1 that looks random and is the same for everyone. */
export function chance(a: number, b: number, c: number): number {
  let h = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b) ^ Math.imul(c + 1, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}
