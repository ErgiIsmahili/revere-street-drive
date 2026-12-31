/**
 * What the city and the crashes sound like, sample by sample, since nobody can listen to every change.
 *
 *   npm run verify:sounds
 *   npm run verify:sounds -- --wav=folder   also writes them as sound files to listen to
 *
 * Fails when a crash is lost next to the engine or drowns everything, when two crashes are the same, when somebody who leans
 * on a wall hears one crash after the other, when the city covers the engine, clicks, repeats itself or does not stop.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readTapes } from './engine-tapes.mjs';
import { loadGame } from './traffic-map.mjs';

const G = await loadGame(`
  export { CityMix, SILENCE } from './src/game/cityVoice';
  export { CityPlaces, PassingCars, listen } from './src/game/cityPlaces';
  export { Impacts } from './src/game/impacts';
  export { samplesOf } from './src/game/soundFile';
  export { CRASH_CLIPS, CRASH_RATE } from './src/data/crashClips';
  export { EngineMix } from './src/game/engineVoice';
  export { engineOf } from './src/game/engines';
  export { BANK_RATE, ENGINE_BANKS } from './src/data/engineLoops';
  export { mappedTrees } from './src/game/revereTrees';
  export { getCoastXAtZ } from './src/data/revereCity';
  export { isWater } from './src/data/water';`);

let failed = 0;
const check = (ok, what, detail = '') => {
  if (!ok) failed++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `  ${detail}` : ''}`);
};
const folder = process.argv.find((a) => a.startsWith('--wav='))?.slice(6);
const RATE = 48000;
const BLOCK = 128;
/** How loud audio.ts plays the engine. */
const ENGINE = 0.5;
const db = (x) => 20 * Math.log10(x + 1e-9);

function save(name, { left, right }) {
  if (!folder) return;
  const body = new Int16Array(left.length * 2);
  left.forEach((l, i) => body.set([l * 32767, right[i] * 32767], i * 2));
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + body.byteLength, 4); head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(body.byteLength, 40);
  writeFileSync(join(folder, `${name}.wav`), Buffer.concat([head, Buffer.from(body.buffer)]));
}

/** How loud a stretch is, without the low notes that a phone cannot play. */
function loud(wave, from = 0, to = wave.length / RATE) {
  let [sum, a, b] = [0, 0, 0];
  const keep = Math.exp((-2 * Math.PI * 350) / RATE);
  for (let i = Math.floor(from * RATE); i < to * RATE; i++) {
    a = keep * (a + wave[i] - b);
    b = wave[i];
    sum += a * a;
  }
  return db(Math.sqrt(sum / ((to - from) * RATE)));
}

/** The recordings of crashes, as citySound.ts fetches them for the game. */
const file = readFileSync(new URL('../src/assets/crashes.wav', import.meta.url));
const reel = G.samplesOf(file.buffer.slice(file.byteOffset, file.byteOffset + file.length));
function city(seed) {
  const mix = new G.CityMix(RATE, seed);
  mix.hear({ reel });
  return mix;
}

/** Plays `seconds` of it. `script(mix, t)` is asked before every block, `keep` is off for long stretches of which only the loudness counts. */
function play(seconds, script, { seed = 5, keep = true, mix = city(seed) } = {}) {
  const size = keep ? Math.ceil(seconds * RATE) : BLOCK;
  const [left, right] = [new Float32Array(size), new Float32Array(size)];
  const out = { left, right, peak: 0, jump: 0, broken: false, tenths: [], busy: 0 };
  let [last, sum, n, a, b] = [0, 0, 0, 0, 0];
  const cut = Math.exp((-2 * Math.PI * 350) / RATE);
  for (let i = 0; i + BLOCK <= seconds * RATE; i += BLOCK) {
    script(mix, i / RATE);
    const at = keep ? i : 0;
    const [l, r] = [left.subarray(at, at + BLOCK), right.subarray(at, at + BLOCK)];
    const from = performance.now();
    mix.fill(l, r);
    out.busy += performance.now() - from;
    for (let k = 0; k < BLOCK; k++) {
      const y = l[k];
      if (!Number.isFinite(y + r[k])) out.broken = true;
      out.peak = Math.max(out.peak, Math.abs(y), Math.abs(r[k]));
      out.jump = Math.max(out.jump, Math.abs(y - last));
      last = y;
      a = cut * (a + y - b);
      b = y;
      sum += a * a;
      if (++n === RATE / 10) {
        out.tenths.push(db(Math.sqrt(sum / n)));
        [sum, n] = [0, 0];
      }
    }
  }
  out.busy /= 1000 * seconds;
  return out;
}
const once = (word, at = 0) => {
  let said = false;
  return (mix, t) => {
    if (said || t < at) return;
    said = true;
    mix.hear(word);
  };
};

