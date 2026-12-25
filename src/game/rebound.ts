import type { HalfCourt } from './halfCourt';
import { BALL_RADIUS, BallFlight, RIM_HEIGHT, type Throw } from './hoopsFlight';

/**
 * Rebounds: where a missed ball comes down, when to go up for it, and who can get a hand on it. The same for the player
 * and the bot, so whoever read it better, stood better and jumped better gets it. No three.js here, so it runs in Node.
 */

/** Everybody takes off for a rebound at this speed, and falls this fast (m/s, m/s²). */
export const BOARD_JUMP = 5.95;
const FALL = 14.5;
/** Seconds from takeoff to the top of the jump. */
export const TO_TOP = BOARD_JUMP / FALL;

/** How high hands reach on the floor, and how much of a jump they gain (m). */
const HANDS_UP_M = 2.35;
const JUMP_GAINS = 0.75;
/** Up to this height a ball is picked up without a jump (m). */
export const PICK_UP_HIGH_M = 2;
/** From this far away hands get to the ball: in a jump that was timed well or badly, and from the floor (m). */
const REACH = { timed: 1.75, jump: 1.25, floor: 1.3 };
/** The ball has to come down through this height to be taken at the top of a jump: just under the rim (m). */
const TAKEN_AT_M = 3;
/** Taking off at the right moment, and close to it (s). */
const PERFECT_S = 0.1;
const GOOD_S = 0.22;

export interface Rebound {
  /** Where it comes down, as in HalfCourt. */
  out: number;
  side: number;
  /** When it falls to the hands of somebody who jumps, and then to those of somebody who does not, in seconds of the flight. */
  high: number;
  low: number;
}

/** Follows a ball that has missed until it comes down. `from` is when it is anybody's, in seconds since it was thrown. */
export function readRebound(thrown: Throw, from: number, court: HalfCourt): Rebound {
  const ball = new BallFlight(thrown);
  while (ball.t < from) ball.step();
  let high = from;
  const over = (height: number): boolean => ball.up + RIM_HEIGHT > height && ball.t < from + 3;
  for (; over(TAKEN_AT_M) || !ball.falling; ball.step()) if (ball.t > from + 3) break;
  high = ball.t;
  let { out, side } = ball;
  while (over(PICK_UP_HIGH_M)) ball.step();
  // Between the two heights, where a jump and a pair of waiting hands both make sense
  out = (out + ball.out) / 2;
  side = (side + ball.side) / 2;
  return { out: court.holdOut(out), side: court.holdSide(side), high, low: ball.t };
}

/** When to take off to be at the top as the ball gets there, in seconds of the flight. */
export const takeOffAt = (rebound: Rebound): number => rebound.high - TO_TOP * 0.8;

export type BoardTiming = 'perfect' | 'good' | 'early' | 'late';

export function timingOfJump(rebound: Rebound, at: number): BoardTiming {
  const off = at - takeOffAt(rebound);
  return Math.abs(off) <= PERFECT_S ? 'perfect' : Math.abs(off) <= GOOD_S ? 'good' : off < 0 ? 'early' : 'late';
}

/** Whether somebody can take a ball that is `away` meters from them and `high` over the floor. `jump`: how far they are off it. */
export function canTake(away: number, high: number, jump: number, timing: BoardTiming | null): boolean {
  if (high <= PICK_UP_HIGH_M + BALL_RADIUS && away < REACH.floor) return true;
  const inTime = timing === 'perfect' || timing === 'good';
  return jump > 0.15 && away < (inTime ? REACH.timed : REACH.jump) && high < HANDS_UP_M + jump * JUMP_GAINS;
}

/**
 * Two people often get a hand on a ball at the same moment. Then the one it comes to more easily has it: this many
 * seconds count as having been there earlier, for being right under it, for a well-timed jump, and for being in front.
 */
const EDGE = { under: 0.06, perfect: 0.05, good: 0.025, inFront: 0.07 };
export const edgeOf = (away: number, timing: BoardTiming | null, inFront: boolean): number =>
  EDGE.under * Math.max(0, 1 - away / REACH.timed) + (timing === 'perfect' ? EDGE.perfect : timing === 'good' ? EDGE.good : 0) + (inFront ? EDGE.inFront : 0);

/** How far the body has to go in the air to meet the ball, and how fast it can (m, m/s). */
const ARMS_M = 0.35;
const GLIDE = 4.4;

/** The speed that takes somebody who jumps to a ball that is `away` meters off and gets there in `left` seconds. */
export const glideTo = (away: number, left: number): number => Math.min(GLIDE, Math.max(0, away - ARMS_M) / Math.max(0.14, left));

/** Closer than this to the other player, somebody can put their back into them (m), and pushes them away this fast (m/s). */
export const SEAL_M = 1.45;
export const SEAL_PUSH = 0.9;
/** How fast somebody gets on who has the other one's back in front of them, as a share of their speed. */
export const SEALED = 0.3;

/** Whether somebody at (x, z) stands between the other player and the place the ball is going to, close enough to hold them off. */
export function seals(x: number, z: number, otherX: number, otherZ: number, toX: number, toZ: number): boolean {
  const [dx, dz] = [x - otherX, z - otherZ];
  const apart = Math.sqrt(dx * dx + dz * dz);
  const [gx, gz] = [toX - otherX, toZ - otherZ];
  const far = Math.sqrt(gx * gx + gz * gz);
  return apart < SEAL_M && far > 0.5 && dx * gx + dz * gz > 0.45 * apart * far;
}
