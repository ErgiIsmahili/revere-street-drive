import * as THREE from 'three';
import { CAR_SEATS, type Point } from '../data/seats';
import { vehicleInfo } from '../data/vehicles';
import { LoadedGLB, assetManager } from './assetManager';
import { type Drivetrain, boldShadow } from './bicycle';
import type { CarModelId } from './carModels';
import { mirrorSky } from './mirrorSky';
import { isPhoneMode } from './phoneMode';
import { type Siren, putInUniform } from './policeCar';
import { STEERING_WHEEL, around, between, cabinLight, freeSteeringWheel, furnish, lineCabin, takeParts, windowGlass } from './carInterior';
import { measureSeats, seatsOf } from './measureCar';

/**
 * The garage's detailed cars. Each is one file that is only downloaded when the player goes for that car,
 * so adding a car costs players nothing until they pick it. The game keeps the last few in memory and
 * lets go of the rest.
 *
 * Files in models/garage are all laid out the same way: real size in meters, nose toward -Z, tires on
 * y = 0, a `body` node and `wheel_fl/fr/rl/rr` nodes, and the materials `paint`, `glass`, `lens`, `tail`
 * and `head`. A new car that follows this needs no code of its own.
 *
 * People are seen through `glass`. Where they sit is listed in src/data/seats.ts, or marked in the model by empty
 * nodes in the middle of each cushion: `seat_0` for the driver, `seat_1` next to them, then the rows behind from
 * left to right. Without either it is worked out from the windows. The rim of the steering wheel is in a node
 * `steering_wheel`, and everything inside the car is made of materials that end in `_int`. A car without any of
 * those is given seats, a dashboard and doors by carInterior.ts. Brake calipers that show behind the spokes are in
 * nodes `caliper_fl/fr/rl/rr`, in the same places as the wheels: they steer with them, but do not roll.
 *
 * Two-wheelers have `wheel_f` and `wheel_r`, with the front one inside a `steer` node together with the fork
 * and the bars. The `steer` node sits on the steering axis, which is its own Y. Bicycles add `crank`, with
 * `pedal_l` and `pedal_r` inside, and `cog`, all turning around X, a `chain` whose shape key moves it on by one
 * link, and a `stand` that turns around X by the angle in its notes. Empty nodes say where a rider touches the
 * vehicle: `seat_0`, `seat_1` for a passenger, `grip_l`, `grip_r` (inside `steer`, X along the bar), and `foot_l`,
 * `foot_r`, which on a bicycle are inside the pedals. Motorcycles have a `stand` as well, and `foot_l1` and
 * `foot_r1` for a passenger.
 */
interface GarageFile {
  key: string;
  url: string;
  /** Size of the download, for the progress bar. */
  bytes: number;
  /** Laid out as described above. The others came first and are set up in carController.ts. */
  standard?: boolean;
  /** A picture the car also needs. */
  picture?: string;
}

const FILES: Partial<Record<CarModelId, GarageFile>> = {
  porsche911: { key: 'garage_porsche', url: './models/garage/porsche.glb', bytes: 1_290_000, standard: true },
  amggt: { key: 'garage_amg', url: './models/garage/amg.glb', bytes: 1_820_000, standard: true },
  mclarenp1: { key: 'garage_mclaren', url: './models/garage/mclaren.glb', bytes: 1_220_000, standard: true },
  aventador: { key: 'garage_lambo', url: './models/garage/lambo.glb', bytes: 2_500_000, standard: true },
  camry: { key: 'garage_camry', url: './models/garage/camry.glb', bytes: 1_330_000, standard: true },
  supra: { key: 'garage_supra', url: './models/garage/supra.glb', bytes: 762_000, standard: true },
  cruiser: { key: 'garage_cruiser', url: './models/garage/camry.glb', bytes: 1_330_000, standard: true },
  chevyvan: { key: 'garage_van', url: './models/garage/van.glb', bytes: 330_000, standard: true },
  bmwx5: { key: 'garage_x5', url: './models/garage/x5.glb', bytes: 740_000, standard: true },
  ferrari458: { key: 'ferrari', url: './models/ferrari.glb', bytes: 1_680_000, picture: './models/ferrari_ao.png' },
  motorcycle: { key: 'garage_motorcycle', url: './models/garage/motorcycle.glb', bytes: 1_010_000, standard: true },
  bicycle: { key: 'garage_bicycle', url: './models/garage/bicycle.glb', bytes: 411_000, standard: true },
  shelbygt500: { key: 'garage_shelby', url: './models/garage/shelby.glb', bytes: 1_030_000, standard: true },
  jaguarftype: { key: 'garage_jaguar', url: './models/garage/jaguar.glb', bytes: 750_000, standard: true },
  yangwangu9: { key: 'garage_yangwang', url: './models/garage/yangwang.glb', bytes: 590_000, standard: true },
};

