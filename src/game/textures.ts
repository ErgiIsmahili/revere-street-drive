import * as THREE from 'three';

export interface FacadeTextures {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
}

type FacadeLayout =
  | 'curtain'
  | 'storefront'
  | 'brickApt'
  | 'colonial'
  | 'cape'
  | 'vinylMulti'
  | 'ranch'
  | 'garage';

interface StyleSpec {
  baseColor: string;
  accentColor: string;
  trimColor: string;
  doorColor: string;
  shutterColor?: string;
  litChance: number;
  siding: 'curtain' | 'brick' | 'shingle' | 'clapboard';
  layout: FacadeLayout;
  tintMask?: boolean;
}

/** Neutral clapboard & shingle/vinyl styles recolored per-house from Mapillary street photos. */
export const PHOTO_TINT_STYLE = 8;
export const PHOTO_TINT_STYLE_ALT = 9;
/** Linear-space value of the neutral siding gray (#c8c8c8) used to normalize the tint. */
export const PHOTO_TINT_BASE_LINEAR = 0.5776;

export const FACADE_STYLE_COUNT = 10;

const STYLE_SPECS: StyleSpec[] = [
  // 0: Beachfront modern coastal tower (Revere Beach Blvd / Wonderland)
  {
    baseColor: '#d5dde4',
    accentColor: '#aebbc7',
    trimColor: '#f1f5f8',
    doorColor: '#253340',
    litChance: 0.44,
    siding: 'curtain',
    layout: 'curtain',
  },
  // 1: Broadway / Shirley Ave brick commercial storefront
  {
    baseColor: '#964c3d',
    accentColor: '#7b3c30',
    trimColor: '#dfd6c5',
    doorColor: '#1f2429',
    litChance: 0.48,
    siding: 'brick',
    layout: 'storefront',
  },
  // 2: Classic Revere red/tan brick apartment building
  {
    baseColor: '#a4654b',
    accentColor: '#89513b',
    trimColor: '#e5dccb',
    doorColor: '#2a1d17',
    litChance: 0.36,
    siding: 'brick',
    layout: 'brickApt',
  },
  // 3: New England Colonial clapboard (coastal slate blue + white trim + crimson door)
  {
    baseColor: '#6d8295',
    accentColor: '#5a6f82',
    trimColor: '#f6f7f5',
    doorColor: '#7c2424',
    shutterColor: '#1f2e3d',
    litChance: 0.32,
    siding: 'clapboard',
    layout: 'colonial',
  },
  // 4: Point of Pines / Cape Cod weathered cedar shingle cottage (natural gray-brown shakes)
  {
    baseColor: '#9b9183',
    accentColor: '#81786b',
    trimColor: '#f5f3ec',
    doorColor: '#1f4959',
    litChance: 0.3,
    siding: 'shingle',
    layout: 'cape',
  },
  // 5: Revere vinyl siding 2-family / triple-decker (warm cream/sandstone, clean modern trim, no shutters)
  {
    baseColor: '#ded6c4',
    accentColor: '#c8bea8',
    trimColor: '#fbfaf6',
    doorColor: '#263848',
    litChance: 0.34,
    siding: 'clapboard',
    layout: 'vinylMulti',
  },
  // 6: West / North Revere post-war Ranch / Split-level (sage siding + brick skirt + garage door)
  {
    baseColor: '#8e9d91',
    accentColor: '#77877a',
    trimColor: '#f4f5f0',
    doorColor: '#5a2e22',
    shutterColor: '#2a3630',
    litChance: 0.28,
    siding: 'clapboard',
    layout: 'ranch',
  },
  // 7: Detached garage / beach shed (white/gray clapboard + overhead carriage garage door)
  {
    baseColor: '#d2cec4',
    accentColor: '#bbb6aa',
    trimColor: '#f5f4ef',
    doorColor: '#eceae4',
    litChance: 0.08,
    siding: 'clapboard',
    layout: 'garage',
  },
  // 8: PHOTO_TINT_STYLE — Mapillary photo-tinted clapboard Colonial / 2-family (with subtle shutters)
  {
    baseColor: '#c8c8c8',
    accentColor: '#b7b7b7',
    trimColor: '#fbfaf6',
    doorColor: '#3a2720',
    shutterColor: '#2a313a',
    litChance: 0.32,
    siding: 'clapboard',
    layout: 'colonial',
    tintMask: true,
  },
  // 9: PHOTO_TINT_STYLE_ALT — Mapillary photo-tinted shingle / vinyl cottage & multi-family (no shutters)
  {
    baseColor: '#c8c8c8',
    accentColor: '#b5b5b5',
    trimColor: '#f8f7f2',
    doorColor: '#1f364a',
    litChance: 0.3,
    siding: 'shingle',
    layout: 'vinylMulti',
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
  mullions = true
): void {
  if (shutterColor) {
    const sw = Math.max(7, Math.round(w * 0.28));
    ctx.fillStyle = shutterColor;
    ctx.fillRect(x - sw - 3, y, sw, h);
    ctx.fillRect(x + w + 3, y, sw, h);
    ctx.fillStyle = 'rgba(255,255,255,0.08)';
    for (let ly = y + 4; ly < y + h - 3; ly += 6) {
      ctx.fillRect(x - sw - 2, ly, sw - 2, 1.5);
      ctx.fillRect(x + w + 4, ly, sw - 2, 1.5);
    }
  }

  // Subtle drop shadow + crisp white casing & sill
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(x - 3, y - 3, w + 6, h + 8);
  ctx.fillStyle = trimColor;
  ctx.fillRect(x - 4, y - 5, w + 8, 5);
  ctx.fillRect(x - 5, y + h, w + 10, 6);
  ctx.fillRect(x - 3, y, 3, h);
  ctx.fillRect(x + w, y, 3, h);

  // Glossy glass roughness
  rctx.fillStyle = '#181818';
  rctx.fillRect(x, y, w, h);

  const grad = ctx.createLinearGradient(x, y, x + w * 0.4, y + h);
  if (isLit) {
    grad.addColorStop(0, '#8d7d60');
    grad.addColorStop(1, '#3e372b');
  } else {
    grad.addColorStop(0, '#3a5163');
    grad.addColorStop(1, '#151f28');
  }
  ctx.fillStyle = grad;
  ctx.fillRect(x, y, w, h);

  // Occasional pulled interior shade/blinds
  if (rand() < 0.45) {
    ctx.fillStyle = 'rgba(242,238,228,0.28)';
    ctx.fillRect(x + 1, y + 1, w - 2, h * (0.25 + rand() * 0.25));
  }

  // Diagonal sky reflection
  ctx.fillStyle = 'rgba(215, 236, 250, 0.14)';
  ctx.beginPath();
  ctx.moveTo(x, y + h * 0.45);
  ctx.lineTo(x + w * 0.65, y);
  ctx.lineTo(x + w * 0.88, y);
  ctx.lineTo(x, y + h * 0.7);
  ctx.closePath();
  ctx.fill();

  // Double-hung sash bar & muntins
  ctx.fillStyle = trimColor;
  ctx.fillRect(x, y + Math.round(h * 0.48), w, 2.5);
  if (mullions && w >= 24) {
    ctx.fillRect(x + Math.round(w * 0.5) - 1, y, 1.5, h);
  }

  if (isLit) {
    ectx.fillStyle = rand() > 0.35 ? '#ffd68c' : '#ffedc2';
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
  doorColor: string
): void {
  // White door casing & header pediment
  ctx.fillStyle = 'rgba(0,0,0,0.24)';
  ctx.fillRect(x - 5, y - 7, w + 10, h + 7);
  ctx.fillStyle = trimColor;
  ctx.fillRect(x - 6, y - 8, w + 12, 8);
  ctx.fillRect(x - 5, y, 5, h);
  ctx.fillRect(x + w, y, 5, h);

  // Solid painted New England door
  ctx.fillStyle = doorColor;
  ctx.fillRect(x, y, w, h);

  // Raised panels
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x + 5, y + h * 0.42, w - 10, h * 0.22);
  ctx.strokeRect(x + 5, y + h * 0.69, w - 10, h * 0.23);

  // Small upper door glass lite
  ctx.fillStyle = '#243542';
  ctx.fillRect(x + 6, y + 7, w - 12, h * 0.26);
  rctx.fillStyle = '#1b1b1b';
  rctx.fillRect(x + 6, y + 7, w - 12, h * 0.26);
  ectx.fillStyle = '#ffdca0';
  ectx.fillRect(x + 7, y + 8, w - 14, h * 0.24);

  // Brass doorknob + warm porch sconce beside door
  ctx.fillStyle = '#d4af37';
  ctx.fillRect(x + w - 7, y + h * 0.54, 3, 5);
  ctx.fillStyle = '#fff0c4';
  ctx.fillRect(x + w + 8, y + 12, 5, 8);
  ectx.fillStyle = '#ffd580';
  ectx.fillRect(x + w + 8, y + 12, 5, 8);
}

function drawGarageDoor(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  trimColor: string
): void {
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(x - 4, y - 4, w + 8, h + 4);
  ctx.fillStyle = trimColor;
  ctx.fillRect(x - 4, y - 5, w + 8, 5);
  ctx.fillRect(x - 4, y, 4, h);
  ctx.fillRect(x + w, y, 4, h);

  // White sectional overhead door panels
  ctx.fillStyle = '#ebe9e3';
  ctx.fillRect(x, y, w, h);
  const rows = 4;
  const rowH = h / rows;
  ctx.strokeStyle = 'rgba(0,0,0,0.2)';
  ctx.lineWidth = 1.5;
  for (let r = 0; r < rows; r++) {
    const ry = y + r * rowH;
    ctx.beginPath();
    ctx.moveTo(x, ry);
    ctx.lineTo(x + w, ry);
    ctx.stroke();
    // Recessed carriage panels (top row gets small frosted garage glass panes)
    const cols = 4;
    const cw = (w - 14) / cols;
    for (let c = 0; c < cols; c++) {
      const px = x + 7 + c * cw + 2;
      const pw = cw - 4;
      if (r === 0) {
        ctx.fillStyle = '#2a3a48';
        ctx.fillRect(px, ry + 5, pw, rowH - 10);
      } else {
        ctx.strokeStyle = 'rgba(0,0,0,0.14)';
        ctx.strokeRect(px, ry + 4, pw, rowH - 8);
      }
    }
  }
}

/**
 * Generates PBR albedo + emissive + roughness maps.
 * Residential layouts use a 2-half horizontal atlas:
 *   U in [0.0..0.5] = street-facing front wall (entry door / garage door + realistic spaced windows)
 *   U in [0.5..1.0] = side & rear wall (mostly solid clapboard/shingle siding + 1-2 sparse windows)
 *   Top-right strip = clean siding for roof gable triangles (zero sliced windows!).
 */
export function createBuildingFacadeTextures(styleIndex: number): FacadeTextures {
  const spec = STYLE_SPECS[styleIndex % STYLE_SPECS.length];
  const rand = seededRand(styleIndex * 9187 + 2026);

  const size = 512;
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
  rctx.fillStyle = spec.siding === 'curtain' ? '#a8a8a8' : '#e4e4e4';
  rctx.fillRect(0, 0, size, size);

  // 1. Base siding texture across full canvas
  if (spec.siding === 'clapboard') {
    for (let y = 0; y < size; y += 7) {
      ctx.fillStyle = y % 14 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
      ctx.fillRect(0, y, size, 2);
      ctx.strokeStyle = spec.accentColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(size, y + 0.5);
      ctx.stroke();
    }
  } else if (spec.siding === 'brick') {
    const bh = 10;
    const bw = 24;
    ctx.fillStyle = '#c8bfb2'; // subtle mortar lines
    ctx.fillRect(0, 0, size, size);
    for (let row = 0; row < size / bh; row++) {
      const offset = (row % 2) * (bw / 2);
      for (let col = -1; col < size / bw + 1; col++) {
        const tone = rand();
        ctx.fillStyle =
          tone < 0.38 ? spec.baseColor : tone < 0.76 ? spec.accentColor : '#ad5e49';
        ctx.fillRect(col * bw + offset + 1, row * bh + 1, bw - 2, bh - 2);
      }
    }
  } else if (spec.siding === 'shingle') {
    ctx.strokeStyle = spec.accentColor;
    ctx.lineWidth = 1.2;
    for (let y = 0; y < size; y += 12) {
      ctx.fillStyle = y % 24 === 0 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)';
      ctx.fillRect(0, y, size, 3);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      for (let x = ((y / 12) % 2) * 9; x < size; x += 18) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 12);
        ctx.stroke();
      }
    }
  } else if (spec.siding === 'curtain') {
    const rows = 7;
    const rowH = size / rows;
    for (let r = 0; r < rows; r++) {
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(0, r * rowH, size, 9);
      ctx.fillStyle = 'rgba(20,30,42,0.22)';
      ctx.fillRect(0, r * rowH + 9, size, 6);
    }
  }

  // 2. Architectural layouts
  const foundationH = 30;
  const drawFoundation = (x0: number, w: number, brickSkirt = false) => {
    ctx.fillStyle = brickSkirt ? '#7d4436' : '#64686f';
    ctx.fillRect(x0, size - foundationH, w, foundationH);
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(x0, size - foundationH - 3, w, 3);
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.lineWidth = 1;
    for (let x = x0; x < x0 + w; x += 26) {
      ctx.strokeRect(x, size - foundationH, 26, 15);
      ctx.strokeRect(x + 13, size - foundationH + 15, 26, 15);
    }
  };

  if (spec.layout === 'curtain' || spec.layout === 'storefront' || spec.layout === 'brickApt') {
    const hasStorefront = spec.layout === 'curtain' || spec.layout === 'storefront';
    const storefrontH = hasStorefront ? Math.floor(size * 0.27) : 0;
    const upperBottom = size - storefrontH - (hasStorefront ? 0 : foundationH);
    const cols = spec.layout === 'curtain' ? 5 : 4;
    const rows = spec.layout === 'curtain' ? 6 : spec.layout === 'brickApt' ? 4 : 3;
    const cellW = size / cols;
    const cellH = upperBottom / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        // Commercial/brick apartments have realistic masonry piers between windows (much less glass spam)
        const padX = spec.layout === 'curtain' ? cellW * 0.1 : cellW * 0.31;
        const padY = spec.layout === 'curtain' ? cellH * 0.2 : cellH * 0.24;
        const wx = c * cellW + padX;
        const wy = r * cellH + padY;
        const ww = cellW - padX * 2;
        const wh = cellH - padY * 1.95;
        drawHouseWindow(
          ctx,
          ectx,
          rctx,
          wx,
          wy,
          ww,
          wh,
          spec.trimColor,
          undefined,
          rand() < spec.litChance,
          rand,
          spec.layout !== 'curtain'
        );
      }
    }

    if (hasStorefront) {
      const sfY = size - storefrontH;
      ctx.fillStyle = '#c8bfb0';
      ctx.fillRect(0, sfY - 8, size, 11);
      ctx.fillStyle = spec.layout === 'curtain' ? '#2b333d' : '#26201e';
      ctx.fillRect(0, sfY + 5, size, storefrontH - 5);
      const bays = 3;
      const bayW = size / bays;
      for (let b = 0; b < bays; b++) {
        const bx = b * bayW + 12;
        const bw = bayW - 24;
        const winY = sfY + 18;
        const winH = storefrontH - 36;
        rctx.fillStyle = '#141414';
        rctx.fillRect(bx, winY, bw, winH);
        const shopGrad = ctx.createLinearGradient(bx, winY, bx, winY + winH);
        shopGrad.addColorStop(0, '#f3ca82');
        shopGrad.addColorStop(0.55, '#9d7244');
        shopGrad.addColorStop(1, '#332419');
        ctx.fillStyle = shopGrad;
        ctx.fillRect(bx, winY, bw, winH);
        ectx.fillStyle = '#ffd587';
        ectx.fillRect(bx + 3, winY + 3, bw - 6, winH - 6);
        if (b === 1) {
          const dw = bw * 0.34;
          const dx = bx + (bw - dw) * 0.5;
          ctx.fillStyle = '#1b1d20';
          ctx.fillRect(dx, winY + 14, dw, storefrontH - 32);
        }
      }
    } else {
      drawFoundation(0, size, false);
    }
  } else {
    // RESIDENTIAL 2-HALF ATLAS:
    // Left half [0..256] = Street-facing FRONT wall (authentic door + sparse spaced windows)
    // Right half [256..512] = SIDE/REAR wall (85%+ solid siding, only 1-2 small spaced windows)
    // White cornerboards framing both halves
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(0, 0, 7, size);
    ctx.fillRect(249, 0, 14, size);
    ctx.fillRect(size - 7, 0, 7, size);
    // White eave frieze band at top
    ctx.fillRect(0, 0, size, 9);

    drawFoundation(0, size, spec.layout === 'ranch');

    if (spec.layout === 'colonial') {
      // FRONT [0..256]: Classic New England 2-story Colonial (life-size 2-story proportions)
      const w2 = 34;
      const h2 = 104;
      for (const cx of [50, 128, 206]) {
        drawHouseWindow(ctx, ectx, rctx, cx - w2 / 2, 70, w2, h2, spec.trimColor, spec.shutterColor, rand() < spec.litChance, rand);
      }
      // First floor: full-height front door centered + 2 flanking windows
      drawEntryDoor(ctx, ectx, rctx, 106, size - foundationH - 186, 44, 182, spec.trimColor, spec.doorColor);
      for (const cx of [50, 206]) {
        drawHouseWindow(ctx, ectx, rctx, cx - w2 / 2, size - foundationH - 182, w2, 108, spec.trimColor, spec.shutterColor, rand() < spec.litChance, rand);
      }
      // SIDE [256..512]: Mostly solid siding with just 2 modest spaced windows
      drawHouseWindow(ctx, ectx, rctx, 314, 86, 28, 86, spec.trimColor, undefined, rand() < spec.litChance * 0.6, rand);
      drawHouseWindow(ctx, ectx, rctx, 422, size - foundationH - 172, 28, 88, spec.trimColor, undefined, rand() < spec.litChance * 0.6, rand);
    } else if (spec.layout === 'cape') {
      // FRONT [0..256]: Point of Pines / Revere Beach Cape Cod cottage (1.5-story human scale!)
      drawEntryDoor(ctx, ectx, rctx, 104, size - foundationH - 252, 48, 248, spec.trimColor, spec.doorColor);
      for (const cx of [46, 210]) {
        drawHouseWindow(ctx, ectx, rctx, cx - 20, size - foundationH - 246, 40, 146, spec.trimColor, undefined, rand() < spec.litChance, rand);
      }
      // Upper eaves strip: clean weathered shingle siding
      // SIDE [256..512]: Almost pure weathered cedar shingles + 1 cozy window
      drawHouseWindow(ctx, ectx, rctx, 366, size - foundationH - 230, 34, 122, spec.trimColor, undefined, rand() < 0.25, rand);
    } else if (spec.layout === 'vinylMulti') {
      // FRONT [0..256]: Classic Revere 2-family / triple-decker (3 clean stories, generous siding between bays)
      const floorsY = [46, 192, 340];
      for (let f = 0; f < 3; f++) {
        const fy = floorsY[f];
        if (f === 2) {
          drawEntryDoor(ctx, ectx, rctx, 42, size - foundationH - 134, 38, 130, spec.trimColor, spec.doorColor);
        } else {
          drawHouseWindow(ctx, ectx, rctx, 46, fy, 30, 76, spec.trimColor, undefined, rand() < spec.litChance, rand);
        }
        drawHouseWindow(ctx, ectx, rctx, 136, fy, 30, 76, spec.trimColor, undefined, rand() < spec.litChance, rand);
        drawHouseWindow(ctx, ectx, rctx, 178, fy, 30, 76, spec.trimColor, undefined, rand() < spec.litChance, rand);
      }
      // SIDE [256..512]: Sparse small side windows (typical narrow-lot Revere side wall)
      drawHouseWindow(ctx, ectx, rctx, 326, 198, 24, 64, spec.trimColor, undefined, rand() < 0.2, rand);
      drawHouseWindow(ctx, ectx, rctx, 426, 348, 24, 64, spec.trimColor, undefined, rand() < 0.2, rand);
    } else if (spec.layout === 'ranch') {
      // FRONT [0..256]: West / North Revere 1-story Ranch — full-scale white garage door, entry door & picture window!
      drawGarageDoor(ctx, 18, size - foundationH - 285, 92, 285, spec.trimColor);
      drawEntryDoor(ctx, ectx, rctx, 124, size - foundationH - 260, 38, 256, spec.trimColor, spec.doorColor);
      drawHouseWindow(ctx, ectx, rctx, 178, size - foundationH - 252, 60, 148, spec.trimColor, spec.shutterColor, rand() < spec.litChance, rand, true);
      // SIDE [256..512]: Mostly solid siding + 1 bedroom window
      drawHouseWindow(ctx, ectx, rctx, 366, size - foundationH - 240, 40, 112, spec.trimColor, undefined, rand() < 0.22, rand);
    } else if (spec.layout === 'garage') {
      // FRONT [0..256]: Detached garage — crisp full-height white overhead door + pure siding
      drawGarageDoor(ctx, 44, size - foundationH - 310, 168, 310, spec.trimColor);
      // SIDE [256..512]: Pure siding + one small workshop window
      drawHouseWindow(ctx, ectx, rctx, 366, size - foundationH - 235, 34, 90, spec.trimColor, undefined, false, rand);
    }
  }

  // Subtle vertical ambient occlusion (darker near foundation, brighter near eaves)
  const aoGrad = ctx.createLinearGradient(0, 0, 0, size);
  aoGrad.addColorStop(0, 'rgba(255,255,255,0.05)');
  aoGrad.addColorStop(0.84, 'rgba(0,0,0,0.04)');
  aoGrad.addColorStop(1, 'rgba(0,0,0,0.24)');
  ctx.fillStyle = aoGrad;
  ctx.fillRect(0, 0, size, size);

  if (spec.tintMask) {
    // Flag neutral mid-gray siding pixels (not white trim, painted door, dark glass/shutters, or foundation)
    // in the roughness map's RED channel; the wall shader tints only those siding pixels!
    const cd = ctx.getImageData(0, 0, size, size).data;
    const rImg = rctx.getImageData(0, 0, size, size);
    const rd = rImg.data;
    for (let i = 0; i < cd.length; i += 4) {
      const r = cd[i];
      const g = cd[i + 1];
      const b = cd[i + 2];
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      rd[i] = mx - mn <= 8 && mx >= 122 && mx <= 228 ? 255 : 0;
    }
    rctx.putImageData(rImg, 0, 0);
  }

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext('2d')!;
  bctx.fillStyle = '#888888';
  bctx.fillRect(0, 0, size, size);

  if (spec.siding === 'clapboard') {
    for (let y = 0; y < size; y += 7) {
      const grad = bctx.createLinearGradient(0, y, 0, y + 7);
      grad.addColorStop(0, '#5a5a5a');
      grad.addColorStop(0.25, '#9c9c9c');
      grad.addColorStop(1, '#c8c8c8');
      bctx.fillStyle = grad;
      bctx.fillRect(0, y, size, 7);
    }
  } else if (spec.siding === 'brick') {
    bctx.fillStyle = '#404040';
    bctx.fillRect(0, 0, size, size);
    const bh = 10;
    const bw = 24;
    for (let row = 0; row < size / bh; row++) {
      const offset = (row % 2) * (bw / 2);
      for (let col = -1; col < size / bw + 1; col++) {
        const v = 165 + Math.floor(((row * 17 + col * 31) % 5) * 8);
        bctx.fillStyle = `rgb(${v},${v},${v})`;
        bctx.fillRect(col * bw + offset + 1.5, row * bh + 1.5, bw - 3, bh - 3);
      }
    }
  } else if (spec.siding === 'shingle') {
    for (let y = 0; y < size; y += 12) {
      bctx.fillStyle = '#626262';
      bctx.fillRect(0, y, size, 2);
      bctx.fillStyle = '#b4b4b4';
      bctx.fillRect(0, y + 2, size, 10);
      for (let x = ((y / 12) % 2) * 9; x < size; x += 18) {
        bctx.fillStyle = '#555555';
        bctx.fillRect(x, y, 1.5, 12);
      }
    }
  } else if (spec.siding === 'curtain') {
    const rows = 7;
    const rowH = size / rows;
    for (let r = 0; r < rows; r++) {
      bctx.fillStyle = '#e0e0e0';
      bctx.fillRect(0, r * rowH, size, 10);
      bctx.fillStyle = '#383838';
      bctx.fillRect(0, r * rowH + 10, size, rowH - 10);
    }
  }

  // Deeply recess glossy glass windows in bump map & raise bright white window/corner trim
  {
    const rd = rctx.getImageData(0, 0, size, size).data;
    const cd = ctx.getImageData(0, 0, size, size).data;
    const bImg = bctx.getImageData(0, 0, size, size);
    const bd = bImg.data;
    for (let i = 0; i < rd.length; i += 4) {
      // Glossy glass pixels (green channel < 60 in roughness map) are recessed into the wall!
      if (rd[i + 1] < 60) {
        bd[i] = 28;
        bd[i + 1] = 28;
        bd[i + 2] = 28;
      } else if (cd[i] > 235 && cd[i + 1] > 235 && cd[i + 2] > 228) {
        // Raised white trim, cornerboards & window casings
        bd[i] = 235;
        bd[i + 1] = 235;
        bd[i + 2] = 235;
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
