/**
 * Broadway north of CVS, built by hand from the city assessor's street photos (for reference only, none copied): the
 * clock tower medical building, the shops, garages and apartments between Fernwood Avenue and Malden Street. Signs are
 * plain lettering, without logos. Walls no photo shows are kept plain.
 */
import * as THREE from 'three';
import { REVERE_CITY, type BuildingData } from '../data/revereCity';
import { clapboardTexture, landmarkMats, lightAtNight } from './landmarkBuildings';
import { brickTexture, finishTex, makeCanvas, put, signTexture, slateTexture, stoneTexture, texturedMat, type HeroMats } from './landmarkKit';
import { edge, face, facing, lid, outlineFrame, outward, pane, type EdgeWall, type V2 } from './outlineWalls';
import { weather } from './wear';

/** Glass front of a lit shop: shelves and shapes behind dark glass. */
export function shopTexture(glow: boolean): THREE.Texture {
  const [c, g] = makeCanvas(256, 160);
  g.fillStyle = glow ? '#3a3024' : '#262e36';
  g.fillRect(0, 0, 256, 160);
  for (let i = 0; i < 26; i++) {
    const [x, y] = [(i * 47) % 250, 62 + ((i * 31) % 70)];
    g.fillStyle = glow ? `rgba(255,${200 + ((i * 13) % 50)},150,0.35)` : ['#343a40', '#2f3942', '#3b3a3a', '#323c3c'][i % 4];
    g.fillRect(x, y, 12 + ((i * 7) % 16), 14 + ((i * 11) % 22));
  }
  const sky = g.createLinearGradient(0, 0, 0, 90);
  sky.addColorStop(0, glow ? 'rgba(255,214,150,0.7)' : 'rgba(168,190,206,0.55)');
  sky.addColorStop(1, 'rgba(120,140,155,0)');
  g.fillStyle = sky;
  g.fillRect(0, 0, 256, 90);
  return finishTex(c, false);
}

function clockFace(): THREE.Texture {
  const [c, g] = makeCanvas(128, 128);
  g.fillStyle = '#f3f1ea';
  g.fillRect(0, 0, 128, 128);
  g.translate(64, 64);
  g.fillStyle = '#26282b';
  for (let i = 0; i < 12; i++) {
    g.save();
    g.rotate((i * Math.PI) / 6);
    g.fillRect(-2.5, -54, 5, i % 3 ? 9 : 15);
    g.restore();
  }
  g.fillRect(-2.5, -44, 5, 46);
  g.save();
  g.rotate(1.05);
  g.fillRect(-3, -30, 6, 32);
  g.restore();
  return finishTex(c, false);
}

function rollDoor(): THREE.Texture {
  const [c, g] = makeCanvas(128, 128);
  g.fillStyle = '#e3e2dd';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#39434b';
  for (let i = 0; i < 3; i++) g.fillRect(6 + i * 41, 40, 35, 24);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  for (let y = 0; y < 128; y += 32) g.fillRect(0, y, 128, 2);
  return finishTex(c, false);
}

function kit(M: HeroMats) {
  const flat = (color: number, roughness = 0.8, metalness = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const brick = (base: string, mortar: string): THREE.MeshStandardMaterial => texturedMat(brickTexture(base, mortar), 0.9);
  return {
    k: landmarkMats(M),
    flat,
    brick,
    red: brick('#8a4937', '#a3705f'),
    brown: brick('#5b4037', '#766057'),
    ledge: texturedMat(stoneTexture('#8d7b66'), 0.92),
    shingle: texturedMat(slateTexture('#8a6a4c'), 0.92),
    whiteShingle: texturedMat(slateTexture('#c9cacb'), 0.9),
    roof: flat(0x9a9a96, 0.95),
    white: flat(0xeceae4, 0.7),
    black: flat(0x222428, 0.65),
    gray: flat(0x8b8f93, 0.7),
    frame: flat(0x2c2e31, 0.5, 0.2),
    shop: lightAtNight(new THREE.MeshStandardMaterial({ map: shopTexture(false), emissiveMap: shopTexture(true), emissive: 0xffd9a0, emissiveIntensity: 0.05, roughness: 0.25 })),
    dark: flat(0x1b1d20, 0.8),
    glass: flat(0x333d46, 0.2),
    roll: new THREE.MeshStandardMaterial({ map: rollDoor(), roughness: 0.6 }),
    lamp: lightAtNight(new THREE.MeshStandardMaterial({ color: 0xf2f3f1, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.6 })),
    clock: new THREE.MeshStandardMaterial({ map: clockFace(), roughness: 0.5 }),
  };
}
type Kit = ReturnType<typeof kit>;

/** Box whose brick, stone or shingles keep their real size on every side, repeating every 2.4 m. */
function tiled(w: number, h: number, d: number): THREE.BoxGeometry {
  const geo = new THREE.BoxGeometry(w, h, d);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  const sides = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
  for (let i = 0; i < uv.count; i++) {
    const [a, b] = sides[i >> 2];
    uv.setXY(i, (uv.getX(i) * a) / 2.4, (uv.getY(i) * b) / 2.4);
  }
  return geo;
}

/** Box along a wall, with the middle of its thickness `off` meters out from it. */
function slab(g: THREE.Object3D, w: EdgeWall, m: THREE.Material, y0: number, y1: number, off: number, thick: number, from = 0, to = w.L): void {
  const [x, z] = w.at((from + to) / 2, off);
  put(g, tiled(to - from, y1 - y0, thick), m, x, (y0 + y1) / 2, z, w.ry, true);
}

const SANS = 'system-ui, "Helvetica Neue", Arial, sans-serif';
const SERIF = 'Georgia, "Times New Roman", serif';

/** Lettered board on a wall. */
function sign(g: THREE.Object3D, w: EdgeWall, text: string, t0: number, t1: number, y0: number, y1: number, off: number, bg: string, fg: string, font = SANS, sub?: string): void {
  const [W, H] = [1024, Math.round((1024 * (y1 - y0)) / (t1 - t0))];
  const size = Math.min(H * (sub ? 0.42 : 0.62), (W * 1.55) / text.length);
  const map = signTexture(text, { w: W, h: H, bg, fg, font: `bold ${Math.round(size)}px ${font}`, sub, subFont: `600 ${Math.round(Math.min(H * 0.24, (W * 1.5) / (sub?.length || 1)))}px ${font}` });
  const board = lightAtNight(new THREE.MeshStandardMaterial({ map, emissiveMap: map, emissive: 0x8c8478, emissiveIntensity: 0.05, roughness: 0.7 }));
  pane(g, w, board, y0, y1, off, t0, t1);
}

/** Shop window with a frame and upright bars. */
function glazing(g: THREE.Object3D, o: Kit, w: EdgeWall, t0: number, t1: number, y0: number, y1: number, bars: number, off = 0, frame: THREE.Material = o.frame): void {
  slab(g, w, frame, y0 - 0.07, y1 + 0.07, off + 0.02, 0.08, t0 - 0.07, t1 + 0.07);
  pane(g, w, o.shop, y0, y1, off + 0.07, t0, t1);
  for (let i = 1; i < bars; i++) {
    const t = t0 + ((t1 - t0) * i) / bars;
    slab(g, w, frame, y0, y1, off + 0.08, 0.05, t - 0.035, t + 0.035);
  }
}

/** Plain window with a light frame. */
function sash(g: THREE.Object3D, o: Kit, w: EdgeWall, t: number, y: number, wide: number, high: number, off = 0, frame: THREE.Material = o.white): void {
  slab(g, w, frame, y - 0.09, y + high + 0.09, off + 0.02, 0.08, t - wide / 2 - 0.09, t + wide / 2 + 0.09);
  pane(g, w, o.glass, y, y + high, off + 0.07, t - wide / 2, t + wide / 2);
  slab(g, w, frame, y, y + high, off + 0.075, 0.03, t - 0.03, t + 0.03);
}

function doorway(g: THREE.Object3D, o: Kit, w: EdgeWall, t: number, wide = 1.0, off = 0, m: THREE.Material = o.frame): void {
  slab(g, w, m, -0.1, 2.35, off + 0.03, 0.1, t - wide / 2, t + wide / 2);
  pane(g, w, o.glass, 0.35, 2.15, off + 0.09, t - wide / 2 + 0.14, t + wide / 2 - 0.14);
}

/** Sloping cloth awning. */
function awning(g: THREE.Object3D, w: EdgeWall, m: THREE.Material, t0: number, t1: number, y0: number, y1: number, out: number): void {
  const rise = y1 - y0;
  const [x, z] = w.at((t0 + t1) / 2, out / 2);
  const top = new THREE.BoxGeometry(t1 - t0, 0.06, Math.hypot(rise, out));
  top.rotateX(Math.atan2(rise, out));
  put(g, top, m, x, (y0 + y1) / 2, z, w.ry, true);
  slab(g, w, m, y0 - 0.32, y0 + 0.02, out, 0.05, t0, t1);
}

/** Sloped band of shingles around the top of a wall; bands on neighboring walls meet at the corner. */
function mansard(g: THREE.Object3D, w: EdgeWall, m: THREE.Material, y0: number, y1: number, out: number): void {
  const [a, b, h] = [w.L / 2, w.L / 2 + out, y1 - y0];
  const slope = Math.hypot(h, out) / 2.4;
  const [bl, br, tl, tr] = [[-b, 0, out], [b, 0, out], [-a, h, 0], [a, h, 0]];
  const [kl, kr] = [[-a, 0, 0], [a, 0, 0]];
  const pos = [bl, br, tr, bl, tr, tl, kl, kr, br, kl, br, bl, kl, bl, tl, br, kr, tr];
  const u = (x: number): number => (x + b) / 2.4;
  const uv = [[u(-b), 0], [u(b), 0], [u(a), slope], [u(-b), 0], [u(a), slope], [u(-a), slope], ...Array.from({ length: 12 }, () => [0.1, 0.1])];
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos.flat(), 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv.flat(), 2));
  geo.computeVertexNormals();
  const [x, z] = w.at(w.L / 2, 0.02);
  put(g, geo, m, x, y0, z, w.ry, true);
}

