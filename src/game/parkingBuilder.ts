import * as THREE from 'three';
import rawParking from '../data/revereParking.json';
import { REVERE_CITY, getCoastXAtZ } from '../data/revereCity';
import { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';
import {
  buildChunkedBufferMeshes,
  buildChunkedInstancedMesh,
  GeomBuffersLike,
  InstancedPlacement,
  SpatialChunkManager,
} from './spatialChunks';
import { upgradeTextureFromUrl } from './externalModels';
import { createUrbanGroundTexture } from './textures';
import { getTerrainHeight } from '../data/elevation';
import { lotsReady } from './revereLots';

export interface ParkingLotData {
  p: [number, number][];
  n?: string;
}

export const REVERE_PARKING_LOTS: ParkingLotData[] = rawParking as ParkingLotData[];

export interface ParkingLotBuildResult {
  /** Candidate parked car transforms [x, z, headingRad] inside parking lot stalls (0 = -Z forward). */
  carSpots: [number, number, number][];
  /** Fast spatial predicate so trees & yard props never spawn inside paved parking lots. */
  isInsideParkingLot: (x: number, z: number) => boolean;
  /** Number of rendered paved parking lots (OSM + commercial infill). */
  lotCount: number;
}

interface IndexedLot {
  pts: [number, number][];
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  area: number;
  name?: string;
}

function pointInPoly(x: number, z: number, poly: [number, number][]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i][0];
    const zi = poly[i][1];
    const xj = poly[j][0];
    const zj = poly[j][1];
    const intersect = zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function polySignedArea(poly: [number, number][]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const p0 = poly[i];
    const p1 = poly[(i + 1) % poly.length];
    a += p0[0] * p1[1] - p1[0] * p0[1];
  }
  return a * 0.5;
}

function createBuf(): GeomBuffersLike {
  return { positions: [], normals: [], uvs: [], indices: [] };
}

function finalizeBuf(buf: GeomBuffersLike, fixWinding = false): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  const idx = buf.indices;
  if (fixWinding) {
    for (let i = 0; i < idx.length; i += 3) {
      const i0 = idx[i] * 3;
      const i1 = idx[i + 1] * 3;
      const i2 = idx[i + 2] * 3;
      const ax = buf.positions[i1] - buf.positions[i0];
      const ay = buf.positions[i1 + 1] - buf.positions[i0 + 1];
      const az = buf.positions[i1 + 2] - buf.positions[i0 + 2];
      const bx = buf.positions[i2] - buf.positions[i0];
      const by = buf.positions[i2 + 1] - buf.positions[i0 + 1];
      const bz = buf.positions[i2 + 2] - buf.positions[i0 + 2];
      const cx = ay * bz - az * by;
      const cy = az * bx - ax * bz;
      const cz = ax * by - ay * bx;
      const nx = buf.normals[i0];
      const ny = buf.normals[i0 + 1];
      const nz = buf.normals[i0 + 2];
      if (cx * nx + cy * ny + cz * nz < 0) {
        const tmp = idx[i + 1];
        idx[i + 1] = idx[i + 2];
        idx[i + 2] = tmp;
      }
    }
  }
  geom.setIndex(idx);
  geom.computeBoundingSphere();
  return geom;
}

