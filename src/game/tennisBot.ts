import * as THREE from 'three';
import { TENNIS_STYLES, type TennisStyle } from '../data/tennisStyles';
import type { LookChoice } from '../net/protocol';
import { RiggedHumanActor } from './humanCharacter';
import { CHARACTERS, makeActor } from './looks';
import { buildStandIn } from './standInBody';
import {
  BASELINE,
  DOUBLES_LINE,
  FLOOR_Y,
  SERVICE_LINE,
  SINGLES_LINE,
  aimBall,
  hurryIn,
  newBall,
  spoilBall,
  type BallNow,
  type Flight,
  type ShotStyle,
} from './tennisBall';
import { headingOf, worldX, worldZ, type CourtView } from './tennisCourt';
import { buildTennisRacket, gripRacket } from './tennisGear';
import { standX, standZ, type TennisMatch } from './tennisMatch';
import { PERSON, balanceOf, beats, canSmash, depthOf, isCut, powerOf, strayOf, type Runner } from './tennisShots';
import { READY_TO_HIT } from './tennisStrokes';
import {
  HIGHEST_HIT,
  HIT_AHEAD_M,
  HIT_ASIDE_M,
  Legs,
  SERVE_SWING_S,
  advanceSwing,
  comfortable,
  hopNow,
  lastSteps,
  newSwing,
  restSwing,
  serveContact,
  startServeSwing,
  startSwing,
  strokeOnSide,
  tossStroke,
} from './tennisSwing';

/** Seconds before the bot throws the ball up, and from then until it hits it. */
const SERVE_PAUSE_S = 0.7;
const SERVE_S = 0.85;
/** Where it waits for the ball: a step behind the baseline, or close to the net (m from the net). */
const AT_BASE = BASELINE + 0.4;
const AT_NET = 2.9;
/** How finely it looks for the best place to meet a ball (s). */
const LOOK = 0.04;

const { clamp, lerp } = THREE.MathUtils;

/** Where and when it means to hit the ball, as it sees the court. */
interface Plan {
  of: Flight;
  x: number;
  z: number;
  at: number;
  /** Before the ball has bounced. */
  volley: boolean;
}

/** As easy as it gets on somebody who keeps losing. */
const EASIEST = -0.5;

/**
 * How good the bot is against somebody with these games behind them, up to 1. Somebody new wins about every other
 * match by just getting the ball back, and most of them by hitting where the bot is not. It gets better with every
 * game they win and worse with every one they lose, so that in the end everybody has to play their best.
 */
export function botLevel({ won, lost }: { won: number; lost: number }): number {
  const ahead = won - lost;
  return ahead < 0 ? Math.max(EASIEST, -0.16 + 0.06 * ahead) : 1 - 1.16 * Math.exp(-ahead / 7);
}

/**
 * The bot across the net: its legs, eyes and nerves, and a body to show them. All of it is as the bot sees the court,
 * so its own half is at -x, just as the player's own half is for the player.
 */
export class TennisBot {
  public x = -(BASELINE - 1.3);
  public z = 0;
  /** From 0, somebody who plays now and then, to 1, hard to beat. Below 0 it goes easy on the player. */
  public level = 0;
  public readonly root: THREE.Group;
  public actor: RiggedHumanActor;
  private readonly standIn = buildStandIn(0xf8fafc, 0x15803d, 0xe2b18d, 0x0f172a);
  private readonly racket = buildTennisRacket(0x16a34a);
  private look: LookChoice | null = null;
  private size = 1;
  private vx = 0;
  private vz = 0;
  private readonly swing = newSwing();
  private readonly steps = { right: 0, ahead: 0 };
  private readonly ball = newBall();
  private readonly legs = new Legs();
  private stride = 0;
  private servesIn = SERVE_PAUSE_S;
  private served = false;
  /** How it likes to play. */
  public style: TennisStyle = TENNIS_STYLES.steady;
  private plan: Plan | null = null;
  /** The ball it is looking at, and seconds until it has seen where that goes. */
  private seen: Flight | null = null;
  private seesIn = 0;
  /** Seconds until it has its feet under it again after its last shot. */
  private recovers = 0;
  private atNet = false;
  /** To which side the player has been hitting lately, from -1 to 1, as the bot sees it. It leans that way. */
  private habit = 0;
  /** Shots in this rally so far. */
  private rally = 0;
  /** For how long it has been where it wants to hit from (s). */
  private there = 0;
  /** How well it stood for its last shot, 1 to 0. */
  public balance = 1;

