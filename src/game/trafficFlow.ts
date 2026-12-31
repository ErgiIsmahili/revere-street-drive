import { getDeckHeight, getTerrainHeight } from '../data/elevation';
import { type Leg, type Round, type Spot, type TrafficPlan, chance, pointAt, whereIs } from './trafficPlan';
import { LIGHTS, sinceGreen } from './lightCycle';
import { NOSE } from './trafficTimes';
import { type Track, isUpper } from './trafficTracks';

/**
 * The cars around the player. As long as nothing is in its way, a car is exactly where the plan (trafficPlan.ts) has
 * it, for everybody in a room. When a player gets in its way it brakes, and then drives by itself: it follows the
 * car in front, stops at red lights, lets others pass at corners and goes a little faster until it has caught up
 * with the plan again. Plain math without three.js, so that the checks can run it.
 */

/** What the plan does not know of: the players' cars, and people on foot. */
export interface Someone {
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  /** Half its length and width (m). */
  long: number;
  wide: number;
}

export interface TrafficCar {
  x: number;
  y: number;
  z: number;
  heading: number;
  currentSpeed: number;
  /** Says how big it is, see carSize(). */
  radius: number;
  long: number;
  wide: number;
  /** A bus or a truck, which takes the place of a group of two cars. Its middle is that far behind where the first of them would be (m). */
  big: boolean;
  truck: boolean;
  /** It blinks on both sides: it stands for a house, or is about to. */
  hazards: boolean;
  /** From its middle to an axle (m). */
  axle: number;
  back: number;
  /** Lean of the street it stands on. */
  pitch: number;
  roll: number;
  /** Which car it is on which round. */
  round: Round;
  group: number;
  number: number;
  /** What it looks like: the same number, from 0 to 1, for everyone. */
  look: number;
  /** Where the player ran into it, to the right of its middle and behind it, and how far that pushed it in the same two ways (m). */
  dent: [number, number, number, number];
  /** Speeding up or, below zero, braking (m/s²). */
  gas: number;
  /** Meters driven, which way the front wheels point, and how far the nose dips while braking. */
  driven: number;
  steer: number;
  dip: number;
  braking: boolean;
  /** -1 or 1 while it signals left or right. */
  blinker: number;
  /** From 0 to 1: cars fade in and out where the view of traffic ends. */
  shown: number;
  /** Where the plan has it, and where it is. The same unless something held it up. */
  plan: Spot;
  leg: Leg;
  s: number;
  v: number;
  late: boolean;
  /** How far it is behind the plan (m). */
  behind: number;
  /** While it drives around something: how far to the right of its lane, for how many meters, and how many are done. */
  aside: number;
  asideFor: number;
  asideDone: number;
  /** It stands because a player is in its way. */
  forPlayer: boolean;
  /** Seconds since it last moved, while nothing but another car or a player keeps it from going, and who that is. */
  stuck: number;
  blocker: Someone | TrafficCar | null;
  /** Seconds for which it pays no attention to other cars, because they all wait for each other. */
  bold: number;
  /** Seconds it takes to get over being hit. */
  shaken: number;
  /** The corner it has leave to cross, and since when it has been standing at one. */
  leave: Leg | null;
  stoodAt: Leg | null;
  stood: number;
  asked: number;
  allowed: boolean;
  fx: number;
  fz: number;
}

/** Half the length and width of cars, buses and garbage trucks, how far the middle of a big one is behind that of a car, from the middle to an axle, and `radius` for carSize(). */
const CAR = { long: 2.35, wide: 0.95, back: 0, axle: 1.38, radius: 1.7, big: false, truck: false };
const BUS = { long: 6.1, wide: 1.29, back: 3.75, axle: 3.6, radius: 2.5, big: true, truck: false };
const TRUCK = { long: 5, wide: 1.29, back: 2.65, axle: 2.56, radius: 2.3, big: true, truck: true };
/** Out of 100 groups on the bigger streets, how many are a bus, and how many a garbage truck. */
const BUSES = 5;
const TRUCKS = 4;
/** How far above the ground of the height map a street's surface is, with a little room for the tires. */
const ROAD = 0.125;

/** How cars drive when they are on their own: speeding up, braking, and the gap they keep (m, s). */
const GAS = 2.6;
const BRAKE = 3.4;
const GAP = 2.1;
const TIME = 0.85;
/** How much faster than usual one drives to catch up. */
const HURRY = 1.2;
/** Seconds at a stop sign. */
const LOOK = 0.9;
/** Seconds one waits behind somebody who just stands there before driving around, and how fast one does that. */
const PATIENCE = 4;
const CREEP = 5;
/** Meters it takes to move over by one meter. */
const SWERVE = 1.9;

/** Seconds between looking for cars that came near or went away. */
const SCAN = 0.25;
/** Cars fade in over this many meters at the end of the view. */
const FADE = 24;

