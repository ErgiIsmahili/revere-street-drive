import * as THREE from 'three';
import { RGBELoader } from 'three/examples/jsm/loaders/RGBELoader.js';
import type { TimeOfDay } from './cityBuilder';
import { keepAsking, loadModel, loadPicture } from './downloads';
import { cloneTransformableGeometry, sharedGltfLoader } from './gltfLoader';
import { gameStarted } from './startup';

const gltfLoader = sharedGltfLoader();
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
  void loadPicture(url).then((img) => {
    if (!img) return;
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
  });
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
  void loadPicture(url).then((img) => img && onReady(img));
}

/**
 * As bright as anything in a photo sky may be: white, and enough for the sun to sparkle in car paint. The sun in the photo is
 * thousands of times brighter. Everything that reflects the sky would get as much light from it as from the sun of the game,
 * but without shadows, which made sunny days look overcast.
 */
const BRIGHTEST = THREE.DataUtils.toHalfFloat(24);
/** How much bluer the blue between the clouds gets, which is pale in the photo. */
const BLUER = 0.5;
/** Up to this much blue it is a cloud and stays as it is. In doublings against red, of which a half float counts 1024 each. */
const CLOUD = 0.3 * 1024;

function gradePhotoSky(sky: THREE.DataTexture): void {
  const { data } = sky.image as { data: unknown };
  if (!(data instanceof Uint16Array)) return;
  // The whole numbers that half floats are stored in go up with every doubling by the same amount, so they do for this as they are
  for (let i = 0; i < data.length; i += 4) {
    for (let k = i; k < i + 3; k++) if (data[k] > BRIGHTEST) data[k] = BRIGHTEST;
    const blue = data[i + 2] - data[i];
    if (blue <= CLOUD || i > data.length / 2) continue; // below the horizon is the ground
    const share = BLUER * (1 - CLOUD / blue);
    data[i] = Math.max(0, data[i] - blue * share);
    data[i + 1] = Math.max(0, data[i + 1] - Math.max(0, data[i + 2] - data[i + 1]) * share);
  }
}

const photoSkies = new Map<TimeOfDay, THREE.DataTexture>();
const photoSkiesLoading = new Set<TimeOfDay>();

/**
 * Loads an approved Poly Haven CC0 360° photo sky (.hdr). Used as the background, and as the scene's
 * environment it is reflected in car paint, ocean water and shop windows.
 */
export function loadCoastalHdri(time: TimeOfDay, onLoaded: (sky: THREE.DataTexture) => void): void {
  if (isFileProtocol) return;
  const cached = photoSkies.get(time);
  if (cached) {
    onLoaded(cached);
    return;
  }
  if (photoSkiesLoading.has(time)) return;
  photoSkiesLoading.add(time);
  void keepAsking<THREE.DataTexture>(() => rgbeLoader.loadAsync(`./assets/polyhaven/hdri/${time}.hdr`)).then(
    (sky) => {
      sky.mapping = THREE.EquirectangularReflectionMapping;
      gradePhotoSky(sky);
      photoSkies.set(time, sky);
      photoSkiesLoading.delete(time);
      onLoaded(sky);
    },
    () => photoSkiesLoading.delete(time)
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

  void gameStarted.then(() => loadModel(gltfLoader, url)).then(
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
          const g = cloneTransformableGeometry(m.geometry);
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
    () => {
      // Keep procedural fallback if offline / unavailable
    }
  );
}

export { texLoader };
