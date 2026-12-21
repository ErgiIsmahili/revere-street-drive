import * as THREE from 'three';

export interface FacadeTextures {
  map: THREE.CanvasTexture;
  emissiveMap: THREE.CanvasTexture;
}

interface StyleSpec {
  baseColor: string;
  accentColor: string;
  trimColor: string;
  windowColor: string;
  litChance: number;
  cols: number;
  rows: number;
  siding: 'curtain' | 'brick' | 'shingle' | 'clapboard';
  hasStorefront: boolean;
}

const STYLE_SPECS: StyleSpec[] = [
  // 0: Revere Beachfront Modern High-Rises (limestone/concrete + reflective balcony glass + ground lobby/retail)
  {
    baseColor: '#d7dce2',
    accentColor: '#b3bec9',
    trimColor: '#eef2f6',
    windowColor: '#2d4961',
    litChance: 0.44,
    cols: 6,
    rows: 7,
    siding: 'curtain',
    hasStorefront: true,
  },
  // 1: Broadway & Shirley Ave Massachusetts Brick Commercial & Civic Storefronts
  {
    baseColor: '#984c3d',
    accentColor: '#7a3a2d',
    trimColor: '#ddd4c4',
    windowColor: '#25313c',
    litChance: 0.52,
    cols: 5,
    rows: 5,
    siding: 'brick',
    hasStorefront: true,
  },
  // 2: Coastal Cedar Pavilions & Low Commercial
  {
    baseColor: '#9d9589',
    accentColor: '#827b6f',
    trimColor: '#e8e2d6',
    windowColor: '#31414d',
    litChance: 0.3,
    cols: 4,
    rows: 3,
    siding: 'shingle',
    hasStorefront: false,
  },
  // 3: Greater Boston Triple-Decker Slate Blue Clapboard
  {
    baseColor: '#697f93',
    accentColor: '#566a7c',
    trimColor: '#eff3f6',
    windowColor: '#243442',
    litChance: 0.4,
    cols: 4,
    rows: 4,
    siding: 'clapboard',
    hasStorefront: false,
  },
  // 4: New England Warm Cream Clapboard
  {
    baseColor: '#d8ceb8',
    accentColor: '#c0b39a',
    trimColor: '#f6f3eb',
    windowColor: '#283946',
    litChance: 0.38,
    cols: 4,
    rows: 4,
    siding: 'clapboard',
    hasStorefront: false,
  },
  // 5: Seaside Sage-Gray Clapboard
  {
    baseColor: '#89988d',
    accentColor: '#728176',
    trimColor: '#eef0eb',
    windowColor: '#253640',
    litChance: 0.36,
    cols: 4,
    rows: 4,
    siding: 'clapboard',
    hasStorefront: false,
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
 * Generates crisp 512x512 New England architectural facade textures with upper stories
 * and (for commercial/tower styles) realistic illuminated street-level storefront windows.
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

  ctx.fillStyle = spec.baseColor;
  ctx.fillRect(0, 0, size, size);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // Subtle vertical ambient occlusion shading
  const aoGrad = ctx.createLinearGradient(0, 0, 0, size);
  aoGrad.addColorStop(0, 'rgba(255,255,255,0.06)');
  aoGrad.addColorStop(0.82, 'rgba(0,0,0,0.02)');
  aoGrad.addColorStop(1, 'rgba(0,0,0,0.22)');

  // Siding / Masonry base pattern
  if (spec.siding === 'clapboard') {
    for (let y = 0; y < size; y += 8) {
      ctx.fillStyle = y % 16 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.08)';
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
    for (let row = 0; row < size / bh; row++) {
      const offset = (row % 2) * (bw / 2);
      for (let col = -1; col < size / bw + 1; col++) {
        const tone = rand();
        ctx.fillStyle =
          tone < 0.35
            ? spec.baseColor
            : tone < 0.72
            ? spec.accentColor
            : '#a85a47';
        ctx.fillRect(col * bw + offset + 1, row * bh + 1, bw - 2, bh - 2);
      }
    }
  } else if (spec.siding === 'shingle') {
    ctx.strokeStyle = spec.accentColor;
    ctx.lineWidth = 1.2;
    for (let y = 0; y < size; y += 14) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      for (let x = ((y / 14) % 2) * 10; x < size; x += 20) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 14);
        ctx.stroke();
      }
    }
  } else if (spec.siding === 'curtain') {
    const rowH = size / spec.rows;
    for (let r = 0; r < spec.rows; r++) {
      // Modern beachfront balcony ledge + railing shadow
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(0, r * rowH, size, 8);
      ctx.fillStyle = 'rgba(20,30,42,0.22)';
      ctx.fillRect(0, r * rowH + 8, size, 6);
    }
  }

  // Reserve bottom band for street-level ground-floor storefronts on commercial/tower styles
  const storefrontH = spec.hasStorefront ? Math.floor(size * 0.28) : 0;
  const upperBottom = size - storefrontH;
  const upperRows = spec.hasStorefront ? Math.max(2, spec.rows - 1) : spec.rows;

  const cellW = size / spec.cols;
  const cellH = upperBottom / upperRows;

  for (let r = 0; r < upperRows; r++) {
    for (let c = 0; c < spec.cols; c++) {
      const padX = spec.siding === 'curtain' ? cellW * 0.08 : cellW * 0.22;
      const padY = spec.siding === 'curtain' ? cellH * 0.18 : cellH * 0.19;
      const wx = c * cellW + padX;
      const wy = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 1.85;

      // Stone lintel & sill shadow for realism
      ctx.fillStyle = 'rgba(0,0,0,0.28)';
      ctx.fillRect(wx - 3, wy - 4, ww + 6, wh + 8);
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(wx - 3, wy - 5, ww + 6, 5);
      ctx.fillRect(wx - 4, wy + wh, ww + 8, 5);
      ctx.fillRect(wx - 2, wy, 3, wh);
      ctx.fillRect(wx + ww - 1, wy, 3, wh);

      // Interior / reflective glass gradient
      const isLit = rand() < spec.litChance;
      const grad = ctx.createLinearGradient(wx, wy, wx + ww * 0.4, wy + wh);
      if (isLit) {
        grad.addColorStop(0, '#6e6552');
        grad.addColorStop(1, '#3b372e');
      } else if (spec.siding === 'curtain') {
        grad.addColorStop(0, '#6991b0');
        grad.addColorStop(0.55, '#3b5b75');
        grad.addColorStop(1, '#22374a');
      } else {
        grad.addColorStop(0, '#3e5466');
        grad.addColorStop(1, '#1a2530');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(wx, wy, ww, wh);

      // Subtle blinds / curtains on upper half of some windows
      if (rand() < 0.45) {
        ctx.fillStyle = 'rgba(235,232,222,0.22)';
        ctx.fillRect(wx + 1, wy + 1, ww - 2, wh * (0.25 + rand() * 0.28));
      }

      // Diagonal glass sky reflection streak
      ctx.fillStyle = 'rgba(210, 232, 248, 0.14)';
      ctx.beginPath();
      ctx.moveTo(wx, wy + wh * 0.45);
      ctx.lineTo(wx + ww * 0.65, wy);
      ctx.lineTo(wx + ww * 0.9, wy);
      ctx.lineTo(wx, wy + wh * 0.72);
      ctx.closePath();
      ctx.fill();

      // Sash & mullions
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(wx, wy + wh * 0.48, ww, 2.5);
      if (spec.siding !== 'curtain') {
        ctx.fillRect(wx + ww * 0.49, wy, 2, wh);
      }

      if (isLit) {
        const warmth = rand() > 0.35 ? '#ffd48c' : '#ffebb5';
        ectx.fillStyle = warmth;
        ectx.fillRect(wx + 2, wy + 2, ww - 4, wh - 4);
      }
    }
  }

  // Detailed Street-Level Ground-Floor Storefronts (Broadway / Shirley Ave / Revere Beach Blvd!)
  if (spec.hasStorefront) {
    const sfY = upperBottom;
    // Sculpted stone/granite frieze cornice dividing retail from upper floors
    ctx.fillStyle = '#c8bfb0';
    ctx.fillRect(0, sfY - 8, size, 12);
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(0, sfY + 4, size, 5);

    // Dark architectural cast-iron / granite retail surround
    ctx.fillStyle = styleIndex === 0 ? '#323a44' : '#2a2422';
    ctx.fillRect(0, sfY + 9, size, storefrontH - 9);

    const bays = 3;
    const bayW = size / bays;
    for (let b = 0; b < bays; b++) {
      const bx = b * bayW + 10;
      const bw = bayW - 20;
      const winY = sfY + 22;
      const winH = storefrontH - 42;

      // Brick/granite pier between bays
      ctx.fillStyle = styleIndex === 0 ? '#bcc4cc' : spec.accentColor;
      ctx.fillRect(b * bayW, sfY + 9, 9, storefrontH - 9);

      // Warm illuminated shop interior gradient
      const shopGrad = ctx.createLinearGradient(bx, winY, bx, winY + winH);
      shopGrad.addColorStop(0, '#f3ca82');
      shopGrad.addColorStop(0.55, '#a87d4a');
      shopGrad.addColorStop(1, '#3d2d20');
      ctx.fillStyle = shopGrad;
      ctx.fillRect(bx, winY, bw, winH);

      // Interior silhouettes (pendant lamps, shelving, cafe counters)
      ctx.fillStyle = '#fff3cf';
      ctx.fillRect(bx + bw * 0.25, winY + 8, 12, 5);
      ctx.fillRect(bx + bw * 0.65, winY + 8, 12, 5);
      ctx.fillStyle = 'rgba(32,22,18,0.55)';
      ctx.fillRect(bx + 6, winY + winH * 0.66, bw - 12, winH * 0.34);

      // Glass reflection sheen + dark mullions + recessed doorway on right bay
      ctx.fillStyle = 'rgba(185, 222, 245, 0.2)';
      ctx.beginPath();
      ctx.moveTo(bx, winY + winH * 0.55);
      ctx.lineTo(bx + bw * 0.55, winY);
      ctx.lineTo(bx + bw * 0.78, winY);
      ctx.lineTo(bx, winY + winH * 0.85);
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = '#181c20';
      ctx.lineWidth = 3;
      ctx.strokeRect(bx, winY, bw, winH);
      ctx.beginPath();
      ctx.moveTo(bx, winY + 18);
      ctx.lineTo(bx + bw, winY + 18);
      ctx.stroke();

      // Recessed shop entrance door on middle bay
      if (b === 1) {
        const dw = bw * 0.34;
        const dx = bx + (bw - dw) * 0.5;
        ctx.fillStyle = '#1b1d20';
        ctx.fillRect(dx, winY + 18, dw, storefrontH - 40);
        ctx.fillStyle = '#d9b576';
        ctx.fillRect(dx + 4, winY + 24, dw - 8, winH * 0.55);
      }

      // Kickplate along sidewalk
      ctx.fillStyle = '#484d54';
      ctx.fillRect(bx, winY + winH, bw, size - (winY + winH));

      // Warm storefront glow at dusk/night!
      ectx.fillStyle = '#ffcf7d';
      ectx.fillRect(bx + 3, winY + 3, bw - 6, winH - 6);
    }
  } else {
    // Granite foundation plinth on residential New England homes
    ctx.fillStyle = '#5e6268';
    ctx.fillRect(0, size - 20, size, 20);
  }

  ctx.fillStyle = aoGrad;
  ctx.fillRect(0, 0, size, size);

  const map = new THREE.CanvasTexture(colorCanvas);
  map.wrapS = THREE.RepeatWrapping;
  map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;

  const emissiveMap = new THREE.CanvasTexture(emitCanvas);
  emissiveMap.wrapS = THREE.RepeatWrapping;
  emissiveMap.wrapT = THREE.RepeatWrapping;
  emissiveMap.colorSpace = THREE.SRGBColorSpace;

  return { map, emissiveMap };
}

