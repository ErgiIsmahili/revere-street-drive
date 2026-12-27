import { RoadData, besideLanes, getRoadLaneSpec } from '../data/revereCity';
import type { EasyState } from './easyDriving';
import type { GpsGuide } from './gpsGuide';
import { Passing, Seen, Street } from './passing';
import { LOT, headingOf, wrapAngle } from './streetNetwork';
import { carSize, guideLane, trafficLane, wayAlong } from './trafficStreets';

/**
 * Autopilot: drives the car along the GPS line to the place. It keeps to its lane, slows for bends, waits at red
 * lights, stops at stop signs, keeps its distance from the car in front, and parks when it is there. While the player
 * holds the gas it is in a hurry: faster everywhere, and past the slower cars (passing.ts).
 *
 * Plain math (no three.js), so whole trips can be driven outside the browser:
 *   npm run verify:autopilot
 */

/** How it drives. Speeds are m/s, accelerations m/s². */
export interface DrivingStyle {
  /** How fast it goes: divided highway, big two-way road, through street, side street, ramp, rotary. */
  highway: number;
  main: number;
  through: number;
  side: number;
  ramp: number;
  circle: number;
  /** In a parking lot, where people walk between the cars. */
  lot: number;
  accel: number;
  /** Braking it plans with. */
  brake: number;
  /** Sideways pull in bends (9.81 = 1 g), and how slow it gets for the tightest. */
  cornering: number;
  slowest: number;
}

export const CALM: DrivingStyle = {
  highway: 27,
  main: 18,
  through: 17,
  side: 13.5,
  ramp: 15,
  circle: 10,
  lot: 5.6,
  accel: 4.6,
  brake: 4.6,
  cornering: 5.4,
  slowest: 4.2,
};

/** While the player holds the gas. */
export const HURRY: DrivingStyle = {
  highway: 44,
  main: 29,
  through: 28,
  side: 19,
  ramp: 20,
  circle: 12.5,
  lot: 7.4,
  accel: 9,
  brake: 6.2,
  cornering: 7.2,
  slowest: 4.8,
};

export const AUTOPILOT = {
  /** The hardest it will brake when something turns up. */
  hardBrake: 9.5,
  /** Tightest turn, for turning around in the street (m). */
  turnRadius: 4.1,
};

/** Half the car's length (m), so that it is the bumper that stops at the line. */
const NOSE = 2.4;
/** And half its width, with a hand to spare. */
const HALF_WIDTH = 1.1;
const SPACING = 3;
/** The most it goes faster than a car it drives past, when in a hurry, and where lanes come together (m/s). */
const SHOOT_PAST = 14;
const SQUEEZE_PAST = 4;
/** How fast it goes over the line at a stop sign when in a hurry. */
const ROLL = 4.6;
/** How far it looks for others when in a hurry (m). */
const SIGHT = 265;
/** How far ahead it works out where the others will be (s). */
const SOON = [0.6, 1.2, 1.9];
const SOON_FAST = [0.6, 1.2, 1.9, 2.6];
const STYLES = Object.keys(CALM) as (keyof DrivingStyle)[];
const BEHIND = 15;
/** Seconds until it goes round a car that stands in front: one that waits for us, and one that has its own reasons. */
const FACE_OFF = 2.2;
const PATIENCE = 14;
/** How far it goes to the left or right for that, and for how long it stays there (m). */
const LEFT = -3.2;
const RIGHT = 3;
const ROUND = 19;
const MAX_POINTS = 98;
/** Seconds until it is in a full hurry, and until it has calmed down again after the gas is let go. */
const STIR = 0.4;
const SETTLE = 4.5;

export interface PilotCar {
  x: number;
  z: number;
  heading: number;
  speed: number;
}

/** Another car on the road, as traffic.ts keeps it. */
export interface OtherCar {
  x: number;
  z: number;
  heading: number;
  currentSpeed: number;
  radius: number;
  /** It stands because a player is in its way. */
  forPlayer?: boolean;
}

export interface PilotWorld {
  readonly cars: ArrayLike<OtherCar>;
  /** How far away there are cars at all (m). Further on there may be one that is not there yet. */
  readonly sight?: number;
  /** People on foot, where npcs.ts draws them. */
  people: ArrayLike<{ renderX: number; renderZ: number }>;
  /**
   * Meters to the closest red light and stop sign lines ahead of a spot, looking one way, and to that of a light of
   * any color. Infinity = none near.
   */
  stopLines(x: number, z: number, ux: number, uz: number): { red: number; sign: number; light?: number };
}

export interface PilotPlan {
  /** How fast to turn (rad/s) and drive (m/s, negative = backward). */
  yaw: number;
  speed: number;
  brake: number;
  /** The quickest it may speed up (m/s²). */
  accel: number;
}

