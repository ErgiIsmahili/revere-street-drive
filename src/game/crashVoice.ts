import { Dice, type Ears, Ringing, Sieve, Tone, type Voice, clamp, leftOf, mix, rightOf } from './soundParts';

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

/**
 * A crash is many small knocks in a short time, against parts that ring in their own way: a door that buckles, glass that
 * rains down, a fence that rattles on. Each of these is one layer.
 */
interface Layer {
  /** The lowest and the highest note of its parts, how many there are, and how long each rings (s). */
  notes: readonly [number, number];
  parts: number;
  ring: readonly [number, number];
  /** How many knocks, after a nudge and at full tilt, and over how many seconds they come. */
  knocks: readonly [number, number];
  over: number;
  loud: number;
  /** Only heard from this hardness on. */
  from?: number;
  /** The first knock is this many times as strong as the others together would have it. */
  first?: number;
  after?: number;
}

/** The dull blow that goes through the whole car. */
const BLOW: Layer = { notes: [52, 135], parts: 4, ring: [0.12, 0.26], knocks: [1, 3], over: 0.03, loud: 0.62, first: 1.6 };
/** Bumpers and trim give way first, and spring back. */
const PLASTIC: Layer = { notes: [260, 1250], parts: 10, ring: [0.02, 0.06], knocks: [3, 18], over: 0.14, loud: 0.95 };
/** Sheet metal that buckles. */
const BUCKLE: Layer = { notes: [330, 3300], parts: 22, ring: [0.03, 0.12], knocks: [0, 95], over: 0.36, loud: 1.5, from: 0.2 };
/** Metal on metal rings longer. */
const CLANG: Layer = { notes: [420, 3900], parts: 12, ring: [0.12, 0.42], knocks: [1, 9], over: 0.09, loud: 0.62, first: 1.5 };
/** A lamp or a mirror goes, and its pieces land on the road. */
const GLASS: Layer = { notes: [2900, 8800], parts: 16, ring: [0.025, 0.11], knocks: [4, 42], over: 0.75, loud: 0.42, from: 0.5, after: 0.05 };

const ON: Record<Solid, readonly Layer[]> = {
  car: [CLANG],
  wood: [
    { notes: [120, 620], parts: 9, ring: [0.04, 0.13], knocks: [1, 6], over: 0.07, loud: 1, first: 1.6 },
    // Splinters
    { notes: [900, 3600], parts: 12, ring: [0.006, 0.025], knocks: [0, 34], over: 0.4, loud: 0.42, from: 0.3 },
  ],
  brick: [
    { notes: [85, 300], parts: 5, ring: [0.03, 0.07], knocks: [1, 3], over: 0.03, loud: 1.1, first: 1.5 },
    // Grit that comes off and trickles down
    { notes: [1300, 6200], parts: 18, ring: [0.004, 0.014], knocks: [4, 70], over: 0.8, loud: 0.3, from: 0.12, after: 0.03 },
  ],
  fence: [
    { notes: [170, 460], parts: 5, ring: [0.2, 0.55], knocks: [1, 4], over: 0.12, loud: 0.42, first: 1.4 },
    { notes: [1150, 5200], parts: 20, ring: [0.05, 0.19], knocks: [6, 58], over: 0.85, loud: 0.26 },
  ],
  rail: [
    { notes: [125, 980], parts: 12, ring: [0.3, 0.85], knocks: [1, 6], over: 0.09, loud: 0.5, first: 1.5 },
    { notes: [700, 3000], parts: 10, ring: [0.05, 0.16], knocks: [2, 22], over: 0.5, loud: 0.22 },
  ],
};
const BY: Record<Ride, readonly Layer[]> = {
  car: [BLOW, PLASTIC, BUCKLE, GLASS],
  motorcycle: [
    { ...BLOW, notes: [80, 190], loud: 0.8 },
    { ...PLASTIC, notes: [420, 2100], loud: 0.5 },
    { notes: [620, 3600], parts: 10, ring: [0.05, 0.22], knocks: [2, 18], over: 0.3, loud: 0.34 },
  ],
  bicycle: [
    { ...BLOW, notes: [150, 330], loud: 0.34, ring: [0.05, 0.1] },
    // The frame, then chain, bell and spokes
    { notes: [540, 2300], parts: 7, ring: [0.09, 0.26], knocks: [1, 5], over: 0.12, loud: 0.34, first: 1.4 },
    { notes: [2300, 6800], parts: 12, ring: [0.03, 0.12], knocks: [3, 20], over: 0.45, loud: 0.13 },
  ],
};
/** How loud things of different weight are. */
const WEIGHT: Record<Ride, number> = { car: 1, motorcycle: 0.62, bicycle: 0.4 };
const LOUDEST = 0.42;

class Rattle {
  private readonly bank: Ringing;
  private readonly tilt: Float64Array;
  private readonly at: Float64Array;
  private readonly strong: Float64Array;
  private next = 0;
  /** Samples until the last part has died away. */
  public readonly lasts: number;

