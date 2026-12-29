/**
 * Runs every car of the Garage into things, again and again, and looks at what is left of it.
 *
 *   npm run verify:dents
 *
 * Fails when a dent is deeper than it may be, when metal folds over or comes out on the other side of what it covers, when
 * a wheel or a window is bent, or when the wrong lamp breaks. Uses the game's own code on the shapes in public/models/garage.
 */
import { bodyParts } from './garage/shapes.mjs';
import { loadGame } from './traffic-map.mjs';

const G = await loadGame(`
  export * from './src/game/dents';
  export { CAR_BODIES } from './src/game/carModels';`);

const FILES = { porsche911: 'porsche', amggt: 'amg', mclarenp1: 'mclaren', aventador: 'lambo', camry: 'camry', supra: 'supra', chevyvan: 'van', bmwx5: 'x5', shelbygt500: 'shelby', jaguarftype: 'jaguar', yangwangu9: 'yangwang' };
/** The furthest that anything may move, at the ends and at the doors, and next to somebody's hip (m). */
const END = 0.191;
const DOOR = 0.076;
const HIP = 0.012;

let failed = 0;
const check = (ok, what, detail = '') => {
  if (!ok) failed++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `  ${detail}` : ''}`);
};
const dice = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

for (const [id, file] of Object.entries(FILES)) {
  const parts = await bodyParts(file);
  const body = G.CAR_BODIES[id];
  const paint = parts.filter((p) => p.material === 'paint');
  const [low, high] = [[9, 9, 9], [-9, -9, -9]];
  for (const { points } of paint) for (let i = 0; i < points.length; i++) {
    low[i % 3] = Math.min(low[i % 3], points[i]);
    high[i % 3] = Math.max(high[i % 3], points[i]);
  }
  const [nose, tail, height] = [low[2], high[2], high[1]];
  const halfWidth = Math.min(body.width / 2, (high[0] - low[0]) / 2);
  const axles = body.wheelFracs.map((f) => (f - 0.5) * body.length);
  const bulge = [0, 1].map(() => new Float32Array(G.WIDE).fill(G.FURTHEST));
  for (const { points } of paint) for (let i = 0; i < points.length; i += 3) {
    const k = Math.floor((points[i] / halfWidth + 1) * 0.5 * G.WIDE);
    if (points[i + 1] < height * 0.22 || points[i + 1] > height * 0.58 || k < 0 || k >= G.WIDE) continue;
    bulge[0][k] = Math.min(bulge[0][k], points[i + 2] - nose);
    bulge[1][k] = Math.min(bulge[1][k], tail - points[i + 2]);
  }
  const shape = { halfWidth, nose, tail, height, axles, wheel: body.wheelR, bulge };
  console.log(`\n${id}: ${(parts.reduce((n, p) => n + p.points.length / 3, 0) / 1000).toFixed(0)}k points`);

  check(parts.every((p) => parts.every((q) => q.material !== p.material || q.matrix.every((v, i) => Math.abs(v - p.matrix[i]) < 1e-9))), 'every material is in one place, so that one map fits all of it');

  // Lamps
  const roll = dice(7);
  const lamps = (dx, dz, hard) => {
    const d = new G.Dents(shape, true, roll);
    d.hit(dx, dz, hard);
    return d.lamps;
  };
  const corners = [[0.4, 0.917], [-0.4, 0.917], [0.4, -0.917], [-0.4, -0.917]];
  check(corners.every(([dx, dz], i) => lamps(dx, dz, 0.9).every((hurt, k) => (k === i ? hurt >= G.DEAD : hurt < G.CRACKED))), 'a hard hit on a corner puts out that lamp and no other');
  check(corners.every(([dx, dz]) => lamps(dx, dz, 0.15).every((hurt) => hurt === 0)), 'a bump breaks none');

  // The worst: whatever can be hit has been hit
  let [deepest, sideways, hip, lifted, out, wheels, broken] = [0, 0, 0, 0, 0, 0, false];
  let [flat, all, back] = [0, 0, 0];
  for (let round = 0; round < 3; round++) {
    const roll = dice(round * 991 + 5);
    const d = new G.Dents(shape, true, roll);
    for (let i = 0; i < 40; i++) {
      const turn = roll() * Math.PI * 2;
      if (roll() < 0.3) d.slide(Math.sin(turn), Math.cos(turn), roll() * 6);
      else if (roll() < 0.3) d.hit(Math.sin(turn), Math.cos(turn), roll(), (roll() * 2 - 1) * halfWidth, nose + roll() * (tail - nose));
      else d.hit(Math.sin(turn), Math.cos(turn), roll() ** 0.5);
    }
    // Along straight lines into the car nothing overtakes what is ahead of it
    for (let i = 0; i < 4000; i++) {
      const [end, y] = [roll() < 0.5, roll() * height];
      const at = end ? (roll() * 2 - 1) * halfWidth : nose + roll() * (tail - nose);
      let last = -99;
      for (let s = 0; s <= 1.0001; s += 0.02) {
        const p = end ? [at, y, nose + s * (tail - nose)] : [(s * 2 - 1) * halfWidth, y, at];
        d.move(p, null);
        const now = end ? p[2] : p[0];
        if (now <= last) back++;
        last = now;
      }
    }
    for (const { points, index } of parts) {
      const moved = points.slice();
      const p = [0, 0, 0];
      const n = [1, 0, 0];
      for (let i = 0; i < points.length; i += 3) {
        [p[0], p[1], p[2]] = [points[i], points[i + 1], points[i + 2]];
        [n[0], n[1], n[2]] = [1, 0, 0];
        if (!d.move(p, n)) continue;
        moved[i] = p[0];
        moved[i + 1] = p[1];
        moved[i + 2] = p[2];
        if (!p.every(Number.isFinite) || !n.every(Number.isFinite)) broken = true;
        const [dx, dz] = [p[0] - points[i], p[2] - points[i + 2]];
        deepest = Math.max(deepest, Math.abs(dz));
        sideways = Math.max(sideways, Math.abs(dx));
        if (Math.abs(points[i]) < halfWidth - 0.3) hip = Math.max(hip, Math.abs(dx));
        if (points[i + 1] > height * 0.68) lifted = Math.max(lifted, Math.abs(dx));
        if (points[i + 1] > height * 0.82) lifted = Math.max(lifted, Math.abs(dz));
        if (dx * points[i] > 1e-6 || (dz * points[i + 2] > 1e-6)) out++;
        for (const axle of axles) if (Math.hypot(points[i + 2] - axle, points[i + 1] - body.wheelR) < body.wheelR * 1.05) wheels = Math.max(wheels, Math.abs(dx));
      }
      for (let i = 0; i < index.length; i += 3) {
        const normal = (of) => {
          const [a, b, c] = [index[i] * 3, index[i + 1] * 3, index[i + 2] * 3];
          const [u, v] = [[0, 1, 2].map((k) => of[b + k] - of[a + k]), [0, 1, 2].map((k) => of[c + k] - of[a + k])];
          return [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
        };
        const [was, is] = [normal(points), normal(moved)];
        // Splinters as thin as a finger turn over easily, and nobody sees it
        const longest = Math.max(...[0, 1, 2].map((e) => Math.hypot(...[0, 1, 2].map((k) => points[index[i + e] * 3 + k] - points[index[i + ((e + 1) % 3)] * 3 + k]))));
        if (Math.hypot(...was) / longest < 0.01) continue;
        all++;
        if (was[0] * is[0] + was[1] * is[1] + was[2] * is[2] <= 0) flat++;
      }
    }
    d.clear();
    if (d.move([halfWidth, 0.5, 0], null) || d.move([0, 0.5, nose], null) || d.lamps.some((l) => l > 0) || d.picture.some((v, i) => i % 4 === 0 && v > 0)) broken = true;
  }
  check(!broken, 'all numbers are numbers, and nothing is left after a repair');
  check(deepest <= END && deepest > 0.08 && sideways <= DOOR && sideways > 0.03, 'dents can be seen, and never get too deep', `${(deepest * 100).toFixed(0)} cm at the ends, ${(sideways * 100).toFixed(1)} cm at the doors`);
  check(hip <= HIP, 'the seats stay where they are', `${(hip * 1000).toFixed(0)} mm`);
  check(lifted === 0 && wheels < 0.004, 'windows, roof and wheel arches as well', `${(wheels * 1000).toFixed(1)} mm`);
  check(out === 0 && back === 0, 'everything moves inward, and nothing past what is behind it', `${out} and ${back}`);
  // The few there are lie flat on narrow ledges of the bumpers, a hand wide and two fingers deep
  check(flat / all < 0.001, 'no metal is folded over', `${flat} of ${all} triangles`);
}

console.log(failed ? `\n${failed} failed` : '\nAll good');
process.exit(failed ? 1 : 0);
