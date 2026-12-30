import * as THREE from 'three';
import { BACK, FRONT, HIGH, LEFT, LINES, LONG, LOW, type Plain, RIGHT, SIGN, SIZE, STEP, type Tile, WHEELS, paintBus, swatch } from './busPicture';

/**
 * A city bus of the T, as it runs from Wonderland: a 40-foot low-floor hybrid with its batteries along the roof. Measured on
 * photos of real ones from Wikimedia Commons, and drawn from one picture (busPicture.ts). Its nose is at -z like the cars'.
 */

const W = 1.29;
const HALF = LONG / 2;
const WHEEL = 0.485;
/** Where its wheels and lamps are, as for the cars in npcVehicleFleet.ts. */
export const BUS = {
  length: LONG,
  width: W * 2,
  height: 3.3,
  wheels: [-3.92, 3.28, WHEEL] as [number, number, number],
  wheelX: 1.1,
  head: [0.98, 0.95, -6.06] as [number, number, number],
  tail: [1.13, 1.22, 6.1] as [number, number, number],
};

/** How far the front and the back curve out of the sides (m), and how square their corners are. */
const NOSE = { deep: 0.46, square: 3 };
const TAIL = { deep: 0.3, square: 4.6 };

type P3 = [number, number, number];
type Curve = (part: number, up: number) => { at: P3; u: number };

/** Collects the corners and triangles of the whole bus. */
class Builder {
  private readonly pos: number[] = [];
  private readonly normal: number[] = [];
  private readonly uv: number[] = [];
  private readonly wheel: number[] = [];
  private readonly sign: number[] = [];
  private readonly index: number[] = [];
  /** What the next corners belong to: a wheel, or a sign that is different on each bus. */
  public onWheel = 0;
  public isSign = 0;

  public corner([x, y, z]: P3, [nx, ny, nz]: P3, u: number, v: number): number {
    const l = Math.hypot(nx, ny, nz) || 1;
    this.pos.push(x, y, z);
    this.normal.push(nx / l, ny / l, nz / l);
    this.uv.push(u / SIZE, 1 - v / SIZE);
    this.wheel.push(this.onWheel);
    this.sign.push(this.isSign);
    return this.pos.length / 3 - 1;
  }

  public face(a: number, b: number, c: number): void {
    this.index.push(a, b, c);
  }

  /**
   * A surface over a grid, smooth all over. `at` says where each point of it is, and in the picture. Seen from the side it faces,
   * i goes to the right and j goes up. `around` is for those that come back to where they start.
   */
  public grid(ni: number, nj: number, at: (i: number, j: number) => { at: P3; uv: [number, number] }, around = false): void {
    const points = Array.from({ length: (ni + 1) * (nj + 1) }, (_, k) => at(k % (ni + 1), Math.floor(k / (ni + 1))));
    const get = (i: number, j: number): P3 => points[j * (ni + 1) + i].at;
    const first = this.pos.length / 3;
    for (let j = 0; j <= nj; j++) {
      for (let i = 0; i <= ni; i++) {
        const [i0, i1] = around ? [(i + ni - 1) % ni, (i % ni) + 1] : [Math.max(0, i - 1), Math.min(ni, i + 1)];
        const [c, d] = [get(i, Math.max(0, j - 1)), get(i, Math.min(nj, j + 1))];
        let [a, b] = [get(i0, j), get(i1, j)];
        // Where all come together in one point, as in the middle of a wheel, the row before it says which way it faces
        if (j > 0 && Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < 1e-6) [a, b] = [get(i0, j - 1), get(i1, j - 1)];
        const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
        const [vx, vy, vz] = [d[0] - c[0], d[1] - c[1], d[2] - c[2]];
        const p = points[j * (ni + 1) + i];
        this.corner(p.at, [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx], ...p.uv);
      }
    }
    for (let j = 0; j < nj; j++) {
      for (let i = 0; i < ni; i++) {
        const a = first + j * (ni + 1) + i;
        this.face(a, a + 1, a + ni + 2);
        this.face(a, a + ni + 2, a + ni + 1);
      }
    }
  }

