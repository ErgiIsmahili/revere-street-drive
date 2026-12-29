import * as THREE from 'three';
import type { HalfCourt } from './halfCourt';
import { GUARD_SPOT, TOP_OF_KEY } from './halfCourt';
import { HoopsBot, type BotView, type Trick } from './hoopsBot';
import type { HoopsMatch, Side } from './hoopsMatch';
import { otherSide } from './hoopsMatch';
import { Puppet } from './hoopsPuppet';
import { characterOf } from './looks';
import type { BasketballHoop } from './parksAndCourts';
import { SEAL_PUSH, seals, type Rebound } from './rebound';
import type { MadeUp, MatchSetup } from './sportMatch';

/** Somebody else on the floor. Friends who play along are played on their own devices, and seen here as a Puppet. */
export type Other = HoopsBot | Puppet;
/** Somebody on the floor: the player, or one of the others. */
export type Who = 'me' | Other;

/** What another device says about something that has happened there: who did it, and what goes with that. */
export interface Note {
  /** Everybody by their seat, see CrewLink in sportMatch.ts. */
  who: number;
  /** Whoever passed to them just before. */
  helper: number | null;
  /** For a check: where everybody stands, by seat. */
  spots: readonly (readonly [x: number, z: number, heading: number])[] | null;
}

/** A pass as friends have to know it. */
export interface PassNews {
  from: number;
  to: number;
  /** Who gets it instead, and where on the way, from 0 to 1. */
  thief: number | null;
  until: number;
  seconds: number;
}

/** What the others go by when they guard somebody or are guarded by them. */
export interface Body {
  x: number;
  z: number;
  velX: number;
  velZ: number;
  jump: number;
  /** How long they have been going up for a shot (s). */
  rising: number;
  /** They stay low in front of whoever they guard. */
  guarding: boolean;
  /** They went for a move and are out of the way for a moment. */
  shaken: boolean;
  /** Both hands up. */
  handsUp: boolean;
  /** Height of the ball in their dribble, from 0 on the floor to 1 in the hand. */
  dribble: number;
}

/** What only somebody with teammates has to know. */
export interface TeamView {
  /** The one of them who can do the most with a pass right now, or who asks for one. */
  mate: { x: number; z: number };
  /** How open that one is, from 0 to 1. */
  free: number;
  /** That one asks for the ball. */
  calls: boolean;
  /** Whoever has the ball, on either side, or where a pass is going. */
  carrier: { x: number; z: number };
  /** It guards the one with the ball. */
  onBall: boolean;
  /** The one with the ball has got past whoever guards them, and this is the closest one who can still help. */
  beaten: boolean;
  /** A pass to it is on its way. */
  catching: boolean;
  /** How far the closest one of the other side is from a point (m). */
  room(x: number, z: number): number;
  /** How far the closest teammate without the ball is from a point, or from where they are going (m). */
  elbows(x: number, z: number): number;
  pass(): void;
}

/** The ball on its way from one to another. */
interface Pass {
  from: THREE.Vector3;
  /** Who it is meant for, and who gets it when somebody has read it. */
  to: Who;
  thief: Other | null;
  /** Where on the way the thief gets it, from 0 to 1. */
  until: number;
  at: number;
  seconds: number;
}

/** How fast a pass flies (m/s), and how long it takes at least and at most (s). */
const PASS = { speed: 12.5, least: 0.2, most: 0.75 };
/** From this close to its way a defender may get a hand on a pass (m). */
const LANE = 0.95;
/** Bodies stay this far apart (m), and once they are closer they get apart again this fast (m/s). */
export const BODY_M = 0.9;
export const APART_MPS = 5;
/** Two of them trade who they guard only when that is so much shorter for both together, and not more often than this (m, s). */
const SWITCH = { saves: 1.6, every: 1.1 };
/** Asking for the ball lasts this long (s). */
const CALL = 1.3;
/** Whoever is as open as somebody else gets the ball sooner when they are the player. */
const PLAYER_FIRST = 0.15;
/** Behind the arc on both sides of the ball, for a check: how far out and to the side (m), with whoever guards them. */
const WINGS = [
  { out: 4.6, side: 4.4, guard: { out: 3, side: 3 } },
  { out: 5.2, side: -4.6, guard: { out: 3.4, side: -3.1 } },
];

/**
 * How much somebody bothers the one with the ball, from 0 to 1: by being near, in front, low, and with their hands up.
 */
