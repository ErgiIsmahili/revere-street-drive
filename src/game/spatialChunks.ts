import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

export const CITY_CHUNK_SIZE = 320;

export function getChunkKey(x: number, z: number, chunkSize = CITY_CHUNK_SIZE): string {
  const cx = Math.floor(x / chunkSize);
  const cz = Math.floor(z / chunkSize);
  return `${cx},${cz}`;
}

export function getChunkCenter(key: string, chunkSize = CITY_CHUNK_SIZE): [number, number] {
  const comma = key.indexOf(',');
  const cx = Number(key.slice(0, comma));
  const cz = Number(key.slice(comma + 1));
  return [(cx + 0.5) * chunkSize, (cz + 0.5) * chunkSize];
}

function freeFloatAttrArray(this: THREE.BufferAttribute): void {
  this.array = new Float32Array(0);
}
function freeIndexAttrArray(this: THREE.BufferAttribute): void {
  this.array = new Uint16Array(0);
}

/**
 * Releases CPU-side TypedArrays from static BufferGeometries immediately after Three.js
 * uploads them to the GPU. Never call on dynamic/animated geometries or geometries read later.
 */
export function releaseGeometryCpuArraysOnUpload(geom: THREE.BufferGeometry): void {
  if (!geom.boundingSphere) geom.computeBoundingSphere();
  if (!geom.boundingBox) geom.computeBoundingBox();
  for (const attr of Object.values(geom.attributes)) {
    if (attr instanceof THREE.BufferAttribute) {
      attr.onUpload(freeFloatAttrArray);
    }
  }
  if (geom.index instanceof THREE.BufferAttribute) {
    geom.index.onUpload(freeIndexAttrArray);
  }
}

export interface ChunkEntry {
  object: THREE.Object3D;
  cx: number;
  cz: number;
  radius: number;
  maxDist: number;
  /** Hidden closer than this, for the distant version of something drawn in detail nearby. */
  minDist: number;
  shadowDist: number;
  shadowMeshes: THREE.Mesh[];
  lastShadowOn: boolean;
}

export interface InstancedPlacement {
  x: number;
  y: number;
  z: number;
  rx?: number;
  ry?: number;
  rz?: number;
  sx?: number;
  sy?: number;
  sz?: number;
  colorHex?: number;
}

const _tmpBox = new THREE.Box3();
const _tmpCenter = new THREE.Vector3();
const _tmpSize = new THREE.Vector3();
const _tmpDummy = new THREE.Object3D();
const _tmpColor = new THREE.Color();

/**
 * Manages spatial distance culling and shadow-frustum culling for all chunked static
 * city geometry, instanced props, branded buildings, and park facilities.
 * Keeps zero per-frame allocations.
 */
export class SpatialChunkManager {
  private entries: ChunkEntry[] = [];
  private viewScale = 1.0;
  private shadowScale = 1.0;
  private lastFocusX = Number.NaN;
  private lastFocusZ = Number.NaN;
  private forceRefresh = true;

  public setScales(viewScale: number, shadowScale: number): void {
    this.viewScale = Math.max(0.35, Math.min(1.5, viewScale));
    this.shadowScale = Math.max(0.0, Math.min(1.5, shadowScale));
    this.forceRefresh = true;
  }

  public getViewScale(): number {
    return this.viewScale;
  }

  public register(
    object: THREE.Object3D,
    cx: number,
    cz: number,
    radius: number,
    maxDist: number,
    shadowDist = 0,
    minDist = -1
  ): void {
    const shadowMeshes: THREE.Mesh[] = [];
    if (shadowDist > 0) {
      object.traverse((child) => {
        if ((child as THREE.Mesh).isMesh && child.castShadow) {
          shadowMeshes.push(child as THREE.Mesh);
        }
      });
    }
    this.entries.push({
      object,
      cx,
      cz,
      radius,
      maxDist,
      minDist,
      shadowDist,
      shadowMeshes,
      lastShadowOn: true,
    });
    this.forceRefresh = true;
  }

  /** Stops managing an object that has been removed from the city. */
  public unregister(object: THREE.Object3D): void {
    const i = this.entries.findIndex((e) => e.object === object);
    if (i >= 0) this.entries.splice(i, 1);
  }

