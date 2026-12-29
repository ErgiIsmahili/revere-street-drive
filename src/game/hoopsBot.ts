import * as THREE from 'three';
import type { LookChoice } from '../net/protocol';
import { Rotation, celebration, partyPose, type CelebrationId } from './celebrations';
import { DunkRun, SLAMMED, crowds, dunkDrops, rimmed } from './dunkRun';
import { TOP_OF_KEY, type HalfCourt } from './halfCourt';
import { aimShot, type Timing, type V3 } from './hoopsFlight';
import type { HoopsMatch, ShotKind, Side } from './hoopsMatch';
import type { TeamView } from './hoopsTeam';
import { type DunkStyle, type HumanAnimClipName, RiggedHumanActor, type SportsPoseMode } from './humanCharacter';
import { pickDribble, pickGuardStep, pickLocomotion } from './locomotion';
import { makeActor } from './looks';
import type { BasketballHoop } from './parksAndCourts';
import { BOARD_JUMP, SEALED, canTake, edgeOf, glideTo, seals, takeOffAt, timingOfJump, type BoardTiming, type Rebound } from './rebound';
import { Turning, footing, paceTo } from './smooth';
import type { PlayStyle } from './sportMatch';
import { buildStandIn, type CharacterRig } from './standInBody';

const GATHER_S = 0.5;
const STEPBACK_S = 0.3;
const FAKE_S = 0.32;
const RELEASE_S = 0.54;
const REACH_S = 0.28;
/** How long a crossover takes to watch. The burst of speed that beats a defender is shorter. */
export const CROSS_POSE_S = 0.45;
export const CROSS_POSE_RATE = 1.2;
/** A shot nobody else would take: from way out, after a step back, falling over backward behind the board, or on the run. */
type Wild = 'heave' | 'stepback' | 'fadeaway' | 'runner';
const WILD: readonly Wild[] = ['heave', 'heave', 'stepback', 'fadeaway', 'runner'];
/** How fast it drifts away from the rim while it goes up for one, or toward it on the run (m/s). */
const DRIFTS: Record<Wild, number> = { heave: 0, stepback: 1.9, fadeaway: 1.7, runner: -3.1 };
/** From this far out nobody guards (m). */
const HEAVES_FROM = 9.2;
/** How fast the winner takes off for each hop, in meters a second. */
export const CHEER_HOP = 2.6;
/** A rebound is held up high for a moment, then brought down. In all that takes this long (s). */
const SNATCH_S = 0.5;
const HELD_HIGH_S = 0.26;
/** Free of somebody's back for this long after spinning past them (s). */
const SPUN_S = 0.7;
/** This soon after an own rebound it goes right back up (s). */
const PUTBACK_S = 1.2;
const DUNKS: readonly DunkStyle[] = ['tomahawk', 'twohand', 'windmill'];
/** A dunk is within its reach from this close to the rim (m). */
const MEETS_M = 1.2;
/** Where to wait for a pass, from the rim out and to the side (m): around the arc, in between, and next to the rim. */
const OPEN_SPOTS: readonly (readonly [out: number, side: number])[] = [
  [8, 0], [6.6, 4.4], [6.6, -4.4], [1.2, 5.2], [1.2, -5.2], [4.4, 2.8], [4.4, -2.8], [1.3, 2.3], [1.3, -2.3],
];

/** As far as it goes easy on somebody who keeps losing. */
const EASY = -0.8;

/** Everything about the bot that depends on how good it is, from 0 (first game) to 1, or down to EASY, and on what it is good at. */
function traitsOf(skill: number, style: PlayStyle = {}) {
  /** On one side of its game it may be better or worse than on the whole. */
  const at = (more = 0) => {
    const how = THREE.MathUtils.clamp(skill + more, EASY, 1);
    return (weak: number, strong: number) => THREE.MathUtils.lerp(weak, strong, how);
  };
  const from = at();
  const [drive, handle, guard] = [at(style.drives), at(style.handles), at(style.defense)];
  /** The rest of these stop at 1. */
  const swat = (weak: number, strong: number) => THREE.MathUtils.lerp(weak, strong, THREE.MathUtils.clamp(skill + (style.defense ?? 0) + (style.blocks ?? 0), EASY, 2));
  return {
    /** Chance to score without a hand in its face. */
    layup: drive(0.58, 0.92),
    inside: at(style.midrange)(0.43, 0.82),
    deep: at(style.threes)(0.18, 0.4),
    /** How often it goes for an open lane, and for a dunk instead of a layup at the end of it. */
    drives: drive(0.5, 0.86),
    dunks: drive(0.1, 1),
    /** Moves it can put on the player in one possession, and seconds between two of them. */
    shakes: Math.round(handle(0.6, 4)),
    shakeEvery: handle(2.6, 1.3),
    /** Chance to only look like shooting when the player is close, and to see through the same trick. */
    fakes: handle(0.05, 0.4),
    seesFakes: guard(0.15, 0.7),
    /** Meters a second with a good defender in front. */
    crowded: drive(1.8, 3.2),
    /** And on the way to the basket. */
    rush: 5.8 + 1.4 * Math.max(0, style.drives ?? 0),
    /** Meters a second while guarding, while closing out on a shot, and after a loose ball. */
    guardSpeed: guard(4.6, 6.7),
    closeSpeed: guard(4.7, 6.8),
    chaseSpeed: from(4.4, 7),
    /** How far it stays off the player, and how many seconds behind it sees them. */
    gap: guard(2.05, 1.35),
    lag: guard(0.24, 0.09),
    /** Chance that a good move sends it the wrong way, and for how long. */
    bites: guard(0.8, 0.35),
    stun: guard(0.95, 0.55),
    /** How quickly it gets used to a move that comes again and again. */
    learns: guard(0.14, 0.45),
    /** Seconds between two tries to poke the ball away, and how often one works. */
    reachEvery: guard(6, 2.6),
    steals: guard(0.1, 0.34),
    /** Chance to get a hand on a shot, and on a dunk, when it is in the way. */
    blocks: Math.max(0, swat(0.03, 0.22)),
    meets: Math.max(0, swat(0.08, 0.5)),
    /** How much further than others it gets to a shot (m). */
    stretch: 0.45 * Math.min(1, style.blocks ?? 0),
    /** Seconds it takes to jump after the player goes up, and to see where a rebound goes. */
    reacts: guard(0.46, 0.3),
    reads: from(0.3, 0.14),
    /** How often it puts its back into the player when a shot goes up, and how many times a second it gets around theirs. */
    boxes: from(0.7, 1),
    spins: from(0.4, 1.3),
    /** Seconds it is off at most when it goes up for a rebound, and how often it goes right back up with an own one. */
    mistimes: from(0.28, 0.13),
    putbacks: from(0.5, 0.85),
  };
}