export function coverOf(d: Pick<Body, 'x' | 'z' | 'guarding' | 'handsUp'>, x: number, z: number, hoop: BasketballHoop): number {
  const away = Math.hypot(d.x - x, d.z - z);
  const [rimX, rimZ] = [hoop.rimPos.x - x, hoop.rimPos.z - z];
  const between = (rimX * (d.x - x) + rimZ * (d.z - z)) / (Math.max(0.05, Math.hypot(rimX, rimZ)) * Math.max(0.05, away));
  const inFront = THREE.MathUtils.clamp((between + 0.35) / 1.15, 0.25, 1.0);
  const near = THREE.MathUtils.clamp((2.85 - away) / 1.6, 0, 1);
  const stance = d.guarding && away < 2.5 ? 0.1 : 0;
  const hands = d.handsUp && away < 2.7 ? 0.4 : 0;
  return THREE.MathUtils.clamp((near * 0.5 + stance + hands) * inFront, 0, 1);
}

/** How far a point is from the way between two others, and how far along that way it is closest, from 0 to 1. */
function fromLine(px: number, pz: number, ax: number, az: number, bx: number, bz: number): [far: number, along: number] {
  const [dx, dz] = [bx - ax, bz - az];
  const along = THREE.MathUtils.clamp(((px - ax) * dx + (pz - az) * dz) / Math.max(0.01, dx * dx + dz * dz), 0, 1);
  return [Math.hypot(px - ax - dx * along, pz - az - dz * along), along];
}

/** What the team needs from the engine. */
export interface TeamTies {
  scene: THREE.Scene;
  setup: MatchSetup;
  half: HalfCourt;
  hoop: BasketballHoop;
  floorY: number;
  ball: THREE.Vector3;
  game: HoopsMatch;
  /** The player, filled in again every frame. */
  me: Body;
  /** How high the ball is in somebody's dribble. */
  dribbleOf(who: Other): number;
  /** Somebody put a move on the player, or on a friend. */
  shakesMe(by: HoopsBot): void;
  shakesFriend(friend: Puppet): void;
  /** A pass is on its way, or somebody has caught it. */
  passed(by: Who): void;
  caught(by: Who): void;
}

/**
 * Two on two, three on three: the player and their teammates against as many others, all of them but the player played
 * by HoopsBot. The rules are those of one on one (hoopsMatch.ts), which only know two sides. Who on a side has the
 * ball, who guards whom and what becomes of a pass is kept here.
 *
 * Friends can take the places of teammates. Then all of this is decided on the device of the one whose game it is, and
 * the others are told: with a Note for everything the rules have a word for, passComes(), and `marks`.
 */
export class HoopsTeam {
  public readonly mates: Other[];
  public readonly foes: Other[];
  /** Everybody but the player. */
  public readonly bots: Other[];
  /** Who has the ball, or gets the pass that is on its way. Null while it is in the air or loose. */
  public holder: Who | null = null;
  /** Whoever took the last shot, and whoever passed to them just before. */
  public shooter: Who = 'me';
  public helper: Who | null = null;
  /** Whose move it is, for news that does not say. */
  public acting: Who | null = null;
  /** What another device has said about the news that comes now. */
  public note: Note | null = null;
  /** Another device decides what happens. */
  public readonly follows: boolean;
  /** The player and the teammates, and who of the others each of them guards and is guarded by. */
  private readonly ours: Who[];
  private readonly matched: Other[];
  private readonly names: Map<Who, string>;
  private readonly views = new Map<HoopsBot, BotView & { team: TeamView }>();
  private readonly bodies: Map<Other, Body>;
  /** Everybody by their seat. */
  private readonly seats: Who[];
  /** Where everybody was put for the last check, by seat. */
  public spots: [x: number, z: number, heading: number][] = [];
  private pass: Pass | null = null;
  /** Who each of them would pass to, and who the player would. */
  private readonly targets = new Map<HoopsBot, Who>();
  public target: Other;
  /** Who of each side got to the rebound first. */
  private hand: [Who | null, Who | null] = [null, null];
  private readonly side: Side;
  /** Somebody asks for the ball, for so many more seconds. */
  private calls = 0;
  private caller: Who = 'me';
  private sinceSwitch = 0;
  private sincePass = 9;
  private checks = 0;
  /** Who of the player's side has had the ball first how often. */
  private starts = 0;

