/**
 * Takes triangles out of a model where nobody will miss them: large flat panels keep a few, and edges and curves
 * keep theirs. Points never move, they only disappear, so whatever else belongs to a point stays right.
 *
 * Each point knows the planes of the triangles that used to be around it. It is pulled into a neighbor when that
 * is close enough to all of them (Garland and Heckbert, "Surface simplification using quadric error metrics",
 * 1997). Plain numbers, without three.js, so that scripts/verify-friends.mjs can check it.
 */

/** Three numbers for each point: where it is (m), and which way the surface faces there. */
export interface Surface {
  position: Float32Array;
  normal: Float32Array;
  /** Three points for each triangle. */
  index: Uint32Array;
}

/** What is left of it: triangles between the same points, and which way each of their corners faces. */
export interface Light {
  index: Uint32Array;
  facing: Float32Array;
}

export interface Loss {
  /** How far the surface may end up from where it was (m). */
  off: number;
  /** Loose pieces smaller than this are left out: bolts, small print (m). */
  least: number;
}

/** Parts of the way to `off`, so that what costs least goes first. */
const STEPS = [0.1, 0.25, 0.5, 1];
const MOST_PASSES = 18;
/** It is done when a pass takes out less than this share. */
const ENOUGH = 0.02;
/** How strongly open edges hold on to their line, against the planes next to them. */
const HOLD = 4;
/** Triangles may not turn over: the cosine of the most they may tilt at once. */
const TILT = 0.3;
/** Numbers for the planes around a place: a symmetric 3 x 3 matrix, a vector, a constant, and their weight. */
const PLANES = 11;
/** Points in one place that face this much the same way are one. */
const ALIKE = 0.998;
/**
 * How far a corner may face away from the triangles around it, as one minus the cosine, before it looks like a dent:
 * a little, and more where these face different ways themselves.
 */
const DENT = 0.001;
const BEND = 1;
/** Triangles that meet at more than 35 degrees have an edge between them. The cosine of that. */
const CREASE = 0.82;
const PAUSE = 2047;
/** More than there are places in one mesh. Three of them still fit into one number. */
const WIDE = 2 ** 17;

/** Returns the triangles that are left, made of the same points. Calls `rest` often, which may take a break. */
export async function simplify(surface: Surface, { off, least }: Loss, rest: () => void | Promise<void>): Promise<Light> {
  const work = new Work(surface);
  work.sweep(least);
  await rest();
  await work.weigh(rest);
  for (let pass = 0; pass < MOST_PASSES; pass++) {
    const share = STEPS[Math.min(pass, STEPS.length - 1)];
    const before = work.count;
    await work.thin((off * share) ** 2, rest);
    if (pass >= STEPS.length - 1 && before - work.count < before * ENOUGH) break;
  }
  return { index: work.index.slice(0, work.count * 3), facing: work.facings() };
}

/** Points in the same place get the same number. */
function placesOf(position: Float32Array): { place: Int32Array; places: number } {
  const count = position.length / 3;
  let size = 16;
  while (size < count * 2) size *= 2;
  const table = new Int32Array(size).fill(-1);
  const bits = new Int32Array(position.buffer, position.byteOffset, position.length);
  const place = new Int32Array(count);
  let places = 0;
  for (let i = 0; i < count; i++) {
    const [a, b, c] = [bits[i * 3], bits[i * 3 + 1], bits[i * 3 + 2]];
    let h = (Math.imul(a, 73856093) ^ Math.imul(b, 19349663) ^ Math.imul(c, 83492791)) >>> 0;
    h = (h ^ (h >>> 15)) & (size - 1);
    for (;;) {
      const other = table[h];
      if (other < 0) {
        table[h] = i;
        place[i] = places++;
        break;
      }
      if (bits[other * 3] === a && bits[other * 3 + 1] === b && bits[other * 3 + 2] === c) {
        place[i] = place[other];
        break;
      }
      h = (h + 1) & (size - 1);
    }
  }
  return { place, places };
}

class Work {
  /** Three points for each of the `count` triangles that are left. */
  public readonly index: Uint32Array;
  public count: number;
  private readonly position: Float32Array;
  private readonly normal: Float32Array;
  private readonly place: Int32Array;
  private readonly places: number;
  /** One point in each place, and for each point another one there that faces another way, or -1. */
  private readonly first: Int32Array;
  private readonly next: Int32Array;
  private readonly planes: Float64Array;
  /** The triangles around place p are around[start[p]] to around[start[p + 1] - 1]. */
  private readonly start: Int32Array;
  private readonly around: Int32Array;
  /** 1 on an open edge, 2 where more than two triangles share an edge: those stay. */
  private readonly rim: Uint8Array;
  /** Something next to it changed in this pass. */
  private readonly busy: Uint8Array;
  /** Where a place was pulled to in this pass, or -1. */
  private readonly to: Int32Array;
  private readonly seen: Uint8Array;