const CAMRY_PANES: readonly Point[] = [[0, 1.15, -0.73], [0, 1.21, 1.65], [0.72, 1.12, -0.28], [0.71, 1.15, 0.64], [0.7, 1.13, 1.09]];
/** Windows that came as black paint: the middle of each pane, found on the other side of the car as well. */
const PANES: Partial<Record<CarModelId, readonly Point[]>> = {
  camry: CAMRY_PANES,
  cruiser: CAMRY_PANES,
  amggt: [[0, 1.04, -0.22], [0, 1.25, 0.51], [0, 1.13, 1.34], [0.7, 1.05, 0.34], [0.7, 1.05, 0.99]],
  mclarenp1: [[0, 0.9, -0.83], [0.6, 0.87, -0.18]],
};
/** The Ferrari is shown a little larger than its file, and further back. See carController.ts. */
export const FERRARI_SIZE = { scale: 1.04, back: 0.08 };

/** Prepares a car that was just downloaded for people to sit in. Every copy of it is made from the result. */
function fitOut(id: CarModelId, { scene }: LoadedGLB): void {
  if (scene.userData.car) return;
  scene.userData.car = id;
  const glass = new THREE.MeshStandardMaterial({ name: 'glass' });
  for (const pane of takeParts(scene, 'gloss', around(...(PANES[id] ?? [])))) pane.material = glass;
  const without = (parts: THREE.Mesh[]): void => parts.forEach((part) => part.removeFromParent());
  if (id === 'camry' || id === 'cruiser') {
    // A dashboard with the dials on the right, and a shelf behind the seats that is as high as the heads
    without(takeParts(scene, 'matte', between([0.89, -1.07], [1.05, -0.6])));
    for (const material of ['matte', 'paint']) without(takeParts(scene, material, between([0.9, 1.25], [1.15, 1.99])));
    // From behind, the edge of a painted roof hides the driver's face. The Camry can be ordered with this one
    if (id === 'camry') for (const roof of takeParts(scene, 'paint', around([0, 1.38, 0.49]))) roof.material = glass;
  }
  // It has a second ceiling 10 cm below the first, too low for anyone's head
  if (id === 'aventador') without(takeParts(scene, 'matte_int', around([0, 0.89, -0.23])));
  if (id === 'cruiser') putInUniform(scene);
  measureSeats(id, scene, vehicleInfo(id)?.seats ?? 2);
  const car = seatsOf(id);
  if (car?.cabin) scene.add(furnish(car));
  else if (!car || !(CAR_SEATS[id] || scene.getObjectByName(STEERING_WHEEL))) return;
  else if (id === 'ferrari458') {
    const { scale, back } = FERRARI_SIZE;
    const [x, y, z] = car.wheel.at;
    freeSteeringWheel(scene, { ...car.wheel, at: [x / scale, y / scale, (z - back) / scale] });
  } else freeSteeringWheel(scene, car.wheel);
}

/** Cars held in memory, the most recently wanted last. */
const recent: CarModelId[] = [];

/** Downloads a car's model unless it is already here. Null when it cannot be had, for example offline. */
export async function loadGarageCar(id: CarModelId, onProgress?: (part: number) => void): Promise<LoadedGLB | null> {
  const file = FILES[id];
  if (!file) return null;
  const [asset] = await Promise.all([
    assetManager.loadGLB(file.key, file.url, {
      now: true,
      onProgress: onProgress && ((bytes) => onProgress(Math.min(1, bytes / file.bytes))),
    }),
    file.picture ? assetManager.loadTexture(file.picture) : null,
  ]);
  if (asset) {
    fitOut(id, asset);
    const at = recent.indexOf(id);
    if (at >= 0) recent.splice(at, 1);
    recent.push(id);
  }
  return asset;
}

/** For a car that is on the street already and could not be had: keeps trying in the background, for minutes if need be. */
export async function garageCarLater(id: CarModelId): Promise<LoadedGLB | null> {
  const file = FILES[id];
  return file && (await assetManager.loadGLB(file.key, file.url)) ? loadGarageCar(id) : null;
}

/** True for cars that are a file of their own, rather than drawn by the game. */
export function hasGarageFile(id: CarModelId): boolean {
  return FILES[id] !== undefined;
}

/** A car in the standard layout that is ready to show, or null. */
export function readyGarageCar(id: CarModelId): LoadedGLB | null {
  const file = FILES[id];
  const asset = file?.standard ? assetManager.getCached(file.key) : null;
  if (asset) fitOut(id, asset);
  return asset;
}

export function isStandardGarageCar(id: CarModelId): boolean {
  return FILES[id]?.standard === true;
}

/** How many friends' cars are drawn from each model. */
const kept = new Map<CarModelId, number>();

/** Keeps a car in memory while a friend's is drawn from it. Call what it returns when it is not any more. */
export function keepGarageCar(id: CarModelId): () => void {
  kept.set(id, (kept.get(id) ?? 0) + 1);
  return () => {
    const left = kept.get(id)! - 1;
    if (left > 0) kept.set(id, left);
    else kept.delete(id);
  };
}

/** Frees the cars that have not been wanted for longest. Those in use always stay: the one being driven, and the one on show in the Garage. */
export function forgetOldGarageCars(...inUse: CarModelId[]): void {
  const keep = isPhoneMode() ? 1 : 3;
  for (let i = 0; recent.length > keep && i < recent.length; ) {
    const id = recent[i];
    if (inUse.includes(id) || kept.has(id)) {
      i++;
      continue;
    }
    recent.splice(i, 1);
    assetManager.release(FILES[id]!.key);
  }
}

