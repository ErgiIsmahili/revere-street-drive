import { RoadData, getRoadLaneSpec } from '../data/revereCity';
import { headingOf, joinStreets, wrapAngle } from './streetNetwork';

/**
 * Where traffic drives: which lane a car keeps to, and which street it takes when its own ends. Plain math (no
 * three.js), shared with the autopilot check.
 */

/** Lane center for a car, right of the middle in its direction of travel. `slot` spreads cars over the lanes. */
export function trafficLane(road: RoadData, dir: 1 | -1, slot: number): number {
  const spec = getRoadLaneSpec(road);
  const w = spec.effW;
  if (spec.oneWay) {
    if (spec.lanes === 1) return 0;
    if (spec.lanes === 2) return (slot % 2 === 0 ? -0.23 : 0.23) * w;
    if (spec.lanes === 3) return [-0.31, 0, 0.31][slot % 3] * w;
    return [-0.35, -0.12, 0.12, 0.35][slot % 4] * w;
  }
  const mine = dir === 1 ? spec.forwardLanes : spec.backwardLanes;
  // Stay cleanly inside the 2 center travel lanes (clear of curb-parked cars on Broadway & Revere Beach Blvd!)
  if (spec.hasCurbParking) return w * 0.175;
  // 2-lane side spans from 0.15*w (centerline) to 0.5*w (curb) -> lanes at 0.01*w and 0.33*w
  if (spec.lanes === 3) return mine === 1 ? w * 0.32 : (slot % 2 === 0 ? 0.02 : 0.33) * w;
  if (mine >= 2) return (slot % 2 === 0 ? 0.13 : 0.35) * w;
  return Math.min(2.4, w * 0.23);
}

/** From the curb to the middle of a car parked at it, and half the width of a car (m). See buildParkedCars. */
const PARKED = 0.95;
const HALF_CAR = 0.95;
/** Side streets at least this wide have cars parked along them (m). */
const PARKING_FROM = 7.8;

/** The lane the GPS line is drawn in, and the autopilot keeps to. */
export function guideLane(road: RoadData): number {
  const spec = getRoadLaneSpec(road);
  // On side streets cars park at the curb with no lane of their own, so keep nearer to the middle to clear them
  if (road.t === 2 && spec.effW >= PARKING_FROM && !spec.oneWay && !spec.hasCurbParking && spec.lanes < 3) {
    return Math.min(trafficLane(road, 1, 1), Math.max(0.7, spec.effW / 2 - PARKED - HALF_CAR * 2 - 0.2));
  }
  // The right lane of two, the middle of three; on a big two-way road the lane next to the middle line
  return trafficLane(road, 1, spec.oneWay ? (spec.lanes >= 4 ? 2 : 1) : spec.lanes >= 4 ? 0 : 1);
}

/** Half the length and width of a traffic car (m), by the radius it is kept with: car, delivery truck, bus. */
export function carSize(radius: number): { long: number; wide: number } {
  return radius > 2.2 ? { long: 5.2, wide: 1.3 } : radius > 1.9 ? { long: 3.2, wide: 1.15 } : { long: 2.3, wide: 0.95 };
}

/** The player's car, as a circle that is a compromise between its length and its width. */
const PLAYER_RADIUS = 1.3;

/** How far the player has to be moved to stop touching a traffic car. Cars in the next lane do not touch. */
export function bump(
  car: { x: number; z: number; heading: number; radius: number },
  x: number,
  z: number,
  playerRadius = PLAYER_RADIUS
): { x: number; z: number } | null {
  const fx = Math.sin(car.heading);
  const fz = -Math.cos(car.heading);
  const along = (x - car.x) * fx + (z - car.z) * fz;
  const side = -(x - car.x) * fz + (z - car.z) * fx;
  const { long, wide } = carSize(car.radius);
  const inLong = long + playerRadius - Math.abs(along);
  const inWide = wide + playerRadius - Math.abs(side);
  if (inLong <= 0 || inWide <= 0) return null;
  if (inLong < inWide) {
    const push = inLong * (along < 0 ? -1 : 1);
    return { x: fx * push, z: fz * push };
  }
  const push = inWide * (side < 0 ? -1 : 1);
  return { x: -fz * push, z: fx * push };
}

/** Seconds a car waits for a player who is standing near, but not in its way, before it goes on. */
const PATIENCE = 3;

/**
 * Whether a car stops for the player, who is `ahead` meters in front of it and `side` meters off its line.
 * `waited` is kept with the car.
 */
