import * as THREE from 'three';
import { CAR_SPECS } from './carController';
import type { LoadedGLB } from './assetManager';
import { type CarModelId, buildCarBody } from './carModels';
import { forgetOldGarageCars, isStandardGarageCar, keepGarageCar, loadGarageCar } from './garageCars';
import { lightCopy } from './lightModel';

/**
 * The models friends' vehicles are made from, laid out like the files in models/garage (see garageCars.ts). Two
 * friends with the same car share one, and it is freed when the last of them is gone.
 */
export interface Loan {
  /** Null when there is no such model, or it cannot be had right now. */
  readonly model: Promise<LoadedGLB | null>;
  giveBack(): void;
}

/** Models with fewer triangles than this are used as they are. */
const LIGHT_ENOUGH = 45_000;
/** How close points in a light copy have to be to become one, against the length of the vehicle. */
const FINE = 1 / 90;

const lent = new Map<string, { users: number; model: Promise<LoadedGLB | null>; free: () => void }>();

function lend(key: string, make: (whenDone: (free: () => void) => void) => Promise<THREE.Group | null>): Loan {
  let entry = lent.get(key);
  if (!entry) {
    let free = (): void => {};
    const model = make((how) => (free = how)).then(
      (scene) => {
        if (!scene) {
          lent.delete(key); // tried again next time
          return null;
        }
        const bounds = new THREE.Box3().setFromObject(scene);
        return { key, scene, animations: [], bounds, size: bounds.getSize(new THREE.Vector3()) };
      },
      () => {
        lent.delete(key);
        return null;
      }
    );
    lent.set(key, (entry = { users: 0, model, free: () => free() }));
  }
  const mine = entry;
  mine.users++;
  let back = false;
  return {
    model: mine.model,
    giveBack: () => {
      if (back) return;
      back = true;
      if (--mine.users > 0) return;
      if (lent.get(key) === mine) lent.delete(key);
      void mine.model.then(() => mine.free());
    },
  };
}

function freeShapes(root: THREE.Object3D): void {
  root.traverse((node) => (node as THREE.Mesh).geometry?.dispose());
}

function triangles(root: THREE.Object3D): number {
  let count = 0;
  root.traverse((node) => {
    const shape = (node as THREE.Mesh).geometry as THREE.BufferGeometry | undefined;
    if (shape) count += (shape.index?.count ?? shape.attributes.position.count) / 3;
  });
  return count;
}

/** The Ferrari came first, and its materials have other names than those of the rest. */
const FERRARI_NAMES: Record<string, string> = {
  Body_Color: 'paint',
  Glass_Gray: 'glass',
  Taillight_Glass: 'tail',
  Projector_Glass: 'head',
  Turn_Signal_LED: 'head',
};

/** The model the Garage has. Null when it has none with parts that move, or it cannot be had right now. */
export async function realModel(id: CarModelId): Promise<LoadedGLB | null> {
  if (isStandardGarageCar(id)) return loadGarageCar(id);
  const real = id === 'ferrari458' ? await loadGarageCar(id) : null;
  if (!real) return null;
  const scene = real.scene.clone(true);
  scene.traverse((node) => {
    const mesh = node as THREE.Mesh;
    const name = mesh.isMesh && FERRARI_NAMES[(mesh.material as THREE.Material).name];
    if (name) mesh.material = new THREE.MeshStandardMaterial({ name });
  });
  return { ...real, scene };
}

/** The vehicle as the Garage has it, light enough to be drawn several times. `driving` is the player's own. */
export function borrowVehicle(id: CarModelId, driving: () => CarModelId): Loan {
  return lend(`real ${id}`, async (whenDone) => {
    const real = await realModel(id);
    if (!real) return null;
    const letGo = keepGarageCar(id);
    if (triangles(real.scene) < LIGHT_ENOUGH) {
      whenDone(letGo);
      return real.scene;
    }
    const copy = await lightCopy(real.scene, Math.max(real.size.x, real.size.z) * FINE);
    letGo();
    forgetOldGarageCars(driving());
    if (id === 'ferrari458') {
      // Its file is a little small, and off the middle (see carController.ts)
      copy.scale.setScalar(1.04);
      copy.position.z = 0.08;
    }
    whenDone(() => freeShapes(copy));
    return copy;
  });
}

/** The simple vehicle the game draws itself, for until the real one is here. */
export function borrowStandIn(id: CarModelId): Loan {
  return lend(`stand-in ${id}`, async (whenDone) => {
    const { body, plate } = CAR_SPECS[id];
    const drawn = new THREE.Group();
    const own = (name: string) => new THREE.MeshStandardMaterial({ name });
    const trim = new THREE.MeshStandardMaterial({ color: 0x15181d, roughness: 0.58, metalness: 0.3 });
    const chrome = new THREE.MeshStandardMaterial({ color: 0xdbe4ee, roughness: 0.16, metalness: 0.94 });
    const built = buildCarBody(drawn, body, { paint: own('paint'), glass: own('glass'), head: own('head'), tail: own('tail'), trim, chrome }, plate);
    for (const { pivot, tire, front } of built.wheels) {
      if (body.isTwoWheeler) {
        tire.name = front ? 'wheel_f' : 'wheel_r';
        if (front) pivot.name = 'steer';
      } else tire.name = `wheel_${front ? 'f' : 'r'}${pivot.position.x < 0 ? 'l' : 'r'}`;
    }
    if (built.pedalCrank) built.pedalCrank.name = 'crank';
    const copy = await lightCopy(drawn, 0);
    freeShapes(drawn);
    whenDone(() => freeShapes(copy));
    return copy;
  });
}