  /**
   * Registers each direct child of a group using its world-space bounding box center/radius.
   */
  public registerChildrenByBounds(
    group: THREE.Object3D,
    maxDist: number,
    shadowDist = 0
  ): void {
    group.updateMatrixWorld(true);
    for (const child of group.children) {
      _tmpBox.setFromObject(child);
      if (_tmpBox.isEmpty()) continue;
      _tmpBox.getCenter(_tmpCenter);
      _tmpBox.getSize(_tmpSize);
      const radius = Math.hypot(_tmpSize.x, _tmpSize.z) * 0.5;
      this.register(child, _tmpCenter.x, _tmpCenter.z, radius, maxDist, shadowDist);
    }
  }

  public update(focusX: number, focusZ: number): void {
    if (!this.forceRefresh) {
      const dx = focusX - this.lastFocusX;
      const dz = focusZ - this.lastFocusZ;
      if (dx * dx + dz * dz < 16) return; // Update every ~4m of movement
    }
    this.lastFocusX = focusX;
    this.lastFocusZ = focusZ;
    this.forceRefresh = false;

    const vScale = this.viewScale;
    const sScale = this.shadowScale;
    const list = this.entries;
    for (let i = 0; i < list.length; i++) {
      const e = list[i];
      const dx = e.cx - focusX;
      const dz = e.cz - focusZ;
      const distSq = dx * dx + dz * dz;
      const visR = e.maxDist * vScale + e.radius;
      const hideR = e.minDist >= 0 ? e.minDist * vScale + e.radius : 0;
      const visible = distSq <= visR * visR && (hideR === 0 || distSq > hideR * hideR);
      e.object.visible = visible;

      if (visible && e.shadowMeshes.length > 0) {
        const shR = e.shadowDist * sScale + e.radius;
        const shouldCast = sScale > 0.01 && distSq <= shR * shR;
        if (shouldCast !== e.lastShadowOn) {
          e.lastShadowOn = shouldCast;
          const sm = e.shadowMeshes;
          for (let j = 0; j < sm.length; j++) {
            sm[j].castShadow = shouldCast;
          }
        }
      }
    }
  }
}

/**
 * Partitions instanced placements into spatial chunks so Three.js frustum culling
 * and distance/shadow culling operate per-neighborhood instead of city-wide.
 */
export function buildChunkedInstancedMesh(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  placements: InstancedPlacement[],
  parent: THREE.Object3D,
  chunkMgr: SpatialChunkManager,
  options: {
    chunkSize?: number;
    maxDist: number;
    minDist?: number;
    shadowDist?: number;
    castShadow?: boolean;
    receiveShadow?: boolean;
    useColors?: boolean;
  }
): THREE.InstancedMesh[] {
  if (placements.length === 0) return [];
  const chunkSize = options.chunkSize ?? CITY_CHUNK_SIZE;
  const buckets = new Map<string, InstancedPlacement[]>();

  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    const key = getChunkKey(p.x, p.z, chunkSize);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = [];
      buckets.set(key, bucket);
    }
    bucket.push(p);
  }

  const created: THREE.InstancedMesh[] = [];
  const halfDiag = chunkSize * 0.72;

  for (const [key, list] of buckets.entries()) {
    const inst = new THREE.InstancedMesh(geometry, material, list.length);
    inst.castShadow = Boolean(options.castShadow);
    inst.receiveShadow = Boolean(options.receiveShadow);

    _tmpDummy.rotation.order = 'YXZ';
    for (let i = 0; i < list.length; i++) {
      const p = list[i];
      _tmpDummy.position.set(p.x, p.y, p.z);
      _tmpDummy.rotation.set(p.rx ?? 0, p.ry ?? 0, p.rz ?? 0);
      _tmpDummy.scale.set(p.sx ?? 1, p.sy ?? 1, p.sz ?? 1);
      _tmpDummy.updateMatrix();
      inst.setMatrixAt(i, _tmpDummy.matrix);
      if (options.useColors && p.colorHex !== undefined) {
        _tmpColor.setHex(p.colorHex);
        inst.setColorAt(i, _tmpColor);
      }
    }

    inst.instanceMatrix.needsUpdate = true;
    if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
    inst.computeBoundingSphere();

    parent.add(inst);
    const [cx, cz] = getChunkCenter(key, chunkSize);
    chunkMgr.register(
      inst,
      cx,
      cz,
      halfDiag,
      options.maxDist,
      options.castShadow ? (options.shadowDist ?? 125) : 0,
      options.minDist
    );
    created.push(inst);
  }

  return created;
}