interface Shell {
  g: THREE.Group;
  deep: number;
  P: V2[];
  o: Kit;
}

/** Plain walls and a flat roof on the whole outline; fronts are added on top. */
function shell(s: Shell, H: number, wall: THREE.Material, cap: THREE.Material, skip: number[] = []): void {
  const out = outward(s.P);
  lid(s.g, s.P, s.o.roof, H - 0.25);
  if (wall instanceof THREE.MeshStandardMaterial) weather(wall, 'shop');
  s.P.forEach((p, i) => {
    const w = edge(p, s.P[(i + 1) % s.P.length], out);
    if (!skip.includes(i)) face(s.g, w, wall, -s.deep, H);
    slab(s.g, w, cap, H - 0.04, H + 0.12, 0, 0.32);
  });
}

type Build = (s: Shell) => void;

// ---------------------------------------------------------------------------
// 454 Broadway: cream and brick medical building with a clock tower on the corner of Fernwood Avenue
// ---------------------------------------------------------------------------
const clockTower: Build = (s) => {
  const { g, o, P, deep } = s;
  const cream = o.flat(0xcfc7b6, 0.85);
  const taupe = o.flat(0x9b9080, 0.8);
  const H = 12.3;
  shell(s, H, cream, taupe);
  const [side, main] = [facing(P, 0), facing(P, 5)];
  for (const w of [side, main]) {
    slab(g, w, taupe, H - 0.1, H + 0.35, 0.35, 1.5);
    slab(g, w, o.k.stone, 4.45, 4.75, 0.05, 0.22);
    slab(g, w, o.k.stone, 8.35, 8.5, 0.03, 0.14);
    slab(g, w, o.red, -deep, 0.75, 0.04, 0.16);
    const n = Math.round((w.L - 7) / 5.6);
    const from = w === main ? 6.6 : 0.4;
    const step = (w.L - 7) / n;
    for (let i = 0; i <= n; i++) slab(g, w, o.red, -deep, 3.6, 0.08, 0.26, from + i * step - 0.45, from + i * step + 0.45);
    for (let i = 0; i < n; i++) glazing(g, o, w, from + i * step + 0.75, from + (i + 1) * step - 0.75, 0.85, 3.7, 3);
    const m = Math.round((w.L - 7) / 2.8);
    for (let i = 0; i < m; i++) for (const y of [5.4, 9.2]) {
      const t = from + ((i + 0.5) * (w.L - 7)) / m;
      slab(g, w, o.frame, y - 0.06, y + 1.86, 0.02, 0.08, t - 0.66, t + 0.66);
      pane(g, w, o.glass, y, y + 1.8, 0.07, t - 0.6, t + 0.6);
    }
  }
  // Tower: brick corner piers, two tall windows with railings on each side, clocks under a wide roof
  const T = 16.6;
  const S = 6.0;
  for (const [w, t0] of [[main, 0], [side, side.L - S]] as [EdgeWall, number][]) {
    slab(g, w, cream, -deep, T, -S / 2 + 0.35, S, t0 - (w === main ? 0.35 : 0), t0 + S + (w === main ? 0 : 0.35));
    for (const t of [t0 - (w === main ? 0.35 : 0), t0 + S - (w === main ? 1.1 : 0.75)]) slab(g, w, o.red, -deep, 14.4, 0.42, 0.3, t, t + 1.1);
    for (const y of [5.3, 9.1]) {
      glazing(g, o, w, t0 + 1.35, t0 + 4.65, y, y + 2.6, 3, 0.36);
      slab(g, w, o.k.copper, y - 0.1, y + 0.8, 0.95, 0.06, t0 + 1.1, t0 + 4.9);
      slab(g, w, o.k.copper, y - 0.16, y - 0.04, 0.68, 0.6, t0 + 1.1, t0 + 4.9);
    }
    slab(g, w, o.dark, -0.1, 3.3, 0.37, 0.06, t0 + 1.0, t0 + 5.0);
    sign(g, w, 'REVERE CARE CENTER', t0 + 0.9, t0 + 5.1, 3.35, 3.95, 0.5, '#2f7fc1', '#ffffff');
    const [x, z] = w.at(t0 + S / 2, 0.4);
    put(g, new THREE.CircleGeometry(0.95, 28), o.k.stone, x, 13.5, z, w.ry);
    const [cx, cz] = w.at(t0 + S / 2, 0.44);
    put(g, new THREE.CircleGeometry(0.78, 28), o.clock, cx, 13.5, cz, w.ry);
  }
  const [tx, tz] = main.at(S / 2 - 0.1, -S / 2 + 0.3);
  put(g, new THREE.BoxGeometry(S + 2.6, 0.45, S + 2.6), taupe, tx, T + 0.2, tz, main.ry, true);
  put(g, new THREE.BoxGeometry(S + 1.2, 0.4, S + 1.2), taupe, tx, T - 0.2, tz, main.ry);
};

