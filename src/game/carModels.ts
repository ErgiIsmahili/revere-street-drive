import * as THREE from 'three';

export type CarModelId = 'porsche911' | 'supra' | 'camry' | 'rav4' | 'tacoma' | 'police';

/**
 * A car body is described by its real-world side silhouette (length fractions from the
 * front bumper 0 → rear bumper 1, heights in meters). The silhouette is extruded across the
 * car's width with rounded bevels, giving recognizable shapes (911 fastback, Supra long hood,
 * Camry 3-box sedan, RAV4 boxy SUV, Tacoma pickup) at a tiny cost per frame.
 */
export interface BodyDef {
  length: number;
  width: number;
  bottomY: number;
  wheelR: number;
  wheelFracs: [number, number];
  top: [number, number][];
  green: [number, number][];
  greenWidth: number;
  pillars: number[];
  bed?: [number, number, number]; // [startFrac, endFrac, railY]
  head: 'round' | 'slim' | 'swept';
  headY: number;
  tail: 'bar' | 'pair';
  tailY: number;
  badge: 'crest' | 'oval';
  script: string;
  grilleH: number;
  ducktail?: number;
  roofRails?: boolean;
  sportCalipers?: boolean;
  livery?: boolean;
}

export interface CarMats {
  paint: THREE.Material;
  glass: THREE.Material;
  trim: THREE.Material;
  chrome: THREE.Material;
  head: THREE.Material;
  tail: THREE.Material;
}

export interface BuiltCar {
  wheels: { pivot: THREE.Group; tire: THREE.Object3D; front: boolean }[];
  roofY: number;
  frontZ: number;
  rearZ: number;
  exhaustY: number;
  headY: number;
}

const CAMRY_BODY: BodyDef = {
  length: 4.88,
  width: 1.84,
  bottomY: 0.3,
  wheelR: 0.34,
  wheelFracs: [0.18, 0.79],
  top: [
    [0, 0.5],
    [0.02, 0.66],
    [0.08, 0.74],
    [0.28, 0.84],
    [0.7, 0.9],
    [0.82, 0.94],
    [0.96, 0.92],
    [1.0, 0.8],
    [1.0, 0.5],
  ],
  green: [
    [0.28, 0.84],
    [0.42, 1.38],
    [0.66, 1.4],
    [0.84, 0.94],
  ],
  greenWidth: 0.82,
  pillars: [0.53],
  head: 'swept',
  headY: 0.7,
  tail: 'pair',
  tailY: 0.84,
  badge: 'oval',
  script: 'CAMRY',
  grilleH: 0.2,
};

