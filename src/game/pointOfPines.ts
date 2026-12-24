/**
 * Point of Pines landmarks, built by hand from photos (for reference only, none copied): the new Alden A. Mills fire
 * station from the builder's project photo, and the yacht club from the city assessor's street photo. The back and far
 * sides are in no photo and are kept plain.
 */
import * as THREE from 'three';
import type { BuildingData } from '../data/revereCity';
import { box, clapboardTexture, clear, front, landmarkMats, openFrame, right, left, win } from './landmarkBuildings';
import { brickTexture, finishTex, flagTexture, makeCanvas, put, pyramidRoof, slateTexture, texturedMat, type Frame, type HeroMats } from './landmarkKit';
import { edge, face, lid, outlineFrame, outward, pane, slab } from './outlineWalls';
import type { RoadClearanceGrid } from './spatialGrid';

/** Folding engine-bay door: four tall glass leaves in gray frames. */
function foldingDoor(): THREE.Texture {
  const [c, g] = makeCanvas(256, 256);
  g.fillStyle = '#7f8a93';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 4; i++) {
    for (const [y, h] of [[12, 112], [134, 110]]) {
      const x = i * 64 + 9;
      const t = g.createLinearGradient(0, y, 0, y + h);
      t.addColorStop(0, '#5d6a74');
      t.addColorStop(1, '#2d343b');
      g.fillStyle = t;
      g.fillRect(x, y, 46, h);
      g.fillStyle = 'rgba(226,190,120,0.22)';
      g.fillRect(x, y, 46, h * 0.45);
    }
    g.fillStyle = '#4c545b';
    g.fillRect(i * 64, 0, 2, 256);
  }
  return finishTex(c, false);
}

/** White lettering with nothing behind it. */
function lettering(lines: [string, number][]): THREE.Texture {
  const [c, g] = makeCanvas(512, 192);
  g.clearRect(0, 0, 512, 192);
  g.fillStyle = '#f0ede4';
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  let y = 8;
  for (const [text, size] of lines) {
    y += size;
    g.font = `600 ${size}px Georgia, "Times New Roman", serif`;
    g.fillText(text, 6, y, 500);
    y += size * 0.3;
  }
  return finishTex(c, false);
}

function flagpole(g: THREE.Object3D, trim: THREE.Material, x: number, z: number, h: number): void {
  put(g, new THREE.CylinderGeometry(0.05, 0.09, h, 8), trim, x, h / 2, z, 0, true);
  const flag = new THREE.MeshStandardMaterial({ map: flagTexture(), side: THREE.DoubleSide, roughness: 0.8 });
  put(g, new THREE.PlaneGeometry(2.1, 1.25), flag, x + 1.08, h - 0.85, z);
}

