import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { buildGarfieldField, onGarfieldField } from './garfieldField';
import { getTerrainHeight, onLevelGround, registerLevelTerracePad } from '../data/elevation';
import { isInsidePlayground } from './playgrounds';

export interface BasketballHoop {
  /** World-space center of the 10-foot (3.05m) orange rim */
  rimPos: THREE.Vector3;
  /** Outward unit vector pointing from backboard toward center court */
  inwardX: number;
  inwardZ: number;
  /** Backboard world-space plane center */
  boardPos: THREE.Vector3;
  /** Animated 3D net mesh for swish ripples */
  netMesh: THREE.Mesh;
  swishTimer: number;
}

export interface BasketballCourtDef {
  id: string;
  name: string;
  neighborhood: string;
  x: number;
  z: number;
  /** Full court length (meters, baseline to baseline) */
  length: number;
  /** Full court width (meters, sideline to sideline) */
  width: number;
  /** Orientation angle (radians) of the court length axis in world XZ: dir = (cos(angle), sin(angle)) */
  angle: number;
  surfaceColor: string;
  keyColor: string;
  apronColor: string;
}

export interface BuiltBasketballCourt extends BasketballCourtDef {
  /** Real-world graded terrace elevation (meters) of the court base */
  y: number;
  cosA: number;
  sinA: number;
  hoops: [BasketballHoop, BasketballHoop];
}

/**
 * The 12 real public outdoor basketball courts in Revere, MA — verified directly against
 * OpenStreetMap leisure=pitch polygons and MassGIS 2023 aerial orthophotos. A 13th, in Consiglia Della Russo
 * Park, stood on the outline of that park's playground; the map has no court there, see playgrounds.json.
 */
export const REVERE_BASKETBALL_COURTS: BasketballCourtDef[] = [
  {
    id: 'hill-park-east',
    name: 'Hill Park Courts · East',
    neighborhood: 'Harry Della Russo · Hill Park',
    x: -1693.5,
    z: 826.0,
    length: 27.4,
    width: 15.3,
    angle: (111.1 * Math.PI) / 180,
    surfaceColor: '#4a6274',
    keyColor: '#3a5060',
    apronColor: '#47684b',
  },
  {
    id: 'hill-park-west',
    name: 'Hill Park Courts · West',
    neighborhood: 'Harry Della Russo · Hill Park',
    x: -1710.4,
    z: 819.5,
    length: 27.4,
    width: 15.3,
    angle: (111.0 * Math.PI) / 180,
    surfaceColor: '#4a6274',
    keyColor: '#3a5060',
    apronColor: '#47684b',
  },
  {
    id: 'fredericks-park',
    name: 'Fredericks Park Court',
    neighborhood: 'Beachmont · Everard St',
    x: 323.9,
    z: 2733.9,
    length: 28.5,
    width: 15.8,
    angle: (132.8 * Math.PI) / 180,
    surfaceColor: '#2f5a87',
    keyColor: '#a63932',
    apronColor: '#8d3e37',
  },
  {
    id: 'harmon-park',
    name: 'Oak Island · Harmon Park Court',
    neighborhood: 'Oak Island · Dashwood St',
    x: 893.6,
    z: -591.1,
    length: 28.0,
    width: 15.8,
    angle: (-58.3 * Math.PI) / 180,
    surfaceColor: '#2c6854',
    keyColor: '#2a5680',
    apronColor: '#455159',
  },
  {
    id: 'louis-pasteur-park',
    name: 'Louis Pasteur Park Court',
    neighborhood: 'Beachmont · George Ave',
    x: 686.8,
    z: 2317.5,
    length: 26.2,
    width: 15.2,
    angle: (-161.4 * Math.PI) / 180,
    surfaceColor: '#355c7d',
    keyColor: '#9b3c32',
    apronColor: '#4a525a',
  },
  {
    id: 'gibson-park',
    name: 'Gibson Park Waterfront Court',
    neighborhood: 'Point of Pines · Hayes Ave',
    x: 2107.4,
    z: -2433.7,
    length: 26.0,
    width: 15.2,
    angle: (-2.6 * Math.PI) / 180,
    surfaceColor: '#2d6282',
    keyColor: '#2c6b4d',
    apronColor: '#4b5961',
  },
  {
    id: 'whelan-sba-park',
    name: 'Whelan / SBA School Court',
    neighborhood: 'West Revere · Newhall St',
    x: -1981.0,
    z: 41.8,
    length: 28.2,
    width: 15.8,
    angle: (26.8 * Math.PI) / 180,
    surfaceColor: '#2b5582',
    keyColor: '#1f3a5c',
    apronColor: '#4d535c',
  },
  {
    id: 'garfield-community',
    name: 'Garfield Ave Park Court',
    neighborhood: 'Beachmont · Garfield Ave',
    x: -245.0,
    z: 2049.0,
    length: 28.1,
    width: 15.8,
    angle: (-143.4 * Math.PI) / 180,
    surfaceColor: '#315285',
    keyColor: '#9b3a34',
    apronColor: '#474c58',
  },
  {
    id: 'garfield-school',
    name: 'Garfield School Yard Court',
    neighborhood: 'Beachmont · Garfield Ave',
    x: 162.5,
    z: 1855.4,
    length: 26.0,
    width: 15.2,
    angle: (84.7 * Math.PI) / 180,
    surfaceColor: '#305d7c',
    keyColor: '#2f6a4f',
    apronColor: '#555c63',
  },
  {
    id: 'central-broadway',
    name: 'Central Revere Park Court',
    neighborhood: 'Broadway · Central Revere',
    x: -1267.1,
    z: 280.6,
    length: 26.8,
    width: 15.2,
    angle: (-71.7 * Math.PI) / 180,
    surfaceColor: '#2d5885',
    keyColor: '#8d3c34',
    apronColor: '#4c545c',
  },
  {
    id: 'lincoln-park',
    name: 'Lincoln / West Revere Court',
    neighborhood: 'West Revere · Tuckerman St',
    x: -1660.3,
    z: 455.9,
    length: 26.8,
    width: 15.8,
    angle: (-74.2 * Math.PI) / 180,
    surfaceColor: '#2f684e',
    keyColor: '#963b32',
    apronColor: '#535a5e',
  },
  {
    id: 'north-revere-court',
    name: 'North Revere Park Court',
    neighborhood: 'North Revere · Salem St',
    x: -958.7,
    z: -762.4,
    length: 27.1,
    width: 15.2,
    angle: (134.4 * Math.PI) / 180,
    surfaceColor: '#2e5d84',
    keyColor: '#385168',
    apronColor: '#4f575d',
  },
];

export interface TennisCourtDef {
  id: string;
  name: string;
  neighborhood: string;
  x: number;
  z: number;
  length: number;
  width: number;
  angle: number;
  /** Optional paired court slab overrides so adjacent courts sit flush without Z-fighting */
  slabLength?: number;
  slabWidth?: number;
}

