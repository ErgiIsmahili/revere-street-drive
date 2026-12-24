/**
 * Churches and civic buildings along Beach Street, built by hand from photos: the city assessor's street photos and
 * freely licensed ones on Wikimedia Commons. The photos are for reference only and none are copied here.
 *
 * Each building is drawn in its own frame: x to the right as you face it from the street, z toward the street, y up
 * from the ground. Plans follow the city's building outlines. Sides that no photo shows are kept plain.
 */
import * as THREE from 'three';
import {
  back, box, clapboardTexture, clear, collide, column, front, landmarkMats, left, openFrame, plaque, right, roof, win, type LandmarkMats, type Wall,
} from './landmarkBuildings';
import { finishTex, gablePrism, makeCanvas, put, pyramidRoof, slateTexture, brickTexture, texturedMat, tiledBox, type Frame, type HeroMats } from './landmarkKit';
import type { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';

type V2 = [number, number];

/** Clock with gold numbers on black. */
function clockTexture(): THREE.Texture {
  const [c, g] = makeCanvas(128, 128);
  g.fillStyle = '#1c1d1f';
  g.fillRect(0, 0, 128, 128);
  g.translate(64, 64);
  g.fillStyle = '#d9b45a';
  for (let i = 0; i < 12; i++) {
    g.save();
    g.rotate((i * Math.PI) / 6);
    g.fillRect(-3, -56, 6, 15);
    g.restore();
  }
  g.fillRect(-2.5, -38, 5, 40);
  g.save();
  g.rotate(1.9);
  g.fillRect(-3, -27, 6, 29);
  g.restore();
  return finishTex(c, false);
}

/** Upright boards, gray and weathered (2.4 m tile). */
function boardTexture(base: string): THREE.Texture {
  const [c, g] = makeCanvas(256, 256);
  for (let i = 0; i < 16; i++) {
    g.fillStyle = base;
    g.fillRect(i * 16, 0, 16, 256);
    g.fillStyle = `rgba(255,255,255,${0.04 + (i % 4) * 0.03})`;
    g.fillRect(i * 16, 0, 16, 256);
    g.fillStyle = 'rgba(30,32,34,0.45)';
    g.fillRect(i * 16, 0, 1.5, 256);
  }
  return finishTex(c, true);
}

function own() {
  const flat = (color: number, roughness = 0.75, metalness = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  return {
    redShingle: texturedMat(slateTexture('#651f29'), 0.88),
    creamShingle: texturedMat(slateTexture('#e9e1cb'), 0.86),
    grayShingle: texturedMat(slateTexture('#b9b7ba'), 0.88),
    asphalt: texturedMat(slateTexture('#565a5e'), 0.92),
    darkRoof: texturedMat(slateTexture('#3b3d42'), 0.92),
    white: texturedMat(clapboardTexture('#edebe6'), 0.8),
    cream: texturedMat(clapboardTexture('#e2d7c1'), 0.8),
    plum: texturedMat(brickTexture('#6b3b49', '#8a6470'), 0.88),
    maroon: texturedMat(brickTexture('#6a2f2c', '#7e5049'), 0.88),
    taupeBrick: texturedMat(brickTexture('#988b7d', '#a99d8f'), 0.88),
    boards: texturedMat(boardTexture('#96948b'), 0.9),
    grayBoard: texturedMat(clapboardTexture('#85857f'), 0.85),
    clock: new THREE.MeshStandardMaterial({ map: clockTexture(), roughness: 0.5 }),
    green: flat(0x24372e, 0.65),
    ivory: flat(0xefe8d6, 0.7),
    taupe: flat(0xc9b59e, 0.7),
    timber: flat(0x6e665a, 0.85),
    door: flat(0x5d2a1f, 0.6),
    bronze: flat(0x5f6462, 0.45, 0.6),
    paint: flat(0xf4f3ef, 0.65),
  };
}
let mine: ReturnType<typeof own> | null = null;
const kit = (): ReturnType<typeof own> => (mine ??= own());

/** Pointed window with a surround, on a wall. */
function lancet(w: Wall, glass: THREE.Material, trim: THREE.Material, along: number, y: number, wide: number, high: number): void {
  const shape = (ww: number, hh: number): THREE.ShapeGeometry => {
    const s = new THREE.Shape();
    const spring = hh - ww * 0.95;
    s.moveTo(-ww / 2, 0);
    s.lineTo(ww / 2, 0);
    s.lineTo(ww / 2, spring);
    s.quadraticCurveTo(ww / 2, hh - ww * 0.3, 0, hh);
    s.quadraticCurveTo(-ww / 2, hh - ww * 0.3, -ww / 2, spring);
    s.closePath();
    const flat = new THREE.ShapeGeometry(s, 6);
    const uv = flat.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / ww + 0.5, uv.getY(i) / hh);
    return flat;
  };
  const [ax, az] = w.at(along, 0.04);
  put(w.g, shape(wide + 0.3, high + 0.3), trim, ax, y - 0.12, az, w.ry);
  const [bx, bz] = w.at(along, 0.07);
  put(w.g, shape(wide, high), glass, bx, y, bz, w.ry);
}

/** Roof with a gable at each end: `ridge` 'z' runs back from the street, 'x' runs along it. Returns nothing; walls go up to y. */
function gabled(g: THREE.Object3D, wall: THREE.Material, cover: THREE.Material, edge: THREE.Material, x0: number, x1: number, z0: number, z1: number, y: number, rise: number, ridge: 'x' | 'z', over = 0.5): void {
  const h = new THREE.Group();
  h.position.set((x0 + x1) / 2, y, (z0 + z1) / 2);
  if (ridge === 'x') h.rotation.y = Math.PI / 2;
  const [w, l] = ridge === 'x' ? [z1 - z0, x1 - x0] : [x1 - x0, z1 - z0];
  put(h, gablePrism(w, rise, l), wall, 0, 0, 0, 0, true);
  const slope = Math.atan2(rise, w / 2);
  const L = Math.hypot(rise, w / 2) + over;
  for (const q of [-1, 1]) {
    const mid = (w / 2 + over * Math.cos(slope)) / 2;
    const m = put(h, tiledBox(L, 0.16, l + over * 2), cover, q * mid, rise - Math.tan(slope) * mid + 0.1, 0, 0, true);
    m.rotation.z = -q * slope;
    for (const e of [-1, 1]) {
      const b = put(h, new THREE.BoxGeometry(L, 0.34, 0.12), edge, q * mid, rise - Math.tan(slope) * mid - 0.06, e * (l / 2 + over - 0.04));
      b.rotation.z = -q * slope;
    }
  }
  g.add(h);
}

/** Triangle standing on a wall, for gable faces and pediments. */
function triangle(g: THREE.Object3D, m: THREE.Material, x: number, y: number, z: number, w: number, h: number, ry = 0): void {
  const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]);
  put(g, new THREE.ShapeGeometry(s), m, x, y, z, ry);
}