// ---------------------------------------------------------------------------
// 488 Broadway: low corner restaurant, brown boards under cream, dark green shutters, door across the corner
// ---------------------------------------------------------------------------
const cornerRestaurant: Build = (s) => {
  const { g, o, P, deep } = s;
  const brown = o.flat(0x79654e, 0.88);
  const boards = o.flat(0xd6cbb9, 0.85);
  const green = o.flat(0x26392f, 0.8);
  // Cut the street corner off for the entrance
  const cut = 2.7;
  const toward = (a: V2, c: V2): V2 => {
    const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
    return [a[0] + ((c[0] - a[0]) * cut) / L, a[1] + ((c[1] - a[1]) * cut) / L];
  };
  const ring = [toward(P[0], P[1]), ...P.slice(1), toward(P[0], P[7])];
  const H = 4.7;
  shell({ ...s, P: ring }, H, brown, o.frame);
  const [side, main, door] = [facing(ring, 0), facing(ring, 7), facing(ring, 8)];
  for (const w of [side, main, door]) slab(g, w, boards, 2.95, H, 0.05, 0.14);
  slab(g, door, o.k.stone, -deep, 0.18, 0.5, 1.3, 0.1, door.L - 0.1);
  doorway(g, o, door, door.L / 2, 1.15);
  sign(g, door, 'MARGARITAS & MARTINIS', -0.35, door.L + 0.35, 2.75, 4.75, 0.36, '#26392f', '#f1ead6', SERIF, 'RESTAURANT');
  slab(g, door, green, 2.7, 4.8, 0.26, 0.16, -0.4, door.L + 0.4);
  const shutters = (w: EdgeWall, ts: number[]): void => {
    for (const t of ts) {
      glazing(g, o, w, t - 1.1, t + 1.1, 1.25, 2.75, 2);
      awning(g, w, green, t - 1.25, t + 1.25, 2.95, 4.35, 0.9);
    }
  };
  shutters(main, main.L > 9 ? [2.0, 5.2, 8.4] : [2.0, 5.2]);
  shutters(side, [side.L - 2]);
};

// ---------------------------------------------------------------------------
// 510 and 516 Broadway: hair studio behind a black awning, and the brick garage set back beside it
// ---------------------------------------------------------------------------
const studioAndGarage: Build = (s) => {
  const { g, o, P } = s;
  shell(s, 4.9, o.red, o.frame);
  const w = facing(P, 7);
  const boards = o.flat(0xb3a593, 0.85);
  slab(g, w, o.black, -s.deep, 3.6, 0.03, 0.12);
  slab(g, w, boards, 3.5, 5.0, 0.06, 0.2);
  for (const t of [0, w.L - 0.6]) slab(g, w, o.k.whitewash, -s.deep, 3.9, 0.12, 0.3, t, t + 0.6);
  glazing(g, o, w, 1.9, 5.2, 1.0, 2.95, 2, 0.08);
  doorway(g, o, w, 6.3, 1.0, 0.08);
  awning(g, w, o.black, 0.1, w.L - 0.1, 3.3, 4.2, 1.1);
  sign(g, w, 'H2O HAIR STUDIO', 2.4, 5.6, 3.02, 3.3, 1.14, '#26282c', '#d9d6cd', SERIF);
  const b = facing(P, 5);
  const bays = 4;
  const step = b.L / bays;
  for (let i = 0; i < bays; i++) {
    const t = (i + 0.5) * step;
    slab(g, b, o.frame, -0.1, 3.55, 0.02, 0.08, t - 1.95, t + 1.95);
    pane(g, b, i === 1 ? o.dark : o.roll, 0, 3.45, 0.08, t - 1.85, t + 1.85);
    for (const q of [-2.3, 2.3]) slab(g, b, o.black, 3.1, 3.4, 0.12, 0.2, t + q - 0.08, t + q + 0.08);
  }
  sign(g, b, 'AUTO REPAIR', b.L / 2 - 2.6, b.L / 2 + 2.6, 3.7, 4.75, 0.08, '#efe3c4', '#b3262d');
};

