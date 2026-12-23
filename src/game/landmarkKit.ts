/**
 * Shared drawing kit for Revere's landmark buildings: canvas textures, simple shapes, the street-facing
 * frame each building is drawn in, and the common materials. No downloads, everything is drawn in code.
 */
import * as THREE from 'three';
import type { BuildingData } from '../data/revereCity';
import { getFootprintElevationRange } from '../data/elevation';
import type { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';
// ---------------------------------------------------------------------------
// Procedural canvas textures (cached, zero network)
// ---------------------------------------------------------------------------
export const texCache = new Map<string, THREE.CanvasTexture>();

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

export function finishTex(c: HTMLCanvasElement, repeat: boolean): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
  }
  return tex;
}

export function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.max(0, Math.min(255, ((n >> 16) & 255) + amt));
  const g = Math.max(0, Math.min(255, ((n >> 8) & 255) + amt));
  const b = Math.max(0, Math.min(255, (n & 255) + amt));
  return `rgb(${r},${g},${b})`;
}

/** Running-bond brick tile representing 2.4m x 2.4m of wall. */
export function brickTexture(base: string, mortar: string): THREE.CanvasTexture {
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
export function stoneTexture(base: string): THREE.CanvasTexture {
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
export function slateTexture(base: string): THREE.CanvasTexture {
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
export function stainedGlassTexture(): THREE.CanvasTexture {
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

export interface SignOpts {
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
export function signTexture(text: string, o: SignOpts): THREE.CanvasTexture {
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

export function scoreboardTexture(): THREE.CanvasTexture {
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

export function northgatePylonTexture(): THREE.CanvasTexture {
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

export function flagTexture(): THREE.CanvasTexture {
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

export function glowTexture(): THREE.CanvasTexture {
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

export function stripedAwningTexture(a: string, b: string): THREE.CanvasTexture {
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
export function tiledBox(w: number, h: number, d: number, tile = 2.4): THREE.BoxGeometry {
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

export function scaleUV(g: THREE.BufferGeometry, s: number): void {
  const uv = g.getAttribute('uv') as THREE.BufferAttribute | undefined;
  if (!uv) return;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * s, uv.getY(i) * s);
}

/** Triangular gable prism (base width w, ridge height h) running along local Z. */
export function gablePrism(w: number, h: number, len: number, tile = 2.4): THREE.BufferGeometry {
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
export function pyramidRoof(w: number, h: number, d: number): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(1, h, 4, 1);
  g.rotateY(Math.PI / 4);
  g.scale(w / Math.SQRT2, 1, d / Math.SQRT2);
  g.translate(0, h / 2, 0);
  scaleUV(g, Math.max(w, d) / 2.4);
  return g;
}

export function put(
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
export function archOpening(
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

export interface Frame {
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
export function frameFor(b: BuildingData, prefer?: [number, number]): Frame {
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

export function frameGroup(fr: Frame): THREE.Group {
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
export function toWorld(cx: number, cz: number, rotY: number, lx: number, lz: number): [number, number] {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return [cx + lx * c + lz * s, cz - lx * s + lz * c];
}

export function addBoxCollider(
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
export function frontClearance(fr: Frame, roadGrid: RoadClearanceGrid): number {
  for (let d = 0.5; d <= 8; d += 0.5) {
    const [x, z] = toWorld(fr.cx, fr.cz, fr.rotY, 0, fr.depth / 2 + d);
    if (roadGrid.minCurbClearance(x, z) < 1.4) return d - 0.5;
  }
  return 8;
}

// ---------------------------------------------------------------------------
// Shared materials
// ---------------------------------------------------------------------------
export interface HeroMats {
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

export function texturedMat(
  map: THREE.Texture,
  roughness: number,
  extra: THREE.MeshStandardMaterialParameters = {}
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map, roughness, ...extra });
}

export function createMats(): HeroMats {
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
export function neonMat(tex: THREE.Texture, list: THREE.MeshBasicMaterial[]): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ map: tex, toneMapped: false });
  list.push(m);
  return m;
}
