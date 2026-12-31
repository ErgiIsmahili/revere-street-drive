/**
 * Checks trash day: that garbage trucks stop where the plan says, long enough, and get along with everybody on their way
 * around, that lights are green when they come, and that nobody who empties a cart jumps or slides.
 *
 *   npm run verify:pickups             add -- --list for where something was found
 */
import { lightsAndSigns, loadGame } from './traffic-map.mjs';

const G = await loadGame(`
  export * from './src/game/trafficTimes';
  export * from './src/game/trafficPlan';
  export * from './src/game/trafficFlow';
  export * from './src/game/pickupMoves';
  export { carSize } from './src/game/trafficStreets';
  export { RoadGuide } from './src/game/easyDriving';`);
const list = process.argv.includes('--list');
let failed = 0;
const check = (what, value, ok, want, where = []) => {
  if (!ok) failed++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}: ${value}${ok ? '' : `, wanted ${want}`}`);
  if (where.length && (list || !ok)) console.log(`       ${[...new Set(where)].slice(0, 12).join('\n       ')}`);
};
const at = (c) => `${Math.round(c.x)},${Math.round(c.z)}`;
const DT = 1 / 30;

const plan = new G.TrafficPlan(G.REVERE_CITY.roads);
const rounds = plan.rounds.filter((r) => r.pickup);
const stops = rounds.flatMap((r) => r.legs.flatMap((leg) => leg.pickups ?? []));
check('trucks on their round', rounds.length, rounds.length >= 10, 'at least 10');
check('houses they stop for', stops.length, stops.length >= 100, 'at least 100');
check('shortest stop (s)', Math.min(...stops.map((s) => s.stay)), stops.every((s) => s.stay >= G.WORK), `at least ${G.WORK}`);
const off = rounds.filter((r) => Math.abs(r.lap / G.LIGHTS.cycle - Math.round(r.lap / G.LIGHTS.cycle)) > 1e-3);
check('rounds that lose step with the lights', off.length, off.length === 0, 'none', off.map((r) => `${r.id}: ${r.lap}`));

// Once around with each of them, among everybody else
const signals = lightsAndSigns(G);
const surface = new G.RoadGuide(G.joinStreets(G.REVERE_CITY.roads));
const found = { touching: [], off: [], red: [], jumps: [], hard: [] };
function touch(a, b) {
  const [dx, dz] = [b.x - a.x, b.z - a.z];
  if (Math.hypot(dx, dz) > a.long + b.long + 2 || Math.abs(a.y - b.y) > 2) return false;
  for (const o of [a, b]) for (const [ux, uz] of [[Math.sin(o.heading), -Math.cos(o.heading)], [Math.cos(o.heading), Math.sin(o.heading)]]) {
    const half = (c) => Math.abs(Math.sin(c.heading) * ux - Math.cos(c.heading) * uz) * (c.long - 0.15) + Math.abs(Math.cos(c.heading) * ux + Math.sin(c.heading) * uz) * (c.wide - 0.1);
    if (Math.abs(dx * ux + dz * uz) > half(a) + half(b)) return false;
  }
  return true;
}
let [late, all, stood, waited] = [0, 0, 0, 0];
for (const round of rounds) {
  const flow = new G.TrafficFlow(plan, 45);
  const [p, spot] = [{ x: 0, z: 0 }, {}];
  let was = null;
  const done = new Set();
  let slow = 0;
  for (let k = 0; k <= (round.lap + 25) / DT; k++) {
    const clock = 5000 + k * DT;
    G.whereIs(round, 0, 0, clock, was?.leg ?? null, spot);
    G.pointAt(spot.leg, spot.s, 0, p);
    flow.update(DT, clock, p.x, p.z, []);
    const c = flow.cars.find((o) => o.round === round);
    if (!c) continue;
    all++;
    if (c.late) late++;
    if (was && Math.hypot(c.x - was.x, c.z - was.z) > Math.max(c.v, was.v) * DT + 0.12) found.jumps.push(`${at(c)} ${Math.hypot(c.x - was.x, c.z - was.z).toFixed(1)} m`);
    if (was && !c.late && Math.abs(c.v - was.v) > 0.75) found.hard.push(`${at(c)} ${c.leg.way.road.n} from ${was.v.toFixed(1)} to ${c.v.toFixed(1)} m/s`);
    const stop = c.leg.pickups?.findIndex((s) => Math.abs(s.s - c.s) < 0.3) ?? -1;
    if (stop >= 0 && c.v < 0.2) {
      if ((slow += DT) >= G.WORK - 0.5) done.add(c.leg.pickups[stop]);
    } else slow = 0;
    if (k % 6 === 0) {
      if (surface.edgeDistance(c.x, c.z) > 0.4) found.off.push(`${at(c)} ${c.leg.way.road.n}`);
      for (const o of flow.cars) if (o !== c && touch(c, o)) found.touching.push(`${at(c)} ${c.leg.way.road.n}, ${o.big ? 'a bus or a truck' : 'a car'}${o.late ? ', late' : ''}`);
      waited += flow.cars.filter((o) => o !== c && o.late && Math.hypot(o.x - c.x, o.z - c.z) < 40).length > 0 ? 1 : 0;
      if (was?.nose) for (const l of signals.lines) {
        if (l.kind !== 'signal' || Math.abs(l.x - c.x) > 12 || Math.abs(l.z - c.z) > 12 || Math.sin(c.heading) * l.dirX - Math.cos(c.heading) * l.dirZ < 0.8) continue;
        const [a, b] = [was.nose, nose(c)].map((o) => (o.x - l.x) * l.dirX + (o.z - l.z) * l.dirZ);
        const n = nose(c);
        if (a < 0 && b >= 0 && Math.abs(-(n.x - l.x) * l.dirZ + (n.z - l.z) * l.dirX) < 4 && G.lightAt(clock - 0.1, l.phase) === 'red' && G.lightAt(clock - 0.7, l.phase) === 'red') found.red.push(`${at(c)} ${c.leg.way.road.n}`);
      }
    }
    was = { x: c.x, z: c.z, v: c.v, leg: spot.leg, nose: k % 6 === 0 ? nose(c) : was?.nose };
  }
  stood += done.size;
}
function nose(c) {
  return { x: c.x + Math.sin(c.heading) * c.long, z: c.z - Math.cos(c.heading) * c.long };
}
check('stops made on one round', `${stood} of ${stops.length}`, stood >= stops.length * 0.97, 'nearly all');
check('a truck touching somebody (checks of 0.2 s)', found.touching.length, found.touching.length <= 10, 'at most 10', found.touching);
check('red lights run by a truck', found.red.length, found.red.length === 0, 'none', found.red);
check('a truck off the street', found.off.length, found.off.length === 0, 'none', found.off);
check('a truck that jumps', found.jumps.length, found.jumps.length === 0, 'none', found.jumps);
check('speed changing at once', found.hard.length, found.hard.length <= 4, 'at most 4', found.hard);
check('behind the plan, % of the time', +((late / all) * 100).toFixed(1), late / all < 0.05, 'less than 5');
console.log(`       somebody near it waits or drives around it ${((waited / (all / 6)) * 100).toFixed(1)} % of the time`);

// What is done at a house
{
  const work = G.newWork();
  const worst = { walk: 0, cart: 0, turn: 0, hold: 0 };
  for (const [cx, cz] of [[2.4, 6.05], [2.6, 5.5], [2.5, 7.1], [3.2, 6.05], [1.9, 6.4]]) {
    let last = null;
    for (let u = 0; u <= G.WORK + 1; u += DT) {
      G.workAt(u, cx, cz, work);
      if (last) {
        worst.walk = Math.max(worst.walk, Math.hypot(work.x - last.x, work.z - last.z) / DT);
        const [fx, fz] = last.moved ? [last.cartX, last.cartZ] : [cx, cz];
        const [tx, tz] = work.moved ? [work.cartX, work.cartZ] : [cx, cz];
        worst.cart = Math.max(worst.cart, Math.hypot(tx - fx, tz - fz) / DT);
        const turned = work.face - last.face;
        worst.turn = Math.max(worst.turn, Math.abs(Math.atan2(Math.sin(turned), Math.cos(turned))));
      }
      last = { ...work };
    }
    if (last.up !== 1 || last.moved) worst.hold = 1;
  }
  check('fastest step of the crew (m/s)', worst.walk.toFixed(1), worst.walk < 3, 'less than 3');
  check('fastest cart (m/s)', worst.cart.toFixed(1), worst.cart < 3, 'less than 3');
  check('most they turn in one picture (degrees)', ((worst.turn * 180) / Math.PI).toFixed(0), worst.turn < 1.9, 'less than 109');
  check('back on the truck at the end', worst.hold === 0, worst.hold === 0, 'true');
}
console.log(failed ? 'verify:pickups FAILED' : 'verify:pickups PASSED');
process.exit(failed ? 1 : 0);