// ---------------------------------------------------------------------------
// 529 to 535 Broadway: salmon-painted restaurant and the old metal-front shops up to the corner
// ---------------------------------------------------------------------------
const polloAndShops: Build = (s) => {
  const { g, o, P, deep } = s;
  const block = o.flat(0xb4aca0, 0.9);
  const metal = o.flat(0xb7b9ba, 0.45, 0.35);
  const salmon = o.flat(0xcf7a60, 0.85);
  const umber = o.flat(0x6b3527, 0.88);
  const cubes = o.flat(0xb9c7c9, 0.3);
  shell(s, 4.4, block, o.frame);
  const w = facing(P, 1);
  const half = 18.6;
  // Metal-front shops
  slab(g, w, metal, 3.1, 4.6, 0.55, 1.2, 0, half);
  for (let t = 0.3; t < half; t += 0.42) slab(g, w, o.gray, 3.15, 4.55, 1.16, 0.02, t, t + 0.05);
  slab(g, w, metal, -deep, 0.55, 0.05, 0.16, 0, half);
  for (const [t0, t1, bars] of [[1.4, 10.4, 6], [13.6, half - 0.4, 3]]) glazing(g, o, w, t0, t1, 0.6, 3.0, bars, 0.04, metal);
  for (const t of [0.7, 11.2, 12.7]) doorway(g, o, w, t, 1.0, 0.06);
  // Restaurant
  const top = 5.7;
  slab(g, w, salmon, 1.2, top, 0.1, 0.4, half, w.L);
  slab(g, w, umber, -deep, 1.25, 0.12, 0.44, half, w.L);
  slab(g, w, umber, top - 0.02, top + 0.14, 0.1, 0.5, half, w.L);
  const run = w.L - half;
  for (let i = 0; i < 3; i++) {
    const [t0, t1] = [half + (run * i) / 3 + 0.55, half + (run * (i + 1)) / 3 - 0.55];
    slab(g, w, o.white, 3.15, 3.95, 0.3, 0.08, t0, t1);
    if (i) {
      glazing(g, o, w, t0, t1, 1.55, 3.0, 5, 0.3);
      slab(g, w, cubes, 0.6, 1.5, 0.3, 0.1, t0, t1);
    } else {
      glazing(g, o, w, t0, t1 - 2.4, 1.55, 3.0, 3, 0.3);
      slab(g, w, cubes, 0.6, 1.5, 0.3, 0.1, t0, t1 - 2.4);
      doorway(g, o, w, t1 - 1.2, 1.9, 0.3);
    }
  }
  sign(g, w, 'POLLO ROYAL', half + run * 0.36, half + run * 0.76, 4.25, 5.35, 0.33, '#cf7a60', '#6d1420', SERIF);
};

// ---------------------------------------------------------------------------
// 549 Broadway: gray stucco barber shop with a stepped, arched top and a long black awning
// ---------------------------------------------------------------------------
const barberShop: Build = (s) => {
  const { g, o, P, deep } = s;
  const stucco = o.flat(0xa5a29b, 0.92);
  shell(s, 4.5, stucco, o.gray, [1]);
  const w = facing(P, 1);
  const L = w.L;
  const f = new THREE.Shape();
  f.moveTo(0, -deep);
  f.lineTo(L, -deep);
  f.lineTo(L, 4.9);
  f.lineTo(L - 1.3, 4.9);
  f.lineTo(L - 1.3, 5.3);
  f.lineTo(L - 2.6, 5.3);
  f.quadraticCurveTo(L / 2, 6.7, 2.6, 5.3);
  f.lineTo(1.3, 5.3);
  f.lineTo(1.3, 4.9);
  f.lineTo(0, 4.9);
  f.closePath();
  const [x, z] = w.at(0, -0.2);
  put(g, new THREE.ExtrudeGeometry(f, { depth: 0.28, bevelEnabled: false }), stucco, x, 0, z, w.ry, true);
  glazing(g, o, w, 1.0, 5.2, 1.35, 3.1, 3, 0.08, o.white);
  glazing(g, o, w, 5.6, 6.5, 1.35, 3.1, 1, 0.08, o.white);
  doorway(g, o, w, 7.2, 0.95, 0.08);
  glazing(g, o, w, 7.95, 8.7, 1.35, 3.1, 1, 0.08, o.white);
  awning(g, w, o.black, 0.7, L - 0.2, 3.25, 4.45, 1.15);
  const [ax, az] = w.at(L / 2 + 0.3, 0.64);
  const map = signTexture('Upper Echelon - Barber Shop', { w: 1024, h: 128, bg: '#222428', fg: '#efece4', font: 'italic bold 74px "Brush Script MT", "Segoe Script", cursive' });
  const cloth = new THREE.PlaneGeometry(L - 2.2, 0.72);
  cloth.rotateX(-(Math.PI / 2 - Math.atan2(1.2, 1.15)));
  put(g, cloth, new THREE.MeshStandardMaterial({ map, roughness: 0.85 }), ax, 3.93, az, w.ry);
  const [dx, dz] = w.at(L / 2, 0.1);
  const tile = new THREE.PlaneGeometry(0.42, 0.42);
  tile.rotateZ(Math.PI / 4);
  put(g, tile, o.flat(0x6f97a0, 0.5), dx, 5.25, dz, w.ry);
};

// ---------------------------------------------------------------------------
// 551 Broadway: gabled gray house with a beige salon built onto the front
// ---------------------------------------------------------------------------
const houseWithSalon: Build = (s) => {
  const { g, o, P, deep } = s;
  const beige = o.flat(0xa89d7e, 0.9);
  const siding = texturedMat(clapboardTexture('#8c8a87'), 0.85);
  const w = facing(P, 1);
  const D = facing(P, 0).L;
  const front = 5.2;
  slab(g, w, beige, -deep, 3.75, -front / 2, front, 0, w.L);
  slab(g, w, o.white, 3.7, 3.85, -front / 2 + 0.05, front + 0.3, -0.12, w.L + 0.12);
  slab(g, w, siding, -deep, 5.7, -(front + D) / 2, D - front, 0.05, w.L - 0.05);
  const roof = new THREE.Shape([new THREE.Vector2(-w.L / 2 - 0.4, 0), new THREE.Vector2(w.L / 2 + 0.4, 0), new THREE.Vector2(0, 4.1)]);
  const [x, z] = w.at(w.L / 2, -D);
  put(g, new THREE.ExtrudeGeometry(roof, { depth: D - front + 0.35, bevelEnabled: false }), o.flat(0x3a3b3e, 0.92), x, 5.65, z, w.ry, true);
  const gable = new THREE.Shape([new THREE.Vector2(-w.L / 2 + 0.05, 0), new THREE.Vector2(w.L / 2 - 0.05, 0), new THREE.Vector2(0, 3.7)]);
  const [gx, gz] = w.at(w.L / 2, -front + 0.38);
  put(g, new THREE.ShapeGeometry(gable), o.flat(0x8c8a87, 0.88), gx, 5.7, gz, w.ry);
  sash(g, o, w, w.L / 2, 7.0, 0.9, 1.35, -front + 0.38, o.frame);
  sash(g, o, w, w.L * 0.62, 4.1, 2.3, 1.2, -front + 0.02, o.frame);
  glazing(g, o, w, 0.7, 2.9, 1.15, 3.0, 2);
  glazing(g, o, w, 4.4, 6.5, 1.15, 3.0, 2);
  doorway(g, o, w, 3.65, 1.0);
  slab(g, w, o.k.stone, -deep, 0.2, 0.5, 1.1, 3.0, 4.3);
  sign(g, w, 'THE BLONDE SALON', 1.7, 5.4, 3.1, 3.75, 0.1, '#25272b', '#e6cf6e', SERIF);
  for (const t of [2.0, 3.0, 4.0, 5.0]) slab(g, w, o.black, 3.95, 4.05, 0.35, 0.7, t - 0.03, t + 0.03);
};

