/**
 * Northgate Shopping Center on Squire Road. The order and the widths of the shops are those of the leasing plan of
 * July 2025, which add up to the length of the building on the map. The canopy, the taller fronts, the porches, the
 * units on the roof and the trees along the drive are where the aerial photo shows them, and the tall sign follows a
 * photo of it (for reference only, not copied). Signs are plain lettering, without logos. No free photo of the shop
 * fronts was found, so their colors, glass and doors are typical ones.
 */
import * as THREE from 'three';
import { getTerrainHeight } from '../data/elevation';
import type { BuildingData } from '../data/revereCity';
import { slabs } from './beachPavilions';
import { lightAtNight } from './landmarkBuildings';
import { addBoxCollider, finishTex, makeCanvas, put, texturedMat, type HeroMats } from './landmarkKit';
import { edge, face, lid, pane, slab, type EdgeWall, type V2 } from './outlineWalls';
import type { SpatialColliderGrid } from './spatialGrid';
import { shopTexture } from './upperBroadway';

/** The two ends of the shop row, along the edge of its roof. Everything is measured from the first one. */
const START: V2 = [-1471.5, -1045.9];
const END: V2 = [-1335.0, -897.4];
const LONG = Math.hypot(END[0] - START[0], END[1] - START[1]);
/** Along the row, and out from it over the parking lot. */
const D: V2 = [(END[0] - START[0]) / LONG, (END[1] - START[1]) / LONG];
const N: V2 = [-D[1], D[0]];
const FOOT = 0.3048;

const at = (s: number, q: number): V2 => [START[0] + D[0] * s + N[0] * q, START[1] + D[1] * s + N[1] * q];
const axes = (x: number, z: number): V2 => {
  const [dx, dz] = [x - START[0], z - START[1]];
  return [dx * D[0] + dz * D[1], dx * N[0] + dz * N[1]];
};

/** The shop fronts stand back this far under the edge of the roof. */
const BACK = 3.2;
/** The wall of the Burlington store, which faces along the row, and how far that wall reaches over the lot. */
const WALL_S = -4.53;
const WALL_Q = 83.85;
/** Edges of the two walks. */
const CURB_Q = 0.9;
const CURB_S = 1.2;
const RAISE = 0.208;

interface Shop {
  text: string;
  feet: number;
  ink: string;
  bg?: string;
  script?: boolean;
  tall?: boolean;
}
const CREAM = '#ebe6d9';
const STONE = '#d9cfbd';
const SHOPS: Shop[] = [
  { text: 'DR. DENTAL', feet: 40, ink: '#1c69a8' },
  { text: 'BRAZILIAN SOCCER HOUSE', feet: 25, ink: '#1d3a22', bg: '#f0c52c' },
  { text: 'SNIPES', feet: 64, ink: '#f4f4f2', bg: '#1f2728' },
  { text: 'GNC', feet: 20, ink: '#c8202c' },
  { text: 'SABANTY LAUNDRY', feet: 30, ink: '#ffffff', bg: '#b3262c' },
  { text: 'AMERICAN FAMILY CARE', feet: 56, ink: '#23406f' },
  { text: 'SUBWAY', feet: 19, ink: '#12804a' },
  { text: 'LENA HAIR SALON', feet: 16, ink: '#e3c169', bg: '#232624' },
  { text: 'HOT SPOT TANNING', feet: 30, ink: '#ffffff', bg: '#8d2224' },
  { text: 'YUTAKA BUFFET', feet: 30, ink: '#b7242c' },
  { text: 'Rainbow', feet: 60, ink: '#c8202c', script: true, tall: true },
  { text: 'D’S NAILS & SPA', feet: 20, ink: '#2a2a2c', tall: true },
  { text: 'petco', feet: 60, ink: '#c8202c', tall: true },
  { text: 'SKECHERS', feet: 65, ink: '#1f3f86' },
  { text: 'SALLY BEAUTY', feet: 20, ink: '#c8202c' },
  { text: 'edible', feet: 25, ink: '#c8202c' },
  { text: 'CVS pharmacy', feet: 80, ink: '#c8202c', tall: true },
];
/** From where to where each shop reaches along the row. */
const BAYS: { shop: Shop; from: number; to: number }[] = [];
{
  const scale = LONG / (SHOPS.reduce((sum, s) => sum + s.feet, 0) * FOOT);
  let from = 0;
  for (const shop of SHOPS) BAYS.push({ shop, from, to: (from += shop.feet * FOOT * scale) });
}
/** Neighbors under the same taller front: Rainbow through Petco, and CVS. */
const FRONTS: { from: number; to: number; shops: typeof BAYS }[] = [];
for (const bay of BAYS) {
  if (!bay.shop.tall) continue;
  const last = FRONTS[FRONTS.length - 1];
  if (last && Math.abs(last.to - bay.from) < 0.01) {
    last.to = bay.to;
    last.shops.push(bay);
  } else FRONTS.push({ from: bay.from, to: bay.to, shops: [bay] });
}

