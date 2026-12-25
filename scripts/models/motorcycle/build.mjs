/**
 * Builds public/models/garage/motorcycle.glb from "Motorcycle [Ducati Super Sports]" by Noah
 * (https://sketchfab.com/Noaah, CC BY 4.0), in the layout described at the top of src/game/garageCars.ts.
 *
 *     git clone https://github.com/thakursaahil99/dustline-showroom
 *     git -C dustline-showroom show 8cbbd03:assets/models/real/ducati-supersport.glb > supersport.glb
 *     git clone https://github.com/zeux/meshoptimizer
 *     python3 scripts/models/motorcycle/pictures.py supersport.glb work/
 *     node scripts/models/motorcycle/build.mjs supersport.glb work/ meshoptimizer/ [--draft]
 *
 * The model comes as 1,475 loose pieces sorted by material. This takes it apart, works out what turns with the
 * bars and what with each wheel, thins out what is hard to see, adds a passenger's seat, a number plate and soft
 * shadows in the corners of the machinery, and packs the result. It takes about three minutes, and most of that
 * is spent looking at every piece from all sides, which is kept in work/seen.json. --draft shades roughly.
 */
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { compact, piecesOf, png, readDraco, writeGLB } from './glb.mjs';
import { brakeDiscs, fenderScrews, headlamps, numberPlate, passengerSeat, rimSeals } from './newParts.mjs';
import { FRONT, HEAD, RAKE, REAR, SURFACES, groupOf, intoPlace, lookOf, report, seeThrough } from './pieces.mjs';
import { directions, makeRayTester } from './rays.mjs';
import { cornersOf, count, crisp, each3, facing } from './shapes.mjs';

const OUT = fileURLToPath(new URL('../../../public/models/garage/motorcycle.glb', import.meta.url));
const [sourceFile, work, meshoptFolder] = process.argv.slice(2).map((p) => resolve(p));
const draft = process.argv.includes('--draft');
const { MeshoptSimplifier } = await import(pathToFileURL(join(meshoptFolder, 'js/meshopt_simplifier.js')));
const { MeshoptEncoder } = await import(pathToFileURL(join(meshoptFolder, 'js/meshopt_encoder.js')));
await Promise.all([MeshoptSimplifier.ready, MeshoptEncoder.ready]);

const { shapes, credit } = await readDraco(sourceFile);
let pieces = shapes
  .flatMap(piecesOf)
  .map(intoPlace)
  .map((p) => ({ ...p, group: groupOf(p), look: lookOf(p) }))
  .filter((p) => p.look);
report('source', pieces);

// ---- How much of each piece can be seen ----

/** From where a motorcycle is looked at: everywhere but from below the road. */
const EYES = directions(180).filter(([, y]) => y > -0.4);

/** How large the triangle at `t` is, and the share of eyes that see its middle. */
function lookAt(hit, { index, position }, t, eyes, stopAtFirst) {
  const n = facing(index, position, t);
  const size = Math.hypot(...n);
  if (!size) return { area: 0, seen: 0 };
  const middle = [0, 1, 2].map((a) => [0, 1, 2].reduce((sum, k) => sum + position[index[t + k] * 3 + a] / 3, 0));
  let seen = 0;
  for (const [x, y, z] of eyes) {
    const out = ((n[0] * x + n[1] * y + n[2] * z > 0 ? 1 : -1) * 0.0002) / size;
    if (hit(middle[0] + n[0] * out, middle[1] + n[1] * out, middle[2] + n[2] * out, x, y, z, 9) < 9) continue;
    seen++;
    if (stopAtFirst) break;
  }
  return { area: size / 2, seen: seen / eyes.length };
}

