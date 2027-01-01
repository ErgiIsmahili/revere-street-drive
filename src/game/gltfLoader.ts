import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

let sharedLoader: GLTFLoader | null = null;

/**
 * Shared GLTFLoader pre-configured with MeshoptDecoder so transit, props, and NPC fleets
 * all decode meshopt-compressed + WebP-textured GLBs without duplicating loader instances.
 */
export function sharedGltfLoader(): GLTFLoader {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
    sharedLoader.setMeshoptDecoder(MeshoptDecoder);
  }
  return sharedLoader;
}

/**
 * Clones a BufferGeometry and promotes quantized/normalized `position` and `normal`
 * attributes (e.g. from `KHR_mesh_quantization` / meshopt GLBs) to plain Float32BufferAttributes
 * so in-place `applyMatrix4`, `translate`, and `scale` transforms never overflow integer buffers.
 */
export function cloneTransformableGeometry(src: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = src.clone();
  for (const name of ['position', 'normal'] as const) {
    const attr = g.getAttribute(name);
    if (!attr) continue;
    if (attr.normalized || !(attr.array instanceof Float32Array) || (attr as THREE.InterleavedBufferAttribute).isInterleavedBufferAttribute) {
      const out = new Float32Array(attr.count * attr.itemSize);
      for (let i = 0; i < attr.count; i++) {
        out[i * attr.itemSize] = attr.getX(i);
        if (attr.itemSize > 1) out[i * attr.itemSize + 1] = attr.getY(i);
        if (attr.itemSize > 2) out[i * attr.itemSize + 2] = attr.getZ(i);
      }
      g.setAttribute(name, new THREE.Float32BufferAttribute(out, attr.itemSize));
    }
  }
  return g;
}

/**
 * Disposes GPU geometries, materials, and per-instance CanvasTextures owned by an Object3D subtree.
 * Skips subtrees marked `userData.shared = true` so instanced/cached city meshes stay intact.
 */
export function disposeObjectTree(root: THREE.Object3D): void {
  if (root.userData.shared) return;
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry?.dispose();
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const m of mats) {
      if (!m) continue;
      const { map } = m as THREE.MeshBasicMaterial;
      if (map instanceof THREE.CanvasTexture) map.dispose();
      m.dispose();
    }
  });
}
