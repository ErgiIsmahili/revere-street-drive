/**
 * Garfield School on Garfield Avenue, built by hand from the city assessor's street photos (for reference only, none
 * copied): a tall brick gym at the north end with red doors and white steel screens around its roof, and light
 * three-story classroom wings with red bands. The plan follows the city's building outline. The side by the railroad
 * tracks is in no photo and repeats the classroom windows.
 */
import * as THREE from 'three';
import { getFootprintElevationRange } from '../data/elevation';
import type { BuildingData } from '../data/revereCity';
import { landmarkMats, plaque } from './landmarkBuildings';
import { brickTexture, finishTex, makeCanvas, put, texturedMat, type HeroMats } from './landmarkKit';

type V2 = [number, number];

const GYM_TOP = 10.4;
const WING_TOP = 12.6;
const FLOOR = 4.05;

/** Classroom window: dark frame, four panes across, small vents along the bottom. */
function classroomWindow(): THREE.Texture {
  const [c, g] = makeCanvas(256, 160);
  g.fillStyle = '#4a4640';
  g.fillRect(0, 0, 256, 160);
  for (let i = 0; i < 4; i++) {
    const x = 7 + i * 62;
    const sky = g.createLinearGradient(0, 0, 0, 110);
    sky.addColorStop(0, '#8fa3b2');
    sky.addColorStop(1, '#46545f');
    g.fillStyle = sky;
    g.fillRect(x, 7, 56, 100);
    g.fillStyle = i % 3 ? 'rgba(232,228,214,0.75)' : 'rgba(232,228,214,0.35)';
    g.fillRect(x, 7, 56, 26 + ((i * 37) % 40));
    g.fillStyle = '#39454f';
    g.fillRect(x, 115, 56, 38);
  }
  return finishTex(c, false);
}

/** One white steel panel of the roof screen: a ring in a frame, or an arch in a frame. See-through in between. */
function screenTexture(): THREE.Texture {
  const [c, g] = makeCanvas(256, 128);
  g.clearRect(0, 0, 256, 128);
  g.strokeStyle = '#f2f3f1';
  for (const x of [0, 128]) {
    g.lineWidth = 9;
    g.strokeRect(x + 5, 5, 118, 118);
    g.lineWidth = 6;
    g.strokeRect(x + 19, 19, 90, 90);
    g.beginPath();
    if (x) {
      g.arc(x + 64, 64, 36, 0, Math.PI * 2);
    } else {
      g.moveTo(x + 34, 109);
      g.lineTo(x + 34, 62);
      g.arc(x + 64, 62, 30, Math.PI, 0);
      g.lineTo(x + 94, 109);
    }
    g.stroke();
  }
  return finishTex(c, true);
}

