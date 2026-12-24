import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { TimeOfDay } from './cityBuilder';
import { gameStarted } from './startup';

const gltfLoader = new GLTFLoader();
const rgbeLoader = new RGBELoader();
const texLoader = new THREE.TextureLoader();

const isFileProtocol =
  typeof window !== 'undefined' && window.location.protocol === 'file:';

/**
 * Loads a Poly Haven photogrammetry PBR image (diffuse / normal / roughness) and
 * hot-swaps it onto an existing CanvasTexture in-place so the game renders instantly
 * on frame 0 and upgrades seamlessly to real scanned surfaces as soon as the JPG loads.
 */
export function upgradeTextureFromUrl(
  targetTex: THREE.Texture,
  url: string,
  isColor = false
): void {
  if (isFileProtocol) return;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => {
    const MAX_TEX = 1024;
    const isCanvas =
      typeof HTMLCanvasElement !== 'undefined' && targetTex.image instanceof HTMLCanvasElement;
    if (isCanvas) {
      const canvas = targetTex.image as HTMLCanvasElement;
      const tw = Math.min(MAX_TEX, Math.max(512, img.naturalWidth || canvas.width || MAX_TEX));
      const th = Math.min(MAX_TEX, Math.max(512, img.naturalHeight || canvas.height || MAX_TEX));
      if (canvas.width !== tw || canvas.height !== th) {
        // Dispose old WebGL2 immutable texStorage2D handle before changing dimensions!
        targetTex.dispose();
        canvas.width = tw;
        canvas.height = th;
      }
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, tw, th);
      }
    } else {
      targetTex.dispose();
      targetTex.image = img;
    }
    if (isColor) {
      targetTex.colorSpace = THREE.SRGBColorSpace;
    }
    targetTex.needsUpdate = true;
  };
  img.src = url;
}

/**
 * Loads a photogrammetry base image (e.g. Poly Haven asphalt_02) and invokes a custom
 * canvas redraw callback so Massachusetts lane lines stay painted crisply ON TOP of
 * the real scanned asphalt texture!
 */
export function loadPhotogrammetryImage(
  url: string,
  onReady: (img: HTMLImageElement) => void
): void {
  if (isFileProtocol) return;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => onReady(img);
  img.src = url;
}

/**
 * Loads an approved Poly Haven CC0 360° HDRI (.hdr) for Day, Golden Hour Sunset, or Night,
 * generating a prefiltered PMREM environment map for GTA V PS5-grade reflections on car
 * clearcoat paint, ocean water, glass storefronts, and asphalt!
 */
const hdriEnvCache = new Map<TimeOfDay, { envRT: THREE.WebGLRenderTarget; bgTex: THREE.DataTexture }>();
const hdriInFlight = new Set<TimeOfDay>();

export function loadCoastalHdri(
  time: TimeOfDay,
  pmrem: THREE.PMREMGenerator,
  onLoaded: (envRT: THREE.WebGLRenderTarget, bgTex: THREE.DataTexture) => void
): void {
  if (isFileProtocol) return;
  const cached = hdriEnvCache.get(time);
  if (cached) {
    onLoaded(cached.envRT, cached.bgTex);
    return;
  }
  if (hdriInFlight.has(time)) return;
  hdriInFlight.add(time);

  const url = `./assets/polyhaven/hdri/${time}.hdr`;
  rgbeLoader.load(
    url,
    (hdrTex) => {
      hdrTex.mapping = THREE.EquirectangularReflectionMapping;
      const envRT = pmrem.fromEquirectangular(hdrTex);
      hdriEnvCache.set(time, { envRT, bgTex: hdrTex });
      hdriInFlight.delete(time);
      onLoaded(envRT, hdrTex);
    },
    undefined,
    () => {
      hdriInFlight.delete(time);
    }
  );
}

import {
  buildChunkedInstancedMesh,
  releaseGeometryCpuArraysOnUpload,
  SpatialChunkManager,
} from './spatialChunks';

/**
 * Loads a game-ready GLB prop (e.g. Poly Haven fire_hydrant.glb, street_lamp_01.glb,
 * street_lamp_02.glb), normalizes its bounding box to exact real-world height seated
 * cleanly at y = 0, converts all sub-meshes into spatially-chunked GPU-instanced meshes,
 * and swaps out the fallback placeholder geometry seamlessly!
 */
