import * as THREE from 'three';
import type { Pose } from '../net/protocol';
import type { DrivingAudio } from './audio';
import type { CameraTargetOverride } from './cameraRig';
import type { RiggedHumanActor } from './humanCharacter';
import type { BuiltTennisCourt } from './parksAndCourts';
import type { OnFootInputs, PlayerOnFoot } from './playerOnFoot';
import type { CourtRecord } from './profile';
import { readBest, saveChoice } from './savedChoice';
import type { MatchCallbacks, MatchLink, MatchSetup, SportEngine } from './sportMatch';
import {
  BASELINE,
  DOUBLES_LINE,
  FLOOR_Y,
  SERVICE_LINE,
  SINGLES_LINE,
  aimBall,
  hurryIn,
  landing,
  newBall,
  type BallNow,
  type ShotStyle,
} from './tennisBall';
import { TennisBot, botLevel } from './tennisBot';
import { courtX, courtZ, fromOtherEnd, headingOf, worldX, worldZ, type CourtView } from './tennisCourt';
import { BallOnCourt, buildTennisRacket, gripRacket } from './tennisGear';
import { TennisMatch, standX, standZ, type TennisNews, type Who } from './tennisMatch';
import { READY_TO_HIT } from './tennisStrokes';
import {
  HIGHEST_HIT,
  HIT_AHEAD_M,
  LUNGE,
  Legs,
  SERVE_SWING_S,
  TOSS_RELEASE_S,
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
  tossAt,
  tossStroke,
} from './tennisSwing';

type Tone = 'good' | 'bad' | 'plain' | 'hint';

export interface TennisHudState {
  onCourt: boolean;
  /** Who the player is up against, or null while just knocking the ball about. */
  against: string | null;
  mine: number;
  theirs: number;
  serves: Who;
  /** Shots in the rally that is going on, and in the longest one so far. */
  rally: number;
  best: number;
  callout: string;
  calloutTone: Tone;
  /** The countdown, or who everybody waits for. */
  big: string;
  /** The player is about to serve. */
  serving: boolean;
  /** This is the moment to press the button. */
  pressNow: boolean;
  charging: boolean;
  meterAnchorY: number;
  meterFeedback: '' | 'green' | 'early' | 'late' | 'miss';
  meterFeedbackLabel: string;
  meterFeedbackTimer: number;
  meterDisplayValue: number;
  meterDisplayGreenMin: number;
  meterDisplayGreenMax: number;
  meterDisplayLabel: string;
}

/** The green part of the shot meter. */
const GREEN_FROM = 0.62;
const GREEN_TO = 0.86;
const isGreen = (power: number): boolean => power >= GREEN_FROM && power <= GREEN_TO;

/** The aiming ring starts this far behind the net for every ball: deep, but not risky. */
const DEEP = 8.4;
/** How close to the net the player may come, and how far they can run after a ball in a match. */
const AT_NET = -0.65;
const FURTHEST_BACK = -(BASELINE + 3.4);
const FURTHEST_ASIDE = DOUBLES_LINE + 2.5;
/** Knocking about starts this close to the lines, and ends further away than that. */
const NEAR_END = BASELINE + 4.4;
const NEAR_SIDE = DOUBLES_LINE + 2.8;
/** From this far away, whoever knocks about there gets ready (m). */
const NEARBY = 45;
/** With buttons on the screen and with a keyboard. The big button says Hit or Serve. */
const HOW_TO = { touch: 'Hold to hit, let go in the green', keys: 'Hold Space, let go in the green' };
/** After this long without a serve, the game serves: with nothing pressed, or in all. */
const SERVE_BY_ITSELF_S = 12;
const LONGEST_SERVE_S = 25;
/** From this far away the player gets to a ball, and with a dive from further (m). */
const REACH = 3.25;
const DIVE_REACH = 4.2;
/** An arm stretched out as far as it goes gets to a ball this far from the comfortable spot (m). */
const ARM = 0.8;
/** Letting go this much before the ball is in reach still counts. */
const EARLY_S = 0.42;
/** Between two points, the player can move this long before they go to their next place. */
const FREE_S = 0.6;

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const _hand = new THREE.Vector3();
const _contact = newBall();
const _steps = { right: 0, ahead: 0 };
const _spot = { dx: 0, dz: 0, away: 0, left: 0 };

const isOn = (c: BuiltTennisCourt, x: number, z: number): boolean =>
  Math.abs(courtX(c, x, z)) < NEAR_END && Math.abs(courtZ(c, x, z)) < NEAR_SIDE;

/**
 * Tennis on Revere's courts: the player's legs, strokes and shot meter, the camera, and what is on screen. Walking onto
 * a court knocks the ball about with the bot. startMatch() plays for points, against the bot or a friend.
 *
 * All places are as the player sees the court, with themselves at -x, whichever end they stand at.
 */
export class TennisEngine implements SportEngine {
  /** The court the player is on, with a racket in hand. */
  public activeCourt: BuiltTennisCourt | null = null;
  public match: MatchSetup | null = null;
  /** Says at which courts, by their place in world.tennisCourts, nobody can knock about right now. For the park. */
  public closed: (court: number) => boolean = () => false;
  /** Everybody else in the room, to leave a court to those who are playing on it. */
  public friends: () => Iterable<{ readonly pose: Pose | null }> = () => [];

  private view: CourtView | null = null;
  private farView: CourtView | null = null;
  /** The fence behind the player, which would be in the picture. */
  private fence: BuiltTennisCourt['fences'][number] = [];
  private play: TennisMatch | null = null;
  private link: MatchLink | null = null;
  private tell: MatchCallbacks | null = null;
  /** The match here is over. The player keeps the racket, but only knocks about after having walked off. */
  private doneWith: BuiltTennisCourt | null = null;