export interface BuiltTennisCourt extends TennisCourtDef {
  /** Real-world graded terrace elevation (meters) of the court base */
  y: number;
  cosA: number;
  sinA: number;
  /** What the fences behind the baselines at -x and +x are made of, where there are any. Whoever plays looks past theirs. */
  fences: readonly (readonly THREE.Material[])[];
}

// Exact ITF regulation doubles tennis court dimensions: 23.77m × 10.97m
export const REVERE_TENNIS_COURTS: TennisCourtDef[] = [
  // Gibson Park's 4 real waterfront tennis courts
  { id: 'gibson-tennis-1', name: 'Gibson Park Tennis · Court 1', neighborhood: 'Point of Pines · Gibson Park', x: 2103.3, z: -2405.6, length: 23.77, width: 10.97, angle: (88.1 * Math.PI) / 180, slabWidth: 14.5 },
  { id: 'gibson-tennis-2', name: 'Gibson Park Tennis · Court 2', neighborhood: 'Point of Pines · Gibson Park', x: 2118.0, z: -2406.1, length: 23.77, width: 10.97, angle: (87.8 * Math.PI) / 180, slabWidth: 14.5 },
  { id: 'gibson-tennis-3', name: 'Gibson Park Tennis · Court 3', neighborhood: 'Point of Pines · Gibson Park', x: 2114.5, z: -2359.2, length: 23.77, width: 10.97, angle: (91.9 * Math.PI) / 180 },
  { id: 'gibson-tennis-4', name: 'Gibson Park Tennis · Court 4', neighborhood: 'Point of Pines · Gibson Park', x: 2132.7, z: -2358.4, length: 23.77, width: 10.97, angle: (92.2 * Math.PI) / 180 },
  // Hill Park's 2 real lighted tennis courts right beside the basketball courts (14.6m center spacing)
  { id: 'hill-park-tennis-1', name: 'Hill Park Tennis · North', neighborhood: 'Harry Della Russo · Hill Park', x: -1664.0, z: 828.9, length: 23.77, width: 10.97, angle: (20.8 * Math.PI) / 180, slabLength: 31.6, slabWidth: 14.4 },
  { id: 'hill-park-tennis-2', name: 'Hill Park Tennis · South', neighborhood: 'Harry Della Russo · Hill Park', x: -1668.8, z: 842.7, length: 23.77, width: 10.97, angle: (20.8 * Math.PI) / 180, slabLength: 31.6, slabWidth: 14.4 },
  // North Revere's 2 tennis courts
  { id: 'north-revere-tennis-1', name: 'North Revere Tennis · West', neighborhood: 'North Revere · Curtis Park', x: -2169.6, z: -2323.5, length: 23.77, width: 10.97, angle: (127.2 * Math.PI) / 180, slabWidth: 14.4 },
  { id: 'north-revere-tennis-2', name: 'North Revere Tennis · East', neighborhood: 'North Revere · Curtis Park', x: -2157.8, z: -2314.8, length: 23.77, width: 10.97, angle: (127.0 * Math.PI) / 180, slabWidth: 14.4 },
];

interface BaseballFieldDef {
  name: string;
  x: number;
  z: number;
  radius: number;
  /** Direction from home plate toward center field (radians in XZ) */
  angle: number;
}

const REVERE_BASEBALL_FIELDS: BaseballFieldDef[] = [
  { name: 'Fredericks South Diamond', x: 283.5, z: 2856.9, radius: 32, angle: -Math.PI * 0.48 },
  { name: 'Fredericks West Diamond', x: 198.2, z: 2884.8, radius: 31, angle: -Math.PI * 0.35 },
  { name: 'Gibson Park Diamond', x: 2063.0, z: -2343.9, radius: 38, angle: -Math.PI * 0.45 },
  { name: 'C. Della Russo Diamond', x: 18.7, z: 224.0, radius: 34, angle: Math.PI * 0.48 },
  { name: 'Harmon / Oak Island Diamond', x: 874.0, z: -644.0, radius: 36, angle: -Math.PI * 0.18 },
  { name: 'Curtis Park West Diamond', x: -2379.5, z: -1034.6, radius: 36, angle: -Math.PI * 0.62 },
  { name: 'Curtis Park North Diamond', x: -2298.6, z: -1081.9, radius: 36, angle: Math.PI * 0.92 },
  { name: 'Curtis Park South Diamond', x: -2283.9, z: -1009.4, radius: 35, angle: -Math.PI * 0.08 },
  { name: 'Costa Park Diamond', x: -977.6, z: 1569.1, radius: 32, angle: -Math.PI * 0.38 },
  { name: 'Erricola / Pomona Diamond', x: -805.1, z: 451.0, radius: 42, angle: Math.PI * 0.02 },
  { name: 'Whelan Park Diamond', x: -1975.0, z: -37.4, radius: 36, angle: Math.PI * 0.58 },
];

// Harry Della Russo Stadium at Hill Park (400m oval track + striped football/soccer field)
const DELLA_RUSSO_STADIUM = {
  x: -1676.0,
  z: 896.0,
  length: 148.0,
  width: 78.0,
  angle: (20.2 * Math.PI) / 180,
};

let sportsTerracePadsRegistered = false;

/**
 * Registers level graded terrain pads for all 12 basketball courts, 8 tennis courts,
 * 11 baseball diamonds, and Harry Della Russo Stadium so sports surfaces sit dead-level
 * at their real-world Revere elevation. Must be called before terrain mesh & world build.
 */
export function registerSportsTerracePads(): void {
  if (sportsTerracePadsRegistered) return;
  sportsTerracePadsRegistered = true;
  for (const c of REVERE_BASKETBALL_COURTS) {
    registerLevelTerracePad(c.x, c.z, c.length + 5.0, c.width + 5.0, c.angle, 12.0);
  }
  for (const t of REVERE_TENNIS_COURTS) {
    registerLevelTerracePad(
      t.x,
      t.z,
      (t.slabLength ?? 31.6) + 8.0,
      (t.slabWidth ?? 15.8) + 8.0,
      t.angle,
      16.0
    );
  }
  for (const b of REVERE_BASEBALL_FIELDS) {
    registerLevelTerracePad(b.x, b.z, b.radius * 1.9, b.radius * 1.9, b.angle, 14.0);
  }
  registerLevelTerracePad(
    DELLA_RUSSO_STADIUM.x,
    DELLA_RUSSO_STADIUM.z,
    DELLA_RUSSO_STADIUM.length + 24.0,
    DELLA_RUSSO_STADIUM.width + 38.0,
    DELLA_RUSSO_STADIUM.angle,
    18.0
  );
}

/**
 * Returns true if (x, z) is on or immediately bordering any of Revere's 12 playable basketball courts
 * (used to prevent legacy closed OSM fence cages from blocking pedestrian walk-on access!).
 */
