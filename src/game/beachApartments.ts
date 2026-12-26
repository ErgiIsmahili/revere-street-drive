/**
 * Two apartment buildings on Revere Beach Boulevard that the city's map left out: Jack Satter House, nine floors of white
 * panels stepping down toward the sea, and the Atlantica, four floors of pale yellow siding with gables and two roof
 * towers. Outlines come from public-domain USGS aerial photos, floors and looks from the buildings' own web pages.
 */
import * as THREE from 'three';
import type { BuildingData } from '../data/revereCity';
import { getTerrainHeight } from '../data/elevation';
import { brickTexture, finishTex, gablePrism, makeCanvas, put, seeded, texturedMat, archOpening, type HeroMats } from './landmarkKit';
import { box, clapboardTexture, front, landmarkMats, left, lightAtNight, plaque, right, back, win, type Wall } from './landmarkBuildings';
import { batchStaticGroupByMaterial, type SpatialChunkManager } from './spatialChunks';

type Pt = [number, number];
/** Where each one's drawing starts from. */
const ORIGINS: Record<string, Pt> = { 'Jack Satter House': [930, -522.7], Atlantica: [770.5, -211.5] };
export const isBeachApartments = (b: BuildingData): boolean => b.n !== undefined && b.n in ORIGINS;

/** Both face the sea square on: +z is toward the beach, +x runs north along the boulevard. */
const TURN = Math.atan2(0.855, 0.519);

/** One bay of one floor: square white panels with a wide window. */
const BAY = 3.6;
const FLOOR = 2.75;
function panelBay(): [THREE.Texture, THREE.Texture] {
  const [W, H] = [512, 392];
  const [c, g] = makeCanvas(W, H);
  const [e, l] = makeCanvas(W, H);
  l.fillStyle = '#000';
  l.fillRect(0, 0, W, H);
  const rnd = seeded(420);
  g.fillStyle = '#e4e6e4';
  g.fillRect(0, 0, W, H);
  // Four bays by four floors, so lit rooms and shades do not repeat at once
  const [w, h] = [W / 4, H / 4];
  for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) {
    const [x, y] = [i * w, k * h];
    g.fillStyle = `rgba(${rnd() < 0.5 ? '255,255,255' : '190,196,198'},0.22)`;
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(120,126,128,0.75)';
    for (const u of [0, 1 / 3, 2 / 3]) g.fillRect(x + u * w, y, 1.4, h);
    for (const v of [0, 0.5]) g.fillRect(x, y + v * h, w, 1.4);
    const [wx, wy, ww, wh] = [x + w * 0.24, y + h * 0.2, w * 0.52, h * 0.5];
    g.fillStyle = '#c9cfd0';
    g.fillRect(wx - 2, wy - 2, ww + 4, wh + 4);
    const sky = g.createLinearGradient(0, wy, 0, wy + wh);
    sky.addColorStop(0, '#31505a');
    sky.addColorStop(1, '#1b2f38');
    g.fillStyle = sky;
    g.fillRect(wx, wy, ww, wh);
    if (rnd() < 0.55) {
      g.fillStyle = 'rgba(214,214,202,0.6)';
      g.fillRect(wx, wy, ww, wh * (0.25 + rnd() * 0.5));
    }
    g.fillStyle = '#d5dada';
    g.fillRect(wx + ww / 2 - 1, wy, 2, wh);
    // Air conditioner grille under the window
    g.fillStyle = '#8f9695';
    g.fillRect(wx + ww * 0.58, wy + wh + 5, ww * 0.34, h * 0.11);
    if (rnd() < 0.5) {
      l.fillStyle = rnd() < 0.7 ? '#ffd9a0' : '#dfe6ff';
      l.fillRect(wx, wy, ww, wh);
    }
  }
  return [finishTex(c, true), finishTex(e, true)];
}

const hedge = (): THREE.Material => new THREE.MeshStandardMaterial({ color: 0x3f5a2c, roughness: 0.95 });

/** Walls round an outline, their texture running along it. */
function walls(ring: Pt[], y0: number, y1: number, wide: number, high: number): THREE.BufferGeometry {
  const [pos, uv]: number[][] = [[], []];
  let run = 0;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    // Whole bays on long walls
    const [u0, u1] = l > wide * 0.8 ? [0, Math.max(1, Math.round((l / wide) * 4)) / 4] : [run, run + l / wide];
    run = u1;
    for (const [p, u, y] of [[a, u0, y0], [b, u1, y0], [b, u1, y1], [a, u0, y0], [b, u1, y1], [a, u0, y1]] as [Pt, number, number][]) {
      pos.push(p[0], y, p[1]);
      uv.push(u, (y - y0) / high);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  return g;
}

function cap(ring: Pt[], y: number): THREE.BufferGeometry {
  const g = new THREE.ShapeGeometry(new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z))));
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

