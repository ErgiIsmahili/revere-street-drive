/**
 * Plays basketball without a browser: where a shot goes (src/game/hoopsFlight.ts), whose ball it is and what counts, in
 * hundreds of games between two phones over bad lines (src/game/hoopsMatch.ts), and then the whole game with somebody
 * at the controls (src/game/playerOnFoot.ts), against a friend and against the bot.
 *
 *   npm run verify:hoops              add -- --more=5 to play five times as many games, --seed=5 for other ones
 */
import { ANYTHING, ATTACKS, DEFENSES, Eye, G, Line, NEW, PRACTICED, court, dice, frame, playerOn, somebody } from './hoops-players.mjs';

const { BallFlight, DUNK, HalfCourt, HoopsMatch, TOUCH, aimShot, botSkill, canTake, crowds, dunkDrops, dunksFrom, edgeOf, flightAt, foresee, greenFor, luckFor, readEvent, readRebound, rimmed, takeOffAt, timingOfJump } = G;
const asked = (name, usual) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? usual);
const MORE = asked('more', 1);
const SEED = asked('seed', 1);
const TARGET = 11;
let failures = 0;
function check(ok, what, detail = '') {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${detail !== '' ? `  ${detail}` : ''}`);
}
const between = (r, a, b) => a + (b - a) * r();
const percent = (part, all) => `${Math.round((100 * part) / all)}%`;

// ---------------------------------------------------------------------------------------------------------- the ball
console.log('The ball');
const half = new HalfCourt({ x: 3, z: 5 }, 0.6, 0.8, 27.4, 15.3);
{
  const r = dice(11);
  /** Lets go of the ball `far` from the rim, in a random direction. */
  const letGo = (far, timing, late, layup, drops) => {
    const way = between(r, -1.45, 1.45);
    const at = (m) => [m * Math.cos(way), m * Math.sin(way)];
    const [[out, side], hands] = [at(far), at(far - 0.3)];
    return aimShot({ from: [...hands, layup ? -0.2 : -0.5], out, side, timing, late, layup, fadeaway: false }, drops, r);
  };
  let right = 0;
  let shots = 0;
  let clean = 0;
  let greens = 0;
  for (const [far, layup] of [[1.2, true], [3.4, true], [2.6, false], [4.5, false], [7.5, false], [10.5, false]]) {
    for (const [timing, drops] of [['green', true], ['early', true], ['early', false], ['late', true], ['late', false], ['miss', false]]) {
      for (let i = 0; i < 60; i++, shots++) {
        const thrown = letGo(far, timing, timing === 'late', layup, drops);
        if ((foresee(thrown, half).inAt !== null) === drops) right++;
        if (timing !== 'green' || layup || far < 6) continue;
        const ball = new BallFlight(thrown);
        while (!ball.scored && ball.t < 4) ball.step();
        greens++;
        if (!(ball.touched & (TOUCH.rim | TOUCH.board))) clean++;
      }
    }
  }
  check(right === shots, 'a shot does what was decided when it left the hand', `${right} of ${shots}`);
  check(clean === greens, 'one from the green outside drops clean', `${clean} of ${greens}`);

  let same = 0;
  for (let i = 0; i < 300; i++) {
    const thrown = letGo(between(r, 1, 11), ['early', 'late', 'miss'][i % 3], i % 2 === 0, false, i % 5 === 0);
    // The other phone gets it as text, and draws more or fewer frames
    const [here, there] = [new BallFlight(thrown), new BallFlight(JSON.parse(JSON.stringify(thrown)))];
    while (here.t < 3) here.advance(1 / 60);
    while (there.t < here.t - 1e-9) there.advance(Math.min(between(r, 0.004, 0.07), here.t - there.t));
    if (there.touched === here.touched && Math.abs(there.out - here.out) + Math.abs(there.side - here.side) + Math.abs(there.up - here.up) < 1e-9) same++;
  }
  check(same === 300, 'and flies exactly the same on another phone', `${same} of 300`);

  let [perfect, tries, odd] = [0, 0, null];
  for (let i = 0; i < 1500; i++, tries++) {
    // Also from under the basket and from behind the board
    const [out, side] = [between(r, -1.4, 3.2), between(r, -2.6, 2.6)];
    const dist = Math.max(0.1, Math.hypot(out, side));
    const away = Math.max(0, dist - 0.32) / dist;
    const thrown = aimShot({ from: [out * away, side * away, between(r, -0.75, -0.1)], out, side, timing: 'green', late: i % 2 === 0, layup: i % 3 > 0, fadeaway: false }, true, r);
    if (foresee(thrown, half).inAt !== null) perfect++;
    else odd ??= `${out.toFixed(2)}, ${side.toFixed(2)}`;
  }
  check(perfect === tries, 'a perfect one always drops, from under and behind the basket as well', `${perfect} of ${tries}${odd ? `, not from ${odd}` : ''}`);

  // A dunk goes down with nobody around. One that does not stays out, and is there to be fought for
  const rim = { x: 0, z: 0 };
  const from = { x: 2.4, z: 0 };
  const bother = (x, z, beaten = false) => dunkDrops(crowds({ x, z }, from, rim, beaten));
  const order = [bother(9, 0), bother(3.6, 0), bother(1.8, 0.9, true), bother(1.8, 0.9)];
  check(order[0] === 1 && order.every((chance, i) => i === 0 || chance < order[i - 1]), 'a dunk always goes down with nobody around, and less often the closer somebody is', order.map((chance) => percent(chance, 1)).join(' '));
  check(dunksFrom(7) > dunksFrom(4) && dunksFrom(4) > dunksFrom(0), 'and it takes a run-up', `${dunksFrom(7)}, ${dunksFrom(4)} and ${dunksFrom(0)} m`);
  const off = Array.from({ length: 400 }, () => foresee(rimmed(half, r), half));
  check(off.every((fate) => fate.inAt === null && fate.outAt === null), 'one off the rim stays out of the hoop and on the court', `${off.filter((fate) => fate.inAt === null).length} of ${off.length}, ${off.filter((fate) => fate.outAt !== null).length} out`);

  const lines = [
    ['at the top', half.isDeep(half.x(7.25, 0), half.z(7.25, 0)), half.isDeep(half.x(7.1, 0), half.z(7.1, 0))],
    ['on the wing', half.isDeep(half.x(5.2, 5.2), half.z(5.2, 5.2)), half.isDeep(half.x(5, 5), half.z(5, 5))],
    ['in the left corner', half.isDeep(half.x(0, -6.72), half.z(0, -6.72)), half.isDeep(half.x(0, -6.5), half.z(0, -6.5))],
    ['in the right corner', half.isDeep(half.x(1, 6.72), half.z(1, 6.72)), half.isDeep(half.x(1, 6.5), half.z(1, 6.5))],
  ];
  for (const [where, two, one] of lines) check(two && !one, `behind the line counts two, inside one: ${where}`);
}

// ---------------------------------------------------------------------------------------------------------- rebounds
console.log('Open shots, from close and from deep');
{
  const r = dice(5);
  /** How many open shots drop for somebody whose timing is this far off, in percent. */
  const drops = ({ timing }, dist) => {
    const deep = dist > 7.2;
    const green = greenFor(dist, deep, false);
    let sum = 0;
    for (let i = 0; i < 40_000; i++) {
      const off = Math.abs(Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r()) * timing * 1.08);
      sum += off <= green ? 1 : luckFor(deep, false) * (off > green * 2.15 ? 0.12 : 1);
    }
    return Math.round(sum / 400);
  };
  const [near, far] = [NEW, PRACTICED].map((who) => [4, 6.5, 7.5, 9, 11].map((dist) => drops(who, dist)));
  const says = (list) => list.map((n) => `${n}%`).join(' ');
  check([near, far].every((list) => list.every((n, i) => i === 0 || n < list[i - 1])), 'every step back makes it harder', `somebody new ${says(near)}, practiced ${says(far)}`);
  check(near[2] > 20 && near[2] < 40 && far[2] > 50 && far[2] < 75, 'from behind the line only good timing drops', `${near[2]}% and ${far[2]}%`);
  check(near[4] < 20 && far[4] < 45, 'and from far behind it hardly anything does', `${near[4]}% and ${far[4]}%`);
}

console.log('Rebounds');
{
  const r = dice(23);
  const hang = [];
  let right = 0;
  const misses = 400;
  for (let i = 0; i < misses; i++) {
    const [far, way] = [between(r, 2.5, 8), between(r, -1.4, 1.4)];
    const at = (m) => [m * Math.cos(way), m * Math.sin(way)];
    const [out, side] = at(far);
    const thrown = aimShot({ from: [...at(far - 0.3), -0.5], out, side, timing: ['early', 'late', 'miss'][i % 3], late: i % 2 === 0, layup: false, fadeaway: false }, false, r);
    const { looseAt } = foresee(thrown, half);
    const { out: toOut, side: toSide, high, low } = readRebound(thrown, looseAt, half);
    hang.push(high - looseAt);
    const [a, b] = [flightAt(thrown, high).from, flightAt(thrown, low).from];
    const near = (p) => Math.hypot(half.holdOut(p[0]) - toOut, half.holdSide(p[1]) - toSide) < 1.3;
    if (near(a) && near(b) && a[2] < 0.06 && low >= high) right++;
  }
  hang.sort((a, b) => a - b);
  check(right === misses, 'the ring is where the ball comes down', `${right} of ${misses}`);
  const [short, usual, long] = [0.2, 0.5, 0.95].map((part) => hang[Math.floor(part * misses)]);
  check(short > 0.5 && usual > 0.65 && long < 1.3, 'a miss hangs long enough to get there and go up for it', `${short.toFixed(2)} s, ${usual.toFixed(2)} s, ${long.toFixed(2)} s`);

  const board = { out: 2, side: 0, high: 2, low: 2.3 };
  const jumps = [-0.5, -0.17, 0, 0.17, 0.5].map((off) => timingOfJump(board, takeOffAt(board) + off));
  check(jumps.join() === 'early,good,perfect,good,late', 'the moment to jump is when the rings meet', jumps.join(', '));
  check(canTake(1.6, 3.1, 1.2, 'perfect') && !canTake(1.6, 3.1, 1.2, 'late') && !canTake(0.5, 3.1, 0, null) && canTake(0.5, 1.9, 0, null), 'a well-timed jump reaches further, and nobody gets a high ball without one');
  /** Both of them get a hand on a miss in the same moment. */
  const contest = (mine, theirs) => {
    const match = new HoopsMatch({ court: half, me: 0, target: 11, send: null, tell() {}, inReach: () => true, random: r });
    while (match.phase !== 'live') match.update(1 / 60);
    match.shoot(0, { kind: 'jumper', points: 2, timing: 'miss', hold: 0, ...aimShot({ from: [7.3, 0, -0.5], out: 7.6, side: 0, timing: 'early', late: false, layup: false, fadeaway: false }, false, r) });
    while (!match.loose) match.update(1 / 60);
    match.update(0.3);
    match.grab(0, mine);
    match.grab(1, theirs);
    while (match.phase === 'air') match.update(1 / 60);
    return match.ball;
  };
  const [close, wide] = [edgeOf(0.3, 'perfect', false), edgeOf(1.2, 'late', false)];
  check(contest(close, wide) === 0 && contest(wide, close) === 1 && contest(close, close) === 1, 'with both hands on it, position and timing decide, and otherwise the defense gets it');
}

// ------------------------------------------------------------------------------------------------ what the other sends
console.log('What the other phone sends');
{
  const shot = { kind: 'jumper', points: 2, timing: 'green', from: [7.1, 0, -0.5], v: [-5, 0, 7], hold: 0 };
  const good = [
    { type: 'check', n: 1, ball: 0, wait: 3.2, why: 'start', score: [0, 0] },
    { type: 'shot', n: 2, shot },
    { type: 'block', n: 3, at: 0.2, from: [5, 0, 0.4], v: [3, 0, 2.6] },
    { type: 'take', n: 4, ball: 1, how: 'board' },
    { type: 'cleared', n: 5 },
    { type: 'basket', n: 6, score: [2, 0] },
    { type: 'ask', n: 6, what: 'steal', at: 0 },
    { type: 'no', n: 6, what: 'steal' },
    { type: 'beat', n: 6, score: [2, 0] },
    { type: 'lost', n: 6 },
    { type: 'move', n: 6, move: 'cross' },
  ];
  check(good.every((e) => readEvent(JSON.parse(JSON.stringify(e)))?.type === e.type), 'everything there is to say is understood');
  const bad = [
    null, undefined, 7, 'shot', [], {}, { type: 'shot' }, { type: 'nothing', n: 1 }, { type: 'beat', n: 1.5, score: [0, 0] }, { type: 'beat', n: -1, score: [0, 0] },
    { type: 'beat', n: 2, score: [0] }, { type: 'beat', n: 2, score: ['1', 2] }, { type: 'beat', n: 2, score: [0, 1e9] }, { type: 'check', n: 1, ball: 2, wait: 1, why: 'start', score: [0, 0] },
    { type: 'check', n: 1, ball: 0, wait: 1e9, why: 'start', score: [0, 0] }, { type: 'check', n: 1, ball: 0, wait: 1, why: '__proto__', score: [0, 0] }, { type: 'take', n: 1, ball: 0, how: 'magic' },
    { type: 'shot', n: 1, shot: { ...shot, from: [1, 2] } }, { type: 'shot', n: 1, shot: { ...shot, v: [NaN, 0, 0] } }, { type: 'shot', n: 1, shot: { ...shot, v: [1e9, 0, 0] } },
    { type: 'shot', n: 1, shot: { ...shot, points: 11 } }, { type: 'shot', n: 1, shot: { ...shot, hold: 60 } }, { type: 'ask', n: 1, what: 'block', at: -1 }, { type: 'move', n: 1, move: 'fly' },
  ];
  const through = bad.filter((e) => readEvent(e) !== null);
  check(through.length === 0, 'and everything else is dropped', JSON.stringify(through[0]) ?? '');
  check(readEvent({ type: 'shot', n: 1, shot: { ...shot, from: [3, 1, -0.5] } }) === null, 'nobody gets two for a shot from close by');
}

// --------------------------------------------------------------------------------------------------------- the rules
/** Something in a message comes out wrong. */
function garble(message, r) {
  const roll = r();
  if (roll < 0.35) return { ...message, n: (message.n ?? 0) + Math.floor(r() * 7) - 3 };
  if (roll < 0.6) return { ...message, type: ['check', 'shot', 'block', 'take', 'cleared', 'basket', 'ask', 'no', 'beat', 'lost', 'move'][Math.floor(r() * 11)] };
  if (roll < 0.75) return { ...message, score: [99, 99] };
  if (roll < 0.9) return { ...message, ball: 7, at: -1, wait: 1e9, shot: { from: [1, 2] } };
  return null;
}

/** Calls (phone calls, that is) and tunnels: now and then one of the two sleeps, or nothing gets through for a while. */
class Trouble {
  #next;
  #until = 0;
  #who = null;
  constructor(most, r) {
    Object.assign(this, { most, r });
    this.#next = most ? between(r, 4, 34) : Infinity;
  }
  at(now) {
    if (now > this.#next && now > this.#until) {
      this.#until = now + this.r() * this.most;
      this.#next = this.#until + between(this.r, 5, 45);
      this.#who = [null, null, 0, 1][Math.floor(this.r() * 4)];
    }
    const on = now < this.#until;
    return { on, down: on && this.#who === null, asleep: on ? this.#who : null };
  }
}

/** Follows both sides of a game and notes what should never happen. */
class Watch {
  bothHaveIt = 0;
  longest = 0;
  waited = 0;
  #quiet = 0;
  #n = 0;
  see([a, b], dt, paused) {
    if (a.ball === 0 && b.ball === 1) this.bothHaveIt++;
    if (a.waiting || b.waiting) this.waited += dt;
    const n = a.n + b.n;
    this.#quiet = n !== this.#n || paused ? 0 : this.#quiet + dt;
    this.#n = n;
    this.longest = Math.max(this.longest, this.#quiet);
  }
}

/** Notes every decision a device goes by, whether it was its own or came from the other one. */
function keepLog(match) {
  const log = [];
  const enact = match.enact.bind(match);
  match.enact = (e, by, age) => {
    log.push(`${e.n} ${e.type} ${e.ball ?? ''} ${e.how ?? e.why ?? ''} by ${by}`);
    enact(e, by, age);
  };
  return log;
}

/** Two devices with nobody drawn: whoever has the ball does something at random, and so does the other one. */
function rulesOnly(seed, how) {
  const r = dice(seed);
  const DT = 1 / 30;
  const lines = [new Line(how, r), new Line(how, r)];
  const trouble = new Trouble(how.pauses, r);
  const watch = new Watch();
  let now = 0;
  const sides = [0, 1].map((me) => {
    const side = { me, over: null, told: [0, 0], from: r() * how.late };
    side.match = new HoopsMatch({
      court: half,
      me,
      target: TARGET,
      send: (event) => lines[me].send(event, now),
      random: r,
      inReach: () => r() < 0.85,
      tell: (news) => {
        if (news.type === 'over') side.over = news.by;
        if (news.type === 'score') side.told = [...side.match.score];
      },
    });
    side.log = keepLog(side.match);
    return side;
  });
  const act = ({ match, me }) => {
    const now_and_then = (perSecond) => r() < perSecond * DT;
    if (match.still) return;
    if (match.phase === 'air') {
      if (match.shooter !== me && now_and_then(0.35)) match.block(me, match.flightT);
      if (match.loose && now_and_then(2)) match.grab(me);
    } else if (match.ball === me && match.mustClear) {
      if (now_and_then(1.2)) match.takeBack(me);
    } else if (match.ball === me && now_and_then(how.lazy ? 0.05 : 0.6)) {
      const [out, side, drops] = [r() * 9, between(r, -6, 6), r() < 0.45];
      const deep = Math.hypot(out, side) > 7.2;
      const shot = { kind: 'jumper', points: deep ? 2 : 1, timing: drops ? 'green' : 'early', hold: 0 };
      match.shoot(me, { ...shot, ...aimShot({ from: [out, side, -0.5], out, side, timing: shot.timing, late: false, layup: false, fadeaway: false }, drops, r) });
    } else if (match.ball === me && now_and_then(0.5)) match.show('cross');
    else if (match.ball !== me && now_and_then(0.35)) match.steal(me);
  };
  while (now < how.most && sides.some((s) => s.over === null)) {
    now += DT;
    const { on, down, asleep } = trouble.at(now);
    for (const side of sides) {
      const heard = lines[1 - side.me].take(now, down);
      if (now < side.from) continue; // still putting the court on the screen
      for (const { message, age } of heard) side.match.hear(r() < (how.garble ?? 0) ? garble(message, r) : message, age);
      if (asleep === side.me) continue;
      side.match.update(DT);
      if (side.over === null) act(side);
    }
    watch.see(sides.map((s) => s.match), DT, on);
  }
  const [a, b] = sides;
  const agree = a.over !== null && a.over === b.over && a.told[a.over] >= TARGET && a.told[1 - a.over] < TARGET;
  return { now, watch, sides, agree, sameScore: a.told.join() === b.told.join(), sameLog: a.log.join() === b.log.join() };
}

console.log('The rules, between two phones');
{
  const usual = { delay: 0.09, jitter: 0.15, late: 1, most: 3000 };
  const cases = {
    'over a good line': { ...usual, games: 60, delay: 0.05, jitter: 0.03 },
    'over a bad line': { ...usual, games: 60, delay: 0.18, jitter: 0.5, late: 3 },
    'with phone calls and tunnels': { ...usual, games: 60, pauses: 12 },
    'with lost messages': { ...usual, games: 60, lose: 0.02 },
    'with garbled messages': { ...usual, games: 120, garble: 0.03, pauses: 4 },
    'with nobody doing much': { ...usual, games: 10, lazy: true, most: 9000 },
  };
  for (const [name, how] of Object.entries(cases)) {
    const games = Array.from({ length: how.games * MORE }, (_, i) => rulesOnly(SEED * 1e4 + i, how));
    // What went missing or came out wrong can cost a basket, but never the agreement on who won
    const unsound = how.lose || how.garble;
    const agree = games.filter((g) => g.agree && (how.garble || g.sameScore) && (unsound || g.sameLog)).length;
    const both = games.reduce((sum, g) => sum + g.watch.bothHaveIt, 0);
    const longest = Math.max(...games.map((g) => g.watch.longest));
    const ok = agree === games.length && (how.garble || both === 0) && longest < (how.garble ? 45 : 22);
    check(ok, `${name}: both agree, and it goes on`, `${agree} of ${games.length} games, at most ${longest.toFixed(0)} s without a decision${both ? `, ${both} frames with two balls` : ''}`);
  }
}

// --------------------------------------------------------------------------------------------------- against a friend
/** One phone: the player, the friend as they are seen here, and what goes over the line. */
class Phone {
  over = null;
  told = [0, 0];
  problems = [];
  #ears = new Set();
  #meter = new G.MotionMeter();
  #how = G.still();
  #pace = new G.PosePace();

  constructor(me, where, line, kind, r, now) {
    Object.assign(this, { me, line, r });
    this.player = playerOn(where);
    this.player.x += me * 2;
    this.somebody = somebody(this.player, kind, r);
    const card = { id: 'friend', name: me ? 'Ann' : 'Dee', look: { person: 'hooper' }, vehicle: { car: 'camry', paint: null } };
    this.friend = new G.Friend(card, 1 - me, false, now);
    // Their body is not drawn here, but it says what they do
    this.body = { ready: true, canDribble: false, lastPose: { dt: 0, anim: 'idle' }, getHandWorldPosition: () => false, getBallWorldPosition: () => false };
  }

  start(target, clock) {
    const seen = () => (this.friend.pose?.kind === 'foot' ? this.friend.pose : null);
    const link = {
      send: (event) => this.line.send({ event }, clock()),
      on: (hear) => {
        this.#ears.add(hear);
        return () => this.#ears.delete(hear);
      },
      opponent: seen,
      opponentActor: () => seen() && Object.assign(this.body, { lastPose: seen().body }),
    };
    const setup = { id: 'm1', sport: 'basketball', court: 0, side: this.me, target, opponent: { id: 'friend', name: this.friend.card.name, look: this.friend.card.look } };
    this.player.startMatch(setup, link, {
      score: (mine, theirs) => {
        if (mine < this.told[0] || theirs < this.told[1]) this.problems.push('the score went down');
        this.told = [mine, theirs];
      },
      over: (won) => {
        if (this.over !== null) this.problems.push('it ended twice');
        if (this.player.match) this.problems.push('still in the game when it is over');
        this.over = won;
      },
    });
    this.match = this.player.game;
    this.log = keepLog(this.match);
    // Kept, since the player lets go of the game when it is over
    this.half = this.player.half;
  }

  hear({ message, sent, age }, now) {
    if (message.event) return this.#ears.forEach((hear) => hear(message.event, age));
    const heard = G.unpackPose(message.pose);
    if (heard) this.friend.hear({ at: sent, ...heard }, now);
    else this.problems.push('a pose got lost');
  }

  frame(now, dt) {
    const { player, match } = this;
    this.friend.update(now);
    frame(player, match && this.over === null ? this.somebody.keys(dt) : {}, dt);
    this.#say(now);
    const { at } = player.ball;
    if (!Number.isFinite(player.x + player.z + at.x + at.y + at.z)) this.problems.push('nowhere');
    if (!player.match) return;
    const [out, side] = [this.half.out(player.x, player.z), this.half.side(player.x, player.z)];
    if (Math.abs(side) > this.half.sideLine + 0.3 || out > this.half.halfLine + 0.3 || out < -1.9) this.problems.push(`out of bounds at ${out.toFixed(1)}, ${side.toFixed(1)}`);
    const holder = match.phase === 'live' && match.ball === this.me ? player : null;
    if (holder && Math.hypot(at.x - player.x, at.z - player.z) > 4) this.problems.push('the ball is not with whoever has it');
  }

  /** Tells the other phone where the player is, as src/net/room.ts does. */
  #say(now) {
    const { x, y, z, heading, speed, jump, humanActor } = this.player;
    const pose = { kind: 'foot', x, y, z, heading, speed, jump, kit: true, racket: false, body: humanActor.lastPose };
    this.#meter.measure(pose, now, this.#how);
    if (!this.#pace.due(pose, this.#how, now, 4)) return;
    this.#pace.told(pose, this.#how, now);
    this.line.send({ pose: G.packPose({ pose, how: this.#how, quiet: this.#pace.quiet(pose, this.#how, 4), leaps: this.#meter.leaps }) }, now);
  }
}

/** A whole game between two phones, each with somebody at the controls. */
function friends(seed, how) {
  const r = dice(seed);
  Math.random = r;
  const dt = 1 / (how.frames ?? 60);
  const where = court();
  const lines = [new Line(how, r), new Line(how, r)];
  const trouble = new Trouble(how.pauses, r);
  const watch = new Watch();
  let now = 10;
  const phones = [0, 1].map((me) => new Phone(me, where, lines[me], how.kind ?? PRACTICED, r, now));
  const from = [now + 0.3 + r() * how.late, now + 0.3 + r() * how.late];
  let apart = 0;
  while (now < how.most && phones.some((p) => p.over === null)) {
    now += dt;
    const { on, down, asleep } = trouble.at(now);
    for (const phone of phones) {
      for (const heard of lines[1 - phone.me].take(now, down)) phone.hear(heard, now);
      if (asleep === phone.me) continue;
      if (!phone.match && now > from[phone.me]) phone.start(TARGET, () => now);
      phone.frame(now, dt);
    }
    const [a, b] = phones.map((p) => p.match);
    if (!a || !b) continue;
    watch.see([a, b], dt, on);
    // On a usual line, both see the ball in the same place once a shot is well on its way
    if (how.close && a.n === b.n && a.phase === 'air' && b.phase === 'air' && Math.min(a.flightT - a.shot.hold, b.flightT - b.shot.hold) > 0.75 && !a.blocked && !a.loose) {
      apart = Math.max(apart, phones[0].player.ball.at.distanceTo(phones[1].player.ball.at));
    }
  }
  const [a, b] = phones;
  const agree = a.over !== null && b.over === !a.over && a.told.join() === [...b.told].reverse().join() && Math.max(...a.told) >= TARGET && Math.min(...a.told) < TARGET;
  return { now: now - 10, watch, phones, apart, problems: [...a.problems, ...b.problems], agree: agree && a.log.join() === b.log.join(), log: a.log };
}

/** Whether there is no ball, no camera of the court and nothing on screen, and the controls just walk. */
function walksAround(player) {
  const quiet = () => player.ballState === 'hidden' && !player.activeCourt && !player.getCameraOverride() && !player.hud.onCourt;
  frame(player, {}, 1 / 60);
  const before = quiet();
  const { x, z, heading } = player;
  for (let i = 0; i < 60; i++) frame(player, { forward: true, shoot: i % 20 < 10 }, 1 / 60);
  const ahead = (player.x - x) * Math.sin(heading) - (player.z - z) * Math.cos(heading);
  return before && quiet() && ahead > 3 && Math.abs(player.heading - heading) < 1e-6;
}

console.log('On a court without a game');
{
  const where = court();
  const player = playerOn(where);
  const clothes = [];
  player.humanActor.wearKit = (kit) => clothes.push(kit);
  check(walksAround(player) && !clothes.includes(true), 'it is a place like any other: no ball, no jersey, and they just walk');
  player.startMatch({ id: 'm1', sport: 'basketball', court: 0, side: 0, target: 5, opponent: { id: null, name: 'Bot', look: { person: 'ped_m4' } } }, null, { score() {}, over() {} });
  frame(player, {}, 1 / 60);
  check(player.hud.onCourt && player.ballState === 'mine' && clothes.at(-1), 'a game brings the ball and the jersey');
  player.endMatch();
  check(walksAround(player) && clothes.at(-1), 'after leaving it they walk around again, still in the jersey');
  Object.assign(player, { x: where.x + 40, z: where.z });
  frame(player, {}, 1 / 60);
  Object.assign(player, { x: where.x, z: where.z });
  frame(player, {}, 1 / 60);
  check(!clothes.at(-1), 'until they have been off the court');
}

console.log('The buttons and the joystick on the screen');
{
  // On foot in the city, seen from behind: where they are after a second, ahead and to the right of where they started
  const walked = (x, y, keys = null) => {
    const player = playerOn(court());
    Object.assign(player, { x: 400, z: 400, heading: 0 });
    for (let i = 0; i < 60; i++) frame(player, keys ?? { stick: { x, y }, ...G.pressesOf({ x, y }) }, 1 / 60);
    return [400 - player.z, player.x - 400, player.heading];
  };
  const [up, half, side, back, slant] = [walked(0, 1), walked(0, 0.4), walked(1, 0), walked(0, -1), walked(-0.6, 0.6)];
  const keys = walked(0, 0, { forward: true });
  check(Math.abs(up[0] - keys[0]) < 0.01 && Math.abs(up[1]) < 0.01, 'the joystick straight up walks straight ahead, as fast as a key', `${up[0].toFixed(1)} m in a second`);
  check(half[0] > 1 && half[0] < up[0] * 0.65, 'half way up is a stroll', `${half[0].toFixed(1)} m`);
  check(side[1] > 1 && side[2] > 1.5 && slant[1] < -0.5 && slant[0] > 1.5, 'to a side they turn and walk that way');
  check(back[0] < -2 && Math.abs(back[2]) < 0.01, 'and pulled down they step back');

  const button = Object.assign(new EventTarget(), { classList: { toggle() {}, remove() {} }, setPointerCapture() {} });
  const held = new G.HeldButtons({ shoot: button });
  const press = (type) => button.dispatchEvent(new Event(type, { cancelable: true }));
  const frames = [];
  const look = () => {
    frames.push(held.has('shoot') ? 1 : 0);
    held.looked();
  };
  const before = performance.now();
  press('pointerdown');
  look();
  look();
  press('pointerup');
  look();
  press('pointerdown');
  press('pointerup');
  look();
  look();
  check(frames.join('') === '11010', 'one is on for as long as it is held, and a tap between two frames counts', frames.join(''));
  check(held.changedAt >= before && held.changedAt <= performance.now(), 'and it knows when that was');
}

console.log('Against a friend, with somebody at the controls on both phones');
{
  const usual = { delay: 0.09, jitter: 0.12, late: 1, most: 3000 };
  const cases = {
    'at home': { ...usual, games: 8, delay: 0.05, jitter: 0.03, close: true },
    'on cellular': { ...usual, games: 8, late: 3, close: true },
    'on a very bad line': { ...usual, games: 6, delay: 0.2, jitter: 0.5 },
    'with phone calls and tunnels': { ...usual, games: 24, pauses: 12 },
    'new to it, at 25 frames a second': { ...usual, games: 4, frames: 25, kind: NEW },
    'pressing anything': { ...usual, games: 6, kind: ANYTHING },
  };
  const all = [];
  for (const [name, how] of Object.entries(cases)) {
    const games = Array.from({ length: how.games * MORE }, (_, i) => friends(SEED * 1e4 + 500 + i, how));
    all.push(...games);
    const agree = games.filter((g) => g.agree).length;
    const problems = games.flatMap((g) => g.problems);
    const both = games.reduce((sum, g) => sum + g.watch.bothHaveIt, 0);
    const longest = Math.max(...games.map((g) => g.watch.longest));
    const apart = Math.max(...games.map((g) => g.apart));
    const minutes = games.reduce((sum, g) => sum + g.now, 0) / games.length / 60;
    check(
      agree === games.length && problems.length === 0 && both === 0 && longest < 24 && apart < 0.8,
      `${name}: same ball, same score, same winner`,
      `${agree} of ${games.length} games of ${minutes.toFixed(1)} min${how.close ? `, a shot is seen at most ${(apart * 100).toFixed(0)} cm apart` : ''}${problems.length ? `, ${problems[0]}` : ''}`
    );
  }
  const count = (what) => all.reduce((sum, g) => sum + g.log.filter((line) => line.includes(what)).length, 0) / all.length;
  const usually = ['steal', 'block', 'board', 'cleared', 'out', 'clock'].map((what) => `${count(what).toFixed(1)} ${what}`);
  check(count('steal') > 0.3 && count('block') > 0.3 && count('board') > 3, 'they steal, block and rebound', `a game: ${usually.join(', ')}`);

  // Somebody leaves in the middle
  const r = dice(3);
  const phones = [0, 1].map((me) => new Phone(me, court(), new Line({ delay: 0.05, jitter: 0 }, r), PRACTICED, r, 0));
  let now = 0;
  const play = (seconds, on) => {
    for (const until = now + seconds; now < until; now += 1 / 60) {
      for (const phone of phones) {
        for (const heard of phones[1 - phone.me].line.take(now, !on)) phone.hear(heard, now);
        if (on || phone.me === 0) phone.frame(now, 1 / 60);
      }
    }
  };
  play(0.5, true);
  for (const phone of phones) phone.start(TARGET, () => now);
  play(6, true);
  const { player } = phones[0];
  play(3, false);
  const [x, z, hud] = [player.x, player.z, player.update(0, {}, { resolveCircle: () => ({}) }, 999, 999)];
  play(2, false);
  check(hud.match.waiting && player.x === x && player.z === z, 'when the other one goes quiet, everything stands still');
  player.endMatch();
  play(1, false);
  check(player.match === null && phones[0].over === null && walksAround(player), 'whoever is left walks around again', player.ballState);
}

// --------------------------------------------------------------------------------------------------- against the bot
/** Somebody of the story (src/data/kings.ts) as the engine needs them, after they have won this many games. */
const madeUp = ({ name, looks, height, style, level }, easier = 0) => ({ name, look: looks[0], height, style, level: level - easier });

/** A whole game against a bot as good as this record calls for, or against somebody of the story after `lost` games against them. */
function againstBot(seed, kind, record, { king = null, lost = 0, watch, frames = 60 } = {}) {
  const target = king?.target ?? TARGET;
  const r = dice(seed);
  Math.random = r;
  const player = playerOn(court());
  player.record = () => record;
  let over = null;
  let told = [0, 0];
  const who = king ? madeUp(king, lost * king.easier) : { name: 'Bot', look: { person: 'ped_m4' } };
  const team = king?.team && { mates: king.team.mates.map((who) => madeUp(who)), partners: king.team.partners.map((who) => madeUp(who, lost * king.easier)) };
  const setup = { id: 'm1', sport: 'basketball', court: 0, side: king ? 0 : seed & 1, target, opponent: { id: null, ...who }, team };
  player.startMatch(setup, null, { score: (...score) => (told = score), over: (won) => (over = won) });
  watch?.(player);
  const log = keepLog(player.game);
  const did = team ? watchTeam(player) : watchShots(player);
  const hands = somebody(player, kind, r);
  const eye = new Eye(player);
  const dt = 1 / frames;
  let t = 0;
  for (; over === null && t < 1200; t += dt) {
    frame(player, hands.keys(dt), dt);
    eye.look(dt);
    did.look?.();
  }
  return { won: over, t, told, log, seen: eye.seen, did, free: player.match === null && walksAround(player) };
}

/** Where the bot shoots from, how often it shakes the player off, and what becomes of the shots of both. */
function watchShots({ game, bot }) {
  const seen = { deep: 0, mid: 0, rim: 0, moves: 0, blocks: 0, faced: 0, rimIn: 0, wild: 0 };
  const { onMove } = bot;
  bot.onMove = (move) => {
    seen.moves++;
    onMove(move);
  };
  const enact = game.enact.bind(game);
  game.enact = (e, by, age) => {
    if (e.type === 'shot' && by === 1) seen[e.shot.points === 2 ? 'deep' : e.shot.kind === 'jumper' || e.shot.kind === 'fadeaway' ? 'mid' : 'rim']++;
    if (e.type === 'shot' && by === 1 && bot.flings) seen.wild++;
    if (e.type === 'shot' && by === 0) seen.faced++;
    if (e.type === 'block' && game.shooter === 0) seen.blocks++;
    if (e.type === 'basket' && game.shooter === 1 && game.shot?.points === 1 && (game.shot.kind === 'layup' || game.shot.kind === 'dunk')) seen.rimIn++;
    enact(e, by, age);
  };
  return seen;
}

/** With teammates: who does what, and what should never happen. */
function watchTeam(player) {
  const { game, team } = player;
  const seen = { times: {}, wrong: new Set() };
  const count = (who, what) => (seen.times[`${team.nameOf(who)} ${what}`] = (seen.times[`${team.nameOf(who)} ${what}`] ?? 0) + 1);
  const enact = game.enact.bind(game);
  game.enact = (e, by, age) => {
    enact(e, by, age);
    if (e.type === 'shot' || e.type === 'basket') count(team.shooter, e.type);
    if (e.type === 'take') count(team.holder, e.how);
  };
  const passTo = team.passTo.bind(team);
  team.passTo = (to, from) => {
    const before = team.pass;
    passTo(to, from);
    if (team.pass && team.pass !== before) count(from, 'pass');
  };
  seen.look = () => {
    if (!player.game) return;
    if (game.phase !== 'live') return;
    if (!team.holder) seen.wrong.add('nobody has the ball');
    else if ((team.isOurs(team.holder) ? 0 : 1) !== game.ball) seen.wrong.add('the wrong side has the ball');
    else if (!team.passing) {
      const { x, z } = team.holder === 'me' ? player : team.holder;
      if (Math.hypot(player.ball.at.x - x, player.ball.at.z - z) > 4) seen.wrong.add('the ball is not with whoever has it');
    }
  };
  return seen;
}

/** What was odd in these games, in words. */
const oddIn = (games) => {
  const odd = new Map();
  for (const g of games) for (const [what, times] of g.seen) odd.set(what, (odd.get(what) ?? 0) + times);
  return [...odd].map(([what, times]) => `${what} (${times} frames)`).join(', ');
};

console.log('Against the bot');
{
  const play = (kind, ahead, games) => {
    const played = Array.from({ length: games * MORE }, (_, i) => againstBot(SEED * 1e4 + 900 + i, kind, { won: ahead, lost: 0 }));
    const won = played.filter((g) => g.won).length;
    const minutes = played.reduce((sum, g) => sum + g.t, 0) / played.length / 60;
    return { played, share: won / played.length, says: `${percent(won, played.length)} of ${played.length}, ${minutes.toFixed(1)} min each` };
  };
  const first = play(NEW, 0, 150);
  const best = play(PRACTICED, 60, 150);
  const played = [...first.played, ...best.played];
  check(played.every((g) => g.won !== null && g.free), 'every game ends, and then the player is free again', `${played.length} games`);
  check(played.every((g) => g.won === g.told[0] >= TARGET && g.won !== g.told[1] >= TARGET), 'whoever gets to 11 first has won');
  // Over many games it is about 49% and 36%
  check(first.share > 0.3 && first.share < 0.8, 'somebody new wins about every other of their first games', first.says);
  check(best.share > 0.3 && best.share < 0.7, 'and somebody practiced about every other against the best bot', best.says);

  const skills = [-9, -3, 0, 5, 20, 90].map((ahead) => botSkill(ahead < 0 ? { won: 0, lost: -ahead } : { won: ahead, lost: 0 }));
  check(skills.every((s, i) => s >= 0 && s <= 1 && (i === 0 || s >= skills[i - 1])), 'it gets better with every game the player wins, and easier again when they lose', skills.map((s) => s.toFixed(2)).join(' '));

  // Rebounds are won with the feet and the timing, not by luck
  const boards = (kind, record, games) => {
    const sum = { own: [0, 0], theirs: [0, 0], air: 0, all: 0 };
    const watch = (player) => {
      const { game } = player;
      const me = player.match.side;
      const enact = game.enact.bind(game);
      game.enact = (e, by, age) => {
        if (e.type === 'take' && e.how === 'board') {
          const mine = e.ball === me;
          (game.shooter === me ? sum.own : sum.theirs)[mine ? 0 : 1]++;
          sum.all++;
          if ((mine ? player.jumpY : player.bot.jump) > 0.2) sum.air++;
        }
        enact(e, by, age);
      };
    };
    for (let i = 0; i < games * MORE; i++) againstBot(SEED * 1e4 + 300 + i, kind, record, { watch });
    const share = ([won, lost]) => won / Math.max(1, won + lost);
    return { own: share(sum.own), theirs: share(sum.theirs), air: sum.air / sum.all, all: (sum.own[0] + sum.theirs[0]) / sum.all };
  };
  const even = { won: 10, lost: 0 };
  const [able, lazy, blind] = [boards(PRACTICED, even, 100), boards({ ...PRACTICED, boxes: 0 }, even, 100), boards({ ...PRACTICED, boards: 0.45 }, even, 100)];
  const all = (part) => percent(part, 1);
  check(able.own > 0.15 && able.own < 0.5 && able.theirs > 0.55, 'most rebounds go to the defense, and a good share back to whoever missed', `${all(able.own)} of their own misses, ${all(able.theirs)} of the bot's`);
  check(able.air > 0.7, 'nearly all are taken in the air', all(able.air));
  check(able.theirs > lazy.theirs + 0.04, 'boxing out wins rebounds', `${all(able.theirs)} instead of ${all(lazy.theirs)}`);
  check(able.all > blind.all + 0.06, 'and so does jumping at the right moment', `${all(able.all)} instead of ${all(blind.all)}`);

  // What has to happen between a steal and a basket, in all of these games
  let early = 0;
  for (const { log } of played) {
    let owes = false;
    let holder = 0;
    for (const line of log) {
      const [, type, ball, why] = line.split(' ');
      if (type === 'take') {
        owes = why === 'steal' || Number(ball) !== holder;
        holder = Number(ball);
      } else if (type === 'check') [owes, holder] = [false, Number(ball)];
      else if (type === 'cleared') owes = false;
      else if (type === 'shot' && owes) early++;
    }
  }
  check(early === 0, 'nobody shoots before taking it back behind the arc');

  // A phone may draw 25 frames a second and a new computer 144, and the green has to be as wide on both
  const strong = { won: 16, lost: 0 };

  // A dunk is a good shot, and not one that nothing can be done about
  {
    const seen = { dunks: 0, in: 0, blocked: 0, shots: 0, far: 0 };
    for (const [i, record] of [{ won: 0, lost: 0 }, even, strong].flatMap((record) => Array(40 * MORE).fill(record)).entries()) {
      againstBot(SEED * 1e4 + 6000 + i * 2, PRACTICED, record, { watch: (player) => {
        const { game, half } = player;
        const enact = game.enact.bind(game);
        const isDunk = () => game.shooter === 0 && game.shot?.kind === 'dunk';
        game.enact = (e, by, age) => {
          if (e.type === 'block' && isDunk()) seen.blocked++;
          if (e.type === 'basket' && isDunk()) seen.in++;
          if (e.type === 'shot' && by === 0) {
            seen.shots++;
            if (e.shot.kind === 'dunk') [seen.dunks, seen.far] = [seen.dunks + 1, Math.max(seen.far, Math.hypot(half.out(player.x, player.z), half.side(player.x, player.z)))];
          }
          enact(e, by, age);
        };
      } });
    }
    const [falls, stopped, often] = [seen.in / seen.dunks, seen.blocked / seen.dunks, seen.dunks / seen.shots];
    check(falls > 0.55 && falls < 0.85 && stopped > 0.03 && often < 0.2, 'dunks usually go in, but not always, and some are blocked', `${all(falls)} of ${seen.dunks} go in, ${all(stopped)} are blocked, ${all(often)} of all shots, from ${seen.far.toFixed(1)} m at most`);
    check(seen.far <= DUNK.sprint + 0.01, 'and nobody takes off for one from far away');
  }

  const share = (games) => games.filter((g) => g.won).length / games.length;
  const many = (kind, record, games, how) => Array.from({ length: games * MORE }, (_, i) => againstBot(SEED * 1e4 + 100 + i, kind, record, how));
  const speeds = [25, 60, 144].map((frames) => ({ frames, share: share(many(PRACTICED, strong, 100, { frames })) }));
  const gap = Math.max(...speeds.map((s) => s.share)) - Math.min(...speeds.map((s) => s.share));
  check(gap < 0.32, 'a slow phone is no handicap', speeds.map((s) => `${all(s.share)} at ${s.frames} frames a second`).join(', '));

  // Exactly toward the ball instead of in one of eight directions
  const thumb = many({ ...PRACTICED, stick: true }, strong, 100);
  const other = speeds.find((s) => s.frames === 60).share;
  check(thumb.every((g) => g.seen.size === 0) && Math.abs(share(thumb) - other) < 0.22, 'and with the joystick on a phone they do as well as with keys', `${all(share(thumb))} and ${all(other)}`);

  // The best bot gets used to a move, and doing one thing over and over is no way to beat it
  const only = (trick) => share(many({ ...PRACTICED, trick }, { won: 90, lost: 0 }, 150));
  const [attacks, defenses] = [ATTACKS, DEFENSES].map((list) => list.map((trick) => [trick, only(trick)]));
  const tell = (list) => list.map(([trick, won]) => `${trick} ${all(won)}`).join(', ');
  check(attacks.every(([, won]) => won < 0.88), 'no single move always beats the best bot, even with good timing', tell(attacks));
  check(defenses.every(([, won]) => won < 0.65), 'and neither does pressing one button on defense', tell(defenses));

  // Whatever is pressed, at any speed
  const wild = [22, 30, 60, 120].flatMap((frames) => many(ANYTHING, { won: 3, lost: 0 }, 20, { frames }));
  const odd = oddIn([...wild, ...played]);
  check(wild.every((g) => g.won !== null && g.free), 'pressing anything at all still ends in a result', `${wild.length} games, ${wild.filter((g) => g.won).length} won`);
  check(odd === '', 'and nobody ever stands, jumps or gets offered what cannot be', odd);
}