export class Autopilot {
  public readonly plan: PilotPlan = { yaw: 0, speed: 0, brake: CALM.brake, accel: CALM.accel };
  /** What it is doing, for the banner. */
  public doing: 'driving' | 'passing' | 'red light' | 'stop sign' | 'traffic' | 'arriving' = 'driving';
  /** From 0 to 1: how much of a hurry it is in. */
  public haste = 0;
  /** At the place, and standing still. */
  public parked = false;
  /** Wedged in, and backing up did not help: the caller should put the car back on its lane. */
  public hopeless = false;
  /** Someone is standing in the way. */
  public wantsHorn = false;

  private readonly line = { x: new Float32Array(MAX_POINTS), z: new Float32Array(MAX_POINTS), s: new Float32Array(MAX_POINTS) };
  private driven = 0;
  private aboutSide = 0;
  private signsFrom = 0; // ignore stop signs until this far
  private signWait = 0;
  private redFor = 0; // how long it has stood at a red light
  private redsFrom = 0; // ignore red lights until this far
  private stuckFor = 0;
  private backing = 0;
  private tries = 0;
  /** The least that was left to go on this route, and how long it has been driving without getting closer (s). */
  private closest = Infinity;
  private lostFor = 0;
  private version = -1;
  private triedAt = 0;
  private blockedFor = 0;
  /** How long it has been face to face with somebody without getting anywhere, and how long it lets them go first (s). */
  private jammedFor = 0;
  private jammedAt = 0;
  private giveWay = 0;
  /** Stopping for a red light. */
  private holding = false;
  /** Going round something: how far right of the lane, and until how far. */
  private aside = 0;
  private asideUntil = 0;
  private sinceHorn = 9;
  private readonly style: DrivingStyle = { ...CALM };
  private readonly passing = new Passing();
  private readonly seen: Seen[] = [];
  private readonly street: Street = { lanes: [0], runway: 0, sight: 0, oncoming: 0, mostLeft: 0 };

  constructor(
    private readonly guide: GpsGuide,
    private readonly roads: RoadData[],
    /** How it drives while the player holds the gas. */
    private readonly hurried: DrivingStyle = HURRY
  ) {}

  private pace(road: number): number {
    const { style } = this;
    if (road === LOT) return style.lot;
    const r = this.roads[road];
    if (!r) return style.side;
    if (r.ow && /\bCircle$/.test(r.n)) return style.circle;
    if (!r.n) return style.ramp;
    if (r.t === 0) return r.ow ? style.highway : style.main;
    return r.t === 1 ? style.through : style.side;
  }

  private halfStreet(road: number): number {
    return this.roads[road] ? getRoadLaneSpec(this.roads[road]).effW / 2 : 4;
  }

