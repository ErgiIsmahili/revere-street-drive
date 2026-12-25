import * as THREE from 'three';
import { vehicleInfo } from '../data/vehicles';
import type { VehicleChoice } from '../net/protocol';
import { CAR_SPECS, DEFAULT_CAR, carPaint } from './carController';
import type { CarModelId } from './carModels';
import type { GameContext } from './context';
import type { LoadedGLB } from './assetManager';
import { type Loan, borrowStandIn, borrowVehicle, realModel } from './friendModels';
import { buildGarageCar, keepGarageCar } from './garageCars';
import { partOf } from './lightModel';
import { NPC_CAR_FLEET, type NpcCarSpec, buildTrafficCarMeshFromAsset, loadNormalizedCarAsset } from './npcVehicleFleet';
import { isPhoneMode } from './phoneMode';
import type { Presence } from './presence';

/** Closer than this to the camera, big screens show the real model instead of its light copy (m). */
const DETAIL = 15;
/** It is made ready from this far, and let go of when it is a good bit further. */
const DETAIL_READY = 45;

/** What a card says somebody drives, with anything unknown taken out. */
export interface Vehicle {
  id: CarModelId;
  paint: number | undefined;
  /** A car taken off the street, which looks like this one of the traffic. */
  street: NpcCarSpec | null;
  /** People it carries, the driver included. */
  seats: number;
  /** Changes when it has to be drawn differently. */
  key: string;
}

export function readVehicle(choice: VehicleChoice): Vehicle {
  const info = vehicleInfo(choice.car);
  const id = info?.id ?? DEFAULT_CAR;
  const street = NPC_CAR_FLEET.find((car) => car.id === choice.street) ?? null;
  // Police cars keep their livery
  const painted = typeof choice.paint === 'number' && choice.paint >= 0 && choice.paint <= 0xffffff && id !== 'cruiser';
  const paint = painted ? Math.floor(choice.paint!) : undefined;
  return { id, paint, street, seats: info?.seats ?? 1, key: `${id} ${street?.id ?? ''} ${paint ?? ''}` };
}

/** The model on screen and what moves in it, as in GarageCarBody. */
export interface Parts {
  root: THREE.Object3D;
  frontPivots: THREE.Object3D[];
  wheels: THREE.Object3D[];
  crank: THREE.Object3D | null;
  pedals: THREE.Object3D[];
  /** Null on cars from the street, whose lamps are part of a picture. */
  tail: THREE.MeshStandardMaterial | null;
  head: THREE.MeshStandardMaterial | null;
  /** Where their light comes from. */
  tailAt: THREE.Vector3[];
  headAt: THREE.Vector3[];
}

/** The middle of a vehicle's lamps, the left one and the right one or a single one, from the road. */
function lampsOf(root: THREE.Object3D, lamp: THREE.Material | null, usual: THREE.Vector3): THREE.Vector3[] {
  const none = (): THREE.Vector4 => new THREE.Vector4(0, 0, 0, 0);
  const [left, right, middle] = [none(), none(), none()];
  const p = new THREE.Vector3();
  root.updateMatrixWorld(true);
  root.traverse((node) => {
    const { material, geometry, matrixWorld } = node as THREE.Mesh;
    if (!lamp || material !== lamp) return;
    const { position } = geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(matrixWorld);
      const sum = p.x < -0.3 ? left : p.x > 0.3 ? right : middle;
      sum.set(sum.x + p.x, sum.y + p.y, sum.z + p.z, sum.w + 1);
    }
  });
  // A band of light all the way across is brightest at its ends
  const found = left.w && right.w ? [left, right] : middle.w ? [middle] : [];
  if (found.length > 0) return found.map(({ x, y, z, w }) => new THREE.Vector3(x / w, y / w, z / w));
  return usual.x === 0 ? [usual] : [usual, new THREE.Vector3(-usual.x, usual.y, usual.z)];
}

/**
 * What a friend's vehicle looks like: first the simple one that the game draws itself, then a light copy of the
 * one in the Garage, and close by on a big screen the one in the Garage.
 */
