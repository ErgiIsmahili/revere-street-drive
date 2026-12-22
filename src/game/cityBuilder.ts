import * as THREE from 'three';
import {
  REVERE_CITY,
  REVERE_LANDMARKS,
  SIDEWALK_HEIGHT,
  BuildingData,
  getCoastXAtZ,
  getEffectiveRoadWidth,
  getRoadSidewalkSpec,
  getSegmentSidewalkWidths,
  isOceanCoordinate,
  latLngToWorld,
  snapToNearestRoad,
} from '../data/revereCity';
import {
  ADDRESS_DIGIT_CHARS,
  FACADE_STYLE_COUNT,
  PHOTO_TINT_BASE_LINEAR,
  createAddressDigitAtlasTexture,
  createAddressPlaqueBackTexture,
  createBuildingFacadeTextures,
  createChainLinkFenceTexture,
  createConcreteWallTexture,
  createConstructionFenceTexture,
  createGraniteCurbTexture,
  createGroundDetailTexture,
  createOceanShaderMaterial,
  createRadialGradientTexture,
  createRealGrassTextures,
  createRealSandTextures,
  createResidentialAsphaltTexture,
  createRoadAsphaltTexture,
  createShingleRoofTextures,
  createSidewalkTexture,
  createStripedAwningTexture,
  createTreeBarkTexture,
  createTreeFoliageTexture,
  createUrbanGroundTexture,
  createWoodPicketFenceTexture,
  createWroughtIronFenceTexture,
  getStyleDoorOffsetRatio,
  isPhotoTintStyleIndex,
  isTwoHalfCommercialStyle,
} from './textures';
import { buildBrandedBuildings, isBespokeStandaloneBrand } from './brandBuildings';
import {
  BuiltBasketballCourt,
  buildRevereParksAndCourts,
  isInsideAthleticArea,
  isNearBasketballCourt,
} from './parksAndCourts';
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

interface BarrierSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export class SpatialColliderGrid {
  private cellSize = 32;
  private cells = new Map<string, BuildingCollider[]>();
  private barrierCells = new Map<string, BarrierSegment[]>();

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

  public addBarrierSegment(ax: number, az: number, bx: number, bz: number): void {
    if (Math.hypot(bx - ax, bz - az) < 0.15) return;
    const minX = Math.min(ax, bx);
    const maxX = Math.max(ax, bx);
    const minZ = Math.min(az, bz);
    const maxZ = Math.max(az, bz);
    const seg: BarrierSegment = { ax, az, bx, bz, minX, maxX, minZ, maxZ };
    const pad = 2.0;
    const x0 = Math.floor((minX - pad) / this.cellSize);
    const x1 = Math.floor((maxX + pad) / this.cellSize);
    const z0 = Math.floor((minZ - pad) / this.cellSize);
    const z1 = Math.floor((maxZ + pad) / this.cellSize);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = `${cx},${cz}`;
        let list = this.barrierCells.get(key);
        if (!list) {
          list = [];
          this.barrierCells.set(key, list);
        }
        list.push(seg);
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

    // Resolve collisions against real audited fences, walls, MBTA barriers & highway guardrails
    if (this.barrierCells.size > 0) {
      const barrierRadius = radius + 0.18;
      const barrierRadiusSq = barrierRadius * barrierRadius;
      const checkedBarriers = new Set<BarrierSegment>();
      const bcx = Math.floor(rx / this.cellSize);
      const bcz = Math.floor(rz / this.cellSize);

      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = this.barrierCells.get(`${bcx + dx},${bcz + dz}`);
          if (!list) continue;
          for (const seg of list) {
            if (checkedBarriers.has(seg)) continue;
            checkedBarriers.add(seg);
            if (
              rx + barrierRadius < seg.minX ||
              rx - barrierRadius > seg.maxX ||
              rz + barrierRadius < seg.minZ ||
              rz - barrierRadius > seg.maxZ
            ) {
              continue;
            }

            const ex = seg.bx - seg.ax;
            const ez = seg.bz - seg.az;
            const lenSq = ex * ex + ez * ez;
            let t = 0;
            if (lenSq > 1e-6) {
              t = ((rx - seg.ax) * ex + (rz - seg.az) * ez) / lenSq;
              if (t < 0) t = 0;
              else if (t > 1) t = 1;
            }
            const px = seg.ax + t * ex;
            const pz = seg.az + t * ez;
            const vx = rx - px;
            const vz = rz - pz;
            const dSq = vx * vx + vz * vz;

            if (dSq < barrierRadiusSq) {
              const dist = Math.sqrt(dSq);
              let nx: number;
              let nz: number;
              if (dist > 1e-4) {
                nx = vx / dist;
                nz = vz / dist;
              } else {
                const segLen = Math.sqrt(lenSq) || 1;
                nx = -ez / segLen;
                nz = ex / segLen;
              }
              const push = barrierRadius - dist;
              rx += nx * push;
              rz += nz * push;
              hit = true;
              hitNx = nx;
              hitNz = nz;
            }
          }
        }
      }
    }

    return { x: rx, z: rz, hit, nx: hitNx, nz: hitNz };
  }
}

interface IndexedRoadSeg {
  roadIdx: number;
  ax: number;
  az: number;
  bx: number;
  bz: number;
  halfW: number;
}

/**
 * Spatial grid indexing every road segment with its effective curb half-width so trees,
 * bushes, fences, hydrants, signs, seawalls, streetlights, and parked cars can be strictly
 * audited against ALL 1,455 Revere roads (guaranteed 0 trees or props inside any road!).
 */
class RoadClearanceGrid {
  private cellSize = 44;
  private cells = new Map<string, IndexedRoadSeg[]>();

  constructor() {
    for (let rIdx = 0; rIdx < REVERE_CITY.roads.length; rIdx++) {
      const road = REVERE_CITY.roads[rIdx];
      const halfW = getEffectiveRoadWidth(road) * 0.5;
      const pts = road.p;
      for (let i = 0; i < pts.length - 1; i++) {
        const ax = pts[i][0];
        const az = pts[i][1];
        const bx = pts[i + 1][0];
        const bz = pts[i + 1][1];
        if (Math.hypot(bx - ax, bz - az) < 0.2) continue;
        const seg: IndexedRoadSeg = { roadIdx: rIdx, ax, az, bx, bz, halfW };
        const pad = halfW + 14;
        const x0 = Math.floor((Math.min(ax, bx) - pad) / this.cellSize);
        const x1 = Math.floor((Math.max(ax, bx) + pad) / this.cellSize);
        const z0 = Math.floor((Math.min(az, bz) - pad) / this.cellSize);
        const z1 = Math.floor((Math.max(az, bz) + pad) / this.cellSize);
        for (let cx = x0; cx <= x1; cx++) {
          for (let cz = z0; cz <= z1; cz++) {
            const key = `${cx},${cz}`;
            let list = this.cells.get(key);
            if (!list) {
              list = [];
              this.cells.set(key, list);
            }
            list.push(seg);
          }
        }
      }
    }
  }

  /**
   * Returns minimum signed distance from (x, z) to the curb edge of ALL nearby roads.
   * Negative = inside road asphalt, 0 = on curb, positive = meters outside curb.
   */
  public minCurbClearance(x: number, z: number): number {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    let minClear = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.cells.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (const s of list) {
          const ex = s.bx - s.ax;
          const ez = s.bz - s.az;
          const l2 = ex * ex + ez * ez;
          let t = l2 > 1e-4 ? ((x - s.ax) * ex + (z - s.az) * ez) / l2 : 0;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const px = s.ax + t * ex;
          const pz = s.az + t * ez;
          const clear = Math.hypot(x - px, z - pz) - s.halfW;
          if (clear < minClear) minClear = clear;
        }
      }
    }
    return minClear;
  }

  /**
   * Returns minimum signed distance from (x, z) to the curb edge of ALL OTHER roads (excluding excludeRoadIdx).
   * Negative = inside another road's asphalt, 0 = on its curb, positive = meters clear.
   */
  public minOtherRoadClearance(x: number, z: number, excludeRoadIdx: number): number {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    let minClear = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.cells.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (const s of list) {
          if (s.roadIdx === excludeRoadIdx) continue;
          const ex = s.bx - s.ax;
          const ez = s.bz - s.az;
          const l2 = ex * ex + ez * ez;
          let t = l2 > 1e-4 ? ((x - s.ax) * ex + (z - s.az) * ez) / l2 : 0;
          if (t < 0) t = 0;
          else if (t > 1) t = 1;
          const px = s.ax + t * ex;
          const pz = s.az + t * ez;
          const clear = Math.hypot(x - px, z - pz) - s.halfW;
          if (clear < minClear) minClear = clear;
        }
      }
    }
    return minClear;
  }

  /**
   * Returns true if (x, z) is within `margin` meters of any OTHER road's asphalt (e.g. a cross-street intersection).
   */
  public isNearOtherRoad(x: number, z: number, excludeRoadIdx: number, margin: number): boolean {
    return this.minOtherRoadClearance(x, z, excludeRoadIdx) < margin;
  }
}