console.log('How it feels');
{
  globalThis.window.innerWidth = 390;
  globalThis.window.innerHeight = 760;
  const deg = 180 / Math.PI;
  const worst = { cameraTurn: 0, cameraJump: 0, turn: 0, step: 0, late: 0, off: 0 };
  // How far to the side a phone held upright shows, see cameraRig.ts
  const aspect = 390 / 760;
  const edge = (fov) => Math.atan(Math.tan(((fov + 0.75 * (1 - aspect) * 24) / 2 / deg)) * aspect) * deg;
  let waits = 0;
  let plays = 0;
  for (const [i, king] of [...G.KINGS, ...G.KINGS].entries()) {
    const watch = (player) => {
      let last = null;
      const update = player.update.bind(player);
      player.update = (dt, ...rest) => {
        const said = update(dt, ...rest);
        const { game } = player;
        if (!game) return said;
        const c = player.getCameraOverride();
        const now = { phase: game.phase, x: player.x, z: player.z, heading: player.heading, cam: [c.camX, c.camY, c.camZ], look: Math.atan2(c.lookX - c.camX, -(c.lookZ - c.camZ)), v: [player.velX, player.velZ] };
        if (last && last.phase !== 'meet' && dt > 0) {
          const turned = (a, b) => Math.abs(Math.atan2(Math.sin(b - a), Math.cos(b - a))) * deg;
          worst.cameraTurn = Math.max(worst.cameraTurn, turned(last.look, now.look) / dt);
          worst.cameraJump = Math.max(worst.cameraJump, Math.hypot(...now.cam.map((v, k) => v - last.cam[k])) / dt);
          worst.off = Math.max(worst.off, turned(now.look, Math.atan2(player.x - c.camX, -(player.z - c.camZ))) / edge(c.fov));
          worst.turn = Math.max(worst.turn, turned(last.heading, now.heading) / dt);
          if (game.phase === 'live' && last.phase === 'live') worst.step = Math.max(worst.step, Math.hypot(now.v[0] - last.v[0], now.v[1] - last.v[1]) / dt);
          if (last.phase === 'check') waits += dt;
          if (last.phase === 'check' && now.phase === 'live') {
            plays++;
            const mine = game.ball === player.match.side;
            if (!player.team) worst.late = Math.max(worst.late, Math.hypot(player.half.out(player.x, player.z) - (mine ? 7.55 : 5.5), player.half.side(player.x, player.z)));
          }
        }
        last = now;
        return said;
      };
    };
    againstBot(SEED * 1e4 + 8000 + i, i % 2 ? NEW : PRACTICED, { won: 3, lost: 0 }, { king, watch });
  }
  check(worst.cameraTurn < 330 && worst.cameraJump < 40, 'the camera never whips around and never cuts', `at most ${worst.cameraTurn.toFixed(0)} degrees and ${worst.cameraJump.toFixed(0)} m in a second`);
  check(worst.off < 0.97, 'and the player never gets out of the picture, on a phone held upright', `at most ${percent(worst.off, 1)} of the way to the edge`);
  check(worst.turn < 760 && worst.step < 180, 'nobody turns around in no time, or changes direction without a step', `at most ${worst.turn.toFixed(0)} degrees a second, ${worst.step.toFixed(0)} m/s in a second`);
  check(worst.late < 0.6, 'after a basket everybody runs back, and is there when the ball is live', `at most ${(worst.late * 100).toFixed(0)} cm off, after ${plays} checks of ${(waits / plays).toFixed(1)} s`);

  // Presses that come a little early, and moves that go where the thumb points
  const start = (king = null) => {
    Math.random = dice(77);
    const player = playerOn(court());
    player.record = () => ({ won: 3, lost: 0 });
    const team = king?.team && { mates: king.team.mates.map((who) => madeUp(who)), partners: king.team.partners.map((who) => madeUp(who)) };
    player.startMatch({ id: 'm', sport: 'basketball', court: 0, side: 0, target: 11, opponent: { id: null, ...madeUp(king ?? G.KINGS[1]) }, team }, null, { score() {}, over() {} });
    const run = (seconds, keys = {}) => {
      for (let t = 0; t < seconds - 1e-6; t += 1 / 60) frame(player, keys, 1 / 60);
    };
    while (player.game.phase !== 'live') run(1 / 60);
    return { player, run };
  };
  const { player: p, run } = start();
  const wide = () => p.half.side(p.x, p.z);
  /** Which way over the screen: to the right is more than 0. */
  const right = (from) => (p.x - from.x) * -p.courtCamAnchorDirZ + (p.z - from.z) * p.courtCamAnchorDirX;
  const went = [];
  let [fastest, furthest] = [0, 0];
  for (const key of ['right', 'right', 'left', 'left', 'right']) {
    const from = { x: p.x, z: p.z };
    run(1 / 60, { special: true, [key]: true });
    let top = 0;
    for (let i = 0; i < 20; i++) {
      run(1 / 60);
      top = Math.max(top, p.speed);
    }
    fastest = Math.max(fastest, top);
    furthest = Math.max(furthest, Math.abs(right(from)));
    went.push(Math.sign(Math.round(right(from) * 2)) === (key === 'right' ? 1 : -1));
    p.stamina = 1;
    p.game.clock = 15;
    run(0.5);
  }
  check(went.every(Boolean) && Math.abs(wide()) < 7, 'a crossover goes to the side the player steers to', went.join(' '));
  check(furthest > 0.8 && furthest < 1.8 && fastest < 8, 'it is a quick step and not a leap', `at most ${furthest.toFixed(1)} m to the side and ${fastest.toFixed(1)} m/s`);
  const hand = p.dribbleHand;
  run(1 / 60, { special: true });
  run(0.4);
  const early = p.crossoverCooldown;
  run(1 / 60, { special: true });
  run(0.3);
  check(early > 0.1 && p.dribbleHand === hand && p.crossoverCooldown > 0.35, 'a second move pressed a moment too early still comes');

  const final = start(G.KINGS.at(-1));
  const { player: f } = final;
  final.run(0.3);
  f.team.passFromMe();
  while (f.team.passing) final.run(1 / 60);
  f.team.passTo('me', f.team.holder);
  final.run(1 / 60, { shoot: true });
  const jumped = f.jumpY > 0 || f.jumpVel > 0;
  let shot = false;
  for (let t = 0; t < 1.5 && !shot; t += 1 / 60) {
    final.run(1 / 60, { shoot: true });
    shot = f.charging;
  }
  check(!jumped && shot, 'with the pass on its way, the button is already for the shot');

  // Slow motion, only for a shot that may end it
  const slowest = (score) => {
    const { player, run } = start();
    const { game } = player;
    game.score = game.agreed = score;
    game.shoot(0, { kind: 'jumper', points: 1, timing: 'green', hold: 0, from: [4, 0, -0.5], v: G.lob([4, 0, -0.5], [0, 0, 0.02], 1.7) });
    let least = 1;
    while (game.phase === 'air') {
      run(1 / 60);
      least = Math.min(least, player.tempo);
    }
    run(0.6);
    return [least, player.tempo];
  };
  const [slow, back] = slowest([10, 3]);
  const [usual] = slowest([5, 3]);
  check(slow < 0.6 && back === 1 && usual === 1, 'time slows down for the shot that may end the game, and only then', `to ${percent(slow, 1)}`);
}

