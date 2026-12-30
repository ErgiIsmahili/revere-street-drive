/**
 * Revere landmarks modelled after real photos (City of Revere assessor records and Wikimedia Commons).
 * Photos were only looked at: every shape, color and texture here is drawn in code.
 *
 * Each builder works in the building's own frame: the street is toward +Z, and +X is to the right of
 * someone standing in the street looking at the front.
 */
import * as THREE from 'three';
import type { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';
import {
  addBoxCollider,
  archOpening,
  brickTexture,
  finishTex,
  flagTexture,
  gablePrism,
  makeCanvas,
  put,
  scaleUV,
  seeded,
  shade,
  signTexture,
  slateTexture,
  texturedMat,
  tiledBox,
  toWorld,
  type Frame,
  type HeroMats,
} from './landmarkKit';

type Pt = [number, number];

// ---------------------------------------------------------------------------
// Textures and materials
// ---------------------------------------------------------------------------
/** Double-hung window: `lit` is the glass alone, used to make it glow at night. */
function sashTextures(frame: string, cols: number, rows: number, pair: boolean): [THREE.Texture, THREE.Texture] {
  const [c, g] = makeCanvas(128, 192);
  const [l, e] = makeCanvas(128, 192);
  e.fillStyle = '#000';
  e.fillRect(0, 0, 128, 192);
  g.fillStyle = frame;
  g.fillRect(0, 0, 128, 192);
  const units = pair ? 2 : 1;
  const uw = 128 / units;
  for (let u = 0; u < units; u++) {
    for (let half = 0; half < 2; half++) {
      const [x, y, w, h] = [u * uw + 10, 10 + half * 88, uw - 20, 82];
      const sky = g.createLinearGradient(0, y, 0, y + h);
      sky.addColorStop(0, half ? '#26313d' : '#5f7488');
      sky.addColorStop(1, half ? '#1b232c' : '#33424f');
      g.fillStyle = sky;
      g.fillRect(x, y, w, h);
      e.fillStyle = '#fff';
      e.fillRect(x, y, w, h);
      for (const ctx of [g, e]) {
        ctx.fillStyle = ctx === g ? frame : '#000';
        for (let i = 1; i < cols; i++) ctx.fillRect(x + (w * i) / cols - 1.5, y, 3, h);
        for (let j = 1; j < rows; j++) ctx.fillRect(x, y + (h * j) / rows - 1.5, w, 3);
      }
    }
  }
  return [finishTex(c, false), finishTex(l, false)];
}

/** Rough fieldstone: uneven gray blocks with pale joints (3 m tile). */
function fieldstoneTexture(): THREE.Texture {
  const [c, g] = makeCanvas(256, 256);
  g.fillStyle = '#a9a69d';
  g.fillRect(0, 0, 256, 256);
  const rnd = seeded(5150);
  const tones = ['#8d8a82', '#807d76', '#979186', '#a39a89', '#7a776f', '#8f8676'];
  for (let y = 0; y < 256; ) {
    const h = y > 226 ? 256 - y : 14 + Math.floor(rnd() * 14);
    for (let x = 0; x < 256; ) {
      const w = Math.min(256 - x, 18 + Math.floor(rnd() * 34));
      g.fillStyle = shade(tones[Math.floor(rnd() * tones.length)], Math.floor((rnd() - 0.5) * 22));
      g.fillRect(x + 1, y + 1, Math.max(2, w - 2), Math.max(2, h - 2));
      x += w;
    }
    y += h;
  }
  return finishTex(c, true);
}

/** Old red brick with worn white paint, as on the front of the restaurant at the beach. */
function whitewashTexture(): THREE.Texture {
  const [c, g] = makeCanvas(256, 256);
  g.fillStyle = '#c9c1b6';
  g.fillRect(0, 0, 256, 256);
  const rnd = seeded(90210);
  for (let row = 0; row < 32; row++) {
    for (let x = row % 2 ? -10 : 0; x < 256; x += 21) {
      const r = rnd();
      g.fillStyle = r < 0.16 ? '#8d4a38' : r < 0.32 ? '#b0826f' : shade('#d9d3c8', Math.floor((rnd() - 0.5) * 26));
      g.fillRect(x + 1, row * 8 + 1, 19, 6);
    }
  }
  return finishTex(c, true);
}

/** Flat wall panels with thin joints (2.4 m tile). */
function panelTexture(base: string, joint: string): THREE.Texture {
  const [c, g] = makeCanvas(128, 128);
  g.fillStyle = joint;
  g.fillRect(0, 0, 128, 128);
  const rnd = seeded(parseInt(base.slice(1), 16));
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    g.fillStyle = shade(base, Math.floor((rnd() - 0.5) * 10));
    g.fillRect(i * 64 + 1, j * 64 + 1, 62, 62);
  }
  return finishTex(c, true);
}

/** Painted clapboard, a board every 13 cm (2.4 m tile). */
export function clapboardTexture(base: string): THREE.Texture {
  const [c, g] = makeCanvas(256, 256);
  const boards = 18;
  for (let i = 0; i < boards; i++) {
    const y = (i * 256) / boards;
    g.fillStyle = shade(base, i % 3 ? 0 : -4);
    g.fillRect(0, y, 256, 256 / boards);
    g.fillStyle = 'rgba(40,46,56,0.42)';
    g.fillRect(0, y + 256 / boards - 2, 256, 2);
    g.fillStyle = 'rgba(255,255,255,0.25)';
    g.fillRect(0, y, 256, 1.5);
  }
  return finishTex(c, true);
}

/** Boards fanning out from the bottom middle, for a gable (4 m square). */
function sunburstTexture(base: string): THREE.Texture {
  const [c, g] = makeCanvas(512, 512);
  g.fillStyle = base;
  g.fillRect(0, 0, 512, 512);
  g.translate(256, 470);
  const n = 44;
  for (let i = 0; i <= n; i++) {
    const a = Math.PI + (i * Math.PI) / n;
    g.strokeStyle = 'rgba(40,46,56,0.5)';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(Math.cos(a) * 80, Math.sin(a) * 80);
    g.lineTo(Math.cos(a) * 620, Math.sin(a) * 620);
    g.stroke();
  }
  return finishTex(c, false);
}

/** Round church window: white stone petals over dark glass. */
function roseTexture(): THREE.Texture {
  const [c, g] = makeCanvas(256, 256);
  g.translate(128, 128);
  g.fillStyle = '#efece4';
  g.fillRect(-128, -128, 256, 256);
  g.fillStyle = '#2b2f3a';
  for (let i = 0; i < 12; i++) {
    g.save();
    g.rotate((i * Math.PI) / 6);
    g.beginPath();
    g.ellipse(0, -62, 11, 30, 0, 0, Math.PI * 2);
    g.fill();
    g.rotate(Math.PI / 12);
    g.beginPath();
    g.arc(0, -101, 10, 0, Math.PI * 2);
    g.fill();
    g.restore();
  }
  g.beginPath();
  g.arc(0, 0, 18, 0, Math.PI * 2);
  g.fill();
  return finishTex(c, false);
}

/** Fire station door: dark red panels with three rows of small windows. */
function bayDoorTexture(): THREE.Texture {
  const [c, g] = makeCanvas(256, 256);
  g.fillStyle = '#7d1820';
  g.fillRect(0, 0, 256, 256);
  for (let j = 0; j < 7; j++) {
    g.fillStyle = 'rgba(0,0,0,0.35)';
    g.fillRect(0, j * 37, 256, 3);
    if (j < 1 || j > 3) continue;
    for (let i = 0; i < 4; i++) {
      g.fillStyle = '#1d2730';
      g.fillRect(i * 62 + 9, j * 37 + 7, 52, 27);
      g.fillStyle = 'rgba(170,200,220,0.35)';
      g.fillRect(i * 62 + 9, j * 37 + 7, 52, 9);
    }
  }
  return finishTex(c, false);
}

interface Mats {
  M: HeroMats;
  brick: THREE.Material; // City Hall and library: warm even red
  barracks: THREE.Material;
  darkBrick: THREE.Material; // fire station and post office
  orangeBrick: THREE.Material;
  whitewash: THREE.Material;
  field: THREE.Material;
  buff: THREE.Material;
  trim: THREE.Material; // painted cream-white wood and cast stone
  stone: THREE.Material;
  tile: THREE.Material;
  slate: THREE.Material;
  shingle: THREE.Material;
  brownShingle: THREE.Material;
  grayClapboard: THREE.Material;
  sunburst: THREE.Material;
  grayPanel: THREE.Material;
  precast: THREE.Material;
  black: THREE.Material;
  oak: THREE.Material;
  orange: THREE.Material;
  copper: THREE.Material;
  redPaint: THREE.Material;
  rose: THREE.Material;
  bayDoor: THREE.Material;
  sash: THREE.MeshStandardMaterial;
  sashPair: THREE.MeshStandardMaterial;
  sashRed: THREE.MeshStandardMaterial;
  sashSmall: THREE.MeshStandardMaterial;
}

export type LandmarkMats = Mats;
let cached: Mats | null = null;

function mats(M: HeroMats): Mats {
  if (cached && cached.M === M) return cached;
  const flat = (color: number, roughness = 0.8, metalness = 0): THREE.Material =>
    new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const sash = (frame: string, cols: number, rows: number, pair = false): THREE.MeshStandardMaterial => {
    const [map, emissiveMap] = sashTextures(frame, cols, rows, pair);
    return new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: 0xffc677, emissiveIntensity: 0.05, roughness: 0.35 });
  };
  cached = {
    M,
    brick: texturedMat(brickTexture('#a6412f', '#b9705c'), 0.88),
    barracks: texturedMat(brickTexture('#8a4332', '#a87968'), 0.88),
    darkBrick: texturedMat(brickTexture('#7c3e31', '#94705f'), 0.9),
    orangeBrick: texturedMat(brickTexture('#b0613a', '#a99a8a'), 0.88),
    whitewash: texturedMat(whitewashTexture(), 0.9),
    field: texturedMat(fieldstoneTexture(), 0.92),
    buff: texturedMat(brickTexture('#b7a588', '#d5cbb8'), 0.88),
    trim: flat(0xe6e1d2, 0.72),
    stone: flat(0xc9c0ac, 0.85),
    tile: texturedMat(slateTexture('#93432b'), 0.85),
    slate: texturedMat(slateTexture('#43484d'), 0.85),
    shingle: texturedMat(slateTexture('#8b8173'), 0.92),
    brownShingle: texturedMat(slateTexture('#7b5d4c'), 0.92),
    sunburst: texturedMat(sunburstTexture('#b9b8b5'), 0.82),
    grayClapboard: texturedMat(clapboardTexture('#c0bfbc'), 0.82),
    grayPanel: texturedMat(panelTexture('#b0aca4', '#918d86'), 0.7),
    precast: texturedMat(panelTexture('#cdbfa9', '#b3a690'), 0.88),
    black: flat(0x24262a, 0.6),
    oak: flat(0x8a5a2b, 0.55),
    orange: flat(0xe8641b, 0.65),
    copper: flat(0x6fa595, 0.6, 0.2),
    redPaint: flat(0x8f1b22, 0.5),
    rose: texturedMat(roseTexture(), 0.7),
    bayDoor: texturedMat(bayDoorTexture(), 0.5),
    sash: sash('#ece7da', 1, 1),
    sashPair: sash('#ece7da', 1, 1, true),
    sashRed: sash('#a3202a', 1, 2, true),
    sashSmall: sash('#f2efe6', 3, 2),
  };
  return cached;
}

/** Shop windows and signs kept in other files that light up along with the windows here. */
const shopLights: THREE.MeshStandardMaterial[] = [];
export const lightAtNight = <T extends THREE.MeshStandardMaterial>(m: T): T => {
  shopLights.push(m);
  return m;
};