// ---------------------------------------------------------------------------
// 557 Broadway: low brick spa with white-barred windows and a sign board
// ---------------------------------------------------------------------------
const brickSpa: Build = (s) => {
  const { g, o, P } = s;
  shell(s, 4.5, o.flat(0x8f4a35, 0.9), o.white);
  const w = facing(P, 1);
  face(g, w, o.red, -s.deep, 4.5, 0, w.L, 0.03);
  slab(g, w, o.white, 4.0, 4.55, 0.3, 0.7);
  glazing(g, o, w, 3.2, w.L - 0.3, 1.6, 3.7, 4, 0.05, o.white);
  for (const y of [2.3, 3.0]) slab(g, w, o.white, y - 0.03, y + 0.03, 0.14, 0.04, 3.2, w.L - 0.3);
  sign(g, w, 'SKINCARE & SPA', 0.4, 2.7, 2.0, 3.7, 0.12, '#dcdad0', '#5b4a52', SERIF);
  doorway(g, o, w, 3.0, 0.9, 0.06);
  const n = facing(P, 2);
  for (const t of [3, 6.6]) sash(g, o, n, n.L - t, 1.9, 1.3, 1.6);
};

// ---------------------------------------------------------------------------
// Gas stations: the buildings behind the canopies at 485, 500 and 540 Broadway
// ---------------------------------------------------------------------------
const ochreGarage: Build = (s) => {
  const { g, o, P, deep } = s;
  const ochre = o.flat(0xd09a35, 0.85);
  const orange = o.flat(0xc9622a, 0.8);
  shell(s, 4.5, ochre, orange);
  const w = facing(P, 1);
  const step = w.L / 3;
  ['TUNE-UPS', 'STATE INSPECTIONS', 'STARTERS'].forEach((label, i) => {
    const t = (i + 0.5) * step;
    slab(g, w, orange, -0.1, 3.45, 0.03, 0.1, t - 1.7, t + 1.7);
    pane(g, w, o.dark, 0, 3.3, 0.09, t - 1.55, t + 1.55);
    sign(g, w, label, t - 1.05, t + 1.05, 3.65, 4.0, 0.08, '#2c62a8', '#ffffff');
  });
  for (const t of [0.25, step, step * 2, w.L - 0.25]) slab(g, w, o.ledge, -deep, 1.5, 0.08, 0.24, t - 0.42, t + 0.42);
};

const shingledGarage: Build = (s) => {
  const { g, o, P } = s;
  shell(s, 5.2, o.red, o.white);
  const w = facing(P, 5);
  mansard(g, w, o.shingle, 3.9, 5.3, 0.6);
  for (const i of [0, 4]) mansard(g, facing(P, i), o.shingle, 3.9, 5.3, 0.6);
  for (const t of [7.0, 11.2]) {
    slab(g, w, o.frame, -0.1, 3.5, 0.02, 0.08, t - 1.85, t + 1.85);
    pane(g, w, o.dark, 0, 3.4, 0.08, t - 1.75, t + 1.75);
  }
  slab(g, w, o.flat(0x9c2f2a), 0.2, 3.4, 0.1, 0.1, 8.95, 9.3);
  glazing(g, o, w, 0.7, 2.0, 1.0, 2.3, 1);
  doorway(g, o, w, 2.8, 0.95);
  sign(g, w, 'REVERE AUTO SERVICE', 2.2, 4.8, 2.6, 3.75, 0.14, '#efc21a', '#202124');
};

const cornerStore: Build = (s) => {
  const { g, o, P, deep } = s;
  const tan = o.flat(0xcbb79c, 0.85);
  const band = o.flat(0x6e4a2f, 0.8);
  const lime = o.flat(0x8dbb3f, 0.6);
  shell(s, 4.1, tan, o.white);
  const w = facing(P, 3);
  slab(g, w, band, 2.95, 4.1, 0.12, 0.3, 3.4, w.L);
  slab(g, w, lime, 2.85, 2.97, 0.16, 0.34, 3.4, w.L);
  slab(g, w, tan, -deep, 4.7, 0.15, 0.7, 0, 3.4);
  sign(g, w, "ELI'S", 0.75, 2.65, 2.9, 4.1, 0.52, '#2b2d30', '#ffffff');
  slab(g, w, o.ledge, -deep, 1.0, 0.08, 0.24, 7.0, w.L);
  glazing(g, o, w, 7.3, w.L - 0.5, 1.1, 2.6, 4);
  doorway(g, o, w, 5.4, 1.9);
};

// ---------------------------------------------------------------------------
// Open canopies over the pumps at 487, 502 and 522 Broadway
// ---------------------------------------------------------------------------
const canopy =
  (street: number, name: string, base: number, band: number, bg: string, fg: string): Build =>
  (s) => {
    const { g, o, P } = s;
    const [fascia, stripe] = [o.flat(base, 0.5), o.flat(band, 0.5)];
    const w = facing(P, street);
    const back = facing(P, (street + (P.length > 4 ? 3 : 2)) % P.length);
    const wide = Math.max(w.L, back.L);
    const xs = P.map((p) => p[0]);
    const zs = P.map((p) => p[1]);
    const mid: V2 = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
    const [fx, fz] = w.at(w.L / 2, 0);
    const half = Math.hypot(fx - mid[0], fz - mid[1]);
    slab(g, w, fascia, 4.4, 5.35, -half, half * 2);
    slab(g, w, stripe, 4.38, 4.6, -half, half * 2 + 0.06, -0.04, w.L + 0.04);
    slab(g, w, o.lamp, 4.34, 4.39, -half, half * 2 - 0.8, 0.4, w.L - 0.4);
    const sw = Math.min(wide * 0.4, 4.6);
    for (const e of [w, back]) sign(g, e, name, e.L / 2 - sw / 2, e.L / 2 + sw / 2, 4.66, 5.31, 0.05, bg, fg);
    const n = w.L > 16 ? 3 : 2;
    for (let i = 0; i < n; i++) {
      const t = (w.L * (i + 0.5)) / n;
      const box = (m: THREE.Material, y0: number, y1: number, along: number, deep: number, shift = 0): void => slab(g, w, m, y0, y1, -half, deep, t + shift - along / 2, t + shift + along / 2);
      box(o.white, 0, 4.4, 0.36, 0.36);
      box(o.k.stone, -s.deep, 0.16, 3.4, 1.15);
      for (const q of [-0.95, 0.95]) {
        box(o.white, 0.16, 1.95, 0.85, 0.6, q);
        box(o.dark, 0.95, 1.55, 0.6, 0.64, q);
        box(stripe, 1.95, 2.2, 0.9, 0.64, q);
      }
    }
  };

