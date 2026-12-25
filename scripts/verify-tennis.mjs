/**
 * Plays tennis without a browser: how the ball flies and what counts as in (src/game/tennisBall.ts), who serves and
 * who wins, hundreds of tiebreaks between two devices over a bad line (src/game/tennisMatch.ts), and then the whole
 * game with somebody at the controls (src/game/tennisEngine.ts), who should beat the bot about half the time.
 *
 *   npm run verify:tennis              add -- --matches=2000 for a longer run, --seed=5 to repeat one
 */
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-tennis-'));
const out = join(tmp, 'tennis.mjs');
buildSync({
  stdin: {
    contents: `export * from './src/game/tennisBall'; export * from './src/game/tennisMatch'; export * from './src/game/tennisBot'; export * from './src/game/tennisEngine'; export * from './src/game/tennisShots'; export * from './src/data/tennisStyles'; export { Group } from 'three';`,
    resolveDir: root,
    loader: 'ts',
  },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  logLevel: 'error',
});
// People and their clothes look at the address of the page
globalThis.window ??= Object.assign(new EventTarget(), { location: { search: '' } });
globalThis.self ??= globalThis;
const { Flight, Group, TENNIS_STYLES, TennisEngine, TennisMatch, aimBall, balanceOf, beats, botLevel, powerOf, styleFor, spoilBall, newBall, serverAt, courtAt, winnerOf, BASELINE, SINGLES_LINE, SERVICE_LINE, BALL_RADIUS } =
  await import(pathToFileURL(out).href);
rmSync(tmp, { recursive: true, force: true });

