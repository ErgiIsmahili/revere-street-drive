import { CRASH_CLIPS, CRASH_RATE, type ClipName } from '../data/crashClips';
import { type Dice, type Ears, Sieve, type Voice, clamp, leftOf, mix, rightOf } from './soundParts';

/** What can be run into: a car, a wooden or a stone wall, a fence, a guardrail. */
export type Solid = 'car' | 'wood' | 'brick' | 'fence' | 'rail';
export type Ride = 'car' | 'motorcycle' | 'bicycle';

export interface Hit {
  what: Solid;
  ride: Ride;
  /** From 0, a nudge, to 1, as hard as it gets. */
  hard: number;
  /** From the left, -1, to the right, 1. */
  pan: number;
}

export interface Scrape {
  what: Solid;
  ride: Ride;
  /** How fast it slides along, 0 to 1. */
  fast: number;
  pan: number;
}

/** How hard it has to be for the recordings of a hit, and of a hard hit. */
const HARDER = [0.26, 0.6] as const;

/** One recording that is part of a crash. */
interface Part {
  name: ClipName;
  /** After a nudge and at full tilt. */
  loud: readonly [number, number];
  /** Only heard from this hardness on, or up to that. */
  from?: number;
  to?: number;
  /** How far it is moved up or down in pitch. */
  pitch?: number;
  /** When it comes, after the blow (s). */
  after?: readonly [number, number];
  /** It gets quieter from there on, to a third after about this long (s). */
  sinks?: number;
}

/** What was hit answers first, then the car folds, and what has come off it lands on the road. */
const ON: Record<Solid, readonly Part[]> = {
  car: [
    { name: 'metal', loud: [0.9, 0.9] },
    { name: 'whole', loud: [0, 0.75], from: 0.7 },
  ],
  wood: [{ name: 'wood', loud: [0.9, 1.1] }],
  brick: [{ name: 'stone', loud: [1, 1.1] }],
  fence: [
    { name: 'sheet', loud: [0.4, 0.75], pitch: 0.92 },
    { name: 'wood', loud: [0.4, 0.5] },
  ],
  rail: [
    { name: 'metal', loud: [0.9, 0.9], pitch: 0.93 },
    { name: 'sheet', loud: [0.15, 0.35], pitch: 0.8 },
  ],
};
const BY: Record<Ride, readonly Part[]> = {
  car: [
    { name: 'loose', loud: [0.55, 0.35], to: 0.5, after: [0, 0.02] },
    { name: 'crumple', loud: [0.15, 1.1], from: 0.08, after: [0.001, 0.01], sinks: 0.55 },
    // What is behind the bumper follows, longer and heavier
    { name: 'crumple', loud: [0, 0.6], from: 0.62, pitch: 0.8, after: [0.07, 0.13], sinks: 0.5 },
    { name: 'torn', loud: [0.1, 0.5], from: 0.3, after: [0.01, 0.05] },
    { name: 'lamp', loud: [0.1, 0.55], from: 0.42, after: [0.004, 0.03] },
    { name: 'shards', loud: [0, 0.4], from: 0.5, after: [0.24, 0.38] },
    { name: 'lands', loud: [0, 0.4], from: 0.66, after: [0.34, 0.6] },
  ],
  motorcycle: [
    { name: 'crumple', loud: [0.25, 0.75], pitch: 1.28, sinks: 0.5 },
    { name: 'clatter', loud: [0.5, 0.6], after: [0.01, 0.06] },
    { name: 'clatter', loud: [0, 0.4], from: 0.5, pitch: 0.9, after: [0.25, 0.45] },
  ],
  bicycle: [
    { name: 'clatter', loud: [0.8, 0.9], pitch: 1.18 },
    { name: 'loose', loud: [0.3, 0.6], pitch: 1.35, after: [0.02, 0.1] },
  ],
};
/** How loud things of different weight are, and how much higher what they run into sounds. */
const WEIGHT: Record<Ride, number> = { car: 1, motorcycle: 0.58, bicycle: 0.36 };
const LIGHTER: Record<Ride, number> = { car: 1, motorcycle: 1.12, bicycle: 1.3 };
const LOUDEST = 0.8;

