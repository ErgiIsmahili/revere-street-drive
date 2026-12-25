/**
 * Works out the rounds of the city's traffic and writes them to src/data/trafficRounds.json. Run it after changing
 * streets, lights or stop signs, or anything about how traffic drives:
 *
 *   npm run plan:traffic               takes a few minutes
 *
 * Every round starts at the curb of a side street, goes along some of the big ones and ends where it began. There the
 * cars rest until it is time for the next round, so nobody ever appears out of nothing. The lights repeat every 16.4
 * seconds and the whole timetable every four of those cycles (PERIOD). In that time each round sends out one or two
 * small groups of cars. Rounds are planned one after another: each takes the streets that miss traffic most and finds
 * its way through the gaps that earlier ones left, so that no two groups ever need the same piece of street at the
 * same time.
 */
import { loadGame, stopLines, StreetMap } from './traffic-map.mjs';

const G = await loadGame(`export * from './src/game/trafficTimes';`);
const { PERIOD, NOSE, FOLLOW, REACT, LIGHTS } = G;
const map = new StreetMap(G, stopLines(G));

const arg = (name, usual) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? usual);

/** What is kept free around a group: meters before and after it, and seconds. */
const CLEAR = { ahead: 0.8, behind: 1.2, time: 0.35 };
/** Seconds after a light turned green by which the last car of a group has to be over the line. It is yellow by then. */
const LAST_OVER = 6.9;
/** Seconds spent standing at a stop sign at least, and waiting for others at most. */
const LOOK = 0.9;
const PATIENCE = 20;
/** The slowest a group approaches a corner to get there at the right moment, as part of the usual speed. */
const SLOWEST = 0.45;
/** Seconds that cars stay at the curb between two rounds at least, and that they need to make room for the next group. */
const REST = 1.5;
const MAKE_ROOM = 9;

/** Numbers that look random but are the same every time. */
let seed = 20261224;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const within = (t, span = PERIOD) => ((t % span) + span) % span;
/** Times and speeds are written down in hundredths, and planned that way too. */
const neat = (v) => Math.round(v * 100) / 100;

// --- Who has which piece of street when

/** The same group may use blocks this close together (m) at the same time: that is just how long it is. */
const SAME_GROUP = 90;

const diary = {
  /** For every block, who needs it: from when, for how long, on which round, which of its groups, and where on the round. */
  pages: [],
  /** The round that has a block for itself, because its cars rest there. */
  homes: new Map(),
  /**
   * 0 when a block and everything too close to it is free between two times. Otherwise how much later it would be.
   * `who` may send out two groups in a period.
   */
  ask(block, from, until, who, place) {
    if (until - from > who.apart - 0.6) return PERIOD;
    let most = this.askAll(block, from, until, who, place);
    for (const near of map.clashes[block]) most = Math.max(most, this.askAll(near, from, until, who, place));
    return most;
  },
  askAll(block, from, until, who, place) {
    const home = this.homes.get(block);
    if (home !== undefined) return home === who.round ? 0 : PERIOD;
    const page = this.pages[block];
    if (!page) return 0;
    let most = 0;
    for (let w = 0; w < who.waves; w++) for (const e of page) {
      if (e.round === who.round && e.wave === w && Math.abs(e.place - place) < SAME_GROUP) continue;
      const since = within(from + w * who.apart - e.from);
      if (since < e.lasts) most = Math.max(most, e.lasts - since);
      else if (PERIOD - since < until - from) most = Math.max(most, PERIOD - since + e.lasts);
    }
    return most;
  },
  write(needs, who) {
    for (const { id, from, until, place } of needs)
      for (let w = 0; w < who.waves; w++) (this.pages[id] ??= []).push({ from: within(from + w * who.apart), lasts: until - from, round: who.round, wave: w, place });
  },
  /** Takes back what was written last. */
  tear(needs, who) {
    for (const { id } of needs) this.pages[id].length -= who.waves;
  },
};

// --- One street and corner

