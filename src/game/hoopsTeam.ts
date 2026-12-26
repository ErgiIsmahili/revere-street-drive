import * as THREE from 'three';
import type { HalfCourt } from './halfCourt';
import { GUARD_SPOT, TOP_OF_KEY } from './halfCourt';
import { HoopsBot, type BotView, type Trick } from './hoopsBot';
import type { HoopsMatch, Side } from './hoopsMatch';
import { otherSide } from './hoopsMatch';
import type { BasketballHoop } from './parksAndCourts';
import { seals, type Rebound } from './rebound';
import type { MadeUp, MatchSetup } from './sportMatch';

/** Somebody on the floor: the player, or one of the other three. */
export type Who = 'me' | HoopsBot;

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

/** What only somebody with a teammate has to know. */
export interface TeamView {
  mate: { x: number; z: number };
  /** How open the teammate is for a pass, from 0 to 1. */
  free: number;
  /** The teammate asks for the ball. */
  calls: boolean;
  /** Whoever has the ball, on either side, or where a pass is going. */
  carrier: { x: number; z: number };
  /** It guards the one with the ball. */
  onBall: boolean;
  /** The one with the ball has got past whoever guards them, and that is not this one. */
  beaten: boolean;
  /** A pass to it is on its way. */
  catching: boolean;
  /** How far the closest one of the other side is from a point (m). */
  room(x: number, z: number): number;
  pass(): void;
}

/** The ball on its way from one to another. */
interface Pass {
  from: THREE.Vector3;
  /** Who it is meant for, and who gets it when somebody has read it. */
  to: Who;
  thief: HoopsBot | null;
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
/** Who guards whom changes only when that is so much shorter for both together, and not more often than this (m, s). */
const SWITCH = { saves: 1.6, every: 1.1 };
/** Asking for the ball lasts this long (s). */
const CALL = 1.3;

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
  dribbleOf(bot: HoopsBot): number;
  /** Somebody put a move on the player. */
  shakesMe(by: HoopsBot): void;
  /** A pass is on its way, or somebody has caught it. */
  passed(by: Who): void;
  caught(by: Who): void;
}

/**
 * Two on two: the player and a teammate against two others, all three of them played by HoopsBot. The rules are those
 * of one on one (hoopsMatch.ts), which only know two sides. Who on a side has the ball, who guards whom and what
 * becomes of a pass is kept here.
 */
export class HoopsTeam {
  public readonly mate: HoopsBot;
  public readonly foes: readonly [HoopsBot, HoopsBot];
  /** Who has the ball, or gets the pass that is on its way. Null while it is in the air or loose. */
  public holder: Who | null = null;
  /** Whoever took the last shot, and whoever passed to them just before. */
  public shooter: Who = 'me';
  public helper: Who | null = null;
  /** Whose move it is, for news that does not say. */
  public acting: Who | null = null;
  /** Who guards the player, and is guarded by them. */
  public rival: HoopsBot;
  private readonly names: ReadonlyMap<Who, string>;
  private readonly views: ReadonlyMap<HoopsBot, BotView & { team: TeamView }>;
  private readonly bodies: ReadonlyMap<HoopsBot, Body>;
  private pass: Pass | null = null;
  /** Who of each side got to the rebound first. */
  private hand: [Who | null, Who | null] = [null, null];
  private readonly side: Side;
  private calls = 0;
  private sinceSwitch = 0;
  private sincePass = 9;
  private checks = 0;