  constructor(private readonly ties: TeamTies) {
    const { setup, me } = ties;
    const { crew } = setup;
    const { mates, partners } = setup.team!;
    this.side = setup.side;
    this.follows = crew !== undefined && !crew.leads;
    const mine = crew?.seat ?? 0;
    // Everybody's seat but the player's own, in order
    const people = [...mates, setup.opponent, ...partners];
    const bots = people.map((person, i) => this.bring(person, i < mine ? i : i + 1));
    this.bots = bots;
    this.seats = [...bots.slice(0, mine), 'me', ...bots.slice(mine)];
    this.mates = bots.slice(0, mates.length);
    this.foes = bots.slice(mates.length);
    this.ours = ['me', ...this.mates];
    this.matched = [...this.foes];
    this.target = this.mates[0];
    this.names = new Map<Who, string>(bots.map((bot, i) => [bot, people[i].name]));
    this.bodies = new Map(bots.map((bot) => [bot, { ...me }]));
    for (const bot of bots) if (bot instanceof HoopsBot) this.views.set(bot, this.viewOf(bot));
  }

  /** A friend, somebody the friend's device plays, or the bot. */
  private bring(person: Omit<MadeUp, 'id'> & { id?: string | null }, seat: number): Other {
    const { scene, setup } = this.ties;
    const { crew } = setup;
    const { look, height, level = 0.4, style, id } = person;
    if (crew && (id || this.follows)) return new Puppet(crew, seat, { ...person, id: id ?? undefined }, characterOf(look).height);
    const bot = new HoopsBot(scene, look, height);
    bot.actor.hurry();
    bot.hire(level, style);
    bot.visible = true;
    bot.onMove = (move) => this.shakes(bot, move);
    return bot;
  }

  /** What one of the bots goes by. */
  private viewOf(bot: HoopsBot): BotView & { team: TeamView } {
    const { game, half, hoop, floorY, ball } = this.ties;
    const side = this.sideOf(bot);
    const team: TeamView = {
      mate: { x: 0, z: 0 },
      free: 0,
      calls: false,
      carrier: { x: 0, z: 0 },
      onBall: false,
      beaten: false,
      catching: false,
      room: (x, z) => this.room(x, z, side),
      elbows: (x, z) => this.elbows(x, z, bot),
      pass: () => this.passTo(this.targets.get(bot) ?? this.matesOf(bot)[0], bot),
    };
    return { game, side, court: half, hoop, floorY, ball, x: 0, z: 0, velX: 0, velZ: 0, jump: 0, rising: 0, guarding: false, shaken: false, rebound: null, boxing: false, cover: 0, dribble: 1, phase: 0, has: false, scored: false, team };
  }

  public dispose(): void {
    for (const bot of this.bots) bot.dispose();
  }

  // With friends

  public at(seat: number): Who {
    return this.seats[seat] ?? 'me';
  }

  public seatOf(who: Who): number {
    return this.seats.indexOf(who);
  }

  /** Whether that is a friend, or the player. */
  private isHuman(who: Who): boolean {
    return who === 'me' || (who instanceof Puppet && who.human);
  }

  /** Every frame, before anything else: friends to where they are seen now. */
  public goAlong(dt: number): void {
    for (const who of this.bots) if (who instanceof Puppet) who.goAlong(dt);
  }

  /** Who of the other side everybody on the player's side guards, as one digit for each seat. */
  public get marks(): string {
    const { ours, matched } = this;
    return this.seats
      .slice(0, ours.length)
      .map((who) => this.seatOf(matched[ours.indexOf(who)]))
      .join('');
  }

  public set marks(marks: string) {
    const { ours, matched, foes } = this;
    [...marks].slice(0, ours.length).forEach((seat, i) => {
      const foe = this.at(Number(seat));
      if (foe !== 'me' && foes.includes(foe)) matched[ours.indexOf(this.at(i))] = foe;
    });
  }

