import * as THREE from 'three';
import {
  REVERE_CITY,
  REVERE_LANDMARKS,
  BuildingData,
  getCoastXAtZ,
  latLngToWorld,
  snapToNearestRoad,
} from '../data/revereCity';
import {
  FACADE_STYLE_COUNT,
  PHOTO_TINT_BASE_LINEAR,
  PHOTO_TINT_STYLE,
  PHOTO_TINT_STYLE_ALT,
  createBuildingFacadeTextures,
  createOceanShaderMaterial,
  createRadialGradientTexture,
  createRoadAsphaltTexture,
  createSidewalkTexture,
  createStorefrontSignTexture,
  createStripedAwningTexture,
} from './textures';
import aerialMapUrl from '../assets/revere-aerial.jpg';

export type MapLayerMode = 'hybrid' | 'satellite' | 'street';
export type TimeOfDay = 'golden' | 'day' | 'night';

export interface BuildingCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  pts: [number, number][];
  addr?: string;
}

export class SpatialColliderGrid {
  private cellSize = 32;
  private cells = new Map<string, BuildingCollider[]>();

  public add(col: BuildingCollider): void {
    const x0 = Math.floor(col.minX / this.cellSize);
    const x1 = Math.floor(col.maxX / this.cellSize);
    const z0 = Math.floor(col.minZ / this.cellSize);
    const z1 = Math.floor(col.maxZ / this.cellSize);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = `${cx},${cz}`;
        let list = this.cells.get(key);
        if (!list) {
          list = [];
          this.cells.set(key, list);
        }
        list.push(col);
      }
    }
  }

  public getNearestAddress(x: number, z: number): string | null {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    let bestD2 = 34 * 34;
    let bestAddr: string | null = null;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.cells.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (const col of list) {
          if (!col.addr) continue;
          const mx = (col.minX + col.maxX) * 0.5;
          const mz = (col.minZ + col.maxZ) * 0.5;
          const d2 = (x - mx) * (x - mx) + (z - mz) * (z - mz);
          if (d2 < bestD2) {
            bestD2 = d2;
            bestAddr = col.addr;
          }
        }
      }
    }
    return bestAddr;
  }

  public resolveCircle(
    x: number,
    z: number,
    radius: number
  ): { x: number; z: number; hit: boolean; nx: number; nz: number } {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    let rx = x;
    let rz = z;
    let hit = false;
    let hitNx = 0;
    let hitNz = 0;
    const checked = new Set<BuildingCollider>();

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.cells.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (const col of list) {
          if (checked.has(col)) continue;
          checked.add(col);
          if (
            rx + radius < col.minX ||
            rx - radius > col.maxX ||
            rz + radius < col.minZ ||
            rz - radius > col.maxZ
          ) {
            continue;
          }

          const pts = col.pts;
          const n = pts.length;
          let minEdgeDistSq = Infinity;
          let closestX = rx;
          let closestZ = rz;
          let inside = false;

          for (let i = 0, j = n - 1; i < n; j = i++) {
            const xi = pts[i][0];
            const zi = pts[i][1];
            const xj = pts[j][0];
            const zj = pts[j][1];

            if (
              zi > rz !== zj > rz &&
              rx < ((xj - xi) * (rz - zi)) / (zj - zi + 1e-9) + xi
            ) {
              inside = !inside;
            }

            const ex = xj - xi;
            const ez = zj - zi;
            const lenSq = ex * ex + ez * ez;
            let t = 0;
            if (lenSq > 1e-6) {
              t = ((rx - xi) * ex + (rz - zi) * ez) / lenSq;
              if (t < 0) t = 0;
              else if (t > 1) t = 1;
            }
            const px = xi + t * ex;
            const pz = zi + t * ez;
            const dSq = (rx - px) * (rx - px) + (rz - pz) * (rz - pz);
            if (dSq < minEdgeDistSq) {
              minEdgeDistSq = dSq;
              closestX = px;
              closestZ = pz;
            }
          }

          if (inside || minEdgeDistSq < radius * radius) {
            const dist = Math.sqrt(minEdgeDistSq);
            let nx = 0;
            let nz = 0;
            if (dist > 1e-4) {
              nx = (rx - closestX) / dist;
              nz = (rz - closestZ) / dist;
              if (inside) {
                nx = -nx;
                nz = -nz;
              }
            } else {
              nx = 1;
              nz = 0;
            }
            const push = inside ? dist + radius : radius - dist;
            rx += nx * push;
            rz += nz * push;
            hit = true;
            hitNx = nx;
            hitNz = nz;
          }
        }
      }
    }

    return { x: rx, z: rz, hit, nx: hitNx, nz: hitNz };
  }
}

export interface CityWorld {
  group: THREE.Group;
  buildingsGroup: THREE.Group;
  roadsMesh: THREE.Mesh;
  sidewalksMesh: THREE.Mesh;
  aerialGround: THREE.Mesh;
  vectorGround: THREE.Mesh;
  oceanMesh: THREE.Mesh;
  beaconsGroup: THREE.Group;
  lampGlowMaterial: THREE.MeshBasicMaterial;
  buildingMaterials: THREE.MeshStandardMaterial[];
  collider: SpatialColliderGrid;
  checkpointMesh: THREE.Group;
  setMapLayer: (mode: MapLayerMode) => void;
  setTimeAtmosphere: (time: TimeOfDay) => void;
  update: (dt: number, elapsed: number) => void;
}

interface GeomBuffers {
  positions: number[];
  normals: number[];
  uvs: number[];
  colors?: number[];
  indices: number[];
}

function createBuffers(withColors = false): GeomBuffers {
  return {
    positions: [],
    normals: [],
    uvs: [],
    ...(withColors ? { colors: [] } : {}),
    indices: [],
  };
}

function finalizeGeometry(buf: GeomBuffers, fixWinding = false): THREE.BufferGeometry {
  if (fixWinding) {
    // Make every triangle's front face (CCW) agree with its declared outward normal, so
    // single-sided building materials never cull the outside of walls, roofs and boxes.
    const P = buf.positions;
    const N = buf.normals;
    const I = buf.indices;
    for (let t = 0; t < I.length; t += 3) {
      const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
      const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
      const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
      const gx = uy * vz - uz * vy;
      const gy = uz * vx - ux * vz;
      const gz = ux * vy - uy * vx;
      if (gx * N[a] + gy * N[a + 1] + gz * N[a + 2] < 0) {
        const tmp = I[t + 1];
        I[t + 1] = I[t + 2];
        I[t + 2] = tmp;
      }
    }
  }
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  if (buf.colors && buf.colors.length > 0) {
    geom.setAttribute('color', new THREE.Float32BufferAttribute(buf.colors, 3));
  }
  geom.setIndex(buf.indices);
  geom.computeBoundingSphere();
  return geom;
}

function hexToLinearRgb(hex: number): [number, number, number] {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
}

function pushColorVerts(buf: GeomBuffers, count: number, rgb: [number, number, number]): void {
  if (!buf.colors) return;
  for (let i = 0; i < count; i++) {
    buf.colors.push(rgb[0], rgb[1], rgb[2]);
  }
}

function ensureCCW(pts: [number, number][]): [number, number][] {
  let area = 0;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    area += a[0] * b[1] - b[0] * a[1];
  }
  return area > 0 ? pts : [...pts].reverse();
}

