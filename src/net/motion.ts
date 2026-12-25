import type { PassengerPose, Pose } from './protocol';

/** Somebody with a place of their own. A passenger is wherever the driver is. */
export type Placed = Exclude<Pose, PassengerPose>;

export interface Place {
  x: number;
  y: number;
  z: number;
  heading: number;
}

/**
 * How somebody is moving. It goes out with every pose, so that friends can carry on drawing them the same way
 * until they hear more. The sender knows what friends make of it, and only says something again when that gets
 * too far from the truth (pace.ts).
 */
export interface Motion {
  /** m/s to the east and to the south. Cars drift and players sidestep, so it is not always where they face. */
  vx: number;
  vz: number;
  /** Getting faster (+) or slower (-), in m/s². */
  push: number;
  /** Radians a second, clockwise. */
  turn: number;
  /** m/s upward. */
  climb: number;
  /** How fast a shot, a stroke or a dribble goes on: BodyPose.posePhase per second. */
  tempo: number;
}

export const still = (): Motion => ({ vx: 0, vz: 0, push: 0, turn: 0, climb: 0, tempo: 0 });

/** Below this, somebody turning is taken to turn on the spot (m/s). */
const SLOW = 1;
/**
 * For how long somebody is taken to go on getting faster or slower, in seconds. A car does so for a while. On foot it
 * is over in a moment.
 */
const PUSHES = { car: 0.8, foot: 0.08, train: 3 };
/**
 * On foot, a turn faster than this (rad/s) is a turn on the heel, which slows down at this rate (1/s) and does not
 * bend the way they go. Whoever walks in a circle turns more slowly, and faces where they walk.
 */
const HEEL = 3.2;
const HEEL_SLOWS = 11;
const FACING = 0.4;
/** Nobody walks in circles for long (s). */
const CIRCLES = 0.8;

/** Where somebody gets to in `seconds` if they go on the way they were moving. */
export function carryOn(from: Placed, how: Motion, seconds: number, to: Place): void {
  const speed = Math.hypot(how.vx, how.vz);
  const way = Math.atan2(how.vx, -how.vz);
  // Slowing down ends in standing still, not in going backward
  const stops = how.push < 0 ? speed / -how.push : Infinity;
  const pushed = Math.min(seconds, PUSHES[from.kind], stops);
  const far = stops <= pushed ? (speed * pushed) / 2 : speed * seconds + how.push * pushed * (seconds - pushed / 2);
  let bend = 0;
  let turned: number;
  if (from.kind === 'foot') {
    const heel = Math.abs(how.turn) > HEEL;
    turned = how.turn * (heel ? (1 - Math.exp(-HEEL_SLOWS * seconds)) / HEEL_SLOWS : Math.min(seconds, CIRCLES));
    if (!heel && Math.abs(turnBetween(way, from.heading)) < FACING) bend = turned;
  } else {
    // Whoever slows down in a bend stays on the same bend
    turned = bend = speed > SLOW ? (how.turn * far) / speed : how.turn * seconds;
  }
  to.heading = from.heading + turned;
  const straight = Math.abs(bend) > 1e-3 ? (far * Math.sin(bend / 2)) / (bend / 2) : far;
  to.x = from.x + Math.sin(way + bend / 2) * straight;
  to.z = from.z - Math.cos(way + bend / 2) * straight;
  to.y = from.y + (speed > 0.1 ? (how.climb * far) / speed : how.climb * seconds);
}

/** Between two directions, the short way around. */
export const turnBetween = (a: number, b: number): number => Math.atan2(Math.sin(b - a), Math.cos(b - a));

/** How far back to look, in seconds: once for the speed, and twice that for whether it is changing. */
const LOOK = 0.06;
/** Faster than anything here goes (m/s): the player was moved, and did not drive there. */
const JUMP = 120;
/** After a longer pause than this, nothing is known about how they move (s). */
const PAUSE = 0.4;
/** The hardest anyone brakes or takes off, in m/s². Beyond it they hit something, and will not go on like that. */
const HARD = 14;
const SPIN = 20;
const STEEP = 20;
const KEEP = 16;

const within = (n: number, most: number): number => Math.max(-most, Math.min(most, n));

/** Works out how the player is moving from where they were a moment ago. */
export class MotionMeter {
  /** How often they were moved somewhere else at once. Starts again after 99. */
  public leaps = 0;
  /** The last few places, used over and over. `newest` is where the latest is, and `count` how many there are. */
  private readonly past = Array.from({ length: KEEP }, () => ({ x: 0, y: 0, z: 0, heading: 0, at: 0, phase: 0, doing: '' }));
  private newest = 0;
  private count = 0;

  /** Call every frame. `at` is in seconds, and has to be as even as the game's own clock. Writes into `how`. */
  public measure(pose: Placed, at: number, how: Motion): void {
    how.vx = how.vz = how.push = how.turn = how.climb = how.tempo = 0;
    const last = this.past[this.newest];
    if (this.count && Math.hypot(pose.x - last.x, pose.z - last.z) > JUMP * Math.max(0.01, at - last.at)) {
      this.leaps = (this.leaps + 1) % 100;
      this.count = 0;
    }
    if (at <= last.at || at > last.at + PAUSE) this.count = 0;
    const phase = pose.kind === 'foot' ? pose.body.posePhase : undefined;
    const doing = (pose.kind === 'foot' && pose.body.sportsPose) || pose.kind;
    this.newest = (this.newest + 1) % KEEP;
    this.count = Math.min(KEEP, this.count + 1);
    const here = this.past[this.newest];
    here.x = pose.x;
    here.y = pose.y;
    here.z = pose.z;
    here.heading = pose.heading;
    here.at = at;
    here.phase = phase ?? 0;
    here.doing = doing;

    const a = this.back(LOOK);
    const time = at - a.at;
    if (time <= 0) return;
    how.turn = within(turnBetween(a.heading, pose.heading) / time, SPIN);
    how.climb = within((pose.y - a.y) / time, STEEP);
    if (phase !== undefined && a.doing === doing) how.tempo = within((phase - a.phase) / time, SPIN);
    const vx = (pose.x - a.x) / time;
    const vz = (pose.z - a.z) / time;
    const speed = Math.hypot(vx, vz);
    const b = this.back(LOOK * 2);
    if (b.at < a.at) {
      const before = Math.hypot(a.x - b.x, a.z - b.z) / (a.at - b.at);
      how.push = within(((speed - before) * 2) / (at - b.at), HARD);
    }
    if (speed < 0.05) return;
    // That was the speed halfway back to `a`. By now it has changed a little, and so has the direction
    const now = Math.max(0, speed + (how.push * time) / 2) / speed;
    const sin = Math.sin((how.turn * time) / 2);
    const cos = Math.cos((how.turn * time) / 2);
    how.vx = (vx * cos - vz * sin) * now;
    how.vz = (vz * cos + vx * sin) * now;
  }

  /** Where they were `seconds` ago, or at the earliest that is known. */
  private back(seconds: number): (typeof this.past)[number] {
    const now = this.past[this.newest].at;
    let i = this.newest;
    for (let k = 1; k < this.count && now - this.past[i].at < seconds; k++) i = (this.newest - k + KEEP) % KEEP;
    return this.past[i];
  }
}
