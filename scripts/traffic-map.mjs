/**
 * The streets as traffic sees them, for planning its trips (plan-traffic.mjs) and checking them (verify-traffic.mjs):
 * which street leads to which, where the game paints its stop lines, and which tracks come too close to each other
 * for two cars at once. Runs the game's own code, without a browser.
 */
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');

/** Stands in for three.js and the browser's drawing, which the code for lights and signs also uses. */
const THREE_STUB = `
const nothing = new Proxy(function () {}, {
  get: (t, k) => (k === 'prototype' ? t.prototype : k === Symbol.toPrimitive ? () => 0 : k === Symbol.iterator ? undefined : nothing),
  set: () => true, apply: () => nothing, construct: () => nothing,
});
globalThis.document ??= { createElement: () => nothing };
module.exports = Object.create(new Proxy({}, { get: () => nothing }));
`;

/** The game's own modules, bundled for node. `more` is anything else to export from them. */
export async function loadGame(more = '') {
  const { build } = createRequire(import.meta.url)('esbuild'); // comes with vite
  const tmp = mkdtempSync(join(tmpdir(), 'revere-traffic-'));
  const out = join(tmp, 'traffic.mjs');
  await build({
    stdin: {
      contents: `
        export { REVERE_CITY, REVERE_LANDMARKS } from './src/data/revereCity';
        export { joinStreets } from './src/game/streetNetwork';
        export { isUpperRoad, onDeck } from './src/data/crossings';
        export { RoadClearanceGrid, SpatialColliderGrid } from './src/game/spatialGrid';
        export { buildRevereTrafficAndSigns } from './src/game/trafficAndSigns';
        export * from './src/game/trafficTracks';
        export * from './src/game/lightCycle';
        ${more}`,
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

/** The game's lights and stop signs: `lines` has every line painted for one, and update(clock) switches the lights. */
export function lightsAndSigns(G) {
  const collider = new G.SpatialColliderGrid();
  for (const b of G.REVERE_CITY.buildings) {
    const [xs, zs] = [b.p.map((p) => p[0]), b.p.map((p) => p[1])];
    collider.add({ minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs), pts: b.p });
  }
  return G.buildRevereTrafficAndSigns({ add() {} }, new G.RoadClearanceGrid(), collider);
}

/** Pieces of street shorter than this (m), such as the gap between the two sides of a divided road, are part of the corner. */
const SHORT = 16;
/** Two streets make a corner of at least this size (m), and a bigger one where they are fast. */
const CORNER = 13;
const FAST_CORNER = 26;
/** From the stop line to a car's bumper. */
const SHORT_OF_LINE = 0.8;
/** Tracks are cut into blocks of about this length (m). Only one group of cars at a time may be in a block. */
const BLOCK = 5;
/** Middles of tracks closer than this (m) are too close for two cars side by side. */
const TOO_CLOSE = 2.4;

const pointKey = (p) => `${Math.round(p[0] * 10)},${Math.round(p[1] * 10)}`;

export class StreetMap {
  constructor(G, lines) {
    this.G = G;
    const { meta, roads } = G.REVERE_CITY;
    // Where the player's car has its nose at the barrier around the map (mapEnd.ts). Traffic stays inside too.
    this.limit = [meta.worldW / 2 - 16, meta.worldD / 2 - 16];
    this.ways = [];
    /** The ways that lead to and from each corner. */
    this.into = [];
    this.outOf = [];
    /** The faster street that is crossed there without meeting it, if any. */
    this.over = [];
    /** Points added to the map's streets where a street crosses a faster one without meeting it: [street, point it comes after, x, z]. */
    this.extra = [];
    this.layWays(this.cutCrossings(G.joinStreets(roads)));
    this.findStops(lines);
    this.findRooms();
    this.findTurns();
    // Tracks are made when first asked for
    this.tracks = [];
    this.clashes = [];
    this.made = new Map();
    this.cells = new Map();
    this.findOpen();
  }

  /**
   * In real life some streets pass over or under others, but here nearly all of that is flat. The slower street is cut
   * where it crosses the faster one, so that its cars can wait there for a gap.
   */
  cutCrossings(roads) {
    const cells = new Map();
    const segments = roads.flatMap((r, road) => r.p.slice(1).map((b, i) => ({ road, i, a: r.p[i], b })));
    segments.forEach((s) => {
      for (let x = Math.floor(Math.min(s.a[0], s.b[0]) / 50); x <= Math.floor(Math.max(s.a[0], s.b[0]) / 50); x++)
        for (let z = Math.floor(Math.min(s.a[1], s.b[1]) / 50); z <= Math.floor(Math.max(s.a[1], s.b[1]) / 50); z++) (cells.get(`${x},${z}`) ?? cells.set(`${x},${z}`, []).get(`${x},${z}`)).push(s);
    });
    const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
    const cuts = new Map();
    for (const list of cells.values()) for (const s of list) for (const o of list) {
      if (s.road >= o.road) continue;
      const [d1, d2, d3, d4] = [side(s.a, s.b, o.a), side(s.a, s.b, o.b), side(o.a, o.b, s.a), side(o.a, o.b, s.b)];
      if (d1 * d2 >= 0 || d3 * d4 >= 0 || [s.a, s.b].some((p) => [o.a, o.b].some((q) => pointKey(p) === pointKey(q)))) continue;
      const t = d3 / (d3 - d4);
      const p = [s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t].map((v) => Math.round(v * 10) / 10);
      if (this.G.onDeck(...p) && this.G.isUpperRoad(roads[s.road], ...p) !== this.G.isUpperRoad(roads[o.road], ...p)) continue;
      const [paceS, paceO] = [s, o].map((e) => this.G.layWay(0, roads[e.road], e.road, 0, 1).speed);
      const [slow, fast] = paceS < paceO || (paceS === paceO && roads[s.road].t > roads[o.road].t) ? [s, o] : [o, s];
      cuts.set(`${slow.road}:${pointKey(p)}`, { road: slow.road, after: slow.i, p, over: roads[fast.road] });
    }
    this.crossed = new Map();
    const out = roads.slice();
    for (const road of new Set([...cuts.values()].map((c) => c.road))) {
      const here = [...cuts.values()].filter((c) => c.road === road).sort((a, b) => a.after - b.after || Math.hypot(a.p[0] - roads[road].p[a.after][0], a.p[1] - roads[road].p[a.after][1]) - Math.hypot(b.p[0] - roads[road].p[b.after][0], b.p[1] - roads[road].p[b.after][1]));
      const points = [];
      roads[road].p.forEach((q, i) => {
        points.push(q);
        for (const c of here.filter((c) => c.after === i)) {
          points.push(c.p);
          this.extra.push([road, i, ...c.p]);
          this.crossed.set(pointKey(c.p), c.over);
        }
      });
      out[road] = { ...roads[road], p: points };
    }
    return out;
  }

  layWays(roads) {
    const uses = new Map();
    for (const r of roads) for (const p of r.p) uses.set(pointKey(p), (uses.get(pointKey(p)) ?? 0) + (this.crossed.has(pointKey(p)) ? 2 : 1));
    const ids = new Map();
    const cornerAt = (p) => {
      const k = pointKey(p);
      if (!ids.has(k)) {
        ids.set(k, this.into.length);
        this.into.push([]);
        this.outOf.push([]);
        this.over.push(this.crossed.get(k) ?? null);
      }
      return ids.get(k);
    };
    const inside = ([x, z]) => Math.abs(x) <= this.limit[0] && Math.abs(z) <= this.limit[1];
    roads.forEach((road, index) => {
      const add = (a, b) => {
        for (const [first, last] of road.ow ? [[a, b]] : [[a, b], [b, a]]) {
          const way = this.G.layWay(this.ways.length, road, index, first, last);
          Object.assign(way, { index, first, last, from: cornerAt(road.p[first]), to: cornerAt(road.p[last]), back: 0 });
          this.ways.push(way);
          this.outOf[way.from].push(way);
          this.into[way.to].push(way);
        }
      };
      let begin = 0;
      road.p.forEach((p, i) => {
        if (i === 0) return;
        if (!inside(p) || !inside(road.p[i - 1])) {
          if (i - 1 > begin && inside(road.p[begin])) add(begin, i - 1);
          begin = i;
        } else if (uses.get(pointKey(p)) > 1 || i === road.p.length - 1) {
          if (inside(road.p[begin])) add(begin, i);
          begin = i;
        }
      });
    });
    this.ways.forEach((w) => ([w.head, w.tail] = [this.G.heading(w.line), this.G.heading(w.line.slice().reverse()).map((v) => -v)]));
  }

  /** Gives each way the stop line painted at its end. */
  findStops(lines) {
    this.unused = [];
    for (const s of lines) {
      let best = 0.9;
      let found = null;
      for (const way of this.ways) {
        const [x, z] = way.line[way.line.length - 1];
        if (Math.abs(x - s.x) > 26 || Math.abs(z - s.z) > 26) continue;
        const [px, pz] = way.line[way.line.length - 2];
        const l = Math.hypot(x - px, z - pz);
        const [ux, uz] = [(x - px) / l, (z - pz) / l];
        // Lines are set out from the corner straight along the street, in the middle of the side that drives up to it. Next to
        // parked cars that is the middle of what is left to drive on
        const back = (x - s.x) * ux + (z - s.z) * uz;
        const aside = (s.z - z) * ux - (s.x - x) * uz;
        const lanes = way.lanes.reduce((a, b) => a + b, 0) / way.lanes.length;
        const off = Math.min(Math.abs(aside - (way.road.ow ? 0 : way.half * 0.49)), Math.abs(aside - lanes));
        if (back < 2 || back > Math.max(l, way.len - 2) || s.dirX * ux + s.dirZ * uz < 0.98 || off >= best) continue;
        best = off;
        found = [way, back];
      }
      if (!found) this.unused.push(s);
      else {
        found[0].back = found[1];
        found[0].stop = s.kind === 'signal' ? `light${s.phase}` : 'sign';
      }
    }
  }

  /** How much of either end of a way belongs to the corners. */
  findRooms() {
    for (const way of this.ways) {
      const over = this.over[way.to];
      const widest = Math.max(...[...this.into[way.to], ...this.outOf[way.to]].filter((w) => w.index !== way.index).map((w) => w.half), over ? this.G.layWay(0, over, 0, 0, 1).half + 1.5 : 4);
      const fast = way.speed > 14.5;
      way.end = way.stop !== 'none' ? way.back + SHORT_OF_LINE : fast && !over ? FAST_CORNER : Math.max(11, widest + 2.2);
      way.start = fast ? FAST_CORNER : CORNER;
      if (way.start + way.end > way.len - 2) {
        way.end = Math.min(way.end, Math.max(way.len * 0.5, way.stop !== 'none' ? way.len - 3 : 0));
        // Where cars wait there has to be room for half of one before the line
        way.start = Math.max(0.5, Math.min(way.start, way.len - way.end - (way.stop !== 'none' ? 3.4 : 1)));
      }
      // Written down like this for the game
      way.start = Math.round(way.start * 10) / 10;
      way.end = Math.round(way.end * 10) / 10;
    }
  }

  isShort(way) {
    return way.len < SHORT && way.stop === 'none';
  }

  findTurns() {
    this.turnsFrom = this.ways.map(() => []);
    const add = (from, to, via, about = false) => {
      const turn = { id: this.turnCount++, from, to, via, about };
      this.turnsFrom[from.id].push(Object.assign(turn, this.G.bearing(turn)));
    };
    this.turnCount = 0;
    const cos = (a, b) => a.tail[0] * b.head[0] + a.tail[1] * b.head[1];
    const straightBack = (a, b) => a.index === b.index && a.from === b.to && a.to === b.from;
    for (const from of this.ways) {
      if (this.isShort(from)) continue;
      const follow = (at, via) => {
        for (const to of this.outOf[at.to]) {
          if (straightBack(at, to) || straightBack(from, to) || via.includes(to) || cos(at, to) < -0.45) continue;
          if (this.isShort(to)) {
            if (via.length < 3) follow(to, [...via, to]);
          } else if (cos(from, to) > -0.45 && !this.turnsFrom[from.id].some((t) => t.to === to)) add(from, to, via);
        }
      };
      follow(from, []);
    }
    // Where a divided highway leaves the map, traffic turns around onto its other side
    const divided = this.ways.filter((w) => w.road.t === 0 && w.road.ow && !this.isShort(w));
    const begins = divided.filter((w) => this.into[w.from].length === 0);
    const gap = (from, to) => (cos(from, to) < -0.6 ? Math.hypot(from.line.at(-1)[0] - to.line[0][0], from.line.at(-1)[1] - to.line[0][1]) : Infinity);
    const nearest = (list, away) => list.reduce((best, w) => (away(w) < (best ? away(best) : 46) ? w : best), null);
    const link = (from, to) => from && to && !this.turnsFrom[from.id].some((t) => t.to === to) && add(from, to, [], true);
    for (const to of begins) link(nearest(divided, (w) => gap(w, to)), to);
    for (const from of divided) if (this.turnsFrom[from.id].length === 0) link(from, nearest(begins, (w) => gap(from, w)));
  }

  /** Whether those who make a turn have to let others go first, though no line on the road says so. */
  givesWay({ from, to, via, sin, about }) {
    if (about) return true;
    const circle = (w) => /Circle$/.test(w.road.n);
    // Across a faster street, or into one
    for (const at of [from, ...via]) {
      if (this.over[at.to]) return true;
      for (const a of this.into[at.to]) for (const b of this.outOf[at.to]) {
        if (a !== from && b !== to && a.speed > from.speed + 1 && a.road.n === b.road.n && a.index !== from.index && a.tail[0] * b.head[0] + a.tail[1] * b.head[1] > 0.8) return true;
      }
    }
    if (circle(from)) return false;
    if (circle(to)) return true;
    if (sin < -0.5 && !from.road.ow) return true; // across the oncoming side
    return to.road.t < from.road.t || (!from.road.n && Boolean(to.road.n)); // onto a bigger street, or from a ramp
  }

  /** The lanes a turn may be made between: from which, to which. */
  lanesFor(turn) {
    if (turn.lanes) return turn.lanes;
    const { from, to, cos, sin, about } = turn;
    const [n, m] = [from.lanes.length, to.lanes.length];
    let pairs = [];
    if (about || (cos <= 0.75 && sin > 0)) pairs = [[n - 1, m - 1]];
    else if (cos <= 0.75) pairs = [[0, 0]];
    else {
      for (let i = 0; i < n; i++) {
        const right = Math.max(0, m - (n - i));
        pairs.push([i, right]);
        if (m > n && i !== right) pairs.push([i, i]);
      }
    }
    return (turn.lanes = pairs.filter(([a, b]) => this.corner(turn, a, b)));
  }

  /** Marks the ways that belong to the big part of the city in which one can get from anywhere to anywhere. */
  findOpen() {
    this.turnsFrom = this.turnsFrom.map((list) => list.filter((t) => this.lanesFor(t).length > 0));
    const before = this.ways.map(() => []);
    this.turnsFrom.forEach((list, id) => list.forEach((t) => before[t.to.id].push(id)));
    const reach = (next) => {
      const seen = new Set([this.ways.findIndex((w) => w.road.n === 'Broadway' && w.road.t === 0 && !w.road.ow && w.len > 40)]);
      for (const id of seen) for (const o of next(id)) seen.add(o);
      return seen;
    };
    const out = reach((id) => this.turnsFrom[id].map((t) => t.to.id));
    const back = reach((id) => before[id]);
    this.before = before;
    this.ways.forEach((w) => (w.open = out.has(w.id) && back.has(w.id)));
  }

  /** The track along a way, with its blocks. */
  lane(way, first, last) {
    return this.keep(`${way.id}:${first}:${last}`, () => this.G.laneTrack(way, first, last));
  }

  /** The track across a corner, or null where no car fits. */
  corner(turn, first, last) {
    return this.keep(`${turn.id}>${first}:${last}`, () => this.G.cornerTrack(turn, first, last));
  }

  keep(key, make) {
    let track = this.made.get(key);
    if (track === undefined) {
      track = make();
      if (track) this.addBlocks(track);
      this.made.set(key, track);
    }
    return track;
  }

  /** Cuts a track into blocks and notes which earlier ones each of them comes too close to. */
  addBlocks(track) {
    this.tracks.push(track);
    track.block = this.clashes.length;
    track.blocks = Math.max(1, Math.round(track.len / BLOCK));
    const n = track.pts.length / 2 - 1;
    for (let i = 0; i < track.blocks; i++) {
      const [a, b] = [Math.floor((n * i) / track.blocks), Math.ceil((n * (i + 1)) / track.blocks)];
      const pts = track.pts.subarray(a * 2, b * 2 + 2);
      const id = this.clashes.length;
      const found = [];
      const [cx, cz] = [Math.floor(track.pts[((a + b) >> 1) * 2] / 9), Math.floor(track.pts[((a + b) >> 1) * 2 + 1] / 9)];
      for (let x = cx - 1; x <= cx + 1; x++) for (let z = cz - 1; z <= cz + 1; z++) {
        for (const o of this.cells.get(x * 65536 + z) ?? []) {
          if (!near(pts, o.pts) || (this.G.onDeck(pts[0], pts[1]) && this.G.isUpper(o.track, pts[0], pts[1]) !== this.G.isUpper(track, pts[0], pts[1]))) continue;
          found.push(o.id);
          this.clashes[o.id].push(id);
        }
      }
      this.clashes.push(found);
      const key = cx * 65536 + cz;
      if (!this.cells.has(key)) this.cells.set(key, []);
      this.cells.get(key).push({ id, pts, track });
    }
  }
}

function near(a, b) {
  for (let i = 0; i < a.length; i += 2) for (let k = 0; k < b.length; k += 2) if ((a[i] - b[k]) ** 2 + (a[i + 1] - b[k + 1]) ** 2 < TOO_CLOSE * TOO_CLOSE) return true;
  return false;
}
