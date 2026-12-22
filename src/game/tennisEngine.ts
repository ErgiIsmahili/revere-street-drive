import * as THREE from 'three';
import { BuiltTennisCourt } from './parksAndCourts';
import { DrivingAudio } from './audio';
import { CameraTargetOverride } from './cameraRig';
import { OnFootInputs, PlayerOnFoot } from './playerOnFoot';
import { HumanAnimClipName, RiggedHumanActor, SportsPoseMode } from './humanCharacter';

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
}

const TENNIS_GRAVITY = 9.85;
const NET_HEIGHT = 1.07;
const COURT_FLOOR_Y = 0.095;
const BALL_RADIUS = 0.068; // Slightly oversized optic yellow for crisp 3D visibility

function buildTennisRacket(frameHex: number): THREE.Group {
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

export class TennisEngine {
  public activeCourt: BuiltTennisCourt | null = null;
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
  private crossedNetSinceHit = false;
  private isServeBall = false;
  private faultCount = 0;

  // Player & AI court-local positions & dedicated tennis lunge state
  private plx = -10.4;
  private plz = 0.8;
  private alx = 10.2;
  private alz = -0.8;
  private aiStride = 0;
  private aiSwingTimer = 0;
  private aiServeTimer = 0;
  private playerSwingTimer = 0;
  private playerSwingSide: 1 | -1 = 1; // 1 forehand, -1 backhand
  private playerServeAnimTimer = 0;
  private lungeTimer = 0;
  private lungeCooldown = 0;
  private lungeVx = 0;
  private lungeVz = 0;
  private prevLungeInput = false;
  private selectedShotStyle: ShotStyle = 'topspin';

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

  // Input charging & aim reticle (opponent-court local coords)
  private prevShoot = false;
  private charging = false;
  private chargePower = 0;
  private aimLx = 8.4;
  private aimLz = 0;

  private callout = '';
  private calloutColor = '#bef264';
  private calloutTimer = 0;

  private camOverride: CameraTargetOverride = {
    camX: 0,
    camY: 5.2,
    camZ: 0,
    lookX: 0,
    lookY: 1.0,
    lookZ: 0,
    fov: 58,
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

    try {
      const saved = Number(localStorage.getItem('revere_tennis_best_rally') || '0');
      if (Number.isFinite(saved) && saved > 0) this.bestRally = saved;
    } catch {
      // ignore
    }

    // Attach 3D tennis racket to both fallback arm AND realistic downloaded RPM human RightHand bone!
    this.playerRacket = buildTennisRacket(0x2563eb);
    this.playerRacket.position.set(0, -0.49, -0.07);
    this.playerRacket.rotation.x = -Math.PI * 0.42;
    this.playerRacket.visible = false;
    player.rig.rightArmPivot.add(this.playerRacket);

    this.playerGlbRacket = buildTennisRacket(0x2563eb);
    this.playerGlbRacket.position.set(0, 0.08, 0.03);
    this.playerGlbRacket.rotation.set(Math.PI * 0.52, 0, Math.PI);
    this.playerGlbRacket.visible = false;
    player.humanActor.attachToRightHand(this.playerGlbRacket);

    // Animated Wimbledon-style AI opponent upgraded to realistic downloaded RPM Female Athlete GLB!
    this.aiRig = buildTennisOpponentRig();
    this.aiHumanActor = new RiggedHumanActor(
      'female',
      1.74,
      { jerseyHex: '#15803d', accentHex: '#f8fafc' },
      this.aiRig.body
    );
    const aiGlbRacket = buildTennisRacket(0x16a34a);
    aiGlbRacket.position.set(0, 0.08, 0.03);
    aiGlbRacket.rotation.set(Math.PI * 0.52, 0, Math.PI);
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

  public exitCourt(): void {
    this.activeCourt = null;
    this.phase = 'idle';
    this.charging = false;
    this.chargePower = 0;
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

  private setupServe(): void {
    if (!this.activeCourt) return;
    const halfLen = this.activeCourt.length * 0.5;
    const serveSide = (this.playerPoints + this.aiPoints) % 2 === 0 ? 1 : -1;
    this.faultCount = 0;
    this.rallyCount = 0;
    this.charging = false;
    this.chargePower = 0;
    this.bouncesSinceHit = 0;
    this.crossedNetSinceHit = false;
    this.isServeBall = true;
    this.clearTrail();

    this.plx = -(halfLen - 0.55);
    this.plz = serveSide * 1.35;
    this.alx = halfLen - 0.7;
    this.alz = -serveSide * 1.45;
    this.aimLx = halfLen * 0.62;
    this.aimLz = -serveSide * 1.8;

    this.ballMesh.visible = true;
    this.ballShadow.visible = true;
    this.bounceMarker.visible = false;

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
      this.aiServeTimer = 0.85;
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
    let speedHoriz = isServe ? 17.5 + power * 9.5 : 13.5 + power * 8.2;
    let spin = 0;
    if (style === 'topspin') {
      spin = 1.35 + power * 1.25; // dips sharply onto court!
    } else if (style === 'slice') {
      speedHoriz *= 0.82;
      spin = -(1.1 + power * 0.65); // floats smoothly & stays low!
    } else if (style === 'lob') {
      speedHoriz = Math.max(9.2, dist * 0.66);
      spin = 0.35;
    }

    const flightT = Math.max(0.45, dist / Math.max(7.0, speedHoriz));
    const effectiveG = TENNIS_GRAVITY + spin * 2.15;
    // Solve vertical velocity to reach ground (y = COURT_FLOOR_Y + BALL_RADIUS) at flightT
    let vy = (COURT_FLOOR_Y + BALL_RADIUS - this.by + 0.5 * effectiveG * flightT * flightT) / flightT;
    if (style === 'lob') {
      vy = Math.max(vy, 8.8);
    }

    // Ensure non-overhit normal shots clear the net unless very weak/late
    if (!isServe && style !== 'lob' && power > 0.2) {
      const tNet = Math.abs(this.blx) / Math.max(1, Math.abs(targetLx - this.blx)) * flightT;
      const yAtNet = this.by + vy * tNet - 0.5 * effectiveG * tNet * tNet;
      if (yAtNet < NET_HEIGHT + 0.24) {
        vy += (NET_HEIGHT + 0.28 - yAtNet) / Math.max(0.15, tNet);
      }
    }

    this.bvx = (targetLx - this.blx) / flightT;
    this.bvz = (targetLz - this.blz) / flightT;
    this.bvy = vy;
    this.ballSpin = spin;
    this.lastHitter = hitter;
    this.bouncesSinceHit = 0;
    this.crossedNetSinceHit = false;
    this.isServeBall = isServe;
    this.phase = 'rally';
    this.audio.playTennisHit(power);
  }

  private awardPoint(winner: 'player' | 'ai', reason: string): void {
    this.phase = 'point_over';
    this.phaseTimer = 1.65;
    this.charging = false;
    this.aimReticle.visible = false;
    this.bounceMarker.visible = false;
    this.audio.playTennisPoint(winner === 'player');

    if (this.difficulty === 'rally') {
      if (this.rallyCount > this.bestRally) {
        this.bestRally = this.rallyCount;
        try {
          localStorage.setItem('revere_tennis_best_rally', String(this.bestRally));
        } catch {
          // ignore
        }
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

    // Check game win (>=4 points & lead by 2)
    let gameWonBy: 'player' | 'ai' | null = null;
    if (this.playerPoints >= 4 && this.playerPoints - this.aiPoints >= 2) {
      this.playerGames++;
      gameWonBy = 'player';
    } else if (this.aiPoints >= 4 && this.aiPoints - this.playerPoints >= 2) {
      this.aiGames++;
      gameWonBy = 'ai';
    }

    if (gameWonBy) {
      this.playerPoints = 0;
      this.aiPoints = 0;
      this.server = this.server === 'player' ? 'ai' : 'player';
      if (this.playerGames >= 6 || this.aiGames >= 6) {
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
      const pLbl = formatTennisPoints(this.playerPoints, this.aiPoints);
      const aLbl = formatTennisPoints(this.aiPoints, this.playerPoints);
      const scoreText =
        this.playerPoints >= 3 && this.aiPoints >= 3 && this.playerPoints === this.aiPoints
          ? 'DEUCE'
          : `${pLbl}-${aLbl}`;
      this.setCallout(`${reason} · ${scoreText}`, winner === 'player' ? '#bef264' : '#fca5a5', 1.6);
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

  public getCameraOverride(): CameraTargetOverride | null {
    if (!this.activeCourt) return null;
    const c = this.activeCourt;
    const halfLen = c.length * 0.5;
    // Broadcast US Open camera perched cleanly behind player's baseline so player & full court stay framed above HUD
    const camLocalX = -(halfLen + 7.8);
    const camLocalZ = this.plz * 0.42;
    const lookLocalX = 1.6;
    const lookLocalZ = this.plz * 0.2;

    this.camOverride.camX = this.localToWorldX(c, camLocalX, camLocalZ);
    this.camOverride.camY = c.y + 6.8;
    this.camOverride.camZ = this.localToWorldZ(c, camLocalX, camLocalZ);
    this.camOverride.lookX = this.localToWorldX(c, lookLocalX, lookLocalZ);
    this.camOverride.lookY = c.y + 0.95;
    this.camOverride.lookZ = this.localToWorldZ(c, lookLocalX, lookLocalZ);
    this.camOverride.fov = 56;
    return this.camOverride;
  }

  public update(dt: number, player: PlayerOnFoot, inputs: OnFootInputs): TennisHudState {
    if (this.calloutTimer > 0) {
      this.calloutTimer = Math.max(0, this.calloutTimer - dt);
      if (this.calloutTimer === 0) this.callout = '';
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
      if (Math.abs(loc.lx) < tc.length * 0.5 + 2.8 && Math.abs(loc.lz) < tc.width * 0.5 + 2.4) {
        found = tc;
        break;
      }
    }

    if (this.lungeTimer > 0) this.lungeTimer = Math.max(0, this.lungeTimer - dt);
    if (this.lungeCooldown > 0) this.lungeCooldown = Math.max(0, this.lungeCooldown - dt);
    if (this.playerServeAnimTimer > 0) this.playerServeAnimTimer = Math.max(0, this.playerServeAnimTimer - dt);

    if (found && found !== this.activeCourt) {
      this.activeCourt = found;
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
      this.setCallout(`🎾 ${found.name} — SPACE SERVE · X SLICE · Q LOB · V LUNGE!`, '#bef264', 3.0);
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

    // 1. Court-relative smooth player footwork (W=net, S=deep, A=left, D=right) + V Diving Lunge!
    const moveFwd = (inputs.forward ? 1 : 0) - (inputs.backward ? 1 : 0);
    const moveSide = (inputs.right ? 1 : 0) - (inputs.left ? 1 : 0);
    const mMag = Math.hypot(moveFwd, moveSide);
    const footSpeed = inputs.sprint ? 8.4 : 6.2;

    const lungePressed = Boolean(inputs.spinMove) && !this.prevLungeInput;
    this.prevLungeInput = Boolean(inputs.spinMove);
    if (lungePressed && this.phase === 'rally' && this.lungeCooldown <= 0) {
      // Explosive diving lunge toward incoming ball (or movement direction)!
      const toBallX = this.blx - this.plx;
      const toBallZ = this.blz - this.plz;
      const dB = Math.hypot(toBallX, toBallZ);
      if (this.bvx < -0.5 && dB > 0.4) {
        this.lungeVx = (toBallX / dB) * 10.2;
        this.lungeVz = (toBallZ / dB) * 10.2;
      } else if (mMag > 0.01) {
        this.lungeVx = (moveFwd / mMag) * 9.5;
        this.lungeVz = (moveSide / mMag) * 9.5;
      } else {
        this.lungeVx = 0;
        this.lungeVz = 8.5;
      }
      this.lungeTimer = 0.28;
      this.lungeCooldown = 0.95;
    }

    if (this.phase === 'serve_ready') {
      // Allow sliding along baseline before serving
      this.plz = THREE.MathUtils.clamp(this.plz + moveSide * 4.5 * dt, -(halfWid - 0.6), halfWid - 0.6);
      this.plx = -(halfLen - 0.45);
      this.blx = this.plx + 0.42;
      this.blz = this.plz - 0.24;
      this.by = 1.12 + (this.charging ? this.chargePower * 1.25 : 0);
    } else if (this.lungeTimer > 0) {
      this.plx = Math.min(-0.65, this.plx + this.lungeVx * dt);
      this.plz = THREE.MathUtils.clamp(this.plz + this.lungeVz * dt, -(halfWid + 1.8), halfWid + 1.8);
    } else if (mMag > 0.01) {
      const moveScale = this.charging ? 0.65 : 1.0;
      this.plx += (moveFwd / mMag) * footSpeed * moveScale * dt;
      this.plz += (moveSide / mMag) * footSpeed * moveScale * dt;
      // Stay cleanly on player's side of the net (allow walking off back/side to exit court naturally!)
      this.plx = Math.min(-0.65, this.plx);
    }

    // Write smooth court-local coordinates back into player world transform
    player.x = this.localToWorldX(c, this.plx, this.plz);
    player.z = this.localToWorldZ(c, this.plx, this.plz);
    player.y = courtY + COURT_FLOOR_Y;
    player.speed = this.lungeTimer > 0 ? 9.5 : mMag > 0.01 ? footSpeed : 0;
    // Always face smoothly across the net (+U = (cosA, sinA))
    player.heading = Math.atan2(c.cosA, -c.sinA);
    player.rig.root.position.set(player.x, player.y, player.z);
    player.rig.root.rotation.y = -player.heading;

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

    let pAnim: HumanAnimClipName = 'idle';
    let pPose: SportsPoseMode = 'tennis_ready';
    let pPhase = 0;
    if (this.lungeTimer > 0) {
      pAnim = 'run';
      pPose = 'tennis_lunge';
    } else if (mMag > 0.01) {
      if (Math.abs(moveSide) > Math.abs(moveFwd) * 1.1) {
        pAnim = moveSide < 0 ? 'def_left' : 'def_right';
      } else {
        pAnim = inputs.sprint ? 'run' : 'jog';
      }
    }
    if (this.playerServeAnimTimer > 0) {
      pPose = 'tennis_serve';
      pPhase = 1 - this.playerServeAnimTimer / 0.36;
    } else if (this.playerSwingTimer > 0) {
      pPose = this.playerSwingSide >= 0 ? 'tennis_forehand' : 'tennis_backhand';
      pPhase = 1 - this.playerSwingTimer / 0.32;
    } else if (this.charging) {
      pPose = 'tennis_charge';
    }
    player.setExternalSportsPose({
      anim: pAnim,
      animSpeed: mMag > 0.01 ? (inputs.sprint ? 1.25 : 1.05) : 0.9,
      sportsPose: pPose,
      posePhase: pPhase,
      posePower: this.chargePower,
    });

    // 2. Dedicated Tennis Shot Selector: Space=Topspin, X=Slice/Drop Shot, Q=Lob, V=Diving Lunge Save!
    const shootPressed = inputs.shoot && !this.prevShoot;
    const shootReleased = !inputs.shoot && this.prevShoot;
    this.prevShoot = inputs.shoot;
    const style: ShotStyle = inputs.special ? 'lob' : inputs.stepBack ? 'slice' : 'topspin';
    this.selectedShotStyle = style;

    if (this.phase === 'serve_ready') {
      this.aimReticle.visible = true;
      this.aimLz = THREE.MathUtils.clamp(this.aimLz + moveSide * 6.5 * dt, -(halfWid - 1.1), halfWid - 1.1);
      this.aimLx = halfLen * 0.54;
      this.aimReticle.position.set(
        this.localToWorldX(c, this.aimLx, this.aimLz),
        courtY + COURT_FLOOR_Y + 0.025,
        this.localToWorldZ(c, this.aimLx, this.aimLz)
      );

      if (shootPressed) {
        this.charging = true;
        this.chargePower = 0;
      }
      if (this.charging) {
        this.chargePower = Math.min(1, this.chargePower + dt * 1.25);
        if (shootReleased || this.chargePower >= 1) {
          const sweet = 1 - Math.abs(this.chargePower - 0.78) * 1.8;
          const power = THREE.MathUtils.clamp(0.45 + sweet * 0.55, 0.3, 1.0);
          const serveSpread = (1 - Math.max(0, sweet)) * 1.1 * (Math.random() - 0.5);
          this.playerSwingTimer = 0.32;
          this.playerServeAnimTimer = 0.36;
          this.playerSwingSide = 1;
          this.by = 2.25;
          if (sweet > 0.78) {
            this.setCallout('⚡ PERFECT POWER SERVE!', '#bef264', 1.1);
          }
          this.launchTennisBall(
            this.aimLx + (this.chargePower > 0.96 ? 2.2 : 0),
            this.aimLz + serveSpread,
            style === 'slice' ? 'slice' : 'topspin',
            power,
            'player',
            true
          );
          this.charging = false;
          this.aimReticle.visible = false;
        }
      }
    } else if (this.phase === 'serve_toss') {
      // AI serves cleanly across to player!
      this.aiServeTimer -= dt;
      this.by = 1.2 + Math.sin(Math.max(0, 1 - this.aiServeTimer / 0.85) * Math.PI) * 1.25;
      if (this.aiServeTimer <= 0) {
        this.aiSwingTimer = 0.34;
        const targetZ = this.plz * 0.55 + (Math.random() - 0.5) * 2.4;
        const targetX = -(halfLen * (this.difficulty === 'pro' ? 0.62 : 0.52));
        this.by = 2.2;
        this.launchTennisBall(
          targetX,
          THREE.MathUtils.clamp(targetZ, -3.5, 3.5),
          'topspin',
          this.difficulty === 'pro' ? 0.82 : 0.58,
          'ai',
          true
        );
      }
    } else if (this.phase === 'rally') {
      // Aim reticle steering on opponent's half while ball comes toward player
      const ballComingToPlayer = this.bvx < -0.5;
      if (shootPressed) {
        this.charging = true;
        this.chargePower = 0.2;
      }
      if (this.charging) {
        this.chargePower = Math.min(1, this.chargePower + dt * 1.15);
        this.aimLz = THREE.MathUtils.clamp(
          this.aimLz + moveSide * 8.5 * dt,
          -(halfWid - 0.85),
          halfWid - 0.85
        );
        this.aimLx = THREE.MathUtils.clamp(
          this.aimLx + moveFwd * 6.5 * dt,
          style === 'slice' ? 2.2 : 3.4,
          halfLen - 0.85
        );
        this.aimReticle.visible = true;
        this.aimReticle.position.set(
          this.localToWorldX(c, this.aimLx, this.aimLz),
          courtY + COURT_FLOOR_Y + 0.025,
          this.localToWorldZ(c, this.aimLx, this.aimLz)
        );
      } else {
        this.aimReticle.visible = false;
      }

      const distToBall = Math.hypot(this.blx - this.plx, this.blz - this.plz);
      const reachRadius = this.lungeTimer > 0 ? 4.15 : 3.15;
      const canStrike =
        ballComingToPlayer &&
        this.blx < 0.2 &&
        distToBall < reachRadius &&
        this.by < 2.85 &&
        this.bouncesSinceHit <= 1;

      const lungeAutoSave = this.lungeTimer > 0 && canStrike;
      if (
        canStrike &&
        (lungeAutoSave ||
          shootReleased ||
          (this.charging && distToBall < 1.35 && this.blx < this.plx + 0.5))
      ) {
        const power = lungeAutoSave
          ? 0.58
          : THREE.MathUtils.clamp(this.chargePower, 0.35, 0.98);
        this.playerSwingSide = this.blz >= this.plz ? 1 : -1;
        this.playerSwingTimer = 0.32;
        this.rallyCount++;
        const shotStyle: ShotStyle = lungeAutoSave ? 'lob' : style;
        const targetZ = this.aimLz;
        const targetX =
          shotStyle === 'lob'
            ? halfLen - 1.35
            : shotStyle === 'slice'
            ? Math.min(this.aimLx, 4.2) // crisp drop-shot slice!
            : this.aimLx;
        if (lungeAutoSave) {
          this.setCallout('🤸 DIVING LUNGE SAVE!', '#38bdf8', 1.25);
        } else if (shotStyle === 'slice') {
          this.setCallout('❄️ DROP SLICE!', '#38bdf8', 0.95);
        } else if (shotStyle === 'lob') {
          this.setCallout('🌈 HIGH LOB!', '#fbbf24', 0.95);
        } else if (power > 0.72 && power < 0.88) {
          this.setCallout('⚡ PERFECT TOPSPIN!', '#bef264', 0.95);
        }
        this.launchTennisBall(targetX, targetZ, shotStyle, power, 'player', false);
        this.charging = false;
        this.chargePower = 0;
        this.aimReticle.visible = false;
      } else if (shootReleased) {
        // Swung early / whiffed -> reset charge cleanly
        this.charging = false;
        this.chargePower = 0;
        this.aimReticle.visible = false;
      }
    } else if (this.phase === 'point_over') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.setupServe();
      }
    }

    // 3. Substepped 3D Tennis Ball Physics + Magnus Spin + Net-Tape + Line Calls
    if (this.phase === 'rally') {
      const substeps = 4;
      const subDt = dt / substeps;
      for (let s = 0; s < substeps; s++) {
        const prevLx = this.blx;
        const effG = TENNIS_GRAVITY + this.ballSpin * 2.15;
        this.bvy -= effG * subDt;
        this.blx += this.bvx * subDt;
        this.by += this.bvy * subDt;
        this.blz += this.bvz * subDt;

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
              this.crossedNetSinceHit = true;
              if (this.isServeBall) {
                this.setCallout('LET — REPLAY SERVE!', '#38bdf8', 1.3);
              } else {
                this.setCallout('NET CORD!', '#fbbf24', 0.9);
              }
            } else {
              this.crossedNetSinceHit = true;
            }
          }
        }

        // Court surface bounce + accurate IN / OUT line calls
        if (this.by <= COURT_FLOOR_Y + BALL_RADIUS) {
          this.by = COURT_FLOOR_Y + BALL_RADIUS;
          this.audio.playTennisBounce();
          this.bouncesSinceHit++;

          // Restitution + topspin forward kick / slice skid!
          this.bvy = Math.abs(this.bvy) * (this.ballSpin < 0 ? 0.64 : 0.74);
          this.bvx *= this.ballSpin > 0 ? 1.04 : 0.92;
          this.bvz *= 0.94;
          this.ballSpin *= 0.55;

          const onCorrectHalf =
            (this.lastHitter === 'player' && this.blx > 0) ||
            (this.lastHitter === 'ai' && this.blx < 0);
          const singlesHalfW = halfWid * 0.82;
          const inBounds =
            onCorrectHalf &&
            Math.abs(this.blx) <= halfLen + 0.14 &&
            Math.abs(this.blz) <= singlesHalfW + 0.25;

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
        targetLz = THREE.MathUtils.clamp(pred.lz, -(halfWid - 0.3), halfWid - 0.3);
      } else {
        targetLx = THREE.MathUtils.clamp(this.blx, 2.2, halfLen + 0.8);
        targetLz = THREE.MathUtils.clamp(this.blz, -(halfWid - 0.3), halfWid - 0.3);
      }
    }

    const aiSpeed = this.difficulty === 'pro' ? 7.4 : this.difficulty === 'casual' ? 5.6 : 6.4;
    const dx = targetLx - this.alx;
    const dz = targetLz - this.alz;
    const d = Math.hypot(dx, dz);
    let moveRate = 0;
    if (d > 0.14) {
      moveRate = Math.min(aiSpeed, d * 5.2);
      this.alx += (dx / d) * moveRate * dt;
      this.alz += (dz / d) * moveRate * dt;
    }

    // AI Return Strike!
    if (this.phase === 'rally' && this.bvx > 0.5 && this.blx > 0.3 && this.bouncesSinceHit <= 1) {
      const distBall = Math.hypot(this.blx - this.alx, this.blz - this.alz);
      const reach = this.difficulty === 'pro' ? 2.55 : this.difficulty === 'rally' ? 2.95 : 2.15;
      if (distBall < reach && this.by < 2.65 && (this.bouncesSinceHit >= 1 || this.blx > this.alx - 0.6)) {
        this.aiSwingTimer = 0.34;
        this.rallyCount++;
        let retX = -(halfLen * 0.62);
        let retZ = 0;
        let retStyle: ShotStyle = 'topspin';
        let retPower = 0.6;

        if (this.difficulty === 'rally') {
          // Friendly hittable rally feed near player's reach
          retX = -(halfLen * (0.58 + Math.random() * 0.2));
          retZ = THREE.MathUtils.clamp(this.plz * 0.4 + (Math.random() - 0.5) * 3.2, -3.2, 3.2);
          retPower = 0.52;
        } else if (this.difficulty === 'casual') {
          retX = -(halfLen * (0.54 + Math.random() * 0.32));
          retZ = (Math.random() > 0.5 ? 1 : -1) * (1.2 + Math.random() * 2.4);
          retStyle = Math.random() < 0.2 ? 'slice' : 'topspin';
          retPower = 0.62 + Math.random() * 0.18;
        } else {
          // Pro: sharp cross-court angles & occasional lobs if player rushes the net!
          const playerAtNet = this.plx > -5.5;
          if (playerAtNet && Math.random() < 0.45) {
            retStyle = 'lob';
            retX = -(halfLen - 1.3);
            retZ = -this.plz * 0.6;
            retPower = 0.72;
          } else {
            retX = -(halfLen * (0.64 + Math.random() * 0.28));
            retZ = (this.plz > 0 ? -1 : 1) * (2.2 + Math.random() * 1.8);
            retStyle = Math.random() < 0.28 ? 'slice' : 'topspin';
            retPower = 0.78 + Math.random() * 0.18;
          }
        }
        this.launchTennisBall(retX, retZ, retStyle, retPower, 'ai', false);
      }
    }

    // Animate realistic downloaded RPM human actor on Tennis AI opponent!
    if (this.aiSwingTimer > 0) {
      this.aiSwingTimer = Math.max(0, this.aiSwingTimer - dt);
    }
    if (this.aiHumanActor.ready) {
      let aiAnim: HumanAnimClipName = 'idle';
      if (moveRate > 0.35) {
        aiAnim = moveRate > 4.8 ? 'jog' : dz < 0 ? 'def_right' : 'def_left';
      }
      const aiPose: SportsPoseMode =
        this.aiSwingTimer > 0 ? 'tennis_forehand' : 'tennis_ready';
      this.aiHumanActor.update({
        dt,
        anim: aiAnim,
        animSpeed: Math.max(0.9, moveRate / 4.0),
        sportsPose: aiPose,
        posePhase: this.aiSwingTimer > 0 ? 1 - this.aiSwingTimer / 0.34 : 0,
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
    return {
      onCourt: Boolean(this.activeCourt),
      courtName: this.activeCourt?.name ?? '',
      neighborhood: this.activeCourt?.neighborhood ?? '',
      difficulty: this.difficulty,
      phase: this.phase,
      playerPointLabel: formatTennisPoints(this.playerPoints, this.aiPoints),
      aiPointLabel: formatTennisPoints(this.aiPoints, this.playerPoints),
      playerGames: this.playerGames,
      aiGames: this.aiGames,
      server: this.server,
      rallyCount: this.rallyCount,
      bestRally: this.bestRally,
      charging: this.charging,
      power: this.chargePower,
      shotStyleLabel: shotLabel,
      callout: this.callout,
      calloutColor: this.calloutColor,
    };
  }
}
