/**
 * The building site of the new Revere High School at Wonderland: steel frame with its floors, bare ground, cranes,
 * trailers, piles and a fence. The outline, heights and floors follow the city's plans. Where each beam, crane and pile
 * stands is made up; it changes every week.
 */
import * as THREE from 'three';
import { getTerrainHeight } from '../data/elevation';
import { CORE, CORE_FLOORS, GATES, GRID_TURN, SITE, STREET_SIDE, WING, WING_FLOORS } from '../data/highSchool';
import { insideRing } from '../data/ballFields';
import { EMPTY_LOT } from '../data/goneBuildings';
import { finishTex, makeCanvas, put, seeded } from './landmarkKit';
import { layOnGround } from './revereLots';
import { batchStaticGroupByMaterial, type SpatialChunkManager } from './spatialChunks';
import type { SpatialColliderGrid } from './spatialGrid';

type Pt = [number, number];
type Mat = THREE.Material;

/** Boxes between two points, gathered into one shape. */
class Bars {
  private readonly pos: number[] = [];
  private readonly nor: number[] = [];
  private readonly uv: number[] = [];
  private readonly idx: number[] = [];

  /** A bar from a to b, `wide` across and `high` tall, its top at the height of the points. */
  add(a: [number, number, number], b: [number, number, number], wide: number, high: number): void {
    const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = d.length();
    if (len < 0.05) return;
    d.divideScalar(len);
    const side = Math.abs(d.y) > 0.9 ? new THREE.Vector3(Math.cos(GRID_TURN), 0, Math.sin(GRID_TURN)) : new THREE.Vector3(-d.z, 0, d.x).normalize();
    const up = new THREE.Vector3().crossVectors(side, d).normalize();
    if (up.y < 0) up.negate();
    const drop = Math.abs(d.y) > 0.9 ? 0 : high / 2;
    const at = (t: number, s: number, u: number): [number, number, number] => [
      a[0] + d.x * t + side.x * s + up.x * u, a[1] + d.y * t + side.y * s + up.y * u - drop, a[2] + d.z * t + side.z * s + up.z * u,
    ];
    const [w, h] = [wide / 2, high / 2];
    const faces: [[number, number], [number, number], THREE.Vector3][] = [
      [[-w, h], [w, h], up], [[w, -h], [-w, -h], up.clone().negate()], [[w, h], [w, -h], side], [[-w, -h], [-w, h], side.clone().negate()],
    ];
    for (const [p, q, n] of faces) {
      const i = this.pos.length / 3;
      this.pos.push(...at(0, ...p), ...at(len, ...p), ...at(len, ...q), ...at(0, ...q));
      for (let k = 0; k < 4; k++) this.nor.push(n.x, n.y, n.z);
      this.uv.push(0, 0, len, 0, len, 1, 0, 1);
      // Wind the face so it looks along its normal
      const [A, B, C] = [new THREE.Vector3().fromArray(this.pos, i * 3), new THREE.Vector3().fromArray(this.pos, i * 3 + 3), new THREE.Vector3().fromArray(this.pos, i * 3 + 6)];
      if (B.sub(A).cross(C.sub(A)).dot(n) > 0) this.idx.push(i, i + 1, i + 2, i, i + 2, i + 3);
      else this.idx.push(i, i + 2, i + 1, i, i + 3, i + 2);
    }
  }

  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setIndex(this.idx);
    return g;
  }
}

/** A flat floor seen from above and from below. */
function slab(ring: Pt[], y: number, thick: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thick, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y - thick, 0);
  const [p, uv] = [g.getAttribute('position'), g.getAttribute('uv')];
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 3, p.getZ(i) / 3);
  return g;
}

const COLUMN = 9.1;

