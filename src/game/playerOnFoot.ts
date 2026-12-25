import * as THREE from 'three';
import type { LookChoice } from '../net/protocol';
import { DrivingAudio } from './audio';
import { BasketballView } from './basketballView';
import { CameraTargetOverride } from './cameraRig';
import { SpatialColliderGrid } from './cityBuilder';
import { DunkRun, SLAM, SLAMMED } from './dunkRun';
import { GUARD_SPOT, HalfCourt, TOP_OF_KEY } from './halfCourt';
import { CHEER_HOP, CROSS_POSE_RATE, CROSS_POSE_S, HoopsBot, botSkill, type BotView } from './hoopsBot';
import { BALL_RADIUS, BallFlight, TOUCH, aimShot, apexOf, flightAt, timingOf, type Throw, type Timing, type V3 } from './hoopsFlight';
import { HOOPS, HoopsMatch, otherSide, type HoopsNews, type HoopsShot, type ShotKind, type Side, type Try } from './hoopsMatch';
import { DunkStyle, HumanAnimClipName, RiggedHumanActor, RiggedHumanPoseInput, SportsPoseMode } from './humanCharacter';
import { isBallClip, pickDribble, pickGuardStep, pickLocomotion } from './locomotion';
import { characterOf, makeActor } from './looks';
import { BuiltBasketballCourt, BasketballHoop } from './parksAndCourts';
import type { MatchCallbacks, MatchLink, MatchSetup, SportEngine } from './sportMatch';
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
}

/** How something that happened is colored on screen. */
export type Tone = 'good' | 'bad' | 'great' | 'plain';
/** What to do now, or how open the shot is. hoopsHud.ts has the words for it. */
export type Advice =
  | 'shoot' | 'guard' | 'front' | 'locked' | 'block' | 'steal' | 'rebound' | 'clear' | 'open' | 'contested' | 'covered';

/** What the basketball part of the screen shows. The same object every frame, filled in again. */
export interface HoopsHudState {
  onCourt: boolean;
  /** Null while shooting around alone. */
  match: {
    name: string;
    mine: number;
    theirs: number;
    /** Whole seconds left to shoot. */
    clock: number;
    /** Who has the ball, or null while nobody does. */
    ball: 'me' | 'them' | null;
    /** 3, 2, 1 before the first ball, otherwise 0. */
    countdown: number;
    /** The other device has gone quiet. */
    waiting: boolean;
  } | null;
  defending: boolean;
  advice: Advice | null;
  /** What the buttons do right now, and which one to press, if any. */
  buttons: { shoot: string; special: string; turbo: string; now: 'shoot' | 'special' | 'turbo' | null };
  charging: boolean;
  contested: boolean;
  isThreeRange: boolean;
  stamina: number; // 0..1
  takeover: number; // 0..1
  takeoverActive: boolean;
  points: number;
  streak: number;
  makes: number;
  attempts: number;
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
const REBOUND_REACH_M = 1.7;
/** Walking up to a loose ball is enough when it is this near and this low. */
const PICK_UP_M = 1.4;
const PICK_UP_HIGH_M = 2.04;
/** Two players keep their bodies this far apart. */
const BODY_M = 0.9;
const RELEASE_S = 0.54;
const REACH_S = 0.28;
const STEPBACK_S = 0.34;
/** The middle of the green on the shot meter. Letting go before `FAKE` only looks like a shot. */
const GREEN = 0.74;
const FAKE = 0.22;
const FAKE_S = 0.32;
const TAKEOVER_S = 18;
const COURT_TOP = 0.11;

const _hand = new THREE.Vector3();
const _otherHand = new THREE.Vector3();
const _shown: V3 = [0, 0, 0];

const NO_INPUT: OnFootInputs = { forward: false, backward: false, left: false, right: false, sprint: false, shoot: false };

function shortestAngleDiff(from: number, to: number): number {
  let d = (to - from + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

function ringMesh(inner: number, outer: number, color: number, opacity: number): THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial> {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 28).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false })
  );
  ring.visible = false;
  return ring;
}

/**
 * The player on foot: walking around Revere, and basketball, either shooting around alone or a game of one-on-one.
 * The rules of the game are in hoopsMatch.ts, the ball's flight in hoopsFlight.ts and the bot in hoopsBot.ts.
 */
export class PlayerOnFoot implements SportEngine {
  public active = false;
  public x = 0;
  public y = 0.24;
  public z = 0;
  public heading = 0;
  public speed = 0;
  public activeCourt: BuiltBasketballCourt | null = null;
  public match: MatchSetup | null = null;
  /** Says at which courts, by their place in world.basketballCourts, nobody can shoot around right now. For the park. */
  public closed: (court: number) => boolean = () => false;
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
  /** Spreads out under a perfect release. */
  private splashRing = ringMesh(0.42, 0.72, 0x22c55e, 0.92);
  private splashTimer = 0;

  // The ball
  private ball: BasketballView;
  private ballState: 'hidden' | 'mine' | 'theirs' | 'air' = 'hidden';
  private flight: BallFlight | null = null;
  /** Counts flights, so that each starts with the ball gliding out of the hand. */
  private flights = 0;
  private shotKind: ShotKind = 'jumper';
  /** Seconds the ball of a dunk still stays in the hands. */
  private flightHold = 0;
  private clankAt = 0;
  /** While shooting around alone: when the ball comes back by itself, whether the shot was counted, and what it is worth. */
  private returnIn = 0;
  private counted = false;
  private practicePoints = 1;

  // A game of one-on-one
  private game: HoopsMatch | null = null;
  private rival: Rival | null = null;
  private bot: HoopsBot | null = null;
  private tell: MatchCallbacks | null = null;
  private unlink: (() => void) | null = null;
  private half: HalfCourt | null = null;
  private view: BotView | null = null;
  /** The friend is going up for a shot. Their device says so before it shows. */
  private rivalRises = 0;
  /** No second move can shake the player off for this long. */
  private shakeProof = 0;
  /** The number of the flight the player last went up for, since there is only one try at each shot. */
  private triedToBlock = 0;
  /** In one of their first games they are told which button to hold. */
  private isNew = false;
  /** Shooting around alone: how long to say how it is done. */
  private hintTimer = 0;

  // Moves with the ball and on defense
  private dribbleHand: 1 | -1 = 1;
  private crossoverTimer = 0;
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
  private shakenTimer = 0;
  private failedReaches = 0;
  private blockPoseTimer = 0;
  private defensiveClamp = false;
  private stamina = 1.0;
  private takeover = 0.0;
  private takeoverTimer = 0;
  private dunk: DunkRun | null = null;
  private dunkStyleCounter = 0;
  private dunkCameraKick = 0;
  /** How well the defender covers the player, and the player the one with the ball, 0 to 1. */
  private contestPct = 0;
  private coverPct = 0;