// The engine everything is compared with
const camry = G.engineOf('camry');
const tape = readTapes(G)[camry.tape.bank];
const engine = (rpm, load) => {
  const mix = new G.EngineMix(RATE);
  mix.hear({ engine: camry, tape });
  mix.hear({ run: true, crank: false });
  mix.hear({ rpm, load, nitro: false });
  const [left, right] = [new Float32Array(RATE * 3), new Float32Array(RATE * 3)];
  for (let i = 0; i + BLOCK <= left.length; i += BLOCK) mix.fill(left.subarray(i, i + BLOCK), right.subarray(i, i + BLOCK));
  return loud(left, 1, 3) + db(ENGINE);
};
const [idle, full] = [engine(camry.idle, 0.05), engine(camry.redline * 0.75, 1)];
console.log(`The engine: ${idle.toFixed(0)} dB at idle, ${full.toFixed(0)} dB at full throttle`);

console.log('\nCrashes');
{
  const clips = Object.entries(G.CRASH_CLIPS).flatMap(([name, kinds]) => kinds.flat().map(([at, length]) => ({ name, at, length })));
  const most = clips.map(({ at, length }) => reel.subarray(at, at + length).reduce((top, v) => Math.max(top, Math.abs(v)), 0));
  check(clips.every(({ at, length }) => at >= 0 && at + length <= reel.length) && Math.min(...most) > 0.15 && Math.max(...most) <= 1, 'every recording is where the list says', `${clips.length} in ${(reel.length / G.CRASH_RATE).toFixed(0)} s, loudest ${Math.min(...most).toFixed(2)} to ${Math.max(...most).toFixed(2)}`);
  const thump = play(1, once({ hit: { what: 'brick', ride: 'car', hard: 1, pan: 0 } }), { mix: new G.CityMix(RATE, 5) });
  check(thump.peak > 0.05 && thump.peak < 0.8 && !thump.broken, 'a dull thump until they have arrived', `peak ${thump.peak.toFixed(2)}`);
}
const HARD = [0.02, 0.2, 0.5, 1];
for (const ride of ['car', 'motorcycle', 'bicycle']) {
  const all = {};
  let [alike, longest, highest, broken] = [0, 0, 0, false];
  for (const what of ['car', 'wood', 'brick', 'fence', 'rail']) {
    all[what] = HARD.map((hard) => {
      // The middle of several, since each one is different
      const runs = [1, 2, 3, 4, 5].map((seed) => play(3, once({ hit: { what, ride, hard, pan: 0 } }), { seed }));
      if (hard === 1) runs.slice(0, 2).forEach((r, i) => save(`${ride}-${what}-${i + 1}`, r));
      for (const r of runs) {
        highest = Math.max(highest, r.peak);
        broken ||= r.broken;
        longest = Math.max(longest, r.left.findLastIndex((v) => Math.abs(v) > 1e-3) / RATE);
      }
      for (let i = 1; i < runs.length; i++) {
        let [xy, xx, yy] = [0, 0, 0];
        for (let k = 0; k < RATE * 0.5; k++) {
          const [x, y] = [runs[0].left[k], runs[i].left[k]];
          [xy, xx, yy] = [xy + x * y, xx + x * x, yy + y * y];
        }
        alike = Math.max(alike, Math.abs(xy) / Math.sqrt(xx * yy));
      }
      return runs.map((r) => loud(r.left, 0, 0.2)).sort((a, b) => a - b)[2];
    });
  }
  const text = Object.entries(all).map(([what, l]) => `${what} ${l.map((v) => v.toFixed(0)).join(' ')}`).join(', ');
  check(Object.values(all).every((l) => l.every((v, i) => i === 0 || v > l[i - 1] + 1)), `${ride}: the harder, the louder`, `${text} dB`);
  const [soft, hard] = [0, 3].map((i) => Object.values(all).map((l) => l[i]));
  if (ride === 'car') check(Math.min(...hard) > full - 1 && Math.max(...hard) < full + 12, 'a hard one is heard over the engine at full throttle, and does not hurt', `${(Math.min(...hard) - full).toFixed(0)} to ${(Math.max(...hard) - full).toFixed(0)} dB above it`);
  check(Math.max(...soft) < Math.min(...hard) - (ride === 'car' ? 10 : 5), 'a nudge is hardly more than a tap', `${(Math.min(...hard) - Math.max(...soft)).toFixed(0)} dB quieter at least`);
  check(!broken && highest < 0.8, 'never overdriven', `peak ${highest.toFixed(2)}`);
  check(alike < 0.85 && longest < 2, 'no two are the same, and none goes on for long', `${alike.toFixed(2)} alike at most, ${longest.toFixed(1)} s`);
  if (ride !== 'car') check(hard.every((v, i) => v < Object.values(crashOfCar)[i][3] - 2), 'lighter than a car');
  else globalThis.crashOfCar = all;
}
for (const what of ['car', 'wood', 'brick', 'fence', 'rail']) {
  let next = 0;
  const r = play(7, (mix, t) => {
    if (t < next) return;
    next += 1 / 60;
    if (t > 0.5 && t < 5) mix.hear({ scrape: { what, ride: 'car', fast: Math.min(1, t / 3), pan: 0.4 } });
  });
  save(`scrape-${what}`, r);
  const [slow, fast, gone] = [loud(r.right, 0.7, 1.1), loud(r.right, 3.5, 5), loud(r.right, 6, 7)];
  check(fast > slow + 3 && fast > idle && fast < full + 4 && gone < -90 && r.jump < 0.25, `dragged along ${what}: louder with speed, and silent once it is over, even if nobody says so`, `${slow.toFixed(0)}, ${fast.toFixed(0)} and ${gone.toFixed(0)} dB`);
}