  constructor({ notes, parts, ring, knocks, over, loud, first = 1, after = 0 }: Layer, hard: number, rate: number, private readonly dice: Dice) {
    this.bank = new Ringing(rate, parts);
    this.tilt = new Float64Array(parts);
    // What is only nudged sounds dull
    const dull = 700 + 7500 * hard;
    let longest = 0;
    for (let i = 0; i < parts; i++) {
      // Spread over the range by ear, each one a bit off its place
      const hz = notes[0] * (notes[1] / notes[0]) ** clamp((i + dice.between(-0.2, 1.2)) / parts);
      const rings = dice.between(ring[0], ring[1]) * dice.between(0.7, 1.3);
      longest = Math.max(longest, rings);
      this.bank.tune(i, hz, rings);
      this.tilt[i] = dice.between(0.5, 1) / (1 + (hz / dull) ** 1.5);
    }
    const many = Math.round(mix(knocks[0], knocks[1], hard) * dice.between(0.8, 1.2));
    this.at = new Float64Array(many);
    this.strong = new Float64Array(many);
    const stretch = over * dice.between(0.75, 1.3) * mix(0.5, 1, hard);
    for (let i = 0; i < many; i++) this.at[i] = i === 0 ? after * rate : (after + stretch * dice.roll() ** 1.7) * rate;
    this.at.sort();
    // A few strong ones among many weak ones, fewer and weaker toward the end. More of them are not that much louder
    const each = loud / Math.sqrt(Math.max(1, many) / 2);
    for (let i = 0; i < many; i++) this.strong[i] = each * (i === 0 ? first : 0.25 + 1.5 * dice.roll() ** 3) * Math.exp((-2.2 * (this.at[i] - after * rate)) / (stretch * rate + 1));
    this.lasts = many > 0 ? this.at[many - 1] + longest * rate : 0;
  }

  public sample(t: number): number {
    const { at, bank, dice, tilt } = this;
    while (this.next < at.length && at[this.next] <= t) {
      const strong = this.strong[this.next++];
      // The first one goes through all of it, the others land here and there
      if (this.next === 1) for (let part = 0; part < bank.parts; part++) bank.knock(part, strong * tilt[part] * (part & 1 ? -0.7 : 0.7));
      else for (let k = Math.max(2, Math.ceil(bank.parts / 4)); k > 0; k--) {
        const part = dice.count(0, bank.parts - 1);
        bank.knock(part, strong * tilt[part] * (dice.roll() < 0.5 ? -1 : 1));
      }
    }
    return bank.next();
  }
}

/** One crash, from the blow to the last piece of glass. */
export class CrashVoice implements Voice {
  private readonly layers: Rattle[];
  private readonly loud: number;
  private readonly lasts: number;
  private readonly left: number;
  private readonly right: number;
  private readonly rumble: Sieve;
  private readonly blast: number;
  private readonly fades: number;
  private t = 0;
  /** Goes to 0 when it has to make room for another one. */
  private ends = 1;
  private ending = false;

  constructor({ what, ride, hard, pan }: Hit, rate: number, private readonly dice: Dice) {
    const h = clamp(hard);
    this.layers = [...BY[ride], ...ON[what]].filter(({ from = 0 }) => h >= from).map((layer) => new Rattle(layer, h, rate, dice));
    this.loud = LOUDEST * WEIGHT[ride] * (0.12 + 0.88 * h ** 0.85) * dice.between(0.88, 1.1);
    this.lasts = Math.max(...this.layers.map(({ lasts }) => lasts));
    this.left = leftOf(pan * 0.7) * this.loud;
    this.right = rightOf(pan * 0.7) * this.loud;
    // The air it pushes away
    this.rumble = new Sieve(rate, dice.between(170, 300) + 500 * h, 0.8);
    this.blast = 0.9 * h;
    this.fades = 1 / ((0.035 + 0.075 * h) * rate);
  }

  public end(): void {
    this.ending = true;
  }

  public run({ left, right, echo }: Ears, count: number): boolean {
    const { layers, rumble, dice } = this;
    for (let i = 0; i < count; i++, this.t++) {
      let y = 0;
      for (const layer of layers) if (this.t < layer.lasts) y += layer.sample(this.t);
      const rise = Math.min(1, this.t / 60);
      rumble.run(dice.noise() * rise * this.blast * Math.exp(-this.t * this.fades));
      y = (y + rumble.low) * this.ends;
      if (this.ending) this.ends *= 0.998;
      left[i] += y * this.left;
      right[i] += y * this.right;
      echo[i] += y * this.loud * 0.35;
    }
    return this.t < this.lasts && this.ends > 0.001;
  }
}