  private hired: TennisBot | null = null;
  private readonly marks: BallOnCourt;
  private readonly standInRacket = buildTennisRacket(0x2563eb);
  private readonly racket = buildTennisRacket(0x2563eb);
  private readonly ball: BallNow = newBall();
  /** How far from there the ball is drawn: a friend's hit that came in late brings it back in a curve, not in a jump. */
  private readonly drift = { x: 0, y: 0, z: 0 };
  private hits = 0;

  private x = 0;
  private z = 0;
  private vx = 0;
  private vz = 0;
  private readonly legs = new Legs();
  private lungeLeft = 0;
  private lungeCooldown = 0;
  private lungeVx = 0;
  private lungeVz = 0;
  private readonly swing = newSwing();
  /** Seconds in the stage the match is in, and in this serve without touching the controls. */
  private stageFor = 0;
  private stage: TennisMatch['stage'] = 'countdown';
  private idleFor = 0;
  private servedByGame = false;
  /** The player moved by themselves while waiting for a serve, so they stay where they are. */
  private tookOver = false;

  private prevLunge = false;
  private prevShoot = false;
  private prevSpecial = false;
  private charging = false;
  private power = 0;
  private style: ShotStyle = 'topspin';
  private chargeStyle: ShotStyle = 'topspin';
  /** A button let go a little too early still counts when the ball gets there. */
  private early: { left: number; power: number; style: ShotStyle } = { left: 0, power: 0, style: 'topspin' };
  private aimX = 0;
  private aimZ = 0;

  private meter = { feedback: '' as TennisHudState['meterFeedback'], label: '', left: 0, value: 0, shot: '' };
  private best = readBest('revere_tennis_best_rally');
  private readonly callout = { text: '', tone: 'plain' as Tone, left: 0 };
  private readonly hud: TennisHudState;
  private readonly howTo: string;

  private camReady = false;
  private readonly cam: CameraTargetOverride = { camX: 0, camY: 0, camZ: 0, lookX: 0, lookY: 0, lookZ: 0, fov: 56 };

  constructor(
    private readonly scene: THREE.Scene,
    private readonly courts: BuiltTennisCourt[],
    private readonly player: PlayerOnFoot,
    private readonly audio: DrivingAudio,
    /** The player's games so far. The bot gets a little better with every win. */
    private readonly record: () => Readonly<CourtRecord>,
    /** To know the shape of the screen. */
    private readonly camera: { readonly aspect: number },
    touch: boolean
  ) {
    this.howTo = touch ? HOW_TO.touch : HOW_TO.keys;
    // One for the figure that stands in while the real person loads
    this.standInRacket.position.set(0, -0.49, -0.07);
    this.standInRacket.rotation.x = -Math.PI * 0.42;
    player.rig.rightArmPivot.add(this.standInRacket);
    gripRacket(this.racket);
    player.humanActor.attachToRightHand(this.racket);
    player.onActor = (actor) => actor.attachToRightHand(this.racket);
    this.standInRacket.visible = this.racket.visible = false;
    this.marks = new BallOnCourt(scene);
    this.hud = {
      onCourt: false, against: null, mine: 0, theirs: 0, serves: 'me', rally: 0, best: 0,
      callout: '', calloutTone: 'plain', big: '', serving: false, pressNow: false, charging: false,
      meterAnchorY: 0, meterFeedback: '', meterFeedbackLabel: '', meterFeedbackTimer: 0,
      meterDisplayValue: 0, meterDisplayGreenMin: GREEN_FROM, meterDisplayGreenMax: GREEN_TO, meterDisplayLabel: '',
    };
  }

  /** Its body has to be downloaded, so it is only made once the player comes near a court. */
  private get bot(): TennisBot {
    return (this.hired ??= new TennisBot(this.scene));
  }

  public startMatch(setup: MatchSetup, link: MatchLink | null, tell: MatchCallbacks): void {
    const court = this.courts[setup.court];
    if (!court || !this.player.active) return;
    this.exitCourt();
    this.match = setup;
    this.link = link;
    this.tell = tell;
    const play = this.enter(court, setup.side === 1 ? fromOtherEnd(court) : court, new TennisMatch(
      { side: setup.side, target: Math.max(1, setup.target), score: setup.score, link, now: () => performance.now() / 1000 },
      this.news
    ));
    const { server, court: from } = play.upNext;
    this.x = standX(server === 'me');
    this.z = standZ(server === 'me', from);
    const { won, lost } = this.record();
    if (won + lost === 0) this.say(this.howTo, 'hint', 4);
    if (link) return;
    const { bot } = this;
    bot.dress(setup.opponent.look);
    bot.level = botLevel(this.record());
    bot.place(server === 'them', from);
    bot.root.visible = true;
  }

  public endMatch(): void {
    if (!this.match) return;
    this.match = null;
    this.link = null;
    this.tell = null;
    this.stop();
  }

  /** Off the court: on foot, into the car or onto a train. A match stays set until the park ends it. */
  public exitCourt(): void {
    this.stop();
    this.doneWith = null;
    this.standInRacket.visible = this.racket.visible = false;
    this.player.setBasketballSuppressed(false);
  }

  /** The player has a racket in hand, for friends to see. */
  public get holdsRacket(): boolean {
    return this.racket.visible;
  }

