import { FAR_TARGETS, RANGE, TARGETS, onRange, type TargetSpot } from '../data/range';
import { damageAt, type GunInfo } from '../data/guns';
import type { Mark, Point } from './aim';

/** The targets of the range and how a round goes, without drawing any of it (shootingRange.ts does). No three.js here. */

/** A board, from the ground up: where the chest and the head are, and how large (m). */
export const BOARD = { chest: 1.18, half: { across: 0.25, up: 0.4 }, head: 1.72, headRadius: 0.13 };
export const PLATE = { middle: 1.35, radius: 0.19 };
/** A board falls after this much (of the 100 a player will have): two shots of the pistol to the chest, or one to the head. A plate falls at a touch. */
export const TAKES = 60;
/** To the head a shot counts as so many. */
const HEAD = 3;
/** How long a target takes to fall and to get up again (s), and how long they lie there after a round. */
const FALLS_S = 0.32;
const RISES_S = 0.5;
const REST_S = 3.5;
/** The far ones lie there this long (s). */
const FAR_REST_S = 4;

export type Part = 'chest' | 'head' | 'plate';

export class Target {
  /** The foot of it. */
  public x = 0;
  public z = 0;
  public y = 0;
  public up = true;
  /** 0 standing, 1 flat on the ground. */
  public down = 0;
  /** Since it was hit last (s), for the shake that gives. */
  public shaken = Infinity;
  /** What it has taken so far. */
  public hurt = 0;
  /** What the help for thumbs goes by. */
  public readonly mark: Mark;
  /** Which way its back is, as a heading: away from the player's end of the range. */
  public readonly faces: number;
  /** For a far one that is down, until it gets up (s). */
  public rest = 0;

  constructor(
    public readonly spot: TargetSpot,
    public readonly far = false
  ) {
    this.mark = { x: 0, y: 0, z: 0, radius: spot.kind === 'plate' ? PLATE.radius * (spot.large ?? 1) : BOARD.half.across };
    this.faces = RANGE.heading + (far ? Math.atan2(spot.right, spot.ahead) : 0);
  }
}

export interface Struck {
  target: Target;
  part: Part;
  far: number;
}

export class RangeRound {
  public readonly targets = TARGETS.map((spot) => new Target(spot));
  public readonly all = [...this.targets, ...FAR_TARGETS.map((spot) => new Target(spot, true))];
  /** The clock starts with the first shot. */
  public state: 'ready' | 'on' | 'over' = 'ready';
  public seconds = 0;
  public shots = 0;
  public hits = 0;
  private clock = 0;
  private rest = 0;
  private readonly marks: Mark[] = [];

  /** `height` says how high the ground is. */
  constructor(private readonly height: (x: number, z: number) => number) {
    this.update(0);
  }

  public get left(): number {
    return this.targets.reduce((n, t) => n + (t.up ? 1 : 0), 0);
  }

  public get accuracy(): number {
    return this.shots ? this.hits / this.shots : 0;
  }

  /** Those still standing. Always the same list, filled in again. */
  public standing(): readonly Mark[] {
    this.marks.length = 0;
    for (const t of this.all) if (t.up) this.marks.push(t.mark);
    return this.marks;
  }

  public update(dt: number): void {
    this.clock += dt;
    if (this.state === 'on') this.seconds += dt;
    if (this.state === 'over' && (this.rest -= dt) <= 0) this.again();
    for (const t of this.all) {
      const { ahead, right, slides, kind } = t.spot;
      if (t.far && !t.up && (t.rest -= dt) <= 0) [t.up, t.hurt] = [true, 0];
      // One that is down stays where it fell
      if (slides && t.up) {
        const at = onRange(ahead, right + Math.sin((this.clock / slides.every) * Math.PI * 2) * slides.by);
        [t.x, t.z] = [at.x, at.z];
      } else if (!slides) ({ x: t.x, z: t.z } = onRange(ahead, right));
      t.y = this.height(t.x, t.z);
      t.down = Math.min(1, Math.max(0, t.down + (t.up ? -dt / RISES_S : dt / FALLS_S)));
      t.shaken += dt;
      [t.mark.x, t.mark.y, t.mark.z] = [t.x, t.y + (kind === 'plate' ? (t.spot.high ?? PLATE.middle) : BOARD.chest + 0.08), t.z];
    }
  }

  /** All targets get up, and the next shot starts the clock. */
  public again(): void {
    this.state = 'ready';
    this.seconds = this.shots = this.hits = 0;
    for (const t of this.targets) [t.up, t.hurt] = [true, 0];
  }

  /** A shot at a far target is not part of the round. */
  public shot(far = false): void {
    if (this.state === 'over' || far) return;
    if (this.state === 'ready') this.state = 'on';
    this.shots++;
  }

  /** The first target on a line, if it is closer than `far`. `grow` makes them that much larger, as an angle. */
  public strikes(from: Point, way: Point, far: number, grow: number): Struck | null {
    let best: Struck | null = null;
    for (const target of this.all) {
      if (!target.up) continue;
      const [nx, nz] = [Math.sin(target.faces), -Math.cos(target.faces)];
      const toward = way.x * nx + way.z * nz;
      if (toward < 0.05) continue;
      const t = ((target.x - from.x) * nx + (target.z - from.z) * nz) / toward;
      if (t <= 0 || t >= (best?.far ?? far)) continue;
      const across = (from.x + way.x * t - target.x) * -nz + (from.z + way.z * t - target.z) * nx;
      const { kind, large, high } = target.spot;
      const part = partAt(kind, across, from.y + way.y * t - target.y, grow * t, large, high);
      if (part) best = { target, part, far: t };
    }
    return best;
  }

  /** Counts what one shot has hit, which may be several with a shotgun, and says how many go down. */
  public hit(struck: readonly Struck[], gun: GunInfo): number {
    if (struck.length === 0) return 0;
    if (struck[0].target.far) {
      const { target } = struck[0];
      [target.shaken, target.up, target.rest] = [0, false, FAR_REST_S];
      return 1;
    }
    if (this.state !== 'on') return 0;
    this.hits++;
    let down = 0;
    for (const { target, part, far } of struck) {
      if (target.far) continue;
      target.shaken = 0;
      target.hurt += part === 'plate' ? TAKES : damageAt(gun, far) * (part === 'head' ? HEAD : 1);
      if (!target.up || target.hurt < TAKES) continue;
      target.up = false;
      down++;
    }
    if (this.left === 0) {
      this.state = 'over';
      this.rest = REST_S;
    }
    return down;
  }
}

/** What of a target is there: `across` its middle and `up` from the ground, with `more` around it. */
export function partAt(kind: TargetSpot['kind'], across: number, up: number, more: number, large = 1, high = PLATE.middle): Part | null {
  if (kind === 'plate') return Math.hypot(across, up - high) <= PLATE.radius * large + more ? 'plate' : null;
  if (Math.hypot(across, up - BOARD.head) <= BOARD.headRadius + more * 0.5) return 'head';
  return Math.abs(across) <= BOARD.half.across + more && Math.abs(up - BOARD.chest) <= BOARD.half.up + more ? 'chest' : null;
}
