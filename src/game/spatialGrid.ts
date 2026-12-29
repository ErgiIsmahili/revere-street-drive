import { getTerrainHeight } from '../data/elevation';
import { REVERE_CITY, getEffectiveRoadWidth } from '../data/revereCity';
import { isUpperRoad, nearDeck, upperAt } from '../data/crossings';
import type { Solid } from './crashVoice';

export interface BuildingCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  pts: [number, number][];
  addr?: string;
  /** What it is made of, for how it sounds when a car runs into it. Stone if it does not say. */
  of?: Solid;
  /** How far it rises above the ground (m), when that is less than a house does. */
  top?: number;
  _stamp?: number;
}

/** `lo` and `hi`: heights above sea level between which the barrier stops people, for places with more than one level. */
interface BarrierSegment {
  of: Solid;
  lo?: number;
  hi?: number;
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
  /** What was hit. */
  what: Solid;
}

/** Packs signed 2D grid coordinates into a collision-free integer key (zero string GC!). */
function packCellKey(cx: number, cz: number): number {
  return (cx + 32768) * 65536 + (cz + 32768);
}

/** About how far a house rises above the ground (m). Lines of sight higher than that pass over it. */
const ROOF = 7;

/** Fences and walls are lines on the map, given this much thickness. */
const BARRIER_HALF_WIDTH = 0.18;

/**
 * Zero-GC spatial collision grid for Revere building footprints & audited fences/barriers.
 * Uses integer-packed cell keys and monotonic query stamps instead of per-call Sets/strings.
 */
export class SpatialColliderGrid {
  private cellSize = 32;
  private cells = new Map<number, BuildingCollider[]>();
  private barrierCells = new Map<number, BarrierSegment[]>();
  /** Says whether a circle touches ground where nothing else may be put, such as a playground. */
  private keepOut: ((x: number, z: number, radius: number) => boolean) | null = null;
  private keepStreetOut: ((x: number, z: number, radius: number) => boolean) | null = null;
  private queryStamp = 0;
  private result: CircleCollisionResult = { x: 0, z: 0, hit: false, nx: 0, nz: 0, what: 'brick' };

  /** Keeps parked cars, trees, poles and the like off some ground. People and cars can still go there. */
  /** `forStreets` is the part of it that also holds for the sidewalks of a street. */
  public setKeepOut(test: (x: number, z: number, radius: number) => boolean, forStreets: (x: number, z: number, radius: number) => boolean): void {
    this.keepOut = test;
    this.keepStreetOut = forStreets;
  }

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

