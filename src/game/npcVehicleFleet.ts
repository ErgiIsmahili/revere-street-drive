import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { loadModel } from './downloads';
import { snowHold } from './groundCover';
import { gameStarted } from './startup';
import {
  buildChunkedInstancedMesh,
  buildChunkedShadows,
  InstancedPlacement,
  releaseGeometryCpuArraysOnUpload,
  SpatialChunkManager,
} from './spatialChunks';

export interface NpcCarSpec {
  id: string;
  name: string;
  url: string;
  targetLen: number;
  colorHex: number;
  isSuv: boolean;
  /** Where the front and the rear wheels are along the car (nose at -z), and their radius. */
  wheels: [front: number, rear: number, radius: number];
  /** The right headlight and the right tail light. */
  head: [x: number, y: number, z: number];
  tail: [x: number, y: number, z: number];
}

/**
 * 9 realistic PBR CC0 modern everyday vehicle GLBs (Mint.gg CC0 1.0 Universal,
 * optimized to ~4.5k smooth triangles & 512px embedded PBR textures = 1 draw call each).
 * Native forward axis is +Z, so every geometry is baked with rotation.y = Math.PI
 * to face -Z forward (matching TrafficSystem & ParkedCarSpot headings).
 */
export const NPC_CAR_FLEET: NpcCarSpec[] = [
  { id: 'sedan_silver', name: 'silver sedan', url: './models/cars/sedan_silver.glb', targetLen: 4.52, colorHex: 0xcbd5e1, isSuv: false, wheels: [-1.44, 1.3, 0.345], head: [0.62, 0.66, -2.14], tail: [0.72, 0.88, 2.12] },
  { id: 'suv_white', name: 'white SUV', url: './models/cars/suv_white.glb', targetLen: 4.72, colorHex: 0xf1f5f9, isSuv: true, wheels: [-1.46, 1.37, 0.43], head: [0.72, 1.1, -2.3], tail: [0.82, 1.2, 2.12] },
  { id: 'sedan_black', name: 'black sedan', url: './models/cars/sedan_black.glb', targetLen: 4.58, colorHex: 0x1e242c, isSuv: false, wheels: [-1.39, 1.3, 0.345], head: [0.66, 0.74, -2.12], tail: [0.75, 0.92, 2.06] },
  { id: 'suv_gray', name: 'gray SUV', url: './models/cars/suv_gray.glb', targetLen: 4.64, colorHex: 0x64748b, isSuv: true, wheels: [-1.36, 1.47, 0.405], head: [0.72, 0.97, -2.12], tail: [0.85, 1.18, 2.1] },
  { id: 'sedan_red', name: 'red sedan', url: './models/cars/sedan_red.glb', targetLen: 4.48, colorHex: 0xb91c1c, isSuv: false, wheels: [-1.39, 1.3, 0.345], head: [0.65, 0.73, -2.12], tail: [0.7, 0.94, 2.1] },
  { id: 'suv_blue', name: 'blue SUV', url: './models/cars/suv_blue.glb', targetLen: 4.62, colorHex: 0x244c80, isSuv: true, wheels: [-1.37, 1.46, 0.41], head: [0.68, 0.98, -2.08], tail: [0.82, 1.17, 2.12] },
  { id: 'pickup_blue', name: 'blue pickup', url: './models/cars/pickup_blue.glb', targetLen: 5.18, colorHex: 0x1d4ed8, isSuv: true, wheels: [-1.73, 1.5, 0.47], head: [0.82, 1.17, -2.44], tail: [0.84, 1.18, 2.44] },
  { id: 'hatchback_beige', name: 'beige hatchback', url: './models/cars/hatchback_beige.glb', targetLen: 4.24, colorHex: 0xc2b29b, isSuv: false, wheels: [-1.27, 1.4, 0.345], head: [0.68, 0.72, -2.02], tail: [0.68, 0.95, 2.02] },
  { id: 'minivan', name: 'minivan', url: './models/cars/minivan.glb', targetLen: 4.88, colorHex: 0x9ca3af, isSuv: true, wheels: [-1.4, 1.47, 0.36], head: [0.78, 0.76, -2.24], tail: [0.84, 0.96, 2.32] },
];

