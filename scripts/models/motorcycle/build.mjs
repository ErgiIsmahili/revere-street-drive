/**
 * Builds public/models/garage/motorcycle.glb from "Motorcycle [Ducati Super Sports]" by Noah
 * (https://sketchfab.com/Noaah, CC BY 4.0), in the layout described at the top of src/game/garageCars.ts.
 *
 *     git clone https://github.com/thakursaahil99/dustline-showroom
 *     git -C dustline-showroom show 8cbbd03:assets/models/real/ducati-supersport.glb > supersport.glb
 *     git clone https://github.com/zeux/meshoptimizer
 *     python3 scripts/models/motorcycle/pictures.py supersport.glb work/
 *     node scripts/models/motorcycle/build.mjs supersport.glb work/ meshoptimizer/
 *
 * The model comes as 1,475 loose pieces sorted by material. This takes it apart, works out what turns with the
 * bars and what with each wheel, thins out what is hard to see, adds a passenger's seat, a number plate and soft
 * shadows in the corners of the machinery, and packs the result.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { ShapeUtils, Vector2 } from 'three';
import { compact, piecesOf, png, readDraco, writeGLB } from './glb.mjs';
import { directions, makeRayTester } from './rays.mjs';

const [sourceFile, work, meshoptFolder] = process.argv.slice(2).map((p) => resolve(p));
const OUT = join(dirname(fileURLToPath(import.meta.url)), '../../../public/models/garage/motorcycle.glb');
const { MeshoptSimplifier } = await import(pathToFileURL(join(meshoptFolder, 'js/meshopt_simplifier.js')));
const { MeshoptEncoder } = await import(pathToFileURL(join(meshoptFolder, 'js/meshopt_encoder.js')));
await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);

// ---- Where things are, in meters: nose toward -Z, tires on y = 0, the axles equally far from the middle ----

/** Brings the model to its real wheelbase, 1.478 m, and its middle to 0. */
const SCALE = 1.0193;
const MIDDLE = 0.018;
const FRONT = { y: 0.2976, z: -0.739, radius: 0.2981 };
const REAR = { y: 0.317, z: 0.739, radius: 0.3195 };
/** The steering axis runs through the steering head, parallel to the fork: 22.6 degrees off upright. */
const RAKE = 0.3942;
const HEAD = [0, 0.8389, -0.4862];

const { shapes, credit } = await readDraco(sourceFile);
const pieces = shapes.flatMap(piecesOf).map(intoPlace).map(measure);
console.log(pieces.length, 'pieces,', count(pieces), 'triangles');

function intoPlace(piece) {
  const position = piece.position.map((v, i) => [-v, v, MIDDLE - v][i % 3] * SCALE);
  return { ...piece, position, normal: piece.normal.map((v, i) => (i % 3 === 1 ? v : -v)) };
}

function measure(piece) {
  const low = [9, 9, 9];
  const high = [-9, -9, -9];
  piece.position.forEach((v, i) => {
    low[i % 3] = Math.min(low[i % 3], v);
    high[i % 3] = Math.max(high[i % 3], v);
  });
  return { ...piece, low, high, center: low.map((v, a) => (v + high[a]) / 2), size: low.map((v, a) => high[a] - v) };
}

function count(list) {
  return list.reduce((sum, p) => sum + p.index.length / 3, 0);
}

// ---- What moves with what ----

/** Turns with the bars although it hangs somewhere between the fork and the frame: clamps, fender, cables. */
const TURNS_TOO = new Set([
  'carpaint_red:1', 'metal_frey:0', 'plastic_rough_black_plus:0', 'glass_orange:0', 'glass_orange:1',
  ...[475, 476, 675, 676].map((i) => `chrome:${i}`),
  ...[9, 10, 71, 72, 73, 74, 75].map((i) => `plastic_rough_grey:${i}`),
]);
/** Turns with the front wheel although it is off its center: valve and balance weight. */
const ON_FRONT_RIM = new Set(['plastic_rough_grey:38', 'chrome:440', 'chrome:432']);

