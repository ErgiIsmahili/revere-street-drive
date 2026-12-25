import type { CarPose, FootPose, PassengerPose, PlayerCard, PlayerId, Pose } from './protocol';
import type { OtherPlayer } from './room';

/** How far behind the sender to draw, in seconds, so that there is nearly always a next pose to move toward. */
const BEHIND = 0.22;
/** How long to guess on when no pose comes, in seconds. */
const GUESS = 0.35;
const KEEP = 24;
/** Moving further than this at once is a jump, not driving (m, and m/s). */
const JUMP = 20;
const TOP_SPEED = 95;

interface Heard {
  at: number;
  pose: Pose;
}

const mix = (a: number, b: number, u: number): number => a + (b - a) * u;
/** Between two directions, the short way around. */
const turn = (a: number, b: number, u: number): number => a + (((((b - a) % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI)) - Math.PI) * u;

/** Somebody else in the room. Turns the poses they send a few times a second into smooth movement. */
export class Friend implements OtherPlayer {
  /** Reused every frame. */
  public pose: Pose | null = null;
  public silence = 0;
  private readonly heard: Heard[] = [];
  private heardAt: number;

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

  /** `at` is when they were there, `now` is now, both on the room's clock. */
  public hear(at: number, pose: Pose, now: number): void {
    const last = this.heard[this.heard.length - 1];
    if (last && at <= last.at) return;
    this.heardAt = now;
    this.heard.push({ at: Math.min(at, now), pose });
    if (this.heard.length > KEEP) this.heard.shift();
  }

  public update(now: number): void {
    this.silence = Math.max(0, now - this.heardAt);
    const { heard } = this;
    if (!heard.length) return;
    const at = now - BEHIND;
    let i = heard.length - 1;
    while (i > 0 && heard[i].at > at) i--;
    const from = heard[i];
    const to = heard[i + 1];
    if (!to) return this.show(from.pose, from.pose, 0, Math.min(GUESS, Math.max(0, at - from.at)));
    const u = Math.min(1, Math.max(0, (at - from.at) / (to.at - from.at)));
    if (from.pose.kind !== to.pose.kind || jumped(from, to)) this.show(u < 1 ? from.pose : to.pose, to.pose, 0, 0);
    else this.show(from.pose, to.pose, u, 0);
  }

  /** `u` of the way between two poses of the same kind, and `ahead` seconds further. */
  private show(a: Pose, b: Pose, u: number, ahead: number): void {
    if (a.kind === 'passenger' || b.kind === 'passenger') {
      this.pose = a;
      return;
    }
    if (this.pose?.kind !== a.kind) this.pose = { ...a };
    const shown = this.pose as Exclude<Pose, PassengerPose>;
    const speed = a.kind === 'train' || b.kind === 'train' ? 0 : mix(a.speed, b.speed, u);
    shown.heading = turn(a.heading, b.heading, u);
    shown.x = mix(a.x, b.x, u) + Math.sin(shown.heading) * speed * ahead;
    shown.y = mix(a.y, b.y, u);
    shown.z = mix(a.z, b.z, u) - Math.cos(shown.heading) * speed * ahead;
    if (shown.kind === 'car' && a.kind === 'car' && b.kind === 'car') blendCar(shown, a, b, u);
    else if (shown.kind === 'foot' && a.kind === 'foot' && b.kind === 'foot') blendFoot(shown, a, b, u);
  }
}

function blendCar(shown: CarPose, a: CarPose, b: CarPose, u: number): void {
  shown.speed = mix(a.speed, b.speed, u);
  shown.steer = mix(a.steer, b.steer, u);
  shown.pitch = mix(a.pitch, b.pitch, u);
  shown.roll = mix(a.roll, b.roll, u);
  const near = u < 0.5 ? a : b;
  shown.braking = near.braking;
  shown.drifting = near.drifting;
  shown.boosting = near.boosting;
  shown.siren = near.siren;
}

function blendFoot(shown: FootPose, a: FootPose, b: FootPose, u: number): void {
  shown.speed = mix(a.speed, b.speed, u);
  shown.jump = mix(a.jump, b.jump, u);
  const near = u < 0.5 ? a : b;
  shown.kit = near.kit;
  shown.racket = near.racket;
  const [from, to] = [a.body.posePhase, b.body.posePhase];
  // A stroke or a shot moves on between two messages; a new one starts at its beginning
  const goesOn = from !== undefined && to !== undefined && to > from && a.body.sportsPose === b.body.sportsPose;
  shown.body = goesOn ? { ...near.body, posePhase: mix(from, to, u) } : near.body;
}

function jumped(from: Heard, to: Heard): boolean {
  if (from.pose.kind === 'passenger' || to.pose.kind === 'passenger') return false;
  const far = Math.hypot(to.pose.x - from.pose.x, to.pose.z - from.pose.z);
  return far > JUMP + TOP_SPEED * (to.at - from.at);
}