  constructor(private readonly ties: TeamTies) {
    const { setup, scene, game, half, hoop, floorY, ball, me } = ties;
    const { mate, partner } = setup.team!;
    this.side = setup.side;
    const hire = ({ look, height, level = 0.4, style }: MadeUp): HoopsBot => {
      const bot = new HoopsBot(scene, look, height);
      bot.actor.hurry();
      bot.hire(level, style);
      bot.visible = true;
      bot.onMove = (move) => this.shakes(bot, move);
      return bot;
    };
    this.mate = hire(mate);
    this.foes = [hire(setup.opponent), hire(partner)];
    this.rival = this.foes[0];
    this.names = new Map<Who, string>([[this.mate, mate.name], [this.foes[0], setup.opponent.name], [this.foes[1], partner.name]]);
    const bots = [this.mate, ...this.foes];
    this.bodies = new Map(bots.map((bot) => [bot, { ...me }]));
    this.views = new Map(
      bots.map((bot) => {
        const side = bot === this.mate ? this.side : otherSide(this.side);
        const team: TeamView = {
          mate: { x: 0, z: 0 },
          free: 0,
          calls: false,
          carrier: { x: 0, z: 0 },
          onBall: false,
          beaten: false,
          catching: false,
          room: (x, z) => this.room(x, z, side),
          pass: () => this.passTo(this.mateOf(bot), bot),
        };
        return [bot, { game, side, court: half, hoop, floorY, ball, x: 0, z: 0, velX: 0, velZ: 0, jump: 0, rising: 0, guarding: false, shaken: false, rebound: null, boxing: false, cover: 0, dribble: 1, phase: 0, has: false, team }];
      })
    );
  }

  public dispose(): void {
    for (const bot of [this.mate, ...this.foes]) bot.dispose();
  }

  /** The player is "You". */
  public nameOf(who: Who): string {
    return this.names.get(who) ?? 'You';
  }

  /** The ball is between two of them right now. */
  public get passing(): boolean {
    return this.pass !== null;
  }

  private sideOf(who: Who): Side {
    return who === 'me' || who === this.mate ? this.side : otherSide(this.side);
  }

  private mateOf(who: Who): Who {
    if (who === 'me') return this.mate;
    if (who === this.mate) return 'me';
    return this.foes[who === this.foes[0] ? 1 : 0];
  }

  private body(who: Who): Body {
    return who === 'me' ? this.ties.me : this.bodies.get(who)!;
  }

  private against(side: Side): Body[] {
    return side === this.side ? this.foes.map((bot) => this.body(bot)) : [this.ties.me, this.body(this.mate)];
  }

  /** How far the closest one who plays against this side is from a point. */
  private room(x: number, z: number, side: Side): number {
    return Math.min(...this.against(side).map((b) => Math.hypot(b.x - x, b.z - z)));
  }

  /** Everybody where they belong for a check, with the ball at the top of the key. */
  public place(ball: Side, mine: { x: number; z: number; heading: number }): void {
    const { half } = this.ties;
    this.forget();
    const first = ball === this.side ? 'me' : this.foes[this.checks++ % 2];
    this.holder = first;
    const wing = this.checks % 2 ? 1 : -1;
    const spots: [Who, number, number, number, number][] = [];
    const [guard, second] = first === 'me' ? [this.rival, this.mate as Who] : ['me' as Who, this.mateOf(first)];
    spots.push([first, TOP_OF_KEY, 0, GUARD_SPOT, 0], [guard, GUARD_SPOT, 0, TOP_OF_KEY, 0]);
    spots.push([second, 4.6, 4.4 * wing, 0, 0], [this.mateOf(guard), 3, 3 * wing, 4.6, 4.4 * wing]);
    if (first !== 'me') this.rival = first as HoopsBot;
    for (const [who, out, side, toOut, toSide] of spots) {
      const [x, z] = [half.x(out, side), half.z(out, side)];
      const [toX, toZ] = [half.x(toOut, toSide), half.z(toOut, toSide)];
      if (who === 'me') Object.assign(mine, { x, z, heading: Math.atan2(toX - x, -(toZ - z)) });
      else who.place(x, z, toX, toZ);
    }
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
    this.shooter = this.holder ?? this.shooter;
    if (this.sincePass > 4 || this.sideOf(this.helper ?? 'me') !== this.sideOf(this.shooter)) this.helper = null;
    this.holder = null;
    this.pass = null;
    this.hand = [null, null];
    const { game, hoop } = this.ties;
    const { kind, timing, hold } = game.shot!;
    const { x, z } = this.body(this.shooter);
    const [rimX, rimZ] = [hoop.rimPos.x - x, hoop.rimPos.z - z];
    for (const bot of [this.mate, ...this.foes]) {
      if (this.sideOf(bot) === this.sideOf(this.shooter)) continue;
      const [toX, toZ] = [bot.x - x, bot.z - z];
      bot.seesShot(kind, timing, hold, Math.hypot(toX, toZ), rimX * toX + rimZ * toZ > 0, trick ? bot.expects(trick) : 0);
    }
  }

