/**
 * Makes the people of the street (public/models/people/crowd.bin and crowd_close.bin) from the 16 pedestrians next to them:
 * light bodies in their own colors, winter coats, hats, shorts and bags cut to fit each of them, and the ways they stand,
 * walk, sit and hold things. src/game/crowdFile.ts reads it.
 *
 *   node scripts/people/crowd.mjs
 *
 * Needs esbuild (comes with vite) and Python with Pillow, which reads the textures.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const MODELS = join(ROOT, 'public/models');
const { buildSync } = createRequire(import.meta.url)('esbuild');
const tmp = mkdtempSync(join(tmpdir(), 'revere-crowd-'));
buildSync({
  stdin: { contents: "export * from './src/game/crowdPose'; export { simplify } from './src/game/simplify'; export { PIECE, PART, REACH, FINGER_BEND } from './src/game/crowdFile';", resolveDir: ROOT, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: join(tmp, 'g.mjs'), logLevel: 'error',
});
const G = await import(pathToFileURL(join(tmp, 'g.mjs')).href);
const { JOINTS, JOINT_COUNT, PARENTS, PIECE, PART } = G;
const J = Object.fromEntries(JOINTS.map((n, k) => [n, k]));

export const LOOKS = ['ped_m3', 'ped_f1', 'ped_m5', 'ped_f5', 'ped_m1', 'ped_f4', 'ped_m7', 'ped_f2', 'ped_m2', 'ped_f3', 'ped_m6', 'ped_f8', 'ped_m4', 'ped_f7', 'ped_m8', 'ped_f6'];
/** What they wear below as they come: these five have bare calves, and the others long pants. */
const BARE = new Set(['ped_m2', 'ped_m4', 'ped_f2', 'ped_f3', 'ped_f4']);
/** Down to where those reach on each. */
const CUFF = { ped_m2: 0.46, ped_m4: 0.44, ped_f2: 0.62, ped_f3: 0.29, ped_f4: 0.27 };
/** Whose winter coat is a plain one, long or short. The others have a quilted jacket. */
const PLAIN = new Set(['ped_m1', 'ped_m8', 'ped_f3', 'ped_f4', 'ped_f8', 'ped_m5', 'ped_f1']);

// ---------------------------------------------------------------- numbers

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const add = (a, b, k = 1) => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => { const l = Math.hypot(...a) || 1; return a.map((v) => v / l); };
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const qmul = ([ax, ay, az, aw], [bx, by, bz, bw]) => [aw * bx + ax * bw + ay * bz - az * by, aw * by - ax * bz + ay * bw + az * bx, aw * bz + ax * by - ay * bx + az * bw, aw * bw - ax * bx - ay * by - az * bz];
const qinv = ([x, y, z, w]) => [-x, -y, -z, w];
const qrot = (q, v) => { const t = cross(q, v).map((e) => e * 2); return add(add(v, t, q[3]), cross(q, t)); };
const about = (axis, angle) => [...unit(axis).map((v) => v * Math.sin(angle / 2)), Math.cos(angle / 2)];
/** The shortest turn from one direction to another. */
const between = (a, b) => { const [p, q] = [unit(a), unit(b)]; const w = 1 + dot(p, q); if (w < 1e-6) return about(Math.abs(p[0]) < 0.9 ? cross(p, [1, 0, 0]) : cross(p, [0, 1, 0]), Math.PI); const v = [...cross(p, q), w]; const l = Math.hypot(...v); return v.map((e) => e / l); };
const mat = (q, t) => { const [x, y, z, w] = q; return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), t[0], 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), t[1], 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), t[2]]; };
const mul = (a, b) => { const o = new Array(12); for (let r = 0; r < 12; r += 4) for (let c = 0; c < 4; c++) o[r + c] = a[r] * b[c] + a[r + 1] * b[4 + c] + a[r + 2] * b[8 + c] + (c === 3 ? a[r + 3] : 0); return o; };
const back = (m) => { const o = new Array(12); for (let r = 0; r < 3; r++) { for (let c = 0; c < 3; c++) o[r * 4 + c] = m[c * 4 + r]; o[r * 4 + 3] = -(m[r] * m[3] + m[4 + r] * m[7] + m[8 + r] * m[11]); } return o; };
const put = (m, p) => [0, 4, 8].map((r) => m[r] * p[0] + m[r + 1] * p[1] + m[r + 2] * p[2] + m[r + 3]);
const spin = (m, p) => [0, 4, 8].map((r) => m[r] * p[0] + m[r + 1] * p[1] + m[r + 2] * p[2]);

// ---------------------------------------------------------------- reading the models

function readGlb(path) {
  const b = readFileSync(path);
  const n = b.readUInt32LE(12);
  const j = JSON.parse(b.subarray(20, 20 + n).toString());
  const base = 28 + n;
  const [get, size, most] = [{ 5120: 'getInt8', 5121: 'getUint8', 5122: 'getInt16', 5123: 'getUint16', 5125: 'getUint32', 5126: 'getFloat32' }, { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }, { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 }];
  const list = (i) => {
    const a = j.accessors[i];
    const v = j.bufferViews[a.bufferView];
    const c = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type];
    const [s, step] = [size[a.componentType], v.byteStride ?? size[a.componentType] * c];
    const from = b.byteOffset + base + (v.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const view = new DataView(b.buffer);
    return Float64Array.from({ length: a.count * c }, (_, k) => {
      const x = view[get[a.componentType]](from + Math.floor(k / c) * step + (k % c) * s, true);
      return a.normalized ? Math.max(-1, x / most[a.componentType]) : x;
    });
  };
  const image = (i) => { const v = j.bufferViews[j.images[i].bufferView]; return b.subarray(base + (v.byteOffset ?? 0), base + (v.byteOffset ?? 0) + v.byteLength); };
  return { j, list, image };
}

/** A texture as linear light, `wide` pixels across and softened to that size. */
function readPicture(webp, wide) {
  const file = join(tmp, 'p.webp');
  writeFileSync(file, webp);
  const raw = execFileSync('python3', ['-I', '-c', "import sys\nfrom PIL import Image\nim = Image.open(sys.argv[1]).convert('RGB'); w = int(sys.argv[2]); im = im.resize((w, w * im.height // im.width), Image.BOX); sys.stdout.buffer.write(im.tobytes())", file, String(wide)], { maxBuffer: 1e8 });
  const high = raw.length / 3 / wide;
  return (u, v) => {
    const i = (clamp(Math.floor(v * high), 0, high - 1) * wide + clamp(Math.floor(u * wide), 0, wide - 1)) * 3;
    return [0, 1, 2].map((k) => (raw[i + k] / 255) ** 2.2);
  };
}
const FINGER = G.FINGER_BEND;

function readPerson(id) {
  const { j, list, image } = readGlb(join(MODELS, 'people', `${id}.glb`));
  const { attributes, indices } = j.meshes[0].primitives[0];
  const names = j.skins[0].joints.map((k) => j.nodes[k].name);
  const flat = list(j.skins[0].inverseBindMatrices);
  const node = Object.fromEntries(j.nodes.map((n) => [n.name, n]));
  const parent = {};
  for (const n of j.nodes) for (const c of n.children ?? []) parent[j.nodes[c].name] = n.name;
  const unbind = Object.fromEntries(names.map((n, k) => [n, Array.from({ length: 12 }, (_, i) => flat[k * 16 + (i % 4) * 4 + Math.floor(i / 4)])]));
  // Hands hang half closed. The model has them flat, and nobody here moves a finger
  const bent = {};
  const place = (n) => {
    if (n in J) return back(unbind[n]);
    if (!bent[n]) {
      const [, finger, k] = /Hand(Index|Middle|Ring|Pinky|Thumb)(\d)/.exec(n) ?? [];
      const turn = finger in FINGER && k < 4 ? about([1, 0, 0], FINGER[finger] * [1, 1.3, 0.8][k - 1]) : [0, 0, 0, 1];
      bent[n] = mul(mul(place(parent[n]), mul(unbind[parent[n]], back(unbind[n]))), mat(turn, [0, 0, 0]));
    }
    return bent[n];
  };
  const own = (n) => { while (!(n in J)) n = parent[n]; return J[n]; };
  const move = names.map((n) => (n in J ? null : mul(place(n), unbind[n])));
  const to = names.map(own);
  const [P, N, U, ji, wi] = [attributes.POSITION, attributes.NORMAL, attributes.TEXCOORD_0, attributes.JOINTS_0, attributes.WEIGHTS_0].map(list);
  const points = Array.from({ length: P.length / 3 }, (_, i) => {
    const [p0, n0] = [[P[i * 3], P[i * 3 + 1], P[i * 3 + 2]], [N[i * 3], N[i * 3 + 1], N[i * 3 + 2]]];
    let [p, n] = [[0, 0, 0], [0, 0, 0]];
    const w = new Map();
    for (let k = 0; k < 4; k++) {
      const share = wi[i * 4 + k];
      if (!share) continue;
      const m = move[ji[i * 4 + k]];
      p = add(p, m ? put(m, p0) : p0, share);
      n = add(n, m ? spin(m, n0) : n0, share);
      w.set(to[ji[i * 4 + k]], (w.get(to[ji[i * 4 + k]]) ?? 0) + share);
    }
    return { p, n: unit(n), u: [U[i * 2], U[i * 2 + 1]], w: [...w].sort((a, b) => b[1] - a[1]) };
  });
  const bones = { at: new Float32Array(JOINT_COUNT * 3), unbind: new Float32Array(JOINT_COUNT * 12) };
  JOINTS.forEach((n, k) => {
    bones.at.set(node[n].translation ?? [0, 0, 0], k * 3);
    bones.unbind.set(unbind[n], k * 12);
  });
  const rest = JOINTS.map((n) => node[n].rotation ?? [0, 0, 0, 1]);
  const extra = j.materials[0].extras;
  return {
    id, points, index: Uint32Array.from(list(indices)), bones, rest,
    joint: JOINTS.map((n) => back(unbind[n]).filter((_, k) => k % 4 === 3)),
    eyes: ['LeftEye', 'RightEye'].map((n) => back(unbind[n]).filter((_, k) => k % 4 === 3)),
    torso: extra.torso, shirt: extra.shirt, two: Boolean(j.materials[0].doubleSided),
    top: points.reduce((m, { p }) => Math.max(m, p[1]), 0),
    look: readPicture(image(0), 128), sharp: readPicture(image(0), 512), mask: j.images.length > 2 ? readPicture(image(2), 256) : null,
  };
}