console.log('The story: five of them one after the other, then three on three');
{
  const none = { won: 0, lost: 0 };
  const shares = G.KINGS.map((king, k) => {
    const play = (kind, lost, games) => {
      const played = Array.from({ length: games * MORE }, (_, i) => againstBot(SEED * 1e4 + 7000 + k * 500 + i, kind, none, { king, lost }));
      return { played, share: played.filter((g) => g.won).length / played.length, minutes: played.reduce((sum, g) => sum + g.t, 0) / played.length / 60 };
    };
    const name = G.kingName(king);
    // They have to be beaten, and go easier on whoever loses
    // The very first game of all has to be there to be won, which takes more games to tell
    const tries = [0, 1, 2, 3].map((lost) => play(NEW, lost, king.team ? 10 : k === 0 && lost === 0 ? 120 : 30));
    const best = play(PRACTICED, 0, king.team ? 10 : 24);
    const says = tries.map((g) => `${percent(g.share * 100, 100)} in ${g.minutes.toFixed(1)} min`).join(', ');
    const sooner = tries.reduce((none, g) => none * (1 - g.share), 1);
    const all = [...tries, best].flatMap((g) => g.played);
    check(all.every((g) => g.won !== null && g.free), `every game against ${name} ends`);
    check(oddIn(all) === '', 'and nothing odd happens in them', oddIn(all));
    check(sooner < 0.15 && best.share > (king.team ? 0.4 : 0.6), `everybody beats ${name} sooner or later`, `somebody new, one try after the other: ${says}. Practiced: ${percent(best.share * 100, 100)}`);
    if (king.team) {
      const wrong = [...new Set(all.flatMap((g) => [...g.did.wrong]))];
      check(wrong.length === 0, 'three on three, the ball is always where it belongs', wrong[0]);
      const did = (who, what) => all.reduce((sum, g) => sum + (g.did.times[`${who} ${what}`] ?? 0), 0) / all.length;
      const names = ['You', ...king.team.mates.map((who) => who.name), king.name, ...king.team.partners.map((who) => who.name)];
      const says = names.map((who) => `${who} ${['shot', 'basket', 'pass', 'board'].map((what) => `${did(who, what).toFixed(0)} ${what}`).join(' ')}`).join(', ');
      check(names.every((who) => ['shot', 'basket', 'pass', 'board'].every((what) => did(who, what) > 0.5)), 'and all six of them play', `a game: ${says}`);
    } else {
      const shot = (what) => all.reduce((sum, g) => sum + g.did[what], 0) / all.reduce((sum, g) => sum + g.did.deep + g.did.mid + g.did.rim, 0);
      const total = (what) => all.reduce((sum, g) => sum + g.did[what], 0);
      king.shots = { blocks: total('blocks') / total('faced'), rimIn: total('rimIn') / Math.max(1, total('rim')), deep: shot('deep'), mid: shot('mid'), rim: shot('rim'), wild: shot('wild'), moves: all.reduce((sum, g) => sum + g.did.moves, 0) / all.length };
    }
    return tries[0].share;
  });
  const [jason, michael, cris, william, sock] = G.KINGS.map((k) => k.shots);
  const says = (s) => `${percent(s.deep, 1)} deep, ${percent(s.mid, 1)} midrange, ${percent(s.rim, 1)} at the rim`;
  check(jason.deep > 0.3 && jason.mid > 0.3 && jason.rim < 0.15, 'Jason takes crazy shots from everywhere, and hardly ever goes to the rim', says(jason));
  check(jason.wild > 0.6 && [michael, cris, william, sock].every((who) => who.wild === 0), 'most of them ones that nobody else would take', percent(jason.wild, 1));
  check(michael.deep === 0 && michael.mid > michael.rim && G.KINGS[1].height > 2, 'Michael is tall and shoots from midrange', says(michael));
  check(cris.deep > 0.3 && cris.deep > cris.rim, 'Cris likes it from deep', says(cris));
  const others = [jason, michael, william, sock];
  check(others.every((who) => cris.blocks > 1.8 * who.blocks) && cris.blocks < 0.4, 'and blocks far more shots than anybody else', `${percent(cris.blocks, 1)}, the others ${others.map((who) => percent(who.blocks, 1)).join(' ')}`);
  check(william.rim > 0.6 && G.KINGS[3].style.strong, 'William is strong and always at the rim', says(william));
  check([jason, michael, cris].every((who) => william.rimIn > who.rimIn + 0.1), 'and finishes there better than the ones before him', `${percent(william.rimIn, 1)} go in, the others ${[jason, michael, cris].map((who) => percent(who.rimIn, 1)).join(' ')}`);
  check(Math.min(sock.deep, sock.mid, sock.rim) > 0.12 && G.KINGS[4].height < 1.75 && sock.moves > 1.5 * michael.moves, 'Sock is small and shifty, and does everything', `${says(sock)}, ${sock.moves.toFixed(1)} moves a game`);
  // Over many games somebody new beats Jason in 65% of the first tries, and Sock in 9%
  check(shares[0] > 0.5 && shares.slice(0, 4).every((share) => share > shares[4]) && shares[4] < 0.35, 'it gets harder on the way, and nobody is harder than Sock', shares.map((s) => percent(s, 1)).join(' '));
}

