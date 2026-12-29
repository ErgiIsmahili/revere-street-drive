import * as THREE from 'three';
import { CarCrowd } from './carCrowd';
import { snowHold } from './groundCover';
import { CAR_SHAPES, NPC_CAR_FLEET, type NpcCarSpec, type StreetCarModel, getVehicleContactShadowAssets, isFileProtocol, loadStreetCar, shadeSize, streetCarMaterial } from './npcVehicleFleet';
import { isPhoneMode } from './phoneMode';
import { type InstancedPlacement, type SpatialChunkManager, buildChunkedInstancedMesh, buildChunkedShadows } from './spatialChunks';

/** Up to here cars are drawn in full (m), up to the next a third of that, and beyond it as light shapes. */
const CLOSE = 15;
const CLOSE_ON_PHONES = 9;
const NEAR = 46;
const FAR = 230;
const SQUARE = 60;
/** As in buildChunkedInstancedMesh: how far a square reaches from its middle. */
const REACH = SQUARE * 0.72;
/** How far away parked cars still throw shadows. */
const SHADOWS = 65;

export interface ParkedSpot extends InstancedPlacement {
  kind: number;
  paint: number;
}

interface Square {
  x: number;
  z: number;
  spots: ParkedSpot[];
}

/**
 * All parked cars of the city. Far ones belong to their square of the map, as most things do. Those near the player are
 * picked one by one in each frame, so that only the few next to them are drawn with all their detail.
 */
export class ParkedFleet {
  private readonly squares = new Map<string, Square>();
  private readonly close: (CarCrowd | null)[] = NPC_CAR_FLEET.map(() => null);
  private readonly mid: (CarCrowd | null)[] = NPC_CAR_FLEET.map(() => null);
  private readonly full = isPhoneMode() ? CLOSE_ON_PHONES : CLOSE;
  private readonly group = new THREE.Group();

  constructor(private readonly spots: readonly ParkedSpot[], private readonly parent: THREE.Group, private readonly standIns: THREE.Object3D, private readonly chunks: SpatialChunkManager) {
    this.group.name = 'parked cars';
    if (isFileProtocol || spots.length === 0) return;
    for (const spot of spots) {
      const [i, k] = [Math.floor(spot.x / SQUARE), Math.floor(spot.z / SQUARE)];
      const key = `${i},${k}`;
      let square = this.squares.get(key);
      if (!square) this.squares.set(key, (square = { x: (i + 0.5) * SQUARE, z: (k + 0.5) * SQUARE, spots: [] }));
      square.spots.push(spot);
    }
    // They stand on their shade from the start
    const { geom, mat } = getVehicleContactShadowAssets();
    const shades = spots.map((p): InstancedPlacement => {
      const [sx, sz] = shadeSize(NPC_CAR_FLEET[p.kind]);
      return { ...p, y: p.y + 0.018, sx, sz };
    });
    buildChunkedInstancedMesh(geom, mat, shades, parent, chunks, { chunkSize: 140, maxDist: 160 });
    const kinds = [...new Set(spots.map((p) => p.kind))];
    void Promise.all(NPC_CAR_FLEET.map((spec, kind) => (kinds.includes(kind) || spec === shapeOf(spec) ? loadStreetCar(spec) : null))).then((models) => this.arrived(models));
  }

