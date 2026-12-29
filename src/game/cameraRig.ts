import * as THREE from 'three';
import { getHeightNear, getStartHeight } from '../data/elevation';

export type CameraMode =
  | 'chase'
  | 'chase_far'
  | 'bumper'
  | 'hood'
  | 'cockpit'
  | 'orbit'
  | 'aerial';

export const CAMERA_ORDER: CameraMode[] = [
  'chase',
  'chase_far',
  'bumper',
  'hood',
  'cockpit',
  'orbit',
  'aerial',
];

export const CAMERA_META: Record<CameraMode, { badge: string; label: string }> = {
  chase: { badge: 'CHASE', label: 'Chase Near' },
  chase_far: { badge: 'FAR', label: 'Chase Far (Wide)' },
  bumper: { badge: 'BUMPER', label: 'Bumper Cam' },
  hood: { badge: 'HOOD', label: 'Street Hood' },
  cockpit: { badge: 'DRIVER', label: 'Driver View' },
  orbit: { badge: '360°', label: 'Cinematic 360°' },
  aerial: { badge: 'AERIAL', label: 'Aerial Map' },
};

export interface CameraTargetOverride {
  camX: number;
  camY: number;
  camZ: number;
  lookX: number;
  lookY: number;
  lookZ: number;
  fov: number;
  instant?: boolean;
  /** It moves smoothly by itself, so it is followed exactly. */
  steady?: boolean;
}

/** Where the cameras go for a car that is longer or taller than most. In meters, from its middle on the road. */
export interface CarView {
  /** How much further back and higher up the ones behind it are. */
  back: number;
  up: number;
  /** How far ahead the bumper is. */
  nose: number;
  /** How far ahead and how high: over the hood, in front of the windshield. */
  hood: readonly [ahead: number, up: number];
  /** How high the driver's view is: over the front edge of the roof, so that nothing of the car is in the way. */
  eyes: number;
}

/** How far the camera may trail behind its place because of the speed (m). */
const TRAILS = 5.5;

const USUAL: CarView = { back: 0, up: 0, nose: 2.38, hood: [1.12, 1.22], eyes: 1.58 };

export interface CameraRigUpdateInput {
  dt: number;
  elapsed: number;
  onFoot: boolean;
  onCourt: boolean;
  x: number;
  y: number;
  z: number;
  heading: number;
  speed: number;
  vx?: number;
  vz?: number;
  steerAngle: number;
  isDrifting: boolean;
  isBoosting: boolean;
  isTwoWheeler?: boolean;
  isBicycle?: boolean;
  view?: CarView;
  /** How far right of the middle the eyes are in 'cockpit' (m). The driver sits on the left. */
  eyeRight?: number | null;
  impactShake?: number;
  override?: CameraTargetOverride | null;
}