// ---------------------------------------------------------------- what is what on a body

const LIMB = { arm: [J.LeftArm, J.LeftForeArm, J.RightArm, J.RightForeArm], hand: [J.LeftHand, J.RightHand], leg: [J.LeftUpLeg, J.LeftLeg, J.RightUpLeg, J.RightLeg], foot: [J.LeftFoot, J.LeftToeBase, J.RightFoot, J.RightToeBase], head: [J.Head, J.Neck] };
const light = (c) => dot(c, [0.2126, 0.7152, 0.0722]);
const mean = (list) => list.reduce((a, c) => add(a, c, 1 / list.length), [0, 0, 0]);
const middle = (list) => { const s = [...list].sort((a, b) => a - b); return s[s.length >> 1] ?? 0; };

/** Says for every point which piece of clothing it belongs to, and which color of the wearer it takes. */
function sort(who) {
  const [tx, ty] = who.torso;
  const v0 = (y) => (ty < 0.4 ? y * 0.8 : y);
  const skinAt = (u, v) => who.look(u, v0(v));
  who.skin = mean([[0.2, 0.26], [0.24, 0.28], [0.29, 0.26], [0.25, 0.31]].map(([u, v]) => skinAt(u, v)));
  const far = (c) => Math.hypot(...[0, 1, 2].map((k) => Math.log((c[k] + 0.01) / (who.skin[k] + 0.01)) - Math.log((light(c) + 0.01) / (light(who.skin) + 0.01)) * 0.6));
  const { joint } = who;
  who.brow = who.eyes[0][1];
  for (const q of who.points) {
    const [lead] = q.w[0];
    const [u, v] = q.u;
    q.c = who.look(u, v);
    q.part = PART.keep;
    const card = v > 0.801 && ty < 0.4;
    if (card) [q.piece, q.part] = [PIECE.always, PART.hair];
    else if (lead === J.Neck && q.p[1] < joint[J.Neck][1] + 0.05 && far(q.c) > 0.3) [q.piece, q.part] = [PIECE.torso, PART.shirt]; // a collar
    else if (LIMB.head.includes(lead) && !(lead === J.Neck && Math.hypot(q.p[0], q.p[2] - joint[J.Neck][2]) > 0.082)) {
      q.piece = PIECE.always;
      const dark = light(q.c) < light(who.skin) * 0.62 || far(q.c) > 0.75;
      const upper = q.p[1] > who.brow + 0.045 || (q.p[2] < joint[J.Head][2] - 0.005 && q.p[1] > joint[J.Head][1] - 0.02) || Math.abs(q.p[0]) > 0.066 && q.p[1] > who.brow - 0.02 && q.p[2] < joint[J.Head][2] + 0.03;
      if (dark && upper) q.part = PART.hair;
    } else if (LIMB.hand.includes(lead)) [q.piece, q.part] = [PIECE.always, PART.hand];
    else if (LIMB.foot.includes(lead)) q.piece = PIECE.always;
    else if (LIMB.leg.includes(lead) || (u < tx && u > 0.2 && v > ty)) {
      // Under a long coat only the lower half is there
      q.piece = q.p[1] > joint[J.LeftLeg][1] + 0.16 ? PIECE.thighs : PIECE.legs;
      q.part = q.p[1] > (CUFF[who.id] ?? 0) ? PART.pants : PART.keep;
    } else {
      q.piece = LIMB.arm.includes(lead) && Math.abs(q.p[0]) > joint[J.LeftArm][0] + 0.005 ? PIECE.arms : PIECE.torso;
      const cloth = q.piece === PIECE.torso ? (u > tx - 0.004 && v > ty) || far(q.c) > 0.3 : (who.mask && who.mask(u, v)[1] > 0.3) || far(q.c) > (who.mask ? 0.6 : 0.42);
      // Belts and everything else that is not skin goes with it
      if (cloth || (q.piece === PIECE.torso && q.p[1] < joint[J.Neck][1] - 0.14)) q.part = PART.shirt;
    }
    // Where a rounder body is rounder
    q.girth = q.piece === PIECE.torso ? (q.p[1] < joint[J.Spine2][1] ? (q.n[2] > 0.2 ? 1 : 0.7) : 0.45) : q.piece === PIECE.legs || q.piece === PIECE.thighs ? lerp(0.12, 0.6, smooth(0.5, 0.95, q.p[1])) : q.piece === PIECE.arms ? 0.32 : LIMB.head.includes(lead) && q.part === PART.keep && q.p[1] < who.brow ? 0.14 : 0;
  }
  // The clothes in their own colors, and how light the picture of them is on average
  const of = (part, piece) => who.points.filter((q) => q.part === part && (piece === undefined || q.piece === piece)).map((q) => q.c);
  who.means = { shirt: mean(of(PART.shirt)), pants: mean(of(PART.pants)), hair: mean(of(PART.hair)) };
}

// ---------------------------------------------------------------- tailoring

/** Distance of the surface from a line, in `segs` directions around it. */
function around(who, filter, center, right, front, segs, slack, share = 0.92) {
  const along = unit(cross(right, front));
  const found = Array.from({ length: segs }, () => []);
  for (const q of who.points) {
    if (!filter(q)) continue;
    const d = sub(q.p, center);
    if (Math.abs(dot(d, along)) > slack) continue;
    const [a, b] = [dot(d, right), dot(d, front)];
    const at = (Math.atan2(b, a) / (2 * Math.PI)) * segs;
    for (const k of [Math.floor(at), Math.ceil(at)]) if (Math.abs(at - k) < 0.75) found[((k % segs) + segs) % segs].push(Math.hypot(a, b));
  }
  const r = found.map((f) => (f.length ? f.sort((x, y) => x - y)[Math.floor((f.length - 1) * share)] : NaN));
  const seen = r.filter((v) => !Number.isNaN(v));
  const usual = seen.length ? middle(seen) : 0.05;
  for (let k = 0; k < segs; k++) {
    if (!Number.isNaN(r[k])) continue;
    const near = [1, 2, 3].flatMap((o) => [r[(k + o) % segs], r[(k - o + segs) % segs]]).filter((v) => !Number.isNaN(v));
    r[k] = near.length ? near.slice(0, 2).reduce((a, b) => a + b, 0) / Math.min(2, near.length) : usual;
  }
  return r;
}

/** Points and triangles of something that is worn. */
class Cloth {
  points = [];
  index = [];
  /** A tube through rings of { center, right, front, radii }, each around the same directions. */
  tube(rings, { color, part, piece, girth = 0, close = false, shade = null }) {
    const segs = rings[0].radii.length;
    const base = this.points.length;
    rings.forEach((r, i) => {
      for (let k = 0; k < segs; k++) {
        const a = (k / segs) * 2 * Math.PI;
        const out = add(r.right.map((v) => v * Math.cos(a)), r.front, Math.sin(a));
        const c = (r.color ?? color).map((v) => v * (r.dark ?? 1) * (shade?.(i, k) ?? 1));
        this.points.push({ p: add(r.center, out, r.radii[k]), n: out, c, part: r.part ?? part, piece, girth: r.girth ?? girth, sure: r.sure });
      }
    });
    const across = dot(cross(rings[0].right, rings[0].front), sub(rings.at(-1).center, rings[0].center)) > 0;
    for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < segs; k++) {
      const [a, b] = [base + i * segs + k, base + i * segs + ((k + 1) % segs)];
      const [c, d] = [a + segs, b + segs];
      if (across) this.index.push(a, b, c, b, d, c);
      else this.index.push(a, c, b, b, c, d);
    }
    if (close) {
      const [last, ring] = [this.points.length, base + (rings.length - 1) * segs];
      const r = rings.at(-1);
      this.points.push({ ...this.points[ring], p: r.center, n: unit(sub(r.center, rings.at(-2).center)) });
      for (let k = 0; k < segs; k++) this.index.push(...(across ? [ring + k, ring + ((k + 1) % segs), last] : [ring + ((k + 1) % segs), ring + k, last]));
    }
    this.round(base, segs, rings.length);
  }
  /** Normals from the finished shape. */
  round(base, segs, count) {
    const { points } = this;
    for (let i = 0; i < count; i++) for (let k = 0; k < segs; k++) {
      const at = (r, s) => points[base + clamp(r, 0, count - 1) * segs + ((s + segs) % segs)].p;
      const q = points[base + i * segs + k];
      const n = cross(sub(at(i, k + 1), at(i, k - 1)), sub(at(i + 1, k), at(i - 1, k)));
      if (Math.hypot(...n) > 1e-9) q.n = unit(dot(n, q.n) < 0 ? n.map((v) => -v) : n);
    }
  }
  /** A box with soft looking edges, in its own directions. */
  box(center, x, y, z, [w, h, d], about) {
    for (const [a, b, c, s, t, r] of [[x, y, z, w, h, d], [y, z, x, h, d, w], [z, x, y, d, w, h]]) for (const e of [-1, 1]) {
      const base = this.points.length;
      for (const [i, j] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) this.points.push({ p: add(add(add(center, c.map((v) => v * e), r / 2), a, (i * s) / 2), b, (j * t) / 2), n: c.map((v) => v * e), girth: 0, ...about, c: about.c });
      const turned = dot(cross(a, b), c) * e > 0;
      this.index.push(...(turned ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]).map((k) => base + k));
    }
  }
  /** Follows the body: each point moves with the skin next to it. */
  hang(who, allowed) {
    for (const q of this.points) {
      if (q.w) continue;
      if (q.sure !== undefined) { q.w = [[q.sure, 1]]; continue; }
      const near = [];
      for (const o of who.points) {
        const lead = o.w[0][0];
        if (!allowed(o, q) || lead === undefined) continue;
        const d = (o.p[0] - q.p[0]) ** 2 + (o.p[1] - q.p[1]) ** 2 + (o.p[2] - q.p[2]) ** 2;
        if (near.length < 7 || d < near[near.length - 1][0]) {
          near.push([d, o]);
          near.sort((a, b) => a[0] - b[0]);
          if (near.length > 7) near.pop();
        }
      }
      const w = new Map();
      for (const [d, o] of near) for (const [k, s] of o.w) w.set(k, (w.get(k) ?? 0) + s / (d + 0.0004));
      q.w = [...w].sort((a, b) => b[1] - a[1]);
    }
  }
}

