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
}

const STYLE_SPECS: StyleSpec[] = [
  // 0: Revere Beachfront Modern High-Rises (coastal concrete + glass balconies)
  {
    baseColor: '#d9dde2',
    accentColor: '#b7c2cc',
    trimColor: '#eef2f5',
    windowColor: '#355066',
    litChance: 0.42,
    cols: 6,
    rows: 8,
    siding: 'curtain',
  },
  // 1: Broadway / Shirley Ave Massachusetts Brick Commercial & Civic
  {
    baseColor: '#9c5141',
    accentColor: '#7d3d30',
    trimColor: '#d8cfc0',
    windowColor: '#2a3742',
    litChance: 0.48,
    cols: 5,
    rows: 5,
    siding: 'brick',
  },
  // 2: Coastal Cedar Pavilions & Small Garages
  {
    baseColor: '#9f988d',
    accentColor: '#878075',
    trimColor: '#e5e0d5',
    windowColor: '#364652',
    litChance: 0.25,
    cols: 3,
    rows: 3,
    siding: 'shingle',
  },
  // 3: Greater Boston Triple-Decker Slate Blue Clapboard
  {
    baseColor: '#6f8496',
    accentColor: '#5c7081',
    trimColor: '#edf1f4',
    windowColor: '#293947',
    litChance: 0.38,
    cols: 4,
    rows: 4,
    siding: 'clapboard',
  },
  // 4: New England Warm Cream Clapboard
  {
    baseColor: '#d8ceb9',
    accentColor: '#c4b89f',
    trimColor: '#f5f2ea',
    windowColor: '#2c3d4a',
    litChance: 0.36,
    cols: 4,
    rows: 4,
    siding: 'clapboard',
  },
  // 5: Seaside Sage-Gray Clapboard
  {
    baseColor: '#8d9b91',
    accentColor: '#77857b',
    trimColor: '#eceee9',
    windowColor: '#2a3b45',
    litChance: 0.34,
    cols: 4,
    rows: 4,
    siding: 'clapboard',
  },
];

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

export function createBuildingFacadeTextures(styleIndex: number): FacadeTextures {
  const spec = STYLE_SPECS[styleIndex % STYLE_SPECS.length];
  const rand = seededRand(styleIndex * 9187 + 1337);

  const size = 256;
  const colorCanvas = document.createElement('canvas');
  colorCanvas.width = size;
  colorCanvas.height = size;
  const ctx = colorCanvas.getContext('2d')!;

  const emitCanvas = document.createElement('canvas');
  emitCanvas.width = size;
  emitCanvas.height = size;
  const ectx = emitCanvas.getContext('2d')!;

  // Fill base
  ctx.fillStyle = spec.baseColor;
  ctx.fillRect(0, 0, size, size);
  ectx.fillStyle = '#000000';
  ectx.fillRect(0, 0, size, size);

  // Architectural wall texture
  if (spec.siding === 'clapboard') {
    ctx.strokeStyle = spec.accentColor;
    ctx.lineWidth = 1;
    for (let y = 0; y < size; y += 6) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(size, y + 0.5);
      ctx.stroke();
    }
  } else if (spec.siding === 'brick') {
    const bh = 8;
    const bw = 18;
    for (let row = 0; row < size / bh; row++) {
      const offset = (row % 2) * (bw / 2);
      for (let col = -1; col < size / bw + 1; col++) {
        ctx.fillStyle = rand() > 0.5 ? spec.baseColor : spec.accentColor;
        ctx.fillRect(col * bw + offset + 1, row * bh + 1, bw - 2, bh - 2);
      }
    }
  } else if (spec.siding === 'shingle') {
    ctx.strokeStyle = spec.accentColor;
    ctx.lineWidth = 1;
    for (let y = 0; y < size; y += 10) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(size, y);
      ctx.stroke();
      for (let x = (y % 20) / 2; x < size; x += 14) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 10);
        ctx.stroke();
      }
    }
  } else if (spec.siding === 'curtain') {
    const rowH = size / spec.rows;
    for (let r = 0; r < spec.rows; r++) {
      // Concrete balcony slab
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(0, r * rowH, size, 5);
      ctx.fillStyle = spec.accentColor;
      ctx.fillRect(0, r * rowH + 5, size, 3);
    }
  }

  // Windows
  const cellW = size / spec.cols;
  const cellH = size / spec.rows;
  for (let r = 0; r < spec.rows; r++) {
    for (let c = 0; c < spec.cols; c++) {
      const padX = spec.siding === 'curtain' ? cellW * 0.1 : cellW * 0.24;
      const padY = spec.siding === 'curtain' ? cellH * 0.22 : cellH * 0.2;
      const wx = c * cellW + padX;
      const wy = r * cellH + padY;
      const ww = cellW - padX * 2;
      const wh = cellH - padY * 1.9;

      // Trim frame
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);

      // Glass pane
      const isLit = rand() < spec.litChance;
      const grad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      if (spec.siding === 'curtain') {
        grad.addColorStop(0, '#5a7f9c');
        grad.addColorStop(1, '#2a4154');
      } else {
        grad.addColorStop(0, spec.windowColor);
        grad.addColorStop(1, '#1a2530');
      }
      ctx.fillStyle = grad;
      ctx.fillRect(wx, wy, ww, wh);

      // Mullion crossbars
      ctx.fillStyle = spec.trimColor;
      ctx.fillRect(wx, wy + wh * 0.48, ww, 1.5);
      if (spec.siding !== 'curtain') {
        ctx.fillRect(wx + ww * 0.48, wy, 1.5, wh);
      }

      if (isLit) {
        const warmth = rand() > 0.35 ? '#ffd48a' : '#ffeaad';
        ectx.fillStyle = warmth;
        ectx.fillRect(wx + 1, wy + 1, ww - 2, wh - 2);
      }
    }
  }

  // Ground-floor cornice band
  ctx.fillStyle = spec.accentColor;
  ctx.fillRect(0, size - 6, size, 6);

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

export function createRoadAsphaltTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#2d3138';
  ctx.fillRect(0, 0, 256, 256);

  // Subtle asphalt grain
  const rand = seededRand(4241);
  for (let i = 0; i < 1800; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const v = 35 + Math.floor(rand() * 26);
    ctx.fillStyle = `rgb(${v},${v + 2},${v + 5})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Outer edge white lines
  ctx.fillStyle = 'rgba(235, 240, 245, 0.55)';
  ctx.fillRect(10, 0, 4, 256);
  ctx.fillRect(242, 0, 4, 256);

  // Dashed coastal yellow center line
  ctx.fillStyle = 'rgba(244, 198, 76, 0.85)';
  for (let y = 12; y < 256; y += 64) {
    ctx.fillRect(126, y, 4, 34);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

export function createOceanNormalTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#1b5f7a';
  ctx.fillRect(0, 0, 256, 256);

  const rand = seededRand(7100);
  for (let i = 0; i < 240; i++) {
    const x = rand() * 256;
    const y = rand() * 256;
    const w = 16 + rand() * 44;
    const h = 2 + rand() * 4;
    ctx.fillStyle = rand() > 0.5 ? 'rgba(130, 215, 238, 0.22)' : 'rgba(12, 54, 74, 0.26)';
    ctx.fillRect(x, y, w, h);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