const STEP = 1.5;
const FAR = 40;
/** Cars this close may be about to come together (m). */
const BESIDE = 24;
/** How many seconds ahead they look for a player who comes up from behind. */
const SOON = 3;

/** Whether the player could see a car at a place right now. */
export type Sees = (x: number, y: number, z: number) => boolean;

/** A car this far behind the plan (m) goes back to it as soon as nobody is looking. */
const HOPELESS = 90;

export class TrafficFlow {
  public readonly cars: TrafficCar[] = [];
  private readonly known = new Map<number, TrafficCar>();
  private readonly spare: TrafficCar[] = [];
  /** How far traffic can be seen, and how far it is shown so that not more than `most` cars are around. */
  private reach = 380;
  private shown = 380;
  private sinceScan = Infinity;
  private clock = NaN;
  private x = NaN;
  private z = NaN;
  /** Part of the traffic that stays at home, at night. */
  private quiet = 0;
  /** Nobody drives here for now, such as at the start of a race. */
  private closed: { x: number; z: number; reach: number } | null = null;

  constructor(
    private readonly plan: TrafficPlan,
    private readonly most: number,
    private readonly sees: Sees = () => true
  ) {}

  /** How far away there are cars right now (m). */
  public get sight(): number {
    return this.shown;
  }

  public setReach(reach: number): void {
    this.reach = reach;
    this.sinceScan = Infinity;
  }

  public setQuiet(quiet: number): void {
    this.quiet = quiet;
  }

  /** Closes a stretch of street, or with null opens it again. Cars fade out on the way in, and later ones just come by again. */
  public close(place: { x: number; z: number; reach: number } | null): void {
    this.closed = place;
  }

  /** `clock` is in seconds, the same for everyone in a room. The player is at x, z, and `others` are to be kept clear of. */
  public update(dt: number, clock: number, x: number, z: number, others: readonly Someone[]): void {
    const arrived = !(Math.abs(clock - this.clock - dt) < 0.6 && Math.hypot(x - this.x, z - this.z) < 60);
    this.clock = clock;
    this.x = x;
    this.z = z;
    this.sinceScan += dt;
    if (arrived) while (this.cars.length > 0) this.drop(this.cars.length - 1);
    if (arrived || this.sinceScan >= SCAN) {
      this.sinceScan = 0;
      this.scan(arrived, others);
    }
    const { cars } = this;
    this.gather(others);
    for (let i = 0; i < cars.length; i++) this.drive(cars[i], dt);
    for (let i = cars.length - 1; i >= 0; i--) {
      const c = cars[i];
      this.place(c, dt);
      const d = Math.hypot(c.x - x, c.z - z);
      const inside = this.closed ? Math.hypot(c.x - this.closed.x, c.z - this.closed.z) - this.closed.reach : FADE;
      c.shown = Math.min(1, Math.max(0, Math.min(this.shown - d, inside) / FADE));
      if (inside < 0 || d > this.shown + 30 || (c.late && c.behind > HOPELESS && !this.sees(c.x, c.y, c.z))) this.drop(i);
    }
  }

  // --- Who is around

  private readonly nearby: { round: Round; group: number; number: number; d: number }[] = [];
  private found = 0;
  private distances = new Float32Array(512);
  private readonly spot = { leg: null as unknown as Leg, s: 0, v: 0 };
  private readonly p = { x: 0, z: 0 };
  private readonly q = { x: 0, z: 0 };

  private readonly onLeg = (leg: Leg): void => this.plan.groupsOn(leg, this.clock, this.onGroup);
  private readonly onGroup = ({ round }: Leg, group: number): void => {
    const { spot, p } = this;
    for (let number = 0, n = this.sizeOf(round, group); number < n; number++) {
      whereIs(round, group, number, this.clock, null, spot);
      pointAt(spot.leg, spot.s, 0, p);
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (d > this.reach) continue;
      const entry = (this.nearby[this.found] ??= { round, group, number, d });
      Object.assign(entry, { round, group, number, d });
      if (this.found < this.distances.length) this.distances[this.found] = d;
      this.found++;
    }
  };

  /** How many cars a group has: often two, sometimes one, and now and then nobody comes. */
  private sizeOf(round: Round, group: number): number {
    if (bigOne(round, group)) return 1;
    const c = chance(round.id, group, 0) - this.quiet * 0.3;
    return c < 0.1 ? 0 : c < 0.38 ? 1 : Math.min(2, round.cars);
  }