export interface CityWorld {
  group: THREE.Group;
  buildingsGroup: THREE.Group;
  roadsMesh: THREE.Group;
  sidewalksMesh: THREE.Group;
  getWalkSurfaceY: (x: number, z: number) => number;
  basketballCourts: BuiltBasketballCourt[];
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

// Upgraded 512x512 dimensional roof shingle albedo + tangent-space normalMap imported from ./textures

// Authentic Northeast Massachusetts / North Shore siding color palette for homes without a Mapillary photo (18 distinct tones)
const NEW_ENGLAND_SIDING_PALETTE = [
  0xe8e5dc, // crisp New England white
  0xdcd4c4, // warm clapboard cream
  0xbcc4ca, // coastal light gray
  0x8a97a2, // weathered slate gray
  0x718598, // Cape Cod blue-gray
  0xc9bfaa, // sandy beige
  0x96a494, // muted coastal sage
  0xe0d1a6, // pale butter yellow
  0xa29380, // weathered cedar taupe
  0xb2bac2, // cool mist gray
  0xc4af98, // warm driftwood tan
  0x667482, // classic Revere charcoal-blue
  0x8fa7b3, // dusty seafoam blue
  0x8c9282, // colonial olive-gray
  0xe2dccb, // warm linen ivory
  0x9b5a52, // weathered barn-red clapboard
  0x5b6c7e, // colonial slate-navy
  0xb8ad9c, // warm pebble khaki
];

/** Strong spatial anti-repetition integer hash so adjacent homes on the same street get uncorrelated styles, colors, porches & flips. */
function buildingSpatialHash(cx: number, cz: number, salt = 0): number {
  let h = (Math.round(cx * 2) * 374761393 + Math.round(cz * 2) * 668265263 + salt * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}

function isPhotoTintStyle(styleIdx: number): boolean {
  return isPhotoTintStyleIndex(styleIdx);
}

const MODERN_DARK_BRANDS = new Set([
  'mcdonalds',
  'tacobell',
  'wendys',
  'starbucks',
  'verizon',
  'harley',
  'dryft',
  'fineline',
  'nicksbistro',
  'missionbeach',
  'amazon',
]);

const PLAZA_STUCCO_BRANDS = new Set([
  'marketbasket',
  'stopandshop',
  'target',
  'bjs',
  'burlington',
  'marshalls',
  'pricerite',
  'cvs',
  'walgreens',
  'dollartree',
  'dollargeneral',
  'dunkin',
  'popeyes',
  'ihop',
  'kellys',
  'seveneleven',
  'boa',
  'easternbank',
  'tmobile',
  'pearlevision',
  'extraspace',
  'planetfitness',
  'advanceauto',
]);

function pickFacadeStyle(b: BuildingData): number {
  const arch = b.a ?? 3;
  const col = b.c ?? 0;
  const br = b.br;
  const bk = b.bk;
  const cx = b.ob ? b.ob[0] : b.p[0][0];
  const cz = b.ob ? b.ob[1] : b.p[0][1];
  const hHash = buildingSpatialHash(cx, cz, col * 17 + 3);
  const h = b.h;

  // 1. Branded civic, fire, church, school, hotel & chain architectural matches
  if (br === 'fire') return 10; // Classic red-brick Revere firehouse with red bay doors
  if (br === 'cityhall' || br === 'library' || br === 'police' || bk === 'civic') return 8; // Limestone civic
  if (br === 'church' || bk === 'church') return 13; // Stone & stained-glass church
  if (br === 'school' || bk === 'school') return 12; // Warm ochre institutional brick school
  if (arch === 8 || bk === 'industrial') return 9; // Corrugated steel warehouse / auto shop

  // 2. Beachfront Towers & Hotels (4 distinct designs!)
  if (arch === 0) {
    if (bk === 'hotel' || br === 'springhill' || br === 'fourpoints' || br === 'hampton' || br === 'comfortinn' || br === 'holidayinn') {
      return 1; // Warm sand/limestone coastal hotel
    }
    const lowerName = (b.n ?? '').toLowerCase();
    if (lowerName.includes('eliot') || lowerName.includes('ryder') || lowerName.includes('beachmont')) return 2;
    if (lowerName.includes('modera') || lowerName.includes('amaya') || lowerName.includes('point of pines')) return 3;
    return hHash % 4; // 0=white glass, 1=sand limestone, 2=dark slate glass, 3=coastal brick tower
  }

  // 3. Commercial, Chains, Plazas & Storefronts — strictly match 1-story vs multi-story!
  if (arch === 1) {
    if (br && MODERN_DARK_BRANDS.has(br)) return 7; // Dark slate & cedar wood-slat modern commercial
    if (br && PLAZA_STUCCO_BRANDS.has(br)) return 6; // Northgate / Squire Rd cream EIFS plaza stucco
    if (b.tn && b.tn.length >= 2) return 6; // Multi-tenant shopping center plaza
    const isNorthgateCorridor = cz < -700 && cx < -200;
    const isLargeFootprint = Boolean(b.ob && b.ob[4] * b.ob[5] > 160);
    if (h < 7.8) {
      // 1-story commercial buildings NEVER get 3-story storefront textures!
      if (isNorthgateCorridor || isLargeFootprint) {
        const plaza1Styles = [6, 7, 40, 39, 6, 7];
        return plaza1Styles[hHash % plaza1Styles.length];
      }
      // Broadway, Shirley Ave & Beachmont varied 1-story local shops (red brick, buff brick, clapboard, stucco, modern)
      const shop1Styles = [39, 40, 41, 6, 7, 39, 40, 41];
      return shop1Styles[hHash % shop1Styles.length];
    }
    // Multi-story commercial (2-3 story mixed-use Broadway / Shirley Ave storefronts)
    const rowStyles = [4, 5, 6, 7, 4, 5];
    return rowStyles[hHash % rowStyles.length];
  }

  // 4. Brick Apartments & Multi-Unit Buildings (3 distinct masonry styles!)
  if (arch === 5) {
    if (bk === 'hotel') return 1;
    const aptStyles = [11, 12, 3, 11, 12];
    return aptStyles[hHash % aptStyles.length];
  }

  // 5. Detached Garage / Carriage Shed
  if (arch === 6) return 25;

  // 6. RESIDENTIAL HOMES — STRICTLY match facade story count to actual building height b.h,
  // with strong spatial anti-clumping across 25 distinct residential architectural styles!
  const isPointOfPines = cz < -1200 && cx > 350;
  const maxDim = b.ob ? Math.max(b.ob[4], b.ob[5]) * 2 : 9.0;

  // 3-story homes (Revere Triple-Deckers, h >= 8.8m) -> 3 distinct triple-decker layouts (17, 37, 38)!
  if (h >= 8.8) {
    const tripleStyles = [17, 37, 38];
    return tripleStyles[hHash % tripleStyles.length];
  }

  // 1-story homes (h < 5.9m): 11 distinct 1-story layouts (18, 22, 24, 26, 27, 28, 29, 30, 31, 32, 33)
  if (h < 5.9) {
    if (isPointOfPines) {
      const popStyles = [24, 18, 27, 30, 31, 33, 28, 26, 32];
      return popStyles[hHash % popStyles.length];
    }
    if (arch === 7 || maxDim >= 11.2) {
      // Wider ranches & capes: favor ranch, bay-window, garage-ranch & modern ranch mixed with cottages
      const ranch1Styles =
        b.wc !== undefined
          ? [26, 28, 29, 32, 18, 30, 31, 33, 27]
          : [26, 28, 29, 22, 32, 18, 30, 31, 33, 27];
      return ranch1Styles[hHash % ranch1Styles.length];
    }
    // Compact Capes & cottages across Revere neighborhoods
    const cape1Styles =
      b.wc !== undefined
        ? [18, 27, 28, 30, 31, 33, 26, 29, 32]
        : [18, 27, 28, 30, 31, 33, 26, 24, 22, 32, 29];
    return cape1Styles[hHash % cape1Styles.length];
  }

  // 2-story homes (5.9m <= h < 8.8m): 10 distinct 2-story layouts (14, 15, 16, 19, 20, 21, 23, 34, 35, 36)
  if (arch === 7) {
    const raisedStyles =
      b.wc !== undefined
        ? [15, 19, 34, 35, 36, 14, 23]
        : [23, 15, 19, 34, 35, 36, 14, 21];
    return raisedStyles[hHash % raisedStyles.length];
  }
  if (arch === 2) {
    const twoFamStyles = [16, 36, 15, 35, 19, 14, 34];
    return twoFamStyles[hHash % twoFamStyles.length];
  }
  if (b.wc !== undefined) {
    const photo2Styles = [14, 15, 16, 19, 34, 35, 36, 21];
    return photo2Styles[hHash % photo2Styles.length];
  }
  const colonial2Mix = [14, 15, 16, 19, 20, 21, 23, 34, 35, 36];
  return colonial2Mix[hHash % colonial2Mix.length];
}

function extractHouseNumber(ad?: string): string | null {
  if (!ad) return null;
  const trimmed = ad.trim();
  const m = trimmed.match(/^(\d{1,5}[A-Da-d]?)(?:\s*[;-]\s*(\d{1,5}))?/);
  if (!m) return null;
  // Keep plaque concise & realistic (single primary number, e.g. "28", "418", "921")
  return m[1].toUpperCase();
}

function appendPlaqueQuad(
  buf: GeomBuffers,
  cx: number,
  cy: number,
  cz: number,
  rx: number,
  rz: number,
  nx: number,
  nz: number,
  w: number,
  h: number,
  u0: number,
  u1: number
): void {
  const hw = w * 0.5;
  const hh = h * 0.5;
  const base = buf.positions.length / 3;
  // Left-to-right along viewer's right vector (rx, rz) = (nz, -nx)
  buf.positions.push(
    cx - rx * hw, cy - hh, cz - rz * hw,
    cx + rx * hw, cy - hh, cz + rz * hw,
    cx + rx * hw, cy + hh, cz + rz * hw,
    cx - rx * hw, cy + hh, cz - rz * hw
  );
  buf.normals.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
  buf.uvs.push(u0, 0, u1, 0, u1, 1, u0, 1);
  buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
}

function appendHouseAddressPlaque(
  numStr: string,
  px: number,
  py: number,
  pz: number,
  nx: number,
  nz: number,
  plaqueBackBuf: GeomBuffers,
  plaqueDigitBuf: GeomBuffers
): void {
  const chars = numStr.slice(0, 6);
  if (chars.length === 0) return;
  const rx = nz;
  const rz = -nx;
  const charW = 0.205;
  const plaqueH = 0.36;
  const plaqueW = Math.max(0.50, chars.length * charW + 0.22);

  appendPlaqueQuad(plaqueBackBuf, px, py, pz, rx, rz, nx, nz, plaqueW, plaqueH, 0, 1);

  const slotStep = 1 / ADDRESS_DIGIT_CHARS.length;
  const digitH = 0.27;
  const totalDigitW = chars.length * charW;
  const startOff = -totalDigitW * 0.5 + charW * 0.5;
  const dx = px + nx * 0.014;
  const dz = pz + nz * 0.014;

  for (let i = 0; i < chars.length; i++) {
    const idx = ADDRESS_DIGIT_CHARS.indexOf(chars[i]);
    if (idx < 0) continue;
    const off = startOff + i * charW;
    const u0 = idx * slotStep + 0.002;
    const u1 = (idx + 1) * slotStep - 0.002;
    appendPlaqueQuad(
      plaqueDigitBuf,
      dx + rx * off,
      py,
      dz + rz * off,
      rx,
      rz,
      nx,
      nz,
      charW * 0.96,
      digitH,
      u0,
      u1
    );
  }
}

function appendBuildingArchitecture(
  b: BuildingData,
  styleIdx: number,
  wallBuf: GeomBuffers,
  flatRoofBuf: GeomBuffers,
  pitchedRoofBuf: GeomBuffers,
  trimPorchBuf: GeomBuffers,
  chimneyBrickBuf: GeomBuffers,
  awningBuf: GeomBuffers,
  plaqueBackBuf: GeomBuffers,
  plaqueDigitBuf: GeomBuffers
): void {
  const pts = ensureCCW(b.p);
  const n = pts.length;
  if (n < 3) return;
  const h = b.h;
  const arch = b.a ?? 3;
  const variant = b.c ?? 0;
  const isResidentialAtlas = styleIdx >= 14 && styleIdx <= 38;
  const isTwoHalfComm = isTwoHalfCommercialStyle(styleIdx);
  const roofRgb = hexToLinearRgb(b.rc ?? 0x585d63);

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

  // Spatial per-building hash decorrelates siding tint, front mirroring, side windows, porch type & roof shape!
  const bHash = buildingSpatialHash(cx, cz, variant * 31 + 7);
  const bHash2 = buildingSpatialHash(cx + 41, cz - 29, variant * 13 + 19);

  // Determine per-house linear tint color when using one of the photo-tintable facade batches
  let wallRgb: [number, number, number] | undefined;
  if (isPhotoTintStyle(styleIdx)) {
    const wallHex =
      b.wc !== undefined
        ? b.wc
        : NEW_ENGLAND_SIDING_PALETTE[bHash2 % NEW_ENGLAND_SIDING_PALETTE.length];
    wallRgb = hexToLinearRgb(wallHex);
  }

  // Horizontally mirror ~50% of asymmetrical 1- and 2-story houses so neighboring homes never clone door/window sides
  const flipFront = isResidentialAtlas && arch !== 2 && styleIdx !== 25 && (bHash & 1) === 1;

  const faceDirX = b.f !== undefined ? Math.sin(b.f) : 0;
  const faceDirZ = b.f !== undefined ? Math.cos(b.f) : 1;

  // Pass 1: identify which polygon edge faces the street (preferring substantial facade walls >= 4.2m
  // so small bump-outs never steal the house front facade!)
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
    const lenBonus = segLen >= 4.2 ? Math.min(segLen, 14) * 0.32 + 2.5 : segLen * 0.25;
    const score = dot * 10 + lenBonus;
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

  const pushWallPanel = (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    nx: number,
    nz: number,
    u0: number,
    u1: number,
    vTop: number
  ) => {
    const baseIdx = wallBuf.positions.length / 3;
    wallBuf.positions.push(x0, 0, z0, x1, 0, z1, x1, h, z1, x0, h, z0);
    wallBuf.normals.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    wallBuf.uvs.push(u0, 0, u1, 0, u1, vTop, u0, vTop);
    if (wallRgb) pushColorVerts(wallBuf, 4, wallRgb);
    wallBuf.indices.push(baseIdx, baseIdx + 1, baseIdx + 2, baseIdx, baseIdx + 2, baseIdx + 3);
  };

  // Pass 2: Extruded Walls — non-repeating 3-zone residential & 2-half commercial UV mapping!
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

    const pushSeg = (t0: number, t1: number, u0: number, u1: number, vTop = 1.0) => {
      if (t1 - t0 < 1e-4) return;
      pushWallPanel(
        a[0] + dx * t0,
        a[1] + dz * t0,
        a[0] + dx * t1,
        a[1] + dz * t1,
        nx,
        nz,
        u0,
        u1,
        vTop
      );
    };

    if (isResidentialAtlas) {
      if (i === frontEdgeIdx) {
        const frontU0 = flipFront ? 0.495 : 0.005;
        const frontU1 = flipFront ? 0.005 : 0.495;
        if (segLen > 12.6) {
          // Wide front wall (ranch / large 2-family): center a true-scale 9.8m entry facade flanked
          // by pure solid siding wings (with at most ONE asymmetrical accent window on one side — never cloned wings!)
          const mainSpan = 9.8;
          const wingLen = (segLen - mainSpan) * 0.5;
          const f0 = wingLen / segLen;
          const f1 = (wingLen + mainSpan) / segLen;
          const addWindowSide = wingLen >= 4.8 ? ((bHash >> 2) & 1) : -1;

          if (addWindowSide === 0) {
            const winFrac = 3.0 / segLen;
            const wMid = f0 * 0.5;
            pushSeg(0, wMid - winFrac * 0.5, 0.51, 0.74, 1.0);
            pushSeg(wMid - winFrac * 0.5, wMid + winFrac * 0.5, 0.76, 0.99, 1.0);
            pushSeg(wMid + winFrac * 0.5, f0, 0.51, 0.74, 1.0);
          } else {
            pushSeg(0, f0, 0.51, 0.74, 1.0);
          }

          pushSeg(f0, f1, frontU0, frontU1, 1.0);

          if (addWindowSide === 1) {
            const winFrac = 3.0 / segLen;
            const wMid = f1 + (1 - f1) * 0.5;
            pushSeg(f1, wMid - winFrac * 0.5, 0.51, 0.74, 1.0);
            pushSeg(wMid - winFrac * 0.5, wMid + winFrac * 0.5, 0.76, 0.99, 1.0);
            pushSeg(wMid + winFrac * 0.5, 1.0, 0.51, 0.74, 1.0);
          } else {
            pushSeg(f1, 1.0, 0.51, 0.74, 1.0);
          }
        } else {
          pushSeg(0, 1.0, frontU0, frontU1, 1.0);
        }
      } else if (styleIdx === 25) {
        // Detached garage side & rear walls: pure solid siding (or 1 single small side window if >= 6.5m)
        if (segLen >= 6.5 && ((bHash + i) & 1) === 0) {
          const wHalf = 1.4 / segLen;
          pushSeg(0, 0.5 - wHalf, 0.51, 0.74, 1.0);
          pushSeg(0.5 - wHalf, 0.5 + wHalf, 0.76, 0.99, 1.0);
          pushSeg(0.5 + wHalf, 1.0, 0.51, 0.74, 1.0);
        } else {
          pushSeg(0, 1.0, 0.51, 0.74, 1.0);
        }
      } else if (segLen < 5.2) {
        // Short bump-outs / alcoves / narrow sides: 100% pure windowless solid siding!
        pushSeg(0, 1.0, 0.51, 0.74, 1.0);
      } else if (segLen <= 11.4) {
        // Standard house side/rear wall: pure solid siding + ONE modest architectural window bay at hash-varied offset!
        const bayW = Math.min(3.1, segLen * 0.42);
        const halfFrac = (bayW * 0.5) / segLen;
        const rawCenter = 0.36 + (((bHash >> 3) + i * 5) % 6) * 0.055; // 0.36..0.635
        const center = Math.max(halfFrac + 0.08, Math.min(1 - halfFrac - 0.08, rawCenter));
        pushSeg(0, center - halfFrac, 0.51, 0.74, 1.0);
        pushSeg(center - halfFrac, center + halfFrac, 0.76, 0.99, 1.0);
        pushSeg(center + halfFrac, 1.0, 0.51, 0.74, 1.0);
      } else {
        // Long house side/rear wall (>11.4m): 2 (or at most 3 on 24m+ rows) spaced single-window bays separated by wide pure siding!
        const winCount = segLen >= 22.0 ? 3 : 2;
        const bayW = 3.0;
        const halfFrac = (bayW * 0.5) / segLen;
        const jitter = ((((bHash >> 4) + i * 3) % 5) - 2) * 0.018;
        let cursor = 0;
        for (let wi = 0; wi < winCount; wi++) {
          const baseCenter = (wi + 0.5) / winCount;
          const cPos = Math.max(
            cursor + halfFrac + 0.06,
            Math.min(1 - halfFrac - 0.06, baseCenter + jitter)
          );
          const w0 = cPos - halfFrac;
          const w1 = cPos + halfFrac;
          if (w0 > cursor + 0.005) {
            pushSeg(cursor, w0, 0.51, 0.74, 1.0);
          }
          pushSeg(w0, w1, 0.76, 0.99, 1.0);
          cursor = w1;
        }
        if (cursor < 0.995) {
          pushSeg(cursor, 1.0, 0.51, 0.74, 1.0);
        }
      }
    } else if (isTwoHalfComm) {
      // 2-HALF COMMERCIAL & INDUSTRIAL ATLAS:
      //   [0.00..0.50] = street-facing glass storefront / garage bay
      //   [0.50..0.75] = solid pilastered brick / stucco / steel masonry (ZERO windows!)
      //   [0.75..1.00] = solid masonry + single steel service door & louver vent
      const isMultiStoryComm = styleIdx === 4 || styleIdx === 5;
      const vTop = isMultiStoryComm ? Math.max(0.64, Math.min(1.0, h / 10.6)) : 1.0;
      const faceDot = nx * faceDirX + nz * faceDirZ;
      const isCommFront = i === frontEdgeIdx || (faceDot > 0.35 && segLen >= 7.5);

      if (!isCommFront) {
        // Side & rear commercial walls (e.g., Northgate's 291m rear & side walls): solid pilastered masonry!
        // Insert at most one steel service-door bay every ~38m on long back walls — ZERO fake storefront windows!
        const panels = Math.max(1, Math.round(segLen / 14.0));
        const serviceStep = segLen >= 20.0 ? Math.max(3, Math.round(38.0 / (segLen / panels))) : 999;
        for (let pi = 0; pi < panels; pi++) {
          const t0 = pi / panels;
          const t1 = (pi + 1) / panels;
          const wantServiceDoor = segLen >= 20.0 && pi > 0 && pi < panels - 1 && pi % serviceStep === 1;
          if (wantServiceDoor) {
            const pLen = (t1 - t0) * segLen;
            const doorFrac = Math.min((t1 - t0) * 0.45, 4.4 / segLen);
            const mid = (t0 + t1) * 0.5;
            if (pLen > 5.5) {
              pushSeg(t0, mid - doorFrac * 0.5, 0.51, 0.74, vTop);
              pushSeg(mid - doorFrac * 0.5, mid + doorFrac * 0.5, 0.76, 0.99, vTop);
              pushSeg(mid + doorFrac * 0.5, t1, 0.51, 0.74, vTop);
            } else {
              pushSeg(t0, t1, 0.76, 0.99, vTop);
            }
          } else {
            pushSeg(t0, t1, 0.51, 0.74, vTop);
          }
        }
      } else if (segLen <= 14.5) {
        // Single retail storefront facade
        pushSeg(0, 1.0, 0.005, 0.495, vTop);
      } else {
        // Long strip-plaza front wall (Northgate / Squire Rd): alternate distinct ~10.5m storefronts
        // with ~2.6m solid masonry divider piers so suites never blur into endless copy-pasted glass!
        const endPierM = 1.4;
        const innerLen = Math.max(6.0, segLen - endPierM * 2);
        const numShops = Math.max(2, Math.round(innerLen / 13.0));
        const pierM = 2.5;
        const shopM = Math.max(5.5, (innerLen - pierM * (numShops - 1)) / numShops);
        let dist = 0;
        pushSeg(0, endPierM / segLen, 0.515, 0.62, vTop);
        dist += endPierM;
        for (let si = 0; si < numShops; si++) {
          const s0 = dist / segLen;
          const s1 = Math.min(1.0, (dist + shopM) / segLen);
          pushSeg(s0, s1, 0.005, 0.495, vTop);
          dist += shopM;
          if (si < numShops - 1) {
            const p0 = dist / segLen;
            const p1 = Math.min(1.0, (dist + pierM) / segLen);
            pushSeg(p0, p1, 0.515, 0.64, vTop);
            dist += pierM;
          }
        }
        if (dist < segLen - 0.1) {
          pushSeg(dist / segLen, 1.0, 0.515, 0.62, vTop);
        }
      }
    } else {
      // Multi-story apartments, schools, civic buildings, firehouses, churches & beachfront towers:
      // Exact floor-count vertical cropping so 2-story brick apts never squash 4 floors & 4-story apts never double to 8!
      let vTop = 1.0;
      if (styleIdx === 11) {
        // brickApt (4-story atlas)
        vTop = Math.max(0.25, Math.min(1.0, Math.round(h / 3.25) / 4));
      } else if (styleIdx === 12) {
        // schoolBrick (3-story atlas)
        vTop = Math.max(0.33, Math.min(1.0, Math.round(h / 3.6) / 3));
      } else if (styleIdx <= 3) {
        // Beachfront towers & hotels (~6 upper floors + lobby = ~21m per tile)
        vTop = Math.max(0.45, Math.min(1.9, h / 21.0));
      } else {
        // Civic stone (8), firehouse (10), church (13)
        vTop = 1.0;
      }
      const u1 = segLen < 5.0 ? 0.5 : Math.max(1, Math.round(segLen / 12.0));
      pushWallPanel(a[0], a[1], c[0], c[1], nx, nz, 0, u1, vTop);
    }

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

  // 2. Street-Facing Architectural Facade Details (Door-Aligned Porches, Sunrooms, Stoops, Bay Windows & Address Plaques)
  if (frontEdge) {
    const { mx, mz, tx, tz, nx, nz, len } = frontEdge;
    const facadeSpan = Math.min(len, 9.8);
    const rawDoorOff = isResidentialAtlas ? getStyleDoorOffsetRatio(styleIdx) : 0;
    const doorShift = (flipFront ? -rawDoorOff : rawDoorOff) * facadeSpan;
    const dmx = mx + tx * doorShift;
    const dmz = mz + tz * doorShift;

    // Track where to mount this house's realistic street-facing address plaque (never occluded by porch!)
    let plaqueX = dmx + tx * 0.78 + nx * 0.07;
    let plaqueY = Math.min(h - 0.55, 2.32);
    let plaqueZ = dmz + tz * 0.78 + nz * 0.07;

    if (arch === 2) {
      // CLASSIC REVERE TRIPLE-DECKER: 3 distinct 3D porch/bay configurations matching styles 17, 37, 38!
      const isRightEntry = styleIdx === 37;
      const isCenterEntry = styleIdx === 38;
      const porchW = isCenterEntry ? Math.min(len * 0.54, 4.8) : Math.min(len * 0.48, 4.6);
      const porchD = 1.95;
      const hasBay = !isCenterEntry && len >= 7.0;
      const porchShift = hasBay ? (isRightEntry ? len * 0.18 : -len * 0.18) : 0;
      const pmx = mx + tx * porchShift;
      const pmz = mz + tz * porchShift;
      const px = pmx + nx * (porchD * 0.5);
      const pz = pmz + nz * (porchD * 0.5);
      const tiers = h >= 8.8 ? 3 : 2;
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

      // Mount address plaque cleanly on the ground-floor porch front header beam!
      plaqueX = pmx + nx * (porchD + 0.10);
      plaqueY = 0.72 + floorH + 0.08;
      plaqueZ = pmz + nz * (porchD + 0.10);

      // Iconic stacked bay window beside the triple-decker porch (cleanly aligned to paired window column!)
      if (hasBay) {
        const bayShift = isRightEntry ? -len * 0.22 : len * 0.22;
        const bayUv: [number, number, number, number] = isRightEntry
          ? [0.066, 0.02, 0.234, 0.98]
          : [0.255, 0.02, 0.415, 0.98];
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
          bayUv
        );
      }
    } else if (arch === 3) {
      // COLONIAL / TWO-FAMILY: 4 distinct Revere front porch variations aligned to actual entry door!
      const porchStyle = (bHash >> 1) % 4;
      if (porchStyle === 0) {
        // 0: Full-width New England Farmer's Porch with 4 white columns
        const porchW = Math.min(len * 0.72, 6.4);
        const porchD = 1.9;
        const px = mx + nx * (porchD * 0.5);
        const pz = mz + nz * (porchD * 0.5);
        const porchH = Math.min(3.0, h * 0.52);
        appendOrientedBox(chimneyBrickBuf, px, 0, pz, tx, tz, nx, nz, porchW, 0.62, porchD);
        appendOrientedBox(trimPorchBuf, dmx + nx * (porchD + 0.36), 0, dmz + nz * (porchD + 0.36), tx, tz, nx, nz, 1.5, 0.34, 0.72);
        appendOrientedBox(trimPorchBuf, px, 0.62, pz, tx, tz, nx, nz, porchW + 0.14, 0.15, porchD + 0.12);
        appendOrientedBox(trimPorchBuf, mx + nx * (porchD - 0.08), 1.32, mz + nz * (porchD - 0.08), tx, tz, nx, nz, porchW, 0.11, 0.1);
        for (const s of [-0.46, -0.16, 0.16, 0.46]) {
          appendOrientedBox(trimPorchBuf, mx + tx * (porchW * s) + nx * (porchD - 0.14), 0.77, mz + tz * (porchW * s) + nz * (porchD - 0.14), tx, tz, nx, nz, 0.16, porchH - 0.77, 0.16);
        }
        appendOrientedBox(flatRoofBuf, px, porchH, pz, tx, tz, nx, nz, porchW + 0.42, 0.24, porchD + 0.36, roofRgb);
        plaqueX = mx + nx * (porchD + 0.22);
        plaqueY = porchH + 0.10;
        plaqueZ = mz + nz * (porchD + 0.22);
      } else if (porchStyle === 1) {
        // 1: Classic Revere Enclosed 3-Season Front Sun Porch (pure solid siding UV — ZERO smeared side windows!)
        const porchW = Math.min(len * 0.58, 5.2);
        const porchD = 1.85;
        const px = mx + nx * (porchD * 0.5);
        const pz = mz + nz * (porchD * 0.5);
        const porchH = Math.min(3.05, h * 0.54);
        appendOrientedBox(chimneyBrickBuf, px, 0, pz, tx, tz, nx, nz, porchW, 0.6, porchD);
        appendOrientedBox(wallBuf, px, 0.6, pz, tx, tz, nx, nz, porchW, porchH - 0.6, porchD, wallRgb, [0.53, 0.18, 0.72, 0.88]);
        // Crisp white porch trim band + front corner boards
        appendOrientedBox(trimPorchBuf, px, porchH - 0.16, pz, tx, tz, nx, nz, porchW + 0.12, 0.16, porchD + 0.12);
        appendOrientedBox(trimPorchBuf, mx + nx * (porchD + 0.32), 0, mz + nz * (porchD + 0.32), tx, tz, nx, nz, 1.4, 0.36, 0.65);
        appendOrientedBox(flatRoofBuf, px, porchH, pz, tx, tz, nx, nz, porchW + 0.38, 0.25, porchD + 0.34, roofRgb);
        plaqueX = mx + nx * (porchD + 0.08);
        plaqueY = porchH - 0.55;
        plaqueZ = mz + nz * (porchD + 0.08);
      } else if (porchStyle === 2) {
        // 2: Compact Portico Hood + Front Steps aligned directly to the front entry door!
        const stoW = Math.min(len * 0.32, 2.4);
        const stoD = 1.25;
        const px = dmx + nx * (stoD * 0.5);
        const pz = dmz + nz * (stoD * 0.5);
        const hoodY = Math.min(2.75, h - 0.8);
        appendOrientedBox(chimneyBrickBuf, px, 0, pz, tx, tz, nx, nz, stoW, 0.58, stoD);
        appendOrientedBox(trimPorchBuf, dmx + nx * (stoD + 0.28), 0, dmz + nz * (stoD + 0.28), tx, tz, nx, nz, 1.35, 0.3, 0.58);
        for (const s of [-0.42, 0.42]) {
          appendOrientedBox(trimPorchBuf, dmx + tx * (stoW * s) + nx * (stoD - 0.12), 0.58, dmz + tz * (stoW * s) + nz * (stoD - 0.12), tx, tz, nx, nz, 0.14, hoodY - 0.58, 0.14);
        }
        appendOrientedBox(flatRoofBuf, px, hoodY, pz, tx, tz, nx, nz, stoW + 0.36, 0.22, stoD + 0.32, roofRgb);
        plaqueX = dmx + nx * (stoD + 0.20);
        plaqueY = hoodY + 0.08;
        plaqueZ = dmz + nz * (stoD + 0.20);
      } else {
        // 3: Simple Masonry Front Steps aligned directly to the front entry door!
        appendOrientedBox(chimneyBrickBuf, dmx + nx * 0.55, 0, dmz + nz * 0.55, tx, tz, nx, nz, 2.0, 0.55, 1.1);
        appendOrientedBox(trimPorchBuf, dmx + nx * 1.25, 0, dmz + nz * 1.25, tx, tz, nx, nz, 1.45, 0.28, 0.52);
      }
    } else if (arch === 4) {
      // CAPE COD / POINT OF PINES BEACH COTTAGE: cozy stoop or coastal front deck aligned to door!
      if ((bHash >> 2) % 3 === 0) {
        const deckW = Math.min(len * 0.56, 4.4);
        const deckD = 1.65;
        const px = mx + nx * (deckD * 0.5);
        const pz = mz + nz * (deckD * 0.5);
        appendOrientedBox(trimPorchBuf, px, 0.48, pz, tx, tz, nx, nz, deckW, 0.18, deckD);
        appendOrientedBox(trimPorchBuf, mx + nx * (deckD - 0.08), 1.18, mz + nz * (deckD - 0.08), tx, tz, nx, nz, deckW, 0.1, 0.1);
        appendOrientedBox(trimPorchBuf, dmx + nx * (deckD + 0.3), 0, dmz + nz * (deckD + 0.3), tx, tz, nx, nz, 1.4, 0.32, 0.62);
      } else {
        appendOrientedBox(chimneyBrickBuf, dmx + nx * 0.55, 0, dmz + nz * 0.55, tx, tz, nx, nz, 1.95, 0.52, 1.1);
        appendOrientedBox(trimPorchBuf, dmx + nx * 1.2, 0, dmz + nz * 1.2, tx, tz, nx, nz, 1.4, 0.26, 0.52);
      }
    } else if (arch === 7) {
      // POST-WAR RANCH / SPLIT-LEVEL: clean brick entry stoop aligned directly to front entry door!
      appendOrientedBox(chimneyBrickBuf, dmx + nx * 0.5, 0, dmz + nz * 0.5, tx, tz, nx, nz, 2.0, 0.42, 1.0);
      appendOrientedBox(trimPorchBuf, dmx + nx * 1.1, 0, dmz + nz * 1.1, tx, tz, nx, nz, 1.4, 0.22, 0.48);
    } else if (arch === 1 && len >= 4.5 && !b.br && !b.n && !b.tn) {
      const awnW = Math.min(len * 0.78, 12.0);
      appendOrientedBox(awningBuf, mx + nx * 0.85, 3.25, mz + nz * 0.85, tx, tz, nx, nz, awnW, 0.35, 1.65);
      plaqueX = mx + nx * 0.08;
      plaqueY = Math.min(h - 0.45, 3.82);
      plaqueZ = mz + nz * 0.08;
    } else if (arch === 5 && len >= 5.0) {
      const canW = Math.min(len * 0.36, 4.2);
      appendOrientedBox(trimPorchBuf, mx + nx * 0.85, 3.3, mz + nz * 0.85, tx, tz, nx, nz, canW, 0.32, 1.65);
      plaqueX = mx + nx * 1.72;
      plaqueY = 3.46;
      plaqueZ = mz + nz * 1.72;
    }

    // Mount realistic New England address plaque on every numbered house & apartment (skipping garages & branded chains)
    if (arch !== 6 && arch !== 9 && !b.br && len >= 3.2) {
      const houseNum = extractHouseNumber(b.ad);
      if (houseNum) {
        appendHouseAddressPlaque(houseNum, plaqueX, plaqueY, plaqueZ, nx, nz, plaqueBackBuf, plaqueDigitBuf);
      }
    }
  }

  // 3. VARIED NEW ENGLAND ROOFS (Gable, Hip, Twin-Dormer Cape, and Flat with Bracketed Cornice)
  const wantsPitched =
    arch === 3 || arch === 4 || arch === 6 || arch === 7 || (arch === 2 && (bHash2 % 3) !== 0);
  // Real Revere mix: ~40% of colonials/ranches/triple-deckers have 4-sided hip roofs instead of gables!
  const wantsHipRoof =
    wantsPitched &&
    ((arch === 7 && (bHash2 & 1) === 0) ||
      (arch === 3 && (bHash2 % 3) === 1) ||
      (arch === 2 && (bHash2 % 3) === 1));

  // Pure solid-siding UV triangle strictly inside [0.50..0.75] of 3-zone residential atlas -> ZERO sliced windows in gables!
  const gableUv: [number, number, number, number, number, number] | undefined = isResidentialAtlas
    ? [0.52, 0.16, 0.73, 0.16, 0.625, 0.86]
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
      if ((arch === 4 || (arch === 3 && (bHash2 % 4) === 0)) && hl >= 4.2 && hw >= 3.0) {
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
    if ((arch === 3 || arch === 4 || arch === 7) && (bHash2 % 3) !== 2) {
      const chSide = (bHash2 & 2) === 0 ? 1 : -1;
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

function appendFlatDisc(
  buf: GeomBuffers,
  cx: number,
  y: number,
  cz: number,
  radius: number,
  segs: number,
  u: number,
  v: number
): void {
  const centerIdx = buf.positions.length / 3;
  buf.positions.push(cx, y, cz);
  buf.normals.push(0, 1, 0);
  buf.uvs.push(u, v);
  for (let s = 0; s <= segs; s++) {
    const a = (s / segs) * Math.PI * 2;
    buf.positions.push(cx + Math.cos(a) * radius, y, cz + Math.sin(a) * radius);
    buf.normals.push(0, 1, 0);
    buf.uvs.push(u, v);
  }
  for (let s = 0; s < segs; s++) {
    buf.indices.push(centerIdx, centerIdx + 1 + s + 1, centerIdx + 1 + s);
  }
}

function buildRoadsAndSidewalks(
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): { roadsMesh: THREE.Group; sidewalksMesh: THREE.Group } {
  const majorRoadBuf = createBuffers();
  const localRoadBuf = createBuffers();
  const walkTopBuf = createBuffers();
  const curbFaceBuf = createBuffers();
  const tactileBuf = createBuffers();
  const crosswalkBuf = createBuffers();

  // Authentic real-world elevation hierarchy:
  // Ground = 0.00 < Local street = 0.075 < Arterial = 0.095 < Major Blvd = 0.115 < Crosswalks (+0.014) < Raised 3D Sidewalks = 0.24!
  // Car shadows (0.165) & underglow (0.17) sit cleanly above road & crosswalks, while sidewalks rise 12.5-16.5cm with vertical granite curbs!
  const walkY = SIDEWALK_HEIGHT;
  const curbBotY = 0.04;
  const rampLowY = 0.095;

  const pushWalkTopQuad = (
    a0x: number,
    a0z: number,
    a1x: number,
    a1z: number,
    b1x: number,
    b1z: number,
    b0x: number,
    b0z: number,
    yA: number,
    yB: number,
    v0: number,
    v1: number,
    side: 1 | -1
  ) => {
    const base = walkTopBuf.positions.length / 3;
    // Compute exact surface normal (strictly +Y on level walks, subtly tilted on ADA ramps)
    let ny = 1;
    let snx = 0;
    let snz = 0;
    if (Math.abs(yB - yA) > 1e-4) {
      const fx = b0x - a0x;
      const fz = b0z - a0z;
      const fl = Math.hypot(fx, fz) || 1;
      const slope = (yB - yA) / fl;
      snx = -(fx / fl) * slope;
      snz = -(fz / fl) * slope;
      const nl = Math.hypot(snx, 1, snz);
      snx /= nl;
      ny = 1 / nl;
      snz /= nl;
    }
    if (side === 1) {
      walkTopBuf.positions.push(
        a0x, yA, a0z,
        a1x, yA, a1z,
        b1x, yB, b1z,
        b0x, yB, b0z
      );
      walkTopBuf.uvs.push(0, v0, 1, v0, 1, v1, 0, v1);
    } else {
      walkTopBuf.positions.push(
        a0x, yA, a0z,
        b0x, yB, b0z,
        b1x, yB, b1z,
        a1x, yA, a1z
      );
      walkTopBuf.uvs.push(0, v0, 0, v1, 1, v1, 1, v0);
    }
    walkTopBuf.normals.push(snx, ny, snz, snx, ny, snz, snx, ny, snz, snx, ny, snz);
    walkTopBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  const pushVerticalCurb = (
    x0: number,
    z0: number,
    x1: number,
    z1: number,
    yBot: number,
    yTop0: number,
    yTop1: number,
    outNx: number,
    outNz: number,
    u0: number,
    u1: number,
    reverseWinding: boolean
  ) => {
    const base = curbFaceBuf.positions.length / 3;
    if (!reverseWinding) {
      curbFaceBuf.positions.push(
        x0, yBot, z0,
        x1, yBot, z1,
        x1, yTop1, z1,
        x0, yTop0, z0
      );
      curbFaceBuf.uvs.push(u0, 0, u1, 0, u1, 1, u0, 1);
    } else {
      curbFaceBuf.positions.push(
        x1, yBot, z1,
        x0, yBot, z0,
        x0, yTop0, z0,
        x1, yTop1, z1
      );
      curbFaceBuf.uvs.push(u1, 0, u0, 0, u0, 1, u1, 1);
    }
    curbFaceBuf.normals.push(
      outNx, 0, outNz,
      outNx, 0, outNz,
      outNx, 0, outNz,
      outNx, 0, outNz
    );
    curbFaceBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  const pushTactilePad = (
    a0x: number,
    a0z: number,
    a1x: number,
    a1z: number,
    b1x: number,
    b1z: number,
    b0x: number,
    b0z: number,
    yA: number,
    yB: number,
    side: 1 | -1
  ) => {
    const base = tactileBuf.positions.length / 3;
    const lift = 0.011;
    if (side === 1) {
      tactileBuf.positions.push(
        a0x, yA + lift, a0z,
        a1x, yA + lift, a1z,
        b1x, yB + lift, b1z,
        b0x, yB + lift, b0z
      );
    } else {
      tactileBuf.positions.push(
        a0x, yA + lift, a0z,
        b0x, yB + lift, b0z,
        b1x, yB + lift, b1z,
        a1x, yA + lift, a1z
      );
    }
    tactileBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
    tactileBuf.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    tactileBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };

  // Track snapped intersection vertices so we can paint real Massachusetts ladder crosswalks accurately
  interface LegEntry {
    roadIdx: number;
    roadName: string;
    roadType: number;
    halfW: number;
    roadY: number;
    hasSidewalk: boolean;
    dirX: number;
    dirZ: number;
    segLen: number;
  }
  const junctionMap = new Map<string, { x: number; z: number; legs: LegEntry[] }>();
  const registerLeg = (x: number, z: number, leg: LegEntry) => {
    const key = `${Math.round(x)},${Math.round(z)}`;
    let entry = junctionMap.get(key);
    if (!entry) {
      entry = { x, z, legs: [] };
      junctionMap.set(key, entry);
    }
    entry.legs.push(leg);
  };

  for (let rIdx = 0; rIdx < REVERE_CITY.roads.length; rIdx++) {
    const road = REVERE_CITY.roads[rIdx];
    const pts = road.p;
    if (pts.length < 2) continue;
    const effW = getEffectiveRoadWidth(road);
    const halfW = effW * 0.5;
    const isTwoWayMajor = road.t <= 1 && !road.ow && effW >= 9.0;
    const roadBuf = isTwoWayMajor ? majorRoadBuf : localRoadBuf;
    const roadY = road.t === 0 ? 0.115 : road.t === 1 ? 0.095 : 0.075;
    const swSpec = getRoadSidewalkSpec(road);

    // Precompute segment geometry & mitered vertex offsets so curved sidewalks & granite curbs join smoothly
    const segCount = pts.length - 1;
    const segDx = new Float32Array(segCount);
    const segDz = new Float32Array(segCount);
    const segLen = new Float32Array(segCount);
    const segNx = new Float32Array(segCount);
    const segNz = new Float32Array(segCount);

    for (let i = 0; i < segCount; i++) {
      const dx = pts[i + 1][0] - pts[i][0];
      const dz = pts[i + 1][1] - pts[i][1];
      const l = Math.hypot(dx, dz);
      segDx[i] = dx;
      segDz[i] = dz;
      segLen[i] = l;
      if (l >= 0.25) {
        segNx[i] = -dz / l;
        segNz[i] = dx / l;
      }
    }

    // Smooth miter vectors at interior polyline vertices (clamped to avoid spikes on hairpin bends)
    const vertMx = new Float32Array(pts.length);
    const vertMz = new Float32Array(pts.length);
    const vertMiterValid = new Uint8Array(pts.length);
    for (let i = 1; i < pts.length - 1; i++) {
      if (segLen[i - 1] < 0.25 || segLen[i] < 0.25) continue;
      const nAx = segNx[i - 1];
      const nAz = segNz[i - 1];
      const nBx = segNx[i];
      const nBz = segNz[i];
      const dot = nAx * nBx + nAz * nBz;
      if (dot > 0.35) {
        const bx = nAx + nBx;
        const bz = nAz + nBz;
        const bl = Math.hypot(bx, bz);
        if (bl > 0.01) {
          const ux = bx / bl;
          const uz = bz / bl;
          const cosHalf = ux * nAx + uz * nAz;
          const scale = Math.min(1.38, 1 / Math.max(0.65, cosHalf));
          vertMx[i] = ux * scale;
          vertMz[i] = uz * scale;
          vertMiterValid[i] = 1;
        }
      }
    }

    let distAcc = 0;
    for (let i = 0; i < segCount; i++) {
      const ax = pts[i][0];
      const az = pts[i][1];
      const bx = pts[i + 1][0];
      const bz = pts[i + 1][1];
      const dx = segDx[i];
      const dz = segDz[i];
      const len = segLen[i];
      if (len < 0.25) continue;

      const nx = segNx[i];
      const nz = segNz[i];
      const tx = dx / len;
      const tz = dz / len;

      // Register both ends for crosswalk detection
      const roadName = (road.n ?? '').trim();
      registerLeg(ax, az, {
        roadIdx: rIdx,
        roadName,
        roadType: road.t,
        halfW,
        roadY,
        hasSidewalk: swSpec.hasSidewalk,
        dirX: tx,
        dirZ: tz,
        segLen: len,
      });
      registerLeg(bx, bz, {
        roadIdx: rIdx,
        roadName,
        roadType: road.t,
        halfW,
        roadY,
        hasSidewalk: swSpec.hasSidewalk,
        dirX: -tx,
        dirZ: -tz,
        segLen: len,
      });

      // 1. Road asphalt strip
      const px = nx * halfW;
      const pz = nz * halfW;
      const base = roadBuf.positions.length / 3;
      const v0 = distAcc / 14;
      const v1 = (distAcc + len) / 14;
      const segDistStart = distAcc;
      distAcc += len;

      roadBuf.positions.push(
        ax - px, roadY, az - pz,
        ax + px, roadY, az + pz,
        bx + px, roadY, bz + pz,
        bx - px, roadY, bz - pz
      );
      roadBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
      roadBuf.uvs.push(0, v0, 1, v0, 1, v1, 0, v1);
      roadBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);

      // Smooth asphalt joint disc at interior vertices (keeps road asphalt seamless on bends — NO sidewalk blobs!)
      if (i > 0) {
        appendFlatDisc(roadBuf, ax, roadY - 0.002, az, halfW, 8, 0.25, 0.5);
      }

      // 2. TRUE RAISED 3D SIDEWALKS + CHELMSFORD GRANITE CURBS + ADA CURB RAMPS (only on sidewalk-eligible roads!)
      if (!swSpec.hasSidewalk) continue;
      const { leftW, rightW } = getSegmentSidewalkWidths(road, nx);
      const sides: readonly (1 | -1)[] = [-1, 1];
      const sampleStep = 1.35;
      const steps = Math.max(1, Math.ceil(len / sampleStep));

      for (const side of sides) {
        const baseW = side === 1 ? rightW : leftW;
        if (baseW <= 0.1) continue;

        const sNx = nx * side;
        const sNz = nz * side;
        // Classify each fine sub-cell along this sidewalk edge: 0 = ok, 1 = blocked by cross-street, 2 = blocked by building
        const cellState = new Uint8Array(steps);
        const cellWidth = new Float32Array(steps);

        for (let k = 0; k < steps; k++) {
          const tMid = (k + 0.5) / steps;
          const cx = ax + dx * tMid;
          const cz = az + dz * tMid;
          const inX = cx + sNx * halfW;
          const inZ = cz + sNz * halfW;
          const midX = cx + sNx * (halfW + baseW * 0.5);
          const midZ = cz + sNz * (halfW + baseW * 0.5);

          // Strict cross-street intersection clipping (prevents sidewalks from ever poking into intersecting roads!)
          const midClear = roadGrid.minOtherRoadClearance(midX, midZ, rIdx);
          const inClear = roadGrid.minOtherRoadClearance(inX, inZ, rIdx);
          if (midClear < 0.14 || inClear < -0.18) {
            cellState[k] = 1;
            continue;
          }

          // Building clearance audit: dynamically narrow tight sidewalks so concrete never slices inside a house wall!
          let wEff = baseW;
          const outerX = cx + sNx * (halfW + wEff);
          const outerZ = cz + sNz * (halfW + wEff);
          if (collider.resolveCircle(outerX, outerZ, 0.12).hit) {
            const shrunk = Math.max(0.85, baseW * 0.58);
            const sOutX = cx + sNx * (halfW + shrunk);
            const sOutZ = cz + sNz * (halfW + shrunk);
            if (collider.resolveCircle(sOutX, sOutZ, 0.12).hit) {
              const tightX = cx + sNx * (halfW + 0.45);
              const tightZ = cz + sNz * (halfW + 0.45);
              if (collider.resolveCircle(tightX, tightZ, 0.14).hit) {
                cellState[k] = 2;
                continue;
              }
              wEff = 0.72;
            } else {
              wEff = shrunk;
            }
          }
          cellWidth[k] = wEff;
        }

        // Merge consecutive valid cells into clean continuous raised concrete runs (fast & low-poly!)
        let k = 0;
        while (k < steps) {
          if (cellState[k] !== 0) {
            k++;
            continue;
          }
          const kStart = k;
          let minW = cellWidth[k];
          while (k + 1 < steps && cellState[k + 1] === 0 && Math.abs(cellWidth[k + 1] - minW) < 0.35) {
            k++;
            if (cellWidth[k] < minW) minW = cellWidth[k];
          }
          const kEnd = k;
          k++;

          const t0 = kStart / steps;
          const t1 = (kEnd + 1) / steps;
          const runLen = (t1 - t0) * len;
          // Skip tiny stray slivers (< 1.1m) stuck between complex multi-lane intersections
          if (runLen < 1.1) continue;

          // Detect whether start/end of this run borders an intersection (for sloped ADA curb ramps!)
          let cutStart = kStart > 0 && cellState[kStart - 1] === 1;
          let cutEnd = kEnd < steps - 1 && cellState[kEnd + 1] === 1;
          if (!cutStart && kStart === 0 && i === 0) {
            const eMidX = ax + sNx * (halfW + minW * 0.5);
            const eMidZ = az + sNz * (halfW + minW * 0.5);
            if (roadGrid.minOtherRoadClearance(eMidX, eMidZ, rIdx) < 1.8) cutStart = true;
          }
          if (!cutEnd && kEnd === steps - 1 && i === segCount - 1) {
            const eMidX = bx + sNx * (halfW + minW * 0.5);
            const eMidZ = bz + sNz * (halfW + minW * 0.5);
            if (roadGrid.minOtherRoadClearance(eMidX, eMidZ, rIdx) < 1.8) cutEnd = true;
          }

          // Smooth mitered corner offset at interior vertices (only when run extends to the vertex cleanly!)
          const useMiter0 = kStart === 0 && vertMiterValid[i] === 1 && !cutStart;
          const useMiter1 = kEnd === steps - 1 && vertMiterValid[i + 1] === 1 && !cutEnd;
          const off0x = (useMiter0 ? vertMx[i] : nx) * side;
          const off0z = (useMiter0 ? vertMz[i] : nz) * side;
          const off1x = (useMiter1 ? vertMx[i + 1] : nx) * side;
          const off1z = (useMiter1 ? vertMz[i + 1] : nz) * side;

          const rampLen = runLen >= 2.2 ? Math.min(0.95, runLen * 0.25) : 0;
          const tFlat0 = cutStart && rampLen > 0 ? t0 + rampLen / len : t0;
          const tFlat1 = cutEnd && rampLen > 0 ? t1 - rampLen / len : t1;

          const ptAt = (t: number, distFromCenter: number, useStartMiter: boolean, useEndMiter: boolean) => {
            const ox = useStartMiter ? off0x : useEndMiter ? off1x : sNx;
            const oz = useStartMiter ? off0z : useEndMiter ? off1z : sNz;
            return [ax + dx * t + ox * distFromCenter, az + dz * t + oz * distFromCenter] as const;
          };

          const emitSpan = (
            st0: number,
            st1: number,
            y0: number,
            y1: number,
            miterA: boolean,
            miterB: boolean,
            addTactileAtStart: boolean,
            addTactileAtEnd: boolean
          ) => {
            if (st1 - st0 < 1e-4) return;
            const [a0x, a0z] = ptAt(st0, halfW, miterA, false);
            const [a1x, a1z] = ptAt(st0, halfW + minW, miterA, false);
            const [b0x, b0z] = ptAt(st1, halfW, false, miterB);
            const [b1x, b1z] = ptAt(st1, halfW + minW, false, miterB);

            const sv0 = (segDistStart + st0 * len) / 6.0; // 4 concrete slabs per 6m tile = crisp 1.5m slabs!
            const sv1 = (segDistStart + st1 * len) / 6.0;
            pushWalkTopQuad(a0x, a0z, a1x, a1z, b1x, b1z, b0x, b0z, y0, y1, sv0, sv1, side);

            // Vertical street-facing Chelmsford granite curb face (faces into the road!)
            pushVerticalCurb(
              a0x, a0z, b0x, b0z,
              curbBotY, y0, y1,
              -sNx, -sNz,
              sv0, sv1,
              side === 1
            );
            // Vertical outer concrete edge skirt (grounds the raised 3D slab cleanly into grass/yards)
            pushVerticalCurb(
              a1x, a1z, b1x, b1z,
              0.0, y0, y1,
              sNx, sNz,
              sv0, sv1,
              side === -1
            );

            // Authentic yellow Massachusetts ADA cast-iron tactile warning pad at bottom of curb ramps
            if (addTactileAtStart) {
              const padFrac = Math.min(0.55, 0.5 / Math.max(0.4, (st1 - st0) * len));
              const pt1 = st0 + (st1 - st0) * padFrac;
              const py1 = y0 + (y1 - y0) * padFrac;
              const [p0x, p0z] = ptAt(st0 + 0.08 / len, halfW + 0.16, false, false);
              const [p1x, p1z] = ptAt(st0 + 0.08 / len, halfW + Math.max(0.45, minW - 0.16), false, false);
              const [q0x, q0z] = ptAt(pt1, halfW + 0.16, false, false);
              const [q1x, q1z] = ptAt(pt1, halfW + Math.max(0.45, minW - 0.16), false, false);
              pushTactilePad(p0x, p0z, p1x, p1z, q1x, q1z, q0x, q0z, y0, py1, side);
            }
            if (addTactileAtEnd) {
              const padFrac = Math.min(0.55, 0.5 / Math.max(0.4, (st1 - st0) * len));
              const pt0 = st1 - (st1 - st0) * padFrac;
              const py0 = y1 - (y1 - y0) * padFrac;
              const [p0x, p0z] = ptAt(pt0, halfW + 0.16, false, false);
              const [p1x, p1z] = ptAt(pt0, halfW + Math.max(0.45, minW - 0.16), false, false);
              const [q0x, q0z] = ptAt(st1 - 0.08 / len, halfW + 0.16, false, false);
              const [q1x, q1z] = ptAt(st1 - 0.08 / len, halfW + Math.max(0.45, minW - 0.16), false, false);
              pushTactilePad(p0x, p0z, p1x, p1z, q1x, q1z, q0x, q0z, py0, y1, side);
            }
          };

          if (cutStart && rampLen > 0) {
            emitSpan(t0, tFlat0, rampLowY, walkY, false, false, true, false);
          }
          emitSpan(
            tFlat0,
            tFlat1,
            walkY,
            walkY,
            useMiter0 && !(cutStart && rampLen > 0),
            useMiter1 && !(cutEnd && rampLen > 0),
            false,
            false
          );
          if (cutEnd && rampLen > 0) {
            emitSpan(tFlat1, t1, walkY, rampLowY, false, false, false, true);
          }
        }
      }
    }

    // Smooth asphalt end caps ONLY (no polygonal sidewalk discs!)
    const pFirst = pts[0];
    const pLast = pts[pts.length - 1];
    appendFlatDisc(roadBuf, pFirst[0], roadY - 0.002, pFirst[1], halfW, 8, 0.25, 0.5);
    appendFlatDisc(roadBuf, pLast[0], roadY - 0.002, pLast[1], halfW, 8, 0.25, 0.5);
  }

  // 3. Real Massachusetts Painted Ladder Crosswalks at audited pedestrian street intersections!
  for (const junc of junctionMap.values()) {
    const distinctNames = new Set<string>();
    let hasMajorOrArterial = false;
    let hasAnySidewalk = false;
    for (const l of junc.legs) {
      if (l.roadName) distinctNames.add(l.roadName);
      if (l.hasSidewalk) {
        hasAnySidewalk = true;
        if (l.roadType <= 1) hasMajorOrArterial = true;
      }
    }
    if (!hasAnySidewalk || distinctNames.size < 2) continue;
    // Paint crosswalks at all arterial/major intersections + 4-way neighborhood intersections
    if (!hasMajorOrArterial && junc.legs.length < 4) continue;

    // Deduplicate incident legs by heading angle (within 26 deg)
    const uniqueLegs: LegEntry[] = [];
    for (const leg of junc.legs) {
      if (!leg.hasSidewalk) continue;
      const dup = uniqueLegs.some((u) => u.dirX * leg.dirX + u.dirZ * leg.dirZ > 0.9);
      if (!dup) uniqueLegs.push(leg);
    }
    if (uniqueLegs.length < 2) continue;

    for (const leg of uniqueLegs) {
      // Find widest crossing leg to set clean crosswalk setback right outside the intersection box
      let maxCrossHalfW = 4.2;
      for (const other of junc.legs) {
        if (other.roadIdx === leg.roadIdx) continue;
        const absDot = Math.abs(other.dirX * leg.dirX + other.dirZ * leg.dirZ);
        if (absDot < 0.72 && other.halfW > maxCrossHalfW) {
          maxCrossHalfW = other.halfW;
        }
      }
      const setback = maxCrossHalfW + 1.65;
      if (leg.segLen < setback + 1.5) continue;

      const cx = junc.x + leg.dirX * setback;
      const cz = junc.z + leg.dirZ * setback;
      // Verify crosswalk center sits strictly clear of any other crossing road's asphalt
      if (roadGrid.minOtherRoadClearance(cx, cz, leg.roadIdx) < 0.35) continue;

      const rx = -leg.dirZ;
      const rz = leg.dirX;
      const usableHalfW = leg.halfW - 0.85;
      if (usableHalfW < 1.5) continue;

      const cwY = leg.roadY + 0.015;
      const barW = 0.52;
      const barHalfLen = 1.22;
      const spacing = 1.18;
      const count = Math.max(2, Math.floor((usableHalfW * 2) / spacing));
      const totalSpan = (count - 1) * spacing;
      const startOff = -totalSpan * 0.5;

      for (let b = 0; b < count; b++) {
        const off = startOff + b * spacing;
        const bx = cx + rx * off;
        const bz = cz + rz * off;
        const hw = barW * 0.5;
        const base = crosswalkBuf.positions.length / 3;
        crosswalkBuf.positions.push(
          bx - rx * hw - leg.dirX * barHalfLen, cwY, bz - rz * hw - leg.dirZ * barHalfLen,
          bx + rx * hw - leg.dirX * barHalfLen, cwY, bz + rz * hw - leg.dirZ * barHalfLen,
          bx + rx * hw + leg.dirX * barHalfLen, cwY, bz + rz * hw + leg.dirZ * barHalfLen,
          bx - rx * hw + leg.dirX * barHalfLen, cwY, bz - rz * hw + leg.dirZ * barHalfLen
        );
        crosswalkBuf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
        crosswalkBuf.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
        crosswalkBuf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
  }

  const { map: majorMap, roughnessMap: majorRough, normalMap: majorNormal } =
    createRoadAsphaltTexture();
  const majorMesh = new THREE.Mesh(
    finalizeGeometry(majorRoadBuf, true),
    new THREE.MeshStandardMaterial({
      map: majorMap,
      roughnessMap: majorRough,
      normalMap: majorNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.94,
      metalness: 0.12,
      envMapIntensity: 1.38,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  majorMesh.receiveShadow = true;

  const { map: localMap, roughnessMap: localRough, normalMap: localNormal } =
    createResidentialAsphaltTexture();
  const localMesh = new THREE.Mesh(
    finalizeGeometry(localRoadBuf, true),
    new THREE.MeshStandardMaterial({
      map: localMap,
      roughnessMap: localRough,
      normalMap: localNormal,
      normalScale: new THREE.Vector2(0.8, 0.8),
      roughness: 0.95,
      metalness: 0.08,
      envMapIntensity: 1.22,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    })
  );
  localMesh.receiveShadow = true;

  const roadsMesh = new THREE.Group();
  roadsMesh.add(localMesh, majorMesh);

  // Assemble raised 3D sidewalk group: broom-finished concrete top + vertical Chelmsford granite curbs + ADA tactile pads + crosswalks
  const sidewalksMesh = new THREE.Group();
  const { map: walkMap, normalMap: walkNormal, roughnessMap: walkRough } = createSidewalkTexture();
  const walkTopMesh = new THREE.Mesh(
    finalizeGeometry(walkTopBuf, true),
    new THREE.MeshStandardMaterial({
      map: walkMap,
      normalMap: walkNormal,
      normalScale: new THREE.Vector2(0.75, 0.75),
      roughnessMap: walkRough,
      roughness: 0.92,
      metalness: 0.03,
    })
  );
  walkTopMesh.receiveShadow = true;
  sidewalksMesh.add(walkTopMesh);

  if (curbFaceBuf.indices.length > 0) {
    const { map: curbMap, normalMap: curbNormal } = createGraniteCurbTexture();
    const curbMesh = new THREE.Mesh(
      finalizeGeometry(curbFaceBuf, true),
      new THREE.MeshStandardMaterial({
        map: curbMap,
        normalMap: curbNormal,
        normalScale: new THREE.Vector2(0.95, 0.95),
        roughness: 0.86,
        metalness: 0.06,
      })
    );
    curbMesh.receiveShadow = true;
    curbMesh.castShadow = true;
    sidewalksMesh.add(curbMesh);
  }

  if (tactileBuf.indices.length > 0) {
    const tactileMesh = new THREE.Mesh(
      finalizeGeometry(tactileBuf, true),
      new THREE.MeshStandardMaterial({
        color: 0xdca81b,
        roughness: 0.68,
        metalness: 0.14,
      })
    );
    tactileMesh.receiveShadow = true;
    sidewalksMesh.add(tactileMesh);
  }

  if (crosswalkBuf.indices.length > 0) {
    const crosswalkMesh = new THREE.Mesh(
      finalizeGeometry(crosswalkBuf, true),
      new THREE.MeshStandardMaterial({
        color: 0xebe9e2,
        roughness: 0.82,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      })
    );
    crosswalkMesh.receiveShadow = true;
    sidewalksMesh.add(crosswalkMesh);
  }

  return { roadsMesh, sidewalksMesh };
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

function buildStreetProps(
  parent: THREE.Group,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): void {
  const hydrantSpots: [number, number][] = [];
  const signSpots: [number, number, number][] = [];

  for (let rIdx = 0; rIdx < REVERE_CITY.roads.length; rIdx++) {
    const road = REVERE_CITY.roads[rIdx];
    const pts = road.p;
    const swSpec = getRoadSidewalkSpec(road);
    if (!swSpec.hasSidewalk) continue;
    const halfW = getEffectiveRoadWidth(road) * 0.5;
    if (road.t <= 1) {
      for (let i = 0; i < pts.length - 1 && hydrantSpots.length < 240; i += 4) {
        const a = pts[i];
        const b = pts[i + 1];
        const dx = b[0] - a[0];
        const dz = b[1] - a[1];
        const len = Math.hypot(dx, dz);
        if (len < 14) continue;
        const nx = -dz / len;
        const nz = dx / len;
        const { rightW } = getSegmentSidewalkWidths(road, nx);
        if (rightW <= 0.1) continue;
        const off = halfW + Math.min(0.65, rightW * 0.35);
        const hx = a[0] + dx * 0.3 + nx * off;
        const hz = a[1] + dz * 0.3 + nz * off;
        if (roadGrid.minCurbClearance(hx, hz) < 0.35) continue;
        if (collider.resolveCircle(hx, hz, 0.5).hit) continue;
        hydrantSpots.push([hx, hz]);
      }
    }
    // Red octagonal STOP signs & green street signs strictly on residential sidewalks (clear of all roads!)
    if (road.t === 2 && pts.length >= 2 && signSpots.length < 180) {
      const a = pts[0];
      const b = pts[1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len >= 12) {
        const nx = -dz / len;
        const nz = dx / len;
        const off = halfW + 0.55;
        const sx = a[0] + (dx / len) * 5.0 + nx * off;
        const sz = a[1] + (dz / len) * 5.0 + nz * off;
        if (roadGrid.minCurbClearance(sx, sz) >= 0.35 && !collider.resolveCircle(sx, sz, 0.45).hit) {
          signSpots.push([sx, sz, Math.atan2(dx, -dz)]);
        }
      }
    }
  }

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  if (hydrantSpots.length > 0) {
    const hyds = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.16, 0.2, 0.78, 8),
      new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.42, metalness: 0.28 }),
      hydrantSpots.length
    );
    hydrantSpots.forEach(([x, z], i) => {
      dummy.position.set(x, SIDEWALK_HEIGHT + 0.38, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      hyds.setMatrixAt(i, dummy.matrix);
    });
    hyds.instanceMatrix.needsUpdate = true;
    parent.add(hyds);
  }

  // Neighborhood STOP signs + green MA street-name signs
  if (signSpots.length > 0) {
    const poles = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.045, 0.05, 2.85, 6),
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.72, roughness: 0.35 }),
      signSpots.length
    );
    const stopOcts = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.34, 0.34, 0.04, 8),
      new THREE.MeshStandardMaterial({ color: 0xc81e1e, roughness: 0.4, metalness: 0.15 }),
      signSpots.length
    );
    const nameBlades = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.88, 0.19, 0.05),
      new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.48, metalness: 0.12 }),
      signSpots.length
    );
    signSpots.forEach(([x, z, ang], i) => {
      dummy.position.set(x, SIDEWALK_HEIGHT + 1.42, z);
      dummy.rotation.set(0, -ang, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      poles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, SIDEWALK_HEIGHT + 2.26, z);
      dummy.rotation.set(Math.PI / 2, 0, ang);
      dummy.updateMatrix();
      stopOcts.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, SIDEWALK_HEIGHT + 2.82, z);
      dummy.rotation.set(0, -ang + Math.PI / 4, 0);
      dummy.updateMatrix();
      nameBlades.setMatrixAt(i, dummy.matrix);
    });
    poles.instanceMatrix.needsUpdate = true;
    stopOcts.instanceMatrix.needsUpdate = true;
    nameBlades.instanceMatrix.needsUpdate = true;
    parent.add(poles, stopOcts, nameBlades);
  }

  // Revere Beach seawall & promenade benches — audited so segments NEVER cut across waterfront streets!
  const wallBuf = createBuffers();
  const railBuf = createBuffers();
  const wallSteps = 120;
  for (let i = 0; i < wallSteps; i++) {
    const za = -2650 + (5100 * i) / wallSteps;
    const zb = -2650 + (5100 * (i + 1)) / wallSteps;
    const xa = getCoastXAtZ(za) - 42;
    const xb = getCoastXAtZ(zb) - 42;
    const dx = xb - xa;
    const dz = zb - za;
    const len = Math.hypot(dx, dz);
    if (len < 1) continue;
    const mx = (xa + xb) * 0.5;
    const mz = (za + zb) * 0.5;
    // Skip any seawall segment that would intersect a street or building (e.g. Point of Pines / Beachmont)
    if (
      roadGrid.minCurbClearance(mx, mz) < 1.5 ||
      roadGrid.minCurbClearance(xa, za) < 1.2 ||
      roadGrid.minCurbClearance(xb, zb) < 1.2 ||
      collider.resolveCircle(mx, mz, 1.2).hit
    ) {
      continue;
    }
    const tx = dx / len, tz = dz / len;
    const nx = -tz, nz = tx;
    appendOrientedBox(wallBuf, mx, 0, mz, tx, tz, nx, nz, len + 0.15, 0.72, 0.48);
    appendOrientedBox(railBuf, mx, 1.02, mz, tx, tz, nx, nz, len + 0.15, 0.08, 0.08);
  }
  if (wallBuf.indices.length > 0) {
    const seawallMesh = new THREE.Mesh(
      finalizeGeometry(wallBuf, true),
      new THREE.MeshStandardMaterial({ color: 0xc8c2b6, roughness: 0.88 })
    );
    seawallMesh.receiveShadow = true;
    const railMesh = new THREE.Mesh(
      finalizeGeometry(railBuf, true),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.45, metalness: 0.65 })
    );
    parent.add(seawallMesh, railMesh);
  }

  const benchSpots: [number, number][] = [];
  for (let i = 0; i < 60; i++) {
    const z = -2650 + i * 86;
    const x = getCoastXAtZ(z) - 46;
    if (roadGrid.minCurbClearance(x, z) >= 1.2 && !collider.resolveCircle(x, z, 1.0).hit) {
      benchSpots.push([x, z]);
    }
  }
  if (benchSpots.length > 0) {
    const benches = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.75, 0.55, 2.2),
      new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.85 }),
      benchSpots.length
    );
    benchSpots.forEach(([x, z], i) => {
      dummy.position.set(x, 0.35, z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      benches.setMatrixAt(i, dummy.matrix);
    });
    benches.instanceMatrix.needsUpdate = true;
    parent.add(benches);
  }

  // Colorful beach umbrellas & towels strictly on the open sandy beach (clear of all roads & houses!)
  const umbSpots: [number, number, number][] = [];
  for (let i = 0; i < 115; i++) {
    const z = -2550 + i * 44 + Math.sin(i * 3.7) * 12;
    const x = getCoastXAtZ(z) - 18 - ((i * 19) % 18);
    if (roadGrid.minCurbClearance(x, z) < 3.0 || collider.resolveCircle(x, z, 2.2).hit) continue;
    umbSpots.push([x, z, i]);
  }
  if (umbSpots.length > 0) {
    const umbPoles = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.035, 0.04, 2.35, 6),
      new THREE.MeshStandardMaterial({ color: 0xe2e8f0, metalness: 0.4, roughness: 0.4 }),
      umbSpots.length
    );
    const umbTops = new THREE.InstancedMesh(
      new THREE.ConeGeometry(1.55, 0.62, 8),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.72 }),
      umbSpots.length
    );
    const towelGeom = new THREE.PlaneGeometry(1.15, 2.05);
    towelGeom.rotateX(-Math.PI / 2);
    const towels = new THREE.InstancedMesh(
      towelGeom,
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92 }),
      umbSpots.length
    );
    const beachPalette = [0xe11d48, 0x0284c7, 0xf59e0b, 0x10b981, 0x6366f1, 0xf97316, 0xec4899, 0x14b8a6];
    umbSpots.forEach(([x, z, seed], i) => {
      const tilt = ((seed % 5) - 2) * 0.07;
      dummy.position.set(x, 1.15, z);
      dummy.rotation.set(tilt, seed * 1.1, tilt * 0.6);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      umbPoles.setMatrixAt(i, dummy.matrix);

      dummy.position.set(x, 2.32, z);
      dummy.updateMatrix();
      umbTops.setMatrixAt(i, dummy.matrix);
      col.setHex(beachPalette[seed % beachPalette.length]);
      umbTops.setColorAt(i, col);

      dummy.position.set(x + 0.9, 0.06, z + 0.5);
      dummy.rotation.set(0, seed * 0.8, 0);
      dummy.updateMatrix();
      towels.setMatrixAt(i, dummy.matrix);
      col.setHex(beachPalette[(seed + 3) % beachPalette.length]);
      towels.setColorAt(i, col);
    });
    umbPoles.instanceMatrix.needsUpdate = true;
    umbTops.instanceMatrix.needsUpdate = true;
    towels.instanceMatrix.needsUpdate = true;
    if (umbTops.instanceColor) umbTops.instanceColor.needsUpdate = true;
    if (towels.instanceColor) towels.instanceColor.needsUpdate = true;
    parent.add(umbPoles, umbTops, towels);
  }
}

