import { Friend } from '../net/friend';
import { MotionMeter, still, type Motion } from '../net/motion';
import { PosePace } from '../net/pace';
import type { FootPose, LookChoice, PlayerId } from '../net/protocol';
import { packPose, unpackPose, type PackedPose, type Shown } from '../net/wire';
import type { Throw } from './hoopsFlight';
import type { PassNews } from './hoopsTeam';
import type { PlayerOnFoot } from './playerOnFoot';

/**
 * What friends nearby see of a game against the bot or against people of the story: everybody made up, the ball while
 * nobody holds it, and the score. The player's own device plays all of them, and shows them to the others the way it
 * shows the player (src/net/pace.ts): only when what the others draw would go wrong. Friends who play along see the
 * game through this as well.
 */

/** Somebody in the game. */
export interface CastInfo {
  seat: number;
  name: string;
  look: LookChoice;
  height?: number;
  /** A player, whom the others see anyway. Left out for everybody made up. */
  id?: PlayerId;
}

/** The ball while nobody holds it: a shot, `count` of them so far, or a pass. `t` is for how long it has been on its way (s). */
export type LooseBall = { count: number; flight: Throw; hold: number; t: number } | { pass: PassNews; t: number };

/** At most this often, and at least (s). */
const OFTEN = 1 / 12;
const SELDOM = 0.8;
/** Who they are is said this often, for whoever comes by (s). */
const INTRODUCE = 3;

const mm = (n: number): number => Math.round(n * 1000) / 1000;

/** Decides what the others have to hear, on the device that plays the game. */
export class CourtTeller {
  private readonly known = new Map<number, { meter: MotionMeter; how: Motion; pace: PosePace }>();
  private time = 0;
  private saidAt = -9;
  private introducedAt = -9;
  private ball = '';

  constructor(
    private readonly match: string,
    /** Its place in the world's list. */
    private readonly court: number
  ) {}

  /** Every frame. `away` is how far the nearest friend is (m). Null while there is nothing to say. */
  public tell(dt: number, view: NonNullable<ReturnType<PlayerOnFoot['onView']>>, cast: readonly CastInfo[], score: readonly [number, number], away: number): Shown | null {
    this.time += dt;
    const { time } = this;
    const since = time - this.saidAt;
    const due: { pose: FootPose; seat: number; stunned: boolean; quiet: () => number; how: Motion; leaps: () => number }[] = [];
    for (const { seat, bot } of view.bots) {
      let one = this.known.get(seat);
      if (!one) this.known.set(seat, (one = { meter: new MotionMeter(), how: still(), pace: new PosePace() }));
      const { meter, how, pace } = one;
      const { x, z, heading, jump, velX, velZ, actor } = bot;
      const pose: FootPose = { kind: 'foot', x, y: view.floorY, z, heading, speed: Math.hypot(velX, velZ), jump, kit: true, racket: false, body: actor.lastPose };
      meter.measure(pose, time, how);
      if (since >= OFTEN && pace.due(pose, how, time, away)) due.push({ pose, seat, stunned: bot.stunned > 0, how, quiet: () => pace.told(pose, how, time, away), leaps: () => meter.leaps });
    }
    const ball = !view.ball ? '' : 'pass' in view.ball ? `p${view.ball.pass.from}${view.ball.pass.to}` : `a${view.count}`;
    if (since < OFTEN || (!due.length && ball === this.ball && since < SELDOM)) return null;
    this.saidAt = time;
    this.ball = ball;
    const introduce = time - this.introducedAt > INTRODUCE;
    if (introduce) this.introducedAt = time;
    return {
      part: 'court',
      m: this.match,
      c: this.court,
      s: score,
      b: due.map(({ seat, stunned, pose, how, quiet, leaps }) => [seat, stunned ? 1 : 0, packPose({ pose, how, quiet: quiet(), leaps: leaps() })]),
      f: view.ball && ('pass' in view.ball ? { p: view.ball.pass, t: mm(view.ball.t) } : { n: view.count, a: view.ball.flight.from.map(mm), v: view.ball.flight.v.map(mm), h: mm(view.ball.hold), t: mm(view.ball.t) }),
      ...(introduce && { w: cast.map(({ seat, name, look, height, id }) => [seat, name, look.person, look.shirt ?? null, height ?? null, id ?? null]) }),
    };
  }

  /** Somebody new comes by, who knows nothing yet. */
  public again(): void {
    this.introducedAt = -9;
    for (const { pace } of this.known.values()) pace.forget();
  }