  /** Finds the cars that are near by now. After arriving somewhere they are all there at once. */
  private scan(arrived: boolean, others: readonly Someone[]): void {
    this.found = 0;
    this.plan.near(this.x, this.z, this.reach, this.onLeg);
    const n = Math.min(this.found, this.distances.length);
    let shown = this.reach;
    if (n > this.most) {
      const near = this.distances.subarray(0, n).sort();
      shown = near[this.most];
    }
    // The end of the view moves slowly, so that nobody sees it
    this.shown = arrived ? shown : Math.min(this.shown + 8, Math.max(this.shown - 8, shown));
    for (let i = 0; i < this.found; i++) {
      const { round, group, number, d } = this.nearby[i];
      if (d > this.shown + 6) continue;
      const key = (round.id * 4096 + group) * 4 + number;
      if (this.known.has(key)) continue;
      whereIs(round, group, number, this.clock, null, this.spot);
      const { leg, s, v } = this.spot;
      pointAt(leg, s, 0, this.p);
      const { x, z } = this.p;
      if (!arrived && d < this.shown - FADE && this.sees(x, getTerrainHeight(x, z), z)) continue;
      if (this.isTaken(x, z, others)) continue;
      if (this.closed && Math.hypot(x - this.closed.x, z - this.closed.z) < this.closed.reach) continue;
      const c = this.spare.pop() ?? newCar();
      Object.assign(c, bigOne(round, group) ?? CAR, { round, group, number, leg, s, v, late: false, behind: 0, aside: 0, asideFor: 0, asideDone: 0, forPlayer: false, stuck: 0, blocker: null, bold: 0, shaken: 0, leave: null, stoodAt: null, stood: 0, asked: 0, driven: 0, steer: 0, dip: 0, gas: 0, braking: v < 0.5, look: chance(round.id, group * 4 + number, 7) });
      Object.assign(c.plan, this.spot);
      c.dent.fill(0);
      this.place(c, 0);
      if (arrived && (!this.couldStop(c, others) || this.cars.some((o) => isOnto(o, c) || isOnto(c, o)))) {
        this.spare.push(c);
        continue;
      }
      this.known.set(key, c);
      this.cars.push(c);
    }
  }

  /** Whether a car would be able to stop behind somebody who has just turned up in front of it. */
  private couldStop(c: TrafficCar, others: readonly Someone[]): boolean {
    this.gather(others);
    this.lookAhead(c, false);
    return this.room > (c.v * c.v) / (2 * BRAKE) + GAP;
  }

  private isTaken(x: number, z: number, others: readonly Someone[]): boolean {
    for (const o of others) if (Math.hypot(o.x - x, o.z - z) < o.long + CAR.long + 2) return true;
    for (const o of this.cars) if (o.late && Math.hypot(o.x - x, o.z - z) < 6) return true;
    return false;
  }

  private drop(i: number): void {
    const c = this.cars[i];
    this.known.delete((c.round.id * 4096 + c.group) * 4 + c.number);
    this.spare.push(c);
    this.cars[i] = this.cars[this.cars.length - 1];
    this.cars.length--;
  }

  // --- Driving

  /**
   * Everything the plan does not know of, and the cars to look out for: those behind the plan, and those for which it has not left
   * enough room. In a few streets that are buses, and two groups that it sends down a lane at the same time.
   */
  private readonly strangers: Someone[] = [];
  private readonly lateOnes: TrafficCar[] = [];