/** The drivetrain is that of bicycles; see bicycle.ts. */
export interface GarageCarBody extends Drivetrain {
  root: THREE.Group;
  frontPivots: THREE.Group[];
  wheels: THREE.Object3D[];
  tail: THREE.MeshStandardMaterial;
  head: THREE.MeshStandardMaterial;
  /** What covers the lamps. */
  lens: THREE.MeshPhysicalMaterial;
  /** The light bar of the police cruiser. See flashSiren(). */
  siren: Siren | null;
}

/** Puts a standard car together: the player's paint, working lights, and wheels that steer and roll. */
export function buildGarageCar(asset: LoadedGLB, paint: THREE.MeshPhysicalMaterial): GarageCarBody {
  const root = assetManager.cloneStatic(asset);
  paint.side = THREE.DoubleSide; // body panels are single sheets
  const cabin = seatsOf(root.userData.car as CarModelId)?.cabin;
  const glass = windowGlass();
  let siren: Siren | null = null;
  const lens = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.04,
    clearcoat: 1.0,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
    envMapIntensity: 2.2,
    side: THREE.DoubleSide,
  });
  const tail = new THREE.MeshStandardMaterial({
    color: 0x7a040c,
    emissive: 0xd90410,
    emissiveIntensity: 0.45,
    roughness: 0.12,
    metalness: 0.12,
    side: THREE.DoubleSide,
  });
  const head = new THREE.MeshStandardMaterial({
    color: 0xfff8e6,
    emissive: 0xfff0cc,
    emissiveIntensity: 0.9,
    roughness: 0.1,
    metalness: 0.1,
    side: THREE.DoubleSide,
  });
  const ours: Record<string, THREE.Material> = { paint, glass, lens, tail, head };
  const crank = root.getObjectByName('crank') ?? null;
  const steer = root.getObjectByName('steer');

  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    const from = mesh.material as THREE.MeshStandardMaterial;
    const name = from.name;
    mesh.receiveShadow = true;
    // Seats, glass and lamps are inside or on the shell, which already throws the car's shadow
    mesh.castShadow = !/_int$|^(glass|lens|tail|head|decal)$/.test(name);
    if (name === 'cabin_int') return;
    if (/_int$/.test(name) && from.isMeshStandardMaterial) cabinLight(from, 1, 1);
    if (cabin && /^paint/.test(name)) lineCabin(name === 'paint' ? paint : (from as THREE.MeshPhysicalMaterial), mesh, root, cabin);
    if (/^siren_/.test(name)) {
      // Each car flashes by itself
      const lamp = (mesh.material = from.clone());
      siren = { ...siren, [name.slice(6)]: lamp } as Siren;
    }
    if (ours[name]) mesh.material = ours[name];
    else if (from.isMeshStandardMaterial) from.envMapIntensity = 1.8;
    if (name === 'paint' && mesh.geometry.hasAttribute('color')) {
      paint.vertexColors = true; // shade that is part of the model
      paint.needsUpdate = true;
    }
    if (steer && name !== 'glass') mirrorSky(mesh.material as THREE.MeshStandardMaterial); // two-wheelers are half metal
    if (crank) mesh.customDepthMaterial = boldShadow();
  });

  const frontPivots: THREE.Group[] = [];
  const wheels: THREE.Object3D[] = [];
  for (const name of ['wheel_fl', 'wheel_fr', 'wheel_rl', 'wheel_rr']) {
    const wheel = root.getObjectByName(name);
    if (!wheel?.parent) continue;
    if (name.startsWith('wheel_f')) {
      const pivot = new THREE.Group();
      pivot.position.copy(wheel.position);
      wheel.parent.add(pivot);
      wheel.position.set(0, 0, 0);
      pivot.add(wheel);
      const caliper = root.getObjectByName(name.replace('wheel', 'caliper'));
      if (caliper) {
        caliper.position.set(0, 0, 0);
        pivot.add(caliper);
      }
      frontPivots.push(pivot);
    }
    wheels.push(wheel);
  }
  if (steer) {
    const turn = new THREE.Group();
    turn.add(...steer.children);
    steer.add(turn);
    frontPivots.push(turn);
  }
  const part = (name: string): THREE.Object3D[] => {
    const found = root.getObjectByName(name);
    return found ? [found] : [];
  };
  wheels.push(...part('wheel_f'), ...part('wheel_r'));
  return {
    root,
    frontPivots,
    wheels,
    crank,
    pedals: [...part('pedal_l'), ...part('pedal_r')],
    cog: root.getObjectByName('cog') ?? null,
    chain: (root.getObjectByName('chain')?.getObjectByProperty('isMesh', true) as THREE.Mesh | undefined) ?? null,
    stand: root.getObjectByName('stand') ?? null,
    tail,
    head,
    lens,
    siren,
  };
}

export { FILES as GARAGE_FILES };
