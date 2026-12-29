import { REVERE_BASKETBALL_COURTS, REVERE_TENNIS_COURTS } from './courts';
import { REVERE_CITY } from './revereCity';
import { SCHOOL_SITES } from './schoolSites';
import { PLAYGROUNDS } from './streetLife';

/**
 * Where nobody can have a gun out: the courts, where people bet on their games, and every school and playground, which are those
 * of a real town. No three.js here.
 */

/** This far from the middle of each (m). A school reaches further than its walls, with the yard and the way to the door. */
const AROUND = { court: 32, playground: 45, school: 40 };

const COURTS = [...REVERE_BASKETBALL_COURTS, ...REVERE_TENNIS_COURTS];
/** The corners of every school building in the city, wherever the map got it from. */
const SCHOOLS: readonly { corners: readonly (readonly number[])[]; x: number; z: number; reach: number }[] = [
  ...REVERE_CITY.buildings.filter((b) => b.bk === 'school' || b.sc).map((b) => b.p),
  ...Object.values(SCHOOL_SITES).map(({ at }) => [at]),
].map((corners) => {
  const middle = [0, 1].map((k) => corners.reduce((sum, p) => sum + p[k], 0) / corners.length);
  return { corners, x: middle[0], z: middle[1], reach: Math.max(...corners.map((p) => Math.hypot(p[0] - middle[0], p[1] - middle[1]))) };
});

/** Meters to the wall of a building, 0 inside it. */
function toWall(corners: readonly (readonly number[])[], x: number, z: number): number {
  let best = Infinity;
  let inside = false;
  for (let i = 0, j = corners.length - 1; i < corners.length; j = i++) {
    const [[ax, az], [bx, bz]] = [corners[j], corners[i]];
    const [ex, ez] = [bx - ax, bz - az];
    if (az > z !== bz > z && x < (ex * (z - az)) / (ez || 1e-9) + ax) inside = !inside;
    const t = Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    best = Math.min(best, Math.hypot(ax + ex * t - x, az + ez * t - z));
  }
  return inside ? 0 : best;
}

/** What is near by that keeps guns away, or null where there is nothing. */
export function gunFree(x: number, z: number): 'court' | 'playground' | 'school' | null {
  const near = (o: { x: number; z: number }, far: number): boolean => Math.abs(o.x - x) < far && Math.hypot(o.x - x, o.z - z) < far;
  if (COURTS.some((c) => near(c, AROUND.court))) return 'court';
  if (PLAYGROUNDS.some((p) => near(p, AROUND.playground))) return 'playground';
  return SCHOOLS.some((s) => near(s, s.reach + AROUND.school) && toWall(s.corners, x, z) < AROUND.school) ? 'school' : null;
}
