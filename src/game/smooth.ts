/** Movement without jolts. No three.js here, so it runs in plain Node. */

/** The way from one angle to another, the short way around. */
export function angleTo(from: number, to: number): number {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
}

/** From 0 at `a` to 1 at `b`, gently at both ends. */
export function ramp(x: number, a: number, b: number): number {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

/** How fast to run somewhere this far away, to be there just before `left` seconds are over. */
export const paceTo = (far: number, left: number): number => Math.min(9.5, far * 9, (1.35 * far) / Math.max(0.1, left - 0.12));

/** How much of a change of speed (x, z) the legs manage in one frame, at `most` meters a second in a second: 1 is all of it. */
export function footing(x: number, z: number, most: number, dt: number): number {
  const change = Math.hypot(x, z);
  return change > most * dt ? (most * dt) / change : 1;
}

/** Something that turns: it gets going, never turns faster than `most` radians a second, and comes to rest. */
export class Turning {
  private speed = 0;

  constructor(
    private readonly most: number,
    /** How quickly it gets up to speed (1/s). */
    private readonly eager: number
  ) {}

  /** Where it is `dt` seconds later on its way to `to`. The higher `rate`, the later it slows down. */
  public next(at: number, to: number, rate: number, dt: number): number {
    if (dt <= 0) return at;
    const off = angleTo(at, to);
    const wanted = Math.min(this.most, Math.max(-this.most, off * rate));
    this.speed += (wanted - this.speed) * (1 - Math.exp(-this.eager * dt));
    const step = this.speed * dt;
    // Never past it
    if (Math.abs(step) >= Math.abs(off) && step * off >= 0) {
      this.speed = off / dt;
      return at + off;
    }
    return at + step;
  }

  public stop(): void {
    this.speed = 0;
  }
}

/** A point that follows another one like on a spring that never swings over: it neither starts nor stops with a jolt. */
export class Following {
  public readonly at: [number, number, number] = [0, 0, 0];
  private readonly speed: [number, number, number] = [0, 0, 0];

  public put(x: number, y: number, z: number): void {
    [this.at[0], this.at[1], this.at[2]] = [x, y, z];
    this.speed.fill(0);
  }

  /** `behind`: how many seconds it stays behind something that moves on steadily. */
  public go(x: number, y: number, z: number, behind: number, dt: number): void {
    const { at, speed } = this;
    const w = 2 / behind;
    const s = w * dt;
    const keeps = 1 / (1 + s + 0.48 * s * s + 0.235 * s * s * s);
    const to = [x, y, z];
    for (let i = 0; i < 3; i++) {
      const off = at[i] - to[i];
      const pull = (speed[i] + w * off) * dt;
      speed[i] = (speed[i] - w * pull) * keeps;
      at[i] = to[i] + (off + pull) * keeps;
    }
  }
}