  /** A box around a middle, in one plain color. */
  public box(color: Plain, [x, y, z]: P3, [w, h, l]: P3, turn = 0): void {
    const g = new THREE.BoxGeometry(w, h, l).rotateY(turn).translate(x, y, z);
    this.plain(color, g);
  }

  /** A pipe from one point to another. */
  public tube(color: Plain, a: P3, b: P3, radius: number, sides = 6): void {
    const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const way = to.clone().sub(from);
    const g = new THREE.CylinderGeometry(radius, radius, way.length(), sides, 1, true).translate(0, way.length() / 2, 0);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize())).translate(...a);
    this.plain(color, g);
  }

  /** Any other shape in one plain color. */
  public plain(color: Plain, g: THREE.BufferGeometry): void {
    const t = swatch(color);
    const [pos, normal] = [g.getAttribute('position'), g.getAttribute('normal')];
    const first = this.pos.length / 3;
    for (let i = 0; i < pos.count; i++) this.corner([pos.getX(i), pos.getY(i), pos.getZ(i)], [normal.getX(i), normal.getY(i), normal.getZ(i)], t.x + t.w / 2, t.y + t.h / 2);
    for (let i = 0; i < g.index!.count; i++) this.index.push(first + g.index!.getX(i));
    g.dispose();
  }

  public done(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry().setIndex(this.index);
    for (const [name, list, size] of [['position', this.pos, 3], ['normal', this.normal, 3], ['uv', this.uv, 2], ['wheel', this.wheel, 1], ['shifts', this.sign, 1]] as const) g.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
    g.computeBoundingBox();
    g.computeBoundingSphere();
    return g;
  }
}

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** Between the values given for some heights. */
function along(list: readonly (readonly [up: number, value: number])[], up: number): number {
  const i = list.findIndex(([y]) => y >= up);
  if (i <= 0) return list[i < 0 ? list.length - 1 : 0][1];
  const [[y0, a], [y1, b]] = [list[i - 1], list[i]];
  return mix(a, b, (up - y0) / (y1 - y0));
}
/** The body gets narrower at the sill and rounds over into the roof. */
const INSET = [[LOW, 0.05], [0.34, 0], [2.6, 0], [2.74, 0.022], [2.86, 0.07], [2.95, 0.15], [3.01, 0.28], [3.04, 0.48]] as const;
/** How deep the front is at each height: the windshield leans back. */
const LEAN = [[LOW, 0.42], [0.34, 0.46], [1.28, 0.46], [2.4, 0.36], [2.6, 0.335], [2.74, 0.31], [2.86, 0.265], [2.95, 0.2], [3.01, 0.11], [3.04, 0.02]] as const;
const REAR = [[LOW, 0.27], [0.34, 0.3], [1.6, 0.3], [2.6, 0.24], [2.74, 0.225], [2.86, 0.19], [2.95, 0.14], [3.01, 0.07], [3.04, 0.01]] as const;
const inset = (up: number): number => along(INSET, up);

