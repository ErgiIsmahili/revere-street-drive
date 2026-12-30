import { GUNS, type GunInfo } from '../data/guns';
import { angleTo, ramp } from './smooth';

/**
 * Looking around with a gun in hand: where the player looks, how the gun kicks, how far shots stray, and how much a thumb
 * on glass is helped. No three.js here, so that scripts/verify-aim.mjs can run it.
 *
 * Angles are in radians. A yaw of 0 looks north and grows clockwise, like every heading in the game. A pitch above 0 looks up.
 */

export interface Point {
  x: number;
  y: number;
  z: number;
}

/** Something worth aiming at: its middle, and how far it reaches from there (m). */
export interface Mark extends Point {
  radius: number;
}

/** How much the game helps. Apart from the short swing when a thumb starts to aim, nothing here moves the view for the player. */
export interface Help {
  /** This near a target the view starts to slow down. */
  near: number;
  /** By how much it does right on the target, from 0 to 1. */
  slow: number;
  /** How much of a target's own movement the view goes along with, from 0 to 1. */
  follow: number;
  /** How quickly the view comes closer to the middle of a target while shooting (1/s). */
  pull: number;
  /** Shots that miss by less than this still count. */
  grow: number;
  /** Starting to aim this close to a target swings the view onto it, once. */
  snap: number;
}

/** A thumb hides what it aims at and has no feel for how far it went. A mouse needs none of it. */
export const HELP: Readonly<Record<'touch' | 'mouse', Help>> = {
  touch: { near: 0.075, slow: 0.55, follow: 0.6, pull: 2.6, grow: 0.007, snap: 0.17 },
  mouse: { near: 0, slow: 0, follow: 0, pull: 0, grow: 0, snap: 0 },
};
/** How long that swing takes (s), and how quickly it closes in (1/s). */
const SNAP = { lasts: 0.22, rate: 19 };

/** Radians for each pixel. */
const PER_PIXEL = { touch: 0.0046, mouse: 0.0021 };
/** A quick swipe turns further than a slow one of the same length, so that turning around takes one: from this many pixels a second, up to that many. */
const SWIPE = { from: 500, to: 2200, more: 0.75 };
/** Looking through the sights, everything is larger, so the view turns slower: this much, and more so the closer the gun looks. */
const ZOOMED = { pace: 0.6, closer: 0.8 };
const HIGHEST = 1.2;
const LOWEST = -1.0;
/** Targets further away than this get no help (m), or than the gun has its full power. */
const HELPS_TO = 70;

/** How quickly the kick of a shot comes back down, and the crosshair closes again (1/s). How much there is of both depends on the gun. */
const SETTLES = { kick: 9, stray: 5.5 };

export interface AimNow {
  /** Where the eye is. */
  eye: Point;
  marks: readonly Mark[];
  help: Help;
  zoomed: boolean;
  /** How fast the player moves, 0 standing still to 1 running. */
  moving: number;
  /** The player is doing something: turning, walking or shooting. Whoever lets go of everything is left alone. */
  busy: boolean;
  shooting: boolean;
}

export class Aim {
  public yaw = 0;
  public pitch = 0;
  /** What is in hand. */
  public gun: GunInfo = GUNS[0];
  /** What the gun does to the view right now. */
  private climb = 0;
  private sway = 0;
  private bloom = 0;
  private moving = 0;
  private zoomed = false;
  /** Pixels since the last update. */
  private dx = 0;
  private dy = 0;
  private by: 'touch' | 'mouse' = 'mouse';
  /** The target being helped with, and where it was. */
  private mark: Mark | null = null;
  private markYaw = 0;
  private markPitch = 0;
  /** Swinging onto a target, for so much longer (s). */
  private swing = 0;
  private swingTo: Mark | null = null;

  constructor(private readonly dice: () => number = Math.random) {}

  /** The mouse or the thumb has moved by so many pixels. */
  public look(dx: number, dy: number, by: 'touch' | 'mouse'): void {
    this.dx += dx;
    this.dy += dy;
    this.by = by;
  }

  /** Looks this way at once, without anything left from before. */
  public face(yaw: number, pitch = 0): void {
    this.yaw = yaw;
    this.pitch = pitch;
    this.climb = this.sway = this.bloom = this.dx = this.dy = 0;
    this.mark = this.swingTo = null;
  }

