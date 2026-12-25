import * as THREE from 'three';
import { BuiltBasketballCourt, BasketballHoop } from './parksAndCourts';
import { SpatialColliderGrid } from './cityBuilder';
import { DrivingAudio } from './audio';
import { CameraTargetOverride } from './cameraRig';
import { BOARD_BOUNCE, BOARD_CONTACT_GAP, solveBankShot } from './bankShot';
import { pickDribble, pickGuardStep, pickLocomotion } from './locomotion';
import { DunkStyle, HumanAnimClipName, RiggedHumanActor, SportsPoseMode } from './humanCharacter';
import { readBest, saveChoice } from './savedChoice';
import { StrokeName, V3 } from './tennisStrokes';
import { makeActor } from './looks';
import type { LookChoice } from '../net/protocol';
import type { MatchCallbacks, MatchLink, MatchSetup, SportEngine } from './sportMatch';

const _shotStartScratch = new THREE.Vector3();
const _shotTargetScratch = new THREE.Vector3();
const _handPosScratch = new THREE.Vector3();
const _otherHandPosScratch = new THREE.Vector3();

export type BasketballMode = 'free' | 'shootout' | '1v1' | '3pt' | 'world';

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

export interface BasketballHudState {
  onCourt: boolean;
  courtName: string;
  neighborhood: string;
  mode: BasketballMode;
  possession: 'player' | 'ai' | 'loose';
  holdingBall: boolean;
  charging: boolean;
  shotMeter: number; // 0..1
  greenMin: number;
  greenMax: number;
  isThreeRange: boolean;
  shotTypeLabel: string;
  stamina: number; // 0..1 2K Turbo bar
  takeover: number; // 0..1 2K Takeover bar
  takeoverActive: boolean;
  defensiveClamp: boolean;
  contestLabel: string;
  score: number;
  aiScore: number;
  bestScore: number;
  streak: number;
  makes: number;
  attempts: number;
  shootoutActive: boolean;
  shootoutTime: number;
  spotProgress: string;
  contested: boolean;
  callout: string;
  calloutColor: string;
  nearCar: boolean;
  // NBA 2K27 on-player curved arc meter feedback & world anchor height
  meterAnchorY: number;
  meterFeedback: '' | 'green' | 'early' | 'late' | 'miss';
  meterFeedbackLabel: string;
  meterFeedbackTimer: number;
  meterDisplayValue: number;
  meterDisplayGreenMin: number;
  meterDisplayGreenMax: number;
  meterDisplayLabel: string;
}

type BallState = 'hidden' | 'held' | 'airborne' | 'ai_held';
type ShotOwner = 'player' | 'ai';
type ShotKind = 'jumper' | 'fadeaway' | 'layup' | 'dunk';

interface ActiveShotMeta {
  owner: ShotOwner;
  hoop: BasketballHoop;
  points: number;
  kind: ShotKind;
  scored: boolean;
  blocked?: boolean;
  hitRim: boolean;
  hitBoard: boolean;
  isMoneyBall: boolean;
  prevY: number;
  age: number;
}

interface DunkAnim {
  hoop: BasketballHoop;
  startX: number;
  startZ: number;
  targetX: number;
  targetZ: number;
  elapsed: number;
  duration: number;
  slammed: boolean;
  style: DunkStyle;
  peakY: number;
}

interface CharacterRig {
  root: THREE.Group;
  body: THREE.Group;
  leftLegPivot: THREE.Group;
  rightLegPivot: THREE.Group;
  leftArmPivot: THREE.Group;
  rightArmPivot: THREE.Group;
}

export const BALL_RADIUS = 0.125;
const RIM_RADIUS = 0.23;
const RIM_TUBE_RADIUS = 0.018;
const GRAVITY = 11.4;
const STEAL_REACH_M = 2.0;
/** How far a jumping player can really get a hand to the ball, with a little forgiveness. */
const BLOCK_REACH_M = 1.6;
const REBOUND_REACH_M = 1.9;
const AI_GATHER_S = 0.5;
const AI_STEPBACK_S = 0.3;
/** How long a crossover takes to watch. The burst of speed that beats a defender is shorter. */
const CROSS_POSE_S = 0.4;
const CROSS_POSE_RATE = 1.35;

export function createBasketballTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d85b18';
  ctx.fillRect(0, 0, W, H);
  let s = 4421;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 2400; i++) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,180,100,0.12)' : 'rgba(90,26,4,0.15)';
    ctx.fillRect(rnd() * W, rnd() * H, 2, 2);
  }
  ctx.strokeStyle = '#181412';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, H * 0.5);
  ctx.lineTo(W, H * 0.5);
  ctx.moveTo(W * 0.25, 0);
  ctx.lineTo(W * 0.25, H);
  ctx.moveTo(W * 0.75, 0);
  ctx.lineTo(W * 0.75, H);
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(W * 0.5, H * 0.5, W * 0.22, H * 0.36, 0, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildHooperRig(jerseyHex: number, trimHex: number, skinHex: number, shortsHex: number): CharacterRig {
  const root = new THREE.Group();
  const body = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({ color: skinHex, roughness: 0.72 });
  const jerseyMat = new THREE.MeshStandardMaterial({ color: jerseyHex, roughness: 0.65 });
  const trimMat = new THREE.MeshStandardMaterial({ color: trimHex, roughness: 0.55 });
  const shortsMat = new THREE.MeshStandardMaterial({ color: shortsHex, roughness: 0.78 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.65 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x1e1612, roughness: 0.85 });

  const shadowGeom = new THREE.CircleGeometry(0.42, 14);
  shadowGeom.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(
    shadowGeom,
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false })
  );
  shadow.position.y = 0.025;
  root.add(shadow);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.145, 0.48, 12), jerseyMat);
  torso.position.y = 1.15;
  torso.scale.set(1.12, 1, 0.72);
  torso.castShadow = true;
  body.add(torso);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.07, 0.25), trimMat);
  stripe.position.y = 1.24;
  body.add(stripe);

  const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.26, 5, 8), jerseyMat);
  shoulders.rotation.z = Math.PI / 2;
  shoulders.position.y = 1.37;
  body.add(shoulders);

  const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.092, 0.12, 5, 8), shortsMat);
  pelvis.rotation.z = Math.PI / 2;
  pelvis.position.y = 0.89;
  body.add(pelvis);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.11, 8), skinMat);
  neck.position.y = 1.44;
  body.add(neck);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.112, 12, 10), skinMat);
  head.position.y = 1.58;
  head.scale.set(0.95, 1.04, 0.98);
  head.castShadow = true;
  body.add(head);

  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.118, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
    hairMat
  );
  hair.position.y = 1.6;
  body.add(hair);

  const band = new THREE.Mesh(new THREE.TorusGeometry(0.106, 0.014, 6, 14), trimMat);
  band.rotation.x = Math.PI / 2;
  band.position.y = 1.615;
  body.add(band);

  const makeLeg = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.105, 0.88, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.24, 5, 8), shortsMat);
    thigh.position.y = -0.2;
    thigh.castShadow = true;
    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.28, 5, 8), skinMat);
    calf.position.y = -0.54;
    calf.castShadow = true;
    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.12, 4, 8), shoeMat);
    shoe.rotation.x = Math.PI / 2;
    shoe.position.set(0, -0.82, -0.045);
    const accent = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.03, 0.2), soleMat);
    accent.position.set(0, -0.855, -0.045);
    pivot.add(thigh, calf, shoe, accent);
    return pivot;
  };
  const leftLegPivot = makeLeg(-1);
  const rightLegPivot = makeLeg(1);
  body.add(leftLegPivot, rightLegPivot);

  const makeArm = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 0.23, 1.36, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.19, 4, 8), skinMat);
    upper.position.y = -0.15;
    upper.castShadow = true;
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.19, 4, 8), skinMat);
    fore.position.set(0, -0.37, -0.04);
    fore.rotation.x = 0.22;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), skinMat);
    hand.position.set(0, -0.51, -0.07);
    pivot.add(upper, fore, hand);
    return pivot;
  };
  const leftArmPivot = makeArm(-1);
  const rightArmPivot = makeArm(1);
  body.add(leftArmPivot, rightArmPivot);

  root.add(body);
  root.visible = false;
  return { root, body, leftLegPivot, rightLegPivot, leftArmPivot, rightArmPivot };
}