function shortestAngleDelta(from: number, to: number): number {
  let d = (to - from) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/**
 * Self-contained zero-GC camera rig handling all 7 driving angles, on-foot follow,
 * and dynamic sports-court framing (basketball & tennis).
 */
export class CameraRig {
  public mode: CameraMode = 'chase';
  private camPos = new THREE.Vector3();
  private camTarget = new THREE.Vector3();
  private desiredCamPos = new THREE.Vector3();
  private desiredLook = new THREE.Vector3();
  /** On the way over to a camera that is steady by itself: what is left of it. */
  private readonly steadyOff = new THREE.Vector3();
  private readonly steadyLookOff = new THREE.Vector3();
  private wasSteady = false;
  private camRoll = 0;
  /** From 0 to 1 while the boost is on. */
  private surge = 0;
  private jolt = 0;
  private boosted = false;
  private chaseHeading = 0;
  private chaseHeadingInit = false;
  private fov: number;
  /** Has the last word on each picture, after the rig has put the camera where the game wants it. */
  public director: ((camera: THREE.PerspectiveCamera) => void) | null = null;

  constructor(private camera: THREE.PerspectiveCamera, initX: number, initZ: number, initHeading: number) {
    this.fov = camera.fov;
    this.snapTo(initX, initZ, initHeading);
  }

  public snapTo(x: number, z: number, heading: number, y?: number): void {
    const fx = Math.sin(heading);
    const fz = -Math.cos(heading);
    const gy = y ?? getStartHeight(x, z, heading);
    const camX = x - fx * 6.2;
    const camZ = z - fz * 6.2;
    const lookX = x + fx * 14;
    const lookZ = z + fz * 14;
    const camY = Math.max(gy, getHeightNear(camX, camZ, gy)) + 2.2;
    const lookY = gy * 0.55 + getHeightNear(lookX, lookZ, gy) * 0.45 + 1.18;
    this.camPos.set(camX, camY, camZ);
    this.camTarget.set(lookX, lookY, lookZ);
    this.camRoll = 0;
    this.chaseHeading = heading;
    this.chaseHeadingInit = true;
  }

  public setMode(mode: CameraMode): void {
    this.mode = mode;
  }

  public cycleMode(): CameraMode {
    const next = CAMERA_ORDER[(CAMERA_ORDER.indexOf(this.mode) + 1) % CAMERA_ORDER.length];
    this.mode = next;
    return next;
  }

  public update(s: CameraRigUpdateInput): void {
    const {
      dt,
      elapsed,
      onFoot,
      onCourt,
      x,
      y,
      z,
      heading,
      speed,
      vx = 0,
      vz = 0,
      steerAngle,
      isDrifting,
      isBoosting,
      isTwoWheeler = false,
      isBicycle = false,
      view = USUAL,
      eyeRight,
      impactShake = 0,
      override,
    } = s;
    const camera = this.camera;
    // The boost pulls the car away from the camera for a moment, with a jolt when it lights
    if (isBoosting && !this.boosted) this.jolt = 1;
    this.boosted = isBoosting;
    this.jolt *= Math.exp(-5 * dt);
    this.surge += ((isBoosting ? 1 : 0) - this.surge) * (1 - Math.exp(-(isBoosting ? 7 : 2.6) * dt));
    const { surge } = this;
    if (camera.fov !== this.fov) {
      camera.fov = this.fov; // the director had it
      camera.updateProjectionMatrix();
    }
    const fwdX = Math.sin(heading);
    const fwdZ = -Math.cos(heading);
    const rightX = Math.cos(heading);
    const rightZ = Math.sin(heading);
    const absSpeed = Math.abs(speed);
    let targetRoll = 0;
    const portraitFovBoost = camera.aspect < 1 ? Math.min(16, (1 - camera.aspect) * 24) : 0;

    if (!this.chaseHeadingInit) {
      this.chaseHeading = heading;
      this.chaseHeadingInit = true;
    }

    // Blend chase-camera angle slightly toward velocity vector during forward slides (GTA V / Forza drift framing)
    let followTargetHeading = heading;
    const velMag = Math.hypot(vx, vz);
    if (!onFoot && speed > 4.0 && velMag > 4.0) {
      const velHeading = Math.atan2(vx, -vz);
      const slipBlend = isDrifting ? 0.45 : 0.16;
      followTargetHeading = heading + shortestAngleDelta(heading, velHeading) * slipBlend;
    }
    const hDelta = shortestAngleDelta(this.chaseHeading, followTargetHeading);
    if (Math.abs(hDelta) > 1.45) {
      this.chaseHeading = followTargetHeading;
    } else {
      const hK = isDrifting ? 4.2 : 7.2;
      this.chaseHeading += hDelta * (1 - Math.exp(-hK * dt));
    }
    const chaseFx = Math.sin(this.chaseHeading);
    const chaseFz = -Math.cos(this.chaseHeading);

    const expAlpha = (rate: number) => 1 - Math.exp(-rate * dt);

    // It follows softly, so the faster they go the further it falls behind. Past a few meters it keeps up
    const keepUp = (rate: number): void => {
      const behind = Math.min(16, velMag / rate - TRAILS);
      if (behind <= 0) return;
      this.desiredCamPos.x += (vx / velMag) * behind;
      this.desiredCamPos.z += (vz / velMag) * behind;
    };

    const steadyNow = Boolean(override?.steady) && !this.wasSteady;
    this.wasSteady = Boolean(override?.steady);
    if (override) {
      this.desiredCamPos.set(override.camX, override.camY, override.camZ);
      this.desiredLook.set(override.lookX, override.lookY, override.lookZ);
      if (override.instant || this.camPos.distanceToSquared(this.desiredCamPos) > 1600) {
        this.camPos.copy(this.desiredCamPos);
        this.camTarget.copy(this.desiredLook);
        this.steadyOff.set(0, 0, 0);
        this.steadyLookOff.set(0, 0, 0);
      } else if (override.steady) {
        // It moves smoothly by itself, and smoothing it again would leave it behind. Only the way over there is eased
        if (steadyNow) {
          this.steadyOff.subVectors(this.camPos, this.desiredCamPos);
          this.steadyLookOff.subVectors(this.camTarget, this.desiredLook);
        }
        this.steadyOff.multiplyScalar(1 - expAlpha(5));
        this.steadyLookOff.multiplyScalar(1 - expAlpha(6.5));
        this.camPos.addVectors(this.desiredCamPos, this.steadyOff);
        this.camTarget.addVectors(this.desiredLook, this.steadyLookOff);
      } else {
        this.camPos.lerp(this.desiredCamPos, expAlpha(6.5));
        this.camTarget.lerp(this.desiredLook, expAlpha(9.5));
      }
      const targetFov = override.fov + (override.instant ? 0 : portraitFovBoost * 0.75);
      if (override.instant) {
        if (Math.abs(camera.fov - targetFov) > 0.01) {
          camera.fov = targetFov;
          camera.updateProjectionMatrix();
        }
      } else if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * expAlpha(6);
        camera.updateProjectionMatrix();
      }
    } else if (onFoot) {
      const dist = onCourt ? 5.6 : 4.5;
      const height = onCourt ? 2.85 : 2.35;
      const lookYOff = onCourt ? 2.15 : 1.55;
      const lookAhead = onCourt ? 7.5 : 5.5;
      const camX = x - fwdX * dist;
      const camZ = z - fwdZ * dist;
      const camY = Math.max(y + height, getHeightNear(camX, camZ, y) + 1.15);
      this.desiredCamPos.set(camX, camY, camZ);
      this.desiredLook.set(x + fwdX * lookAhead, y + lookYOff, z + fwdZ * lookAhead);
      if (this.camPos.distanceToSquared(this.desiredCamPos) > 1200) {
        this.camPos.copy(this.desiredCamPos);
        this.camTarget.copy(this.desiredLook);
      } else {
        this.camPos.lerp(this.desiredCamPos, expAlpha(8.5));
        this.camTarget.lerp(this.desiredLook, expAlpha(11.5));
      }
      const targetFov = (onCourt ? 62 : 58) + portraitFovBoost * 0.85;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * expAlpha(6);
        camera.updateProjectionMatrix();
      }
    } else if (this.mode === 'chase') {
      const dist = isBicycle
        ? 3.85
        : isTwoWheeler
        ? 4.45 + Math.min(1.3, absSpeed * 0.018)
        : 6.15 + view.back + Math.min(2.15, absSpeed * 0.026);
      const height = isBicycle
        ? 1.62
        : isTwoWheeler
        ? 1.72 + Math.min(0.3, absSpeed * 0.004)
        : 2.18 + view.up + Math.min(0.45, absSpeed * 0.006);
      const lookAhead = (isBicycle ? 10.5 : isTwoWheeler ? 12.5 : 13.5) + Math.min(9.0, absSpeed * 0.11);
      const apexShift = steerAngle * Math.min(3.2, absSpeed * 0.12);
      const camX = x - chaseFx * dist;
      const camZ = z - chaseFz * dist;
      const lookX = x + chaseFx * lookAhead + rightX * apexShift;
      const lookZ = z + chaseFz * lookAhead + rightZ * apexShift;
      const camY = Math.max(y, getHeightNear(camX, camZ, y)) + height;
      const lookY = y * 0.55 + getHeightNear(lookX, lookZ, y) * 0.45 + (isTwoWheeler ? 1.05 : 1.18);
      this.desiredCamPos.set(camX, camY, camZ);
      this.desiredLook.set(lookX, lookY, lookZ);
      if (this.camPos.distanceToSquared(this.desiredCamPos) > 1600) {
        this.camPos.copy(this.desiredCamPos);
        this.camTarget.copy(this.desiredLook);
      } else {
        keepUp(9.5);
        this.camPos.lerp(this.desiredCamPos, expAlpha(9.5));
        this.camTarget.lerp(this.desiredLook, expAlpha(13.5));
      }
      const targetFov = 60 + portraitFovBoost + Math.min(14, absSpeed * 0.17) + surge * 9;
      if (Math.abs(camera.fov - targetFov) > 0.08) {
        camera.fov += (targetFov - camera.fov) * expAlpha(5.5);
        camera.updateProjectionMatrix();
      }
      targetRoll = THREE.MathUtils.clamp(
        steerAngle * (isTwoWheeler ? 0.06 : -0.04) * Math.min(1, absSpeed / 24) * (isDrifting ? 1.65 : 1.0),
        -0.068,
        0.068
      );
    } else if (this.mode === 'chase_far') {
      const dist = isBicycle ? 5.6 : isTwoWheeler ? 6.8 + Math.min(1.8, absSpeed * 0.022) : 9.4 + view.back + Math.min(2.8, absSpeed * 0.032);
      const height = isBicycle ? 2.45 : isTwoWheeler ? 2.75 : 3.7 + view.up + Math.min(0.7, absSpeed * 0.008);
      const lookAhead = 15.0 + Math.min(10.0, absSpeed * 0.12);
      const apexShift = steerAngle * Math.min(2.8, absSpeed * 0.1);
      const camX = x - chaseFx * dist;
      const camZ = z - chaseFz * dist;
      const lookX = x + chaseFx * lookAhead + rightX * apexShift;
      const lookZ = z + chaseFz * lookAhead + rightZ * apexShift;
      const camY = Math.max(y, getHeightNear(camX, camZ, y)) + height;
      const lookY = y * 0.55 + getHeightNear(lookX, lookZ, y) * 0.45 + 1.35;
      this.desiredCamPos.set(camX, camY, camZ);
      this.desiredLook.set(lookX, lookY, lookZ);
      if (this.camPos.distanceToSquared(this.desiredCamPos) > 1800) {
        this.camPos.copy(this.desiredCamPos);
        this.camTarget.copy(this.desiredLook);
      } else {
        keepUp(8);
        this.camPos.lerp(this.desiredCamPos, expAlpha(8.0));
        this.camTarget.lerp(this.desiredLook, expAlpha(12.0));
      }
      const targetFov = 58 + portraitFovBoost + Math.min(12, absSpeed * 0.14) + surge * 8;
      if (Math.abs(camera.fov - targetFov) > 0.08) {
        camera.fov += (targetFov - camera.fov) * expAlpha(5.2);
        camera.updateProjectionMatrix();
      }
      targetRoll = THREE.MathUtils.clamp(
        steerAngle * (isTwoWheeler ? 0.04 : -0.032) * Math.min(1, absSpeed / 28),
        -0.048,
        0.048
      );
    } else if (this.mode === 'bumper') {
      const lookX = x + fwdX * 42;
      const lookZ = z + fwdZ * 42;
      this.desiredCamPos.set(x + fwdX * view.nose, y + 0.68, z + fwdZ * view.nose);
      this.desiredLook.set(lookX, y * 0.45 + getHeightNear(lookX, lookZ, y) * 0.55 + 0.72, lookZ);
      this.camPos.copy(this.desiredCamPos);
      this.camTarget.lerp(this.desiredLook, expAlpha(22));
      const targetFov = 72 + portraitFovBoost * 0.6 + Math.min(13, absSpeed * 0.16) + surge * 9;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * expAlpha(6);
        camera.updateProjectionMatrix();
      }
      targetRoll = THREE.MathUtils.clamp(-steerAngle * Math.min(1, absSpeed / 26) * 0.03, -0.04, 0.04);
    } else if (this.mode === 'hood') {
      const lookX = x + fwdX * 38;
      const lookZ = z + fwdZ * 38;
      const [ahead, up] = view.hood;
      this.desiredCamPos.set(x + fwdX * ahead, y + up, z + fwdZ * ahead);
      this.desiredLook.set(lookX, y * 0.45 + getHeightNear(lookX, lookZ, y) * 0.55 + 1.08, lookZ);
      this.camPos.copy(this.desiredCamPos);
      this.camTarget.lerp(this.desiredLook, expAlpha(18));
      const targetFov = 68 + portraitFovBoost * 0.65 + Math.min(12, absSpeed * 0.15) + surge * 8;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * expAlpha(6);
        camera.updateProjectionMatrix();
      }
    } else if (this.mode === 'cockpit') {
      const side = eyeRight ?? -0.34;
      const lookX = x + fwdX * 34 + rightX * (side * 0.53 + steerAngle * 2.2);
      const lookZ = z + fwdZ * 34 + rightZ * (side * 0.53 + steerAngle * 2.2);
      this.desiredCamPos.set(x + fwdX * 0.36 + rightX * side, y + view.eyes, z + fwdZ * 0.36 + rightZ * side);
      this.desiredLook.set(
        lookX,
        y * 0.45 + getHeightNear(lookX, lookZ, y) * 0.55 + 1.22,
        lookZ
      );
      this.camPos.copy(this.desiredCamPos);
      this.camTarget.lerp(this.desiredLook, expAlpha(20));
      const targetFov = 66 + portraitFovBoost * 0.65 + Math.min(10, absSpeed * 0.12) + surge * 7;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * expAlpha(6);
        camera.updateProjectionMatrix();
      }
      targetRoll = THREE.MathUtils.clamp(-steerAngle * Math.min(1, absSpeed / 28) * 0.025, -0.035, 0.035);
    } else if (this.mode === 'orbit') {
      const orbitAng = heading + Math.PI * 0.78 + elapsed * 0.36;
      const radius = 7.4 + view.back + Math.min(2.0, absSpeed * 0.025);
      const camX = x + Math.sin(orbitAng) * radius;
      const camZ = z - Math.cos(orbitAng) * radius;
      this.desiredCamPos.set(
        camX,
        Math.max(y, getHeightNear(camX, camZ, y)) + 2.35 + Math.sin(elapsed * 0.55) * 0.25,
        camZ
      );
      this.desiredLook.set(x + fwdX * 1.4, y + 1.05, z + fwdZ * 1.4);
      if (this.camPos.distanceToSquared(this.desiredCamPos) > 1600) {
        this.camPos.copy(this.desiredCamPos);
        this.camTarget.copy(this.desiredLook);
      } else {
        keepUp(7);
        this.camPos.lerp(this.desiredCamPos, expAlpha(7.0));
        this.camTarget.lerp(this.desiredLook, expAlpha(11.0));
      }
      const targetFov = 54 + portraitFovBoost * 0.7;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * expAlpha(5);
        camera.updateProjectionMatrix();
      }
    } else {
      this.desiredCamPos.set(x - fwdX * 36, y + 92, z - fwdZ * 36);
      this.desiredLook.set(x + fwdX * 18, y, z + fwdZ * 18);
      this.camPos.lerp(this.desiredCamPos, expAlpha(4.5));
      this.camTarget.lerp(this.desiredLook, expAlpha(6.5));
      const aerialFov = 54 + portraitFovBoost * 0.5;
      if (Math.abs(camera.fov - aerialFov) > 0.1) {
        camera.fov += (aerialFov - camera.fov) * expAlpha(6);
        camera.updateProjectionMatrix();
      }
    }

    this.camRoll += (targetRoll - this.camRoll) * expAlpha(7.5);
    camera.position.copy(this.camPos);
    if (!onFoot && !override && this.mode !== 'aerial' && this.mode !== 'orbit') {
      // Subtle road-texture micro-shake when cruising, drifting, boosting, or scraping walls (GTA V feel)
      const cruiseShake = absSpeed > 12 ? Math.min(0.036, (absSpeed - 12) * 0.00058) : 0;
      const driftShake = isDrifting && absSpeed > 8 ? 0.022 : 0;
      const shake = Math.max(impactShake, isBoosting ? 0.02 + this.jolt * 0.07 : Math.max(cruiseShake, driftShake));
      if (shake > 0.001) {
        camera.position.x += (Math.sin(elapsed * 43.7) * 0.65 + Math.cos(elapsed * 29.1) * 0.35) * shake;
        camera.position.y += (Math.cos(elapsed * 51.3) * 0.7 + Math.sin(elapsed * 33.4) * 0.3) * shake * 0.75;
      }
    }
    camera.lookAt(this.camTarget);
    if (Math.abs(this.camRoll) > 0.0005) {
      camera.rotateZ(this.camRoll);
    }
    this.fov = camera.fov;
    this.director?.(camera);
  }
}
