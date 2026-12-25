/**
 * How a tennis ball flies. A ball is worked out in full the moment it is hit: every free flight between two touches is
 * a formula, so it is the same at any frame rate. Two devices that start from the same numbers get exactly the same
 * ball, which is why Flight uses nothing but + - * / and square roots: those are the same in every browser.
 *
 * Meters and seconds, as seen by whoever hit the ball: they stand at -x and look toward +x, +z is to their right, and
 * y is the height above the base of the court. No three.js here, so it runs in plain Node.
 */

/** The painted lines, from the middle of the net. Every court in Revere is a regulation one (parksAndCourts.ts). */
export const BASELINE = 23.77 / 2;
export const DOUBLES_LINE = 10.97 / 2;
export const SINGLES_LINE = DOUBLES_LINE - 1.37;
export const SERVICE_LINE = 6.4;
/** Top of the court's surface. */
export const FLOOR_Y = 0.095;
/** A little bigger than a real one, to be easy to see. */
export const BALL_RADIUS = 0.068;

const NET_HEIGHT = 1.07;
/** Height of the ball's middle when it touches the ground. */
const GROUND = FLOOR_Y + BALL_RADIUS;
const GRAVITY = 9.85;
/** How much harder topspin pulls a ball down, for each unit of spin. */
const SPIN_PULL = 2.15;
/** A ball that has bounced and gets this far back is lost: that is where the fence is. */
const FENCE = 15.3;
const FENCE_HEIGHT = 3;
const MOST_LEGS = 16;
/** How fast somebody steps up to a ball that they take early (m/s). */
const STEP_UP = 6;
/** The hardest smash (m/s). */
const FASTEST = 27;
/** With this much backspin or more, a ball all but stops where it lands: a drop shot. */
const DIES = -1.8;

export type ShotStyle = 'topspin' | 'slice' | 'lob' | 'drop' | 'smash';

export interface Ball {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Positive for topspin, negative for slice. */
  spin: number;
}

export interface BallNow extends Ball {
  bounces: number;
}

export const newBall = (): BallNow => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, bounces: 0 });

const fallOf = (spin: number): number => GRAVITY + spin * SPIN_PULL;

/** Something the ball touches on its way. */
export interface Touch {
  at: number;
  what: 'net' | 'tape' | 'bounce';
  x: number;
  z: number;
  /** 1 for the first bounce, 0 for the net. */
  bounce: number;
  /** For the first bounce: inside the lines. Touching a line counts. */
  in: boolean;
}

/** How a ball ends when nobody gets to it. A let is a serve that touched the net and still landed in. */
type Ending = 'in' | 'out' | 'net' | 'let';

interface Leg extends BallNow {
  from: number;
  g: number;
}

/** One ball from the strings until it lies still. */
export class Flight {
  public readonly touches: Touch[] = [];
  public readonly ending: Ending;
  /** When it shows how it ends: at the net, at the bounce outside the lines, or at the second bounce. */
  public readonly endsAt: number;
  /** The other player can hit it from `openAt` until `closedAt`, which is 0 for a ball nobody may hit. */
  public readonly openAt: number;
  public readonly closedAt: number;
  private readonly secondBounceAt: number;
  private readonly legs: Leg[] = [];

