/**
 * Works out the timetable of the city's traffic and writes it to src/data/trafficPlan.json. Run it after changing
 * streets, lights or stop signs, or anything about how traffic drives:
 *
 *   npm run plan:traffic               takes about two minutes; add -- --list for how full each street gets, --quick for a rough one
 *
 * Every lane of the bigger streets hands its cars on to exactly one other lane at its end. So each of them belongs to
 * one round that comes back to where it began, and along a round one small group of cars follows the other, one for
 * every time the lights turn green. Which lane goes on to which is chosen so that as few lanes as possible stay
 * empty. Then every round is timed: groups stop at red lights and stop signs, let others go first where they have to,
 * and never need the same piece of street as another group. Where that does not work out, the turns involved get
 * dearer and everything is chosen anew. Quiet side streets get rounds of their own at last, with a car now and then.
 */
import { writeFileSync } from 'node:fs';
import { lightsAndSigns, loadGame, StreetMap } from './traffic-map.mjs';

const G = await loadGame(`export * from './src/game/trafficTimes';`);
const { NOSE, FOLLOW, REACT, LIGHTS, BRAKE } = G;
const map = new StreetMap(G, lightsAndSigns(G).lines);
const CYCLE = LIGHTS.cycle;

/** What is kept free around a group: meters before and after it, and seconds. */
const CLEAR = { ahead: 0.8, behind: 1.2, time: 0.35 };
/** Seconds after a light turned green by which the last car of a group has to be over the line. It is yellow by then. */
const LAST_OVER = 6.9;
/** Seconds spent standing at a stop sign at least, and waiting for others at most. */
const LOOK = 0.9;
const PATIENCE = 14;
/** The slowest a group approaches a corner to get there at the right moment, as part of the usual speed. */
const SLOWEST = 0.42;

/** Numbers that look random but are the same every time. */
let seed = 20261224;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const within = (t, span) => ((t % span) + span) % span;
/** Times and speeds are written down in hundredths, and planned that way too. */
const neat = (v) => Math.round(v * 100) / 100;
const began = performance.now();
const say = (...what) => console.log(`${((performance.now() - began) / 1000).toFixed(0).padStart(4)} s `, ...what);

const isSide = (w) => w.road.t === 2;
const open = map.ways.filter((w) => w.open);
const drive = new G.Drive(8192);

// --- Who has which piece of street when

/** The same group may use blocks this close together (m) at the same time: that is just how long it is. */
const SAME_GROUP = 90;
/** For every block, who needs it: from when, for how long, on which round and where on it, and whether they have to give way there. */
const pages = [];

/** How long one has to wait until a block is free, 0 if it is. Who has the right of way does not wait for those who give way. */
function askOne(block, from, lasts, who, place, first) {
  const page = pages[block];
  if (!page) return 0;
  let most = 0;
  for (const e of page) {
    if (first && e.weak) continue;
    if (e.who === who) {
      const d = Math.abs(e.place - place);
      if (Math.min(d, who.len - d) < SAME_GROUP) continue;
    }
    const span = Math.min(who.every, e.who.every);
    const since = within(from - e.from, span);
    if (since < e.lasts) most = Math.max(most, e.lasts - since);
    else if (span - since < lasts) most = Math.max(most, span - since + e.lasts);
  }
  return most;
}
function ask(block, from, until, who, place, first) {
  if (until - from > who.every - 0.5) return who.every;
  let most = askOne(block, from, until - from, who, place, first);
  for (const near of map.clashes[block]) most = Math.max(most, askOne(near, from, until - from, who, place, first));
  return most;
}
function write(needs, who) {
  for (const { id, from, until, place, weak } of needs) {
    (pages[id] ??= []).push({ from, lasts: until - from, who, place, weak });
    who.blocks.add(id);
  }
}
/** Takes back what was written for one leg, and for everything. */
function erase(needs, who) {
  for (const { id, from, place } of needs) {
    const page = pages[id];
    for (let i = page.length - 1; i >= 0; i--) {
      if (page[i].who !== who || page[i].from !== from || page[i].place !== place) continue;
      page.splice(i, 1);
      break;
    }
  }
}
function eraseAll(who) {
  for (const id of who.blocks) pages[id] = pages[id].filter((e) => e.who !== who);
  who.blocks.clear();
}

/** Who goes on a round: cars in a group, how far and how long the last is behind the first, and seconds from one group to the next. */
const party = (cars, every) => ({ cars, every, time: FOLLOW.time * (cars - 1), gap: FOLLOW.gap * (cars - 1), len: Infinity, blocks: new Set() });