  constructor(scene: THREE.Scene) {
    this.root = this.standIn.root;
    const spare = buildTennisRacket(0x16a34a);
    spare.position.set(0, -0.49, -0.07);
    spare.rotation.x = -Math.PI * 0.42;
    this.standIn.rightArmPivot.add(spare);
    gripRacket(this.racket);
    this.actor = this.makeBody(null);
    this.root.visible = false;
    scene.add(this.root);
  }

  /** Who the bot looks like. With an unknown look it is the usual tennis player. */
  public dress(look: LookChoice): void {
    const known = CHARACTERS.some((c) => c.person === look.person) ? look : null;
    if (known?.person === this.look?.person && known?.shirt === this.look?.shirt) return;
    this.look = known;
    this.root.remove(this.actor.container);
    this.actor.container.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
    this.standIn.body.visible = true;
    this.actor = this.makeBody(known);
  }

  private makeBody(look: LookChoice | null): RiggedHumanActor {
    const actor = look
      ? makeActor(look, this.standIn.body)
      : new RiggedHumanActor(
          'athlete_female',
          1.75,
          { jerseyHex: '#15803d', accentHex: '#f8fafc', shortsHex: '#f8fafc', shoesHex: '#f8fafc', hideGlasses: true },
          this.standIn.body,
          'kit_tennis'
        );
    actor.wearKit(true);
    actor.attachToRightHand(this.racket);
    this.size = actor.height / 1.88;
    this.root.add(actor.container);
    return actor;
  }

  /** Puts it where it belongs before a serve. */
  public place(serves: boolean, court: 1 | -1): void {
    this.x = standX(serves);
    this.z = standZ(serves, court);
    this.vx = 0;
    this.vz = 0;
    this.plan = null;
    this.seen = null;
    this.recovers = 0;
    this.atNet = false;
    this.habit = 0;
    this.balance = 1;
    restSwing(this.swing);
  }

  /** `foeX` and `foeZ`: where the player is, as the player sees it. `court` is the court as the bot sees it. */
  public update(dt: number, match: TennisMatch, court: CourtView, foeX: number, foeZ: number): void {
    const ball = this.watch(match);
    this.run(dt, match, ball);
    if (ball) this.hitBack(match, ball, -foeX, -foeZ);
    this.serve(dt, match);
    this.moveRacket(dt, match, ball);
    this.show(dt, match, court);
  }

  /** The ball while it is coming to the bot. */
  private watch({ shown, stage, t }: TennisMatch): BallNow | null {
    if (stage !== 'rally' || shown?.by !== 'me') return null;
    const { ball } = this;
    shown.flight.at(t, ball);
    ball.x = -ball.x;
    ball.z = -ball.z;
    ball.vx = -ball.vx;
    ball.vz = -ball.vz;
    return ball.vx < -0.5 ? ball : null;
  }

  /** On the nearer side of a ball that passes at `z`, a bit more often for the side it likes better. */
  private beside(z: number): number {
    const likes = this.style.weak === 'backhand' ? 0.35 : -0.35;
    return clamp(this.z < z + likes ? z - HIT_ASIDE_M * this.size : z + 0.66 * this.size, -(DOUBLES_LINE + 1.6), DOUBLES_LINE + 1.6);
  }

  /** A long rally goes to its legs, so whoever keeps it running gets their chance. */
  private get legsLeft(): number {
    return 1 - Math.min(0.42, 0.045 * Math.max(0, this.rally - 4));
  }

  private get speed(): number {
    return lerp(3.3, 5.05, this.level) * this.style.runs * this.legsLeft;
  }

  /** Back to the middle it goes at a jog, so whoever hits the next ball soon finds the court open. */
  private get jog(): number {
    return lerp(1.8, 2.9, this.level) * this.style.runs * this.legsLeft;
  }

  /** Seconds until it has seen where a ball goes. */
  private get eyes(): number {
    return lerp(0.42, 0.2, this.level);
  }

  /** What it can get to in time to do something with it. */
  public get runner(): Runner {
    _runner.sees = this.eyes + 0.2;
    _runner.mps = this.speed;
    _runner.reach = this.reach;
    return _runner;
  }

  private get reach(): number {
    return lerp(1.95, 2.3, this.level);
  }