const isLeg = (q) => q.piece === PIECE.legs || q.piece === PIECE.thighs;
const isTorso = (q) => q.w[0][0] !== J.Neck && (q.piece === PIECE.torso || (q.piece === PIECE.thighs && q.p[1] > 0.88)) && !LIMB.head.includes(q.w[0][0]);
const RIGHT = [1, 0, 0];
const FRONT = [0, 0, 1];
const UP = [0, 1, 0];
/** Clothes are gray here and get their color from whoever wears them. */
const WHITE = [1, 1, 1];

/** Rings around the trunk at some heights, `off` outside the shirt. */
function trunk(who, heights, segs, off) {
  const { joint } = who;
  const wide = joint[J.LeftArm][0] + 0.012;
  return heights.map((y) => {
    const near = who.points.filter((q) => isTorso(q) && Math.abs(q.p[1] - y) < 0.035 && Math.abs(q.p[0]) < 0.05);
    const zs = near.map((q) => q.p[2]);
    const center = [0, y, (Math.max(...zs) + Math.min(...zs)) / 2];
    const inside = (q) => isTorso(q) && Math.abs(q.p[0]) < wide;
    const raw = around(who, inside, center, RIGHT, FRONT, segs, 0.03, 0.85);
    // Both halves alike, and no folds of the shirt
    const even = raw.map((_, k) => (raw[k] + raw[(segs / 2 - k + segs) % segs]) / 2);
    const radii = even.map((_, k) => even[k] * 0.6 + (even[(k + 1) % segs] + even[(k - 1 + segs) % segs]) * 0.2 + off(y, (k / segs) * 2 * Math.PI));
    return { center, right: RIGHT, front: FRONT, radii };
  });
}

/** Rings along an arm or a leg between two shares of the way from its first joint to its last. */
function limb(who, joints, shares, segs, off, filter, from = who) {
  const way = (w) => joints.map((k) => w.joint[k]);
  const at = (line, t) => { const f = clamp(t, -0.5, line.length - 1.5 + 1.2) ; const i = clamp(Math.floor(f), 0, line.length - 2); return line[i].map((v, k) => lerp(v, line[i + 1][k], f - i)); };
  const [mine, theirs] = [way(who), way(from)];
  const arm = Math.abs(mine[1][0] - mine[0][0]) > 0.1;
  const [right, front] = arm ? [UP, FRONT] : [RIGHT, FRONT];
  return shares.map((t) => {
    const raw = around(from, (q) => filter(q) && joints.some((k) => q.w[0][0] === k), at(theirs, t), right, front, segs, arm ? 0.035 : 0.045, 0.8);
    const radii = raw.map((_, k) => raw[k] * 0.6 + (raw[(k + 1) % segs] + raw[(k - 1 + segs) % segs]) * 0.2 + off(t, k / segs));
    return { center: at(mine, t), right, front, radii };
  });
}
const steps = (a, b, n) => Array.from({ length: n + 1 }, (_, i) => lerp(a, b, i / n));
const sides = [['Left', 1], ['Right', -1]];

