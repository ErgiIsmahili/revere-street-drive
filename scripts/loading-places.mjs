/**
 * Writes down what every street in the city looks like, in pieces small enough to load at once, so that the
 * loading screen can draw the place where the player is before the game itself has arrived.
 *
 *   node scripts/loading-places.mjs            part of `npm run build`; writes public/loading/places/
 *
 * public/loading/place.js reads these files and draws them. Everything comes from the game's own code, so a
 * house looks the same in the drawing as in the game. Squares of FAR meters hold walls, roofs, streets, poles
 * and the shape of the land; squares of NEAR meters hold doors, windows, steps and porches.
 *
 * A file is packed with gzip: how long the list of parts is (4 bytes), the list itself, then all numbers, two
 * bytes each. Lengths are in centimeters from the middle of the square, heights from sea level.
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, inflateSync } from 'node:zlib';
import { openCity } from './draw-houses.mjs';

const FAR = 320;
const NEAR = 160;
/** Meters from one measured height of the land to the next. */
const STEP = 4;
/** Faces smaller than this (m²) cannot be made out from the street. */
const SMALLEST = 0.12;

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public/loading/places');
const started = performance.now();
const city = await openCity(root);
const { G, buildings, curb } = city;
const { roads: streets, fences = [], railways, beaches, parks } = G.REVERE_CITY;
const land = G.getTerrainHeight;
// The ground under the courts is level in the game, and has to be before anything is measured
G.registerSportsTerracePads();

const squares = new Map();
const square = (size, x, z) => {
  const [i, j] = [Math.floor(x / size), Math.floor(z / size)];
  const key = `${size === FAR ? 'far' : 'near'}_${i}_${j}`;
  let s = squares.get(key);
  if (!s) squares.set(key, (s = { size, mx: (i + 0.5) * size, mz: (j + 0.5) * size, faces: [], lines: [], roads: [], poles: [], trees: [], cars: [], names: [] }));
  return s;
};

// ---------------------------------------------------------------- buildings