/** For each piece: the share of eyes that see it, and which of its triangles nobody can ever see. */
function lookAtAll() {
  const solid = pieces.filter((p) => !seeThrough(p));
  const all = makeRayTester(cornersOf(solid));
  const out = {};
  for (const group of new Set(pieces.map((p) => p.group))) {
    // What the fork hides now it may show when it turns, so only what moves along can hide something for good
    const alone = makeRayTester(cornersOf(solid.filter((p) => p.group === group)));
    for (const piece of pieces.filter((p) => p.group === group)) {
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
  return out;
}
const seenFile = join(work, 'seen.json');
if (!existsSync(seenFile)) writeFileSync(seenFile, JSON.stringify(lookAtAll()));
const views = JSON.parse(readFileSync(seenFile));

// ---- Thinning out ----

/** How far, in meters, a surface may move when it is thinned out: little where one looks, more in dark corners. */
const SLACK = { paint: 0.00012, rubber: 0.0004, leather: 0.0002, lens: 0.0005, glass: 0.0001, tail: 0.0002, head: 0.0006 };
const RIM = 0.0002;
const MACHINERY = 0.00055;
const SMALL_PARTS = 0.0008;

function thin(piece) {
  const { id, look, group, size } = piece;
  if (look === 'decal' || look === 'amber') return piece;
  const { seen, hidden } = views[id];
  const gone = new Set(hidden);
  const index = piece.index.filter((_, i) => !gone.has(Math.floor(i / 3)));
  if (!index.length) return null;
  const base = look === 'paint' && group.startsWith('wheel') ? RIM : (SLACK[look] ?? (size < 0.05 ? SMALL_PARTS : MACHINERY));
  const slack = base * Math.min(6, Math.max(1, (0.2 / Math.max(0.001, seen)) ** 0.7));
  const turned = 0.0008 / size; // how much a changed angle counts against a moved surface
  const [fewer] = MeshoptSimplifier.simplifyWithAttributes(index, piece.position, 3, piece.normal, 3, [turned, turned, turned], null, 0, slack, ['ErrorAbsolute', 'Prune']);
  if (!fewer.length) return null;
  return { ...piece, ...compact({ index: fewer, position: piece.position, normal: piece.normal, uv: piece.uv }) };
}
pieces = pieces
  .map(thin)
  .filter(Boolean)
  .map((p) => (SURFACES[p.look] ? crisp(p) : p));
report('thinned out', pieces);

// ---- Stickers ----

const sheet = JSON.parse(readFileSync(join(work, 'sheet.json')));
const surface = makeRayTester(cornersOf(pieces.filter((p) => !seeThrough(p))));

/** Moves a piece outward along its own surface, whichever side of it is free, so that it does not flicker. */
function lift(piece, by) {
  const { position: p, normal: n } = piece;
  let free = 0;
  for (let i = 0; i < p.length; i += 3) {
    for (const side of [1, -1]) free += side * surface(p[i], p[i + 1], p[i + 2], n[i] * side, n[i + 1] * side, n[i + 2] * side, 0.02, false);
  }
  const side = free < 0 ? -1 : 1;
  return { ...piece, normal: n.map((v) => v * side), position: p.map((v, i) => v + n[i] * side * by) };
}

/** Points a sticker at its new place on the smaller sheet. */
function moveOnSheet(piece) {
  const middle = [0, 1].map((a) => piece.uv.reduce((sum, v, i) => (i % 2 === a ? sum + v : sum), 0) / (piece.uv.length / 2));
  const { from, to } = sheet.moved.find(({ from: f }) => middle.every((v, a) => v > f[a] && v < f[a + 2]));
  const uv = piece.uv.map((v, i) => to[i % 2] + ((v - from[i % 2]) / (from[2 + (i % 2)] - from[i % 2])) * (to[2 + (i % 2)] - to[i % 2]));
  return { ...piece, uv };
}
pieces = pieces.map((p) => (p.look === 'decal' ? lift(moveOnSheet(p), 0.0007) : p.look === 'amber' ? lift(p, 0.0004) : p));

const tailAt = (x, z) => 1.2 - surface(x, 1.2, z, 0, -1, 0, 0.4, false);
pieces.push(passengerSeat(tailAt), ...numberPlate(sheet.plate), ...rimSeals(), ...headlamps(), ...fenderScrews(), ...brakeDiscs());
report('with new parts', pieces);

// ---- Soft shadows in the corners, kept as a shade per point ----

const RAYS = directions(draft ? 36 : 128);
const REACH = 0.3;
const wheel = (group) => group.startsWith('wheel');

function shadeOf({ position, normal, look }, hit) {
  const shade = Float32Array.from({ length: position.length / 3 }, (_, i) => {
    const [x, y, z] = position.subarray(i * 3, i * 3 + 3);
    const [nx, ny, nz] = normal.subarray(i * 3, i * 3 + 3);
    let [light, all] = [0, 0];
    for (const [dx, dy, dz] of RAYS) {
      const toward = nx * dx + ny * dy + nz * dz;
      if (toward <= 0.02) continue;
      const free = hit(x + nx * 0.0012, y + ny * 0.0012, z + nz * 0.0012, dx, dy, dz, REACH, false) / REACH;
      all += toward;
      light += toward * free ** 0.6;
    }
    return 0.16 + 0.84 * (light / all) ** 1.25;
  });
  // The few points of a disc are all at holes, and would make a pattern
  return look === 'disc' ? shade.fill(shade.reduce((a, b) => a + b, 0) / shade.length) : shade;
}
for (const group of new Set(pieces.map((p) => p.group))) {
  // Wheels turn, so only they themselves shade them
  const hit = makeRayTester(cornersOf(pieces.filter((p) => !seeThrough(p) && (wheel(group) || group === 'stand' ? p.group === group : p.group !== 'stand'))));
  for (const piece of pieces) {
    if (piece.group === group && (SURFACES[piece.look] || ['paint', 'rubber', 'leather'].includes(piece.look))) piece.shade = shadeOf(piece, hit);
  }
}

// ---- Where the parts that move are ----

const HINGE = new Vector3(-0.121, 0.264, 0.109);
/** The side stand as it is folded, and about as it is when down. In between it turns around what is square to both. */
const FOLDED = new Vector3(-0.153, 0.185, 0.362).sub(HINGE).normalize();
const DOWN = new Vector3(-0.302, -0.92, -0.25);
const hinge = FOLDED.clone().cross(DOWN).normalize();
/** How far it swings down, in radians, to reach the road when the motorcycle leans on it. */
const SWING = 1.5;

/** Each part's own frame, from which the game turns it. */
const frames = {
  body: new Matrix4(),
  steer: new Matrix4().makeRotationX(RAKE).setPosition(...HEAD),
  wheel_f: new Matrix4().makeRotationX(RAKE).setPosition(0, FRONT.y, FRONT.z),
  wheel_r: new Matrix4().setPosition(0, REAR.y, REAR.z),
  stand: new Matrix4().makeBasis(hinge, FOLDED.clone().cross(hinge), FOLDED).setPosition(HINGE),
};

for (const piece of pieces) {
  const into = frames[piece.group].clone().invert();
  const at = (m) => (p) => new Vector3(...p).applyMatrix4(m).toArray();
  const turned = new Matrix4().extractRotation(into);
  piece.position = each3(piece.position, at(into));
  piece.normal = each3(piece.normal, at(turned));
}
// Parked, the game leans it 0.075 radians to the left
const parked = new Matrix4().makeRotationZ(0.075).multiply(frames.stand).multiply(new Matrix4().makeRotationX(SWING));
const [{ position: leg }] = pieces.filter((p) => p.group === 'stand');
const foot = each3(leg, (p) => new Vector3(...p).applyMatrix4(parked).toArray()).filter((_, i) => i % 3 === 1);
console.log(`the stand ends ${(Math.min(...foot) * 1000).toFixed(0)} mm above the road`);

/** What people touch: on the seats, the grips, and the pegs. */
const TOUCH = {
  body: { seat_0: [0, 0.91, 0.25], seat_1: [0, 1.08, 0.63], foot_l: [-0.245, 0.36, 0.255], foot_r: [0.245, 0.36, 0.255], foot_l1: [-0.29, 0.535, 0.459], foot_r1: [0.29, 0.535, 0.459] },
  steer: { grip_l: [-0.279, 0.955, -0.373], grip_r: [0.279, 0.955, -0.373] },
};

// ---- Packing ----

const plain = (name, color, roughnessFactor, more) => ({ name, doubleSided: true, pbrMetallicRoughness: { baseColorFactor: [...color, 1], metallicFactor: 0, roughnessFactor }, ...more });
const seeing = (name, color, roughnessFactor, opacity) => ({ ...plain(name, color, roughnessFactor), alphaMode: 'BLEND', pbrMetallicRoughness: { baseColorFactor: [...color, opacity], metallicFactor: 0, roughnessFactor } });
/** The game replaces paint, glass, lens, tail and head with its own. */
const materials = [
  plain('paint', [0.6, 0.01, 0.012], 0.25),
  plain('leather', [0.012, 0.012, 0.013], 0.78, { normalTexture: { index: 3, scale: 0.35 } }),
  plain('rubber', [0.011, 0.011, 0.0115], 0.72, { normalTexture: { index: 4 } }),
  { name: 'decal', doubleSided: true, alphaMode: 'BLEND', pbrMetallicRoughness: { baseColorTexture: { index: 2 }, metallicFactor: 0, roughnessFactor: 0.5 } },
  seeing('lens', [1, 1, 1], 0.04, 0.2),
  seeing('glass', [0.01, 0.012, 0.016], 0.04, 0.4),
  plain('tail', [0.35, 0.005, 0.005], 0.1),
  plain('head', [1, 0.92, 0.78], 0.1),
  { name: 'parts', doubleSided: true, pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicRoughnessTexture: { index: 1 } } },
];

/** One picture 32 pixels wide holds the colors of all plain surfaces, and one their roughness and metalness. */
const WIDE = 32;
const names = Object.keys(SURFACES);
const srgb = (v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055));
const strip = (pixel) => ({ bytes: png(Array.from({ length: WIDE }, (_, i) => (names[i] ? pixel(SURFACES[names[i]]) : [0, 0, 0]))), type: 'image/png' });
const picture = (name) => ({ bytes: readFileSync(join(work, name)), type: 'image/webp' });