function rails(g: THREE.Object3D, m: THREE.Material, a: V2, b: V2, y: number, h = 0.85): void {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ry = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
  const [x, z] = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  for (const [yy, t] of [[y + h - 0.05, 0.1], [y + 0.12, 0.08]]) put(g, new THREE.BoxGeometry(L, t, 0.1), m, x, yy, z, ry);
  const n = Math.max(2, Math.round(L / 0.2));
  for (let i = 0; i <= n; i++) put(g, new THREE.BoxGeometry(0.05, h - 0.1, 0.05), m, a[0] + ((b[0] - a[0]) * i) / n, y + h / 2, a[1] + ((b[1] - a[1]) * i) / n, ry);
}

function steps(g: THREE.Object3D, m: THREE.Material, x0: number, x1: number, z: number, top: number, deep: number): void {
  const n = Math.max(1, Math.round(top / 0.17));
  for (let i = 0; i < n; i++) box(g, m, x0, x1, -deep, top - ((i + 1) * top) / (n + 1), z + i * 0.3, z + (i + 1) * 0.3, false);
}

// ---------------------------------------------------------------------------
// First Congregational Church: dark red shingles, a cream band, and a corner tower with four clocks
// ---------------------------------------------------------------------------
export function buildClockTowerChurch(parent: THREE.Group, fr: Frame, M: HeroMats): void {
  const k: LandmarkMats = landmarkMats(M);
  const o = kit();
  const { g, deep } = openFrame(fr);
  const [x0, x1, z0, z1] = [-6.35, 6.4, -16.4, 13.2];
  const H = 9.2;
  const base = 0.8;
  box(g, k.stone, x0 - 0.05, x1 + 0.05, -deep, base, z0 - 0.05, z1 + 0.05);
  box(g, o.redShingle, x0, x1, base, 7.4, z0, z1);
  box(g, o.redShingle, x0, x1, 7.4, H, z0, z1 - 0.3);
  box(g, o.creamShingle, x0, x1, 7.4, H, z1 - 0.3, z1);
  gabled(g, o.redShingle, o.asphalt, o.green, x0, x1, z0, z1, H, 5.0, 'z', 0.55);
  for (const y of [7.3, H - 0.05]) box(g, o.green, x0 - 0.08, x1 + 0.08, y, y + 0.16, z1 - 0.2, z1 + 0.09, false);
  // Teeth under the eaves
  for (const s of [-1, 1]) {
    const x = s < 0 ? x0 : x1;
    box(g, o.green, x - 0.1, x + 0.1, H - 0.5, H - 0.1, z0, z1, false);
    for (let z = z0 + 0.5; z < z1; z += 0.8) box(g, o.ivory, x - 0.14, x + 0.14, H - 0.95, H - 0.5, z, z + 0.3, false);
  }
  put(g, new THREE.CircleGeometry(0.5, 20), k.black, 0.4, H + 2.6, z1 + 0.03);
  for (const [x, h, w] of [[-0.9, 1.7, 0.95], [0.4, 2.3, 1.15], [1.7, 1.7, 0.95]]) {
    put(g, new THREE.BoxGeometry(w + 0.3, h + 0.3, 0.1), o.green, x, 5.1 + h / 2, z1 + 0.03);
    put(g, new THREE.PlaneGeometry(w, h), M.stained, x, 5.1 + h / 2, z1 + 0.1);
  }
  for (const w of [left(g, x0), right(g, x1)]) for (let i = 0; i < 6; i++) win(w, M.stained, o.ivory, z1 - 7.5 - i * 3.9, 2.4, 1.0, 4.1);
  for (const x of [-3.2, 0, 3.2]) win(back(g, z0), k.sash, o.ivory, x, 2.2, 1.1, 1.9);

  // Tower on the left corner
  const [tx, tz, t] = [-4.25, 14.3, 2.15];
  box(g, k.stone, tx - t - 0.05, tx + t + 0.05, -deep, base, tz - t, tz + t + 0.05);
  box(g, o.redShingle, tx - t, tx + t, base, 8.2, tz - t, tz + t);
  box(g, o.creamShingle, tx - t, tx + t, 8.2, 12.4, tz - t, tz + t);
  for (const y of [8.1, 12.3]) box(g, o.green, tx - t - 0.12, tx + t + 0.12, y, y + 0.22, tz - t - 0.12, tz + t + 0.12);
  const sides: [Wall, number][] = [[front(g, tz + t), tx], [left(g, tx - t), tz], [right(g, tx + t), tz], [back(g, tz - t), tx]];
  sides.forEach(([w, c], i) => {
    const rot = w.ry;
    const at = (a: number, out: number): V2 => w.at(c + a, out) as V2;
    if (i < 2) {
      const [ax, az] = at(0, 0.03);
      const tall = new THREE.Group();
      tall.position.set(ax, 0, az);
      tall.rotation.y = rot;
      put(tall, new THREE.BoxGeometry(1.35, 3.5, 0.1), o.green, 0, 4.1, 0);
      const head = new THREE.CylinderGeometry(0.675, 0.675, 0.1, 18);
      head.rotateX(Math.PI / 2);
      put(tall, head, o.green, 0, 5.85, 0);
      put(tall, new THREE.PlaneGeometry(1.0, 3.3), k.sashSmall, 0, 4.15, 0.06);
      put(tall, new THREE.CircleGeometry(0.5, 16, 0, Math.PI), k.sashSmall, 0, 5.8, 0.06);
      // Small gabled window higher up
      put(tall, new THREE.BoxGeometry(1.0, 0.7, 0.3), o.green, 0, 10.0, 0.05);
      put(tall, new THREE.PlaneGeometry(0.74, 0.5), k.black, 0, 10.0, 0.22);
      triangle(tall, o.green, 0, 10.35, 0.21, 1.4, 0.55);
      g.add(tall);
    }
    // Open belfry
    const [bx, bz] = at(0, 0.02);
    const bel = new THREE.Group();
    bel.position.set(bx, 12.5, bz);
    bel.rotation.y = rot;
    put(bel, new THREE.BoxGeometry(t * 2 + 0.1, 0.75, 0.1), o.redShingle, 0, 0.4, 0);
    rails(bel, o.ivory, [-t, 0.1], [t, 0.1], 0.05, 0.75);
    put(bel, new THREE.PlaneGeometry(2.6, 1.3), k.black, 0, 1.45, 0.01);
    const arch = new THREE.CircleGeometry(1.3, 18, 0, Math.PI);
    put(bel, arch, k.black, 0, 1.9, 0.01);
    put(bel, new THREE.TorusGeometry(1.42, 0.13, 6, 18, Math.PI), o.green, 0, 1.9, 0.05);
    for (const q of [-1, 1]) put(bel, new THREE.BoxGeometry(0.42, 3.3, 0.42), o.green, q * (t - 0.2), 1.65, -0.18);
    g.add(bel);
  });
  box(g, o.redShingle, tx - t + 0.25, tx + t - 0.25, 12.4, 15.7, tz - t + 0.25, tz + t - 0.25);
  box(g, o.green, tx - t - 0.35, tx + t + 0.35, 15.7, 16.0, tz - t - 0.35, tz + t + 0.35);
  // Roof flares out at the foot, then rises to a point, with a clock on each side
  put(g, pyramidRoof(t * 2 + 0.8, 2.6, t * 2 + 0.8), o.darkRoof, tx, 16.0, tz, 0, true);
  put(g, pyramidRoof(3.3, 7.2, 3.3), o.darkRoof, tx, 16.6, tz, 0, true);
  for (let i = 0; i < 4; i++) {
    const d = new THREE.Group();
    d.position.set(tx, 17.3, tz);
    d.rotation.y = (i * Math.PI) / 2;
    put(d, new THREE.BoxGeometry(1.5, 1.45, 1.5), o.green, 0, 0.35, 1.0);
    put(d, new THREE.CircleGeometry(0.62, 24), o.clock, 0, 0.35, 1.77);
    put(d, new THREE.TorusGeometry(0.66, 0.06, 6, 24), M.gold, 0, 0.35, 1.77);
    put(d, gablePrism(1.8, 0.75, 1.75), o.darkRoof, 0, 1.07, 0.98);
    g.add(d);
  }
  put(g, new THREE.CylinderGeometry(0.03, 0.05, 1.1, 6), k.black, tx, 24.2, tz);

  // Rounded corner on the right
  const [cx, cz, r] = [4.6, 13.4, 1.95];
  const round = new THREE.CylinderGeometry(r, r, 6.1 + deep, 18);
  const uv = round.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 5.1, (uv.getY(i) * (6.1 + deep)) / 2.4);
  put(g, round, o.redShingle, cx, (6.1 - deep) / 2, cz, 0, true);
  put(g, new THREE.CylinderGeometry(r + 0.14, r + 0.14, 0.5, 18), o.ivory, cx, 6.1, cz);
  put(g, new THREE.ConeGeometry(r + 0.45, 1.5, 18), o.asphalt, cx, 7.05, cz, 0, true);
  for (const a of [-0.35, 0.75]) win({ g, ry: a, at: (_, out) => [cx + Math.sin(a) * (r + out), cz + Math.cos(a) * (r + out)] }, k.sash, o.ivory, 0, 3.7, 0.95, 1.6);

  // Porch with a cream gable
  const [p0, p1, pz] = [-1.95, 2.5, 16.4];
  box(g, k.stone, p0, p1, -deep, 0.9, z1, pz);
  steps(g, k.stone, p0 + 0.5, p1 - 0.5, pz, 0.9, deep);
  for (const x of [p0 + 0.15, -0.6, 1.15, p1 - 0.15]) box(g, o.green, x - 0.1, x + 0.1, 0.9, 3.5, pz - 0.3, pz - 0.1);
  box(g, o.green, p0 - 0.1, p1 + 0.1, 3.5, 3.75, pz - 0.35, pz);
  for (const x of [p0 + 0.5, 0.25, p1 - 0.5]) put(g, new THREE.TorusGeometry(0.42, 0.06, 5, 12, Math.PI), o.ivory, x, 3.2, pz - 0.2);
  gabled(g, o.creamShingle, o.asphalt, o.green, p0, p1, z1, pz, 3.75, 1.75, 'z', 0.35);
  box(g, k.oak, -0.75, 1.3, 0.9, 3.2, z1, z1 + 0.12, false);
  box(g, k.black, 0.25, 0.3, 0.9, 3.2, z1 + 0.1, z1 + 0.15, false);
  rails(g, o.green, [p0 + 0.1, pz - 0.2], [-0.6, pz - 0.2], 0.9);
  rails(g, o.green, [1.15, pz - 0.2], [p1 - 0.1, pz - 0.2], 0.9);
  parent.add(g);
}