export function isNearBasketballCourt(x: number, z: number, pad = 5.5): boolean {
  for (const c of REVERE_BASKETBALL_COURTS) {
    const dx = x - c.x;
    const dz = z - c.z;
    const ca = Math.cos(-c.angle);
    const sa = Math.sin(-c.angle);
    const lx = dx * ca - dz * sa;
    const lz = dx * sa + dz * ca;
    if (Math.abs(lx) < c.length * 0.5 + pad + 2.5 && Math.abs(lz) < c.width * 0.5 + pad + 2.0) {
      return true;
    }
  }
  return false;
}

/**
 * Returns true if (x, z) is on or immediately bordering any of Revere's 8 playable tennis courts.
 */
export function isNearTennisCourt(x: number, z: number, pad = 4.5): boolean {
  for (const t of REVERE_TENNIS_COURTS) {
    const dx = x - t.x;
    const dz = z - t.z;
    const ca = Math.cos(-t.angle);
    const sa = Math.sin(-t.angle);
    const lx = dx * ca - dz * sa;
    const lz = dx * sa + dz * ca;
    const hl = (t.slabLength ?? 31.6) * 0.5;
    const hw = (t.slabWidth ?? 15.8) * 0.5;
    if (Math.abs(lx) < hl + pad && Math.abs(lz) < hw + pad) {
      return true;
    }
  }
  return false;
}

/**
 * Returns true if world (x, z) falls inside ANY real Revere basketball court, tennis court,
 * baseball field, playground, or Harry Della Russo Stadium (with extra padding).
 * Used by the tree builder so trees NEVER grow inside courts or athletic fields!
 */
export function isInsideAthleticArea(x: number, z: number, pad = 4.0): boolean {
  if (isInsidePlayground(x, z, pad)) return true;
  if (onGarfieldField(x, z, pad)) return true;
  if (isNearBasketballCourt(x, z, pad)) return true;
  if (isNearTennisCourt(x, z, pad)) return true;
  for (const b of REVERE_BASEBALL_FIELDS) {
    const d = Math.hypot(x - b.x, z - b.z);
    if (d < b.radius + pad + 3.0) return true;
  }
  {
    const s = DELLA_RUSSO_STADIUM;
    const dx = x - s.x;
    const dz = z - s.z;
    const ca = Math.cos(-s.angle);
    const sa = Math.sin(-s.angle);
    const lx = dx * ca - dz * sa;
    const lz = dx * sa + dz * ca;
    if (Math.abs(lx) < s.length * 0.5 + pad + 6 && Math.abs(lz) < s.width * 0.5 + pad + 6) {
      return true;
    }
  }
  return false;
}

/**
 * High-resolution 1024x512 painted outdoor acrylic basketball court texture using
 * EXACT world-meter-to-pixel mapping so 3PT arcs (6.45m centered on the exact rim),
 * free-throw circles (1.83m), keys (5.8m x 4.9m), and center circle are true circles!
 */
function createBasketballCourtTexture(
  surfaceHex: string,
  keyHex: string,
  apronHex: string,
  courtL: number,
  courtW: number,
  apronL: number,
  apronW: number,
  rimInsetM: number
): THREE.CanvasTexture {
  const W = 1024;
  const H = Math.max(512, Math.round((apronW / apronL) * W));
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;

  const px = (m: number) => (m / apronL) * W;
  const py = (m: number) => (m / apronW) * H;
  // Because H/W == apronW/apronL, pxPerM is uniform in both X and Y -> ZERO squashed ellipses!
  const pxU = W / apronL;

  // Outer painted apron
  ctx.fillStyle = apronHex;
  ctx.fillRect(0, 0, W, H);

  // Main court playing floor inset cleanly inside apron
  const padX = px((apronL - courtL) * 0.5);
  const padY = py((apronW - courtW) * 0.5);
  const cw = px(courtL);
  const ch = py(courtW);
  ctx.fillStyle = surfaceHex;
  ctx.fillRect(padX, padY, cw, ch);

  // Authentic outdoor paint grit & subtle sun-faded scuff variation
  let seed = surfaceHex.charCodeAt(1) * 997 + keyHex.charCodeAt(2) * 311;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 6500; i++) {
    const gx = rand() * W;
    const gy = rand() * H;
    const bright = rand() > 0.5;
    ctx.fillStyle = bright ? 'rgba(255,255,255,0.032)' : 'rgba(0,0,0,0.042)';
    ctx.fillRect(gx, gy, 2 + rand() * 3, 2 + rand() * 3);
  }

  // Exact NBA regulation key (5.8m long × 4.9m wide), FT circle (r=1.83m), and center circle (r=1.83m)
  const keyLen = 5.8 * pxU;
  const keyH = 4.9 * pxU;
  const keyY = (H - keyH) * 0.5;
  ctx.fillStyle = keyHex;
  ctx.fillRect(padX, keyY, keyLen, keyH);
  ctx.fillRect(W - padX - keyLen, keyY, keyLen, keyH);

  const midX = W * 0.5;
  const midY = H * 0.5;
  const centerR = 1.83 * pxU;
  ctx.beginPath();
  ctx.arc(midX, midY, centerR, 0, Math.PI * 2);
  ctx.fillStyle = keyHex;
  ctx.fill();

  // Crisp regulation white painted lines (approx 5cm scaled smoothly)
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.94)';
  ctx.lineWidth = Math.max(3.5, 0.065 * pxU);
  ctx.lineJoin = 'miter';

  // Outer boundary
  ctx.strokeRect(padX, padY, cw, ch);

  // Half-court line & center jump circles
  ctx.beginPath();
  ctx.moveTo(midX, padY);
  ctx.lineTo(midX, H - padY);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(midX, midY, centerR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(midX, midY, 0.61 * pxU, 0, Math.PI * 2);
  ctx.stroke();

  // NBA regulation 3-point line: 7.24m (23'9") circular arc centered on the exact 3D rim + 6.71m (22') straight corners!
  // With 1.58m rim inset, top of 3PT arc sits at 8.82m from baseline — 1.19m (4 ft) cleanly past the 7.63m FT circle!
  const ftRadius = 1.83 * pxU;
  const threeM = 7.24;
  const threeR = threeM * pxU;
  const rimOffX = rimInsetM * pxU;
  const cornerDistM = Math.min(courtW * 0.5 - 0.90, 6.71);
  const cornerDy = cornerDistM * pxU;
  const arcHalfAng = Math.asin(Math.min(0.99, cornerDistM / threeM));
  const arcJoinDx = Math.cos(arcHalfAng) * threeR;

  const drawEnd = (endSign: -1 | 1) => {
    const baseX = endSign < 0 ? padX : W - padX;
    const inDir = -endSign;
    const rimX = baseX + inDir * rimOffX;
    const keyX = endSign < 0 ? padX : baseX - keyLen;
    const ftX = baseX + inDir * keyLen;

    // Painted key rectangle
    ctx.strokeRect(keyX, keyY, keyLen, keyH);
    // Free-throw outer solid semicircle
    ctx.beginPath();
    ctx.arc(ftX, midY, ftRadius, inDir > 0 ? -Math.PI * 0.5 : Math.PI * 0.5, inDir > 0 ? Math.PI * 0.5 : Math.PI * 1.5);
    ctx.stroke();
    // Free-throw inner dashed semicircle
    ctx.save();
    ctx.setLineDash([8, 8]);
    ctx.beginPath();
    ctx.arc(ftX, midY, ftRadius, inDir > 0 ? Math.PI * 0.5 : -Math.PI * 0.5, inDir > 0 ? Math.PI * 1.5 : Math.PI * 0.5);
    ctx.stroke();
    ctx.restore();

    // Restricted area arc (1.22m radius centered on rim)
    ctx.beginPath();
    ctx.arc(rimX, midY, 1.22 * pxU, inDir > 0 ? -Math.PI * 0.5 : Math.PI * 0.5, inDir > 0 ? Math.PI * 0.5 : Math.PI * 1.5);
    ctx.stroke();

    // True circular 3-point arc + straight corner sidelines
    ctx.beginPath();
    ctx.moveTo(baseX, midY - cornerDy);
    ctx.lineTo(rimX + inDir * arcJoinDx, midY - cornerDy);
    if (inDir > 0) {
      ctx.arc(rimX, midY, threeR, -arcHalfAng, arcHalfAng, false);
    } else {
      ctx.arc(rimX, midY, threeR, Math.PI + arcHalfAng, Math.PI - arcHalfAng, true);
    }
    ctx.lineTo(baseX, midY + cornerDy);
    ctx.stroke();

    // Lane hash marks
    for (const frac of [0.35, 0.52, 0.68, 0.84]) {
      const hx = baseX + inDir * keyLen * frac;
      ctx.beginPath();
      ctx.moveTo(hx, keyY - 0.22 * pxU);
      ctx.lineTo(hx, keyY);
      ctx.moveTo(hx, keyY + keyH);
      ctx.lineTo(hx, keyY + keyH + 0.22 * pxU);
      ctx.stroke();
    }
  };

  drawEnd(-1);
  drawEnd(1);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 12;
  return tex;
}