function merge(list, material) {
  const points = list.reduce((n, p) => n + p.position.length / 3, 0);
  const shaded = list.some((p) => p.shade);
  const pictured = !['paint', 'lens', 'glass', 'tail', 'head'].includes(materials[material].name);
  const out = {
    material,
    smooth: materials[material].name === 'paint',
    index: new Uint32Array(count(list) * 3),
    position: new Float32Array(points * 3),
    normal: new Float32Array(points * 3),
    uv: pictured ? new Float32Array(points * 2) : undefined,
    shade: shaded ? new Float32Array(points) : undefined,
  };
  let [at, corner] = [0, 0];
  for (const { look, index, position, normal, uv, shade } of list) {
    const n = position.length / 3;
    out.position.set(position, at * 3);
    out.normal.set(normal, at * 3);
    if (shaded) out.shade.set(shade, at);
    if (SURFACES[look]) for (let i = 0; i < n; i++) out.uv.set([(names.indexOf(look) + 0.5) / WIDE, 0.5], (at + i) * 2);
    else if (pictured) out.uv.set(uv, at * 2);
    for (const v of index) out.index[corner++] = v + at;
    at += n;
  }
  return out;
}
const meshesOf = (group) =>
  materials.flatMap(({ name }, i) => {
    const list = pieces.filter((p) => p.group === group && (SURFACES[p.look] ? 'parts' : p.look) === name);
    return list.length ? [merge(list, i)] : [];
  });