  /** The player starts to aim: if there is a target close to the crosshair, the view goes there. */
  public snap(eye: Point, marks: readonly Mark[], help: Help): void {
    this.swingTo = help.snap > 0 ? (this.closest(eye, marks, help.snap)?.mark ?? null) : null;
    this.swing = SNAP.lasts;
  }

  /** Which way the crosshair points, kick included. */
  public get lookYaw(): number {
    return this.yaw + this.sway;
  }

  public get lookPitch(): number {
    return Math.min(HIGHEST, Math.max(LOWEST, this.pitch + this.climb));
  }

  /** How far off the middle a shot may go right now. The crosshair opens by as much. */
  public get stray(): number {
    const { still, running, aiming } = this.gun.stray;
    return (still + (running - still) * this.moving + this.bloom) * (this.zoomed ? aiming : 1);
  }

  /** What is a little next to a target is a lot through a scope. */
  public get narrow(): number {
    return this.zoomed ? this.gun.zoom : 1;
  }

  public update(dt: number, { eye, marks, help, zoomed, moving, busy, shooting }: AimNow): void {
    this.zoomed = zoomed;
    this.moving += (moving - this.moving) * (1 - Math.exp(-9 * dt));
    this.climb *= Math.exp(-SETTLES.kick * dt);
    this.sway *= Math.exp(-SETTLES.kick * dt);
    this.bloom *= Math.exp(-SETTLES.stray * dt);

    if (this.swingTo) {
      const { yaw, pitch } = wayTo(eye, this.swingTo);
      const share = 1 - Math.exp(-SNAP.rate * dt);
      this.yaw += angleTo(this.yaw, yaw) * share;
      this.pitch += (pitch - this.pitch) * share;
      // A thumb that moves on is not held back
      if ((this.swing -= dt) <= 0 || Math.hypot(this.dx, this.dy) > 14) this.swingTo = null;
    }

    const within = help.near * this.narrow;
    const near = within > 0 ? this.closest(eye, marks, within) : null;
    let close = 0;
    if (near) {
      const { mark, yaw, pitch, off } = near;
      close = 1 - ramp(off, 0, within);
      if (mark === this.mark && busy) {
        // Goes along with whatever moves past, and with the player's own steps to the side
        this.yaw += angleTo(this.markYaw, yaw) * help.follow * close;
        this.pitch += (pitch - this.markPitch) * help.follow * close;
      }
      if (shooting) {
        const share = (1 - Math.exp(-help.pull * dt)) * close;
        this.yaw += angleTo(this.yaw, yaw) * share;
        this.pitch += (pitch - this.pitch) * share;
      }
      [this.mark, this.markYaw, this.markPitch] = [mark, yaw, pitch];
    } else this.mark = null;

    if (this.dx || this.dy) {
      const pace = Math.hypot(this.dx, this.dy) / Math.max(dt, 1 / 240);
      const quick = this.by === 'touch' ? 1 + SWIPE.more * ramp(pace, SWIPE.from, SWIPE.to) : 1;
      const turn = PER_PIXEL[this.by] * quick * (zoomed ? ZOOMED.pace * this.gun.zoom ** ZOOMED.closer : 1) * (1 - help.slow * close);
      this.yaw += this.dx * turn;
      this.pitch -= this.dy * turn;
      this.dx = this.dy = 0;
    }
    this.yaw = angleTo(0, this.yaw);
    this.pitch = Math.min(HIGHEST, Math.max(LOWEST, this.pitch));
  }

  /** A shot has gone off. */
  public kick(): void {
    const { kick, stray } = this.gun;
    const less = this.zoomed ? 0.7 : 1;
    this.climb += kick.up * less;
    this.sway += (this.dice() * 2 - 1) * kick.aside * less;
    this.pitch += kick.stays * less;
    this.bloom = Math.min(stray.most - stray.still, this.bloom + stray.each);
  }

  /** Which way the next shot goes, as a way of length 1: somewhere inside the crosshair, whose middle points this way. */
  public shot(out: Point, yaw = this.lookYaw, pitch = this.lookPitch): Point {
    const far = this.stray * Math.sqrt(this.dice());
    const around = this.dice() * Math.PI * 2;
    return wayOf(yaw + (Math.cos(around) * far) / Math.cos(pitch), pitch + Math.sin(around) * far, out);
  }