/** Shrinks to nothing every instance standing on one spot, in all the instanced meshes under a group. */
export function hideInstancesAt(group: THREE.Object3D, x: number, z: number): void {
  const gone = new THREE.Matrix4().makeScale(0, 0, 0);
  group.traverse((obj) => {
    const mesh = obj as THREE.InstancedMesh;
    if (!mesh.isInstancedMesh) return;
    const m = mesh.instanceMatrix.array;
    for (let i = 0; i < mesh.count; i++) {
      if (Math.abs(m[i * 16 + 12] - x) > 0.01 || Math.abs(m[i * 16 + 14] - z) > 0.01) continue;
      mesh.setMatrixAt(i, gone);
      mesh.instanceMatrix.needsUpdate = true;
    }
  });
}

export interface GeomBuffersLike {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors?: number[];
  indices: number[];
}

/**
 * Splits a large static GeomBuffers into spatial chunks by triangle centroid so Three.js
 * frustum culling and distance/shadow culling operate per-neighborhood instead of city-wide.
 */
export function buildChunkedBufferMeshes(
  buf: GeomBuffersLike,
  material: THREE.Material,
  parent: THREE.Object3D,
  chunkMgr: SpatialChunkManager,
  finalizeFn: (b: GeomBuffersLike, fixWinding?: boolean) => THREE.BufferGeometry,
  options: {
    chunkSize?: number;
    fixWinding?: boolean;
    maxDist: number;
    shadowDist?: number;
    castShadow?: boolean;
    receiveShadow?: boolean;
  }
): THREE.Mesh[] {
  const { positions: P, normals: N, uvs: U, colors: C, indices: I } = buf;
  if (I.length === 0) return [];
  const chunkSize = options.chunkSize ?? CITY_CHUNK_SIZE;
  const hasColors = C !== undefined && C.length > 0;
  const triCount = I.length / 3;
  const vertCount = P.length / 3;

  // Which chunk each triangle is in, and how many each chunk has. Sizes are known before anything is
  // copied, because lists that grow leave a trail of outgrown copies that can fill a phone's memory.
  const chunks = new Map<number, { id: number; key: string; tris: number }>();
  const triChunk = new Int32Array(triCount);
  for (let t = 0; t < triCount; t++) {
    const i0 = I[t * 3] * 3;
    const i1 = I[t * 3 + 1] * 3;
    const i2 = I[t * 3 + 2] * 3;
    const cx = Math.floor((P[i0] + P[i1] + P[i2]) / 3 / chunkSize);
    const cz = Math.floor((P[i0 + 2] + P[i1 + 2] + P[i2 + 2]) / 3 / chunkSize);
    const cell = (cx + 32768) * 65536 + (cz + 32768);
    let chunk = chunks.get(cell);
    if (!chunk) chunks.set(cell, (chunk = { id: chunks.size, key: `${cx},${cz}`, tris: 0 }));
    chunk.tris++;
    triChunk[t] = chunk.id;
  }

  // Triangles sorted by chunk, otherwise in their original order
  const list = [...chunks.values()];
  const next = new Int32Array(list.length);
  for (let c = 1; c < list.length; c++) next[c] = next[c - 1] + list[c - 1].tris;
  const byChunk = new Int32Array(triCount);
  for (let t = 0; t < triCount; t++) byChunk[next[triChunk[t]]++] = t;

  const owner = new Int32Array(vertCount).fill(-1);
  const newIndex = new Int32Array(vertCount);
  const used = new Int32Array(vertCount);

  const meshes: THREE.Mesh[] = [];
  const halfDiag = chunkSize * 0.72;
  let at = 0;
  for (const { id, key, tris } of list) {
    const indices = new Array<number>(tris * 3);
    let n = 0;
    for (let k = 0; k < tris; k++, at++) {
      const t = byChunk[at] * 3;
      for (let v = 0; v < 3; v++) {
        const old = I[t + v];
        if (owner[old] !== id) {
          owner[old] = id;
          newIndex[old] = n;
          used[n++] = old;
        }
        indices[k * 3 + v] = newIndex[old];
      }
    }
    const pick = (from: number[], size: 2 | 3): Float32Array => {
      const out = new Float32Array(n * size);
      for (let i = 0, to = 0; i < n; i++) {
        const o = used[i] * size;
        out[to++] = from[o];
        out[to++] = from[o + 1];
        if (size === 3) out[to++] = from[o + 2];
      }
      return out;
    };
    const part = { positions: pick(P, 3), normals: pick(N, 3), uvs: pick(U, 2), ...(hasColors ? { colors: pick(C, 3) } : {}), indices };
    // Finishers only read these lists, so exact-size arrays do in place of ordinary ones
    const geom = finalizeFn(part as unknown as GeomBuffersLike, options.fixWinding);
    releaseGeometryCpuArraysOnUpload(geom);
    const mesh = new THREE.Mesh(geom, material);
    mesh.castShadow = Boolean(options.castShadow);
    mesh.receiveShadow = Boolean(options.receiveShadow);
    parent.add(mesh);
    const [cx, cz] = getChunkCenter(key, chunkSize);
    chunkMgr.register(
      mesh,
      cx,
      cz,
      halfDiag,
      options.maxDist,
      options.castShadow ? (options.shadowDist ?? 130) : 0
    );
    meshes.push(mesh);
  }

  // Let go of the city-wide lists right away, since other code may still hold on to `buf`
  P.length = N.length = U.length = I.length = 0;
  if (C) C.length = 0;
  return meshes;
}

