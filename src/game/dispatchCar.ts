import * as THREE from 'three';
import { getTerrainPitchRoll } from '../data/elevation';
import type { DispatchSuspect } from './dispatchSuspect';
import {
  buildStreetCar,
  getVehicleContactShadowAssets,
  loadStreetCar,
  NPC_CAR_FLEET,
  type NpcCarSpec,
  shadeSize,
} from './npcVehicleFleet';
import { Sparks } from './sparks';

/** Shield / badge outline on a 24 x 24 grid for Revere PD Dispatch. */
export const BADGE_ICON =
  'M12 2.5L4.8 5.4v5.8c0 4.8 3.1 8.6 7.2 10.3 4.1-1.7 7.2-5.5 7.2-10.3V5.4L12 2.5zM12 7.5l1.1 2.3 2.5.3-1.8 1.8.4 2.5L12 13.2l-2.2 1.2.4-2.5-1.8-1.8 2.5-.3z';

const ROAD_LIFT = 0.16;
const PIN_SCALE = 0.068;

function makeBeaconTexture(busted: boolean): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 160;
  const c = canvas.getContext('2d')!;
  c.beginPath();
  c.arc(64, 58, 50, Math.PI * 0.8, Math.PI * 2.2);
  c.lineTo(64, 150);
  c.closePath();
  c.fillStyle = busted ? '#0d261a' : '#11192a';
  c.fill();
  c.lineWidth = 8;
  c.lineJoin = 'round';
  c.strokeStyle = busted ? '#4ade80' : '#ff3b4e';
  c.stroke();

  if (busted) {
    c.beginPath();
    c.moveTo(41, 58);
    c.lineTo(57, 74);
    c.lineTo(88, 42);
    c.strokeStyle = '#86efac';
    c.lineWidth = 10;
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.stroke();
  } else {
    // Exclamation / pursuit chevron inside pin
    c.fillStyle = '#ff4b5c';
    c.beginPath();
    c.arc(64, 58, 34, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#ffffff';
    c.fillRect(58, 34, 12, 30);
    c.beginPath();
    c.arc(64, 77, 6.5, 0, Math.PI * 2);
    c.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Simple fallback chassis shown for the split second while the street car GLB loads. */
function fallbackCar(spec: NpcCarSpec, paint: number): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color: paint, roughness: 0.35, metalness: 0.4 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x152030, roughness: 0.15, metalness: 0.8 });
  const lower = new THREE.Mesh(new THREE.BoxGeometry(spec.width, spec.height * 0.45, spec.targetLen), bodyMat);
  lower.position.y = spec.height * 0.34;
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(spec.width * 0.84, spec.height * 0.38, spec.targetLen * 0.52), glassMat);
  cabin.position.set(0, spec.height * 0.72, spec.targetLen * 0.04);
  g.add(lower, cabin);
  return g;
}

/**
 * Draws the fleeing suspect car in Revere, complete with spinning wheels, rear brake/hazard lights,
 * contact shadow, overhead pulsing pursuit pin, and PIT impact sparks.
 */
export class DispatchCar {
  private readonly root = new THREE.Group();
  private readonly bodySlot = new THREE.Group();
  private readonly shadow: THREE.Mesh;
  private readonly pin: THREE.Sprite;
  private readonly pinChaseTex: THREE.CanvasTexture;
  private readonly pinBustTex: THREE.CanvasTexture;
  private readonly leftLamp: THREE.Mesh;
  private readonly rightLamp: THREE.Mesh;
  private readonly lampMat: THREE.MeshBasicMaterial;
  private readonly sparks: Sparks;

  private activeKey = '';
  private wheels: THREE.Object3D[] = [];
  private frontPivots: THREE.Object3D[] = [];
  private wheelRoll = 0;
  private wheelRadius = 0.34;
  private showBustedPin = false;
  private loadSeq = 0;
  private disposeBody: (() => void) | null = null;