/**
 * Exact ITF regulation outdoor tennis court texture (23.77m × 10.97m doubles outer box,
 * 8.23m singles sidelines, 6.40m service lines from net, center service line & baseline hash marks)
 * painted with uniform meter-to-pixel scale inside the actual slab dimensions (e.g. 31.6m × 15.8m).
 */
function createTennisCourtTexture(
  slabL: number,
  slabW: number,
  courtL = 23.77,
  courtW = 10.97,
  innerHex = '#486c86',
  apronHex = '#43694a'
): THREE.CanvasTexture {
  const W = 1024;
  const H = Math.max(400, Math.round((slabW / slabL) * W));
  const c = document.createElement('canvas');
  c.width = Math.round(W * 0.5);
  c.height = Math.round(H * 0.5);
  const ctx = c.getContext('2d')!;
  ctx.scale(0.5, 0.5);
  const pxU = W / slabL;

  // Forest-green acrylic runback apron (matches real Revere Hill Park & Gibson Park hardcourts!)
  ctx.fillStyle = apronHex;
  ctx.fillRect(0, 0, W, H);

  const cw = courtL * pxU;
  const ch = courtW * pxU;
  const px = (W - cw) * 0.5;
  const py = (H - ch) * 0.5;

  // Inner slate-blue / US Open acrylic court
  ctx.fillStyle = innerHex;
  ctx.fillRect(px, py, cw, ch);

  // Subtle hardcourt sand-acrylic micro-grain
  let seed = Math.round(slabL * 100 + slabW * 13);
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let i = 0; i < 4200; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.036)';
    ctx.fillRect(rand() * W, rand() * H, 2 + rand() * 2, 2 + rand() * 2);
  }

  ctx.strokeStyle = 'rgba(248, 250, 252, 0.94)';
  ctx.lineWidth = Math.max(2.6, 0.065 * pxU);

  // Regulation doubles boundary (23.77m × 10.97m)
  ctx.strokeRect(px, py, cw, ch);

  // Singles sidelines (exact 1.37m doubles alley inside each edge -> 8.23m singles court)
  const alley = 1.37 * pxU;
  ctx.beginPath();
  ctx.moveTo(px, py + alley);
  ctx.lineTo(W - px, py + alley);
  ctx.moveTo(px, H - py - alley);
  ctx.lineTo(W - px, H - py - alley);

  // Service lines (exact 6.40m from the net line on both sides)
  const midX = W * 0.5;
  const midY = H * 0.5;
  const srvDist = 6.40 * pxU;
  ctx.moveTo(midX - srvDist, py + alley);
  ctx.lineTo(midX - srvDist, H - py - alley);
  ctx.moveTo(midX + srvDist, py + alley);
  ctx.lineTo(midX + srvDist, H - py - alley);

  // Center service line
  ctx.moveTo(midX - srvDist, midY);
  ctx.lineTo(midX + srvDist, midY);

  // Baseline center hash marks (10cm inward ticks)
  ctx.moveTo(px, midY);
  ctx.lineTo(px + 0.18 * pxU, midY);
  ctx.moveTo(W - px, midY);
  ctx.lineTo(W - px - 0.18 * pxU, midY);

  // Center net line under net
  ctx.moveTo(midX, py - 0.28 * pxU);
  ctx.lineTo(midX, H - py + 0.28 * pxU);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 12;
  return tex;
}