export function stopsForPlayer(car: { waited: number }, ahead: number, side: number, dt: number): boolean {
  const distance = Math.hypot(ahead, side);
  if (distance >= 15.5 || ahead < distance * 0.55) {
    car.waited = Math.max(0, car.waited - dt);
    return false;
  }
  if (Math.abs(side) < 2.4) return true;
  // Once out of patience it has a few seconds to get past
  if (car.waited > PATIENCE) {
    car.waited = Math.min(car.waited, PATIENCE + 4) - dt;
    return false;
  }
  car.waited += dt;
  if (car.waited > PATIENCE) car.waited = PATIENCE + 4;
  return true;
}

export interface QueueCar {
  x: number;
  /** Height, where streets cross on a bridge. */
  y?: number;
  z: number;
  heading: number;
  currentSpeed: number;
  slot: number;
  /** Seconds spent waiting for cars that cross, or below zero: seconds left to go before them. */
  yielded: number;
}

/** The speed a car may do because of the cars in front of it, driving along (ux, uz). */
export function queueSpeed(cars: readonly QueueCar[], car: QueueCar, ux: number, uz: number, dt: number): number {
  let most = Infinity;
  let crossing = false;
  for (const o of cars) {
    if (o === car || Math.abs((o.y ?? 0) - (car.y ?? 0)) > 3) continue;
    const ox = o.x - car.x;
    const oz = o.z - car.z;
    const ahead = ox * ux + oz * uz;
    if (ahead < 1 || ahead > 15 || Math.abs(-ox * uz + oz * ux) > 2.2) continue;
    if (Math.sin(o.heading) * ux - Math.cos(o.heading) * uz < 0.7) {
      // Not going our way: cars that meet at a corner take turns, or they would all wait for each other
      if (car.yielded < 0) continue;
      if (ahead < 8.5 && o.currentSpeed < 1) crossing = true;
    }
    most = Math.min(most, ahead < 8.5 ? 0 : o.currentSpeed * 0.9);
  }
  if (car.yielded < 0) car.yielded = Math.min(0, car.yielded + dt);
  else if (!crossing) car.yielded = 0;
  else if ((car.yielded += dt) > 1.5 + (car.slot % 7) * 0.7) car.yielded = -3;
  return most;
}

export interface OnStreet {
  road: RoadData;
  segIdx: number;
  dir: 1 | -1;
}

const pointKey = (p: [number, number]) => (Math.round(p[0] * 10) + 65536) * 131072 + Math.round(p[1] * 10) + 65536;

export class TrafficStreets {
  /** The streets, with a shared point wherever two of them touch. */
  public readonly roads: RoadData[];
  private readonly meets = new Map<number, { road: RoadData; idx: number }[]>();

  constructor(roads: RoadData[]) {
    this.roads = joinStreets(roads);
    for (const road of this.roads) {
      if (road.t > 1) continue; // traffic keeps to the bigger streets
      road.p.forEach((p, idx) => {
        const k = pointKey(p);
        const list = this.meets.get(k);
        if (list) list.push({ road, idx });
        else this.meets.set(k, [{ road, idx }]);
      });
    }
  }

  /** The street to carry on along from the end of this one, or null at the edge of the map. `roll` is 0..1. */
  public onward(road: RoadData, dir: 1 | -1, roll: number): OnStreet | null {
    const end = dir === 1 ? road.p.length - 1 : 0;
    const [x, z] = road.p[end];
    const [bx, bz] = road.p[end - dir];
    const heading = headingOf(x - bx, z - bz);
    let best = 2.3; // never straight back
    let found: OnStreet | null = null;
    let nth = 0;
    for (const { road: r, idx } of this.meets.get(pointKey(road.p[end])) ?? []) {
      if (r === road) continue;
      for (const d of [1, -1] as const) {
        const n = idx + d;
        if (n < 0 || n >= r.p.length || (r.ow && d === -1)) continue;
        const turn = Math.abs(wrapAngle(headingOf(r.p[n][0] - x, r.p[n][1] - z) - heading));
        if (turn > 2) continue;
        // Mostly straight on along the same street, sometimes a turn
        nth++;
        const cost = turn - (r.n && r.n === road.n ? 0.7 : 0) + ((roll * 7.13 * nth) % 1) * 1.1;
        if (cost >= best) continue;
        best = cost;
        found = { road: r, segIdx: d === 1 ? idx : idx - 1, dir: d };
      }
    }
    return found;
  }
}
