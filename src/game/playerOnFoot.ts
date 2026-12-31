import * as THREE from 'three';
import type { LookChoice } from '../net/protocol';
import { DrivingAudio } from './audio';
import { BasketballView, ReboundMark } from './basketballView';
import { CameraTargetOverride } from './cameraRig';
import { Rotation, celebration, isMidair, partyPose, type CelebrationId } from './celebrations';
import { SpatialColliderGrid } from './cityBuilder';
import { DUNK, DunkRun, SLAM, SLAMMED, crowds, dunkDrops, dunksFrom, rimmed } from './dunkRun';
import { GUARD_SPOT, HalfCourt, TOP_OF_KEY } from './halfCourt';
import { CHEER_HOP, CROSS_POSE_RATE, CROSS_POSE_S, HoopsBot, botSkill, type BotView, type Trick } from './hoopsBot';
import { BALL_RADIUS, BallFlight, TOUCH, aimShot, apexOf, flightAt, foresee, greenFor, luckFor, timingOf, type Throw, type Timing, type V3 } from './hoopsFlight';
import { APART_MPS, BODY_M, HoopsTeam, coverOf, type Body, type Note, type Other, type PassNews } from './hoopsTeam';
import { HOOPS, HoopsMatch, otherSide, readEvent, type Decision, type HoopsNews, type HoopsTies, type HoopsShot, type ShotKind, type Side, type Try } from './hoopsMatch';
import { Puppet } from './hoopsPuppet';
import { DunkStyle, HumanAnimClipName, RiggedHumanActor, RiggedHumanPoseInput, SportsPoseMode } from './humanCharacter';
import { FULL_PUSH, headingFor, type Stick } from './joystick';
import { isBallClip, pickDribble, pickGuardStep, pickLocomotion, stepsWithGun } from './locomotion';
import type { TwoHands } from './gunMoves';
import { characterOf, makeActor } from './looks';
import { holdInside } from './mapEnd';
import { BuiltBasketballCourt, BasketballHoop } from './parksAndCourts';
import { BOARD_JUMP, SEALED, SEAL_PUSH, canTake, edgeOf, glideTo, readRebound, seals, takeOffAt, timingOfJump, type BoardTiming, type Rebound } from './rebound';
import { Following, Turning, angleTo, footing, paceTo, ramp } from './smooth';
import { inWords, theirsOf, type MadeUp, type MatchCallbacks, type MatchEvent, type MatchLink, type MatchSetup, type SportEngine } from './sportMatch';
import { buildStandIn, type CharacterRig } from './standInBody';
import { StrokeName, V3 as TennisPoint } from './tennisStrokes';

export interface OnFootInputs {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
  shoot: boolean;
  special?: boolean;   // Q: Cross / S+Q Step-Back (Offense) | Steal (Defense) | Slice / W+Q Lob (Tennis)
  jumpBlock?: boolean; // E: Jump / Block / Rebound (Basketball) | Diving Lunge (Tennis)
  pass?: boolean;      // Z: Pass, or ask for the ball (with teammates)
  /** A joystick is pushed: exactly which way, and how far. The directions above say the same in eight steps. */
  stick?: Stick | null;
  /** If shoot, special or jumpBlock changed in this frame: how many seconds before its end. */
  lag?: number;
}

/** How something that happened is colored on screen. */
export type Tone = 'good' | 'bad' | 'great' | 'plain';
/** What to do now, or how open the shot is. hoopsHud.ts has the words for it. */
export type Advice =
  | 'shoot' | 'guard' | 'front' | 'locked' | 'block' | 'steal' | 'box' | 'sealed' | 'spin' | 'rebound' | 'jump' | 'putback' | 'clear' | 'open' | 'contested' | 'covered'
  | 'get-open' | 'stay' | 'pass';

/** What the basketball part of the screen shows. The same object every frame, filled in again. */
export interface HoopsHudState {
  /** A game is on. */
  onCourt: boolean;
  /** Null while there is none. */
  match: {
    name: string;
    /** Who plays with the player, if anybody does. */
    mates: readonly string[];
    mine: number;
    theirs: number;
    /** Whole seconds left to shoot. */
    clock: number;
    /** Who has the ball, or null while nobody does. */
    ball: 'me' | 'them' | null;
    /** 3, 2, 1 before the first ball, otherwise 0. */
    countdown: number;
    /** The other device has gone quiet, and whose that is. */
    waiting: boolean;
    waitsFor: string;
  } | null;
  defending: boolean;
  advice: Advice | null;
  /** What the buttons do right now, and which one to press, if any. */
  buttons: { shoot: string; special: string; turbo: string; /** Empty one on one. */ pass: string; now: 'shoot' | 'special' | 'turbo' | 'pass' | null };
  charging: boolean;
  contested: boolean;
  isThreeRange: boolean;
  stamina: number; // 0..1
  takeover: number; // 0..1
  takeoverActive: boolean;
  /** What just happened, in a word or two. */
  callout: string;
  calloutTone: Tone;
  // The curved shot meter next to the player
  meterAnchorY: number;
  meterFeedback: '' | Timing;
  meterFeedbackLabel: string;
  meterFeedbackTimer: number;
  meterDisplayValue: number;
  meterDisplayGreenMin: number;
  meterDisplayGreenMax: number;
  meterDisplayLabel: string;
}

/** With a gun in hand. Lowered, the player runs wherever they like and only the camera looks. Aiming, the body faces along. */
export interface Armed {
  /** Where the eyes look. */
  heading: number;
  aims: boolean;
  /** How far up the eyes look, in radians. */
  pitch: number;
  /** 0 held up to shoot, 1 lowered. */
  lowered: number;
  /** 0 to 1, right after a shot. */
  kick: number;
  /** How far loading has come, 0 to 1, or null. */
  loading: number | null;
  /** How fast the legs go, against the usual. */
  pace: number;
  /** Whether running faster is possible now. */
  sprints: boolean;
  /** A gun that takes both hands, or null for one that hangs in the right one. */
  hold: TwoHands | null;
}

/** The other player in a match, as they are seen here: the bot, or a friend a moment behind where they are. */
interface Rival {
  x: number;
  z: number;
  heading: number;
  jump: number;
  /** Their body, or null while a friend is not drawn yet. */
  readonly actor: RiggedHumanActor | null;
  /** Going up for a shot: the moment to jump. */
  readonly rising: boolean;
  /** Seconds left of having been sent the wrong way. */
  stunned: number;
  /** Puts their back into the player to keep them away from a rebound. */
  readonly boxing: boolean;
  /** How much taller than everybody else they are, from 0 to 1. Left out for a friend. */
  readonly tall?: number;
  /** Goes to where a friend is seen now. The bot moves by itself. */
  follow?(): void;
}

/** Moves a point forward, as seen by somebody with this heading, and up. */
function nudge(at: THREE.Vector3, heading: number, ahead: number, up: number): void {
  at.set(at.x + Math.sin(heading) * ahead, at.y + up, at.z - Math.cos(heading) * ahead);
}

/** A pose from another sport, in place of the player's own. */
type SportsPose = Omit<RiggedHumanPoseInput, 'dt' | 'sportsPose' | 'stroke' | 'strikePoint'> & {
  sportsPose: SportsPoseMode;
  stroke?: StrokeName;
  strikePoint?: TennisPoint | null;
};

const STEAL_REACH_M = 2.0;
/** How far over the floor a shot may pass from a jumping defender who still gets a hand on it. */
const BLOCK_REACH_M = 1;
const REBOUND_REACH_M = 1.75;
/** A shot can be blocked for this long after it left the hand. From then on everybody goes for the rebound (s). */
const BLOCKABLE_S = 0.42;
/** With the other player this near, the button to run with boxes them out instead (m). */
const BOX_OUT_M = 2.3;
/** Around somebody's back: how long that takes, and for how long they cannot hold the player off again (s). */
const SPIN_S = 0.26;
const SPUN_S = 0.8;
/** A rebound out of the air is held up high, away from everybody, then brought down (s). */
const SNATCH_S = 0.5;
const HELD_HIGH_S = 0.26;
/** This soon after an own rebound, and this close to the rim, it can go right back up (s, m). */
const PUTBACK_S = 1.4;
const PUTBACK_M = 2.9;
/** This close, whatever is not a dunk is a layup, even without a run-up (m). */
const LAYUP_M = 2.55;
const RELEASE_S = 0.54;
const REACH_S = 0.28;
const STEPBACK_S = 0.34;
/** Nobody gets faster than this, not even with a crossover out of a sprint (m/s). */
const FASTEST = 11;
/** How quickly the legs change where somebody is going, and how quickly in a move with the ball (m/s in a second). */
const LEGS_MPS2 = 110;
const BURST_MPS2 = 170;
/**
 * A crossover, and a step-back: how fast it goes to the side or away at first, for how long, and what the legs manage
 * meanwhile (m/s, s, m/s in a second).
 */
const CROSS_MPS = 6.2;
const STEPBACK_MPS = 7.2;
const CROSS_S = 0.34;
const CROSS_MPS2 = 95;
/** Nobody gets faster in one than in a run (m/s). */
const CROSS_MOST = 7.8;
/** How fast a layup steps around somebody (m/s). */
const EURO_STEP = 3.4;
/** Whoever has just jumped without the ball needs a moment to get going again (s). */
const LANDING_S = 0.22;
/** The middle of the green on the shot meter. Letting go before `FAKE` only looks like a shot. */
const GREEN = 0.74;
const FAKE = 0.22;
const FAKE_S = 0.32;
/** A basket is seen to go in before it is celebrated (s). */
const PARTY_AFTER = 0.12;
/** A button pressed this much too early still counts, so that one move follows another without a gap (s). */
const EARLY_S = 0.24;
/** The end of a game that is about to be decided: how slow it gets, and from how long before the ball is at the rim (s). */
const SLOW = 0.42;
const SLOW_S = 0.42;
/** From here on a button ends a celebration (s). Before that it was meant for something else. */
const PARTY_HOLDS = 0.5;
const TAKEOVER_S = 18;
const COURT_TOP = 0.11;

const _hand = new THREE.Vector3();
const _otherHand = new THREE.Vector3();
const _shown: V3 = [0, 0, 0];
const _spot = { x: 0, z: 0 };

const NO_INPUT: OnFootInputs = { forward: false, backward: false, left: false, right: false, sprint: false, shoot: false };

function ringMesh(inner: number, outer: number, color: number, opacity: number): THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 28).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.visible = false;
  return ring;
}

/**
 * The player on foot: walking around Revere, and a game of one-on-one. A court is a place like any other until
 * startMatch(), which the park calls (park.ts). The rules of the game are in hoopsMatch.ts, the ball's flight in
 * hoopsFlight.ts and the bot in hoopsBot.ts.
 */
export class PlayerOnFoot implements SportEngine {
  public active = false;
  public x = 0;
  public y = 0.24;
  public z = 0;
  public heading = 0;
  public speed = 0;
  /** The court they are playing on, only while a game is on. */
  public activeCourt: BuiltBasketballCourt | null = null;
  public match: MatchSetup | null = null;
  /** The player's games so far, which say how good the bot should be. */
  public record: () => { won: number; lost: number } = () => ({ won: 0, lost: 0 });

  // The stand-in body, which also carries the tennis racket while the real one loads
  public rig: CharacterRig;
  private root: THREE.Group;
  private body: THREE.Group;
  public humanActor: RiggedHumanActor;
  /** Height as a share of 1.88 m, which the poses were made for. */
  private size = 1;
  private ring = ringMesh(0.46, 0.62, 0x38bdf8, 0.85);
  private rivalRing = ringMesh(0.46, 0.62, 0xf87171, 0.78);
  /** In a team: under everybody but the player and whoever they guard. As many as there are in a three on three. */
  private readonly teamRings = Array.from({ length: 4 }, () => ringMesh(0.46, 0.62, 0xffffff, 0.8));
  /** Spreads out under a perfect release. */
  private splashRing = ringMesh(0.42, 0.72, 0x22c55e, 0.92);
  private splashTimer = 0;

  // The ball
  private ball: BasketballView;
  /** 'mates': somebody on the player's side has it. 'passed': it is on its way from one to another. */
  private ballState: 'hidden' | 'mine' | 'mates' | 'theirs' | 'passed' | 'air' = 'hidden';
  private flight: BallFlight | null = null;
  /** Counts flights, so that each starts with the ball gliding out of the hand. */
  private flights = 0;
  private shotKind: ShotKind = 'jumper';
  /** Seconds the ball of a dunk still stays in the hands. */
  private flightHold = 0;
  private clankAt = 0;

  // A game of one-on-one
  private game: HoopsMatch | null = null;
  private rival: Rival | null = null;
  private bot: HoopsBot | null = null;
  /** Everybody else, in a game with teammates. `rival` is then the one of them that the player guards. */
  private team: HoopsTeam | null = null;
  private readonly self: Body = { x: 0, z: 0, velX: 0, velZ: 0, jump: 0, rising: 0, guarding: false, shaken: false, handsUp: false, dribble: 1 };
  private tell: MatchCallbacks | null = null;
  private unlink: (() => void) | null = null;
  /** What friends in the same team have sent, until the next frame. */
  private mail: { event: MatchEvent; from: number; age: number }[] = [];
  /** Who guards whom, as friends have last heard it. */
  private marks = '';
  private half: HalfCourt | null = null;
  private view: BotView | null = null;
  /** The friend is going up for a shot. Their device says so before it shows. */
  private rivalRises = 0;
  /** No second move can shake the player off for this long. */
  private shakeProof = 0;
  /** The number of the flight the player last went up for, since there is only one try at each shot. */
  private triedToBlock = 0;

  // Rebounds
  private readonly mark: ReboundMark;
  /** Where the ball that is in the air comes down, or null when it goes in. Nobody gets to know before it is off the rim. */
  private rebound: Rebound | null = null;
  /** How well the player timed the jump they are in, and how it carries them to the ball. */
  private boardTiming: BoardTiming | null = null;
  private glide: { x: number; z: number } | null = null;
  /** The player has their back in the other one, and the other one has theirs in the player. */
  private boxing = false;
  private sealing = false;
  private boxedOut = false;
  /** They went up with the other one behind them. */
  private inFront = false;
  private spunTimer = 0;
  private spinWay: 1 | -1 = 1;
  private snatchTimer = 0;
  private putbackTimer = 0;
  /** The last rebound was taken at the top of a well-timed jump. */
  private snatchedClean = false;
  private boardKick = 0;
  /** In one of their first games they are told which button to hold. */
  private isNew = false;
  /** Where they have just played. They keep the jersey on until they walk off. */
  private playedAt: BuiltBasketballCourt | null = null;
  /** The court close by, whose game is being loaded. */
  private nearCourt: BuiltBasketballCourt | null = null;

  // Moves with the ball and on defense
  private dribbleHand: 1 | -1 = 1;
  private crossoverTimer = 0;
  /** That is a crossover or a step-back, which go this fast, and not a spin or a shot (m/s). */
  private crossing = 0;
  private crossPoseTimer = 0;
  private crossoverCooldown = 0;
  private crossoverBurstX = 0;
  private crossoverBurstZ = 0;
  private stepBackAnimTimer = 0;
  /** Keeps the eyes on the rim through a step-back, even with "back" held down. */
  private stepBackFaceTimer = 0;
  private stepBackWindowTimer = 0;
  private stealAnimTimer = 0;
  private stealCooldown = 0;
  private reachPenaltyTimer = 0;
  private landingTimer = 0;
  private shakenTimer = 0;
  private failedReaches = 0;
  private blockPoseTimer = 0;
  private defensiveClamp = false;
  private stamina = 1.0;
  private takeover = 0.0;
  private takeoverTimer = 0;
  private dunk: DunkRun | null = null;
  private dunkStyleCounter = 0;
  /** The last shot left the hands just before the shot clock ran out. */
  private beatsClock = false;
  /** What was special about the shot that just leaves the player's hands. */
  private trick: Trick | null = null;
  /** The last shot went right back up after an own rebound. */
  private puttingBack = false;
  private dunkCameraKick = 0;
  /** How well the defender covers the player, and the player the one with the ball, 0 to 1. */
  private contestPct = 0;
  private coverPct = 0;

  // Shooting
  private charging = false;
  private chargeTime = 0;
  /** Off the floor already when the shot began, as after a rebound: how high, and how fast upward. */
  private airY = 0;
  private airVel = 0;
  private isChargingLayup = false;
  private isChargingFadeaway = false;
  private lastReleaseWasLayup = false;
  private lastReleaseWasFadeaway = false;
  private lastShotWasGreen = false;
  private shotMeter = 0;
  private shotPoseTimer = 0;
  private fakeTimer = 0;
  private meterFeedback: '' | Timing = '';
  private meterFeedbackLabel = '';
  private meterFeedbackTimer = 0;
  private meterFrozen = { value: 0, min: 0.62, max: 0.86, label: '1 PT' };

  // Moving
  private prevShootInput = false;
  private prevSpecialInput = false;
  private prevJumpBlockInput = false;
  private prevPassInput = false;
  /** A press that came a moment before it could do anything, and for how long it still counts (s). */
  private early: { what: 'move' | 'reach' | 'spin' | 'jump'; back: boolean; right: number; left: number } | null = null;
  /** They have pressed to shoot while the pass was still on its way to them. */
  private shootsOnCatch = false;
  private jumpY = 0;
  private jumpVel = 0;
  private velX = 0;
  private velZ = 0;
  private readonly turning = new Turning(13, 26);
  /** Where they run to during a check, and which way they face there. */
  private place: { x: number; z: number; heading: number } | null = null;
  /** The speed the controls ask for, before the body gets up to it. */
  private wantedSpeed = 0;
  private locoAnim: HumanAnimClipName = 'idle';
  private dribbleAnim: HumanAnimClipName = 'idle';
  private dribblePhase = 0;
  private lastBounce = 0;
  private stridePhase = 0;
  /** How fast time goes on the court, usually 1. */
  private tempo = 1;
  private externalSportsPose: SportsPose | null = null;
  /** The celebration that is on, and for how long. */
  private party: { id: CelebrationId; t: number } | null = null;
  private readonly parties = new Rotation();
  /** This basket has had its celebration. */
  private partied = false;
  private wasPressing = false;
  /** The camera comes closer for it, 0 to 1. */
  private partyZoom = 0;