  /** `serveTo` is 1 for a serve from the right side of the baseline and -1 from the left. 0 for any other shot. */
  constructor(
    public readonly start: Readonly<Ball>,
    public readonly serveTo: 0 | 1 | -1 = 0
  ) {
    let leg: Leg = { ...start, y: Math.max(GROUND, start.y), bounces: 0, from: 0, g: fallOf(start.spin) };
    let crossedAt = Infinity;
    let bouncedAt = Infinity;
    let tape = false;
    let ending: Ending | null = null;
    let endsAt = 0;
    const end = (how: Ending, at: number): void => {
      if (ending) return;
      ending = how;
      endsAt = at;
    };

    for (let i = 0; i < MOST_LEGS; i++) {
      this.legs.push(leg);
      const { x, y, z, vx, vy, vz, g, from, bounces } = leg;
      const landsIn = (vy + Math.sqrt(vy * vy + 2 * g * (y - GROUND))) / g;
      const next: Leg = { ...leg };
      const moveTo = (u: number): void => {
        next.from = from + u;
        next.x = x + vx * u;
        next.y = y + vy * u - 0.5 * g * u * u;
        next.z = z + vz * u;
        next.vy = vy - g * u;
      };

      const toNet = crossedAt === Infinity && x <= 0 && vx > 0 ? -x / vx : Infinity;
      if (toNet < landsIn) {
        moveTo(toNet);
        next.x = 0;
        crossedAt = next.from;
        if (Math.abs(next.z) < DOUBLES_LINE + 0.5 && next.y <= NET_HEIGHT + 0.08) {
          const stopped = next.y < NET_HEIGHT - 0.12;
          this.touches.push({ at: next.from, what: stopped ? 'net' : 'tape', x: 0, z: next.z, bounce: 0, in: false });
          if (stopped) {
            end('net', next.from);
            next.vx *= -0.18;
            next.vy = Math.min(0.4, next.vy * 0.2);
            next.vz *= 0.25;
          } else {
            tape = true;
            next.vx *= 0.76;
            next.vy = Math.max(1.2, next.vy + 0.8);
          }
        }
        leg = next;
        continue;
      }

      const toFence = bounces > 0 && vx > 0 && x < FENCE ? (FENCE - x) / vx : Infinity;
      if (toFence < landsIn) {
        moveTo(toFence);
        next.x = FENCE;
        end('in', next.from);
        if (next.y < FENCE_HEIGHT) {
          next.vx *= -0.15;
          next.vy *= 0.3;
          next.vz *= 0.4;
        }
        leg = next;
        continue;
      }

      moveTo(landsIn);
      next.y = GROUND;
      next.bounces = bounces + 1;
      if (next.bounces === 1) {
        bouncedAt = next.from;
        const ok = this.lands(next.x, next.z);
        if (!ok) end('out', next.from);
        else if (tape && serveTo !== 0) end('let', next.from);
        this.touches.push({ at: next.from, what: 'bounce', x: next.x, z: next.z, bounce: 1, in: ok });
      } else {
        end('in', next.from);
        this.touches.push({ at: next.from, what: 'bounce', x: next.x, z: next.z, bounce: next.bounces, in: false });
      }
      // Topspin kicks forward, slice skids. Once the point is over the ball loses its pace and comes to rest
      const spent = next.bounces > 1 || ending === 'net';
      const dies = next.spin <= DIES;
      next.vy = Math.abs(next.vy) * (dies ? 0.56 : next.spin < 0 ? 0.64 : 0.74);
      next.vx *= spent ? 0.68 : dies ? 0.42 : next.spin > 0 ? 1.03 : 0.92;
      next.vz *= spent ? 0.68 : 0.94;
      next.spin *= 0.55;
      next.g = fallOf(next.spin);
      leg = next;
      if (next.vy < 0.45 || i === MOST_LEGS - 2) {
        this.legs.push({ ...next, vx: 0, vy: 0, vz: 0, g: 0 });
        break;
      }
    }

    this.secondBounceAt = this.touches.find((touch) => touch.bounce === 2)?.at ?? Infinity;
    this.ending = ending ?? 'in';
    this.endsAt = endsAt;
    const playable = this.ending === 'in' || (this.ending === 'out' && serveTo === 0);
    this.closedAt = playable ? endsAt : 0;
    // A serve has to bounce first
    this.openAt = !playable ? Infinity : serveTo !== 0 ? bouncedAt : crossedAt;
  }

  private lands(x: number, z: number): boolean {
    if (x <= 0) return false;
    if (this.serveTo === 0) return x <= BASELINE + BALL_RADIUS && Math.abs(z) <= SINGLES_LINE + BALL_RADIUS;
    // The box across the net on the other side
    const across = -z * this.serveTo;
    return x <= SERVICE_LINE + BALL_RADIUS && across >= -BALL_RADIUS && across <= SINGLES_LINE + BALL_RADIUS;
  }

  /** The ball `t` seconds after it was hit. */
  public at(t: number, out: BallNow): BallNow {
    let i = this.legs.length - 1;
    while (i > 0 && this.legs[i].from > t) i--;
    const leg = this.legs[i];
    const u = Math.max(0, t - leg.from);
    out.x = leg.x + leg.vx * u;
    out.y = Math.max(GROUND, leg.y + leg.vy * u - 0.5 * leg.g * u * u);
    out.z = leg.z + leg.vz * u;
    out.vx = leg.vx;
    out.vy = leg.vy - leg.g * u;
    out.vz = leg.vz;
    out.spin = leg.spin;
    out.bounces = leg.bounces;
    return out;
  }

  /** When the ball gets to `x` on the other side of the net. */
  private passes(x: number): number {
    const { legs } = this;
    for (let i = 0; i < legs.length; i++) {
      const { from, x: start, vx } = legs[i];
      const t = vx > 0 ? from + Math.max(0, x - start) / vx : Infinity;
      if (i === legs.length - 1 || t < legs[i + 1].from) return t;
    }
    return Infinity;
  }

