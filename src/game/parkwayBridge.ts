/**
 * Revere Beach Parkway over the Blue Line and State Road: the bank the road climbs, the walls on both sides of the
 * tracks, and the bridge. Its shape, height, two spans and skew come from USGS lidar and aerial photos, and the
 * steel beams under a concrete deck on the old walls from the engineer's description. Railings, pier, stone and paint
 * are typical ones: no usable street photo was found.
 */
import * as THREE from 'three';
import { getRawTerrainHeight } from '../data/elevation';
import { BRIDGE_BOX, DECK_NORTH, DECK_SOUTH, bankRise, eastWall, onDeck, westWall } from '../data/parkwayBridge';
import { REVERE_CITY } from '../data/revereCity';
import { Faces } from './beachmontStation';
import { stoneTexture, texturedMat } from './landmarkKit';
import type { RoadClearanceGrid, SpatialColliderGrid } from './spatialGrid';

type V3 = [number, number, number];
type P2 = [number, number];

/** From the road surface down to the underside of the beams. */
const DEPTH = 1.0;
/** Middle of the pier, between the tracks and State Road. */
const PIER_X = 321;

const high = (x: number, z: number): number => getRawTerrainHeight(x, z) + bankRise(x, z);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** A deck edge as it runs from one wall to the other, by the share of the way across. */
function span(edge: P2[]): (t: number) => P2 {
  const at = (x: number): P2 => {
    let i = 1;
    while (i < edge.length - 1 && edge[i][0] < x) i++;
    const [[ax, az], [bx, bz]] = [edge[i - 1], edge[i]];
    return [x, az + ((bz - az) * (x - ax)) / (bx - ax)];
  };
  const meet = (wall: (z: number) => number, x: number): number => {
    for (let k = 0; k < 12; k++) x = wall(at(x)[1]);
    return x;
  };
  const [x0, x1] = [meet(westWall, 307), meet(eastWall, 335)];
  return (t) => at(mix(x0, x1, t));
}

function fenceTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.strokeStyle = '#8d959b';
  g.lineWidth = 3.2;
  for (let i = -128; i <= 128; i += 16) {
    g.beginPath();
    g.moveTo(i, 0);
    g.lineTo(i + 128, 128);
    g.moveTo(i + 128, 0);
    g.lineTo(i, 128);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Poured concrete: panel joints, tie holes, and streaks where water runs down. */
function concreteTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#b5b1a8';
  g.fillRect(0, 0, 256, 256);
  let seed = 41;
  const rnd = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = rnd() < 0.5 ? 'rgba(90,86,78,0.07)' : 'rgba(232,229,220,0.08)';
    g.fillRect(rnd() * 256, rnd() * 256, 1 + rnd() * 5, 1 + rnd() * 3);
  }
  for (let i = 0; i < 16; i++) {
    const [x, y, l] = [rnd() * 256, rnd() * 120, 50 + rnd() * 130];
    const s = g.createLinearGradient(0, y, 0, y + l);
    s.addColorStop(0, 'rgba(70,66,58,0.2)');
    s.addColorStop(1, 'rgba(70,66,58,0)');
    g.fillStyle = s;
    g.fillRect(x, y, 2 + rnd() * 9, l);
  }
  g.fillStyle = 'rgba(66,63,57,0.55)';
  for (const k of [0, 128]) {
    g.fillRect(k, 0, 2, 256);
    g.fillRect(0, k, 256, 2);
  }
  for (const x of [32, 96, 160, 224]) for (const y of [32, 96, 160, 224]) g.fillRect(x, y, 3, 3);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * The bank, drawn finer than the rest of the ground, whose own points are 17 m apart. `edge` is the height of the
 * ground around it, which it has to meet.
 */
