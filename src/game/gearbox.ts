import type { Engine, Gears, Motor } from './engines';

/** What the engine does right now. */
export interface Revs {
  rpm: number;
  /** How hard it works, 0 to 1. */
  load: number;
  /** 0 in neutral, -1 in reverse. */
  gear: number;
}

const MPH = 2.23694;
/** Above this in between, below that at rest (m/s). */
const ROLLS = 0.9;
/** Seconds a gear stays in before the next one. */
const SETTLED = 0.4;

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Picks the gears and works out the revs from how fast a vehicle goes and how far the pedal is down. */
export class Gearbox {
  public readonly now: Revs = { rpm: 0, load: 0, gear: 0 };
  private engine: Gears | null = null;
  private last = 0;
  private push = 0;
  /** The pedal, but slower on the way up: a foot that just came off is not a quiet drive yet. */
  private meant = 0;
  private since = 0;
  private shifting = 0;
  private from = 0;
  private blip = 0;

  /**
   * `speed` in m/s, negative backward. `pedal` is 0 to 1, or null when only the speed is known, as in a friend's
   * car: then it is told by how the speed changes. `spin` is whether the rear wheels slide.
   */
  public update(dt: number, engine: Engine | Motor, speed: number, pedal: number | null, spin = false): Revs {
    const { now } = this;
    if (engine !== this.engine) {
      this.engine = engine;
      this.last = speed;
      this.shifting = this.blip = this.push = this.meant = 0;
      now.rpm = engine.idle;
      now.gear = 0;
    }
    if (dt <= 0) return now;
    const fast = Math.abs(speed);
    const mph = fast * MPH;
    const pull = ((speed - this.last) / dt) * Math.sign(speed || 1);
    this.last = speed;
    // The speed comes in steps, at least a friend's
    if (Math.abs(pull) < 60) this.push += (pull - this.push) * (1 - Math.exp(-9 * dt));
    const foot = pedal ?? (fast < ROLLS ? 0 : this.push > 0.4 ? clamp(0.3 + this.push / 5, 0, 1) : this.push < -1 ? 0 : 0.2);

    this.meant = foot > this.meant ? foot : this.meant + (foot - this.meant) * (1 - Math.exp(-2 * dt));
    this.since += dt;
    this.shifting = Math.max(0, this.shifting - dt);
    this.blip = Math.max(0, this.blip - dt);
    this.pick(engine, speed, mph, foot);

    // It works less when something holds the car back, such as a bend ahead
    const works = foot * clamp(0.72 + this.push * 0.09, 0.2, 1);
    const load = this.shifting > 0 && now.gear > 0 ? this.blip > 0 ? 0.55 : works * engine.glide : works;
    now.load += (load - now.load) * (1 - Math.exp(-(load > now.load ? 16 : 26) * dt));

    now.rpm = this.turning(engine, mph, foot, spin, dt);
    return now;
  }

  private pick({ gears, redline, idle, revs, shift, blips }: Gears, speed: number, mph: number, foot: number): void {
    const { now } = this;
    if (Math.abs(speed) < ROLLS) {
      now.gear = foot > 0.05 ? 1 : 0;
      return;
    }
    if (speed < 0) {
      now.gear = -1;
      return;
    }
    if (now.gear < 1) now.gear = this.gearFor(mph, gears, redline * 0.7, redline);
    if (this.shifting > 0) return;
    const at = (gear: number): number => (mph / gears[gear - 1]) * redline;
    const rpm = at(now.gear);
    // Late with the foot down, early on a quiet drive, and not at all while it slows down
    const eager = idle * 2.4 + (redline * revs - idle * 2.4) * clamp(this.meant * 1.25 - 0.12, 0, 1) ** 1.4;
    const lifting = this.meant > 0.3 && foot < this.meant - 0.1;
    const up = this.push < -0.8 || lifting ? redline * 1.005 : eager;
    // Down when it gets too slow for the gear, or for a sudden push. Sporty ones stay up in the revs while they slow down
    const least = foot < 0.05 && blips && this.push < -0.5 ? Math.max(idle * 1.7, redline * 0.36) : idle * 1.6;
    // Not into a gear that it would have to leave again at once
    if (rpm > up && now.gear < gears.length && (rpm > redline || (this.since > SETTLED && at(now.gear + 1) > least * 1.06))) {
      this.go(now.gear + 1, shift, false);
    } else if (now.gear > 1 && this.since > SETTLED) {
      const lower = at(now.gear - 1);
      if (rpm < least && lower < redline * 0.85) this.go(now.gear - 1, shift, blips && foot < 0.05);
      else if (foot > 0.75 && rpm < redline * revs * 0.43 && lower < redline * revs * 0.82) this.go(this.gearFor(mph, gears, redline * revs * 0.82, redline), shift, blips);
    }
  }

  /** The lowest gear that stays below `most` rpm. */
  private gearFor(mph: number, gears: readonly number[], most: number, redline: number): number {
    const i = gears.findIndex((top) => (mph / top) * redline < most);
    return i < 0 ? gears.length : i + 1;
  }

  private go(gear: number, seconds: number, blip: boolean): void {
    this.now.gear = gear;
    this.from = this.now.rpm;
    this.shifting = seconds;
    this.blip = blip ? seconds : 0;
    this.since = 0;
  }

  private turning(engine: Engine | Motor, mph: number, foot: number, spin: boolean, dt: number): number {
    const { gears, redline, idle, revs, shift } = engine;
    const { now } = this;
    const top = now.gear > 0 ? gears[now.gear - 1] : gears[0] * 0.8;
    let wheels = now.gear === 0 ? 0 : (mph / top) * redline;
    if (spin && foot > 0.3) wheels *= 1.14;
    // The clutch slips until the car catches up with it. A motor turns with the wheels
    const slip = now.gear === 0 || 'electric' in engine ? idle : idle + (Math.min(redline * revs * 0.43, 3600) - idle) * foot;
    const goal = Math.min(redline * 1.01, Math.max(wheels, now.gear === 1 || now.gear === -1 ? slip : idle));
    if (this.shifting > 0) {
      const part = 1 - this.shifting / shift;
      return this.from + (goal - this.from) * part * part * (3 - 2 * part);
    }
    const swift = goal > now.rpm ? 13 : now.gear === 0 ? 4 : 11;
    return now.rpm + (goal - now.rpm) * (1 - Math.exp(-swift * dt));
  }
}
