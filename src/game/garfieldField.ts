/**
 * The baseball field beside the Garfield School, at Curtis Park. Its place, size and shape come from public-domain USGS
 * aerial photos: a full-size diamond with home plate in the southwest corner and the outfield running up to the school.
 * The backstop and the players' benches are typical ones; the photos are not sharp enough to show them.
 */
import * as THREE from 'three';
import { getTerrainHeight } from '../data/elevation';

type P2 = [number, number];

/** Home plate, and the directions of the first and third base lines. */
const HOME: P2 = [183.2, 1926.6];
const FIRST: P2 = [0.9962, -0.0872];
const THIRD: P2 = [-0.0872, -0.9962];
/** Base to base, and home plate to the pitcher's plate (m). */
const BASE = 27.43;
const PITCH = 18.44;
const GRASS: P2[] = [
  [175.9, 1844.4], [186.2, 1842.4], [197.6, 1842.4], [214.8, 1846.1], [233.4, 1856], [244.9, 1863.6], [259.2, 1871.7], [268.9, 1876.4], [272.4, 1882.9],
  [273.5, 1894.3], [274.6, 1908.6], [269.9, 1917.2], [250.6, 1923.7], [224.8, 1927.4], [193.4, 1931], [180, 1932.6], [177.6, 1931], [176.9, 1905],
];
/** The map draws the edge of the infield as if it were a fence. */
const INFIELD_EDGE: P2 = [221.2, 1924.5];
export const isInfieldEdge = (p: [number, number][]): boolean => Math.abs(p[0][0] - INFIELD_EDGE[0]) < 0.2 && Math.abs(p[0][1] - INFIELD_EDGE[1]) < 0.2;

const inside = (x: number, z: number): boolean => {
  let is = false;
  for (let i = 0, j = GRASS.length - 1; i < GRASS.length; j = i++) {
    const [[xi, zi], [xj, zj]] = [GRASS[i], GRASS[j]];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) is = !is;
  }
  return is;
};
/** Whether a spot is on the field or within `pad` of it, so nothing grows or parks there. */
export function onGarfieldField(x: number, z: number, pad = 0): boolean {
  if (x < 170 - pad || x > 280 + pad || z < 1836 - pad || z > 1938 + pad) return false;
  return [[0, 0], [pad, 0], [-pad, 0], [0, pad], [0, -pad]].some(([a, b]) => inside(x + a, z + b));
}

/** A spot on the field: meters along the first base line and along the third base line. */
const at = (u: number, v: number): P2 => [HOME[0] + FIRST[0] * u + THIRD[0] * v, HOME[1] + FIRST[1] * u + THIRD[1] * v];

const X0 = 172;
const Z0 = 1839;
const SIZE = 104;

