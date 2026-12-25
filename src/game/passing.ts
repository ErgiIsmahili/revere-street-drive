/**
 * Getting past slower cars, for the autopilot in a hurry: over to the faster lane where a street has several, and on
 * a street with one lane each way through the lane of those who come the other way, if it stays free for long enough.
 *
 * Plain math (no three.js), so it can be checked outside the browser:
 *   npm run verify:autopilot
 */

/** Another car, seen from ours along the line we drive on. */
export interface Seen {
  /** Which car it is. */
  car: object;
  /** Meters from the middle of our car to the middle of it, along the line. Negative = behind. */
  ahead: number;
  /** How far right of the line it is (m). */
  side: number;
  /** How fast it goes our way (m/s). Negative = it comes toward us. */
  along: number;
  /** How fast it moves to the right, such as when it changes lanes (m/s). */
  across: number;
  /** Half of what it takes up along the line, and across it (m). */
  long: number;
  wide: number;
}

/** What the street ahead allows. Everything is measured from the line. */
export interface Street {
  /** The lanes that go our way, from left to right. The line is one of them. */
  lanes: number[];
  /** Meters until the car has to be back on the line, for a turn or because the lanes end. */
  runway: number;
  /** How far one can see (m). */
  sight: number;
  /** Meters for which the oncoming lane may be used, 0 = not at all, and how far left there is room for a car. */
  oncoming: number;
  mostLeft: number;
}

/** Half our own length and width (m). */
const LONG = 2.4;
const WIDE = 0.95;
/** The room it leaves beside a car it passes (m). The game takes the player's car for a circle, wider than it is. */
const BESIDE = 0.8;
/** Two cars side by side closer than this are in the same lane (m). */
const SAME_LANE = 0.55;
/** How much faster the other lane has to be (m/s). */
const WORTH = 2;
/** The most cars it passes in one go through the oncoming lane, and how long that may take (s). */
const MOST_CARS = 3;
const MOST_TIME = 9;
/** Braking it plans with to fit in behind the next car after passing somebody (m/s²), and the room it keeps to it (m). */
const FIT_IN = 4.8;
const KEEP = 5;
/** How fast others come the other way, at most (m/s). */
const OTHERS = 13;
/** Seconds to spare before somebody comes the other way, and until it is far enough over to speed up. */
const SPARE = 1.2;
const SWING_OUT = 0.6;
/** As slow as it gets on its way back in (m/s). */
const CREEP = 2.8;
/** How fast it moves over, and how quickly it starts and stops doing so (m/s, m/s²). */
const SWING = 3.7;
const EASE = 9;

export class Passing {
  /** How far right of the line the car is meant to be right now, and where that is going (m). */
  public shift = 0;
  public target = 0;
  /** It is in the oncoming lane, or on the way there or back. */
  public over = false;
  /** It has to let somebody go first before it can move back: drive no faster than this (m/s). */
  public noFaster = Infinity;

  private drift = 0;
  private wait = 0;
  /** The cars it is passing through the oncoming lane. */
  private readonly past: object[] = [];
  private fallBack = false;
  /** Seconds until it is past them. */
  private doneIn = 0;

  public reset(): void {
    this.shift = this.target = this.drift = this.wait = 0;
    this.over = this.fallBack = false;
    this.noFaster = Infinity;
    this.past.length = 0;
  }

  /** Where it will be in a while, seen from the side (m). */
  public shiftIn(seconds: number): number {
    // On the way past somebody it will be back in its lane before long
    const out = this.over && !this.fallBack ? Math.min(seconds, this.doneIn) : seconds;
    const there = this.toward(this.shift, this.target, out - 0.25);
    return out < seconds ? this.toward(there, 0, seconds - out) : there;
  }

  private toward(from: number, to: number, seconds: number): number {
    const most = Math.max(0, seconds) * SWING * 0.8;
    return from + Math.max(-most, Math.min(most, to - from));
  }

  /**
   * Call every frame. `v` is how fast it goes, `top` how fast it would like to, `accel` how quickly it gets there.
   * `eager` = the player wants to get past people. Otherwise it goes back to the line.
   */
  public update(dt: number, v: number, top: number, accel: number, cars: readonly Seen[], count: number, street: Street, eager: boolean): void {
    this.noFaster = Infinity;
    if (this.over) this.finish(v, top, accel, cars, count);
    else if ((this.wait -= dt) <= 0) {
      this.wait = 0.12;
      this.choose(v, top, accel, cars, count, street, eager);
    }
    if (!this.over && this.target !== 0 && street.runway < v * 2.6 + 18) this.squeezeIn(cars, count, street);
    // Over to the side like a person would: not at all while standing, and with a soft start and end
    const rate = Math.min(SWING, v * 0.24);
    const want = Math.max(-rate, Math.min(rate, (this.target - this.shift) * 2.4));
    this.drift += Math.max(-EASE * dt, Math.min(EASE * dt, want - this.drift));
    this.shift += this.drift * dt;
    if (this.target === 0 && Math.abs(this.shift) < 0.04 && Math.abs(this.drift) < 0.1) this.shift = this.drift = 0;
  }

