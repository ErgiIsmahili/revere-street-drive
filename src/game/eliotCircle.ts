/**
 * Draws what stands on and around Eliot Circle: curbs, walks, lawns, the promenade's wall, parking lines, crosswalks,
 * planting and lights. The outlines come from `src/data/eliotCircle.ts`; the asphalt itself is laid with the streets.
 */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {
  BEDS, CIRCLE, CIRCLE_BENCHES, CIRCLE_LAMPS, CIRCLE_SIGNS, CROSSWALKS, CURBS, ISLAND_R, LAWNS, OPEN_EDGES, PAVEMENT, STALLS, STONE, WALKS, WALL, around, curbAt,
} from '../data/eliotCircle';
import { getTerrainHeight } from '../data/elevation';
import { SIDEWALK_HEIGHT } from '../data/revereCity';
import { grows } from './groundCover';
import { finishTex, makeCanvas, put, seeded } from './landmarkKit';
import { layOnGround } from './revereLots';
import type { SpatialChunkManager } from './spatialChunks';

type Pt = [number, number];
/** The asphalt lies a finger's width above the streets that run into it, and hides their lane lines. */
const ASPHALT = 0.107;
const PAINT = ASPHALT + 0.012;
const TOP = SIDEWALK_HEIGHT;

const ring = (r: number, n = 72): Pt[] => Array.from({ length: n }, (_, i) => around((i / n) * 360, r));

/** The pavement of the whole circle, for the mesh of the city's streets. The island stands on top of it. */
export const circlePavement = (): THREE.BufferGeometry => layOnGround([PAVEMENT], ASPHALT);

/** Poured concrete in slabs of a meter and a half, a shade warmer here and cooler there. One tile is six meters. */
function concrete(): THREE.CanvasTexture {
  const S = 512;
  const [c, g] = makeCanvas(S, S);
  const rnd = seeded(41);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    const v = 152 + Math.floor(rnd() * 16);
    g.fillStyle = `rgb(${v + 2},${v - 1},${v - 8})`;
    g.fillRect((i * S) / 4, (j * S) / 4, S / 4, S / 4);
  }
  for (let i = 0; i < 26000; i++) {
    const v = Math.floor(rnd() * 255);
    g.fillStyle = `rgba(${v},${v},${v},0.09)`;
    g.fillRect(rnd() * S, rnd() * S, 1 + rnd() * 2, 1 + rnd() * 2);
  }
  g.fillStyle = 'rgba(70,66,60,0.55)';
  for (let i = 0; i < 4; i++) {
    g.fillRect((i * S) / 4, 0, 1.5, S);
    g.fillRect(0, (i * S) / 4, S, 1.5);
  }
  return finishTex(c, true);
}