  private run(dt: number, match: TennisMatch, ball: BallNow | null): void {
    this.recovers = Math.max(0, this.recovers - dt);
    this.rally = match.rally;
    this.follow(dt, match, ball);
    // Leaning to the side the player likes to hit to
    let toX = -(this.atNet ? AT_NET : AT_BASE);
    let toZ = this.habit * lerp(0.35, 1.15, this.level);
    // On the way forward there is no time to lose
    let most = this.atNet && this.x < -AT_NET - 0.6 ? this.speed * 1.1 : this.jog;
    if (this.plan) {
      toX = this.plan.x;
      toZ = this.plan.z;
      most = this.speed;
    } else if (match.stage !== 'rally') {
      // Walks to its place during the break, and stands still to serve
      const next = match.stage === 'between' ? match.upNext : match;
      toX = standX(next.server === 'them');
      toZ = standZ(next.server === 'them', next.court);
      most = this.speed;
      this.atNet = false;
    }
    const dx = toX - this.x;
    const dz = toZ - this.z;
    const d = Math.hypot(dx, dz);
    const speed = d > 0.14 && this.recovers === 0 ? Math.min(most, d * 5.2) / d : 0;
    // Turning around takes a moment, so a ball behind somebody on their way back is a good one
    const quick = 1 - Math.exp(-lerp(6.5, 9.5, this.level) * dt);
    this.vx += (dx * speed - this.vx) * quick;
    this.vz += (dz * speed - this.vz) * quick;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    this.there = this.plan && d < 0.6 ? this.there + dt : 0;
  }

  /** Sees where a new ball goes, a moment after it was hit, and decides where to meet it. */
  private follow(dt: number, match: TennisMatch, ball: BallNow | null): void {
    if (!ball) {
      this.plan = null;
      this.seen = null;
      return;
    }
    const { flight } = match.shown!;
    if (this.seen !== flight) {
      this.seen = flight;
      this.plan = null;
      this.seesIn = this.eyes;
      const bounce = flight.touches.find((touch) => touch.bounce === 1);
      if (bounce) this.habit += (clamp(-bounce.z / 2.4, -1, 1) - this.habit) * 0.3;
    }
    if (this.seesIn > 0) {
      this.seesIn -= dt;
      return;
    }
    if (this.recovers === 0) this.plan ??= this.planFor(flight, match.t);
  }

  /** The best place to meet this ball: with time to set the feet, at the height of the hips, and rather early than late. */
  private planFor(flight: Flight, now: number): Plan | null {
    let best: Plan | null = null;
    let most = -Infinity;
    for (let at = now + 0.1; at < flight.closedAt - 0.03; at += LOOK) {
      if (at < flight.openAt) continue;
      const { x, y, z, bounces } = flight.at(at, _contact);
      const up = y - FLOOR_Y;
      const volley = bounces === 0;
      if (x < 0.8 || up < 0.25 || up > 2.6 || (volley && !this.atNet && x > 7.5)) continue;
      const toX = -x - HIT_AHEAD_M;
      const toZ = this.beside(-z);
      const spare = at - now - Math.hypot(toX - this.x, toZ - this.z) / this.speed - 0.1;
      const score = (spare < 0 ? spare * 5 : Math.min(spare, 0.4) * 2.5) - Math.abs(up - 1.05) * 0.5 - at * lerp(0.25, 0.6, this.level) - Math.max(0, x - AT_BASE - 1) * 0.4;
      if (score <= most) continue;
      most = score;
      best = { of: flight, x: toX, z: toZ, at, volley };
    }
    return best;
  }

