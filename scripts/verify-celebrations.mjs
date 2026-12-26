/**
 * Celebrations (src/game/celebrations.ts) without a browser: whether a body can do them, and when they come.
 *
 *   npm run verify:celebrations
 */
import { G, court, dice, frame, playerOn } from './hoops-players.mjs';

let failures = 0;
function check(ok, what, detail = '') {
  if (!ok) failures++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `  ${detail}` : ''}`);
}
const DT = 1 / 60;
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

console.log('What a body does');
{
  const names = G.CELEBRATIONS.map(({ id }) => G.partyPose(id));
  check(names.length === 10 && new Set(names).size === 10 && names.every((name) => /^[\w-]{1,24}$/.test(name)), 'there are ten of them, with names that fit through the line');
  const wrong = [];
  const p = G.newParty();
  for (const { id, lasts } of G.CELEBRATIONS) {
    let last = null;
    for (let t = 0; t <= lasts + DT; t += DT) {
      G.partyAt(G.partyPose(id), t, true, p);
      const numbers = [p.drop, p.lean, p.twist, p.tilt, p.nod, p.look, p.cock, p.thighL, p.kneeL, p.turn, p.flip, p.hop, p.crown, ...p.r.at, ...p.l.at];
      if (!numbers.every(Number.isFinite)) wrong.push(`${id} is not a number at ${t.toFixed(2)}`);
      // From about where the shoulders are, which go along when somebody leans or ducks
      const down = p.drop + 0.5 * (1 - Math.cos(p.lean));
      for (const [side, arm, share] of [[1, p.r, p.right], [-1, p.l, p.left]]) {
        const shoulder = [0.2 * side, 1.52 - down, -0.5 * Math.sin(p.lean)];
        if (share > 0.5 && gap(arm.at, shoulder) > 0.82) wrong.push(`${id} reaches ${gap(arm.at, shoulder).toFixed(2)} m at ${t.toFixed(2)}`);
        if (share > 0.5 && Math.hypot(arm.at[0], arm.at[2]) < 0.05 && arm.at[1] < 1.7) wrong.push(`${id} has a hand in the chest at ${t.toFixed(2)}`);
      }
      const now = { turn: p.turn, flip: p.flip, hop: p.hop };
      if (last) for (const k of ['turn', 'flip', 'hop']) if (Math.abs(now[k] - last[k]) > 0.45) wrong.push(`${id} jumps in ${k} at ${t.toFixed(2)}`);
      last = now;
    }
    const whole = p.flip / (Math.PI * 2);
    if (Math.abs(p.turn) > 0.01 || Math.abs(whole - Math.round(whole)) > 0.001 || p.hop > 0.001 || p.right > 0.01 || p.left > 0.01 || p.crown > 0.01) wrong.push(`${id} does not end standing`);
  }
  check(wrong.length === 0, 'no arm is too short for them, nothing jumps, and everybody ends up standing as before', [...new Set(wrong)].slice(0, 4).join(', '));
  const faces = G.CELEBRATIONS.filter(({ id, lasts }) => (G.partyAt(G.partyPose(id), lasts * 0.75, true, p), Math.abs(Math.abs(p.turn) - Math.PI) > 0.05)).map(({ id }) => id);
  check(faces.length === 0, 'they turn around to the player who watches', faces.join(' '));
  const random = dice(5);
  const parties = new G.Rotation();
  const row = Array.from({ length: 200 }, () => parties.next(random));
  const rounds = Array.from({ length: 20 }, (_, i) => new Set(row.slice(i * 10, i * 10 + 10)).size);
  check(rounds.every((size) => size === 10) && row.every((id, i) => id !== row[i - 1]), 'all ten come around before any of them comes again');
  const orders = new Set(Array.from({ length: 20 }, (_, i) => row.slice(i * 10, i * 10 + 10).join()));
  check(orders.size === 20, 'in another order every time');
}

console.log('In a game');
{
  const start = (style, target = 5) => {
    const player = playerOn(court());
    player.record = () => ({ won: 0, lost: 0 });
    let won = null;
    player.startMatch({ id: 'm', sport: 'basketball', court: 0, side: 0, target, opponent: { id: null, name: 'Bot', look: { person: 'ped_m4' }, level: 0, style } }, null, { score() {}, over: (w) => (won = w) });
    return { player, over: () => won };
  };
  /** Has one side score, as if a shot had just gone in. */
  const basket = ({ game }, side, points = 2) => {
    game.phase = 'air';
    game.ball = null;
    game.shooter = side;
    game.shot = { from: [7, 0, 0], v: [0, 0, 5], kind: 'jumper', points, timing: 'green', hold: 0 };
    game.fate = { inAt: 0, looseAt: 99, outAt: null };
    game.flightT = 0.01;
  };
  const run = (player, seconds, keys = {}) => {
    for (let t = 0; t < seconds - 1e-6; t += DT) frame(player, keys, DT);
  };
  Math.random = dice(11);
  const { player } = start(undefined, 99);
  run(player, 3.4, { special: true });
  check(player.celebrating === null, 'nobody celebrates while they play');
  const seen = [];
  const problems = [];
  for (let i = 0; i < 10; i++) {
    basket(player, 0);
    // With a thumb on the stick all the time
    run(player, 0.4, { forward: true });
    const id = player.celebrating;
    if (id) seen.push(id);
    const { sportsPose, posePhase, posePower } = player.humanActor.lastPose;
    if (sportsPose !== G.partyPose(id ?? '') || posePhase > 0.4 || posePower !== 1) problems.push(`${id} is not on the body`);
    const pose = { kind: 'foot', x: 1, y: 2, z: 3, heading: 0, speed: 0, jump: 0, kit: true, racket: false, body: player.humanActor.lastPose };
    const over = G.unpackPose(JSON.parse(JSON.stringify(G.packPose({ pose, how: { ...G.still(), tempo: 1 }, quiet: 1, leaps: 0 }))));
    if (over?.pose.body.sportsPose !== sportsPose || Math.abs(over.pose.body.posePhase - posePhase) > 0.01) problems.push(`${id} does not get to a friend`);
    run(player, G.celebration(id)?.lasts - 0.6 || 0, { forward: true });
    if (player.celebrating !== id || player.game.phase !== 'basket') problems.push(`${id} is cut short`);
    run(player, 2.4);
    if (player.celebrating !== null || player.game.phase !== 'live') problems.push(`the game does not go on after ${id}, ${player.game.phase}`);
  }
  check(new Set(seen).size === 10, 'after every basket of their own there is one, by itself, and ten baskets show all ten', seen.join(' '));
  check(problems.length === 0, 'each to its end, for friends to see as well, and then the game goes on', [...new Set(problems)].slice(0, 4).join(', '));
  basket(player, 0);
  run(player, 0.8);
  const flips = player.celebrating === 'flip';
  run(player, 0.05, { shoot: true });
  run(player, 0.7);
  check(flips || (player.celebrating === null && player.game.phase === 'check'), 'a button ends it, and the game goes on at once', `${player.celebrating} ${player.game.phase}`);
  run(player, 3);
  basket(player, 1);
  run(player, 0.4);
  check(player.celebrating === null, 'after a basket of the other one there is nothing to celebrate');
  run(player, 1.4);
  check(player.game.phase !== 'basket', 'and no waiting either', player.game.phase);

  const wild = start({ wild: 1 });
  run(wild.player, 3.4);
  wild.player.bot.flings = 'heave';
  basket(wild.player, 1);
  run(wild.player, 0.5);
  check(wild.player.bot.party !== null, 'the others do it too');

  const last = start();
  run(last.player, 3.4);
  last.player.game.score = last.player.game.agreed = [4, 0];
  basket(last.player, 0, 1);
  run(last.player, 0.2);
  run(last.player, 1.8);
  check(last.player.celebrating !== null && last.over() === null, 'the winner gets to finish');
  run(last.player, 3.2);
  check(last.over() === true && !last.player.match, 'before it is over');
}

console.log(failures ? `\n${failures} failed` : '\nAll good');
process.exit(failures ? 1 : 0);
