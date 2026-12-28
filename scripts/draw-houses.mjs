/**
 * Draws the city's buildings with the game's own code, without a browser, and measures how close they come to
 * the street. Used by verify-houses.mjs, fit-houses.mjs and loading-places.mjs.
 */
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Stands in for three.js. The buildings are plain lists of numbers, so only colors and the roof shapes are
 * worked out here; textures, materials and the rest of the game are never used.
 */
const THREE_STUB = `
const linear = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
class Color {
  constructor(r = 1, g, b) {
    if (g !== undefined) return Object.assign(this, { r, g, b });
    const n = typeof r === 'string' ? parseInt(r.replace('#', ''), 16) : r;
    [this.r, this.g, this.b] = [16, 8, 0].map((s) => linear(((n >> s) & 255) / 255));
  }
}
class Vector2 { constructor(x = 0, y = 0) { this.x = x; this.y = y; } }
/** Ears cut off one by one. Good enough for roofs, which never reach past their outline. */
const triangulateShape = (pts) => {
  const left = pts.map((_, i) => i);
  const out = [];
  const side = (a, b, c) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
  const turn = Math.sign(pts.reduce((s, p, i) => s + p.x * pts[(i + 1) % pts.length].y - pts[(i + 1) % pts.length].x * p.y, 0)) || 1;
  while (left.length > 2) {
    const n = left.length;
    const k = left.findIndex((_, i) => {
      const [a, b, c] = [left[(i + n - 1) % n], left[i], left[(i + 1) % n]].map((j) => pts[j]);
      return side(a, b, c) * turn > 0 && !left.some((j) => pts[j] !== a && pts[j] !== b && pts[j] !== c && side(a, b, pts[j]) * turn >= 0 && side(b, c, pts[j]) * turn >= 0 && side(c, a, pts[j]) * turn >= 0);
    });
    if (k < 0) break;
    out.push([left[(k + n - 1) % n], left[k], left[(k + 1) % n]]);
    left.splice(k, 1);
  }
  return out;
};
const known = { Color, Vector2, ShapeUtils: { triangulateShape }, __esModule: undefined };
const nothing = new Proxy(function () {}, {
  get: (t, k) => (k === 'prototype' ? t.prototype : k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? undefined : nothing),
  apply: () => nothing,
  construct: () => ({}),
});
module.exports = Object.create(new Proxy({}, { get: (_, k) => (k in known ? known[k] : nothing) }));
`;

