/**
 * The middle of a street that was measured on an aerial photo. Both of them run north all the way, so the z of a spot
 * on the middle says where along the street it is. No three.js, so that the checks can load it.
 */
import { REVERE_CITY, type RoadData } from './revereCity';

export type Pt = [number, number];
/** A spot on the middle of the street, with the way north `u` and the way to the east side `n`. */
export interface Spot {
  x: number;
  z: number;
  u: Pt;
  n: Pt;
}

export class MeasuredLine {
  private line: Pt[] | null = null;

  constructor(private readonly pick: (road: RoadData) => boolean) {}

  /** From south to north. */
  private get points(): Pt[] {
    return (this.line ??= REVERE_CITY.roads
      .filter(this.pick)
      .flatMap((r) => r.p as Pt[])
      .sort((a, b) => b[1] - a[1])
      .filter((p, i, all) => i === 0 || all[i - 1][1] - p[1] > 0.05));
  }

  public at(z: number): Spot {
    const p = this.points;
    let [lo, hi] = [0, p.length - 1];
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (p[mid][1] >= z) lo = mid;
      else hi = mid;
    }
    const [a, b] = [p[lo], p[hi]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u: Pt = [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
    return { x: a[0] + ((b[0] - a[0]) * (a[1] - z)) / (a[1] - b[1]), z, u, n: [-u[1], u[0]] };
  }

  /** Where a point lies: the z of the nearest spot on the middle of the street, and how far east from there. */
  public place(x: number, z: number): { z: number; off: number } | null {
    let at = z;
    for (let k = 0; k < 3; k++) {
      const m = this.at(at);
      at += ((x - m.x) * m.u[0] + (z - m.z) * m.u[1]) * m.u[1];
    }
    const m = this.at(at);
    const off = (x - m.x) * m.n[0] + (z - m.z) * m.n[1];
    return Math.abs(off) < 30 && Math.abs((x - m.x) * m.u[0] + (z - m.z) * m.u[1]) < 1.5 ? { z: at, off } : null;
  }
}

/** A spot on a road so many meters from one of its points, toward `leg`, and the way it runs there. Null if it ends before. */
export function pointAlong(p: [number, number][], from: { x: number; z: number }, leg: { dirX: number; dirZ: number }, meters: number, more: number): [number, number, number, number] | null {
  for (let i = 0; i < p.length; i++) {
    if (Math.hypot(p[i][0] - from.x, p[i][1] - from.z) > 2) continue;
    for (const step of [1, -1]) {
      let left = meters;
      for (let k = i; p[k + step]; k += step) {
        const [ex, ez] = [p[k + step][0] - p[k][0], p[k + step][1] - p[k][1]];
        const l = Math.hypot(ex, ez);
        if (k === i && ex * leg.dirX + ez * leg.dirZ < 0.99 * l) break;
        if (left + (p[k + 2 * step] ? 0 : more) < l) return [p[k][0] + (ex / l) * left, p[k][1] + (ez / l) * left, ex / l, ez / l];
        left -= l;
        if (left < 0) return null;
      }
    }
  }
  return null;
}
