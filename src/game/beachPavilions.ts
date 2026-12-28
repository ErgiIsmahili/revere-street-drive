/**
 * The clock of Revere Beach, the plaza around it with the stairs to the sand, the half-round plaza where the footbridge from
 * Wonderland lands, and the eight long pavilions along the beach. Places and outlines come from the city's map and from a
 * public-domain USGS aerial photo, on which the clock and its shadow can be made out. Proportions of the clock and the look of the
 * pavilions follow photos on Flickr (Andrew Quinney 2013, Marissa Babin 2009), used for reference only.
 *
 * Every pavilion has axes of its own: `a` meters along it to the north, `n` meters across it toward the ocean.
 */
import * as THREE from 'three';
import { REVERE_CITY, type BuildingData } from '../data/revereCity';
import { getTerrainHeight } from '../data/elevation';
import { snowHold } from './groundCover';
import { finishTex, makeCanvas, neonMat, seeded, shade, slateTexture, signTexture, texturedMat, type HeroMats } from './landmarkKit';
import type { SpatialColliderGrid } from './spatialGrid';

type P2 = [number, number];
type P3 = [number, number, number];

/** Middles of the eight pavilions on the city's map. */
const PAVILIONS: P2[] = [[961.8, -434.6], [927.4, -373.0], [699.0, 77.7], [670.5, 141.1], [482.0, 666.2], [463.7, 734.0], [345.6, 1268.9], [339.3, 1332.1]];
/** The bandstand between the two at Shirley Avenue, see heroLandmarks.ts. */
export const BANDSTAND: P2 = [341.9, 1299.4];
export const CLOCK: P2 = [468.2, 697.5];

/** The floor lies this much above the ground of the height map, as the sidewalks do. */
const RAISE = 0.17;
const WALL = 0.85;
const EAVE = 2.75;
const PITCH = 0.45;

interface Site {
  x: number;
  z: number;
  u: P2;
  n: P2;
  /** Half the length and half the width of the roof. */
  hl: number;
  hw: number;
  /** Floor at the south and at the north end. */
  ends: P2;
}

const near = (b: BuildingData, [x, z]: P2): boolean => Boolean(b.ob) && Math.abs(b.ob![0] - x) < 0.6 && Math.abs(b.ob![1] - z) < 0.6;
/** Whether an outline of the map is one of the open pavilions, or the bandstand. They are built here and can be walked through. */
export const isBeachPavilion = (b: BuildingData): boolean => PAVILIONS.some((p) => near(b, p)) || near(b, BANDSTAND);

const spot = (p: Pick<Site, 'x' | 'z' | 'u' | 'n'>, a: number, n: number): P2 => [p.x + p.u[0] * a + p.n[0] * n, p.z + p.u[1] * a + p.n[1] * n];
const axes = (p: Pick<Site, 'x' | 'z' | 'u' | 'n'>, x: number, z: number): P2 => {
  const [dx, dz] = [x - p.x, z - p.z];
  return [dx * p.u[0] + dz * p.u[1], dx * p.n[0] + dz * p.n[1]];
};

let sites: Site[] | null = null;
function pavilions(): Site[] {
  return (sites ??= REVERE_CITY.buildings.filter((b) => PAVILIONS.some((p) => near(b, p))).map((b) => {
    const [x, z, ux, uz, hl, hw] = b.ob!;
    const s = -Math.sign(uz);
    const site: Site = { x, z, u: [ux * s, uz * s], n: [-uz * s, ux * s], hl, hw, ends: [0, 0] };
    site.ends = [-1, 1].map((end) => getTerrainHeight(...spot(site, end * hl, -hw - 0.8)) + RAISE) as P2;
    return site;
  }));
}

