/**
 * What somebody who collects trash does at a house, second by second: down from the step of the truck, around the cart,
 * with it to the hopper, and all the way back. No three.js, since scripts/plan-pickups.mjs needs to know how long it takes.
 * Places are seen from the middle of the truck: x to its right, z behind it (m).
 */

/** Seconds that all of it takes, and the least that a truck stands there. */
export const WORK = 17;
/** How far behind the front of the lane's cars a cart is when the truck stands for it, and how far it is from the curb. */
export const CART = { behind: 8.7, in: 0.48 };
/** Where they ride and hold on, and how high that is. */
export const STEP = { x: 0.92, z: 5.06, up: 0.44 };
/** The cart in front of the hopper, and what it turns over: the lip of the truck. */
const HOPPER = { x: 0.3, z: 5.28 };
export const LIP = { up: 1.06, front: -0.34 };
/** From a cart to whoever pushes it, standing and leaned back. */
const HOLD = [0.62, 0.84] as const;
const LEAN = 0.4;
const OVER = 2.42;

export interface Work {
  /** Where they are, which way they look (0 is that of the truck, clockwise), and how far off the ground, 1 on the step. */
  x: number;
  z: number;
  face: number;
  up: number;
  /** Both hands in front of them. */
  holds: boolean;
  /** Meters that they walked so far, less where they go backward, so that no foot slides. */
  gone: number;
  /** Whether the cart is not at the curb, and where it is then: its place and front, leaned back, and turned over. */
  moved: boolean;
  cartX: number;
  cartZ: number;
  cartFace: number;
  lean: number;
  over: number;
}
export const newWork = (): Work => ({ x: STEP.x, z: STEP.z, face: 0, up: 1, holds: true, gone: 0, moved: false, cartX: 0, cartZ: 0, cartFace: 0, lean: 0, over: 0 });

const soft = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));
/** From 0 at `a` to 1 at `b`. */
const part = (u: number, a: number, b: number): number => soft((u - a) / (b - a));
const between = (a: number, b: number, t: number): number => a + (b - a) * t;

type Pt = readonly [x: number, z: number];
/** A share of a way with corners, into `out`. Says how long the way is. */
function along(way: readonly Pt[], share: number, out: Work): number {
  let all = 0;
  for (let i = 1; i < way.length; i++) all += Math.hypot(way[i][0] - way[i - 1][0], way[i][1] - way[i - 1][1]);
  let left = share * all;
  for (let i = 1; i < way.length; i++) {
    const [[ax, az], [bx, bz]] = [way[i - 1], way[i]];
    const long = Math.hypot(bx - ax, bz - az);
    if (left > long && i < way.length - 1) {
      left -= long;
      continue;
    }
    const t = Math.min(1, left / long);
    out.x = between(ax, bx, t);
    out.z = between(az, bz, t);
    out.face = Math.atan2(bx - ax, az - bz);
    break;
  }
  return all;
}

/** Puts the cart a share of its way from the curb to the hopper, and whoever holds it behind it. */
function roll(cx: number, cz: number, t: number, lean: number, out: Work): void {
  const [a, b, c] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
  out.cartX = a * cx + (b + c) * HOPPER.x;
  out.cartZ = (a + b) * cz + c * HOPPER.z;
  const dx = (1 - t) * (HOPPER.x - cx);
  const dz = t * (HOPPER.z - cz);
  const long = Math.hypot(dx, dz) || 1;
  out.cartFace = out.face = Math.atan2(dx, -dz);
  out.lean = lean * LEAN;
  const hold = between(HOLD[0], HOLD[1], lean);
  out.x = out.cartX - (dx / long) * hold;
  out.z = out.cartZ - (dz / long) * hold;
}

/** What goes on `u` seconds after the truck stopped, for a cart at `cx`, `cz`. */
export function workAt(u: number, cx: number, cz: number, out: Work): void {
  out.x = STEP.x;
  out.z = STEP.z;
  out.face = out.gone = out.lean = out.over = 0;
  out.up = 1;
  out.holds = true;
  out.moved = u > 3.9 && u < 13.7;
  if (u <= 0.4 || u >= WORK - 0.4) return;
  const DOWN: Pt = [1.42, 5.8];
  const BEHIND: Pt = [HOPPER.x, HOPPER.z + HOLD[0]];
  const LEVER: Pt = [1.16, 5.62];
  const way: Pt[] = [DOWN, [cx - 0.35, cz - 0.86], [cx + 0.6, cz - 0.7], [cx + HOLD[0], cz]];
  const roadLong = Math.hypot(HOPPER.x - cx, HOPPER.z - cz) * 1.12;
  if (u < 1.2) {
    // Down, looking where they step
    const t = part(u, 0.4, 1.1);
    out.x = between(STEP.x, DOWN[0], t);
    out.z = between(STEP.z, DOWN[1], t);
    out.up = 1 - part(u, 0.55, 1.1);
    out.face = 2.1 * t;
    out.holds = u < 0.7;
  } else if (u < 3.6) {
    const t = Math.min(1, (u - 1.2) / 2.2);
    out.up = 0;
    out.holds = false;
    out.gone = along(way, t, out) * t;
    // Turns to the cart at the end
    if (u > 3) out.face = turnTo(out.face, -Math.PI / 2, part(u, 3, 3.6));
  } else if (u < 6.9) {
    const t = part(u, 4.2, 6.6);
    roll(cx, cz, t, part(u, 3.8, 4.3) * (1 - part(u, 6.4, 6.8)), out);
    out.up = 0;
    out.gone = 3 + t * roadLong;
  } else if (u < 10.9) {
    // Steps aside, works the lever, and comes back for it
    roll(cx, cz, 1, 0, out);
    const t = part(u, 6.9, 7.5) * (1 - part(u, 10.3, 10.9));
    out.x = between(BEHIND[0], LEVER[0], t);
    out.z = between(BEHIND[1], LEVER[1], t);
    out.up = 0;
    out.gone = 3 + roadLong + t * 0.8;
    out.holds = true;
    const shake = u > 8.7 && u < 9.3 ? Math.sin((u - 8.7) * 31) * 0.05 : 0;
    out.over = OVER * part(u, 7.4, 8.6) * (1 - part(u, 9.3, 10.4)) + shake;
  } else if (u < 13.7) {
    const t = 1 - part(u, 11.2, 13.3);
    roll(cx, cz, t, part(u, 10.9, 11.3) * (1 - part(u, 13.2, 13.6)), out);
    out.up = 0;
    out.gone = 3 + t * roadLong;
  } else if (u < 15.8) {
    const t = Math.min(1, (u - 13.7) / 2.1);
    out.up = 0;
    out.holds = false;
    out.gone = 3 + along([...way].reverse(), t, out) * t;
    if (u < 14.1) out.face = turnTo(-Math.PI / 2, out.face, part(u, 13.7, 14.1));
  } else {
    const t = part(u, 15.8, 16.5);
    out.x = between(DOWN[0], STEP.x, t);
    out.z = between(DOWN[1], STEP.z, t);
    out.up = part(u, 15.8, 16.3);
    out.face = turnTo(-1.2, 0, t);
    out.gone = 6;
    out.holds = u > 16.1;
  }
}

/** A share of the way from one heading to another, the short way around. */
function turnTo(from: number, to: number, share: number): number {
  return from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * share;
}
