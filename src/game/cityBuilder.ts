import * as THREE from 'three';
import {
  REVERE_CITY,
  REVERE_LANDMARKS,
  BuildingData,
  snapToNearestRoad,
} from '../data/revereCity';
import {
  FACADE_STYLE_COUNT,
  createBuildingFacadeTextures,
  createOceanNormalTexture,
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
  indices: number[];
}

function createBuffers(): GeomBuffers {
  return { positions: [], normals: [], uvs: [], indices: [] };
}

function finalizeGeometry(buf: GeomBuffers): THREE.BufferGeometry {
  const geom = new THREE.BufferGeometry();
  geom.setAttribute('position', new THREE.Float32BufferAttribute(buf.positions, 3));
  geom.setAttribute('normal', new THREE.Float32BufferAttribute(buf.normals, 3));
  geom.setAttribute('uv', new THREE.Float32BufferAttribute(buf.uvs, 2));
  geom.setIndex(buf.indices);
  geom.computeBoundingSphere();
  return geom;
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

/**
 * Appends an oriented 3D architectural box (porch deck, pillar, rail, awning, step, chimney)
 * aligned to a building edge's local tangent (tx, tz) and outward normal (nx, nz).
 */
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
  depthAlongN: number
): void {
  const hw = widthAlongT * 0.5;
  const hd = depthAlongN * 0.5;
  const y0 = yBottom;
  const y1 = yBottom + height;

  // 4 XZ corners: (-t,-n), (+t,-n), (+t,+n), (-t,+n)
  const c0x = cx - tx * hw - nx * hd;
  const c0z = cz - tz * hw - nz * hd;
  const c1x = cx + tx * hw - nx * hd;
  const c1z = cz + tz * hw - nz * hd;
  const c2x = cx + tx * hw + nx * hd;
  const c2z = cz + tz * hw + nz * hd;
  const c3x = cx - tx * hw + nx * hd;
  const c3z = cz - tz * hw + nz * hd;

  const faces: [number[], number[]][] = [
    // Top (+Y)
    [[c0x, y1, c0z, c3x, y1, c3z, c2x, y1, c2z, c1x, y1, c1z], [0, 1, 0]],
    // Front (+N)
    [[c3x, y0, c3z, c2x, y0, c2z, c2x, y1, c2z, c3x, y1, c3z], [nx, 0, nz]],
    // Back (-N)
    [[c1x, y0, c1z, c0x, y0, c0z, c0x, y1, c0z, c1x, y1, c1z], [-nx, 0, -nz]],
    // Right (+T)
    [[c2x, y0, c2z, c1x, y0, c1z, c1x, y1, c1z, c2x, y1, c2z], [tx, 0, tz]],
    // Left (-T)
    [[c0x, y0, c0z, c3x, y0, c3z, c3x, y1, c3z, c0x, y1, c0z], [-tx, 0, -tz]],
  ];

  for (const [verts, norm] of faces) {
    const base = buf.positions.length / 3;
    buf.positions.push(...verts);
    for (let k = 0; k < 4; k++) {
      buf.normals.push(norm[0], norm[1], norm[2]);
    }
    buf.uvs.push(0, 0, 1, 0, 1, 1, 0, 1);
    buf.indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
}

function appendBoxToBuf(
  buf: GeomBuffers,
  cx: number,
  cy: number,
  cz: number,
  w: number,
  h: number,
  d: number
): void {
  appendOrientedBox(buf, cx, cy, cz, 1, 0, 0, 1, w, h, d);
}

/**
 * Picks the exact 8-style architectural facade material for each building from its MassGIS archetype & color index.
 */
function pickFacadeStyle(b: BuildingData): number {
  const arch = b.a ?? 3;
  const col = b.c ?? 0;
  if (arch === 0) return 0; // Modern beachfront tower
  if (arch === 1) return 1; // Brick commercial storefront
  if (arch === 5) return 2; // Brick apartment block
  if (arch === 6) return 7; // Garage / weathered cedar
  // Residential Triple-Deckers, Colonials, Two-Families, Capes: 5 varied authentic New England palettes (3..7)
  return 3 + (col % 5);
}

function appendBuildingArchitecture(
  b: BuildingData,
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
  const isStorefrontStyle = arch === 0 || arch === 1;

  // Compute centroid, bbox & find the exact street-facing front edge!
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

  // 1. Extruded Architectural Walls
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

    // Score edge as candidate street-facing front facade
    if (segLen >= 3.2) {
      const dot = nx * faceDirX + nz * faceDirZ;
      const score = dot * 10 + Math.min(segLen, 14) * 0.25;
      if (score > bestFrontScore) {
        bestFrontScore = score;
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

    const baseIdx = wallBuf.positions.length / 3;
    const uRepeat = Math.max(1, Math.round(segLen / (isStorefrontStyle ? 11.5 : 8.5)));
    const vTop = isStorefrontStyle
      ? Math.max(0.85, Math.min(2.2, h / 14.2))
      : Math.max(0.65, h / 9.8);

    wallBuf.positions.push(
      a[0], 0, a[1],
      c[0], 0, c[1],
      c[0], h, c[1],
      a[0], h, a[1]
    );
    wallBuf.normals.push(nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz);
    wallBuf.uvs.push(0, 0, uRepeat, 0, uRepeat, vTop, 0, vTop);
    wallBuf.indices.push(
      baseIdx, baseIdx + 1, baseIdx + 2,
      baseIdx, baseIdx + 2, baseIdx + 3
    );

    // Projecting concrete balconies on Modern Beachfront Towers (a === 0)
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

    // Projecting stone roof cornice trim on Brick Commercial & Apartment blocks (a === 1 || a === 5)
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

  // 2. Street-Facing Architectural Facade Details (Porches, Stairs, Awnings, Columns!)
  if (frontEdge) {
    const { mx, mz, tx, tz, nx, nz, len } = frontEdge;

    if (arch === 2) {
      // CLASSIC REVERE TRIPLE-DECKER: Stacked 3-tier front wooden porches + white columns + railings + front stairs!
      const porchW = Math.min(len * 0.68, 6.4);
      const porchD = 2.05;
      const px = mx + nx * (porchD * 0.5);
      const pz = mz + nz * (porchD * 0.5);
      const tiers = h >= 9.2 ? 3 : 2;
      const floorH = Math.min(3.15, (h - 0.8) / tiers);

      // Stone porch foundation plinth + front steps down to the street
      appendOrientedBox(chimneyBrickBuf, px, 0, pz, tx, tz, nx, nz, porchW, 0.78, porchD);
      appendOrientedBox(
        trimPorchBuf,
        mx + nx * (porchD + 0.45),
        0,
        mz + nz * (porchD + 0.45),
        tx,
        tz,
        nx,
        nz,
        1.7,
        0.42,
        0.9
      );

      for (let t = 0; t < tiers; t++) {
        const yFloor = 0.78 + t * floorH;
        // Porch deck slab
        appendOrientedBox(trimPorchBuf, px, yFloor, pz, tx, tz, nx, nz, porchW + 0.15, 0.2, porchD + 0.12);
        // White porch front railing
        appendOrientedBox(
          trimPorchBuf,
          mx + nx * (porchD - 0.08),
          yFloor + 0.78,
          mz + nz * (porchD - 0.08),
          tx,
          tz,
          nx,
          nz,
          porchW,
          0.14,
          0.12
        );
        // 3 vertical white porch columns supporting the deck above
        for (const s of [-0.46, 0, 0.46]) {
          appendOrientedBox(
            trimPorchBuf,
            mx + tx * (porchW * s) + nx * (porchD - 0.14),
            yFloor + 0.2,
            mz + tz * (porchW * s) + nz * (porchD - 0.14),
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
      // Top porch roof canopy
      const topY = 0.78 + tiers * floorH;
      appendOrientedBox(flatRoofBuf, px, topY, pz, tx, tz, nx, nz, porchW + 0.4, 0.28, porchD + 0.35);
    } else if (arch === 3 || arch === 4) {
      // COLONIAL / TWO-FAMILY / CAPE COD: Covered New England front porch with white pillars & front stairs!
      const porchW = Math.min(len * 0.56, arch === 4 ? 3.8 : 5.4);
      const porchD = arch === 4 ? 1.55 : 1.95;
      const px = mx + nx * (porchD * 0.5);
      const pz = mz + nz * (porchD * 0.5);
      const porchH = Math.min(3.05, h * 0.62);

      // Foundation + steps
      appendOrientedBox(chimneyBrickBuf, px, 0, pz, tx, tz, nx, nz, porchW, 0.65, porchD);
      appendOrientedBox(
        trimPorchBuf,
        mx + nx * (porchD + 0.38),
        0,
        mz + nz * (porchD + 0.38),
        tx,
        tz,
        nx,
        nz,
        1.55,
        0.36,
        0.75
      );
      // Porch deck + railing
      appendOrientedBox(trimPorchBuf, px, 0.65, pz, tx, tz, nx, nz, porchW + 0.14, 0.16, porchD + 0.12);
      appendOrientedBox(
        trimPorchBuf,
        mx + nx * (porchD - 0.08),
        1.38,
        mz + nz * (porchD - 0.08),
        tx,
        tz,
        nx,
        nz,
        porchW,
        0.12,
        0.1
      );
      // White corner pillars
      for (const s of [-0.45, 0.45]) {
        appendOrientedBox(
          trimPorchBuf,
          mx + tx * (porchW * s) + nx * (porchD - 0.14),
          0.8,
          mz + tz * (porchW * s) + nz * (porchD - 0.14),
          tx,
          tz,
          nx,
          nz,
          0.18,
          porchH - 0.8,
          0.18
        );
      }
      // Porch roof slab
      appendOrientedBox(flatRoofBuf, px, porchH, pz, tx, tz, nx, nz, porchW + 0.45, 0.26, porchD + 0.38);
    } else if (arch === 1 && len >= 4.5) {
      // BROADWAY / SHIRLEY AVE COMMERCIAL: 3D protruding fabric storefront awning along the street!
      const awnW = Math.min(len * 0.78, 12.0);
      appendOrientedBox(
        awningBuf,
        mx + nx * 0.85,
        3.25,
        mz + nz * 0.85,
        tx,
        tz,
        nx,
        nz,
        awnW,
        0.35,
        1.65
      );
    } else if (arch === 5 && len >= 5.0) {
      // BRICK APARTMENT: Sculpted stone entrance canopy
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

  // 3. Authentic Roofs (Overhanging Pitched Shingle Roofs + Brick Chimneys vs Commercial Flat Roofs + Penthouses)
  const usePitched =
    (arch === 3 || arch === 4 || arch === 6 || (arch === 2 && h <= 9.6)) &&
    n <= 10 &&
    spanX < 26 &&
    spanZ < 26;

  if (usePitched) {
    const pitchFactor = arch === 4 ? 0.3 : 0.23;
    const peakH = h + Math.min(3.6, Math.max(1.6, Math.min(spanX, spanZ) * pitchFactor));
    // Overhanging New England roof eaves (extend 0.42m outward from walls!)
    const eavePts: [number, number][] = pts.map(([px, pz]) => {
      const vx = px - cx;
      const vz = pz - cz;
      const d = Math.hypot(vx, vz) || 1;
      return [px + (vx / d) * 0.42, pz + (vz / d) * 0.42];
    });

    for (let i = 0; i < n; i++) {
      const a = eavePts[i];
      const c = eavePts[(i + 1) % n];
      const base = pitchedRoofBuf.positions.length / 3;
      const ax = c[0] - a[0];
      const az = c[1] - a[1];
      const bx = cx - a[0];
      const by = peakH - (h - 0.12);
      const bz = cz - a[1];
      let rnx = -(az * by);
      let rny = ax * bz - az * bx;
      let rnz = ax * by;
      const rl = Math.hypot(rnx, rny, rnz) || 1;
      if (rny < 0) {
        rnx = -rnx;
        rny = -rny;
        rnz = -rnz;
      }
      rnx /= rl;
      rny /= rl;
      rnz /= rl;

      pitchedRoofBuf.positions.push(
        a[0], h - 0.12, a[1],
        c[0], h - 0.12, c[1],
        cx, peakH, cz
      );
      pitchedRoofBuf.normals.push(rnx, rny, rnz, rnx, rny, rnz, rnx, rny, rnz);
      pitchedRoofBuf.uvs.push(0, 0, 1, 0, 0.5, 1);
      pitchedRoofBuf.indices.push(base, base + 2, base + 1);
    }

    // Real 3D Massachusetts red-brick chimney rising cleanly from the pitched roof!
    if (arch === 3 || arch === 4) {
      const chimX = cx + (spanX * 0.18) * ((b.c ?? 0) % 2 === 0 ? 1 : -1);
      const chimZ = cz + (spanZ * 0.12) * ((b.c ?? 0) % 3 === 0 ? -1 : 1);
      appendBoxToBuf(chimneyBrickBuf, chimX, h + 0.5, chimZ, 0.78, peakH - h + 0.9, 0.78);
    }
  } else {
    // Flat architectural roof (with parapet overhang + mechanical penthouse on larger buildings)
    const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
    const faces = THREE.ShapeUtils.triangulateShape(contour, []);
    const roofBase = flatRoofBuf.positions.length / 3;
    for (const p of pts) {
      flatRoofBuf.positions.push(p[0], h + 0.05, p[1]);
      flatRoofBuf.normals.push(0, 1, 0);
      flatRoofBuf.uvs.push(p[0] * 0.08, p[1] * 0.08);
    }
    for (const f of faces) {
      flatRoofBuf.indices.push(roofBase + f[0], roofBase + f[2], roofBase + f[1]);
    }
    // Triple-decker flat overhanging roof fascia
    if (arch === 2) {
      appendBoxToBuf(trimPorchBuf, cx, h - 0.1, cz, spanX * 0.98, 0.25, spanZ * 0.98);
    } else if (h >= 11 && spanX > 13 && spanZ > 13) {
      appendBoxToBuf(
        flatRoofBuf,
        cx,
        h + 0.05,
        cz,
        Math.min(7.5, spanX * 0.34),
        Math.min(3.4, h * 0.14),
        Math.min(6.5, spanZ * 0.34)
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

  const roadsMesh = new THREE.Mesh(
    finalizeGeometry(roadBuf),
    new THREE.MeshStandardMaterial({
      map: createRoadAsphaltTexture(),
      roughness: 0.88,
      metalness: 0.05,
      transparent: true,
      opacity: 0.44,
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

  const pavilionSpots: [number, number, number][] = [
    [820, 620, 0.16],
    [814, 330, 0.04],
    [844, -35, -0.14],
    [932, -415, -0.26],
  ];

  for (const [px, pz, rotY] of pavilionSpots) {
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

  // MBTA Blue Line rails & Wonderland / Revere Beach Station canopies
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

  const mbtaBlue = new THREE.MeshStandardMaterial({ color: 0x003da5, roughness: 0.4 });
  const stationSteel = new THREE.MeshStandardMaterial({ color: 0xdbe2ea, roughness: 0.45, metalness: 0.5 });
  for (const [sx, sz, rot] of [
    [746, -276, -0.18],
    [675, 355, 0.08],
  ]) {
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

  const spots = [
    [773, 415],
    [776, 290],
    [835, -245],
    [676, 405],
    [-95, 185],
    [-1055, 345],
    [-705, 318],
    [572, 383],
  ];

  for (const [ix, iz] of spots) {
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
  // Instanced Massachusetts red fire hydrants + Revere Beach coastal benches
  const hydrantSpots: [number, number][] = [];
  for (const road of REVERE_CITY.roads) {
    if (road.t > 1) continue;
    const pts = road.p;
    for (let i = 0; i < pts.length - 1 && hydrantSpots.length < 130; i += 4) {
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
    const hydGeom = new THREE.CylinderGeometry(0.18, 0.22, 0.82, 8);
    const hydMat = new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.45, metalness: 0.25 });
    const hyds = new THREE.InstancedMesh(hydGeom, hydMat, hydrantSpots.length);
    const dummy = new THREE.Object3D();
    hydrantSpots.forEach(([x, z], i) => {
      dummy.position.set(x, 0.42, z);
      dummy.rotation.set(0, 0, 0);
      dummy.updateMatrix();
      hyds.setMatrixAt(i, dummy.matrix);
    });
    parent.add(hyds);
  }

  // Coastal benches along Revere Beach Blvd promenade
  const benchCount = 28;
  const benchGeom = new THREE.BoxGeometry(0.75, 0.55, 2.2);
  const benchMat = new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.85 });
  const benches = new THREE.InstancedMesh(benchGeom, benchMat, benchCount);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < benchCount; i++) {
    const z = -660 + i * 52;
    const x = 795 + Math.sin(z * 0.0028) * 28;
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
    for (let i = 0; i < pts.length - 1 && spots.length < 110; i += 2) {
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
): void {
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
      while (d < len && lampPositions.length < 400) {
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

  const count = lampPositions.length;
  if (count === 0) return;

  const poles = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.1, 0.15, 7.2, 6),
    new THREE.MeshStandardMaterial({ color: 0x262d36, roughness: 0.55, metalness: 0.65 }),
    count
  );
  const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.4, 8, 8), lampGlowMaterial, count);

  const dummy = new THREE.Object3D();
  lampPositions.forEach(([x, z, ang], i) => {
    dummy.position.set(x, 3.6, z);
    dummy.rotation.set(0, ang, 0);
    dummy.updateMatrix();
    poles.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 7.25, z);
    dummy.updateMatrix();
    bulbs.setMatrixAt(i, dummy.matrix);
  });

  poles.instanceMatrix.needsUpdate = true;
  bulbs.instanceMatrix.needsUpdate = true;
  parent.add(poles, bulbs);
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
    const count = Math.min(6, Math.max(2, Math.floor(poly.length / 3)));
    for (let i = 0; i < count && spots.length < 260; i++) {
      const p = poly[Math.floor(rand() * poly.length)];
      const mix = 0.25 + rand() * 0.55;
      spots.push([cx + (p[0] - cx) * mix, cz + (p[1] - cz) * mix, 0.78 + rand() * 0.65]);
    }
  }

  for (let z = -720; z <= 780 && spots.length < 320; z += 56) {
    spots.push([806 + (rand() - 0.5) * 6, z, 0.8 + rand() * 0.4]);
  }

  const count = spots.length;
  if (count === 0) return;

  const trunks = new THREE.InstancedMesh(
    new THREE.CylinderGeometry(0.22, 0.34, 3.0, 6),
    new THREE.MeshStandardMaterial({ color: 0x544030, roughness: 0.95 }),
    count
  );
  const canopies = new THREE.InstancedMesh(
    new THREE.DodecahedronGeometry(2.6, 1),
    new THREE.MeshStandardMaterial({ color: 0x3b6c46, roughness: 0.86 }),
    count
  );

  const dummy = new THREE.Object3D();
  spots.forEach(([x, z, scale], i) => {
    dummy.position.set(x, 1.5 * scale, z);
    dummy.scale.set(scale, scale, scale);
    dummy.rotation.set(0, i * 0.9, 0);
    dummy.updateMatrix();
    trunks.setMatrixAt(i, dummy.matrix);

    dummy.position.set(x, 4.15 * scale, z);
    dummy.scale.set(scale * 1.15, scale, scale * 1.15);
    dummy.updateMatrix();
    canopies.setMatrixAt(i, dummy.matrix);
  });

  parent.add(trunks, canopies);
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
    new THREE.PlaneGeometry(6500, 6500),
    new THREE.MeshStandardMaterial({ color: 0x2b3634, roughness: 1.0 })
  );
  westSkirt.rotation.x = -Math.PI / 2;
  westSkirt.position.set(-1600, -0.35, 0);
  group.add(westSkirt);

  const oceanTex = createOceanNormalTexture();
  oceanTex.repeat.set(38, 38);
  const oceanMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(3800, 6500),
    new THREE.MeshStandardMaterial({
      color: 0x1a5e78,
      map: oceanTex,
      roughness: 0.22,
      metalness: 0.38,
      transparent: true,
      opacity: 0.88,
    })
  );
  oceanMesh.rotation.x = -Math.PI / 2;
  oceanMesh.position.set(worldW / 2 + 1890, -0.15, 0);
  group.add(oceanMesh);

  onProgress?.(42, 'Constructing 3,931 Revere houses with porches, eaves & chimneys…');

  const buildingsGroup = new THREE.Group();
  const wallBatches: GeomBuffers[] = Array.from({ length: FACADE_STYLE_COUNT }, () =>
    createBuffers()
  );
  const flatRoofBuf = createBuffers();
  const pitchedRoofBuf = createBuffers();
  const trimPorchBuf = createBuffers();
  const chimneyBrickBuf = createBuffers();
  const awningBuf = createBuffers();
  const collider = new SpatialColliderGrid();

  for (const b of REVERE_CITY.buildings) {
    const styleIdx = pickFacadeStyle(b);
    appendBuildingArchitecture(
      b,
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
    const { map, emissiveMap } = createBuildingFacadeTextures(s);
    const mat = new THREE.MeshStandardMaterial({
      map,
      emissive: new THREE.Color(0xffd088),
      emissiveMap,
      emissiveIntensity: 0.5,
      roughness: s === 0 ? 0.44 : 0.82,
      metalness: s === 0 ? 0.24 : 0.04,
    });
    buildingMaterials.push(mat);
    const mesh = new THREE.Mesh(finalizeGeometry(wallBatches[s]), mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    buildingsGroup.add(mesh);
  }

  // Batched Flat Roofs + Pitched Shingle Roofs + White Porches/Columns/Balconies + Brick Chimneys + Storefront Awnings
  const flatRoofMesh = new THREE.Mesh(
    finalizeGeometry(flatRoofBuf),
    new THREE.MeshStandardMaterial({ color: 0x4c525a, roughness: 0.92, metalness: 0.06 })
  );
  flatRoofMesh.receiveShadow = true;
  buildingsGroup.add(flatRoofMesh);

  if (pitchedRoofBuf.indices.length > 0) {
    const pitchedRoofMesh = new THREE.Mesh(
      finalizeGeometry(pitchedRoofBuf),
      new THREE.MeshStandardMaterial({ color: 0x393c42, roughness: 0.92, metalness: 0.05 })
    );
    pitchedRoofMesh.castShadow = true;
    pitchedRoofMesh.receiveShadow = true;
    buildingsGroup.add(pitchedRoofMesh);
  }

  if (trimPorchBuf.indices.length > 0) {
    const trimMesh = new THREE.Mesh(
      finalizeGeometry(trimPorchBuf),
      new THREE.MeshStandardMaterial({ color: 0xedeae2, roughness: 0.78, metalness: 0.04 })
    );
    trimMesh.castShadow = true;
    trimMesh.receiveShadow = true;
    buildingsGroup.add(trimMesh);
  }

  if (chimneyBrickBuf.indices.length > 0) {
    const chimMesh = new THREE.Mesh(
      finalizeGeometry(chimneyBrickBuf),
      new THREE.MeshStandardMaterial({ color: 0x8b4437, roughness: 0.9, metalness: 0.02 })
    );
    chimMesh.castShadow = true;
    chimMesh.receiveShadow = true;
    buildingsGroup.add(chimMesh);
  }

  if (awningBuf.indices.length > 0) {
    const awnMesh = new THREE.Mesh(
      finalizeGeometry(awningBuf),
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

  const lampGlowMaterial = new THREE.MeshBasicMaterial({ color: 0xffd58a });
  buildStreetlights(group, lampGlowMaterial);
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
      roadMat.opacity = 0.44;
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
    const emitLevel = time === 'night' ? 1.45 : time === 'golden' ? 0.52 : 0.1;
    for (const mat of buildingMaterials) {
      mat.emissiveIntensity = emitLevel;
    }
    lampGlowMaterial.color.setHex(
      time === 'night' ? 0xffe49e : time === 'golden' ? 0xffcb7a : 0x9aa4ad
    );
    const aerialMat = aerialGround.material as THREE.MeshStandardMaterial;
    aerialMat.color.setHex(
      time === 'night' ? 0x62728e : time === 'golden' ? 0xffead4 : 0xffffff
    );
  };

  const update = (dt: number, elapsed: number) => {
    oceanTex.offset.x += dt * 0.04;
    oceanTex.offset.y += dt * 0.018;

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
