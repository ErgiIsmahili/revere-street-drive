import { BOARD_BOUNCE, BOARD_CONTACT_GAP, solveBankShot } from './bankShot';
import type { HalfCourt } from './halfCourt';

/**
 * The basketball in the air. Two devices work out the same flight from the same throw, down to the last bounce off
 * the rim, so players only send each other the throw. That is why the ball moves in steps of a fixed length, and
 * why nothing here uses functions that browsers round differently, such as Math.hypot.
 *
 * Everything is measured from the middle of the rim: `out` toward the middle of the court, `side` along the
 * backboard, and `up`. No three.js here, so it runs in plain Node.
 */
export type V3 = [out: number, side: number, up: number];

/** The ball as it leaves the hand: where, and how fast in meters per second. */
export type Throw = {
  from: V3;
  v: V3;
};

export const BALL_RADIUS = 0.125;
export const RIM_RADIUS = 0.23;
/** Height of the rim over the court. */
export const RIM_HEIGHT = 3.05;
/** How far the backboard is behind the middle of the rim. */
export const BOARD_TO_RIM = 0.36;
export const BALL_GRAVITY = 11.4;
const RIM_TUBE = 0.018;
/** A lively double rim, as in every park: a miss hangs long enough for two people to fight over it. */
const RIM_BOUNCE = 0.72;
const BOARD = { above: 0.37, halfWidth: 0.94, halfHeight: 0.58 };
const FLOOR = BALL_RADIUS - RIM_HEIGHT;
const STEP = 1 / 240;
/** The longest a flight is followed. By then every ball lies still or is out. */
const LONGEST = 6;

/** What the ball touched, as advance() reports it. Add them up for several at once. */
export const TOUCH = { rim: 1, board: 2, floor: 4, net: 8 } as const;

export class BallFlight {
  public out: number;
  public side: number;
  public up: number;
  /** Seconds since it left the hand. */
  public t = 0;
  /** Everything it has touched so far. */
  public touched = 0;
  private vOut: number;
  private vSide: number;
  private vUp: number;
  /** Time that is too short for a step yet. */
  private rest = 0;

  constructor({ from, v }: Throw) {
    [this.out, this.side, this.up] = from;
    [this.vOut, this.vSide, this.vUp] = v;
  }

  public get scored(): boolean {
    return (this.touched & TOUCH.net) > 0;
  }

  public get falling(): boolean {
    return this.vUp < 0;
  }

  public speed(): V3 {
    return [this.vOut, this.vSide, this.vUp];
  }

  /** Where to draw the ball: also between two steps, so that it moves evenly. */
  public shown(into: V3): V3 {
    into[0] = this.out + this.vOut * this.rest;
    into[1] = this.side + this.vSide * this.rest;
    into[2] = Math.max(FLOOR, this.up + this.vUp * this.rest);
    return into;
  }

  /** Moves on by `dt` seconds. Returns what the ball touched meanwhile, see TOUCH. */
  public advance(dt: number): number {
    let touched = 0;
    for (this.rest += dt; this.rest >= STEP; this.rest -= STEP) touched |= this.step();
    return touched;
  }

  public step(): number {
    const upBefore = this.up;
    // Exact under steady gravity, so a perfect shot stays perfect
    this.out += this.vOut * STEP;
    this.side += this.vSide * STEP;
    this.up += this.vUp * STEP - 0.5 * BALL_GRAVITY * STEP * STEP;
    this.vUp -= BALL_GRAVITY * STEP;
    this.t += STEP;
    const touched = this.offBoard() | this.offRim() | this.throughNet(upBefore) | this.offFloor();
    this.touched |= touched;
    return touched;
  }

  private offBoard(): number {
    const ahead = this.out + BOARD_TO_RIM;
    if (Math.abs(ahead) >= BALL_RADIUS + 0.045) return 0;
    if (Math.abs(this.side) >= BOARD.halfWidth || Math.abs(this.up - BOARD.above) >= BOARD.halfHeight) return 0;
    const front = ahead >= 0;
    if (front ? this.vOut >= 0 : this.vOut <= 0) return 0;
    const contact = BALL_RADIUS + BOARD_CONTACT_GAP;
    this.out = (front ? contact : -contact) - BOARD_TO_RIM;
    this.vOut *= -BOARD_BOUNCE.normal * BOARD_BOUNCE.drag;
    this.vSide *= BOARD_BOUNCE.drag;
    this.vUp *= BOARD_BOUNCE.vertical;
    return TOUCH.board;
  }

