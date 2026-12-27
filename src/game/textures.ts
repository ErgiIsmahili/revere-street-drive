import { keepCrisp } from './phoneMode';
import * as THREE from 'three';
import { loadPhotogrammetryImage, upgradeTextureFromUrl } from './externalModels';

export interface FacadeTextures {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
}

type FacadeLayout =
  | 'curtain'
  | 'hotelSand'
  | 'curtainDark'
  | 'brickTower'
  | 'storefront'
  | 'storefrontLight'
  | 'plazaStucco'
  | 'modernRetail'
  | 'civicStone'
  | 'industrial'
  | 'fireStation'
  | 'brickApt'
  | 'schoolBrick'
  | 'church'
  | 'colonial'
  | 'colonialSideHall'
  | 'twoFamilyTwin'
  | 'vinylMulti'
  | 'cape'
  | 'modernDarkTrim'
  | 'tudorStucco'
  | 'ranchBrick'
  | 'raisedRanch'
  | 'coastalRaised'
  | 'garage'
  | 'ranchClapboard'
  | 'cottageShingle'
  // New distinct 1-story, 2-story, 3-story residential & 1-story commercial layouts (28..41)
  | 'capeBayWindow'
  | 'ranchGarage'
  | 'bungalowShingle'
  | 'cottageFourBay'
  | 'ranchModernBlack'
  | 'cottageRightEntry'
  | 'gambrelColonial'
  | 'victorianShingle'
  | 'modernTwoFamily'
  | 'tripleDeckerShingle'
  | 'tripleDeckerCenter'
  | 'shopBrick1'
  | 'shopTan1'
  | 'shopClap1';

type SidingKind = 'curtain' | 'brick' | 'shingle' | 'clapboard' | 'stucco' | 'stone' | 'metal' | 'woodSlat';

interface StyleSpec {
  baseColor: string;
  accentColor: string;
  trimColor: string;
  doorColor: string;
  shutterColor?: string;
  litChance: number;
  siding: SidingKind;
  layout: FacadeLayout;
  tintMask?: boolean;
}

/** Neutral siding styles (14..19, 26..38) recolored per-house from Mapillary street photos or North Shore palette. */
export const PHOTO_TINT_START = 14;
export const PHOTO_TINT_END = 19;
export function isPhotoTintStyleIndex(styleIdx: number): boolean {
  return (
    (styleIdx >= PHOTO_TINT_START && styleIdx <= PHOTO_TINT_END) ||
    (styleIdx >= 26 && styleIdx <= 38)
  );
}
/** Linear-space value of the neutral siding gray (#c8c8c8) used to normalize the tint. */
export const PHOTO_TINT_BASE_LINEAR = 0.5776;

export const FACADE_STYLE_COUNT = 42;

/**
 * Returns true if styleIdx uses a 2-half commercial atlas (left half = front storefront, right half = solid masonry side/rear).
 */
export function isTwoHalfCommercialStyle(styleIdx: number): boolean {
  const layout = STYLE_SPECS[styleIdx % STYLE_SPECS.length]?.layout;
  return (
    layout === 'storefront' ||
    layout === 'storefrontLight' ||
    layout === 'plazaStucco' ||
    layout === 'modernRetail' ||
    layout === 'industrial' ||
    layout === 'shopBrick1' ||
    layout === 'shopTan1' ||
    layout === 'shopClap1'
  );
}

/**
 * Returns normalized horizontal offset along the front facade (-0.5..+0.5, 0 = centered)
 * where the entry door sits for a residential style, so stoops, porticos & house number plaques align cleanly.
 */
export function getStyleDoorOffsetRatio(styleIdx: number): number {
  const layout = STYLE_SPECS[styleIdx % STYLE_SPECS.length]?.layout;
  if (
    layout === 'colonialSideHall' ||
    layout === 'modernDarkTrim' ||
    layout === 'ranchClapboard' ||
    layout === 'capeBayWindow' ||
    layout === 'bungalowShingle' ||
    layout === 'ranchModernBlack' ||
    layout === 'victorianShingle'
  ) {
    return -0.27;
  }
  if (layout === 'twoFamilyTwin' || layout === 'vinylMulti' || layout === 'modernTwoFamily') {
    return -0.24;
  }
  if (layout === 'cottageRightEntry' || layout === 'tripleDeckerShingle') {
    return 0.27;
  }
  if (layout === 'ranchBrick' || layout === 'ranchGarage') return 0.03;
  if (layout === 'raisedRanch') return 0.1;
  return 0;
}

const STYLE_SPECS: StyleSpec[] = [
  // 0..3: BEACHFRONT TOWERS & HOTELS (4 distinct designs!)
  {
    baseColor: '#d7dfe6',
    accentColor: '#b0bdc9',
    trimColor: '#f3f6f9',
    doorColor: '#243240',
    litChance: 0.44,
    siding: 'curtain',
    layout: 'curtain',
  },
  {
    baseColor: '#dfd3be',
    accentColor: '#c3b59e',
    trimColor: '#f5efe2',
    doorColor: '#2c2520',
    litChance: 0.48,
    siding: 'stucco',
    layout: 'hotelSand',
  },
  {
    baseColor: '#48596a',
    accentColor: '#324150',
    trimColor: '#b8c4d0',
    doorColor: '#161f29',
    litChance: 0.46,
    siding: 'curtain',
    layout: 'curtainDark',
  },
  {
    baseColor: '#b06a52',
    accentColor: '#915440',
    trimColor: '#ebe3d5',
    doorColor: '#26211e',
    litChance: 0.42,
    siding: 'brick',
    layout: 'brickTower',
  },

  // 4..10: COMMERCIAL, RETAIL PLAZAS, CIVIC, INDUSTRIAL & FIRE STATIONS (7 distinct designs!)
  {
    baseColor: '#954b3c',
    accentColor: '#7a3b2e',
    trimColor: '#e2d8c7',
    doorColor: '#1d2328',
    litChance: 0.48,
    siding: 'brick',
    layout: 'storefront',
  },
  {
    baseColor: '#c7b08e',
    accentColor: '#ae9775',
    trimColor: '#f0e9da',
    doorColor: '#24292e',
    litChance: 0.46,
    siding: 'brick',
    layout: 'storefrontLight',
  },
  {
    baseColor: '#e2d9c8',
    accentColor: '#ccc1ad',
    trimColor: '#f6f2ea',
    doorColor: '#23282e',
    litChance: 0.52,
    siding: 'stucco',
    layout: 'plazaStucco',
  },
  {
    baseColor: '#464d55',
    accentColor: '#353b42',
    trimColor: '#c98e54',
    doorColor: '#191d22',
    litChance: 0.54,
    siding: 'woodSlat',
    layout: 'modernRetail',
  },
  {
    baseColor: '#d9d3c5',
    accentColor: '#bdb6a6',
    trimColor: '#f4f0e6',
    doorColor: '#3a2b20',
    litChance: 0.34,
    siding: 'stone',
    layout: 'civicStone',
  },
  {
    baseColor: '#8d969e',
    accentColor: '#727b84',
    trimColor: '#cfd5da',
    doorColor: '#323840',
    litChance: 0.22,
    siding: 'metal',
    layout: 'industrial',
  },
  {
    baseColor: '#9b3d33',
    accentColor: '#7e2f26',
    trimColor: '#e8e0cf',
    doorColor: '#b91c1c',
    litChance: 0.4,
    siding: 'brick',
    layout: 'fireStation',
  },

  // 11..13: APARTMENTS, SCHOOLS & CHURCHES (3 distinct designs!)
  {
    baseColor: '#a36249',
    accentColor: '#874e39',
    trimColor: '#e7dfd0',
    doorColor: '#2a1d17',
    litChance: 0.36,
    siding: 'brick',
    layout: 'brickApt',
  },
  {
    baseColor: '#c59d6d',
    accentColor: '#aa8355',
    trimColor: '#eee7d8',
    doorColor: '#2a2420',
    litChance: 0.38,
    siding: 'brick',
    layout: 'schoolBrick',
  },
  {
    baseColor: '#a69d90',
    accentColor: '#8b8276',
    trimColor: '#e6e0d4',
    doorColor: '#5c241e',
    litChance: 0.45,
    siding: 'stone',
    layout: 'church',
  },

  // 14..19: PHOTO-TINTABLE RESIDENTIAL HOMES (6 distinct architectural layouts, tinted per-house!)
  {
    // 14: Symmetrical 5-bay New England Colonial with shutters
    baseColor: '#c8c8c8',
    accentColor: '#b6b6b6',
    trimColor: '#fbfaf6',
    doorColor: '#6d2323',
    shutterColor: '#242f3a',
    litChance: 0.32,
    siding: 'clapboard',
    layout: 'colonial',
    tintMask: true,
  },
  {
    // 15: Asymmetrical Side-Hall Colonial with wide bay window (no shutters)
    baseColor: '#c8c8c8',
    accentColor: '#b7b7b7',
    trimColor: '#f8f7f2',
    doorColor: '#1f3a4e',
    litChance: 0.32,
    siding: 'clapboard',
    layout: 'colonialSideHall',
    tintMask: true,
  },
  {
    // 16: Iconic Revere 2-Family Twin-Entry (two front doors side-by-side!)
    baseColor: '#c8c8c8',
    accentColor: '#b5b5b5',
    trimColor: '#faf9f5',
    doorColor: '#2c3d35',
    litChance: 0.34,
    siding: 'clapboard',
    layout: 'twoFamilyTwin',
    tintMask: true,
  },
  {
    // 17: Classic Revere Triple-Decker (3-story stacked vinyl/shingle multi-family)
    baseColor: '#c8c8c8',
    accentColor: '#b4b4b4',
    trimColor: '#f8f7f2',
    doorColor: '#253545',
    litChance: 0.34,
    siding: 'shingle',
    layout: 'vinylMulti',
    tintMask: true,
  },
  {
    // 18: Weathered Shingle Cape Cod / Point of Pines Beach Cottage
    baseColor: '#c8c8c8',
    accentColor: '#b2b2b2',
    trimColor: '#f6f4ed',
    doorColor: '#1f4d5e',
    litChance: 0.3,
    siding: 'shingle',
    layout: 'cape',
    tintMask: true,
  },
  {
    // 19: Modern Renovated Revere House (horizontal siding + matte-black window frames!)
    baseColor: '#c8c8c8',
    accentColor: '#b8b8b8',
    trimColor: '#1f252c',
    doorColor: '#1b2026',
    litChance: 0.36,
    siding: 'clapboard',
    layout: 'modernDarkTrim',
    tintMask: true,
  },

  // 20..25: SIGNATURE REVERE RESIDENTIAL STYLES (6 distinct non-tinted designs!)
  {
    // 20: Coastal Slate-Blue New England Colonial
    baseColor: '#6b8297',
    accentColor: '#586e82',
    trimColor: '#f7f8f5',
    doorColor: '#7c2424',
    shutterColor: '#1c2a38',
    litChance: 0.32,
    siding: 'clapboard',
    layout: 'colonial',
  },
  {
    // 21: 1920s Revere Stucco & Dark Half-Timber Tudor / Mediterranean House
    baseColor: '#e4dac5',
    accentColor: '#cec2ab',
    trimColor: '#4a3525',
    doorColor: '#5a321e',
    litChance: 0.3,
    siding: 'stucco',
    layout: 'tudorStucco',
  },
  {
    // 22: Post-War Brick-Front Ranch (red brick lower + sage clapboard + garage door + bow window)
    baseColor: '#8d9d90',
    accentColor: '#758678',
    trimColor: '#f5f6f1',
    doorColor: '#5c2d20',
    shutterColor: '#29352e',
    litChance: 0.28,
    siding: 'clapboard',
    layout: 'ranchBrick',
  },
  {
    // 23: West/North Revere Raised Ranch / Split-Level (ground tuck-under garage + upper triple window)
    baseColor: '#d7cfc0',
    accentColor: '#c0b7a6',
    trimColor: '#f8f7f2',
    doorColor: '#25394a',
    shutterColor: '#2e3840',
    litChance: 0.3,
    siding: 'clapboard',
    layout: 'raisedRanch',
  },
  {
    // 24: Point of Pines Elevated Coastal Beach House (lattice flood-skirt + upper bright siding + ocean glass)
    baseColor: '#c9d4dc',
    accentColor: '#b0bec8',
    trimColor: '#f9faf8',
    doorColor: '#1d5669',
    litChance: 0.34,
    siding: 'shingle',
    layout: 'coastalRaised',
  },
  {
    // 25: Detached Garage / Carriage Shed
    baseColor: '#d2cec4',
    accentColor: '#bbb6aa',
    trimColor: '#f5f4ef',
    doorColor: '#eceae4',
    litChance: 0.08,
    siding: 'clapboard',
    layout: 'garage',
  },
  {
    // 26: Photo-Tintable 1-Story New England Clapboard Ranch / Bungalow (wide living room picture window)
    baseColor: '#c8c8c8',
    accentColor: '#b5b5b5',
    trimColor: '#faf9f4',
    doorColor: '#254252',
    litChance: 0.32,
    siding: 'clapboard',
    layout: 'ranchClapboard',
    tintMask: true,
  },
  {
    // 27: Photo-Tintable 1-Story Shingle Cape / Coastal Cottage with classic shutters
    baseColor: '#c8c8c8',
    accentColor: '#b2b2b2',
    trimColor: '#fbfaf6',
    doorColor: '#7a2624',
    shutterColor: '#1f2d3a',
    litChance: 0.32,
    siding: 'shingle',
    layout: 'cottageShingle',
    tintMask: true,
  },
  // 28..33: 6 MORE DISTINCT 1-STORY RESIDENTIAL STYLES (photo-tintable, zero repetition!)
  {
    // 28: 1-Story Clapboard Bay-Window Cape (side door + wide 3-pane bay window, no shutters)
    baseColor: '#c8c8c8',
    accentColor: '#b6b6b6',
    trimColor: '#faf8f2',
    doorColor: '#2d4739',
    litChance: 0.32,
    siding: 'clapboard',
    layout: 'capeBayWindow',
    tintMask: true,
  },
  {
    // 29: 1-Story Mid-Century Ranch with Integrated Garage (classic West/North Revere!)
    baseColor: '#c8c8c8',
    accentColor: '#b4b4b4',
    trimColor: '#f6f5f0',
    doorColor: '#692a24',
    litChance: 0.3,
    siding: 'clapboard',
    layout: 'ranchGarage',
    tintMask: true,
  },
  {
    // 30: 1-Story Shingle Craftsman Bungalow (paired twin windows + warm wood entry door)
    baseColor: '#c8c8c8',
    accentColor: '#b0b0b0',
    trimColor: '#f4efe2',
    doorColor: '#5c3822',
    litChance: 0.32,
    siding: 'shingle',
    layout: 'bungalowShingle',
    tintMask: true,
  },
  {
    // 31: 1-Story Symmetrical 4-Window New England Cottage with forest-green shutters
    baseColor: '#c8c8c8',
    accentColor: '#b5b5b5',
    trimColor: '#fbfaf6',
    doorColor: '#1f3644',
    shutterColor: '#1f3a2e',
    litChance: 0.3,
    siding: 'clapboard',
    layout: 'cottageFourBay',
    tintMask: true,
  },
  {
    // 32: 1-Story Renovated Modern Ranch (matte-black frames + sleek horizontal picture windows)
    baseColor: '#c8c8c8',
    accentColor: '#b8b8b8',
    trimColor: '#20262d',
    doorColor: '#1a2026',
    litChance: 0.34,
    siding: 'clapboard',
    layout: 'ranchModernBlack',
    tintMask: true,
  },
  {
    // 33: 1-Story Right-Entry Coastal Shingle Cottage (asymmetric right door + twin windows)
    baseColor: '#c8c8c8',
    accentColor: '#b2b2b2',
    trimColor: '#f7f6f0',
    doorColor: '#284556',
    litChance: 0.32,
    siding: 'shingle',
    layout: 'cottageRightEntry',
    tintMask: true,
  },
  // 34..36: 3 MORE DISTINCT 2-STORY RESIDENTIAL STYLES (photo-tintable!)
  {
    // 34: 2-Story Gambrel / Dutch Colonial (4 balanced bays, Georgian center entry + dark shutters)
    baseColor: '#c8c8c8',
    accentColor: '#b5b5b5',
    trimColor: '#faf8f3',
    doorColor: '#5b2226',
    shutterColor: '#222b33',
    litChance: 0.32,
    siding: 'clapboard',
    layout: 'gambrelColonial',
    tintMask: true,
  },
  {
    // 35: 2-Story Oak Island / Beachmont Shingle Victorian (tall narrow paired windows, left entry)
    baseColor: '#c8c8c8',
    accentColor: '#b0b0b0',
    trimColor: '#f4f0e4',
    doorColor: '#2d3b46',
    litChance: 0.34,
    siding: 'shingle',
    layout: 'victorianShingle',
    tintMask: true,
  },
  {
    // 36: 2-Story Renovated Modern 2-Family (dark trim + stacked double picture windows + twin doors)
    baseColor: '#c8c8c8',
    accentColor: '#b8b8b8',
    trimColor: '#232931',
    doorColor: '#21272e',
    litChance: 0.36,
    siding: 'clapboard',
    layout: 'modernTwoFamily',
    tintMask: true,
  },
  // 37..38: 2 MORE DISTINCT 3-STORY REVERE TRIPLE-DECKER STYLES (photo-tintable!)
  {
    // 37: 3-Story Classic Shingle Triple-Decker (right-side entry + stacked left bay windows)
    baseColor: '#c8c8c8',
    accentColor: '#b0b0b0',
    trimColor: '#f7f5ee',
    doorColor: '#4c2620',
    litChance: 0.34,
    siding: 'shingle',
    layout: 'tripleDeckerShingle',
    tintMask: true,
  },
  {
    // 38: 3-Story Central-Hall Revere Clapboard Triple-Decker (center door + symmetric paired windows)
    baseColor: '#c8c8c8',
    accentColor: '#b5b5b5',
    trimColor: '#faf9f5',
    doorColor: '#1f3644',
    litChance: 0.34,
    siding: 'clapboard',
    layout: 'tripleDeckerCenter',
    tintMask: true,
  },
  // 39..41: 3 DISTINCT 1-STORY COMMERCIAL / RETAIL STOREFRONT STYLES (front glass + solid masonry sides!)
  {
    // 39: 1-Story Classic Red-Brick Revere Neighborhood Storefront (Broadway / Shirley Ave)
    baseColor: '#924839',
    accentColor: '#76372b',
    trimColor: '#e5dccb',
    doorColor: '#1e242a',
    litChance: 0.46,
    siding: 'brick',
    layout: 'shopBrick1',
  },
  {
    // 40: 1-Story Warm Buff-Brick / Limestone Corner Market
    baseColor: '#c5b08d',
    accentColor: '#ab9472',
    trimColor: '#f2ebdc',
    doorColor: '#23292f',
    litChance: 0.46,
    siding: 'brick',
    layout: 'shopTan1',
  },
  {
    // 41: 1-Story Coastal Clapboard Local Shop / Cafe (Revere Beach / Beachmont)
    baseColor: '#cfd6dc',
    accentColor: '#b6c0c9',
    trimColor: '#faf8f3',
    doorColor: '#1f3d4f',
    litChance: 0.48,
    siding: 'clapboard',
    layout: 'shopClap1',
  },
];

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function hash2Periodic(ix: number, iy: number, period: number, seed: number): number {
  const x = ((ix % period) + period) % period;
  const y = ((iy % period) + period) % period;
  let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
  h = ((h ^ (h >>> 13)) * 1274126177) | 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** One octave's random values, one for each corner of its grid. */
const lattices = new Map<string, Float64Array>();

function lattice(period: number, seed: number): Float64Array {
  const key = `${period}|${seed}`;
  let values = lattices.get(key);
  if (!values) {
    values = new Float64Array(period * period);
    for (let y = 0; y < period; y++) for (let x = 0; x < period; x++) values[y * period + x] = hash2Periodic(x, y, period, seed);
    lattices.set(key, values);
  }
  return values;
}

/**
 * Seamless tileable 2D value-noise fBm in [0, 1] for organic stone, asphalt, grass, stucco & concrete weathering.
 * Returns the function to call for each pixel, so the random values are only worked out once.
 */
export function tileableFbm(
  basePeriod: number,
  octaves: number,
  seed: number
): (u: number, v: number) => number {
  const layers: Float64Array[] = [];
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    layers.push(lattice(basePeriod * 2 ** o, seed + o * 7919));
    norm += 0.5 ** (o + 1);
  }
  return (u, v) => {
    let sum = 0;
    let amp = 0.5;
    let period = basePeriod;
    for (let o = 0; o < octaves; o++) {
      const values = layers[o];
      const fx = u * period;
      const fy = v * period;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const tx = fx - ix;
      const ty = fy - iy;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const x0 = ((ix % period) + period) % period;
      const y0 = (((iy % period) + period) % period) * period;
      const x1 = x0 + 1 === period ? 0 : x0 + 1;
      const y1 = y0 + period === period * period ? 0 : y0 + period;
      const n00 = values[y0 + x0];
      const n01 = values[y1 + x0];
      const nx0 = n00 + (values[y0 + x1] - n00) * sx;
      const nx1 = n01 + (values[y1 + x1] - n01) * sx;
      sum += (nx0 + (nx1 - nx0) * sy) * amp;
      amp *= 0.5;
      period *= 2;
    }
    return sum / norm;
  };
}

