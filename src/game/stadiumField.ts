/**
 * The track and the field of Harry Della Russo Stadium. Sizes, places and markings were measured on a public-domain USGS
 * aerial photo: a 400 m track with six lanes and a chute for the sprints, a football field with the lines of a soccer field
 * over it, a red apron inside the east curve with a landing mat, and two jump lanes along Allston Street. The photo shows the
 * school's emblem at midfield; a plain letter stands in for it. What is written on the home straight could not be read.
 */
import * as THREE from 'three';
import { getTerrainHeight } from '../data/elevation';

type P2 = [number, number];

/** The stadium's own axes: `s` meters along the field to the east and `t` meters across it to the south, from this spot. */
export const STADIUM = { x: -1676.0, z: 896.0, angle: (20.2 * Math.PI) / 180 };
const [COS, SIN] = [Math.cos(STADIUM.angle), Math.sin(STADIUM.angle)];
export const stadiumSpot = (s: number, t: number): P2 => [STADIUM.x + s * COS - t * SIN, STADIUM.z + s * SIN + t * COS];

export const stadiumAxes = (x: number, z: number): P2 => {
  const [dx, dz] = [x - STADIUM.x, z - STADIUM.z];
  return [dx * COS + dz * SIN, dz * COS - dx * SIN];
};

/** Middle of the track and of the field. */
export const MIDFIELD: P2 = [10.2, -1.15];
/** Half of a straight, and the outer edge of the track around the middle of each curve. */
const HALF = 49.87;
const OUTER = 38.07;
const LANES = 6;
const LANE = 1.087;
const INNER = OUTER - LANES * LANE;
/** The chute that lengthens the north straight to the west. */
const CHUTE = { west: -69.7, south: -33.4 };
/** East of this line the inside of the track is red. */
const TURF_END = 68.15;
/** Goal line to goal line, end zone, and half the width of the field. */
const YARD = 0.9144;
const WIDE = 24.38;

/** Whether a spot is on the track, the field or the jump lanes, or within `pad` of them. */
export function onStadium(x: number, z: number, pad = 0): boolean {
  const [s, t] = stadiumAxes(x, z);
  if (Math.hypot(Math.max(0, Math.abs(s - MIDFIELD[0]) - HALF), t - MIDFIELD[1]) < OUTER + pad) return true;
  if (s > CHUTE.west - pad && s < 0 && t > MIDFIELD[1] - OUTER - pad && t < CHUTE.south + pad) return true;
  return s > -80 - pad && s < -71 + pad && t > -75 - pad && t < -22 + pad;
}

const RED = '#95462f';
const TURF = '#2f5b35';
const WHITE = 'rgba(248,250,252,0.92)';
const EDGE = { w: -79.5, e: 100.1, n: -40.3, s: 38.0 };