  private offRim(): number {
    if (Math.abs(this.up) >= 0.22) return 0;
    const across = Math.sqrt(this.out * this.out + this.side * this.side);
    if (across >= RIM_RADIUS + BALL_RADIUS + 0.08) return 0;
    // The nearest point of the ring, and from there to the ball
    const nOut = this.out - (across > 0.001 ? this.out / across : 1) * RIM_RADIUS;
    const nSide = this.side - (across > 0.001 ? this.side / across : 0) * RIM_RADIUS;
    const apart = Math.sqrt(nOut * nOut + nSide * nSide + this.up * this.up);
    const contact = BALL_RADIUS + RIM_TUBE;
    if (apart >= contact || apart <= 0.0001) return 0;
    const uOut = nOut / apart;
    const uSide = nSide / apart;
    const uUp = this.up / apart;
    this.out += uOut * (contact - apart);
    this.side += uSide * (contact - apart);
    this.up += uUp * (contact - apart);
    const into = this.vOut * uOut + this.vSide * uSide + this.vUp * uUp;
    if (into >= 0) return 0;
    this.vOut -= (1 + RIM_BOUNCE) * into * uOut;
    this.vSide -= (1 + RIM_BOUNCE) * into * uSide;
    this.vUp -= (1 + RIM_BOUNCE) * into * uUp;
    return TOUCH.rim;
  }

  private throughNet(upBefore: number): number {
    if (this.scored || upBefore < -0.04 || this.up >= -0.04 || this.vUp >= 0) return 0;
    if (Math.sqrt(this.out * this.out + this.side * this.side) >= RIM_RADIUS - 0.015) return 0;
    // The net catches it and lets it drop
    this.vOut *= 0.28;
    this.vSide *= 0.28;
    this.vUp = Math.max(this.vUp, -2.9);
    return TOUCH.net;
  }

  private offFloor(): number {
    if (this.up > FLOOR) return 0;
    this.up = FLOOR;
    if (Math.abs(this.vUp) > 0.75) {
      this.vUp *= -0.68;
      this.vOut *= 0.85;
      this.vSide *= 0.85;
      return TOUCH.floor;
    }
    this.vUp = 0;
    this.vOut *= 1 - STEP * 2.4;
    this.vSide *= 1 - STEP * 2.4;
    return 0;
  }
}

/** What becomes of a throw if nobody touches the ball. All in seconds from the throw. */
export interface Fate {
  /** When it drops through the hoop, or null for a miss. */
  inAt: number | null;
  /** From when a missed ball is anybody's. */
  looseAt: number;
  /** When it leaves the court, or null. */
  outAt: number | null;
}

export function foresee(thrown: Throw, court: HalfCourt): Fate {
  const ball = new BallFlight(thrown);
  let looseAt: number | null = null;
  while (ball.t < LONGEST) {
    const touched = ball.step();
    if (ball.scored) return { inAt: ball.t, looseAt: ball.t, outAt: null };
    // Off the rim, the board or the floor, or an air ball on its way down
    if (touched || (ball.falling && ball.up < -0.3)) looseAt ??= ball.t;
    if (looseAt !== null && court.isOut(ball.out, ball.side)) return { inAt: null, looseAt, outAt: ball.t };
  }
  return { inAt: null, looseAt: looseAt ?? LONGEST, outAt: null };
}

/** Whether a throw goes in. That is settled once the ball is under the rim, long before it stops bouncing. */
export function goesIn(thrown: Throw): boolean {
  const ball = new BallFlight(thrown);
  while (ball.t < LONGEST && !(ball.falling && ball.up < -0.3)) {
    ball.step();
    if (ball.scored) return true;
  }
  return false;
}

/** The ball `t` seconds into a throw. */
export function flightAt(thrown: Throw, t: number): Throw {
  const ball = new BallFlight(thrown);
  while (ball.t < t && ball.t < LONGEST) ball.step();
  return { from: [ball.out, ball.side, ball.up], v: ball.speed() };
}

/** The speed that carries the ball from one point to another, through a highest point `apex` above the rim. */
export function lob(from: V3, to: V3, apex: number): V3 {
  const top = Math.max(apex, from[2] + 0.45, to[2] + 0.35);
  const up = Math.sqrt(2 * BALL_GRAVITY * (top - from[2]));
  const time = Math.max(0.32, up / BALL_GRAVITY + Math.sqrt((2 * (top - to[2])) / BALL_GRAVITY));
  return [(to[0] - from[0]) / time, (to[1] - from[1]) / time, up];
}

/** From here on it gets harder with every step away from the rim, and behind the line much more so (m). */
const FAR_M = 4.5;
const LINE_M = 7.2;