export const isNorthgateRow = (b: BuildingData): boolean => Math.abs(b.p[0][0] - END[0]) < 0.6 && Math.abs(b.p[0][1] - END[1]) < 0.6 && b.p.length > 20;

/** Walls of the row without the covered walk along it, which people can walk through. */
export function northgateWalls(b: BuildingData): V2[] {
  return [at(LONG, -BACK), at(WALL_S, -BACK), ...(b.p.slice(8) as V2[])];
}

const SIGN: V2 = [-1403.8, -755.7];
const SIGN_TURN = Math.atan2(0.72, 0.693);

/** Whether a circle touches the walks or the tall sign, where no cars park and no poles stand. */
export function onNorthgate(x: number, z: number, r: number): boolean {
  if (Math.hypot(x - SIGN[0], z - SIGN[1]) < 5 + r) return true;
  const [s, q] = axes(x, z);
  if (s < WALL_S - r || s > LONG + r || q < -BACK - r || q > WALL_Q + r) return false;
  return q < CURB_Q + r || s < CURB_S + r;
}

/** The walks are level from the wall to the curb and follow the ground lengthwise. */
const rowFloor = (s: number): number => Math.max(getTerrainHeight(...at(s, CURB_Q)), getTerrainHeight(...at(s, -BACK))) + RAISE;
const storeFloor = (q: number): number => Math.max(getTerrainHeight(...at(CURB_S, q)), getTerrainHeight(...at(WALL_S, q))) + RAISE;

/** Height of the walks at a spot, or null beside them. */
export function northgateFloor(x: number, z: number): number | null {
  if (x < -1550 || x > -1325 || z < -1060 || z > -885) return null;
  const [s, q] = axes(x, z);
  if (s < WALL_S || s > LONG || q < -BACK || q > WALL_Q) return null;
  if (q <= CURB_Q && s > CURB_S) return rowFloor(s);
  return s <= CURB_S ? storeFloor(Math.max(q, CURB_Q)) : null;
}

/** Young trees in the two beds along the main drive, from the aerial photo. */
export const NORTHGATE_TREES = [
  [-1435.3, -892.8, 2.2], [-1428.5, -899.5, 2.0], [-1417.3, -910.3, 2.3], [-1409.4, -915.7, 2.0], [-1403.4, -921.5, 2.0], [-1397.1, -927.6, 2.4], [-1389.9, -934.6, 1.3],
  [-1427.6, -884.6, 1.9], [-1421.4, -890.1, 1.9], [-1415.2, -895.4, 2.0], [-1409.8, -899.9, 2.0], [-1402.0, -906.2, 1.9], [-1396.0, -911.4, 2.0], [-1389.2, -917.5, 2.1], [-1381.9, -923.9, 1.7],
].map(([x, z, r]) => ({ x, z, r, evergreen: false }));

/** Units on the roofs, from the aerial photo, as distances along the row and out from it, and their size. */
const UNITS: [number, number, number][] = [
  [20, -25, 1.6], [22.6, -17.4, 1.7], [24.5, -31.4, 1.6], [34.4, -33, 2], [43.4, -14, 1.9], [54, -26, 1.7], [62, -24, 1.4], [67, -30, 1.7], [71, -30, 1.8], [64, -15.6, 1.7], [73, -14.5, 1.9],
  [111, -34, 2.4], [109.4, -20.8, 2], [116, -17, 2], [120.5, -40.7, 2.2], [130.5, -46.8, 2.2], [145.6, -26, 1.8], [160.5, -31.5, 2.1], [159.5, -21, 2],
  [-31, 32, 3.2], [-20, 38, 4], [-33, 58, 2.6], [-55, 47, 2.4], [-41, 47, 2],
];

// ---------------------------------------------------------------- lettering

const SANS = '"Arial Narrow", Arial, sans-serif';
const SCRIPT = 'Georgia, "Times New Roman", serif';