/** Everything somebody can put on, in three levels of detail: 0 is the finest. */
function wardrobe(who, level, others) {
  const cloth = new Cloth();
  const { joint, id } = who;
  const plain = PLAIN.has(id);
  const [neck, hips, head] = [joint[J.Neck], joint[J.Hips], joint[J.Head]];
  const female = id.startsWith('ped_f');
  const pick = (a, b, c) => [a, b, c][level];
  const trunkOf = (q) => isTorso(q);

  // ---- the coat: a trunk, a collar and two sleeves
  const [hem, shoulder] = [hips[1] - 0.13, joint[J.LeftArm][1] - 0.012];
  const baffles = plain ? 0 : pick(8, 4, 0);
  const rings = plain || level === 2 ? steps(hem, shoulder, pick(9, 5, 3)) : Array.from({ length: baffles * 2 + 1 }, (_, i) => lerp(hem, shoulder, i / (baffles * 2)));
  const deep = plain ? 0.021 : 0.03;
  const quilt = (i) => (baffles && i % 2 === 0 ? -0.014 : baffles ? 0.008 : 0);
  const body = trunk(who, rings, pick(16, 10, 8), (y) => deep + (plain ? 0.012 : 0.007) * smooth(neck[1] - 0.2, hem, y) - 0.012 * smooth(neck[1] - 0.12, neck[1], y)).map((r, i, all) => ({ ...r, radii: r.radii.map((v) => v + (i > 0 && i < all.length - 1 ? quilt(i) : 0)), dark: baffles && i % 2 === 0 ? 0.72 : i === 0 ? 0.7 : 1 }));
  // Over the shoulders and in to the neck
  const last = body.at(-1);
  const slope = [[0.05, 0.98, 0.98], [0.08, 0.66, 0.9], [0.108, 0.4, 0.8]].filter((_, i) => level < 2 || i > 0).map(([y, w, d]) => ({ ...last, center: [0, joint[J.LeftArm][1] + y, lerp(last.center[2], neck[2] - 0.012, (y - 0.02) / 0.09)], radii: last.radii.map((_, k, all) => { const a = (k / all.length) * 2 * Math.PI; return 1 / Math.hypot(Math.cos(a) / (joint[J.LeftArm][0] * w + deep * 0.5), Math.sin(a) / (0.112 * d)); }), dark: 1 }));
  body.push(...slope);
  const zip = (_, k) => (k === (pick(16, 10, 8) / 4) && level === 0 ? 0.45 : 1);
  const coat = { color: WHITE, part: PART.coat, piece: PIECE.coat, girth: 0.8 };
  cloth.tube(body, { ...coat, shade: zip });
  // Standing collar, open to the face
  const collar = [[-0.05, 0.088, 0.9], [-0.005, 0.084, 1], [0.045, 0.086, 0.92], [0.04, 0.066, 0.5]].slice(level === 2 ? 1 : 0, level === 2 ? 3 : 4).map(([y, r, dark]) => ({ center: [0, neck[1] + y, neck[2] - 0.012 + y * 0.25], right: RIGHT, front: FRONT, radii: Array.from({ length: pick(12, 8, 6) }, () => r), dark, girth: 0.1 }));
  cloth.tube(collar, coat);
  for (const [side] of sides) {
    const line = [J[`${side}Arm`], J[`${side}ForeArm`], J[`${side}Hand`]];
    const n = baffles ? pick(12, 6, 0) : pick(6, 4, 2);
    const arm = limb(who, line, steps(-0.06, 1.97, n), pick(10, 6, 5), (t) => (plain ? 0.012 : 0.019) + (t > 1.5 ? 0.004 : 0), (q) => q.piece === PIECE.arms || q.piece === PIECE.always || q.piece === PIECE.torso);
    // No thinner than a sleeve hangs, and in one line where the forearm is thin
    arm.forEach((r, i) => { r.radii = r.radii.map((v) => Math.min(i === 0 ? 0.074 : 0.09, Math.max(plain ? 0.052 : 0.058, v)) + (i > 0 && i < n && baffles ? (i % 2 ? 0.007 : -0.011) : 0)); r.dark = baffles && i % 2 === 0 ? 0.74 : i === n ? 0.6 : 1; });
    arm.unshift({ ...arm[0], center: add(arm[0].center, [arm[0].center[0] > 0 ? -0.055 : 0.055, -0.012, 0]), radii: arm[0].radii.map((v) => v * 0.6), dark: 1 });
    cloth.tube(arm, { ...coat, girth: 0.3 });
  }
  cloth.hang(who, (o, q) => (Math.abs(q.p[0]) > joint[J.LeftArm][0] + 0.03 && q.p[1] > 1.35 ? o.piece === PIECE.arms || (LIMB.hand.includes(o.w[0][0]) && Math.abs(q.p[0]) > 0.6) : trunkOf(o) || o.piece === PIECE.torso) && o.p[0] * q.p[0] >= -0.02);

  // ---- its lower half, for long coats
  const from = cloth.points.length;
  const knee = joint[J.LeftLeg][1] + 0.05;
  const segs = pick(16, 10, 8);
  const [waist, seam] = [joint[J.Spine][1] + 0.03, hem + 0.05];
  const over = trunk(who, [waist, waist - 0.012, (waist + seam) / 2, seam], segs, () => deep + 0.02);
  const skirt = over.filter((_, i) => level === 0 || i !== 1).map((r, i) => ({ ...r, dark: i === 0 ? 0.6 : 1 }));
  for (const t of steps(0, 1, pick(4, 3, 2)).slice(1)) skirt.push({ ...over[3], center: [0, lerp(seam, knee, t), lerp(over[3].center[2], joint[J.LeftLeg][2] + 0.01, t)], radii: over[3].radii.map((r, k) => r * (1 + 0.08 * t) + 0.022 * t * Math.abs(Math.sin((k / segs) * 2 * Math.PI))), dark: t === 1 ? 0.75 : 1 });
  cloth.tube(skirt, { ...coat, piece: PIECE.skirt, girth: 0.6 });
  for (const q of cloth.points.slice(from)) {
    if (q.p[1] > hem + 0.06) continue;
    const t = smooth(hem + 0.06, knee + 0.1, q.p[1]);
    const left = smooth(-0.07, 0.07, q.p[0]);
    q.w = [[J.Hips, 1 - t * 0.8], [J.LeftUpLeg, t * 0.8 * left], [J.RightUpLeg, t * 0.8 * (1 - left)]];
  }

  cloth.hang(who, (o) => trunkOf(o));

  // ---- a knitted hat, and a scarf
  const rim = who.brow + 0.04;
  // Close to the head and higher than it, with a wide rolled brim and ribs, or it looks like a helmet
  const hat = around(who, (q) => q.w[0][0] === J.Head && q.u[1] < 0.8, [0, rim, head[2] + 0.012], RIGHT, FRONT, pick(16, 8, 6), 0.025, 0.4).map((r) => clamp(r, 0.074, 0.094) + 0.008);
  const dome = [[-0.024, 1.02, 0.7], [-0.02, 1.07, 0.95], [0.028, 1.07, 1], [0.034, 0.99, 0.5], [0.075, 0.95, 0.95], [0.118, 0.74, 0.95], [0.148, 0.42, 0.85], [0.158, 0.16, 0.7]].filter((_, i) => level === 0 || (level === 1 ? i !== 0 && i !== 6 : i % 2 === 1));
  const knit = { color: WHITE, part: PART.hat, piece: PIECE.hat, close: true, shade: (_, k) => (level === 0 && k % 2 ? 0.74 : 1) };
  cloth.tube(dome.map(([y, r, dark]) => ({ center: [0, rim + y, head[2] + 0.012 - y * 0.2], right: RIGHT, front: FRONT, radii: hat.map((v) => v * r), dark, sure: J.Head })), knit);
  const [ball, size] = [[0, rim + 0.178, head[2] - 0.022], 0.031];
  cloth.tube([[-0.9, 0.45], [-0.3, 0.98], [0.45, 0.88], [0.95, 0.2]].filter((_, i) => level < 2 || i % 3 === 1 || i === 2).map(([y, r]) => ({ center: add(ball, UP, y * size), right: RIGHT, front: FRONT, radii: Array.from({ length: pick(8, 6, 4) }, () => r * size), sure: J.Head })), { ...knit, piece: PIECE.pom });
  cloth.tube([[-0.05, 0.078], [-0.03, 0.104], [0.012, 0.11], [0.045, 0.094], [0.04, 0.07]].filter((_, i) => level < 2 || i % 2 === 0 || i === 1).map(([y, r], i) => ({ center: [0, neck[1] + y + 0.012, neck[2] - 0.002 + y * 0.3], right: RIGHT, front: FRONT, radii: Array.from({ length: pick(12, 8, 6) }, (_, k) => r + (level === 0 ? 0.006 * Math.sin(k * 2.6 + i) : 0) + 0.014 * Math.max(0, Math.sin((k / pick(12, 8, 6)) * 2 * Math.PI))), dark: i === 0 || i === 4 ? 0.55 : 1, sure: i < 2 ? J.Spine2 : J.Neck })), { color: WHITE, part: PART.hat, piece: PIECE.scarf });

  // ---- the other kind of legs: shorts for those in long pants, and pants for those with bare calves
  const legs = (q) => isLeg(q) || q.piece === PIECE.always;
  const other = BARE.has(id) ? (female ? others.ped_f1 : others.ped_m3) : female ? others.ped_f2 : others.ped_m4;
  for (const [side] of sides) {
    const line = [J[`${side}UpLeg`], J[`${side}Leg`], J[`${side}Foot`]];
    const inner = (q) => (side === 'Left' ? q.p[0] > -0.012 : q.p[0] < 0.012);
    const make = (shares, off, more) => cloth.tube(limb(who, line, shares, pick(10, 7, 5), off, (q) => legs(q) && inner(q), other), { piece: PIECE.otherLegs, ...more });
    if (BARE.has(id)) {
      const wide = (t) => 0.003 + 0.006 * smooth(1.5, 1.95, t);
      make(steps(-0.12, 0.7, pick(4, 2, 1)), wide, { color: WHITE, part: PART.pants, girth: 0.4, piece: PIECE.otherThighs });
      make(steps(0.64, 1.97, pick(6, 4, 2)), wide, { color: WHITE, part: PART.pants, girth: 0.3 });
    }
    else {
      make(steps(0.62, 1.95, pick(8, 5, 3)), () => 0, { color: who.skin, part: PART.keep, girth: 0.2 });
      make([-0.12, 0.2, 0.5, 0.84, 0.86].filter((_, i) => level < 2 || i % 2 === 1 || i === 0), (t) => 0.012 + 0.014 * smooth(0, 0.8, t) - (t > 0.85 ? 0.02 : 0), { color: WHITE, part: PART.pants, girth: 0.5, piece: PIECE.otherThighs });
    }
  }
  // The seat of them
  const seat = trunk(who, [hips[1] - 0.13, hips[1] - 0.06, hips[1], hips[1] + 0.1].slice(level === 2 ? 1 : 0), pick(12, 8, 6), (y) => 0.006 - 0.02 * smooth(hips[1] - 0.05, hips[1] + 0.06, y));
  seat[0].radii = seat[0].radii.map((r, k, all) => r * (1 - 0.35 * Math.abs(Math.sin((k / all.length) * 2 * Math.PI))));
  cloth.tube(seat, { color: WHITE, part: PART.pants, piece: PIECE.otherThighs, girth: 0.6 });

  // ---- bare arms, for tank tops and to take long sleeves off
  for (const [side] of sides) {
    const line = [J[`${side}Arm`], J[`${side}ForeArm`], J[`${side}Hand`]];
    const source = female ? others.ped_f2 : others.ped_m4;
    const sleeve = who.points.some((q) => q.piece === PIECE.arms && q.part === PART.shirt && Math.abs(q.p[0]) > joint[J.LeftForeArm][0] + 0.1);
    const arm = limb(who, line, steps(-0.05, 1.97, pick(8, 5, 3)), pick(9, 6, 5), (t) => (t < 0.55 ? -0.007 : 0), (q) => q.piece === PIECE.arms || q.piece === PIECE.always, source);
    arm[0].radii = arm[0].radii.map((r) => r * 0.9);
    cloth.tube(arm, { color: who.skin, part: PART.keep, piece: PIECE.otherArms, girth: 0.25 });
    if (sleeve) cloth.tube(limb(who, line, [-0.17, -0.02, 0.25, 0.55, 0.56], pick(9, 6, 5), (t) => (t > 0.555 ? -0.01 : 0.006 + 0.006 * t + (t < 0 ? 0.006 : 0)), (q) => q.piece === PIECE.arms, source), { color: WHITE, part: PART.shirt, piece: PIECE.otherArms, girth: 0.3 });
  }
  cloth.hang(who, (o, q) => (Math.abs(q.p[0]) > joint[J.LeftArm][0] - 0.03 && q.p[1] > 1.3 ? o.piece === PIECE.arms || o.piece === PIECE.torso || LIMB.hand.includes(o.w[0][0]) : o.p[1] < 1.2) && o.p[0] * q.p[0] >= -0.0004);

  // ---- a backpack, a shopping bag and a phone
  const behind = Math.min(...who.points.filter((q) => isTorso(q) && Math.abs(q.p[1] - joint[J.Spine2][1]) < 0.06).map((q) => q.p[2]));
  const pack = [joint[J.Spine2][1] - 0.13, 0.2, 0.42];
  const packRings = [[0, 0.7, 0.5], [0.03, 1, 1], [0.2, 1.02, 1.1], [0.36, 0.95, 0.85], [0.41, 0.6, 0.4]].filter((_, i) => level === 0 || i % 2 === 0 || (level === 1 && i === 1));
  cloth.tube(packRings.map(([y, w, d]) => ({ center: [0, pack[0] + y, behind - 0.055], right: RIGHT, front: FRONT, radii: Array.from({ length: pick(12, 8, 6) }, (_, k) => { const a = (k / pick(12, 8, 6)) * 2 * Math.PI; return 1 / Math.max(Math.abs(Math.cos(a)) / (0.15 * w), Math.abs(Math.sin(a)) / (0.095 * d)) * (1 - 0.14 * Math.abs(Math.sin(2 * a))); }), dark: y === 0 ? 0.6 : 1, sure: J.Spine2 })), { color: WHITE, part: PART.extra, piece: PIECE.pack, close: true });
  if (level < 2) for (const s of [-1, 1]) cloth.tube([[neck[1] - 0.05, -0.02], [neck[1] - 0.12, 0.09], [joint[J.Spine2][1] - 0.06, 0.12]].map(([y, z]) => { const wide = s * 0.115; const surface = Math.max(...who.points.filter((q) => isTorso(q) && Math.abs(q.p[1] - y) < 0.03 && Math.abs(q.p[0] - wide) < 0.03).map((q) => q.p[2]), 0); return { center: [wide, y, z < 0 ? 0 : surface + 0.004], right: RIGHT, front: z < 0 ? UP : FRONT, radii: [0.024, 0.012, 0.024, 0.012], dark: 0.7, sure: J.Spine2 }; }), { color: WHITE, part: PART.extra, piece: PIECE.pack });
  const hand = joint[J.RightHand];
  const grip = [hand[0] - 0.095, hand[1] - 0.02, hand[2] + 0.012];
  // In the model the arm points out to the side, so what hangs from the hand does too
  const [down, wide, thick] = [[-1, 0, 0], FRONT, UP];
  cloth.box(add(grip, down, 0.31), wide, down, thick, [0.3, 0.32, 0.13], { c: WHITE, part: PART.extra, piece: PIECE.bag, sure: J.RightHand });
  if (level === 0) for (const e of [-0.05, 0.05]) for (const s of [-0.05, 0.05]) cloth.box(add(add(add(grip, down, 0.08), thick, e), wide, s), wide, down, thick, [0.014, 0.17, 0.006], { c: [0.5, 0.5, 0.5], part: PART.extra, piece: PIECE.bag, sure: J.RightHand });
  cloth.box(add(grip, [0.0, -0.028, 0]), [1, 0, 0], FRONT, UP, [0.145, 0.072, 0.009], { c: [0.02, 0.022, 0.026], part: PART.keep, piece: PIECE.phone, sure: J.RightHand });
  cloth.box(add(grip, [0.0, -0.034, 0]), [1, 0, 0], FRONT, UP, [0.13, 0.062, 0.002], { c: [0.35, 0.5, 0.75], part: PART.glow, piece: PIECE.phone, sure: J.RightHand });
  // From some way off eyes are two dark spots, and the mouth is a shadow
  if (level === 1) {
    const dark = who.skin.map((v, k) => v * [0.3, 0.24, 0.22][k]);
    for (const [x, y, z] of who.eyes) cloth.box([x, y + 0.002, z + 0.011], RIGHT, UP, FRONT, [0.031, 0.013, 0.02], { c: dark, part: PART.keep, piece: PIECE.always, sure: J.Head });
  }
  cloth.hang(who, () => true);
  return cloth;
}