function appendOrientedBox(
  buf: GeomBuffers,
  cx: number,
  yBottom: number,
  cz: number,
  tx: number,
  tz: number,
  nx: number,
  nz: number,
  widthAlongT: number,
  height: number,
  depthAlongN: number,
  colorRgb?: [number, number, number],
  uvRect?: [number, number, number, number]
): void {
  const hw = widthAlongT * 0.5;
  const hd = depthAlongN * 0.5;
  const y0 = yBottom;
  const y1 = yBottom + height;

  const c0x = cx - tx * hw - nx * hd;
  const c0z = cz - tz * hw - nz * hd;
  const c1x = cx + tx * hw - nx * hd;
  const c1z = cz + tz * hw - nz * hd;
  const c2x = cx + tx * hw + nx * hd;
  const c2z = cz + tz * hw + nz * hd;
  const c3x = cx - tx * hw + nx * hd;
  const c3z = cz - tz * hw + nz * hd;

  const faces: [number[], number[]][] = [
    [[c0x, y1, c0z, c3x, y1, c3z, c2x, y1, c2z, c1x, y1, c1z], [0, 1, 0]],
    [[c3x, y0, c3z, c2x, y0, c2z, c2x, y1, c2z, c3x, y1, c3z], [nx, 0, nz]],
    [[c1x, y0, c1z, c0x, y0, c0z, c0x, y1, c0z, c1x, y1, c1z], [-nx, 0, -nz]],
    [[c2x, y0, c2z, c1x, y0, c1z, c1x, y1, c1z, c2x, y1, c2z], [tx, 0, tz]],
    [[c0x, y0, c0z, c3x, y0, c3z, c3x, y1, c3z, c0x, y1, c0z], [-tx, 0, -tz]],
  ];

  const [u0, v0, u1, v1] = uvRect ?? [0, 0, 1, 1];
  for (const [verts, norm] of faces) {
    const base = buf.positions.length / 3;
    buf.positions.push(...verts);
    for (let k = 0; k < 4; k++) {
      buf.normals.push(norm[0], norm[1], norm[2]);
    }
    buf.uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
    if (colorRgb) pushColorVerts(buf, 4, colorRgb);
    buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

function appendQuad(
  buf: GeomBuffers,
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  p3: [number, number, number],
  uScale: number,
  vScale: number,
  colorRgb?: [number, number, number],
  outFrom?: [number, number, number]
): void {
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
  const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
  let nx = ay * bz - az * by;
  let ny = az * bx - ax * bz;
  let nz = ax * by - ay * bx;
  let l = Math.hypot(nx, ny, nz) || 1;
  if (outFrom) {
    // Point the normal away from the building's interior (winding is fixed in finalizeGeometry).
    const dx = (p0[0] + p2[0]) * 0.5 - outFrom[0];
    const dy = (p0[1] + p2[1]) * 0.5 - outFrom[1];
    const dz = (p0[2] + p2[2]) * 0.5 - outFrom[2];
    if (nx * dx + ny * dy + nz * dz < 0) l = -l;
  }
  nx /= l; ny /= l; nz /= l;

  const base = buf.positions.length / 3;
  buf.positions.push(...p0, ...p1, ...p2, ...p3);
  buf.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz, nx, ny, nz);
  buf.uvs.push(0, 0, uScale, 0, uScale, vScale, 0, vScale);
  if (colorRgb) pushColorVerts(buf, 4, colorRgb);
  buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function appendTri(
  buf: GeomBuffers,
  p0: [number, number, number],
  p1: [number, number, number],
  p2: [number, number, number],
  colorRgb?: [number, number, number],
  outFrom?: [number, number, number],
  uvTri?: [number, number, number, number, number, number]
): void {
  const ax = p1[0] - p0[0], ay = p1[1] - p0[1], az = p1[2] - p0[2];
  const bx = p2[0] - p0[0], by = p2[1] - p0[1], bz = p2[2] - p0[2];
  let nx = ay * bz - az * by;
  let ny = az * bx - ax * bz;
  let nz = ax * by - ay * bx;
  let l = Math.hypot(nx, ny, nz) || 1;
  if (outFrom) {
    const dx = (p0[0] + p1[0] + p2[0]) / 3 - outFrom[0];
    const dy = (p0[1] + p1[1] + p2[1]) / 3 - outFrom[1];
    const dz = (p0[2] + p1[2] + p2[2]) / 3 - outFrom[2];
    if (nx * dx + ny * dy + nz * dz < 0) l = -l;
  }
  nx /= l; ny /= l; nz /= l;

  const base = buf.positions.length / 3;
  buf.positions.push(...p0, ...p1, ...p2);
  buf.normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
  if (uvTri) {
    buf.uvs.push(...uvTri);
  } else {
    buf.uvs.push(0, 0, 1, 0, 0.5, 0.45);
  }
  if (colorRgb) pushColorVerts(buf, 3, colorRgb);
  buf.indices.push(base, base + 1, base + 2);
}

function createShingleRoofTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#d4d4d4';
  ctx.fillRect(0, 0, 256, 256);

  // Crisp overlapping asphalt roof shingle courses (neutral grayscale so vertexColors tint cleanly!)
  for (let y = 0; y < 256; y += 14) {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, y + 12, 256, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    ctx.fillRect(0, y, 256, 2);
    const off = ((y / 14) % 2) * 14;
    for (let x = off; x < 256; x += 28) {
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(x, y, 2, 14);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

// Authentic Northeast Massachusetts / North Shore siding color palette for homes without a Mapillary photo
const NEW_ENGLAND_SIDING_PALETTE = [
  0xe6e3da, // crisp New England white
  0xd8d2c4, // warm clapboard cream
  0xb9c0c6, // coastal light gray
  0x8e9aa4, // weathered slate gray
  0x76899b, // Cape Cod blue-gray
  0xc8beaa, // sandy beige
  0x9aa698, // muted coastal sage
  0xdfd0a8, // pale butter yellow
  0xa49684, // weathered cedar taupe
  0xb5bcc4, // cool mist gray
  0xc4b09b, // warm driftwood tan
  0x6b7885, // classic Revere charcoal-blue
];

function isPhotoTintStyle(styleIdx: number): boolean {
  return styleIdx === PHOTO_TINT_STYLE || styleIdx === PHOTO_TINT_STYLE_ALT;
}

function pickFacadeStyle(b: BuildingData): number {
  const arch = b.a ?? 3;
  const col = b.c ?? 0;
  if (arch === 0) return 0; // Beachfront tower
  if (arch === 1) return 1; // Brick commercial storefront
  if (arch === 5) return 2; // Brick apartment
  if (arch === 6) return 7; // Detached garage (overhead door + solid siding)

  // Houses with audited Mapillary siding color split between clapboard Colonial & shingle/vinyl multi
  if (b.wc !== undefined) {
    if (arch === 7 && col % 2 === 0) return 6; // Ranch with garage door still keeps ranch layout on half
    return arch === 2 || arch === 4 || col % 2 === 1 ? PHOTO_TINT_STYLE_ALT : PHOTO_TINT_STYLE;
  }

  // Non-audited houses (Point of Pines, Beachmont, West/North Revere): rich authentic Northeast Revere mix!
  if (arch === 7) return col % 3 === 0 ? PHOTO_TINT_STYLE : 6; // Ranch w/ garage door & picture window
  if (arch === 4) return col % 3 === 0 ? 4 : col % 3 === 1 ? PHOTO_TINT_STYLE_ALT : PHOTO_TINT_STYLE; // Cedar shingle Cape + painted Capes
  if (arch === 2) return col % 2 === 0 ? 5 : PHOTO_TINT_STYLE_ALT; // Triple-decker vinyl / shingle
  // Colonial / 2-family mix
  const colonialStyles = [PHOTO_TINT_STYLE, 3, PHOTO_TINT_STYLE_ALT, 5, 4];
  return colonialStyles[col % colonialStyles.length];
}

function appendBuildingArchitecture(
  b: BuildingData,
  styleIdx: number,
  wallBuf: GeomBuffers,
  flatRoofBuf: GeomBuffers,
  pitchedRoofBuf: GeomBuffers,
  trimPorchBuf: GeomBuffers,
  chimneyBrickBuf: GeomBuffers,
  awningBuf: GeomBuffers
): void {
  const pts = ensureCCW(b.p);
  const n = pts.length;
  if (n < 3) return;
  const h = b.h;
  const arch = b.a ?? 3;
  const variant = b.c ?? 0;
  const isStorefrontStyle = arch === 0 || arch === 1;
  const isResidentialAtlas = arch === 2 || arch === 3 || arch === 4 || arch === 6 || arch === 7;
  const roofRgb = hexToLinearRgb(b.rc ?? 0x585d63);

  // Determine per-house linear tint color when using one of the photo-tintable facade batches
  let wallRgb: [number, number, number] | undefined;
  if (isPhotoTintStyle(styleIdx)) {
    const wallHex =
      b.wc !== undefined
        ? b.wc
        : NEW_ENGLAND_SIDING_PALETTE[
            (variant + Math.abs(Math.round(pts[0][0] * 3 + pts[0][1] * 7))) %
              NEW_ENGLAND_SIDING_PALETTE.length
          ];
    wallRgb = hexToLinearRgb(wallHex);
  }

  let cx = 0;
  let cz = 0;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const p of pts) {
    cx += p[0];
    cz += p[1];
    if (p[0] < minX) minX = p[0];
    if (p[0] > maxX) maxX = p[0];
    if (p[1] < minZ) minZ = p[1];
    if (p[1] > maxZ) maxZ = p[1];
  }
  cx /= n;
  cz /= n;
  const spanX = maxX - minX;
  const spanZ = maxZ - minZ;

  const faceDirX = b.f !== undefined ? Math.sin(b.f) : 0;
  const faceDirZ = b.f !== undefined ? Math.cos(b.f) : 1;

  // Pass 1: identify which polygon edge faces the street (front facade gets entry/garage door + front windows;
  // side & rear walls get sparse-window solid siding so houses aren't covered in windows!)
  let frontEdgeIdx = -1;
  let frontEdge: {
    mx: number;
    mz: number;
    tx: number;
    tz: number;
    nx: number;
    nz: number;
    len: number;
  } | null = null;
  let bestFrontScore = -Infinity;

  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const c = pts[(i + 1) % n];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const segLen = Math.hypot(dx, dz);
    if (segLen < 2.6) continue;
    const tx = dx / segLen;
    const tz = dz / segLen;
    const nx = dz / segLen;
    const nz = -dx / segLen;
    const dot = nx * faceDirX + nz * faceDirZ;
    const score = dot * 10 + Math.min(segLen, 14) * 0.25;
    if (score > bestFrontScore) {
      bestFrontScore = score;
      frontEdgeIdx = i;
      frontEdge = {
        mx: (a[0] + c[0]) * 0.5,
        mz: (a[1] + c[1]) * 0.5,
        tx,
        tz,
        nx,
        nz,
        len: segLen,
      };
    }
  }

  // Pass 2: Extruded Walls with front-vs-side UV routing
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const c = pts[(i + 1) % n];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.25) continue;

    const tx = dx / segLen;
    const tz = dz / segLen;
    const nx = dz / segLen;
    const nz = -dx / segLen;

    const baseIdx = wallBuf.positions.length / 3;
    let u0 = 0;
    let u1 = 1;
    let vTop = 1;

    if (isResidentialAtlas) {
      if (i === frontEdgeIdx) {
        // Street-facing front facade: exact 1x atlas left half (door + spaced front windows)
        u0 = 0.005;
        u1 = 0.495;
      } else if (segLen < 3.4) {
        // Short bump-outs / alcoves: pure solid siding strip (zero cut-off windows!)
        u0 = 0.54;
        u1 = 0.68;
      } else {
        // Side & rear walls: atlas right half (85%+ solid siding + 1-2 sparse small windows)
        u0 = 0.505;
        u1 = 0.995;
      }
      // Match canvas floor proportions cleanly without slicing windows in half
      vTop = arch === 6 || arch === 7 ? 0.96 : 1.0;
    } else {
      u0 = 0;
      u1 = Math.max(1, Math.round(segLen / (isStorefrontStyle ? 12.5 : 10.5)));
      vTop = isStorefrontStyle
        ? Math.max(0.85, Math.min(2.2, h / 14.5))
        : Math.max(0.8, Math.round(h / 10.2));
    }

    wallBuf.positions.push(
      a[0], 0, a[1],
      c[0], 0, c[1],
      c[0], h, c[1],
      a[0], h, a[1]
    );
    wallBuf.normals.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    wallBuf.uvs.push(u0, 0, u1, 0, u1, vTop, u0, vTop);
    if (wallRgb) pushColorVerts(wallBuf, 4, wallRgb);
    wallBuf.indices.push(
      baseIdx, baseIdx + 1, baseIdx + 2,
      baseIdx, baseIdx + 2, baseIdx + 3
    );

    // Beachfront Tower projecting 3D concrete balconies
    if (arch === 0 && segLen >= 6 && h >= 14) {
      const bW = Math.min(segLen * 0.72, 16);
      for (let by = 4.2; by < h - 1.5; by += 3.5) {
        appendOrientedBox(
          trimPorchBuf,
          (a[0] + c[0]) * 0.5 + nx * 0.65,
          by,
          (a[1] + c[1]) * 0.5 + nz * 0.65,
          tx,
          tz,
          nx,
          nz,
          bW,
          0.28,
          1.3
        );
      }
    }

    // Brick Commercial / Apartment projecting cornice
    if ((arch === 1 || arch === 5) && segLen >= 3.0) {
      appendOrientedBox(
        trimPorchBuf,
        (a[0] + c[0]) * 0.5 + nx * 0.24,
        h - 0.18,
        (a[1] + c[1]) * 0.5 + nz * 0.24,
        tx,
        tz,
        nx,
        nz,
        segLen + 0.35,
        0.42,
        0.55
      );
    }
  }

  // 2. Street-Facing Architectural Facade Details (Varied Porches, Enclosed Sunrooms, Stoops, Bay Windows, Awnings)
  if (frontEdge) {
    const { mx, mz, tx, tz, nx, nz, len } = frontEdge;

    if (arch === 2) {
      // CLASSIC REVERE TRIPLE-DECKER: Stacked front porches + protruding front 3-story bay window
      const porchW = Math.min(len * 0.48, 4.6);
      const porchD = 1.95;
      const hasBay = len >= 7.0;
      const porchShift = hasBay ? -len * 0.18 : 0;
      const pmx = mx + tx * porchShift;
      const pmz = mz + tz * porchShift;
      const px = pmx + nx * (porchD * 0.5);
      const pz = pmz + nz * (porchD * 0.5);
      const tiers = h >= 9.0 ? 3 : 2;
      const floorH = Math.min(3.15, (h - 0.8) / tiers);

      appendOrientedBox(chimneyBrickBuf, px, 0, pz, tx, tz, nx, nz, porchW, 0.72, porchD);
      appendOrientedBox(
        trimPorchBuf,
        pmx + nx * (porchD + 0.42),
        0,
        pmz + nz * (porchD + 0.42),
        tx,
        tz,
        nx,
        nz,
        1.55,
        0.4,
        0.85
      );

      for (let t = 0; t < tiers; t++) {
        const yFloor = 0.72 + t * floorH;
        appendOrientedBox(trimPorchBuf, px, yFloor, pz, tx, tz, nx, nz, porchW + 0.14, 0.2, porchD + 0.12);
        appendOrientedBox(
          trimPorchBuf,
          pmx + nx * (porchD - 0.08),
          yFloor + 0.78,
          pmz + nz * (porchD - 0.08),
          tx,
          tz,
          nx,
          nz,
          porchW,
          0.14,
          0.12
        );
        for (const s of [-0.46, 0, 0.46]) {
          appendOrientedBox(
            trimPorchBuf,
            pmx + tx * (porchW * s) + nx * (porchD - 0.14),
            yFloor + 0.2,
            pmz + tz * (porchW * s) + nz * (porchD - 0.14),
            tx,
            tz,
            nx,
            nz,
            0.18,
            floorH - 0.2,
            0.18
          );
        }
      }
      const topY = 0.72 + tiers * floorH;
      appendOrientedBox(flatRoofBuf, px, topY, pz, tx, tz, nx, nz, porchW + 0.4, 0.26, porchD + 0.35, roofRgb);

      // Iconic stacked bay window beside the triple-decker porch (samples clean window column)
      if (hasBay) {
        const bayShift = len * 0.22;
        const bmx = mx + tx * bayShift + nx * 0.42;
        const bmz = mz + tz * bayShift + nz * 0.42;
        appendOrientedBox(
          wallBuf,
          bmx,
          0.65,
          bmz,
          tx,
          tz,
          nx,
          nz,
          Math.min(2.5, len * 0.28),
          h - 0.85,
          0.85,
          wallRgb,
          [0.24, 0.04, 0.44, 0.96]
        );
      }
    } else if (arch === 3) {
      // COLONIAL / TWO-FAMILY: 4 distinct Revere front porch variations so houses never look cloned!
      const porchStyle = variant % 4;
      if (porchStyle === 0) {
        // 0: Full-width New England Farmer's Porch with 4 white columns
        const porchW = Math.min(len * 0.72, 6.4);
        const porchD = 1.9;
        const px = mx + nx * (porchD * 0.5);
        const pz = mz + nz * (porchD * 0.5);
        const porchH = Math.min(3.0, h * 0.52);
        appendOrientedBox(chimneyBrickBuf, px, 0, pz, tx, tz, nx, nz, porchW, 0.62, porchD);
        appendOrientedBox(trimPorchBuf, mx + nx * (porchD + 0.36), 0, mz + nz * (porchD + 0.36), tx, tz, nx, nz, 1.5, 0.34, 0.72);
        appendOrientedBox(trimPorchBuf, px, 0.62, pz, tx, tz, nx, nz, porchW + 0.14, 0.15, porchD + 0.12);
        appendOrientedBox(trimPorchBuf, mx + nx * (porchD - 0.08), 1.32, mz + nz * (porchD - 0.08), tx, tz, nx, nz, porchW, 0.11, 0.1);
        for (const s of [-0.46, -0.16, 0.16, 0.46]) {
          appendOrientedBox(trimPorchBuf, mx + tx * (porchW * s) + nx * (porchD - 0.14), 0.77, mz + tz * (porchW * s) + nz * (porchD - 0.14), tx, tz, nx, nz, 0.16, porchH - 0.77, 0.16);
        }
        appendOrientedBox(flatRoofBuf, px, porchH, pz, tx, tz, nx, nz, porchW + 0.42, 0.24, porchD + 0.36, roofRgb);
      } else if (porchStyle === 1) {
        // 1: Classic Revere Enclosed 3-Season Front Sun Porch!
        const porchW = Math.min(len * 0.58, 5.2);
        const porchD = 1.85;
        const px = mx + nx * (porchD * 0.5);
        const pz = mz + nz * (porchD * 0.5);
        const porchH = Math.min(3.05, h * 0.54);
        appendOrientedBox(chimneyBrickBuf, px, 0, pz, tx, tz, nx, nz, porchW, 0.6, porchD);
        appendOrientedBox(wallBuf, px, 0.6, pz, tx, tz, nx, nz, porchW, porchH - 0.6, porchD, wallRgb, [0.54, 0.55, 0.96, 0.96]);
        appendOrientedBox(trimPorchBuf, mx + nx * (porchD + 0.32), 0, mz + nz * (porchD + 0.32), tx, tz, nx, nz, 1.4, 0.36, 0.65);
        appendOrientedBox(flatRoofBuf, px, porchH, pz, tx, tz, nx, nz, porchW + 0.38, 0.25, porchD + 0.34, roofRgb);
      } else if (porchStyle === 2) {
        // 2: Compact Portico Hood + Front Steps (clean Colonial entryway)
        const stoW = Math.min(len * 0.32, 2.5);
        const stoD = 1.25;
        const px = mx + nx * (stoD * 0.5);
        const pz = mz + nz * (stoD * 0.5);
        appendOrientedBox(chimneyBrickBuf, px, 0, pz, tx, tz, nx, nz, stoW, 0.58, stoD);
        appendOrientedBox(trimPorchBuf, mx + nx * (stoD + 0.28), 0, mz + nz * (stoD + 0.28), tx, tz, nx, nz, 1.35, 0.3, 0.58);
        for (const s of [-0.42, 0.42]) {
          appendOrientedBox(trimPorchBuf, mx + tx * (stoW * s) + nx * (stoD - 0.12), 0.58, mz + tz * (stoW * s) + nz * (stoD - 0.12), tx, tz, nx, nz, 0.14, 2.2, 0.14);
        }
        appendOrientedBox(flatRoofBuf, px, 2.78, pz, tx, tz, nx, nz, stoW + 0.36, 0.22, stoD + 0.32, roofRgb);
      } else {
        // 3: Simple Masonry Front Steps (no bulky porch roof)
        appendOrientedBox(chimneyBrickBuf, mx + nx * 0.55, 0, mz + nz * 0.55, tx, tz, nx, nz, 2.1, 0.55, 1.1);
        appendOrientedBox(trimPorchBuf, mx + nx * 1.25, 0, mz + nz * 1.25, tx, tz, nx, nz, 1.5, 0.28, 0.52);
      }
    } else if (arch === 4) {
      // CAPE COD / POINT OF PINES BEACH COTTAGE: cozy stoop or coastal front deck
      if (variant % 3 === 0) {
        // Open coastal wooden front deck + steps
        const deckW = Math.min(len * 0.56, 4.4);
        const deckD = 1.65;
        const px = mx + nx * (deckD * 0.5);
        const pz = mz + nz * (deckD * 0.5);
        appendOrientedBox(trimPorchBuf, px, 0.48, pz, tx, tz, nx, nz, deckW, 0.18, deckD);
        appendOrientedBox(trimPorchBuf, mx + nx * (deckD - 0.08), 1.18, mz + nz * (deckD - 0.08), tx, tz, nx, nz, deckW, 0.1, 0.1);
        appendOrientedBox(trimPorchBuf, mx + nx * (deckD + 0.3), 0, mz + nz * (deckD + 0.3), tx, tz, nx, nz, 1.4, 0.32, 0.62);
      } else {
        // Compact brick front steps + crisp white portico trim
        appendOrientedBox(chimneyBrickBuf, mx + nx * 0.55, 0, mz + nz * 0.55, tx, tz, nx, nz, 2.0, 0.52, 1.1);
        appendOrientedBox(trimPorchBuf, mx + nx * 1.2, 0, mz + nz * 1.2, tx, tz, nx, nz, 1.45, 0.26, 0.52);
      }
    } else if (arch === 7) {
      // POST-WAR RANCH / SPLIT-LEVEL: clean brick entry stoop + low overhang
      appendOrientedBox(chimneyBrickBuf, mx + nx * 0.5, 0, mz + nz * 0.5, tx, tz, nx, nz, 2.2, 0.42, 1.0);
      appendOrientedBox(trimPorchBuf, mx + nx * 1.1, 0, mz + nz * 1.1, tx, tz, nx, nz, 1.5, 0.22, 0.48);
    } else if (arch === 1 && len >= 4.5) {
      const awnW = Math.min(len * 0.78, 12.0);
      appendOrientedBox(awningBuf, mx + nx * 0.85, 3.25, mz + nz * 0.85, tx, tz, nx, nz, awnW, 0.35, 1.65);
    } else if (arch === 5 && len >= 5.0) {
      appendOrientedBox(
        trimPorchBuf,
        mx + nx * 0.85,
        3.3,
        mz + nz * 0.85,
        tx,
        tz,
        nx,
        nz,
        Math.min(len * 0.36, 4.2),
        0.32,
        1.65
      );
    }
  }

  // 3. VARIED NEW ENGLAND ROOFS (Gable, Hip, Twin-Dormer Cape, and Flat with Bracketed Cornice)
  const wantsPitched =
    arch === 3 || arch === 4 || arch === 6 || arch === 7 || (arch === 2 && variant % 3 !== 0);
  // Real Revere mix: ~40% of colonials/ranches/triple-deckers have 4-sided hip roofs instead of gables!
  const wantsHipRoof =
    wantsPitched &&
    ((arch === 7 && variant % 2 === 0) ||
      (arch === 3 && variant % 3 === 1) ||
      (arch === 2 && variant % 3 === 1));

  // Pure solid-siding UV triangle (top-right region of residential atlas -> ZERO sliced windows in gables!)
  const gableUv: [number, number, number, number, number, number] | undefined = isResidentialAtlas
    ? [0.55, 0.68, 0.95, 0.68, 0.75, 0.96]
    : undefined;

  if (wantsPitched && b.ob) {
    const [ocx, ocz, ux, uz, hl, hw] = b.ob;
    const vx = -uz;
    const vz = ux;
    const eaveOver = arch === 6 ? 0.28 : 0.44;
    const ehl = hl + eaveOver;
    const ehw = hw + eaveOver;
    const slopeRatio =
      arch === 4 ? 0.56 : arch === 7 ? 0.28 : arch === 6 ? 0.3 : arch === 2 ? 0.26 : 0.42;
    const ridgeH = Math.min(4.2, Math.max(1.25, hw * slopeRatio));
    const yBase = h - 0.08;
    const yPeak = h + ridgeH;

    const eA: [number, number, number] = [ocx - ux * ehl - vx * ehw, yBase, ocz - uz * ehl - vz * ehw];
    const eB: [number, number, number] = [ocx + ux * ehl - vx * ehw, yBase, ocz + uz * ehl - vz * ehw];
    const eC: [number, number, number] = [ocx + ux * ehl + vx * ehw, yBase, ocz + uz * ehl + vz * ehw];
    const eD: [number, number, number] = [ocx - ux * ehl + vx * ehw, yBase, ocz - uz * ehl + vz * ehw];

    if (wantsHipRoof) {
      // 4-SIDED HIP ROOF (classic Revere 2-family, ranch & hipped triple-decker!)
      const ridgeHalf = Math.max(0.4, ehl - ehw * 0.78);
      const r0: [number, number, number] = [ocx - ux * ridgeHalf, yPeak, ocz - uz * ridgeHalf];
      const r1: [number, number, number] = [ocx + ux * ridgeHalf, yPeak, ocz + uz * ridgeHalf];
      const uRep = Math.max(1, (ehl * 2) / 4.2);
      const vRep = Math.max(1, Math.hypot(ehw, ridgeH) / 3.4);

      appendQuad(pitchedRoofBuf, eA, eB, r1, r0, uRep, vRep, roofRgb, [ocx, h, ocz]);
      appendQuad(pitchedRoofBuf, eC, eD, r0, r1, uRep, vRep, roofRgb, [ocx, h, ocz]);
      appendTri(pitchedRoofBuf, eD, eA, r0, roofRgb, [ocx, h, ocz]);
      appendTri(pitchedRoofBuf, eB, eC, r1, roofRgb, [ocx, h, ocz]);
      appendOrientedBox(trimPorchBuf, ocx, yPeak - 0.05, ocz, ux, uz, vx, vz, ridgeHalf * 2.02, 0.14, 0.2);
    } else {
      // TRUE ORIENTED GABLE ROOF with clean windowless clapboard/shingle gable ends
      const r0: [number, number, number] = [ocx - ux * ehl, yPeak, ocz - uz * ehl];
      const r1: [number, number, number] = [ocx + ux * ehl, yPeak, ocz + uz * ehl];
      const uRep = Math.max(1, (ehl * 2) / 4.2);
      const vRep = Math.max(1, Math.hypot(ehw, ridgeH) / 3.4);

      appendQuad(pitchedRoofBuf, eA, eB, r1, r0, uRep, vRep, roofRgb, [ocx, h, ocz]);
      appendQuad(pitchedRoofBuf, eC, eD, r0, r1, uRep, vRep, roofRgb, [ocx, h, ocz]);
      appendOrientedBox(trimPorchBuf, ocx, yPeak - 0.06, ocz, ux, uz, vx, vz, ehl * 2.01, 0.15, 0.22);

      // Two triangular solid-siding gable end walls (mapped strictly to windowless siding!)
      const gA: [number, number, number] = [ocx - ux * hl - vx * hw, h, ocz - uz * hl - vz * hw];
      const gD: [number, number, number] = [ocx - ux * hl + vx * hw, h, ocz - uz * hl + vz * hw];
      const gR0: [number, number, number] = [ocx - ux * hl, yPeak - 0.05, ocz - uz * hl];
      appendTri(wallBuf, gD, gA, gR0, wallRgb, [ocx, h, ocz], gableUv);

      const gB: [number, number, number] = [ocx + ux * hl - vx * hw, h, ocz + uz * hl - vz * hw];
      const gC: [number, number, number] = [ocx + ux * hl + vx * hw, h, ocz + uz * hl + vz * hw];
      const gR1: [number, number, number] = [ocx + ux * hl, yPeak - 0.05, ocz + uz * hl];
      appendTri(wallBuf, gB, gC, gR1, wallRgb, [ocx, h, ocz], gableUv);

      // Classic Cape Cod / Point of Pines twin roof dormers facing the street!
      if ((arch === 4 || (arch === 3 && variant % 4 === 0)) && hl >= 4.2 && hw >= 3.0) {
        const sideSign = vx * faceDirX + vz * faceDirZ >= 0 ? 1 : -1;
        const dnx = vx * sideSign;
        const dnz = vz * sideSign;
        const dormerOffsets = arch === 4 && hl >= 5.2 ? [-hl * 0.42, hl * 0.42] : [0];
        for (const uOff of dormerOffsets) {
          const dmx = ocx + ux * uOff + vx * (hw * 0.48 * sideSign);
          const dmz = ocz + uz * uOff + vz * (hw * 0.48 * sideSign);
          appendOrientedBox(trimPorchBuf, dmx, h + 0.15, dmz, ux, uz, dnx, dnz, 1.85, ridgeH * 0.58, 1.75);
          appendOrientedBox(
            pitchedRoofBuf,
            dmx,
            h + 0.15 + ridgeH * 0.58,
            dmz,
            ux,
            uz,
            dnx,
            dnz,
            2.15,
            0.22,
            2.0,
            roofRgb
          );
        }
      }
    }

    // Real 3D Massachusetts red-brick chimney on residential homes (not garages)
    if ((arch === 3 || arch === 4 || arch === 7) && variant % 3 !== 2) {
      const chSide = variant % 2 === 0 ? 1 : -1;
      const chimX = ocx + ux * (hl * 0.34 * chSide) + vx * (hw * 0.24);
      const chimZ = ocz + uz * (hl * 0.34 * chSide) + vz * (hw * 0.24);
      appendOrientedBox(chimneyBrickBuf, chimX, h + 0.35, chimZ, ux, uz, vx, vz, 0.76, ridgeH + 0.82, 0.76);
    }
  } else if (wantsPitched && n <= 10 && spanX < 26 && spanZ < 26) {
    // Fallback hip roof for L-shaped / irregular residential footprints, tinted with real aerial roof color!
    const peakH = h + Math.min(3.4, Math.max(1.3, Math.min(spanX, spanZ) * 0.22));
    const eavePts: [number, number][] = pts.map(([px, pz]) => {
      const dx = px - cx;
      const dz = pz - cz;
      const d = Math.hypot(dx, dz) || 1;
      return [px + (dx / d) * 0.38, pz + (dz / d) * 0.38];
    });
    for (let i = 0; i < n; i++) {
      const a = eavePts[i];
      const c = eavePts[(i + 1) % n];
      appendTri(
        pitchedRoofBuf,
        [a[0], h - 0.08, a[1]],
        [cx, peakH, cz],
        [c[0], h - 0.08, c[1]],
        roofRgb,
        [cx, h - 0.5, cz]
      );
    }
  } else {
    // Flat architectural roof (tinted with REAL aerial sampled roof color!) + rooftop penthouses
    const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    const roofBase = flatRoofBuf.positions.length / 3;
    for (const p of pts) {
      flatRoofBuf.positions.push(p[0], h + 0.05, p[1]);
      flatRoofBuf.normals.push(0, 1, 0);
      flatRoofBuf.uvs.push(p[0] * 0.08, p[1] * 0.08);
    }
    pushColorVerts(flatRoofBuf, pts.length, roofRgb);
    for (const f of faces) {
      flatRoofBuf.indices.push(roofBase + f[0], roofBase + f[2], roofBase + f[1]);
    }

    if (arch === 2) {
      // Classic Boston/Revere flat-roof triple-decker overhanging bracketed wood cornice!
      appendOrientedBox(trimPorchBuf, cx, h - 0.14, cz, 1, 0, 0, 1, spanX * 1.02, 0.26, spanZ * 1.02);
    } else if (h >= 11 && spanX > 13 && spanZ > 13) {
      appendOrientedBox(
        flatRoofBuf,
        cx,
        h + 0.05,
        cz,
        1,
        0,
        0,
        1,
        Math.min(7.5, spanX * 0.34),
        Math.min(3.4, h * 0.14),
        Math.min(6.5, spanZ * 0.34),
        roofRgb
      );
    }
  }
}

