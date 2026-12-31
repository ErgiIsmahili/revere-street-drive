import * as THREE from 'three';
import { addMirroredSky } from './mirrorSky';
import { addMotion } from './npcVehicleFleet';
import { BODY, BOX_END, BOX_SIDE, CAB_FRONT, CAB_SIDE, DRIVERS, GATE, HOOD_FRONT, HOOD_GLASS, HOOD_SIDE, NEXT, NUMBER, NUMBERS, PACK, type Plain, REAR, ROOF, RUBBLE, SIZE, SLOGAN, STEP, WHEELS, paintTrucks, swatch } from './truckPicture';
import { Builder as Shape, type P3, type Tile } from './vehicleKit';

/**
 * The trucks of a company that takes the trash, by what one sees of them on photos of such trucks: with a flat cab and a
 * hopper in the back, the same behind a hood, one that is loaded from the side, and one that carries a container. Also a
 * container on its own. Their nose is at -z like the cars'. All are drawn from one picture (truckPicture.ts).
 */

export type TruckKind = 'rear' | 'hood' | 'side' | 'roll' | 'box';
export const KINDS: readonly TruckKind[] = ['rear', 'hood', 'side', 'roll', 'box'];
/** Those that are out on the streets, and how often each of them is seen. */
export const OUT: readonly { kind: Exclude<TruckKind, 'box'>; often: number; white: number }[] = [
  { kind: 'rear', often: 0.45, white: 0.1 },
  { kind: 'hood', often: 0.2, white: 0.85 },
  { kind: 'side', often: 0.2, white: 0.15 },
  { kind: 'roll', often: 0.15, white: 0 },
];
/** Where their axles and lamps are, as for the cars in npcVehicleFleet.ts: the front axle and the first of two in the back, and how far behind that the second is. */
export const TRUCK: Record<Exclude<TruckKind, 'box'>, { wheels: [front: number, rear: number, up: number, out: number]; tandem: number; head: readonly number[]; tail: readonly number[] }> = {
  rear: { wheels: [-3.33, 1.15, 0.52, 1.06], tandem: 1.27, head: [0.77, 1.22, -5.0], tail: [1.02, 0.9, 4.93] },
  hood: { wheels: [-4.03, 1.15, 0.52, 1.06], tandem: 1.27, head: [0.62, 1.26, -4.95], tail: [1.02, 0.9, 4.93] },
  side: { wheels: [-3.33, 2.0, 0.52, 1.06], tandem: 1.3, head: [0.77, 1.22, -5.0], tail: [1.02, 0.96, 5.1] },
  roll: { wheels: [-4.03, 1.9, 0.52, 1.06], tandem: 1.3, head: [0.62, 1.26, -4.95], tail: [1.02, 0.81, 4.87] },
};
const axles = (kind: Exclude<TruckKind, 'box'>): { front: number; rear: readonly number[] } => {
  const { wheels: [front, first], tandem } = TRUCK[kind];
  return { front, rear: [first, first + tandem] };
};
type Builder = Shape<Plain>;
type Pt = [number, number];

const W = 1.24;
const FRONT = -4.95;
const WHEEL = 0.52;
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Where a place on a side is in its piece of the picture: along from `z0` to `z1`, and from `low` up to `high`. */
const onto = (t: Tile, z0: number, z1: number, low: number, high: number) => (z: number, y: number): Pt => [t.x + THREE.MathUtils.clamp((z - z0) / (z1 - z0), 0.002, 0.998) * t.w, t.y + THREE.MathUtils.clamp((high - y) / (high - low), 0.004, 0.996) * t.h];
const middle = (name: Plain): Pt => [swatch(name).x + swatch(name).w / 2, swatch(name).y + swatch(name).h / 2];

/** Four corners, as seen by whoever looks at it: low left, low right, high right, high left. */
function quad(b: Builder, corners: [P3, P3, P3, P3], uv: [Pt, Pt, Pt, Pt] | Plain): void {
  const c = [0, 1, 3, 2];
  b.grid(1, 1, (i, j) => ({ at: corners[c[j * 2 + i]], uv: typeof uv === 'string' ? middle(uv) : uv[c[j * 2 + i]] }));
}
const flat = (t: Tile): [Pt, Pt, Pt, Pt] => [[t.x + 1, t.y + t.h - 1], [t.x + t.w - 1, t.y + t.h - 1], [t.x + t.w - 1, t.y + 1], [t.x + 1, t.y + 1]];

/** An even surface on one side of the truck (1 is the right one) from an outline of [z, up], seen from the outside. */
function plate(b: Builder, side: number, x: number, outline: readonly Pt[], uv: (z: number, y: number) => Pt, inward = false): void {
  const out = inward ? -side : side;
  const ids = outline.map(([z, y]) => b.corner([side * x, y, z], [out, 0, 0], ...uv(z, y)));
  for (const [i, j, k] of THREE.ShapeUtils.triangulateShape(outline.map(([z, y]) => new THREE.Vector2(z, y)), [])) {
    const [p, q, r] = [outline[i], outline[j], outline[k]];
    const left = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]) > 0;
    if (left === out > 0) b.face(ids[i], ids[k], ids[j]);
    else b.face(ids[i], ids[j], ids[k]);
  }
}

