import type { RoadData } from '../data/revereCity';

/**
 * The streets as one connected network: which street leads to which, and how to get from one place to another.
 *
 * In the map data some streets end exactly on another street that has no point there, so nothing recorded that
 * they meet. `joinStreets` adds the missing points. It returns copies: the map itself, and everything drawn from
 * it, stays as it is.
 *
 * Plain math (no three.js), so it can be checked outside the browser:
 *   npm run verify:streets
 */

/** A street end this close to the middle of another street (m) meets it. */
const END_TOUCH = 0.5;
/** Two side streets that cross meet if a point of one is this close to the other (m). Highways may be on a bridge. */
const CROSS_TOUCH = 0.2;
const CELL = 40;

type Point = [number, number];

/** Streets meet where their points agree to 10 cm. The driving guide uses the same rule. */
const pointKey = (p: Point) => (Math.round(p[0] * 10) + 65536) * 131072 + Math.round(p[1] * 10) + 65536;
const cellKey = (cx: number, cz: number) => (cx + 4096) * 8192 + (cz + 4096);

/** Closest spot on a-b to p: how far along (0..1) and how far away (m). */
function closest(p: Point, a: Point, b: Point): { t: number; d: number } {
  const ex = b[0] - a[0];
  const ez = b[1] - a[1];
  const l2 = ex * ex + ez * ez;
  const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * ex + (p[1] - a[1]) * ez) / l2)) : 0;
  return { t, d: Math.hypot(p[0] - a[0] - ex * t, p[1] - a[1] - ez * t) };
}

/** Highways and unnamed ramps pass over and under other streets, so only their ends count as meeting one. */
const mayBeOnBridge = (r: RoadData) => r.t === 0 || !r.n;

/** Copies of the streets with a shared point wherever two of them touch. */
export function joinStreets(roads: RoadData[]): RoadData[] {
  const at = new Map<number, Set<number>>();
  const cells = new Map<number, number[]>();
  roads.forEach((r, i) => {
    for (const p of r.p) {
      const k = pointKey(p);
      const here = at.get(k);
      if (here) here.add(i);
      else at.set(k, new Set([i]));
    }
    for (let s = 0; s < r.p.length - 1; s++) {
      const [ax, az] = r.p[s];
      const [bx, bz] = r.p[s + 1];
      const x1 = Math.floor((Math.max(ax, bx) + 1) / CELL);
      const z1 = Math.floor((Math.max(az, bz) + 1) / CELL);
      for (let cx = Math.floor((Math.min(ax, bx) - 1) / CELL); cx <= x1; cx++) {
        for (let cz = Math.floor((Math.min(az, bz) - 1) / CELL); cz <= z1; cz++) {
          const k = cellKey(cx, cz);
          const list = cells.get(k);
          if (list) list.push(i, s);
          else cells.set(k, [i, s]);
        }
      }
    }
  });

  /** Points to add to a street: after which point, how far along, and where. */
  const added = new Map<number, { s: number; t: number; p: Point }[]>();
  roads.forEach((r, i) => {
    r.p.forEach((p, idx) => {
      const isEnd = idx === 0 || idx === r.p.length - 1;
      const list = cells.get(cellKey(Math.floor(p[0] / CELL), Math.floor(p[1] / CELL)));
      if (!list || (!isEnd && mayBeOnBridge(r))) return;
      const reach = isEnd ? END_TOUCH : CROSS_TOUCH;
      let here: Set<number> | undefined;
      let found: Map<number, { s: number; t: number; d: number }> | undefined;
      for (let k = 0; k < list.length; k += 2) {
        const j = list[k];
        if (j === i) continue;
        const s = list[k + 1];
        const a = roads[j].p[s];
        const b = roads[j].p[s + 1];
        // Most streets in the square are nowhere near: rule them out before anything slower
        if (p[0] < Math.min(a[0], b[0]) - reach || p[0] > Math.max(a[0], b[0]) + reach) continue;
        if (p[1] < Math.min(a[1], b[1]) - reach || p[1] > Math.max(a[1], b[1]) + reach) continue;
        here ??= at.get(pointKey(p))!;
        if (here.has(j) || (!isEnd && mayBeOnBridge(roads[j]))) continue;
        const c = closest(p, a, b);
        if (c.d > reach) continue;
        found ??= new Map();
        const best = found.get(j);
        if (!best || c.d < best.d) found.set(j, { s, ...c });
      }
      for (const [j, { s, t }] of found ?? []) {
        here!.add(j);
        const list = added.get(j);
        if (list) list.push({ s, t, p });
        else added.set(j, [{ s, t, p }]);
      }
    });
  });

  return roads.map((r, i) => {
    const extra = added.get(i);
    if (!extra) return r;
    extra.sort((a, b) => a.s - b.s || a.t - b.t);
    const p: Point[] = [];
    let e = 0;
    r.p.forEach((q, idx) => {
      p.push(q);
      for (; e < extra.length && extra[e].s === idx; e++) {
        if (pointKey(p[p.length - 1]) !== pointKey(extra[e].p)) p.push(extra[e].p);
      }
    });
    return { ...r, p };
  });
}

