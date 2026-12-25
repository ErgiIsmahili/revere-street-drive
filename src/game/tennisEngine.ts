import * as THREE from 'three';
import { BuiltTennisCourt } from './parksAndCourts';
import { DrivingAudio } from './audio';
import { CameraTargetOverride } from './cameraRig';
import { OnFootInputs, PlayerOnFoot } from './playerOnFoot';
import { pickGuardStep, pickLocomotion } from './locomotion';
import { HumanAnimClipName, RiggedHumanActor } from './humanCharacter';
import { GRIP_ANGLE, READY_TO_HIT, StrokeName } from './tennisStrokes';
import { readBest, saveChoice } from './savedChoice';
import type { MatchCallbacks, MatchLink, MatchSetup, SportEngine } from './sportMatch';

export type TennisDifficulty = 'rally' | 'casual' | 'pro';
type TennisPhase = 'idle' | 'serve_ready' | 'serve_toss' | 'rally' | 'point_over';
type ShotStyle = 'topspin' | 'slice' | 'lob';

export interface TennisHudState {
  onCourt: boolean;
  courtName: string;
  neighborhood: string;
  difficulty: TennisDifficulty;
  phase: TennisPhase;
  playerPointLabel: string;
  aiPointLabel: string;
  playerGames: number;
  aiGames: number;
  server: 'player' | 'ai';
  rallyCount: number;
  bestRally: number;
  charging: boolean;
  power: number;
  shotStyleLabel: string;
  callout: string;
  calloutColor: string;
  meterAnchorY: number;
  meterFeedback: '' | 'green' | 'early' | 'late' | 'miss';
  meterFeedbackLabel: string;
  meterFeedbackTimer: number;
  meterDisplayValue: number;
  meterDisplayGreenMin: number;
  meterDisplayGreenMax: number;
  meterDisplayLabel: string;
}

const TENNIS_GRAVITY = 9.85;
const NET_HEIGHT = 1.07;
const COURT_FLOOR_Y = 0.095;
const BALL_RADIUS = 0.068; // Slightly oversized optic yellow for crisp 3D visibility
const DOUBLES_ALLEY_W = 1.37; // Exact ITF doubles alley width painted in parksAndCourts.ts
const SERVICE_LINE_X = 6.40;  // Exact ITF service line distance from net painted in parksAndCourts.ts
const _tennisHandScratch = new THREE.Vector3();
/** Where the body wants the ball: this far in front of the feet and out to the side. */
const HIT_AHEAD_M = 0.5;
const HIT_ASIDE_M = 0.85;
/** Seconds from the hit to the end of the follow-through. */
const FOLLOW_S = 0.46;
/** A serve: how long after the start the ball leaves the hand, and how long the swing up to it takes. */
const TOSS_RELEASE_S = 0.27;
const SERVE_SWING_S = 0.17;
const AI_SERVE_S = 0.85;
/** The body follows a pose about this much later, so swings start that much early. */
const BODY_LAG_S = 0.045;

/** Puts the racket in the right hand at the angle the strokes expect. */
export function gripRacket(racket: THREE.Group): void {
  const alongX = Math.sin(GRIP_ANGLE);
  const alongY = Math.cos(GRIP_ANGLE);
  racket.position.set(-alongX * 0.07, 0.085 - alongY * 0.07, 0.035);
  racket.rotation.set(0, 0, Math.PI - GRIP_ANGLE);
}

/** One player's stroke, from the take-back through the hit to the finish. */
interface Swing {
  name: StrokeName;
  /** Point in the stroke, see tennisStrokes.ts. */
  t: number;
  /** Seconds until the strings meet the ball, or 0 when no hit is under way. */
  toHit: number;
  toHitTotal: number;
  from: number;
  follow: number;
  followTotal: number;
  /** The hit seen from the player's feet: right, up, minus forward. */
  ball: [number, number, number];
  hasBall: boolean;
  stretch: number;
  onHit: (() => void) | null;
}

const newSwing = (): Swing => ({
  name: 'forehand', t: 0, toHit: 0, toHitTotal: 0, from: 0, follow: 0, followTotal: FOLLOW_S,
  ball: [0, 0, 0], hasBall: false, stretch: 0, onHit: null,
});

/** Where a tossed ball is `clock` seconds into the serve, once it has left the hand. */
function tossHeight(clock: number): number {
  const t = clock - TOSS_RELEASE_S;
  return 1.74 + 4.1 * t - 0.5 * 9.81 * t * t;
}

/** How far into the serve stroke the player is while tossing. */
function tossStroke(clock: number): number {
  return READY_TO_HIT.back * Math.min(1, clock / 0.55);
}

/** First to 6 games by 2, or 7-6 after a tiebreak. */
function isSetOver(a: number, b: number): boolean {
  const most = Math.max(a, b);
  return (most >= 6 && Math.abs(a - b) >= 2) || most === 7;
}

export function buildTennisRacket(frameHex: number): THREE.Group {
  const g = new THREE.Group();
  const gripMat = new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.8 });
  const frameMat = new THREE.MeshStandardMaterial({ color: frameHex, roughness: 0.35, metalness: 0.55 });
  const stringMat = new THREE.MeshBasicMaterial({
    color: 0xe2e8f0,
    transparent: true,
    opacity: 0.58,
    side: THREE.DoubleSide,
  });

  // Handle + throat
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.02, 0.24, 8), gripMat);
  handle.position.y = -0.12;
  g.add(handle);

  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.018, 0.14, 6), frameMat);
  neck.position.y = -0.30;
  g.add(neck);

  // Oval head hoop
  const hoop = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.016, 7, 18), frameMat);
  hoop.scale.set(0.84, 1.18, 1);
  hoop.position.y = -0.52;
  g.add(hoop);

  // String bed
  const bed = new THREE.Mesh(new THREE.CircleGeometry(0.145, 16), stringMat);
  bed.scale.set(0.82, 1.16, 1);
  bed.position.y = -0.52;
  g.add(bed);

  return g;
}

function buildTennisOpponentRig(): {
  root: THREE.Group;
  body: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
} {
  const root = new THREE.Group();
  const body = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({ color: 0xe2b18d, roughness: 0.72 });
  const shirtMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.65 }); // Wimbledon White polo
  const accentMat = new THREE.MeshStandardMaterial({ color: 0x15803d, roughness: 0.55 }); // Championship Green trim
  const shortsMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.76 });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x2c1e16, roughness: 0.85 });

  const shadowGeom = new THREE.CircleGeometry(0.42, 14);
  shadowGeom.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(
    shadowGeom,
    new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false })
  );
  shadow.position.y = 0.02;
  root.add(shadow);

  const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.14, 0.48, 12), shirtMat);
  torso.position.y = 1.15;
  torso.scale.set(1.1, 1, 0.72);
  torso.castShadow = true;
  body.add(torso);

  const collar = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.06, 0.24), accentMat);
  collar.position.y = 1.33;
  body.add(collar);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 12, 10), skinMat);
  head.position.y = 1.58;
  head.castShadow = true;
  body.add(head);

  const hair = new THREE.Mesh(
    new THREE.SphereGeometry(0.116, 10, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
    hairMat
  );
  hair.position.y = 1.6;
  body.add(hair);

  const visor = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.015, 6, 14), accentMat);
  visor.rotation.x = Math.PI / 2;
  visor.position.y = 1.615;
  body.add(visor);

  const makeLeg = (side: -1 | 1): THREE.Group => {
    const p = new THREE.Group();
    p.position.set(side * 0.1, 0.88, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.064, 0.24, 4, 8), shortsMat);
    thigh.position.y = -0.2;
    thigh.castShadow = true;
    const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.28, 4, 8), skinMat);
    calf.position.y = -0.54;
    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.12, 4, 8), shoeMat);
    shoe.rotation.x = Math.PI / 2;
    shoe.position.set(0, -0.82, -0.04);
    p.add(thigh, calf, shoe);
    return p;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  body.add(leftLeg, rightLeg);

  const makeArm = (side: -1 | 1): THREE.Group => {
    const p = new THREE.Group();
    p.position.set(side * 0.22, 1.35, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.19, 4, 8), skinMat);
    upper.position.y = -0.15;
    const fore = new THREE.Mesh(new THREE.CapsuleGeometry(0.036, 0.19, 4, 8), skinMat);
    fore.position.set(0, -0.37, -0.04);
    fore.rotation.x = 0.22;
    p.add(upper, fore);
    return p;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  const aiRacket = buildTennisRacket(0x16a34a);
  aiRacket.position.set(0, -0.49, -0.07);
  aiRacket.rotation.x = -Math.PI * 0.42;
  rightArm.add(aiRacket);
  body.add(leftArm, rightArm);

  root.add(body);
  root.visible = false;
  return { root, body, leftLeg, rightLeg, leftArm, rightArm };
}

function formatTennisPoints(p: number, opp: number): string {
  if (p >= 3 && opp >= 3) {
    if (p === opp) return '40';
    return p > opp ? 'AD' : '40';
  }
  return ['0', '15', '30', '40'][Math.min(3, p)];
}

export class TennisEngine implements SportEngine {
  public activeCourt: BuiltTennisCourt | null = null;
  public match: MatchSetup | null = null;
  private courts: BuiltTennisCourt[];
  private audio: DrivingAudio;
  private playerRef: PlayerOnFoot;
  private playerRacket: THREE.Group;
  private playerGlbRacket: THREE.Group;
  private aiRig: ReturnType<typeof buildTennisOpponentRig>;
  private aiHumanActor: RiggedHumanActor;

  // Optic-yellow 3D tennis ball + shadow + bounce predictor + aim reticle + trail + IN/OUT flash ring
  private ballMesh: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private bounceMarker: THREE.Mesh;
  private aimReticle: THREE.Mesh;
  private bounceFlashRing: THREE.Mesh;
  private bounceFlashMat: THREE.MeshBasicMaterial;
  private bounceFlashTimer = 0;
  private ballTrail: THREE.Mesh[] = [];
  private trailX = new Float32Array(10);
  private trailY = new Float32Array(10);
  private trailZ = new Float32Array(10);
  private trailCount = 0;
  private trailSampleAccum = 0;

  // Ball physics state (in court-local coordinates: lx along length, y height, lz across width)
  private blx = -9.5;
  private by = 1.2;
  private blz = 0;
  private bvx = 0;
  private bvy = 0;
  private bvz = 0;
  private ballSpin = 0; // +topspin, -backspin slice
  private lastHitter: 'player' | 'ai' = 'player';
  private bouncesSinceHit = 0;
  private isServeBall = false;
  private serveSide: 1 | -1 = 1; // 1 = deuce (+lz), -1 = ad (-lz)
  private faultCount = 0;
  private serveClippedNet = false;
  private playerLocoAnim: HumanAnimClipName = 'idle';
  private aiLocoAnim: HumanAnimClipName = 'idle';