  /** Somebody made up takes over for a friend who is gone, right where they are. */
  public replace(seat: number, person: MadeUp): void {
    const old = this.at(seat);
    if (!(old instanceof Puppet)) return;
    if (this.follows) {
      old.human = false;
      this.names.set(old, person.name);
      return;
    }
    const bot = this.bring({ ...person, id: undefined }, seat) as HoopsBot;
    bot.place(old.x, old.z, this.ties.hoop.rimPos.x, this.ties.hoop.rimPos.z, true);
    for (const list of [this.bots, this.mates, this.ours, this.seats] as Who[][]) {
      const i = list.indexOf(old);
      if (i >= 0) list[i] = bot;
    }
    this.names.set(bot, person.name);
    this.bodies.set(bot, { ...this.ties.me });
    this.bodies.delete(old);
    this.views.set(bot, this.viewOf(bot));
    const now = <T extends Who | null>(who: T): T => (who === old ? (bot as Who as T) : who);
    this.holder = now(this.holder);
    this.shooter = now(this.shooter);
    this.helper = now(this.helper);
    this.target = now(this.target);
    this.caller = now(this.caller);
    this.hand = [now(this.hand[0]), now(this.hand[1])];
    if (this.pass) this.pass.to = now(this.pass.to);
    this.look();
  }

  /** The player is "You". */
  public nameOf(who: Who): string {
    return this.names.get(who) ?? 'You';
  }

  /** The ball is between two of them right now. */
  public get passing(): boolean {
    return this.pass !== null;
  }

  /** Who guards the player, and is guarded by them. */
  public get rival(): Other {
    return this.matched[0];
  }

  public isOurs(who: Who): boolean {
    return who === 'me' || this.mates.includes(who);
  }

  /** Friends have their name over them already. */
  public isFriend(who: Other): boolean {
    return who instanceof Puppet && who.human;
  }

  private sideOf(who: Who): Side {
    return this.isOurs(who) ? this.side : otherSide(this.side);
  }

  private matesOf(who: Who): Who[] {
    return (this.isOurs(who) ? this.ours : this.foes).filter((other) => other !== who);
  }

  private body(who: Who): Body {
    return who === 'me' ? this.ties.me : this.bodies.get(who)!;
  }

  private against(side: Side): Body[] {
    return (side === this.side ? this.foes : this.ours).map((who) => this.body(who));
  }

  /** How far the closest one who plays against this side is from a point. */
  private room(x: number, z: number, side: Side): number {
    return Math.min(...this.against(side).map((b) => Math.hypot(b.x - x, b.z - z)));
  }

  /** How much room somebody's teammates leave them at a point. Those who are on their way count where they are going. */
  private elbows(x: number, z: number, bot: Other): number {
    const others = this.matesOf(bot).filter((who) => who !== this.holder);
    return Math.min(...others.map((who) => {
      const at = who === 'me' ? this.ties.me : who.headsFor;
      return Math.hypot(at.x - x, at.z - z);
    }), 9);
  }

  /** Everybody to where they belong for a check, with the ball at the top of the key. `mine` gets the player's place. */
  public place(ball: Side, mine: { x: number; z: number; heading: number }, atOnce: boolean): void {
    const { half } = this.ties;
    this.forget();
    if (this.note?.spots) return this.placeAs(this.note, mine, atOnce);
    // The player brings it up, or one friend after the other does
    const humans = this.ours.filter((who) => this.isHuman(who));
    const first = ball === this.side ? humans[this.starts++ % humans.length] : this.foes[this.checks++ % this.foes.length];
    this.holder = first;
    const way = this.checks % 2 ? 1 : -1;
    // The player takes whoever has the ball
    if (ball !== this.side) this.trade(0, this.matched.indexOf(first as Other));
    const spots: [Who, number, number, number, number][] = [];
    spots.push([first, TOP_OF_KEY, 0, GUARD_SPOT, 0], [this.manOf(first), GUARD_SPOT, 0, TOP_OF_KEY, 0]);
    this.matesOf(first).forEach((who, i) => {
      const { out, side, guard } = WINGS[i % WINGS.length];
      spots.push([who, out, side * way, 0, 0], [this.manOf(who), guard.out, guard.side * way, out, side * way]);
    });
    for (const [who, out, side, toOut, toSide] of spots) {
      const [x, z] = [half.x(out, side), half.z(out, side)];
      const [toX, toZ] = [half.x(toOut, toSide), half.z(toOut, toSide)];
      const heading = Math.atan2(toX - x, -(toZ - z));
      if (who === 'me') Object.assign(mine, { x, z, heading });
      else who.place(x, z, toX, toZ, atOnce);
      this.spots[this.seatOf(who)] = [x, z, heading];
    }
    this.look();
  }