const srgb = (v) => (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
/** Five bits each of red, green and blue. The sixteenth bit marks glass, which is lit at night. */
const paint = ([r, g, b], glass) => {
  const five = (v) => Math.max(0, Math.min(31, Math.round(srgb(v) * 31)));
  return (glass ? 0x8000 : 0) | (five(r) << 10) | (five(g) << 5) | five(b);
};
const GLASS = new Set(['win', 'winBlind', 'winPair', 'winPicture', 'winSmall', 'winDark', 'shop', 'shopDoor', 'slider'].map((c) => G.CELLS[c]));

/** Notes down a face with its corners counterclockwise as seen from the front. */
function face(c, color, glass, detail) {
  const [u, v] = [[0, 1, 2].map((e) => c[2][e] - c[0][e]), [0, 1, 2].map((e) => c[3][e] - c[1][e])];
  const area = Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  if (area < SMALLEST) return;
  // Slats, sills and the undersides of roofs only show as a line, and the face beside them draws that already
  const [width, height] = [1, 3].map((k) => Math.hypot(...[0, 1, 2].map((e) => c[k][e] - c[0][e])));
  if (detail && (Math.min(width, height) < 0.09 || (u[2] * v[0] - u[0] * v[2]) / 2 < -0.9 * area)) return;
  const s = square(detail ? NEAR : FAR, (c[0][0] + c[2][0]) / 2, (c[0][2] + c[2][2]) / 2);
  s.faces.push([...c.flat(), paint(color, glass)]);
}

/** Reads faces out of a list of triangles. Two in a row that share an edge are one face. */
function faces({ positions: p, normals: n, uvs, colors, indices: ix }, { detail = false, atlas = false, glass = false, color = [0.6, 0.6, 0.58] } = {}) {
  const at = (i) => [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
  for (let t = 0; t < ix.length; t += 3) {
    const [a, b, c] = [ix[t], ix[t + 1], ix[t + 2]];
    const four = ix[t + 3] === a && ix[t + 4] === c;
    const d = four ? ix[t + 5] : c;
    if (four) t += 3;
    const [A, B, C, D] = [a, b, c, d].map(at);
    const [e, f] = [[0, 1, 2].map((k) => B[k] - A[k]), [0, 1, 2].map((k) => C[k] - A[k])];
    const out = (e[1] * f[2] - e[2] * f[1]) * n[a * 3] + (e[2] * f[0] - e[0] * f[2]) * n[a * 3 + 1] + (e[0] * f[1] - e[1] * f[0]) * n[a * 3 + 2];
    let pane = glass;
    if (atlas) {
      const [u, v] = [(uvs[a * 2] + uvs[c * 2]) / 2, (uvs[a * 2 + 1] + uvs[c * 2 + 1]) / 2];
      pane = GLASS.has(Math.floor((1 - v) * G.ROWS) * G.COLS + Math.floor(u * G.COLS));
    }
    face(out < 0 ? (four ? [D, C, B, A] : [C, B, A, A]) : [A, B, C, D], colors?.length ? colors.slice(a * 3, a * 3 + 3) : color, pane, detail);
  }
}

/** Rows of windows for a wall whose windows are only painted on. */
function windows(ax, az, bx, bz, foot, top) {
  const L = Math.hypot(bx - ax, bz - az);
  const [floors, across] = [Math.floor((top - foot) / 3.3), Math.floor((L - 0.8) / 2.9)];
  if (floors < 1 || across < 1) return;
  const [ux, uz] = [(bx - ax) / L, (bz - az) / L];
  const [nx, nz] = [-uz * 0.04, ux * 0.04];
  for (let f = 0; f < floors; f++) for (let k = 0; k < across; k++) {
    const mid = (L * (k + 0.5)) / across;
    const [s, e, y] = [mid - 0.75, mid + 0.75, foot + ((top - foot) * f) / floors + 1];
    const q = (t, h) => [ax + ux * t - nx, h, az + uz * t - nz];
    face([q(s, y), q(e, y), q(e, y + 1.5), q(s, y + 1.5)], [0.09, 0.13, 0.18], true, true);
  }
}

/** Corners in the order that puts the outside of each wall in front. */
const around = (p) => (p.reduce((t, a, i) => t + a[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * a[1], 0) < 0 ? p : [...p].reverse());

/** A building with a model of its own that only the game can draw: its outline, as high as it is. */
function shell(b, color) {
  const p = around(b.p);
  const { minY, avgY } = G.getFootprintElevationRange(p);
  const [foot, top] = [Math.min(minY, avgY) - 0.2, avgY + b.h];
  p.forEach(([ax, az], i) => {
    const [bx, bz] = p[(i + 1) % p.length];
    face([[ax, foot, az], [bx, foot, bz], [bx, top, bz], [ax, top, az]], color, false, false);
    windows(ax, az, bx, bz, avgY, top);
  });
  if (p.length === 4) face(p.map(([x, z]) => [x, top, z]), [0.24, 0.24, 0.25], false, false);
}

const standing = buildings.filter((b) => city.stands(b));
const site = city.siteOf(standing);
const count = {};
for (const b of standing) {
  const kind = city.kindOf(b);
  count[kind] = (count[kind] ?? 0) + 1;
  if (kind === 'school' && b.sc && G.SCHOOLS[b.sc]) {
    const { origin, angle } = G.SCHOOL_SITES[b.sc];
    const { shell: s, floor } = G.shapeSchool(b.sc, city.grid);
    const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
    for (const [slot, { pos, nor, uv, col, idx }] of Object.entries(s.bufs)) {
      const [positions, normals] = [[], []];
      for (let i = 0; i < pos.length; i += 3) {
        positions.push(origin[0] + pos[i] * cos - pos[i + 2] * sin, pos[i + 1] + floor, origin[1] + pos[i] * sin + pos[i + 2] * cos);
        normals.push(nor[i] * cos - nor[i + 2] * sin, nor[i + 1], nor[i] * sin + nor[i + 2] * cos);
      }
      const pane = slot === 'glass';
      faces({ positions, normals, uvs: uv, colors: pane || slot === 'art' ? [] : col, indices: idx }, { glass: pane, color: pane ? [0.09, 0.13, 0.18] : [0.5, 0.45, 0.4], detail: pane || slot === 'art' });
    }
    continue;
  }
  if (kind === 'own' || kind === 'school') {
    const c = b.rc ? new Array(3).fill(0).map((_, k) => (((b.rc >> (16 - 8 * k)) & 255) / 255) ** 2.2) : [0.55, 0.5, 0.45];
    shell(b, c);
    continue;
  }
  const { bufs, cars } = city.draw(b, site);
  if (kind === 'large') {
    bufs.forEach((buf, i) => faces(buf, { detail: i > 2 }));
    const p = around(b.p);
    const { avgY } = G.getFootprintElevationRange(p);
    p.forEach(([ax, az], i) => windows(ax, az, ...p[(i + 1) % p.length], avgY, avgY + b.h));
  } else bufs.forEach((buf, i) => faces(buf, { detail: i === 3, atlas: i === 3 }));
  for (const [x, z, turn] of cars) square(FAR, x, z).cars.push([x, land(x, z), z, turn * 100]);
}

// ---------------------------------------------------------------- streets

const [CURB, WALK, MIDDLE, POWER, CABLE, FENCE, RAIL, PAINT, STEEL] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
const line = (a, b, kind) => square(FAR, (a[0] + b[0]) / 2, (a[2] + b[2]) / 2).lines.push([...a, ...b, kind]);

/** Points at most `most` meters apart along a line. */
function fine(p, most) {
  const at = [];
  for (let i = 1; i < p.length; i++) {
    const [[ax, az], [bx, bz]] = [p[i - 1], p[i]];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / most));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) at.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return at.filter((q, i) => !i || Math.hypot(q[0] - at[i - 1][0], q[1] - at[i - 1][1]) > 0.05);
}

for (const road of streets) {
  const p = fine(road.p, 8);
  if (p.length < 2) continue;
  G.measureFor(road);
  const half = G.getEffectiveRoadWidth(road) / 2;
  const { lanes, oneWay } = G.getRoadLaneSpec(road);
  const name = road.n ?? '';
  // Corners are shared, so that a bend has no gap
  const turn = p.map((_, i) => {
    const [a, b] = [p[Math.max(0, i - 1)], p[Math.min(p.length - 1, i + 1)]];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  });
  const y = p.map(([x, z]) => land(x, z) + 0.08);
  const side = (i, off, up = 0) => [p[i][0] + turn[i][0] * off, y[i] + up, p[i][1] + turn[i][1] * off];
  for (let i = 1; i < p.length; i++) {
    const { leftW, rightW } = G.getSegmentSidewalkWidths(road, turn[i][0]);
    const s = square(FAR, (p[i][0] + p[i - 1][0]) / 2, (p[i][1] + p[i - 1][1]) / 2);
    let k = s.names.indexOf(name);
    if (k < 0) k = s.names.push(name) - 1;
    s.roads.push([...side(i - 1, -half), ...side(i - 1, half), ...side(i, half), ...side(i, -half), leftW * 100, rightW * 100, k]);
    for (const [dir, walk] of [[-1, leftW], [1, rightW]]) {
      const open = (off) => [0.15, 0.5, 0.85].every((t) => {
        const [a, b] = [side(i - 1, dir * off), side(i, dir * off)];
        return curb(a[0] + (b[0] - a[0]) * t, a[2] + (b[2] - a[2]) * t) > off - half - 0.35;
      });
      if (open(half)) line(side(i - 1, dir * half), side(i, dir * half), CURB);
      if (walk > 0.4 && open(half + walk)) line(side(i - 1, dir * (half + walk), 0.14), side(i, dir * (half + walk), 0.14), WALK);
    }
    if (!oneWay && lanes > 1 && road.t < 2) line(side(i - 1, 0, 0.02), side(i, 0, 0.02), MIDDLE);
  }
  G.measureFor(null);
}
for (const p of railways) for (const off of [-0.72, 0.72]) {
  const q = fine(p, 12);
  for (let i = 1; i < q.length; i++) {
    const l = Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]);
    const [nx, nz] = [(-(q[i][1] - q[i - 1][1]) / l) * off, ((q[i][0] - q[i - 1][0]) / l) * off];
    line([q[i - 1][0] + nx, land(...q[i - 1]) + 0.2, q[i - 1][1] + nz], [q[i][0] + nx, land(...q[i]) + 0.2, q[i][1] + nz], RAIL);
  }
}
for (const { k: kind, h, p } of fences) {
  // The same fences that the game leaves out (buildAuditedFencesAndBarriers in cityBuilder.ts)
  if (p.length < 2 || G.isPlaygroundFence(p)) continue;
  const open = ([ax, az], [bx, bz]) => {
    const [mx, mz] = [(ax + bx) / 2, (az + bz) / 2];
    return G.onStadium(mx, mz) || (kind < 2 && (G.isNearBasketballCourt(mx, mz, 7.5) || G.isNearTennisCourt(mx, mz, 5.5) || G.cutsPlayground(ax, az, bx, bz)));
  };
  if (p.length === 2 ? open(p[0], p[1]) : p.slice(1).every((b, i) => open(p[i], b))) continue;
  const q = fine(p, 5);
  q.forEach(([x, z], i) => {
    const y = land(x, z);
    if (i && open(q[i - 1], [x, z])) return;
    line([x, y, z], [x, y + h, z], FENCE);
    if (i) line([q[i - 1][0], land(...q[i - 1]) + h, q[i - 1][1]], [x, y + h, z], FENCE);
  });
}