function groupOf({ id, material, center: [x, y, z], position }) {
  const from = (axle) => Math.hypot(y - axle.y, z - axle.z);
  const within = (axle) => {
    for (let i = 0; i < position.length; i += 3) {
      if (Math.hypot(position[i + 1] - axle.y, position[i + 2] - axle.z) > axle.radius) return false;
    }
    return true;
  };
  if (within(FRONT)) {
    const buttons = material === 'chrome' && Math.abs(from(FRONT) - 0.1136) < 0.003 && Math.abs(x) < 0.062;
    const round = material !== 'chrome' && from(FRONT) < 0.048;
    return buttons || round || ON_FRONT_RIM.has(id) ? 'wheel_f' : 'steer';
  }
  if (within(REAR) && from(REAR) < 0.059) return 'wheel_r';
  if (TURNS_TOO.has(id)) return 'steer';
  // The fork legs with what is clamped to them, and everything on the bars
  const behindFork = Math.abs(z - (HEAD[2] - 0.04 + (y - HEAD[1]) * Math.tan(RAKE)));
  if (Math.abs(Math.abs(x) - 0.1) < 0.02 && behindFork < 0.05 && y > 0.4) return 'steer';
  if (Math.abs(x) > 0.05 && y > 0.9 && z < -0.32 && z > -0.53) return 'steer';
  return 'body';
}
for (const piece of pieces) piece.group = groupOf(piece);

// ---- What each piece is made of ----

/** Plain surfaces share one material that looks its color, roughness and metalness up here, so they are one draw. */
const SURFACES = {
  steel: [0.5, 0.5, 0.51, 0.34, 1],
  cast: [0.4, 0.4, 0.41, 0.45, 1],
  silencer: [0.7, 0.7, 0.71, 0.3, 1],
  iron: [0.06, 0.06, 0.065, 0.48, 1],
  magnesium: [0.045, 0.045, 0.05, 0.55, 1],
  plastic: [0.018, 0.018, 0.019, 0.5, 0],
  matte: [0.006, 0.006, 0.006, 0.7, 0],
  gold: [0.6, 0.4, 0.13, 0.33, 1],
  brass: [0.42, 0.25, 0.08, 0.5, 1],
  spring: [0.93, 0.66, 0.1, 0.38, 0],
  anodized: [0.3, 0.33, 0.55, 0.3, 1],
  fluid: [0.2, 0.176, 0.106, 0.2, 0],
  switch: [0.71, 0.03, 0.03, 0.4, 0],
  disc: [0.45, 0.45, 0.45, 0.3, 1],
  amber: [0.95, 0.25, 0.01, 0.15, 0],
  mirror: [0.8, 0.82, 0.85, 0.03, 1],
  reflector: [0.85, 0.85, 0.86, 0.08, 1],
};
const SURFACE_NAMES = Object.keys(SURFACES);

/** The model's materials, and what they become here. */
const BECOMES = {
  carpaint_red: 'paint',
  paintRed: 'paint',
  leather_black: 'leather',
  tire_sw: 'rubber',
  decals: 'decals',
  glass_clear: 'lens',
  glass_red: 'tail',
  glass_orange: 'amber',
  chrome: 'steel',
  brakes: 'disc',
  metal_rough: 'silencer',
  metal_rough_plus: 'cast',
  metal_black: 'iron',
  metal_frey: 'magnesium',
  plastic_rough_grey: 'plastic',
  plastic_rough_black_plus: 'matte',
  paintGoldSemi: 'gold',
  goldChrome: 'brass',
  plasticOrange: 'spring',
  metal_blue: 'anodized',
  plasticBrown: 'fluid',
  plasticRed: 'switch',
};
const EXCEPT = {
  'glass_clear:23': 'screen',
  // Lamp: the light guide and the bulbs shine, the bowls behind them mirror
  'chrome:699': 'head', 'glass_clear:21': 'head', 'glass_clear:22': 'head',
  'chrome:697': 'reflector', 'chrome:698': 'reflector', 'chrome:701': 'reflector', 'chrome:703': 'reflector', 'chrome:704': 'reflector',
  // Mirrors, with the front turn signals in their backs
  'chrome:687': 'mirror', 'chrome:678': 'mirror',
};
/** Left out: a European fuel sticker, brake discs with torn holes, and the insides of indicators behind amber glass. */
const LEFT_OUT = new Set([
  'decals:9', 'brakes:0', 'brakes:1', 'brakes:2', 'glass_clear:13', 'glass_clear:14', 'glass_orange:2', 'glass_orange:3',
  ...[713, 714, 715, 716].map((i) => `chrome:${i}`),
]);
EXCEPT['glass_clear:15'] = EXCEPT['glass_clear:16'] = 'amber';

let kept = pieces.filter((p) => !LEFT_OUT.has(p.id));
for (const piece of kept) piece.look = EXCEPT[piece.id] ?? BECOMES[piece.material];
const seeThrough = (p) => ['lens', 'screen', 'decals'].includes(p.look);

// ---- How much of each piece can be seen ----