// ---------------------------------------------------------------------------
// 509 Broadway: dark brick apartments with open walkways on each floor and a stair tower
// ---------------------------------------------------------------------------
const galleryApartments: Build = (s) => {
  const { g, o, P, deep } = s;
  const H = 11.9;
  const rust = o.flat(0x8b3227, 0.85);
  shell(s, H, o.brown, o.white);
  const w = facing(P, 1);
  const end = w.L - 4.6;
  slab(g, w, o.brown, -deep, H + 0.9, -0.6, 3.4, end, w.L);
  slab(g, w, o.frame, H + 0.88, H + 1.05, -0.6, 3.6, end - 0.1, w.L + 0.1);
  slab(g, w, o.white, H - 0.1, H + 0.12, 0.9, 1.9, 0, end);
  for (const y of [3.2, 6.1, 9.0]) {
    slab(g, w, rust, y - 0.36, y, 0.75, 1.5, 0, end);
    slab(g, w, o.white, y + 0.98, y + 1.05, 1.44, 0.06, 0, end);
    for (let t = 0.1; t < end; t += 0.22) slab(g, w, o.white, y, y + 1.0, 1.44, 0.03, t - 0.015, t + 0.015);
    for (let i = 0; i < 5; i++) {
      const t = 1.1 + (i * (end - 2)) / 4.4;
      if (i % 2) sash(g, o, w, t, y + 0.9, 1.0, 1.1);
      else slab(g, w, o.white, y, y + 2.1, 0.03, 0.08, t - 0.45, t + 0.45);
    }
  }
  for (const t of [2, 5.4]) doorway(g, o, w, t, 1.0);
  for (const y of [5.2, 8.6]) glazing(g, o, w, end + 1.3, end + 3.4, y, y + 2.2, 2, 1.1);
  doorway(g, o, w, end + 2.3, 1.1, 1.1);
  const maroon = o.flat(0x5c1f2a, 0.85);
  slab(g, w, maroon, 2.7, 3.7, 2.1, 2.0, end + 0.9, end + 3.8);
  sign(g, w, '509', end + 1.6, end + 3.1, 2.85, 3.5, 3.12, '#5c1f2a', '#efe8dc', SERIF);
};

// ---------------------------------------------------------------------------
// 589 Broadway: four-story brown brick block with a white center strip and a cloth canopy
// ---------------------------------------------------------------------------
const broadwayEast: Build = (s) => {
  const { g, o, P, deep } = s;
  const H = 11.8;
  shell(s, H, o.brown, o.gray);
  const w = facing(P, 1);
  const mid = w.L / 2 + 0.4;
  slab(g, w, o.k.whitewash, 3.2, H, 0.03, 0.1, mid - 1.4, mid + 1.4);
  slab(g, w, o.k.stone, -deep, 0.6, 0.04, 0.14);
  for (const y of [1.0, 3.7, 6.5, 9.2]) for (const t of [3.2, w.L - 2.6]) {
    sash(g, o, w, t, y, 1.5, 1.35, 0, o.frame);
    slab(g, w, o.gray, y + 0.8, y + 1.15, 0.05, 0.12, t - 2.0, t - 1.2);
  }
  for (const y of [5.0, 7.9]) sash(g, o, w, mid, y, 1.4, 1.3, 0.06, o.frame);
  for (let t = 0.2; t < w.L; t += 0.5) slab(g, w, o.frame, H + 0.1, H + 0.85, -0.2, 0.03, t - 0.02, t + 0.02);
  slab(g, w, o.frame, H + 0.82, H + 0.88, -0.2, 0.05);
  slab(g, w, o.dark, -0.1, 2.6, 0.05, 0.1, mid - 1.2, mid + 1.2);
  const cloth = o.flat(0x9b8667, 0.88);
  const tube = new THREE.CylinderGeometry(1.75, 1.75, 2.7, 18, 1, false, -Math.PI / 2, Math.PI);
  tube.rotateX(Math.PI / 2);
  tube.rotateZ(Math.PI);
  tube.scale(1, 0.6, 1);
  const [x, z] = w.at(mid, 1.35);
  put(g, tube, cloth, x, 2.75, z, w.ry, true);
  sign(g, w, 'BROADWAY EAST', mid - 1.35, mid + 1.35, 2.85, 3.35, 2.74, '#9b8667', '#f4efe4', SERIF);
  for (const t of [mid - 1.6, mid + 1.6]) {
    const [px, pz] = w.at(t, 2.6);
    put(g, new THREE.CylinderGeometry(0.04, 0.04, 2.8, 6), o.frame, px, 1.4, pz);
  }
  // Balconies on the parking side
  const side = facing(P, 2);
  for (const y of [3.4, 6.2, 8.9]) for (const t of [side.L - 3, side.L - 9]) {
    slab(g, side, o.k.stone, y - 0.18, y, 0.6, 1.2, t - 1.4, t + 1.4);
    slab(g, side, o.frame, y + 0.95, y + 1.02, 1.17, 0.05, t - 1.4, t + 1.4);
    for (let q = -1.35; q < 1.4; q += 0.3) slab(g, side, o.frame, y, y + 1, 1.17, 0.03, t + q - 0.015, t + q + 0.015);
    sash(g, o, side, t, y + 0.1, 1.7, 1.9, 0, o.frame);
  }
};

// ---------------------------------------------------------------------------
// 570 Broadway: two shops under brown shingled roof edges, with maroon awnings on cream walls
// ---------------------------------------------------------------------------
const shingledShops: Build = (s) => {
  const { g, o, P, deep } = s;
  const cream = o.flat(0xddd2bb, 0.88);
  const maroon = o.flat(0x6a1f2a, 0.85);
  shell(s, 5.4, cream, o.frame);
  const brown = texturedMat(slateTexture('#6d4f3c'), 0.92);
  P.forEach((_, i) => mansard(g, facing(P, i), brown, 3.9, 5.5, 0.75));
  const w = facing(P, 3);
  for (const i of [0, 2, 3]) {
    const e = facing(P, i);
    slab(g, e, o.ledge, -deep, 0.85, 0.06, 0.2);
  }
  const mid = w.L / 2;
  slab(g, w, o.ledge, -deep, 3.9, 0.1, 0.3, mid - 0.4, mid + 0.4);
  for (const [t0, t1, door] of [[0.8, mid - 0.7, mid - 1.5], [mid + 0.7, w.L - 0.8, mid + 1.5]]) {
    const left = door < mid;
    glazing(g, o, w, left ? t0 : door + 0.8, left ? door - 0.8 : t1, 0.95, 2.75, 3);
    doorway(g, o, w, door, 1.05);
    awning(g, w, maroon, t0 - 0.15, t1 + 0.15, 2.95, 3.7, 0.95);
  }
  sign(g, w, "DOMINO'S PIZZA", 1.2, mid - 1.1, 4.05, 4.85, 0.82, '#1f5fa0', '#ffffff');
};

