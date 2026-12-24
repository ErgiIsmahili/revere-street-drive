/**
 * Play equipment in real sizes: play structures, swings, slides, climbers, riders, benches and tables.
 *
 * Everything is written straight into lists of corners with a color each, so a whole playground is one shape and
 * nothing here needs three.js. Surfaces are drawn from both sides, so the order of corners does not matter.
 */

export type V3 = [number, number, number];
type P2 = [number, number];

/** A color picked the usual way, in the linear light the renderer adds up. */
export function linear(hex: string): V3 {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.pow((v / 255 + 0.055) / 1.055, 2.4)) as V3;
}

const add = (a: V3, b: V3, f = 1): V3 => [a[0] + b[0] * f, a[1] + b[1] * f, a[2] + b[2] * f];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const steps = (n: number): number[] => Array.from({ length: n + 1 }, (_, i) => i / n);

/** A solid part of a piece as seen from above, in the piece's own frame: middle and half sizes. */
export type Solid = [x: number, z: number, halfX: number, halfZ: number];

export class Kit {
  readonly positions: number[] = [];
  readonly normals: number[] = [];
  readonly colors: number[] = [];
  readonly indices: number[] = [];
  /** For moving parts: the point they turn about (3) and how they move (4), see `swing` in playgrounds.ts. */
  readonly motions: number[] = [];

  private at: V3 = [0, 0, 0];
  private cos = 1;
  private sin = 0;
  private flip = 1;
  private rgb: V3 = [1, 1, 1];
  private motion: number[] | null = null;

  /** Puts what follows at a spot. A turn of 0 keeps x east and z south; `mirror` swaps left and right. */
  stand(x: number, y: number, z: number, turn = 0, mirror = false): this {
    this.at = [x, y, z];
    this.cos = Math.cos(turn);
    this.sin = Math.sin(turn);
    this.flip = mirror ? -1 : 1;
    return this;
  }

  paint(hex: string, light = 1): this {
    const c = linear(hex);
    this.rgb = [c[0] * light, c[1] * light, c[2] * light];
    return this;
  }

  /** Makes what follows move. Swings: sway of `amount` radians along the piece's z. Below zero: turns on the spot. */
  moving(pivot: V3 | null, amount = 0, phase = 0): this {
    if (!pivot) this.motion = null;
    else {
      const w = this.world(pivot);
      this.motion = [...w, -this.sin, this.cos, amount, phase];
    }
    return this;
  }

  world(a: V3): V3 {
    const x = a[0] * this.flip;
    return [this.at[0] + x * this.cos - a[2] * this.sin, this.at[1] + a[1], this.at[2] + x * this.sin + a[2] * this.cos];
  }

  private corner(a: V3, n: V3): number {
    const x = n[0] * this.flip;
    // Turning a shape inside out also turns which side is the front, so the normal goes with it
    const f = this.flip;
    this.positions.push(...this.world(a));
    this.normals.push((x * this.cos - n[2] * this.sin) * f, n[1] * f, (x * this.sin + n[2] * this.cos) * f);
    // A little darker where things meet the ground
    const s = a[1] < 0.35 ? 0.74 + 0.26 * Math.max(0, a[1] / 0.35) : 1;
    this.colors.push(this.rgb[0] * s, this.rgb[1] * s, this.rgb[2] * s);
    if (this.motion) this.motions.push(...this.motion);
    return this.positions.length / 3 - 1;
  }

  quad(a: V3, b: V3, c: V3, d: V3): void {
    const n = unit(cross(sub(b, a), sub(c, a)));
    const k = [a, b, c, d].map((p) => this.corner(p, n));
    this.indices.push(k[0], k[1], k[2], k[0], k[2], k[3]);
  }

  /** A smooth sheet through rows of points, closed around for pipes. */
  sheet(rows: V3[][], around = false, loop = false): void {
    const [nr, nc] = [rows.length, rows[0].length];
    const normal = (r: number, k: number): V3 => {
      const up = rows[loop ? (r - 1 + nr) % nr : Math.max(0, r - 1)][k];
      const down = rows[loop ? (r + 1) % nr : Math.min(nr - 1, r + 1)][k];
      const left = rows[r][around ? (k - 1 + nc) % nc : Math.max(0, k - 1)];
      const right = rows[r][around ? (k + 1) % nc : Math.min(nc - 1, k + 1)];
      return cross(sub(down, up), sub(right, left));
    };
    const at: number[][] = rows.map((row, r) =>
      row.map((p, k) => {
        let n = normal(r, k);
        // Where a row shrinks to a point, look along the row beside it instead
        if (Math.hypot(...n) < 1e-7) {
          const near = r === 0 ? 1 : nr - 2;
          n = [0, 0, 0];
          for (let j = 0; j < nc; j++) n = add(n, unit(normal(near, j)));
        }
        return this.corner(p, unit(n));
      })
    );
    for (let r = 0; r < (loop ? nr : nr - 1); r++) {
      for (let k = 0; k < (around ? nc : nc - 1); k++) {
        const [a, b, c, d] = [at[r][k], at[(r + 1) % nr][k], at[r][(k + 1) % nc], at[(r + 1) % nr][(k + 1) % nc]];
        this.indices.push(a, b, c, c, b, d);
      }
    }
  }

  box(x: number, y: number, z: number, w: number, h: number, d: number): void {
    this.beam([x, y, z - d / 2], [x, y, z + d / 2], w, h);
  }

  /** A square bar from a to b, `w` wide and `h` tall. */
  beam(a: V3, b: V3, w: number, h: number): void {
    const t = unit(sub(b, a));
    const side = Math.abs(t[1]) > 0.99 ? ([1, 0, 0] as V3) : unit(cross([0, 1, 0], t));
    const up = cross(t, side);
    const at = (p: V3, i: number, j: number): V3 => add(add(p, side, (i * w) / 2), up, (j * h) / 2);
    const ring = (p: V3): V3[] => [at(p, -1, -1), at(p, 1, -1), at(p, 1, 1), at(p, -1, 1)];
    const [p, q] = [ring(a), ring(b)];
    for (let i = 0; i < 4; i++) this.quad(p[i], p[(i + 1) % 4], q[(i + 1) % 4], q[i]);
    this.quad(p[3], p[2], p[1], p[0]);
    this.quad(q[0], q[1], q[2], q[3]);
  }