/** Of somebody this tall, how much is above everybody else: 0 for most people, 1 from about 2.05 m. */
const overAll = (height: number): number => THREE.MathUtils.clamp((height - 1.88) / 0.17, 0, 1);

/** What the bot goes by. The engine fills it in again every frame. */
export interface BotView {
  readonly game: HoopsMatch;
  readonly side: Side;
  readonly court: HalfCourt;
  readonly hoop: BasketballHoop;
  readonly floorY: number;
  /** The player: where, how fast, and how long they have been going up for a shot. */
  x: number;
  z: number;
  velX: number;
  velZ: number;
  jump: number;
  rising: number;
  /** They stay low in front of the bot, which slows it down. */
  guarding: boolean;
  /** They went for a move and are out of the way for a moment. */
  shaken: boolean;
  /** Where the ball comes down, once it is off the rim. */
  rebound: Rebound | null;
  /** They have their back in the bot, which cannot get past it. */
  boxing: boolean;
  /** How well they cover the bot, 0 to 1. */
  cover: number;
  /** Height of the ball in their dribble, from 0 on the floor to 1 in the hand. */
  dribble: number;
  /** Where the bot is in its own dribble, for people without a recorded one. */
  phase: number;
  readonly ball: THREE.Vector3;
  /** It has the ball itself, and not somebody who plays with it. */
  has: boolean;
  /** It has just scored, or its side has won. */
  scored: boolean;
  /** With teammates, `x`, `z` and all the rest are about whoever it guards and is guarded by. Left out one on one. */
  team?: TeamView;
}

type AttackMove = 'probe' | 'drive' | 'stepback';
/** Moves of the player that the bot gets used to. */
export type Trick = 'cross' | 'stepback' | 'fadeaway' | 'dunk';
/** How much of that is left one possession later. */
const FORGETS = 0.75;

/** The other player when no friend is around: plays both ends, and wears whatever it is told to. */
export class HoopsBot {
  public x = 0;
  public z = 0;
  public heading = 0;
  public jump = 0;
  public readonly actor: RiggedHumanActor;
  /** Seconds left of having been sent the wrong way. */
  public stunned = 0;
  public dunk: DunkRun | null = null;
  /** Hears when the bot makes a move on the player. */
  public onMove: (move: 'cross' | 'stepback') => void = () => {};

  /** How much taller than everybody else it is, from 0 to 1. See overAll(). */
  public readonly tall: number;

  private readonly rig: CharacterRig;
  private traits = traitsOf(0);
  private style: PlayStyle = {};
  public velX = 0;
  public velZ = 0;
  private jumpVel = 0;
  // With the ball
  private move: AttackMove = 'probe';
  private moveLeft = 0;
  private thinkIn = 0;
  private goalX = 0;
  private goalZ = 0;
  private shakes = 0;
  private shakeIn = 0;
  private resets = 0;
  private driveSide: 1 | -1 = 1;
  private hand: 1 | -1 = 1;
  private crossPose = 0;
  private gather = 0;
  private gatherTotal = GATHER_S;
  private fake = 0;
  private kind: ShotKind = 'jumper';
  private releasePose = 0;
  /** The wild shot it means to take this time, and is taking. */
  private wild: Wild | null = null;
  private flings: Wild | null = null;
  /** It is so sure of the shot that it does not even watch. */
  private struts = false;
  private party: { id: CelebrationId; t: number } | null = null;
  private partied = false;
  private readonly parties = new Rotation();
  private dunks = 0;
  /** Decides at the start of a drive whether it ends in a dunk: lower is keener. */
  private dunkRoll = 1;
  // Without it
  private seenX = 0;
  private seenZ = 0;
  private fooled = 0;
  /** How much it expects each move, from 0 to 1. */
  private readonly habits: Record<Trick, number> = { cross: 0, stepback: 0, fadeaway: 0, dunk: 0 };
  /** Seconds left of going along with a move that it saw coming. */
  private closesOut = 0;
  private reachIn = 2;
  private reachPose = 0;
  private offBalance = 0;
  /** Seconds until it goes up with the player, or -1. */
  private jumpIn = -1;
  private sawRise = false;
  private swatIn = -1;
  /** That one is a dunk, which it meets at the rim. */
  private meetsDunk = false;
  /** The player holds it off with their back. */
  public sealed = false;
  /** It wants to box the player out on this shot, and is at it. */
  private wantsToBox: boolean | null = null;
  public boxing = false;
  /** Where the rebound comes down, once it has seen that, and when it means to go up for it. */
  private rebound: Rebound | null = null;
  private goesUpAt = 0;
  private looseFor = 0;
  private boardTiming: BoardTiming | null = null;
  private glide: { x: number; z: number } | null = null;
  /** It went up with the player behind it. */
  private inFront = false;
  private spun = 0;
  private spunSide: 1 | -1 = 1;
  private snatch = 0;
  private putback = 0;
  // Poses
  private steps: HumanAnimClipName = 'idle';
  private dribble: HumanAnimClipName = 'idle';
  private stride = 0;

  constructor(
    private readonly scene: THREE.Scene,
    /** Who it looks like. */
    public readonly look: LookChoice,
    /** Meters, if not as tall as people who look like that. */
    public readonly height?: number,
    private readonly random: () => number = Math.random
  ) {
    this.rig = buildStandIn(0xb91c1c, 0xf8fafc, 0xa8744f, 0x111827);
    this.actor = makeActor(look, this.rig.body, height);
    this.tall = overAll(this.actor.height);
    this.actor.wearKit(true);
    this.rig.root.add(this.actor.container);
    scene.add(this.rig.root);
  }

  /** `skill` is 0 for a first opponent and 1 for the strongest. Below 0 it goes easy on the player. */
  public hire(skill: number, style: PlayStyle = {}): void {
    this.style = style;
    this.traits = traitsOf(THREE.MathUtils.clamp(skill, EASY, 1), style);
    this.habits.cross = this.habits.stepback = this.habits.fadeaway = this.habits.dunk = 0;
  }

  /** Runs into a defender without being the one who gives way. */
  public get strong(): boolean {
    return this.style.strong === true && this.move === 'drive';
  }

  public set visible(visible: boolean) {
    this.rig.root.visible = visible;
  }

  public dispose(): void {
    const { root } = this.rig;
    this.scene.remove(root);
    // Models are shared and stay. The bones and the stand-in are its own
    this.actor.container.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
    root.remove(this.actor.container);
    root.traverse((o) => {
      const { geometry, material } = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      geometry?.dispose();
      material?.dispose();
    });
  }

  /** Going up for a shot, or so it looks: the moment to jump. */
  public get rising(): boolean {
    return this.gather > 0 || this.fake > 0;
  }