export interface NormalizedCarPart {
  geom: THREE.BufferGeometry;
  mat: THREE.Material;
}

export interface NormalizedCarAsset {
  spec: NpcCarSpec;
  /** A light version for cars far away, on the two shapes that need one. Its body is white, to be tinted. */
  far?: THREE.BufferGeometry;
  parts: NormalizedCarPart[];
  /** From the middle of the car to the middle of a wheel, to the side. Its points have `wheel` 1 (front) or 2 (rear). */
  wheelX: number;
  width: number;
  height: number;
  length: number;
}

const gltfLoader = new GLTFLoader();
const isFileProtocol =
  typeof window !== 'undefined' && window.location.protocol === 'file:';

const cache = new Map<string, Promise<NormalizedCarAsset | null>>();

/** The sedan and SUV that stand in for every parked car beyond `NEAR_CARS` meters. */
const FAR_SHAPES = ['sedan_silver', 'suv_white'];
/** Their paint, as the full models look in daylight. */
export const FAR_COLORS: Record<string, number> = { sedan_silver: 0xc4c9ce, suv_white: 0xe4e6e6, sedan_black: 0x2b2e34, suv_gray: 0x585d63, sedan_red: 0x8f3338, suv_blue: 0x474d58, pickup_blue: 0x33507c, hatchback_beige: 0xd9cfc6, minivan: 0x3e6c6e };
const NEAR_CARS = 46;
const FAR_CARS = 230;
const CAR_CHUNK = 60;
/** How far away parked cars still throw shadows. */
const CAR_SHADOWS = 100;

/**
 * Merges the points of a car model that share a small cube, and paints what is left with the picture's colors.
 * About a tenth of the triangles remain, and no picture is needed to draw them.
 */
function farShape(geom: THREE.BufferGeometry, picture: THREE.Texture | null): THREE.BufferGeometry | undefined {
  const pos = geom.getAttribute('position');
  const uv = geom.getAttribute('uv');
  const idx = geom.getIndex();
  if (!idx || !pos) return undefined;
  const S = 128;
  let pixels: Uint8ClampedArray | null = null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = S;
    const g = canvas.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(picture!.image as CanvasImageSource, 0, 0, S, S);
    pixels = g.getImageData(0, 0, S, S).data;
  } catch {
    // Without its picture the car is drawn plain
  }
  const size = 0.2;
  const cells = new Map<string, number>();
  const sum: number[][] = [];
  const cellOf: number[] = [];
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const key = `${Math.round(x / size)},${Math.round(y / size)},${Math.round(z / size)}`;
    let at = cells.get(key);
    if (at === undefined) {
      cells.set(key, (at = sum.length));
      sum.push([0, 0, 0, 0, 0]);
    }
    cellOf.push(at);
    let light = 0.8;
    if (pixels && uv) {
      const wrap = (v: number) => Math.min(S - 1, Math.floor((v - Math.floor(v)) * S));
      const p = (wrap(uv.getY(i)) * S + wrap(uv.getX(i))) * 4;
      light = (pixels[p] * 0.3 + pixels[p + 1] * 0.59 + pixels[p + 2] * 0.11) / 255;
    }
    const c = sum[at];
    c[0] += x;
    c[1] += y;
    c[2] += z;
    c[3] += light;
    c[4]++;
  }
  // Paint is the bright part of the picture; glass and tires stay dark
  const lights = sum.map((c) => c[3] / c[4]).sort((a, b) => a - b);
  const white = Math.max(0.25, lights[Math.floor(lights.length * 0.8)]);
  const indices: number[] = [];
  const seen = new Set<string>();
  for (let i = 0; i < idx.count; i += 3) {
    const t = [cellOf[idx.getX(i)], cellOf[idx.getX(i + 1)], cellOf[idx.getX(i + 2)]];
    if (t[0] === t[1] || t[1] === t[2] || t[0] === t[2]) continue;
    const key = [...t].sort((a, b) => a - b).join();
    if (seen.has(key)) continue;
    seen.add(key);
    indices.push(...t);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(sum.flatMap((c) => [c[0] / c[4], c[1] / c[4], c[2] / c[4]]), 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(sum.flatMap((c) => {
    const v = Math.min(1, Math.pow(c[3] / c[4] / white, 2.4));
    return [v, v, v];
  }), 3));
  out.setIndex(indices);
  out.computeVertexNormals();
  out.computeBoundingSphere();
  return out;
}

