/**
 * Looks at every basketball and tennis court, without a browser: whether grass comes through it, whether the ground around
 * it is where people walk, whether the light where games start lies level on open ground, and whether hoops, fences,
 * benches and lamps stand clear of the court next door.
 *
 *   npm run verify:courts          add -- --list for the numbers of each court
 *
 * What they look like and how a game goes on each of them is in scripts/court-tour.py.
 */
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-courts-'));
const out = join(tmp, 'courts.mjs');
buildSync({
  stdin: {
    contents: `
      export * from './src/data/courts';
      export { parkCourts, courtName, SPOT_RADIUS } from './src/game/parkSpots';
      export { getTerrainHeight, getTerrainGridLines } from './src/data/elevation';
      export { crossingAt } from './src/data/crossings';
      export { REVERE_CITY, getEffectiveRoadWidth } from './src/data/revereCity';
      export { registerSportsTerracePads } from './src/game/parksAndCourts';
      export { refineAroundCourts } from './src/game/courtGround';
      export { besideCourt, isInTheWay } from './src/game/courtCar';
      export { SpatialColliderGrid } from './src/game/spatialGrid';
      export { BufferAttribute, BufferGeometry } from 'three';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  logLevel: 'error',
  define: { 'import.meta.env': '{}' },
  loader: Object.fromEntries(['.jpg', '.png', '.webp', '.glb', '.hdr'].map((e) => [e, 'empty'])),
});
const G = await import(pathToFileURL(out).href);
rmSync(tmp, { recursive: true });

// The ground as it is drawn: flat between points 17 m apart, in finer pieces around courts, and finer still at crossings
G.registerSportsTerracePads();
const walked = G.getTerrainHeight;
const { meta, roads, buildings } = G.REVERE_CITY;
const { xs, zs } = G.getTerrainGridLines(1, meta.worldW / 2, meta.worldD / 2);
const nx = xs.length;
const h = new Float32Array(nx * zs.length);
for (let k = 0; k < h.length; k++) h[k] = walked(xs[k % nx], zs[Math.floor(k / nx)]);
const index = [];
for (let j = 0; j + 1 < zs.length; j++) for (let i = 0; i + 1 < nx; i++) {
  const a = j * nx + i;
  index.push(a, a + nx, a + 1, a + nx, a + nx + 1, a + 1);
}
const whole = new G.BufferGeometry();
for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]]) whole.setAttribute(name, new G.BufferAttribute(new Float32Array(h.length * size), size));
whole.setIndex(index);
const below = (lines, v) => lines.findLastIndex((l, i) => l <= v && i < lines.length - 1);
const coarse = (x, z) => {
  const [i, j] = [below(xs, x), below(zs, z)];
  const a = j * nx + i;
  const [u, v] = [(x - xs[i]) / (xs[i + 1] - xs[i]), (z - zs[j]) / (zs[j + 1] - zs[j])];
  return u + v <= 1 ? h[a] + (h[a + 1] - h[a]) * u + (h[a + nx] - h[a]) * v : h[a + nx + 1] + (h[a + nx] - h[a + nx + 1]) * (1 - u) + (h[a + 1] - h[a + nx + 1]) * (1 - v);
};
const ground = G.refineAroundCourts({ geometry: whole, heightAt: coarse }, xs, zs, h);
const drawn = (x, z) => (G.crossingAt(x, z) ? walked(x, z) : ground.heightAt(x, z));

const toLine = (x, z, [ax, az], [bx, bz]) => {
  const [ex, ez] = [bx - ax, bz - az];
  const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
  return Math.hypot(x - ax - ex * t, z - az - ez * t);
};
const toStreet = (x, z) => Math.min(...roads.map((r) => Math.min(...r.p.slice(1).map((p, i) => toLine(x, z, r.p[i], p))) - G.getEffectiveRoadWidth(r) / 2));
const toHouse = (x, z) =>
  Math.min(...buildings.map(({ p }) => {
    if (Math.abs(p[0][0] - x) > 200 || Math.abs(p[0][1] - z) > 200) return Infinity;
    let [inside, near] = [false, Infinity];
    p.forEach(([bx, bz], i) => {
      const [ax, az] = p[(i + p.length - 1) % p.length];
      near = Math.min(near, toLine(x, z, [ax, az], [bx, bz]));
      if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
    });
    return inside ? 0 : near;
  }));

const defs = [...G.REVERE_BASKETBALL_COURTS, ...G.REVERE_TENNIS_COURTS];
const games = G.parkCourts(G.REVERE_BASKETBALL_COURTS, G.REVERE_TENNIS_COURTS);
/** How far a spot is outside the paving of a court, 0 on it (m). */
const offPaving = (c, x, z) => {
  const [length, width] = G.slabOf(c);
  const [cos, sin, dx, dz] = [Math.cos(c.angle), Math.sin(c.angle), x - c.x, z - c.z];
  return Math.hypot(Math.max(0, Math.abs(dx * cos + dz * sin) - length / 2), Math.max(0, Math.abs(dz * cos - dx * sin) - width / 2));
};
const solids = G.courtSolids();
const failed = [];
const rows = {};
defs.forEach((c, n) => {
  const game = games[n];
  const name = G.courtName(game);
  const [length, width] = G.slabOf(c);
  const [cos, sin] = [Math.cos(c.angle), Math.sin(c.angle)];
  const at = (u, v) => [c.x + u * cos - v * sin, c.z + u * sin + v * cos];
  const top = walked(c.x, c.z) + 0.11;
  const say = (ok, what, how) => ok || failed.push(`${name}: ${what} (${how})`);

  let [high, low, off] = [-9, 9, 0];
  for (let u = -length / 2; u <= length / 2 + 0.01; u += 0.4) for (let v = -width / 2; v <= width / 2 + 0.01; v += 0.4) {
    const y = drawn(...at(u, v)) - top;
    [high, low] = [Math.max(high, y), Math.min(low, y)];
  }
  for (let u = -length / 2 - 8; u <= length / 2 + 8; u++) for (let v = -width / 2 - 8; v <= width / 2 + 8; v++) {
    const [x, z] = at(u, v);
    if (offPaving(c, x, z) > 0.3 && toStreet(x, z) > 2) off = Math.max(off, Math.abs(drawn(x, z) - walked(x, z)));
  }
  say(high < -0.04, 'the ground comes through the court', `${high.toFixed(2)} m over it`);
  say(low > -0.45, 'the court hangs in the air', `${-low.toFixed(2)} m over the ground`);
  say(off < 0.1, 'people around it do not stand on the ground', `off by ${off.toFixed(2)} m`);

  // The light where games start
  const ring = Array.from({ length: 24 }, (_, k) => [game.x + G.SPOT_RADIUS * Math.cos(k * 0.2618), game.z + G.SPOT_RADIUS * Math.sin(k * 0.2618)]);
  const heights = ring.map(([x, z]) => walked(x, z));
  const tilt = Math.max(...heights) - Math.min(...heights);
  const clear = Math.min(...solids.map(([a, b]) => toLine(game.x, game.z, a, b))) - G.SPOT_RADIUS;
  const street = toStreet(game.x, game.z) - G.SPOT_RADIUS;
  const house = toHouse(game.x, game.z) - G.SPOT_RADIUS;
  say(tilt < 0.06, 'the light lies on a slope', `${tilt.toFixed(2)} m from one side to the other`);
  say(Math.abs(heights[0] - top) < 0.25, 'the light lies on another level', `${(heights[0] - top).toFixed(2)} m`);
  say(ring.every(([x, z]) => defs.every((d) => offPaving(d, x, z) > 0)), 'the light lies on a court', '');
  say(clear > 0.4, 'something stands in the light', `${clear.toFixed(2)} m from it`);
  say(street > 1.5 && house > 0.6, 'the light is too close to a street or a house', `${street.toFixed(1)} and ${house.toFixed(1)} m`);

  // The court itself
  const rim = [];
  for (let u = -1; u <= 1; u += 0.25) for (let v = -1; v <= 1; v += 0.25) rim.push(at((u * length) / 2, (v * width) / 2));
  say(rim.every(([x, z]) => toStreet(x, z) > 0.5 && toHouse(x, z) > 0.3), 'the court is in a street or a house', '');
  for (const d of defs) if (d !== c) say(rim.every(([x, z]) => offPaving(d, x, z) > 0) || G.tennisNeighbors(c).includes(d), `it lies on top of ${d.name}`, '');
  rows[name] = { 'ground over it, m': +high.toFixed(2), 'drawn off by, m': +off.toFixed(2), 'light tilts, m': +tilt.toFixed(2), 'to something solid, m': +clear.toFixed(1), 'to a street, m': +street.toFixed(1), 'to a house, m': +Math.min(house, 99).toFixed(1) };
});

// A car left in the middle of a court has somewhere to go
const collider = new G.SpatialColliderGrid();
for (const { p } of buildings) {
  const [px, pz] = [p.map(([x]) => x), p.map(([, z]) => z)];
  collider.add({ minX: Math.min(...px), maxX: Math.max(...px), minZ: Math.min(...pz), maxZ: Math.max(...pz), pts: p });
}
for (const [a, b] of G.courtSolids()) collider.addBarrierSegment(...a, ...b);
for (const game of games) {
  const { x, z } = G.besideCourt(game, games, game.mid, collider);
  const far = Math.hypot(x - game.mid.x, z - game.mid.z);
  rows[G.courtName(game)]['a car is moved, m'] = Math.round(far);
  if (far > 45 || games.some((c) => G.isInTheWay(c, x, z)) || toHouse(x, z) < 1) failed.push(`${G.courtName(game)}: a car left there has nowhere to go (${far.toFixed(0)} m)`);
}

// What stands at one court is clear of the others, of streets and of houses
for (const own of defs) for (const [x, z] of G.solidsOf(own).flat()) {
  const where = `at ${x.toFixed(1)}, ${z.toFixed(1)}`;
  for (const d of defs) if (d !== own && offPaving(d, x, z) < 0.15) failed.push(`Something of ${own.name} stands on ${d.name} (${where})`);
  if (toStreet(x, z) < 0.6 || toHouse(x, z) < 0.3) failed.push(`Something of ${own.name} is ${toStreet(x, z).toFixed(1)} m from a street and ${toHouse(x, z).toFixed(1)} m from a house (${where})`);
}

if (process.argv.includes('--list') || failed.length) console.table(rows);
for (const f of failed) console.error(`FAILED  ${f}`);
console.log(`verify:courts ${failed.length ? 'FAILED' : 'PASSED'}: ${defs.length} courts`);
process.exit(failed.length ? 1 : 0);