/** Baseball diamond texture (lush mowed outfield grass + terracotta-brown clay infield + bases & chalk foul lines). */
function createBaseballFieldTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, S, S);

  // Fan-shaped mowed outfield grass sector
  const hx = S * 0.16;
  const hy = S * 0.5;
  const outR = S * 0.78;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(hx, hy);
  ctx.arc(hx, hy, outR, -Math.PI * 0.26, Math.PI * 0.26);
  ctx.closePath();
  ctx.clip();

  ctx.fillStyle = '#3b7333';
  ctx.fillRect(0, 0, S, S);
  // Subtle alternating mowed outfield stripes!
  ctx.fillStyle = 'rgba(255, 255, 255, 0.055)';
  for (let x = 0; x < S; x += 28) {
    ctx.fillRect(x, 0, 14, S);
  }
  // Warning track dirt strip along outfield fence
  ctx.strokeStyle = '#9e7652';
  ctx.lineWidth = 18;
  ctx.beginPath();
  ctx.arc(hx, hy, outR - 6, -Math.PI * 0.26, Math.PI * 0.26);
  ctx.stroke();
  ctx.restore();

  // Clay/sandstone skinned infield arc
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(hx - 14, hy);
  ctx.arc(hx, hy, S * 0.34, -Math.PI * 0.265, Math.PI * 0.265);
  ctx.closePath();
  ctx.fillStyle = '#b6895c';
  ctx.fill();
  ctx.restore();

  // Inner mowed grass diamond inside basepaths
  const baseDist = S * 0.19;
  const c1x = hx + baseDist * Math.SQRT1_2;
  const c1y = hy + baseDist * Math.SQRT1_2;
  const c2x = hx + baseDist * Math.SQRT2;
  const c2y = hy;
  const c3x = hx + baseDist * Math.SQRT1_2;
  const c3y = hy - baseDist * Math.SQRT1_2;

  ctx.beginPath();
  ctx.moveTo(hx + 22, hy);
  ctx.lineTo(c1x, c1y - 16);
  ctx.lineTo(c2x - 16, c2y);
  ctx.lineTo(c3x, c3y + 16);
  ctx.closePath();
  ctx.fillStyle = '#437c39';
  ctx.fill();

  // Pitcher's mound clay circle + white rubber
  const mx = hx + baseDist * 0.72;
  ctx.beginPath();
  ctx.arc(mx, hy, 12, 0, Math.PI * 2);
  ctx.fillStyle = '#b48557';
  ctx.fill();
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(mx - 1.5, hy - 5, 3, 10);

  // Crisp white chalk foul lines
  ctx.strokeStyle = 'rgba(248, 250, 252, 0.9)';
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(hx, hy);
  ctx.lineTo(hx + Math.cos(-Math.PI * 0.25) * outR, hy + Math.sin(-Math.PI * 0.25) * outR);
  ctx.moveTo(hx, hy);
  ctx.lineTo(hx + Math.cos(Math.PI * 0.25) * outR, hy + Math.sin(Math.PI * 0.25) * outR);
  ctx.stroke();

  // Crisp white bases & home plate
  ctx.fillStyle = '#ffffff';
  for (const [bx, by] of [[hx, hy], [c1x, c1y], [c2x, c2y], [c3x, c3y]]) {
    ctx.fillRect(bx - 4, by - 4, 8, 8);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Harry Della Russo Stadium texture (terracotta red 400m oval track + striped football/soccer field). */
function createStadiumTrackTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.scale(0.5, 0.5);
  ctx.clearRect(0, 0, W, H);

  const drawPill = (padX: number, padY: number, fill: string, stroke?: string, lw = 2) => {
    const x0 = padX;
    const y0 = padY;
    const w = W - padX * 2;
    const h = H - padY * 2;
    const r = h * 0.5;
    ctx.beginPath();
    ctx.moveTo(x0 + r, y0);
    ctx.lineTo(x0 + w - r, y0);
    ctx.arc(x0 + w - r, y0 + r, r, -Math.PI * 0.5, Math.PI * 0.5);
    ctx.lineTo(x0 + r, y0 + h);
    ctx.arc(x0 + r, y0 + r, r, Math.PI * 0.5, Math.PI * 1.5);
    ctx.closePath();
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fill();
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.stroke();
    }
  };

  // Red rubberized 400m running track + lane markings
  drawPill(16, 16, '#a54334', '#f8fafc', 3);
  for (let lane = 1; lane <= 5; lane++) {
    drawPill(16 + lane * 11, 16 + lane * 11, '', 'rgba(255,255,255,0.45)', 1.5);
  }
  // Inner lush green stadium field
  drawPill(82, 82, '#357435', '#f8fafc', 3);

  // Football / soccer pitch rectangle with alternating turf stripes & crisp white yard lines
  const fx = 195;
  const fy = 114;
  const fw = W - fx * 2;
  const fh = H - fy * 2;
  const yardCols = 12; // 2 endzones + 10 x 10-yard bands
  const bandW = fw / yardCols;
  for (let i = 0; i < yardCols; i++) {
    if (i === 0 || i === yardCols - 1) {
      ctx.fillStyle = '#1e3a6e'; // Revere Patriots blue endzones!
    } else {
      ctx.fillStyle = i % 2 === 0 ? '#377c37' : '#2f6d31';
    }
    ctx.fillRect(fx + i * bandW, fy, bandW, fh);
  }
  ctx.strokeStyle = 'rgba(255,255,255,0.92)';
  ctx.lineWidth = 3;
  ctx.strokeRect(fx, fy, fw, fh);
  for (let i = 1; i < yardCols; i++) {
    const x = fx + i * bandW;
    ctx.beginPath();
    ctx.moveTo(x, fy);
    ctx.lineTo(x, fy + fh);
    ctx.stroke();
  }
  // Midfield circle
  ctx.beginPath();
  ctx.arc(W * 0.5, H * 0.5, 30, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 12;
  return tex;
}