// ---------------------------------------------------------------------------
// First Baptist Church (now Source of Light Church): white clapboard, pointed windows, corner steeple
// ---------------------------------------------------------------------------
export function buildCornerSteepleChurch(parent: THREE.Group, fr: Frame, M: HeroMats, roads: RoadClearanceGrid): void {
  const k = landmarkMats(M);
  const o = kit();
  const { g, deep } = openFrame(fr);
  const B = 1.3;
  const H = 5.3;
  const X = 6.1;
  // Front hall by Beach Street, bigger hall behind it, flat annex at the back
  const halls: [number, number, number][] = [[2.6, 14, 5.4], [-9.8, 2.6, 5.9]];
  for (const [z0, z1, rise] of halls) {
    box(g, o.plum, -6.95, X + 0.04, -deep, B, z0 - 0.04, z1 + 0.04);
    box(g, o.white, -6.9, X, B, H, z0, z1);
    gabled(g, o.white, o.darkRoof, k.trim, -6.9, X, z0, z1, H, rise, 'x', 0.4);
  }
  box(g, o.white, -6.9, 5.2, -deep, 4.6, -14, -9.8);
  box(g, k.trim, -7.0, 5.3, 4.6, 4.8, -14.1, -9.8);
  const side = right(g, X);
  for (const [c, wide] of [[5.4, 0], [-3.6, 1]]) {
    lancet(side, M.stained, k.trim, c, 2.6, 1.05, 4.0);
    for (const q of [-1, 1]) {
      lancet(side, M.stained, k.trim, c + q * 1.35, 2.6, 0.75, 3.0);
      if (wide) for (const e of [3.1, 4.1]) lancet(side, M.stained, k.trim, c + q * e, 2.6, 0.62, 2.6);
    }
  }
  const beach = front(g, 14);
  for (const x of [-4.6, -3.3, 0.6, 1.9]) lancet(beach, M.stained, k.trim, x, 2.6, 0.85, 3.0);
  for (const z of [11, 8, 5, -1, -4, -7]) win(left(g, -6.9), k.sash, k.trim, z, 2.6, 1.0, 2.1);

  // Steeple
  const [tx, tz, t] = [4.75, 9.45, 2.05];
  box(g, o.plum, tx - t - 0.05, tx + t + 0.05, -deep, B, tz - t - 0.05, tz + t + 0.05);
  box(g, o.white, tx - t, tx + t, B, 11.2, tz - t, tz + t);
  box(g, k.trim, tx - t - 0.12, tx + t + 0.12, 11.1, 11.35, tz - t - 0.12, tz + t + 0.12);
  put(g, pyramidRoof(t * 2 + 0.45, 7.6, t * 2 + 0.45), o.darkRoof, tx, 11.35, tz, 0, true);
  for (let i = 0; i < 4; i++) {
    const d = new THREE.Group();
    d.position.set(tx, 12.3, tz);
    d.rotation.y = (i * Math.PI) / 2;
    put(d, new THREE.BoxGeometry(0.95, 1.7, 1.4), o.paint, 0, 0.75, 1.35);
    put(d, new THREE.PlaneGeometry(0.6, 1.3), k.black, 0, 0.75, 2.07);
    put(d, gablePrism(1.25, 0.95, 1.9), o.darkRoof, 0, 1.6, 1.25);
    g.add(d);
  }
  win(right(g, tx + t), M.stained, k.trim, tz, 4.4, 1.5, 0.95);

  // Corner door up the steps, under a small awning
  const door = front(g, tz + t);
  const [dx, dz] = door.at(5.75, 0.05);
  put(g, new THREE.BoxGeometry(1.3, 2.7, 0.1), k.black, dx, B + 1.35, dz);
  box(g, o.plum, 4.75, 7.0, -deep, B, tz + t, 13.2);
  steps(g, o.plum, 4.85, 6.9, 13.2, B, deep);
  const shade = put(g, new THREE.BoxGeometry(2.1, 0.06, 1.5), o.paint, 5.75, B + 3.15, tz + t + 0.7, 0, true);
  shade.rotation.x = 0.5;
  // Lean-to with double doors on Library Street
  box(g, o.white, X, X + 0.75, -deep, 3.3, 3.2, 7.2);
  box(g, k.trim, X, X + 0.95, 3.3, 3.45, 3.1, 7.3);
  put(g, new THREE.BoxGeometry(0.08, 2.1, 0.95), o.maroon, X + 0.78, 1.15, 6.2);
  box(g, o.paint, X, X + 0.1, 0.1, 2.5, -0.6, 2.0, false);
  // Sign board by the corner
  if (clear(fr, roads, 9.6, 11.5, 0.6)) {
    for (const z of [10.3, 12.7]) box(g, o.paint, 8.55, 8.67, -1, 2.0, z - 0.06, z + 0.06);
    plaque(g, 'SOURCE OF LIGHT CHURCH', 8.7, 1.45, 11.5, 2.5, 0.42, '#f2f2ee', '#24508f', Math.PI / 2, 'system-ui, sans-serif');
    box(g, o.paint, 8.56, 8.66, 0.8, 1.9, 10.2, 12.8);
  }
  parent.add(g);
}