/** Relative speed by street class (0 = highway, 1 = through street, 2 = side street), so routes prefer bigger roads. */
const PACE = [1.6, 1.25, 1];
/** Highways leave the map on one side and come back on the other: how far apart the two may be (m). */
const TURNAROUND_REACH = 70;
/** Long straight stretches of highway are cut into steps of about this (m), so a turnaround can start at the right spot. */
const HIGHWAY_STEP = 25;
/** What a turnaround counts for (m), so a route only uses one when there is no other way. */
const TURNAROUND_COST = 600;
/** What going against a one-way street counts for. Only where the map leaves no other way in or out. */
const AGAINST_COST = 8;

/** A spot on the network: on which stretch of street, and how far along it (0..1). */
export interface StreetSpot {
  x: number;
  z: number;
  /** Meters from the place asked for. */
  away: number;
  road: number;
  stretch: number;
  t: number;
}

export interface StreetRoute {
  points: Point[];
  /** The street each step is on, one fewer than `points`. -1 = a turnaround at the edge of the map. */
  roads: number[];
  length: number;
}

interface Stretch {
  a: number;
  b: number;
  road: number;
  len: number;
  /** Cost from a to b, and from b to a. Infinity = not allowed. */
  ahead: number;
  back: number;
}

/** Groups places that can all reach each other. Returns a group per node and the biggest group. */
function findGroups(next: number[][], prev: number[][]): { group: Int32Array; biggest: number } {
  const n = next.length;
  const seen = new Uint8Array(n);
  const order: number[] = [];
  for (let s = 0; s < n; s++) {
    if (seen[s]) continue;
    seen[s] = 1;
    const stack = [s];
    const at = [0];
    while (stack.length) {
      const u = stack[stack.length - 1];
      const i = at[at.length - 1]++;
      if (i >= next[u].length) {
        order.push(u);
        stack.pop();
        at.pop();
      } else if (!seen[next[u][i]]) {
        seen[next[u][i]] = 1;
        stack.push(next[u][i]);
        at.push(0);
      }
    }
  }
  const group = new Int32Array(n).fill(-1);
  let count = 0;
  let biggest = 0;
  let most = 0;
  for (let k = order.length - 1; k >= 0; k--) {
    if (group[order[k]] >= 0) continue;
    const stack = [order[k]];
    group[order[k]] = count;
    let size = 0;
    while (stack.length) {
      const u = stack.pop()!;
      size++;
      for (const v of prev[u]) {
        if (group[v] < 0) {
          group[v] = count;
          stack.push(v);
        }
      }
    }
    if (size > most) {
      most = size;
      biggest = count;
    }
    count++;
  }
  return { group, biggest };
}

export class StreetNetwork {
  private readonly xs: number[] = [];
  private readonly zs: number[] = [];
  private readonly stretches: Stretch[] = [];
  private readonly touching: number[][] = [];
  /** Whether a node can both be reached from, and get back to, the rest of the city. */
  private readonly connected: Uint8Array;
  private readonly cells = new Map<number, number[]>();
  private readonly cost: Float64Array;
  private readonly via: Int32Array;