/** Around the front or the back, from one side to the other, in even steps. `out` is how far in front of it something lies. */
function bend(front: boolean): { curve: (out?: number) => Curve; wide: number } {
  const { deep, square } = front ? NOSE : TAIL;
  const fine = 240;
  const turn = Array.from({ length: fine + 1 }, (_, i) => (i / fine) * Math.PI);
  const flat = turn.map((a): [number, number] => [Math.sign(Math.cos(a)) * Math.abs(Math.cos(a)) ** (2 / square), Math.sin(a) ** (2 / square)]);
  const far = [0];
  for (let i = 1; i <= fine; i++) far.push(far[i - 1] + Math.hypot((flat[i][0] - flat[i - 1][0]) * W, (flat[i][1] - flat[i - 1][1]) * deep));
  const wide = far[fine];
  const at = (part: number): [number, number] => {
    const goal = part * wide;
    let i = far.findIndex((f) => f >= goal);
    if (i <= 0) i = 1;
    const t = (goal - far[i - 1]) / Math.max(1e-9, far[i] - far[i - 1]);
    return [mix(flat[i - 1][0], flat[i][0], t), mix(flat[i - 1][1], flat[i][1], t)];
  };
  const curve = (out = 0): Curve => (part, up) => {
    const [x, z] = at(part);
    const reach = along(front ? LEAN : REAR, up) + out;
    // The front starts on the right side of the bus, the back on its left, so that both are seen from outside
    const way = front ? 1 : -1;
    return { at: [way * x * (W - inset(up) + out * 0.3), up, front ? -HALF + deep - z * reach : HALF - deep + z * reach], u: part };
  };
  return { curve, wide };
}
const nose = bend(true);
const tail = bend(false);

const ofEnd = (t: Tile, u: number, up: number): [number, number] => [t.x + u * t.w, t.y + ((HIGH - up) / (HIGH - LOW)) * t.h];
const ofSide = (right: boolean, z: number, up: number): [number, number] => {
  const t = right ? RIGHT : LEFT;
  const from = (z + HALF) / LONG;
  return [t.x + (right ? 1 - from : from) * t.w, t.y + ((HIGH - up) / (HIGH - LOW)) * t.h];
};
const middle = (name: Plain): [number, number] => {
  const t = swatch(name);
  return [t.x + t.w / 2, t.y + t.h / 2];
};

