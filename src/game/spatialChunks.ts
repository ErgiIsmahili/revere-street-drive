import * as THREE from 'three';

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

export interface ChunkEntry {
  object: THREE.Object3D;
  cx: number;
  cz: number;
  radius: number;
  maxDist: number;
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

  public register(
    object: THREE.Object3D,
    cx: number,
    cz: number,
    radius: number,
    maxDist: number,
    shadowDist = 0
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
      shadowDist,
      shadowMeshes,
      lastShadowOn: true,
    });
    this.forceRefresh = true;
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
      const visible = distSq <= visR * visR;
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
      options.castShadow ? (options.shadowDist ?? 125) : 0
    );
    created.push(inst);
  }

  return created;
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
  if (buf.indices.length === 0) return [];
  const chunkSize = options.chunkSize ?? CITY_CHUNK_SIZE;
  const hasColors = Boolean(buf.colors && buf.colors.length > 0);
  const P = buf.positions;
  const N = buf.normals;
  const U = buf.uvs;
  const C = buf.colors;
  const I = buf.indices;

  interface Bucket {
    buf: GeomBuffersLike;
    remap: Map<number, number>;
  }
  const buckets = new Map<string, Bucket>();

  const copyVert = (bucket: Bucket, oldIdx: number): number => {
    const existing = bucket.remap.get(oldIdx);
    if (existing !== undefined) return existing;
    const nextIdx = bucket.buf.positions.length / 3;
    bucket.remap.set(oldIdx, nextIdx);
    const p3 = oldIdx * 3;
    const u2 = oldIdx * 2;
    bucket.buf.positions.push(P[p3], P[p3 + 1], P[p3 + 2]);
    bucket.buf.normals.push(N[p3], N[p3 + 1], N[p3 + 2]);
    bucket.buf.uvs.push(U[u2], U[u2 + 1]);
    if (hasColors && C && bucket.buf.colors) {
      bucket.buf.colors.push(C[p3], C[p3 + 1], C[p3 + 2]);
    }
    return nextIdx;
  };

  for (let t = 0; t < I.length; t += 3) {
    const i0 = I[t];
    const i1 = I[t + 1];
    const i2 = I[t + 2];
    const cx = (P[i0 * 3] + P[i1 * 3] + P[i2 * 3]) / 3;
    const cz = (P[i0 * 3 + 2] + P[i1 * 3 + 2] + P[i2 * 3 + 2]) / 3;
    const key = getChunkKey(cx, cz, chunkSize);
    let bucket = buckets.get(key);
    if (!bucket) {
      bucket = {
        buf: {
          positions: [],
          normals: [],
          uvs: [],
          ...(hasColors ? { colors: [] } : {}),
          indices: [],
        },
        remap: new Map(),
      };
      buckets.set(key, bucket);
    }
    bucket.buf.indices.push(
      copyVert(bucket, i0),
      copyVert(bucket, i1),
      copyVert(bucket, i2)
    );
  }

  const meshes: THREE.Mesh[] = [];
  const halfDiag = chunkSize * 0.72;
  for (const [key, bucket] of buckets.entries()) {
    const geom = finalizeFn(bucket.buf, options.fixWinding);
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
  return meshes;
}