  /** No more play here, but the player keeps the racket until they walk off. */
  private stop(): void {
    this.play?.dispose();
    this.play = null;
    this.view = null;
    this.farView = null;
    for (const part of this.fence) part.visible = true;
    this.fence = [];
    this.doneWith = this.activeCourt;
    this.activeCourt = null;
    this.player.setExternalSportsPose(null);
    if (this.hired) this.hired.root.visible = false;
    this.marks.hide();
  }

  private enter(court: BuiltTennisCourt, view: CourtView, play: TennisMatch): TennisMatch {
    this.activeCourt = court;
    this.view = view;
    this.farView = fromOtherEnd(view);
    this.fence = court.fences[view === court ? 0 : 1] ?? [];
    for (const part of this.fence) part.visible = false;
    this.play = play;
    this.player.setBasketballSuppressed(true);
    this.racket.visible = true;
    this.camReady = false;
    this.vx = this.vz = 0;
    this.lungeLeft = 0;
    this.stage = play.stage;
    this.stageFor = 0;
    this.idleFor = 0;
    this.callout.left = 0;
    this.hits = 0;
    Object.assign(this.drift, { x: 0, y: 0, z: 0 });
    restSwing(this.swing);
    this.letGo();
    this.aimServe(play);
    return play;
  }

  private knockAbout(court: BuiltTennisCourt): void {
    const { player, bot } = this;
    const view = courtX(court, player.x, player.z) > 0 ? fromOtherEnd(court) : court;
    this.x = Math.min(AT_NET, courtX(view, player.x, player.z));
    this.z = courtZ(view, player.x, player.z);
    const play = this.enter(court, view, new TennisMatch({ side: 0, target: null, link: null, now: () => 0 }, this.news));
    bot.dress(null);
    bot.level = null;
    bot.place(false, play.court);
    bot.root.visible = true;
    this.say(this.howTo, 'hint', 5);
  }

  /** The player may have walked onto a court, off it, or got into the car. */
  private lookForCourt(): void {
    const { player, courts, activeCourt } = this;
    if (!player.active) {
      if (activeCourt) this.exitCourt();
      return;
    }
    if (this.match) return;
    const here = activeCourt ?? this.doneWith;
    if (here && isOn(here, player.x, player.z)) {
      // Two of them with a racket: they are playing each other
      if (activeCourt && (this.friendsOn(activeCourt) > 1 || this.closed(courts.indexOf(activeCourt)))) this.exitCourt();
      return;
    }
    if (here) this.exitCourt();
    for (const court of courts) {
      if (Math.hypot(court.x - player.x, court.z - player.z) > NEARBY) continue;
      if (isOn(court, player.x, player.z) && !this.friendsOn(court) && !this.closed(courts.indexOf(court))) return this.knockAbout(court);
      this.hired ??= new TennisBot(this.scene);
    }
  }

  /** How many friends are on a court with a racket in hand. */
  private friendsOn(court: BuiltTennisCourt): number {
    let count = 0;
    for (const { pose } of this.friends()) if (pose?.kind === 'foot' && pose.racket && isOn(court, pose.x, pose.z)) count++;
    return count;
  }

  public update(dt: number, player: PlayerOnFoot, inputs: OnFootInputs): TennisHudState {
    this.callout.left = Math.max(0, this.callout.left - dt);
    this.meter.left = Math.max(0, this.meter.left - dt);
    this.early.left = Math.max(0, this.early.left - dt);
    this.lookForCourt();
    const { play, view } = this;
    if (!play || !view) {
      // Still dressed for it after a match, until they walk off
      player.setBasketballSuppressed(this.doneWith !== null);
      return this.readHud();
    }
    this.standInRacket.visible = !player.humanActor.ready;
    this.watchStage(play, dt);
    this.move(dt, play, inputs);
    this.standThere(view);
    this.followWithCamera(dt, play, view);
    this.useRacket(dt, play, inputs);
    play.update(dt);
    // Match point was played, and the match has been put away
    if (this.play !== play) return this.readHud();
    this.readBall(dt, play, view);
    if (!this.link) this.bot.update(dt, play, this.farView!, this.x, this.z);
    this.moveRacket(dt, play);
    this.draw(dt, play, view);
    return this.readHud();
  }

  private watchStage(play: TennisMatch, dt: number): void {
    this.stageFor += dt;
    if (this.stage === play.stage) return;
    this.stage = play.stage;
    this.stageFor = 0;
    this.idleFor = 0;
    this.servedByGame = false;
    this.tookOver = false;
    if (play.stage !== 'serve') return;
    this.letGo();
    this.aimServe(play);
    if (this.match && play.server === 'me') this.say(play.second ? 'Second serve' : 'Your serve', 'plain', 1.3);
  }

  /** What the match has to say. */
  private readonly news: TennisNews = {
    play: () => {
      this.audio.playWhistle();
      this.say('Play', 'plain', 0.9);
    },
    hit: () => {
      const { start } = this.play!.shown!.flight;
      this.audio.playTennisHit(clamp((Math.hypot(start.vx, start.vz) - 6) / 11, 0.3, 1));
    },
    touch: ({ what, x, z, in: good, bounce }, by) => {
      if (what === 'net' || what === 'tape') this.audio.playTennisNet();
      else if (bounce < 4) this.audio.playTennisBounce();
      const { flight } = this.play!.shown!;
      if (what === 'tape' && flight.serveTo === 0) this.say('Net cord', 'plain', 0.9);
      if (bounce === 1 && flight.ending !== 'net') this.marks.flashAt(this.view!, by === 'me' ? x : -x, by === 'me' ? z : -z, good);
    },
    call: (words, point) => {
      this.letGo();
      if (point) this.audio.playTennisPoint(point === 'me');
      this.say(words, point === 'me' ? 'good' : point ? 'bad' : 'plain', 1.4);
      const { rally } = this.play!;
      if (this.match || rally <= this.best) return;
      this.best = rally;
      saveChoice('revere_tennis_best_rally', String(rally));
    },
    score: (mine, theirs) => this.tell?.score(mine, theirs),
    over: (won) => {
      const { tell } = this;
      this.endMatch();
      tell?.over(won);
    },
  };

