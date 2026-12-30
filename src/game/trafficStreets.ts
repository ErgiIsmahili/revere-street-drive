import { RoadData, getRoadLaneSpec } from '../data/revereCity';

/**
 * Where on the street traffic drives, and what happens when a player bumps into it. Plain math (no three.js), shared
 * with the checks.
 */

/** Lane center for a car, right of the middle in its direction of travel. `slot` spreads cars over the lanes. */
export function trafficLane(road: RoadData, dir: 1 | -1, slot: number): number {
  const spec = getRoadLaneSpec(road);
  const w = spec.effW;
  if (spec.oneWay) {
    if (spec.lanes === 1) return spec.shift;
    if (spec.hasCurbParking && spec.lanes === 3) return spec.shift + (((slot % 3) - 1) * spec.parkedLane * 4) / 3;
    if (spec.hasCurbParking) return spec.shift + (slot % 2 === 0 ? -spec.parkedLane : spec.parkedLane);
    if (spec.lanes === 2) return (slot % 2 === 0 ? -0.23 : 0.23) * w;
    if (spec.lanes === 3) return [-0.31, 0, 0.31][slot % 3] * w;
    return [-0.35, -0.12, 0.12, 0.35][slot % 4] * w;
  }
  const mine = dir === 1 ? spec.forwardLanes : spec.backwardLanes;
  // Stay cleanly inside the 2 center travel lanes (clear of curb-parked cars on Broadway & Revere Beach Blvd!)
  if (spec.hasCurbParking) return spec.parkedLane * (mine >= 2 ? 0.5 + (slot % 2) : 1) + spec.shift * dir;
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

/** Whether somebody at x, z who drives the way of ux, uz follows the points of a road (1) or goes against them (-1). */
export function wayAlong(road: RoadData, x: number, z: number, ux: number, uz: number): 1 | -1 {
  let dir: 1 | -1 = 1;
  let least = Infinity;
  for (let i = 1; i < road.p.length; i++) {
    const [a, b] = [road.p[i - 1], road.p[i]];
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((x - a[0]) * ex + (z - a[1]) * ez) / Math.max(1e-6, ex * ex + ez * ez)));
    const d = Math.hypot(x - a[0] - ex * t, z - a[1] - ez * t);
    if (d < least) [least, dir] = [d, ex * ux + ez * uz < 0 ? -1 : 1];
  }
  return dir;
}

/** The lane the GPS line is drawn in, and the autopilot keeps to. `dir` matters where cars park along one side only. */
export function guideLane(road: RoadData, dir: 1 | -1 = 1): number {
  const spec = getRoadLaneSpec(road);
  // On side streets cars park at the curb with no lane of their own, so keep nearer to the middle to clear them
  if (road.t === 2 && spec.effW >= PARKING_FROM && !spec.oneWay && !spec.hasCurbParking && spec.lanes < 3) {
    return Math.min(trafficLane(road, dir, 1), Math.max(0.7, spec.effW / 2 - PARKED - HALF_CAR * 2 - 0.2));
  }
  // The right lane of two, the middle of three; on a big two-way road the lane next to the middle line
  return trafficLane(road, dir, spec.oneWay ? (spec.lanes >= 4 ? 2 : 1) : spec.lanes >= 4 ? 0 : 1);
}

/** Half the length and width of a traffic car (m), by the radius it is kept with: car, delivery truck, garbage truck, bus. */
export function carSize(radius: number): { long: number; wide: number } {
  return radius > 2.4 ? { long: 6.1, wide: 1.3 } : radius > 2.2 ? { long: 5, wide: 1.3 } : radius > 1.9 ? { long: 3.2, wide: 1.15 } : { long: 2.3, wide: 0.95 };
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
  if (inLong < playerRadius && inWide < playerRadius) {
    // Past both its end and its side: only its corner can be touched
    const [ex, ez] = [playerRadius - inLong, playerRadius - inWide];
    const d = Math.max(1e-6, Math.hypot(ex, ez));
    if (d >= playerRadius) return null;
    const [l, w] = [((playerRadius - d) * ex * Math.sign(along)) / d, ((playerRadius - d) * ez * Math.sign(side)) / d];
    return { x: fx * l - fz * w, z: fz * l + fx * w };
  }
  if (inLong < inWide) {
    const push = inLong * (along < 0 ? -1 : 1);
    return { x: fx * push, z: fz * push };
  }
  const push = inWide * (side < 0 ? -1 : 1);
  return { x: -fz * push, z: fx * push };
}