function pushTerrainTri(
  buf: GeomBuffersLike,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number,
  yOff: number,
  uvScale: number,
  depth = 0
): void {
  if (depth < 3) {
    const ab = Math.hypot(bx - ax, bz - az);
    const bc = Math.hypot(cx - bx, cz - bz);
    const ca = Math.hypot(ax - cx, az - cz);
    const maxLen = Math.max(ab, bc, ca);
    if (maxLen > 18) {
      if (ab >= bc && ab >= ca) {
        const mx = (ax + bx) * 0.5;
        const mz = (az + bz) * 0.5;
        pushTerrainTri(buf, ax, az, mx, mz, cx, cz, yOff, uvScale, depth + 1);
        pushTerrainTri(buf, mx, mz, bx, bz, cx, cz, yOff, uvScale, depth + 1);
      } else if (bc >= ca) {
        const mx = (bx + cx) * 0.5;
        const mz = (bz + cz) * 0.5;
        pushTerrainTri(buf, ax, az, bx, bz, mx, mz, yOff, uvScale, depth + 1);
        pushTerrainTri(buf, ax, az, mx, mz, cx, cz, yOff, uvScale, depth + 1);
      } else {
        const mx = (cx + ax) * 0.5;
        const mz = (cz + az) * 0.5;
        pushTerrainTri(buf, ax, az, bx, bz, mx, mz, yOff, uvScale, depth + 1);
        pushTerrainTri(buf, mx, mz, bx, bz, cx, cz, yOff, uvScale, depth + 1);
      }
      return;
    }
  }
  const base = buf.positions.length / 3;
  buf.positions.push(
    ax, getTerrainHeight(ax, az) + yOff, az,
    bx, getTerrainHeight(bx, bz) + yOff, bz,
    cx, getTerrainHeight(cx, cz) + yOff, cz
  );
  buf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
  buf.uvs.push(ax * uvScale, az * uvScale, bx * uvScale, bz * uvScale, cx * uvScale, cz * uvScale);
  const ux = bx - ax;
  const uz = bz - az;
  const vx = cx - ax;
  const vz = cz - az;
  if (uz * vx - ux * vz >= 0) {
    buf.indices.push(base, base + 1, base + 2);
  } else {
    buf.indices.push(base, base + 2, base + 1);
  }
}

function addFlatQuad(
  buf: GeomBuffersLike,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  x3: number,
  z3: number,
  yOff: number,
  uvScale = 0.2
): void {
  const base = buf.positions.length / 3;
  buf.positions.push(
    x0, getTerrainHeight(x0, z0) + yOff, z0,
    x1, getTerrainHeight(x1, z1) + yOff, z1,
    x2, getTerrainHeight(x2, z2) + yOff, z2,
    x3, getTerrainHeight(x3, z3) + yOff, z3
  );
  buf.normals.push(0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0);
  buf.uvs.push(
    x0 * uvScale,
    z0 * uvScale,
    x1 * uvScale,
    z1 * uvScale,
    x2 * uvScale,
    z2 * uvScale,
    x3 * uvScale,
    z3 * uvScale
  );
  // Upward (+Y) winding check
  const ax = x1 - x0;
  const az = z1 - z0;
  const bx = x2 - x0;
  const bz = z2 - z0;
  const crossY = az * bx - ax * bz;
  if (crossY >= 0) {
    buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  } else {
    buf.indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
}

function addStripeLine(
  buf: GeomBuffersLike,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  width: number,
  yOff: number
): void {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 0.15) return;
  const hw = width * 0.5;
  const nx = (-dz / len) * hw;
  const nz = (dx / len) * hw;
  addFlatQuad(
    buf,
    ax - nx,
    az - nz,
    ax + nx,
    az + nz,
    bx + nx,
    bz + nz,
    bx - nx,
    bz - nz,
    yOff,
    0.25
  );
}

function addCurbBeam(
  buf: GeomBuffersLike,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  width: number,
  yBotOff: number,
  yTopOff: number
): void {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  if (len < 0.8) return;
  const hw = width * 0.5;
  const nx = (-dz / len) * hw;
  const nz = (dx / len) * hw;
  const unx = -dz / len;
  const unz = dx / len;
  const subN = Math.max(1, Math.ceil(len / 10));
  const botOff = Math.min(yBotOff, -0.35);

  for (let s = 0; s < subN; s++) {
    const f0 = s / subN;
    const f1 = (s + 1) / subN;
    const sax = ax + dx * f0;
    const saz = az + dz * f0;
    const sbx = ax + dx * f1;
    const sbz = az + dz * f1;
    const subLen = len / subN;

    // Top face
    addFlatQuad(buf, sax - nx, saz - nz, sax + nx, saz + nz, sbx + nx, sbz + nz, sbx - nx, sbz - nz, yTopOff, 0.25);

    // Two vertical faces
    const pushSide = (sx0: number, sz0: number, sx1: number, sz1: number, outX: number, outZ: number) => {
      const h0 = getTerrainHeight(sx0, sz0);
      const h1 = getTerrainHeight(sx1, sz1);
      const base = buf.positions.length / 3;
      buf.positions.push(
        sx0, h0 + botOff, sz0,
        sx1, h1 + botOff, sz1,
        sx1, h1 + yTopOff, sz1,
        sx0, h0 + yTopOff, sz0
      );
      buf.normals.push(outX, 0, outZ, outX, 0, outZ, outX, 0, outZ, outX, 0, outZ);
      buf.uvs.push(0, 0, subLen * 0.3, 0, subLen * 0.3, 0.3, 0, 0.3);
      buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };
    pushSide(sax + nx, saz + nz, sbx + nx, sbz + nz, unx, unz);
    pushSide(sbx - nx, sbz - nz, sax - nx, saz - nz, -unx, -unz);
  }
}