  /** Returns who has the ball now. */
  public taken(by: Side): Who {
    const who = this.hand[by] ?? (this.acting && this.sideOf(this.acting) === by ? this.acting : by === this.side ? 'me' : this.foes[0]);
    this.forget();
    this.holder = who;
    for (const bot of [this.mate, ...this.foes]) {
      bot.newBall();
      if (by === this.side) bot.newPossession();
    }
    return who;
  }

  /** The player got a hand on the ball. */
  public try(what: () => void): void {
    this.acting = 'me';
    const { game } = this.ties;
    const before = game.reached(this.side);
    what();
    if (!before && game.reached(this.side)) this.hand[this.side] = 'me';
    this.acting = null;
  }

  // Passing

  /** The player asks for the ball. */
  public call(): void {
    this.calls = CALL;
  }

  /** Can the one with the ball get it to their teammate? From 0 to 1. */
  private openness(from: Who): number {
    const [a, b] = [this.body(from), this.body(this.mateOf(from))];
    const side = this.sideOf(from);
    const space = THREE.MathUtils.clamp((this.room(b.x, b.z, side) - 0.9) / 1.9, 0, 1);
    const blocked = this.against(side).some((d) => {
      const [far, along] = fromLine(d.x, d.z, a.x, a.z, b.x, b.z);
      return far < LANE && along > 0.12 && along < 0.92;
    });
    return space * (blocked ? 0.2 : 1);
  }

  /** The player has the ball, and their teammate could do more with it. */
  public get mateIsOpen(): boolean {
    return this.holder === 'me' && !this.pass && this.openness('me') > 0.7;
  }

  /** The player's pass to their teammate. */
  public passFromMe(): void {
    if (this.holder === 'me' && !this.pass) this.passTo(this.mate, 'me');
  }