  // Camera on the court
  /** Seconds since the last frame, for the camera to be as quick on every screen. */
  private frameS = 1 / 60;
  private courtCamOverride: CameraTargetOverride = { camX: 0, camY: 4, camZ: 0, lookX: 0, lookY: 2.2, lookZ: 0, fov: 62, steady: true };
  /** Which way the camera looks, as a heading, and the same as a direction. It is forward for the controls, too. */
  private courtCamYaw = 0;
  private readonly courtCamTurn = new Turning(3, 11);
  private courtCamAnchorDirX = 0;
  private courtCamAnchorDirZ = -1;
  private camSmoothInit = false;
  private readonly camAt = new Following();
  private readonly camLooks = new Following();

  private courts: BuiltBasketballCourt[];
  private getWalkSurfaceY: (x: number, z: number, currentY?: number) => number;
  /** Where they were kept inside the map last. */
  private keptX = 0;
  private keptZ = 0;
  private constrainWalkPosition?: (x: number, z: number, y: number) => { x: number; z: number } | null;
  private audio: DrivingAudio;
  private suppressBasketball = false;
  /** They have just played tennis, and are still on the court. */
  public keepsKit = false;
  /** Null without a gun. See gunplay.ts. */
  private armed: Armed | null = null;
  /** While aiming: the legs walk backward. */
  private stepsBack = false;

  private streak = 0;
  private callout = '';
  private calloutTone: Tone = 'plain';
  private calloutTimer = 0;

  private readonly hud: HoopsHudState = {
    onCourt: false,
    match: null,
    defending: false,
    advice: null,
    buttons: { shoot: '', special: '', turbo: '', pass: '', now: null },
    charging: false,
    contested: false,
    isThreeRange: false,
    stamina: 1,
    takeover: 0,
    takeoverActive: false,
    callout: '',
    calloutTone: 'plain',
    meterAnchorY: 0,
    meterFeedback: '',
    meterFeedbackLabel: '',
    meterFeedbackTimer: 0,
    meterDisplayValue: 0,
    meterDisplayGreenMin: 0,
    meterDisplayGreenMax: 0,
    meterDisplayLabel: '',
  };
  private readonly matchHud: NonNullable<HoopsHudState['match']> = {
    name: '',
    mates: [],
    mine: 0,
    theirs: 0,
    clock: 0,
    ball: null,
    countdown: 0,
    waiting: false,
    waitsFor: '',
  };

  constructor(
    private readonly scene: THREE.Scene,
    courts: BuiltBasketballCourt[],
    getWalkSurfaceY: (x: number, z: number, currentY?: number) => number,
    audio: DrivingAudio,
    look: LookChoice,
    constrainWalkPosition?: (x: number, z: number, y: number) => { x: number; z: number } | null
  ) {
    this.courts = courts;
    this.getWalkSurfaceY = getWalkSurfaceY;
    this.audio = audio;
    this.constrainWalkPosition = constrainWalkPosition;

    this.rig = buildStandIn(0x1d4ed8, 0xfacc15, 0xdfb088, 0x181f2b);
    this.root = this.rig.root;
    this.body = this.rig.body;
    this.humanActor = makeActor(look, this.body);
    this.size = characterOf(look).height / 1.88;
    this.root.add(this.humanActor.container);
    this.ball = new BasketballView(scene);
    this.mark = new ReboundMark(scene);
    scene.add(this.root, this.ring, this.rivalRing, this.splashRing, ...this.teamRings);
  }

  /** How far a jump has lifted the feet off the ground (m). */
  public get jump(): number {
    return this.jumpY;
  }

  /** Hears about each new body, to put things in its hands. */
  public onActor: ((actor: RiggedHumanActor) => void) | null = null;

  /** Turns the player into somebody else. */
  public setLook(look: LookChoice): void {
    this.root.remove(this.humanActor.container);
    this.humanActor.container.traverse((o) => (o as THREE.SkinnedMesh).skeleton?.dispose());
    this.humanActor = makeActor(look, this.body);
    this.size = characterOf(look).height / 1.88;
    this.dressForPlace();
    this.root.add(this.humanActor.container);
    this.onActor?.(this.humanActor);
  }

  /** What they celebrate with right now. */
  public get celebrating(): CelebrationId | null {
    return this.party?.id ?? null;
  }

  /** After each basket of their own, and when their side has won: one celebration, by itself. A button ends it. */
  private celebrate(dt: number, { shoot, special, jumpBlock, pass }: OnFootInputs): void {
    const { game, team, party } = this;
    const pressing = Boolean(shoot || special || jumpBlock || pass);
    const tapped = pressing && !this.wasPressing;
    this.wasPressing = pressing;
    if (!game?.scored || (game.phase !== 'over' && team && team.shooter !== 'me')) {
      this.party = null;
      this.partied = false;
    } else if (party) {
      party.t += dt;
      const skipped = tapped && party.t > PARTY_HOLDS && !isMidair(party.id, party.t);
      if (!skipped && party.t < celebration(party.id)!.lasts) return;
      this.party = null;
      game.lingers = 0;
    } else if (!this.partied && !this.dunk && this.jumpY < 0.02 && game.sinceScored > PARTY_AFTER) {
      this.partied = true;
      const id = this.parties.next(Math.random);
      this.party = { id, t: 0 };
      this.jumpY = this.jumpVel = 0;
      const { afterBasket, afterLast, party: most } = HOOPS;
      game.lingers = Math.min(most, Math.max(0, game.sinceScored + celebration(id)!.lasts - (game.phase === 'over' ? afterLast : afterBasket)));
      if (team?.follows && game.phase !== 'over') this.match!.crew!.send({ type: 'party', lasts: game.lingers });
    }
  }

  public setExternalSportsPose(pose: SportsPose | null): void {
    this.externalSportsPose = pose;
  }

  private hideShotVisuals(): void {
    this.ball.hide();
    this.hideRings();
    this.splashRing.visible = false;
    this.splashTimer = 0;
    this.meterFeedbackTimer = 0;
    this.camSmoothInit = false;
  }

  private hideRings(): void {
    for (const ring of [this.ring, this.rivalRing, ...this.teamRings]) ring.visible = false;
  }

  /** While a tennis match is on, which moves the player itself. */
  public setBasketballSuppressed(suppressed: boolean): void {
    this.suppressBasketball = suppressed;
    if (!suppressed) return;
    this.humanActor.wearKit(true);
    this.endMatch();
  }

  public exitCar(
    carX: number,
    carZ: number,
    carHeading: number,
    collider: SpatialColliderGrid,
    carY?: number
  ): void {
    const leftX = -Math.cos(carHeading);
    const leftZ = -Math.sin(carHeading);
    let sx = carX + leftX * 2.15;
    let sz = carZ + leftZ * 2.15;
    if (collider.resolveCircle(sx, sz, 0.5, carY).hit) {
      sx = carX - leftX * 2.15;
      sz = carZ - leftZ * 2.15;
    }
    this.active = true;
    this.x = sx;
    this.z = sz;
    this.y = this.getWalkSurfaceY(sx, sz, carY);
    this.heading = carHeading;
    this.speed = 0;
    this.jumpY = 0;
    this.jumpVel = 0;
    this.letGoOfShot();
    this.prevShootInput = false;
    this.prevSpecialInput = false;
    this.dunk = null;
    this.root.visible = true;
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = -this.heading;
    this.dressForPlace();
  }

  public enterCar(): void {
    this.endMatch();
    this.active = false;
    this.party = null;
    this.letGoOfShot();
    this.root.visible = false;
    this.playedAt = null;
    this.suppressBasketball = this.keepsKit = false;
    this.humanActor.wearKit(false);
    this.hideShotVisuals();
  }

  public placeAt(x: number, y: number, z: number, heading: number): void {
    this.active = true;
    this.x = x;
    this.y = y;
    this.z = z;
    this.heading = heading;
    this.speed = 0;
    this.root.position.set(x, y, z);
    this.root.rotation.y = -heading;
    this.root.visible = true;
  }

  /** Takes a gun in hand, or with null puts it away. What is in `armed` may change from frame to frame. */
  public arm(armed: Armed | null): void {
    if (this.armed && !armed) {
      // The body goes on the way it faces
      this.speed = this.velX * Math.sin(this.heading) - this.velZ * Math.cos(this.heading);
      this.velX = this.velZ = 0;
    } else if (armed && !this.armed) {
      this.velX = Math.sin(this.heading) * this.speed;
      this.velZ = -Math.cos(this.heading) * this.speed;
    }
    this.armed = armed;
  }

  public setAvatarVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  private letGoOfShot(): void {
    this.charging = false;
    this.isChargingLayup = false;
    this.isChargingFadeaway = false;
    this.shotMeter = 0;
    this.chargeTime = 0;
  }

  private say(words: string, tone: Tone, seconds: number): void {
    this.callout = words;
    this.calloutTone = tone;
    this.calloutTimer = seconds;
  }

  // The court

  /** The basket both of them shoot at. */
  private getAttackHoop(court: BuiltBasketballCourt): BasketballHoop {
    return court.hoops[0];
  }

  private halfOf(court: BuiltBasketballCourt, hoop: BasketballHoop): HalfCourt {
    if (this.half?.isAt(hoop.rimPos)) return this.half;
    return (this.half = new HalfCourt(hoop.rimPos, hoop.inwardX, hoop.inwardZ, court.length, court.width));
  }

  /** Behind the painted line, where a basket counts two. */
  private isDeep(hoop: BasketballHoop): boolean {
    return this.halfOf(this.activeCourt!, hoop).isDeep(this.x, this.z);
  }

  private get floorY(): number {
    return (this.activeCourt?.y ?? 0) + COURT_TOP;
  }

  private snapCameraToHoop(hoop: BasketballHoop): void {
    this.courtCamTurn.stop();
    this.lookAlong(this.wayToHoop(hoop));
  }

  private lookAlong(yaw: number): void {
    this.courtCamYaw = yaw;
    this.courtCamAnchorDirX = Math.sin(yaw);
    this.courtCamAnchorDirZ = -Math.cos(yaw);
  }

  /**
   * To the hoop, as a heading. Close to it, to a point behind it instead, since the way to the hoop itself turns around
   * for somebody who runs past under it. Without the ball that point is further back, and comes sooner.
   */
  private wayToHoop({ rimPos, inwardX, inwardZ }: BasketballHoop): number {
    const dist = Math.hypot(rimPos.x - this.x, rimPos.z - this.z);
    const behind = this.ballState === 'mine' ? 3 * (1 - ramp(dist, 1.2, 3.8)) : 4 * (1 - ramp(dist, 1.5, 6.5));
    return Math.atan2(rimPos.x - inwardX * behind - this.x, -(rimPos.z - inwardZ * behind - this.z));
  }

  /** Which way is forward for the controls and the camera. It never turns so fast that somebody loses their way. */
  private faceHoop(dt: number, hoop: BasketballHoop): void {
    this.lookAlong(this.courtCamTurn.next(this.courtCamYaw, this.wayToHoop(hoop), 7, dt));
  }

  /**
   * Returns a smooth broadcast style court camera framing both the player and the attacked hoop
   * with zero camera-fighting while dribbling!
   */
  public getCameraOverride(): CameraTargetOverride | null {
    if (!this.active || !this.activeCourt || this.suppressBasketball) return null;
    const hoop = this.getAttackHoop(this.activeCourt);
    const dist = Math.hypot(hoop.rimPos.x - this.x, hoop.rimPos.z - this.z);

    const isDunking = Boolean(this.dunk);
    const dunkSideSwing = this.dunk
      ? Math.sin(Math.min(1, this.dunk.phase * 1.15) * Math.PI * 0.78) * 0.56
      : this.dunkCameraKick > 0
      ? (this.dunkCameraKick / 0.28) * 0.34
      : 0;
    // Rotate anchor dir ~28-32 deg to player's right side during dunk for iconic 3/4 posterizer framing
    const cosS = Math.cos(dunkSideSwing);
    const sinS = Math.sin(dunkSideSwing);
    const camDirX = this.courtCamAnchorDirX * cosS - this.courtCamAnchorDirZ * sinS;
    const camDirZ = this.courtCamAnchorDirX * sinS + this.courtCamAnchorDirZ * cosS;

    // With teammates there is more to see at the sides, most of all on a phone held upright
    const mates = this.team?.mates ?? [];
    const wide = mates.length === 0 ? 0 : (window.innerWidth < window.innerHeight ? 1 : 0.4) * (mates.length > 1 ? 1.25 : 1);
    // Off the rim, the eyes go to where the ball comes down
    const spot = !isDunking && this.game?.loose ? this.reboundAt() : null;
    // Spacious half-court broadcast pullback & elevation with tighter telephoto FOV
    const backDist = isDunking
      ? 4.75
      : Math.min(8.4, 6.0 + dist * 0.16) - (this.charging ? 0.32 : 0) + (spot ? 0.7 : 0) + wide * 1.7;
    const camHeight = isDunking
      ? 2.28
      : Math.min(4.65, 3.35 + dist * 0.085) + wide * 0.8;
    // A little over to the side the teammates are on
    const aside = mates.reduce((sum, mate) => sum + (mate.z - this.z) * camDirX - (mate.x - this.x) * camDirZ, 0) / Math.max(1, mates.length);
    const over = isDunking ? 0 : THREE.MathUtils.clamp(aside, -6, 6) * 0.2 * wide;
    const [overX, overZ] = [-camDirZ * over, camDirX * over];
    // Closer and lower for a celebration, with the player in the middle
    this.partyZoom += ((this.party ? 1 : 0) - this.partyZoom) * (1 - Math.exp(-7 * this.frameS));
    const near = this.partyZoom;
    const back = THREE.MathUtils.lerp(backDist, 4.3, near);
    const desiredCamX = this.x - camDirX * back + overX * (1 - near);
    const desiredCamY = this.y + THREE.MathUtils.lerp(camHeight, 2.1, near);
    const desiredCamZ = this.z - camDirZ * back + overZ * (1 - near);

    const blendToRim = (isDunking ? 0.44 : this.ballState === 'air' ? 0.56 : this.charging ? 0.48 : 0.42) * (1 - near);
    const toSpot = spot ? 0.3 : 0;
    let desiredLookX = THREE.MathUtils.lerp(THREE.MathUtils.lerp(this.x, hoop.rimPos.x, blendToRim) + overX, spot?.x ?? 0, toSpot);
    const desiredLookY = isDunking && near < 0.01
      ? THREE.MathUtils.lerp(this.y + this.jumpY + 1.45, hoop.rimPos.y + 0.05, 0.48)
      : THREE.MathUtils.lerp(this.y + 1.42, hoop.rimPos.y - 0.16, blendToRim);
    let desiredLookZ = THREE.MathUtils.lerp(THREE.MathUtils.lerp(this.z, hoop.rimPos.z, blendToRim) + overZ, spot?.z ?? 0, toSpot);

    // Next to the rim it looks to the side of the player, but never so far that they get out of the picture
    const most = window.innerWidth < window.innerHeight ? 1 : 2.4;
    const beside = (desiredLookX - this.x - overX) * -camDirZ + (desiredLookZ - this.z - overZ) * camDirX;
    const tooFar = THREE.MathUtils.clamp(beside, -most, most) - beside;
    desiredLookX += -camDirZ * tooFar;
    desiredLookZ += camDirX * tooFar;

    const { camAt, camLooks } = this;
    if (!this.camSmoothInit) {
      this.camSmoothInit = true;
      camAt.put(desiredCamX, desiredCamY, desiredCamZ);
      camLooks.put(desiredLookX, desiredLookY, desiredLookZ);
    } else {
      camAt.go(desiredCamX, desiredCamY, desiredCamZ, isDunking ? 0.14 : 0.12, this.frameS);
      camLooks.go(desiredLookX, desiredLookY, desiredLookZ, isDunking ? 0.1 : 0.09, this.frameS);
    }

    [this.courtCamOverride.camX, this.courtCamOverride.camY, this.courtCamOverride.camZ] = camAt.at;
    [this.courtCamOverride.lookX, this.courtCamOverride.lookY, this.courtCamOverride.lookZ] = camLooks.at;
    this.courtCamOverride.fov = this.dunk
      ? 52.5
      : this.dunkCameraKick > 0
      ? 55.0
      : this.boardKick > 0
      ? 56.5 - 5 * (this.boardKick / 0.24)
      : this.charging
      ? 54.5 + wide * 7
      : 56.5 + wide * 7;
    return this.courtCamOverride;
  }

  /** Jersey and shorts for a game, and until they walk off the court. A hoodie and jeans everywhere else. */
  private dressForPlace(): void {
    this.humanActor.wearKit(Boolean(this.activeCourt ?? this.playedAt) || this.suppressBasketball || this.keepsKit);
    if ((this.activeCourt ?? this.nearCourt) && !this.humanActor.canDribble) this.humanActor.learnToDribble();
  }

  /** Takes note of the courts on the way past them, so that a game there starts without a wait. */
  private lookForCourt(): void {
    if (this.playedAt && !this.isWithin(this.playedAt, 3.3)) this.playedAt = null;
    const near = this.courts.find((court) => this.isWithin(court, 12)) ?? null;
    if (near && near !== this.nearCourt) this.humanActor.hurry();
    this.nearCourt = near;
  }

  /** Whether the player is on a court, or up to `margin` meters outside its lines. */
  private isWithin(court: BuiltBasketballCourt, margin: number): boolean {
    const [dx, dz] = [this.x - court.x, this.z - court.z];
    const along = Math.abs(dx * court.cosA + dz * court.sinA);
    const across = Math.abs(dz * court.cosA - dx * court.sinA);
    return along < court.length / 2 + margin && across < court.width / 2 + margin;
  }

  // A game of one-on-one