  // Shooting
  private charging = false;
  private chargeTime = 0;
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
  private jumpY = 0;
  private jumpVel = 0;
  private velX = 0;
  private velZ = 0;
  /** The speed the controls ask for, before the body gets up to it. */
  private wantedSpeed = 0;
  private locoAnim: HumanAnimClipName = 'idle';
  private dribbleAnim: HumanAnimClipName = 'idle';
  private dribblePhase = 0;
  private lastBounce = 0;
  private stridePhase = 0;
  private externalSportsPose: SportsPose | null = null;

  // Camera on the court
  private courtCamOverride: CameraTargetOverride = { camX: 0, camY: 4, camZ: 0, lookX: 0, lookY: 2.2, lookZ: 0, fov: 62 };
  private courtCamAnchorDirX = 0;
  private courtCamAnchorDirZ = -1;
  private camSmoothInit = false;
  private camSmoothX = 0;
  private camSmoothY = 0;
  private camSmoothZ = 0;
  private lookSmoothX = 0;
  private lookSmoothY = 0;
  private lookSmoothZ = 0;

  private courts: BuiltBasketballCourt[];
  private getWalkSurfaceY: (x: number, z: number, currentY?: number) => number;
  private constrainWalkPosition?: (x: number, z: number, y: number) => { x: number; z: number } | null;
  private audio: DrivingAudio;
  private suppressBasketball = false;

  // Shooting around
  private points = 0;
  private streak = 0;
  private makes = 0;
  private attempts = 0;
  private callout = '';
  private calloutTone: Tone = 'plain';
  private calloutTimer = 0;