  /** The same, as another device has it. */
  private placeAs({ who: first, spots }: Note, mine: { x: number; z: number; heading: number }, atOnce: boolean): void {
    this.holder = this.at(first);
    spots!.forEach(([x, z, heading], seat) => {
      const who = this.at(seat);
      if (who === 'me') Object.assign(mine, { x, z, heading });
      else if (who instanceof Puppet && atOnce) who.put(x, z, heading);
    });
    this.look();
  }

  /** What went on before does not matter any more. */
  private forget(): void {
    this.pass = null;
    this.helper = null;
    this.hand = [null, null];
    this.calls = 0;
  }

  // What the rules say, before anybody else hears it

  /** `trick`: what was special about it, when it was the player's. */
  public shot(trick: Trick | null): void {
    const { note } = this;
    this.shooter = note ? this.at(note.who) : (this.holder ?? this.shooter);
    if (note) this.helper = note.helper === null ? null : this.at(note.helper);
    else if (this.sincePass > 4 || this.sideOf(this.helper ?? 'me') !== this.sideOf(this.shooter)) this.helper = null;
    this.holder = null;
    this.pass = null;
    this.hand = [null, null];
    const { game, hoop } = this.ties;
    const { kind, timing, hold } = game.shot!;
    const { x, z } = this.body(this.shooter);
    const [rimX, rimZ] = [hoop.rimPos.x - x, hoop.rimPos.z - z];
    for (const bot of this.bots) {
      if (bot instanceof Puppet || this.sideOf(bot) === this.sideOf(this.shooter)) continue;
      const [toX, toZ] = [bot.x - x, bot.z - z];
      bot.seesShot(kind, timing, hold, Math.hypot(toX, toZ), rimX * toX + rimZ * toZ > 0, trick ? bot.expects(trick) : 0, Math.hypot(bot.x - hoop.rimPos.x, bot.z - hoop.rimPos.z));
    }
  }

  /** Returns who has the ball now. */
  public taken(by: Side): Who {
    const who = this.note ? this.at(this.note.who) : this.hand[by] ?? (this.acting && this.sideOf(this.acting) === by ? this.acting : by === this.side ? 'me' : this.foes[0]);
    this.forget();
    this.holder = who;
    for (const bot of this.bots) {
      bot.newBall();
      if (by === this.side) bot.newPossession();
    }
    return who;
  }

  /** The player got a hand on the ball, or a friend did. */
  public try(what: () => void, who: Who = 'me'): void {
    this.acting = who;
    const { game } = this.ties;
    const before = game.reached(this.side);
    what();
    if (!before && game.reached(this.side)) this.hand[this.side] = who;
    this.acting = null;
  }

  /** A friend says when they got to the rebound. */
  public friendGrabs(who: Puppet, at: number): boolean {
    if (!this.ties.game.grabAt(this.side, at)) return false;
    this.hand[this.side] = who;
    return true;
  }

  // Passing

  /** The player asks for the ball, or a friend does. */
  public call(who: Who = 'me'): void {
    this.calls = CALL;
    this.caller = who;
  }

  /** Can the one with the ball get it to this teammate? From 0 to 1. */
  private openness(from: Who, to: Who): number {
    const [a, b] = [this.body(from), this.body(to)];
    const side = this.sideOf(from);
    const space = THREE.MathUtils.clamp((this.room(b.x, b.z, side) - 0.9) / 1.9, 0, 1);
    const blocked = this.against(side).some((d) => {
      const [far, along] = fromLine(d.x, d.z, a.x, a.z, b.x, b.z);
      return far < LANE && along > 0.12 && along < 0.92;
    });
    return space * (blocked ? 0.2 : 1);
  }

  /** Who somebody with the ball would give it to, and how open they are. */
  private pickTarget(bot: HoopsBot): { to: Who; free: number } {
    const { game, half } = this.ties;
    const ours = this.isOurs(bot);
    // Whoever asks for it is the one
    if (ours && this.calls > 0) return { to: this.caller, free: this.openness(bot, this.caller) };
    let best = { to: this.matesOf(bot)[0], free: 0, good: -1 };
    for (const to of this.matesOf(bot)) {
      const free = this.openness(bot, to);
      const { x, z } = this.body(to);
      const good = free + (this.isHuman(to) ? PLAYER_FIRST : 0) + (game.mustClear && half.isDeep(x, z) ? 1 : 0);
      if (good > best.good) best = { to, free, good };
    }
    return best;
  }