function buildRoadsAndSidewalks(): { roadsMesh: THREE.Mesh; sidewalksMesh: THREE.Mesh } {
  const roadBuf = createBuffers();
  const walkBuf = createBuffers();

  for (const road of REVERE_CITY.roads) {
    const pts = road.p;
    if (pts.length < 2) continue;
    const halfW = road.w * 0.5;
    const y = road.t === 0 ? 0.14 : road.t === 1 ? 0.12 : 0.09;
    const addSidewalk = road.t <= 1;
    const walkHalfW = halfW + 2.6;

    let distAcc = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0];
      const az = pts[i][1];
      const bx = pts[i + 1][0];
      const bz = pts[i + 1][1];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;

      const px = (-dz / len) * halfW;
      const pz = (dx / len) * halfW;
      const base = roadBuf.positions.length / 3;
      const v0 = distAcc / 14;
      const v1 = (distAcc + len) / 14;
      distAcc += len;

      roadBuf.positions.push(
        ax - px, y, az - pz,
        ax + px, y, az + pz,
        bx + px, y, bz + pz,
        bx - px, y, bz - pz
      );
      roadBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      roadBuf.uvs.push(0, v0, 1, v0, 1, v1, 0, v1);
      roadBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);

      if (addSidewalk) {
        const wpx = (-dz / len) * walkHalfW;
        const wpz = (dx / len) * walkHalfW;
        const wb = walkBuf.positions.length / 3;
        walkBuf.positions.push(
          ax - wpx, 0.06, az - wpz,
          ax + wpx, 0.06, az + wpz,
          bx + wpx, 0.06, bz + wpz,
          bx - wpx, 0.06, bz - wpz
        );
        walkBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        walkBuf.uvs.push(0, v0 * 2, 2, v0 * 2, 2, v1 * 2, 0, v1 * 2);
        walkBuf.indices.push(wb, wb + 1, wb + 2, wb, wb + 2, wb + 3);
      }
    }
  }

  const { map: roadMap, roughnessMap: roadRoughMap } = createRoadAsphaltTexture();
  const roadsMesh = new THREE.Mesh(
    finalizeGeometry(roadBuf),
    new THREE.MeshStandardMaterial({
      map: roadMap,
      roughnessMap: roadRoughMap,
      roughness: 1.0,
      metalness: 0.16,
      envMapIntensity: 1.4,
      transparent: true,
      opacity: 0.56,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  roadsMesh.receiveShadow = true;

  const sidewalksMesh = new THREE.Mesh(
    finalizeGeometry(walkBuf),
    new THREE.MeshStandardMaterial({
      map: createSidewalkTexture(),
      roughness: 0.94,
      metalness: 0.02,
      transparent: true,
      opacity: 0.52,
    })
  );
  sidewalksMesh.receiveShadow = true;

  return { roadsMesh, sidewalksMesh };
}

function buildRealRevereStorefronts(parent: THREE.Group): void {
  const awningTex = createStripedAwningTexture();
  const awningGeom = new THREE.BoxGeometry(7.2, 0.16, 2.2);
  const signGeom = new THREE.PlaneGeometry(7.4, 1.85);
  const backingGeom = new THREE.BoxGeometry(7.6, 2.0, 0.22);
  const backingMat = new THREE.MeshStandardMaterial({ color: 0x1a1f26, roughness: 0.6 });

  for (const poi of REVERE_CITY.pois) {
    const snapped = snapToNearestRoad(poi.x, poi.z, false);
    const dx = snapped.x - poi.x;
    const dz = snapped.z - poi.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 2 || dist > 65) continue;

    const ux = dx / dist;
    const uz = dz / dist;
    const pullFromRoad = Math.min(dist, 9.5);
    const sx = snapped.x - ux * pullFromRoad;
    const sz = snapped.z - uz * pullFromRoad;
    const faceAngle = Math.atan2(ux, uz);

    const { map, awningColor } = createStorefrontSignTexture(poi.name, poi.kind);
    const signMat = new THREE.MeshBasicMaterial({ map });

    const holder = new THREE.Group();
    holder.position.set(sx, 0, sz);
    holder.rotation.y = faceAngle;

    const box = new THREE.Mesh(backingGeom, backingMat);
    box.position.set(0, 4.45, 0);
    const faceFront = new THREE.Mesh(signGeom, signMat);
    faceFront.position.set(0, 4.45, 0.13);
    const faceBack = new THREE.Mesh(signGeom, signMat);
    faceBack.position.set(0, 4.45, -0.13);
    faceBack.rotation.y = Math.PI;
    holder.add(box, faceFront, faceBack);

    const awningMat = new THREE.MeshStandardMaterial({
      color: awningColor,
      map: awningTex,
      roughness: 0.85,
    });
    const awning = new THREE.Mesh(awningGeom, awningMat);
    awning.position.set(0, 3.15, 0.95);
    awning.rotation.x = 0.34;
    awning.castShadow = true;
    holder.add(awning);

    const postGeom = new THREE.CylinderGeometry(0.08, 0.09, 3.4, 6);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x262c34, metalness: 0.5 });
    for (const side of [-3.5, 3.5]) {
      const post = new THREE.Mesh(postGeom, postMat);
      post.position.set(side, 1.7, 0);
      holder.add(post);
    }

    parent.add(holder);
  }
}