function paint(): THREE.Texture {
  const k = 2048 / (EDGE.e - EDGE.w);
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = Math.round((EDGE.s - EDGE.n) * k);
  const g = c.getContext('2d')!;
  g.setTransform(k, 0, 0, k, -EDGE.w * k, -EDGE.n * k);
  const [mx, my] = MIDFIELD;
  const oval = (r: number): void => {
    g.beginPath();
    g.arc(mx + HALF, my, r, -Math.PI / 2, Math.PI / 2);
    g.arc(mx - HALF, my, r, Math.PI / 2, (Math.PI * 3) / 2);
    g.closePath();
  };
  const line = (x0: number, y0: number, x1: number, y1: number): void => {
    g.beginPath();
    g.moveTo(x0, y0);
    g.lineTo(x1, y1);
    g.stroke();
  };
  const north = my - OUTER;

  // ---- track and chute
  g.fillStyle = RED;
  oval(OUTER);
  g.fill();
  g.fillRect(CHUTE.west, north, mx - HALF - CHUTE.west, CHUTE.south - north);
  g.strokeStyle = 'rgba(248,250,252,0.75)';
  g.lineWidth = 0.1;
  for (let i = 0; i <= LANES; i++) {
    oval(OUTER - 0.05 - i * LANE);
    g.stroke();
    if (north + i * LANE < CHUTE.south + 0.1) line(CHUTE.west, north + 0.05 + i * LANE, mx - HALF, north + 0.05 + i * LANE);
  }
  // Start and finish lines, and the marks of the relays
  const south = my + INNER;
  g.lineWidth = 0.14;
  for (const s of [mx - HALF, mx + HALF]) {
    line(s, north, s, north + LANES * LANE);
    line(s, south, s, south + LANES * LANE);
  }
  line(CHUTE.west + 1.6, north, CHUTE.west + 1.6, CHUTE.south);
  g.fillStyle = 'rgba(248,250,252,0.7)';
  for (let i = 0; i < LANES; i++) for (const s of [-46, -26, 34, 53]) g.fillRect(s + (s < 0 ? -i : i) * 3.3, north + (i + 0.3) * LANE, 0.3, 0.45);

  // ---- the turf, up to a straight edge in the east
  g.save();
  oval(INNER);
  g.clip();
  g.fillStyle = TURF;
  g.fillRect(EDGE.w, EDGE.n, TURF_END - EDGE.w, EDGE.s - EDGE.n);
  g.strokeStyle = 'rgba(226,232,240,0.55)';
  g.lineWidth = 0.15;
  line(TURF_END, EDGE.n, TURF_END, EDGE.s);
  // Lines of the soccer field, thinner
  g.strokeStyle = 'rgba(226,232,240,0.33)';
  g.lineWidth = 0.1;
  const end = 60 * YARD;
  g.beginPath();
  g.arc(mx, my, 9.15, 0, Math.PI * 2);
  g.stroke();
  for (const side of [-1, 1]) for (const [deep, half] of [[16.5, 20.16], [5.5, 9.16]]) g.strokeRect(Math.min(mx + side * end, mx + side * (end - deep)), my - half, deep, half * 2);
  // Football field: outline, a line every five yards, a tick every yard
  g.strokeStyle = WHITE;
  g.lineWidth = 0.2;
  g.strokeRect(mx - end, my - WIDE, end * 2, WIDE * 2);
  g.lineWidth = 0.12;
  for (let y = -50; y <= 50; y += 5) line(mx + y * YARD, my - WIDE, mx + y * YARD, my + WIDE);
  g.lineWidth = 0.1;
  for (let y = -49; y < 50; y++) for (const t of [-WIDE + 0.45, -8.4, 8.4, WIDE - 0.45]) line(mx + y * YARD, my + t - 0.3, mx + y * YARD, my + t + 0.3);
  g.setLineDash([0.45, 0.45]);
  g.strokeRect(mx - end - 1.8, my - WIDE - 1.8, end * 2 + 3.6, WIDE * 2 + 3.6);
  g.setLineDash([]);
  // Where the teams stand, between the 25-yard lines
  g.fillStyle = WHITE;
  g.lineWidth = 0.12;
  for (const side of [-1, 1]) {
    g.fillRect(mx - 25 * YARD, side < 0 ? my - WIDE - 1.85 : my + WIDE, 50 * YARD, 1.85);
    g.strokeRect(mx - 25 * YARD, side < 0 ? my - WIDE - 5.3 : my + WIDE, 50 * YARD, 5.3);
  }
  // Numbers, each row upright from its own side
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'bold 2.4px Arial, sans-serif';
  for (const side of [-1, 1]) for (let y = -40; y <= 40; y += 10) {
    g.save();
    g.translate(mx + y * YARD, my + side * 16.9);
    if (side < 0) g.rotate(Math.PI);
    const n = String(50 - Math.abs(y));
    g.fillText(n[0], -0.95, 0);
    g.fillText(n[1], 0.95, 0);
    g.restore();
  }
  // A plain letter where the emblem is
  g.font = 'bold 9.5px Arial Black, Arial, sans-serif';
  g.lineJoin = 'round';
  g.strokeStyle = '#f8fafc';
  g.lineWidth = 1.1;
  g.strokeText('R', mx, my);
  g.fillStyle = '#1e3a6e';
  g.fillText('R', mx, my);
  g.restore();

  // ---- wear: soft lighter and darker patches over everything that is painted
  let seed = 7;
  const next = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 900; i++) {
    const [x, y, r] = [EDGE.w + next() * (EDGE.e - EDGE.w), EDGE.n + next() * (EDGE.s - EDGE.n), 0.6 + next() ** 3 * 9];
    const soft = g.createRadialGradient(x, y, 0, x, y, r);
    const dark = next() < 0.6;
    const tone = dark ? '0,0,0' : '255,250,235';
    soft.addColorStop(0, `rgba(${tone},${(dark ? 0.035 : 0.01) + next() * (dark ? 0.04 : 0.015)})`);
    soft.addColorStop(1, `rgba(${tone},0)`);
    g.fillStyle = soft;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 12;
  return tex;
}

/** Landing mat on the red apron, under its cover. */
export const MAT: P2[] = [[69.65, -24.7], [72.5, -26.9], [76.5, -25.6], [77.9, -21.2], [75, -17.7], [71.75, -18]];