/**
 * Helper to append a transformed THREE.BufferGeometry into a GeomBuffers accumulator.
 */
function appendGeometryToBuffers(
  dst: GeomBuffers,
  src: THREE.BufferGeometry,
  mat4: THREE.Matrix4,
  customNormalCenter?: THREE.Vector3
): void {
  const posAttr = src.getAttribute('position');
  const normAttr = src.getAttribute('normal');
  const uvAttr = src.getAttribute('uv');
  const idx = src.getIndex();
  const base = dst.positions.length / 3;
  const normalMat = new THREE.Matrix3().getNormalMatrix(mat4);
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();

  for (let i = 0; i < posAttr.count; i++) {
    v.fromBufferAttribute(posAttr, i).applyMatrix4(mat4);
    dst.positions.push(v.x, v.y, v.z);
    if (customNormalCenter) {
      n.copy(v).sub(customNormalCenter);
      n.y += 1.4; // soft upward sky bias so leafy crowns catch warm daylight naturally
      if (n.lengthSq() < 1e-5) n.set(0, 1, 0);
      else n.normalize();
    } else if (normAttr) {
      n.fromBufferAttribute(normAttr, i).applyMatrix3(normalMat).normalize();
    } else {
      n.set(0, 1, 0);
    }
    dst.normals.push(n.x, n.y, n.z);
    if (uvAttr) {
      dst.uvs.push(uvAttr.getX(i), uvAttr.getY(i));
    } else {
      dst.uvs.push(0, 0);
    }
  }
  if (idx) {
    for (let i = 0; i < idx.count; i++) {
      dst.indices.push(base + idx.getX(i));
    }
  } else {
    for (let i = 0; i < posAttr.count; i++) {
      dst.indices.push(base + i);
    }
  }
}