function bankGround(roads: RoadClearanceGrid, edge: (x: number, z: number) => number): THREE.BufferGeometry {
  const { x0, x1, z0, z1 } = BRIDGE_BOX;
  const { worldW, worldD } = REVERE_CITY.meta;
  const rows = 92;
  const zs = [z0 - 0.4, ...Array.from({ length: rows + 1 }, (_, j) => mix(z0, z1, j / rows)), z1 + 0.4];
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const strip = (from: (z: number) => number, to: (z: number) => number, cols: number, cut: boolean): void => {
    const base = pos.length / 3;
    for (const z of zs) {
      const zi = Math.min(z1, Math.max(z0, z));
      for (let i = 0; i <= cols; i++) {
        const x = mix(from(zi), to(zi), i / cols);
        const xi = Math.min(x1, Math.max(x0, x));
        const rim = xi - x0 < 0.01 || x1 - xi < 0.01 || zi - z0 < 0.01 || z1 - zi < 0.01;
        let y = rim ? edge(xi, zi) : getRawTerrainHeight(x, z) + (cut ? 0 : bankRise(x, z));
        // Grass stays under the pavement
        if (!rim && roads.minCurbClearance(x, z) < 0.3) y -= 0.14;
        if (z !== zi || x !== xi) y -= 0.3;
        pos.push(x, y, z);
        uv.push(x / worldW + 0.5, 0.5 - z / worldD);
      }
    }
    const w = cols + 1;
    for (let j = 0; j < zs.length - 1; j++) for (let i = 0; i < cols; i++) {
      const a = base + j * w + i;
      idx.push(a, a + w, a + 1, a + 1, a + w, a + w + 1);
    }
  };
  strip(() => x0 - 0.4, westWall, 88, false);
  strip(westWall, eastWall, 16, true);
  strip(eastWall, () => x1 + 0.4, 42, false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function buildParkwayBridge(
  parent: THREE.Group,
  roads: RoadClearanceGrid,
  collider: SpatialColliderGrid,
  ground: THREE.Material,
  edge: (x: number, z: number) => number
): void {
  const bank = new THREE.Mesh(bankGround(roads, edge), ground);
  bank.name = 'ParkwayBank';
  bank.receiveShadow = true;
  parent.add(bank);

  const plain = (color: number, roughness = 0.88, metalness = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide });
  const stone = texturedMat(stoneTexture('#8f897e'), 0.94, { side: THREE.DoubleSide });
  stone.userData.tile = 2.6;
  const concrete = plain(0xffffff);
  concrete.map = concreteTexture();
  concrete.userData.tile = 3.6;
  const cap = plain(0xc3c0b8);
  const steel = plain(0x56655f, 0.6, 0.25);
  const under = plain(0x85837d);
  const rail = plain(0x9aa1a6, 0.45, 0.6);
  const mesh = new THREE.MeshStandardMaterial({ map: fenceTexture(), alphaTest: 0.35, roughness: 0.6, metalness: 0.4, side: THREE.DoubleSide });
  mesh.userData.tile = 1.1;

  const f = new Faces();
  /** A beam of rectangular section from a to b; `wide` is measured level and square to it, `lo` and `hi` from its own height. */
  const beam = (m: THREE.Material, a: V3, b: V3, wide: number, lo: number, hi: number): void => {
    const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1;
    const [nx, nz] = [(-(b[2] - a[2]) / l) * (wide / 2), ((b[0] - a[0]) / l) * (wide / 2)];
    const c = (p: V3): V3[] => [
      [p[0] - nx, p[1] + lo, p[2] - nz],
      [p[0] + nx, p[1] + lo, p[2] + nz],
      [p[0] + nx, p[1] + hi, p[2] + nz],
      [p[0] - nx, p[1] + hi, p[2] - nz],
    ];
    const [u, v] = [c(a), c(b)];
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      f.quad(m, u[j], u[i], v[i], v[j]);
    }
    f.quad(m, u[0], u[1], u[2], u[3]);
    f.quad(m, v[1], v[0], v[3], v[2]);
  };

  // ---- walls on both sides of the tracks and State Road, as far as the bank stands above them
  for (const [wall, m, back] of [[westWall, stone, -0.12], [eastWall, concrete, 0.12]] as [(z: number) => number, THREE.Material, number][]) {
    for (let z = 2092; z < 2246; z += 2) {
      const [a, b] = [[wall(z), z], [wall(z + 2), z + 2]] as P2[];
      const [ha, hb] = [high(a[0] + back, z), high(b[0] + back, z + 2)];
      const [la, lb] = [getRawTerrainHeight(...a), getRawTerrainHeight(...b)];
      if (ha - la < 0.2 && hb - lb < 0.2) continue;
      const mid: P2 = [(a[0] + b[0]) / 2, z + 1];
      const decked = onDeck(mid[0] - Math.sign(back) * 0.3, mid[1]);
      const up = decked ? -0.3 : 0.25;
      const q: V3[] = [[a[0], la - 0.8, a[1]], [b[0], lb - 0.8, b[1]], [b[0], hb + up, b[1]], [a[0], ha + up, a[1]]];
      if (back < 0) f.quad(m, q[1], q[0], q[3], q[2]);
      else f.quad(m, q[0], q[1], q[2], q[3]);
      if (!decked) {
        beam(cap, [a[0] + back, ha, a[1]], [b[0] + back, hb, b[1]], 0.5, 0.12, 0.34);
        if (Math.max(ha - la, hb - lb) > 1) {
          for (const y of [0.75, 1.2]) beam(rail, [a[0] + back, ha, a[1]], [b[0] + back, hb, b[1]], 0.05, y, y + 0.05);
          beam(rail, [a[0] + back, ha, a[1]], [a[0] + back, ha, a[1] + 0.06], 0.06, 0.3, 1.25);
          collider.addBarrierSegment(a[0] + back, a[1], b[0] + back, b[1], mix(la, ha, 0.4));
        }
      }
      if (Math.min(ha - la, hb - lb) > 0.6) collider.addBarrierSegment(a[0], a[1], b[0], b[1], undefined, mix(la, ha, 0.4));
    }
  }

  // ---- deck, drawn between its two edges; the road builder lays the asphalt on top
  const [north, south] = [span(DECK_NORTH), span(DECK_SOUTH)];
  const at = (s: number, t: number): P2 => {
    const [n, o] = [north(t), south(t)];
    return [mix(n[0], o[0], s), mix(n[1], o[1], s)];
  };
  const on = (s: number, t: number, y = 0): V3 => {
    const [x, z] = at(s, t);
    return [x, high(x, z) + y, z];
  };
  const steps = 8;
  const across = 10;
  for (let k = 0; k < steps; k++) for (let i = 0; i < across; i++) {
    const [t0, t1, s0, s1] = [k / steps, (k + 1) / steps, i / across, (i + 1) / across];
    f.quad(concrete, on(s0, t1, 0.03), on(s0, t0, 0.03), on(s1, t0, 0.03), on(s1, t1, 0.03));
    f.quad(under, on(s0, t0, -0.27), on(s0, t1, -0.27), on(s1, t1, -0.27), on(s1, t0, -0.27));
  }
  const pierAt = (s: number): number => {
    let [a, b] = [0, 1];
    for (let k = 0; k < 24; k++) {
      const t = (a + b) / 2;
      if (at(s, t)[0] < PIER_X) a = t;
      else b = t;
    }
    return a;
  };
  const beams = 12;
  for (let i = 0; i < beams; i++) {
    const s = mix(0.022, 0.978, i / (beams - 1));
    const p = pierAt(s);
    for (const [t0, t1] of [[0, p], [p, 1]]) {
      const [a, b] = [on(s, t0), on(s, t1)];
      beam(steel, a, b, 0.035, -DEPTH + 0.03, -0.27);
      for (const y of [-DEPTH, -0.31]) beam(steel, a, b, 0.34, y, y + 0.04);
    }
    if (i) for (const t of [0.02, p / 2, p - 0.02, p + 0.02, (p + 1) / 2, 0.98]) beam(steel, on(s, t), on(mix(0.022, 0.978, (i - 1) / (beams - 1)), t), 0.06, -0.85, -0.45);
  }

  // ---- pier: columns under a cap beam, with a low wall between them
  const foot = (s: number): V3 => {
    const [x, z] = at(s, pierAt(s));
    return [x, getRawTerrainHeight(x, z), z];
  };
  const seat = (s: number): V3 => on(s, pierAt(s));
  beam(concrete, seat(0), seat(1), 1.0, -DEPTH - 0.75, -DEPTH);
  beam(concrete, foot(0), foot(1), 0.75, -0.5, 1.05);
  for (let i = 0; i < 6; i++) {
    const s = mix(0.05, 0.95, i / 5);
    const [a, b] = [foot(s), seat(s)];
    beam(concrete, [a[0] - 0.4, a[1], a[2]], [a[0] + 0.4, a[1], a[2]], 0.8, -0.5, b[1] - a[1] - DEPTH - 0.7);
  }
  const [f0, f1] = [foot(0), foot(1)];
  collider.addBarrierSegment(f0[0], f0[2], f1[0], f1[2], undefined, f0[1] + 2);

  // ---- along both edges: concrete railing, carried on over the bank, with a fence above the tracks
  for (const [side, line] of [[0, DECK_NORTH], [1, DECK_SOUTH]] as [number, P2[]][]) {
    const pts: { p: V3; over: boolean; tracks: boolean }[] = [];
    const add = (x: number, z: number, over: boolean): void => void pts.push({ p: [x, high(x, z), z], over, tracks: over && x < PIER_X + 0.1 });
    const [w, e] = [at(side, 0), at(side, 1)];
    const before = line.filter(([x]) => x < w[0] - 1).slice(-2);
    for (const [x, z] of before) add(x, z, false);
    const p = pierAt(side);
    for (const t of [...Array.from({ length: 7 }, (_, i) => (p * i) / 6), ...Array.from({ length: 6 }, (_, i) => mix(p, 1, (i + 1) / 6))]) add(...at(side, t), true);
    for (const [x, z] of line.filter(([x]) => x > e[0] + 1).slice(0, 2)) add(x, z, false);
    for (let i = 0; i + 1 < pts.length; i++) {
      const [a, b] = [pts[i], pts[i + 1]];
      const over = a.over && b.over;
      beam(cap, a.p, b.p, 0.34, over ? -0.42 : -0.5, 1.02);
      beam(rail, a.p, b.p, 0.1, 1.2, 1.28);
      beam(rail, a.p, [a.p[0] + 0.05, a.p[1], a.p[2] + 0.05], 0.08, 1.0, 1.22);
      if (over && a.tracks && b.tracks) {
        const up = (q: V3, y: number): V3 => [q[0], q[1] + y, q[2]];
        f.quad(mesh, up(a.p, 1.02), up(b.p, 1.02), up(b.p, 2.75), up(a.p, 2.75));
        beam(rail, a.p, b.p, 0.05, 2.72, 2.77);
        beam(rail, a.p, [a.p[0] + 0.05, a.p[1], a.p[2] + 0.05], 0.06, 1.0, 2.77);
      }
      collider.addBarrierSegment(a.p[0], a.p[2], b.p[0], b.p[2], over ? a.p[1] - 1.5 : undefined);
    }
  }

  // ---- raised strip between the two roadways; the road builder lays the sidewalks
  for (let k = 0; k < steps; k++) {
    const [t0, t1] = [k / steps, (k + 1) / steps];
    beam(cap, on(0.5, t0), on(0.5, t1), 0.66, 0, 0.24);
  }
  f.finish(parent);
}