/** Where the first car of a group rests on its home street. */
const curb = (way) => Math.max(NOSE + 1, (way.len - way.start - way.end) * 0.62);

const hops = new Map();
/**
 * Down a way in one lane, out of it in another, and across the corner into a lane of the next way. Null if no car can.
 * A round's first hop starts at the curb (`enter` is null), and its last one ends there (no turn).
 */
function hopOf(way, enter, leave, turn, next) {
  const key = `${way.id}:${enter}:${leave}>${turn?.id}:${next}`;
  if (!hops.has(key)) hops.set(key, makeHop(way, enter, leave, turn, next));
  return hops.get(key);
}
function makeHop(way, enter, leave, turn, next) {
  const lane = map.lane(way, enter ?? leave, leave);
  const corner = lane && turn && map.corner(turn, leave, next);
  if (!lane || (turn && !corner)) return null;
  const to = turn?.to;
  const begin = enter === null ? curb(way) : 0;
  const hop = turn ? G.makeHop(lane, corner, to.len - to.start - to.end, begin) : G.makeHop(lane, null, 0, 0, curb(way));
  const blocks = blocksOf(lane, 0, true).filter((b) => b.to > begin - NOSE && b.from < hop.gate + NOSE);
  if (corner) blocks.push(...blocksOf(corner, lane.len, false));
  return Object.assign(hop, { way, enter, leave, turn, next, yields: turn && map.givesWay(turn), blocks });
}
function blocksOf(track, from, inLane) {
  const l = track.len / track.blocks;
  return Array.from({ length: track.blocks }, (_, i) => ({ id: track.block + i, from: from + i * l, to: from + (i + 1) * l, inLane }));
}

const drive = new G.Drive(8192);

/** Who goes on a round: how many cars are in a group, how far and how long the last is behind the first, and how many groups set off in a period. */
const party = (round, cars, waves) => ({ round, cars, waves, time: FOLLOW.time * (cars - 1), gap: FOLLOW.gap * (cars - 1), apart: PERIOD / waves });

/**
 * Fits a group into a hop that it starts at time `t` and speed `v`. `tail` lists blocks of the corner before that it
 * has not left yet. Returns how it is driven and which blocks it needs when, or null if there is no way. `later`
 * asks for a way that takes about so many seconds more than the quickest.
 */
function fit(hop, t, v, tail, who, place, later = 0) {
  const kind = !hop.turn ? 'home' : hop.way.stop !== 'none' ? hop.way.stop : hop.yields ? 'yield' : 'none';
  const phase = kind === 'light1' ? 1 : 0;
  const isLight = kind.startsWith('light');
  let [pace, wait, skip] = [1, later, 0];
  let calm = isLight; // still to be checked: nobody brakes hard for a light that is green
  if (later > 0 && kind === 'none') {
    // Nowhere to wait, but one can take it easy
    drive.run(hop, t, v, 1, -Infinity, 0);
    const so = drive.arrive - t;
    pace = neat(so / (so + later));
    if (pace < SLOWEST || so < 3) return null;
  } else if (isLight && later > 4) [skip, wait] = [1, 0];
  for (let k = 0; k < 10; k++) {
    let open = -Infinity;
    let dwell = 0;
    if (isLight) {
      drive.run(hop, t, v, pace, -Infinity, 0);
      let green = drive.arrive - G.sinceGreen(drive.arrive, phase) + skip * LIGHTS.cycle;
      for (let n = 0; ; n++, green += LIGHTS.cycle) {
        drive.run(hop, t, v, pace, neat(green + wait), 0);
        if (drive.when(hop.gate + 0.8 + who.gap) + who.time < green + LAST_OVER) break;
        if (n > 2) return null;
      }
      open = neat(green + wait);
    } else if (kind === 'home') open = Infinity;
    else if (kind === 'sign') [open, dwell] = [Infinity, neat(LOOK + wait)];
    else if (wait > 0) {
      drive.run(hop, t, v, pace, -Infinity, 0);
      open = neat(drive.arrive + wait - REACT);
    }
    drive.run(hop, t, v, pace, open, dwell);
    if (calm) {
      // Coming to a stop while it is still green looks wrong, so take it easy on the way there
      calm = false;
      const braking = drive.arrive - (hop.way.speed * pace) / G.BRAKE;
      const early = LIGHTS.green - 0.6 - G.sinceGreen(braking, phase);
      const so = drive.arrive - t;
      if (drive.stood && early > 0 && so / (so + early) > SLOWEST) {
        pace = neat(so / (so + early));
        continue;
      }
    }
    const clash = look(hop, t, tail, who, place);
    if (!clash.wait) return { ...clash, pace, open, dwell, end: neat(drive.end), speed: neat(drive.speed), arrive: drive.arrive };
    if (clash.at === 'tail') return null;
    const so = clash.time - t;
    if (clash.at === 'corner' && kind !== 'none') {
      wait += clash.wait + 0.05;
      if (isLight && wait > LAST_OVER - REACT - 1.5 - who.time) {
        if (skip) return null;
        [skip, wait] = [1, 0];
      }
      if (wait > PATIENCE) return null;
    } else {
      // Somebody is in the way before the gate: only getting there later helps
      const slower = neat((pace * so) / (so + clash.wait + 0.2));
      if (slower < SLOWEST || so < 3) return null;
      pace = slower;
      calm = false;
    }
  }
  return null;
}