  // Player & AI court-local positions, smooth velocity inertia & dedicated tennis lunge state
  private plx = -10.4;
  private plz = 0.8;
  private pvx = 0;
  private pvz = 0;
  private alx = 10.2;
  private alz = -0.8;
  private avx = 0;
  private avz = 0;
  private aiStride = 0;
  private aiSwingTimer = 0;
  private aiServeTimer = 0;
  private playerSwingTimer = 0;
  private playerSwingSide: 1 | -1 = 1; // 1 forehand, -1 backhand
  private playerSwingStyle: ShotStyle = 'topspin';
  private swing = newSwing();
  private aiSwing = newSwing();
  private serveClock = 0;
  private lungeTimer = 0;
  private lungeCooldown = 0;
  private lungeVx = 0;
  private lungeVz = 0;
  private prevLungeInput = false;
  private selectedShotStyle: ShotStyle = 'topspin';
  private activeChargeStyle: ShotStyle = 'topspin';

  // Match & HUD state
  private difficulty: TennisDifficulty = 'casual';
  private phase: TennisPhase = 'idle';
  private phaseTimer = 0;
  private playerPoints = 0;
  private aiPoints = 0;
  private playerGames = 0;
  private aiGames = 0;
  private server: 'player' | 'ai' = 'player';
  private rallyCount = 0;
  private bestRally = 0;

  // Input charging, 0.26s early swing buffer, frozen arc meter feedback & aim reticle
  private prevShoot = false;
  private prevSpecial = false;
  private charging = false;
  private chargePower = 0;
  private swingBufferTimer = 0;
  private bufferedPower = 0;
  private bufferedStyle: ShotStyle = 'topspin';
  private meterFeedback: '' | 'green' | 'early' | 'late' | 'miss' = '';
  private meterFeedbackLabel = '';
  private meterFeedbackTimer = 0;
  private meterFrozenValue = 0;
  private meterFrozenLabel = 'TOPSPIN';
  private aimLx = 8.4;
  private aimLz = 0;

  private callout = '';
  private calloutColor = '#bef264';
  private calloutTimer = 0;

  private camSmoothInit = false;
  private camSmoothX = 0;
  private camSmoothY = 6.8;
  private camSmoothZ = 0;
  private lookSmoothX = 0;
  private lookSmoothY = 0.95;
  private lookSmoothZ = 0;
  private camSmoothFov = 56;

  private camOverride: CameraTargetOverride = {
    camX: 0,
    camY: 5.2,
    camZ: 0,
    lookX: 0,
    lookY: 1.0,
    lookZ: 0,
    fov: 56,
  };

  constructor(
    scene: THREE.Scene,
    courts: BuiltTennisCourt[],
    player: PlayerOnFoot,
    audio: DrivingAudio
  ) {
    this.courts = courts;
    this.playerRef = player;
    this.audio = audio;

    this.bestRally = readBest('revere_tennis_best_rally');

    // Attach 3D tennis racket to both fallback arm AND realistic downloaded RPM human RightHand bone!
    this.playerRacket = buildTennisRacket(0x2563eb);
    this.playerRacket.position.set(0, -0.49, -0.07);
    this.playerRacket.rotation.x = -Math.PI * 0.42;
    this.playerRacket.visible = false;
    player.rig.rightArmPivot.add(this.playerRacket);

    this.playerGlbRacket = buildTennisRacket(0x2563eb);
    gripRacket(this.playerGlbRacket);
    this.playerGlbRacket.visible = false;
    player.humanActor.attachToRightHand(this.playerGlbRacket);
    player.onActor = (actor) => actor.attachToRightHand(this.playerGlbRacket);

    // Animated Wimbledon-style AI opponent upgraded to realistic multi-mesh PBR Athlete GLB!
    this.aiRig = buildTennisOpponentRig();
    this.aiHumanActor = new RiggedHumanActor(
      'athlete_female',
      1.75,
      {
        jerseyHex: '#15803d',
        accentHex: '#f8fafc',
        shortsHex: '#f8fafc',
        shoesHex: '#f8fafc',
        hideGlasses: true,
      },
      this.aiRig.body,
      'kit_tennis'
    );
    const aiGlbRacket = buildTennisRacket(0x16a34a);
    gripRacket(aiGlbRacket);
    this.aiHumanActor.attachToRightHand(aiGlbRacket);
    this.aiRig.root.add(this.aiHumanActor.container);
    scene.add(this.aiRig.root);

    // Optic-yellow 3D tennis ball
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(BALL_RADIUS, 14, 12),
      new THREE.MeshStandardMaterial({
        color: 0xd9f99d,
        emissive: 0xa3e635,
        emissiveIntensity: 0.42,
        roughness: 0.65,
      })
    );
    this.ballMesh.castShadow = true;
    this.ballMesh.visible = false;
    scene.add(this.ballMesh);

