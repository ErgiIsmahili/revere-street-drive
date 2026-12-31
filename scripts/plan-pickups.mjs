/**
 * Works out where garbage trucks stop for houses, into src/data/trashPickups.json. Each of them has one of the small
 * rounds of the traffic plan (src/data/trafficPlan.json) for itself. It stands still for a house on the side where
 * nobody parks, and gets to every traffic light as late in its cycle as the plan wants, only some cycles later.
 *
 *   npm run plan:pickups        run it after npm run plan:traffic
 */
import { writeFileSync } from 'node:fs';
import { loadGame } from './traffic-map.mjs';

const FILE = new URL('../src/data/trashPickups.json', import.meta.url);
writeFileSync(FILE, '{ "rounds": [] }\n');
const G = await loadGame(`
  export * from './src/game/trafficPlan';
  export * from './src/game/trafficTimes';
  export { WORK, CART } from './src/game/pickupMoves';
  export { getTerrainHeight } from './src/data/elevation';`);
const { LIGHTS, WORK, CART } = G;

/** How many trucks are out, how many stops each of them has at least, and meters between two of them. */
const TRUCKS = 16;
const LEAST = 3;
const APART = 21;
/** Not among the rounds: the track of Suffolk Downs, the apartments of Overlook Ridge, which have dumpsters, and the end of the map at the Lynnway, where a truck is too long to turn around. */
const NOT_HERE = /Suffolk Downs|Overlook Ridge|Stone Lane|Quarry Lane|Salem Street|Lynnway/;
/** From the middle of the lane to the curb where nobody parks, at most (m). */
const BESIDE = 2.3;
/** Meters that a house may be from the curb. */
const FRONT = 15;

const plan = new G.TrafficPlan(G.REVERE_CITY.roads);
const area = (p) => Math.abs(p.reduce((sum, [x, z], i) => sum + x * p[(i + 1) % p.length][1] - z * p[(i + 1) % p.length][0], 0)) / 2;
const houses = G.REVERE_CITY.buildings.filter((b) => b.ad && !b.br && b.h < 13 && area(b.p) > 40 && area(b.p) < 480).map((b) => ({ ...b, x: b.p.reduce((s, p) => s + p[0], 0) / b.p.length, z: b.p.reduce((s, p) => s + p[1], 0) / b.p.length }));
const users = new Map();
for (const r of plan.rounds) for (const l of r.legs) users.set(l.way.id, (users.get(l.way.id) ?? new Set()).add(r.id));
const shared = (leg) => users.get(leg.way.id).size > 1;

/** Meters from a point to a building in one direction. */
function reach(x, z, ux, uz, { p }) {
  let best = Infinity;
  for (let i = 0; i < p.length; i++) {
    const [a, b] = [p[i], p[(i + 1) % p.length]];
    const [ex, ez] = [b[0] - a[0], b[1] - a[1]];
    const d = ux * ez - uz * ex;
    if (Math.abs(d) < 1e-9) continue;
    const t = ((a[0] - x) * ez - (a[1] - z) * ex) / d;
    const k = ((a[0] - x) * uz - (a[1] - z) * ux) / d;
    if (t > 0 && k >= 0 && k <= 1) best = Math.min(best, t);
  }
  return best;
}

/** Places on a leg where a truck can stand for a house, one for each house. */
function placesOn(leg) {
  leg.lay();
  const { way, lane } = leg;
  const curb = way.half - way.lanes[leg.inLane];
  if (way.road.t !== 2 || shared(leg) || curb > BESIDE || leg.inLane !== way.lanes.length - 1) return [];
  const start = { leg, s: 0, v: 0 };
  leg.at(0, start);
  // It has to be able to stop in time, and to be as fast as the others again before a light or a corner without a stop
  const from = (start.v * start.v) / 2.5 + 1.5;
  const to = leg.hop.gate - (way.stop === 'sign' ? 4 : 24);
  const [p, q] = [{ x: 0, z: 0 }, { x: 0, z: 0 }];
  const out = [];
  for (let s = Math.max(from, CART.behind + 7); s <= to; s += 0.5) {
    const at = s - CART.behind;
    if (at > lane.len - 3) break;
    G.pointOn(lane, at, curb, p);
    G.pointOn(lane, at + 1, curb, q);
    const [fx, fz] = [q.x - p.x, q.z - p.z];
    const [rx, rz] = [-fz, fx];
    // The middle of a house, or where two of them meet
    for (const h of houses) {
      if (Math.abs(h.x - p.x) > 30 || Math.abs(h.z - p.z) > 30) continue;
      const along = (h.x - p.x) * fx + (h.z - p.z) * fz;
      if (Math.abs(along) > 0.26) continue;
      const far = reach(p.x, p.z, rx, rz, h);
      if (far > 1.6 && far < FRONT) out.push({ s, house: h.ad });
    }
  }
  return out;
}