  constructor({ position, normal, index }: Surface) {
    const { place, places } = placesOf(position);
    this.position = position;
    this.normal = normal;
    this.place = place;
    this.places = places;
    this.index = index.slice();
    this.count = index.length / 3;
    this.first = new Int32Array(places).fill(-1);
    this.next = new Int32Array(place.length).fill(-1);
    const same = new Uint32Array(place.length);
    for (let i = 0; i < place.length; i++) same[i] = this.known(i);
    for (let i = 0; i < this.index.length; i++) this.index[i] = same[this.index[i]];
    this.planes = new Float64Array(places * PLANES);
    this.start = new Int32Array(places + 1);
    this.around = new Int32Array(index.length);
    this.rim = new Uint8Array(places);
    this.busy = new Uint8Array(places);
    this.to = new Int32Array(places).fill(-1);
    this.seen = new Uint8Array(places);
  }

  /** The point that stands for all those in this place that face the same way. */
  private known(i: number): number {
    const { first, next, place, normal } = this;
    const p = place[i];
    for (let k = first[p]; k >= 0; k = next[k]) {
      if (normal[k * 3] * normal[i * 3] + normal[k * 3 + 1] * normal[i * 3 + 1] + normal[k * 3 + 2] * normal[i * 3 + 2] > ALIKE) return k;
    }
    next[i] = first[p];
    first[p] = i;
    return i;
  }

  /** Leaves out loose pieces that are smaller than `least`, and triangles that are there twice, once for each side. */
  public sweep(least: number): void {
    const { index, place, position, places } = this;
    const boss = Int32Array.from({ length: places }, (_, p) => p);
    const find = (p: number): number => {
      while (boss[p] !== p) p = boss[p] = boss[boss[p]];
      return p;
    };
    for (let i = 0; i < this.count * 3; i += 3) {
      const a = find(place[index[i]]);
      boss[find(place[index[i + 1]])] = a;
      boss[find(place[index[i + 2]])] = a;
    }
    const box = new Float32Array(places * 6);
    for (let p = 0; p < places; p++) box.fill(Infinity, p * 6, p * 6 + 3).fill(-Infinity, p * 6 + 3, p * 6 + 6);
    for (let i = 0; i < place.length; i++) {
      const b = find(place[i]) * 6;
      for (let k = 0; k < 3; k++) {
        const at = position[i * 3 + k];
        if (at < box[b + k]) box[b + k] = at;
        if (at > box[b + 3 + k]) box[b + 3 + k] = at;
      }
    }
    const known = new Set<number>();
    let left = 0;
    for (let i = 0; i < this.count * 3; i += 3) {
      const [a, b, c] = [index[i], index[i + 1], index[i + 2]];
      const [pa, pb, pc] = [place[a], place[b], place[c]];
      if (pa === pb || pb === pc || pa === pc) continue;
      const o = find(pa) * 6;
      if (Math.hypot(box[o + 3] - box[o], box[o + 4] - box[o + 1], box[o + 5] - box[o + 2]) < least) continue;
      const [low, high] = [Math.min(pa, pb, pc), Math.max(pa, pb, pc)];
      const key = (low * WIDE + (pa + pb + pc - low - high)) * WIDE + high;
      if (known.has(key)) continue;
      known.add(key);
      index[left++] = a;
      index[left++] = b;
      index[left++] = c;
    }
    this.count = left / 3;
  }

  /** Tells each place about the planes around it, and about open edges, which would otherwise shrink. */
  public async weigh(rest: () => void | Promise<void>): Promise<void> {
    const { index, place } = this;
    this.gather();
    const face = new Float64Array(3);
    for (let t = 0; t < this.count; t++) {
      if ((t & PAUSE) === PAUSE) await rest();
      const corners = [place[index[t * 3]], place[index[t * 3 + 1]], place[index[t * 3 + 2]]];
      const area = this.facing(corners[0], corners[1], corners[2], face);
      if (area === 0) continue;
      for (const p of corners) this.addPlane(p, p, face[0], face[1], face[2], area);
      for (let k = 0; k < 3; k++) {
        const [a, b] = [corners[k], corners[(k + 1) % 3]];
        if (this.shared(a, b) === 1) this.holdEdge(a, b, face);
      }
    }
  }