  /**
   * Who gets the player's pass: the teammate they are heading for (`toX`, `toZ`, nothing while they stand), and
   * otherwise the one who is the most open.
   */
  public aimPass(toX: number, toZ: number): Other {
    const { me } = this.ties;
    let best = this.mates[0];
    let most = -Infinity;
    for (const mate of this.mates) {
      const [dx, dz] = [mate.x - me.x, mate.z - me.z];
      // Not back and forth between two of them
      const good = (1.4 * (dx * toX + dz * toZ)) / Math.max(0.1, Math.hypot(dx, dz)) + this.openness('me', mate) + (mate === this.target ? 0.2 : 0);
      if (good > most) [best, most] = [mate, good];
    }
    return (this.target = best);
  }

  /** The player has the ball, and whoever would get their pass could do more with it. */
  public get mateIsOpen(): boolean {
    return this.holder === 'me' && !this.pass && this.openness('me', this.target) > 0.7;
  }

  /** The player's pass to the teammate they aim at. */
  public passFromMe(): void {
    if (this.holder === 'me' && !this.pass) this.passTo(this.target, 'me');
  }

  /** The pass that is on its way, for friends. */
  public get passNews(): PassNews | null {
    const { pass } = this;
    if (!pass) return null;
    return { from: this.seatOf(this.helper!), to: this.seatOf(pass.to), thief: pass.thief && this.seatOf(pass.thief), until: pass.until, seconds: pass.seconds };
  }

  /** For how long it has been on its way (s). */
  public get passT(): number {
    return this.pass ? this.pass.at * this.pass.seconds : 0;
  }

  /** A pass as another device has it, `ago` seconds after it was thrown. */
  public passComes({ from, to, thief, until, seconds }: PassNews, ago: number): void {
    const [passer, receiver] = [this.at(from), this.at(to)];
    const reads = thief === null ? 'me' : this.at(thief);
    this.pass = { from: this.ties.ball.clone(), to: receiver, thief: reads === 'me' ? null : reads, until, at: Math.min(0.6, ago / seconds), seconds };
    this.holder = receiver;
    this.helper = passer;
    this.sincePass = 0;
    this.calls = 0;
    this.ties.passed(passer);
  }

  public passTo(to: Who, from: Who): void {
    const { game, ball } = this.ties;
    if (game.phase !== 'live' || this.holder !== from || this.pass) return;
    const [a, b] = [this.body(from), this.body(to)];
    const side = this.sideOf(from);
    let thief: Other | null = null;
    let until = 1;
    for (const bot of this.bots) {
      if (this.sideOf(bot) === side || bot.stunned > 0) continue;
      const [far, along] = fromLine(bot.x, bot.z, a.x, a.z, b.x, b.z);
      // Right in front of whoever passes there is always somebody
      if (far > LANE || along < 0.12 || along > until || Math.random() > (1 - far / LANE) * bot.reads) continue;
      [thief, until] = [bot, Math.max(0.2, along)];
    }
    const seconds = THREE.MathUtils.clamp(Math.hypot(b.x - a.x, b.z - a.z) / PASS.speed, PASS.least, PASS.most);
    this.pass = { from: ball.clone(), to, thief, until, at: 0, seconds };
    this.holder = to;
    this.helper = from;
    this.sincePass = 0;
    this.calls = 0;
    if (from !== 'me') from.throws();
    if (to !== 'me') to.newBall();
    this.ties.passed(from);
  }

  /** Moves a pass on, and puts the ball there. False while there is none. */
  public fly(dt: number): boolean {
    const { pass } = this;
    if (!pass) return false;
    const { ball, floorY, game } = this.ties;
    pass.at += dt / pass.seconds;
    const to = this.body(pass.to);
    // Where somebody else gets it, it waits for word of that
    const u = Math.min(this.follows && pass.thief ? pass.until : 1, pass.at);
    const chest = floorY + to.jump + 1.28;
    ball.set(THREE.MathUtils.lerp(pass.from.x, to.x, u), THREE.MathUtils.lerp(pass.from.y, chest, u) + Math.sin(u * Math.PI) * 0.22, THREE.MathUtils.lerp(pass.from.z, to.z, u));
    // The player can step in, too, and so can friends
    const mineToTake = this.sideOf(pass.to) !== this.side && u > 0.12 && u < 0.95;
    const inWay = mineToTake && !this.follows ? this.ours.find((who) => this.isHuman(who) && this.stepsIn(this.body(who))) : undefined;
    if (inWay) this.pick(inWay);
    else if (pass.thief && !this.follows && u >= pass.until) this.pick(pass.thief);
    else if (u >= 1 || pass.at > 2.5) {
      this.pass = null;
      if (pass.to !== 'me') pass.to.caught();
      this.ties.caught(pass.to);
    }
    return game.phase === 'live' && this.pass !== null;
  }