  /**
   * Puts the player on the court and starts. They have to be on foot already. A friend's device does the same with
   * the other `side`. Getting back into the car ends the game without a word to `tell`.
   */
  public startMatch(setup: MatchSetup, link: MatchLink | null, tell: MatchCallbacks): void {
    this.endMatch();
    const court = this.courts[setup.court];
    if (!court || !this.active) return;
    this.match = setup;
    this.tell = tell;
    this.activeCourt = court;
    this.humanActor.hurry();
    this.streak = 0;
    this.suppressBasketball = false;
    this.y = this.floorY;
    this.stamina = 1;
    this.takeover = this.takeoverTimer = 0;
    const hoop = court.hoops[0];
    const half = this.halfOf(court, hoop);
    const { side, target, score, opponent } = setup;
    this.game = new HoopsMatch({
      court: half,
      me: side,
      target,
      score,
      send: link && ((event) => link.send(event)),
      tell: (news) => this.hearNews(news),
      inReach: (what, at) => this.couldReach(what, at),
      ...this.tiesTo(setup.crew),
    });
    if (link) {
      this.unlink = link.on((event, age) => this.game?.hear(event, age));
      this.rival = this.meetFriend(link);
    } else if (setup.team) {
      this.team = new HoopsTeam({
        scene: this.scene,
        setup,
        half,
        hoop,
        floorY: this.floorY,
        ball: this.ball.at,
        game: this.game,
        me: this.self,
        dribbleOf: (bot) => this.dribbleHeight(bot.actor),
        shakesMe: () => this.getShaken(),
        shakesFriend: (friend) => setup.crew?.send({ type: 'shaken' }, friend.seat),
        passed: (by) => {
          if (setup.crew?.leads) setup.crew.send({ type: 'pass', ...this.team!.passNews! });
          // Right away, so that nobody starts a shot without the ball
          this.ballState = 'passed';
          this.audio.playDribble();
          if (by === 'me') this.stealAnimTimer = REACH_S;
        },
        caught: () => this.audio.playDribble(),
      });
      this.rival = this.team.rival;
      this.mail = [];
      this.unlink = setup.crew?.on((event, from, age) => this.mail.length < 400 && this.mail.push({ event, from, age })) ?? null;
    } else {
      this.rival = this.hireBot(opponent);
      this.view = {
        game: this.game,
        side: otherSide(side),
        court: half,
        hoop,
        floorY: this.floorY,
        x: 0,
        z: 0,
        velX: 0,
        velZ: 0,
        jump: 0,
        rising: 0,
        guarding: false,
        shaken: false,
        rebound: null,
        boxing: false,
        cover: 0,
        dribble: 1,
        phase: 0,
        ball: this.ball.at,
        has: false,
        scored: false,
      };
    }
    this.matchHud.name = inWords(theirsOf(setup), '&');
    this.matchHud.mates = setup.team?.mates.map((mate) => mate.name) ?? [];
    this.matchHud.waitsFor = setup.crew ? this.matchHud.mates[0] : this.matchHud.name;
    this.marks = '';
    this.takePlaces(0, true);
    this.dressForPlace();
    const { won, lost } = this.record();
    this.isNew = won + lost < 2;
    this.say(`First to ${target}`, 'plain', this.isNew ? 1.2 : 2.8);
  }

  /** Stops without a winner, and the player walks around again. Does nothing when no game is on. */
  public endMatch(): void {
    if (!this.match) return;
    this.unlink?.();
    this.unlink = this.tell = this.game = this.rival = this.view = this.match = null;
    this.team?.dispose();
    this.team = null;
    if (this.bot) this.bot.visible = false;
    this.rivalRises = 0;
    this.stopPlay();
    this.ballState = 'hidden';
    this.playedAt = this.activeCourt;
    this.activeCourt = null;
    this.hideShotVisuals();
  }

  /** Everybody made up in a game with teammates, for the names over their heads. Friends have theirs already. */
  public others(): { name: string; ours: boolean; x: number; y: number; z: number }[] {
    const { team, floorY } = this;
    if (!team) return [];
    return team.bots
      .filter((bot) => !team.isFriend(bot))
      .map((bot) => ({ name: team.nameOf(bot), ours: team.isOurs(bot), x: bot.x, y: floorY + bot.jump + (bot.actor?.height ?? 1.9) + 0.2, z: bot.z }));
  }

  /** What friends nearby see of the game, besides the player: everybody made up, and the ball while nobody holds it. */
  public onView(): { bots: { seat: number; bot: HoopsBot }[]; floorY: number; ball: { flight: Throw; hold: number; t: number } | { pass: PassNews; t: number } | null; count: number } | null {
    const { game, team, bot, flight, ballState } = this;
    if (!game || !this.match || this.match.crew?.leads === false) return null;
    const bots = team ? team.bots.flatMap((who) => (who instanceof HoopsBot ? [{ seat: team.seatOf(who), bot: who }] : [])) : this.rivalBot && bot ? [{ seat: 1, bot }] : [];
    const flying = ballState === 'air' && flight && game.flight ? { flight: game.flight, hold: this.flightHold, t: game.flightT } : null;
    const pass = team?.passNews;
    return { bots, floorY: this.floorY, ball: flying ?? (pass ? { pass, t: team!.passT } : null), count: this.flights };
  }

  // With friends in the same team

  /** How the rules of a game with friends hang together with the devices of the others. */
  private tiesTo(crew: MatchSetup['crew']): Partial<HoopsTies> {
    if (!crew) return {};
    if (crew.leads) return { decided: (decision, ago) => this.spread(decision, ago) };
    return { send: (event) => crew.send({ ...event }), follows: () => crew.quiet() };
  }

  /** Tells the friends what has just happened here, and who it was. */
  private spread(d: Decision, ago: number): void {
    const { team, match } = this;
    const crew = match?.crew;
    if (!crew || !team) return;
    const who = d.type === 'shot' || d.type === 'basket' ? team.shooter : d.type === 'block' ? (team.acting ?? team.rival) : (team.holder ?? 'me');
    const note: Note = { who: team.seatOf(who), helper: team.helper && team.seatOf(team.helper), spots: d.type === 'check' ? team.spots : null };
    crew.send({ type: 'did', d, ...note, marks: team.marks }, undefined, ago);
  }

  /** Everything that has come from friends since the last frame. */
  private readMail(): void {
    const { match, team } = this;
    if (!match?.crew || !team || !this.mail.length) return;
    for (const { event, from, age } of this.mail.splice(0)) {
      if (this.match !== match) return;
      if (match.crew.leads) this.hearFriend(event, from, age);
      else if (from === 0) this.hearLeader(event, age);
    }
  }

  /** On a friend's device: what has happened on the one that decides. */
  private hearLeader(event: MatchEvent, age: number): void {
    const { game, team } = this;
    if (!game || !team) return;
    switch (event.type) {
      case 'did': {
        const note = readNote(event);
        if (!note) return;
        const who = team.at(note.who);
        if (typeof event.marks === 'string') team.marks = event.marks;
        team.note = note;
        team.acting = who;
        game.follow(event.d, team.isOurs(who) ? this.match!.side : otherSide(this.match!.side), who === 'me', age);
        team.note = null;
        team.acting = null;
        return;
      }
      case 'pass': {
        const pass = readPass(event);
        if (!pass) return;
        game.hurry();
        if (game.phase === 'live') team.passComes(pass, age);
        return;
      }
      case 'no':
        if (event.what === 'steal' || event.what === 'block' || event.what === 'board') game.denied(event.what);
        return;
      case 'shaken':
        return this.getShaken(true);
      case 'fell':
        this.addTakeover(0.18);
        return this.say(event.move === 'stepback' ? 'Wide open' : 'Ankle breaker', 'great', 1.2);
      case 'marks':
        if (typeof event.marks === 'string') team.marks = event.marks;
        return;
      case 'instead':
        if (typeof event.seat === 'number' && typeof event.name === 'string') team.replace(event.seat, { name: event.name.slice(0, 20), look: this.match!.opponent.look });
    }
  }

  /** On the device that decides: what a friend does, or tries to. */
  private hearFriend(event: MatchEvent, from: number, age: number): void {
    const { game, team, match, half } = this;
    const friend = team?.at(from);
    const crew = match?.crew;
    if (!game || !team || !half || !crew || !(friend instanceof Puppet) || !friend.human) return;
    const { side } = match!;
    const has = team.holder === friend && !team.passing && game.phase === 'live' && game.ball === side;
    const no = (what: Try) => crew.send({ type: 'no', what }, from);
    switch (event.type) {
      case 'pass': {
        const to = typeof event.to === 'number' ? team.at(event.to) : friend;
        if (has && to !== friend && team.isOurs(to)) team.passTo(to, friend);
        return;
      }
      case 'call':
        return team.call(friend);
      case 'party':
        if (game.scored && team.shooter === friend && typeof event.lasts === 'number') game.lingers = THREE.MathUtils.clamp(event.lasts, 0, HOOPS.party);
        return;
    }
    const said = readEvent(event);
    if (!said) return;
    switch (said.type) {
      case 'shot': {
        // Somebody may have taken the ball a moment before. They hear about that next
        if (said.n !== game.count.n + 1) return;
        if (!has || game.mustClear) return has ? game.checkAgain(side) : undefined;
        const { kind } = said.shot;
        const trick = kind === 'fadeaway' || kind === 'dunk' ? kind : null;
        const guard = trick ? team.manOf(friend) : null;
        if (trick && guard && guard !== 'me') guard.learns(trick);
        return game.shoot(side, said.shot, Math.min(1, age));
      }
      case 'cleared':
        if (has && game.mustClear && said.n === game.count.n + 1) game.takeBack(side);
        return;
      case 'move':
        if (!has) return;
        if (said.move === 'rise' || said.move === 'fake') friend.rises(said.move === 'rise');
        else if (team.friendShakes(friend, said.move)) crew.send({ type: 'fell', move: said.move }, from);
        return;
      case 'ask': {
        const { what, at } = said;
        if (said.n !== game.count.turn || !this.friendReaches(friend, what, at)) return no(what);
        const before = game.count.n;
        if (what === 'steal') team.try(() => game.steal(side), friend);
        else if (what === 'block') team.try(() => game.block(side, at), friend);
        else if (team.friendGrabs(friend, at)) return;
        if (game.count.n === before) no(what);
      }
    }
  }

  /** Could a friend have got to the ball, from where they are seen here? They are a moment further than that, so there is some room. */
  private friendReaches(friend: Puppet, what: Try, at: number): boolean {
    const { team, game, half } = this;
    if (!team || !game || !half) return false;
    if (what === 'steal') {
      const { holder } = team;
      if (!holder || holder === 'me' || team.isOurs(holder)) return false;
      return Math.hypot(holder.x - friend.x, holder.z - friend.z) < STEAL_REACH_M + 1.3;
    }
    if (!game.flight || game.phase !== 'air') return false;
    const { shooter } = team;
    const inHand = game.shot !== null && !game.blocked && at < game.shot.hold;
    const { from } = flightAt(game.flight, inHand ? 0 : at - (game.blocked ? 0 : game.shot!.hold));
    const by = shooter === 'me' ? this : shooter;
    const [x, z] = inHand ? [by.x, by.z] : [half.x(from[0], from[1]), half.z(from[0], from[1])];
    return Math.hypot(friend.x - x, friend.z - z) < (what === 'block' ? BLOCK_REACH_M + 1.4 : REBOUND_REACH_M + 2.6);
  }

  /** A friend is gone, and somebody made up takes over for them. */
  public replaceFriend(seat: number, person: MadeUp): void {
    const { team, match } = this;
    if (!team || !match?.crew?.leads) return;
    team.replace(seat, person);
    this.rival = team.rival;
    match.crew.send({ type: 'instead', seat, name: person.name });
    this.matchHud.mates = team.mates.map((mate) => team.nameOf(mate));
  }

  /** A bot that looks and plays like this. The one from the last game comes back if it looks the same. */
  private hireBot({ look, height, level, style }: MatchSetup['opponent']): HoopsBot {
    if (this.bot?.look.person !== look.person || this.bot.look.shirt !== look.shirt || this.bot.height !== height) {
      this.bot?.dispose();
      this.bot = new HoopsBot(this.scene, look, height);
      this.bot.onMove = () => this.getShaken();
    }
    this.bot.actor.hurry();
    this.bot.hire(level ?? botSkill(this.record()), style);
    this.bot.visible = true;
    return this.bot;
  }

  /** The rival, unless it is a friend. */
  private get rivalBot(): HoopsBot | null {
    return this.rival instanceof HoopsBot ? this.rival : null;
  }

  /** What the others in a team see of the player. */
  private noteSelf(): void {
    const { self } = this;
    self.x = this.x;
    self.z = this.z;
    self.velX = this.velX;
    self.velZ = this.velZ;
    self.jump = this.jumpY;
    self.rising = this.charging ? this.chargeTime : 0;
    self.guarding = this.defensiveClamp;
    self.shaken = this.shakenTimer > 0;
    self.handsUp = this.blockPoseTimer > 0 || this.jumpY > 0.15;
    self.dribble = this.ballState === 'mine' ? this.dribbleHeight(this.humanActor) : 1;
  }

  /** A friend as the other player: where they are seen, and their body. */
  private meetFriend(link: MatchLink): Rival {
    const rises = () => this.rivalRises > 0;
    return {
      x: 0,
      z: 0,
      heading: 0,
      jump: 0,
      stunned: 0,
      get actor() {
        const actor = link.opponentActor();
        return actor?.ready ? actor : null;
      },
      get boxing() {
        return this.actor?.lastPose.sportsPose === 'defense_clamp';
      },
      get rising() {
        const pose = this.actor?.lastPose.sportsPose;
        return rises() || pose === 'shoot_charge' || pose === 'pump_fake' || pose === 'layup';
      },
      follow() {
        const seen = link.opponent();
        if (!seen) return;
        this.x = seen.x;
        this.z = seen.z;
        this.heading = seen.heading;
        this.jump = seen.jump;
      },
    };
  }

  /** Everything the player was in the middle of is off: the ball changed hands, or there is a check. */
  private stopPlay(): void {
    this.party = null;
    this.letGoOfShot();
    this.dunk = null;
    this.flight = null;
    this.crossoverTimer = this.crossPoseTimer = this.stepBackAnimTimer = this.stepBackFaceTimer = 0;
    this.stepBackWindowTimer = this.shotPoseTimer = this.blockPoseTimer = this.stealAnimTimer = this.fakeTimer = 0;
    this.shakenTimer = this.reachPenaltyTimer = this.snatchTimer = this.putbackTimer = 0;
    this.failedReaches = 0;
    this.early = null;
    this.rebound = this.glide = this.boardTiming = null;
    this.boxing = this.sealing = this.boxedOut = this.inFront = false;
    this.mark.hide();
  }

  /**
   * Both face to face at the top of the key, `ball` behind the arc. A friend's own device does the same. In the first
   * moment of a game they are there `atOnce`. Later they run there during the check, and somebody throws the ball over.
   */
  private takePlaces(ball: Side, atOnce: boolean): void {
    const { match, half, rival, rivalBot, team } = this;
    this.stopPlay();
    const goes = { x: 0, z: 0, heading: 0 };
    if (team) {
      team.place(ball, goes, atOnce);
      this.rival = team.rival;
      return this.goTo(goes, atOnce);
    }
    const mine = ball === match!.side;
    const [own, theirs] = mine ? [TOP_OF_KEY, GUARD_SPOT] : [GUARD_SPOT, TOP_OF_KEY];
    goes.x = half!.x(own, 0);
    goes.z = half!.z(own, 0);
    const [tx, tz] = [half!.x(theirs, 0), half!.z(theirs, 0)];
    goes.heading = Math.atan2(tx - goes.x, -(tz - goes.z));
    if (atOnce) [rival!.x, rival!.z] = [tx, tz];
    rivalBot?.place(tx, tz, goes.x, goes.z, atOnce);
    if (mine) rivalBot?.newPossession();
    this.goTo(goes, atOnce);
  }

  private goTo(place: { x: number; z: number; heading: number }, atOnce: boolean): void {
    this.place = place;
    this.ball.throwOver(atOnce ? 0 : Math.max(0.05, this.game!.wait - 0.1));
    if (!atOnce) return;
    this.x = place.x;
    this.z = place.z;
    this.heading = place.heading;
    this.jumpY = this.jumpVel = this.velX = this.velZ = this.speed = 0;
    this.snapCameraToHoop(this.activeCourt!.hoops[0]);
    this.camSmoothInit = false;
  }

  private hearNews(news: HoopsNews): void {
    const { match, game, audio } = this;
    if (!match || !game) return;
    const { team } = this;
    const name = inWords(theirsOf(match));
    const me = match.side;
    switch (news.type) {
      case 'check': {
        this.takePlaces(game.ball!, news.why === 'start');
        if (news.why === 'start') return;
        const what = { basket: '', out: 'Out of bounds · ', dead: 'Loose ball · ', clock: 'Shot clock · ', again: 'Check ball · ' }[news.why];
        const mine = game.ball === me;
        const whose = mine ? 'your ball' : `${team ? team.nameOf(team.holder!) : name}’s ball`;
        return this.say(what ? what + whose : mine ? 'Your ball' : whose, 'plain', 1.3);
      }
      case 'play': {
        // On a bad line the word of the check may have come too late to run there
        const { place } = this;
        if (place && Math.hypot(place.x - this.x, place.z - this.z) > 1.5) this.goTo(place, true);
        this.place = null;
        if (news.why === 'start') audio.playWhistle();
        return;
      }
      case 'shot':
        this.rivalRises = 0;
        team?.shot(this.trick);
        return this.launch(game.flight!, game.shot!.hold, game.shot!.kind);
      case 'block':
        this.launch(game.flight!, 0, game.shot!.kind);
        audio.playRimClank();
        if (team && team.acting !== 'me') return this.say(`${team.nameOf(team.acting ?? team.rival)} blocks it`, news.by === me ? 'good' : 'bad', 1.5);
        if (news.by !== me) return this.say(`${name} blocks it`, 'bad', 1.5);
        this.addTakeover(0.35);
        return this.say('Blocked', 'good', 1.7);
      case 'take':
        return this.hearTake(news.by === me, news.how);
      case 'cleared':
        return;
      case 'basket':
        if (team && team.shooter !== 'me') {
          const [who, mine, points] = [team.nameOf(team.shooter), news.by === me, news.points === 2 ? 'two' : 'one'];
          const assist = mine && team.helper === 'me';
          if (assist) this.addTakeover(0.2);
          return this.say(assist ? `${who} scores ${points}. Nice pass` : `${who} scores ${points}`, mine ? 'good' : 'bad', 1.7);
        }
        if (news.by === me) return this.countBasket(news.points);
        return this.say(`${name} scores ${news.points === 2 ? 'two' : 'one'}`, 'bad', 1.7);
      case 'score':
        this.tell?.score(game.score[me], game.score[otherSide(me)]);
        return;
      case 'won': {
        const [mine, theirs] = [game.score[me], game.score[otherSide(me)]];
        audio.playWhistle();
        return news.by === me
          ? this.say(`You win ${mine}–${theirs}`, 'great', HOOPS.afterLast)
          : this.say(`${name} ${team ? 'win' : 'wins'} ${theirs}–${mine}`, 'bad', HOOPS.afterLast);
      }
      case 'over': {
        const { tell } = this;
        this.endMatch();
        tell?.over(news.by === me);
        return;
      }
      case 'refused':
        if (news.what === 'steal') this.missReach();
        return;
      case 'move':
        if (news.move === 'rise' || news.move === 'fake') this.rivalRises = news.move === 'rise' ? 1 : 0;
        else this.getShaken();
    }
  }