// ---------------------------------------------------------------------------
// Alden A. Mills fire station (2025): red brick, three bays of folding glass doors, raised wall with white letters
// ---------------------------------------------------------------------------
export function buildMillsFireStation(parent: THREE.Group, b: BuildingData, M: HeroMats): void {
  const k = landmarkMats(M);
  const brick = texturedMat(brickTexture('#94422f', '#ab6a56'), 0.88);
  const gray = new THREE.MeshStandardMaterial({ color: 0x8b949b, roughness: 0.55, metalness: 0.2 });
  const granite = new THREE.MeshStandardMaterial({ color: 0x9b9d9c, roughness: 0.85 });
  const coping = new THREE.MeshStandardMaterial({ color: 0x565c62, roughness: 0.6 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xb9bab6, roughness: 0.95 });
  const door = new THREE.MeshStandardMaterial({ map: foldingDoor(), roughness: 0.3 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x2b333b, roughness: 0.2 });
  const { g, deep, P } = outlineFrame(b, 2230, -2280);
  const out = outward(P);

  // The front runs along the driveway from corner 0 to corner 2; the Lynnway is on its right
  const f = edge(P[0], P[2], out);
  const LOW = 7.0;
  const HIGH = 8.7;
  const [a, c] = [9.3, 20.4];
  lid(g, P, roofMat, LOW - 0.3);
  P.forEach((p, i) => {
    if (i < 2) return;
    const w = edge(p, P[(i + 1) % P.length], out);
    const top = i === 2 || i === 3 ? 7.8 : LOW;
    face(g, w, brick, -deep, top);
    slab(g, w, coping, top - 0.02, top + 0.2, 0, 0.36);
    slab(g, w, granite, -deep, 0.75, 0.02, 0.12);
    const n = Math.floor(w.L / 4.2);
    for (let q = 0; q < n; q++) for (const y of [1.3, 4.7]) {
      const t = ((q + 0.5) * w.L) / n;
      slab(g, w, coping, y - 0.08, y + 1.38, 0.02, 0.08, t - 0.72, t + 0.72);
      pane(g, w, glass, y, y + 1.3, 0.07, t - 0.64, t + 0.64);
    }
  });

  // Left bay, then the taller wall with the name, then the office corner
  face(g, f, brick, -deep, LOW, 0, a);
  slab(g, f, coping, LOW - 0.02, LOW + 0.22, 0, 0.36, 0, a);
  slab(g, f, granite, -deep, 0.75, 0.02, 0.12, 0, 3);
  slab(g, f, brick, 4.65, HIGH, -0.05, 1.5, a, c);
  for (const [t0, t1] of [[a, a + 0.95], [c - 1.0, c]]) slab(g, f, brick, -deep, 4.7, -0.05, 1.5, t0, t1);
  slab(g, f, coping, HIGH - 0.02, HIGH + 0.2, -0.05, 1.6, a - 0.05, c + 0.05);
  slab(g, f, gray, -deep, 4.7, 0, 0.1, a, c);
  slab(g, f, coping, 4.6, 4.72, 0.3, 0.85, a + 0.9, c - 0.95);
  for (const [t0, t1] of [[3.6, 8.3], [a + 1.15, a + 5.45], [c - 5.35, c - 1.15]]) {
    slab(g, f, coping, -0.1, 4.45, 0.05, 0.1, t0 - 0.12, t1 + 0.12);
    pane(g, f, door, 0, 4.3, 0.13, t0, t1);
    for (const t of [t0 - 0.35, t1 + 0.35]) {
      const [x, z] = f.at(t, 1.5);
      put(g, new THREE.CylinderGeometry(0.11, 0.11, 1.0 + deep, 10), k.trim, x, (1.0 - deep) / 2, z, 0, true);
    }
  }
  const name = new THREE.MeshStandardMaterial({ map: lettering([['ALDEN A. MILLS', 30], ['POINT OF PINES', 30], ['FIRE STATION', 50]]), alphaTest: 0.4, roughness: 0.6 });
  pane(g, f, name, 5.45, 8.15, 0.72, a + 0.7, a + 7.9);
  for (const t of [a + 0.5, c - 0.5]) slab(g, f, k.black, 4.75, 5.0, 0.8, 0.2, t - 0.16, t + 0.16);
  // Office corner: the upper floor hangs over the lower one
  face(g, f, brick, -deep, 7.8, c, f.L);
  slab(g, f, granite, -deep, 0.75, 0.02, 0.12, c, f.L);
  slab(g, f, brick, 3.3, 7.8, 0.15, 0.8, c + 0.2, f.L);
  slab(g, f, coping, 7.78, 8.0, 0.1, 1.0, c, f.L + 0.1);
  for (const [y, off] of [[1.4, 0.05], [5.2, 0.58]]) {
    slab(g, f, coping, y - 0.08, y + 1.38, off - 0.03, 0.08, c + 1.4, c + 2.85);
    pane(g, f, glass, y, y + 1.3, off + 0.03, c + 1.48, c + 2.77);
  }
  // Gray screen around the machines on the roof
  const [sx, sz] = f.at(14, -11);
  const screen = put(g, new THREE.BoxGeometry(10, 1.9, 6), gray, sx, LOW + 0.65, sz, f.ry, true);
  screen.receiveShadow = false;
  // Concrete apron and the flag
  const [x0, z0] = f.at((2.6 + c) / 2, 3.6);
  const slabGeo = new THREE.PlaneGeometry(c - 2.6, 7);
  slabGeo.rotateX(-Math.PI / 2);
  put(g, slabGeo, k.stone, x0, 0.06, z0, f.ry);
  const [px, pz] = f.at(f.L - 2.2, 6.5);
  flagpole(g, k.trim, px, pz, 10);
  parent.add(g);
}