/** Text as large as fits into a box, in up to two lines. */
function letter(g: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, h: number, bg: string | null, ink: string, script = false, fill = 0.68): void {
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(x, y, w, h);
  }
  const lines = text.split('|');
  const font = (size: number) => (script ? `italic 700 ${size}px ${SCRIPT}` : `800 ${size}px ${SANS}`);
  let size = (h * fill) / lines.length;
  g.font = font(size);
  const widest = Math.max(...lines.map((l) => g.measureText(l).width));
  if (widest > w * 0.92) size *= (w * 0.92) / widest;
  g.font = font(size);
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  lines.forEach((l, i) => g.fillText(l, x + w / 2, y + h * (0.53 + (i - (lines.length - 1) / 2) * 0.42)));
}

const lit = (map: THREE.Texture): THREE.MeshStandardMaterial => lightAtNight(new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0xb0a898, emissiveIntensity: 0.05, roughness: 0.7 }));

/** All the shop signs share one picture, so the whole row costs one draw. */
class SignSheet {
  private readonly c: HTMLCanvasElement;
  private readonly g: CanvasRenderingContext2D;
  /** The same picture at half the size for the night: black where a wall shows between the letters. */
  private readonly dark: HTMLCanvasElement;
  private readonly d: CanvasRenderingContext2D;
  private x = 0;
  private y = 0;
  private row = 0;
  public readonly material: THREE.MeshStandardMaterial;

  constructor() {
    [this.c, this.g] = makeCanvas(2048, 1024);
    this.g.fillStyle = CREAM;
    this.g.fillRect(0, 0, 2048, 1024);
    [this.dark, this.d] = makeCanvas(1024, 512);
    this.d.scale(0.5, 0.5);
    this.material = new THREE.MeshStandardMaterial({ roughness: 0.7 });
  }

  /** A lettered board of w by h meters. `wall` is the color behind letters that hang there without a panel. */
  public board(text: string, w: number, h: number, bg: string | null, ink: string, script: boolean, wall: string): THREE.PlaneGeometry {
    const scale = Math.min(84, 980 / w);
    const [pw, ph] = [Math.round(w * scale), Math.round(h * scale)];
    if (this.x + pw > 2044) {
      this.x = 0;
      this.y += this.row + 6;
      this.row = 0;
    }
    letter(this.g, text, this.x, this.y, pw, ph, bg ?? wall, ink, script);
    letter(this.d, text, this.x, this.y, pw, ph, bg ?? '#000000', ink, script);
    const geo = new THREE.PlaneGeometry(w, h);
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (this.x + 1 + uv.getX(i) * (pw - 2)) / 2048, 1 - (this.y + 1 + (1 - uv.getY(i)) * (ph - 2)) / 1024);
    this.x += pw + 6;
    this.row = Math.max(this.row, ph);
    return geo;
  }

  public finish(): void {
    const map = finishTex(this.c, false);
    Object.assign(this.material, { map, emissiveMap: finishTex(this.dark, false), emissive: new THREE.Color(0xc8beb0), emissiveIntensity: 0.05, needsUpdate: true });
    lightAtNight(this.material);
  }
}

// ---------------------------------------------------------------- the tall sign

/** Three columns and six rows of small panels: lettering, color of the panel and of the letters. */
const SMALL: [string, string, string][] = [
  ['PRO MUFFLER & BRAKE', '#f4f3ef', '#c8202c'], ['BRAZILIAN|SOCCER HOUSE', '#f0c52c', '#2c2c20'], ['GNC', '#f4f3ef', '#c8202c'],
  ['D’S NAILS & SPA', '#f4f3ef', '#26262a'], ['EbLens', '#23262a', '#e8c14c'], ['edible', '#f4f3ef', '#c8202c'],
  ['Lena HAIR SALON', '#1f2a28', '#e3c169'], ['Rent-A-Center', '#1d2c5e', '#f0d060'], ['SALLY', '#f4f3ef', '#c8202c'],
  ['pcx clothing', '#1f86d2', '#ffffff'], ['HOT SPOT|TANNING & VAPOR', '#9c2a26', '#ffffff'], ['YUTAKA BUFFET', '#f4f3ef', '#b7242c'],
  ['SUBWAY', '#f4f3ef', '#12804a'], ['DR. DENTAL', '#f4f3ef', '#1c69a8'], ['LAUNDROMAT|DRY CLEANING', '#b3262c', '#ffffff'],
  ['SNIPES', '#1f2f33', '#f4f4f2'], ['BANK OF AMERICA', '#f4f3ef', '#1b2f6d'], ['T-Mobile', '#cf1273', '#ffffff'],
];

