import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import measured from '../data/streetCars.json';
import { loadModel } from './downloads';
import { addMirroredSky } from './mirrorSky';
import { isLightMode } from './phoneMode';
import { releaseGeometryCpuArraysOnUpload } from './spatialChunks';
import { gameStarted } from './startup';
import { createRadialGradientTexture } from './textures';

/**
 * The cars on the street, driving (trafficFleet.ts) and parked (parkedFleet.ts). Made by scripts/models/street_cars.py:
 * real size in meters, nose toward -Z, tires on y = 0. A car is one mesh in up to three versions, and a corner's `feel`
 * says what it is made of, so that every car of every kind is drawn with one material.
 */

/** Cars far away are one of these. */
export type CarShape = 'sedan' | 'suv' | 'van' | 'pickup';
export const CAR_SHAPES: readonly CarShape[] = ['sedan', 'suv', 'van', 'pickup'];

export interface NpcCarSpec {
  /** Up to the underscore it says what kind of engine it has, see engines.ts. */
  id: string;
  name: string;
  url: string;
  shape: CarShape;
  /** Out of 100 cars, about how many are of this kind. */
  share: number;
  /** What it is painted in, likelier colors more than once. */
  paints: readonly number[];
  /** Without the mirrors. */
  width: number;
  height: number;
  targetLen: number;
  /** Where the front and the rear wheels are along the car, their radius, and how far from the middle of the car they are. */
  wheels: [front: number, rear: number, radius: number, side: number];
  /** The right headlight and the right tail light. */
  head: [x: number, y: number, z: number];
  tail: [x: number, y: number, z: number];
}

const PAINTS: Record<string, number> = { white: 0xf1f2f2, black: 0x121316, gray: 0x5b6067, 'dark gray': 0x303338, silver: 0xb3b8bd, blue: 0x19365f, red: 0x8d1720, green: 0x26392d, tan: 0x9c9180 };
const colors = (...names: string[]): number[] => names.map((name) => PAINTS[name]);
/** Seven in ten new cars are white, black, gray or silver. */
const ANY = colors('white', 'white', 'white', 'white', 'black', 'black', 'black', 'gray', 'gray', 'gray', 'dark gray', 'silver', 'silver', 'silver', 'blue', 'blue', 'red', 'red', 'green', 'tan');

/** What a color is called, as in "the gray Honda CR-V". */
export function paintName(paint: number): string {
  return Object.keys(PAINTS).find((name) => PAINTS[name] === paint) ?? '';
}

type Known = keyof typeof measured;
type Numbers = { size: number[]; wheels: number[]; head: number[]; tail: number[] };

function car(id: Known, name: string, shape: CarShape, share: number, paints: readonly number[] = ANY): NpcCarSpec {
  const { size, wheels, head, tail } = measured[id] as Numbers;
  return {
    id, name, shape, share, paints,
    url: `./models/cars/${id}.glb`,
    width: size[0], height: size[1], targetLen: size[2],
    wheels: wheels as NpcCarSpec['wheels'], head: head as NpcCarSpec['head'], tail: tail as NpcCarSpec['tail'],
  };
}