/** From one side to the other along a line of [z, up] that is looked at from above or behind, going up or to the front. */
function across(b: Builder, half: number, line: readonly Pt[], color: Plain): void {
  const uv = middle(color);
  for (let k = 1; k < line.length; k++) {
    const [[z0, y0], [z1, y1]] = [line[k - 1], line[k]];
    b.grid(1, 1, (i, j) => ({ at: [i ? half : -half, j ? y1 : y0, j ? z1 : z0], uv }));
  }
}

function wheels(b: Builder, near: boolean, front: number, rear: readonly number[]): void {
  for (const [k, z] of [front, ...rear].entries()) {
    const back = k > 0;
    b.onWheel = k + 1;
    const face = back ? [[0.32, 0.135], [0.3, 0.09], [0.275, -0.04], [0.19, -0.05], [0.13, 0.03], [0.1, 0.09], [0, 0.095]] : [[0.32, 0.135], [0.3, 0.105], [0.275, 0.05], [0.2, 0.065], [0.15, 0.11], [0.1, 0.14], [0, 0.148]];
    const tire = [[0.32, -0.15], [0.43, -0.15], [0.495, -0.135], [WHEEL, -0.1], [WHEEL, 0.1], [0.495, 0.135], [0.43, 0.15], [0.335, 0.145]];
    // Two tires next to each other in the back
    const deep = back ? 0.62 : 0.26;
    const profile = near ? [[0, -deep], [WHEEL * 0.97, -deep], ...tire.slice(2), ...face] : [[0, -deep], [WHEEL, -deep], [WHEEL, 0.13], [0.32, 0.14], [0.27, back ? -0.01 : 0.06], [0, back ? 0.07 : 0.13]];
    const sides = near ? 22 : 9;
    const t = WHEELS[back ? 1 : 0];
    for (const s of [1, -1]) {
      b.grid(sides, profile.length - 1, (i, j) => {
        const a = (i / sides) * Math.PI * 2;
        const [r, out] = profile[j];
        const [sy, sz] = [Math.sin(a) * r, Math.cos(a) * r];
        return { at: [s * (1.06 + out), WHEEL + sy, z - s * sz], uv: [t.x + t.w / 2 + (sz / 0.54) * (t.w / 2), t.y + t.h / 2 - (sy / 0.54) * (t.h / 2)] };
      }, true);
    }
  }
  b.onWheel = 0;
}

/** The frame, what hangs on it, and mud flaps. */
function chassis(b: Builder, near: boolean, end: number, rear: readonly number[]): void {
  b.box('dark', [0, 0.95, (FRONT + end) / 2 + 0.2], [0.94, 0.3, end - FRONT - 0.7]);
  if (!near) {
    b.box('dark', [0, 0.8, -1.4], [2.1, 0.5, 1.4]);
    return;
  }
  for (const z of rear) b.tube('dark', [-0.9, WHEEL, z], [0.9, WHEEL, z], 0.12, 8);
  b.plain('steel', new THREE.CylinderGeometry(0.31, 0.31, 1.25, 14).rotateX(Math.PI / 2).translate(-0.92, 0.76, -1.35));
  for (const z of [-1.7, -1.0]) b.plain('black', new THREE.CylinderGeometry(0.325, 0.325, 0.06, 14).rotateX(Math.PI / 2).translate(-0.92, 0.76, z));
  b.box('black', [0.95, 0.78, -1.55], [0.5, 0.56, 0.75]);
  b.box('steel', [0.95, 0.47, -1.55], [0.52, 0.04, 0.75]);
  b.box('plastic', [0.92, 0.75, -0.8], [0.5, 0.4, 0.5]);
  for (const s of [1, -1]) {
    b.box('rubber', [s * 1.0, 0.5, rear[0] - 0.68], [0.5, 0.72, 0.025]);
    b.box('rubber', [s * 1.0, 0.5, rear[rear.length - 1] + 0.68], [0.5, 0.66, 0.025]);
  }
}

function fender(b: Builder, near: boolean, z: number, color: Plain, half: number, wide: number): void {
  const n = near ? 9 : 4;
  for (const s of [1, -1]) {
    b.grid(n, 1, (i, j) => {
      const a = mix(-0.12, Math.PI + 0.12, i / n);
      return { at: [s * (half - (j ? 0 : wide)), WHEEL + Math.sin(a) * 0.62, z - s * Math.cos(a) * 0.62], uv: middle(color) };
    });
    // Its edge
    b.grid(n, 1, (i, j) => {
      const a = mix(-0.12, Math.PI + 0.12, i / n);
      const r = j ? 0.62 : 0.56;
      return { at: [s * half, WHEEL + Math.sin(a) * r, z + s * Math.cos(a) * r], uv: middle(color) };
    });
  }
}