/** The bus, with everything on it, or for further away only what can be told apart there. */
function shape(near: boolean): THREE.BufferGeometry {
  const b = new Builder();
  const levels = near ? [LOW, 0.34, 0.8, 1.28, 1.8, 2.4, 2.6, 2.74, 2.86, 2.95, 3.01, 3.04] : [LOW, 0.34, 1.28, 2.6, 2.86, 3.04];
  const upper = levels.filter((y) => y >= 2.6);
  const [zFront, zRear] = [-HALF + NOSE.deep, HALF - TAIL.deep];

  // Front and back, with their corners
  for (const [front, { curve }, t, steps] of [[true, nose, FRONT, near ? 26 : 10], [false, tail, BACK, near ? 22 : 8]] as const) {
    const c = curve();
    b.grid(steps, levels.length - 1, (i, j) => {
      const { at, u } = c(i / steps, levels[j]);
      return { at, uv: ofEnd(t, u, at[1]) };
    });
    // And the roof over them
    const top = 3.04;
    const [cx, cy] = middle('white');
    const hub = b.corner([0, 3.05, front ? zFront : zRear], [0, 1, 0], cx, cy);
    const rim = Array.from({ length: steps + 1 }, (_, i) => b.corner(c(i / steps, top).at, [0, 1, 0], cx, cy));
    for (let i = 1; i < rim.length; i++) b.face(hub, rim[i - 1], rim[i]);
  }

  // The sides: flat, with round openings for the wheels
  const arch = 0.585;
  const low = Math.asin((LOW - WHEEL) / arch);
  const steps = near ? 14 : 6;
  for (const right of [true, false]) {
    const x = right ? W : -W;
    const outline: [number, number][] = [[zFront, 2.6], [zFront, LOW]];
    for (const axle of BUS.wheels.slice(0, 2)) {
      for (let k = 0; k <= steps; k++) {
        const a = Math.PI - low - (k / steps) * (Math.PI - 2 * low);
        outline.push([axle + Math.cos(a) * arch, WHEEL + Math.sin(a) * arch]);
      }
    }
    outline.push([zRear, LOW], [zRear, 2.6]);
    const ids = outline.map(([z, y]) => b.corner([x, y, z], [Math.sign(x), 0, 0], ...ofSide(right, z, y)));
    for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(outline.map(([z, y]) => new THREE.Vector2(z, y)), [])) {
      // Seen from the right, z grows to the left
      const [p, q, r] = [outline[i], outline[j], outline[k]];
      const left = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0;
      if (left === right) b.face(ids[i], ids[k], ids[j]);
      else b.face(ids[i], ids[j], ids[k]);
    }
    // Over the windows it rounds into the roof
    b.grid(near ? 4 : 1, upper.length - 1, (i, j) => {
      const n = near ? 4 : 1;
      const z = right ? mix(zRear, zFront, i / n) : mix(zFront, zRear, i / n);
      const y = upper[j];
      return { at: [Math.sign(x) * (W - inset(y)), y, z], uv: ofSide(right, z, y) };
    });
    // Behind the wheels it is dark
    for (const axle of BUS.wheels.slice(0, 2)) {
      const [u, v] = middle('gasket');
      const deep = 0.5;
      b.grid(steps, 1, (i, j) => {
        const a = mix(low, Math.PI - low, i / steps);
        return { at: [Math.sign(x) * (W - j * deep), WHEEL + Math.sin(a) * arch, axle + (right ? -1 : 1) * Math.cos(a) * arch], uv: [u, v] };
      });
      const hub = b.corner([Math.sign(x) * (W - deep), WHEEL, axle], [Math.sign(x), 0, 0], u, v);
      const ring = Array.from({ length: steps + 1 }, (_, i) => {
        const a = mix(low, Math.PI - low, i / steps);
        return b.corner([Math.sign(x) * (W - deep), WHEEL + Math.sin(a) * arch, axle + (right ? -1 : 1) * Math.cos(a) * arch], [Math.sign(x), 0, 0], u, v);
      });
      for (let i = 1; i < ring.length; i++) b.face(hub, ring[i - 1], ring[i]);
    }
  }
  // The flat of the roof, and the floor from below
  const [wu, wv] = middle('white');
  const edge = W - 0.48;
  b.grid(1, 1, (i, j) => ({ at: [i ? -edge : edge, 3.045, j ? zFront : zRear], uv: [wu, wv] }));
  const [du, dv] = middle('gasket');
  b.grid(1, 1, (i, j) => ({ at: [i ? W - 0.5 : -W + 0.5, 0.32, j ? zFront : zRear], uv: [du, dv] }));

  roof(b, near);
  wheels(b, near);
  signs(b);
  outside(b, near);
  if (near) trimmings(b);
  return b.done();
}

/** The batteries and the machinery up there, behind long white covers. */
function roof(b: Builder, near: boolean): void {
  const [u, v] = middle('white');
  // From the outside up, over, and down on the inside
  const cut = near ? [[1.13, 2.9], [1.09, 3.08], [1.04, 3.2], [0.95, 3.285], [0.8, 3.315], [0.66, 3.3], [0.6, 3.22], [0.59, 3]] : [[1.13, 2.9], [1.04, 3.2], [0.8, 3.315], [0.59, 3.2], [0.59, 3]];
  const stops = near ? [[-3.0, 0], [-2.7, 0.16], [-2.35, 0.55], [-2.0, 0.88], [-1.7, 1], [2, 1], [5.5, 1], [5.75, 0.94], [5.9, 0.75], [5.96, 0.35], [5.98, 0.05]] : [[-3.0, 0], [-1.8, 1], [5.6, 1], [5.97, 0.2]];
  for (const s of [1, -1]) {
    b.grid(cut.length - 1, stops.length - 1, (i, j) => {
      const [x, y] = cut[s > 0 ? i : cut.length - 1 - i];
      const [z, tall] = stops[j];
      return { at: [s * x, y > 3 ? 3 + (y - 3) * tall : y, z], uv: [u, v] };
    });
    // Their far end
    const [z, tall] = stops[stops.length - 1];
    const hub = b.corner([s * 0.85, 3, z], [0, 0, 1], u, v);
    const rim = cut.map(([x, y]) => b.corner([s * x, y > 3 ? 3 + (y - 3) * tall : y, z], [0, 0, 1], u, v));
    for (let i = 1; i < rim.length; i++) s > 0 ? b.face(hub, rim[i - 1], rim[i]) : b.face(hub, rim[i], rim[i - 1]);
  }
  b.box('dark', [0, 3.09, 1.6], [1.16, 0.12, 8]);
  b.box('white', [0, 3.15, 2.6], [1.08, 0.2, 2.3]);
  if (!near) return;
  for (const z of [1.95, 2.6, 3.25]) b.plain('dark', new THREE.CylinderGeometry(0.24, 0.24, 0.03, 14).translate(0, 3.26, z));
  b.box('white', [0, 3.1, -0.6], [1.0, 0.14, 1.5]);
  b.box('white', [0, 3.07, -4.1], [0.66, 0.07, 0.66]);
  b.box('white', [0, 3.07, 5.2], [0.66, 0.1, 0.5]);
  // The tailpipe
  b.tube('dark', [-0.42, 3.0, 5.74], [-0.42, 3.3, 5.76], 0.075, 10);
  b.tube('gasket', [-0.42, 3.29, 5.76], [-0.42, 3.36, 5.86], 0.085, 10);
}