  private gather(others: readonly Someone[]): void {
    const { strangers, lateOnes, cars } = this;
    strangers.length = lateOnes.length = 0;
    for (let i = 0; i < others.length; i++) strangers.push(others[i]);
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      let counts = c.late || c.big;
      for (let j = 0; j < cars.length && !counts; j++) counts = isOnto(cars[j], c);
      if (counts) lateOnes.push(c);
    }
  }

  private drive(c: TrafficCar, dt: number): void {
    const { plan } = c;
    whereIs(c.round, c.group, c.number, this.clock, plan.leg, plan);
    // The plan knows nothing of players, and at a few corners it has two groups at once. Whoever has to give way waits
    const { gives } = plan.leg;
    if (!c.late && gives > 0 && c.leave !== plan.leg && plan.leg.hop.gate - plan.s < (plan.v * plan.v) / 5 + 1 && (gives === 2 || this.somebodyComes(c))) {
      if (this.isFree(c)) c.leave = plan.leg;
      else c.late = true;
    }
    if (!c.late) {
      const near = this.anyNear(c);
      if (near) this.lookAhead(c, false);
      // Enough room to stop calmly for whatever is there, or to keep behind it
      const { v } = plan;
      const to = this.room - 0.6;
      if (!near || to >= FAR - 1 || (v * v - this.lead * this.lead) / 2 < 2.4 * (to - GAP - this.lead * 0.4)) {
        c.gas = dt > 0 ? (plan.v - c.v) / dt : 0;
        c.leg = plan.leg;
        c.s = plan.s;
        c.v = plan.v;
        return;
      }
      c.late = true;
      c.leave = c.s > c.leg.hop.gate ? c.leg : null;
    }
    this.improvise(c, dt);
  }

  /** Whether a player drives near a corner where this car gives way. */
  private somebodyComes(c: TrafficCar): boolean {
    for (const o of this.strangers) if (o.speed > 2 && isNear(o, c, 30 + o.speed * 3)) return true;
    return false;
  }

  /** Whether anything the plan does not know of is close enough to matter. */
  private anyNear(c: TrafficCar): boolean {
    const { strangers, lateOnes } = this;
    for (let i = 0; i < strangers.length; i++) if (isNear(strangers[i], c, FAR + 8)) return true;
    for (let i = 0; i < lateOnes.length; i++) if (isNear(lateOnes[i], c, FAR + 8)) return true;
    return false;
  }

  /** What lookAhead() found: free road from the bumper on (m), how fast what ends it moves along, and what it is. */
  private room = Infinity;
  private lead = 0;
  private what: Someone | TrafficCar | null = null;
  private readonly px = new Float32Array(Math.ceil(FAR / STEP) + 1);
  private readonly pz = new Float32Array(Math.ceil(FAR / STEP) + 1);
  private points = 0;

  /** Looks along the way a car will take for anything on it: strangers and late cars, or with `all` every car. */
  private lookAhead(c: TrafficCar, all: boolean, reach = Math.min(FAR, 9 + c.v * 1.2 + (c.v * c.v) / 5)): void {
    this.room = Infinity;
    this.lead = 0;
    this.what = null;
    this.points = 0;
    const cars = c.bold > 0 ? NOBODY : all ? this.cars : this.lateOnes;
    for (let i = 0; i < this.strangers.length; i++) this.inTheWay(c, this.strangers[i], this.strangers[i].speed, reach, true);
    for (let i = 0; i < cars.length; i++) if (cars[i] !== c) this.inTheWay(c, cars[i], cars[i].v, reach, false);
    for (let i = 0; i < this.strangers.length; i++) if (this.strangers[i].speed > 1.5 && isNear(this.strangers[i], c, BESIDE + this.strangers[i].speed * SOON)) this.fallIn(c, this.strangers[i], this.strangers[i].speed);
    if (c.late) for (let i = 0; i < cars.length; i++) if (cars[i] !== c && isNear(cars[i], c, BESIDE)) this.fallIn(c, cars[i], cars[i].v);
  }

  /**
   * Somebody who goes the same way, and whose lane comes together or changes places with this one further on:
   * whoever gets there first goes first, and the other falls in behind.
   */
  private fallIn(c: TrafficCar, o: Someone | TrafficCar, speed: number): void {
    const fx = Math.sin(o.heading);
    const fz = -Math.cos(o.heading);
    if (this.what === o || fx * c.fx + fz * c.fz < 0.7 || Math.abs(o.y - c.y) > 3) return;
    const car = 'round' in o ? o : null;
    const { q } = this;
    if (car && car.leg.way === c.leg.way && car.leg.inLane === c.leg.inLane) return;
    if (!car) {
      // Where they are, seen from its lane as that runs beside them, which on a bend is another way than where it is now
      const along = (o.x - c.x) * c.fx + (o.z - c.z) * c.fz;
      const { p } = this;
      pointAt(c.leg, c.s + along - 1, 0, p);
      pointAt(c.leg, c.s + along + 1, 0, q);
      const l = Math.max(0.1, Math.hypot(q.x - p.x, q.z - p.z));
      const [ux, uz] = [(q.x - p.x) / l, (q.z - p.z) / l];
      const side = (o.z - p.z) * ux - (o.x - p.x) * uz;
      const apart = Math.abs(side) - c.wide - o.wide;
      // A player right behind it in its own lane has to brake themselves. If it braked for them they would run into it
      if (apart < 0 && along < 0) return;
      // One who stays in the lane beside it only drives past
      const closing = -Math.sign(side) * (fz * ux - fx * uz) * speed;
      if (apart > 0 && closing * 2 < apart) return;
    }
    const { px, pz } = this;
    const n = Math.min(this.points, Math.floor(BESIDE / STEP));
    let mine = n;
    let theirs = 0;
    for (const far = Math.max(BESIDE, speed * SOON); theirs < far && mine === n; theirs += STEP) {
      if (car) pointAt(car.leg, car.s + theirs, 0, q);
      else {
        q.x = o.x + fx * theirs;
        q.z = o.z + fz * theirs;
      }
      for (let i = 0; i < n; i++) {
        if (Math.abs(px[i] - q.x) + Math.abs(pz[i] - q.z) > 3 || Math.hypot(px[i] - q.x, pz[i] - q.z) > c.wide + o.wide) continue;
        mine = i;
        theirs -= STEP;
        break;
      }
    }
    if (mine === n) return;
    const ahead = NOSE + mine * STEP - theirs;
    if (ahead < 0) {
      // They come from further back. Are they there sooner all the same?
      if (car || theirs / speed > (NOSE + mine * STEP) / Math.max(4, c.v) + 0.7) return;
    } else if (car && ahead < 0.8 && c.round.id < car.round.id) return;
    const room = Math.max(0.05, ahead < 0 ? mine * STEP - 1 : ahead - NOSE - o.long);
    if (room >= this.room) return;
    this.room = room;
    this.lead = ahead < 0 ? 0 : speed;
    this.what = o;
  }

  private inTheWay(c: TrafficCar, o: Someone | TrafficCar, speed: number, reach: number, stranger: boolean): void {
    if (!isNear(o, c, reach + NOSE + o.long + c.back + 2) || Math.abs(o.y - c.y) > 3) return;
    const fx = Math.sin(o.heading);
    const fz = -Math.cos(o.heading);
    const same = fx * c.fx + fz * c.fz;
    // Of two in the same place one goes first
    if (!stranger && isOnto(o as TrafficCar, c)) return;
    const crossing = speed > 1.2 && Math.abs(same) < 0.75;
    const wide = o.wide + c.wide + (stranger && c.asideFor === 0 ? 0.3 : 0.1);
    const n = Math.floor(reach / STEP);
    for (let i = 0; i <= n; i++) {
      if (i >= this.points) {
        pointAt(c.leg, c.s + NOSE + i * STEP, sideOf(c, NOSE + i * STEP), this.p);
        this.px[i] = this.p.x;
        this.pz[i] = this.p.z;
        this.points = i + 1;
      }
      const rx = this.px[i] - o.x;
      const rz = this.pz[i] - o.z;
      const side = -rx * fz + rz * fx;
      if (side > wide || side < -wide) continue;
      let along = rx * fx + rz * fz;
      // Someone who crosses will be somewhere else by the time one gets there
      if (crossing && i * STEP > 3) along -= (speed * i * STEP) / Math.max(4, c.v);
      if (along > o.long + 0.2 || along < -o.long - 0.2) continue;
      const room = i * STEP;
      if (room < this.room) {
        this.room = room;
        this.lead = crossing ? 0 : Math.max(0, speed * same);
        this.what = o;
      }
      return;
    }
  }

  /** Meters from where a car is to where the plan has it. Below zero ahead of the plan. */
  private behind(c: TrafficCar): number {
    const { plan } = c;
    let there = plan.s - c.s;
    let leg = c.leg;
    for (let k = 0; k < 40; k++) {
      if (leg === plan.leg) return there;
      leg.lay();
      there += leg.len;
      leg = leg.next;
    }
    // Further back than it can ever have fallen: it is a little ahead
    there = plan.s - c.s;
    leg = c.leg;
    for (let k = 0; k < 4; k++) {
      if (leg === plan.leg) return there;
      leg = leg.before;
      leg.lay();
      there -= leg.len;
    }
    return 400;
  }

  /** A car that something held up finds its own way back to the plan. */
  private improvise(c: TrafficCar, dt: number): void {
    const { plan } = c;
    c.behind = this.behind(c);
    c.bold = Math.max(0, c.bold - dt);
    c.shaken = Math.max(0, c.shaken - dt);
    let want = c.leg.limit(c.s) * (c.behind > 5 ? HURRY : 1);
    if (c.behind < 12) want = Math.min(want, Math.max(0, plan.v + c.behind * 0.7));
    if (c.asideFor > 0) want = Math.min(want, CREEP);
    if (c.shaken > 0) want = 0;
    this.lookAhead(c, true);
    let room = this.room;
    let lead = this.lead;
    const blocked = room < GAP + 1.5 && lead < 1;
    // A little more room behind a player, to be able to drive around
    if (this.what && !('round' in this.what)) room -= 0.6;
    c.blocker = blocked ? this.what : null;
    c.forPlayer = c.blocker !== null && !('round' in c.blocker);
    let toGate = c.leg.hop.gate - c.s;
    let waits = toGate > -0.5 && c.leave !== c.leg && this.hasToWait(c, c.leg, toGate, dt);
    if (!waits && toGate < 1) {
      // Some corners are so close together that the next one has to be watched already
      const { next } = c.leg;
      next.lay();
      const further = c.leg.len - c.s + next.hop.gate;
      if (further < 12 + c.v && next.way.stop !== 'none' && this.hasToWait(c, next, further, dt)) {
        waits = true;
        toGate = further;
      }
    }
    if (waits) {
      if (toGate + GAP < room) {
        room = Math.max(0.05, toGate + GAP);
        lead = 0;
      }
    }
    let gas = c.v < want ? GAS * (1 - (c.v / Math.max(0.5, want)) ** 4) : -Math.min(4, (c.v - want) * 1.6);
    if (room < Infinity) {
      const wish = GAP + Math.max(0, c.v * TIME + (c.v * (c.v - lead)) / (2 * Math.sqrt(GAS * BRAKE)));
      gas = Math.min(gas, GAS * (1 - (wish / Math.max(0.1, room)) ** 2));
    }
    gas = Math.max(-8, gas);
    const v = Math.max(0, c.v + gas * dt);
    c.gas = dt > 0 ? (v - c.v) / dt : 0;
    const gone = ((c.v + v) / 2) * dt;
    c.s += gone;
    c.v = v;
    if (c.asideFor > 0 && (c.asideDone += gone) >= c.asideFor) c.asideFor = c.asideDone = c.aside = 0;
    while (c.s >= c.leg.len) {
      c.s -= c.leg.len;
      c.leg = c.leg.next;
      c.leg.lay();
    }
    c.stuck = v < 0.3 && blocked && !(waits && toGate < 30) ? c.stuck + dt : 0;
    if (c.stuck > PATIENCE) this.unstick(c);
    if (Math.abs(c.behind) < 0.25 && Math.abs(c.v - plan.v) < 0.7 && c.asideFor === 0 && c.shaken === 0) c.late = false;
  }

  /** Somebody has been standing in the way for a while. */
  private unstick(c: TrafficCar): void {
    const { blocker } = c;
    if (!blocker) return;
    c.stuck -= 0.7; // and look again a little later
    if (!('round' in blocker)) {
      this.goAround(c, blocker);
      return;
    }
    if (c.stuck < 9) return;
    // Do they all wait for each other? Then one of them has to be bold
    let o: Someone | TrafficCar | null = blocker;
    for (let k = 0; k < 40 && o && 'round' in o && o.stuck > PATIENCE - 1; k++) {
      if (o === c) {
        c.bold = 3;
        return;
      }
      o = o.blocker;
    }
  }

  /** Drives around somebody who blocks the lane, if there is room beside them and nobody comes. */
  private goAround(c: TrafficCar, o: Someone): void {
    const { way, lane } = c.leg;
    const { p, q } = this;
    pointAt(c.leg, c.s, 0, p);
    pointAt(c.leg, c.s + 1, 0, q);
    const [ux, uz] = [q.x - p.x, q.z - p.z];
    const [dx, dz] = [o.x - p.x, o.z - p.z];
    const [ahead, right] = [dx * ux + dz * uz, dz * ux - dx * uz];
    const [fx, fz] = [Math.sin(o.heading), -Math.cos(o.heading)];
    const [same, across] = [Math.abs(fx * ux + fz * uz), Math.abs(fz * ux - fx * uz)];
    const half = o.long * across + o.wide * same + c.wide + 0.45;
    const past = ahead + o.long * same + o.wide * across + c.long + c.back;
    const own = way.lanes[c.leg.inLane];
    for (const aside of [right - half, right + half]) {
      // Not over the curb, and to the right only where there is another lane
      if (Math.abs(aside) > 4.6 || own + aside < 0.7 - way.half || own + aside > way.half - 0.7 || (aside > 0 && !way.road.ow && c.leg.inLane === way.lanes.length - 1 && c.s < lane.len)) continue;
      const over = Math.abs(aside) * SWERVE;
      c.aside = aside;
      c.asideDone = 0;
      c.asideFor = Math.max(over, past) + over;
      if (this.nobodyComes(c)) {
        c.stuck = 0;
        return;
      }
      c.aside = c.asideFor = 0;
    }
  }

  /** Whether the way around is free, and stays free for as long as it takes. */
  private nobodyComes(c: TrafficCar): boolean {
    this.lookAhead(c, true, Math.min(FAR, c.asideFor));
    if (this.room < c.asideFor - 1) return false;
    const { cars, strangers, p, q, spot } = this;
    for (let t = 0.4, s = 0; s < c.asideFor + 2 && t < 12; t += 0.4) {
      s = Math.min(CREEP * t, 0.5 * GAS * t * t);
      pointAt(c.leg, c.s + s, sideOf(c, s), p);
      for (let i = 0; i < cars.length + strangers.length; i++) {
        const o = i < cars.length ? cars[i] : strangers[i - cars.length];
        if (o === c || Math.abs(o.x - c.x) + Math.abs(o.z - c.z) > 150 || Math.abs(o.y - c.y) > 3) continue;
        if (!('round' in o)) {
          if (Math.abs(o.speed) < 1) continue;
          q.x = o.x + Math.sin(o.heading) * o.speed * t;
          q.z = o.z - Math.cos(o.heading) * o.speed * t;
        } else if (o.late) {
          if (o.v < 1) continue;
          pointAt(o.leg, o.s + o.v * t, 0, q);
        } else {
          whereIs(o.round, o.group, o.number, this.clock + t, o.plan.leg, spot);
          pointAt(spot.leg, spot.s, 0, q);
        }
        const dx = q.x - p.x;
        const dz = q.z - p.z;
        if (Math.abs(dx * c.fx + dz * c.fz) < 6 && Math.abs(dz * c.fx - dx * c.fz) < 2.2) return false;
      }
    }
    return true;
  }

  /** A player ran into this car. It stops for a moment. */
  public hit(c: TrafficCar): void {
    if (c.shaken === 0) c.v *= 0.3;
    c.late = true;
    c.shaken = 1.2;
  }

  /** Whether a late car has to stop at the end of a street, `toGate` meters ahead. */
  private hasToWait(c: TrafficCar, leg: Leg, toGate: number, dt: number): boolean {
    const { stop } = leg.way;
    // Too close to stop for something that changed just now
    const stops = (c.v * c.v) / (2 * 4.5) < toGate + 0.6;
    if (stop === 'light0' || stop === 'light1') {
      const t = sinceGreen(this.clock, stop === 'light1' ? 1 : 0);
      if (t > LIGHTS.green + LIGHTS.yellow - 0.4 || (t > LIGHTS.green && stops)) return stops || toGate > 1;
    } else if (stop === 'sign') {
      if (toGate < 1.6 && c.v < 0.4) {
        c.stood = c.stoodAt === leg ? c.stood + dt : 0;
        c.stoodAt = leg;
      }
      if (c.stoodAt !== leg || c.stood < LOOK) return true;
    } else if (!leg.hop.corner) return false;
    if (leg !== c.leg) return false; // who comes there is for later
    if (toGate > 14 && toGate > (c.v * c.v) / 5 + 3) return false; // not there yet
    c.asked -= dt;
    if (c.asked <= 0) {
      c.asked = 0.3;
      c.allowed = this.isFree(c);
      if (c.allowed && toGate < 1.5) c.leave = leg;
    }
    return !c.allowed;
  }

  /** Whether a late car can cross the corner ahead without getting in anybody's way, or stopping on it. */
  private isFree(c: TrafficCar): boolean {
    const { leg } = c;
    const { cars, p, q, spot } = this;
    const end = leg.len + CAR.long + c.back * 2 + 1;
    // Somebody standing where one would have to stop
    for (const o of cars) {
      if (o === c || o.v > 1.5 || Math.abs(o.y - c.y) > 3) continue;
      for (let s = leg.lane.len; s < leg.len + 6; s += 2) {
        pointAt(leg, s, 0, p);
        if (Math.hypot(p.x - o.x, p.z - o.z) < 2.6 && s > c.s + NOSE) return false;
      }
    }
    // Where everyone will be over the next seconds, if one sets off now
    for (let t = 0.3, s = c.s, v = c.v; t < 7 && s < end; t += 0.3) {
      v = Math.min(leg.limit(Math.min(s, leg.len)), v + GAS * 0.3);
      s += v * 0.3;
      if (s < leg.hop.gate) continue;
      pointAt(leg, s, 0, p);
      for (const o of cars) {
        if (o === c || Math.abs(o.x - c.x) + Math.abs(o.z - c.z) > 110 || Math.abs(o.y - c.y) > 3) continue;
        if (o.late) {
          // Whoever already has leave to go counts as going
          const goes = o.leave === o.leg && o.s < o.leg.len ? Math.max(o.v, 4) : o.v;
          if (goes < 1.5) continue;
          pointAt(o.leg, o.s + goes * t, 0, q);
        } else {
          whereIs(o.round, o.group, o.number, this.clock + t, o.plan.leg, spot);
          pointAt(spot.leg, spot.s, 0, q);
        }
        if (Math.hypot(p.x - q.x, p.z - q.z) < 3.7) return false;
        if (!o.big) continue;
        // The back of a bus or a truck
        if (o.late) pointAt(o.leg, o.s + Math.max(o.v, 4) * t - o.back * 2, 0, q);
        else pointAt(spot.leg, spot.s - o.back * 2, 0, q);
        if (Math.hypot(p.x - q.x, p.z - q.z) < 3.9) return false;
      }
      for (const o of this.strangers) {
        if (o.speed < 1.5 || t > 4 || Math.abs(o.y - c.y) > 3) continue;
        // A fast one covers a lot of street between two looks, and is not to be made to brake hard
        const [fx, fz] = [Math.sin(o.heading), -Math.cos(o.heading)];
        const [dx, dz] = [p.x - o.x - fx * o.speed * t, p.z - o.z - fz * o.speed * t];
        const [ahead, beside] = [dx * fx + dz * fz, Math.abs(dz * fx - dx * fz)];
        if (Math.hypot(dx, dz) < 4.6 || (beside < 4.2 && ahead > -4.6 - o.speed * 0.4 && ahead < 4.6 + o.speed * 0.5)) return false;
      }
    }
    return true;
  }

  // --- On the street

  /** Puts a car on the street: both axles on its line, and the wheels on the ground. */
  private place(c: TrafficCar, dt: number): void {
    const { p, q } = this;
    const { axle } = c;
    pointAt(c.leg, c.s - c.back - axle, sideOf(c, -c.back - axle), p);
    pointAt(c.leg, c.s - c.back + axle, sideOf(c, -c.back + axle), q);
    const l = Math.max(0.1, Math.hypot(q.x - p.x, q.z - p.z));
    c.fx = (q.x - p.x) / l;
    c.fz = (q.z - p.z) / l;
    c.x = (p.x + q.x) / 2;
    c.z = (p.z + q.z) / 2;
    const heading = Math.atan2(c.fx, -c.fz);
    const swing = Math.atan2(Math.sin(heading - c.heading), Math.cos(heading - c.heading));
    // The front wheels point along the circle it is on
    if (dt > 0 && c.v > 0.3) c.steer += (Math.max(-0.6, Math.min(0.6, (swing / (c.v * dt)) * axle * 2)) - c.steer) * Math.min(1, dt * 8);
    c.heading = heading;
    c.driven += c.v * dt;
    c.dip += (Math.max(-0.014, Math.min(0.022, c.gas * -0.0055)) - c.dip) * Math.min(1, dt * 5);
    c.currentSpeed = c.v;
    const track = c.s < c.leg.lane.len ? c.leg.lane : c.leg.corner;
    const rear = heightAt(p.x, p.z, track);
    const front = heightAt(q.x, q.z, track);
    const right = heightAt(c.x - c.fz * 0.8, c.z + c.fx * 0.8, track);
    const left = heightAt(c.x + c.fz * 0.8, c.z - c.fx * 0.8, track);
    c.y = (rear + front) / 2 + ROAD;
    c.pitch = Math.atan2(front - rear, axle * 2);
    c.roll = Math.atan2(right - left, 1.6);
    c.braking = c.v < 0.4 || c.gas < -0.9 || (c.braking && c.gas < 0.1);
    c.blinker = this.signals(c);
    c.hazards = c.leg.pickups !== null && c.leg.pickups.some((p) => p.s - c.s < 14 && p.s - c.s > -1);
  }

  /** Which way a car is about to turn, or to move over. */
  private signals(c: TrafficCar): number {
    if (c.asideFor > 0) return c.asideDone < c.asideFor / 2 ? Math.sign(c.aside) : -Math.sign(c.aside);
    const { cos, sin } = c.leg.bearing;
    return cos < 0.75 && c.leg.lane.len - c.s < 38 ? Math.sign(sin) : 0;
  }
}