function panels(): THREE.Texture {
  const [c, g] = makeCanvas(1024, 832);
  g.fillStyle = '#25332f';
  g.fillRect(0, 0, 1024, 832);
  const top = 402;
  letter(g, 'Burlington', 12, 10, 1000, 122, '#c1152f', '#ffffff', true, 0.8);
  letter(g, 'CVS/pharmacy', 12, 142, 495, 120, '#f6f5f1', '#c8202c');
  letter(g, 'petco', 517, 142, 495, 120, '#f6f5f1', '#c8202c', false, 0.85);
  letter(g, 'PriceRite', 12, 272, 495, 122, '#1f35a0', '#ffffff');
  letter(g, 'Rainbow', 517, 272, 495, 122, '#f6f5f1', '#c8202c', true, 0.8);
  // The two boxes are a hand apart, with daylight between them
  g.fillStyle = CREAM;
  g.fillRect(0, top + 2, 1024, 22);
  SMALL.forEach(([text, bg, ink], i) => letter(g, text, 12 + (i % 3) * 336, top + 34 + Math.floor(i / 3) * 65, 328, 59, bg, ink, false, text.includes('|') ? 0.84 : 0.72));
  return finishTex(c, false);
}

function buildSign(parent: THREE.Group, M: HeroMats, collider: SpatialColliderGrid): void {
  const g = new THREE.Group();
  g.position.set(SIGN[0], getTerrainHeight(...SIGN), SIGN[1]);
  g.rotation.y = SIGN_TURN;
  const cream = new THREE.MeshStandardMaterial({ color: CREAM, roughness: 0.8 });
  const cap = new THREE.MeshStandardMaterial({ color: 0x21332e, roughness: 0.55, metalness: 0.2 });
  const box = (m: THREE.Material, w: number, y0: number, y1: number, d: number, x = 0) => put(g, new THREE.BoxGeometry(w, y1 - y0, d), m, x, (y0 + y1) / 2, 0, 0, true);
  // Two broad piers, a little wider at the foot, and two thinner ones between them
  for (const side of [-1, 1]) {
    const pier = new THREE.BoxGeometry(1.15, 9.2, 1.3);
    const p = pier.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) if (p.getY(i) < 0 && p.getX(i) * side > 0) p.setX(i, p.getX(i) + side * 0.35);
    pier.computeVertexNormals();
    put(g, pier, cream, side * 3.42, 4.1, 0, 0, true);
    box(cream, 0.95, -0.5, 4, 0.9, side * 1.15);
  }
  box(cream, 5.75, 4, 8.72, 0.95);
  box(cream, 8, 8.6, 10.2, 1.55);
  box(cap, 8.45, 10.2, 10.55, 2);
  box(M.concrete, 9.4, -0.4, 0.1, 2.1);

  const [c, t] = makeCanvas(1024, 192);
  letter(t, 'NORTHGATE', 0, 0, 1024, 192, CREAM, '#20262b', false, 0.92);
  const name = new THREE.MeshStandardMaterial({ map: finishTex(c, false), roughness: 0.8 });
  const list = lit(panels());
  for (const side of [1, -1]) {
    put(g, new THREE.PlaneGeometry(7.7, 1.44), name, 0, 9.4, side * 0.785, side > 0 ? 0 : Math.PI);
    put(g, new THREE.PlaneGeometry(5.7, 4.63), list, 0, 6.33, side * 0.49, side > 0 ? 0 : Math.PI);
  }
  parent.add(g);
  addBoxCollider(collider, SIGN[0], SIGN[1], SIGN_TURN, 8.6, 1.4, 'Northgate Shopping Center');
}

// ---------------------------------------------------------------- the row

/** Heights above sea level: underside of the canopy, top of its sign band, the flat roof and the taller fronts. */
const SOFFIT = 10.15;
const BAND = 11.45;
const ROOF = 12.1;
const TALL = 14.1;
const STORE_ROOF = 15.4;