console.log('\nWhat counts as a crash');
for (const fps of [20, 30, 60, 144]) {
  // The gas stays down in front of a wall: each frame it goes a little into it. The strongest vehicles, with boost
  const counts = [9, 21 * 1.45, 31].map((gas) => {
    const impacts = new G.Impacts();
    let hits = 0;
    if (impacts.update(1 / fps, { what: 'wood', into: 9, along: 0, nx: 0, nz: 1 }) !== null) hits++;
    for (let t = 0; t < 10; t += 1 / fps) if (impacts.update(1 / fps, { what: 'wood', into: gas / fps, along: 0.1, nx: 0, nz: 1 }) !== null) hits++;
    return hits;
  });
  check(counts.every((n) => n === 1), `one crash, then silence, for somebody who keeps pushing at ${fps} pictures a second`, counts.join(', '));
  // Along a wall it bounces off and comes back every few frames
  const impacts = new G.Impacts();
  let [hits, breaks, was] = [0, 0, false];
  for (let t = 0, i = 0; t < 8; t += 1 / fps, i++) {
    const touches = t % 0.12 < 1.2 / fps;
    if (impacts.update(1 / fps, touches ? { what: 'rail', into: 1.6 + (i % 5) * 0.2, along: 15, nx: 0, nz: 1 } : null) !== null) hits++;
    if (was && !impacts.sliding) breaks++;
    was = impacts.sliding !== null;
  }
  check(hits <= 2 && breaks === 0 && was, 'and one long scrape along a guardrail', `${hits} hits`);
}
{
  const impacts = new G.Impacts();
  let hits = 0;
  for (let k = 0; k < 6; k++) for (let i = 0; i < 60; i++) if (impacts.update(1 / 60, i === 0 ? { what: 'car', into: 7, along: 0, nx: 0, nz: 1 } : null) !== null) hits++;
  check(hits === 6, 'but every new run at it counts', `${hits} of 6`);
}