// ---------------------------------------------------------------------------
// Immaculate Conception Church: low wide gable of gray boards over stone, timber porch, slim spire, old bell outside
// ---------------------------------------------------------------------------
export function buildImmaculateConception(parent: THREE.Group, fr: Frame, M: HeroMats, roads: RoadClearanceGrid, collider: SpatialColliderGrid): void {
  const k = landmarkMats(M);
  const o = kit();
  const { g, deep } = openFrame(fr);
  const cx = -3.85;
  const H = 4.3;
  const [x0, x1] = [-13.1, 5.4];
  // Nave from the street to the back, and wings to both sides
  box(g, k.field, x0, x1, -deep, H, 8.9, 18.3);
  box(g, o.grayBoard, -22.3, 22.4, -deep, H, -6.7, 7.4);
  box(g, o.grayBoard, -12.9, 5.2, -deep, H, -18.2, -6.7);
  gabled(g, o.boards, o.asphalt, o.timber, x0, x1, -18.2, 18.3, H, 7.6, 'z', 0.9);
  gabled(g, o.boards, o.asphalt, o.timber, -22.3, 22.4, -6.7, 7.4, H, 6.2, 'x', 0.8);
  const f = 18.3;
  box(g, o.timber, x0 - 0.1, x1 + 0.1, H - 0.1, H + 0.12, f - 0.1, f + 0.12, false);
  // Diamond window in the point
  const d = put(g, new THREE.PlaneGeometry(1.5, 1.5), k.black, cx, H + 5.3, f + 0.04);
  d.rotation.z = Math.PI / 4;
  for (const [sx, sz] of [[0.8, 1], [-0.8, 1], [0.8, -1], [-0.8, -1]]) {
    const e = put(g, new THREE.BoxGeometry(1.75, 0.14, 0.08), o.timber, cx + sx * 0.7, H + 5.3 + sz * 0.55, f + 0.06);
    e.rotation.z = -Math.sign(sx) * sz * (Math.PI / 4);
  }
  // Timber porch on stone piers over dark wooden doors
  const pz = f + 3.6;
  for (const s of [-1, 1]) {
    box(g, k.field, cx + s * 4.1 - 0.75, cx + s * 4.1 + 0.75, -deep, H, f, pz);
    put(g, new THREE.BoxGeometry(0.28, 2.1, 0.28), o.timber, cx + s * 1.75, H + 0.95, pz - 0.2).rotation.z = s * 0.75;
  }
  box(g, o.timber, cx - 5, cx + 5, H, H + 0.3, pz - 0.35, pz - 0.05);
  box(g, o.timber, cx - 0.14, cx + 0.14, H + 0.3, H + 3.6, pz - 0.33, pz - 0.07);
  triangle(g, k.black, cx, H + 0.3, pz - 0.6, 8.6, 3.6);
  const slope = Math.atan2(4.1, 5.0);
  for (const s of [-1, 1]) {
    const r = put(g, tiledBox(6.9, 0.16, 4.2), o.asphalt, cx + s * 2.68, H + 2.2, f + 1.8, 0, true);
    r.rotation.z = -s * slope;
    const e = put(g, new THREE.BoxGeometry(6.9, 0.42, 0.24), o.timber, cx + s * 2.68, H + 2.0, pz + 0.02);
    e.rotation.z = -s * slope;
  }
  box(g, o.door, cx - 3.3, cx + 3.3, 0, 3.3, f, f + 0.14, false);
  for (let i = -3; i <= 3; i++) box(g, k.black, cx + i * 0.94 - 0.03, cx + i * 0.94 + 0.03, 0, 3.3, f + 0.12, f + 0.17, false);
  for (const y of [0.9, 1.9]) box(g, o.timber, cx - 3.3, cx + 3.3, y, y + 0.05, f + 0.12, f + 0.17, false);
  box(g, k.stone, x0 + 1.5, x1 - 1.5, -deep, 0.05, f, f + 5.5, false);
  // Windows along the wings
  for (const x of [-20, -17.4, -14.8, 8.2, 11, 13.8, 16.6, 19.4]) {
    win(front(g, 7.4), M.stained, o.timber, x, 1.2, 1.2, 2.3);
    win(back(g, -6.7), M.stained, o.timber, x, 1.2, 1.2, 2.3);
  }
  // Spire over the crossing
  const [sx, sz] = [cx + 1.6, 1.5];
  box(g, o.timber, sx - 1.3, sx + 1.3, 9.5, 13.2, sz - 1.3, sz + 1.3);
  for (let y = 11.7; y < 13; y += 0.35) box(g, k.black, sx - 1.36, sx + 1.36, y, y + 0.12, sz - 1.36, sz + 1.36, false);
  put(g, pyramidRoof(3.1, 1.3, 3.1), o.darkRoof, sx, 13.2, sz, 0, true);
  put(g, new THREE.ConeGeometry(0.75, 9.5, 8), o.bronze, sx, 18.6, sz, 0, true);
  box(g, o.bronze, sx - 0.05, sx + 0.05, 23.2, 25.0, sz - 0.05, sz + 0.05);
  box(g, o.bronze, sx - 0.45, sx + 0.45, 24.2, 24.32, sz - 0.05, sz + 0.05);

  // The old bell on a round stone base
  const [bx, bz] = [cx - 6.2, f + 7.5];
  if (clear(fr, roads, bx, bz, 2.5)) {
    put(g, new THREE.CylinderGeometry(1.5, 1.6, 0.6 + 1, 20), k.field, bx, -0.2, bz, 0, true);
    const profile: V2[] = [[0, 1.75], [0.34, 1.72], [0.52, 1.5], [0.58, 1.1], [0.68, 0.6], [0.95, 0.18], [1.1, 0]];
    put(g, new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 24), o.bronze, bx, 0.6, bz, 0, true);
    collide(collider, fr, bx - 1.4, bx + 1.4, bz - 1.4, bz + 1.4, 'Church bell');
  }
  parent.add(g);
}