export const NPC_CAR_FLEET: readonly NpcCarSpec[] = [
  car('sedan_corolla', 'Toyota Corolla', 'sedan', 15),
  car('sedan_camry', 'Toyota Camry', 'sedan', 11),
  car('suv_crv', 'Honda CR-V', 'suv', 14),
  car('suv_tucson', 'Hyundai Tucson', 'suv', 11),
  car('sedan_lincoln', 'Lincoln MKZ', 'sedan', 6),
  car('hatchback_prius', 'Toyota Prius', 'sedan', 6),
  car('pickup_ranger', 'Ford Ranger', 'pickup', 8),
  car('minivan_odyssey', 'Honda Odyssey', 'suv', 6),
  car('suv_modely', 'Tesla Model Y', 'suv', 5, colors('white', 'white', 'white', 'black', 'black', 'gray', 'gray', 'blue', 'red')),
  car('sedan_model3', 'Tesla Model 3', 'sedan', 4, colors('white', 'white', 'white', 'black', 'black', 'gray', 'gray', 'blue', 'red')),
  car('van_promaster', 'Ram ProMaster', 'van', 5, colors('white', 'white', 'white', 'white', 'white', 'white', 'silver', 'gray', 'black')),
  car('suv_x5', 'BMW X5', 'suv', 3, colors('black', 'black', 'black', 'white', 'white', 'dark gray', 'dark gray', 'silver', 'blue')),
  car('suv_q7', 'Audi Q7', 'suv', 3, colors('black', 'black', 'white', 'white', 'dark gray', 'gray', 'silver', 'blue')),
  car('hatchback_mini', 'Mini Countryman', 'sedan', 3, colors('green', 'red', 'blue', 'white', 'silver', 'gray', 'black')),
];

const upTo: number[] = [];
NPC_CAR_FLEET.forEach((spec, i) => upTo.push((upTo[i - 1] ?? 0) + spec.share));

/** Which car of the fleet goes with a number from 0 to 1, by how common they are. */
export function kindOf(look: number): number {
  const at = look * upTo[upTo.length - 1];
  let i = 0;
  while (at >= upTo[i] && i < upTo.length - 1) i++;
  return i;
}

/** The color that goes with a number from 0 to 1. */
export function paintOf(spec: NpcCarSpec, look: number): number {
  return spec.paints[Math.floor(look * spec.paints.length) % spec.paints.length];
}

export interface StreetCarModel {
  spec: NpcCarSpec;
  /** For the few cars right next to the player. */
  close: THREE.BufferGeometry;
  /** For the rest of the street, with a third of the triangles. */
  mid: THREE.BufferGeometry;
  /** For what is further away: one car of each shape has it. */
  far?: THREE.BufferGeometry;
}

let gltfLoader: GLTFLoader | null = null;
export const isFileProtocol = typeof window !== 'undefined' && window.location.protocol === 'file:';
const cache = new Map<string, Promise<StreetCarModel | null>>();

/** Loads a car, once. Null if it cannot be had. */
export function loadStreetCar(spec: NpcCarSpec): Promise<StreetCarModel | null> {
  if (isFileProtocol) return Promise.resolve(null);
  const known = cache.get(spec.id);
  if (known) return known;
  // Simple stand-in cars are on the street until the game is up and these arrive
  const loading = gameStarted
    .then(() => loadModel((gltfLoader ??= new GLTFLoader().setMeshoptDecoder(MeshoptDecoder)), spec.url))
    .then(({ scene }): StreetCarModel | null => {
      scene.updateMatrixWorld(true);
      const level = (name: string): THREE.BufferGeometry | undefined => {
        const mesh = scene.getObjectByName(name) as THREE.Mesh | undefined;
        return mesh && inMeters(mesh);
      };
      const [close, mid, far] = [level('close'), level('mid'), level('far')];
      if (!close || !mid) return null;
      // The closest one is kept in memory too: crashes bend it, see carDamage.ts
      for (const g of [mid, far]) if (g) releaseGeometryCpuArraysOnUpload(g);
      return { spec, close, mid, far };
    })
    .catch(() => null);
  cache.set(spec.id, loading);
  return loading;
}

function inMeters({ geometry, matrixWorld }: THREE.Mesh): THREE.BufferGeometry {
  const from = geometry.getAttribute('position');
  const at = new Float32Array(from.count * 3);
  const p = new THREE.Vector3();
  for (let i = 0; i < from.count; i++) p.fromBufferAttribute(from, i).applyMatrix4(matrixWorld).toArray(at, i * 3);
  const g = new THREE.BufferGeometry().setIndex(geometry.getIndex());
  g.setAttribute('position', new THREE.BufferAttribute(at, 3));
  g.setAttribute('normal', geometry.getAttribute('normal'));
  g.setAttribute('color', geometry.getAttribute('color'));
  g.setAttribute('feel', geometry.getAttribute('_look'));
  g.computeBoundingBox();
  g.computeBoundingSphere();
  return g;
}

