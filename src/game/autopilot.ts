import { RoadData, getRoadLaneSpec } from '../data/revereCity';
import type { EasyState } from './easyDriving';
import type { GpsGuide } from './gpsGuide';
import { LOT, headingOf, wrapAngle } from './streetNetwork';
import { carSize } from './trafficStreets';

/**
 * Autopilot: drives the car along the GPS line to the place. It keeps to its lane, slows for bends, waits at red
 * lights, stops at stop signs, keeps its distance from the car in front, and parks when it is there.
 *
 * Plain math (no three.js), so whole trips can be driven outside the browser:
 *   npm run verify:gps
 */

/** Speeds are m/s, accelerations m/s². */
export const AUTOPILOT = {
  /** How fast it goes: divided highway, big two-way road, through street, side street, ramp, rotary. */
  highway: 27,
  main: 18,
  through: 17,
  side: 13.5,
  ramp: 15,
  circle: 10,
  /** In a parking lot, where people walk between the cars. */
  lot: 5.6,
  /** Holding the gas makes it hurry by this much. */
  hurry: 1.45,
  accel: 4.6,
  /** Braking it plans with, and the hardest it will brake when something turns up. */
  brake: 4.6,
  hardBrake: 9.5,
  /** Sideways pull in bends (9.81 = 1 g). */
  cornering: 5.4,
  slowest: 4.2,
  /** Tightest turn, for turning around in the street (m). */
  turnRadius: 4.1,
};

/** Half the car's length (m), so that it is the bumper that stops at the line. */
const NOSE = 2.4;
/** And half its width, with a hand to spare. */
const HALF_WIDTH = 1.1;
const SPACING = 3;
const BEHIND = 15;
/** Seconds until it goes round a car that stands in front: one that waits for us, and one that has its own reasons. */
const FACE_OFF = 2.2;
const PATIENCE = 14;
/** How far it goes to the left or right for that, and for how long it stays there (m). */
const LEFT = -3.2;
const RIGHT = 3;
const ROUND = 19;
const MAX_POINTS = 72;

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
  forPlayer: boolean;
}

export interface PilotWorld {
  cars: ArrayLike<OtherCar>;
  /** People on foot, where npcs.ts draws them. */
  people: ArrayLike<{ renderX: number; renderZ: number }>;
  /** Meters to the closest red light and stop sign lines ahead of a spot, looking one way. Infinity = none near. */
  stopLines(x: number, z: number, ux: number, uz: number): { red: number; sign: number };
}

export interface PilotPlan {
  /** How fast to turn (rad/s) and drive (m/s, negative = backward). */
  yaw: number;
  speed: number;
  brake: number;
}

export class Autopilot {
  public readonly plan: PilotPlan = { yaw: 0, speed: 0, brake: AUTOPILOT.brake };
  /** What it is doing, for the banner. */
  public doing: 'driving' | 'red light' | 'stop sign' | 'traffic' | 'arriving' = 'driving';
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
  private stuckFor = 0;
  private backing = 0;
  private tries = 0;
  /** The least that was left to go on this route, and how long it has been driving without getting closer (s). */
  private closest = Infinity;
  private lostFor = 0;
  private version = -1;
  private triedAt = 0;
  private blockedFor = 0;
  /** Stopping for a red light. */
  private holding = false;
  /** Going round something: how far right of the lane, and until how far. */
  private aside = 0;
  private asideUntil = 0;
  private sinceHorn = 9;

  constructor(
    private readonly guide: GpsGuide,
    private readonly roads: RoadData[]
  ) {}

  private pace(road: number): number {
    if (road === LOT) return AUTOPILOT.lot;
    const r = this.roads[road];
    if (!r) return AUTOPILOT.side;
    if (r.ow && /\bCircle$/.test(r.n)) return AUTOPILOT.circle;
    if (!r.n) return AUTOPILOT.ramp;
    if (r.t === 0) return r.ow ? AUTOPILOT.highway : AUTOPILOT.main;
    return r.t === 1 ? AUTOPILOT.through : AUTOPILOT.side;
  }

  private halfStreet(road: number): number {
    return this.roads[road] ? getRoadLaneSpec(this.roads[road]).effW / 2 : 4;
  }