  /** A round bar bent through points. */
  tube(points: V3[], r: number, sides = 6, loop = false): void {
    const n = points.length;
    let side: V3 | null = null;
    const rows = points.map((p, i) => {
      const t = unit(sub(points[loop ? (i + 1) % n : Math.min(n - 1, i + 1)], points[loop ? (i - 1 + n) % n : Math.max(0, i - 1)]));
      let s: V3 = side ?? (Math.abs(t[1]) > 0.8 ? [1, 0, 0] : [0, 1, 0]);
      s = unit(add(s, t, -(s[0] * t[0] + s[1] * t[1] + s[2] * t[2])));
      side = s;
      const u = cross(t, s);
      return Array.from({ length: sides }, (_, k): V3 => {
        const a = (k / sides) * Math.PI * 2;
        return add(add(p, s, Math.cos(a) * r), u, Math.sin(a) * r);
      });
    });
    this.sheet(rows, true, loop);
  }

  /** A round shape turned about an upright line: [radius, height] from bottom to top. */
  turned(x: number, z: number, profile: P2[], sides = 8): void {
    this.sheet(
      profile.map(([r, y]) => Array.from({ length: sides }, (_, k): V3 => [x + Math.cos((k / sides) * Math.PI * 2) * r, y, z + Math.sin((k / sides) * Math.PI * 2) * r])),
      true
    );
  }

  /** A flat board cut to an outline around its middle, `thick` through. `put` turns board coordinates into a spot. */
  board(outline: P2[], thick: number, put: (u: number, v: number, w: number) => V3): void {
    const mid: P2 = [outline.reduce((s, p) => s + p[0], 0) / outline.length, outline.reduce((s, p) => s + p[1], 0) / outline.length];
    for (const w of [-thick / 2, thick / 2]) {
      const n = unit(cross(sub(put(1, 0, 0), put(0, 0, 0)), sub(put(0, 1, 0), put(0, 0, 0))));
      const c = this.corner(put(...mid, w), n);
      const rim = outline.map((p) => this.corner(put(...p, w), n));
      let area = 0;
      outline.forEach((p, i) => (area += p[0] * outline[(i + 1) % outline.length][1] - outline[(i + 1) % outline.length][0] * p[1]));
      rim.forEach((a, i) => {
        const b = rim[(i + 1) % rim.length];
        this.indices.push(c, area > 0 ? a : b, area > 0 ? b : a);
      });
    }
    outline.forEach((p, i) => {
      const q = outline[(i + 1) % outline.length];
      this.quad(put(...p, -thick / 2), put(...q, -thick / 2), put(...q, thick / 2), put(...p, thick / 2));
    });
  }
}

// ---------------------------------------------------------------- colors

export interface Palette {
  post: string;
  trim: string;
  roof: string;
  slide: string;
  slide2: string;
  panel: string;
  panel2: string;
}

export const PALETTES: Record<string, Palette> = {
  greenpurple: { post: '#3f9440', trim: '#b9bec4', roof: '#6a3d9e', slide: '#6f43a6', slide2: '#83c341', panel: '#6a3d9e', panel2: '#9ad04a' },
  redblue: { post: '#c2352a', trim: '#d9a127', roof: '#2a5cae', slide: '#2f66bb', slide2: '#e8b02c', panel: '#c2352a', panel2: '#e8b02c' },
  brown: { post: '#5b3d29', trim: '#8c6a48', roof: '#2e6b52', slide: '#b98a52', slide2: '#2e6b52', panel: '#7a5233', panel2: '#c9a066' },
  blueyellow: { post: '#22519c', trim: '#c3c8cd', roof: '#e9b11f', slide: '#e9b11f', slide2: '#2f74c4', panel: '#2f74c4', panel2: '#f0c43c' },
  tealorange: { post: '#1e7f86', trim: '#c3c8cd', roof: '#e8792b', slide: '#e8792b', slide2: '#2aa3a0', panel: '#e8792b', panel2: '#f3c74a' },
  bluegreen: { post: '#2b4f91', trim: '#c3c8cd', roof: '#57a639', slide: '#57a639', slide2: '#3a7fcb', panel: '#3a7fcb', panel2: '#8bc34a' },
  redyellow: { post: '#b83229', trim: '#c3c8cd', roof: '#efb824', slide: '#efb824', slide2: '#c8382d', panel: '#2d64b3', panel2: '#efb824' },
  greentan: { post: '#2f6d43', trim: '#a89b84', roof: '#c8ab78', slide: '#c8ab78', slide2: '#3d8553', panel: '#3d8553', panel2: '#d6bd8c' },
};

const DECK = '#57504c';
const STEEL = '#a9afb5';
const DARK = '#2b2d31';

// ---------------------------------------------------------------- play structures

const D = 1.2;
const HALF = D / 2;
/** The four sides of a deck, as the way out of it. */
const OUT = { n: [0, -1], e: [1, 0], s: [0, 1], w: [-1, 0] } as const;
type SideName = keyof typeof OUT;

interface Deck {
  x: number;
  z: number;
  h: number;
  roof?: 'peak' | 'arch' | 'dome';
}
type Part = 'slide' | 'wave' | 'spiral' | 'tube' | 'net' | 'rungs' | 'rock' | 'steps' | 'pole' | 'panel' | 'bubbles' | 'bars' | 'bridge' | 'open';
interface Design {
  decks: Deck[];
  parts: [deck: number, side: SideName, part: Part][];
}