/** Goes through one recording at its own pace. */
class Needle {
  private readonly at: number;
  private readonly length: number;
  private readonly step: number;
  private readonly waits: number;
  private readonly sinks: number;
  /** Samples until it is over. */
  public readonly lasts: number;

  constructor(private readonly reel: Float32Array, name: ClipName, hard: number, public readonly loud: number, pitch: number, after: number, sinks: number, rate: number, dice: Dice) {
    const kinds = CRASH_CLIPS[name];
    const kind = kinds.length < 3 ? 0 : hard < HARDER[0] ? 0 : hard < HARDER[1] ? 1 : 2;
    [this.at, this.length] = dice.pick(kinds[kind]);
    this.step = (pitch * dice.between(0.93, 1.07) * CRASH_RATE) / rate;
    this.waits = Math.round(after * rate);
    this.lasts = this.waits + (this.length - 2) / this.step;
    this.sinks = sinks > 0 ? 1.1 / (sinks * rate) : 0;
  }

  public sample(t: number): number {
    if (t < this.waits) return 0;
    const at = (t - this.waits) * this.step;
    const i = at | 0;
    if (i > this.length - 2) return 0;
    const from = this.reel[this.at + i];
    return (from + (this.reel[this.at + i + 1] - from) * (at - i)) * this.loud * Math.exp(-this.sinks * (t - this.waits));
  }
}

/** One crash, from the blow to the last piece of glass. Without the recordings, `reel`, it is only a dull thump. */
export class CrashVoice implements Voice {
  private readonly parts: Needle[];
  private readonly lasts: number;
  private readonly left: number;
  private readonly right: number;
  private readonly push: Sieve;
  private readonly blow: number;
  private readonly fades: number;
  private t = 0;
  /** Goes to 0 when it has to make room for another one. */
  private ends = 1;
  private ending = false;

  constructor({ what, ride, hard, pan }: Hit, rate: number, private readonly dice: Dice, reel: Float32Array | null) {
    const h = clamp(hard);
    const heavy = LOUDEST * WEIGHT[ride] * (0.07 + 0.93 * h ** 0.8) * dice.between(0.9, 1.1);
    const needles = (parts: readonly Part[], higher: number): Needle[] =>
      parts
        .filter(({ from = 0, to = 1 }) => h >= from && h <= to)
        .map(({ name, loud, pitch = 1, after = [0, 0], sinks = 0 }) => new Needle(reel!, name, h, mix(loud[0], loud[1], h) * heavy * dice.between(0.85, 1.15), pitch * higher, dice.between(after[0], after[1]), sinks, rate, dice));
    this.parts = reel ? [...needles(ON[what], LIGHTER[ride]), ...needles(BY[ride], 1)] : [];
    this.lasts = Math.max(rate * 0.35, ...this.parts.map(({ lasts }) => lasts));
    this.left = leftOf(pan * 0.7);
    this.right = rightOf(pan * 0.7);
    // The push that goes through the whole car
    this.push = new Sieve(rate, dice.between(70, 110) + 60 * h, 0.7);
    this.blow = (reel ? 1.1 : 2.6) * heavy * (ride === 'car' ? 1 : 0.5);
    this.fades = 1 / ((0.03 + 0.05 * h) * rate);
  }

  public end(): void {
    this.ending = true;
  }

