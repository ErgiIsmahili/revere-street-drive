import type { LookChoice } from '../net/protocol';
import { curbSide, lanePast, type Curb } from './curbs';
import { headingOf, wrapAngle } from './streetNetwork';

/**
 * The people of one ride on their own feet: waiting at the curb, walking to the car, getting in and out, and
 * going their way. Plain math (no three.js); passengers.ts draws them.
 */

export interface RidePerson {
  readonly look: LookChoice;
  /** 'inside' the car, or 'gone' once out of sight. */
  state: 'waiting' | 'coming' | 'inside' | 'leaving' | 'gone';
  /** Which seat they are in, or get into. */
  seat: number;
  x: number;
  z: number;
  heading: number;
  /** How fast they walk right now (m/s). */
  pace: number;
  /** Standing on something: how high it is above sea level, and how far up they are, 0 to 1. */
  top: number;
  climbed: number;
}

export interface Spot {
  x: number;
  z: number;
  /** Up there, rather than on the ground. */
  top?: number;
}

/** Where the car stands and points. */
export interface CarSpot extends Spot {
  heading: number;
}

/** Whether nobody can stand here, or walk from here into the street. */
export type Blocked = (x: number, z: number) => boolean;

/** Meters a second. */
const WALK = 1.8;
const HURRY = 3.2;
/** Further than this they hurry (m). */
const HURRY_FROM = 3.5;
/** They wait a little past where the car stops, or the driver could not see them get in (m). */
const AHEAD = 8;
/** People in a group stand this far apart (m). */
const ELBOW_ROOM = 0.85;
/** From the middle of the car to someone at its door (m). */
const AT_DOOR = 1.3;
/** One gets out after the other (s). */
const ONE_BY_ONE = 0.45;
/** They are out of sight this far down the sidewalk (m). */
const WALK_OFF = 45;
/** From where people stand to where parked cars end, and back to the middle of the sidewalk (m). */
const PAST_PARKED = 2.5;
const SIDEWALK = -0.65;

/** Which doors people use: front, then back (m behind the middle of the car). */
const doorOf = (seat: number) => (seat === 1 ? -0.35 : 0.75 + ((seat >> 1) - 1) * 0.35);

export class RideParty {
  public readonly people: RidePerson[];
  /** Where each waits, and where they step out between the parked cars. */
  private spots: CarSpot[] = [];
  private outs: Spot[] = [];
  /** Whether each still has to get around a parked car on the way to the door. */
  private around: boolean[] = [];
  /** While leaving: what is still to walk, and seconds until each gets out. */
  private paths: Spot[][] = [];
  private delays: number[] = [];
  /** They stay where their way ends, for as long as the car is near. */
  private stays = false;

  constructor(
    looks: readonly LookChoice[],
    curb: Curb,
    heading: number,
    private readonly blocked: Blocked
  ) {
    this.people = looks.map((look) => ({ look, state: 'waiting', seat: 0, x: curb.x, z: curb.z, heading: 0, pace: 0, top: 0, climbed: 0 }));
    this.stand(curb, heading);
  }

  /** Puts everybody beside the lane a car comes along at `heading`, in a gap between parked cars. */
  public stand(curb: Curb, heading: number): void {
    const n = this.people.length;
    // Big groups stand two deep
    const at = (shift: number, i: number) => curbSide(curb, heading, AHEAD + shift + (i - (n - 1) / 2) * ELBOW_ROOM, n > 3 && i % 2 === 1 ? -0.6 : 0);
    const free = (shift: number) => this.people.every((_, i) => !this.blocked(at(shift, i).x, at(shift, i).z));
    let shift = 0;
    for (let k = 1; k < 20 && !free(shift); k++) shift = (k & 1 ? 1 : -1) * Math.ceil(k / 2) * 0.8;
    if (!free(shift)) shift = 0;
    this.spots = this.people.map((_, i) => ({ ...at(shift, i), heading: at(shift, i).facing }));
    this.outs = this.people.map((_, i) => curbSide(curb, heading, AHEAD + shift + (i - (n - 1) / 2) * 0.4, PAST_PARKED));
    this.people.forEach((p, i) => p.state === 'waiting' && Object.assign(p, { x: this.spots[i].x, z: this.spots[i].z, heading: this.spots[i].heading }));
  }

  /** How far a spot is from the middle of those still outside (m). */
  public away(from: Spot): number {
    let [x, z, n] = [0, 0, 0];
    for (const p of this.people) {
      if (p.state === 'inside') continue;
      x += p.x;
      z += p.z;
      n++;
    }
    return n > 0 ? Math.hypot(x / n - from.x, z / n - from.z) : 0;
  }

  public get allInside(): boolean {
    return this.people.every((p) => p.state === 'inside');
  }

  public get anyInside(): boolean {
    return this.people.some((p) => p.state === 'inside');
  }

  public get allGone(): boolean {
    return this.people.every((p) => p.state === 'gone');
  }

  /** Gives everybody a seat, in the order they asked. */
  public sit(seats: readonly number[]): void {
    this.people.forEach((p, i) => (p.seat = seats[i] ?? 0));
  }