  /** Somebody has the ball now who did not have it before. */
  private hearTake(mine: boolean, how: 'steal' | 'board'): void {
    const { team, match, rivalBot, boardTiming } = this;
    const who = team?.taken(mine ? match!.side : otherSide(match!.side)) ?? null;
    const name = team ? team.nameOf(who!) : match!.opponent.name;
    const own = !this.game!.mustClear;
    this.stopPlay();
    this.ballState = !mine ? 'theirs' : who && who !== 'me' ? 'mates' : 'mine';
    this.rivalRises = 0;
    if (!team) {
      rivalBot?.newBall();
      if (mine) rivalBot?.newPossession();
    }
    if (how === 'board') {
      const taker = team ? who : mine ? 'me' : rivalBot;
      if (taker && taker !== 'me') taker.tookBoard(own);
    }
    if (this.ballState === 'mates') {
      if (how === 'steal') this.audio.playDribble();
      else this.audio.playBoard(false);
      return this.say(how === 'steal' ? `${name} steals it` : `${name}’s rebound`, 'good', 1.3);
    }
    if (how === 'steal') {
      if (mine) this.addTakeover(0.32);
      this.audio.playDribble();
      return this.say(mine ? 'Steal' : `${name} took it`, mine ? 'good' : 'bad', 1.5);
    }
    if (!mine) {
      this.audio.playBoard(false);
      return this.say(`${name}’s rebound`, 'bad', 1.3);
    }
    this.takeBoard(boardTiming === 'perfect', own);
  }

  /** The rebound is the player's: up high in both hands first, and after an own miss right back at the rim. */
  private takeBoard(perfect: boolean, own: boolean): void {
    const inAir = this.jumpY > 0.2;
    this.snatchedClean = inAir && perfect;
    if (inAir) this.snatchTimer = SNATCH_S;
    if (own) this.putbackTimer = PUTBACK_S;
    if (perfect) {
      this.boardKick = 0.24;
      this.stamina = Math.min(1, this.stamina + 0.3);
    }
    this.addTakeover(perfect ? 0.25 : own ? 0.2 : 0.12);
    this.audio.playBoard(inAir);
    if (perfect) this.say(own ? 'Snatched it back' : 'Perfect board', 'great', 1.4);
    else this.say(own ? 'Second chance' : 'Your rebound', 'good', 1.3);
  }

  /** Where the ball that came off the rim comes down, on the ground. */
  private reboundAt(): { x: number; z: number } | null {
    const { rebound, half } = this;
    if (!rebound || !half) return null;
    _spot.x = half.x(rebound.out, rebound.side);
    _spot.z = half.z(rebound.out, rebound.side);
    return _spot;
  }

  /** The shot is on its way and can no longer be blocked, so now it is about the rebound. */
  private get boards(): boolean {
    const { game, match, flight } = this;
    if (!game || !match || !flight || game.phase !== 'air' || this.ballState !== 'air' || flight.scored) return false;
    return game.loose || game.blocked || (flight.t > 0 && (game.shooter === match.side || flight.t > BLOCKABLE_S));
  }

  /** What both of them want to get to: where the ball comes down, or in front of the rim while nobody knows. */
  private boardGoal(hoop: BasketballHoop): { x: number; z: number } {
    const spot = this.game?.loose ? this.reboundAt() : null;
    if (spot) return spot;
    _spot.x = hoop.rimPos.x + hoop.inwardX * 1.3;
    _spot.z = hoop.rimPos.z + hoop.inwardZ * 1.3;
    return _spot;
  }

  /** Who has their back in whom, as long as the ball is up there. */
  private fightForBoard(dt: number, wantsToBox: boolean): void {
    const { rival, rivalBot: bot, boards } = this;
    this.boxing = this.sealing = this.boxedOut = false;
    if (bot) bot.sealed = false;
    if (!boards || !rival || this.jumpY > 0.05) return;
    const goal = this.boardGoal(this.activeCourt!.hoops[0]);
    const away = Math.hypot(rival.x - this.x, rival.z - this.z);
    this.boxing = wantsToBox && away < BOX_OUT_M && this.spunTimer <= 0;
    this.sealing = this.boxing && seals(this.x, this.z, rival.x, rival.z, goal.x, goal.z);
    if (this.sealing && bot?.jump === 0) {
      bot.sealed = true;
      const push = (SEAL_PUSH * dt) / Math.max(0.1, away);
      bot.x += (bot.x - this.x) * push;
      bot.z += (bot.z - this.z) * push;
    }
    this.boxedOut = !this.sealing && rival.boxing && rival.jump < 0.05 && this.spunTimer <= 0 && seals(rival.x, rival.z, this.x, this.z, goal.x, goal.z);
  }

  /** Q with somebody's back in the way: around it, on the side the player steers to or the shorter one. */
  private spinPast(hoop: BasketballHoop, right: number): void {
    const { rival } = this;
    if (!rival || this.crossoverCooldown > 0 || this.stamina <= 0.1) return;
    const goal = this.boardGoal(hoop);
    const [toX, toZ] = [goal.x - this.x, goal.z - this.z];
    const far = Math.hypot(toX, toZ) || 1;
    const [aheadX, aheadZ] = [toX / far, toZ / far];
    // To the right of the way there, and which side of it the other one stands on
    const [rightX, rightZ] = [-aheadZ, aheadX];
    const theirs = (rival.x - this.x) * rightX + (rival.z - this.z) * rightZ;
    const steered = Math.sign(Math.abs(right) > 0.38 ? right : 0) * (this.courtCamAnchorDirX * rightZ - this.courtCamAnchorDirZ * rightX);
    const way = Math.abs(steered) > 0.3 ? Math.sign(steered) : theirs > 0 ? -1 : 1;
    this.crossoverBurstX = rightX * way * 7 + aheadX * 3.4;
    this.crossoverBurstZ = rightZ * way * 7 + aheadZ * 3.4;
    this.crossoverTimer = SPIN_S;
    this.crossing = 0;
    this.crossoverCooldown = 0.95;
    this.spunTimer = SPUN_S;
    this.spinWay = way > 0 ? 1 : -1;
    this.stamina = Math.max(0, this.stamina - 0.14);
    this.audio.playDribble();
    this.say('Spin', 'plain', 0.6);
  }

  /** Up for the rebound, `lag` seconds ago. Going up at the right moment carries the player to the ball. */
  private jumpForBoard(lag: number): void {
    const { rebound, game } = this;
    this.jumpVel = BOARD_JUMP;
    this.blockPoseTimer = 0.72;
    this.glide = null;
    this.boardTiming = null;
    this.inFront = this.sealing;
    const spot = game?.loose ? this.reboundAt() : null;
    if (!rebound || !spot) return;
    this.boardTiming = timingOfJump(rebound, game!.flightT - lag);
    const [dx, dz] = [spot.x - this.x, spot.z - this.z];
    const away = Math.hypot(dx, dz);
    if (away > 3.4 || away < 0.01) return;
    const helps = this.boardTiming === 'perfect' ? 1 : this.boardTiming === 'good' ? 0.8 : 0.45;
    const speed = (glideTo(away, rebound.high - game!.flightT) * helps) / away;
    this.glide = { x: dx * speed, z: dz * speed };
  }

  /** The other player made a move with the ball. Up close it costs the player half a step. */
  private getShaken(surely = false): void {
    if (this.shakeProof > 0 || (!surely && Math.hypot(this.x - this.rival!.x, this.z - this.rival!.z) > 2.7)) return;
    this.shakenTimer = 0.6;
    this.shakeProof = 1.6;
    this.audio.playDribble();
  }

  /** The friend says they got a hand on the ball. They are seen here a moment late, so give them some room. */
  private couldReach(what: Try, at: number): boolean {
    const { rival, game, half } = this;
    if (!rival || !game || !half) return false;
    if (what === 'steal') {
      return Math.hypot(rival.x - this.x, rival.z - this.z) < STEAL_REACH_M + 1.3 && this.shotMeter < 0.45;
    }
    const inHand = game.shot !== null && !game.blocked && at < game.shot.hold;
    const { from } = flightAt(game.flight!, inHand ? 0 : at - (game.blocked ? 0 : game.shot!.hold));
    const [x, z] = inHand ? [this.x, this.z] : [half.x(from[0], from[1]), half.z(from[0], from[1])];
    return Math.hypot(rival.x - x, rival.z - z) < (what === 'block' ? BLOCK_REACH_M + 1.4 : REBOUND_REACH_M + 2.6);
  }

  /** On defense until the shot has missed: from then on the ball is anybody's. */
  private get defending(): boolean {
    const { game, match } = this;
    if (!game || !match || game.phase === 'over' || game.phase === 'basket') return false;
    const them = otherSide(match.side);
    return game.seenBall === them || (game.phase === 'air' && game.shooter === them && !game.loose);
  }

  /**
   * True while the ball is far enough from the ball-handler's hand to poke away.
   * The ring under them turns green during this window, once per dribble.
   */
  private get stealOpen(): boolean {
    const { rival } = this;
    if (this.ballState !== 'theirs' || !rival || rival.rising || (this.team && this.team.holder !== rival)) return false;
    const toMeX = this.x - rival.x;
    const toMeZ = this.z - rival.z;
    const dist = Math.hypot(toMeX, toMeZ);
    if (dist > STEAL_REACH_M) return false;
    // No reaching through the ball-handler's back
    const facing = (toMeX * Math.sin(rival.heading) - toMeZ * Math.cos(rival.heading)) / Math.max(0.05, dist);
    if (facing < -0.25) return false;
    const window = (this.defensiveClamp ? 0.62 : 0.5) * Math.pow(0.6, this.failedReaches);
    return this.dribbleHeight(rival.actor) < window;
  }

  /** 0 with the ball on the floor, 1 with it in the hand. */
  private dribbleHeight(actor: RiggedHumanActor | null): number {
    if (actor?.canDribble) return actor.getDribbleHeight();
    return Math.abs(Math.sin(this.phaseOf(actor)));
  }

  /** Where somebody without a recorded dribble is in it. A friend's comes with their pose. */
  private phaseOf(actor: RiggedHumanActor | null): number {
    const pose = actor?.lastPose;
    const dribbles = pose?.sportsPose === 'dribble_right' || pose?.sportsPose === 'dribble_left';
    return dribbles ? (pose.posePhase ?? 0) : this.dribblePhase;
  }

  /** A bad reach costs you: you're off balance, and the ball-handler gets more careful. */
  private missReach(): void {
    const { rival } = this;
    const inReach = rival !== null && Math.hypot(this.x - rival.x, this.z - rival.z) < STEAL_REACH_M;
    this.stealCooldown = 1.2;
    this.reachPenaltyTimer = 0.45;
    if (inReach) this.failedReaches++;
    this.say(inReach ? 'Missed the ball' : 'Too far away', 'bad', 0.8);
  }

  // Shooting

  private addTakeover(delta: number): void {
    if (this.takeoverTimer > 0) return;
    this.takeover = Math.min(1, this.takeover + delta);
    if (this.takeover >= 1) {
      this.takeoverTimer = TAKEOVER_S;
      this.audio.playCheckpoint();
      this.say('Takeover', 'great', 2.2);
    }
  }

  private getGreenHalfWidth(hoop: BasketballHoop, isLayup: boolean, isFadeaway = false): number {
    let half = greenFor(Math.hypot(this.x - hoop.rimPos.x, this.z - hoop.rimPos.z), this.isDeep(hoop), isLayup);
    // Right back up with an own rebound, before the other one has turned around
    if (this.putbackTimer > 0 && isLayup) half *= 1.3;
    // Leaning away is harder, but keeps some of it out of the reach of a defender who does not see it coming
    const read = isFadeaway ? this.rivalBot?.expects('fadeaway') ?? 0.4 : 0.4;
    if (isFadeaway) half *= 0.7;
    const cover = isFadeaway ? this.contestPct * (0.66 + 0.34 * read) : this.contestPct;
    if (cover > 0.12) half *= 1 - cover * 0.86;
    // Shooting right out of a step-back is easier, as long as it comes as a surprise
    if (this.stepBackWindowTimer > 0 && !isLayup) half *= 1.18 - 0.36 * (this.rivalBot?.expects('stepback') ?? 0.3);
    if (this.takeoverTimer > 0) half *= 1.35;
    return half;
  }

  /** Chance that a shot drops that was not quite right. */
  private luckOf(timing: Timing, isLayup: boolean, deep: boolean, isFadeaway: boolean): number {
    if (timing === 'green') return 1;
    // Leaning away from the rim, only good timing helps
    return luckFor(deep, isLayup) * (isFadeaway ? 0.75 : 1) * (timing === 'miss' ? 0.12 : 1) * (1 - 0.8 * this.contestPct);
  }

  private releaseShot(isLayup = false, isFadeaway = false): void {
    if (!this.activeCourt || this.ballState !== 'mine') return;
    const hoop = this.getAttackHoop(this.activeCourt);
    const half = this.halfOf(this.activeCourt, hoop);
    const out = half.out(this.x, this.z);
    const side = half.side(this.x, this.z);
    const dist = Math.max(0.1, Math.hypot(out, side));
    const deep = !isLayup && this.isDeep(hoop);
    const isRhythmCombo = this.stepBackWindowTimer > 0 && !isLayup;
    const green = this.getGreenHalfWidth(hoop, isLayup, isFadeaway);
    const err = this.shotMeter - GREEN;
    const timing = timingOf(err, green);

    // Freeze the meter right at the release for instant feedback
    this.meterFrozen.value = this.shotMeter;
    this.meterFrozen.min = GREEN - green;
    this.meterFrozen.max = GREEN + green;
    this.meterFrozen.label = this.shotLabel(isLayup, isFadeaway, deep);
    this.meterFeedbackTimer = 0.78;
    this.meterFeedback = timing;
    this.meterFeedbackLabel = timing === 'green' ? 'GREEN' : `${timing === 'miss' ? '' : 'SL. '}${err < 0 ? 'EARLY' : 'LATE'}`;
    this.stepBackWindowTimer = 0;

    this.lastReleaseWasLayup = isLayup;
    this.lastReleaseWasFadeaway = isFadeaway;
    if (isFadeaway) this.rivalBot?.learns('fadeaway');
    this.lastShotWasGreen = timing === 'green';
    // Smooth follow-through apex continuation from the jump-shot gather rise!
    this.jumpVel = isLayup ? 3.2 : isFadeaway ? 2.65 : 2.35;
    this.shotPoseTimer = RELEASE_S;
    if (isFadeaway) {
      // Athletic fade drift backward away from the hoop!
      this.crossoverBurstX = ((this.x - hoop.rimPos.x) / dist) * 4.4;
      this.crossoverBurstZ = ((this.z - hoop.rimPos.z) / dist) * 4.4;
      this.crossoverTimer = 0.28;
      this.crossing = 0;
    }
    if (timing === 'green') {
      this.splashTimer = 0.56;
      this.splashRing.position.set(this.x, this.floorY + 0.025, this.z);
      this.splashRing.visible = true;
      this.say(isRhythmCombo ? 'Green step-back' : isFadeaway ? 'Green fadeaway' : 'Green', 'good', 1.1);
    }

    const fwdX = Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    if (this.humanActor.getHandWorldPosition('right', _hand)) {
      _hand.set(_hand.x + fwdX * 0.05, _hand.y + 0.1, _hand.z + fwdZ * 0.05);
    } else {
      _hand.set(this.x + fwdX * 0.34, this.y + this.jumpY + (isLayup ? 2.18 : 2.08), this.z + fwdZ * 0.34);
    }
    const from: V3 = [half.out(_hand.x, _hand.z), half.side(_hand.x, _hand.z), _hand.y - hoop.rimPos.y];
    const drops = Math.random() < this.luckOf(timing, isLayup, deep, isFadeaway);
    const thrown = aimShot({ from, out, side, timing, late: err > 0, layup: isLayup, fadeaway: isFadeaway }, drops, Math.random);
    const kind = isLayup ? 'layup' : isFadeaway ? 'fadeaway' : 'jumper';
    this.letGoOfShot();
    this.puttingBack = isLayup && this.putbackTimer > 0;
    this.shoot({ ...thrown, kind, points: deep ? 2 : 1, timing, hold: 0 }, isFadeaway ? 'fadeaway' : isRhythmCombo ? 'stepback' : null);
  }

  /** The ball leaves the hand, if the rules say so. */
  private shoot(shot: HoopsShot, trick: Trick | null = null): void {
    const { game, match, rivalBot: bot, team } = this;
    if (!game || !match) return;
    this.trick = trick;
    game.shoot(match.side, shot);
    this.trick = null;
    // A team has seen it already
    if (!bot || team || game.phase !== 'air') return;
    const hoop = this.activeCourt!.hoops[0];
    const [rimX, rimZ] = [hoop.rimPos.x - this.x, hoop.rimPos.z - this.z];
    const [toX, toZ] = [bot.x - this.x, bot.z - this.z];
    bot.seesShot(shot.kind, shot.timing, shot.hold, Math.hypot(toX, toZ), rimX * toX + rimZ * toZ > 0, trick ? bot.expects(trick) : 0, Math.hypot(bot.x - hoop.rimPos.x, bot.z - hoop.rimPos.z));
  }

  /** From here on the ball flies by itself, after `hold` seconds in the hands of whoever dunks. */
  private launch(thrown: Throw, hold: number, kind: ShotKind): void {
    this.flight = new BallFlight(thrown);
    this.flights++;
    this.flightHold = hold;
    this.shotKind = kind;
    this.clankAt = -1;
    this.ballState = 'air';
    this.boardTiming = this.glide = null;
    this.inFront = false;
    const fate = foresee(thrown, this.half!);
    this.rebound = fate.inAt === null ? readRebound(thrown, fate.looseAt, this.half!) : null;
    if (this.rebound) {
      this.rebound.high += hold;
      this.rebound.low += hold;
    }
    this.ball.endTrail();
    this.ball.throwOver(0);
  }