/** The two pavilions of a pair are some 25 m apart, with a plaza and stairs to the sand in between. */
interface Plaza extends Site {
  /** From where to where along it the stairs reach, or null at the bandstand. */
  stairs: P2 | null;
}
const STEPS = 5;
const TREAD = 0.32;
const DROP = 0.155;
/** How far the plaza reaches toward the ocean beside the stairs. */
const DEEP = 3.4;
let between: Plaza[] | null = null;
function plazas(): Plaza[] {
  if (between) return between;
  const at = PAVILIONS.map((q) => pavilions().find((p) => Math.abs(p.x - q[0]) < 1 && Math.abs(p.z - q[1]) < 1)!);
  return (between = [0, 2, 4, 6].map((k) => {
    const [north, south] = [at[k], at[k + 1]];
    const [dx, dz] = [north.x - south.x, north.z - south.z];
    const l = Math.hypot(dx, dz);
    const u: P2 = [dx / l, dz / l];
    const half = (l - north.hl - south.hl) / 2;
    const middle = (south.hl - north.hl) / 2;
    return {
      x: (north.x + south.x) / 2 + u[0] * middle,
      z: (north.z + south.z) / 2 + u[1] * middle,
      u,
      n: [-u[1], u[0]],
      hl: half,
      hw: DEEP,
      ends: [south.ends[1], north.ends[0]],
      stairs: k === 6 ? null : [-half + 7.4, half - 4.7],
    };
  }));
}

const level = (p: Site, a: number): number => p.ends[0] + ((p.ends[1] - p.ends[0]) * Math.min(1, Math.max(0, (a + p.hl) / (2 * p.hl))));
/** The floor: level toward the ocean, following the ground toward the street. */
const floorAt = (p: Site, a: number, n: number): number => Math.max(level(p, a), n < -p.hw ? getTerrainHeight(...spot(p, a, n)) + RAISE : 0);
/** How far the floor reaches toward the street, where it meets the sidewalk. */
const REACH = 5;
/** The bay in the middle of each pavilion, which stands out toward the ocean. */
const BAY = { half: 5, out: 0.95 };

function plazaFloor(p: Plaza, a: number, n: number): number {
  const top = Math.max(level(p, a), n < -3 ? getTerrainHeight(...spot(p, a, n)) + RAISE : 0);
  if (!p.stairs || n <= 0 || a < p.stairs[0] || a > p.stairs[1]) return top;
  return Math.max(top - Math.min(n / TREAD, STEPS + 1) * DROP, getTerrainHeight(...spot(p, a, n)));
}

/** Height of the floors along the beach at a spot, or null beside them. */
export function promenadeSurface(x: number, z: number): number | null {
  if (x < 325 || x > 985 || z < -460 || z > 1360) return null;
  for (const p of pavilions()) {
    if (Math.abs(x - p.x) > 30 || Math.abs(z - p.z) > 30) continue;
    const [a, n] = axes(p, x, z);
    if (Math.abs(a) <= p.hl + 0.2 && n >= -p.hw - REACH && n <= p.hw + (Math.abs(a) < BAY.half ? BAY.out : 0)) return floorAt(p, a, n);
  }
  for (const p of plazas()) {
    const [a, n] = axes(p, x, z);
    if (Math.abs(a) <= p.hl && n >= -9.6 && n <= DEEP) return plazaFloor(p, a, n);
  }
  return null;
}

/** Whether a circle touches the pavilions, the bandstand or the plaza, where no benches, bins or walls of the street go. */
export function onPromenade(x: number, z: number, r: number): boolean {
  if (x < 325 - r || x > 985 + r || z < -460 - r || z > 1360 + r) return false;
  for (const p of [...pavilions(), ...plazas()]) {
    const [a, n] = axes(p, x, z);
    if (Math.abs(a) < p.hl + 0.3 + r && n > -5.5 - r && n < p.hw + 1 + r) return true;
  }
  return false;
}

/** Concrete slabs a meter and a half wide, two by two of them. */
export function slabs(color: string): THREE.Texture {
  const [c, g] = makeCanvas(256, 256);
  const rnd = seeded(41);
  for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) {
    g.fillStyle = shade(color, Math.round((rnd() - 0.5) * 16));
    g.fillRect(i * 128, j * 128, 128, 128);
  }
  for (let i = 0; i < 1600; i++) {
    g.fillStyle = `rgba(${rnd() < 0.5 ? '70,64,56' : '235,230,220'},0.09)`;
    g.fillRect(rnd() * 256, rnd() * 256, 2, 2);
  }
  g.strokeStyle = 'rgba(92,86,76,0.75)';
  g.lineWidth = 2;
  for (const v of [1, 129]) {
    g.beginPath();
    g.moveTo(v, 0);
    g.lineTo(v, 256);
    g.moveTo(0, v);
    g.lineTo(256, v);
    g.stroke();
  }
  return finishTex(c, true);
}