/** Lights the drawn windows of these buildings at night. */
export function setLandmarkWindowGlow(intensity: number): void {
  for (const m of shopLights) m.emissiveIntensity = intensity;
  if (!cached) return;
  for (const m of [cached.sash, cached.sashPair, cached.sashRed, cached.sashSmall]) m.emissiveIntensity = intensity;
}

// ---------------------------------------------------------------------------
// Shapes
// ---------------------------------------------------------------------------
/** Group placed at the building, with no ground pad. `deep` is how far walls must reach below y = 0. */
function open(fr: Frame): { g: THREE.Group; deep: number } {
  const g = new THREE.Group();
  g.position.set(fr.cx, fr.baseY, fr.cz);
  g.rotation.y = fr.rotY;
  return { g, deep: Math.max(1, fr.baseY - fr.minY + 1.5) };
}

/** The same materials and frame for buildings kept in other files. */
export const landmarkMats = (M: HeroMats): Mats => mats(M);
export const openFrame = (fr: Frame): { g: THREE.Group; deep: number } => open(fr);

/** Box given by its edges. */
export function box(g: THREE.Object3D, m: THREE.Material, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, cast = true): THREE.Mesh {
  return put(g, tiledBox(x1 - x0, y1 - y0, z1 - z0), m, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, 0, cast);
}

/** Hipped roof over a w x d rectangle, ridge along the longer side. */
function hipRoof(w: number, d: number, rise: number): THREE.BufferGeometry {
  const [hw, hd] = [w / 2, d / 2];
  const rx = Math.max(0, hw - hd);
  const rz = Math.max(0, hd - hw);
  const A = [-hw, 0, hd];
  const B = [hw, 0, hd];
  const C = [hw, 0, -hd];
  const D = [-hw, 0, -hd];
  const R0 = [-rx, rise, rz];
  const R1 = [rx, rise, rz];
  const R2 = [rx, rise, -rz];
  const R3 = [-rx, rise, -rz];
  const pos: number[] = [];
  const uv: number[] = [];
  const face = (a: number[], b: number[], c: number[], e: number[], along: 0 | 2, run: number): void => {
    const slope = Math.hypot(run, rise);
    for (const p of [a, b, c, a, c, e]) {
      pos.push(...p);
      uv.push(p[along] / 2.4, ((p[1] / rise) * slope) / 2.4);
    }
  };
  face(A, B, R1, R0, 0, hd - rz);
  face(B, C, R2, R1, 2, hw - rx);
  face(C, D, R3, R2, 0, hd - rz);
  face(D, A, R0, R3, 2, hw - rx);
  // Underside, so eaves are solid when seen from below
  for (const p of [A, D, C, A, C, B]) {
    pos.push(...p);
    uv.push(p[0] / 2.4, p[2] / 2.4);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  out.setIndex([...Array(pos.length / 3).keys()]);
  out.computeVertexNormals();
  return out;
}

export function roof(g: THREE.Object3D, m: THREE.Material, x0: number, x1: number, z0: number, z1: number, y: number, rise: number, over = 0.7): void {
  put(g, hipRoof(x1 - x0 + over * 2, z1 - z0 + over * 2, rise), m, (x0 + x1) / 2, y, (z0 + z1) / 2, 0, true);
}

/** Slightly arched door or window shape, `rise` high in the middle. */
function lowArch(w: number, h: number, rise: number, depth: number): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(w / 2, h - rise);
  s.quadraticCurveTo(w / 2 - 0.12, h - rise * 0.15, 0, h);
  s.quadraticCurveTo(-w / 2 + 0.12, h - rise * 0.15, -w / 2, h - rise);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 6 });
}

/** A wall to hang things on: `at` turns a distance along it and out from it into a position. */
export interface Wall {
  g: THREE.Object3D;
  ry: number;
  at: (along: number, out: number) => Pt;
}
export const front = (g: THREE.Object3D, z: number): Wall => ({ g, ry: 0, at: (a, o) => [a, z + o] });
export const back = (g: THREE.Object3D, z: number): Wall => ({ g, ry: Math.PI, at: (a, o) => [a, z - o] });
export const right = (g: THREE.Object3D, x: number): Wall => ({ g, ry: Math.PI / 2, at: (a, o) => [x + o, a] });
export const left = (g: THREE.Object3D, x: number): Wall => ({ g, ry: -Math.PI / 2, at: (a, o) => [x - o, a] });

/** Rectangular window with a sill and lintel. */
export function win(w: Wall, glass: THREE.Material, trim: THREE.Material | null, along: number, y: number, wide: number, high: number): void {
  const [x, z] = w.at(along, 0.06);
  put(w.g, new THREE.PlaneGeometry(wide, high), glass, x, y + high / 2, z, w.ry);
  if (!trim) return;
  const [sx, sz] = w.at(along, 0.04);
  put(w.g, new THREE.BoxGeometry(wide + 0.4, 0.2, 0.26), trim, sx, y - 0.1, sz, w.ry);
  put(w.g, new THREE.BoxGeometry(wide + 0.4, 0.28, 0.16), trim, sx, y + high + 0.14, sz, w.ry);
}

/** Tall round-headed window with a surround and glazing bars. */
function archWin(w: Wall, glass: THREE.Material, trim: THREE.Material, along: number, y: number, wide: number, high: number): void {
  const [ax, az] = w.at(along, 0.02);
  archOpening(w.g, trim, ax, y - 0.12, az, wide + 0.46, high + 0.34, 0.16, w.ry);
  const [bx, bz] = w.at(along, 0.08);
  archOpening(w.g, glass, bx, y, bz, wide, high, 0.12, w.ry);
  const [cx, cz] = w.at(along, 0.15);
  put(w.g, new THREE.BoxGeometry(0.07, high - 0.1, 0.05), trim, cx, y + high / 2, cz, w.ry);
  for (const f of [0.38, 0.72]) put(w.g, new THREE.BoxGeometry(wide, 0.08, 0.05), trim, cx, y + high * f, cz, w.ry);
}

/** Alternating corner stones. */
function quoins(g: THREE.Object3D, m: THREE.Material, x: number, z: number, y0: number, y1: number, size = 0.42): void {
  for (let i = 0, y = y0; y + size <= y1 + 0.01; y += size, i++) {
    const w = i % 2 ? 0.62 : 1.0;
    put(g, new THREE.BoxGeometry(w, size - 0.05, i % 2 ? 1.0 : 0.62), m, x, y + size / 2, z);
  }
}

export function column(g: THREE.Object3D, m: THREE.Material, x: number, z: number, y0: number, y1: number, r: number): void {
  put(g, new THREE.CylinderGeometry(r * 0.84, r, y1 - y0, 14), m, x, (y0 + y1) / 2, z, 0, true);
  put(g, new THREE.BoxGeometry(r * 2.5, 0.2, r * 2.5), m, x, y1 - 0.1, z);
  put(g, new THREE.BoxGeometry(r * 2.6, 0.22, r * 2.6), m, x, y0 + 0.11, z);
}

export function plaque(g: THREE.Object3D, text: string, x: number, y: number, z: number, w: number, h: number, bg: string, fg: string, ry = 0, font = 'Georgia, "Times New Roman", serif'): void {
  const map = signTexture(text, { w: 1024, h: Math.round((1024 * h) / w), bg, fg, font: `bold ${Math.round(((1024 * h) / w) * 0.62)}px ${font}` });
  put(g, new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map, roughness: 0.75 }), x, y, z, ry);
}

function flagpole(g: THREE.Object3D, k: Mats, x: number, z: number, h: number, flag = true): void {
  put(g, new THREE.CylinderGeometry(0.05, 0.09, h, 8), k.trim, x, h / 2, z, 0, true);
  put(g, new THREE.SphereGeometry(0.13, 8, 6), k.M.gold, x, h + 0.08, z);
  if (!flag) return;
  const m = new THREE.MeshStandardMaterial({ map: flagTexture(), side: THREE.DoubleSide, roughness: 0.8 });
  put(g, new THREE.PlaneGeometry(2.1, 1.25), m, x + 1.08, h - 0.85, z);
}

/** Clear ground in front of a frame at local (x, z)? */
export const clear = (fr: Frame, roads: RoadClearanceGrid, x: number, z: number, need: number): boolean => {
  const [wx, wz] = toWorld(fr.cx, fr.cz, fr.rotY, x, z);
  return roads.minCurbClearance(wx, wz) >= need;
};

export const collide = (c: SpatialColliderGrid, fr: Frame, x0: number, x1: number, z0: number, z1: number, name: string): void => {
  const [wx, wz] = toWorld(fr.cx, fr.cz, fr.rotY, (x0 + x1) / 2, (z0 + z1) / 2);
  addBoxCollider(c, wx, wz, fr.rotY, x1 - x0, z1 - z0, name);
};

