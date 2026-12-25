import * as THREE from 'three';
import { vehicleInfo } from '../data/vehicles';
import type { VehicleChoice } from '../net/protocol';
import type { Drivetrain } from './bicycle';
import { CAR_SPECS, DEFAULT_CAR, carPaint } from './carController';
import type { CarModelId } from './carModels';
import type { GameContext } from './context';
import type { LoadedGLB } from './assetManager';
import { type Loan, borrowStandIn, borrowVehicle, realModel } from './friendModels';
import { buildGarageCar, garageCarLater, keepGarageCar } from './garageCars';
import { partOf } from './lightModel';
import { NPC_CAR_FLEET, type NpcCarSpec, buildTrafficCarMeshFromAsset, loadNormalizedCarAsset } from './npcVehicleFleet';
import { isPhoneMode } from './phoneMode';
import type { Siren } from './policeCar';
import type { Presence } from './presence';

/** Closer than this to the camera, big screens show the real model instead of its light copy (m). */
const DETAIL = 15;
/** It is made ready from this far, and let go of when it is a good bit further. */
const DETAIL_READY = 45;
/** So many at a time, the nearest ones: they are ten times as heavy. */
const MOST_DETAILED = 2;
const detailed = new Set<VehicleBody>();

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
  // Friends with a newer version of the game may have a car this one does not know
  const { id, seats } = vehicleInfo(choice.car) ?? vehicleInfo(DEFAULT_CAR)!;
  const street = NPC_CAR_FLEET.find((car) => car.id === choice.street) ?? null;
  // Police cars keep their livery
  const painted = typeof choice.paint === 'number' && choice.paint >= 0 && choice.paint <= 0xffffff && id !== 'cruiser';
  const paint = painted ? Math.floor(choice.paint!) : undefined;
  return { id, paint, street, seats, key: `${id} ${street?.id ?? ''} ${paint ?? ''}` };
}

/** The model on screen and what moves and shines in it, as in GarageCarBody. */
export interface Parts extends Drivetrain {
  root: THREE.Object3D;
  frontPivots: THREE.Object3D[];
  wheels: THREE.Object3D[];
  /** Null on cars from the street, whose lamps are part of a picture. */
  tail: THREE.MeshStandardMaterial | null;
  head: THREE.MeshStandardMaterial | null;
  siren: Siren | null;
}

/** Where the light of a vehicle's lamps comes from, measured from the road below its middle. */
export interface Lamps {
  tail: THREE.Vector3[];
  head: THREE.Vector3[];
  siren: Record<keyof Siren, THREE.Vector3> | null;
}

/** The middle of everything made of one material: on the left (-1), on the right (1), or all of it. */
function middleOf(root: THREE.Object3D, material: THREE.Material | null, side: -1 | 0 | 1): THREE.Vector3 | null {
  const sum = new THREE.Vector3();
  const p = new THREE.Vector3();
  let count = 0;
  root.traverse((node) => {
    const mesh = node as THREE.Mesh;
    if (!material || mesh.material !== material) return;
    const { position } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      p.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
      // Some have a band of light all the way across, which is brightest at its ends
      if (side !== 0 && p.x * side < 0.3) continue;
      sum.add(p);
      count++;
    }
  });
  return count > 0 ? sum.divideScalar(count) : null;
}

/** `usual` is where to put the right one when the model does not say. In the middle, there is only one. */
function pairOf(root: THREE.Object3D, lamp: THREE.Material | null, usual: THREE.Vector3): THREE.Vector3[] {
  const [left, right] = [middleOf(root, lamp, -1), middleOf(root, lamp, 1)];
  if (left && right) return [left, right];
  const only = middleOf(root, lamp, 0);
  if (only) return [only];
  return usual.x === 0 ? [usual] : [usual, usual.clone().setX(-usual.x)];
}

/** A car from the street comes in one piece. */
const NOTHING_MOVES = { frontPivots: [], wheels: [], crank: null, pedals: [], cog: null, chain: null, tail: null, head: null, siren: null };

/**
 * What a friend's vehicle looks like: first the simple one that the game draws itself, then a light copy of the
 * one in the Garage, and close by on a big screen the one in the Garage.
 */