// ------------------------------------------------------------------------------------------------- with friends
/**
 * One phone in the final, where friends take the places of teammates. The first one's phone plays everybody made up and
 * says what happens; it is the only one with bots. The lines between them are those of the room.
 */
class Together {
  over = null;
  told = [0, 0];
  problems = new Set();
  asleep = false;
  gone = false;
  #ears = new Set();
  #meter = new G.MotionMeter();
  #how = G.still();
  #pace = new G.PosePace();
  #early = [];
  counts = { x: 0, m: 0, bytes: 0 };

  constructor(seat, all, where, lines, kind, r, now) {
    Object.assign(this, { seat, all, lines, r, now });
    this.player = playerOn(where);
    this.player.x += seat * 1.5;
    this.somebody = somebody(this.player, kind, r);
    this.friends = new Map();
    this.bodies = new Map();
    for (let other = 0; other < all; other++) {
      if (other === seat) continue;
      this.friends.set(other, new G.Friend({ id: `p${other}`, name: `P${other}`, look: { person: 'hooper' }, vehicle: { car: 'camry', paint: null } }, other, false, now));
    }
    for (let i = 0; i < 6; i++) this.bodies.set(i, { ready: true, canDribble: false, height: 1.9, lastPose: { dt: 0, anim: 'idle' }, getHandWorldPosition: () => false, getBallWorldPosition: () => false });
    this.cast = seat ? new G.CourtCast('m1', now, G.readPass) : null;
    this.teller = seat ? null : new G.CourtTeller('m1', 0);
  }