// ---------------------------------------------------------------------------
// Revere City Hall: red brick, five tall arched windows, white clock tower, side porch
// ---------------------------------------------------------------------------
export function buildCityHall(parent: THREE.Group, fr: Frame, M: HeroMats): void {
  const k = mats(M);
  const { g, deep } = open(fr);
  const [x0, x1, z0, z1] = [-23.3, 15.6, -12.3, 12.3];
  const mx = (x0 + x1) / 2;
  const H = 10.8;

  box(g, M.granite, x0 - 0.12, x1 + 0.12, -deep, 0.8, z0 - 0.12, z1 + 0.12);
  box(g, k.brick, x0, x1, 0.8, H, z0, z1);
  box(g, k.brick, mx - 11.2, mx + 11.2, 0.8, H, z1 - 1, z1 + 0.7);
  box(g, M.granite, mx - 11.3, mx + 11.3, -deep, 0.8, z1 - 1, z1 + 0.82);
  for (const y of [5.3, 9.7]) {
    box(g, k.trim, x0 - 0.09, x1 + 0.09, y, y + 0.3, z0 - 0.09, z1 + 0.09, false);
    box(g, k.trim, mx - 11.29, mx + 11.29, y, y + 0.3, z1 - 1, z1 + 0.79, false);
  }

  // Bracketed cornice
  box(g, k.trim, x0 - 0.5, x1 + 0.5, H, H + 0.4, z0 - 0.5, z1 + 0.5);
  box(g, k.trim, x0 - 0.95, x1 + 0.95, H + 0.4, H + 0.7, z0 - 0.95, z1 + 0.95);
  box(g, k.trim, mx - 11.7, mx + 11.7, H, H + 0.4, z1 - 1, z1 + 1.2);
  box(g, k.trim, mx - 12.1, mx + 12.1, H + 0.4, H + 0.7, z1 - 1, z1 + 1.65);
  for (let x = mx - 11.2; x <= mx + 11.3; x += 0.95) box(g, k.trim, x - 0.13, x + 0.13, H + 0.14, H + 0.42, z1 + 1, z1 + 1.5, false);

  // Roofs: a tall one in the middle, lower ones over the ends
  roof(g, k.slate, x0, x1, z0, z1, H + 0.7, 3.6, 0.95);
  roof(g, k.slate, mx - 11.2, mx + 11.2, z0, z1 + 0.7, H + 0.7, 5.2, 0.95);
  for (const x of [mx - 12.6, mx + 12.6]) for (const z of [-6.5, 7.2]) {
    box(g, k.brick, x - 1.05, x + 1.05, H + 0.5, H + 5, z - 0.75, z + 0.75);
    box(g, k.trim, x - 1.25, x + 1.25, H + 5, H + 5.35, z - 0.95, z + 0.95, false);
    box(g, k.trim, x - 1.12, x + 1.12, H + 4.1, H + 4.3, z - 0.82, z + 0.82, false);
  }
  // Flat-topped dormers on the end facing the side street
  for (const z of [-6.8, 5.2]) {
    box(g, k.trim, x1 - 5, x1 - 0.9, H + 0.7, H + 2.7, z - 2.6, z + 2.6);
    box(g, k.trim, x1 - 5.2, x1 - 0.5, H + 2.7, H + 2.98, z - 2.95, z + 2.95);
    for (const o of [-1.6, 0, 1.6]) win(right(g, x1 - 0.9), k.sash, null, z + o, H + 1.05, 1.1, 1.4);
  }

  // Front: five arches above, square windows below, and a balcony over the door
  const f = front(g, z1 + 0.7);
  for (let i = -2; i <= 2; i++) {
    archWin(f, M.warmWindow, k.trim, mx + i * 4.1, 5.85, 1.75, 4.15);
    if (i) win(f, k.sash, k.trim, mx + i * 4.1, 1.7, 1.5, 2.5);
  }
  box(g, k.trim, mx - 2.6, mx + 2.6, 4.5, 4.95, z1 + 0.7, z1 + 2.7);
  for (const x of [-2.2, 2.2]) column(g, k.trim, mx + x, z1 + 2.3, 0.7, 4.5, 0.26);
  for (let x = -2.4; x <= 2.41; x += 0.4) box(g, k.trim, mx + x - 0.07, mx + x + 0.07, 4.95, 5.6, z1 + 2.5, z1 + 2.62, false);
  box(g, k.trim, mx - 2.6, mx + 2.6, 5.6, 5.72, z1 + 2.44, z1 + 2.68, false);
  plaque(g, 'CITY HALL', mx, 4.73, z1 + 2.72, 3.4, 0.4, '#e6e1d2', '#5d564a');
  archOpening(g, k.oak, mx, 0.7, z1 + 0.76, 2.1, 3.4, 0.16);
  for (let s = 0; s < 4; s++) box(g, M.granite, mx - 2.7, mx + 2.7, -0.6, 0.7 - s * 0.18, z1 + 2.7 + s * 0.34, z1 + 3.04 + s * 0.34, false);
  const wing = front(g, z1);
  for (const x of [x0 + 3.9, x1 - 3.9]) {
    win(wing, k.sash, k.trim, x, 1.7, 1.45, 2.4);
    win(wing, k.sash, k.trim, x, 6.2, 1.45, 2.8);
  }
  for (const w of [right(g, x1), left(g, x0)]) for (const z of [-9.4, -5.6, -1.8, 5.6, 9.4]) {
    win(w, k.sash, k.trim, z, 6.2, 1.4, 2.7);
    if (w.ry < 0 || z < -3 || z > 7) win(w, k.sash, k.trim, z, 1.7, 1.4, 2.4);
  }
  for (let x = x0 + 3; x < x1; x += 4.1) {
    win(back(g, z0), k.sash, k.trim, x, 1.7, 1.4, 2.4);
    win(back(g, z0), k.sash, k.trim, x, 6.2, 1.4, 2.7);
  }

  // Columned side porch
  box(g, M.granite, x1, x1 + 6.6, -deep, 0.75, -1.4, 6.8);
  box(g, k.trim, x1, x1 + 6.9, 4.5, 5.1, -1.7, 7.1);
  box(g, k.trim, x1, x1 + 7.2, 5.1, 5.35, -2, 7.4);
  for (const z of [-0.9, 6.3]) for (const x of [0.6, 3.3, 6.1]) column(g, k.stone, x1 + x, z, 0.75, 4.5, 0.33);
  column(g, k.stone, x1 + 6.1, 3.9, 0.75, 4.5, 0.33);
  column(g, k.stone, x1 + 6.1, 1.5, 0.75, 4.5, 0.33);
  put(g, new THREE.BoxGeometry(0.14, 3, 2.2), k.oak, x1 + 0.07, 2.25, 2.7);

  // Clock tower
  const [ty, tz] = [H + 3.6, 1.5];
  box(g, k.trim, mx - 2.7, mx + 2.7, ty - 1.5, ty + 1.9, tz - 2.7, tz + 2.7);
  box(g, k.trim, mx - 2.95, mx + 2.95, ty + 1.9, ty + 2.2, tz - 2.95, tz + 2.95);
  box(g, k.trim, mx - 2.05, mx + 2.05, ty + 2.2, ty + 6, tz - 2.05, tz + 2.05);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) column(g, k.trim, mx + sx * 2.05, tz + sz * 2.05, ty + 2.2, ty + 6, 0.3);
  box(g, k.trim, mx - 2.6, mx + 2.6, ty + 6, ty + 6.4, tz - 2.6, tz + 2.6);
  const [cc, cg] = makeCanvas(128, 128);
  cg.fillStyle = '#e6e1d2';
  cg.fillRect(0, 0, 128, 128);
  cg.translate(64, 64);
  cg.fillStyle = '#22262b';
  cg.beginPath();
  cg.arc(0, 0, 60, 0, 7);
  cg.fill();
  cg.fillStyle = '#f3efe2';
  for (let i = 0; i < 12; i++) {
    cg.save();
    cg.rotate((i * Math.PI) / 6);
    cg.fillRect(-2.5, -55, 5, 13);
    cg.restore();
  }
  cg.fillRect(-2.5, -42, 5, 44);
  cg.save();
  cg.rotate(2.1);
  cg.fillRect(-3, -30, 6, 32);
  cg.restore();
  const face = new THREE.MeshStandardMaterial({ map: finishTex(cc, false), roughness: 0.5 });
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    put(g, new THREE.CircleGeometry(1.15, 24), face, mx + Math.sin(a) * 2.08, ty + 4.2, tz + Math.cos(a) * 2.08, a);
  }
  put(g, new THREE.SphereGeometry(2.15, 18, 10, 0, Math.PI * 2, 0, Math.PI / 2), k.copper, mx, ty + 6.4, tz, 0, true);
  put(g, new THREE.CylinderGeometry(0.34, 0.42, 0.8, 8), k.copper, mx, ty + 8.8, tz);
  put(g, new THREE.CylinderGeometry(0.03, 0.05, 1.9, 6), M.gold, mx, ty + 10, tz);
  put(g, new THREE.BoxGeometry(1.1, 0.32, 0.05), M.gold, mx + 0.2, ty + 10.4, tz);

  flagpole(g, k, x1 + 3, z1 + 6, 11);
  parent.add(g);
}

// ---------------------------------------------------------------------------
// Revere Public Library: red brick Carnegie building with a white stone center
// ---------------------------------------------------------------------------
export function buildLibrary(parent: THREE.Group, fr: Frame, M: HeroMats, lamp: THREE.Material, roads: RoadClearanceGrid, collider: SpatialColliderGrid): void {
  const k = mats(M);
  const { g, deep } = open(fr);
  const [x0, x1, z0, z1] = [-9.9, 9.8, -5.3, 7.7];
  const [B, H] = [1.7, 6.8];

  box(g, k.barracks, x0 - 0.2, x1 + 0.2, -deep, B, z0 - 0.2, z1 + 0.2);
  box(g, k.stone, x0 - 0.28, x1 + 0.28, B - 0.22, B, z0 - 0.28, z1 + 0.28, false);
  box(g, k.brick, x0, x1, B, H, z0, z1);
  box(g, k.brick, -4.6, 5.6, -deep, 5.6, -8.4, z0);
  box(g, k.trim, -4.8, 5.8, 5.6, 5.9, -8.6, z0);
  box(g, k.trim, x0 - 0.3, x1 + 0.3, H, H + 0.55, z0 - 0.3, z1 + 0.3);
  box(g, k.trim, x0 - 0.6, x1 + 0.6, H + 0.55, H + 0.8, z0 - 0.6, z1 + 0.6);
  roof(g, k.slate, x0, x1, z0, z1, H + 0.8, 2.3, 0.4);

  // White stone center: four flat columns, an entablature, a small gable and a stepped top
  const f = z1 + 0.6;
  box(g, k.brick, -5.4, 5.4, B, H, z1 - 0.5, f);
  box(g, k.barracks, -5.6, 5.6, -deep, B, z1 - 0.5, f + 0.2);
  for (const x of [-4.95, -2.05, 2.05, 4.95]) {
    box(g, k.trim, x - 0.42, x + 0.42, B, H - 0.5, f - 0.2, f + 0.28);
    box(g, k.trim, x - 0.55, x + 0.55, B, B + 0.35, f - 0.2, f + 0.4, false);
    box(g, k.trim, x - 0.55, x + 0.55, H - 0.85, H - 0.5, f - 0.2, f + 0.4, false);
  }
  box(g, k.trim, -5.5, 5.5, H - 0.5, H + 0.55, z1 - 0.5, f + 0.36);
  box(g, k.trim, -5.85, 5.85, H + 0.55, H + 0.82, z1 - 0.5, f + 0.72);
  box(g, k.trim, -5.0, 5.0, H + 0.82, H + 2.2, z1 - 2.6, f - 0.1);
  box(g, k.trim, -5.2, 5.2, H + 2.2, H + 2.42, z1 - 2.8, f + 0.1);
  box(g, k.trim, -2.9, 2.9, H + 2.42, H + 3.7, z1 - 2.2, f - 0.25);
  box(g, k.trim, -3.1, 3.1, H + 3.7, H + 3.92, z1 - 2.4, f - 0.05);
  put(g, gablePrism(5.6, 1.45, 0.7), k.stone, 0, H + 0.82, f + 0.1, 0, true);
  for (const s of [-1, 1]) {
    const rake = put(g, new THREE.BoxGeometry(3.5, 0.26, 1.15), k.trim, s * 1.6, H + 1.7, f + 0.25, 0, true);
    rake.rotation.z = -s * Math.atan2(1.6, 3.1);
  }
  plaque(g, 'PUBLIC LIBRARY', 0, H + 3.05, f - 0.23, 4.4, 0.62, '#d8d2c2', '#7d766a');

  // Arched doorway
  archOpening(g, k.trim, 0, B, f + 0.02, 3.0, 4.35, 0.2);
  archOpening(g, M.warmWindow, 0, B, f + 0.12, 2.3, 3.95, 0.14);
  box(g, k.stone, -1.15, 1.15, B + 2.35, B + 2.6, f + 0.1, f + 0.26, false);
  for (const s of [-1, 1]) box(g, k.oak, s > 0 ? 0.03 : -0.98, s > 0 ? 0.98 : -0.03, B, B + 2.35, f + 0.12, f + 0.24, false);
  const w = front(g, f);
  for (const x of [-3.5, 3.5]) {
    box(g, k.trim, x - 0.72, x + 0.72, B + 0.85, B + 3.15, f - 0.1, f + 0.08, false);
    win({ ...w, at: (a, o) => [a, f + o + 0.06] }, k.sash, null, x, B + 1.1, 0.8, 1.8);
    put(g, new THREE.BoxGeometry(1.25, 0.6, 0.12), k.trim, x, B + 3.8, f + 0.03);
    put(g, new THREE.BoxGeometry(0.75, 0.85, 0.12), k.trim, x, B + 3.8, f + 0.03);
  }
  for (const x of [-7.7, 7.6]) {
    box(g, k.trim, x - 1.35, x + 1.35, B + 0.7, B + 3.75, z1 - 0.1, z1 + 0.1, false);
    box(g, k.trim, x - 1.55, x + 1.55, B + 3.75, B + 4.0, z1 - 0.1, z1 + 0.3, false);
    win(front(g, z1 + 0.06), k.sashPair, null, x, B + 0.95, 1.9, 2.55);
  }
  for (const side of [left(g, x0), right(g, x1)]) for (const z of [-2.6, 1.2, 5]) {
    const [bx, bz] = side.at(z, 0);
    put(g, new THREE.BoxGeometry(2.4, 3.1, 0.2), k.trim, bx, B + 2.2, bz, side.ry);
    win({ ...side, at: (a, o) => side.at(a, o + 0.06) }, k.sashPair, null, z, B + 0.95, 1.7, 2.5);
  }
  for (const [x, z] of [[x0, z1], [x1, z1], [x0, z0], [x1, z0]]) quoins(g, k.trim, x, z, B, H);
  for (const x of [-2.9, 0.5, 3.9]) win(back(g, -8.4), k.sashPair, k.trim, x, B + 0.7, 1.7, 2.3);

  // Front steps, painted in rainbow colors, with brick cheeks and globe lamps
  const paint = [0xd98c93, 0xe5b98a, 0xe9dd97, 0xa9d2a2, 0x9cc4dd, 0xb3a8d6];
  for (let i = 0; i < 6; i++) {
    const y = B - (i * B) / 6.4;
    const m = new THREE.MeshStandardMaterial({ color: paint[i], roughness: 0.9 });
    box(g, m, -1.9, 1.9, -0.8, y, f + 0.3 + i * 0.36, f + 0.66 + i * 0.36, false);
  }
  for (const x of [-2.45, 2.45]) {
    box(g, k.barracks, x - 0.5, x + 0.5, -deep, B - 0.25, f + 0.2, f + 2.1);
    box(g, k.stone, x - 0.58, x + 0.58, B - 0.25, B - 0.08, f + 0.2, f + 2.18, false);
    put(g, new THREE.CylinderGeometry(0.07, 0.12, 2.4, 10), k.black, x, B + 1.1, f + 1.6);
    put(g, new THREE.SphereGeometry(0.24, 12, 10), lamp, x, B + 2.5, f + 1.6);
  }
  if (clear(fr, roads, -4.6, f + 5, 1.5)) flagpole(g, k, -4.6, f + 5, 9.5);

  // Fieldstone wall along the sidewalk, open at the walk
  const wz = z1 + 10;
  for (const [a, b] of [[x0 - 3, -2.2], [2.2, x1 + 3]]) {
    if (!clear(fr, roads, a, wz, 1.6) || !clear(fr, roads, b, wz, 1.6)) continue;
    box(g, k.field, a, b, -deep, 0.75, wz - 0.25, wz + 0.25);
    for (let x = a + 0.2; x < b; x += 0.42) put(g, new THREE.BoxGeometry(0.2, 0.34, 0.42), k.field, x, 0.86, wz);
    collide(collider, fr, a, b, wz - 0.25, wz + 0.25, 'Library Wall');
  }
  parent.add(g);
}