  /** At the curb, or back there if the car drove on. They look at the car once it is close. */
  public wait(dt: number, car: CarSpot): void {
    this.people.forEach((p, i) => {
      if (p.state === 'inside') return;
      p.state = 'waiting';
      const spot = this.spots[i];
      if (this.walk(p, spot, dt)) return;
      const near = Math.hypot(car.x - p.x, car.z - p.z) < 90;
      this.turn(p, near ? headingOf(car.x - p.x, car.z - p.z) : spot.heading, dt);
    });
  }

  /** Everybody still outside walks to the car. Says how many got in just now. */
  public board(dt: number, car: CarSpot, twoWheels: boolean): number {
    let got = 0;
    this.people.forEach((p, i) => {
      if (p.state === 'inside') return;
      const door = this.door(p, car, twoWheels);
      if (p.state !== 'coming') this.around[i] = !this.clear(p, door);
      p.state = 'coming';
      if (this.around[i]) this.around[i] = this.walk(p, this.outs[i], dt);
      else if (!this.walk(p, door, dt)) {
        p.state = 'inside';
        p.pace = 0;
        got++;
      }
    });
    return got;
  }

  /** Nothing stands between two spots. */
  private clear(a: Spot, b: Spot): boolean {
    return [0.2, 0.4, 0.6, 0.8].every((t) => !this.blocked(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t));
  }

  /** Beside the car, on the side the person is already on. */
  private door(p: RidePerson, car: CarSpot, twoWheels: boolean): Spot {
    const [fx, fz] = [Math.sin(car.heading), -Math.cos(car.heading)];
    const right = (p.x - car.x) * -fz + (p.z - car.z) * fx;
    const side = (twoWheels ? 0.6 : AT_DOOR) * (right < 0 ? -1 : 1);
    const back = twoWheels ? 0.4 : doorOf(p.seat);
    return { x: car.x - fz * side - fx * back, z: car.z + fx * side - fz * back };
  }

  /**
   * Those inside get out on the right, one after the other, and everybody goes their way along the sidewalk, or
   * the way that is written for them.
   */
  public leave(car: CarSpot, curb: Curb | null, way?: readonly Spot[]): void {
    const [fx, fz] = [Math.sin(car.heading), -Math.cos(car.heading)];
    /** A spot this far ahead of the car, and this far right of it. */
    const from = (ahead: number, right: number): Spot => ({ x: car.x + fx * ahead - fz * right, z: car.z + fz * ahead + fx * right });
    let path = (extra: number): Spot[] => [from(3 + extra, 6), from(3 + extra + WALK_OFF, 6)];
    if (curb) {
      const lane = lanePast(curb, car.heading);
      const past = (car.x - curb.x) * Math.sin(lane) - (car.z - curb.z) * Math.cos(lane);
      const side = (ahead: number, out = 0) => curbSide(curb, lane, past + ahead, out);
      let gap = 1;
      while (gap < 9 && this.blocked(side(gap).x, side(gap).z)) gap += 0.8;
      const around = this.clear(from(0, AT_DOOR), side(gap)) ? [] : [side(gap, PAST_PARKED)];
      path = (extra) => [...around, side(gap), side(gap + 1.5, SIDEWALK), side(gap + extra + WALK_OFF, SIDEWALK)];
    }
    this.stays = way !== undefined;
    let order = 0;
    this.people.forEach((p, i) => {
      this.paths[i] = way ? [...way] : path(i * 1.3);
      this.delays[i] = 0;
      if (p.state !== 'inside') p.state = 'leaving';
      else {
        Object.assign(p, from(-doorOf(p.seat), AT_DOOR), { heading: car.heading + Math.PI / 2 });
        this.delays[i] = order++ * ONE_BY_ONE;
      }
    });
  }

  /** After leave(). Says how many got out just now. */
  public goOff(dt: number, car: CarSpot): number {
    let out = 0;
    this.people.forEach((p, i) => {
      if (p.state === 'gone' || (this.delays[i] -= dt) > 0) return;
      if (p.state === 'inside') {
        p.state = 'leaving';
        out++;
      }
      const [next, ...more] = this.paths[i];
      if (next && !this.walk(p, next, dt, this.stays && more.length > 0)) this.paths[i].shift();
      const arrived = this.paths[i].length === 0;
      if (arrived && this.stays) this.turn(p, headingOf(car.x - p.x, car.z - p.z), dt);
      if ((arrived && !this.stays) || Math.hypot(p.x - car.x, p.z - car.z) > WALK_OFF + 15) p.state = 'gone';
    });
    return out;
  }

  /** Takes a step toward a spot. False once there. They slow down for the last bit, unless they are to `rush`. */
  private walk(p: RidePerson, to: Spot, dt: number, rush = false): boolean {
    const [dx, dz] = [to.x - p.x, to.z - p.z];
    const far = Math.hypot(dx, dz);
    if (far < 0.12) {
      p.pace = 0;
      if (to.top !== undefined) p.climbed = 1;
      return false;
    }
    p.pace = rush || (far > HURRY_FROM && (p.state !== 'leaving' || this.stays)) ? HURRY : WALK;
    const step = Math.min(far, p.pace * dt);
    if (to.top !== undefined) {
      p.top = to.top;
      p.climbed += ((1 - p.climbed) * step) / far;
    }
    p.x += (dx / far) * step;
    p.z += (dz / far) * step;
    this.turn(p, headingOf(dx, dz), dt);
    return true;
  }

  private turn(p: RidePerson, heading: number, dt: number): void {
    p.heading += wrapAngle(heading - p.heading) * (1 - Math.exp(-9 * dt));
  }
}