// ---------------------------------------------------------------------------
// 575 Broadway: two-story brick bank with a white gabled entrance
// ---------------------------------------------------------------------------
const brickBank: Build = (s) => {
  const { g, o, P, deep } = s;
  const H = 7.2;
  const red = o.brick('#8c4334', '#a66d5e');
  shell(s, H, red, o.white);
  const out = outward(P);
  P.forEach((p, i) => {
    const w = edge(p, P[(i + 1) % P.length], out);
    slab(g, w, o.white, H - 0.55, H + 0.16, 0.12, 0.4);
    if (i === 1) return;
    const n = Math.floor(w.L / 4.6);
    for (let q = 0; q < n; q++) for (const y of [1.1, 4.5]) sash(g, o, w, ((q + 0.5) * w.L) / n, y, 1.2, y > 2 ? 1.5 : 2.0);
  });
  const w = facing(P, 1);
  const mid = w.L / 2;
  for (const t of [1.1, w.L - 1.1]) for (const y of [1.0, 4.5]) sash(g, o, w, t, y, 1.15, y > 2 ? 1.5 : 2.0);
  for (const t of [mid - 2.7, mid + 2.7]) slab(g, w, red, -deep, 3.9, 0.75, 1.5, t - 0.38, t + 0.38);
  slab(g, w, o.white, 3.85, 4.3, 0.8, 1.8, mid - 3.4, mid + 3.4);
  const gable = new THREE.Shape([new THREE.Vector2(-3.4, 0), new THREE.Vector2(3.4, 0), new THREE.Vector2(0, 1.75)]);
  const [x, z] = w.at(mid, 0);
  put(g, new THREE.ExtrudeGeometry(gable, { depth: 1.62, bevelEnabled: false }), o.white, x, 4.3, z, w.ry, true);
  for (const q of [-1, 1]) {
    const rake = new THREE.BoxGeometry(3.95, 0.16, 1.95);
    rake.rotateZ(-q * Math.atan2(1.75, 3.4));
    const [rx, rz] = w.at(mid + q * 1.75, 0.85);
    put(g, rake, o.flat(0x3d4046, 0.9), rx, 5.28, rz, w.ry, true);
  }
  sign(g, w, 'ROCKLAND TRUST', mid - 1.8, mid + 1.8, 3.1, 3.65, 0.2, '#22315c', '#f2efe6', SERIF);
  slab(g, w, o.dark, -0.1, 2.75, 0.04, 0.08, mid - 1.9, mid + 1.9);
  for (const t of [mid - 1.2, mid, mid + 1.2]) doorway(g, o, w, t, 1.1, 0.05);
};

// ---------------------------------------------------------------------------
// 632 Broadway: long convenience store under a white shingled roof edge that steps up in the middle
// ---------------------------------------------------------------------------
const convenienceMart: Build = (s) => {
  const { g, o, P } = s;
  shell(s, 4.2, o.gray, o.white);
  const w = facing(P, 3);
  mansard(g, w, o.whiteShingle, 2.95, 4.5, 0.9);
  const mid = w.L / 2;
  const hood = new THREE.Shape([new THREE.Vector2(-3.4, 0), new THREE.Vector2(3.4, 0), new THREE.Vector2(2.3, 2.7), new THREE.Vector2(-2.3, 2.7)]);
  const [x, z] = w.at(mid, 0.2);
  put(g, new THREE.ExtrudeGeometry(hood, { depth: 0.75, bevelEnabled: false }), o.white, x, 2.95, z, w.ry, true);
  sign(g, w, 'BROADWAY', mid - 1.9, mid + 1.9, 3.55, 4.95, 0.98, '#f5f3ec', '#a51d26', SERIF, 'CONVENIENT MART');
  slab(g, w, o.black, 0, 2.5, 0.04, 0.08, 0.5, 1.9);
  glazing(g, o, w, 2.6, mid - 1.8, 0.5, 2.7, 4);
  glazing(g, o, w, mid + 1.9, w.L - 1.6, 0.5, 2.7, 4);
  doorway(g, o, w, mid - 0.55, 1.05);
  doorway(g, o, w, mid + 0.55, 1.05);
};

// ---------------------------------------------------------------------------
// 653, 675, 691 and 701 Broadway
// ---------------------------------------------------------------------------
const stoneCorner: Build = (s) => {
  const { g, o, P, deep } = s;
  const stucco = o.flat(0xc7b69f, 0.9);
  const siding = texturedMat(clapboardTexture('#cfc8b8'), 0.85);
  shell(s, 4.1, stucco, o.flat(0xb9a78e, 0.8));
  const w = facing(P, 3);
  const south = facing(P, 2);
  // Three-story house rising behind the shop
  slab(g, w, siding, 4.0, 9.4, -5.6, 6.6, 0, w.L - 0.6);
  slab(g, w, o.shingle, 9.35, 9.65, -5.6, 7.4, -0.4, w.L - 0.2);
  for (const y of [5.0, 7.5]) for (const t of [1.6, 4.2, 6.6]) sash(g, o, w, t, y, 1.1, 1.4, -2.3);
  for (const e of [w, south]) {
    slab(g, e, o.ledge, -deep, 1.15, 0.06, 0.2);
    for (const t of [0.35, e.L - 0.35]) slab(g, e, o.ledge, -deep, 4.0, 0.08, 0.26, t - 0.35, t + 0.35);
    slab(g, e, o.flat(0xb9a78e, 0.8), 3.95, 4.3, 0.25, 0.9);
  }
  glazing(g, o, w, 1.0, w.L - 1.0, 1.25, 2.6, 4);
  doorway(g, o, south, 1.5, 1.0, 0.06);
  glazing(g, o, south, 2.5, south.L - 0.9, 1.25, 2.4, 2);
  sign(g, south, 'CAR KEYS', 0.8, south.L - 0.8, 2.65, 3.75, 0.12, '#1e2224', '#f3f1ec');
};

const lowOffice: Build = (s) => {
  const { g, o, P } = s;
  const gray = o.flat(0xa7a294, 0.92);
  shell(s, 3.4, gray, o.white);
  const out = outward(P);
  P.forEach((p, i) => slab(g, edge(p, P[(i + 1) % P.length], out), o.white, 3.1, 3.65, 0.45, 1.2, -0.7));
  const w = facing(P, 1);
  doorway(g, o, w, 1.6, 1.0);
  sash(g, o, w, 4.2, 1.2, 2.0, 1.2);
};