  /** What stands on one level only is part of a bridge or a station, and those are concrete. The rest are fences, unless `of` says otherwise. */
  public addBarrierSegment(ax: number, az: number, bx: number, bz: number, lo?: number, hi?: number, of: Solid = lo === undefined && hi === undefined ? 'fence' : 'brick'): void {
    if (Math.hypot(bx - ax, bz - az) < 0.15) return;
    const minX = Math.min(ax, bx);
    const maxX = Math.max(ax, bx);
    const minZ = Math.min(az, bz);
    const maxZ = Math.max(az, bz);
    const seg: BarrierSegment = { ax, az, bx, bz, minX, maxX, minZ, maxZ, of, lo, hi, _stamp: 0 };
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

  /** Whether a building stands between two points. */
  public between(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
    const [dx, dz] = [bx - ax, bz - az];
    const steps = Math.max(1, Math.ceil((Math.hypot(dx, dz) / this.cellSize) * 2));
    const stamp = ++this.queryStamp;
    for (let i = 0; i <= steps; i++) {
      const list = this.cells.get(packCellKey(Math.floor((ax + (dx * i) / steps) / this.cellSize), Math.floor((az + (dz * i) / steps) / this.cellSize)));
      if (!list) continue;
      for (const col of list) {
        if (col._stamp === stamp) continue;
        col._stamp = stamp;
        if (Math.min(ax, bx) > col.maxX || Math.max(ax, bx) < col.minX || Math.min(az, bz) > col.maxZ || Math.max(az, bz) < col.minZ) continue;
        const { pts } = col;
        for (let j = 0, k = pts.length - 1; j < pts.length; k = j++) {
          const [ex, ez] = [pts[j][0] - pts[k][0], pts[j][1] - pts[k][1]];
          const cross = dx * ez - dz * ex;
          if (Math.abs(cross) < 1e-9) continue;
          const [ox, oz] = [pts[k][0] - ax, pts[k][1] - az];
          const t = (ox * ez - oz * ex) / cross;
          const u = (ox * dz - oz * dx) / cross;
          if (t <= 0 || t >= 1 || u < 0 || u > 1) continue;
          const [x, z] = [ax + dx * t, az + dz * t];
          if (ay + (by - ay) * t < getTerrainHeight(x, z) + (col.top ?? ROOF)) return true;
        }
      }
    }
    return false;
  }

  /**
   * How far a line gets from a point before a building stops it (m), at most `far`. The way it goes has a length of 1. Fences let
   * it through, and it passes over whatever is lower than it.
   */
  public reach(x: number, y: number, z: number, way: { x: number; y: number; z: number }, far: number): number {
    const [dx, dz] = [way.x * far, way.z * far];
    const steps = Math.max(1, Math.ceil((Math.hypot(dx, dz) / this.cellSize) * 2));
    const stamp = ++this.queryStamp;
    let first = 1;
    for (let i = 0; i <= steps; i++) {
      const list = this.cells.get(packCellKey(Math.floor((x + (dx * i) / steps) / this.cellSize), Math.floor((z + (dz * i) / steps) / this.cellSize)));
      if (!list) continue;
      for (const col of list) {
        if (col._stamp === stamp) continue;
        col._stamp = stamp;
        if (Math.min(x, x + dx) > col.maxX || Math.max(x, x + dx) < col.minX || Math.min(z, z + dz) > col.maxZ || Math.max(z, z + dz) < col.minZ) continue;
        const { pts } = col;
        for (let j = 0, k = pts.length - 1; j < pts.length; k = j++) {
          const [ex, ez] = [pts[j][0] - pts[k][0], pts[j][1] - pts[k][1]];
          const cross = dx * ez - dz * ex;
          if (Math.abs(cross) < 1e-9) continue;
          const [ox, oz] = [pts[k][0] - x, pts[k][1] - z];
          const t = (ox * ez - oz * ex) / cross;
          const u = (ox * dz - oz * dx) / cross;
          if (t <= 0 || t >= first || u < 0 || u > 1) continue;
          if (y + way.y * far * t < getTerrainHeight(x + dx * t, z + dz * t) + (col.top ?? ROOF)) first = t;
        }
      }
    }
    return first * far;
  }

  /**
   * Whether a circle touches any building, barrier or ground kept clear. The quick form of `resolveCircle`, for placing things:
   * it only looks at the map squares under the circle and stops at the first thing it finds. `street` asks for the sidewalks of
   * a street that goes over a bridge, or of any other. `walking` is for people, who may go where nothing may be built.
   */
  public touches(x: number, z: number, radius: number, street?: 'over' | 'under' | 'walking'): boolean {
    if (street !== 'walking' && (street ? this.keepStreetOut : this.keepOut)?.(x, z, radius)) return true;
    const size = this.cellSize;
    const rSq = radius * radius;
    for (let cx = Math.floor((x - radius) / size); cx <= Math.floor((x + radius) / size); cx++) {
      for (let cz = Math.floor((z - radius) / size); cz <= Math.floor((z + radius) / size); cz++) {
        const list = this.cells.get(packCellKey(cx, cz));
        if (!list) continue;
        for (let li = 0; li < list.length; li++) {
          const col = list[li];
          if (x + radius < col.minX || x - radius > col.maxX || z + radius < col.minZ || z - radius > col.maxZ) continue;
          const pts = col.pts;
          let inside = false;
          for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
            const xi = pts[i][0];
            const zi = pts[i][1];
            const zj = pts[j][1];
            const ex = pts[j][0] - xi;
            const ez = zj - zi;
            if (zi > z !== zj > z && x < (ex * (z - zi)) / (ez + 1e-9) + xi) inside = !inside;
            const lenSq = ex * ex + ez * ez;
            const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - xi) * ex + (z - zi) * ez) / lenSq)) : 0;
            const dx = x - (xi + t * ex);
            const dz = z - (zi + t * ez);
            if (dx * dx + dz * dz < rSq) return true;
          }
          if (inside) return true;
        }
      }
    }
    if (this.barrierCells.size === 0) return false;
    const reach = radius + BARRIER_HALF_WIDTH;
    const reachSq = reach * reach;
    for (let cx = Math.floor((x - reach) / size); cx <= Math.floor((x + reach) / size); cx++) {
      for (let cz = Math.floor((z - reach) / size); cz <= Math.floor((z + reach) / size); cz++) {
        const list = this.barrierCells.get(packCellKey(cx, cz));
        if (!list) continue;
        for (let li = 0; li < list.length; li++) {
          const seg = list[li];
          // Walls below a bridge are not in the way of the street on it
          if (seg.lo !== undefined || (street === 'over' && seg.hi !== undefined)) continue;
          if (x + reach < seg.minX || x - reach > seg.maxX || z + reach < seg.minZ || z - reach > seg.maxZ) continue;
          const ex = seg.bx - seg.ax;
          const ez = seg.bz - seg.az;
          const lenSq = ex * ex + ez * ez;
          const t = lenSq > 1e-6 ? Math.max(0, Math.min(1, ((x - seg.ax) * ex + (z - seg.az) * ez) / lenSq)) : 0;
          const dx = x - (seg.ax + t * ex);
          const dz = z - (seg.az + t * ez);
          if (dx * dx + dz * dz < reachSq) return true;
        }
      }
    }
    return false;
  }

  /** Pushes a circle out of every building and barrier it overlaps. Without a height `y` it is taken to be on the ground. */
  public resolveCircle(x: number, z: number, radius: number, y?: number): CircleCollisionResult {
    const stamp = ++this.queryStamp;
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    let rx = x;
    let rz = z;
    let hit = false;
    let hitNx = 0;
    let hitNz = 0;
    let what: Solid = 'brick';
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
            what = col.of ?? 'brick';
          }
        }
      }
    }

    // Resolve collisions against real audited fences, walls, MBTA barriers & highway guardrails
    if (this.barrierCells.size > 0) {
      const barrierRadius = radius + BARRIER_HALF_WIDTH;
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
            if (seg.lo !== undefined && (y === undefined || y < seg.lo)) continue;
            if (seg.hi !== undefined && y !== undefined && y > seg.hi) continue;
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
              what = seg.of;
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
    this.result.what = what;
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
  /** Goes over a bridge somewhere. */
  over: boolean;
  /** Last query that measured this segment, since long ones sit in several cells. */
  stamp: number;
}

