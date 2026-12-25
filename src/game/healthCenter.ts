/**
 * The health center beside Revere Beach station. The city's outline of it runs on over the tracks, along the station
 * lobby it is joined to, so the game leaves that outline out and this file draws the building where it stands. Its plan,
 * the rounded ends and the way the roof steps up to the middle come from USGS aerial photos; white panels and bands of
 * blue-green windows from photos seen for reference only. The number and height of the floors and the entrance are
 * judged by eye, and it has no sign because none could be read.
 */
import * as THREE from 'three';
import { getTerrainHeight } from '../data/elevation';
import { REVERE_CITY } from '../data/revereCity';
import { lightAtNight } from './landmarkBuildings';
import { batchStaticGroupByMaterial, type SpatialChunkManager } from './spatialChunks';
import type { SpatialColliderGrid } from './spatialGrid';
import { facing, lid, slab, type V2 } from './outlineWalls';
import { Faces } from './beachmontStation';

const PLAN: V2[] = [
  [241.5, 1236], [250.5, 1236], [255, 1237.2], [258, 1240], [259.4, 1244.6], [261.7, 1246], [261.2, 1261], [260.1, 1273], [258.4, 1286], [256.9, 1299.4],
  [255.8, 1312.6], [255, 1325.8], [254.3, 1337], [252, 1340], [249, 1342.2], [245.6, 1343], [242.4, 1341.6], [240, 1338.4], [238.8, 1329], [237.4, 1320],
  [237, 1302], [237, 1282], [237.8, 1271.5], [239, 1261], [240.2, 1252],
];
const FLOOR = 4.2;
/** Which stretch, north to south, each floor covers, and how far it stands back from Ocean Avenue. */
const FLOORS: [north: number, south: number, back: number][] = [
  [1236, 1343, 0],
  [1236, 1343, 0],
  [1236, 1343, 1.2],
  [1252, 1331, 2.4],
  [1262, 1322, 3.4],
];

/** Panels of white concrete with a band of windows: four bays, one floor high. */
function skin(glow: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = glow ? '#000000' : '#e2e1db';
  g.fillRect(0, 0, 256, 256);
  if (!glow) {
    g.fillStyle = 'rgba(120,118,110,0.5)';
    for (const x of [0, 128]) g.fillRect(x, 0, 1.5, 256);
    for (const y of [70, 196]) g.fillRect(0, y, 256, 1.5);
    g.fillStyle = '#7d8a8b';
    g.fillRect(0, 78, 256, 110);
  }
  let seed = 23;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 4; i++) {
    const lit = rnd();
    if (glow) g.fillStyle = lit < 0.6 ? `rgba(255,226,176,${0.45 + lit * 0.7})` : 'rgba(120,150,150,0.12)';
    else {
      const s = g.createLinearGradient(0, 82, 0, 184);
      s.addColorStop(0, ['#5f9496', '#4f8587', '#6a9c9b', '#578b8c'][i]);
      s.addColorStop(1, '#24494c');
      g.fillStyle = s;
    }
    g.fillRect(i * 64 + 3, 82, 58, 102);
    if (!glow) {
      g.fillStyle = '#8d9999';
      g.fillRect(i * 64 + 3, 150, 58, 2.5);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** The part of the plan between two distances north and south, with its eastern side moved back. */
function slice(north: number, south: number, back: number): V2[] {
  const cut = (ring: V2[], z: number, keep: (v: number) => boolean): V2[] => {
    const out: V2[] = [];
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % ring.length];
      if (keep(a[1])) out.push(a);
      if (keep(a[1]) !== keep(b[1])) out.push([a[0] + ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]), z]);
    });
    return out;
  };
  const ring = cut(cut(PLAN, north, (v) => v >= north), south, (v) => v <= south);
  return ring.map(([x, z]): V2 => [x > 249 ? x - back : x, z]);
}

