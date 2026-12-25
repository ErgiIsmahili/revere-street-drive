/**
 * Turns the outline of a school into walls, windows and roofs, as plain lists of triangles.
 *
 * A school is a set of volumes standing in its own (u, v) frame, y = 0 being the ground floor. Walls are only drawn
 * where they can be seen: where two volumes touch, the taller one shows above the roof of the lower one. Windows are
 * real openings, set back into the wall, and all schools share the same few materials and textures.
 */

export type Pt = [number, number];
type V3 = [number, number, number];

/** One draw call each: plain color, brick, ribbed or jointed panels, windows, lettering. */
export type Slot = 'flat' | 'brick' | 'panel' | 'glass' | 'art';
export const SLOTS: Slot[] = ['flat', 'brick', 'panel', 'glass', 'art'];

export interface Paint {
  slot: 'flat' | 'brick' | 'panel';
  rgb: V3;
  /** Meters of wall covered by one repeat of the texture. */
  tile: number;
}

const linear = (hex: number): V3 =>
  [16, 8, 0].map((s) => {
    const c = ((hex >> s) & 255) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  }) as V3;

export const flat = (hex: number): Paint => ({ slot: 'flat', rgb: linear(hex), tile: 1 });
export const brick = (hex: number, tile = 2.4): Paint => ({ slot: 'brick', rgb: linear(hex), tile });
export const panel = (hex: number, tile = 1.2): Paint => ({ slot: 'panel', rgb: linear(hex), tile });

/** A wall seen from outside: `a` is its left end, `r` points right, `n` points out. */
export interface Face {
  a: Pt;
  r: Pt;
  n: Pt;
  len: number;
}

/** A wall facing (nu, nv), with its left end at (u, v). */
export function faceAt(u: number, v: number, nu: number, nv: number, len = 1): Face {
  const l = Math.hypot(nu, nv);
  const n: Pt = [nu / l, nv / l];
  return { a: [u, v], r: [n[1], -n[0]], n, len };
}

/** The same wall, starting `x` meters further right and `z` meters further out. */
export const shift = (f: Face, x: number, z = 0): Face => ({ ...f, a: [f.a[0] + f.r[0] * x + f.n[0] * z, f.a[1] + f.r[1] * x + f.n[1] * z] });

export interface Opening {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Row of the window atlas. */
  kind: number;
  /** Panes across and up. */
  nx: number;
  ny?: number;
  inset?: number;
  trim: Paint;
  sill?: Paint;
  head?: Paint;
  /** Colored panels filling the top and bottom of the opening; the colors take turns. */
  over?: { h: number; paint: Paint[] };
  under?: { h: number; paint: Paint[] };
  /** Leaves out the sides, for glass that runs around a curve. */
  open?: boolean;
}

/** Windows of one floor, in equal groups along the wall. */
export interface Windows extends Omit<Opening, 'x0' | 'x1' | 'nx'> {
  /** Width of one pane. */
  w: number;
  /** Panes in a group. Without it one ribbon fills the wall. */
  n?: number;
  gap?: number;
  /** Solid wall kept at both ends. */
  margin?: number;
  /** One group around every pier except the ones at the corners. */
  atPiers?: boolean;
}

export interface Row {
  y0: number;
  y1: number;
  wall: Paint;
  win?: Windows;
}

export interface Style {
  rows: Row[];
  /** Courses that stand out from the wall. */
  bands?: { y0: number; y1: number; out: number; paint: Paint }[];
  piers?: { every: number; w: number; out: number; y0: number; y1: number; paint: Paint };
}

export interface Volume {
  /** Corners, clockwise from above. */
  ring: Pt[];
  top: number;
  style: Style | ((edge: number) => Style);
  roof: Paint;
  /** Bottom of a volume that hangs over the ground. */
  from?: number;
  /** How far the roof lies below the top of the walls. */
  par?: number;
  coping?: Paint;
  /** Sloped metal edge around the roof. */
  cap?: { rise: number; out: number; back: number; paint: Paint; skip?: number[] };
  /** Openings of their own, and stretches kept free of ordinary windows, per edge. */
  own?: Record<number, Opening[]>;
  keep?: Record<number, [number, number][]>;
}

export interface ArtRect {
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  /** Width over height. */
  aspect: number;
}

class Buf {
  pos: number[] = [];
  nor: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
}

const WHITE: V3 = [1, 1, 1];
export const GLASS_ROWS = 9;
const GLASS_KINDS = 4;
const DEEP = -99;