/** The game's planning code, bundled for node. */
async function loadGame(root) {
  const { build } = createRequire(import.meta.url)('esbuild'); // comes with vite
  const tmp = mkdtempSync(join(tmpdir(), 'revere-houses-'));
  const out = join(tmp, 'houses.mjs');
  await build({
    stdin: {
      contents: `
        export { REVERE_CITY, getEffectiveRoadWidth, getRoadLaneSpec, getSegmentSidewalkWidths, isOceanCoordinate } from './src/data/revereCity';
        export { getFootprintElevationRange, getTerrainHeight, measureFor } from './src/data/elevation';
        export { isGone } from './src/data/goneBuildings';
        export { SCHOOL_SITES, schoolToWorld } from './src/data/schoolSites';
        export { VEHICLES } from './src/data/vehicles';
        export { CAR_BODIES } from './src/game/carModels';
        export { nearDeck } from './src/data/crossings';
        export { shapeSchool, SCHOOLS } from './src/game/schoolBuildings';
        export { REVERE_BASKETBALL_COURTS, REVERE_TENNIS_COURTS, registerSportsTerracePads, isNearBasketballCourt, isNearTennisCourt } from './src/game/parksAndCourts';
        export { cutsPlayground, isPlaygroundFence } from './src/game/playgrounds';
        export { onStadium } from './src/game/stadiumField';
        export { mappedTrees } from './src/game/revereTrees';
        export { placePoles } from './src/game/revereUtilities';
        export { lotAt } from './src/game/lotData';
        export { RoadClearanceGrid, SpatialColliderGrid } from './src/game/spatialGrid';
        export { extraWalk } from './src/game/revereGround';
        export { CELLS, COLS, ROWS, HouseBuilder, drawOne, planHome, drivewayCars, houseBarrels, houseShrubs, isPavedYard, wireCorners } from './src/game/revereHouses';
        export { drawBlock } from './src/game/revereBlocks';
        export { appendBuildingArchitecture, createBuffers, isPlainBlock, isPlainHouse, pickFacadeStyle } from './src/game/cityBuilder';
        export { isBespokeStandaloneBrand } from './src/game/brandBuildings';
        export { isHeroLandmarkFootprint, isWalkablePlazaCanopyFootprint } from './src/game/heroLandmarks';
        export { isObstructingBlueLineCorridor } from './src/game/blueLine';`,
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
    plugins: [{
      name: 'no-screen',
      setup(b) {
        b.onResolve({ filter: /^three(\/|$)/ }, () => ({ path: 'three', namespace: 'stub' }));
        b.onLoad({ filter: /.*/, namespace: 'stub' }, () => ({ contents: THREE_STUB, loader: 'js' }));
      },
    }],
  });
  const game = await import(pathToFileURL(out).href);
  rmSync(tmp, { recursive: true, force: true });
  return game;
}

const empty = () => ({ positions: [], normals: [], uvs: [], colors: [], indices: [] });
const PARTS = ['wall', 'brick', 'roof', 'detail'];
export const where = (b) => `${b.n ?? b.ad ?? 'no address'} at ${(b.ob?.[0] ?? b.p[0][0]).toFixed(0)}, ${(b.ob?.[1] ?? b.p[0][1]).toFixed(0)}`;

export async function openCity(root = join(dirname(fileURLToPath(import.meta.url)), '..')) {
  const G = await loadGame(root);
  const { buildings, roads: streets } = G.REVERE_CITY;
  const roads = new G.RoadClearanceGrid();
  const curb = (x, z) => roads.minCurbClearance(x, z);
  /** Buildings the game puts up at all, as in cityBuilder.ts. */
  const stands = (b) => b.a !== 9 && !G.isObstructingBlueLineCorridor(b.p) && !G.isWalkablePlazaCanopyFootprint(b);
  const kindOf = (b) =>
    G.isPlainHouse(b) ? 'home' : G.isPlainBlock(b) ? 'block' : G.isBespokeStandaloneBrand(b) || G.isHeroLandmarkFootprint(b) ? 'own' : b.bk === 'school' ? 'school' : 'large';

  /** Everything the game's planning asks about the ground around a building. */
  const siteOf = (list) => {
    const collider = new G.SpatialColliderGrid();
    for (const b of list) {
      const [xs, zs] = [b.p.map((p) => p[0]), b.p.map((p) => p[1])];
      collider.add({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), pts: b.p });
    }
    return {
      curb: (x, z) => curb(x, z) - G.extraWalk(x, z, roads),
      blocked: (x, z, r) => collider.touches(x, z, r),
      street: curb,
    };
  };

  /** Plans a home or block, then draws it from what was heard while planning, as the game does. */
  const drawPlain = (b, site, blocks, extras) => {
    const heard = [];
    const planner = new G.HouseBuilder(...PARTS.map(() => ({ ...empty(), off: true })));
    planner.planning = true;
    const note = (v) => (heard.push(Number(v)), v);
    const cars = G.drivewayCars.length;
    G.drawOne(planner, b, { curb: (x, z) => note(site.curb(x, z)), blocked: (x, z, r) => note(site.blocked(x, z, r)), street: (x, z) => note(site.street(x, z)) }, blocks, G.drawBlock);
    const bufs = PARTS.map(empty);
    let k = 0;
    const next = () => heard[k++];
    const builder = new G.HouseBuilder(...bufs);
    builder.extras = extras;
    G.drawOne(builder, b, { curb: next, blocked: () => next() === 1, street: next }, blocks, G.drawBlock);
    if (k !== heard.length) throw new Error(`${where(b)}: planning asked ${heard.length} questions, drawing ${k}`);
    return { bufs, cars: G.drivewayCars.slice(cars) };
  };

  /**
   * Everything drawn for a building: lists of corners, walls first, and the cars in its driveway. With `extras` set to 'with'
   * also its meters, air conditioners and other small things.
   */
  const draw = (b, site, extras = 'none') => {
    const kind = kindOf(b);
    if (kind !== 'large') return { ...drawPlain(b, site, new Set(kind === 'block' ? [b] : []), extras), walls: 2 };
    const bufs = Array.from({ length: 11 }, () => G.createBuffers(true));
    G.appendBuildingArchitecture(b, G.pickFacadeStyle(b), ...bufs);
    return { bufs, cars: [], walls: 1 };
  };

  /** Width of the sidewalk on this side of the nearest street. */
  const walkAt = (x, z) => {
    const near = roads.nearestRoad(x, z);
    if (!near) return 0;
    const { leftW, rightW } = G.getSegmentSidewalkWidths(streets[near.road], near.nx);
    return near.side === 1 ? rightW : leftW;
  };

  /** Points every half meter along an outline. */
  const around = (p, see) =>
    p.forEach((a, i) => {
      const c = p[(i + 1) % p.length];
      const n = Math.max(1, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) / 0.5));
      for (let k = 0; k < n; k++) see(a[0] + ((c[0] - a[0]) * k) / n, a[1] + ((c[1] - a[1]) * k) / n);
    });

  /**
   * How close a building comes to the pavement, in meters past the curb: anything it is made of, its walls,
   * its paving and its map outline. `onWalk` is how far the walls reach over the sidewalk, and `left` how much
   * of a sidewalk the steps and fences leave free.
   */
  const measure = (b, { bufs, cars, walls }) => {
    const m = { solid: 99, wall: 99, paving: 99, outline: 99, cars: 99, onWalk: 0, left: 99, spot: null };
    around(b.p, (x, z) => (m.outline = Math.min(m.outline, curb(x, z))));
    for (const [x, z, turn] of cars) for (const [s, t] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
      const [u, v] = [Math.sin(turn), Math.cos(turn)];
      m.cars = Math.min(m.cars, curb(x + u * 2.2 * s + v * 0.88 * t, z - v * 2.2 * s + u * 0.88 * t));
    }
    const [ox, oz] = b.ob ?? [b.p[0][0], b.p[0][1]];
    if (curb(ox, oz) > 14 && m.outline > 14) return m;
    bufs.forEach((buf, part) => {
      const p = buf.positions;
      const see = (x, y, z) => {
        const clear = curb(x, z);
        if (clear > 4.5) return;
        const above = y - G.getTerrainHeight(x, z);
        // Driveways and walks lie flat on the ground. They may cross the sidewalk and slip under the edge of the asphalt
        if (above < 0.15) return void (above > 0 && (m.paving = Math.min(m.paving, clear)));
        if (clear < m.solid) [m.solid, m.spot] = [clear, { x, z, above }];
        if (clear > 3.9) return;
        const walk = walkAt(x, z);
        if (part < walls) {
          m.wall = Math.min(m.wall, clear);
          m.onWalk = Math.max(m.onWalk, walk - clear);
        }
        if (above < 2.2 && walk > 0.9 && clear < walk) m.left = Math.min(m.left, clear);
      };
      for (let i = 0; i < buf.indices.length; i += 3) for (let e = 0; e < 3; e++) {
        const [a, c] = [buf.indices[i + e] * 3, buf.indices[i + ((e + 1) % 3)] * 3];
        const n = Math.max(1, Math.ceil(Math.hypot(p[c] - p[a], p[c + 2] - p[a + 2]) / 0.5));
        for (let k = 0; k < n; k++) see(p[a] + ((p[c] - p[a]) * k) / n, p[a + 1] + ((p[c + 1] - p[a + 1]) * k) / n, p[a + 2] + ((p[c + 2] - p[a + 2]) * k) / n);
      }
    });
    return m;
  };

  const nameAt = (x, z) => streets[roads.nearestRoad(x, z)?.road]?.n || 'a ramp';
  return { G, buildings, roads: streets, grid: roads, curb, walkAt, stands, kindOf, siteOf, draw, measure, around, nameAt };
}