export function buildStadiumField(parent: THREE.Group): void {
  const y0 = getTerrainHeight(STADIUM.x, STADIUM.z);
  const root = new THREE.Group();
  root.name = 'StadiumField';
  root.position.set(STADIUM.x, y0, STADIUM.z);
  root.rotation.y = -STADIUM.angle;
  parent.add(root);
  const flat = (w: number, d: number, m: THREE.Material, s: number, t: number, y: number): void => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(s, y, t);
    mesh.receiveShadow = true;
    root.add(mesh);
  };
  const box = (w: number, h: number, d: number, m: THREE.Material, s: number, y: number, t: number, turn = 0): void => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
    mesh.position.set(s, y, t);
    mesh.rotation.y = turn;
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
  };
  const ground = (extra: THREE.MeshStandardMaterialParameters, lift = -1): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ roughness: 0.92, polygonOffset: true, polygonOffsetFactor: lift, ...extra });

  flat(EDGE.e - EDGE.w, EDGE.s - EDGE.n, ground({ map: paint(), transparent: true, alphaTest: 0.4 }), (EDGE.w + EDGE.e) / 2, (EDGE.n + EDGE.s) / 2, 0.05);

  // ---- two jump lanes along Allston Street, on the upper ground, each with its sand at the far end
  const red = ground({ color: RED });
  const white = ground({ color: '#f1f5f9' }, -2);
  const sand = ground({ color: '#cbb994' });
  const curb = new THREE.MeshStandardMaterial({ color: '#b9b6ae', roughness: 0.9 });
  const [ux, uz] = stadiumSpot(-76, -50);
  const up = getTerrainHeight(ux, uz) - y0;
  for (const [s, from, to, boards] of [[-77.8, -72.5, -33, [-42.5, -40, -38, -35]], [-74.1, -67.5, -25.5, [-65, -61, -59, -57]]] as [number, number, number, number[]][]) {
    flat(1.22, to - from, red, s, (from + to) / 2, up + 0.03);
    for (const e of [-0.58, 0.58]) flat(0.05, to - from, white, s + e, (from + to) / 2, up + 0.04);
    for (const t of boards) flat(1.22, 0.2, white, s, t, up + 0.045);
  }
  for (const [w, e, n, t] of [[-76.4, -71.8, -73.2, -67.8], [-79.6, -76.1, -31.4, -23.8]]) {
    flat(e - w, t - n, sand, (w + e) / 2, (n + t) / 2, up + 0.03);
    for (const s of [w, e]) box(0.15, 0.3, t - n + 0.15, curb, s, up - 0.07, (n + t) / 2);
    for (const q of [n, t]) box(e - w, 0.3, 0.15, curb, (w + e) / 2, up - 0.07, q);
  }

  // ---- goalposts behind the end lines, their crossbars above them
  const yellow = new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.35, metalness: 0.45 });
  const rod = (r: number, l: number, s: number, y: number, t: number, lie: 's' | 't' | null = null): void => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, l, 8), yellow);
    mesh.position.set(s, y, t);
    if (lie === 't') mesh.rotation.x = Math.PI / 2;
    if (lie === 's') mesh.rotation.z = Math.PI / 2;
    mesh.castShadow = true;
    root.add(mesh);
  };
  for (const side of [-1, 1]) {
    const bar = MIDFIELD[0] + side * 60 * YARD;
    const foot = bar + side * 1.9;
    rod(0.09, 3.05, foot, 1.52, MIDFIELD[1]);
    rod(0.09, 1.9, (bar + foot) / 2, 3.05, MIDFIELD[1], 's');
    rod(0.07, 7.1, bar, 3.05, MIDFIELD[1], 't');
    for (const e of [-3.55, 3.55]) rod(0.05, 6.1, bar, 6.1, MIDFIELD[1] + e);
  }

  // ---- the teams' benches on the home side, and the landing mat
  const metal = new THREE.MeshStandardMaterial({ color: '#cfd6dc', roughness: 0.4, metalness: 0.6 });
  for (const s of [-2.2, 22.7]) {
    box(6.7, 0.06, 0.32, metal, s, 0.48, 29.5);
    box(6.7, 0.3, 0.04, metal, s, 0.8, 29.75);
    for (const e of [-3, -1, 1, 3]) box(0.06, 0.95, 0.4, metal, s + e, 0.47, 29.6);
  }
  const shape = new THREE.Shape(MAT.map(([s, t]) => new THREE.Vector2(s, -t)));
  const mat = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.75, bevelEnabled: false }), new THREE.MeshStandardMaterial({ color: '#bdb8ac', roughness: 0.85 }));
  mat.rotation.x = -Math.PI / 2;
  mat.castShadow = mat.receiveShadow = true;
  root.add(mat);
}