const cornersOf = (list) => {
  const out = new Float32Array(count(list) * 9);
  let at = 0;
  for (const { index, position } of list) {
    for (const v of index) {
      out.set(position.subarray(v * 3, v * 3 + 3), at);
      at += 3;
    }
  }
  return out;
};

/** From where a motorcycle is looked at: everywhere but from below the road. */
const EYES = directions(180).filter(([, y]) => y > -0.4);

function lookAt(hit, { index, position }, t, eyes, stopAtFirst) {
  const [a, b, c] = [0, 1, 2].map((k) => position.subarray(index[t + k] * 3, index[t + k] * 3 + 3));
  const u = b.map((v, i) => v - a[i]);
  const w = c.map((v, i) => v - a[i]);
  const n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
  const size = Math.hypot(...n);
  if (!size) return { area: 0, seen: 0 };
  const middle = a.map((v, i) => (v + b[i] + c[i]) / 3);
  let seen = 0;
  for (const [x, y, z] of eyes) {
    const side = ((n[0] * x + n[1] * y + n[2] * z > 0 ? 1 : -1) * 0.0002) / size;
    if (hit(middle[0] + n[0] * side, middle[1] + n[1] * side, middle[2] + n[2] * side, x, y, z, 9) < 9) continue;
    seen++;
    if (stopAtFirst) break;
  }
  return { area: size / 2, seen: seen / eyes.length };
}

const seenFile = join(work, 'seen.json');
/** For each piece: the share of eyes that see it, and which of its triangles anybody can ever see. */
const views = existsSync(seenFile) ? JSON.parse(readFileSync(seenFile)) : lookAtAll();
function lookAtAll() {
  console.time('looking at every piece');
  const solid = kept.filter((p) => !seeThrough(p));
  const all = makeRayTester(cornersOf(solid));
  const out = {};
  for (const group of new Set(kept.map((p) => p.group))) {
    // What the fork hides now it may show when it turns, so only what moves along can hide something for good
    const alone = makeRayTester(cornersOf(solid.filter((p) => p.group === group)));
    for (const piece of kept.filter((p) => p.group === group)) {
      let [seen, area] = [0, 0];
      const hidden = [];
      for (let t = 0; t < piece.index.length; t += 3) {
        const view = lookAt(all, piece, t, EYES.slice(0, 40), false);
        seen += view.seen * view.area;
        area += view.area;
        if (!view.seen && !lookAt(alone, piece, t, EYES, true).seen) hidden.push(t / 3);
      }
      out[piece.id] = { seen: +(seen / area).toFixed(4), hidden };
    }
  }
  writeFileSync(seenFile, JSON.stringify(out));
  console.timeEnd('looking at every piece');
  return out;
}

// ---- Thinning out ----

/** How far, in meters, a surface may move when it is thinned out: little where one looks, more in dark corners. */
const SLACK = { paint: 0.00012, rubber: 0.0004, leather: 0.0002, lens: 0.0005, screen: 0.0001, tail: 0.0002, head: 0.0006, disc: 0.0007 };
function slack({ id, look, group, size }) {
  const small = Math.max(...size) < 0.05;
  const base = look === 'paint' && group.startsWith('wheel') ? 0.0002 : SLACK[look] ?? (small ? 0.0008 : 0.00055);
  return base * Math.min(6, Math.max(1, (0.2 / Math.max(0.001, views[id].seen)) ** 0.7));
}

function thin(piece) {
  const hidden = new Set(views[piece.id].hidden);
  const index = piece.index.filter((_, i) => !hidden.has(Math.floor(i / 3)));
  if (!index.length) return null;
  const size = Math.max(...piece.size);
  const lean = 0.0008 / size; // how much a changed angle counts against a moved surface
  const [fewer] = MeshoptSimplifier.simplifyWithAttributes(
    index, piece.position, 3, piece.normal, 3, [lean, lean, lean], null, 0, slack(piece), ['ErrorAbsolute', 'Prune']
  );
  if (!fewer.length) return null;
  const { index: next, position, normal, uv } = compact({ index: fewer, position: piece.position, normal: piece.normal, uv: piece.uv });
  return { ...piece, index: next, position, normal, uv };
}
const WHOLE = new Set(['decals', 'amber']);
kept = kept.map((p) => (WHOLE.has(p.look) ? p : thin(p))).filter(Boolean);
console.log('kept', kept.length, 'pieces,', count(kept), 'triangles');
if (process.env.COUNT) {
  const { writeFileSync: w } = await import('node:fs');
  w('/tmp/kept.json', JSON.stringify(kept.map((p) => [p.id, p.group, p.look, p.index.length / 3, p.center.map((v) => +v.toFixed(3)), +Math.max(...p.size).toFixed(3), views[p.id].seen, pieces.find((q) => q.id === p.id).index.length / 3])));
  process.exit();
}
if (process.env.STATS) {
  const t = {}; for (const p of kept) { const k = p.group + ' ' + p.look; t[k] = (t[k] ?? 0) + p.index.length / 3; } console.table(t);
  console.log(kept.map((p) => [p.index.length / 3, p.id, views[p.id].seen]).sort((a, b) => b[0] - a[0]).slice(0, 60).map((r) => r.join(' ')).join('\n'));
}