export function buildGarfieldSchool(parent: THREE.Group, b: BuildingData, M: HeroMats): void {
  const k = landmarkMats(M);
  const gymBrick = texturedMat(brickTexture('#9c6b52', '#b08b74'), 0.9);
  const tan = texturedMat(brickTexture('#cdbca2', '#d9ccb6'), 0.9);
  const red = new THREE.MeshStandardMaterial({ color: 0xb3372f, roughness: 0.6 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x9b9b97, roughness: 0.95 });
  const glass = new THREE.MeshStandardMaterial({ map: classroomWindow(), roughness: 0.3 });
  const screens = new THREE.MeshStandardMaterial({ map: screenTexture(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.5 });

  const g = new THREE.Group();
  const [cx, cz] = [207, 1785];
  const ground = getFootprintElevationRange(b.p);
  const baseY = ground.avgY + (ground.maxY - ground.avgY) * 0.45;
  g.position.set(cx, baseY, cz);
  const deep = Math.max(1, baseY - ground.minY + 1.5);
  const P = b.p.map(([x, z]): V2 => [x - cx, z - cz]);

  /** A wall from a to c with its outside on the left when walking from c to a. */
  const wall = (a: V2, c: V2, out: number): { L: number; ry: number; at: (along: number, off: number) => V2 } => {
    const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const [dx, dz] = [(c[0] - a[0]) / L, (c[1] - a[1]) / L];
    const [nx, nz] = [dz * out, -dx * out];
    return { L, ry: Math.atan2(nx, nz), at: (t, off) => [a[0] + dx * t + nx * off, a[1] + dz * t + nz * off] };
  };
  const slab = (w: ReturnType<typeof wall>, m: THREE.Material, y0: number, y1: number, off: number, thick: number, from = 0, to = w.L): void => {
    const [x, z] = w.at((from + to) / 2, off);
    put(g, new THREE.BoxGeometry(to - from, y1 - y0, thick), m, x, (y0 + y1) / 2, z, w.ry);
  };
  const face = (w: ReturnType<typeof wall>, m: THREE.Material, y0: number, y1: number): void => {
    const geo = new THREE.PlaneGeometry(w.L, y1 - y0);
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (uv.getX(i) * w.L) / 2.4, (uv.getY(i) * (y1 - y0)) / 2.4);
    const [x, z] = w.at(w.L / 2, 0);
    put(g, geo, m, x, (y0 + y1) / 2, z, w.ry, true);
  };
  const lid = (ring: V2[], y: number): void => {
    const s = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
    const geo = new THREE.ShapeGeometry(s);
    geo.rotateX(-Math.PI / 2);
    put(g, geo, roofMat, 0, y, 0, 0, true);
  };
  const turn = (ring: V2[]): number => {
    let area = 0;
    ring.forEach(([x, z], i) => {
      const [u, v] = ring[(i + 1) % ring.length];
      area += x * v - u * z;
    });
    return area > 0 ? 1 : -1;
  };

  // ---- gym: blank brick walls, a red band at the top, steel screens standing on the roof edge
  const gym = [14, 15, 16, 17, 18, 19, 20, 21, 22].map((i) => P[i]);
  const gymOut = turn(gym);
  lid(gym, GYM_TOP - 0.35);
  gym.forEach((a, i) => {
    const w = wall(a, gym[(i + 1) % gym.length], gymOut);
    face(w, gymBrick, -deep, GYM_TOP);
    slab(w, red, GYM_TOP - 0.3, GYM_TOP + 0.06, 0.02, 0.24);
    if (i === gym.length - 1) return;
    slab(w, k.trim, GYM_TOP - 2.6, GYM_TOP - 2.45, 0.02, 0.12);
    const n = Math.max(1, Math.round(w.L / 4.6));
    const geo = new THREE.PlaneGeometry(w.L, 2.3);
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let q = 0; q < uv.count; q++) uv.setX(q, uv.getX(q) * n);
    const [x, z] = w.at(w.L / 2, -0.35);
    put(g, geo, screens, x, GYM_TOP + 1.15, z, w.ry);
    // Red doors on the long wall by the houses, and one round the corner
    for (const t of i === 3 ? [6.5, w.L - 7] : i === 7 ? [w.L * 0.5] : []) {
      slab(w, k.trim, -0.2, 2.75, 0.03, 0.1, t - 0.68, t + 0.68);
      slab(w, red, -0.2, 2.6, 0.06, 0.12, t - 0.55, t + 0.55);
      slab(w, k.black, 3.2, 3.42, 0.14, 0.3, t - 0.16, t + 0.16);
    }
  });

  // ---- classroom wings: three floors of wide windows between red bands
  const wing = [22, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32, 0, 1, 2, 3, 4, 5, 6, 7, 8, 13, 14].map((i) => P[i]);
  const wingOut = turn(wing);
  lid(wing, WING_TOP - 0.4);
  wing.forEach((a, i) => {
    const w = wall(a, wing[(i + 1) % wing.length], wingOut);
    const inside = i === wing.length - 1;
    face(w, tan, inside ? GYM_TOP - 0.5 : -deep, WING_TOP);
    slab(w, red, WING_TOP - 0.55, WING_TOP - 0.25, 0.03, 0.14);
    slab(w, k.trim, WING_TOP - 0.02, WING_TOP + 0.12, 0, 0.3);
    if (inside || w.L < 5) return;
    for (const f of [1, 2]) slab(w, red, f * FLOOR + 0.28, f * FLOOR + 0.44, 0.03, 0.1);
    // The south end of the field side is a blank stair tower with one narrow column of windows
    const blank = i === 12 ? 11 : i === 11 ? 9 : 0;
    const from = i === 12 ? blank : 0.6;
    const to = w.L - (i === 11 ? blank : 0.6);
    const n = Math.max(1, Math.floor((to - from) / 4.4));
    const step = (to - from) / n;
    for (let f = 0; f < 3; f++) {
      const y = f * FLOOR + 1.15;
      for (let q = 0; q < n; q++) {
        const [x, z] = w.at(from + (q + 0.5) * step, 0.05);
        put(g, new THREE.PlaneGeometry(3.3, 2.05), glass, x, y + 1.02, z, w.ry);
        const t = from + (q + 0.5) * step;
        slab(w, k.trim, y - 0.14, y, 0.05, 0.2, t - 1.75, t + 1.75);
      }
      if (blank) {
        const t = i === 12 ? 8.6 : w.L - 7;
        slab(w, k.black, y + 0.3, y + 1.9, 0.03, 0.08, t - 0.55, t + 0.55);
      }
    }
  });

  // ---- main entrance toward Garfield Avenue: white columns under a red-edged roof
  const [e0, e1, e2, e3] = [P[9], P[10], P[11], P[12]];
  const porch = [e0, e1, e2, e3];
  const porchOut = turn(porch);
  lid(porch, 4.5);
  porch.forEach((a, i) => {
    const w = wall(a, porch[(i + 1) % 4], porchOut);
    slab(w, k.trim, 3.7, 4.5, 0, 0.3);
    slab(w, red, 4.3, 4.62, 0.06, 0.34);
    if (i === 3) return;
    const n = i === 1 ? 3 : 2;
    for (let q = 0; q <= n; q++) {
      const [x, z] = w.at(0.35 + (q / n) * (w.L - 0.7), -0.35);
      put(g, new THREE.CylinderGeometry(0.26, 0.26, 3.7 + deep, 12), k.trim, x, (3.7 - deep) / 2, z, 0, true);
    }
    if (i === 1) {
      const [x, z] = w.at(w.L / 2, 0.2);
      plaque(g, 'GARFIELD SCHOOL', x, 4.0, z, 4.6, 0.46, '#e6e1d2', '#7c1f22', w.ry, 'system-ui, sans-serif');
    }
  });
  const inner = wall(P[8], P[13], wingOut);
  slab(inner, k.black, -0.1, 2.9, 0.05, 0.1, inner.L * 0.12, inner.L * 0.88);
  for (let q = 0; q <= 4; q++) {
    const t = inner.L * (0.12 + q * 0.19);
    slab(inner, k.trim, -0.1, 2.95, 0.09, 0.12, t - 0.06, t + 0.06);
  }
  parent.add(g);
}