function nodeOf(name, parent = new Matrix4(), children = []) {
  const [position, rotation] = [new Vector3(), new Quaternion()];
  parent.clone().invert().multiply(frames[name]).decompose(position, rotation, new Vector3());
  const touched = Object.entries(TOUCH[name] ?? {}).map(([point, p]) => ({ name: point, position: new Vector3(...p).applyMatrix4(frames[name].clone().invert()).toArray() }));
  return { name, position: position.toArray(), rotation: rotation.toArray(), meshes: meshesOf(name), children: [...children, ...touched] };
}

// The hinge is not level, and the game turns the stand around its parent's X
const { position, rotation, meshes } = nodeOf('stand');
const standOnHinge = { name: 'hinge', position, rotation, children: [{ name: 'stand', extras: { down: SWING }, meshes }] };

writeGLB(OUT, {
  credit: { ...credit, changes: 'Wheels, front end and stand separated; passenger seat, brake discs and number plate made for this game; simplified and compressed' },
  encoder: MeshoptEncoder,
  materials,
  samplers: [{ magFilter: 9728, minFilter: 9728 }, { magFilter: 9729, minFilter: 9987 }],
  images: [strip((s) => s.slice(0, 3).map(srgb)), strip((s) => [255, Math.round(s[3] * 255), s[4] * 255]), ...['decals', 'leather', 'tire'].map((name) => picture(`${name}.webp`))],
  textures: [{ sampler: 0, source: 0 }, { sampler: 0, source: 1 }, ...[2, 3, 4].map((source) => ({ sampler: 1, extensions: { EXT_texture_webp: { source } } }))],
  nodes: [{ name: 'motorcycle', children: [nodeOf('body'), nodeOf('steer', undefined, [nodeOf('wheel_f', frames.steer)]), standOnHinge, nodeOf('wheel_r')] }],
});
console.log(`${OUT}: ${Math.round(statSync(OUT).size / 1024)} KB`);