  /** `limitX` and `limitZ` are where the car is stopped at the edge of the map. Streets beyond are left out. */
  constructor(roads: RoadData[], limitX = Infinity, limitZ = Infinity) {
    const ids = new Map<number, number>();
    const onHighway: boolean[] = [];
    const node = (p: Point) => {
      const k = pointKey(p);
      let id = ids.get(k);
      if (id === undefined) {
        id = this.xs.length;
        ids.set(k, id);
        this.xs.push(p[0]);
        this.zs.push(p[1]);
        this.touching.push([]);
        onHighway.push(false);
      }
      return id;
    };
    const inside = (p: Point) => Math.abs(p[0]) <= limitX && Math.abs(p[1]) <= limitZ;
    joinStreets(roads).forEach((r, road) => {
      const highway = r.t === 0 && Boolean(r.ow);
      for (let s = 0; s < r.p.length - 1; s++) {
        const [p, q] = [r.p[s], r.p[s + 1]];
        if (!inside(p) || !inside(q)) continue;
        const steps = highway ? Math.max(1, Math.round(Math.hypot(q[0] - p[0], q[1] - p[1]) / HIGHWAY_STEP)) : 1;
        let a = node(p);
        for (let k = 1; k <= steps; k++) {
          const b = node(k === steps ? q : [p[0] + ((q[0] - p[0]) * k) / steps, p[1] + ((q[1] - p[1]) * k) / steps]);
          if (a === b) continue;
          if (highway) onHighway[a] = onHighway[b] = true;
          const len = Math.hypot(this.xs[a] - this.xs[b], this.zs[a] - this.zs[b]);
          const ahead = len / (PACE[r.t] ?? 1);
          this.add({ a, b, road, len, ahead, back: r.ow ? Infinity : ahead });
          a = b;
        }
      }
    });

    this.addTurnarounds(onHighway);
    // Whatever is still one-way with no way on, or no way in, stops at the edge of the map data. Let it be driven both ways.
    const { group } = this.groups();
    for (const s of this.stretches) {
      if (s.back === Infinity && s.road >= 0 && group[s.a] !== group[s.b]) s.back = s.ahead * AGAINST_COST;
    }

    const last = this.groups();
    this.connected = Uint8Array.from(last.group, (g) => (g === last.biggest ? 1 : 0));
    this.stretches.forEach((s, id) => {
      if (s.road < 0 || !this.connected[s.a] || !this.connected[s.b]) return;
      const x1 = Math.floor(Math.max(this.xs[s.a], this.xs[s.b]) / CELL);
      const z1 = Math.floor(Math.max(this.zs[s.a], this.zs[s.b]) / CELL);
      for (let cx = Math.floor(Math.min(this.xs[s.a], this.xs[s.b]) / CELL); cx <= x1; cx++) {
        for (let cz = Math.floor(Math.min(this.zs[s.a], this.zs[s.b]) / CELL); cz <= z1; cz++) {
          const k = cellKey(cx, cz);
          const list = this.cells.get(k);
          if (list) list.push(id);
          else this.cells.set(k, [id]);
        }
      }
    });
    this.cost = new Float64Array(this.xs.length);
    this.via = new Int32Array(this.xs.length);
  }

  private add(s: Stretch): void {
    this.touching[s.a].push(this.stretches.length);
    this.touching[s.b].push(this.stretches.length);
    this.stretches.push(s);
  }

  private groups() {
    const next: number[][] = this.xs.map(() => []);
    const prev: number[][] = this.xs.map(() => []);
    for (const s of this.stretches) {
      if (s.ahead < Infinity) {
        next[s.a].push(s.b);
        prev[s.b].push(s.a);
      }
      if (s.back < Infinity) {
        next[s.b].push(s.a);
        prev[s.a].push(s.b);
      }
    }
    return { ...findGroups(next, prev), next, prev };
  }