export const CAR_BODIES: Record<CarModelId, BodyDef> = {
  porsche911: {
    length: 4.52,
    width: 1.86,
    bottomY: 0.27,
    wheelR: 0.35,
    wheelFracs: [0.17, 0.8],
    top: [
      [0, 0.48],
      [0.02, 0.6],
      [0.08, 0.7],
      [0.15, 0.72],
      [0.3, 0.8],
      [0.62, 0.86],
      [0.8, 0.84],
      [0.94, 0.76],
      [1.0, 0.64],
      [1.0, 0.42],
    ],
    green: [
      [0.3, 0.8],
      [0.45, 1.25],
      [0.58, 1.29],
      [0.7, 1.2],
      [0.9, 0.85],
    ],
    greenWidth: 0.78,
    pillars: [0.62],
    head: 'round',
    headY: 0.68,
    tail: 'bar',
    tailY: 0.72,
    badge: 'crest',
    script: 'CARRERA',
    grilleH: 0.12,
    ducktail: 0.95,
    sportCalipers: true,
  },
  supra: {
    length: 4.38,
    width: 1.86,
    bottomY: 0.27,
    wheelR: 0.35,
    wheelFracs: [0.17, 0.81],
    top: [
      [0, 0.42],
      [0.03, 0.58],
      [0.1, 0.66],
      [0.36, 0.8],
      [0.62, 0.84],
      [0.86, 0.86],
      [0.97, 0.84],
      [1.0, 0.7],
      [1.0, 0.42],
    ],
    green: [
      [0.37, 0.8],
      [0.52, 1.24],
      [0.66, 1.27],
      [0.87, 0.87],
    ],
    greenWidth: 0.78,
    pillars: [],
    head: 'slim',
    headY: 0.6,
    tail: 'pair',
    tailY: 0.76,
    badge: 'oval',
    script: 'SUPRA',
    grilleH: 0.16,
    ducktail: 0.98,
    sportCalipers: true,
  },
  camry: CAMRY_BODY,
  rav4: {
    length: 4.6,
    width: 1.86,
    bottomY: 0.42,
    wheelR: 0.38,
    wheelFracs: [0.17, 0.8],
    top: [
      [0, 0.6],
      [0.02, 0.84],
      [0.1, 0.96],
      [0.27, 1.03],
      [0.9, 1.08],
      [1.0, 1.04],
      [1.0, 0.6],
    ],
    green: [
      [0.27, 1.03],
      [0.4, 1.6],
      [0.88, 1.6],
      [0.97, 1.1],
    ],
    greenWidth: 0.84,
    pillars: [0.52, 0.76],
    head: 'swept',
    headY: 0.9,
    tail: 'pair',
    tailY: 0.96,
    badge: 'oval',
    script: 'RAV4',
    grilleH: 0.28,
    roofRails: true,
  },
  tacoma: {
    length: 5.39,
    width: 1.9,
    bottomY: 0.46,
    wheelR: 0.4,
    wheelFracs: [0.16, 0.79],
    top: [
      [0, 0.64],
      [0.02, 0.94],
      [0.08, 1.06],
      [0.28, 1.14],
      [1.0, 1.14],
      [1.0, 0.64],
    ],
    green: [
      [0.29, 1.14],
      [0.4, 1.76],
      [0.56, 1.78],
      [0.58, 1.18],
    ],
    greenWidth: 0.86,
    pillars: [0.46],
    bed: [0.6, 0.985, 1.14],
    head: 'swept',
    headY: 1.0,
    tail: 'pair',
    tailY: 0.98,
    badge: 'oval',
    script: 'TACOMA',
    grilleH: 0.34,
  },
  police: { ...CAMRY_BODY, script: 'REVERE PD', livery: true },
};

const sOf = (d: BodyDef, f: number) => -d.length / 2 + f * d.length;

function yAt(top: [number, number][], f: number): number {
  for (let i = 0; i < top.length - 1; i++) {
    const [f0, y0] = top[i];
    const [f1, y1] = top[i + 1];
    if (f1 > f0 && f >= f0 && f <= f1) {
      return y0 + ((f - f0) / (f1 - f0)) * (y1 - y0);
    }
  }
  return top[top.length - 1][1];
}

function fracAtY(top: [number, number][], y: number, fromRear: boolean): number {
  const pts = fromRear ? [...top].reverse() : top;
  for (let i = 0; i < pts.length - 1; i++) {
    const [f0, y0] = pts[i];
    const [f1, y1] = pts[i + 1];
    if (f0 === f1) continue;
    if (y >= Math.min(y0, y1) && y <= Math.max(y0, y1)) {
      const t = Math.abs(y1 - y0) < 1e-5 ? 0 : (y - y0) / (y1 - y0);
      return f0 + t * (f1 - f0);
    }
  }
  return fromRear ? 1 : 0;
}

function extrudeAcross(shape: THREE.Shape, width: number, bevel: number): THREE.BufferGeometry {
  const depth = Math.max(0.05, width - bevel * 2);
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel * 0.8,
    bevelSegments: 3,
    curveSegments: 14,
  });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-Math.PI / 2); // shape X → car length (Z), extrusion → car width (X)
  return g;
}

function bodyProfile(d: BodyDef): THREE.Shape {
  const sh = new THREE.Shape();
  const yb = d.bottomY;
  sh.moveTo(sOf(d, 0), yb);
  for (const [f, y] of d.top) sh.lineTo(sOf(d, f), y);
  sh.lineTo(sOf(d, 1), yb);

  const ar = d.wheelR + 0.09;
  const cy = d.wheelR;
  const a0 = Math.asin(THREE.MathUtils.clamp((yb - cy) / ar, -0.99, 0.99));
  for (const f of [d.wheelFracs[1], d.wheelFracs[0]]) {
    const cx = sOf(d, f);
    sh.lineTo(cx + ar * Math.cos(a0), yb);
    sh.absarc(cx, cy, ar, a0, Math.PI - a0, false);
  }
  sh.lineTo(sOf(d, 0), yb);
  sh.closePath();
  return sh;
}

