import { carryOn, turnBetween, type Motion, type Place, type Placed } from './motion';
import type { CarPose, FootPose, PlayerCard, PlayerId, Pose } from './protocol';
import type { OtherPlayer } from './room';

/** One message about where somebody is. */
export interface Heard {
  /** When they were there, on the room's clock. */
  at: number;
  pose: Pose;
  how: Motion;
  /** How long they may say nothing after this although all is well, in seconds. */
  quiet: number;
  /** Goes up each time they are moved somewhere else at once, instead of getting there by themselves. */
  leaps: number;
}

/**
 * How far behind them to draw, in seconds: a little more than most messages take to get here. On a bad line that is
 * long, but guessing instead looks worse: people on foot turn before the news of it is here, and slide back.
 */
const MARGIN = 0.035;
const LEAST_BEHIND = 0.09;
const MOST_BEHIND = 0.7;
const COUNTED = 24;
/** While that is being adjusted, they are drawn this much faster or slower. Too little to notice. */
const ADJUST = 0.08;
/** A message may be this late before they are taken to have gone quiet, and then they roll out like this (s). */
const LATE = 0.3;
const ROLL_OUT = 0.6;
/** How fast a wrong guess is put right (1/s), and never by moving them backward at more than a creep (m/s). */
const SETTLE = { car: 12, foot: 30, train: 6 };
const CREEP = 0.15;
/** On foot that only goes for a step or so, since being meters off at a court looks worse than a quick slide (m/s for each m² they are off). */
const SLIDE = 4;
/** Being off by more than this looks better as a jump (m). */
const SNAP = 14;
/** Messages kept: what the fastest player says in the time they are drawn behind, and after a lost packet all at once. */
const KEEP = 32;

const nowhere = (): Place => ({ x: 0, y: 0, z: 0, heading: 0 });
const STILL = nowhere();
const mix = (a: number, b: number, u: number): number => a + (b - a) * u;
const within = (n: number, least: number, most: number): number => Math.max(least, Math.min(most, n));

/** Somebody else in the room. Turns the few messages about where they are into smooth movement. */
export class Friend implements OtherPlayer {
  /** Reused every frame. */
  public pose: Pose | null = null;
  public silence = 0;
  public lost = false;
  private readonly heard: Heard[] = [];
  private heardAt: number;
  /** How late the last few messages were. */
  private readonly delays: number[] = [];
  /** How far behind them they are drawn, and how far would be right. */
  private behind = 0;
  private wanted = 0;
  private updatedAt = 0;
  /** The moment of theirs that is drawn right now. */
  private shownAt = 0;
  /** What is drawn, minus where they are now known to have been then, and how fast that changes. Goes back to nothing. */
  private readonly off = nowhere();
  private readonly easing = nowhere();
  private readonly was = nowhere();
  private readonly is = nowhere();

  constructor(
    public card: PlayerCard,
    public slot: number,
    public away: boolean,
    now: number
  ) {
    this.heardAt = now;
  }

  public get id(): PlayerId {
    return this.card.id;
  }

  /** `now` is on the room's clock, like `heard.at`. */
  public hear(heard: Heard, now: number): void {
    const last = this.heard[this.heard.length - 1];
    if (heard.at > now + 1) heard.at = now;
    this.heardAt = now;
    this.listen(now - heard.at);
    // What is on screen stays where it is and keeps its speed, and only then goes over to what is known now
    const { off, easing, was, is } = this;
    if (this.pose?.kind === 'foot') Object.assign(easing, STILL); // people do turn on their heel
    const kind = this.pose && this.speedAt(this.shownAt, was, easing, 1);
    // They arrive in order, so an earlier time means that their clock was put right
    if (last && heard.at <= last.at) this.heard.length = 0;
    this.heard.push(heard);
    if (this.heard.length > KEEP) this.heard.shift();
    if (!kind || this.speedAt(this.shownAt, is, easing, -1) !== kind) return this.letGo();
    off.x += was.x - is.x;
    off.y += was.y - is.y;
    off.z += was.z - is.z;
    off.heading += turnBetween(is.heading, was.heading);
    if (Math.hypot(off.x, off.z) > SNAP) this.letGo();
  }