  constructor(scene: THREE.Scene, camera: THREE.Camera) {
    this.root.rotation.order = 'YXZ';
    this.bodySlot.position.y = ROAD_LIFT;
    this.root.add(this.bodySlot);

    const { geom, mat } = getVehicleContactShadowAssets();
    this.shadow = new THREE.Mesh(geom, mat);
    this.shadow.position.y = ROAD_LIFT + 0.015;
    this.root.add(this.shadow);

    this.lampMat = new THREE.MeshBasicMaterial({ color: 0xff2828, transparent: true, opacity: 0.9, toneMapped: false });
    const lampGeom = new THREE.BoxGeometry(0.28, 0.14, 0.06);
    this.leftLamp = new THREE.Mesh(lampGeom, this.lampMat);
    this.rightLamp = new THREE.Mesh(lampGeom, this.lampMat);
    this.leftLamp.visible = this.rightLamp.visible = false;
    this.root.add(this.leftLamp, this.rightLamp);

    this.pinChaseTex = makeBeaconTexture(false);
    this.pinBustTex = makeBeaconTexture(true);
    this.pin = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: this.pinChaseTex, depthTest: false, depthWrite: false, fog: false, toneMapped: false })
    );
    this.pin.center.set(0.5, 0);
    this.pin.renderOrder = 32;
    this.pin.visible = false;

    this.sparks = new Sparks(scene, camera);
    this.root.visible = false;
    scene.add(this.root, this.pin);
  }

  public throwPitSparks(x: number, y: number, z: number, vx: number, vz: number, force: number): void {
    const count = Math.round(14 + force * 24);
    const nx = Math.cos(this.root.rotation.y);
    const nz = -Math.sin(this.root.rotation.y);
    this.sparks.throw(count, x, y, z, vx, vz, nx, nz, y - 0.55);
  }

  public update(dt: number, elapsed: number, camera: THREE.Camera, suspect: DispatchSuspect | null, carId: string, paint: number): void {
    this.sparks.update(dt);
    if (!suspect) {
      this.hide();
      return;
    }

    const key = `${carId}:${paint}`;
    if (key !== this.activeKey) this.mountModel(carId, paint, key);

    this.root.visible = true;
    this.pin.visible = true;

    const { pitch, roll } = getTerrainPitchRoll(suspect.x, suspect.z, suspect.heading);
    this.root.position.set(suspect.x, suspect.y, suspect.z);
    this.root.rotation.set(pitch, -suspect.heading, roll);

    // Spin & steer street-car wheels
    this.wheelRoll += (suspect.speed * dt) / Math.max(0.2, this.wheelRadius);
    for (const w of this.wheels) w.rotation.x = this.wheelRoll;
    for (const p of this.frontPivots) p.rotation.y = suspect.steer;

    // Brake lights when slowing, flashing amber hazards once busted
    if (suspect.stopped) {
      const blink = Math.floor(elapsed * 3.6) % 2 === 0;
      this.lampMat.color.setHex(0xffa524);
      this.leftLamp.visible = this.rightLamp.visible = blink;
    } else {
      this.lampMat.color.setHex(0xff2028);
      this.leftLamp.visible = this.rightLamp.visible = suspect.braking;
    }

    // Overhead pulsing beacon visible across blocks
    if (suspect.stopped !== this.showBustedPin) {
      this.showBustedPin = suspect.stopped;
      this.pin.material.map = suspect.stopped ? this.pinBustTex : this.pinChaseTex;
      this.pin.material.needsUpdate = true;
    }
    const far = camera.position.distanceTo(this.root.position);
    const pulse = suspect.stopped ? 1 : 1 + Math.sin(elapsed * 8.5) * 0.08;
    const size = Math.max(1.8, far * PIN_SCALE) * pulse;
    this.pin.scale.set(size * 0.8, size, 1);
    const bob = suspect.stopped ? 0 : Math.sin(elapsed * 5.2) * 0.25;
    this.pin.position.set(suspect.x, suspect.y + 2.55 + bob, suspect.z);
  }

  public hide(): void {
    this.root.visible = false;
    this.pin.visible = false;
  }

  private mountModel(carId: string, paint: number, key: string): void {
    this.activeKey = key;
    this.clearBody();
    const spec = NPC_CAR_FLEET.find((c) => c.id === carId) ?? NPC_CAR_FLEET[0];
    this.wheelRadius = spec.wheels[2] || 0.34;

    const [sx, sz] = shadeSize(spec);
    this.shadow.scale.set(sx, 1, sz);

    const [tx, ty, tz] = spec.tail;
    this.leftLamp.position.set(-tx, ty + ROAD_LIFT, tz + 0.03);
    this.rightLamp.position.set(tx, ty + ROAD_LIFT, tz + 0.03);

    // Instant fallback mesh so the suspect is immediately visible
    const standIn = fallbackCar(spec, paint);
    this.bodySlot.add(standIn);
    this.disposeBody = () => {
      standIn.traverse((n) => {
        const m = n as THREE.Mesh;
        if (m.isMesh) {
          m.geometry.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material.dispose();
        }
      });
    };

    const seq = ++this.loadSeq;
    void loadStreetCar(spec).then((loaded) => {
      if (!loaded || seq !== this.loadSeq || this.activeKey !== key) return;
      this.clearBody();
      const built = buildStreetCar(loaded, paint);
      this.bodySlot.add(built.root);
      this.wheels = built.wheels;
      this.frontPivots = built.frontPivots;
      this.disposeBody = () => {
        built.root.traverse((n) => {
          const m = n as THREE.Mesh;
          if (m.isMesh) {
            if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
            else m.material.dispose();
          }
        });
      };
    });
  }

  private clearBody(): void {
    this.disposeBody?.();
    this.disposeBody = null;
    this.bodySlot.clear();
    this.wheels = [];
    this.frontPivots = [];
  }
}