function greenhouseProfile(d: BodyDef): THREE.Shape {
  const g = d.green;
  const sh = new THREE.Shape();
  sh.moveTo(sOf(d, g[0][0]), g[0][1] - 0.05);
  for (const [f, y] of g) sh.lineTo(sOf(d, f), y);
  sh.lineTo(sOf(d, g[g.length - 1][0]), g[g.length - 1][1] - 0.05);
  sh.closePath();
  return sh;
}

function glassQuad(
  s0: number,
  y0: number,
  s1: number,
  y1: number,
  hw: number,
  off: number
): THREE.BufferGeometry {
  const dx = s1 - s0;
  const dy = y1 - y0;
  const len = Math.hypot(dx, dy) || 1;
  const nz = -dy / len;
  const ny = dx / len;
  const a0 = 0.06;
  const a1 = 0.94;
  const sa = s0 + dx * a0 + nz * off;
  const ya = y0 + dy * a0 + ny * off;
  const sb = s0 + dx * a1 + nz * off;
  const yb = y0 + dy * a1 + ny * off;
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [-hw, ya, sa, hw, ya, sa, hw * 0.94, yb, sb, -hw * 0.94, yb, sb],
      3
    )
  );
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.computeVertexNormals();
  return g;
}

// ---------- Canvas badge / plate textures (cached) ----------
const texCache = new Map<string, THREE.CanvasTexture>();

function cachedTex(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D) => void) {
  const hit = texCache.get(key);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}

function crestTex() {
  return cachedTex('crest', 128, 160, (ctx) => {
    const shield = () => {
      ctx.beginPath();
      ctx.moveTo(14, 18);
      ctx.quadraticCurveTo(64, 2, 114, 18);
      ctx.lineTo(112, 92);
      ctx.quadraticCurveTo(108, 134, 64, 156);
      ctx.quadraticCurveTo(20, 134, 16, 92);
      ctx.closePath();
    };
    shield();
    ctx.fillStyle = '#d8b25a';
    ctx.fill();
    ctx.save();
    shield();
    ctx.clip();
    for (let i = 0; i < 6; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#b3121f' : '#141414';
      ctx.fillRect(i < 3 ? 18 : 66, 30 + (i % 3) * 18, 44, 18);
      ctx.fillRect(i < 3 ? 66 : 18, 96 + (i % 3) * 14, 44, 14);
    }
    ctx.fillStyle = '#e9c66c';
    ctx.fillRect(18, 86, 92, 10);
    ctx.fillRect(59, 30, 10, 110);
    ctx.beginPath();
    ctx.arc(64, 90, 18, 0, Math.PI * 2);
    ctx.fillStyle = '#f2d27a';
    ctx.fill();
    ctx.fillStyle = '#141414';
    ctx.fillRect(56, 80, 16, 20);
    ctx.restore();
    shield();
    ctx.lineWidth = 5;
    ctx.strokeStyle = '#8a6a22';
    ctx.stroke();
  });
}

function ovalTex() {
  return cachedTex('oval', 160, 112, (ctx) => {
    ctx.strokeStyle = '#eef2f6';
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.ellipse(80, 56, 72, 48, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(80, 38, 46, 18, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(80, 64, 17, 38, 0, 0, Math.PI * 2);
    ctx.stroke();
  });
}

function scriptTex(text: string) {
  return cachedTex(`script:${text}`, 512, 96, (ctx) => {
    ctx.font = 'italic 800 64px -apple-system, "Segoe UI", Helvetica, Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#5b636c';
    ctx.fillText(text, 258, 52);
    ctx.fillStyle = '#eef2f6';
    ctx.fillText(text, 256, 48);
  });
}

function plateTex(seed: string) {
  return cachedTex(`plate:${seed}`, 256, 128, (ctx) => {
    ctx.fillStyle = '#f7f7f4';
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = '#2a2a2a';
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 250, 122);
    ctx.fillStyle = '#c4161c';
    ctx.textAlign = 'center';
    ctx.font = 'italic 600 22px Georgia, serif';
    ctx.fillText('Massachusetts', 128, 30);
    ctx.font = '800 54px "Arial Narrow", Arial, sans-serif';
    ctx.fillText(seed, 128, 88);
    ctx.font = 'italic 500 14px Georgia, serif';
    ctx.fillText('The Spirit of America', 128, 116);
  });
}

function liveryTex() {
  return cachedTex('livery', 512, 128, (ctx) => {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, 512, 128);
    ctx.fillStyle = '#1e3a8a';
    ctx.fillRect(0, 98, 512, 14);
    ctx.font = '900 56px Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('REVERE POLICE', 256, 52);
  });
}