  private hitBack(match: TennisMatch, ball: BallNow, foeX: number, foeZ: number): void {
    const { plan } = this;
    if (this.swing.toHit > 0 || !plan || ball.x > -0.3 || ball.bounces > 1 || ball.y > 2.75) return;
    if (Math.hypot(ball.x - this.x, ball.z - this.z) > this.reach) return;
    const { flight } = match.shown!;
    // A long ball is left to bounce out
    if (flight.ending === 'out' && Math.random() < lerp(0.7, 1, this.level)) return void (this.plan = null);
    const at = flight.meet(match.t, -this.x - HIT_AHEAD_M, 0.42, HIGHEST_HIT);
    if (at === null || !match.canHit('them', at)) return;
    const from = flight.at(at, _contact);
    if (from.bounces === 0 && !plan.volley) return;
    from.x = -from.x;
    from.z = -from.z;

    const { level, style: likes } = this;
    const wait = at - match.t;
    const aside = from.z - this.z;
    const weak = strokeOnSide(aside, false) === likes.weak;
    const off = Math.hypot(from.x - HIT_AHEAD_M - this.x, aside - comfortable(strokeOnSide(aside, false), this.size));
    const balance = (this.balance = balanceOf(off, 0, Math.hypot(this.vx, this.vz), this.there + wait));
    const { toX, toZ, style, timing } = this.pickShot(from, balance, weak, foeX, foeZ);
    const power = powerOf(style, timing * (weak ? 0.84 : 1) * likes.hits, balance, from);
    const stray = strayOf(style, balance) * (Math.random() - 0.5);
    let shot = aimBall(from, depthOf(style, toX, power), clamp(toZ + stray, -SINGLES_LINE + 0.2, SINGLES_LINE - 0.2), style, power, { hurry: hurryIn(match.rally) });
    // Hardly ever by itself, and much more often when it was made to run
    const miss = (lerp(0.1, 0.01, level) + (weak ? 0.025 : 0) + (ball.spin < 0 ? 0.03 : 0) + (from.bounces === 0 ? 0.05 : 0)) * likes.misses + lerp(0.5, 0.3, level) * (1 - balance) ** 1.6;
    if (Math.random() < miss) shot = spoilBall(shot, Math.random(), Math.random());
    match.strike('them', shot, at);
    startSwing(this.swing, wait, aside, from.y - FLOOR_Y, from.x - this.x, isCut(style), this.size);
    this.plan = null;
    this.recovers = wait + 0.12 + lerp(0.8, 0.45, level) * (1 - balance);
    // Forward behind a good one
    const forward = this.x > -6.5 || (this.x > -10.8 && balance > 0.6 && power > 0.7 && Math.random() < likes.nets) || (likes.nets > 0.5 && balance > 0.7 && Math.random() < 0.3);
    this.atNet = forward;
  }

  /** Where to, how, and how well timed. */
  private pickShot(from: BallNow, balance: number, weak: boolean, foeX: number, foeZ: number): { toX: number; toZ: number; style: ShotStyle; timing: number } {
    const { level, style: likes } = this;
    const chance = Math.random;
    const timing = lerp(0.45, 1.25, level) + (chance() - 0.5) * 0.12;
    const away = foeZ > 0 ? -1 : 1;
    if (canSmash(from, this.size)) return { toX: 7.5 + chance() * 2, toZ: away * (1.6 + chance() * 1.8), style: 'smash', timing };
    const netted = foeX < 5.5;
    if (balance < 0.35) {
      // Only to get it back, and to win some time
      if (netted && chance() < 0.7) return { toX: 0, toZ: away * chance() * 2, style: 'lob', timing };
      return { toX: 7 + chance() * 3, toZ: (chance() - 0.5) * 4, style: chance() < 0.35 + likes.slices ? 'slice' : 'topspin', timing };
    }
    // Over somebody at the net, or past them
    if (netted) {
      if (chance() < 0.4) return { toX: 0, toZ: away * 1.5, style: 'lob', timing };
      return { toX: 8 + chance() * 2, toZ: away * lerp(0.6 + chance() * 2.4, 2.7 + chance() * 0.9, level), style: 'topspin', timing };
    }
    if (balance > 0.7 && chance() < likes.drops * (foeX > 12.4 ? 2 : foeX > 11 ? 0.8 : 0)) return { toX: 0, toZ: away * (1 + chance() * 2), style: 'drop', timing };
    // Goes for the open court, more so when it can see that the other one will not get there
    const wide = { toX: BASELINE * (0.68 + chance() * 0.14 + 0.1 * level), toZ: away * lerp(1.6, 3.75, level * 0.75 + chance() * 0.25), style: 'topspin' as const, timing };
    const sure = beats(from, wide.toX, wide.toZ, 'topspin', powerOf('topspin', timing * likes.hits, balance, from), PERSON, foeX, foeZ);
    if (!weak && chance() < (sure ? lerp(0.2, 1, level) : lerp(0.15, 1, level) * likes.attacks * (from.x > -9 ? 1.6 : 1))) return wide;
    // Nothing to win yet: deep, and not too close to a line
    const side = chance() < 0.5 ? 1 : -1;
    return { toX: BASELINE * (0.64 + chance() * lerp(0.14, 0.24, level)), toZ: side * chance() * 2.3, style: chance() < likes.slices ? 'slice' : 'topspin', timing: timing * 0.92 };
  }