/** A block seen from above, counterclockwise from the sea side, its two corners toward the sea rounded. */
function footprint(x0: number, x1: number, z0: number, z1: number, r: number): Pt[] {
  const out: Pt[] = [[x1, z0], [x0, z0]];
  if (!r) return [...out, [x0, z1], [x1, z1]];
  for (let i = 0; i <= 4; i++) out.push([x0 + r - Math.cos((i * Math.PI) / 8) * r, z1 - r + Math.sin((i * Math.PI) / 8) * r]);
  for (let i = 0; i <= 4; i++) out.push([x1 - r + Math.sin((i * Math.PI) / 8) * r, z1 - r + Math.cos((i * Math.PI) / 8) * r]);
  return out;
}

function buildSatter(g: THREE.Group, M: HeroMats, deep: number): void {
  const K = landmarkMats(M);
  const [map, emissiveMap] = panelBay();
  const panels = lightAtNight(new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: 0xffffff, emissiveIntensity: 0.05, roughness: 0.55 }));
  const white = new THREE.MeshStandardMaterial({ color: 0xe6e8e6, roughness: 0.6 });
  const roofing = new THREE.MeshStandardMaterial({ color: 0xd4d5d1, roughness: 0.95 });
  const base = texturedMat(brickTexture('#6d352b', '#8d6558'), 0.9);
  const HEDGE = hedge();
  const GROUND = 3.4;
  const block = (x0: number, x1: number, z0: number, z1: number, floors: number, r = 0): void => {
    const ring = footprint(x0, x1, z0, z1, r);
    const top = GROUND + FLOOR * (floors - 1);
    const inner = footprint(x0 + 0.25, x1 - 0.25, z0 + 0.25, z1 - 0.25, r);
    g.add(new THREE.Mesh(walls(inner, -deep, GROUND, 2.4, 2.4), base));
    const m = new THREE.Mesh(walls(ring, GROUND, top, BAY * 4, FLOOR * 4), panels);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    g.add(new THREE.Mesh(cap([...ring].reverse(), GROUND), white));
    // A parapet of the same panels, and the roof inside it
    g.add(new THREE.Mesh(walls(ring, top, top + 0.95, 2.4, 2.4), white));
    g.add(new THREE.Mesh(walls([...inner].reverse(), top, top + 0.95, 2.4, 2.4), white));
    g.add(new THREE.Mesh(cap(ring, top + 0.5), roofing));
  };
  // The long back of the building, staggered as it runs north
  block(-52, -18, -13, 4.5, 9);
  block(-18.3, 24, -11, 6, 9);
  block(23.7, 62, -13, 4.5, 9);
  block(61.7, 69.5, -12, 4, 8);
  // Three wings, each a stair of terraces down to the sea
  for (const [x0, x1, end] of [[-62, -40.5, 37], [2.5, 27.5, 34.5], [50.5, 73, 37]]) {
    const step = (end - 4) / 4;
    [8, 7, 5, 4].forEach((floors, i) => {
      const narrow = i * 0.9;
      // The south end follows Oak Island Street, which runs at a slant
      const slant = x0 < -50 ? [8, 2.4, 0, 0][i] : 0;
      block(x0 + narrow + slant, x1 - narrow, i ? 3.7 + step * i - 0.4 : 0, 4 + step * (i + 1), floors, i > 1 ? 3.4 : 0);
    });
  }
  // Lift housings and fans on the roof
  const top = GROUND + FLOOR * 8;
  for (const [x, z, w, d, h] of [[-30, -4, 7, 6, 3.4], [12, -2.5, 8, 6, 3.6], [45, -4, 6, 5, 3.2]]) box(g, white, x - w / 2, x + w / 2, top, top + h, z - d / 2, z + d / 2);
  for (const x of [-44, -8, 30, 56]) box(g, K.grayPanel, x - 1.2, x + 1.2, top + 0.5, top + 1.9, -5, -3);
  // Entrance between two of the wings, under a flat roof
  box(g, white, -30, -16, 3.1, 3.5, 5, 12.5);
  for (const x of [-29.3, -16.7]) box(g, white, x - 0.2, x + 0.2, 0, 3.1, 11.8, 12.2);
  box(g, M.darkGlass, -27, -19, 0.1, 2.9, 4.4, 4.9);
  plaque(g, 'JACK SATTER HOUSE', -51.2, 4.3, 37.12, 9, 0.8, '#e6e8e6', '#2c3a3e', 0, 'Arial, sans-serif');
  // Low planted walls along the sidewalk
  for (const [x0, x1] of [[-39, 1], [29, 49]]) {
    box(g, base, x0, x1, -deep, 0.75, 33.6, 34);
    for (let x = x0 + 1.5; x < x1 - 1; x += 1.7) put(g, new THREE.IcosahedronGeometry(0.85, 1), HEDGE, x, 0.75, 32.6);
  }
}