const halalMarket: Build = (s) => {
  const { g, o, P, deep } = s;
  const beige = o.flat(0xb9ab97, 0.92);
  const trim = o.flat(0xa48d79, 0.9);
  shell(s, 4.7, beige, trim);
  const [w, south] = [facing(P, 3), facing(P, 2)];
  slab(g, w, trim, -deep, 0.7, 0.03, 0.1);
  for (const [e, ts] of [[w, [0.3, w.L - 0.3]], [south, [0.3, south.L - 0.3]]] as [EdgeWall, number[]][])
    for (const t of ts) for (let y = 0; y < 4.4; y += 0.55) slab(g, e, trim, y, y + 0.48, 0.05, 0.14, t - 0.3, t + 0.3);
  glazing(g, o, w, 1.0, 4.9, 0.8, 2.75, 3);
  doorway(g, o, w, 6.0, 1.5);
  glazing(g, o, w, 7.1, w.L - 1.0, 0.8, 2.75, 3);
  slab(g, w, o.white, 2.85, 3.15, 0.2, 0.45, 0.8, w.L - 0.8);
  awning(g, w, o.flat(0xb9402c, 0.85), 2.4, 9.4, 3.4, 4.3, 0.9);
  sign(g, w, 'SAFY MARKET', 3.6, 8.2, 3.06, 3.42, 0.94, '#b9402c', '#f6eedd');
  sign(g, south, 'SAFY HALAL', south.L / 2 - 1.9, south.L / 2 + 1.9, 3.0, 3.6, 0.04, '#b9ab97', '#8e1f22');
};

const fiveStar: Build = (s) => {
  const { g, o, P, deep } = s;
  const yellow = o.brick('#b98f4c', '#c9ab78');
  const cream = texturedMat(clapboardTexture('#e2d9c2'), 0.85);
  const fluted = o.flat(0x7d7c78, 0.85);
  const H = 7.3;
  shell(s, H, cream, o.frame);
  const [w, north] = [facing(P, 1), facing(P, 2)];
  face(g, north, yellow, -deep, 4.6, 0, north.L - 2.4, 0.04);
  for (const e of [w, north]) mansard(g, e, o.shingle, H - 0.9, H + 0.15, 0.5);
  slab(g, w, o.black, -deep, 0.9, 0.06, 0.2);
  slab(g, north, o.black, -deep, 0.9, 0.06, 0.2, north.L - 2.4, north.L);
  for (const [e, t] of [[w, 0.4], [w, w.L - 0.4], [north, north.L - 0.4], [north, north.L - 2.4]] as [EdgeWall, number][]) slab(g, e, fluted, -deep, 4.7, 0.12, 0.34, t - 0.4, t + 0.4);
  glazing(g, o, w, 1.1, 6.6, 1.0, 2.9, 4, 0.05);
  doorway(g, o, w, 7.6, 1.1, 0.05);
  glazing(g, o, north, north.L - 1.95, north.L - 0.85, 1.0, 2.9, 1, 0.05);
  awning(g, w, o.black, 0.9, w.L - 0.9, 3.0, 3.6, 0.8);
  awning(g, north, o.black, north.L - 2.1, north.L - 0.7, 3.0, 3.6, 0.7);
  sign(g, w, 'LA CAZADORA', 1.0, w.L - 1.0, 3.7, 4.55, 0.24, '#2a2b2e', '#eae7df');
  sign(g, north, 'FIVE STAR MARKET', north.L - 2.05, north.L - 0.75, 3.7, 4.55, 0.24, '#1f2022', '#d8b13c', SANS);
  for (const t of [2.4, 7.4]) sash(g, o, w, t, 5.0, 1.8, 1.3, 0, o.frame);
  for (const t of [1.6, 4.4]) sash(g, o, north, t, 5.0, 1.6, 1.2, 0, o.frame);
};

/** Each building by the first corner of its outline on the map. */
const BUILT: { x: number; z: number; build: Build }[] = [
  { x: -1353.2, z: 919.0, build: clockTower },
  { x: -1321.0, z: 850.4, build: cornerRestaurant },
  { x: -1323.6, z: 820.8, build: shingledGarage },
  { x: -1301.7, z: 809.2, build: studioAndGarage },
  { x: -1274.1, z: 853.3, build: ochreGarage },
  { x: -1247.4, z: 825.2, build: galleryApartments },
  { x: -1240.7, z: 792.3, build: polloAndShops },
  { x: -1285.5, z: 746.5, build: cornerStore },
  { x: -1222.3, z: 745.5, build: barberShop },
  { x: -1223.8, z: 729.3, build: houseWithSalon },
  { x: -1222.3, z: 718.9, build: brickSpa },
  { x: -1246.8, z: 691.5, build: shingledShops },
  { x: -1206.7, z: 702.3, build: brickBank },
  { x: -1186.8, z: 658.5, build: broadwayEast },
  { x: -1201.2, z: 549.0, build: convenienceMart },
  { x: -1119.3, z: 496.3, build: stoneCorner },
  { x: -1103.8, z: 471.2, build: lowOffice },
  { x: -1083.5, z: 450.5, build: halalMarket },
  { x: -1080.7, z: 425.0, build: fiveStar },
  { x: -1276.8, z: 752.0, build: canopy(5, 'SHELL', 0xf0bf1e, 0xc62f2a, '#f0bf1e', '#a01c18') },
  { x: -1289.0, z: 850.3, build: canopy(1, 'GULF', 0xf1efe9, 0xe0702a, '#f1efe9', '#c9581d') },
  { x: -1313.3, z: 828.0, build: canopy(3, 'GLOBAL', 0xb9322b, 0xe58a32, '#b9322b', '#fff3df') },
];

const find = (b: BuildingData): (typeof BUILT)[number] | undefined => {
  const [x, z] = b.p[0];
  if (x < -1360 || x > -1070 || z < 400 || z > 930) return undefined;
  return BUILT.find((q) => Math.abs(q.x - x) < 0.3 && Math.abs(q.z - z) < 0.3);
};

export const isUpperBroadway = (b: BuildingData): boolean => find(b) !== undefined;

export function buildUpperBroadway(parent: THREE.Group, M: HeroMats): void {
  const o = kit(M);
  for (const b of REVERE_CITY.buildings) {
    const it = find(b);
    if (!it) continue;
    const { g, deep, P } = outlineFrame(b, it.x, it.z);
    it.build({ g, deep, P, o });
    parent.add(g);
  }
}