// --- One street and corner

const hops = new Map();
/** Down a way in one lane, and across the corner into a lane of the next way. Null if no car can. */
function hopOf(way, lane, turn, next) {
  const key = `${turn.id}:${lane}:${next}`;
  if (!hops.has(key)) {
    const along = map.lane(way, lane, lane);
    const corner = along && map.corner(turn, lane, next);
    const { to } = turn;
    const kind = way.stop !== 'none' ? way.stop : map.givesWay(turn) ? 'yield' : 'none';
    // Turning left at a light means letting the others through first
    const weak = kind === 'yield' || kind === 'sign' || (turn.cos <= 0.75 && turn.sin < 0);
    hops.set(key, corner ? Object.assign(G.makeHop(along, corner, to.len - to.start - to.end), { key, way, lane, turn, next, kind, weak, blocks: [...blocksOf(along, 0, true), ...blocksOf(corner, along.len, false)] }) : null);
  }
  return hops.get(key);
}
function blocksOf(track, from, inLane) {
  const l = track.len / track.blocks;
  return Array.from({ length: track.blocks }, (_, i) => ({ id: track.block + i, from: from + i * l, to: from + (i + 1) * l, inLane }));
}

/** Whether a whole group gets through on one green. */
function getsThrough(hop, who) {
  if (!hop || !hop.kind.startsWith('light')) return Boolean(hop);
  drive.run(hop, -30, 4, 1, 0, 0);
  return drive.when(hop.gate + 0.8 + who.gap) + who.time < LAST_OVER;
}

/**
 * Fits a group into a hop. `from` says when and how fast it comes in, and which blocks of the corner before it has not
 * left yet. Returns how it is driven, which blocks it needs when, and `clash` if somebody else needs them too. With
 * `later` it goes on that many seconds later than it could.
 */
function fit(hop, from, who, place, later = 0, usual = 1) {
  const { kind } = hop;
  const { t, v, tail } = from;
  const isLight = kind.startsWith('light');
  const phase = kind === 'light1' ? 1 : 0;
  let [pace, wait, skip] = [usual, later, 0];
  let calm = isLight; // still to be checked: nobody brakes hard for a light that is green
  let first = null;
  if (later > 0 && kind === 'none') {
    // Nowhere to wait, but one can take it easy
    drive.run(hop, t, v, usual, -Infinity, 0);
    const so = drive.arrive - t;
    pace = Math.max(0.36, Math.round(((usual * so) / (so + later)) * 1000) / 1000);
  } else if (isLight && later > 3.5) [skip, wait] = [1, 0];
  for (let k = 0; k < 14; k++) {
    let [openAt, dwell] = [-Infinity, 0];
    if (isLight) {
      drive.run(hop, t, v, pace, -Infinity, 0);
      let green = drive.arrive - G.sinceGreen(drive.arrive, phase) + skip * CYCLE;
      for (let n = 0; ; n++, green += CYCLE) {
        drive.run(hop, t, v, pace, neat(green + wait), 0);
        if (drive.when(hop.gate + 0.8 + who.gap) + who.time < green + LAST_OVER) break;
        if (n > 2) return first ?? { clash: { wait: CYCLE, at: 'light' }, needs: [], tail: [], pace, open: -Infinity, dwell: 0, end: neat(drive.end), speed: neat(drive.speed), begin: t, arrive: drive.arrive, leave: drive.leave };
      }
      openAt = neat(green + wait);
    } else if (kind === 'sign') [openAt, dwell] = [Infinity, neat(LOOK + wait)];
    else if (wait > 0 && kind === 'yield') {
      drive.run(hop, t, v, pace, -Infinity, 0);
      openAt = neat(drive.arrive + wait - REACT);
    }
    drive.run(hop, t, v, pace, openAt, dwell);
    if (calm) {
      // Coming to a stop while it is still green looks wrong, so take it easy on the way there
      calm = false;
      const braking = drive.arrive - (hop.way.speed * pace) / BRAKE;
      const early = LIGHTS.green - 0.6 - G.sinceGreen(braking, phase);
      const so = drive.arrive - t;
      if (drive.stood && early > 0 && so / (so + early) > SLOWEST) {
        pace = neat((pace * so) / (so + early));
        continue;
      }
    }
    const how = { ...look(hop, t, tail, who, place), pace, open: openAt, dwell, end: neat(drive.end), speed: neat(drive.speed), begin: t, arrive: drive.arrive, leave: drive.leave };
    if (!how.clash) return how;
    first ??= how;
    const { at, time, wait: more } = how.clash;
    if (at === 'tail') return first;
    const so = time - t;
    if (at === 'corner' && kind !== 'none') {
      wait += more + 0.05;
      if (isLight && wait > LAST_OVER - REACT - 1.5 - who.time) {
        if (skip) return first;
        [skip, wait] = [1, 0];
      }
      if (wait > PATIENCE) return first;
    } else {
      // Somebody is in the way before the gate: only getting there later helps
      const slower = neat((pace * so) / (so + more + 0.2));
      if (slower < SLOWEST || so < 3) return first;
      pace = slower;
      calm = false;
    }
  }
  return first;
}