  /** Call every frame, after the guide knows where the car is. Fills `plan`. */
  public drive(dt: number, car: PilotCar, world: PilotWorld, hurry: boolean): void {
    const { guide, line, plan, style, passing } = this;
    const { cars } = world;
    const A = AUTOPILOT;
    // Halfway past somebody is no place to calm down
    const keen = hurry || (passing.over && this.haste > 0.6);
    this.haste = Math.max(0, Math.min(1, this.haste + (keen ? dt / STIR : -dt / SETTLE)));
    for (const k of STYLES) style[k] = CALM[k] + (this.hurried[k] - CALM[k]) * this.haste;
    const v = Math.max(0, car.speed);
    this.driven += v * dt;
    this.sinceHorn += dt;
    this.wantsHorn = false;
    this.hopeless = false;
    plan.brake = style.brake;
    plan.accel = style.accel;

    const look = Math.max(48, Math.min(170, (v * v) / (2 * style.brake) + 34), hurry || passing.over ? SIGHT : 0);
    const n = guide.lineAhead(line, SPACING, BEHIND, look);
    if (n < 3) {
      plan.yaw = 0;
      plan.speed = 0;
      this.parked = v < 0.5;
      return;
    }
    const { x, z, s } = line;

    // Where on the line is the car, and how far to the side of it?
    let at = 0;
    let part = 0;
    let least = Infinity;
    let mine = 0; // how far right of the line the car is
    for (let i = 0; i < n - 1 && s[i] < guide.along + 14; i++) {
      const ex = x[i + 1] - x[i];
      const ez = z[i + 1] - z[i];
      const l2 = Math.max(1e-6, ex * ex + ez * ez);
      const t = Math.max(0, Math.min(1, ((car.x - x[i]) * ex + (car.z - z[i]) * ez) / l2));
      const d = Math.hypot(car.x - x[i] - ex * t, car.z - z[i] - ez * t);
      if (d < least) {
        [least, at, part] = [d, i, t];
        mine = ((car.x - x[i]) * -ez + (car.z - z[i]) * ex) / Math.sqrt(l2);
      }
    }
    const here = s[at] + SPACING * part;
    if (this.aside !== 0 && this.driven > this.asideUntil) this.aside = 0;

    // --- Everyone else, seen from the line, and whether to get past them
    const crowd = this.lookAround(cars, car, here, at, n, this.haste > 0 ? SIGHT + 10 : 90);
    if (this.aside !== 0 || this.aboutSide !== 0 || guide.version !== this.version) passing.reset();
    else if (this.haste > 0 || passing.shift !== 0 || passing.target !== 0) {
      this.lookDownTheStreet(car, world, here, at, n);
      passing.update(dt, v, this.pace(guide.roadAt(here)), style.accel, this.seen, crowd, this.street, hurry);
    }
    /** How far right of the line it will be in a while. */
    const sideIn = (seconds: number) => (this.aside !== 0 ? this.aside : passing.shiftIn(seconds));
    const side = this.aside !== 0 ? this.aside : passing.shift;
    least = Math.max(0, least > Math.abs(mine) + 0.5 ? least : Math.abs(mine - side));

    // --- Steering: aim for a point on the line ahead, nearer when slow
    const inLot = guide.roadAt(here) === LOT;
    const reach = inLot ? 3.4 : Math.max(5, Math.min(24 + 10 * this.haste, v < 13 ? v * (0.62 - 0.12 * this.haste) + 1.5 : v * 0.62 + 1.5));
    const aimAt = at + part + reach / SPACING;
    const k = Math.min(n - 2, Math.floor(aimAt));
    const f = aimAt - k; // past the end of the line it simply runs on
    const ax = x[k + 1] - x[k];
    const az = z[k + 1] - z[k];
    const al = Math.max(1e-6, Math.hypot(ax, az));
    const tx = x[k] + ax * f - (az / al) * side - car.x;
    const tz = z[k] + az * f + (ax / al) * side - car.z;
    const error = wrapAngle(headingOf(tx, tz) - car.heading);
    let limit = Math.min(this.pace(guide.roadAt(here)), passing.noFaster);
    this.doing = Math.abs(passing.target) > 0.5 || Math.abs(passing.shift) > 0.8 ? 'passing' : 'driving';
    if (Math.abs(error) > (this.aboutSide ? 0.7 : 1.3)) {
      // Facing the wrong way: turn around, to the left if in doubt, as that is where the rest of the street is
      if (!this.aboutSide) {
        this.aboutSide = Math.abs(error) > 2.4 ? -1 : Math.sign(error);
        // In a parking lot: to the side with more room
        const room = (side: number) => guide.roomAt(car.x + Math.cos(car.heading) * side * 5.5, car.z + Math.sin(car.heading) * side * 5.5);
        if (inLot && room(-this.aboutSide) > room(this.aboutSide) + 0.8) this.aboutSide = -this.aboutSide;
      }
      plan.yaw = (this.aboutSide * Math.max(1.2, v)) / A.turnRadius;
      limit = Math.min(limit, style.slowest);
    } else {
      this.aboutSide = 0;
      const most = Math.max(1, v) / A.turnRadius;
      plan.yaw = Math.max(-most, Math.min(most, (2 * Math.max(1, v) * Math.sin(error)) / Math.max(4, Math.hypot(tx, tz))));
    }
    if (least > 2.5) limit = Math.min(limit, 9);

    /** The fastest it may go now to be down to `speed` in `d` meters. */
    const within = (speed: number, d: number) => Math.sqrt(speed * speed + 2 * style.brake * Math.max(0, d));

    // --- Bends, and slower streets coming up
    for (let i = Math.max(1, at); i < n - 1; i++) {
      const d = s[i] - here;
      const bend = Math.abs(wrapAngle(headingOf(x[i + 1] - x[i], z[i + 1] - z[i]) - headingOf(x[i] - x[i - 1], z[i] - z[i - 1]))) / SPACING;
      // Around street corners there is no time to win, only somebody to hit
      const { cornering, slowest } = bend > 0.06 ? CALM : style;
      if (bend > 0.004) limit = Math.min(limit, within(Math.max(slowest, Math.sqrt(cornering / bend)), d - 3 - v * 0.3 * this.haste));
      if (i % 5 === 0) limit = Math.min(limit, within(this.pace(guide.roadAt(s[i])), d));
    }

    // --- Red lights and stop signs
    let redNear = false;
    let holding = false;
    if (this.signWait > 0) {
      this.signWait -= dt;
      if (this.signWait <= 0) this.signsFrom = this.driven + 16;
      else {
        limit = 0;
        this.doing = 'stop sign';
      }
    }
    /** Comes to a stop `d` meters on, waits a moment and goes. */
    const stopAt = (d: number) => {
      if (this.signWait > 0 || d <= -1.5 || this.driven + d <= this.signsFrom) return;
      if (this.haste > 0.6 && !this.someoneCrosses(cars, here + d + NOSE + 8, at, n)) {
        // In a hurry it slows down for a look, and rolls on
        limit = Math.min(limit, within(ROLL, d - v * 0.15));
        return;
      }
      if (d < 1.6 && v < 1.1) this.signWait = 0.7;
      const most = Math.max(d > 0.8 ? 0.9 : 0, within(0, d - v * 0.22));
      if (most < limit) {
        limit = most;
        this.doing = 'stop sign';
      }
    };
    // Leaving a parking lot: stop before the street
    if (guide.outOfLot >= 0) {
      const edge = guide.outOfLot - this.halfStreet(guide.roadAt(guide.outOfLot + 1));
      if (edge - here < 60) stopAt(edge - here - NOSE - 0.5);
    }
    // Where two lights that take turns stand at one line, one of them is always red. After two rounds of that, go
    this.redFor = v < 0.3 ? this.redFor : 0;
    let atLight = false;
    for (let i = at; i < n - 1; i += 3) {
      const l = Math.max(1e-6, Math.hypot(x[i + 1] - x[i], z[i + 1] - z[i]));
      const lines = world.stopLines(x[i], z[i], (x[i + 1] - x[i]) / l, (z[i + 1] - z[i]) / l);
      const { sign } = lines;
      const past = s[i] - here;
      const red = this.driven + past < this.redsFrom ? Infinity : lines.red;
      if (red < Infinity) {
        const d = past + red - NOSE - 0.8;
        atLight = atLight || d < 8;
        // Too close to stop calmly for a light that has just changed: carry on through. Once stopping, stop.
        const need = (v * v) / (2 * Math.max(0.3, d));
        if (this.holding || need < 6 + 2 * this.haste || d > v * 1.6) {
          if (d < 45) plan.brake = Math.max(plan.brake, Math.min(A.hardBrake, need * 1.15));
          redNear = redNear || d < 60;
          if (d < 70) holding = true;
          const most = within(0, d - v * 0.22);
          if (most < limit) {
            limit = most;
            this.doing = 'red light';
          }
        }
      }
      if (sign < Infinity) stopAt(past + sign - NOSE - 0.6);
      if (red < Infinity) break;
    }
    this.holding = holding;
    if (atLight) this.redFor += dt;
    if (this.redFor > 40) [this.redFor, this.redsFrom] = [0, this.driven + 26];

    // Pulling out from the curb: let those who come from behind pass first
    if (least > 1.6 && v < 4 && !inLot && side === 0 && this.someoneBehind(cars, car, headingOf(x[at + 1] - x[at], z[at + 1] - z[at]), x[at], z[at])) {
      limit = 0;
      this.doing = 'traffic';
    }

    // --- The car in front, and anyone in the way
    let blocked: OtherCar | null = null;
    const far = Math.max(90, Math.min(200, (v * v) / (2 * style.brake) + 30));
    for (let j = 0; j < cars.length; j++) {
      const o = cars[j];
      if (Math.abs(o.x - car.x) > far || Math.abs(o.z - car.z) > far) continue;
      const { long, wide } = carSize(o.radius);
      // Right in front of the bumper, wherever the line goes
      const near = this.inFront(o, long, wide, car);
      if (near < (v * v) / (2 * A.hardBrake) + 1.2) {
        limit = Math.min(limit, Math.sqrt(2 * A.hardBrake * Math.max(0, near - 0.8)));
        plan.brake = A.hardBrake;
        this.doing = 'traffic';
        if (o.currentSpeed < 0.5) blocked = o;
        continue;
      }
      const spot = this.onLine(o.x, o.z, at, n);
      if (spot) {
        // A car standing across the lane takes up more of it than one going the same way
        const across = Math.abs(Math.sin(o.heading - spot.heading));
        const inline = Math.abs(Math.cos(o.heading - spot.heading));
        const gap = spot.s - here - NOSE - (inline * long + across * wide);
        const lead = Math.max(0, o.currentSpeed * Math.cos(o.heading - spot.heading));
        // Will it still be in the way by the time we get there?
        const until = Math.max(0, gap) / Math.max(1, v - lead);
        const then = sideIn(until);
        // In a hurry, look out for cars that move over into our lane, and do not shoot past the others
        const theirs = spot.side + (this.haste > 0 && Math.cos(o.heading - spot.heading) > 0.8 ? o.currentSpeed * Math.sin(o.heading - spot.heading) * Math.min(1.2, until) : 0);
        if (this.haste > 0 && lead > 0 && gap > -2 && gap < 60 && Math.abs(spot.side - side) < 5) limit = Math.min(limit, within(lead + (this.street.runway < 60 ? SQUEEZE_PAST : SHOOT_PAST), gap));
        const half = across * long + inline * wide + (this.haste > 0 && side !== 0 ? 1.4 : 1.55);
        if (Math.abs(spot.side - then) < half || Math.abs(theirs - then) < half || (gap < 1 && gap > -1.5 && Math.abs(spot.side - side) < half)) {
          if (gap < (this.haste > 0 ? -2.6 : -NOSE - long)) continue; // beside or behind
          // Cars here can stop on a dime, so leave room for that, and drop back when too close
          // and for somebody who turns across the lane to finish the turn
          const room = gap - 2.6 + this.haste * (across > 0.35 ? -2.4 : 0.6);
          const most = room > 0 ? Math.sqrt(lead * lead * (0.3 + 0.25 * this.haste) + 2 * style.brake * room) : lead * Math.max(0, 1 + room / 3);
          if (most < limit) {
            limit = most;
            this.doing = 'traffic';
            if (gap < 9 || v - lead > 6) plan.brake = A.hardBrake;
          }
          if (gap < 7 && o.currentSpeed < 0.5) blocked = o;
          continue;
        }
      }
      if (this.haste > 0 && spot) {
        const most = this.whoComesOver(o, spot, long, wide, here, side, v, style.brake);
        if (most < limit) {
          limit = most;
          this.doing = 'traffic';
          plan.brake = A.hardBrake;
        }
      }
      // Not in the way now, but about to be: a car crossing or merging
      if (o.currentSpeed < 2) continue;
      // In a hurry, those who keep to their own side of the street do not count
      if (this.haste > 0 && spot && Math.cos(o.heading - spot.heading) < -0.95 && Math.abs(spot.side - side) > wide + 1.6) continue;
      const [ox, oz] = [Math.sin(o.heading) * o.currentSpeed, -Math.cos(o.heading) * o.currentSpeed];
      for (const soon of v > 15 && this.haste > 0 ? SOON_FAST : SOON) {
        const then = this.onLine(o.x + ox * soon, o.z + oz * soon, at, n);
        if (!then || Math.abs(then.side - sideIn(soon)) > wide + 1.4) continue;
        const front = then.s - here - v * soon; // how far ahead of us it will be
        // Just past it is not enough at speed: it may be quicker than it looks, and we slower
        if (front < -2 - 4 * this.haste || front > 10 + v * 0.4) continue;
        const along = Math.max(0, o.currentSpeed * Math.cos(o.heading - then.heading));
        // Joining our street: fall in behind it. Crossing it: stop short.
        const most =
          along > 3
            ? Math.max(1.5, along - Math.max(0, 9 - front) * 0.55)
            : Math.sqrt(2 * style.brake * Math.max(0, then.s - here - NOSE - long - 1));
        if (most < limit) {
          limit = most;
          this.doing = 'traffic';
          if (soon < 1) plan.brake = A.hardBrake;
        }
        break;
      }
    }
    const near = Math.max(30, (v * v) / (2 * style.brake) + v * 0.4 + 8);
    for (let j = 0; j < world.people.length; j++) {
      const p = world.people[j];
      if (Math.abs(p.renderX - car.x) > near || Math.abs(p.renderZ - car.z) > near) continue;
      const spot = this.onLine(p.renderX, p.renderZ, at, n);
      if (!spot || Math.abs(spot.side - side) > 1.5) continue;
      const gap = spot.s - here - NOSE;
      if (gap < 0 || gap > near) continue;
      limit = Math.min(limit, within(1.6, gap - 3));
      if (gap < 11 && this.sinceHorn > 4) {
        this.wantsHorn = true;
        this.sinceHorn = 0;
      }
    }
    // Traffic stops for the player, so two cars can end up waiting for each other: go round it
    this.blockedFor = blocked && v < 0.6 && !redNear ? this.blockedFor + dt : Math.max(0, this.blockedFor - dt * 2);
    if (this.driven > this.jammedAt + 7) this.jammedFor = 0;
    if (blocked && v < 0.6 && !redNear) {
      if (this.jammedFor === 0) this.jammedAt = this.driven;
      this.jammedFor += dt;
    }
    if (this.giveWay > 0 && this.backing <= 0) {
      this.giveWay -= dt;
      limit = 0;
      this.doing = 'traffic';
    }
    if (blocked && this.blockedFor > (blocked.forPlayer ? FACE_OFF : PATIENCE)) {
      this.blockedFor -= 0.8; // and look again a little later
      const side = [LEFT, RIGHT].find((s) => s !== this.aside && this.isClear(cars, car, s, here, at, n));
      if (side !== undefined) {
        this.blockedFor = 0;
        this.aside = side;
        this.asideUntil = this.driven + ROUND;
        // Too close to swing out: back up a little first
        if (this.roomBehind(cars, car) > 5) this.backing = 1.5;
      } else if (this.jammedFor > PATIENCE / 3) {
        // No way round: back off as far as there is room, and let them go first
        const room = this.roomBehind(cars, car) - 0.8;
        if (room > 1) {
          this.blockedFor = 0;
          this.backing = Math.min(2.4, room / 3.2 + 0.2);
          this.giveWay = 2.5;
        }
      }
    }
    if (this.aside !== 0) limit = Math.min(limit, 5.5);

    // --- Parking at the end
    const left = guide.left - 2;
    const roll = within(0, left - 1);
    if (roll < limit) {
      limit = roll;
      this.doing = 'arriving';
    }
    this.parked = left < 5 && v < 0.6;
    if (this.parked) limit = 0;

    // --- Going round and round
    if (guide.version !== this.version || guide.left < this.closest - 4) {
      this.version = guide.version;
      this.closest = guide.left;
      this.lostFor = 0;
    } else if (v > 1.5) this.lostFor += dt;
    if (this.lostFor > 14) {
      this.lostFor = 0;
      this.hopeless = true;
    }

    // --- Wedged against something: back up a little and try again
    if (this.tries > 0 && this.driven - this.triedAt > 40) this.tries = 0;
    if (this.backing > 0) {
      this.backing -= dt;
      plan.speed = -3.2;
      plan.yaw = -plan.yaw * 0.8;
      return;
    }
    this.stuckFor = limit > 1.4 && Math.abs(car.speed) < 0.35 ? this.stuckFor + dt : 0;
    if (this.stuckFor > 1.3) {
      this.stuckFor = 0;
      this.triedAt = this.driven;
      if (++this.tries > 3) {
        this.tries = 0;
        this.hopeless = true;
      } else this.backing = 1 + this.tries * 0.35;
    }
    plan.speed = limit;
  }

