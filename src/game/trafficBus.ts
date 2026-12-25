import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** A city bus in the yellow, white and black of the MBTA, drawn from one picture. Its nose is at -z like the cars'. */

const LENGTH = 10.4;
const WIDTH = 2.55;
const HEIGHT = 3.06;
const FLOOR = 0.34;
/** Where its wheels and lamps are, as for the cars in npcVehicleFleet.ts. */
export const BUS = {
  length: LENGTH,
  width: WIDTH,
  height: HEIGHT,
  wheels: [-3.05, 2.75, 0.48] as [number, number, number],
  wheelX: 1.08,
  head: [0.98, 0.78, -5.18] as [number, number, number],
  tail: [1.08, 1.32, 5.2] as [number, number, number],
};

/** Parts of the picture, in pixels: x, y, width, height. */
const [W, H] = [1024, 512];
const RIGHT = [0, 0, 1024, 176];
const LEFT = [0, 176, 1024, 176];
const FRONT = [0, 352, 200, 160];
const BACK = [200, 352, 200, 160];
const WHEEL = [404, 356, 96, 96];
const ROOF = [520, 360, 40, 40];
const TIRE = [580, 360, 40, 40];
const ROUTE = '116 WONDERLAND';

export function buildBus(): { geometry: THREE.BufferGeometry; material: THREE.MeshStandardMaterial } {
  const parts = [body(), ...[-1, 1].flatMap((side) => [wheel(side, 0), wheel(side, 1)])];
  const geometry = mergeGeometries(parts)!;
  parts.forEach((g) => g.dispose());
  const material = new THREE.MeshStandardMaterial({ map: paint(false), roughness: 0.42, metalness: 0.12, envMapIntensity: 1.1, emissiveMap: paint(true), emissive: 0xffffff, emissiveIntensity: 0 });
  return { geometry, material };
}

/** The body: one outline, from the front to the back, and a cap at either end. */
function body(): THREE.BufferGeometry {
  const w = WIDTH / 2;
  // Up the right side, over the roof and down the left one, with how the surface faces there
  const outline = [[w - 0.1, FLOOR, 1, -0.3], [w, FLOOR + 0.16, 1, 0], [w, 2.5, 1, 0.05], [w - 0.07, 2.82, 0.8, 0.6], [w - 0.32, HEIGHT, 0.15, 1], [0, HEIGHT + 0.03, 0, 1]];
  const all = [...outline, ...outline.slice(0, -1).reverse().map(([x, y, nx, ny]) => [-x, y, -nx, ny])];
  const pos: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  const add = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): number => {
    const l = Math.hypot(nx, ny, nz);
    pos.push(x, y, z);
    normal.push(nx / l, ny / l, nz / l);
    uv.push(u / W, 1 - v / H);
    return pos.length / 3 - 1;
  };
  /** Where a point of the outline is in the picture: on a side as seen from there, or on the roof. */
  const place = (x: number, y: number, z: number, onSide: boolean): [number, number] => {
    if (!onSide) return [ROOF[0] + 20, ROOF[1] + 20];
    const [px, py, pw, ph] = x > 0 ? RIGHT : LEFT;
    const along = x > 0 ? 0.5 - z / LENGTH : 0.5 + z / LENGTH;
    return [px + along * pw, py + (1 - (y - FLOOR) / (2.86 - FLOOR)) * ph];
  };
  const front = (y: number): number => -LENGTH / 2 + Math.max(0, y - 1.3) * 0.09;
  for (let i = 1; i < all.length; i++) {
    const [[ax, ay, anx, any], [bx, by, bnx, bny]] = [all[i - 1], all[i]];
    const onSide = Math.max(ay, by) < 2.9;
    const [a0, a1, b0, b1] = [[ax, ay, front(ay), anx, any], [ax, ay, LENGTH / 2, anx, any], [bx, by, front(by), bnx, bny], [bx, by, LENGTH / 2, bnx, bny]].map(([x, y, z, nx, ny]) => add(x, y, z, nx, ny, 0, ...place(x || 1e-3, y, z, onSide)));
    index.push(a0, b0, b1, a0, b1, a1);
  }
  for (const end of [-1, 1]) {
    const [px, py, pw, ph] = end < 0 ? FRONT : BACK;
    const at = (x: number, y: number): number => add(x, y, end < 0 ? front(y) : LENGTH / 2, 0, end < 0 ? 0.08 : 0, end, px + (0.5 - (end < 0 ? x : -x) / WIDTH) * pw, py + (1 - (y - FLOOR) / (HEIGHT - FLOOR)) * ph);
    const middle = at(0, 1.6);
    const rim = all.map(([x, y]) => at(x, y));
    rim.push(rim[0]);
    for (let i = 1; i < rim.length; i++) index.push(...(end < 0 ? [middle, rim[i], rim[i - 1]] : [middle, rim[i - 1], rim[i]]));
  }
  return finish(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)).setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3)).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)).setIndex(index), 0);
}

function wheel(side: number, axle: number): THREE.BufferGeometry {
  const [, , r] = BUS.wheels;
  const g = new THREE.CylinderGeometry(r, r, 0.3, 16).rotateZ(-Math.PI / 2);
  const [pos, uv] = [g.getAttribute('position'), g.getAttribute('uv')];
  const normal = g.getAttribute('normal');
  for (let i = 0; i < pos.count; i++) {
    const cap = Math.abs(normal.getX(i)) > 0.5;
    const [x, y, w, h] = cap ? WHEEL : TIRE;
    const [u, v] = cap ? [0.5 + pos.getZ(i) / (2 * r), 0.5 - pos.getY(i) / (2 * r)] : [0.5, 0.5];
    uv.setXY(i, (x + u * w) / W, 1 - (y + v * h) / H);
  }
  return finish(g.translate(side * BUS.wheelX, r, BUS.wheels[axle]), axle + 1);
}