console.log('\nThe city');
const places = new G.CityPlaces(G.REVERE_CITY, G.mappedTrees(), G.getCoastXAtZ, G.isWater);
const SCENES = {
  'Broadway at noon in July': { at: [-1500, 1335], hour: 12, season: 'summer', people: 0.9, cars: 3 },
  'Broadway in the car': { at: [-1500, 1335], hour: 12, season: 'summer', people: 0.9, cars: 3, shut: true },
  'Shawmut Street on a spring morning': { at: [168, 420], hour: 7, season: 'spring', people: 0.2, cars: 0.5 },
  'Shawmut Street on a summer night': { at: [168, 420], hour: 23, season: 'summer', people: 0, cars: 0.2 },
  'the beach on a Sunday in August': { at: [510, 640], hour: 15, season: 'summer', people: 1, cars: 0.7 },
  'the yacht club in the rain': { at: [2440, -2470], hour: 16, season: 'fall', weather: 'rain', people: 0, cars: 0.1 },
  'Squire Road in January': { at: [-1440, -819], hour: 17, season: 'winter', people: 0.2, cars: 3 },
  'Beachmont on a fall afternoon': { at: [900, 2300], hour: 15, season: 'fall', people: 0.1, cars: 0.4 },
};
const MINUTES = 10;
const heard = {};
for (const [name, { at, hour, season, weather = 'clear', people, cars, shut = false }] of Object.entries(SCENES)) {
  const around = G.listen(places.at(...at), { hour, season, weather, people, shut, playing: false });
  // Cars go past one after the other, some of them on the other side
  const passing = new G.PassingCars(4);
  const street = [];
  let [next, seed] = [0, 77];
  const roll = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const script = (mix, t) => {
    if (t < next) return;
    next += 1 / 15;
    if (Math.round(t * 15) % 8 === 0) mix.hear({ around });
    if (roll() < cars / 15 / 4) {
      const way = roll() < 0.5 ? 1 : -1;
      street.push({ x: -90 * way, y: 0, z: way * 3 - 7, currentSpeed: 8 + 7 * roll(), radius: roll() < 0.06 ? 2.5 : 1.7, way });
    }
    for (const c of street) c.x += (c.way * c.currentSpeed) / 15;
    while (street.length && Math.abs(street[0].x) > 95) street.shift();
    mix.hear({ cars: [...passing.update(1 / 15, 0, 0, 0, 1, 0, weather === 'rain', 1, street)].map((c) => ({ ...c })) });
  };
  const r = play(MINUTES * 60, script, { keep: false });
  if (folder) save(name.replaceAll(' ', '-'), play(60, ((next = 0), (street.length = 0), script)));
  const level = db(Math.sqrt(r.tenths.reduce((s, v) => s + 10 ** (v / 10), 0) / r.tenths.length));
  const sorted = [...r.tenths].sort((a, b) => a - b);
  const [quiet, loudest] = [sorted[Math.floor(sorted.length * 0.1)], sorted[Math.floor(sorted.length * 0.995)]];
  heard[name] = level;
  // The same ups and downs again after 2 to 120 seconds would be a loop
  const mean = r.tenths.reduce((a, b) => a + b) / r.tenths.length;
  const wave = r.tenths.map((v) => v - mean);
  const power = wave.reduce((s, v) => s + v * v, 0) / wave.length;
  let [again, after] = [0, 0];
  for (let lag = 20; lag <= 1200; lag++) {
    let sum = 0;
    for (let i = lag; i < wave.length; i++) sum += wave[i] * wave[i - lag];
    const same = sum / (wave.length - lag) / power;
    if (same > again) [again, after] = [same, lag / 10];
  }
  console.log(` ${name}`);
  check(!r.broken && r.peak < 0.3 && r.jump < 0.15, 'whole, never overdriven, no clicks', `peak ${r.peak.toFixed(3)}, largest step ${r.jump.toFixed(3)}`);
  check(shut ? level < idle - 6 : level < idle + 3 && loudest < full, shut ? 'well below the engine at idle' : 'a background, however busy', `${level.toFixed(0)} dB, from ${quiet.toFixed(0)} to ${loudest.toFixed(0)}`);
  check(level > -75, 'and there is something to hear');
  check(again < 0.45, 'nothing comes back like a loop', `${again.toFixed(2)} after ${after} s`);
  check(r.busy < 0.05, 'easy to work out', `${(r.busy * 100).toFixed(1)}% of the time it plays`);
}
check(heard['Shawmut Street on a summer night'] < heard['Broadway at noon in July'] - 5, 'side streets at night are quieter than Broadway by day');