// ---------------------------------------------------------------------------
// Central Fire Station: two storeys, three arched doors, corner tower
// ---------------------------------------------------------------------------
export function buildFireHQ(parent: THREE.Group, fr: Frame, M: HeroMats, beacons: THREE.MeshBasicMaterial[]): void {
  const k = mats(M);
  const { g, deep } = open(fr);
  const [x0, x1, z0, z1] = [-10, 10.1, 6.6, 17.9];
  const H = 9.4;
  const tw = 4.7;
  const bx0 = x0 + tw;

  box(g, k.darkBrick, x0, x1, -deep, H, z0, z1);
  box(g, k.darkBrick, -4.5, x1, -deep, 7.4, -18, z0);
  box(g, k.stone, -4.7, x1 + 0.2, 7.4, 7.8, -18.2, z0);
  box(g, k.stone, bx0 - 0.1, x1 + 0.15, -deep, 0.7, z1 - 1, z1 + 0.15, false);

  // Deep bracketed cornice and the carved panel above it
  box(g, k.trim, bx0, x1 + 0.3, H - 0.1, H + 0.3, z0, z1 + 0.3);
  box(g, k.trim, bx0, x1 + 1.05, H + 0.3, H + 0.75, z0, z1 + 1.05);
  for (let x = bx0 + 0.3; x < x1 + 0.8; x += 0.8) box(g, k.trim, x - 0.15, x + 0.15, H - 0.02, H + 0.32, z1 + 0.2, z1 + 0.9, false);
  box(g, k.trim, bx0, x1 + 0.2, H + 0.75, H + 1.35, z0, z1 + 0.1);
  const mid = (bx0 + x1) / 2;
  box(g, k.stone, mid - 3, mid + 3, H + 0.75, H + 1.9, z1 - 0.4, z1 + 0.3);
  put(g, lowArch(3.4, 1.2, 0.8, 0.5), k.stone, mid, H + 1.9, z1 - 0.2);
  plaque(g, 'CENTRAL FIRE STATION', mid, H + 1.32, z1 + 0.32, 5.6, 0.5, '#c9c0ac', '#5d564a');

  // Three doors with stone surrounds, a red window over each
  const bay = (x1 - bx0) / 3;
  const w = front(g, z1);
  for (let i = 0; i < 3; i++) {
    const x = bx0 + bay * (i + 0.5);
    put(g, lowArch(4.7, 5.0, 0.75, 0.24), k.stone, x, 0, z1);
    put(g, lowArch(3.75, 4.5, 0.6, 0.06), k.redPaint, x, 0, z1 + 0.24);
    put(g, new THREE.PlaneGeometry(3.6, 3.8), k.bayDoor, x, 1.92, z1 + 0.315);
    put(g, new THREE.BoxGeometry(0.6, 0.55, 0.3), k.trim, x, 5.0, z1 + 0.2);
    box(g, k.stone, x - 1.35, x + 1.35, 5.75, 8.7, z1 - 0.1, z1 + 0.1, false);
    box(g, k.trim, x - 1.55, x + 1.55, 8.55, 8.8, z1 - 0.1, z1 + 0.28, false);
    win({ ...w, at: (a, o) => [a, z1 + o + 0.06] }, k.sashRed, null, x, 6.05, 2.05, 2.3);
  }
  for (const x of [x1, bx0]) quoins(g, k.stone, x, z1, 0.7, H - 0.1);
  for (const z of [9, 12, 15]) {
    win(right(g, x1), k.sashRed, k.stone, z, 6.1, 1.7, 2.1);
    win(right(g, x1), k.sashRed, k.stone, z, 1.6, 1.7, 2.1);
  }
  for (let z = -15; z < 6; z += 4) {
    win(right(g, x1), k.sash, k.stone, z, 1.5, 1.6, 2);
    win(right(g, x1), k.sash, k.stone, z, 4.7, 1.6, 1.8);
    win(left(g, -4.5), k.sash, k.stone, z, 1.5, 1.6, 2);
    win(left(g, -4.5), k.sash, k.stone, z, 4.7, 1.6, 1.8);
  }

  // Tower on the left corner with an open lookout under a wide roof
  const [tx0, tx1, tz0, tz1] = [x0 - 0.1, x0 + tw, z1 - tw + 0.4, z1 + 0.4];
  const [tx, tz] = [(tx0 + tx1) / 2, (tz0 + tz1) / 2];
  box(g, k.darkBrick, tx0, tx1, -deep, 16.5, tz0, tz1);
  for (const [x, z] of [[tx0, tz0], [tx1, tz0], [tx0, tz1], [tx1, tz1]]) quoins(g, k.stone, x, z, 0.6, 15.6);
  box(g, k.stone, tx0 - 0.25, tx1 + 0.25, 15.7, 16.1, tz0 - 0.25, tz1 + 0.25);
  box(g, k.trim, tx0 - 0.75, tx1 + 0.75, 16.1, 16.5, tz0 - 0.75, tz1 + 0.75);
  for (const [a0, a1, b0, b1] of [[tx0 - 0.7, tx1 + 0.7, tz1 + 0.5, tz1 + 0.68], [tx0 - 0.7, tx1 + 0.7, tz0 - 0.68, tz0 - 0.5], [tx1 + 0.5, tx1 + 0.68, tz0 - 0.7, tz1 + 0.7], [tx0 - 0.68, tx0 - 0.5, tz0 - 0.7, tz1 + 0.7]])
    box(g, k.trim, a0, a1, 17.2, 17.36, b0, b1, false);
  for (let i = 0; i <= 10; i++) for (const z of [tz1 + 0.59, tz0 - 0.59]) {
    const x = tx0 - 0.6 + ((tw + 1.3) * i) / 10;
    box(g, k.trim, x - 0.08, x + 0.08, 16.5, 17.2, z - 0.08, z + 0.08, false);
  }
  for (const [x, z] of [[tx0 + 0.4, tz0 + 0.4], [tx1 - 0.4, tz0 + 0.4], [tx0 + 0.4, tz1 - 0.4], [tx1 - 0.4, tz1 - 0.4]]) box(g, k.darkBrick, x - 0.42, x + 0.42, 16.5, 20.2, z - 0.42, z + 0.42);
  box(g, k.black, tx0 + 0.5, tx1 - 0.5, 16.5, 20.1, tz0 + 0.5, tz1 - 0.5, false);
  box(g, k.stone, tx0 - 0.1, tx1 + 0.1, 20.2, 20.6, tz0 - 0.1, tz1 + 0.1);
  put(g, hipRoof(tw + 3, tw + 3, 1.9), k.slate, tx, 20.6, tz, 0, true);
  box(g, k.black, tx - tw / 2 - 1.5, tx + tw / 2 + 1.5, 20.45, 20.62, tz - tw / 2 - 1.5, tz + tw / 2 + 1.5);
  for (const y of [5.4, 13.2]) win(front(g, tz1), k.sashRed, k.stone, tx, y, 0.7, 2.2);
  put(g, new THREE.BoxGeometry(1.1, 2.4, 0.14), k.redPaint, tx - 0.6, 1.2, tz1 + 0.06);

  // Alarm box and door lights
  const red = new THREE.MeshBasicMaterial({ color: 0xff3b30, toneMapped: false });
  beacons.push(red);
  put(g, new THREE.CylinderGeometry(0.07, 0.1, 1.5, 8), k.redPaint, x1 - 0.3, 0.75, z1 + 1.1);
  put(g, new THREE.BoxGeometry(0.42, 0.62, 0.3), k.redPaint, x1 - 0.3, 1.7, z1 + 1.1);
  put(g, new THREE.SphereGeometry(0.17, 10, 8), red, x1 - 0.3, 2.35, z1 + 1.1);
  for (let i = 1; i < 3; i++) put(g, new THREE.SphereGeometry(0.15, 10, 8), red, bx0 + bay * i, 4.2, z1 + 0.35);
  parent.add(g);
}