  /** Links highway lanes that leave the map to the lanes coming back, as if you turned around just past the edge. */
  private addTurnarounds(onHighway: boolean[]): void {
    const { group, biggest, next, prev } = this.groups();
    const n = this.xs.length;
    const spread = (links: number[][]) => {
      const found = new Uint8Array(n);
      const stack: number[] = [];
      for (let i = 0; i < n; i++) if (group[i] === biggest) stack.push(i), (found[i] = 1);
      while (stack.length) {
        for (const v of links[stack.pop()!]) if (!found[v]) stack.push(v), (found[v] = 1);
      }
      return found;
    };
    const canReach = spread(next); // from the city
    const canReturn = spread(prev); // to the city
    /** Groups with no way on (or no way in) other than themselves. */
    const isLast = (links: number[][]) => {
      const last = new Map<number, boolean>();
      for (let i = 0; i < n; i++) {
        const leaves = links[i].some((v) => group[v] !== group[i]);
        last.set(group[i], (last.get(group[i]) ?? true) && !leaves);
      }
      return last;
    };
    const noWayOn = isLast(next);
    const noWayIn = isLast(prev);
    /** For each of these highway ends, the closest highway spot to turn to (or from). */
    const link = (isEnd: (i: number) => boolean, picks: ((j: number) => boolean)[], outward: boolean) => {
      const left = new Map<number, number[]>();
      for (let i = 0; i < n; i++) {
        if (!onHighway[i] || !isEnd(i)) continue;
        const members = left.get(group[i]);
        if (members) members.push(i);
        else left.set(group[i], [i]);
      }
      for (const pick of picks) {
        const others = this.xs.map((_, j) => j).filter((j) => onHighway[j] && pick(j));
        for (const [g, members] of left) {
          let best = TURNAROUND_REACH;
          let pair: [number, number] | null = null;
          for (const i of members) {
            const own = new Set(this.touching[i].map((id) => this.stretches[id].road));
            for (const j of others) {
              const d = Math.hypot(this.xs[i] - this.xs[j], this.zs[i] - this.zs[j]);
              if (d >= best || this.touching[j].some((id) => own.has(this.stretches[id].road))) continue;
              best = d;
              pair = [i, j];
            }
          }
          if (!pair) continue;
          left.delete(g);
          const [a, b] = outward ? pair : [pair[1], pair[0]];
          this.add({ a, b, road: -1, len: best, ahead: TURNAROUND_COST, back: Infinity });
        }
      }
    };
    // The other side of the same highway first; failing that, any highway that connects
    link(
      (i) => !!canReach[i] && !canReturn[i] && !!noWayOn.get(group[i]),
      [(j) => !!canReturn[j] && !canReach[j], (j) => !!canReturn[j]],
      true
    );
    link(
      (i) => !!canReturn[i] && !canReach[i] && !!noWayIn.get(group[i]),
      [(j) => !!canReach[j] && !canReturn[j], (j) => !!canReach[j]],
      false
    );
  }

  /** The closest spot on a street that connects to the rest of the city. */
  public nearest(x: number, z: number): StreetSpot | null {
    let best: StreetSpot | null = null;
    const cx = Math.floor(x / CELL);
    const cz = Math.floor(z / CELL);
    for (let ring = 0; ring < 200; ring++) {
      // Everything in this ring is at least this far away
      if (best && best.away < (ring - 1) * CELL) break;
      for (let i = -ring; i <= ring; i++) {
        for (let j = -ring; j <= ring; j += Math.abs(i) === ring ? 1 : Math.max(1, ring * 2)) {
          for (const id of this.cells.get(cellKey(cx + i, cz + j)) ?? []) {
            const s = this.stretches[id];
            const a: Point = [this.xs[s.a], this.zs[s.a]];
            const b: Point = [this.xs[s.b], this.zs[s.b]];
            const { t, d } = closest([x, z], a, b);
            if (best && d >= best.away) continue;
            best = { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, away: d, road: s.road, stretch: id, t };
          }
        }
      }
    }
    return best;
  }