  private startSlamDunk(hoop: BasketballHoop, isTurboDrive = false, isPutback = false): void {
    this.letGoOfShot();
    this.stamina = Math.max(0, this.stamina - DUNK.costs);
    const dist = Math.hypot(this.x - hoop.rimPos.x, this.z - hoop.rimPos.z);
    // Showtime windmills on turbo and takeover drives, otherwise one after the other
    const cycleIdx = this.dunkStyleCounter++;
    const showtime = (this.takeoverTimer > 0 || (isTurboDrive && dist >= 2.2)) && cycleIdx % 2 === 1;
    const rotation: DunkStyle[] = ['tomahawk', 'twohand', 'windmill'];
    const style = isPutback ? 'twohand' : showtime ? 'windmill' : rotation[cycleIdx % rotation.length];
    // Nobody stops one with nobody around, but a hand in the way can
    const crowd = Math.max(0, ...this.foes.map((other) => crowds(other, this, hoop.rimPos, other.stunned > 0)));
    const drops = Math.random() < dunkDrops(this.takeoverTimer > 0 ? crowd * 0.5 : crowd);
    const slam = drops ? SLAMMED : rimmed(this.halfOf(this.activeCourt!, hoop), Math.random);
    const run = new DunkRun(hoop, this.x, this.y, this.z, style, this.size, this.jumpY, slam);
    this.puttingBack = isPutback;
    this.beatsClock = false;
    this.lastShotWasGreen = false;
    this.shoot({ ...slam, kind: 'dunk', points: 1, timing: drops ? 'green' : 'late', hold: run.hold, style });
    if (this.ballState !== 'air') return;
    this.dunk = run;
    this.rivalBot?.learns('dunk');
  }

  private countBasket(points: number): void {
    this.streak++;
    const { shotKind, flight } = this;
    this.addTakeover(shotKind === 'dunk' ? 0.22 : points === 2 ? 0.28 : 0.22);
    const touched = flight?.touched ?? 0;
    const how =
      this.beatsClock
        ? 'At the buzzer'
        : this.puttingBack
        ? 'Putback'
        : shotKind === 'dunk'
        ? 'Dunk'
        : shotKind === 'fadeaway'
        ? 'Fadeaway'
        : shotKind === 'layup'
        ? 'Layup'
        : touched & TOUCH.board
        ? 'Off the glass'
        : touched & TOUCH.rim
        ? 'It rolls in'
        : this.streak >= 3
        ? `${this.streak} in a row`
        : 'Swish';
    this.say(`${how} +${points}`, points === 2 || this.streak >= 3 ? 'great' : 'good', 1.85);
  }

  // Every frame

  /**
   * How fast time goes: slower for a moment while the shot that may end the game is about to get to the rim. Whether it
   * drops is seen only then. Two phones have to keep the same time, so never against a friend.
   */
  private easeTempo(dt: number): number {
    const { game, match } = this;
    const last = game !== null && match !== null && this.unlink === null && game.decides && game.toRim < SLOW_S && game.toRim > -0.05;
    this.tempo += ((last ? SLOW : 1) - this.tempo) * (1 - Math.exp(-14 * dt));
    if (this.tempo > 0.995) this.tempo = 1;
    return this.tempo;
  }

  public update(
    elapsed: number,
    given: OnFootInputs,
    collider: SpatialColliderGrid,
    carX: number,
    carZ: number
  ): HoopsHudState {
    const dt = elapsed * this.easeTempo(elapsed);
    this.runTimers(dt);
    this.frameS = dt;
    if (!this.active) {
      this.hideRings();
      return this.fillHud();
    }
    this.rival?.follow?.();
    this.team?.goAlong(dt);
    this.readMail();
    this.game?.update(dt);
    const { game } = this;
    if (game && this.match) {
      const { seenBall } = game;
      const { team } = this;
      this.ballState = seenBall === null || team?.holder === null ? 'air' : team?.passing ? 'passed' : seenBall !== this.match.side ? 'theirs' : team && team.holder !== 'me' ? 'mates' : 'mine';
      if (team) this.rival = team.rival;
    }
    // Nobody moves during a check, or while the other player is not there
    const still = game?.still ?? false;
    this.celebrate(dt, given);
    // Whoever celebrates stands where they are
    const inputs = still || this.party ? NO_INPUT : given;

    if (this.dunk) this.flyToRim(dt);
    else this.play(dt, inputs, still, collider, carX, carZ);

    if (this.activeCourt && !this.suppressBasketball) {
      this.faceHoop(dt, this.getAttackHoop(this.activeCourt));
      this.updateRival(dt, this.getAttackHoop(this.activeCourt));
      this.showRings();
      this.showRebound();
    } else this.hideRings();
    return this.fillHud();
  }

  /** Puts the ball where it is now. Call once friends have moved as well, since it may be in their hands. */
  public placeBall(dt: number): void {
    if (!this.active || !this.activeCourt || this.suppressBasketball) return;
    this.root.updateMatrixWorld(true);
    this.moveBall(this.game?.waiting ? 0 : dt * this.tempo, this.getAttackHoop(this.activeCourt));
  }

  private runTimers(dt: number): void {
    const less = (time: number) => Math.max(0, time - dt);
    if (this.calloutTimer > 0) {
      this.calloutTimer = less(this.calloutTimer);
      if (this.calloutTimer === 0) this.callout = '';
    }
    if (this.meterFeedbackTimer > 0) {
      this.meterFeedbackTimer = less(this.meterFeedbackTimer);
      if (this.meterFeedbackTimer === 0) {
        this.meterFeedback = '';
        this.meterFeedbackLabel = '';
      }
    }
    if (this.splashTimer > 0) {
      this.splashTimer = less(this.splashTimer);
      const u = 1 - this.splashTimer / 0.56;
      this.splashRing.scale.set(0.7 + u * 2.3, 1, 0.7 + u * 2.3);
      this.splashRing.material.opacity = Math.max(0, (1 - u) * 0.9);
      if (this.splashTimer === 0) this.splashRing.visible = false;
    }
    this.crossoverTimer = less(this.crossoverTimer);
    this.crossPoseTimer = less(this.crossPoseTimer);
    this.crossoverCooldown = less(this.crossoverCooldown);
    this.stepBackWindowTimer = less(this.stepBackWindowTimer);
    this.stepBackAnimTimer = less(this.stepBackAnimTimer);
    this.stepBackFaceTimer = less(this.stepBackFaceTimer);
    this.stealAnimTimer = less(this.stealAnimTimer);
    this.stealCooldown = less(this.stealCooldown);
    this.reachPenaltyTimer = less(this.reachPenaltyTimer);
    this.landingTimer = less(this.landingTimer);
    this.shakenTimer = less(this.shakenTimer);
    this.shakeProof = less(this.shakeProof);
    this.blockPoseTimer = less(this.blockPoseTimer);
    this.dunkCameraKick = less(this.dunkCameraKick);
    this.boardKick = less(this.boardKick);
    this.snatchTimer = less(this.snatchTimer);
    this.putbackTimer = less(this.putbackTimer);
    this.spunTimer = less(this.spunTimer);
    this.shotPoseTimer = less(this.shotPoseTimer);
    this.fakeTimer = less(this.fakeTimer);
    this.rivalRises = less(this.rivalRises);
    if (this.takeoverTimer > 0) {
      this.takeoverTimer = less(this.takeoverTimer);
      this.takeover = this.takeoverTimer / TAKEOVER_S;
    }
  }

  /** The flight of a slam dunk, from takeoff to landing. The controls have to wait. */
  private flyToRim(dt: number): void {
    const run = this.dunk!;
    const slam = run.advance(this.game?.waiting ? 0 : dt);
    this.x = run.x;
    this.z = run.z;
    this.jumpY = run.jump;
    this.turnTo(run.heading, 20, dt);
    // Comes down where the jump ends, without sliding on
    this.velX = this.velZ = 0;
    this.rig.leftArmPivot.rotation.x = this.rig.rightArmPivot.rotation.x = -2.7;
    this.root.position.set(this.x, this.y + this.jumpY, this.z);
    this.root.rotation.y = -this.heading;
    this.humanActor.update({ dt, anim: 'idle', sportsPose: 'dunk', posePhase: run.phase, dunkStyle: run.style });
    if (slam && !this.game?.blocked) {
      // One that comes off the ring is heard on the way
      if (run.slam !== SLAMMED) this.say('Off the rim', 'bad', 1.2);
      else {
        this.dunkCameraKick = 0.28;
        this.audio.playRimClank();
      }
    }
    if (run.done) {
      this.dunk = null;
      this.jumpVel = 0;
    }
  }

  private turnTo(heading: number, rate: number, dt: number): void {
    this.heading = this.turning.next(this.heading, heading, rate, dt);
  }

  private play(
    dt: number,
    inputs: OnFootInputs,
    still: boolean,
    collider: SpatialColliderGrid,
    carX: number,
    carZ: number
  ): void {
    const specialPressed = Boolean(inputs.special) && !this.prevSpecialInput;
    const jumpBlockPressed = Boolean(inputs.jumpBlock) && !this.prevJumpBlockInput;
    this.prevSpecialInput = Boolean(inputs.special);
    this.prevJumpBlockInput = Boolean(inputs.jumpBlock);
    const passPressed = Boolean(inputs.pass) && !this.prevPassInput;
    this.prevPassInput = Boolean(inputs.pass);
    const { defending, team } = this;

    if (this.activeCourt && !this.suppressBasketball) {
      const hoop = this.getAttackHoop(this.activeCourt);
      this.fightForBoard(dt, inputs.sprint);
      const { boards } = this;
      this.defensiveClamp = (defending && !boards && inputs.sprint) || this.boxing;
      this.makeMoves(dt, inputs, specialPressed, hoop, boards ? 'spin' : defending ? 'reach' : this.ballState === 'mine' && !this.charging ? 'move' : null);
      if (passPressed && team) {
        // Also out of a jump shot, as long as the ball has not left the hands
        if (this.ballState === 'mine' && !this.dunk) {
          this.letGoOfShot();
          this.noteSelf();
          if (team.follows) {
            this.match!.crew!.send({ type: 'pass', to: team.seatOf(team.target) });
            this.stealAnimTimer = REACH_S;
          } else team.passFromMe();
        } else if (this.ballState === 'mates') {
          if (team.follows) this.match!.crew!.send({ type: 'call' });
          else team.call();
          this.say('Over here!', 'plain', 0.7);
        }
      }
      this.moveOnCourt(dt, inputs, still, hoop, defending && !boards);
    } else {
      this.defensiveClamp = false;
      this.walk(dt, inputs);
    }
    this.keepApart(collider, carX, carZ);

    // Surface height (height-aware so ramps & elevated bridges work cleanly without affecting ground walkers below)
    const groundY = this.getWalkSurfaceY(this.x, this.z, this.y);
    this.y += (groundY - this.y) * Math.min(1, dt * 14);

    // Jump physics (smoothly paused during controlled jump-shot gather/rise while charging)
    if (!this.charging && (this.jumpY > 0 || this.jumpVel !== 0)) {
      this.jumpY += this.jumpVel * dt;
      this.jumpVel -= 14.5 * dt;
      if (this.jumpY <= 0) {
        this.jumpY = 0;
        this.jumpVel = 0;
        if (this.defending) this.landingTimer = LANDING_S;
      }
    }
    if (this.game?.phase === 'over' && this.game.shooter === this.match!.side && this.partied && !this.party) {
      // The winner throws up both arms and hops
      this.blockPoseTimer = 0.1;
      if (this.jumpY === 0) this.jumpVel = CHEER_HOP;
    }

    this.lookForCourt();
    this.dressForPlace();
    this.shootAndJump(dt, inputs, jumpBlockPressed);

    this.root.position.set(this.x, this.y + this.jumpY, this.z);
    this.humanActor.heightOffFloor = this.jumpY;
    this.root.rotation.y = -this.heading - this.spinTurn;
    this.animate(dt);
  }

  /** The button for moves. One that is pressed a moment before the last move is over comes right after it. */
  private makeMoves(dt: number, inputs: OnFootInputs, pressed: boolean, hoop: BasketballHoop, what: 'move' | 'reach' | 'spin' | null): void {
    const { early } = this;
    if (pressed && what) this.early = { what, back: inputs.backward, right: headingFor(inputs).right, left: EARLY_S };
    else if (early && early.what !== 'jump' && (early.what !== what || (early.left -= dt) <= 0)) this.early = null;
    const now = this.early;
    if (!now || now.what === 'jump') return;
    if (now.what === 'spin' ? this.crossoverCooldown > 0 : now.what === 'reach' ? this.stealCooldown > 0 : this.crossoverCooldown > 0) return;
    this.early = null;
    if (now.what === 'spin') this.spinPast(hoop, now.right);
    else if (now.what === 'reach') this.reachIn();
    else this.shakeDefender(hoop, now.back, now.right);
  }

  /** How far around the body has come in a spin past somebody. */
  private get spinTurn(): number {
    const done = (SPUN_S - this.spunTimer) / (SPIN_S * 1.25);
    return this.spunTimer > 0 && done < 1 ? this.spinWay * Math.PI * 2 * done * done * (3 - 2 * done) : 0;
  }

  /** Q on defense: a swipe at the ball. */
  private reachIn(): void {
    if (this.stealCooldown > 0 || (this.ballState !== 'theirs' && this.ballState !== 'passed')) return;
    this.stealAnimTimer = REACH_S;
    if (this.ballState === 'passed') {
      // Hands into the passing lane
      this.blockPoseTimer = Math.max(this.blockPoseTimer, REACH_S);
      this.stealCooldown = 0.7;
      return;
    }
    this.stealCooldown = 0.85;
    this.stamina = Math.max(0, this.stamina - 0.14);
    if (this.stealOpen) this.asMe(() => this.game!.steal(this.match!.side));
    else this.missReach();
  }

  /** So that a team knows who it was. */
  private asMe(what: () => void): void {
    if (this.team) this.team.try(what);
    else what();
  }

  /**
   * Q with the ball: a crossover to the side they steer to, or a step-back with "back" held. Either can send the
   * defender the wrong way. With the ball in that hand already it is a hesitation, and past them on the same side.
   */
  private shakeDefender(hoop: BasketballHoop, stepBack: boolean, right: number): void {
    if (this.crossoverCooldown > 0 || this.stamina <= 0.08) return;
    const before = this.dribbleHand;
    this.dribbleHand = !stepBack && Math.abs(right) > 0.38 ? (right > 0 ? 1 : -1) : before === 1 ? -1 : 1;
    const stays = this.dribbleHand === before;
    this.crossing = stepBack ? STEPBACK_MPS : CROSS_MPS;
    this.crossoverTimer = CROSS_S;
    if (stepBack) {
      this.stepBackAnimTimer = STEPBACK_S;
      this.stepBackFaceTimer = 0.72;
      this.crossoverCooldown = 0.62;
      this.stepBackWindowTimer = 0.72;
      this.stamina = Math.max(0, this.stamina - 0.15);
      const awayX = this.x - hoop.rimPos.x;
      const awayZ = this.z - hoop.rimPos.z;
      const dAway = Math.hypot(awayX, awayZ) || 1;
      this.crossoverBurstX = (awayX / dAway) * STEPBACK_MPS;
      this.crossoverBurstZ = (awayZ / dAway) * STEPBACK_MPS;
    } else {
      this.crossPoseTimer = stays ? 0 : CROSS_POSE_S;
      this.stepBackAnimTimer = 0;
      this.crossoverCooldown = 0.58;
      this.stamina = Math.max(0, this.stamina - 0.14);
      // To the side of the hand the ball goes to, as seen by the camera
      this.crossoverBurstX = -this.courtCamAnchorDirZ * this.dribbleHand * CROSS_MPS;
      this.crossoverBurstZ = this.courtCamAnchorDirX * this.dribbleHand * CROSS_MPS;
    }
    this.audio.playDribble();
    const { rival, rivalBot } = this;
    this.game?.show(stepBack ? 'stepback' : 'cross');
    const away = rival ? Math.hypot(this.x - rival.x, this.z - rival.z) : 9;
    const trick = stepBack ? 'stepback' : 'cross';
    const known = rivalBot && away < 2.7 ? rivalBot.expects(trick) : 0;
    if (rivalBot?.bites(away, trick)) {
      this.addTakeover(0.18);
      this.say(stepBack ? 'Wide open' : 'Ankle breaker', 'great', 1.2);
    } else if (known > 0.55) {
      this.say(`${this.team?.nameOf(rivalBot!) ?? this.match!.opponent.name} knows that one`, 'bad', 1);
    } else {
      this.say(stepBack ? 'Step-back' : stays ? 'Hesitation' : 'Crossover', 'plain', 0.8);
    }
  }

  /** During a check: over to where they start, there a moment before the ball is live. */
  private runToPlace(dt: number): void {
    const { place, game } = this;
    this.stamina = Math.min(1, this.stamina + dt * 0.34);
    const [toX, toZ] = place ? [place.x - this.x, place.z - this.z] : [0, 0];
    const far = Math.hypot(toX, toZ);
    this.wantedSpeed = place && !game!.waiting ? paceTo(far, game!.wait) : 0;
    const speed = this.wantedSpeed / Math.max(0.01, far);
    const blend = 1 - Math.exp(-16 * dt);
    let [wantX, wantZ] = [toX * speed, toZ * speed];
    if (far > 1.2 && this.rival) {
      // Around whoever stands on the way there already
      const [aheadX, aheadZ] = [toX / far, toZ / far];
      const others = this.team?.bots ?? [this.rival];
      const past = others.map((other) => this.sidestep(other, aheadX, aheadZ)).find((step) => step !== 0) ?? 0;
      wantX -= aheadZ * past * 1.4;
      wantZ += aheadX * past * 1.4;
    }
    this.velX = game!.waiting ? 0 : this.velX + (wantX - this.velX) * blend;
    this.velZ = game!.waiting ? 0 : this.velZ + (wantZ - this.velZ) * blend;
    this.x += this.velX * dt;
    this.z += this.velZ * dt;
    this.speed = Math.hypot(this.velX, this.velZ);
    if (place) this.turnTo(far > 1.1 && this.speed > 1.5 ? Math.atan2(toX, -toZ) : place.heading, 11, dt);
  }

