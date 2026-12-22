import * as THREE from 'three';
import { BuiltBasketballCourt, BasketballHoop } from './parksAndCourts';
import { SpatialColliderGrid } from './cityBuilder';
import { DrivingAudio } from './audio';

export interface OnFootInputs {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  sprint: boolean;
  shoot: boolean;
}

export interface BasketballHudState {
  onCourt: boolean;
  courtName: string;
  neighborhood: string;
  holdingBall: boolean;
  charging: boolean;
  shotMeter: number; // 0..1
  greenMin: number;
  greenMax: number;
  isThreeRange: boolean;
  score: number;
  bestScore: number;
  streak: number;
  makes: number;
  attempts: number;
  shootoutActive: boolean;
  shootoutTime: number;
  callout: string;
  calloutColor: string;
  nearCar: boolean;
}

type BallState = 'hidden' | 'held' | 'flight' | 'loose';

interface ShotFlight {
  startPos: THREE.Vector3;
  targetPos: THREE.Vector3;
  apexY: number;
  duration: number;
  elapsed: number;
  willScore: boolean;
  isSwish: boolean;
  points: number;
  hoop: BasketballHoop;
}

function createBasketballTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 128;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d85b18';
  ctx.fillRect(0, 0, W, H);
  // Subtle leather pebble grain
  let s = 4421;
  const rnd = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  for (let i = 0; i < 2400; i++) {
    ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,180,100,0.12)' : 'rgba(90,26,4,0.15)';
    ctx.fillRect(rnd() * W, rnd() * H, 2, 2);
  }
  // Classic black basketball rib seams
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

  // Curved side panel ribs
  ctx.beginPath();
  ctx.ellipse(W * 0.5, H * 0.5, W * 0.22, H * 0.36, 0, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function shortestAngleDiff(from: number, to: number): number {
  let d = (to - from + Math.PI) % (Math.PI * 2);
  if (d < 0) d += Math.PI * 2;
  return d - Math.PI;
}

export class PlayerOnFoot {
  public active = false;
  public x = 0;
  public y = 0.24;
  public z = 0;
  public heading = 0;
  public speed = 0;

  private root = new THREE.Group();
  private body = new THREE.Group();
  private leftLegPivot = new THREE.Group();
  private rightLegPivot = new THREE.Group();
  private leftArmPivot = new THREE.Group();
  private rightArmPivot = new THREE.Group();

  private ballMesh: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private ballState: BallState = 'hidden';
  private ballPos = new THREE.Vector3();
  private ballVel = new THREE.Vector3();
  private shotFlight: ShotFlight | null = null;
  private autoReturnTimer = 0;

  private courts: BuiltBasketballCourt[];
  private getWalkSurfaceY: (x: number, z: number) => number;
  private audio: DrivingAudio;

  public activeCourt: BuiltBasketballCourt | null = null;
  private prevShootInput = false;
  private charging = false;
  private shotMeter = 0;
  private jumpY = 0;
  private jumpVel = 0;
  private stridePhase = 0;
  private dribblePhase = 0;
  private lastDribbleSign = 1;
  private shotPoseTimer = 0;

  // Scoreboard & Shootout state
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
    getWalkSurfaceY: (x: number, z: number) => number,
    audio: DrivingAudio
  ) {
    this.courts = courts;
    this.getWalkSurfaceY = getWalkSurfaceY;
    this.audio = audio;

    try {
      const saved = Number(localStorage.getItem('revere_hoops_best') || '0');
      if (Number.isFinite(saved) && saved > 0) this.bestScore = saved;
    } catch {
      // ignore storage errors
    }

    // Build detailed articulated 3D Revere hooper character (~1.78m tall)
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xdfb088, roughness: 0.72 });
    const jerseyMat = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.65 }); // Revere Patriots Royal Blue!
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.55 });
    const shortsMat = new THREE.MeshStandardMaterial({ color: 0x181f2b, roughness: 0.78 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 });
    const soleMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.65 });
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x1e1612, roughness: 0.85 });

    // Contact shadow
    const shadowGeom = new THREE.CircleGeometry(0.42, 16);
    shadowGeom.rotateX(-Math.PI / 2);
    const shadow = new THREE.Mesh(
      shadowGeom,
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.34, depthWrite: false })
    );
    shadow.position.y = 0.025;
    this.root.add(shadow);

    // Torso (athletic #23 basketball jersey with gold side trim)
    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.175, 0.145, 0.48, 12), jerseyMat);
    torso.position.y = 1.15;
    torso.scale.set(1.12, 1, 0.72);
    torso.castShadow = true;
    this.body.add(torso);

    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.37, 0.07, 0.25), trimMat);
    stripe.position.y = 1.24;
    this.body.add(stripe);

    const shoulders = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.26, 5, 8), jerseyMat);
    shoulders.rotation.z = Math.PI / 2;
    shoulders.position.y = 1.37;
    this.body.add(shoulders);

    const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.092, 0.12, 5, 8), shortsMat);
    pelvis.rotation.z = Math.PI / 2;
    pelvis.position.y = 0.89;
    this.body.add(pelvis);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.048, 0.056, 0.11, 8), skinMat);
    neck.position.y = 1.44;
    this.body.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.112, 14, 12), skinMat);
    head.position.y = 1.58;
    head.scale.set(0.95, 1.04, 0.98);
    head.castShadow = true;
    this.body.add(head);

    const hair = new THREE.Mesh(
      new THREE.SphereGeometry(0.118, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.58),
      hairMat
    );
    hair.position.y = 1.60;
    this.body.add(hair);

    // Athletic headband!
    const band = new THREE.Mesh(new THREE.TorusGeometry(0.106, 0.014, 6, 16), trimMat);
    band.rotation.x = Math.PI / 2;
    band.position.y = 1.615;
    this.body.add(band);

    // Legs
    const makeLeg = (side: -1 | 1): THREE.Group => {
      const pivot = new THREE.Group();
      pivot.position.set(side * 0.105, 0.88, 0);
      const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.24, 5, 8), shortsMat);
      thigh.position.y = -0.20;
      thigh.castShadow = true;
      const calf = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.28, 5, 8), skinMat);
      calf.position.y = -0.54;
      calf.castShadow = true;
      const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.048, 0.12, 4, 8), shoeMat);
      shoe.rotation.x = Math.PI / 2;
      shoe.position.set(0, -0.82, -0.045);
      const accent = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.03, 0.20), soleMat);
      accent.position.set(0, -0.855, -0.045);
      pivot.add(thigh, calf, shoe, accent);
      return pivot;
    };
    this.leftLegPivot = makeLeg(-1);
    this.rightLegPivot = makeLeg(1);
    this.body.add(this.leftLegPivot, this.rightLegPivot);

    // Arms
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
    this.leftArmPivot = makeArm(-1);
    this.rightArmPivot = makeArm(1);
    this.body.add(this.leftArmPivot, this.rightArmPivot);

    this.root.add(this.body);
    this.root.visible = false;
    scene.add(this.root);

    // Live 3D Basketball + soft shadow
    const ballTex = createBasketballTexture();
    this.ballMesh = new THREE.Mesh(
      new THREE.SphereGeometry(0.125, 16, 14),
      new THREE.MeshStandardMaterial({
        map: ballTex,
        roughness: 0.72,
        metalness: 0.05,
      })
    );
    this.ballMesh.castShadow = true;
    this.ballMesh.visible = false;
    scene.add(this.ballMesh);

    const bShadowGeom = new THREE.CircleGeometry(0.16, 12);
    bShadowGeom.rotateX(-Math.PI / 2);
    this.ballShadow = new THREE.Mesh(
      bShadowGeom,
      new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.32, depthWrite: false })
    );
    this.ballShadow.visible = false;
    scene.add(this.ballShadow);
  }

  public exitCar(
    carX: number,
    carZ: number,
    carHeading: number,
    collider: SpatialColliderGrid
  ): void {
    // Spawn cleanly beside the driver's (left) door; fallback to right side if left is against a wall
    const leftX = -Math.cos(carHeading);
    const leftZ = -Math.sin(carHeading);
    let sx = carX + leftX * 2.15;
    let sz = carZ + leftZ * 2.15;
    if (collider.resolveCircle(sx, sz, 0.5).hit) {
      sx = carX - leftX * 2.15;
      sz = carZ - leftZ * 2.15;
    }
    this.active = true;
    this.x = sx;
    this.z = sz;
    this.y = this.getWalkSurfaceY(sx, sz);
    this.heading = carHeading;
    this.speed = 0;
    this.jumpY = 0;
    this.jumpVel = 0;
    this.charging = false;
    this.shotMeter = 0;
    this.prevShootInput = false;
    this.root.visible = true;
    this.root.position.set(this.x, this.y, this.z);
    this.root.rotation.y = -this.heading;
    this.detectCourtAndBall(true);
  }

  public enterCar(): void {
    this.active = false;
    this.charging = false;
    this.shotMeter = 0;
    this.shootoutActive = false;
    this.root.visible = false;
    this.ballMesh.visible = false;
    this.ballShadow.visible = false;
    this.ballState = 'hidden';
    this.shotFlight = null;
    this.activeCourt = null;
  }

  public teleportToCourt(court: BuiltBasketballCourt): void {
    this.active = true;
    this.x = court.x;
    this.z = court.z;
    this.y = 0.11;
    // Face Hoop A cleanly
    const hoop = court.hoops[0];
    this.heading = Math.atan2(hoop.rimPos.x - this.x, -(hoop.rimPos.z - this.z));
    this.speed = 0;
    this.jumpY = 0;
    this.jumpVel = 0;
    this.charging = false;
    this.shotMeter = 0;
    this.root.visible = true;
    this.activeCourt = court;
    this.giveBall();
  }

  public giveBall(): void {
    if (!this.activeCourt) return;
    this.ballState = 'held';
    this.shotFlight = null;
    this.autoReturnTimer = 0;
    this.ballMesh.visible = true;
    this.ballShadow.visible = true;
  }

  public toggleShootout(): boolean {
    if (!this.activeCourt) return false;
    if (this.shootoutActive) {
      this.shootoutActive = false;
      this.setCallout('FREE SHOOTAROUND', '#93c5fd', 1.6);
      return false;
    }
    this.shootoutActive = true;
    this.shootoutTime = 60.0;
    this.score = 0;
    this.streak = 0;
    this.makes = 0;
    this.attempts = 0;
    this.giveBall();
    this.setCallout('60s SHOOTOUT — GO!', '#fbbf24', 2.0);
    return true;
  }

  private setCallout(text: string, color: string, duration = 1.6): void {
    this.callout = text;
    this.calloutColor = color;
    this.calloutTimer = duration;
  }

  private getTargetHoop(court: BuiltBasketballCourt): BasketballHoop {
    const d0 = Math.hypot(this.x - court.hoops[0].rimPos.x, this.z - court.hoops[0].rimPos.z);
    const d1 = Math.hypot(this.x - court.hoops[1].rimPos.x, this.z - court.hoops[1].rimPos.z);
    return d0 <= d1 ? court.hoops[0] : court.hoops[1];
  }

  private isThreePointRange(hoop: BasketballHoop): boolean {
    const dist = Math.hypot(this.x - hoop.rimPos.x, this.z - hoop.rimPos.z);
    return dist >= 6.45;
  }

  private detectCourtAndBall(justEntered: boolean): void {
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
      this.giveBall();
      this.setCallout(`🏀 ${found.name}`, '#fbbf24', 2.4);
    } else if (!found && this.activeCourt) {
      this.activeCourt = null;
      this.charging = false;
      this.shotMeter = 0;
      if (this.shootoutActive) this.shootoutActive = false;
      this.ballState = 'hidden';
      this.ballMesh.visible = false;
      this.ballShadow.visible = false;
      this.shotFlight = null;
    } else if (found && justEntered && this.ballState === 'hidden') {
      this.giveBall();
    }
  }

  private releaseShot(): void {
    if (!this.activeCourt || this.ballState !== 'held') return;
    const hoop = this.getTargetHoop(this.activeCourt);
    const dist = Math.hypot(this.x - hoop.rimPos.x, this.z - hoop.rimPos.z);
    const isThree = dist >= 6.45;
    const points = isThree ? 3 : 2;
    const greenCenter = 0.74;
    const greenHalf = isThree ? 0.072 : 0.095;
    const err = this.shotMeter - greenCenter;
    const absErr = Math.abs(err);

    let willScore = false;
    let isSwish = false;
    if (absErr <= greenHalf) {
      willScore = true;
      isSwish = true;
    } else if (absErr <= greenHalf * 2.1) {
      willScore = Math.random() < 0.68;
      isSwish = false;
    }

    this.attempts++;
    this.jumpVel = 3.4; // Crisp jump-shot elevation!
    this.shotPoseTimer = 0.48;

    const startPos = new THREE.Vector3(
      this.x + Math.sin(this.heading) * 0.35,
      this.y + this.jumpY + 2.02,
      this.z - Math.cos(this.heading) * 0.35
    );
    const targetPos = hoop.rimPos.clone();
    if (!willScore) {
      // Short if early, long off backboard/back-rim if late!
      const shortLong = err < 0 ? 0.29 : -0.26;
      const sideMiss = (Math.random() - 0.5) * 0.32;
      const perpX = -hoop.inwardZ;
      const perpZ = hoop.inwardX;
      targetPos.x += hoop.inwardX * shortLong + perpX * sideMiss;
      targetPos.z += hoop.inwardZ * shortLong + perpZ * sideMiss;
      targetPos.y += 0.05;
    }

    const duration = Math.max(0.55, Math.min(1.22, 0.52 + dist * 0.052));
    const apexY = Math.max(hoop.rimPos.y + 0.85, hoop.rimPos.y + 0.55 + dist * 0.16);

    this.shotFlight = {
      startPos,
      targetPos,
      apexY,
      duration,
      elapsed: 0,
      willScore,
      isSwish,
      points,
      hoop,
    };
    this.ballPos.copy(startPos);
    this.ballState = 'flight';
    this.charging = false;
    this.shotMeter = 0;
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

    // 60-Second Shootout Countdown
    if (this.shootoutActive && this.activeCourt) {
      this.shootoutTime = Math.max(0, this.shootoutTime - dt);
      if (this.shootoutTime === 0) {
        this.shootoutActive = false;
        this.audio.playBuzzer();
        if (this.score > this.bestScore) {
          this.bestScore = this.score;
          try {
            localStorage.setItem('revere_hoops_best', String(this.bestScore));
          } catch {
            // ignore
          }
          this.setCallout(`🏆 NEW RECORD: ${this.score} PTS!`, '#fbbf24', 3.4);
        } else {
          this.setCallout(`FINAL: ${this.score} PTS (${this.makes}/${this.attempts})`, '#38bdf8', 3.2);
        }
      }
    }

    const nearCar = Math.hypot(this.x - carX, this.z - carZ) < 4.5;

    if (!this.active) {
      return this.getHudState(nearCar);
    }

    // 1. Turning & walking movement
    const turnRate = 2.7;
    if (inputs.left) this.heading -= turnRate * dt;
    if (inputs.right) this.heading += turnRate * dt;

    let moveDir = 0;
    if (inputs.forward) moveDir += 1;
    if (inputs.backward) moveDir -= 0.72;

    // Slow down gently while charging a jump shot & auto-face the nearest hoop!
    if (this.charging && this.activeCourt) {
      moveDir *= 0.25;
      const hoop = this.getTargetHoop(this.activeCourt);
      const aimAngle = Math.atan2(hoop.rimPos.x - this.x, -(hoop.rimPos.z - this.z));
      this.heading += shortestAngleDiff(this.heading, aimAngle) * Math.min(1, dt * 11);
    }

    const maxSpeed = inputs.sprint ? 7.8 : 4.9;
    const targetSpeed = moveDir * maxSpeed;
    this.speed += (targetSpeed - this.speed) * Math.min(1, dt * 11);

    const fwdX = Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    this.x += fwdX * this.speed * dt;
    this.z += fwdZ * this.speed * dt;

    // Building & fence collision
    const hit = collider.resolveCircle(this.x, this.z, 0.42);
    if (hit.hit) {
      this.x = hit.x;
      this.z = hit.z;
    }

    // Gentle collision against your own parked car so you walk cleanly around it
    const dCarX = this.x - carX;
    const dCarZ = this.z - carZ;
    const dCar = Math.hypot(dCarX, dCarZ);
    if (dCar < 1.95 && dCar > 0.01) {
      const push = 1.95 - dCar;
      this.x += (dCarX / dCar) * push;
      this.z += (dCarZ / dCar) * push;
    }

    // Surface height (flush on raised 0.24m sidewalks, 0.11m basketball courts, 0.10m roads, 0.05m grass/sand)
    const groundY = this.getWalkSurfaceY(this.x, this.z);
    this.y += (groundY - this.y) * Math.min(1, dt * 14);

    // Jump physics
    if (this.jumpY > 0 || this.jumpVel !== 0) {
      this.jumpY += this.jumpVel * dt;
      this.jumpVel -= 14.5 * dt;
      if (this.jumpY <= 0) {
        this.jumpY = 0;
        this.jumpVel = 0;
      }
    }

    // Detect if player stepped onto or left any of Revere's 13 basketball courts
    this.detectCourtAndBall(false);

    // 2. Shoot / Jump button logic
    const shootJustPressed = inputs.shoot && !this.prevShootInput;
    const shootJustReleased = !inputs.shoot && this.prevShootInput;
    this.prevShootInput = inputs.shoot;

    if (this.activeCourt && this.ballState === 'held') {
      if (shootJustPressed) {
        this.charging = true;
        this.shotMeter = 0;
      }
      if (this.charging) {
        this.shotMeter += dt * 1.12;
        if (shootJustReleased || this.shotMeter >= 1.0) {
          this.shotMeter = Math.min(1.0, this.shotMeter);
          this.releaseShot();
        }
      }
    } else if (shootJustPressed) {
      if (this.activeCourt && this.ballState === 'loose') {
        // Quick pass back to hands if you tap Shoot while chasing a loose ball
        this.giveBall();
      } else if (this.jumpY === 0) {
        // Off-court athletic hop!
        this.jumpVel = 4.6;
      }
    }

    // 3. Update character limb animations (walk/sprint, dribble, jump shot)
    if (this.shotPoseTimer > 0) this.shotPoseTimer = Math.max(0, this.shotPoseTimer - dt);
    const absSpeed = Math.abs(this.speed);
    if (absSpeed > 0.25 && this.jumpY < 0.05) {
      this.stridePhase += dt * (absSpeed * 2.1 + 2.5);
      const amp = Math.min(0.68, absSpeed * 0.095);
      const sw = Math.sin(this.stridePhase) * amp;
      this.leftLegPivot.rotation.x = sw;
      this.rightLegPivot.rotation.x = -sw;
      this.leftArmPivot.rotation.x = -sw * 0.72;
      this.rightArmPivot.rotation.x = this.ballState === 'held' ? 0.45 : sw * 0.72;
      this.body.position.y = Math.abs(Math.cos(this.stridePhase)) * 0.055;
    } else {
      this.leftLegPivot.rotation.x *= 0.82;
      this.rightLegPivot.rotation.x *= 0.82;
      this.leftArmPivot.rotation.x *= 0.82;
      this.rightArmPivot.rotation.x *= 0.82;
      this.body.position.y *= 0.82;
    }

    if (this.charging) {
      // Gather & lift into jump-shot form
      const lift = -Math.min(2.25, 0.9 + this.shotMeter * 1.45);
      this.leftArmPivot.rotation.x = lift;
      this.rightArmPivot.rotation.x = lift;
      this.body.position.y = -0.07 * (1 - this.shotMeter);
    } else if (this.shotPoseTimer > 0) {
      // Follow-through goose-neck wrist hold!
      this.leftArmPivot.rotation.x = -2.2;
      this.rightArmPivot.rotation.x = -2.45;
    }

    this.root.position.set(this.x, this.y + this.jumpY, this.z);
    this.root.rotation.y = -this.heading;

    // 4. Update 3D Basketball Physics & Dribbling
    this.updateBasketball(dt, absSpeed);

    return this.getHudState(nearCar);
  }

  private updateBasketball(dt: number, absSpeed: number): void {
    if (this.ballState === 'hidden') return;

    const courtFloorY = this.activeCourt ? 0.11 : this.y;

    if (this.ballState === 'held') {
      const fwdX = Math.sin(this.heading);
      const fwdZ = -Math.cos(this.heading);
      const rightX = Math.cos(this.heading);
      const rightZ = Math.sin(this.heading);

      if (this.charging) {
        // Hold ball overhead in shooting pocket
        const liftY = this.y + this.jumpY + 1.48 + this.shotMeter * 0.56;
        this.ballPos.set(this.x + fwdX * 0.34, liftY, this.z + fwdZ * 0.34);
      } else {
        // Rhythmic live streetball dribble!
        const rate = absSpeed > 0.3 ? 9.5 : 6.2;
        this.dribblePhase += dt * rate;
        const bounce = Math.abs(Math.sin(this.dribblePhase));
        const sinVal = Math.sin(this.dribblePhase);
        if (this.lastDribbleSign >= 0 && sinVal < 0) {
          this.audio.playDribble();
        }
        this.lastDribbleSign = sinVal;
        const ballH = courtFloorY + 0.125 + bounce * 0.88;
        this.ballPos.set(
          this.x + rightX * 0.36 + fwdX * 0.28,
          ballH,
          this.z + rightZ * 0.36 + fwdZ * 0.28
        );
        this.rightArmPivot.rotation.x = 0.25 + (1 - bounce) * 0.42;
      }
      this.ballMesh.rotation.x += dt * 4.5;
    } else if (this.ballState === 'flight' && this.shotFlight) {
      const sf = this.shotFlight;
      sf.elapsed += dt;
      const u = Math.min(1, sf.elapsed / sf.duration);

      // Smooth parabolic arc passing through startPos -> apexY -> targetPos
      const px = THREE.MathUtils.lerp(sf.startPos.x, sf.targetPos.x, u);
      const pz = THREE.MathUtils.lerp(sf.startPos.z, sf.targetPos.z, u);
      const yLin = THREE.MathUtils.lerp(sf.startPos.y, sf.targetPos.y, u);
      const extraH = Math.max(0.5, sf.apexY - (sf.startPos.y + sf.targetPos.y) * 0.5);
      const py = yLin + 4 * extraH * u * (1 - u);
      this.ballPos.set(px, py, pz);
      this.ballMesh.rotation.x -= dt * 11.5; // Authentic backspin!

      if (u >= 1) {
        // Reached rim!
        if (sf.willScore) {
          sf.hoop.swishTimer = 0.92;
          this.audio.playSwish();
          this.score += sf.points;
          this.makes++;
          this.streak++;
          if (!this.shootoutActive && this.score > this.bestScore) {
            this.bestScore = this.score;
            try {
              localStorage.setItem('revere_hoops_best', String(this.bestScore));
            } catch {
              // ignore
            }
          }
          const tag = sf.isSwish
            ? this.streak >= 3
              ? `🔥 ON FIRE! SWISH +${sf.points}`
              : `SWISH! +${sf.points}`
            : `BANK IN! +${sf.points}`;
          this.setCallout(tag, sf.points === 3 ? '#fbbf24' : '#4ade80', 1.8);
          // Drop cleanly straight through the net!
          this.ballVel.set(sf.hoop.inwardX * 1.1, -2.6, sf.hoop.inwardZ * 1.1);
        } else {
          this.audio.playRimClank();
          this.streak = 0;
          this.setCallout('OFF THE RIM!', '#f87171', 1.25);
          // Realistic rim/backboard carom back toward court
          const spread = (Math.random() - 0.5) * 3.0;
          const perpX = -sf.hoop.inwardZ;
          const perpZ = sf.hoop.inwardX;
          this.ballVel.set(
            sf.hoop.inwardX * (2.8 + Math.random() * 1.8) + perpX * spread,
            2.1 + Math.random() * 1.2,
            sf.hoop.inwardZ * (2.8 + Math.random() * 1.8) + perpZ * spread
          );
        }
        this.shotFlight = null;
        this.ballState = 'loose';
        this.autoReturnTimer = this.shootoutActive ? 0.85 : 3.2;
      }
    } else if (this.ballState === 'loose') {
      this.ballVel.y -= 13.8 * dt;
      this.ballPos.addScaledVector(this.ballVel, dt);
      this.ballMesh.rotation.x += dt * Math.hypot(this.ballVel.x, this.ballVel.z) * 1.6;

      if (this.ballPos.y <= courtFloorY + 0.125) {
        this.ballPos.y = courtFloorY + 0.125;
        if (Math.abs(this.ballVel.y) > 0.85) {
          this.ballVel.y = -this.ballVel.y * 0.68;
          this.ballVel.x *= 0.86;
          this.ballVel.z *= 0.86;
          this.audio.playDribble();
        } else {
          this.ballVel.y = 0;
          this.ballVel.x *= Math.max(0, 1 - dt * 2.2);
          this.ballVel.z *= Math.max(0, 1 - dt * 2.2);
        }
      }

      // Grab live rebound by running near the ball, OR auto-pass back after short delay!
      const distToPlayer = Math.hypot(this.ballPos.x - this.x, this.ballPos.z - this.z);
      this.autoReturnTimer -= dt;
      if (distToPlayer < 1.85 || this.autoReturnTimer <= 0) {
        this.giveBall();
      }
    }

    this.ballMesh.position.copy(this.ballPos);
    const heightAbove = Math.max(0, this.ballPos.y - courtFloorY);
    const shadowScale = Math.max(0.35, 1 - heightAbove * 0.14);
    this.ballShadow.position.set(this.ballPos.x, courtFloorY + 0.015, this.ballPos.z);
    this.ballShadow.scale.set(shadowScale, 1, shadowScale);
  }

  private getHudState(nearCar: boolean): BasketballHudState {
    const hoop = this.activeCourt ? this.getTargetHoop(this.activeCourt) : null;
    const isThreeRange = hoop ? this.isThreePointRange(hoop) : false;
    const greenHalf = isThreeRange ? 0.072 : 0.095;
    return {
      onCourt: Boolean(this.activeCourt),
      courtName: this.activeCourt?.name ?? '',
      neighborhood: this.activeCourt?.neighborhood ?? '',
      holdingBall: this.ballState === 'held',
      charging: this.charging,
      shotMeter: this.shotMeter,
      greenMin: 0.74 - greenHalf,
      greenMax: 0.74 + greenHalf,
      isThreeRange,
      score: this.score,
      bestScore: this.bestScore,
      streak: this.streak,
      makes: this.makes,
      attempts: this.attempts,
      shootoutActive: this.shootoutActive,
      shootoutTime: this.shootoutTime,
      callout: this.callout,
      calloutColor: this.calloutColor,
      nearCar,
    };
  }
}
