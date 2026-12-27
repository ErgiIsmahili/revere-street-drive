/**
 * What the sounds of crashes (crashVoice.ts) and of the city (cityVoice.ts) are put together from, sample by sample.
 * Plain math, so that it runs on the sound thread and in a test.
 */

const TAU = Math.PI * 2;

/** This many samples at a time are worked out, with what changes slowly held still for that long. */
export const PIECE = 128;

export const clamp = (v: number, from = 0, to = 1): number => Math.min(to, Math.max(from, v));
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Chance. Every sound rolls it anew, so that none comes twice. */
export class Dice {
  private state: number;

  constructor(seed = Math.random() * 0xffffffff) {
    this.state = seed | 0 || 1;
  }

  /** Noise: from -1 to 1. */
  public noise(): number {
    let s = this.state;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.state = s;
    return s / 0x80000000;
  }

  /** From 0 to 1. */
  public roll(): number {
    return this.noise() * 0.5 + 0.5;
  }

  public between(from: number, to: number): number {
    return from + (to - from) * this.roll();
  }

  /** A whole number, both ends included. */
  public count(from: number, to: number): number {
    return Math.min(to, Math.floor(this.between(from, to + 1)));
  }

  public pick<T>(list: readonly T[]): T {
    return list[Math.min(list.length - 1, Math.floor(this.roll() * list.length))];
  }
}

/** What is being filled: the two ears, and what the houses around throw back. */
export interface Ears {
  left: Float32Array;
  right: Float32Array;
  echo: Float32Array;
}

/** Somebody or something that is heard for a while. Says whether there is more to come. */
export interface Voice {
  run(ears: Ears, count: number): boolean;
}

/** How much of a sound each ear gets, from -1 on the left to 1 on the right. Never all of it in one, not even through headphones. */
export const leftOf = (pan: number): number => Math.cos((clamp(pan, -1, 1) * 0.8 + 1) * (Math.PI / 4));
export const rightOf = (pan: number): number => Math.sin((clamp(pan, -1, 1) * 0.8 + 1) * (Math.PI / 4));

/** A filter with its low, middle and high part at once, which may be retuned while it runs. */
export class Sieve {
  public low = 0;
  public band = 0;
  public high = 0;
  private one = 0;
  private two = 0;
  private a1 = 0;
  private a2 = 0;
  private a3 = 0;
  private k = 1;

  constructor(private readonly rate: number, hz: number, q = 0.7) {
    this.tune(hz, q);
  }

  public tune(hz: number, q: number): void {
    const g = Math.tan((Math.PI * clamp(hz, 10, this.rate * 0.42)) / this.rate);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }

  public run(x: number): void {
    const v3 = x - this.two;
    const v1 = this.a1 * this.one + this.a2 * v3;
    const v2 = this.two + this.a2 * this.one + this.a3 * v3;
    this.one = 2 * v1 - this.one;
    this.two = 2 * v2 - this.two;
    this.low = v2;
    this.band = v1 * this.k;
    this.high = x - this.k * v1 - v2;
  }
}

/** Things that ring when they are knocked: sheet metal, a pane, a plank, a bell. Each part has its note and dies away by itself. */
export class Ringing {
  private readonly re: Float64Array;
  private readonly im: Float64Array;
  private readonly c: Float64Array;
  private readonly s: Float64Array;

  constructor(private readonly rate: number, public readonly parts: number) {
    this.re = new Float64Array(parts);
    this.im = new Float64Array(parts);
    this.c = new Float64Array(parts);
    this.s = new Float64Array(parts);
  }

  /** `ring` is how long it takes until a thousandth is left (s). */
  public tune(part: number, hz: number, ring: number): void {
    const keep = Math.exp(-6.9 / (Math.max(0.003, ring) * this.rate));
    const turn = (TAU * Math.min(hz, this.rate * 0.45)) / this.rate;
    this.c[part] = Math.cos(turn) * keep;
    this.s[part] = Math.sin(turn) * keep;
  }

  /** Starts at zero and swings out from there, so that a knock never clicks. */
  public knock(part: number, loud: number): void {
    this.re[part] += loud;
  }

  public next(): number {
    const { re, im, c, s, parts } = this;
    let sum = 0;
    for (let i = 0; i < parts; i++) {
      const [r, m] = [re[i], im[i]];
      re[i] = c[i] * r - s[i] * m;
      sum += im[i] = s[i] * r + c[i] * m;
    }
    return sum;
  }
}

/** A tone with a pitch that may slide. */
export class Tone {
  private at = 0;

  constructor(private readonly rate: number) {}

  /** The next sample of a pure tone. */
  public pure(hz: number): number {
    return Math.sin(TAU * this.step(hz));
  }

  /** A sawtooth without the harshness of a real one: its jump is spread over a few samples. */
  public buzz(hz: number): number {
    const t = this.step(hz);
    const edge = (hz / this.rate) * 2;
    const saw = 2 * t - 1;
    return t < edge ? mix(1, saw, t / edge) : saw;
  }

  private step(hz: number): number {
    this.at += hz / this.rate;
    if (this.at >= 1) this.at -= 1;
    return this.at;
  }
}
