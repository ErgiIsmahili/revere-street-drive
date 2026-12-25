/**
 * The arithmetic of drawing somebody else's vehicle: how its wheels turn, and whether it stands inside
 * another one. No three.js, so that scripts/verify-friends.mjs can check it.
 */

export interface Spot {
  x: number;
  z: number;
  heading: number;
}

/** Something with a size on the map: a vehicle, or the space around the camera (m). */
export interface Box extends Spot {
  length: number;
  width: number;
}

/** How fast legs turn the cranks of a bicycle at a speed, in radians a second: 35 to 90 turns a minute, as if changing gears. */
export const cadence = (speed: number): number => (speed < 0.2 ? 0 : 2.6 + 6.8 * (1 - Math.exp(-speed / 4)));

/** Whether something was moved from one place to another rather than going there itself. `top` is as fast as it goes (m/s). */
export function jumped(from: { x: number; z: number }, to: { x: number; z: number }, dt: number, top: number): boolean {
  return Math.hypot(to.x - from.x, to.z - from.z) > 6 + top * dt;
}

/** How far a vehicle has rolled along its heading: negative backward (m). */
export function rolled(from: { x: number; z: number }, to: Spot): number {
  return (to.x - from.x) * Math.sin(to.heading) - (to.z - from.z) * Math.cos(to.heading);
}

/** How far a wheel turns on the way, in radians. Rolling forward is negative around X, since the nose is at -Z. */
export const wheelTurn = (meters: number, radius: number): number => -meters / radius;

/** How deep one vehicle stands in another, 0 when they do not touch to 1 when one is inside the other. */
export function inside(a: Readonly<Box>, b: Readonly<Box>): number {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  const [sin, cos] = [Math.sin(a.heading), Math.cos(a.heading)];
  const along = Math.abs(dx * sin - dz * cos);
  const side = Math.abs(dx * cos + dz * sin);
  const turn = b.heading - a.heading;
  const [ts, tc] = [Math.abs(Math.sin(turn)), Math.abs(Math.cos(turn))];
  const reachAlong = (a.length + b.length * tc + b.width * ts) / 2;
  const reachSide = (a.width + b.width * tc + b.length * ts) / 2;
  const [inAlong, inSide] = [reachAlong - along, reachSide - side];
  if (inAlong <= 0 || inSide <= 0) return 0;
  return Math.min(1, inAlong / Math.min(a.length, b.length), inSide / Math.min(a.width, b.width));
}