/**
 * Converts a grayscale heightmap canvas into a crisp tangent-space NormalMap CanvasTexture
 * via a wrap-aware 3x3 Sobel filter, delivering crisp sunlight relief at grazing angles on mobile & desktop WebGL.
 */
export function heightCanvasToNormalMap(
  heightCanvas: HTMLCanvasElement,
  strength = 2.4,
  wrapS: THREE.Wrapping = THREE.RepeatWrapping,
  wrapT: THREE.Wrapping = THREE.RepeatWrapping,
  releaseSource = false
): THREE.CanvasTexture {
  const w = heightCanvas.width;
  const h = heightCanvas.height;
  const hctx = heightCanvas.getContext('2d', { willReadFrequently: true })!;
  const src = hctx.getImageData(0, 0, w, h).data;
  if (releaseSource) {
    heightCanvas.width = 0;
    heightCanvas.height = 0;
  }

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const octx = outCanvas.getContext('2d', { willReadFrequently: true })!;
  const outImg = octx.createImageData(w, h);
  const dst = outImg.data;

  const clampX = wrapS === THREE.ClampToEdgeWrapping;
  const clampY = wrapT === THREE.ClampToEdgeWrapping;
  const scale = strength / 255;

  const xmOff = new Int32Array(w);
  const x0Off = new Int32Array(w);
  const xpOff = new Int32Array(w);
  for (let x = 0; x < w; x++) {
    const lx = x === 0 ? (clampX ? 0 : w - 1) : x - 1;
    const rx = x === w - 1 ? (clampX ? w - 1 : 0) : x + 1;
    xmOff[x] = lx << 2;
    x0Off[x] = x << 2;
    xpOff[x] = rx << 2;
  }

  const rowStride = w << 2;
  for (let y = 0; y < h; y++) {
    const ym = (y === 0 ? (clampY ? 0 : h - 1) : y - 1) * rowStride;
    const y0 = y * rowStride;
    const yp = (y === h - 1 ? (clampY ? h - 1 : 0) : y + 1) * rowStride;

    for (let x = 0; x < w; x++) {
      const lx = xmOff[x];
      const cx = x0Off[x];
      const rx = xpOff[x];

      const tl = src[ym + lx];
      const t = src[ym + cx];
      const tr = src[ym + rx];
      const l = src[y0 + lx];
      const r = src[y0 + rx];
      const bl = src[yp + lx];
      const b = src[yp + cx];
      const br = src[yp + rx];

      const nx = -(tr + (r << 1) + br - (tl + (l << 1) + bl)) * scale;
      const ny = (bl + (b << 1) + br - (tl + (t << 1) + tr)) * scale;
      const invLen = 127.5 / Math.sqrt(nx * nx + ny * ny + 1.0);

      const idx = y0 + cx;
      dst[idx] = (nx * invLen + 128) | 0;
      dst[idx + 1] = (ny * invLen + 128) | 0;
      dst[idx + 2] = (invLen + 128) | 0;
      dst[idx + 3] = 255;
    }
  }
  octx.putImageData(outImg, 0, 0);

  const tex = new THREE.CanvasTexture(outCanvas);
  tex.wrapS = wrapS;
  tex.wrapT = wrapT;
  tex.anisotropy = 8;
  return tex;
}

function drawHouseWindow(
  ctx: CanvasRenderingContext2D,
  ectx: CanvasRenderingContext2D,
  rctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  trimColor: string,
  shutterColor: string | undefined,
  isLit: boolean,
  rand: () => number,
  mullions = true,
  arched = false,
  mctx?: CanvasRenderingContext2D
): void {
  if (shutterColor) {
    const sw = Math.max(5, Math.min(11, Math.round(w * 0.28)));
    ctx.fillStyle = shutterColor;
    ctx.fillRect(x - sw - 2, y, sw, h);
    ctx.fillRect(x + w + 2, y, sw, h);
    if (mctx) {
      mctx.fillStyle = '#000000';
      mctx.fillRect(x - sw - 3, y - 1, sw + 2, h + 2);
      mctx.fillRect(x + w + 1, y - 1, sw + 2, h + 2);
    }
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let ly = y + 3; ly < y + h - 3; ly += 5) {
      ctx.fillRect(x - sw - 1, ly, sw - 2, 1.2);
      ctx.fillRect(x + w + 3, ly, sw - 2, 1.2);
    }
  }

  if (mctx) {
    mctx.fillStyle = '#000000';
    mctx.fillRect(x - 5, y - 5, w + 10, h + 11);
  }

  // Deep recessed exterior casing & sill drop shadow for realistic 3D depth
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.fillRect(x - 3, y - 2, w + 6, h + 10);
  ctx.fillStyle = trimColor;
  ctx.fillRect(x - 4, y - 5, w + 8, 5);
  ctx.fillRect(x - 5, y + h, w + 10, 6);
  ctx.fillRect(x - 3, y, 3, h);
  ctx.fillRect(x + w, y, 3, h);
  // Crisp highlight on top of window sill + deeper lintel shadow under header molding
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(x - 5, y + h, w + 10, 1.5);
  ctx.fillStyle = 'rgba(0,0,0,0.38)';
  ctx.fillRect(x - 3, y, w + 6, 3.5);

  rctx.fillStyle = '#0c0c0c'; // Ultra-glossy glass reflects live PMREM sky!
  rctx.fillRect(x, y, w, h);

  const grad = ctx.createLinearGradient(x, y, x + w * 0.25, y + h);
  if (arched) {
    grad.addColorStop(0, isLit ? '#b88234' : '#26354d');
    grad.addColorStop(0.5, isLit ? '#724054' : '#182436');
    grad.addColorStop(1, isLit ? '#344864' : '#0c131e');
  } else if (isLit) {
    grad.addColorStop(0, '#9c8056');
    grad.addColorStop(0.45, '#594832');
    grad.addColorStop(1, '#1a1510');
  } else {
    // Deep, realistic dark architectural window glass reflecting coastal sky over dark room interior
    grad.addColorStop(0, '#2e4459');
    grad.addColorStop(0.42, '#172430');
    grad.addColorStop(0.54, '#0f1720');
    grad.addColorStop(1, '#090e14');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  // Subtle interior blinds, sheer drapes, or room depth behind the glass
  if (!arched) {
    const shadeRoll = rand();
    if (shadeRoll < 0.42) {
      // Half-pulled horizontal Venetian blinds
      const blindH = h * (0.22 + rand() * 0.28);
      ctx.fillStyle = 'rgba(240,236,226,0.26)';
      ctx.fillRect(x + 1, y + 1, w - 2, blindH);
      ctx.fillStyle = 'rgba(40,36,30,0.16)';
      for (let by = y + 3; by < y + blindH; by += 3.5) {
        ctx.fillRect(x + 1, by, w - 2, 1);
      }
    } else if (shadeRoll < 0.68) {
      // Soft side curtains framing interior room
      ctx.fillStyle = 'rgba(235,230,218,0.22)';
      ctx.fillRect(x + 1, y + 1, Math.max(3, w * 0.18), h - 2);
      ctx.fillRect(x + w - Math.max(3, w * 0.18) - 1, y + 1, Math.max(3, w * 0.18), h - 2);
    }
  }

  // Crisp diagonal outdoor sky glare across window pane
  ctx.fillStyle = 'rgba(225, 240, 255, 0.18)';
  ctx.beginPath();
  ctx.moveTo(x, y + h * 0.42);
  ctx.lineTo(x + w * 0.62, y);
  ctx.lineTo(x + w * 0.88, y);
  ctx.lineTo(x, y + h * 0.68);
  ctx.closePath();
  ctx.fill();

  // Deep recessed top-sash shadow cast onto lower glass pane
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.fillRect(x, y + Math.round(h * 0.48) + 2, w, 2.5);
  ctx.fillStyle = trimColor;
  ctx.fillRect(x, y + Math.round(h * 0.48), w, 2.4);
  if (mullions && w >= 18) {
    if (w >= 48) {
      ctx.fillRect(x + Math.round(w * 0.33), y, 2.2, h);
      ctx.fillRect(x + Math.round(w * 0.67), y, 2.2, h);
    } else {
      ctx.fillRect(x + Math.round(w * 0.5) - 1, y, 1.8, h);
    }
  }

  if (isLit) {
    ectx.fillStyle = arched ? '#ffcb78' : rand() > 0.35 ? '#ffd68c' : '#ffedc2';
    ectx.fillRect(x + 2, y + 2, w - 4, h - 4);
  }
}

function drawEntryDoor(
  ctx: CanvasRenderingContext2D,
  ectx: CanvasRenderingContext2D,
  rctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  trimColor: string,
  doorColor: string,
  mctx?: CanvasRenderingContext2D
): void {
  if (mctx) {
    mctx.fillStyle = '#000000';
    mctx.fillRect(x - 6, y - 8, w + 18, h + 10);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(x - 4, y - 6, w + 8, h + 6);
  ctx.fillStyle = trimColor;
  ctx.fillRect(x - 5, y - 7, w + 10, 7);
  ctx.fillRect(x - 4, y, 4, h);
  ctx.fillRect(x + w, y, 4, h);

  ctx.fillStyle = doorColor;
  ctx.fillRect(x, y, w, h);

  ctx.strokeStyle = 'rgba(255,255,255,0.18)';
  ctx.lineWidth = 1.4;
  ctx.strokeRect(x + 4, y + h * 0.42, w - 8, h * 0.22);
  ctx.strokeRect(x + 4, y + h * 0.69, w - 8, h * 0.23);

  ctx.fillStyle = '#243542';
  ctx.fillRect(x + 5, y + 6, w - 10, h * 0.26);
  rctx.fillStyle = '#141414';
  rctx.fillRect(x + 5, y + 6, w - 10, h * 0.26);
  ectx.fillStyle = '#ffdca0';
  ectx.fillRect(x + 6, y + 7, w - 12, h * 0.24);

  ctx.fillStyle = '#d4af37';
  ctx.fillRect(x + w - 6, y + h * 0.54, 2.8, 4.5);
  ctx.fillStyle = '#fff0c4';
  ctx.fillRect(x + w + 6, y + 10, 4.5, 6.5);
  ectx.fillStyle = '#ffd580';
  ectx.fillRect(x + w + 6, y + 10, 4.5, 6.5);
}

function drawGarageDoor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  trimColor: string,
  doorFill = '#ebe9e3',
  mctx?: CanvasRenderingContext2D
): void {
  if (mctx) {
    mctx.fillStyle = '#000000';
    mctx.fillRect(x - 4, y - 5, w + 8, h + 6);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.32)';
  ctx.fillRect(x - 3, y - 3, w + 6, h + 3);
  ctx.fillStyle = trimColor;
  ctx.fillRect(x - 3, y - 4, w + 6, 4);
  ctx.fillRect(x - 3, y, 3, h);
  ctx.fillRect(x + w, y, 3, h);

  ctx.fillStyle = doorFill;
  ctx.fillRect(x, y, w, h);
  const rows = 4;
  const rowH = h / rows;
  ctx.strokeStyle = 'rgba(0,0,0,0.26)';
  ctx.lineWidth = 1.6;
  for (let r = 0; r < rows; r++) {
    const ry = y + r * rowH;
    ctx.beginPath();
    ctx.moveTo(x, ry);
    ctx.lineTo(x + w, ry);
    ctx.stroke();
    const cols = 4;
    const cw = (w - 10) / cols;
    for (let c = 0; c < cols; c++) {
      const px = x + 5 + c * cw + 1.5;
      const pw = cw - 3;
      if (r === 0) {
        ctx.fillStyle = '#253542';
        ctx.fillRect(px, ry + 4, pw, rowH - 8);
      } else {
        ctx.strokeStyle = 'rgba(0,0,0,0.18)';
        ctx.strokeRect(px, ry + 3, pw, rowH - 6);
        ctx.strokeStyle = 'rgba(255,255,255,0.28)';
        ctx.strokeRect(px + 1, ry + 4, pw - 2, rowH - 8);
      }
    }
  }
}

function downsampleAndRelease(src: HTMLCanvasElement, targetSize: number): HTMLCanvasElement {
  if (src.width === targetSize && src.height === targetSize) {
    return src;
  }
  const out = document.createElement('canvas');
  out.width = targetSize;
  out.height = targetSize;
  const octx = out.getContext('2d')!;
  octx.drawImage(src, 0, 0, targetSize, targetSize);
  src.width = 0;
  src.height = 0;
  return out;
}

/**
 * Generates photorealistic PBR albedo + emissive + roughness + normal maps
 * for all 42 distinct Revere architectural styles (512 albedo / 256 PBR on desktop, 256 / 128 on mobile).
 */