  private serve(dt: number, match: TennisMatch): void {
    if (match.stage !== 'serve' || match.server !== 'them') {
      this.servesIn = SERVE_PAUSE_S;
      this.served = false;
      return;
    }
    if (match.toss === null) {
      this.servesIn -= dt;
      const ready = Math.hypot(this.x - standX(true), this.z - standZ(true, match.court)) < 0.3;
      if (this.servesIn <= 0 && ready) match.throwUp('them', this.z);
      return;
    }
    if (this.served || match.toss < SERVE_S - SERVE_SWING_S) return;
    this.served = true;
    const { level } = this;
    // First serves are riskier than second serves, as in real play
    const long = Math.random() < (match.second ? 0.04 : lerp(0.3, 0.22, level));
    const toX = long ? SERVICE_LINE + 0.35 + Math.random() * 0.9 : SERVICE_LINE * lerp(0.74, 0.86, level);
    const toZ = -match.court * lerp(0.45, SINGLES_LINE - 0.45, 0.25 + Math.random() * 0.55);
    const from = serveContact(this.x, this.z, match.toss + SERVE_SWING_S, this.size);
    startServeSwing(this.swing, SERVE_SWING_S, from.y - FLOOR_Y, match.toss, this.size);
    match.serve('them', aimBall(from, toX, toZ, 'topspin', lerp(0.26, 0.95, level) * this.style.hits, { serve: true }), SERVE_SWING_S);
    this.recovers = SERVE_SWING_S + 0.15;
    this.atNet = Math.random() < this.style.nets * 0.5;
  }

  private moveRacket(dt: number, match: TennisMatch, ball: BallNow | null): void {
    const w = this.swing;
    if (w.toHit > 0) {
      if (match.stage === 'rally') {
        const { steps } = this;
        lastSteps(w, dt, this.size, steps);
        this.x += steps.ahead;
        this.z += steps.right;
        w.ball[0] -= steps.right + this.vz * dt;
        w.ball[2] += steps.ahead + this.vx * dt;
      }
      advanceSwing(w, dt);
    } else if (w.follow > 0) advanceSwing(w, dt);
    else if (match.stage === 'over' && !match.won) {
      w.name = 'cheer';
      w.t = 1 - match.left / match.cheer;
    } else if (match.toss !== null && match.server === 'them') {
      w.name = 'serve';
      w.t = tossStroke(match.toss);
    } else {
      // Takes the racket back on the side the ball is coming to
      const at = ball && match.shown!.flight.meet(match.t, -this.x - HIT_AHEAD_M, 1.2, HIGHEST_HIT);
      if (at !== null && at - match.t < 0.85) {
        w.name = strokeOnSide(-match.shown!.flight.at(at, _contact).z - this.z, false);
        w.t = Math.min(READY_TO_HIT.back, w.t + dt * 1.2);
      } else w.t = Math.max(0, w.t - dt * 2);
    }
  }

  private show(dt: number, match: TennisMatch, court: CourtView): void {
    this.root.position.set(worldX(court, this.x, this.z), court.y + FLOOR_Y + hopNow(this.swing), worldZ(court, this.x, this.z));
    this.root.rotation.y = -headingOf(court);
    const { actor, swing: w } = this;
    if (!actor.ready) return this.moveStandIn(dt);
    const steps = this.legs.follow(dt, this.x, this.z, w.hasBall, actor);
    const beaten = match.stage === 'over' && match.won;
    actor.update({
      dt,
      anim: steps.anim,
      animSpeed: steps.animSpeed,
      sportsPose: beaten ? 'none' : w.t > 0 ? 'tennis_stroke' : 'tennis_ready',
      posePhase: w.t > 0 ? w.t : performance.now() * 0.001 + 2,
      stroke: w.name,
      strikePoint: w.hasBall ? w.ball : null,
      stretch: w.stretch,
    });
  }

  private moveStandIn(dt: number): void {
    const { leftLegPivot, rightLegPivot, leftArmPivot, rightArmPivot } = this.standIn;
    const speed = Math.hypot(this.vx, this.vz);
    this.stride += speed > 0.3 ? dt * (speed * 2.1 + 2.2) : 0;
    const swing = speed > 0.3 ? Math.sin(this.stride) * 0.55 : 0;
    leftLegPivot.rotation.x = swing;
    rightLegPivot.rotation.x = -swing;
    leftArmPivot.rotation.x = -swing * 0.65;
    rightArmPivot.rotation.x = -Math.sin(Math.max(0, this.swing.t) * Math.PI) * 1.95;
  }
}

const _contact = newBall();
const _runner: Runner = { sees: 0, mps: 0, reach: 0 };