function mirrors(b: Builder, z: number, x: number, up: number): void {
  for (const s of [1, -1]) {
    b.tube('steel', [s * (x - 0.28), up + 0.34, z + 0.12], [s * x, up + 0.3, z], 0.018, 5);
    b.tube('steel', [s * (x - 0.28), up - 0.42, z + 0.12], [s * x, up - 0.36, z], 0.018, 5);
    b.tube('steel', [s * x, up - 0.38, z], [s * x, up + 0.32, z], 0.018, 5);
    b.box('black', [s * x, up + 0.05, z], [0.2, 0.42, 0.09], s * 0.15);
    b.box('black', [s * x, up - 0.27, z], [0.19, 0.17, 0.09], s * 0.15);
  }
}

/** A cab without a hood: the driver sits before the front wheels. */
function flatCab(b: Builder, near: boolean): number {
  const [side, face] = [onto(CAB_SIDE, FRONT, FRONT + 1.9, 0.75, 3.05), (x: number, y: number): Pt => [CAB_FRONT.x + CAB_FRONT.w / 2 - x * 200, CAB_FRONT.y + (3.05 - y) * 200]];
  const back = FRONT + 1.9;
  const X = 1.175;
  const ups = near ? [0.75, 1.7, 2.3, 2.78, 2.93, 3.02] : [0.75, 1.7, 3.0];
  const lean = (y: number): number => Math.max(0, y - 1.7) * 0.11 + (y > 2.9 ? (y - 2.9) * 1.1 : 0);
  const tuck = (y: number): number => (y > 2.78 ? (y - 2.78) * 0.42 : 0);
  // The front, and around its corners to the doors
  b.grid(near ? 8 : 2, ups.length - 1, (i, j) => {
    const [x, y] = [mix(1, -1, i / (near ? 8 : 2)) * 1.04, ups[j]];
    return { at: [x, y, FRONT + 0.05 * Math.abs(x) ** 2 + lean(y)], uv: face(x * 1.02, y) };
  });
  for (const s of [1, -1]) {
    const line: Pt[] = [[1.04, FRONT + 0.055], [1.135, FRONT + 0.12], [X, FRONT + 0.26], [X, back]];
    const list = s > 0 ? line.slice().reverse() : line;
    b.grid(list.length - 1, ups.length - 1, (i, j) => {
      const [[x, z], y] = [list[i], ups[j]];
      const zz = z + lean(y) * (z > FRONT + 0.3 ? 0 : 1);
      return { at: [s * (x - tuck(y)), y, zz], uv: side(z, y) };
    });
  }
  b.box('red', [0, 3.0, FRONT + 1.05], [2.06, 0.07, 1.62]);
  quad(b, [[-X, 0.75, back], [X, 0.75, back], [X - 0.1, 3.02, back], [-X + 0.1, 3.02, back]], 'red');
  b.box('plastic', [0, 0.56, FRONT + 0.02], [2.42, 0.36, 0.34]);
  fender(b, near, FRONT + 1.62, 'black', 1.24, 0.34);
  if (!near) return back;
  b.box('steel', [0, 0.79, FRONT - 0.02], [2.3, 0.03, 0.3]);
  for (const x of [-0.95, 0.95]) b.box('lens', [x, 0.58, FRONT - 0.16], [0.2, 0.1, 0.03]);
  for (const x of [-0.86, -0.28, 0, 0.28, 0.86]) b.box('amber', [x, 3.06, FRONT + 0.38], [0.13, 0.05, 0.08]);
  b.box('lens', [0.3, 3.12, FRONT + 1.15], [0.55, 0.17, 0.5]);
  mirrors(b, FRONT + 0.2, 1.42, 2.18);
  for (const s of [1, -1]) {
    b.box('steel', [s * 1.14, 0.5, FRONT + 0.72], [0.22, 0.04, 0.5]);
    b.box('black', [s * 1.17, 0.68, FRONT + 0.72], [0.04, 0.34, 0.56]);
    b.tube('black', [s * 0.12, 1.86, FRONT + 0.0], [s * 0.62, 2.5, FRONT + 0.08], 0.014, 4);
    b.tube('steel', [s * 1.21, 1.2, FRONT + 1.4], [s * 1.21, 2.3, FRONT + 1.4], 0.016, 5);
  }
  return back;
}