export function createBuildingFacadeTextures(styleIndex: number, compact = false): FacadeTextures {
  const spec = STYLE_SPECS[styleIndex % STYLE_SPECS.length];
  const rand = seededRand(styleIndex * 9187 + 2026);

  const size = 512;
  const sc = size / 512;
  const S = (v: number) => Math.round(v * sc);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d', { willReadFrequently: true })!;

  const emitCanvas = document.createElement('canvas');
  emitCanvas.width = size;
  emitCanvas.height = size;
  const ectx = emitCanvas.getContext('2d', { willReadFrequently: true })!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d', { willReadFrequently: true })!;

  ctx.fillStyle = spec.baseColor;
  ctx.fillRect(0, 0, size, size);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);
  rctx.fillStyle = spec.siding === 'curtain' ? '#a4a4a4' : spec.siding === 'metal' ? '#b8b8b8' : '#e4e4e4';
  rctx.fillRect(0, 0, size, size);

  // 1. High-detail photorealistic base surface siding across full 512x512 canvas
  if (spec.siding === 'clapboard') {
    const plankH = 6;
    for (let y = 0; y < size; y += plankH) {
      // Subtle realistic New England painted clapboard / vinyl lap bevel (zero zebra moiré!)
      const g = ctx.createLinearGradient(0, y, 0, y + plankH);
      g.addColorStop(0, 'rgba(255,255,255,0.025)');
      g.addColorStop(0.68, 'rgba(255,255,255,0.0)');
      g.addColorStop(0.90, 'rgba(0,0,0,0.028)');
      g.addColorStop(1, 'rgba(0,0,0,0.052)');
      ctx.fillStyle = g;
      ctx.fillRect(0, y, size, plankH);
      // Gentle per-board painted tone variation
      const tone = (rand() - 0.5) * 0.022;
      if (Math.abs(tone) > 0.006) {
        ctx.fillStyle = tone > 0 ? `rgba(255,255,255,${tone.toFixed(3)})` : `rgba(0,0,0,${(-tone).toFixed(3)})`;
        ctx.fillRect(0, y, size, plankH - 1);
      }
      // Subtle plank butt-joint seam
      const seamX = Math.floor(rand() * size);
      ctx.fillStyle = 'rgba(0,0,0,0.035)';
      ctx.fillRect(seamX, y, 1, plankH);
    }
  } else if (spec.siding === 'brick') {
    // Realistic fine-scale New England running-bond brickwork (authentic masonry scale, never blocky!)
    const bh = 4;
    const bw = 11;
    ctx.fillStyle = '#9c9487'; // authentic weathered New England lime mortar
    ctx.fillRect(0, 0, size, size);
    const baseCol = new THREE.Color(spec.baseColor);
    const accCol = new THREE.Color(spec.accentColor);
    for (let row = 0; row < size / bh; row++) {
      const offset = (row % 2) * (bw * 0.5);
      for (let col = -1; col < size / bw + 1; col++) {
        const t = rand();
        const cMix = baseCol.clone().lerp(accCol, t);
        const kiln = 0.84 + rand() * 0.28;
        cMix.multiplyScalar(kiln);
        const bx = col * bw + offset + 0.5;
        const by = row * bh + 0.5;
        ctx.fillStyle = `#${cMix.getHexString()}`;
        ctx.fillRect(bx, by, bw - 1.1, bh - 1.1);
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
        ctx.fillRect(bx, by, bw - 1.1, 0.8);
        ctx.fillStyle = 'rgba(0,0,0,0.10)';
        ctx.fillRect(bx, by + bh - 1.9, bw - 1.1, 0.8);
      }
    }
  } else if (spec.siding === 'shingle') {
    const rowH = 9;
    for (let y = 0; y < size; y += rowH) {
      let x = -((y / rowH) % 2) * 6;
      while (x < size) {
        const sw = 9 + Math.floor(rand() * 8); // authentic Cape Cod cedar shake widths
        const shade = (rand() - 0.5) * 0.068;
        const g = ctx.createLinearGradient(x, y, x, y + rowH);
        g.addColorStop(0, shade > 0 ? `rgba(255,255,255,${(0.02 + shade).toFixed(3)})` : `rgba(0,0,0,${(0.015 - shade).toFixed(3)})`);
        g.addColorStop(0.84, shade > 0 ? `rgba(255,255,255,${(shade * 0.35).toFixed(3)})` : `rgba(0,0,0,${(0.03 - shade * 0.35).toFixed(3)})`);
        g.addColorStop(1, 'rgba(0,0,0,0.088)');
        ctx.fillStyle = g;
        ctx.fillRect(x, y, sw - 0.9, rowH);
        ctx.fillStyle = 'rgba(0,0,0,0.075)';
        ctx.fillRect(x + sw - 0.9, y, 0.9, rowH);
        x += sw;
      }
    }
  } else if (spec.siding === 'stucco') {
    // Organic troweled EIFS stucco plaster with soft fBm blotches & subtle fine grit
    const img = ctx.getImageData(0, 0, size, size);
    const d = img.data;
    const blotches = tileableFbm(6, 3, styleIndex * 37 + 19);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const f = blotches(x / size, y / size);
        const grit = (rand() - 0.5) * 14 + (f - 0.5) * 18;
        const i = (y * size + x) * 4;
        d[i] = Math.max(12, Math.min(248, d[i] + grit));
        d[i + 1] = Math.max(12, Math.min(248, d[i + 1] + grit));
        d[i + 2] = Math.max(12, Math.min(248, d[i + 2] + grit));
      }
    }
    ctx.putImageData(img, 0, 0);
  } else if (spec.siding === 'stone') {
    const bh = 22;
    const bw = 48;
    ctx.fillStyle = '#8d867b';
    ctx.fillRect(0, 0, size, size);
    const baseCol = new THREE.Color(spec.baseColor);
    const accCol = new THREE.Color(spec.accentColor);
    for (let row = 0; row < size / bh; row++) {
      const offset = (row % 2) * (bw / 2);
      for (let col = -1; col < size / bw + 1; col++) {
        const cMix = baseCol.clone().lerp(accCol, rand()).multiplyScalar(0.9 + rand() * 0.2);
        const sx = col * bw + offset + 2;
        const sy = row * bh + 2;
        ctx.fillStyle = `#${cMix.getHexString()}`;
        ctx.fillRect(sx, sy, bw - 4, bh - 4);
        ctx.fillStyle = 'rgba(255,255,255,0.11)';
        ctx.fillRect(sx, sy, bw - 4, 2);
        ctx.fillStyle = 'rgba(0,0,0,0.16)';
        ctx.fillRect(sx, sy + bh - 6, bw - 4, 2);
      }
    }
  } else if (spec.siding === 'metal') {
    for (let x = 0; x < size; x += 10) {
      const g = ctx.createLinearGradient(x, 0, x + 10, 0);
      g.addColorStop(0, 'rgba(255,255,255,0.16)');
      g.addColorStop(0.4, 'rgba(255,255,255,0.03)');
      g.addColorStop(0.6, 'rgba(0,0,0,0.18)');
      g.addColorStop(1, 'rgba(0,0,0,0.04)');
      ctx.fillStyle = g;
      ctx.fillRect(x, 0, 10, size);
    }
  } else if (spec.siding === 'woodSlat') {
    for (let y = 0; y < size; y += 28) {
      ctx.fillStyle = 'rgba(255,255,255,0.05)';
      ctx.fillRect(0, y, size, 2);
      ctx.fillStyle = 'rgba(0,0,0,0.12)';
      ctx.fillRect(0, y + 2, size, 1.5);
    }
    ctx.fillStyle = '#9c6839';
    ctx.fillRect(0, S(128), size, S(115));
    for (let x = 0; x < size; x += 8) {
      const shade = 0.86 + rand() * 0.26;
      const col = new THREE.Color('#9c6839').multiplyScalar(shade);
      ctx.fillStyle = `#${col.getHexString()}`;
      ctx.fillRect(x, S(128), 6.2, S(115));
      ctx.fillStyle = 'rgba(28,14,6,0.42)';
      ctx.fillRect(x + 6.2, S(128), 1.8, S(115));
    }
  } else if (spec.siding === 'curtain') {
    const rows = 7;
    const rowH = size / rows;
    for (let r = 0; r < rows; r++) {
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(0, r * rowH, size, 9);
      ctx.fillStyle = 'rgba(15,25,36,0.28)';
      ctx.fillRect(0, r * rowH + 9, size, 6);
    }
  }

  // 2. Architectural layouts
  const foundationH = S(30);
  const drawFoundation = (x0: number, w: number, brickSkirt = false) => {
    ctx.fillStyle = brickSkirt ? '#7d4436' : '#64686f';
    ctx.fillRect(x0, size - foundationH, w, foundationH);
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(x0, size - foundationH - 2, w, 2);
  };

  const drawShopFront = (
    sfY: number,
    sfH: number,
    bays: number,
    frameBg: string,
    lit = true,
    x0 = 0,
    totalW = size
  ) => {
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(x0, sfY - S(8), totalW, S(10));
    ctx.fillStyle = frameBg;
    ctx.fillRect(x0, sfY + S(3), totalW, sfH - S(3));
    const bayW = totalW / bays;
    for (let b = 0; b < bays; b++) {
      const bx = x0 + b * bayW + S(8);
      const bw = bayW - S(16);
      const winY = sfY + S(14);
      const winH = sfH - S(28);
      rctx.fillStyle = '#121212';
      rctx.fillRect(bx, winY, bw, winH);
      const shopGrad = ctx.createLinearGradient(bx, winY, bx, winY + winH);
      if (lit) {
        shopGrad.addColorStop(0, '#5a7890');
        shopGrad.addColorStop(0.32, '#a38962');
        shopGrad.addColorStop(0.75, '#594530');
        shopGrad.addColorStop(1, '#221c16');
      } else {
        shopGrad.addColorStop(0, '#4a6274');
        shopGrad.addColorStop(1, '#1a2530');
      }
      ctx.fillStyle = shopGrad;
      ctx.fillRect(bx, winY, bw, winH);
      // Subtle storefront sky reflection diagonal
      ctx.fillStyle = 'rgba(220,240,255,0.14)';
      ctx.beginPath();
      ctx.moveTo(bx, winY + winH * 0.45);
      ctx.lineTo(bx + bw * 0.65, winY);
      ctx.lineTo(bx + bw * 0.9, winY);
      ctx.lineTo(bx, winY + winH * 0.72);
      ctx.closePath();
      ctx.fill();
      if (lit) {
        ectx.fillStyle = '#e8c480';
        ectx.fillRect(bx + 2, winY + 2, bw - 4, winH - 4);
      }
      if (b === Math.floor(bays / 2)) {
        const dw = Math.min(bw * 0.42, S(34));
        const dx = bx + (bw - dw) * 0.5;
        ctx.fillStyle = '#191d22';
        ctx.fillRect(dx, winY + S(8), dw, sfH - S(20));
        ctx.fillStyle = '#cbd5e1';
        ctx.fillRect(dx + dw * 0.18, winY + sfH * 0.46, dw * 0.64, 2);
      }
    }
  };

  // Helper: realistic commercial side/rear masonry wall on right half [half..size]
  // [half .. 3*size/4] = clean pilastered blank wall (ZERO windows!)
  // [3*size/4 .. size] = pilastered masonry wall + steel utility service door & high vent
  const drawCommercialMasonryBack = (kickHex: string) => {
    const half = size / 2;
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(half, 0, half, S(12));
    // Architectural vertical masonry pilasters (breaks up long commercial rear/side walls realistically!)
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(half, S(12), S(10), size - S(12));
    ctx.fillRect(half + S(122), S(12), S(12), size - S(12));
    ctx.fillRect(size - S(10), S(12), S(10), size - S(12));
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(half + S(10), S(12), S(4), size - S(12));
    ctx.fillRect(half + S(134), S(12), S(4), size - S(12));
    // Lower masonry kickplate / foundation band
    ctx.fillStyle = kickHex;
    ctx.fillRect(half, size - S(42), half, S(42));
    // Single steel utility service door + wall meter box in [3*size/4..size]
    ctx.fillStyle = '#474e56';
    ctx.fillRect(S(426), size - S(164), S(44), S(138));
    ctx.strokeStyle = 'rgba(0,0,0,0.35)';
    ctx.lineWidth = 2;
    ctx.strokeRect(S(426), size - S(164), S(44), S(138));
    ctx.fillStyle = '#9aa3ad';
    ctx.fillRect(S(462), size - S(94), S(4), S(10));
    // Small architectural louver vent high on service bay
    ctx.fillStyle = '#3d444c';
    ctx.fillRect(S(430), S(74), S(36), S(24));
  };

  if (
    spec.layout === 'curtain' ||
    spec.layout === 'hotelSand' ||
    spec.layout === 'curtainDark' ||
    spec.layout === 'brickTower'
  ) {
    const storefrontH = Math.floor(size * 0.22);
    const upperBottom = size - storefrontH;
    const cols = spec.layout === 'curtainDark' ? 6 : spec.layout === 'hotelSand' ? 4 : 5;
    const rows = spec.layout === 'brickTower' ? 5 : 6;
    const cellW = size / cols;
    const cellH = upperBottom / rows;
    for (let r = 0; r < rows; r++) {
      if (spec.layout === 'brickTower' || spec.layout === 'hotelSand') {
        ctx.fillStyle = spec.trimColor;
        ctx.fillRect(0, r * cellH, size, 4);
      }
      for (let c = 0; c < cols; c++) {
        const padX = spec.layout === 'curtain' || spec.layout === 'curtainDark' ? cellW * 0.1 : cellW * 0.22;
        const padY = cellH * 0.2;
        drawHouseWindow(
          ctx,
          ectx,
          rctx,
          c * cellW + padX,
          r * cellH + padY,
          cellW - padX * 2,
          cellH - padY * 1.9,
          spec.trimColor,
          undefined,
          rand() < spec.litChance,
          rand,
          spec.layout === 'brickTower'
        );
      }
    }
    drawShopFront(size - storefrontH, storefrontH, 3, spec.layout === 'hotelSand' ? '#362d26' : '#232c36');
  } else if (spec.layout === 'storefront' || spec.layout === 'storefrontLight') {
    // 2-Half Multi-Story Mixed-Use Storefront (Broadway / Shirley Ave):
    // Left half = street-facing ground retail + 2 upper floors; Right half = brick side/rear with sparse upper windows!
    const half = size / 2;
    const storefrontH = Math.floor(size * 0.34);
    const upperBottom = size - storefrontH;
    const cols = 3;
    const rows = 2;
    const cellW = half / cols;
    const cellH = upperBottom / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const padX = cellW * 0.28;
        const padY = cellH * 0.22;
        drawHouseWindow(
          ctx,
          ectx,
          rctx,
          c * cellW + padX,
          r * cellH + padY,
          cellW - padX * 2,
          cellH - padY * 1.9,
          spec.trimColor,
          undefined,
          rand() < spec.litChance,
          rand,
          true
        );
      }
    }
    drawShopFront(size - storefrontH, storefrontH, 2, '#25201e', true, 0, half);
    drawCommercialMasonryBack('#5a544d');
    // Modest single upper-floor side window on service half only (never repeating ground shopfronts on alleys!)
    drawHouseWindow(ctx, ectx, rctx, S(434), S(62), S(30), S(74), spec.trimColor, undefined, rand() < 0.2, rand, true);
  } else if (
    spec.layout === 'plazaStucco' ||
    spec.layout === 'modernRetail' ||
    spec.layout === 'shopBrick1' ||
    spec.layout === 'shopTan1' ||
    spec.layout === 'shopClap1'
  ) {
    // 2-Half Single-Story Commercial / Retail Plaza Storefront:
    // Left half [0..half] = clean 1-story storefront frieze + 2 glass display bays & door
    // Right half [half..size] = solid brick/stucco/clapboard side & rear walls (ZERO fake glass on backs of strip malls!)
    const half = size / 2;
    const friezeH = Math.floor(size * 0.34);
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(0, 0, half, S(12));
    ctx.fillRect(0, friezeH - S(6), half, S(8));
    const kickHex =
      spec.layout === 'plazaStucco'
        ? '#8c7e6c'
        : spec.layout === 'modernRetail'
          ? '#262b30'
          : spec.layout === 'shopClap1'
            ? '#687078'
            : '#5c4b42';
    ctx.fillStyle = kickHex;
    ctx.fillRect(0, size - S(46), half, S(46));
    drawShopFront(friezeH + S(4), size - friezeH - S(50), 2, '#24292f', true, 0, half);
    drawCommercialMasonryBack(kickHex);
  } else if (spec.layout === 'civicStone') {
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(0, 0, size, S(24));
    ctx.fillRect(0, S(210), size, S(12));
    for (let c = 0; c < 4; c++) {
      const wx = S(32) + c * S(122);
      drawHouseWindow(ctx, ectx, rctx, wx, S(56), S(54), S(126), spec.trimColor, undefined, rand() < 0.35, rand, true);
      drawHouseWindow(ctx, ectx, rctx, wx, S(254), S(54), S(148), spec.trimColor, undefined, rand() < 0.4, rand, true);
    }
    drawFoundation(0, size, false);
  } else if (spec.layout === 'industrial') {
    // 2-Half Warehouse / Auto Shop: left half = 1 wide roll-up service bay + clerestory; right half = blank corrugated steel!
    ctx.fillStyle = '#686e75';
    ctx.fillRect(0, size - S(186), size, S(186));
    for (let c = 0; c < 3; c++) {
      drawHouseWindow(ctx, ectx, rctx, S(20) + c * S(78), S(58), S(54), S(38), '#cfd6dc', undefined, rand() < 0.25, rand, false);
    }
    drawGarageDoor(ctx, S(42), size - S(178), S(172), S(178), '#d6dce2', '#b8bec5');
    drawCommercialMasonryBack('#585e64');
  } else if (spec.layout === 'fireStation') {
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(0, 0, size, S(14));
    ctx.fillRect(0, S(202), size, S(14));
    for (let c = 0; c < 4; c++) {
      drawHouseWindow(ctx, ectx, rctx, S(36) + c * S(120), S(46), S(52), S(116), spec.trimColor, undefined, rand() < 0.45, rand, true);
    }
    drawGarageDoor(ctx, S(42), size - S(268), S(186), S(268), spec.trimColor, '#b91c1c');
    drawGarageDoor(ctx, S(280), size - S(268), S(186), S(268), spec.trimColor, '#b91c1c');
  } else if (spec.layout === 'brickApt' || spec.layout === 'schoolBrick') {
    const cols = spec.layout === 'schoolBrick' ? 5 : 4;
    const rows = spec.layout === 'schoolBrick' ? 3 : 4;
    const upperBottom = size - foundationH;
    const cellW = size / cols;
    const cellH = upperBottom / rows;
    if (spec.layout === 'schoolBrick') {
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(0, 0, size, S(16));
      ctx.fillRect(0, S(162), size, S(8));
    }
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const padX = spec.layout === 'schoolBrick' ? cellW * 0.22 : cellW * 0.32;
        const padY = cellH * 0.24;
        drawHouseWindow(
          ctx,
          ectx,
          rctx,
          c * cellW + padX,
          r * cellH + padY,
          cellW - padX * 2,
          cellH - padY * 1.9,
          spec.trimColor,
          undefined,
          rand() < spec.litChance,
          rand,
          true
        );
      }
    }
    drawFoundation(0, size, false);
  } else if (spec.layout === 'church') {
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(0, 0, size, S(14));
    for (let c = 0; c < 4; c++) {
      drawHouseWindow(ctx, ectx, rctx, S(42) + c * S(122), S(78), S(48), S(255), spec.trimColor, undefined, true, rand, true, true);
    }
    drawFoundation(0, size, false);
  } else {
    // RESIDENTIAL 3-ZONE ATLAS:
    //   [0.00 .. 0.50] = Street-facing FRONT wall (door + accurate windows)
    //   [0.50 .. 0.75] = Pure solid siding (ZERO windows — prevents repeating side walls & squished alcoves!)
    //   [0.75 .. 1.00] = Single architectural side-window bay (strictly 1 modest window per floor!)
    const half = size / 2;
    let mctx: CanvasRenderingContext2D | undefined;
    let maskCanvas: HTMLCanvasElement | undefined;
    if (spec.tintMask) {
      maskCanvas = document.createElement('canvas');
      maskCanvas.width = size;
      maskCanvas.height = size;
      mctx = maskCanvas.getContext('2d', { willReadFrequently: true })!;
      mctx.fillStyle = '#ffffff';
      mctx.fillRect(0, 0, size, size);
    }

    const maskOut = (mx: number, my: number, mw: number, mh: number) => {
      if (!mctx) return;
      mctx.fillStyle = '#000000';
      mctx.fillRect(mx, my, mw, mh);
    };

    // Corner boards & eave fascia trim (never tinted! Only at outer corners of front half so solid siding tiles cleanly!)
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(0, 0, S(7), size);
    ctx.fillRect(half - S(7), 0, S(7), size);
    ctx.fillRect(0, 0, size, S(9));
    maskOut(0, 0, S(8), size);
    maskOut(half - S(8), 0, S(8), size);
    maskOut(0, 0, size, S(10));

    if (spec.layout === 'coastalRaised') {
      ctx.fillStyle = '#8b8274';
      ctx.fillRect(0, size - S(130), size, S(130));
      ctx.strokeStyle = 'rgba(30,24,18,0.35)';
      ctx.lineWidth = 1.2;
      for (let x = -size; x < size * 2; x += 14) {
        ctx.beginPath();
        ctx.moveTo(x, size - S(130));
        ctx.lineTo(x + S(130), size);
        ctx.moveTo(x + S(130), size - S(130));
        ctx.lineTo(x, size);
        ctx.stroke();
      }
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(0, size - S(134), size, S(6));
      maskOut(0, size - S(136), size, S(136));
    } else {
      drawFoundation(0, size, spec.layout === 'ranchBrick' || spec.layout === 'cottageFourBay');
      maskOut(0, size - foundationH - 4, size, foundationH + 4);
    }

    // Helper: draw clean single-column side window bay strictly inside [390..498] (u = 0.76..0.99)
    const drawSide1Story = (winW = 32, winH = 124) => {
      drawHouseWindow(ctx, ectx, rctx, S(448 - winW / 2), size - foundationH - S(212), S(winW), S(winH), spec.trimColor, undefined, rand() < 0.22, rand, true, false, mctx);
    };
    const drawSide2Story = (winW = 28, upperOnly = false) => {
      drawHouseWindow(ctx, ectx, rctx, S(448 - winW / 2), S(80), S(winW), S(90), spec.trimColor, undefined, rand() < 0.22, rand, true, false, mctx);
      if (!upperOnly) {
        drawHouseWindow(ctx, ectx, rctx, S(448 - winW / 2), size - foundationH - S(168), S(winW), S(92), spec.trimColor, undefined, rand() < 0.22, rand, true, false, mctx);
      }
    };
    const drawSide3Story = () => {
      drawHouseWindow(ctx, ectx, rctx, S(436), S(56), S(26), S(72), spec.trimColor, undefined, rand() < 0.2, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(436), S(200), S(26), S(72), spec.trimColor, undefined, rand() < 0.2, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(436), S(344), S(26), S(72), spec.trimColor, undefined, rand() < 0.2, rand, true, false, mctx);
    };

    if (spec.layout === 'colonial') {
      const w2 = S(30), h2 = S(100);
      for (const cx of [52, 128, 204]) {
        drawHouseWindow(ctx, ectx, rctx, S(cx) - w2 / 2, S(76), w2, h2, spec.trimColor, spec.shutterColor, rand() < spec.litChance, rand, true, false, mctx);
      }
      drawEntryDoor(ctx, ectx, rctx, S(110), size - foundationH - S(176), S(36), S(174), spec.trimColor, spec.doorColor, mctx);
      for (const cx of [52, 204]) {
        drawHouseWindow(ctx, ectx, rctx, S(cx) - w2 / 2, size - foundationH - S(172), w2, S(104), spec.trimColor, spec.shutterColor, rand() < spec.litChance, rand, true, false, mctx);
      }
      drawSide2Story(28, false);
    } else if (spec.layout === 'colonialSideHall') {
      drawHouseWindow(ctx, ectx, rctx, S(43), S(76), S(30), S(100), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(128), S(76), S(86), S(100), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawEntryDoor(ctx, ectx, rctx, S(40), size - foundationH - S(176), S(36), S(174), spec.trimColor, spec.doorColor, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(124), size - foundationH - S(172), S(92), S(106), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawSide2Story(28, true);
    } else if (spec.layout === 'twoFamilyTwin') {
      for (const cx of [64, 152, 204]) {
        drawHouseWindow(ctx, ectx, rctx, S(cx - 15), S(76), S(30), S(100), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      }
      drawEntryDoor(ctx, ectx, rctx, S(28), size - foundationH - S(174), S(34), S(172), spec.trimColor, spec.doorColor, mctx);
      drawEntryDoor(ctx, ectx, rctx, S(74), size - foundationH - S(174), S(34), S(172), spec.trimColor, spec.doorColor, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(137), size - foundationH - S(170), S(30), S(102), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(189), size - foundationH - S(170), S(30), S(102), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawSide2Story(26, false);
    } else if (spec.layout === 'vinylMulti') {
      const floorsY = [54, 198, 342];
      for (let f = 0; f < 3; f++) {
        const fy = S(floorsY[f]);
        if (f === 2) {
          drawEntryDoor(ctx, ectx, rctx, S(40), size - foundationH - S(138), S(36), S(136), spec.trimColor, spec.doorColor, mctx);
        } else {
          drawHouseWindow(ctx, ectx, rctx, S(43), fy, S(30), S(78), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
        }
        drawHouseWindow(ctx, ectx, rctx, S(136), fy, S(30), S(78), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
        drawHouseWindow(ctx, ectx, rctx, S(178), fy, S(30), S(78), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      }
      drawSide3Story();
    } else if (spec.layout === 'tripleDeckerShingle') {
      // 3-Story Shingle Triple-Decker: right-side entry + stacked left bay windows!
      const floorsY = [54, 198, 342];
      for (let f = 0; f < 3; f++) {
        const fy = S(floorsY[f]);
        drawHouseWindow(ctx, ectx, rctx, S(34), fy, S(86), S(78), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
        if (f === 2) {
          drawEntryDoor(ctx, ectx, rctx, S(178), size - foundationH - S(138), S(36), S(136), spec.trimColor, spec.doorColor, mctx);
        } else {
          drawHouseWindow(ctx, ectx, rctx, S(181), fy, S(30), S(78), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
        }
      }
      drawSide3Story();
    } else if (spec.layout === 'tripleDeckerCenter') {
      // 3-Story Central-Hall Revere Triple-Decker: centered door + symmetric flanking windows
      const floorsY = [54, 198, 342];
      for (let f = 0; f < 3; f++) {
        const fy = S(floorsY[f]);
        drawHouseWindow(ctx, ectx, rctx, S(34), fy, S(32), S(78), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
        if (f === 2) {
          drawEntryDoor(ctx, ectx, rctx, S(110), size - foundationH - S(138), S(36), S(136), spec.trimColor, spec.doorColor, mctx);
        } else {
          drawHouseWindow(ctx, ectx, rctx, S(112), fy, S(32), S(78), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
        }
        drawHouseWindow(ctx, ectx, rctx, S(190), fy, S(32), S(78), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      }
      drawSide3Story();
    } else if (spec.layout === 'cape') {
      drawEntryDoor(ctx, ectx, rctx, S(110), size - foundationH - S(222), S(36), S(220), spec.trimColor, spec.doorColor, mctx);
      for (const cx of [50, 206]) {
        drawHouseWindow(ctx, ectx, rctx, S(cx - 17), size - foundationH - S(218), S(34), S(136), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      }
      drawSide1Story(30, 122);
    } else if (spec.layout === 'ranchClapboard') {
      drawEntryDoor(ctx, ectx, rctx, S(40), size - foundationH - S(220), S(36), S(218), spec.trimColor, spec.doorColor, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(100), size - foundationH - S(216), S(74), S(134), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(194), size - foundationH - S(216), S(34), S(134), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawSide1Story(32, 122);
    } else if (spec.layout === 'cottageShingle') {
      drawEntryDoor(ctx, ectx, rctx, S(110), size - foundationH - S(220), S(36), S(218), spec.trimColor, spec.doorColor, mctx);
      for (const cx of [52, 204]) {
        drawHouseWindow(ctx, ectx, rctx, S(cx - 15), size - foundationH - S(216), S(30), S(134), spec.trimColor, spec.shutterColor, rand() < spec.litChance, rand, true, false, mctx);
      }
      drawSide1Story(30, 122);
    } else if (spec.layout === 'capeBayWindow') {
      // 1-Story Clapboard Bay-Window Cape: left entry + single wide 3-pane living-room bay window
      drawEntryDoor(ctx, ectx, rctx, S(40), size - foundationH - S(220), S(36), S(218), spec.trimColor, spec.doorColor, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(112), size - foundationH - S(216), S(108), S(138), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawSide1Story(30, 120);
    } else if (spec.layout === 'ranchGarage') {
      // 1-Story Photo-Tintable Ranch with integrated left garage + center door + right picture window
      drawGarageDoor(ctx, S(18), size - foundationH - S(230), S(86), S(230), spec.trimColor, '#eae8e1', mctx);
      drawEntryDoor(ctx, ectx, rctx, S(118), size - foundationH - S(218), S(34), S(216), spec.trimColor, spec.doorColor, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(168), size - foundationH - S(214), S(64), S(132), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawSide1Story(32, 118);
    } else if (spec.layout === 'bungalowShingle') {
      // 1-Story Shingle Craftsman Bungalow: left door + two closely paired mullioned windows
      drawEntryDoor(ctx, ectx, rctx, S(40), size - foundationH - S(218), S(36), S(216), spec.trimColor, spec.doorColor, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(114), size - foundationH - S(212), S(36), S(132), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(156), size - foundationH - S(212), S(36), S(132), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawSide1Story(30, 118);
    } else if (spec.layout === 'cottageFourBay') {
      // 1-Story Symmetrical New England Cottage with 4 narrow shuttered windows & brick skirt
      drawEntryDoor(ctx, ectx, rctx, S(110), size - foundationH - S(218), S(36), S(216), spec.trimColor, spec.doorColor, mctx);
      for (const wx of [26, 66, 166, 206]) {
        drawHouseWindow(ctx, ectx, rctx, S(wx), size - foundationH - S(212), S(24), S(126), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      }
      drawSide1Story(28, 120);
    } else if (spec.layout === 'ranchModernBlack') {
      // 1-Story Modern Renovated Ranch: matte-black frames + wide horizontal picture window
      drawEntryDoor(ctx, ectx, rctx, S(40), size - foundationH - S(220), S(36), S(218), spec.trimColor, spec.doorColor, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(106), size - foundationH - S(212), S(114), S(124), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawSide1Story(34, 116);
    } else if (spec.layout === 'cottageRightEntry') {
      // 1-Story Right-Entry Coastal Shingle Cottage: left paired windows + right entry door
      drawHouseWindow(ctx, ectx, rctx, S(34), size - foundationH - S(214), S(48), S(132), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(102), size - foundationH - S(214), S(48), S(132), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawEntryDoor(ctx, ectx, rctx, S(180), size - foundationH - S(220), S(36), S(218), spec.trimColor, spec.doorColor, mctx);
      drawSide1Story(30, 120);
    } else if (spec.layout === 'gambrelColonial') {
      // 2-Story Dutch/Gambrel Colonial: 2 wide upper shuttered windows + centered Georgian door & flanking lower windows
      for (const cx of [66, 190]) {
        drawHouseWindow(ctx, ectx, rctx, S(cx - 17), S(76), S(34), S(100), spec.trimColor, spec.shutterColor, rand() < spec.litChance, rand, true, false, mctx);
      }
      drawEntryDoor(ctx, ectx, rctx, S(110), size - foundationH - S(176), S(36), S(174), spec.trimColor, spec.doorColor, mctx);
      for (const cx of [54, 202]) {
        drawHouseWindow(ctx, ectx, rctx, S(cx - 15), size - foundationH - S(172), S(30), S(104), spec.trimColor, spec.shutterColor, rand() < spec.litChance, rand, true, false, mctx);
      }
      drawSide2Story(28, false);
    } else if (spec.layout === 'victorianShingle') {
      // 2-Story Shingle Victorian: tall narrow paired upper windows + left entry + lower bay
      drawHouseWindow(ctx, ectx, rctx, S(44), S(68), S(28), S(112), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(128), S(68), S(30), S(112), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(168), S(68), S(30), S(112), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawEntryDoor(ctx, ectx, rctx, S(40), size - foundationH - S(178), S(36), S(176), spec.trimColor, spec.doorColor, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(126), size - foundationH - S(172), S(84), S(110), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawSide2Story(26, false);
    } else if (spec.layout === 'modernTwoFamily') {
      // 2-Story Modern 2-Family: matte-black trim, twin left doors + stacked wide contemporary windows
      drawHouseWindow(ctx, ectx, rctx, S(36), S(74), S(56), S(100), spec.trimColor, undefined, rand() < spec.litChance, rand, false, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(126), S(74), S(92), S(100), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawEntryDoor(ctx, ectx, rctx, S(28), size - foundationH - S(174), S(34), S(172), spec.trimColor, spec.doorColor, mctx);
      drawEntryDoor(ctx, ectx, rctx, S(72), size - foundationH - S(174), S(34), S(172), spec.trimColor, spec.doorColor, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(126), size - foundationH - S(170), S(92), S(104), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawSide2Story(32, true);
    } else if (spec.layout === 'modernDarkTrim') {
      drawHouseWindow(ctx, ectx, rctx, S(38), S(74), S(42), S(100), spec.trimColor, undefined, rand() < spec.litChance, rand, false, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(126), S(74), S(90), S(100), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawEntryDoor(ctx, ectx, rctx, S(40), size - foundationH - S(176), S(38), S(174), spec.trimColor, spec.doorColor, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(120), size - foundationH - S(172), S(100), S(110), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawSide2Story(32, true);
    } else if (spec.layout === 'tudorStucco') {
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(0, S(228), size, S(9));
      for (const tx of [18, 92, 166, 236, 300, 396, 488]) {
        ctx.fillRect(S(tx), S(10), S(8), S(222));
      }
      drawHouseWindow(ctx, ectx, rctx, S(36), S(74), S(42), S(102), spec.trimColor, undefined, rand() < spec.litChance, rand);
      drawHouseWindow(ctx, ectx, rctx, S(178), S(74), S(42), S(102), spec.trimColor, undefined, rand() < spec.litChance, rand);
      drawEntryDoor(ctx, ectx, rctx, S(108), size - foundationH - S(176), S(40), S(174), spec.trimColor, spec.doorColor);
      drawHouseWindow(ctx, ectx, rctx, S(36), size - foundationH - S(172), S(42), S(106), spec.trimColor, undefined, rand() < spec.litChance, rand);
      drawHouseWindow(ctx, ectx, rctx, S(178), size - foundationH - S(172), S(42), S(106), spec.trimColor, undefined, rand() < spec.litChance, rand);
      drawSide2Story(32, true);
    } else if (spec.layout === 'ranchBrick') {
      ctx.fillStyle = '#8b4938';
      ctx.fillRect(S(8), size - S(200), half - S(16), S(170));
      drawGarageDoor(ctx, S(18), size - foundationH - S(236), S(86), S(236), spec.trimColor);
      drawEntryDoor(ctx, ectx, rctx, S(118), size - foundationH - S(220), S(34), S(218), spec.trimColor, spec.doorColor);
      drawHouseWindow(ctx, ectx, rctx, S(166), size - foundationH - S(216), S(66), S(134), spec.trimColor, undefined, rand() < spec.litChance, rand, true);
      drawSide1Story(32, 120);
    } else if (spec.layout === 'raisedRanch') {
      drawGarageDoor(ctx, S(22), size - foundationH - S(172), S(92), S(172), spec.trimColor);
      drawEntryDoor(ctx, ectx, rctx, S(136), size - foundationH - S(174), S(36), S(172), spec.trimColor, spec.doorColor);
      drawHouseWindow(ctx, ectx, rctx, S(194), size - foundationH - S(156), S(34), S(88), spec.trimColor, undefined, rand() < 0.25, rand);
      drawHouseWindow(ctx, ectx, rctx, S(24), S(74), S(90), S(104), spec.trimColor, undefined, rand() < spec.litChance, rand, true);
      drawHouseWindow(ctx, ectx, rctx, S(142), S(74), S(28), S(100), spec.trimColor, spec.shutterColor, rand() < spec.litChance, rand);
      drawHouseWindow(ctx, ectx, rctx, S(198), S(74), S(28), S(100), spec.trimColor, spec.shutterColor, rand() < spec.litChance, rand);
      drawSide2Story(30, true);
    } else if (spec.layout === 'coastalRaised') {
      drawEntryDoor(ctx, ectx, rctx, S(108), size - S(326), S(40), S(192), spec.trimColor, spec.doorColor);
      drawHouseWindow(ctx, ectx, rctx, S(28), size - S(322), S(54), S(130), spec.trimColor, undefined, rand() < spec.litChance, rand);
      drawHouseWindow(ctx, ectx, rctx, S(174), size - S(322), S(54), S(130), spec.trimColor, undefined, rand() < spec.litChance, rand);
      drawHouseWindow(ctx, ectx, rctx, S(432), size - S(314), S(36), S(116), spec.trimColor, undefined, rand() < 0.25, rand);
    } else if (spec.layout === 'garage') {
      drawGarageDoor(ctx, S(44), size - foundationH - S(290), S(168), S(290), spec.trimColor);
      drawHouseWindow(ctx, ectx, rctx, S(432), size - foundationH - S(225), S(32), S(92), spec.trimColor, undefined, false, rand);
    }

    // Apply pixel-perfect siding mask into roughnessMap Red channel (G channel stays PBR roughness!)
    if (maskCanvas && mctx) {
      const md = mctx.getImageData(0, 0, size, size).data;
      const rImg = rctx.getImageData(0, 0, size, size);
      const rd = rImg.data;
      for (let i = 0; i < md.length; i += 4) {
        rd[i] = md[i];
      }
      rctx.putImageData(rImg, 0, 0);
      maskCanvas.width = 0;
      maskCanvas.height = 0;
    }
  }

  // Realistic roof-eave shadow at top & ground-contact ambient occlusion at base
  const aoGrad = ctx.createLinearGradient(0, 0, 0, size);
  aoGrad.addColorStop(0, 'rgba(0,0,0,0.34)');
  aoGrad.addColorStop(0.08, 'rgba(0,0,0,0.04)');
  aoGrad.addColorStop(0.82, 'rgba(0,0,0,0.04)');
  aoGrad.addColorStop(1, 'rgba(0,0,0,0.38)');
  ctx.fillStyle = aoGrad;
  ctx.fillRect(0, 0, size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d', { willReadFrequently: true })!;
  bctx.fillStyle = '#888888';
  bctx.fillRect(0, 0, size, size);

  if (spec.siding === 'clapboard') {
    const plankH = 6;
    for (let y = 0; y < size; y += plankH) {
      const bg = bctx.createLinearGradient(0, y, 0, y + plankH);
      bg.addColorStop(0, '#828282');
      bg.addColorStop(0.35, '#8e8e8e');
      bg.addColorStop(0.88, '#9a9a9a');
      bg.addColorStop(1, '#787878');
      bctx.fillStyle = bg;
      bctx.fillRect(0, y, size, plankH);
    }
  } else if (spec.siding === 'brick') {
    bctx.fillStyle = '#686868';
    bctx.fillRect(0, 0, size, size);
    const bh = 6;
    const bw = 15;
    for (let row = 0; row < size / bh; row++) {
      const offset = (row % 2) * (bw * 0.5);
      for (let col = -1; col < size / bw + 1; col++) {
        const hv = 154 + Math.floor(rand() * 18);
        bctx.fillStyle = `rgb(${hv},${hv},${hv})`;
        bctx.fillRect(col * bw + offset + 1.0, row * bh + 1.0, bw - 1.8, bh - 1.8);
      }
    }
  } else if (spec.siding === 'shingle') {
    const rowH = 9;
    for (let y = 0; y < size; y += rowH) {
      const bg = bctx.createLinearGradient(0, y, 0, y + rowH);
      bg.addColorStop(0, '#808080');
      bg.addColorStop(0.32, '#909090');
      bg.addColorStop(0.88, '#9e9e9e');
      bg.addColorStop(1, '#747474');
      bctx.fillStyle = bg;
      bctx.fillRect(0, y, size, rowH);
      for (let x = ((y / rowH) % 2) * 6; x < size; x += 13) {
        bctx.fillStyle = '#767676';
        bctx.fillRect(x, y, 1.0, rowH);
      }
    }
  } else if (spec.siding === 'metal') {
    for (let x = 0; x < size; x += 10) {
      bctx.fillStyle = '#b4b4b4';
      bctx.fillRect(x, 0, 5, size);
      bctx.fillStyle = '#686868';
      bctx.fillRect(x + 5, 0, 5, size);
    }
  } else if (spec.siding === 'woodSlat') {
    for (let x = 0; x < size; x += 8) {
      bctx.fillStyle = '#b0b0b0';
      bctx.fillRect(x, S(128), 6, S(115));
      bctx.fillStyle = '#5c5c5c';
      bctx.fillRect(x + 6, S(128), 2, S(115));
    }
  } else if (spec.siding === 'stone') {
    bctx.fillStyle = '#5c5c5c';
    bctx.fillRect(0, 0, size, size);
    const bh = 22;
    const bw = 48;
    for (let row = 0; row < size / bh; row++) {
      const off = (row % 2) * (bw / 2);
      for (let col = -1; col < size / bw + 1; col++) {
        bctx.fillStyle = '#aeaeae';
        bctx.fillRect(col * bw + off + 2, row * bh + 2, bw - 4, bh - 4);
      }
    }
  } else if (spec.siding === 'stucco') {
    const bImg = bctx.getImageData(0, 0, size, size);
    const bd = bImg.data;
    const bumps = tileableFbm(12, 3, styleIndex * 29 + 7);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const hv = Math.round(118 + bumps(x / size, y / size) * 32);
        const i = (y * size + x) * 4;
        bd[i] = bd[i + 1] = bd[i + 2] = hv;
      }
    }
    bctx.putImageData(bImg, 0, 0);
  }

  // Deeply recess glossy glass windows in heightmap so sunlight catches window jambs cleanly!
  {
    const rd = rctx.getImageData(0, 0, size, size).data;
    const bImg = bctx.getImageData(0, 0, size, size);
    const bd = bImg.data;
    for (let i = 0; i < rd.length; i += 4) {
      if (rd[i + 1] < 60) {
        bd[i] = 36;
        bd[i + 1] = 36;
        bd[i + 2] = 36;
      }
    }
    bctx.putImageData(bImg, 0, 0);
  }

  const albedoSize = compact ? 256 : 512;
  const secSize = compact ? 128 : 256;
  const normalSize = compact ? 256 : 512;
  const finalColorCanvas = downsampleAndRelease(colorCanvas, albedoSize);
  const finalEmitCanvas = downsampleAndRelease(emitCanvas, secSize);
  const finalRoughCanvas = downsampleAndRelease(roughCanvas, secSize);
  const finalBumpCanvas = downsampleAndRelease(bumpCanvas, normalSize);

  const map = new THREE.CanvasTexture(finalColorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = compact ? 2 : 8;

  const emissiveMap = new THREE.CanvasTexture(finalEmitCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(finalRoughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const normalStrength =
    spec.siding === 'brick' || spec.siding === 'stone'
      ? 1.05
      : spec.siding === 'clapboard' || spec.siding === 'shingle'
        ? 0.72
        : 0.9;
  const normalMap = heightCanvasToNormalMap(
    finalBumpCanvas,
    normalStrength,
    THREE.RepeatWrapping,
    THREE.RepeatWrapping,
    true
  );

  return { map, emissiveMap, roughnessMap, bumpMap: roughnessMap, normalMap };
}

export function createStripedAwningTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  for (let x = 0; x < 128; x += 32) {
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x, 0, 16, 64);
    ctx.fillStyle = '#d4d8dc';
    ctx.fillRect(x + 16, 0, 16, 64);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(3, 1);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export type RoadMarkingStyle =
  | 'local'
  | 'major2'
  | 'major2p'
  | 'beach1'
  | 'beach2'
  | 'broadway'
  | 'park1'
  | 'park1s'
  | 'park4'
  | 'shoulder30'
  | 'shoulder38'
  | 'shoulders1'
  | 'shoulders2'
  | 'shoulders3'
  | 'major3_21'
  | 'major3_12'
  | 'major4'
  | 'oneway1'
  | 'oneway2'
  | 'oneway3'
  | 'oneway4';

interface SharedAsphaltBase {
  baseCanvas: HTMLCanvasElement;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
}

let cachedAsphaltBase: SharedAsphaltBase | null = null;

function getSharedAsphaltBase(): SharedAsphaltBase {
  if (cachedAsphaltBase) return cachedAsphaltBase;

  const S = 512;
  const seed = 4241;
  const [br, bg, bb] = [50, 54, 60];

  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.createImageData(S, S);
  const d = img.data;

  const rc = document.createElement('canvas');
  rc.width = S;
  rc.height = S;
  const rctx = rc.getContext('2d', { willReadFrequently: true })!;
  const rImg = rctx.createImageData(S, S);
  const rd = rImg.data;

  const bc = document.createElement('canvas');
  bc.width = S;
  bc.height = S;
  const bctx = bc.getContext('2d', { willReadFrequently: true })!;
  const bImg = bctx.createImageData(S, S);
  const bd = bImg.data;

  const rand = seededRand(seed);

  // 1. Continuous multi-octave weathered asphalt aggregate + mineral stone flecks + wheel-track wear (computed ONCE!)
  const mediumNoise = tileableFbm(24, 2, seed + 311);
  const macroNoise = tileableFbm(6, 3, seed);
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const macro = macroNoise(u, v);
      const med = mediumNoise(u, v);
      const grain = (rand() - 0.5) * 26;
      const speck = rand();

      const dL = Math.abs(u - 0.27);
      const dR = Math.abs(u - 0.73);
      const rut = Math.max(0, 1 - dL * 7.5) + Math.max(0, 1 - dR * 7.5);
      const oil = Math.max(0, 1 - dL * 18) * 0.45 + Math.max(0, 1 - dR * 18) * 0.45;
      const gutter = Math.max(0, 1 - u * 16) + Math.max(0, 1 - (1 - u) * 16);

      let lumShift = (macro - 0.5) * 26 + (med - 0.5) * 18 + grain - rut * 10 - oil * 4.5 - gutter * 16;
      let warm = 0;
      if (speck > 0.945) {
        lumShift += 34;
        warm = 4;
      } else if (speck < 0.045) {
        lumShift -= 22;
      }

      const idx = (y * S + x) * 4;
      d[idx] = Math.max(12, Math.min(235, Math.round(br + lumShift + warm)));
      d[idx + 1] = Math.max(12, Math.min(235, Math.round(bg + lumShift + warm * 0.6)));
      d[idx + 2] = Math.max(14, Math.min(235, Math.round(bb + lumShift)));
      d[idx + 3] = 255;

      const rough = Math.max(96, Math.min(242, Math.round(208 - rut * 36 + (med - 0.5) * 34 + (speck > 0.95 ? -24 : 0))));
      rd[idx] = rough;
      rd[idx + 1] = rough;
      rd[idx + 2] = rough;
      rd[idx + 3] = 255;

      const hVal = Math.max(15, Math.min(245, Math.round(128 + (med - 0.5) * 76 + grain * 1.6 + (speck > 0.94 ? 38 : speck < 0.05 ? -36 : 0))));
      bd[idx] = hVal;
      bd[idx + 1] = hVal;
      bd[idx + 2] = hVal;
      bd[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  rctx.putImageData(rImg, 0, 0);
  bctx.putImageData(bImg, 0, 0);

  // 2. Weathered New England black tar-sealed pavement cracks
  for (let i = 0; i < 6; i++) {
    let cx = 42 + rand() * (S - 84);
    let cy = rand() * S;
    ctx.strokeStyle = 'rgba(13, 15, 19, 0.72)';
    ctx.lineWidth = 2.1;
    rctx.strokeStyle = 'rgba(42, 42, 42, 0.85)';
    rctx.lineWidth = 3.2;
    bctx.strokeStyle = '#363636';
    bctx.lineWidth = 2.0;

    ctx.beginPath();
    rctx.beginPath();
    bctx.beginPath();
    ctx.moveTo(cx, cy);
    rctx.moveTo(cx, cy);
    bctx.moveTo(cx, cy);
    for (let s = 0; s < 9; s++) {
      cx += (rand() - 0.5) * 34;
      cy += 12 + rand() * 24;
      ctx.lineTo(cx, cy);
      rctx.lineTo(cx, cy);
      bctx.lineTo(cx, cy);
    }
    ctx.stroke();
    rctx.stroke();
    bctx.stroke();
  }

  // 3. Subtle coastal damp-sheen variation patches
  for (let i = 0; i < 10; i++) {
    const px = 48 + rand() * (S - 96);
    const py = rand() * S;
    const rad = 28 + rand() * 58;
    const g = rctx.createRadialGradient(px, py, 4, px, py, rad);
    g.addColorStop(0, 'rgba(62, 62, 62, 0.52)');
    g.addColorStop(0.65, 'rgba(110, 110, 110, 0.22)');
    g.addColorStop(1, 'rgba(200, 200, 200, 0)');
    rctx.fillStyle = g;
    rctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightCanvasToNormalMap(
    bc,
    2.4,
    THREE.ClampToEdgeWrapping,
    THREE.RepeatWrapping
  );

  cachedAsphaltBase = { baseCanvas: c, roughnessMap, bumpMap, normalMap };
  // Seamless Poly Haven CC0 photogrammetry asphalt_02 normal & roughness upgrade!
  upgradeTextureFromUrl(normalMap, './assets/polyhaven/tex/asphalt_nor.jpg', false);
  upgradeTextureFromUrl(roughnessMap, './assets/polyhaven/tex/asphalt_rough.jpg', false);
  return cachedAsphaltBase;
}

let cachedRealAsphaltPhoto: HTMLImageElement | null = null;
const asphaltRedrawListeners: ((img: HTMLImageElement) => void)[] = [];
let realAsphaltRequested = false;

function requestRealAsphaltPhoto(cb: (img: HTMLImageElement) => void): void {
  if (cachedRealAsphaltPhoto) {
    cb(cachedRealAsphaltPhoto);
    return;
  }
  asphaltRedrawListeners.push(cb);
  if (!realAsphaltRequested) {
    realAsphaltRequested = true;
    loadPhotogrammetryImage('./assets/polyhaven/tex/asphalt_diff.jpg', (img) => {
      cachedRealAsphaltPhoto = img;
      for (const fn of asphaltRedrawListeners) fn(img);
      asphaltRedrawListeners.length = 0;
    });
  }
}

export function createRoadMarkingTexture(style: RoadMarkingStyle): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const base = getSharedAsphaltBase();
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  keepCrisp(c);

  const paintOnBase = (source: CanvasImageSource, scan = false) => {
    if (scan) {
      // The scan shows about 3 m of road and this about 12: pieces of it side by side, from the part without cracks
      const [w, h] = [37, 128];
      for (let i = 0; i * w < S; i++) for (let j = 0; j < S / h; j++) {
        ctx.save();
        ctx.translate(i * w + w / 2, j * h);
        ctx.scale(i % 2 ? -1 : 1, 1);
        ctx.drawImage(source, 100, 0, 150, 512, -w / 2, 0, w, h);
        ctx.restore();
      }
    } else ctx.drawImage(source, 0, 0, S, S);
    if (style === 'local') {
      ctx.fillStyle = 'rgba(20, 24, 30, 0.28)';
      ctx.fillRect(0, 0, S, S);
    } else {
      // Rich dark New England asphalt tone so weathered white/yellow lane lines pop realistically
      ctx.fillStyle = 'rgba(12, 15, 20, 0.42)';
      ctx.fillRect(0, 0, S, S);
    }

    const rand = seededRand(style.length * 977 + style.charCodeAt(style.length - 1) * 31);
    const drawWeatheredStripe = (x0: number, w: number, col: string, yStart = 0, yLen = S) => {
      ctx.fillStyle = col;
      ctx.fillRect(x0, yStart, w, yLen);
      const wearN = Math.round((yLen / S) * 140);
      for (let k = 0; k < wearN; k++) {
        const px = x0 + rand() * w;
        const py = yStart + rand() * yLen;
        ctx.fillStyle = `rgba(48,52,58,${(0.14 + rand() * 0.24).toFixed(2)})`;
        ctx.fillRect(px, py, 1.4 + rand() * 1.4, 1.4 + rand() * 2.2);
      }
    };
    const drawDashedLane = (centerX: number, w: number, col: string) => {
      drawWeatheredStripe(centerX - w * 0.5, w, col, 48, 134);
    };

    const WHITE_LINE = 'rgba(241, 243, 245, 0.92)';
    const YELLOW_LINE = 'rgba(242, 190, 44, 0.96)';

    if (style === 'major2') {
      drawWeatheredStripe(16, 6.5, WHITE_LINE);
      drawWeatheredStripe(S - 22.5, 6.5, WHITE_LINE);
      drawWeatheredStripe(S / 2 - 9.5, 5.8, YELLOW_LINE);
      drawWeatheredStripe(S / 2 + 3.7, 5.8, YELLOW_LINE);
    } else if (style === 'major2p') {
      // Wide 2-lane commercial/coastal street with dedicated curb parking lanes
      drawWeatheredStripe(Math.round(S * 0.165), 5.8, WHITE_LINE);
      drawWeatheredStripe(Math.round(S * 0.835) - 5.8, 5.8, WHITE_LINE);
      drawWeatheredStripe(S / 2 - 9.2, 5.6, YELLOW_LINE);
      drawWeatheredStripe(S / 2 + 3.6, 5.6, YELLOW_LINE);
    } else if (style === 'beach1' || style === 'beach2') {
      // Revere Beach Boulevard: two lanes of 3.5 m between parking lanes of 2.6 m
      const lane = Math.round(S * 0.213);
      drawWeatheredStripe(lane - 2.6, 5.2, WHITE_LINE);
      drawWeatheredStripe(S - lane - 2.6, 5.2, WHITE_LINE);
      if (style === 'beach1') drawDashedLane(S * 0.5, 5.2, WHITE_LINE);
      else {
        drawWeatheredStripe(S / 2 - 9.2, 5.2, YELLOW_LINE);
        drawWeatheredStripe(S / 2 + 4, 5.2, YELLOW_LINE);
      }
    } else if (style === 'broadway') {
      // Broadway, and other streets with cars along both sides: only the middle is marked along the whole length;
      // streetPaint.ts adds the bus lane and the lines of turn lanes
      drawWeatheredStripe(S / 2 - 8.6, 4.8, YELLOW_LINE);
      drawWeatheredStripe(S / 2 + 3.8, 4.8, YELLOW_LINE);
    } else if (style === 'park1' || style === 'park1s') {
      // Revere Street and Beach Street: cars park along the right side only, and the double line is in the middle of the
      // rest. On Revere Street a white line runs along the other curb
      drawWeatheredStripe(S * 0.393 - 9, 5.2, YELLOW_LINE);
      drawWeatheredStripe(S * 0.393 + 3.8, 5.2, YELLOW_LINE);
      if (style === 'park1s') drawWeatheredStripe(S * 0.1226 - 2.6, 5.2, WHITE_LINE);
    } else if (style === 'park4') {
      // Bennington Street: four lanes of 3.3 m between parking lanes of 2.6 m
      for (const u of [2.6, 15.8]) drawWeatheredStripe((S * u) / 18.4 - 2.2, 4.4, WHITE_LINE);
      for (const u of [5.9, 12.5]) drawDashedLane((S * u) / 18.4, 4.2, WHITE_LINE);
      drawWeatheredStripe(S / 2 - 7.4, 4, YELLOW_LINE);
      drawWeatheredStripe(S / 2 + 3.4, 4, YELLOW_LINE);
    } else if (style === 'shoulder30' || style === 'shoulder38') {
      // Two lanes one way with a paved shoulder on the right, which takes up 30 or 38 percent of the width
      const lanes = S * (style === 'shoulder30' ? 0.7 : 0.62);
      drawWeatheredStripe(12, 6, YELLOW_LINE);
      drawDashedLane((lanes + 15) / 2, 6, WHITE_LINE);
      drawWeatheredStripe(lanes - 3, 6, WHITE_LINE);
    } else if (style === 'shoulders1' || style === 'shoulders2' || style === 'shoulders3') {
      // One way with a paved shoulder on both sides: Route 1 (three lanes) and Copeland Circle (two, or one)
      const [left, right] = { shoulders1: [0.295, 0.648], shoulders2: [0.168, 0.832], shoulders3: [0.085, 0.774] }[style].map((u) => S * u);
      drawWeatheredStripe(left - 5, 5.5, YELLOW_LINE);
      drawWeatheredStripe(right, 5.5, WHITE_LINE);
      if (style === 'shoulders3') for (const k of [1, 2]) drawDashedLane(left + ((right - left) * k) / 3, 5, WHITE_LINE);
      if (style === 'shoulders2') drawWeatheredStripe((left + right) / 2 - 2.5, 5, WHITE_LINE);
      if (style === 'shoulders1') {
        // Stripes that run back from the lane over both shoulders, where the circle used to have a second lane
        for (const [from, to, color] of [[left - 4, S * 0.03, YELLOW_LINE], [right + 4, S * 0.97, WHITE_LINE]] as const) {
          ctx.strokeStyle = color;
          ctx.lineWidth = 13;
          ctx.beginPath();
          ctx.moveTo(from, S * 0.3);
          ctx.lineTo(to, S * 0.62);
          ctx.stroke();
        }
      }
    } else if (style === 'major3_21') {
      // 3-lane two-way arterial: 1 backward lane on left (u=0..0.35), 2 forward lanes on right (u=0.35..1)
      drawWeatheredStripe(14, 5.8, WHITE_LINE);
      drawWeatheredStripe(S - 19.8, 5.8, WHITE_LINE);
      drawWeatheredStripe(Math.round(S * 0.35) - 8.5, 5.2, YELLOW_LINE);
      drawWeatheredStripe(Math.round(S * 0.35) + 3.3, 5.2, YELLOW_LINE);
      drawDashedLane(S * 0.665, 5.4, WHITE_LINE);
    } else if (style === 'major3_12') {
      // 3-lane two-way arterial: 2 backward lanes on left (u=0..0.65), 1 forward lane on right (u=0.65..1)
      drawWeatheredStripe(14, 5.8, WHITE_LINE);
      drawWeatheredStripe(S - 19.8, 5.8, WHITE_LINE);
      drawDashedLane(S * 0.335, 5.4, WHITE_LINE);
      drawWeatheredStripe(Math.round(S * 0.65) - 8.5, 5.2, YELLOW_LINE);
      drawWeatheredStripe(Math.round(S * 0.65) + 3.3, 5.2, YELLOW_LINE);
    } else if (style === 'major4') {
      drawWeatheredStripe(13, 5.5, WHITE_LINE);
      drawWeatheredStripe(S - 18.5, 5.5, WHITE_LINE);
      drawDashedLane(S * 0.265, 5.2, WHITE_LINE);
      drawDashedLane(S * 0.735, 5.2, WHITE_LINE);
      drawWeatheredStripe(S / 2 - 8.5, 5.2, YELLOW_LINE);
      drawWeatheredStripe(S / 2 + 3.3, 5.2, YELLOW_LINE);
    } else if (style === 'oneway1') {
      drawWeatheredStripe(16, 6.5, YELLOW_LINE);
      drawWeatheredStripe(S - 22.5, 6.5, WHITE_LINE);
    } else if (style === 'oneway2') {
      drawWeatheredStripe(14, 6.5, YELLOW_LINE);
      drawDashedLane(S * 0.5, 6.0, WHITE_LINE);
      drawWeatheredStripe(S - 20.5, 6.5, WHITE_LINE);
    } else if (style === 'oneway3') {
      drawWeatheredStripe(12, 6.0, YELLOW_LINE);
      drawDashedLane(S * 0.34, 5.5, WHITE_LINE);
      drawDashedLane(S * 0.66, 5.5, WHITE_LINE);
      drawWeatheredStripe(S - 18, 6.0, WHITE_LINE);
    } else if (style === 'oneway4') {
      drawWeatheredStripe(11, 5.5, YELLOW_LINE);
      drawDashedLane(S * 0.265, 5.2, WHITE_LINE);
      drawDashedLane(S * 0.5, 5.2, WHITE_LINE);
      drawDashedLane(S * 0.735, 5.2, WHITE_LINE);
      drawWeatheredStripe(S - 16.5, 5.5, WHITE_LINE);
    } else {
      ctx.fillStyle = '#9a968e';
      ctx.fillRect(0, 0, 7, S);
      ctx.fillRect(S - 7, 0, 7, S);
    }
  };

  paintOnBase(base.baseCanvas);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  // Hot-swap scanned Poly Haven asphalt_02 diffuse underneath our Massachusetts lane stripes!
  requestRealAsphaltPhoto((img) => {
    paintOnBase(img, true);
    map.needsUpdate = true;
  });

  return {
    map,
    roughnessMap: base.roughnessMap,
    bumpMap: base.bumpMap,
    normalMap: base.normalMap,
  };
}

export function createSidewalkTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.createImageData(S, S);
  const d = img.data;

  const bc = document.createElement('canvas');
  bc.width = S;
  bc.height = S;
  const bctx = bc.getContext('2d', { willReadFrequently: true })!;
  const bImg = bctx.createImageData(S, S);
  const bd = bImg.data;

  const rc = document.createElement('canvas');
  rc.width = S;
  rc.height = S;
  const rctx = rc.getContext('2d', { willReadFrequently: true })!;
  const rImg = rctx.createImageData(S, S);
  const rd = rImg.data;

  const rand = seededRand(8812);
  const slabH = 128; // 4 concrete slabs vertically per tile (~1.5m per slab when v repeats every 6m)
  const curbEndPx = 56; // u = 0..0.11 = street-side Chelmsford gray granite curb coping stone ONLY

  // Single-side sidewalk top: [0..56] = street-facing granite curb top, [56..512] = broom-finished concrete slabs
  const cloudy = tileableFbm(8, 3, 8812);
  for (let y = 0; y < S; y++) {
    const v = y / S;
    const slabIdx = Math.floor(y / slabH);
    const slabShade = ((slabIdx * 37) % 15) - 7;
    const distJoint = Math.min(y % slabH, slabH - (y % slabH));
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const isCurb = x < curbEndPx;
      const fbm = cloudy(u, v);
      const broom = Math.sin(y * 2.1 + fbm * 3.5) * 1.3; // Fine transverse concrete broom finish, too fine to see from a car
      const grit = (rand() - 0.5) * 14;
      const idx = (y * S + x) * 4;

      if (isCurb) {
        // Real Massachusetts speckled Chelmsford gray granite curbing (top coping)
        const gran = (rand() > 0.84 ? 26 : rand() < 0.14 ? -30 : 0) + (fbm - 0.5) * 18;
        const bevel = x < 7 ? 12 : x > curbEndPx - 6 ? -14 : 0;
        const gBase = 154 + gran + grit * 0.55 + bevel;
        d[idx] = Math.max(40, Math.min(240, Math.round(gBase)));
        d[idx + 1] = Math.max(40, Math.min(240, Math.round(gBase - 1)));
        d[idx + 2] = Math.max(40, Math.min(240, Math.round(gBase - 5)));
        d[idx + 3] = 255;
        const bh = Math.max(40, Math.min(250, Math.round(184 + gran * 0.9 + bevel)));
        bd[idx] = bd[idx + 1] = bd[idx + 2] = bh;
        bd[idx + 3] = 255;
        rd[idx] = rd[idx + 1] = rd[idx + 2] = 176;
        rd[idx + 3] = 255;
      } else {
        // Weathered poured concrete with crisp slab joint chamfer & subtle grass/property edge patina
        const edgeWear = distJoint < 6 ? (6 - distJoint) * 4.8 : 0;
        const outerPatina = x > S - 30 ? ((x - (S - 30)) / 30) * 18 : 0;
        const cBase = 166 + slabShade + (fbm - 0.5) * 24 + broom + grit - edgeWear - outerPatina;
        d[idx] = Math.max(44, Math.min(220, Math.round(cBase)));
        d[idx + 1] = Math.max(44, Math.min(220, Math.round(cBase - 2)));
        d[idx + 2] = Math.max(44, Math.min(220, Math.round(cBase - 6)));
        d[idx + 3] = 255;

        const bh = Math.max(20, Math.min(235, Math.round(140 + broom * 3 + grit * 1.1 - edgeWear * 4.5)));
        bd[idx] = bd[idx + 1] = bd[idx + 2] = bh;
        bd[idx + 3] = 255;

        const rv = Math.max(165, Math.min(248, Math.round(224 - (fbm - 0.5) * 24)));
        rd[idx] = rd[idx + 1] = rd[idx + 2] = rv;
        rd[idx + 3] = 255;
      }
    }
  }
  ctx.putImageData(img, 0, 0);
  bctx.putImageData(bImg, 0, 0);
  rctx.putImageData(rImg, 0, 0);

  // Crisp concrete control/expansion joints + cut granite block joints
  ctx.strokeStyle = 'rgba(34, 32, 28, 0.72)';
  ctx.lineWidth = 2.8;
  bctx.strokeStyle = '#242424';
  bctx.lineWidth = 3.8;
  for (let y = 0; y < S; y += slabH) {
    ctx.beginPath();
    ctx.moveTo(0, y + 1);
    ctx.lineTo(S, y + 1);
    ctx.stroke();
    bctx.beginPath();
    bctx.moveTo(0, y + 1);
    bctx.lineTo(S, y + 1);
    bctx.stroke();
  }
  // Crisp troweled joint separating Chelmsford granite curb coping from concrete slab
  ctx.strokeStyle = 'rgba(38, 36, 34, 0.68)';
  ctx.lineWidth = 2.8;
  ctx.beginPath();
  ctx.moveTo(curbEndPx, 0);
  ctx.lineTo(curbEndPx, S);
  ctx.stroke();
  bctx.strokeStyle = '#262626';
  bctx.lineWidth = 3.6;
  bctx.beginPath();
  bctx.moveTo(curbEndPx, 0);
  bctx.lineTo(curbEndPx, S);
  bctx.stroke();

  // Subtle longitudinal center score line on wide concrete panels
  ctx.strokeStyle = 'rgba(70, 66, 60, 0.14)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(S - 4, 0);
  ctx.lineTo(S - 4, S);
  ctx.stroke();

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 10;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightCanvasToNormalMap(bc, 2.4, THREE.ClampToEdgeWrapping, THREE.RepeatWrapping);

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  // Revere's sidewalks are plain gray concrete, so no stone-pavement photo goes on top
  return { map, bumpMap, normalMap, roughnessMap };
}

/**
 * Vertical 3D Massachusetts Chelmsford gray granite curb face texture (u = along street, v = height bottom→top),
 * featuring cut-stone block joints, coarse granite crystal speckles, crisp top chamfer & road-gutter splash darkening.
 */
export function createGraniteCurbTexture(): {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const W = 256;
  const H = 64;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.createImageData(W, H);
  const d = img.data;

  const bc = document.createElement('canvas');
  bc.width = W;
  bc.height = H;
  const bctx = bc.getContext('2d', { willReadFrequently: true })!;
  const bImg = bctx.createImageData(W, H);
  const bd = bImg.data;

  const rand = seededRand(9923);
  const stoneW = 64; // 4 granite curb blocks per 6m tile (~1.5m per cut granite stone!)
  const cloudy = tileableFbm(6, 3, 9923);
  for (let y = 0; y < H; y++) {
    const vFromTop = y / H; // 0 = top curb chamfer, 1 = bottom asphalt gutter
    const gutterDark = vFromTop > 0.68 ? ((vFromTop - 0.68) / 0.32) * 32 : 0;
    const topHighlight = vFromTop < 0.16 ? (1 - vFromTop / 0.16) * 18 : 0;
    for (let x = 0; x < W; x++) {
      const stoneIdx = Math.floor(x / stoneW);
      const stoneShade = ((stoneIdx * 17) % 9) - 4;
      const distSeam = Math.min(x % stoneW, stoneW - (x % stoneW));
      const seamDark = distSeam < 1.5 ? 24 : 0;
      const fbm = cloudy(x / W, y / H);
      const fineGrain = (rand() - 0.5) * 11;
      const val = 166 + stoneShade + (fbm - 0.5) * 14 + fineGrain + topHighlight - gutterDark - seamDark;
      const idx = (y * W + x) * 4;
      d[idx] = Math.max(55, Math.min(228, Math.round(val)));
      d[idx + 1] = Math.max(55, Math.min(228, Math.round(val - 1)));
      d[idx + 2] = Math.max(55, Math.min(228, Math.round(val - 4)));
      d[idx + 3] = 255;

      const bh = Math.max(40, Math.min(230, Math.round(145 + (fbm - 0.5) * 16 + fineGrain * 0.5 + topHighlight * 1.1 - seamDark * 1.8)));
      bd[idx] = bd[idx + 1] = bd[idx + 2] = bh;
      bd[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bctx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.ClampToEdgeWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 12;

  const normalMap = heightCanvasToNormalMap(bc, 0.85, THREE.RepeatWrapping, THREE.ClampToEdgeWrapping, true);
  normalMap.anisotropy = 8;
  return { map, normalMap };
}

/**
 * Photorealistic 512x512 tiled New England lawn turf (albedo + tangent-space normalMap):
 * natural muted daylight greens, organic fBm soil/clover patches, and layered curved grass blades.
 */
export function createRealGrassTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.createImageData(S, S);
  const d = img.data;

  const bc = document.createElement('canvas');
  bc.width = S;
  bc.height = S;
  const bctx = bc.getContext('2d', { willReadFrequently: true })!;
  const bImg = bctx.createImageData(S, S);
  const bd = bImg.data;

  const rand = seededRand(7183);

  // Seamless natural loam/turf underlayer with realistic desaturated New England lawn palette
  const fineNoise = tileableFbm(24, 2, 7319);
  const macroNoise = tileableFbm(5, 4, 7183);
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const macro = macroNoise(u, v);
      const fine = fineNoise(u, v);
      const dry = Math.max(0, macro - 0.64) * 2.2; // subtle sunlit dry-grass warmth
      const idx = (y * S + x) * 4;
      d[idx] = Math.round(52 + macro * 34 + fine * 14 + dry * 22);
      d[idx + 1] = Math.round(74 + macro * 44 + fine * 18 + dry * 12);
      d[idx + 2] = Math.round(36 + macro * 20 + fine * 8 + dry * 4);
      d[idx + 3] = 255;

      const bh = Math.round(84 + fine * 70 + (macro - 0.5) * 32);
      bd[idx] = bd[idx + 1] = bd[idx + 2] = bh;
      bd[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bctx.putImageData(bImg, 0, 0);

  // Layered curved natural grass blades (wrapping cleanly across edges!)
  const palette = [
    'rgba(45, 68, 30, 0.72)',
    'rgba(58, 86, 37, 0.72)',
    'rgba(72, 102, 44, 0.68)',
    'rgba(86, 114, 52, 0.62)',
    'rgba(104, 122, 62, 0.52)',
    'rgba(120, 128, 72, 0.42)',
  ];
  for (let i = 0; i < 14000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const len = 4 + rand() * 8.5;
    const ang = -Math.PI * 0.5 + (rand() - 0.5) * 2.2;
    const bend = (rand() - 0.5) * 3.5;
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len;
    const col = palette[Math.floor(rand() * palette.length)];
    const lw = 0.85 + rand() * 0.95;
    const bv = 132 + Math.floor(rand() * 105);

    for (const ox of [0, x + dx < 0 ? S : x + dx > S ? -S : 0]) {
      if (ox !== 0 && x + ox + dx < -12) continue;
      ctx.strokeStyle = col;
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(x + ox, y);
      ctx.quadraticCurveTo(x + ox + dx * 0.5 + bend, y + dy * 0.5, x + ox + dx, y + dy);
      ctx.stroke();

      bctx.strokeStyle = `rgb(${bv},${bv},${bv})`;
      bctx.lineWidth = lw;
      bctx.beginPath();
      bctx.moveTo(x + ox, y);
      bctx.lineTo(x + ox + dx, y + dy);
      bctx.stroke();
      if (ox === 0) break;
    }
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 16;

  const normalMap = heightCanvasToNormalMap(bc, 2.2, THREE.RepeatWrapping, THREE.RepeatWrapping);
  normalMap.anisotropy = 16;

  const rc = document.createElement('canvas');
  rc.width = 16;
  rc.height = 16;
  const rctx = rc.getContext('2d')!;
  rctx.fillStyle = 'rgb(220,220,220)';
  rctx.fillRect(0, 0, 16, 16);
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 16;

  // Seamless CC0 AmbientCG Grass004 1K photogrammetry PBR upgrade (Color + NormalGL + Roughness)!
  upgradeTextureFromUrl(map, './assets/polyhaven/tex/grass_diff.jpg', true);
  upgradeTextureFromUrl(normalMap, './assets/polyhaven/tex/grass_nor.jpg', false);
  upgradeTextureFromUrl(roughnessMap, './assets/polyhaven/tex/grass_rough.jpg', false);

  return { map, bumpMap, normalMap, roughnessMap };
}

/**
 * Photorealistic 1K tiled Revere Beach coastal sand (albedo + tangent-space normalMap + roughnessMap):
 * real granular Atlantic beach sand with footprints, wind ripples, quartz sparkles & crushed shell flecks.
 */
export function createRealSandTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
} {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.createImageData(S, S);
  const d = img.data;

  const bc = document.createElement('canvas');
  bc.width = S;
  bc.height = S;
  const bctx = bc.getContext('2d', { willReadFrequently: true })!;
  const bImg = bctx.createImageData(S, S);
  const bd = bImg.data;

  const rand = seededRand(5321);

  const fineNoise = tileableFbm(18, 2, 5407);
  const warpNoise = tileableFbm(4, 3, 5321);
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const warp = warpNoise(u, v);
      const fine = fineNoise(u, v);
      const ripple = Math.sin(v * Math.PI * 16 + warp * 5.2 + Math.sin(u * Math.PI * 4) * 1.1) * 0.5 + 0.5;
      const grain = (rand() - 0.5) * 18;
      const shell = rand();

      let shift = (ripple - 0.5) * 20 + (warp - 0.5) * 18 + (fine - 0.5) * 10 + grain;
      if (shell > 0.985) shift += 30; // tiny white quartz/shell glint
      else if (shell < 0.025) shift -= 34; // dark coastal pebble fleck

      const idx = (y * S + x) * 4;
      d[idx] = Math.max(90, Math.min(248, Math.round(210 + shift)));
      d[idx + 1] = Math.max(82, Math.min(240, Math.round(197 + shift * 0.95)));
      d[idx + 2] = Math.max(66, Math.min(222, Math.round(170 + shift * 0.85)));
      d[idx + 3] = 255;

      const bh = Math.max(18, Math.min(242, Math.round(128 + (ripple - 0.5) * 96 + (fine - 0.5) * 32 + grain)));
      bd[idx] = bd[idx + 1] = bd[idx + 2] = bh;
      bd[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  bctx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 16;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 16;

  const normalMap = heightCanvasToNormalMap(bc, 2.4, THREE.RepeatWrapping, THREE.RepeatWrapping);
  normalMap.anisotropy = 16;

  const rc = document.createElement('canvas');
  rc.width = 16;
  rc.height = 16;
  const rctx = rc.getContext('2d')!;
  rctx.fillStyle = 'rgb(218,218,218)';
  rctx.fillRect(0, 0, 16, 16);
  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.anisotropy = 16;

  // Seamless CC0 AmbientCG Ground054 + Ground097 wind-rippled Atlantic beach sand 1K PBR upgrade!
  upgradeTextureFromUrl(map, './assets/polyhaven/tex/sand_diff.jpg', true);
  upgradeTextureFromUrl(normalMap, './assets/polyhaven/tex/sand_nor.jpg', false);
  upgradeTextureFromUrl(roughnessMap, './assets/polyhaven/tex/sand_rough.jpg', false);

  return { map, bumpMap, normalMap, roughnessMap };
}

/**
 * Realistic weathered commercial parking-lot tarmac & driveway pavement texture (512x512)
 * for Northgate, Market Basket, Suffolk Downs, driveways & commercial strips.
 */
export function createUrbanGroundTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const img = ctx.createImageData(S, S);
  const d = img.data;

  const rand = seededRand(6194);
  const mediumNoise = tileableFbm(24, 2, 6283);
  const macroNoise = tileableFbm(6, 4, 6194);
  for (let y = 0; y < S; y++) {
    const v = y / S;
    for (let x = 0; x < S; x++) {
      const u = x / S;
      const macro = macroNoise(u, v);
      const med = mediumNoise(u, v);
      const grain = (rand() - 0.5) * 20;
      const speck = rand();
      let shift = (macro - 0.5) * 26 + (med - 0.5) * 16 + grain;
      if (speck > 0.95) shift += 26;
      else if (speck < 0.04) shift -= 20;
      const idx = (y * S + x) * 4;
      // Weathered gray-charcoal Massachusetts parking-lot asphalt (contrasts cleanly with lighter sidewalks & dark roads)
      d[idx] = Math.max(36, Math.min(185, Math.round(86 + shift)));
      d[idx + 1] = Math.max(38, Math.min(186, Math.round(88 + shift)));
      d[idx + 2] = Math.max(42, Math.min(192, Math.round(92 + shift)));
      d[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  // Subtle sealed parking-lot stress cracks
  ctx.strokeStyle = 'rgba(28, 30, 34, 0.36)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 6; i++) {
    let cx = rand() * S;
    let cy = rand() * S;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    for (let s = 0; s < 7; s++) {
      cx += (rand() - 0.5) * 44;
      cy += (rand() - 0.5) * 44;
      ctx.lineTo(cx, cy);
    }
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Architectural 512x512 dimensional asphalt roof shingles (neutral grayscale for real MassGIS aerial roof tinting!)
 * with mineral grit, staggered shadow tabs & tangent-space normalMap.
 */
export function createShingleRoofTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
} {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;

  const bc = document.createElement('canvas');
  bc.width = S;
  bc.height = S;
  const bctx = bc.getContext('2d', { willReadFrequently: true })!;

  const rand = seededRand(3917);
  ctx.fillStyle = '#8a8c90';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#888888';
  bctx.fillRect(0, 0, S, S);

  const courseH = 22;
  const tabW = 50;
  for (let row = 0; row < S / courseH; row++) {
    const y = row * courseH;
    const off = (row % 2) * (tabW * 0.5);
    for (let col = -1; col < S / tabW + 1; col++) {
      const x = col * tabW + off;
      const shade = 114 + Math.floor(rand() * 44);
      const grad = ctx.createLinearGradient(x, y, x, y + courseH);
      grad.addColorStop(0, `rgb(${shade - 22},${shade - 22},${shade - 20})`);
      grad.addColorStop(0.24, `rgb(${shade + 8},${shade + 8},${shade + 10})`);
      grad.addColorStop(0.84, `rgb(${shade},${shade},${shade + 2})`);
      grad.addColorStop(1, `rgb(${shade - 44},${shade - 44},${shade - 42})`);
      ctx.fillStyle = grad;
      ctx.fillRect(x + 1, y, tabW - 2, courseH);

      // Heightmap: subtle beveled architectural tab thickness & crisp shadow lap
      const bGrad = bctx.createLinearGradient(x, y, x, y + courseH);
      bGrad.addColorStop(0, '#6a6a6a');
      bGrad.addColorStop(0.20, '#a4a4a4');
      bGrad.addColorStop(0.86, '#bdbdbd');
      bGrad.addColorStop(1, '#444444');
      bctx.fillStyle = bGrad;
      bctx.fillRect(x + 1, y, tabW - 2, courseH);

      // Vertical tab cutout slot
      ctx.fillStyle = 'rgba(0,0,0,0.40)';
      ctx.fillRect(x, y + 5, 2.0, courseH - 5);
      bctx.fillStyle = '#484848';
      bctx.fillRect(x, y + 5, 2.0, courseH - 5);
    }
  }

  // Asphalt shingle mineral granule grit
  const img = ctx.getImageData(0, 0, S, S);
  const d = img.data;
  const bImg = bctx.getImageData(0, 0, S, S);
  const bd = bImg.data;
  for (let i = 0; i < d.length; i += 4) {
    const g = (rand() - 0.5) * 24;
    d[i] = Math.max(18, Math.min(220, d[i] + g));
    d[i + 1] = Math.max(18, Math.min(220, d[i + 1] + g));
    d[i + 2] = Math.max(18, Math.min(224, d[i + 2] + g));
    const bg = (rand() - 0.5) * 20;
    const bv = Math.max(20, Math.min(230, bd[i] + bg));
    bd[i] = bd[i + 1] = bd[i + 2] = bv;
  }
  ctx.putImageData(img, 0, 0);
  bctx.putImageData(bImg, 0, 0);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  const normalMap = heightCanvasToNormalMap(bc, 1.35, THREE.RepeatWrapping, THREE.RepeatWrapping);

  return { map, bumpMap, normalMap };
}

/**
 * High-resolution 512x512 RGBA alpha-cutout deciduous New England oak/maple leaf-cluster spray texture
 * with serrated leaves, translucent sunlit tips, deep shaded interior foliage & organic twigs.
 */
export function createTreeFoliageTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.clearRect(0, 0, S, S);

  const rand = seededRand(3347);

  // Delicate woody branching twigs radiating from center-bottom
  ctx.strokeStyle = '#3b2b1d';
  ctx.lineCap = 'round';
  const branches: [number, number, number, number, number][] = [
    [256, 448, 256, 120, 8.0],
    [256, 356, 128, 224, 6.0],
    [256, 348, 384, 222, 6.0],
    [256, 268, 108, 140, 4.6],
    [256, 260, 404, 144, 4.6],
    [256, 192, 168, 84, 3.6],
    [256, 188, 344, 84, 3.6],
    [188, 288, 92, 304, 3.4],
    [328, 288, 420, 300, 3.4],
  ];
  for (const [x0, y0, x1, y1, w] of branches) {
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) * 0.5 + (rand() - 0.5) * 24, (y0 + y1) * 0.5, x1, y1);
    ctx.stroke();
  }

  const drawLeaf = (cx: number, cy: number, ang: number, len: number, wid: number, fill: string, tipFill: string, vein: string) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    const lg = ctx.createLinearGradient(0, 0, len, 0);
    lg.addColorStop(0, fill);
    lg.addColorStop(1, tipFill);
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(len * 0.25, -wid * 1.05, len * 0.7, -wid * 0.85, len, 0);
    ctx.bezierCurveTo(len * 0.7, wid * 0.85, len * 0.25, wid * 1.05, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.strokeStyle = vein;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(len * 0.08, 0);
    ctx.lineTo(len * 0.86, 0);
    ctx.stroke();
    ctx.restore();
  };

  // Three rich organic depth layers (lush peak-summer New England oak/maple foliage!)
  const layers: {
    count: number;
    rMin: number;
    rMax: number;
    colors: [string, string][];
    vein: string;
    len: [number, number];
  }[] = [
    {
      count: 82,
      rMin: 8,
      rMax: 142,
      colors: [
        ['#1d3d18', '#295220'],
        ['#23481d', '#315f25'],
        ['#285020', '#386a2a'],
      ],
      vein: 'rgba(116,174,80,0.18)',
      len: [40, 60],
    },
    {
      count: 132,
      rMin: 30,
      rMax: 192,
      colors: [
        ['#316324', '#468430'],
        ['#3b7029', '#549438'],
        ['#437b2d', '#60a140'],
      ],
      vein: 'rgba(168,218,108,0.24)',
      len: [36, 56],
    },
    {
      count: 112,
      rMin: 66,
      rMax: 220,
      colors: [
        ['#4c8a33', '#72b548'],
        ['#58983a', '#82c453'],
        ['#64a340', '#92ce5e'],
      ],
      vein: 'rgba(214,242,148,0.28)',
      len: [30, 48],
    },
  ];

  for (const layer of layers) {
    for (let i = 0; i < layer.count; i++) {
      const a = rand() * Math.PI * 2;
      const r = layer.rMin + Math.pow(rand(), 0.72) * (layer.rMax - layer.rMin);
      const lx = 256 + Math.cos(a) * r * 0.96;
      const ly = 244 + Math.sin(a) * r * 0.92;
      if (lx < 24 || lx > S - 24 || ly < 24 || ly > S - 32) continue;
      const leafLen = layer.len[0] + rand() * (layer.len[1] - layer.len[0]);
      const leafWid = leafLen * (0.38 + rand() * 0.14);
      const [c0, c1] = layer.colors[Math.floor(rand() * layer.colors.length)];
      drawLeaf(lx, ly, a + (rand() - 0.5) * 1.15, leafLen, leafWid, c0, c1, layer.vein);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * 256x256 RGBA alpha-cutout summer flowering shrub & perennial plant texture
 * (lush deep-green leaves topped with bright neutral-white summer blossom clusters
 * that tint cleanly per instance into hydrangeas, coastal roses, daylilies & garden beds).
 */
export function createSummerFlowerBushTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, S, S);

  const rand = seededRand(7741);

  // Dense lower & mid leafy shrub base
  for (let i = 0; i < 115; i++) {
    const a = rand() * Math.PI * 2;
    const r = Math.pow(rand(), 0.65) * 96;
    const lx = 128 + Math.cos(a) * r * 1.04;
    const ly = 138 + Math.sin(a) * r * 0.88;
    if (lx < 16 || lx > S - 16 || ly < 20 || ly > S - 12) continue;
    const len = 22 + rand() * 22;
    const wid = len * 0.44;
    ctx.save();
    ctx.translate(lx, ly);
    ctx.rotate(a + (rand() - 0.5) * 1.0);
    const shade = rand();
    ctx.fillStyle = shade < 0.35 ? '#224a1e' : shade < 0.72 ? '#346b28' : '#4a8836';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(len * 0.3, -wid, len * 0.75, -wid * 0.8, len, 0);
    ctx.bezierCurveTo(len * 0.75, wid * 0.8, len * 0.3, wid, 0, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Sunlit summer blossom clusters (hydrangea / rose / daylily puffs near upper-outer crown)
  for (let b = 0; b < 18; b++) {
    const bx = 42 + rand() * 172;
    const by = 40 + rand() * 118;
    const distC = Math.hypot((bx - 128) * 0.9, (by - 112) * 1.05);
    if (distC > 94) continue;
    const petals = 5 + Math.floor(rand() * 4);
    for (let p = 0; p < petals; p++) {
      const pa = (p / petals) * Math.PI * 2 + rand() * 0.5;
      const pr = 4 + rand() * 8;
      ctx.fillStyle = p % 2 === 0 ? '#f8fafc' : '#e2e8f0';
      ctx.beginPath();
      ctx.arc(bx + Math.cos(pa) * pr, by + Math.sin(pa) * pr, 5.5 + rand() * 3.5, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = '#fef08a';
    ctx.beginPath();
    ctx.arc(bx, by, 3.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Soft radial light/shadow glow sprite texture (used for warm streetlamp ground pools & car AO shadow)
 */
const radialGradients = new Map<string, THREE.CanvasTexture>();

/** Soft round glow or shadow. The same colors share one texture, so switching cars does not pile them up. */
export function createRadialGradientTexture(
  innerRgba: string,
  midRgba: string,
  outerRgba: string
): THREE.CanvasTexture {
  const key = `${innerRgba}|${midRgba}|${outerRgba}`;
  const known = radialGradients.get(key);
  if (known) return known;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, innerRgba);
  g.addColorStop(0.48, midRgba);
  g.addColorStop(1, outerRgba);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  radialGradients.set(key, tex);
  return tex;
}

/**
 * Next-Gen GTA-Style Animated GLSL Coastal Ocean Shader:
 * Rolling multi-octave waves, Fresnel sunset reflection, sun-glint sparkles & animated beach foam!
 */
export function createOceanShaderMaterial(shore: THREE.Texture, world: THREE.Vector2): {
  material: THREE.ShaderMaterial;
  /** The same water, dark and calm, for rivers and ponds. It follows the time of day by itself. */
  river: THREE.ShaderMaterial;
  uniforms: {
    uTime: { value: number };
    uDeepColor: { value: THREE.Color };
    uShallowColor: { value: THREE.Color };
    uSkyColor: { value: THREE.Color };
    uSunColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
  };
} {
  const uniforms = {
    uTime: { value: 0 },
    uDeepColor: { value: new THREE.Color(0x0b354b) },
    uShallowColor: { value: new THREE.Color(0x1f7a8c) },
    uSkyColor: { value: new THREE.Color(0xf4a57c) },
    uSunColor: { value: new THREE.Color(0xffe1a8) },
    uSunDir: { value: new THREE.Vector3(0.75, 0.25, -0.45).normalize() },
    uShore: { value: shore },
    uWorld: { value: world },
  };

  const fog = THREE.UniformsUtils.clone(THREE.UniformsLib.fog);
  const make = (river: boolean): THREE.ShaderMaterial => new THREE.ShaderMaterial({
    uniforms: { ...uniforms, ...fog },
    defines: river ? { RIVER: '' } : {},
    transparent: !river,
    fog: true,
    vertexShader: `
      varying vec3 vWorldPos;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform sampler2D uShore;
      uniform vec2 uWorld;
      varying vec3 vWorldPos;
      #include <common>
      #include <fog_pars_fragment>

      float wHash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float wNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(wHash(i), wHash(i + vec2(1.0, 0.0)), u.x),
          mix(wHash(i + vec2(0.0, 1.0)), wHash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      // Multi-octave rolling coastal swells + fine wind capillary ripples
      float waveHeight(vec2 p, float t) {
        #ifdef RIVER
          return (wNoise(p * 0.55 + vec2(-t * 0.30, t * 0.22)) - 0.5) * 0.16 + (wNoise(p * 1.9 + vec2(t * 0.55, -t * 0.4)) - 0.5) * 0.10 + (wNoise(p * 0.06 + t * 0.03) - 0.5) * 0.5;
        #endif
        float w = sin(p.x * 0.13 + t * 1.25 + sin(p.y * 0.07) * 1.4) * 0.42;
        w += sin(p.y * 0.095 - t * 0.95 + p.x * 0.055) * 0.30;
        w += sin((p.x * 0.8 - p.y * 0.6) * 0.28 + t * 2.05) * 0.16;
        w += (wNoise(p * 0.42 + vec2(-t * 0.55, t * 0.32)) - 0.5) * 0.24;
        w += (wNoise(p * 1.35 + vec2(t * 0.85, -t * 0.65)) - 0.5) * 0.11;
        return w;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float dist = length(cameraPosition - vWorldPos);
        float eps = mix(0.28, 1.15, clamp(dist / 360.0, 0.0, 1.0));
        float h0 = waveHeight(p, uTime);
        float hx = waveHeight(p + vec2(eps, 0.0), uTime);
        float hz = waveHeight(p + vec2(0.0, eps), uTime);
        float detailFade = 1.0 - smoothstep(140.0, 900.0, dist);
        vec3 N = normalize(vec3((h0 - hx) * (0.28 + 0.18 * detailFade), 1.0, (h0 - hz) * (0.28 + 0.18 * detailFade)));
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);

        // Schlick Fresnel reflection (F0 = 0.02 for realistic seawater!)
        float ndotv = max(dot(N, V), 0.0);
        float fresnel = 0.02 + 0.98 * pow(1.0 - ndotv, 5.0);

        // Meters to the closest shore, from the map of real water
        vec2 shoreUv = p / uWorld + 0.5;
        bool mapped = shoreUv == clamp(shoreUv, 0.0, 1.0);
        float shoreDist = mapped ? texture2D(uShore, shoreUv).r * 127.5 : 127.5;
        // Physical Beer-Lambert depth absorption from translucent emerald-teal shallows to deep North Atlantic navy
        float shallowMix = exp(-shoreDist * 0.015);
        #ifdef RIVER
          // Tidal water full of silt: dark green, brown where it is shallow
          float light = 0.11 + 1.5 * dot(uSkyColor, vec3(0.333));
          shallowMix = exp(-shoreDist * 0.07);
          vec3 waterCol = mix(vec3(0.020, 0.036, 0.031), vec3(0.074, 0.074, 0.052), shallowMix) * light;
        #else
          vec3 waterCol = mix(uDeepColor, uShallowColor, shallowMix);
        #endif

        #ifndef RIVER
        // Subtle subsurface wave-crest turquoise scatter when backlit by the sun
        float sss = pow(max(dot(V, -L + N * 0.6), 0.0), 3.0) * (0.25 + 0.75 * shallowMix);
        waterCol += uShallowColor * uSunColor * sss * 0.35;
        #endif

        vec3 col = mix(waterCol, uSkyColor, clamp(fresnel * 0.92, 0.04, 0.90));

        // Dual-lobe crisp sparkling sun glitter path across wave facets
        vec3 H = normalize(L + V);
        float specTight = pow(max(dot(N, H), 0.0), 320.0) * 3.4;
        float specMid = pow(max(dot(N, H), 0.0), 42.0) * 0.42;
        col += uSunColor * (specTight + specMid);

        #ifndef RIVER
        // Organic lacy Atlantic surf foam & rolling shoreline swash
        float fNoise = wNoise(p * 0.36 + vec2(-uTime * 0.4, uTime * 0.18)) * 0.65
                     + wNoise(p * 1.15 - vec2(uTime * 0.25, -uTime * 0.35)) * 0.35;
        float zJitter = sin(p.y * 0.032) * 3.8 + cos(p.y * 0.085) * 1.6;
        float foamWave1 = sin((shoreDist + zJitter) * 0.38 - uTime * 2.2) + (fNoise - 0.5) * 0.55;
        float foamWave2 = sin((shoreDist + zJitter * 0.7) * 0.22 - uTime * 1.5 + 1.8) + (fNoise - 0.5) * 0.45;
        float swashEdge = smoothstep(9.5, 0.3, shoreDist) * (0.55 + 0.45 * sin(uTime * 1.9 + p.y * 0.055)) * smoothstep(0.28, 0.75, fNoise);
        float foam = max(
          smoothstep(0.72, 1.02, foamWave1) * smoothstep(40.0, 3.0, shoreDist),
          smoothstep(0.80, 1.05, foamWave2) * smoothstep(26.0, 2.0, shoreDist) * 0.7
        );
        foam = max(foam, swashEdge * 0.9);
        vec3 foamCol = mix(vec3(0.84, 0.89, 0.93), vec3(0.98, 0.99, 1.0), clamp(dot(N, L) * 0.5 + 0.5, 0.0, 1.0));
        col = mix(col, foamCol * (0.65 + 0.35 * uSunColor), clamp(foam * 0.88, 0.0, 0.92));

        // Clear at the edge, so the sand shows through the first few meters
        float alpha = mix(0.42, 0.97, smoothstep(0.0, 22.0, shoreDist));
        alpha = max(alpha, foam * 0.9);
        #else
        float alpha = 1.0;
        #endif
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }
    `,
  });

  return { material: make(false), river: make(true), uniforms };
}

/**
 * Weathered cast-iron Massachusetts sewer manhole cover decal texture (128x128).
 */
export function createManholeCoverTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, S, S);
  const cx = S * 0.5;
  const cy = S * 0.5;

  // Subtle asphalt tar collar ring
  ctx.beginPath();
  ctx.arc(cx, cy, 58, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(22, 24, 28, 0.85)';
  ctx.fill();

  // Cast-iron rim & cover plate
  const g = ctx.createRadialGradient(cx - 8, cy - 8, 6, cx, cy, 52);
  g.addColorStop(0, '#5a5f66');
  g.addColorStop(0.65, '#3e4247');
  g.addColorStop(1, '#26292e');
  ctx.beginPath();
  ctx.arc(cx, cy, 52, 0, Math.PI * 2);
  ctx.fillStyle = g;
  ctx.fill();

  // Concentric waffle rings + cross ribs
  ctx.strokeStyle = 'rgba(20, 22, 26, 0.75)';
  ctx.lineWidth = 2.2;
  for (const r of [16, 30, 44]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let a = 0; a < 8; a++) {
    const ang = (a * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * 16, cy + Math.sin(ang) * 16);
    ctx.lineTo(cx + Math.cos(ang) * 48, cy + Math.sin(ang) * 48);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Massachusetts curb-gutter cast-iron storm drain grate decal texture (128x128).
 */
export function createStormDrainGrateTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, S, S);

  // Dark concrete/asphalt catch-basin surround
  ctx.fillStyle = 'rgba(26, 29, 34, 0.92)';
  ctx.fillRect(6, 12, 116, 104);

  // Cast-iron outer frame
  ctx.strokeStyle = '#50565f';
  ctx.lineWidth = 8;
  ctx.strokeRect(12, 18, 104, 92);

  // Dark abyss beneath grate + iron bars
  ctx.fillStyle = '#0d1014';
  ctx.fillRect(18, 24, 92, 80);

  ctx.fillStyle = '#535a64';
  for (let x = 24; x <= 98; x += 12) {
    ctx.fillRect(x, 24, 5, 80);
  }
  ctx.fillRect(18, 60, 92, 7);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * PS5-Grade Physical Atmospheric Sky Dome with Volumetric Multi-Octave Cumulus Clouds,
 * Henyey-Greenstein Mie Sun/Moon Scattering, Storm Overcast Blending & Starry Coastal Night!
 */
export function createSkyDome(): {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    topColor: { value: THREE.Color };
    midColor: { value: THREE.Color };
    horizonColor: { value: THREE.Color };
    /** The same two on the side away from the sun, which stays cool while the sun is low. */
    farMid: { value: THREE.Color };
    farHorizon: { value: THREE.Color };
    cloudColor: { value: THREE.Color };
    sunDir: { value: THREE.Vector3 };
    sunColor: { value: THREE.Color };
    uNightFactor: { value: number };
    uRainFactor: { value: number };
    /** 1 gives the sky the same finish as everything else where there is no post-processing, such as on phones. */
    uFinish: { value: number };
  };
} {
  const uniforms = {
    uTime: { value: 0 },
    topColor: { value: new THREE.Color(0x134a94) },
    midColor: { value: new THREE.Color(0x4b93d6) },
    horizonColor: { value: new THREE.Color(0xcbe4f7) },
    farMid: { value: new THREE.Color(0x4b93d6) },
    farHorizon: { value: new THREE.Color(0xcbe4f7) },
    cloudColor: { value: new THREE.Color(0xf8fbff) },
    sunDir: { value: new THREE.Vector3(0.65, 0.52, 0.45).normalize() },
    sunColor: { value: new THREE.Color(0xfff2da) },
    uNightFactor: { value: 0.0 },
    uRainFactor: { value: 0.0 },
    uFinish: { value: 0.0 },
  };

  const mat = new THREE.ShaderMaterial({
    uniforms,
    side: THREE.BackSide,
    depthWrite: false,
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 farMid;
      uniform vec3 farHorizon;
      uniform vec3 cloudColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      uniform float uNightFactor;
      uniform float uRainFactor;
      uniform float uFinish;
      varying vec3 vWorldDir;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        vec2 u = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
          mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
          u.y
        );
      }

      float fbm(vec2 p) {
        float v = 0.0;
        float a = 0.5;
        mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);
        for (int i = 0; i < 5; i++) {
          v += a * noise(p);
          p = rot * p * 2.04 + vec2(1.7, 9.2);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);
        vec3 sDir = normalize(sunDir);
        float away = smoothstep(0.75, -0.6, dot(normalize(dir.xz + vec2(1e-5)), normalize(sDir.xz + vec2(1e-5)))) * smoothstep(1.0, 0.7, h);
        vec3 midHere = mix(midColor, farMid, away);
        vec3 horizonHere = mix(horizonColor, farHorizon, away);

        // Physical Rayleigh vertical gradient + warm coastal sunset / night urban horizon
        float rayleigh = pow(1.0 - h, 2.25);
        vec3 col = mix(topColor, midHere, smoothstep(0.05, 0.68, rayleigh));
        col = mix(col, horizonHere, smoothstep(0.52, 1.0, rayleigh));

        // Coastal sea-haze scatter band concentrated near horizon
        float horizonBand = exp(-abs(dir.y) * 10.5);
        col = mix(col, horizonHere * (1.04 - uNightFactor * 0.25), horizonBand * 0.45);

        // Subtle warm Boston skyline light-pollution horizon glow to the southwest at Night!
        if (uNightFactor > 0.1) {
          float bostonDir = smoothstep(-0.2, 0.85, dot(normalize(dir.xz + vec2(1e-5)), normalize(vec2(-0.55, 0.83))));
          float nightGlow = exp(-max(dir.y, 0.0) * 14.0) * (0.28 + 0.72 * bostonDir);
          col += vec3(0.14, 0.09, 0.055) * nightGlow * uNightFactor * (1.0 - uRainFactor * 0.4);
        }

        // Physical Henyey-Greenstein Mie forward sun/moon scatter + crisp solar/lunar disc
        float sunAmt = max(dot(dir, sDir), 0.0);
        float clearFactor = 1.0 - uRainFactor * 0.86;
        float mieWide = pow(sunAmt, 4.5) * (0.34 + horizonBand * 0.42) * clearFactor;
        float mieCore = pow(sunAmt, 42.0) * 0.78 * clearFactor;
        float sunDisc = smoothstep(0.9978, 0.9994, sunAmt) * mix(2.4, 0.85, uNightFactor) * clearFactor;
        col += sunColor * (mieWide + mieCore + sunDisc);

        // Volumetric multi-layer coastal cumulus clouds with Beer-Lambert backlit silver lining
        if (dir.y > 0.008) {
          vec2 uvBase = dir.xz / (dir.y + 0.16);
          vec2 uv1 = uvBase * 1.15 + vec2(uTime * 0.008, uTime * 0.003);
          vec2 uv2 = uvBase * 2.45 - vec2(uTime * 0.005, -uTime * 0.004);
          float c1 = fbm(uv1);
          float c2 = fbm(uv2 + c1 * 0.55);
          float density = c1 * 0.68 + c2 * 0.32;

          // Rain overcast expands cloud cover seamlessly
          float covLow = mix(0.47, 0.26, uRainFactor);
          float covHigh = mix(0.75, 0.58, uRainFactor);
          float heightFade = smoothstep(0.008, 0.14, dir.y) * smoothstep(0.98, 0.25, dir.y);
          float cloudMask = smoothstep(covLow, covHigh, density) * heightFade;

          // Directional cloud self-shadowing (sample slightly toward sun for 3D volumetric thickness!)
          vec2 sunOff = sDir.xz * 0.09;
          float cSun = fbm(uv1 + sunOff);
          float litEdge = clamp(1.0 - (cSun - c1) * 2.8, 0.15, 1.15);
          float silverLining = pow(sunAmt, 6.0) * smoothstep(0.78, 0.42, density) * 0.95 * clearFactor;

          vec3 cloudShadow = mix(midHere * 0.42, cloudColor * 0.46, 0.45);
          if (uRainFactor > 0.1) {
            cloudShadow = mix(cloudShadow, max(vec3(0.14, 0.17, 0.22), cloudColor * 0.6) * (1.0 - uNightFactor * 0.78), uRainFactor * 0.8);
          }
          vec3 cloudLit = cloudColor * (1.08 - uRainFactor * 0.35) + sunColor * (pow(sunAmt, 3.5) * 0.62 + silverLining);
          vec3 finalCloud = mix(cloudShadow, cloudLit, clamp(litEdge * 0.72 + c2 * 0.28, 0.0, 1.0));
          float cloudOpacity = mix(0.84, 0.94, uRainFactor) * (1.0 - uNightFactor * 0.48);
          col = mix(col, finalCloud, cloudMask * cloudOpacity);
        }

        // Ground hemisphere bounce for realistic PMREM clearcoat car reflections
        if (dir.y < 0.0) {
          float g = clamp(-dir.y, 0.0, 1.0);
          vec3 groundDark = mix(horizonHere * 0.26, vec3(0.04, 0.05, 0.07), smoothstep(0.0, 0.32, g));
          col = mix(horizonHere * 0.68, groundDark, smoothstep(0.0, 0.16, g));
        }

        // Crisp multi-magnitude twinkling starfield on clear Night drives
        if (uNightFactor > 0.2 && uRainFactor < 0.65 && dir.y > 0.06) {
          vec2 sUv1 = floor(dir.xz / (dir.y + 0.18) * 190.0);
          float r1 = hash(sUv1);
          float star1 = step(0.9962, r1) * (0.65 + 0.35 * sin(uTime * 2.4 + r1 * 120.0));
          vec2 sUv2 = floor(dir.xz / (dir.y + 0.22) * 320.0 + 37.0);
          float r2 = hash(sUv2);
          float star2 = step(0.9975, r2) * 0.55;
          vec3 starTint = mix(vec3(0.82, 0.90, 1.0), vec3(1.0, 0.92, 0.80), fract(r1 * 47.0));
          float skyClear = (1.0 - uRainFactor * 1.4) * smoothstep(0.06, 0.32, dir.y);
          col += starTint * (star1 * 1.25 + star2) * uNightFactor * max(0.0, skyClear);
        }

        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        gl_FragColor = vec4(mix(col, gl_FragColor.rgb, uFinish), 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(2400, 32, 20), mat);
  return { mesh, uniforms };
}

/** One stretch of railroad track seen from above: four ties in crushed stone, and two worn steel rails. */
export function createTrackTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#6f6a63';
  ctx.fillRect(0, 0, size, size);
  let seed = 11;
  const rand = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 5200; i++) {
    const shade = 70 + rand() * 95;
    ctx.fillStyle = `rgb(${shade + 5},${shade},${shade - 7})`;
    const r = 1.2 + rand() * 2.2;
    ctx.fillRect(rand() * size, rand() * size, r, r * (0.7 + rand() * 0.5));
  }
  for (let k = 0; k < 4; k++) {
    const y = (k + 0.5) * (size / 4) - 12;
    ctx.fillStyle = 'rgba(20,17,14,0.4)';
    ctx.fillRect(20, y - 2, size - 40, 28);
    ctx.fillStyle = ['#584d42', '#4d443b', '#5d5347', '#524840'][k];
    ctx.fillRect(22, y, size - 44, 23);
    ctx.fillStyle = 'rgba(25,20,16,0.35)';
    for (let j = 0; j < 7; j++) ctx.fillRect(24 + rand() * 150, y + rand() * 21, 25 + rand() * 40, 1);
  }
  // Standard gauge on a strip 3.2 m wide
  for (const x of [size / 2 - 60, size / 2 + 60]) {
    ctx.fillStyle = 'rgba(16,13,10,0.5)';
    ctx.fillRect(x - 7, 0, 16, size);
    ctx.fillStyle = '#5b4335';
    ctx.fillRect(x - 5, 0, 10, size);
    ctx.fillStyle = '#c3c6c8';
    ctx.fillRect(x - 2.5, 0, 5, size);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Transparent RGBA galvanized chain-link diamond wire mesh with steel top/bottom rails & vertical post seam.
 */
export function createChainLinkFenceTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.clearRect(0, 0, S, S);

  // Diagonal galvanized wire diamond mesh
  ctx.strokeStyle = 'rgba(188, 198, 208, 0.92)';
  ctx.lineWidth = 2.0;
  const step = 16;
  for (let i = -S; i <= S * 2; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 6);
    ctx.lineTo(i + S, S - 4);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(i, S - 4);
    ctx.lineTo(i + S, 6);
    ctx.stroke();
  }

  // Galvanized steel top pipe rail & bottom tension wire
  ctx.fillStyle = '#aeb7c0';
  ctx.fillRect(0, 2, S, 7);
  ctx.fillStyle = '#dfe6ed';
  ctx.fillRect(0, 3, S, 2);
  ctx.fillStyle = '#8b95a0';
  ctx.fillRect(0, S - 5, S, 4);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Dark forest-green construction site privacy mesh screen with steel pipe top rail & hi-vis safety stripe.
 */
export function createConstructionFenceTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;

  ctx.fillStyle = '#1f4432';
  ctx.fillRect(0, 0, S, S);

  // Subtle woven privacy tarp mesh grain
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  for (let y = 8; y < S - 8; y += 6) ctx.fillRect(0, y, S, 2);
  for (let x = 0; x < S; x += 8) ctx.fillRect(x, 8, 1.5, S - 16);

  // Hi-vis orange & white construction caution stripe across mid-height
  ctx.fillStyle = '#f97316';
  ctx.fillRect(0, 48, S, 18);
  ctx.fillStyle = '#f8fafc';
  for (let x = -32; x < S + 32; x += 28) {
    ctx.beginPath();
    ctx.moveTo(x, 48);
    ctx.lineTo(x + 12, 48);
    ctx.lineTo(x + 2, 66);
    ctx.lineTo(x - 10, 66);
    ctx.closePath();
    ctx.fill();
  }

  // Steel top & bottom rails
  ctx.fillStyle = '#9aa4ae';
  ctx.fillRect(0, 0, S, 8);
  ctx.fillRect(0, S - 6, S, 6);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Transparent RGBA black wrought-iron cemetery/park fence with pointed vertical pickets & crossbars.
 */
export function createWroughtIronFenceTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.clearRect(0, 0, S, S);

  ctx.fillStyle = '#1b2026';
  // Horizontal top & bottom crossbars
  ctx.fillRect(0, 18, S, 7);
  ctx.fillRect(0, S - 16, S, 7);

  // Vertical iron pickets with finial spear tips
  for (let x = 8; x < S; x += 16) {
    ctx.fillRect(x - 2, 12, 5, S - 12);
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 2);
    ctx.lineTo(x + 5, 14);
    ctx.lineTo(x - 4, 14);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Transparent RGBA white New England picket fence slats with rails (for residential front yards!).
 */
export function createWoodPicketFenceTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.clearRect(0, 0, S, S);

  ctx.fillStyle = '#e8e4da';
  ctx.fillRect(0, 34, S, 10);
  ctx.fillRect(0, S - 26, S, 10);

  for (let x = 4; x < S; x += 18) {
    ctx.fillStyle = '#f5f2ea';
    ctx.fillRect(x, 16, 11, S - 16);
    ctx.beginPath();
    ctx.moveTo(x + 5.5, 4);
    ctx.lineTo(x + 11, 16);
    ctx.lineTo(x, 16);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.14)';
    ctx.fillRect(x + 10, 16, 1.5, S - 16);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Weathered cast concrete / granite retaining wall texture with expansion joints.
 */
export function createConcreteWallTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#a7a49c';
  ctx.fillRect(0, 0, S, S);
  const rand = seededRand(4409);
  for (let i = 0; i < 1800; i++) {
    const v = 138 + Math.floor(rand() * 44);
    ctx.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
    ctx.fillRect(rand() * S, rand() * S, 2, 2);
  }
  // Concrete cap + vertical expansion seam
  ctx.fillStyle = '#c4c0b6';
  ctx.fillRect(0, 0, S, 12);
  ctx.fillStyle = 'rgba(40,38,34,0.38)';
  ctx.fillRect(0, 12, S, 3);
  ctx.fillRect(S - 3, 12, 3, S - 12);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export const ADDRESS_DIGIT_CHARS = '0123456789-ABCDR';

/**
 * Classic New England dark cast-aluminum & antique-brass bordered house number plaque backing.
 */
export function createAddressPlaqueBackTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;

  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#1e2733');
  g.addColorStop(0.5, '#141a24');
  g.addColorStop(1, '#10151d');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // Antique brass pinstripe border & corner mounting studs
  ctx.strokeStyle = '#d8b66c';
  ctx.lineWidth = 3;
  ctx.strokeRect(5, 5, w - 10, h - 10);
  ctx.fillStyle = '#e8cb84';
  for (const [rx, ry] of [
    [11, 11],
    [w - 11, 11],
    [11, h - 11],
    [w - 11, h - 11],
  ]) {
    ctx.beginPath();
    ctx.arc(rx, ry, 2.2, 0, Math.PI * 2);
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * 16-slot transparent RGBA house numeral atlas ("0123456789-ABCDR") for crisp, batched
 * street-facing house address numbers across all 10,800+ Revere homes in a single draw call.
 */
export function createAddressDigitAtlasTexture(): THREE.CanvasTexture {
  const slotW = 48;
  const slotH = 64;
  const count = ADDRESS_DIGIT_CHARS.length;
  const c = document.createElement('canvas');
  c.width = slotW * count;
  c.height = slotH;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.clearRect(0, 0, c.width, c.height);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 46px Georgia, "Times New Roman", serif';

  for (let i = 0; i < count; i++) {
    const ch = ADDRESS_DIGIT_CHARS[i];
    const cx = i * slotW + slotW * 0.5;
    const cy = slotH * 0.53;
    ctx.fillStyle = 'rgba(0,0,0,0.58)';
    ctx.fillText(ch, cx + 1.8, cy + 2.2);
    ctx.fillStyle = '#fbf4df';
    ctx.fillText(ch, cx, cy);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}


