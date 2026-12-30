/** What a vehicle's boost can do (src/data/performance.ts). */
export interface Tank {
  /** Seconds a full one lasts, and how many it takes to fill an empty one. */
  lasts: number;
  refills: number;
}

/** Seconds after it was last used before it starts to fill. */
const PAUSE = 0.8;

/**
 * The boost: a tank that runs out. Whoever stops in time can go on with what is left. Whoever empties it waits until it is
 * full again. A drift fills it twice as fast. What is electric has no tank, and burns nothing to boost with.
 */
export class Boost {
  /** How full it is, from 0 to 1. */
  public level = 1;
  /** It ran out, and cannot be used until it is full. */
  public empty = false;
  /** Never runs out, for whoever tries things out (testPage.ts). */
  public endless = false;
  private rest = 0;

  /** Call every frame. True while it is on. */
  public update(dt: number, tank: Tank | null, wanted: boolean, drifting: boolean): boolean {
    if (!tank) return false;
    if (this.endless) this.fill();
    if (wanted && !this.empty && this.level > 0) {
      this.rest = PAUSE;
      this.level = Math.max(0, this.level - dt / tank.lasts);
      this.empty = this.level === 0;
      return true;
    }
    this.rest = Math.max(0, this.rest - dt);
    if (this.rest === 0) this.level = Math.min(1, this.level + (dt / tank.refills) * (drifting ? 2 : 1));
    if (this.level === 1) this.empty = false;
    return false;
  }

  /** Full again, as in a vehicle fresh from the Garage. */
  public fill(): void {
    this.level = 1;
    this.empty = false;
    this.rest = 0;
  }
}