  /** Fills `seen` with the cars near the line, and says how many there are. */
  private lookAround(cars: ArrayLike<OtherCar>, car: PilotCar, here: number, at: number, n: number, reach: number): number {
    const { seen } = this;
    let count = 0;
    for (let j = 0; j < cars.length; j++) {
      const o = cars[j];
      if (Math.abs(o.x - car.x) > reach || Math.abs(o.z - car.z) > reach) continue;
      const spot = this.onLine(o.x, o.z, Math.max(0, at - 5), n);
      if (!spot) continue;
      const { long, wide } = carSize(o.radius);
      const turned = o.heading - spot.heading;
      const [inline, across] = [Math.abs(Math.cos(turned)), Math.abs(Math.sin(turned))];
      const c = (seen[count++] ??= { car: o, ahead: 0, side: 0, along: 0, across: 0, long: 0, wide: 0 });
      c.car = o;
      c.ahead = spot.s - here;
      c.side = spot.side;
      c.along = o.currentSpeed * Math.cos(turned);
      c.across = o.currentSpeed * Math.sin(turned);
      c.long = inline * long + across * wide;
      c.wide = inline * wide + across * long;
    }
    return count;
  }

  /** Fills `street` with the lanes here, and how far they can be used. */
  private lookDownTheStreet(car: PilotCar, world: PilotWorld, here: number, at: number, n: number): void {
    const { street, guide, roads } = this;
    const { x, z, s } = this.line;
    const road = roads[guide.roadAt(here)];
    street.lanes.length = 0;
    street.runway = street.oncoming = street.mostLeft = 0;
    street.sight = Math.min(s[n - 1] - here, (world.sight ?? Infinity) - 15);
    if (!road || !road.n || /\bCircle$/.test(road.n)) {
      street.lanes.push(0);
      return;
    }
    const spec = getRoadLaneSpec(road);
    // Which way are we going on it?
    const [ux, uz] = [x[at + 1] - x[at], z[at + 1] - z[at]];
    const dir = wayAlong(road, car.x, car.z, ux, uz);
    const line = guideLane(road, dir);
    const count = road.t === 2 ? 1 : spec.oneWay ? Math.min(4, spec.lanes) : Math.min(2, dir === 1 ? spec.forwardLanes : spec.backwardLanes);
    if (count > 1) for (let i = 0; i < count; i++) street.lanes.push(trafficLane(road, dir, i) - line);
    let own = 0;
    for (let i = 1; i < street.lanes.length; i++) if (Math.abs(street.lanes[i]) < Math.abs(street.lanes[own])) own = i;
    street.lanes[own] = 0;

    // Until the next turn, or until the street has other lanes
    let runway = s[n - 1] - here;
    for (const t of guide.turns) {
      if (t.at < here - 4 || t.kind === 'straight') continue;
      runway = Math.min(runway, t.at - here);
      break;
    }
    for (let i = at; i < n && s[i] - here < runway; i += 3) {
      const next = roads[guide.roadAt(s[i])];
      if (next === road) continue;
      const other = next && getRoadLaneSpec(next);
      if (other && next.n && next.t < 2 === road.t < 2 && other.oneWay === spec.oneWay && other.lanes === spec.lanes && Math.abs(other.effW - spec.effW) < 1.2) continue;
      runway = s[i] - here;
      break;
    }
    street.runway = Math.max(0, runway);

    // The oncoming lane, on a street with one lane each way: up to the next light, stop sign or bend
    const parkedCars = road.t === 2 && spec.effW >= 7.8;
    if (count > 1 || spec.oneWay || parkedCars || spec.effW < 6.6) return;
    let clear = runway;
    for (let i = at; i < n - 1 && s[i] - here < clear; i += 4) {
      const l = Math.max(1e-6, Math.hypot(x[i + 1] - x[i], z[i + 1] - z[i]));
      const { red, sign, light = Infinity } = world.stopLines(x[i], z[i], (x[i + 1] - x[i]) / l, (z[i + 1] - z[i]) / l);
      clear = Math.min(clear, s[i] - here + Math.min(red, sign, light));
    }
    for (let i = at + 1; i < n - 1 && s[i] - here < clear; i++) {
      const bend = Math.abs(wrapAngle(headingOf(x[i + 1] - x[i], z[i + 1] - z[i]) - headingOf(x[i] - x[i - 1], z[i] - z[i - 1]))) / SPACING;
      if (bend > 0.014) clear = s[i] - here;
    }
    street.oncoming = clear;
    // Cars park along the other curb too
    const beside = besideLanes(road);
    const parked = beside[0] + beside[1] > 0 ? Math.min(2.2, beside[dir === 1 ? 0 : 1]) : spec.hasCurbParking ? 2.2 : 0;
    street.mostLeft = -spec.effW / 2 + Math.max(0.3, parked) + 1.15 - line;
  }