/**
 * Builds sleek contoured parked-car geometry (sloped hood, windshield, greenhouse, trunk & ROUND tires)
 * so curbside parked cars look realistic and proportionate to our Porsche 911 & Camry!
 */
function createContouredCarGeometry(): {
  bodyGeom: THREE.BufferGeometry;
  cabinGeom: THREE.BufferGeometry;
  wheelsGeom: THREE.BufferGeometry;
} {
  const bodyShape = new THREE.Shape();
  bodyShape.moveTo(-2.2, 0.26);
  bodyShape.lineTo(2.2, 0.26);
  bodyShape.lineTo(2.26, 0.56);
  bodyShape.lineTo(2.12, 0.85);
  bodyShape.lineTo(1.22, 0.94);
  bodyShape.lineTo(-1.32, 0.94);
  bodyShape.lineTo(-2.14, 0.80);
  bodyShape.lineTo(-2.26, 0.52);
  bodyShape.closePath();

  const bodyGeom = new THREE.ExtrudeGeometry(bodyShape, {
    depth: 1.80,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 2,
  });
  bodyGeom.translate(0, 0, -0.90);
  bodyGeom.rotateY(-Math.PI / 2);

  const cabShape = new THREE.Shape();
  cabShape.moveTo(-1.16, 0.90);
  cabShape.lineTo(1.26, 0.90);
  cabShape.lineTo(0.82, 1.44);
  cabShape.lineTo(-0.74, 1.44);
  cabShape.closePath();
  const cabinGeom = new THREE.ExtrudeGeometry(cabShape, {
    depth: 1.50,
    bevelEnabled: true,
    bevelThickness: 0.04,
    bevelSize: 0.03,
    bevelSegments: 1,
  });
  cabinGeom.translate(0, 0, -0.75);
  cabinGeom.rotateY(-Math.PI / 2);

  // Real cylindrical tires instead of blocky wheel boxes!
  const wheelBuf = createBuffers();
  const singleTire = new THREE.CylinderGeometry(0.32, 0.32, 0.23, 12);
  singleTire.rotateZ(Math.PI / 2);
  const m = new THREE.Matrix4();
  const wheelPos: [number, number][] = [
    [-0.86, -1.36],
    [0.86, -1.36],
    [-0.86, 1.36],
    [0.86, 1.36],
  ];
  for (const [wx, wz] of wheelPos) {
    m.makeTranslation(wx, 0.33, wz);
    appendGeometryToBuffers(wheelBuf, singleTire, m);
  }
  const wheelsGeom = finalizeGeometry(wheelBuf);

  return { bodyGeom, cabinGeom, wheelsGeom };
}