/** Looks up everything the group needs for the drive just worked out. */
function look(hop, t, tail, who, place) {
  const needs = [];
  const behind = NOSE + CLEAR.behind + who.gap;
  const left = [];
  for (const b of tail) {
    if (b.to + behind > hop.len) {
      if (!hop.turn) return { wait: 1, at: 'tail' };
      left.push({ ...b, to: b.to - hop.len });
      continue;
    }
    const until = drive.when(b.to + behind) + who.time + CLEAR.time;
    if (diary.ask(b.id, b.since, until, who, b.place)) return { wait: 1, at: 'tail' };
    needs.push({ id: b.id, from: b.since, until, place: b.place });
  }
  const begin = hop.at[0];
  for (const b of hop.blocks) {
    const enter = b.from - NOSE - (b.inLane ? CLEAR.ahead : 0);
    const since = (enter <= begin ? t + (enter - begin) / Math.max(2, drive.v[0]) : b.inLane ? Math.min(drive.arrive, drive.when(enter)) : drive.when(Math.max(enter, hop.gate))) - CLEAR.time;
    const done = b.to + behind <= hop.len;
    // Where the round ends, the cars stay
    const until = done ? drive.when(b.to + behind) + who.time + CLEAR.time : drive.end + 0.3;
    const wait = diary.ask(b.id, since, until, who, place + b.from);
    if (wait) return { wait, at: b.inLane ? 'lane' : 'corner', time: since };
    if (done || !hop.turn) needs.push({ id: b.id, from: since, until, place: place + b.from });
    else left.push({ id: b.id, since, to: b.to - hop.len, place: place + b.from });
  }
  return { wait: 0, needs, tail: left };
}

// --- Finding a way

/** Seconds from the start of every way to the start of one of them, at best. */
function timesTo(goal, allowed) {
  const best = new Float64Array(map.ways.length).fill(Infinity);
  best[goal.id] = 0;
  const heap = [[0, goal.id]];
  while (heap.length) {
    const [c, id] = pull(heap);
    if (c > best[id]) continue;
    for (const from of map.before[id]) {
      const w = map.ways[from];
      const time = c + w.len / w.speed + 1;
      if (!w.open || !allowed(w) || time >= best[from]) continue;
      best[from] = time;
      push(heap, [time, from]);
    }
  }
  return best;
}
function push(heap, e) {
  let i = heap.push(e) - 1;
  while (i > 0) {
    const up = (i - 1) >> 1;
    if (heap[up][0] <= e[0]) break;
    heap[i] = heap[up];
    i = up;
  }
  heap[i] = e;
}
function pull(heap) {
  const top = heap[0];
  const e = heap.pop();
  if (heap.length) {
    let i = 0;
    for (;;) {
      let down = 2 * i + 1;
      if (down >= heap.length) break;
      if (down + 1 < heap.length && heap[down + 1][0] < heap[down][0]) down++;
      if (heap[down][0] >= e[0]) break;
      heap[i] = heap[down];
      i = down;
    }
    heap[i] = e;
  }
  return top;
}