function buildRevereBeachPavilions(parent: THREE.Group): void {
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0xe6dfd0, roughness: 0.82 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x9b4636, roughness: 0.72 });
  const trimMat = new THREE.MeshStandardMaterial({ color: 0xc9bfa8, roughness: 0.75 });

  // Historic Revere Beach pavilions + Point of Pines waterfront pavilion (exact real lat/lng)
  const pavilionGeo: [number, number, number][] = [
    [42.4046, -70.9906, 0.14], // South Revere Beach Pavilion
    [42.4084, -70.9904, 0.04], // Shirley Ave / Central Pavilion
    [42.4126, -70.9896, -0.14], // Wonderland / Bandstand Pavilion
    [42.4182, -70.9866, -0.26], // Oak Island Pavilion
    [42.4416, -70.9646, -0.35], // Point of Pines Waterfront Gazebo
  ];

  for (const [lat, lng, rotY] of pavilionGeo) {
    const { x: px, z: pz } = latLngToWorld(lat, lng);
    const pav = new THREE.Group();
    pav.position.set(px, 0, pz);
    pav.rotation.y = rotY;

    const deck = new THREE.Mesh(new THREE.BoxGeometry(10, 0.65, 28), stoneMat);
    deck.position.y = 0.32;
    deck.receiveShadow = true;
    pav.add(deck);

    const colGeom = new THREE.CylinderGeometry(0.32, 0.38, 4.4, 8);
    for (let z = -11; z <= 11; z += 4.4) {
      for (const x of [-4.0, 4.0]) {
        const col = new THREE.Mesh(colGeom, stoneMat);
        col.position.set(x, 2.75, z);
        col.castShadow = true;
        pav.add(col);
      }
    }

    const beam = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.7, 25.5), trimMat);
    beam.position.y = 5.1;
    pav.add(beam);

    const roof = new THREE.Mesh(new THREE.ConeGeometry(7.2, 2.6, 4), roofMat);
    roof.rotation.y = Math.PI / 4;
    roof.scale.set(1.0, 1.0, 2.65);
    roof.position.y = 6.7;
    roof.castShadow = true;
    pav.add(roof);

    parent.add(pav);
  }

  const railBuf = createBuffers();
  for (const seg of REVERE_CITY.railways) {
    for (let i = 0; i < seg.length - 1; i++) {
      const a = seg[i];
      const b = seg[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.2) continue;
      const px = (-dz / len) * 1.4;
      const pz = (dx / len) * 1.4;
      const base = railBuf.positions.length / 3;
      railBuf.positions.push(
        a[0] - px, 0.16, a[1] - pz,
        a[0] + px, 0.16, a[1] + pz,
        b[0] + px, 0.16, b[1] + pz,
        b[0] - px, 0.16, b[1] - pz
      );
      railBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      railBuf.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
      railBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }
  if (railBuf.indices.length > 0) {
    parent.add(
      new THREE.Mesh(
        finalizeGeometry(railBuf),
        new THREE.MeshStandardMaterial({ color: 0x5c6470, roughness: 0.5, metalness: 0.65 })
      )
    );
  }

  // MBTA Blue Line stations: Wonderland, Revere Beach, Beachmont
  const mbtaBlue = new THREE.MeshStandardMaterial({ color: 0x003da5, roughness: 0.4 });
  const stationSteel = new THREE.MeshStandardMaterial({ color: 0xdbe2ea, roughness: 0.45, metalness: 0.5 });
  const stationGeo: [number, number, number][] = [
    [42.4134, -70.9917, -0.18], // Wonderland Station
    [42.4078, -70.9926, 0.08], // Revere Beach Station
    [42.3975, -70.9923, 0.16], // Beachmont Station
  ];
  for (const [lat, lng, rot] of stationGeo) {
    const { x: sx, z: sz } = latLngToWorld(lat, lng);
    const canopy = new THREE.Group();
    canopy.position.set(sx, 0, sz);
    canopy.rotation.y = rot;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(10, 0.45, 34), stationSteel);
    roof.position.y = 5.4;
    const band = new THREE.Mesh(new THREE.BoxGeometry(10.2, 0.55, 34.2), mbtaBlue);
    band.position.y = 5.05;
    canopy.add(roof, band);
    for (let z = -12; z <= 12; z += 8) {
      const pillar = new THREE.Mesh(new THREE.BoxGeometry(0.45, 5.2, 0.45), stationSteel);
      pillar.position.set(0, 2.6, z);
      canopy.add(pillar);
    }
    parent.add(canopy);
  }
}