// ---------------------------------------------------------------------------
// St. Anthony of Padua: gray fieldstone, white rose window, tile roofs, bell tower, rectory
// ---------------------------------------------------------------------------
export function buildStAnthony(parent: THREE.Group, fr: Frame, M: HeroMats): void {
  const k = mats(M);
  const { g, deep } = open(fr);
  const cx = 18.4;
  const [z0, z1] = [-21, 23.6];
  const nave = 7.2;
  const aisle = 12.6;
  const [H, A] = [14.4, 6];

  // Nave and side aisles
  box(g, k.field, cx - nave, cx + nave, -deep, H, z0, z1);
  put(g, gablePrism(nave * 2 + 0.9, 4.1, z1 - z0), k.tile, cx, H, (z0 + z1) / 2 - 0.5, 0, true);
  put(g, gablePrism(nave * 2 + 0.1, 4.6, 0.9), k.field, cx, H, z1 - 0.45, 0, true);
  for (const s of [-1, 1]) {
    const [a, b] = s < 0 ? [cx - aisle, cx - nave] : [cx + nave, cx + aisle];
    box(g, k.field, a, b, -deep, A, z0 + 2, z1 - 1.2);
    box(g, k.trim, a - 0.12, b + 0.12, A - 0.1, A + 0.25, z0 + 1.9, z1 - 1.1);
    const lean = put(g, tiledBox(6.5, 0.28, z1 - z0 - 2.8), k.tile, cx + s * (nave + 2.75), A + 1.75, (z0 + z1) / 2 + 0.4, 0, true);
    lean.rotation.z = -s * 0.5;
    // Close the wedge under the sloping roof at the front
    const wedge = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(s * 5.4, 0), new THREE.Vector2(0, 3)]);
    put(g, new THREE.ShapeGeometry(wedge), new THREE.MeshStandardMaterial({ color: 0x8b8b87, side: THREE.DoubleSide, roughness: 0.9 }), cx + s * nave, A + 0.2, z1 - 1.18);
    const side = s < 0 ? left(g, cx - aisle) : right(g, cx + aisle);
    const upper = s < 0 ? left(g, cx - nave) : right(g, cx + nave);
    for (let z = z0 + 6; z < z1 - 4; z += 5.4) {
      archWin(side, M.stained, k.trim, z, 1.8, 1.3, 3);
      archWin(upper, M.stained, k.trim, z, 10.2, 1.2, 3);
    }
    // Aisle doors
    const x = cx + s * (nave + 2.7);
    box(g, k.trim, x - 1.35, x + 1.35, 0, 4.5, z1 - 1.3, z1 - 0.95, false);
    box(g, k.trim, x - 1.6, x + 1.6, 4.5, 4.8, z1 - 1.3, z1 - 0.75, false);
    box(g, k.black, x - 0.85, x + 0.85, 0, 3.5, z1 - 1.0, z1 - 0.9, false);
  }

  // Front: white trim lines, corner piers, rose window and center doors
  const f = z1 + 0.02;
  for (const s of [-1, 1]) {
    const x = cx + s * (nave - 0.75);
    box(g, k.field, x - 0.85, x + 0.85, -deep, H + 0.6, z1 - 0.6, z1 + 0.35);
    box(g, k.trim, x - 0.95, x + 0.95, H - 1.2, H + 0.8, z1 - 0.7, z1 + 0.45, false);
    put(g, new THREE.ConeGeometry(0.5, 1.2, 4), k.trim, x, H + 1.4, z1 - 0.1);
    const rake = put(g, new THREE.BoxGeometry(8.7, 0.75, 1.15), k.trim, cx + (s * nave) / 2, H + 2.55, z1 - 0.42, 0, true);
    rake.rotation.z = -s * Math.atan2(4.6, nave + 0.05);
  }
  for (const y of [4.5, 6.9]) box(g, k.trim, cx - nave - 0.05, cx + nave + 0.05, y, y + 0.28, z1 - 0.7, z1 + 0.42, false);
  const ring = new THREE.TorusGeometry(2.75, 0.24, 8, 32);
  put(g, ring, k.trim, cx, 11.6, f + 0.04);
  put(g, new THREE.CircleGeometry(2.75, 32), k.rose, cx, 11.6, f + 0.05);
  archOpening(g, k.trim, cx, 0, z1 + 0.15, 3.7, 7.9, 0.5);
  archOpening(g, k.stone, cx, 3.8, z1 + 0.42, 2.7, 3.5, 0.06);
  box(g, k.oak, cx - 1.15, cx + 1.15, 0, 3.5, z1 + 0.3, z1 + 0.46, false);
  const w = front(g, z1);
  for (const s of [-1, 1]) {
    for (const o of [3.6, 4.7]) archWin(w, M.stained, k.trim, cx + s * o, 5, 0.62, 1.55);
    archWin(w, M.stained, k.trim, cx + s * 4.15, 1.9, 0.7, 1.9);
  }
  for (const [dx, y, ww, h] of [[0, H + 6, 0.2, 1.9], [0, H + 6.25, 1.15, 0.2]]) put(g, new THREE.BoxGeometry(ww, h, 0.2), M.gold, cx + dx, y, z1 - 0.4);
  box(g, k.trim, cx - 0.4, cx + 0.4, H + 4.4, H + 5.1, z1 - 0.8, z1);
  for (let i = 0; i < 2; i++) box(g, M.granite, cx - aisle, cx + aisle, -deep, -0.02 - i * 0.16, z1 - 1.2, z1 + 1 + i * 0.45, false);

  // Bell tower on the right, set back
  const [tx, tz, t] = [29.6, 11, 2.5];
  box(g, k.field, tx - t, tx + t, -deep, 21, tz - t, tz + t);
  for (const y of [9, 15]) box(g, k.trim, tx - t - 0.1, tx + t + 0.1, y, y + 0.3, tz - t - 0.1, tz + t + 0.1, false);
  box(g, k.trim, tx - t - 0.3, tx + t + 0.3, 21, 21.5, tz - t - 0.3, tz + t + 0.3);
  box(g, k.trim, tx - t, tx + t, 21.5, 25.6, tz - t, tz + t);
  box(g, k.trim, tx - t - 0.4, tx + t + 0.4, 25.6, 26.1, tz - t - 0.4, tz + t + 0.4);
  for (const side of [front(g, tz + t), back(g, tz - t), right(g, tx + t), left(g, tx - t)]) {
    const c = side.ry === 0 || side.ry === Math.PI ? tx : tz;
    const [ax, az] = side.at(c, 0.02);
    archOpening(g, k.black, ax, 22, az, 1.7, 3.1, 0.1, side.ry);
  }
  put(g, hipRoof(t * 2 + 0.9, t * 2 + 0.9, 1.6), k.tile, tx, 26.1, tz, 0, true);

  // Low link and the two-storey rectory on the left
  box(g, k.field, -3.4, cx - aisle, -deep, 3.4, 13.4, 21);
  put(g, gablePrism(8.2, 2.1, 9.2), k.tile, (cx - aisle - 3.4) / 2, 3.4, 17.2, Math.PI / 2, true);
  for (const x of [-1.6, 1, 3.6]) archWin(front(g, 21), M.stained, k.trim, x, 0.8, 0.8, 1.9);
  box(g, k.buff, -23.6, -3.4, -deep, 6.2, 12, 22);
  box(g, k.trim, -23.8, -3.2, 6.2, 6.45, 11.8, 22.2);
  roof(g, k.tile, -23.6, -3.4, 12, 22, 6.45, 2.7, 0.8);
  for (let i = 0; i < 6; i++) {
    const x = -21.6 + i * 3.25;
    win(front(g, 22), k.sash, k.trim, x, 3.9, 1.15, 1.6);
    if (i !== 3) win(front(g, 22), k.sash, k.trim, x, 0.9, 1.15, 1.7);
    win(back(g, 12), k.sash, k.trim, x, 3.9, 1.15, 1.6);
  }
  for (const z of [14.5, 17, 19.5]) for (const y of [0.9, 3.9]) win(left(g, -23.6), k.sash, k.trim, z, y, 1.1, 1.6);
  box(g, k.trim, -13, -10.7, 2.7, 3.1, 22, 23.6);
  for (const x of [-12.8, -10.9]) column(g, k.trim, x, 23.4, 0, 2.7, 0.16);
  put(g, new THREE.BoxGeometry(1.1, 2.2, 0.12), k.redPaint, -11.85, 1.1, 22.05);

  // Parish hall behind
  box(g, k.buff, -23.6, -6, -deep, 6.6, -23.6, -1.2);
  box(g, k.trim, -23.8, -5.8, 6.6, 7, -23.8, -1);
  for (let z = -21.5; z < -2; z += 3.4) for (const y of [1.1, 4]) win(left(g, -23.6), k.sashPair, k.trim, z, y, 1.9, 1.7);
  parent.add(g);
}

// ---------------------------------------------------------------------------
// State Police barracks: long red brick building, red tile roofs, square bell tower
// ---------------------------------------------------------------------------
export function buildStatePolice(parent: THREE.Group, fr: Frame, M: HeroMats, blue: THREE.MeshBasicMaterial[]): void {
  const k = mats(M);
  const { g, deep } = open(fr);
  // x0, x1, z0, z1, eave height, roof rise (street side of Ocean Avenue is +Z, the beach is -Z)
  const parts: [number, number, number, number, number, number][] = [
    [17.2, 26.7, -7.7, 7.6, 5.6, 3.1],
    [-5.5, 17.4, -7.7, 3.9, 6.8, 3.3],
    [-19.4, -5.5, -7.7, 1.6, 6.8, 2.6],
    [-26.6, -19.2, -7.7, 4.1, 7.0, 2.4],
  ];
  for (const [x0, x1, z0, z1, h, rise] of parts) {
    box(g, M.granite, x0 - 0.1, x1 + 0.1, -deep, 0.7, z0 - 0.1, z1 + 0.1);
    box(g, k.barracks, x0, x1, 0.7, h, z0, z1);
    box(g, k.stone, x0 - 0.06, x1 + 0.06, 3.35, 3.55, z0 - 0.06, z1 + 0.06, false);
    box(g, k.black, x0 - 0.75, x1 + 0.75, h - 0.12, h + 0.06, z0 - 0.75, z1 + 0.75);
    roof(g, k.tile, x0, x1, z0, z1, h, rise, 0.8);
  }
  const both = (x: number, y: number, w: number, h: number, zf: number, glass: THREE.Material = k.sash): void => {
    win(front(g, zf), glass, k.stone, x, y, w, h);
    win(back(g, -7.7), glass, k.stone, x, y, w, h);
  };
  for (const x of [19.2, 22, 24.8]) {
    both(x, 3.75, 1.15, 1.5, 7.6);
    both(x, 1.1, 1.1, 1.3, 7.6);
  }
  for (const z of [-5, -1.6, 1.8, 5.2]) win(right(g, 26.7), k.sash, k.stone, z, 3.75, 1.15, 1.5);
  for (const x of [-3.6, -1, 1.6, 4.2, 6.8]) {
    both(x, 1.2, 1.1, 1.5, 3.9);
    archWin(front(g, 3.9), M.warmWindow, k.stone, x, 4.1, 1.15, 2.2);
    if (Math.abs(x - 1.6) > 1) archWin(back(g, -7.7), M.warmWindow, k.stone, x, 4.1, 1.15, 2.2);
  }
  for (const x of [-17.4, -15, -7.6]) {
    both(x, 4.2, 1.1, 1.7, 1.6);
    both(x, 1.2, 1.1, 1.5, 1.6);
  }
  for (const x of [-24.6, -21.4]) {
    both(x, 4.3, 1.15, 1.8, 4.1);
    both(x, 1.2, 1.1, 1.5, 4.1);
  }
  for (const z of [-5, -1.6, 1.8]) for (const y of [1.2, 4.3]) win(left(g, -26.6), k.sash, k.stone, z, y, 1.1, 1.6);

  // Copper bay window, and the round stair turret with its flat copper cap
  box(g, k.copper, -13.1, -9.3, 3.7, 6.5, 1.6, 2.7);
  for (const x of [-12.3, -11.2, -10.1]) win(front(g, 2.7), k.sashSmall, null, x, 4.2, 0.95, 1.7);
  put(g, new THREE.CylinderGeometry(1.45, 1.45, 7.2 + deep, 18), k.barracks, 12.4, (7.2 - deep) / 2, 4.2, 0, true);
  put(g, new THREE.CylinderGeometry(0.3, 1.8, 1.1, 18), k.copper, 12.4, 7.7, 4.2, 0, true);

  // Beach-side entrance
  box(g, k.stone, 0, 3.2, 0, 4.4, -8.2, -7.6);
  archOpening(g, k.oak, 1.6, 0, -8.22, 1.9, 3.5, 0.14, Math.PI);
  plaque(g, 'STATE POLICE', 1.6, 3.98, -8.24, 2.8, 0.42, '#c9c0ac', '#3c3a35', Math.PI);
  const lamp = new THREE.MeshBasicMaterial({ color: 0x3b82f6, toneMapped: false });
  blue.push(lamp);
  for (const x of [-0.4, 3.6]) put(g, new THREE.SphereGeometry(0.2, 10, 8), lamp, x, 3, -8);

  // Tower
  const [tx, tz, t] = [15.4, -4.9, 2.3];
  box(g, k.barracks, tx - t, tx + t, 0, 15.4, tz - t, tz + t);
  for (const y of [9.6, 12.4, 14.9]) box(g, k.stone, tx - t - 0.1, tx + t + 0.1, y, y + 0.28, tz - t - 0.1, tz + t + 0.1, false);
  for (const side of [front(g, tz + t), back(g, tz - t), right(g, tx + t), left(g, tx - t)]) {
    const c = side.ry === 0 || side.ry === Math.PI ? tx : tz;
    for (const o of [-0.8, 0.8]) {
      const [ax, az] = side.at(c + o, 0.01);
      archOpening(g, k.black, ax, 12.75, az, 0.95, 2.0, 0.08, side.ry);
      archOpening(g, k.black, ax, 10.2, az, 0.7, 1.6, 0.08, side.ry);
    }
  }
  put(g, hipRoof(t * 2 + 1.5, t * 2 + 1.5, 2), k.tile, tx, 15.4, tz, 0, true);
  put(g, new THREE.CylinderGeometry(0.03, 0.05, 1.8, 6), k.black, tx, 18.2, tz);
  put(g, new THREE.BoxGeometry(1.1, 0.3, 0.05), M.gold, tx, 18.7, tz);
  parent.add(g);
}