/** What a second of waiting longer than necessary counts for when looking for a way, and a turn (s). */
const HOLD = arg('hold', 3);
const WEIGHT = arg('weight', 0.75);
const TURN = arg('turn', 3);

/**
 * Finds the best way on from a spot on a round until `arrived` says so. `price` makes streets cheaper or dearer than
 * the time they take, `ahead` is how long there is still to go at least.
 */
function* travel(from, arrived, ahead, price, who, effort) {
  const heap = [[ahead[from.way.id], from, null, 0]];
  const seen = new Set();
  /** Tries to get through a hop, some seconds later than possible, and keeps the option of being later still. */
  const go = (node, way, later) => {
    const { hop, cost } = way;
    const waited = later + 2.5;
    if (waited < (hop.way.stop.startsWith('light') ? 5 : PATIENCE)) push(heap, [way.least + waited * HOLD, node, way, waited]);
    const how = fit(hop, node.t, node.v, node.tail, who, node.place, later);
    if (!how) return;
    const ideal = (hop.len - hop.at[0]) / hop.way.speed;
    const spent = node.spent + ideal * cost + Math.max(0, how.end - node.t - ideal) + way.extra + later * HOLD;
    const { turn } = hop;
    push(heap, [spent + ahead[turn.to.id] * WEIGHT, { way: turn.to, lane: hop.next, t: how.end, v: how.speed, tail: how.tail, place: node.place + hop.len, spent, before: node, hop, how }, null, 0]);
  };
  while (heap.length && effort.left-- > 0) {
    const [, node, again, later] = pull(heap);
    if (again) {
      go(node, again, later);
      continue;
    }
    const key = (node.way.id * 8 + (node.lane ?? 7)) * 64 + Math.floor(within(node.t) / 1.5);
    if (seen.has(key)) continue;
    seen.add(key);
    const end = node !== from && arrived(node);
    if (end) {
      yield end;
      continue;
    }
    const free = node.way.len - node.way.start - node.way.end;
    for (const turn of map.turnsFrom[node.way.id]) {
      if (!turn.to.open || ahead[turn.to.id] === Infinity) continue;
      const cost = price(turn.to);
      if (cost === Infinity) continue;
      for (const [leave, next] of map.lanesFor(turn)) {
        if (node.lane !== null && Math.abs(leave - node.lane) * 42 > free) continue;
        const hop = hopOf(node.way, node.lane, leave, turn, next);
        if (!hop) continue;
        const extra = (turn.cos > 0.75 ? 0 : TURN) + (node.lane !== null && leave !== node.lane ? 1.5 : 0) + (turn.about ? 12 : 0);
        go(node, { hop, cost, extra, least: node.spent + (hop.len / node.way.speed) * cost + extra + ahead[turn.to.id] * WEIGHT }, 0);
      }
    }
  }
}

/** The nodes of a journey after the one it set off from. */
function steps(node, from) {
  const out = [];
  for (let n = node; n !== from; n = n.before) out.push(n);
  return out.reverse();
}

// --- Rounds

/** How many cars a lane of each kind of street should see in a period, and how many groups it can take. */
const WANTED = { highway: 9, main: 7, side: 1 };
const FULL = { highway: 6, main: 4.5, side: 4 };
const kindOf = (w) => (w.road.t === 2 ? 'side' : w.speed > 20 ? 'highway' : 'main');
const cars = new Float64Array(map.ways.length);
const groups = new Float64Array(map.ways.length);
/** How much of the traffic a street should have it already has. */
const fill = (w) => cars[w.id] / w.lanes.length / WANTED[kindOf(w)];
const need = (w) => Math.max(0, 1 - fill(w));