console.log('\nWhere and when');
const listen = (at, more) => G.listen(places.at(...at), { hour: 12, season: 'summer', weather: 'clear', people: 0, shut: false, playing: false, ...more });
const [shawmut, broadway, beach, club, marsh] = [[168, 420], [-1128, 468], [510, 640], [2440, -2470], [900, -1500]];
check(listen(shawmut, { hour: 8, season: 'spring' }).birds > 0.3 && listen(shawmut, { hour: 23, season: 'spring' }).birds === 0 && listen(shawmut, { season: 'winter' }).birds === 0, 'birds sing by day in spring, not at night and not in winter');
check(listen(shawmut, { hour: 23 }).crickets > 0.2 && listen(shawmut, { hour: 13 }).crickets === 0 && listen(shawmut, { hour: 23, season: 'winter' }).crickets === 0, 'crickets on summer nights only');
check(listen(shawmut, { hour: 23 }).birds === 0 && listen(shawmut, { hour: 1 }).crickets > 0.2, 'and still after midnight');
check(listen(beach, {}).wind > 2 * listen(shawmut, {}).wind, 'more wind at the beach than between houses');
check(listen(shawmut, { season: 'winter' }).leaves < 0.25 * listen(shawmut, {}).leaves, 'bare trees do not rustle');
check(listen(club, {}).masts > 0.5 && listen(club, {}).buoy > 0.2 && listen(broadway, {}).masts === 0 && listen(beach, {}).buoy === 0, 'masts and the buoy belong to Point of Pines');
check(listen(broadway, {}).roads > listen(broadway, { hour: 3 }).roads * 1.8, 'less traffic at night');
check(listen(broadway, { people: 1 }).people > 0.8 && listen(marsh, { people: 1 }).people < 0.5 && listen(broadway, {}).people === 0, 'voices where there are people and shops');
check(listen(shawmut, { playing: true }).dogs === 0 && listen(shawmut, {}).dogs > 0.3, 'no dog barks into a game');
check(places.onSand(...beach) && !places.onSand(...broadway), 'sand is at the beach');
check(places.church(-477, 200) !== null && places.church(...beach) === null, 'bells near a church only');

console.log('\nTrash day');
{
  const next = play(5, once({ tip: 1, pan: 0 }), { mix: new G.CityMix(RATE, 5) });
  save('tipper', next);
  const loudest = loud(next.left, 1.2, 2);
  check(loudest > -52 && next.peak < 0.12 && !next.broken, 'a cart is emptied, next to you', `${loudest.toFixed(0)} dB, peak ${next.peak.toFixed(3)}`);
  check(loud(next.left, 4.2, 5) < -90, 'and that ends', `${loud(next.left, 4.2, 5).toFixed(0)} dB after it`);
}

console.log('\nSwitching off');
{
  const mix = new G.CityMix(RATE, 9);
  const all = Object.fromEntries(Object.keys(G.SILENCE).map((k) => [k, 1]));
  play(20, (m, t) => {
    if (t === 0) m.hear({ around: { ...all, shut: 0 } });
    if (t === 0) m.hear({ bells: 12, near: 1, pan: 0 });
    if (Math.abs(t - 19.9) < 0.002) m.hear({ hit: { what: 'rail', ride: 'car', hard: 1, pan: 0 } });
  }, { mix, keep: false });
  const r = play(1.5, once({ on: false }), { mix });
  check(loud(r.left, 0.6, 1.5) < -120 && r.jump < 0.2, 'the switch silences everything, bells and crashes too, without a click', `${loud(r.left, 0.6, 1.5).toFixed(0)} dB after half a second`);
  const still = play(4, () => {}, { mix });
  check(still.peak === 0 && still.busy < 0.002, 'and then it costs nothing', `${(still.busy * 100).toFixed(2)}%`);
  const back = play(9, once({ on: true }), { mix });
  check(back.peak < 0.05 && loud(back.left, 8, 9) < -90, 'no old crash or bell comes back when it is switched on again', `peak ${back.peak.toFixed(3)}`);
}
{
  const mix = new G.CityMix(RATE, 9);
  play(2, () => {}, { mix });
  const r = play(30, (m, t) => {
    if (t < 25 && Math.round(t * 375) % 180 === 0) m.hear({ step: ['hard', 'grass', 'sand'][Math.floor(t / 9)], hard: 0.4 });
  }, { mix });
  save('steps', r);
  check(r.peak > 0.004 && r.peak < 0.06 && loud(r.left, 27, 30) < -100, 'steps are heard, softly, and leave nothing behind', `peak ${r.peak.toFixed(3)}`);
  check(mix.crashes.length + mix.closeBy.length + mix.singles.length + mix.birds.length === 0, 'no voice is left over');
}

console.log(failed ? `\n${failed} failed` : '\nAll good');
process.exit(failed ? 1 : 0);