  /** Meters from the front bumper to a car, along the bend the car is in. Infinity if it is not in the way. */
  private inFront(o: OtherCar, long: number, wide: number, car: PilotCar): number {
    const [ux, uz] = [Math.sin(car.heading), -Math.cos(car.heading)];
    const [dx, dz] = [o.x - car.x, o.z - car.z];
    const ahead = dx * ux + dz * uz;
    if (ahead < 1 || ahead > 24) return Infinity;
    const [across, inline] = [Math.abs(Math.sin(o.heading - car.heading)), Math.abs(Math.cos(o.heading - car.heading))];
    const bend = this.plan.yaw / Math.max(1.2, car.speed);
    const right = dz * ux - dx * uz - Math.max(-ahead, Math.min(ahead, (bend * ahead * ahead) / 2));
    if (Math.abs(right) > across * long + inline * wide + HALF_WIDTH) return Infinity;
    return ahead - NOSE - inline * long - across * wide;
  }

  /** Whether a car comes from behind along the street, which starts at x, z here and goes that way. */
  private someoneBehind(cars: ArrayLike<OtherCar>, car: PilotCar, heading: number, x: number, z: number): boolean {
    const [ux, uz] = [Math.sin(heading), -Math.cos(heading)];
    for (let j = 0; j < cars.length; j++) {
      const o = cars[j];
      const back = (car.x - o.x) * ux + (car.z - o.z) * uz;
      if (o.currentSpeed < 2 || back < -3 || back > 8 + o.currentSpeed * 3) continue;
      if (Math.cos(o.heading - heading) > 0.7 && Math.abs((o.z - z) * ux - (o.x - x) * uz) < 2.2) return true;
    }
    return false;
  }