/** White dial with black Roman numerals, as on the photos. */
function dial(): THREE.Texture {
  const [c, g] = makeCanvas(512, 512);
  g.translate(256, 256);
  g.fillStyle = '#f4f5f2';
  g.fillRect(-256, -256, 512, 512);
  g.fillStyle = '#14171a';
  for (let i = 0; i < 60; i++) {
    g.save();
    g.rotate((i * Math.PI) / 30);
    g.fillRect(i % 5 ? -2 : -4.5, -240, i % 5 ? 4 : 9, 14);
    g.restore();
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 66px Georgia, "Times New Roman", serif';
  ['XII', 'I', 'II', 'III', 'IIII', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'].forEach((t, i) => {
    g.save();
    g.rotate((i * Math.PI) / 6);
    g.translate(0, -186);
    g.scale(t.length > 3 ? 0.62 : 0.76, 1);
    g.fillText(t, 0, 0);
    g.restore();
  });
  const hand = (turn: number, long: number, wide: number): void => {
    g.save();
    g.rotate(turn);
    g.beginPath();
    g.moveTo(-wide * 0.4, 44);
    g.lineTo(wide * 0.4, 44);
    g.lineTo(wide * 0.3, -long * 0.6);
    g.quadraticCurveTo(wide * 1.5, -long * 0.72, 0, -long);
    g.quadraticCurveTo(-wide * 1.5, -long * 0.72, -wide * 0.3, -long * 0.6);
    g.fill();
    g.restore();
  };
  hand((305 * Math.PI) / 180, 128, 17);
  hand((55 * Math.PI) / 180, 196, 12);
  g.beginPath();
  g.arc(0, 0, 15, 0, Math.PI * 2);
  g.fill();
  return finishTex(c, false);
}

/** "REVERE BEACH" in white along an arc. */
function crestLettering(): THREE.Texture {
  const [c, g] = makeCanvas(512, 192);
  g.fillStyle = '#f2f2ee';
  g.font = 'bold 47px Georgia, "Times New Roman", serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const text = 'REVERE BEACH';
  for (let i = 0; i < text.length; i++) {
    g.save();
    g.translate(256, 380);
    g.rotate((i - (text.length - 1) / 2) * 0.128);
    g.fillText(text[i], 0, -296);
    g.restore();
  }
  return finishTex(c, false);
}