    const shGeom = new THREE.CircleGeometry(0.11, 12);
    shGeom.rotateX(-Math.PI / 2);
    this.ballShadow = new THREE.Mesh(
      shGeom,
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false })
    );
    this.ballShadow.visible = false;
    scene.add(this.ballShadow);

    // Incoming bounce predictor ring on player's side
    const bRingGeom = new THREE.RingGeometry(0.24, 0.38, 20);
    bRingGeom.rotateX(-Math.PI / 2);
    this.bounceMarker = new THREE.Mesh(
      bRingGeom,
      new THREE.MeshBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.82,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.bounceMarker.visible = false;
    scene.add(this.bounceMarker);

    // Glowing aim reticle on opponent's half while charging a shot!
    const aimGeom = new THREE.RingGeometry(0.32, 0.52, 20);
    aimGeom.rotateX(-Math.PI / 2);
    this.aimReticle = new THREE.Mesh(
      aimGeom,
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    this.aimReticle.visible = false;
    scene.add(this.aimReticle);

    // Vivid IN (green) / OUT (red) surface bounce flash ring
    const flashGeom = new THREE.RingGeometry(0.18, 0.42, 24);
    flashGeom.rotateX(-Math.PI / 2);
    this.bounceFlashMat = new THREE.MeshBasicMaterial({
      color: 0x4ade80,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.bounceFlashRing = new THREE.Mesh(flashGeom, this.bounceFlashMat);
    this.bounceFlashRing.visible = false;
    scene.add(this.bounceFlashRing);

    // Pooled optic-yellow motion trail for crisp ball tracking on serves & rallies
    const tTrailGeom = new THREE.SphereGeometry(BALL_RADIUS * 0.78, 8, 6);
    for (let i = 0; i < 10; i++) {
      const fade = 1 - i / 10;
      const mat = new THREE.MeshBasicMaterial({
        color: 0xbef264,
        transparent: true,
        opacity: fade * 0.46,
        depthWrite: false,
      });
      const m = new THREE.Mesh(tTrailGeom, mat);
      m.scale.setScalar(Math.max(0.28, fade * 0.92));
      m.visible = false;
      scene.add(m);
      this.ballTrail.push(m);
    }
  }

  private localToWorldX(c: BuiltTennisCourt, lx: number, lz: number): number {
    return c.x + lx * c.cosA - lz * c.sinA;
  }

  private localToWorldZ(c: BuiltTennisCourt, lx: number, lz: number): number {
    return c.z + lx * c.sinA + lz * c.cosA;
  }

  private worldToLocal(c: BuiltTennisCourt, wx: number, wz: number): { lx: number; lz: number } {
    const dx = wx - c.x;
    const dz = wz - c.z;
    return {
      lx: dx * c.cosA + dz * c.sinA,
      lz: -dx * c.sinA + dz * c.cosA,
    };
  }

  public setDifficulty(diff: TennisDifficulty): void {
    this.difficulty = diff;
    this.playerPoints = 0;
    this.aiPoints = 0;
    this.playerGames = 0;
    this.aiGames = 0;
    this.rallyCount = 0;
    this.server = 'player';
    if (this.activeCourt) {
      this.setupServe();
      const label =
        diff === 'rally'
          ? '🎾 RALLY PRACTICE — KEEP THE STREAK!'
          : diff === 'pro'
          ? '🔥 PRO MATCH — WATCH THE ANGLES!'
          : '🎾 CASUAL MATCH — FIRST TO 6 GAMES!';
      this.setCallout(label, '#bef264', 2.2);
    }
  }

  private clearTrail(): void {
    this.trailCount = 0;
    this.trailSampleAccum = 0;
    for (let i = 0; i < this.ballTrail.length; i++) {
      this.ballTrail[i].visible = false;
    }
  }

  public startMatch(_setup: MatchSetup, _link: MatchLink | null, _tell: MatchCallbacks): void {}

  public endMatch(): void {}

  public exitCourt(): void {
    this.activeCourt = null;
    this.phase = 'idle';
    this.charging = false;
    this.chargePower = 0;
    this.pvx = 0;
    this.pvz = 0;
    this.avx = 0;
    this.avz = 0;
    this.swingBufferTimer = 0;
    this.meterFeedback = '';
    this.meterFeedbackLabel = '';
    this.meterFeedbackTimer = 0;
    this.camSmoothInit = false;
    this.lungeTimer = 0;
    this.playerRacket.visible = false;
    this.playerGlbRacket.visible = false;
    this.playerRef.setExternalSportsPose(null);
    this.aiRig.root.visible = false;
    this.ballMesh.visible = false;
    this.ballShadow.visible = false;
    this.bounceMarker.visible = false;
    this.aimReticle.visible = false;
    this.bounceFlashRing.visible = false;
    this.bounceFlashTimer = 0;
    this.clearTrail();
  }

  private setCallout(text: string, color: string, duration = 1.6): void {
    this.callout = text;
    this.calloutColor = color;
    this.calloutTimer = duration;
  }

  private recordMeterFeedback(
    power: number,
    shotLabel: string,
    override?: { feedback: 'green' | 'early' | 'late' | 'miss'; label: string }
  ): void {
    this.meterFrozenValue = THREE.MathUtils.clamp(power, 0, 1);
    this.meterFrozenLabel = shotLabel;
    this.meterFeedbackTimer = 0.72;
    if (override) {
      this.meterFeedback = override.feedback;
      this.meterFeedbackLabel = override.label;
      return;
    }
    if (power >= 0.62 && power <= 0.86) {
      this.meterFeedback = 'green';
      this.meterFeedbackLabel = 'PERFECT';
    } else if (power < 0.62) {
      this.meterFeedback = 'early';
      this.meterFeedbackLabel = power >= 0.48 ? 'SL. EARLY' : 'EARLY';
    } else {
      this.meterFeedback = 'late';
      this.meterFeedbackLabel = power <= 0.93 ? 'SL. LATE' : 'LATE';
    }
  }

  /** keepFault: the last serve missed, so this is the second serve of the same point. */
  private setupServe(keepFault = false): void {
    if (!this.activeCourt) return;
    const halfLen = this.activeCourt.length * 0.5;
    const singlesHalfW = Math.max(2.6, this.activeCourt.width * 0.5 - DOUBLES_ALLEY_W);
    const serveSide: 1 | -1 = (this.playerPoints + this.aiPoints) % 2 === 0 ? 1 : -1;
    this.serveSide = serveSide;
    if (!keepFault) this.faultCount = 0;
    this.serveClippedNet = false;
    this.rallyCount = 0;
    this.charging = false;
    this.chargePower = 0;
    this.pvx = 0;
    this.pvz = 0;
    this.avx = 0;
    this.avz = 0;
    this.swingBufferTimer = 0;
    this.bouncesSinceHit = 0;
    this.isServeBall = true;
    this.clearTrail();

    this.plx = -(halfLen - 0.55);
    this.plz = serveSide * 1.35;
    this.alx = halfLen - 0.7;
    this.alz = -serveSide * 1.45;
    // Start serve aim cleanly inside the legal diagonal service box!
    this.aimLx = SERVICE_LINE_X * 0.78;
    this.aimLz = -serveSide * (singlesHalfW * 0.52);

    this.ballMesh.visible = true;
    this.ballShadow.visible = true;
    this.bounceMarker.visible = false;
    this.serveClock = 0;
    this.restSwing(this.swing);
    this.restSwing(this.aiSwing);

    if (this.server === 'player' || this.difficulty === 'rally') {
      this.phase = 'serve_ready';
      this.blx = this.plx + 0.45;
      this.by = 1.15;
      this.blz = this.plz - 0.25;
      this.bvx = 0;
      this.bvy = 0;
      this.bvz = 0;
      this.ballSpin = 0;
    } else {
      this.phase = 'serve_toss';
      this.aiServeTimer = AI_SERVE_S;
      this.blx = this.alx - 0.45;
      this.by = 1.25;
      this.blz = this.alz;
      this.bvx = 0;
      this.bvy = 0;
      this.bvz = 0;
      this.ballSpin = 0;
    }
  }

  /**
   * Solves ballistic + Magnus spin launch velocity in court-local coordinates
   * so the ball arcs cleanly over the 1.07m net and lands at (targetLx, targetLz).
   */
  private launchTennisBall(
    targetLx: number,
    targetLz: number,
    style: ShotStyle,
    power: number,
    hitter: 'player' | 'ai',
    isServe: boolean
  ): void {
    const dist = Math.hypot(targetLx - this.blx, targetLz - this.blz);
    // Readable, rhythmic TopSpin-style ball pace (~30% slower than raw arcade speed)
    let speedHoriz = isServe ? 12.2 + power * 5.8 : 9.6 + power * 5.2;
    let spin = 0;
    if (style === 'topspin') {
      spin = 1.15 + power * 1.05; // crisp dip onto court
    } else if (style === 'slice') {
      speedHoriz *= 0.80;
      spin = -(0.95 + power * 0.55); // floats smoothly & stays low!
    } else if (style === 'lob') {
      speedHoriz = Math.max(7.2, dist * 0.56);
      spin = 0.30;
    }

    let flightT = Math.max(0.55, dist / Math.max(6.2, speedHoriz));
    const effectiveG = TENNIS_GRAVITY + spin * 2.15;
    // Solve vertical velocity to reach ground (y = COURT_FLOOR_Y + BALL_RADIUS) at flightT
    const vyFor = (t: number): number => (COURT_FLOOR_Y + BALL_RADIUS - this.by + 0.5 * effectiveG * t * t) / t;
    let vy = vyFor(flightT);
    if (style === 'lob') {
      vy = Math.max(vy, 8.6);
    }

    // A normal shot that would catch the net gets more air under it, and still lands where it was aimed
    if (!isServe && style !== 'lob' && power > 0.2) {
      const share = Math.abs(this.blx) / Math.max(1, Math.abs(targetLx - this.blx));
      const heightAtNet = (): number => this.by + vy * share * flightT - 0.5 * effectiveG * (share * flightT) ** 2;
      while (heightAtNet() < NET_HEIGHT + 0.26 && flightT < 2.2) {
        flightT += 0.02;
        vy = vyFor(flightT);
      }
    }

    this.bvx = (targetLx - this.blx) / flightT;
    this.bvz = (targetLz - this.blz) / flightT;
    this.bvy = vy;
    this.ballSpin = spin;
    this.lastHitter = hitter;
    this.bouncesSinceHit = 0;
    this.isServeBall = isServe;
    this.phase = 'rally';
    this.audio.playTennisHit(power);
  }

  private awardPoint(winner: 'player' | 'ai', reason: string): void {
    this.phase = 'point_over';
    this.phaseTimer = 1.65;
    this.faultCount = 0;
    this.charging = false;
    this.aimReticle.visible = false;
    this.bounceMarker.visible = false;
    this.audio.playTennisPoint(winner === 'player');

    if (this.difficulty === 'rally') {
      if (this.rallyCount > this.bestRally) {
        this.bestRally = this.rallyCount;
        saveChoice('revere_tennis_best_rally', String(this.bestRally));
      }
      this.setCallout(
        `${reason} · RALLY ${this.rallyCount} (BEST ${this.bestRally})`,
        winner === 'player' ? '#bef264' : '#fca5a5',
        1.65
      );
      return;
    }

    if (winner === 'player') {
      this.playerPoints++;
    } else {
      this.aiPoints++;
    }

    // Check game win: 4 points (7 in a tiebreak) and a lead of 2
    const tiebreak = this.isTiebreak();
    const needed = tiebreak ? 7 : 4;
    let gameWonBy: 'player' | 'ai' | null = null;
    if (this.playerPoints >= needed && this.playerPoints - this.aiPoints >= 2) {
      this.playerGames++;
      gameWonBy = 'player';
    } else if (this.aiPoints >= needed && this.aiPoints - this.playerPoints >= 2) {
      this.aiGames++;
      gameWonBy = 'ai';
    }

    if (gameWonBy) {
      this.playerPoints = 0;
      this.aiPoints = 0;
      this.server = this.server === 'player' ? 'ai' : 'player';
      if (isSetOver(this.playerGames, this.aiGames)) {
        this.setCallout(
          gameWonBy === 'player'
            ? `🏆 SET YOU! (${this.playerGames}-${this.aiGames})`
            : `SET AI (${this.playerGames}-${this.aiGames}) — NEW SET`,
          gameWonBy === 'player' ? '#fbbf24' : '#f87171',
          2.6
        );
        this.playerGames = 0;
        this.aiGames = 0;
      } else {
        this.setCallout(
          gameWonBy === 'player'
            ? `🎾 GAME YOU! (${this.playerGames}-${this.aiGames})`
            : `GAME AI (${this.playerGames}-${this.aiGames})`,
          gameWonBy === 'player' ? '#bef264' : '#f87171',
          2.1
        );
      }
    } else {
      // In a tiebreak the serve changes hands after the first point, then every two
      if (tiebreak && (this.playerPoints + this.aiPoints) % 2 === 1) {
        this.server = this.server === 'player' ? 'ai' : 'player';
      }
      const pLbl = this.pointLabel('player');
      const aLbl = this.pointLabel('ai');
      const scoreText =
        !tiebreak && this.playerPoints >= 3 && this.aiPoints >= 3 && this.playerPoints === this.aiPoints
          ? 'DEUCE'
          : `${pLbl}-${aLbl}`;
      this.setCallout(`${reason} · ${scoreText}`, winner === 'player' ? '#bef264' : '#fca5a5', 1.6);
    }
  }

  private isTiebreak(): boolean {
    return this.playerGames === 6 && this.aiGames === 6;
  }

  private pointLabel(who: 'player' | 'ai'): string {
    const [mine, theirs] =
      who === 'player' ? [this.playerPoints, this.aiPoints] : [this.aiPoints, this.playerPoints];
    return this.isTiebreak() ? String(mine) : formatTennisPoints(mine, theirs);
  }

  /**
   * Turns the AI's next shot into a miss: into the net, long, or wide. Call after launching.
   * Rushed, stretched players miss into the net or wide more than they hit long.
   */
  private spoilAiShot(halfLen: number, singlesHalfW: number): void {
    const effG = TENNIS_GRAVITY + this.ballSpin * 2.15;
    const roll = Math.random();
    if (roll < 0.45) {
      const tNet = this.blx / Math.max(1, -this.bvx);
      const netY = 0.45 + Math.random() * 0.4;
      this.bvy = (netY - this.by + 0.5 * effG * tNet * tNet) / Math.max(0.1, tNet);
      return;
    }
    const pred = this.predictLanding();
    if (!pred) return;
    if (roll < 0.75) {
      this.bvx = -(halfLen + 0.35 + Math.random() * 1.1 + this.blx) / pred.t;
    } else {
      const side = pred.lz >= 0 ? 1 : -1;
      this.bvz = (side * (singlesHalfW + 0.3 + Math.random() * 0.8) - this.blz) / pred.t;
    }
  }

  private predictLanding(): { lx: number; lz: number; t: number } | null {
    if (this.phase !== 'rally') return null;
    const effG = TENNIS_GRAVITY + this.ballSpin * 2.15;
    const h = Math.max(0, this.by - (COURT_FLOOR_Y + BALL_RADIUS));
    const disc = this.bvy * this.bvy + 2 * effG * h;
    if (disc < 0) return null;
    const t = (this.bvy + Math.sqrt(disc)) / Math.max(2, effG);
    if (t <= 0 || t > 4.0) return null;
    return {
      lx: this.blx + this.bvx * t,
      lz: this.blz + this.bvz * t,
      t,
    };
  }

  /**
   * Follows the ball until it comes level with a player's hitting zone, or until just before it
   * would bounce twice. Same physics as the real ball, in bigger steps.
   */
  private meetBall(planeX: number, maxT: number): { t: number; x: number; y: number; z: number } {
    const step = 1 / 120;
    const dir = Math.sign(this.bvx) || 1;
    const floor = COURT_FLOOR_Y + BALL_RADIUS;
    let { blx: x, by: y, blz: z, bvx: vx, bvy: vy, bvz: vz, ballSpin: spin, bouncesSinceHit: bounces } = this;
    let t = 0;
    // A ball that has just bounced may come a little closer, so it can rise off the ankles first
    while (t < maxT && ((x - planeX) * dir < 0 || (y < 0.75 && vy > 0 && (x - planeX) * dir < 0.55))) {
      const g = TENNIS_GRAVITY + spin * 2.15;
      const nextY = y + vy * step - 0.5 * g * step * step;
      if (nextY <= floor) {
        if (bounces >= 1) break;
        bounces++;
        vy = Math.abs(vy) * (spin < 0 ? 0.64 : 0.74);
        vx *= spin > 0 ? 1.03 : 0.92;
        vz *= 0.94;
        spin *= 0.55;
        y = floor;
      } else {
        // On its way down for the second time and already at the ankles: take it now
        if (bounces >= 1 && vy < 0 && nextY < 0.32) break;
        y = nextY;
        vy -= g * step;
      }
      x += vx * step;
      z += vz * step;
      t += step;
    }
    return { t: Math.max(0.05, t), x, y, z };
  }

  /** Where the opponent stands to hit a ball that passes at `z`: on the nearer side of it, a bit more often for a forehand. */
  private besideBall(z: number): number {
    // His right is toward -Z
    return this.alz > z - 0.35 ? z + HIT_ASIDE_M : z - HIT_ASIDE_M;
  }

  private topspinSide(side: 1 | -1, slice: boolean): StrokeName {
    if (side >= 0) return slice ? 'chop' : 'forehand';
    return slice ? 'slice' : 'backhand';
  }

  /** Holds the ball in the left hand, then tosses it up in front of the hitting shoulder. `dir` is 1 for the player's side. */
  private placeServeBall(
    c: BuiltTennisCourt,
    who: RiggedHumanActor,
    clock: number,
    lx: number,
    lz: number,
    dir: 1 | -1
  ): void {
    const u = THREE.MathUtils.clamp((clock - TOSS_RELEASE_S) / 0.4, 0, 1);
    // Straight from the hand at release to just in front of the right shoulder
    const tossX = lx + dir * (0.5 - 0.08 * u);
    const tossZ = lz + dir * (-0.14 + 0.38 * u);
    if (clock <= TOSS_RELEASE_S && who.getHandWorldPosition('left', _tennisHandScratch)) {
      const hand = this.worldToLocal(c, _tennisHandScratch.x, _tennisHandScratch.z);
      const letGo = THREE.MathUtils.smoothstep(clock, TOSS_RELEASE_S - 0.08, TOSS_RELEASE_S);
      this.blx = THREE.MathUtils.lerp(hand.lx + dir * 0.06, tossX, letGo);
      this.blz = THREE.MathUtils.lerp(hand.lz, tossZ, letGo);
      this.by = THREE.MathUtils.lerp(_tennisHandScratch.y - c.y + 0.09, tossHeight(TOSS_RELEASE_S), letGo);
      return;
    }
    this.blx = tossX;
    this.blz = tossZ;
    this.by = clock <= TOSS_RELEASE_S ? 1.15 : Math.max(1, tossHeight(clock));
  }

  /** Starts swinging at a ball that will be met in `t` seconds, `right` and `ahead` meters from the feet. */
  private startSwing(w: Swing, t: number, right: number, up: number, ahead: number, slice: boolean, onHit: () => void): void {
    w.name = up > 1.85 ? 'serve' : this.topspinSide(right >= 0 ? 1 : -1, slice);
    w.from = Math.max(w.t, READY_TO_HIT.back * 0.8);
    w.toHit = w.toHitTotal = t;
    w.follow = 0;
    this.aimSwing(w, right, up, ahead);
    w.onHit = onHit;
  }

  private aimSwing(w: Swing, right: number, up: number, ahead: number): void {
    w.ball[0] = right;
    w.ball[1] = up;
    w.ball[2] = -ahead;
    w.hasBall = true;
    w.stretch = THREE.MathUtils.clamp((Math.abs(right) - 1.25) / 1.1, 0, 1);
  }

  /** Moves a stroke along, and calls `onHit` when the strings meet the ball. */
  private advanceSwing(w: Swing, dt: number): void {
    if (w.toHit > 0) {
      w.toHit = Math.max(0, w.toHit - dt);
      const u = 1 - Math.max(0, w.toHit - BODY_LAG_S) / w.toHitTotal;
      w.t = w.from + (READY_TO_HIT.hit - w.from) * u * u * (1.6 - 0.6 * u);
      if (w.toHit === 0) {
        w.t = READY_TO_HIT.hit;
        w.follow = w.followTotal;
        const hit = w.onHit;
        w.onHit = null;
        hit?.();
      }
    } else if (w.follow > 0) {
      w.follow = Math.max(0, w.follow - dt);
      const left = w.follow / w.followTotal;
      w.t = 1 - (1 - READY_TO_HIT.hit) * Math.pow(left, 1.7);
      if (w.follow === 0) this.restSwing(w);
    }
  }

  private restSwing(w: Swing): void {
    w.t = 0;
    w.toHit = 0;
    w.follow = 0;
    w.followTotal = FOLLOW_S;
    w.hasBall = false;
    w.stretch = 0;
    w.onHit = null;
  }

  public getCameraOverride(): CameraTargetOverride | null {
    if (!this.activeCourt || !this.playerRef.active) return null;
    if (!this.camSmoothInit) {
      const c = this.activeCourt;
      const halfLen = c.length * 0.5;
      const camLocalX = -(halfLen + 7.8);
      const camLocalZ = this.plz * 0.42;
      const lookLocalX = 1.6;
      const lookLocalZ = this.plz * 0.2;
      this.camSmoothX = this.localToWorldX(c, camLocalX, camLocalZ);
      this.camSmoothY = c.y + 6.8;
      this.camSmoothZ = this.localToWorldZ(c, camLocalX, camLocalZ);
      this.lookSmoothX = this.localToWorldX(c, lookLocalX, lookLocalZ);
      this.lookSmoothY = c.y + 0.95;
      this.lookSmoothZ = this.localToWorldZ(c, lookLocalX, lookLocalZ);
      this.camSmoothFov = 56;
      this.camSmoothInit = true;
    }

    this.camOverride.camX = this.camSmoothX;
    this.camOverride.camY = this.camSmoothY;
    this.camOverride.camZ = this.camSmoothZ;
    this.camOverride.lookX = this.lookSmoothX;
    this.camOverride.lookY = this.lookSmoothY;
    this.camOverride.lookZ = this.lookSmoothZ;
    this.camOverride.fov = this.camSmoothFov;
    return this.camOverride;
  }

  public update(dt: number, player: PlayerOnFoot, inputs: OnFootInputs): TennisHudState {
    if (this.calloutTimer > 0) {
      this.calloutTimer = Math.max(0, this.calloutTimer - dt);
      if (this.calloutTimer === 0) this.callout = '';
    }
    if (this.meterFeedbackTimer > 0) {
      this.meterFeedbackTimer = Math.max(0, this.meterFeedbackTimer - dt);
      if (this.meterFeedbackTimer === 0) {
        this.meterFeedback = '';
        this.meterFeedbackLabel = '';
      }
    }
    if (this.swingBufferTimer > 0) {
      this.swingBufferTimer = Math.max(0, this.swingBufferTimer - dt);
    }

    if (!player.active) {
      if (this.activeCourt) this.exitCourt();
      player.setBasketballSuppressed(false);
      return this.getHudState();
    }

    // Detect if player walked onto or off any of Revere's 8 tennis courts
    let found: BuiltTennisCourt | null = null;
    for (const tc of this.courts) {
      const loc = this.worldToLocal(tc, player.x, player.z);
      if (Math.abs(loc.lx) < tc.length * 0.5 + 4.4 && Math.abs(loc.lz) < tc.width * 0.5 + 2.8) {
        found = tc;
        break;
      }
    }

    if (this.lungeTimer > 0) this.lungeTimer = Math.max(0, this.lungeTimer - dt);
    if (this.lungeCooldown > 0) this.lungeCooldown = Math.max(0, this.lungeCooldown - dt);

    if (found && found !== this.activeCourt) {
      this.activeCourt = found;
      this.camSmoothInit = false;
      player.setBasketballSuppressed(true);
      this.playerRacket.visible = !player.humanActor.ready;
      this.playerGlbRacket.visible = true;
      this.aiRig.root.visible = true;
      this.playerPoints = 0;
      this.aiPoints = 0;
      this.playerGames = 0;
      this.aiGames = 0;
      this.server = 'player';
      this.setupServe();
      this.setCallout(`🎾 ${found.name} — SPACE TOPSPIN/SERVE · Q SLICE/LOB · E LUNGE · SHIFT SPRINT`, '#bef264', 3.0);
    } else if (!found && this.activeCourt) {
      this.exitCourt();
      player.setBasketballSuppressed(false);
      return this.getHudState();
    }

    if (!this.activeCourt) {
      player.setBasketballSuppressed(false);
      player.setExternalSportsPose(null);
      return this.getHudState();
    }

    this.playerRacket.visible = !player.humanActor.ready;
    this.playerGlbRacket.visible = true;

    const c = this.activeCourt;
    const courtY = c.y;
    const halfLen = c.length * 0.5;
    const halfWid = c.width * 0.5;

    // 1. Court-relative smooth player footwork with velocity inertia + magnetic rally assist + E Diving Lunge
    const moveFwd = (inputs.forward ? 1 : 0) - (inputs.backward ? 1 : 0);
    const moveSide = (inputs.right ? 1 : 0) - (inputs.left ? 1 : 0);
    const mMag = Math.hypot(moveFwd, moveSide);
    const footSpeed = inputs.sprint ? 8.6 : 6.4;

    const lungePressed = Boolean(inputs.jumpBlock) && !this.prevLungeInput;
    this.prevLungeInput = Boolean(inputs.jumpBlock);
    if (lungePressed && this.phase === 'rally' && this.lungeCooldown <= 0) {
      // Explosive diving lunge toward incoming ball (or movement direction)!
      const toBallX = this.blx - this.plx;
      const toBallZ = this.blz - this.plz;
      const dB = Math.hypot(toBallX, toBallZ);
      if (this.bvx < -0.5 && dB > 0.4) {
        this.lungeVx = (toBallX / dB) * 10.4;
        this.lungeVz = (toBallZ / dB) * 10.4;
      } else if (mMag > 0.01) {
        this.lungeVx = (moveFwd / mMag) * 9.6;
        this.lungeVz = (moveSide / mMag) * 9.6;
      } else {
        this.lungeVx = 0;
        this.lungeVz = 8.6;
      }
      this.pvx = this.lungeVx;
      this.pvz = this.lungeVz;
      this.lungeTimer = 0.28;
      this.lungeCooldown = 0.92;
    }

    if (this.phase === 'serve_ready') {
      // Smooth damped baseline slide before serving
      const targetVz = moveSide * 4.6;
      const alpha = 1 - Math.exp(-16 * dt);
      this.pvx = 0;
      this.pvz += (targetVz - this.pvz) * alpha;
      this.plz = THREE.MathUtils.clamp(this.plz + this.pvz * dt, -(halfWid - 0.6), halfWid - 0.6);
      this.plx = -(halfLen - 0.45);
      this.blx = this.plx + 0.42;
      this.blz = this.plz - 0.24;
      this.placeServeBall(c, player.humanActor, this.serveClock, this.plx, this.plz, 1);
    } else if (this.lungeTimer > 0) {
      this.plx = Math.min(-0.65, this.plx + this.lungeVx * dt);
      this.plz = THREE.MathUtils.clamp(this.plz + this.lungeVz * dt, -(halfWid + 1.8), halfWid + 1.8);
    } else {
      const moveScale = this.charging ? 0.68 : 1.0;
      let targetVx = mMag > 0.01 ? (moveFwd / mMag) * footSpeed * moveScale : 0;
      let targetVz = mMag > 0.01 ? (moveSide / mMag) * footSpeed * moveScale : 0;

      // Subtle magnetic rally footwork assist when charging & ball is incoming within 2.75m
      if (this.phase === 'rally' && this.charging && this.bvx < -0.5 && this.blx < 3.5) {
        const pred = this.predictLanding();
        const aimBx = pred && pred.lx < -0.7 ? THREE.MathUtils.clamp(pred.lx - 0.55, -(halfLen + 0.6), -0.85) : this.blx - 0.45;
        // Line up beside the ball, not behind it
        const ballZ = pred && pred.lx < -0.7 ? pred.lz : this.blz;
        const aimBz = ballZ - (ballZ >= this.plz ? HIT_ASIDE_M : -HIT_ASIDE_M);
        const dxB = aimBx - this.plx;
        const dzB = aimBz - this.plz;
        const distAssist = Math.hypot(dxB, dzB);
        if (distAssist > 0.22 && distAssist < 2.75) {
          const pull = Math.min(3.8, distAssist * 2.4);
          targetVx += (dxB / distAssist) * pull;
          targetVz += (dzB / distAssist) * pull;
        }
      }

      const accelRate = mMag > 0.01 ? 22 : 15;
      const alpha = 1 - Math.exp(-accelRate * dt);
      this.pvx += (targetVx - this.pvx) * alpha;
      this.pvz += (targetVz - this.pvz) * alpha;
      this.plx = Math.min(-0.65, this.plx + this.pvx * dt);
      this.plz += this.pvz * dt;
    }

    if (this.phase === 'rally' && this.swing.toHit > 0) {
      // Last steps: get the ball to the comfortable distance at the side
      const off = this.swing.ball[0];
      const want = off - Math.sign(off || 1) * HIT_ASIDE_M;
      const move = THREE.MathUtils.clamp((want * dt) / Math.max(dt, this.swing.toHit), -6.5 * dt, 6.5 * dt);
      this.plz += move;
      this.swing.ball[0] -= move + this.pvz * dt;
      this.swing.ball[2] += this.pvx * dt;
    }

    const playerMoveSpeed = Math.hypot(this.pvx, this.pvz);

    // Write smooth court-local coordinates back into player world transform
    player.x = this.localToWorldX(c, this.plx, this.plz);
    player.z = this.localToWorldZ(c, this.plx, this.plz);
    player.y = courtY + COURT_FLOOR_Y;
    player.speed = this.lungeTimer > 0 ? 9.5 : playerMoveSpeed;
    // Always face smoothly across the net (+U = (cosA, sinA))
    player.heading = Math.atan2(c.cosA, -c.sinA);
    player.rig.root.position.set(player.x, player.y, player.z);
    player.rig.root.rotation.y = -player.heading;

    // Smooth US Open broadcast camera follow + subtle charge FOV focus zoom (keeps player feet cleanly above bottom bar)
    const desiredCamLocalX = -(halfLen + 9.2) + (this.plx + halfLen) * 0.16;
    const desiredCamLocalZ = this.plz * 0.44;
    const desiredLookLocalX = 0.25 + (this.phase === 'rally' ? THREE.MathUtils.clamp(this.blx * 0.08, -0.9, 1.2) : 0);
    const desiredLookLocalZ = this.plz * 0.22 + (this.phase === 'rally' ? THREE.MathUtils.clamp(this.blz * 0.1, -0.8, 0.8) : 0);
    const targetCamX = this.localToWorldX(c, desiredCamLocalX, desiredCamLocalZ);
    const targetCamY = courtY + 6.95;
    const targetCamZ = this.localToWorldZ(c, desiredCamLocalX, desiredCamLocalZ);
    const targetLookX = this.localToWorldX(c, desiredLookLocalX, desiredLookLocalZ);
    const targetLookY = courtY + 0.85;
    const targetLookZ = this.localToWorldZ(c, desiredLookLocalX, desiredLookLocalZ);
    const targetFov = this.charging ? 53.5 : 56.0;
    if (!this.camSmoothInit) {
      this.camSmoothX = targetCamX;
      this.camSmoothY = targetCamY;
      this.camSmoothZ = targetCamZ;
      this.lookSmoothX = targetLookX;
      this.lookSmoothY = targetLookY;
      this.lookSmoothZ = targetLookZ;
      this.camSmoothFov = targetFov;
      this.camSmoothInit = true;
    } else {
      const cAlpha = 1 - Math.exp(-7.5 * dt);
      const fAlpha = 1 - Math.exp(-9.0 * dt);
      this.camSmoothX += (targetCamX - this.camSmoothX) * cAlpha;
      this.camSmoothY += (targetCamY - this.camSmoothY) * cAlpha;
      this.camSmoothZ += (targetCamZ - this.camSmoothZ) * cAlpha;
      this.lookSmoothX += (targetLookX - this.lookSmoothX) * cAlpha;
      this.lookSmoothY += (targetLookY - this.lookSmoothY) * cAlpha;
      this.lookSmoothZ += (targetLookZ - this.lookSmoothZ) * cAlpha;
      this.camSmoothFov += (targetFov - this.camSmoothFov) * fAlpha;
    }

    // Animate player tennis swing on both fallback rig AND realistic RPM human skeleton!
    if (this.playerSwingTimer > 0) {
      this.playerSwingTimer = Math.max(0, this.playerSwingTimer - dt);
      const u = 1 - this.playerSwingTimer / 0.32;
      player.rig.rightArmPivot.rotation.x = -0.35 - Math.sin(u * Math.PI) * 1.95;
      player.rig.rightArmPivot.rotation.z = this.playerSwingSide * (0.25 - u * 0.75);
    } else if (this.charging) {
      player.rig.rightArmPivot.rotation.x = 0.55;
      player.rig.rightArmPivot.rotation.z = 0.35;
    } else {
      player.rig.rightArmPivot.rotation.z *= 0.82;
    }

    // Player is on -X side facing the +X net, so +Z is to the right
    let steps = pickLocomotion(this.pvx, this.pvz, this.playerLocoAnim);
    this.playerLocoAnim = steps.anim;
    if (player.humanActor.canSidestep) steps = pickGuardStep(steps, Math.abs(this.pvz));
    this.advanceSwing(this.swing, dt);
    if (this.phase === 'serve_ready' && this.swing.toHit === 0) {
      if (this.charging) {
        this.swing.name = 'serve';
        this.swing.t = tossStroke(this.serveClock);
      }
    } else if (this.phase === 'rally' && this.charging && this.swing.toHit === 0 && this.swing.follow === 0) {
      // Take the racket back on the side the ball is coming to
      const meet = this.bvx < -0.5 ? this.meetBall(this.plx + HIT_AHEAD_M, 1.6) : null;
      const right = meet ? meet.z - this.plz : 1;
      const side: 1 | -1 = right > 0.25 ? 1 : right < -0.25 ? -1 : this.swing.name === 'backhand' || this.swing.name === 'slice' ? -1 : 1;
      this.swing.name = this.topspinSide(side, this.activeChargeStyle === 'slice');
      this.swing.hasBall = false;
      this.swing.t = Math.min(READY_TO_HIT.back, this.swing.t + dt * 1.5);
    } else if (this.phase !== 'serve_ready' && this.swing.toHit === 0 && this.swing.follow === 0) {
      this.swing.t = Math.max(0, this.swing.t - dt * 2);
    }
    const striking = this.swing.t > 0 || (this.phase === 'serve_ready' && this.charging);
    player.setExternalSportsPose({
      anim: this.lungeTimer > 0 ? 'run' : steps.anim,
      animSpeed: this.lungeTimer > 0 ? 1.35 : steps.animSpeed,
      sportsPose: striking ? 'tennis_stroke' : 'tennis_ready',
      posePhase: striking ? this.swing.t : performance.now() * 0.001,
      stroke: this.swing.name,
      strikePoint: this.swing.hasBall ? this.swing.ball : null,
      stretch: Math.max(this.swing.stretch, this.lungeTimer > 0 ? 0.8 : 0),
    });

    // 2. Simplified Tennis Shot Selector:
    //    Space = Topspin / Serve
    //    Q     = Drop Slice (or W+Q = High Lob!)
    //    E     = Diving Lunge Save (plus auto-lunge when sprinting into a wide shot)
    const shootRaw = inputs.shoot;
    const specialRaw = Boolean(inputs.special);
    const shootJustDown = shootRaw && !this.prevShoot;
    const shootJustUp = !shootRaw && this.prevShoot;
    const specialJustDown = specialRaw && !this.prevSpecial;
    const specialJustUp = !specialRaw && this.prevSpecial;
    this.prevShoot = shootRaw;
    this.prevSpecial = specialRaw;

    const swingPressed = shootJustDown || specialJustDown;
    const swingReleased =
      (this.activeChargeStyle === 'topspin' && shootJustUp) ||
      (this.activeChargeStyle !== 'topspin' && specialJustUp) ||
      (!shootRaw && !specialRaw && (shootJustUp || specialJustUp));
    const liveFinesseStyle: ShotStyle = inputs.forward ? 'lob' : 'slice';
    const style: ShotStyle = this.charging
      ? this.activeChargeStyle === 'topspin'
        ? 'topspin'
        : liveFinesseStyle
      : specialRaw
      ? liveFinesseStyle
      : 'topspin';
    this.selectedShotStyle = style;

    const styleLabel = (s: ShotStyle): string =>
      s === 'lob' ? 'LOB' : s === 'slice' ? 'DROP SLICE' : 'TOPSPIN';

    const updateAimReticleStyle = (s: ShotStyle, pwr: number): void => {
      const mat = this.aimReticle.material as THREE.MeshBasicMaterial;
      const inSweetSpot = this.charging && pwr >= 0.62 && pwr <= 0.86;
      if (inSweetSpot) {
        mat.color.setHex(0x22c55e);
        mat.opacity = 0.95;
        const pulse = 1.12 + Math.sin(performance.now() * 0.018) * 0.08;
        this.aimReticle.scale.set(pulse, pulse, 1);
      } else {
        mat.color.setHex(s === 'slice' ? 0x38bdf8 : s === 'lob' ? 0xfbbf24 : 0xbef264);
        mat.opacity = 0.85;
        this.aimReticle.scale.set(1, 1, 1);
      }
    };

    const singlesHalfW = Math.max(2.6, halfWid - DOUBLES_ALLEY_W);
    const aimMaxZ = singlesHalfW - 0.32;
    const srvMinZ = this.serveSide > 0 ? -(singlesHalfW - 0.32) : 0.32;
    const srvMaxZ = this.serveSide > 0 ? -0.32 : singlesHalfW - 0.32;

    if (this.phase === 'serve_ready') {
      this.aimReticle.visible = true;
      this.aimLz = THREE.MathUtils.clamp(this.aimLz + moveSide * 7.5 * dt, srvMinZ, srvMaxZ);
      this.aimLx = THREE.MathUtils.clamp(this.aimLx + moveFwd * 5.0 * dt, 2.4, SERVICE_LINE_X - 0.35);
      this.aimReticle.position.set(
        this.localToWorldX(c, this.aimLx, this.aimLz),
        courtY + COURT_FLOOR_Y + 0.025,
        this.localToWorldZ(c, this.aimLx, this.aimLz)
      );
      updateAimReticleStyle(style, this.chargePower);

      const serving = this.swing.toHit > 0;
      if (serving) this.serveClock += dt;
      if (swingPressed && !serving) {
        this.charging = true;
        this.serveClock = 0;
        this.activeChargeStyle = specialJustDown ? liveFinesseStyle : 'topspin';
        this.chargePower = 0;
        this.meterFeedbackTimer = 0;
      }
      if (this.charging) {
        this.serveClock += dt;
        this.chargePower = Math.min(1, this.chargePower + dt * 1.12);
        updateAimReticleStyle(this.activeChargeStyle, this.chargePower);
        if (swingReleased || this.chargePower >= 1) {
          const inGreen = this.chargePower >= 0.62 && this.chargePower <= 0.86;
          const sweet = inGreen ? 1.0 : Math.max(0, 1 - Math.abs(this.chargePower - 0.74) * 2.1);
          const power = THREE.MathUtils.clamp(0.46 + sweet * 0.54, 0.34, 1.0);
          const serveSpread = inGreen ? 0 : (1 - sweet) * 0.55 * (Math.random() - 0.5);
          this.playerSwingSide = 1;
          this.playerSwingStyle = this.activeChargeStyle === 'slice' ? 'slice' : 'topspin';
          this.recordMeterFeedback(this.chargePower, 'SERVE');
          if (inGreen) {
            this.setCallout('⚡ PERFECT POWER SERVE!', '#4ade80', 1.15);
          }
          const serveX = this.aimLx + (this.chargePower > 0.96 ? 1.1 : 0);
          const serveZ = this.aimLz + serveSpread;
          // The racket still has to come up to the ball, and a tapped serve needs its toss first
          const wait = SERVE_SWING_S + Math.max(0, TOSS_RELEASE_S + 0.24 - this.serveClock);
          const hitY = THREE.MathUtils.clamp(tossHeight(this.serveClock + wait), 2.05, 2.5);
          this.swing.t = tossStroke(this.serveClock);
          this.startSwing(this.swing, wait, 0.24, hitY, 0.42, false, () => {
            this.playerSwingTimer = 0.32;
            this.by = hitY;
            this.launchTennisBall(serveX, serveZ, this.playerSwingStyle, power, 'player', true);
          });
          this.swing.followTotal = 0.56;
          this.charging = false;
          this.chargePower = 0;
          this.aimReticle.visible = false;
        }
      }
    } else if (this.phase === 'serve_toss') {
      // AI serves cleanly into the legal diagonal service box!
      this.aiServeTimer -= dt;
      const aiClock = AI_SERVE_S - this.aiServeTimer;
      this.placeServeBall(c, this.aiHumanActor, aiClock, this.alx, this.alz, -1);
      if (this.aiServeTimer <= 0) {
        this.aiSwingTimer = 0.34;
        const aiSrvMinZ = this.serveSide > 0 ? 0.45 : -(singlesHalfW - 0.45);
        const aiSrvMaxZ = this.serveSide > 0 ? singlesHalfW - 0.45 : -0.45;
        const targetZ = THREE.MathUtils.lerp(aiSrvMinZ, aiSrvMaxZ, 0.25 + Math.random() * 0.55);
        // First serves are riskier than second serves, as in real play
        const missChance = this.faultCount === 1 ? 0.04 : this.difficulty === 'pro' ? 0.22 : 0.3;
        const missesServe = Math.random() < missChance;
        const targetX = missesServe
          ? -(SERVICE_LINE_X + 0.35 + Math.random() * 0.9)
          : -(SERVICE_LINE_X * (this.difficulty === 'pro' ? 0.86 : 0.74));
        this.by = 2.2;
        this.launchTennisBall(
          targetX,
          targetZ,
          'topspin',
          this.difficulty === 'pro' ? 0.68 : 0.46,
          'ai',
          true
        );
      }
    } else if (this.phase === 'rally') {
      // Always show live aim reticle while ball is coming so you can place left/right/deep/short with precision!
      const ballComingToPlayer = this.bvx < -0.5;
      if (swingPressed) {
        this.charging = true;
        this.activeChargeStyle = specialJustDown ? liveFinesseStyle : 'topspin';
        this.chargePower = 0.18;
        this.swingBufferTimer = 0;
        this.meterFeedbackTimer = 0;
      }
      const steerStyle = this.charging
        ? this.activeChargeStyle === 'topspin'
          ? 'topspin'
          : liveFinesseStyle
        : style;
      if (this.charging || ballComingToPlayer) {
        const steerSideRate = this.charging ? 12.5 : 5.5;
        const steerFwdRate = this.charging ? 9.5 : 4.0;
        this.aimLz = THREE.MathUtils.clamp(this.aimLz + moveSide * steerSideRate * dt, -aimMaxZ, aimMaxZ);
        this.aimLx = THREE.MathUtils.clamp(
          this.aimLx + moveFwd * steerFwdRate * dt,
          steerStyle === 'slice' ? 2.1 : 3.4,
          halfLen - 0.55
        );
        this.aimReticle.visible = true;
        this.aimReticle.position.set(
          this.localToWorldX(c, this.aimLx, this.aimLz),
          courtY + COURT_FLOOR_Y + 0.025,
          this.localToWorldZ(c, this.aimLx, this.aimLz)
        );
        updateAimReticleStyle(steerStyle, this.chargePower);
      } else {
        this.aimReticle.visible = false;
      }
      if (this.charging) {
        this.chargePower = Math.min(1, this.chargePower + dt * 1.04);
      }

      const distToBall = Math.hypot(this.blx - this.plx, this.blz - this.plz);
      const sprintAutoLunge =
        swingReleased &&
        inputs.sprint &&
        ballComingToPlayer &&
        this.lungeCooldown <= 0 &&
        distToBall > 2.4 &&
        distToBall < 3.85 &&
        this.blx < 0.25 &&
        this.bouncesSinceHit <= 1;
      if (sprintAutoLunge) {
        const dB = Math.max(0.1, distToBall);
        this.lungeVx = ((this.blx - this.plx) / dB) * 10.2;
        this.lungeVz = ((this.blz - this.plz) / dB) * 10.2;
        this.pvx = this.lungeVx;
        this.pvz = this.lungeVz;
        this.lungeTimer = 0.28;
        this.lungeCooldown = 0.92;
      }

      const reachRadius = this.lungeTimer > 0 ? 4.2 : 3.25;
      const canStrike =
        ballComingToPlayer &&
        this.swing.toHit === 0 &&
        this.blx < 0.25 &&
        distToBall < reachRadius &&
        this.by < 2.9 &&
        this.bouncesSinceHit <= 1;

      const lungeAutoSave = this.lungeTimer > 0 && canStrike;
      const bufferedReady = this.swingBufferTimer > 0 && canStrike;
      // Only auto-release if ball is about to pass behind the player (so you stay in control of aim & timing!)
      const emergencyLateSwing = this.charging && distToBall < 1.25 && this.blx < this.plx - 0.12;
      if (
        canStrike &&
        (lungeAutoSave || swingReleased || bufferedReady || emergencyLateSwing)
      ) {
        const rawPower = lungeAutoSave
          ? 0.74
          : bufferedReady && !swingReleased
          ? this.bufferedPower
          : this.chargePower;
        const shotStyle: ShotStyle = lungeAutoSave
          ? 'lob'
          : bufferedReady && !swingReleased
          ? this.bufferedStyle
          : this.activeChargeStyle === 'topspin'
          ? 'topspin'
          : liveFinesseStyle;
        const inGreen = rawPower >= 0.62 && rawPower <= 0.86;
        const power = lungeAutoSave
          ? 0.58
          : inGreen
          ? THREE.MathUtils.clamp(0.76 + (0.86 - Math.abs(rawPower - 0.74)) * 0.22, 0.74, 0.98)
          : THREE.MathUtils.clamp(rawPower, 0.36, 0.94);

        this.playerSwingStyle = shotStyle;

        // Exact placement to your aim reticle (zero scatter on green/good timing, tiny scatter if very off!)
        const timingScatter = inGreen ? 0 : Math.max(0, Math.abs(rawPower - 0.74) - 0.16) * 0.9;
        const targetZ = THREE.MathUtils.clamp(
          this.aimLz + (Math.random() - 0.5) * timingScatter,
          -(singlesHalfW - 0.18),
          singlesHalfW - 0.18
        );
        const targetX =
          shotStyle === 'lob'
            ? halfLen - 1.15
            : shotStyle === 'slice'
            ? Math.min(this.aimLx, 4.4) // crisp drop-shot slice!
            : THREE.MathUtils.clamp(this.aimLx + (rawPower > 0.95 ? 0.9 : 0), 3.0, halfLen + 0.35);

        if (lungeAutoSave) {
          this.recordMeterFeedback(0.74, 'LUNGE', { feedback: 'green', label: 'SAVE!' });
          this.setCallout('🤸 DIVING LUNGE SAVE!', '#38bdf8', 1.25);
        } else {
          this.recordMeterFeedback(rawPower, styleLabel(shotStyle));
          if (shotStyle === 'slice') {
            this.setCallout(inGreen ? '❄️ PERFECT DROP SLICE!' : '❄️ DROP SLICE!', '#38bdf8', 0.95);
          } else if (shotStyle === 'lob') {
            this.setCallout(inGreen ? '🌈 PERFECT LOB!' : '🌈 HIGH LOB!', '#fbbf24', 0.95);
          } else if (inGreen) {
            this.setCallout('⚡ PERFECT TOPSPIN!', '#4ade80', 1.0);
          }
        }
        // The shot is decided now; the ball leaves when it reaches the strings
        const meet = this.meetBall(this.plx + HIT_AHEAD_M, 0.42);
        this.playerSwingSide = meet.z >= this.plz ? 1 : -1;
        this.startSwing(
          this.swing, meet.t, meet.z - this.plz, meet.y, meet.x - this.plx, shotStyle === 'slice',
          () => {
            if (this.phase !== 'rally') return;
            this.playerSwingTimer = 0.32;
            this.rallyCount++;
            this.launchTennisBall(targetX, targetZ, shotStyle, power, 'player', false);
          }
        );
        this.charging = false;
        this.chargePower = 0;
        this.swingBufferTimer = 0;
        this.aimReticle.visible = false;
      } else if (swingReleased) {
        // Arm a 0.28s early swing buffer if ball is approaching instead of immediately whiffing!
        if (ballComingToPlayer && distToBall < 6.8 && this.blx > this.plx - 1.2) {
          this.swingBufferTimer = 0.28;
          this.bufferedPower = this.chargePower;
          this.bufferedStyle = this.activeChargeStyle === 'topspin' ? 'topspin' : liveFinesseStyle;
        }
        this.charging = false;
        this.chargePower = 0;
      }
    } else if (this.phase === 'point_over') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.setupServe(this.faultCount === 1);
      }
    }

    // 3. Substepped 3D Tennis Ball Physics + Magnus Spin + Net-Tape + Exact ITF Line Calls
    if (this.phase === 'rally') {
      const substeps = Math.max(4, Math.ceil(dt * 240));
      const subDt = dt / substeps;
      for (let s = 0; s < substeps; s++) {
        const prevLx = this.blx;
        const effG = TENNIS_GRAVITY + this.ballSpin * 2.15;
        // Exact under constant gravity, so shots land where they were aimed at any frame rate
        this.blx += this.bvx * subDt;
        this.by += this.bvy * subDt - 0.5 * effG * subDt * subDt;
        this.blz += this.bvz * subDt;
        this.bvy -= effG * subDt;

        // Net plane crossing at lx = 0
        if ((prevLx < 0 && this.blx >= 0) || (prevLx > 0 && this.blx <= 0)) {
          if (Math.abs(this.blz) < halfWid + 0.5) {
            if (this.by < NET_HEIGHT - 0.12) {
              // Hit solidly into the net!
              this.audio.playTennisNet();
              this.bvx *= -0.18;
              this.bvy = Math.min(0.4, this.bvy * 0.2);
              this.bvz *= 0.25;
              if (this.isServeBall && this.faultCount === 0) {
                this.faultCount = 1;
                this.setCallout('NET FAULT — 2ND SERVE', '#fbbf24', 1.5);
                this.phase = 'point_over';
                this.phaseTimer = 1.1;
              } else {
                const winner = this.lastHitter === 'player' ? 'ai' : 'player';
                this.awardPoint(winner, this.isServeBall ? 'DOUBLE FAULT!' : 'NET!');
              }
              break;
            } else if (this.by <= NET_HEIGHT + 0.08) {
              // Net-tape clip!
              this.audio.playTennisNet();
              this.bvx *= 0.76;
              this.bvy = Math.max(1.2, this.bvy + 0.8);
              if (this.isServeBall) {
                this.serveClippedNet = true; // a let only if it still lands in; decided at the bounce
              } else {
                this.setCallout('NET CORD!', '#fbbf24', 0.9);
              }
            }
          }
        }

        // Court surface bounce + EXACT painted ITF singles & service-box IN / OUT line calls
        if (this.by <= COURT_FLOOR_Y + BALL_RADIUS) {
          this.by = COURT_FLOOR_Y + BALL_RADIUS;
          this.audio.playTennisBounce();
          this.bouncesSinceHit++;

          // Restitution + topspin forward kick / slice skid!
          this.bvy = Math.abs(this.bvy) * (this.ballSpin < 0 ? 0.64 : 0.74);
          this.bvx *= this.ballSpin > 0 ? 1.03 : 0.92;
          this.bvz *= 0.94;
          this.ballSpin *= 0.55;

          const onCorrectHalf =
            (this.lastHitter === 'player' && this.blx > 0) ||
            (this.lastHitter === 'ai' && this.blx < 0);
          const lineTol = BALL_RADIUS; // Clipping the painted white line = IN!
          let inBounds = false;
          if (this.isServeBall) {
            // Exact ITF diagonal service box (0..6.40m from net, center line to singles sideline)
            const inServiceDepth = Math.abs(this.blx) <= SERVICE_LINE_X + lineTol;
            const inServiceSide =
              this.lastHitter === 'player'
                ? this.serveSide > 0
                  ? this.blz >= -(singlesHalfW + lineTol) && this.blz <= lineTol
                  : this.blz >= -lineTol && this.blz <= singlesHalfW + lineTol
                : this.serveSide > 0
                ? this.blz >= -lineTol && this.blz <= singlesHalfW + lineTol
                : this.blz >= -(singlesHalfW + lineTol) && this.blz <= lineTol;
            inBounds = onCorrectHalf && inServiceDepth && inServiceSide;
          } else {
            // Exact ITF singles court (23.77m × 8.23m, excluding the 1.37m doubles alleys!)
            inBounds =
              onCorrectHalf &&
              Math.abs(this.blx) <= halfLen + lineTol &&
              Math.abs(this.blz) <= singlesHalfW + lineTol;
          }

          if (this.bouncesSinceHit === 1) {
            // Pop vivid green (IN) or crimson (OUT) surface bounce flash ring at exact contact point
            this.bounceFlashRing.position.set(
              this.localToWorldX(c, this.blx, this.blz),
              courtY + COURT_FLOOR_Y + 0.026,
              this.localToWorldZ(c, this.blx, this.blz)
            );
            this.bounceFlashMat.color.setHex(inBounds ? 0x4ade80 : 0xf87171);
            this.bounceFlashMat.opacity = 0.92;
            this.bounceFlashRing.scale.setScalar(0.55);
            this.bounceFlashRing.visible = true;
            this.bounceFlashTimer = 0.48;

            if (!inBounds) {
              if (this.isServeBall && this.faultCount === 0) {
                this.faultCount = 1;
                this.setCallout('OUT — FAULT! 2ND SERVE', '#fbbf24', 1.4);
                this.phase = 'point_over';
                this.phaseTimer = 1.15;
              } else {
                const winner = this.lastHitter === 'player' ? 'ai' : 'player';
                this.awardPoint(winner, this.isServeBall ? 'DOUBLE FAULT!' : 'OUT!');
              }
              break;
            }
            if (this.isServeBall && this.serveClippedNet) {
              this.setCallout('LET — REPLAY SERVE!', '#38bdf8', 1.3);
              this.phase = 'point_over';
              this.phaseTimer = 1.1;
              break;
            }
          } else if (this.bouncesSinceHit >= 2) {
            // Double bounce -> point won by last hitter!
            const label = this.isServeBall ? '⚡ ACE!' : '🏆 WINNER!';
            this.awardPoint(this.lastHitter, label);
            break;
          }
        }
      }

      // Show pulsing bounce prediction ring on player's side when ball is incoming
      if (this.phase === 'rally' && this.bvx < -0.5 && this.bouncesSinceHit === 0) {
        const pred = this.predictLanding();
        if (pred && pred.lx < 0) {
          this.bounceMarker.visible = true;
          this.bounceMarker.position.set(
            this.localToWorldX(c, pred.lx, pred.lz),
            courtY + COURT_FLOOR_Y + 0.02,
            this.localToWorldZ(c, pred.lx, pred.lz)
          );
        } else {
          this.bounceMarker.visible = false;
        }
      } else {
        this.bounceMarker.visible = false;
      }
    }

    // 4. Animated AI Opponent across the net
    this.updateAiTennisPlayer(dt, c, halfLen, halfWid);

    // 5. Sync 3D tennis ball, ground shadow, bounce flash ring & optic-yellow motion trail
    const wx = this.localToWorldX(c, this.blx, this.blz);
    const wz = this.localToWorldZ(c, this.blx, this.blz);
    this.ballMesh.position.set(wx, courtY + this.by, wz);
    this.ballMesh.rotation.x += dt * 12;
    this.ballShadow.position.set(wx, courtY + COURT_FLOOR_Y + 0.015, wz);
    const sScale = Math.max(0.35, 1 - Math.max(0, this.by - COURT_FLOOR_Y) * 0.12);
    this.ballShadow.scale.set(sScale, 1, sScale);

    if (this.bounceFlashTimer > 0) {
      this.bounceFlashTimer = Math.max(0, this.bounceFlashTimer - dt);
      const u = 1 - this.bounceFlashTimer / 0.48;
      this.bounceFlashRing.scale.setScalar(0.55 + u * 2.2);
      this.bounceFlashMat.opacity = Math.max(0, (1 - u) * 0.92);
      if (this.bounceFlashTimer === 0) this.bounceFlashRing.visible = false;
    }

    if (this.phase === 'rally') {
      this.trailSampleAccum += dt;
      if (this.trailSampleAccum >= 0.018) {
        this.trailSampleAccum = 0;
        const maxIdx = Math.min(this.trailCount, this.ballTrail.length - 1);
        for (let i = maxIdx; i > 0; i--) {
          this.trailX[i] = this.trailX[i - 1];
          this.trailY[i] = this.trailY[i - 1];
          this.trailZ[i] = this.trailZ[i - 1];
        }
        this.trailX[0] = wx;
        this.trailY[0] = courtY + this.by;
        this.trailZ[0] = wz;
        if (this.trailCount < this.ballTrail.length) this.trailCount++;
      }
      const trailHex = this.ballSpin < -0.25 ? 0x38bdf8 : this.ballSpin > 1.8 ? 0xfacc15 : 0xbef264;
      for (let i = 0; i < this.ballTrail.length; i++) {
        const m = this.ballTrail[i];
        if (i < this.trailCount && i > 0) {
          m.visible = true;
          m.position.set(this.trailX[i], this.trailY[i], this.trailZ[i]);
          (m.material as THREE.MeshBasicMaterial).color.setHex(trailHex);
        } else {
          m.visible = false;
        }
      }
    } else if (this.trailCount > 0) {
      this.clearTrail();
    }

    return this.getHudState();
  }

  private updateAiTennisPlayer(
    dt: number,
    c: BuiltTennisCourt,
    halfLen: number,
    halfWid: number
  ): void {
    let targetLx = halfLen - 1.3;
    let targetLz = 0;

    if (this.phase === 'rally' && this.bvx > 0.5) {
      const pred = this.predictLanding();
      if (pred && pred.lx > 0) {
        targetLx = THREE.MathUtils.clamp(pred.lx + 0.85, 2.2, halfLen + 0.9);
        targetLz = THREE.MathUtils.clamp(this.besideBall(pred.lz), -(halfWid + 0.4), halfWid + 0.4);
      } else {
        targetLx = THREE.MathUtils.clamp(this.blx, 2.2, halfLen + 0.8);
        targetLz = THREE.MathUtils.clamp(this.besideBall(this.blz), -(halfWid + 0.4), halfWid + 0.4);
      }
    }

    if (this.phase === 'serve_toss') {
      // Stand still to serve
      targetLx = this.alx;
      targetLz = this.alz;
    }

    const aiSpeed = this.difficulty === 'pro' ? 7.4 : this.difficulty === 'casual' ? 5.6 : 6.4;
    const dx = targetLx - this.alx;
    const dz = targetLz - this.alz;
    const d = Math.hypot(dx, dz);
    const desVx = d > 0.14 ? (dx / d) * Math.min(aiSpeed, d * 5.2) : 0;
    const desVz = d > 0.14 ? (dz / d) * Math.min(aiSpeed, d * 5.2) : 0;
    const aiAlpha = 1 - Math.exp(-12.5 * dt);
    this.avx += (desVx - this.avx) * aiAlpha;
    this.avz += (desVz - this.avz) * aiAlpha;
    this.alx += this.avx * dt;
    this.alz += this.avz * dt;
    const moveRate = Math.hypot(this.avx, this.avz);

    // AI Return Strike!
    if (this.phase === 'rally' && this.bvx > 0.5 && this.blx > 0.3 && this.bouncesSinceHit <= 1 && this.aiSwing.toHit === 0) {
      const distBall = Math.hypot(this.blx - this.alx, this.blz - this.alz);
      const reach = this.difficulty === 'pro' ? 2.55 : this.difficulty === 'rally' ? 2.95 : 2.15;
      if (distBall < reach && this.by < 2.65 && (this.bouncesSinceHit >= 1 || this.blx > this.alx - 0.6)) {
        // How much trouble the shot gave the AI: reaching, running, pace, and a low slice
        const strain = THREE.MathUtils.clamp(
          0.4 * (distBall / reach) ** 2 +
            0.35 * Math.min(1, moveRate / aiSpeed) +
            0.25 * THREE.MathUtils.clamp((Math.abs(this.bvx) - 7) / 7, 0, 1) +
            (this.ballSpin < 0 ? 0.12 : 0),
          0,
          1
        );
        let retX = -(halfLen * 0.62);
        let retZ = 0;
        let retStyle: ShotStyle = 'topspin';
        let retPower = 0.6;

        const aiSinglesMaxZ = Math.max(2.2, halfWid - DOUBLES_ALLEY_W - 0.38);
        if (this.difficulty === 'rally') {
          // Friendly hittable rally feed near player's reach
          retX = -(halfLen * (0.58 + Math.random() * 0.2));
          retZ = THREE.MathUtils.clamp(this.plz * 0.4 + (Math.random() - 0.5) * 2.8, -aiSinglesMaxZ, aiSinglesMaxZ);
          retPower = 0.40;
        } else if (this.difficulty === 'casual') {
          retX = -(halfLen * (0.54 + Math.random() * 0.30));
          retZ = THREE.MathUtils.clamp((Math.random() > 0.5 ? 1 : -1) * (1.1 + Math.random() * 2.2), -aiSinglesMaxZ, aiSinglesMaxZ);
          retStyle = Math.random() < 0.2 ? 'slice' : 'topspin';
          retPower = 0.48 + Math.random() * 0.16;
        } else {
          // Pro: sharp cross-court angles inside singles sidelines & occasional lobs if player rushes the net!
          const playerAtNet = this.plx > -5.5;
          if (playerAtNet && Math.random() < 0.45) {
            retStyle = 'lob';
            retX = -(halfLen - 1.3);
            retZ = THREE.MathUtils.clamp(-this.plz * 0.6, -aiSinglesMaxZ, aiSinglesMaxZ);
            retPower = 0.62;
          } else {
            retX = -(halfLen * (0.64 + Math.random() * 0.26));
            retZ = THREE.MathUtils.clamp((this.plz > 0 ? -1 : 1) * (1.9 + Math.random() * 1.6), -aiSinglesMaxZ, aiSinglesMaxZ);
            retStyle = Math.random() < 0.28 ? 'slice' : 'topspin';
            retPower = 0.64 + Math.random() * 0.18;
          }
        }
        // As with the player, the ball leaves when it reaches the strings
        const meet = this.meetBall(this.alx - HIT_AHEAD_M, 0.42);
        this.startSwing(this.aiSwing, meet.t, this.alz - meet.z, meet.y, this.alx - meet.x, retStyle === 'slice', () => {
          if (this.phase !== 'rally') return;
          this.aiSwingTimer = 0.34;
          this.rallyCount++;
          this.launchTennisBall(retX, retZ, retStyle, retPower, 'ai', false);
          // Rally mode is for practice, so the AI keeps the ball in play there
          if (this.difficulty !== 'rally') {
            // Long balls are left to bounce out now, so every miss costs a point and he misses less often
            const [steady, pressured] = this.difficulty === 'pro' ? [0.01, 0.2] : [0.03, 0.36];
            if (Math.random() < steady + pressured * strain * strain) {
              this.spoilAiShot(halfLen, Math.max(2.6, halfWid - DOUBLES_ALLEY_W));
            }
          }
        });
      }
    }

    // Animate realistic downloaded RPM human actor on Tennis AI opponent!
    if (this.aiSwingTimer > 0) {
      this.aiSwingTimer = Math.max(0, this.aiSwingTimer - dt);
    }
    if (this.aiSwing.toHit > 0) {
      const off = this.aiSwing.ball[0];
      const want = off - Math.sign(off || 1) * HIT_ASIDE_M;
      const move = THREE.MathUtils.clamp((want * dt) / Math.max(dt, this.aiSwing.toHit), -6.5 * dt, 6.5 * dt);
      this.alz -= move;
      this.aiSwing.ball[0] += this.avz * dt - move;
      this.aiSwing.ball[2] -= this.avx * dt;
    }
    this.advanceSwing(this.aiSwing, dt);
    const aiW = this.aiSwing;
    if (this.phase === 'serve_toss') {
      const aiClock = AI_SERVE_S - this.aiServeTimer;
      const up = THREE.MathUtils.clamp(1 - (this.aiServeTimer - BODY_LAG_S) / SERVE_SWING_S, 0, 1);
      aiW.name = 'serve';
      aiW.t = tossStroke(aiClock) + (READY_TO_HIT.hit - READY_TO_HIT.back) * up * up;
      aiW.followTotal = aiW.follow = 0.56;
    } else if (aiW.toHit === 0 && aiW.follow === 0) {
      const meet = this.phase === 'rally' && this.bvx > 0.5 ? this.meetBall(this.alx - HIT_AHEAD_M, 1.2) : null;
      if (meet && meet.t < 0.85) {
        aiW.name = this.topspinSide(meet.z <= this.alz ? 1 : -1, false);
        aiW.t = Math.min(READY_TO_HIT.back, aiW.t + dt * 1.2);
      } else {
        aiW.t = Math.max(0, aiW.t - dt * 2);
      }
    }
    if (this.aiHumanActor.ready) {
      // AI is on the +X side facing the -X net, so both axes are reversed
      let steps = pickLocomotion(-this.avx, -this.avz, this.aiLocoAnim);
      this.aiLocoAnim = steps.anim;
      if (this.aiHumanActor.canSidestep) steps = pickGuardStep(steps, Math.abs(this.avz));
      this.aiHumanActor.update({
        dt,
        anim: steps.anim,
        animSpeed: steps.animSpeed,
        sportsPose: aiW.t > 0 ? 'tennis_stroke' : 'tennis_ready',
        posePhase: aiW.t > 0 ? aiW.t : performance.now() * 0.001 + 2,
        stroke: aiW.name,
        strikePoint: aiW.hasBall ? aiW.ball : null,
        stretch: aiW.stretch,
      });
    } else {
      if (moveRate > 0.3) {
        this.aiStride += dt * (moveRate * 2.1 + 2.2);
        const sw = Math.sin(this.aiStride) * 0.55;
        this.aiRig.leftLeg.rotation.x = sw;
        this.aiRig.rightLeg.rotation.x = -sw;
        this.aiRig.leftArm.rotation.x = -sw * 0.65;
      } else {
        this.aiRig.leftLeg.rotation.x *= 0.82;
        this.aiRig.rightLeg.rotation.x *= 0.82;
        this.aiRig.leftArm.rotation.x *= 0.82;
      }
      if (this.aiSwingTimer > 0) {
        const u = 1 - this.aiSwingTimer / 0.34;
        this.aiRig.rightArm.rotation.x = -0.35 - Math.sin(u * Math.PI) * 1.95;
      } else {
        this.aiRig.rightArm.rotation.x *= 0.82;
      }
    }

    const ax = this.localToWorldX(c, this.alx, this.alz);
    const az = this.localToWorldZ(c, this.alx, this.alz);
    this.aiRig.root.position.set(ax, c.y + COURT_FLOOR_Y, az);
    // Face player (-U = (-cosA, -sinA))
    const aiHeading = Math.atan2(-c.cosA, c.sinA);
    this.aiRig.root.rotation.y = -aiHeading;
  }

  private getHudState(): TennisHudState {
    const shotLabel =
      this.phase === 'serve_ready'
        ? 'SERVE'
        : this.selectedShotStyle === 'lob'
        ? 'LOB'
        : this.selectedShotStyle === 'slice'
        ? 'DROP SLICE'
        : 'TOPSPIN';
    const showingFeedback = !this.charging && this.meterFeedbackTimer > 0;
    return {
      onCourt: Boolean(this.activeCourt),
      courtName: this.activeCourt?.name ?? '',
      neighborhood: this.activeCourt?.neighborhood ?? '',
      difficulty: this.difficulty,
      phase: this.phase,
      playerPointLabel: this.pointLabel('player'),
      aiPointLabel: this.pointLabel('ai'),
      playerGames: this.playerGames,
      aiGames: this.aiGames,
      server: this.server,
      rallyCount: this.rallyCount,
      bestRally: this.bestRally,
      charging: this.charging,
      power: this.chargePower,
      shotStyleLabel: shotLabel,
      meterAnchorY: (this.activeCourt?.y ?? 0) + COURT_FLOOR_Y + 1.82,
      meterFeedback: this.meterFeedback,
      meterFeedbackLabel: this.meterFeedbackLabel,
      meterFeedbackTimer: this.meterFeedbackTimer,
      meterDisplayValue: showingFeedback ? this.meterFrozenValue : this.chargePower,
      meterDisplayGreenMin: 0.62,
      meterDisplayGreenMax: 0.86,
      meterDisplayLabel: showingFeedback ? this.meterFrozenLabel : shotLabel,
      callout: this.callout,
      calloutColor: this.calloutColor,
    };
  }
}