  /** One pass: pulls every place into a neighbor that is within `limit` (m², squared distance), if nothing next to it moved yet. */
  public async thin(limit: number, rest: () => void | Promise<void>): Promise<void> {
    const { index, place, busy, rim, to } = this;
    this.gather();
    this.findRims();
    busy.fill(0);
    for (let t = 0; t < this.count; t++) {
      if ((t & PAUSE) === PAUSE) await rest();
      for (let k = 0; k < 3; k++) {
        const p = place[index[t * 3 + k]];
        const q = place[index[t * 3 + ((k + 1) % 3)]];
        // Two triangles share this edge, and once is enough
        if ((p > q && !(rim[p] && rim[q])) || busy[p] || busy[q]) continue;
        const [there, back] = [this.cost(p, q), this.cost(q, p)];
        if (Math.min(there, back) > limit) continue;
        if (there <= back) this.pull(p, q) || (back <= limit && this.pull(q, p));
        else this.pull(q, p) || (there <= limit && this.pull(p, q));
      }
    }
    let left = 0;
    for (let i = 0; i < this.count * 3; i += 3) {
      if ((i & 8191) === 8190) await rest();
      const [a, b, c] = [this.now(index[i]), this.now(index[i + 1]), this.now(index[i + 2])];
      if (place[a] === place[b] || place[b] === place[c] || place[a] === place[c]) continue;
      index[left++] = a;
      index[left++] = b;
      index[left++] = c;
    }
    this.count = left / 3;
    to.fill(-1);
  }

  /** The point to use instead of this one, after its place was pulled into another: there, the one that faces most the same way. */
  private now(i: number): number {
    const { to, place, first, next, normal } = this;
    const there = to[place[i]];
    if (there < 0) return i;
    let best = first[there];
    if (next[best] < 0) return best;
    let most = -2;
    for (let k = best; k >= 0; k = next[k]) {
      const alike = normal[k * 3] * normal[i * 3] + normal[k * 3 + 1] * normal[i * 3 + 1] + normal[k * 3 + 2] * normal[i * 3 + 2];
      if (alike <= most) continue;
      most = alike;
      best = k;
    }
    return best;
  }

  private gather(): void {
    const { index, place, start, around, count } = this;
    start.fill(0);
    for (let i = 0; i < count * 3; i++) start[place[index[i]] + 1]++;
    for (let p = 0; p < this.places; p++) start[p + 1] += start[p];
    for (let i = count * 3 - 1; i >= 0; i--) around[--start[place[index[i]] + 1]] = (i / 3) | 0;
    // Filling moved every start one place down
    for (let p = 0; p < this.places; p++) start[p] = start[p + 1];
    start[this.places] = count * 3;
  }

  /** How many triangles have both places as corners. */
  private shared(a: number, b: number): number {
    const { index, place, start, around } = this;
    let n = 0;
    for (let k = start[a]; k < start[a + 1]; k++) {
      const i = around[k] * 3;
      if (place[index[i]] === b || place[index[i + 1]] === b || place[index[i + 2]] === b) n++;
    }
    return n;
  }

  private findRims(): void {
    const { index, place, start, around, rim, seen } = this;
    for (let p = 0; p < this.places; p++) {
      let found = 0;
      for (let k = start[p]; k < start[p + 1]; k++) for (let c = 0; c < 3; c++) seen[place[index[around[k] * 3 + c]]]++;
      for (let k = start[p]; k < start[p + 1]; k++) {
        for (let c = 0; c < 3; c++) {
          const q = place[index[around[k] * 3 + c]];
          if (q !== p && seen[q] === 1) found |= 1;
          else if (q !== p && seen[q] > 2) found |= 2;
          seen[q] = 0;
        }
      }
      rim[p] = found;
    }
  }