  /**
   * Somebody next to our lane who comes over into it, to join it or to cross it: how fast we may go to let them.
   * Infinity if we are past before they are there.
   */
  private whoComesOver(o: OtherCar, spot: { s: number; side: number; heading: number }, long: number, wide: number, here: number, mine: number, v: number, brake: number): number {
    const turned = o.heading - spot.heading;
    const over = o.currentSpeed * Math.sin(turned);
    const away = spot.side - mine;
    if (Math.abs(over) < 0.45 || away * over > 0) return Infinity;
    const [across, inline] = [Math.abs(Math.sin(turned)), Math.abs(Math.cos(turned))];
    const half = across * long + inline * wide + HALF_WIDTH + 0.25;
    const until = Math.max(0, (Math.abs(away) - half) / Math.abs(over));
    if (until > 2.4) return Infinity;
    const along = o.currentSpeed * Math.cos(turned);
    const length = inline * long + across * wide;
    const there = spot.s - here + along * until;
    if (v * until - NOSE > there + length + 2.5 || there < -1) return Infinity;
    const gap = there - NOSE - length;
    if (along > 2) return Math.max(along - 2, Math.sqrt(along * along * 0.5 + 2 * brake * Math.max(0, gap - 2)));
    return Math.sqrt(2 * brake * Math.max(0, gap - 1));
  }