/** The parts a body is made lighter in, one by one, so that the lines between clothes stay straight. How big each counts: a face matters more than a hand. */
const REGIONS = [
  { name: 'head', has: (q) => q.piece === PIECE.always && (LIMB.head.includes(q.w[0][0]) || (q.u[1] > 0.801 && q.part === PART.hair)), size: 1.6 },
  { name: 'hands', has: (q) => LIMB.hand.includes(q.w[0][0]), size: 1 },
  { name: 'feet', has: (q) => LIMB.foot.includes(q.w[0][0]), size: 1 },
  { name: 'torso', has: (q) => q.piece === PIECE.torso, size: 1 },
  { name: 'arms', has: (q) => q.piece === PIECE.arms, size: 1 },
  { name: 'thighs', has: (q) => q.piece === PIECE.thighs, size: 1 },
  { name: 'legs', has: () => true, size: 1 },
];
const AIMS = { 1: { head: 330, hands: 80, feet: 110, torso: 170, arms: 110, thighs: 90, legs: 120 }, 2: { head: 84, hands: 20, feet: 36, torso: 48, arms: 34, thighs: 28, legs: 32 } };
/** Two of three corners say what a triangle belongs to. */
const most = ([a, b, c]) => (b === c ? b : a);

/** Takes out what nobody sees: teeth, tongue and the back of the eyes. */
function outside(who, index) {
  const { points } = who;
  const boss = new Map();
  const key = (i) => points[i].p.map((v) => Math.round(v * 5000)).join();
  const find = (k) => { while (boss.get(k) !== k) k = boss.get(k); return k; };
  for (const i of index) boss.set(key(i), key(i));
  for (let t = 0; t < index.length; t += 3) for (const k of [1, 2]) boss.set(find(key(index[t + k])), find(key(index[t])));
  const box = new Map();
  for (const i of index) {
    const b = box.get(find(key(i))) ?? box.set(find(key(i)), [Infinity, -Infinity, 0]).get(find(key(i)));
    b[0] = Math.min(b[0], points[i].p[1]);
    b[1] = Math.max(b[1], points[i].p[1]);
  }
  return index.filter((_, k) => { const i = index[k - (k % 3)]; const [lo, hi] = box.get(find(key(i))); return points[i].u[1] > 0.801 || hi - lo > 0.1; });
}

/** The body itself with fewer triangles, in the pieces it can be shown in. */
async function slim(who, level) {
  const { points, index } = who;
  const lists = Object.fromEntries(REGIONS.map((r) => [r.name, []]));
  const region = points.map((q) => REGIONS.find((r) => r.has(q)).name);
  const { joint } = who;
  for (let t = 0; t < index.length; t += 3) {
    const corners = [index[t], index[t + 1], index[t + 2]];
    const name = most(corners.map((i) => region[i]));
    lists[name].push(...corners);
    // They overlap a little, or the sky would show between them
    const { p } = points[corners[0]];
    if (name === 'thighs' && p[1] < joint[J.LeftLeg][1] + 0.19) lists.legs.push(...corners);
    if (name === 'arms' && Math.abs(p[0]) < joint[J.LeftArm][0] + 0.045) lists.torso.push(...corners);
  }
  const out = { points: [], index: [] };
  const lum = { [PART.shirt]: light(who.means.shirt), [PART.pants]: light(who.means.pants), [PART.hair]: light(who.means.hair) };
  const usual = { [PART.shirt]: who.means.shirt, [PART.pants]: who.means.pants, [PART.hair]: who.means.hair };
  for (const { name, size } of REGIONS) {
    const list = Uint32Array.from(name === 'head' ? outside(who, lists[name]) : lists[name]);
    if (list.length === 0) continue;
    const position = Float32Array.from(points.flatMap((q) => q.p.map((v) => v * size)));
    const normal = Float32Array.from(points.flatMap((q) => q.n));
    let [lo, hi, best] = [0.0003, 0.09, null];
    for (let k = 0; k < 9; k++) {
      const off = Math.sqrt(lo * hi);
      const got = await G.simplify({ position, normal, index: list }, { off, least: 0.02 }, () => {});
      if (got.index.length / 3 > AIMS[level][name]) lo = off;
      else [hi, best] = [off, got];
    }
    const piece = name === 'head' || name === 'hands' || name === 'feet' ? PIECE.always : PIECE[name];
    const known = new Map();
    for (const i of best.index) {
      if (!known.has(i)) {
        known.set(i, out.points.length);
        const q = points[i];
        // At the hem a point may belong to both, and here it only counts for one
        const part = name === 'torso' && q.part === PART.pants ? PART.shirt : (piece === PIECE.thighs && q.part === PART.shirt) || (name === 'legs' && !BARE.has(who.id)) ? PART.pants : q.part;
        // Clothes that can have another color are gray, as light as they are there against the rest of them
        const g = part in lum ? clamp(light(part === q.part ? q.c : usual[part]) / lum[part], 0.45, 1.5) / 1.5 : 0;
        // A face is mostly one color from there, and its shadows are drawn on
        const soft = name === 'head' && part === PART.keep ? 0.7 : name === 'hands' ? 0.5 : 0;
        out.points.push({ ...q, part, piece, c: part in lum ? [g, g, g] : q.c.map((v, k) => lerp(v, who.skin[k], soft)) });
      }
      out.index.push(known.get(i));
    }
  }
  return out;
}

/** One mesh out of the slimmed body and the clothes. */
function pack(body, cloth) {
  const base = body.points.length;
  return {
    points: [...body.points, ...cloth.points.map((q) => (q.part === PART.keep || q.part === PART.glow ? q : { ...q, c: q.c.map((v) => v / 1.5) }))],
    index: [...body.index, ...cloth.index.map((i) => base + i)],
  };
}

// ---------------------------------------------------------------- a dog, and a stroller

/** Something with joints of its own in the places of ours, none of them turned. */
function thing(id, places) {
  const joint = JOINTS.map((n) => places[n] ?? null);
  JOINTS.forEach((_, k) => (joint[k] ??= joint[PARENTS[k]] ?? [0, 0, 0]));
  const bones = { at: new Float32Array(JOINT_COUNT * 3), unbind: new Float32Array(JOINT_COUNT * 12) };
  joint.forEach((p, k) => {
    bones.at.set(PARENTS[k] < 0 ? p : sub(p, joint[PARENTS[k]]), k * 3);
    bones.unbind.set(back(mat([0, 0, 0, 1], p)), k * 12);
  });
  return { id, bones, joint };
}
const ring = (center, right, front, w, h, segs, more = {}) => ({ center, right, front, radii: Array.from({ length: segs }, (_, k) => { const a = (k / segs) * 2 * Math.PI; return (w * h) / Math.hypot(h * Math.cos(a), w * Math.sin(a)); }), ...more });