/** Grass that is mown now and then, or dark mulch. */
function growth(base: [number, number, number], grain: number, seed: number): THREE.CanvasTexture {
  const S = 512;
  const [c, g] = makeCanvas(S, S);
  const rnd = seeded(seed);
  const img = g.createImageData(S, S);
  // Soft patches of three sizes that meet at the edges of the tile
  const nets = [5, 11, 27].map((n) => ({ n, v: Array.from({ length: n * n }, () => rnd() - 0.5) }));
  const soft = (t: number): number => t * t * (3 - 2 * t);
  const patch = (net: { n: number; v: number[] }, x: number, y: number): number => {
    const [u, w] = [(x / S) * net.n, (y / S) * net.n];
    const [i, j, a, b] = [Math.floor(u), Math.floor(w), soft(u % 1), soft(w % 1)];
    const at = (p: number, q: number): number => net.v[(q % net.n) * net.n + (p % net.n)];
    return (at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b;
  };
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let n = (rnd() - 0.5) * grain;
    for (const net of nets) n += patch(net, x, y) * grain * 0.55;
    const i = (y * S + x) * 4;
    for (let k = 0; k < 3; k++) img.data[i + k] = base[k] + n * (k === 2 ? 0.6 : 1);
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return finishTex(c, true);
}

/** The white wheelchair on its blue square. */
function accessible(): THREE.CanvasTexture {
  const [c, g] = makeCanvas(128, 128);
  g.fillStyle = '#2f6fb3';
  g.fillRect(0, 0, 128, 128);
  g.strokeStyle = g.fillStyle = '#f1f3f4';
  g.lineWidth = 8;
  g.beginPath();
  g.arc(58, 80, 24, -0.4, 3.6);
  g.moveTo(56, 42);
  g.lineTo(58, 74);
  g.lineTo(84, 74);
  g.lineTo(96, 102);
  g.moveTo(57, 56);
  g.lineTo(80, 56);
  g.stroke();
  g.beginPath();
  g.arc(55, 27, 9, 0, 7);
  g.fill();
  return finishTex(c, false);
}

/** A band `width` wide along a line, to the left of it as seen from above, with both sides down to `low`. */
function band(line: Pt[], width: number, top: number, low: number, closed = false): THREE.BufferGeometry {
  const n = line.length;
  const out = line.map((p, i): Pt => {
    const [a, b] = [closed ? line[(i + n - 1) % n] : line[Math.max(0, i - 1)], closed ? line[(i + 1) % n] : line[Math.min(n - 1, i + 1)]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [p[0] + ((b[1] - a[1]) / l) * width, p[1] - ((b[0] - a[0]) / l) * width];
  });
  const [pos, uv, index]: number[][] = [[], [], []];
  const face = (p: Pt, q: Pt, yp: number, yq: number, r: Pt, s: Pt, yr: number, ys: number, u0: number, u1: number, v: number): void => {
    const at = pos.length / 3;
    pos.push(p[0], getTerrainHeight(...p) + yp, p[1], q[0], getTerrainHeight(...q) + yq, q[1], r[0], getTerrainHeight(...r) + yr, r[1], s[0], getTerrainHeight(...s) + ys, s[1]);
    uv.push(u0, 0, u1, 0, u1, v, u0, v);
    index.push(at, at + 1, at + 2, at, at + 2, at + 3);
  };
  let run = 0;
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const j = (i + 1) % n;
    const [a, b, c, d] = [line[i], line[j], out[j], out[i]];
    const next = run + Math.hypot(b[0] - a[0], b[1] - a[1]) / 6;
    face(a, b, top, top, c, d, top, top, run, next, width / 6);
    face(a, b, low, low, b, a, top, top, run, next, 0.04);
    face(d, c, low, low, c, d, top, top, run, next, 0.04);
    run = next;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

const stripe = (a: Pt, b: Pt, width: number): Pt[] => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const n: Pt = [(-(b[1] - a[1]) / l) * (width / 2), ((b[0] - a[0]) / l) * (width / 2)];
  return [[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]];
};
const between = (a: Pt, b: Pt, t: number): Pt => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

export function buildEliotCircle(parent: THREE.Group, chunkMgr: SpatialChunkManager, lampGlow: THREE.Material): void {
  let g = new THREE.Group();
  g.name = 'eliot-circle';
  const ground = g;
  const slab = concrete();
  const grassMap = growth([98, 114, 55], 46, 5);
  const matte = (more: THREE.MeshStandardMaterialParameters, factor = 0): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ roughness: 0.95, side: THREE.DoubleSide, ...(factor && { polygonOffset: true, polygonOffsetFactor: factor, polygonOffsetUnits: factor }), ...more });
  const mat = {
    concrete: matte({ map: slab }),
    granite: matte({ color: 0xa7a49d, roughness: 0.9 }),
    grass: grows(matte({ map: grassMap }, -1)),
    mulch: matte({ map: growth([74, 58, 44], 40, 9) }, -2),
    paint: matte({ color: 0xdedcd3, roughness: 0.8 }, -3),
    leaf: grows(new THREE.MeshStandardMaterial({ color: 0x56693a, roughness: 0.95, flatShading: true }), 0.6),
    stone: new THREE.MeshStandardMaterial({ color: 0x9b968c, roughness: 0.92, flatShading: true }),
    steel: new THREE.MeshStandardMaterial({ color: 0x8f9599, roughness: 0.5, metalness: 0.55 }),
    wood: new THREE.MeshStandardMaterial({ color: 0x6b4c35, roughness: 0.85 }),
    board: new THREE.MeshStandardMaterial({ color: 0xe9e7df, roughness: 0.7 }),
  };
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, cast = false): void => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.receiveShadow = true;
    mesh.castShadow = cast;
    g.add(mesh);
  };
  /** Lays outlines on the ground; the texture repeats every `tile` meters. */
  const lay = (outlines: Pt[][][], rise: number, m: THREE.Material, tile = 6): void => {
    const geo = mergeGeometries(outlines.map((rings) => layOnGround(rings, rise)))!;
    const uv = geo.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tile, uv.getY(i) / tile);
    add(geo, m);
  };

  lay(WALKS.map((w) => [w]), TOP, mat.concrete);
  lay([...LAWNS.map((l) => [l]), [ring(ISLAND_R - 0.7)]], TOP + 0.012, mat.grass, 13);
  lay([...BEDS.map((b) => [b]), [ring(3.4, 28).map(([x, z]): Pt => [x - 1.3, z - 0.7])], [ring(STONE.r, 24).map(([x, z]): Pt => [x - CIRCLE.x + STONE.x, z - CIRCLE.z + STONE.z])]], TOP + 0.03, mat.mulch, 5);

  // Granite along the pavement, a curb and a band of pavers around the grass in the middle
  add(mergeGeometries([...CURBS.map((c) => band(c, 0.17, TOP + 0.006, -0.05)), band(ring(ISLAND_R), -0.17, TOP + 0.006, -0.05, true)])!, mat.granite);
  add(band(ring(ISLAND_R - 0.17), -0.55, TOP, 0.05, true), mat.concrete);
  // Where a walk ends above sand or grass its side shows, and a low wall runs around the bend
  add(mergeGeometries(OPEN_EDGES.map((e) => band(e, 0.02, TOP, -1.1)))!, mat.concrete);
  add(band(WALL, 0.34, TOP + 0.42, -1.2), mat.concrete, true);

  // ---- paint
  const lines: Pt[][] = [];
  for (let s = 0; s <= STALLS.count; s++) {
    const deg = STALLS.from + s * STALLS.step;
    const r = curbAt(deg);
    lines.push(stripe(around(deg, r - 0.1), around(deg, r - STALLS.deep), 0.1));
  }
  const [, open, shut, end] = STALLS.accessible;
  for (const deg of [open, shut, end]) lines.push(stripe(around(deg, curbAt(deg) - 0.1), around(deg, curbAt(deg) - STALLS.deep), 0.1));
  for (let k = 0; k < 6; k++) {
    const at = (t: number, deep: number): Pt => around(open + (shut - open) * t, curbAt(open + (shut - open) * t) - deep);
    const from = 0.2 + k * 0.95;
    lines.push(stripe(at(0.03, Math.min(from + 1.5, STALLS.deep)), at(0.97, Math.max(0.15, from - 0.5)), 0.14));
  }
  lines.push(stripe(around(open, curbAt(open) - STALLS.deep), around(shut, curbAt(shut) - STALLS.deep), 0.1));
  for (const { a, b, bars } of CROSSWALKS) {
    lines.push(stripe(...a, 0.26), stripe(...b, 0.26));
    for (let k = 0; k <= bars; k++) lines.push(stripe(between(...a, 0.02 + (0.96 * k) / bars), between(...b, 0.02 + (0.96 * k) / bars), 0.3));
  }
  lay(lines.map((l) => [l]), PAINT, mat.paint);
  const chair = matte({ map: accessible() }, -3);
  for (const deg of [(STALLS.accessible[0] + open) / 2, (shut + end) / 2]) {
    const [x, z] = around(deg, curbAt(deg) - STALLS.deep + 0.75);
    const square = new THREE.Mesh(new THREE.PlaneGeometry(1.35, 1.35).rotateX(-Math.PI / 2), chair);
    square.position.set(x, getTerrainHeight(x, z) + PAINT + 0.004, z);
    square.rotation.y = Math.PI - (deg * Math.PI) / 180;
    g.add(square);
  }

  // From here on small things, which need not be drawn from afar
  g = new THREE.Group();
  g.name = 'eliot-circle-things';

  // ---- low planting and stones in the beds: made up, the photo shows only that something grows there
  const rnd = seeded(23);
  const [bushes, rocks]: THREE.Matrix4[][] = [[], []];
  const drop = (list: THREE.Matrix4[], x: number, z: number, s: number, flat: number): void => {
    list.push(new THREE.Matrix4().compose(new THREE.Vector3(x, getTerrainHeight(x, z) + TOP + s * flat * 0.6, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, rnd() * 6, 0)), new THREE.Vector3(s, s * flat, s)));
  };
  for (let k = 0; k < 34; k++) {
    const [a, r] = [rnd() * 6.28, 3.1 * Math.sqrt(rnd())];
    drop(k % 3 ? bushes : rocks, CIRCLE.x - 1.3 + Math.cos(a) * r, CIRCLE.z - 0.7 + Math.sin(a) * r, k % 3 ? 0.35 + rnd() * 0.3 : 0.2 + rnd() * 0.18, k % 3 ? 0.85 : 0.6);
  }
  for (let k = 0; k < 15; k++) drop(bushes, STONE.x + Math.cos(k * 0.419) * (STONE.r - 0.6), STONE.z + Math.sin(k * 0.419) * (STONE.r - 0.6), 0.42 + rnd() * 0.12, 0.8);
  for (const [i, [cx, cz]] of ([[453.2, 1882.6], [489.6, 1921.9]] as Pt[]).entries()) for (let k = 0; k < 7; k++) drop(bushes, cx + (k - 3) * (i ? 0.45 : 0.8), cz + (k - 3) * (i ? 0.5 : 0.62) + (rnd() - 0.5) * 1.1, 0.35 + rnd() * 0.2, 0.8);
  for (const [list, m] of [[bushes, mat.leaf], [rocks, mat.stone]] as [THREE.Matrix4[], THREE.Material][]) {
    const inst = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), m, list.length);
    list.forEach((q, i) => inst.setMatrixAt(i, q));
    inst.receiveShadow = inst.castShadow = true;
    g.add(inst);
  }
  const at = (x: number, z: number, rise: number): number => getTerrainHeight(x, z) + rise;
  put(g, new THREE.BoxGeometry(1.5, 1.1, 0.45), mat.stone, STONE.x, at(STONE.x, STONE.z, TOP + 0.5), STONE.z, 0.6);

  for (const [x, z] of CIRCLE_SIGNS) {
    const turn = Math.atan2(x - CIRCLE.x, z - CIRCLE.z);
    put(g, new THREE.BoxGeometry(1.5, 0.8, 0.07), mat.board, x, at(x, z, TOP + 0.95), z, turn);
    for (const s of [-0.6, 0.6]) put(g, new THREE.BoxGeometry(0.09, 1.4, 0.09), mat.wood, x + Math.cos(turn) * s, at(x, z, TOP + 0.65), z - Math.sin(turn) * s, turn);
  }
  for (const [x, z, deg] of CIRCLE_BENCHES) {
    const turn = Math.PI - (deg * Math.PI) / 180;
    const bench = new THREE.Group();
    put(bench, new THREE.BoxGeometry(1.9, 0.07, 0.45), mat.wood, 0, 0.45, 0.05, 0);
    put(bench, new THREE.BoxGeometry(1.9, 0.42, 0.06), mat.wood, 0, 0.74, -0.2, 0);
    for (const s of [-0.75, 0.75]) put(bench, new THREE.BoxGeometry(0.07, 0.45, 0.45), mat.steel, s, 0.22, 0, 0);
    bench.position.set(x, at(x, z, TOP), z);
    bench.rotation.y = turn;
    g.add(bench);
  }
  // Steel light poles with one arm toward the middle of the circle
  for (const [x, z] of CIRCLE_LAMPS) {
    const lamp = new THREE.Group();
    put(lamp, new THREE.CylinderGeometry(0.07, 0.12, 8.6, 8), mat.steel, 0, 4.3, 0, 0);
    put(lamp, new THREE.BoxGeometry(0.07, 0.07, 3.1), mat.steel, 0, 8.55, 1.5, 0);
    put(lamp, new THREE.BoxGeometry(0.3, 0.14, 0.72), mat.steel, 0, 8.52, 3.2, 0);
    put(lamp, new THREE.BoxGeometry(0.22, 0.04, 0.5), lampGlow, 0, 8.43, 3.2, 0);
    lamp.position.set(x, at(x, z, TOP - 0.05), z);
    lamp.rotation.y = Math.atan2(CIRCLE.x - x, CIRCLE.z - z);
    g.add(lamp);
  }
  g.traverse((o) => {
    if (o instanceof THREE.Mesh && o.geometry instanceof THREE.CylinderGeometry) o.castShadow = true;
  });
  parent.add(ground, g);
  chunkMgr.register(ground, 480, 1880, 100, 700, 0);
  chunkMgr.register(g, 475, 1895, 60, 320, 0);
}