/** A cab behind a hood. */
function hoodCab(b: Builder, near: boolean): number {
  const side = onto(HOOD_SIDE, FRONT, FRONT + 2.4, 0.9, 2.9);
  const [glass, back] = [FRONT + 1.3, FRONT + 2.45];
  // The hood gets wider and higher toward the glass, round at its edges
  const ring: Pt[] = near ? [[1, 0], [1.02, 0.45], [0.98, 0.72], [0.84, 0.91], [0.6, 0.98], [0, 1], [-0.6, 0.98], [-0.84, 0.91], [-0.98, 0.72], [-1.02, 0.45], [-1, 0]] : [[1, 0], [1, 0.8], [0.7, 1], [-0.7, 1], [-1, 0.8], [-1, 0]];
  const ribs: [number, number, number][] = [[FRONT + 0.06, 0.8, 0.66], [FRONT + 0.2, 0.86, 0.78], [FRONT + 0.7, 0.9, 0.86], [glass + 0.05, 0.98, 0.98]];
  b.grid(ribs.length - 1, ring.length - 1, (i, j) => {
    const [z, half, tall] = ribs[ribs.length - 1 - i];
    const [x, up] = ring[j];
    const at: P3 = [x * half, 0.95 + up * tall, z];
    return { at, uv: side(z, at[1]) };
  });
  quad(b, [[0.8, 0.95, FRONT + 0.06], [-0.8, 0.95, FRONT + 0.06], [-0.72, 1.6, FRONT + 0.06], [0.72, 1.6, FRONT + 0.06]], flat(HOOD_FRONT));
  // The cab
  const X = 1.1;
  const outline: Pt[] = [[glass - 0.02, 0.9], [back, 0.9], [back, 2.82], [glass + 0.44, 2.82], [glass + 0.02, 1.9]];
  for (const s of [1, -1]) plate(b, s, X, outline, side);
  quad(b, [[X, 1.88, glass], [-X, 1.88, glass], [-X, 2.82, glass + 0.44], [X, 2.82, glass + 0.44]], flat(HOOD_GLASS));
  quad(b, [[X, 0.9, glass], [-X, 0.9, glass], [-X, 1.88, glass], [X, 1.88, glass]], 'red');
  quad(b, [[-X, 0.9, back], [X, 0.9, back], [X, 2.82, back], [-X, 2.82, back]], 'red');
  b.box('red', [0, 2.84, (glass + 0.42 + back) / 2], [2.18, 0.08, back - glass - 0.38]);
  b.box('dark', [0, 0.98, FRONT + 0.7], [1.5, 0.3, 1.2]);
  b.box('plastic', [0, 0.62, FRONT + 0.05], [2.36, 0.32, 0.3]);
  fender(b, near, FRONT + 0.92, 'red', 1.22, 0.4);
  if (!near) return back;
  for (const s of [1, -1]) {
    b.box('steel', [s * 1.06, 0.62, glass + 0.5], [0.34, 0.04, 0.7]);
    b.box('black', [s * 1.1, 0.42, glass + 0.5], [0.24, 0.04, 0.66]);
    b.tube('black', [s * 0.1, 1.96, glass - 0.01], [s * 0.5, 2.5, glass + 0.27], 0.013, 4);
  }
  for (const x of [-0.8, -0.26, 0, 0.26, 0.8]) b.box('amber', [x, 2.9, glass + 0.52], [0.13, 0.05, 0.08]);
  mirrors(b, glass + 0.16, 1.38, 2.2);
  return back;
}

/** Between the cab and the body: exhaust, air filter, and the pump. */
function behindCab(b: Builder, z: number): void {
  b.box('dark', [0, 1.35, z + 0.14], [1.7, 0.6, 0.24]);
  b.tube('steel', [0.98, 1.1, z + 0.16], [0.98, 3.1, z + 0.16], 0.085, 10);
  b.tube('worn', [0.98, 3.1, z + 0.16], [0.98, 3.55, z + 0.16], 0.055, 8);
  b.tube('black', [-0.95, 1.6, z + 0.17], [-0.95, 2.9, z + 0.17], 0.13, 10);
  b.plain('black', new THREE.CylinderGeometry(0.2, 0.2, 0.14, 12).translate(-0.95, 2.96, z + 0.17));
}

/** The closed body from `z0` to `z1`: straight sides that round into the roof. */
function body(b: Builder, near: boolean, z0: number, z1: number, high: number, t: Tile, low: number, long: number): void {
  b.isSign = 1;
  const side = onto(t, z0, z0 + long, low, high);
  const section: Pt[] = near ? [[W - 0.03, low], [W, low + 0.2], [W, high - 0.44], [W - 0.05, high - 0.22], [W - 0.17, high - 0.07], [W - 0.36, high]] : [[W, low], [W, high - 0.35], [W - 0.32, high]];
  for (const s of [1, -1]) {
    b.grid(1, section.length - 1, (i, j) => {
      const z = (s > 0 ? i === 0 : i === 1) ? z1 : z0;
      const [x, y] = section[j];
      return { at: [s * x, y, z], uv: side(z0 + ((z - z0) / (z1 - z0)) * long, y) };
    });
    const top = section[section.length - 1][0];
    const u = (z: number): number => ROOF.x + ((z - z0) / (z1 - z0)) * (ROOF.w - 4) + 2;
    b.grid(1, 1, (i, j) => {
      const x = (s > 0 ? i : 1 - i) * top;
      const z = j ? z0 : z1;
      return { at: [s * x, high + (i === (s > 0 ? 0 : 1) ? 0.03 : 0), z], uv: [u(z), ROOF.y + 2 + (x / top) * (ROOF.h - 6)] };
    });
  }
  const wall: Pt[] = [...section, ...section.slice().reverse().map(([x, y]): Pt => [-x, y])];
  for (const [z, face] of [[z0, -1], [z1, 1]]) {
    const ids = wall.map(([x, y]) => b.corner([x, y, z], [0, 0, face], ...middle('paint')));
    for (let k = 1; k < ids.length - 1; k++) {
      if (face > 0) b.face(ids[0], ids[k], ids[k + 1]);
      else b.face(ids[0], ids[k + 1], ids[k]);
    }
  }
  b.isSign = 0;
  b.box('dark', [0, low - 0.05, (z0 + z1) / 2], [1.5, 0.12, z1 - z0]);
}