// ---------------------------------------------------------------------------
// Old rectory, now the city's history museum: cream clapboards, two rounded bays three storeys tall
// ---------------------------------------------------------------------------
export function buildOldRectory(parent: THREE.Group, fr: Frame, M: HeroMats): void {
  const k = landmarkMats(M);
  const o = kit();
  const { g, deep } = openFrame(fr);
  const [x0, x1, z0, z1] = [-7.2, 7.2, -1.9, 11.2];
  const B = 1.15;
  const H = 10.6;
  box(g, o.maroon, x0 - 0.06, x1 + 0.06, -deep, B, z0, z1 + 0.06);
  box(g, o.cream, x0, x1, B, H, z0, z1);
  roof(g, k.slate, x0, x1, z0, z1, H + 0.35, 3.5, 0.6);
  box(g, o.taupe, x0 - 0.55, x1 + 0.55, H, H + 0.36, z0 - 0.55, z1 + 0.55);
  const belts = [4.35, 7.65];
  for (const y of belts) box(g, o.taupe, x0 - 0.06, x1 + 0.06, y, y + 0.16, z0 - 0.06, z1 + 0.06, false);

  // Rounded bays
  const r = 2.75;
  for (const s of [-1, 1]) {
    const x = s * 4.3;
    const z = z1 - 1.2;
    put(g, new THREE.CylinderGeometry(r + 0.05, r + 0.05, B + deep, 28), o.maroon, x, (B - deep) / 2, z);
    const c = new THREE.CylinderGeometry(r, r, H - B, 28);
    const uv = c.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 7.2, uv.getY(i) * ((H - B) / 2.4));
    put(g, c, o.cream, x, (B + H) / 2, z, 0, true);
    for (const y of belts) put(g, new THREE.CylinderGeometry(r + 0.07, r + 0.07, 0.16, 28), o.taupe, x, y + 0.08, z);
    put(g, new THREE.CylinderGeometry(r + 0.6, r + 0.45, 0.42, 28), o.taupe, x, H + 0.18, z, 0, true);
    for (let i = 0; i <= 14; i++) {
      const a = -1.75 + (i * 3.5) / 14;
      put(g, new THREE.BoxGeometry(0.09, 0.8, 0.09), o.taupe, x + Math.sin(a) * (r + 0.25), H + 0.78, z + Math.cos(a) * (r + 0.25), a);
    }
    const ring = new THREE.TorusGeometry(r + 0.25, 0.09, 6, 30, 3.5);
    ring.rotateZ(Math.PI / 2 - 1.75);
    ring.rotateX(Math.PI / 2);
    put(g, ring, o.taupe, x, H + 1.2, z);
    const low = ring.clone();
    put(g, low, o.taupe, x, H + 0.48, z);
    for (let fl = 0; fl < 3; fl++) for (const a of [-0.45 * s - 0.12 * s, 0.55 * s]) {
      win({ g, ry: a, at: (_, out) => [x + Math.sin(a) * (r + out), z + Math.cos(a) * (r + out)] }, k.sash, k.trim, 0, B + 0.75 + fl * 3.2, 1.0, 1.85);
    }
  }
  // Middle: door with side lights, then three windows on each floor above
  const mid = front(g, z1);
  put(g, new THREE.BoxGeometry(2.6, 2.75, 0.14), k.trim, 0, B + 1.4, z1 + 0.04);
  put(g, new THREE.BoxGeometry(1.05, 2.15, 0.1), o.paint, 0, B + 1.1, z1 + 0.12);
  put(g, new THREE.PlaneGeometry(0.72, 1.3), k.black, 0, B + 1.45, z1 + 0.18);
  for (const s of [-1, 1]) put(g, new THREE.PlaneGeometry(0.42, 1.9), k.black, s * 0.92, B + 1.15, z1 + 0.13);
  put(g, new THREE.PlaneGeometry(2.2, 0.42), k.black, 0, B + 2.45, z1 + 0.13);
  for (const y of [B + 3.95, B + 7.15]) {
    for (const [x, w] of [[-0.95, 0.55], [0, 0.95], [0.95, 0.55]]) win(mid, k.sash, k.trim, x, y, w, 1.8);
  }
  triangle(g, k.trim, 0, B + 6.05, z1 + 0.12, 2.6, 0.6);

  // Portico with clusters of three columns, a railed balcony on top
  const [pz, py] = [z1 + 3.1, B + 3.0];
  box(g, o.taupe, -2.6, 2.6, -deep, B, z1, pz + 0.2);
  steps(g, k.stone, -1.35, 1.35, pz + 0.2, B, deep);
  for (const s of [-1, 1]) {
    for (const [dx, dz] of [[0, 0], [-0.42, 0], [0, -0.42]]) column(g, k.trim, s * (2.2 + dx * 1), pz - 0.15 + dz, B, py - 0.05, 0.16);
    const cheek = put(g, new THREE.BoxGeometry(0.22, 1.0, 2.5), o.taupe, s * 1.5, 0.75, pz + 1.3, 0, true);
    cheek.rotation.x = 0.5;
    rails(g, o.taupe, [s * 2.35, z1 + 0.1], [s * 2.35, pz], py + 0.55);
  }
  box(g, k.trim, -2.65, 2.65, py - 0.05, py + 0.55, z1, pz + 0.12);
  rails(g, o.taupe, [-2.35, pz], [2.35, pz], py + 0.55);
  for (const x of [-2.35, -1.6, 1.6, 2.35]) box(g, o.taupe, x - 0.12, x + 0.12, py + 0.55, py + 1.6, pz - 0.12, pz + 0.12);

  // Twin dormers, chimneys
  for (const x of [-1.15, 1.15]) {
    box(g, o.cream, x - 0.95, x + 0.95, H + 0.4, H + 2.4, z1 - 2.6, z1 - 0.4);
    win(front(g, z1 - 0.4), k.sash, k.trim, x, H + 0.85, 1.25, 1.2);
    put(g, pyramidRoof(2.3, 0.75, 2.9), k.copper, x, H + 2.4, z1 - 1.5, 0, true);
  }
  for (const x of [-5.1, 5.1]) {
    box(g, k.darkBrick, x - 0.5, x + 0.5, H, H + 4.6, 4.3, 5.6);
    box(g, k.darkBrick, x - 0.58, x + 0.58, H + 4.2, H + 4.45, 4.2, 5.7);
  }
  for (const w of [left(g, x0), right(g, x1)]) for (let fl = 0; fl < 3; fl++) for (const z of [0.3, 3.2, 6.1]) win(w, k.sash, k.trim, z, B + 0.75 + fl * 3.2, 1.05, 1.85);

  // Back wing with a gable, and its side porches
  box(g, o.maroon, -4.75, 4.15, -deep, B, -12, z0);
  box(g, o.cream, -4.7, 4.1, B, 7.4, -12, z0);
  gabled(g, o.cream, k.slate, o.taupe, -4.7, 4.1, -12, z0, 7.4, 3.0, 'z', 0.4);
  for (const w of [left(g, -4.7), right(g, 4.1)]) for (const y of [B + 0.8, B + 3.9]) for (const z of [-10, -7, -4]) win(w, k.sash, k.trim, z, y, 1.0, 1.7);
  for (const y of [B + 0.8, B + 3.9]) for (const x of [-2.4, 1.8]) win(back(g, -12), k.sash, k.trim, x, y, 1.0, 1.7);
  win(back(g, -12), k.sash, k.trim, -0.3, 8.2, 0.9, 1.3);
  for (const s of [-1, 1]) {
    const x = s < 0 ? -4.7 : 4.1;
    const [a, b] = [Math.min(x, x + s * 2.1), Math.max(x, x + s * 2.1)];
    box(g, o.taupe, a, b, -deep, B, -9, -2.6);
    box(g, k.trim, a, b, B + 2.7, B + 3.0, -9.1, -2.5);
    for (const z of [-8.8, -5.8, -2.8]) column(g, k.trim, x + s * 1.9, z, B, B + 2.7, 0.14);
    rails(g, o.taupe, [x + s * 2, -8.8], [x + s * 2, -2.8], B);
  }
  parent.add(g);
}