function paintField(): THREE.Texture {
  const S = 2048;
  const k = S / SIZE;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const px = ([x, z]: P2): P2 => [(x - X0) * k, (z - Z0) * k];
  const shape = (pts: P2[]): void => {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(...px(p)) : g.moveTo(...px(p))));
    g.closePath();
  };
  const circle = (p: P2, r: number): void => {
    g.beginPath();
    g.arc(...px(p), r * k, 0, Math.PI * 2);
  };
  let seed = 77;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const speckle = (n: number, colors: string[]): void => {
    for (let i = 0; i < n; i++) {
      g.fillStyle = colors[(rnd() * colors.length) | 0];
      g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 3, 1 + rnd() * 3);
    }
  };
  // The grass is a tint, so the blades of the ground under it still show
  const GREEN = 'rgba(58,92,34,0.58)';
  const DIRT = '#ab8d69';

  // Outfield, with a soft rim so it runs into the grass around it
  g.save();
  g.filter = `blur(${0.5 * k}px)`;
  shape(GRASS);
  g.fillStyle = GREEN;
  g.fill();
  g.restore();
  g.save();
  g.globalCompositeOperation = 'source-atop';
  for (let i = -30; i < 60; i++) {
    g.fillStyle = i % 2 ? 'rgba(170,190,110,0.1)' : 'rgba(10,36,0,0.12)';
    const [a, b, d, e] = [at(i * 3.4 - 60, -20), at(i * 3.4 - 56.6, -20), at(i * 3.4 + 63.4, 100), at(i * 3.4 + 60, 100)];
    shape([a, b, d, e]);
    g.fill();
  }
  speckle(42000, ['rgba(35,62,20,0.16)', 'rgba(150,170,95,0.14)', 'rgba(118,112,60,0.12)']);
  g.restore();

  // Infield dirt: everything within 95 feet of the pitcher's plate and a step outside the base lines
  const mound = at(PITCH * Math.SQRT1_2, PITCH * Math.SQRT1_2);
  const dirt = (): void => {
    g.save();
    shape([at(-1.9, -1.9), at(48, -1.9), at(48, 48), at(-1.9, 48)]);
    g.clip();
    circle(mound, 28.96);
    g.fillStyle = DIRT;
    g.fill();
    g.restore();
    circle(HOME, 3.96);
    g.fillStyle = DIRT;
    g.fill();
  };
  dirt();
  // Grass inside the bases, rounded off around each of them
  g.save();
  shape([at(1.3, 1.3), at(BASE - 1.3, 1.3), at(BASE - 1.3, BASE - 1.3), at(1.3, BASE - 1.3)]);
  g.clip();
  shape([at(0, 0), at(BASE - 3.3, 0), at(BASE - 3.3, BASE - 3.3), at(0, BASE - 3.3)]);
  g.globalCompositeOperation = 'destination-out';
  g.fillStyle = '#000';
  g.fill();
  g.globalCompositeOperation = 'source-over';
  g.fillStyle = 'rgba(52,86,32,0.8)';
  g.fill();
  g.restore();
  g.fillStyle = DIRT;
  for (const p of [HOME, at(BASE, 0), at(BASE, BASE), at(0, BASE)]) {
    circle(p, p === HOME ? 3.96 : 4.2);
    g.fill();
  }
  circle(mound, 2.74);
  g.fill();
  // Rake marks and scuffs, kept to the dirt by its color being the lightest thing here
  const img = g.getImageData(0, 0, S, S);
  const d = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4;
    if (d[i] < 165 || d[i + 3] < 250) continue;
    const n = (rnd() - 0.5) * 20 + Math.sin(x * 0.21 + Math.sin(y * 0.013) * 5) * 3.5 + Math.sin(x * 0.011 + y * 0.017) * 7;
    d[i] += n;
    d[i + 1] += n;
    d[i + 2] += n * 0.9;
  }
  g.putImageData(img, 0, 0);

  // Chalk
  g.strokeStyle = 'rgba(240,240,232,0.9)';
  g.lineWidth = 0.1 * k;
  const stroke = (a: P2, b: P2): void => {
    g.beginPath();
    g.moveTo(...px(a));
    g.lineTo(...px(b));
    g.stroke();
  };
  stroke(at(0.6, 0), at(88, 0));
  stroke(at(0, 0.6), at(0, 82));
  for (const q of [1, -1]) {
    // Batter's boxes on both sides of the plate, square to the line to the mound
    const o = (along: number, side: number): P2 => at((along + side) * Math.SQRT1_2, (along - side) * Math.SQRT1_2);
    const [i, e] = [0.37 * q, 1.59 * q];
    stroke(o(-0.92, i), o(0.92, i));
    stroke(o(0.92, i), o(0.92, e));
    stroke(o(0.92, e), o(-0.92, e));
    stroke(o(-0.92, e), o(-0.92, i));
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function buildGarfieldField(parent: THREE.Object3D, fence: THREE.Material, pole: THREE.Material): void {
  const g = new THREE.Group();
  g.name = 'GarfieldField';
  // Follows the ground, which falls by a few centimeters across the field
  const n = 26;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, n, n);
  geo.rotateX(-Math.PI / 2);
  geo.translate(X0 + SIZE / 2, 0, Z0 + SIZE / 2);
  const pos = geo.getAttribute('position');
  for (let i = 0; i < pos.count; i++) pos.setY(i, getTerrainHeight(pos.getX(i), pos.getZ(i)) + 0.05);
  const field = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: paintField(), transparent: true, depthWrite: false, roughness: 0.96, polygonOffset: true, polygonOffsetFactor: -1 }));
  field.receiveShadow = true;
  g.add(field);

  const white = new THREE.MeshStandardMaterial({ color: 0xf1f0ea, roughness: 0.7 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x9aa0a4, roughness: 0.45, metalness: 0.5 });
  const box = (m: THREE.Material, [x, z]: P2, w: number, h: number, d: number, y: number, turn: number): void => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    b.position.set(x, getTerrainHeight(x, z) + y, z);
    b.rotation.y = turn;
    b.castShadow = h > 0.3;
    b.receiveShadow = true;
    g.add(b);
  };
  const tilt = Math.atan2(-FIRST[1], FIRST[0]);
  for (const p of [at(BASE, 0.19), at(BASE, BASE), at(0.19, BASE)]) box(white, p, 0.38, 0.09, 0.38, 0.09, tilt);
  box(white, HOME, 0.4, 0.03, 0.4, 0.06, tilt + Math.PI / 4);
  const m = PITCH * Math.SQRT1_2;
  const mound = new THREE.Mesh(new THREE.SphereGeometry(2.6, 28, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.095, 1), new THREE.MeshStandardMaterial({ color: 0xa68965, roughness: 0.97 }));
  const [mx, mz] = at(m, m);
  mound.position.set(mx, getTerrainHeight(mx, mz) + 0.03, mz);
  mound.receiveShadow = true;
  g.add(mound);
  box(white, [mx, mz], 0.61, 0.05, 0.15, 0.29, tilt - Math.PI / 4);

  // Backstop: three panels of chain-link behind the plate
  const high = 4.6;
  const back: P2[] = [at(-4.4, 3.4), at(-4.6, -1.4), at(-1.4, -4.6), at(3.4, -4.4)];
  for (let i = 0; i < back.length; i++) {
    const [x, z] = back[i];
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, high, 7), pole);
    post.position.set(x, getTerrainHeight(x, z) + high / 2, z);
    g.add(post);
    if (!i) continue;
    const [px, pz] = back[i - 1];
    const l = Math.hypot(x - px, z - pz);
    const y = getTerrainHeight((x + px) / 2, (z + pz) / 2);
    const turn = -Math.atan2(z - pz, x - px);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(l, high - 0.1), fence);
    panel.position.set((x + px) / 2, y + high / 2, (z + pz) / 2);
    panel.rotation.y = turn;
    g.add(panel);
    for (const r of [0.08, high / 2, high]) box(pole, [(x + px) / 2, (z + pz) / 2], l, 0.05, 0.05, r, turn);
  }
  // A players' bench along each base line
  for (const [p, turn] of [[at(12, -4.4), tilt], [at(-4.4, 12), tilt + Math.PI / 2]] as [P2, number][]) {
    box(wood, p, 5.6, 0.05, 0.3, 0.46, turn);
    for (const o of [-2.4, 0, 2.4]) box(wood, [p[0] + Math.cos(turn) * o, p[1] - Math.sin(turn) * o], 0.06, 0.44, 0.26, 0.22, turn);
  }
  parent.add(g);
}