  /** For how long (s). */
  public get risingFor(): number {
    return this.gather > 0 ? this.gatherTotal - this.gather + 0.01 : this.fake > 0 ? FAKE_S - this.fake + 0.01 : 0;
  }

  /** Where it is on its way to without the ball, or where it is. */
  public get headsFor(): { x: number; z: number } {
    return Number.isNaN(this.goalX) ? this : { x: this.goalX, z: this.goalZ };
  }

  /** How well it sees a pass coming that goes right past it, from 0 to 1. */
  public get reads(): number {
    return THREE.MathUtils.clamp(this.traits.steals * 2.2, 0.05, 0.8);
  }

  /** Lets go of a pass. */
  public throws(): void {
    this.reachPose = REACH_S;
  }

  /** Has caught one, and makes up its mind right there. */
  public caught(): void {
    this.newBall();
    this.goalX = this.x;
    this.goalZ = this.z;
    this.thinkIn = 0.2;
  }

  /** Sends it somewhere for the start of a possession, or puts it there `atOnce`, facing a point. */
  public place(x: number, z: number, towardX: number, towardZ: number, atOnce: boolean): void {
    this.seenX = x;
    this.seenZ = z;
    this.spot = { x, z, heading: Math.atan2(towardX - x, -(towardZ - z)) };
    if (atOnce) {
      this.x = x;
      this.z = z;
      this.velX = this.velZ = this.jumpVel = this.jump = 0;
      this.heading = this.spot.heading;
      this.dunk = null;
    }
    this.party = null;
    this.stunned = this.offBalance = this.releasePose = 0;
    this.newBall();
  }

  /** The ball changed hands: forget the last possession's plans. */
  public newBall(): void {
    this.move = 'probe';
    this.gather = this.fake = 0;
    this.shakes = 0;
    this.shakeIn = 0;
    this.resets = 0;
    this.fooled = 0;
    this.jumpIn = -1;
    this.sawRise = false;
    this.swatIn = -1;
    this.meetsDunk = false;
    this.closesOut = 0;
    this.flings = null;
    this.struts = false;
    this.wild = this.random() < (this.style.wild ?? 0) ? WILD[Math.floor(this.random() * WILD.length)] : null;
    this.forgetBoard();
    this.reachIn = this.traits.reachEvery * (0.4 + this.random() * 0.8);
    this.hand = this.random() < 0.7 ? 1 : -1;
    this.goalX = NaN;
  }

  private forgetBoard(): void {
    this.rebound = this.glide = this.boardTiming = null;
    this.wantsToBox = null;
    this.boxing = this.sealed = this.inFront = false;
    this.looseFor = 0;
  }

  /** It got the ball off the rim. `own`: after its own miss. */
  public tookBoard(own: boolean): void {
    if (this.jump > 0.2) this.snatch = SNATCH_S;
    if (own && this.random() < this.traits.putbacks) this.putback = PUTBACK_S;
  }

  /** The player has the ball again, and what they did before is a little further back in its mind. */
  public newPossession(): void {
    this.habits.cross *= FORGETS;
    this.habits.stepback *= FORGETS;
    this.habits.fadeaway *= FORGETS;
    this.habits.dunk *= FORGETS;
  }

  /** How much it expects a move by now, from 0 to 1. */
  public expects(trick: Trick): number {
    return this.habits[trick];
  }

  public learns(trick: Trick): void {
    // Nobody likes to be dunked on, and even the worst defender remembers that
    this.habits[trick] = Math.min(1, this.habits[trick] + this.traits.learns + (trick === 'dunk' ? 0.22 : 0));
  }

  /** The player made a move on it from this far away. Returns whether it fell for it. */
  public bites(distance: number, trick: 'cross' | 'stepback'): boolean {
    if (distance > 2.7 || this.stunned > 0) return false;
    const known = this.expects(trick);
    this.learns(trick);
    // The same trick again and again works less and less
    // And after a dunk or two it watches the way to the rim instead of the ball
    const wary = trick === 'cross' ? this.expects('dunk') : 0;
    const falls = this.random() < this.traits.bites * Math.pow(0.62, this.fooled++) * (1 - 0.8 * known) * (1 - 0.6 * wary);
    if (falls) this.stunned = this.traits.stun * (1 - 0.6 * wary);
    else this.closesOut = (trick === 'stepback' ? 1.1 : 0.8) * known;
    return falls;
  }

  /**
   * The player let go of a shot, or took off for a dunk that reaches the rim in `hold` seconds. `known`: how much it
   * expected just that. `toRim`: how far it is from the rim itself.
   */
  public seesShot(kind: ShotKind, timing: Timing, hold: number, away: number, inFront: boolean, known: number, toRim: number): void {
    const { blocks, meets, stretch, closeSpeed } = this.traits;
    if (kind === 'dunk') {
      // Everybody can see that one coming. What counts is who is at the rim in time, also from behind and after a move
      const swatIn = hold * 0.82;
      const runs = closeSpeed * (swatIn - this.stunned);
      if (runs <= 0 || toRim - MEETS_M - stretch > runs || this.random() > (meets + 0.2 * this.expects('dunk')) * (inFront ? 1 : 0.6)) return;
      if (this.jump < 0.1) this.jumpVel = 5.2;
      this.swatIn = swatIn;
      this.meetsDunk = true;
    } else {
      if (this.stunned > 0 || !inFront) return;
      const chance = blocks * (kind === 'layup' ? 1.6 : 1) * (timing === 'green' ? 0.45 : 1) * (1 + 0.6 * this.tall) * (1 + 1.6 * known);
      if (away > 1.45 + 0.3 * this.tall + stretch || this.random() > chance) return;
      if (this.jump < 0.1) this.jumpVel = 4.6;
      this.swatIn = 0.07;
    }
  }

  public update(dt: number, see: BotView): void {
    this.stunned = Math.max(0, this.stunned - dt);
    this.offBalance = Math.max(0, this.offBalance - dt);
    this.releasePose = Math.max(0, this.releasePose - dt);
    this.crossPose = Math.max(0, this.crossPose - dt);
    this.reachPose = Math.max(0, this.reachPose - dt);
    this.snatch = Math.max(0, this.snatch - dt);
    this.putback = Math.max(0, this.putback - dt);
    this.spun = Math.max(0, this.spun - dt);
    this.closesOut = Math.max(0, this.closesOut - dt);
    if (this.gather <= 0 && (this.jump > 0 || this.jumpVel !== 0)) {
      this.jump += this.jumpVel * dt;
      this.jumpVel -= 14.5 * dt;
      if (this.jump <= 0) this.jump = this.jumpVel = 0;
    }

    const { game, side } = see;
    if (this.dunk) this.flyToRim(dt);
    else {
      this.goal(this.x, this.z, 0);
      this.celebrate(dt, see);
      if (game.still) {
        const { spot } = this;
        if (spot) this.goal(spot.x, spot.z, paceTo(Math.hypot(spot.x - this.x, spot.z - this.z), game.wait));
      } else {
        this.spot = null;
        if (see.has) this.attack(dt, see);
        else if (game.ball === side) this.getOpen(dt, see);
        else if (game.ball !== null) this.defend(dt, see);
        else if (game.phase === 'air') this.chase(dt, see);
      }
      this.walk(dt, see);
    }
    this.draw(dt, see);
  }