  /** Call every frame, so that `pose` is where to draw them now. */
  public update(now: number): void {
    const { heard } = this;
    const last = heard[heard.length - 1];
    this.silence = Math.max(0, now - this.heardAt - (last?.quiet ?? 0) - LATE);
    if (!last) return;
    const dt = within(now - this.updatedAt, 0, 0.25);
    this.updatedAt = now;
    this.behind += within(this.wanted - this.behind, -ADJUST * dt, ADJUST * dt);
    const before = this.shownAt;
    // Never back in time, unless the clock itself was put right
    this.shownAt = before - (now - this.behind) > 1 ? now - this.behind : Math.max(before, now - this.behind);

    let i = heard.length - 1;
    while (i > 0 && heard[i].at > this.shownAt) i--;
    const from = heard[i];
    if (from.pose.kind === 'passenger') {
      this.pose = from.pose;
      return this.letGo();
    }
    if (this.pose?.kind !== from.pose.kind) {
      this.pose = from.pose.kind === 'foot' ? { ...from.pose, body: { ...from.pose.body } } : { ...from.pose };
      this.letGo();
    }
    const shown = this.pose as Placed;
    this.find(before, this.was);
    this.find(this.shownAt, this.is);
    this.settle(dt, shown.kind);
    shown.x = this.is.x + this.off.x;
    shown.y = this.is.y + this.off.y;
    shown.z = this.is.z + this.off.z;
    shown.heading = this.is.heading + this.off.heading;
    this.fillIn(shown, from, heard[i + 1]);
  }

  /** Where they were at a moment of theirs, and as what. Null for a passenger, who has no place of their own. */
  private find(at: number, to: Place): Placed['kind'] | null {
    const { heard } = this;
    let i = heard.length - 1;
    while (i > 0 && heard[i].at > at) i--;
    const a = heard[i];
    const b = heard[i + 1];
    if (!a || a.pose.kind === 'passenger') return null;
    if (b && b.pose.kind === a.pose.kind && b.leaps === a.leaps) between(a, b, within((at - a.at) / (b.at - a.at), 0, 1), to);
    else carryOn(a.pose, a.how, rollOut(at - a.at, a.quiet), to);
    return a.pose.kind;
  }

  /** The things about a car or a body that friends can see, besides the place. */
  private fillIn(shown: Placed, a: Heard, b: Heard | undefined): void {
    const same = b?.pose.kind === a.pose.kind ? b : undefined;
    const since = Math.max(0, this.shownAt - a.at);
    const u = same ? Math.min(1, since / (same.at - a.at)) : 0;
    const going = same ? 1 : Math.exp(-Math.max(0, since - a.quiet - LATE) / ROLL_OUT);
    if (shown.kind === 'car') fillCar(shown, a.pose as CarPose, (same ?? a).pose as CarPose, u, going);
    else if (shown.kind === 'foot') fillFoot(shown, a.pose as FootPose, (same ?? a).pose as FootPose, u, going, a.how.tempo * since);
  }

  /** Like find(), and adds how fast that was changing to `speed`, `sign` times. */
  private speedAt(at: number, to: Place, speed: Place, sign: 1 | -1): Placed['kind'] | null {
    const { x, y, z, heading } = this.find(at - 0.01, to) ? to : STILL;
    const kind = this.find(at, to);
    speed.x += (to.x - x) * 100 * sign;
    speed.y += (to.y - y) * 100 * sign;
    speed.z += (to.z - z) * 100 * sign;
    speed.heading += turnBetween(heading, to.heading) * 100 * sign;
    return kind;
  }

  /**
   * Works off the difference between what was drawn and what is known now, softly at both ends. Along the way
   * they are going, slowly enough that nobody stops or slides backward because of it.
   */
  private settle(dt: number, kind: Placed['kind']): void {
    const { off, is, was } = this;
    const { x, z } = off;
    const slide = kind === 'foot' ? SLIDE * (x * x + z * z) * dt : 0;
    const speed = SETTLE[kind];
    this.ease('x', dt, speed);
    this.ease('y', dt, speed);
    this.ease('z', dt, speed);
    this.ease('heading', dt, speed);
    const step = Math.hypot(is.x - was.x, is.z - was.z);
    if (step < 1e-4) return;
    const wx = (is.x - was.x) / step;
    const wz = (is.z - was.z) / step;
    const along = (off.x - x) * wx + (off.z - z) * wz;
    const over = along - within(along, -(step * 0.6 + CREEP * dt + slide), step * 0.6 + (2 + Math.hypot(off.x, off.z) * 2) * dt + slide);
    off.x -= over * wx;
    off.z -= over * wz;
  }