/**
 * Creates a crisp illuminated Massachusetts storefront fascia signboard texture
 * using the real Revere business/landmark name from OpenStreetMap.
 */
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
  let border = '#e2c278';
  let text = '#f8f5ec';
  let sub = 'REVERE, MA';
  let awningColor = 0x1e3a5f;

  if (kind === 'station' || lower.includes('mbta') || lower.includes('wonderland')) {
    bg = '#003da5'; // Authentic MBTA Blue Line blue!
    border = '#ffffff';
    text = '#ffffff';
    sub = 'MBTA · BLUE LINE';
    awningColor = 0x003da5;
  } else if (kind === 'townhall' || kind === 'library' || kind === 'fire_station' || kind === 'police') {
    bg = '#24303c';
    border = '#d9b566';
    text = '#f7f2e3';
    sub = 'CITY OF REVERE · EST. 1871';
    awningColor = 0x2c3e50;
  } else if (lower.includes('pizza') || lower.includes('bar') || lower.includes('grill') || lower.includes('tapa') || lower.includes('taqueria')) {
    bg = '#7c1d1d';
    border = '#f5d08a';
    text = '#fff8e7';
    sub = 'REVERE BEACH · DINING';
    awningColor = 0x991b1b;
  } else if (lower.includes('cafe') || lower.includes('starbucks') || lower.includes('dunkin') || kind === 'cafe') {
    bg = '#3b2419';
    border = '#e89b3c';
    text = '#fff6ea';
    sub = 'COFFEE & BAKERY';
    awningColor = 0x9a4d1e;
  } else if (lower.includes('beach') || lower.includes('ocean') || lower.includes('dryft') || lower.includes('hook') || lower.includes('suites')) {
    bg = '#12384c';
    border = '#8ad3eb';
    text = '#f3fbff';
    sub = 'REVERE BEACH BOULEVARD';
    awningColor = 0x155e75;
  } else if (kind === 'restaurant' || kind === 'fast_food') {
    bg = '#1f4234';
    border = '#e6c87c';
    text = '#f7f7f0';
    sub = 'LOCAL EATS · REVERE';
    awningColor = 0x1e5240;
  }

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, 512, 128);

  // Inner brass/white pinstripe frame
  ctx.strokeStyle = border;
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, 496, 112);

  // Subtle top highlight sheen
  const sheen = ctx.createLinearGradient(0, 0, 0, 64);
  sheen.addColorStop(0, 'rgba(255,255,255,0.14)');
  sheen.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = sheen;
  ctx.fillRect(10, 10, 492, 54);

  // Fit business name cleanly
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