  private readonly turning = new Turning(12, 26);
  /** Where it runs to during a check, and which way it faces there. */
  private spot: { x: number; z: number; heading: number } | null = null;
  private want = { x: 0, z: 0, speed: 0 };
  private goal(x: number, z: number, speed: number): void {
    this.want.x = x;
    this.want.z = z;
    this.want.speed = speed;
  }

  // With the ball

  private attack(dt: number, see: BotView): void {
    const { game, side, court } = see;
    if (game.mustClear) {
      if (court.isDeep(this.x, this.z)) {
        game.takeBack(side);
        this.newBall();
      } else if (see.team && court.isDeep(see.team.mate.x, see.team.mate.z) && this.passes(see, 0.05)) {
        // Somebody is out there already
      } else {
        // Back out the short way
        const [out, wide] = [court.out(this.x, this.z), court.side(this.x, this.z)];
        const far = (TOP_OF_KEY + 0.5) / Math.max(0.5, Math.hypot(out, wide));
        const [toOut, toSide] = [court.holdOut(Math.max(1, out) * far), court.holdSide(wide * far)];
        this.goal(court.x(toOut, toSide), court.z(toOut, toSide), 5.3);
      }
      return;
    }
    // Down on its feet first
    if (this.gather <= 0 && this.jump > 0 && this.putback <= 0) return;
    if (this.gather > 0) {
      this.gather = Math.max(0, this.gather - dt);
      const done = 1 - this.gather / this.gatherTotal;
      this.jump = Math.sin(Math.min(1, done * 1.15) * Math.PI * 0.5) * 0.44;
      this.jumpVel = 0;
      if (this.gather === 0) this.release(see);
      return;
    }
    if (this.fake > 0) {
      this.fake -= dt;
      if (this.fake > 0) return;
      // Past a player who went up for it
      if (see.jump > 0.15) {
        this.move = 'drive';
        this.moveLeft = 1.6;
      } else this.thinkIn = 0.35;
      return;
    }
    if (Number.isNaN(this.goalX)) {
      this.thinkIn = 0.9 + this.random() * 0.5;
      this.pickSpot(court, 3.8, 7.8, this.style.outside);
      if (this.wild) this.pickWildSpot(court);
    }
    if (see.team?.calls && see.team.free > 0.15) return see.team.pass();

    const { rimPos, inwardX, inwardZ } = see.hoop;
    const rimX = rimPos.x - this.x;
    const rimZ = rimPos.z - this.z;
    const rimDist = Math.hypot(rimX, rimZ) || 1;
    const away = Math.hypot(see.x - this.x, see.z - this.z);
    const inFront = (rimX * (see.x - this.x) + rimZ * (see.z - this.z)) / (rimDist * Math.max(0.05, away));
    const laneBlocked = away < 2.8 && inFront > 0.45;
    const held = see.guarding && away < 2.25;
    this.moveLeft -= dt;
    this.shakeIn -= dt;
    if (this.putback > 0) {
      // Straight back up with it, once it has landed
      this.goal(rimPos.x + inwardX * 0.7, rimPos.z + inwardZ * 0.7, 5);
      if (this.jump > 0) return;
      this.putback = 0;
      if (rimDist < 2.6 && see.cover < 0.3 && this.random() < this.traits.dunks) return this.takeOff(see);
      if (rimDist < 2.9) return this.goUp('layup', 0.34);
    }
    // Hurry before the shot clock runs out
    if (game.clock < 1.6) return this.wild ? this.fling() : this.goUp(rimDist < 1.9 ? 'layup' : 'jumper');

    const { crowded } = this.traits;
    // Past somebody who jumps at nothing
    if (this.move === 'probe' && see.jump > 0.25 && away < 2.6 && rimDist > 2 && this.random() < this.traits.drives * 7 * dt) {
      this.move = 'drive';
      this.moveLeft = 1.8;
      this.dunkRoll = this.random();
    }
    if (this.move === 'drive') {
      const beating = see.shaken || see.jump > 0.15;
      if (beating) {
        // Around the defender, not through
        const wide = 2.4 * this.driveSide;
        this.goal(this.x + (rimX / rimDist) * 2 - inwardZ * wide, this.z + (rimZ / rimDist) * 2 + inwardX * wide, this.traits.rush);
      } else {
        this.goal(rimPos.x + inwardX * 0.8, rimPos.z + inwardZ * 0.8, held && laneBlocked ? crowded : this.traits.rush);
      }
      // Somebody strong goes up over whoever is there
      const clear = see.cover < 0.3 && !laneBlocked;
      const over = this.style.strong && see.cover < 0.62;
      const { dunks } = this.traits;
      if (rimDist < 2.5 && this.dunkRoll < (clear ? dunks : over ? dunks * 0.36 : 0)) this.takeOff(see);
      else if (rimDist < 1.9) this.goUp('layup', 0.42);
      else if ((laneBlocked && away < 1.6 && !beating && !this.style.strong) || this.moveLeft <= 0) {
        if (!this.passes(see, 0.8)) this.goUpOrFake(see);
      }
    } else if (this.move === 'stepback') {
      this.goal(this.x - (rimX / rimDist) * 2, this.z - (rimZ / rimDist) * 2, 6.2);
      if (this.moveLeft <= 0) {
        if (this.wild) this.fling();
        else this.goUp('jumper', 0.32);
      }
    } else {
      this.goal(this.goalX, this.goalZ, held ? crowded : 4.75);
      this.thinkIn -= dt;
      if (Math.hypot(this.goalX - this.x, this.goalZ - this.z) < 0.85 || this.thinkIn <= 0) {
        this.choose(see, rimDist, away, laneBlocked);
      }
    }
  }