function buildIntersections(parent: THREE.Group): {
  redMat: THREE.MeshBasicMaterial;
  yellowMat: THREE.MeshBasicMaterial;
  greenMat: THREE.MeshBasicMaterial;
} {
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x2a313a, metalness: 0.65, roughness: 0.4 });
  const boxMat = new THREE.MeshStandardMaterial({ color: 0x181c20, roughness: 0.7 });
  const redMat = new THREE.MeshBasicMaterial({ color: 0x3f0a0a });
  const yellowMat = new THREE.MeshBasicMaterial({ color: 0x423007 });
  const greenMat = new THREE.MeshBasicMaterial({ color: 0x22c55e });
  const stripeMat = new THREE.MeshBasicMaterial({ color: 0xf1f5f9, transparent: true, opacity: 0.85 });

  const geoSpots: [number, number][] = [
    [42.4076, -70.9913], // Revere Beach Blvd & Shirley Ave
    [42.4134, -70.9905], // Revere Beach Blvd & Wonderland
    [42.4084, -71.0124], // Broadway & City Hall
    [42.4094, -71.0019], // Bell Circle Rotary
    [42.4079, -70.9938], // Shirley Ave & Ocean Ave
    [42.3976, -70.9917], // Beachmont Square
    [42.4375, -70.9718], // Carey Circle (Point of Pines entrance)
    [42.4258, -70.9845], // Oak Island / Revere Beach Blvd
    [42.4202, -71.0218], // Squire Rd / Northgate
    [42.4086, -71.0072], // Beach St & Library
  ];

  for (const [lat, lng] of geoSpots) {
    const { x: ix, z: iz } = latLngToWorld(lat, lng);
    const snapped = snapToNearestRoad(ix, iz, true);
    const inter = new THREE.Group();
    inter.position.set(snapped.x, 0, snapped.z);
    inter.rotation.y = -snapped.heading;

    for (let s = -4.2; s <= 4.2; s += 1.4) {
      const stripe = new THREE.Mesh(new THREE.PlaneGeometry(0.65, 3.2), stripeMat);
      stripe.rotation.x = -Math.PI / 2;
      stripe.position.set(s, 0.17, 5.5);
      inter.add(stripe);
    }

    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 6.4, 8), poleMat);
    mast.position.set(6.2, 3.2, 3.2);
    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 6.4, 8), poleMat);
    arm.rotation.z = Math.PI / 2;
    arm.position.set(3.2, 6.1, 3.2);
    const housing = new THREE.Mesh(new THREE.BoxGeometry(0.55, 1.5, 0.45), boxMat);
    housing.position.set(0.8, 5.75, 3.2);

    const bulbGeom = new THREE.SphereGeometry(0.16, 8, 8);
    const rLamp = new THREE.Mesh(bulbGeom, redMat);
    rLamp.position.set(0.8, 6.22, 3.44);
    const yLamp = new THREE.Mesh(bulbGeom, yellowMat);
    yLamp.position.set(0.8, 5.75, 3.44);
    const gLamp = new THREE.Mesh(bulbGeom, greenMat);
    gLamp.position.set(0.8, 5.28, 3.44);

    inter.add(mast, arm, housing, rLamp, yLamp, gLamp);
    parent.add(inter);
  }

  return { redMat, yellowMat, greenMat };
}