/** The slogan on both sides, and a number on the doors. */
function words(b: Builder, z: number, up: number, long: number, door: P3): void {
  const tall = (long * SLOGAN.h) / SLOGAN.w;
  for (const s of [1, -1]) {
    const at = (a: number, y: number, xx: number, zz: number): P3 => [s * xx, y, zz - s * a];
    quad(b, [at(-long / 2, up - tall / 2, W + 0.012, z), at(long / 2, up - tall / 2, W + 0.012, z), at(long / 2, up + tall / 2, W + 0.012, z), at(-long / 2, up + tall / 2, W + 0.012, z)], flat(SLOGAN));
    b.isSign = 2;
    quad(b, [at(-0.16, door[1] - 0.07, door[0], door[2]), at(0.16, door[1] - 0.07, door[0], door[2]), at(0.16, door[1] + 0.07, door[0], door[2]), at(-0.16, door[1] + 0.07, door[0], door[2])], flat(NUMBER));
    b.isSign = 0;
  }
}

/** The back that takes the trash: a hopper at the height of one's belt, and the steel that pushes it in. */
function tailgate(b: Builder, near: boolean): void {
  const z0 = 2.1;
  const outline: Pt[] = [[z0, 1.12], [2.7, 0.84], [3.5, 0.7], [4.72, 0.66], [4.84, 1.02], [4.84, 1.78], [4.62, 2.26], [3.2, 3.36], [2.75, 3.5], [z0, 3.46]];
  const at = onto(GATE, 2.05, 5.05, 0.62, 3.52);
  b.isSign = 1;
  for (const s of [1, -1]) plate(b, s, W, outline, at);
  // Its upper side, from the back to the front
  across(b, W, [[4.62, 2.26], [3.2, 3.36], [2.75, 3.5], [z0, 3.46]], 'paint');
  across(b, W, [[4.72, 0.66], [4.84, 1.02]], 'paint');
  for (const s of [1, -1]) quad(b, [[s > 0 ? 1.1 : -W, 1.02, 4.84], [s > 0 ? W : -1.1, 1.02, 4.84], [s > 0 ? W : -1.1, 1.78, 4.84], [s > 0 ? 1.1 : -W, 1.78, 4.84]], 'paint');
  for (const s of [1, -1]) quad(b, [[s > 0 ? 1.1 : -W, 1.78, 4.84], [s > 0 ? W : -1.1, 1.78, 4.84], [s > 0 ? W : -1.1, 2.26, 4.62], [s > 0 ? 1.1 : -W, 2.26, 4.62]], 'paint');
  b.isSign = 0;
  // Into the hopper
  for (const s of [1, -1]) plate(b, s, 1.1, [[3.4, 0.8], [4.84, 1.02], [4.84, 1.78], [4.62, 2.26], [3.4, 2.3]], () => middle('dark'), true);
  across(b, 1.1, [[4.84, 1.02], [4.5, 0.9], [4.1, 0.92], [3.75, 1.12], [3.6, 1.45]], 'worn');
  quad(b, [[-1.1, 1.45, 3.6], [1.1, 1.45, 3.6], [1.1, 2.26, 4.55], [-1.1, 2.26, 4.55]], 'worn');
  quad(b, [[-1.1, 2.26, 4.54], [1.1, 2.26, 4.54], [1.1, 2.26, 4.63], [-1.1, 2.26, 4.63]], 'dark');
  // Lamps below the lip
  quad(b, [[-1.16, 0.68, 4.85], [1.16, 0.68, 4.85], [1.16, 1.0, 4.87], [-1.16, 1.0, 4.87]], flat(REAR));
  if (!near) return;
  b.tube('steel', [-1.14, 1.03, 4.86], [1.14, 1.03, 4.86], 0.045, 7);
  b.box('worn', [0, 1.62, 3.95], [2.14, 0.07, 0.09]);
  for (const s of [1, -1]) {
    // What lifts it, and what pushes
    b.tube('dark', [s * 1.31, 1.2, 2.3], [s * 1.31, 2.42, 2.62], 0.075, 8);
    b.tube('steel', [s * 1.31, 2.4, 2.62], [s * 1.31, 3.2, 2.82], 0.04, 6);
    b.box('dark', [s * 1.29, 1.2, 2.28], [0.14, 0.2, 0.24]);
    b.box('dark', [s * 1.29, 3.24, 2.84], [0.14, 0.2, 0.22]);
    b.tube('dark', [s * 1.3, 2.95, 3.45], [s * 1.3, 2.05, 4.25], 0.06, 7);
    b.tube('steel', [s * 1.3, 2.05, 4.25], [s * 1.3, 1.62, 4.62], 0.034, 6);
    // Where the crew stands and holds on
    b.box('worn', [s * 0.92, 0.42, 5.0], [0.56, 0.04, 0.36]);
    for (const x of [0.7, 1.14]) b.box('black', [s * x, 0.56, 4.84], [0.06, 0.3, 0.1]);
    b.tube('amber', [s * 1.3, 1.3, 4.72], [s * 1.3, 2.0, 4.66], 0.018, 5);
    b.box('lamp', [s * 1.02, 2.46, 4.45], [0.2, 0.1, 0.06]);
    b.tube('black', [s * 0.2, 3.54, -1.9], [s * 0.2, 3.56, 2.7], 0.026, 5);
    b.tube('black', [s * 0.2, 3.56, 2.7], [s * 1.2, 3.42, 2.86], 0.026, 5);
  }
  // On top of it: a frame, lamps and what turns when it backs up
  b.box('black', [0, 3.46, 3.24], [1.7, 0.12, 0.12]);
  for (const x of [-0.7, -0.35, 0.35, 0.7]) b.box('lamp', [x, 3.46, 3.31], [0.16, 0.07, 0.03]);
  b.plain('amber', new THREE.CylinderGeometry(0.07, 0.08, 0.14, 10).translate(0, 3.6, 3.24));
  for (const x of [-0.55, 0, 0.55]) b.tube('worn', [x, 3.4, 3.22], [x, 2.36, 4.56], 0.05, 5);
  b.box('worn', [0, 2.9, 3.86], [1.7, 0.12, 0.16]);
}