// ---------------------------------------------------------------------------
// 1710 meetinghouse, now offices: gray shingles, arched windows, big brackets, painted brick below
// ---------------------------------------------------------------------------
export function buildOldMeetinghouse(parent: THREE.Group, fr: Frame, M: HeroMats): void {
  const k = landmarkMats(M);
  const o = kit();
  const { g, deep } = openFrame(fr);
  const [zb, zf] = [-5.7, 5.7];
  const [m0, m1, H] = [-6.4, 7.0, 9.6];
  box(g, o.taupeBrick, m0, m1, -deep, 3.1, zb, zf);
  box(g, o.grayShingle, m0, m1, 3.1, H, zb, zf);
  box(g, o.ivory, m0 - 0.05, m1 + 0.05, 3.05, 3.2, zb - 0.06, zf + 0.06, false);
  gabled(g, o.grayShingle, o.darkRoof, o.ivory, m0, m1, zb, zf, H, 3.1, 'x', 0.75);
  for (const w of [front(g, zf), back(g, zb)]) {
    for (const x of [-5.0, -2.4, 3.0, 5.6]) win(w, k.sash, o.ivory, x, 0.6, 1.15, 1.95);
    win(w, k.sashPair, o.ivory, 0.3, 0.6, 1.95, 1.95);
    for (const x of [-3.1, 0.3, 3.7]) {
      win(w, k.sash, o.ivory, x, 4.4, 1.1, 1.2);
      const [ax, az] = w.at(x, 0.03);
      const arch = new THREE.Group();
      arch.position.set(ax, 6.75, az);
      arch.rotation.y = w.ry;
      put(arch, new THREE.BoxGeometry(1.45, 1.5, 0.08), o.ivory, 0, 0.7, 0);
      put(arch, new THREE.CircleGeometry(0.725, 16, 0, Math.PI), o.ivory, 0, 1.45, 0.04);
      put(arch, new THREE.PlaneGeometry(1.08, 1.4), k.sash, 0, 0.75, 0.06);
      put(arch, new THREE.CircleGeometry(0.54, 16, 0, Math.PI), k.sashSmall, 0, 1.44, 0.06);
      g.add(arch);
    }
    for (const x of [-6.2, -4.6, -3.9, -1.6, -0.6, 1.3, 2.4, 4.9, 6.0, 6.8]) {
      const [bx, bz] = w.at(x, 0.24);
      const b = put(g, new THREE.BoxGeometry(0.16, 1.0, 0.2), o.grayShingle, bx, H - 0.6, bz, w.ry);
      b.rotateX(-0.45);
    }
  }
  // Lower wing with a steep roof
  box(g, o.grayShingle, -11.9, m0, -deep, 6.9, -4.6, 4.9);
  box(g, o.ivory, -11.95, m0, 3.3, 3.45, -4.65, 4.95, false);
  roof(g, o.darkRoof, -11.9, m0 + 1.5, -4.6, 4.9, 6.9, 3.2, 0.35);
  for (const w of [front(g, 4.9), back(g, -4.6)]) for (const y of [0.8, 4.2]) win(w, k.sashPair, o.ivory, -9.2, y, 1.9, 1.95);
  for (const z of [-2.2, 2.2]) for (const y of [0.8, 4.2]) win(left(g, -11.9), k.sash, o.ivory, z, y, 1.05, 1.9);
  // Flat wing at the other end, a hipped corner porch and the tall chimney
  box(g, o.grayShingle, m1, 11.9, -deep, 8.4, -3.4, zf);
  box(g, o.ivory, m1, 12.05, 8.4, 8.6, -3.5, zf + 0.12);
  for (const z of [-1.4, 2.6]) win(right(g, 11.9), k.sash, o.ivory, z, 5.0, 1.1, 1.9);
  box(g, o.grayShingle, m1, 11.4, -deep, 3.4, zb, -3.4);
  roof(g, o.darkRoof, m1, 11.4, zb, -2.4, 3.4, 1.7, 0.3);
  win(right(g, 11.4), k.sash, o.ivory, -4.6, 0.9, 1.0, 1.8);
  win(back(g, zb), k.sash, o.ivory, 9.4, 0.9, 1.1, 1.8);
  box(g, k.darkBrick, 7.2, 8.3, -deep, 14.2, -1.6, -0.4);
  parent.add(g);
}