/** A dog of about 25 kilos. Its joints: Hips is the body, Head the head, the arms are the front legs, LeftToeBase the tail, RightToeBase the other end of the leash. */
function dog(level) {
  const who = thing('dog', {
    Hips: [0, 0.46, 0], Neck: [0, 0.52, 0.27], Head: [0, 0.6, 0.37],
    LeftArm: [0.07, 0.42, 0.22], LeftForeArm: [0.07, 0.24, 0.21], RightArm: [-0.07, 0.42, 0.22], RightForeArm: [-0.07, 0.24, 0.21],
    LeftUpLeg: [0.07, 0.44, -0.24], LeftLeg: [0.07, 0.26, -0.29], RightUpLeg: [-0.07, 0.44, -0.24], RightLeg: [-0.07, 0.26, -0.29],
    LeftToeBase: [0, 0.52, -0.33], RightToeBase: [0, 0.6, 0.3],
  });
  const c = new Cloth();
  const segs = level === 2 ? 5 : 8;
  const fur = { color: WHITE, part: PART.coat, piece: PIECE.always };
  const trunkRings = [[-0.35, 0.49, 0.03, 0.04], [-0.3, 0.475, 0.085, 0.095], [-0.12, 0.455, 0.088, 0.095], [0.1, 0.44, 0.1, 0.125], [0.24, 0.46, 0.09, 0.12], [0.31, 0.5, 0.05, 0.07]].filter((_, i) => level < 2 || i % 2 === 1 || i === 0);
  c.tube(trunkRings.map(([z, y, w, h]) => ring([0, y, z], RIGHT, UP, w, h, segs, { sure: J.Hips })), fur);
  c.tube([[0.24, 0.5, 0.07, 0.085, J.Hips], [0.33, 0.58, 0.055, 0.065, J.Neck], [0.38, 0.63, 0.055, 0.055, J.Head]].map(([z, y, w, h, sure]) => ring([0, y, z], RIGHT, unit([0, 0.75, -0.65]), w, h, segs, { sure })), fur);
  c.tube([[0.33, 0.655, 0.03, 0.03], [0.36, 0.66, 0.062, 0.062], [0.44, 0.65, 0.055, 0.052], [0.47, 0.632, 0.034, 0.034], [0.55, 0.622, 0.027, 0.026]].filter((_, i) => level < 2 || i !== 2).map(([z, y, w, h]) => ring([0, y, z], RIGHT, UP, w, h, segs, { sure: J.Head })), { ...fur, close: true });
  c.box([0, 0.635, 0.552], RIGHT, UP, FRONT, [0.03, 0.022, 0.02], { c: [0.01, 0.01, 0.01], part: PART.keep, piece: PIECE.always, sure: J.Head });
  for (const s of [-1, 1]) {
    c.box([0.062 * s, 0.655, 0.365], unit([1, 0.25 * s, 0]), UP, FRONT, [0.018, 0.1, 0.055], { c: [0.7, 0.7, 0.7], part: PART.coat, piece: PIECE.always, sure: J.Head });
    if (level < 2) c.box([0.034 * s, 0.668, 0.462], RIGHT, UP, FRONT, [0.013, 0.012, 0.01], { c: [0.01, 0.01, 0.01], part: PART.keep, piece: PIECE.always, sure: J.Head });
    const side = s > 0 ? 'Left' : 'Right';
    const leg = (up, down, line) => c.tube(line.map(([y, z, w, h], i) => ring([0.07 * s, y, z], RIGHT, FRONT, w, h, level === 2 ? 4 : 6, { sure: i < 2 ? J[up] : J[down], dark: y < 0.08 ? 0.85 : 1 })), { ...fur, close: true });
    leg(`${side}Arm`, `${side}ForeArm`, [[0.46, 0.22, 0.045, 0.06], [0.27, 0.21, 0.028, 0.032], [0.22, 0.21, 0.025, 0.028], [0.04, 0.215, 0.022, 0.024], [0.035, 0.235, 0.03, 0.045], [0.0, 0.24, 0.03, 0.045]].filter((_, i) => level < 2 || i !== 3));
    leg(`${side}UpLeg`, `${side}Leg`, [[0.48, -0.24, 0.05, 0.085], [0.29, -0.265, 0.032, 0.045], [0.24, -0.3, 0.024, 0.03], [0.05, -0.285, 0.021, 0.024], [0.035, -0.265, 0.029, 0.045], [0.0, -0.26, 0.029, 0.045]].filter((_, i) => level < 2 || i !== 3));
  }
  c.tube([[0, 0.52, -0.32, 0.026], [0, 0.56, -0.42, 0.024], [0, 0.63, -0.5, 0.02], [0, 0.7, -0.53, 0.008]].filter((_, i) => level < 2 || i % 2 === 0 || i === 3).map(([x, y, z, r]) => ring([x, y, z], RIGHT, UP, r, r, level === 2 ? 3 : 5, { sure: J.LeftToeBase })), fur);
  // A collar, and the leash up to the hand. Its last joint is where the hand is. Upright, or it would be flat from the side
  c.tube([[0.285, 0.565], [0.305, 0.578]].map(([z, y]) => ring([0, y, z], RIGHT, unit([0, 0.75, -0.65]), 0.068, 0.076, segs, { sure: J.Neck })), { color: WHITE, part: PART.hat, piece: PIECE.always });
  c.tube(steps(0, 1, level === 2 ? 1 : 3).map((t) => ring([0, 0.6 - 0.09 * Math.sin(t * Math.PI), 0.3], RIGHT, UP, 0.011, 0.011, 3)), { color: WHITE, part: PART.hat, piece: PIECE.bag });
  const n = c.points.length / 1;
  const cuts = level === 2 ? 2 : 4;
  c.points.slice(n - cuts * 3).forEach((q, i) => { const t = Math.floor(i / 3) / (cuts - 1); q.w = [[J.RightToeBase, t], [J.Neck, 1 - t]]; });
  for (const q of c.points) q.w ??= [[q.sure, 1]];
  return { ...who, mesh: c };
}

/** A stroller, its handle at the height of the hands. Somebody small is asleep in it, under a blanket. */
function stroller(level) {
  const who = thing('stroller', { Hips: [0, 0.5, 0] });
  const c = new Cloth();
  const at = { piece: PIECE.always, sure: J.Hips };
  const metal = { c: [0.05, 0.055, 0.06], part: PART.keep, ...at };
  const bar = (a, b, w) => { const way = unit(sub(b, a)); const x = unit(cross(way, Math.abs(way[0]) > 0.9 ? UP : RIGHT)); c.box(add(a, sub(b, a), 0.5), x, way, cross(x, way), [w, Math.hypot(...sub(b, a)), w], metal); };
  for (const s of [-1, 1]) {
    bar([0.23 * s, 1.0, -0.42], [0.21 * s, 0.13, 0.32], 0.026);
    bar([0.2 * s, 0.62, -0.08], [0.23 * s, 0.13, -0.3], 0.024);
    for (const [z, r] of [[0.34, 0.1], [-0.3, 0.13]]) c.tube([[0, 0.3], [0.002, 1], [0.034, 1], [0.036, 0.3]].filter((_, i) => level < 2 || i === 1 || i === 2).map(([x, k]) => ring([0.235 * s + x - 0.018, r, z], UP, FRONT, r * k, r * k, level === 2 ? 6 : 10, { sure: J.Hips })), { color: [0.03, 0.03, 0.032], part: PART.keep, piece: PIECE.always });
  }
  bar([-0.24, 1.0, -0.42], [0.24, 1.0, -0.42], 0.03);
  // Seat, blanket and hood
  const box = (center, y, z, size, g, part = PART.coat) => c.box(center, RIGHT, y, z, size, { c: [g, g, g], part, ...at });
  box([0, 0.42, 0.08], unit([0, 1, 0.1]), unit([0, -0.1, 1]), [0.4, 0.2, 0.52], 0.8);
  box([0, 0.62, -0.16], unit([0, 0.9, -0.4]), unit([0, 0.4, 0.9]), [0.4, 0.5, 0.07], 0.75);
  c.tube([[0.2, 0.02], [0.17, 0.09], [0.1, 0.13], [0.02, 0.15]].map(([r, up], i) => ring([0, 0.53 + up * 0.7, 0.06 + i * 0.02], RIGHT, FRONT, r * 0.95, r * 1.25, level === 2 ? 5 : 9, { sure: J.Hips })), { color: WHITE, part: PART.hat, piece: PIECE.always, close: true });
  c.tube([[0.72, 0.02], [0.75, 0.06], [0.8, 0.03]].map(([y, r], i) => ring([0, y, -0.1 - i * 0.01], RIGHT, FRONT, r + 0.012, r + 0.012, level === 2 ? 5 : 8, { sure: J.Hips })), { color: [0.62, 0.42, 0.32], part: PART.keep, piece: PIECE.always, close: true });
  const arcs = level === 2 ? 3 : 6;
  c.tube(steps(-1.25, 0.8, arcs).map((a) => { const [y, z] = [Math.cos(a), Math.sin(a)]; return { center: [0, 0.7, -0.2], right: RIGHT, front: unit([0, y, z]), radii: [0.215, 0.29, 0.31, 0.29, 0.215, 0.001, 0.001, 0.001], sure: J.Hips }; }), { color: WHITE, part: PART.coat, piece: PIECE.always });
  for (const q of c.points) q.w ??= [[q.sure, 1]];
  return { ...who, mesh: c };
}