/** How each kind of surface sounds when something is dragged along it: the notes that ring, for how long, and the hiss that goes with it. */
const DRAG: Record<Solid, { notes: readonly [number, number]; ring: readonly [number, number]; ringing: number; hiss: readonly [number, number]; hissing: number; squeal: number; pitch: number }> = {
  car: { notes: [520, 4300], ring: [0.03, 0.1], ringing: 0.5, hiss: [2300, 0.5], hissing: 0.34, squeal: 0.05, pitch: 0.035 },
  rail: { notes: [380, 3600], ring: [0.05, 0.16], ringing: 0.5, hiss: [2000, 0.5], hissing: 0.3, squeal: 0.06, pitch: 0.05 },
  fence: { notes: [900, 5200], ring: [0.04, 0.13], ringing: 0.62, hiss: [2600, 0.6], hissing: 0.12, squeal: 0, pitch: 0.055 },
  wood: { notes: [170, 1300], ring: [0.012, 0.04], ringing: 0.62, hiss: [900, 0.5], hissing: 0.4, squeal: 0, pitch: 0.1 },
  brick: { notes: [240, 2400], ring: [0.004, 0.014], ringing: 0.7, hiss: [1500, 0.4], hissing: 0.62, squeal: 0, pitch: 0.06 },
};
const PARTS = 14;
/** Meters a second at `fast` = 1, for how often it catches on something. */
const TOP = 22;
/** Seconds without another word until it stops by itself. */
const PATIENCE = 0.22;
const DRAGGED = 0.085;

/** Something slides along something else, for as long as it is told so. */
export class ScrapeVoice {
  private told: Scrape | null = null;
  private since = 0;
  private level = 0;
  private fast = 0;
  private left = 0;
  private right = 0;
  private what: Solid | null = null;
  private readonly bank: Ringing;
  private readonly tilt = new Float64Array(PARTS);
  private readonly hiss: Sieve;
  private readonly body: Sieve;
  private readonly one: Tone;
  private readonly two: Tone;
  private high = 1400;
  private rough = 0;

  constructor(private readonly rate: number, private readonly dice: Dice) {
    this.bank = new Ringing(rate, PARTS);
    this.hiss = new Sieve(rate, 2000, 0.6);
    this.body = new Sieve(rate, 240, 0.9);
    this.one = new Tone(rate);
    this.two = new Tone(rate);
  }

  public tell(scrape: Scrape | null): void {
    this.told = scrape;
    this.since = 0;
  }

  public get silent(): boolean {
    return this.level < 1e-4 && !this.told;
  }

  public run({ left, right, echo }: Ears, count: number): void {
    const { rate, dice, bank, hiss, body, tilt } = this;
    this.since += count / rate;
    if (this.since > PATIENCE) this.told = null;
    if (this.silent) return;
    const now = this.told;
    if (now && now.what !== this.what && this.level < 0.02) this.what = null;
    if (now && !this.what) {
      this.what = now.what;
      const { notes, ring } = DRAG[now.what];
      for (let i = 0; i < PARTS; i++) {
        bank.tune(i, notes[0] * (notes[1] / notes[0]) ** clamp((i + dice.between(-0.3, 1.3)) / PARTS), dice.between(ring[0], ring[1]));
        tilt[i] = dice.between(0.35, 1);
      }
      this.high = dice.between(1100, 2100);
    }
    const drag = DRAG[this.what ?? 'car'];
    // Another surface: the old one fades first
    const wanted = now && now.what === this.what ? (0.25 + 0.75 * now.fast) * WEIGHT[now.ride] : 0;
    if (now) {
      this.fast += (now.fast - this.fast) * 0.05;
      this.left += (leftOf(now.pan) - this.left) * 0.05;
      this.right += (rightOf(now.pan) - this.right) * 0.05;
    }
    hiss.tune(drag.hiss[0] * (0.55 + 0.7 * this.fast), drag.hiss[1]);
    this.high = clamp(this.high * (1 + dice.noise() * 0.02), 900, 2600);
    // It catches on the next brick, board or mesh of wire, never quite evenly
    const catches = (0.6 + this.fast * TOP) / drag.pitch / rate;
    const step = 1 - Math.exp(-1 / (rate * (wanted > this.level ? 0.02 : 0.07)));
    const loud = DRAGGED;
    for (let i = 0; i < count; i++) {
      this.level += (wanted - this.level) * step;
      if (dice.roll() < catches) {
        const strong = drag.ringing * (0.3 + 1.4 * dice.roll() ** 3);
        for (let k = 0; k < 3; k++) {
          const part = dice.count(0, PARTS - 1);
          bank.knock(part, strong * tilt[part] * (k & 1 ? -1 : 1));
        }
        this.rough = 0.5 + dice.roll();
      }
      this.rough += (0.55 - this.rough) * 0.0012;
      const noise = dice.noise();
      hiss.run(noise);
      body.run(noise);
      const squeal = drag.squeal > 0 ? (this.one.pure(this.high) + this.two.pure(this.high * 1.507)) * drag.squeal * this.rough * this.fast : 0;
      const y = (bank.next() + hiss.band * drag.hissing * this.rough + body.low * 0.5 + squeal) * this.level * loud;
      left[i] += y * this.left;
      right[i] += y * this.right;
      echo[i] += y * 0.25;
    }
  }
}
