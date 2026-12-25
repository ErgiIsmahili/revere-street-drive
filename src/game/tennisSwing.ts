import type { HumanAnimClipName, RiggedHumanActor } from './humanCharacter';
import { pickGuardStep, pickLocomotion, type Locomotion } from './locomotion';
import { FLOOR_Y } from './tennisBall';
import { READY_TO_HIT, StrokeName } from './tennisStrokes';

/**
 * Takes a player through a stroke so that the strings are there when the ball is: from the take-back through the hit
 * to the finish. No three.js here, so it runs in plain Node.
 */

/** Where the body wants the ball: this far in front of the feet and out to the side. */
export const HIT_AHEAD_M = 0.5;
export const HIT_ASIDE_M = 0.85;
/** Seconds from the hit to the end of the follow-through. */
const FOLLOW_S = 0.46;
const SERVE_FOLLOW_S = 0.56;
/** A serve: how long after the start the ball leaves the hand, and how long the swing up to it takes. */
export const TOSS_RELEASE_S = 0.27;
export const SERVE_SWING_S = 0.17;
/** The body follows a pose about this much later, so swings start that much early. */
const BODY_LAG_S = 0.045;
/** Balls above this, for somebody 1.88 m tall, are hit from over the head. */
const OVERHEAD_Y = 1.95;
/** How far up the strings come with both feet on the ground. */
const REACH_UP = 2.48;
/** The highest ball anybody can hit, above the base of the court. The same for all, so that nobody wins by being tall. */
export const HIGHEST_HIT = 2.85;

/** One player's stroke. */
export interface Swing {
  name: StrokeName;
  /** Point in the stroke, see tennisStrokes.ts. */
  t: number;
  /** Seconds until the strings meet the ball, or 0 when no hit is under way. */
  toHit: number;
  toHitTotal: number;
  from: number;
  follow: number;
  followTotal: number;
  /** The hit seen from the player's feet: right, up, minus forward. */
  ball: [number, number, number];
  hasBall: boolean;
  stretch: number;
  /** How far they jump to get up to a high ball. */
  hop: number;
}

export const newSwing = (): Swing => ({
  name: 'forehand', t: 0, toHit: 0, toHitTotal: 0, from: 0, follow: 0, followTotal: FOLLOW_S,
  ball: [0, 0, 0], hasBall: false, stretch: 0, hop: 0,
});

export function restSwing(w: Swing): void {
  w.t = 0;
  w.toHit = 0;
  w.follow = 0;
  w.followTotal = FOLLOW_S;
  w.hasBall = false;
  w.stretch = 0;
  w.hop = 0;
}

export function strokeOnSide(right: number, slice: boolean): StrokeName {
  if (right >= 0) return slice ? 'chop' : 'forehand';
  return slice ? 'slice' : 'backhand';
}

/**
 * Starts swinging at a ball that will be met in `t` seconds, `right` and `ahead` meters from the feet. `size` is how
 * tall the player is, 1 for 1.88 m.
 */
export function startSwing(w: Swing, t: number, right: number, up: number, ahead: number, slice: boolean, size: number): void {
  w.name = up > OVERHEAD_Y * size ? 'serve' : strokeOnSide(right, slice);
  w.from = Math.max(w.t, READY_TO_HIT.back * 0.8);
  w.toHit = w.toHitTotal = t;
  w.follow = 0;
  w.followTotal = FOLLOW_S;
  w.hop = Math.max(0, up - REACH_UP * size);
  w.ball[0] = right;
  w.ball[1] = up - w.hop;
  w.ball[2] = -ahead;
  w.hasBall = true;
  // A wide ball takes a long, low step, but not when it is up high
  w.stretch = Math.max(0, Math.min(1, (Math.abs(right) - 1.25) / 1.1)) * Math.max(0, Math.min(1, 2.2 - up / size));
}

/** The same for a serve, which is already under way. */
export function startServeSwing(w: Swing, t: number, up: number, clock: number, size: number): void {
  w.t = tossStroke(clock);
  startSwing(w, t, 0.24, up, 0.42, false, size);
  w.name = 'serve';
  w.followTotal = SERVE_FOLLOW_S;
}