  /** The direction a triangle faces goes into `out`. Returns its area. */
  private facing(a: number, b: number, c: number, out: Float64Array): number {
    const { position, first } = this;
    const [i, j, k] = [first[a] * 3, first[b] * 3, first[c] * 3];
    const [x, y, z] = [position[i], position[i + 1], position[i + 2]];
    const [ux, uy, uz] = [position[j] - x, position[j + 1] - y, position[j + 2] - z];
    const [vx, vy, vz] = [position[k] - x, position[k + 1] - y, position[k + 2] - z];
    const [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const long = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (long < 1e-12) return 0;
    out[0] = nx / long;
    out[1] = ny / long;
    out[2] = nz / long;
    return long / 2;
  }

  /** Adds the plane through `through` that faces (x, y, z) to those of place p. */
  private addPlane(p: number, through: number, x: number, y: number, z: number, weight: number): void {
    const { planes, position, first } = this;
    const i = first[through] * 3;
    const d = -(x * position[i] + y * position[i + 1] + z * position[i + 2]);
    const o = p * PLANES;
    planes[o] += weight * x * x;
    planes[o + 1] += weight * y * y;
    planes[o + 2] += weight * z * z;
    planes[o + 3] += weight * x * y;
    planes[o + 4] += weight * x * z;
    planes[o + 5] += weight * y * z;
    planes[o + 6] += weight * x * d;
    planes[o + 7] += weight * y * d;
    planes[o + 8] += weight * z * d;
    planes[o + 9] += weight * d * d;
    planes[o + 10] += weight;
  }

  /** A plane that stands upright on an open edge. */
  private holdEdge(a: number, b: number, face: Float64Array): void {
    const { position, first } = this;
    const [i, j] = [first[a] * 3, first[b] * 3];
    const [ex, ey, ez] = [position[j] - position[i], position[j + 1] - position[i + 1], position[j + 2] - position[i + 2]];
    const [x, y, z] = [ey * face[2] - ez * face[1], ez * face[0] - ex * face[2], ex * face[1] - ey * face[0]];
    const long = Math.hypot(x, y, z);
    if (long === 0) return;
    for (const p of [a, b]) this.addPlane(p, a, x / long, y / long, z / long, long * long * HOLD);
  }

  /** How far off the surface would be if place p was pulled to q (m², squared distance). */
  private cost(p: number, q: number): number {
    const { rim, planes, position, first } = this;
    // An open edge only gets shorter along itself
    if (rim[p] > 1 || (rim[p] === 1 && this.shared(p, q) !== 1)) return Infinity;
    const o = p * PLANES;
    const i = first[q] * 3;
    const [x, y, z] = [position[i], position[i + 1], position[i + 2]];
    const sum =
      planes[o] * x * x + planes[o + 1] * y * y + planes[o + 2] * z * z +
      2 * (planes[o + 3] * x * y + planes[o + 4] * x * z + planes[o + 5] * y * z + planes[o + 6] * x + planes[o + 7] * y + planes[o + 8] * z) +
      planes[o + 9];
    return planes[o + 10] > 0 ? Math.abs(sum) / planes[o + 10] : 0;
  }

  /**
   * Which way the corners of the triangles face now, three numbers for each. What is left of a small rounded edge
   * belongs to a large flat panel, but still faces half around the corner, and the panel looks dented. Such
   * corners turn with the triangles around them, the large ones first of all.
   */
  public facings(): Float32Array {
    const { index, place, normal, start, around, count } = this;
    this.gather();
    const faces = new Float32Array(count * 4);
    const face = new Float64Array(3);
    for (let t = 0; t < count; t++) {
      const area = this.facing(place[index[t * 3]], place[index[t * 3 + 1]], place[index[t * 3 + 2]], face);
      let same = 0;
      for (let k = 0; k < 3; k++) for (let n = 0; n < 3; n++) same += normal[index[t * 3 + k] * 3 + n] * face[n];
      for (let n = 0; n < 3; n++) faces[t * 4 + n] = same < 0 ? -face[n] : face[n];
      faces[t * 4 + 3] = area;
    }
    const out = new Float32Array(count * 9);
    for (let i = 0; i < count * 3; i++) {
      const t = ((i / 3) | 0) * 4;
      const c = index[i] * 3;
      let [x, y, z, area] = [0, 0, 0, 0];
      for (let k = start[place[index[i]]]; k < start[place[index[i]] + 1]; k++) {
        const u = around[k] * 4;
        if (faces[t] * faces[u] + faces[t + 1] * faces[u + 1] + faces[t + 2] * faces[u + 2] < CREASE) continue;
        x += faces[u] * faces[u + 3];
        y += faces[u + 1] * faces[u + 3];
        z += faces[u + 2] * faces[u + 3];
        area += faces[u + 3];
      }
      const long = Math.hypot(x, y, z);
      const away = long > 0 ? 1 - (x * normal[c] + y * normal[c + 1] + z * normal[c + 2]) / long : 0;
      const dented = away > DENT + BEND * (1 - long / area);
      out[i * 3] = dented ? x / long : normal[c];
      out[i * 3 + 1] = dented ? y / long : normal[c + 1];
      out[i * 3 + 2] = dented ? z / long : normal[c + 2];
    }
    return out;
  }

  private readonly was = new Float64Array(3);
  private readonly is = new Float64Array(3);

  /** Pulls place p into its neighbor q, unless that would turn a triangle over. */
  private pull(p: number, q: number): boolean {
    const { index, place, start, around, busy, to, planes, was, is } = this;
    for (let k = start[p]; k < start[p + 1]; k++) {
      const i = around[k] * 3;
      const [a, b, c] = [place[index[i]], place[index[i + 1]], place[index[i + 2]]];
      if (a === q || b === q || c === q) continue;
      if (this.facing(a, b, c, was) === 0) continue;
      if (this.facing(a === p ? q : a, b === p ? q : b, c === p ? q : c, is) === 0) return false;
      if (was[0] * is[0] + was[1] * is[1] + was[2] * is[2] < TILT) return false;
    }
    to[p] = q;
    for (let n = 0; n < PLANES; n++) planes[q * PLANES + n] += planes[p * PLANES + n];
    for (let k = start[p]; k < start[p + 1]; k++) for (let c = 0; c < 3; c++) busy[place[index[around[k] * 3 + c]]] = 1;
    return true;
  }
}