/** Tires with their rims: the ones in front bulge out, the ones in back are deep, as there are two of them. */
function wheels(b: Builder, near: boolean): void {
  for (const [k, z] of BUS.wheels.slice(0, 2).entries()) {
    const face = k === 0 ? [[0.3, 0.135], [0.285, 0.105], [0.262, 0.06], [0.2, 0.075], [0.15, 0.12], [0.1, 0.15], [0, 0.158]] : [[0.3, 0.135], [0.285, 0.09], [0.262, -0.03], [0.19, -0.05], [0.13, 0.03], [0.1, 0.095], [0, 0.1]];
    const tire = [[0.3, -0.15], [0.4, -0.15], [0.462, -0.135], [WHEEL, -0.1], [WHEEL, 0.1], [0.462, 0.135], [0.4, 0.15], [0.315, 0.145]];
    const profile = near ? [...tire, ...face] : [[WHEEL, -0.14], [WHEEL, 0.13], [0.3, 0.14], [0.262, k ? 0 : 0.07], [0, k ? 0.08 : 0.15]];
    const sides = near ? 28 : 12;
    const t = WHEELS[k];
    b.onWheel = k + 1;
    for (const s of [1, -1]) {
      b.grid(sides, profile.length - 1, (i, j) => {
        const a = (i / sides) * Math.PI * 2;
        const [r, out] = profile[j];
        const [sy, sz] = [Math.sin(a) * r, Math.cos(a) * r];
        return { at: [s * (BUS.wheelX + out), WHEEL + sy, z - s * sz], uv: [t.x + t.w / 2 + (sz / 0.5) * (t.w / 2), t.y + t.h / 2 - (sy / 0.5) * (t.h / 2)] };
      }, true);
    }
    b.onWheel = 0;
  }
}