// ---------------------------------------------------------------------------
// Revere Police headquarters: gray panels over brick, curved entrance canopy, stone sign wall
// ---------------------------------------------------------------------------
export function buildPoliceHQ(parent: THREE.Group, fr: Frame, M: HeroMats, roads: RoadClearanceGrid, collider: SpatialColliderGrid): void {
  const k = mats(M);
  const { g, deep } = open(fr);
  const wing = (x0: number, x1: number, z0: number, z1: number, h: number): void => {
    box(g, k.barracks, x0, x1, -deep, 3.5, z0, z1);
    box(g, k.grayPanel, x0 - 0.05, x1 + 0.05, 3.5, h, z0 - 0.05, z1 + 0.05);
    box(g, k.trim, x0 - 0.2, x1 + 0.2, h, h + 0.3, z0 - 0.2, z1 + 0.2);
    box(g, k.stone, x0 - 0.1, x1 + 0.1, 3.4, 3.6, z0 - 0.1, z1 + 0.1, false);
  };
  wing(-41.1, 41.2, -11.9, 3, 7.2);
  wing(-31.4, 29.9, 2, 11.9, 7.2);
  const glass = new THREE.MeshStandardMaterial({ color: 0x31504f, roughness: 0.12, metalness: 0.45, emissive: 0xffd9a0, emissiveIntensity: 0.03 });
  for (let x = -29; x <= 28; x += 4.7) {
    if (Math.abs(x) < 13.5) continue;
    for (const [y, h] of [[1.1, 1.9], [4.5, 1.6]]) {
      box(g, k.trim, x - 1.6, x + 1.6, y - 0.12, y + h + 0.12, 11.85, 12.0, false);
      box(g, glass, x - 1.45, x + 1.45, y, y + h, 11.9, 12.06, false);
      for (const o of [-0.5, 0.5]) box(g, k.trim, x + o - 0.05, x + o + 0.05, y, y + h, 12.0, 12.1, false);
    }
  }
  for (let x = -38.5; x <= 39; x += 4.7) for (const [y, h] of [[1.1, 1.9], [4.5, 1.6]]) box(g, glass, x - 1.45, x + 1.45, y, y + h, -12.05, -11.85, false);

  // Stepped gray center
  box(g, k.grayPanel, -13, 13, -deep, 9.4, 4, 12.5);
  box(g, k.trim, -13.2, 13.2, 9.4, 9.7, 3.8, 12.7);
  box(g, k.grayPanel, -5.6, 5.6, -deep, 11.3, 3, 13.4);
  box(g, k.trim, -5.8, 5.8, 11.3, 11.65, 2.8, 13.6);
  box(g, glass, -4.2, 4.2, 0.2, 3.7, 13.35, 13.5, false);
  for (const x of [-4.6, -1.7, 1.7, 4.6]) box(g, k.barracks, x - 0.4, x + 0.4, -deep, 4, 13.2, 14.2);
  // Curved canopy carrying the name
  const name = signTexture('REVERE POLICE HEADQUARTERS', { w: 1024, h: 90, bg: '#b9bec5', fg: '#1f2c47', font: 'bold 50px Georgia, serif' });
  const arc = 1.5;
  const R = 8.4;
  const band = new THREE.CylinderGeometry(R, R, 0.95, 28, 1, true, -arc / 2, arc);
  put(g, band, new THREE.MeshStandardMaterial({ map: name, roughness: 0.6, side: THREE.DoubleSide }), 0, 4.7, 13.4 - R * Math.cos(arc / 2) + 0.3);
  const lid = new THREE.CylinderGeometry(R, R, 0.16, 28, 1, false, -arc / 2, arc);
  for (const y of [4.2, 5.2]) put(g, lid, k.grayPanel, 0, y, 13.4 - R * Math.cos(arc / 2) + 0.3, 0, true);
  // Round emblem
  put(g, new THREE.CircleGeometry(1.15, 28), k.trim, 0, 8.4, 13.43);
  put(g, new THREE.TorusGeometry(1.1, 0.11, 8, 28), M.gold, 0, 8.4, 13.44);
  put(g, new THREE.CircleGeometry(0.72, 5), M.navy, 0, 8.4, 13.45);

  // Stone sign wall, flower bed and three flagpoles by the street
  const z = 24;
  if (clear(fr, roads, -7, z + 3, 1.5) && clear(fr, roads, 7, z + 3, 1.5)) {
    box(g, k.field, -6.5, 6.5, -deep, 2.3, z - 0.35, z + 0.35);
    box(g, k.stone, -6.65, 6.65, 2.3, 2.5, z - 0.45, z + 0.45, false);
    box(g, k.stone, -2.9, 2.9, 0.4, 2.2, z + 0.3, z + 0.42, false);
    plaque(g, 'REVERE POLICE', 0, 1.78, z + 0.43, 5.2, 0.62, '#c9c0ac', '#4c483f');
    plaque(g, 'HEADQUARTERS', 0, 1.18, z + 0.43, 5.2, 0.62, '#c9c0ac', '#4c483f');
    box(g, k.field, -7.4, 7.4, -deep, 0.5, z + 2.3, z + 2.6, false);
    box(g, M.wood, -7.2, 7.2, -deep, 0.42, z + 0.35, z + 2.35, false);
    const rnd = seeded(77);
    const blooms = [0xc8372d, 0xe3b72e, 0xd9d5e6, 0x7c5fb0, 0x4f7d35, 0x4f7d35, 0x5d8f3c].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
    for (let i = 0; i < 230; i++) put(g, new THREE.IcosahedronGeometry(0.08 + rnd() * 0.1, 0), blooms[Math.floor(rnd() * blooms.length)], -6.9 + rnd() * 13.8, 0.46 + rnd() * 0.16, z + 0.55 + rnd() * 1.6);
    for (const [x, flag] of [[-3.6, false], [0, true], [3.6, false]] as [number, boolean][]) flagpole(g, k, x, z - 2, 10, flag);
    collide(collider, fr, -7.4, 7.4, z - 0.4, z + 2.6, 'Police Sign Wall');
  }
  parent.add(g);
}

// ---------------------------------------------------------------------------
// Old post office on Broadway: brick with a full white columned porch, gable and cupola
// ---------------------------------------------------------------------------
export function buildPostOffice(parent: THREE.Group, fr: Frame, M: HeroMats): void {
  const k = mats(M);
  const { g, deep } = open(fr);
  const [x0, x1, z0, z1] = [-10.7, 10.6, -12, 9.2];
  const [B, H] = [1.1, 6.4];
  const P = 7.6; // half width of the porch

  box(g, M.granite, x0 - 0.1, x1 + 0.1, -deep, B, z0 - 0.1, z1 + 0.1);
  box(g, k.darkBrick, x0, x1, B, H, z0, z1);
  box(g, k.trim, x0 - 0.35, x1 + 0.35, H, H + 0.6, z0 - 0.35, z1 + 0.35);
  roof(g, k.slate, x0, x1, z0, z1, H + 0.6, 2.6, 0.3);
  box(g, M.granite, -P, P, -deep, B, z1, 12);
  box(g, k.trim, -P - 0.1, P + 0.1, H - 0.4, H + 0.6, z1 - 0.5, 12.1);
  box(g, k.trim, -P - 0.5, P + 0.5, H + 0.6, H + 0.85, z1 - 0.5, 12.5);
  put(g, gablePrism(P * 2 + 1.1, 4, 20), k.slate, 0, H + 0.85, 2.2, 0, true);
  put(g, gablePrism(P * 2 + 0.5, 3.75, 0.3), k.trim, 0, H + 0.85, 12.12, 0, true);
  for (const s of [-1, 1]) {
    const rake = put(g, new THREE.BoxGeometry(9.3, 0.34, 0.75), k.trim, s * 4.05, H + 2.85, 12.2, 0, true);
    rake.rotation.z = -s * Math.atan2(4, P + 0.5);
  }
  for (const x of [-P + 0.7, -2.55, 2.55, P - 0.7]) column(g, k.trim, x, 11.3, B, H - 0.4, 0.55);
  plaque(g, 'POST OFFICE', 0, H + 0.1, 12.12, 5, 0.6, '#e6e1d2', '#33312c');
  // Round window in the gable
  put(g, new THREE.CylinderGeometry(0.75, 0.75, 0.12, 20).rotateX(Math.PI / 2), k.black, 0, H + 2.4, 12.3);
  put(g, new THREE.TorusGeometry(0.78, 0.13, 8, 24), k.trim, 0, H + 2.4, 12.36);
  put(g, new THREE.TorusGeometry(0.34, 0.05, 6, 16), k.trim, 0, H + 2.4, 12.37);

  // Door with a tall white surround, and many-paned windows
  box(g, k.trim, -1.7, 1.7, B, H - 0.6, z1 - 0.1, z1 + 0.18, false);
  win(front(g, z1 + 0.15), k.sashSmall, null, 0, B + 2.65, 1.9, 1.1);
  box(g, M.warmWindow, -0.95, 0.95, B, B + 2.35, z1 + 0.15, z1 + 0.24, false);
  box(g, k.trim, -0.06, 0.06, B, B + 2.35, z1 + 0.2, z1 + 0.28, false);
  for (const x of [-9.2, -4.9, 4.9, 9.1]) win(front(g, z1), k.sashSmall, k.trim, x, B + 0.9, 1.7, 3);
  for (const side of [left(g, x0), right(g, x1)]) for (let z = -9.5; z < 8; z += 4.2) win(side, k.sashSmall, k.trim, z, B + 0.9, 1.7, 3);
  for (let i = 0; i < 6; i++) box(g, M.granite, -2.6, 2.6, -deep, B - i * 0.18, 12 + i * 0.33, 12.33 + i * 0.33, false);
  for (const x of [-2.7, 2.7]) {
    const rail = put(g, new THREE.BoxGeometry(0.06, 0.06, 2.3), k.black, x, B + 0.45, 13);
    rail.rotation.x = 0.5;
    for (const [y, z] of [[B, 12.1], [0.2, 13.9]]) put(g, new THREE.BoxGeometry(0.06, 1, 0.06), k.black, x, y + 0.45, z);
  }

  // Cupola
  const cy = H + 4.2;
  box(g, k.trim, -1.35, 1.35, cy - 1, cy + 1.1, 7, 9.7);
  box(g, k.trim, -1.6, 1.6, cy + 1.1, cy + 1.32, 6.75, 9.95);
  put(g, new THREE.CylinderGeometry(1.0, 1.05, 0.7, 12), k.trim, 0, cy + 1.6, 8.35);
  put(g, new THREE.SphereGeometry(1.12, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), k.copper, 0, cy + 1.9, 8.35, 0, true);
  put(g, new THREE.CylinderGeometry(0.04, 0.05, 1.7, 6), k.copper, 0, cy + 3.7, 8.35);
  put(g, new THREE.TorusGeometry(0.28, 0.04, 6, 14), k.copper, 0, cy + 3.9, 8.35);
  parent.add(g);
}