export class VehicleBody {
  /** Null until the first model is ready. */
  public parts: Parts | null = null;
  /** Up to the roof (m). */
  public height = 1.45;
  private loan: Loan | null = null;
  private standIn: Loan | null = null;
  /** The meshes of the real model on top of those of its light copy. */
  private detail: { meshes: THREE.Object3D[]; letGo: () => void; shown: boolean } | null = null;
  private wantsDetail = false;
  private gone = false;
  /** Settles when nothing is being made ready any more. */
  private busy: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly ctx: GameContext,
    private readonly vehicle: Vehicle,
    private readonly presence: Presence,
    /** Models go in here, tires on y = 0. */
    private readonly into: THREE.Object3D,
    private readonly onSwap: () => void
  ) {}

  private build(model: LoadedGLB): ReturnType<typeof buildGarageCar> {
    return buildGarageCar(model, carPaint(this.vehicle.id, this.vehicle.paint));
  }

  /** Fetches the model. `near`: somebody may be looking, so show the simple one until it is here. */
  public async load(near: boolean): Promise<void> {
    const { id, street } = this.vehicle;
    if (street) {
      const asset = await loadNormalizedCarAsset(street);
      if (asset) {
        const root = buildTrafficCarMeshFromAsset(asset, true).group;
        if (await this.makeReady(root)) this.swapIn({ root, frontPivots: [], wheels: [], crank: null, pedals: [], tail: null, head: null }, asset.height);
        return;
      }
    } else {
      this.loan = borrowVehicle(id, () => this.ctx.car.getModelId());
      let here = false;
      void this.loan.model.then(() => (here = true));
      await Promise.resolve(); // lets one that was here already say so
      if (near && !here) void this.showStandIn(() => here);
      const model = await this.loan.model;
      if (model) return this.show(model, () => false);
    }
    await this.showStandIn(() => false);
  }

  private async showStandIn(late: () => boolean): Promise<void> {
    this.standIn ??= borrowStandIn(this.vehicle.id);
    const model = await this.standIn.model;
    if (model && !late()) await this.show(model, late);
  }

  private async show(model: LoadedGLB, late: () => boolean): Promise<void> {
    const car = this.build(model);
    if (!(await this.makeReady(car.root)) || late()) return;
    this.swapIn({ ...car, tail: this.presence.take(car.tail), head: this.presence.take(car.head) }, model.size.y);
  }

  /** Waits until the graphics chip has it. False when it is not wanted any more by then. */
  private async makeReady(root: THREE.Object3D): Promise<boolean> {
    if (this.gone) return false;
    this.presence.adopt(root);
    const ready = this.ctx.prepare(root);
    this.busy = Promise.all([this.busy, ready]);
    await ready;
    return !this.gone;
  }

  private swapIn(parts: Omit<Parts, 'tailAt' | 'headAt'>, height: number): void {
    this.dropDetail();
    this.parts?.root.removeFromParent();
    const { street } = this.vehicle;
    const { length, width, headY, tailY, isTwoWheeler } = CAR_SPECS[this.vehicle.id].body;
    const [side, end] = [isTwoWheeler ? 0 : width * 0.36, (street?.targetLen ?? length) / 2];
    this.parts = {
      ...parts,
      headAt: lampsOf(parts.root, parts.head, new THREE.Vector3(side, headY, 0.5 - end)),
      tailAt: lampsOf(parts.root, parts.tail, new THREE.Vector3(side, tailY, end - 0.1)),
    };
    this.height = height;
    this.into.add(parts.root);
    this.onSwap();
  }

  /** How far the camera is (m). */
  public seenFrom(distance: number): void {
    if (distance < DETAIL_READY && !this.wantsDetail && this.loan && this.parts && !isPhoneMode()) void this.fetchDetail(this.parts);
    else if (distance > DETAIL_READY * 1.6 && this.wantsDetail) this.dropDetail();
    const { detail } = this;
    if (!detail || distance < DETAIL * (detail.shown ? 1.25 : 1) === detail.shown) return;
    detail.shown = !detail.shown;
    this.eachMesh((mesh) => (mesh.visible = Boolean(mesh.userData.detail) === detail.shown));
  }

  private eachMesh(visit: (mesh: THREE.Object3D) => void): void {
    this.parts?.root.traverse((node) => (node as THREE.Mesh).isMesh && !node.userData.free && visit(node));
  }

  private async fetchDetail(parts: Parts): Promise<void> {
    this.wantsDetail = true;
    const { id } = this.vehicle;
    const real = await realModel(id);
    // Bicycles and motorcycles are light enough to be the real one already
    if (!real || !parts.tail || !parts.head || this.gone || !this.wantsDetail || real.scene.getObjectByName('steer')) return;
    const letGo = keepGarageCar(id);
    const whole = this.build(real);
    const meshes: THREE.Mesh[] = [];
    whole.root.traverse((node) => (node as THREE.Mesh).isMesh && meshes.push(node as THREE.Mesh));
    for (const mesh of meshes) {
      // The same lamps, so that they light up together
      if (mesh.material === whole.tail) mesh.material = parts.tail;
      else if (mesh.material === whole.head) mesh.material = parts.head;
    }
    if (!(await this.makeReady(whole.root)) || !this.wantsDetail || this.parts !== parts) return letGo();
    whole.root.updateMatrixWorld(true);
    for (const mesh of meshes) {
      const part = partOf(mesh, whole.root);
      mesh.matrix.copy(part.matrixWorld).invert().multiply(mesh.matrixWorld);
      mesh.matrixAutoUpdate = false;
      mesh.userData.detail = true;
      mesh.visible = false;
      ((part !== whole.root && parts.root.getObjectByName(part.name)) || parts.root).add(mesh);
    }
    this.detail = { meshes, letGo, shown: false };
    this.presence.adopt(); // they join in whatever it does right now
  }

  private dropDetail(): void {
    this.wantsDetail = false;
    if (!this.detail) return;
    for (const mesh of this.detail.meshes) mesh.removeFromParent();
    this.eachMesh((mesh) => (mesh.visible = true));
    this.detail.letGo();
    this.detail = null;
  }

  /** Frees everything that is not shared. Settles once that has happened. */
  public async dispose(): Promise<void> {
    this.gone = true;
    this.dropDetail();
    await this.busy;
    this.loan?.giveBack();
    this.standIn?.giveBack();
  }
}