  private say(text: string, tone: Tone, seconds: number): void {
    Object.assign(this.callout, { text, tone, left: seconds });
  }

  /** Puts the shot meter away. */
  private letGo(): void {
    this.charging = false;
    this.power = 0;
    this.early.left = 0;
  }

  // ------------------------------------------------------------------------------------------------------ footwork

  private move(dt: number, play: TennisMatch, inputs: OnFootInputs): void {
    const fwd = (inputs.forward ? 1 : 0) - (inputs.backward ? 1 : 0);
    const side = (inputs.right ? 1 : 0) - (inputs.left ? 1 : 0);
    this.lungeCooldown = Math.max(0, this.lungeCooldown - dt);
    const lunge = Boolean(inputs.jumpBlock) && !this.prevLunge;
    this.prevLunge = Boolean(inputs.jumpBlock);
    if (lunge && play.stage === 'rally' && this.lungeCooldown <= 0) this.startLunge(play, fwd, side);

    if (this.lungeLeft > 0) {
      this.lungeLeft = Math.max(0, this.lungeLeft - dt);
      this.x += this.lungeVx * dt;
      this.z += this.lungeVz * dt;
    } else if (play.waiting || play.stage === 'meeting' || play.stage === 'countdown' || play.stage === 'over') this.steer(0, 0, 15, dt);
    else if (play.stage === 'rally') this.run(dt, play, fwd, side, inputs.sprint);
    else if (play.stage === 'serve' && play.server === 'me') this.stepUpToServe(dt, play, fwd, side);
    else if (play.stage === 'serve' ? (this.tookOver ||= fwd !== 0 || side !== 0) : this.stageFor < FREE_S) this.run(dt, play, fwd, side, inputs.sprint);
    else {
      const next = play.stage === 'between' ? play.upNext : play;
      this.goTo(standX(next.server === 'me'), standZ(next.server === 'me', next.court), dt);
    }

    if (play.stage === 'rally' && this.swing.toHit > 0) {
      lastSteps(this.swing, dt, this.size, _steps);
      this.x += _steps.ahead;
      this.z += _steps.right;
      this.swing.ball[0] -= _steps.right + this.vz * dt;
      this.swing.ball[2] += _steps.ahead + this.vx * dt;
    }
    this.x = Math.min(AT_NET, this.x);
    if (this.match) {
      this.x = Math.max(FURTHEST_BACK, this.x);
      this.z = clamp(this.z, -FURTHEST_ASIDE, FURTHEST_ASIDE);
    }
  }

  private get size(): number {
    return this.player.humanActor.height / 1.88;
  }

  /** Brings the player up to a speed. `rate` is how quickly. */
  private steer(vx: number, vz: number, rate: number, dt: number): void {
    const share = 1 - Math.exp(-rate * dt);
    this.vx += (vx - this.vx) * share;
    this.vz += (vz - this.vz) * share;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
  }

  private goTo(x: number, z: number, dt: number): void {
    const dx = x - this.x;
    const dz = z - this.z;
    const d = Math.hypot(dx, dz);
    const speed = d > 0.05 ? Math.min(6.8, d * 5) / d : 0;
    this.steer(dx * speed, dz * speed, 14, dt);
  }

  private run(dt: number, play: TennisMatch, fwd: number, side: number, sprint: boolean): void {
    const pushing = Math.hypot(fwd, side);
    const speed = pushing > 0 ? ((sprint ? 8.6 : 6.4) * (this.charging ? 0.68 : 1)) / pushing : 0;
    let vx = fwd * speed;
    let vz = side * speed;
    const spot = play.stage === 'rally' && this.charging ? this.bestSpot(play) : null;
    if (spot && spot.away < REACH) {
      // Holding the button takes the feet to the ball by themselves, and the controls mostly aim
      const pull = Math.min(6.4, spot.away / Math.max(0.1, spot.left)) / Math.max(0.01, spot.away);
      vx = vx * 0.35 + spot.dx * pull;
      vz = vz * 0.35 + spot.dz * pull;
    }
    this.steer(vx, vz, pushing > 0 ? 22 : 15, dt);
  }

  /** How far to go from here to meet the ball that is coming at a comfortable distance, and how long that may take. */
  private bestSpot(play: TennisMatch): { dx: number; dz: number; away: number; left: number } | null {
    if (play.shown?.by !== 'them') return null;
    const at = play.shown.flight.meet(play.t, -this.x - HIT_AHEAD_M, 2, HIGHEST_HIT);
    if (at === null) return null;
    const there = play.shown.flight.at(at, _contact);
    const right = -there.z - this.z;
    _spot.dx = -there.x - HIT_AHEAD_M - this.x;
    _spot.dz = right - comfortable(strokeOnSide(right, false), this.size);
    _spot.away = Math.hypot(_spot.dx, _spot.dz);
    _spot.left = at - play.t;
    return _spot;
  }

  /** A dive at the ball, or the way the player is going. */
  private startLunge(play: TennisMatch, fwd: number, side: number): void {
    const { ball } = this;
    const dx = ball.x - this.x;
    const dz = ball.z - this.z;
    const d = Math.hypot(dx, dz);
    const pushing = Math.hypot(fwd, side);
    if (play.shown?.by === 'them' && ball.vx < -0.5 && d > 0.4) this.lungeTo(dx / d, dz / d, 10.4);
    else if (pushing > 0) this.lungeTo(fwd / pushing, side / pushing, 9.6);
    else this.lungeTo(0, 1, 8.6);
  }

