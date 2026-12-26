/**
 * Where the map ends: there is a barrier everywhere, nobody gets past it at any speed, and it is in nobody's way.
 *
 *   npm run verify:end
 */
import { loadGame } from './traffic-map.mjs';

const G = await loadGame(`
  export * from './src/game/mapEnd';
  export { TrafficPlan } from './src/game/trafficPlan';
  export { CAR_BODIES } from './src/game/carModels';
  export { StreetNetwork } from './src/game/streetNetwork';`);
const { REVERE_CITY, END_X, END_Z, ROAD_ENDS, THICK, acrossRoad, atMapEnd, holdInside, inBarrier, mapEndLines } = G;

let failed = 0;
const check = (ok, what, detail = '') => {
  if (!ok) failed++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${!ok && detail ? `  ${detail}` : ''}`);
};
const lines = mapEndLines();
const [sides, closed] = [lines.slice(0, 4), lines.slice(4)];
const place = (l, s, past) => [0, 1].map((k) => l.a[k] + ((l.b[k] - l.a[k]) * s) / l.length + l.out[k] * past);

// Every main road that is meant to be closed still stops there
const gone = ROAD_ENDS.filter((ends) => !acrossRoad(ends));
check(!gone.length, `${ROAD_ENDS.length} roads that stop inside the map are closed`, JSON.stringify(gone));

// Every street that leaves the map does it between concrete blocks, not through a guardrail
const open = [];
let crossings = 0;
for (const r of REVERE_CITY.roads) {
  for (let i = 1; i < r.p.length; i++) {
    for (const l of sides) {
      const [from, to] = [r.p[i - 1], r.p[i]].map((p) => (p[0] - l.a[0]) * l.out[0] + (p[1] - l.a[1]) * l.out[1]);
      if (from * to > 0 || from === to) continue;
      const t = from / (from - to);
      const at = [0, 1].map((k) => r.p[i - 1][k] + (r.p[i][k] - r.p[i - 1][k]) * t);
      const s = Math.hypot(at[0] - l.a[0], at[1] - l.a[1]);
      if (Math.abs(at[0]) > END_X + 0.01 || Math.abs(at[1]) > END_Z + 0.01) continue;
      crossings++;
      const wide = l.streets.find(([p, q]) => p <= s && q >= s);
      if (!wide || (Math.min(s - wide[0], wide[1] - s) < r.w / 2 && wide[0] > 0 && wide[1] < l.length)) open.push(`${r.n} ${at.map(Math.round)}`);
    }
  }
}
check(crossings > 15 && !open.length, `${crossings} streets that leave the map are closed all the way across`, open.join('; '));

// Drive and walk into all of it, at every angle and up to far more than any car does
const bodies = [...Object.values(G.CAR_BODIES).map((b) => [b.id, b.length / 2 + 0.1, b.width / 2 + 0.1]), ['someone on foot', 0.42, 0.42]];
const through = [];
let tries = 0;
for (const l of lines) {
  const closing = closed.includes(l);
  for (let s = closing ? 2 : 6; s < l.length - (closing ? 2 : 6); s += closing ? 2.3 : 61) {
    for (const [id, halfLength, halfWidth] of bodies) {
      for (const turn of [-1.4, -0.8, 0, 0.5, 1.1]) {
        const heading = Math.atan2(l.out[0], -l.out[1]) + turn;
        const go = [Math.sin(heading), -Math.cos(heading)];
        let [x, z] = place(l, s, -9);
        for (let i = 0; i < 60; i++) {
          const was = [x, z];
          x += go[0] * 1.15;
          z += go[1] * 1.15;
          const held = holdInside(x, z, ...was, halfLength, halfWidth, heading);
          if (held) [x, z] = [held.x, held.z];
          const past = (x - l.a[0]) * l.out[0] + (z - l.a[1]) * l.out[1];
          const along = ((x - l.a[0]) * (l.b[0] - l.a[0]) + (z - l.a[1]) * (l.b[1] - l.a[1])) / l.length;
          if (along < 0 || along > l.length) break; // around the end of a closed road
          if (past > -Math.min(halfLength, halfWidth) + 0.01) {
            through.push(`${id} at ${Math.round(x)}, ${Math.round(z)}`);
            break;
          }
        }
        tries++;
      }
    }
  }
}
check(!through.length, `nobody gets past it in ${tries.toLocaleString('en-US')} tries`, `${through.length}: ${through.slice(0, 5).join('; ')}`);

// From behind a closed road one gets out again on that side, not through it
const stuck = closed.filter((l) => {
  const [x, z] = place(l, l.length / 2, THICK + 0.2);
  const held = holdInside(x, z, ...place(l, l.length / 2, THICK + 2.5), 2.4, 1, Math.atan2(l.out[0], -l.out[1]));
  return !held || (held.x - l.a[0]) * l.out[0] + (held.z - l.a[1]) * l.out[1] < THICK;
});
check(!stuck.length, 'and nobody is pulled through it from behind');

// Traffic has room to turn around before it
const near = new Set();
let tracks = 0;
for (const round of new G.TrafficPlan(REVERE_CITY.roads).rounds) {
  for (const leg of round.legs) {
    leg.lay();
    for (const { pts, way } of [leg.lane, leg.corner]) {
      tracks++;
      for (let i = 0; i < pts.length; i += 2) if (atMapEnd(pts[i], pts[i + 1], 3) || inBarrier(pts[i], pts[i + 1], 3)) near.add(way.road.n || 'ramp');
    }
  }
}
check(tracks > 1000 && !near.size, `the traffic keeps clear of it on all ${tracks.toLocaleString('en-US')} tracks`, [...near].join(', '));

// Nothing that anybody has to get to is behind it
const outside = (list, name) => list.filter((p) => atMapEnd(p.x, p.z, 4) || inBarrier(p.x, p.z, 4)).map((p) => p[name]);
const lost = [...outside(G.REVERE_LANDMARKS, 'name'), ...outside(REVERE_CITY.pois.filter((p) => 'x' in p), 'n')];
check(!lost.length, 'every place to go to is on this side of it', lost.join(', '));

console.log(failed ? `verify:end FAILED: ${failed}` : 'verify:end PASSED');
process.exit(failed ? 1 : 0);