/** Moves a stroke along, and says true when the strings meet the ball. */
export function advanceSwing(w: Swing, dt: number): boolean {
  if (w.toHit > 0) {
    w.toHit = Math.max(0, w.toHit - dt);
    const u = 1 - Math.max(0, w.toHit - BODY_LAG_S) / w.toHitTotal;
    w.t = w.from + (READY_TO_HIT.hit - w.from) * u * u * (1.6 - 0.6 * u);
    if (w.toHit > 0) return false;
    w.t = READY_TO_HIT.hit;
    w.follow = w.followTotal;
    return true;
  }
  if (w.follow > 0) {
    w.follow = Math.max(0, w.follow - dt);
    const left = w.follow / w.followTotal;
    w.t = 1 - (1 - READY_TO_HIT.hit) * Math.pow(left, 1.7);
    if (w.follow === 0) restSwing(w);
  }
  return false;
}

/** How fast somebody can throw themselves at a wide ball at most (m/s). */
export const LUNGE = 10.4;
/** How far to the right of the feet each stroke meets the ball best, for somebody 1.88 m tall. */
const COMFORTABLE = { forehand: 0.85, chop: 0.85, backhand: -0.66, slice: -0.66, serve: 0.25, cheer: 0 } satisfies Record<StrokeName, number>;

export const comfortable = (stroke: StrokeName, size: number): number => COMFORTABLE[stroke] * size;

/**
 * The last steps to the ball: how far to move this frame, to the right and forward, to have it at a comfortable
 * distance when the strings come through.
 */
export function lastSteps(w: Swing, dt: number, size: number, out: { right: number; ahead: number }): void {
  const share = dt / Math.max(dt, w.toHit);
  const right = (w.ball[0] - comfortable(w.name, size)) * share;
  const ahead = (-w.ball[2] - HIT_AHEAD_M) * share;
  const most = Math.min(1, (LUNGE * dt) / Math.max(1e-6, Math.hypot(right, ahead)));
  out.right = right * most;
  out.ahead = ahead * most;
}

/** Slower than this, somebody who hits the ball does it standing (m/s), and nobody runs this fast. */
const PLANTED = 2.6;
const MOVED = 30;

/** The legs of somebody who plays. They go by how fast the feet really move, the last steps to the ball included. */
export class Legs {
  private x = 0;
  private z = 0;
  private clip: HumanAnimClipName = 'idle';

  /** What the legs do now that the feet have got to (x, z), as the player sees the court. */
  public follow(dt: number, x: number, z: number, hitting: boolean, actor: Pick<RiggedHumanActor, 'canSidestep' | 'learnToDribble'>): Locomotion {
    const ahead = (x - this.x) / Math.max(dt, 0.001);
    const right = (z - this.z) / Math.max(dt, 0.001);
    this.x = x;
    this.z = z;
    const speed = Math.hypot(ahead, right);
    const stands = speed > MOVED || (hitting && speed < PLANTED);
    const steps = stands ? pickLocomotion(0, 0, this.clip) : pickLocomotion(ahead, right, this.clip);
    this.clip = steps.anim;
    if (actor.canSidestep) return pickGuardStep(steps, Math.abs(right));
    // Whoever can dribble also knows better steps to the side
    actor.learnToDribble();
    return steps;
  }
}

/** How far the feet are off the ground right now. Highest at the hit. */
export function hopNow(w: Swing): number {
  if (w.hop === 0) return 0;
  const away = w.toHit > 0 ? w.toHit : w.followTotal - w.follow;
  return Math.max(0, w.hop - 0.5 * 9.81 * away * away);
}

/** How high a tossed ball is `clock` seconds into the serve. */
function tossHeight(clock: number, size: number): number {
  const t = Math.max(0, clock - TOSS_RELEASE_S);
  return size * (1.74 + 4.1 * t - 0.5 * 9.81 * t * t);
}

/** Where the tossed ball is in front of a server who stands at (x, z), once it has left the hand. */
export function tossAt(x: number, z: number, clock: number, size: number): { x: number; y: number; z: number } {
  // Straight up from the hand, drifting in front of the hitting shoulder
  const u = Math.max(0, Math.min(1, (clock - TOSS_RELEASE_S) / 0.4));
  return { x: x + 0.5 - 0.08 * u, y: tossHeight(clock, size), z: z - 0.14 + 0.38 * u };
}

/** Where the strings meet a tossed ball. */
export function serveContact(x: number, z: number, clock: number, size: number): { x: number; y: number; z: number } {
  const at = tossAt(x, z, clock, size);
  at.y = Math.max(2.05 * size, Math.min(FLOOR_Y + REACH_UP * size, at.y));
  return at;
}

/** How far into the serve stroke the player is while tossing. */
export function tossStroke(clock: number): number {
  return READY_TO_HIT.back * Math.min(1, clock / 0.55);
}
