import type { RaceCourse, RaceGate } from '../data/raceCourses';

/** Outside its posts a gate still counts for this much: the width of a car (m). */
const GRACE = 2.2;

/** A course as somebody drives it: all laps one after the other, measured in meters from the start line. */
export class RaceWay {
  /** Gates to go through in all laps together. The last one is the finish. */
  public readonly gates: number;
  public readonly length: number;
  /** Meters from the start for each point of the line. */
  private readonly far: Float64Array;

  constructor(public readonly course: RaceCourse) {
    const { line, laps, gates } = course;
    this.gates = gates.length * laps;
    this.far = new Float64Array(line.length);
    for (let i = 1; i < line.length; i++) this.far[i] = this.far[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
    this.length = this.lap * laps;
  }

  public get lap(): number {
    return this.far[this.far.length - 1];
  }

  /** The nth gate, from 0. */
  public gate(n: number): RaceGate {
    return this.course.gates[n % this.course.gates.length];
  }

  /** How far from the start the nth gate is. Before the first one it is the start line. */
  public gateAt(n: number): number {
    if (n < 0) return 0;
    const { gates } = this.course;
    return Math.floor(n / gates.length) * this.lap + Math.min(this.lap, gates[n % gates.length].at);
  }

  /** The lap somebody is in who is through so many gates, from 1. */
  public lapOf(through: number): number {
    return Math.min(this.course.laps, Math.floor(through / this.course.gates.length) + 1);
  }

  /** The spot so many meters from the start, and which way the course runs there. */
  public spot(at: number): { x: number; z: number; heading: number } {
    const { line } = this.course;
    const s = this.course.laps > 1 ? ((at % this.lap) + this.lap) % this.lap : Math.max(0, Math.min(this.lap, at));
    let i = 1;
    while (i < line.length - 1 && this.far[i] < s) i++;
    const [a, b] = [line[i - 1], line[i]];
    const t = (s - this.far[i - 1]) / Math.max(1e-6, this.far[i] - this.far[i - 1]);
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, heading: Math.atan2(b[0] - a[0], -(b[1] - a[1])) };
  }

  /**
   * How far along the course somebody is who is through so many gates, from where they are: between the last gate and the next one,
   * so that nobody gains anything by leaving the course.
   */
  public along(x: number, z: number, through: number): number {
    if (through >= this.gates) return this.length;
    const from = this.gateAt(through - 1);
    const to = this.gateAt(through);
    const lap = Math.floor((to - 1e-3) / this.lap) * this.lap;
    const { line } = this.course;
    let best = Infinity;
    let at = from;
    for (let i = 1; i < line.length; i++) {
      if (this.far[i] + lap < from || this.far[i - 1] + lap > to) continue;
      const [a, b] = [line[i - 1], line[i]];
      const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
      const long = dx * dx + dz * dz;
      const t = long ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / long)) : 0;
      const away = (a[0] + dx * t - x) ** 2 + (a[1] + dz * t - z) ** 2;
      if (away < best) {
        best = away;
        at = lap + this.far[i - 1] + (this.far[i] - this.far[i - 1]) * t;
      }
    }
    return Math.max(from, Math.min(to, at));
  }

  /** The first point of the line that is still ahead. */
  public ahead(at: number): number {
    const s = at % this.lap;
    const i = this.far.findIndex((far) => far > s);
    return i < 0 ? this.far.length : i;
  }

  /** Fills x, z and meters for the line on the road, as GpsGuide.lineAhead() does. */
  public lineAhead(at: number, out: { x: Float32Array; z: Float32Array; s: Float32Array }, spacing: number, ahead: number): number {
    const from = Math.max(0, Math.floor(at / spacing) * spacing - spacing);
    const n = Math.min(out.x.length, Math.floor((Math.min(this.length, at + ahead) - from) / spacing) + 1);
    for (let i = 0; i < n; i++) {
      out.s[i] = from + i * spacing;
      const { x, z } = this.spot(out.s[i]);
      out.x[i] = x;
      out.z[i] = z;
    }
    return Math.max(0, n);
  }
}

/** Where on the way from a to b somebody goes through a gate in the right direction, from 0 to 1, or null. */
export function through(gate: RaceGate, ax: number, az: number, bx: number, bz: number): number | null {
  const [fx, fz] = [Math.sin(gate.heading), -Math.cos(gate.heading)];
  const before = (ax - gate.x) * fx + (az - gate.z) * fz;
  const after = (bx - gate.x) * fx + (bz - gate.z) * fz;
  if (before >= 0 || after < 0) return null;
  const t = -before / (after - before);
  const side = (ax + (bx - ax) * t - gate.x) * -fz + (az + (bz - az) * t - gate.z) * fx;
  return Math.abs(side) <= gate.width / 2 + GRACE ? t : null;
}

/** 83.42 as "1:23.42". */
export function raceTime(seconds: number): string {
  const hundredths = Math.max(0, Math.round(seconds * 100));
  const rest = hundredths % 6000;
  return `${Math.floor(hundredths / 6000)}:${String(Math.floor(rest / 100)).padStart(2, '0')}.${String(rest % 100).padStart(2, '0')}`;
}

/** 85 as "1:25". */
export const wholeTime = (seconds: number): string => raceTime(seconds).slice(0, -3);

/** 1 as "1st". */
export const ordinal = (n: number): string => `${n}${n % 10 === 1 && n % 100 !== 11 ? 'st' : n % 10 === 2 && n % 100 !== 12 ? 'nd' : n % 10 === 3 && n % 100 !== 13 ? 'rd' : 'th'}`;
