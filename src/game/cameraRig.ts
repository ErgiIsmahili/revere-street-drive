import * as THREE from 'three';
import { getTerrainHeight } from '../data/elevation';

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
}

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
  steerAngle: number;
  isDrifting: boolean;
  isBoosting: boolean;
  override?: CameraTargetOverride | null;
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
  private camRoll = 0;

  constructor(private camera: THREE.PerspectiveCamera, initX: number, initZ: number, initHeading: number) {
    this.snapTo(initX, initZ, initHeading);
  }

  public snapTo(x: number, z: number, heading: number, y?: number): void {
    const fx = Math.sin(heading);
    const fz = -Math.cos(heading);
    const gy = y ?? getTerrainHeight(x, z);
    const camX = x - fx * 6.2;
    const camZ = z - fz * 6.2;
    const lookX = x + fx * 14;
    const lookZ = z + fz * 14;
    const camY = Math.max(gy, getTerrainHeight(camX, camZ)) + 2.2;
    const lookY = gy * 0.55 + getTerrainHeight(lookX, lookZ) * 0.45 + 1.18;
    this.camPos.set(camX, camY, camZ);
    this.camTarget.set(lookX, lookY, lookZ);
    this.camRoll = 0;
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
    const { dt, elapsed, onFoot, onCourt, x, y, z, heading, speed, steerAngle, isDrifting, isBoosting, override } = s;
    const camera = this.camera;
    const fwdX = Math.sin(heading);
    const fwdZ = -Math.cos(heading);
    const rightX = Math.cos(heading);
    const rightZ = Math.sin(heading);
    const absSpeed = Math.abs(speed);
    let targetRoll = 0;
    const portraitFovBoost = camera.aspect < 1 ? Math.min(16, (1 - camera.aspect) * 24) : 0;

    if (override) {
      this.desiredCamPos.set(override.camX, override.camY, override.camZ);
      this.desiredLook.set(override.lookX, override.lookY, override.lookZ);
      if (this.camPos.distanceToSquared(this.desiredCamPos) > 1600) {
        this.camPos.copy(this.desiredCamPos);
        this.camTarget.copy(this.desiredLook);
      } else {
        this.camPos.lerp(this.desiredCamPos, Math.min(1, dt * 6.5));
        this.camTarget.lerp(this.desiredLook, Math.min(1, dt * 9.5));
      }
      const targetFov = override.fov + portraitFovBoost * 0.75;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
    } else if (onFoot) {
      const dist = onCourt ? 5.6 : 4.5;
      const height = onCourt ? 2.85 : 2.35;
      const lookYOff = onCourt ? 2.15 : 1.55;
      const lookAhead = onCourt ? 7.5 : 5.5;
      const camX = x - fwdX * dist;
      const camZ = z - fwdZ * dist;
      const camY = Math.max(y + height, getTerrainHeight(camX, camZ) + 1.15);
      this.desiredCamPos.set(camX, camY, camZ);
      this.desiredLook.set(x + fwdX * lookAhead, y + lookYOff, z + fwdZ * lookAhead);
      if (this.camPos.distanceToSquared(this.desiredCamPos) > 1200) {
        this.camPos.copy(this.desiredCamPos);
        this.camTarget.copy(this.desiredLook);
      } else {
        this.camPos.lerp(this.desiredCamPos, Math.min(1, dt * 8.5));
        this.camTarget.lerp(this.desiredLook, Math.min(1, dt * 11.5));
      }
      const targetFov = (onCourt ? 62 : 58) + portraitFovBoost * 0.85;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
    } else if (this.mode === 'chase') {
      const dist = 6.15 + Math.min(2.15, absSpeed * 0.026);
      const height = 2.18 + Math.min(0.45, absSpeed * 0.006);
      const lookAhead = 13.5 + Math.min(9.0, absSpeed * 0.11);
      const camX = x - fwdX * dist;
      const camZ = z - fwdZ * dist;
      const lookX = x + fwdX * lookAhead;
      const lookZ = z + fwdZ * lookAhead;
      const camY = Math.max(y, getTerrainHeight(camX, camZ)) + height;
      const lookY = y * 0.55 + getTerrainHeight(lookX, lookZ) * 0.45 + 1.18;
      this.desiredCamPos.set(camX, camY, camZ);
      this.desiredLook.set(lookX, lookY, lookZ);
      if (this.camPos.distanceToSquared(this.desiredCamPos) > 1600) {
        this.camPos.copy(this.desiredCamPos);
        this.camTarget.copy(this.desiredLook);
      } else {
        this.camPos.lerp(this.desiredCamPos, Math.min(1, dt * 8.5));
        this.camTarget.lerp(this.desiredLook, Math.min(1, dt * 12.5));
      }
      const targetFov = 60 + portraitFovBoost + Math.min(14, absSpeed * 0.17) + (isBoosting ? 5 : 0);
      if (Math.abs(camera.fov - targetFov) > 0.08) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 5.0);
        camera.updateProjectionMatrix();
      }
      targetRoll = THREE.MathUtils.clamp(
        -steerAngle * Math.min(1, absSpeed / 26) * (isDrifting ? 0.075 : 0.038),
        -0.06,
        0.06
      );
    } else if (this.mode === 'chase_far') {
      const dist = 9.4 + Math.min(2.8, absSpeed * 0.032);
      const height = 3.7 + Math.min(0.7, absSpeed * 0.008);
      const lookAhead = 15.0 + Math.min(10.0, absSpeed * 0.12);
      const camX = x - fwdX * dist;
      const camZ = z - fwdZ * dist;
      const lookX = x + fwdX * lookAhead;
      const lookZ = z + fwdZ * lookAhead;
      const camY = Math.max(y, getTerrainHeight(camX, camZ)) + height;
      const lookY = y * 0.55 + getTerrainHeight(lookX, lookZ) * 0.45 + 1.35;
      this.desiredCamPos.set(camX, camY, camZ);
      this.desiredLook.set(lookX, lookY, lookZ);
      if (this.camPos.distanceToSquared(this.desiredCamPos) > 1800) {
        this.camPos.copy(this.desiredCamPos);
        this.camTarget.copy(this.desiredLook);
      } else {
        this.camPos.lerp(this.desiredCamPos, Math.min(1, dt * 7.5));
        this.camTarget.lerp(this.desiredLook, Math.min(1, dt * 11.5));
      }
      const targetFov = 58 + portraitFovBoost + Math.min(12, absSpeed * 0.14) + (isBoosting ? 4 : 0);
      if (Math.abs(camera.fov - targetFov) > 0.08) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 5.0);
        camera.updateProjectionMatrix();
      }
      targetRoll = THREE.MathUtils.clamp(-steerAngle * Math.min(1, absSpeed / 30) * 0.032, -0.045, 0.045);
    } else if (this.mode === 'bumper') {
      const lookX = x + fwdX * 42;
      const lookZ = z + fwdZ * 42;
      this.desiredCamPos.set(x + fwdX * 2.38, y + 0.68, z + fwdZ * 2.38);
      this.desiredLook.set(lookX, y * 0.45 + getTerrainHeight(lookX, lookZ) * 0.55 + 0.72, lookZ);
      this.camPos.copy(this.desiredCamPos);
      this.camTarget.lerp(this.desiredLook, Math.min(1, dt * 22));
      const targetFov = 72 + portraitFovBoost * 0.6 + Math.min(13, absSpeed * 0.16) + (isBoosting ? 6 : 0);
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
      targetRoll = THREE.MathUtils.clamp(-steerAngle * Math.min(1, absSpeed / 26) * 0.03, -0.04, 0.04);
    } else if (this.mode === 'hood') {
      const lookX = x + fwdX * 38;
      const lookZ = z + fwdZ * 38;
      this.desiredCamPos.set(x + fwdX * 1.12, y + 1.22, z + fwdZ * 1.12);
      this.desiredLook.set(lookX, y * 0.45 + getTerrainHeight(lookX, lookZ) * 0.55 + 1.08, lookZ);
      this.camPos.copy(this.desiredCamPos);
      this.camTarget.lerp(this.desiredLook, Math.min(1, dt * 18));
      const targetFov = 68 + portraitFovBoost * 0.65 + Math.min(12, absSpeed * 0.15) + (isBoosting ? 5 : 0);
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
    } else if (this.mode === 'cockpit') {
      const lookX = x + fwdX * 34 - rightX * 0.18 + rightX * steerAngle * 2.2;
      const lookZ = z + fwdZ * 34 - rightZ * 0.18 + rightZ * steerAngle * 2.2;
      this.desiredCamPos.set(x + fwdX * 0.36 - rightX * 0.34, y + 1.58, z + fwdZ * 0.36 - rightZ * 0.34);
      this.desiredLook.set(
        lookX,
        y * 0.45 + getTerrainHeight(lookX, lookZ) * 0.55 + 1.22,
        lookZ
      );
      this.camPos.copy(this.desiredCamPos);
      this.camTarget.lerp(this.desiredLook, Math.min(1, dt * 20));
      const targetFov = 66 + portraitFovBoost * 0.65 + Math.min(10, absSpeed * 0.12) + (isBoosting ? 4 : 0);
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
      targetRoll = THREE.MathUtils.clamp(-steerAngle * Math.min(1, absSpeed / 28) * 0.025, -0.035, 0.035);
    } else if (this.mode === 'orbit') {
      const orbitAng = heading + Math.PI * 0.78 + elapsed * 0.36;
      const radius = 7.4 + Math.min(2.0, absSpeed * 0.025);
      const camX = x + Math.sin(orbitAng) * radius;
      const camZ = z - Math.cos(orbitAng) * radius;
      this.desiredCamPos.set(
        camX,
        Math.max(y, getTerrainHeight(camX, camZ)) + 2.35 + Math.sin(elapsed * 0.55) * 0.25,
        camZ
      );
      this.desiredLook.set(x + fwdX * 1.4, y + 1.05, z + fwdZ * 1.4);
      if (this.camPos.distanceToSquared(this.desiredCamPos) > 1600) {
        this.camPos.copy(this.desiredCamPos);
        this.camTarget.copy(this.desiredLook);
      } else {
        this.camPos.lerp(this.desiredCamPos, Math.min(1, dt * 7.0));
        this.camTarget.lerp(this.desiredLook, Math.min(1, dt * 11.0));
      }
      const targetFov = 54 + portraitFovBoost * 0.7;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 5);
        camera.updateProjectionMatrix();
      }
    } else {
      this.desiredCamPos.set(x - fwdX * 36, y + 92, z - fwdZ * 36);
      this.desiredLook.set(x + fwdX * 18, y, z + fwdZ * 18);
      this.camPos.lerp(this.desiredCamPos, Math.min(1, dt * 4.5));
      this.camTarget.lerp(this.desiredLook, Math.min(1, dt * 6.5));
      const aerialFov = 54 + portraitFovBoost * 0.5;
      if (Math.abs(camera.fov - aerialFov) > 0.1) {
        camera.fov += (aerialFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
    }

    this.camRoll += (targetRoll - this.camRoll) * Math.min(1, dt * 7);
    camera.position.copy(this.camPos);
    if (!onFoot && !override && this.mode !== 'aerial' && this.mode !== 'orbit') {
      // Subtle road-texture micro-shake when cruising, drifting, or boosting (GTA V feel)
      const cruiseShake = absSpeed > 12 ? Math.min(0.036, (absSpeed - 12) * 0.00058) : 0;
      const driftShake = isDrifting && absSpeed > 8 ? 0.022 : 0;
      const shake = isBoosting ? 0.068 : Math.max(cruiseShake, driftShake);
      if (shake > 0.001) {
        camera.position.x += (Math.sin(elapsed * 43.7) * 0.65 + Math.cos(elapsed * 29.1) * 0.35) * shake;
        camera.position.y += (Math.cos(elapsed * 51.3) * 0.7 + Math.sin(elapsed * 33.4) * 0.3) * shake * 0.75;
      }
    }
    camera.lookAt(this.camTarget);
    if (Math.abs(this.camRoll) > 0.0005) {
      camera.rotateZ(this.camRoll);
    }
  }
}