function buildParkedCars(
  parent: THREE.Group,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): void {
  const spots: [number, number, number][] = [];
  for (let rIdx = 0; rIdx < REVERE_CITY.roads.length; rIdx++) {
    const road = REVERE_CITY.roads[rIdx];
    const effW = getEffectiveRoadWidth(road);
    // Allow authentic curbside parallel parking only on streets wide enough (>= 7.2m) so narrow courts stay clear!
    if (effW < 7.2) continue;
    const isBeachBlvd = road.t === 0 && road.n.toLowerCase().includes('revere beach') && effW >= 14.5;
    if (road.t === 0 && !isBeachBlvd) continue;
    const pts = road.p;
    for (let i = 0; i < pts.length - 1 && spots.length < 340; i += 2) {
      const a = pts[i];
      const b = pts[i + 1];
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 22) continue; // Only park along clear mid-block straightaways
      const nx = -dz / len;
      const nz = dx / len;
      // Tucked realistically inside the curb parking lane (~1.15m inside the granite curb!)
      const offset = effW * 0.5 - 1.15;
      const side = spots.length % 2 === 0 ? 1 : -1;
      const px = (a[0] + b[0]) * 0.5 + nx * offset * side;
      const pz = (a[1] + b[1]) * 0.5 + nz * offset * side;
      // Never park in or near a cross-street intersection or clipping a building!
      if (roadGrid.isNearOtherRoad(px, pz, rIdx, 10.5)) continue;
      if (collider.resolveCircle(px, pz, 1.6).hit) continue;
      spots.push([px, pz, Math.atan2(dx, -dz) + (side < 0 ? Math.PI : 0)]);
    }
  }

  const count = spots.length;
  if (count === 0) return;

  const { bodyGeom, cabinGeom, wheelsGeom } = createContouredCarGeometry();
  const bodies = new THREE.InstancedMesh(
    bodyGeom,
    new THREE.MeshPhysicalMaterial({
      roughness: 0.22,
      metalness: 0.55,
      clearcoat: 0.9,
      clearcoatRoughness: 0.08,
    }),
    count
  );
  const cabins = new THREE.InstancedMesh(
    cabinGeom,
    new THREE.MeshPhysicalMaterial({
      color: 0x111a24,
      roughness: 0.08,
      metalness: 0.78,
      clearcoat: 1.0,
    }),
    count
  );
  const wheels = new THREE.InstancedMesh(
    wheelsGeom,
    new THREE.MeshStandardMaterial({ color: 0x15171b, roughness: 0.88 }),
    count
  );
  bodies.castShadow = true;
  bodies.receiveShadow = true;

  const palette = [
    0xdbe2ea, 0x263140, 0xf1f5f9, 0x1d3c6e, 0x8c2424,
    0x334155, 0x4b5d4e, 0x94a3b8, 0x181c22, 0xb45309,
  ];
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  spots.forEach(([x, z, ang], i) => {
    const sc = i % 3 === 0 ? 1.04 : 0.98;
    const sy = i % 3 === 0 ? 1.14 : 0.96;
    dummy.position.set(x, 0.12, z);
    dummy.rotation.set(0, -ang, 0);
    dummy.scale.set(sc, sy, sc);
    dummy.updateMatrix();
    bodies.setMatrixAt(i, dummy.matrix);
    cabins.setMatrixAt(i, dummy.matrix);
    wheels.setMatrixAt(i, dummy.matrix);
    col.setHex(palette[i % palette.length]);
    bodies.setColorAt(i, col);
  });

  bodies.instanceMatrix.needsUpdate = true;
  if (bodies.instanceColor) bodies.instanceColor.needsUpdate = true;
  cabins.instanceMatrix.needsUpdate = true;
  wheels.instanceMatrix.needsUpdate = true;
  parent.add(bodies, cabins, wheels);
}