/** A floor along a wall in short pieces that follow the ground, with a curb on its outer edge. */
function walk(g: THREE.Object3D, m: THREE.Material, from: number, to: number, spot: (t: number, outer: boolean) => V2, height: (t: number) => number, wide: number): void {
  const pieces = Math.ceil((to - from) / 4);
  const P: number[] = [];
  const uv: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[], v0: number, v1: number, w: number) => {
    P.push(...a, ...b, ...c, ...a, ...c, ...d);
    uv.push(0, v0, 0, v1, w, v1, 0, v0, w, v1, w, v0);
  };
  for (let i = 0; i < pieces; i++) {
    const [t, u] = [from + ((to - from) * i) / pieces, from + ((to - from) * (i + 1)) / pieces];
    const [a, b, c, d] = [spot(t, false), spot(u, false), spot(u, true), spot(t, true)];
    const [h, k] = [height(t), height(u)];
    quad([a[0], h, a[1]], [b[0], k, b[1]], [c[0], k, c[1]], [d[0], h, d[1]], t / 3, u / 3, wide / 3);
    quad([d[0], h, d[1]], [c[0], k, c[1]], [c[0], k - 0.5, c[1]], [d[0], h - 0.5, d[1]], t / 3, u / 3, 0.16);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  put(g, geo, m, 0, 0, 0);
}