  private lungeTo(dx: number, dz: number, speed: number): void {
    this.lungeVx = this.vx = dx * speed;
    this.lungeVz = this.vz = dz * speed;
    this.lungeLeft = 0.28;
    this.lungeCooldown = 0.92;
  }

  /** Whether the player stands where they have to serve from: behind the line, on the right side of the middle. */
  private canServeHere(court: 1 | -1): boolean {
    const across = this.z * court;
    return Math.abs(this.x - standX(true)) < 0.25 && across > 0.1 && across < SINGLES_LINE;
  }

  private stepUpToServe(dt: number, play: TennisMatch, fwd: number, side: number): void {
    // Feet still from the toss until the hit
    if (play.toss !== null || this.swing.toHit > 0) return this.steer(0, 0, 30, dt);
    // Practicing, holding "back" walks off the court
    if (!this.match && fwd < 0 && this.aimX <= 2.4) return this.steer(-4.9, side * 4.9, 16, dt);
    if (!this.canServeHere(play.court)) return this.goTo(standX(true), standZ(true, play.court), dt);
    this.steer((standX(true) - this.x) * 5, side * 4.6, 16, dt);
    this.z = play.court * clamp(this.z * play.court, 0.25, SINGLES_LINE - 0.15);
  }

  /** How far the player is off the ground, reaching for a high ball (m). */
  public get hop(): number {
    return this.activeCourt ? hopNow(this.swing) : 0;
  }

  private standThere(view: CourtView): void {
    const { player } = this;
    player.x = worldX(view, this.x, this.z);
    player.z = worldZ(view, this.x, this.z);
    player.y = view.y + FLOOR_Y;
    player.speed = this.lungeLeft > 0 ? 9.5 : Math.hypot(this.vx, this.vz);
    player.heading = headingOf(view);
    player.rig.root.position.set(player.x, player.y + this.hop, player.z);
    player.rig.root.rotation.y = -player.heading;
  }

  // ------------------------------------------------------------------------------------------------------- strokes

  /**
   * Space hits with topspin and serves, Q slices, or lobs while running forward. Holding fills the meter, letting go
   * swings: in the green the ball goes exactly where the ring is.
   */
  private useRacket(dt: number, play: TennisMatch, inputs: OnFootInputs): void {
    const { shoot } = inputs;
    const special = Boolean(inputs.special);
    const pressedSpecial = special && !this.prevSpecial;
    const pressed = (shoot && !this.prevShoot) || pressedSpecial;
    const letGo = (!shoot && this.prevShoot) || (!special && this.prevSpecial);
    const released =
      (this.chargeStyle === 'topspin' ? !shoot && this.prevShoot : !special && this.prevSpecial) || (!shoot && !special && letGo);
    this.prevShoot = shoot;
    this.prevSpecial = special;
    const finesse: ShotStyle = inputs.forward ? 'lob' : 'slice';
    if (pressed) this.chargeStyle = pressedSpecial ? finesse : 'topspin';
    this.style = (this.charging ? this.chargeStyle !== 'topspin' : special) ? finesse : 'topspin';

    const fwd = (inputs.forward ? 1 : 0) - (inputs.backward ? 1 : 0);
    const side = (inputs.right ? 1 : 0) - (inputs.left ? 1 : 0);
    if (play.waiting) this.letGo();
    else if (play.stage === 'serve' && play.server === 'me') this.useRacketToServe(dt, play, fwd, side, pressed, released);
    else if (play.stage === 'rally') this.useRacketInRally(dt, play, fwd, side, pressed, released, inputs.sprint);
  }

  /** Starts with the ring inside the box across the net. */
  private aimServe(play: TennisMatch): void {
    this.aimX = play.server === 'me' ? SERVICE_LINE * 0.78 : DEEP;
    this.aimZ = -play.court * SINGLES_LINE * 0.52;
  }

  private useRacketToServe(dt: number, play: TennisMatch, fwd: number, side: number, pressed: boolean, released: boolean): void {
    if (this.swing.toHit > 0) return;
    this.aimX = clamp(this.aimX + fwd * 5 * dt, 2.4, SERVICE_LINE - 0.35);
    this.aimZ = -play.court * clamp(-play.court * this.aimZ - play.court * side * 7.5 * dt, 0.32, SINGLES_LINE - 0.32);

    this.idleFor = fwd || side || this.charging ? 0 : this.idleFor + dt;
    if (this.match && !this.charging && (this.idleFor > SERVE_BY_ITSELF_S || this.stageFor > LONGEST_SERVE_S)) this.servedByGame = true;
    if (!this.charging) {
      if (!(pressed || this.servedByGame) || !this.canServeHere(play.court)) return;
      this.charging = true;
      this.power = 0;
      this.meter.left = 0;
      if (this.servedByGame) this.chargeStyle = 'topspin';
      play.throwUp('me', this.z);
    }
    this.power = Math.min(1, this.power + dt * 1.12);
    if (this.servedByGame ? this.power < 0.7 : !released && this.power < 1) return;

    const { power } = this;
    const sweet = isGreen(power) ? 1 : Math.max(0, 1 - Math.abs(power - 0.74) * 2.1);
    const spread = isGreen(power) ? 0 : (1 - sweet) * 0.55 * (Math.random() - 0.5);
    this.showTiming(power, 'Serve');
    // The racket still has to come up to the ball, and a tapped serve needs its toss first
    const clock = play.toss ?? 0;
    const wait = SERVE_SWING_S + Math.max(0, TOSS_RELEASE_S + 0.24 - clock);
    const from = serveContact(this.x, this.z, clock + wait, this.size);
    const style = this.chargeStyle === 'topspin' ? 'topspin' : 'slice';
    const toX = this.aimX + (power > 0.96 ? 1.1 : 0);
    play.serve('me', aimBall(from, toX, this.aimZ + spread, style, clamp(0.46 + sweet * 0.54, 0.34, 1), { serve: true }), wait);
    startServeSwing(this.swing, wait, from.y - FLOOR_Y, clock, this.size);
    this.aimX = DEEP;
    this.letGo();
  }

