import * as THREE from 'three';
import type { LookChoice } from '../net/protocol';
import { DunkRun, SLAMMED } from './dunkRun';
import { TOP_OF_KEY, type HalfCourt } from './halfCourt';
import { aimShot, flightAt, type Timing, type V3 } from './hoopsFlight';
import type { HoopsMatch, ShotKind, Side } from './hoopsMatch';
import { type DunkStyle, type HumanAnimClipName, RiggedHumanActor, type SportsPoseMode } from './humanCharacter';
import { pickDribble, pickGuardStep, pickLocomotion } from './locomotion';
import { makeActor } from './looks';
import type { BasketballHoop } from './parksAndCourts';
import { buildStandIn, type CharacterRig } from './standInBody';

const GATHER_S = 0.5;
const STEPBACK_S = 0.3;
const FAKE_S = 0.32;
const RELEASE_S = 0.54;
const REACH_S = 0.28;
/** How long a crossover takes to watch. The burst of speed that beats a defender is shorter. */
export const CROSS_POSE_S = 0.4;
export const CROSS_POSE_RATE = 1.35;
/** How far from its feet the bot can pick up a loose ball, and how high without a jump. */
const PICK_UP_M = 1.5;
const PICK_UP_HIGH_M = 2;
const DUNKS: readonly DunkStyle[] = ['tomahawk', 'twohand', 'windmill'];

/** Everything about the bot that depends on how good it is, from 0 (first game) to 1. */
function traitsOf(skill: number) {
  const from = (weak: number, strong: number) => THREE.MathUtils.lerp(weak, strong, skill);
  return {
    /** Chance to score without a hand in its face. */
    layup: from(0.66, 0.92),
    inside: from(0.5, 0.82),
    deep: from(0.26, 0.6),
    /** How often it goes for an open lane, and for a dunk instead of a layup at the end of it. */
    drives: from(0.5, 0.86),
    dunks: from(0.1, 1),
    /** Moves it can put on the player in one possession, and seconds between two of them. */
    shakes: Math.round(from(0.6, 4)),
    shakeEvery: from(2.6, 1.3),
    /** Chance to only look like shooting when the player is close, and to see through the same trick. */
    fakes: from(0.05, 0.4),
    seesFakes: from(0.15, 0.7),
    /** Meters a second with a good defender in front. */
    crowded: from(1.8, 3.2),
    /** Meters a second while guarding, while closing out on a shot, and after a loose ball. */
    guardSpeed: from(4.8, 6.7),
    closeSpeed: from(5, 6.8),
    chaseSpeed: from(5.2, 7),
    /** How far it stays off the player, and how many seconds behind it sees them. */
    gap: from(1.95, 1.35),
    lag: from(0.24, 0.09),
    /** Chance that a good move sends it the wrong way, and for how long. */
    bites: from(0.8, 0.35),
    stun: from(0.95, 0.55),
    /** Seconds between two tries to poke the ball away, and how often one works. */
    reachEvery: from(6, 2.6),
    steals: from(0.1, 0.34),
    /** Chance to get a hand on a shot, and on a dunk, when it is in the way. */
    blocks: from(0.03, 0.22),
    meets: from(0.08, 0.5),
    /** Seconds it takes to jump after the player goes up, and to see where a rebound goes. */
    reacts: from(0.46, 0.3),
    reads: from(0.5, 0.08),
  };
}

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
  /** How well they cover the bot, 0 to 1. */
  cover: number;
  /** Height of the ball in their dribble, from 0 on the floor to 1 in the hand. */
  dribble: number;
  /** Where the bot is in its own dribble, for people without a recorded one. */
  phase: number;
  readonly ball: THREE.Vector3;
}