/** The line it runs on, and its number: on the front, over the first window, and on the back. */
function signs(b: Builder): void {
  b.isSign = 1;
  const on = (t: Tile, u: number, v: number): [number, number] => [t.x + u * t.w, t.y + v * t.h];
  /** A sign that lies on the front or the back, from one place across to another, and between two heights. */
  const lay = ({ curve, wide }: typeof nose, t: Tile, from: number, to: number, low: number, high: number, steps: number): void => {
    const c = curve(0.022);
    b.grid(steps, 3, (i, j) => ({ at: c(0.5 + mix(from, to, i / steps) / wide, mix(low, high, j / 3)).at, uv: on(t, i / steps, 1 - j / 3) }));
  };
  lay(nose, SIGN.front, -1.05, 1.05, 2.48, 2.8, 16);
  lay(nose, SIGN.yellow, 0.25, 0.6, 0.86, 1.01, 3);
  lay(tail, SIGN.back, 0.2, 0.78, 2.64, 2.91, 4);
  lay(tail, SIGN.white, -0.86, -0.46, 2.66, 2.84, 3);
  // Over the first window on the right, and the number on both sides
  const flat = (x: number, from: number, to: number, low: number, high: number, t: Tile): void => b.grid(1, 1, (i, j) => ({ at: [x, j ? high : low, (x > 0 ? mix(to, from, i) : mix(from, to, i)) - HALF], uv: on(t, i, 1 - j) }));
  flat(W + 0.006, 1.82, 2.84, 2.13, 2.39, SIGN.side);
  for (const side of [1, -1]) {
    b.grid(1, 3, (i, j) => {
      const up = mix(2.63, 2.79, j / 3);
      return { at: [side * (W - inset(up) + 0.01), up, (side > 0 ? mix(2.86, 2.5, i) : mix(2.5, 2.86, i)) - HALF], uv: on(SIGN.white, i, 1 - j / 3) };
    });
  }
  b.isSign = 0;
}

/** Bumpers, mirrors and lamps: what gives it its outline. */
function outside(b: Builder, near: boolean): void {
  const [u, v] = middle('plastic');
  const steps = near ? 24 : 8;
  for (const [{ curve }, cut] of [
    [nose, [[0.3, 0.02], [0.33, 0.1], [0.42, 0.125], [0.56, 0.12], [0.62, 0.09], [0.66, 0]]],
    [tail, [[0.4, 0.02], [0.42, 0.09], [0.52, 0.115], [0.66, 0.11], [0.71, 0.08], [0.73, 0]]],
  ] as const) {
    const rows = near ? cut : [cut[0], cut[2], cut[3], cut[5]];
    const at = rows.map(([up, out]) => ({ up, c: curve(out) }));
    b.grid(steps, rows.length - 1, (i, j) => {
      const { up, c } = at[j];
      return { at: c(0.06 + (i / steps) * 0.88, up).at, uv: [u, v] };
    });
  }
  // On the right the mirror hangs from above, so that the driver sees the door. On the left it stands
  b.tube('black', [1.18, 2.64, -5.74], [1.54, 2.6, -6.06], 0.05, near ? 8 : 4);
  b.tube('black', [1.53, 2.62, -6.05], [1.53, 2.4, -6.05], 0.035, near ? 6 : 4);
  b.box('plastic', [1.53, 2.27, -6.05], [0.13, 0.36, 0.2], -0.2);
  b.box('plastic', [1.53, 1.99, -6.05], [0.12, 0.17, 0.18], -0.2);
  b.box('plastic', [-1.5, 1.78, -5.86], [0.13, 0.4, 0.2], 0.2);
  // Four lamps on each side in the back
  for (const s of [-1, 1]) {
    for (const [k, color] of (['lens', 'red', 'red', 'amber'] as const).entries()) {
      const at: P3 = [s * 1.13, 0.94 + k * 0.187, HALF - 0.052];
      if (near) b.plain('dark', new THREE.CylinderGeometry(0.082, 0.082, 0.03, 16).rotateX(Math.PI / 2).translate(...at));
      b.plain(color, new THREE.CylinderGeometry(0.052, 0.066, 0.045, near ? 14 : 6).rotateX(Math.PI / 2).translate(at[0], at[1], at[2] + 0.012));
    }
  }
}