/** Looks up everything the group needs for the drive just worked out. */
function look(hop, t, tail, who, place) {
  const needs = [];
  const left = [];
  let clash = null;
  const behind = NOSE + CLEAR.behind + who.gap;
  const check = (b, from, until, at, time, first) => {
    const wait = clash ? 0 : ask(b.id, from, until, who, b.place, first);
    if (wait) clash = { wait, at, time };
  };
  for (const b of tail) {
    if (b.to + behind > hop.len) {
      left.push({ ...b, to: b.to - hop.len });
      continue;
    }
    const until = drive.when(b.to + behind) + who.time + CLEAR.time;
    check(b, b.from, until, 'tail', t, !b.weak);
    needs.push({ id: b.id, from: b.from, until, place: b.place, weak: b.weak });
  }
  for (const b of hop.blocks) {
    const enter = b.from - NOSE - (b.inLane ? CLEAR.ahead : 0);
    const from = (enter <= 0 ? t + enter / Math.max(2, drive.v[0]) : b.inLane ? Math.min(drive.arrive, drive.when(enter)) : drive.when(Math.max(enter, hop.gate))) - CLEAR.time;
    const done = b.to + behind <= hop.len;
    const until = done ? drive.when(b.to + behind) + who.time + CLEAR.time : drive.end + 0.3;
    const weak = !b.inLane && hop.weak;
    check({ id: b.id, place: place + b.from }, from, until, b.inLane ? 'lane' : 'corner', from, !weak);
    if (done) needs.push({ id: b.id, from, until, place: place + b.from, weak });
    else left.push({ id: b.id, from, to: b.to - hop.len, place: place + b.from, weak });
  }
  return { clash, needs, tail: left };
}

// --- Which lane goes on to which

const lanes = [];
const laneId = new Map();
for (const way of open) way.lanes.forEach((_, i) => {
  laneId.set(`${way.id}:${i}`, lanes.length);
  lanes.push({ id: lanes.length, way, i });
});

/**
 * Traffic is planned in two parts. First the bigger streets, where a group comes with every green light. Side streets
 * help it to get from one to the next. Then the side streets, where a single car comes now and then; it may use a
 * bigger one for a while if it finds a gap there. `worth` is what a meter of a street without traffic costs, `toll`
 * what driving there costs, both in meters.
 */
const FIRST = /^(Broadway|Revere Beach Parkway|North Shore Road|Squire Road|Beach Street|Revere Beach Boulevard)$/; // where people drive most
const PARTS = [
  { name: 'bigger streets', cars: 2, every: CYCLE, worth: (w) => (isSide(w) ? 0 : FIRST.test(w.road.n) ? 1.6 : 1), toll: (w) => (isSide(w) ? 0.5 : 0), tries: 240 },
  { name: 'side streets', cars: 1, every: CYCLE * 4, worth: (w) => (isSide(w) ? 1 : 0), toll: (w) => (isSide(w) ? 0 : 0.5), tries: 90 },
];

/** What a lane can go on to, at what cost: the number of the next lane, meters, and the leg. With its own number it stays empty. */
function optionsOf({ way, i, id }, part, extra) {
  const out = [[id, Math.max(1, way.len) * part.worth(way), null]];
  for (const turn of map.turnsFrom[way.id]) {
    if (!turn.to.open) continue;
    for (const [a, b] of map.lanesFor(turn)) {
      const hop = a === i && hopOf(way, a, turn, b);
      if (!hop || !getsThrough(hop, party(part.cars, part.every))) continue;
      const straight = turn.cos > 0.75;
      const cost = (turn.about ? 20 : straight ? (a === b ? 0 : 6) : turn.sin > 0 ? 25 : way.stop.startsWith('light') ? 70 : 40) + (hop.kind === 'yield' ? 20 : 0) + part.toll(turn.to) * turn.to.len;
      out.push([laneId.get(`${turn.to.id}:${b}`), cost + extra(hop), hop]);
    }
  }
  return out;
}