  /** Somebody stands where the ball comes by. */
  private stepsIn({ x, z, handsUp }: Pick<Body, 'x' | 'z' | 'handsUp'>): boolean {
    const { ball } = this.ties;
    return Math.hypot(x - ball.x, z - ball.z) < (handsUp ? 1.15 : 0.62);
  }

  /** Somebody of the other side reads a pass. If the rules do not allow it yet, the ball goes on. */
  private pick(who: Who): void {
    this.acting = who;
    this.ties.game.steal(this.sideOf(who));
    this.acting = null;
    if (this.pass) this.pass.thief = null;
  }

  // Every frame

  /** Puts a move on whoever guards it. */
  private shakes(bot: HoopsBot, move: 'cross' | 'stepback'): void {
    const guard = this.manOf(bot);
    if (guard === 'me') this.ties.shakesMe(bot);
    else if (guard instanceof Puppet) this.ties.shakesFriend(guard);
    else guard.bites(Math.hypot(guard.x - bot.x, guard.z - bot.z), move);
  }

  /** A friend puts a move on whoever guards them. Returns whether that one fell for it. */
  public friendShakes(friend: Puppet, move: 'cross' | 'stepback'): boolean {
    const guard = this.manOf(friend);
    return guard !== 'me' && guard.bites(Math.hypot(guard.x - friend.x, guard.z - friend.z), move);
  }

  /** Whoever plays against somebody. */
  public manOf(who: Who): Who {
    return this.isOurs(who) ? this.matched[this.ours.indexOf(who)] : this.ours[this.matched.indexOf(who as Other)];
  }

  /** Two of the player's side trade who they guard. */
  private trade(a: number, b: number): void {
    [this.matched[a], this.matched[b]] = [this.matched[b], this.matched[a]];
  }

  /** Notes where the others are. */
  private look(): void {
    for (const [bot, body] of this.bodies) {
      const man = this.body(this.manOf(bot));
      body.x = bot.x;
      body.z = bot.z;
      body.velX = bot.velX;
      body.velZ = bot.velZ;
      body.jump = bot.jump;
      body.rising = bot.risingFor;
      body.shaken = bot.stunned > 0;
      body.guarding = !body.shaken && Math.hypot(man.x - bot.x, man.z - bot.z) < 2.3;
      body.handsUp = bot instanceof Puppet ? bot.handsUp : bot.jump > 0.15;
      body.dribble = this.holder === bot ? this.ties.dribbleOf(bot) : 1;
    }
  }

  /** Each guards whoever is closer, as long as nobody is left alone. */
  private matchUp(dt: number): void {
    this.sinceSwitch += dt;
    if (this.sinceSwitch < SWITCH.every || this.holder === null || this.pass) return;
    const { ours, matched } = this;
    const far = (a: number, b: number): number => {
      const [p, q] = [this.body(ours[a]), this.body(matched[b])];
      return Math.hypot(p.x - q.x, p.z - q.z);
    };
    let best: [number, number] | null = null;
    let saves = SWITCH.saves;
    for (let a = 0; a < ours.length; a++) {
      for (let b = a + 1; b < ours.length; b++) {
        const shorter = far(a, a) + far(b, b) - far(a, b) - far(b, a);
        if (shorter > saves) [best, saves] = [[a, b], shorter];
      }
    }
    if (!best) return;
    this.trade(...best);
    this.sinceSwitch = 0;
  }

  /** How well somebody is covered by the other side together. */
  public coverOn(who: Who): number {
    const { x, z } = this.body(who);
    return Math.max(...this.against(this.sideOf(who)).filter((d) => !d.shaken).map((d) => coverOf(d, x, z, this.ties.hoop)), 0);
  }