  private inLane(c: Seen, lane: number): boolean {
    return Math.abs(c.side - lane) < c.wide + WIDE + SAME_LANE;
  }

  /** How fast one gets on in a lane over the next few seconds. */
  private flow(lane: number, top: number, cars: readonly Seen[], count: number): number {
    let best = top;
    for (let i = 0; i < count; i++) {
      const c = cars[i];
      if (c.ahead < 0 || !this.inLane(c, lane)) continue;
      // Some halves of a divided street lie so close that the other one's cars are in our left lane
      if (c.along < -1) return -Infinity;
      best = Math.min(best, Math.max(0, c.along) + Math.max(0, c.ahead - c.long - LONG - 4) / 3.5);
    }
    return best;
  }

  /** Whether there is room to move over to a lane without cutting anybody off. */
  private isFree(lane: number, v: number, cars: readonly Seen[], count: number): boolean {
    for (let i = 0; i < count; i++) {
      const c = cars[i];
      if (!this.inLane(c, lane)) continue;
      const gap = Math.abs(c.ahead) - c.long - LONG;
      const closing = Math.max(0, c.ahead < 0 ? c.along - v : v - c.along);
      if (gap < (c.ahead < 0 ? 2.2 + closing * 1.8 : 2.5 + (closing * closing) / (2 * FIT_IN) + closing * 0.3)) return false;
    }
    return true;
  }

  private choose(v: number, top: number, accel: number, cars: readonly Seen[], count: number, street: Street, eager: boolean): void {
    const { lanes, runway } = street;
    if (v < 1.5) return;
    let at = 0;
    for (let i = 1; i < lanes.length; i++) if (Math.abs(lanes[i] - this.target) < Math.abs(lanes[at] - this.target)) at = i;
    // The lanes may lie a little differently on the next stretch
    if (this.target !== 0) this.target = lanes[at];
    const line = lanes.indexOf(0);
    const wrong = this.target !== 0 && this.flow(this.target, top, cars, count) === -Infinity;
    if (!eager || wrong || runway < v * 3.4 + 25) {
      // Back toward the line, a lane at a time
      if (at === line || line < 0) this.target = 0;
      else if (Math.abs(this.shift - this.target) < 0.8 && this.isFree(lanes[at + Math.sign(line - at)], v, cars, count)) this.target = lanes[at + Math.sign(line - at)];
      return;
    }
    if (Math.abs(this.shift - this.target) > 0.8) return; // one thing at a time
    const now = this.flow(this.target, top, cars, count);
    let best = -1;
    let most = now + WORTH;
    for (const i of [at - 1, at + 1]) {
      if (i < 0 || i >= lanes.length) continue;
      const flow = this.flow(lanes[i], top, cars, count) + (lanes[i] === 0 ? 0.5 : 0);
      if (flow <= most || !this.isFree(lanes[i], v, cars, count)) continue;
      [best, most] = [i, flow];
    }
    if (best >= 0) {
      this.target = lanes[best];
      this.wait = 0.8;
    } else if (lanes.length === 1 && now < top - 3) this.goOver(v, top, accel, cars, count, street);
  }

  /** Meters and seconds it takes to get `room` meters ahead of cars that drive at `theirs`, and how fast it goes then. Null if it takes too long. */
  private toPass(room: number, theirs: number, v: number, top: number, accel: number, wait = 0): { t: number; d: number; v: number } | null {
    let d = 0;
    for (let t = 0; t < MOST_TIME; t += 0.2) {
      if (d >= room + theirs * t) return { t, d, v };
      if (t >= wait) v = Math.min(top, v + accel * (1 - Math.min(0.55, v / 60)) * 0.2);
      d += v * 0.2;
    }
    return null;
  }