  /** At its spot it reads the defense: drive an open lane, shake a tight guard, work closer, or shoot. */
  private choose(see: BotView, rimDist: number, away: number, laneBlocked: boolean): void {
    // With teammates, only now and then
    if (this.wild && (!see.team || this.random() < 0.3)) return this.goWild(rimDist, away);
    this.wild = null;
    if (this.passes(see, see.cover > 0.35 ? 0.75 : 0.3)) return;
    const { shakes, shakeEvery } = this.traits;
    const { trigger = 0, outside } = this.style;
    const deep = see.court.isDeep(this.x, this.z);
    /** Some do not have a shot from all the way out. */
    const inRange = !deep || outside !== 0;
    if (inRange && rimDist > 2.4 && see.cover < (see.team ? 0.3 : 0.5) && this.random() < trigger) return this.goUp('jumper');
    const roll = this.random();
    const open = away > 2.6 || see.cover < 0.2;
    if (open && deep && inRange && roll < 0.6) return this.goUp('jumper');
    // Somebody strong does not wait for the lane to open
    if ((!laneBlocked || this.style.strong) && rimDist > 2.2 && roll < this.traits.drives) {
      this.move = 'drive';
      this.dunkRoll = this.random();
      this.moveLeft = 2.2;
      return;
    }
    if (away < 2 && rimDist > 2.6 && this.shakes < shakes && this.shakeIn <= 0 && roll < 0.85) {
      // Staying low in front does not stop these: the player is out of the way for a moment
      this.shakes++;
      this.shakeIn = shakeEvery;
      this.dunkRoll = this.random();
      if (roll < 0.48 || (outside === 0 && rimDist > 4.8)) {
        this.move = 'drive';
        this.moveLeft = 2;
        // Over to the other hand and off that way
        this.driveSide = this.hand;
        this.hand = this.hand === 1 ? -1 : 1;
        this.crossPose = CROSS_POSE_S;
        this.onMove('cross');
      } else {
        this.move = 'stepback';
        this.moveLeft = STEPBACK_S;
        this.onMove('stepback');
      }
      return;
    }
    if (laneBlocked && rimDist > 4 && this.resets < 3) {
      // Too far out and covered: keep the dribble and try closer in
      this.resets++;
      this.thinkIn = 0.8;
      this.pickSpot(see.court, 2.2, 5, outside);
      return;
    }
    this.goUpOrFake(see);
  }

  /** Gives it to a teammate who is open, this often. */
  private passes({ team }: BotView, often: number): boolean {
    if (!team || team.free < 0.4 || this.random() > team.free * often) return false;
    team.pass();
    return true;
  }

  private goUpOrFake(see: BotView): void {
    // Somebody without a shot from out here goes on looking for a better one
    if (this.style.outside === 0 && see.game.clock > 3 && see.court.isDeep(this.x, this.z)) {
      this.move = 'probe';
      this.thinkIn = 2.4;
      return this.pickSpot(see.court, 2.2, 5, 0);
    }
    if (see.cover > 0.3 && this.random() < this.traits.fakes) {
      this.move = 'probe';
      this.fake = FAKE_S;
    } else this.goUp('jumper');
  }

  /** Somewhere this far out, or as far as it likes: `outside` is how often that is behind the arc. */
  private pickSpot(court: HalfCourt, least: number, most: number, outside?: number): void {
    if (outside !== undefined) [least, most] = this.random() < outside ? [8, 8.8] : [Math.min(least, 3.2), 5.6];
    const out = least + this.random() * (most - least);
    const side = (this.random() - 0.5) * 7.4;
    this.goalX = court.x(out, side);
    this.goalZ = court.z(out, side);
    // All the way out there before anything else
    if (least > TOP_OF_KEY) this.thinkIn = Math.max(this.thinkIn, 2.2);
  }

  /** Where each of its wild shots starts. */
  private pickWildSpot(court: HalfCourt): void {
    const side = this.random() < 0.5 ? 1 : -1;
    const r = this.random();
    const [out, wide] =
      this.wild === 'heave'
        ? [HEAVES_FROM + r * 1.6, side * this.random() * 4]
        : this.wild === 'stepback'
        ? [6.6 + r * 0.8, side * (1 + this.random() * 3)]
        : this.wild === 'fadeaway'
        ? [-0.3 + r * 1.5, side * (4.6 + this.random() * 1.6)]
        : [5.6 + r, side * (1 + this.random() * 3.4)];
    this.goalX = court.x(court.holdOut(out), court.holdSide(wide));
    this.goalZ = court.z(court.holdOut(out), court.holdSide(wide));
    this.thinkIn = 2.4;
  }

  /** It is where it wanted to be. A move first, sometimes, and then up it goes, whoever is there. */
  private goWild(rimDist: number, away: number): void {
    if (this.crossPose > 0.08) return;
    if (away < 2.4 && this.shakes < 1 && this.random() < 0.45) {
      this.shakes++;
      this.hand = this.hand === 1 ? -1 : 1;
      this.crossPose = CROSS_POSE_S;
      this.onMove('cross');
      this.goalX = this.x;
      this.goalZ = this.z;
      this.thinkIn = 0.42;
      return;
    }
    if (this.wild === 'stepback' && rimDist > 3) {
      this.move = 'stepback';
      this.moveLeft = STEPBACK_S * 1.3;
      if (away < 2.7) this.onMove('stepback');
      return;
    }
    this.fling();
  }

  private fling(): void {
    this.flings = this.wild;
    this.goUp(this.wild === 'heave' || this.wild === 'runner' ? 'jumper' : 'fadeaway', this.wild === 'runner' ? 0.32 : 0.42);
  }

  private goUp(kind: ShotKind, seconds = GATHER_S): void {
    this.kind = kind;
    this.move = 'probe';
    this.gather = this.gatherTotal = seconds;
  }

  private release(see: BotView): void {
    const { court, hoop, cover, game, side } = see;
    const { layup, inside, deep } = this.traits;
    const far = court.isDeep(this.x, this.z);
    const isLayup = this.kind === 'layup';
    const { flings } = this;
    // Hands in the face of somebody taller or stronger bother them less, and those who shoot like that anyway hardly at all
    const bothered = flings ? 0.42 : 0.82 - 0.3 * this.tall;
    const drops = this.random() < (isLayup ? layup * (1 - (this.style.strong ? 0.26 : 0.65) * cover) : (far ? deep : inside) * (1 - bothered * cover));
    const late = this.random() < 0.5;
    const missed = cover > 0.6 && this.random() < 0.5 ? 'miss' : late ? 'late' : 'early';
    const timing: Timing = drops && this.random() < 0.7 ? 'green' : drops ? (late ? 'late' : 'early') : missed;
    const hand = this.actor.getHandWorldPosition('right', _hand) ? _hand.y + 0.1 : see.floorY + this.jump + 2.02;
    if (!this.actor.ready) _hand.set(this.x, 0, this.z);
    const from: V3 = [court.out(_hand.x, _hand.z), court.side(_hand.x, _hand.z), hand - hoop.rimPos.y];
    const spot = { out: court.out(this.x, this.z), side: court.side(this.x, this.z) };
    const thrown = aimShot({ from, ...spot, timing, late, layup: isLayup, fadeaway: this.kind === 'fadeaway' || flings === 'runner' }, drops, this.random);
    // Turns around before it comes down
    this.struts = flings === 'heave' && this.random() < 0.55;
    this.jumpVel = 2.6;
    this.releasePose = RELEASE_S;
    game.shoot(side, { ...thrown, kind: this.kind, points: far ? 2 : 1, timing, hold: 0 });
  }