  private readonly hud: HoopsHudState = {
    onCourt: false,
    match: null,
    defending: false,
    advice: null,
    buttons: { shoot: '', special: '', turbo: '', now: null },
    charging: false,
    contested: false,
    isThreeRange: false,
    stamina: 1,
    takeover: 0,
    takeoverActive: false,
    points: 0,
    streak: 0,
    makes: 0,
    attempts: 0,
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
    mine: 0,
    theirs: 0,
    clock: 0,
    ball: null,
    countdown: 0,
    waiting: false,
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
    scene.add(this.root, this.ring, this.rivalRing, this.splashRing);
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

  public setExternalSportsPose(pose: SportsPose | null): void {
    this.externalSportsPose = pose;
  }

  private hideShotVisuals(): void {
    this.ball.hide();
    this.ring.visible = this.rivalRing.visible = this.splashRing.visible = false;
    this.splashTimer = 0;
    this.meterFeedbackTimer = 0;
    this.camSmoothInit = false;
  }

  public setBasketballSuppressed(suppressed: boolean): void {
    this.suppressBasketball = suppressed;
    if (suppressed) this.humanActor.wearKit(true); // on a tennis court
    if (suppressed && this.activeCourt) {
      this.endMatch();
      this.hideShotVisuals();
    }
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
    if (collider.touches(sx, sz, 0.5)) {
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
    this.detectCourtAndBall(true);
    this.dressForPlace();
  }

  public enterCar(): void {
    this.endMatch();
    this.active = false;
    this.letGoOfShot();
    this.root.visible = false;
    this.ballState = 'hidden';
    this.flight = null;
    this.dunk = null;
    this.activeCourt = null;
    this.suppressBasketball = false;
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

  public setAvatarVisible(visible: boolean): void {
    this.root.visible = visible;
  }

  /** A fresh ball in the player's hands. In a game there is only the one ball. */
  public giveBall(): void {
    if (!this.activeCourt || this.suppressBasketball || this.game) return;
    this.ballState = 'mine';
    this.flight = null;
    this.dunk = null;
    this.returnIn = 0;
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

  /** The basket the player shoots at: the nearer one, and always the same one in a game. */
  private getAttackHoop(court: BuiltBasketballCourt): BasketballHoop {
    if (this.match) return court.hoops[0];
    const d0 = Math.hypot(this.x - court.hoops[0].rimPos.x, this.z - court.hoops[0].rimPos.z);
    const d1 = Math.hypot(this.x - court.hoops[1].rimPos.x, this.z - court.hoops[1].rimPos.z);
    return d0 <= d1 ? court.hoops[0] : court.hoops[1];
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
    const dx = hoop.rimPos.x - this.x;
    const dz = hoop.rimPos.z - this.z;
    const d = Math.hypot(dx, dz) || 1;
    this.courtCamAnchorDirX = dx / d;
    this.courtCamAnchorDirZ = dz / d;
  }

  /**
   * Returns a smooth broadcast style court camera framing both the player and the attacked hoop
   * with zero camera-fighting while dribbling!
   */
  public getCameraOverride(): CameraTargetOverride | null {
    if (!this.active || !this.activeCourt || this.suppressBasketball) return null;
    const hoop = this.getAttackHoop(this.activeCourt);
    let toHoopX = hoop.rimPos.x - this.x;
    let toHoopZ = hoop.rimPos.z - this.z;
    const dist = Math.hypot(toHoopX, toHoopZ);
    if (dist > 1.35) {
      toHoopX /= dist;
      toHoopZ /= dist;
      // Blend smoothly so crossing right under the rim never whips the camera 180 deg!
      this.courtCamAnchorDirX += (toHoopX - this.courtCamAnchorDirX) * 0.14;
      this.courtCamAnchorDirZ += (toHoopZ - this.courtCamAnchorDirZ) * 0.14;
      const n = Math.hypot(this.courtCamAnchorDirX, this.courtCamAnchorDirZ) || 1;
      this.courtCamAnchorDirX /= n;
      this.courtCamAnchorDirZ /= n;
    }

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

    // Spacious half-court broadcast pullback & elevation with tighter telephoto FOV
    const backDist = isDunking
      ? 4.75
      : Math.min(8.4, 6.0 + dist * 0.16) - (this.charging ? 0.32 : 0);
    const camHeight = isDunking
      ? 2.28
      : Math.min(4.65, 3.35 + dist * 0.085);
    const desiredCamX = this.x - camDirX * backDist;
    const desiredCamY = this.y + camHeight;
    const desiredCamZ = this.z - camDirZ * backDist;

    const blendToRim = isDunking ? 0.44 : this.ballState === 'air' ? 0.56 : this.charging ? 0.48 : 0.42;
    const desiredLookX = THREE.MathUtils.lerp(this.x, hoop.rimPos.x, blendToRim);
    const desiredLookY = isDunking
      ? THREE.MathUtils.lerp(this.y + this.jumpY + 1.45, hoop.rimPos.y + 0.05, 0.48)
      : THREE.MathUtils.lerp(this.y + 1.42, hoop.rimPos.y - 0.16, blendToRim);
    const desiredLookZ = THREE.MathUtils.lerp(this.z, hoop.rimPos.z, blendToRim);

    if (!this.camSmoothInit) {
      this.camSmoothInit = true;
      this.camSmoothX = desiredCamX;
      this.camSmoothY = desiredCamY;
      this.camSmoothZ = desiredCamZ;
      this.lookSmoothX = desiredLookX;
      this.lookSmoothY = desiredLookY;
      this.lookSmoothZ = desiredLookZ;
    } else {
      const kCam = isDunking ? 0.24 : 0.18;
      const kLook = isDunking ? 0.30 : 0.24;
      this.camSmoothX += (desiredCamX - this.camSmoothX) * kCam;
      this.camSmoothY += (desiredCamY - this.camSmoothY) * kCam;
      this.camSmoothZ += (desiredCamZ - this.camSmoothZ) * kCam;
      this.lookSmoothX += (desiredLookX - this.lookSmoothX) * kLook;
      this.lookSmoothY += (desiredLookY - this.lookSmoothY) * kLook;
      this.lookSmoothZ += (desiredLookZ - this.lookSmoothZ) * kLook;
    }

    this.courtCamOverride.camX = this.camSmoothX;
    this.courtCamOverride.camY = this.camSmoothY;
    this.courtCamOverride.camZ = this.camSmoothZ;
    this.courtCamOverride.lookX = this.lookSmoothX;
    this.courtCamOverride.lookY = this.lookSmoothY;
    this.courtCamOverride.lookZ = this.lookSmoothZ;
    this.courtCamOverride.fov = this.dunk
      ? 52.5
      : this.dunkCameraKick > 0
      ? 55.0
      : this.charging
      ? 54.5
      : 56.5;
    return this.courtCamOverride;
  }

  /** Jersey and shorts on a basketball or tennis court, a hoodie and jeans everywhere else. */
  private dressForPlace(): void {
    this.humanActor.wearKit(Boolean(this.activeCourt) || this.suppressBasketball);
    if (this.activeCourt && !this.humanActor.canDribble) this.humanActor.learnToDribble();
  }

  /** Steps onto a court. */
  private enterCourt(court: BuiltBasketballCourt): void {
    this.activeCourt = court;
    this.humanActor.hurry();
    this.points = this.streak = this.makes = this.attempts = 0;
  }

  private detectCourtAndBall(justEntered: boolean): void {
    if (this.match) return;
    if (this.suppressBasketball) {
      this.activeCourt = null;
      return;
    }
    let found: BuiltBasketballCourt | null = null;
    for (const c of this.courts) {
      const dx = this.x - c.x;
      const dz = this.z - c.z;
      const lx = dx * c.cosA + dz * c.sinA;
      const lz = -dx * c.sinA + dz * c.cosA;
      if (Math.abs(lx) < c.length * 0.5 + 3.4 && Math.abs(lz) < c.width * 0.5 + 3.2 && !this.closed(this.courts.indexOf(c))) {
        found = c;
        break;
      }
    }

    if (found && found !== this.activeCourt) {
      this.enterCourt(found);
      this.camSmoothInit = false;
      this.velX = 0;
      this.velZ = 0;
      this.snapCameraToHoop(this.getAttackHoop(found));
      this.hintTimer = 5;
      this.giveBall();
    } else if (!found && this.activeCourt) {
      this.activeCourt = null;
      this.letGoOfShot();
      this.ballState = 'hidden';
      this.flight = null;
      this.dunk = null;
      this.hideShotVisuals();
    } else if (found && justEntered && this.ballState === 'hidden') {
      this.giveBall();
    }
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
    this.enterCourt(court);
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
    });
    if (link) {
      this.unlink = link.on((event, age) => this.game?.hear(event, age));
      this.rival = this.meetFriend(link);
    } else {
      this.rival = this.hireBot(opponent.look, opponent.level ?? botSkill(this.record()));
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
        cover: 0,
        dribble: 1,
        phase: 0,
        ball: this.ball.at,
      };
    }
    this.takePlaces(0);
    this.dressForPlace();
    const { won, lost } = this.record();
    this.isNew = won + lost < 2;
    this.say(`First to ${target}`, 'plain', this.isNew ? 1.2 : 2.8);
  }

  /** Stops without a winner. Does nothing when no game is on. */
  public endMatch(): void {
    if (!this.match) return;
    this.unlink?.();
    this.unlink = this.tell = this.game = this.rival = this.view = this.match = null;
    if (this.bot) this.bot.visible = false;
    this.rivalRing.visible = false;
    this.rivalRises = 0;
    this.stopPlay();
    this.giveBall();
  }

  /** A bot that looks like this. The one from the last game comes back if it does. */
  private hireBot(look: LookChoice, skill: number): HoopsBot {
    if (this.bot?.look.person !== look.person || this.bot.look.shirt !== look.shirt) {
      this.bot?.dispose();
      this.bot = new HoopsBot(this.scene, look);
      this.bot.onMove = () => this.getShaken();
    }
    this.bot.actor.hurry();
    this.bot.hire(skill);
    this.bot.visible = true;
    return this.bot;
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
    this.letGoOfShot();
    this.dunk = null;
    this.flight = null;
    this.crossoverTimer = this.crossPoseTimer = this.stepBackAnimTimer = this.stepBackFaceTimer = 0;
    this.stepBackWindowTimer = this.shotPoseTimer = this.blockPoseTimer = this.stealAnimTimer = this.fakeTimer = 0;
    this.shakenTimer = this.reachPenaltyTimer = 0;
    this.failedReaches = 0;
  }

  /** Both face to face at the top of the key, `ball` behind the arc. A friend's own device does the same. */
  private takePlaces(ball: Side): void {
    const { match, half, rival, bot, activeCourt } = this;
    this.stopPlay();
    this.jumpY = this.jumpVel = this.velX = this.velZ = this.speed = 0;
    const mine = ball === match!.side;
    const [own, theirs] = mine ? [TOP_OF_KEY, GUARD_SPOT] : [GUARD_SPOT, TOP_OF_KEY];
    this.x = half!.x(own, 0);
    this.z = half!.z(own, 0);
    const [tx, tz] = [half!.x(theirs, 0), half!.z(theirs, 0)];
    this.heading = Math.atan2(tx - this.x, -(tz - this.z));
    rival!.x = tx;
    rival!.z = tz;
    if (rival === bot) bot!.place(tx, tz, this.x, this.z);
    this.snapCameraToHoop(activeCourt!.hoops[0]);
    this.camSmoothInit = false;
  }

  private hearNews(news: HoopsNews): void {
    const { match, game, audio } = this;
    if (!match || !game) return;
    const { name } = match.opponent;
    const me = match.side;
    switch (news.type) {
      case 'check': {
        this.takePlaces(game.ball!);
        if (news.why === 'start') return;
        const what = { basket: '', out: 'Out of bounds · ', dead: 'Loose ball · ', clock: 'Shot clock · ', again: 'Check ball · ' }[news.why];
        const mine = game.ball === me;
        const whose = mine ? 'your ball' : `${name}’s ball`;
        return this.say(what ? what + whose : mine ? 'Your ball' : whose, 'plain', 1.3);
      }
      case 'play':
        if (news.why === 'start') audio.playWhistle();
        return;
      case 'shot':
        this.rivalRises = 0;
        return this.launch(game.flight!, game.shot!.hold, game.shot!.kind);
      case 'block':
        this.launch(game.flight!, 0, game.shot!.kind);
        audio.playRimClank();
        if (news.by !== me) return this.say(`${name} blocks it`, 'bad', 1.5);
        this.addTakeover(0.35);
        return this.say('Blocked', 'good', 1.7);
      case 'take':
        return this.hearTake(news.by === me, news.how);
      case 'cleared':
        return;
      case 'basket':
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
          : this.say(`${name} wins ${theirs}–${mine}`, 'bad', HOOPS.afterLast);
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
    const { name } = this.match!.opponent;
    this.stopPlay();
    this.ballState = mine ? 'mine' : 'theirs';
    this.rivalRises = 0;
    if (this.rival === this.bot) this.bot!.newBall();
    if (mine) this.addTakeover(how === 'steal' ? 0.32 : 0.15);
    if (how === 'steal') {
      this.audio.playDribble();
      this.say(mine ? 'Steal' : `${name} took it`, mine ? 'good' : 'bad', 1.5);
    } else this.say(mine ? 'Your rebound' : `${name}’s rebound`, mine ? 'good' : 'bad', 1.3);
  }

  /** The other player made a move with the ball. Up close it costs the player half a step. */
  private getShaken(): void {
    if (this.shakeProof > 0 || Math.hypot(this.x - this.rival!.x, this.z - this.rival!.z) > 2.7) return;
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
    if (this.ballState !== 'theirs' || !rival || rival.rising) return false;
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
    let half = isLayup ? 0.16 : this.isDeep(hoop) ? 0.092 : 0.118;
    // Leaning away keeps some of it out of the defender's reach
    const cover = isFadeaway ? this.contestPct * 0.55 : this.contestPct;
    if (cover > 0.12) half *= 1.0 - cover * 0.84;
    // Shooting right out of a step-back is easier
    if (this.stepBackWindowTimer > 0 && !isLayup) half *= 1.18;
    if (this.takeoverTimer > 0) half *= 1.35;
    return half;
  }

  /** Chance that a shot drops that was not quite right. */
  private luckOf(timing: Timing, isLayup: boolean, deep: boolean): number {
    if (timing === 'green') return 1;
    const open = isLayup ? 0.5 : deep ? 0.28 : 0.38;
    return open * (timing === 'miss' ? 0.12 : 1) * (1 - 0.8 * this.contestPct);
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

    this.attempts++;
    this.lastReleaseWasLayup = isLayup;
    this.lastReleaseWasFadeaway = isFadeaway;
    this.lastShotWasGreen = timing === 'green';
    // Smooth follow-through apex continuation from the jump-shot gather rise!
    this.jumpVel = isLayup ? 3.2 : isFadeaway ? 2.65 : 2.35;
    this.shotPoseTimer = RELEASE_S;
    if (isFadeaway) {
      // Athletic fade drift backward away from the hoop!
      this.crossoverBurstX = ((this.x - hoop.rimPos.x) / dist) * 4.4;
      this.crossoverBurstZ = ((this.z - hoop.rimPos.z) / dist) * 4.4;
      this.crossoverTimer = 0.28;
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
    const drops = Math.random() < this.luckOf(timing, isLayup, deep);
    const thrown = aimShot({ from, out, side, timing, late: err > 0, layup: isLayup, fadeaway: isFadeaway }, drops, Math.random);
    const kind = isLayup ? 'layup' : isFadeaway ? 'fadeaway' : 'jumper';
    this.letGoOfShot();
    this.shoot({ ...thrown, kind, points: deep ? 2 : 1, timing, hold: 0 });
  }

  /** The ball leaves the hand, in a game only if the rules say so. */
  private shoot(shot: HoopsShot): void {
    const { game, match, rival, bot } = this;
    if (!game || !match) {
      this.practicePoints = shot.points;
      return this.launch(shot, shot.hold, shot.kind);
    }
    game.shoot(match.side, shot);
    if (rival !== bot || !bot || game.phase !== 'air') return;
    const hoop = this.activeCourt!.hoops[0];
    const [rimX, rimZ] = [hoop.rimPos.x - this.x, hoop.rimPos.z - this.z];
    const [toX, toZ] = [bot.x - this.x, bot.z - this.z];
    bot.seesShot(shot.kind, shot.timing, shot.hold, Math.hypot(toX, toZ), rimX * toX + rimZ * toZ > 0);
  }

  /** From here on the ball flies by itself, after `hold` seconds in the hands of whoever dunks. */
  private launch(thrown: Throw, hold: number, kind: ShotKind): void {
    this.flight = new BallFlight(thrown);
    this.flights++;
    this.flightHold = hold;
    this.shotKind = kind;
    this.clankAt = -1;
    this.counted = false;
    this.returnIn = 0;
    this.ballState = 'air';
    this.ball.endTrail();
  }

  private startSlamDunk(hoop: BasketballHoop, isTurboDrive = false): void {
    this.attempts++;
    this.letGoOfShot();
    this.stamina = Math.max(0, this.stamina - 0.14);
    const dist = Math.hypot(this.x - hoop.rimPos.x, this.z - hoop.rimPos.z);
    // Showtime windmills on turbo and takeover drives, otherwise one after the other
    const cycleIdx = this.dunkStyleCounter++;
    const showtime = (this.takeoverTimer > 0 || (isTurboDrive && dist >= 2.7)) && cycleIdx % 2 === 1;
    const rotation: DunkStyle[] = ['tomahawk', 'twohand', 'windmill'];
    const style = showtime ? 'windmill' : rotation[cycleIdx % rotation.length];
    const run = new DunkRun(hoop, this.x, this.y, this.z, style, this.size);
    this.heading = run.heading;
    this.lastShotWasGreen = false;
    this.shoot({ ...SLAMMED, kind: 'dunk', points: 1, timing: 'green', hold: run.hold, style });
    if (this.ballState === 'air') this.dunk = run;
  }

  private countBasket(points: number): void {
    this.points += points;
    this.makes++;
    this.streak++;
    const { shotKind, flight } = this;
    this.addTakeover(shotKind === 'dunk' ? 0.3 : points === 2 ? 0.28 : 0.22);
    const touched = flight?.touched ?? 0;
    const how =
      shotKind === 'dunk'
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

  public update(
    dt: number,
    given: OnFootInputs,
    collider: SpatialColliderGrid,
    carX: number,
    carZ: number
  ): HoopsHudState {
    this.runTimers(dt);
    if (!this.active) {
      this.ring.visible = this.rivalRing.visible = false;
      return this.fillHud();
    }
    this.rival?.follow?.();
    this.game?.update(dt);
    const { game } = this;
    if (game && this.match) {
      const { seenBall } = game;
      this.ballState = seenBall === null ? 'air' : seenBall === this.match.side ? 'mine' : 'theirs';
    }
    // Nobody moves during a check, or while the other player is not there
    const still = game?.still ?? false;
    const inputs = still ? NO_INPUT : given;

    if (this.dunk) this.flyToRim(dt);
    else this.play(dt, inputs, still, collider, carX, carZ);

    if (this.activeCourt && !this.suppressBasketball) {
      this.updateRival(dt, this.getAttackHoop(this.activeCourt));
      this.showRings();
    } else {
      this.ring.visible = this.rivalRing.visible = false;
    }
    return this.fillHud();
  }

  /** Puts the ball where it is now. Call once friends have moved as well, since it may be in their hands. */
  public placeBall(dt: number): void {
    if (!this.active || !this.activeCourt || this.suppressBasketball) return;
    this.root.updateMatrixWorld(true);
    this.moveBall(this.game?.waiting ? 0 : dt, this.getAttackHoop(this.activeCourt));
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
    this.shakenTimer = less(this.shakenTimer);
    this.shakeProof = less(this.shakeProof);
    this.blockPoseTimer = less(this.blockPoseTimer);
    this.dunkCameraKick = less(this.dunkCameraKick);
    this.shotPoseTimer = less(this.shotPoseTimer);
    this.fakeTimer = less(this.fakeTimer);
    this.rivalRises = less(this.rivalRises);
    this.hintTimer = less(this.hintTimer);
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
    this.rig.leftArmPivot.rotation.x = this.rig.rightArmPivot.rotation.x = -2.7;
    this.root.position.set(this.x, this.y + this.jumpY, this.z);
    this.root.rotation.y = -this.heading;
    this.humanActor.update({ dt, anim: 'idle', sportsPose: 'dunk', posePhase: run.phase, dunkStyle: run.style });
    if (slam && !this.game?.blocked) {
      this.dunkCameraKick = 0.28;
      this.audio.playRimClank();
    }
    if (run.done) {
      this.dunk = null;
      this.jumpVel = 0;
    }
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
    const { defending } = this;

    if (this.activeCourt && !this.suppressBasketball) {
      const hoop = this.getAttackHoop(this.activeCourt);
      this.defensiveClamp = defending && inputs.sprint;
      if (specialPressed && defending) this.reachIn();
      else if (specialPressed && this.ballState === 'mine' && !this.charging) this.shakeDefender(hoop, inputs.backward);
      this.moveOnCourt(dt, inputs, still, hoop, defending);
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
      }
    }
    if (this.game?.phase === 'over' && this.game.shooter === this.match!.side) {
      // The winner throws up both arms and hops
      this.blockPoseTimer = 0.1;
      if (this.jumpY === 0) this.jumpVel = CHEER_HOP;
    }

    // Detect if player stepped onto or left any of Revere's 12 basketball courts
    this.detectCourtAndBall(false);
    this.dressForPlace();
    this.shootAndJump(dt, inputs, jumpBlockPressed);

    this.root.position.set(this.x, this.y + this.jumpY, this.z);
    this.humanActor.heightOffFloor = this.jumpY;
    this.root.rotation.y = -this.heading;
    this.animate(dt);
  }

  /** Q on defense: a swipe at the ball. */
  private reachIn(): void {
    if (this.stealCooldown > 0 || this.ballState !== 'theirs') return;
    this.stealAnimTimer = REACH_S;
    this.stealCooldown = 0.85;
    this.stamina = Math.max(0, this.stamina - 0.14);
    if (this.stealOpen) this.game!.steal(this.match!.side);
    else this.missReach();
  }

  /** Q with the ball: a crossover, or a step-back with "back" held. Either can send the defender the wrong way. */
  private shakeDefender(hoop: BasketballHoop, stepBack: boolean): void {
    if (this.crossoverCooldown > 0 || this.stamina <= 0.08) return;
    this.dribbleHand = this.dribbleHand === 1 ? -1 : 1;
    this.crossoverTimer = 0.32;
    if (stepBack) {
      this.stepBackAnimTimer = STEPBACK_S;
      this.stepBackFaceTimer = 0.72;
      this.crossoverCooldown = 0.62;
      this.stepBackWindowTimer = 0.72;
      this.stamina = Math.max(0, this.stamina - 0.15);
      const awayX = this.x - hoop.rimPos.x;
      const awayZ = this.z - hoop.rimPos.z;
      const dAway = Math.hypot(awayX, awayZ) || 1;
      this.crossoverBurstX = (awayX / dAway) * 8.6;
      this.crossoverBurstZ = (awayZ / dAway) * 8.6;
    } else {
      this.crossPoseTimer = CROSS_POSE_S;
      this.stepBackAnimTimer = 0;
      this.crossoverCooldown = 0.58;
      this.stamina = Math.max(0, this.stamina - 0.14);
      // To the side of the hand the ball goes to, as seen by the camera
      this.crossoverBurstX = -this.courtCamAnchorDirZ * this.dribbleHand * 9.0;
      this.crossoverBurstZ = this.courtCamAnchorDirX * this.dribbleHand * 9.0;
    }
    this.audio.playDribble();
    const { rival, bot } = this;
    this.game?.show(stepBack ? 'stepback' : 'cross');
    const away = rival ? Math.hypot(this.x - rival.x, this.z - rival.z) : 9;
    if (rival && rival === bot && bot.bites(away)) {
      this.addTakeover(0.18);
      this.say(stepBack ? 'Wide open' : 'Ankle breaker', 'great', 1.2);
    } else {
      this.say(stepBack ? 'Step-back' : 'Crossover', 'plain', 0.8);
    }
  }

  private moveOnCourt(dt: number, inputs: OnFootInputs, still: boolean, hoop: BasketballHoop, defending: boolean): void {
    const { rival } = this;
    const inFwd = (inputs.forward ? 1 : 0) - (inputs.backward ? 1 : 0);
    const inRight = (inputs.right ? 1 : 0) - (inputs.left ? 1 : 0);
    const camFwdX = this.courtCamAnchorDirX;
    const camFwdZ = this.courtCamAnchorDirZ;
    let moveX = camFwdX * inFwd - camFwdZ * inRight;
    let moveZ = camFwdZ * inFwd + camFwdX * inRight;
    const mLen = Math.hypot(moveX, moveZ);
    if (mLen > 0.01) {
      moveX /= mLen;
      moveZ /= mLen;
    }

    // Turbo drains and recovers
    const turboWanted = inputs.sprint && !defending && mLen > 0.05 && this.stamina > 0.04;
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
    if (this.charging) maxSpeed *= 0.22;
    if (rival && !defending && this.bumpsInto(rival, moveX, moveZ)) maxSpeed *= 0.45;
    if (this.reachPenaltyTimer > 0) maxSpeed *= 0.4;
    if (this.shakenTimer > 0) maxSpeed *= 0.55;

    this.wantedSpeed = mLen > 0.05 ? maxSpeed : 0;

    let targetVx = moveX * maxSpeed + (this.crossoverTimer > 0 ? this.crossoverBurstX : 0);
    let targetVz = moveZ * maxSpeed + (this.crossoverTimer > 0 ? this.crossoverBurstZ : 0);

    // Lock-in defense: holding Shift shades & locks you onto the ball-handler's hip between them and the hoop
    if (this.defensiveClamp && this.shakenTimer <= 0 && rival && this.ballState === 'theirs') {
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

    // Smooth footwork inertia (snappy first-step launch + athletic deceleration instead of instant digital steps!)
    const hasMove = mLen > 0.05 || this.crossoverTimer > 0 || this.defensiveClamp;
    const accelRate = this.crossoverTimer > 0 ? 24.0 : hasMove ? 18.5 : 13.5;
    const vLerp = Math.min(1, dt * accelRate);
    this.velX = still ? 0 : this.velX + (targetVx - this.velX) * vLerp;
    this.velZ = still ? 0 : this.velZ + (targetVz - this.velZ) * vLerp;
    this.x += this.velX * dt;
    this.z += this.velZ * dt;
    this.speed = Math.hypot(this.velX, this.velZ);

    if (defending && rival) {
      // Face the ball-handler squarely in a defensive stance
      const defAngle = Math.atan2(rival.x - this.x, -(rival.z - this.z));
      this.heading += shortestAngleDiff(this.heading, defAngle) * Math.min(1, dt * 14);
    } else if (this.charging || this.stepBackFaceTimer > 0) {
      const aimAngle = Math.atan2(hoop.rimPos.x - this.x, -(hoop.rimPos.z - this.z));
      this.heading += shortestAngleDiff(this.heading, aimAngle) * Math.min(1, dt * 13);
    } else if (mLen > 0.05) {
      const moveHeading = Math.atan2(moveX, -moveZ);
      this.heading += shortestAngleDiff(this.heading, moveHeading) * Math.min(1, dt * 11);
    } else {
      const aimAngle = Math.atan2(hoop.rimPos.x - this.x, -(hoop.rimPos.z - this.z));
      this.heading += shortestAngleDiff(this.heading, aimAngle) * Math.min(1, dt * 4.5);
    }
  }

  /** A defender who got in front in time stops a run at the basket. */
  private bumpsInto(rival: Rival, moveX: number, moveZ: number): boolean {
    if (this.ballState !== 'mine' || rival.stunned > 0) return false;
    const [toX, toZ] = [rival.x - this.x, rival.z - this.z];
    const away = Math.hypot(toX, toZ);
    return away < 1.2 && moveX * toX + moveZ * toZ > 0.5 * away;
  }

  /** Standard third-person neighborhood walking, off the courts. */
  private walk(dt: number, inputs: OnFootInputs): void {
    const turnRate = 2.7;
    if (inputs.left) this.heading -= turnRate * dt;
    if (inputs.right) this.heading += turnRate * dt;

    let moveDir = 0;
    if (inputs.forward) moveDir += 1;
    if (inputs.backward) moveDir -= 0.72;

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

    const { rival, bot, half } = this;
    if (!rival || !half) return;
    const [nx, nz] = [rival.x - this.x, rival.z - this.z];
    const apart = Math.hypot(nx, nz);
    if (apart > 0.001 && apart < BODY_M) {
      // A friend stands where their own device says. The bot gives way too, more so when the player stands firm
      const standsFirm = this.bumpsInto(rival, nx, nz);
      const share = rival !== bot || standsFirm ? 1 : this.defensiveClamp && this.ballState === 'theirs' ? 0.18 : 0.5;
      const push = (BODY_M - apart) / apart;
      this.x -= nx * push * share;
      this.z -= nz * push * share;
      if (rival === bot) {
        bot.x += nx * push * (1 - share);
        bot.z += nz * push * (1 - share);
      }
    }
    const [out, side] = [half.out(this.x, this.z), half.side(this.x, this.z)];
    const [inOut, inSide] = [half.holdOut(out), half.holdSide(side)];
    if (inOut !== out || inSide !== side) {
      this.x = half.x(inOut, inSide);
      this.z = half.z(inOut, inSide);
    }
  }

  private shootAndJump(dt: number, inputs: OnFootInputs, jumpBlockPressed: boolean): void {
    const shootJustPressed = inputs.shoot && !this.prevShootInput;
    const shootJustReleased = !inputs.shoot && this.prevShootInput;
    this.prevShootInput = inputs.shoot;
    const onCourt = Boolean(this.activeCourt) && !this.suppressBasketball;

    if (onCourt && this.ballState === 'air') this.reachForBall();
    if (onCourt && this.ballState === 'mine') {
      this.playWithBall(dt, inputs, shootJustPressed, shootJustReleased, jumpBlockPressed);
    } else if (!this.suppressBasketball && (jumpBlockPressed || shootJustPressed)) {
      if (this.jumpY <= 0.05) {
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
    if (!flight || flight.scored) return;
    const near = Math.hypot(ball.at.x - this.x, ball.at.z - this.z);
    // A dunk comes down to the hands that wait for it
    const low = ball.at.y <= this.y + this.jumpY * 0.75 + (this.inDunkersHands ? 3 : 2.35);
    const handsUp = (this.blockPoseTimer > 0 || this.jumpY > 0.25) && low;
    if (game && match) {
      const side = match.side;
      if (game.loose) {
        if ((handsUp && near < REBOUND_REACH_M) || (near < PICK_UP_M && ball.at.y < this.floorY + PICK_UP_HIGH_M)) game.grab(side);
      } else if (handsUp && game.shooter !== side && near < BLOCK_REACH_M && flight.t < 0.95 && this.triedToBlock !== this.flights) {
        this.triedToBlock = this.flights;
        if (Math.random() < this.blockChance()) game.block(side, this.inDunkersHands ? game.flightT : this.flightHold + flight.t);
      }
      return;
    }
    if (flight.t < 0.45) return;
    if ((handsUp && near < REBOUND_REACH_M) || (flight.t > 0.55 && near < PICK_UP_M && ball.at.y < this.floorY + PICK_UP_HIGH_M)) {
      this.giveBall();
      if (flight.touched) this.say('Rebound', 'good', 1.1);
    }
  }

  /** Being close helps, and so does being near the top of the jump. */
  private blockChance(): number {
    const rival = this.rival!;
    const close = THREE.MathUtils.clamp(1 - (Math.hypot(rival.x - this.x, rival.z - this.z) - 0.8) / 0.9, 0, 1);
    const timed = THREE.MathUtils.clamp(1.2 - Math.abs(this.jumpVel) / 5, 0.3, 1);
    return (this.shotKind === 'dunk' ? 0.8 : this.shotKind === 'layup' ? 0.55 : 0.42) * close * timed;
  }

  private playWithBall(
    dt: number,
    inputs: OnFootInputs,
    shootJustPressed: boolean,
    shootJustReleased: boolean,
    jumpBlockPressed: boolean
  ): void {
    const { game, match } = this;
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
    const isDrivingDunk =
      (inputs.sprint && this.stamina > 0.05 && this.speed > 2.0 && distRim < (game ? 3.8 : 4.35)) ||
      distRim < 2.55;
    const isDrivingLayup = !isDrivingDunk && distRim < 3.65 && (inputs.sprint || this.speed > 2.2);
    const isFadeaway = !isDrivingDunk && !isDrivingLayup && inputs.backward && distRim >= 3.2;

    if (shootJustPressed) {
      if (isDrivingDunk && this.canDunk(hoop, distRim)) return this.startSlamDunk(hoop, inputs.sprint);
      this.charging = true;
      this.chargeTime = 0;
      this.isChargingLayup = isDrivingLayup || isDrivingDunk;
      this.isChargingFadeaway = isFadeaway;
      this.shotMeter = 0;
      this.meterFeedbackTimer = 0;
      this.meterFeedback = '';
      game?.show('rise');
    }
    if (this.charging) {
      this.chargeTime += dt;
      this.shotMeter += dt * (this.isChargingLayup ? 1.36 : 1.08);
      // Jump-shot gather & rise: the player smoothly rises toward the jump apex as the meter enters the green zone
      const riseProgress = THREE.MathUtils.clamp((this.shotMeter - 0.16) / 0.58, 0, 1);
      const risePeak = this.isChargingLayup ? 0.52 : this.isChargingFadeaway ? 0.44 : 0.38;
      this.jumpY = Math.sin(riseProgress * Math.PI * 0.5) * risePeak;
      this.jumpVel = 0;
      if (this.isChargingLayup && distRim > 0.9) {
        // Smooth finger-roll glide toward the basket during layup charge
        this.x += ((hoop.rimPos.x - this.x) / distRim) * 2.8 * dt;
        this.z += ((hoop.rimPos.z - this.z) / distRim) * 2.8 * dt;
      }
      if (shootJustReleased && this.shotMeter < FAKE) {
        // A quick tap: up go the arms, but the ball stays
        this.letGoOfShot();
        this.jumpVel = -0.01;
        this.fakeTimer = FAKE_S;
        this.hintTimer = 3;
        game?.show('fake');
      } else if (shootJustReleased || this.shotMeter >= 1.0) {
        this.shotMeter = Math.min(1.0, this.shotMeter);
        this.releaseShot(this.isChargingLayup, this.isChargingFadeaway);
      }
    } else if (jumpBlockPressed && this.jumpY === 0) {
      // E with the ball: dunk when near the rim, otherwise an athletic vertical hop
      if (distRim < 3.95 && this.canDunk(hoop, distRim)) this.startSlamDunk(hoop, inputs.sprint);
      else this.jumpVel = 5.5;
    }
  }

  /** Nobody dunks through somebody who stands in the way, or in a crowd without a run-up. */
  private canDunk(hoop: BasketballHoop, distRim: number): boolean {
    const { rival } = this;
    if (!rival || rival.stunned > 0) return true;
    const [toX, toZ] = [rival.x - this.x, rival.z - this.z];
    const away = Math.hypot(toX, toZ);
    if (this.speed < 3 && away < 1.8) return false;
    const ahead = ((hoop.rimPos.x - this.x) * toX + (hoop.rimPos.z - this.z) * toZ) / Math.max(0.05, distRim * away);
    return away > 2 || ahead < (away > 1.3 ? 0.35 : 0);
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
    // On the street the body always faces the way it walks, so only signed speed matters
    const ahead = onCourt ? this.velX * fwdX + this.velZ * fwdZ : this.speed;
    const aside = onCourt ? -this.velX * fwdZ + this.velZ * fwdX : 0;

    let anim: HumanAnimClipName = 'idle';
    let animSpeed = 1.0;
    let sportsPose: SportsPoseMode = 'none';
    let posePhase = this.dribblePhase;
    let isFadeaway = false;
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

    if (this.jumpY > 0.08) {
      const isCleanAirPose = this.charging || this.shotPoseTimer > 0 || this.blockPoseTimer > 0 || holdsBall;
      anim = isCleanAirPose ? 'idle' : 'jump';
      this.locoAnim = this.dribbleAnim = anim;
      if (this.blockPoseTimer > 0) sportsPose = 'defense_block';
      else if (this.shotPoseTimer > 0) lettingGo();
      else if (this.charging) goingUp();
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
      ({ anim, animSpeed } = pickLocomotion(ahead, aside, this.locoAnim));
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
          if (this.stepBackAnimTimer > 0) {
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
            posePhase = 1 - this.crossoverTimer / 0.32;
          } else {
            sportsPose = this.dribbleHand === 1 ? 'dribble_right' : 'dribble_left';
          }
        }
        this.dribbleAnim = anim;
      }
    }
    this.humanActor.update({
      dt,
      anim,
      animSpeed,
      sportsPose,
      posePhase,
      posePower: this.shotMeter,
      poseSide: this.dribbleHand,
      isFadeaway,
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
    const { rival, bot, game, match } = this;
    if (!rival || !game || !match) {
      this.contestPct = this.coverPct = 0;
      return;
    }
    const away = Math.hypot(this.x - rival.x, this.z - rival.z);
    // How well the player covers the one with the ball
    const rimX = hoop.rimPos.x - rival.x;
    const rimZ = hoop.rimPos.z - rival.z;
    const between =
      (rimX * (this.x - rival.x) + rimZ * (this.z - rival.z)) / (Math.max(0.05, Math.hypot(rimX, rimZ)) * Math.max(0.05, away));
    const inFront = THREE.MathUtils.clamp((between + 0.35) / 1.15, 0.25, 1.0);
    const near = THREE.MathUtils.clamp((2.85 - away) / 1.6, 0, 1);
    const stance = this.defensiveClamp && away < 2.5 ? 0.1 : 0;
    const hands = (this.blockPoseTimer > 0 || this.jumpY > 0.15) && away < 2.7 ? 0.4 : 0;
    this.coverPct = this.ballState === 'theirs' ? THREE.MathUtils.clamp((near * 0.5 + stance + hands) * inFront, 0, 1) : 0;

    if (rival === bot) this.runBot(dt, bot);
    else rival.stunned = 0;

    // And how well they cover the player
    this.contestPct = this.ballState === 'mine' && rival.stunned <= 0 ? this.contestBy(rival, hoop) : 0;
  }

  private contestBy(rival: Rival, hoop: BasketballHoop): number {
    const [toX, toZ] = [rival.x - this.x, rival.z - this.z];
    const away = Math.hypot(toX, toZ);
    if (away >= 2.45) return 0;
    const [rimX, rimZ] = [hoop.rimPos.x - this.x, hoop.rimPos.z - this.z];
    const ahead = (rimX * toX + rimZ * toZ) / Math.max(0.05, Math.hypot(rimX, rimZ) * away);
    // From behind they only bother a little
    const inFront = THREE.MathUtils.clamp((ahead + 0.7) / 1.1, 0.3, 1);
    const hands = rival.jump > 0.15 ? 0.15 : 0;
    return THREE.MathUtils.clamp(((2.45 - away) / 1.45) * inFront + hands, 0, 1);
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
    view.dribble = this.ballState === 'mine' ? this.dribbleHeight(this.humanActor) : 1;
    view.phase = this.dribblePhase;
    bot.update(this.game!.waiting ? 0 : dt, view);
  }

  // The ball

  private moveBall(dt: number, hoop: BasketballHoop): void {
    const { ball, rival, ballState, floorY } = this;
    if (ballState === 'hidden') return;
    if (ballState === 'air' && !this.stillHeld(dt, hoop)) return this.fly(dt, hoop);
    if (ballState === 'mine') this.carry(dt, 'me', this.humanActor, this.x, this.y + this.jumpY, this.z, this.heading);
    else if (ballState === 'theirs') this.carry(dt, 'them', rival!.actor, rival!.x, floorY + rival!.jump, rival!.z, rival!.heading);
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

  /** Puts the ball where somebody's hands have it, or into their dribble. Their last pose says how they hold it. */
  private carry(
    dt: number,
    who: 'me' | 'them',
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

  /** Moves a shot on, and looks after the ball when shooting around alone. */
  private fly(dt: number, hoop: BasketballHoop): void {
    const { flight, game, ball, floorY } = this;
    if (!flight) return;
    // In step with the game's clock. A shot from another device starts late and catches up on its way
    const late = game ? Math.max(0, game.flightT - this.flightHold - flight.t) : dt;
    const touched = flight.advance(Math.min(late, dt * (1 + Math.min(1, late * 5))));
    const [out, side, up] = flight.shown(_shown);
    const half = this.halfOf(this.activeCourt!, hoop);
    ball.at.set(half.x(out, side), hoop.rimPos.y + up, half.z(out, side));
    ball.glide(dt, this.flights, 'flight', 4.5);
    ball.show(floorY, dt * -11.5, dt * 0.4);
    ball.hideAim();
    if (up > 0.25 - hoop.rimPos.y + floorY) {
      const mine = !game || game.shooter === this.match?.side;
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
    if (!game) this.watchPractice(dt, touched);
  }

  /** A dunk is on its way up, with the ball. */
  private get inDunkersHands(): boolean {
    return this.flightHold > 0 && this.flight?.t === 0;
  }

  /** Keeps the ball of a shot in the hands until they let go of it. A dunk takes it all the way up to the rim. */
  private stillHeld(dt: number, hoop: BasketballHoop): boolean {
    const { flight, game, match, rival, bot, floorY } = this;
    if (flight?.t !== 0 || game?.blocked) return false;
    const own = !game || game.shooter === match!.side;
    const run = own ? this.dunk : rival === bot ? bot!.dunk : null;
    const friend = own || rival === bot ? null : rival!.actor;
    if (run ? run.slammed : !friend || this.hasLetGo(friend.lastPose)) return false;

    if (own) this.carry(dt, 'me', this.humanActor, this.x, this.y + this.jumpY, this.z, this.heading);
    else this.carry(dt, 'them', rival!.actor, rival!.x, floorY + rival!.jump, rival!.z, rival!.heading);
    if (run) run.pullToRim(this.ball.at);
    return true;
  }

  /** A friend is seen a moment late, so their shot waits until they are seen letting go of it. */
  private hasLetGo({ sportsPose, posePhase = 0 }: RiggedHumanPoseInput): boolean {
    if (this.game!.flightT > this.flightHold + 0.45) return true;
    return sportsPose === 'shoot_release' || ((sportsPose === 'layup' || sportsPose === 'dunk') && posePhase >= SLAM);
  }

  /** Shooting around alone: counts baskets and brings the ball back. */
  private watchPractice(dt: number, touched: number): void {
    const flight = this.flight!;
    if (flight.scored && !this.counted) {
      this.counted = true;
      this.returnIn = 1.55;
      this.countBasket(this.practicePoints);
    } else if (touched & TOUCH.floor && !this.counted && this.returnIn <= 0) {
      this.streak = 0;
      this.returnIn = 2.6;
      if (!(flight.touched & (TOUCH.rim | TOUCH.board))) this.say('Air ball', 'bad', 1.1);
    }
    if (this.returnIn > 0 && (this.returnIn -= dt) <= 0) this.giveBall();
  }

  private showRings(): void {
    const { rival, floorY } = this;
    this.ring.visible = true;
    this.ring.position.set(this.x, floorY + 0.015, this.z);
    this.ring.material.color.setHex(this.takeoverTimer > 0 ? 0xfbbf24 : this.defensiveClamp ? 0x22d3ee : 0x3b82f6);
    this.rivalRing.visible = rival !== null;
    if (!rival) return;
    this.rivalRing.position.set(rival.x, floorY + 0.015, rival.z);
    // Gold when they go up for a shot, green while the ball can be poked away, cyan while they are covered
    const covered = this.defensiveClamp && this.ballState === 'theirs' && Math.hypot(this.x - rival.x, this.z - rival.z) < 2.25;
    const up = this.ballState === 'theirs' && rival.rising;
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
    hud.points = this.points;
    hud.streak = this.streak;
    hud.makes = this.makes;
    hud.attempts = this.attempts;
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
      this.matchHud.name = match.opponent.name;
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
    buttons.now = null;
    hud.advice = null;
    if (!hoop) return;
    if (game && match && this.isNew && game.countdown > 0) hud.advice = match.side === 0 ? 'shoot' : 'guard';
    if (hud.defending) {
      buttons.shoot = 'Block';
      buttons.special = 'Steal';
      buttons.turbo = 'Guard';
      if (this.ballState === 'theirs' && !game!.still) this.adviseDefense();
      return;
    }
    if (this.ballState === 'air') {
      buttons.shoot = 'Jump';
      if (game?.loose) hud.advice = 'rebound';
      return;
    }
    const dunks = distRim < 2.55 || (distRim < 3.95 && this.speed > 2);
    if (dunks && this.canDunk(hoop, distRim)) buttons.shoot = 'Dunk';
    else if (distRim < 3.65 && this.speed > 2.2) buttons.shoot = 'Layup';
    if (!game && this.hintTimer > 0) hud.advice = 'shoot';
    if (game?.phase !== 'live' || this.ballState !== 'mine') return;
    if (game.mustClear) hud.advice = 'clear';
    else hud.advice = this.contestPct >= 0.65 ? 'covered' : this.contestPct >= 0.25 ? 'contested' : 'open';
  }

  private adviseDefense(): void {
    const { hud } = this;
    const { buttons } = hud;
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
