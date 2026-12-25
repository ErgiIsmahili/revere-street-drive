import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Point } from '../data/seats';
import { around, takeParts } from './carInterior';

/**
 * The police cruiser: the Camry in uniform. White doors and roof, lettering, a light bar, a push bumper and a
 * spotlight are added to the model once it has loaded.
 */

const v = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

/** The two colors of the light bar, which flash in turn. */
export type Siren = Record<'red' | 'blue', THREE.MeshStandardMaterial>;

/** Flashes the light bar, or leaves it dark. True while the blue side is the bright one. */
export function flashSiren({ red, blue }: Siren, on: boolean, elapsed: number): boolean {
  const turn = Math.floor(elapsed * 11) % 2 === 0;
  blue.emissiveIntensity = on && turn ? 3 : 0.12;
  red.emissiveIntensity = on && !turn ? 3 : 0.12;
  return turn;
}

function lettering(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 64;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#101b33';
  g.font = 'italic 900 62px "Helvetica Neue", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('REVERE POLICE', 256, 35, 500);
  const picture = new THREE.CanvasTexture(canvas);
  picture.colorSpace = THREE.SRGBColorSpace;
  picture.anisotropy = 4;
  return picture;
}

/** A strip of lettering that follows the shape of the doors. `side` is -1 for the left ones. */
function doorSign(doors: THREE.Mesh[], side: number, picture: THREE.Texture): THREE.Mesh {
  const [long, high] = [1.76, 0.2];
  const shape = new THREE.PlaneGeometry(long, high, 32, 4);
  const at = shape.getAttribute('position');
  const ray = new THREE.Raycaster();
  let x = 0.915;
  for (let i = 0; i < at.count; i++) {
    // Read from the front on the left side, and from the back on the right
    const z = 0.12 - at.getX(i) * side;
    const y = 0.665 + at.getY(i);
    ray.set(v(side * 1.5, y, z), v(-side, 0, 0));
    x = ray.intersectObjects(doors, false)[0]?.point.x ?? x * Math.sign(x) * side;
    at.setXYZ(i, x + side * 0.004, y, z);
  }
  shape.computeVertexNormals();
  return new THREE.Mesh(shape, new THREE.MeshStandardMaterial({ name: 'decal', map: picture, transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 }));
}

const bar = (size: Point, at: Point): THREE.BufferGeometry => new THREE.BoxGeometry(...size).translate(...at);
const pill = (long: number, radius: number, flat: number, at: Point): THREE.BufferGeometry =>
  new THREE.CapsuleGeometry(radius, long, 5, 14).rotateZ(Math.PI / 2).scale(1, flat, 1).translate(...at);
const tube = (through: Point[], radius: number, round = false): THREE.BufferGeometry =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(through.map((p) => v(...p)), round, 'catmullrom', 0.35), through.length * 6, radius, 8, round);

const join = (parts: THREE.BufferGeometry[], material: THREE.Material): THREE.Mesh => new THREE.Mesh(mergeGeometries(parts.map((p) => p.toNonIndexed())), material);

function lightBar(): THREE.Mesh[] {
  const [y, z] = [1.468, 0.3];
  const dark = new THREE.MeshStandardMaterial({ name: 'trim', color: 0x14161a, roughness: 0.5, metalness: 0.3 });
  const parts = [pill(0.88, 0.135, 0.17, [0, y, z]), bar([0.13, 0.046, 0.2], [0, y + 0.034, z])];
  for (const side of [-1, 1]) {
    parts.push(bar([0.05, 0.05, 0.16], [side * 0.46, y - 0.035, z]));
    // Seams between the lamps
    for (const x of [0.16, 0.27, 0.38, 0.49]) parts.push(new THREE.CylinderGeometry(0.1165, 0.1165, 0.006, 18).rotateZ(Math.PI / 2).scale(1, 0.31, 1).translate(side * x, y + 0.03, z));
  }
  const lamps = (side: number): THREE.BufferGeometry => pill(0.36, 0.115, 0.3, [side * 0.325, y + 0.03, z]);
  const glass = (name: string, color: number, emissive: number): THREE.Material =>
    new THREE.MeshStandardMaterial({ name, color, emissive, emissiveIntensity: 0.12, roughness: 0.12, metalness: 0.1, toneMapped: false });
  return [
    join(parts, dark),
    new THREE.Mesh(lamps(-1), glass('siren_red', 0x8d1018, 0xff2028)),
    new THREE.Mesh(lamps(1), glass('siren_blue', 0x0f2f94, 0x2f62ff)),
  ];
}

function pushBumper(): THREE.Mesh {
  const steel = new THREE.MeshStandardMaterial({ name: 'steel', color: 0x1a1c20, roughness: 0.42, metalness: 0.7 });
  const parts: THREE.BufferGeometry[] = [];
  for (const y of [0.4, 0.56, 0.72]) parts.push(tube([[-0.29, y, -2.53], [0, y, -2.54], [0.29, y, -2.53]], 0.017));
  for (const side of [-1, 1]) {
    parts.push(bar([0.045, 0.52, 0.075], [side * 0.29, 0.54, -2.515]));
    // Around the headlights
    parts.push(tube([[side * 0.3, 0.7, -2.52], [side * 0.58, 0.7, -2.44], [side * 0.79, 0.68, -2.26], [side * 0.8, 0.52, -2.26], [side * 0.58, 0.47, -2.45], [side * 0.3, 0.45, -2.52]], 0.015));
  }
  return join(parts, steel);
}

function spotlight(): THREE.Mesh {
  const lamp = new THREE.CylinderGeometry(0.056, 0.042, 0.075, 18).rotateX(-Math.PI / 2).translate(-0.815, 1.045, -0.87);
  const arm = tube([[-0.815, 1.03, -0.84], [-0.79, 1.0, -0.82], [-0.75, 0.99, -0.8]], 0.011);
  return join([lamp, arm], new THREE.MeshStandardMaterial({ name: 'chrome', color: 0xdbe4ee, roughness: 0.16, metalness: 0.94 }));
}

export function putInUniform(car: THREE.Object3D): void {
  const white = new THREE.MeshPhysicalMaterial({
    name: 'paint_white', color: 0xf4f6f8, roughness: 0.2, metalness: 0.1, clearcoat: 1, clearcoatRoughness: 0.04, side: THREE.DoubleSide,
  });
  const doors = takeParts(car, 'paint', around([0.85, 0.61, -0.4], [0.83, 0.67, 0.73]));
  const roof = takeParts(car, 'paint', around([0, 1.375, 0.495]));
  for (const part of [...doors, ...roof]) part.material = white;
  car.updateMatrixWorld(true);
  const picture = lettering();
  car.add(doorSign(doors, -1, picture), doorSign(doors, 1, picture), ...lightBar(), pushBumper(), spotlight());
}