  start(king, easier = 0) {
    const { seat, all } = this;
    const made = [null, ...king.team.mates.map((who) => madeUp(who)), madeUp(king, easier), ...king.team.partners.map((who) => madeUp(who, easier))];
    const people = made.map((who, i) => (i < all ? { name: `P${i}`, look: { person: 'hooper' }, id: `p${i}` } : who));
    const others = people.filter((_, i) => i !== seat);
    this.castList = people.map((who, i) => ({ ...who, seat: i })).filter((who) => !who.id);
    const crew = {
      leads: seat === 0,
      seat,
      send: (event, to, ago = 0) => {
        for (const line of this.lines) if (line.from === seat && (to === undefined ? seat === 0 || line.to === 0 : line.to === to)) {
          this.counts.m++;
          this.counts.bytes += JSON.stringify(event).length;
          line.send({ event, ago }, this.now);
        }
      },
      on: (hear) => {
        this.#ears.add(hear);
        for (const early of this.#early.splice(0)) hear(...early);
        return () => this.#ears.delete(hear);
      },
      seen: (at) => {
        const friend = this.friends.get(at);
        const made = !friend || friend.gone;
        const pose = made ? this.cast?.poseOf(at) : friend.pose?.kind === 'foot' ? friend.pose : null;
        return pose && { x: pose.x, z: pose.z, heading: pose.heading, jump: pose.jump, actor: Object.assign(this.bodies.get(at), { lastPose: pose.body }), stunned: (made && this.cast?.people.get(at)?.stunned) ?? false };
      },
      quiet: () => this.now - Math.max(this.cast.heardAt, this.startedAt) > 2,
    };
    this.startedAt = this.now;
    this.king = king;
    this.player.startMatch(
      { id: 'm1', sport: 'basketball', court: 0, side: 0, target: king.target, opponent: { ...others[2], id: null }, team: { mates: others.slice(0, 2), partners: others.slice(3) }, crew },
      null,
      {
        score: (...score) => (this.told = score),
        over: (won) => {
          if (this.over !== null) this.problems.add('it ended twice');
          this.over = won;
        },
      }
    );
    this.half = this.player.half;
    this.match = this.player.game;
    this.log = keepLog(this.match);
    this.did = watchTeam(this.player).times;
  }

  hear({ message, sent, age }, from) {
    const { now } = this;
    if (message.event) {
      const all = [message.event, from, age + message.ago];
      if (this.#ears.size) this.#ears.forEach((hear) => hear(...all));
      else if (this.over === null) this.#early.push(all);
    } else if (message.show) this.cast?.hear(message.show, sent, now);
    else {
      const heard = G.unpackPose(message.pose);
      if (heard) this.friends.get(from).hear({ at: sent, ...heard }, now);
    }
  }

  frame(dt) {
    const { player, now } = this;
    for (const friend of this.friends.values()) friend.update(now);
    this.cast?.update(now);
    frame(player, player.match ? this.somebody.keys(dt) : {}, dt);
    this.#say();
    if (this.teller) {
      const view = player.onView();
      const show = view && this.teller.tell(dt, view, this.castList, player.game ? player.game.score : this.told, 4);
      if (show) {
        this.counts.x++;
        this.counts.bytes += JSON.stringify(show).length;
        if (JSON.stringify(show).length > 3000) this.problems.add('a message of 3 kB');
        for (const line of this.lines) if (line.from === 0) line.show.send({ show }, now);
      }
    }
    if (!player.match) return;
    const { at } = player.ball;
    if (!Number.isFinite(player.x + player.z + at.x + at.y + at.z)) this.problems.add('nowhere');
    const [out, side] = [this.half.out(player.x, player.z), this.half.side(player.x, player.z)];
    if (Math.abs(side) > this.half.sideLine + 0.3 || out > this.half.halfLine + 0.3 || out < -1.9) this.problems.add(`out of bounds at ${out.toFixed(1)}, ${side.toFixed(1)}`);
    const { team, game } = player;
    if (game?.phase === 'live' && team.holder && !team.passing) {
      const { x, z } = team.holder === 'me' ? player : team.holder;
      const far = Math.hypot(at.x - x, at.z - z);
      this.far = far > 4 ? (this.far ?? 0) + dt : 0;
      if (this.far > 0.5) this.problems.add('the ball is not with whoever has it');
      if ((team.isOurs(team.holder) ? 0 : 1) !== game.ball) this.problems.add('the wrong side has the ball');
    }
  }

  #say() {
    const { x, y, z, heading, speed, jump, humanActor } = this.player;
    const pose = { kind: 'foot', x, y, z, heading, speed, jump, kit: true, racket: false, body: humanActor.lastPose };
    this.#meter.measure(pose, this.now, this.#how);
    if (!this.#pace.due(pose, this.#how, this.now, 4)) return;
    const quiet = this.#pace.told(pose, this.#how, this.now, 4);
    const packed = G.packPose({ pose, how: this.#how, quiet, leaps: this.#meter.leaps });
    for (const line of this.lines) if (line.from === this.seat) line.poses.send({ pose: packed }, this.now);
  }
}

/** The final with one or two friends. `leaves`: the last of them is gone after so many seconds. */
function final(seed, how) {
  const r = dice(seed);
  Math.random = r;
  const king = G.KINGS.at(-1);
  const dt = 1 / (how.frames ?? 60);
  const where = court();
  const lines = [];
  for (let from = 0; from < how.players; from++) {
    for (let to = 0; to < how.players; to++) {
      if (from !== to) lines.push(Object.assign(new Line(how, r), { from, to, poses: new Line({ ...how, jitter: how.jitter / 2 }, r), show: new Line({ ...how, lose: 0.02 }, r) }));
    }
  }
  const phones = Array.from({ length: how.players }, (_, seat) => new Together(seat, how.players, where, lines, how.kind ?? PRACTICED, r, 10));
  let now = 10;
  let apart = 0;
  let waited = 0;
  let still = 0;
  const [leader] = phones;
  while (now < how.most && phones.some((p) => p.over === null && !p.gone)) {
    now += dt;
    const sleeps = how.sleeps && now % 40 > 34 ? 1 + (Math.floor(now / 40) % how.players) : 0;
    for (const phone of phones) {
      phone.now = now;
      for (const line of lines) {
        if (line.to !== phone.seat) continue;
        for (const way of [line, line.poses, line.show]) for (const heard of way.take(now, sleeps > 0)) phone.hear(heard, line.from);
      }
      if (phone.gone) continue;
      if (!phone.match && now > 10.2 + phone.seat * 0.4 * r()) phone.start(king);
      phone.frame(dt);
    }
    if (how.leaves && now > 10 + how.leaves && !phones.at(-1).gone) {
      const last = phones.at(-1);
      last.gone = true;
      last.player.endMatch();
      for (const phone of phones) if (phone !== last) phone.friends.get(last.seat).gone = true;
      const mate = madeUp(king.team.mates[last.seat - 1]);
      leader.castList.push({ ...mate, seat: last.seat });
      leader.teller.again();
      leader.player.replaceFriend(last.seat, mate);
    }
    if (!leader.match || leader.over !== null) continue;
    if (phones[1].match?.waiting) waited += dt;
    for (const phone of phones.slice(1)) {
      const { match, player } = phone;
      if (phone.gone || !match || !player.team || !leader.player.team || match.n !== leader.match.n || match.phase !== leader.match.phase) continue;
      const name = (p) => (p.team.holder === null ? '' : p.team.seatOf(p.team.holder));
      if (match.phase === 'live' && !player.team.passing && !leader.player.team.passing && name(player) !== name(leader.player)) phone.off = (phone.off ?? 0) + dt;
      else phone.off = 0;
      if (sleeps || now % 40 < 1) phone.off = 0;
      if (phone.off > 1.5) phone.problems.add('another one has the ball');
      if (how.close && match.phase === 'air' && Math.min(match.flightT - match.shot.hold, leader.match.flightT - leader.match.shot.hold) > 0.75 && !match.blocked && !match.loose) {
        apart = Math.max(apart, player.ball.at.distanceTo(leader.player.ball.at));
      }
    }
    still = leader.match.still ? still : still + dt;
  }
  const here = phones.filter((p) => !p.gone);
  return {
    minutes: (now - 10) / 60,
    apart,
    waited,
    problems: here.flatMap((p) => [...p.problems]),
    agree: leader.over !== null && here.every((p) => p.over === leader.over && p.told.join() === leader.told.join()) && Math.max(...leader.told) >= king.target,
    won: leader.over,
    free: here.every((p) => p.player.match === null && walksAround(p.player)),
    rate: leader.counts.x / (now - 10),
    letters: (leader.counts.m + phones[1].counts.m) / (now - 10),
    bytes: leader.counts.bytes / (now - 10),
    log: phones.map((p) => p.log),
    did: leader.did,
    ends: phones.map((p) => [p.over, p.told.join(':')].join(' ')),
  };
}

console.log('Who is in for the final');
{
  const king = G.KINGS.at(-1);
  const at = G.KINGS.length - 1;
  /** A room with somebody's crew on each phone, and what it told the park. Everything arrives at once, as text. */
  const room = (...names) => {
    const all = new Map();
    let now = 100;
    for (const name of names) {
      const id = name.toLowerCase();
      const ears = [];
      const changes = [];
      const card = { id, name, look: { person: 'hooper' }, vehicle: { car: 'camry', paint: null }, park: { won: 0, streak: 0 } };
      const one = { id, card, ears, changes, started: null, stopped: null, replaced: [], others: new Map() };
      const send = (msg, to) => one.others.has(to) && all.get(to).ears.forEach((hear) => hear(JSON.parse(JSON.stringify(msg)), id));
      one.crew = new G.Crew(
        {
          room: { me: id, state: 'online', others: one.others, send, on: (_, hear) => ears.push(hear), onChange: (hear) => changes.push(hear) },
          profile: { card: () => card },
          player: { replaceFriend: (seat, person) => one.replaced.push(`${seat} ${person.name}`) },
          others: { actorOf: () => null },
          clock: () => now,
          toast: () => {},
        },
        { castOf: () => null, actorOf: () => null, again: () => {} },
        { starts: (game) => (one.started = game), stops: (text) => (one.stopped = text) }
      );
      for (const other of all.values()) {
        for (const [a, b] of [[one, other], [other, one]]) a.others.set(b.id, { id: b.id, card: b.card, away: false, lost: false, pose: null });
        other.changes.forEach((hear) => hear({ type: 'joined', player: { id }, already: false }));
      }
      all.set(id, one);
    }
    const leave = (name) => {
      const gone = all.get(name);
      all.delete(name);
      for (const one of all.values()) {
        const player = one.others.get(name);
        one.others.delete(name);
        one.changes.forEach((hear) => hear({ type: 'left', player }));
      }
      return gone;
    };
    return { ...Object.fromEntries(all), leave, pass: (seconds) => ((now += seconds), all.forEach((one) => one.crew.update(seconds))) };
  };
  const team = { mates: king.team.mates.map((who) => madeUp(who)), partners: king.team.partners.map((who) => madeUp(who)) };
  const offer = (one) => one.crew.offer(at, false, 'basketball-5', madeUp(king), team);
  const named = (game) => game.people.map((who) => who.name).join(' ');

  const { dee, sam, kim, lou, leave, pass } = room('Dee', 'Sam', 'Kim', 'Lou');
  check(!sam.crew.invite, 'nobody is asked before somebody stands before it');
  offer(dee);
  check([sam, kim, lou].every((one) => one.crew.invite?.from === 'dee' && !one.crew.isIn) && !dee.crew.invite, 'then everybody else in the room is');
  lou.crew.decline(lou.crew.invite);
  sam.crew.join(sam.crew.invite);
  const late = kim.crew.invite;
  kim.crew.join(kim.crew.invite);
  check(!lou.crew.invite && dee.crew.places.map(({ name, instead }) => `${name} for ${instead}`).join() === 'Sam for Jason,Kim for Sock', 'the first one plays for Jason, the second one for Sock');
  lou.crew.join(late);
  check(!lou.crew.isIn && /full/.test(lou.stopped), 'and then the team is full');
  const mine = dee.crew.start();
  check(named(mine) === 'Dee Sam Kim Cris Mike Will' && [sam, kim].every((one) => named(one.started) === named(mine)) && sam.started.seat === 1 && kim.started.seat === 2 && !lou.started, 'all three know who sits where', named(mine));
  const setup = G.setupOf(kim.started, 5);
  check(setup.team.mates.map((who) => who.name).join() === 'Dee,Sam' && setup.opponent.name === 'Cris' && setup.opponent.id === null && !setup.crew.leads, 'and see it from their own seat');
  const heard = [];
  sam.started.link.send({ type: 'call' });
  mine.link.on((event, from) => heard.push(`${event.type} from ${from}`));
  sam.started.link.send({ type: 'call' });
  mine.link.send({ type: 'no', what: 'steal' }, 2);
  kim.started.link.on((event, from) => heard.push(`${event.what} from ${from}`));
  sam.started.link.on(() => heard.push('not for Sam'));
  check(heard.join() === 'call from 1,call from 1,steal from 0', 'what is said before the court is on the screen is not lost', heard.join(', '));
  sam.crew.over(true);
  check(!sam.crew.invite, 'nobody is asked while the game is on');
  check(dee.replaced.join() === '1 Jason' && dee.crew.places.map((p) => p.name).join() === 'Kim' && !sam.crew.isIn, 'whoever leaves is replaced');
  leave('kim');
  pass(0.1);
  check(dee.replaced.join() === '1 Jason,2 Sock', 'and so is whoever disappears');
  dee.crew.over(false);
  offer(dee);
  check(sam.crew.invite && lou.crew.invite === null, 'after a loss there is room again');
  sam.crew.join(sam.crew.invite);
  dee.crew.start();
  sam.started.link.on(() => {});
  leave('dee');
  pass(0.1);
  check(/gone/.test(sam.stopped) && !sam.crew.isIn && sam.crew.along === null, 'without the one whose game it is, it is over');

  const two = room('Dee', 'Sam');
  offer(two.dee);
  two.sam.crew.join(two.sam.crew.invite);
  two.dee.crew.withdraw();
  check(/walked away/.test(two.sam.stopped) && !two.sam.crew.isIn && !two.sam.crew.invite, 'whoever waits hears that nobody starts it any more');
  const sent = [null, 5, {}, { game: 'g' }, { game: 'g', king: 0, court: 'basketball-1', people: [], in: [] }, { game: 'g', king: at, court: 'x', people: [null, 1, 2, 3, 4, 5] }];
  for (const msg of sent) for (const type of ['open', 'shut', 'start', 'in', 'out', 'quit', 'stop', 'play', 'full']) two.sam.ears.forEach((hear) => hear({ part: 'crew', type, ...(msg ?? {}) }, 'dee'));
  check(!two.sam.crew.invite && !two.sam.crew.isIn, 'and nonsense does nothing');
}

console.log('The final, together with friends');
{
  const usual = { delay: 0.05, jitter: 0.06, most: 2400, players: 2 };
  const cases = {
    'two of them at home': { ...usual, games: 6, delay: 0.03, jitter: 0.03, close: true },
    'three of them on cellular': { ...usual, games: 6, players: 3, close: true },
    'three on a bad line': { ...usual, games: 4, players: 3, delay: 0.16, jitter: 0.4 },
    'with tunnels': { ...usual, games: 4, players: 3, sleeps: true },
    'new to it, at 25 frames a second': { ...usual, games: 4, players: 3, frames: 25, kind: NEW },
    'pressing anything': { ...usual, games: 4, players: 3, kind: ANYTHING },
    'one of them leaves in the middle': { ...usual, games: 4, players: 3, leaves: 45 },
  };
  const all = [];
  for (const [name, how] of Object.entries(cases)) {
    const games = Array.from({ length: how.games * MORE }, (_, i) => final(SEED * 1e4 + 9000 + i, how));
    if (how.players === 3 && !how.kind && !how.leaves) all.push(...games);
    const agree = games.filter((g) => g.agree).length;
    const problems = [...new Set(games.flatMap((g) => g.problems))];
    const mean = (what) => games.reduce((sum, g) => sum + g[what], 0) / games.length;
    check(
      agree === games.length && problems.length === 0 && games.every((g) => g.free) && games.every((g) => g.apart < 1.3),
      `${name}: everybody sees the same game`,
      `${agree} of ${games.length} of ${mean('minutes').toFixed(1)} min, ${games.filter((g) => g.won).length} won${how.close ? `, a shot at most ${(Math.max(...games.map((g) => g.apart)) * 100).toFixed(0)} cm apart` : ''}, ${mean('rate').toFixed(0)} pictures and ${mean('letters').toFixed(1)} letters a second, ${(mean('bytes') / 1000).toFixed(1)} kB${problems.length ? `, ${problems.join(', ')}` : ''}${agree < games.length ? ` ${JSON.stringify(games.find((g) => !g.agree).ends)}` : ''}`
    );
  }
  const did = (who, what) => all.reduce((sum, g) => sum + (g.did[`${who} ${what}`] ?? 0), 0) / all.length;
  const does = ['shot', 'basket', 'pass', 'board', 'steal'];
  const says = ['You', 'P1', 'P2'].map((who) => `${who} ${does.map((what) => `${did(who, what).toFixed(1)} ${what}`).join(' ')}`).join(', ');
  check(['P1', 'P2'].every((who) => ['shot', 'basket', 'pass', 'board'].every((what) => did(who, what) > 0.8 && did(who, what) > did('You', what) * 0.3)), 'and friends do as much in it as the one whose game it is', `a game: ${says}`);
}

console.log(failures ? `\n${failures} failed` : '\nAll good');
process.exit(failures ? 1 : 0);