// ---------------------------------------------------------------------------
// Funeral home: one-storey brick with a white columned drive-through and a cupola
// ---------------------------------------------------------------------------
export function buildFuneralHome(parent: THREE.Group, fr: Frame, M: HeroMats, roads: RoadClearanceGrid): void {
  const k = landmarkMats(M);
  const o = kit();
  const { g, deep } = openFrame(fr);
  const H = 3.9;
  const wing = (x0: number, x1: number, z0: number, z1: number, rise: number): void => {
    box(g, k.orangeBrick, x0, x1, -deep, H, z0, z1);
    box(g, o.paint, x0 - 0.35, x1 + 0.35, H, H + 0.26, z0 - 0.35, z1 + 0.35);
    roof(g, o.asphalt, x0, x1, z0, z1, H + 0.26, rise, 0.45);
  };
  wing(-10.4, 1.7, -5.3, 11.6, 2.4);
  wing(1.7, 8.5, -5.3, 8.9, 2.0);
  // The older house behind
  box(g, o.white, -4, 8.6, -deep, 6.6, -18.3, -5.3);
  roof(g, o.darkRoof, -4, 8.6, -18.3, -5.3, 6.6, 3.0, 0.5);
  box(g, o.paint, 0.4, 4.2, 6.7, 8.4, -8.2, -5.6);
  win(front(g, -5.6), k.sashPair, null, 2.3, 7.1, 2.2, 0.95);
  for (const w of [left(g, -4), right(g, 8.6)]) for (const z of [-16, -12.5, -9]) for (const y of [1, 4]) win(w, k.sash, o.paint, z, y, 1.0, 1.6);

  // Arched white windows with shutters on the front
  const arched = (x: number, z: number): void => {
    put(g, new THREE.BoxGeometry(3.5, 2.5, 0.12), o.paint, x, 1.75, z + 0.04);
    put(g, new THREE.CircleGeometry(1.0, 18, 0, Math.PI), o.paint, x, 2.98, z + 0.11);
    for (const [dx, w] of [[-1.25, 0.7], [0, 1.45], [1.25, 0.7]]) put(g, new THREE.PlaneGeometry(w, 2.1), M.warmWindow, x + dx, 1.75, z + 0.12);
    for (const s of [-1, 1]) box(g, o.paint, x + s * 2.05 - 0.28, x + s * 2.05 + 0.28, 0.6, 2.95, z, z + 0.1, false);
  };
  arched(-7.5, 11.6);
  arched(5.1, 8.9);
  for (const z of [6, 1]) win(left(g, -10.4), k.sash, o.paint, z, 1.0, 1.2, 1.9);

  // Drive-through
  const [p0, p1, pz0, pz1] = [-5.2, 2.4, 11.6, 18.3];
  for (const x of [p0 + 0.35, p1 - 0.35]) for (const z of [pz1 - 0.4, pz1 - 1.3, pz0 + 1.2]) column(g, o.paint, x, z, 0, 3.5, 0.24);
  box(g, o.paint, p0 - 0.2, p1 + 0.2, 3.5, 4.1, pz0, pz1 + 0.15);
  gabled(g, o.paint, o.asphalt, o.paint, p0, p1, pz0 - 3, pz1, 4.1, 2.4, 'z', 0.4);
  put(g, new THREE.CircleGeometry(0.62, 18, 0, Math.PI), k.stone, (p0 + p1) / 2, 4.75, pz1 + 0.05);
  put(g, new THREE.PlaneGeometry(2.6, 2.4), k.black, (p0 + p1) / 2, 1.25, pz0 + 0.06);
  // Cupola
  const [cx, cz] = [(p0 + p1) / 2, 10.5];
  box(g, o.paint, cx - 0.75, cx + 0.75, 5.6, 7.7, cz - 0.75, cz + 0.75);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    put(g, new THREE.PlaneGeometry(0.95, 0.8), k.sashSmall, cx + Math.sin(a) * 0.77, 7.15, cz + Math.cos(a) * 0.77, a);
  }
  put(g, pyramidRoof(2.0, 1.1, 2.0), o.darkRoof, cx, 7.7, cz, 0, true);
  // Sign by the sidewalk
  for (const z of [21.5, 20, 18.8]) if (clear(fr, roads, 6.5, z, 2.4)) {
    box(g, k.field, 5.0, 8.0, -deep, 0.7, z - 0.35, z + 0.35);
    box(g, o.paint, 5.1, 7.9, 0.95, 2.45, z - 0.12, z + 0.12);
    for (const s of [0, Math.PI]) {
      const q = s ? -1 : 1;
      plaque(g, "VAZZA'S", 6.5, 2.05, z + q * 0.14, 2.5, 0.62, '#f4f3ef', '#22345a', s);
      plaque(g, 'BEECHWOOD FUNERAL HOME', 6.5, 1.4, z + q * 0.14, 2.7, 0.34, '#f4f3ef', '#22345a', s);
    }
    break;
  }
  parent.add(g);
}