const DESIGNS: Record<string, Design> = {
  /** For ages 5 to 12: a bridge between two towers, four slides and four ways up. */
  big: {
    decks: [{ x: -1.2, z: 0, h: 1.2, roof: 'peak' }, { x: 0, z: 0, h: 1.5 }, { x: 3.1, z: 0, h: 1.5, roof: 'arch' }, { x: -2.4, z: 0, h: 0.9 }],
    parts: [[0, 'n', 'rock'], [0, 's', 'slide'], [1, 'n', 'wave'], [1, 's', 'net'], [1, 'e', 'bridge'], [2, 'e', 'spiral'], [2, 'n', 'tube'], [2, 's', 'bubbles'], [3, 'w', 'steps'], [3, 'n', 'panel']],
  },
  /** A long low run of decks: tower, bridge, tower, overhead bars. */
  long: {
    decks: [{ x: -2.2, z: 0, h: 1.2, roof: 'peak' }, { x: 0.9, z: 0, h: 1.2 }, { x: 2.1, z: 0, h: 1.5, roof: 'peak' }],
    parts: [[0, 'w', 'steps'], [0, 'n', 'slide'], [0, 's', 'rungs'], [0, 'e', 'bridge'], [1, 'n', 'panel'], [1, 's', 'net'], [2, 'n', 'spiral'], [2, 's', 'wave'], [2, 'e', 'bars']],
  },
  mid: {
    decks: [{ x: -0.6, z: -0.6, h: 1.2, roof: 'peak' }, { x: 0.6, z: -0.6, h: 1.2 }, { x: 0.6, z: 0.6, h: 0.9, roof: 'arch' }],
    parts: [[0, 'w', 'slide'], [0, 'n', 'rungs'], [0, 's', 'panel'], [1, 'n', 'net'], [1, 'e', 'wave'], [2, 's', 'steps'], [2, 'e', 'bubbles']],
  },
  /** A tall tower on a small footprint. */
  tower: {
    decks: [{ x: 0, z: 0, h: 1.5, roof: 'dome' }, { x: 0, z: 1.2, h: 0.9 }],
    parts: [[0, 'e', 'spiral'], [0, 'w', 'rock'], [0, 'n', 'net'], [1, 's', 'steps'], [1, 'w', 'slide'], [1, 'e', 'bubbles']],
  },
  /** For ages 2 to 5: low decks, wide steps, little slides. */
  tot: {
    decks: [{ x: -0.6, z: 0, h: 0.6, roof: 'arch' }, { x: 0.6, z: 0, h: 0.9, roof: 'peak' }],
    parts: [[0, 'w', 'steps'], [0, 'n', 'bubbles'], [0, 's', 'panel'], [1, 'e', 'slide'], [1, 'n', 'panel'], [1, 's', 'rungs']],
  },
};

/** A trough or pipe swept along a path. `right` points across it. */
function sweep(kit: Kit, path: { p: V3; right: V3 }[], profile: P2[], around = false): void {
  kit.sheet(
    path.map(({ p, right }, i) => {
      const t = unit(sub(path[Math.min(path.length - 1, i + 1)].p, path[Math.max(0, i - 1)].p));
      let up = cross(right, t);
      if (up[1] < 0) up = [-up[0], -up[1], -up[2]];
      return profile.map(([u, v]) => add(add(p, right, u), unit(up), v));
    }),
    around
  );
}

const TROUGH: P2[] = [[-0.33, 0.24], [-0.27, 0.26], [-0.25, 0.06], [-0.18, 0], [0.18, 0], [0.25, 0.06], [0.27, 0.26], [0.33, 0.24]];

function playStructure(kit: Kit, design: Design, pal: Palette): Solid[] {
  const solids: Solid[] = [];
  const { decks } = design;
  const next = (d: Deck, side: SideName) => decks.find((o) => Math.hypot(o.x - d.x - OUT[side][0] * D, o.z - d.z - OUT[side][1] * D) < 0.1);

  // Posts, shared where decks meet
  const posts = new Map<string, { x: number; z: number; top: number }>();
  for (const d of decks) {
    const top = d.h + (d.roof ? 2.02 : 1.08);
    for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const [x, z] = [d.x + i * HALF, d.z + j * HALF];
      const key = `${x.toFixed(1)},${z.toFixed(1)}`;
      const old = posts.get(key);
      if (!old || old.top < top) posts.set(key, { x, z, top });
    }
  }
  for (const { x, z, top } of posts.values()) {
    kit.paint(pal.post).turned(x, z, [[0.055, -0.6], [0.055, top - 0.04]], 8);
    kit.paint(DARK).turned(x, z, [[0.064, top - 0.06], [0.06, top], [0, top + 0.03]], 8);
  }

  for (const d of decks) {
    kit.paint(DECK).box(d.x, d.h - 0.035, d.z, D - 0.06, 0.07, D - 0.06);
    solids.push([d.x, d.z, HALF + 0.05, HALF + 0.05]);
    if (d.roof) roof(kit, d, pal);
  }

  decks.forEach((d, at) => {
    for (const side of Object.keys(OUT) as SideName[]) {
      const [dx, dz] = OUT[side];
      const other = next(d, side);
      const part = design.parts.find((p) => p[0] === at && p[1] === side)?.[2];
      /** `o` meters out from the edge of the deck, `u` along it, at height y. */
      const put = (o: number, u: number, y: number): V3 => [d.x + dx * (HALF + o) - dz * u, y, d.z + dz * (HALF + o) + dx * u];
      const across: V3 = [-dz, 0, dx];
      if (other) {
        // A step up between two decks
        if (other.h > d.h + 0.05) kit.paint(pal.panel2).beam(put(0, -HALF + 0.08, (d.h + other.h) / 2), put(0, HALF - 0.08, (d.h + other.h) / 2), 0.04, other.h - d.h - 0.04);
        continue;
      }
      if (part === 'bridge') {
        const far = decks.find((o) => (o.x - d.x) * dx + (o.z - d.z) * dz > D + 0.1 && Math.abs((o.x - d.x) * dz) + Math.abs((o.z - d.z) * dx) < 0.1);
        if (far) solids.push(bridge(kit, d, far, dx, dz, pal));
        continue;
      }
      // Decks at the far end of a bridge are open on that side
      if (design.parts.some(([k, s, p]) => p === 'bridge' && k !== at && OUT[s][0] === -dx && OUT[s][1] === -dz && Math.abs((decks[k].x - d.x) * dz) + Math.abs((decks[k].z - d.z) * dx) < 0.1)) continue;
      const reach = attach(kit, part ?? 'rail', d.h, put, across, pal);
      if (reach > 0) {
        const mid = HALF + reach / 2;
        const spin = part === 'spiral' ? 0.75 : 0;
        solids.push([d.x + dx * mid - dz * spin, d.z + dz * mid + dx * spin, dx ? reach / 2 : 0.42 + spin * 0.9, dz ? reach / 2 : 0.42 + spin * 0.9]);
      }
    }
  });
  return solids;
}