  private takeOff(see: BotView): void {
    const style = DUNKS[this.dunks++ % DUNKS.length];
    // The player can bother it just like it bothers them
    const drops = this.random() < dunkDrops(crowds(see, this, see.hoop.rimPos, see.shaken));
    const slam = drops ? SLAMMED : rimmed(see.court, this.random);
    this.dunk = new DunkRun(see.hoop, this.x, see.floorY, this.z, style, 1, this.jump, slam);
    const { hold } = this.dunk;
    see.game.shoot(see.side, { ...slam, kind: 'dunk', points: 1, timing: drops ? 'green' : 'late', hold, style });
  }

  private flyToRim(dt: number): void {
    const { dunk } = this;
    dunk!.advance(dt);
    this.x = dunk!.x;
    this.z = dunk!.z;
    this.jump = dunk!.jump;
    this.heading = this.turning.next(this.heading, dunk!.heading, 20, dt);
    this.velX = this.velZ = this.jumpVel = 0;
    if (dunk!.done) this.dunk = null;
  }

  // Without the ball

  /** A teammate has it: go where there is room, now and then to the basket, and never where the ball already is. */
  private getOpen(dt: number, { court, game, team }: BotView): void {
    if (!team || team.catching) return;
    this.thinkIn -= dt;
    const there = Math.hypot(this.goalX - this.x, this.goalZ - this.z) < 0.6;
    if (Number.isNaN(this.goalX) || this.thinkIn <= 0) {
      this.thinkIn = 1.5 + this.random() * 1.6;
      const { outside = 0.4 } = this.style;
      let best = -Infinity;
      for (const [out, side] of OPEN_SPOTS) {
        const [x, z] = [court.x(out, side), court.z(out, side)];
        const deep = court.isDeep(x, z);
        // Somebody has to take it back behind the arc first
        if (game.mustClear && !deep) continue;
        const fromBall = Math.min(6, Math.hypot(x - team.carrier.x, z - team.carrier.z));
        const good = fromBall + Math.min(4, team.room(x, z)) * 0.8 + Math.min(4, team.elbows(x, z)) * 0.9 - Math.hypot(x - this.x, z - this.z) * 0.25 + (deep ? outside * 2 : 0) + this.random() * 1.8;
        if (good > best) [best, this.goalX, this.goalZ] = [good, x, z];
      }
    }
    this.goal(this.goalX, this.goalZ, there ? 2 : 5);
  }

  /** Whoever it guards does not have the ball: between them and the rim, but off them, and in the way of a drive. */
  private help({ hoop: { rimPos }, team, x, z }: BotView): void {
    const of = team!.beaten ? team!.carrier : { x, z };
    const [rimX, rimZ] = [rimPos.x - of.x, rimPos.z - of.z];
    const far = Math.hypot(rimX, rimZ) || 1;
    const gap = Math.min(team!.beaten ? 1.2 : 2, far * 0.4);
    const lean = team!.beaten ? 0 : 0.22;
    const [toX, toZ] = [of.x + (rimX / far) * gap, of.z + (rimZ / far) * gap];
    this.goal(toX + (team!.carrier.x - toX) * lean, toZ + (team!.carrier.z - toZ) * lean, this.stunned > 0 ? 1.1 : team!.beaten ? this.traits.closeSpeed : this.traits.guardSpeed);
  }

  private defend(dt: number, see: BotView): void {
    if (see.team && !see.team.onBall) {
      this.seenX = see.x;
      this.seenZ = see.z;
      this.sawRise = false;
      return this.help(see);
    }
    const t = this.traits;
    const { rimPos } = see.hoop;
    // A moment behind the player, but it reads where they are heading
    const ahead = 0.12;
    const follow = Math.min(1, dt / (this.closesOut > 0 ? 0.05 : t.lag));
    this.seenX += (see.x + see.velX * ahead - this.seenX) * follow;
    this.seenZ += (see.z + see.velZ * ahead - this.seenZ) * follow;
    const rimX = rimPos.x - this.seenX;
    const rimZ = rimPos.z - this.seenZ;
    const rimDist = Math.hypot(rimX, rimZ) || 1;
    // It holds its ground near the rim instead of backing up under it
    const gap = Math.min(this.closesOut > 0 ? 0.85 : see.rising > 0 ? 1.05 : t.gap, rimDist * 0.36);
    const slowed = this.stunned > 0 || this.jump > 0.1 ? 1.1 : this.offBalance > 0 ? 2.4 : 0;
    this.goal(this.seenX + (rimX / rimDist) * gap, this.seenZ + (rimZ / rimDist) * gap, slowed || (this.closesOut > 0 ? t.closeSpeed * 1.3 : see.rising > 0 ? t.closeSpeed : t.guardSpeed));

    const away = Math.hypot(see.x - this.x, see.z - this.z);
    if (see.rising > 0 && !this.sawRise && away < 2.2) this.jumpIn = t.reacts;
    // The arms came down again without a shot: does it see that in time?
    if (see.rising === 0 && this.sawRise && this.random() < t.seesFakes) this.jumpIn = -1;
    this.sawRise = see.rising > 0;
    if (this.jumpIn >= 0 && (this.jumpIn -= dt) < 0 && this.jump === 0 && this.stunned <= 0) this.jumpVel = 3.4;

    this.reachIn -= dt;
    // It only reaches for a ball that is low, so a good dribbler can bait it
    if (this.reachIn <= 0 && away < 1.7 && see.rising === 0 && this.stunned <= 0 && see.dribble < 0.5) {
      this.reachIn = t.reachEvery * (0.6 + this.random() * 0.8);
      this.reachPose = REACH_S;
      const running = Math.hypot(see.velX, see.velZ) > 6;
      if (this.random() < t.steals * (running ? 0.5 : 1)) see.game.steal(see.side);
      else this.offBalance = 0.55;
    }
  }