/** Front of the yacht club's awning: its name around a pennant, white on navy. */
function awningFront(): THREE.Texture {
  const [c, g] = makeCanvas(512, 512);
  g.fillStyle = '#1b2747';
  g.fillRect(0, 0, 512, 512);
  g.fillStyle = '#f4f3ee';
  g.textAlign = 'center';
  g.font = 'bold 46px Georgia, "Times New Roman", serif';
  g.save();
  g.translate(256, 256);
  const text = 'Point of Pines';
  [...text].forEach((ch, i) => {
    const t = (i - (text.length - 1) / 2) * 0.158;
    g.save();
    g.rotate(t);
    g.fillText(ch, 0, -172);
    g.restore();
  });
  g.restore();
  g.fillText('Yacht Club', 256, 236);
  g.fillStyle = '#b3262d';
  g.beginPath();
  g.moveTo(216, 118);
  g.lineTo(312, 146);
  g.lineTo(216, 176);
  g.fill();
  g.fillStyle = '#f4f3ee';
  g.fillRect(210, 112, 6, 74);
  g.beginPath();
  g.arc(240, 147, 11, 0, 7);
  g.fill();
  return finishTex(c, false);
}

// ---------------------------------------------------------------------------
// Point of Pines Yacht Club: plain white clapboard, gray hipped roof, shingled arch with a round navy awning
// ---------------------------------------------------------------------------
export function buildYachtClub(parent: THREE.Group, fr: Frame, M: HeroMats, roads: RoadClearanceGrid): void {
  const k = landmarkMats(M);
  const { g, deep } = openFrame(fr);
  const [X, Z] = [fr.width / 2 - 0.2, fr.depth / 2 - 0.2];
  const H = 6.3;
  const white = texturedMat(clapboardTexture('#efeeea'), 0.82);
  const shingle = texturedMat(slateTexture('#a3a7ab'), 0.9);
  const asphalt = texturedMat(slateTexture('#8b8e90'), 0.92);
  const navy = new THREE.MeshStandardMaterial({ color: 0x1b2747, roughness: 0.85, side: THREE.DoubleSide });
  const sign = new THREE.MeshStandardMaterial({ map: awningFront(), roughness: 0.85 });
  box(g, white, -X, X, 0.25, H, -Z, Z);
  box(g, k.stone, -X - 0.02, X + 0.02, -deep, 0.25, -Z - 0.02, Z + 0.02);
  box(g, k.trim, -X - 0.65, X + 0.65, H, H + 0.3, -Z - 0.65, Z + 0.65);
  put(g, pyramidRoof(X * 2 + 1.5, 3.9, Z * 2 + 1.5), asphalt, 0, H + 0.3, 0, 0, true);
  put(g, new THREE.CylinderGeometry(0.28, 0.28, 0.7, 10), k.black, 0, H + 4.2, 0);
  box(g, k.brick, X - 3.2, X - 2.4, H, H + 3.4, 1.5, 2.3);

  // The eave rises in a low curve over the shingled arch
  const brow = new THREE.Shape();
  brow.moveTo(-3.6, 0);
  brow.quadraticCurveTo(-1.9, 0.05, -1.1, 0.42);
  brow.quadraticCurveTo(0, 0.86, 1.1, 0.42);
  brow.quadraticCurveTo(1.9, 0.05, 3.6, 0);
  brow.closePath();
  put(g, new THREE.ExtrudeGeometry(brow, { depth: 2.4, bevelEnabled: false }), k.trim, 0, H + 0.28, Z - 1.7);
  const hood = new THREE.Shape();
  hood.moveTo(-2.3, 0);
  hood.lineTo(2.3, 0);
  hood.lineTo(2.3, H - 2.4);
  hood.absarc(0, H - 2.4, 2.3, 0, Math.PI, false);
  const recess = new THREE.ShapeGeometry(hood, 16);
  const uv = recess.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 2.4, uv.getY(i) / 2.4);
  put(g, recess, shingle, 0, 0, Z + 0.03);

  // Barrel awning on two posts
  const [r, y, d] = [2.3, 2.75, 2.6];
  const barrel = new THREE.CylinderGeometry(r, r, d, 20, 1, true, -Math.PI / 2, Math.PI);
  barrel.rotateX(Math.PI / 2);
  barrel.rotateZ(Math.PI);
  put(g, barrel, navy, 0, y, Z + d / 2, 0, true);
  put(g, new THREE.CircleGeometry(r, 24, 0, Math.PI), sign, 0, y, Z + d + 0.01);
  box(g, navy, -r, r, y - 0.28, y + 0.02, Z + d - 0.03, Z + d + 0.01, false);
  for (const x of [-r, r]) box(g, navy, x - 0.02, x + 0.02, y - 0.28, y, Z, Z + d, false);
  for (const x of [-r + 0.1, r - 0.1]) put(g, new THREE.CylinderGeometry(0.05, 0.05, y, 8), k.black, x, y / 2, Z + d - 0.1);
  box(g, k.black, -1.5, 1.5, 0.05, 2.45, Z, Z + 0.09, false);
  for (const x of [-1.55, -0.02, 1.5]) box(g, k.trim, x, x + 0.07, 0.05, 2.5, Z, Z + 0.13, false);
  if (clear(fr, roads, 0, Z + 3.4, 0.5)) box(g, k.stone, -2.6, 2.6, -deep, 0.08, Z, Z + 3.4, false);

  const f = front(g, Z);
  for (const x of [-5.6, 5.6]) {
    win(f, k.sash, null, x, 1.35, 1.5, 1.4);
    for (const q of [-1.02, 1.02]) box(g, k.black, x + q - 0.2, x + q + 0.2, 1.3, 2.8, Z, Z + 0.09, false);
  }
  for (const w of [right(g, X), left(g, -X)]) for (const z of [-6, -2, 2, 6]) win(w, k.sash, k.trim, z, 1.35, 1.2, 1.4);
  parent.add(g);
}