export function buildHealthCenter(parent: THREE.Group, chunkMgr: SpatialChunkManager, collider: SpatialColliderGrid): void {
  const wall = lightAtNight(new THREE.MeshStandardMaterial({ map: skin(false), emissiveMap: skin(true), emissive: 0xffe2b0, emissiveIntensity: 0.05, roughness: 0.6 }));
  const flat = (color: number, roughness = 0.85, metalness = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const [white, roof, dark, unit, base] = [flat(0xe6e5df, 0.7), flat(0xd5d5d0, 0.95), flat(0x5c6063, 0.9), flat(0xb9bbb8, 0.6, 0.2), flat(0xa9a69d)];
  const glass = flat(0x2f5a5d, 0.12, 0.4);
  const g = new THREE.Group();
  const [cx, cz] = [248, 1290];
  // The ground floor is level with Ocean Avenue; the service road behind it is lower
  const y0 = getTerrainHeight(263, 1295) + 0.1;
  g.position.set(cx, y0, cz);
  const about = (r: V2[]): V2[] => r.map(([x, z]): V2 => [x - cx, z - cz]);

  FLOORS.forEach(([north, south, back], level) => {
    const ring = about(slice(north, south, back));
    const [lo, hi] = [level * FLOOR, (level + 1) * FLOOR];
    let run = 0;
    for (let i = 0; i < ring.length; i++) {
      const w = facing(ring, i);
      if (w.L < 0.05) continue;
      const geo = new THREE.PlaneGeometry(w.L, FLOOR);
      const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
      for (let k = 0; k < uv.count; k++) uv.setX(k, (run + uv.getX(k) * w.L) / 6.4);
      run += w.L;
      const m = new THREE.Mesh(geo, wall);
      const [x, z] = w.at(w.L / 2, 0);
      m.position.set(x, (lo + hi) / 2, z);
      m.rotation.y = w.ry;
      m.castShadow = m.receiveShadow = true;
      g.add(m);
      if (level === 0) slab(g, w, base, -4.5, 0.02, 0.02, 0.1);
      const above = FLOORS[level + 1];
      if (!above || above[0] !== north || above[2] !== back) slab(g, w, white, hi - 0.1, hi + 0.7, -0.05, 0.24, -0.1, w.L + 0.1);
    }
    lid(g, ring, level < 2 ? white : roof, hi + 0.02);
  });

  // Machine rooms on the roof
  const f = new Faces();
  const top = FLOORS.length * FLOOR;
  const room = (m: THREE.Material, x0: number, x1: number, z0: number, z1: number, h: number, from = top): void => f.box(m, x0 - cx, x1 - cx, from, from + h, z0 - cz, z1 - cz);
  room(unit, 239.5, 249.5, 1264.5, 1278, 3.4);
  room(white, 238.6, 248.8, 1281, 1297, 4.4);
  room(unit, 239.4, 248, 1299, 1305, 3.0);
  room(dark, 239.2, 248.6, 1307, 1320, 0.5);
  for (const z of [1268, 1272.5]) room(dark, 241, 247.5, z - 1.2, z + 1.2, 0.6, top + 3.4);

  // Entrance on Ocean Avenue: glass under a flat canopy
  const front = 257.65 - cx;
  const door = 1292 - cz;
  f.box(glass, front - 0.6, front + 0.45, 0, 3.4, door - 5, door + 5);
  for (let i = 0; i <= 5; i++) f.box(unit, front + 0.4, front + 0.52, 0, 3.4, door - 5 + i * 2 - 0.05, door - 5 + i * 2 + 0.05);
  f.box(white, front - 0.6, front + 2.6, 3.4, 3.8, door - 6, door + 6);
  for (const s of [-5.4, 5.4]) f.box(unit, front + 2.1, front + 2.35, -0.4, 3.4, door + s - 0.12, door + s + 0.12);
  f.finish(g);

  batchStaticGroupByMaterial(g, parent, chunkMgr, { chunkSize: 280, maxDist: 900, shadowDist: 140 });
  const mapped = REVERE_CITY.buildings.find((b) => Math.abs(b.p[0][0] - 237.7) < 0.2 && Math.abs(b.p[0][1] - 1305.1) < 0.2);
  const [xs, zs] = [PLAN.map((p) => p[0]), PLAN.map((p) => p[1])];
  collider.add({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), pts: PLAN, addr: mapped?.ad });
}