// ---------------------------------------------------------------- courts

const hex = (c) => [1, 3, 5].map((i) => (parseInt(c.slice(i, i + 2), 16) / 255) ** 2.2);
/** Draws on a court: x runs along it from its middle, z across, y up from the ground. */
function onCourt({ x: cx, z: cz, angle }) {
  const [cos, sin, y0] = [Math.cos(angle), Math.sin(angle), land(cx, cz)];
  const at = ([x, y, z]) => [cx + x * cos - z * sin, y0 + y, cz + x * sin + z * cos];
  return {
    floor: (x0, x1, z0, z1, y, color) => face([[x0, y, z1], [x1, y, z1], [x1, y, z0], [x0, y, z0]].map(at), color, false, false),
    both: (corners, color) => {
      face(corners.map(at), color, false, false);
      face([...corners].reverse().map(at), color, false, false);
    },
    path: (kind, ...p) => p.slice(1).forEach((b, i) => line(at(p[i]), at(b), kind)),
  };
}
const box = (x0, x1, z0, z1, y) => [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1], [x0, y, z0]];
const ring = (x, r, y, from = 0, to = 2) => Array.from({ length: 13 }, (_, i) => [x + Math.cos((from + ((to - from) * i) / 12) * Math.PI) * r, y, Math.sin((from + ((to - from) * i) / 12) * Math.PI) * r]);
for (const c of G.REVERE_BASKETBALL_COURTS) {
  const [L, W, k] = [c.length / 2, c.width / 2, onCourt(c)];
  k.floor(-L - 2.2, L + 2.2, -W - 1.3, W + 1.3, 0.1, hex(c.apronColor));
  k.floor(-L, L, -W, W, 0.12, hex(c.surfaceColor));
  k.path(PAINT, ...box(-L, L, -W, W, 0.13));
  k.path(PAINT, [0, 0.13, -W], [0, 0.13, W]);
  k.path(PAINT, ...ring(0, 1.8, 0.13));
  for (const s of [-1, 1]) {
    k.floor(Math.min(s * L, s * (L - 5.8)), Math.max(s * L, s * (L - 5.8)), -2.45, 2.45, 0.125, hex(c.keyColor));
    k.path(PAINT, [s * L, 0.13, -2.45], [s * (L - 5.8), 0.13, -2.45], [s * (L - 5.8), 0.13, 2.45], [s * L, 0.13, 2.45]);
    const [pole, board] = [s * (L + 0.78), s * (L - 1.22)];
    k.path(STEEL, [pole, 0.1, 0], [pole, 3.6, 0]);
    k.path(STEEL, [pole, 3.53, 0], [board, 3.53, 0]);
    k.path(STEEL, [pole, 2.7, 0], [s * (L - 0.4), 3.45, 0]);
    k.both([[board, 2.99, -0.92], [board, 2.99, 0.92], [board, 4.07, 0.92], [board, 4.07, -0.92]], [0.8, 0.8, 0.8]);
    k.path(STEEL, ...ring(s * (L - 1.58), 0.23, 3.16));
    // The fence behind the basket
    const [x, w] = [s * (L + 2.55), (W + 1.3) * 0.88];
    k.path(STEEL, [x, 3.48, -w], [x, 3.48, w]);
    for (let i = 0; i <= 8; i++) k.path(i % 2 ? FENCE : STEEL, [x, 0.05, -w + (w * i) / 4], [x, 3.48, -w + (w * i) / 4]);
  }
}
for (const c of G.REVERE_TENNIS_COURTS) {
  const [L, W, k] = [c.length / 2, c.width / 2, onCourt(c)];
  const [sl, sw] = [(c.slabLength ?? 31.6) / 2, (c.slabWidth ?? 15.8) / 2];
  k.floor(-sl, sl, -sw, sw, 0.08, hex('#3f6b4c'));
  k.floor(-L, L, -W, W, 0.1, hex('#3d6a94'));
  k.path(PAINT, ...box(-L, L, -W, W, 0.11));
  k.path(PAINT, ...box(-6.4, 6.4, -W + 1.37, W - 1.37, 0.11));
  k.path(PAINT, [-6.4, 0.11, 0], [6.4, 0.11, 0]);
  k.path(PAINT, [0, 1.07, -W - 0.3], [0, 1.07, W + 0.3]);
  for (const s of [-1, 1]) k.path(STEEL, [0, 0, s * (W + 0.3)], [0, 1.1, s * (W + 0.3)]);
  if (!c.id.startsWith('hill-park')) continue;
  const side = c.id === 'hill-park-tennis-1' ? -(sw - 0.35) : sw - 0.35;
  for (const x of [-sl * 0.72, 0, sl * 0.72]) k.path(STEEL, [x, 0, side], [x, 8.9, side], [x, 8.9, side - Math.sign(side) * 0.6]);
  for (const s of [-1, 1]) {
    const [x, w] = [s * (sl - 0.15), sw - 0.2];
    k.path(STEEL, [x, 3.09, -w], [x, 3.09, w]);
    for (let i = 0; i <= 8; i++) k.path(i % 2 ? FENCE : STEEL, [x, 0.05, -w + (w * i) / 4], [x, 3.09, -w + (w * i) / 4]);
  }
}