export function upgradeInstancedGltfProp(
  url: string,
  targetHeight: number,
  placements: { x: number; y: number; z: number; rotY: number; scale?: number }[],
  parent: THREE.Group,
  fallbackMeshes: THREE.Object3D[],
  chunkMgr?: SpatialChunkManager,
  chunkOptions?: { chunkSize?: number; maxDist?: number; /** Leaves out parts whose name matches, for files that hold several versions. */ skip?: RegExp }
): void {
  if (isFileProtocol || placements.length === 0) return;

  void gameStarted.then(() => gltfLoader.load(
    url,
    (gltf) => {
      const root = gltf.scene;
      if (chunkOptions?.skip) for (const child of [...root.children]) if (chunkOptions.skip.test(child.name)) root.remove(child);
      root.updateMatrixWorld(true);

      const box = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      const center = new THREE.Vector3();
      box.getSize(size);
      box.getCenter(center);
      if (size.y <= 0.001) return;

      const normScale = targetHeight / size.y;
      const offsetX = -center.x;
      const offsetY = -box.min.y;
      const offsetZ = -center.z;

      const subMeshes: { geom: THREE.BufferGeometry; mat: THREE.Material }[] = [];
      root.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          if (!m.geometry) return;
          const mat = Array.isArray(m.material) ? m.material[0] : m.material;
          if (!mat) return;
          // Normalize geometry into centered, grounded, real-world meters
          const g = m.geometry.clone();
          g.applyMatrix4(m.matrixWorld);
          g.translate(offsetX, offsetY, offsetZ);
          g.scale(normScale, normScale, normScale);
          g.computeBoundingSphere();
          releaseGeometryCpuArraysOnUpload(g);

          if ((mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
            const sm = mat as THREE.MeshStandardMaterial;
            sm.envMapIntensity = 1.15;
          }
          subMeshes.push({ geom: g, mat });
        }
      });

      if (subMeshes.length === 0) return;

      const group = new THREE.Group();
      if (chunkMgr) {
        const mapped = placements.map((p) => ({
          x: p.x,
          y: p.y,
          z: p.z,
          ry: p.rotY,
          sx: p.scale ?? 1.0,
          sy: p.scale ?? 1.0,
          sz: p.scale ?? 1.0,
        }));
        for (const sm of subMeshes) {
          buildChunkedInstancedMesh(sm.geom, sm.mat, mapped, group, chunkMgr, {
            chunkSize: chunkOptions?.chunkSize ?? 360,
            maxDist: chunkOptions?.maxDist ?? 320,
            castShadow: false,
          });
        }
      } else {
        const dummy = new THREE.Object3D();
        for (const sm of subMeshes) {
          const inst = new THREE.InstancedMesh(sm.geom, sm.mat, placements.length);
          for (let i = 0; i < placements.length; i++) {
            const p = placements[i];
            const s = p.scale ?? 1.0;
            dummy.position.set(p.x, p.y, p.z);
            dummy.rotation.set(0, p.rotY, 0);
            dummy.scale.set(s, s, s);
            dummy.updateMatrix();
            inst.setMatrixAt(i, dummy.matrix);
          }
          inst.instanceMatrix.needsUpdate = true;
          group.add(inst);
        }
      }

      parent.add(group);
      for (const fb of fallbackMeshes) {
        fb.visible = false;
      }
    },
    undefined,
    () => {
      // Keep procedural fallback if offline / unavailable
    }
  ));
}

/**
 * Shared loader helper for approved Sketchfab hero GLBs once added into `public/models/`:
 * - `porsche_911_gt3.glb` (C1)
 * - `toyota_camry.glb` (C5)
 * - `police_interceptor.glb` (T1)
 * - `traffic_pack.glb` (T3)
 * - `kamden_player.glb` (P1)
 * - `npc_male.glb` (P3)
 */
export function tryLoadOptionalGltf(
  url: string,
  onLoaded: (gltf: { scene: THREE.Group; animations: THREE.AnimationClip[] }) => void
): void {
  if (isFileProtocol) return;
  gltfLoader.load(
    url,
    (gltf) => onLoaded({ scene: gltf.scene, animations: gltf.animations ?? [] }),
    undefined,
    () => {
      // Silently keep procedural model until user approves/uploads Sketchfab GLB
    }
  );
}

export { texLoader };