function getMaterialSignature(mat: THREE.Material): string {
  const m = mat as THREE.MeshStandardMaterial & {
    map?: THREE.Texture | null;
    emissiveMap?: THREE.Texture | null;
    normalMap?: THREE.Texture | null;
    roughnessMap?: THREE.Texture | null;
    alphaMap?: THREE.Texture | null;
    color?: THREE.Color;
    emissive?: THREE.Color;
    emissiveIntensity?: number;
    roughness?: number;
    metalness?: number;
  };
  // Keep any textured or custom-shader material keyed by exact instance/map UUID
  if (m.map || m.emissiveMap || m.normalMap || m.roughnessMap || m.alphaMap) {
    return `tex:${mat.uuid}`;
  }
  const col = m.color ? m.color.getHexString() : 'none';
  const emi = m.emissive ? m.emissive.getHexString() : '000000';
  const emiI = m.emissiveIntensity !== undefined ? Math.round(m.emissiveIntensity * 20) : 0;
  const r = m.roughness !== undefined ? Math.round(m.roughness * 20) : -1;
  const met = m.metalness !== undefined ? Math.round(m.metalness * 20) : -1;
  const op = Math.round(mat.opacity * 20);
  return `flat:${mat.type}:${col}:${emi}:${emiI}:${r}:${met}:${op}:${mat.transparent ? 1 : 0}:${mat.side}:${mat.depthWrite ? 1 : 0}`;
}

/**
 * Traverses a static hierarchy (such as branded storefronts or beach pavilions),
 * bakes world matrices, deduplicates untextured materials by visual signature,
 * and merges meshes within each spatial chunk into 1 draw call per material.
 */