/**
 * Multi-card alpha-cutout organic bush geometry (zero blocky dodecahedrons!).
 */
function buildLeafyBushGeometry(): THREE.BufferGeometry {
  const buf = createBuffers();
  const card = new THREE.PlaneGeometry(1.35, 1.12);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const center = new THREE.Vector3(0, 0.35, 0);

  const specs: [number, number, number, number, number, number][] = [
    [0, 0.48, 0, 0.15, 0.0, 1.0],
    [0, 0.48, 0, -0.15, Math.PI / 3, 1.0],
    [0, 0.48, 0, 0.18, (Math.PI * 2) / 3, 0.96],
    [0.24, 0.42, 0.16, 0.45, 0.5, 0.85],
    [-0.24, 0.42, -0.16, -0.45, 2.2, 0.85],
    [0, 0.72, 0, 1.25, 0.9, 0.88],
  ];
  for (const [x, y, z, rx, ry, sc] of specs) {
    e.set(rx, ry, 0);
    q.setFromEuler(e);
    p.set(x, y, z);
    s.set(sc, sc, sc);
    m.compose(p, q, s);
    appendGeometryToBuffers(buf, card, m, center);
  }
  return finalizeGeometry(buf);
}

/**
 * Adds authentic Northeast Revere residential yard details: asphalt driveways,
 * white picket & wood privacy fences, and leafy green front-yard shrubs — strictly audited
 * against RoadClearanceGrid so ZERO fences, bushes, or driveways intrude into roads!
 */
function buildResidentialYards(
  parent: THREE.Group,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  foliageTex: THREE.CanvasTexture
): void {
  const driveSpots: [number, number, number, number, number][] = [];
  const fenceSpots: [number, number, number, number, number][] = [];
  const bushSpots: [number, number, number][] = [];

  for (let i = 0; i < REVERE_CITY.buildings.length; i++) {
    const b = REVERE_CITY.buildings[i];
    const arch = b.a ?? 3;
    if (arch !== 2 && arch !== 3 && arch !== 4 && arch !== 7) continue;
    if (!b.ob) continue;
    const [cx, cz, ux, uz, hl, hw] = b.ob;
    const vx = -uz;
    const vz = ux;
    const fx = b.f !== undefined ? Math.sin(b.f) : vx;
    const fz = b.f !== undefined ? Math.cos(b.f) : vz;
    const vDot = vx * fx + vz * fz;
    const uDot = ux * fx + uz * fz;
    let fnx = vx, fnz = vz, ftx = ux, ftz = uz, fHalf = hw, sHalf = hl;
    if (Math.abs(uDot) > Math.abs(vDot)) {
      const s = uDot >= 0 ? 1 : -1;
      fnx = ux * s; fnz = uz * s; ftx = -vz * s; ftz = vx * s; fHalf = hl; sHalf = hw;
    } else if (vDot < 0) {
      fnx = -vx; fnz = -vz; ftx = -ux; ftz = -uz;
    }
    const rotY = Math.atan2(ftx, ftz);

    // Front-yard leafy shrubs strictly outside roads & buildings
    if (bushSpots.length < 1500 && i % 2 === 0) {
      for (const side of [-0.62, 0.62]) {
        const bx = cx + fnx * (fHalf + 0.72) + ftx * (sHalf * side);
        const bz = cz + fnz * (fHalf + 0.72) + ftz * (sHalf * side);
        if (roadGrid.minCurbClearance(bx, bz) < 2.1) continue;
        if (collider.resolveCircle(bx, bz, 0.25).hit) continue;
        bushSpots.push([bx, bz, 0.72 + ((i * 13) % 7) * 0.08]);
      }
    }

    // Asphalt driveway apron strictly between house and sidewalk (never jutting into road asphalt!)
    if (driveSpots.length < 900 && (arch === 7 || i % 4 === 0)) {
      const side = i % 2 === 0 ? 1 : -1;
      const dLen = Math.min(7.5, fHalf * 1.2 + 2.2);
      const dx = cx + ftx * (sHalf + 1.85) * side + fnx * (fHalf * 0.45);
      const dz = cz + ftz * (sHalf + 1.85) * side + fnz * (fHalf * 0.45);
      const tipX = dx + fnx * (dLen * 0.5);
      const tipZ = dz + fnz * (dLen * 0.5);
      if (
        roadGrid.minCurbClearance(dx, dz) >= 2.0 &&
        roadGrid.minCurbClearance(tipX, tipZ) >= 1.55 &&
        !collider.resolveCircle(dx, dz, 1.2).hit
      ) {
        driveSpots.push([dx, dz, Math.atan2(fnx, fnz), 2.9, dLen]);
      }
    }

    // Front white picket or cedar fence — verify center AND both endpoints are well clear of sidewalks/roads!
    if (fenceSpots.length < 850 && i % 3 === 0) {
      const isWhite = arch === 4 || i % 2 === 0 ? 1 : 0;
      const fLen = Math.min(7.8, sHalf * 1.45);
      const fcx = cx + fnx * (fHalf + 2.8);
      const fcz = cz + fnz * (fHalf + 2.8);
      const e0x = fcx - ftx * (fLen * 0.5), e0z = fcz - ftz * (fLen * 0.5);
      const e1x = fcx + ftx * (fLen * 0.5), e1z = fcz + ftz * (fLen * 0.5);
      if (
        roadGrid.minCurbClearance(fcx, fcz) >= 2.1 &&
        roadGrid.minCurbClearance(e0x, e0z) >= 2.0 &&
        roadGrid.minCurbClearance(e1x, e1z) >= 2.0 &&
        !collider.resolveCircle(fcx, fcz, 0.35).hit
      ) {
        fenceSpots.push([fcx, fcz, rotY, fLen, isWhite]);
      }
    }
  }

  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  if (driveSpots.length > 0) {
    const driveGeom = new THREE.PlaneGeometry(1, 1);
    driveGeom.rotateX(-Math.PI / 2);
    const drives = new THREE.InstancedMesh(
      driveGeom,
      new THREE.MeshStandardMaterial({ color: 0x3b4048, roughness: 0.92, metalness: 0.04 }),
      driveSpots.length
    );
    drives.receiveShadow = true;
    driveSpots.forEach(([x, z, rot, w, l], i) => {
      dummy.position.set(x, 0.045, z);
      dummy.rotation.set(0, rot, 0);
      dummy.scale.set(w, 1, l);
      dummy.updateMatrix();
      drives.setMatrixAt(i, dummy.matrix);
    });
    drives.instanceMatrix.needsUpdate = true;
    parent.add(drives);
  }

  if (fenceSpots.length > 0) {
    const picketBuf = createBuffers();
    const picketPostBuf = createBuffers();
    const cedarSpots: [number, number, number, number][] = [];

    for (const [x, z, rot, len, isWhite] of fenceSpots) {
      if (isWhite === 1) {
        const tx = Math.sin(rot);
        const tz = Math.cos(rot);
        const nx = -tz;
        const nz = tx;
        const half = len * 0.5;
        const ax = x - tx * half;
        const az = z - tz * half;
        const bx = x + tx * half;
        const bz = z + tz * half;
        const h = 0.96;
        appendQuad(
          picketBuf,
          [ax, 0.02, az],
          [bx, 0.02, bz],
          [bx, h, bz],
          [ax, h, az],
          Math.max(1, len / 1.35),
          1
        );
        appendOrientedBox(picketPostBuf, ax, 0, az, tx, tz, nx, nz, 0.11, h + 0.06, 0.11);
        appendOrientedBox(picketPostBuf, bx, 0, bz, tx, tz, nx, nz, 0.11, h + 0.06, 0.11);
      } else {
        cedarSpots.push([x, z, rot, len]);
      }
    }

    if (picketBuf.indices.length > 0) {
      const picketTex = createWoodPicketFenceTexture();
      const picketMesh = new THREE.Mesh(
        finalizeGeometry(picketBuf),
        new THREE.MeshStandardMaterial({
          map: picketTex,
          alphaTest: 0.4,
          side: THREE.DoubleSide,
          roughness: 0.82,
          metalness: 0.02,
        })
      );
      picketMesh.receiveShadow = true;
      parent.add(picketMesh);

      const postsMesh = new THREE.Mesh(
        finalizeGeometry(picketPostBuf, true),
        new THREE.MeshStandardMaterial({ color: 0xf4f1e8, roughness: 0.8 })
      );
      postsMesh.receiveShadow = true;
      parent.add(postsMesh);
    }

    if (cedarSpots.length > 0) {
      const cedar = new THREE.InstancedMesh(
        new THREE.BoxGeometry(0.14, 1.0, 1.0),
        new THREE.MeshStandardMaterial({ color: 0x8f775d, roughness: 0.88 }),
        cedarSpots.length
      );
      cedar.receiveShadow = true;
      cedarSpots.forEach(([x, z, rot, len], i) => {
        dummy.position.set(x, 0.68, z);
        dummy.rotation.set(0, rot, 0);
        dummy.scale.set(1, 1.34, len);
        dummy.updateMatrix();
        cedar.setMatrixAt(i, dummy.matrix);
      });
      cedar.instanceMatrix.needsUpdate = true;
      parent.add(cedar);
    }
  }

  if (bushSpots.length > 0) {
    const bushGeom = buildLeafyBushGeometry();
    const bushes = new THREE.InstancedMesh(
      bushGeom,
      new THREE.MeshStandardMaterial({
        map: foliageTex,
        alphaTest: 0.42,
        side: THREE.DoubleSide,
        color: 0xffffff,
        roughness: 0.84,
      }),
      bushSpots.length
    );
    bushes.receiveShadow = true;
    const bushPalette = [0x92b886, 0x9ec48e, 0x82a878, 0xa8cc94, 0x8cb37e];
    bushSpots.forEach(([x, z, sc], i) => {
      dummy.position.set(x, 0.0, z);
      dummy.rotation.set(0, i * 1.1, 0);
      dummy.scale.set(sc * 1.15, sc * 0.92, sc * 1.15);
      dummy.updateMatrix();
      bushes.setMatrixAt(i, dummy.matrix);
      col.setHex(bushPalette[i % bushPalette.length]);
      bushes.setColorAt(i, col);
    });
    bushes.instanceMatrix.needsUpdate = true;
    if (bushes.instanceColor) bushes.instanceColor.needsUpdate = true;
    parent.add(bushes);
  }
}