function buildStreetProps(parent: THREE.Group): void {
  const hydrantSpots: [number, number][] = [];
  for (const road of REVERE_CITY.roads) {
    if (road.t > 1) continue;
    const pts = road.p;
    for (let i = 0; i < pts.length - 1 && hydrantSpots.length < 220; i += 4) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 12) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const off = road.w * 0.5 + 1.4;
      hydrantSpots.push([a[0] + nx * off, a[1] + nz * off]);
    }
  }

  if (hydrantSpots.length > 0) {
    const hyds = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.18, 0.22, 0.82, 8),
      new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.45, metalness: 0.25 }),
      hydrantSpots.length
    );
    const dummy = new THREE.Object3D();
    hydrantSpots.forEach(([x, z], i) => {
      dummy.position.set(x, 0.42, z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      hyds.setMatrixAt(i, dummy.matrix);
    });
    parent.add(hyds);
  }

  // Promenade benches curving cleanly along Revere Beach -> Oak Island -> Point of Pines!
  const benchCount = 52;
  const benches = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.75, 0.55, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.85 }),
    benchCount
  );
  const dummy = new THREE.Object3D();
  for (let i = 0; i < benchCount; i++) {
    const z = -2750 + i * 98;
    const x = getCoastXAtZ(z) - 52;
    dummy.position.set(x, 0.35, z);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    benches.setMatrixAt(i, dummy.matrix);
  }
  parent.add(benches);
}

function buildParkedCars(parent: THREE.Group): void {
  const spots: [number, number, number][] = [];
  for (const road of REVERE_CITY.roads) {
    if (road.t > 1) continue;
    const pts = road.p;
    for (let i = 0; i < pts.length - 1 && spots.length < 220; i += 2) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 16) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const offset = road.w * 0.5 + 0.55;
      const side = spots.length % 2 === 0 ? 1 : -1;
      spots.push([
        (a[0] + b[0]) * 0.5 + nx * offset * side,
        (a[1] + b[1]) * 0.5 + nz * offset * side,
        Math.atan2(dx, -dz),
      ]);
    }
  }

  const count = spots.length;
  if (count === 0) return;

  const bodies = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.85, 0.72, 4.1),
    new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.35 }),
    count
  );
  const cabins = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1.56, 0.52, 2.0),
    new THREE.MeshStandardMaterial({ color: 0x1c2733, roughness: 0.18, metalness: 0.75 }),
    count
  );

  const palette = [0x3b4856, 0xcbd5e1, 0x1e293b, 0x7f1d1d, 0x264653, 0xe2e8f0, 0x475569];
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  spots.forEach(([x, z, ang], i) => {
    dummy.position.set(x, 0.58, z);
    dummy.rotation.set(0, -ang, 0);
    dummy.updateMatrix();
    bodies.setMatrixAt(i, dummy.matrix);
    col.setHex(palette[i % palette.length]);
    bodies.setColorAt(i, col);

    dummy.position.set(x, 1.18, z);
    dummy.updateMatrix();
    cabins.setMatrixAt(i, dummy.matrix);
  });

  bodies.instanceMatrix.needsUpdate = true;
  if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
  cabins.instanceMatrix.needsUpdate = true;
  parent.add(bodies, cabins);
}

function buildStreetlights(
  parent: THREE.Group,
  lampGlowMaterial: THREE.MeshBasicMaterial
): THREE.MeshBasicMaterial {
  const lampPositions: [number, number, number][] = [];
  for (const road of REVERE_CITY.roads) {
    if (road.t > 1) continue;
    const pts = road.p;
    let accum = 0;
    const spacing = road.t === 0 ? 52 : 38;
    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0];
      const az = pts[i][1];
      const bx = pts[i + 1][0];
      const bz = pts[i + 1][1];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 1) continue;
      const nx = -dz / len;
      const nz = dx / len;
      const offset = road.w * 0.5 + 2.0;

      let d = spacing - (accum % spacing);
      while (d < len && lampPositions.length < 750) {
        const t = d / len;
        const side = lampPositions.length % 2 === 0 ? 1 : -1;
        lampPositions.push([
          ax + dx * t + nx * offset * side,
          az + dz * t + nz * offset * side,
          Math.atan2(dx, -dz),
        ]);
        d += spacing;
      }
      accum += len;
    }
  }

  const lampPoolMat = new THREE.MeshBasicMaterial({
    map: createRadialGradientTexture(
      'rgba(255, 214, 140, 0.92)',
      'rgba(255, 168, 76, 0.34)',
      'rgba(255, 128, 36, 0)'
    ),
    transparent: true,
    opacity: 0.24,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });

  const count = lampPositions.length;
  if (count === 0) return lampPoolMat;

  const poles = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.1, 0.15, 7.2, 6),
    new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.45, metalness: 0.72 }),
    count
  );
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.42, 8, 8), lampGlowMaterial, count);
  const poolGeom = new THREE.PlaneGeometry(14.5, 14.5);
  poolGeom.rotateX(-Math.PI / 2);
  const pools = new THREE.InstancedMesh(poolGeom, lampPoolMat, count);

  const dummy = new THREE.Object3D();
  lampPositions.forEach(([x, z, ang], i) => {
    dummy.position.set(x, 3.6, z);
    dummy.rotation.set(0, ang, 0);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 7.25, z);
    dummy.updateMatrix();
    bulbs.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 0.17, z);
    dummy.rotation.set(0, 0, 0);
    dummy.updateMatrix();
    pools.setMatrixAt(i, dummy.matrix);
  });

  poles.instanceMatrix.needsUpdate = true;
  bulbs.instanceMatrix.needsUpdate = true;
  pools.instanceMatrix.needsUpdate = true;
  parent.add(poles, bulbs, pools);
  return lampPoolMat;
}