// ---- Crisp metal ----

/**
 * New normals for machined and cast parts, whose own ones no longer fit once small triangles are gone: large faces
 * stay flat, soft bends stay soft, and anything sharper than about 40 degrees becomes an edge.
 */
function crisp(piece) {
  const { index, position, uv } = piece;
  const faces = index.length / 3;
  const face = new Float32Array(faces * 3); // as long as the triangle is large
  const around = new Map();
  const spot = (v) => [0, 1, 2].map((a) => Math.round(position[v * 3 + a] * 2e5)).join();
  for (let t = 0; t < faces; t++) {
    const [a, b, c] = [0, 1, 2].map((k) => index[t * 3 + k] * 3);
    const u = [0, 1, 2].map((k) => position[b + k] - position[a + k]);
    const v = [0, 1, 2].map((k) => position[c + k] - position[a + k]);
    face.set([u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], t * 3);
    for (let k = 0; k < 3; k++) {
      const key = spot(index[t * 3 + k]);
      if (!around.has(key)) around.set(key, []);
      around.get(key).push(t);
    }
  }
  const out = { index: new Uint32Array(index.length), position: [], normal: [], uv: uv && [] };
  const made = new Map();
  for (let t = 0; t < faces; t++) {
    const own = face.subarray(t * 3, t * 3 + 3);
    const ownSize = Math.hypot(...own) || 1;
    for (let k = 0; k < 3; k++) {
      const v = index[t * 3 + k];
      const key = spot(v);
      const n = [0, 0, 0];
      for (const other of around.get(key)) {
        const f = face.subarray(other * 3, other * 3 + 3);
        const size = Math.hypot(...f) || 1;
        if ((f[0] * own[0] + f[1] * own[1] + f[2] * own[2]) / (size * ownSize) > 0.77) for (let a = 0; a < 3; a++) n[a] += f[a];
      }
      const size = Math.hypot(...n) || 1;
      const name = key + n.map((x) => Math.round((x / size) * 50)).join('/') + (uv ? `${uv[v * 2]},${uv[v * 2 + 1]}` : '');
      if (!made.has(name)) {
        made.set(name, out.position.length / 3);
        out.position.push(...position.subarray(v * 3, v * 3 + 3));
        out.normal.push(...n.map((x) => x / size));
        if (uv) out.uv.push(uv[v * 2], uv[v * 2 + 1]);
      }
      out.index[t * 3 + k] = made.get(name);
    }
  }
  return { ...piece, index: out.index, position: Float32Array.from(out.position), normal: Float32Array.from(out.normal), uv: uv && Float32Array.from(out.uv) };
}
kept = kept.map((p) => (SURFACES[p.look] ? crisp(p) : p));

// ---- Stickers ----

const sheet = JSON.parse(readFileSync(join(work, 'sheet.json')));
const paintwork = makeRayTester(cornersOf(kept.filter((p) => !seeThrough(p))));

/** Moves a piece outward along its own surface, whichever side of it is free. */
function lift(piece, by) {
  let free = 0;
  const { position: p, normal: n } = piece;
  for (let i = 0; i < p.length; i += 3) {
    for (const side of [1, -1]) {
      free += side * paintwork(p[i], p[i + 1], p[i + 2], n[i] * side, n[i + 1] * side, n[i + 2] * side, 0.02, false);
    }
  }
  const side = free < 0 ? -1 : 1;
  return { ...piece, normal: n.map((v) => v * side), position: p.map((v, i) => v + n[i] * side * by) };
}

/** Points a sticker at its new place on the smaller sheet. */
function moveOnSheet(piece) {
  const middle = [0, 1].map((a) => piece.uv.reduce((sum, v, i) => (i % 2 === a ? sum + v : sum), 0) / (piece.uv.length / 2));
  const { from, to } = sheet.moved.find(({ from: f }) => middle[0] > f[0] && middle[0] < f[2] && middle[1] > f[1] && middle[1] < f[3]);
  return { ...piece, uv: piece.uv.map((v, i) => to[i % 2] + ((v - from[i % 2]) / (from[2 + (i % 2)] - from[i % 2])) * (to[2 + (i % 2)] - to[i % 2])) };
}
kept = kept.map((p) => (p.look === 'decals' ? lift(moveOnSheet(p), 0.0007) : p.look === 'amber' ? lift(p, 0.0004) : p));