  /** The quickest way between two spots, or null if there is none. */
  public route(from: StreetSpot, to: StreetSpot): StreetRoute | null {
    const { xs, zs, cost, via, stretches } = this;
    const first = stretches[from.stretch];
    const final = stretches[to.stretch];
    const direct =
      from.stretch === to.stretch
        ? to.t >= from.t
          ? first.ahead * (to.t - from.t)
          : first.back * (from.t - to.t)
        : Infinity;
    cost.fill(Infinity);
    via.fill(-1);
    const heapCost: number[] = [];
    const heapNode: number[] = [];
    const push = (c: number, node: number) => {
      let i = heapCost.push(c) - 1;
      heapNode.push(node);
      while (i > 0) {
        const up = (i - 1) >> 1;
        if (heapCost[up] <= c) break;
        heapCost[i] = heapCost[up];
        heapNode[i] = heapNode[up];
        i = up;
      }
      heapCost[i] = c;
      heapNode[i] = node;
    };
    const pop = () => {
      const top = heapNode[0];
      const c = heapCost.pop()!;
      const node = heapNode.pop()!;
      const n = heapCost.length;
      if (n > 0) {
        let i = 0;
        for (;;) {
          let down = 2 * i + 1;
          if (down >= n) break;
          if (down + 1 < n && heapCost[down + 1] < heapCost[down]) down++;
          if (heapCost[down] >= c) break;
          heapCost[i] = heapCost[down];
          heapNode[i] = heapNode[down];
          i = down;
        }
        heapCost[i] = c;
        heapNode[i] = node;
      }
      return top;
    };
    const guess = (i: number) => Math.hypot(xs[i] - to.x, zs[i] - to.z) / PACE[0];
    const reach = (i: number, c: number, stretch: number) => {
      if (c >= cost[i]) return;
      cost[i] = c;
      via[i] = stretch;
      push(c + guess(i), i);
    };
    reach(first.b, first.ahead * (1 - from.t), from.stretch);
    reach(first.a, first.back === Infinity ? Infinity : first.back * from.t, from.stretch);

    let best = direct;
    let end = -1;
    const done = new Uint8Array(xs.length);
    while (heapNode.length) {
      const least = heapCost[0];
      if (least >= best) break;
      const u = pop();
      if (done[u]) continue;
      done[u] = 1;
      if (u === final.a && cost[u] + final.ahead * to.t < best) {
        best = cost[u] + final.ahead * to.t;
        end = u;
      }
      if (u === final.b && final.back < Infinity && cost[u] + final.back * (1 - to.t) < best) {
        best = cost[u] + final.back * (1 - to.t);
        end = u;
      }
      for (const id of this.touching[u]) {
        const s = stretches[id];
        if (s.a === u) reach(s.b, cost[u] + s.ahead, id);
        else if (s.back < Infinity) reach(s.a, cost[u] + s.back, id);
      }
    }
    if (best === Infinity) return null;

    const points: Point[] = [[to.x, to.z]];
    const roads: number[] = [];
    if (end >= 0) {
      roads.push(to.road);
      let u = end;
      for (;;) {
        points.push([xs[u], zs[u]]);
        const s = stretches[via[u]];
        roads.push(s.road);
        const before = s.a === u ? s.b : s.a;
        // The first stretch starts at the spot itself, not at its far end
        if (via[u] === from.stretch && cost[u] === (s.b === u ? s.ahead * (1 - from.t) : s.back * from.t)) break;
        u = before;
      }
    } else {
      roads.push(from.road);
    }
    points.push([from.x, from.z]);
    points.reverse();
    roads.reverse();
    let length = 0;
    for (let i = 1; i < points.length; i++) {
      length += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    }
    return { points, roads, length };
  }

  /** For the checks: how much street there is, how much of it is on the network, and where the exceptions are. */
  public survey() {
    let total = 0;
    let reachable = 0;
    const cutOff = new Set<number>();
    const against: { road: number; len: number }[] = [];
    const turnarounds: { from: Point; to: Point }[] = [];
    for (const s of this.stretches) {
      if (s.road < 0) {
        turnarounds.push({ from: [this.xs[s.a], this.zs[s.a]], to: [this.xs[s.b], this.zs[s.b]] });
        continue;
      }
      total += s.len;
      if (this.connected[s.a] && this.connected[s.b]) reachable += s.len;
      else cutOff.add(s.road);
      if (s.back < Infinity && s.back > s.ahead) against.push({ road: s.road, len: s.len });
    }
    return { total, reachable, cutOff: [...cutOff], against, turnarounds };
  }
}