const NOBODY: TrafficCar[] = [];

const isNear = (a: { x: number; z: number }, b: { x: number; z: number }, reach: number): boolean => (a.x - b.x) * (a.x - b.x) + (a.z - b.z) * (a.z - b.z) < reach * reach;

/** Whether a car drives into the back of one from another group, or in the same place: then the one of the first round goes ahead. */
function isOnto(c: TrafficCar, o: TrafficCar): boolean {
  if (c.round === o.round) return false;
  const [dx, dz] = [o.x - c.x, o.z - c.z];
  if (Math.abs(dx) + Math.abs(dz) > 20 || c.fx * o.fx + c.fz * o.fz < 0.7 || Math.abs(o.y - c.y) > 3) return false;
  // From the front of one to the front of the other, as a bus is longer
  const ahead = dx * c.fx + dz * c.fz + o.long - c.long;
  if (ahead < -0.3 || ahead > o.long * 2 + 1 || Math.abs(dz * c.fx - dx * c.fz) > c.wide + o.wide) return false;
  return ahead > 0.3 || o.round.id < c.round.id;
}

/** What a group is if it is not cars: a bus, or a garbage truck on its round. The same for everybody. */
export function bigOne(round: Round, group: number): typeof BUS | null {
  if (round.pickup) return TRUCK;
  if (round.cars < 2) return null;
  const c = chance(round.id, group, 3) * 100;
  return c < BUSES ? BUS : c < BUSES + TRUCKS ? TRUCK : null;
}