  private useRacketInRally(dt: number, play: TennisMatch, fwd: number, side: number, pressed: boolean, released: boolean, sprint: boolean): void {
    const { ball } = this;
    const coming = play.shown?.by === 'them' && ball.vx < -0.5;
    if (pressed) {
      this.charging = true;
      this.power = 0.18;
      this.early.left = 0;
      this.meter.left = 0;
    }
    if (this.charging || coming) {
      const wide = SINGLES_LINE - 0.32;
      this.aimZ = clamp(this.aimZ + side * (this.charging ? 12.5 : 5.5) * dt, -wide, wide);
    }
    if (this.charging) {
      // Only now, since running back for a deep ball must not pull the ring short
      this.aimX = clamp(this.aimX + fwd * 9.5 * dt, this.style === 'slice' ? 2.1 : 3.4, BASELINE - 0.55);
      this.power = Math.min(1, this.power + dt * 1.04);
    }

    const away = Math.hypot(ball.x - this.x, ball.z - this.z);
    // Running flat out at a wide ball ends in a dive
    if (released && sprint && coming && this.lungeCooldown <= 0 && away > 2.4 && away < 3.85 && ball.x < 0.25 && ball.bounces <= 1) {
      this.lungeTo((ball.x - this.x) / away, (ball.z - this.z) / away, 10.2);
    }
    const inReach =
      coming && this.swing.toHit === 0 && ball.x < 0.25 && away < (this.lungeLeft > 0 ? DIVE_REACH : REACH) && ball.y < 2.9 && ball.bounces <= 1;
    const saved = this.lungeLeft > 0;
    const waited = this.early.left > 0 && !released;
    // Swings by itself only when the ball is about to get past
    const lastChance = this.charging && away < 1.25 && ball.x < this.x - 0.12;
    const swings = inReach && (saved || released || waited || lastChance);
    if (swings && saved && this.hit(play, 'lob', 0.74, true)) return;
    if (swings && !saved && (waited ? this.hit(play, this.early.style, this.early.power, false) : this.hit(play, this.style, this.power, false))) return;
    if (released) {
      const { power, style } = this;
      this.letGo();
      if (!coming || ball.x < this.x - 1.2) return;
      // How long until it is 3 m away
      if (away - 3 < EARLY_S * Math.hypot(ball.vx, ball.vz)) Object.assign(this.early, { left: EARLY_S, power, style });
      else this.showTiming(power, style, 'Too early');
    }
  }

  /**
   * Swings at the ball that is coming. The shot is decided now, and the ball leaves when it reaches the strings. Says
   * false when the ball is out of reach, above the player's head.
   */
  private hit(play: TennisMatch, style: ShotStyle, power: number, saved: boolean): boolean {
    const { flight } = play.shown!;
    const meets = flight.meet(play.t, -this.x - HIT_AHEAD_M, 0.42, HIGHEST_HIT);
    if (meets === null) return false;
    this.letGo();
    // A serve has to bounce first
    const at = flight.serveTo !== 0 && flight.closedAt > 0 ? Math.max(meets, flight.openAt + 0.01) : meets;
    const from = flight.at(at, _contact);
    from.x = -from.x;
    from.z = -from.z;
    const green = isGreen(power);
    // Far off the green the ball strays, which near the lines can be too far
    const spread = green ? 0 : Math.max(0, Math.abs(power - 0.74) - 0.16) * 1.6 * (Math.random() - 0.5);
    const toZ = this.aimZ + spread;
    const toX = this.depthOf(style) + (style === 'topspin' && power > 0.95 ? 0.9 : 0);
    const force = saved ? 0.58 : green ? clamp(0.76 + (0.86 - Math.abs(power - 0.74)) * 0.22, 0.74, 0.98) : clamp(power, 0.36, 0.94);
    const wait = at - play.t;
    const aside = from.z - this.z;
    const slice = style === 'slice';
    const off = Math.hypot(from.x - HIT_AHEAD_M - this.x, aside - comfortable(strokeOnSide(aside, slice), this.size));
    const missed = off > LUNGE * wait + ARM;
    if (missed) this.showTiming(power, style, 'Too late');
    else if (saved) this.showTiming(power, 'Dive', 'Saved');
    else this.showTiming(power, style);
    startSwing(this.swing, wait, aside, from.y - FLOOR_Y, from.x - this.x, slice, this.size);
    // Too far away, or out before it got here: then it is only a swing
    const hurry = this.match ? hurryIn(play.rally) : 1;
    if (!missed && play.canHit('me', at)) play.strike('me', aimBall(from, toX, toZ, style, force, { hurry }), at);
    return true;
  }

  /** Where a shot comes down: at the ring, but a slice drops short and a lob goes over everybody. */
  private depthOf(style: ShotStyle): number {
    return style === 'lob' ? BASELINE - 1.15 : style === 'slice' ? Math.min(this.aimX, 4.4) : this.aimX;
  }

