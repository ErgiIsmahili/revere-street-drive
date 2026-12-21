import * as THREE from 'three';

export interface FacadeTextures {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

interface StyleSpec {
  baseColor: string;
  accentColor: string;
  trimColor: string;
  shutterColor?: string;
  windowColor: string;
  litChance: number;
  cols: number;
  rows: number;
  siding: 'curtain' | 'brick' | 'shingle' | 'clapboard';
  hasStorefront: boolean;
  tintMask?: boolean;
}

/** Index of the neutral clapboard facade that is tinted per-house by audited street-photo colors. */
export const PHOTO_TINT_STYLE = 8;
/** Linear-space value of the neutral siding gray (#c8c8c8) used to normalize the tint. */
export const PHOTO_TINT_BASE_LINEAR = 0.5776;

export const FACADE_STYLE_COUNT = 9;

const STYLE_SPECS: StyleSpec[] = [
  {
    baseColor: '#d7dde3',
    accentColor: '#b0bcc8',
    trimColor: '#f1f5f8',
    windowColor: '#2a4860',
    litChance: 0.48,
    cols: 6,
    rows: 7,
    siding: 'curtain',
    hasStorefront: true,
  },
  {
    baseColor: '#984a3b',
    accentColor: '#7a382c',
    trimColor: '#dfd6c5',
    windowColor: '#25313c',
    litChance: 0.56,
    cols: 5,
    rows: 5,
    siding: 'brick',
    hasStorefront: true,
  },
  {
    baseColor: '#a8674c',
    accentColor: '#8d533b',
    trimColor: '#e4dac8',
    windowColor: '#24303a',
    litChance: 0.48,
    cols: 5,
    rows: 5,
    siding: 'brick',
    hasStorefront: false,
  },
  {
    baseColor: '#667e94',
    accentColor: '#52687c',
    trimColor: '#f3f6f8',
    shutterColor: '#1f3142',
    windowColor: '#223240',
    litChance: 0.44,
    cols: 4,
    rows: 4,
    siding: 'clapboard',
    hasStorefront: false,
  },
  {
    baseColor: '#ded4be',
    accentColor: '#c7ba9f',
    trimColor: '#f8f5ee',
    shutterColor: '#234232',
    windowColor: '#263744',
    litChance: 0.42,
    cols: 4,
    rows: 4,
    siding: 'clapboard',
    hasStorefront: false,
  },
  {
    baseColor: '#87988d',
    accentColor: '#708176',
    trimColor: '#f1f3ee',
    shutterColor: '#2c353d',
    windowColor: '#24353f',
    litChance: 0.4,
    cols: 4,
    rows: 4,
    siding: 'clapboard',
    hasStorefront: false,
  },
  {
    baseColor: '#d9c48d',
    accentColor: '#c2ac74',
    trimColor: '#faf6ec',
    shutterColor: '#2f3d4c',
    windowColor: '#253543',
    litChance: 0.42,
    cols: 4,
    rows: 4,
    siding: 'clapboard',
    hasStorefront: false,
  },
  {
    baseColor: '#9b9387',
    accentColor: '#81796d',
    trimColor: '#ede8dd',
    shutterColor: '#2a3c48',
    windowColor: '#2c3b47',
    litChance: 0.34,
    cols: 4,
    rows: 3,
    siding: 'shingle',
    hasStorefront: false,
  },
  {
    // PHOTO_TINT_STYLE: neutral gray clapboard; siding is recolored per house from Mapillary audit.
    baseColor: '#c8c8c8',
    accentColor: '#b6b6b6',
    trimColor: '#fbfaf6',
    shutterColor: '#2a2f36',
    windowColor: '#253543',
    litChance: 0.42,
    cols: 4,
    rows: 4,
    siding: 'clapboard',
    hasStorefront: false,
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

/**
 * Generates PBR albedo + emissive + roughness maps (glossy reflective windows vs matte walls!)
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
  // Matte wall base roughness (~0.88 = rgb 224)
  rctx.fillStyle = spec.siding === 'curtain' ? '#a8a8a8' : '#e2e2e2';
  rctx.fillRect(0, 0, size, size);

  const aoGrad = ctx.createLinearGradient(0, 0, 0, size);
  aoGrad.addColorStop(0, 'rgba(255,255,255,0.06)');
  aoGrad.addColorStop(0.84, 'rgba(0,0,0,0.04)');
  aoGrad.addColorStop(1, 'rgba(0,0,0,0.28)');

  if (spec.siding === 'clapboard') {
    for (let y = 0; y < size; y += 7) {
      ctx.fillStyle = y % 14 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.09)';
      ctx.fillRect(0, y, size, 2);
      ctx.strokeStyle = spec.accentColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(size, y + 0.5);
      ctx.stroke();
    }
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(0, 0, 8, size);
    ctx.fillRect(size - 8, 0, 8, size);
  } else if (spec.siding === 'brick') {
    const bh = 10;
    const bw = 24;
    for (let row = 0; row < size / bh; row++) {
      const offset = (row % 2) * (bw / 2);
      for (let col = -1; col < size / bw + 1; col++) {
        const tone = rand();
        ctx.fillStyle =
          tone < 0.35 ? spec.baseColor : tone < 0.72 ? spec.accentColor : '#ad5e49';
        ctx.fillRect(col * bw + offset + 1, row * bh + 1, bw - 2, bh - 2);
      }
    }
  } else if (spec.siding === 'shingle') {
    ctx.strokeStyle = spec.accentColor;
    ctx.lineWidth = 1.2;
    for (let y = 0; y < size; y += 13) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      for (let x = ((y / 13) % 2) * 9; x < size; x += 18) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 13);
        ctx.stroke();
      }
    }
    ctx.fillStyle = spec.trimColor;
    ctx.fillRect(0, 0, 7, size);
    ctx.fillRect(size - 7, 0, 7, size);
  } else if (spec.siding === 'curtain') {
    const rowH = size / spec.rows;
    for (let r = 0; r < spec.rows; r++) {
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(0, r * rowH, size, 8);
      ctx.fillStyle = 'rgba(20,30,42,0.22)';
      ctx.fillRect(0, r * rowH + 8, size, 6);
    }
  }

  const storefrontH = spec.hasStorefront ? Math.floor(size * 0.28) : 0;
  const upperBottom = size - storefrontH;
  const upperRows = spec.hasStorefront ? Math.max(2, spec.rows - 1) : spec.rows;

  const cellW = size / spec.cols;
  const cellH = upperBottom / upperRows;

  for (let r = 0; r < upperRows; r++) {
    for (let c = 0; c < spec.cols; c++) {
      const padX = spec.siding === 'curtain' ? cellW * 0.08 : cellW * 0.25;
      const padY = spec.siding === 'curtain' ? cellH * 0.18 : cellH * 0.18;
      const wx = c * cellW + padX;
      const wy = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 1.85;

      if (spec.shutterColor) {
        const sw = Math.max(10, ww * 0.24);
        ctx.fillStyle = spec.shutterColor;
        ctx.fillRect(wx - sw - 3, wy, sw, wh);
        ctx.fillRect(wx + ww + 3, wy, sw, wh);
        ctx.fillStyle = 'rgba(255,255,255,0.09)';
        for (let ly = wy + 4; ly < wy + wh - 3; ly += 6) {
          ctx.fillRect(wx - sw - 2, ly, sw - 2, 2);
          ctx.fillRect(wx + ww + 4, ly, sw - 2, 2);
        }
      }

      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.fillRect(wx - 3, wy - 4, ww + 6, wh + 9);
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(wx - 4, wy - 6, ww + 8, 6);
      ctx.fillRect(wx - 4, wy + wh, ww + 8, 6);
      ctx.fillRect(wx - 3, wy, 4, wh);
      ctx.fillRect(wx + ww - 1, wy, 4, wh);

      // Glossy glass roughness (~0.10 = rgb 25) so sky/sunset reflects right off every window pane!
      rctx.fillStyle = '#191919';
      rctx.fillRect(wx, wy, ww, wh);

      const isLit = rand() < spec.litChance;
      const grad = ctx.createLinearGradient(wx, wy, wx + ww * 0.4, wy + wh);
      if (isLit) {
        grad.addColorStop(0, '#85775d');
        grad.addColorStop(1, '#423b2f');
      } else if (spec.siding === 'curtain') {
        grad.addColorStop(0, '#6e9ec2');
        grad.addColorStop(0.55, '#3b5d7a');
        grad.addColorStop(1, '#1d3245');
      } else {
        grad.addColorStop(0, '#3e586d');
        grad.addColorStop(1, '#17222d');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(wx, wy, ww, wh);

      if (rand() < 0.45) {
        ctx.fillStyle = 'rgba(240,236,225,0.24)';
        ctx.fillRect(wx + 1, wy + 1, ww - 2, wh * (0.24 + rand() * 0.28));
      }

      ctx.fillStyle = 'rgba(215, 236, 250, 0.16)';
      ctx.beginPath();
      ctx.moveTo(wx, wy + wh * 0.45);
      ctx.lineTo(wx + ww * 0.65, wy);
      ctx.lineTo(wx + ww * 0.9, wy);
      ctx.lineTo(wx, wy + wh * 0.72);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(wx, wy + wh * 0.48, ww, 3);
      if (spec.siding !== 'curtain') {
        ctx.fillRect(wx + ww * 0.49, wy, 2, wh);
      }

      if (isLit) {
        const warmth = rand() > 0.3 ? '#ffda94' : '#fff0c2';
        ectx.fillStyle = warmth;
        ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      }
    }
  }

  if (spec.hasStorefront) {
    const sfY = upperBottom;
    ctx.fillStyle = '#c8bfb0';
    ctx.fillRect(0, sfY - 8, size, 12);
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.fillRect(0, sfY + 4, size, 5);

    ctx.fillStyle = styleIndex === 0 ? '#2b333d' : '#26201e';
    ctx.fillRect(0, sfY + 9, size, storefrontH - 9);

    const bays = 3;
    const bayW = size / bays;
    for (let b = 0; b < bays; b++) {
      const bx = b * bayW + 10;
      const bw = bayW - 20;
      const winY = sfY + 22;
      const winH = storefrontH - 42;

      ctx.fillStyle = styleIndex === 0 ? '#bcc4cc' : spec.accentColor;
      ctx.fillRect(b * bayW, sfY + 9, 9, storefrontH - 9);

      // Glossy storefront plate glass
      rctx.fillStyle = '#141414';
      rctx.fillRect(bx, winY, bw, winH);

      const shopGrad = ctx.createLinearGradient(bx, winY, bx, winY + winH);
      shopGrad.addColorStop(0, '#ffd68c');
      shopGrad.addColorStop(0.55, '#b5844d');
      shopGrad.addColorStop(1, '#3d2c1e');
      ctx.fillStyle = shopGrad;
      ctx.fillRect(bx, winY, bw, winH);

      ctx.fillStyle = '#fff5d6';
      ctx.fillRect(bx + bw * 0.25, winY + 8, 12, 5);
      ctx.fillRect(bx + bw * 0.65, winY + 8, 12, 5);
      ctx.fillStyle = 'rgba(30,20,16,0.55)';
      ctx.fillRect(bx + 6, winY + winH * 0.66, bw - 12, winH * 0.34);

      ctx.fillStyle = 'rgba(195, 228, 250, 0.22)';
      ctx.beginPath();
      ctx.moveTo(bx, winY + winH * 0.55);
      ctx.lineTo(bx + bw * 0.55, winY);
      ctx.lineTo(bx + bw * 0.78, winY);
      ctx.lineTo(bx, winY + winH * 0.85);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#161a1e';
      ctx.lineWidth = 3;
      ctx.strokeRect(bx, winY, bw, winH);
      ctx.beginPath();
      ctx.moveTo(bx, winY + 18);
      ctx.lineTo(bx + bw, winY + 18);
      ctx.stroke();

      if (b === 1) {
        const dw = bw * 0.34;
        const dx = bx + (bw - dw) * 0.5;
        ctx.fillStyle = '#1b1d20';
        ctx.fillRect(dx, winY + 18, dw, storefrontH - 40);
        ctx.fillStyle = '#e0bc7b';
        ctx.fillRect(dx + 4, winY + 24, dw - 8, winH * 0.55);
      }

      ctx.fillStyle = '#484d54';
      ctx.fillRect(bx, winY + winH, bw, size - (winY + winH));

      ectx.fillStyle = '#ffd587';
      ectx.fillRect(bx + 3, winY + 3, bw - 6, winH - 6);
    }
  } else {
    ctx.fillStyle = '#5c6066';
    ctx.fillRect(0, size - 24, size, 24);
    ctx.strokeStyle = 'rgba(0,0,0,0.28)';
    ctx.lineWidth = 1;
    for (let x = 0; x < size; x += 28) {
      ctx.strokeRect(x, size - 24, 28, 12);
      ctx.strokeRect(x + 14, size - 12, 28, 12);
    }
  }

  ctx.fillStyle = aoGrad;
  ctx.fillRect(0, 0, size, size);

  if (spec.tintMask) {
    // Flag neutral mid-gray siding pixels (not white trim, dark glass/shutters, or foundation)
    // in the roughness map's RED channel; the wall shader tints only those pixels.
    const cd = ctx.getImageData(0, 0, size, size).data;
    const rImg = rctx.getImageData(0, 0, size, size);
    const rd = rImg.data;
    for (let i = 0; i < cd.length; i += 4) {
      const r = cd[i], g = cd[i + 1], b = cd[i + 2];
      const mx = Math.max(r, g, b);
      const mn = Math.min(r, g, b);
      rd[i] = mx - mn <= 8 && mx >= 110 && mx <= 228 ? 255 : 0;
    }
    rctx.putImageData(rImg, 0, 0);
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

  return { map, emissiveMap, roughnessMap };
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
} {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  const rc = document.createElement('canvas');
  rc.width = 256;
  rc.height = 256;
  const rctx = rc.getContext('2d')!;

  ctx.fillStyle = '#252930';
  ctx.fillRect(0, 0, 256, 256);

  // Damp coastal asphalt sheen: glossy wheel-track & puddle patches reflect sunset & streetlights!
  rctx.fillStyle = '#b4b4b4';
  rctx.fillRect(0, 0, 256, 256);

  const rand = seededRand(4241);
  for (let i = 0; i < 2800; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const v = 28 + Math.floor(rand() * 28);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Subtle damp specular patches along driving lanes
  for (let i = 0; i < 18; i++) {
    const px = 32 + rand() * 192;
    const py = rand() * 256;
    const rad = 18 + rand() * 36;
    const g = rctx.createRadialGradient(px, py, 2, px, py, rad);
    g.addColorStop(0, 'rgba(34, 34, 34, 0.85)');
    g.addColorStop(1, 'rgba(180, 180, 180, 0)');
    rctx.fillStyle = g;
    rctx.fillRect(px - rad, py - rad, rad * 2, rad * 2);
  }

  // Crisp edge white lane markings
  ctx.fillStyle = 'rgba(244, 248, 252, 0.78)';
  ctx.fillRect(10, 0, 4, 256);
  ctx.fillRect(242, 0, 4, 256);

  // Double-yellow center line
  ctx.fillStyle = 'rgba(248, 200, 70, 0.92)';
  ctx.fillRect(122, 0, 3, 256);
  ctx.fillRect(131, 0, 3, 256);

  const map = new THREE.CanvasTexture(c);
  map.wrapS = THREE.ClampToEdgeWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const roughnessMap = new THREE.CanvasTexture(rc);
  roughnessMap.wrapS = THREE.ClampToEdgeWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;

  return { map, roughnessMap };
}

export function createSidewalkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#beb9ae';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(65,63,58,0.36)';
  ctx.lineWidth = 2;
  for (let y = 0; y < 128; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(128, y);
    ctx.stroke();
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