/**
 * Marks the points of a car model that belong to its wheels, so that they can turn (see trafficFleet.ts). The models
 * come in one piece, but around each axle nothing else is that close. Returns how far out the wheels are.
 */
function markWheels(geom: THREE.BufferGeometry, [front, rear, radius]: NpcCarSpec['wheels']): number {
  const pos = geom.getAttribute('position');
  const idx = geom.getIndex();
  const wheel = new Float32Array(pos.count);
  geom.setAttribute('wheel', new THREE.BufferAttribute(wheel, 1));
  if (!idx) return 0;
  const reach = radius + 0.015;
  const near = (i: number, z: number): boolean => Math.abs(pos.getX(i)) > 0.5 && Math.hypot(pos.getY(i) - radius, pos.getZ(i) - z) < reach;
  let [sum, count] = [0, 0];
  for (let t = 0; t < idx.count; t += 3) {
    const corners = [idx.getX(t), idx.getX(t + 1), idx.getX(t + 2)];
    const axle = [front, rear].findIndex((z) => corners.every((i) => near(i, z)));
    if (axle < 0) continue;
    for (const i of corners) {
      wheel[i] = axle + 1;
      sum += Math.abs(pos.getX(i));
      count++;
    }
  }
  return count > 0 ? sum / count : 0;
}

import { createRadialGradientTexture } from './textures';

let sharedCarShadowMat: THREE.MeshBasicMaterial | null = null;
let sharedCarShadowGeom: THREE.PlaneGeometry | null = null;

/**
 * Shared soft-feathered contact AO shadow decal for parked & moving NPC vehicles.
 * Eliminates any mid/far-distance floating look when real shadow maps cull beyond ~55m.
 */