function decal(tex: THREE.Texture, w: number, h: number): THREE.Mesh {
  return new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, side: THREE.DoubleSide })
  );
}

/**
 * Builds a detailed real-car-style body into `parent` and returns anchors for lights & wheels.
 */
export function buildCarBody(parent: THREE.Group, d: BodyDef, m: CarMats, plate: string): BuiltCar {
  const L = d.length;
  const W = d.width;
  const yb = d.bottomY;

  // 1. Main body shell (real side silhouette, wheel arches cut in)
  const body = new THREE.Mesh(extrudeAcross(bodyProfile(d), W, 0.07), m.paint);
  body.castShadow = true;
  body.receiveShadow = true;
  parent.add(body);

  // Dark lower rocker / bumper trim
  const rocker = new THREE.Mesh(new THREE.BoxGeometry(W + 0.02, 0.1, L * 0.5), m.trim);
  rocker.position.set(0, yb + 0.03, (sOf(d, d.wheelFracs[0]) + sOf(d, d.wheelFracs[1])) / 2);
  parent.add(rocker);

  // 2. Greenhouse (cabin) in body color + inset glass
  const Wg = W * d.greenWidth;
  const cabin = new THREE.Mesh(extrudeAcross(greenhouseProfile(d), Wg, 0.05), m.paint);
  cabin.castShadow = true;
  parent.add(cabin);

  const g = d.green;
  let cs = 0;
  let cyy = 0;
  for (const [f, y] of g) {
    cs += sOf(d, f);
    cyy += y;
  }
  cs /= g.length;
  cyy /= g.length;
  const winShape = new THREE.Shape();
  let winMinY = Infinity;
  let winMaxY = -Infinity;
  g.forEach(([f, y], i) => {
    const s = cs + (sOf(d, f) - cs) * 0.86;
    const yy = cyy + (y - cyy) * 0.74 + 0.02;
    winMinY = Math.min(winMinY, yy);
    winMaxY = Math.max(winMaxY, yy);
    if (i === 0) winShape.moveTo(s, yy);
    else winShape.lineTo(s, yy);
  });
  winShape.closePath();
  const winGeom = new THREE.ShapeGeometry(winShape);
  winGeom.rotateY(-Math.PI / 2);
  for (const side of [-1, 1]) {
    const w = new THREE.Mesh(winGeom, m.glass);
    w.position.x = side * (Wg / 2 + 0.006);
    parent.add(w);
  }

  // Windshield + rear window
  const ws = new THREE.Mesh(
    glassQuad(sOf(d, g[0][0]), g[0][1], sOf(d, g[1][0]), g[1][1], Wg * 0.46, 0.012),
    m.glass
  );
  const n = g.length;
  const rw = new THREE.Mesh(
    glassQuad(sOf(d, g[n - 2][0]), g[n - 2][1], sOf(d, g[n - 1][0]), g[n - 1][1], Wg * 0.44, 0.012),
    m.glass
  );
  parent.add(ws, rw);

  // Door pillars
  const pillarH = Math.max(0.1, winMaxY - winMinY);
  for (const pf of d.pillars) {
    for (const side of [-1, 1]) {
      const p = new THREE.Mesh(new THREE.BoxGeometry(0.02, pillarH, 0.09), m.trim);
      p.position.set(side * (Wg / 2 + 0.012), (winMinY + winMaxY) / 2, sOf(d, pf));
      parent.add(p);
    }
  }

  const roofY = Math.max(...g.map((p) => p[1]));

  if (d.roofRails) {
    const rs = sOf(d, g[1][0]) + 0.1;
    const re = sOf(d, g[2][0]) - 0.05;
    for (const side of [-1, 1]) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, re - rs), m.trim);
      rail.position.set(side * Wg * 0.4, roofY + 0.06, (rs + re) / 2);
      parent.add(rail);
    }
  }

  if (d.bed) {
    const [bf0, bf1, railY] = d.bed;
    const bs = sOf(d, bf0);
    const be = sOf(d, bf1);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.84, be - bs), m.trim);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(0, railY + 0.075, (bs + be) / 2);
    parent.add(floor);
    const capRail = new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.7 });
    for (const side of [-1, 1]) {
      const r = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.04, be - bs), capRail);
      r.position.set(side * (W / 2 - 0.05), railY + 0.09, (bs + be) / 2);
      parent.add(r);
    }
  }

  if (d.ducktail !== undefined) {
    const lip = new THREE.Mesh(new THREE.BoxGeometry(W * 0.78, 0.06, 0.24), m.paint);
    lip.position.set(0, yAt(d.top, d.ducktail) + 0.05, sOf(d, d.ducktail));
    lip.rotation.x = -0.18;
    parent.add(lip);
  }

  // Mirrors
  for (const side of [-1, 1]) {
    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.12, 0.13), m.paint);
    mirror.position.set(side * (W / 2 + 0.08), g[0][1] + 0.1, sOf(d, g[0][0]) + 0.2);
    parent.add(mirror);
  }

  // 3. Front fascia: grille / intakes, lamps, badge, plate
  const frontZ = -L / 2 - 0.06;
  const frontTopY = d.top[0][1];
  const grille = new THREE.Mesh(new THREE.BoxGeometry(W * 0.62, d.grilleH, 0.05), m.trim);
  grille.position.set(0, yb + 0.08 + d.grilleH / 2, frontZ + 0.01);
  parent.add(grille);
  if (d.head === 'round') {
    for (const sx of [-0.34, 0.34]) {
      const intake = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.05), m.trim);
      intake.position.set(sx * W, yb + 0.12, frontZ + 0.01);
      parent.add(intake);
    }
  }

  const headF = d.head === 'round' ? 0.075 : fracAtY(d.top, d.headY, false);
  const headS = sOf(d, headF);
  const headLampY = d.head === 'round' ? yAt(d.top, headF) - 0.03 : d.headY;
  for (const side of [-1, 1]) {
    if (d.head === 'round') {
      const lampGeom = new THREE.CylinderGeometry(0.15, 0.15, 0.08, 22);
      lampGeom.rotateX(Math.PI / 2);
      const lamp = new THREE.Mesh(lampGeom, m.head);
      lamp.position.set(side * W * 0.33, headLampY, headS - 0.02);
      lamp.rotation.x = -0.55;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.155, 0.022, 8, 24), m.chrome);
      ring.position.copy(lamp.position);
      ring.rotation.x = -0.55;
      parent.add(lamp, ring);
    } else {
      const lamp = new THREE.Mesh(
        new THREE.BoxGeometry(d.head === 'slim' ? 0.48 : 0.5, d.head === 'slim' ? 0.07 : 0.13, 0.14),
        m.head
      );
      lamp.position.set(side * W * 0.32, headLampY, headS - 0.02);
      lamp.rotation.y = side * 0.2;
      parent.add(lamp);
    }
  }

  const badgeTex = d.badge === 'crest' ? crestTex() : ovalTex();
  const badge = decal(badgeTex, d.badge === 'crest' ? 0.12 : 0.2, d.badge === 'crest' ? 0.15 : 0.14);
  if (d.badge === 'crest') {
    // On the 911-style hood nose
    const bf = 0.06;
    badge.position.set(0, yAt(d.top, bf) + 0.012, sOf(d, bf));
    badge.rotation.x = -Math.PI / 2 + 0.5;
  } else {
    badge.position.set(0, yb + 0.08 + d.grilleH / 2, frontZ - 0.02);
  }
  badge.rotation.y = d.badge === 'crest' ? 0 : Math.PI;
  parent.add(badge);

  const frontPlate = decal(plateTex(plate), 0.32, 0.16);
  frontPlate.position.set(0, Math.max(yb + 0.1, Math.min(frontTopY - 0.1, yb + 0.12)), frontZ - 0.025);
  frontPlate.rotation.y = Math.PI;
  parent.add(frontPlate);

  // 4. Rear: tail lamps, plate, model script
  const rearZ = L / 2 + 0.06;
  const rearTopY = d.top[d.top.length - 2][1];
  const tailS = sOf(d, fracAtY(d.top, d.tailY, true)) + 0.03;
  if (d.tail === 'bar') {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(W * 0.86, 0.06, 0.06), m.tail);
    bar.position.set(0, d.tailY, tailS);
    parent.add(bar);
  }
  const tall = d.bed !== undefined;
  for (const side of [-1, 1]) {
    const tl = new THREE.Mesh(
      new THREE.BoxGeometry(tall ? 0.14 : 0.42, tall ? 0.42 : d.tail === 'bar' ? 0.1 : 0.13, 0.06),
      m.tail
    );
    tl.position.set(side * W * (tall ? 0.44 : 0.34), d.tailY, tailS);
    parent.add(tl);
  }

  const plateY = yb + 0.16;
  const rearPlate = decal(plateTex(plate), 0.32, 0.16);
  rearPlate.position.set(0, plateY, rearZ + 0.02);
  parent.add(rearPlate);

  const script = decal(scriptTex(d.script), 0.62, 0.12);
  script.position.set(0, Math.min(rearTopY - 0.05, plateY + 0.2), rearZ + 0.025);
  if (d.ducktail !== undefined || d.tail === 'bar') {
    script.position.y = Math.min(d.tailY - 0.12, rearTopY - 0.04);
    script.position.z = sOf(d, fracAtY(d.top, script.position.y, true)) + 0.05;
  }
  parent.add(script);

  // Police livery
  if (d.livery) {
    const lt = liveryTex();
    const z0 = sOf(d, 0.33);
    const z1 = sOf(d, 0.7);
    const y0 = yb + 0.14;
    const y1 = g[0][1] - 0.05;
    for (const side of [-1, 1]) {
      const geom = new THREE.PlaneGeometry(z1 - z0, y1 - y0);
      geom.rotateY(side < 0 ? -Math.PI / 2 : Math.PI / 2);
      const panel = new THREE.Mesh(geom, new THREE.MeshBasicMaterial({ map: lt }));
      panel.position.set(side * (W / 2 + 0.008), (y0 + y1) / 2, (z0 + z1) / 2);
      parent.add(panel);
    }
  }

  // 5. Wheels: tire + 5-spoke alloy + brake disc + caliper
  const r = d.wheelR;
  const tireG = new THREE.CylinderGeometry(r, r, 0.3, 26);
  tireG.rotateZ(Math.PI / 2);
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.9 });
  const barrelG = new THREE.CylinderGeometry(r * 0.66, r * 0.66, 0.31, 22);
  barrelG.rotateZ(Math.PI / 2);
  const barrelMat = new THREE.MeshStandardMaterial({ color: 0x2b2f35, roughness: 0.5, metalness: 0.6 });
  const spokeG = new THREE.BoxGeometry(0.035, r * 1.24, 0.075);
  const capG = new THREE.CylinderGeometry(r * 0.15, r * 0.15, 0.05, 14);
  capG.rotateZ(Math.PI / 2);
  const caliperMat = new THREE.MeshStandardMaterial({
    color: d.sportCalipers ? 0xd1121f : 0x5b6168,
    roughness: 0.4,
    metalness: 0.3,
  });

  const wheels: BuiltCar['wheels'] = [];
  for (const [f, front] of [
    [d.wheelFracs[0], true],
    [d.wheelFracs[1], false],
  ] as [number, boolean][]) {
    for (const side of [-1, 1]) {
      const pivot = new THREE.Group();
      pivot.position.set(side * (W / 2 - 0.17), r, sOf(d, f));
      const tire = new THREE.Mesh(tireG, tireMat);
      tire.castShadow = true;
      tire.add(new THREE.Mesh(barrelG, barrelMat));
      for (let k = 0; k < 5; k++) {
        const spoke = new THREE.Mesh(spokeG, m.chrome);
        spoke.position.x = side * 0.155;
        spoke.rotation.x = (k / 5) * Math.PI * 2;
        tire.add(spoke);
      }
      const cap = new THREE.Mesh(capG, m.chrome);
      cap.position.x = side * 0.165;
      tire.add(cap);
      pivot.add(tire);

      const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.07, r * 0.42, r * 0.34), caliperMat);
      caliper.position.set(side * 0.1, r * 0.3, -r * 0.3);
      pivot.add(caliper);

      parent.add(pivot);
      wheels.push({ pivot, tire, front });
    }
  }

  return { wheels, roofY, frontZ, rearZ, exhaustY: yb + 0.05, headY: headLampY };
}
