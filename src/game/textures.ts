import * as THREE from 'three';

export interface FacadeTextures {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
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
  | 'cottageShingle';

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

/** Neutral siding styles (14..19, 26..27) recolored per-house from Mapillary street photos or North Shore palette. */
export const PHOTO_TINT_START = 14;
export const PHOTO_TINT_END = 19;
export function isPhotoTintStyleIndex(styleIdx: number): boolean {
  return (styleIdx >= PHOTO_TINT_START && styleIdx <= PHOTO_TINT_END) || styleIdx === 26 || styleIdx === 27;
}
/** Linear-space value of the neutral siding gray (#c8c8c8) used to normalize the tint. */
export const PHOTO_TINT_BASE_LINEAR = 0.5776;

export const FACADE_STYLE_COUNT = 28;

/**
 * Returns normalized horizontal offset along the front facade (-0.5..+0.5, 0 = centered)
 * where the entry door sits for a residential style, so stoops, porticos & house number plaques align cleanly.
 */
export function getStyleDoorOffsetRatio(styleIdx: number): number {
  const layout = STYLE_SPECS[styleIdx % STYLE_SPECS.length]?.layout;
  if (layout === 'colonialSideHall' || layout === 'modernDarkTrim' || layout === 'ranchClapboard') return -0.27;
  if (layout === 'twoFamilyTwin' || layout === 'vinylMulti') return -0.24;
  if (layout === 'ranchBrick') return 0.03;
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
];

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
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

  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(x - 2, y - 2, w + 4, h + 6);
  ctx.fillStyle = trimColor;
  ctx.fillRect(x - 3, y - 4, w + 6, 4);
  ctx.fillRect(x - 4, y + h, w + 8, 5);
  ctx.fillRect(x - 2.5, y, 2.5, h);
  ctx.fillRect(x + w, y, 2.5, h);

  rctx.fillStyle = '#181818';
  rctx.fillRect(x, y, w, h);

  const grad = ctx.createLinearGradient(x, y, x + w * 0.4, y + h);
  if (arched) {
    // Rich stained-glass / chapel window tint
    grad.addColorStop(0, isLit ? '#d49a42' : '#3a4b68');
    grad.addColorStop(0.5, isLit ? '#8a4f66' : '#263650');
    grad.addColorStop(1, isLit ? '#466185' : '#182232');
  } else if (isLit) {
    grad.addColorStop(0, '#8d7d60');
    grad.addColorStop(1, '#3e372b');
  } else {
    grad.addColorStop(0, '#3a5163');
    grad.addColorStop(1, '#151f28');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  if (!arched && rand() < 0.45) {
    ctx.fillStyle = 'rgba(242,238,228,0.26)';
    ctx.fillRect(x + 1, y + 1, w - 2, h * (0.24 + rand() * 0.24));
  }

  ctx.fillStyle = 'rgba(215, 236, 250, 0.14)';
  ctx.beginPath();
  ctx.moveTo(x, y + h * 0.45);
  ctx.lineTo(x + w * 0.65, y);
  ctx.lineTo(x + w * 0.88, y);
  ctx.lineTo(x, y + h * 0.7);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = trimColor;
  ctx.fillRect(x, y + Math.round(h * 0.48), w, 2);
  if (mullions && w >= 18) {
    if (w >= 48) {
      // Wide triple / picture window: clean 3-pane vertical mullions
      ctx.fillRect(x + Math.round(w * 0.33), y, 2, h);
      ctx.fillRect(x + Math.round(w * 0.67), y, 2, h);
    } else {
      ctx.fillRect(x + Math.round(w * 0.5) - 1, y, 1.5, h);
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
  ctx.fillStyle = 'rgba(0,0,0,0.24)';
  ctx.fillRect(x - 4, y - 6, w + 8, h + 6);
  ctx.fillStyle = trimColor;
  ctx.fillRect(x - 5, y - 7, w + 10, 7);
  ctx.fillRect(x - 4, y, 4, h);
  ctx.fillRect(x + w, y, 4, h);

  ctx.fillStyle = doorColor;
  ctx.fillRect(x, y, w, h);

  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.2;
  ctx.strokeRect(x + 4, y + h * 0.42, w - 8, h * 0.22);
  ctx.strokeRect(x + 4, y + h * 0.69, w - 8, h * 0.23);

  ctx.fillStyle = '#243542';
  ctx.fillRect(x + 5, y + 6, w - 10, h * 0.26);
  rctx.fillStyle = '#1b1b1b';
  rctx.fillRect(x + 5, y + 6, w - 10, h * 0.26);
  ectx.fillStyle = '#ffdca0';
  ectx.fillRect(x + 6, y + 7, w - 12, h * 0.24);

  ctx.fillStyle = '#d4af37';
  ctx.fillRect(x + w - 6, y + h * 0.54, 2.5, 4);
  ctx.fillStyle = '#fff0c4';
  ctx.fillRect(x + w + 6, y + 10, 4, 6);
  ectx.fillStyle = '#ffd580';
  ectx.fillRect(x + w + 6, y + 10, 4, 6);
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
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(x - 3, y - 3, w + 6, h + 3);
  ctx.fillStyle = trimColor;
  ctx.fillRect(x - 3, y - 4, w + 6, 4);
  ctx.fillRect(x - 3, y, 3, h);
  ctx.fillRect(x + w, y, 3, h);

  ctx.fillStyle = doorFill;
  ctx.fillRect(x, y, w, h);
  const rows = 4;
  const rowH = h / rows;
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.lineWidth = 1.4;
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
        ctx.fillStyle = '#2a3a48';
        ctx.fillRect(px, ry + 4, pw, rowH - 8);
      } else {
        ctx.strokeStyle = 'rgba(0,0,0,0.16)';
        ctx.strokeRect(px, ry + 3, pw, rowH - 6);
      }
    }
  }
}

/**
 * Generates PBR albedo + emissive + roughness + bump maps for 26 distinct Revere architectural styles.
 * Uses crisp 384x384 atlases (keeping memory lean while providing 2.6x more architectural variety!).
 */