  private chase(dt: number, see: BotView): void {
    const { game, side, ball, floorY, hoop, court } = see;
    const t = this.traits;
    const { x: rimX, z: rimZ } = hoop.rimPos;
    if (this.swatIn >= 0) {
      if ((this.swatIn -= dt) < 0) {
        const there = !this.meetsDunk || Math.hypot(this.x - rimX, this.z - rimZ) < MEETS_M + 0.4 + t.stretch;
        this.meetsDunk = false;
        if (there) game.block(side, game.flightT);
      } else if (this.meetsDunk) return this.goal(rimX + hoop.inwardX * 0.95, rimZ + hoop.inwardZ * 0.95, t.closeSpeed * 1.25);
    }
    const [frontX, frontZ] = [rimX + hoop.inwardX * 1.3, rimZ + hoop.inwardZ * 1.3];
    this.wantsToBox ??= this.random() < t.boxes;
    if (this.sealed && this.spun <= 0 && this.random() < t.spins * dt) {
      this.spun = SPUN_S;
      this.spunSide = this.random() < 0.5 ? 1 : -1;
    }

    if (!game.loose) {
      this.rebound = null;
      this.looseFor = 0;
      if (this.struts) return this.goal(this.x, this.z, 0);
      if (this.stunned > 0) return this.goal(frontX, frontZ, 1.1);
      if (this.jump > 0.1) return;
      if (this.wantsToBox && game.shooter !== side) return this.boxOut(see, frontX, frontZ, 5.8);
      // After its own shot it has to come down first
      return this.goal(frontX, frontZ, this.releasePose > 0.1 ? 1.2 : 4.6);
    }

    this.looseFor += dt;
    if (!this.rebound && see.rebound && this.looseFor > t.reads) {
      this.rebound = see.rebound;
      this.goesUpAt = takeOffAt(see.rebound) + (this.random() + this.random() - 1) * t.mistimes;
    }
    const { rebound } = this;
    const near = Math.hypot(ball.x - this.x, ball.z - this.z);
    if (canTake(near, ball.y - floorY, this.jump, this.boardTiming)) game.grab(side, edgeOf(near, this.boardTiming, this.inFront));
    if (this.stunned > 0) return this.goal(ball.x, ball.z, 1.1);
    if (!rebound) {
      if (this.jump <= 0.1) this.goal(ball.x, ball.z, 3.5);
      return;
    }
    const [toX, toZ] = [court.x(rebound.out, rebound.side), court.z(rebound.out, rebound.side)];
    const far = Math.hypot(toX - this.x, toZ - this.z);
    if (this.jump === 0 && this.jumpVel === 0 && game.flightT >= this.goesUpAt && game.flightT < rebound.low && far < 2.8 && (!this.sealed || this.spun > 0 || far < 1.6)) {
      this.jumpVel = BOARD_JUMP;
      this.inFront = seals(this.x, this.z, see.x, see.z, toX, toZ);
      this.boardTiming = timingOfJump(rebound, game.flightT);
      const helps = this.boardTiming === 'perfect' ? 1 : this.boardTiming === 'good' ? 0.8 : 0.45;
      const speed = far < 0.01 ? 0 : (glideTo(far, rebound.high - game.flightT) * helps) / far;
      this.glide = { x: (toX - this.x) * speed, z: (toZ - this.z) * speed };
      return;
    }
    if (this.jump > 0) return;
    this.glide = null;
    // Nobody got it out of the air
    if (game.flightT > rebound.low) return this.goal(ball.x, ball.z, t.chaseSpeed);
    // The player on its back until it is time to go up, and otherwise straight there
    if (this.wantsToBox && far > 0.9 && seals(this.x, this.z, see.x, see.z, toX, toZ)) this.boxOut(see, toX, toZ, t.chaseSpeed * 0.8);
    else {
      this.boxing = false;
      this.goal(toX, toZ, t.chaseSpeed);
    }
  }

  /** In the player's way to where the ball will be, closer to that than to them, and with its back in them once they are there. */
  private boxOut(see: BotView, toX: number, toZ: number, speed: number): void {
    const [gx, gz] = [see.x - toX, see.z - toZ];
    const far = Math.hypot(gx, gz) || 1;
    const ahead = Math.min(1.3, far * 0.45);
    this.goal(toX + (gx / far) * ahead, toZ + (gz / far) * ahead, speed);
    this.boxing = Math.hypot(see.x - this.x, see.z - this.z) < 1.6;
  }

  // Body

  private cheers({ game, side }: BotView): boolean {
    return game.phase === 'over' && game.shooter === side;
  }

  /** After a basket worth it, and when it has won: once, and it hops if it has nothing better to do. */
  private celebrate(dt: number, see: BotView): void {
    if (this.party && (this.party.t += dt) >= celebration(this.party.id)!.lasts) this.party = null;
    if (!see.scored) {
      this.party = null;
      this.partied = false;
      return;
    }
    if (this.jump > 0 || this.party) return;
    if (this.partied) {
      if (this.cheers(see)) this.jumpVel = CHEER_HOP;
      return;
    }
    this.partied = true;
    const { shot } = see.game;
    const worthIt = this.cheers(see) || this.flings !== null || shot?.kind === 'dunk' || (shot?.points === 2 && this.random() < 0.6) || this.random() < 0.2;
    if (!worthIt) return;
    this.party = { id: this.parties.next(this.random), t: 0 };
  }

  private walk(dt: number, see: BotView): void {
    const { want } = this;
    if (see.game.phase !== 'air') this.boxing = false;
    if (this.glide && this.jump > 0) {
      this.x += this.glide.x * dt;
      this.z += this.glide.z * dt;
    } else if (this.sealed && this.spun <= 0) want.speed *= SEALED;
    else if (this.sealed) {
      // Around their back
      const [px, pz] = [see.x - this.x, see.z - this.z];
      want.x += -pz * 1.6 * this.spunSide;
      want.z += px * 1.6 * this.spunSide;
      want.speed = Math.max(want.speed, 5.2);
    }
    const dx = want.x - this.x;
    const dz = want.z - this.z;
    const far = Math.hypot(dx, dz);
    const speed = far > 0.12 && !this.rising ? Math.min(want.speed, far * 5.2) / far : 0;
    const blend = Math.min(1, dt * 13.5);
    // A wild shot goes on moving while it goes up
    let [driftX, driftZ] = [0, 0];
    if (this.flings && (this.gather > 0 || this.releasePose > 0.3)) {
      const { rimPos } = see.hoop;
      const away = Math.hypot(this.x - rimPos.x, this.z - rimPos.z) || 1;
      const drift = DRIFTS[this.flings] / away;
      [driftX, driftZ] = [(this.x - rimPos.x) * drift, (this.z - rimPos.z) * drift];
    }
    const [moreX, moreZ] = [(dx * speed + driftX - this.velX) * blend, (dz * speed + driftZ - this.velZ) * blend];
    const grip = footing(moreX, moreZ, 75, dt);
    this.velX += moreX * grip;
    this.velZ += moreZ * grip;
    this.x += this.velX * dt;
    this.z += this.velZ * dt;
    // Eyes on the rim with the ball, on the player without it, and on a loose ball
    const { game, side, hoop, ball } = see;
    const mine = see.has;
    const looks = (game.phase === 'air' && (game.loose || this.boxing)) || (game.ball === side && !mine);
    // With its back to the rim before the ball is down
    const turnsAway = this.struts && this.releasePose <= 0.2 && game.phase === 'air' && !game.loose;
    const at = mine ? hoop.rimPos : looks ? ball : see;
    const toward = turnsAway ? -1 : 1;
    const seen = turnsAway ? hoop.rimPos : at;
    const { spot } = this;
    // Back to its place looking where it runs
    const way = !spot ? Math.atan2((seen.x - this.x) * toward, -(seen.z - this.z) * toward) : far > 1.1 && Math.hypot(this.velX, this.velZ) > 1.5 ? Math.atan2(dx, -dz) : spot.heading;
    this.heading = this.turning.next(this.heading, way, 10, dt);
  }