export interface CarMotion {
  /** Front and rear axle, height, and how far out: as in NpcCarSpec. */
  wheels: readonly number[];
  /** Each car has its own `moves` and `dent` (see trafficFleet.ts), or all of a material share these moves. */
  moves: 'each' | { value: THREE.Vector3 };
  /** The number of a wheel is in its own attribute, as on the bus: 1 in front, 2 in the back, and 3 if there is one more behind it. */
  marked?: boolean;
  /** How far behind the rear axle that one is. */
  tandem?: number;
}

/**
 * Makes the wheels of a car roll and steer, its nose dip and its body dent, all on the graphics chip. `moves` are how
 * far the wheels have rolled and are steered, and how much the nose dips.
 */
export function addMotion(shader: { vertexShader: string; uniforms: Record<string, THREE.IUniform> }, { wheels, moves, marked, tandem = 0 }: CarMotion): void {
  const each = moves === 'each';
  shader.uniforms.wheels = { value: new THREE.Vector4(...(wheels as [number, number, number, number])) };
  if (!each) shader.uniforms.moves = moves;
  if (marked) shader.uniforms.tandem = { value: tandem };
  shader.vertexShader = shader.vertexShader
    .replace(
      '#include <common>',
      `#include <common>
      ${marked ? 'attribute float wheel;\nuniform float tandem;' : ''}
      ${each ? 'attribute vec3 moves;\nattribute vec4 dent;' : 'uniform vec3 moves;\nconst vec4 dent = vec4( 0.0 );'}
      uniform vec4 wheels;`
    )
    .replace(
      '#include <beginnormal_vertex>',
      `#include <beginnormal_vertex>
      ${marked ? '' : 'float wheel = floor( feel.w * 2.0 + 0.5 );'}
      mat3 rolled = mat3( 1.0 );
      vec3 hub = vec3( sign( position.x ) * wheels.w, wheels.z, wheel < 1.5 ? wheels.x : wheels.y${marked ? ' + max( 0.0, wheel - 2.0 ) * tandem' : ''} );
      if ( wheel > 0.5 ) {
        float c = cos( moves.x ), s = sin( moves.x );
        rolled = mat3( 1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c );
        if ( wheel < 1.5 ) {
          c = cos( moves.y ), s = sin( moves.y );
          rolled = mat3( c, 0.0, s, 0.0, 1.0, 0.0, -s, 0.0, c ) * rolled;
        }
        objectNormal = rolled * objectNormal;
      }
      // Pushed in the most where it was hit, and creased a little. What hangs below the bumper stays
      vec2 fromHit = position.xz - dent.xy;
      float struck = ( 1.0 - smoothstep( 0.1, 0.85, length( fromHit ) ) ) * smoothstep( 0.3, 0.48, position.y ) * ( 1.0 - smoothstep( 0.7, 1.0, position.y ) ) * step( wheel, 0.5 );
      objectNormal.xz += fromHit * struck * dot( dent.zw, objectNormal.xz ) * 5.0;`
    )
    .replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      if ( wheel > 0.5 ) transformed = hub + rolled * ( transformed - hub );
      else {
        transformed.xz += dent.zw * struck * ( 0.85 + 0.25 * sin( position.y * 31.0 + ( position.x + position.z ) * 19.0 ) );
        transformed.yz += vec2( transformed.z, 0.35 - transformed.y ) * moves.z;
      }`
    );
}

export type StreetCarMaterial = THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial;

/**
 * What all these cars are made of: lacquer, glass, chrome, plastic and rubber in one, as each corner's `feel` says (how
 * metallic, how rough, whether it is paint, and which wheel it is on). Instances have the color of their paint;
 * a single car has it in `paint`. `lacquer` is the shiny coat, for cars that are not far away.
 */
export function streetCarMaterial({ lacquer = true, motion, paint }: { lacquer?: boolean; motion?: CarMotion; paint?: THREE.Color } = {}): StreetCarMaterial {
  const shiny = lacquer && !isLightMode();
  const look = { vertexColors: true, metalness: 1, roughness: 1, envMapIntensity: 1.3 };
  const material = shiny ? new THREE.MeshPhysicalMaterial({ ...look, clearcoat: 1, clearcoatRoughness: 0.04 }) : new THREE.MeshStandardMaterial(look);
  material.onBeforeCompile = (shader) => {
    if (paint) shader.uniforms.carPaint = { value: paint };
    if (motion) addMotion(shader, motion);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec4 feel;\nvarying vec3 vFeel;\n${paint ? 'uniform vec3 carPaint;' : ''}`)
      .replace(
        '#include <color_vertex>',
        `#include <color_vertex>
        vFeel = feel.xyz;
        vColor.rgb = color.rgb;
        #if defined( USE_INSTANCING_COLOR )
          vColor.rgb *= mix( vec3( 1.0 ), instanceColor.rgb, feel.z );
        ${paint ? '#else\n vColor.rgb *= mix( vec3( 1.0 ), carPaint, feel.z );' : ''}
        #endif`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFeel;')
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = vFeel.y;')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = vFeel.x;')
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>
        #ifdef USE_CLEARCOAT
          // Windows and lamps shine as paint does, and the rest does not
          material.clearcoat *= max( vFeel.z, 1.0 - smoothstep( 0.12, 0.3, vFeel.y ) );
        #endif`
      );
    addMirroredSky(shader);
  };
  material.customProgramCacheKey = () => `street-car ${paint ? 'one' : 'many'} ${motion ? (motion.moves === 'each' ? 'each' : 'moves') : 'still'}`;
  return material;
}