/** Half of the green on the meter for an open shot from this far. Behind the line it takes really good timing. */
export function greenFor(dist: number, deep: boolean, layup: boolean): number {
  if (layup) return 0.185;
  if (deep) return 0.0395 * Math.max(0.35, 1 - 0.2 * Math.max(0, dist - LINE_M - 0.3));
  return 0.13 - 0.044 * Math.min(1, Math.max(0, (dist - FAR_M) / (LINE_M - FAR_M)));
}

/** Chance that an open shot drops that was let go a little early or late. */
export const luckFor = (deep: boolean, layup: boolean): number => (layup ? 0.56 : deep ? 0.15 : 0.44);

export type Timing = 'green' | 'early' | 'late' | 'miss';

export function timingOf(err: number, green: number): Timing {
  const off = Math.abs(err);
  return off <= green ? 'green' : off > green * 2.15 ? 'miss' : err < 0 ? 'early' : 'late';
}

/** How a player let go of the ball. */
export interface Release {
  from: V3;
  /** Where the shooter's feet are. */
  out: number;
  side: number;
  timing: Timing;
  /** Let go after the middle of the green, which sends the ball long instead of short. */
  late: boolean;
  layup: boolean;
  fadeaway: boolean;
}

/** How high over the rim a shot from this far goes. */
export function apexOf(dist: number, layup: boolean, fadeaway = false): number {
  return layup ? 0.72 : (fadeaway ? 1.38 : 1.04) + Math.min(2.3, dist * 0.17);
}

/** Looks for a throw that does what was decided: a green one drops clean, the others by way of the rim or not at all. */
export function aimShot(r: Release, drops: boolean, random: () => number): Throw {
  const { from, layup } = r;
  const dist = Math.sqrt(r.out * r.out + r.side * r.side);
  const apex = apexOf(dist, layup, r.fadeaway);
  const to = (target: V3): Throw => ({ from, v: lob(from, target, apex) });
  if (r.timing === 'green') {
    // Kiss it off the glass when the angle allows, so that it drops straight in
    const facing = r.out / Math.max(0.1, dist);
    const bank =
      layup || (dist < 5.6 && facing > 0.42 && facing < 0.86 && r.late)
        ? solveBankShot({
            out: from[0],
            side: from[1],
            up: from[2],
            apex,
            boardToRim: BOARD_TO_RIM,
            ballRadius: BALL_RADIUS,
            gravity: BALL_GRAVITY,
          })
        : null;
    return sure(to(bank ? [BALL_RADIUS + BOARD_CONTACT_GAP - BOARD_TO_RIM, bank.side, bank.up] : [0, 0, 0.02]), from, apex);
  }
  const [near, far] = drops ? [0.03, 0.2] : r.timing === 'miss' ? [0.24, 0.42] : [0.13, 0.21];
  const wide = r.timing === 'miss' ? 0.34 : 0.16;
  // Most misses should be worth jumping for, but a bad one may also drop straight off the rim, or never get there
  const asksToHang = !drops && !(r.timing === 'miss' && random() < 0.22);
  let best: Throw | null = null;
  let longest = 0;
  for (let i = 0; i < 30; i++) {
    const depth = near + (far - near) * random();
    const thrown = to([r.late ? -depth : depth, (random() - 0.5) * wide, 0.05]);
    if (goesIn(thrown) !== drops) continue;
    if (!asksToHang) return thrown;
    const hang = hangOf(thrown);
    if (hang > HANGS_S) return thrown;
    if (!best || hang > longest) [best, longest] = [thrown, hang];
  }
  return best ?? (drops ? sure(to([0, 0, 0.02]), from, apex) : to([0.6, 0, 0]));
}

/**
 * The same throw if it goes in, or else one that does. From next to the rim or behind the board, the ball may only get
 * there higher up, or from around the front, where somebody who scoops it in reaches to.
 */
function sure(thrown: Throw, from: V3, apex: number): Throw {
  if (goesIn(thrown)) return thrown;
  const front: V3 = [Math.max(from[0], 0.42), Math.max(-0.4, Math.min(0.4, from[1])), from[2]];
  for (const hand of [from, front]) {
    for (const higher of [0, 0.3, 0.6, 1]) {
      const other = { from: hand, v: lob(hand, [0, 0, 0.02], apex + higher) };
      if (goesIn(other)) return other;
    }
  }
  return thrown;
}

/** A miss that takes at least this long from the rim until it is back at the height of the rim is a good one (s). */
const HANGS_S = 0.66;

/** Seconds from the first touch of the rim or the board until a missed ball has come down past the rim. */
function hangOf(thrown: Throw): number {
  const ball = new BallFlight(thrown);
  while (!ball.touched && ball.t < LONGEST) ball.step();
  const from = ball.t;
  while (!(ball.falling && ball.up < 0) && ball.t < LONGEST) ball.step();
  return ball.t - from;
}