export function createBuildingFacadeTextures(styleIndex: number): FacadeTextures {
  const spec = STYLE_SPECS[styleIndex % STYLE_SPECS.length];
  const rand = seededRand(styleIndex * 9187 + 2026);

  const size = 384;
  const sc = size / 512; // Helper scale factor so layout coordinates remain crisp & proportional
  const S = (v: number) => Math.round(v * sc);

  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const emitCanvas = document.createElement('canvas');
  emitCanvas.width = size;
  emitCanvas.height = size;
  const ectx = emitCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rctx = roughCanvas.getContext('2d')!;

  ctx.fillStyle = spec.baseColor;
  ctx.fillRect(0, 0, size, size);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);
  rctx.fillStyle = spec.siding === 'curtain' ? '#a4a4a4' : spec.siding === 'metal' ? '#b8b8b8' : '#e4e4e4';
  rctx.fillRect(0, 0, size, size);

  // 1. Base surface siding across full canvas
  if (spec.siding === 'clapboard') {
    for (let y = 0; y < size; y += 6) {
      ctx.fillStyle = y % 12 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(0, y, size, 1.8);
      ctx.strokeStyle = spec.accentColor;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(size, y + 0.5);
      ctx.stroke();
    }
  } else if (spec.siding === 'brick') {
    const bh = 8;
    const bw = 18;
    ctx.fillStyle = '#c8bfb2';
    ctx.fillRect(0, 0, size, size);
    for (let row = 0; row < size / bh; row++) {
      const offset = (row % 2) * (bw / 2);
      for (let col = -1; col < size / bw + 1; col++) {
        const tone = rand();
        ctx.fillStyle = tone < 0.48 ? spec.baseColor : spec.accentColor;
        ctx.fillRect(col * bw + offset + 1, row * bh + 1, bw - 2, bh - 2);
      }
    }
  } else if (spec.siding === 'shingle') {
    ctx.strokeStyle = spec.accentColor;
    ctx.lineWidth = 1.0;
    for (let y = 0; y < size; y += 10) {
      ctx.fillStyle = y % 20 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(0, y, size, 2.5);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      for (let x = ((y / 10) % 2) * 7; x < size; x += 14) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 10);
        ctx.stroke();
      }
    }
  } else if (spec.siding === 'stucco') {
    for (let i = 0; i < 4200; i++) {
      const x = rand() * size;
      const y = rand() * size;
      ctx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(x, y, 2, 2);
    }
  } else if (spec.siding === 'stone') {
    const bh = 16;
    const bw = 36;
    ctx.fillStyle = '#999287';
    ctx.fillRect(0, 0, size, size);
    for (let row = 0; row < size / bh; row++) {
      const offset = (row % 2) * (bw / 2);
      for (let col = -1; col < size / bw + 1; col++) {
        ctx.fillStyle = rand() > 0.45 ? spec.baseColor : spec.accentColor;
        ctx.fillRect(col * bw + offset + 1.5, row * bh + 1.5, bw - 3, bh - 3);
      }
    }
  } else if (spec.siding === 'metal') {
    for (let x = 0; x < size; x += 8) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(x, 0, 3, size);
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      ctx.fillRect(x + 4, 0, 2, size);
    }
  } else if (spec.siding === 'woodSlat') {
    // Modern dark charcoal upper panel + warm architectural cedar wood slat accent band
    for (let y = 0; y < size; y += 22) {
      ctx.fillStyle = 'rgba(255,255,255,0.04)';
      ctx.fillRect(0, y, size, 2);
    }
    ctx.fillStyle = '#9c6839';
    ctx.fillRect(0, S(128), size, S(115));
    for (let x = 0; x < size; x += 6) {
      ctx.fillStyle = x % 12 === 0 ? 'rgba(255,220,175,0.12)' : 'rgba(40,20,8,0.22)';
      ctx.fillRect(x, S(128), 3, S(115));
    }
  } else if (spec.siding === 'curtain') {
    const rows = 7;
    const rowH = size / rows;
    for (let r = 0; r < rows; r++) {
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(0, r * rowH, size, 7);
      ctx.fillStyle = 'rgba(15,25,36,0.24)';
      ctx.fillRect(0, r * rowH + 7, size, 5);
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

  const drawShopFront = (sfY: number, sfH: number, bays: number, frameBg: string, lit = true) => {
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(0, sfY - S(8), size, S(10));
    ctx.fillStyle = frameBg;
    ctx.fillRect(0, sfY + S(3), size, sfH - S(3));
    const bayW = size / bays;
    for (let b = 0; b < bays; b++) {
      const bx = b * bayW + S(10);
      const bw = bayW - S(20);
      const winY = sfY + S(15);
      const winH = sfH - S(30);
      rctx.fillStyle = '#141414';
      rctx.fillRect(bx, winY, bw, winH);
      const shopGrad = ctx.createLinearGradient(bx, winY, bx, winY + winH);
      if (lit) {
        shopGrad.addColorStop(0, '#f3ca82');
        shopGrad.addColorStop(0.55, '#9d7244');
        shopGrad.addColorStop(1, '#332419');
      } else {
        shopGrad.addColorStop(0, '#445c6e');
        shopGrad.addColorStop(1, '#1a2530');
      }
      ctx.fillStyle = shopGrad;
      ctx.fillRect(bx, winY, bw, winH);
      if (lit) {
        ectx.fillStyle = '#ffd587';
        ectx.fillRect(bx + 2, winY + 2, bw - 4, winH - 4);
      }
      if (b === Math.floor(bays / 2)) {
        const dw = bw * 0.36;
        const dx = bx + (bw - dw) * 0.5;
        ctx.fillStyle = '#191d22';
        ctx.fillRect(dx, winY + S(10), dw, sfH - S(24));
      }
    }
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
    const storefrontH = Math.floor(size * 0.32);
    const upperBottom = size - storefrontH;
    const cols = 4;
    const rows = 2;
    const cellW = size / cols;
    const cellH = upperBottom / rows;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const padX = cellW * 0.3;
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
    drawShopFront(size - storefrontH, storefrontH, 3, '#25201e');
  } else if (spec.layout === 'plazaStucco' || spec.layout === 'modernRetail') {
    // Single-story commercial shopping plaza / modern fast-casual facade (clean upper signage frieze + wide glass bays!)
    const friezeH = Math.floor(size * 0.34);
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(0, 0, size, S(12));
    ctx.fillRect(0, friezeH - S(6), size, S(8));
    // Lower masonry kickplate
    ctx.fillStyle = spec.layout === 'plazaStucco' ? '#8c7e6c' : '#262b30';
    ctx.fillRect(0, size - S(46), size, S(46));
    drawShopFront(friezeH + S(4), size - friezeH - S(50), 4, '#24292f', true);
  } else if (spec.layout === 'civicStone') {
    // Classical New England limestone civic building (Revere City Hall / Library)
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
    // Warehouse / Auto shop: lower cinderblock + 2 wide roll-up service bays + clerestory ribbon windows
    ctx.fillStyle = '#6c7278';
    ctx.fillRect(0, size - S(190), size, S(190));
    for (let c = 0; c < 6; c++) {
      drawHouseWindow(ctx, ectx, rctx, S(20) + c * S(82), S(62), S(60), S(42), '#cfd6dc', undefined, rand() < 0.25, rand, false);
    }
    drawGarageDoor(ctx, S(46), size - S(178), S(172), S(178), '#d6dce2', '#b8bec5');
    drawGarageDoor(ctx, S(286), size - S(178), S(172), S(178), '#d6dce2', '#b8bec5');
  } else if (spec.layout === 'fireStation') {
    // Classic Revere Fire Station: upper crew quarters windows + 2 iconic bright RED apparatus bay doors!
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
        const padX = spec.layout === 'schoolBrick' ? cellW * 0.2 : cellW * 0.3;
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
    drawFoundation(0, size, false);
  } else if (spec.layout === 'church') {
    // New England stone/brick church with tall stained-glass lancet windows & carved door
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(0, 0, size, S(14));
    for (let c = 0; c < 4; c++) {
      drawHouseWindow(ctx, ectx, rctx, S(42) + c * S(122), S(78), S(48), S(255), spec.trimColor, undefined, true, rand, true, true);
    }
    drawFoundation(0, size, false);
  } else {
    // RESIDENTIAL 2-HALF ATLAS:
    // Left half [0..size/2] = Street-facing FRONT wall
    // Right half [size/2..size] = SIDE/REAR wall (85%+ solid siding + 1-2 modest spaced windows)
    const half = size / 2;
    let mctx: CanvasRenderingContext2D | undefined;
    let maskCanvas: HTMLCanvasElement | undefined;
    if (spec.tintMask) {
      maskCanvas = document.createElement('canvas');
      maskCanvas.width = size;
      maskCanvas.height = size;
      mctx = maskCanvas.getContext('2d')!;
      mctx.fillStyle = '#ffffff';
      mctx.fillRect(0, 0, size, size);
    }

    const maskOut = (mx: number, my: number, mw: number, mh: number) => {
      if (!mctx) return;
      mctx.fillStyle = '#000000';
      mctx.fillRect(mx, my, mw, mh);
    };

    // Corner boards & eave fascia trim (never tinted!)
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(0, 0, S(7), size);
    ctx.fillRect(half - S(7), 0, S(14), size);
    ctx.fillRect(size - S(7), 0, S(7), size);
    ctx.fillRect(0, 0, size, S(9));
    maskOut(0, 0, S(8), size);
    maskOut(half - S(8), 0, S(16), size);
    maskOut(size - S(8), 0, S(8), size);
    maskOut(0, 0, size, S(10));

    if (spec.layout === 'coastalRaised') {
      // Elevated Point of Pines beach cottage: flood-vent cedar lattice lower level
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
      drawFoundation(0, size, spec.layout === 'ranchBrick');
      maskOut(0, size - foundationH - 4, size, foundationH + 4);
    }

    if (spec.layout === 'colonial') {
      // 2-story symmetrical 5-bay New England Colonial (vertically aligned upper/lower windows)
      const w2 = S(30), h2 = S(100);
      for (const cx of [52, 128, 204]) {
        drawHouseWindow(ctx, ectx, rctx, S(cx) - w2 / 2, S(76), w2, h2, spec.trimColor, spec.shutterColor, rand() < spec.litChance, rand, true, false, mctx);
      }
      drawEntryDoor(ctx, ectx, rctx, S(110), size - foundationH - S(176), S(36), S(174), spec.trimColor, spec.doorColor, mctx);
      for (const cx of [52, 204]) {
        drawHouseWindow(ctx, ectx, rctx, S(cx) - w2 / 2, size - foundationH - S(172), w2, S(104), spec.trimColor, spec.shutterColor, rand() < spec.litChance, rand, true, false, mctx);
      }
      // Side wall: aligned upper/lower modest windows
      drawHouseWindow(ctx, ectx, rctx, S(324), S(82), S(26), S(90), spec.trimColor, undefined, rand() < 0.22, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(420), size - foundationH - S(168), S(26), S(92), spec.trimColor, undefined, rand() < 0.22, rand, true, false, mctx);
    } else if (spec.layout === 'colonialSideHall') {
      // 2-story asymmetrical side-hall Colonial: left door directly beneath upper window + aligned wide living room windows
      drawHouseWindow(ctx, ectx, rctx, S(43), S(76), S(30), S(100), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(128), S(76), S(86), S(100), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawEntryDoor(ctx, ectx, rctx, S(40), size - foundationH - S(176), S(36), S(174), spec.trimColor, spec.doorColor, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(124), size - foundationH - S(172), S(92), S(106), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(366), S(82), S(28), S(90), spec.trimColor, undefined, rand() < 0.2, rand, true, false, mctx);
    } else if (spec.layout === 'twoFamilyTwin') {
      // 2-story Greater Boston / Revere 2-Family with twin side-by-side entry doors & vertically aligned upper windows
      for (const cx of [64, 152, 204]) {
        drawHouseWindow(ctx, ectx, rctx, S(cx - 15), S(76), S(30), S(100), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      }
      drawEntryDoor(ctx, ectx, rctx, S(28), size - foundationH - S(174), S(34), S(172), spec.trimColor, spec.doorColor, mctx);
      drawEntryDoor(ctx, ectx, rctx, S(74), size - foundationH - S(174), S(34), S(172), spec.trimColor, spec.doorColor, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(137), size - foundationH - S(170), S(30), S(102), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(189), size - foundationH - S(170), S(30), S(102), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(324), S(80), S(26), S(84), spec.trimColor, undefined, rand() < 0.2, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(422), size - foundationH - S(166), S(26), S(86), spec.trimColor, undefined, rand() < 0.2, rand, true, false, mctx);
    } else if (spec.layout === 'vinylMulti') {
      // 3-story Revere Triple-Decker (ONLY assigned to tall h >= 8.8m homes!)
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
      drawHouseWindow(ctx, ectx, rctx, S(326), S(198), S(24), S(68), spec.trimColor, undefined, rand() < 0.2, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(426), S(346), S(24), S(68), spec.trimColor, undefined, rand() < 0.2, rand, true, false, mctx);
    } else if (spec.layout === 'cape') {
      // 1-story Cape Cod / Point of Pines shingle cottage (accurate 1-story door & window proportions!)
      drawEntryDoor(ctx, ectx, rctx, S(110), size - foundationH - S(222), S(36), S(220), spec.trimColor, spec.doorColor, mctx);
      for (const cx of [50, 206]) {
        drawHouseWindow(ctx, ectx, rctx, S(cx - 17), size - foundationH - S(218), S(34), S(136), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      }
      drawHouseWindow(ctx, ectx, rctx, S(370), size - foundationH - S(212), S(30), S(124), spec.trimColor, undefined, rand() < 0.25, rand, true, false, mctx);
    } else if (spec.layout === 'ranchClapboard') {
      // 1-story New England Clapboard Ranch / Bungalow (photo-tintable!)
      drawEntryDoor(ctx, ectx, rctx, S(40), size - foundationH - S(220), S(36), S(218), spec.trimColor, spec.doorColor, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(100), size - foundationH - S(216), S(74), S(134), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(194), size - foundationH - S(216), S(34), S(134), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(368), size - foundationH - S(210), S(32), S(124), spec.trimColor, undefined, rand() < 0.22, rand, true, false, mctx);
    } else if (spec.layout === 'cottageShingle') {
      // 1-story Shingle Cottage with crisp dark shutters (photo-tintable, strictly within bounds!)
      drawEntryDoor(ctx, ectx, rctx, S(110), size - foundationH - S(220), S(36), S(218), spec.trimColor, spec.doorColor, mctx);
      for (const cx of [52, 204]) {
        drawHouseWindow(ctx, ectx, rctx, S(cx - 15), size - foundationH - S(216), S(30), S(134), spec.trimColor, spec.shutterColor, rand() < spec.litChance, rand, true, false, mctx);
      }
      drawHouseWindow(ctx, ectx, rctx, S(370), size - foundationH - S(210), S(30), S(124), spec.trimColor, undefined, rand() < 0.22, rand, true, false, mctx);
    } else if (spec.layout === 'modernDarkTrim') {
      // 2-story Newly Renovated Revere House: crisp matte-black window frames aligned cleanly by floor!
      drawHouseWindow(ctx, ectx, rctx, S(38), S(74), S(42), S(100), spec.trimColor, undefined, rand() < spec.litChance, rand, false, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(126), S(74), S(90), S(100), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawEntryDoor(ctx, ectx, rctx, S(40), size - foundationH - S(176), S(38), S(174), spec.trimColor, spec.doorColor, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(120), size - foundationH - S(172), S(100), S(110), spec.trimColor, undefined, rand() < spec.litChance, rand, true, false, mctx);
      drawHouseWindow(ctx, ectx, rctx, S(362), S(82), S(36), S(92), spec.trimColor, undefined, rand() < 0.25, rand, false, false, mctx);
    } else if (spec.layout === 'tudorStucco') {
      // 2-story 1920s Revere Tudor / Stucco house with dark half-timber framing!
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(0, S(228), size, S(9));
      for (const tx of [18, 92, 166, 236, 336, 434]) {
        ctx.fillRect(S(tx), S(10), S(8), S(222));
      }
      drawHouseWindow(ctx, ectx, rctx, S(36), S(74), S(42), S(102), spec.trimColor, undefined, rand() < spec.litChance, rand);
      drawHouseWindow(ctx, ectx, rctx, S(178), S(74), S(42), S(102), spec.trimColor, undefined, rand() < spec.litChance, rand);
      drawEntryDoor(ctx, ectx, rctx, S(108), size - foundationH - S(176), S(40), S(174), spec.trimColor, spec.doorColor);
      drawHouseWindow(ctx, ectx, rctx, S(36), size - foundationH - S(172), S(42), S(106), spec.trimColor, undefined, rand() < spec.litChance, rand);
      drawHouseWindow(ctx, ectx, rctx, S(178), size - foundationH - S(172), S(42), S(106), spec.trimColor, undefined, rand() < spec.litChance, rand);
      drawHouseWindow(ctx, ectx, rctx, S(362), S(80), S(34), S(92), spec.trimColor, undefined, rand() < 0.2, rand);
    } else if (spec.layout === 'ranchBrick') {
      // 1-story Post-war Revere Brick-Front Ranch: red-brick lower half + garage door + entry door + clean bow window (no overflowing shutters!)
      ctx.fillStyle = '#8b4938';
      ctx.fillRect(S(8), size - S(200), half - S(16), S(170));
      drawGarageDoor(ctx, S(18), size - foundationH - S(236), S(86), S(236), spec.trimColor);
      drawEntryDoor(ctx, ectx, rctx, S(118), size - foundationH - S(220), S(34), S(218), spec.trimColor, spec.doorColor);
      drawHouseWindow(ctx, ectx, rctx, S(166), size - foundationH - S(216), S(66), S(134), spec.trimColor, undefined, rand() < spec.litChance, rand, true);
      drawHouseWindow(ctx, ectx, rctx, S(368), size - foundationH - S(210), S(34), S(120), spec.trimColor, undefined, rand() < 0.22, rand);
    } else if (spec.layout === 'raisedRanch') {
      // 2-story West / North Revere Raised Ranch: tuck-under garage + clean triple upper picture window + shuttered bedroom windows within bounds!
      drawGarageDoor(ctx, S(22), size - foundationH - S(172), S(92), S(172), spec.trimColor);
      drawEntryDoor(ctx, ectx, rctx, S(136), size - foundationH - S(174), S(36), S(172), spec.trimColor, spec.doorColor);
      drawHouseWindow(ctx, ectx, rctx, S(194), size - foundationH - S(156), S(34), S(88), spec.trimColor, undefined, rand() < 0.25, rand);
      // Upper main floor: wide triple living room window (no overflowing shutters) + 2 shuttered bedroom windows
      drawHouseWindow(ctx, ectx, rctx, S(24), S(74), S(90), S(104), spec.trimColor, undefined, rand() < spec.litChance, rand, true);
      drawHouseWindow(ctx, ectx, rctx, S(142), S(74), S(28), S(100), spec.trimColor, spec.shutterColor, rand() < spec.litChance, rand);
      drawHouseWindow(ctx, ectx, rctx, S(198), S(74), S(28), S(100), spec.trimColor, spec.shutterColor, rand() < spec.litChance, rand);
      drawHouseWindow(ctx, ectx, rctx, S(362), S(80), S(32), S(92), spec.trimColor, undefined, rand() < 0.22, rand);
    } else if (spec.layout === 'coastalRaised') {
      // 1-story Point of Pines Elevated Beach Cottage: wide upper coastal windows & deck door cleanly aligned above lattice!
      drawEntryDoor(ctx, ectx, rctx, S(108), size - S(326), S(40), S(192), spec.trimColor, spec.doorColor);
      drawHouseWindow(ctx, ectx, rctx, S(28), size - S(322), S(54), S(130), spec.trimColor, undefined, rand() < spec.litChance, rand);
      drawHouseWindow(ctx, ectx, rctx, S(174), size - S(322), S(54), S(130), spec.trimColor, undefined, rand() < spec.litChance, rand);
      drawHouseWindow(ctx, ectx, rctx, S(360), size - S(314), S(40), S(116), spec.trimColor, undefined, rand() < 0.25, rand);
    } else if (spec.layout === 'garage') {
      drawGarageDoor(ctx, S(44), size - foundationH - S(290), S(168), S(290), spec.trimColor);
      drawHouseWindow(ctx, ectx, rctx, S(366), size - foundationH - S(225), S(34), S(92), spec.trimColor, undefined, false, rand);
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
    }
  }

  // Subtle vertical ambient occlusion
  const aoGrad = ctx.createLinearGradient(0, 0, 0, size);
  aoGrad.addColorStop(0, 'rgba(255,255,255,0.05)');
  aoGrad.addColorStop(0.84, 'rgba(0,0,0,0.04)');
  aoGrad.addColorStop(1, 'rgba(0,0,0,0.24)');
  ctx.fillStyle = aoGrad;
  ctx.fillRect(0, 0, size, size);

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;
  bctx.fillStyle = '#888888';
  bctx.fillRect(0, 0, size, size);

  if (spec.siding === 'clapboard') {
    for (let y = 0; y < size; y += 6) {
      bctx.fillStyle = '#5a5a5a';
      bctx.fillRect(0, y, size, 1.5);
      bctx.fillStyle = '#bcbcbc';
      bctx.fillRect(0, y + 1.5, size, 4.5);
    }
  } else if (spec.siding === 'brick') {
    bctx.fillStyle = '#404040';
    bctx.fillRect(0, 0, size, size);
    const bh = 8, bw = 18;
    for (let row = 0; row < size / bh; row++) {
      const offset = (row % 2) * (bw / 2);
      for (let col = -1; col < size / bw + 1; col++) {
        bctx.fillStyle = '#b4b4b4';
        bctx.fillRect(col * bw + offset + 1, row * bh + 1, bw - 2, bh - 2);
      }
    }
  } else if (spec.siding === 'shingle') {
    for (let y = 0; y < size; y += 10) {
      bctx.fillStyle = '#626262';
      bctx.fillRect(0, y, size, 2);
      bctx.fillStyle = '#b4b4b4';
      bctx.fillRect(0, y + 2, size, 8);
    }
  } else if (spec.siding === 'metal') {
    for (let x = 0; x < size; x += 8) {
      bctx.fillStyle = '#d4d4d4';
      bctx.fillRect(x, 0, 4, size);
      bctx.fillStyle = '#4c4c4c';
      bctx.fillRect(x + 4, 0, 4, size);
    }
  } else if (spec.siding === 'stone') {
    bctx.fillStyle = '#484848';
    bctx.fillRect(0, 0, size, size);
    for (let row = 0; row < size / 16; row++) {
      const off = (row % 2) * 18;
      for (let col = -1; col < size / 36 + 1; col++) {
        bctx.fillStyle = '#bababa';
        bctx.fillRect(col * 36 + off + 1.5, row * 16 + 1.5, 33, 13);
      }
    }
  }

  // Recess glossy glass windows in bump map
  {
    const rd = rctx.getImageData(0, 0, size, size).data;
    const bImg = bctx.getImageData(0, 0, size, size);
    const bd = bImg.data;
    for (let i = 0; i < rd.length; i += 4) {
      if (rd[i + 1] < 60) {
        bd[i] = 28;
        bd[i + 1] = 28;
        bd[i + 2] = 28;
      }
    }
    bctx.putImageData(bImg, 0, 0);
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const emissiveMap = new THREE.CanvasTexture(emitCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  const roughnessMap = new THREE.CanvasTexture(roughCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;

  return { map, emissiveMap, roughnessMap, bumpMap };
}

export function createStorefrontSignTexture(
  name: string,
  kind: string
): { map: THREE.CanvasTexture; awningColor: number } {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const ctx = c.getContext('2d')!;

  const lower = name.toLowerCase();
  let bg = '#1b2d42';
  let border = '#f0cb78';
  let text = '#fffaf0';
  let sub = 'REVERE, MA';
  let awningColor = 0x1e3a5f;

  if (kind === 'station' || lower.includes('mbta') || lower.includes('wonderland')) {
    bg = '#003da5';
    border = '#ffffff';
    text = '#ffffff';
    sub = 'MBTA · BLUE LINE';
    awningColor = 0x003da5;
  } else if (kind === 'townhall' || kind === 'library' || kind === 'fire_station' || kind === 'police') {
    bg = '#24303c';
    border = '#e2be6e';
    text = '#faf4e6';
    sub = 'CITY OF REVERE · EST. 1871';
    awningColor = 0x2c3e50;
  } else if (
    lower.includes('pizza') ||
    lower.includes('bar') ||
    lower.includes('grill') ||
    lower.includes('tapa') ||
    lower.includes('taqueria')
  ) {
    bg = '#851c1c';
    border = '#ffd88a';
    text = '#fffaf0';
    sub = 'REVERE BEACH · DINING';
    awningColor = 0x991b1b;
  } else if (
    lower.includes('cafe') ||
    lower.includes('starbucks') ||
    lower.includes('dunkin') ||
    kind === 'cafe'
  ) {
    bg = '#3b2419';
    border = '#f5a642';
    text = '#fff7ec';
    sub = 'COFFEE & BAKERY';
    awningColor = 0x9a4d1e;
  } else if (
    lower.includes('beach') ||
    lower.includes('ocean') ||
    lower.includes('dryft') ||
    lower.includes('hook') ||
    lower.includes('suites')
  ) {
    bg = '#103b52';
    border = '#92def7';
    text = '#f5fcff';
    sub = 'REVERE BEACH BOULEVARD';
    awningColor = 0x155e75;
  } else if (kind === 'restaurant' || kind === 'fast_food') {
    bg = '#1e4637';
    border = '#f0d080';
    text = '#f9f9f2';
    sub = 'LOCAL EATS · REVERE';
    awningColor = 0x1e5240;
  }

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);

  ctx.strokeStyle = border;
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 496, 112);

  const sheen = ctx.createLinearGradient(0, 0, 0, 64);
  sheen.addColorStop(0, 'rgba(255,255,255,0.16)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(10, 10, 492, 54);

  const label = name.toUpperCase();
  let fontSize = 42;
  ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  while (ctx.measureText(label).width > 456 && fontSize > 20) {
    fontSize -= 2;
    ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`;
  }

  ctx.fillStyle = text;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 256, 54);

  ctx.fillStyle = border;
  ctx.font = '600 15px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(sub, 256, 98);

  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return { map, awningColor };
}

export function createStripedAwningTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 64;
  const ctx = c.getContext('2d')!;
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

export function createRoadAsphaltTexture(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;

  const rc = document.createElement('canvas');
  rc.width = S;
  rc.height = S;
  const rctx = rc.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = S;
  bc.height = S;
  const bctx = bc.getContext('2d')!;

  ctx.fillStyle = '#2d323a';
  ctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#c4c4c4';
  rctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);

  const rand = seededRand(4241);

  // Subtle darkened wheel tracks in both lanes
  for (const laneX of [S * 0.27, S * 0.73]) {
    const g = ctx.createLinearGradient(laneX - 52, 0, laneX + 52, 0);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(0.5, 'rgba(10,12,16,0.22)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(laneX - 52, 0, 104, S);

    // Slightly smoother polished tire tracks
    const rg = rctx.createLinearGradient(laneX - 46, 0, laneX + 46, 0);
    rg.addColorStop(0, 'rgba(150,150,150,0)');
    rg.addColorStop(0.5, 'rgba(110,110,110,0.45)');
    rg.addColorStop(1, 'rgba(150,150,150,0)');
    rctx.fillStyle = rg;
    rctx.fillRect(laneX - 46, 0, 92, S);
  }

  // Fine asphalt stone aggregate grain (color + bump!)
  for (let i = 0; i < 14000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const v = 34 + Math.floor(rand() * 34);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
    const bv = 90 + Math.floor(rand() * 90);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, 2, 2);
  }

  // Subtle weathered New England tar-sealed road cracks
  ctx.strokeStyle = 'rgba(14, 16, 20, 0.52)';
  ctx.lineWidth = 1.6;
  bctx.strokeStyle = '#383838';
  bctx.lineWidth = 1.8;
  for (let i = 0; i < 6; i++) {
    let cx = 40 + rand() * (S - 80);
    let cy = rand() * S;
    ctx.beginPath();
    bctx.beginPath();
    ctx.moveTo(cx, cy);
    bctx.moveTo(cx, cy);
    for (let s = 0; s < 8; s++) {
      cx += (rand() - 0.5) * 34;
      cy += 10 + rand() * 24;
      ctx.lineTo(cx, cy);
      bctx.lineTo(cx, cy);
    }
    ctx.stroke();
    bctx.stroke();
  }

  // Glossy damp coastal puddle/sheen patches reflecting sky & car lights
  for (let i = 0; i < 16; i++) {
    const px = 48 + rand() * (S - 96);
    const py = rand() * S;
    const rad = 26 + rand() * 54;
    const g = rctx.createRadialGradient(px, py, 3, px, py, rad);
    g.addColorStop(0, 'rgba(26, 26, 26, 0.88)');
    g.addColorStop(0.65, 'rgba(60, 60, 60, 0.38)');
    g.addColorStop(1, 'rgba(196, 196, 196, 0)');
    rctx.fillStyle = g;
    rctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }

  // Crisp gutter edge darkening + white fog lines
  ctx.fillStyle = 'rgba(10, 13, 18, 0.35)';
  ctx.fillRect(0, 0, 14, S);
  ctx.fillRect(S - 14, 0, 14, S);
  ctx.fillStyle = 'rgba(242, 246, 250, 0.86)';
  ctx.fillRect(18, 0, 7, S);
  ctx.fillRect(S - 25, 0, 7, S);

  // Crisp double-yellow Massachusetts center line
  ctx.fillStyle = 'rgba(246, 196, 56, 0.94)';
  ctx.fillRect(S / 2 - 10, 0, 6, S);
  ctx.fillRect(S / 2 + 4, 0, 6, S);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 12;

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, roughnessMap, bumpMap };
}

export function createSidewalkTexture(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = S;
  bc.height = S;
  const bctx = bc.getContext('2d')!;

  ctx.fillStyle = '#cac5ba';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#929292';
  bctx.fillRect(0, 0, S, S);

  const rand = seededRand(8812);
  // Subtle concrete panel tone variation & aggregate grain
  for (let y = 0; y < S; y += 64) {
    const shade = 194 + Math.floor(rand() * 14);
    ctx.fillStyle = `rgb(${shade},${shade - 3},${shade - 10})`;
    ctx.fillRect(0, y, S, 64);
  }
  for (let i = 0; i < 3200; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const v = 165 + Math.floor(rand() * 48);
    ctx.fillStyle = `rgba(${v},${v},${v - 4},0.32)`;
    ctx.fillRect(x, y, 2, 2);
    bctx.fillStyle = rand() > 0.5 ? '#a4a4a4' : '#7c7c7c';
    bctx.fillRect(x, y, 2, 2);
  }

  // Granite curb strip along outer edges + crisp expansion joints
  ctx.fillStyle = '#a8a49c';
  ctx.fillRect(0, 0, 18, S);
  ctx.fillRect(S - 18, 0, 18, S);
  bctx.fillStyle = '#c8c8c8';
  bctx.fillRect(0, 0, 18, S);
  bctx.fillRect(S - 18, 0, 18, S);

  ctx.strokeStyle = 'rgba(55,52,48,0.42)';
  ctx.lineWidth = 2;
  bctx.strokeStyle = '#383838';
  bctx.lineWidth = 2.5;
  for (let y = 0; y < S; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(S, y);
    ctx.stroke();
    bctx.beginPath();
    bctx.moveTo(0, y);
    bctx.lineTo(S, y);
    bctx.stroke();
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
}

/**
 * Tileable high-frequency surface micro-detail texture blended over the MassGIS aerial ground
 * in world space so lawns, beach sand, and concrete yards look crisp right next to the car.
 */
export function createGroundDetailTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#808080';
  ctx.fillRect(0, 0, S, S);

  const rand = seededRand(9927);
  // Multi-scale organic grain (grass blades, sand pebbles, gravel micro-variation)
  for (let i = 0; i < 9000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const v = 96 + Math.floor(rand() * 64);
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(x, y, rand() > 0.7 ? 3 : 2, rand() > 0.7 ? 2 : 1);
  }
  // Subtle organic patches
  for (let i = 0; i < 48; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 10 + rand() * 24;
    const bright = rand() > 0.5 ? 'rgba(170,170,170,0.16)' : 'rgba(84,84,84,0.16)';
    const g = ctx.createRadialGradient(x, y, 1, x, y, r);
    g.addColorStop(0, bright);
    g.addColorStop(1, 'rgba(128,128,128,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Crisp 512x512 tiled real New England grass texture (albedo + bumpMap) with thousands of layered
 * grass blades, natural sunlit/shaded turf patches, and zero blurry satellite artifacts.
 */
export function createRealGrassTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = S;
  bc.height = S;
  const bctx = bc.getContext('2d')!;

  // Rich fertile turf soil / deep grass base
  ctx.fillStyle = '#3b612c';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#5c5c5c';
  bctx.fillRect(0, 0, S, S);

  const rand = seededRand(7183);

  // Broad organic lawn variation (wrapping cleanly across tile edges!)
  for (let i = 0; i < 65; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 28 + rand() * 56;
    const shade = rand();
    const col =
      shade < 0.35
        ? 'rgba(42, 74, 30, 0.28)'
        : shade < 0.72
          ? 'rgba(84, 128, 52, 0.24)'
          : 'rgba(112, 146, 60, 0.16)';
    for (const ox of [-S, 0, S]) {
      for (const oy of [-S, 0, S]) {
        const cx = x + ox;
        const cy = y + oy;
        if (cx + r < 0 || cx - r > S || cy + r < 0 || cy - r > S) continue;
        const g = ctx.createRadialGradient(cx, cy, 2, cx, cy, r);
        g.addColorStop(0, col);
        g.addColorStop(1, 'rgba(60,96,42,0)');
        ctx.fillStyle = g;
        ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
      }
    }
  }

  // Thousands of crisp layered individual grass blades (tiling seamlessly!)
  const palette = ['#2d4f22', '#3c682b', '#4d7d36', '#5e9040', '#6fa048', '#80ad54', '#466f30'];
  for (let i = 0; i < 16000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const len = 4 + rand() * 9;
    const ang = -Math.PI * 0.5 + (rand() - 0.5) * 1.4;
    const dx = Math.cos(ang) * len;
    const dy = Math.sin(ang) * len;
    ctx.strokeStyle = palette[Math.floor(rand() * palette.length)];
    ctx.lineWidth = 1.0 + rand() * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + dx, y + dy);
    ctx.stroke();

    const bv = 110 + Math.floor(rand() * 125);
    bctx.strokeStyle = `rgb(${bv},${bv},${bv})`;
    bctx.lineWidth = 1.2;
    bctx.beginPath();
    bctx.moveTo(x, y);
    bctx.lineTo(x + dx, y + dy);
    bctx.stroke();
  }

  // Occasional subtle sunlit clover/dry-blade speckles for photoreal depth
  for (let i = 0; i < 600; i++) {
    const x = rand() * S;
    const y = rand() * S;
    ctx.fillStyle = rand() > 0.35 ? 'rgba(154,178,86,0.42)' : 'rgba(225,222,190,0.22)';
    ctx.fillRect(x, y, 2, 2);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.anisotropy = 4;

  return { map, bumpMap };
}

/**
 * Crisp 512x512 tiled Revere Beach coastal sand texture (albedo + bumpMap) with gentle wind ripples & quartz grain.
 */
export function createRealSandTextures(): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = S;
  bc.height = S;
  const bctx = bc.getContext('2d')!;

  ctx.fillStyle = '#ddd0b3';
  ctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);

  const rand = seededRand(5321);

  // Subtle periodic wind-blown sand ripples (tiles cleanly!)
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x += 4) {
      const wave =
        Math.sin((y / S) * Math.PI * 16 + Math.sin((x / S) * Math.PI * 4) * 1.4) * 0.5 + 0.5;
      if (wave > 0.52) {
        ctx.fillStyle = `rgba(252,244,225,${((wave - 0.5) * 0.22).toFixed(3)})`;
        ctx.fillRect(x, y, 4, 1);
      } else {
        ctx.fillStyle = `rgba(148,130,98,${((0.52 - wave) * 0.24).toFixed(3)})`;
        ctx.fillRect(x, y, 4, 1);
      }
      const bv = Math.round(100 + wave * 68);
      bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bctx.fillRect(x, y, 4, 1);
    }
  }

  // Fine sand, shell & quartz grain
  for (let i = 0; i < 14000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const t = rand();
    ctx.fillStyle =
      t < 0.35
        ? 'rgba(165,146,115,0.45)'
        : t < 0.78
          ? 'rgba(244,234,210,0.45)'
          : 'rgba(122,110,92,0.36)';
    ctx.fillRect(x, y, 2, 2);
  }

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, bumpMap };
}

/**
 * Clean tiled weathered urban concrete / paved courtyard texture for non-grass paved lots in Hybrid mode.
 */
export function createUrbanGroundTexture(): THREE.CanvasTexture {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#8b8e90';
  ctx.fillRect(0, 0, S, S);

  const rand = seededRand(6194);
  for (let i = 0; i < 40; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const r = 24 + rand() * 48;
    const col = rand() > 0.5 ? 'rgba(155,158,160,0.16)' : 'rgba(98,101,106,0.16)';
    const g = ctx.createRadialGradient(x, y, 2, x, y, r);
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(139,142,144,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  for (let i = 0; i < 12000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const v = 112 + Math.floor(rand() * 52);
    ctx.fillStyle = `rgb(${v},${v},${v + 2})`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Realistic Revere residential side-street asphalt (weathered gray-charcoal aggregate, curb gutters,
 * tar cracks & subtle curb parking edge — NO loud highway double-yellow lines down quiet side streets!).
 */
export function createResidentialAsphaltTexture(): {
  map: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const S = 512;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;

  const rc = document.createElement('canvas');
  rc.width = S;
  rc.height = S;
  const rctx = rc.getContext('2d')!;

  const bc = document.createElement('canvas');
  bc.width = S;
  bc.height = S;
  const bctx = bc.getContext('2d')!;

  ctx.fillStyle = '#383d44';
  ctx.fillRect(0, 0, S, S);
  rctx.fillStyle = '#cbcbcb';
  rctx.fillRect(0, 0, S, S);
  bctx.fillStyle = '#808080';
  bctx.fillRect(0, 0, S, S);

  const rand = seededRand(4819);

  // Subtle center travel-track wear
  const track = ctx.createLinearGradient(S * 0.24, 0, S * 0.76, 0);
  track.addColorStop(0, 'rgba(0,0,0,0)');
  track.addColorStop(0.3, 'rgba(18,20,24,0.18)');
  track.addColorStop(0.5, 'rgba(0,0,0,0.04)');
  track.addColorStop(0.7, 'rgba(18,20,24,0.18)');
  track.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = track;
  ctx.fillRect(0, 0, S, S);

  // Stone aggregate grain
  for (let i = 0; i < 14000; i++) {
    const x = rand() * S;
    const y = rand() * S;
    const v = 44 + Math.floor(rand() * 38);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
    const bv = 92 + Math.floor(rand() * 86);
    bctx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bctx.fillRect(x, y, 2, 2);
  }

  // Realistic New England tar-sealed cracks
  ctx.strokeStyle = 'rgba(16, 18, 22, 0.48)';
  ctx.lineWidth = 1.5;
  bctx.strokeStyle = '#3d3d3d';
  bctx.lineWidth = 1.6;
  for (let i = 0; i < 5; i++) {
    let cx = 50 + rand() * (S - 100);
    let cy = rand() * S;
    ctx.beginPath();
    bctx.beginPath();
    ctx.moveTo(cx, cy);
    bctx.moveTo(cx, cy);
    for (let s = 0; s < 7; s++) {
      cx += (rand() - 0.5) * 32;
      cy += 12 + rand() * 24;
      ctx.lineTo(cx, cy);
      bctx.lineTo(cx, cy);
    }
    ctx.stroke();
    bctx.stroke();
  }

  // Granite-curb gutter edge shading along both sides
  const lg = ctx.createLinearGradient(0, 0, 26, 0);
  lg.addColorStop(0, 'rgba(14,16,20,0.45)');
  lg.addColorStop(1, 'rgba(14,16,20,0)');
  ctx.fillStyle = lg;
  ctx.fillRect(0, 0, 26, S);
  const rg = ctx.createLinearGradient(S - 26, 0, S, 0);
  rg.addColorStop(0, 'rgba(14,16,20,0)');
  rg.addColorStop(1, 'rgba(14,16,20,0.45)');
  ctx.fillStyle = rg;
  ctx.fillRect(S - 26, 0, 26, S);

  // Subtle concrete/granite curb lip strip at outer edges
  ctx.fillStyle = '#a29e96';
  ctx.fillRect(0, 0, 7, S);
  ctx.fillRect(S - 7, 0, 7, S);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 12;

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  const bumpMap = new THREE.CanvasTexture(bc);
  bumpMap.wrapS = THREE.ClampToEdgeWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;

  return { map, roughnessMap, bumpMap };
}

/**
 * Detailed 256x256 RGBA alpha-cutout deciduous leaf-cluster spray texture (individual serrated leaves,
 * sunlit outer tips, deep shaded inner foliage & fine woody twigs) for realistic non-blocky trees!
 */
export function createTreeFoliageTexture(): THREE.CanvasTexture {
  const S = 256;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, S, S);

  const rand = seededRand(3347);

  // Delicate dark branching twigs radiating from center-bottom
  ctx.strokeStyle = '#3f2e1f';
  ctx.lineCap = 'round';
  const branches: [number, number, number, number, number][] = [
    [128, 224, 128, 62, 5.0],
    [128, 178, 66, 114, 3.6],
    [128, 174, 192, 112, 3.6],
    [128, 134, 54, 72, 2.8],
    [128, 130, 202, 74, 2.8],
    [128, 96, 86, 44, 2.2],
    [128, 94, 170, 44, 2.2],
    [94, 144, 48, 152, 2.2],
    [164, 144, 210, 150, 2.2],
  ];
  for (const [x0, y0, x1, y1, w] of branches) {
    ctx.lineWidth = w;
    ctx.beginPath();
    ctx.moveTo(x0, y0);
    ctx.quadraticCurveTo((x0 + x1) * 0.5 + (rand() - 0.5) * 14, (y0 + y1) * 0.5, x1, y1);
    ctx.stroke();
  }

  const drawLeaf = (cx: number, cy: number, ang: number, len: number, wid: number, fill: string, vein: string) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(ang);
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.bezierCurveTo(len * 0.25, -wid, len * 0.72, -wid * 0.9, len, 0);
    ctx.bezierCurveTo(len * 0.72, wid * 0.9, len * 0.25, wid, 0, 0);
    ctx.closePath();
    ctx.fill();
    // Subtle center vein highlight
    ctx.strokeStyle = vein;
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    ctx.moveTo(len * 0.08, 0);
    ctx.lineTo(len * 0.84, 0);
    ctx.stroke();
    ctx.restore();
  };

  // Three depth layers: dark core leaves -> mid foliage -> bright sunlit outer crown leaves
  const layers: { count: number; rMin: number; rMax: number; colors: string[]; vein: string; len: [number, number] }[] = [
    {
      count: 42,
      rMin: 6,
      rMax: 68,
      colors: ['#2b4722', '#335327', '#3b5e2c'],
      vein: 'rgba(130,175,90,0.18)',
      len: [22, 34],
    },
    {
      count: 68,
      rMin: 18,
      rMax: 92,
      colors: ['#456f32', '#52803a', '#5d8e41', '#4b7735'],
      vein: 'rgba(180,218,120,0.24)',
      len: [20, 32],
    },
    {
      count: 58,
      rMin: 36,
      rMax: 106,
      colors: ['#6b9e49', '#7db054', '#8cc05f', '#649544'],
      vein: 'rgba(220,242,160,0.28)',
      len: [16, 26],
    },
  ];

  for (const layer of layers) {
    for (let i = 0; i < layer.count; i++) {
      const a = rand() * Math.PI * 2;
      const r = layer.rMin + Math.pow(rand(), 0.75) * (layer.rMax - layer.rMin);
      const lx = 128 + Math.cos(a) * r * 0.96;
      const ly = 122 + Math.sin(a) * r * 0.92;
      if (lx < 16 || lx > S - 16 || ly < 16 || ly > S - 20) continue;
      const leafLen = layer.len[0] + rand() * (layer.len[1] - layer.len[0]);
      const leafWid = leafLen * (0.36 + rand() * 0.14);
      const col = layer.colors[Math.floor(rand() * layer.colors.length)];
      drawLeaf(lx, ly, a + (rand() - 0.5) * 1.1, leafLen, leafWid, col, layer.vein);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Rough textured New England oak/maple tree bark.
 */
export function createTreeBarkTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#524033';
  ctx.fillRect(0, 0, S, S);
  const rand = seededRand(2911);
  for (let x = 0; x < S; x += 3) {
    const shade = 52 + Math.floor(rand() * 38);
    ctx.fillStyle = `rgb(${shade + 18},${shade + 6},${shade - 4})`;
    ctx.fillRect(x, 0, 3, S);
  }
  for (let i = 0; i < 160; i++) {
    const x = rand() * S;
    const y = rand() * S;
    ctx.fillStyle = rand() > 0.45 ? 'rgba(26,18,12,0.55)' : 'rgba(130,115,96,0.32)';
    ctx.fillRect(x, y, 2, 14 + rand() * 24);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Soft radial light/shadow glow sprite texture (used for warm streetlamp ground pools & car AO shadow)
 */
export function createRadialGradientTexture(
  innerRgba: string,
  midRgba: string,
  outerRgba: string
): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
  g.addColorStop(0, innerRgba);
  g.addColorStop(0.48, midRgba);
  g.addColorStop(1, outerRgba);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Next-Gen GTA-Style Animated GLSL Coastal Ocean Shader:
 * Rolling multi-octave waves, Fresnel sunset reflection, sun-glint sparkles & animated beach foam!
 */
export function createOceanShaderMaterial(): {
  material: THREE.ShaderMaterial;
  uniforms: {
    uTime: { value: number };
    uDeepColor: { value: THREE.Color };
    uShallowColor: { value: THREE.Color };
    uSkyColor: { value: THREE.Color };
    uSunColor: { value: THREE.Color };
    uSunDir: { value: THREE.Vector3 };
    uShoreX: { value: number };
  };
} {
  const uniforms = {
    uTime: { value: 0 },
    uDeepColor: { value: new THREE.Color(0x0b354b) },
    uShallowColor: { value: new THREE.Color(0x1f7a8c) },
    uSkyColor: { value: new THREE.Color(0xf4a57c) },
    uSunColor: { value: new THREE.Color(0xffe1a8) },
    uSunDir: { value: new THREE.Vector3(0.75, 0.25, -0.45).normalize() },
    uShoreX: { value: 940.0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    transparent: true,
    vertexShader: `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform vec3 uDeepColor;
      uniform vec3 uShallowColor;
      uniform vec3 uSkyColor;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      uniform float uShoreX;
      varying vec3 vWorldPos;

      float wave(vec2 p, float t) {
        float w = sin(p.x * 0.14 + t * 1.4 + sin(p.y * 0.08) * 1.2) * 0.5;
        w += sin(p.y * 0.11 - t * 1.1 + p.x * 0.06) * 0.35;
        w += sin((p.x - p.y) * 0.27 + t * 2.2) * 0.2;
        return w;
      }

      void main() {
        vec2 p = vWorldPos.xz;
        float e = 0.6;
        float h0 = wave(p, uTime);
        float hx = wave(p + vec2(e, 0.0), uTime);
        float hz = wave(p + vec2(0.0, e), uTime);
        vec3 N = normalize(vec3((h0 - hx) * 0.22, 1.0, (h0 - hz) * 0.22));
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 L = normalize(uSunDir);

        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.6);
        float shoreDist = max(0.0, vWorldPos.x - uShoreX);
        float shallowMix = exp(-shoreDist * 0.012);

        vec3 waterCol = mix(uDeepColor, uShallowColor, shallowMix);
        vec3 col = mix(waterCol, uSkyColor, clamp(fresnel * 0.85, 0.0, 0.88));

        // Crisp sparkling sun glints across waves
        vec3 H = normalize(L + V);
        float spec = pow(max(dot(N, H), 0.0), 110.0);
        float broadSpec = pow(max(dot(N, H), 0.0), 18.0) * 0.28;
        col += uSunColor * (spec * 1.85 + broadSpec);

        // Rolling white Atlantic surf foam near Revere Beach
        float foamWave = sin(shoreDist * 0.35 - uTime * 2.4 + sin(p.y * 0.04) * 3.0);
        float foam = smoothstep(0.65, 0.95, foamWave) * smoothstep(55.0, 4.0, shoreDist);
        col = mix(col, vec3(0.95, 0.96, 0.98), foam * 0.72);

        // Soft shoreline feathering
        float alpha = smoothstep(0.0, 14.0, shoreDist) * 0.92;
        gl_FragColor = vec4(col, max(alpha, 0.86));
      }
    `,
  });

  return { material, uniforms };
}

/**
 * Cinematic GTA 6-Style Sky Dome with Volumetric Drifting Sunset Clouds, Mie Sun Glow & Night Stars!
 */
export function createSkyDome(): {
  mesh: THREE.Mesh;
  uniforms: {
    uTime: { value: number };
    topColor: { value: THREE.Color };
    midColor: { value: THREE.Color };
    horizonColor: { value: THREE.Color };
    cloudColor: { value: THREE.Color };
    sunDir: { value: THREE.Vector3 };
    sunColor: { value: THREE.Color };
    uNightFactor: { value: number };
  };
} {
  const uniforms = {
    uTime: { value: 0 },
    topColor: { value: new THREE.Color(0x1e355e) },
    midColor: { value: new THREE.Color(0xc26c76) },
    horizonColor: { value: new THREE.Color(0xffb570) },
    cloudColor: { value: new THREE.Color(0xffd2a1) },
    sunDir: { value: new THREE.Vector3(0.75, 0.22, -0.45).normalize() },
    sunColor: { value: new THREE.Color(0xffe1a8) },
    uNightFactor: { value: 0.0 },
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
      uniform vec3 cloudColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      uniform float uNightFactor;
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
        for (int i = 0; i < 4; i++) {
          v += a * noise(p);
          p *= 2.05;
          a *= 0.5;
        }
        return v;
      }

      void main() {
        vec3 dir = normalize(vWorldDir);
        float h = clamp(dir.y, 0.0, 1.0);

        // Rich multi-band coastal atmosphere gradient
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.26, h));
        col = mix(col, topColor, smoothstep(0.20, 0.78, h));

        // Mie forward sun scatter + glowing solar disc
        float sunAmt = max(dot(dir, normalize(sunDir)), 0.0);
        col += sunColor * pow(sunAmt, 8.0) * 0.42;
        col += sunColor * pow(sunAmt, 42.0) * 0.55;
        col += sunColor * smoothstep(0.9965, 0.999, sunAmt) * 1.45;

        // Layered sunlit coastal cumulus clouds
        if (dir.y > 0.02) {
          vec2 uv = dir.xz / (dir.y + 0.16) * 1.35 + vec2(uTime * 0.012, uTime * 0.005);
          float c = fbm(uv);
          float cloudMask = smoothstep(0.48, 0.78, c) * smoothstep(0.02, 0.18, dir.y) * smoothstep(0.95, 0.35, dir.y);
          vec3 litCloud = mix(cloudColor * 0.62, cloudColor * 1.18 + sunColor * pow(sunAmt, 4.0) * 0.45, smoothstep(0.45, 0.82, c));
          col = mix(col, litCloud, cloudMask * (0.72 - uNightFactor * 0.45));
        }

        // Crisp twinkling stars at Night Drive
        if (uNightFactor > 0.2 && dir.y > 0.08) {
          vec2 sUv = floor(dir.xz / (dir.y + 0.2) * 140.0);
          float star = step(0.996, hash(sUv));
          col += vec3(0.85, 0.92, 1.0) * star * uNightFactor * smoothstep(0.08, 0.35, dir.y);
        }

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(2400, 28, 18), mat);
  return { mesh, uniforms };
}

/**
 * Transparent RGBA galvanized chain-link diamond wire mesh with steel top/bottom rails & vertical post seam.
 */
export function createChainLinkFenceTexture(): THREE.CanvasTexture {
  const S = 128;
  const c = document.createElement('canvas');
  c.width = S;
  c.height = S;
  const ctx = c.getContext('2d')!;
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
  const ctx = c.getContext('2d')!;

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
  const ctx = c.getContext('2d')!;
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
  const ctx = c.getContext('2d')!;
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
  const ctx = c.getContext('2d')!;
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

export const ADDRESS_DIGIT_CHARS = '0123456789-ABCD ';

/**
 * Classic New England dark cast-aluminum & antique-brass bordered house number plaque backing.
 */
export function createAddressPlaqueBackTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 64;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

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
 * 16-slot transparent RGBA house numeral atlas ("0123456789-ABCD ") for crisp, batched
 * street-facing house address numbers across all 10,800+ Revere homes in a single draw call.
 */
export function createAddressDigitAtlasTexture(): THREE.CanvasTexture {
  const slotW = 32;
  const slotH = 64;
  const count = ADDRESS_DIGIT_CHARS.length;
  const c = document.createElement('canvas');
  c.width = slotW * count;
  c.height = slotH;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '700 44px Georgia, "Times New Roman", serif';

  for (let i = 0; i < count; i++) {
    const ch = ADDRESS_DIGIT_CHARS[i];
    if (ch === ' ') continue;
    const cx = i * slotW + slotW * 0.5;
    const cy = slotH * 0.53;
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillText(ch, cx + 1.5, cy + 2);
    ctx.fillStyle = '#f8efd4';
    ctx.fillText(ch, cx, cy);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}