/** Bars, a panel, a way up or a way down on one side of a deck. Returns how far out it reaches. */
function attach(kit: Kit, part: Part | 'rail', h: number, put: (o: number, u: number, y: number) => V3, across: V3, pal: Palette): number {
  const W = HALF - 0.055;
  const topRail = () => kit.paint(pal.trim).tube([put(0, -W, h + 1.0), put(0, W, h + 1.0)], 0.02, 5);
  /** Handles beside an opening. */
  const handles = () => {
    kit.paint(pal.trim);
    for (const s of [-1, 1]) {
      kit.tube([put(0, s * W, h + 0.98), put(0.03, s * 0.36, h + 0.95), put(0.03, s * 0.35, h + 0.35), put(0, s * W, h + 0.3)], 0.017, 4);
    }
  };
  const slope = (length: number, drop: number, bump = 0): { p: V3; right: V3 }[] => {
    const path = [{ p: put(-0.12, 0, h + 0.01), right: across }];
    for (const t of steps(9)) {
      const s = t - (Math.sin(t * Math.PI * 2) / (Math.PI * 2)) * 0.8;
      path.push({ p: put(0.12 + t * length, 0, h + 0.01 - drop * s + bump * Math.sin(t * Math.PI * 3) * Math.sin(t * Math.PI)), right: across });
    }
    path.push({ p: put(length + 0.55, 0, h - drop + 0.02), right: across });
    return path;
  };
  const leg = (o: number, u: number, top: number) => kit.paint(pal.post).tube([put(o, u, -0.5), put(o, u, top)], 0.03, 5);

  switch (part) {
    case 'rail': {
      topRail();
      kit.tube([put(0, -W, h + 0.12), put(0, W, h + 0.12)], 0.018, 5);
      for (let i = 1; i < 8; i++) kit.tube([put(0, -W + (i / 8) * 2 * W, h + 0.12), put(0, -W + (i / 8) * 2 * W, h + 1.0)], 0.011, 4);
      return 0;
    }
    case 'panel': {
      topRail();
      kit.paint(pal.panel).beam(put(0, -W + 0.03, h + 0.5), put(0, W - 0.03, h + 0.5), 0.025, 0.78);
      // Raised shapes to turn and touch
      const spots: [number, number, number, string][] = [[-0.27, 0.62, 0.15, pal.panel2], [0.22, 0.66, 0.12, '#f3f1ea'], [-0.02, 0.32, 0.13, pal.slide2], [0.32, 0.3, 0.09, pal.panel2]];
      for (const [u, y, r, c] of spots) {
        kit.paint(c).board(steps(9).slice(1).map((a): P2 => [Math.cos(a * Math.PI * 2) * r, Math.sin(a * Math.PI * 2) * r]), 0.05, (a, b, w) => put(w, u + a, h + y + b));
      }
      return 0;
    }
    case 'bubbles': {
      topRail();
      kit.paint(pal.panel2).beam(put(0, -W + 0.03, h + 0.5), put(0, W - 0.03, h + 0.5), 0.025, 0.78);
      kit.paint('#a9c9dc').sheet(
        [[0.3, 0.02], [0.27, 0.12], [0.16, 0.2], [0, 0.23]].map(([r, o]) => steps(9).slice(1).map((a): V3 => put(o, Math.cos(a * Math.PI * 2) * r, h + 0.52 + Math.sin(a * Math.PI * 2) * r))),
        true
      );
      return 0;
    }
    case 'slide':
    case 'wave': {
      const drop = h - 0.3;
      const length = drop * 1.95;
      sweep(kit.paint(part === 'slide' ? pal.slide : pal.slide2), slope(length, drop, part === 'wave' ? 0.11 : 0), TROUGH);
      // A hood to sit down under
      kit.sheet([-0.02, 0.16].map((o) => [[-0.5, 0.05], [-0.49, 0.62], [-0.32, 0.86], [0, 0.94], [0.32, 0.86], [0.49, 0.62], [0.5, 0.05]].map(([u, y]) => put(o, u, h + y))));
      if (h > 0.8) leg(length * 0.55, 0, h - drop * 0.6);
      leg(length + 0.3, 0, 0.28);
      return length + 0.55;
    }
    case 'spiral': {
      const drop = h - 0.3;
      const R = 0.78;
      const turn = 3.75;
      const path = [{ p: put(-0.12, 0, h + 0.01), right: across }];
      for (const t of steps(13)) {
        const a = t * turn;
        // Across the trough points away from the middle of the turn, and the outside is banked up
        const out: V3 = unit(sub(put(Math.sin(a), -Math.cos(a), 0.18), put(0, 0, 0)));
        path.push({ p: put(0.28 + Math.sin(a) * R, R - Math.cos(a) * R, h - drop * (t * 0.92 + 0.08 * t * t)), right: [-out[0], -out[1], -out[2]] });
      }
      sweep(kit.paint(pal.slide), path, TROUGH.map(([u, v]): P2 => [u, v * 1.15]));
      kit.sheet([-0.02, 0.16].map((o) => [[-0.5, 0.05], [-0.49, 0.62], [-0.32, 0.86], [0, 0.94], [0.32, 0.86], [0.49, 0.62], [0.5, 0.05]].map(([u, y]) => put(o, u, h + y))));
      kit.paint(pal.post).tube([put(0.28, R, -0.6), put(0.28, R, h + 0.7)], 0.05, 7);
      return 1.45;
    }
    case 'tube': {
      const drop = h - 0.32;
      const length = drop * 1.9;
      const ring = steps(10).slice(1).map((a): P2 => [Math.cos(a * Math.PI * 2) * 0.37, 0.38 + Math.sin(a * Math.PI * 2) * 0.37]);
      const path = slope(length, drop);
      sweep(kit.paint(pal.slide2), path, ring, true);
      kit.paint(pal.slide);
      for (const i of [1, 4, 7, 10]) {
        const [a, b] = [path[i], path[Math.min(path.length - 1, i + 1)]];
        const t = unit(sub(b.p, a.p));
        const up = unit(cross(cross(t, [0, 1, 0]), t));
        kit.tube(ring.map(([u, v]) => add(add(a.p, a.right, u * 1.06), up, 0.38 + (v - 0.38) * 1.06)), 0.028, 4, true);
      }
      // The wall it starts from
      kit.paint(pal.panel);
      for (const s of [-1, 1]) kit.quad(put(0, s * 0.37, h + 0.05), put(0, s * W, h + 0.05), put(0, s * W, h + 1.0), put(0, s * 0.37, h + 1.0));
      kit.quad(put(0, -0.37, h + 0.74), put(0, 0.37, h + 0.74), put(0, 0.37, h + 1.0), put(0, -0.37, h + 1.0));
      leg(length * 0.5, 0, h - drop * 0.5);
      return length + 0.55;
    }
    case 'net': {
      handles();
      const at = (t: number, u: number): V3 => put(1.15 * Math.pow(1 - t, 1.5), u, h * Math.pow(t, 0.85));
      kit.paint(pal.post);
      for (const s of [-1, 1]) kit.tube(steps(5).map((t) => at(t, s * 0.52)), 0.024, 5);
      kit.paint('#b03a2e');
      for (const u of [-0.31, -0.1, 0.1, 0.31]) kit.tube(steps(4).map((t) => at(t, u)), 0.011, 3);
      for (let i = 1; i < 6; i++) kit.tube([at(i / 6, -0.52), at(i / 6, 0.52)], 0.011, 3);
      return 1.2;
    }
    case 'rungs': {
      handles();
      const at = (t: number, u: number): V3 => put(0.95 * Math.sin((1 - t) * Math.PI * 0.5), u, h * Math.sin(t * Math.PI * 0.5));
      kit.paint(pal.trim);
      for (const s of [-1, 1]) kit.tube(steps(6).map((t) => at(t, s * 0.34)), 0.024, 5);
      const n = Math.max(3, Math.round(h / 0.24));
      for (let i = 1; i < n; i++) kit.tube([at(i / n, -0.34), at(i / n, 0.34)], 0.017, 4);
      return 1.0;
    }
    case 'rock': {
      handles();
      const at = (t: number, u: number, lift = 0): V3 => put(0.85 * (1 - t) + lift, u, h * t);
      kit.paint(pal.panel2);
      kit.quad(at(-0.05, -0.48), at(-0.05, 0.48), at(1, 0.48), at(1, -0.48));
      kit.quad(at(-0.05, -0.48, -0.06), at(-0.05, 0.48, -0.06), at(1, 0.48, -0.06), at(1, -0.48, -0.06));
      for (const s of [-1, 1]) kit.quad(at(-0.05, s * 0.48), at(1, s * 0.48), at(1, s * 0.48, -0.06), at(-0.05, s * 0.48, -0.06));
      const colors = [pal.slide, '#efe9dc', pal.post, pal.panel];
      for (let i = 0; i < 10; i++) {
        const [t, u] = [0.1 + Math.floor(i / 2) * 0.185, (i % 2 ? 0.24 : -0.2) + ((i * 7) % 5) * 0.03 - 0.06];
        const c = at(t, u, 0.05);
        kit.paint(colors[i % 4]).sheet([[0.07, -0.05], [0.05, 0.01], [0, 0.03]].map(([r, o]) => steps(5).slice(1).map((a): V3 => add(add(add(c, across, Math.cos(a * Math.PI * 2) * r), [0, Math.sin(a * Math.PI * 2) * r, 0]), sub(put(o, 0, 0), put(0, 0, 0))))), true);
      }
      return 0.95;
    }
    case 'steps': {
      const n = Math.max(2, Math.round(h / 0.22));
      const run = 0.27;
      for (let i = 1; i < n; i++) kit.paint(DECK).box(...put((n - i) * run - run / 2, 0, (h * i) / n - 0.03), across[0] ? 0.96 : run, 0.06, across[2] ? 0.96 : run);
      kit.paint(pal.trim);
      const far = (n - 1) * run;
      for (const s of [-1, 1]) {
        kit.beam(put(0, s * 0.5, h - 0.1), put(far, s * 0.5, h / n - 0.1), 0.04, 0.16);
        kit.tube([put(0, s * W, h + 0.9), put(0.08, s * 0.52, h + 0.88), put(far, s * 0.52, h / n + 0.78), put(far + 0.12, s * 0.52, h / n + 0.7), put(far + 0.12, s * 0.52, -0.4)], 0.02, 5);
        kit.tube([put(far * 0.5, s * 0.52, h * 0.55 - 0.1), put(far * 0.5, s * 0.52, (h + h / n) / 2 + 0.82)], 0.015, 4);
      }
      return far + 0.2;
    }
    case 'pole': {
      handles();
      kit.paint(pal.trim).tube([put(0, 0, h + 1.02), put(0.35, 0, h + 1.1), put(0.62, 0, h + 0.98), put(0.68, 0, h + 0.7), put(0.68, 0, -0.5)], 0.022, 6);
      return 0.75;
    }
    case 'bars': {
      const [y, L] = [h + 0.55, 2.3];
      kit.paint(pal.post);
      for (const s of [-1, 1]) {
        kit.tube([put(L, s * HALF, -0.6), put(L, s * HALF, y + 0.02)], 0.05, 7);
        kit.tube([put(0, s * HALF, y), put(L, s * HALF, y)], 0.028, 6);
      }
      kit.paint(pal.trim);
      for (let i = 1; i < 8; i++) kit.tube([put((L * i) / 8, -HALF, y), put((L * i) / 8, HALF, y)], 0.017, 4);
      return 0;
    }
    default:
      handles();
      return 0;
  }
}