/** One that is loaded from its right side: an open hopper behind the cab, an arm, and a long body. */
function packer(b: Builder, near: boolean, cab: number): number {
  const [z0, z1, end] = [cab + 0.4, cab + 1.75, 4.75];
  const rim: Pt[] = [[z0, 1.12], [z1, 1.12], [z1, 3.0], [z0 + 0.5, 2.62], [z0, 2.55]];
  b.isSign = 1;
  for (const s of [1, -1]) {
    plate(b, s, W, rim, () => middle('paint'));
    plate(b, s, W - 0.08, rim, () => middle('paint'), true);
    b.tube('paint', [s * (W - 0.04), 2.56, z0], [s * (W - 0.04), 3.0, z1], 0.05, 5);
  }
  quad(b, [[W, 1.12, z0], [-W, 1.12, z0], [-W, 2.55, z0], [W, 2.55, z0]], 'paint');
  quad(b, [[-W, 1.12, z0 + 0.06], [W, 1.12, z0 + 0.06], [W, 2.55, z0 + 0.06], [-W, 2.55, z0 + 0.06]], 'paint');
  b.isSign = 0;
  across(b, W - 0.08, [[z1, 1.3], [z0 + 0.06, 1.5]], 'inside');
  body(b, near, z1, end, 3.24, PACK, 1.12, 6.3);
  quad(b, [[W - 0.15, 1.3, z1 - 0.012], [-W + 0.15, 1.3, z1 - 0.012], [-W + 0.15, 2.7, z1 - 0.012], [W - 0.15, 2.7, z1 - 0.012]], 'inside');
  // The door in the back
  b.isSign = 1;
  b.box('paint', [0, 2.14, end + 0.14], [2.46, 2.0, 0.24]);
  if (near) for (const x of [-0.8, 0, 0.8]) b.box('paint', [x, 2.14, end + 0.29], [0.12, 1.96, 0.08]);
  b.isSign = 0;
  quad(b, [[-1.16, 0.74, end + 0.3], [1.16, 0.74, end + 0.3], [1.16, 1.06, end + 0.3], [-1.16, 1.06, end + 0.3]], flat(REAR));
  b.box('black', [0, 0.9, end + 0.14], [2.36, 0.34, 0.3]);
  if (!near) return end;
  for (const s of [1, -1]) {
    b.tube('dark', [s * 1.3, 1.5, end - 1.3], [s * 1.3, 2.9, end - 0.15], 0.06, 7);
    b.tube('steel', [s * 1.3, 2.9, end - 0.15], [s * 1.3, 3.1, end + 0.1], 0.035, 6);
    b.box('lamp', [s * 0.95, 3.0, end + 0.28], [0.24, 0.1, 0.05]);
  }
  b.plain('amber', new THREE.CylinderGeometry(0.07, 0.08, 0.14, 10).translate(0, 3.34, end - 0.2));
  // The arm, folded away
  const m = (z0 + z1) / 2 - 0.1;
  b.box('black', [1.34, 1.3, m], [0.2, 0.3, 0.9]);
  b.box('worn', [1.36, 1.9, m - 0.2], [0.14, 1.3, 0.16]);
  b.box('worn', [1.36, 1.9, m + 0.2], [0.14, 1.3, 0.16]);
  b.box('black', [1.42, 1.55, m], [0.14, 0.26, 0.6]);
  for (const z of [-0.42, 0.42]) b.tube('black', [1.45, 1.55, m + z * 0.7], [1.5, 1.5, m + z], 0.05, 6);
  return end;
}