function buildParkTrees(parent: THREE.Group): void {
  const spots: [number, number, number][] = [];
  let seed = 9001;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (const poly of REVERE_CITY.parks) {
    if (poly.length < 3) continue;
    let cx = 0;
    let cz = 0;
    for (const p of poly) {
      cx += p[0];
      cz += p[1];
    }
    cx /= poly.length;
    cz /= poly.length;
    const count = Math.min(8, Math.max(2, Math.floor(poly.length / 2)));
    for (let i = 0; i < count && spots.length < 520; i++) {
      const p = poly[Math.floor(rand() * poly.length)];
      const mix = 0.25 + rand() * 0.55;
      spots.push([cx + (p[0] - cx) * mix, cz + (p[1] - cz) * mix, 0.78 + rand() * 0.65]);
    }
  }

  for (let z = -2800; z <= 2600 && spots.length < 620; z += 75) {
    spots.push([getCoastXAtZ(z) - 60 + (rand() - 0.5) * 8, z, 0.8 + rand() * 0.45]);
  }

  const count = spots.length;
  if (count === 0) return;

  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.22, 0.34, 3.1, 6),
    new THREE.MeshStandardMaterial({ color: 0x544030, roughness: 0.94 }),
    count
  );
  const canopies = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(2.55, 1),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84 }),
    count
  );
  const canopiesTop = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(1.9, 1),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8 }),
    count
  );

  const foliagePalette = [0x356942, 0x457b4a, 0x2d5a3b, 0x568247, 0x3e7149];
  const topPalette = [0x4c8952, 0x5f9655, 0x3e754a, 0x709950, 0x528b59];
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  spots.forEach(([x, z, scale], i) => {
    dummy.position.set(x, 1.55 * scale, z);
    dummy.scale.set(scale, scale, scale);
    dummy.rotation.set(0, i * 0.9, 0);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 4.05 * scale, z);
    dummy.scale.set(scale * 1.18, scale * 0.96, scale * 1.18);
    dummy.updateMatrix();
    canopies.setMatrixAt(i, dummy.matrix);
    col.setHex(foliagePalette[i % foliagePalette.length]);
    canopies.setColorAt(i, col);

    const ang = i * 1.7;
    dummy.position.set(
      x + Math.cos(ang) * 0.65 * scale,
      5.55 * scale,
      z + Math.sin(ang) * 0.65 * scale
    );
    dummy.scale.set(scale * 1.02, scale * 0.92, scale * 1.02);
    dummy.updateMatrix();
    canopiesTop.setMatrixAt(i, dummy.matrix);
    col.setHex(topPalette[i % topPalette.length]);
    canopiesTop.setColorAt(i, col);
  });

  trunks.instanceMatrix.needsUpdate = true;
  canopies.instanceMatrix.needsUpdate = true;
  canopiesTop.instanceMatrix.needsUpdate = true;
  if (canopies.instanceColor) canopies.instanceColor.needsUpdate = true;
  if (canopiesTop.instanceColor) canopiesTop.instanceColor.needsUpdate = true;
  parent.add(trunks, canopies, canopiesTop);
}

function buildLandmarkBeacons(): THREE.Group {
  const group = new THREE.Group();
  const ringGeom = new THREE.TorusGeometry(4.5, 0.3, 10, 28);
  const beamGeom = new THREE.CylinderGeometry(0.3, 1.4, 42, 10, 1, true);
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.65 });
  const beamMat = new THREE.MeshBasicMaterial({
    color: 0x38bdf8,
    transparent: true,
    opacity: 0.14,
    side: THREE.DoubleSide,
    depthWrite: false,
  });

  for (const lm of REVERE_LANDMARKS) {
    const holder = new THREE.Group();
    holder.position.set(lm.x, 0, lm.z);
    const ring = new THREE.Mesh(ringGeom, ringMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.55;
    const beam = new THREE.Mesh(beamGeom, beamMat);
    beam.position.y = 21;
    holder.add(ring, beam);
    group.add(holder);
  }
  return group;
}