function bridge(kit: Kit, a: Deck, b: Deck, dx: number, dz: number, pal: Palette): Solid {
  const len = Math.abs((b.x - a.x) * dx + (b.z - a.z) * dz) - D;
  const at = (t: number, u: number, y: number): V3 => [a.x + dx * (HALF + t * len) - dz * u, a.h + (b.h - a.h) * t + y - 0.14 * Math.sin(t * Math.PI), a.z + dz * (HALF + t * len) + dx * u];
  const n = Math.max(5, Math.round(len / 0.23));
  for (let i = 0; i < n; i++) kit.paint(i % 2 ? DECK : pal.trim, i % 2 ? 1 : 0.75).beam(at((i + 0.5) / n, -0.46, -0.03), at((i + 0.5) / n, 0.46, -0.03), (len / n) * 0.88, 0.045);
  kit.paint(pal.trim);
  for (const s of [-1, 1]) {
    for (const y of [0.1, 0.95]) kit.tube(steps(5).map((t) => at(t, s * 0.54, y)), 0.019, 5);
    for (let i = 1; i < 12; i++) kit.tube([at(i / 12, s * 0.54, 0.1), at(i / 12, s * 0.54, 0.95)], 0.01, 3);
  }
  const mid = HALF + len / 2;
  return [a.x + dx * mid, a.z + dz * mid, dx ? len / 2 : HALF, dz ? len / 2 : HALF];
}