  private moveOnCourt(dt: number, inputs: OnFootInputs, still: boolean, hoop: BasketballHoop, defending: boolean): void {
    if (still) return this.runToPlace(dt);
    const { rival } = this;
    const { ahead: inFwd, right: inRight } = headingFor(inputs);
    const camFwdX = this.courtCamAnchorDirX;
    const camFwdZ = this.courtCamAnchorDirZ;
    let moveX = camFwdX * inFwd - camFwdZ * inRight;
    let moveZ = camFwdZ * inFwd + camFwdX * inRight;
    const mLen = Math.hypot(moveX, moveZ);
    const pace = Math.min(1, mLen / FULL_PUSH);
    if (mLen > 0.01) {
      moveX /= mLen;
      moveZ /= mLen;
    }
    if (this.ballState === 'mine') this.team?.aimPass(moveX, moveZ);

    // Turbo drains and recovers
    const turboWanted = inputs.sprint && !defending && !this.boxing && mLen > 0.05 && this.stamina > 0.04;
    if (turboWanted) {
      this.stamina = Math.max(0, this.stamina - dt * (this.takeoverTimer > 0 ? 0.14 : 0.26));
    } else {
      this.stamina = Math.min(1, this.stamina + dt * 0.34);
    }

    const takeoverSpeedMult = this.takeoverTimer > 0 ? 1.12 : 1.0;
    let maxSpeed = defending
      ? this.defensiveClamp
        ? 5.6
        : 6.4
      : turboWanted
      ? 7.8 * takeoverSpeedMult
      : 5.3 * takeoverSpeedMult;
    // Whoever shoots has to come down first, so the defense gets to the rebound sooner
    if (this.shotPoseTimer > 0 && !this.lastReleaseWasLayup) maxSpeed *= this.jumpY > 0.05 ? 0.2 : 0.5;
    if (this.boxing) maxSpeed = 4.4;
    if (this.boxedOut) maxSpeed *= SEALED + 0.12;
    if (this.charging) maxSpeed *= 0.22;
    const [rimX, rimZ] = [hoop.rimPos.x - this.x, hoop.rimPos.z - this.z];
    const toRim = Math.hypot(rimX, rimZ);
    if (rival && !defending && this.bumpsInto(rival, moveX, moveZ)) maxSpeed *= 0.45;
    if (this.reachPenaltyTimer > 0) maxSpeed *= 0.4;
    if (this.landingTimer > 0) maxSpeed *= 0.45;
    if (this.shakenTimer > 0) maxSpeed *= 0.55;

    maxSpeed *= pace;
    this.wantedSpeed = mLen > 0.05 ? maxSpeed : 0;

    let targetVx = moveX * maxSpeed;
    let targetVz = moveZ * maxSpeed;
    const crosses = this.crossing > 0 && this.crossoverTimer > 0;
    if (crosses) {
      // Quick at first and then into whatever comes next. The stick only says the rest
      const share = Math.min(1, (this.crossoverTimer / CROSS_S) * 1.7);
      const [sideX, sideZ] = [this.crossoverBurstX / this.crossing, this.crossoverBurstZ / this.crossing];
      const steered = targetVx * sideX + targetVz * sideZ;
      const more = Math.max(steered, this.crossing * share) - steered;
      targetVx += sideX * more;
      targetVz += sideZ * more;
    } else if (this.crossoverTimer > 0) {
      targetVx += this.crossoverBurstX;
      targetVz += this.crossoverBurstZ;
    }
    if (this.isChargingLayup) {
      // A layup glides on toward the basket, and from behind it around to the front
      const { half } = this;
      const [out, side] = [half!.out(this.x, this.z), half!.side(this.x, this.z)];
      const around = out < 0.4;
      const [goX, goZ] = around ? [half!.x(0.75, side * 0.5) - this.x, half!.z(0.75, side * 0.5) - this.z] : [rimX, rimZ];
      const far = Math.hypot(goX, goZ);
      const speed = around ? Math.min(4.2, far * 8) : toRim > 0.9 ? 2.8 : 0;
      const [aheadX, aheadZ] = [goX / Math.max(0.01, far), goZ / Math.max(0.01, far)];
      targetVx += aheadX * speed;
      targetVz += aheadZ * speed;
      // With somebody in the way, a step to the side they leave open
      const past = rival && rival.stunned <= 0 ? this.sidestep(rival, aheadX, aheadZ) : 0;
      targetVx += -aheadZ * past;
      targetVz += aheadX * past;
    }
    const over = Math.hypot(targetVx, targetVz) / (crosses ? Math.max(CROSS_MOST, maxSpeed) : FASTEST);
    if (over > 1) {
      targetVx /= over;
      targetVz /= over;
    }

    // Lock-in defense: holding Shift shades & locks you onto the ball-handler's hip between them and the hoop
    // Nobody can slide along in the air, so whoever jumps too early is out of the way
    const airborne = this.jumpY > 0.12 && !this.charging && !this.glide && this.crossoverTimer <= 0;
    if (this.defensiveClamp && !airborne && this.shakenTimer <= 0 && rival && (this.ballState === 'theirs' || this.ballState === 'passed')) {
      const toRimX = hoop.rimPos.x - rival.x;
      const toRimZ = hoop.rimPos.z - rival.z;
      const dRim = Math.hypot(toRimX, toRimZ) || 1;
      const guardDist = rival.rising ? 1.2 : 1.35;
      const idealX = rival.x + (toRimX / dRim) * Math.min(guardDist, dRim * 0.55);
      const idealZ = rival.z + (toRimZ / dRim) * Math.min(guardDist, dRim * 0.55);
      const toIdealX = idealX - this.x;
      const toIdealZ = idealZ - this.z;
      const dIdeal = Math.hypot(toIdealX, toIdealZ);
      if (dIdeal > 0.12 && dIdeal < 5.5) {
        const pullSpd = Math.min(7.2, dIdeal * 7.5);
        const assistWeight = mLen > 0.05 ? 0.58 : 0.92;
        targetVx = targetVx * (1 - assistWeight * 0.5) + (toIdealX / dIdeal) * pullSpd * assistWeight;
        targetVz = targetVz * (1 - assistWeight * 0.5) + (toIdealZ / dIdeal) * pullSpd * assistWeight;
      }
    }

    // Boxing out: down low between the other one and the ball, then over to where it comes down with them on the back
    if (this.boxing && rival) {
      const goal = this.boardGoal(hoop);
      const [gx, gz] = [goal.x - rival.x, goal.z - rival.z];
      const far = Math.hypot(gx, gz) || 1;
      const ahead = this.sealing && this.game?.loose ? Math.min(far, 1.25) : Math.min(1, far * 0.8);
      const [toX, toZ] = [rival.x + (gx / far) * ahead - this.x, rival.z + (gz / far) * ahead - this.z];
      const off = Math.hypot(toX, toZ);
      const pull = (Math.min(5.4, off * 7) / Math.max(0.05, off)) * (mLen > 0.05 ? 0.6 : 0.95);
      targetVx = targetVx * 0.5 + toX * pull;
      targetVz = targetVz * 0.5 + toZ * pull;
    }
    // In the air for a rebound, the jump carries them to it
    if (this.glide && this.jumpY > 0) {
      targetVx = this.glide.x + targetVx * 0.15;
      targetVz = this.glide.z + targetVz * 0.15;
    }

    // Smooth footwork inertia (snappy first-step launch + athletic deceleration instead of instant digital steps!)
    const hasMove = mLen > 0.05 || this.crossoverTimer > 0 || this.defensiveClamp;
    const accelRate = airborne ? 2.2 : this.crossoverTimer > 0 ? 24.0 : hasMove ? 18.5 : 13.5;
    const vLerp = Math.min(1, dt * accelRate);
    // Turning back at full speed takes a step or two
    const [moreX, moreZ] = [(targetVx - this.velX) * vLerp, (targetVz - this.velZ) * vLerp];
    const grip = footing(moreX, moreZ, crosses ? CROSS_MPS2 : this.crossoverTimer > 0 ? BURST_MPS2 : LEGS_MPS2, dt);
    this.velX += moreX * grip;
    this.velZ += moreZ * grip;
    this.x += this.velX * dt;
    this.z += this.velZ * dt;
    this.speed = Math.hypot(this.velX, this.velZ);

    if (defending && rival) {
      // Face the ball-handler squarely in a defensive stance
      const defAngle = Math.atan2(rival.x - this.x, -(rival.z - this.z));
      this.turnTo(defAngle, 14, dt);
    } else if (this.boards) {
      // Eyes on the ball
      const { at } = this.ball;
      const angle = Math.atan2(at.x - this.x, -(at.z - this.z));
      if (Math.hypot(at.x - this.x, at.z - this.z) > 0.3) this.turnTo(angle, 12, dt);
    } else if (this.charging || this.stepBackFaceTimer > 0) {
      const aimAngle = Math.atan2(hoop.rimPos.x - this.x, -(hoop.rimPos.z - this.z));
      this.turnTo(aimAngle, 13, dt);
    } else if (mLen > 0.05) {
      const moveHeading = Math.atan2(moveX, -moveZ);
      this.turnTo(moveHeading, 11, dt);
    } else {
      const aimAngle = Math.atan2(hoop.rimPos.x - this.x, -(hoop.rimPos.z - this.z));
      this.turnTo(aimAngle, 4.5, dt);
    }
  }

  /** How fast to step to the right of the way ahead, or less than 0 to the left, to get past somebody who is on it (m/s). */
  private sidestep(rival: Rival, aheadX: number, aheadZ: number): number {
    const [toX, toZ] = [rival.x - this.x, rival.z - this.z];
    const away = Math.hypot(toX, toZ);
    if (away > 1.5 || aheadX * toX + aheadZ * toZ < 0.35 * away) return 0;
    const right = aheadX * toZ - aheadZ * toX;
    return (right > 0 ? -1 : 1) * EURO_STEP;
  }

  /** A defender who got in front in time stops a run at the basket. */
  private bumpsInto(rival: Rival, moveX: number, moveZ: number): boolean {
    if (this.ballState !== 'mine' || rival.stunned > 0) return false;
    const [toX, toZ] = [rival.x - this.x, rival.z - this.z];
    const away = Math.hypot(toX, toZ);
    return away < 1.2 && moveX * toX + moveZ * toZ > 0.5 * away;
  }

  /** Walking with a gun: forward, back and aside of where the player looks. Only while aiming does the body face that way too. */
  private walkArmed(dt: number, inputs: OnFootInputs, { heading, aims, pace, sprints }: Armed): void {
    const { ahead, right } = headingFor(inputs);
    const push = Math.hypot(ahead, right);
    const far = Math.min(1, inputs.stick ? push / FULL_PUSH : push);
    const most = far * pace * (sprints && inputs.sprint ? 7.8 : 4.9);
    const [fx, fz] = [Math.sin(heading), -Math.cos(heading)];
    const [a, r] = push > 0 ? [(ahead / push) * most, (right / push) * most] : [0, 0];
    const share = 1 - Math.exp(-11 * dt);
    this.velX += (fx * a - fz * r - this.velX) * share;
    this.velZ += (fz * a + fx * r - this.velZ) * share;
    this.x += this.velX * dt;
    this.z += this.velZ * dt;
    this.speed = Math.hypot(this.velX, this.velZ);
    if (aims) this.heading += angleTo(this.heading, heading) * (1 - Math.exp(-24 * dt));
    else if (push > 0) this.heading += angleTo(this.heading, heading + Math.atan2(right, ahead)) * (1 - Math.exp(-12 * dt));
  }

  /** Standard third-person neighborhood walking, everywhere but in a game. */
  private walk(dt: number, inputs: OnFootInputs): void {
    if (this.armed) return this.walkArmed(dt, inputs, this.armed);
    const turnRate = 2.7;
    const { stick } = inputs;
    let turn = (inputs.right ? 1 : 0) - (inputs.left ? 1 : 0);
    let moveDir = (inputs.forward ? 1 : 0) - (inputs.backward ? 0.72 : 0);
    if (stick) {
      // Off to where the thumb points, around the corner on the way. Only straight back is walking backward
      const push = Math.hypot(stick.x, stick.y);
      const back = stick.y < -0.72 * push;
      moveDir = Math.min(1, push / FULL_PUSH) * (back ? -0.72 : 0.7 + 0.3 * Math.max(0, stick.y / push));
      turn = THREE.MathUtils.clamp(stick.x * 1.25, -1, 1);
    }
    this.heading += turn * turnRate * dt;

    const maxSpeed = inputs.sprint ? 7.8 : 4.9;
    const targetSpeed = moveDir * maxSpeed;
    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 11);