/**
 * Generates a realistic striped fabric awning texture.
 */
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

export function createRoadAsphaltTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#2c3037';
  ctx.fillRect(0, 0, 256, 256);

  const rand = seededRand(4241);
  for (let i = 0; i < 2400; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const v = 34 + Math.floor(rand() * 28);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Crisp edge white lane markings
  ctx.fillStyle = 'rgba(240, 244, 248, 0.72)';
  ctx.fillRect(10, 0, 4, 256);
  ctx.fillRect(242, 0, 4, 256);

  // Double-yellow center line for realistic Massachusetts avenues
  ctx.fillStyle = 'rgba(244, 198, 76, 0.88)';
  ctx.fillRect(122, 0, 3, 256);
  ctx.fillRect(131, 0, 3, 256);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createSidewalkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#b9b5ab';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(70,68,64,0.35)';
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

export function createOceanNormalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#185973';
  ctx.fillRect(0, 0, 256, 256);

  const rand = seededRand(7100);
  for (let i = 0; i < 300; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const w = 16 + rand() * 48;
    const h = 2 + rand() * 4;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(155, 224, 245, 0.25)' : 'rgba(10, 48, 68, 0.28)';
    ctx.fillRect(x, y, w, h);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Creates a smooth gradient atmospheric sky dome with glowing sun/moon disc.
 */
export function createSkyDome(): {
  mesh: THREE.Mesh;
  uniforms: {
    topColor: { value: THREE.Color };
    midColor: { value: THREE.Color };
    horizonColor: { value: THREE.Color };
    sunDir: { value: THREE.Vector3 };
    sunColor: { value: THREE.Color };
  };
} {
  const uniforms = {
    topColor: { value: new THREE.Color(0x284369) },
    midColor: { value: new THREE.Color(0x9b6e6d) },
    horizonColor: { value: new THREE.Color(0xf2b279) },
    sunDir: { value: new THREE.Vector3(0.75, 0.28, -0.45).normalize() },
    sunColor: { value: new THREE.Color(0xffdfa3) },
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
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 sunDir;
      uniform vec3 sunColor;
      varying vec3 vWorldDir;
      void main() {
        float h = clamp(vWorldDir.y, 0.0, 1.0);
        vec3 col = mix(horizonColor, midColor, smoothstep(0.0, 0.28, h));
        col = mix(col, topColor, smoothstep(0.22, 0.82, h));
        float sunAmt = max(dot(normalize(vWorldDir), normalize(sunDir)), 0.0);
        col += sunColor * pow(sunAmt, 14.0) * 0.45;
        col += sunColor * smoothstep(0.9965, 0.9992, sunAmt) * 1.1;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });

  const mesh = new THREE.Mesh(new THREE.SphereGeometry(2300, 24, 16), mat);
  return { mesh, uniforms };
}