function makeIndexedLot(pts: [number, number][], name?: string): IndexedLot | null {
  if (pts.length < 3) return null;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const x = pts[i][0];
    const z = pts[i][1];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  const area = Math.abs(polySignedArea(pts));
  if (area < 130) return null;
  return { pts, minX, maxX, minZ, maxZ, area, name };
}

/**
 * Builds real paved Revere parking lots across the city:
 * - All 99 real OpenStreetMap Revere surface parking polygons (Northgate, Market Basket,
 *   Wonderland, Suffolk Downs, Revere Beach Blvd, Beachmont, Broadway, Revere High, etc.)
 * - Smart supplemental paved lots adjacent to unmapped commercial/retail/civic plazas
 *   so real commercial spaces never look like random empty ground textures.
 * - Oriented white parking stall lines, blue ADA handicap bays, concrete wheel stops,
 *   perimeter concrete curbs with driveway openings, bronze shoebox parking-lot light poles,
 *   and realistic ~52% parked-car occupancy (enterable with E!).
 */
export function buildRevereParkingLots(
  parent: THREE.Group,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  chunkMgr: SpatialChunkManager,
  lampGlowMaterial: THREE.Material
): ParkingLotBuildResult {
  const lots: IndexedLot[] = [];

  // Precompute park & beach bounding boxes for fast overlap checks
  const parkBBoxes = REVERE_CITY.parks.map((poly) => {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, z] of poly) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    return { poly, minX, maxX, minZ, maxZ };
  });

  const isInParkOrBeach = (x: number, z: number): boolean => {
    if (x > getCoastXAtZ(z) - 24) return true;
    for (let i = 0; i < parkBBoxes.length; i++) {
      const b = parkBBoxes[i];
      if (x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ && pointInPoly(x, z, b.poly)) {
        return true;
      }
    }
    return false;
  };

  // 1. Add all 99 real OpenStreetMap surface parking polygons
  for (const raw of REVERE_PARKING_LOTS) {
    const lot = makeIndexedLot(raw.p, raw.n);
    if (lot && !lotsReady((lot.minX + lot.maxX) / 2, (lot.minZ + lot.maxZ) / 2)) lots.push(lot);
  }

  // 2. Detect unmapped commercial/civic/retail empty spaces adjacent to major commercial buildings
  //    (e.g. Broadway municipal lots, Squire Rd strip plazas, Beach St commercial yards)
  const overlapsExistingLot = (cx: number, cz: number, pad: number): boolean => {
    for (let i = 0; i < lots.length; i++) {
      const l = lots[i];
      if (cx >= l.minX - pad && cx <= l.maxX + pad && cz >= l.minZ - pad && cz <= l.maxZ + pad) {
        return true;
      }
    }
    return false;
  };

  let supplementalCount = 0;
  for (let bIdx = 0; bIdx < REVERE_CITY.buildings.length && supplementalCount < 90; bIdx++) {
    const b = REVERE_CITY.buildings[bIdx];
    const arch = b.a ?? 3;
    const isCommercial =
      arch === 1 || arch === 8 || arch === 9 || Boolean(b.bk) || Boolean(b.tn && b.tn.length > 0);
    if (!isCommercial || !b.ob || lotsReady(b.ob[0], b.ob[1])) continue;

    const [bcx, bcz, ux, uz, halfLen, halfWid] = b.ob;
    if (Math.max(halfLen, halfWid) < 6.5) continue;
    const vx = -uz;
    const vz = ux;

    // Test the 4 adjacent lot aprons beside the building
    const candidates: [number, number, number, number, number, number][] = [
      // [centerOffsetU, centerOffsetV, lotHalfU, lotHalfV, axisUX, axisUZ]
      [0, halfWid + 11.5, Math.min(22, Math.max(9.5, halfLen)), 9.0, ux, uz],
      [0, -(halfWid + 11.5), Math.min(22, Math.max(9.5, halfLen)), 9.0, ux, uz],
      [halfLen + 11.5, 0, 9.0, Math.min(20, Math.max(9.5, halfWid)), ux, uz],
      [-(halfLen + 11.5), 0, 9.0, Math.min(20, Math.max(9.5, halfWid)), ux, uz],
    ];

    for (const [ou, ov, hu, hv] of candidates) {
      const lcx = bcx + ux * ou + vx * ov;
      const lcz = bcz + uz * ou + vz * ov;
      if (overlapsExistingLot(lcx, lcz, 6)) continue;

      const c0: [number, number] = [lcx - ux * hu - vx * hv, lcz - uz * hu - vz * hv];
      const c1: [number, number] = [lcx + ux * hu - vx * hv, lcz + uz * hu - vz * hv];
      const c2: [number, number] = [lcx + ux * hu + vx * hv, lcz + uz * hu + vz * hv];
      const c3: [number, number] = [lcx - ux * hu + vx * hv, lcz - uz * hu + vz * hv];

      // Validate center + 4 inset corners are clear of roads, buildings, parks & ocean
      const testPts: [number, number][] = [
        [lcx, lcz],
        [lcx - ux * (hu - 1.5) - vx * (hv - 1.5), lcz - uz * (hu - 1.5) - vz * (hv - 1.5)],
        [lcx + ux * (hu - 1.5) - vx * (hv - 1.5), lcz + uz * (hu - 1.5) - vz * (hv - 1.5)],
        [lcx + ux * (hu - 1.5) + vx * (hv - 1.5), lcz + uz * (hu - 1.5) + vz * (hv - 1.5)],
        [lcx - ux * (hu - 1.5) + vx * (hv - 1.5), lcz - uz * (hu - 1.5) + vz * (hv - 1.5)],
      ];
      let clear = true;
      for (const [tx, tz] of testPts) {
        if (isInParkOrBeach(tx, tz)) {
          clear = false;
          break;
        }
        if (roadGrid.minCurbClearance(tx, tz) < 1.8) {
          clear = false;
          break;
        }
        if (collider.resolveCircle(tx, tz, 2.2).hit) {
          clear = false;
          break;
        }
      }
      if (!clear) continue;

      const lot = makeIndexedLot([c0, c1, c2, c3]);
      if (lot) {
        lots.push(lot);
        supplementalCount++;
        break; // At most 1 supplemental lot per commercial building
      }
    }
  }

  // Build spatial hash for fast isInsideParkingLot(x, z)
  const cellSize = 120;
  const lotGrid = new Map<string, IndexedLot[]>();
  for (const lot of lots) {
    const x0 = Math.floor(lot.minX / cellSize);
    const x1 = Math.floor(lot.maxX / cellSize);
    const z0 = Math.floor(lot.minZ / cellSize);
    const z1 = Math.floor(lot.maxZ / cellSize);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = `${cx},${cz}`;
        let bucket = lotGrid.get(key);
        if (!bucket) {
          bucket = [];
          lotGrid.set(key, bucket);
        }
        bucket.push(lot);
      }
    }
  }

  const isInsideParkingLot = (x: number, z: number): boolean => {
    const bucket = lotGrid.get(`${Math.floor(x / cellSize)},${Math.floor(z / cellSize)}`);
    if (!bucket) return false;
    for (let i = 0; i < bucket.length; i++) {
      const l = bucket[i];
      if (x >= l.minX && x <= l.maxX && z >= l.minZ && z <= l.maxZ && pointInPoly(x, z, l.pts)) {
        return true;
      }
    }
    return false;
  };

  // Geometry accumulators (all spatially chunked!)
  const asphaltBuf = createBuf();
  const curbBuf = createBuf();
  const stripeBuf = createBuf();
  const adaBlueBuf = createBuf();
  const wheelStopPlacements: InstancedPlacement[] = [];
  const lightPolePlacements: InstancedPlacement[] = [];
  const carSpots: [number, number, number][] = [];

  const MAX_LOT_CARS = 680;
  let stallHash = 17;

  for (let lIdx = 0; lIdx < lots.length; lIdx++) {
    const lot = lots[lIdx];
    const pts = lot.pts;

    // 1. Triangulate paved asphalt apron hugging real Revere terrain (recursive midpoint split for large lots!)
    const contour = pts.map(([x, z]) => new THREE.Vector2(x, z));
    const tris = THREE.ShapeUtils.triangulateShape(contour, []);
    for (let t = 0; t < tris.length; t++) {
      const [a, b, c] = tris[t];
      pushTerrainTri(
        asphaltBuf,
        pts[a][0], pts[a][1],
        pts[b][0], pts[b][1],
        pts[c][0], pts[c][1],
        0.068,
        0.14
      );
    }

    // 2. Perimeter concrete curb along non-road edges + find longest edge angle for stall layout
    let bestEdgeLen = 0;
    let bestUx = 1;
    let bestUz = 0;
    for (let i = 0; i < pts.length; i++) {
      const p0 = pts[i];
      const p1 = pts[(i + 1) % pts.length];
      const dx = p1[0] - p0[0];
      const dz = p1[1] - p0[1];
      const len = Math.hypot(dx, dz);
      if (len > bestEdgeLen) {
        bestEdgeLen = len;
        bestUx = dx / len;
        bestUz = dz / len;
      }
      // Leave clean driveway aprons where the edge meets a road curb
      const mx = (p0[0] + p1[0]) * 0.5;
      const mz = (p0[1] + p1[1]) * 0.5;
      if (len >= 3.0 && roadGrid.minCurbClearance(mx, mz) > 2.4) {
        addCurbBeam(curbBuf, p0[0], p0[1], p1[0], p1[1], 0.24, 0.06, 0.21);
      }
    }

    // 3. Oriented double-loaded parking stall grid inside the lot polygon
    const vx = -bestUz;
    const vz = bestUx;
    let minU = Infinity, maxU = -Infinity, minV = Infinity, maxV = -Infinity;
    for (let i = 0; i < pts.length; i++) {
      const u = pts[i][0] * bestUx + pts[i][1] * bestUz;
      const v = pts[i][0] * vx + pts[i][1] * vz;
      if (u < minU) minU = u;
      if (u > maxU) maxU = u;
      if (v < minV) minV = v;
      if (v > maxV) maxV = v;
    }

    const spanU = maxU - minU;
    const spanV = maxV - minV;
    if (spanU < 9 || spanV < 9) continue;

    // Stall dimensions (real US standard: 2.7m wide × 5.1m deep, 6.6m drive aisle)
    const stallW = 2.75;
    const stallD = 5.1;
    const aisleW = 6.6;
    const doubleRowPitch = stallD * 2 + aisleW; // 16.8m
    const marginU = 2.6;
    const marginV = 2.6;

    // Paint ALL valid white stalls across the entire lot; distribute parked GLB cars evenly across rows
    const maxStallsInLot = 650;
    const maxCarsInLot = lot.area > 16000 ? 54 : lot.area > 6000 ? 40 : 24;
    let lotStallCount = 0;
    let lotCarCount = 0;
    let adaCount = 0;
    const maxAda = lot.area >= 900 ? 2 : 0;

    // Generate double-loaded facing rows across V
    let rowBaseV = minV + marginV;
    let rowPairIdx = 0;
    while (rowBaseV + stallD <= maxV - marginV && lotStallCount < maxStallsInLot) {
      // Row A faces +V (parked nose toward rowBaseV), Row B (if space) faces -V (nose toward rowBaseV + 2*stallD)
      const subRows: { vCenter: number; frontSign: 1 | -1 }[] = [
        { vCenter: rowBaseV + stallD * 0.5, frontSign: -1 },
      ];
      if (rowBaseV + stallD * 2 <= maxV - marginV) {
        subRows.push({ vCenter: rowBaseV + stallD * 1.5, frontSign: 1 });
      }

      // Place parking-lot floodlight poles along the center divider between head-to-head rows
      if (subRows.length === 2 && lot.area >= 1400 && rowPairIdx % 2 === 0) {
        const dividerV = rowBaseV + stallD;
        for (let lu = minU + 16; lu <= maxU - 16; lu += 34) {
          const lx = bestUx * lu + vx * dividerV;
          const lz = bestUz * lu + vz * dividerV;
          if (
            pointInPoly(lx, lz, pts) &&
            roadGrid.minCurbClearance(lx, lz) > 3.5 &&
            !collider.resolveCircle(lx, lz, 2.5).hit
          ) {
            lightPolePlacements.push({
              x: lx,
              y: getTerrainHeight(lx, lz) + 0.068 - 0.12,
              z: lz,
              ry: Math.atan2(bestUx, bestUz),
            });
          }
        }
      }

      for (const sub of subRows) {
        const vFront = sub.vCenter + sub.frontSign * (stallD * 0.5);
        const vBack = sub.vCenter - sub.frontSign * (stallD * 0.5);

        // Heading for a car pulled nose-in toward vFront (in engine: 0 = -Z, +PI/2 = +X => atan2(dirX, -dirZ))
        const noseDirX = vx * sub.frontSign;
        const noseDirZ = vz * sub.frontSign;
        const noseHeading = Math.atan2(noseDirX, -noseDirZ);

        let prevValid = false;
        let lastU = minU + marginU;

        for (let u = minU + marginU; u + stallW <= maxU - marginU && lotStallCount < maxStallsInLot; u += stallW) {
          const uMid = u + stallW * 0.5;
          const sx = bestUx * uMid + vx * sub.vCenter;
          const sz = bestUz * uMid + vz * sub.vCenter;

          // All 4 inset corners must sit strictly inside the parking polygon & clear of roads/buildings
          const c0x = bestUx * (u + 0.25) + vx * (sub.vCenter - stallD * 0.44);
          const c0z = bestUz * (u + 0.25) + vz * (sub.vCenter - stallD * 0.44);
          const c1x = bestUx * (u + stallW - 0.25) + vx * (sub.vCenter - stallD * 0.44);
          const c1z = bestUz * (u + stallW - 0.25) + vz * (sub.vCenter - stallD * 0.44);
          const c2x = bestUx * (u + stallW - 0.25) + vx * (sub.vCenter + stallD * 0.44);
          const c2z = bestUz * (u + stallW - 0.25) + vz * (sub.vCenter + stallD * 0.44);
          const c3x = bestUx * (u + 0.25) + vx * (sub.vCenter + stallD * 0.44);
          const c3z = bestUz * (u + 0.25) + vz * (sub.vCenter + stallD * 0.44);

          const valid =
            pointInPoly(c0x, c0z, pts) &&
            pointInPoly(c1x, c1z, pts) &&
            pointInPoly(c2x, c2z, pts) &&
            pointInPoly(c3x, c3z, pts) &&
            roadGrid.minCurbClearance(sx, sz) > 3.4 &&
            roadGrid.minCurbClearance(c0x, c0z) > 1.4 &&
            roadGrid.minCurbClearance(c1x, c1z) > 1.4 &&
            roadGrid.minCurbClearance(c2x, c2z) > 1.4 &&
            roadGrid.minCurbClearance(c3x, c3z) > 1.4 &&
            !collider.resolveCircle(sx, sz, 2.55).hit;

          if (!valid) {
            if (prevValid) {
              // Close right-hand boundary stripe of previous stall
              const r0x = bestUx * lastU + vx * vBack;
              const r0z = bestUz * lastU + vz * vBack;
              const r1x = bestUx * lastU + vx * vFront;
              const r1z = bestUz * lastU + vz * vFront;
              addStripeLine(stripeBuf, r0x, r0z, r1x, r1z, 0.12, 0.084);
            }
            prevValid = false;
            continue;
          }

          // Left stall divider line + front head-bar line
          const l0x = bestUx * u + vx * vBack;
          const l0z = bestUz * u + vz * vBack;
          const l1x = bestUx * u + vx * vFront;
          const l1z = bestUz * u + vz * vFront;
          const f1x = bestUx * (u + stallW) + vx * vFront;
          const f1z = bestUz * (u + stallW) + vz * vFront;
          addStripeLine(stripeBuf, l0x, l0z, l1x, l1z, 0.12, 0.084);
          addStripeLine(stripeBuf, l1x, l1z, f1x, f1z, 0.13, 0.084);

          const isAda = adaCount < maxAda && lotStallCount < 4;
          if (isAda) {
            adaCount++;
            // Paint crisp ADA blue square badge in stall center
            const bw = 0.65;
            addFlatQuad(
              adaBlueBuf,
              sx - bestUx * bw - vx * bw,
              sz - bestUz * bw - vz * bw,
              sx + bestUx * bw - vx * bw,
              sz + bestUz * bw - vz * bw,
              sx + bestUx * bw + vx * bw,
              sz + bestUz * bw + vz * bw,
              sx - bestUx * bw + vx * bw,
              sz - bestUz * bw + vz * bw,
              0.082,
              0.25
            );
          }

          // Concrete wheel stop near front of stall (every other stall on mega lots, all on smaller lots)
          if (lot.area < 12000 || lotStallCount % 2 === 0) {
            const wsV = vFront - sub.frontSign * 0.72;
            const wsx = bestUx * uMid + vx * wsV;
            const wsz = bestUz * uMid + vz * wsV;
            wheelStopPlacements.push({
              x: wsx,
              y: getTerrainHeight(wsx, wsz) + 0.068,
              z: wsz,
              ry: Math.atan2(bestUx, bestUz),
            });
          }

          // Realistic evenly-distributed parking lot occupancy across all rows!
          stallHash = (stallHash * 1664525 + 1013904223) >>> 0;
          const occRoll = (stallHash & 0xff) / 255;
          const occupancyTarget = lot.area > 12000 ? 0.24 : lot.area > 4500 ? 0.36 : 0.48;
          if (
            !isAda &&
            occRoll < occupancyTarget &&
            lotCarCount < maxCarsInLot &&
            carSpots.length < MAX_LOT_CARS
          ) {
            const backedIn = ((stallHash >> 8) & 3) === 0;
            const jitterAng = (((stallHash >> 10) & 7) - 3.5) * 0.005;
            const carHdg = noseHeading + (backedIn ? Math.PI : 0) + jitterAng;
            carSpots.push([sx, sz, carHdg]);
            lotCarCount++;
          }

          lotStallCount++;
          prevValid = true;
          lastU = u + stallW;
        }

        if (prevValid) {
          const r0x = bestUx * lastU + vx * vBack;
          const r0z = bestUz * lastU + vz * vBack;
          const r1x = bestUx * lastU + vx * vFront;
          const r1z = bestUz * lastU + vz * vFront;
          addStripeLine(stripeBuf, r0x, r0z, r1x, r1z, 0.12, 0.084);
        }
      }

      rowBaseV += doubleRowPitch;
      rowPairIdx++;
    }
  }

  // Material 1: Scanned weathered parking-lot asphalt (upgrades smoothly to Poly Haven asphalt_diff)
  const lotAsphaltTex = createUrbanGroundTexture();
  upgradeTextureFromUrl(lotAsphaltTex, './assets/polyhaven/tex/asphalt_diff.jpg', true);
  const lotAsphaltMat = new THREE.MeshStandardMaterial({
    map: lotAsphaltTex,
    color: 0x9aa0a8,
    roughness: 0.88,
    metalness: 0.04,
  });

  if (asphaltBuf.indices.length > 0) {
    buildChunkedBufferMeshes(asphaltBuf, lotAsphaltMat, parent, chunkMgr, finalizeBuf, {
      chunkSize: 320,
      maxDist: 620,
      receiveShadow: true,
    });
  }

  // Material 2: Precast gray concrete parking lot curbs
  if (curbBuf.indices.length > 0) {
    const curbMat = new THREE.MeshStandardMaterial({
      color: 0xa7adb5,
      roughness: 0.86,
      metalness: 0.05,
    });
    buildChunkedBufferMeshes(curbBuf, curbMat, parent, chunkMgr, finalizeBuf, {
      chunkSize: 320,
      maxDist: 380,
      receiveShadow: true,
    });
  }

  // Material 3: Crisp off-white painted parking stall stripes
  if (stripeBuf.indices.length > 0) {
    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xe9eef4,
      roughness: 0.72,
      metalness: 0.02,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    buildChunkedBufferMeshes(stripeBuf, stripeMat, parent, chunkMgr, finalizeBuf, {
      chunkSize: 280,
      maxDist: 310,
      receiveShadow: true,
    });
  }

  // Material 4: ADA Handicap blue stalls
  if (adaBlueBuf.indices.length > 0) {
    const adaMat = new THREE.MeshStandardMaterial({
      color: 0x1d5bbf,
      roughness: 0.65,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
    });
    buildChunkedBufferMeshes(adaBlueBuf, adaMat, parent, chunkMgr, finalizeBuf, {
      chunkSize: 280,
      maxDist: 250,
    });
  }

  // Material 5: Precast concrete wheel stops (spatially chunked InstancedMesh)
  if (wheelStopPlacements.length > 0) {
    const wsGeom = new THREE.BoxGeometry(1.75, 0.14, 0.17);
    wsGeom.translate(0, 0.07, 0);
    const wsMat = new THREE.MeshStandardMaterial({ color: 0xbec5cd, roughness: 0.88 });
    buildChunkedInstancedMesh(wsGeom, wsMat, wheelStopPlacements, parent, chunkMgr, {
      chunkSize: 240,
      maxDist: 160,
      receiveShadow: true,
    });
  }

  // Material 6: Commercial bronze parking-lot dual shoebox LED floodlight poles (NOT beach lamps!)
  if (lightPolePlacements.length > 0) {
    const poleParts = new THREE.Group();
    const ped = new THREE.CylinderGeometry(0.28, 0.32, 0.85, 8);
    ped.translate(0, 0.425, 0);
    const shaft = new THREE.BoxGeometry(0.16, 8.2, 0.16);
    shaft.translate(0, 4.9, 0);
    const crossBar = new THREE.BoxGeometry(0.12, 0.12, 1.35);
    crossBar.translate(0, 9.0, 0);
    const head1 = new THREE.BoxGeometry(0.42, 0.14, 0.68);
    head1.translate(0, 9.06, 0.68);
    const head2 = new THREE.BoxGeometry(0.42, 0.14, 0.68);
    head2.translate(0, 9.06, -0.68);

    const poleBuf = createBuf();
    const pushGeom = (g: THREE.BufferGeometry) => {
      const pos = g.getAttribute('position');
      const norm = g.getAttribute('normal');
      const uv = g.getAttribute('uv');
      const idx = g.getIndex();
      const base = poleBuf.positions.length / 3;
      for (let i = 0; i < pos.count; i++) {
        poleBuf.positions.push(pos.getX(i), pos.getY(i), pos.getZ(i));
        poleBuf.normals.push(norm.getX(i), norm.getY(i), norm.getZ(i));
        poleBuf.uvs.push(uv ? uv.getX(i) : 0, uv ? uv.getY(i) : 0);
      }
      if (idx) {
        for (let i = 0; i < idx.count; i++) poleBuf.indices.push(base + idx.getX(i));
      }
      g.dispose();
    };
    pushGeom(ped);
    pushGeom(shaft);
    pushGeom(crossBar);
    pushGeom(head1);
    pushGeom(head2);
    void poleParts;

    const poleGeom = finalizeBuf(poleBuf);
    const bronzeMat = new THREE.MeshStandardMaterial({
      color: 0x352e2b,
      roughness: 0.46,
      metalness: 0.72,
    });
    buildChunkedInstancedMesh(poleGeom, bronzeMat, lightPolePlacements, parent, chunkMgr, {
      chunkSize: 320,
      maxDist: 360,
    });

    const lensGeom = new THREE.BoxGeometry(0.32, 0.06, 1.65);
    lensGeom.translate(0, 8.97, 0);
    buildChunkedInstancedMesh(lensGeom, lampGlowMaterial, lightPolePlacements, parent, chunkMgr, {
      chunkSize: 320,
      maxDist: 380,
    });
  }

  return {
    carSpots,
    isInsideParkingLot,
    lotCount: lots.length,
  };
}