/** Small things that are only seen up close. */
function trimmings(b: Builder): void {
  // Where the windshield is, at a place across and a height
  const glass = (x: number, up: number, out: number): P3 => [x, up, -HALF + NOSE.deep - (1 - Math.abs(x / W) ** NOSE.square) ** (1 / NOSE.square) * (along(LEAN, up) + out)];
  for (const s of [-1, 1]) {
    // Wipers, parked at a slant
    b.tube('gasket', glass(s * 0.16, 1.24, 0.03), glass(s * 0.5, 1.78, 0.045), 0.014, 5);
    b.tube('gasket', glass(s * 0.34, 1.36, 0.03), glass(s * 0.6, 2.16, 0.03), 0.012, 5);
  }
  // The arm of the left mirror
  b.tube('plastic', [-1.27, 1.5, -5.72], [-1.5, 1.6, -5.86], 0.02);
  b.tube('plastic', [-1.27, 1.95, -5.72], [-1.5, 1.95, -5.86], 0.02);
  // The rack for two bicycles, folded up
  const z = -HALF - 0.17;
  b.box('plastic', [0, 0.5, z + 0.02], [0.62, 0.11, 0.1]);
  for (const [y, out, wide] of [[0.7, 0.05, 0.86], [0.78, -0.03, 0.8], [1.12, 0.04, 0.72], [1.18, -0.02, 0.66]]) b.tube('steel', [-wide, y, z - out], [wide, y, z - out], 0.013);
  for (const [y, out, wide] of [[0.7, 0.05, 0.86], [1.12, 0.04, 0.72]]) for (const s of [-1, 1]) b.tube('steel', [s * wide, y, z - out], [s * (wide - 0.06), y + 0.07, z - out + 0.07], 0.013);
  for (const x of [-0.24, 0.24]) b.tube('steel', [x, 0.5, z], [x, 1.18, z - 0.01], 0.017);
  for (const x of [-0.5, 0.5]) b.tube('steel', [x, 0.7, z - 0.05], [x, 1.12, z - 0.04], 0.01);
  // Lamps that say how wide and how high it is
  const top = nose.curve(0.012);
  for (const q of [-0.16, 0, 0.16, -1.05, 1.05]) {
    const { at } = top(0.5 + q / nose.wide, 2.925);
    b.box('amber', at, [0.11, 0.035, 0.05], q * 0.25);
  }
  // Handles and the frame around the doors
  for (const [from, to] of [[0.46, 1.58], [6.92, 7.95]]) {
    for (const at of [from, (from + to) / 2, to]) b.box('gasket', [W + 0.004, 1.4, at - HALF], [0.02, 2.08, 0.025]);
    b.box('plastic', [W + 0.02, 0.31, (from + to) / 2 - HALF], [0.06, 0.04, to - from]);
  }
  // Mud flaps
  for (const at of BUS.wheels.slice(0, 2)) for (const s of [-1, 1]) b.box('rubber', [s * 1.1, 0.32, at + 0.66], [0.3, 0.3, 0.02]);
}

export interface Bus {
  near: THREE.BufferGeometry;
  far: THREE.BufferGeometry;
  material: THREE.MeshStandardMaterial;
}

export function buildBus(): Bus {
  const { map, feel, light } = paintBus({ front: nose.wide, back: tail.wide });
  const material = new THREE.MeshStandardMaterial({ map, roughnessMap: feel, metalnessMap: feel, roughness: 1, metalness: 1, envMapIntensity: 1.25, emissiveMap: light, emissive: 0xffffff, emissiveIntensity: 0 });
  return { near: shape(true), far: shape(false), material };
}

/** Which of the lines a bus runs on, by its number from 0 to 1: the same for everyone. */
export const lineOf = (look: number): number => Math.floor(((look * 613) % 1) * LINES.length);

/** Shows each bus with the signs of its own line. It has the number of that in `line`. */
export function addSigns(shader: { vertexShader: string }): void {
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', '#include <common>\nattribute float shifts;\nattribute float line;')
    .replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
      {
        float down = shifts * line * ${(STEP / SIZE).toFixed(6)};
        vMapUv.y -= down;
        vRoughnessMapUv.y -= down;
        vMetalnessMapUv.y -= down;
        vEmissiveMapUv.y -= down;
      }`
    );
}