/** A container that is open on top, with ribs around it, and what is in it. */
function container(b: Builder, near: boolean, z0: number, z1: number, low: number, seed: number): void {
  const [half, high] = [1.18, low + 1.62];
  const side = onto(BOX_SIDE, z0, z1, low, high);
  for (const s of [1, -1]) {
    plate(b, s, half, [[z0, low], [z1, low], [z1, high], [z0, high]], side);
    plate(b, s, half - 0.06, [[z0, low], [z1, low], [z1, high], [z0, high]], () => middle('inside'), true);
    b.box('rust', [s * (half - 0.01), high, (z0 + z1) / 2], [0.14, 0.12, z1 - z0 + 0.06]);
    b.box('rust', [s * (half - 0.01), low + 0.08, (z0 + z1) / 2], [0.12, 0.16, z1 - z0 + 0.04]);
    if (near) for (let k = 0; k <= 9; k++) b.box('rust', [s * (half + 0.03), (low + high) / 2, mix(z0 + 0.06, z1 - 0.06, k / 9)], [0.09, 1.5, 0.09]);
  }
  for (const [z, f] of [[z0, -1], [z1, 1]]) {
    quad(b, [[-f * half, low, z], [f * half, low, z], [f * half, high, z], [-f * half, high, z]], flat(BOX_END));
    quad(b, [[f * half, low, z - f * 0.06], [-f * half, low, z - f * 0.06], [-f * half, high, z - f * 0.06], [f * half, high, z - f * 0.06]], 'inside');
    b.box('rust', [0, high, z], [half * 2, 0.12, 0.1]);
    if (near) for (const x of [-0.6, 0, 0.6]) b.box('rust', [x, (low + high) / 2, z + f * 0.04], [0.09, 1.5, 0.08]);
  }
  const [n, m] = near ? [7, 14] : [2, 4];
  const bump = (i: number, j: number): number => (Math.sin(i * 12.9898 + j * 78.233 + seed) * 43758.5453) % 1;
  b.grid(n, m, (i, j) => ({ at: [mix(-half + 0.05, half - 0.05, i / n), low + 0.95 + (i === 0 || i === n || j === 0 || j === m ? -0.2 : bump(i, j) * 0.26), mix(z1 - 0.06, z0 + 0.06, j / m)], uv: [RUBBLE.x + 4 + (j / m) * (RUBBLE.w - 8), RUBBLE.y + 4 + (i / n) * (RUBBLE.h - 8)] }));
}

/** The driver, seen through the windshield and the window next to him. */
function driver(b: Builder, flatOne: boolean): void {
  const [t, s] = flatOne ? DRIVERS.flat : DRIVERS.hood;
  if (flatOne) {
    // Just in front of the glass, which bulges and leans
    b.grid(4, 2, (i, j) => {
      const up = mix(1.84, 2.76, j / 2);
      const x = -mix(0.03, mix(1.03, 0.95, j / 2), i / 4);
      return { at: [x, up, FRONT - 0.014 + 0.05 * x * x + (up - 1.7) * 0.11], uv: [t.x + (-x - 0.03) * 200, t.y + (2.76 - up) * 200] };
    });
    plate(b, -1, 1.187, [[0.36, 1.92], [0.62, 1.86], [1.2, 1.86], [1.2, 2.74], [0.4, 2.72]].map(([z, y]): Pt => [z + FRONT, y]), (z, y) => [s.x + (z - FRONT - 0.34) * 200, s.y + (2.76 - y) * 200]);
    return;
  }
  const at = (px: number, py: number): P3 => {
    const up = 1 - py / 170;
    return [1.1 - (px / 400) * 2.2, 1.88 + up * 0.94 + 0.006, FRONT + 1.3 + up * 0.44 - 0.012];
  };
  const uv = (px: number, py: number): Pt => [t.x + px - 208, t.y + py - 14];
  quad(b, [at(212, 156), at(384, 156), at(370, 16), at(210, 16)], [uv(212, 156), uv(384, 156), uv(370, 16), uv(210, 16)]);
  plate(b, -1, 1.112, [[1.34, 1.96], [2.12, 1.92], [2.12, 2.62], [1.62, 2.6]].map(([z, y]): Pt => [z + FRONT, y]), (z, y) => [s.x + (z - FRONT - 1.32) * 200, s.y + (2.64 - y) * 200]);
}