  private arrived(models: readonly (StreetCarModel | null)[]): void {
    const { spots, chunks, group } = this;
    const other = models.findIndex(Boolean);
    if (other < 0) return;
    // A model that could not be had at all is parked as one of the others, rather than as a shadow on the ground
    for (const spot of spots) if (!models[spot.kind]) spot.kind = other;

    const near = snowHold(streetCarMaterial(), 1); // snow stays on parked cars, but not on the same models driving by
    const most = this.mostNear();
    models.forEach((model, kind) => {
      if (!model || most[kind] === 0) return;
      this.mid[kind] = CarCrowd.make(model.mid, near, most[kind], true, group);
      this.close[kind] = CarCrowd.make(model.close, near, most[kind], true, group);
      for (const { mesh } of [this.mid[kind]!, this.close[kind]!]) mesh.receiveShadow = true;
    });

    const far = snowHold(streetCarMaterial({ lacquer: false }), 1);
    for (const shape of CAR_SHAPES) {
      const model = models.find((m) => m?.far && m.spec.shape === shape) ?? models.find((m) => m?.far);
      if (!model) continue;
      const placed = spots.filter((p) => p.sx && NPC_CAR_FLEET[p.kind].shape === shape).map((p): InstancedPlacement => {
        const spec = NPC_CAR_FLEET[p.kind];
        return { ...p, sx: spec.width / model.spec.width, sy: spec.height / model.spec.height, sz: spec.targetLen / model.spec.targetLen, colorHex: p.paint };
      });
      if (placed.length === 0) continue;
      buildChunkedInstancedMesh(model.far!, far, placed, group, chunks, { chunkSize: SQUARE, minDist: NEAR, maxDist: FAR, useColors: true, castShadow: true, shadowDist: SHADOWS, receiveShadow: true });
      // Nearby the same shapes throw the shadows of the full models, at a fifth of the work
      buildChunkedShadows(model.far!, placed, group, chunks, { chunkSize: SQUARE, maxDist: NEAR });
    }
    this.parent.add(group);
    chunks.discardInstances(this.standIns);
    this.standIns.removeFromParent();
  }

  /** The most cars of each kind that can ever be near at once. */
  private mostNear(): number[] {
    const most = NPC_CAR_FLEET.map(() => 0);
    const steps = Math.ceil((NEAR * 1.5 + 2 * REACH) / SQUARE);
    for (const { x, z } of this.squares.values()) {
      const [i, k] = [Math.floor(x / SQUARE), Math.floor(z / SQUARE)];
      const here = NPC_CAR_FLEET.map(() => 0);
      for (let a = -steps; a <= steps; a++) for (let b = -steps; b <= steps; b++) for (const { kind } of this.squares.get(`${i + a},${k + b}`)?.spots ?? []) here[kind]++;
      here.forEach((n, kind) => (most[kind] = Math.max(most[kind], n)));
    }
    return most;
  }

  private readonly view = new THREE.Frustum();
  private readonly toScreen = new THREE.Matrix4();
  private readonly ball = new THREE.Sphere(new THREE.Vector3(), 3.4);
  private readonly dummy = new THREE.Object3D();
  private readonly paint = new THREE.Color();

  /** Call once the camera is where it will be in this frame. */
  public draw(camera: THREE.Camera): void {
    const { close, mid, view, toScreen, ball, dummy, paint, chunks } = this;
    if (!mid.some(Boolean)) return;
    for (let kind = 0; kind < mid.length; kind++) {
      close[kind]?.begin();
      mid[kind]?.begin();
    }
    view.setFromProjectionMatrix(toScreen.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    dummy.rotation.order = 'YXZ';
    const [x, z] = chunks.getFocus();
    const scale = chunks.getViewScale();
    const reach = NEAR * scale + REACH; // the light shapes begin right where this ends
    const full = this.full * Math.max(0.6, Math.min(1.3, scale));
    const eye = camera.position;
    for (let i = Math.floor((x - reach) / SQUARE); i * SQUARE < x + reach; i++) {
      for (let k = Math.floor((z - reach) / SQUARE); k * SQUARE < z + reach; k++) {
        const square = this.squares.get(`${i},${k}`);
        if (!square || (square.x - x) ** 2 + (square.z - z) ** 2 > reach * reach) continue;
        for (const p of square.spots) {
          if (!p.sx) continue;
          ball.center.set(p.x, p.y + 0.8, p.z);
          if (!view.intersectsSphere(ball)) continue;
          dummy.position.set(p.x, p.y, p.z);
          dummy.rotation.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0);
          dummy.updateMatrix();
          const d = Math.hypot(p.x - eye.x, p.y - eye.y, p.z - eye.z);
          (d < full ? close : mid)[p.kind]?.add(dummy.matrix, paint.setHex(p.paint));
        }
      }
    }
    for (let kind = 0; kind < mid.length; kind++) {
      close[kind]?.end();
      mid[kind]?.end();
    }
  }
}

/** The car whose light shape stands in for this one. */
function shapeOf({ shape }: NpcCarSpec): NpcCarSpec {
  return NPC_CAR_FLEET.find((s) => s.shape === shape)!;
}