  private passTo(to: Who, from: Who): void {
    const { game, ball } = this.ties;
    if (game.phase !== 'live' || this.holder !== from || this.pass) return;
    const [a, b] = [this.body(from), this.body(to)];
    const side = this.sideOf(from);
    let thief: HoopsBot | null = null;
    let until = 1;
    for (const bot of [this.mate, ...this.foes]) {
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
    const { ball, floorY, game, me } = this.ties;
    pass.at += dt / pass.seconds;
    const to = this.body(pass.to);
    const u = Math.min(1, pass.at);
    const chest = floorY + to.jump + 1.28;
    ball.set(THREE.MathUtils.lerp(pass.from.x, to.x, u), THREE.MathUtils.lerp(pass.from.y, chest, u) + Math.sin(u * Math.PI) * 0.22, THREE.MathUtils.lerp(pass.from.z, to.z, u));
    // The player can step in, too
    const near = Math.hypot(me.x - ball.x, me.z - ball.z);
    const mineToTake = this.sideOf(pass.to) !== this.side && u > 0.12 && u < 0.95;
    if (mineToTake && near < (me.handsUp ? 1.15 : 0.62)) this.pick('me');
    else if (pass.thief && u >= pass.until) this.pick(pass.thief);
    else if (u >= 1) {
      this.pass = null;
      if (pass.to !== 'me') pass.to.caught();
      this.ties.caught(pass.to);
    }
    return game.phase === 'live' && this.pass !== null;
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
    if (bot === this.rival) return this.ties.shakesMe(bot);
    const guard = bot === this.mate ? this.other : this.mate;
    guard.bites(Math.hypot(guard.x - bot.x, guard.z - bot.z), move);
  }

  /** The one of the other side that the teammate has. */
  private get other(): HoopsBot {
    return this.foes[this.rival === this.foes[0] ? 1 : 0];
  }

  /** Whoever plays against somebody. */
  private manOf(bot: HoopsBot): Who {
    return bot === this.mate ? this.other : bot === this.rival ? 'me' : this.mate;
  }

  /** Notes where the other three are. */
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
      body.handsUp = bot.jump > 0.15;
      body.dribble = this.holder === bot ? this.ties.dribbleOf(bot) : 1;
    }
  }

  /** Each guards whoever is closer, as long as nobody is left alone. */
  private matchUp(dt: number): void {
    this.sinceSwitch += dt;
    if (this.sinceSwitch < SWITCH.every || this.holder === null || this.pass) return;
    const { me } = this.ties;
    const far = (a: Body, b: Body): number => Math.hypot(a.x - b.x, a.z - b.z);
    const [mate, rival, other] = [this.mate, this.rival, this.other].map((bot) => this.body(bot));
    if (far(me, rival) + far(mate, other) - far(me, other) - far(mate, rival) < SWITCH.saves) return;
    this.rival = this.other;
    this.sinceSwitch = 0;
  }

  /** How well somebody is covered by the other side together. */
  public coverOn(who: Who): number {
    const { x, z } = this.body(who);
    return Math.max(...this.against(this.sideOf(who)).filter((d) => !d.shaken).map((d) => coverOf(d, x, z, this.ties.hoop)), 0);
  }

  /** Who has their back in whom under the rim. Whether the player holds somebody off is up to the player's own engine. */
  private holdOff(goal: { x: number; z: number } | null): void {
    for (const bot of [this.mate, this.other]) {
      const man = this.manOf(bot) as HoopsBot;
      bot.sealed = goal !== null && bot.jump === 0 && man.boxing && man.jump === 0 && seals(man.x, man.z, bot.x, bot.z, goal.x, goal.z);
    }
  }

  /**
   * Lets the three of them play on. `rebound`: where a miss comes down, once it is off the rim. `goal`: where everybody
   * wants to be while a shot is in the air.
   */
  public update(dt: number, phase: number, rebound: Rebound | null, goal: { x: number; z: number } | null): void {
    this.calls = Math.max(0, this.calls - dt);
    this.sincePass += dt;
    this.look();
    this.matchUp(dt);
    this.holdOff(goal);
    const { game, hoop } = this.ties;
    const carrier = this.body(this.holder ?? this.shooter);
    const [cx, cz] = [hoop.rimPos.x - carrier.x, hoop.rimPos.z - carrier.z];
    const beaten = this.holder !== null && Math.hypot(cx, cz) < 5 && this.coverOn(this.holder) < 0.15;
    for (const [bot, view] of this.views) {
      const man = this.manOf(bot);
      Object.assign(view, this.body(man));
      view.phase = phase;
      view.rebound = rebound;
      view.boxing = bot.sealed;
      view.has = this.holder === bot && !this.pass;
      view.cover = this.holder === bot ? this.coverOn(bot) : 0;
      const { team } = view;
      const mate = this.body(this.mateOf(bot));
      team.mate.x = mate.x;
      team.mate.z = mate.z;
      team.carrier.x = carrier.x;
      team.carrier.z = carrier.z;
      team.onBall = this.holder === man && !this.pass;
      team.beaten = beaten && !team.onBall;
      team.catching = this.holder === bot && this.pass !== null;
      team.free = view.has ? this.openness(bot) : 0;
      team.calls = bot === this.mate && this.calls > 0;
      this.acting = bot;
      const before = game.reached(view.side);
      bot.update(game.waiting ? 0 : dt, view);
      if (!before && game.reached(view.side)) this.hand[view.side] ??= bot;
      this.acting = null;
    }
    this.keepApart(dt);
  }

  /** Out of each other, step by step and not in one jump, and all of them inside the lines. */
  private keepApart(dt: number): void {
    const bots = [this.mate, ...this.foes];
    for (let i = 0; i < bots.length; i++) {
      for (let j = i + 1; j < bots.length; j++) {
        const [a, b] = [bots[i], bots[j]];
        const [dx, dz] = [b.x - a.x, b.z - a.z];
        const apart = Math.hypot(dx, dz);
        if (apart < 0.001 || apart > BODY_M || a.dunk || b.dunk) continue;
        const most = (Math.hypot(a.velX, a.velZ) + Math.hypot(b.velX, b.velZ) + APART_MPS) * dt;
        const push = Math.min(most, BODY_M - apart) / apart / 2;
        a.x -= dx * push;
        a.z -= dz * push;
        b.x += dx * push;
        b.z += dz * push;
      }
    }
    for (const bot of bots) this.ties.half.keepIn(bot);
  }
}
