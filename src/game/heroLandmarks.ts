import * as THREE from 'three';
import { REVERE_CITY, BuildingData } from '../data/revereCity';
import { getFootprintElevationRange, getTerrainHeight } from '../data/elevation';
import { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';
import {
  SpatialChunkManager,
  batchStaticGroupByMaterial,
  buildChunkedInstancedMesh,
  InstancedPlacement,
} from './spatialChunks';

/**
 * Hero Revere landmarks (all procedural, low-poly, merged per spatial chunk):
 * - Wonderland MBTA tied-arch glass pedestrian bridge over Ocean Ave (exact OSM footbridge way 564190629)
 * - Harry Della Russo Stadium grandstand, press box, scoreboard, visitor bleachers & floodlight towers
 * - Immaculate Conception Church (133 Beach St) & St. Anthony of Padua Church (250 Revere St)
 * - Bianchi's Pizza / Renzo's (381 Revere Beach Blvd) with rooftop neon sign
 * - Revere Beach Blvd waterfront condo towers (balconies, glass rails, crowns) + DRYFT sign
 * - Northgate Shopping Center colonnade facades + Squire Rd tenant pylon
 * - Revere Public Library (1903 Carnegie) & Revere Fire Department Headquarters (400 Broadway)
 * - Massachusetts State Police A-5 Barracks (Revere Beach Blvd)
 * - Kelly's Roast Beef (Original 1951 Revere Beach stand)
 * - Revere Police Department Headquarters (Revere Beach Pkwy)
 * - Historic Revere U.S. Post Office (Broadway)
 * - William G. Reinstein Bandstand (Revere Beach seawall promenade at Shirley Ave)
 */

export type HeroTimeOfDay = 'day' | 'golden' | 'night';

export interface HeroLandmarksController {
  setTimeOfDay: (time: HeroTimeOfDay) => void;
  getWalkSurfaceY: (x: number, z: number, currentY?: number) => number | null;
  constrainWalkPosition: (x: number, z: number, y: number) => { x: number; z: number } | null;
}

// ---------------------------------------------------------------------------
// Footprints replaced by bespoke hero geometry (matched by OSM oriented-box center)
// ---------------------------------------------------------------------------
type HeroKey =
  | 'immaculate'
  | 'stanthony'
  | 'bianchis'
  | 'dellarusso'
  | 'library'
  | 'firehq'
  | 'statepolice'
  | 'kellys'
  | 'policehq'
  | 'postoffice';

const HERO_FOOTPRINTS: { key: HeroKey; cx: number; cz: number }[] = [
  { key: 'immaculate', cx: -1190.8, cz: 1356.1 }, // 133 Beach Street
  { key: 'stanthony', cx: -493.3, cz: 150.0 }, // 250 Revere Street
  { key: 'bianchis', cx: 860.7, cz: -326.1 }, // 381 Revere Beach Blvd
  { key: 'dellarusso', cx: -1686.9, cz: 941.8 }, // Della Russo home grandstand
  { key: 'library', cx: -1143.8, cz: 1280.5 }, // 179 Beach St
  { key: 'firehq', cx: -1416.3, cz: 1005.7 }, // 400 Broadway
  { key: 'statepolice', cx: 472.5, cz: 580.7 }, // Mass. State Police Troop A-5 Revere
  { key: 'kellys', cx: 925.8, cz: -445.2 }, // Kelly's Roast Beef (Original 1951)
  { key: 'policehq', cx: -371.8, cz: 1982.8 }, // Revere Police Department HQ
  { key: 'postoffice', cx: -1517.1, cz: 1209.7 }, // Historic Revere Post Office
];

function getHeroKey(b: BuildingData): HeroKey | null {
  if (!b.ob) return null;
  for (const h of HERO_FOOTPRINTS) {
    if (Math.abs(b.ob[0] - h.cx) < 1.2 && Math.abs(b.ob[1] - h.cz) < 1.2) return h.key;
  }
  return null;
}

/** True when the generic OSM extrusion should be skipped (collision is still registered!). */
export function isHeroLandmarkFootprint(b: BuildingData): boolean {
  return getHeroKey(b) !== null;
}

/**
 * True for open-air pedestrian plaza canopies (e.g. the Dryft / Wonderland Plaza canopy at
 * [356.4, 672.0]) whose OSM footprint should NOT be extruded as a solid wall or collider.
 */
export function isWalkablePlazaCanopyFootprint(b: BuildingData): boolean {
  if (!b.ob) return false;
  return b.h <= 4.5 && Math.abs(b.ob[0] - 356.4) < 3.0 && Math.abs(b.ob[1] - 672.0) < 3.0;
}

// Overlay-only towers (keep generic facade, add balconies / crowns)
const CONDO_TOWER_CENTERS: [number, number][] = [
  [440.3, 414.9],
  [407.6, 504.8],
  [476.2, 329.5],
  [263.8, 586.1],
  [523.6, 230.4], // The Eliot on Ocean
  [369.8, 607.0], // Dryft tower
];
const NORTHGATE_PLAZA_CENTERS: [number, number][] = [
  [-1142.8, -904.4],
  [-1169.4, -836.4],
];
const NORTHGATE_LOT_TARGET: [number, number] = [-1206, -801];

// Harry Della Russo Stadium field frame (matches parksAndCourts DELLA_RUSSO_STADIUM)
const STADIUM = { x: -1676.0, z: 896.0, angle: (20.2 * Math.PI) / 180 };

// Wonderland footbridge (OSM way 564190629) endpoints
const WONDERLAND_BRIDGE_A: [number, number] = [385.2, 673.7];
const WONDERLAND_BRIDGE_B: [number, number] = [432.3, 686.8];

// ---------------------------------------------------------------------------
// Procedural canvas textures (cached, zero network)
// ---------------------------------------------------------------------------
const texCache = new Map<string, THREE.CanvasTexture>();

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function finishTex(c: HTMLCanvasElement, repeat: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  return tex;
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (n & 255) + amt));
  return `rgb(${r},${g},${b})`;
}

/** Running-bond brick tile representing 2.4m x 2.4m of wall. */
function brickTexture(base: string, mortar: string): THREE.CanvasTexture {
  const key = `brick|${base}|${mortar}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const [c, g] = makeCanvas(256, 256);
  g.fillStyle = mortar;
  g.fillRect(0, 0, 256, 256);
  const rnd = seeded(base.length * 977 + parseInt(base.slice(1), 16));
  const rowH = 8;
  const brickW = 21;
  for (let row = 0; row < 256 / rowH; row++) {
    const off = row % 2 === 0 ? 0 : brickW / 2;
    for (let x = -brickW; x < 256 + brickW; x += brickW) {
      g.fillStyle = shade(base, Math.floor((rnd() - 0.5) * 38));
      g.fillRect(x + off + 1, row * rowH + 1, brickW - 2, rowH - 2);
    }
  }
  const tex = finishTex(c, true);
  texCache.set(key, tex);
  return tex;
}

/** Dressed limestone / granite ashlar blocks (2.4m tile). */
function stoneTexture(base: string): THREE.CanvasTexture {
  const key = `stone|${base}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const [c, g] = makeCanvas(256, 256);
  g.fillStyle = shade(base, -40);
  g.fillRect(0, 0, 256, 256);
  const rnd = seeded(7331 + parseInt(base.slice(1), 16));
  const rows = 8;
  const rh = 256 / rows;
  for (let r = 0; r < rows; r++) {
    const bw = 64;
    const off = r % 2 === 0 ? 0 : 32;
    for (let x = -bw; x < 256 + bw; x += bw) {
      g.fillStyle = shade(base, Math.floor((rnd() - 0.5) * 22));
      g.fillRect(x + off + 1.5, r * rh + 1.5, bw - 3, rh - 3);
    }
  }
  const tex = finishTex(c, true);
  texCache.set(key, tex);
  return tex;
}