function shortestAngleDiff(from: number, to: number): number {
  let d = (to - from + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

export class PlayerOnFoot implements SportEngine {
  public active = false;
  public x = 0;
  public y = 0.24;
  public z = 0;
  public heading = 0;
  public speed = 0;
  public activeCourt: BuiltBasketballCourt | null = null;
  public match: MatchSetup | null = null;

  // Player rig + optional tennis racket holder (attached by TennisEngine in Cycle 10)
  public rig: CharacterRig;
  private root: THREE.Group;
  private body: THREE.Group;
  private leftLegPivot: THREE.Group;
  private rightLegPivot: THREE.Group;
  private leftArmPivot: THREE.Group;
  private rightArmPivot: THREE.Group;

  // Realistic downloaded Ready Player Me rigged human characters (replace stick rigs once loaded!)
  public humanActor: RiggedHumanActor;
  private aiHumanActor: RiggedHumanActor;
  private playerCourtRing: THREE.Mesh;
  private playerCourtRingMat: THREE.MeshBasicMaterial;
  private aiCourtRing: THREE.Mesh;
  private aiCourtRingMat: THREE.MeshBasicMaterial;

  // Live 3D Basketball & real physics state
  private ballMesh: THREE.Mesh;
  private ballMat: THREE.MeshStandardMaterial;
  private ballShadow: THREE.Mesh;
  private ballState: BallState = 'hidden';
  private ballPos = new THREE.Vector3();
  // Lets the ball glide into the hands when the way it is held changes, see glideBall()
  private ballGrip = '';
  private ballLast = new THREE.Vector3();
  private ballGlide = new THREE.Vector3();
  private ballVel = new THREE.Vector3();
  private ballSpinX = 0;
  private ballSpinZ = 0;
  private activeShot: ActiveShotMeta | null = null;
  private dunkAnim: DunkAnim | null = null;
  private dunkStyleCounter = 0;
  private autoReturnTimer = 0;
  private lastRimClankAge = -1;

  // NBA 2K Offense Dribble Bag & Defense Mechanics state
  private dribbleHand: 1 | -1 = 1;
  private crossoverTimer = 0;
  private crossPoseTimer = 0;
  private crossoverCooldown = 0;
  private crossoverBurstX = 0;
  private crossoverBurstZ = 0;
  private stepBackAnimTimer = 0;
  /** Keeps the eyes on the rim through a step-back, even with "back" held down. */
  private stepBackFaceTimer = 0;
  private stealAnimTimer = 0;
  private stealCooldown = 0;
  private reachPenaltyTimer = 0;
  private shakenTimer = 0;
  private failedReaches = 0;
  private locoAnim: HumanAnimClipName = 'idle';
  private dribbleAnim: HumanAnimClipName = 'idle';
  /** The speed the controls ask for, before the body gets up to it. */
  private wantedSpeed = 0;
  private blockPoseTimer = 0;
  private defensiveClamp = false;
  private stamina = 1.0;
  private takeover = 0.0;
  private takeoverTimer = 0;
  private prevSpecialInput = false;
  private prevJumpBlockInput = false;
  private isChargingLayup = false;
  private isChargingFadeaway = false;
  private lastReleaseWasLayup = false;
  private lastReleaseWasFadeaway = false;
  private externalSportsPose: {
    anim: HumanAnimClipName;
    animSpeed?: number;
    sportsPose: SportsPoseMode;
    posePhase?: number;
    posePower?: number;
    poseSide?: 1 | -1;
    isFadeaway?: boolean;
    stroke?: StrokeName;
    strikePoint?: V3 | null;
    stretch?: number;
  } | null = null;

  // Dynamic Court Camera state
  private courtCamOverride: CameraTargetOverride = {
    camX: 0,
    camY: 4,
    camZ: 0,
    lookX: 0,
    lookY: 2.2,
    lookZ: 0,
    fov: 62,
  };
  private courtCamAnchorDirX = 0;
  private courtCamAnchorDirZ = -1;

  // 1v1 Streetball AI opponent
  private aiRig: CharacterRig;
  private aiActive = false;
  private aiX = 0;
  private aiZ = 0;
  private aiHeading = 0;
  private aiJumpY = 0;
  private aiJumpVel = 0;
  private aiStridePhase = 0;
  private aiStunTimer = 0;
  private aiThinkTimer = 0;
  private aiShotGatherTimer = 0;
  private aiShotKind: 'jumper' | 'layup' = 'jumper';
  private aiMove: 'probe' | 'drive' | 'stepback' = 'probe';
  private aiMoveTimer = 0;
  private aiUsedShake = false;
  private aiResets = 0;
  private aiDriveSide: 1 | -1 = 1;
  private aiDribbleHand: 1 | -1 = 1;
  private aiCrossPoseTimer = 0;
  private aiGatherTotal = AI_GATHER_S;
  private aiLocoAnim: HumanAnimClipName = 'idle';
  private aiDribbleAnim: HumanAnimClipName = 'idle';
  private aiShotPoseTimer = 0;
  private aiTargetX = 0;
  private aiTargetZ = 0;
  private aiScore = 0;
  private contested = false;
  private contestPct = 0;
  private defContestPct = 0;
  private defLockedIn = false;
  private dunkCameraKick = 0;

  // 3-Point Contest & Around-the-World floor ring indicator
  private spotRing: THREE.Mesh;
  private spotPoints: { x: number; z: number }[] = [];
  private spotIndex = 0;
  private rackBallIdx = 0;

  // Zero-GC pooled 3D shot-arc preview dots & blazing airborne ball trail
  private arcDots: THREE.Mesh[] = [];
  private arcDotMat: THREE.MeshBasicMaterial;
  private ballTrail: THREE.Mesh[] = [];
  private trailPosX = new Float32Array(10);
  private trailPosY = new Float32Array(10);
  private trailPosZ = new Float32Array(10);
  private trailCount = 0;
  private trailSampleAccum = 0;

  private courts: BuiltBasketballCourt[];
  private getWalkSurfaceY: (x: number, z: number, currentY?: number) => number;
  private constrainWalkPosition?: (
    x: number,
    z: number,
    y: number
  ) => { x: number; z: number } | null;
  private audio: DrivingAudio;
  private suppressBasketball = false;

  private prevShootInput = false;
  private charging = false;
  private shotMeter = 0;
  private jumpY = 0;
  private jumpVel = 0;
  private velX = 0;
  private velZ = 0;
  private aiVelX = 0;
  private aiVelZ = 0;
  private stepBackWindowTimer = 0;
  private lastShotWasGreen = false;
  private meterFeedback: '' | 'green' | 'early' | 'late' | 'miss' = '';
  private meterFeedbackLabel = '';
  private meterFeedbackTimer = 0;
  private meterFrozenValue = 0;
  private meterFrozenGreenMin = 0.62;
  private meterFrozenGreenMax = 0.86;
  private meterFrozenLabel = '2PT';
  private greenSplashRing!: THREE.Mesh;
  private greenSplashMat!: THREE.MeshBasicMaterial;
  private greenSplashTimer = 0;
  private camSmoothInit = false;
  private camSmoothX = 0;
  private camSmoothY = 0;
  private camSmoothZ = 0;
  private lookSmoothX = 0;
  private lookSmoothY = 0;
  private lookSmoothZ = 0;
  private stridePhase = 0;
  private dribblePhase = 0;
  private lastDribbleSign = 1;
  private shotPoseTimer = 0;

  // Modes & Scoreboard
  private mode: BasketballMode = 'free';
  private score = 0;
  private bestScore = 0;
  private streak = 0;
  private makes = 0;
  private attempts = 0;
  private shootoutActive = false;
  private shootoutTime = 60;
  private callout = '';
  private calloutColor = '#fbbf24';
  private calloutTimer = 0;

  constructor(
    scene: THREE.Scene,
    courts: BuiltBasketballCourt[],
    getWalkSurfaceY: (x: number, z: number, currentY?: number) => number,
    audio: DrivingAudio,
    constrainWalkPosition?: (x: number, z: number, y: number) => { x: number; z: number } | null
  ) {
    this.courts = courts;
    this.getWalkSurfaceY = getWalkSurfaceY;
    this.audio = audio;
    this.constrainWalkPosition = constrainWalkPosition;

    this.bestScore = readBest('revere_hoops_best');

    // Player rig (procedural fallback) replaced by the athlete once he loads
    this.rig = buildHooperRig(0x1d4ed8, 0xfacc15, 0xdfb088, 0x181f2b);
    this.root = this.rig.root;
    this.body = this.rig.body;
    this.leftLegPivot = this.rig.leftLegPivot;
    this.rightLegPivot = this.rig.rightLegPivot;
    this.leftArmPivot = this.rig.leftArmPivot;
    this.rightArmPivot = this.rig.rightArmPivot;
    this.humanActor = new RiggedHumanActor(
      'athlete_male',
      1.88,
      { jerseyHex: '#1d4ed8', number: '13', accentHex: '#facc15', shortsHex: '#1e3a8a', hideGlasses: true },
      this.body,
      'hooper',
      'hooper_street'
    );
    this.humanActor.wearKit(false);
    this.root.add(this.humanActor.container);
    scene.add(this.root);

    // 1v1 AI Defender rig upgraded to realistic multi-mesh PBR #11 Crimson Rival!
    this.aiRig = buildHooperRig(0xb91c1c, 0xf8fafc, 0xa8744f, 0x111827);
    this.aiHumanActor = new RiggedHumanActor(
      'athlete_male',
      1.90,
      {
        jerseyHex: '#b91c1c',
        number: '11',
        accentHex: '#f8fafc',
        shortsHex: '#111827',
        shoesHex: '#f8fafc',
        hideGlasses: true,
      },
      this.aiRig.body,
      'rival'
    );
    this.aiRig.root.add(this.aiHumanActor.container);
    scene.add(this.aiRig.root);

    // Classic NBA 2K under-foot indicator rings (Electric Blue Offense / Cyan Intense D / Gold Takeover)
    const pRingGeom = new THREE.RingGeometry(0.46, 0.62, 28);
    pRingGeom.rotateX(-Math.PI / 2);
    this.playerCourtRingMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.85,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.playerCourtRing = new THREE.Mesh(pRingGeom, this.playerCourtRingMat);
    this.playerCourtRing.visible = false;
    scene.add(this.playerCourtRing);

    this.aiCourtRingMat = new THREE.MeshBasicMaterial({
      color: 0xf87171,
      transparent: true,
      opacity: 0.78,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.aiCourtRing = new THREE.Mesh(pRingGeom, this.aiCourtRingMat);
    this.aiCourtRing.visible = false;
    scene.add(this.aiCourtRing);

    // Live 3D Basketball + contact shadow
    const ballTex = createBasketballTexture();
    this.ballMat = new THREE.MeshStandardMaterial({
      map: ballTex,
      roughness: 0.72,
      metalness: 0.05,
    });
    this.ballMesh = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, 16, 14), this.ballMat);
    this.ballMesh.castShadow = true;
    this.ballMesh.visible = false;
    scene.add(this.ballMesh);

    const bShadowGeom = new THREE.CircleGeometry(0.16, 12);
    bShadowGeom.rotateX(-Math.PI / 2);
    this.ballShadow = new THREE.Mesh(
      bShadowGeom,
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false })
    );
    this.ballShadow.visible = false;
    scene.add(this.ballShadow);

    // Glowing court floor spot ring (for 3-Point Contest & Around the World)
    const ringGeom = new THREE.RingGeometry(0.58, 0.86, 24);
    ringGeom.rotateX(-Math.PI / 2);
    this.spotRing = new THREE.Mesh(
      ringGeom,
      new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.spotRing.visible = false;
    scene.add(this.spotRing);

    // 3D Shot-arc preview dots while charging a jumper (turns emerald green inside sweet spot!)
    const arcDotGeom = new THREE.SphereGeometry(0.055, 8, 6);
    this.arcDotMat = new THREE.MeshBasicMaterial({
      color: 0xfbbf24,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    for (let i = 0; i < 8; i++) {
      const dot = new THREE.Mesh(arcDotGeom, this.arcDotMat);
      dot.visible = false;
      scene.add(dot);
      this.arcDots.push(dot);
    }

    // Pooled airborne basketball motion trail (blazes fire gold/orange on 3+ streak or Takeover!)
    const trailGeom = new THREE.SphereGeometry(BALL_RADIUS * 0.86, 8, 6);
    for (let i = 0; i < 10; i++) {
      const fade = 1 - i / 10;
      const mat = new THREE.MeshBasicMaterial({
        color: 0xf97316,
        transparent: true,
        opacity: fade * 0.42,
        depthWrite: false,
      });
      const m = new THREE.Mesh(trailGeom, mat);
      m.scale.setScalar(Math.max(0.28, fade * 0.92));
      m.visible = false;
      scene.add(m);
      this.ballTrail.push(m);
    }

    // NBA 2K27 emerald Green-Release Splash burst ring expanding under shooter's feet!
    const splashGeom = new THREE.RingGeometry(0.42, 0.72, 32);
    splashGeom.rotateX(-Math.PI / 2);
    this.greenSplashMat = new THREE.MeshBasicMaterial({
      color: 0x22c55e,
      transparent: true,
      opacity: 0.92,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.greenSplashRing = new THREE.Mesh(splashGeom, this.greenSplashMat);
    this.greenSplashRing.visible = false;
    scene.add(this.greenSplashRing);
  }

  /** How far a jump has lifted the feet off the ground (m). */
  public get jump(): number {
    return this.jumpY;
  }

  /** Hears about each new body, to put things in its hands. */
  public onActor: ((actor: RiggedHumanActor) => void) | null = null;

  /** Turns the player into somebody else. */
  public setLook(look: LookChoice): void {
    const kit = this.humanActor.clothes === 'kit';
    this.root.remove(this.humanActor.container);
    this.humanActor = makeActor(look, this.body);
    this.humanActor.wearKit(kit);
    this.root.add(this.humanActor.container);
    this.onActor?.(this.humanActor);
  }

  public startMatch(_setup: MatchSetup, _link: MatchLink | null, _tell: MatchCallbacks): void {}

  public endMatch(): void {}

  public setExternalSportsPose(
    pose: {
      anim: HumanAnimClipName;
      animSpeed?: number;
      sportsPose: SportsPoseMode;
      posePhase?: number;
      posePower?: number;
      poseSide?: 1 | -1;
      isFadeaway?: boolean;
      stroke?: StrokeName;
      strikePoint?: V3 | null;
      stretch?: number;
    } | null
  ): void {
    this.externalSportsPose = pose;
  }

  private hideShotVisuals(): void {
    for (let i = 0; i < this.arcDots.length; i++) {
      this.arcDots[i].visible = false;
    }
    for (let i = 0; i < this.ballTrail.length; i++) {
      this.ballTrail[i].visible = false;
    }
    this.playerCourtRing.visible = false;
    this.aiCourtRing.visible = false;
    this.greenSplashRing.visible = false;
    this.greenSplashTimer = 0;
    this.meterFeedbackTimer = 0;
    this.camSmoothInit = false;
    this.trailCount = 0;
  }

  public setBasketballSuppressed(suppressed: boolean): void {
    this.suppressBasketball = suppressed;
    if (suppressed) this.humanActor.wearKit(true); // on a tennis court
    if (suppressed && this.activeCourt) {
      this.ballMesh.visible = false;
      this.ballShadow.visible = false;
      this.spotRing.visible = false;
      this.aiRig.root.visible = false;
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
    this.charging = false;
    this.shotMeter = 0;
    this.prevShootInput = false;
    this.prevSpecialInput = false;
    this.dunkAnim = null;
    this.root.visible = true;
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = -this.heading;
    this.detectCourtAndBall(true);
    this.dressForPlace();
  }

  public enterCar(): void {
    this.active = false;
    this.charging = false;
    this.shotMeter = 0;
    this.shootoutActive = false;
    this.mode = 'free';
    this.aiActive = false;
    this.aiRig.root.visible = false;
    this.spotRing.visible = false;
    this.root.visible = false;
    this.ballMesh.visible = false;
    this.ballShadow.visible = false;
    this.ballState = 'hidden';
    this.activeShot = null;
    this.dunkAnim = null;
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

  public giveBall(): void {
    if (!this.activeCourt || this.suppressBasketball) return;
    this.ballState = 'held';
    this.activeShot = null;
    this.dunkAnim = null;
    this.autoReturnTimer = 0;
    this.ballMesh.visible = true;
    this.ballShadow.visible = true;
    this.updateMoneyBallTint();
  }

  public setMode(newMode: BasketballMode): void {
    if (!this.activeCourt) return;
    this.mode = newMode;
    this.score = 0;
    this.aiScore = 0;
    this.streak = 0;
    this.makes = 0;
    this.attempts = 0;
    this.charging = false;
    this.shotMeter = 0;
    this.dunkAnim = null;
    this.activeShot = null;
    this.spotPoints = [];
    this.spotIndex = 0;
    this.rackBallIdx = 0;
    this.spotRing.visible = false;
    this.aiActive = false;
    this.aiRig.root.visible = false;
    this.shootoutActive = false;

    const hoop = this.getAttackHoop(this.activeCourt);
    if (newMode === 'free') {
      this.giveBall();
      this.setCallout('🏀 FREE SHOOTAROUND', '#93c5fd', 1.6);
    } else if (newMode === 'shootout') {
      this.shootoutActive = true;
      this.shootoutTime = 60.0;
      this.giveBall();
      this.setCallout('⏱️ 60s SHOOTOUT — GO!', '#fbbf24', 2.0);
    } else if (newMode === '1v1') {
      this.aiActive = true;
      this.aiRig.root.visible = true;
      this.aiStunTimer = 0;
      this.aiThinkTimer = 0.8;
      // Place player just beyond NBA top-of-key 3PT arc & AI defending near the free-throw line
      this.x = hoop.rimPos.x + hoop.inwardX * 7.55;
      this.z = hoop.rimPos.z + hoop.inwardZ * 7.55;
      this.heading = Math.atan2(hoop.rimPos.x - this.x, -(hoop.rimPos.z - this.z));
      this.aiX = hoop.rimPos.x + hoop.inwardX * 4.35;
      this.aiZ = hoop.rimPos.z + hoop.inwardZ * 4.35;
      this.aiHeading = Math.atan2(this.x - this.aiX, -(this.z - this.aiZ));
      this.aiRig.root.position.set(this.aiX, this.activeCourt.y + 0.11, this.aiZ);
      this.snapCameraToHoop(hoop);
      this.giveBall();
      this.setCallout('🔥 1v1 TO 11! (Q CROSS · S+Q STEP-BACK · E BLOCK)', '#f97316', 2.6);
    } else if (newMode === '3pt') {
      this.shootoutActive = true;
      this.shootoutTime = 60.0;
      this.buildContestSpots(hoop, '3pt');
      this.movePlayerToCurrentSpot(hoop);
      this.giveBall();
      this.setCallout('🎯 3-POINT CONTEST (5 RACKS · MONEY BALL +2)', '#fbbf24', 2.6);
    } else if (newMode === 'world') {
      this.buildContestSpots(hoop, 'world');
      this.movePlayerToCurrentSpot(hoop);
      this.giveBall();
      this.setCallout('🌎 AROUND THE WORLD (7 SPOTS)', '#38bdf8', 2.4);
    }
  }

  private snapCameraToHoop(hoop: BasketballHoop): void {
    const dx = hoop.rimPos.x - this.x;
    const dz = hoop.rimPos.z - this.z;
    const d = Math.hypot(dx, dz) || 1;
    this.courtCamAnchorDirX = dx / d;
    this.courtCamAnchorDirZ = dz / d;
  }

  public toggleShootout(): boolean {
    if (!this.activeCourt) return false;
    if (this.mode === 'shootout') {
      this.setMode('free');
      return false;
    }
    this.setMode('shootout');
    return true;
  }

  private buildContestSpots(hoop: BasketballHoop, kind: '3pt' | 'world'): void {
    const inX = hoop.inwardX;
    const inZ = hoop.inwardZ;
    const perpX = -inZ;
    const perpZ = inX;
    const spots: { x: number; z: number }[] = [];
    if (kind === '3pt') {
      // 5 regulation NBA 3-Point Contest racks: Left Corner -> Left Wing -> Top of Key -> Right Wing -> Right Corner
      const cornerSide = Math.min((this.activeCourt?.width ?? 15.2) * 0.5 - 0.52, 7.05);
      const defs: [number, number][] = [
        [0.85, -cornerSide],
        [5.92, -4.78],
        [7.62, 0.0],
        [5.92, 4.78],
        [0.85, cornerSide],
      ];
      for (const [fwd, side] of defs) {
        spots.push({
          x: hoop.rimPos.x + inX * fwd + perpX * side,
          z: hoop.rimPos.z + inZ * fwd + perpZ * side,
        });
      }
    } else {
      // 7 Around-the-World spots aligned to the regulation 5.8m key (FT line at 4.22m from rim) & NBA 3PT line
      const defs: [number, number][] = [
        [1.9, -2.65],
        [4.25, -2.55],
        [4.35, 0.0],
        [4.25, 2.55],
        [1.9, 2.65],
        [5.92, -4.78],
        [7.62, 0.0],
      ];
      for (const [fwd, side] of defs) {
        spots.push({
          x: hoop.rimPos.x + inX * fwd + perpX * side,
          z: hoop.rimPos.z + inZ * fwd + perpZ * side,
        });
      }
    }
    this.spotPoints = spots;
    this.spotIndex = 0;
    this.rackBallIdx = 0;
  }

  private movePlayerToCurrentSpot(hoop: BasketballHoop): void {
    const sp = this.spotPoints[this.spotIndex];
    if (!sp) return;
    this.x = sp.x;
    this.z = sp.z;
    this.speed = 0;
    this.heading = Math.atan2(hoop.rimPos.x - this.x, -(hoop.rimPos.z - this.z));
    this.snapCameraToHoop(hoop);
    this.spotRing.position.set(sp.x, (this.activeCourt?.y ?? 0) + 0.135, sp.z);
    this.spotRing.visible = true;
    this.updateMoneyBallTint();
  }

  private isMoneyBallActive(): boolean {
    return this.mode === '3pt' && this.rackBallIdx === 2;
  }

  private updateMoneyBallTint(): void {
    if (this.isMoneyBallActive()) {
      this.ballMat.color.setHex(0xffe066);
      this.ballMat.emissive.setHex(0xb45309);
      this.ballMat.emissiveIntensity = 0.35;
    } else {
      this.ballMat.color.setHex(0xffffff);
      this.ballMat.emissive.setHex(0x000000);
      this.ballMat.emissiveIntensity = 0;
    }
  }

  private setCallout(text: string, color: string, duration = 1.6): void {
    this.callout = text;
    this.calloutColor = color;
    this.calloutTimer = duration;
  }

  private getAttackHoop(court: BuiltBasketballCourt): BasketballHoop {
    if (this.mode === '1v1' || this.mode === '3pt' || this.mode === 'world') {
      return court.hoops[0];
    }
    const d0 = Math.hypot(this.x - court.hoops[0].rimPos.x, this.z - court.hoops[0].rimPos.z);
    const d1 = Math.hypot(this.x - court.hoops[1].rimPos.x, this.z - court.hoops[1].rimPos.z);
    return d0 <= d1 ? court.hoops[0] : court.hoops[1];
  }

  /** Checks whether a court XZ point is behind the painted NBA 3-point line (7.24m arc or 6.71m straight corner). */
  private isPointThreeRange(px: number, pz: number, hoop: BasketballHoop): boolean {
    const dx = px - hoop.rimPos.x;
    const dz = pz - hoop.rimPos.z;
    const dist = Math.hypot(dx, dz);
    if (dist >= 7.20) return true;
    const fwd = dx * hoop.inwardX + dz * hoop.inwardZ;
    const side = Math.abs(-dx * hoop.inwardZ + dz * hoop.inwardX);
    const cornerLine = Math.min((this.activeCourt?.width ?? 15.2) * 0.5 - 0.90, 6.71) - 0.04;
    return side >= cornerLine && fwd <= 2.85;
  }

  private isThreePointRange(hoop: BasketballHoop): boolean {
    return this.isPointThreeRange(this.x, this.z, hoop);
  }

  /**
   * Returns a smooth broadcast / NBA-2K style dynamic court camera framing both
   * the player and the attacked hoop with zero camera-fighting while dribbling!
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

    const isDunking = Boolean(this.dunkAnim);
    const dunkSideSwing = isDunking
      ? Math.sin(Math.min(1, (this.dunkAnim!.elapsed / Math.max(0.01, this.dunkAnim!.duration)) * 1.15) * Math.PI * 0.78) * 0.56
      : this.dunkCameraKick > 0
      ? (this.dunkCameraKick / 0.28) * 0.34
      : 0;
    // Rotate anchor dir ~28-32 deg to player's right side during dunk for iconic 3/4 posterizer framing
    const cosS = Math.cos(dunkSideSwing);
    const sinS = Math.sin(dunkSideSwing);
    const camDirX = this.courtCamAnchorDirX * cosS - this.courtCamAnchorDirZ * sinS;
    const camDirZ = this.courtCamAnchorDirX * sinS + this.courtCamAnchorDirZ * cosS;

    // Spacious NBA 2K half-court broadcast pullback & elevation with tighter telephoto FOV
    const backDist = isDunking
      ? 4.75
      : Math.min(8.4, 6.0 + dist * 0.16) - (this.charging ? 0.32 : 0);
    const camHeight = isDunking
      ? 2.28
      : Math.min(4.65, 3.35 + dist * 0.085);
    const desiredCamX = this.x - camDirX * backDist;
    const desiredCamY = this.y + camHeight;
    const desiredCamZ = this.z - camDirZ * backDist;

    const blendToRim = isDunking ? 0.44 : this.ballState === 'airborne' ? 0.56 : this.charging ? 0.48 : 0.42;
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
    this.courtCamOverride.fov = this.dunkAnim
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
  }

  private detectCourtAndBall(justEntered: boolean): void {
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
      if (Math.abs(lx) < c.length * 0.5 + 3.4 && Math.abs(lz) < c.width * 0.5 + 3.2) {
        found = c;
        break;
      }
    }

    if (found && found !== this.activeCourt) {
      this.activeCourt = found;
      this.mode = 'free';
      this.aiActive = false;
      this.aiRig.root.visible = false;
      this.spotRing.visible = false;
      this.camSmoothInit = false;
      this.velX = 0;
      this.velZ = 0;
      const hoop = this.getAttackHoop(found);
      const d = Math.hypot(hoop.rimPos.x - this.x, hoop.rimPos.z - this.z) || 1;
      this.courtCamAnchorDirX = (hoop.rimPos.x - this.x) / d;
      this.courtCamAnchorDirZ = (hoop.rimPos.z - this.z) / d;
      this.giveBall();
      this.setCallout(`🏀 ${found.name}`, '#fbbf24', 2.4);
    } else if (!found && this.activeCourt) {
      this.activeCourt = null;
      this.mode = 'free';
      this.aiActive = false;
      this.aiRig.root.visible = false;
      this.spotRing.visible = false;
      this.charging = false;
      this.shotMeter = 0;
      this.shootoutActive = false;
      this.ballState = 'hidden';
      this.ballMesh.visible = false;
      this.ballShadow.visible = false;
      this.activeShot = null;
      this.dunkAnim = null;
      this.hideShotVisuals();
    } else if (found && justEntered && this.ballState === 'hidden') {
      this.giveBall();
    }
  }

  /**
   * Solves real 3D ballistic velocity (vx, vy, vz) under GRAVITY to arc from startPos
   * through apexY directly to targetPos.
   */
  private launchBallisticShot(
    startPos: THREE.Vector3,
    targetPos: THREE.Vector3,
    apexY: number,
    owner: ShotOwner,
    hoop: BasketballHoop,
    points: number,
    kind: ShotKind,
    isMoneyBall: boolean
  ): void {
    const safeApex = Math.max(apexY, startPos.y + 0.45, targetPos.y + 0.35);
    const vy0 = Math.sqrt(2 * GRAVITY * (safeApex - startPos.y));
    const tUp = vy0 / GRAVITY;
    const tDown = Math.sqrt((2 * Math.max(0.05, safeApex - targetPos.y)) / GRAVITY);
    const totalT = Math.max(0.32, tUp + tDown);

    this.ballPos.copy(startPos);
    this.ballVel.set(
      (targetPos.x - startPos.x) / totalT,
      vy0,
      (targetPos.z - startPos.z) / totalT
    );
    this.ballSpinX = -11.5;
    this.ballSpinZ = (Math.random() - 0.5) * 1.4;
    this.activeShot = {
      owner,
      hoop,
      points,
      kind,
      scored: false,
      hitRim: false,
      hitBoard: false,
      isMoneyBall,
      prevY: startPos.y,
      age: 0,
    };
    this.lastRimClankAge = -1;
    this.ballState = 'airborne';
  }

  private addTakeover(delta: number): void {
    if (this.takeoverTimer > 0) return;
    this.takeover = Math.min(1, this.takeover + delta);
    if (this.takeover >= 1) {
      this.takeoverTimer = 18.0;
      this.audio.playCheckpoint();
      this.setCallout('🔥 2K TAKEOVER ACTIVATED!', '#fbbf24', 2.4);
    }
  }

  private getGreenHalfWidth(hoop: BasketballHoop, isLayup: boolean, isFadeaway = false): number {
    let half = isLayup ? 0.16 : this.isThreePointRange(hoop) ? 0.092 : 0.118;
    const effContest = isFadeaway ? this.contestPct * 0.42 : this.contestPct;
    if (effContest > 0.12) {
      half *= Math.max(0.55, 1.0 - effContest * 0.46);
    }
    // NBA 2K27 Step-Back Rhythm Combo widens green window when shooting immediately off a step-back!
    if (this.stepBackWindowTimer > 0 && !isLayup) half *= 1.18;
    if (this.takeoverTimer > 0) half *= 1.35;
    return half;
  }

  private releaseShot(isLayup = false, isFadeaway = false): void {
    if (!this.activeCourt || this.ballState !== 'held') return;
    const hoop = this.getAttackHoop(this.activeCourt);
    const dist = Math.hypot(this.x - hoop.rimPos.x, this.z - hoop.rimPos.z);
    const isThree = !isLayup && this.isThreePointRange(hoop);
    const isMoneyBall = this.isMoneyBallActive();
    const isRhythmCombo = this.stepBackWindowTimer > 0 && !isLayup;
    const points = this.mode === '3pt' ? (isMoneyBall ? 2 : 1) : isThree ? 3 : 2;
    const greenCenter = 0.74;
    const greenHalf = this.getGreenHalfWidth(hoop, isLayup, isFadeaway);
    const err = this.shotMeter - greenCenter;
    const absErr = Math.abs(err);

    // Freeze on-player 2K27 curved arc meter right at release point for instant visual feedback!
    this.meterFrozenValue = this.shotMeter;
    this.meterFrozenGreenMin = greenCenter - greenHalf;
    this.meterFrozenGreenMax = greenCenter + greenHalf;
    this.meterFrozenLabel = isLayup ? 'LAYUP' : isFadeaway ? 'FADE' : isThree ? '3PT' : '2PT';
    this.meterFeedbackTimer = 0.78;
    this.stepBackWindowTimer = 0;

    // Check bank-shot angle: 28°–62° wing angle inside 5.8m encourages kissing the glass!
    const toPlayerX = (this.x - hoop.rimPos.x) / Math.max(0.1, dist);
    const toPlayerZ = (this.z - hoop.rimPos.z) / Math.max(0.1, dist);
    const facingDot = toPlayerX * hoop.inwardX + toPlayerZ * hoop.inwardZ;
    const isWingBankAngle = dist < 5.6 && facingDot > 0.42 && facingDot < 0.86;

    this.attempts++;
    this.lastReleaseWasLayup = isLayup;
    this.lastReleaseWasFadeaway = isFadeaway;
    // Smooth follow-through apex continuation from the jump-shot gather rise!
    this.jumpVel = isLayup ? 3.2 : isFadeaway ? 2.65 : 2.35;
    this.shotPoseTimer = 0.54;

    if (isFadeaway) {
      // Athletic fade drift backward away from the hoop!
      this.crossoverBurstX = toPlayerX * 4.4;
      this.crossoverBurstZ = toPlayerZ * 4.4;
      this.crossoverTimer = 0.28;
    }

    if (this.humanActor.getHandWorldPosition('right', _handPosScratch)) {
      _shotStartScratch.set(
        _handPosScratch.x + Math.sin(this.heading) * 0.05,
        _handPosScratch.y + 0.10,
        _handPosScratch.z - Math.cos(this.heading) * 0.05
      );
    } else {
      _shotStartScratch.set(
        this.x + Math.sin(this.heading) * 0.34,
        this.y + this.jumpY + (isLayup ? 2.18 : 2.08),
        this.z - Math.cos(this.heading) * 0.34
      );
    }
    const startPos = _shotStartScratch;

    const targetPos = _shotTargetScratch.copy(hoop.rimPos);
    const perpX = -hoop.inwardZ;
    const perpZ = hoop.inwardX;
    const apexY = isLayup
      ? hoop.rimPos.y + 0.72
      : hoop.rimPos.y + (isFadeaway ? 1.38 : 1.04) + Math.min(2.3, dist * 0.17);

    if (absErr <= greenHalf) {
      // Pure 2K27 GREEN release: dead-center swish or sweet wing bank + 3D Green Splash Ring!
      this.lastShotWasGreen = true;
      this.meterFeedback = 'green';
      this.meterFeedbackLabel = isRhythmCombo ? 'RHYTHM GREEN' : 'GREEN';
      this.greenSplashTimer = 0.56;
      this.greenSplashRing.position.set(this.x, this.activeCourt.y + 0.135, this.z);
      this.greenSplashRing.scale.setScalar(0.7);
      this.greenSplashRing.visible = true;
      this.setCallout(
        isRhythmCombo
          ? '💚 RHYTHM STEP-BACK GREEN!'
          : isFadeaway
          ? '💚 GREEN FADEAWAY!'
          : '💚 EXCELLENT — GREEN!',
        '#4ade80',
        1.15
      );
      // Kiss it off the glass when the angle allows, aiming so the rebound drops straight in
      const wantsBank = isLayup || (isWingBankAngle && err > greenHalf * 0.2);
      const relX = startPos.x - hoop.rimPos.x;
      const relZ = startPos.z - hoop.rimPos.z;
      const boardToRim =
        (hoop.rimPos.x - hoop.boardPos.x) * hoop.inwardX + (hoop.rimPos.z - hoop.boardPos.z) * hoop.inwardZ;
      const bank = wantsBank
        ? solveBankShot({
            out: relX * hoop.inwardX + relZ * hoop.inwardZ,
            side: relX * perpX + relZ * perpZ,
            up: startPos.y - hoop.rimPos.y,
            apex: apexY - hoop.rimPos.y,
            boardToRim,
            ballRadius: BALL_RADIUS,
            gravity: GRAVITY,
          })
        : null;
      if (bank) {
        const contactOut = BALL_RADIUS + BOARD_CONTACT_GAP;
        targetPos.x = hoop.boardPos.x + hoop.inwardX * contactOut + perpX * bank.side;
        targetPos.z = hoop.boardPos.z + hoop.inwardZ * contactOut + perpZ * bank.side;
        targetPos.y = hoop.rimPos.y + bank.up;
      } else {
        targetPos.y = hoop.rimPos.y + 0.02;
      }
    } else if (absErr <= greenHalf * 2.15) {
      this.lastShotWasGreen = false;
      this.meterFeedback = err < 0 ? 'early' : 'late';
      this.meterFeedbackLabel = err < 0 ? 'SL. EARLY' : 'SL. LATE';
      this.setCallout(err < 0 ? 'SLIGHTLY EARLY' : 'SLIGHTLY LATE', '#fbbf24', 0.95);
      const rimBias = err < 0 ? 0.165 : -0.155;
      const sideJitter = (Math.random() - 0.5) * 0.16;
      targetPos.x += hoop.inwardX * rimBias + perpX * sideJitter;
      targetPos.z += hoop.inwardZ * rimBias + perpZ * sideJitter;
      targetPos.y = hoop.rimPos.y + 0.04;
    } else {
      this.lastShotWasGreen = false;
      this.meterFeedback = 'miss';
      this.meterFeedbackLabel = err < 0 ? 'EARLY' : 'LATE';
      this.setCallout(err < 0 ? 'VERY EARLY' : 'VERY LATE', '#f87171', 0.95);
      const missDepth = err < 0 ? 0.25 + absErr * 0.22 : -(0.23 + absErr * 0.24);
      const sideMiss = (Math.random() - 0.5) * 0.34;
      targetPos.x += hoop.inwardX * missDepth + perpX * sideMiss;
      targetPos.z += hoop.inwardZ * missDepth + perpZ * sideMiss;
      targetPos.y = hoop.rimPos.y + 0.08;
    }

    this.launchBallisticShot(
      startPos,
      targetPos,
      apexY,
      'player',
      hoop,
      points,
      isLayup ? 'layup' : isFadeaway ? 'fadeaway' : 'jumper',
      isMoneyBall
    );
    this.charging = false;
    this.shotMeter = 0;
  }

  private startSlamDunk(hoop: BasketballHoop, isTurboDrive = false): void {
    this.attempts++;
    this.charging = false;
    this.isChargingLayup = false;
    this.isChargingFadeaway = false;
    this.shotMeter = 0;
    this.stamina = Math.max(0, this.stamina - 0.14);
    const dist = Math.hypot(this.x - hoop.rimPos.x, this.z - hoop.rimPos.z);

    // Cycle authentic NBA dunk styles: Showtime Windmill on turbo/takeover drives, alternating Tomahawk & Two-Hand Power Jam!
    const cycleIdx = this.dunkStyleCounter++;
    let style: DunkStyle;
    if ((this.takeoverTimer > 0 || (isTurboDrive && dist >= 2.7)) && cycleIdx % 2 === 1) {
      style = 'windmill';
    } else {
      const rotation: DunkStyle[] = ['tomahawk', 'twohand', 'windmill'];
      style = rotation[cycleIdx % rotation.length];
    }

    // Calibrate apex jump height to the exact hoop rim height so the dunker's hands slam cleanly THROUGH the cylinder
    const rimDeltaY = hoop.rimPos.y - this.y;
    const peakY = THREE.MathUtils.clamp(rimDeltaY - 1.66, 1.05, 1.48);
    const baseDur = style === 'windmill' ? 0.62 : 0.56;

    this.dunkAnim = {
      hoop,
      startX: this.x,
      startZ: this.z,
      targetX: hoop.rimPos.x + hoop.inwardX * 0.54,
      targetZ: hoop.rimPos.z + hoop.inwardZ * 0.54,
      elapsed: 0,
      duration: THREE.MathUtils.clamp(baseDur + dist * 0.032, 0.54, 0.72),
      slammed: false,
      style,
      peakY,
    };
    this.heading = Math.atan2(hoop.rimPos.x - this.x, -(hoop.rimPos.z - this.z));
    const isPoster = this.aiActive && Math.hypot(this.x - this.aiX, this.z - this.aiZ) < 2.85;
    const styleBanner =
      style === 'windmill'
        ? '🌪️ SHOWTIME WINDMILL!'
        : style === 'twohand'
        ? '🔨 TWO-HAND POWER JAM!'
        : '⚡ TOMAHAWK JAM!';
    this.setCallout(isPoster ? '💥 POSTERIZER DUNK!' : styleBanner, '#fbbf24', 0.95);
  }

  private handleBasketScored(meta: ActiveShotMeta): void {
    meta.scored = true;
    meta.hoop.swishTimer = 0.96;
    this.audio.playSwish();

    // Realistic net drag impulse so the ball visibly catches the mesh and drops cleanly down
    this.ballVel.x *= 0.28;
    this.ballVel.z *= 0.28;
    this.ballVel.y = Math.max(this.ballVel.y, -2.9);

    if (meta.owner === 'player') {
      this.score += meta.points;
      this.makes++;
      this.streak++;
      this.addTakeover(meta.kind === 'dunk' ? 0.3 : meta.points >= 3 ? 0.28 : 0.22);
      if (this.mode === 'free' && this.score > this.bestScore) {
        this.bestScore = this.score;
        saveChoice('revere_hoops_best', String(this.bestScore));
      }

      let label = `SWISH! +${meta.points}`;
      let col = meta.points >= 3 || meta.isMoneyBall ? '#fbbf24' : '#4ade80';
      if (meta.kind === 'dunk') {
        label = `💥 SLAM DUNK! +${meta.points}`;
        col = '#f97316';
      } else if (meta.kind === 'fadeaway') {
        label = `✨ KOBE FADEAWAY! +${meta.points}`;
        col = '#fbbf24';
      } else if (meta.kind === 'layup') {
        label = `FINGER ROLL! +${meta.points}`;
      } else if (meta.hitBoard) {
        label = `BANK SHOT! +${meta.points}`;
        col = '#38bdf8';
      } else if (meta.hitRim) {
        label = `SHOOTER'S ROLL! +${meta.points}`;
      } else if (meta.isMoneyBall) {
        label = `💰 MONEY BALL! +${meta.points}`;
      } else if (this.streak >= 3) {
        label = `🔥 ON FIRE (${this.streak})! +${meta.points}`;
      }
      this.setCallout(label, col, 1.85);

      if (this.mode === '1v1' && this.score >= 11) {
        this.audio.playBuzzer();
        this.setCallout(`🏆 YOU WIN 1v1 (${this.score}-${this.aiScore})!`, '#fbbf24', 3.6);
        this.mode = 'free';
        this.aiActive = false;
        this.aiRig.root.visible = false;
      } else if (this.mode === 'world') {
        this.spotIndex++;
        if (this.spotIndex >= this.spotPoints.length) {
          this.audio.playBuzzer();
          this.setCallout(`🌎 AROUND THE WORLD COMPLETE! (${this.makes}/${this.attempts})`, '#fbbf24', 3.6);
          this.mode = 'free';
          this.spotRing.visible = false;
        }
      }
    } else {
      // AI scored in 1v1!
      this.aiScore += meta.points;
      this.setCallout(`AI BUCKET (+${meta.points}) · ${this.score}-${this.aiScore}`, '#f87171', 1.8);
      if (this.aiScore >= 11) {
        this.audio.playBuzzer();
        this.setCallout(`AI WINS 1v1 (${this.score}-${this.aiScore}) — REMATCH!`, '#f87171', 3.6);
        this.mode = 'free';
        this.aiActive = false;
        this.aiRig.root.visible = false;
      }
    }
  }

  private advanceContestSpotOrPossession(scored: boolean, owner: ShotOwner): void {
    if (!this.activeCourt) return;
    const hoop = this.getAttackHoop(this.activeCourt);
    if (this.mode === '3pt') {
      this.rackBallIdx++;
      if (this.rackBallIdx >= 3) {
        this.rackBallIdx = 0;
        this.spotIndex++;
        if (this.spotIndex >= this.spotPoints.length) {
          this.shootoutActive = false;
          this.audio.playBuzzer();
          this.setCallout(`🎯 3PT CONTEST FINAL: ${this.score} PTS!`, '#fbbf24', 3.5);
          this.mode = 'free';
          this.spotRing.visible = false;
          this.giveBall();
          return;
        }
      }
      this.movePlayerToCurrentSpot(hoop);
      this.giveBall();
      return;
    }

    if (this.mode === 'world') {
      this.movePlayerToCurrentSpot(hoop);
      this.giveBall();
      return;
    }

    if (this.mode === '1v1' && this.aiActive) {
      if (owner === 'player') {
        if (scored) {
          // Make-it-take-it check just outside the NBA top-of-key 3PT arc!
          this.x = hoop.rimPos.x + hoop.inwardX * 7.5;
          this.z = hoop.rimPos.z + hoop.inwardZ * 7.5;
          this.aiX = hoop.rimPos.x + hoop.inwardX * 4.3;
          this.aiZ = hoop.rimPos.z + hoop.inwardZ * 4.3;
          this.giveBall();
        } else {
          // Missed shot -> AI takes possession unless player grabbed live rebound
          this.ballState = 'ai_held';
          this.aiThinkTimer = 1.1;
          this.pickAiAttackSpot(hoop);
          this.setCallout('DEFEND! AI BALL', '#fca5a5', 1.5);
        }
      } else {
        // AI just shot -> back to player check ball at top of key
        this.x = hoop.rimPos.x + hoop.inwardX * 7.5;
        this.z = hoop.rimPos.z + hoop.inwardZ * 7.5;
        this.aiX = hoop.rimPos.x + hoop.inwardX * 4.4;
        this.aiZ = hoop.rimPos.z + hoop.inwardZ * 4.4;
        this.giveBall();
      }
      return;
    }

    this.giveBall();
  }

  /**
   * True while the ball is far enough from the ball-handler's hand to poke away.
   * The ring under the AI turns green during this window, once per dribble.
   */
  private isStealOpen(): boolean {
    if (this.ballState !== 'ai_held' || this.aiShotGatherTimer > 0) return false;
    const toMeX = this.x - this.aiX;
    const toMeZ = this.z - this.aiZ;
    const dist = Math.hypot(toMeX, toMeZ);
    if (dist > STEAL_REACH_M) return false;
    // No reaching through the ball-handler's back
    const facing = (toMeX * Math.sin(this.aiHeading) - toMeZ * Math.cos(this.aiHeading)) / Math.max(0.05, dist);
    if (facing < -0.25) return false;
    const ballHeight = this.aiHumanActor.canDribble
      ? this.aiHumanActor.getDribbleHeight()
      : Math.abs(Math.sin(this.dribblePhase)); // 0 at the floor, 1 in the hand
    const window = (this.defensiveClamp ? 0.62 : 0.5) * Math.pow(0.6, this.failedReaches);
    return ballHeight < window;
  }

  /**
   * At the attack spot, the AI reads the defense: drive an open lane, shake a tight guard,
   * work closer, or shoot. It gets one shake per possession.
   */
  private chooseAiMove(hoop: BasketballHoop, distToDef: number, laneBlocked: boolean): void {
    const rimDist = Math.hypot(this.aiX - hoop.rimPos.x, this.aiZ - hoop.rimPos.z);
    const roll = Math.random();
    if (!laneBlocked && rimDist > 2.2 && roll < 0.8) {
      this.aiMove = 'drive';
      this.aiMoveTimer = 2.2;
      this.setCallout('AI DRIVING — CUT IT OFF!', '#fbbf24', 0.8);
      return;
    }
    if (distToDef < 1.9 && rimDist > 2.6 && !this.aiUsedShake && roll < 0.7) {
      // Sitting on Shift alone won't stop these: the lock-in breaks for a moment
      this.aiUsedShake = true;
      this.audio.playDribble();
      if (roll < 0.35) {
        this.aiMove = 'drive';
        this.aiMoveTimer = 2.0;
        // Cross over to the other hand and go that way
        this.aiDriveSide = this.aiDribbleHand;
        this.aiDribbleHand = this.aiDribbleHand === 1 ? -1 : 1;
        this.aiCrossPoseTimer = CROSS_POSE_S;
        this.shakenTimer = 0.5;
        this.setCallout('AI CROSSOVER — RECOVER!', '#fbbf24', 0.8);
      } else {
        this.aiMove = 'stepback';
        this.aiMoveTimer = AI_STEPBACK_S;
        this.shakenTimer = 0.45;
      }
      return;
    }
    if (laneBlocked && rimDist > 5.6 && this.aiResets < 2) {
      // Too far out and covered: keep the dribble and try a closer spot
      this.aiResets++;
      this.pickAiSpot(hoop, 2.6, 5.0);
      this.aiThinkTimer = 0.9;
      return;
    }
    this.beginAiShot('jumper', distToDef);
  }

  private beginAiShot(kind: 'jumper' | 'layup', distToDef: number, gather = AI_GATHER_S): void {
    this.aiShotKind = kind;
    this.aiMove = 'probe';
    this.aiGatherTotal = gather;
    this.aiShotGatherTimer = gather;
    if (distToDef < 3.4) {
      this.setCallout('⚠️ AI RISING UP — PRESS E TO BLOCK!', '#fbbf24', 0.65);
    }
  }

  /** Fresh possession: forget the last one's moves and steal attempts. */
  private pickAiAttackSpot(hoop: BasketballHoop): void {
    this.aiMove = 'probe';
    this.aiUsedShake = false;
    this.aiResets = 0;
    this.failedReaches = 0;
    this.aiDribbleHand = Math.random() < 0.7 ? 1 : -1;
    this.aiCrossPoseTimer = 0;
    this.pickAiSpot(hoop, 3.8, 7.8);
  }

  private pickAiSpot(hoop: BasketballHoop, minDepth: number, maxDepth: number): void {
    const perpX = -hoop.inwardZ;
    const perpZ = hoop.inwardX;
    const side = (Math.random() - 0.5) * 7.4;
    const depth = minDepth + Math.random() * (maxDepth - minDepth);
    this.aiTargetX = hoop.rimPos.x + hoop.inwardX * depth + perpX * side;
    this.aiTargetZ = hoop.rimPos.z + hoop.inwardZ * depth + perpZ * side;
  }

  private updateAiOpponent(dt: number, hoop: BasketballHoop): void {
    if (!this.aiActive || !this.activeCourt) {
      this.contested = false;
      this.contestPct = 0;
      this.defContestPct = 0;
      this.defLockedIn = false;
      this.aiShotGatherTimer = 0;
      this.aiCourtRing.visible = false;
      return;
    }

    if (this.aiStunTimer > 0) this.aiStunTimer = Math.max(0, this.aiStunTimer - dt);
    if (this.aiShotPoseTimer > 0) this.aiShotPoseTimer = Math.max(0, this.aiShotPoseTimer - dt);
    if (this.aiCrossPoseTimer > 0) this.aiCrossPoseTimer = Math.max(0, this.aiCrossPoseTimer - dt);
    if (this.aiShotGatherTimer <= 0 && (this.aiJumpY > 0 || this.aiJumpVel !== 0)) {
      this.aiJumpY += this.aiJumpVel * dt;
      this.aiJumpVel -= 14.5 * dt;
      if (this.aiJumpY <= 0) {
        this.aiJumpY = 0;
        this.aiJumpVel = 0;
      }
    }

    // Compute live player defensive contest % whenever AI has the ball!
    const distToDef = Math.hypot(this.x - this.aiX, this.z - this.aiZ);
    if (this.ballState === 'ai_held') {
      const toHoopX = hoop.rimPos.x - this.aiX;
      const toHoopZ = hoop.rimPos.z - this.aiZ;
      const dAiHoop = Math.hypot(toHoopX, toHoopZ) || 1;
      const toPlayerX = (this.x - this.aiX) / Math.max(0.05, distToDef);
      const toPlayerZ = (this.z - this.aiZ) / Math.max(0.05, distToDef);
      const betweenDot = (toHoopX / dAiHoop) * toPlayerX + (toHoopZ / dAiHoop) * toPlayerZ;
      const inFrontFactor = THREE.MathUtils.clamp((betweenDot + 0.35) / 1.15, 0.25, 1.0);
      const prox = THREE.MathUtils.clamp((2.85 - distToDef) / 1.75, 0, 1);
      const clampBonus = this.defensiveClamp && distToDef < 2.5 ? 0.34 : 0;
      const jumpBonus = (this.blockPoseTimer > 0 || this.jumpY > 0.15) && distToDef < 2.7 ? 0.56 : 0;
      this.defContestPct = THREE.MathUtils.clamp((prox * 0.62 + clampBonus + jumpBonus) * inFrontFactor, 0, 1);
      this.defLockedIn = this.defensiveClamp && distToDef < 2.25;
    } else {
      this.defContestPct = 0;
      this.defLockedIn = false;
      this.aiShotGatherTimer = 0;
    }

    let goalX = this.aiX;
    let goalZ = this.aiZ;
    let maxAiSpeed = 4.6;

    if (this.ballState === 'held') {
      // Guard between player and the rim (closes out when player starts charging!)
      const toRimX = hoop.rimPos.x - this.x;
      const toRimZ = hoop.rimPos.z - this.z;
      const distPlayerToRim = Math.hypot(toRimX, toRimZ) || 1;
      const guardGap = this.charging ? 1.15 : 1.72;
      goalX = this.x + (toRimX / distPlayerToRim) * Math.min(guardGap, distPlayerToRim * 0.55);
      goalZ = this.z + (toRimZ / distPlayerToRim) * Math.min(guardGap, distPlayerToRim * 0.55);
      maxAiSpeed = this.aiStunTimer > 0 ? 1.0 : this.charging ? 5.6 : 4.4;
      if (
        this.charging &&
        Math.hypot(this.x - this.aiX, this.z - this.aiZ) < 1.95 &&
        this.aiJumpY === 0 &&
        this.aiStunTimer <= 0
      ) {
        this.aiJumpVel = 3.4;
      }
    } else if (this.ballState === 'airborne' && this.activeShot && !this.activeShot.scored) {
      // Crash the boards for live rebounds!
      goalX = this.ballPos.x;
      goalZ = this.ballPos.z;
      maxAiSpeed = 5.1;
    } else if (this.ballState === 'ai_held') {
      if (this.aiShotGatherTimer > 0) {
        // Telegraphed AI shot gather so player can visually read, contest, and BLOCK with E!
        this.aiShotGatherTimer = Math.max(0, this.aiShotGatherTimer - dt);
        const gatherProg = 1 - this.aiShotGatherTimer / this.aiGatherTotal;
        this.aiJumpY = Math.sin(Math.min(1, gatherProg * 1.15) * Math.PI * 0.5) * 0.44;
        this.aiJumpVel = 0;
        maxAiSpeed = 0.25;

        if (this.aiShotGatherTimer === 0) {
          const dRim = Math.hypot(this.aiX - hoop.rimPos.x, this.aiZ - hoop.rimPos.z);
          const cPct = this.defContestPct;
          const pctInt = Math.round(cPct * 100);
          const courtFloorY = (this.activeCourt?.y ?? 0) + 0.11;
          this.aiJumpVel = 2.6;
          this.aiShotPoseTimer = 0.54;
          // Let the ball leave from the shooting hand, not from a point above the head
          if (this.aiHumanActor.getHandWorldPosition('right', _shotStartScratch)) {
            _shotStartScratch.y += 0.1;
          } else {
            _shotStartScratch.set(this.aiX, courtFloorY + this.aiJumpY + 2.02, this.aiZ);
          }
          const startPos = _shotStartScratch;
          const isLayup = this.aiShotKind === 'layup';
          const target = _shotTargetScratch.copy(hoop.rimPos);
          const aiIsThree = this.isPointThreeRange(this.aiX, this.aiZ, hoop);
          const pts = aiIsThree ? 3 : 2;

          // Instant swat if player jumped to block right in AI's face at release!
          const instantSwat =
            this.jumpY > 0.3 && distToDef < BLOCK_REACH_M - 0.2;
          if (instantSwat) {
            this.launchBallisticShot(startPos, target, hoop.rimPos.y + 1.0, 'ai', hoop, pts, this.aiShotKind, false);
            if (this.activeShot) this.activeShot.blocked = true;
            this.ballVel.x = -this.ballVel.x * 0.95 + (Math.random() - 0.5) * 3.2;
            this.ballVel.z = -this.ballVel.z * 0.95 + (Math.random() - 0.5) * 3.2;
            this.ballVel.y = 2.8;
            this.audio.playRimClank();
            this.addTakeover(0.35);
            this.setCallout('🚫 REJECTED — BLOCKED!', '#38bdf8', 1.9);
          } else {
            // Chance to score when smothered, contested, bothered, or open
            const odds = isLayup ? [0.12, 0.34, 0.6, 0.88] : [0.06, 0.22, 0.44, aiIsThree ? 0.52 : 0.66];
            const makeChance = odds[cPct >= 0.72 ? 0 : cPct >= 0.4 ? 1 : cPct >= 0.18 ? 2 : 3];
            const willHit = Math.random() < makeChance;
            if (!willHit) {
              const perpX = -hoop.inwardZ;
              const perpZ = hoop.inwardX;
              const brickSpread = cPct >= 0.40 ? 0.36 : 0.24;
              target.x += hoop.inwardX * brickSpread + perpX * (Math.random() - 0.5) * 0.42;
              target.z += hoop.inwardZ * brickSpread + perpZ * (Math.random() - 0.5) * 0.42;
            }
            this.launchBallisticShot(
              startPos,
              target,
              isLayup ? hoop.rimPos.y + 0.72 : hoop.rimPos.y + 1.05 + dRim * 0.15,
              'ai',
              hoop,
              pts,
              this.aiShotKind,
              false
            );
            if (cPct >= 0.72) {
              this.addTakeover(0.18);
              this.setCallout(`🛡️ SMOTHERED ${pctInt}%!`, '#38bdf8', 1.45);
            } else if (cPct >= 0.40) {
              this.addTakeover(0.10);
              this.setCallout(`🛡️ CONTESTED ${pctInt}%!`, '#60a5fa', 1.25);
            }
          }
        }
      } else {
        // Dribble with a purpose — physically slowed when player locks in with Shift!
        const clampedByPlayer = this.defensiveClamp && distToDef < 2.25;
        const rimX = hoop.rimPos.x - this.aiX;
        const rimZ = hoop.rimPos.z - this.aiZ;
        const rimDist = Math.hypot(rimX, rimZ) || 1;
        const towardMe =
          (rimX * (this.x - this.aiX) + rimZ * (this.z - this.aiZ)) / (rimDist * Math.max(0.05, distToDef));
        const laneBlocked = distToDef < 2.8 && towardMe > 0.45;
        this.aiMoveTimer -= dt;

        if (this.aiMove === 'drive') {
          goalX = hoop.rimPos.x + hoop.inwardX * 0.8;
          goalZ = hoop.rimPos.z + hoop.inwardZ * 0.8;
          const beating = this.shakenTimer > 0;
          if (beating) {
            // Go around the defender, not through
            goalX = this.aiX + (rimX / rimDist) * 2 - hoop.inwardZ * 2.4 * this.aiDriveSide;
            goalZ = this.aiZ + (rimZ / rimDist) * 2 + hoop.inwardX * 2.4 * this.aiDriveSide;
          }
          maxAiSpeed = clampedByPlayer && laneBlocked && !beating ? 1.65 : 5.6;
          if (rimDist < 1.9) this.beginAiShot('layup', distToDef, 0.42);
          else if ((laneBlocked && distToDef < 1.6 && !beating) || this.aiMoveTimer <= 0) {
            this.beginAiShot('jumper', distToDef);
          }
        } else if (this.aiMove === 'stepback') {
          goalX = this.aiX - (rimX / rimDist) * 2;
          goalZ = this.aiZ - (rimZ / rimDist) * 2;
          maxAiSpeed = 6.2;
          if (this.aiMoveTimer <= 0) this.beginAiShot('jumper', distToDef, 0.34);
        } else {
          goalX = this.aiTargetX;
          goalZ = this.aiTargetZ;
          maxAiSpeed = clampedByPlayer ? 1.65 : 4.75;
          this.aiThinkTimer -= dt;
          if (Math.hypot(goalX - this.aiX, goalZ - this.aiZ) < 0.85 || this.aiThinkTimer <= 0) {
            this.chooseAiMove(hoop, distToDef, laneBlocked);
          }
        }
      }
    }

    const dx = goalX - this.aiX;
    const dz = goalZ - this.aiZ;
    const dist = Math.hypot(dx, dz);
    let desAiVx = 0;
    let desAiVz = 0;
    if (dist > 0.12 && this.aiShotGatherTimer <= 0) {
      const targetSpd = Math.min(maxAiSpeed, dist * 5.2);
      desAiVx = (dx / dist) * targetSpd;
      desAiVz = (dz / dist) * targetSpd;
    }
    const aiBlend = Math.min(1, dt * 13.5);
    this.aiVelX += (desAiVx - this.aiVelX) * aiBlend;
    this.aiVelZ += (desAiVz - this.aiVelZ) * aiBlend;
    this.aiX += this.aiVelX * dt;
    this.aiZ += this.aiVelZ * dt;

    // Physical NBA 2K body-up collision between player and AI (no clipping through each other!)
    const sepX = this.aiX - this.x;
    const sepZ = this.aiZ - this.z;
    const sepD = Math.hypot(sepX, sepZ);
    const minBodySep = 0.90;
    if (sepD > 0.001 && sepD < minBodySep) {
      const overlap = minBodySep - sepD;
      const nx = sepX / sepD;
      const nz = sepZ / sepD;
      const aiPush = this.defensiveClamp && this.ballState === 'ai_held' ? 0.82 : 0.5;
      this.aiX += nx * overlap * aiPush;
      this.aiZ += nz * overlap * aiPush;
      this.x -= nx * overlap * (1 - aiPush);
      this.z -= nz * overlap * (1 - aiPush);
    }

    const moveSpeed = Math.hypot(this.aiVelX, this.aiVelZ);

    const lookX = this.ballState === 'ai_held' ? hoop.rimPos.x : this.x;
    const lookZ = this.ballState === 'ai_held' ? hoop.rimPos.z : this.z;
    const desiredH = Math.atan2(lookX - this.aiX, -(lookZ - this.aiZ));
    this.aiHeading += shortestAngleDiff(this.aiHeading, desiredH) * Math.min(1, dt * 10);

    // Drive realistic downloaded RPM human actor on AI rival!
    if (this.aiHumanActor.ready) {
      const aiFwdX = Math.sin(this.aiHeading);
      const aiFwdZ = -Math.cos(this.aiHeading);
      const aiRightX = Math.cos(this.aiHeading);
      const aiRightZ = Math.sin(this.aiHeading);
      const aiFwdDot = this.aiVelX * aiFwdX + this.aiVelZ * aiFwdZ;
      const aiRightDot = this.aiVelX * aiRightX + this.aiVelZ * aiRightZ;

      const steps = pickLocomotion(aiFwdDot, aiRightDot, this.aiLocoAnim);
      this.aiLocoAnim = steps.anim;
      let aiAnim: HumanAnimClipName = steps.anim;
      let aiPose: SportsPoseMode = 'none';
      let aiPhase = this.dribblePhase;
      let aiPosePower = 0;
      let aiAnimSpeed = steps.animSpeed;
      const isLayup = this.aiShotKind === 'layup';
      if (this.aiShotGatherTimer > 0) {
        const gather = 1 - this.aiShotGatherTimer / this.aiGatherTotal;
        aiAnim = 'idle';
        aiPose = isLayup ? 'layup' : 'shoot_charge';
        aiPhase = gather * 0.72;
        aiPosePower = gather;
      } else if (this.aiShotPoseTimer > 0) {
        // Play the release from start to finish, and hold the follow-through on the way down
        const release = 1 - this.aiShotPoseTimer / 0.54;
        aiAnim = 'idle';
        aiPose = isLayup ? 'layup' : 'shoot_release';
        aiPhase = isLayup ? 0.72 + release * 0.28 : release;
      } else if (this.aiJumpY > 0.08) {
        aiAnim = 'jump';
        aiPose = 'defense_block';
      } else if (this.ballState === 'held') {
        aiPose = this.aiStunTimer > 0 ? 'none' : 'defense_clamp';
        if (this.aiHumanActor.canSidestep) {
          ({ anim: aiAnim, animSpeed: aiAnimSpeed } = pickGuardStep(steps, Math.abs(aiRightDot)));
        }
      } else if (this.ballState === 'ai_held') {
        if (this.aiMove === 'stepback') {
          aiPose = 'dribble_stepback';
          aiPhase = 1 - Math.max(0, this.aiMoveTimer) / AI_STEPBACK_S;
        } else if (!this.aiHumanActor.canDribble) {
          aiPose = 'dribble_right';
        } else if (this.aiCrossPoseTimer > 0 && !this.aiHumanActor.crossoverDone) {
          aiAnim = this.aiDribbleHand === 1 ? 'ball_cross_lefty' : 'ball_cross';
          aiAnimSpeed = CROSS_POSE_RATE;
        } else {
          const move = pickDribble(aiFwdDot, aiRightDot, this.aiDribbleAnim, this.aiDribbleHand);
          aiAnim = move.anim;
          aiAnimSpeed = move.animSpeed;
        }
      }
      this.aiDribbleAnim = aiAnim;
      this.aiHumanActor.update({
        dt,
        anim: aiAnim,
        animSpeed: aiAnim === 'idle' || aiAnim === 'jump' ? 1 : aiAnimSpeed,
        sportsPose: aiPose,
        posePhase: aiPhase,
        posePower: aiPosePower,
      });
    } else {
      if (moveSpeed > 0.35 && this.aiJumpY < 0.05) {
        this.aiStridePhase += dt * (moveSpeed * 2.2 + 2.2);
        const sw = Math.sin(this.aiStridePhase) * 0.55;
        this.aiRig.leftLegPivot.rotation.x = sw;
        this.aiRig.rightLegPivot.rotation.x = -sw;
        this.aiRig.leftArmPivot.rotation.x = this.ballState === 'held' ? -1.1 : -sw * 0.7;
        this.aiRig.rightArmPivot.rotation.x = this.ballState === 'held' ? -1.1 : sw * 0.7;
      } else {
        this.aiRig.leftLegPivot.rotation.x *= 0.82;
        this.aiRig.rightLegPivot.rotation.x *= 0.82;
        const defenseHands = this.ballState === 'held' ? -1.25 : 0;
        this.aiRig.leftArmPivot.rotation.x += (defenseHands - this.aiRig.leftArmPivot.rotation.x) * 0.18;
        this.aiRig.rightArmPivot.rotation.x += (defenseHands - this.aiRig.rightArmPivot.rotation.x) * 0.18;
      }
      if (this.aiShotPoseTimer > 0 || this.aiShotGatherTimer > 0) {
        this.aiRig.leftArmPivot.rotation.x = -2.25;
        this.aiRig.rightArmPivot.rotation.x = -2.45;
      }
    }

    const courtFloorY = (this.activeCourt?.y ?? 0) + 0.11;
    this.aiRig.root.position.set(this.aiX, courtFloorY + this.aiJumpY, this.aiZ);
    this.aiHumanActor.heightOffFloor = this.aiJumpY;
    this.aiRig.root.rotation.y = -this.aiHeading;
    this.aiCourtRing.visible = true;
    this.aiCourtRing.position.set(this.aiX, courtFloorY + 0.015, this.aiZ);
    // Visual cue on AI's floor ring: bright gold when rising up to shoot, cyan when clamped!
    this.aiCourtRingMat.color.setHex(
      this.aiShotGatherTimer > 0
        ? 0xfacc15
        : this.isStealOpen()
        ? 0x4ade80
        : this.defLockedIn
        ? 0x22d3ee
        : 0xf87171
    );

    // Compute live NBA 2K defensive contest % when player has the ball!
    const dPlayerAi = Math.hypot(this.x - this.aiX, this.z - this.aiZ);
    if (this.ballState === 'held' && this.aiStunTimer <= 0 && dPlayerAi < 2.45) {
      this.contestPct = THREE.MathUtils.clamp((2.45 - dPlayerAi) / 1.45, 0, 1);
      this.contested = this.contestPct > 0.25;
    } else {
      this.contestPct = 0;
      this.contested = false;
    }

    // Live AI rebound pickup!
    if (this.ballState === 'airborne' && this.activeShot && this.activeShot.age > 0.65 && !this.activeShot.scored) {
      if (this.ballPos.y < courtFloorY + 1.84 && Math.hypot(this.ballPos.x - this.aiX, this.ballPos.z - this.aiZ) < 1.15) {
        this.ballState = 'ai_held';
        this.activeShot = null;
        this.aiThinkTimer = 1.05;
        this.pickAiAttackSpot(hoop);
        this.setCallout('AI REBOUND! HOLD SHIFT TO LOCK IN D!', '#f87171', 1.8);
      }
    }
  }

  public update(
    dt: number,
    inputs: OnFootInputs,
    collider: SpatialColliderGrid,
    carX: number,
    carZ: number
  ): BasketballHudState {
    if (this.calloutTimer > 0) {
      this.calloutTimer = Math.max(0, this.calloutTimer - dt);
      if (this.calloutTimer === 0) this.callout = '';
    }
    if (this.crossoverTimer > 0) this.crossoverTimer = Math.max(0, this.crossoverTimer - dt);
    if (this.crossPoseTimer > 0) this.crossPoseTimer = Math.max(0, this.crossPoseTimer - dt);
    if (this.crossoverCooldown > 0) this.crossoverCooldown = Math.max(0, this.crossoverCooldown - dt);
    if (this.stepBackWindowTimer > 0) this.stepBackWindowTimer = Math.max(0, this.stepBackWindowTimer - dt);
    if (this.meterFeedbackTimer > 0) {
      this.meterFeedbackTimer = Math.max(0, this.meterFeedbackTimer - dt);
      if (this.meterFeedbackTimer === 0) {
        this.meterFeedback = '';
        this.meterFeedbackLabel = '';
      }
    }
    if (this.greenSplashTimer > 0) {
      this.greenSplashTimer = Math.max(0, this.greenSplashTimer - dt);
      const u = 1 - this.greenSplashTimer / 0.56;
      const sc = 0.7 + u * 2.3;
      this.greenSplashRing.scale.set(sc, 1, sc);
      this.greenSplashMat.opacity = Math.max(0, (1 - u) * 0.9);
      if (this.greenSplashTimer === 0) {
        this.greenSplashRing.visible = false;
      }
    }
    if (this.stepBackAnimTimer > 0) this.stepBackAnimTimer = Math.max(0, this.stepBackAnimTimer - dt);
    if (this.stepBackFaceTimer > 0) this.stepBackFaceTimer = Math.max(0, this.stepBackFaceTimer - dt);
    if (this.stealAnimTimer > 0) this.stealAnimTimer = Math.max(0, this.stealAnimTimer - dt);
    if (this.stealCooldown > 0) this.stealCooldown = Math.max(0, this.stealCooldown - dt);
    if (this.reachPenaltyTimer > 0) this.reachPenaltyTimer = Math.max(0, this.reachPenaltyTimer - dt);
    if (this.shakenTimer > 0) this.shakenTimer = Math.max(0, this.shakenTimer - dt);
    if (this.blockPoseTimer > 0) this.blockPoseTimer = Math.max(0, this.blockPoseTimer - dt);
    if (this.dunkCameraKick > 0) this.dunkCameraKick = Math.max(0, this.dunkCameraKick - dt);
    if (this.takeoverTimer > 0) {
      this.takeoverTimer = Math.max(0, this.takeoverTimer - dt);
      this.takeover = this.takeoverTimer / 18.0;
    }

    // Timed game countdown (60s Shootout & 3-Point Contest)
    if (this.shootoutActive && this.activeCourt) {
      this.shootoutTime = Math.max(0, this.shootoutTime - dt);
      if (this.shootoutTime === 0) {
        this.shootoutActive = false;
        this.audio.playBuzzer();
        if (this.score > this.bestScore) {
          this.bestScore = this.score;
          saveChoice('revere_hoops_best', String(this.bestScore));
          this.setCallout(`🏆 NEW RECORD: ${this.score} PTS!`, '#fbbf24', 3.4);
        } else {
          this.setCallout(`FINAL: ${this.score} PTS (${this.makes}/${this.attempts})`, '#38bdf8', 3.2);
        }
        if (this.mode === '3pt') {
          this.mode = 'free';
          this.spotRing.visible = false;
        }
      }
    }

    const nearCar = Math.hypot(this.x - carX, this.z - carZ) < 4.5;
    if (!this.active) {
      this.playerCourtRing.visible = false;
      this.aiCourtRing.visible = false;
      return this.getHudState(nearCar);
    }

    // Active Slam Dunk cinematic flight
    if (this.dunkAnim) {
      const da = this.dunkAnim;
      da.elapsed += dt;
      const u = Math.min(1, da.elapsed / da.duration);
      // Fast explosive takeoff gliding smoothly up to the rim (arriving right at u=0.70 slam!)
      const horizU = THREE.MathUtils.clamp(u / 0.78, 0, 1);
      const horizEase = 1 - Math.pow(1 - horizU, 1.85);
      this.x = THREE.MathUtils.lerp(da.startX, da.targetX, horizEase);
      this.z = THREE.MathUtils.lerp(da.startZ, da.targetZ, horizEase);
      // Asymmetric hang-time curve peaking near the rim before landing cleanly
      this.jumpY = Math.pow(Math.max(0, Math.sin(u * Math.PI)), 0.80) * da.peakY;
      this.leftArmPivot.rotation.x = -2.7;
      this.rightArmPivot.rotation.x = -2.7;
      this.root.position.set(this.x, this.y + this.jumpY, this.z);
      this.root.rotation.y = -this.heading;
      if (this.humanActor.ready) {
        // Use clean 'idle' base (never flailing 'jump' clip) so 2-bone IK + split-leg flight look razor sharp
        this.humanActor.update({
          dt,
          anim: 'idle',
          sportsPose: 'dunk',
          posePhase: u,
          dunkStyle: da.style,
        });
      }
      this.root.updateMatrixWorld(true);
      const fwdX = Math.sin(this.heading);
      const fwdZ = -Math.cos(this.heading);
      if (!da.slammed) {
        const hasR = this.humanActor.getHandWorldPosition('right', _handPosScratch);
        const hasL = this.humanActor.getHandWorldPosition('left', _otherHandPosScratch);
        if (da.style === 'twohand' && hasR && hasL) {
          this.ballPos
            .copy(_handPosScratch)
            .add(_otherHandPosScratch)
            .multiplyScalar(0.5);
          this.ballPos.x += fwdX * 0.04;
          this.ballPos.y += 0.06;
          this.ballPos.z += fwdZ * 0.04;
        } else if (hasR) {
          // Seat basketball right inside right palm/fingertips
          this.ballPos.set(
            _handPosScratch.x + fwdX * 0.07,
            _handPosScratch.y + 0.06,
            _handPosScratch.z + fwdZ * 0.07
          );
        } else {
          this.ballPos.set(
            this.x + fwdX * 0.34,
            this.y + this.jumpY + 2.02,
            this.z + fwdZ * 0.34
          );
        }
        // Smooth final-approach blend straight into the rim cylinder (zero teleport pop on slam!)
        if (u > 0.58) {
          const rimPull = THREE.MathUtils.clamp((u - 0.58) / 0.12, 0, 1);
          const pullEase = rimPull * rimPull;
          this.ballPos.x = THREE.MathUtils.lerp(this.ballPos.x, da.hoop.rimPos.x, pullEase);
          this.ballPos.y = THREE.MathUtils.lerp(this.ballPos.y, da.hoop.rimPos.y + 0.06, pullEase);
          this.ballPos.z = THREE.MathUtils.lerp(this.ballPos.z, da.hoop.rimPos.z, pullEase);
        }
      } else {
        // Ball rockets straight down through the swishing net while the dunker lands!
        this.ballVel.y -= GRAVITY * dt;
        this.ballPos.addScaledVector(this.ballVel, dt);
        const floorBallY = (this.activeCourt?.y ?? 0) + 0.11 + BALL_RADIUS;
        if (this.ballPos.y < floorBallY) {
          this.ballPos.y = floorBallY;
          this.ballVel.y = Math.abs(this.ballVel.y) * 0.55;
        }
        this.ballMesh.rotation.x += dt * 7.5;
      }
      if (u >= 0.70 && !da.slammed) {
        da.slammed = true;
        this.dunkCameraKick = 0.28;
        this.audio.playRimClank();
        this.ballPos.set(da.hoop.rimPos.x, da.hoop.rimPos.y - 0.04, da.hoop.rimPos.z);
        this.ballVel.set(da.hoop.inwardX * 0.9, -5.2, da.hoop.inwardZ * 0.9);
        this.activeShot = {
          owner: 'player',
          hoop: da.hoop,
          points: 2,
          kind: 'dunk',
          scored: false,
          hitRim: true,
          hitBoard: false,
          isMoneyBall: false,
          prevY: da.hoop.rimPos.y + 0.1,
          age: 0,
        };
        this.handleBasketScored(this.activeShot);
        this.ballState = 'airborne';
        this.autoReturnTimer = this.mode === '1v1' ? 1.15 : 2.1;
      }
      if (u >= 1) {
        this.dunkAnim = null;
        this.jumpY = 0;
        this.jumpVel = 0;
      }
      const dunkFloorY = (this.activeCourt?.y ?? 0) + 0.11;
      this.playerCourtRing.visible = true;
      this.playerCourtRing.position.set(this.x, dunkFloorY + 0.015, this.z);
      this.ballMesh.position.copy(this.ballPos);
      this.ballShadow.position.set(this.ballPos.x, dunkFloorY + 0.015, this.ballPos.z);
      if (this.activeCourt) this.updateAiOpponent(dt, this.getAttackHoop(this.activeCourt));
      return this.getHudState(nearCar);
    }

    // 1. Edge-triggered simplified sports inputs (Q skill/steal, E jump/block/rebound)
    const specialPressed = Boolean(inputs.special) && !this.prevSpecialInput;
    const jumpBlockPressed = Boolean(inputs.jumpBlock) && !this.prevJumpBlockInput;
    this.prevSpecialInput = Boolean(inputs.special);
    this.prevJumpBlockInput = Boolean(inputs.jumpBlock);

    this.defensiveClamp = false;

    if (this.activeCourt && !this.suppressBasketball) {
      const hoop = this.getAttackHoop(this.activeCourt);
      const lockedToSpot = this.mode === '3pt' || this.mode === 'world';
      const onDefense =
        this.aiActive &&
        (this.ballState === 'ai_held' ||
          (this.ballState === 'airborne' && this.activeShot?.owner === 'ai'));

      const inFwd = (inputs.forward ? 1 : 0) - (inputs.backward ? 1 : 0);
      const inRight = (inputs.right ? 1 : 0) - (inputs.left ? 1 : 0);
      const camFwdX = this.courtCamAnchorDirX;
      const camFwdZ = this.courtCamAnchorDirZ;
      const camRightX = -camFwdZ;
      const camRightZ = camFwdX;

      if (onDefense) {
        // === SIMPLIFIED 2K DEFENSE: Shift Clamp, Q Steal, E (or Space) Block / Rebound ===
        this.defensiveClamp = inputs.sprint;

        // Q: Reach-In Steal Swipe!
        if (specialPressed && this.stealCooldown <= 0 && this.ballState === 'ai_held') {
          this.stealAnimTimer = 0.28;
          this.stealCooldown = 0.85;
          this.stamina = Math.max(0, this.stamina - 0.14);
          if (this.isStealOpen()) {
            this.audio.playDribble();
            this.giveBall();
            this.addTakeover(0.32);
            this.setCallout('⚡ STEAL! YOUR BALL!', '#38bdf8', 1.6);
          } else {
            // A bad reach costs you: you're off balance, and the ball-handler gets more careful
            const inReach = Math.hypot(this.x - this.aiX, this.z - this.aiZ) < STEAL_REACH_M;
            this.stealCooldown = 1.2;
            this.reachPenaltyTimer = 0.45;
            if (inReach) this.failedReaches++;
            this.setCallout(inReach ? 'BALL PROTECTED!' : 'REACH-IN WHIFF!', '#fca5a5', 0.8);
          }
        }
      } else if (this.ballState === 'held' && !this.charging && !lockedToSpot) {
        // === SIMPLIFIED 2K OFFENSE: Q Cross (or S+Q Step-Back!) ===
        if (specialPressed && this.crossoverCooldown <= 0 && this.stamina > 0.08) {
          if (inputs.backward) {
            // S + Q: Step-Back separation (+ arms Rhythm Step-Back green boost!)
            this.dribbleHand = this.dribbleHand === 1 ? -1 : 1;
            this.crossoverTimer = 0.32;
            this.stepBackAnimTimer = 0.34;
            this.stepBackFaceTimer = 0.72;
            this.crossoverCooldown = 0.62;
            this.stepBackWindowTimer = 0.72;
            this.stamina = Math.max(0, this.stamina - 0.15);
            const awayX = this.x - hoop.rimPos.x;
            const awayZ = this.z - hoop.rimPos.z;
            const dAway = Math.hypot(awayX, awayZ) || 1;
            this.crossoverBurstX = (awayX / dAway) * 8.6;
            this.crossoverBurstZ = (awayZ / dAway) * 8.6;
            this.audio.playDribble();
            if (this.aiActive && Math.hypot(this.x - this.aiX, this.z - this.aiZ) < 2.8) {
              this.aiStunTimer = 1.0;
              this.addTakeover(0.18);
              this.setCallout('🔥 STEP-BACK — WIDE OPEN!', '#38bdf8', 1.3);
            } else {
              this.setCallout('STEP-BACK!', '#38bdf8', 0.9);
            }
          } else {
            // Q: Quick Crossover!
            this.dribbleHand = this.dribbleHand === 1 ? -1 : 1;
            this.crossoverTimer = 0.32;
            this.crossPoseTimer = CROSS_POSE_S;
            this.stepBackAnimTimer = 0;
            this.crossoverCooldown = 0.58;
            this.stamina = Math.max(0, this.stamina - 0.14);
            this.crossoverBurstX = camRightX * this.dribbleHand * 9.0;
            this.crossoverBurstZ = camRightZ * this.dribbleHand * 9.0;
            this.audio.playDribble();
            if (this.aiActive && Math.hypot(this.x - this.aiX, this.z - this.aiZ) < 2.65) {
              this.aiStunTimer = 1.05;
              this.addTakeover(0.18);
              this.setCallout('⚡ ANKLE BREAKER CROSSOVER!', '#fbbf24', 1.35);
            } else {
              this.setCallout('CROSSOVER!', '#a78bfa', 0.85);
            }
          }
        }
      }

      let moveX = lockedToSpot ? 0 : camFwdX * inFwd + camRightX * inRight;
      let moveZ = lockedToSpot ? 0 : camFwdZ * inFwd + camRightZ * inRight;
      const mLen = Math.hypot(moveX, moveZ);
      if (mLen > 0.01) {
        moveX /= mLen;
        moveZ /= mLen;
      }

      // 2K Turbo Stamina drain/recovery
      const turboWanted = inputs.sprint && !onDefense && mLen > 0.05 && this.stamina > 0.04;
      if (turboWanted) {
        this.stamina = Math.max(0, this.stamina - dt * (this.takeoverTimer > 0 ? 0.14 : 0.26));
      } else {
        this.stamina = Math.min(1, this.stamina + dt * 0.34);
      }

      const takeoverSpeedMult = this.takeoverTimer > 0 ? 1.12 : 1.0;
      let maxSpeed = onDefense
        ? this.defensiveClamp
          ? 5.6
          : 6.4
        : turboWanted
        ? 7.8 * takeoverSpeedMult
        : 5.3 * takeoverSpeedMult;
      if (this.charging) maxSpeed *= 0.22;
      if (this.reachPenaltyTimer > 0) maxSpeed *= 0.4;
      if (this.shakenTimer > 0) maxSpeed *= 0.55;

      this.wantedSpeed = mLen > 0.05 ? maxSpeed : 0;

      let targetVx = moveX * maxSpeed + (this.crossoverTimer > 0 ? this.crossoverBurstX : 0);
      let targetVz = moveZ * maxSpeed + (this.crossoverTimer > 0 ? this.crossoverBurstZ : 0);

      // True NBA 2K Lock-In Defense: holding Shift shades & locks you onto the AI's hip between AI and hoop!
      if (onDefense && this.defensiveClamp && this.shakenTimer <= 0 && this.aiActive && this.ballState === 'ai_held') {
        const aiToRimX = hoop.rimPos.x - this.aiX;
        const aiToRimZ = hoop.rimPos.z - this.aiZ;
        const dAiRim = Math.hypot(aiToRimX, aiToRimZ) || 1;
        const guardDist = this.aiShotGatherTimer > 0 ? 1.05 : 1.32;
        const idealX = this.aiX + (aiToRimX / dAiRim) * Math.min(guardDist, dAiRim * 0.55);
        const idealZ = this.aiZ + (aiToRimZ / dAiRim) * Math.min(guardDist, dAiRim * 0.55);
        const toIdealX = idealX - this.x;
        const toIdealZ = idealZ - this.z;
        const dIdeal = Math.hypot(toIdealX, toIdealZ);
        if (dIdeal > 0.12 && dIdeal < 5.5) {
          const pullSpd = Math.min(6.8, dIdeal * 5.2);
          const assistWeight = mLen > 0.05 ? 0.58 : 0.92;
          targetVx = targetVx * (1 - assistWeight * 0.5) + (toIdealX / dIdeal) * pullSpd * assistWeight;
          targetVz = targetVz * (1 - assistWeight * 0.5) + (toIdealZ / dIdeal) * pullSpd * assistWeight;
        }
      }

      // Smooth 2K27 footwork inertia (snappy first-step launch + athletic deceleration instead of instant digital steps!)
      const hasMove = mLen > 0.05 || this.crossoverTimer > 0 || (onDefense && this.defensiveClamp);
      const accelRate = this.crossoverTimer > 0 ? 24.0 : hasMove ? 18.5 : 13.5;
      const vLerp = Math.min(1, dt * accelRate);
      this.velX += (targetVx - this.velX) * vLerp;
      this.velZ += (targetVz - this.velZ) * vLerp;
      this.x += this.velX * dt;
      this.z += this.velZ * dt;
      this.speed = Math.hypot(this.velX, this.velZ);

      if (onDefense && this.aiActive) {
        // Face the ball-handler squarely in NBA 2K defensive stance!
        const defAngle = Math.atan2(this.aiX - this.x, -(this.aiZ - this.z));
        this.heading += shortestAngleDiff(this.heading, defAngle) * Math.min(1, dt * 14);
      } else if (this.charging || lockedToSpot || this.stepBackFaceTimer > 0) {
        const aimAngle = Math.atan2(hoop.rimPos.x - this.x, -(hoop.rimPos.z - this.z));
        this.heading += shortestAngleDiff(this.heading, aimAngle) * Math.min(1, dt * 13);
      } else if (mLen > 0.05) {
        const moveHeading = Math.atan2(moveX, -moveZ);
        this.heading += shortestAngleDiff(this.heading, moveHeading) * Math.min(1, dt * 11);
      } else {
        const aimAngle = Math.atan2(hoop.rimPos.x - this.x, -(hoop.rimPos.z - this.z));
        this.heading += shortestAngleDiff(this.heading, aimAngle) * Math.min(1, dt * 4.5);
      }
    } else {
      // Standard third-person neighborhood walking (distinct from 2K court controls!)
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

    // Building & fence collision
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

    // Detect if player stepped onto or left any of Revere's 12 basketball courts
    this.detectCourtAndBall(false);
    this.dressForPlace();

    // 2. Shoot / Fadeaway / Layup / Dunk / Block Swat / Jump logic
    const shootJustPressed = inputs.shoot && !this.prevShootInput;
    const shootJustReleased = !inputs.shoot && this.prevShootInput;
    this.prevShootInput = inputs.shoot;
    const onDefenseNow =
      Boolean(this.activeCourt) &&
      !this.suppressBasketball &&
      this.aiActive &&
      (this.ballState === 'ai_held' ||
        (this.ballState === 'airborne' && this.activeShot?.owner === 'ai'));

    const tryBlockOrRebound = (): void => {
      if (this.jumpY <= 0.05) {
        // Athletic 2K vertical leap (~1.22m apex — reaches rim & high jump-shot releases!)
        this.jumpVel = this.activeCourt ? 5.95 : 4.8;
        if (this.activeCourt) this.blockPoseTimer = 0.58;
      } else if (this.activeCourt) {
        this.blockPoseTimer = Math.max(this.blockPoseTimer, 0.35);
      }

      if (
        this.activeCourt &&
        this.ballState === 'airborne' &&
        this.activeShot &&
        this.activeShot.age > 1.25 &&
        this.activeShot.owner === 'player'
      ) {
        this.advanceContestSpotOrPossession(this.activeShot.scored, this.activeShot.owner);
      }
    };

    // Continuous active mid-air BLOCK & REBOUND window while airborne with hands up!
    if (
      this.activeCourt &&
      !this.suppressBasketball &&
      this.ballState === 'airborne' &&
      this.activeShot &&
      !this.activeShot.scored &&
      (this.blockPoseTimer > 0 || this.jumpY > 0.25)
    ) {
      const dBall = Math.hypot(this.ballPos.x - this.x, this.ballPos.z - this.z);
      const reachY = this.y + this.jumpY * 0.75 + 2.35;
      if (
        this.aiActive &&
        this.activeShot.owner === 'ai' &&
        !this.activeShot.blocked &&
        this.activeShot.age < 0.95 &&
        dBall < BLOCK_REACH_M &&
        this.ballPos.y <= reachY
      ) {
        this.activeShot.blocked = true;
        this.ballVel.x = -this.ballVel.x * 0.95 + (Math.random() - 0.5) * 3.5;
        this.ballVel.z = -this.ballVel.z * 0.95 + (Math.random() - 0.5) * 3.5;
        this.ballVel.y = 2.6;
        this.audio.playRimClank();
        this.addTakeover(0.35);
        this.setCallout('🚫 REJECTED — BLOCKED!', '#38bdf8', 1.9);
      } else if (
        this.activeShot.age > 0.45 &&
        dBall < REBOUND_REACH_M &&
        this.ballPos.y <= reachY
      ) {
        if (this.mode === '3pt' || this.mode === 'world') {
          this.advanceContestSpotOrPossession(false, 'player');
        } else {
          this.giveBall();
          this.addTakeover(0.22);
          this.setCallout('💪 SNAGGED THE BOARD!', '#4ade80', 1.35);
        }
      }
    }

    if (this.activeCourt && !this.suppressBasketball && this.ballState === 'held') {
      const hoop = this.getAttackHoop(this.activeCourt);
      const distRim = Math.hypot(this.x - hoop.rimPos.x, this.z - hoop.rimPos.z);
      const isDrivingDunk =
        (inputs.sprint && this.stamina > 0.05 && this.speed > 2.0 && distRim < 4.35) ||
        distRim < 2.55;
      const isDrivingLayup = !isDrivingDunk && distRim < 3.65 && (inputs.sprint || this.speed > 2.2);
      const isFadeaway = !isDrivingDunk && !isDrivingLayup && inputs.backward && distRim >= 3.2;

      if (shootJustPressed) {
        if (isDrivingDunk) {
          this.startSlamDunk(hoop, inputs.sprint);
        } else {
          this.charging = true;
          this.isChargingLayup = isDrivingLayup;
          this.isChargingFadeaway = isFadeaway;
          this.shotMeter = 0;
          this.meterFeedbackTimer = 0;
          this.meterFeedback = '';
        }
      }
      if (this.charging) {
        const fillSpeed = this.isChargingLayup ? 1.36 : 1.08;
        this.shotMeter += dt * fillSpeed;
        // True 2K27 Jump-Shot Gather & Rise: player smoothly rises toward jump apex as meter enters green zone!
        const riseProgress = THREE.MathUtils.clamp((this.shotMeter - 0.16) / 0.58, 0, 1);
        const risePeak = this.isChargingLayup ? 0.52 : this.isChargingFadeaway ? 0.44 : 0.38;
        this.jumpY = Math.sin(riseProgress * Math.PI * 0.5) * risePeak;
        this.jumpVel = 0;
        if (this.isChargingLayup && distRim > 0.9) {
          // Smooth finger-roll glide toward the basket during layup charge
          const toRimX = (hoop.rimPos.x - this.x) / distRim;
          const toRimZ = (hoop.rimPos.z - this.z) / distRim;
          this.x += toRimX * 2.8 * dt;
          this.z += toRimZ * 2.8 * dt;
        }
        if (shootJustReleased || this.shotMeter >= 1.0) {
          this.shotMeter = Math.min(1.0, this.shotMeter);
          this.releaseShot(this.isChargingLayup, this.isChargingFadeaway);
          this.isChargingLayup = false;
          this.isChargingFadeaway = false;
        }
      } else if (jumpBlockPressed && this.jumpY === 0) {
        // E on offense: Dunk when near the rim (< 3.95m), otherwise athletic vertical hop!
        if (distRim < 3.95 && this.mode !== '3pt' && this.mode !== 'world') {
          this.startSlamDunk(hoop, inputs.sprint);
        } else {
          this.jumpVel = 5.5;
        }
      }
    } else if (!this.suppressBasketball && (jumpBlockPressed || shootJustPressed)) {
      if (onDefenseNow || jumpBlockPressed || this.activeCourt) {
        tryBlockOrRebound();
      } else if (this.jumpY === 0) {
        this.jumpVel = 4.8;
      }
    }

    // 3. Drive Realistic Downloaded RPM Human Actor (or procedural fallback while loading!)
    if (this.shotPoseTimer > 0) this.shotPoseTimer = Math.max(0, this.shotPoseTimer - dt);
    const absSpeed = Math.abs(this.speed);

    // Sync root transform before updating actor & reading hand bone world positions
    this.root.position.set(this.x, this.y + this.jumpY, this.z);
    this.humanActor.heightOffFloor = this.jumpY;
    this.root.rotation.y = -this.heading;

    if (this.humanActor.ready) {
      if (this.externalSportsPose) {
        this.humanActor.update({
          dt,
          anim: this.externalSportsPose.anim,
          animSpeed: this.externalSportsPose.animSpeed ?? 1.0,
          sportsPose: this.externalSportsPose.sportsPose,
          posePhase: this.externalSportsPose.posePhase ?? 0,
          posePower: this.externalSportsPose.posePower ?? 0,
          poseSide: this.externalSportsPose.poseSide,
          isFadeaway: this.externalSportsPose.isFadeaway,
          stroke: this.externalSportsPose.stroke,
          strikePoint: this.externalSportsPose.strikePoint,
          stretch: this.externalSportsPose.stretch,
        });
      } else {
        let anim: HumanAnimClipName = 'idle';
        let animSpeed = 1.0;
        let sportsPose: SportsPoseMode = 'none';
        let posePhase = this.dribblePhase;
        let posePower = this.shotMeter;
        let poseSide: 1 | -1 = this.dribbleHand;
        let isFadeawayPose = false;

        if (this.jumpY > 0.08) {
          const holdsBall = this.ballState === 'held' && Boolean(this.activeCourt) && !this.suppressBasketball;
          const isCleanAirPose = this.charging || this.shotPoseTimer > 0 || this.blockPoseTimer > 0 || holdsBall;
          anim = isCleanAirPose ? 'idle' : 'jump';
          this.locoAnim = this.dribbleAnim = anim;
          if (this.blockPoseTimer > 0) {
            sportsPose = 'defense_block';
          } else if (this.shotPoseTimer > 0) {
            sportsPose = this.lastReleaseWasLayup ? 'layup' : 'shoot_release';
            posePhase = this.releasePhase();
            isFadeawayPose = this.lastReleaseWasFadeaway;
          } else if (this.charging) {
            sportsPose = this.isChargingLayup ? 'layup' : 'shoot_charge';
            posePhase = this.shotMeter;
            isFadeawayPose = this.isChargingFadeaway;
          } else if (holdsBall) {
            // Both hands on the ball during a hop
            sportsPose = 'dribble_stepback';
            posePhase = 0.5;
          } else {
            sportsPose = 'none';
          }
        } else if (this.defensiveClamp) {
          const pFwdX = Math.sin(this.heading);
          const pFwdZ = -Math.cos(this.heading);
          const pRightX = Math.cos(this.heading);
          const pRightZ = Math.sin(this.heading);
          const pFwdDot = this.velX * pFwdX + this.velZ * pFwdZ;
          const pRightDot = this.velX * pRightX + this.velZ * pRightZ;
          const steps = pickLocomotion(pFwdDot, pRightDot, this.locoAnim);
          this.locoAnim = this.dribbleAnim = steps.anim;
          ({ anim, animSpeed } = this.humanActor.canSidestep ? pickGuardStep(steps, Math.abs(pRightDot)) : steps);
          sportsPose = this.stealAnimTimer > 0 ? 'defense_steal' : 'defense_clamp';
          posePhase = this.stealAnimTimer > 0 ? 1 - this.stealAnimTimer / 0.28 : this.dribblePhase;
        } else {
          const pFwdX = Math.sin(this.heading);
          const pFwdZ = -Math.cos(this.heading);
          const pRightX = Math.cos(this.heading);
          const pRightZ = Math.sin(this.heading);
          // On the street the body always faces the way it walks, so only signed speed matters
          const onCourt = Boolean(this.activeCourt) && !this.suppressBasketball;
          const pFwdDot = onCourt ? this.velX * pFwdX + this.velZ * pFwdZ : this.speed;
          const pRightDot = onCourt ? this.velX * pRightX + this.velZ * pRightZ : 0;
          ({ anim, animSpeed } = pickLocomotion(pFwdDot, pRightDot, this.locoAnim));
          const steps = anim;

          if (this.activeCourt && !this.suppressBasketball) {
            if (this.charging) {
              sportsPose = this.isChargingLayup ? 'layup' : 'shoot_charge';
              posePhase = this.shotMeter;
              isFadeawayPose = this.isChargingFadeaway;
            } else if (this.shotPoseTimer > 0) {
              sportsPose = this.lastReleaseWasLayup ? 'layup' : 'shoot_release';
              posePhase = this.releasePhase();
              isFadeawayPose = this.lastReleaseWasFadeaway;
            } else if (this.stealAnimTimer > 0) {
              sportsPose = 'defense_steal';
              posePhase = 1 - this.stealAnimTimer / 0.28;
            } else if (this.blockPoseTimer > 0) {
              sportsPose = 'defense_block';
            } else if (this.ballState === 'held') {
              if (this.stepBackAnimTimer > 0) {
                sportsPose = 'dribble_stepback';
                posePhase = 1 - this.stepBackAnimTimer / 0.34;
              } else if (this.humanActor.canDribble) {
                if (this.crossPoseTimer > 0 && !this.humanActor.crossoverDone) {
                  anim = this.dribbleHand === 1 ? 'ball_cross_lefty' : 'ball_cross';
                  animSpeed = CROSS_POSE_RATE;
                } else {
                  // The body turns to where it is going, so sideways only counts while it faces the rim
                  const turning = this.wantedSpeed > 0 && this.stepBackFaceTimer <= 0;
                  const move = turning
                    ? pickDribble(absSpeed, 0, this.dribbleAnim, this.dribbleHand, this.wantedSpeed)
                    : pickDribble(pFwdDot, pRightDot, this.dribbleAnim, this.dribbleHand);
                  anim = move.anim;
                  animSpeed = move.animSpeed;
                }
              } else if (this.crossoverTimer > 0) {
                sportsPose = 'dribble_crossover';
                posePhase = 1 - this.crossoverTimer / 0.32;
                poseSide = this.dribbleHand;
              } else {
                sportsPose = this.dribbleHand === 1 ? 'dribble_right' : 'dribble_left';
              }
            }
          }
          this.dribbleAnim = anim;
          this.locoAnim = steps;
        }

        this.humanActor.update({
          dt,
          anim,
          animSpeed,
          sportsPose,
          posePhase,
          posePower,
          poseSide,
          isFadeaway: isFadeawayPose,
        });
      }
    } else {
      if (absSpeed > 0.25 && this.jumpY < 0.05) {
        this.stridePhase += dt * (absSpeed * 2.1 + 2.5);
        const amp = Math.min(0.68, absSpeed * 0.095);
        const sw = Math.sin(this.stridePhase) * amp;
        this.leftLegPivot.rotation.x = sw;
        this.rightLegPivot.rotation.x = -sw;
        this.leftArmPivot.rotation.x = this.ballState === 'held' && this.dribbleHand === -1 ? 0.45 : -sw * 0.72;
        this.rightArmPivot.rotation.x = this.ballState === 'held' && this.dribbleHand === 1 ? 0.45 : sw * 0.72;
        this.body.position.y = Math.abs(Math.cos(this.stridePhase)) * 0.055;
      } else {
        this.leftLegPivot.rotation.x *= 0.82;
        this.rightLegPivot.rotation.x *= 0.82;
        this.leftArmPivot.rotation.x *= 0.82;
        this.rightArmPivot.rotation.x *= 0.82;
        this.body.position.y *= 0.82;
      }

      if (this.charging) {
        const lift = -Math.min(2.25, 0.9 + this.shotMeter * 1.45);
        this.leftArmPivot.rotation.x = lift;
        this.rightArmPivot.rotation.x = lift;
        this.body.position.y = -0.07 * (1 - this.shotMeter);
      } else if (this.shotPoseTimer > 0 || this.blockPoseTimer > 0) {
        this.leftArmPivot.rotation.x = -2.2;
        this.rightArmPivot.rotation.x = -2.45;
      }
    }

    // 4. Update 1v1 AI, 2K under-foot indicator ring & Real 3D Basketball Physics (hand-bone bound!)
    if (this.activeCourt && !this.suppressBasketball) {
      this.playerCourtRing.visible = true;
      this.playerCourtRing.position.set(this.x, this.activeCourt.y + 0.125, this.z);
      this.playerCourtRingMat.color.setHex(
        this.takeoverTimer > 0 ? 0xfbbf24 : this.defensiveClamp ? 0x22d3ee : 0x3b82f6
      );
      const hoop = this.getAttackHoop(this.activeCourt);
      this.updateAiOpponent(dt, hoop);
      this.root.updateMatrixWorld(true);
      this.aiRig.root.updateMatrixWorld(true);
      this.updateBasketballPhysics(dt, absSpeed);
    } else {
      this.playerCourtRing.visible = false;
      this.aiCourtRing.visible = false;
    }

    return this.getHudState(nearCar);
  }

  /** Progress of the release. A layup carries on from the raised arm instead of starting over. */
  private releasePhase(): number {
    const release = 1 - this.shotPoseTimer / 0.54;
    return this.lastReleaseWasLayup ? 0.72 + release * 0.28 : release;
  }

  /** Puts the ball between both hands. */
  private holdBall(who: RiggedHumanActor, fwdX: number, fwdZ: number): void {
    if (!who.getHandWorldPosition('right', _handPosScratch) || !who.getHandWorldPosition('left', _otherHandPosScratch)) {
      return;
    }
    this.ballPos.addVectors(_handPosScratch, _otherHandPosScratch).multiplyScalar(0.5);
    this.ballPos.x += fwdX * 0.06;
    this.ballPos.y += 0.06;
    this.ballPos.z += fwdZ * 0.06;
  }

  /**
   * Call after placing the ball. When it is held in a new way (picked up, gathered, dribbled again) it
   * moves there within about a tenth of a second instead of jumping.
   */
  private glideBall(dt: number, grip: string): void {
    if (grip !== this.ballGrip) {
      this.ballGrip = grip;
      this.ballGlide.subVectors(this.ballLast, this.ballPos);
      // Far away means a new possession, not a hand moving
      if (this.ballGlide.length() > 1.5) this.ballGlide.set(0, 0, 0);
    }
    this.ballGlide.multiplyScalar(Math.exp(-dt * 20));
    this.ballPos.add(this.ballGlide);
    this.ballLast.copy(this.ballPos);
  }

  private updateBasketballPhysics(dt: number, absSpeed: number): void {
    if (this.ballState === 'hidden') return;
    const courtFloorY = (this.activeCourt?.y ?? 0) + 0.11;

    if (this.ballState === 'held') {
      const fwdX = Math.sin(this.heading);
      const fwdZ = -Math.cos(this.heading);
      const rightX = Math.cos(this.heading);
      const rightZ = Math.sin(this.heading);

      if (this.charging) {
        const hasR = this.humanActor.getHandWorldPosition('right', _handPosScratch);
        const hasL = this.humanActor.getHandWorldPosition('left', _otherHandPosScratch);
        if (!this.isChargingLayup && hasR && hasL) {
          // Seat ball right between shooting palm (58%) & guide hand (42%), cradled cleanly on fingertips
          this.ballPos.set(
            _handPosScratch.x * 0.58 + _otherHandPosScratch.x * 0.42 + fwdX * 0.04,
            _handPosScratch.y * 0.58 + _otherHandPosScratch.y * 0.42 + 0.085,
            _handPosScratch.z * 0.58 + _otherHandPosScratch.z * 0.42 + fwdZ * 0.04
          );
        } else if (hasR) {
          this.ballPos.set(
            _handPosScratch.x + fwdX * 0.06,
            _handPosScratch.y + 0.095,
            _handPosScratch.z + fwdZ * 0.06
          );
        } else {
          const liftY = this.y + this.jumpY + 1.48 + this.shotMeter * 0.56;
          this.ballPos.set(this.x + fwdX * 0.34, liftY, this.z + fwdZ * 0.34);
        }
        this.glideBall(dt, 'gather');
      } else if (this.humanActor.canDribble) {
        if (this.humanActor.getBallWorldPosition(this.ballPos)) {
          if (this.humanActor.ballBounced) this.audio.playDribble();
          this.glideBall(dt, 'dribble');
        } else {
          this.holdBall(this.humanActor, fwdX, fwdZ);
          this.glideBall(dt, 'hold');
        }
        this.ballPos.y = Math.max(this.ballPos.y, courtFloorY + BALL_RADIUS);
      } else {
        const rate = absSpeed > 0.3 ? 9.8 : 6.4;
        this.dribblePhase += dt * rate;
        const bounce = Math.abs(Math.sin(this.dribblePhase));
        const sinVal = Math.sin(this.dribblePhase);
        if (this.lastDribbleSign >= 0 && sinVal < 0) {
          this.audio.playDribble();
        }
        this.lastDribbleSign = sinVal;

        const targetHandSide: 'left' | 'right' = this.dribbleHand === 1 ? 'right' : 'left';
        const prevHandSide: 'left' | 'right' = this.dribbleHand === 1 ? 'left' : 'right';
        const floorX = this.x + rightX * (0.34 * this.dribbleHand) + fwdX * 0.30;
        const floorZ = this.z + rightZ * (0.34 * this.dribbleHand) + fwdZ * 0.30;

        if (this.crossoverTimer > 0 && this.stepBackAnimTimer <= 0) {
          // Cross the ball cleanly from the old hand across the body to the new hand with a low mid-cross bounce!
          const u = THREE.MathUtils.clamp(1 - this.crossoverTimer / 0.32, 0, 1);
          const midBounce = Math.abs(Math.sin((u - 0.5) * Math.PI));
          if (
            this.humanActor.getHandWorldPosition(prevHandSide, _otherHandPosScratch) &&
            this.humanActor.getHandWorldPosition(targetHandSide, _handPosScratch)
          ) {
            this.ballPos.lerpVectors(_otherHandPosScratch, _handPosScratch, u);
            this.ballPos.y = THREE.MathUtils.lerp(courtFloorY + BALL_RADIUS, this.ballPos.y - 0.06, midBounce);
          } else {
            this.ballPos.set(
              this.x + rightX * THREE.MathUtils.lerp(-0.34 * this.dribbleHand, 0.34 * this.dribbleHand, u) + fwdX * 0.36,
              courtFloorY + BALL_RADIUS + midBounce * 0.72,
              this.z + rightZ * THREE.MathUtils.lerp(-0.34 * this.dribbleHand, 0.34 * this.dribbleHand, u) + fwdZ * 0.36
            );
          }
        } else if (
          this.stepBackAnimTimer > 0 &&
          this.humanActor.getHandWorldPosition('right', _handPosScratch) &&
          this.humanActor.getHandWorldPosition('left', _otherHandPosScratch)
        ) {
          this.ballPos.set(
            (_handPosScratch.x + _otherHandPosScratch.x) * 0.5 + fwdX * 0.06,
            (_handPosScratch.y + _otherHandPosScratch.y) * 0.5 + 0.06,
            (_handPosScratch.z + _otherHandPosScratch.z) * 0.5 + fwdZ * 0.06
          );
        } else if (this.humanActor.getHandWorldPosition(targetHandSide, _handPosScratch)) {
          const handWeight = Math.pow(bounce, 0.72);
          this.ballPos.set(
            THREE.MathUtils.lerp(floorX, _handPosScratch.x + fwdX * 0.04, handWeight),
            THREE.MathUtils.lerp(courtFloorY + BALL_RADIUS, Math.max(courtFloorY + BALL_RADIUS + 0.1, _handPosScratch.y - 0.08), handWeight),
            THREE.MathUtils.lerp(floorZ, _handPosScratch.z + fwdZ * 0.04, handWeight)
          );
        } else {
          const ballH = courtFloorY + BALL_RADIUS + bounce * 0.88;
          this.ballPos.set(floorX, ballH, floorZ);
        }

        if (this.dribbleHand === 1) {
          this.rightArmPivot.rotation.x = 0.25 + (1 - bounce) * 0.44;
        } else {
          this.leftArmPivot.rotation.x = 0.25 + (1 - bounce) * 0.44;
        }
      }
      this.ballMesh.rotation.x += dt * 4.5;
    } else if (this.ballState === 'ai_held') {
      const fwdX = Math.sin(this.aiHeading);
      const fwdZ = -Math.cos(this.aiHeading);
      const rightX = Math.cos(this.aiHeading);
      const rightZ = Math.sin(this.aiHeading);
      if (this.aiShotGatherTimer > 0) {
        const hasR = this.aiHumanActor.getHandWorldPosition('right', _handPosScratch);
        const hasL = this.aiHumanActor.getHandWorldPosition('left', _otherHandPosScratch);
        if (hasR && hasL) {
          this.ballPos.set(
            _handPosScratch.x * 0.58 + _otherHandPosScratch.x * 0.42 + fwdX * 0.04,
            _handPosScratch.y * 0.58 + _otherHandPosScratch.y * 0.42 + 0.085,
            _handPosScratch.z * 0.58 + _otherHandPosScratch.z * 0.42 + fwdZ * 0.04
          );
        } else if (hasR) {
          this.ballPos.set(
            _handPosScratch.x + fwdX * 0.06,
            _handPosScratch.y + 0.095,
            _handPosScratch.z + fwdZ * 0.06
          );
        } else {
          const g = 1 - this.aiShotGatherTimer / this.aiGatherTotal;
          this.ballPos.set(this.aiX + fwdX * 0.34, courtFloorY + this.aiJumpY + 1.52 + g * 0.52, this.aiZ + fwdZ * 0.34);
        }
        this.glideBall(dt, 'ai_gather');
      } else if (this.aiHumanActor.canDribble) {
        if (this.aiHumanActor.getBallWorldPosition(this.ballPos)) {
          if (this.aiHumanActor.ballBounced) this.audio.playDribble();
          this.glideBall(dt, 'ai_dribble');
        } else {
          this.holdBall(this.aiHumanActor, fwdX, fwdZ);
          this.glideBall(dt, 'ai_hold');
        }
        this.ballPos.y = Math.max(this.ballPos.y, courtFloorY + BALL_RADIUS);
      } else {
        this.dribblePhase += dt * 8.6;
        const bounce = Math.abs(Math.sin(this.dribblePhase));
        const aiFloorX = this.aiX + rightX * 0.34 + fwdX * 0.28;
        const aiFloorZ = this.aiZ + rightZ * 0.34 + fwdZ * 0.28;
        if (this.aiHumanActor.getHandWorldPosition('right', _handPosScratch)) {
          const hw = Math.pow(bounce, 0.72);
          this.ballPos.set(
            THREE.MathUtils.lerp(aiFloorX, _handPosScratch.x + fwdX * 0.04, hw),
            THREE.MathUtils.lerp(courtFloorY + BALL_RADIUS, Math.max(courtFloorY + BALL_RADIUS + 0.1, _handPosScratch.y - 0.08), hw),
            THREE.MathUtils.lerp(aiFloorZ, _handPosScratch.z + fwdZ * 0.04, hw)
          );
        } else {
          this.ballPos.set(aiFloorX, courtFloorY + BALL_RADIUS + bounce * 0.85, aiFloorZ);
        }
      }
      this.ballMesh.rotation.x += dt * 4.5;
    } else if (this.ballState === 'airborne') {
      // Steps stay under 1/240 s so slow devices get the same bounces as fast ones
      const substeps = Math.max(4, Math.ceil(dt * 240));
      const subDt = dt / substeps;
      const meta = this.activeShot;
      if (meta) meta.age += dt;

      for (let s = 0; s < substeps; s++) {
        const prevY = this.ballPos.y;
        // Exact solution under constant gravity: a perfect shot lands the same at any frame rate
        this.ballPos.x += this.ballVel.x * subDt;
        this.ballPos.y += this.ballVel.y * subDt - 0.5 * GRAVITY * subDt * subDt;
        this.ballPos.z += this.ballVel.z * subDt;
        this.ballVel.y -= GRAVITY * subDt;

        // 1. Backboard & 3D Rim Torus collision on both hoops of the active court
        if (this.activeCourt) {
          for (let hIdx = 0; hIdx < 2; hIdx++) {
            const hoop = this.activeCourt.hoops[hIdx];

            // Backboard plane collision (width 1.83m, height 1.07m centered at hoop.boardPos)
            const bdx = this.ballPos.x - hoop.boardPos.x;
            const bdy = this.ballPos.y - hoop.boardPos.y;
            const bdz = this.ballPos.z - hoop.boardPos.z;
            const distFromBoardPlane = bdx * hoop.inwardX + bdz * hoop.inwardZ;
            const perpX = -hoop.inwardZ;
            const perpZ = hoop.inwardX;
            const horizOnBoard = bdx * perpX + bdz * perpZ;
            if (
              Math.abs(distFromBoardPlane) < BALL_RADIUS + 0.045 &&
              Math.abs(horizOnBoard) < 0.94 &&
              Math.abs(bdy) < 0.58
            ) {
              const vn = this.ballVel.x * hoop.inwardX + this.ballVel.z * hoop.inwardZ;
              if ((distFromBoardPlane >= 0 && vn < 0) || (distFromBoardPlane < 0 && vn > 0)) {
                const sign = distFromBoardPlane >= 0 ? 1 : -1;
                const contact = BALL_RADIUS + BOARD_CONTACT_GAP;
                this.ballPos.x += hoop.inwardX * (sign * contact - distFromBoardPlane);
                this.ballPos.z += hoop.inwardZ * (sign * contact - distFromBoardPlane);
                this.ballVel.x -= (1 + BOARD_BOUNCE.normal) * vn * hoop.inwardX;
                this.ballVel.z -= (1 + BOARD_BOUNCE.normal) * vn * hoop.inwardZ;
                this.ballVel.x *= BOARD_BOUNCE.drag;
                this.ballVel.z *= BOARD_BOUNCE.drag;
                this.ballVel.y *= BOARD_BOUNCE.vertical;
                if (meta && meta.hoop === hoop) meta.hitBoard = true;
                if (meta && meta.age - this.lastRimClankAge > 0.14) {
                  this.lastRimClankAge = meta.age;
                  this.audio.playDribble();
                }
              }
            }

            // 3D Rim Torus collision (circle of radius RIM_RADIUS at y = hoop.rimPos.y)
            const rdx = this.ballPos.x - hoop.rimPos.x;
            const rdy = this.ballPos.y - hoop.rimPos.y;
            const rdz = this.ballPos.z - hoop.rimPos.z;
            const horizD = Math.hypot(rdx, rdz);
            if (Math.abs(rdy) < 0.22 && horizD < RIM_RADIUS + BALL_RADIUS + 0.08) {
              const dirX = horizD > 0.001 ? rdx / horizD : hoop.inwardX;
              const dirZ = horizD > 0.001 ? rdz / horizD : hoop.inwardZ;
              const cx = hoop.rimPos.x + dirX * RIM_RADIUS;
              const cz = hoop.rimPos.z + dirZ * RIM_RADIUS;
              const nx = this.ballPos.x - cx;
              const ny = this.ballPos.y - hoop.rimPos.y;
              const nz = this.ballPos.z - cz;
              const tubeDist = Math.hypot(nx, ny, nz);
              const minSep = BALL_RADIUS + RIM_TUBE_RADIUS;
              if (tubeDist < minSep && tubeDist > 0.0001) {
                const unx = nx / tubeDist;
                const uny = ny / tubeDist;
                const unz = nz / tubeDist;
                const pen = minSep - tubeDist;
                this.ballPos.x += unx * pen;
                this.ballPos.y += uny * pen;
                this.ballPos.z += unz * pen;
                const vn = this.ballVel.x * unx + this.ballVel.y * uny + this.ballVel.z * unz;
                if (vn < 0) {
                  const restitution = 0.56;
                  this.ballVel.x -= (1 + restitution) * vn * unx;
                  this.ballVel.y -= (1 + restitution) * vn * uny;
                  this.ballVel.z -= (1 + restitution) * vn * unz;
                  if (meta && meta.hoop === hoop) meta.hitRim = true;
                  if (meta && meta.age - this.lastRimClankAge > 0.14) {
                    this.lastRimClankAge = meta.age;
                    this.audio.playRimClank();
                  }
                }
              }
            }

            // Score detection: ball passes downward cleanly through the rim cylinder!
            if (
              meta &&
              !meta.scored &&
              meta.hoop === hoop &&
              prevY >= hoop.rimPos.y - 0.04 &&
              this.ballPos.y < hoop.rimPos.y - 0.04 &&
              horizD < RIM_RADIUS - 0.015 &&
              this.ballVel.y < 0
            ) {
              this.handleBasketScored(meta);
              this.autoReturnTimer = this.mode === '3pt' || this.shootoutActive ? 0.65 : 1.55;
            }
          }
        }

        // 2. Court floor bounce
        if (this.ballPos.y <= courtFloorY + BALL_RADIUS) {
          this.ballPos.y = courtFloorY + BALL_RADIUS;
          if (Math.abs(this.ballVel.y) > 0.75) {
            this.ballVel.y = -this.ballVel.y * 0.68;
            this.ballVel.x *= 0.85;
            this.ballVel.z *= 0.85;
            this.audio.playDribble();
          } else {
            this.ballVel.y = 0;
            this.ballVel.x *= Math.max(0, 1 - subDt * 2.4);
            this.ballVel.z *= Math.max(0, 1 - subDt * 2.4);
          }

          if (meta && !meta.scored && this.autoReturnTimer <= 0) {
            if (meta.owner === 'player') {
              this.streak = 0;
              if (meta.hitRim || meta.hitBoard) {
                this.setCallout('OFF THE RIM — REBOUND!', '#f87171', 1.2);
              } else {
                this.setCallout('AIRBALL!', '#f87171', 1.1);
              }
            }
            this.autoReturnTimer = this.mode === '3pt' || this.shootoutActive ? 0.55 : 2.6;
          }
        }
      }

      this.ballMesh.rotation.x += this.ballSpinX * dt;
      this.ballMesh.rotation.z += this.ballSpinZ * dt;

      // Live Rebound pickup by player (chase missed shots for putbacks!) or auto-return timer
      if (this.autoReturnTimer > 0) {
        this.autoReturnTimer -= dt;
      }
      const canPickupRebound =
        (!meta || meta.age > 0.55) &&
        this.ballPos.y < courtFloorY + 2.04 &&
        Math.hypot(this.ballPos.x - this.x, this.ballPos.z - this.z) < 1.55;

      if (canPickupRebound && (!meta || !meta.scored)) {
        if (this.mode === '3pt' || this.mode === 'world') {
          this.advanceContestSpotOrPossession(false, 'player');
        } else {
          this.giveBall();
          if (meta && meta.age > 0.7) {
            this.setCallout('💪 LIVE REBOUND!', '#4ade80', 1.1);
          }
        }
      } else if (meta && this.autoReturnTimer <= 0 && (meta.scored || meta.age > 2.2)) {
        this.advanceContestSpotOrPossession(meta.scored, meta.owner);
      }
    }

    if (this.ballState === 'airborne') {
      this.ballGrip = '';
      this.ballLast.copy(this.ballPos);
    }
    this.ballMesh.position.copy(this.ballPos);
    const heightAbove = Math.max(0, this.ballPos.y - courtFloorY);
    const shadowScale = Math.max(0.35, 1 - heightAbove * 0.14);
    this.ballShadow.position.set(this.ballPos.x, courtFloorY + 0.015, this.ballPos.z);
    this.ballShadow.scale.set(shadowScale, 1, shadowScale);

    // 3D Ballistic Shot-Arc Preview Dots while holding SPACE to shoot!
    if (this.charging && this.ballState === 'held' && this.activeCourt && !this.suppressBasketball) {
      const hoop = this.getAttackHoop(this.activeCourt);
      const dist = Math.hypot(this.x - hoop.rimPos.x, this.z - hoop.rimPos.z);
      const isLayup = dist < 3.45;
      const greenHalf = this.getGreenHalfWidth(hoop, isLayup);
      const err = this.shotMeter - 0.74;
      const inGreen = Math.abs(err) <= greenHalf;
      this.arcDotMat.color.setHex(inGreen ? 0x4ade80 : err > greenHalf ? 0xf87171 : 0xfbbf24);
      this.arcDotMat.opacity = inGreen ? 0.92 : 0.65;

      const sx = this.ballPos.x;
      const sy = this.ballPos.y;
      const sz = this.ballPos.z;
      const tx = hoop.rimPos.x;
      const ty = hoop.rimPos.y + 0.04;
      const tz = hoop.rimPos.z;
      const apexY = isLayup ? hoop.rimPos.y + 0.72 : hoop.rimPos.y + 1.02 + Math.min(2.3, dist * 0.17);
      const upH = Math.max(0.28, apexY - sy);
      const dnH = Math.max(0.22, apexY - ty);
      const vy0 = Math.sqrt(2 * GRAVITY * upH);
      const totalT = vy0 / GRAVITY + Math.sqrt((2 * dnH) / GRAVITY);

      for (let i = 0; i < this.arcDots.length; i++) {
        const u = (i + 1) / (this.arcDots.length + 1);
        const t = u * totalT;
        const dot = this.arcDots[i];
        dot.visible = true;
        dot.position.set(
          sx + (tx - sx) * u,
          sy + vy0 * t - 0.5 * GRAVITY * t * t,
          sz + (tz - sz) * u
        );
        const s = inGreen ? 1.15 : 0.85;
        dot.scale.setScalar(s * (1.0 - Math.abs(u - 0.5) * 0.35));
      }
    } else {
      for (let i = 0; i < this.arcDots.length; i++) {
        this.arcDots[i].visible = false;
      }
    }

    // Pooled blazing airborne basketball motion trail (fire gold/red when ON FIRE 3+ streak or Money Ball!)
    if (this.ballState === 'airborne' && this.ballPos.y > courtFloorY + 0.25) {
      this.trailSampleAccum += dt;
      if (this.trailSampleAccum >= 0.02) {
        this.trailSampleAccum = 0;
        const maxIdx = Math.min(this.trailCount, this.ballTrail.length - 1);
        for (let i = maxIdx; i > 0; i--) {
          this.trailPosX[i] = this.trailPosX[i - 1];
          this.trailPosY[i] = this.trailPosY[i - 1];
          this.trailPosZ[i] = this.trailPosZ[i - 1];
        }
        this.trailPosX[0] = this.ballPos.x;
        this.trailPosY[0] = this.ballPos.y;
        this.trailPosZ[0] = this.ballPos.z;
        if (this.trailCount < this.ballTrail.length) this.trailCount++;
      }
      const onFire = this.streak >= 3 || this.takeoverTimer > 0 || Boolean(this.activeShot?.isMoneyBall);
      const isGreenShot = this.lastShotWasGreen && this.activeShot?.owner === 'player';
      for (let i = 0; i < this.ballTrail.length; i++) {
        const m = this.ballTrail[i];
        if (i < this.trailCount && i > 0) {
          m.visible = true;
          m.position.set(this.trailPosX[i], this.trailPosY[i], this.trailPosZ[i]);
          const mat = m.material as THREE.MeshBasicMaterial;
          if (onFire) {
            mat.color.setHex(i < 4 ? 0xfef08a : 0xf97316);
          } else if (isGreenShot) {
            mat.color.setHex(i < 4 ? 0x86efac : 0x22c55e);
          } else {
            mat.color.setHex(0xfb923c);
          }
        } else {
          m.visible = false;
        }
      }
    } else if (this.trailCount > 0) {
      this.trailCount = 0;
      for (let i = 0; i < this.ballTrail.length; i++) {
        this.ballTrail[i].visible = false;
      }
    }
  }

  private getHudState(nearCar: boolean): BasketballHudState {
    const onBasketballCourt = Boolean(this.activeCourt) && !this.suppressBasketball;
    const hoop = onBasketballCourt && this.activeCourt ? this.getAttackHoop(this.activeCourt) : null;
    const distRim = hoop ? Math.hypot(this.x - hoop.rimPos.x, this.z - hoop.rimPos.z) : 99;
    const isLayup = distRim < 3.45;
    const isThreeRange = hoop ? this.isThreePointRange(hoop) : false;
    const greenHalf = hoop ? this.getGreenHalfWidth(hoop, isLayup) : 0.095;
    const shotTypeLabel = this.isMoneyBallActive()
      ? 'MONEY'
      : isLayup
      ? 'LAYUP'
      : isThreeRange
      ? '3PT'
      : '2PT';

    const possession: 'player' | 'ai' | 'loose' =
      this.ballState === 'held'
        ? 'player'
        : this.ballState === 'ai_held'
        ? 'ai'
        : this.activeShot?.owner === 'ai'
        ? 'ai'
        : 'loose';

    let contestLabel = 'WIDE OPEN';
    if (possession === 'player' && distRim < 3.95 && this.mode !== '3pt' && this.mode !== 'world') {
      contestLabel = '⚡ DUNK READY (E/SPACE)';
    } else if (this.aiActive && possession === 'player') {
      const pct = Math.round(this.contestPct * 100);
      if (pct >= 72) contestLabel = `SMOTHERED ${pct}%`;
      else if (pct >= 25) contestLabel = `${pct}% CONTESTED`;
      else if (pct >= 10) contestLabel = 'OPEN';
      else contestLabel = 'WIDE OPEN';
    } else if (this.aiActive && possession === 'ai') {
      const dPct = Math.round(this.defContestPct * 100);
      if (this.aiShotGatherTimer > 0) {
        contestLabel = `🚫 BLOCK NOW (E)! ${dPct}%`;
      } else if (dPct >= 72) {
        contestLabel = `🛡️ SMOTHERED ${dPct}%`;
      } else if (dPct >= 35) {
        contestLabel = `🛡️ CONTEST ${dPct}%`;
      } else if (this.defLockedIn) {
        contestLabel = '🛡️ LOCKED IN';
      } else {
        contestLabel = 'HOLD SHIFT: LOCK IN';
      }
    }

    let spotProgress = '';
    if (this.mode === '3pt') {
      spotProgress = `RACK ${Math.min(5, this.spotIndex + 1)}/5 · BALL ${this.rackBallIdx + 1}/3`;
    } else if (this.mode === 'world') {
      spotProgress = `SPOT ${Math.min(7, this.spotIndex + 1)}/7`;
    } else if (this.mode === '1v1') {
      spotProgress = possession === 'ai' ? '1v1 · DEFENSE' : '1v1 · OFFENSE';
    }

    const showFrozen = !this.charging && this.meterFeedbackTimer > 0;
    return {
      onCourt: onBasketballCourt,
      courtName: this.activeCourt?.name ?? '',
      neighborhood: this.activeCourt?.neighborhood ?? '',
      mode: this.mode,
      possession,
      holdingBall: this.ballState === 'held',
      charging: this.charging,
      shotMeter: this.shotMeter,
      greenMin: 0.74 - greenHalf,
      greenMax: 0.74 + greenHalf,
      isThreeRange: isThreeRange || this.isMoneyBallActive(),
      shotTypeLabel,
      stamina: this.stamina,
      takeover: this.takeover,
      takeoverActive: this.takeoverTimer > 0,
      defensiveClamp: this.defensiveClamp,
      contestLabel,
      score: this.score,
      aiScore: this.aiScore,
      bestScore: this.bestScore,
      streak: this.streak,
      makes: this.makes,
      attempts: this.attempts,
      shootoutActive: this.shootoutActive,
      shootoutTime: this.shootoutTime,
      spotProgress,
      contested: this.contested,
      callout: this.callout,
      calloutColor: this.calloutColor,
      nearCar,
      meterAnchorY: this.y + this.jumpY + 1.56,
      meterFeedback: showFrozen ? this.meterFeedback : '',
      meterFeedbackLabel: showFrozen ? this.meterFeedbackLabel : '',
      meterFeedbackTimer: this.meterFeedbackTimer,
      meterDisplayValue: showFrozen ? this.meterFrozenValue : this.shotMeter,
      meterDisplayGreenMin: showFrozen ? this.meterFrozenGreenMin : 0.74 - greenHalf,
      meterDisplayGreenMax: showFrozen ? this.meterFrozenGreenMax : 0.74 + greenHalf,
      meterDisplayLabel: showFrozen ? this.meterFrozenLabel : shotTypeLabel,
    };
  }
}
