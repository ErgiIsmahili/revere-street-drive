import { LIGHTS } from './lightCycle';
import type { Track } from './trafficTracks';

/**
 * How cars get down a street and across the corner at its end, second by second. Used to plan the trips
 * (scripts/plan-traffic.mjs) and again in the game, to know where on their trip everyone is.
 */

/** The timetable repeats after this many seconds: four rounds of the traffic lights. */
export const PERIOD = LIGHTS.cycle * 4;

/** How cars speed up and slow down, and the sideways pull in bends, in m/s². */
export const GAS = 2.2;
export const BRAKE = 2.4;
const PULL = 2.7;
/** From the middle of a car to its bumper (m). */
export const NOSE = 2.4;
/** Seconds from a light turning green until the first car moves. */
export const REACT = 0.7;
/** Cars in a group follow each other: each does what the one in front did, this much later (s) and shorter (m). */
export const FOLLOW = { time: 1.2, gap: 6.9 };
/** The slowest anyone goes through a bend (m/s). */
const CRAWL = 3.2;

/**
 * Down a street, which ends where one may have to wait, and across the corner. The first hop of a trip begins at the
 * curb somewhere along the street, and the last ends at one.
 */
export interface Hop {
  lane: Track;
  corner: Track | null;
  len: number;
  /** Where the middle of the first car is while it waits. */
  gate: number;
  /** Places along the hop, and the most one can do there. */
  at: Float64Array;
  limit: Float64Array;
  /** Number of the place that is the gate. */
  stand: number;
}

/** How a track can be driven: the most one can do every few meters, because of its bends. */
function bends(track: Track, count: number): Float64Array {
  const out = new Float64Array(count + 1).fill(track.speed);
  if (track.radius * PULL >= track.speed * track.speed) return out;
  const p = track.pts;
  const last = p.length / 2 - 1;
  for (let k = 0; k <= count; k++) {
    const c = Math.min(last - 1, Math.max(1, Math.round((last * k) / count)));
    const [a, b] = [Math.max(0, c - 2), Math.min(last, c + 2)];
    const [ux, uz] = [p[c * 2] - p[a * 2], p[c * 2 + 1] - p[a * 2 + 1]];
    const [vx, vz] = [p[b * 2] - p[c * 2], p[b * 2 + 1] - p[c * 2 + 1]];
    const [lu, lv] = [Math.sqrt(ux * ux + uz * uz), Math.sqrt(vx * vx + vz * vz)];
    const bend = Math.abs(ux * vz - uz * vx) / Math.max(1e-6, (lu * lv * (lu + lv)) / 2);
    if (bend > 1e-3) out[k] = Math.min(out[k], Math.max(CRAWL, Math.sqrt(PULL / bend)));
  }
  return out;
}

const EVERY = 3.4;

/**
 * `room` is the length of the street after the corner: whoever comes out of it may have to stop at its end. A trip that
 * starts here sets off from `begin`, and one that ends here has no corner and stops at `gate`.
 */
export function makeHop(lane: Track, corner: Track | null, room: number, begin = 0, gate = Math.max(begin + 0.1, lane.len - NOSE)): Hop {
  const len = corner ? lane.len + corner.len : gate;
  const before = Math.max(1, Math.ceil((gate - begin) / EVERY));
  const after = corner ? Math.max(1, Math.ceil((len - gate) / EVERY)) : 0;
  const n = before + after + 1;
  const at = new Float64Array(n);
  const limit = new Float64Array(n);
  for (let i = 0; i < n; i++) at[i] = i <= before ? begin + ((gate - begin) * i) / before : gate + ((len - gate) * (i - before)) / after;
  const one = Math.max(1, Math.ceil(lane.len / EVERY));
  const straight = bends(lane, one);
  const two = corner ? Math.max(1, Math.ceil(corner.len / EVERY)) : 0;
  const bent = corner && bends(corner, two);
  for (let i = 0; i < n; i++) {
    const s = at[i];
    limit[i] = !bent || s < lane.len ? straight[Math.round((s / lane.len) * one)] : bent[Math.round(((s - lane.len) / corner.len) * two)];
  }
  limit[n - 1] = Math.min(limit[n - 1], Math.sqrt(2 * BRAKE * 0.8 * Math.max(3, room - NOSE)));
  // Slow down in time for what comes
  for (let i = n - 2; i >= 0; i--) limit[i] = Math.min(limit[i], Math.sqrt(limit[i + 1] * limit[i + 1] + 2 * BRAKE * 0.8 * (at[i + 1] - at[i])));
  return { lane, corner, len, gate, at, limit, stand: before };
}

/** The moments of a drive: how far (m), how fast (m/s) and when (s). Between two of them speed changes evenly. */
export class Drive {
  public readonly at: Float64Array;
  public readonly v: Float64Array;
  public readonly t: Float64Array;
  public n = 0;
  /** When the first car got to the gate, whether it stood there, and when it went on. */
  public arrive = 0;
  public stood = false;
  public leave = 0;

  constructor(size: number) {
    this.at = new Float64Array(size);
    this.v = new Float64Array(size);
    this.t = new Float64Array(size);
  }

  /**
   * Sets off at time `t` with speed `v`. Until `open` the group is ready to stop at the gate; if it has to, it goes on
   * at `open` plus a moment to react, and no sooner than `dwell` seconds after it stopped. `pace` slows down the
   * drive up to the gate.
   */
  public run(hop: Hop, t: number, v: number, pace: number, open: number, dwell: number): void {
    const { at, limit, stand, gate } = hop;
    this.at[0] = at[0];
    this.v[0] = v;
    this.t[0] = t;
    this.stood = false;
    let n = 1;
    for (let i = 1; i < at.length; i++) {
      const ds = at[i] - at[i - 1];
      const vv = v * v;
      let next = Math.min(limit[i] * (i <= stand ? pace : 1), Math.sqrt(vv + 2 * GAS * (1 - v / 45) * ds));
      const hard = vv - 2 * BRAKE * 1.3 * ds;
      if (hard > 0 && next * next < hard) next = Math.sqrt(hard);
      if (i <= stand && t < open) next = Math.min(next, Math.sqrt(2 * BRAKE * Math.max(0, gate - at[i])));
      t += (2 * ds) / Math.max(0.05, v + next);
      this.at[n] = at[i];
      this.v[n] = v = next;
      this.t[n++] = t;
      if (i !== stand) continue;
      this.arrive = this.leave = t;
      if (v > 0.05) continue;
      this.stood = true;
      t = this.leave = Math.max(t + dwell, open === Infinity ? t : open + REACT);
      this.at[n] = at[i];
      this.v[n] = v = 0;
      this.t[n++] = t;
    }
    this.n = n;
  }

  public get end(): number {
    return this.t[this.n - 1];
  }

  public get speed(): number {
    return this.v[this.n - 1];
  }

  /** When the first car passes a place. At the gate: when it leaves. */
  public when(place: number): number {
    const { at, v, t, n } = this;
    let [lo, hi] = [0, n - 1];
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (at[mid] <= place) lo = mid;
      else hi = mid - 1;
    }
    if (lo === n - 1) return t[lo] + (place - at[lo]) / Math.max(1, v[lo]);
    const x = place - at[lo];
    const pull = (v[lo + 1] * v[lo + 1] - v[lo] * v[lo]) / (2 * (at[lo + 1] - at[lo]));
    return t[lo] + (2 * x) / Math.max(0.05, v[lo] + Math.sqrt(Math.max(0, v[lo] * v[lo] + 2 * pull * x)));
  }
}