  /** The target closest to the crosshair, and how far off its edge that is. */
  private closest(eye: Point, marks: readonly Mark[], within: number): { mark: Mark; yaw: number; pitch: number; off: number } | null {
    let best: { mark: Mark; yaw: number; pitch: number; off: number } | null = null;
    for (const mark of marks) {
      const { yaw, pitch, far } = wayTo(eye, mark);
      if (far > Math.max(HELPS_TO, this.gun.full) || far < 0.5) continue;
      const off = Math.max(0, Math.hypot(angleTo(this.yaw, yaw) * Math.cos(this.pitch), pitch - this.pitch) - Math.atan(mark.radius / far));
      if (off < within && (!best || off < best.off)) best = { mark, yaw, pitch, off };
    }
    return best;
  }
}

/** Which way something is, and how far. */
function wayTo(eye: Point, to: Point): { yaw: number; pitch: number; far: number } {
  const [x, y, z] = [to.x - eye.x, to.y - eye.y, to.z - eye.z];
  const flat = Math.hypot(x, z);
  return { yaw: Math.atan2(x, -z), pitch: Math.atan2(y, flat), far: Math.hypot(flat, y) };
}

/** The way of length 1 for a yaw and a pitch. */
export function wayOf(yaw: number, pitch: number, out: Point): Point {
  const flat = Math.cos(pitch);
  out.x = Math.sin(yaw) * flat;
  out.y = Math.sin(pitch);
  out.z = -Math.cos(yaw) * flat;
  return out;
}

/** A tap this long before the gun is ready again still counts (s). */
const EARLY = 0.2;

/** The trigger of one gun and what is left in it. */
export class Trigger {
  public rounds: number;
  /** Seconds until it is loaded again, 0 when it is. */
  public loading = 0;
  private since = Infinity;
  private asked = Infinity;

  constructor(public readonly gun: GunInfo) {
    this.rounds = gun.rounds;
  }

  /** How far loading has come, from 0 to 1, or null when it is loaded. */
  public get loaded(): number | null {
    return this.loading > 0 ? 1 - this.loading / this.gun.reload : null;
  }

  /** It is put away: nothing that was asked of it still happens, and loading starts over the next time. */
  public rest(): void {
    this.loading = 0;
    this.asked = Infinity;
  }

  /** Full again at once. */
  public fill(): void {
    this.rounds = this.gun.rounds;
    this.loading = 0;
  }

  /** The trigger goes down. */
  public press(): void {
    this.asked = 0;
  }

  public reload(): boolean {
    if (this.loading > 0 || this.rounds === this.gun.rounds) return false;
    this.loading = this.gun.reload;
    return true;
  }

  /** Whether a shot goes off now. `ready` is false while the gun is not up. An empty gun loads by itself. */
  public update(dt: number, held: boolean, ready: boolean): boolean {
    this.since += dt;
    const wants = held || this.asked <= EARLY;
    const tapped = this.asked <= EARLY;
    this.asked += dt;
    if (this.loading > 0) {
      this.loading = Math.max(0, this.loading - dt);
      if (this.loading > 0) return false;
      this.rounds = this.gun.rounds;
    }
    if (this.rounds === 0) {
      this.reload();
      return false;
    }
    const { held: every, tapped: soonest } = this.gun;
    if (!wants || !ready || this.since < (tapped ? soonest : every) - 1e-6) return false;
    // Also at few frames a second as many shots a minute
    this.since = held && !tapped && this.since < every + dt ? this.since - every : 0;
    this.asked = Infinity;
    this.rounds--;
    return true;
  }
}

/** How far a line from a point goes before it reaches the ground (m), at most `far`. `height` says how high the ground is. */
export function toGround(from: Point, way: Point, far: number, height: (x: number, z: number) => number): number {
  const above = (t: number): number => from.y + way.y * t - height(from.x + way.x * t, from.z + way.z * t);
  if (above(0) < 0) return 0;
  let last = 0;
  for (let t = 1.5; ; t = Math.min(far, t + 1.5)) {
    if (above(t) < 0) {
      let [over, under] = [last, t];
      for (let i = 0; i < 7; i++) {
        const middle = (over + under) / 2;
        if (above(middle) < 0) under = middle;
        else over = middle;
      }
      return under;
    }
    if (t >= far) return far;
    last = t;
  }
}