const inside = (p: Pt, ring: Pt[]): boolean => {
  let r = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [a, b] = [ring[i], ring[j]];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]) r = !r;
  }
  return r;
};

export class Shell {
  readonly bufs: Record<Slot, Buf> = { flat: new Buf(), brick: new Buf(), panel: new Buf(), glass: new Buf(), art: new Buf() };
  readonly solids: Pt[][] = [];
  private readonly volumes: Volume[] = [];

  /**
   * @param ground height of the land above the ground floor at a local spot
   * @param free whether a spot is at least so far from any curb
   */
  constructor(
    readonly ground: (u: number, v: number) => number,
    readonly free: (u: number, v: number, need: number) => boolean,
    private readonly artRects: Record<string, ArtRect>
  ) {}

  // ------------------------------------------------------------ triangles

  private vert(b: Buf, p: V3, n: V3, u: number, v: number, c: V3): void {
    b.pos.push(p[0], p[1], p[2]);
    b.nor.push(n[0], n[1], n[2]);
    b.uv.push(u, v);
    b.col.push(c[0], c[1], c[2]);
  }

  /** Four corners, counterclockwise as seen from the front. A triangle when the last two are the same. */
  quad(slot: Slot, p: [V3, V3, V3, V3], uv: number[], c: V3): void {
    const three = p[2] === p[3];
    const [a, b, d] = [p[0], p[1], p[3]];
    const [ex, ey, ez] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const [fx, fy, fz] = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    const n: V3 = [ey * fz - ez * fy, ez * fx - ex * fz, ex * fy - ey * fx];
    const l = Math.hypot(n[0], n[1], n[2]);
    if (l < 1e-6) return;
    n[0] /= l;
    n[1] /= l;
    n[2] /= l;
    const buf = this.bufs[slot];
    const k = buf.pos.length / 3;
    for (let i = 0; i < (three ? 3 : 4); i++) this.vert(buf, p[i], n, uv[i * 2], uv[i * 2 + 1], c);
    buf.idx.push(k, k + 1, k + 2);
    if (!three) buf.idx.push(k, k + 2, k + 3);
  }

  private at(f: Face, x: number, y: number, z: number): V3 {
    return [f.a[0] + f.r[0] * x + f.n[0] * z, y, f.a[1] + f.r[1] * x + f.n[1] * z];
  }