  /** Leaves the shot meter on screen for a moment, with a word on the timing. */
  private showTiming(power: number, shot: string, words?: string): void {
    const { meter } = this;
    meter.value = clamp(power, 0, 1);
    meter.shot = shot;
    meter.left = 0.72;
    const timing = isGreen(power) ? 'green' : power < GREEN_FROM ? 'early' : 'late';
    meter.feedback = words === 'Too early' ? 'early' : words === 'Too late' ? 'late' : words ? 'green' : timing;
    const close = power >= 0.48 && power <= 0.93;
    meter.label = words ?? (timing === 'green' ? 'Perfect' : `${close ? 'A bit ' : ''}${timing}`);
  }

  /** The player's body: steps, and the racket on its way through a stroke. */
  private moveRacket(dt: number, play: TennisMatch): void {
    const { swing: w, player, ball } = this;
    const { stage } = play;
    if (w.toHit > 0 || w.follow > 0) advanceSwing(w, dt);
    else if (stage === 'over' && play.won) {
      w.name = 'cheer';
      w.t = 1 - play.left / play.cheer;
    } else if (stage === 'serve' && play.server === 'me' && play.toss !== null) {
      w.name = 'serve';
      w.t = tossStroke(play.toss);
    } else if (stage === 'rally' && (this.charging || this.early.left > 0)) {
      // Take the racket back on the side the ball is coming to
      const at = play.shown?.by === 'them' && ball.vx < -0.5 ? play.shown.flight.meet(play.t, -this.x - HIT_AHEAD_M, 1.6, HIGHEST_HIT) : null;
      const right = at === null ? 1 : -play.shown!.flight.at(at, _contact).z - this.z;
      const wasLeft = w.name === 'backhand' || w.name === 'slice';
      w.name = strokeOnSide(right > 0.25 ? 1 : right < -0.25 || wasLeft ? -1 : 1, this.chargeStyle !== 'topspin');
      w.hasBall = false;
      w.t = Math.min(READY_TO_HIT.back, w.t + dt * 1.5);
    } else w.t = Math.max(0, w.t - dt * 2);

    const steps = this.legs.follow(dt, this.x, this.z, w.hasBall, player.humanActor);
    const diving = this.lungeLeft > 0;
    const beaten = stage === 'over' && !play.won;
    player.setExternalSportsPose({
      anim: diving ? 'run' : steps.anim,
      animSpeed: diving ? 1.35 : steps.animSpeed,
      sportsPose: beaten ? 'none' : w.t > 0 ? 'tennis_stroke' : 'tennis_ready',
      posePhase: w.t > 0 ? w.t : performance.now() * 0.001,
      stroke: w.name,
      strikePoint: w.hasBall ? w.ball : null,
      stretch: Math.max(w.stretch, diving ? 0.8 : 0),
    });
    // The figure that stands in while the person loads only lifts its arm
    const arm = player.rig.rightArmPivot.rotation;
    if (w.t > 0) arm.x = 0.55 - Math.sin(w.t * Math.PI) * 2.3;
    arm.z = w.t > 0 ? (w.name === 'backhand' || w.name === 'slice' ? -0.4 : 0.3) : arm.z * 0.82;
  }

  // ---------------------------------------------------------------------------------------------------- the picture

  /** The ball as the player sees it. */
  private readBall(dt: number, play: TennisMatch, view: CourtView): void {
    const { ball, drift } = this;
    const { x, y, z } = ball;
    this.findBall(play, view);
    const left = Math.exp(-11 * dt);
    const hits = play.shown?.n ?? 0;
    if (hits !== this.hits && this.link && Math.hypot(x - ball.x, z - ball.z) > 0.8 && play.shown?.by === 'them') {
      drift.x += x - ball.x;
      drift.y += y - ball.y;
      drift.z += z - ball.z;
    }
    this.hits = hits;
    drift.x *= left;
    drift.y *= left;
    drift.z *= left;
  }

  private findBall(play: TennisMatch, view: CourtView): void {
    const { ball } = this;
    const theirs = play.shown ? play.shown.by === 'them' : play.server === 'them';
    if (play.shown) play.shown.flight.at(play.t, ball);
    else this.holdBall(play, theirs ? this.farView! : view, theirs);
    if (!theirs) return;
    ball.x = -ball.x;
    ball.z = -ball.z;
    ball.vx = -ball.vx;
    ball.vz = -ball.vz;
  }

  /** In the server's left hand, then up in front of the hitting shoulder. As the server sees it. */
  private holdBall({ toss, tossZ }: TennisMatch, view: CourtView, theirs: boolean): void {
    let who: RiggedHumanActor | null = this.player.humanActor;
    let { x, z } = this;
    if (theirs && !this.link) ({ actor: who, x, z } = this.bot);
    else if (theirs) {
      who = this.link!.opponentActor();
      const there = this.link!.opponent();
      x = there ? courtX(view, there.x, there.z) : standX(true);
      z = toss !== null || !there ? tossZ : courtZ(view, there.x, there.z);
    }
    const clock = Math.max(0, toss ?? 0);
    const at = tossAt(x, z, clock, (who?.height ?? 1.88) / 1.88);
    if (clock <= TOSS_RELEASE_S && who?.getHandWorldPosition('left', _hand)) {
      const letGo = smoothstep(clock, TOSS_RELEASE_S - 0.08, TOSS_RELEASE_S);
      at.x = lerp(courtX(view, _hand.x, _hand.z) + 0.06, at.x, letGo);
      at.y = lerp(_hand.y - view.y + 0.09, at.y, letGo);
      at.z = lerp(courtZ(view, _hand.x, _hand.z), at.z, letGo);
    } else if (clock <= TOSS_RELEASE_S) at.y = 1.15;
    Object.assign(this.ball, { x: at.x, y: Math.max(0.2, at.y), z: at.z, vx: 0, vy: 0, vz: 0, spin: 0, bounces: 0 });
  }