export function buildNorthgate(parent: THREE.Group, M: HeroMats, collider: SpatialColliderGrid, row: BuildingData | undefined): void {
  buildSign(parent, M, collider);
  if (!row) return;
  const flat = (color: number | string, roughness = 0.8, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const o = {
    cream: flat(CREAM),
    stone: flat(STONE, 0.85),
    block: flat(0xb8b0a2, 0.9),
    green: flat(0x47735f, 0.5, 0.25),
    metal: flat(0x8d9294, 0.5, 0.3),
    roof: flat(0x4d5051, 0.95),
    lightRoof: flat(0x74787a, 0.95),
    unit: flat(0xc9ccca, 0.6, 0.2),
    frame: flat(0x33373a, 0.5, 0.2),
    knee: flat(0x8f887b, 0.9),
    door: flat(0x2c3942, 0.2, 0.1),
    ceiling: flat(0xe6e2d8, 0.9),
    lamp: lightAtNight(new THREE.MeshStandardMaterial({ color: 0xf2f3f1, emissive: 0xfff1d6, emissiveIntensity: 0.05, roughness: 0.6 })),
    shop: lightAtNight(new THREE.MeshStandardMaterial({ map: shopTexture(false), emissiveMap: shopTexture(true), emissive: 0xffd9a0, emissiveIntensity: 0.05, roughness: 0.25 })),
    walk: texturedMat(slabs('#b9b4a8'), 0.94, { side: THREE.DoubleSide }),
  };
  const sheet = new SignSheet();
  const g = new THREE.Group();
  g.position.set(START[0], 0, START[1]);
  const local = (s: number, q: number): V2 => [D[0] * s + N[0] * q, D[1] * s + N[1] * q];
  const ring = row.p.map(([x, z]): V2 => [x - START[0], z - START[1]]);
  /** A wall facing the lot, from left to right for someone who looks at it. */
  const facingLot = (q: number, from: number, to: number): EdgeWall => edge(local(from, q), local(to, q), -1);
  /** A wall facing along the row. Its left end is the one farther out over the lot. */
  const facingRow = (s: number, from: number, to: number): EdgeWall => edge(local(s, from), local(s, to), -1);

  // ------------------------------------------------------------ shells and roofs
  const backAt = ring.findIndex((p) => {
    const s = p[0] * D[0] + p[1] * D[1];
    return s > 20 && p[0] * N[0] + p[1] * N[1] < -30;
  });
  const split = local(WALL_S, -38.15);
  const shops: V2[] = [local(WALL_S, 0), local(LONG, 0), ...ring.slice(backAt).reverse(), split];
  const store: V2[] = [split, ...ring.slice(8, backAt).reverse(), local(WALL_S, WALL_Q)];
  // The outlines above run the other way round from the one in the file, and walls need to know their outside
  const walls = (P: V2[], m: THREE.Material, top: number, skip: (a: V2, c: V2) => boolean) => {
    let area = 0;
    P.forEach(([x, z], i) => (area += x * P[(i + 1) % P.length][1] - P[(i + 1) % P.length][0] * z));
    P.forEach((a, i) => {
      const c = P[(i + 1) % P.length];
      if (Math.hypot(a[0] - c[0], a[1] - c[1]) < 0.2 || skip(a, c)) return;
      const w = area > 0 ? edge(c, a, 1) : edge(a, c, -1);
      face(g, w, m, 5, top);
      slab(g, w, o.metal, top - 0.12, top + 0.14, 0, 0.3);
    });
  };
  const inFront = (p: V2) => p[0] * N[0] + p[1] * N[1] > -0.1;
  walls(shops, o.block, ROOF, (a, c) => (inFront(a) && inFront(c)) || (Math.abs(a[0] * D[0] + a[1] * D[1] - WALL_S) < 0.1 && Math.abs(c[0] * D[0] + c[1] * D[1] - WALL_S) < 0.1));
  walls(store, o.block, STORE_ROOF, () => false);
  lid(g, shops, o.roof, ROOF);
  lid(g, store, o.lightRoof, STORE_ROOF - 0.05);
  for (const [s, q, size] of UNITS) {
    const y = s < WALL_S ? STORE_ROOF : ROOF;
    const [x, z] = local(s, q);
    put(g, new THREE.BoxGeometry(size, 1.15, size * 0.75), o.unit, x, y + 0.65, z, Math.atan2(N[0], N[1]), true);
  }

  // ------------------------------------------------------------ the walks
  walk(g, o.walk, CURB_S, LONG, (s, outer) => local(s, outer ? CURB_Q : -BACK - 0.05), rowFloor, CURB_Q + BACK);
  walk(g, o.walk, -BACK, WALL_Q, (q, outer) => local(outer ? CURB_S : WALL_S - 0.05, q), (q) => storeFloor(Math.max(q, CURB_Q)), CURB_S - WALL_S);

  // ------------------------------------------------------------ shop fronts
  const front = facingLot(-BACK, 0, LONG);
  face(g, front, o.stone, 5.5, SOFFIT + 0.05);
  face(g, facingRow(WALL_S, WALL_Q, -BACK), o.stone, 5.5, STORE_ROOF - 0.2, 0, WALL_Q + BACK, 0.02);
  /** Glass over a low wall, with bars and a double door in the middle. */
  const glazing = (w: EdgeWall, from: number, to: number, floor: number, top: number, doors: number, off = 0) => {
    slab(g, w, o.knee, floor - 0.1, floor + 0.45, off + 0.05, 0.14, from, to);
    slab(g, w, o.frame, floor + 0.45, top, off + 0.02, 0.08, from, to);
    const wide = (to - from) / Math.max(1, Math.round((to - from) / 5));
    for (let t = from; t < to - 0.1; t += wide) pane(g, w, o.shop, floor + 0.52, top - 0.07, off + 0.07, t + 0.07, t + wide - 0.07);
    const bars = Math.round((to - from) / 1.55);
    for (let i = 1; i < bars; i++) slab(g, w, o.frame, floor + 0.45, top, off + 0.08, 0.05, from + ((to - from) * i) / bars - 0.03, from + ((to - from) * i) / bars + 0.03);
    for (let i = 0; i < doors; i++) {
      const mid = from + ((to - from) * (i + 0.5)) / doors;
      slab(g, w, o.frame, floor - 0.05, floor + 2.5, off + 0.09, 0.14, mid - 1, mid + 1);
      for (const d of [-0.48, 0.48]) pane(g, w, o.door, floor + 0.14, floor + 2.35, off + 0.17, mid + d - 0.4, mid + d + 0.4);
    }
  };
  for (const { from, to } of BAYS) {
    const floor = rowFloor((from + to) / 2);
    slab(g, front, o.cream, floor - 0.6, SOFFIT, 0.12, 0.24, from - 0.25, from + 0.25);
    glazing(front, from + 0.45, to - 0.45, floor, floor + 2.95, to - from > 17 ? 2 : 1);
  }
  slab(g, front, o.cream, 5.8, SOFFIT, 0.12, 0.24, LONG - 0.3, LONG);

  // ------------------------------------------------------------ the canopy
  const rim = facingLot(0, 0, LONG);
  const ceiling = new THREE.PlaneGeometry(LONG, BACK);
  ceiling.rotateX(Math.PI / 2);
  const middle = local(LONG / 2, -BACK / 2);
  put(g, ceiling, o.ceiling, middle[0], SOFFIT, middle[1], rim.ry);
  for (let s = 3; s < LONG; s += 6.1) {
    const [x, z] = local(s, -BACK / 2);
    const lamp = new THREE.PlaneGeometry(1.2, 0.3);
    lamp.rotateX(Math.PI / 2);
    put(g, lamp, o.lamp, x, SOFFIT - 0.02, z, rim.ry);
  }
  /** Boards hung on a wall: a panel in its own color, or letters straight on the band. */
  const hang = (w: EdgeWall, text: string, mid: number, y: number, wide: number, high: number, off: number, bg: string | null, ink: string, script = false, wall = CREAM) => {
    const [x, z] = w.at(mid, off);
    put(g, sheet.board(text, wide, high, bg, ink, script, wall), sheet.material, x, y, z, w.ry);
  };
  const raised = (s: number) => FRONTS.some((f) => s > f.from - 0.01 && s < f.to - 0.01);
  let open = 0;
  const stretch = (from: number, to: number) => {
    if (to - from < 0.5) return;
    slab(g, rim, o.cream, SOFFIT - 0.05, BAND, -0.15, 0.3, from, to);
    // Green metal slopes back from the band to the flat roof
    const slope = new THREE.BoxGeometry(to - from, 0.08, 1.35);
    slope.rotateX(Math.atan2(ROOF - BAND, 1.2));
    const [x, z] = rim.at((from + to) / 2, -0.45);
    put(g, slope, o.green, x, (ROOF + BAND) / 2 + 0.06, z, rim.ry, true);
    slab(g, rim, o.green, BAND - 0.2, BAND + 0.04, 0.16, 0.1, from, to);
    for (let s = from + 1; s < to; s += 1.2) {
      const rib = new THREE.BoxGeometry(0.05, 0.07, 1.35);
      rib.rotateX(Math.atan2(ROOF - BAND, 1.2));
      const [rx, rz] = rim.at(s, -0.45);
      put(g, rib, o.green, rx, (ROOF + BAND) / 2 + 0.12, rz, rim.ry);
    }
  };
  for (const f of FRONTS) {
    stretch(open, f.from);
    open = f.to;
    // A taller front of plain plaster with a cap, broad piers at its ends
    slab(g, rim, o.stone, SOFFIT - 0.05, TALL, 0.05, 0.6, f.from, f.to);
    slab(g, rim, o.cream, TALL - 0.05, TALL + 0.28, 0.08, 0.9, f.from - 0.12, f.to + 0.12);
    slab(g, rim, o.cream, SOFFIT - 0.05, SOFFIT + 0.4, 0.09, 0.62, f.from, f.to);
    for (const s of [f.from, f.to]) slab(g, edge(local(s, 0), local(s, -2.4), 1), o.stone, ROOF - 0.2, TALL, 0, 0.3);
    for (const { shop, from, to } of f.shops) {
      const wide = Math.min((to - from) * 0.72, shop.script ? 8.5 : 9.5);
      hang(rim, shop.text, (from + to) / 2, 12.35, wide, to - from > 10 ? 1.9 : 1.1, 0.37, null, shop.ink, shop.script, STONE);
      if (from > f.from + 0.1) slab(g, rim, o.cream, SOFFIT - 0.05, TALL, 0.36, 0.08, from - 0.14, from + 0.14);
    }
  }
  stretch(open, LONG);
  for (const { shop, from, to } of BAYS) {
    if (shop.tall) continue;
    hang(rim, shop.text, (from + to) / 2, (SOFFIT + BAND) / 2 - 0.05, Math.min((to - from) * 0.84, 8.5), shop.bg ? 0.92 : 0.86, 0.02, shop.bg ?? null, shop.ink, shop.script);
  }
  for (let s = 0.4; s <= LONG; s += (LONG - 0.8) / 33) {
    const thick = raised(s) ? 0.7 : 0.42;
    const floor = rowFloor(s);
    slab(g, rim, raised(s) ? o.stone : o.cream, floor - 0.5, SOFFIT, -0.3, thick, s - thick / 2, s + thick / 2);
    slab(g, rim, o.knee, floor - 0.05, floor + 0.55, -0.3, thick + 0.08, s - thick / 2 - 0.04, s + thick / 2 + 0.04);
    const [a, b] = [at(s - thick / 2, -0.3), at(s + thick / 2, -0.3)];
    collider.addBarrierSegment(a[0], a[1], b[0], b[1]);
  }

  // ------------------------------------------------------------ Burlington, with a porch at each end of its front
  const big = facingRow(WALL_S, WALL_Q, -BACK);
  /** Along the store's front, from the left, for a distance out over the lot. */
  const from = (q: number) => WALL_Q - q;
  slab(g, big, o.cream, STORE_ROOF - 0.9, STORE_ROOF, 0.1, 0.25);
  for (let q = 4; q < WALL_Q; q += 7.98) slab(g, big, o.cream, 5.8, STORE_ROOF - 0.9, 0.06, 0.14, from(q) - 0.3, from(q) + 0.3);
  const porch = (q0: number, q1: number, out: number, soffit: number, gable: number | null) => {
    const w = facingRow(WALL_S + out, WALL_Q, -BACK);
    const [t0, t1] = [from(q1), from(q0)];
    slab(g, w, o.cream, soffit, soffit + 1.05, -0.15, 0.3, t0, t1);
    for (const t of [t0, t1]) {
      const q = WALL_Q - t;
      slab(g, edge(local(WALL_S, q), local(WALL_S + out, q), q === q0 ? 1 : -1), o.cream, soffit, soffit + 1.05, 0, 0.3);
    }
    const [mx, mz] = big.at((t0 + t1) / 2, out / 2);
    const under = new THREE.PlaneGeometry(t1 - t0, out);
    under.rotateX(Math.PI / 2);
    put(g, under, o.ceiling, mx, soffit + 0.02, mz, big.ry);
    const rise = 1.5;
    const slope = new THREE.BoxGeometry(t1 - t0 + 0.5, 0.1, Math.hypot(rise, out + 0.4));
    slope.rotateX(Math.atan2(rise, out + 0.4));
    put(g, slope, o.metal, mx, soffit + 1.05 + rise / 2, mz, big.ry, true);
    const posts = Math.round((t1 - t0) / 5.2);
    for (let i = 0; i <= posts; i++) {
      const t = t0 + 0.3 + ((t1 - t0 - 0.6) * i) / posts;
      if (gable !== null && Math.abs(WALL_Q - t - gable) < 3) continue;
      const floor = storeFloor(Math.max(CURB_Q, WALL_Q - t));
      slab(g, w, o.cream, floor - 0.5, soffit, -0.3, 0.5, t - 0.25, t + 0.25);
      slab(g, w, o.knee, floor - 0.05, floor + 0.55, -0.3, 0.58, t - 0.29, t + 0.29);
      const [a, b] = [at(WALL_S + out - 0.3, WALL_Q - t - 0.25), at(WALL_S + out - 0.3, WALL_Q - t + 0.25)];
      collider.addBarrierSegment(a[0], a[1], b[0], b[1]);
    }
    return w;
  };
  // The entrance, under a gable that breaks through the roof of the porch
  const door = 13;
  const entry = porch(0.6, 30, 4.5, 10.6, door);
  const gable = new THREE.Shape([new THREE.Vector2(-5.5, 0), new THREE.Vector2(5.5, 0), new THREE.Vector2(5.5, 2.4), new THREE.Vector2(0, 4.3), new THREE.Vector2(-5.5, 2.4)]);
  const block = new THREE.ExtrudeGeometry(gable, { depth: 4.9, bevelEnabled: false });
  const [bx, bz] = big.at(from(door), 0);
  put(g, block, o.stone, bx, 10.55, bz, big.ry, true);
  for (const side of [-1, 1]) {
    const slope = new THREE.BoxGeometry(Math.hypot(5.8, 2) + 0.1, 0.14, 5.3);
    slope.rotateZ(-side * Math.atan2(1.9, 5.5));
    slope.translate(side * 2.85, 3.36, 2.55);
    put(g, slope, o.metal, bx, 10.55 + 0.1, bz, big.ry, true);
  }
  hang(big, 'Burlington', from(door), 12.2, 8.6, 1.75, 4.95, null, '#c1152f', true, STONE);
  const entryFloor = storeFloor(door);
  glazing(big, from(door) - 4.6, from(door) + 4.6, entryFloor, entryFloor + 3.1, 2);
  for (const q of [door - 5.4, door + 5.4]) slab(g, entry, o.stone, storeFloor(Math.max(CURB_Q, q)) - 0.5, 10.6, 0, 0.8, from(q) - 0.4, from(q) + 0.4);

  porch(58.5, WALL_Q - 0.2, 3.3, 11.75, null);
  const mobile = WALL_Q - 32.1 * FOOT;
  for (const [text, ink, q0, q1] of [['T-Mobile', '#cf1273', WALL_Q - 62.5 * FOOT, mobile], ['BANK OF AMERICA', '#1b2f6d', mobile, WALL_Q]] as [string, string, number, number][]) {
    const floor = storeFloor((q0 + q1) / 2);
    glazing(big, from(q1) + 0.6, from(q0) - 0.6, floor, floor + 2.9, 1);
    hang(big, text, from((q0 + q1) / 2), 12.28, 6.6, 0.82, 3.32, null, ink);
  }

  sheet.finish();
  parent.add(g);
}