/** Slate / asphalt shingle roof courses (2.4m tile). */
function slateTexture(base: string): THREE.CanvasTexture {
  const key = `slate|${base}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const [c, g] = makeCanvas(256, 256);
  g.fillStyle = shade(base, -30);
  g.fillRect(0, 0, 256, 256);
  const rnd = seeded(4242 + parseInt(base.slice(1), 16));
  const rows = 12;
  const rh = 256 / rows;
  for (let r = 0; r < rows; r++) {
    const sw = 20;
    const off = r % 2 === 0 ? 0 : sw / 2;
    for (let x = -sw; x < 256 + sw; x += sw) {
      g.fillStyle = shade(base, Math.floor((rnd() - 0.5) * 26));
      g.fillRect(x + off + 1, r * rh, sw - 2, rh - 2);
    }
  }
  const tex = finishTex(c, true);
  texCache.set(key, tex);
  return tex;
}

/** Jewel-toned leaded stained glass (used as color + emissive map). */
function stainedGlassTexture(): THREE.CanvasTexture {
  const hit = texCache.get('stained');
  if (hit) return hit;
  const [c, g] = makeCanvas(128, 256);
  const palette = ['#1d4ed8', '#b91c1c', '#f59e0b', '#047857', '#7c3aed', '#0ea5e9', '#dc2626'];
  const rnd = seeded(99);
  for (let y = 0; y < 256; y += 16) {
    for (let x = 0; x < 128; x += 16) {
      g.fillStyle = palette[Math.floor(rnd() * palette.length)];
      g.fillRect(x, y, 16, 16);
    }
  }
  g.strokeStyle = '#141414';
  g.lineWidth = 2.5;
  for (let y = 0; y <= 256; y += 16) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(128, y);
    g.stroke();
  }
  for (let x = 0; x <= 128; x += 16) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, 256);
    g.stroke();
  }
  const tex = finishTex(c, false);
  texCache.set('stained', tex);
  return tex;
}

interface SignOpts {
  w?: number;
  h?: number;
  bg?: string | null;
  fg: string;
  font: string;
  border?: string;
  borderW?: number;
  glow?: string;
  sub?: string;
  subFont?: string;
  subColor?: string;
}

/** Generic sign face (carved stone plaques, neon, transit panels). */
function signTexture(text: string, o: SignOpts): THREE.CanvasTexture {
  const key = `sign|${text}|${JSON.stringify(o)}`;
  const hit = texCache.get(key);
  if (hit) return hit;
  const rawW = o.w ?? 512;
  const rawH = o.h ?? 192;
  const scale = rawW > 512 ? 512 / rawW : 1;
  const w = Math.max(128, Math.round(rawW * scale));
  const h = Math.max(48, Math.round(rawH * scale));
  const [c, g] = makeCanvas(w, h);
  g.scale(scale, scale);
  if (o.bg) {
    g.fillStyle = o.bg;
    g.fillRect(0, 0, rawW, rawH);
  }
  if (o.border) {
    const bw = o.borderW ?? 10;
    g.strokeStyle = o.border;
    g.lineWidth = bw;
    g.strokeRect(bw / 2, bw / 2, rawW - bw, rawH - bw);
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  if (o.glow) {
    g.shadowColor = o.glow;
    g.shadowBlur = 22;
  }
  g.fillStyle = o.fg;
  g.font = o.font;
  const mainY = o.sub ? rawH * 0.4 : rawH * 0.53;
  g.fillText(text, rawW / 2, mainY, rawW * 0.92);
  if (o.sub) {
    g.font = o.subFont ?? o.font;
    g.fillStyle = o.subColor ?? o.fg;
    g.fillText(o.sub, rawW / 2, rawH * 0.78, rawW * 0.9);
  }
  const tex = finishTex(c, false);
  texCache.set(key, tex);
  return tex;
}

function scoreboardTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(512, 210);
  g.scale(0.5, 0.5);
  g.fillStyle = '#0b1220';
  g.fillRect(0, 0, 1024, 420);
  g.fillStyle = '#b91c1c';
  g.fillRect(0, 0, 1024, 92);
  g.fillStyle = '#ffffff';
  g.font = 'bold 64px Arial Black, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('REVERE PATRIOTS', 512, 48);
  g.font = 'bold 44px Arial, sans-serif';
  g.fillStyle = '#e2e8f0';
  g.fillText('HOME', 230, 140);
  g.fillText('GUEST', 794, 140);
  g.fillText('QTR', 512, 140);
  g.shadowColor = '#ffb020';
  g.shadowBlur = 18;
  g.fillStyle = '#ffb020';
  g.font = 'bold 150px Courier New, monospace';
  g.fillText('21', 230, 262);
  g.fillText('14', 794, 262);
  g.font = 'bold 110px Courier New, monospace';
  g.fillText('4', 512, 255);
  g.shadowBlur = 0;
  g.fillStyle = '#1e3a8a';
  g.fillRect(0, 352, 1024, 68);
  g.fillStyle = '#ffffff';
  g.font = 'bold 40px Arial, sans-serif';
  g.fillText('HARRY DELLA RUSSO STADIUM', 512, 387);
  return finishTex(c, false);
}

function northgatePylonTexture(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(256, 640);
  g.fillStyle = '#f8fafc';
  g.fillRect(0, 0, 256, 640);
  g.fillStyle = '#166534';
  g.fillRect(0, 0, 256, 120);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 40px Georgia, serif';
  g.fillText('NORTHGATE', 128, 48);
  g.font = 'bold 20px Georgia, serif';
  g.fillText('SHOPPING CENTER', 128, 90);
  const tenants: [string, string, string][] = [
    ['MARKET BASKET', '#c8102e', '#ffffff'],
    ['BURLINGTON', '#111827', '#ffffff'],
    ['CVS pharmacy', '#cc0000', '#ffffff'],
    ['BANK OF AMERICA', '#012169', '#ffffff'],
    ['PRICE RITE', '#d61f26', '#fff7d6'],
    ['TACO BELL', '#702082', '#ffffff'],
  ];
  const panelH = (640 - 130) / tenants.length;
  tenants.forEach(([label, fg, bg], i) => {
    const y = 126 + i * panelH;
    g.fillStyle = '#cbd5e1';
    g.fillRect(0, y, 256, 4);
    g.fillStyle = bg;
    g.fillRect(8, y + 8, 240, panelH - 12);
    g.fillStyle = fg;
    g.font = 'bold 28px Arial, sans-serif';
    g.fillText(label, 128, y + panelH * 0.52, 228);
  });
  return finishTex(c, false);
}

function flagTexture(): THREE.CanvasTexture {
  const hit = texCache.get('usflag');
  if (hit) return hit;
  const [c, g] = makeCanvas(190, 100);
  for (let i = 0; i < 13; i++) {
    g.fillStyle = i % 2 === 0 ? '#b22234' : '#ffffff';
    g.fillRect(0, (i * 100) / 13, 190, 100 / 13 + 0.5);
  }
  g.fillStyle = '#3c3b6e';
  g.fillRect(0, 0, 76, 54);
  g.fillStyle = '#ffffff';
  for (let r = 0; r < 5; r++) {
    for (let k = 0; k < 6; k++) {
      g.beginPath();
      g.arc(6 + k * 12.5 + (r % 2) * 6, 6 + r * 10.5, 1.8, 0, Math.PI * 2);
      g.fill();
    }
  }
  const tex = finishTex(c, false);
  texCache.set('usflag', tex);
  return tex;
}

function glowTexture(): THREE.CanvasTexture {
  const hit = texCache.get('glow');
  if (hit) return hit;
  const [c, g] = makeCanvas(128, 128);
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,250,235,1)');
  grad.addColorStop(0.25, 'rgba(255,236,190,0.55)');
  grad.addColorStop(1, 'rgba(255,220,160,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  texCache.set('glow', tex);
  return tex;
}

function stripedAwningTexture(a: string, b: string): THREE.CanvasTexture {
  const [c, g] = makeCanvas(256, 64);
  for (let i = 0; i < 16; i++) {
    g.fillStyle = i % 2 === 0 ? a : b;
    g.fillRect(i * 16, 0, 16, 64);
  }
  return finishTex(c, true);
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------
/** Box with UVs scaled to world size so tiled textures keep a constant texel density. */
function tiledBox(w: number, h: number, d: number, tile = 2.4): THREE.BoxGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const dims: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, (uv.getX(k) * dims[f][0]) / tile, (uv.getY(k) * dims[f][1]) / tile);
    }
  }
  return g;
}

function scaleUV(g: THREE.BufferGeometry, s: number): void {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * s, uv.getY(i) * s);
}

/** Triangular gable prism (base width w, ridge height h) running along local Z. */
function gablePrism(w: number, h: number, len: number, tile = 2.4): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-w / 2, 0);
  shape.lineTo(w / 2, 0);
  shape.lineTo(0, h);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: len, bevelEnabled: false });
  g.translate(0, 0, -len / 2);
  scaleUV(g, 1 / tile);
  return g;
}

/** Four-sided hipped / pyramidal roof cap fitted to a w x d rectangle. */
function pyramidRoof(w: number, h: number, d: number): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(1, h, 4, 1);
  g.rotateY(Math.PI / 4);
  g.scale(w / Math.SQRT2, 1, d / Math.SQRT2);
  g.translate(0, h / 2, 0);
  scaleUV(g, Math.max(w, d) / 2.4);
  return g;
}

function put(
  parent: THREE.Object3D,
  geom: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  ry = 0,
  cast = false
): THREE.Mesh {
  const m = new THREE.Mesh(geom, mat);
  m.position.set(x, y, z);
  m.rotation.y = ry;
  m.castShadow = cast;
  m.receiveShadow = cast;
  parent.add(m);
  return m;
}

/** Arched opening: rectangle + semicircular head (disc centered on rectangle top). */
function archOpening(
  parent: THREE.Object3D,
  mat: THREE.Material,
  x: number,
  yBottom: number,
  z: number,
  w: number,
  h: number,
  depth = 0.18,
  ry = 0
): void {
  const holder = new THREE.Group();
  holder.position.set(x, 0, z);
  holder.rotation.y = ry;
  const rectH = Math.max(0.2, h - w / 2);
  put(holder, new THREE.BoxGeometry(w, rectH, depth), mat, 0, yBottom + rectH / 2, 0);
  const disc = new THREE.CylinderGeometry(w / 2, w / 2, depth, 14);
  disc.rotateX(Math.PI / 2);
  put(holder, disc, mat, 0, yBottom + rectH, 0);
  parent.add(holder);
}

interface Frame {
  cx: number;
  cz: number;
  baseY: number;
  minY: number;
  rotY: number;
  width: number; // along local X
  depth: number; // along local Z (front = +Z)
  h: number;
}

/** Oriented local frame whose +Z points at the building's real street-facing side. */
function frameFor(b: BuildingData, prefer?: [number, number]): Frame {
  const [cx, cz, ux, uz, hl, hw] = b.ob!;
  let fx = ux;
  let fz = uz;
  if (prefer) {
    fx = prefer[0];
    fz = prefer[1];
  } else if (b.f !== undefined) {
    fx = Math.sin(b.f);
    fz = -Math.cos(b.f);
  }
  const px = -uz;
  const pz = ux;
  const du = fx * ux + fz * uz;
  const dp = fx * px + fz * pz;
  let Fx: number;
  let Fz: number;
  let depth: number;
  let width: number;
  if (Math.abs(du) >= Math.abs(dp)) {
    const s = du >= 0 ? 1 : -1;
    Fx = ux * s;
    Fz = uz * s;
    depth = hl * 2;
    width = hw * 2;
  } else {
    const s = dp >= 0 ? 1 : -1;
    Fx = px * s;
    Fz = pz * s;
    depth = hw * 2;
    width = hl * 2;
  }
  const elev = getFootprintElevationRange(b.p);
  const baseY = elev.avgY + (elev.maxY - elev.avgY) * 0.45;
  return { cx, cz, baseY, minY: elev.minY, rotY: Math.atan2(Fx, Fz), width, depth, h: b.h };
}

function frameGroup(fr: Frame): THREE.Group {
  const g = new THREE.Group();
  g.position.set(fr.cx, fr.baseY, fr.cz);
  g.rotation.y = fr.rotY;
  const skirtH = Math.max(1.2, fr.baseY - fr.minY + 2.0);
  const plinth = new THREE.Mesh(
    new THREE.BoxGeometry(fr.width + 0.14, skirtH, fr.depth + 0.14),
    new THREE.MeshStandardMaterial({ color: 0x7b7a75, roughness: 0.94, metalness: 0.04 })
  );
  plinth.position.y = -skirtH * 0.5 + 0.06;
  g.add(plinth);
  return g;
}

/** Local (lx, lz) in a frame rotated by rotY -> world XZ. */
function toWorld(cx: number, cz: number, rotY: number, lx: number, lz: number): [number, number] {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return [cx + lx * c + lz * s, cz - lx * s + lz * c];
}

function addBoxCollider(
  collider: SpatialColliderGrid,
  cx: number,
  cz: number,
  rotY: number,
  w: number,
  d: number,
  addr: string
): void {
  const hw = w / 2;
  const hd = d / 2;
  const corners: [number, number][] = [
    [-hw, -hd],
    [hw, -hd],
    [hw, hd],
    [-hw, hd],
  ];
  const pts = corners.map(([lx, lz]) => toWorld(cx, cz, rotY, lx, lz));
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const [x, z] of pts) {
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minZ = Math.min(minZ, z);
    maxZ = Math.max(maxZ, z);
  }
  collider.add({ minX, maxX, minZ, maxZ, pts, addr });
}

/** Free depth (m) in front of a frame's façade before reaching the curb line. */
function frontClearance(fr: Frame, roadGrid: RoadClearanceGrid): number {
  for (let d = 0.5; d <= 8; d += 0.5) {
    const [x, z] = toWorld(fr.cx, fr.cz, fr.rotY, 0, fr.depth / 2 + d);
    if (roadGrid.minCurbClearance(x, z) < 1.4) return d - 0.5;
  }
  return 8;
}

// ---------------------------------------------------------------------------
// Shared materials
// ---------------------------------------------------------------------------
interface HeroMats {
  brickRed: THREE.MeshStandardMaterial;
  brickBuff: THREE.MeshStandardMaterial;
  brickFire: THREE.MeshStandardMaterial;
  limestone: THREE.MeshStandardMaterial;
  granite: THREE.MeshStandardMaterial;
  slate: THREE.MeshStandardMaterial;
  terracotta: THREE.MeshStandardMaterial;
  copper: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  wood: THREE.MeshStandardMaterial;
  darkGlass: THREE.MeshStandardMaterial;
  railGlass: THREE.MeshStandardMaterial;
  steelWhite: THREE.MeshStandardMaterial;
  steelDark: THREE.MeshStandardMaterial;
  aluminum: THREE.MeshStandardMaterial;
  concrete: THREE.MeshStandardMaterial;
  stucco: THREE.MeshStandardMaterial;
  stained: THREE.MeshStandardMaterial;
  warmWindow: THREE.MeshStandardMaterial;
  mbtaBlue: THREE.MeshStandardMaterial;
  red: THREE.MeshStandardMaterial;
  navy: THREE.MeshStandardMaterial;
  green: THREE.MeshStandardMaterial;
  white: THREE.MeshStandardMaterial;
  glow: THREE.MeshBasicMaterial;
}

function texturedMat(
  map: THREE.Texture,
  roughness: number,
  extra: THREE.MeshStandardMaterialParameters = {}
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map, roughness, ...extra });
}

function createMats(): HeroMats {
  const stainedTex = stainedGlassTexture();
  return {
    brickRed: texturedMat(brickTexture('#8a3b2b', '#cbbba8'), 0.86),
    brickBuff: texturedMat(brickTexture('#c39a62', '#e9dfca'), 0.84),
    brickFire: texturedMat(brickTexture('#7c2d22', '#d2c3b0'), 0.86),
    limestone: texturedMat(stoneTexture('#e2dac8'), 0.78),
    granite: texturedMat(stoneTexture('#9a9a98'), 0.72),
    slate: texturedMat(slateTexture('#3d434c'), 0.7),
    terracotta: texturedMat(slateTexture('#a4492f'), 0.74),
    copper: new THREE.MeshStandardMaterial({ color: 0x4f8f7f, roughness: 0.5, metalness: 0.5 }),
    gold: new THREE.MeshStandardMaterial({ color: 0xd4af37, roughness: 0.3, metalness: 0.85 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x3e2716, roughness: 0.62 }),
    darkGlass: new THREE.MeshStandardMaterial({
      color: 0x1d2b3a,
      roughness: 0.08,
      metalness: 0.65,
      envMapIntensity: 1.3,
    }),
    railGlass: new THREE.MeshStandardMaterial({
      color: 0xa9d3e3,
      roughness: 0.05,
      metalness: 0.3,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
    steelWhite: new THREE.MeshStandardMaterial({ color: 0xe9edf2, roughness: 0.38, metalness: 0.6 }),
    steelDark: new THREE.MeshStandardMaterial({ color: 0x313945, roughness: 0.45, metalness: 0.7 }),
    aluminum: new THREE.MeshStandardMaterial({ color: 0xb9c1ca, roughness: 0.4, metalness: 0.75 }),
    concrete: new THREE.MeshStandardMaterial({ color: 0xb6b1a6, roughness: 0.92 }),
    stucco: new THREE.MeshStandardMaterial({ color: 0xf1e8d6, roughness: 0.85 }),
    stained: new THREE.MeshStandardMaterial({
      map: stainedTex,
      emissiveMap: stainedTex,
      emissive: 0xffffff,
      emissiveIntensity: 0.15,
      roughness: 0.2,
      metalness: 0.1,
    }),
    warmWindow: new THREE.MeshStandardMaterial({
      color: 0x27313c,
      roughness: 0.12,
      metalness: 0.5,
      emissive: 0xffc677,
      emissiveIntensity: 0.05,
    }),
    mbtaBlue: new THREE.MeshStandardMaterial({ color: 0x003da5, roughness: 0.42 }),
    red: new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.45 }),
    navy: new THREE.MeshStandardMaterial({ color: 0x1e3a8a, roughness: 0.45 }),
    green: new THREE.MeshStandardMaterial({ color: 0x166534, roughness: 0.5 }),
    white: new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.55 }),
    glow: new THREE.MeshBasicMaterial({
      map: glowTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      side: THREE.DoubleSide,
    }),
  };
}

/** Illuminated sign face material whose brightness follows time of day. */
function neonMat(tex: THREE.Texture, list: THREE.MeshBasicMaterial[]): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  list.push(m);
  return m;
}

// ---------------------------------------------------------------------------
// Churches
// ---------------------------------------------------------------------------
interface ChurchOpts {
  name: string;
  wall: THREE.Material;
  spire: THREE.Material;
  roof: THREE.Material;
  campanile: boolean;
  towerSide: 1 | -1;
}

function buildChurch(
  parent: THREE.Group,
  fr: Frame,
  o: ChurchOpts,
  M: HeroMats,
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): void {
  const g = frameGroup(fr);
  const W = fr.width;
  const D = fr.depth;
  const naveW = Math.min(19, W * 0.5);
  const naveD = D * 0.94;
  const wallH = Math.max(11, Math.min(14.5, fr.h + 1.5));
  const frontZ = D / 2 - 0.3;
  const naveCz = frontZ - naveD / 2;

  // Granite plinth + nave
  put(g, tiledBox(naveW + 0.4, 0.9, naveD + 0.4), M.granite, 0, 0.45, naveCz, 0, true);
  put(g, tiledBox(naveW, wallH, naveD), o.wall, 0, wallH / 2 + 0.6, naveCz, 0, true);
  const ridgeH = naveW * 0.42;
  put(g, gablePrism(naveW + 1.2, ridgeH, naveD + 0.6), o.roof, 0, wallH + 0.6, naveCz, 0, true);
  // Front gable parapet (masonry) + stone coping band + cornice
  put(g, gablePrism(naveW + 0.3, ridgeH + 0.8, 0.9), o.wall, 0, wallH + 0.6, frontZ - 0.15);
  put(g, tiledBox(naveW + 0.7, 0.55, naveD + 0.7), M.limestone, 0, wallH + 0.55, naveCz);
  put(g, tiledBox(naveW + 0.5, 0.45, naveD + 0.5), M.limestone, 0, 1.25, naveCz);

  // Side aisles with lean-to slate roofs + stained-glass windows
  const aisleW = Math.min(11, Math.max(0, ((W - naveW) / 2) * 0.86));
  const aisleH = wallH * 0.52;
  if (aisleW > 2.5) {
    for (const side of [-1, 1]) {
      const ax = side * (naveW / 2 + aisleW / 2);
      put(g, tiledBox(aisleW, aisleH, naveD * 0.86), o.wall, ax, aisleH / 2 + 0.6, naveCz - naveD * 0.05, 0, true);
      const lean = put(g, tiledBox(aisleW + 0.8, 0.35, naveD * 0.86 + 0.6), o.roof, ax, aisleH + 1.4, naveCz - naveD * 0.05);
      lean.rotation.z = side * -0.24;
      const winCount = Math.max(3, Math.floor((naveD * 0.8) / 5.2));
      for (let i = 0; i < winCount; i++) {
        const wz = naveCz - naveD * 0.42 + ((i + 0.5) * naveD * 0.8) / winCount;
        archOpening(g, M.stained, side * (naveW / 2 + aisleW + 0.02), 2.0, wz, 1.3, aisleH - 2.2, 0.2, Math.PI / 2);
        // Clerestory lancets above the aisle roof
        archOpening(g, M.stained, side * (naveW / 2 + 0.02), aisleH + 2.4, wz, 1.0, wallH - aisleH - 2.8, 0.2, Math.PI / 2);
      }
    }
  }

  // Rose window + stone ring
  const roseY = wallH * 0.74 + 0.6;
  const rose = new THREE.CylinderGeometry(2.4, 2.4, 0.25, 20);
  rose.rotateX(Math.PI / 2);
  put(g, rose, M.stained, 0, roseY, frontZ + 0.08);
  const ring = new THREE.TorusGeometry(2.55, 0.28, 6, 24);
  put(g, ring, M.limestone, 0, roseY, frontZ + 0.12);

  // Three arched portals with limestone surrounds
  const portals: [number, number, number][] = [
    [0, 2.8, 4.9],
    [-naveW * 0.3, 1.9, 3.7],
    [naveW * 0.3, 1.9, 3.7],
  ];
  for (const [px, pw, ph] of portals) {
    archOpening(g, M.limestone, px, 0.9, frontZ + 0.06, pw + 0.8, ph + 0.5, 0.22);
    archOpening(g, M.wood, px, 0.9, frontZ + 0.16, pw, ph, 0.2);
  }
  // Carved name plaque above the central portal
  const plaqueTex = signTexture(o.name.toUpperCase(), {
    w: 1024,
    h: 112,
    bg: '#ddd5c2',
    fg: '#4a3f30',
    font: 'bold 64px Georgia, "Times New Roman", serif',
  });
  put(g, new THREE.PlaneGeometry(Math.min(naveW * 0.82, 15), 1.05), new THREE.MeshStandardMaterial({ map: plaqueTex, roughness: 0.7 }), 0, 6.75, frontZ + 0.2);

  // Granite front steps (fit inside free sidewalk depth)
  const free = frontClearance(fr, roadGrid);
  const stepCount = Math.min(3, Math.floor(free / 0.55));
  for (let s = 0; s < stepCount; s++) {
    const sh = 0.9 * (1 - s / (stepCount + 1));
    put(g, tiledBox(naveW * 0.8, sh, 0.55), M.granite, 0, sh / 2, D / 2 + 0.28 + s * 0.55);
  }

  // Bell tower at the front corner
  const tW = o.campanile ? 6.0 : 6.6;
  const tH = wallH + (o.campanile ? 19 : 15);
  const tx = o.towerSide * (naveW / 2 + tW / 2 - 0.4);
  const tz = frontZ - tW / 2 + 1.0;
  put(g, tiledBox(tW, tH, tW), o.wall, tx, tH / 2 + 0.6, tz, 0, true);
  for (let y = 6; y < tH - 4; y += 6.5) {
    put(g, tiledBox(tW + 0.35, 0.4, tW + 0.35), M.limestone, tx, y + 0.6, tz);
  }
  // Belfry openings on all four faces
  const belfryY = tH - (o.campanile ? 6.2 : 5.4) + 0.6;
  for (let f = 0; f < 4; f++) {
    const ang = (f * Math.PI) / 2;
    const n = o.campanile ? 3 : 2;
    for (let k = 0; k < n; k++) {
      const off = (k - (n - 1) / 2) * (tW / (n + 0.6));
      const ox = Math.sin(ang) * (tW / 2 + 0.02) + Math.cos(ang) * off;
      const oz = Math.cos(ang) * (tW / 2 + 0.02) - Math.sin(ang) * off;
      archOpening(g, M.steelDark, tx + ox, belfryY, tz + oz, o.campanile ? 1.1 : 1.4, 3.6, 0.2, ang);
    }
  }
  // Clock face on the front of the tower
  const clock = new THREE.CylinderGeometry(1.25, 1.25, 0.18, 20);
  clock.rotateX(Math.PI / 2);
  put(g, clock, M.white, tx, belfryY - 2.6, tz + tW / 2 + 0.06);
  put(g, tiledBox(tW + 0.6, 0.6, tW + 0.6), M.limestone, tx, tH + 0.9, tz);
  if (o.campanile) {
    const cap = new THREE.ConeGeometry(tW * 0.78, 3.4, 4);
    cap.rotateY(Math.PI / 4);
    put(g, cap, o.spire, tx, tH + 2.9, tz, 0, true);
    put(g, new THREE.BoxGeometry(0.16, 2.0, 0.16), M.gold, tx, tH + 5.4, tz);
    put(g, new THREE.BoxGeometry(0.9, 0.16, 0.16), M.gold, tx, tH + 5.7, tz);
  } else {
    // Octagonal drum + tall spire + corner pinnacles
    put(g, new THREE.CylinderGeometry(tW * 0.42, tW * 0.46, 2.2, 8), M.limestone, tx, tH + 2.3, tz);
    put(g, new THREE.ConeGeometry(tW * 0.44, 14, 8), o.spire, tx, tH + 10.4, tz, 0, true);
    for (const [px, pz] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      put(g, new THREE.ConeGeometry(0.42, 2.6, 4), M.limestone, tx + px * (tW / 2 - 0.1), tH + 2.5, tz + pz * (tW / 2 - 0.1));
    }
    put(g, new THREE.BoxGeometry(0.18, 2.4, 0.18), M.gold, tx, tH + 18.4, tz);
    put(g, new THREE.BoxGeometry(1.1, 0.18, 0.18), M.gold, tx, tH + 18.8, tz);
  }
  // Rear apse (half cylinder) behind the altar
  const apseR = naveW * 0.36;
  const apse = new THREE.CylinderGeometry(apseR, apseR, wallH * 0.85, 12, 1, false, Math.PI / 2, Math.PI);
  put(g, apse, o.wall, 0, (wallH * 0.85) / 2 + 0.6, frontZ - naveD, 0, true);
  const apseRoof = new THREE.SphereGeometry(apseR, 12, 6, Math.PI, Math.PI, 0, Math.PI / 2);
  put(g, apseRoof, o.roof, 0, wallH * 0.85 + 0.6, frontZ - naveD);

  parent.add(g);
  // Tower already inside OSM footprint collider; add the apse if it pokes out
  const [ax, az] = toWorld(fr.cx, fr.cz, fr.rotY, 0, frontZ - naveD - apseR * 0.5);
  addBoxCollider(collider, ax, az, fr.rotY, apseR * 2, apseR, `${o.name} Church`);
}

// ---------------------------------------------------------------------------
// Bianchi's Pizza / Renzo's (381 Revere Beach Blvd)
// ---------------------------------------------------------------------------
function buildBianchis(
  parent: THREE.Group,
  fr: Frame,
  M: HeroMats,
  neonList: THREE.MeshBasicMaterial[],
  roadGrid: RoadClearanceGrid
): void {
  const g = frameGroup(fr);
  const W = fr.width;
  const D = fr.depth;
  const H = 4.8;
  put(g, tiledBox(W, H, D), M.stucco, 0, H / 2, 0, 0, true);
  put(g, tiledBox(W + 0.3, 0.4, D + 0.3), M.white, 0, H + 0.2, 0);
  // Italian tricolor parapet band on the boulevard side
  const tri = [M.green, M.white, M.red];
  for (let i = 0; i < 3; i++) {
    put(g, new THREE.BoxGeometry(W / 3, 0.55, 0.25), tri[i], -W / 3 + (i * W) / 3, H + 0.55, D / 2 + 0.05);
  }
  // Storefront glazing with warm interior + two walk-up order windows
  put(g, new THREE.BoxGeometry(W * 0.84, 2.5, 0.12), M.warmWindow, 0, 1.75, D / 2 + 0.04);
  for (const sx of [-W * 0.26, W * 0.26]) {
    put(g, new THREE.BoxGeometry(2.0, 0.12, 0.6), M.aluminum, sx, 1.05, D / 2 + 0.32);
  }
  put(g, new THREE.BoxGeometry(1.6, 2.4, 0.14), M.steelDark, 0, 1.2, D / 2 + 0.07);
  // Red/white striped awning (only if sidewalk depth allows)
  if (frontClearance(fr, roadGrid) > 1.4) {
    const aw = put(
      g,
      new THREE.BoxGeometry(W * 0.94, 0.1, 1.7),
      new THREE.MeshStandardMaterial({ map: stripedAwningTexture('#c8102e', '#ffffff'), roughness: 0.8 }),
      0,
      3.4,
      D / 2 + 0.8
    );
    aw.rotation.x = 0.32;
  }
  // Rooftop neon sign on twin steel posts
  const signW = Math.min(W * 0.96, 12.5);
  const signTex = signTexture("BIANCHI'S", {
    w: 1024,
    h: 256,
    bg: '#fffdf5',
    fg: '#d0101e',
    font: 'italic bold 150px "Brush Script MT", Georgia, serif',
    border: '#0f7a3a',
    borderW: 18,
    glow: '#ff3b3b',
    sub: 'PIZZA  ·  RENZO\'S',
    subFont: 'bold 56px Arial Black, Arial, sans-serif',
    subColor: '#0f7a3a',
  });
  const nm = neonMat(signTex, neonList);
  for (const px of [-signW * 0.35, signW * 0.35]) {
    put(g, new THREE.BoxGeometry(0.18, 1.6, 0.18), M.steelDark, px, H + 1.2, D / 2 - 1.2);
  }
  put(g, new THREE.BoxGeometry(signW, 2.7, 0.35), M.white, 0, H + 3.25, D / 2 - 1.2);
  put(g, new THREE.PlaneGeometry(signW - 0.2, 2.55), nm, 0, H + 3.25, D / 2 - 1.01);
  put(g, new THREE.PlaneGeometry(signW - 0.2, 2.55), nm, 0, H + 3.25, D / 2 - 1.39, Math.PI);
  // Side wall sign
  const sideTex = signTexture("RENZO'S", {
    w: 768,
    h: 160,
    bg: '#0f7a3a',
    fg: '#ffffff',
    font: 'italic bold 110px Georgia, serif',
    glow: '#ffffff',
  });
  put(g, new THREE.PlaneGeometry(Math.min(D * 0.5, 6.5), 1.35), neonMat(sideTex, neonList), W / 2 + 0.03, 3.3, D * 0.1, Math.PI / 2);
  parent.add(g);
}

// ---------------------------------------------------------------------------
// Revere Public Library (1903 Carnegie)
// ---------------------------------------------------------------------------
function buildLibrary(
  parent: THREE.Group,
  fr: Frame,
  M: HeroMats,
  lampGlow: THREE.MeshBasicMaterial,
  roadGrid: RoadClearanceGrid
): void {
  const g = frameGroup(fr);
  const W = fr.width;
  const D = fr.depth;
  const base = 1.3;
  const bodyH = 6.4;
  put(g, tiledBox(W, base, D), M.granite, 0, base / 2, 0, 0, true);
  put(g, tiledBox(W - 0.5, bodyH, D - 0.5), M.brickBuff, 0, base + bodyH / 2, 0, 0, true);
  put(g, tiledBox(W - 0.3, 0.9, D - 0.3), M.limestone, 0, base + bodyH - 0.45, 0);
  put(g, tiledBox(W + 0.4, 0.55, D + 0.4), M.limestone, 0, base + bodyH + 0.27, 0);
  const roofY = base + bodyH + 0.55;
  put(g, pyramidRoof(W + 0.2, 3.4, D + 0.2), M.slate, 0, roofY, 0, 0, true);
  // Copper lantern dome over the reading room
  put(g, new THREE.CylinderGeometry(1.7, 1.8, 1.6, 12), M.limestone, 0, roofY + 3.0, 0);
  put(g, new THREE.SphereGeometry(1.75, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), M.copper, 0, roofY + 3.8, 0, 0, true);
  // Tall arched windows (front & sides)
  for (const wx of [-W * 0.36, -W * 0.22, W * 0.22, W * 0.36]) {
    archOpening(g, M.warmWindow, wx, base + 1.0, D / 2 - 0.2, 1.25, 3.6, 0.12);
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      archOpening(g, M.warmWindow, side * (W / 2 - 0.2), base + 1.0, -D * 0.3 + i * D * 0.3, 1.25, 3.6, 0.12, Math.PI / 2);
    }
  }
  // Ionic portico, entablature with carved name & pediment
  const free = frontClearance(fr, roadGrid);
  const portDepth = Math.max(1.2, Math.min(3.0, free - 1.6));
  const portW = Math.min(W * 0.5, 9.4);
  put(g, tiledBox(portW + 0.6, base, portDepth), M.granite, 0, base / 2, D / 2 + portDepth / 2 - 0.25);
  const colH = bodyH - 0.6;
  for (let i = 0; i < 4; i++) {
    const cx = -portW * 0.4 + (i * portW * 0.8) / 3;
    put(g, new THREE.CylinderGeometry(0.3, 0.36, colH, 12), M.limestone, cx, base + colH / 2, D / 2 + portDepth - 0.75, 0, true);
    put(g, new THREE.BoxGeometry(0.95, 0.3, 0.95), M.limestone, cx, base + colH + 0.15, D / 2 + portDepth - 0.75);
  }
  put(g, tiledBox(portW + 0.8, 0.95, portDepth + 0.3), M.limestone, 0, base + colH + 0.75, D / 2 + portDepth / 2 - 0.4);
  put(g, gablePrism(portW + 1.0, 1.7, portDepth + 0.4), M.limestone, 0, base + colH + 1.22, D / 2 + portDepth / 2 - 0.4, 0, true);
  const libTex = signTexture('REVERE PUBLIC LIBRARY', {
    w: 1024,
    h: 96,
    bg: '#e4dcc9',
    fg: '#4b4234',
    font: 'bold 62px Georgia, "Times New Roman", serif',
  });
  put(g, new THREE.PlaneGeometry(portW + 0.4, 0.7), new THREE.MeshStandardMaterial({ map: libTex, roughness: 0.72 }), 0, base + colH + 0.75, D / 2 + portDepth - 0.24);
  archOpening(g, M.wood, 0, base, D / 2 + 0.02, 1.9, 3.3, 0.14);
  // Granite steps + twin bronze lanterns
  const steps = Math.max(0, Math.min(4, Math.floor((free - portDepth) / 0.42)));
  for (let s = 0; s < steps; s++) {
    const sh = base * (1 - (s + 1) / (steps + 1));
    put(g, tiledBox(portW * 0.8, sh, 0.42), M.granite, 0, sh / 2, D / 2 + portDepth - 0.25 + 0.21 + s * 0.42);
  }
  for (const lx of [-portW * 0.5 - 0.2, portW * 0.5 + 0.2]) {
    put(g, new THREE.CylinderGeometry(0.07, 0.1, 2.4, 8), M.steelDark, lx, base + 1.2, D / 2 + portDepth - 0.5);
    put(g, new THREE.SphereGeometry(0.28, 10, 8), lampGlow, lx, base + 2.55, D / 2 + portDepth - 0.5);
  }
  parent.add(g);
}

// ---------------------------------------------------------------------------
// Revere Fire Department Headquarters (400 Broadway)
// ---------------------------------------------------------------------------
function buildFireHQ(
  parent: THREE.Group,
  fr: Frame,
  M: HeroMats,
  beaconList: THREE.MeshBasicMaterial[],
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): void {
  const g = frameGroup(fr);
  const W = fr.width;
  const D = fr.depth;
  const H = Math.max(10.5, fr.h);
  put(g, tiledBox(W, H, D), M.brickFire, 0, H / 2, 0, 0, true);
  put(g, tiledBox(W + 0.12, 1.0, D + 0.12), M.limestone, 0, 0.5, 0);
  put(g, tiledBox(W + 0.2, 0.42, D + 0.2), M.limestone, 0, 4.75, 0);
  put(g, tiledBox(W + 0.7, 0.8, D + 0.7), M.limestone, 0, H + 0.1, 0, 0, true);
  // Central pediment parapet over the bays
  put(g, gablePrism(W * 0.36, 1.6, 0.6), M.limestone, 0, H + 0.5, D / 2);

  // Apparatus bays with bright red overhead doors
  const bays = W >= 24 ? 4 : 3;
  const bayW = Math.min(4.2, (W * 0.82) / bays - 0.8);
  const beacon = new THREE.MeshBasicMaterial({ color: 0xff2a2a, toneMapped: false });
  beaconList.push(beacon);
  for (let i = 0; i < bays; i++) {
    const bx = -((bays - 1) * (bayW + 0.9)) / 2 + i * (bayW + 0.9);
    put(g, new THREE.BoxGeometry(bayW, 4.0, 0.16), M.red, bx, 2.0, D / 2 + 0.08);
    put(g, new THREE.BoxGeometry(bayW * 0.86, 0.7, 0.2), M.darkGlass, bx, 2.9, D / 2 + 0.1);
    for (let r = 0; r < 4; r++) {
      put(g, new THREE.BoxGeometry(bayW * 0.98, 0.05, 0.2), M.white, bx, 0.6 + r * 0.85, D / 2 + 0.1);
    }
    put(g, new THREE.BoxGeometry(bayW + 0.6, 0.45, 0.3), M.limestone, bx, 4.3, D / 2 + 0.1);
    put(g, new THREE.BoxGeometry(0.28, 0.2, 0.2), beacon, bx, 4.68, D / 2 + 0.25);
  }
  // Upper-floor windows
  for (const wy of [6.7, 9.2]) {
    if (wy + 1.0 > H - 0.4) continue;
    for (let x = -W / 2 + 2; x <= W / 2 - 2; x += 3.0) {
      put(g, new THREE.BoxGeometry(1.25, 1.8, 0.12), M.warmWindow, x, wy, D / 2 + 0.04);
      put(g, new THREE.BoxGeometry(1.5, 0.18, 0.22), M.limestone, x, wy - 1.0, D / 2 + 0.08);
    }
  }
  const fdTex = signTexture('REVERE FIRE DEPARTMENT', {
    w: 1024,
    h: 96,
    bg: '#e3d9c4',
    fg: '#7a1d14',
    font: 'bold 62px Georgia, "Times New Roman", serif',
  });
  put(g, new THREE.PlaneGeometry(Math.min(W * 0.6, 19), 0.85), new THREE.MeshStandardMaterial({ map: fdTex, roughness: 0.7 }), 0, 5.35, D / 2 + 0.06);
  const hqTex = signTexture('HEADQUARTERS', {
    w: 512,
    h: 80,
    bg: '#e3d9c4',
    fg: '#7a1d14',
    font: 'bold 52px Georgia, serif',
  });
  put(g, new THREE.PlaneGeometry(4.2, 0.6), new THREE.MeshStandardMaterial({ map: hqTex, roughness: 0.7 }), 0, H + 0.95, D / 2 + 0.31);

  // Hose-drying tower at the rear corner
  const tx = W / 2 - 3.0;
  const tz = -D / 2 + 3.0;
  const tH = H + 9.5;
  put(g, tiledBox(5.0, tH, 5.0), M.brickFire, tx, tH / 2, tz, 0, true);
  for (let f = 0; f < 4; f++) {
    const ang = (f * Math.PI) / 2;
    archOpening(g, M.steelDark, tx + Math.sin(ang) * 2.52, tH - 4.2, tz + Math.cos(ang) * 2.52, 1.6, 2.8, 0.14, ang);
  }
  put(g, tiledBox(5.6, 0.5, 5.6), M.limestone, tx, tH + 0.25, tz);
  const cap = new THREE.ConeGeometry(4.0, 3.0, 4);
  cap.rotateY(Math.PI / 4);
  put(g, cap, M.slate, tx, tH + 2.0, tz, 0, true);

  // Flagpole with the Stars & Stripes at the front corner (if sidewalk allows)
  if (frontClearance(fr, roadGrid) > 1.6) {
    const fx = -W / 2 + 1.0;
    const fz = D / 2 + 1.1;
    put(g, new THREE.CylinderGeometry(0.06, 0.09, 12, 8), M.aluminum, fx, 6, fz);
    put(g, new THREE.SphereGeometry(0.14, 8, 6), M.gold, fx, 12.1, fz);
    put(
      g,
      new THREE.PlaneGeometry(2.6, 1.4),
      new THREE.MeshStandardMaterial({ map: flagTexture(), roughness: 0.8, side: THREE.DoubleSide }),
      fx + 1.35,
      11.1,
      fz
    );
    const [wx, wz] = toWorld(fr.cx, fr.cz, fr.rotY, fx, fz);
    addBoxCollider(collider, wx, wz, fr.rotY, 0.4, 0.4, 'Revere Fire Department HQ');
  }
  parent.add(g);
}

// ---------------------------------------------------------------------------
// Harry Della Russo Stadium hero upgrade
// ---------------------------------------------------------------------------
function buildDellaRussoStadium(
  parent: THREE.Group,
  M: HeroMats,
  lampGlow: THREE.MeshBasicMaterial,
  neonList: THREE.MeshBasicMaterial[],
  collider: SpatialColliderGrid
): void {
  const rotY = -STADIUM.angle; // local +X = field long axis (east), local +Z = south (home side)
  const g = new THREE.Group();
  g.position.set(STADIUM.x, getTerrainHeight(STADIUM.x, STADIUM.z), STADIUM.z);
  g.rotation.y = rotY;

  // Home grandstand occupying the OSM grandstand footprint (local center x 5.6, z 46.7)
  const gsX = 5.6;
  const gsLen = 92;
  const frontZ = 40.6;
  const rows = 11;
  put(g, tiledBox(gsLen, 1.2, 0.35), M.concrete, gsX, 0.6, frontZ);
  const seatMats = [M.red, M.navy];
  const sections = 6;
  const aisle = 1.3;
  const secLen = (gsLen - aisle * (sections - 1)) / sections;
  for (let r = 0; r < rows; r++) {
    const top = 1.15 + r * 0.5;
    const z = frontZ + 0.7 + r * 1.0;
    put(g, tiledBox(gsLen, top, 1.0), M.concrete, gsX, top / 2, z, 0, r % 3 === 0);
    for (let s = 0; s < sections; s++) {
      const sx = gsX - gsLen / 2 + secLen / 2 + s * (secLen + aisle);
      put(g, new THREE.BoxGeometry(secLen, 0.4, 0.42), seatMats[(s + (r > 6 ? 1 : 0)) % 2], sx, top + 0.2, z + 0.22);
    }
  }
  const backZ = frontZ + 0.7 + rows * 1.0 + 0.1;
  const backH = 1.15 + rows * 0.5 + 1.6;
  put(g, tiledBox(gsLen + 0.4, backH, 0.5), M.concrete, gsX, backH / 2, backZ, 0, true);
  // Aluminum guard rail along the front
  put(g, new THREE.BoxGeometry(gsLen, 0.06, 0.06), M.aluminum, gsX, 2.15, frontZ - 0.05);
  for (let x = -gsLen / 2; x <= gsLen / 2; x += 4) {
    put(g, new THREE.BoxGeometry(0.06, 1.0, 0.06), M.aluminum, gsX + x, 1.65, frontZ - 0.05);
  }
  // Press box perched over the top rows
  const pbY = backH;
  const pbZ = backZ - 2.1;
  for (const px of [-11, -4, 4, 11]) {
    put(g, new THREE.BoxGeometry(0.3, 1.2, 0.3), M.steelDark, gsX + px, pbY - 0.6, pbZ - 1.8);
  }
  put(g, tiledBox(26, 3.6, 4.4), M.white, gsX, pbY + 1.8, pbZ, 0, true);
  put(g, new THREE.BoxGeometry(25, 1.9, 0.1), M.darkGlass, gsX, pbY + 2.0, pbZ - 2.22);
  put(g, new THREE.BoxGeometry(28, 0.35, 5.4), M.steelDark, gsX, pbY + 3.78, pbZ);
  const pbTex = signTexture('HARRY DELLA RUSSO STADIUM', {
    w: 1024,
    h: 96,
    bg: '#1e3a8a',
    fg: '#ffffff',
    font: 'bold 60px Arial Black, Arial, sans-serif',
    border: '#b91c1c',
    borderW: 10,
  });
  put(g, new THREE.BoxGeometry(28, 1.3, 0.3), M.navy, gsX, pbY + 4.6, pbZ - 2.6);
  put(g, new THREE.PlaneGeometry(26.5, 1.15), neonMat(pbTex, neonList), gsX, pbY + 4.6, pbZ - 2.77, Math.PI);
  // "REVERE PATRIOTS" banner on the outside of the back wall (faces Park Ave)
  const patTex = signTexture('REVERE PATRIOTS', {
    w: 1024,
    h: 128,
    bg: '#b91c1c',
    fg: '#ffffff',
    font: 'bold 84px Arial Black, Arial, sans-serif',
    border: '#1e3a8a',
    borderW: 12,
  });
  put(g, new THREE.PlaneGeometry(24, 2.6), new THREE.MeshStandardMaterial({ map: patTex, roughness: 0.6 }), gsX, backH - 2.2, backZ + 0.27);

  // Visitor aluminum bleachers on the north sideline
  const vX = 25;
  const vLen = 30;
  for (let r = 0; r < 5; r++) {
    const hgt = 0.55 + r * 0.45;
    put(g, new THREE.BoxGeometry(vLen, hgt, 0.95), M.aluminum, vX, hgt / 2, -40.6 - r * 0.95, 0, r === 4);
  }
  {
    const [wx, wz] = toWorld(STADIUM.x, STADIUM.z, rotY, vX, -42.5);
    addBoxCollider(collider, wx, wz, rotY, vLen, 4.8, 'Harry Della Russo Stadium');
  }

  // Video scoreboard beyond the east end zone
  const sbX = 80;
  for (const pz of [-5.2, 5.2]) {
    put(g, new THREE.BoxGeometry(0.55, 7.2, 0.55), M.steelDark, sbX, 3.6, pz, 0, true);
  }
  put(g, new THREE.BoxGeometry(0.7, 6.8, 15.4), M.steelDark, sbX, 10.4, 0, 0, true);
  put(g, new THREE.PlaneGeometry(14.6, 6.0), neonMat(scoreboardTexture(), neonList), sbX - 0.37, 10.4, 0, -Math.PI / 2);
  {
    const [wx, wz] = toWorld(STADIUM.x, STADIUM.z, rotY, sbX, 0);
    addBoxCollider(collider, wx, wz, rotY, 1.2, 11.2, 'Harry Della Russo Stadium');
  }

  // Four floodlight towers aimed at midfield
  const towers: [number, number][] = [
    [-62, 41],
    [56, 41],
    [-55, -42],
    [55, -42],
  ];
  for (const [lx, lz] of towers) {
    const poleH = 26;
    put(g, new THREE.CylinderGeometry(0.32, 0.58, poleH, 8), M.aluminum, lx, poleH / 2, lz, 0, true);
    put(g, new THREE.CylinderGeometry(0.9, 1.0, 0.6, 8), M.concrete, lx, 0.3, lz);
    const head = new THREE.Group();
    head.position.set(lx, poleH + 1.2, lz);
    head.rotation.y = Math.atan2(-lx, -lz);
    head.rotation.x = 0; // keep upright; lamps tilt individually
    put(head, new THREE.BoxGeometry(7.2, 3.6, 0.35), M.steelDark, 0, 0, 0, 0, true);
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 5; c++) {
        const lamp = put(head, new THREE.BoxGeometry(1.05, 0.8, 0.4), lampGlow, -2.8 + c * 1.4, -1.15 + r * 1.15, 0.35);
        lamp.rotation.x = 0.35;
      }
    }
    put(head, new THREE.PlaneGeometry(16, 11), M.glow, 0, 0, 1.2);
    g.add(head);
    const [wx, wz] = toWorld(STADIUM.x, STADIUM.z, rotY, lx, lz);
    addBoxCollider(collider, wx, wz, rotY, 1.6, 1.6, 'Harry Della Russo Stadium');
  }

  // Entry gate arch on Park Ave side (west of grandstand)
  const gateTex = signTexture('HARRY DELLA RUSSO STADIUM', {
    w: 1024,
    h: 128,
    bg: '#1e3a8a',
    fg: '#ffffff',
    font: 'bold 70px Arial Black, Arial, sans-serif',
    sub: 'HOME OF THE REVERE PATRIOTS',
    subFont: 'bold 34px Arial, sans-serif',
    subColor: '#fca5a5',
  });
  const gx = gsX - gsLen / 2 - 6;
  const gz = 47;
  for (const off of [-3.6, 3.6]) {
    put(g, tiledBox(1.1, 5.4, 1.1), M.brickRed, gx + off, 2.7, gz, 0, true);
  }
  put(g, new THREE.BoxGeometry(8.6, 1.4, 0.5), M.navy, gx, 5.6, gz);
  put(g, new THREE.PlaneGeometry(8.2, 1.2), neonMat(gateTex, neonList), gx, 5.6, gz + 0.27);
  put(g, new THREE.PlaneGeometry(8.2, 1.2), neonMat(gateTex, neonList), gx, 5.6, gz - 0.27, Math.PI);
  for (const off of [-3.6, 3.6]) {
    const [wx, wz] = toWorld(STADIUM.x, STADIUM.z, rotY, gx + off, gz);
    addBoxCollider(collider, wx, wz, rotY, 1.2, 1.2, 'Harry Della Russo Stadium');
  }

  parent.add(g);
}

// ---------------------------------------------------------------------------
// Wonderland tied-arch glass pedestrian bridge over Ocean Ave (WALKABLE!)
// ---------------------------------------------------------------------------
interface WalkableBridgeSpec {
  midX: number;
  midZ: number;
  ux: number;
  uz: number;
  baseY: number;
  deckTopY: number;
  westFootX: number;
  westTopX: number;
  eastTopX: number;
  eastFootX: number;
  halfWidth: number;
  westGroundY: number;
  eastGroundY: number;
}

interface WalkableDeckZone {
  cx: number;
  cz: number;
  ux: number;
  uz: number;
  halfL: number;
  halfW: number;
  surfaceY: number;
  radius?: number;
}

function buildWonderlandBridge(
  parent: THREE.Group,
  M: HeroMats,
  lampGlow: THREE.MeshBasicMaterial,
  neonList: THREE.MeshBasicMaterial[],
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): WalkableBridgeSpec {
  const [ax, az] = WONDERLAND_BRIDGE_A;
  const [bx, bz] = WONDERLAND_BRIDGE_B;
  const dx = bx - ax;
  const dz = bz - az;
  const L = Math.hypot(dx, dz);
  const ux = dx / L;
  const uz = dz / L;
  const midX = (ax + bx) / 2;
  const midZ = (az + bz) / 2;
  const rotY = Math.atan2(-dz, dx); // local +X -> A→B

  // Push the portal landings outward until they clear the Ocean Ave curb
  const towerHalf = 2.9;
  const towerX: number[] = [];
  for (const s of [-1, 1]) {
    let off = L / 2 + towerHalf;
    for (let k = 0; k < 14; k++) {
      const wx = midX + ux * off * s;
      const wz = midZ + uz * off * s;
      if (roadGrid.minCurbClearance(wx, wz) >= towerHalf + 0.6) break;
      off += 1.0;
    }
    towerX.push(off * s);
  }
  const deckStart = towerX[0] + towerHalf;
  const deckEnd = towerX[1] - towerHalf;
  const deckLen = deckEnd - deckStart;
  const deckMid = (deckStart + deckEnd) / 2;

  const baseY = getTerrainHeight(midX, midZ);
  const g = new THREE.Group();
  g.position.set(midX, baseY, midZ);
  g.rotation.y = rotY;

  const deckY = 6.4;
  const deckTopLocalY = deckY + 0.35;
  const totalDeckLen = towerX[1] - towerX[0] + 5.2;
  const totalDeckMid = (towerX[0] + towerX[1]) * 0.5;

  // Continuous walkable deck slab spanning both portal landings & main arch
  put(g, new THREE.BoxGeometry(totalDeckLen, 0.7, 4.8), M.concrete, totalDeckMid, deckY, 0, 0, true);
  put(g, new THREE.BoxGeometry(totalDeckLen, 0.25, 5.2), M.steelWhite, totalDeckMid, deckY - 0.45, 0);

  // Glazed side walls with mullions along the main elevated span
  for (const side of [-1, 1]) {
    put(g, new THREE.BoxGeometry(deckLen, 2.7, 0.06), M.railGlass, deckMid, deckY + 1.7, side * 2.3);
    for (let x = deckStart; x <= deckEnd + 0.01; x += 2.4) {
      put(g, new THREE.BoxGeometry(0.1, 2.7, 0.12), M.steelWhite, x, deckY + 1.7, side * 2.3);
    }
  }
  // Barrel-vault glass canopy
  const vault = new THREE.CylinderGeometry(2.35, 2.35, deckLen, 16, 1, true, 0, Math.PI);
  vault.rotateZ(Math.PI / 2);
  put(g, vault, M.railGlass, deckMid, deckY + 3.05, 0);
  for (let x = deckStart; x <= deckEnd + 0.01; x += 3.6) {
    const rib = new THREE.TorusGeometry(2.38, 0.07, 4, 16, Math.PI);
    rib.rotateY(Math.PI / 2);
    put(g, rib, M.steelWhite, x, deckY + 3.05, 0);
  }
  // Warm LED strip along the vault crown
  put(g, new THREE.BoxGeometry(deckLen, 0.08, 0.3), lampGlow, deckMid, deckY + 5.3, 0);

  // Twin white tied steel arches + hangers
  const archRise = 9.5;
  for (const side of [-1, 1]) {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i <= 16; i++) {
      const t = i / 16;
      pts.push(new THREE.Vector3(deckStart + t * deckLen, deckY + 0.3 + archRise * Math.sin(Math.PI * t), side * 2.75));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    put(g, new THREE.TubeGeometry(curve, 40, 0.3, 8, false), M.steelWhite, 0, 0, 0, 0, true);
    for (let x = deckStart + 3; x < deckEnd - 2; x += 3) {
      const t = (x - deckStart) / deckLen;
      const top = deckY + 0.3 + archRise * Math.sin(Math.PI * t);
      const hgt = top - (deckY + 0.4);
      if (hgt < 0.8) continue;
      put(g, new THREE.CylinderGeometry(0.045, 0.045, hgt, 5), M.steelWhite, x, deckY + 0.4 + hgt / 2, side * 2.75);
    }
  }
  // Cross bracing between arch crowns
  for (const t of [0.3, 0.5, 0.7]) {
    const x = deckStart + t * deckLen;
    const top = deckY + 0.3 + archRise * Math.sin(Math.PI * t);
    put(g, new THREE.BoxGeometry(0.2, 0.2, 5.5), M.steelWhite, x, top, 0);
  }

  // MBTA panels on both fascia faces
  const wTex = signTexture('WONDERLAND', {
    w: 1024,
    h: 128,
    bg: '#003da5',
    fg: '#ffffff',
    font: 'bold 78px Helvetica, Arial, sans-serif',
    sub: 'MBTA BLUE LINE  ·  REVERE BEACH',
    subFont: 'bold 30px Helvetica, Arial, sans-serif',
  });
  const wMat = neonMat(wTex, neonList);
  put(g, new THREE.PlaneGeometry(13, 1.6), wMat, deckMid, deckY - 0.1, 2.62);
  put(g, new THREE.PlaneGeometry(13, 1.6), wMat, deckMid, deckY - 0.1, -2.62, Math.PI);

  // Open walk-through portal pavilions + offset glass elevator shafts at both landings
  for (const tx of towerX) {
    const tH = deckY + 5.2;
    // 4 slim corner steel columns framing the open 4.6m walk-through corridor
    for (const [cx, cz] of [
      [-2.65, -2.55],
      [2.65, -2.55],
      [2.65, 2.55],
      [-2.65, 2.55],
    ]) {
      put(g, new THREE.BoxGeometry(0.26, tH, 0.26), M.steelWhite, tx + cx, tH / 2, cz, 0, true);
    }
    // Side glass railings along the elevated landing deck (open on -X/+X walk-through ends!)
    for (const side of [-1, 1]) {
      put(g, new THREE.BoxGeometry(5.2, 1.25, 0.06), M.railGlass, tx, deckTopLocalY + 0.65, side * 2.35);
      put(g, new THREE.BoxGeometry(5.3, 0.08, 0.12), M.steelWhite, tx, deckTopLocalY + 1.28, side * 2.35);
    }
    // Portal canopy roof + MBTA Blue Line crown fascia
    put(g, new THREE.BoxGeometry(6.2, 0.38, 5.8), M.steelWhite, tx, tH + 0.2, 0, 0, true);
    put(g, new THREE.BoxGeometry(5.8, 0.56, 5.4), M.mbtaBlue, tx, tH - 0.36, 0);
    put(g, new THREE.BoxGeometry(4.2, 0.08, 0.32), lampGlow, tx, tH - 0.68, 0);

    // Side-mounted elevator shaft tucked NORTH of the walkway (lz = -3.85) so it never blocks walking!
    put(g, new THREE.BoxGeometry(2.5, tH - 0.2, 2.3), M.railGlass, tx, (tH - 0.2) / 2, -3.85);
    put(g, tiledBox(1.9, tH - 0.3, 1.8), M.concrete, tx, (tH - 0.3) / 2, -3.95, 0, true);
    put(g, new THREE.BoxGeometry(2.8, 0.3, 2.6), M.steelWhite, tx, tH, -3.85);
    const [ex, ez] = toWorld(midX, midZ, rotY, tx, -3.85);
    addBoxCollider(collider, ex, ez, rotY, 2.5, 2.3, 'Wonderland Bridge Elevator');
  }

  // Smooth, wide walkable pedestrian ramps at BOTH ends (West -> Dryft Plaza, East -> Revere Beach Blvd)
  const rampLen = 15.0;
  const westTopX = towerX[0] - 2.6;
  const westFootX = westTopX - rampLen;
  const eastTopX = towerX[1] + 2.6;
  const eastFootX = eastTopX + rampLen;

  const [wfx, wfz] = toWorld(midX, midZ, rotY, westFootX, 0);
  const [efx, efz] = toWorld(midX, midZ, rotY, eastFootX, 0);
  const westGroundY = getTerrainHeight(wfx, wfz) + 0.1;
  const eastGroundY = getTerrainHeight(efx, efz) + 0.1;

  const buildRamp = (footX: number, topX: number, footLocalY: number) => {
    const rise = deckTopLocalY - footLocalY;
    const run = Math.abs(topX - footX);
    const slant = Math.hypot(run, rise);
    const dir = topX > footX ? 1 : -1; // +1 for west ramp rising toward +X, -1 for east ramp
    const pitchZ = dir * Math.atan2(rise, run);
    const rx = (footX + topX) * 0.5;
    const ry = (footLocalY + deckTopLocalY) * 0.5;

    const rg = new THREE.Group();
    rg.position.set(rx, ry, 0);
    rg.rotation.z = pitchZ;

    // Walkable concrete ramp deck + steel side stringers
    put(rg, new THREE.BoxGeometry(slant + 0.4, 0.34, 4.3), M.concrete, 0, -0.17, 0, 0, true);
    for (const side of [-1, 1]) {
      put(rg, new THREE.BoxGeometry(slant + 0.4, 0.42, 0.18), M.steelWhite, 0, -0.14, side * 2.22);
      // Clear glass guardrail + white steel handrail
      put(rg, new THREE.BoxGeometry(slant, 1.12, 0.06), M.railGlass, 0, 0.58, side * 2.12);
      put(rg, new THREE.BoxGeometry(slant + 0.2, 0.09, 0.12), M.steelWhite, 0, 1.15, side * 2.12);
      // Warm low LED guidance strip along ramp edge
      put(rg, new THREE.BoxGeometry(slant - 0.6, 0.06, 0.06), lampGlow, 0, 0.18, side * 2.04);
    }
    // Subtle architectural non-slip tread ribs along ramp surface
    for (let s = -slant * 0.46; s <= slant * 0.46; s += 1.35) {
      put(rg, new THREE.BoxGeometry(0.14, 0.03, 3.9), M.steelWhite, s, 0.015, 0);
    }
    g.add(rg);

    // Clean vertical support columns under the ramp (tucked on outer edges, no walkway obstruction)
    for (const frac of [0.35, 0.7]) {
      const px = footX + (topX - footX) * frac;
      const py = footLocalY + rise * frac - 0.25;
      if (py < 0.7) continue;
      for (const side of [-1, 1]) {
        put(g, new THREE.CylinderGeometry(0.2, 0.24, py, 8), M.concrete, px, py * 0.5, side * 1.85, 0, true);
      }
    }
  };

  buildRamp(westFootX, westTopX, westGroundY - baseY);
  buildRamp(eastFootX, eastTopX, eastGroundY - baseY);

  // Illuminated pedestrian wayfinding arch signs at both ramp entries
  const entryTex = signTexture('WONDERLAND SKYBRIDGE', {
    w: 512,
    h: 96,
    bg: '#003da5',
    fg: '#ffffff',
    font: 'bold 34px Helvetica, Arial, sans-serif',
    sub: 'WALKWAY TO REVERE BEACH  ·  DRYFT PLAZA',
    subFont: 'bold 18px Helvetica, Arial, sans-serif',
  });
  const entryMat = neonMat(entryTex, neonList);
  for (const [fx, signRot] of [
    [westFootX, -Math.PI / 2],
    [eastFootX, Math.PI / 2],
  ] as const) {
    for (const side of [-1, 1]) {
      put(g, new THREE.CylinderGeometry(0.08, 0.09, 3.2, 8), M.steelWhite, fx, 1.6, side * 2.25);
    }
    put(g, new THREE.BoxGeometry(0.18, 0.62, 4.7), M.mbtaBlue, fx, 3.15, 0);
    put(g, new THREE.PlaneGeometry(4.2, 0.54), entryMat, fx + (fx < 0 ? -0.11 : 0.11), 3.15, 0, signRot);
  }

  parent.add(g);

  return {
    midX,
    midZ,
    ux,
    uz,
    baseY,
    deckTopY: baseY + deckTopLocalY,
    westFootX,
    westTopX,
    eastTopX,
    eastFootX,
    halfWidth: 2.35,
    westGroundY,
    eastGroundY,
  };
}

// ---------------------------------------------------------------------------
// Dryft Waterfront Patio & Wonderland Pedestrian Plaza (500 Ocean Ave)
// ---------------------------------------------------------------------------
function buildDryftPlaza(
  parent: THREE.Group,
  M: HeroMats,
  lampGlow: THREE.MeshBasicMaterial
): WalkableDeckZone[] {
  const zones: WalkableDeckZone[] = [];

  // Aligned to the Wonderland Plaza corridor between Dryft (500 Ocean) & SpringHill Suites (400 Ocean)
  const ux = 0.963;
  const uz = 0.27;
  const rotY = Math.atan2(-uz, ux);

  // 1. Open-air slatted pergola replacing the old blocking solid OSM box B[11879] at (356.4, 672.0)
  const px = 356.4;
  const pz = 672.0;
  const pBaseY = getTerrainHeight(px, pz);
  const pg = new THREE.Group();
  pg.position.set(px, pBaseY, pz);
  pg.rotation.y = rotY;

  // Walkable architectural stone promenade paving linking Wonderland Station -> Dryft -> Bridge ramp
  put(pg, new THREE.BoxGeometry(44.0, 0.12, 11.4), M.limestone, -6.5, 0.04, -0.4);
  // Subtle accent granite border runners
  for (const side of [-1, 1]) {
    put(pg, new THREE.BoxGeometry(44.0, 0.13, 0.55), M.granite, -6.5, 0.045, -0.4 + side * 5.6);
  }

  // Open-air modern steel & teak pergola (completely walk-through, ZERO walls or blocking colliders!)
  const pW = 10.6;
  const pD = 4.2;
  const pH = 3.55;
  for (const [cx, cz] of [
    [-pW * 0.48, -pD * 0.45],
    [pW * 0.48, -pD * 0.45],
    [pW * 0.48, pD * 0.45],
    [-pW * 0.48, pD * 0.45],
  ]) {
    put(pg, new THREE.BoxGeometry(0.18, pH, 0.18), M.steelDark, cx, pH * 0.5, cz, 0, true);
  }
  put(pg, new THREE.BoxGeometry(pW + 0.3, 0.18, 0.2), M.steelDark, 0, pH, -pD * 0.45);
  put(pg, new THREE.BoxGeometry(pW + 0.3, 0.18, 0.2), M.steelDark, 0, pH, pD * 0.45);
  for (let x = -pW * 0.46; x <= pW * 0.46; x += 0.72) {
    put(pg, new THREE.BoxGeometry(0.14, 0.12, pD + 0.2), M.wood, x, pH + 0.12, 0);
  }
  // Warm under-pergola string-light globes
  for (let x = -4.2; x <= 4.2; x += 2.1) {
    put(pg, new THREE.SphereGeometry(0.11, 8, 6), lampGlow, x, pH - 0.18, 0);
  }
  parent.add(pg);

  zones.push({
    cx: px - 6.5 * ux - -0.4 * uz,
    cz: pz - 6.5 * uz + -0.4 * ux,
    ux,
    uz,
    halfL: 22.0,
    halfW: 5.7,
    surfaceY: pBaseY + 0.10,
  });

  // 2. Dryft Waterfront Teak Outdoor Dining Terrace (tucked right along Dryft's south plaza front!)
  const dx = 365.5;
  const dz = 664.2;
  const dBaseY = getTerrainHeight(dx, dz);
  const dg = new THREE.Group();
  dg.position.set(dx, dBaseY, dz);
  dg.rotation.y = rotY;

  const deckW = 14.2;
  const deckD = 4.6;
  // Low, smoothly step-on teak patio deck (0.14m above terrain, completely open walk-in!)
  put(dg, new THREE.BoxGeometry(deckW, 0.16, deckD), M.wood, 0, 0.06, 0, 0, true);
  put(dg, new THREE.BoxGeometry(deckW + 0.25, 0.12, deckD + 0.25), M.granite, 0, 0.02, 0);

  // Low glass coastal windbreak only on east/west edges (wide-open south plaza entry!)
  for (const side of [-1, 1]) {
    put(dg, new THREE.BoxGeometry(0.06, 1.0, deckD - 0.5), M.railGlass, side * (deckW * 0.5 - 0.08), 0.64, 0);
    put(dg, new THREE.BoxGeometry(0.1, 0.06, deckD - 0.4), M.steelDark, side * (deckW * 0.5 - 0.08), 1.15, 0);
  }

  // Warm café string-light posts + coastal patio tables/umbrellas tucked neatly along the back half
  for (const pxOff of [-6.4, 0, 6.4]) {
    put(dg, new THREE.CylinderGeometry(0.05, 0.06, 3.1, 6), M.steelDark, pxOff, 1.65, -deckD * 0.42);
    put(dg, new THREE.SphereGeometry(0.12, 8, 6), lampGlow, pxOff, 3.22, -deckD * 0.42);
  }
  const umbrellaMat = new THREE.MeshStandardMaterial({ color: 0xf4efe6, roughness: 0.8 });
  for (const txOff of [-4.2, 0.0, 4.2]) {
    put(dg, new THREE.CylinderGeometry(0.55, 0.55, 0.06, 10), M.white, txOff, 0.88, -0.75);
    put(dg, new THREE.CylinderGeometry(0.05, 0.07, 0.78, 6), M.steelDark, txOff, 0.48, -0.75);
    put(dg, new THREE.CylinderGeometry(0.03, 0.03, 2.35, 6), M.steelDark, txOff, 1.45, -0.75);
    put(dg, new THREE.ConeGeometry(1.32, 0.42, 8), umbrellaMat, txOff, 2.68, -0.75);
  }

  parent.add(dg);

  zones.push({
    cx: dx,
    cz: dz,
    ux,
    uz,
    halfL: deckW * 0.5,
    halfW: deckD * 0.5,
    surfaceY: dBaseY + 0.14,
  });

  return zones;
}

// ---------------------------------------------------------------------------
// Revere Beach Blvd waterfront condo towers (overlay balconies & crowns)
// ---------------------------------------------------------------------------
function findBuildingAt(cx: number, cz: number): BuildingData | null {
  for (const b of REVERE_CITY.buildings) {
    if (b.ob && Math.abs(b.ob[0] - cx) < 1.2 && Math.abs(b.ob[1] - cz) < 1.2) return b;
  }
  return null;
}

function buildCondoTowers(
  parent: THREE.Group,
  instParent: THREE.Group,
  chunkMgr: SpatialChunkManager,
  M: HeroMats,
  neonList: THREE.MeshBasicMaterial[]
): void {
  const slabs: InstancedPlacement[] = [];
  const rails: InstancedPlacement[] = [];
  const ledMat = new THREE.MeshBasicMaterial({ color: 0xbfe9ff, toneMapped: false });
  neonList.push(ledMat);

  for (const [tcx, tcz] of CONDO_TOWER_CENTERS) {
    const b = findBuildingAt(tcx, tcz);
    if (!b || !b.ob) continue;
    const [cx, cz, ux, uz, hl, hw] = b.ob;
    const elev = getFootprintElevationRange(b.p);
    const baseY = elev.avgY + (elev.maxY - elev.avgY) * 0.45;
    const h = b.h;
    const px = -uz;
    const pz = ux;
    // Faces: ±perp (long sides) always; ±u when the plan is squarish
    const faces: { nx: number; nz: number; tx: number; tz: number; dist: number; half: number }[] = [
      { nx: px, nz: pz, tx: ux, tz: uz, dist: hw, half: hl },
      { nx: -px, nz: -pz, tx: ux, tz: uz, dist: hw, half: hl },
    ];
    if (hw / hl > 0.62) {
      faces.push({ nx: ux, nz: uz, tx: px, tz: pz, dist: hl, half: hw });
      faces.push({ nx: -ux, nz: -uz, tx: px, tz: pz, dist: hl, half: hw });
    }
    let seed = Math.floor(Math.abs(cx * 13 + cz * 7));
    for (const f of faces) {
      const ry = Math.atan2(f.nx, f.nz);
      for (let y = 4.7; y < h - 2.0; y += 3.05) {
        for (let o = -f.half + 3.0; o <= f.half - 3.0; o += 4.4) {
          seed = (seed * 1103515245 + 12345) >>> 0;
          if (seed % 9 === 0) continue;
          const bx = cx + f.nx * f.dist + f.tx * o;
          const bz = cz + f.nz * f.dist + f.tz * o;
          slabs.push({ x: bx + f.nx * 0.7, y: baseY + y, z: bz + f.nz * 0.7, ry });
          rails.push({ x: bx + f.nx * 1.36, y: baseY + y + 0.6, z: bz + f.nz * 1.36, ry });
        }
      }
    }
    // Rooftop crown: mechanical penthouse + glowing parapet band
    const crown = new THREE.Group();
    crown.position.set(cx, baseY + h, cz);
    crown.rotation.y = Math.atan2(ux, uz);
    put(crown, new THREE.BoxGeometry(hw * 1.1, 3.4, hl * 1.1), M.darkGlass, 0, 1.7, 0, 0, true);
    put(crown, new THREE.BoxGeometry(hw * 1.18, 0.35, hl * 1.18), M.steelWhite, 0, 3.55, 0);
    for (const s of [-1, 1]) {
      put(crown, new THREE.BoxGeometry(hw * 2 + 0.2, 0.22, 0.22), ledMat, 0, 0.55, s * (hl + 0.1));
      put(crown, new THREE.BoxGeometry(0.22, 0.22, hl * 2 + 0.2), ledMat, s * (hw + 0.1), 0.55, 0);
    }
    parent.add(crown);
  }

  if (slabs.length > 0) {
    buildChunkedInstancedMesh(new THREE.BoxGeometry(3.1, 0.22, 1.4), M.concrete, slabs, instParent, chunkMgr, {
      chunkSize: 320,
      maxDist: 460,
    });
    buildChunkedInstancedMesh(new THREE.BoxGeometry(3.1, 1.05, 0.06), M.railGlass, rails, instParent, chunkMgr, {
      chunkSize: 320,
      maxDist: 360,
    });
  }

  // DRYFT rooftop sign facing the ocean
  const dryft = findBuildingAt(369.8, 607.0);
  if (dryft && dryft.ob) {
    const fr = frameFor(dryft);
    const g = frameGroup(fr);
    const tex = signTexture('DRYFT', {
      w: 1024,
      h: 256,
      bg: null,
      fg: '#e0fbff',
      font: 'bold 200px Futura, "Trebuchet MS", Arial, sans-serif',
      glow: '#38bdf8',
    });
    const mat = neonMat(tex, neonList);
    mat.transparent = true;
    put(g, new THREE.PlaneGeometry(16, 4), mat, 0, fr.h - 3.2, fr.depth / 2 + 1.9);
    parent.add(g);
  }
}

// ---------------------------------------------------------------------------
// Northgate Shopping Center colonnades + Squire Rd tenant pylon
// ---------------------------------------------------------------------------
function buildNorthgate(
  parent: THREE.Group,
  M: HeroMats,
  neonList: THREE.MeshBasicMaterial[],
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): void {
  const fasciaMat = new THREE.MeshStandardMaterial({ color: 0xece4d2, roughness: 0.7 });
  const ngTex = signTexture('NORTHGATE SHOPPING CENTER', {
    w: 1024,
    h: 112,
    bg: '#166534',
    fg: '#ffffff',
    font: 'bold 64px Georgia, serif',
    border: '#d4af37',
    borderW: 8,
  });
  const ngMat = neonMat(ngTex, neonList);
  for (const [pcx, pcz] of NORTHGATE_PLAZA_CENTERS) {
    const b = findBuildingAt(pcx, pcz);
    if (!b || !b.ob) continue;
    const [cx, cz, ux, uz, hl, hw] = b.ob;
    const elev = getFootprintElevationRange(b.p);
    const baseY = elev.avgY + (elev.maxY - elev.avgY) * 0.45;
    let nx = -uz;
    let nz = ux;
    const toX = NORTHGATE_LOT_TARGET[0] - cx;
    const toZ = NORTHGATE_LOT_TARGET[1] - cz;
    if (nx * toX + nz * toZ < 0) {
      nx = -nx;
      nz = -nz;
    }
    const g = new THREE.Group();
    g.position.set(cx, baseY, cz);
    g.rotation.y = Math.atan2(nx, nz); // local +Z = storefront normal, local X = along façade
    const len = hl * 2 - 1.0;
    const fz = hw;
    put(g, new THREE.BoxGeometry(len, 0.4, 3.3), fasciaMat, 0, 4.45, fz + 1.65, 0, true);
    put(g, new THREE.BoxGeometry(len, 1.5, 0.4), fasciaMat, 0, 5.2, fz + 3.15);
    put(g, new THREE.BoxGeometry(len + 0.1, 0.18, 0.45), M.green, 0, 5.98, fz + 3.15);
    for (let x = -len / 2 + 0.4; x <= len / 2 - 0.4 + 0.01; x += 6.5) {
      put(g, tiledBox(0.55, 5.1, 0.55), M.brickRed, x, 1.75, fz + 3.0);
    }
    put(g, new THREE.PlaneGeometry(Math.min(len * 0.6, 24), 1.15), ngMat, 0, 5.2, fz + 3.37);
    // Storefront glazing band under the colonnade
    put(g, new THREE.BoxGeometry(len - 2, 2.6, 0.1), M.warmWindow, 0, 1.7, fz + 0.06);
    parent.add(g);
  }

  // Tall double-sided tenant pylon at the Squire Rd entrance
  const sA: [number, number] = [-1459.3, -779.7];
  const sB: [number, number] = [-1421.0, -717.2];
  const tx = sB[0] - sA[0];
  const tz = sB[1] - sA[1];
  const tl = Math.hypot(tx, tz);
  const tdx = tx / tl;
  const tdz = tz / tl;
  let nx = tdz;
  let nz = -tdx;
  const mx = (sA[0] + sB[0]) / 2;
  const mz = (sA[1] + sB[1]) / 2;
  if (nx * (-1396 - mx) + nz * (-838 - mz) < 0) {
    nx = -nx;
    nz = -nz;
  }
  let px = mx;
  let pz = mz;
  for (let k = 0; k < 30; k++) {
    if (roadGrid.minCurbClearance(px, pz) >= 2.6 && !collider.resolveCircle(px, pz, 2.2).hit) break;
    px += nx;
    pz += nz;
  }
  const pg = new THREE.Group();
  pg.position.set(px, getTerrainHeight(px, pz) - 0.15, pz);
  pg.rotation.y = Math.atan2(tdx, tdz); // faces along Squire Rd so both directions see it
  for (const lx of [-2.1, 2.1]) {
    put(pg, tiledBox(0.9, 11.5, 0.9), M.brickRed, lx, 5.75, 0, 0, true);
  }
  put(pg, new THREE.BoxGeometry(3.6, 8.6, 0.7), M.white, 0, 6.9, 0, 0, true);
  const pylon = neonMat(northgatePylonTexture(), neonList);
  put(pg, new THREE.PlaneGeometry(3.4, 8.4), pylon, 0, 6.9, 0.36);
  put(pg, new THREE.PlaneGeometry(3.4, 8.4), pylon, 0, 6.9, -0.36, Math.PI);
  const crown = new THREE.CylinderGeometry(2.6, 2.6, 0.8, 16, 1, false, -Math.PI / 2, Math.PI);
  crown.rotateX(-Math.PI / 2);
  put(pg, crown, M.green, 0, 11.4, 0);
  put(pg, tiledBox(5.4, 0.6, 1.4), M.granite, 0, 0.3, 0);
  parent.add(pg);
  addBoxCollider(collider, px, pz, pg.rotation.y, 5.4, 1.4, 'Northgate Shopping Center');
}

// ---------------------------------------------------------------------------
// Massachusetts State Police Troop A-5 Barracks (Revere Beach Blvd)
// ---------------------------------------------------------------------------
function buildStatePoliceBarracks(
  parent: THREE.Group,
  fr: Frame,
  M: HeroMats,
  neonList: THREE.MeshBasicMaterial[],
  blueBeaconList: THREE.MeshBasicMaterial[],
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): void {
  const g = frameGroup(fr);
  const W = fr.width;
  const D = fr.depth;
  const H = Math.max(9.8, fr.h);

  // Limestone foundation + Colonial Revival red-brick main mass
  put(g, tiledBox(W + 0.16, 1.1, D + 0.16), M.limestone, 0, 0.55, 0);
  put(g, tiledBox(W, H, D), M.brickRed, 0, H / 2, 0, 0, true);
  put(g, tiledBox(W + 0.28, 0.36, D + 0.28), M.limestone, 0, 4.9, 0);
  put(g, tiledBox(W + 0.9, 0.65, D + 0.9), M.limestone, 0, H + 0.15, 0, 0, true);

  // Steep hipped dark slate roof + central octagonal cupola lantern
  put(g, pyramidRoof(W + 1.0, 4.2, D + 1.0), M.slate, 0, H + 0.45, 0, 0, true);
  put(g, new THREE.BoxGeometry(3.4, 1.5, 3.4), M.white, 0, H + 3.85, 0, 0, true);
  put(g, new THREE.CylinderGeometry(1.15, 1.25, 1.6, 8), M.white, 0, H + 5.2, 0, 0, true);
  put(g, new THREE.CylinderGeometry(1.0, 1.0, 0.9, 8), M.warmWindow, 0, H + 5.25, 0);
  put(g, new THREE.ConeGeometry(1.5, 1.6, 8), M.copper, 0, H + 6.75, 0, 0, true);
  put(g, new THREE.CylinderGeometry(0.05, 0.08, 1.2, 6), M.gold, 0, H + 7.9, 0);

  // Classical projecting entry portico facing Revere Beach Blvd
  const portW = Math.min(10.5, W * 0.42);
  const portD = Math.min(3.4, Math.max(1.8, frontClearance(fr, roadGrid) - 0.8));
  put(g, tiledBox(portW + 0.6, 0.6, portD + 0.4), M.granite, 0, 0.3, D / 2 + portD / 2 - 0.1);
  for (const cx of [-portW * 0.42, -portW * 0.14, portW * 0.14, portW * 0.42]) {
    put(g, new THREE.CylinderGeometry(0.24, 0.28, 4.4, 10), M.limestone, cx, 2.8, D / 2 + portD - 0.35, 0, true);
  }
  put(g, tiledBox(portW + 0.8, 0.85, portD + 0.25), M.limestone, 0, 5.25, D / 2 + portD / 2 - 0.15, 0, true);
  put(g, gablePrism(portW + 0.9, 1.5, portD + 0.3), M.limestone, 0, 5.65, D / 2 + portD / 2 - 0.15, 0, true);
  archOpening(g, M.darkGlass, 0, 0.6, D / 2 + 0.03, 2.4, 3.3, 0.14);

  const spTex = signTexture('MASSACHUSETTS STATE POLICE', {
    w: 1024,
    h: 112,
    bg: '#13294b',
    fg: '#93c5fd',
    font: 'bold 54px Georgia, "Times New Roman", serif',
    border: '#60a5fa',
    borderW: 6,
  });
  const spMat = neonMat(spTex, neonList);
  put(g, new THREE.PlaneGeometry(Math.min(portW * 0.96, 9.6), 0.78), spMat, 0, 5.26, D / 2 + portD + 0.02);

  const a5Tex = signTexture('TROOP A-5 · REVERE', {
    w: 512,
    h: 80,
    bg: '#0f172a',
    fg: '#f8fafc',
    font: 'bold 46px system-ui, sans-serif',
    border: '#3b82f6',
    borderW: 5,
  });
  put(g, new THREE.PlaneGeometry(4.4, 0.52), neonMat(a5Tex, neonList), 0, 4.15, D / 2 + portD + 0.02);

  // Twin police cruiser blue beacons flanking the portico
  const blueBeacon = new THREE.MeshBasicMaterial({ color: 0x3b82f6, toneMapped: false });
  blueBeaconList.push(blueBeacon);
  for (const bx of [-portW * 0.45, portW * 0.45]) {
    put(g, new THREE.SphereGeometry(0.24, 10, 8), blueBeacon, bx, 4.55, D / 2 + portD + 0.12);
    put(g, new THREE.BoxGeometry(0.18, 0.14, 0.18), M.steelDark, bx, 4.35, D / 2 + portD + 0.08);
  }

  // Two rows of symmetrical colonial windows on front & rear
  for (const wy of [2.9, 7.1]) {
    for (let x = -W / 2 + 2.4; x <= W / 2 - 2.4; x += 3.6) {
      if (Math.abs(x) < portW * 0.5 + 0.8 && wy < 4.5) continue;
      put(g, new THREE.BoxGeometry(1.25, 2.05, 0.12), M.warmWindow, x, wy, D / 2 + 0.04);
      put(g, new THREE.BoxGeometry(1.5, 0.22, 0.22), M.limestone, x, wy + 1.08, D / 2 + 0.06);
      put(g, new THREE.BoxGeometry(1.45, 0.16, 0.2), M.limestone, x, wy - 1.08, D / 2 + 0.06);
      put(g, new THREE.BoxGeometry(1.25, 2.05, 0.12), M.warmWindow, x, wy, -D / 2 - 0.04);
    }
  }

  // Flagpole on front lawn if clear of road curb
  const [fx, fz] = toWorld(fr.cx, fr.cz, fr.rotY, W * 0.34, D / 2 + portD + 2.0);
  if (roadGrid.minCurbClearance(fx, fz) >= 2.2) {
    put(g, new THREE.CylinderGeometry(0.055, 0.09, 9.6, 8), M.aluminum, W * 0.34, 4.8, D / 2 + portD + 2.0, 0, true);
    const flagMat = new THREE.MeshStandardMaterial({ map: flagTexture(), side: THREE.DoubleSide, roughness: 0.78 });
    put(g, new THREE.PlaneGeometry(2.1, 1.2), flagMat, W * 0.34 + 1.05, 8.75, D / 2 + portD + 2.0);
    addBoxCollider(collider, fx, fz, fr.rotY, 0.6, 0.6, 'State Police Barracks A-5');
  }

  parent.add(g);
}

// ---------------------------------------------------------------------------
// Kelly's Roast Beef (Original 1951 Revere Beach Walk-Up Stand)
// ---------------------------------------------------------------------------
function buildKellysRoastBeef(
  parent: THREE.Group,
  fr: Frame,
  M: HeroMats,
  neonList: THREE.MeshBasicMaterial[],
  roadGrid: RoadClearanceGrid
): void {
  const g = frameGroup(fr);
  const W = Math.max(15.5, fr.width);
  const D = Math.max(13.0, fr.depth);
  const H = Math.max(5.8, fr.h);
  const free = frontClearance(fr, roadGrid);

  // Red-brick lower wainscot + crisp coastal white upper clapboard box
  put(g, tiledBox(W + 0.1, 2.1, D + 0.1), M.brickRed, 0, 1.05, 0, 0, true);
  put(g, tiledBox(W, H - 2.1, D), M.white, 0, 2.1 + (H - 2.1) / 2, 0, 0, true);
  put(g, tiledBox(W + 0.45, 0.38, D + 0.45), M.red, 0, H - 0.1, 0);
  put(g, tiledBox(W + 0.55, 0.34, D + 0.55), M.limestone, 0, H + 0.2, 0);

  // Slanted classic red-and-white striped awnings over walk-up order windows
  const awningTex = stripedAwningTexture('#c81e1e', '#f8fafc');
  awningTex.repeat.set(Math.max(2, W / 3.2), 1);
  const awningMat = new THREE.MeshStandardMaterial({ map: awningTex, roughness: 0.72, side: THREE.DoubleSide });
  const awD = Math.min(2.6, Math.max(1.4, free - 0.5));
  const frontAwning = new THREE.Mesh(new THREE.BoxGeometry(W - 0.4, 0.14, awD), awningMat);
  frontAwning.position.set(0, 3.25, D / 2 + awD * 0.42);
  frontAwning.rotation.x = 0.28;
  frontAwning.castShadow = true;
  g.add(frontAwning);

  // Glowing walk-up counter windows & stainless order ledge
  for (let wx = -W * 0.38; wx <= W * 0.38; wx += 3.2) {
    put(g, new THREE.BoxGeometry(2.3, 1.45, 0.12), M.warmWindow, wx, 2.0, D / 2 + 0.06);
    put(g, new THREE.BoxGeometry(2.5, 0.14, 0.55), M.aluminum, wx, 1.24, D / 2 + 0.28);
  }
  // Side awning wrapping boulevard corner
  const sideAwning = new THREE.Mesh(new THREE.BoxGeometry(awD * 0.85, 0.14, D - 2.0), awningMat);
  sideAwning.position.set(W / 2 + awD * 0.36, 3.25, 0);
  sideAwning.rotation.z = -0.28;
  g.add(sideAwning);

  // Iconic glowing rooftop neon marquee billboard ("KELLY'S ROAST BEEF · EST. 1951")
  for (const px of [-W * 0.28, W * 0.28]) {
    put(g, new THREE.CylinderGeometry(0.16, 0.18, 3.6, 8), M.steelDark, px, H + 1.8, D * 0.22);
  }
  const kellyTex = signTexture("KELLY'S ROAST BEEF", {
    w: 1024,
    h: 192,
    bg: '#b91c1c',
    fg: '#fef08a',
    font: '900 84px Georgia, "Times New Roman", serif',
    border: '#fde047',
    borderW: 12,
  });
  const kellySubTex = signTexture('EST. 1951 · ORIGINAL REVERE BEACH', {
    w: 1024,
    h: 96,
    bg: '#7f1d1d',
    fg: '#f8fafc',
    font: 'bold 46px system-ui, sans-serif',
    border: '#fef08a',
    borderW: 6,
  });
  const kMat = neonMat(kellyTex, neonList);
  const ksMat = neonMat(kellySubTex, neonList);
  put(g, new THREE.BoxGeometry(W * 0.78, 2.2, 0.45), M.steelDark, 0, H + 3.0, D * 0.22, 0, true);
  put(g, new THREE.PlaneGeometry(W * 0.75, 1.95), kMat, 0, H + 3.0, D * 0.22 + 0.24);
  put(g, new THREE.PlaneGeometry(W * 0.75, 1.95), kMat, 0, H + 3.0, D * 0.22 - 0.24, Math.PI);
  put(g, new THREE.BoxGeometry(W * 0.64, 0.72, 0.35), M.steelDark, 0, H + 1.5, D * 0.22);
  put(g, new THREE.PlaneGeometry(W * 0.61, 0.62), ksMat, 0, H + 1.5, D * 0.22 + 0.19);
  put(g, new THREE.PlaneGeometry(W * 0.61, 0.62), ksMat, 0, H + 1.5, D * 0.22 - 0.19, Math.PI);

  // Coastal patio picnic tables in front if clear of road
  if (free >= 4.2) {
    for (const tx of [-4.2, 0, 4.2]) {
      const tz = D / 2 + 2.8;
      put(g, new THREE.BoxGeometry(1.9, 0.09, 0.85), M.wood, tx, 0.76, tz, 0, true);
      put(g, new THREE.BoxGeometry(1.9, 0.08, 0.3), M.wood, tx, 0.44, tz - 0.62);
      put(g, new THREE.BoxGeometry(1.9, 0.08, 0.3), M.wood, tx, 0.44, tz + 0.62);
      for (const lx of [-0.65, 0.65]) {
        put(g, new THREE.BoxGeometry(0.1, 0.76, 1.3), M.steelDark, tx + lx, 0.38, tz);
      }
    }
  }

  parent.add(g);
}

// ---------------------------------------------------------------------------
// Revere Police Department Headquarters (Revere Beach Pkwy)
// ---------------------------------------------------------------------------
function buildReverePoliceHQ(
  parent: THREE.Group,
  fr: Frame,
  M: HeroMats,
  neonList: THREE.MeshBasicMaterial[],
  blueBeaconList: THREE.MeshBasicMaterial[],
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): void {
  const g = frameGroup(fr);
  const W = fr.width;
  const D = fr.depth;
  const H = Math.max(11.2, fr.h);

  // Modern civic brick & buff limestone wings
  put(g, tiledBox(W + 0.15, 1.4, D + 0.15), M.granite, 0, 0.7, 0);
  put(g, tiledBox(W, H, D), M.brickBuff, 0, H / 2, 0, 0, true);
  put(g, tiledBox(W + 0.6, 0.7, D + 0.6), M.limestone, 0, H + 0.2, 0, 0, true);
  put(g, tiledBox(W + 0.25, 0.36, D + 0.25), M.navy, 0, 4.9, 0);

  // Central projecting 2-story glass atrium lobby
  const atW = Math.min(18.0, W * 0.32);
  put(g, new THREE.BoxGeometry(atW + 1.2, H + 1.8, 3.2), M.limestone, 0, (H + 1.8) / 2, D / 2 + 0.4, 0, true);
  put(g, new THREE.BoxGeometry(atW - 0.6, H - 0.6, 0.24), M.darkGlass, 0, H / 2, D / 2 + 2.02);
  put(g, new THREE.BoxGeometry(atW - 0.8, 2.9, 0.16), M.warmWindow, 0, 2.1, D / 2 + 1.98);
  for (let mx = -atW * 0.45; mx <= atW * 0.45; mx += 3.0) {
    put(g, new THREE.BoxGeometry(0.18, H - 0.2, 0.35), M.aluminum, mx, H / 2, D / 2 + 2.06);
  }

  // Cantilevered steel & limestone entrance canopy + blue beacons
  const canD = Math.min(4.2, Math.max(2.0, frontClearance(fr, roadGrid) - 0.4));
  put(g, new THREE.BoxGeometry(atW + 2.2, 0.52, canD), M.navy, 0, 4.55, D / 2 + 2.0 + canD / 2, 0, true);
  const pdTex = signTexture('REVERE POLICE HEADQUARTERS', {
    w: 1024,
    h: 112,
    bg: '#0f2744',
    fg: '#facc15',
    font: 'bold 54px system-ui, -apple-system, sans-serif',
    border: '#3b82f6',
    borderW: 8,
  });
  put(g, new THREE.PlaneGeometry(Math.min(atW + 1.6, 17.5), 1.0), neonMat(pdTex, neonList), 0, H + 0.35, D / 2 + 2.04);

  const blueBeacon = new THREE.MeshBasicMaterial({ color: 0x3b82f6, toneMapped: false });
  blueBeaconList.push(blueBeacon);
  for (const bx of [-atW * 0.42, atW * 0.42]) {
    put(g, new THREE.SphereGeometry(0.28, 10, 8), blueBeacon, bx, 4.95, D / 2 + 2.0 + canD - 0.25);
  }

  // Symmetrical modern bay windows on both wings
  for (const wy of [2.9, 6.8, 9.6]) {
    if (wy + 1.0 > H - 0.3) continue;
    for (let x = -W / 2 + 2.8; x <= W / 2 - 2.8; x += 4.2) {
      if (Math.abs(x) < atW * 0.5 + 2.2) continue;
      put(g, new THREE.BoxGeometry(2.4, 1.85, 0.14), M.warmWindow, x, wy, D / 2 + 0.05);
      put(g, new THREE.BoxGeometry(2.6, 0.18, 0.22), M.limestone, x, wy - 0.98, D / 2 + 0.08);
      put(g, new THREE.BoxGeometry(2.4, 1.85, 0.14), M.warmWindow, x, wy, -D / 2 - 0.05);
    }
  }

  // Flagpole plaza if clear
  const [fx, fz] = toWorld(fr.cx, fr.cz, fr.rotY, atW * 0.68, D / 2 + canD + 2.2);
  if (roadGrid.minCurbClearance(fx, fz) >= 2.2) {
    put(g, new THREE.CylinderGeometry(0.06, 0.095, 10.5, 8), M.aluminum, atW * 0.68, 5.25, D / 2 + canD + 2.2, 0, true);
    const flagMat = new THREE.MeshStandardMaterial({ map: flagTexture(), side: THREE.DoubleSide, roughness: 0.78 });
    put(g, new THREE.PlaneGeometry(2.3, 1.35), flagMat, atW * 0.68 + 1.15, 9.5, D / 2 + canD + 2.2);
    addBoxCollider(collider, fx, fz, fr.rotY, 0.6, 0.6, 'Revere Police Headquarters');
  }

  parent.add(g);
}

// ---------------------------------------------------------------------------
// Historic Revere U.S. Post Office (Broadway Civic Center)
// ---------------------------------------------------------------------------
function buildReverePostOffice(
  parent: THREE.Group,
  fr: Frame,
  M: HeroMats,
  lampGlow: THREE.MeshBasicMaterial,
  roadGrid: RoadClearanceGrid
): void {
  const g = frameGroup(fr);
  const W = fr.width;
  const D = fr.depth;
  const H = Math.max(9.8, Math.min(12.2, fr.h));
  const free = frontClearance(fr, roadGrid);

  // Heavy granite watertable + classical red-brick body + dentil limestone cornice
  put(g, tiledBox(W + 0.25, 1.35, D + 0.25), M.granite, 0, 0.675, 0);
  put(g, tiledBox(W, H, D), M.brickRed, 0, H / 2, 0, 0, true);
  put(g, tiledBox(W + 0.9, 0.85, D + 0.9), M.limestone, 0, H + 0.15, 0, 0, true);
  put(g, pyramidRoof(W + 0.4, 3.2, D + 0.4), M.slate, 0, H + 0.55, 0, 0, true);

  // Pedimented limestone classical portico + carved frieze sign
  const portW = Math.min(12.5, W * 0.62);
  const portD = Math.min(2.9, Math.max(1.4, free - 0.5));
  const colH = 5.8;
  put(g, tiledBox(portW + 0.8, 0.9, portD + 0.5), M.granite, 0, 0.45, D / 2 + portD / 2 - 0.2);
  for (let i = 0; i < 4; i++) {
    const cx = -portW * 0.4 + (i * portW * 0.8) / 3;
    put(g, new THREE.CylinderGeometry(0.28, 0.34, colH, 12), M.limestone, cx, 0.9 + colH / 2, D / 2 + portD - 0.4, 0, true);
    put(g, new THREE.BoxGeometry(0.9, 0.28, 0.9), M.limestone, cx, 0.9 + colH + 0.14, D / 2 + portD - 0.4);
  }
  put(g, tiledBox(portW + 0.9, 0.95, portD + 0.3), M.limestone, 0, 0.9 + colH + 0.72, D / 2 + portD / 2 - 0.2);
  put(g, gablePrism(portW + 1.1, 1.8, portD + 0.4), M.limestone, 0, 0.9 + colH + 1.2, D / 2 + portD / 2 - 0.2, 0, true);

  const poTex = signTexture('UNITED STATES POST OFFICE', {
    w: 1024,
    h: 96,
    bg: '#e5dfd1',
    fg: '#1e3a5f',
    font: 'bold 54px Georgia, "Times New Roman", serif',
  });
  put(
    g,
    new THREE.PlaneGeometry(portW + 0.2, 0.68),
    new THREE.MeshStandardMaterial({ map: poTex, roughness: 0.72 }),
    0,
    0.9 + colH + 0.72,
    D / 2 + portD + 0.02
  );
  archOpening(g, M.wood, 0, 0.9, D / 2 + 0.03, 2.2, 3.6, 0.14);

  // Tall arched civic windows flanking portico
  for (const side of [-1, 1]) {
    for (let k = 0; k < 2; k++) {
      const wx = side * (portW * 0.5 + 2.0 + k * 2.8);
      if (Math.abs(wx) > W * 0.46) continue;
      archOpening(g, M.warmWindow, wx, 2.0, D / 2 + 0.04, 1.4, 3.4, 0.12);
      put(g, new THREE.BoxGeometry(1.7, 0.2, 0.22), M.limestone, wx, 1.9, D / 2 + 0.08);
    }
  }
  // Twin bronze globe lanterns flanking stairs
  for (const lx of [-portW * 0.48, portW * 0.48]) {
    put(g, new THREE.CylinderGeometry(0.06, 0.09, 2.2, 8), M.steelDark, lx, 2.0, D / 2 + portD - 0.25);
    put(g, new THREE.SphereGeometry(0.24, 10, 8), lampGlow, lx, 3.25, D / 2 + portD - 0.25);
  }
  // Classic blue USPS collection mailboxes outside if clear
  if (free >= 2.8) {
    for (const mx of [-portW * 0.36, -portW * 0.36 + 0.95]) {
      const mz = D / 2 + portD + 0.9;
      put(g, new THREE.BoxGeometry(0.54, 0.95, 0.54), M.mbtaBlue, mx, 0.48, mz, 0, true);
      const hood = new THREE.CylinderGeometry(0.27, 0.27, 0.54, 10, 1, false, 0, Math.PI);
      hood.rotateZ(Math.PI / 2);
      put(g, hood, M.mbtaBlue, mx, 0.95, mz);
    }
  }

  parent.add(g);
}

// ---------------------------------------------------------------------------
// William G. Reinstein Bandstand (Revere Beach seawall promenade at Shirley Ave)
// ---------------------------------------------------------------------------
function buildRevereBandstand(
  parent: THREE.Group,
  M: HeroMats,
  lampGlow: THREE.MeshBasicMaterial,
  neonList: THREE.MeshBasicMaterial[],
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): void {
  // Directly across from Shirley Ave on the east seawall promenade (clear of RBB carriageway!)
  let bx = 336.0;
  const bz = 1362.4;
  for (let k = 0; k < 28; k++) {
    if (roadGrid.minCurbClearance(bx, bz) >= 8.2) break;
    bx += 1.0;
  }
  const baseY = getTerrainHeight(bx, bz);
  const g = new THREE.Group();
  g.position.set(bx, baseY, bz);

  const R = 6.2;
  const deckH = 1.15;
  // Deep granite foundation skirt so promenade edge never floats
  put(g, new THREE.CylinderGeometry(R + 0.35, R + 0.65, deckH + 1.8, 8), M.granite, 0, (deckH - 1.8) * 0.5, 0, Math.PI / 8, true);
  put(g, new THREE.CylinderGeometry(R + 0.48, R + 0.48, 0.22, 8), M.limestone, 0, deckH + 0.05, 0, Math.PI / 8);

  // West (blvd) & East (ocean) broad granite entry steps
  for (const sDir of [-1, 1]) {
    for (let s = 0; s < 3; s++) {
      const sh = deckH * (1 - (s + 1) / 4);
      put(g, tiledBox(1.1, sh, 3.6), M.granite, sDir * (R + 0.35 + s * 0.55), sh * 0.5, 0);
    }
  }

  // 8 classical white columns + balustrade railing around the octagonal stage
  const colH = 4.2;
  const colR = R - 0.55;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4 + Math.PI / 8;
    const cx = Math.cos(a) * colR;
    const cz = Math.sin(a) * colR;
    put(g, new THREE.CylinderGeometry(0.18, 0.22, colH, 10), M.white, cx, deckH + colH / 2, cz, 0, true);
    put(g, new THREE.BoxGeometry(0.56, 0.22, 0.56), M.limestone, cx, deckH + colH - 0.08, cz);
    put(g, new THREE.BoxGeometry(0.54, 0.2, 0.54), M.limestone, cx, deckH + 0.22, cz);

    // Railings on all sides except West (i=3->4) & East (i=7->0) stair openings
    if (i !== 3 && i !== 7) {
      const aNext = ((i + 1) * Math.PI) / 4 + Math.PI / 8;
      const nx = Math.cos(aNext) * colR;
      const nz = Math.sin(aNext) * colR;
      const mx = (cx + nx) * 0.5;
      const mz = (cz + nz) * 0.5;
      const segLen = Math.hypot(nx - cx, nz - cz);
      const segRot = Math.atan2(nx - cx, nz - cz);
      put(g, new THREE.BoxGeometry(0.14, 0.14, segLen), M.white, mx, deckH + 0.96, mz, segRot);
      put(g, new THREE.BoxGeometry(0.16, 0.12, segLen), M.white, mx, deckH + 0.22, mz, segRot);
      for (const f of [0.22, 0.4, 0.6, 0.78]) {
        put(g, new THREE.CylinderGeometry(0.035, 0.035, 0.72, 6), M.white, cx + (nx - cx) * f, deckH + 0.58, cz + (nz - cz) * f);
      }
    }
  }

  // White octagonal entablature fascia + ribbed verdigris copper dome + brass finial
  put(g, new THREE.CylinderGeometry(R + 0.15, R + 0.1, 0.78, 8), M.white, 0, deckH + colH + 0.36, 0, Math.PI / 8, true);
  put(g, new THREE.CylinderGeometry(R + 0.42, R + 0.25, 0.22, 8), M.limestone, 0, deckH + colH + 0.82, 0, Math.PI / 8);
  put(g, new THREE.ConeGeometry(R + 0.22, 3.6, 8), M.copper, 0, deckH + colH + 2.7, 0, Math.PI / 8, true);
  put(g, new THREE.CylinderGeometry(0.06, 0.12, 1.4, 6), M.gold, 0, deckH + colH + 5.1, 0);
  put(g, new THREE.SphereGeometry(0.24, 10, 8), M.gold, 0, deckH + colH + 4.55, 0);

  // "REINSTEIN BANDSTAND" plaque facing Revere Beach Blvd (west) and Ocean (east)
  const bandTex = signTexture('REINSTEIN BANDSTAND', {
    w: 1024,
    h: 112,
    bg: '#1b4332',
    fg: '#fef3c7',
    font: 'bold 62px Georgia, "Times New Roman", serif',
    border: '#d4af37',
    borderW: 8,
  });
  const bandMat = neonMat(bandTex, neonList);
  put(g, new THREE.PlaneGeometry(4.2, 0.52), bandMat, -(R - 0.18), deckH + colH + 0.36, 0, -Math.PI / 2);
  put(g, new THREE.PlaneGeometry(4.2, 0.52), bandMat, R - 0.18, deckH + colH + 0.36, 0, Math.PI / 2);

  // Warm interior stage light fixture + soft night glow halo
  put(g, new THREE.SphereGeometry(0.32, 10, 8), lampGlow, 0, deckH + colH - 0.25, 0);
  put(g, new THREE.PlaneGeometry(6.5, 6.5), M.glow, 0, deckH + 1.8, 0, Math.PI / 2);

  parent.add(g);
  addBoxCollider(collider, bx, bz, 0, R * 1.65, R * 1.65, 'William G. Reinstein Bandstand');
}

// ---------------------------------------------------------------------------
// Iconic Revere Beach Clock at Peter McCauley Plaza (ocean side of RBB,
// directly aligned with the Wonderland Pedestrian Bridge east landing!)
// ---------------------------------------------------------------------------
function revereClockFaceTexture(): THREE.CanvasTexture {
  const hit = texCache.get('revere-beach-clock-face');
  if (hit) return hit;
  const [c, ctx] = makeCanvas(512, 512);
  const cx = 256;
  const cy = 256;

  // Dark bronze/forest outer bezel ring
  ctx.fillStyle = '#1b3a2d';
  ctx.fillRect(0, 0, 512, 512);

  // Warm illuminated vintage ivory clock dial
  const grad = ctx.createRadialGradient(cx, cy, 24, cx, cy, 236);
  grad.addColorStop(0, '#fffdf5');
  grad.addColorStop(0.82, '#f9f1dc');
  grad.addColorStop(1, '#e4d4b0');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, 236, 0, Math.PI * 2);
  ctx.fill();

  // Inner brass bezel & minute rail track
  ctx.strokeStyle = '#9a7b3c';
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(cx, cy, 230, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = '#1e293b';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, 212, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 198, 0, Math.PI * 2);
  ctx.stroke();

  // 60 minute tick marks
  for (let i = 0; i < 60; i++) {
    const a = (i / 60) * Math.PI * 2 - Math.PI / 2;
    const major = i % 5 === 0;
    ctx.strokeStyle = '#111827';
    ctx.lineWidth = major ? 5 : 2;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * (major ? 194 : 200), cy + Math.sin(a) * (major ? 194 : 200));
    ctx.lineTo(cx + Math.cos(a) * 212, cy + Math.sin(a) * 212);
    ctx.stroke();
  }

  // Classic Roman numerals
  const numerals = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 - Math.PI / 2;
    const rx = cx + Math.cos(a) * 165;
    const ry = cy + Math.sin(a) * 165;
    ctx.fillText(numerals[i], rx, ry);
  }

  // Historic Revere Beach dial lettering
  ctx.fillStyle = '#1b4332';
  ctx.font = 'bold 24px Georgia, "Times New Roman", serif';
  ctx.fillText('REVERE BEACH', cx, cy - 68);
  ctx.fillStyle = '#7c5c26';
  ctx.font = 'bold 17px Georgia, "Times New Roman", serif';
  ctx.fillText('EST. 1896', cx, cy + 78);

  // Ornate spade hour hand (10:10) & minute hand
  const drawHand = (angleRad: number, length: number, width: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(angleRad);
    ctx.fillStyle = '#0f172a';
    ctx.beginPath();
    ctx.moveTo(-width * 0.65, 22);
    ctx.lineTo(width * 0.65, 22);
    ctx.lineTo(width * 0.35, -length);
    ctx.lineTo(0, -length - 18);
    ctx.lineTo(-width * 0.35, -length);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  };
  drawHand((-55 * Math.PI) / 180, 102, 13);
  drawHand((60 * Math.PI) / 180, 148, 9);

  // Brass center hub
  ctx.fillStyle = '#c8a24a';
  ctx.beginPath();
  ctx.arc(cx, cy, 13, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#111827';
  ctx.lineWidth = 3;
  ctx.stroke();

  const tex = finishTex(c, false);
  texCache.set('revere-beach-clock-face', tex);
  return tex;
}

function buildRevereBeachClock(
  parent: THREE.Group,
  M: HeroMats,
  lampGlow: THREE.MeshBasicMaterial,
  neonList: THREE.MeshBasicMaterial[],
  roadGrid: RoadClearanceGrid,
  collider: SpatialColliderGrid
): WalkableDeckZone {
  // Peter McCauley Plaza on the ocean side of Revere Beach Blvd, aligned with Wonderland Bridge
  let cx = 473.5;
  const cz = 696.0;
  for (let k = 0; k < 14; k++) {
    if (roadGrid.minCurbClearance(cx, cz) >= 5.2) break;
    cx += 0.8;
  }
  const baseY = getTerrainHeight(cx, cz);
  const g = new THREE.Group();
  g.position.set(cx, baseY, cz);
  const rotY = -0.27;
  g.rotation.y = rotY;

  const castIronMat = new THREE.MeshStandardMaterial({
    color: 0x16382b,
    roughness: 0.42,
    metalness: 0.68,
  });

  // 1. Walkable circular stepped granite & brick plaza apron (radius 4.6m)
  const plazaR = 4.6;
  put(g, new THREE.CylinderGeometry(plazaR + 0.35, plazaR + 0.55, 0.55, 20), M.granite, 0, -0.18, 0);
  put(g, new THREE.CylinderGeometry(plazaR, plazaR + 0.12, 0.16, 20), M.limestone, 0, 0.14, 0, 0, true);
  put(g, new THREE.CylinderGeometry(2.15, 2.25, 0.05, 16), M.brickRed, 0, 0.24, 0);

  // 2. Iconic dark-green Victorian cast-iron clock pedestal & fluted post (~6.4m tall)
  const py = 0.26;
  put(g, new THREE.CylinderGeometry(0.68, 0.82, 0.32, 8), M.granite, 0, py + 0.16, 0, Math.PI / 8, true);
  put(g, new THREE.CylinderGeometry(0.46, 0.62, 1.45, 8), castIronMat, 0, py + 1.02, 0, Math.PI / 8, true);
  put(g, new THREE.CylinderGeometry(0.56, 0.5, 0.18, 8), M.gold, 0, py + 1.78, 0, Math.PI / 8);

  // Tapered fluted shaft
  put(g, new THREE.CylinderGeometry(0.22, 0.34, 2.35, 12), castIronMat, 0, py + 3.0, 0, 0, true);
  put(g, new THREE.CylinderGeometry(0.32, 0.26, 0.14, 12), M.gold, 0, py + 2.55, 0);
  put(g, new THREE.CylinderGeometry(0.34, 0.24, 0.18, 12), M.gold, 0, py + 4.18, 0);

  // Ornate decorative scroll brackets under the clock head
  for (const s of [-1, 1]) {
    put(g, new THREE.BoxGeometry(0.14, 0.55, 0.72), castIronMat, 0, py + 4.02, s * 0.42);
    put(g, new THREE.SphereGeometry(0.09, 8, 6), M.gold, 0, py + 3.74, s * 0.72);
  }

  // 3. Double-sided illuminated classic clock drum (faces West to RBB & East to the Atlantic!)
  const headY = py + 5.05;
  const drum = new THREE.CylinderGeometry(0.96, 0.96, 0.52, 24);
  drum.rotateZ(Math.PI / 2);
  put(g, drum, castIronMat, 0, headY, 0, 0, true);

  // Gold bezel trim rings on both West (-X) and East (+X) faces
  for (const side of [-1, 1]) {
    const bezel = new THREE.TorusGeometry(0.9, 0.065, 8, 24);
    bezel.rotateY(Math.PI / 2);
    put(g, bezel, M.gold, side * 0.27, headY, 0);
  }

  // Crisp illuminated Roman-numeral clock faces (glow warmly at golden hour & night!)
  const clockTex = revereClockFaceTexture();
  const clockMat = neonMat(clockTex, neonList);
  const faceGeom = new THREE.CircleGeometry(0.87, 24);
  put(g, faceGeom, clockMat, -0.275, headY, 0, -Math.PI / 2);
  put(g, faceGeom, clockMat, 0.275, headY, 0, Math.PI / 2);

  // Ornamental Victorian crown crest + tall gold finial spire on top
  put(g, new THREE.CylinderGeometry(0.28, 0.48, 0.32, 8), castIronMat, 0, headY + 1.04, 0, Math.PI / 8);
  put(g, new THREE.SphereGeometry(0.18, 10, 8), M.gold, 0, headY + 1.32, 0);
  put(g, new THREE.ConeGeometry(0.11, 0.62, 8), M.gold, 0, headY + 1.72, 0);

  // Commemorative "REVERE BEACH" bronze plaques on West & East pedestal faces
  const plaqueTex = signTexture('REVERE BEACH', {
    w: 512,
    h: 128,
    bg: '#16382b',
    fg: '#fef3c7',
    font: 'bold 46px Georgia, "Times New Roman", serif',
    sub: "AMERICA'S FIRST PUBLIC BEACH  ·  1896",
    subFont: 'bold 20px Georgia, "Times New Roman", serif',
    border: '#d4af37',
    borderW: 8,
  });
  const plaqueMat = neonMat(plaqueTex, neonList);
  put(g, new THREE.PlaneGeometry(0.84, 0.24), plaqueMat, -0.56, py + 1.15, 0, -Math.PI / 2);
  put(g, new THREE.PlaneGeometry(0.84, 0.24), plaqueMat, 0.56, py + 1.15, 0, Math.PI / 2);

  // 4. Flanking Victorian promenade globe lamps + granite memorial benches on the plaza edge
  for (const s of [-1, 1]) {
    put(g, new THREE.CylinderGeometry(0.06, 0.1, 3.2, 8), castIronMat, -1.25, py + 1.6, s * 3.55, 0, true);
    put(g, new THREE.SphereGeometry(0.24, 10, 8), lampGlow, -1.25, py + 3.3, s * 3.55);
    put(g, new THREE.BoxGeometry(1.75, 0.14, 0.56), M.granite, 0.65, py + 0.46, s * 3.45, 0, true);
    put(g, new THREE.BoxGeometry(0.22, 0.42, 0.48), M.granite, 0.0, py + 0.21, s * 3.45);
    put(g, new THREE.BoxGeometry(0.22, 0.42, 0.48), M.granite, 1.3, py + 0.21, s * 3.45);
  }

  parent.add(g);

  // Only collide with the slim central pedestal so players can walk freely all around the clock plaza!
  addBoxCollider(collider, cx, cz, rotY, 1.3, 1.3, 'Revere Beach Clock · Peter McCauley Plaza');

  return {
    cx,
    cz,
    ux: 1,
    uz: 0,
    halfL: plazaR,
    halfW: plazaR,
    surfaceY: baseY + 0.22,
    radius: plazaR,
  };
}

// ---------------------------------------------------------------------------
// Entry point
// ---------------------------------------------------------------------------
export function buildRevereHeroLandmarks(
  parent: THREE.Group,
  opts: {
    lampGlowMaterial: THREE.MeshBasicMaterial;
    collider: SpatialColliderGrid;
    roadGrid: RoadClearanceGrid;
    chunkMgr: SpatialChunkManager;
  }
): HeroLandmarksController {
  const { lampGlowMaterial, collider, roadGrid, chunkMgr } = opts;
  const M = createMats();
  const neonList: THREE.MeshBasicMaterial[] = [];
  const beaconList: THREE.MeshBasicMaterial[] = [];
  const blueBeaconList: THREE.MeshBasicMaterial[] = [];
  const staticGroup = new THREE.Group();

  const heroBuildings = new Map<HeroKey, BuildingData>();
  for (const b of REVERE_CITY.buildings) {
    const k = getHeroKey(b);
    if (k) heroBuildings.set(k, b);
  }

  const safe = (label: string, fn: () => void) => {
    try {
      fn();
    } catch (err) {
      console.warn(`[heroLandmarks] ${label} skipped`, err);
    }
  };

  const ic = heroBuildings.get('immaculate');
  if (ic) {
    safe('Immaculate Conception', () =>
      buildChurch(
        staticGroup,
        frameFor(ic),
        { name: 'Immaculate Conception', wall: M.brickRed, spire: M.slate, roof: M.slate, campanile: false, towerSide: -1 },
        M,
        roadGrid,
        collider
      )
    );
  }
  const sa = heroBuildings.get('stanthony');
  if (sa) {
    safe('St. Anthony', () =>
      buildChurch(
        staticGroup,
        frameFor(sa),
        { name: 'St. Anthony of Padua', wall: M.brickBuff, spire: M.terracotta, roof: M.terracotta, campanile: true, towerSide: 1 },
        M,
        roadGrid,
        collider
      )
    );
  }
  const bi = heroBuildings.get('bianchis');
  if (bi) safe("Bianchi's", () => buildBianchis(staticGroup, frameFor(bi, [1, 0]), M, neonList, roadGrid));
  const lib = heroBuildings.get('library');
  if (lib) safe('Library', () => buildLibrary(staticGroup, frameFor(lib), M, lampGlowMaterial, roadGrid));
  const fire = heroBuildings.get('firehq');
  if (fire) safe('Fire HQ', () => buildFireHQ(staticGroup, frameFor(fire), M, beaconList, roadGrid, collider));
  const sp = heroBuildings.get('statepolice');
  if (sp) safe('State Police A-5', () => buildStatePoliceBarracks(staticGroup, frameFor(sp, [-1, 0]), M, neonList, blueBeaconList, roadGrid, collider));
  const kelly = heroBuildings.get('kellys');
  if (kelly) safe("Kelly's Roast Beef", () => buildKellysRoastBeef(staticGroup, frameFor(kelly, [1, 0]), M, neonList, roadGrid));
  const pd = heroBuildings.get('policehq');
  if (pd) safe('Revere Police HQ', () => buildReverePoliceHQ(staticGroup, frameFor(pd, [0.6, -0.8]), M, neonList, blueBeaconList, roadGrid, collider));
  const po = heroBuildings.get('postoffice');
  if (po) safe('Revere Post Office', () => buildReverePostOffice(staticGroup, frameFor(po), M, lampGlowMaterial, roadGrid));

  let bridgeSpec: WalkableBridgeSpec | null = null;
  const deckZones: WalkableDeckZone[] = [];

  safe('Reinstein Bandstand', () => buildRevereBandstand(staticGroup, M, lampGlowMaterial, neonList, roadGrid, collider));
  safe('Della Russo Stadium', () => buildDellaRussoStadium(staticGroup, M, lampGlowMaterial, neonList, collider));
  safe('Wonderland bridge', () => {
    bridgeSpec = buildWonderlandBridge(staticGroup, M, lampGlowMaterial, neonList, roadGrid, collider);
  });
  safe('Dryft plaza', () => {
    deckZones.push(...buildDryftPlaza(staticGroup, M, lampGlowMaterial));
  });
  safe('Revere Beach Clock', () => {
    deckZones.push(buildRevereBeachClock(staticGroup, M, lampGlowMaterial, neonList, roadGrid, collider));
  });
  safe('Condo towers', () => buildCondoTowers(staticGroup, parent, chunkMgr, M, neonList));
  safe('Northgate', () => buildNorthgate(staticGroup, M, neonList, roadGrid, collider));

  batchStaticGroupByMaterial(staticGroup, parent, chunkMgr, {
    chunkSize: 320,
    maxDist: 720,
    shadowDist: 110,
  });

  const getWalkSurfaceY = (x: number, z: number, currentY?: number): number | null => {
    // 1. Walkable Wonderland Pedestrian Bridge (ramps + elevated skybridge over Ocean Ave)
    if (bridgeSpec && currentY !== undefined) {
      const b = bridgeSpec;
      const dx = x - b.midX;
      const dz = z - b.midZ;
      if (Math.abs(dx) < 62 && Math.abs(dz) < 42) {
        const lx = dx * b.ux + dz * b.uz;
        const lz = -dx * b.uz + dz * b.ux;
        if (Math.abs(lz) <= b.halfWidth) {
          if (lx >= b.westFootX - 0.6 && lx <= b.westTopX) {
            const t = Math.max(0, Math.min(1, (lx - b.westFootX) / (b.westTopX - b.westFootX)));
            const rampY = b.westGroundY + t * (b.deckTopY - b.westGroundY);
            if (Math.abs(currentY - rampY) <= 2.6 || t <= 0.28) return rampY;
          }
          if (lx >= b.eastTopX && lx <= b.eastFootX + 0.6) {
            const t = Math.max(0, Math.min(1, (b.eastFootX - lx) / (b.eastFootX - b.eastTopX)));
            const rampY = b.eastGroundY + t * (b.deckTopY - b.eastGroundY);
            if (Math.abs(currentY - rampY) <= 2.6 || t <= 0.28) return rampY;
          }
          if (lx > b.westTopX && lx < b.eastTopX && currentY >= b.baseY + 3.2) {
            return b.deckTopY;
          }
        }
      }
    }

    // 2. Walkable Dryft teak patio, Wonderland promenade & Revere Beach Clock plaza apron
    let bestDeckY: number | null = null;
    for (const d of deckZones) {
      const dx = x - d.cx;
      const dz = z - d.cz;
      if (d.radius !== undefined) {
        if (dx * dx + dz * dz <= d.radius * d.radius) {
          if (bestDeckY === null || d.surfaceY > bestDeckY) bestDeckY = d.surfaceY;
        }
      } else {
        const lx = dx * d.ux + dz * d.uz;
        const lz = -dx * d.uz + dz * d.ux;
        if (Math.abs(lx) <= d.halfL && Math.abs(lz) <= d.halfW) {
          if (bestDeckY === null || d.surfaceY > bestDeckY) bestDeckY = d.surfaceY;
        }
      }
    }
    return bestDeckY;
  };

  const constrainWalkPosition = (
    x: number,
    z: number,
    y: number
  ): { x: number; z: number } | null => {
    if (!bridgeSpec) return null;
    const b = bridgeSpec;
    if (y < b.baseY + 1.35) return null;
    const dx = x - b.midX;
    const dz = z - b.midZ;
    if (Math.abs(dx) > 62 || Math.abs(dz) > 42) return null;
    const lx = dx * b.ux + dz * b.uz;
    const lz = -dx * b.uz + dz * b.ux;
    if (lx < b.westFootX || lx > b.eastFootX) return null;
    const maxLz = 1.92;
    if (Math.abs(lz) > maxLz && Math.abs(lz) < 4.2) {
      const clampedLz = Math.sign(lz) * maxLz;
      return {
        x: b.midX + lx * b.ux - clampedLz * b.uz,
        z: b.midZ + lx * b.uz + clampedLz * b.ux,
      };
    }
    return null;
  };

  const setTimeOfDay = (time: HeroTimeOfDay) => {
    const neon = time === 'night' ? 1.55 : time === 'golden' ? 1.18 : 0.94;
    for (const m of neonList) m.color.setScalar(neon);
    const beacon = time === 'night' ? 2.2 : time === 'golden' ? 1.4 : 0.8;
    for (const m of beaconList) m.color.setRGB(beacon, 0.12 * beacon, 0.12 * beacon);
    for (const m of blueBeaconList) m.color.setRGB(0.18 * beacon, 0.45 * beacon, beacon);
    M.stained.emissiveIntensity = time === 'night' ? 1.25 : time === 'golden' ? 0.45 : 0.12;
    M.warmWindow.emissiveIntensity = time === 'night' ? 1.35 : time === 'golden' ? 0.5 : 0.04;
    M.glow.opacity = time === 'night' ? 0.85 : time === 'golden' ? 0.28 : 0.0;
  };
  setTimeOfDay('golden');

  return { setTimeOfDay, getWalkSurfaceY, constrainWalkPosition };
}