  /** The game is over. */
  public over(): Shown {
    return { part: 'court', m: this.match, c: null };
  }
}

/** Somebody made up, as a friend's device sees them. */
export interface CastMember extends CastInfo {
  readonly friend: Friend;
  stunned: boolean;
}

const seconds = (v: unknown, most: number): number => (typeof v === 'number' && v >= 0 && v <= most ? v : 0);
const isPoint = (v: unknown): v is [number, number, number] => Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Math.abs(n) < 60);

/** What a friend's device has said about their game so far. */
export class CourtCast {
  /** Everybody made up, and the players, by their seat. */
  public readonly people = new Map<number, CastMember>();
  public readonly players = new Map<number, PlayerId>();
  public court = -1;
  public score: readonly [number, number] = [0, 0];
  /** What was said about the ball last, and when (s, on the room's clock). */
  public ball: LooseBall | null = null;
  public ballAt = 0;
  /** When anything was said (s). */
  public heardAt: number;

  constructor(
    public readonly match: string,
    now: number,
    private readonly readPass: (raw: Record<string, unknown>) => PassNews | null
  ) {
    this.heardAt = now;
  }

  /** `at` is when it was sent. Everything in it comes from another device, so it is checked. */
  public hear({ c, s, b, f, w }: Shown, at: number, now: number): void {
    this.heardAt = now;
    if (Number.isInteger(c)) this.court = c as number;
    if (Array.isArray(s) && s.length === 2 && s.every((n) => Number.isInteger(n) && n >= 0 && n < 100)) this.score = [s[0], s[1]];
    if (Array.isArray(w)) for (const one of w.slice(0, 6)) this.introduce(one, now);
    this.ball = readBall(f, this.readPass);
    this.ballAt = at;
    if (!Array.isArray(b)) return;
    for (const one of b.slice(0, 6)) {
      if (!Array.isArray(one)) continue;
      const member = this.people.get(one[0] as number);
      const said = member && unpackPose(one[2] as PackedPose);
      if (!member || said?.pose.kind !== 'foot') continue;
      member.friend.hear({ ...said, at }, now);
      member.stunned = one[1] === 1;
    }
  }

  public update(now: number): void {
    for (const { friend } of this.people.values()) friend.update(now);
  }

  public poseOf(seat: number): FootPose | null {
    const pose = this.people.get(seat)?.friend.pose;
    return pose?.kind === 'foot' ? pose : null;
  }

  /** How many play on each side. */
  public get size(): number {
    return Math.ceil((Math.max(0, ...this.people.keys(), ...this.players.keys()) + 1) / 2);
  }

  private introduce(raw: unknown, now: number): void {
    if (!Array.isArray(raw)) return;
    const [seat, name, person, shirt, height, id] = raw as unknown[];
    if (!Number.isInteger(seat) || (seat as number) < 0 || (seat as number) > 5) return;
    if (typeof id === 'string') {
      this.players.set(seat as number, id.slice(0, 32));
      this.people.delete(seat as number);
      return;
    }
    this.players.delete(seat as number);
    if (typeof name !== 'string' || typeof person !== 'string' || !/^\w{1,32}$/.test(person)) return;
    const look: LookChoice = typeof shirt === 'string' && /^#[0-9a-f]{6}$/i.test(shirt) ? { person, shirt } : { person };
    const known = this.people.get(seat as number);
    if (known && known.name === name && known.look.person === person && known.look.shirt === look.shirt) return;
    const card = { id: `seat${seat}`, name: name.slice(0, 20), look, vehicle: { car: 'camry', paint: null }, park: { won: 0, streak: 0 } };
    this.people.set(seat as number, {
      seat: seat as number,
      name: card.name,
      look,
      height: typeof height === 'number' && height > 1.4 && height < 2.3 ? height : undefined,
      friend: new Friend(card, 0, false, now),
      stunned: false,
    });
  }
}

function readBall(raw: unknown, readPass: (raw: Record<string, unknown>) => PassNews | null): LooseBall | null {
  if (!raw || typeof raw !== 'object') return null;
  const { p, n, a, v, h, t } = raw as Record<string, unknown>;
  if (p && typeof p === 'object') {
    const pass = readPass(p as Record<string, unknown>);
    return pass && { pass, t: seconds(t, 3) };
  }
  if (!Number.isInteger(n) || !isPoint(a) || !isPoint(v)) return null;
  return { count: n as number, flight: { from: a, v }, hold: seconds(h, 1.5), t: seconds(t, 15) };
}