/** The cheapest way to give every lane one lane to go on to, and no two the same. A lane that goes on to itself stays empty. */
function match(options) {
  const n = options.length;
  const [next, before] = [new Int32Array(n).fill(-1), new Int32Array(n).fill(-1)];
  const [u, v, best] = [new Float64Array(n), new Float64Array(n), new Float64Array(n)];
  const via = new Int32Array(n);
  const done = new Uint8Array(n);
  for (let start = 0; start < n; start++) {
    // The shortest chain of changes that gets one more lane going
    best.fill(Infinity);
    done.fill(0);
    const heap = [];
    let [row, base, end] = [start, 0, -1];
    while (end < 0) {
      for (const [to, cost] of options[row]) {
        const d = base + cost - u[row] - v[to];
        if (done[to] || d >= best[to] - 1e-12) continue;
        best[to] = d;
        via[to] = row;
        push(heap, [d, to]);
      }
      let top = pull(heap);
      while (done[top[1]]) top = pull(heap);
      const [d, to] = top;
      done[to] = 1;
      base = d;
      if (before[to] < 0) end = to;
      else row = before[to];
    }
    for (let to = 0; to < n; to++) if (done[to] && to !== end) {
      u[before[to]] += base - best[to];
      v[to] -= base - best[to];
    }
    u[start] += base;
    for (let to = end; ; ) {
      const from = via[to];
      const old = next[from];
      next[from] = to;
      before[to] = from;
      if (from === start) break;
      to = old;
    }
  }
  return next;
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

/** Follows the lanes from one to the next until each round is back where it began. */
function roundsOf(options, next, part) {
  const seen = new Uint8Array(next.length);
  const rounds = [];
  for (let first = 0; first < next.length; first++) {
    if (seen[first] || next[first] === first) continue;
    const list = [];
    for (let l = first; !seen[l]; l = next[l]) {
      seen[l] = 1;
      list.push(options[l].filter(([to, , hop]) => to === next[l] && hop).reduce((a, b) => (b[1] < a[1] ? b : a))[2]);
    }
    const who = party(part.cars, part.every);
    who.len = list.reduce((n, h) => n + h.len, 0);
    rounds.push({ hops: list, who, from: { t: 0, v: 5, tail: [] }, even: null });
  }
  return rounds;
}

// --- Timing a round

/** How much later to set off, when what comes next does not work out (s). */
const LATER = [1, 2, 3.2, 5, 7, 9.5, 12];
const UP_TO = 3;

/** Drives a round once. `usual` slows it down where nothing else does, and `holds` has legs that take a little longer. */
function lap(round, usual, holds) {
  const { hops, who, from } = round;
  eraseAll(who);
  const hows = [];
  const states = [from];
  const places = [0];
  hops.forEach((hop, k) => (places[k + 1] = places[k] + hop.len));
  const go = (k, later) => {
    const how = fit(hops[k], states[k], who, places[k], later + (holds.get(hops[k]) ?? 0), hops[k].kind === 'none' ? usual : 1);
    write(how.needs, who);
    hows[k] = how;
    states[k + 1] = { t: how.end, v: how.speed, tail: how.tail };
    return !how.clash;
  };
  for (let k = 0; k < hops.length; k++) {
    if (go(k, 0) || k === 0) continue;
    // Better to wait at one of the corners before
    search: for (let j = k - 1; j >= Math.max(0, k - UP_TO); j--) {
      const old = hows.slice(j, k + 1);
      for (const later of LATER) {
        for (let i = j; i < hows.length; i++) erase(hows[i].needs, who);
        hows.length = j;
        let fine = true;
        for (let i = j; i <= k && fine; i++) fine = go(i, i === j ? later : 0);
        if (fine) break search;
      }
      for (let i = j; i < hows.length; i++) erase(hows[i].needs, who);
      old.forEach((how, i) => {
        hows[j + i] = how;
        write(how.needs, who);
        states[j + i + 1] = { t: how.end, v: how.speed, tail: how.tail };
      });
    }
  }
  const end = states[hops.length];
  Object.assign(round, { hows, start: from.t, from: end, lap: 0 });
  const took = end.t - from.t;
  const closes = Math.abs(end.v - from.v) < 0.02;
  /** Seconds missing until the next group would be due. */
  const missing = within(-took, who.every);
  if (closes && Math.min(missing, who.every - missing) < 0.015) round.lap = neat(Math.round(took / who.every) * who.every);
  return { took, closes, missing };
}

/** Finds a way of driving a round that repeats itself to the second. */
function time(round) {
  const { hops, who } = round;
  const none = new Map();
  if (!round.even) {
    // Begin after the light where the group stands longest: whatever happened before, it leaves that one on time
    lap(round, 1, none);
    let at = -1;
    round.hows.forEach((how, i) => {
      if (hops[i].kind.startsWith('light') && how.leave - how.arrive > 2 && (at < 0 || how.leave - how.arrive > round.hows[at].leave - round.hows[at].arrive)) at = i;
    });
    if (at >= 0) {
      const how = round.hows[at];
      hops.unshift(...hops.splice(at + 1));
      round.from = { t: how.end, v: how.speed, tail: how.tail };
    }
  }
  const usual = round.even?.usual ?? 1;
  const holds = new Map(round.even?.holds);
  for (const slower of [0, 0, 0.03, 0.06, 0.09, 0.12, 0.15, 0.19, 0.23, 0.27]) {
    let pace = usual - slower;
    if (pace < 0.7) break;
    let { took, closes, missing } = lap(round, pace, holds);
    if (!round.lap && closes && !hops.some((h) => h.kind.startsWith('light'))) {
      // No light sets the clock: a little slower everywhere, and what is left at one place
      for (let k = 0; k < 6 && !round.lap && pace > 0.68; k++) {
        const easy = hops.reduce((n, h, i) => n + (h.kind === 'none' ? round.hows[i].arrive - round.hows[i].begin : 0), 0);
        if (missing > 1.5 && easy > 5) pace = neat((pace * easy) / (easy + missing - 0.5));
        else {
          const at = hops.reduce((a, b) => (Number(b.kind !== 'none') * 1000 + b.len > Number(a.kind !== 'none') * 1000 + a.len ? b : a));
          holds.set(at, (holds.get(at) ?? 0) + missing);
        }
        ({ took, closes, missing } = lap(round, pace, holds));
      }
    }
    if (round.lap) {
      round.even = { usual: pace, holds };
      return true;
    }
  }
  round.even = null;
  return false;
}

/** Times all rounds, the fastest streets first, and again as long as that solves something. */
function timeAll(rounds) {
  const speed = ({ hops, who }) => hops.reduce((n, h) => n + h.way.speed * h.len, 0) / who.len;
  rounds.sort((a, b) => speed(b) - speed(a));
  for (let sweep = 0; sweep < 5; sweep++) {
    for (const r of rounds) if (sweep === 0 || !r.lap || r.hows.some((h, i) => h.clash || isInTheWay(r, i))) time(r);
  }
}
/** Whether a leg that has to give way stands in the way of one that does not. */
function isInTheWay({ hows, who }, i) {
  return hows[i].needs.some((n) => n.weak && ask(n.id, n.from, n.until, who, n.place, false) > 0);
}
const inTrouble = (r, i) => Boolean(r.hows[i].clash) || isInTheWay(r, i);
/** Whether two groups would drive down a lane inside each other, all of it, and not only meet at a corner. */
const isInside = (r, i) => ['lane', 'tail'].includes(r.hows[i].clash?.at);

/** Finds rounds for one part of the traffic, in the gaps that earlier parts left. */
function arrange(part) {
  const taken = pages.map((page) => page?.slice());
  /** By move: something of its own, so that not everybody goes straight on, and more for every time it did not work out. */
  const costs = new Map();
  const extra = ({ key }) => costs.get(key) ?? costs.set(key, random() * 25).get(key);
  const km = (rounds) => rounds.reduce((n, r) => n + r.hops.reduce((m, h) => m + h.way.len * part.worth(h.way), 0), 0) / 1000;
  const all = lanes.reduce((n, l) => n + l.way.len * part.worth(l.way), 0) / 1000;
  let best = null;
  for (let k = 0; k < (quick ? 3 : part.tries); k++) {
    pages.length = 0;
    taken.forEach((page, id) => page && (pages[id] = page.slice()));
    const options = lanes.map((l) => optionsOf(l, part, extra));
    const rounds = roundsOf(options, match(options), part);
    timeAll(rounds);
    const even = rounds.filter((r) => r.lap);
    const bad = even.flatMap((r) => r.hops.filter((_, i) => inTrouble(r, i)));
    const inside = even.reduce((n, r) => n + r.hops.filter((_, i) => isInside(r, i)).length, 0);
    const score = km(even) - bad.length * 1.2 - inside * 15;
    if (!best || score > best.score) {
      best = { score, rounds: even };
      say(`${part.name}: ${even.length} rounds, ${km(even).toFixed(0)} of ${all.toFixed(0)} km of lanes, ${bad.length} conflicts (${inside} down a whole lane), ${rounds.length - even.length} rounds dropped`);
    }
    for (const hop of bad) costs.set(hop.key, extra(hop) + (hop.weak ? 30 : 10) + random() * 30);
    // A round that never comes out even has to go another way somewhere
    for (const r of rounds) if (!r.lap) for (let n = 0; n < 1 + r.hops.length / 40; n++) {
      const hop = r.hops[Math.floor(random() * r.hops.length)];
      costs.set(hop.key, extra(hop) + 60);
    }
  }
  // Have the diary say what was settled on
  pages.length = 0;
  taken.forEach((page, id) => page && (pages[id] = page.slice()));
  for (const r of best.rounds) {
    r.who.blocks.clear();
    r.hows.forEach((how) => write(how.needs, r.who));
  }
  best.rounds.forEach((r) => (r.contested = r.hops.map((_, i) => inTrouble(r, i))));
  return best.rounds;
}

const quick = process.argv.includes('--quick');
const rounds = PARTS.flatMap(arrange);

// --- Writing it down

const ids = new Map();
const ways = [];
const idOf = (w) => {
  if (!ids.has(w.id)) {
    ids.set(w.id, ways.length);
    ways.push([w.index, w.first, w.last, Math.round(w.start * 10), Math.round(w.end * 10), ['none', 'sign', 'light0', 'light1'].indexOf(w.stop)]);
  }
  return ids.get(w.id);
};
const via = {};
const data = {
  cut: map.extra,
  ways,
  via,
  rounds: rounds.map((r) => ({
    cars: r.who.cars,
    every: r.who.every,
    start: neat(within(r.start, r.lap)),
    lap: r.lap,
    legs: r.hops.flatMap((hop, i) => {
      const how = r.hows[i];
      const begin = i === 0 ? r.start : r.hows[i - 1].end;
      const id = idOf(hop.way);
      const { turn } = hop;
      if (turn.via.length || turn.about) via[`${id}-${idOf(turn.to)}`] = turn.about ? -1 : turn.via.map(idOf);
      const wait = hop.kind === 'sign' ? how.dwell : how.open === -Infinity ? null : how.open - begin;
      // Way, lane, pace, wait, how long it takes, speed at the end, and 1 where one gives way (2 if the plan did not solve it)
      return [id, hop.lane, Math.round(how.pace * 1000), wait === null ? null : Math.round(wait * 100), Math.round((how.end - begin) * 100), Math.round(how.speed * 100), hop.weak ? (r.contested[i] ? 2 : 1) : 0];
    }),
  })),
};
const text = JSON.stringify(data);
writeFileSync(new URL('../src/data/trafficPlan.json', import.meta.url), `${text}\n`);
say(`${rounds.length} rounds, ${rounds.reduce((n, r) => n + r.hops.length, 0)} streets, ${rounds.reduce((n, r) => n + Math.round(r.lap / r.who.every), 0)} groups on the road, ${(text.length / 1024).toFixed(0)} KB`);

if (process.argv.includes('--list')) {
  const has = new Set(rounds.flatMap((r) => r.hops.map((h) => `${h.way.id}:${h.lane}`)));
  const by = new Map();
  for (const { way, i } of lanes) {
    if (isSide(way)) continue;
    const e = by.get(way.road.n) ?? by.set(way.road.n, { km: 0, has: 0, streets: 0, none: 0 }).get(way.road.n);
    e.km += way.len;
    if (has.has(`${way.id}:${i}`)) e.has += way.len;
    if (i > 0) continue;
    e.streets += way.len;
    if (!way.lanes.some((_, k) => has.has(`${way.id}:${k}`))) e.none += way.len;
  }
  for (const [name, e] of [...by].sort((a, b) => b[1].streets - a[1].streets)) console.log(`${(name || 'ramps').padEnd(34)} ${(e.streets / 1000).toFixed(2).padStart(6)} km, traffic in ${((e.has / e.km) * 100).toFixed(0).padStart(3)}% of the lanes, ${((e.none / e.streets) * 100).toFixed(0).padStart(3)}% without any`);
}