  /** Four corners given as (x, y, z) in front of a wall. */
  sheet(f: Face, paint: Paint, p: [V3, V3, V3, V3], size?: [number, number]): void {
    const [w, h] = size ?? [
      Math.hypot(p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]),
      Math.hypot(p[3][0] - p[0][0], p[3][1] - p[0][1], p[3][2] - p[0][2]),
    ];
    const [a, b] = [w / paint.tile, h / paint.tile];
    this.quad(paint.slot, p.map((q) => this.at(f, q[0], q[1], q[2])) as [V3, V3, V3, V3], [0, 0, a, 0, a, b, 0, b], paint.rgb);
  }

  /** Flat piece of wall, `z` meters out. Courses run on from one piece to the next. */
  wall(f: Face, paint: Paint, x0: number, x1: number, y0: number, y1: number, z = 0): void {
    if (x1 - x0 < 0.01 || y1 - y0 < 0.01) return;
    const t = paint.tile;
    this.quad(
      paint.slot,
      [this.at(f, x0, y0, z), this.at(f, x1, y0, z), this.at(f, x1, y1, z), this.at(f, x0, y1, z)],
      [x0 / t, y0 / t, x1 / t, y0 / t, x1 / t, y1 / t, x0 / t, y1 / t],
      paint.rgb
    );
  }

  /** Flat piece of wall with any convex outline, its (x, y) corners counterclockwise. Courses run on from the wall around it. */
  patch(f: Face, paint: Paint, pts: Pt[], z = 0): void {
    const t = paint.tile;
    for (let i = 1; i + 1 < pts.length; i++) {
      const [a, b, c] = [pts[0], pts[i], pts[i + 1]];
      const q = [a, b, c, c].map(([x, y]) => this.at(f, x, y, z)) as [V3, V3, V3, V3];
      this.quad(paint.slot, q, [a, b, c, c].flatMap(([x, y]) => [x / t, y / t]), paint.rgb);
    }
  }

  /** One side of a roof: any flat convex outline of local (u, y, v) corners, counterclockwise from outside, the first two along the eaves. */
  pitch(paint: Paint, pts: V3[]): void {
    const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const e = sub(pts[1], pts[0]);
    const long = Math.hypot(e[0], e[1], e[2]);
    const uv = pts.map((p): Pt => {
      const d = sub(p, pts[0]);
      const x = dot(d, e) / long;
      return [x / paint.tile, Math.sqrt(Math.max(0, dot(d, d) - x * x)) / paint.tile];
    });
    for (let i = 1; i + 1 < pts.length; i++) this.quad(paint.slot, [pts[0], pts[i], pts[i + 1], pts[i + 1]], [uv[0], uv[i], uv[i + 1], uv[i + 1]].flat(), paint.rgb);
  }

  /** Box in front of a wall, from z0 to z1 out. The back is left open. */
  block(f: Face, paint: Paint, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, back = false): void {
    if (x1 - x0 < 0.005 || y1 - y0 < 0.005) return;
    this.wall(f, paint, x0, x1, y0, y1, z1);
    this.sheet(f, paint, [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]]);
    this.sheet(f, paint, [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]]);
    this.sheet(f, paint, [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]]);
    this.sheet(f, paint, [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]]);
    if (back) this.sheet(f, paint, [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]]);
  }

  /** Free-standing box, `turn` radians around its middle. */
  box(paint: Paint, u: number, v: number, w: number, d: number, y0: number, y1: number, turn = 0): void {
    const f = faceAt(u, v, Math.sin(turn), Math.cos(turn));
    this.block(f, paint, -w / 2, w / 2, y0, y1, -d / 2, d / 2, true);
  }

  /** Round post, or a cone when the radii differ. */
  post(paint: Paint, u: number, v: number, y0: number, y1: number, r: number, sides = 6, r1 = r): void {
    const ring = (k: number, y: number, q: number): V3 => {
      const a = (k / sides) * Math.PI * 2;
      return [u + Math.cos(a) * q, y, v + Math.sin(a) * q];
    };
    for (let i = 0; i < sides; i++) {
      this.quad(paint.slot, [ring(i + 1, y0, r), ring(i, y0, r), ring(i, y1, r1), ring(i + 1, y1, r1)], [0, 0, 1, 0, 1, 1, 0, 1], paint.rgb);
      const mid: V3 = [u, y1, v];
      if (r1 > 0.12) this.quad(paint.slot, [ring(i + 1, y1, r1), ring(i, y1, r1), mid, mid], [0, 0, 1, 0, 1, 1, 0, 1], paint.rgb);
    }
  }

  /** Lettering or a picture from the shared sheet, `x` and `y` being its middle. */
  art(f: Face, key: string, x: number, y: number, h: number, z = 0.04, w?: number): void {
    const r = this.artRects[key];
    if (!r) return;
    const hw = (w ?? h * r.aspect) / 2;
    const p: [V3, V3, V3, V3] = [this.at(f, x - hw, y - h / 2, z), this.at(f, x + hw, y - h / 2, z), this.at(f, x + hw, y + h / 2, z), this.at(f, x - hw, y + h / 2, z)];
    this.quad('art', p, [r.u0, r.v0, r.u1, r.v0, r.u1, r.v1, r.u0, r.v1], WHITE);
  }

  /** Level or tilted surface over an outline. `y` may depend on the spot. */
  slab(ring: Pt[], paint: Paint, y: number | ((p: Pt) => number), down = false): void {
    const h = typeof y === 'number' ? () => y : y;
    const idx = ring.map((_, i) => i);
    const cross = (a: Pt, b: Pt, c: Pt): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const tri = (a: Pt, b: Pt, c: Pt): void => {
      const q = (down ? [a, b, c] : [a, c, b]).map((p): V3 => [p[0], h(p), p[1]]);
      const t = paint.tile;
      this.quad(paint.slot, [q[0], q[1], q[2], q[2]], q.concat([q[2]]).flatMap((p) => [p[0] / t, -p[2] / t]), paint.rgb);
    };
    for (let guard = 0; idx.length > 3 && guard < 400; guard++) {
      let cut = -1;
      for (let i = 0; i < idx.length; i++) {
        const [a, b, c] = [ring[idx[(i + idx.length - 1) % idx.length]], ring[idx[i]], ring[idx[(i + 1) % idx.length]]];
        const k = cross(a, b, c);
        if (k < -1e-9) continue;
        if (k > 1e-9 && idx.some((j) => {
          const p = ring[j];
          return p !== a && p !== b && p !== c && cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;
        })) continue;
        if (k > 1e-9) tri(a, b, c);
        cut = i;
        break;
      }
      if (cut < 0) return;
      idx.splice(cut, 1);
    }
    if (idx.length === 3) tri(ring[idx[0]], ring[idx[1]], ring[idx[2]]);
  }

  /** Four corners given as local (u, y, v), such as one side of a roof. */
  slope(paint: Paint, p: [V3, V3, V3, V3]): void {
    const d = (a: V3, b: V3): number => Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) / paint.tile;
    const [w, h] = [Math.max(d(p[0], p[1]), d(p[3], p[2])), d(p[1], p[2])];
    this.quad(paint.slot, p, [0, 0, w, 0, w, h, 0, h], paint.rgb);
  }

  /** Flat roof plate or canopy, `y` being its underside. */
  plate(ring: Pt[], paint: Paint, y: number | ((p: Pt) => number), thick: number): void {
    const h = typeof y === 'number' ? () => y : y;
    this.slab(ring, paint, (p) => h(p) + thick);
    this.slab(ring, paint, h, true);
    for (let i = 0; i < ring.length; i++) {
      const f = this.edge(ring, i);
      const [a, b] = [h(ring[(i + 1) % ring.length]), h(ring[i])];
      this.sheet(f, paint, [[0, a, 0], [f.len, b, 0], [f.len, b + thick, 0], [0, a + thick, 0]]);
    }
  }

  // ------------------------------------------------------------ volumes

  add(...v: Volume[]): void {
    this.volumes.push(...v);
  }

  /** Edge `i` of an outline, from corner i to i + 1. */
  edge(ring: Pt[], i: number): Face {
    const [p, q] = [ring[i], ring[(i + 1) % ring.length]];
    const len = Math.hypot(p[0] - q[0], p[1] - q[1]);
    const r: Pt = [(p[0] - q[0]) / len, (p[1] - q[1]) / len];
    return { a: q, r, n: [-r[1], r[0]], len };
  }

  private coverAt(self: Volume, p: Pt): number {
    let top = -Infinity;
    for (const v of this.volumes) if (v !== self && v.from === undefined && v.top > top && inside(p, v.ring)) top = v.top;
    return top;
  }

  /** Draws every volume added so far. */
  build(): void {
    for (const v of this.volumes) {
      const roofY = v.top - (v.par ?? 0.45);
      this.slab(v.ring, v.roof, roofY);
      if (v.from !== undefined) this.slab(v.ring, v.coping ?? v.roof, v.from, true);
      const n = v.ring.length;
      for (let i = 0; i < n; i++) {
        const f = this.edge(v.ring, i);
        if (f.len < 0.05) continue;
        const style = typeof v.style === 'function' ? v.style(i) : v.style;
        // Stretches of the wall with the same neighbor in front of them
        const cover = (x: number): number => this.coverAt(v, [f.a[0] + f.r[0] * x + f.n[0] * 0.25, f.a[1] + f.r[1] * x + f.n[1] * 0.25]);
        const steps = Math.max(2, Math.ceil(f.len / 0.6));
        let from = 0;
        let now = cover(Math.min(0.05, f.len / 2));
        let last = 0;
        for (let k = 1; k <= steps; k++) {
          const x = k === steps ? f.len - Math.min(0.05, f.len / 2) : (f.len * k) / steps;
          const c = cover(x);
          if (c !== now) {
            let [lo, hi] = [last, x];
            for (let t = 0; t < 7; t++) {
              const mid = (lo + hi) / 2;
              if (cover(mid) === now) lo = mid;
              else hi = mid;
            }
            this.stretch(v, i, f, style, from, hi, now, roofY);
            [from, now] = [hi, c];
          }
          last = x;
        }
        this.stretch(v, i, f, style, from, f.len, now, roofY);
      }
    }
    this.volumes.length = 0;
  }

  /** How much further a line one meter in front of the wall runs past an end: 1 at a square outer corner, -1 at an inner one. */
  private miter(v: Volume, edge: number, f: Face, end: 'left' | 'right'): number {
    const ring = v.ring;
    const n = ring.length;
    const corner = end === 'left' ? edge + 1 : edge;
    // No corner at all where a volume of the same height carries the wall on
    const x = end === 'left' ? -0.25 : f.len + 0.25;
    if (this.coverAt(v, [f.a[0] + f.r[0] * x - f.n[0] * 0.25, f.a[1] + f.r[1] * x - f.n[1] * 0.25]) >= v.top - 0.05) return 0;
    const [a, b, c] = [ring[(corner + n - 1) % n], ring[corner % n], ring[(corner + 1) % n]];
    const [px, pz, qx, qz] = [b[0] - a[0], b[1] - a[1], c[0] - b[0], c[1] - b[1]];
    return Math.max(-1, Math.min(1, Math.tan(Math.atan2(px * qz - pz * qx, px * qx + pz * qz) / 2)));
  }

  private stretch(v: Volume, edge: number, f: Face, style: Style, x0: number, x1: number, cover: number, roofY: number): void {
    if (x1 - x0 < 0.05 || cover >= v.top - 0.05) return;
    const inFront = cover > -Infinity;
    let bottom = v.from ?? 0;
    if (inFront) bottom = Math.max(bottom, cover - 1.2);
    else if (v.from === undefined) {
      for (let k = 0; k <= 6; k++) {
        const x = x0 + ((x1 - x0) * k) / 6;
        bottom = Math.min(bottom, this.ground(f.a[0] + f.r[0] * x, f.a[1] + f.r[1] * x));
      }
      bottom -= 0.7;
    }

    // Openings of this stretch
    const holes: Opening[] = (v.own?.[edge] ?? []).filter((o) => o.x0 >= x0 - 0.01 && o.x1 <= x1 + 0.01);
    const taken: [number, number][] = [...holes.map((o): [number, number] => [o.x0 - 0.5, o.x1 + 0.5]), ...(v.keep?.[edge] ?? [])];
    for (const row of style.rows) {
      const w = row.win;
      if (!w || w.y0 < bottom + 0.1 || w.y1 > v.top || (inFront && w.y0 < cover + 0.1)) continue;
      const margin = w.margin ?? 0.8;
      if (!w.n) {
        // A ribbon runs along everything that is not kept free
        let x = x0 + margin;
        const stops = taken.filter(([p, q]) => q > x0 && p < x1).sort((p, q) => p[0] - q[0]);
        for (const [p, q] of [...stops, [x1 - margin, x1] as [number, number]]) {
          if (p - x > w.w * 0.8 || (p - x > 0.4 && stops.length === 0)) holes.push({ ...w, x0: x, x1: p, nx: Math.max(1, Math.round((p - x) / w.w)) });
          x = Math.max(x, q);
        }
        continue;
      }
      const room = x1 - x0 - margin * 2;
      const gap = w.gap ?? 1.2;
      const wide = w.n * w.w;
      const bays = w.atPiers && style.piers ? Math.round((x1 - x0) / style.piers.every) : 0;
      const count = bays ? bays - 1 : Math.floor((room + gap) / (wide + gap));
      if (count < 1 || wide < 0.4) continue;
      // Spread evenly, so the last window is as far from the corner as the first
      const pitch = bays ? (x1 - x0) / bays : wide + (count > 1 ? (room - count * wide) / count : 0);
      const start = bays ? x0 + pitch - wide / 2 : x0 + margin + (room - (count - 1) * pitch - wide) / 2;
      for (let k = 0; k < count; k++) {
        const a = start + k * pitch;
        const b = a + wide;
        if (taken.some(([p, q]) => a < q && b > p)) continue;
        if (!inFront && v.from === undefined) {
          const mid = (a + b) / 2;
          if (this.ground(f.a[0] + f.r[0] * mid, f.a[1] + f.r[1] * mid) > w.y0 - 0.1) continue;
        }
        holes.push({ ...w, x0: a, x1: b, nx: w.n });
      }
    }

    // Wall around the openings
    for (const row of style.rows) {
      const lo = Math.max(row.y0 === DEEP ? bottom : row.y0, bottom);
      const hi = Math.min(row.y1, v.top);
      if (hi - lo < 0.01) continue;
      const cuts = holes.filter((o) => o.y0 < hi && o.y1 > lo);
      const ys = [lo, hi, ...cuts.flatMap((o) => [o.y0, o.y1])].filter((y) => y >= lo && y <= hi).sort((a, b) => a - b);
      for (let k = 0; k + 1 < ys.length; k++) {
        const [a, b] = [ys[k], ys[k + 1]];
        if (b - a < 0.01) continue;
        const here = cuts.filter((o) => o.y0 < b - 0.005 && o.y1 > a + 0.005).sort((p, q) => p.x0 - q.x0);
        let x = x0;
        for (const o of here) {
          this.wall(f, row.wall, x, o.x0, a, b);
          x = Math.max(x, o.x1);
        }
        this.wall(f, row.wall, x, x1, a, b);
      }
    }
    for (const o of holes) this.opening(f, o);

    for (const b of style.bands ?? []) if (b.y0 >= bottom && b.y1 <= v.top + 0.01) this.course(v, edge, f, x0, x1, b.y0, b.y1, b.out, b.paint, cover);
    const p = style.piers;
    if (p && x1 - x0 > p.every * 0.8) {
      const n = Math.round((x1 - x0) / p.every);
      const y0 = p.y0 === DEEP ? bottom : p.y0;
      for (let k = 0; k <= n && y0 >= bottom; k++) {
        const x = Math.max(x0 + p.w / 2, Math.min(x1 - p.w / 2, x0 + ((x1 - x0) * k) / n));
        if (v.own?.[edge]?.some((o) => x > o.x0 - p.w && x < o.x1 + p.w)) continue;
        this.block(f, p.paint, x - p.w / 2, x + p.w / 2, y0, p.y1, 0, p.out);
      }
    }

    // Edge of the roof
    const leftOut = x0 < 0.01 ? this.miter(v, edge, f, 'left') : 0;
    const rightOut = x1 > f.len - 0.01 ? this.miter(v, edge, f, 'right') : 0;
    if (v.cap && !v.cap.skip?.includes(edge)) {
      const { rise, out, back, paint } = v.cap;
      const [y, t] = [v.top, v.top + rise];
      const [a0, b0] = [x0 - leftOut * out, x1 + rightOut * out];
      const [a1, b1] = [x0 + leftOut * back, x1 - rightOut * back];
      this.sheet(f, paint, [[a0, y - 0.35, out], [b0, y - 0.35, out], [b0, y, out], [a0, y, out]]);
      this.sheet(f, paint, [[a0, y, out], [b0, y, out], [b1, t, -back], [a1, t, -back]]);
      this.sheet(f, paint, [[x0, y - 0.35, 0], [x1, y - 0.35, 0], [b0, y - 0.35, out], [a0, y - 0.35, out]]);
      this.sheet(f, paint, [[b1, roofY, -back], [a1, roofY, -back], [a1, t, -back], [b1, t, -back]]);
    } else if (v.coping) {
      const e = 0.09;
      const deep = 0.32;
      const [a, b] = [x0 - leftOut * e, x1 + rightOut * e];
      const [p, q] = [x0 + leftOut * deep, x1 - rightOut * deep];
      const y = v.top;
      this.wall(f, v.coping, a, b, y - 0.12, y + 0.1, e);
      this.sheet(f, v.coping, [[a, y + 0.1, e], [b, y + 0.1, e], [q, y + 0.1, -deep], [p, y + 0.1, -deep]]);
      this.sheet(f, v.coping, [[q, roofY, -deep], [p, roofY, -deep], [p, y + 0.1, -deep], [q, y + 0.1, -deep]]);
      this.sheet(f, v.coping, [[x0, y - 0.12, 0], [x1, y - 0.12, 0], [b, y - 0.12, e], [a, y - 0.12, e]]);
    }
  }

  /** Course standing out from a wall, meeting its neighbors at the corners. */
  private course(v: Volume, edge: number, f: Face, x0: number, x1: number, y0: number, y1: number, out: number, paint: Paint, cover: number): void {
    if (y0 < cover) return;
    const a = x0 < 0.01 ? x0 - out * this.miter(v, edge, f, 'left') : x0;
    const b = x1 > f.len - 0.01 ? x1 + out * this.miter(v, edge, f, 'right') : x1;
    this.wall(f, paint, a, b, y0, y1, out);
    if (out > 0.2) {
      this.sheet(f, paint, [[x0, y0, 0], [a, y0, out], [a, y1, out], [x0, y1, 0]]);
      this.sheet(f, paint, [[b, y0, out], [x1, y0, 0], [x1, y1, 0], [b, y1, out]]);
    }
    this.sheet(f, paint, [[a, y1, out], [b, y1, out], [x1, y1, 0], [x0, y1, 0]]);
    this.sheet(f, paint, [[x0, y0, 0], [x1, y0, 0], [b, y0, out], [a, y0, out]]);
  }

  /** Window or door set back into the wall. */
  opening(f: Face, o: Opening): void {
    const d = o.inset ?? 0.18;
    const { x0, x1 } = o;
    const under = o.under ? (o.y1 - o.y0) * o.under.h : 0;
    const over = o.over ? (o.y1 - o.y0) * o.over.h : 0;
    const [y0, y1] = [o.y0 + under, o.y1 - over];
    const w = (x1 - x0) / o.nx;
    const ny = o.ny ?? 1;
    const h = (y1 - y0) / ny;
    const row = 1 - (o.kind + 1) / GLASS_ROWS;
    for (let i = 0; i < o.nx; i++) {
      const a = x0 + i * w;
      if (o.under) this.wall(f, o.under.paint[i % o.under.paint.length], a, a + w, o.y0, y0, -d);
      if (o.over) this.wall(f, o.over.paint[i % o.over.paint.length], a, a + w, y1, o.y1, -d);
      for (let j = 0; j < ny; j++) {
        // Which blinds are down and which rooms are lit follows from the place, so it never changes
        const spot = Math.sin((f.a[0] + a) * 12.9898 + (f.a[1] + j * 3.7 + y0) * 78.233) * 43758.5453;
        const pick = Math.floor((spot - Math.floor(spot)) * GLASS_KINDS);
        const [u0, u1] = [pick / GLASS_KINDS, (pick + 1) / GLASS_KINDS];
        const b = y0 + j * h;
        const [l, r] = [o.open && i === 0 ? a - d * 0.2 : a, o.open && i === o.nx - 1 ? a + w + d * 0.2 : a + w];
        this.quad(
          'glass',
          [this.at(f, l, b, -d), this.at(f, r, b, -d), this.at(f, r, b + h, -d), this.at(f, l, b + h, -d)],
          [u0, row, u1, row, u1, row + 1 / GLASS_ROWS, u0, row + 1 / GLASS_ROWS],
          WHITE
        );
      }
    }
    if (!o.open) {
      this.sheet(f, o.trim, [[x0, o.y0, 0], [x0, o.y0, -d], [x0, o.y1, -d], [x0, o.y1, 0]]);
      this.sheet(f, o.trim, [[x1, o.y0, -d], [x1, o.y0, 0], [x1, o.y1, 0], [x1, o.y1, -d]]);
    }
    this.sheet(f, o.trim, [[x0, o.y1, -d], [x1, o.y1, -d], [x1, o.y1, 0], [x0, o.y1, 0]]);
    if (o.sill) this.block(f, o.sill, x0 - 0.08, x1 + 0.08, o.y0 - 0.14, o.y0, -d, 0.08);
    else this.sheet(f, o.trim, [[x0, o.y0, 0], [x1, o.y0, 0], [x1, o.y0, -d], [x0, o.y0, -d]]);
    if (o.head) this.wall(f, o.head, x0 - 0.12, x1 + 0.12, o.y1, o.y1 + 0.22, 0.03);
  }

  // ------------------------------------------------------------ things around the building

  /** Landing in front of a door with steps down to the ground, `x0` to `x1` wide and `deep` meters out. */
  steps(f: Face, paint: Paint, x0: number, x1: number, deep: number, rail?: Paint): void {
    const mid = (x0 + x1) / 2;
    const g = this.groundAt(f, mid, deep + 0.5);
    this.block(f, paint, x0, x1, Math.min(g, 0) - 0.8, 0.02, 0, deep);
    const n = Math.min(9, Math.ceil((0.02 - g) / 0.17) - 1);
    for (let k = 1; k <= n; k++) this.block(f, paint, x0, x1, g - 0.8, 0.02 - k * 0.17, deep + (k - 1) * 0.32, deep + k * 0.32);
    if (!rail || n < 2) return;
    for (const x of [x0 + 0.08, x1 - 0.08]) {
      this.rail(f, rail, [x, 0.02, 0.2], [x, 0.02, deep]);
      this.rail(f, rail, [x, 0.02, deep], [x, 0.02 - n * 0.17, deep + n * 0.32]);
    }
  }

  groundAt(f: Face, x: number, z: number): number {
    return this.ground(f.a[0] + f.r[0] * x + f.n[0] * z, f.a[1] + f.r[1] * x + f.n[1] * z);
  }

  /** Tilted or folded sheet of roof in front of a wall, `y` being its underside at the four corners. */
  deck(f: Face, paint: Paint, x0: number, x1: number, z0: number, z1: number, y: (x: number, z: number) => number, thick: number): void {
    const p = (x: number, z: number, up: number): V3 => [x, y(x, z) + up, z];
    const t = thick;
    this.sheet(f, paint, [p(x0, z1, t), p(x1, z1, t), p(x1, z0, t), p(x0, z0, t)]);
    this.sheet(f, paint, [p(x0, z0, 0), p(x1, z0, 0), p(x1, z1, 0), p(x0, z1, 0)]);
    this.sheet(f, paint, [p(x0, z1, 0), p(x1, z1, 0), p(x1, z1, t), p(x0, z1, t)]);
    this.sheet(f, paint, [p(x1, z0, 0), p(x0, z0, 0), p(x0, z0, t), p(x1, z0, t)]);
    this.sheet(f, paint, [p(x0, z0, 0), p(x0, z1, 0), p(x0, z1, t), p(x0, z0, t)]);
    this.sheet(f, paint, [p(x1, z1, 0), p(x1, z0, 0), p(x1, z0, t), p(x1, z1, t)]);
  }

  /** Pipe rail between two spots (x, y, z) in front of a wall. */
  rail(f: Face, paint: Paint, a: V3, b: V3): void {
    const len = Math.hypot(b[0] - a[0], b[2] - a[2]);
    const n = Math.max(1, Math.round(len / 1.8));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      const [x, y, z] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
      const p = this.at(f, x, y, z);
      this.post(paint, p[0], p[2], y, y + 0.95, 0.03, 4);
    }
    for (const y of [0.5, 0.95]) {
      const flatWay = Math.abs(b[0] - a[0]) > Math.abs(b[2] - a[2]);
      const [ox, oz] = flatWay ? [0, 0.03] : [0.03, 0];
      const top: [V3, V3, V3, V3] = [[a[0] - ox, a[1] + y, a[2] + oz], [a[0] + ox, a[1] + y, a[2] - oz], [b[0] + ox, b[1] + y, b[2] - oz], [b[0] - ox, b[1] + y, b[2] + oz]];
      this.sheet(f, paint, top);
      this.sheet(f, paint, [top[3], top[2], top[1], top[0]]);
      const side: [V3, V3, V3, V3] = [[a[0], a[1] + y - 0.03, a[2]], [b[0], b[1] + y - 0.03, b[2]], [b[0], b[1] + y + 0.03, b[2]], [a[0], a[1] + y + 0.03, a[2]]];
      this.sheet(f, paint, side);
      this.sheet(f, paint, [side[1], side[0], side[3], side[2]]);
    }
  }

  /** Flagpole with the flag, skipped where it would stand in a street. */
  flagpole(u: number, v: number, h: number, pole: Paint, turn = 0): void {
    if (!this.free(u, v, 1)) return;
    const g = this.ground(u, v);
    this.post(pole, u, v, g - 0.3, g + h, 0.08, 6, 0.045);
    this.post(flat(0xc9a227), u, v, g + h, g + h + 0.2, 0.09, 6, 0.02);
    this.art(faceAt(u, v, Math.sin(turn), Math.cos(turn)), 'flag', 1.1, g + h - 0.8, 1.2, 0);
  }

  /** Machine on a roof: a gray box with a dark grille. */
  unit(u: number, v: number, w: number, d: number, y: number, h: number, paint: Paint): void {
    this.box(paint, u, v, w, d, y - 0.1, y + h);
    this.box(flat(0x4a4f53), u, v, w * 0.7, d * 0.6, y + h, y + h + 0.12);
  }

  /** Low wall or sign to bump into. */
  solid(u: number, v: number, w: number, d: number, turn = 0): void {
    const f = faceAt(u, v, Math.sin(turn), Math.cos(turn));
    this.solids.push([[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]].map(([x, z]): Pt => [f.a[0] + f.r[0] * x + f.n[0] * z, f.a[1] + f.r[1] * x + f.n[1] * z]));
  }

  get triangles(): number {
    return SLOTS.reduce((t, s) => t + this.bufs[s].idx.length / 3, 0);
  }
}

/** Bottom of the lowest wall row: however deep the ground falls away. */
export const TO_GROUND = DEEP;

/** Points on a curve that rounds the corner `b`, from `a` to `c`. */
export function round(a: Pt, b: Pt, c: Pt, n: number): Pt[] {
  return Array.from({ length: n + 1 }, (_, i): Pt => {
    const t = i / n;
    const [p, q, r] = [(1 - t) * (1 - t), 2 * t * (1 - t), t * t];
    return [a[0] * p + b[0] * q + c[0] * r, a[1] * p + b[1] * q + c[1] * r];
  });
}
