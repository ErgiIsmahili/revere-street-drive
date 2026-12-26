import { REVERE_CITY, isOceanCoordinate } from '../data/revereCity';
import type { CityWorld } from './cityBuilder';

export interface Place {
  x: number;
  z: number;
  heading: number;
}

/** A car with its nose at the barrier around the map (mapEnd.ts) is about this far from the edge of the ground (m). */
const EDGE = 16;
const [REACH_X, REACH_Z] = [REVERE_CITY.meta.worldW / 2 - EDGE, REVERE_CITY.meta.worldD / 2 - EDGE];

/** The middle of the nearest street, pointing the way they were going. */
function onStreet({ x, z, heading }: Place): Place {
  let closest = Infinity;
  const found = { x, z, heading };
  for (const { p } of REVERE_CITY.roads) {
    for (let i = 1; i < p.length; i++) {
      const [[ax, az], [bx, bz]] = [p[i - 1], p[i]];
      const [dx, dz] = [bx - ax, bz - az];
      const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      const [sx, sz] = [ax + dx * t, az + dz * t];
      const away = Math.hypot(sx - x, sz - z);
      // Some streets go on where the map ends, or are drawn a little into the river next to a bridge
      if (away >= closest || Math.abs(sx) > REACH_X || Math.abs(sz) > REACH_Z || isOceanCoordinate(sx, sz)) continue;
      closest = away;
      const along = Math.atan2(dx, -dz);
      Object.assign(found, { x: sx, z: sz, heading: Math.cos(along - heading) < 0 ? along + Math.PI : along });
    }
  }
  return found;
}

/** Where to start for a saved spot, which may be from an older map, or made up. Works before the city is built. */
export function dryLand(spot: Place): Place {
  const x = Math.min(REACH_X, Math.max(-REACH_X, spot.x));
  const z = Math.min(REACH_Z, Math.max(-REACH_Z, spot.z));
  const heading = spot.heading % (Math.PI * 2);
  return x !== spot.x || z !== spot.z || isOceanCoordinate(x, z) ? onStreet({ x, z, heading }) : { x, z, heading };
}

/** The same spot, or the nearest street if a building or a parked car is there now. */
export function clearOfThings(spot: Place, world: Pick<CityWorld, 'collider' | 'parkedCars'>, groundY: number): Place {
  const { x, z } = world.collider.resolveCircle(spot.x, spot.z, 0.9, groundY);
  const blocked = Math.hypot(x - spot.x, z - spot.z) > 0.8 || world.parkedCars.some((p) => Math.hypot(p.x - spot.x, p.z - spot.z) < 1.8);
  return blocked ? onStreet(spot) : spot;
}