  public run({ left, right, echo }: Ears, count: number): boolean {
    const { parts, push, dice } = this;
    for (let i = 0; i < count; i++, this.t++) {
      let y = 0;
      for (const part of parts) if (this.t < part.lasts) y += part.sample(this.t);
      push.run(dice.noise() * Math.min(1, this.t / 60) * this.blow * Math.exp(-this.t * this.fades));
      // However much comes together, it stays within what a speaker can do
      y = Math.tanh((y + push.low) * 1.25) * 0.8 * this.ends;
      if (this.ending) this.ends *= 0.998;
      left[i] += y * this.left;
      right[i] += y * this.right;
      echo[i] += y * 0.2;
    }
    return this.t < this.lasts && this.ends > 0.001;
  }
}

/** What is heard while something is dragged along each kind of surface: which recording, how loud, how far up in pitch, and up to which note (Hz). */
const DRAG: Record<Solid, { name: 'grinds' | 'rubs'; loud: number; pitch: number; bright: number }> = {
  car: { name: 'grinds', loud: 1, pitch: 1.25, bright: 9000 },
  rail: { name: 'grinds', loud: 1, pitch: 1.12, bright: 9000 },
  fence: { name: 'grinds', loud: 0.8, pitch: 1.5, bright: 9000 },
  wood: { name: 'rubs', loud: 1, pitch: 1.1, bright: 4500 },
  brick: { name: 'grinds', loud: 1, pitch: 0.9, bright: 5000 },
};
/** Seconds without another word until it stops by itself. */
const PATIENCE = 0.22;
const DRAGGED = 0.55;

/** Something slides along something else, for as long as it is told so. */
export class ScrapeVoice {
  private told: Scrape | null = null;
  private since = 0;
  private level = 0;
  private fast = 0;
  private left = 0;
  private right = 0;
  private what: Solid | null = null;
  private at = 0;
  private readonly dull: Sieve;

  constructor(private readonly rate: number, private readonly dice: Dice) {
    this.dull = new Sieve(rate, 5000, 0.7);
  }

  public tell(scrape: Scrape | null): void {
    this.told = scrape;
    this.since = 0;
  }

  public get silent(): boolean {
    return this.level < 1e-4 && !this.told;
  }

  public run({ left, right, echo }: Ears, count: number, reel: Float32Array | null): void {
    const { rate, dice, dull } = this;
    this.since += count / rate;
    if (this.since > PATIENCE) this.told = null;
    if (this.silent || !reel) return;
    const now = this.told;
    if (now && now.what !== this.what && this.level < 0.02) this.what = null;
    if (now && !this.what) {
      this.what = now.what;
      // Somewhere else in it each time
      this.at = dice.roll() * CRASH_CLIPS[DRAG[now.what].name][0][0][1];
    }
    const { name, loud, pitch, bright } = DRAG[this.what ?? 'car'];
    const [[[start, length]]] = CRASH_CLIPS[name];
    // Another surface: the old one fades first
    const wanted = now && now.what === this.what ? (0.2 + 0.8 * now.fast) * WEIGHT[now.ride] : 0;
    if (now) {
      this.fast += (now.fast - this.fast) * 0.05;
      this.left += (leftOf(now.pan) - this.left) * 0.05;
      this.right += (rightOf(now.pan) - this.right) * 0.05;
    }
    // The faster, the higher and the brighter
    dull.tune(bright * (0.35 + 0.65 * this.fast), 0.7);
    const pace = (pitch * (0.78 + 0.4 * this.fast) * CRASH_RATE) / rate;
    const step = 1 - Math.exp(-1 / (rate * (wanted > this.level ? 0.02 : 0.07)));
    for (let i = 0; i < count; i++) {
      this.level += (wanted - this.level) * step;
      const k = this.at | 0;
      const from = reel[start + k];
      dull.run(from + (reel[start + ((k + 1) % length)] - from) * (this.at - k));
      this.at += pace;
      if (this.at >= length) this.at -= length;
      const y = dull.low * this.level * loud * DRAGGED;
      left[i] += y * this.left;
      right[i] += y * this.right;
      echo[i] += y * 0.25;
    }
  }
}