/** One car by itself, for the player who took it and for friends. Turning `wheels` and `frontPivots` turns its wheels. */
export function buildStreetCar({ close, spec }: StreetCarModel, paint: number): { root: THREE.Group; wheels: THREE.Object3D[]; frontPivots: THREE.Object3D[] } {
  const moves = { value: new THREE.Vector3() };
  const mesh = new THREE.Mesh(close, streetCarMaterial({ motion: { wheels: spec.wheels, moves }, paint: new THREE.Color(paint) }));
  mesh.castShadow = mesh.receiveShadow = true;
  const [roll, steer] = [new THREE.Object3D(), new THREE.Object3D()];
  mesh.onBeforeRender = () => void moves.value.set(roll.rotation.x, -steer.rotation.y, 0);
  const root = new THREE.Group();
  root.add(mesh, roll, steer);
  return { root, wheels: [roll], frontPivots: [steer] };
}

let sharedCarShadowMat: THREE.MeshBasicMaterial | null = null;
let sharedCarShadowGeom: THREE.PlaneGeometry | null = null;

/** The soft shade right below a car, so that it stands on the road where the sun's own shadows are not drawn. */
export function getVehicleContactShadowAssets(): { geom: THREE.PlaneGeometry; mat: THREE.MeshBasicMaterial } {
  sharedCarShadowGeom ??= new THREE.PlaneGeometry(2.42, 5.15).rotateX(-Math.PI / 2) as THREE.PlaneGeometry;
  sharedCarShadowMat ??= new THREE.MeshBasicMaterial({
    map: createRadialGradientTexture('rgba(6, 9, 14, 0.72)', 'rgba(6, 9, 14, 0.34)', 'rgba(6, 9, 14, 0)'),
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  return { geom: sharedCarShadowGeom, mat: sharedCarShadowMat };
}

/** How wide and long that shade is for a car, next to the one above. */
export function shadeSize({ width, targetLen }: NpcCarSpec): [x: number, z: number] {
  return [width / 1.88, targetLen / 4.6];
}