// ---------------------------------------------------------------------------
// Day center by the bridge, once the Mirage function hall: white-painted and red brick wing, cream siding, blue canopy
// ---------------------------------------------------------------------------
export function buildMirageHall(parent: THREE.Group, b: BuildingData, M: HeroMats): void {
  const k = landmarkMats(M);
  const brick = texturedMat(brickTexture('#7f4636', '#96685a'), 0.9);
  const cream = texturedMat(clapboardTexture('#e6dcc4'), 0.82);
  const coping = new THREE.MeshStandardMaterial({ color: 0x4a4744, roughness: 0.7 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x9c9b97, roughness: 0.95 });
  const blue = new THREE.MeshStandardMaterial({ color: 0x2b5788, roughness: 0.8 });
  const glass = new THREE.MeshStandardMaterial({ color: 0x2b333b, roughness: 0.2 });
  const { g, deep, P } = outlineFrame(b, 2290, -2525);
  const TALL = 7.6;
  const LOW = 4.4;
  const window = (w: ReturnType<typeof edge>, t: number, y: number, wide: number, high: number, off = 0): void => {
    slab(g, w, coping, y - 0.08, y + high + 0.08, off + 0.02, 0.08, t - wide / 2 - 0.08, t + wide / 2 + 0.08);
    pane(g, w, glass, y, y + high, off + 0.07, t - wide / 2, t + wide / 2);
  };

  // Two-story wing on the left
  const wing = [0, 1, 2, 3, 4, 5, 6, 7, 13].map((i) => P[i]);
  const wo = outward(wing);
  lid(g, wing, roofMat, TALL - 0.3);
  wing.forEach((p, i) => {
    const w = edge(p, wing[(i + 1) % wing.length], wo);
    const lobby = i === 8;
    if (!lobby) face(g, w, i === 0 ? k.whitewash : cream, -deep, TALL);
    slab(g, w, coping, TALL - 0.05, TALL + 0.18, 0, 0.34);
    if (i > 0 && !lobby && w.L > 6) for (let t = 2.5; t < w.L - 1; t += 4) for (const y of [1.2, 4.7]) window(w, t, y, 1.5, 1.3);
    if (!lobby) return;
    // Side toward the entrance: cream at the back, red brick by the parking lot
    const cut = w.L - 8.2;
    face(g, w, cream, -deep, TALL, 0, cut);
    face(g, w, brick, -deep, TALL, cut, w.L);
    slab(g, w, glass, 3.0, 6.9, 0.03, 0.08, w.L - 1.7, w.L - 0.7);
    for (const t of [1.4, 3.6, 5.8]) window(w, t, 4.9, 1.5, 1.35);
    // Low cream box beside the door
    slab(g, w, cream, -deep, 3.5, 1.2, 2.6, 2.4, cut - 0.3);
    slab(g, w, coping, 3.5, 3.62, 1.2, 2.7, 2.35, cut - 0.25);
    window(w, (2.4 + cut) / 2, 1.2, 1.7, 1.2, 2.5);
  });

  // One-story wing on the right with a taller box at its corner
  const hall = [7, 8, 9, 10, 11, 12, 13].map((i) => P[i]);
  const ho = outward(hall);
  lid(g, hall, roofMat, LOW - 0.2);
  hall.forEach((p, i) => {
    if (i === 6) return;
    const w = edge(p, hall[(i + 1) % hall.length], ho);
    face(g, w, cream, -deep, LOW);
    slab(g, w, coping, LOW - 0.05, LOW + 0.14, 0, 0.3);
    if (i !== 5) {
      for (let t = 3; t < w.L - 2; t += 5) window(w, t, 1.3, 1.6, 1.2);
      return;
    }
    slab(g, w, cream, -deep, TALL - 0.2, -3.4, 7.2, 1.0, 9.4);
    slab(g, w, coping, TALL - 0.2, TALL - 0.06, -3.4, 7.3, 0.95, 9.45);
    window(w, 3.4, 1.35, 3.0, 1.1, 0.2);
    for (const t of [5.7, 6.5, 7.5, 8.3]) window(w, t, 5.3, 0.6, 0.9, 0.2);
    // Entrance canopy in the corner between the wings
    const [a, c] = [w.L - 7.0, w.L - 0.4];
    slab(g, w, blue, 2.75, 4.15, 1.5, 3.0, a, c);
    slab(g, w, k.black, -0.05, 2.5, 0.05, 0.1, a + 1.2, c - 0.6);
    for (const t of [a + 0.2, (a + c) / 2, c - 0.2]) {
      const [x, z] = w.at(t, 2.85);
      put(g, new THREE.CylinderGeometry(0.1, 0.1, 2.8 + deep, 10), k.trim, x, (2.8 - deep) / 2, z, 0, true);
    }
    const script = new THREE.MeshStandardMaterial({ map: mirage(), alphaTest: 0.4, roughness: 0.6 });
    pane(g, w, script, 2.95, 3.95, 3.02, (a + c) / 2 - 1.3, (a + c) / 2 + 1.3);
  });
  parent.add(g);
}

function mirage(): THREE.Texture {
  const [c, g] = makeCanvas(256, 98);
  g.clearRect(0, 0, 256, 98);
  g.fillStyle = '#d8c58a';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'italic 600 66px "Brush Script MT", "Segoe Script", cursive';
  g.fillText('Mirage', 128, 50, 240);
  return finishTex(c, false);
}