function roof(kit: Kit, d: Deck, pal: Palette): void {
  const y = d.h + 1.98;
  kit.paint(pal.roof);
  if (d.roof === 'peak') {
    const rings = [[0.84, -0.12], [0.8, 0], [0.42, 0.36], [0.05, 0.62], [0.02, 0.72]];
    for (let i = 0; i + 1 < rings.length; i++) {
      for (let k = 0; k < 4; k++) {
        const at = ([r, up]: number[], j: number): V3 => [d.x + (j === 0 || j === 3 ? -r : r), y + up, d.z + (j < 2 ? -r : r)];
        kit.quad(at(rings[i], k), at(rings[i], (k + 1) % 4), at(rings[i + 1], (k + 1) % 4), at(rings[i + 1], k));
      }
    }
  } else if (d.roof === 'arch') {
    const arc = steps(8).map((t): P2 => [-Math.cos(t * Math.PI) * 0.72, Math.sin(t * Math.PI) * 0.5]);
    kit.sheet([-0.76, 0.76].map((z) => arc.map(([x, up]): V3 => [d.x + x, y + up - 0.02, d.z + z])));
    kit.paint(pal.panel2);
    for (const z of [-0.6, 0.6]) kit.board(arc, 0.03, (u, v, w) => [d.x + u, y + v - 0.02, d.z + z + w]);
  } else {
    kit.turned(d.x, d.z, [[0.98, y - 0.08], [0.95, y], [0.72, y + 0.34], [0.36, y + 0.54], [0, y + 0.62]], 10);
    kit.paint(DARK).turned(d.x, d.z, [[0.06, y + 0.58], [0.05, y + 0.72], [0, y + 0.76]], 6);
  }
}

// ---------------------------------------------------------------- everything else

export interface Piece {
  /** What it is, from BUILD. */
  k: string;
  x: number;
  z: number;
  /** Which way its own x axis points, in degrees clockwise from east as seen from above. */
  a: number;
  /** Palette, when it differs from the rest of the playground. */
  c?: string;
  /** Mirrored. */
  m?: boolean;
}

type Builder = (kit: Kit, moving: Kit, pal: Palette) => Solid[];

function swings(kit: Kit, moving: Kit, pal: Palette, bays: string[]): Solid[] {
  const [bay, top] = [2.75, 2.38];
  const L = bays.length * bay;
  const solids: Solid[] = [];
  kit.paint(pal.trim).tube([[-L / 2 - 0.12, top, 0], [L / 2 + 0.12, top, 0]], 0.045, 8);
  for (let i = 0; i <= bays.length; i++) {
    const x = -L / 2 + i * bay;
    kit.paint(pal.post);
    const lean = i === 0 ? -0.12 : i === bays.length ? 0.12 : 0;
    for (const s of [-1, 1]) kit.tube([[x + lean, -0.5, s * 1.24], [x + lean * 0.8, 0, s * 1.05], [x, top + 0.03, s * 0.04]], 0.038, 7);
    kit.tube([[x + lean * 0.4, 1.05, -0.58], [x + lean * 0.4, 1.05, 0.58]], 0.024, 5);
    for (const s of [-1, 1]) solids.push([x, s * 0.85, 0.08, 0.28]);
  }
  bays.forEach((seats, i) => {
    [...seats].forEach((seat, j) => {
      const x = -L / 2 + (i + 0.5) * bay + (j - (seats.length - 1) / 2) * 1.18;
      const bucket = seat === 't';
      moving.moving([x, top, 0], 0.07 + 0.05 * ((i * 2 + j) % 3), x * 1.7 + i);
      const y = bucket ? 0.62 : 0.5;
      for (const s of [-1, 1]) {
        kit.paint(DARK).tube([[x + s * 0.24, top - 0.09, 0], [x + s * 0.24, top, 0]], 0.03, 4);
        moving.paint(STEEL).tube([[x + s * 0.24, top - 0.05, 0], [x + s * 0.23, y + 0.03, 0]], 0.011, 3);
      }
      moving.paint(bucket ? pal.slide2 : DARK);
      if (bucket) {
        moving.sheet([[0.13, -0.16, 0.13], [0.2, -0.04, 0.17], [0.21, 0.2, 0.18]].map(([rx, up, rz]) => steps(8).slice(1).map((a): V3 => [x + Math.cos(a * Math.PI * 2) * rx, y + up, Math.sin(a * Math.PI * 2) * rz])), true);
      } else {
        moving.sheet([-0.075, 0.075].map((z) => steps(6).map((t): V3 => [x - 0.24 + t * 0.48, y + 0.03 - Math.sin(t * Math.PI) * 0.1, z])));
      }
      moving.moving(null);
    });
  });
  return solids;
}