  /** Pulls out into the oncoming lane, if everything is clear for as long as that takes. */
  private goOver(v: number, top: number, accel: number, cars: readonly Seen[], count: number, street: Street): void {
    if (street.oncoming < 40) return;
    const mine = [];
    for (let i = 0; i < count; i++) if (cars[i].ahead > 0 && this.inLane(cars[i], 0)) mine.push(cars[i]);
    mine.sort((a, b) => a.ahead - b.ahead);
    const first = mine[0];
    // Not somebody who is just pulling out, or about to turn off
    if (!first || first.along < 2.5 || Math.abs(first.across) > 0.7 || Math.abs(first.side) > 1.2 || first.ahead - first.long - LONG > 8 + v * 1.1) return;
    // The one in front, and those further on who leave no room to slow down again in between
    let n = 0;
    let theirs = 0;
    let side = Infinity;
    let pass: ReturnType<Passing['toPass']>;
    for (;;) {
      const last = mine[n++];
      theirs = Math.max(theirs, last.along);
      side = Math.min(side, last.side - last.wide);
      if (n > MOST_CARS || theirs > top - 4) return;
      pass = this.toPass(last.ahead + last.long + LONG + 5, theirs, v, top, accel, SWING_OUT);
      if (!pass) return;
      const next = mine[n];
      if (!next || next.ahead - next.long - LONG + next.along * pass.t - pass.d > KEEP + Math.max(0, pass.v - next.along) ** 2 / (2 * FIT_IN)) break;
    }
    side -= WIDE + BESIDE;
    if (side < street.mostLeft || pass.d + 14 > street.oncoming) return;
    // Somebody may come from where one cannot see yet
    if (street.sight - OTHERS * (pass.t + SPARE) < pass.d + LONG + 6) return;
    for (let i = 0; i < count; i++) {
      const c = cars[i];
      if (c.ahead < -LONG - c.long || Math.abs(c.side - side) > c.wide + WIDE + 0.6 || mine.includes(c)) continue;
      // One who has just set off gets faster
      const comes = c.along < -1 ? Math.max(OTHERS, -c.along) : 0;
      if (c.ahead - c.long - comes * (pass.t + SPARE) < pass.d + LONG + 6) return;
    }
    this.over = true;
    this.fallBack = false;
    this.doneIn = pass.t;
    this.target = side;
    this.past.length = 0;
    for (let i = 0; i < n; i++) this.past.push(mine[i].car);
  }

  /** On the way past somebody in the oncoming lane: back in once past, or back behind them if somebody comes after all. */
  private finish(v: number, top: number, accel: number, cars: readonly Seen[], count: number): void {
    let far = -Infinity;
    let theirs = 0;
    let beside = false;
    let slowest = Infinity;
    for (let i = 0; i < count; i++) {
      const c = cars[i];
      if (!this.past.includes(c.car)) {
        // Slow down in time for whoever drives in front of them
        const gap = c.ahead - c.long - LONG - KEEP;
        if (c.ahead > 0 && c.along > -1 && this.inLane(c, 0)) this.noFaster = Math.min(this.noFaster, Math.max(0, c.along) + Math.sqrt(2 * FIT_IN * Math.max(0, gap)));
        continue;
      }
      const clear = c.ahead + c.long + LONG;
      if (clear < -3.2) continue;
      far = Math.max(far, clear);
      theirs = Math.max(theirs, c.along);
      slowest = Math.min(slowest, Math.max(0, c.along));
      // Room to fall in behind it, as fast as we are?
      const gap = c.ahead - c.long - LONG;
      const closing = Math.max(0, v - Math.max(0, c.along));
      if (c.ahead > -1.5 && gap < 1.4 + (closing * closing) / 13) beside = true;
    }
    if (far === -Infinity || (this.fallBack && !beside)) {
      this.target = 0;
      this.noFaster = Math.max(CREEP, this.noFaster);
      if (Math.abs(this.shift) < 0.7) this.over = this.fallBack = false;
      return;
    }
    if (!this.fallBack) {
      const left = this.toPass(far + 3.2, theirs, v, top, accel);
      this.doneIn = left?.t ?? Infinity;
      for (let i = 0; i < count && !this.fallBack; i++) {
        const c = cars[i];
        if (c.ahead < 0 || this.past.includes(c.car) || Math.abs(c.side - this.target) > c.wide + WIDE + 0.5) continue;
        const meet = (c.ahead - c.long - LONG) / Math.max(1, v - c.along);
        // When it is nearly past, going on is quicker than dropping back
        if (!left || meet < left.t + 0.3) this.fallBack = !left || left.t > 1.8;
      }
    }
    if (this.fallBack) this.noFaster = Math.min(this.noFaster, beside ? slowest - 5 : slowest);
    // Never come to a stop beside somebody: they may be waiting for us
    this.noFaster = Math.max(CREEP, this.noFaster);
  }

  /** Running out of street in the wrong lane: slow down until there is a gap. */
  private squeezeIn(cars: readonly Seen[], count: number, street: Street): void {
    const room = street.runway - 14;
    this.noFaster = Math.sqrt(16 + 9 * Math.max(0, room));
    for (let i = 0; i < count; i++) {
      const c = cars[i];
      if (!this.inLane(c, 0) || Math.abs(c.ahead) > c.long + LONG + 3) continue;
      this.noFaster = Math.min(this.noFaster, Math.max(2, c.along - (c.ahead > -1 ? 3 : -3)));
    }
  }
}