// ---------------------------------------------------------------------------
// Kelly's Roast Beef: angled brick stand, wide wood-shingle skirt roof, white oval sign
// ---------------------------------------------------------------------------
const KELLYS: Pt[] = [[-3.7, 9.1], [8.2, 9.1], [8.2, -4.8], [-0.6, -9.1], [-4.9, -0.2], [-8.0, 1.9], [-8.1, 5.5]];

/** Moves each edge of an outline outward by d. */
function grow(poly: Pt[], d: number): Pt[] {
  const n = poly.length;
  let area = 0;
  for (let i = 0; i < n; i++) area += poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1];
  const s = Math.sign(area);
  return poly.map((p, i) => {
    const a = poly[(i + n - 1) % n];
    const b = poly[(i + 1) % n];
    const e = (u: Pt, v: Pt): Pt => {
      const l = Math.hypot(v[0] - u[0], v[1] - u[1]) || 1;
      return [((v[1] - u[1]) / l) * s, (-(v[0] - u[0]) / l) * s];
    };
    const [n1, n2] = [e(a, p), e(p, b)];
    const k = d / Math.max(0.35, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k];
  });
}

/** Wall or sloping skirt between two outlines with the same corners. */
function band(lower: Pt[], y0: number, upper: Pt[], y1: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const uv: number[] = [];
  let u = 0;
  const n = lower.length;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const L = Math.hypot(lower[j][0] - lower[i][0], lower[j][1] - lower[i][1]);
    const h = Math.hypot(y1 - y0, lower[i][0] - upper[i][0], lower[i][1] - upper[i][1]);
    const A = [lower[i][0], y0, lower[i][1]];
    const B = [lower[j][0], y0, lower[j][1]];
    const C = [upper[j][0], y1, upper[j][1]];
    const D = [upper[i][0], y1, upper[i][1]];
    pos.push(...A, ...B, ...C, ...A, ...C, ...D);
    const [u0, u1, v1] = [u / 2.4, (u + L) / 2.4, h / 2.4];
    uv.push(u0, 0, u1, 0, u1, v1, u0, 0, u1, v1, u0, v1);
    u += L;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex([...Array(pos.length / 3).keys()]);
  g.computeVertexNormals();
  return g;
}

/** Flat lid with thickness. */
function slab(poly: Pt[], y0: number, y1: number): THREE.BufferGeometry {
  const s = new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0, 0);
  scaleUV(g, 1 / 2.4);
  return g;
}

export function buildKellys(parent: THREE.Group, fr: Frame, M: HeroMats, neon: THREE.MeshBasicMaterial[], roads: RoadClearanceGrid): void {
  const k = mats(M);
  const { g, deep } = open(fr);
  const brick = grow(KELLYS, 0);
  put(g, band(brick, -deep, brick, 1.3), k.barracks, 0, 0, 0, 0, true);
  put(g, slab(grow(KELLYS, 0.12), 1.3, 1.4), M.aluminum, 0, 0, 0);
  put(g, band(grow(KELLYS, -0.2), 1.4, grow(KELLYS, -0.2), 2.8), M.warmWindow, 0, 0, 0);
  put(g, slab(grow(KELLYS, -0.02), 2.8, 3.6), k.trim, 0, 0, 0);

  // Brick posts between the order windows, with menu boards above
  const board = [0xe7dfc4, 0xf0ead6, 0x2f6b46].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.6 }));
  const menu = signTexture('ROAST BEEF · CLAMS · LOBSTER', { w: 512, h: 128, bg: '#ece4cb', fg: '#2f6b46', font: 'bold 44px Georgia, serif', border: '#2f6b46', borderW: 8, sub: 'SHAKES · FRIES · ONION RINGS', subFont: 'bold 32px Georgia, serif' });
  const menuMat = new THREE.MeshStandardMaterial({ map: menu, roughness: 0.6 });
  for (let i = 0; i < KELLYS.length; i++) {
    const [a, b] = [KELLYS[i], KELLYS[(i + 1) % KELLYS.length]];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [tx, tz] = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
    const ry = Math.atan2(-tz, tx);
    const n = Math.max(1, Math.round(L / 2.1));
    for (let j = 0; j <= n; j++) {
      const t = (L * j) / n;
      put(g, new THREE.BoxGeometry(0.42, 1.45, 0.36), k.barracks, a[0] + tx * t, 2.08, a[1] + tz * t, ry);
      if (j === n) continue;
      const c = t + L / n / 2;
      const [ox, oz] = [-tz * 0.02, tx * 0.02];
      put(g, new THREE.BoxGeometry(L / n - 0.12, 0.72, 0.1), j % 3 === 2 ? board[2] : board[j % 2], a[0] + tx * c + ox, 3.2, a[1] + tz * c + oz, ry);
      put(g, new THREE.PlaneGeometry(L / n - 0.3, 0.56), menuMat, a[0] + tx * c - tz * -0.1, 3.2, a[1] + tz * c + tx * -0.1, ry + Math.PI);
      put(g, new THREE.PlaneGeometry(L / n - 0.3, 0.56), menuMat, a[0] + tx * c - tz * 0.1, 3.2, a[1] + tz * c + tx * 0.1, ry);
      put(g, new THREE.BoxGeometry(0.09, 1.4, 0.12), k.trim, a[0] + tx * c, 2.1, a[1] + tz * c, ry);
    }
  }

  // White eave with bulbs, weathered shingle skirt, white parapet
  const eave = grow(KELLYS, 1.7);
  put(g, slab(eave, 3.6, 3.95), k.trim, 0, 0, 0, 0, true);
  put(g, band(eave, 3.95, grow(KELLYS, 0.1), 5.6), k.shingle, 0, 0, 0, 0, true);
  put(g, slab(grow(KELLYS, 0.02), 5.5, 6.5), k.trim, 0, 0, 0, 0, true);
  put(g, slab(grow(KELLYS, 0.14), 6.5, 6.62), k.trim, 0, 0, 0);
  const bulb = new THREE.MeshBasicMaterial({ color: 0xfff1cf });
  neon.push(bulb);
  for (let i = 0; i < eave.length; i++) {
    const [a, b] = [eave[i], eave[(i + 1) % eave.length]];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let t = 0.5; t < L; t += 0.9) put(g, new THREE.SphereGeometry(0.07, 6, 5), bulb, a[0] + ((b[0] - a[0]) * t) / L, 3.52, a[1] + ((b[1] - a[1]) * t) / L);
  }

  // Oval sign over the angled corner, lettering only
  const [c, x] = makeCanvas(1024, 512);
  x.fillStyle = '#1f6a4a';
  x.fillRect(0, 0, 1024, 512);
  x.beginPath();
  x.ellipse(512, 256, 494, 238, 0, 0, Math.PI * 2);
  x.fillStyle = '#f7f5ee';
  x.fill();
  x.fillStyle = '#1c5f43';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = '900 214px Georgia, "Times New Roman", serif';
  x.fillText("KELLY'S", 512, 236, 860);
  x.font = 'bold 50px system-ui, sans-serif';
  x.fillText('ROAST BEEF · SEAFOOD · SANDWICHES', 512, 384, 720);
  const face = new THREE.MeshBasicMaterial({ map: finishTex(c, false), toneMapped: false });
  neon.push(face);
  const sign = new THREE.Group();
  sign.position.set(-2.4, 8.75, 6.9);
  sign.rotation.y = -0.3;
  put(sign, new THREE.CylinderGeometry(1, 1, 0.4, 40).rotateX(Math.PI / 2).scale(3.7, 1.85, 1), k.trim, 0, 0, 0, 0, true);
  for (const s of [1, -1]) put(sign, new THREE.CircleGeometry(1, 40).scale(3.6, 1.76, 1), face, 0, 0, s * 0.215, s > 0 ? 0 : Math.PI);
  for (const px of [-1.8, 1.8]) put(sign, new THREE.BoxGeometry(0.14, 2.6, 0.14), k.black, px, -1.9, -0.3);
  const led = new THREE.MeshBasicMaterial({ map: signTexture('LOBSTER ROLLS · OPEN LATE', { w: 768, h: 96, bg: '#160506', fg: '#ff3b2f', font: 'bold 58px "Courier New", monospace' }), toneMapped: false });
  neon.push(led);
  g.add(sign);
  // Message board resting on the shingles of the angled face
  const msg = new THREE.Group();
  msg.position.set(-6.65, 4.95, 8.2);
  msg.rotation.y = -0.686;
  put(msg, new THREE.BoxGeometry(4.6, 0.75, 0.3), k.black, 0, 0, 0, 0, true);
  put(msg, new THREE.PlaneGeometry(4.4, 0.6), led, 0, 0, 0.16);
  put(msg, new THREE.BoxGeometry(4.4, 0.12, 0.9), k.black, 0, -0.35, -0.4);
  g.add(msg);

  // Picnic tables on the sidewalk side
  for (const tx of [0, 4.4]) {
    const tz = 13.4;
    if (!clear(fr, roads, tx, tz, 1.4)) continue;
    put(g, new THREE.BoxGeometry(1.8, 0.08, 0.8), M.green, tx, 0.76, tz, 0, true);
    for (const s of [-1, 1]) {
      put(g, new THREE.BoxGeometry(1.8, 0.07, 0.28), M.green, tx, 0.45, tz + s * 0.65);
      put(g, new THREE.BoxGeometry(0.09, 0.75, 1.2), k.black, tx + s * 0.6, 0.38, tz);
    }
  }
  parent.add(g);
}

// ---------------------------------------------------------------------------
// Bianchi's: low brick restaurant with a whitewashed front, black windows and a dark flat eave
// ---------------------------------------------------------------------------
export function buildBianchis(parent: THREE.Group, fr: Frame, M: HeroMats, roads: RoadClearanceGrid): void {
  const k = mats(M);
  const { g, deep } = open(fr);
  const [W, D, H] = [fr.width / 2, fr.depth / 2, 4.3];
  box(g, M.concrete, -W - 0.05, W + 0.05, -deep, 0.35, -D - 0.05, D + 0.02);
  box(g, k.orangeBrick, -W, W, 0.35, H, -D, D - 0.2);
  box(g, k.whitewash, -W, W, 0, H, D - 0.3, D);
  box(g, k.black, -W - 0.7, W + 0.7, H, H + 0.42, -D - 0.5, D + 1.1);
  const w = front(g, D);
  const glass = (a: number, b: number): void => {
    box(g, k.black, a, b, 0, 3.05, D - 0.05, D + 0.07, false);
    const n = Math.round((b - a) / 1.25);
    for (let i = 0; i < n; i++) {
      const s = (b - a) / n;
      box(g, M.warmWindow, a + s * i + 0.09, a + s * (i + 1) - 0.09, 0.12, 2.9, D + 0.02, D + 0.1, false);
    }
  };
  glass(-W + 0.8, -W + 4.1);
  glass(-2.9, 0.1);
  glass(1.2, 4.2);
  glass(5.3, W - 1);
  const [c, x] = makeCanvas(1024, 160);
  x.fillStyle = '#2a2420';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.font = 'italic bold 118px Georgia, "Times New Roman", serif';
  x.fillText("Bianchi's Pizza", 512, 84, 980);
  const [sx, sz] = w.at(2.4, 0.03);
  put(g, new THREE.PlaneGeometry(7, 1.05), new THREE.MeshStandardMaterial({ map: finishTex(c, false), transparent: true, roughness: 0.8 }), sx, 3.67, sz);
  for (const z of [-3.6, 0.6]) win(left(g, -W), k.sash, null, z, 1.7, 0.8, 1.5);
  // Rooftop kitchen vents
  put(g, new THREE.CylinderGeometry(0.42, 0.42, 1.1, 14), M.aluminum, -3, H + 0.95, -2, 0, true);
  put(g, new THREE.CylinderGeometry(0.55, 0.42, 0.3, 14), M.aluminum, -3, H + 1.6, -2);
  box(g, M.aluminum, -1.6, 0.2, H + 0.42, H + 1.5, -2.8, -1.2);
  // Potted evergreens and sidewalk tables behind a rope
  for (const px of [-W + 4.7, -W + 5.4, -W + 6.1]) {
    put(g, new THREE.CylinderGeometry(0.24, 0.19, 0.45, 10), k.black, px, 0.22, D + 0.5);
    put(g, new THREE.ConeGeometry(0.34, 1.6, 9), M.green, px, 1.2, D + 0.5, 0, true);
  }
  for (const px of [0.6, 3, 5.4, 7.8]) {
    if (!clear(fr, roads, px, D + 2.6, 1.2)) continue;
    put(g, new THREE.CylinderGeometry(0.42, 0.42, 0.04, 14), k.black, px, 0.74, D + 1.7, 0, true);
    put(g, new THREE.CylinderGeometry(0.04, 0.04, 0.72, 6), k.black, px, 0.37, D + 1.7);
    for (const s of [-1, 1]) {
      put(g, new THREE.BoxGeometry(0.4, 0.05, 0.4), k.black, px + s * 0.75, 0.45, D + 1.7);
      put(g, new THREE.BoxGeometry(0.04, 0.42, 0.36), k.black, px + s * 0.94, 0.68, D + 1.7);
      put(g, new THREE.BoxGeometry(0.3, 0.44, 0.05), k.black, px + s * 0.75, 0.22, D + 1.7);
    }
    put(g, new THREE.CylinderGeometry(0.03, 0.03, 0.95, 6), M.aluminum, px + 1.2, 0.47, D + 2.6);
    put(g, new THREE.BoxGeometry(2.4, 0.03, 0.03), k.trim, px, 0.8, D + 2.6);
  }
  parent.add(g);
}