/** A road closer than this to any point of a cell is always listed in that cell. */
const CELL_PAD = 14;
/** The point's own cell first, then the ones around it. */
const NEAR_CELLS = [[0, 0], [-1, -1], [-1, 0], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 0], [1, 1]] as const;

/**
 * Zero-GC spatial grid indexing every road segment with its effective curb half-width.
 */
export class RoadClearanceGrid {
  private cellSize = 44;
  private cells = new Map<number, IndexedRoadSeg[]>();
  private stamp = 0;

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
        const seg: IndexedRoadSeg = { roadIdx: rIdx, ax, az, bx, bz, halfW, over: upperAt(road).size > 0, stamp: 0 };
        const pad = halfW + CELL_PAD;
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
    return this.minOtherRoadClearance(x, z, -1);
  }

  /** `skip` leaves out more streets than the one. */
  public minOtherRoadClearance(x: number, z: number, excludeRoadIdx: number, skip?: (roadIdx: number) => boolean): number {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    const stamp = ++this.stamp;
    // Streets on the bridge and under it are not in each other's way
    const level = excludeRoadIdx >= 0 && nearDeck(x, z) ? isUpperRoad(REVERE_CITY.roads[excludeRoadIdx], x, z) : null;
    let minClear = Infinity;
    for (let c = 0; c < 9; c++) {
      // Roads missing from the point's own cell are farther off than this, so they cannot be nearest
      if (minClear < CELL_PAD - 0.01) break;
      const list = this.cells.get(packCellKey(cx + NEAR_CELLS[c][0], cz + NEAR_CELLS[c][1]));
      if (!list) continue;
      for (let i = 0; i < list.length; i++) {
        const s = list[i];
        if (s.stamp === stamp) continue;
        s.stamp = stamp;
        if (s.roadIdx === excludeRoadIdx || skip?.(s.roadIdx) || (level !== null && (s.over && isUpperRoad(REVERE_CITY.roads[s.roadIdx], x, z)) !== level)) continue;
        const ex = s.bx - s.ax;
        const ez = s.bz - s.az;
        const l2 = ex * ex + ez * ez;
        let t = l2 > 1e-4 ? ((x - s.ax) * ex + (z - s.az) * ez) / l2 : 0;
        if (t < 0) t = 0;
        else if (t > 1) t = 1;
        const vx = x - (s.ax + t * ex);
        const vz = z - (s.az + t * ez);
        // Clearly no closer than the best so far: skip the exact distance
        const beat = minClear + s.halfW + 1e-6;
        if (beat > 0 && vx * vx + vz * vz > beat * beat) continue;
        const clear = Math.hypot(vx, vz) - s.halfW;
        if (clear < minClear) minClear = clear;
      }
    }
    return minClear;
  }

  /** The road whose edge is closest, how far off that edge is, which side of it the point is on, and the road's sideways direction. */
  public nearestRoad(x: number, z: number): { road: number; clear: number; side: 1 | -1; nx: number } | null {
    const cx = Math.floor(x / this.cellSize);
    const cz = Math.floor(z / this.cellSize);
    let best: { road: number; clear: number; side: 1 | -1; nx: number } | null = null;
    // A point's own cell lists every road within CELL_PAD of it
    for (const s of this.cells.get(packCellKey(cx, cz)) ?? []) {
      const ex = s.bx - s.ax;
      const ez = s.bz - s.az;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * ex + (z - s.az) * ez) / (ex * ex + ez * ez)));
      const vx = x - (s.ax + t * ex);
      const vz = z - (s.az + t * ez);
      const clear = Math.hypot(vx, vz) - s.halfW;
      if (!best || clear < best.clear) best = { road: s.roadIdx, clear, side: vz * ex - vx * ez >= 0 ? 1 : -1, nx: -ez / Math.hypot(ex, ez) };
    }
    return best;
  }

  public isNearOtherRoad(x: number, z: number, excludeRoadIdx: number, margin: number): boolean {
    return this.minOtherRoadClearance(x, z, excludeRoadIdx) < margin;
  }
}