export function buildBeachPavilions(parent: THREE.Group, M: HeroMats, neonList: THREE.MeshBasicMaterial[], collider: SpatialColliderGrid): void {
  const plain = (color: number, roughness: number, metalness = 0): THREE.MeshStandardMaterial => new THREE.MeshStandardMaterial({ color, roughness, metalness });
  const iron = plain(0x2f453c, 0.55, 0.3);
  const black = plain(0x121416, 0.42, 0.35);
  const panel = plain(0x1d2124, 0.6, 0.3);
  const patina = plain(0x55695f, 0.6, 0.3);
  const concrete = plain(0xb9ae9a, 0.93);
  const coping = plain(0xc7bdaa, 0.9);
  const wood = plain(0x3b3a34, 0.85);
  const seat = snowHold(plain(0x39453d, 0.7), 0);
  // Little snow blows in under the roofs
  const floor = snowHold(texturedMat(slabs('#c1bbae'), 0.93), 0.4);
  const bricks = texturedMat(slabs('#b39c8c'), 0.93);
  const noDogs = texturedMat(signTexture('NO DOGS', { w: 256, h: 256, bg: '#f3f3ef', fg: '#1b1e22', font: 'bold 52px Arial, sans-serif', sub: 'ON BEACH', subFont: 'bold 44px Arial, sans-serif', subColor: '#1b1e22' }), 0.7);
  const roofing = texturedMat(slateTexture('#596268'), 0.85, { side: THREE.DoubleSide });

  for (const p of pavilions()) buildPavilion(p);
  for (const p of plazas()) buildPlaza(p);
  buildLanding();
  buildClock();

  /** Group whose x runs along a site and whose z runs across it, toward the ocean. */
  function on(p: Site, y: number): THREE.Group {
    const g = new THREE.Group();
    g.position.set(p.x, y, p.z);
    g.rotation.y = -Math.atan2(p.u[1], p.u[0]);
    parent.add(g);
    return g;
  }
  function add(g: THREE.Object3D, geometry: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, cast = false): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = cast;
    g.add(mesh);
    return mesh;
  }
  function bar(g: THREE.Object3D, m: THREE.Material, a: P3, b: P3, wide: number, deep = wide): void {
    const [from, to] = [new THREE.Vector3(...a), new THREE.Vector3(...b)];
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(wide, deep, from.distanceTo(to)), m);
    mesh.position.copy(from).add(to).multiplyScalar(0.5);
    mesh.lookAt(to);
    g.add(mesh);
  }
  /** A surface over a grid of spots. Its slabs run with the axes `s` and `t`, in meters. */
  function sheet(rows: number, columns: number, at: (i: number, j: number) => { p: P3; s: number; t: number }, m: THREE.Material = floor): void {
    const [pos, uv, idx]: number[][] = [[], [], []];
    for (let j = 0; j <= rows; j++) for (let i = 0; i <= columns; i++) {
      const v = at(i / columns, j / rows);
      pos.push(...v.p);
      uv.push(v.s / 3, v.t / 3);
      if (i === columns || j === rows) continue;
      const k = j * (columns + 1) + i;
      idx.push(k, k + 1, k + columns + 1, k + 1, k + columns + 2, k + columns + 1);
    }
    const q = new THREE.BufferGeometry();
    q.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    q.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    q.setIndex(idx);
    q.computeVertexNormals();
    // Seen from above, whichever way the grid runs
    if (Array.from({ length: pos.length / 3 }, (_, k) => q.getAttribute('normal').getY(k)).reduce((sum, y) => sum + y, 0) < 0) {
      for (let k = 0; k < idx.length; k += 3) [idx[k], idx[k + 1]] = [idx[k + 1], idx[k]];
      q.setIndex(idx);
      q.computeVertexNormals();
    }
    const mesh = new THREE.Mesh(q, m);
    mesh.receiveShadow = true;
    parent.add(mesh);
  }
  function stop(p: Site, a0: number, n0: number, a1: number, n1: number): void {
    const [a, b] = [spot(p, a0, n0), spot(p, a1, n1)];
    collider.addBarrierSegment(a[0], a[1], b[0], b[1]);
  }

  /** Low concrete wall with a coping along a line, down into the sand. */
  function wall(p: Site, g: THREE.Object3D, base: number, a0: number, n0: number, a1: number, n1: number): void {
    const [y0, y1] = [level(p, a0) - base, level(p, a1) - base];
    bar(g, concrete, [a0, (y0 + WALL - 2.2) / 2, n0], [a1, (y1 + WALL - 2.2) / 2, n1], 0.4, y0 + WALL + 2.2);
    bar(g, coping, [a0, y0 + WALL, n0], [a1, y1 + WALL, n1], 0.5, 0.12);
    stop(p, a0, n0, a1, n1);
  }

  function buildPavilion(p: Site): void {
    const { hl, hw } = p;
    const base = (p.ends[0] + p.ends[1]) / 2;
    const g = on(p, base);
    const up = (a: number): number => level(p, a) - base;
    // ---- floor, its bay and the wall toward the ocean
    sheet(8, 12, (i, j) => {
      const [a, n] = [-hl - 0.2 + i * (2 * hl + 0.4), -hw - REACH + j * (2 * hw + REACH)];
      const [x, z] = spot(p, a, n);
      return { p: [x, floorAt(p, a, n), z], s: a, t: n };
    });
    sheet(1, 2, (i, j) => {
      const [a, n] = [-BAY.half + i * 2 * BAY.half, hw - 0.1 + j * (BAY.out + 0.1)];
      const [x, z] = spot(p, a, n);
      return { p: [x, level(p, a), z], s: a, t: n };
    });
    const [face, bay] = [hw - 0.2, hw + BAY.out - 0.2];
    wall(p, g, base, -hl, face, -BAY.half, face);
    wall(p, g, base, -BAY.half, face, -BAY.half, bay);
    wall(p, g, base, -BAY.half, bay, BAY.half, bay);
    wall(p, g, base, BAY.half, bay, BAY.half, face);
    wall(p, g, base, BAY.half, face, hl, face);
    for (const end of [-1, 1]) bar(g, concrete, [end * (hl + 0.1), up(end * hl) - 1.02, -hw - 0.5], [end * (hl + 0.1), up(end * hl) - 1.02, hw], 0.2, 2);

    // ---- iron posts with curled brackets
    const bays = Math.round((2 * hl - 2) / 4);
    const step = (2 * hl - 2) / bays;
    const curl = new THREE.TorusGeometry(0.62, 0.035, 4, 6, Math.PI / 2).rotateZ(Math.PI / 2);
    for (const n of [-hw + 1, hw - 1]) {
      for (let k = 0; k <= bays; k++) {
        const a = -hl + 1 + k * step;
        const y = up(a);
        const tall = EAVE - y;
        add(g, new THREE.CylinderGeometry(0.075, 0.1, tall, 8), iron, a, y + tall / 2, n, true);
        add(g, new THREE.CylinderGeometry(0.13, 0.17, 0.9, 8), iron, a, y + 0.45, n);
        add(g, new THREE.CylinderGeometry(0.15, 0.1, 0.16, 8), iron, a, EAVE - 0.72, n);
        for (const side of [-1, 1]) {
          if ((k === 0 && side < 0) || (k === bays && side > 0)) continue;
          const c = add(g, curl, iron, a + side * 0.66, EAVE - 0.66, n);
          if (side < 0) c.rotation.y = Math.PI;
        }
        const inward = add(g, curl, iron, a, EAVE - 0.66, n - Math.sign(n) * 0.66);
        inward.rotation.y = (Math.sign(n) * Math.PI) / 2;
        stop(p, a - 0.1, n, a + 0.1, n);
      }
      bar(g, iron, [-hl + 0.6, EAVE - 0.02, n], [hl - 0.6, EAVE - 0.02, n], 0.12, 0.2);
    }
    for (let k = 0; k <= bays; k++) bar(g, wood, [-hl + 1 + k * step, EAVE + 0.02, -hw + 0.6], [-hl + 1 + k * step, EAVE + 0.02, hw - 0.6], 0.1, 0.18);

    // ---- low roof with hipped ends, and a gable over the bay
    const top = EAVE + 0.12;
    const ridge = top + hw * PITCH;
    const quads: P3[][] = [
      [[-hl, top, hw], [hl, top, hw], [hl - hw, ridge, 0], [-hl + hw, ridge, 0]],
      [[hl, top, -hw], [-hl, top, -hw], [-hl + hw, ridge, 0], [hl - hw, ridge, 0]],
      [[hl, top, hw], [hl, top, -hw], [hl - hw, ridge, 0]],
      [[-hl, top, -hw], [-hl, top, hw], [-hl + hw, ridge, 0]],
      [[-hw, top, hw + BAY.out], [0, ridge, hw + BAY.out], [0, ridge, 0], [-hw, top, hw]],
      [[0, ridge, hw + BAY.out], [hw, top, hw + BAY.out], [hw, top, hw], [0, ridge, 0]],
    ];
    for (const q of quads) {
      const f = new THREE.BufferGeometry();
      const across = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1], q[1][2] - q[0][2]);
      const [ex, ey, ez] = [0, 1, 2].map((i) => (q[1][i] - q[0][i]) / across);
      f.setAttribute('position', new THREE.Float32BufferAttribute(q.flat(), 3));
      f.setAttribute('uv', new THREE.Float32BufferAttribute(q.flatMap((v) => {
        const [dx, dy, dz] = [v[0] - q[0][0], v[1] - q[0][1], v[2] - q[0][2]];
        const s = dx * ex + dy * ey + dz * ez;
        return [s / 2.4, Math.sqrt(Math.max(0, dx * dx + dy * dy + dz * dz - s * s)) / 2.4];
      }), 2));
      f.setIndex(q.length === 4 ? [0, 1, 2, 0, 2, 3] : [0, 1, 2]);
      f.computeVertexNormals();
      add(g, f, roofing, 0, 0, 0, true);
    }
    const gable = new THREE.BufferGeometry();
    gable.setAttribute('position', new THREE.Float32BufferAttribute([-hw, top, hw + BAY.out - 0.15, hw, top, hw + BAY.out - 0.15, 0, ridge, hw + BAY.out - 0.15], 3));
    gable.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0.5, 1], 2));
    gable.computeVertexNormals();
    add(g, gable, wood, 0, 0, 0);
    bar(g, wood, [-hl + hw, ridge + 0.03, 0], [hl - hw, ridge + 0.03, 0], 0.2, 0.08);
    // Eaves, with the ends of the rafters showing
    bar(g, wood, [-hl, top, -hw], [hl, top, -hw], 0.08, 0.12);
    bar(g, wood, [-hl, top, hw], [-hw, top, hw], 0.08, 0.12);
    bar(g, wood, [hw, top, hw], [hl, top, hw], 0.08, 0.12);
    bar(g, wood, [-hw, top, hw + BAY.out], [hw, top, hw + BAY.out], 0.08, 0.12);
    for (const a of [-hl, hl]) bar(g, wood, [a, top, -hw], [a, top, hw], 0.08, 0.12);
    const tails = Math.round((2 * hl) / 0.8);
    for (const n of [-hw + 0.16, hw - 0.16]) for (let k = 1; k < tails; k++) add(g, new THREE.BoxGeometry(0.07, 0.1, 0.3), wood, -hl + (2 * hl * k) / tails, top - 0.1, n);
    for (const a of [-hl + 0.16, hl - 0.16]) for (let k = 1; k < 10; k++) add(g, new THREE.BoxGeometry(0.3, 0.1, 0.07), wood, a, top - 0.1, -hw + (2 * hw * k) / 10);

    // ---- benches, back to back down the middle
    for (let k = 1; k < bays; k += 2) {
      const a = -hl + 1 + (k + 0.5) * step;
      const y = up(a);
      for (const side of [-1, 1]) {
        add(g, new THREE.BoxGeometry(2.4, 0.05, 0.42), seat, a, y + 0.44, side * 0.3);
        const back = add(g, new THREE.BoxGeometry(2.4, 0.4, 0.04), seat, a, y + 0.72, side * 0.1);
        back.rotation.x = side * 0.12;
        for (const e of [-1, 0, 1]) add(g, new THREE.BoxGeometry(0.06, 0.44, 0.4), iron, a + e * 1.1, y + 0.22, side * 0.3);
      }
      stop(p, a - 1.2, 0, a + 1.2, 0);
    }
  }

  function buildPlaza(p: Plaza): void {
    const g = on(p, 0);
    const half = p.hl;
    const [s0, s1] = p.stairs ?? [0, 0];
    const floorTo = (a0: number, a1: number, n0: number, n1: number, rows: number): void => sheet(rows, 6, (i, j) => {
      const [a, n] = [a0 + (a1 - a0) * i, n0 + (n1 - n0) * j];
      const [x, z] = spot(p, a, n);
      return { p: [x, Math.max(level(p, a), n < -3 ? getTerrainHeight(x, z) + RAISE : 0), z], s: a, t: n };
    }, p.stairs ? floor : bricks);
    floorTo(-half, half, -9.6, 0, 8);
    if (!p.stairs) {
      floorTo(-half, half, 0, DEEP, 1);
      wall(p, g, 0, -half, DEEP - 0.2, half, DEEP - 0.2);
      return;
    }
    floorTo(-half, s0, 0, DEEP, 1);
    floorTo(s1, half, 0, DEEP, 1);
    // ---- stairs to the sand
    for (let k = 0; k < STEPS; k++) {
      const y = level(p, (s0 + s1) / 2) - DROP * (k + 1);
      add(g, new THREE.BoxGeometry(s1 - s0, 1, TREAD), k % 2 ? concrete : coping, (s0 + s1) / 2, y - 0.5, TREAD * (k + 0.5), true);
    }
    bar(g, coping, [s0, level(p, s0) - 0.06, 0.02], [s1, level(p, s1) - 0.06, 0.02], 0.3, 0.13);
    // ---- walls beside them, and on along the sand to the pavilions
    for (const [a, end] of [[s0 - 0.2, -half], [s1 + 0.2, half]]) {
      wall(p, g, 0, a, -0.2, a, DEEP);
      wall(p, g, 0, a, DEEP - 0.2, end, DEEP - 0.2);
      const y = level(p, a);
      add(g, new THREE.BoxGeometry(0.5, 0.5, 0.03), M.white, a, y + 0.42, -0.42);
      const notice = add(g, new THREE.PlaneGeometry(0.48, 0.48), noDogs, a, y + 0.42, -0.44);
      notice.rotation.y = Math.PI;
    }
    // ---- handrails: round posts with a ball on top
    for (const a of [s0 + 0.35, (s0 + s1) / 2, s1 - 0.35]) {
      const y = level(p, a);
      const [low, out] = [y - STEPS * DROP, TREAD * STEPS + 0.1];
      for (const [foot, n] of [[y, -0.12], [low, out]]) {
        add(g, new THREE.CylinderGeometry(0.05, 0.055, 1.15, 8), patina, a, foot + 0.42, n);
        add(g, new THREE.CylinderGeometry(0.075, 0.065, 0.1, 8), patina, a, foot + 0.98, n);
        add(g, new THREE.SphereGeometry(0.075, 8, 6), patina, a, foot + 1.1, n);
      }
      bar(g, patina, [a, y + 0.86, -0.12], [a, low + 0.86, out], 0.05);
      stop(p, a, -0.12, a, out);
    }
  }

  /** The half-round plaza across the boulevard, below the end of the footbridge. */
  function buildLanding(): void {
    // Read off the aerial photo: around the curve from the north to the south, then back along the street
    const curve: P2[] = [[452.0, 657.2], [446.3, 660.0], [440.7, 664.5], [436.2, 670.1], [433.4, 675.7], [431.7, 680.7], [431.2, 684.1], [428.9, 688.6], [429.5, 693.1], [431.7, 697.0], [435.7, 700.4], [440.7, 702.6], [444.1, 703.7]];
    const street: P2[] = [[450.8, 700.4], [454.4, 690.8], [455.3, 683.0], [457.5, 671.8], [460.0, 660.0]];
    // A spot every meter and a half or so, to follow the slope of the ground
    const corners = [...curve, ...street];
    const ring = corners.flatMap((a, k): P2[] => {
      const b = corners[(k + 1) % corners.length];
      const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 1.6);
      return Array.from({ length: n }, (_, i): P2 => [a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n]);
    });
    const middle: P2 = [445.0, 682.0];
    sheet(14, ring.length, (i, j) => {
      const [x1, z1] = ring[Math.round(i * ring.length) % ring.length];
      const [x, z] = [middle[0] + (x1 - middle[0]) * j, middle[1] + (z1 - middle[1]) * j];
      return { p: [x, getTerrainHeight(x, z) + 0.12, z], s: x, t: z };
    });
    // Low stone wall around the curve, open where the bridge comes in
    for (let k = 0; k + 1 < curve.length; k++) {
      if (k === 5 || k === 6) continue;
      const [a, b] = [curve[k], curve[k + 1]];
      const [ya, yb] = [getTerrainHeight(...a), getTerrainHeight(...b)];
      bar(parent, concrete, [a[0], ya, a[1]], [b[0], yb, b[1]], 0.45, 0.9);
      bar(parent, coping, [a[0], ya + 0.48, a[1]], [b[0], yb + 0.48, b[1]], 0.6, 0.1);
      collider.addBarrierSegment(a[0], a[1], b[0], b[1]);
    }
  }

  /** A black cast-iron street clock about four and a half meters tall, with a dial toward the street and one toward the ocean. */
  function buildClock(): void {
    const p = plazas()[2];
    const g = new THREE.Group();
    g.position.set(CLOCK[0], promenadeSurface(...CLOCK) ?? getTerrainHeight(...CLOCK), CLOCK[1]);
    // z toward the ocean
    g.rotation.y = -Math.atan2(p.u[1], p.u[0]);
    parent.add(g);
    /** A square block with its corners cut, narrowing upward. */
    const block = (wide: number, y0: number, y1: number, top = wide): void => {
      const cut = 0.2;
      const outline = (w: number): P2[] => {
        const [h, k] = [w / 2, (w / 2) * (1 - 2 * cut)];
        return [[h, k], [k, h], [-k, h], [-h, k], [-h, -k], [-k, -h], [k, -h], [h, -k]];
      };
      const [lo, hi] = [outline(wide), outline(top)];
      const pos: number[] = [];
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        const q: P3[] = [[lo[i][0], y0, lo[i][1]], [lo[j][0], y0, lo[j][1]], [hi[j][0], y1, hi[j][1]], [hi[i][0], y1, hi[i][1]]];
        pos.push(...q[0], ...q[2], ...q[1], ...q[0], ...q[3], ...q[2], hi[i][0], y1, hi[i][1], 0, y1, 0, hi[j][0], y1, hi[j][1]);
      }
      const f = new THREE.BufferGeometry();
      f.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      f.computeVertexNormals();
      add(g, f, black, 0, 0, 0, true);
    };
    block(0.6, -0.4, 0.1);
    block(0.56, 0.1, 0.32, 0.5);
    block(0.46, 0.32, 1.4);
    block(0.46, 1.4, 1.47, 0.55);
    block(0.55, 1.47, 1.52, 0.52);
    block(0.5, 1.52, 1.66, 0.3);
    // Sunk panels with round heads on the four sides
    const arch = new THREE.Shape();
    arch.moveTo(-0.13, 0);
    arch.lineTo(0.13, 0);
    arch.lineTo(0.13, 0.72);
    arch.absarc(0, 0.72, 0.13, 0, Math.PI, false);
    arch.lineTo(-0.13, 0);
    for (let k = 0; k < 4; k++) {
      const m = new THREE.Mesh(new THREE.ShapeGeometry(arch, 6), panel);
      const turn = (k * Math.PI) / 2;
      m.position.set(Math.sin(turn) * 0.232, 0.43, Math.cos(turn) * 0.232);
      m.rotation.y = turn;
      g.add(m);
    }
    const profile: P2[] = [[0.17, 1.64], [0.17, 1.7], [0.13, 1.75], [0.12, 1.96], [0.145, 1.99], [0.145, 2.04], [0.105, 2.08], [0.095, 2.2], [0.076, 2.9], [0.1, 2.93], [0.1, 2.97], [0.085, 3.0], [0.14, 3.13], [0.155, 3.18], [0.155, 3.22]];
    add(g, new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 12), black, 0, 0, 0, true);
    // ---- foot of the case, spreading, with a scroll at each corner
    const spread = new THREE.CylinderGeometry(0.36, 0.17, 0.26, 4, 1).rotateY(Math.PI / 4).scale(1, 1, 0.55);
    add(g, spread, black, 0, 3.34, 0, true);
    for (const x of [-0.27, 0.27]) add(g, new THREE.TorusGeometry(0.05, 0.034, 6, 10), black, x, 3.45, 0);
    // ---- round case with a dial on both sides
    const middle = 3.98;
    add(g, new THREE.CylinderGeometry(0.56, 0.56, 0.36, 28).rotateX(Math.PI / 2), black, 0, middle, 0, true);
    const face = neonMat(dial(), neonList);
    const letters = new THREE.MeshStandardMaterial({ map: crestLettering(), transparent: true, alphaTest: 0.3, roughness: 0.7 });
    for (const side of [-1, 1]) {
      add(g, new THREE.TorusGeometry(0.475, 0.035, 6, 28), black, 0, middle, side * 0.185);
      const d = add(g, new THREE.CircleGeometry(0.46, 28), face, 0, middle, side * 0.19);
      const l = add(g, new THREE.PlaneGeometry(0.98, 0.3675), letters, 0, middle + 0.544, side * 0.206);
      if (side < 0) d.rotation.y = l.rotation.y = Math.PI;
    }
    // ---- crest with scrolls and a knob
    const crest = new THREE.Shape();
    const half: P2[] = [[0.5, 0.26], [0.57, 0.4], [0.44, 0.45], [0.4, 0.55], [0.33, 0.63], [0.29, 0.58], [0.22, 0.64], [0.16, 0.76], [0.06, 0.82]];
    crest.moveTo(-half[0][0], half[0][1]);
    for (const [x, y] of half.slice(1)) crest.lineTo(-x, y);
    for (const [x, y] of half.slice().reverse()) crest.lineTo(x, y);
    crest.absarc(0, 0, 0.5, 0.48, Math.PI - 0.48, false);
    add(g, new THREE.ExtrudeGeometry(crest, { depth: 0.4, bevelEnabled: false, curveSegments: 10 }).translate(0, 0, -0.2), black, 0, middle, 0, true);
    add(g, new THREE.SphereGeometry(0.05, 8, 6), black, 0, middle + 0.85, 0);
    const corners = [[-0.28, -0.28], [0.28, -0.28], [0.28, 0.28], [-0.28, 0.28]].map(([a, n]): P2 => [CLOCK[0] + p.u[0] * a + p.n[0] * n, CLOCK[1] + p.u[1] * a + p.n[1] * n]);
    const [xs, zs] = [corners.map((c) => c[0]), corners.map((c) => c[1])];
    collider.add({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), pts: corners, addr: 'Revere Beach Clock · Peter McCauley Plaza' });
  }
}