// ---------------------------------------------------------------------------
// Beachmont coffee shop: pale gray clapboard, a row of steep gables with white edges, orange awnings
// ---------------------------------------------------------------------------
export function buildBeachmontGables(parent: THREE.Group, fr: Frame, M: HeroMats): void {
  const k = mats(M);
  const { g, deep } = open(fr);
  const [W, D, H] = [fr.width / 2, fr.depth / 2, 3.1];
  // Four gabled bays, each set back from the one to its left
  const steps = [0, 2.3, 4.0, 6.9];
  const bay = (W * 2) / steps.length;
  const rise = 3.05;
  const slope = Math.atan2(rise, bay / 2);
  const L = Math.hypot(rise, bay / 2) + 0.28;
  const face = new THREE.Shape([new THREE.Vector2(-bay / 2, 0), new THREE.Vector2(bay / 2, 0), new THREE.Vector2(0, rise)]);
  const gableFace = new THREE.ShapeGeometry(face);
  const uv = gableFace.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.5 + uv.getX(i) / 4, uv.getY(i) / 4);
  const lunette = new THREE.CircleGeometry(0.8, 20, 0, Math.PI);
  const arch = new THREE.CircleGeometry(0.92, 20, 0, Math.PI);

  /** Shop windows in a white frame with an orange awning over them. */
  const store = (x: number, z: number, ry: number, wide: number): void => {
    const s = new THREE.Group();
    s.position.set(x, 0, z);
    s.rotation.y = ry;
    put(s, new THREE.BoxGeometry(wide + 0.24, 1.75, 0.08), k.trim, 0, 1.62, 0.02);
    put(s, new THREE.BoxGeometry(wide, 1.5, 0.08), k.black, 0, 1.62, 0.05);
    const panes = Math.max(2, Math.round(wide / 0.95));
    for (let i = 0; i < panes; i++) put(s, new THREE.BoxGeometry(wide / panes - 0.09, 1.38, 0.06), M.warmWindow, -wide / 2 + (wide * (i + 0.5)) / panes, 1.62, 0.08);
    const top = put(s, new THREE.BoxGeometry(wide + 0.34, 0.05, 0.95), k.orange, 0, 2.62, 0.42, 0, true);
    top.rotation.x = 0.5;
    put(s, new THREE.BoxGeometry(wide + 0.34, 0.12, 0.04), k.orange, 0, 2.34, 0.83);
    g.add(s);
  };

  steps.forEach((back, i) => {
    const [x, z] = [-W + bay * (i + 0.5), D - back];
    box(g, k.grayClapboard, x - bay / 2, x + bay / 2, -deep, H, -D, z);
    put(g, gablePrism(bay, rise, z + D), k.grayClapboard, x, H, (z - D) / 2, 0, true);
    for (const q of [-1, 1]) {
      const r = put(g, tiledBox(L, 0.1, z + D + 0.3), k.shingle, x + (q * bay) / 4, H + rise / 2 + 0.07, (z - D) / 2 + 0.05, 0, true);
      r.rotation.z = -q * slope;
      const t = put(g, new THREE.BoxGeometry(L, 0.24, 0.08), k.trim, x + (q * bay) / 4, H + rise / 2 - 0.02, z + 0.22);
      t.rotation.z = -q * slope;
      put(g, new THREE.BoxGeometry(0.16, H, 0.06), k.trim, x + q * (bay / 2 - 0.08), H / 2, z + 0.03);
    }
    put(g, gableFace, k.sunburst, x, H, z + 0.03);
    put(g, arch, k.trim, x, H + 0.28, z + 0.045);
    put(g, lunette, k.black, x, H + 0.32, z + 0.06);
    for (const q of [-0.32, 0, 0.32]) {
      put(g, new THREE.BoxGeometry(0.04, 0.04, 0.3), k.black, x + q * bay, H - 0.02, z + 0.17);
      put(g, new THREE.CylinderGeometry(0.04, 0.09, 0.12, 8), k.black, x + q * bay, H - 0.08, z + 0.34);
    }
    store(x, z + 0.02, 0, bay - 0.85);
    put(g, new THREE.CylinderGeometry(0.1, 0.1, 1.05, 10), k.stone, x + bay / 2 - 0.25, 0.5, z + 1.0);
  });
  plaque(g, "DUNKIN'", -W + bay * 1.5, 1.72, D - steps[1] + 0.15, 0.62, 0.9, '#f7f5f0', '#e8641b', 0, 'system-ui, sans-serif');
  store(-W - 0.02, D - 3.4, -Math.PI / 2, 3.6);
  store(W + 0.02, D - steps[3] - 2.3, Math.PI / 2, 3.0);
  parent.add(g);
}

// ---------------------------------------------------------------------------
// Wonderland station garage: open concrete decks behind pale bands, glass stair tower
// ---------------------------------------------------------------------------

/** An outline with all its sides moved out by this much, or in when it is below 0 (m). */
function grown(poly: Pt[], by: number): Pt[] {
  const turns = Math.sign(poly.reduce((sum, [x, z], i) => sum + x * poly[(i + 1) % poly.length][1] - poly[(i + 1) % poly.length][0] * z, 0));
  const out = poly.map(([x, z], i): Pt => {
    const [nx, nz] = poly[(i + 1) % poly.length];
    const long = Math.hypot(nx - x, nz - z);
    return [(turns * (nz - z)) / long, (-turns * (nx - x)) / long];
  });
  return poly.map(([x, z], i): Pt => {
    const [a, b] = [out[(i + poly.length - 1) % poly.length], out[i]];
    const k = by / (1 + a[0] * b[0] + a[1] * b[1]);
    return [x + (a[0] + b[0]) * k, z + (a[1] + b[1]) * k];
  });
}

/** The side of the road is cut off along the traffic circle: in a plain box around it, the building would stand in North Shore Road. */
const GARAGE: Pt[] = [
  [-70.1, 27.6], [56, 27.6], [56, 20.6], [73.6, 18.5], [73.6, 4.6], [70.4, 4.6], [70.4, -27.5], [-43.5, -27.2], [-50.4, -23.9], [-70.1, -8.9],
];

export function buildWonderlandGarage(parent: THREE.Group, fr: Frame, M: HeroMats): void {
  const k = mats(M);
  const { g, deep } = open(fr);
  const [levels, rise] = [6, 3.35];
  const top = levels * rise;
  const inside = new THREE.MeshStandardMaterial({ color: 0x3a3936, roughness: 0.95 });
  const deck = new THREE.MeshStandardMaterial({ color: 0x8d8a82, roughness: 0.95 });
  const lay = (m: THREE.Material, poly: Pt[], y0: number, y1: number, cast = false): void => void put(g, slab(poly, y0, y1), m, 0, 0, 0, 0, cast);
  lay(inside, grown(GARAGE, -1.4), -deep, top - 0.2); // ends inside the roof, or the two would flicker
  const [decks, back, front] = [grown(GARAGE, -0.2), grown(GARAGE, -0.3), [grown(GARAGE, 0), grown(GARAGE, 0.06)]];
  /** A wall all around, from just behind the outline to `outer`. */
  const band = (outer: Pt[], y0: number, y1: number): void => {
    const s = new THREE.Shape(outer.map(([x, z]) => new THREE.Vector2(x, -z)));
    s.holes.push(new THREE.Path(back.map(([x, z]) => new THREE.Vector2(x, -z))));
    const wall = new THREE.ExtrudeGeometry(s, { depth: y1 - y0, bevelEnabled: false });
    wall.rotateX(-Math.PI / 2);
    scaleUV(wall, 1 / 2.4);
    put(g, wall, k.precast, 0, y0, 0, 0, true);
  };
  for (let i = 0; i <= levels; i++) {
    const y = i * rise;
    lay(deck, decks, y - 0.25, y);
    if (!i) continue;
    // Pale wall band at each parking level, with a groove along it
    band(front[1], y - 0.45, y + 0.25);
    band(front[1], y + 0.31, y + 1.0);
    band(front[0], y + 0.25, y + 0.31);
  }
  const posts = grown(GARAGE, -0.45);
  posts.forEach(([x, z], i) => {
    const [nx, nz] = posts[(i + 1) % posts.length];
    const long = Math.hypot(nx - x, nz - z);
    const n = Math.max(1, Math.round(long / 9));
    for (let j = 0; j < n; j++) {
      put(g, tiledBox(0.75, top + deep, 0.75), k.precast, x + ((nx - x) * j) / n, (top - deep) / 2, z + ((nz - z) * j) / n, Math.atan2(-(nz - z), nx - x));
    }
  });
  // Brown banded section near one end, as on the real building
  for (let i = 1; i <= levels; i++) {
    box(g, k.brownShingle, 26, 44, i * rise - 1.6, i * rise + 1.05, 27.4, 27.75, false);
    box(g, k.brownShingle, 33, 53, i * rise - 1.6, i * rise + 1.05, -27.7, -27.2, false);
  }
  // Roof lights
  for (let x = -56; x < 70; x += 18) for (const z of [-12.4, 12.4]) {
    put(g, new THREE.CylinderGeometry(0.07, 0.11, 6, 6), M.aluminum, x, top + 3, z);
    put(g, new THREE.BoxGeometry(2.2, 0.12, 0.35), M.aluminum, x, top + 6, z);
  }
  // Glass stair and elevator towers
  for (const [x, z] of [[51.4, 24], [-65.6, 24]]) {
    box(g, k.trim, x - 4.4, x + 4.4, -deep, top + 3.6, z - 3.6, z + 3.75);
    box(g, M.darkGlass, x - 3.7, x + 3.7, 0.6, top + 3, z - 3, z + 3.85, false);
    for (let y = rise; y < top + 3; y += rise) box(g, M.aluminum, x - 3.75, x + 3.75, y - 0.12, y + 0.12, z + 3.8, z + 3.92, false);
    for (const o of [-1.8, 0, 1.8]) box(g, M.aluminum, x + o - 0.06, x + o + 0.06, 0.6, top + 3, z + 3.8, z + 3.92, false);
    box(g, k.trim, x - 4.8, x + 4.8, top + 3.6, top + 3.95, z - 4, z + 4.6);
  }
  parent.add(g);
}