  /** Who has their back in whom under the rim. Whether the player holds somebody off is up to the player's own engine. */
  private holdOff(goal: { x: number; z: number } | null, dt: number): void {
    for (const bot of this.bots) {
      const man = this.manOf(bot);
      if (man === 'me' || bot instanceof Puppet) continue;
      bot.sealed = goal !== null && bot.jump === 0 && man.boxing && man.jump === 0 && seals(man.x, man.z, bot.x, bot.z, goal.x, goal.z);
      if (!bot.sealed || !(man instanceof Puppet)) continue;
      // As the player's own engine does for the player
      const [dx, dz] = [bot.x - man.x, bot.z - man.z];
      const push = (SEAL_PUSH * dt) / Math.max(0.1, Math.hypot(dx, dz));
      bot.x += dx * push;
      bot.z += dz * push;
    }
  }

  /**
   * Lets the others play on. `rebound`: where a miss comes down, once it is off the rim. `goal`: where everybody
   * wants to be while a shot is in the air.
   */
  public update(dt: number, phase: number, rebound: Rebound | null, goal: { x: number; z: number } | null): void {
    this.calls = Math.max(0, this.calls - dt);
    this.sincePass += dt;
    this.look();
    if (this.follows) return;
    this.matchUp(dt);
    this.holdOff(goal, dt);
    const { game, hoop } = this.ties;
    const carrier = this.body(this.holder ?? this.shooter);
    const [cx, cz] = [hoop.rimPos.x - carrier.x, hoop.rimPos.z - carrier.z];
    const beaten = this.holder !== null && Math.hypot(cx, cz) < 5 && this.coverOn(this.holder) < 0.15;
    const helper = beaten ? this.closestHelp(this.holder!, carrier) : null;
    for (const [bot, view] of this.views) {
      const man = this.manOf(bot);
      Object.assign(view, this.body(man));
      view.phase = phase;
      view.rebound = rebound;
      view.boxing = bot.sealed;
      view.has = this.holder === bot && !this.pass;
      view.scored = game.shooter === view.side && (game.phase === 'over' || (game.phase === 'basket' && this.shooter === bot));
      view.cover = this.holder === bot ? this.coverOn(bot) : 0;
      const { team } = view;
      const { to, free } = this.pickTarget(bot);
      this.targets.set(bot, to);
      const mate = this.body(to);
      team.mate.x = mate.x;
      team.mate.z = mate.z;
      team.carrier.x = carrier.x;
      team.carrier.z = carrier.z;
      team.onBall = this.holder === man && !this.pass;
      team.beaten = helper === bot;
      team.catching = this.holder === bot && this.pass !== null;
      team.free = view.has ? free : 0;
      team.calls = this.calls > 0 && to === this.caller;
      this.acting = bot;
      const before = game.reached(view.side);
      bot.update(game.waiting ? 0 : dt, view);
      if (!before && game.reached(view.side)) this.hand[view.side] ??= bot;
      this.acting = null;
    }
    this.keepApart(dt);
  }

  /** Of those who do not guard the one with the ball, whoever is closest: the others stay with their own. */
  private closestHelp(holder: Who, at: Body): HoopsBot | null {
    let best: HoopsBot | null = null;
    let least = Infinity;
    for (const bot of this.bots) {
      if (bot instanceof Puppet || this.sideOf(bot) === this.sideOf(holder) || this.manOf(bot) === holder || bot.stunned > 0) continue;
      const far = Math.hypot(bot.x - at.x, bot.z - at.z);
      if (far < least) [best, least] = [bot, far];
    }
    return best;
  }

  /** Out of each other, step by step and not in one jump, and all of them inside the lines. */
  private keepApart(dt: number): void {
    const { bots } = this;
    for (let i = 0; i < bots.length; i++) {
      for (let j = i + 1; j < bots.length; j++) {
        const [a, b] = [bots[i], bots[j]];
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const apart = Math.hypot(dx, dz);
        if (apart < 0.001 || apart > BODY_M || a.dunk || b.dunk) continue;
        const most = (Math.hypot(a.velX, a.velZ) + Math.hypot(b.velX, b.velZ) + APART_MPS) * dt;
        const push = Math.min(most, BODY_M - apart) / apart;
        // A friend stands where their own device says
        const share = a instanceof Puppet ? 0 : b instanceof Puppet ? 1 : 0.5;
        a.x -= dx * push * share;
        a.z -= dz * push * share;
        if (b instanceof Puppet) continue;
        b.x += dx * push * (1 - share);
        b.z += dz * push * (1 - share);
      }
    }
    for (const bot of bots) if (!(bot instanceof Puppet)) this.ties.half.keepIn(bot);
  }
}