// ---- New parts ----

/** A piece from a grid of points, `across` of them in each row. `at(i, j)` gives a point and its place on the texture. Seen from outside, rows run from left to right and follow each other upward. */
function sheetOf(across, rows, at, { closed = false, ...about }) {
  const position = [];
  const uv = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < across; i++) {
      const [x, y, z, u = 0, v = 0] = at(i, j);
      position.push(x, y, z);
      uv.push(u, v);
    }
  }
  const index = [];
  for (let j = 0; j + 1 < rows; j++) {
    for (let i = 0; i < (closed ? across : across - 1); i++) {
      const [a, b] = [j * across + i, j * across + ((i + 1) % across)];
      index.push(a, b, a + across, b, b + across, a + across);
    }
  }
  return { index: Uint32Array.from(index), position: Float32Array.from(position), normal: normalsOf(index, position), uv: Float32Array.from(uv), ...about };
}

/** Smooth normals: at each point the average of the triangles around it. */
function normalsOf(index, position) {
  const normal = new Float32Array(position.length);
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index[t + k] * 3);
    const u = [0, 1, 2].map((k) => position[b + k] - position[a + k]);
    const v = [0, 1, 2].map((k) => position[c + k] - position[a + k]);
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    for (const p of [a, b, c]) for (let k = 0; k < 3; k++) normal[p + k] += n[k];
  }
  for (let i = 0; i < normal.length; i += 3) {
    const size = Math.hypot(normal[i], normal[i + 1], normal[i + 2]) || 1;
    for (let k = 0; k < 3; k++) normal[i + k] /= size;
  }
  return normal;
}

/** Half the width of the passenger's seat from front to back, as [z, half width]. */
const PAD = [[0.512, 0.062], [0.522, 0.094], [0.545, 0.113], [0.58, 0.119], [0.63, 0.112], [0.69, 0.096], [0.745, 0.074], [0.782, 0.052], [0.798, 0.028]];

/** The passenger's seat: a pad on the tail, thickest in the middle and rolled in at its edge. */
function passengerSeat() {
  const AROUND = 44;
  const RINGS = [0, 0.35, 0.62, 0.8, 0.9, 0.96, 0.99, 1];
  const edge = Array.from({ length: AROUND }, (_, i) => {
    // Down one side and up the other, evenly spread over the outline
    const t = (i / AROUND) * 2;
    const k = (t < 1 ? t : 2 - t) * (PAD.length - 1);
    const n = Math.min(PAD.length - 2, Math.floor(k));
    const f = k - n;
    const z = PAD[n][0] + (PAD[n + 1][0] - PAD[n][0]) * f;
    const x = PAD[n][1] + (PAD[n + 1][1] - PAD[n][1]) * f;
    return [t < 1 ? x : -x, z];
  });
  const tail = (x, z) => 1.2 - paintwork(x, 1.2, z, 0, -1, 0, 0.4, false);
  const sides = edge.map(([x, z]) => Math.max(0.9, tail(x * 0.97, z)) - 0.006);
  return sheetOf(AROUND, RINGS.length, (i, j) => {
    const s = RINGS[j];
    const [x, z] = [edge[i][0] * s, 0.65 + (edge[i][1] - 0.65) * s];
    const crown = 0.99 + 0.02 * (z - 0.6) - 0.35 * x * x;
    const y = sides[i] + (crown - sides[i]) * (1 - s ** 4) ** 0.25;
    return [x, y, z, x * 3, z * 3];
  }, { id: 'passenger seat', group: 'body', look: 'leather', closed: true });
}

/** The plate on its bracket: a thin sheet of metal with the picture on it. */
function numberPlate() {
  const up = [0.864, -0.503];
  const [y0, z0] = [0.7065, 1.0225];
  const place = (a, b, out) => [a, y0 + up[0] * b - up[1] * out, z0 + up[1] * b + up[0] * out];
  const [w, h] = [0.0889, 0.0508];
  const [left, top, right, bottom] = sheet.plate;
  const face = sheetOf(2, 2, (i, j) => [...place(i ? w : -w, j ? -h : h, 0.0078), i ? right : left, j ? bottom : top], { id: 'plate face', group: 'body', look: 'decals' });
  const sheetMetal = [0.0058, 0.0072].map((out, k) => sheetOf(2, 2, (i, j) => place(i ? w - 0.002 : 0.002 - w, j === k ? h - 0.002 : 0.002 - h, out), { id: `plate ${k}`, group: 'body', look: 'cast' }));
  return [face, ...sheetMetal];
}