export function batchStaticGroupByMaterial(
  sourceGroup: THREE.Object3D,
  parent: THREE.Object3D,
  chunkMgr: SpatialChunkManager,
  options: {
    chunkSize?: number;
    maxDist: number;
    shadowDist?: number;
  }
): THREE.Mesh[] {
  const chunkSize = options.chunkSize ?? 320;
  sourceGroup.updateMatrixWorld(true);

  interface Bucket {
    chunkKey: string;
    material: THREE.Material;
    geoms: THREE.BufferGeometry[];
    castShadow: boolean;
    receiveShadow: boolean;
  }
  const buckets = new Map<string, Bucket>();
  const leftOvers: THREE.Object3D[] = [];
  const bakedSources: THREE.Mesh[] = [];

  sourceGroup.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    if (
      mesh.userData?.dynamic ||
      (mesh as THREE.InstancedMesh).isInstancedMesh ||
      (mesh as THREE.SkinnedMesh).isSkinnedMesh
    ) {
      leftOvers.push(mesh);
      return;
    }
    if (!mesh.geometry || Array.isArray(mesh.material)) {
      leftOvers.push(mesh);
      return;
    }

    _tmpBox.setFromObject(mesh);
    if (_tmpBox.isEmpty()) return;
    _tmpBox.getCenter(_tmpCenter);
    const chunkKey = getChunkKey(_tmpCenter.x, _tmpCenter.z, chunkSize);
    const matSig = getMaterialSignature(mesh.material);
    const bKey = `${chunkKey}|${matSig}`;

    const raw = mesh.geometry.index ? mesh.geometry.toNonIndexed() : mesh.geometry.clone();
    bakedSources.push(mesh);
    raw.applyMatrix4(mesh.matrixWorld);
    if (!raw.getAttribute('normal')) {
      raw.computeVertexNormals();
    }
    const posAttr = raw.getAttribute('position');
    if (!posAttr || posAttr.count === 0) {
      raw.dispose();
      return;
    }
    if (!raw.getAttribute('uv')) {
      raw.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(posAttr.count * 2), 2));
    }
    // Strip extra optional attributes so mergeGeometries never fails on mismatched schemas
    for (const attrName of Object.keys(raw.attributes)) {
      if (attrName !== 'position' && attrName !== 'normal' && attrName !== 'uv') {
        raw.deleteAttribute(attrName);
      }
    }

    let bucket = buckets.get(bKey);
    if (!bucket) {
      bucket = {
        chunkKey,
        material: mesh.material,
        geoms: [],
        castShadow: mesh.castShadow,
        receiveShadow: mesh.receiveShadow,
      };
      buckets.set(bKey, bucket);
    } else {
      bucket.castShadow = bucket.castShadow || mesh.castShadow;
      bucket.receiveShadow = bucket.receiveShadow || mesh.receiveShadow;
    }
    bucket.geoms.push(raw);
  });

  const created: THREE.Mesh[] = [];
  for (const bucket of buckets.values()) {
    const merged =
      bucket.geoms.length === 1 ? bucket.geoms[0] : mergeGeometries(bucket.geoms, false);
    if (bucket.geoms.length > 1) {
      for (let i = 0; i < bucket.geoms.length; i++) bucket.geoms[i].dispose();
    }
    bucket.geoms.length = 0;
    if (!merged) continue;
    merged.computeBoundingSphere();
    merged.computeBoundingBox();
    releaseGeometryCpuArraysOnUpload(merged);

    const mesh = new THREE.Mesh(merged, bucket.material);
    mesh.castShadow = bucket.castShadow;
    mesh.receiveShadow = bucket.receiveShadow;
    parent.add(mesh);

    const box = merged.boundingBox!;
    box.getCenter(_tmpCenter);
    box.getSize(_tmpSize);
    const radius = Math.hypot(_tmpSize.x, _tmpSize.z) * 0.5;
    chunkMgr.register(
      mesh,
      _tmpCenter.x,
      _tmpCenter.z,
      radius,
      options.maxDist,
      bucket.castShadow ? (options.shadowDist ?? 75) : 0
    );
    created.push(mesh);
  }
  buckets.clear();

  for (const lo of leftOvers) {
    parent.attach(lo);
    _tmpBox.setFromObject(lo);
    if (!_tmpBox.isEmpty()) {
      _tmpBox.getCenter(_tmpCenter);
      _tmpBox.getSize(_tmpSize);
      chunkMgr.register(
        lo,
        _tmpCenter.x,
        _tmpCenter.z,
        Math.hypot(_tmpSize.x, _tmpSize.z) * 0.5,
        options.maxDist,
        options.shadowDist ?? 75
      );
    }
  }

  for (let i = 0; i < bakedSources.length; i++) {
    bakedSources[i].geometry.dispose();
  }
  sourceGroup.clear();

  return created;
}