const rounds = [];
const why = {};
const say = (what) => ((why[what] = (why[what] ?? 0) + 1), false);

/** Plans a round from a street, where the cars rest, past some places in order, and back. */
function addRound({ who, home, goals, price, work, tries }) {
  const allowed = (w) => price(w) < Infinity;
  const legs = [...goals, home].map((g) => [g, timesTo(g, allowed)]);
  const effort = { left: work };
  const lane = map.lane(home, 0, 0);
  const spot = curb(home);
  const blocks = blocksOf(lane, 0, true).filter((b) => b.to > spot - who.gap - NOSE - CLEAR.behind && b.from < spot + NOSE + CLEAR.ahead);
  const taken = (id) => diary.homes.has(id) || diary.pages[id]?.length;
  if (blocks.some((b) => taken(b.id) || map.clashes[b.id].some(taken))) return say('curb is taken');
  blocks.forEach((b) => diary.homes.set(b.id, who.round));
  for (let k = 0; k < tries && effort.left > 0; k++) {
    const start = neat(random() * PERIOD);
    const path = [];
    const goOn = (node, k) => {
      const from = { ...node, spent: 0, before: null };
      const [goal, ahead] = legs[k];
      const isLast = k === legs.length - 1;
      let found = 0;
      for (const end of travel(from, (n) => n.way === goal && (isLast ? comeHome(n, start, who) : { node: n }), ahead, price, who, effort)) {
        const more = steps(end.node, from);
        for (const n of more) (diary.write(n.how.needs, who), path.push(n));
        if (isLast) return end;
        const done = goOn(end.node, k + 1);
        if (done) return done;
        for (const n of more.reverse()) (diary.tear(n.how.needs, who), path.pop());
        if (++found >= 4 || effort.left <= 0) break;
      }
      return null;
    };
    const end = goOn({ way: home, lane: null, t: start, v: 0, tail: [], place: 0 }, 0);
    if (!end) continue;
    diary.write(end.how.needs, who);
    const hops = [...path, end].map(({ hop, how }) => ({ hop, how }));
    rounds.push({ ...who, home, start, lap: end.lap, len: end.node.place + end.hop.len, hops });
    for (const { hop } of hops) {
      cars[hop.way.id] += who.waves * who.cars * (hop.turn && hop.enter !== null ? 1 : 0.5);
      groups[hop.way.id] += who.waves;
    }
    return true;
  }
  blocks.forEach((b) => diary.homes.delete(b.id));
  return say(effort.left > 0 ? 'no way around' : 'took too long');
}

/** Whether a group that is back on its home street can get to the curb, with a little time left before the next round. */
function comeHome(node, start, who) {
  const hop = hopOf(node.way, node.lane, node.lane, null, null);
  const how = hop && fit(hop, node.t, node.v, node.tail, who, node.place);
  if (!how) return null;
  const rest = within(start - how.end - who.time, who.apart);
  if (rest < REST || rest > who.apart - MAKE_ROOM) return null;
  return { node, hop, how, lap: Math.round((how.end + who.time + rest - start) / who.apart) * who.apart };
}

const open = map.ways.filter((w) => w.open);
const isSide = (w) => w.road.t === 2;
const mains = open.filter((w) => !isSide(w));
const sides = open.filter(isSide);
const dist = (a, b) => Math.hypot(a.line[0][0] - b.line[0][0], a.line[0][1] - b.line[0][1]);
const tried = new Float64Array(map.ways.length);

/** The best of some streets, by chance and by how much they miss traffic. */
function pick(ways, score) {
  let best = null;
  let most = 0;
  for (const w of ways) {
    const s = score(w);
    if (s > most) [most, best] = [s, w];
  }
  return best;
}

