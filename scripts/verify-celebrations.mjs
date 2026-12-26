/**
 * Celebrations (src/game/celebrations.ts) without a browser: whether a body can do them, and when somebody may.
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
  let same = 0;
  const seen = new Set();
  for (let i = 0, was = null; i < 200; i++) {
    const id = G.anyOf(random, was);
    if (id === was) same++;
    seen.add((was = id));
  }
  check(same === 0 && seen.size === 10, 'a surprise is never the same one twice in a row, and can be any of them');
}

console.log('Walking around');
{
  const where = court();
  const player = playerOn(where);
  Object.assign(player, { x: 400, z: 400 });
  const run = (seconds, keys = {}) => {
    for (let t = 0; t < seconds - 1e-6; t += DT) frame(player, keys, DT);
  };
  run(0.2);
  check(player.celebrate('flex') && (run(0.3), player.celebrating === 'flex'), 'they can do it anywhere');
  const { sportsPose, posePhase } = player.humanActor.lastPose;
  check(sportsPose === 'party_flex' && posePhase > 0.2 && posePhase < 0.4, 'the body gets its name and how long it has been on');
  const pose = { kind: 'foot', x: 1, y: 2, z: 3, heading: 0, speed: 0, jump: 0, kit: false, racket: false, body: player.humanActor.lastPose };
  const over = G.unpackPose(JSON.parse(JSON.stringify(G.packPose({ pose, how: { ...G.still(), tempo: 1 }, quiet: 1, leaps: 0 }))));
  check(over?.pose.body.sportsPose === 'party_flex' && Math.abs(over.pose.body.posePhase - posePhase) < 0.01 && over.pose.body.posePower === 1, 'and friends get to see the same');
  run(3);
  check(player.celebrating === null, 'it ends by itself');
  player.celebrate('crown');
  run(0.8);
  const { x, z } = player;
  run(0.6, { forward: true });
  check(player.celebrating === null && Math.hypot(player.x - x, player.z - z) > 0.5, 'or when they walk off');
  player.celebrate('flip');
  run(0.8);
  run(0.2, { forward: true });
  check(player.celebrating === 'flip', 'but not halfway through a flip');
  run(2);
  run(0.05, { special: true });
  check(player.celebrating !== null, 'Q does the one they like');
  player.favoriteParty = () => 'sleep';
  run(3);
  run(0.05, { special: true });
  check(player.celebrating === 'sleep', 'which is the one they have picked');
}

console.log('In a game');
{
  const start = (style) => {
    const player = playerOn(court());
    player.record = () => ({ won: 0, lost: 0 });
    let won = null;
    player.startMatch({ id: 'm', sport: 'basketball', court: 0, side: 0, target: 5, opponent: { id: null, name: 'Bot', look: { person: 'ped_m4' }, level: 0, style } }, null, { score() {}, over: (w) => (won = w) });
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
  const { player } = start();
  run(player, 3.4);
  check(!player.canCelebrate && !player.celebrate('flex'), 'not while they play');
  basket(player, 0);
  run(player, 0.1);
  const { buttons } = player.hud;
  check(player.game.phase === 'basket' && buttons.special === G.CELEBRATE && buttons.now === 'special', 'after a basket of their own the button for it lights up', `${player.game.phase} ${buttons.special}`);
  run(player, 0.05, { special: true, forward: true });
  run(player, 1.7, { forward: true });
  check(player.celebrating !== null && player.game.phase === 'basket', 'it goes on for its whole length, even with a thumb on the stick', `${player.celebrating} ${player.game.phase}`);
  run(player, 2.6);
  check(player.celebrating === null && player.game.phase === 'live', 'and then the game goes on', player.game.phase);
  basket(player, 1);
  run(player, 0.2);
  check(!player.canCelebrate && !player.celebrate('flex'), 'after a basket of the other one there is nothing to celebrate');
  run(player, 1.6);
  check(player.game.phase !== 'basket', 'and no waiting either', player.game.phase);

  const wild = start({ wild: 1, celebrates: 'shimmy' });
  run(wild.player, 3.4);
  wild.player.bot.flings = 'heave';
  basket(wild.player, 1);
  run(wild.player, 0.5);
  check(wild.player.bot.party?.id === 'shimmy', 'the others have theirs');

  const last = start();
  run(last.player, 3.4);
  last.player.game.score = last.player.game.agreed = [4, 0];
  basket(last.player, 0, 1);
  run(last.player, 0.2);
  last.player.celebrate('crown');
  run(last.player, 2.5);
  check(last.player.celebrating === 'crown' && last.over() === null, 'the winner gets to finish');
  run(last.player, 2.5);
  check(last.over() === true && !last.player.match, 'before it is over');
}

console.log(failures ? `\n${failures} failed` : '\nAll good');
process.exit(failures ? 1 : 0);