  private ease(key: keyof Place, dt: number, speed: number): void {
    const { off, easing } = this;
    const pull = (easing[key] + off[key] * speed) * dt;
    const less = Math.exp(-speed * dt);
    off[key] = (off[key] + pull) * less;
    easing[key] = (easing[key] - pull * speed) * less;
  }

  private letGo(): void {
    Object.assign(this.off, STILL);
    Object.assign(this.easing, STILL);
  }

  /** Being behind by what nine messages out of ten take is enough. For the others, a guess does. */
  private listen(late: number): void {
    const { delays } = this;
    if (late > 5) return; // said long ago, before the player came in
    delays.push(late);
    if (delays.length > COUNTED) delays.shift();
    const usual = [...delays].sort((a, b) => a - b)[Math.floor((delays.length - 1) * 0.9)];
    this.wanted = within(usual + MARGIN, LEAST_BEHIND, MOST_BEHIND);
    if (delays.length === 1) this.behind = this.wanted;
  }
}

/** They go on for as long as it is normal to hear nothing, and then roll to a stop. */
function rollOut(seconds: number, quiet: number): number {
  const over = seconds - quiet - LATE;
  return over <= 0 ? Math.max(0, seconds) : quiet + LATE + ROLL_OUT * (1 - Math.exp(-over / ROLL_OUT));
}

/** A curve through both places that leaves the first and reaches the second the way they were moving there. */
function between(a: Heard, b: Heard, u: number, to: Place): void {
  const p = a.pose as Placed;
  const q = b.pose as Placed;
  const time = b.at - a.at;
  const dx = q.x - p.x;
  const dy = q.y - p.y;
  const dz = q.z - p.z;
  const far = Math.hypot(dx, dz);
  // More speed than the distance has room for means they hit something on the way
  const leave = (u * u * u - 2 * u * u + u) * time * atMost(Math.hypot(a.how.vx, a.how.vz) * time, far * 3);
  const reach = (u * u * u - u * u) * time * atMost(Math.hypot(b.how.vx, b.how.vz) * time, far * 3);
  const part = u * u * (3 - 2 * u);
  to.x = p.x + dx * part + a.how.vx * leave + b.how.vx * reach;
  to.z = p.z + dz * part + a.how.vz * leave + b.how.vz * reach;
  to.y = p.y + dy * part + a.how.climb * leave + b.how.climb * reach;
  const turned = turnBetween(p.heading, q.heading);
  const most = Math.abs(turned) * 3 + 0.1;
  const start = within(a.how.turn * time, -most, most);
  const end = within(b.how.turn * time, -most, most);
  to.heading = p.heading + turned * part + start * (u * u * u - 2 * u * u + u) + end * (u * u * u - u * u);
}

const atMost = (n: number, most: number): number => (n > most ? most / n : 1);

function fillCar(shown: CarPose, a: CarPose, b: CarPose, u: number, going: number): void {
  shown.speed = mix(a.speed, b.speed, u) * going;
  shown.steer = mix(a.steer, b.steer, u);
  shown.pitch = mix(a.pitch, b.pitch, u);
  shown.roll = mix(a.roll, b.roll, u);
  const near = u < 0.5 ? a : b;
  shown.braking = near.braking;
  shown.drifting = near.drifting;
  shown.boosting = near.boosting;
  shown.siren = near.siren;
}

function fillFoot(shown: FootPose, a: FootPose, b: FootPose, u: number, going: number, gone: number): void {
  shown.speed = mix(a.speed, b.speed, u) * going;
  shown.jump = mix(a.jump, b.jump, u) * going * going;
  shown.kit = a.kit;
  shown.racket = a.racket;
  const { body } = shown;
  Object.assign(body, a.body);
  // Nobody runs on the spot after their messages stopped
  if (going < 0.4) body.anim = 'idle';
  if (a.body.posePhase === undefined) return;
  // A stroke or a shot goes on between two messages. A new one starts at its beginning
  const to = b.body.posePhase;
  const goesOn = u > 0 && to !== undefined && to > a.body.posePhase && a.body.sportsPose === b.body.sportsPose;
  body.posePhase = goesOn ? mix(a.body.posePhase, to, u) : a.body.posePhase + gone;
}