// ---------------------------------------------------------------- poles, wires and trees

const homes = new Map();
for (const b of buildings) {
  if (!b.ob || b.a === 6 || b.a === 9) continue;
  const key = `${Math.floor(b.ob[0] / 20)},${Math.floor(b.ob[1] / 20)}`;
  if (homes.has(key)) homes.get(key).push(b);
  else homes.set(key, [b]);
}
const poles = await G.placePoles(city.grid, { touches: (x, z, r) => site.blocked(x, z, r) }, homes, []);
poles.forEach((p, i) => {
  square(FAR, p.x, p.z).poles.push([p.x, p.y, p.z, p.ix * 100, p.iz * 100, (p.main ? 1 : 0) + (p.light ? 2 : 0) + (p.can ? 4 : 0)]);
  const next = poles[i + 1];
  if (!next || next.street !== p.street || Math.hypot(next.x - p.x, next.z - p.z) > 78) return;
  if ([0.1, 0.3, 0.5, 0.7, 0.9].some((t) => G.nearDeck(p.x + (next.x - p.x) * t, p.z + (next.z - p.z) * t))) return;
  const wire = (up, off, sag, kind) => {
    const d = Math.hypot(next.x - p.x, next.z - p.z);
    const at = (t) => [p.x + p.ix * off + (next.x + next.ix * off - p.x - p.ix * off) * t, p.y + up + (next.y - p.y) * t - 4 * t * (1 - t) * sag * d, p.z + p.iz * off + (next.z + next.iz * off - p.z - p.iz * off) * t];
    for (let k = 0; k < 6; k++) line(at(k / 6), at((k + 1) / 6), kind);
  };
  for (const off of p.main && next.main ? [-1.05, 0.42, 1.05] : [0]) wire(p.main ? 10.42 : 10.75, off, 0.012, POWER);
  wire(8.75, 0.2, 0.016, POWER);
  wire(6.75, 0.2, 0.018, CABLE);
  wire(6.43, 0.18, 0.021, CABLE);
});
// The lines from the nearest pole down to each house, to the corner that is closest
for (const list of homes.values()) for (const b of list) {
  const [cx, cz] = b.ob;
  const pole = poles.reduce((best, p) => (Math.abs(p.x - cx) < 34 && Math.abs(p.z - cz) < 34 && Math.hypot(p.x - cx, p.z - cz) < (best ? Math.hypot(best.x - cx, best.z - cz) : 34) ? p : best), null);
  if (!pole) continue;
  const foot = land(cx, cz);
  const corners = G.wireCorners.get(b) ?? b.p.map(([x, z]) => [x, foot + b.h - 0.6, z]);
  const [ex, ey, ez] = corners.reduce((m, n) => (Math.hypot(n[0] - pole.x, n[2] - pole.z) < Math.hypot(m[0] - pole.x, m[2] - pole.z) ? n : m));
  const d = Math.hypot(pole.x - ex, pole.z - ez);
  if (d > 31) continue;
  const top = Math.max(foot + 2.6, Math.min(foot + 6.6, ey));
  for (const [from, to, sag] of [[8.7, top, 0.03], [6.65, top - 0.3, 0.035]]) {
    const at = (t) => [pole.x + (ex - pole.x) * t, pole.y + from + (to - pole.y - from) * t - 4 * t * (1 - t) * sag * d, pole.z + (ez - pole.z) * t];
    for (let k = 0; k < 3; k++) line(at(k / 3), at((k + 1) / 3), POWER);
  }
}
for (const t of G.mappedTrees()) if (curb(t.x, t.z) > 0) square(FAR, t.x, t.z).trees.push([t.x, land(t.x, t.z), t.z, t.r * 100, t.evergreen ? 1 : 0]);