/** A dark ring inside each side of a wheel, so that no light falls through between tire and rim. */
const beads = [['wheel_f', FRONT, 0.0475, 0.219, 0.241], ['wheel_r', REAR, 0.0795, 0.222, 0.247]].flatMap(([group, { y, z }, x, inner, outer]) =>
  [-1, 1].map((side) =>
    sheetOf(36, 2, (i, j) => {
      const angle = (i / 36) * 2 * Math.PI * -side;
      const r = j ? outer : inner;
      return [x * side, y + Math.cos(angle) * r, z + Math.sin(angle) * r];
    }, { id: `bead ${side}`, group, look: 'matte', closed: true })
  )
);
/**
 * A brake disc with drilled holes: one slice of it is cut out of the plane once and then repeated all around.
 * `rows` are the holes of a slice as [distance from the middle, place in the slice from 0 to 1].
 */
function brakeDisc({ group, axle: { y, z }, x, thick, inner, outer, slices, arcs, rows, hole }) {
  const slice = (2 * Math.PI) / slices;
  const on = (r, a) => new Vector2(Math.cos(a) * r, Math.sin(a) * r);
  const arc = (r, from, to) => Array.from({ length: arcs + 1 }, (_, i) => on(r, from + ((to - from) * i) / arcs));
  const outline = [...arc(outer, 0, slice), ...arc(inner, slice, 0)];
  const holes = rows.map(([r, part]) => {
    const middle = on(r, part * slice);
    return Array.from({ length: 6 }, (_, i) => on(hole, -(i / 6) * 2 * Math.PI).add(middle));
  });
  const flat = [...outline, ...holes.flat()];
  const faces = ShapeUtils.triangulateShape(outline, holes);
  const [position, index] = [[], []];
  for (const [side, flip] of [[x + thick / 2, false], [x - thick / 2, true]]) {
    for (let k = 0; k < slices; k++) {
      const base = position.length / 3;
      for (const p of flat) {
        const q = p.clone().rotateAround(new Vector2(), k * slice);
        position.push(side, y + q.y, z + q.x);
      }
      for (const [a, b, c] of faces) index.push(...(flip ? [a, b, c] : [a, c, b]).map((v) => v + base));
    }
  }
  const around = slices * arcs;
  for (const [r, outside] of [[outer, true], [inner, false]]) {
    const base = position.length / 3;
    for (let i = 0; i <= around; i++) {
      const p = on(r, (i / around) * 2 * Math.PI);
      for (const side of [x + thick / 2, x - thick / 2]) position.push(side, y + p.y, z + p.x);
      if (i < around) {
        const a = base + i * 2;
        index.push(...(outside ? [a, a + 2, a + 1, a + 1, a + 2, a + 3] : [a, a + 1, a + 2, a + 1, a + 3, a + 2]));
      }
    }
  }
  return crisp({ id: `disc ${group} ${x}`, group, look: 'disc', index: Uint32Array.from(index), position: Float32Array.from(position) });
}
const FRONT_DISC = {
  group: 'wheel_f', axle: FRONT, thick: 0.0042, inner: 0.1125, outer: 0.1622, slices: 10, arcs: 5, hole: 0.0036,
  rows: [[0.1215, 0.2], [0.131, 0.36], [0.1405, 0.52], [0.15, 0.68], [0.1265, 0.72], [0.1545, 0.18]],
};
const REAR_DISC = {
  group: 'wheel_r', axle: REAR, thick: 0.005, inner: 0.079, outer: 0.1315, slices: 9, arcs: 5, hole: 0.0036,
  rows: [[0.09, 0.25], [0.1, 0.42], [0.11, 0.59], [0.12, 0.76], [0.121, 0.2]],
};
const discs = [brakeDisc({ ...FRONT_DISC, x: -0.0591 }), brakeDisc({ ...FRONT_DISC, x: 0.0591 }), brakeDisc({ ...REAR_DISC, x: 0 })];

