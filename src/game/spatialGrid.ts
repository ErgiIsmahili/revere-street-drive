import { REVERE_CITY, getEffectiveRoadWidth } from '../data/revereCity';

export interface BuildingCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  pts: [number, number][];
  addr?: string;
  _stamp?: number;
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
  _stamp?: number;
}

export interface CircleCollisionResult {
  x: number;
  z: number;
  hit: boolean;
  nx: number;
  nz: number;
}

/** Packs signed 2D grid coordinates into a collision-free integer key (zero string GC!). */
function packCellKey(cx: number, cz: number): number {
  return (cx + 32768) * 65536 + (cz + 32768);
}

/**
 * Zero-GC spatial collision grid for Revere building footprints & audited fences/barriers.
 * Uses integer-packed cell keys and monotonic query stamps instead of per-call Sets/strings.
 */
export class SpatialColliderGrid {
  private cellSize = 32;
  private cells = new Map<number, BuildingCollider[]>();
  private barrierCells = new Map<number, BarrierSegment[]>();
  private queryStamp = 0;
  private result: CircleCollisionResult = { x: 0, z: 0, hit: false, nx: 0, nz: 0 };

  public add(col: BuildingCollider): void {
    col._stamp = 0;
    const x0 = Math.floor(col.minX / this.cellSize);
    const x1 = Math.floor(col.maxX / this.cellSize);
    const z0 = Math.floor(col.minZ / this.cellSize);
    const z1 = Math.floor(col.maxZ / this.cellSize);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = packCellKey(cx, cz);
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
    const seg: BarrierSegment = { ax, az, bx, bz, minX, maxX, minZ, maxZ, _stamp: 0 };
    const pad = 2.0;
    const x0 = Math.floor((minX - pad) / this.cellSize);
    const x1 = Math.floor((maxX + pad) / this.cellSize);
    const z0 = Math.floor((minZ - pad) / this.cellSize);
    const z1 = Math.floor((maxZ + pad) / this.cellSize);
    for (let cx = x0; cx <= x1; cx++) {
      for (let cz = z0; cz <= z1; cz++) {
        const key = packCellKey(cx, cz);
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
        const list = this.cells.get(packCellKey(cx + dx, cz + dz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const col = list[i];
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

  public resolveCircle(x: number, z: number, radius: number): CircleCollisionResult {
    const stamp = ++this.queryStamp;
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    let rx = x;
    let rz = z;
    let hit = false;
    let hitNx = 0;
    let hitNz = 0;
    const rSq = radius * radius;

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.cells.get(packCellKey(cx + dx, cz + dz));
        if (!list) continue;
        for (let li = 0; li < list.length; li++) {
          const col = list[li];
          if (col._stamp === stamp) continue;
          col._stamp = stamp;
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

          if (inside || minEdgeDistSq < rSq) {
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
      const bcx = Math.floor(rx / this.cellSize);
      const bcz = Math.floor(rz / this.cellSize);

      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          const list = this.barrierCells.get(packCellKey(bcx + dx, bcz + dz));
          if (!list) continue;
          for (let li = 0; li < list.length; li++) {
            const seg = list[li];
            if (seg._stamp === stamp) continue;
            seg._stamp = stamp;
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

    this.result.x = rx;
    this.result.z = rz;
    this.result.hit = hit;
    this.result.nx = hitNx;
    this.result.nz = hitNz;
    return this.result;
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
 * Zero-GC spatial grid indexing every road segment with its effective curb half-width.
 */
export class RoadClearanceGrid {
  private cellSize = 44;
  private cells = new Map<number, IndexedRoadSeg[]>();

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
            const key = packCellKey(cx, cz);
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

  public minCurbClearance(x: number, z: number): number {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    let minClear = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.cells.get(packCellKey(cx + dx, cz + dz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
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

  public minOtherRoadClearance(x: number, z: number, excludeRoadIdx: number): number {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    let minClear = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.cells.get(packCellKey(cx + dx, cz + dz));
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const s = list[i];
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

  public isNearOtherRoad(x: number, z: number, excludeRoadIdx: number, margin: number): boolean {
    return this.minOtherRoadClearance(x, z, excludeRoadIdx) < margin;
  }
}