/** Notes which wheel a shape is, for turning them (see trafficFleet.ts). */
function finish(g: THREE.BufferGeometry, wheel: number): THREE.BufferGeometry {
  return g.setAttribute('wheel', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count).fill(wheel), 1));
}

/** The picture it is drawn from, or with `lit` only what shines at night: the lamps inside, and the sign. */
function paint(lit: boolean): THREE.Texture {
  const canvas = document.createElement('canvas');
  const scale = lit ? 0.5 : 1;
  canvas.width = W * scale;
  canvas.height = H * scale;
  const g = canvas.getContext('2d')!;
  g.scale(scale, scale);
  const box = (color: string, x: number, y: number, w: number, h: number, r = 0): void => {
    g.fillStyle = color;
    g.beginPath();
    g.roundRect(x, y, w, h, r);
    g.fill();
  };
  const [WHITE, YELLOW, BLACK] = lit ? ['#000', '#000', '#000'] : ['#eff1ef', '#ffc52a', '#14171b'];
  box(WHITE, 0, 0, W, H);
  /** Glass, with the light of the sky or, at night, of the lamps inside. */
  const pane = (x: number, y: number, w: number, h: number): void => {
    const shade = g.createLinearGradient(x, y, x, y + h);
    if (lit) [['#ffe2a8', 0], ['#a98446', 0.55], ['#3d2f1a', 1]].forEach(([c, at]) => shade.addColorStop(at as number, c as string));
    else [['#4b5a66', 0], ['#232c34', 0.45], ['#151b21', 1]].forEach(([c, at]) => shade.addColorStop(at as number, c as string));
    g.fillStyle = shade;
    g.beginPath();
    g.roundRect(x, y, w, h, 5);
    g.fill();
  };
  const M = 1024 / LENGTH;
  for (const [side, [, top, , h]] of [RIGHT, LEFT].entries()) {
    const y = (meters: number): number => top + (1 - (meters - FLOOR) / (2.86 - FLOOR)) * h;
    /** From the front of the bus (m) to a place in the picture. */
    const x = (meters: number, w = 0): number => (side === 0 ? 1024 - meters * M - w : meters * M);
    box(YELLOW, 0, y(2.86), 1024, y(2.52) - y(2.86));
    box(BLACK, 0, y(2.5), 1024, y(1.28) - y(2.5));
    box(BLACK, 0, y(0.62), 1024, y(FLOOR) - y(0.62));
    if (!lit) box('#ffc52a', 0, y(1.2), 1024, 5);
    const doors = side === 0 ? [0.55, 5.35] : [];
    for (let m = 0.35; m < LENGTH - 0.9; m += 1.36) if (!doors.some((d) => m + 1.28 > d && m < d + 1.25)) pane(x(m, 1.26 * M), y(2.38), 1.26 * M, y(1.4) - y(2.38));
    for (const d of doors) {
      box(BLACK, x(d, 1.2 * M), y(2.44), 1.2 * M, y(0.44) - y(2.44), 3);
      for (const half of [0.06, 0.63]) pane(x(d + half, 0.5 * M), y(2.36), 0.5 * M, y(0.56) - y(2.36));
    }
    if (lit) continue;
    // The T in its circle, near the back
    const [cx, cy] = [x(8.9), y(0.98)];
    g.strokeStyle = BLACK;
    g.lineWidth = 3;
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(cx, cy, 13, 0, Math.PI * 2);
    g.fill();
    g.stroke();
    box(BLACK, cx - 8, cy - 7, 16, 4.5);
    box(BLACK, cx - 2.3, cy - 7, 4.6, 15);
  }
  for (const [[fx, fy, fw, fh], isFront] of [[FRONT, true], [BACK, false]] as const) {
    box(YELLOW, fx, fy, fw, fh);
    box(BLACK, fx + 8, fy + 8, fw - 16, fh * (isFront ? 0.6 : 0.42), 9);
    if (isFront) pane(fx + 14, fy + 36, fw - 28, fh * 0.6 - 32);
    else pane(fx + 26, fy + 34, fw - 52, fh * 0.42 - 32);
    g.fillStyle = lit ? '#ff9d1e' : '#ffae3a';
    g.font = 'bold 17px Arial, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(isFront ? ROUTE : ROUTE.split(' ')[0], fx + fw / 2, fy + 21, fw - 30);
    if (lit) continue;
    box(BLACK, fx, fy + fh - 20, fw, 20);
    if (isFront) for (const lx of [fx + 14, fx + fw - 46]) box('#f6f8fa', lx, fy + fh - 42, 32, 13, 5);
    else {
      box('#2a2e33', fx + 34, fy + fh - 66, fw - 68, 34, 3);
      for (const lx of [fx + 8, fx + fw - 24]) box('#a3141c', lx, fy + 76, 16, 26, 4);
    }
  }
  if (!lit) {
    box('#121418', TIRE[0], TIRE[1], TIRE[2], TIRE[3]);
    const [wx, wy, ws] = WHEEL;
    for (const [color, r] of [['#121418', 0.5], ['#8d949b', 0.3], ['#c9ced2', 0.26], ['#5b6268', 0.1]] as const) {
      g.fillStyle = color;
      g.beginPath();
      g.arc(wx + ws / 2, wy + ws / 2, ws * r, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#4a5056';
    for (let k = 0; k < 8; k++) {
      g.beginPath();
      g.arc(wx + ws / 2 + Math.cos((k * Math.PI) / 4) * ws * 0.19, wy + ws / 2 + Math.sin((k * Math.PI) / 4) * ws * 0.19, 2.6, 0, Math.PI * 2);
      g.fill();
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
