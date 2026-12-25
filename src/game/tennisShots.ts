import { BASELINE, FLOOR_Y, SINGLES_LINE, aimBall, landing, type Ball, type ShotStyle } from './tennisBall';

/**
 * What makes a shot good, the same for both players: whoever gets to the ball in time and stands still hits hard and
 * exactly, and whoever has to stretch for it only gets it back somehow. So a point is won by making the other one run,
 * and then using the weak ball that comes of it. No three.js here, so it runs in plain Node.
 */

const clamp = (v: number, least: number, most: number): number => Math.min(most, Math.max(least, v));

/** Quick little steps to the ball that cost nothing: this far right away, and then this fast (m, m/s). */
const FREE = { m: 0.4, mps: 3 };
/** So much further off (m), and there is nothing left but to stretch. */
const FULL_STRETCH_M = 1.5;
/** Running slower than this at the hit is as good as standing, and this fast costs the most (m/s). */
const RUNNING = { from: 2.6, to: 6.5, costs: 0.35 };
/** Somebody who only just gets there has this much balance, and all of it after this long in the right place (s). */
const JUST_THERE = 0.3;
const SETTLES_S = 0.42;

/**
 * From 1, feet set, down to 0, at full stretch. `off` is how far the body is from where it wants to be for this ball,
 * `wait` how many seconds are left until the strings meet it, `speed` how fast they are running, and `there` for how
 * long they have been in the right place.
 */
export function balanceOf(off: number, wait: number, speed: number, there: number): number {
  const reaching = clamp((off - FREE.m - FREE.mps * wait) / FULL_STRETCH_M, 0, 1);
  const running = clamp((speed - RUNNING.from) / (RUNNING.to - RUNNING.from), 0, 1);
  const settled = JUST_THERE + (1 - JUST_THERE) * clamp((there + wait) / SETTLES_S, 0, 1);
  return clamp(settled - reaching - RUNNING.costs * running, 0, 1);
}

/** Sliced balls ask less of the feet, which makes them the way out of trouble. */
const SLICE_KEEPS = 0.6;
/** Whether a shot is cut from above, as a slice and a drop shot are. */
export const isCut = (style: ShotStyle): boolean => style === 'slice' || style === 'drop';
const footing = (style: ShotStyle, balance: number): number => (isCut(style) ? Math.max(SLICE_KEEPS, balance) : balance);

/** A ball that is this high over the feet of somebody 1.88 m tall, in front of the baseline and not too fast, asks for a smash (m, m/s). */
const SMASHED = { up: 1.95, slower: 10.5, inside: 9 };

/** Whether a ball can be smashed that gets to somebody like this. `size` is how tall they are, 1 for 1.88 m. */
export const canSmash = (from: Readonly<Ball>, size: number): boolean =>
  from.x > -SMASHED.inside && from.y - FLOOR_Y > SMASHED.up * size && Math.abs(from.vx) < SMASHED.slower;

/** Before the bounce there is only time for a punch at the ball. */
const VOLLEY = 0.78;

/** How hard the ball leaves the strings. `timing` is 1 for a well-timed shot. */
export function powerOf(style: ShotStyle, timing: number, balance: number, from: Readonly<Ball> & { bounces?: number }): number {
  const up = from.y - FLOOR_Y;
  // From the ankles it has to go up first. A high ball in front of the baseline asks to be hit
  const low = clamp((0.6 - up) / 0.4, 0, 1);
  const high = clamp((up - 0.9) / 0.5, 0, 1) * clamp((from.x + 10) / 3, 0, 1);
  const punch = from.bounces === 0 && style === 'topspin' ? VOLLEY : 1;
  return Math.max(0.08, timing * punch * (0.2 + 0.8 * footing(style, balance)) * (1 - 0.2 * low + 0.12 * high));
}

/** How far a ball can come down from where it was aimed (m). With the feet set it goes exactly there. */
export const strayOf = (style: ShotStyle, balance: number): number => 0.95 * (1 - footing(style, balance)) ** 1.3;

/** Where a ball aimed at `aimX` comes down. A lob from a bad position falls short, and then it gets smashed. */
export function depthOf(style: ShotStyle, aimX: number, power: number): number {
  if (style === 'lob') return BASELINE - 1.15 - 4.4 * clamp(0.9 - power, 0, 1);
  if (style === 'drop') return 2.5;
  // Without power it does not get deep either
  return style === 'smash' ? aimX : Math.min(aimX, 6.4 + 5.6 * clamp(power * 1.35, 0, 1));
}

/** What somebody can do who has to run for a ball: seconds until they have seen where it goes, m/s, and their reach (m). */
export interface Runner {
  sees: number;
  mps: number;
  reach: number;
}
/** Somebody with a phone in their hands. */
export const PERSON: Runner = { sees: 0.34, mps: 5.9, reach: 1.8 };
/** The ball gets this deep behind the baseline before it is lost (m). */
const BEHIND = 1.2;

/** Whether a ball to this place gets past `foe`, who stands at (foeX, foeZ), all as the one who hits it sees it. */
export function beats(from: Readonly<Ball>, toX: number, toZ: number, style: ShotStyle, power: number, foe: Runner, foeX: number, foeZ: number): boolean {
  if (Math.abs(toZ) > SINGLES_LINE) return false;
  const ball = aimBall(from, toX, toZ, style, power);
  const { t } = landing(ball);
  // Somebody at the net has to get it as it goes by, and everybody else after the bounce
  const near = foeX < 6;
  const depth = near ? Math.max(1, foeX) : Math.max(toX + 1, Math.min(foeX, BASELINE + BEHIND));
  const there = near ? (depth - from.x) / ball.vx : t + (depth - toX) / (ball.vx * (style === 'drop' ? 0.5 : 1));
  const z = from.z + ball.vz * there;
  if (near && style === 'lob') return power > 0.55;
  const way = Math.hypot(z - foeZ, style === 'drop' ? Math.max(0, foeX - toX - 2.4) : 0);
  return foe.sees + (way - foe.reach) / foe.mps > there;
}

/** The names of shots on screen. */
export const SHOT_NAMES: Readonly<Record<ShotStyle, string>> = { topspin: 'Drive', slice: 'Slice', lob: 'Lob', drop: 'Drop', smash: 'Smash' };