function buildCheckpointGate(): THREE.Group {
  const group = new THREE.Group();
  const outerRing = new THREE.Mesh(
    new THREE.TorusGeometry(8.5, 0.55, 12, 36),
    new THREE.MeshBasicMaterial({ color: 0xf5b942, transparent: true, opacity: 0.92 })
  );
  outerRing.rotation.x = Math.PI / 2;
  outerRing.position.y = 0.8;

  const column = new THREE.Mesh(
    new THREE.CylinderGeometry(7.2, 8.2, 42, 24, 1, true),
    new THREE.MeshBasicMaterial({
      color: 0xf5b942,
      transparent: true,
      opacity: 0.22,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  column.position.y = 21;

  const halo = new THREE.Mesh(
    new THREE.TorusGeometry(7.5, 0.4, 10, 32),
    new THREE.MeshBasicMaterial({ color: 0xfff3c4, transparent: true, opacity: 0.85 })
  );
  halo.rotation.x = Math.PI / 2;
  halo.position.y = 9.5;

  group.add(outerRing, column, halo);
  group.visible = false;
  return group;
}

export async function buildRevereWorld(
  renderer: THREE.WebGLRenderer,
  onProgress?: (pct: number, label: string) => void
): Promise<CityWorld> {
  const group = new THREE.Group();
  const { worldW, worldD } = REVERE_CITY.meta;

  onProgress?.(16, 'Loading 2023 MassGIS aerial orthophotos of Revere…');

  const loader = new THREE.TextureLoader();
  const aerialTex = await new Promise<THREE.Texture>((resolve) => {
    loader.load(
      aerialMapUrl,
      (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = Math.min(16, renderer.capabilities.getMaxAnisotropy());
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        resolve(tex);
      },
      undefined,
      () => {
        const c = document.createElement('canvas');
        c.width = 4;
        c.height = 4;
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#36423a';
        ctx.fillRect(0, 0, 4, 4);
        resolve(new THREE.CanvasTexture(c));
      }
    );
  });

  const aerialGround = new THREE.Mesh(
    new THREE.PlaneGeometry(worldW, worldD),
    new THREE.MeshStandardMaterial({ map: aerialTex, roughness: 0.94, metalness: 0.02 })
  );
  aerialGround.rotation.x = -Math.PI / 2;
  aerialGround.receiveShadow = true;
  group.add(aerialGround);

  const vectorGround = new THREE.Mesh(
    new THREE.PlaneGeometry(worldW, worldD),
    new THREE.MeshStandardMaterial({ color: 0x202830, roughness: 0.95, metalness: 0.02 })
  );
  vectorGround.rotation.x = -Math.PI / 2;
  vectorGround.position.y = -0.02;
  vectorGround.visible = false;
  group.add(vectorGround);

  const westSkirt = new THREE.Mesh(
    new THREE.PlaneGeometry(14000, 14000),
    new THREE.MeshStandardMaterial({ color: 0x2b3634, roughness: 1.0 })
  );
  westSkirt.rotation.x = -Math.PI / 2;
  westSkirt.position.set(-2200, -0.35, 0);
  group.add(westSkirt);

  // Build curving ocean ribbon east of Revere's actual shoreline (Beachmont -> Revere Beach -> Oak Island -> Point of Pines)
  const oceanShader = createOceanShaderMaterial();
  oceanShader.uniforms.uShoreX.value = worldW / 2 - 40;
  const oceanBuf = createBuffers();
  const coastSteps = 44;
  const zMin = -worldD * 0.5 - 2400;
  const zMax = worldD * 0.5 + 2400;
  const oceanEastX = worldW * 0.5 + 5200;
  for (let i = 0; i < coastSteps; i++) {
    const za = zMin + ((zMax - zMin) * i) / coastSteps;
    const zb = zMin + ((zMax - zMin) * (i + 1)) / coastSteps;
    const xa = getCoastXAtZ(za) + 22;
    const xb = getCoastXAtZ(zb) + 22;
    const base = oceanBuf.positions.length / 3;
    oceanBuf.positions.push(
      xa, -0.14, za,
      oceanEastX, -0.14, za,
      oceanEastX, -0.14, zb,
      xb, -0.14, zb
    );
    oceanBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    oceanBuf.uvs.push(0, i, 1, i, 1, i + 1, 0, i + 1);
    oceanBuf.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const oceanMesh = new THREE.Mesh(finalizeGeometry(oceanBuf, true), oceanShader.material);
  group.add(oceanMesh);

  onProgress?.(
    42,
    `Constructing ${REVERE_CITY.buildings.length.toLocaleString()} Revere & Point of Pines homes…`
  );

  const buildingsGroup = new THREE.Group();
  const wallBatches: GeomBuffers[] = Array.from({ length: FACADE_STYLE_COUNT }, (_, s) =>
    createBuffers(isPhotoTintStyle(s))
  );
  const flatRoofBuf = createBuffers(true);
  const pitchedRoofBuf = createBuffers(true);
  const trimPorchBuf = createBuffers(false);
  const chimneyBrickBuf = createBuffers(false);
  const awningBuf = createBuffers(false);
  const collider = new SpatialColliderGrid();

  for (const b of REVERE_CITY.buildings) {
    const styleIdx = pickFacadeStyle(b);
    appendBuildingArchitecture(
      b,
      styleIdx,
      wallBatches[styleIdx],
      flatRoofBuf,
      pitchedRoofBuf,
      trimPorchBuf,
      chimneyBrickBuf,
      awningBuf
    );

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const p of b.p) {
      if (p[0] < minX) minX = p[0];
      if (p[0] > maxX) maxX = p[0];
      if (p[1] < minZ) minZ = p[1];
      if (p[1] > maxZ) maxZ = p[1];
    }
    collider.add({ minX, maxX, minZ, maxZ, pts: b.p, addr: b.ad });
  }

  const buildingMaterials: THREE.MeshStandardMaterial[] = [];
  for (let s = 0; s < FACADE_STYLE_COUNT; s++) {
    if (wallBatches[s].indices.length === 0) continue;
    const { map, emissiveMap, roughnessMap } = createBuildingFacadeTextures(s);
    const mat = new THREE.MeshStandardMaterial({
      map,
      roughnessMap,
      emissive: new THREE.Color(0xffd28c),
      emissiveMap,
      emissiveIntensity: 0.62,
      roughness: 1.0,
      metalness: s === 0 ? 0.36 : 0.14,
      envMapIntensity: s === 0 ? 1.45 : 1.15,
    });
    if (isPhotoTintStyle(s)) {
      // Per-house siding color (Mapillary street-photo audit or North Shore coastal palette),
      // applied only where the roughness map's red channel flags siding (windows, trim & doors keep their colors).
      mat.vertexColors = true;
      mat.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          '#include <color_fragment>',
          `#ifdef USE_COLOR
             float sidingMask = texture2D(roughnessMap, vRoughnessMapUv).r;
             diffuseColor.rgb *= mix(vec3(1.0), vColor * ${(1 / PHOTO_TINT_BASE_LINEAR).toFixed(4)}, sidingMask);
           #endif`
        );
      };
    }
    buildingMaterials.push(mat);
    const mesh = new THREE.Mesh(finalizeGeometry(wallBatches[s], true), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    buildingsGroup.add(mesh);
  }

  // Vertex-colored flat & shingle gable roofs matching each house's REAL MassGIS 2023 roof color!
  const flatRoofMesh = new THREE.Mesh(
    finalizeGeometry(flatRoofBuf, true),
    new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.9,
      metalness: 0.05,
    })
  );
  flatRoofMesh.receiveShadow = true;
  buildingsGroup.add(flatRoofMesh);

  if (pitchedRoofBuf.indices.length > 0) {
    const pitchedRoofMesh = new THREE.Mesh(
      finalizeGeometry(pitchedRoofBuf, true),
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: createShingleRoofTexture(),
        roughness: 0.88,
        metalness: 0.05,
      })
    );
    pitchedRoofMesh.castShadow = true;
    pitchedRoofMesh.receiveShadow = true;
    buildingsGroup.add(pitchedRoofMesh);
  }

  if (trimPorchBuf.indices.length > 0) {
    const trimMesh = new THREE.Mesh(
      finalizeGeometry(trimPorchBuf, true),
      new THREE.MeshStandardMaterial({ color: 0xedeae2, roughness: 0.74, metalness: 0.06 })
    );
    trimMesh.castShadow = true;
    trimMesh.receiveShadow = true;
    buildingsGroup.add(trimMesh);
  }

  if (chimneyBrickBuf.indices.length > 0) {
    const chimMesh = new THREE.Mesh(
      finalizeGeometry(chimneyBrickBuf, true),
      new THREE.MeshStandardMaterial({ color: 0x8b4437, roughness: 0.9, metalness: 0.02 })
    );
    chimMesh.castShadow = true;
    chimMesh.receiveShadow = true;
    buildingsGroup.add(chimMesh);
  }

  if (awningBuf.indices.length > 0) {
    const awnMesh = new THREE.Mesh(
      finalizeGeometry(awningBuf, true),
      new THREE.MeshStandardMaterial({
        color: 0x1e4e5f,
        map: createStripedAwningTexture(),
        roughness: 0.85,
      })
    );
    awnMesh.castShadow = true;
    buildingsGroup.add(awnMesh);
  }

  group.add(buildingsGroup);

  onProgress?.(72, 'Adding storefronts, Beach pavilions, hydrants & traffic…');

  const { roadsMesh, sidewalksMesh } = buildRoadsAndSidewalks();
  group.add(sidewalksMesh, roadsMesh);

  buildRealRevereStorefronts(buildingsGroup);
  buildRevereBeachPavilions(group);
  const trafficSignals = buildIntersections(group);
  buildStreetProps(group);
  buildParkedCars(group);

  const lampGlowMaterial = new THREE.MeshBasicMaterial({ color: 0xffd58a, toneMapped: false });
  const lampPoolMat = buildStreetlights(group, lampGlowMaterial);
  buildParkTrees(group);

  const beaconsGroup = buildLandmarkBeacons();
  group.add(beaconsGroup);

  const checkpointMesh = buildCheckpointGate();
  group.add(checkpointMesh);

  onProgress?.(94, 'Ready to drive Revere!');

  const setMapLayer = (mode: MapLayerMode) => {
    const roadMat = roadsMesh.material as THREE.MeshStandardMaterial;
    const walkMat = sidewalksMesh.material as THREE.MeshStandardMaterial;
    if (mode === 'hybrid') {
      aerialGround.visible = true;
      vectorGround.visible = false;
      roadsMesh.visible = true;
      sidewalksMesh.visible = true;
      roadMat.opacity = 0.56;
      walkMat.opacity = 0.5;
    } else if (mode === 'satellite') {
      aerialGround.visible = true;
      vectorGround.visible = false;
      roadsMesh.visible = false;
      sidewalksMesh.visible = false;
    } else {
      aerialGround.visible = false;
      vectorGround.visible = true;
      roadsMesh.visible = true;
      sidewalksMesh.visible = true;
      roadMat.opacity = 0.96;
      walkMat.opacity = 0.9;
    }
  };

  const setTimeAtmosphere = (time: TimeOfDay) => {
    const emitLevel = time === 'night' ? 1.55 : time === 'golden' ? 0.62 : 0.08;
    for (const mat of buildingMaterials) {
      mat.emissiveIntensity = emitLevel;
    }
    if (time === 'night') {
      lampGlowMaterial.color.setRGB(1.85, 1.48, 0.88);
      lampPoolMat.opacity = 0.44;
      oceanShader.uniforms.uDeepColor.value.setHex(0x041221);
      oceanShader.uniforms.uShallowColor.value.setHex(0x0b2c44);
      oceanShader.uniforms.uSkyColor.value.setHex(0x1e355a);
      oceanShader.uniforms.uSunColor.value.setHex(0x88b8ff);
      oceanShader.uniforms.uSunDir.value.set(-200, 240, -160).normalize();
    } else if (time === 'golden') {
      lampGlowMaterial.color.setRGB(1.48, 1.12, 0.66);
      lampPoolMat.opacity = 0.24;
      oceanShader.uniforms.uDeepColor.value.setHex(0x0a3048);
      oceanShader.uniforms.uShallowColor.value.setHex(0x1f7c8a);
      oceanShader.uniforms.uSkyColor.value.setHex(0xff9a6c);
      oceanShader.uniforms.uSunColor.value.setHex(0xffd28a);
      oceanShader.uniforms.uSunDir.value.set(460, 125, -240).normalize();
    } else {
      lampGlowMaterial.color.setHex(0x9aa4ad);
      lampPoolMat.opacity = 0.0;
      oceanShader.uniforms.uDeepColor.value.setHex(0x0b4b75);
      oceanShader.uniforms.uShallowColor.value.setHex(0x2899aa);
      oceanShader.uniforms.uSkyColor.value.setHex(0xb8e0f7);
      oceanShader.uniforms.uSunColor.value.setHex(0xfff6e0);
      oceanShader.uniforms.uSunDir.value.set(260, 420, 180).normalize();
    }
    const aerialMat = aerialGround.material as THREE.MeshStandardMaterial;
    aerialMat.color.setHex(
      time === 'night' ? 0x566785 : time === 'golden' ? 0xffe4cb : 0xffffff
    );
  };

  const update = (_dt: number, elapsed: number) => {
    oceanShader.uniforms.uTime.value = elapsed;

    const cycle = elapsed % 10;
    trafficSignals.greenMat.color.setHex(cycle < 5.5 ? 0x22c55e : 0x0d2b18);
    trafficSignals.yellowMat.color.setHex(cycle >= 5.5 && cycle < 7.2 ? 0xfacc15 : 0x332707);
    trafficSignals.redMat.color.setHex(cycle >= 7.2 ? 0xef4444 : 0x3b0d0d);

    if (checkpointMesh.visible) {
      const pulse = 1 + Math.sin(elapsed * 4.2) * 0.07;
      checkpointMesh.scale.set(pulse, 1, pulse);
      checkpointMesh.children[2].position.y = 8.5 + Math.sin(elapsed * 3.0) * 1.4;
    }
  };

  setMapLayer('hybrid');
  setTimeAtmosphere('golden');

  return {
    group,
    buildingsGroup,
    roadsMesh,
    sidewalksMesh,
    aerialGround,
    vectorGround,
    oceanMesh,
    beaconsGroup,
    lampGlowMaterial,
    buildingMaterials,
    collider,
    checkpointMesh,
    setMapLayer,
    setTimeAtmosphere,
    update,
  };
}