/** Screws for the recesses in the front fender, which came without. */
const screws = [[0.1301, 0.5021, -0.7149], [0.1293, 0.4209, -0.7343]].flatMap(([x, y, z]) =>
  [-1, 1].map((side) =>
    crisp(sheetOf(8, 3, (i, j) => {
      const angle = (i / 8) * 2 * Math.PI * -side;
      const r = [0.0074, 0.0062, 0][j];
      return [side * (x + [0, 0.0042, 0.0046][j]), y + Math.cos(angle) * r, z + Math.sin(angle) * r];
    }, { id: `screw ${side} ${y}`, group: 'steer', look: 'steel', closed: true }))
  )
);
kept.push(passengerSeat(), ...numberPlate(), ...beads, ...discs, ...screws);

// ---- Putting it together ----

const GROUPS = ['body', 'steer', 'wheel_f', 'wheel_r'];
/** Looks with a material of their own. All others are plain surfaces. */
const OWN = ['paint', 'leather', 'rubber', 'decals', 'lens', 'screen', 'tail', 'head'];

function merge(list) {
  const points = list.reduce((n, p) => n + p.position.length / 3, 0);
  const out = { index: new Uint32Array(count(list) * 3), position: new Float32Array(points * 3), normal: new Float32Array(points * 3), uv: new Float32Array(points * 2) };
  let [at, corner] = [0, 0];
  for (const p of list) {
    out.position.set(p.position, at * 3);
    out.normal.set(p.normal, at * 3);
    if (SURFACES[p.look]) for (let i = 0; i < p.position.length / 3; i++) out.uv.set([(SURFACE_NAMES.indexOf(p.look) + 0.5) / 32, 0.5], (at + i) * 2);
    else if (p.uv) out.uv.set(p.uv, at * 2);
    for (const v of p.index) out.index[corner++] = v + at;
    at += p.position.length / 3;
  }
  return out;
}

const meshes = GROUPS.flatMap((group) =>
  [...OWN, 'parts'].map((material) => {
    const list = kept.filter((p) => p.group === group && (SURFACES[p.look] ? 'parts' : p.look) === material);
    return list.length ? { group, material, ...merge(list) } : null;
  })
).filter(Boolean);

// ---- Soft shadows in the corners, kept as a shade per point ----

const RAYS = directions(process.env.DRAFT ? 36 : 128);
function shadeOf({ position, normal, group }) {
  // Wheels turn, so only they themselves shade them
  const around = meshes.filter((m) => !['lens', 'screen', 'decals'].includes(m.material) && (group.startsWith('wheel') ? m.group === group : true));
  const hit = makeRayTester(cornersOf(around));
  const REACH = 0.3;
  return Float32Array.from({ length: position.length / 3 }, (_, i) => {
    const [x, y, z] = position.subarray(i * 3, i * 3 + 3);
    const [nx, ny, nz] = normal.subarray(i * 3, i * 3 + 3);
    let [light, all] = [0, 0];
    for (const [dx, dy, dz] of RAYS) {
      const facing = nx * dx + ny * dy + nz * dz;
      if (facing <= 0.02) continue;
      const free = hit(x + nx * 0.0012, y + ny * 0.0012, z + nz * 0.0012, dx, dy, dz, REACH, false) / REACH;
      all += facing;
      light += facing * free ** 0.6;
    }
    return 0.16 + 0.84 * (light / all) ** 1.25;
  });
}
console.time('corner shadows');
for (const mesh of meshes) if (['parts', 'paint', 'rubber', 'leather'].includes(mesh.material)) mesh.shade = shadeOf(mesh);
console.timeEnd('corner shadows');

// ---- Where the rider touches it ----

const POINTS = {
  body: { seat_0: [0, 0.91, 0.25], seat_1: [0, 1.08, 0.63], foot_l: [-0.245, 0.36, 0.255], foot_r: [0.245, 0.36, 0.255], foot_l1: [-0.29, 0.535, 0.459], foot_r1: [0.29, 0.535, 0.459] },
  steer: { grip_l: [-0.279, 0.955, -0.373], grip_r: [0.279, 0.955, -0.373] },
};

// ---- Packing ----

const cos = Math.cos(RAKE);
const sin = Math.sin(RAKE);
/** From the motorcycle's frame into the one of the bars, which leans back with the fork. */
const intoSteer = ([x, y, z], shift = HEAD) => {
  const [a, b] = [y - shift[1], z - shift[2]];
  return [x - shift[0], a * cos + b * sin, b * cos - a * sin];
};
const each3 = (list, f) => {
  const out = new Float32Array(list.length);
  for (let i = 0; i < list.length; i += 3) out.set(f(list.subarray(i, i + 3)), i);
  return out;
};
const axle = { wheel_f: [0, FRONT.y, FRONT.z], wheel_r: [0, REAR.y, REAR.z] };
for (const mesh of meshes) {
  if (mesh.group === 'steer' || mesh.group === 'wheel_f') {
    const origin = mesh.group === 'steer' ? HEAD : axle.wheel_f;
    mesh.position = each3(mesh.position, (p) => intoSteer(p, origin));
    mesh.normal = each3(mesh.normal, (n) => intoSteer(n, [0, 0, 0]));
  } else if (mesh.group === 'wheel_r') {
    mesh.position = each3(mesh.position, ([x, y, z]) => [x, y - REAR.y, z - REAR.z]);
  }
}

