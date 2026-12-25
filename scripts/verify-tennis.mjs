/**
 * Plays tennis without a browser: how the ball flies and what counts as in (src/game/tennisBall.ts), who serves and
 * who wins, and hundreds of tiebreaks between two devices over a bad line (src/game/tennisMatch.ts).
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
  stdin: { contents: `export * from './src/game/tennisBall'; export * from './src/game/tennisMatch';`, resolveDir: root, loader: 'ts' },
  bundle: true,
  format: 'esm',
  platform: 'node',
  outfile: out,
  logLevel: 'error',
});
const { Flight, TennisMatch, aimBall, spoilBall, newBall, serverAt, courtAt, winnerOf, BASELINE, SINGLES_LINE, SERVICE_LINE, BALL_RADIUS } =
  await import(pathToFileURL(out).href);
rmSync(tmp, { recursive: true, force: true });

const asked = (name, usual) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? usual);
const MATCHES = asked('matches', 320);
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
function alone(seed, target = 7) {
  const r = dice(seed);
  const seen = witness();
  let time = 0;
  const match = (seen.match = new TennisMatch({ side: r() < 0.5 ? 0 : 1, target, link: null, now: () => time }, seen.news));
  const players = [new Player('me', match, r), new Player('them', match, r)];
  while (seen.won === null && time < 1500) {
    const dt = between(r, 1 / 144, 1 / 22);
    time += dt;
    for (const p of players) p.frame(dt);
    match.update(dt);
  }
  return { ...seen, time };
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
  const knock = witness();
  let time = 0;
  const r = dice(5);
  knock.match = new TennisMatch({ side: 0, target: null, link: null, now: () => time }, knock.news);
  const players = [new Player('me', knock.match, r), new Player('them', knock.match, r)];
  let mine = true;
  for (; time < 300; time += 1 / 60) {
    for (const p of players) p.frame(1 / 60);
    knock.match.update(1 / 60);
    mine &&= knock.match.server === 'me';
  }
  check(mine && !knock.scores.length && knock.calls.length > 20 && !knock.plays, 'knocking about: I always serve, and nobody counts', `${knock.calls.length} balls in 5 minutes`);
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

console.log(`\nverify:tennis ${failures ? `FAILED: ${failures}` : 'PASSED'}`);
process.exit(failures ? 1 : 0);