/** Columns on a grid inside an outline and along its rim, beams between them at every floor, and the floors. */
function frame(g: THREE.Group, ring: Pt[], floors: number[], steel: Mat, deck: Mat, concrete: Mat, poured: number): void {
  const bars = new Bars();
  const [c, s] = [Math.cos(GRID_TURN), Math.sin(GRID_TURN)];
  const [ox, oz] = ring[0];
  const world = (i: number, k: number): Pt => [ox + (c * i - s * k) * COLUMN, oz + (s * i + c * k) * COLUMN];
  const top = floors[floors.length - 1];
  const inside = new Set<string>();
  for (let i = -30; i <= 30; i++) for (let k = -30; k <= 30; k++) {
    const [x, z] = world(i, k);
    if (insideRing(ring, x, z)) inside.add(`${i},${k}`);
  }
  const column = (x: number, z: number): void => bars.add([x, getTerrainHeight(x, z) - 0.3, z], [x, top, z], 0.34, 0.34);
  for (const key of inside) {
    const [i, k] = key.split(',').map(Number);
    const [x, z] = world(i, k);
    column(x, z);
    for (const y of floors) {
      if (inside.has(`${i + 1},${k}`)) bars.add([x, y - 0.14, z], [world(i + 1, k)[0], y - 0.14, world(i + 1, k)[1]], 0.24, 0.52);
      if (inside.has(`${i},${k + 1}`)) {
        const [u, v] = world(i, k + 1);
        bars.add([x, y - 0.14, z], [u, y - 0.14, v], 0.24, 0.52);
        // Lighter joists halfway
        if (inside.has(`${i + 1},${k}`) && inside.has(`${i + 1},${k + 1}`)) {
          const [m, n] = [world(i + 0.5, k), world(i + 0.5, k + 1)];
          bars.add([m[0], y - 0.14, m[1]], [n[0], y - 0.14, n[1]], 0.16, 0.36);
        }
      }
    }
  }
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.round(l / COLUMN));
    for (let k = 0; k < n; k++) {
      const p: Pt = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n];
      const q: Pt = [a[0] + ((b[0] - a[0]) * (k + 1)) / n, a[1] + ((b[1] - a[1]) * (k + 1)) / n];
      column(...p);
      floors.forEach((y, f) => {
        bars.add([p[0], y - 0.12, p[1]], [q[0], y - 0.12, q[1]], 0.24, 0.6);
        // Cables along the open edges keep people from falling
        for (const h of [0.55, 1.07]) bars.add([p[0], y + h, p[1]], [q[0], y + h, q[1]], 0.02, 0.02);
        bars.add([p[0], y, p[1]], [p[0], y + 1.1, p[1]], 0.05, 0.05);
        // A brace here and there from floor to floor
        if (f && (i * 7 + k * 3) % 11 === 0) bars.add([p[0], floors[f - 1], p[1]], [q[0], y - 0.4, q[1]], 0.18, 0.18);
      });
    }
  });
  g.add(new THREE.Mesh(bars.build(), steel));
  floors.forEach((y, f) => g.add(new THREE.Mesh(slab(ring, y, 0.14), f < poured ? concrete : deck)));
}

/** Bare ground: sand, gravel and mud with tire marks. */
function dirtTexture(): THREE.Texture {
  const S = 512;
  const [c, g] = makeCanvas(S, S);
  const rnd = seeded(41);
  g.fillStyle = '#857662';
  g.fillRect(0, 0, S, S);
  const spot = (color: string, n: number, lo: number, hi: number): void => {
    g.fillStyle = color;
    for (let i = 0; i < n; i++) {
      const [x, y, r] = [rnd() * S, rnd() * S, lo + rnd() * (hi - lo)];
      for (const [a, b] of [[0, 0], [S, 0], [-S, 0], [0, S], [0, -S]]) {
        g.beginPath();
        g.ellipse(x + a, y + b, r, r * (0.5 + rnd() * 0.5), 0.6, 0, Math.PI * 2);
        g.fill();
      }
    }
  };
  spot('rgba(120,104,82,0.10)', 60, 30, 90);
  spot('rgba(160,146,122,0.12)', 60, 25, 80);
  spot('rgba(70,60,48,0.12)', 26, 20, 70);
  g.lineWidth = 3;
  for (let i = 0; i < 9; i++) {
    const [x, k] = [rnd() * S, (rnd() - 0.5) * 60];
    for (const o of [0, 26]) for (let y = 0; y < S; y += 7) {
      g.fillStyle = 'rgba(62,52,40,0.22)';
      g.fillRect(((x + o + Math.sin((y / S) * Math.PI * 2) * k) % S + S) % S, y, 9, 4);
    }
  }
  spot('rgba(214,204,186,0.45)', 1500, 0.6, 1.7);
  spot('rgba(84,74,62,0.4)', 1300, 0.6, 1.8);
  return finishTex(c, true);
}