  /**
   * When a player whose strings come through at `x` meets the ball, in seconds after it was hit, or null if they cannot.
   * Looks at most `most` seconds ahead of `from`, and stops just before the ball gets away. A ball that would pass
   * higher than `reach` is taken a few steps earlier, while it is still rising, or once it comes down again.
   */
  public meet(from: number, x: number, most: number, reach: number): number | null {
    const step = 1 / 120;
    const gone = this.ending === 'in' ? this.closedAt : Infinity;
    if (!(from < gone)) return null;
    const until = Math.min(from + most, gone - step);
    // Nothing to look for before the ball gets there, or comes down for the second time
    let t = from + step * Math.max(0, Math.floor((Math.min(until, this.passes(x), this.secondBounceAt - 0.15) - from) / step));
    for (; t < until; t += step) {
      const now = this.at(t, _meet);
      // A ball that has just bounced may come a little closer, so it can rise off the ankles first
      const wait = now.x < x || (now.y < 0.75 && now.vy > 0 && now.x - x < 0.55);
      if (!wait) break;
      // On its way down for the second time and already at the ankles: take it now
      if (now.bounces > 0 && now.vy < 0 && now.y + now.vy * step < 0.32) break;
    }
    const soonest = Math.min(from + 0.05, Math.max(from, gone - 0.004));
    t = Math.max(t, soonest);
    if (this.at(t, _meet).y <= reach) return t;
    for (let early = t; early >= soonest; early -= step) {
      if (this.at(early, _meet).y <= reach) return x - _meet.x < STEP_UP * (early - from) + 0.3 ? early : null;
    }
    for (let late = t; late < until && this.at(late, _meet).x < x + 1.2; late += step) if (_meet.y <= reach) return late;
    return null;
  }
}

const _meet = newBall();

/** Where and when a ball comes down if the net were not there. `t` counts from the ball given. */
export function landing(ball: Ball): { x: number; z: number; t: number } {
  const g = Math.max(2, fallOf(ball.spin));
  const t = (ball.vy + Math.sqrt(Math.max(0, ball.vy * ball.vy + 2 * g * Math.max(0, ball.y - GROUND)))) / g;
  return { x: ball.x + ball.vx * t, z: ball.z + ball.vz * t, t };
}

/** The longer a rally lasts, the faster the balls get, or two good players would never finish. */
export const hurryIn = (rally: number): number => 1 + Math.min(0.4, 0.035 * Math.max(0, rally - 5));

/**
 * Hits a ball that is at (x, y, z) so that it comes down at (toX, toZ). `power` is 0 to 1 or a bit above, and between
 * the two a ball from baseline to baseline takes twice as long: time that the other player has to get there. `hurry`
 * makes the ball so many times faster.
 */
export function aimBall(
  from: { x: number; y: number; z: number },
  toX: number,
  toZ: number,
  style: ShotStyle,
  power: number,
  { serve = false, hurry = 1 } = {}
): Ball {
  const { x, y, z } = from;
  const dist = Math.hypot(toX - x, toZ - z);
  // Some 30% slower than in real life, so that a rally can be read
  let speed = (serve ? 12.2 + power * 6.6 : 8.2 + power * 9) * hurry;
  let spin = 1.15 + Math.min(1, power) * 1.05; // dips onto the court
  if (style === 'slice') {
    speed *= 0.8;
    spin = -(0.95 + Math.min(1, power) * 0.55); // floats, and stays low after the bounce
  } else if (style === 'drop') {
    speed = 9.5;
    spin = -2;
  } else if (style === 'smash') {
    speed = 17 + power * 5;
    spin = 0.8;
  } else if (style === 'lob') {
    speed = Math.max(7.2, dist * 0.56);
    spin = 0.3;
  }
  // No faster than the other device believes, see BALL_LIMITS in tennisMatch.ts
  speed = Math.min(FASTEST, speed);
  const g = fallOf(spin);
  let time = Math.max(style === 'smash' ? 0.3 : 0.55, dist / Math.max(6.2, speed));
  const riseFor = (t: number): number => (GROUND - y + 0.5 * g * t * t) / t;
  let vy = riseFor(time);
  if (style === 'lob' && vy < 8.6) {
    // High enough to get over somebody at the net, also from close by
    vy = 8.6;
    time = (vy + Math.sqrt(vy * vy + 2 * g * Math.max(0, y - GROUND))) / g;
  }

  // A shot that would catch the net gets more air under it, and still lands where it was aimed
  if (!serve && style !== 'lob') {
    const share = Math.abs(x) / Math.max(1, Math.abs(toX - x));
    const overNet = (): number => y + vy * share * time - 0.5 * g * (share * time) ** 2;
    while (overNet() < NET_HEIGHT + 0.26 && time < 2.2) {
      time += 0.02;
      vy = riseFor(time);
    }
  }
  return { x, y, z, vx: (toX - x) / time, vy, vz: (toZ - z) / time, spin };
}

/** Turns a good shot into a miss: into the net, long, or wide. `roll` and `much` are 0 to 1. */
export function spoilBall(ball: Ball, roll: number, much: number): Ball {
  // Rushed, stretched players miss into the net or wide more than they hit long
  if (roll < 0.45) {
    const t = Math.max(0.1, -ball.x / Math.max(1, ball.vx));
    return { ...ball, vy: (0.45 + much * 0.4 - ball.y + 0.5 * fallOf(ball.spin) * t * t) / t };
  }
  const { z, t } = landing(ball);
  if (roll < 0.75) return { ...ball, vx: (BASELINE + 0.35 + much * 1.1 - ball.x) / t };
  const side = z >= 0 ? 1 : -1;
  return { ...ball, vz: (side * (SINGLES_LINE + 0.3 + much * 0.8) - ball.z) / t };
}