const linear = (r, g, b, a = 1) => [r, g, b, a];
const materials = [
  { name: 'paint', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: linear(0.6, 0.01, 0.012), metallicFactor: 0.4, roughnessFactor: 0.25 } },
  { name: 'leather', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: linear(0.012, 0.012, 0.013), metallicFactor: 0, roughnessFactor: 0.62 }, normalTexture: { index: 3, scale: 0.35 } },
  { name: 'rubber', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: linear(0.011, 0.011, 0.0115), metallicFactor: 0, roughnessFactor: 0.72 }, normalTexture: { index: 4 } },
  { name: 'decals', doubleSided: true, alphaMode: 'BLEND', pbrMetallicRoughness: { baseColorTexture: { index: 2 }, metallicFactor: 0, roughnessFactor: 0.5 } },
  { name: 'lens', doubleSided: true, alphaMode: 'BLEND', pbrMetallicRoughness: { baseColorFactor: linear(1, 1, 1, 0.2), metallicFactor: 0, roughnessFactor: 0.04 } },
  { name: 'screen', doubleSided: true, alphaMode: 'BLEND', pbrMetallicRoughness: { baseColorFactor: linear(0.01, 0.012, 0.016, 0.42), metallicFactor: 0, roughnessFactor: 0.03 } },
  { name: 'tail', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: linear(0.35, 0.005, 0.005), metallicFactor: 0.1, roughnessFactor: 0.1 } },
  { name: 'head', doubleSided: true, pbrMetallicRoughness: { baseColorFactor: linear(1, 0.92, 0.78), metallicFactor: 0.1, roughnessFactor: 0.1 } },
  { name: 'parts', doubleSided: true, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 1 } } },
];
const numbered = meshes.map((m) => ({ ...m, material: materials.findIndex((k) => k.name === m.material), smooth: m.material === 'paint' }));
const inGroup = (group) => numbered.filter((m) => m.group === group);
const empties = (points, place = (p) => p) => Object.entries(points).map(([name, p]) => ({ name, position: [...place(p)] }));
const srgb = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
const pad = (list) => [...list, ...Array(32 - list.length).fill([0, 0, 0])];
const image = (name) => ({ bytes: readFileSync(join(work, name)), type: 'image/webp' });

writeGLB(OUT, {
  credit: { ...credit, changes: 'Wheels and front end separated, passenger seat and number plate added, simplified and compressed' },
  encoder: MeshoptEncoder,
  materials,
  samplers: [{ magFilter: 9728, minFilter: 9728 }, { magFilter: 9729, minFilter: 9987 }],
  images: [
    { bytes: png(pad(Object.values(SURFACES).map((s) => s.slice(0, 3).map(srgb)))), type: 'image/png' },
    { bytes: png(pad(Object.values(SURFACES).map((s) => [255, Math.round(s[3] * 255), s[4] * 255]))), type: 'image/png' },
    image('decals.webp'),
    image('leather.webp'),
    image('tire.webp'),
  ],
  textures: [
    { sampler: 0, source: 0 },
    { sampler: 0, source: 1 },
    ...[2, 3, 4].map((source) => ({ sampler: 1, extensions: { EXT_texture_webp: { source } } })),
  ],
  nodes: [
    {
      name: 'motorcycle',
      children: [
        { name: 'body', meshes: inGroup('body'), children: empties(POINTS.body) },
        {
          name: 'steer',
          position: HEAD,
          rotation: [Math.sin(RAKE / 2), 0, 0, Math.cos(RAKE / 2)],
          meshes: inGroup('steer'),
          children: [{ name: 'wheel_f', position: [...intoSteer(axle.wheel_f)], meshes: inGroup('wheel_f') }, ...empties(POINTS.steer, intoSteer)],
        },
        { name: 'wheel_r', position: axle.wheel_r, meshes: inGroup('wheel_r') },
      ],
    },
  ],
});
console.log('wrote', OUT, Math.round(readFileSync(OUT).length / 1024), 'KB,', meshes.reduce((n, m) => n + m.index.length / 3, 0), 'triangles,', meshes.length, 'meshes');