// ---------------------------------------------------------------- how they move

/** World turns of all joints for local ones. */
const unroll = (turns) => { const w = []; turns.forEach((q, k) => w.push(PARENTS[k] < 0 ? q : qmul(w[PARENTS[k]], q))); return w; };

class Poser {
  constructor(who) {
    this.who = who;
    this.rest = unroll(who.rest);
    /** Which way each bone points in the model as it was drawn. */
    this.points = JOINTS.map((_, k) => { const c = PARENTS.indexOf(k); if (c < 0) return k === J.Head ? UP : PARENTS[k] === J.LeftForeArm || PARENTS[k] === J.RightForeArm ? unit(sub(who.joint[k], who.joint[PARENTS[k]])) : FRONT; return unit(sub(who.joint[c], who.joint[k])); });
  }
  read(name, frames) {
    const { j, list } = readGlb(join(MODELS, 'anims', `${name}.glb`));
    const tracks = {};
    let seconds = 0;
    for (const { target, sampler } of j.animations[0].channels) {
      const s = j.animations[0].samplers[sampler];
      const t = list(s.input);
      seconds = Math.max(seconds, t[t.length - 1]);
      (tracks[j.nodes[target.node].name.replace(/^mixamorig:?/i, '')] ??= {})[target.path] = { t, v: list(s.output) };
    }
    const at = ({ t, v }, when, n) => {
      let k = 0;
      while (k < t.length - 2 && t[k + 1] <= when) k++;
      const f = clamp((when - t[k]) / Math.max(1e-6, t[k + 1] - t[k]), 0, 1);
      const [a, b] = [v.slice(k * n, k * n + n), v.slice((k + 1) * n, (k + 1) * n + n)];
      const s = n === 4 && a.reduce((m, x, i) => m + x * b[i], 0) < 0 ? -1 : 1;
      const r = [...a].map((x, i) => lerp(x, b[i] * s, f));
      const l = n === 4 ? Math.hypot(...r) : 1;
      return r.map((x) => x / l);
    };
    return {
      seconds,
      poses: Array.from({ length: frames }, (_, f) => {
        const when = (f / frames) * seconds;
        return { turns: JOINTS.map((n, k) => (tracks[n]?.rotation ? at(tracks[n].rotation, when, 4) : who0.rest[k])), hips: [0, tracks.Hips.translation ? at(tracks.Hips.translation, when, 3)[1] / who0.joint[0][1] : 1, 0] };
      }),
    };
  }
  /** Points a bone in a direction (x left, y up, z forward), rolled around itself by `roll`. */
  aim(pose, name, way, roll = 0) {
    const k = J[name];
    const world = unroll(pose.turns);
    const now = qmul(qmul(about(way, roll), between(this.points[k], way)), this.rest[k]);
    pose.turns[k] = qmul(qinv(world[PARENTS[k]]), now);
  }
  /** Turns a joint further around an axis of the world. */
  turn(pose, name, axis, angle) {
    const k = J[name];
    const world = unroll(pose.turns);
    pose.turns[k] = qmul(qinv(PARENTS[k] < 0 ? [0, 0, 0, 1] : world[PARENTS[k]]), qmul(about(axis, angle), world[k]));
  }
  /** Where the joints are. */
  where(pose) {
    const world = unroll(pose.turns);
    const at = [];
    JOINTS.forEach((_, k) => { const p = PARENTS[k]; const o = [...this.who.bones.at.subarray(k * 3, k * 3 + 3)]; at.push(p < 0 ? [0, pose.hips[1] * o[1], o[2]] : add(at[p], qrot(world[p], o))); });
    return at;
  }
}
const copy = ({ turns, hips }) => ({ turns: turns.map((q) => [...q]), hips: [...hips] });
let who0;

function poses(people) {
  who0 = people.ped_m3;
  const P = new Poser(who0);
  const clips = {};
  const low = (pose) => { const at = P.where(pose); return Math.min(at[J.LeftToeBase][1] - who0.joint[J.LeftToeBase][1], at[J.RightToeBase][1] - who0.joint[J.RightToeBase][1], at[J.LeftFoot][1] - who0.joint[J.LeftFoot][1], at[J.RightFoot][1] - who0.joint[J.RightFoot][1]); };
  /** The hips as high as the lower foot asks for. */
  const stand = (pose, down = 0) => { pose.hips[1] -= (low(pose) + down) / who0.joint[0][1]; return pose; };
  /** Arms closer to the body than the recordings have them, whose people were thinner than their models. */
  const closer = (pose, by) => { P.turn(pose, 'LeftArm', FRONT, -by); P.turn(pose, 'RightArm', FRONT, by); return pose; };
  const keep = (name, list, seconds, pace = 0) => (clips[name] = { poses: list, seconds, pace });

  // ---- going
  const walk = P.read('walk', 32);
  const jog = P.read('jog', 20);
  const idle = P.read('idle', 40);
  /** How fast the ground goes by under the standing foot, for legs of one meter. */
  const paceOf = ({ poses: list, seconds }) => {
    const speeds = [];
    const dt = seconds / list.length;
    list.forEach((pose, f) => {
      const [a, b] = [P.where(pose), P.where(list[(f + 1) % list.length])];
      for (const side of ['Left', 'Right']) {
        const [k, up] = [J[`${side}ToeBase`], who0.joint[J[`${side}ToeBase`]][1]];
        if (a[k][1] - up < 0.02 && b[k][1] - up < 0.02) speeds.push((a[k][2] - b[k][2]) / dt);
      }
    });
    return middle(speeds) / who0.joint[0][1];
  };
  walk.poses.forEach((p) => { closer(p, 0.15); });
  jog.poses.forEach((p) => closer(p, 0.08));
  idle.poses.forEach((p) => { closer(p, 0.17); stand(p); });
  keep('walk', walk.poses, walk.seconds, paceOf(walk));
  keep('jog', jog.poses, jog.seconds, paceOf(jog));
  keep('stand', idle.poses, idle.seconds);

  // ---- arms for standing and walking alike: only the joints from the neck to the hands count
  const base = copy(idle.poses[0]);
  const arms = (name, seconds, frames, set) => keep(name, Array.from({ length: frames }, (_, f) => { const p = copy(base); set(p, (f / frames) * 2 * Math.PI); return p; }), seconds);
  const look = (p, down, side = 0) => { P.turn(p, 'Neck', RIGHT, down * 0.4); P.turn(p, 'Head', RIGHT, down * 0.6); P.turn(p, 'Head', UP, side); };
  // A phone in the right hand, now and then a thumb's worth of movement
  arms('phone', 5, 8, (p, a) => {
    P.aim(p, 'RightArm', unit([-0.18, -0.95, 0.22]));
    P.aim(p, 'RightForeArm', unit([0.42, 0.36 + 0.02 * Math.sin(a), 0.83]), 1.15);
    P.aim(p, 'RightHand', unit([0.4, 0.45, 0.8]), 1.35);
    look(p, 0.42 + 0.03 * Math.sin(a * 2), -0.06);
  });
  arms('call', 7, 8, (p, a) => {
    P.aim(p, 'RightArm', unit([-0.52, -0.8, 0.3]));
    P.aim(p, 'RightForeArm', unit([0.3, 0.93, 0.22]), 0.6);
    P.aim(p, 'RightHand', unit([0.35, 0.9, 0.1]), 0.9);
    look(p, 0.06 + 0.05 * Math.sin(a), -0.12 + 0.12 * Math.sin(a));
  });
  // Both hands on a bar in front, for a stroller
  arms('push', 4, 1, (p) => {
    for (const [side, s] of sides) {
      P.aim(p, `${side}Arm`, unit([0.2 * s, -0.9, 0.38]));
      P.aim(p, `${side}ForeArm`, unit([-0.12 * s, -0.12, 0.98]), s * 0.3);
      P.aim(p, `${side}Hand`, unit([-0.1 * s, -0.1, 0.99]), s * 0.2);
    }
    look(p, 0.12);
  });
  arms('leash', 3, 6, (p, a) => {
    P.aim(p, 'LeftArm', unit([0.2, -0.93, 0.26 + 0.05 * Math.sin(a)]));
    P.aim(p, 'LeftForeArm', unit([0.05, -0.55, 0.83 + 0.05 * Math.sin(a)]), 0.2);
    P.aim(p, 'LeftHand', unit([0.02, -0.5, 0.86]), 0.2);
  });
  arms('pockets', 6, 1, (p) => {
    for (const [side, s] of sides) {
      P.aim(p, `${side}Arm`, unit([0.34 * s, -0.92, -0.16]));
      P.aim(p, `${side}ForeArm`, unit([-0.3 * s, -0.83, 0.46]));
      P.aim(p, `${side}Hand`, unit([-0.42 * s, -0.8, 0.42]));
    }
    look(p, 0.1);
  });
  arms('crossed', 6, 1, (p) => {
    P.aim(p, 'LeftArm', unit([0.3, -0.88, 0.36]));
    P.aim(p, 'LeftForeArm', unit([-0.84, 0.16, 0.42]), 0.5);
    P.aim(p, 'LeftHand', unit([-0.8, 0.3, 0.2]), 0.5);
    P.aim(p, 'RightArm', unit([-0.3, -0.88, 0.32]));
    P.aim(p, 'RightForeArm', unit([0.86, 0.06, 0.48]), -0.5);
    P.aim(p, 'RightHand', unit([0.9, -0.1, 0.1]), -0.5);
  });
  // Something heavy in the right hand, which hardly swings
  arms('carry', 3, 4, (p, a) => {
    P.aim(p, 'RightArm', unit([-0.16, -0.98, 0.02 + 0.04 * Math.sin(a)]));
    P.aim(p, 'RightForeArm', unit([-0.03, -0.99, 0.1 + 0.05 * Math.sin(a)]));
    P.aim(p, 'RightHand', unit([0, -1, 0.04]));
  });
  // Talking with the hands
  arms('talk', 5.2, 24, (p, a) => {
    const [b, c] = [0.5 + 0.5 * Math.sin(a * 2), 0.5 + 0.5 * Math.sin(a * 3 + 1)];
    const on = smooth(-0.2, 0.5, Math.sin(a));
    P.aim(p, 'RightArm', unit([-0.22, -0.95, 0.1 + 0.28 * on]));
    P.aim(p, 'RightForeArm', unit([0.05 + 0.22 * b * on, lerp(-0.92, 0.15 + 0.3 * b, on), lerp(0.25, 0.85, on)]), 0.7 * on);
    P.aim(p, 'RightHand', unit([0.12 * b, lerp(-0.95, 0.25 + 0.4 * c, on), lerp(0.2, 0.8, on)]), 0.9 * on);
    const off = smooth(0.3, 0.9, Math.sin(a + 2.6));
    P.aim(p, 'LeftArm', unit([0.2, -0.95, 0.08 + 0.2 * off]));
    P.aim(p, 'LeftForeArm', unit([-0.05 - 0.15 * c * off, lerp(-0.94, -0.05 + 0.25 * c, off), lerp(0.22, 0.85, off)]), -0.7 * off);
    look(p, 0.05 + 0.08 * Math.sin(a * 2 + 1), 0.12 * Math.sin(a));
  });
  arms('listen', 6.4, 12, (p, a) => look(p, 0.03 + 0.06 * Math.max(0, Math.sin(a * 3)), 0.1 * Math.sin(a)));

  // ---- sitting on a bench 45 cm high, hands on the lap
  const sit = (name, frames, seconds, set) => keep(name, Array.from({ length: frames }, (_, f) => {
    const a = (f / frames) * 2 * Math.PI;
    const p = copy(base);
    P.turn(p, 'Spine', RIGHT, 0.05);
    for (const [side, s] of sides) {
      P.aim(p, `${side}UpLeg`, unit([0.13 * s, -0.06, 1]));
      P.aim(p, `${side}Leg`, unit([0.03 * s, -1, 0.12]));
      P.aim(p, `${side}Foot`, unit([0.05 * s, -0.55, 0.83]));
      P.aim(p, `${side}Arm`, unit([0.24 * s, -0.95, 0.2]));
      P.aim(p, `${side}ForeArm`, unit([-0.28 * s, -0.36, 0.88]), 0.5 * s);
      P.aim(p, `${side}Hand`, unit([-0.4 * s, -0.25, 0.87]), 0.6 * s);
    }
    set?.(p, a);
    return stand(p);
  }), seconds);
  sit('sit', 10, 8, (p, a) => { P.turn(p, 'Spine2', RIGHT, 0.015 * Math.sin(a * 2)); look(p, 0.05, 0.35 * Math.sin(a)); });
  sit('sitPhone', 6, 6, (p, a) => {
    P.turn(p, 'Spine1', RIGHT, 0.12);
    P.aim(p, 'RightArm', unit([-0.2, -0.93, 0.3]));
    P.aim(p, 'RightForeArm', unit([0.42, 0.25, 0.86]), 1.15);
    P.aim(p, 'RightHand', unit([0.4, 0.4, 0.82]), 1.35);
    look(p, 0.5 + 0.03 * Math.sin(a), -0.05);
  });
  return clips;
}

