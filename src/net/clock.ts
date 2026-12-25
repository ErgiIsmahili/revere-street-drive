/** Samples kept. The one with the shortest trip there and back says the most about the room's clock. */
const KEEP = 8;
/** A sample is worth this much less for each second it gets older, since no two clocks run equally fast. */
const AGES = 0.0002;
/** Seconds the clock may be off before it jumps instead of being nudged. */
const JUMP = 0.4;
/** How much faster or slower it runs while it is nudged. */
const NUDGE = 0.05;

/** The room's clock on this device. Never runs backward, except when it was far off. */
export class RoomClock {
  private readonly samples: { trip: number; ahead: number; at: number }[] = [];
  /** Room time minus this device's own, in use and as measured. */
  private ahead = 0;
  private wanted = 0;
  private readAt = 0;

  /** The room answered. All in seconds: when it was asked and when that came back here, and its own time. */
  public hear(askedAt: number, answeredAt: number, room: number): void {
    const trip = Math.max(0, answeredAt - askedAt);
    this.samples.push({ trip, ahead: room + trip / 2 - answeredAt, at: answeredAt });
    if (this.samples.length > KEEP) this.samples.shift();
    const worth = (s: { trip: number; at: number }) => s.trip + (answeredAt - s.at) * AGES;
    this.wanted = this.samples.reduce((best, s) => (worth(s) < worth(best) ? s : best)).ahead;
    if (this.samples.length === 1 || Math.abs(this.wanted - this.ahead) > JUMP) this.ahead = this.wanted;
  }

  /** A new room, or this device slept: earlier samples say nothing any more. */
  public forget(): void {
    this.samples.length = 0;
  }

  /** The room's time when this device's own clock says `here`. */
  public at(here: number): number {
    const most = Math.max(0, here - this.readAt) * NUDGE;
    this.readAt = Math.max(this.readAt, here);
    this.ahead += Math.min(most, Math.max(-most, this.wanted - this.ahead));
    return here + this.ahead;
  }
}

/**
 * The time of a frame. The browser starts frames a few milliseconds early or late, which is enough to make a car
 * ahead tremble. The game's own clock is even, but leaves out the time the page was hidden, so this follows it
 * and stays with the real time.
 */
export class FrameClock {
  private gap = NaN;

  /** Call once a frame. `played` is the game's clock and `here` the real one, both in seconds. */
  public tick(played: number, here: number): number {
    const off = here - played - this.gap;
    this.gap = Math.abs(off) < 0.1 ? this.gap + off * 0.05 : here - played;
    return played + this.gap;
  }
}