function stoneTexture(): THREE.Texture {
  const [c, g] = makeCanvas(256, 256);
  const rnd = seeded(8);
  g.fillStyle = '#8c8a84';
  g.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 5200; i++) {
    const v = 105 + rnd() * 95;
    g.fillStyle = `rgba(${v},${v - 3},${v - 9},0.75)`;
    g.fillRect(rnd() * 256, rnd() * 256, 1.5 + rnd() * 3, 1.5 + rnd() * 2.5);
  }
  return finishTex(c, true);
}

export function buildHighSchoolSite(parent: THREE.Group, chunkMgr: SpatialChunkManager, collider: SpatialColliderGrid): void {
  const g = new THREE.Group();
  g.name = 'HighSchoolSite';
  const m = (color: number, roughness = 0.75, metalness = 0, more: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness, ...more });
  const steel = m(0x7b7f83, 0.7, 0.25);
  const deck = m(0xa9afb2, 0.5, 0.45);
  const concrete = m(0xb7b4ac, 0.95);
  const [yellow, dark, white, rust, orange, glass] = [m(0xe0a51c, 0.5, 0.1), m(0x25282b, 0.8), m(0xe7e8e6, 0.6), m(0x8a4a30, 0.85, 0.1), m(0xd9632a, 0.6), m(0x35434d, 0.25, 0.3)];

  // The ground
  const dirt = new THREE.Mesh(layOnGround([SITE], 0.045), new THREE.MeshStandardMaterial({ map: dirtTexture(), roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  const [uv, p] = [dirt.geometry.getAttribute('uv'), dirt.geometry.getAttribute('position')];
  for (let i = 0; i < uv.count; i++) uv.setXY(i, p.getX(i) / 16, p.getZ(i) / 16);
  g.add(dirt);
  // Crushed stone where the trucks run: in at one gate, past the frame and out at the other, and a yard by the trailers
  const track: Pt[] = [[-117, 884], [-112, 866], [-95, 850], [-40, 826], [20, 804], [66, 776], [92, 742], [126, 706], [170, 672], [193, 650]];
  const strip: Pt[] = [];
  for (const side of [1, -1]) {
    const line = side > 0 ? track : [...track].reverse();
    line.forEach((q, i) => {
      const [a, b] = [line[Math.max(0, i - 1)], line[Math.min(line.length - 1, i + 1)]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      strip.push([q[0] + ((b[1] - a[1]) / l) * 4.6, q[1] - ((b[0] - a[0]) / l) * 4.6]);
    });
  }
  const stone = new THREE.MeshStandardMaterial({ map: stoneTexture(), roughness: 1, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  for (const ring of [strip, [[40, 700], [66, 684], [88, 716], [60, 734]] as Pt[]]) {
    const road = new THREE.Mesh(layOnGround([ring], 0.06), stone);
    const [u, v] = [road.geometry.getAttribute('uv'), road.geometry.getAttribute('position')];
    for (let i = 0; i < u.count; i++) u.setXY(i, v.getX(i) / 5, v.getZ(i) / 5);
    g.add(road);
  }

  frame(g, WING, WING_FLOORS, steel, deck, concrete, 3);
  frame(g, CORE, CORE_FLOORS, steel, deck, concrete, 1);
  // Yellow sheathing on studs has begun on the side toward the marsh
  const sheet = m(0xd9b43a, 0.9);
  for (const [a, b] of [[CORE[7], CORE[6]], [CORE[5], CORE[4]]]) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const turn = -Math.atan2(b[1] - a[1], b[0] - a[0]);
    for (let k = 0; k * 1.22 < l - 1; k++) for (let f = 0; f < 2; f++) {
      if (f === 1 && k % 7 > 3) continue;
      const t = ((k + 0.5) * 1.22) / l;
      if (k % 5 === 2) continue;
      put(g, new THREE.BoxGeometry(1.2, f ? 7.6 : 5, 0.05), sheet, a[0] + (b[0] - a[0]) * t, (f ? 11.6 : 6) + (f ? 3.8 : 2.6), a[1] + (b[1] - a[1]) * t, turn);
    }
  }
  // Solid from outside: the building and what stands around it
  for (const ring of [WING, CORE]) ring.forEach((a, i) => collider.addBarrierSegment(a[0], a[1], ring[(i + 1) % ring.length][0], ring[(i + 1) % ring.length][1]));

  const group = (x: number, z: number, turn: number, r = 0): THREE.Group => {
    const o = new THREE.Group();
    o.position.set(x, getTerrainHeight(x, z), z);
    o.rotation.y = turn;
    g.add(o);
    if (r) for (let i = 0; i < 4; i++) {
      const [a, b] = [(i * Math.PI) / 2 + turn, ((i + 1) * Math.PI) / 2 + turn];
      collider.addBarrierSegment(x + Math.cos(a) * r, z - Math.sin(a) * r, x + Math.cos(b) * r, z - Math.sin(b) * r);
    }
    return o;
  };
  const box = (o: THREE.Object3D, mat: Mat, w: number, h: number, d: number, x: number, y: number, z: number): THREE.Mesh => put(o, new THREE.BoxGeometry(w, h, d), mat, x, y, z, 0, true);

  // Two crawler cranes with lattice booms over the frame
  for (const [x, z, turn, reach, tilt] of [[-18, 728, 2.75, 52, 1.02], [-196, 742, -0.35, 46, 1.08]] as number[][]) {
    const o = group(x, z, turn, 4.5);
    for (const s of [-2.3, 2.3]) box(o, dark, 7.4, 1.1, 1, 0, 0.6, s);
    box(o, dark, 3.2, 0.5, 3.2, 0, 1.3, 0);
    box(o, yellow, 7.2, 1.9, 3, -1.4, 2.6, 0);
    box(o, dark, 1.8, 2.2, 3.4, -5.4, 2.7, 0);
    box(o, glass, 1.7, 1.9, 1.2, 2.6, 2.7, 1.8);
    const boom = new Bars();
    const tip: [number, number, number] = [2.4 + Math.cos(tilt) * reach, 2.6 + Math.sin(tilt) * reach, 0];
    const at = (t: number, u: number, v: number): [number, number, number] => {
      const k = Math.min(1, t * 9, (1 - t) * 9 + 0.15);
      return [2.4 + (tip[0] - 2.4) * t - Math.sin(tilt) * u * k, 2.6 + (tip[1] - 2.6) * t + Math.cos(tilt) * u * k, v * k];
    };
    const n = 22;
    for (let i = 0; i < n; i++) for (const [u, v, u2, v2] of [[0.7, 0.7, 0.7, -0.7], [0.7, -0.7, -0.7, -0.7], [-0.7, -0.7, -0.7, 0.7], [-0.7, 0.7, 0.7, 0.7]]) {
      boom.add(at(i / n, u, v), at((i + 1) / n, u, v), 0.12, 0.12);
      boom.add(at(i / n, u, v), at((i + 1) / n, u2, v2), 0.06, 0.06);
    }
    // Lines from the winch to the tip, and the hook
    boom.add([-4, 3.6, 0.5], [tip[0], tip[1], 0.3], 0.05, 0.05);
    boom.add([-4, 3.6, -0.5], [tip[0], tip[1], -0.3], 0.05, 0.05);
    boom.add([tip[0] + 0.4, tip[1], 0], [tip[0] + 0.4, tip[1] - 14, 0], 0.05, 0.05);
    o.add(new THREE.Mesh(boom.build(), yellow));
    box(o, dark, 0.7, 1.3, 0.5, tip[0] + 0.4, tip[1] - 14.6, 0);
  }

  // Excavators
  for (const [x, z, turn] of [[72, 660, 0.7], [-150, 852, 2.4], [150, 560, -1.2]]) {
    const o = group(x, z, turn, 2.6);
    for (const s of [-1.2, 1.2]) box(o, dark, 4.2, 0.8, 0.6, 0, 0.42, s);
    box(o, yellow, 3.6, 1.3, 2.6, -0.5, 1.7, 0);
    box(o, glass, 1.5, 1.6, 1, 0.8, 2.6, 0.75);
    const arm = new Bars();
    arm.add([1, 2, -0.3], [4.6, 4.9, -0.3], 0.4, 0.5);
    arm.add([4.5, 5, -0.3], [6.9, 2, -0.3], 0.32, 0.4);
    o.add(new THREE.Mesh(arm.build(), yellow));
    box(o, dark, 1, 0.9, 1.1, 6.8, 1.2, -0.3);
  }

  // Office trailers by the parkway gate, containers and stacks of steel
  for (let i = 0; i < 5; i++) {
    const o = group(-66 + i * 16.5, 838 - i * 7.4, 0.42);
    box(o, white, 14.6, 2.7, 3.5, 0, 1.95, 0);
    box(o, dark, 14.8, 0.12, 3.7, 0, 3.36, 0);
    for (const u of [-5, -1.6, 4.6]) for (const s of [-1.77, 1.77]) box(o, glass, 1.5, 0.9, 0.06, u, 2.2, s);
    box(o, dark, 14.6, 0.5, 3.3, 0, 0.35, 0);
    box(o, dark, 0.95, 2, 0.06, 1.7, 1.7, -1.77);
    box(o, concrete, 1.6, 0.6, 1.1, 1.7, 0.3, -2.3);
    const [x, z] = [o.position.x, o.position.z];
    collider.addBarrierSegment(x - 7.3 * Math.cos(0.42), z + 7.3 * Math.sin(0.42), x + 7.3 * Math.cos(0.42), z - 7.3 * Math.sin(0.42));
  }
  const boxes: [number, number, number, Mat][] = [[-8, 700, 1.1, m(0x2f5f8a, 0.7, 0.2)], [2, 697, 1.1, rust], [112, 690, 0.9, m(0x3f6b4a, 0.7, 0.2)], [-205, 850, 1.5, orange]];
  for (const [x, z, turn, mat] of boxes) {
    const o = group(x, z, turn, 3.2);
    box(o, mat, 6.1, 2.6, 2.44, 0, 1.35, 0);
    for (let k = -9; k <= 9; k++) box(o, mat, 0.12, 2.3, 2.52, k * 0.32, 1.35, 0);
  }
  for (const [x, z, turn] of [[30, 716, 0.4], [44, 722, 0.4], [-118, 672, 0.55], [22, 742, -0.3]]) {
    const o = group(x, z, turn);
    for (let k = 0; k < 9; k++) box(o, k % 4 === 3 ? rust : steel, 11, 0.42, 0.3, 0, 0.35 + Math.floor(k / 5) * 0.55, (k % 5) * 0.62 - 1.2);
    for (const u of [-3.6, 3.6]) box(o, m(0x8a6d48, 0.9), 0.16, 0.14, 3.4, u, 0.08, 0);
  }

  // Heaps of soil and gravel
  const heaps: [number, number, number, number][] = [[118, 590, 13, 4.6], [136, 606, 10, 3.4], [92, 604, 9, 3], [174, 520, 14, 4.2], [-190, 885, 11, 3.6], [-168, 878, 8, 2.6], [60, 575, 8, 2.4]];
  const soil = new THREE.MeshStandardMaterial({ map: dirtTexture(), color: 0xb8a48a, roughness: 1 });
  const rnd = seeded(12);
  for (const [x, z, r, h] of heaps) {
    const cone = new THREE.ConeGeometry(r, h, 18, 5);
    const v = cone.getAttribute('position');
    for (let i = 0; i < v.count; i++) {
      const t = v.getY(i) / h + 0.5;
      const k = (1 - t) * (0.86 + 0.14 * Math.sin(Math.atan2(v.getZ(i), v.getX(i)) * 3 + x)) + t * 0.12;
      const a = Math.atan2(v.getZ(i), v.getX(i));
      const flatTop = Math.min(t, 0.86 + rnd() * 0.04);
      v.setXYZ(i, Math.cos(a) * r * k * (0.75 + 0.25 * (1 - t)), flatTop * h - 0.1, Math.sin(a) * r * k);
    }
    cone.computeVertexNormals();
    put(g, cone, soil, x, getTerrainHeight(x, z), z, 0, true);
    for (let i = 0; i < 6; i++) {
      const [a, b] = [(i * Math.PI) / 3, ((i + 1) * Math.PI) / 3];
      collider.addBarrierSegment(x + Math.cos(a) * r * 0.7, z + Math.sin(a) * r * 0.7, x + Math.cos(b) * r * 0.7, z + Math.sin(b) * r * 0.7);
    }
  }

  // Fence with green screens along the streets, open at the two gates
  const screen = m(0x2c5a45, 0.9, 0, { side: THREE.DoubleSide });
  const post = m(0x9aa0a4, 0.5, 0.6);
  for (let i = 1; i < STREET_SIDE.length; i++) {
    const [a, b] = [STREET_SIDE[i - 1], STREET_SIDE[i]];
    const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 3));
    for (let k = 0; k < n; k++) {
      const at = (t: number): Pt => [a[0] + ((b[0] - a[0]) * t) / n, a[1] + ((b[1] - a[1]) * t) / n];
      const [q, r, mid] = [at(k), at(k + 1), at(k + 0.5)];
      put(g, new THREE.CylinderGeometry(0.04, 0.04, 2.6, 6), post, q[0], getTerrainHeight(...q) + 1.3, q[1]);
      if (GATES.some(([x, z]) => Math.hypot(mid[0] - x, mid[1] - z) < 7)) continue;
      const l = Math.hypot(r[0] - q[0], r[1] - q[1]);
      const plane = put(g, new THREE.PlaneGeometry(l, 2.2), screen, mid[0], getTerrainHeight(...mid) + 1.3, mid[1], -Math.atan2(r[1] - q[1], r[0] - q[0]));
      plane.rotation.order = 'YXZ';
      plane.rotation.z = Math.atan2(getTerrainHeight(...r) - getTerrainHeight(...q), l);
      collider.addBarrierSegment(q[0], q[1], r[0], r[1]);
    }
  }
  // The lot where the trailer park was has the same bare ground
  const lot = new THREE.Mesh(layOnGround([EMPTY_LOT], 0.035), new THREE.MeshStandardMaterial({ map: dirtTexture(), color: 0xc9c3b8, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  const [lu, lp] = [lot.geometry.getAttribute('uv'), lot.geometry.getAttribute('position')];
  for (let i = 0; i < lu.count; i++) lu.setXY(i, lp.getX(i) / 16, lp.getZ(i) / 16);
  g.add(lot);
  batchStaticGroupByMaterial(g, parent, chunkMgr, { chunkSize: 260, maxDist: 1300, shadowDist: 130 });
}