// ---------------------------------------------------------------- writing it all down

class File {
  parts = [];
  size = 0;
  add(list) {
    const pad = (4 - (this.size % 4)) % 4;
    if (pad) { this.parts.push(Buffer.alloc(pad)); this.size += pad; }
    const at = this.size;
    this.parts.push(Buffer.from(list.buffer, list.byteOffset, list.byteLength));
    this.size += list.byteLength;
    return at;
  }
  save(path, head) {
    const text = Buffer.from(JSON.stringify(head));
    const start = Buffer.alloc(4);
    const full = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, 32)]);
    start.writeUInt32LE(full.length);
    writeFileSync(path, Buffer.concat([start, full, ...this.parts]));
    return 4 + full.length + this.size;
  }
}

/** One mesh, 20 bytes a point. */
function store(file, { points, index }) {
  const n = points.length;
  const place = new Int16Array(n * 3);
  const rest = new Uint8Array(n * 14);
  points.forEach((q, i) => {
    q.p.forEach((v, k) => (place[i * 3 + k] = Math.round((v / G.REACH) * 32767)));
    const o = i * 14;
    q.n.forEach((v, k) => (rest[o + k] = Math.round(v * 127) & 255));
    q.c.forEach((v, k) => (rest[o + 3 + k] = Math.round(clamp(v, 0, 1) ** (1 / 2.2) * 255)));
    const w = q.w.slice(0, 3);
    const all = w.reduce((a, [, s]) => a + s, 0);
    const share = w.map(([, s]) => Math.round((s / all) * 255));
    for (let k = 0; k < 3; k++) rest[o + 6 + k] = w[k]?.[0] ?? 0;
    rest[o + 9] = share[0];
    rest[o + 10] = Math.min(share[1] ?? 0, 255 - share[0]);
    rest[o + 11] = q.piece;
    rest[o + 12] = q.part;
    rest[o + 13] = Math.round(clamp(q.girth ?? 0, 0, 1) * 255);
  });
  return { points: n, corners: index.length, place: file.add(place), rest: file.add(rest), index: file.add(Uint16Array.from(index)) };
}

export async function make() {
  const people = Object.fromEntries(LOOKS.map((id) => [id, readPerson(id)]));
  for (const who of Object.values(people)) sort(who);
  const [far, close] = [new File(), new File()];
  const clips = Object.entries(poses(people)).map(([name, { poses: list, seconds, pace }]) => ({
    name, frames: list.length, seconds: Number(seconds.toFixed(3)), pace: Number(pace.toFixed(4)),
    turns: far.add(Int16Array.from(list.flatMap((p) => p.turns.flat().map((v) => Math.round(v * 32767))))),
    hips: far.add(Int16Array.from(list.flatMap((p) => p.hips.map((v) => Math.round(v * 16384))))),
  }));
  const hex = (c) => `#${c.map((v) => Math.round(clamp(v, 0, 1) ** (1 / 2.2) * 255).toString(16).padStart(2, '0')).join('')}`;
  const [looks, fine, made] = [[], [], {}];
  for (const id of LOOKS) {
    const who = people[id];
    const levels = [];
    for (const level of [1, 2]) levels.push(pack(await slim(who, level), wardrobe(who, level, people)));
    const best = wardrobe(who, 0, people);
    looks.push({
      id, top: Number(who.top.toFixed(4)), at: [...who.bones.at].map((v) => Number(v.toFixed(5))), unbind: far.add(who.bones.unbind),
      shirt: who.shirt ?? hex(who.means.shirt), pants: hex(who.means.pants), hair: hex(who.means.hair),
      means: [who.means.shirt, who.means.pants, who.means.hair].map((c) => Number(light(c).toFixed(4))), skin: who.skin.map((v) => Number(v.toFixed(4))), torso: who.torso,
      levels: levels.map((m) => store(far, m)),
    });
    const parts = Uint8Array.from(who.points.flatMap((q) => [q.piece, q.part, Math.round(q.girth * 255)]));
    fine.push({ id, ...store(close, pack({ points: [], index: [] }, best)), parts: close.add(parts), count: who.points.length });
    made[id] = { who, levels, best };
  }
  for (const build of [dog, stroller]) {
    const [near, away] = [build(1), build(2)];
    looks.push({
      id: near.id, top: 1, at: [...near.bones.at].map((v) => Number(v.toFixed(5))), unbind: far.add(near.bones.unbind), shirt: '#ffffff', pants: '#ffffff', hair: '#ffffff', means: [1, 1, 1], skin: [1, 1, 1], torso: [0, 0],
      levels: [near, away].map(({ mesh }) => store(far, pack({ points: [], index: [] }, mesh))),
    });
    made[near.id] = { who: near, levels: [near.mesh, away.mesh], best: near.mesh };
  }
  return { people, made, sizes: [far.save(join(MODELS, 'people/crowd.bin'), { clips, looks }), close.save(join(MODELS, 'people/crowd_close.bin'), { looks: fine })] };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { made, sizes } = await make();
  for (const [id, { levels, best }] of Object.entries(made)) console.log(id.padEnd(8), ...levels.map((m) => `${m.index.length / 3} triangles, ${m.points.length} points;`), `clothes up close ${best.index.length / 3}`);
  console.log('KB', sizes.map((s) => Math.round(s / 1024)).join(' and '));
}
rmSync(tmp, { recursive: true, force: true });