/** Alpha-cutout white nylon diamond basketball net texture. */
function createBasketNetTexture(): THREE.CanvasTexture {
  const W = 128;
  const H = 64;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = '#f8fafc';
  ctx.lineWidth = 2.6;
  const cols = 10;
  const step = W / cols;
  for (let i = -2; i <= cols + 2; i++) {
    const x0 = i * step;
    ctx.beginPath();
    ctx.moveTo(x0, 0);
    ctx.lineTo(x0 + step * 2.1, H);
    ctx.moveTo(x0 + step * 2.1, 0);
    ctx.lineTo(x0, H);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/** Alpha-cutout outdoor backboard with clear acrylic tint, white frame & bright orange-red shooter's box. */
function createBackboardTexture(): THREE.CanvasTexture {
  const W = 256;
  const H = 160;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#eef2f6';
  ctx.fillRect(0, 0, W, H);
  // Subtle brushed acrylic outdoor sheen
  const g = ctx.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, 'rgba(255,255,255,0.65)');
  g.addColorStop(0.5, 'rgba(218,228,238,0.4)');
  g.addColorStop(1, 'rgba(200,212,224,0.6)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);
  // Bold perimeter border
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 9;
  ctx.strokeRect(5, 5, W - 10, H - 10);
  // Regulation shooter's square
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 7;
  ctx.strokeRect(W * 0.5 - 38, H - 68, 76, 54);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Chain-link fence alpha texture for court backstop fences & baseball backstops. */
function createCourtFenceTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, S, S);
  ctx.strokeStyle = 'rgba(205, 214, 222, 0.85)';
  ctx.lineWidth = 2.0;
  const step = 16;
  for (let i = -S; i <= S * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + S, S);
    ctx.moveTo(i + S, 0);
    ctx.lineTo(i, S);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

export interface ParksAndCourtsResult {
  group: THREE.Group;
  courts: BuiltBasketballCourt[];
  tennisCourts: BuiltTennisCourt[];
  updateNets: (dt: number) => void;
}

/**
 * Recreates all 12 verified Revere outdoor basketball courts, 8 tennis courts,
 * 11 baseball/softball diamonds, and Harry Della Russo Stadium in detailed 3D!
 */
export function buildRevereParksAndCourts(
  parent: THREE.Group,
  lampGlowMat: THREE.MeshBasicMaterial
): ParksAndCourtsResult {
  const group = new THREE.Group();
  const builtCourts: BuiltBasketballCourt[] = [];
  const builtTennisCourts: BuiltTennisCourt[] = [];

  // Shared materials & geometries across all courts (fast mobile WebGL!)
  const poleMat = new THREE.MeshStandardMaterial({ color: 0x262c33, roughness: 0.45, metalness: 0.72 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0xb9b4a8, roughness: 0.9, metalness: 0.04 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xea580c, roughness: 0.35, metalness: 0.65 });
  const boardMat = new THREE.MeshStandardMaterial({
    map: createBackboardTexture(),
    roughness: 0.25,
    metalness: 0.12,
  });
  const netTex = createBasketNetTexture();
  const netMat = new THREE.MeshStandardMaterial({
    map: netTex,
    transparent: true,
    alphaTest: 0.25,
    side: THREE.DoubleSide,
    roughness: 0.85,
  });
  const fenceTex = createCourtFenceTexture();
  const fenceMat = new THREE.MeshStandardMaterial({
    map: fenceTex,
    transparent: true,
    alphaTest: 0.3,
    side: THREE.DoubleSide,
    roughness: 0.55,
    metalness: 0.55,
  });
  const benchWoodMat = new THREE.MeshStandardMaterial({ color: 0x7c5132, roughness: 0.85 });
  const benchLegMat = new THREE.MeshStandardMaterial({ color: 0x22272c, roughness: 0.5, metalness: 0.65 });

  const poleGeom = new THREE.CylinderGeometry(0.092, 0.112, 3.68, 10);
  const armGeom = new THREE.BoxGeometry(2.04, 0.12, 0.12);
  const braceGeom = new THREE.BoxGeometry(1.36, 0.08, 0.08);
  const boardGeom = new THREE.BoxGeometry(0.08, 1.08, 1.84);
  const rimGeom = new THREE.TorusGeometry(0.23, 0.018, 8, 18);
  rimGeom.rotateX(Math.PI / 2);
  const netGeom = new THREE.CylinderGeometry(0.225, 0.135, 0.44, 12, 1, true);

  // Cache court textures by color palette key
  const courtTexCache = new Map<string, THREE.CanvasTexture>();

  registerSportsTerracePads();
  for (const def of REVERE_BASKETBALL_COURTS) {
    const courtY = getTerrainHeight(def.x, def.z);
    const cg = new THREE.Group();
    cg.position.set(def.x, courtY, def.z);
    // In Three.js, rotating by -def.angle around Y aligns local +X to (cos(angle), 0, sin(angle))!
    cg.rotation.y = -def.angle;

    const apronL = def.length + 4.4;
    const apronW = def.width + 2.6;
    const rimInsetM = 1.58; // regulation 5'2" rim center inside baseline: baseX (length/2 + 0.78) - rimLocalX (2.36)
    const texKey = `${def.surfaceColor}|${def.keyColor}|${def.apronColor}|${def.length.toFixed(1)}|${def.width.toFixed(1)}`;
    let courtTex = courtTexCache.get(texKey);
    if (!courtTex) {
      courtTex = createBasketballCourtTexture(
        def.surfaceColor,
        def.keyColor,
        def.apronColor,
        def.length,
        def.width,
        apronL,
        apronW,
        rimInsetM
      );
      courtTexCache.set(texKey, courtTex);
    }

    // Raised crisp acrylic court slab (top at +0.11m, deep concrete skirt downward to -0.39m so slopes never gap!)
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(apronL, 0.50, apronW),
      new THREE.MeshStandardMaterial({
        map: courtTex,
        roughness: 0.84,
        metalness: 0.04,
      })
    );
    floor.position.y = -0.14;
    floor.receiveShadow = true;
    cg.add(floor);

    const cosA = Math.cos(def.angle);
    const sinA = Math.sin(def.angle);

    // Build BOTH regulation 10-foot (3.05m) outdoor gooseneck hoops with true 4ft backboard / 5'2" rim overhang!
    const buildHoop = (endSign: -1 | 1): BasketballHoop => {
      // endSign = -1 is at local x = -length/2 (facing +X inward); +1 is at +length/2 (facing -X inward)
      const baseX = endSign * (def.length * 0.5 + 0.78);
      const inwardLocal = -endSign;
      const hg = new THREE.Group();
      hg.position.set(baseX, 0.11, 0);

      // Concrete footing pad
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.66, 0.12, 0.66), padMat);
      foot.position.y = 0.06;
      hg.add(foot);

      // Vertical heavy outdoor pole
      const pole = new THREE.Mesh(poleGeom, poleMat);
      pole.position.y = 1.84;
      pole.castShadow = true;
      hg.add(pole);

      // Heavy gooseneck horizontal extension arm + diagonal steel brace strut toward court
      const arm = new THREE.Mesh(armGeom, poleMat);
      arm.position.set(inwardLocal * 1.00, 3.42, 0);
      arm.castShadow = true;
      hg.add(arm);

      const brace = new THREE.Mesh(braceGeom, poleMat);
      brace.position.set(inwardLocal * 0.56, 2.94, 0);
      brace.rotation.z = inwardLocal * 0.72;
      brace.castShadow = true;
      hg.add(brace);

      // Backboard positioned 1.22m (4 ft) inside baseline (2.00m from pole)
      const boardLocalX = inwardLocal * 2.00;
      const board = new THREE.Mesh(boardGeom, boardMat);
      board.position.set(boardLocalX, 3.42, 0);
      board.castShadow = true;
      hg.add(board);

      // Orange regulation 10-foot (3.05m above court top) steel rim centered 1.58m inside baseline
      const rimLocalX = boardLocalX + inwardLocal * 0.36;
      const rim = new THREE.Mesh(rimGeom, rimMat);
      rim.position.set(rimLocalX, 3.05, 0);
      hg.add(rim);

      // 3D white nylon net (origin at top of net so swish scaling ripples downward!)
      const net = new THREE.Mesh(netGeom, netMat);
      net.position.set(rimLocalX, 3.05 - 0.22, 0);
      net.userData.dynamic = true;
      hg.add(net);

      cg.add(hg);

      // Compute exact world-space rim & backboard coordinates
      const rimWorldLocalX = baseX + rimLocalX;
      const boardWorldLocalX = baseX + boardLocalX;
      const rimPos = new THREE.Vector3(
        def.x + rimWorldLocalX * cosA,
        courtY + 0.11 + 3.05,
        def.z + rimWorldLocalX * sinA
      );
      const boardPos = new THREE.Vector3(
        def.x + boardWorldLocalX * cosA,
        courtY + 0.11 + 3.42,
        def.z + boardWorldLocalX * sinA
      );
      return {
        rimPos,
        inwardX: inwardLocal * cosA,
        inwardZ: inwardLocal * sinA,
        boardPos,
        netMesh: net,
        swishTimer: 0,
      };
    };

    const hoopA = buildHoop(-1);
    const hoopB = buildHoop(1);

    // Tall chain-link ball-stop fences behind BOTH baselines (sidelines stay wide open for easy walk-on!)
    const fenceH = 3.4;
    const fenceW = apronW * 0.88;
    const fTexClone = fenceTex.clone();
    fTexClone.needsUpdate = true;
    fTexClone.repeat.set(Math.round(fenceW * 0.8), 2.5);
    const fMatEnd = fenceMat.clone();
    fMatEnd.map = fTexClone;
    for (const s of [-1, 1] as const) {
      const fx = s * (apronL * 0.5 + 0.35);
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(fenceW, fenceH), fMatEnd);
      panel.position.set(fx, fenceH * 0.5 + 0.08, 0);
      panel.rotation.y = Math.PI * 0.5;
      cg.add(panel);

      // Fence top rail & posts
      const topRail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, fenceW, 6), poleMat);
      topRail.rotation.x = Math.PI * 0.5;
      topRail.position.set(fx, fenceH + 0.08, 0);
      cg.add(topRail);
      for (let pz = -fenceW * 0.5; pz <= fenceW * 0.5 + 0.1; pz += fenceW * 0.25) {
        const fPost = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, fenceH + 0.1, 6), poleMat);
        fPost.position.set(fx, fenceH * 0.5 + 0.05, pz);
        cg.add(fPost);
      }
    }

    // Two classic park benches along one sideline + 2 court light poles
    for (const bx of [-4.2, 4.2]) {
      const bz = apronW * 0.5 + 1.05;
      const seat = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 0.48), benchWoodMat);
      seat.position.set(bx, 0.48, bz);
      seat.castShadow = true;
      const back = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.42, 0.07), benchWoodMat);
      back.position.set(bx, 0.78, bz + 0.22);
      const legL = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 0.46), benchLegMat);
      legL.position.set(bx - 0.85, 0.24, bz);
      const legR = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.48, 0.46), benchLegMat);
      legR.position.set(bx + 0.85, 0.24, bz);
      cg.add(seat, back, legL, legR);
    }

    // Dual outdoor court floodlight poles (glowing at sunset & night!)
    for (const lx of [-def.length * 0.35, def.length * 0.35]) {
      const lz = -(apronW * 0.5 + 0.85);
      const lPole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 7.6, 6), poleMat);
      lPole.position.set(lx, 3.8, lz);
      const lHead = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.22, 0.35), poleMat);
      lHead.position.set(lx, 7.55, lz + 0.35);
      const lGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.24), lampGlowMat);
      lGlow.rotation.x = Math.PI * 0.42;
      lGlow.position.set(lx, 7.42, lz + 0.42);
      cg.add(lPole, lHead, lGlow);
    }

    group.add(cg);
    builtCourts.push({
      ...def,
      y: courtY,
      cosA,
      sinA,
      hoops: [hoopA, hoopB],
    });
  }

  // 2. Recreate all 8 real Revere Tennis Courts (Gibson Park x4, Hill Park x2, North Revere x2)
  const tennisTexCache = new Map<string, THREE.MeshStandardMaterial[]>();
  const tennisNetMat = new THREE.MeshStandardMaterial({
    map: netTex,
    color: 0x1e2429,
    transparent: true,
    alphaTest: 0.25,
    side: THREE.DoubleSide,
  });
  const netTapeMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.6 });
  const tennisSideMat = new THREE.MeshStandardMaterial({
    color: 0x9aa3ad,
    roughness: 0.9,
    metalness: 0.05,
  });
  const tennisPoleMat = new THREE.MeshStandardMaterial({
    color: 0x1d3528,
    roughness: 0.45,
    metalness: 0.65,
  });

  const getTennisBoxMats = (slabL: number, slabW: number, courtL: number, courtW: number): THREE.MeshStandardMaterial[] => {
    const key = `${slabL.toFixed(2)}|${slabW.toFixed(2)}|${courtL.toFixed(2)}|${courtW.toFixed(2)}`;
    const existing = tennisTexCache.get(key);
    if (existing) return existing;
    const tex = createTennisCourtTexture(slabL, slabW, courtL, courtW, '#486c86', '#43694a');
    const floorMat = new THREE.MeshStandardMaterial({
      map: tex,
      roughness: 0.84,
      metalness: 0.04,
    });
    const mats = [
      tennisSideMat,
      tennisSideMat,
      floorMat,
      tennisSideMat,
      tennisSideMat,
      tennisSideMat,
    ];
    tennisTexCache.set(key, mats);
    return mats;
  };

  for (let tIdx = 0; tIdx < REVERE_TENNIS_COURTS.length; tIdx++) {
    const tc = REVERE_TENNIS_COURTS[tIdx];
    const cosA = Math.cos(tc.angle);
    const sinA = Math.sin(tc.angle);
    const slabL = tc.slabLength ?? 31.6;
    const slabW = tc.slabWidth ?? 15.8;
    const halfL = slabL * 0.5 + 3.0;
    const halfW = slabW * 0.5 + 3.0;
    let tennisY = getTerrainHeight(tc.x, tc.z);
    for (const sl of onLevelGround(tc.x, tc.z) ? [] : [-1, 0, 1]) {
      for (const sw of [-1, 0, 1]) {
        const lx = sl * halfL;
        const lz = sw * halfW;
        const wx = tc.x + lx * cosA - lz * sinA;
        const wz = tc.z + lx * sinA + lz * cosA;
        const h = getTerrainHeight(wx, wz);
        if (h > tennisY) tennisY = h;
      }
    }
    tennisY += 0.22 + (tIdx % 2) * 0.002;

    const tg = new THREE.Group();
    tg.position.set(tc.x, tennisY, tc.z);
    tg.rotation.y = -tc.angle;

    // Top at +0.09m (matching TennisEngine COURT_FLOOR_Y) with 1.5m concrete retaining foundation skirt
    const floor = new THREE.Mesh(
      new THREE.BoxGeometry(slabL, 1.5, slabW),
      getTennisBoxMats(slabL, slabW, tc.length, tc.width)
    );
    floor.position.y = -0.66;
    floor.receiveShadow = true;
    tg.add(floor);

    // Tennis net & posts
    const netW = tc.width + 0.6;
    const netPanel = new THREE.Mesh(new THREE.PlaneGeometry(netW, 0.96), tennisNetMat);
    netPanel.rotation.y = Math.PI * 0.5;
    netPanel.position.set(0, 0.58, 0);
    const tape = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.07, netW), netTapeMat);
    tape.position.set(0, 1.07, 0);
    for (const s of [-1, 1]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.15, 6), poleMat);
      post.position.set(0, 0.62, s * (netW * 0.5));
      tg.add(post);
    }
    tg.add(netPanel, tape);

    const fences: THREE.Material[][] = [];
    // Tall dark-green perimeter court floodlight poles & endchain fencing on Hill Park's lighted tennis courts
    if (tc.id.startsWith('hill-park-tennis')) {
      const isNorth = tc.id === 'hill-park-tennis-1';
      const outerSideZ = isNorth ? -(slabW * 0.5 - 0.35) : slabW * 0.5 - 0.35;
      for (const lx of [-slabL * 0.36, 0, slabL * 0.36]) {
        const lPole = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.105, 8.8, 6), tennisPoleMat);
        lPole.position.set(lx, 4.49, outerSideZ);
        const lHead = new THREE.Mesh(new THREE.BoxGeometry(0.76, 0.2, 0.42), tennisPoleMat);
        lHead.position.set(lx, 8.9, outerSideZ + (isNorth ? 0.35 : -0.35));
        const lGlow = new THREE.Mesh(new THREE.PlaneGeometry(0.68, 0.28), lampGlowMat);
        lGlow.rotation.x = isNorth ? Math.PI * 0.42 : Math.PI * 0.58;
        lGlow.position.set(lx, 8.76, outerSideZ + (isNorth ? 0.42 : -0.42));
        tg.add(lPole, lHead, lGlow);
      }
      // End baseline backstop fencing (chain-link, 3.0m tall)
      for (const endSign of [-1, 1]) {
        const fx = endSign * (slabL * 0.5 - 0.15);
        const fenceH = 3.0;
        const fencePanel = new THREE.Mesh(new THREE.PlaneGeometry(slabW - 0.4, fenceH), fenceMat.clone());
        fencePanel.rotation.y = Math.PI * 0.5;
        fencePanel.position.set(fx, fenceH * 0.5 + 0.09, 0);
        const topRail = new THREE.CylinderGeometry(0.03, 0.03, slabW - 0.4, 6).rotateX(Math.PI * 0.5).translate(fx, fenceH + 0.09, 0);
        const posts = [-slabW * 0.48, 0, slabW * 0.48].map((pz) =>
          new THREE.CylinderGeometry(0.036, 0.04, fenceH + 0.1, 6).translate(fx, fenceH * 0.5 + 0.09, pz)
        );
        const frame = new THREE.Mesh(mergeGeometries([topRail, ...posts]), tennisPoleMat.clone());
        frame.userData.dynamic = true; // not joined with the other poles
        tg.add(fencePanel, frame);
        fences.push([fencePanel.material, frame.material]);
      }
    }

    group.add(tg);
    builtTennisCourts.push({
      ...tc,
      y: tennisY,
      cosA,
      sinA,
      fences,
    });
  }

  // 3. Recreate all 11 real Revere Baseball & Softball Diamonds (outfields, clay infields, bases, backstops!)
  const baseballTex = createBaseballFieldTexture();
  const baseballMat = new THREE.MeshStandardMaterial({
    map: baseballTex,
    transparent: true,
    alphaTest: 0.25,
    roughness: 0.92,
    metalness: 0.02,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });

  for (const bf of REVERE_BASEBALL_FIELDS) {
    const bfY = getTerrainHeight(bf.x, bf.z);
    const bg = new THREE.Group();
    bg.position.set(bf.x, bfY, bf.z);
    bg.rotation.y = -bf.angle;

    const size = bf.radius * 2.0;
    const field = new THREE.Mesh(new THREE.PlaneGeometry(size, size), baseballMat);
    field.rotation.x = -Math.PI * 0.5;
    field.position.y = 0.042;
    field.receiveShadow = true;
    bg.add(field);

    // 3D curved chain-link baseball backstop behind home plate (at local x = -0.34 * size)
    const homeX = -size * 0.34;
    const bsH = 4.2;
    const bsSegments: [number, number, number][] = [
      [homeX - 3.6, 0, Math.PI * 0.5],
      [homeX - 2.3, -3.1, Math.PI * 0.25],
      [homeX - 2.3, 3.1, -Math.PI * 0.25],
    ];
    for (const [bx, bz, rot] of bsSegments) {
      const panel = new THREE.Mesh(new THREE.PlaneGeometry(4.4, bsH), fenceMat);
      panel.position.set(bx, bsH * 0.5, bz);
      panel.rotation.y = rot;
      bg.add(panel);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, bsH, 6), poleMat);
      post.position.set(bx, bsH * 0.5, bz);
      bg.add(post);
    }
    group.add(bg);
  }

  buildGarfieldField(group, fenceMat, poleMat);

  // 4. Recreate Harry Della Russo Stadium at Hill Park (red oval track, striped turf, goalposts & bleachers!)
  {
    const st = DELLA_RUSSO_STADIUM;
    const stY = getTerrainHeight(st.x, st.z);
    const sg = new THREE.Group();
    sg.position.set(st.x, stY, st.z);
    sg.rotation.y = -st.angle;

    const trackTex = createStadiumTrackTexture();
    const field = new THREE.Mesh(
      new THREE.PlaneGeometry(st.length, st.width),
      new THREE.MeshStandardMaterial({
        map: trackTex,
        transparent: true,
        alphaTest: 0.2,
        roughness: 0.9,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      })
    );
    field.rotation.x = -Math.PI * 0.5;
    field.position.y = 0.052;
    field.receiveShadow = true;
    sg.add(field);

    // Yellow football goalposts at both endzones
    const goalMat = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.45 });
    for (const s of [-1, 1]) {
      const gx = s * (st.length * 0.31);
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 3.05, 6), goalMat);
      base.position.set(gx, 1.52, 0);
      const cross = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 5.7, 6), goalMat);
      cross.rotation.x = Math.PI * 0.5;
      cross.position.set(gx, 3.05, 0);
      const upL = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6.2, 6), goalMat);
      upL.position.set(gx, 6.15, -2.85);
      const upR = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6.2, 6), goalMat);
      upR.position.set(gx, 6.15, 2.85);
      sg.add(base, cross, upL, upR);
    }

    // Home grandstand, press box, scoreboard, visitor bleachers & floodlights: see heroLandmarks.ts

    group.add(sg);
  }

  parent.add(group);

  const updateNets = (dt: number) => {
    for (const c of builtCourts) {
      for (const h of c.hoops) {
        if (h.swishTimer > 0) {
          h.swishTimer = Math.max(0, h.swishTimer - dt);
          const p = h.swishTimer;
          const wave = Math.sin(p * 26) * Math.min(1, p * 1.8);
          h.netMesh.scale.set(1 + Math.abs(wave) * 0.24, 1 - Math.abs(wave) * 0.14, 1 + Math.abs(wave) * 0.24);
          h.netMesh.rotation.z = wave * 0.22;
          h.netMesh.rotation.x = Math.cos(p * 22) * Math.min(1, p * 1.5) * 0.14;
        } else {
          h.netMesh.scale.set(1, 1, 1);
          h.netMesh.rotation.set(0, 0, 0);
        }
      }
    }
  };

  return { group, courts: builtCourts, tennisCourts: builtTennisCourts, updateNets };
}