  /** Whether anybody drives around a corner that is `s` meters along the line, other than on our way. */
  private someoneCrosses(cars: ArrayLike<OtherCar>, s: number, at: number, n: number): boolean {
    const { x, z } = this.line;
    const i = Math.max(1, Math.min(n - 2, Math.round((s - this.line.s[0]) / SPACING)));
    const heading = headingOf(x[at + 1] - x[at], z[at + 1] - z[at]);
    for (let j = 0; j < cars.length; j++) {
      const o = cars[j];
      const d = Math.hypot(o.x - x[i], o.z - z[i]);
      if (d < 14 + o.currentSpeed * 2.2 && Math.cos(o.heading - heading) < 0.8 && (o.currentSpeed > 1 || d < 9)) return true;
    }
    return false;
  }

  /** Whether there is room to go round something on that side, and nobody comes the other way. */
  private isClear(cars: ArrayLike<OtherCar>, car: PilotCar, side: number, here: number, at: number, n: number): boolean {
    for (let j = 0; j < cars.length; j++) {
      const o = cars[j];
      if (Math.abs(o.x - car.x) > 70 || Math.abs(o.z - car.z) > 70) continue;
      const spot = this.onLine(o.x, o.z, at, n);
      if (!spot) continue;
      const { long, wide } = carSize(o.radius);
      const facing = Math.cos(o.heading - spot.heading);
      const room = Math.abs(Math.sin(o.heading - spot.heading)) * long + Math.abs(facing) * wide + 1.2;
      const gap = spot.s - here;
      if (Math.abs(spot.side - side) < room && gap > -6 && gap < ROUND + (facing < 0 ? o.currentSpeed * 5 : 0)) return false;
    }
    return true;
  }

