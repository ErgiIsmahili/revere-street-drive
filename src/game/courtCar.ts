import { getTerrainHeight } from '../data/elevation';
import { REVERE_CITY, getEffectiveRoadWidth } from '../data/revereCity';
import { isWater } from '../data/water';
import { outsideCourt, type ParkCourt } from './parkSpots';
import type { SpatialColliderGrid } from './spatialGrid';

/** A car this close to the lines of a court is in the way of a game there (m from the middle of the car). */
const IN_THE_WAY = 3.2;
/** Where a car can stand next to a court: this far from its lines (m), the closest first. */
const BESIDE = [4.6, 6, 7.5, 9, 11, 13];
/** Around the lights where games start, people stand (m). */
const FROM_LIGHT = 3.8;
/** From the middle of a car to the middle of each end, and half its width with a little room (m). */
const ENDS = 1.6;
const HALF_WIDTH = 1.15;
/** Cars do not stand on ground steeper than this, from end to end (m). */
const SLOPE = 0.4;

export const isInTheWay = (court: ParkCourt, x: number, z: number): boolean => outsideCourt(court, x, z) < IN_THE_WAY;

/**
 * Where a car that was left on a court waits while people play there: the open spot next to the court that is closest to
 * where it stood, or else where the GPS stops for that court.
 */
export function besideCourt(court: ParkCourt, courts: readonly ParkCourt[], car: { x: number; z: number }, collider: Pick<SpatialColliderGrid, 'touches'>): { x: number; z: number; heading: number } {
  const { mid, stop } = court;
  // Along the court, with the nose where +length points
  const heading = Math.atan2(mid.cos, -mid.sin);
  const isFree = (x: number, z: number): boolean => {
    if (courts.some((c) => isInTheWay(c, x, z) || Math.hypot(c.x - x, c.z - z) < FROM_LIGHT)) return false;
    const parts = [-ENDS, 0, ENDS].map((d): [number, number] => [x + mid.cos * d, z + mid.sin * d]);
    const heights = parts.map(([px, pz]) => getTerrainHeight(px, pz));
    return Math.max(...heights) - Math.min(...heights) < SLOPE && parts.every(([px, pz]) => !collider.touches(px, pz, HALF_WIDTH) && !isWater(px, pz)) && !onStreet(x, z);
  };
  const spots: [far: number, x: number, z: number][] = [];
  const add = (along: number, across: number): void => {
    const [x, z] = [mid.x + along * mid.cos - across * mid.sin, mid.z + along * mid.sin + across * mid.cos];
    spots.push([Math.hypot(x - car.x, z - car.z), x, z]);
  };
  for (const out of BESIDE) for (const side of [-1, 1]) {
    for (let along = -mid.halfLength; along <= mid.halfLength; along += 2) add(along, side * (mid.halfWidth + out));
    for (let across = -mid.halfWidth; across <= mid.halfWidth; across += 2) add(side * (mid.halfLength + out + ENDS), across);
  }
  const free = spots.sort((a, b) => a[0] - b[0]).find(([, x, z]) => isFree(x, z));
  return free ? { x: free[1], z: free[2], heading } : { ...stop, heading };
}

function onStreet(x: number, z: number): boolean {
  return REVERE_CITY.roads.some((road) => {
    const near = getEffectiveRoadWidth(road) / 2 + HALF_WIDTH;
    return road.p.some(([bx, bz], i) => {
      if (i === 0) return false;
      const [ax, az] = road.p[i - 1];
      const [ex, ez] = [bx - ax, bz - az];
      const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
      return Math.hypot(x - ax - ex * t, z - az - ez * t) < near;
    });
  });
}