function spring(kit: Kit, pal: Palette, body: P2[], color: string): Solid[] {
  kit.paint(DARK).turned(0, 0, [[0.2, -0.1], [0.2, 0.03], [0, 0.035]], 8);
  kit.paint('#c9372c').tube(steps(24).map((t): V3 => [Math.cos(t * 22) * 0.095, 0.03 + t * 0.36, Math.sin(t * 22) * 0.095]), 0.02, 4);
  kit.paint(DARK).box(0, 0.41, 0, 0.42, 0.03, 0.2);
  for (const s of [-1, 1]) kit.paint(color).board(body, 0.024, (u, v, w) => [u, 0.42 + v, s * 0.125 + w]);
  kit.paint(pal.panel2).box(-0.06, 0.62, 0, 0.34, 0.035, 0.27);
  kit.paint(DARK).tube([[0.18, 0.86, -0.27], [0.18, 0.86, 0.27]], 0.016, 5);
  kit.tube([[0.12, 0.47, -0.3], [0.12, 0.47, 0.3]], 0.016, 5);
  return [[0, 0, 0.38, 0.24]];
}

const PONY: P2[] = [[-0.42, 0.1], [-0.3, 0.02], [0.22, 0.02], [0.36, 0.14], [0.3, 0.3], [0.42, 0.42], [0.52, 0.42], [0.5, 0.56], [0.34, 0.66], [0.22, 0.56], [0.14, 0.32], [-0.2, 0.3], [-0.34, 0.36], [-0.44, 0.26]];
const FISH: P2[] = [[-0.52, 0.42], [-0.44, 0.2], [-0.5, 0.05], [-0.26, 0.12], [0.02, 0.0], [0.34, 0.08], [0.52, 0.22], [0.4, 0.34], [0.2, 0.44], [0.06, 0.56], [-0.02, 0.42], [-0.28, 0.3]];

function bench(kit: Kit, pal: Palette): Solid[] {
  kit.paint(pal.post === '#5b3d29' ? '#6d4a30' : '#2f5d46');
  for (const z of [-0.12, 0.03, 0.18]) kit.box(0, 0.45, z, 1.75, 0.035, 0.12);
  for (const y of [0.62, 0.78]) kit.beam([-0.875, y, -0.24 - (y - 0.62) * 0.2], [0.875, y, -0.24 - (y - 0.62) * 0.2], 0.03, 0.12);
  kit.paint(DARK);
  for (const x of [-0.65, 0.65]) {
    kit.beam([x, -0.2, 0.16], [x, 0.44, 0.16], 0.05, 0.05);
    kit.beam([x, -0.2, -0.13], [x, 0.86, -0.28], 0.05, 0.05);
    kit.beam([x, 0.42, -0.2], [x, 0.42, 0.22], 0.05, 0.04);
  }
  return [[0, 0, 0.88, 0.28]];
}

function table(kit: Kit): Solid[] {
  kit.paint('#8a6a4a');
  for (const z of [-0.28, -0.09, 0.09, 0.28]) kit.box(0, 0.76, z, 1.85, 0.04, 0.17);
  for (const s of [-1, 1]) for (const z of [0.62, 0.78]) kit.box(0, 0.45, s * z, 1.85, 0.04, 0.14);
  kit.paint('#5e646a');
  for (const x of [-0.62, 0.62]) {
    kit.beam([x, 0.42, -0.8], [x, 0.42, 0.8], 0.05, 0.05);
    for (const s of [-1, 1]) kit.beam([x, -0.12, s * 0.69], [x, 0.74, s * 0.2], 0.05, 0.05);
  }
  return [[0, 0, 0.94, 0.86]];
}