  /** Meters from the rear bumper to whoever is behind. */
  private roomBehind(cars: ArrayLike<OtherCar>, car: PilotCar): number {
    let room = Infinity;
    const [ux, uz] = [Math.sin(car.heading), -Math.cos(car.heading)];
    for (let j = 0; j < cars.length; j++) {
      const [dx, dz] = [cars[j].x - car.x, cars[j].z - car.z];
      const back = -(dx * ux + dz * uz);
      if (back > 1 && back < 14 && Math.abs(dz * ux - dx * uz) < 2.6) room = Math.min(room, back - NOSE - carSize(cars[j].radius).long);
    }
    return room;
  }

  private readonly spot = { s: 0, side: 0, heading: 0 };

  /** Where something is along the line ahead, and how far right of it. Null if it is not near the line. */
  private onLine(px: number, pz: number, from: number, n: number): { s: number; side: number; heading: number } | null {
    const { x, z, s } = this.line;
    let least = 9;
    let found = false;
    for (let i = Math.max(0, from - 1); i < n - 1; i++) {
      // Too far off for the next few pieces of the line to be anywhere near
      const skip = Math.floor((Math.hypot(px - x[i], pz - z[i]) - least) / SPACING) - 1;
      if (skip > 0) i = Math.min(n - 2, i + skip);
      const ex = x[i + 1] - x[i];
      const ez = z[i + 1] - z[i];
      const l = Math.max(1e-3, Math.hypot(ex, ez));
      const t = ((px - x[i]) * ex + (pz - z[i]) * ez) / (l * l);
      const side = ((px - x[i]) * -ez + (pz - z[i]) * ex) / l;
      // On the outside of a bend there are gaps between the pieces. And right past the end of the line counts too
      const spare = 0.02 + Math.abs(side) * 0.05;
      if (t < -spare || t > (i === n - 2 ? 4 : 1 + spare)) continue;
      if (Math.abs(side) >= least) continue;
      least = Math.abs(side);
      found = true;
      this.spot.s = s[i] + SPACING * t;
      this.spot.side = side;
      this.spot.heading = headingOf(ex, ez);
    }
    return found ? this.spot : null;
  }
}

/** Moves the car as the autopilot wants, no faster than a car can. The caller moves x and z by the speed. */
export function stepAutopilot(s: EasyState, plan: PilotPlan, dt: number): void {
  const fx = Math.sin(s.heading);
  const fz = -Math.cos(s.heading);
  let vf = s.vx * fx + s.vz * fz;
  const vl = (s.vx * -fz + s.vz * fx) * Math.exp(-9 * dt);
  const want = plan.speed - vf;
  const accel = Math.max(-plan.brake * 1.25, Math.min(plan.accel * (1 - Math.min(0.55, Math.max(0, vf) / 60)), want * 3.2));
  vf += accel * dt;
  if (plan.speed === 0 && Math.abs(vf) < 0.25) vf = 0;
  const grip = 9 / Math.max(1, Math.abs(vf));
  const yaw = Math.abs(vf) < 0.15 ? 0 : Math.max(-grip, Math.min(grip, plan.yaw));
  s.yaw += (yaw - s.yaw) * (1 - Math.exp(-11 * dt));
  s.heading += s.yaw * dt;
  s.accelNow = accel;
  s.throttle = accel > 0.3 ? 1 : 0;
  s.brake = accel < -1 ? 1 : 0;
  s.steer = 0;
  s.drift = 0;
  const gx = Math.sin(s.heading);
  const gz = -Math.cos(s.heading);
  s.vx = gx * vf - gz * vl;
  s.vz = gz * vf + gx * vl;
}
