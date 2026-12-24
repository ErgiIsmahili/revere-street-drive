import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { gameStarted } from './startup';
import {
  buildChunkedInstancedMesh,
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
}

/**
 * 9 realistic PBR CC0 modern everyday vehicle GLBs (Mint.gg CC0 1.0 Universal,
 * optimized to ~4.5k smooth triangles & 512px embedded PBR textures = 1 draw call each).
 * Native forward axis is +Z, so every geometry is baked with rotation.y = Math.PI
 * to face -Z forward (matching TrafficSystem & ParkedCarSpot headings).
 */
export const NPC_CAR_FLEET: NpcCarSpec[] = [
  { id: 'sedan_silver', name: 'silver sedan', url: './models/cars/sedan_silver.glb', targetLen: 4.52, colorHex: 0xcbd5e1, isSuv: false },
  { id: 'suv_white', name: 'white SUV', url: './models/cars/suv_white.glb', targetLen: 4.72, colorHex: 0xf1f5f9, isSuv: true },
  { id: 'sedan_black', name: 'black sedan', url: './models/cars/sedan_black.glb', targetLen: 4.58, colorHex: 0x1e242c, isSuv: false },
  { id: 'suv_gray', name: 'gray SUV', url: './models/cars/suv_gray.glb', targetLen: 4.64, colorHex: 0x64748b, isSuv: true },
  { id: 'sedan_red', name: 'red sedan', url: './models/cars/sedan_red.glb', targetLen: 4.48, colorHex: 0xb91c1c, isSuv: false },
  { id: 'suv_blue', name: 'blue SUV', url: './models/cars/suv_blue.glb', targetLen: 4.62, colorHex: 0x244c80, isSuv: true },
  { id: 'pickup_blue', name: 'blue pickup', url: './models/cars/pickup_blue.glb', targetLen: 5.18, colorHex: 0x1d4ed8, isSuv: true },
  { id: 'hatchback_beige', name: 'beige hatchback', url: './models/cars/hatchback_beige.glb', targetLen: 4.24, colorHex: 0xc2b29b, isSuv: false },
  { id: 'minivan', name: 'minivan', url: './models/cars/minivan.glb', targetLen: 4.88, colorHex: 0x9ca3af, isSuv: true },
];

export interface NormalizedCarPart {
  geom: THREE.BufferGeometry;
  mat: THREE.Material;
}

export interface NormalizedCarAsset {
  spec: NpcCarSpec;
  parts: NormalizedCarPart[];
  width: number;
  height: number;
  length: number;
}

const gltfLoader = new GLTFLoader();
const isFileProtocol =
  typeof window !== 'undefined' && window.location.protocol === 'file:';

const cache = new Map<string, Promise<NormalizedCarAsset | null>>();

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
    gltfLoader.load(
      spec.url,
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
          parts,
          width: finalSize.x,
          height: finalSize.y,
          length: finalSize.z,
        });
      },
      undefined,
      () => resolve(null)
    );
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
    maxDist: 105,
  });

  void Promise.all(
    entries.map(async ([fleetIdx, list]) => {
      const spec = NPC_CAR_FLEET[fleetIdx % NPC_CAR_FLEET.length];
      const asset = await loadNormalizedCarAsset(spec);
      return { asset, list };
    })
  ).then((results) => {
    let loadedAny = false;
    const glbGroup = new THREE.Group();
    for (const { asset, list } of results) {
      if (!asset) continue;
      loadedAny = true;
      for (const part of asset.parts) {
        buildChunkedInstancedMesh(part.geom, part.mat, list, glbGroup, chunkMgr, {
          chunkSize: 120,
          maxDist: 90,
          castShadow: false,
          receiveShadow: true,
        });
      }
    }
    if (loadedAny) {
      parent.add(glbGroup);
      fallbackGroup.visible = false;
    }
  });
}
