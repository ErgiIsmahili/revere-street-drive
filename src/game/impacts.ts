import type { Solid } from './crashVoice';

/** What the player's vehicle ran into during one frame. */
export interface Touch {
  what: Solid;
  /** How fast it went into it, and how fast it slides along it (m/s). */
  into: number;
  along: number;
  /** A unit vector that points away from it. */
  nx: number;
  nz: number;
}

/** Slower than this is leaning against something, not a hit (m/s). */
const NUDGE = 1.3;
/** As hard as it gets from this speed on (m/s). */
const FULL = 16;
/** A crash is over after about this long. Whatever comes in between belongs to it (s). */
const SETTLES = 0.4;
/** How much faster than just before it has to run into something for that to be another hit: standing, or while it slides along it (m/s). */
const HARDER = { apart: 0.8, sliding: 2.6 };
/** A car that slides along a wall bounces off and touches it again all the time. That is one long scrape (s). */
const BETWEEN = 0.16;
const SLIDES = 1.4;
const FAST = 22;

/**
 * Tells a hit from pressing against something and from sliding along it. While somebody keeps the gas down in front of a
 * wall, the car runs into it on every frame, and that must not be a crash each time.
 */
export class Impacts {
  /** How hard the last hit was, less and less with time. */
  private recent = 0;
  private since = 9;
  /** What it is sliding along, and how fast from 0 to 1. Null while it is not. */
  public sliding: { touch: Touch; fast: number } | null = null;
  private readonly slide = { touch: null as unknown as Touch, fast: 0 };

  /** Says how hard a new hit was, from 0 to 1, or null when there was none. */
  public update(dt: number, touch: Touch | null): number | null {
    this.recent *= Math.exp(-dt / SETTLES);
    this.since += dt;
    let hard: number | null = null;
    if (touch) {
      if (touch.into > NUDGE && touch.into > this.recent * 1.25 + (this.sliding ? HARDER.sliding : HARDER.apart)) hard = Math.min(1, (touch.into - NUDGE * 0.8) / (FULL - NUDGE)) ** 0.9;
      this.recent = Math.max(this.recent, touch.into);
      this.since = 0;
      if (touch.along > SLIDES) {
        this.slide.touch = touch;
        this.slide.fast = Math.min(1, touch.along / FAST);
        this.sliding = this.slide;
      }
    }
    if (this.since > BETWEEN || (touch && touch.along <= SLIDES)) this.sliding = null;
    return hard;
  }
}