const asked = (name, usual) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? usual);
const MATCHES = asked('matches', 210);
const SEED = asked('seed', 1);
let failures = 0;
function check(ok, what, detail = '') {
  if (!ok) failures++;
  if (!ok || !what.startsWith('.')) console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${detail !== '' ? `  ${detail}` : ''}`);
}
/** The same numbers every time. */
function dice(seed) {
  let s = Math.imul(seed, 0x9e3779b1) | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const between = (r, a, b) => a + (b - a) * r();

// ---------------------------------------------------------------------------------------------------------- the ball
console.log('The ball');
{
  const r = dice(11);
  let landed = 0;
  let cleared = 0;
  const shots = 3000;
  for (let i = 0; i < shots; i++) {
    const style = ['topspin', 'slice', 'lob'][i % 3];
    const [toX, toZ] = [between(r, 2.5, BASELINE - 0.3), between(r, -SINGLES_LINE + 0.2, SINGLES_LINE - 0.2)];
    const f = new Flight(aimBall({ x: -between(r, 1, 13), y: between(r, 0.4, 1.8), z: between(r, -5, 5) }, toX, toZ, style, between(r, 0.36, 1)));
    const bounce = f.touches.find((t) => t.what === 'bounce');
    if (f.touches[0] === bounce) cleared++;
    if (f.ending === 'in' && Math.hypot(bounce.x - toX, bounce.z - toZ) < 0.01) landed++;
  }
  check(cleared === shots, 'every shot from the back of the court clears the net', `${cleared} of ${shots}`);
  check(landed === shots, 'and lands where it was aimed', `${landed} of ${shots}`);

  const drop = (x, z, serveTo = 0) => new Flight(aimBall({ x: serveTo ? -11.6 : -11, y: serveTo ? 2.4 : 1, z: serveTo * 1.5 }, x, z, 'topspin', 0.5, { serve: serveTo !== 0 }), serveTo).ending;
  const line = BALL_RADIUS * 0.9;
  const gone = BALL_RADIUS * 1.1;
  const calls = [
    ['the baseline', drop(BASELINE + line, 0), drop(BASELINE + gone, 0)],
    ['the right sideline', drop(9, SINGLES_LINE + line), drop(9, SINGLES_LINE + gone)],
    ['the left sideline', drop(9, -SINGLES_LINE - line), drop(9, -SINGLES_LINE - gone)],
    ['the service line', drop(SERVICE_LINE + line, -2, 1), drop(SERVICE_LINE + gone, -2, 1)],
    ['the middle, serving from the right', drop(5, line, 1), drop(5, gone, 1)],
    ['the middle, serving from the left', drop(5, -line, -1), drop(5, -gone, -1)],
    ['the sideline of the service box', drop(5, -SINGLES_LINE - line, 1), drop(5, -SINGLES_LINE - gone, 1)],
  ];
  for (const [where, on, over] of calls) check(on === 'in' && over === 'out', `touching ${where} is in, missing it is out`, on === 'in' && over === 'out' ? '' : `${on}, ${over}`);
  check(drop(5, 2, 1) === 'out' && drop(5, -2, -1) === 'out', 'a serve into the wrong box is out');

  const net = new Flight(spoilBall(aimBall({ x: -8, y: 1, z: 0 }, 9, 0, 'topspin', 0.5), 0.1, 0.5));
  check(net.ending === 'net' && net.closedAt === 0, 'a ball into the net cannot be hit back');
  check(net.at(9, newBall()).x < 0 && net.at(9, newBall()).y < 0.17, 'and falls down on the side it came from');
  let lets = 0;
  let cords = 0;
  for (let up = 0; up < 4; up += 0.01) {
    const at = (serveTo) => new Flight({ x: -11.6, y: 2.4, z: serveTo ? 1.5 : 0, vx: 16, vy: up, vz: serveTo ? -2.2 : 0, spin: 2 }, serveTo);
    if (at(1).ending === 'let') lets += at(1).closedAt === 0 ? 1 : -1000;
    if (at(0).touches[0].what === 'tape' && at(0).ending === 'in' && at(0).closedAt > 0) cords++;
  }
  check(lets > 0, 'a serve that clips the net and lands in is a let', `${lets} of 400 heights`);
  check(cords > 0, 'any other ball that clips the net plays on', `${cords} of 400 heights`);
  // How far from the net a ball is when it comes down for the second time, and how long that takes
  const second = (style, x, y, toX) => new Flight(aimBall({ x, y, z: 0 }, toX, 0, style, 1)).touches.find((t) => t.bounce === 2);
  const [drop1, drive] = [second('drop', -7, 1, 2.5), second('topspin', -7, 1, 8)];
  check(drop1.x < 6 && drive.x > 14, 'a drop shot dies near the net, and a drive runs through', `${drop1.x.toFixed(1)} and ${drive.x.toFixed(1)} m`);
  const smash = new Flight(aimBall({ x: -4, y: 2.5, z: 0 }, 8, 3, 'smash', 1));
  check(smash.touches[0].what === 'bounce' && smash.touches[0].at < 0.75, 'nothing is as fast as a smash', `down after ${smash.touches[0].at.toFixed(2)} s`);
  const serve = new Flight(aimBall({ x: -11.6, y: 2.4, z: 1.5 }, 5, -2, 'topspin', 0.9, { serve: true }), 1);
  check(serve.openAt === serve.touches[0].at, 'a serve can be hit back once it has bounced');

  let same = 0;
  let rests = 0;
  for (let i = 0; i < 500; i++) {
    let ball = aimBall({ x: -between(r, 0.3, 14), y: between(r, 0.2, 2.8), z: between(r, -7, 7) }, between(r, 2, 13), between(r, -5, 5), ['topspin', 'slice', 'lob'][i % 3], r());
    if (i % 4 === 0) ball = spoilBall(ball, r(), r());
    const [a, b] = [new Flight(ball), new Flight(JSON.parse(JSON.stringify(ball)))];
    if (JSON.stringify([a.touches, a.ending, a.endsAt, a.openAt, a.closedAt]) === JSON.stringify([b.touches, b.ending, b.endsAt, b.openAt, b.closedAt])) same++;
    const end = a.at(60, newBall());
    if (end.vx === 0 && end.vy === 0 && end.y < 0.17) rests++;
  }
  check(same === 500, 'a ball sent to the other device flies exactly the same there');
  check(rests === 500, 'and every ball comes to rest', `${rests} of 500`);
  const fault = new Flight(aimBall({ x: -11.6, y: 2.4, z: 1.5 }, 9, 3, 'topspin', 0.5, { serve: true }), 1);
  check(fault.meet(fault.openAt, 12, 4, 2.6) === null && fault.meet(NaN, 12, 4, 2.6) === null, 'looking for a ball that cannot be hit comes to an end');
}

// --------------------------------------------------------------------------------------------------------- the rules
console.log('The rules');
{
  const order = Array.from({ length: 13 }, (_, i) => serverAt(i)).join('');
  check(order === '0110011001100', 'one serve, then two each', order);
  check([0, 1, 2, 3].map(courtAt).join() === '1,-1,1,-1', 'from the right side first, then from the left');
  const ends = [[[7, 5], 0], [[5, 7], 1], [[7, 6], null], [[8, 6], 0], [[6, 6], null], [[11, 13], 1], [[7, 0], 0], [[6, 0], null]];
  check(ends.every(([score, who]) => winnerOf(score, 7) === who), 'to seven, and by two');
}

// --------------------------------------------------------------------------------------------------- footing and aim
console.log('Footing and aim');
{
  const waist = { x: -11, y: 1.1, z: 0 };
  const set = balanceOf(0.2, 0.1, 0, 0.8);
  const running = balanceOf(0.4, 0.1, 5.5, 0.05);
  const stretched = balanceOf(2.2, 0.1, 5.5, 0);
  check(set === 1 && running < 0.6 && running > stretched && stretched === 0, 'whoever has time to stand still hits best, and a stretch costs everything', [set, running, stretched].map((v) => v.toFixed(2)).join(' '));
  const power = (style, balance) => powerOf(style, 1, balance, waist);
  check(power('topspin', 1) > 3 * power('topspin', 0) && power('slice', 0) > 2 * power('topspin', 0), 'a slice is the way out when there is no time');
  const them = { sees: 0.35, mps: 5.5, reach: 1.8 };
  const past = (toZ, strength, foeZ) => beats(waist, 9.5, toZ, 'topspin', strength, them, 11.5, foeZ);
  check(!past(3.6, 1, 0) && past(3.6, 1, -3.4) && !past(3.6, 0.2, -3.4) && !past(-3.6, 1, -3.4), 'a ball gets past somebody who is out of position, if it is hit hard and to the open side');
}

// ---------------------------------------------------------------------------------------------------------- the play
const WORDS = new Set(['Ace', 'Winner', 'Out', 'Net', 'Fault', 'Double fault', 'Let', 'Play it again']);

/** Somebody with two hands: serves, runs, hits most balls, and misses some. */
class Player {
  constructor(who, match, r) {
    Object.assign(this, { who, match, r, plan: null, wait: 0, serving: null, seen: null });
  }

  frame(dt) {
    const { match, r, who } = this;
    if (match.stage === 'serve' && match.server === who && !match.waiting) return this.serve(dt);
    this.serving = null;
    const { shown } = match;
    if (match.stage !== 'rally' || !shown || shown.by === who) return;
    if (this.seen !== shown) {
      this.seen = shown;
      // Where they meet it, how long the swing takes, and whether they get there at all
      const at = shown.flight.meet(match.t, between(r, 1.5, 14), 9, 2.6);
      this.plan = at !== null && r() < 0.88 ? { at, from: at - between(r, 0.05, 0.42) } : null;
    }
    if (!this.plan || match.t < this.plan.from) return;
    const { at } = this.plan;
    this.plan = null;
    if (!match.canHit(who, Math.max(at, match.t + 0.004))) return;
    const { x, y, z } = shown.flight.at(Math.max(at, match.t + 0.004), newBall());
    match.strike(who, this.shot({ x: -x, y, z: -z }), Math.max(at, match.t + 0.004));
  }

  serve(dt) {
    const { match, r, who } = this;
    this.serving ??= { wait: r() < 0.03 ? between(r, 6, 12) : between(r, 0.2, 2), hold: between(r, 0.3, 0.9), done: false };
    const s = this.serving;
    s.wait -= dt;
    if (s.done || s.wait > 0) return;
    const z = match.court * 1.35;
    if (match.toss === null) return match.throwUp(who, z);
    s.hold -= dt;
    if (s.hold > 0) return;
    s.done = true;
    const long = r() < 0.2 ? 1.2 : 0;
    const from = { x: -11.5, y: between(r, 2.05, 2.5), z: z + 0.24 };
    match.serve(who, aimBall(from, between(r, 2.4, 6.1) + long, -match.court * between(r, 0.3, 3.8), 'topspin', between(r, 0.4, 1), { serve: true }), between(r, 0.17, 0.41));
  }

  shot(from) {
    const { r } = this;
    const style = r() < 0.2 ? 'slice' : r() < 0.15 ? 'lob' : 'topspin';
    const ball = aimBall(from, style === 'slice' ? 3.5 : between(r, 5, 12.2), between(r, -4, 4), style, between(r, 0.36, 0.98));
    return r() < 0.09 ? spoilBall(ball, r(), r()) : ball;
  }
}

/** What one device saw, to compare with the other. */
function witness() {
  const seen = { touches: new Map(), servers: new Map(), scores: [], calls: [], won: null, plays: 0, waited: 0, news: null, match: null };
  const shot = () => `${seen.match.turn}/${seen.match.shown.n}`;
  seen.news = {
    play: () => seen.plays++,
    hit: () => seen.servers.set(seen.match.turn, seen.match.server),
    touch: ({ at, what, x, z, in: ok }) => seen.touches.set(shot(), [...(seen.touches.get(shot()) ?? []), [at, what, x, z, ok]]),
    call: (words, point) => {
      if (!WORDS.has(words)) throw new Error(`no such call: ${words}`);
      if (seen.match.shown) seen.calls.push([shot(), words, point]);
    },
    score: (mine, theirs) => seen.scores.push([mine, theirs]),
    over: (won) => {
      if (seen.won !== null) throw new Error('over twice');
      seen.won = won;
    },
  };
  return seen;
}

/** Plays the bot's side and mine on one device. */
function alone(seed, score) {
  const r = dice(seed);
  const seen = witness();
  let time = 0;
  const side = r() < 0.5 ? 0 : 1;
  const match = (seen.match = new TennisMatch({ side, target: 7, score, link: null, now: () => time }, seen.news));
  const players = [new Player('me', match, r), new Player('them', match, r)];
  while (seen.won === null && time < 1500) {
    const dt = between(r, 1 / 144, 1 / 22);
    time += dt;
    for (const p of players) p.frame(dt);
    match.update(dt);
  }
  return { ...seen, side, time };
}

console.log('Against the bot');
{
  let done = 0;
  let fair = 0;
  let seconds = 0;
  for (let i = 0; i < 60; i++) {
    const m = alone(SEED * 1000 + i);
    seconds += m.time;
    if (m.won !== null) done++;
    const grows = m.scores.every(([a, b], n) => a + b === n + 1);
    const [a, b] = m.scores.at(-1);
    if (grows && Math.max(a, b) >= 7 && Math.abs(a - b) >= 2 && m.won === a > b && m.plays === 1) fair++;
  }
  check(done === 60, 'every match ends', `${(seconds / 60 / 60).toFixed(1)} minutes on average`);
  check(fair === 60, 'each point counts once, up to seven and by two', `${fair} of 60`);
  // As after somebody had to load the page again
  const later = [1, 2, 3, 4].map((i) => alone(SEED * 2000 + i, [5, 3]));
  const goesOn = ({ side, servers, scores }) => {
    const [first] = scores.map(([mine, theirs]) => (side ? [theirs, mine] : [mine, theirs]));
    return servers.get(1) === (serverAt(8) === side ? 'me' : 'them') && first[0] >= 5 && first[1] >= 3 && scores.every(([a, b], n) => a + b === n + 9);
  };
  check(later.every(goesOn) && new Set(later.map((m) => m.side)).size === 2, 'a match can go on from 5 to 3');
}

// ------------------------------------------------------------------------------------------------------- two devices
/** A line between two devices: late, uneven, in order. `trouble` is about one message or moment in so many. */
function line(r, world, trouble) {
  const ends = [0, 1].map(() => ({ ears: new Set(), queue: [], last: 0, base: between(r, 40, 200) / 1000 }));
  const link = (me) => ({
    send(event) {
      const to = ends[1 - me];
      let text = JSON.stringify(event);
      if (trouble.garbage && r() < 0.05) to.queue.push({ text: garbage(r, event), at: Math.max(to.last, world.time), sent: world.time });
      if (trouble.changes && r() < 0.02) text = JSON.stringify(change(r, event));
      to.last = Math.max(to.last, world.time + to.base + r() * r() * trouble.jitter);
      to.queue.push({ text, at: to.last, sent: world.time });
    },
    on(hear) {
      ends[me].ears.add(hear);
      return () => ends[me].ears.delete(hear);
    },
    opponent: () => null,
    behind: () => 0.1 + ends[me].base,
    opponentActor: () => null,
  });
  return {
    links: [link(0), link(1)],
    deliver() {
      if (world.time < world.cutUntil) return;
      ends.forEach((end, i) => {
        // While a device sleeps, its messages wait for it too
        while (end.queue.length && end.queue[0].at <= world.time && world.time >= world.asleep[i]) {
          const { text, sent } = end.queue.shift();
          const age = Math.min(2, Math.max(0, world.time - sent + (r() - 0.5) * 0.04));
          for (const hear of [...end.ears]) hear(JSON.parse(text), age);
        }
      });
    },
  };
}

const NONSENSE = [null, NaN, -1, 1e9, 'x', {}, [], [1, 2], true, '__proto__'];
const pick = (r, list) => list[Math.floor(r() * list.length)];
/** Things no honest device would send, some of them close to what it would. */
function garbage(r, like) {
  const type = pick(r, ['toss', 'hit', 'call', 'ok', 'here', 'what', like.type, '']);
  const event = { ...like, type };
  for (const key of ['turn', 'shot', 'at', 'wait', 'ball', 'how', 'z', 'score']) if (r() < 0.4) event[key] = pick(r, NONSENSE);
  if (r() < 0.3) event.ball = [-11, 2, 1, pick(r, NONSENSE), 3, 0, 1];
  if (event.turn === like.turn) event.turn = r() < 0.5 ? like.turn - 1 : like.turn + 5;
  return JSON.stringify(event);
}
/** The two devices see something different, as if one of them had worked it out wrongly. */
function change(r, event) {
  if (event.type === 'hit' && event.shot > 1) return { ...event, ball: event.ball.map((v, i) => (i < 3 ? v + 0.4 : v)) };
  if (event.type === 'call') return { ...event, how: pick(r, ['missed', 'out', 'net', 'let', 'mine']) };
  return event;
}

function together(seed, trouble) {
  const r = dice(seed);
  const world = { time: 100, cutUntil: 0, asleep: [0, 0] };
  const wire = line(r, world, trouble);
  const devices = [0, 1].map((side) => {
    const seen = witness();
    const clock = between(r, 0, 1e5);
    return { side, seen, startAt: world.time + r() * (trouble.start ?? 0.3), next: 0, fps: pick(r, [24, 30, 60, 60, 120]), clock, match: null, player: null };
  });
  const limit = world.time + 2400;
  let ended = Infinity;
  while (world.time < Math.min(limit, ended + 5)) {
    world.time += 1 / 240;
    if (trouble.cuts && r() < 1 / 240 / trouble.cuts) world.cutUntil = world.time + between(r, 0.3, 7);
    if (trouble.sleeps && r() < 1 / 240 / trouble.sleeps) world.asleep[r() < 0.5 ? 0 : 1] = world.time + between(r, 0.5, 9);
    wire.deliver();
    for (const d of devices) {
      if (world.time < d.startAt || world.time < d.next || world.time < world.asleep[d.side]) continue;
      if (!d.match) {
        d.match = d.seen.match = new TennisMatch({ side: d.side, target: 7, link: wire.links[d.side], now: () => world.time + d.clock }, d.seen.news);
        d.player = new Player('me', d.match, r);
        d.at = world.time;
      }
      const dt = Math.min(0.05, world.time - d.at);
      d.at = world.time;
      d.next = world.time + 1 / d.fps;
      d.player.frame(dt);
      d.match.update(dt);
      if (d.match.waiting) d.seen.waited += dt;
    }
    if (ended === Infinity && devices.every((d) => d.seen.won !== null)) ended = world.time;
  }
  return { devices, time: Math.min(ended, world.time) - 100, r };
}

/** Everything both of them saw has to be the same, down to the last digit. */
function agree([a, b]) {
  const wrong = [];
  if (a.seen.won === null || b.seen.won === null) wrong.push(`not over (${a.match.stage} ${a.match.points.me}-${a.match.points.them}, ${b.match.stage} ${b.match.points.me}-${b.match.points.them})`);
  else if (a.seen.won === b.seen.won) wrong.push('both won or both lost');
  const mirrored = b.seen.scores.map(([x, y]) => [y, x]);
  if (JSON.stringify(a.seen.scores) !== JSON.stringify(mirrored)) wrong.push(`scores ${JSON.stringify(a.seen.scores)} and ${JSON.stringify(mirrored)}`);
  if (!a.seen.scores.every(([x, y], n) => x + y === n + 1)) wrong.push('a point counted twice');
  for (const [turn, who] of a.seen.servers) if (b.seen.servers.has(turn) && b.seen.servers.get(turn) === who) wrong.push(`both think they ${who === 'me' ? '' : 'do not '}serve in turn ${turn}`);
  let balls = 0;
  for (const [shot, touches] of a.seen.touches) {
    const there = b.seen.touches.get(shot);
    if (!there) continue;
    // One of them may have gone on watching for longer
    const n = Math.min(touches.length, there.length);
    if (JSON.stringify(touches.slice(0, n)) !== JSON.stringify(there.slice(0, n))) wrong.push(`ball ${shot} is ${JSON.stringify(touches)} here and ${JSON.stringify(there)} there`);
    balls++;
  }
  const calls = new Map(b.seen.calls.map(([shot, words, point]) => [shot, [words, point]]));
  for (const [shot, words, point] of a.seen.calls) {
    const there = calls.get(shot);
    if (!there || !a.seen.touches.has(shot)) continue;
    if (there[0] !== words || (point === null ? there[1] !== null : there[1] === point)) wrong.push(`${shot}: "${words}" for ${point} here, "${there[0]}" for ${there[1]} there`);
  }
  return { wrong, balls };
}

console.log('Against a friend');
const LINES = [
  ['a good line', { jitter: 0.03 }],
  ['a line that is late and uneven', { jitter: 0.6, start: 4 }],
  ['a line that is cut now and then', { jitter: 0.15, cuts: 25 }],
  ['phones that fall asleep', { jitter: 0.1, sleeps: 25, start: 9 }],
  ['messages that make no sense', { jitter: 0.1, garbage: true }],
  ['devices that see something different', { jitter: 0.1, changes: true }],
  ['all of that at once', { jitter: 0.4, cuts: 40, sleeps: 40, garbage: true, changes: true, start: 9 }],
];
for (const [name, trouble] of LINES) {
  const games = Math.ceil(MATCHES / LINES.length);
  let balls = 0;
  let again = 0;
  let seconds = 0;
  let waited = 0;
  const wrong = [];
  for (let i = 0; i < games; i++) {
    const seed = SEED * 100_000 + i;
    const { devices, time } = together(seed, trouble);
    const said = agree(devices);
    balls += said.balls;
    seconds += time;
    again += devices[0].match.round;
    waited += devices[0].seen.waited;
    if (said.wrong.length) wrong.push(`game ${seed}: ${said.wrong.slice(0, 2).join('; ')}`);
  }
  const numbers = `${games} tiebreaks, ${balls} balls, ${again} points played again, ${(seconds / games / 60).toFixed(1)} minutes each`;
  check(!wrong.length, `${name}: both agree on every bounce, point and winner`, wrong.length ? `${wrong.length} of ${games}\n       ${wrong.slice(0, 4).join('\n       ')}` : numbers);
  if (trouble.cuts || trouble.sleeps) check(waited > 0, `.and play waits`, waited);
}

// ------------------------------------------------------------------------------------------------------ the whole game
/** Shots other than a drive, by the keys that make them. */
const TRICKS = [{ special: true }, { special: true, forward: true }, { special: true, backward: true }];

/**
 * Somebody with a phone: the left thumb steers, and the right one runs or hits, but not both at once. Starts running
 * `late`, stops `beside` the right spot, lets go of the button at a moment that is `off`, `aims` some of the time, and
 * is `lost` with every so many balls, which then go past. The faster a ball, the more often that happens. Some of the
 * time they slice, lob or drop it short (`tricks`), and with `always` they aim at the same place whatever happens.
 */
class Thumbs {
  constructor(skill, r) {
    Object.assign(this, { skill, r, shot: null, serve: null });
  }

  /** Usually a small mistake, now and then a big one. */
  slip(size) {
    return (this.r() + this.r() + this.r() - 1.5) * 2 * size;
  }

  press(dt, { play, ball, x, z, aimZ }, foeZ) {
    const { late, beside, off, aims, lost, tricks = 0.12, always } = this.skill;
    const keys = { forward: false, backward: false, left: false, right: false, sprint: false, shoot: false, special: false, jumpBlock: false };
    if (!play) return keys;
    if (play.stage === 'serve' && play.server === 'me') {
      this.serve ??= { wait: 0.9, hold: 0.66 + this.slip(off) };
      this.serve.wait -= dt;
      keys.shoot = this.serve.wait < 0 && this.serve.wait > -this.serve.hold;
      return keys;
    }
    this.serve = null;
    const { shown } = play;
    // Back to the middle, also after a serve that is out
    if (play.stage !== 'rally' || shown.by !== 'them' || !shown.flight.closedAt) return this.run(keys, -10.6 - x, -z, 0.5);
    if (this.shot?.of !== shown) {
      const { vx, vz } = shown.flight.start;
      const missed = this.r() < lost * (Math.hypot(vx, vz) / 12) ** 2.5;
      this.shot = { of: shown, sees: late, press: missed ? -9 : 0.75 + this.slip(off), hold: 0.53 + this.slip(off), side: this.slip(beside), back: this.slip(beside), aims: this.r() < aims, held: -1, trick: this.r() < tricks ? pick(this.r, TRICKS) : null };
    }
    const { shot } = this;
    shot.sees -= dt;
    if (shot.sees > 0) return keys;
    const at = shown.flight.meet(Math.max(play.t, shown.flight.openAt), 12, 4, 2.6) ?? play.t;
    const there = shown.flight.at(at, newBall());
    if (shot.held < 0 && at - play.t < shot.press) shot.held = 0;
    const toZ = -there.z - Math.sign(-there.z - z || 1) * 0.85 + shot.side - z;
    if (shot.held < 0) return this.run(keys, -there.x - 0.5 + shot.back - x, toZ, 0.3);
    shot.held += dt;
    if (shot.trick) Object.assign(keys, shot.held < shot.hold ? shot.trick : {});
    else keys.shoot = shot.held < shot.hold;
    const open = always ?? (foeZ > 0 ? 3 : -3);
    if (Math.abs(toZ) > 0.8) this.run(keys, 0, toZ, 0.3);
    else if ((shot.aims || always !== undefined) && Math.abs(open - aimZ) > 0.5) keys[open > aimZ ? 'right' : 'left'] = true;
    return keys;
  }

  run(keys, dx, dz, near) {
    if (Math.abs(dx) > near) keys[dx > 0 ? 'forward' : 'backward'] = true;
    if (Math.abs(dz) > near) keys[dz > 0 ? 'right' : 'left'] = true;
    return keys;
  }
}

/** The engine with stand-ins for what needs a browser. */
function table(record, angle = 0) {
  const court = { x: 40, y: 3, z: -20, length: 23.77, width: 10.97, cosA: Math.cos(angle), sinA: Math.sin(angle), fences: [] };
  const player = {
    active: true, x: 0, y: 0, z: 0, heading: 0, speed: 0, height: 1.7,
    rig: { root: new Group(), rightArmPivot: new Group() },
    humanActor: { ready: false, canSidestep: true, height: 1.7, attachToRightHand() {}, getHandWorldPosition: () => false },
    setBasketballSuppressed() {}, setExternalSportsPose() {},
  };
  const silent = new Proxy({}, { get: () => () => {} });
  return { player, court, engine: new TennisEngine(new Group(), [court], player, silent, () => record, { aspect: 0.56 }, true) };
}

function gameAgainstBot(skill, record, seed, { tennis, watch } = {}) {
  const r = dice(seed);
  Math.random = r;
  const { engine, player } = table(record);
  const hands = new Thumbs(skill, r);
  let won = null;
  let last = [0, 0];
  const opponent = { id: null, name: 'Sal', look: { person: 'nobody' }, tennis };
  engine.startMatch({ id: 'x', sport: 'tennis', court: 0, side: seed % 2, target: 7, opponent }, null, { score: (...now) => (last = now), over: (how) => (won = how) });
  watch?.(engine);
  let seconds = 0;
  for (; won === null && seconds < 1200; seconds += 1 / 40) {
    engine.update(1 / 40, player, hands.press(1 / 40, engine, engine.bot.z));
    const { x, z, aimX, aimZ, bot, ball } = engine;
    if (!Number.isFinite(x + z + aimX + aimZ + bot.x + bot.z + bot.balance + ball.x + ball.y + ball.z)) throw new Error('somebody or something is nowhere');
  }
  if (won === null || engine.match) throw new Error(`the match got stuck at ${last}`);
  return { won, seconds };
}

console.log('Walking onto a court');
{
  const { engine, player, court } = table({ won: 0, lost: 0 });
  const still = new Thumbs({}, Math.random).press(0, { play: null });
  /** Whether somebody who is this far from the net is playing, and holds a racket. */
  const at = (x) => {
    Object.assign(player, { x: court.x + x, z: court.z });
    return [engine.update(1 / 40, player, still).onCourt, engine.holdsRacket].map(Number).join('');
  };
  const seen = [at(-30), at(-12), at(-3), at(8)];
  check(seen.join(' ') === '00 00 00 00' && [player.x, player.z].join() === [court.x + 8, court.z].join() && !engine.getCameraOverride(), 'nothing starts, wherever they stand', seen.join(' '));
  engine.startMatch({ id: 'x', sport: 'tennis', court: 0, side: 0, target: 7, opponent: { id: null, name: 'Sal', look: { person: 'nobody' } } }, null, { score() {}, over() {} });
  const later = [at(-12)];
  engine.endMatch();
  later.push(at(-12), at(-30), at(-12));
  check(later.join(' ') === '11 01 00 00', 'after a match the racket stays until the player walks off', later.join(' '));
}

console.log('With somebody at the controls');
const FIRST_TIMER = { late: 0.45, beside: 0.8, off: 0.17, aims: 0.1, lost: 0.13 };
const PRACTICED = { late: 0.25, beside: 0.3, off: 0.08, aims: 0.75, lost: 0.045 };
{
  const share = (skill, record, games) => {
    const kinds = Object.keys(TENNIS_STYLES);
    const all = Array.from({ length: games }, (_, i) => gameAgainstBot(skill, record, SEED * 77 + i, { tennis: kinds[i % kinds.length] }));
    const wins = all.filter((g) => g.won).length / games;
    return [wins, `${Math.round(wins * 100)}% of ${games}, ${(all.reduce((sum, g) => sum + g.seconds, 0) / games / 60).toFixed(1)} minutes each`];
  };
  const [first, saidFirst] = share(FIRST_TIMER, { won: 0, lost: 0 }, 40);
  check(first >= 0.15 && first <= 0.85, 'somebody new wins some of their first matches against the bot', saidFirst);
  const [later, saidLater] = share(PRACTICED, { won: 20, lost: 12 }, 40);
  check(later >= 0.15 && later <= 0.85, 'a practiced player wins about half', saidLater);
  const levels = [[0, 9], [0, 2], [0, 0], [1, 0], [5, 1], [40, 3]].map(([won, lost]) => botLevel({ won, lost }));
  check(levels.every((level, i) => level >= -0.5 && level <= 1 && (!i || level > levels[i - 1])), 'the bot gets better with every win, and easier with every loss');
}
{
  // What tennis is about: hitting where the other one is not has to win far more than only getting the ball back
  const CALM = { ...PRACTICED, off: 0.11, beside: 0.45, late: 0.32, lost: 0, tricks: 0 };
  const points = (skill) => {
    const sum = { all: 0, mine: 0, earned: 0, shots: 0 };
    const watch = (engine) => {
      const { call } = engine.news;
      engine.news.call = (words, point) => {
        if (point) {
          sum.all++;
          sum.shots += engine.play.shown.n;
          if (point === 'me') sum.mine++;
          // Out of reach, or missed at a stretch
          if (point === 'me' && (words === 'Winner' || words === 'Ace' || engine.bot.balance < 0.6)) sum.earned++;
        }
        call(words, point);
      };
    };
    for (let i = 0; i < 16; i++) gameAgainstBot(skill, { won: 6, lost: 3 }, SEED * 55 + i, { watch });
    return { won: sum.mine / sum.all, earned: sum.earned / sum.mine, shots: sum.shots / sum.all };
  };
  const [open, middle] = [points({ ...CALM, aims: 1 }), points({ ...CALM, always: 0 })];
  const percent = (part) => `${Math.round(100 * part)}%`;
  check(open.won > middle.won + 0.1, 'hitting to the open court wins more points than hitting to the middle', `${percent(open.won)} and ${percent(middle.won)}`);
  check(open.earned > 0.5, 'and most of them are earned, not given away', percent(open.earned));
  check(open.shots > 3 && open.shots < 13, 'in rallies that are long enough to build something, and end', `${open.shots.toFixed(1)} shots`);

  const styles = Object.keys(TENNIS_STYLES);
  const wins = styles.map((tennis, s) => Array.from({ length: 12 }, (_, i) => gameAgainstBot({ ...PRACTICED, tricks: 0.4 }, { won: 8, lost: 5 }, SEED * 91 + s * 20 + i, { tennis }).won).filter(Boolean).length);
  check(wins.every((n) => n > 0), 'every kind of opponent can be played, and beaten', styles.map((name, i) => `${name} ${wins[i]} of 12`).join(', '));
  check(new Set([0, 1, 2, 3, 4].map(styleFor)).size === 5 && styleFor(1234567) in TENNIS_STYLES, 'and they take turns');
}
{
  let wrong = 0;
  let seconds = 0;
  for (let game = 0; game < 4; game++) {
    const r = dice(SEED * 31 + game);
    Math.random = r;
    const world = { time: 0, cutUntil: 0, asleep: [0, 0] };
    const wire = line(r, world, { jitter: 0.2 });
    const real = performance.now;
    performance.now = () => world.time * 1000;
    const sides = [0, 1].map((side) => {
      const at = { ...table({ won: 0, lost: 0 }, 1.1), hands: new Thumbs({ ...PRACTICED, tricks: 0.35 }, r), scores: [], won: null };
      const opponent = { id: 'them', name: 'Dee', look: { person: 'hooper' } };
      at.engine.startMatch({ id: 'x', sport: 'tennis', court: 0, side, target: 7, opponent }, wire.links[side], { score: (mine, theirs) => at.scores.push(side ? [theirs, mine] : [mine, theirs]), over: (won) => (at.won = won) });
      return at;
    });
    // Side 0 plays at the court's -X end and side 1 at the other, and both see the other one across the net
    let ends = true;
    const foe = (i) => -(sides[1 - i].engine.z ?? 0);
    while (world.time < 1500 && sides.some((s) => s.won === null)) {
      world.time += 1 / 40;
      wire.deliver();
      sides.forEach(({ engine, player, court, hands, won }, i) => {
        if (won !== null) return;
        engine.update(1 / 40, player, hands.press(1 / 40, engine, foe(i)));
        ends &&= ((player.x - court.x) * court.cosA + (player.z - court.z) * court.sinA) * (i ? 1 : -1) > 0;
      });
    }
    performance.now = real;
    seconds += world.time;
    if (sides[0].won === null || sides[0].won === sides[1].won || JSON.stringify(sides[0].scores) !== JSON.stringify(sides[1].scores) || !ends) wrong++;
  }
  check(wrong === 0, 'two whole games against each other end the same on both', `4 matches, ${(seconds / 4 / 60).toFixed(1)} minutes each`);
}

console.log(`\nverify:tennis ${failures ? `FAILED: ${failures}` : 'PASSED'}`);
process.exit(failures ? 1 : 0);