    const fwdX = Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    this.x += fwdX * this.speed * dt;
    this.z += fwdZ * this.speed * dt;
  }

  /** Out of walls, fences, the own car, the other player, and in a game inside the lines. */
  private keepApart(collider: SpatialColliderGrid, carX: number, carZ: number): void {
    const hit = collider.resolveCircle(this.x, this.z, 0.42, this.y);
    if (hit.hit) {
      this.x = hit.x;
      this.z = hit.z;
    }

    // Someone put somewhere else has not come from the last spot
    const near = Math.hypot(this.x - this.keptX, this.z - this.keptZ) < 3;
    const end = holdInside(this.x, this.z, near ? this.keptX : this.x, near ? this.keptZ : this.z, 0.42);
    if (end) {
      this.x = end.x;
      this.z = end.z;
    }
    this.keptX = this.x;
    this.keptZ = this.z;

    // Elevated walkway guardrail containment (e.g. Wonderland Pedestrian Skybridge glass walls)
    if (this.constrainWalkPosition) {
      const clamped = this.constrainWalkPosition(this.x, this.z, this.y);
      if (clamped) {
        this.x = clamped.x;
        this.z = clamped.z;
      }
    }

    // Gentle collision against your own parked car
    const dCarX = this.x - carX;
    const dCarZ = this.z - carZ;
    const dCar = Math.hypot(dCarX, dCarZ);
    if (dCar < 1.95 && dCar > 0.01) {
      const push = 1.95 - dCar;
      this.x += (dCarX / dCar) * push;
      this.z += (dCarZ / dCar) * push;
    }

    const { rival, half, team } = this;
    // Nor does a friend whose device has gone quiet push anybody away
    if (!rival || !half || this.game?.waiting) return;
    // Never deeper into each other, but out of it step by step instead of in one jump
    let most = (Math.hypot(this.velX, this.velZ) + APART_MPS) * this.frameS;
    for (const other of team?.bots ?? [rival]) most -= this.keepOff(other, most);
    half.keepIn(this);
  }

  /** Two bodies never share a place. Moves the player at most this far, and returns how far it was. */
  private keepOff(rival: Rival, most: number): number {
    const bot = rival instanceof HoopsBot ? rival : null;
    const [nx, nz] = [rival.x - this.x, rival.z - this.z];
    const apart = Math.hypot(nx, nz);
    if (apart < 0.001 || apart > BODY_M) return 0;
    // Shoulder past shoulder in a spin
    const push = Math.min(most, BODY_M * (this.spunTimer > SPUN_S - SPIN_S ? 0.7 : 1) - apart) / apart;
    if (push <= 0) return 0;
    const share = this.givesWay(rival, bot, nx, nz);
    this.x -= nx * push * share;
    this.z -= nz * push * share;
    if (bot) {
      bot.x += nx * push * (1 - share);
      bot.z += nz * push * (1 - share);
    }
    return push * share * apart;
  }

  /**
   * How much of the way out of each other is the player's. A friend stands where their own device says. The bot gives
   * way too, more so when the player stands firm.
   */
  private givesWay(rival: Rival, bot: HoopsBot | null, nx: number, nz: number): number {
    const faces = rival === this.rival;
    // Nobody is shoved out of a celebration
    if (this.party && bot) return 0;
    if (this.game?.still && bot) return 0.4;
    if (!bot || this.bumpsInto(rival, nx, nz) || (faces && this.boxedOut && this.spunTimer <= 0)) return 1;
    if (bot.strong) return 0.75;
    if ((faces && this.sealing) || (this.defensiveClamp && this.ballState === 'theirs')) return 0.15;
    return bot.boxing ? 0.85 : 0.5;
  }

  private shootAndJump(dt: number, inputs: OnFootInputs, jumpBlockPressed: boolean): void {
    const shootJustPressed = inputs.shoot && !this.prevShootInput;
    const shootJustReleased = !inputs.shoot && this.prevShootInput;
    this.prevShootInput = inputs.shoot;
    const onCourt = Boolean(this.activeCourt) && !this.suppressBasketball;

    if (onCourt && this.ballState === 'air') this.reachForBall();
    // The pass is on its way to them, and they go up with it as soon as they have it
    const { team, early } = this;
    if (shootJustPressed && team?.passing && team.holder === 'me') {
      this.shootsOnCatch = true;
      return;
    }
    const catches = this.shootsOnCatch && this.ballState === 'mine' && inputs.shoot;
    if (this.ballState !== 'passed' || !inputs.shoot) this.shootsOnCatch = false;
    if (early?.what === 'jump' && (early.left -= dt) <= 0) this.early = null;
    const jumps = jumpBlockPressed || shootJustPressed || (this.early?.what === 'jump' && this.jumpY <= 0.05);
    if (onCourt && this.ballState === 'mine') {
      this.playWithBall(dt, inputs, shootJustPressed || catches, shootJustReleased, jumpBlockPressed);
    } else if (!this.suppressBasketball && jumps) {
      // Still on the way down from the last one: again as soon as they have landed
      this.early = onCourt && this.jumpY > 0.05 && this.jumpVel < 0 ? { what: 'jump', back: false, right: 0, left: EARLY_S } : null;
      if (this.jumpY <= 0.05 && this.boards) this.jumpForBoard(inputs.lag ?? 0);
      else if (this.jumpY <= 0.05) {
        // Athletic vertical leap (~1.22m apex: reaches rim & high jump-shot releases!)
        this.jumpVel = onCourt ? 5.95 : 4.8;
        if (onCourt) this.blockPoseTimer = 0.58;
      } else if (onCourt) {
        this.blockPoseTimer = Math.max(this.blockPoseTimer, 0.35);
      }
    }
  }

  /** Hands up in the air: blocks the other player's shot, or takes the rebound out of the air. Low balls just need to be near. */
  private reachForBall(): void {
    const { flight, game, match, ball } = this;
    if (!flight || flight.scored || !game || !match) return;
    const near = Math.hypot(ball.at.x - this.x, ball.at.z - this.z);
    // A dunk comes down to the hands that wait for it
    const low = ball.at.y <= this.y + this.jumpY * 0.75 + (this.inDunkersHands ? 3 : 2.35);
    const handsUp = (this.blockPoseTimer > 0 || this.jumpY > 0.25) && low;
    const { side } = match;
    if (game.loose) {
      if (canTake(near, ball.at.y - this.floorY, this.jumpY, this.boardTiming)) {
        this.asMe(() => game.grab(side, edgeOf(near, this.boardTiming, this.inFront)));
      }
    } else if (handsUp && game.shooter !== side && near < BLOCK_REACH_M && flight.t < 0.95 && this.triedToBlock !== this.flights) {
      this.triedToBlock = this.flights;
      if (Math.random() < this.blockChance()) this.asMe(() => game.block(side, this.inDunkersHands ? game.flightT : this.flightHold + flight.t));
    }
  }

  /** Being close helps, and so does being near the top of the jump. */
  private blockChance(): number {
    // In a team it may be somebody else's shot
    const rival = this.team && this.team.shooter !== 'me' ? this.team.shooter : this.rival!;
    const close = THREE.MathUtils.clamp(1 - (Math.hypot(rival.x - this.x, rival.z - this.z) - 0.8) / 0.9, 0, 1);
    const timed = THREE.MathUtils.clamp(1.2 - Math.abs(this.jumpVel) / 5, 0.3, 1);
    return (this.shotKind === 'dunk' ? 0.8 : this.shotKind === 'layup' ? 0.55 : 0.42) * close * timed;
  }

  /** How fast the shot meter fills. */
  private get meterRate(): number {
    return this.isChargingLayup ? 1.36 : 1.08;
  }

  private playWithBall(
    dt: number,
    inputs: OnFootInputs,
    shootJustPressed: boolean,
    shootJustReleased: boolean,
    jumpBlockPressed: boolean
  ): void {
    const { game, match } = this;
    const { lag = 0 } = inputs;
    const hoop = this.getAttackHoop(this.activeCourt!);
    const distRim = Math.hypot(this.x - hoop.rimPos.x, this.z - hoop.rimPos.z);
    if (game && match) {
      if (game.mustClear && this.isDeep(hoop)) game.takeBack(match.side);
      if (!game.canShoot) {
        this.letGoOfShot();
        if ((shootJustPressed || jumpBlockPressed) && game.mustClear) this.say('Take it back first', 'bad', 1.2);
        return;
      }
    }
    const isLayup = distRim < LAYUP_M || (distRim < 3.65 && (inputs.sprint || this.speed > 2.2));
    const isFadeaway = !isLayup && inputs.backward && distRim >= 3.2;

    if (shootJustPressed) {
      if (this.putbackTimer > 0 && distRim < PUTBACK_M && this.canPutBack()) return this.startSlamDunk(hoop, false, true);
      if (this.canDunk(hoop, distRim)) return this.startSlamDunk(hoop, inputs.sprint);
      this.charging = true;
      this.chargeTime = 0;
      this.airY = this.jumpY;
      this.airVel = this.jumpVel;
      this.isChargingLayup = isLayup || (this.putbackTimer > 0 && distRim < PUTBACK_M);
      this.isChargingFadeaway = isFadeaway && !this.isChargingLayup;
      // From the moment of the press, which may be late in this frame
      this.shotMeter = (lag - dt) * this.meterRate;
      this.meterFeedbackTimer = 0;
      this.meterFeedback = '';
      game?.show('rise');
    }
    if (this.charging) {
      this.chargeTime += dt;
      this.shotMeter += dt * this.meterRate;
      // And only up to the moment of letting go
      if (shootJustReleased) this.shotMeter = Math.max(0, this.shotMeter - lag * this.meterRate);
      // Jump-shot gather & rise: the player smoothly rises toward the jump apex as the meter enters the green zone
      const riseProgress = THREE.MathUtils.clamp((this.shotMeter - 0.16) / 0.58, 0, 1);
      const risePeak = this.isChargingLayup ? 0.52 : this.isChargingFadeaway ? 0.44 : 0.38;
      this.airVel -= 14.5 * dt;
      this.airY = Math.max(0, this.airY + this.airVel * dt);
      this.jumpY = Math.max(this.airY, Math.sin(riseProgress * Math.PI * 0.5) * risePeak);
      this.jumpVel = 0;
      if (shootJustReleased && this.shotMeter < FAKE) {
        // A quick tap: up go the arms, but the ball stays
        this.letGoOfShot();
        this.jumpVel = -0.01;
        this.fakeTimer = FAKE_S;
        game?.show('fake');
      } else if (shootJustReleased || this.shotMeter >= 1.0 || (game && game.clock <= dt * 1.5 && this.shotMeter >= FAKE)) {
        // The clock runs out with the ball in the hands: off it goes, as it is
        this.beatsClock = game !== null && game.clock < 0.5;
        this.shotMeter = Math.min(1.0, this.shotMeter);
        this.releaseShot(this.isChargingLayup, this.isChargingFadeaway);
      }
    } else if (jumpBlockPressed && this.jumpY === 0) {
      // E with the ball: a dunk where one is possible, otherwise an athletic vertical hop
      if (this.canDunk(hoop, distRim)) this.startSlamDunk(hoop, inputs.sprint);
      else this.jumpVel = 5.5;
    }
  }

  /** Whoever defends. */
  private get foes(): readonly Rival[] {
    return this.team?.foes ?? (this.rival ? [this.rival] : []);
  }

  /** It takes a run at the rim and some turbo. And nobody dunks through somebody who stands in the way, or in a crowd without a run-up. */
  private canDunk(hoop: BasketballHoop, distRim: number): boolean {
    if (this.stamina < DUNK.needs && this.takeoverTimer <= 0) return false;
    const atRim = (this.velX * (hoop.rimPos.x - this.x) + this.velZ * (hoop.rimPos.z - this.z)) / Math.max(0.05, distRim);
    return distRim < dunksFrom(atRim) && this.foes.every((other) => this.dunksPast(other, hoop, distRim));
  }

  private dunksPast(rival: Rival, hoop: BasketballHoop, distRim: number): boolean {
    if (rival.stunned > 0) return true;
    const [toX, toZ] = [rival.x - this.x, rival.z - this.z];
    const away = Math.hypot(toX, toZ);
    if (this.speed < 3 && away < 1.8) return false;
    const ahead = ((hoop.rimPos.x - this.x) * toX + (hoop.rimPos.z - this.z) * toZ) / Math.max(0.05, distRim * away);
    return away > 2 || ahead < (away > 1.3 ? 0.35 : 0);
  }

  /** An own rebound taken at the top of the jump can be slammed right back in, and any other one with nobody close. */
  private canPutBack(): boolean {
    const clean = this.jumpY > 0.15 && this.snatchedClean;
    const { rimPos } = this.getAttackHoop(this.activeCourt!);
    if (Math.hypot(this.x - rimPos.x, this.z - rimPos.z) > DUNK.jog) return false;
    return this.foes.every((rival) => {
      if (rival.stunned > 0) return true;
      const away = Math.hypot(rival.x - this.x, rival.z - this.z);
      return away > 1.8 || (clean && away > 0.7);
    });
  }

  // The body

  private animate(dt: number): void {
    const actor = this.humanActor;
    if (this.externalSportsPose) actor.update({ ...this.externalSportsPose, dt });
    else this.animateOwn(dt);
    if (!actor.ready) this.animateStandIn(dt);
  }

  private animateOwn(dt: number): void {
    const onCourt = Boolean(this.activeCourt) && !this.suppressBasketball;
    const holdsBall = this.ballState === 'mine' && onCourt;
    const absSpeed = Math.abs(this.speed);
    const fwdX = Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    const armed = onCourt ? null : this.armed;
    // On the street the body always faces the way it walks, unless there is a gun in hand, so only signed speed matters
    const anyWay = onCourt || armed !== null;
    const ahead = anyWay ? this.velX * fwdX + this.velZ * fwdZ : this.speed;
    const aside = anyWay ? -this.velX * fwdZ + this.velZ * fwdX : 0;

    let anim: HumanAnimClipName = 'idle';
    let animSpeed = 1.0;
    let sportsPose: SportsPoseMode = 'none';
    let posePhase = this.dribblePhase;
    let isFadeaway = false;
    let legsYaw = 0;
    const goingUp = () => {
      sportsPose = this.isChargingLayup ? 'layup' : 'shoot_charge';
      posePhase = this.shotMeter;
      isFadeaway = this.isChargingFadeaway;
    };
    const lettingGo = () => {
      const done = 1 - this.shotPoseTimer / RELEASE_S;
      sportsPose = this.lastReleaseWasLayup ? 'layup' : 'shoot_release';
      // A layup carries on from the raised arm instead of starting over
      posePhase = this.lastReleaseWasLayup ? 0.72 + done * 0.28 : done;
      isFadeaway = this.lastReleaseWasFadeaway;
    };

    if (this.party) {
      sportsPose = partyPose(this.party.id);
      posePhase = this.party.t;
      this.locoAnim = this.dribbleAnim = anim;
    } else if (this.jumpY > 0.08) {
      const isCleanAirPose = this.charging || this.shotPoseTimer > 0 || this.blockPoseTimer > 0 || holdsBall;
      anim = isCleanAirPose ? 'idle' : 'jump';
      this.locoAnim = this.dribbleAnim = anim;
      if (this.blockPoseTimer > 0) sportsPose = 'defense_block';
      else if (this.shotPoseTimer > 0) lettingGo();
      else if (this.charging) goingUp();
      else if (holdsBall && this.snatchTimer > SNATCH_S - HELD_HIGH_S) sportsPose = 'defense_block';
      else if (holdsBall) {
        // Both hands on the ball during a hop
        sportsPose = 'dribble_stepback';
        posePhase = 0.5;
      }
    } else if (this.defensiveClamp) {
      const steps = pickLocomotion(ahead, aside, this.locoAnim);
      this.locoAnim = this.dribbleAnim = steps.anim;
      ({ anim, animSpeed } = this.humanActor.canSidestep ? pickGuardStep(steps, Math.abs(aside)) : steps);
      sportsPose = this.stealAnimTimer > 0 ? 'defense_steal' : 'defense_clamp';
      if (this.stealAnimTimer > 0) posePhase = 1 - this.stealAnimTimer / REACH_S;
    } else {
      if (armed) {
        const steps = stepsWithGun(ahead, aside, armed.aims, this.stepsBack);
        ({ legsYaw, back: this.stepsBack } = steps);
        ({ anim, animSpeed } = pickLocomotion(steps.along, 0, this.locoAnim));
      } else ({ anim, animSpeed } = pickLocomotion(ahead, aside, this.locoAnim));
      this.locoAnim = anim;
      if (onCourt) {
        if (this.charging) goingUp();
        else if (this.fakeTimer > 0) sportsPose = 'pump_fake';
        else if (this.shotPoseTimer > 0) lettingGo();
        else if (this.stealAnimTimer > 0) {
          sportsPose = 'defense_steal';
          posePhase = 1 - this.stealAnimTimer / REACH_S;
        } else if (this.blockPoseTimer > 0) sportsPose = 'defense_block';
        else if (holdsBall) {
          if (this.snatchTimer > 0) {
            // Down with the ball, still in both hands
            sportsPose = 'dribble_stepback';
            posePhase = 0.5;
          } else if (this.stepBackAnimTimer > 0) {
            sportsPose = 'dribble_stepback';
            posePhase = 1 - this.stepBackAnimTimer / STEPBACK_S;
          } else if (this.humanActor.canDribble) {
            if (this.crossPoseTimer > 0 && !this.humanActor.crossoverDone) {
              anim = this.dribbleHand === 1 ? 'ball_cross_lefty' : 'ball_cross';
              animSpeed = CROSS_POSE_RATE;
            } else {
              // The body turns to where it is going, so sideways only counts while it faces the rim
              const turning = this.wantedSpeed > 0 && this.stepBackFaceTimer <= 0;
              ({ anim, animSpeed } = turning
                ? pickDribble(absSpeed, 0, this.dribbleAnim, this.dribbleHand, this.wantedSpeed)
                : pickDribble(ahead, aside, this.dribbleAnim, this.dribbleHand));
            }
          } else if (this.crossoverTimer > 0) {
            sportsPose = 'dribble_crossover';
            posePhase = 1 - this.crossoverTimer / CROSS_S;
          } else {
            sportsPose = this.dribbleHand === 1 ? 'dribble_right' : 'dribble_left';
          }
        }
        this.dribbleAnim = anim;
      }
    }
    if (armed) {
      sportsPose = 'aim_pistol';
      posePhase = armed.pitch;
    }
    this.humanActor.update({
      dt,
      anim,
      animSpeed,
      sportsPose,
      posePhase,
      // Around to where the camera is
      posePower: this.party ? 1 : armed ? armed.lowered : this.shotMeter,
      poseSide: this.dribbleHand,
      isFadeaway,
      stretch: armed?.kick,
      loading: armed?.loading,
      hold: armed?.hold,
      legsYaw,
    });
  }

  /** The simple body in place of the real one while that loads. */
  private animateStandIn(dt: number): void {
    const { leftLegPivot, rightLegPivot, leftArmPivot, rightArmPivot, body } = this.rig;
    const absSpeed = Math.abs(this.speed);
    const dribbles = this.ballState === 'mine' && !this.charging;
    if (absSpeed > 0.25 && this.jumpY < 0.05) {
      this.stridePhase += dt * (absSpeed * 2.1 + 2.5);
      const amp = Math.min(0.68, absSpeed * 0.095);
      const sw = Math.sin(this.stridePhase) * amp;
      leftLegPivot.rotation.x = sw;
      rightLegPivot.rotation.x = -sw;
      leftArmPivot.rotation.x = -sw * 0.72;
      rightArmPivot.rotation.x = sw * 0.72;
      body.position.y = Math.abs(Math.cos(this.stridePhase)) * 0.055;
    } else {
      leftLegPivot.rotation.x *= 0.82;
      rightLegPivot.rotation.x *= 0.82;
      leftArmPivot.rotation.x *= 0.82;
      rightArmPivot.rotation.x *= 0.82;
      body.position.y *= 0.82;
    }
    if (this.charging) {
      const lift = -Math.min(2.25, 0.9 + this.shotMeter * 1.45);
      leftArmPivot.rotation.x = lift;
      rightArmPivot.rotation.x = lift;
      body.position.y = -0.07 * (1 - this.shotMeter);
    } else if (this.shotPoseTimer > 0 || this.blockPoseTimer > 0) {
      leftArmPivot.rotation.x = -2.2;
      rightArmPivot.rotation.x = -2.45;
    } else if (dribbles) {
      const pushing = 0.25 + (1 - Math.abs(Math.sin(this.dribblePhase))) * 0.44;
      (this.dribbleHand === 1 ? rightArmPivot : leftArmPivot).rotation.x = pushing;
    }
  }

  // The other player

  private updateRival(dt: number, hoop: BasketballHoop): void {
    const { rival, rivalBot, game, match, team } = this;
    if (!rival || !game || !match) {
      this.contestPct = this.coverPct = 0;
      return;
    }
    // How well the player covers the one with the ball
    this.noteSelf();
    this.coverPct = this.ballState === 'theirs' && (!team || team.holder === rival) ? coverOf(this.self, rival.x, rival.z, hoop) : 0;

    if (team) {
      team.update(dt, this.dribblePhase, game.loose ? this.rebound : null, this.boards ? this.boardGoal(hoop) : null);
      if (match.crew?.leads && this.marks !== team.marks) match.crew.send({ type: 'marks', marks: (this.marks = team.marks) });
    }
    else if (rivalBot) this.runBot(dt, rivalBot);
    else rival.stunned = 0;

    // And how well they cover the player
    const covers = (team?.foes ?? [rival]).filter((other) => other.stunned <= 0).map((other) => this.contestBy(other, hoop));
    this.contestPct = this.ballState === 'mine' ? Math.max(0, ...covers) : 0;
  }

  private contestBy(rival: Rival, hoop: BasketballHoop): number {
    const [toX, toZ] = [rival.x - this.x, rival.z - this.z];
    const away = Math.hypot(toX, toZ);
    // Long arms reach further
    const reach = 2.45 + 0.3 * (rival.tall ?? 0);
    if (away >= reach) return 0;
    const [rimX, rimZ] = [hoop.rimPos.x - this.x, hoop.rimPos.z - this.z];
    const ahead = (rimX * toX + rimZ * toZ) / Math.max(0.05, Math.hypot(rimX, rimZ) * away);
    // From behind they only bother a little
    const inFront = THREE.MathUtils.clamp((ahead + 0.7) / 1.1, 0.3, 1);
    const hands = rival.jump > 0.15 ? 0.15 : 0;
    return THREE.MathUtils.clamp(((reach - away) / 1.45) * inFront + hands, 0, 1);
  }

  private runBot(dt: number, bot: HoopsBot): void {
    const view = this.view!;
    view.x = this.x;
    view.z = this.z;
    view.velX = this.velX;
    view.velZ = this.velZ;
    view.jump = this.jumpY;
    view.rising = this.charging ? this.chargeTime : 0;
    view.guarding = this.defensiveClamp;
    view.shaken = this.shakenTimer > 0;
    view.cover = this.coverPct;
    view.rebound = this.game!.loose ? this.rebound : null;
    view.boxing = this.sealing;
    view.dribble = this.ballState === 'mine' ? this.dribbleHeight(this.humanActor) : 1;
    view.phase = this.dribblePhase;
    view.has = this.game!.ball === view.side;
    const { phase, shooter } = this.game!;
    view.scored = (phase === 'basket' || phase === 'over') && shooter === view.side;
    bot.update(this.game!.waiting ? 0 : dt, view);
    // Pushed around or not, it stays on the court
    this.half!.keepIn(bot);
  }

  // The ball

  private moveBall(dt: number, hoop: BasketballHoop): void {
    const { ball, rival, ballState, floorY } = this;
    if (ballState === 'hidden') return;
    if (ballState === 'air' && !this.stillHeld(dt, hoop)) return this.fly(dt, hoop);
    const { team } = this;
    if (team?.fly(dt) || (team && ballState === 'passed')) {
      ball.glide(dt, 'pass', 'pass', 0);
      ball.show(floorY, dt * -9);
      ball.endTrail();
      return ball.hideAim();
    }
    if (ballState === 'mine') this.carry(dt, 'me', this.humanActor, this.x, this.y + this.jumpY, this.z, this.heading);
    else if (ballState === 'theirs' || ballState === 'mates') this.carryBy(dt, team ? (team.holder as Other) : rival!);
    ball.show(floorY, dt * 4.5);
    ball.endTrail();
    if (this.charging) {
      const isLayup = this.isChargingLayup;
      const err = this.shotMeter - GREEN;
      const timing = timingOf(err, this.getGreenHalfWidth(hoop, isLayup, this.isChargingFadeaway));
      const dist = Math.hypot(this.x - hoop.rimPos.x, this.z - hoop.rimPos.z);
      const apexY = hoop.rimPos.y + apexOf(dist, isLayup, this.isChargingFadeaway);
      ball.aim(hoop.rimPos, apexY, timing === 'green' ? 'green' : err > 0 ? 'late' : 'early');
    } else {
      ball.hideAim();
    }
  }

  private carryBy(dt: number, who: Rival): void {
    this.carry(dt, this.team ? this.team.nameOf(who as Other) : 'them', who.actor, who.x, this.floorY + who.jump, who.z, who.heading);
  }

  /** Puts the ball where somebody's hands have it, or into their dribble. Their last pose says how they hold it. */
  private carry(
    dt: number,
    who: string,
    actor: RiggedHumanActor | null,
    x: number,
    feetY: number,
    z: number,
    heading: number
  ): void {
    const { ball, floorY } = this;
    const { at } = ball;
    const pose = actor?.lastPose;
    const how = pose?.sportsPose ?? 'none';
    const hasR = actor?.getHandWorldPosition('right', _hand) ?? false;
    const hasBoth = hasR && (actor?.getHandWorldPosition('left', _otherHand) ?? false);

    if (how === 'shoot_charge' || how === 'pump_fake' || how === 'layup' || how === 'dunk') {
      const dunks = how === 'dunk';
      if (hasBoth && how !== 'layup' && (!dunks || pose?.dunkStyle === 'twohand')) {
        // Between the shooting palm and the guide hand, on the fingertips
        at.lerpVectors(_hand, _otherHand, dunks ? 0.5 : 0.42);
        nudge(at, heading, 0.04, dunks ? 0.06 : 0.085);
      } else if (hasR) nudge(at.copy(_hand), heading, dunks ? 0.07 : 0.06, dunks ? 0.06 : 0.095);
      else nudge(at.set(x, feetY, z), heading, 0.34, 1.5 + 0.54 * Math.min(1, pose?.posePhase ?? 0));
      return ball.glide(dt, who, 'gather');
    }
    if (how === 'defense_block' && hasBoth) {
      // A rebound, held up high
      nudge(at.lerpVectors(_hand, _otherHand, 0.5), heading, 0.05, 0.1);
      return ball.glide(dt, who, 'snatch');
    }
    if (actor && pose && isBallClip(pose.anim) && actor.getBallWorldPosition(at)) {
      if (actor.ballBounced && dt > 0) this.audio.playDribble();
      ball.glide(dt, who, 'dribble');
      at.y = Math.max(at.y, floorY + BALL_RADIUS);
      return;
    }
    if (hasBoth && (how === 'dribble_stepback' || actor?.canDribble)) {
      nudge(at.lerpVectors(_hand, _otherHand, 0.5), heading, 0.06, 0.06);
      return ball.glide(dt, who, 'hold');
    }
    this.bounce(dt, actor, x, z, heading);
    ball.glide(dt, who, 'bounce');
  }

  /** The dribble of everybody who has no recorded one: the ball goes up and down with the hand. */
  private bounce(dt: number, actor: RiggedHumanActor | null, x: number, z: number, heading: number): void {
    const { at } = this.ball;
    const low = this.floorY + BALL_RADIUS;
    const pose = actor?.lastPose;
    this.dribblePhase += dt * (this.speed > 0.3 ? 9.8 : 6.4);
    const wave = Math.sin(this.phaseOf(actor));
    if (this.lastBounce > 0 !== wave > 0 && dt > 0) this.audio.playDribble();
    this.lastBounce = wave;
    const up = Math.abs(wave);

    const hand = pose?.sportsPose === 'dribble_left' || (pose?.sportsPose === 'dribble_crossover' && pose.poseSide === -1) ? -1 : 1;
    const [fwdX, fwdZ] = [Math.sin(heading), -Math.cos(heading)];
    const [rightX, rightZ] = [-fwdZ, fwdX];
    const reach = 0.34 * (actor === this.humanActor ? this.size : 1);
    if (pose?.sportsPose === 'dribble_crossover') {
      // From the old hand across the body to the new one, with a low bounce halfway
      const u = THREE.MathUtils.clamp(pose.posePhase ?? 0, 0, 1);
      const mid = Math.abs(Math.sin((u - 0.5) * Math.PI));
      const [from, to] = hand === 1 ? (['left', 'right'] as const) : (['right', 'left'] as const);
      if (actor!.getHandWorldPosition(from, _otherHand) && actor!.getHandWorldPosition(to, _hand)) {
        at.lerpVectors(_otherHand, _hand, u);
        at.y = THREE.MathUtils.lerp(low, at.y - 0.06, mid);
        return;
      }
      const side = THREE.MathUtils.lerp(-reach, reach, u) * hand;
      at.set(x + rightX * side + fwdX * 0.36, low + mid * 0.72, z + rightZ * side + fwdZ * 0.36);
      return;
    }
    at.set(x + rightX * reach * hand + fwdX * 0.3, low, z + rightZ * reach * hand + fwdZ * 0.3);
    if (actor?.getHandWorldPosition(hand === 1 ? 'right' : 'left', _hand)) {
      const pull = Math.pow(up, 0.72);
      at.x = THREE.MathUtils.lerp(at.x, _hand.x + fwdX * 0.04, pull);
      at.y = THREE.MathUtils.lerp(low, Math.max(low + 0.1, _hand.y - 0.08), pull);
      at.z = THREE.MathUtils.lerp(at.z, _hand.z + fwdZ * 0.04, pull);
    } else at.y = low + up * 0.88;
  }

  /** Moves a shot on. */
  private fly(dt: number, hoop: BasketballHoop): void {
    const { flight, game, ball, floorY } = this;
    if (!flight) return;
    // In step with the game's clock. A shot from another device starts late and catches up on its way
    const late = !game ? dt : game.touched ? 0 : Math.max(0, game.flightT - this.flightHold - flight.t);
    const touched = flight.advance(Math.min(late, dt * (1 + Math.min(1, late * 5))));
    const [out, side, up] = flight.shown(_shown);
    const half = this.halfOf(this.activeCourt!, hoop);
    ball.at.set(half.x(out, side), hoop.rimPos.y + up, half.z(out, side));
    ball.glide(dt, this.flights, 'flight', 4.5);
    ball.show(floorY, dt * -11.5, dt * 0.4);
    ball.hideAim();
    if (up > 0.25 - hoop.rimPos.y + floorY) {
      const mine = !game || (this.team ? this.team.shooter === 'me' : game.shooter === this.match?.side);
      ball.follow(dt, mine && (this.streak >= 3 || this.takeoverTimer > 0) ? 'fire' : mine && this.lastShotWasGreen ? 'green' : 'plain');
    } else ball.endTrail();

    if (touched & TOUCH.net) {
      hoop.swishTimer = 0.96;
      this.audio.playSwish();
    }
    if (touched & (TOUCH.rim | TOUCH.board) && flight.t - this.clankAt > 0.14) {
      this.clankAt = flight.t;
      if (touched & TOUCH.rim) this.audio.playRimClank();
      else this.audio.playDribble();
    }
    if (touched & TOUCH.floor) this.audio.playDribble();
  }

  /** A dunk is on its way up, with the ball. */
  private get inDunkersHands(): boolean {
    return this.flightHold > 0 && this.flight?.t === 0;
  }

  /** Keeps the ball of a shot in the hands until they let go of it. A dunk takes it all the way up to the rim. */
  private stillHeld(dt: number, hoop: BasketballHoop): boolean {
    const { flight, game, match, rival, team } = this;
    if (flight?.t !== 0 || game?.blocked) return false;
    const own = !game || (team ? team.shooter === 'me' : game.shooter === match!.side);
    const other = team && team.shooter !== 'me' ? team.shooter : rival;
    const bot = other instanceof HoopsBot ? other : null;
    const run = own ? this.dunk : bot ? bot.dunk : null;
    const friend = own || bot ? null : other!.actor;
    if (run ? run.slammed : !friend || this.hasLetGo(friend.lastPose)) return false;

    if (own) this.carry(dt, 'me', this.humanActor, this.x, this.y + this.jumpY, this.z, this.heading);
    else this.carryBy(dt, other!);
    if (run) run.pullToRim(this.ball.at);
    return true;
  }

  /** A friend is seen a moment late, so their shot waits until they are seen letting go of it. */
  private hasLetGo({ sportsPose, posePhase = 0 }: RiggedHumanPoseInput): boolean {
    if (this.game!.flightT > this.flightHold + 0.45) return true;
    return sportsPose === 'shoot_release' || ((sportsPose === 'layup' || sportsPose === 'dunk') && posePhase >= SLAM);
  }

  /** Once the ball is off the rim: where it comes down, and when to go up for it. */
  private showRebound(): void {
    const { game, rebound, mark } = this;
    const spot = this.reboundAt();
    if (!game?.loose || !rebound || !spot || game.seenBall !== null || game.flightT > rebound.low + 0.15) return mark.hide();
    const left = takeOffAt(rebound) - game.flightT;
    mark.show(spot.x, this.floorY, spot.z, left, timingOfJump(rebound, game.flightT) === 'perfect');
  }

  private showRings(): void {
    const { rival, floorY, team } = this;
    if (team) {
      const others = team.bots.filter((bot) => bot !== rival);
      this.teamRings.forEach((ring, i) => {
        const bot = others[i];
        ring.visible = bot !== undefined;
        if (!bot) return;
        const ours = team.isOurs(bot);
        ring.position.set(bot.x, floorY + 0.015, bot.z);
        // Whoever would get a pass right now is brighter, and green when they are open
        const next = this.ballState === 'mine' && bot === team.target && team.mates.length > 1;
        ring.material.color.setHex(!ours ? 0xf87171 : !next ? 0x60a5fa : team.mateIsOpen ? 0x4ade80 : 0xe0f2fe);
        ring.material.opacity = ours ? (next ? 0.95 : 0.7) : 0.5;
      });
    }
    this.ring.visible = true;
    this.ring.position.set(this.x, floorY + 0.015, this.z);
    this.ring.material.color.setHex(this.takeoverTimer > 0 ? 0xfbbf24 : this.defensiveClamp ? 0x22d3ee : 0x3b82f6);
    this.rivalRing.visible = rival !== null;
    if (!rival) return;
    this.rivalRing.position.set(rival.x, floorY + 0.015, rival.z);
    // Gold when they go up for a shot, green while the ball can be poked away, cyan while they are covered
    const covered = this.defensiveClamp && this.ballState === 'theirs' && Math.hypot(this.x - rival.x, this.z - rival.z) < 2.25;
    const up = this.ballState === 'theirs' && rival.rising && (!team || team.holder === rival);
    this.rivalRing.material.color.setHex(up ? 0xfacc15 : this.stealOpen ? 0x4ade80 : covered ? 0x22d3ee : 0xf87171);
  }

  // What the screen shows

  private shotLabel(isLayup: boolean, isFadeaway: boolean, deep: boolean): string {
    return isLayup ? 'LAYUP' : isFadeaway ? 'FADE' : deep ? '2 PT' : '1 PT';
  }

  private fillHud(): HoopsHudState {
    const { hud, game, match } = this;
    hud.onCourt = Boolean(this.activeCourt) && !this.suppressBasketball;
    hud.charging = this.charging;
    hud.stamina = this.stamina;
    hud.takeover = this.takeover;
    hud.takeoverActive = this.takeoverTimer > 0;
    hud.callout = this.callout;
    hud.calloutTone = this.calloutTone;
    hud.contested = this.contestPct > 0.25;
    hud.defending = hud.onCourt && this.defending;
    const hoop = hud.onCourt ? this.getAttackHoop(this.activeCourt!) : null;
    const distRim = hoop ? Math.hypot(this.x - hoop.rimPos.x, this.z - hoop.rimPos.z) : 99;
    this.fillAdvice(hoop, distRim);

    const deep = hoop !== null && this.isDeep(hoop);
    const isLayup = this.charging ? this.isChargingLayup : distRim < 3.45;
    const green = hoop ? this.getGreenHalfWidth(hoop, isLayup, this.isChargingFadeaway) : 0.1;
    const frozen = !this.charging && this.meterFeedbackTimer > 0;
    hud.isThreeRange = frozen ? this.meterFrozen.label === '2 PT' : deep;
    hud.meterAnchorY = this.y + this.jumpY + 1.56;
    hud.meterFeedback = frozen ? this.meterFeedback : '';
    hud.meterFeedbackLabel = frozen ? this.meterFeedbackLabel : '';
    hud.meterFeedbackTimer = this.meterFeedbackTimer;
    hud.meterDisplayValue = frozen ? this.meterFrozen.value : this.shotMeter;
    hud.meterDisplayGreenMin = frozen ? this.meterFrozen.min : GREEN - green;
    hud.meterDisplayGreenMax = frozen ? this.meterFrozen.max : GREEN + green;
    hud.meterDisplayLabel = frozen ? this.meterFrozen.label : this.shotLabel(isLayup, this.isChargingFadeaway, deep);

    hud.match = game && match ? this.matchHud : null;
    if (game && match) {
      const { seenBall } = game;
      this.matchHud.mine = game.score[match.side];
      this.matchHud.theirs = game.score[otherSide(match.side)];
      this.matchHud.clock = Math.ceil(game.clock);
      this.matchHud.ball = seenBall === null ? null : seenBall === match.side ? 'me' : 'them';
      this.matchHud.countdown = game.countdown;
      this.matchHud.waiting = game.waiting;
    }
    return hud;
  }

  /** What the buttons do now, and what the player should do. */
  private fillAdvice(hoop: BasketballHoop | null, distRim: number): void {
    const { hud, game, match } = this;
    const { buttons } = hud;
    buttons.shoot = 'Shoot';
    buttons.special = 'Cross';
    buttons.turbo = 'Turbo';
    buttons.pass = this.team ? 'Pass' : '';
    buttons.now = null;
    hud.advice = null;
    if (!hoop) return;
    if (game && match && this.isNew && game.countdown > 0) hud.advice = match.side === 0 ? 'shoot' : 'guard';
    if (hud.defending && this.boards) return this.adviseRebound();
    if (hud.defending) {
      buttons.shoot = 'Block';
      buttons.special = 'Steal';
      buttons.turbo = 'Guard';
      if (this.ballState === 'theirs' && !game!.still) this.adviseDefense();
      return;
    }
    if (this.ballState === 'mates') {
      buttons.shoot = 'Jump';
      buttons.pass = 'Call';
      if (!game!.still) hud.advice = 'get-open';
      return;
    }
    if (this.ballState === 'air') return this.adviseRebound();
    const live = game?.phase === 'live' && this.ballState === 'mine';
    // Somebody is all over the player, and a teammate is free
    const better = live && this.contestPct >= 0.25 && this.team?.mateIsOpen;
    if (better) buttons.now = 'pass';
    if (live && game.mustClear) {
      hud.advice = better ? 'pass' : 'clear';
      return;
    }
    if (this.putbackTimer > 0 && distRim < PUTBACK_M && game?.canShoot) {
      buttons.shoot = 'Putback';
      buttons.now = 'shoot';
      hud.advice = 'putback';
      return;
    }
    if (this.canDunk(hoop, distRim)) buttons.shoot = 'Dunk';
    else if (distRim < LAYUP_M || (distRim < 3.65 && this.speed > 2.2)) buttons.shoot = 'Layup';
    if (game?.phase !== 'live' || this.ballState !== 'mine') return;
    hud.advice = better ? 'pass' : this.contestPct >= 0.65 ? 'covered' : this.contestPct >= 0.25 ? 'contested' : 'open';
  }

  /** Get in front of the other one, get to where it comes down, and go up at the right moment. */
  private adviseRebound(): void {
    const { hud, game, rebound, rival } = this;
    const { buttons } = hud;
    buttons.shoot = 'Jump';
    buttons.special = 'Spin';
    const close = rival !== null && Math.hypot(rival.x - this.x, rival.z - this.z) < BOX_OUT_M;
    buttons.turbo = close ? 'Box out' : 'Turbo';
    if (!this.boards || !game) return;
    const spot = game.loose ? this.reboundAt() : null;
    if (spot && rebound) {
      const there = Math.hypot(spot.x - this.x, spot.z - this.z) < 2.4;
      const now = there && this.jumpY < 0.05 && timingOfJump(rebound, game.flightT) === 'perfect';
      hud.advice = now ? 'jump' : 'rebound';
      if (now) {
        buttons.now = 'shoot';
        return;
      }
    }
    if (this.boxedOut) {
      hud.advice = 'spin';
      buttons.now = 'special';
    } else if (this.sealing) hud.advice ??= 'sealed';
    else if (close && !game.loose) {
      hud.advice = 'box';
      buttons.now = 'turbo';
    }
  }

  private adviseDefense(): void {
    const { hud, team } = this;
    const { buttons } = hud;
    if (team && team.holder !== this.rival) {
      // Somebody else has the one with the ball
      hud.advice = 'stay';
      return;
    }
    if (this.rival!.rising) {
      hud.advice = 'block';
      buttons.now = 'shoot';
    } else if (this.stealOpen) {
      hud.advice = 'steal';
      buttons.now = 'special';
    } else if (this.defensiveClamp) hud.advice = this.coverPct > 0.6 ? 'locked' : 'front';
    else if (this.isNew) {
      hud.advice = 'guard';
      buttons.now = 'turbo';
    }
  }
}

const isSeat = (v: unknown): v is number => Number.isInteger(v) && (v as number) >= 0 && (v as number) < 6;

/** What comes from another device may be anything. */
function readNote({ who, helper, spots }: MatchEvent): Note | null {
  if (!isSeat(who)) return null;
  const fine = Array.isArray(spots) && spots.length <= 6 && spots.every((spot) => Array.isArray(spot) && spot.length === 3 && spot.every((n) => typeof n === 'number' && Math.abs(n) < 2e4));
  return { who, helper: isSeat(helper) ? helper : null, spots: fine ? (spots as [number, number, number][]) : null };
}

export function readPass({ from, to, thief, until, seconds }: Record<string, unknown>): PassNews | null {
  if (!isSeat(from) || !isSeat(to) || typeof until !== 'number' || typeof seconds !== 'number' || !(seconds > 0.05 && seconds < 3) || !(until >= 0 && until <= 1)) return null;
  return { from, to, thief: isSeat(thief) ? thief : null, until, seconds };
}