/** Whether a truck on a bend would be in the way of those who come toward it: its ends swing out, and narrow streets have no room for that. */
function isTight(leg, round) {
  leg.lay();
  const { road, lanes } = leg.way;
  if (road.ow || leg.lane.radius > 200) return false;
  const toward = plan.rounds.filter((o) => o !== round).flatMap((o) => o.legs).filter((l) => l.way.road === road && l.way.id !== leg.way.id);
  // Between the sides of the two where it is straight, half their widths being 1.29 and 0.95 m
  const room = lanes[leg.inLane] + Math.min(...toward.map((l) => l.way.lanes[l.inLane])) - 1.29 - 0.95;
  return toward.length > 0 && 10.7 / leg.lane.radius > room;
}

const candidates = plan.rounds.filter((r) => r.cars === 1 && r.groups <= 6 && !r.legs.some((l) => NOT_HERE.test(l.way.road.n) || isTight(l, r))).map((round) => {
  const legs = new Map();
  let count = 0;
  round.legs.forEach((leg, k) => {
    const stops = [];
    for (const place of placesOn(leg)) if (stops.length === 0 || place.s - stops[stops.length - 1].s >= APART) stops.push(place);
    // By the end of the street it has to be as fast again as it was in the plan
    const usual = [...leg.times];
    const isBack = () => {
      const after = G.stopOnTheWay(Float32Array.from(usual), stops.map(({ s }) => ({ s, stay: WORK, at: 0 })));
      return after[after.length - 1] > usual[usual.length - 1] - 0.05;
    };
    while (stops.length > 0 && !isBack()) stops.pop();
    if (stops.length === 0) return;
    legs.set(k, stops);
    count += stops.length;
  });
  return { round, legs, count };
});
// Those with the most to do for the way they have, and never two on the same street
candidates.sort((a, b) => b.count / b.round.legs.length - a.count / a.round.legs.length || a.round.id - b.round.id);
const streets = new Set();
const chosen = [];
for (const c of candidates) {
  const own = [...c.legs.keys()].map((k) => c.round.legs[k].way.road.n);
  if (c.count < LEAST || chosen.length >= TRUCKS || own.some((n) => streets.has(n))) continue;
  own.forEach((n) => streets.add(n));
  chosen.push(c);
}
chosen.sort((a, b) => a.round.id - b.round.id);

const neat = (v) => Math.round(v * 100) / 100;
const rounds = chosen.map(({ round, legs }) => {
  const out = {};
  let since = [];
  let gone = 0;
  round.legs.forEach((leg, k) => {
    const stops = legs.get(k)?.map(({ s, house }) => ({ s: neat(s), stay: WORK, at: 0, house })) ?? [];
    if (stops.length > 0) {
      const usual = [];
      for (const t of leg.times) usual.push(t);
      const after = G.stopOnTheWay(Float32Array.from(usual), stops);
      const extra = after[after.length - 3] - leg.takes;
      gone += extra;
      out[k] = { extra, stops };
      since.push(out[k]);
    }
    // Lights, and streets where others drive, it has to get to at a moment that the plan knows
    const next = round.legs[(k + 1) % round.legs.length];
    if (since.length === 0 || !(leg.way.stop.startsWith('light') || (shared(next) && !shared(leg)) || k === round.legs.length - 1 || since.length > 2)) return;
    const wait = Math.ceil(gone / LIGHTS.cycle - 1e-6) * LIGHTS.cycle - gone;
    const all = since.flatMap(({ stops: list }) => list);
    let rest = neat(Math.ceil(gone / LIGHTS.cycle - 1e-6) * LIGHTS.cycle);
    since.forEach((one, i) => {
      for (const stop of one.stops) stop.stay += wait / all.length;
      one.extra = i === since.length - 1 ? neat(rest) : neat(one.extra + (wait * one.stops.length) / all.length);
      rest -= one.extra;
    });
    since = [];
    gone = 0;
  });
  return { round: round.id, legs: Object.fromEntries(Object.entries(out).map(([k, { extra, stops }]) => [k, [extra, ...stops.flatMap(({ s, stay }) => [s, neat(stay)])]])), houses: Object.values(out).flatMap(({ stops }) => stops.map((s) => s.house)) };
});
// One line for each truck
writeFileSync(FILE, `{\n  "rounds": [\n${rounds.map(({ round, legs }) => `    ${JSON.stringify({ round, legs })}`).join(',\n')}\n  ]\n}\n`);
for (const r of rounds) console.log(`${r.round}: ${r.houses.length} stops in ${neat((plan.rounds[r.round].lap + Object.values(r.legs).reduce((s, [e]) => s + e, 0)) / 60)} minutes: ${[...new Set(r.houses.map((h) => h.replace(/^[\dA-Z-]+ /, '')))].join(', ')}`);
console.log(`${rounds.length} trucks, ${rounds.reduce((s, r) => s + r.houses.length, 0)} stops`);