/** How far a car that drives around something is to the right of its lane, `ahead` meters further on. */
function sideOf(c: TrafficCar, ahead: number): number {
  if (c.asideFor === 0) return 0;
  const over = Math.abs(c.aside) * SWERVE;
  const at = c.asideDone + ahead;
  const f = Math.max(0, Math.min(1, at / over, (c.asideFor - at) / over));
  return c.aside * f * f * (3 - 2 * f);
}

function heightAt(x: number, z: number, track: Track): number {
  return (isUpper(track, x, z) ? getDeckHeight(x, z) : null) ?? getTerrainHeight(x, z);
}

function newCar(): TrafficCar {
  return {
    ...CAR, x: 0, y: 0, z: 0, heading: 0, currentSpeed: 0, pitch: 0, roll: 0, look: 0, gas: 0, driven: 0, steer: 0, dip: 0, braking: false, blinker: 0, hazards: false, shown: 0, dent: [0, 0, 0, 0],
    round: null as unknown as Round, group: 0, number: 0, plan: { leg: null as unknown as Leg, s: 0, v: 0 }, leg: null as unknown as Leg, s: 0, v: 0,
    late: false, behind: 0, aside: 0, asideFor: 0, asideDone: 0, forPlayer: false, stuck: 0, blocker: null, bold: 0, shaken: 0, leave: null, stoodAt: null, stood: 0, asked: 0, allowed: false, fx: 0, fz: 0,
  };
}
