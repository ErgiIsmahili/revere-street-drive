/** The last message comes this close to them, but not once they can see each other (m). */
const CLOSE = 260;
export const THERE = 90;
/** Without the GPS, nobody closer than this and coming from twice as far is there by chance (m). */
const NEAR = 800;
/** Seconds on the way until the first one, and between two. */
const FIRST = 10;
const BETWEEN = 11;

/** When somebody who waits at a court writes to a player who is on the way there. */
export class OnTheWay {
  /** How far away the player was when they set off. */
  private from = 0;
  private led = false;
  private coming = 0;
  private quiet = BETWEEN;
  private sent = 0;

  constructor(private readonly count: number) {}

  /** The number of the message that is due now, or null. `going` is whether the GPS leads there. */
  public next(dt: number, far: number, going: boolean): number | null {
    this.quiet += dt;
    this.from = going && !this.led ? far : Math.max(this.from, far);
    this.led = going;
    // Without the GPS it only shows once they are most of the way
    if (!going && far > Math.min(NEAR, this.from / 2)) {
      this.coming = 0;
      return null;
    }
    this.coming += dt;
    const { count, sent, from } = this;
    if (sent >= count || far < THERE || this.quiet < BETWEEN) return null;
    const due = sent === 0 ? this.coming > FIRST : far < Math.max(CLOSE, from * (1 - sent / count));
    if (!due) return null;
    this.quiet = 0;
    return this.sent++;
  }
}
