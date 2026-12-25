/**
 * The half of a basketball court a game is played on, measured from the middle of the rim: `out` meters toward the
 * middle of the court and `side` meters along the backboard. No three.js here, so the rules run in plain Node.
 */

/** What the painted lines go by, see createBasketballCourtTexture() in parksAndCourts.ts. */
const ARC = 7.24;
const CORNER = 6.71;
const RIM_TO_BASELINE = 1.58;
/** Feet on the line count as behind it. */
const LINE = 0.04;
/** Where the straight part of the line in the corners meets the arc. */
const CORNER_LENGTH = 2.85;
/** The ball is out once it is this far past a line. Players at the line can still save it. */
const PAST_LINE = 1;

/** Where the player with the ball starts, just behind the arc, and where the other one waits. */
export const TOP_OF_KEY = 7.55;
export const GUARD_SPOT = 5.5;

export class HalfCourt {
  /** Meters from the rim to the middle of the court, and from the middle of the court to a sideline. */
  public readonly halfLine: number;
  public readonly sideLine: number;
  private readonly cornerLine: number;

  constructor(
    private readonly rim: { x: number; z: number },
    /** Which way is out from the backboard. */
    private readonly inX: number,
    private readonly inZ: number,
    length: number,
    width: number
  ) {
    this.halfLine = length / 2 - RIM_TO_BASELINE;
    this.sideLine = width / 2;
    this.cornerLine = Math.min(this.sideLine - 0.9, CORNER) - LINE;
  }

  public isAt(rim: { x: number; z: number }): boolean {
    return rim.x === this.rim.x && rim.z === this.rim.z;
  }

  public out(x: number, z: number): number {
    return (x - this.rim.x) * this.inX + (z - this.rim.z) * this.inZ;
  }

  public side(x: number, z: number): number {
    return (z - this.rim.z) * this.inX - (x - this.rim.x) * this.inZ;
  }

  public x(out: number, side: number): number {
    return this.rim.x + out * this.inX - side * this.inZ;
  }

  public z(out: number, side: number): number {
    return this.rim.z + out * this.inZ + side * this.inX;
  }

  /** Behind the arc, where a basket counts two. */
  public isDeep(x: number, z: number): boolean {
    const [out, side] = [this.out(x, z), this.side(x, z)];
    return Math.sqrt(out * out + side * side) >= ARC - LINE || (Math.abs(side) >= this.cornerLine && out <= CORNER_LENGTH);
  }

  /** How far out and how far to the side a player may go. */
  public holdOut(out: number): number {
    return Math.min(this.halfLine - 0.1, Math.max(0.15 - RIM_TO_BASELINE, out));
  }

  public holdSide(side: number): number {
    return Math.min(this.sideLine - 0.1, Math.max(0.1 - this.sideLine, side));
  }

  /** Puts somebody who got over a line back on it. */
  public keepIn(who: { x: number; z: number }): void {
    const [out, side] = [this.out(who.x, who.z), this.side(who.x, who.z)];
    const [inOut, inSide] = [this.holdOut(out), this.holdSide(side)];
    if (inOut === out && inSide === side) return;
    who.x = this.x(inOut, inSide);
    who.z = this.z(inOut, inSide);
  }

  /** The ball has left the half court. */
  public isOut(out: number, side: number): boolean {
    return (
      Math.abs(side) > this.sideLine + PAST_LINE || out > this.halfLine + PAST_LINE || out < -RIM_TO_BASELINE - PAST_LINE
    );
  }
}