function buildStreetlights(
  parent: THREE.Group,
  lampGlowMaterial: THREE.MeshBasicMaterial,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): THREE.MeshBasicMaterial {
  const lampPositions: [number, number, number][] = [];
  for (const road of REVERE_CITY.roads) {
    if (road.t > 1) continue;
    const pts = road.p;
    const halfW = getEffectiveRoadWidth(road) * 0.5;
    let accum = 0;
    const spacing = road.t === 0 ? 52 : 40;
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
      const offset = halfW + 1.5;

      let d = spacing - (accum % spacing);
      while (d < len && lampPositions.length < 750) {
        const t = d / len;
        const side = lampPositions.length % 2 === 0 ? 1 : -1;
        const lx = ax + dx * t + nx * offset * side;
        const lz = az + dz * t + nz * offset * side;
        if (roadGrid.minCurbClearance(lx, lz) >= 0.7 && !collider.resolveCircle(lx, lz, 0.6).hit) {
          lampPositions.push([lx, lz, Math.atan2(dx, -dz)]);
        }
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
    dummy.scale.set(1, 1, 1);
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

/**
 * Compound tapered trunk + 4 forked main limbs + 3 secondary upper branches (1 draw call via InstancedMesh!).
 */
function buildTreeWoodGeometry(): THREE.BufferGeometry {
  const buf = createBuffers();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3(1, 1, 1);

  // Flared oak/maple trunk
  const trunk = new THREE.CylinderGeometry(0.19, 0.39, 3.8, 8);
  m.makeTranslation(0, 1.85, 0);
  appendGeometryToBuffers(buf, trunk, m);

  // 4 primary angled forked boughs reaching out into the leafy crown
  const bough = new THREE.CylinderGeometry(0.065, 0.145, 2.35, 6);
  const boughs: [number, number, number, number, number, number][] = [
    [0.52, 3.85, 0.15, 0.25, 0.2, -0.52],
    [-0.48, 3.95, 0.32, 0.45, 1.4, 0.50],
    [0.18, 4.10, -0.52, -0.54, 2.6, -0.22],
    [-0.28, 3.75, -0.45, -0.48, 4.1, 0.38],
  ];
  for (const [bx, by, bz, rx, ry, rz] of boughs) {
    e.set(rx, ry, rz);
    q.setFromEuler(e);
    p.set(bx, by, bz);
    m.compose(p, q, s);
    appendGeometryToBuffers(buf, bough, m);
  }

  // 2 smaller upper leader branches
  const upper = new THREE.CylinderGeometry(0.04, 0.08, 1.55, 5);
  for (const [ux, uy, uz, rx, rz] of [
    [0.22, 4.95, 0.12, 0.2, -0.24],
    [-0.25, 5.05, -0.18, -0.26, 0.28],
  ] as [number, number, number, number, number][]) {
    e.set(rx, 0, rz);
    q.setFromEuler(e);
    p.set(ux, uy, uz);
    m.compose(p, q, s);
    appendGeometryToBuffers(buf, upper, m);
  }

  return finalizeGeometry(buf);
}

/**
 * Volumetric 14-card alpha-cutout deciduous leaf-cluster crown with soft outward-smoothed canopy normals
 * so every oak & maple shows hundreds of individual crisp sunlit leaves (zero blocky icosahedrons!).
 */
function buildLeafyCrownGeometry(): THREE.BufferGeometry {
  const buf = createBuffers();
  const card = new THREE.PlaneGeometry(3.55, 3.55);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const p = new THREE.Vector3();
  const s = new THREE.Vector3();
  const crownCenter = new THREE.Vector3(0, 4.65, 0);

  // 10 lush intersecting leaf-spray cards: 5 lower perimeter boughs + 3 mid-canopy + 2 top crown caps
  const cards: [number, number, number, number, number, number, number][] = [
    [1.35, 4.35, 0.12, 0.28, 0.18, 0.18, 1.04],
    [0.42, 4.42, 1.30, 0.30, 1.32, -0.15, 1.02],
    [-1.08, 4.32, 0.88, -0.26, 2.48, 0.16, 1.04],
    [-1.12, 4.40, -0.84, 0.28, 3.72, -0.16, 1.02],
    [0.52, 4.44, -1.24, -0.28, 5.05, 0.15, 1.00],
    [0.72, 5.42, 0.48, -0.44, 0.65, 0.22, 0.96],
    [-0.76, 5.48, 0.36, 0.42, 2.25, -0.22, 0.96],
    [0.05, 5.52, -0.82, -0.46, 4.10, 0.18, 0.95],
    [0.10, 6.22, 0.08, 1.18, 0.42, 0.14, 1.00],
    [-0.08, 5.12, -0.06, 0.20, 1.65, -0.10, 0.96],
  ];

  for (const [cx, cy, cz, rx, ry, rz, sc] of cards) {
    e.set(rx, ry, rz);
    q.setFromEuler(e);
    p.set(cx, cy, cz);
    s.set(sc, sc * 0.95, sc);
    m.compose(p, q, s);
    appendGeometryToBuffers(buf, card, m, crownCenter);
  }
  return finalizeGeometry(buf);
}

/**
 * Detailed New England oaks, maples & coastal trees with alpha-cutout leafy crowns and
 * strict RoadClearanceGrid + building + coastline auditing (GUARANTEED 0 trees in roads or houses!).
 */
function buildParkTrees(
  parent: THREE.Group,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  foliageTex: THREE.CanvasTexture
): void {
  const spots: [number, number, number][] = [];
  let seed = 9001;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  const canPlaceTree = (x: number, z: number): boolean => {
    if (isOceanCoordinate(x, z)) return false;
    if (x > getCoastXAtZ(z) - 45) return false; // Stay off sandy beach & seawall
    if (isInsideAthleticArea(x, z, 4.5)) return false; // STRICT: NEVER plant trees inside courts, baseball diamonds, or stadium!
    if (roadGrid.minCurbClearance(x, z) < 3.4) return false; // STRICT: at least 3.4m clear of EVERY road curb!
    if (collider.resolveCircle(x, z, 2.5).hit) return false; // STRICT: clear of EVERY house & porch!
    return true;
  };

  // 1. Park groves — line real park perimeters while keeping athletic courts & ballfields 100% open!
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
    if (isInsideAthleticArea(cx, cz, 1.0)) continue;
    const count = Math.min(10, Math.max(3, Math.floor(poly.length / 2)));
    for (let i = 0; i < count && spots.length < 520; i++) {
      const p = poly[Math.floor(rand() * poly.length)];
      const mix = 0.68 + rand() * 0.26; // Natural park-edge shade trees (never center of fields!)
      const tx = cx + (p[0] - cx) * mix;
      const tz = cz + (p[1] - cz) * mix;
      if (!canPlaceTree(tx, tz)) continue;
      spots.push([tx, tz, 0.85 + rand() * 0.55]);
    }
  }

  // 2. Coastal boulevard shade trees inland of Revere Beach Blvd & Point of Pines
  for (let z = -2700; z <= 2500 && spots.length < 640; z += 56) {
    const tx = getCoastXAtZ(z) - 62 + (rand() - 0.5) * 14;
    if (!canPlaceTree(tx, z)) continue;
    spots.push([tx, z, 0.88 + rand() * 0.45]);
  }

  // 3. Neighborhood yard & tree-belt maples/oaks along residential blocks
  for (let rIdx = 0; rIdx < REVERE_CITY.roads.length && spots.length < 960; rIdx += 3) {
    const road = REVERE_CITY.roads[rIdx];
    if (road.t !== 2 || road.p.length < 2) continue;
    const a = road.p[0];
    const b = road.p[1];
    const dx = b[0] - a[0];
    const dz = b[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 18) continue;
    const nx = -dz / len;
    const nz = dx / len;
    const side = rIdx % 2 === 0 ? 1 : -1;
    const off = getEffectiveRoadWidth(road) * 0.5 + 4.4;
    const tx = (a[0] + b[0]) * 0.5 + nx * off * side;
    const tz = (a[1] + b[1]) * 0.5 + nz * off * side;
    if (!canPlaceTree(tx, tz)) continue;
    spots.push([tx, tz, 0.8 + rand() * 0.48]);
  }

  const count = spots.length;
  if (count === 0) return;

  const barkTex = createTreeBarkTexture();
  const woodGeom = buildTreeWoodGeometry();
  const woodMat = new THREE.MeshStandardMaterial({
    map: barkTex,
    roughness: 0.94,
    metalness: 0.02,
  });
  const trunks = new THREE.InstancedMesh(woodGeom, woodMat, count);
  trunks.castShadow = true;
  trunks.receiveShadow = true;

  const crownGeom = buildLeafyCrownGeometry();
  const crownMat = new THREE.MeshStandardMaterial({
    map: foliageTex,
    alphaTest: 0.42,
    side: THREE.DoubleSide,
    color: 0xffffff,
    roughness: 0.82,
    metalness: 0.02,
  });
  const crowns = new THREE.InstancedMesh(crownGeom, crownMat, count);
  crowns.castShadow = false;
  crowns.receiveShadow = true;

  // Natural New England summer/coastal leaf tints (multiplied gently over the painted green leaf texture!)
  const canopyTints = [
    0xd8ebd0, // lush coastal oak
    0xcbe3c2, // deep New England maple
    0xe6f2d4, // sunlit bright green
    0xd3e6c6, // natural elm
    0xefe2be, // warm golden-green birch accent
    0xc6ddc0, // cool shaded pine-oak green
  ];
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();

  spots.forEach(([x, z, scale], i) => {
    const yaw = i * 1.618;
    const tilt = ((i % 7) - 3) * 0.015;
    dummy.position.set(x, 0, z);
    dummy.rotation.set(tilt, yaw, -tilt * 0.7);
    dummy.scale.set(scale, scale * (0.94 + (i % 5) * 0.04), scale);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);
    crowns.setMatrixAt(i, dummy.matrix);
    col.setHex(canopyTints[i % canopyTints.length]);
    crowns.setColorAt(i, col);
  });

  trunks.instanceMatrix.needsUpdate = true;
  crowns.instanceMatrix.needsUpdate = true;
  if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
  parent.add(trunks, crowns);
}

/**
 * Renders all 402 audited real Revere fenced-off areas & barriers from OpenStreetMap
 * (MBTA Blue Line corridor, schools, athletic fields/stadiums, playgrounds, dog parks,
 * cemeteries, Suffolk Downs construction zones, industrial yards, retaining walls & guardrails)
 * in 7 batched draw calls and registers every segment as a solid vehicle collider.
 */
function buildAuditedFencesAndBarriers(
  parent: THREE.Group,
  collider: SpatialColliderGrid
): void {
  const fences = REVERE_CITY.fences;
  if (!fences || fences.length === 0) return;

  const chainBuf = createBuffers();
  const constBuf = createBuffers();
  const ironBuf = createBuffers();
  const wallBuf = createBuffers();
  const railBuf = createBuffers();
  const steelPostBuf = createBuffers();
  const ironPostBuf = createBuffers();

  for (const f of fences) {
    const pts = f.p;
    if (pts.length < 2) continue;
    const kind = f.k;
    const h = Math.max(0.75, f.h || 2.0);
    const postSpacing = kind === 5 ? 2.8 : kind === 3 ? 3.2 : 3.8;

    for (let i = 0; i < pts.length - 1; i++) {
      const ax = pts[i][0];
      const az = pts[i][1];
      const bx = pts[i + 1][0];
      const bz = pts[i + 1][1];
      const dx = bx - ax;
      const dz = bz - az;
      const len = Math.hypot(dx, dz);
      if (len < 0.25) continue;

      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;

      // Keep all 13 playable Revere basketball courts open for pedestrian walk-in access
      // (parksAndCourts.ts renders dedicated open-sideline baseline backstop fences!)
      if ((kind === 0 || kind === 1) && isNearBasketballCourt(mx, mz, 7.5)) continue;

      // Register solid physical barrier collision (verified >= +1.25m clear of all road curbs)
      collider.addBarrierSegment(ax, az, bx, bz);

      const tx = dx / len;
      const tz = dz / len;
      const nx = -tz;
      const nz = tx;

      if (kind === 0 || kind === 1) {
        // Galvanized chain-link fence (k=0 standard 2.0-2.2m, k=1 tall 3.4m athletic/stadium)
        appendQuad(
          chainBuf,
          [ax, 0.02, az],
          [bx, 0.02, bz],
          [bx, h, bz],
          [ax, h, az],
          Math.max(1, len / 2.2),
          1
        );
        if (kind === 1) {
          // Mid-height steel stabilizer rail on tall athletic/stadium fences
          appendOrientedBox(steelPostBuf, mx, h * 0.52, mz, tx, tz, nx, nz, len, 0.07, 0.07);
        }
      } else if (kind === 2) {
        // Construction site dark-green privacy mesh + hi-vis caution stripe (Suffolk Downs, etc.)
        appendQuad(
          constBuf,
          [ax, 0.02, az],
          [bx, 0.02, bz],
          [bx, h, bz],
          [ax, h, az],
          Math.max(1, len / 3.0),
          1
        );
      } else if (kind === 3) {
        // Black wrought-iron cemetery & historic park fencing
        appendQuad(
          ironBuf,
          [ax, 0.02, az],
          [bx, 0.02, bz],
          [bx, h, bz],
          [ax, h, az],
          Math.max(1, len / 1.8),
          1
        );
      } else if (kind === 4) {
        // Solid 3D concrete / granite retaining wall
        appendOrientedBox(
          wallBuf,
          mx,
          0,
          mz,
          tx,
          tz,
          nx,
          nz,
          len + 0.16,
          h,
          0.42,
          undefined,
          [0, 0, Math.max(1, len / 2.6), 1]
        );
      } else if (kind === 5) {
        // Highway galvanized W-beam guardrail
        appendOrientedBox(railBuf, mx, 0.46, mz, tx, tz, nx, nz, len + 0.08, 0.32, 0.16);
      }

      // Batched vertical posts along every fence/guardrail segment (except solid walls)
      if (kind !== 4) {
        const pBuf = kind === 3 ? ironPostBuf : steelPostBuf;
        const pSize = kind === 3 ? 0.11 : 0.09;
        const pH = kind === 5 ? 0.86 : h + 0.07;
        const steps = Math.max(1, Math.round(len / postSpacing));
        const startS = i === 0 ? 0 : 1; // avoid duplicating shared joint post
        for (let s = startS; s <= steps; s++) {
          const frac = s / steps;
          const px = ax + dx * frac;
          const pz = az + dz * frac;
          appendOrientedBox(pBuf, px, 0, pz, tx, tz, nx, nz, pSize, pH, pSize);
        }
      }
    }
  }

  if (chainBuf.indices.length > 0) {
    const chainTex = createChainLinkFenceTexture();
    const chainMesh = new THREE.Mesh(
      finalizeGeometry(chainBuf),
      new THREE.MeshStandardMaterial({
        map: chainTex,
        alphaTest: 0.35,
        side: THREE.DoubleSide,
        roughness: 0.42,
        metalness: 0.48,
      })
    );
    chainMesh.receiveShadow = true;
    parent.add(chainMesh);
  }

  if (constBuf.indices.length > 0) {
    const constTex = createConstructionFenceTexture();
    const constMesh = new THREE.Mesh(
      finalizeGeometry(constBuf),
      new THREE.MeshStandardMaterial({
        map: constTex,
        side: THREE.DoubleSide,
        roughness: 0.86,
        metalness: 0.04,
      })
    );
    constMesh.castShadow = true;
    constMesh.receiveShadow = true;
    parent.add(constMesh);
  }

  if (ironBuf.indices.length > 0) {
    const ironTex = createWroughtIronFenceTexture();
    const ironMesh = new THREE.Mesh(
      finalizeGeometry(ironBuf),
      new THREE.MeshStandardMaterial({
        map: ironTex,
        alphaTest: 0.4,
        side: THREE.DoubleSide,
        roughness: 0.38,
        metalness: 0.65,
      })
    );
    ironMesh.receiveShadow = true;
    parent.add(ironMesh);
  }

  if (wallBuf.indices.length > 0) {
    const wallTex = createConcreteWallTexture();
    const wallMesh = new THREE.Mesh(
      finalizeGeometry(wallBuf, true),
      new THREE.MeshStandardMaterial({
        map: wallTex,
        roughness: 0.92,
        metalness: 0.04,
      })
    );
    wallMesh.castShadow = true;
    wallMesh.receiveShadow = true;
    parent.add(wallMesh);
  }

  if (railBuf.indices.length > 0) {
    const railMesh = new THREE.Mesh(
      finalizeGeometry(railBuf, true),
      new THREE.MeshStandardMaterial({
        color: 0xc0c8d0,
        roughness: 0.34,
        metalness: 0.72,
      })
    );
    railMesh.castShadow = true;
    railMesh.receiveShadow = true;
    parent.add(railMesh);
  }

  if (steelPostBuf.indices.length > 0) {
    const postMesh = new THREE.Mesh(
      finalizeGeometry(steelPostBuf, true),
      new THREE.MeshStandardMaterial({
        color: 0x9aa4ae,
        roughness: 0.42,
        metalness: 0.65,
      })
    );
    postMesh.receiveShadow = true;
    parent.add(postMesh);
  }

  if (ironPostBuf.indices.length > 0) {
    const ironPostMesh = new THREE.Mesh(
      finalizeGeometry(ironPostBuf, true),
      new THREE.MeshStandardMaterial({
        color: 0x1b2026,
        roughness: 0.42,
        metalness: 0.65,
      })
    );
    ironPostMesh.receiveShadow = true;
    parent.add(ironPostMesh);
  }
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

/**
 * Bakes a 512x512 linear land-use splat mask covering all of Revere:
 *   R = Beach sand (Revere Beach, Short Beach, Point of Pines Beach & shoreline strip)
 *   G = Lush New England grass (parks, residential yards, lawns & marshlands)
 *   B = Paved urban / commercial lots (around storefronts, towers & brick apartments)
 */
function createLandUseMaskTexture(worldW: number, worldD: number): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;

  const toX = (wx: number) => ((wx + worldW * 0.5) / worldW) * S;
  const toY = (wz: number) => ((wz + worldD * 0.5) / worldD) * S;

  // Base Revere land: lush New England residential lawn grass!
  ctx.fillStyle = 'rgb(0, 235, 25)';
  ctx.fillRect(0, 0, S, S);

  // Paved urban courtyards & parking lots around commercial plazas, towers, supermarkets & brick complexes
  ctx.fillStyle = 'rgba(0, 12, 245, 0.82)';
  for (const b of REVERE_CITY.buildings) {
    const arch = b.a ?? 3;
    if (arch !== 0 && arch !== 1 && arch !== 5 && arch !== 8) continue;
    let cx = 0;
    let cz = 0;
    let radiusM = 18;
    if (b.ob) {
      cx = b.ob[0];
      cz = b.ob[1];
      radiusM = Math.max(b.ob[4], b.ob[5]) + (arch === 1 ? 26 : 16);
    } else if (b.p.length >= 3) {
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      for (const pt of b.p) {
        if (pt[0] < minX) minX = pt[0];
        if (pt[0] > maxX) maxX = pt[0];
        if (pt[1] < minZ) minZ = pt[1];
        if (pt[1] > maxZ) maxZ = pt[1];
      }
      cx = (minX + maxX) * 0.5;
      cz = (minZ + maxZ) * 0.5;
      radiusM = Math.max(maxX - minX, maxZ - minZ) * 0.58 + 32;
    } else {
      continue;
    }
    const rad = Math.max(2.4, (radiusM / worldW) * S);
    ctx.beginPath();
    ctx.arc(toX(cx), toY(cz), rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Lush vibrant park polygons (pure green grass!)
  ctx.fillStyle = 'rgb(0, 255, 0)';
  for (const poly of REVERE_CITY.parks) {
    if (poly.length < 3) continue;
    ctx.beginPath();
    ctx.moveTo(toX(poly[0][0]), toY(poly[0][1]));
    for (let i = 1; i < poly.length; i++) {
      ctx.lineTo(toX(poly[i][0]), toY(poly[i][1]));
    }
    ctx.closePath();
    ctx.fill();
  }

  // Revere Beach, Short Beach & Point of Pines sandy shoreline strip + beach polygons
  ctx.fillStyle = 'rgb(255, 0, 0)';
  for (const poly of REVERE_CITY.beaches) {
    if (poly.length < 3) continue;
    ctx.beginPath();
    ctx.moveTo(toX(poly[0][0]), toY(poly[0][1]));
    for (let i = 1; i < poly.length; i++) {
      ctx.lineTo(toX(poly[i][0]), toY(poly[i][1]));
    }
    ctx.closePath();
    ctx.fill();
  }

  // Continuous sandy beach ribbon following Revere's true 49-point coastline
  ctx.beginPath();
  const steps = 64;
  for (let i = 0; i <= steps; i++) {
    const wz = -worldD * 0.5 + (worldD * i) / steps;
    const wx = getCoastXAtZ(wz) - 44;
    if (i === 0) ctx.moveTo(toX(wx), toY(wz));
    else ctx.lineTo(toX(wx), toY(wz));
  }
  for (let i = steps; i >= 0; i--) {
    const wz = -worldD * 0.5 + (worldD * i) / steps;
    const wx = getCoastXAtZ(wz) + 60;
    ctx.lineTo(toX(wx), toY(wz));
  }
  ctx.closePath();
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  return tex;
}

export async function buildRevereWorld(
  renderer: THREE.WebGLRenderer,
  onProgress?: (pct: number, label: string) => void
): Promise<CityWorld> {
  const group = new THREE.Group();
  const { worldW, worldD } = REVERE_CITY.meta;

  onProgress?.(16, 'Building lush New England grass, beach sand & Revere terrain…');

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
        ctx.fillStyle = '#3d6330';
        ctx.fillRect(0, 0, 4, 4);
        resolve(new THREE.CanvasTexture(c));
      }
    );
  });

  const groundDetailTex = createGroundDetailTexture();
  const { map: grassMap } = createRealGrassTextures();
  const { map: sandMap } = createRealSandTextures();
  const urbanGroundMap = createUrbanGroundTexture();
  const landMaskTex = createLandUseMaskTexture(worldW, worldD);
  const proceduralGroundUniform = { value: 1.0 }; // 1 = crisp real grass/sand/urban PBR, 0 = raw MassGIS aerial

  const aerialGroundMat = new THREE.MeshStandardMaterial({
    map: aerialTex,
    roughness: 0.94,
    metalness: 0.02,
  });
  aerialGroundMat.onBeforeCompile = (shader) => {
    shader.uniforms.uDetailTex = { value: groundDetailTex };
    shader.uniforms.uGrassTex = { value: grassMap };
    shader.uniforms.uSandTex = { value: sandMap };
    shader.uniforms.uUrbanTex = { value: urbanGroundMap };
    shader.uniforms.uLandMask = { value: landMaskTex };
    shader.uniforms.uProceduralMode = proceduralGroundUniform;

    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGroundWorld;')
      .replace(
        '#include <worldpos_vertex>',
        '#include <worldpos_vertex>\nvGroundWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;'
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
         uniform sampler2D uDetailTex;
         uniform sampler2D uGrassTex;
         uniform sampler2D uSandTex;
         uniform sampler2D uUrbanTex;
         uniform sampler2D uLandMask;
         uniform float uProceduralMode;
         varying vec3 vGroundWorld;`
      )
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
         vec2 wp = vGroundWorld.xz;
         if (uProceduralMode > 0.5) {
           // Dual-scale rotated anti-tiling + MassGIS 2023 satellite-guided parking lot & driveway detection!
           vec3 sat = diffuseColor.rgb;
           vec3 mask = texture2D(uLandMask, vMapUv).rgb;

           vec2 wpRot = vec2(wp.x * 0.7986 - wp.y * 0.6018, wp.x * 0.6018 + wp.y * 0.7986);
           float macroWave = 0.90 + 0.11 * sin(wp.x * 0.048 + sin(wp.y * 0.034) * 1.4) + 0.08 * cos(wp.y * 0.062 - wp.x * 0.027);

           // Anti-tiled grass, sand & commercial parking-lot asphalt (zero repetitive tile grid!)
           vec3 grassHi = texture2D(uGrassTex, wp * 0.135).rgb;
           vec3 grassLo = texture2D(uGrassTex, wpRot * 0.042).rgb;
           float satLum = dot(sat, vec3(0.299, 0.587, 0.114));
           float satShade = clamp(0.76 + satLum * 0.95, 0.76, 1.15);
           vec3 realGrass = mix(grassHi, grassLo, 0.36) * macroWave * satShade;

           vec3 sandHi = texture2D(uSandTex, wp * 0.095).rgb;
           vec3 sandLo = texture2D(uSandTex, wpRot * 0.032).rgb;
           vec3 realSand = mix(sandHi, sandLo, 0.34) * (0.95 + 0.05 * sin(wp.y * 0.05));

           vec3 urbanHi = texture2D(uUrbanTex, wp * 0.115).rgb;
           vec3 urbanLo = texture2D(uUrbanTex, wpRot * 0.038).rgb;
           vec3 realUrban = mix(urbanHi, urbanLo, 0.38) * clamp(0.78 + satLum * 1.15, 0.72, 1.24);

           // Detect real gray asphalt parking lots & residential driveways directly from MassGIS 2023 aerial!
           float satMax = max(sat.r, max(sat.g, sat.b));
           float satMin = min(sat.r, min(sat.g, sat.b));
           float satChroma = satMax - satMin;
           float greenExcess = sat.g - max(sat.r, sat.b) * 0.95;
           float isPark = smoothstep(0.92, 0.99, mask.g) * (1.0 - smoothstep(0.02, 0.12, mask.b));
           float satPaved = smoothstep(0.018, -0.004, greenExcess) * smoothstep(0.085, 0.032, satChroma) * (1.0 - isPark);

           float wSand = mask.r;
           float wUrban = clamp(max(mask.b, satPaved * 0.92), 0.0, 1.0) * (1.0 - wSand);
           float wGrass = max(0.0, 1.0 - wSand - wUrban);
           diffuseColor.rgb = realSand * wSand + realGrass * wGrass + realUrban * wUrban;
         } else {
           float gFine = texture2D(uDetailTex, wp * 0.14).r;
           float gFade = 1.0 - smoothstep(45.0, 240.0, length(vViewPosition));
           diffuseColor.rgb *= mix(1.0, 0.82 + gFine * 0.36, gFade * 0.78);
         }`
      );
  };
  const aerialGround = new THREE.Mesh(
    new THREE.PlaneGeometry(worldW, worldD),
    aerialGroundMat
  );
  aerialGround.rotation.x = -Math.PI / 2;
  aerialGround.receiveShadow = true;
  group.add(aerialGround);

  const vectorGround = new THREE.Mesh(
    new THREE.PlaneGeometry(worldW, worldD),
    new THREE.MeshStandardMaterial({ color: 0x385930, roughness: 0.95, metalness: 0.02 })
  );
  vectorGround.rotation.x = -Math.PI / 2;
  vectorGround.position.y = -0.02;
  vectorGround.visible = false;
  group.add(vectorGround);

  const westSkirt = new THREE.Mesh(
    new THREE.PlaneGeometry(14000, 14000),
    new THREE.MeshStandardMaterial({ color: 0x3b5832, roughness: 1.0 })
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
  const plaqueBackBuf = createBuffers(false);
  const plaqueDigitBuf = createBuffers(false);
  const collider = new SpatialColliderGrid();

  for (const b of REVERE_CITY.buildings) {
    // Open-sided 3D gas station canopies (a === 9) are built by brandBuildings.ts so you can drive under them!
    if (b.a === 9) continue;

    // Bespoke standalone chains (Taco Bell, Pearle Vision, BofA ATM, McDonald's, IHOP, Market Basket, etc.)
    // are built with custom true-to-photo 3D architecture in brandBuildings.ts — skip generic box extrusion
    // while ALWAYS keeping their real footprint in the vehicle collider!
    if (!isBespokeStandaloneBrand(b)) {
      const styleIdx = pickFacadeStyle(b);
      appendBuildingArchitecture(
        b,
        styleIdx,
        wallBatches[styleIdx],
        flatRoofBuf,
        pitchedRoofBuf,
        trimPorchBuf,
        chimneyBrickBuf,
        awningBuf,
        plaqueBackBuf,
        plaqueDigitBuf
      );
    }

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
    collider.add({ minX, maxX, minZ, maxZ, pts: b.p, addr: b.n || b.ad });
  }

  const buildingMaterials: THREE.MeshStandardMaterial[] = [];
  for (let s = 0; s < FACADE_STYLE_COUNT; s++) {
    if (wallBatches[s].indices.length === 0) continue;
    const { map, emissiveMap, roughnessMap, normalMap } = createBuildingFacadeTextures(s);
    const isGlassTower = s === 0 || s === 2;
    const isMetal = s === 9;
    const mat = new THREE.MeshStandardMaterial({
      map,
      roughnessMap,
      normalMap,
      normalScale: new THREE.Vector2(isGlassTower ? 0.55 : 0.92, isGlassTower ? 0.55 : 0.92),
      emissive: new THREE.Color(0xffd28c),
      emissiveMap,
      emissiveIntensity: 0.12,
      roughness: 1.0,
      metalness: isGlassTower ? 0.38 : isMetal ? 0.44 : 0.12,
      envMapIntensity: isGlassTower ? 1.52 : 1.24,
    });
    if (isPhotoTintStyle(s)) {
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

  // Vertex-colored flat & shingle gable roofs matching each house's REAL MassGIS 2023 roof color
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
    const { map: shingleMap, normalMap: shingleNormal } = createShingleRoofTextures();
    const pitchedRoofMesh = new THREE.Mesh(
      finalizeGeometry(pitchedRoofBuf, true),
      new THREE.MeshStandardMaterial({
        vertexColors: true,
        map: shingleMap,
        normalMap: shingleNormal,
        normalScale: new THREE.Vector2(0.85, 0.85),
        roughness: 0.86,
        metalness: 0.06,
      })
    );
    pitchedRoofMesh.castShadow = true;
    pitchedRoofMesh.receiveShadow = true;
    buildingsGroup.add(pitchedRoofMesh);
  }

  if (trimPorchBuf.indices.length > 0) {
    const trimMesh = new THREE.Mesh(
      finalizeGeometry(trimPorchBuf, true),
      new THREE.MeshStandardMaterial({ color: 0xf1eee6, roughness: 0.72, metalness: 0.06 })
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

  // Batched street-facing New England house address plaques & crisp brass numerals (2 draw calls for ALL homes!)
  if (plaqueBackBuf.indices.length > 0 && plaqueDigitBuf.indices.length > 0) {
    const plaqueBackMesh = new THREE.Mesh(
      finalizeGeometry(plaqueBackBuf, true),
      new THREE.MeshStandardMaterial({
        map: createAddressPlaqueBackTexture(),
        roughness: 0.42,
        metalness: 0.55,
      })
    );
    const plaqueDigitMesh = new THREE.Mesh(
      finalizeGeometry(plaqueDigitBuf, true),
      new THREE.MeshStandardMaterial({
        map: createAddressDigitAtlasTexture(),
        alphaTest: 0.35,
        roughness: 0.35,
        metalness: 0.4,
        emissive: new THREE.Color(0xfff1c8),
        emissiveIntensity: 0.26,
      })
    );
    buildingsGroup.add(plaqueBackMesh, plaqueDigitMesh);
  }

  group.add(buildingsGroup);

  onProgress?.(72, 'Building Northgate chains, local restaurants, roads & leafy trees…');

  const roadGrid = new RoadClearanceGrid();
  const foliageTex = createTreeFoliageTexture();

  const { roadsMesh, sidewalksMesh } = buildRoadsAndSidewalks(roadGrid, collider);
  group.add(sidewalksMesh, roadsMesh);

  const lampGlowMaterial = new THREE.MeshBasicMaterial({ color: 0xffd58a, toneMapped: false });
  const parksAndCourts = buildRevereParksAndCourts(group, lampGlowMaterial);

  const getWalkSurfaceY = (x: number, z: number): number => {
    for (const c of parksAndCourts.courts) {
      const dx = x - c.x;
      const dz = z - c.z;
      const lx = dx * c.cosA + dz * c.sinA;
      const lz = -dx * c.sinA + dz * c.cosA;
      if (Math.abs(lx) < c.length * 0.5 + 1.8 && Math.abs(lz) < c.width * 0.5 + 1.5) {
        return 0.11; // Standing flush on painted basketball court floor
      }
    }
    const clear = roadGrid.minCurbClearance(x, z);
    if (clear < 0.05) return 0.10; // Stepping across road asphalt at an intersection crosswalk
    if (clear < 4.2) return SIDEWALK_HEIGHT; // Standing flush on raised concrete sidewalk / promenade
    return 0.05; // Off-sidewalk lawn / park grass / beach sand
  };

  buildBrandedBuildings(buildingsGroup);
  buildRevereBeachPavilions(group);
  const trafficSignals = buildIntersections(group);
  buildStreetProps(group, roadGrid, collider);
  buildResidentialYards(group, roadGrid, collider, foliageTex);
  buildParkedCars(group, roadGrid, collider);

  const lampPoolMat = buildStreetlights(group, lampGlowMaterial, roadGrid, collider);
  buildParkTrees(group, roadGrid, collider, foliageTex);
  buildAuditedFencesAndBarriers(group, collider);

  const beaconsGroup = buildLandmarkBeacons();
  group.add(beaconsGroup);

  const checkpointMesh = buildCheckpointGate();
  group.add(checkpointMesh);

  onProgress?.(94, 'Ready to drive Revere!');

  const setMapLayer = (mode: MapLayerMode) => {
    if (mode === 'hybrid') {
      proceduralGroundUniform.value = 1.0;
      aerialGround.visible = true;
      vectorGround.visible = false;
      roadsMesh.visible = true;
      sidewalksMesh.visible = true;
    } else if (mode === 'satellite') {
      proceduralGroundUniform.value = 0.0;
      aerialGround.visible = true;
      vectorGround.visible = false;
      roadsMesh.visible = false;
      sidewalksMesh.visible = false;
    } else {
      proceduralGroundUniform.value = 1.0;
      aerialGround.visible = false;
      vectorGround.visible = true;
      roadsMesh.visible = true;
      sidewalksMesh.visible = true;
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

  const update = (dt: number, elapsed: number) => {
    oceanShader.uniforms.uTime.value = elapsed;
    parksAndCourts.updateNets(dt);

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
    getWalkSurfaceY,
    basketballCourts: parksAndCourts.courts,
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