/** `driven` puts somebody behind the wheel. */
function build(kind: TruckKind, near: boolean, driven = false): THREE.BufferGeometry {
  const b: Builder = new Shape<Plain>(SIZE, swatch);
  if (kind === 'box') {
    container(b, near, -3.35, 3.35, 0.16, 3);
    b.box('dark', [0, 0.08, 0], [1.1, 0.16, 6.5]);
    return b.done();
  }
  const { front, rear } = axles(kind);
  if (driven && near) driver(b, kind === 'rear' || kind === 'side');
  if (kind === 'rear' || kind === 'hood') {
    const cab = kind === 'rear' ? flatCab(b, near) : hoodCab(b, near);
    const z0 = cab + (kind === 'rear' ? 0.42 : 0.4);
    if (near) behindCab(b, cab);
    body(b, near, z0, 2.12, 3.5, BODY, 1.14, 5);
    tailgate(b, near);
    chassis(b, near, 3.1, rear);
    wheels(b, near, front, rear);
    words(b, (z0 + 2.12) / 2 + 0.05, 2.34, kind === 'rear' ? 3 : 2.7, kind === 'rear' ? [1.187, 1.5, FRONT + 0.8] : [1.112, 1.62, FRONT + 1.85]);
  } else if (kind === 'side') {
    const cab = flatCab(b, near);
    if (near) behindCab(b, cab);
    const end = packer(b, near, cab);
    chassis(b, near, end + 0.2, rear);
    wheels(b, near, front, rear);
    words(b, 1.7, 2.2, 3.4, [1.187, 1.5, FRONT + 0.8]);
  } else {
    const cab = hoodCab(b, near);
    if (near) behindCab(b, cab);
    chassis(b, near, 4.6, rear);
    for (const s of [1, -1]) b.box('black', [s * 0.42, 1.2, 1.3], [0.14, 0.24, 6.9]);
    container(b, near, cab + 0.65, 4.75, 1.36, 9);
    wheels(b, near, front, rear);
    b.box('black', [0, 0.72, 4.75], [2.3, 0.2, 0.12]);
    quad(b, [[-1.1, 0.62, 4.82], [1.1, 0.62, 4.82], [1.1, 0.9, 4.82], [-1.1, 0.9, 4.82]], flat(REAR));
    if (near) {
      b.tube('worn', [0, 1.3, cab + 0.4], [0, 2.5, cab + 0.45], 0.09, 7);
      b.tube('worn', [0, 2.5, cab + 0.45], [0, 2.62, cab + 0.72], 0.07, 7);
    }
    for (const s of [1, -1]) {
      b.isSign = 2;
      const at = (a: number, y: number): P3 => [s * 1.112, y, FRONT + 1.85 - s * a];
      quad(b, [at(-0.16, 1.55), at(0.16, 1.55), at(0.16, 1.69), at(-0.16, 1.69)], flat(NUMBER));
      b.isSign = 0;
    }
  }
  return b.done();
}

/** Every truck is yellow or white (`tone.x`), and has a number of its own (`tone.y`). */
function addTones(shader: { vertexShader: string }): void {
  shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float shifts;\nattribute vec2 tone;').replace(
    '#include <uv_vertex>',
    `#include <uv_vertex>
      {
        float down = shifts > 1.5 ? tone.y * ${(NEXT / SIZE).toFixed(6)} : shifts * tone.x * ${(STEP / SIZE).toFixed(6)};
        vMapUv.y -= down;
        vRoughnessMapUv.y -= down;
        vMetalnessMapUv.y -= down;
      }`
  );
}

let painted: ReturnType<typeof paintTrucks> | null = null;
/** What all of them are made of. Those that drive around roll their wheels. */
function truckMaterial(kind?: Exclude<TruckKind, 'box'>): THREE.MeshStandardMaterial {
  const { map, feel } = (painted ??= paintTrucks());
  const material = new THREE.MeshStandardMaterial({ map, roughnessMap: feel, metalnessMap: feel, roughness: 1, metalness: 1 });
  material.onBeforeCompile = (shader) => {
    if (kind) addMotion(shader, { wheels: TRUCK[kind].wheels, tandem: TRUCK[kind].tandem, moves: 'each', marked: true });
    addTones(shader);
    addMirroredSky(shader);
  };
  material.customProgramCacheKey = () => (kind ? 'traffic-truck' : 'garbage-truck');
  return material;
}

type Shapes = { near: THREE.BufferGeometry; far: THREE.BufferGeometry };
const both = (kind: TruckKind, driven: boolean): Shapes => ({ near: build(kind, true, driven), far: build(kind, false) });

/** The shapes, each in full and as a light one for further away, and what they are made of. */
export function buildTrucks(): { shapes: Record<TruckKind, Shapes>; material: THREE.MeshStandardMaterial } {
  return { shapes: Object.fromEntries(KINDS.map((kind) => [kind, both(kind, false)])) as Record<TruckKind, Shapes>, material: truckMaterial() };
}

/** The same with somebody at the wheel, for the traffic (trafficFleet.ts): one for each of OUT. */
export const buildDrivenTrucks = (): (Shapes & { material: THREE.MeshStandardMaterial })[] => OUT.map(({ kind }) => ({ ...both(kind, true), material: truckMaterial(kind) }));

/** Which one of OUT a truck in the traffic is, and its `tone`. It is the same for everybody. One that stops for houses is loaded from the back. */
export function truckOf(look: number, pickup = false): { which: number; white: number; number: number } {
  const [other, third] = [(look * 7919) % 1, (look * 104729) % 1];
  let which = 0;
  let rest = pickup ? look * (OUT[0].often + OUT[1].often) : look;
  while (which < OUT.length - 1 && rest >= OUT[which].often) rest -= OUT[which++].often;
  return { which, white: other < OUT[which].white ? 1 : 0, number: Math.floor(third * NUMBERS) };
}