  private draw(dt: number, play: TennisMatch, view: CourtView): void {
    const { ball, marks, drift } = this;
    marks.update(dt);
    if (play.waiting) return marks.hide();
    marks.showBall(view, ball.x + drift.x, ball.y + drift.y, ball.z + drift.z, ball.spin, play.stage === 'rally', dt);
    const coming = play.stage === 'rally' && play.shown?.by === 'them' && ball.vx < -0.5;
    const down = coming && ball.bounces === 0 ? landing(ball) : null;
    marks.showLanding(down && down.x < 0 ? view : null, down?.x ?? 0, down?.z ?? 0);
    const serving = play.stage === 'serve' && play.server === 'me' && this.swing.toHit === 0;
    const aiming = serving || (play.stage === 'rally' && this.swing.toHit === 0 && (this.charging || coming));
    marks.showAim(aiming ? view : null, serving ? this.aimX : this.depthOf(this.style), this.aimZ, this.style, this.charging && isGreen(this.power));
  }

  public getCameraOverride(): CameraTargetOverride | null {
    return this.activeCourt && this.player.active && this.camReady ? this.cam : null;
  }

  /** From behind and above, a little to the player's side. */
  private followWithCamera(dt: number, play: TennisMatch, view: CourtView): void {
    const { ball, cam } = this;
    const rally = play.stage === 'rally';
    const cheering = play.stage === 'over' && play.won && this.stageFor > 0.8;
    const camX = cheering ? this.x - 6.4 : -(BASELINE + 9.2) + (this.x + BASELINE) * 0.16;
    const camZ = this.z * (cheering ? 0.8 : 0.44);
    // Upright, the lower part of the screen belongs to the buttons, so look further down
    const ahead = this.camera.aspect < 1 ? -4.6 : 0.25;
    const lookX = cheering ? this.x + 2 : ahead + (rally ? clamp(ball.x * 0.08, -0.9, 1.2) : 0);
    const lookZ = this.z * (cheering ? 0.95 : 0.22) + (rally ? clamp(ball.z * 0.1, -0.8, 0.8) : 0);
    const share = this.camReady ? 1 - Math.exp(-(cheering ? 2.6 : 7.5) * dt) : 1;
    const toward = (from: number, to: number): number => from + (to - from) * share;
    cam.camX = toward(cam.camX, worldX(view, camX, camZ));
    cam.camY = toward(cam.camY, view.y + (cheering ? 3.4 : 6.95));
    cam.camZ = toward(cam.camZ, worldZ(view, camX, camZ));
    cam.lookX = toward(cam.lookX, worldX(view, lookX, lookZ));
    cam.lookY = toward(cam.lookY, view.y + (cheering ? 1.5 : 0.85));
    cam.lookZ = toward(cam.lookZ, worldZ(view, lookX, lookZ));
    cam.fov = this.camReady ? cam.fov + ((this.charging ? 53.5 : 56) - cam.fov) * (1 - Math.exp(-9 * dt)) : 56;
    this.camReady = true;
  }

  private readHud(): TennisHudState {
    const { hud, play, meter, match, callout } = this;
    hud.onCourt = play !== null;
    if (!play) return hud;
    hud.against = match && match.opponent.name;
    hud.mine = play.points.me;
    hud.theirs = play.points.them;
    hud.serves = play.server;
    hud.rally = play.rally;
    hud.best = this.best;
    const name = match?.opponent.name ?? '';
    hud.big = play.waiting ? `Waiting for ${name}` : play.stage === 'countdown' ? String(Math.max(1, Math.ceil(play.left))) : '';
    if (play.stage === 'over' && this.stageFor > 0.9) this.say(play.won ? 'You win' : `${name} wins`, play.won ? 'good' : 'bad', 0.1);
    hud.serving = play.stage === 'serve' && play.server === 'me';
    hud.pressNow = this.shouldPress(play);
    hud.callout = callout.left > 0 ? callout.text : '';
    hud.calloutTone = callout.tone;
    const showing = !this.charging && meter.left > 0;
    hud.charging = this.charging;
    hud.meterAnchorY = (this.view?.y ?? 0) + FLOOR_Y + 1.82;
    hud.meterFeedback = meter.left > 0 ? meter.feedback : '';
    hud.meterFeedbackLabel = meter.left > 0 ? meter.label : '';
    hud.meterFeedbackTimer = meter.left;
    hud.meterDisplayValue = showing ? meter.value : this.power;
    hud.meterDisplayLabel = showing ? meter.shot : play.stage === 'serve' ? 'Serve' : this.style;
    return hud;
  }

  /** The button is best held for about half a second, and let go just before the ball is there. */
  private shouldPress(play: TennisMatch): boolean {
    if (this.charging || this.swing.toHit > 0) return false;
    if (play.stage === 'serve') return play.server === 'me' && this.idleFor > 0.8 && this.canServeHere(play.court);
    if (play.stage !== 'rally' || play.shown?.by !== 'them') return false;
    const at = play.shown.flight.meet(play.t, -this.x - HIT_AHEAD_M, 0.9, HIGHEST_HIT);
    return at !== null && at - play.t < 0.88 && at - play.t > 0.45 && play.canHit('me', at);
  }
}
