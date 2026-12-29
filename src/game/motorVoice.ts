import type { Told } from './engineVoice';
import type { Motor } from './engines';

const TAU = Math.PI * 2;
/** Each motor turns a hair faster or slower than the next, as wheels do in a bend. Together they shimmer instead of beeping. */
const MOTORS = [1, 1.0061, 0.9948, 1.0113];
/** The notes of a motor: how often a turn, and how loud. The low ones carry it: what is high in an electric car is what gets on people's nerves. */
const NOTES: readonly (readonly [turns: number, loud: number])[] = [[1, 0.5], [2, 1], [3, 0.62], [4, 0.24], [6, 0.085], [8, 0.03]];

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/**
 * The sound of an electric car: a hum that rises with the speed and leans in with the foot, air around it, and next to nothing at
 * rest. It has no starter, no gears and no pops. Plain math, so that it runs on the sound thread and in a test, like EngineVoice.
 */
export class MotorVoice {
  /** Falls to 0 once nothing is left to hear. */
  public level = 0;
  private alive = false;
  private told: Told = { rpm: 0, load: 0, nitro: false };
  private rpm = 0;
  private load = 0;
  private nitro = 0;
  /** Seconds since it was switched on. */
  private awake = 99;
  private readonly turns: number[];
  // The rush of air: noise through two filters, and a deeper one for the shove at the start
  private low = 0;
  private band = 0;
  private deep = 0;
  private seed = 0x51f3a7;

  constructor(private readonly motor: Motor, private readonly rate: number) {
    this.turns = MOTORS.slice(0, motor.motors).map((_, i) => i * 0.27);
  }

  public tell(told: Told): void {
    this.told = told;
  }

  /** `wake` is whether somebody just switched it on. */
  public start(wake: boolean): void {
    if (this.alive) return;
    this.alive = true;
    this.awake = wake ? 0 : 99;
  }

  public stop(): void {
    this.alive = false;
  }

  /** Fills both sides with the next stretch of sound. */
  public fill(left: Float32Array, right: Float32Array): void {
    const n = left.length;
    if (!this.alive && this.level < 1e-4) {
      left.fill(0);
      right.fill(0);
      return;
    }
    const { motor, rate, told, turns } = this;
    const second = n / rate;
    this.awake += second;
    this.load += (Math.max(told.load, told.nitro ? 1 : 0) - this.load) * (1 - Math.exp(-second * 14));
    this.nitro += ((told.nitro ? 1 : 0) - this.nitro) * (1 - Math.exp(-second * 5));
    // Switched on, it hums up and settles
    const hello = this.awake < 1.2 ? Math.sin((Math.PI * this.awake) / 1.2) ** 2 : 0;
    const goal = Math.max(told.rpm, motor.idle) + hello * 5200;
    const near = 1 - Math.exp(-1 / (0.03 * rate));
    const fast = Math.min(1, this.rpm / motor.redline);
    const { load, nitro } = this;
    // Off the pedal it slows the car down by itself, and that hums too
    const works = 0.3 + 0.7 * load;
    const hum = (0.02 + 0.2 * hello + 0.92 * fast ** 0.45 * works) * (1 - 0.3 * fast) * (1 + 0.25 * nitro);
    // The faster it turns, the less there is of the high notes
    const notes = NOTES.map(([turn, loud], i) => [turn, loud * (i < 2 ? 1 : (1 - 0.55 * fast) * mix(0.5, 1, load))] as const);
    const wide = (TAU * (240 + 900 * fast + 500 * nitro)) / rate;
    const air = 0.1 * fast * (0.35 + 0.65 * load) + 0.3 * nitro;
    const shove = 0.9 * load * (1 - fast) ** 3 + 0.8 * nitro;
    const deeper = 1 - Math.exp((-TAU * 85) / rate);
    const swell = 1 - Math.exp(-1 / ((this.alive ? 0.05 : 0.12) * rate));
    const aim = this.alive ? 1 : 0;
    const gain = motor.loud * 0.2;
    const each = 2 / Math.sqrt(turns.length); // two are not half as loud as four
    for (let i = 0; i < n; i++) {
      this.level += (aim - this.level) * swell;
      this.rpm += (goal - this.rpm) * near;
      const step = this.rpm / (60 * rate);
      const noise = this.chance() * 2 - 1;
      let [l, r] = [0, 0];
      for (let m = 0; m < turns.length; m++) {
        turns[m] = (turns[m] + step * MOTORS[m]) % 1;
        let note = 0;
        for (const [turn, loud] of notes) note += Math.sin(turns[m] * turn * TAU + m) * loud;
        // Left and right in turns: with four, one at each corner of the car
        l += note * (m % 2 ? 0.34 : 0.66);
        r += note * (m % 2 ? 0.66 : 0.34);
      }
      this.low += wide * this.band;
      this.band += wide * (noise - this.low - 1.3 * this.band);
      this.deep += (noise - this.deep) * deeper;
      const rush = this.low * air * 1.6 + this.deep * shove * 0.5;
      left[i] = Math.tanh((l * 0.5 * each * hum + rush) * gain * this.level * 2);
      right[i] = Math.tanh((r * 0.5 * each * hum + rush) * gain * this.level * 2);
    }
  }

  /** 0 to 1. */
  private chance(): number {
    this.seed ^= this.seed << 13;
    this.seed ^= this.seed >>> 17;
    this.seed ^= this.seed << 5;
    return (this.seed >>> 0) / 4294967296;
  }
}