/** One more round through streets that miss traffic: big ones, or side streets only. */
function addTour(cars, waves, { side = false, work = 30000, places = 2, reach = [500, 2600] } = {}) {
  const who = party(rounds.length, cars, waves);
  const list = side ? sides : mains;
  const isFull = (w) => groups[w.id] + waves > FULL[kindOf(w)] * w.lanes.length;
  const price = (w) => (isFull(w) ? Infinity : isSide(w) === side ? 0.35 + 1.6 * fill(w) ** 2 : side ? 1.5 + fill(w) : 2.6);
  const missed = (w) => (isFull(w) ? 0 : (need(w) * Math.min(w.len, 300) * (0.3 + random())) / (1 + tried[w.id]));
  const first = pick(list, missed);
  if (!first) return say('nothing left to do');
  tried[first.id]++;
  const goals = [first];
  while (goals.length < places) {
    const next = pick(list, (w) => (goals.every((g) => dist(g, w) > reach[0] && dist(g, w) < reach[1]) ? missed(w) : 0));
    if (!next) break;
    goals.push(next);
  }
  // Home is a quiet street close to the first place
  const times = timesTo(first, (w) => price(w) < Infinity);
  const room = 34 + who.gap;
  const homes = sides
    .filter((w) => times[w.id] > 6 && times[w.id] < 90 && w.len - w.start - w.end > room && !groups[w.id])
    .map((w) => [(times[w.id] + 15) * (0.4 + random()), w])
    .sort((a, b) => a[0] - b[0]);
  if (!homes.length) return say('no home');
  for (const [, home] of homes.slice(0, 3)) if (addRound({ who, home, goals, price, work, tries: 3 })) return true;
  return false;
}

const began = performance.now();
const took = () => `${((performance.now() - began) / 1000).toFixed(0)} s`;
const survey = () => {
  for (const kind of ['highway', 'main', 'side']) {
    const of = open.filter((w) => kindOf(w) === kind);
    const lanes = of.reduce((n, w) => n + w.len * w.lanes.length, 0);
    const bare = of.filter((w) => !cars[w.id]).reduce((n, w) => n + w.len, 0) / of.reduce((n, w) => n + w.len, 0);
    console.log(`  ${kind}: ${(lanes / 1000).toFixed(0)} km of lanes, ${(of.reduce((n, w) => n + w.len * cars[w.id], 0) / lanes).toFixed(2)} cars per lane and period, none on ${(bare * 100).toFixed(0)}%`);
  }
};
/** Adds rounds until too many in a row found no way. */
function addTours(name, giveUp, cars, waves, options) {
  let [added, failed] = [0, 0];
  while (failed < giveUp && added < arg('most', 1e9)) {
    if (addTour(cars, waves, options)) (added++, (failed = 0));
    else failed++;
  }
  console.log(`${name}: ${added} rounds, ${took()}`, JSON.stringify(why));
  survey();
}
const giveUp = arg('giveup', 8);
addTours('three cars, twice', giveUp, 3, 2);
addTours('two cars, twice', giveUp, 2, 2);
addTours('two cars, once', giveUp, 2, 1);
if (process.argv.includes('--gaps')) {
  const by = {};
  for (const w of mains) { const e = (by[w.road.n || 'ramp'] ??= { km: 0, sum: 0, none: 0 }); e.km += w.len; e.sum += (w.len * cars[w.id]) / w.lanes.length; if (!cars[w.id]) e.none += w.len; }
  for (const [n, e] of Object.entries(by).sort((a, b) => b[1].km - a[1].km).slice(0, 45)) console.log(n.padEnd(34), (e.km / 1000).toFixed(2).padStart(6), 'km', (e.sum / e.km).toFixed(2), 'cars/lane', ((e.none / e.km) * 100).toFixed(0).padStart(4), '% none');
}
console.log(rounds.slice(0, 10).map((t) => `${t.round} ${t.cars}x${t.waves} ${t.len.toFixed(0)} m, lap ${t.lap.toFixed(1)}, ${(t.len / t.lap).toFixed(1)} m/s, ${t.hops.length} hops`).join('\n'));