// ---------------------------------------------------------------- the land itself

const inside = (x, z, ring) => {
  let odd = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, az], [bx, bz]] = [ring[i], ring[j]];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) odd = !odd;
  }
  return odd;
};
const boxed = (rings) => rings.map((r) => ({ r, x0: Math.min(...r.map((p) => p[0])), x1: Math.max(...r.map((p) => p[0])), z0: Math.min(...r.map((p) => p[1])), z1: Math.max(...r.map((p) => p[1])) }));
const within = (list, x, z) => list.some((b) => x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1 && inside(x, z, b.r));
const [sand, green] = [boxed(beaches), boxed(parks)];
/** The picture the game's ground is painted from, which has one color for each kind of land. */
function coverMap() {
  const png = readFileSync(join(root, 'public/assets/ground/cover-map.png'));
  const [wide, bits] = [png.readUInt32BE(16), png[24]];
  const data = [];
  let colors;
  for (let at = 8; at < png.length; at += 12 + png.readUInt32BE(at)) {
    const [name, body] = [png.toString('latin1', at + 4, at + 8), png.subarray(at + 8, at + 8 + png.readUInt32BE(at))];
    if (name === 'PLTE') colors = body;
    if (name === 'IDAT') data.push(body);
  }
  if (png[25] !== 3) throw new Error('cover-map.png should have a list of colors');
  const raw = inflateSync(Buffer.concat(data));
  const line = Math.ceil((wide * bits) / 8);
  const rows = [];
  for (let y = 0; y * (line + 1) < raw.length; y++) {
    const [how, row, above] = [raw[y * (line + 1)], raw.subarray(y * (line + 1) + 1, (y + 1) * (line + 1)), rows[y - 1]];
    for (let i = 0; i < line; i++) {
      const [a, b, c] = [i ? row[i - 1] : 0, above?.[i] ?? 0, i && above ? above[i - 1] : 0];
      const p = a + b - c;
      const nearest = Math.abs(p - a) <= Math.abs(p - b) && Math.abs(p - a) <= Math.abs(p - c) ? a : Math.abs(p - b) <= Math.abs(p - c) ? b : c;
      row[i] += [0, a, b, (a + b) >> 1, nearest][how];
    }
    rows.push(row);
  }
  const { worldW, worldD } = G.REVERE_CITY.meta;
  return (x, z) => {
    const [i, j] = [((x / worldW + 0.5) * wide) | 0, ((z / worldD + 0.5) * rows.length) | 0];
    if (i < 0 || j < 0 || i >= wide || j >= rows.length) return [0, 255, 0];
    const k = (rows[j][(i * bits) >> 3] >> (8 - bits - ((i * bits) & 7))) & ((1 << bits) - 1);
    return colors.subarray(k * 3, k * 3 + 3);
  };
}
const cover = coverMap();
/** What the ground is made of: 0 yard, 1 paving, 2 water, 3 sand, 4 park, 5 salt marsh. */
function ground(x, z) {
  if (G.isOceanCoordinate(x, z)) return 2;
  if (G.lotAt(x, z) || G.isPavedYard(x, z)) return 1;
  const [r, g, b] = cover(x, z);
  if (r > 127 || within(sand, x, z)) return 3;
  if (b > 127) return 1;
  return g > 160 && r > 40 ? 5 : within(green, x, z) ? 4 : 0;
}