  private draw(dt: number, see: BotView): void {
    const { actor, rig, heading } = this;
    rig.root.position.set(this.x, see.floorY + this.jump, this.z);
    // Once around while it spins past the player
    const turned = Math.min(1, (SPUN_S - this.spun) / 0.32);
    rig.root.rotation.y = -heading - (this.spun > 0 ? this.spunSide * Math.PI * 2 * turned * turned * (3 - 2 * turned) : 0);
    actor.heightOffFloor = this.jump;
    if (!actor.canDribble) actor.learnToDribble();
    if (!actor.ready) return this.drawStandIn(dt, see);

    const ahead = this.velX * Math.sin(heading) - this.velZ * Math.cos(heading);
    const aside = this.velX * Math.cos(heading) + this.velZ * Math.sin(heading);
    const steps = pickLocomotion(ahead, aside, this.steps);
    this.steps = steps.anim;
    let { anim, animSpeed } = steps;
    let sportsPose: SportsPoseMode = 'none';
    let posePhase = 0;
    let posePower = 0;
    const { game, side } = see;
    const has = see.has;
    if (this.dunk) {
      actor.update({ dt, anim: 'idle', sportsPose: 'dunk', posePhase: this.dunk.phase, dunkStyle: this.dunk.style });
      return;
    }
    let isFadeaway = false;
    if (this.party) {
      anim = 'idle';
      sportsPose = partyPose(this.party.id);
      posePhase = this.party.t;
    } else if (this.cheers(see)) {
      anim = 'idle';
      sportsPose = 'defense_block';
    } else if (this.fake > 0) {
      anim = 'idle';
      sportsPose = 'pump_fake';
    } else if (this.gather > 0) {
      const done = 1 - this.gather / this.gatherTotal;
      anim = 'idle';
      const oneHand = this.kind === 'layup' || this.flings === 'runner';
      sportsPose = oneHand ? 'layup' : 'shoot_charge';
      posePhase = done * 0.72;
      posePower = done;
      isFadeaway = this.kind === 'fadeaway';
    } else if (this.releasePose > 0) {
      // The release from start to finish, with the hand held up on the way down
      const done = 1 - this.releasePose / RELEASE_S;
      anim = 'idle';
      const oneHand = this.kind === 'layup' || this.flings === 'runner';
      sportsPose = oneHand ? 'layup' : 'shoot_release';
      posePhase = oneHand ? 0.72 + done * 0.28 : done;
      isFadeaway = this.kind === 'fadeaway';
    } else if (has && this.snatch > 0) {
      // Up high in both hands, then down with it
      anim = this.jump > 0.08 ? 'idle' : anim;
      sportsPose = this.snatch > SNATCH_S - HELD_HIGH_S ? 'defense_block' : 'dribble_stepback';
      posePhase = 0.5;
    } else if (this.jump > 0.08) {
      anim = 'jump';
      sportsPose = 'defense_block';
    } else if (this.reachPose > 0) {
      sportsPose = 'defense_steal';
      posePhase = 1 - this.reachPose / REACH_S;
    } else if (has && this.move === 'stepback') {
      sportsPose = 'dribble_stepback';
      posePhase = 1 - Math.max(0, this.moveLeft) / STEPBACK_S;
    } else if (has && !actor.canDribble) {
      sportsPose = this.crossPose > 0 ? 'dribble_crossover' : this.hand === 1 ? 'dribble_right' : 'dribble_left';
      posePhase = this.crossPose > 0 ? 1 - this.crossPose / CROSS_POSE_S : see.phase;
    } else if (has && this.crossPose > 0 && !actor.crossoverDone) {
      anim = this.hand === 1 ? 'ball_cross_lefty' : 'ball_cross';
      animSpeed = CROSS_POSE_RATE;
    } else if (has) {
      ({ anim, animSpeed } = pickDribble(ahead, aside, this.dribble, this.hand));
    } else if ((this.boxing || (game.ball !== null && game.ball !== side)) && this.stunned <= 0) {
      sportsPose = 'defense_clamp';
      if (actor.canSidestep) ({ anim, animSpeed } = pickGuardStep(steps, Math.abs(aside)));
    }
    this.dribble = anim;
    actor.update({
      dt,
      anim,
      animSpeed: anim === 'idle' || anim === 'jump' ? 1 : animSpeed,
      sportsPose,
      posePhase,
      posePower,
      poseSide: this.hand,
      isFadeaway,
    });
  }

  private drawStandIn(dt: number, see: BotView): void {
    const { leftLegPivot, rightLegPivot, leftArmPivot, rightArmPivot } = this.rig;
    const speed = Math.hypot(this.velX, this.velZ);
    const guarding = see.game.ball !== null && see.game.ball !== see.side;
    this.stride += dt * (speed * 2.2 + 2.2);
    const swing = speed > 0.35 && this.jump < 0.05 ? Math.sin(this.stride) * 0.55 : 0;
    leftLegPivot.rotation.x = swing;
    rightLegPivot.rotation.x = -swing;
    const up = this.gather > 0 || this.releasePose > 0 || this.dunk ? -2.35 : guarding ? -1.1 : 0;
    leftArmPivot.rotation.x = up || -swing * 0.7;
    rightArmPivot.rotation.x = up || swing * 0.7;
  }
}

const _hand = new THREE.Vector3();

/**
 * How good the bot is against somebody with this record. It starts out easy and grows with every game they win more
 * than they lose, up to where a practiced player wins about every other game.
 */
export function botSkill(record: { won: number; lost: number }): number {
  const ahead = record.won - record.lost;
  return ahead < 0 ? Math.max(0, 0.13 + ahead * 0.03) : 0.13 + 0.81 * (1 - Math.exp(-ahead / 8));
}