export class VehicleBody {
  /** Null until the first model is ready. */
  public parts: Parts | null = null;
  public lamps: Lamps = { tail: [], head: [], siren: null };
  /** Up to the roof (m). */
  public height = 1.45;
  private loan: Loan | null = null;
  private standIn: Loan | null = null;
  /** The meshes of the real model on top of those of its light copy. */
  private detail: { meshes: THREE.Object3D[]; letGo: () => void; shown: boolean } | null = null;
  /** Bicycles and motorcycles are light enough to be the real one already. */
  private readonly hasDetail: boolean;
  /** Counts the times it was asked for, since it may not be wanted any more when it is here. */
  private asked = 0;
  private far = Infinity;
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
  ) {
    this.hasDetail = !isPhoneMode() && !vehicle.street && !CAR_SPECS[vehicle.id].body.isTwoWheeler;
  }

  private build(model: LoadedGLB): ReturnType<typeof buildGarageCar> {
    return buildGarageCar(model, carPaint(this.vehicle.id, this.vehicle.paint));
  }

  /** Fetches the model. `near`: somebody may be looking, so show the simple one until it is here. */
  public async load(near: boolean, again = true): Promise<void> {
    const { id, street } = this.vehicle;
    if (street) {
      const asset = await loadNormalizedCarAsset(street);
      if (asset) {
        const root = buildTrafficCarMeshFromAsset(asset, true).group;
        if (await this.makeReady(root)) this.swapIn({ ...NOTHING_MOVES, root }, asset.height);
        return;
      }
    } else {
      this.loan = borrowVehicle(id, () => this.ctx.car.getModelId());
      let here = false;
      void this.loan.model.then(() => (here = true));
      await Promise.resolve(); // lets one that was here already say so
      if (near && !here) void this.showStandIn(() => here);
      const model = await this.loan.model;
      if (model) {
        await this.show(model, () => false);
        this.dropStandIn();
        return;
      }
    }
    await this.showStandIn(() => false);
    // It could not be had. When it can after all, it takes the place of the simple one
    if (street || !again || !(await garageCarLater(id)) || this.gone) return;
    this.loan?.giveBack();
    await this.load(false, false);
  }

  private async showStandIn(late: () => boolean): Promise<void> {
    this.standIn ??= borrowStandIn(this.vehicle.id);
    const model = await this.standIn.model;
    if (model && !late()) await this.show(model, late);
  }

  private dropStandIn(): void {
    this.standIn?.giveBack();
    this.standIn = null;
  }

  private async show(model: LoadedGLB, late: () => boolean): Promise<void> {
    const car = this.build(model);
    if (!(await this.makeReady(car.root)) || late()) return;
    const { presence } = this;
    const siren = car.siren && { red: presence.take(car.siren.red), blue: presence.take(car.siren.blue) };
    this.swapIn({ ...car, tail: presence.take(car.tail), head: presence.take(car.head), siren }, model.size.y);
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

  private swapIn(parts: Parts, height: number): void {
    this.dropDetail();
    this.parts?.root.removeFromParent();
    this.parts = parts;
    this.height = height;
    this.lamps = this.findLamps(parts);
    this.into.add(parts.root);
    this.onSwap();
  }

  private findLamps({ root, head, tail, siren }: Parts): Lamps {
    const { id, street } = this.vehicle;
    const { length, width, headY, tailY, isTwoWheeler } = CAR_SPECS[id].body;
    const [side, end] = [isTwoWheeler ? 0 : width * 0.36, (street?.targetLen ?? length) / 2];
    root.updateMatrixWorld(true);
    const [red, blue] = [middleOf(root, siren && siren.red, 0), middleOf(root, siren && siren.blue, 0)];
    return {
      head: pairOf(root, head, new THREE.Vector3(side, headY, 0.5 - end)),
      tail: pairOf(root, tail, new THREE.Vector3(side, tailY, end - 0.1)),
      siren: red && blue && { red, blue },
    };
  }

  /** How far the camera is (m). */
  public seenFrom(distance: number): void {
    this.far = distance;
    if (detailed.has(this)) {
      if (distance > DETAIL_READY * 1.6) this.dropDetail();
    } else if (this.hasDetail && this.parts && distance < DETAIL_READY && this.mayDetail()) void this.fetchDetail(this.parts);
    const { detail } = this;
    if (!detail || distance < DETAIL * (detail.shown ? 1.25 : 1) === detail.shown) return;
    detail.shown = !detail.shown;
    this.eachMesh((mesh) => (mesh.visible = Boolean(mesh.userData.detail) === detail.shown));
  }

  /** Takes the place of one that is further away when there are enough already. */
  private mayDetail(): boolean {
    if (detailed.size < MOST_DETAILED) return true;
    const other = [...detailed].reduce((a, b) => (a.far > b.far ? a : b));
    if (other.far < this.far + 5) return false;
    other.dropDetail();
    return true;
  }

  private eachMesh(visit: (mesh: THREE.Object3D) => void): void {
    this.parts?.root.traverse((node) => (node as THREE.Mesh).isMesh && !node.userData.free && visit(node));
  }

  private async fetchDetail(parts: Parts): Promise<void> {
    detailed.add(this);
    const turn = ++this.asked;
    const { id } = this.vehicle;
    const real = await realModel(id);
    if (!real || !parts.tail || !parts.head || turn !== this.asked) return;
    const letGo = keepGarageCar(id);
    const whole = this.build(real);
    const meshes: THREE.Mesh[] = [];
    whole.root.traverse((node) => (node as THREE.Mesh).isMesh && meshes.push(node as THREE.Mesh));
    for (const mesh of meshes) {
      // The same lamps, so that they light up together
      if (mesh.material === whole.tail) mesh.material = parts.tail;
      else if (mesh.material === whole.head) mesh.material = parts.head;
      else if (parts.siren && mesh.material === whole.siren?.red) mesh.material = parts.siren.red;
      else if (parts.siren && mesh.material === whole.siren?.blue) mesh.material = parts.siren.blue;
    }
    if (!(await this.makeReady(whole.root)) || turn !== this.asked) return letGo();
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
    detailed.delete(this);
    this.asked++;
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
    this.dropStandIn();
  }
}