// ---------------------------------------------------------------- packing

/** The same kind of number from every item one after the other, which packs a lot better. */
function columns(items, middle) {
  const n = items.length;
  const wide = n ? items[0].length : 0;
  const data = new Int16Array(n * wide);
  for (let c = 0; c < wide; c++) for (let i = 0; i < n; i++) data[c * n + i] = middle(items[i], c);
  return data;
}

mkdirSync(out, { recursive: true });
for (const f of readdirSync(out)) if (f.endsWith('.bin')) rmSync(join(out, f));
let [bytes, most] = [0, 0];
for (const [key, s] of squares) {
  const far = s.size === FAR;
  const clip = (v) => Math.max(-32768, Math.min(32767, Math.round(v)));
  /** Points come first in every item: x, height and z, so many of them, then whatever else. */
  const points = (n) => (item, c) => (c >= n * 3 ? (item[c] > 32767 ? item[c] - 65536 : clip(item[c])) : clip((item[c] - (c % 3 === 0 ? s.mx : c % 3 === 2 ? s.mz : 0)) * 100));
  // Corners after the first are written as steps from it: small numbers, and the same ones over and over
  const step = (n) => (item, c) => (c >= 3 && c < n * 3 ? clip((item[c] - item[c % 3]) * 100) : points(n)(item, c));
  s.faces.sort((a, b) => a[0] - b[0]);
  const parts = { faces: columns(s.faces, step(4)) };
  const sizes = { faces: s.faces.length };
  if (far) {
    const n = FAR / STEP + 1;
    const [heights, kinds] = [new Int16Array(n * n), new Int16Array(n * n)];
    let before = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const [x, z] = [s.mx - FAR / 2 + i * STEP, s.mz - FAR / 2 + j * STEP];
      // Kept just under the streets, which are drawn on top
      const h = clip((land(x, z) - (curb(x, z) < 5 ? 0.22 : 0.06)) * 100);
      heights[j * n + i] = h - before;
      before = h;
      kinds[j * n + i] = ground(x + STEP / 2, z + STEP / 2);
    }
    Object.assign(parts, { heights, kinds, roads: columns(s.roads, points(4)), lines: columns(s.lines, points(2)), poles: columns(s.poles, points(1)), trees: columns(s.trees, points(1)), cars: columns(s.cars, points(1)) });
    for (const k of ['roads', 'lines', 'poles', 'trees', 'cars']) sizes[k] = s[k].length;
    sizes.heights = sizes.kinds = n * n;
  }
  const list = JSON.stringify({ x: s.mx, z: s.mz, step: STEP, names: far ? s.names : undefined, parts: Object.keys(parts).map((k) => [k, sizes[k], parts[k].length]) });
  const head = Buffer.from(list + ' '.repeat((4 - (Buffer.byteLength(list) % 4)) % 4));
  const size = Buffer.alloc(4);
  size.writeUInt32LE(head.length);
  const packed = gzipSync(Buffer.concat([size, head, ...Object.values(parts).map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength))]), { level: 9 });
  writeFileSync(join(out, `${key}.bin`), packed);
  bytes += packed.length;
  most = Math.max(most, packed.length);
}
// The colors they leave the factory in stand among code that only runs in a browser, so they are read, not run
const specs = readFileSync(join(root, 'src/game/carController.ts'), 'utf8');
const vehicles = Object.fromEntries(G.VEHICLES.map(({ id, kind }) => {
  const { length, width, view } = G.CAR_BODIES[id];
  const color = specs.match(new RegExp(`\\n  ${id}: \\{\\n    name: [^\\n]*\\n    bodyColor: (0x[0-9a-f]{6})`));
  if (!color) throw new Error(`No bodyColor for ${id} in carController.ts`);
  return [id, { kind, length, width, back: view?.back ?? 0, up: view?.up ?? 0, paint: Number(color[1]) }];
}));
writeFileSync(join(out, 'index.json'), JSON.stringify({ far: FAR, near: NEAR, squares: [...squares.keys()], vehicles }));
console.log(`${Object.values(count).reduce((a, b) => a + b)} buildings in ${squares.size} squares, ${(bytes / 1e6).toFixed(1)} MB, the biggest ${(most / 1024).toFixed(0)} KB, in ${((performance.now() - started) / 1000).toFixed(1)} s`);
// The game's loading helpers keep a message channel open, which would keep node waiting
process.exit(0);