type AttackMove = 'probe' | 'drive' | 'stepback';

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

  private readonly rig: CharacterRig;
  private traits = traitsOf(0);
  private velX = 0;
  private velZ = 0;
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
  private dunks = 0;
  /** It means to end this drive with a dunk. */
  private dunksNext = false;
  // Without it
  private seenX = 0;
  private seenZ = 0;
  private fooled = 0;
  private reachIn = 2;
  private reachPose = 0;
  private offBalance = 0;
  /** Seconds until it goes up with the player, or -1. */
  private jumpIn = -1;
  private sawRise = false;
  private swatIn = -1;
  /** Where the rebound comes down, once it has seen that, and how long the ball has been loose. */
  private rebound: { x: number; z: number; at: number } | null = null;
  private looseFor = 0;
  // Poses
  private steps: HumanAnimClipName = 'idle';
  private dribble: HumanAnimClipName = 'idle';
  private stride = 0;

  constructor(
    private readonly scene: THREE.Scene,
    /** Who it looks like. `rival` is the one in the red kit, who was recorded dribbling. */
    public readonly look: LookChoice,
    private readonly random: () => number = Math.random
  ) {
    this.rig = buildStandIn(0xb91c1c, 0xf8fafc, 0xa8744f, 0x111827);
    this.actor =
      look.person === 'rival'
        ? new RiggedHumanActor(
            'athlete_male',
            1.9,
            { jerseyHex: '#b91c1c', number: '11', accentHex: '#f8fafc', shortsHex: '#111827', shoesHex: '#f8fafc', hideGlasses: true },
            this.rig.body,
            'rival'
          )
        : makeActor(look, this.rig.body);
    this.actor.wearKit(true);
    this.rig.root.add(this.actor.container);
    scene.add(this.rig.root);
  }

  /** `skill` is 0 for the weakest and 1 for the strongest opponent. */
  public hire(skill: number): void {
    this.traits = traitsOf(THREE.MathUtils.clamp(skill, 0, 1));
  }

  public set visible(visible: boolean) {
    this.rig.root.visible = visible;
  }

  public dispose(): void {
    this.scene.remove(this.rig.root);
    this.rig.root.traverse((o) => {
      const mesh = o as THREE.SkinnedMesh;
      // Models are shared and stay; the bones and the stand-in are its own
      if (mesh.isSkinnedMesh) mesh.skeleton.dispose();
    });
    this.rig.body.traverse((o) => (o as THREE.Mesh).isMesh && (o as THREE.Mesh).geometry.dispose());
  }

  /** Going up for a shot, or so it looks: the moment to jump. */
  public get rising(): boolean {
    return this.gather > 0 || this.fake > 0;
  }

  /** Which hand has the ball. */
  public get ballHand(): 1 | -1 {
    return this.hand;
  }

  /** Both hands on the ball, on its way to a step-back shot. */
  public get gathered(): boolean {
    return this.move === 'stepback';
  }

  /** Puts it somewhere at the start of a possession, facing a point. */
  public place(x: number, z: number, towardX: number, towardZ: number): void {
    this.x = this.seenX = x;
    this.z = this.seenZ = z;
    this.velX = this.velZ = this.jumpVel = this.jump = 0;
    this.heading = Math.atan2(towardX - x, -(towardZ - z));
    this.dunk = null;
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
    this.rebound = null;
    this.looseFor = 0;
    this.reachIn = this.traits.reachEvery * (0.4 + this.random() * 0.8);
    this.hand = this.random() < 0.7 ? 1 : -1;
    this.goalX = NaN;
  }

  /** The player made a move on it from this far away. Returns whether it fell for it. */
  public bites(distance: number): boolean {
    if (distance > 2.7 || this.stunned > 0) return false;
    // The same trick again and again works less and less
    const falls = this.random() < this.traits.bites * Math.pow(0.62, this.fooled++);
    if (falls) this.stunned = this.traits.stun;
    return falls;
  }

  /** The player let go of a shot, or took off for a dunk that reaches the rim in `hold` seconds. */
  public seesShot(kind: ShotKind, timing: Timing, hold: number, away: number, inFront: boolean): void {
    if (this.stunned > 0 || !inFront) return;
    const { blocks, meets } = this.traits;
    if (kind === 'dunk') {
      if (away > 1.9 || this.random() > meets) return;
      this.jumpVel = 5.2;
      this.swatIn = hold * 0.82;
    } else {
      const chance = blocks * (kind === 'layup' ? 1.6 : 1) * (timing === 'green' ? 0.45 : 1);
      if (away > 1.45 || this.random() > chance) return;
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
    if (this.gather <= 0 && (this.jump > 0 || this.jumpVel !== 0)) {
      this.jump += this.jumpVel * dt;
      this.jumpVel -= 14.5 * dt;
      if (this.jump <= 0) this.jump = this.jumpVel = 0;
    }

    const { game, side } = see;
    if (this.dunk) this.flyToRim(dt);
    else {
      this.goal(this.x, this.z, 0);
      if (!game.still) {
        if (game.ball === side) this.attack(dt, see);
        else if (game.ball !== null) this.defend(dt, see);
        else if (game.phase === 'air') this.chase(dt, see);
      }
      this.walk(dt, see);
    }
    this.draw(dt, see);
  }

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
      } else {
        // Back out the short way
        const [out, wide] = [court.out(this.x, this.z), court.side(this.x, this.z)];
        const far = (TOP_OF_KEY + 0.5) / Math.max(0.5, Math.hypot(out, wide));
        const [toOut, toSide] = [court.holdOut(Math.max(1, out) * far), court.holdSide(wide * far)];
        this.goal(court.x(toOut, toSide), court.z(toOut, toSide), 5.3);
      }
      return;
    }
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
      this.pickSpot(court, 3.8, 7.8);
    }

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
    // Hurry before the shot clock runs out
    if (game.clock < 1.6) return this.goUp(rimDist < 1.9 ? 'layup' : 'jumper');

    const { crowded } = this.traits;
    if (this.move === 'drive') {
      const beating = see.shaken || see.jump > 0.15;
      if (beating) {
        // Around the defender, not through
        const wide = 2.4 * this.driveSide;
        this.goal(this.x + (rimX / rimDist) * 2 - inwardZ * wide, this.z + (rimZ / rimDist) * 2 + inwardX * wide, 5.8);
      } else {
        this.goal(rimPos.x + inwardX * 0.8, rimPos.z + inwardZ * 0.8, held && laneBlocked ? crowded : 5.8);
      }
      if (rimDist < 2.5 && see.cover < 0.3 && !laneBlocked && this.dunksNext) this.takeOff(see);
      else if (rimDist < 1.9) this.goUp('layup', 0.42);
      else if ((laneBlocked && away < 1.6 && !beating) || this.moveLeft <= 0) this.goUpOrFake(see);
    } else if (this.move === 'stepback') {
      this.goal(this.x - (rimX / rimDist) * 2, this.z - (rimZ / rimDist) * 2, 6.2);
      if (this.moveLeft <= 0) this.goUp('jumper', 0.32);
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
    const { shakes, shakeEvery } = this.traits;
    const roll = this.random();
    const open = away > 2.6 || see.cover < 0.2;
    if (open && see.court.isDeep(this.x, this.z) && roll < 0.6) return this.goUp('jumper');
    if (!laneBlocked && rimDist > 2.2 && roll < this.traits.drives) {
      this.move = 'drive';
      this.dunksNext = this.random() < this.traits.dunks;
      this.moveLeft = 2.2;
      return;
    }
    if (away < 2 && rimDist > 2.6 && this.shakes < shakes && this.shakeIn <= 0 && roll < 0.85) {
      // Staying low in front does not stop these: the player is out of the way for a moment
      this.shakes++;
      this.shakeIn = shakeEvery;
      this.dunksNext = this.random() < this.traits.dunks;
      if (roll < 0.48) {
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
      this.pickSpot(see.court, 2.2, 5);
      this.thinkIn = 0.8;
      return;
    }
    this.goUpOrFake(see);
  }

  private goUpOrFake(see: BotView): void {
    if (see.cover > 0.3 && this.random() < this.traits.fakes) {
      this.move = 'probe';
      this.fake = FAKE_S;
    } else this.goUp('jumper');
  }

  private pickSpot(court: HalfCourt, least: number, most: number): void {
    const out = least + this.random() * (most - least);
    const side = (this.random() - 0.5) * 7.4;
    this.goalX = court.x(out, side);
    this.goalZ = court.z(out, side);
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
    const drops = this.random() < (isLayup ? layup * (1 - 0.65 * cover) : (far ? deep : inside) * (1 - 0.82 * cover));
    const late = this.random() < 0.5;
    const missed = cover > 0.6 && this.random() < 0.5 ? 'miss' : late ? 'late' : 'early';
    const timing: Timing = drops && this.random() < 0.7 ? 'green' : drops ? (late ? 'late' : 'early') : missed;
    const hand = this.actor.getHandWorldPosition('right', _hand) ? _hand.y + 0.1 : see.floorY + this.jump + 2.02;
    if (!this.actor.ready) _hand.set(this.x, 0, this.z);
    const from: V3 = [court.out(_hand.x, _hand.z), court.side(_hand.x, _hand.z), hand - hoop.rimPos.y];
    const spot = { out: court.out(this.x, this.z), side: court.side(this.x, this.z) };
    const thrown = aimShot({ from, ...spot, timing, late, layup: isLayup, fadeaway: false }, drops, court, this.random);
    this.jumpVel = 2.6;
    this.releasePose = RELEASE_S;
    game.shoot(side, { ...thrown, kind: this.kind, points: far ? 2 : 1, timing, made: drops, hold: 0 });
  }

  private takeOff(see: BotView): void {
    const style = DUNKS[this.dunks++ % DUNKS.length];
    this.dunk = new DunkRun(see.hoop, this.x, see.floorY, this.z, style);
    const { hold } = this.dunk;
    see.game.shoot(see.side, { ...SLAMMED, kind: 'dunk', points: 1, timing: 'green', made: true, hold, style });
  }

  private flyToRim(dt: number): void {
    const { dunk } = this;
    dunk!.advance(dt);
    this.x = dunk!.x;
    this.z = dunk!.z;
    this.jump = dunk!.jump;
    this.heading = dunk!.heading;
    this.velX = this.velZ = this.jumpVel = 0;
    if (dunk!.done) this.dunk = null;
  }

  // Without the ball

  private defend(dt: number, see: BotView): void {
    const t = this.traits;
    const { rimPos } = see.hoop;
    // A moment behind the player, but it reads where they are heading
    const ahead = 0.12;
    const follow = Math.min(1, dt / t.lag);
    this.seenX += (see.x + see.velX * ahead - this.seenX) * follow;
    this.seenZ += (see.z + see.velZ * ahead - this.seenZ) * follow;
    const rimX = rimPos.x - this.seenX;
    const rimZ = rimPos.z - this.seenZ;
    const rimDist = Math.hypot(rimX, rimZ) || 1;
    // It holds its ground near the rim instead of backing up under it
    const gap = Math.min(see.rising > 0 ? 1.05 : t.gap, rimDist * 0.36);
    const slowed = this.stunned > 0 || this.jump > 0.1 ? 1.1 : this.offBalance > 0 ? 2.4 : 0;
    this.goal(this.seenX + (rimX / rimDist) * gap, this.seenZ + (rimZ / rimDist) * gap, slowed || (see.rising > 0 ? t.closeSpeed : t.guardSpeed));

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
    const { game, side, ball, floorY, hoop } = see;
    if (this.swatIn >= 0 && (this.swatIn -= dt) < 0) game.block(side, game.flightT);
    if (!game.loose) {
      this.rebound = null;
      this.looseFor = 0;
      if (game.shooter === side) return this.goal(hoop.rimPos.x + hoop.inwardX * 2, hoop.rimPos.z + hoop.inwardZ * 2, 3.6);
      // Box out: between the shooter and the rim until the ball comes off
      const [rimX, rimZ] = [hoop.rimPos.x - see.x, hoop.rimPos.z - see.z];
      const share = Math.max(0.35, 1 - 2.1 / Math.max(0.5, Math.hypot(rimX, rimZ)));
      return this.goal(see.x + rimX * share, see.z + rimZ * share, this.stunned > 0 ? 1.1 : 5);
    }
    this.looseFor += dt;
    if (!this.rebound && this.looseFor > this.traits.reads) this.rebound = this.readRebound(see);
    const to = this.rebound && game.flightT < this.rebound.at ? this.rebound : ball;
    this.goal(to.x, to.z, this.stunned > 0 ? 1.1 : this.looseFor > this.traits.reads ? this.traits.chaseSpeed : 3.5);
    const near = Math.hypot(ball.x - this.x, ball.z - this.z);
    const high = ball.y - floorY;
    // Up for it when it drops into reach
    if (near < 1.4 && this.jump === 0 && high > PICK_UP_HIGH_M && high < 3.3 && this.stunned <= 0) this.jumpVel = 5.4;
    if (near < PICK_UP_M && high < (this.jump > 0.2 ? this.jump * 0.75 + 2.35 : PICK_UP_HIGH_M)) game.grab(side);
  }

  /** Where the loose ball drops into reach, and when, in seconds of its flight. */
  private readRebound({ game, court, hoop, floorY }: BotView): { x: number; z: number; at: number } {
    const thrown = game.flight!;
    const start = game.blocked ? 0 : game.shot!.hold;
    let at = game.flightT;
    let [out, side, up] = flightAt(thrown, at - start).from;
    for (; up > floorY + PICK_UP_HIGH_M - hoop.rimPos.y && at < game.flightT + 1.6; at += 0.08) [out, side, up] = flightAt(thrown, at - start).from;
    return { x: court.x(court.holdOut(out), court.holdSide(side)), z: court.z(court.holdOut(out), court.holdSide(side)), at };
  }

  // Body

  private walk(dt: number, see: BotView): void {
    const { want } = this;
    const dx = want.x - this.x;
    const dz = want.z - this.z;
    const far = Math.hypot(dx, dz);
    const speed = far > 0.12 && !this.rising ? Math.min(want.speed, far * 5.2) / far : 0;
    const blend = Math.min(1, dt * 13.5);
    this.velX += (dx * speed - this.velX) * blend;
    this.velZ += (dz * speed - this.velZ) * blend;
    this.x += this.velX * dt;
    this.z += this.velZ * dt;
    // Eyes on the rim with the ball, on the player without it, and on a loose ball
    const { game, side, hoop, ball } = see;
    const mine = game.ball === side;
    const at = mine ? hoop.rimPos : game.phase === 'air' && game.loose ? ball : see;
    const turn = Math.atan2(at.x - this.x, -(at.z - this.z)) - this.heading;
    this.heading += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 10);
  }

  private draw(dt: number, see: BotView): void {
    const { actor, rig, heading } = this;
    rig.root.position.set(this.x, see.floorY + this.jump, this.z);
    rig.root.rotation.y = -heading;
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
    const has = game.ball === side;
    if (this.dunk) {
      actor.update({ dt, anim: 'idle', sportsPose: 'dunk', posePhase: this.dunk.phase, dunkStyle: this.dunk.style });
      return;
    }
    if (this.fake > 0) {
      anim = 'idle';
      sportsPose = 'pump_fake';
    } else if (this.gather > 0) {
      const done = 1 - this.gather / this.gatherTotal;
      anim = 'idle';
      sportsPose = this.kind === 'layup' ? 'layup' : 'shoot_charge';
      posePhase = done * 0.72;
      posePower = done;
    } else if (this.releasePose > 0) {
      // The release from start to finish, with the hand held up on the way down
      const done = 1 - this.releasePose / RELEASE_S;
      anim = 'idle';
      sportsPose = this.kind === 'layup' ? 'layup' : 'shoot_release';
      posePhase = this.kind === 'layup' ? 0.72 + done * 0.28 : done;
    } else if (this.jump > 0.08) {
      anim = 'jump';
      sportsPose = 'defense_block';
    } else if (game.phase === 'over') {
      if (game.score[side] > game.score[side === 0 ? 1 : 0]) sportsPose = 'defense_block';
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
    } else if (game.ball !== null && this.stunned <= 0) {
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
  return ahead < 0 ? Math.max(0, 0.06 + ahead * 0.02) : 0.06 + 0.78 * (1 - Math.exp(-ahead / 8));
}