export const BUILD: Record<string, Builder> = {
  big: (kit, _m, pal) => playStructure(kit, DESIGNS.big, pal),
  long: (kit, _m, pal) => playStructure(kit, DESIGNS.long, pal),
  mid: (kit, _m, pal) => playStructure(kit, DESIGNS.mid, pal),
  tower: (kit, _m, pal) => playStructure(kit, DESIGNS.tower, pal),
  tot: (kit, _m, pal) => playStructure(kit, DESIGNS.tot, pal),
  swings4: (kit, m, pal) => swings(kit, m, pal, ['bb', 'tt']),
  swings6: (kit, m, pal) => swings(kit, m, pal, ['bb', 'bb', 'tt']),
  swings2: (kit, m, pal) => swings(kit, m, pal, ['bt']),
  carousel: (kit, moving, pal) => {
    kit.paint(DARK).turned(0, 0, [[0.16, -0.3], [0.16, 0.16]], 8);
    moving.moving([0, 0, 0], -0.22, 0);
    const colors = [pal.slide, pal.panel2, pal.slide2, pal.slide, pal.panel2, pal.slide2];
    for (let w = 0; w < 6; w++) {
      const arc = steps(4).map((t) => ((w + t) / 6) * Math.PI * 2);
      moving.paint(colors[w]).sheet([[0.08, 0.235], [1.3, 0.235], [1.36, 0.2], [1.34, 0.12]].map(([r, y]) => arc.map((a): V3 => [Math.cos(a) * r, y, Math.sin(a) * r])));
      const a = ((w + 0.5) / 6) * Math.PI * 2;
      const at = (r: number, y: number, turn = 0): V3 => [Math.cos(a + turn) * r, y, Math.sin(a + turn) * r];
      moving.paint(pal.trim).tube([at(1.14, 0.22, -0.2), at(1.16, 0.82, -0.17), at(1.05, 0.98), at(1.16, 0.82, 0.17), at(1.14, 0.22, 0.2)], 0.019, 5);
      moving.tube([at(1.05, 0.98), at(0.3, 0.9), at(0.05, 0.8)], 0.019, 5);
    }
    moving.turned(0, 0, [[0.06, 0.2], [0.06, 0.84], [0, 0.88]], 7);
    moving.moving(null);
    return [[0, 0, 1.0, 1.32], [0, 0, 1.32, 1.0]];
  },
  pony: (kit, _m, pal) => spring(kit, pal, PONY, pal.slide),
  fish: (kit, _m, pal) => spring(kit, pal, FISH, pal.slide2),
  seesaw: (kit, _m, pal) => {
    kit.paint(pal.post);
    for (const s of [-1, 1]) kit.tube([[0, -0.4, s * 0.34], [0, 0.6, s * 0.1]], 0.035, 6);
    const y = (x: number): number => 0.6 + x * 0.2;
    kit.paint(pal.slide).tube([[-1.75, y(-1.75), 0], [1.75, y(1.75), 0]], 0.05, 7);
    for (const s of [-1, 1]) {
      kit.paint(pal.panel2).beam([s * 1.42, y(s * 1.42) + 0.08, 0], [s * 1.78, y(s * 1.78) + 0.08, 0], 0.26, 0.05);
      kit.paint(DARK).tube([[s * 1.24, y(s * 1.24), 0], [s * 1.24, y(s * 1.24) + 0.3, -0.2], [s * 1.24, y(s * 1.24) + 0.3, 0.2], [s * 1.24, y(s * 1.24), 0]], 0.015, 4);
    }
    return [[0, 0, 1.75, 0.16]];
  },
  dome: (kit, _m, pal) => {
    const [R, H, n] = [1.75, 1.6, 10];
    const at = (t: number, a: number): V3 => [Math.cos(a) * R * Math.cos(t * Math.PI * 0.5), H * Math.sin(t * Math.PI * 0.5), Math.sin(a) * R * Math.cos(t * Math.PI * 0.5)];
    const ring = (t: number, shift: number) => Array.from({ length: n }, (_, k) => at(t, ((k + shift) / n) * Math.PI * 2));
    const rows = [ring(0, 0), ring(0.3, 0.5), ring(0.58, 0), ring(0.82, 0.5)];
    kit.paint(pal.post);
    for (let r = 0; r < 3; r++) {
      for (let k = 0; k < n; k++) {
        const s = r % 2 ? 1 : 0;
        kit.tube([rows[r][k], rows[r + 1][(k + s - 1 + n) % n]], 0.019, 4);
        kit.tube([rows[r][k], rows[r + 1][(k + s) % n]], 0.019, 4);
      }
      kit.paint(r % 2 ? pal.slide2 : pal.trim).tube(rows[r + 1], 0.019, 4, true);
      kit.paint(pal.post);
    }
    return [[0, 0, 1.2, 1.75], [0, 0, 1.75, 1.2]];
  },
  bench: (kit, _m, pal) => bench(kit, pal),
  table: (kit) => table(kit),
  barrel: (kit) => {
    kit.paint('#2f4a3a').turned(0, 0, [[0.27, -0.15], [0.29, 0.1], [0.29, 0.82], [0.31, 0.84], [0.31, 0.9]], 10);
    kit.paint(DARK).turned(0, 0, [[0.31, 0.9], [0.22, 1.02], [0.1, 1.04]], 10);
    return [[0, 0, 0.28, 0.28]];
  },
  /** The board only: its lettering is laid over it by playgrounds.ts. */
  sign: (kit) => {
    kit.paint('#4b4f54');
    for (const x of [-0.5, 0.5]) kit.beam([x, -0.4, 0], [x, 1.95, 0], 0.07, 0.07);
    kit.paint('#e9ece8').box(0, 1.5, 0.05, 1.14, 0.86, 0.03);
    return [[0, 0, 0.55, 0.08]];
  },
};

/** How far each piece reaches from its middle, with room to play: [west, east, north, south] of its own frame. */
export const ROOM: Record<string, [number, number, number, number]> = {
  big: [4.4, 5.4, 3.7, 3.0],
  long: [4.2, 5.2, 3.1, 3.6],
  mid: [3.6, 4, 2.6, 2.8],
  tower: [2.6, 2.5, 2.1, 3],
  tot: [2.1, 2.9, 0.9, 1.9],
  swings6: [4.4, 4.4, 1.9, 1.9],
  swings4: [3.0, 3.0, 1.9, 1.9],
  swings2: [1.7, 1.7, 1.8, 1.8],
  carousel: [1.7, 1.7, 1.7, 1.7],
  pony: [0.7, 0.7, 0.55, 0.55],
  fish: [0.7, 0.7, 0.55, 0.55],
  seesaw: [2.1, 2.1, 0.7, 0.7],
  dome: [2.1, 2.1, 2.1, 2.1],
  bench: [1.0, 1.0, 0.4, 0.5],
  table: [1.1, 1.1, 1.0, 1.0],
  barrel: [0.4, 0.4, 0.4, 0.4],
  sign: [0.7, 0.7, 0.2, 0.3],
};