export function getVehicleContactShadowAssets(): {
  geom: THREE.PlaneGeometry;
  mat: THREE.MeshBasicMaterial;
} {
  if (!sharedCarShadowGeom) {
    sharedCarShadowGeom = new THREE.PlaneGeometry(2.42, 5.15);
    sharedCarShadowGeom.rotateX(-Math.PI / 2);
  }
  if (!sharedCarShadowMat) {
    sharedCarShadowMat = new THREE.MeshBasicMaterial({
      map: createRadialGradientTexture(
        'rgba(6, 9, 14, 0.72)',
        'rgba(6, 9, 14, 0.34)',
        'rgba(6, 9, 14, 0)'
      ),
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
  }
  return { geom: sharedCarShadowGeom, mat: sharedCarShadowMat };
}

/**
 * Loads and normalizes a single CC0 car GLB once:
 * - Centered on X/Z, tires grounded cleanly at y = 0
 * - Uniformly scaled so Z length == spec.targetLen
 * - Rotated PI around Y so vehicle nose faces -Z forward
 * - Tuned with automotive clearcoat + Poly Haven HDRI reflections so cars gleam like real paint/glass
 */
export function loadNormalizedCarAsset(spec: NpcCarSpec): Promise<NormalizedCarAsset | null> {
  if (isFileProtocol) return Promise.resolve(null);
  const existing = cache.get(spec.id);
  if (existing) return existing;

  // Simple stand-in cars are on the street until the game is up and these arrive
  const p = gameStarted.then(() => new Promise<NormalizedCarAsset | null>((resolve) => {
    loadModel(gltfLoader, spec.url).then(
      (gltf) => {
        const root = gltf.scene;
        root.updateMatrixWorld(true);

        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        const center = new THREE.Vector3();
        box.getSize(size);
        box.getCenter(center);

        const rawLen = Math.max(size.x, size.z);
        if (rawLen <= 0.001) {
          resolve(null);
          return;
        }
        const scale = spec.targetLen / rawLen;
        const rotY = size.x > size.z ? Math.PI * 0.5 : Math.PI; // align +Z nose -> -Z forward

        const offsetX = -center.x;
        const offsetY = -box.min.y;
        const offsetZ = -center.z;

        const parts: NormalizedCarPart[] = [];
        let far: THREE.BufferGeometry | undefined;
        let wheelX = 0;
        const finalBox = new THREE.Box3();
        root.traverse((obj) => {
          if (!(obj as THREE.Mesh).isMesh) return;
          const m = obj as THREE.Mesh;
          if (!m.geometry) return;
          const rawMat = Array.isArray(m.material) ? m.material[0] : m.material;
          if (!rawMat) return;

          const g = m.geometry.clone();
          g.applyMatrix4(m.matrixWorld);
          g.translate(offsetX, offsetY, offsetZ);
          g.scale(scale, scale, scale);
          g.rotateY(rotY);
          g.computeBoundingBox();
          g.computeBoundingSphere();
          if (g.boundingBox) finalBox.union(g.boundingBox);

          let mat: THREE.Material;
          if ((rawMat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const sm = rawMat as THREE.MeshStandardMaterial;
            // Upgrade scanned car GLB to glossy clearcoated automotive lacquer picking up our 360° HDRIs
            mat = new THREE.MeshPhysicalMaterial({
              color: sm.color ? sm.color.clone() : new THREE.Color(0xffffff),
              map: sm.map ?? null,
              normalMap: sm.normalMap ?? null,
              normalScale: sm.normalScale ? sm.normalScale.clone() : new THREE.Vector2(1, 1),
              roughnessMap: sm.roughnessMap ?? null,
              metalnessMap: sm.metalnessMap ?? null,
              roughness: sm.roughnessMap ? Math.min(sm.roughness, 0.56) : 0.20,
              metalness: sm.metalnessMap ? Math.max(sm.metalness, 0.36) : 0.44,
              clearcoat: 0.94,
              clearcoatRoughness: 0.05,
              envMapIntensity: 2.15,
            });
          } else {
            mat = rawMat.clone();
          }
          if (FAR_SHAPES.includes(spec.id) && !far) far = farShape(g, (rawMat as THREE.MeshStandardMaterial).map ?? null);
          wheelX = Math.max(wheelX, markWheels(g, spec.wheels));
          releaseGeometryCpuArraysOnUpload(g);
          parts.push({ geom: g, mat });
        });

        if (parts.length === 0) {
          resolve(null);
          return;
        }
        const finalSize = new THREE.Vector3();
        finalBox.getSize(finalSize);
        resolve({
          spec,
          far,
          parts,
          wheelX,
          width: finalSize.x,
          height: finalSize.y,
          length: finalSize.z,
        });
      }
    ).catch(() => resolve(null));
  }));

  cache.set(spec.id, p);
  return p;
}

/**
 * Creates a standalone Group instance of a normalized CC0 car GLB for moving NPC traffic.
 */
export function buildTrafficCarMeshFromAsset(
  asset: NormalizedCarAsset,
  castShadow: boolean
): { group: THREE.Group; shadowMeshes: THREE.Mesh[] } {
  const group = new THREE.Group();
  const shadowMeshes: THREE.Mesh[] = [];
  for (const part of asset.parts) {
    const mesh = new THREE.Mesh(part.geom, part.mat);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    group.add(mesh);
    shadowMeshes.push(mesh);
  }
  return { group, shadowMeshes };
}

/**
 * Loads all needed CC0 car archetypes in parallel and renders every street-parked
 * and parking-lot-parked vehicle as spatially chunked GPU InstancedMeshes with
 * soft contact AO shadow decals underneath, hiding the fallback once ready.
 */
export function mountChunkedParkedGlbFleet(
  placementsByIdx: Map<number, InstancedPlacement[]>,
  parent: THREE.Group,
  fallbackGroup: THREE.Object3D,
  chunkMgr: SpatialChunkManager
): void {
  if (isFileProtocol || placementsByIdx.size === 0) return;

  const entries = Array.from(placementsByIdx.entries()).filter(([, list]) => list.length > 0);
  if (entries.length === 0) return;

  // Ground ALL parked cars immediately with soft contact AO shadow decals (1 draw call per chunk!)
  const { geom: shadowGeom, mat: shadowMat } = getVehicleContactShadowAssets();
  const shadowPlacements: InstancedPlacement[] = [];
  for (const [fleetIdx, list] of entries) {
    const spec = NPC_CAR_FLEET[fleetIdx % NPC_CAR_FLEET.length];
    const lenScale = spec.targetLen / 4.6;
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      shadowPlacements.push({
        x: p.x,
        y: p.y + 0.018,
        z: p.z,
        rx: p.rx,
        ry: p.ry,
        rz: p.rz,
        sx: spec.isSuv ? 1.06 : 0.96,
        sy: 1,
        sz: lenScale,
      });
    }
  }
  buildChunkedInstancedMesh(shadowGeom, shadowMat, shadowPlacements, parent, chunkMgr, {
    chunkSize: 140,
    maxDist: 160,
  });

  void Promise.all(
    entries.map(async ([fleetIdx, list]) => {
      const spec = NPC_CAR_FLEET[fleetIdx % NPC_CAR_FLEET.length];
      const asset = await loadNormalizedCarAsset(spec);
      return { asset, list };
    })
  ).then((found) => {
    // A model that could not be had at all is parked as one of the others, rather than as a shadow on the ground
    const other = found.find((r) => r.asset)?.asset ?? null;
    const results = found.map(({ asset, list }) => ({ asset: asset ?? other, list }));
    let loadedAny = false;
    const glbGroup = new THREE.Group();
    for (const { asset, list } of results) {
      if (!asset) continue;
      loadedAny = true;
      for (const part of asset.parts) {
        // Snow stays on parked cars, but not on the same models driving by
        buildChunkedInstancedMesh(part.geom, snowHold(part.mat.clone(), 0.9), list, glbGroup, chunkMgr, {
          chunkSize: CAR_CHUNK,
          maxDist: NEAR_CARS,
          castShadow: false,
          receiveShadow: true,
        });
      }
    }
    // Farther away every car is one of two light shapes in its own color
    const farPaint = snowHold(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.34, metalness: 0.25, envMapIntensity: 1.5 }), 0.9);
    const shapes = results.filter((r) => r.asset?.far).map((r) => r.asset!);
    for (const shape of shapes) {
      const placed: InstancedPlacement[] = [];
      for (const { asset, list } of results) {
        if (!asset || asset.spec.isSuv !== shape.spec.isSuv) continue;
        for (const p of list) if (p.sx) placed.push({ ...p, sy: asset.height / shape.height, sz: asset.length / shape.length, colorHex: FAR_COLORS[asset.spec.id] ?? asset.spec.colorHex });
      }
      buildChunkedInstancedMesh(shape.far!, farPaint, placed, glbGroup, chunkMgr, {
        chunkSize: CAR_CHUNK,
        minDist: NEAR_CARS,
        maxDist: FAR_CARS,
        useColors: true,
        castShadow: true,
        shadowDist: CAR_SHADOWS,
        receiveShadow: true,
      });
      // Nearby the same shapes throw the shadows of the full models, at a tenth of the work
      buildChunkedShadows(shape.far!, placed, glbGroup, chunkMgr, { chunkSize: CAR_CHUNK, maxDist: NEAR_CARS });
    }
    if (loadedAny) {
      parent.add(glbGroup);
      chunkMgr.discardInstances(fallbackGroup);
      fallbackGroup.removeFromParent();
    }
  });
}