  /** Call every frame, after the guide knows where the car is. Fills `plan`. */
  public drive(dt: number, car: PilotCar, world: PilotWorld, hurry: boolean): void {
    const A = AUTOPILOT;
    const { guide, line, plan } = this;
    const v = Math.max(0, car.speed);
    this.driven += v * dt;
    this.sinceHorn += dt;
    this.wantsHorn = false;
    this.hopeless = false;
    plan.brake = A.brake;

    const look = Math.min(170, Math.max(48, (v * v) / (2 * A.brake) + 34));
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
    for (let i = 0; i < n - 1 && s[i] < guide.along + 14; i++) {
      const ex = x[i + 1] - x[i];
      const ez = z[i + 1] - z[i];
      const l2 = Math.max(1e-6, ex * ex + ez * ez);
      const t = Math.max(0, Math.min(1, ((car.x - x[i]) * ex + (car.z - z[i]) * ez) / l2));
      const d = Math.hypot(car.x - x[i] - ex * t, car.z - z[i] - ez * t);
      if (d < least) [least, at, part] = [d, i, t];
    }
    const here = s[at] + SPACING * part;
    if (this.aside !== 0 && this.driven > this.asideUntil) this.aside = 0;

    // --- Steering: aim for a point on the line ahead, nearer when slow
    const inLot = guide.roadAt(here) === LOT;
    const reach = inLot ? 3.4 : Math.max(5, Math.min(24, v * 0.62 + 1.5));
    const aimAt = at + part + reach / SPACING;
    const k = Math.min(n - 2, Math.floor(aimAt));
    const f = aimAt - k; // past the end of the line it simply runs on
    const ax = x[k + 1] - x[k];
    const az = z[k + 1] - z[k];
    const al = Math.max(1e-6, Math.hypot(ax, az));
    const tx = x[k] + ax * f - (az / al) * this.aside - car.x;
    const tz = z[k] + az * f + (ax / al) * this.aside - car.z;
    const error = wrapAngle(headingOf(tx, tz) - car.heading);
    let limit = this.pace(guide.roadAt(here)) * (hurry ? A.hurry : 1);
    this.doing = 'driving';
    if (Math.abs(error) > (this.aboutSide ? 0.7 : 1.3)) {
      // Facing the wrong way: turn around, to the left if in doubt, as that is where the rest of the street is
      if (!this.aboutSide) {
        this.aboutSide = Math.abs(error) > 2.4 ? -1 : Math.sign(error);
        // In a parking lot: to the side with more room
        const room = (side: number) => guide.roomAt(car.x + Math.cos(car.heading) * side * 5.5, car.z + Math.sin(car.heading) * side * 5.5);
        if (inLot && room(-this.aboutSide) > room(this.aboutSide) + 0.8) this.aboutSide = -this.aboutSide;
      }
      plan.yaw = (this.aboutSide * Math.max(1.2, v)) / A.turnRadius;
      limit = Math.min(limit, A.slowest);
    } else {
      this.aboutSide = 0;
      const most = Math.max(1, v) / A.turnRadius;
      plan.yaw = Math.max(-most, Math.min(most, (2 * Math.max(1, v) * Math.sin(error)) / Math.max(4, Math.hypot(tx, tz))));
    }
    if (least > 2.5) limit = Math.min(limit, 9);

    /** The fastest it may go now to be down to `speed` in `d` meters. */
    const within = (speed: number, d: number) => Math.sqrt(speed * speed + 2 * A.brake * Math.max(0, d));

    // --- Bends, and slower streets coming up
    for (let i = Math.max(1, at); i < n - 1; i++) {
      const d = s[i] - here;
      const bend = Math.abs(wrapAngle(headingOf(x[i + 1] - x[i], z[i + 1] - z[i]) - headingOf(x[i] - x[i - 1], z[i] - z[i - 1]))) / SPACING;
      if (bend > 0.004) limit = Math.min(limit, within(Math.max(A.slowest, Math.sqrt(A.cornering / bend)), d - 3));
      if (i % 5 === 0) limit = Math.min(limit, within(this.pace(guide.roadAt(s[i])) * (hurry ? A.hurry : 1), d));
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
    for (let i = at; i < n - 1; i += 3) {
      const l = Math.max(1e-6, Math.hypot(x[i + 1] - x[i], z[i + 1] - z[i]));
      const { red, sign } = world.stopLines(x[i], z[i], (x[i + 1] - x[i]) / l, (z[i + 1] - z[i]) / l);
      const past = s[i] - here;
      if (red < Infinity) {
        const d = past + red - NOSE - 0.8;
        // Too close to stop calmly for a light that has just changed: carry on through. Once stopping, stop.
        const need = (v * v) / (2 * Math.max(0.3, d));
        if (this.holding || need < 6 || d > v * 1.6) {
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

    // Pulling out from the curb: let those who come from behind pass first
    if (least > 1.6 && v < 4 && !inLot && this.aside === 0 && this.someoneBehind(world.cars, car, headingOf(x[at + 1] - x[at], z[at + 1] - z[at]), x[at], z[at])) {
      limit = 0;
      this.doing = 'traffic';
    }

    // --- The car in front, and anyone in the way
    let blocked: OtherCar | null = null;
    for (let j = 0; j < world.cars.length; j++) {
      const o = world.cars[j];
      if (Math.abs(o.x - car.x) > 90 || Math.abs(o.z - car.z) > 90) continue;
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
        if (Math.abs(spot.side - this.aside) < across * long + inline * wide + 1.55) {
          const gap = spot.s - here - NOSE - (inline * long + across * wide);
          if (gap < -NOSE - long) continue; // beside or behind
          const lead = Math.max(0, o.currentSpeed * Math.cos(o.heading - spot.heading));
          // Cars here can stop on a dime, so leave room for that, and drop back when too close
          const room = gap - 2.6;
          const most = room > 0 ? Math.sqrt(lead * lead * 0.3 + 2 * A.brake * room) : lead * Math.max(0, 1 + room / 3);
          if (most < limit) {
            limit = most;
            this.doing = 'traffic';
            if (gap < 9 || v - lead > 6) plan.brake = A.hardBrake;
          }
          if (gap < 7 && o.currentSpeed < 0.5) blocked = o;
          continue;
        }
      }
      // Not in the way now, but about to be: a car crossing or merging
      if (o.currentSpeed < 2) continue;
      const [ox, oz] = [Math.sin(o.heading) * o.currentSpeed, -Math.cos(o.heading) * o.currentSpeed];
      for (const soon of [0.6, 1.2, 1.9]) {
        const then = this.onLine(o.x + ox * soon, o.z + oz * soon, at, n);
        if (!then || Math.abs(then.side - this.aside) > wide + 1.4) continue;
        const front = then.s - here - v * soon; // how far ahead of us it will be
        if (front < -2 || front > 10 + v * 0.4) continue;
        const along = Math.max(0, o.currentSpeed * Math.cos(o.heading - then.heading));
        // Joining our street: fall in behind it. Crossing it: stop short.
        const most =
          along > 3
            ? Math.max(1.5, along - Math.max(0, 9 - front) * 0.55)
            : Math.sqrt(2 * A.brake * Math.max(0, then.s - here - NOSE - long - 1));
        if (most < limit) {
          limit = most;
          this.doing = 'traffic';
          if (soon < 1) plan.brake = A.hardBrake;
        }
        break;
      }
    }
    for (let j = 0; j < world.people.length; j++) {
      const p = world.people[j];
      if (Math.abs(p.renderX - car.x) > 32 || Math.abs(p.renderZ - car.z) > 32) continue;
      const spot = this.onLine(p.renderX, p.renderZ, at, n);
      if (!spot || Math.abs(spot.side - this.aside) > 1.5) continue;
      const gap = spot.s - here - NOSE;
      if (gap < 0 || gap > 30) continue;
      limit = Math.min(limit, within(1.6, gap - 3));
      if (gap < 11 && this.sinceHorn > 4) {
        this.wantsHorn = true;
        this.sinceHorn = 0;
      }
    }
    // Traffic stops for the player, so two cars can end up waiting for each other: go round it
    this.blockedFor = blocked && v < 0.6 && !redNear ? this.blockedFor + dt : Math.max(0, this.blockedFor - dt * 2);
    if (blocked && this.blockedFor > (blocked.forPlayer ? FACE_OFF : PATIENCE)) {
      this.blockedFor -= 0.8; // and look again a little later
      const side = [LEFT, RIGHT].find((s) => s !== this.aside && this.isClear(world.cars, car, s, here, at, n));
      if (side !== undefined) {
        this.blockedFor = 0;
        this.aside = side;
        this.asideUntil = this.driven + ROUND;
        // Too close to swing out: back up a little first
        if (!this.touchesBehind(world.cars, car)) this.backing = 1.5;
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

  /** Whether there is a car right behind. */
  private touchesBehind(cars: ArrayLike<OtherCar>, car: PilotCar): boolean {
    const [ux, uz] = [Math.sin(car.heading), -Math.cos(car.heading)];
    for (let j = 0; j < cars.length; j++) {
      const [dx, dz] = [cars[j].x - car.x, cars[j].z - car.z];
      const back = -(dx * ux + dz * uz);
      if (back > 1 && back < 10 && Math.abs(dz * ux - dx * uz) < 2.6) return true;
    }
    return false;
  }

  private readonly spot = { s: 0, side: 0, heading: 0 };

  /** Where something is along the line ahead, and how far right of it. Null if it is not near the line. */
  private onLine(px: number, pz: number, from: number, n: number): { s: number; side: number; heading: number } | null {
    const { x, z, s } = this.line;
    let least = 7;
    let found = false;
    for (let i = Math.max(0, from - 1); i < n - 1; i++) {
      const ex = x[i + 1] - x[i];
      const ez = z[i + 1] - z[i];
      const l = Math.max(1e-3, Math.hypot(ex, ez));
      const t = ((px - x[i]) * ex + (pz - z[i]) * ez) / (l * l);
      if (t < -0.02 || t > (i === n - 2 ? 4 : 1.02)) continue; // right past the end counts too
      const side = ((px - x[i]) * -ez + (pz - z[i]) * ex) / l;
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
  const accel = Math.max(-plan.brake * 1.25, Math.min(AUTOPILOT.accel * (1 - Math.min(0.55, Math.max(0, vf) / 60)), want * 3.2));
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