function buildAtlantica(g: THREE.Group, M: HeroMats, deep: number): void {
  const K = landmarkMats(M);
  const siding = texturedMat(clapboardTexture('#e6dcae'), 0.82);
  const trim = new THREE.MeshStandardMaterial({ color: 0xf2f1ea, roughness: 0.65 });
  const shingle = new THREE.MeshStandardMaterial({ color: 0x858a7e, roughness: 0.94 });
  const green = new THREE.MeshStandardMaterial({ color: 0x5f7f6a, roughness: 0.6, metalness: 0.2 });
  const wall = texturedMat(brickTexture('#a58c76', '#c0b09e'), 0.9);
  const HEDGE = hedge();
  const FL = 2.95;
  const G0 = 1.2;
  const EAVE = G0 + FL * 4;
  box(g, wall, -28.6, 28.6, -deep, G0, -26, 28.6);
  const wing = (x0: number, x1: number): void => {
    const mid = (x0 + x1) / 2;
    box(g, siding, x0, x1, G0, EAVE, -9.5, 28);
    put(g, gablePrism(x1 - x0, 6.6, 37.5), siding, mid, EAVE, 9.25, 0, true);
    // Roof planes a little larger than the gable
    const slope = Math.atan2(6.6, (x1 - x0) / 2);
    const long = Math.hypot(6.6, (x1 - x0) / 2) + 0.7;
    for (const s of [-1, 1]) {
      const p = put(g, new THREE.BoxGeometry(long, 0.22, 39), shingle, mid + (s * long * Math.cos(slope)) / 2, EAVE + 6.75 - (long * Math.sin(slope)) / 2, 9.4, 0, true);
      p.rotation.z = -s * slope;
      const edge = put(g, new THREE.BoxGeometry(long, 0.42, 0.16), trim, mid + (s * long * Math.cos(slope)) / 2, EAVE + 6.62 - (long * Math.sin(slope)) / 2, 28.95);
      edge.rotation.z = -s * slope;
    }
    // White bay in the middle of the end toward the sea, a big arched window over it
    box(g, trim, mid - 3.9, mid + 3.9, G0, EAVE + 0.4, 28, 29.3);
    const sea = front(g, 29.3);
    for (let f = 0; f < 4; f++) for (const u of [-2.85, -0.95, 0.95, 2.85]) win(sea, K.sash, null, mid + u, G0 + f * FL + 0.75, 1.6, 1.75);
    archOpening(g, trim, mid, EAVE + 0.75, 28.05, 5.4, 3.4, 0.2);
    archOpening(g, K.sash, mid, EAVE + 0.95, 28.2, 4.8, 3, 0.12);
    // Balconies on both sides of the bay
    for (const u of [-6.3, 6.3]) for (let f = 0; f < 4; f++) {
      const y = G0 + f * FL;
      win(front(g, 28), K.sash, null, mid + u, y + 0.15, 1.9, 2.15);
      if (f) box(g, trim, mid + u - 1.9, mid + u + 1.9, y - 0.22, y, 28, 29.5);
      for (const h of [0.95, 0.5]) box(g, trim, mid + u - 1.9, mid + u + 1.9, y + h, y + h + 0.07, 29.42, 29.5);
      for (let k = 0; k <= 12; k++) box(g, trim, mid + u - 1.9 + k * 0.31, mid + u - 1.86 + k * 0.31, y, y + 0.95, 29.43, 29.48);
    }
    for (const u of [-8, 8]) box(g, trim, mid + u - 0.1, mid + u + 0.1, G0, EAVE, 29.3, 29.5);
    for (const [w, sign] of [[left(g, x0), -1], [right(g, x1), 1]] as [Wall, number][]) {
      for (let f = 0; f < 4; f++) for (let k = 0; k < 9; k++) {
        const z = -6 + k * 3.9;
        const y = G0 + f * FL;
        if (k % 3 === 1) {
          const x = sign < 0 ? x0 : x1;
          win(w, K.sash, null, z, y + 0.15, 1.9, 2.15);
          const [a, b] = sign < 0 ? [x - 1.4, x] : [x, x + 1.4];
          if (f) box(g, trim, a, b, y - 0.22, y, z - 1.7, z + 1.7);
          const out = sign < 0 ? a : b;
          for (const h of [0.95, 0.5]) box(g, trim, out - 0.04, out + 0.04, y + h, y + h + 0.07, z - 1.7, z + 1.7);
          for (let q = 0; q <= 10; q++) box(g, trim, out - 0.025, out + 0.025, y, y + 0.95, z - 1.7 + q * 0.34, z - 1.66 + q * 0.34);
        } else win(w, K.sashPair, trim, z, y + 0.95, 1.9, 1.5);
      }
    }
    for (const x of [x0, x1]) for (const z of [28]) box(g, trim, x - 0.14, x + 0.14, G0, EAVE, z - 0.2, z + 0.16);
    // Roof tower: a white lantern with a green cap
    const [tz, ty] = [15.5, EAVE + 5.6];
    box(g, trim, mid - 1.6, mid + 1.6, ty, ty + 2.2, tz - 1.6, tz + 1.6);
    for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) box(g, trim, mid + u * 1.35 - 0.2, mid + u * 1.35 + 0.2, ty + 2.2, ty + 4.6, tz + v * 1.35 - 0.2, tz + v * 1.35 + 0.2);
    box(g, trim, mid - 1.75, mid + 1.75, ty + 4.6, ty + 4.95, tz - 1.75, tz + 1.75);
    put(g, new THREE.ConeGeometry(2.7, 2.1, 4).rotateY(Math.PI / 4), green, mid, ty + 6, tz, 0, true);
    put(g, new THREE.CylinderGeometry(0.04, 0.04, 1.4, 5), trim, mid, ty + 7.6, tz);
  };
  wing(-28, -10.5);
  wing(10.5, 28);
  // The part behind, across both
  box(g, siding, -28, 28, G0, EAVE, -25.5, -9);
  const slope = Math.atan2(6, 8.25);
  const long = Math.hypot(6, 8.25) + 0.7;
  put(g, gablePrism(16.5, 6, 56), siding, 0, EAVE, -17.25, Math.PI / 2, true);
  for (const s of [-1, 1]) {
    const p = put(g, new THREE.BoxGeometry(57.4, 0.22, long), shingle, 0, EAVE + 6.15 - (long * Math.sin(slope)) / 2, -17.25 + (s * long * Math.cos(slope)) / 2, 0, true);
    p.rotation.x = s * slope;
  }
  for (let f = 0; f < 4; f++) {
    const y = G0 + f * FL;
    for (let k = 0; k < 15; k++) win(back(g, -25.5), K.sashPair, trim, -25.6 + k * 3.65, y + 0.95, 1.9, 1.5);
    for (const u of [-7.6, -4, 4, 7.6]) win(front(g, -9), K.sashPair, trim, u, y + 0.95, 1.9, 1.5);
    if (f) win(front(g, -9), K.sash, trim, 0, y + 0.6, 2.6, 1.9);
    for (const w of [left(g, -28), right(g, 28)]) for (const z of [-21.5, -13.5]) win(w, K.sashPair, trim, z, y + 0.95, 1.9, 1.5);
  }
  // Court between the wings: steps up to the door
  box(g, trim, -3.4, 3.4, G0 + 2.7, G0 + 3.05, -9, -5.6);
  for (const x of [-3, 3]) box(g, trim, x - 0.18, x + 0.18, G0, G0 + 2.7, -6.1, -5.75);
  box(g, M.darkGlass, -1.7, 1.7, G0, G0 + 2.4, -9, -8.85);
  // Lawn terraces behind a low wall along the sidewalk
  for (const s of [-1, 1]) {
    const [a, b] = s < 0 ? [-28.6, -9.6] : [9.6, 28.6];
    box(g, wall, a, b, -deep, 1, 28.6, 32.2);
    for (let x = a + 1; x < b - 0.5; x += 1.5) put(g, new THREE.IcosahedronGeometry(0.72, 1), HEDGE, x, 1.15, 31.4);
  }
}

export function buildBeachApartments(parent: THREE.Group, buildings: readonly BuildingData[], M: HeroMats, chunkMgr: SpatialChunkManager): void {
  for (const b of buildings) {
    if (!isBeachApartments(b)) continue;
    const g = new THREE.Group();
    const [x, z] = ORIGINS[b.n!];
    let [low, high] = [Infinity, -Infinity];
    for (const p of b.p) {
      const y = getTerrainHeight(...p);
      low = Math.min(low, y);
      high = Math.max(high, y);
    }
    const y = low + (high - low) * 0.6;
    g.position.set(x, y, z);
    g.rotation.y = TURN;
    (b.n === 'Atlantica' ? buildAtlantica : buildSatter)(g, M, y - low + 1.5);
    batchStaticGroupByMaterial(g, parent, chunkMgr, { chunkSize: 320, maxDist: 2600, shadowDist: 140 });
  }
}
