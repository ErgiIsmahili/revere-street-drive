/**
 * How the vehicles sound and shift: every engine runs through a whole drive, second by second and sample by sample.
 *
 *   npm run verify:engine
 *   npm run verify:engine -- --wav=folder   also writes each drive as a sound file to listen to
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readTapes } from './engine-tapes.mjs';
import { loadGame } from './traffic-map.mjs';

const { engineOf, EngineMix, Gearbox, CAR_BODIES, BANK_RATE, ENGINE_BANKS } = await loadGame(`
  export { engineOf } from './src/game/engines';
  export { EngineMix } from './src/game/engineVoice';
  export { Gearbox } from './src/game/gearbox';
  export { BANK_RATE, ENGINE_BANKS } from './src/data/engineLoops';
  export { CAR_BODIES } from './src/game/carModels';`);

let failed = 0;
const check = (ok, what, detail = '') => {
  if (!ok) failed++;
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? `  ${detail}` : ''}`);
};
const wav = process.argv.find((a) => a.startsWith('--wav='))?.slice(6);
const RATE = 48000;
const BLOCK = 128;
const FRAME = 1 / 60;
const db = (x) => 20 * Math.log10(x + 1e-9);

const tapes = readTapes({ BANK_RATE, ENGINE_BANKS });
/** Without a recording, as it is while that is still on its way: npm run verify:engine -- --synth */
const synth = process.argv.includes('--synth');
const heardAs = (engine) => (synth || engine.electric ? { engine } : { engine, tape: tapes[engine.tape.bank] });

/** Seconds of each part: it starts and stands, pulls away with the pedal down, boosts, lifts off, brakes, stands, and is switched off. */
const PARTS = { stand: [0, 3], pull: [3, 7], boost: [7, 9], coast: [9, 11.5], brake: [11.5, 15], rest: [15, 17], off: [17, 19] };
const partAt = (t) => Object.keys(PARTS).find((name) => t < PARTS[name][1]) ?? 'off';

function drive(engine) {
  const mix = new EngineMix(RATE);
  const box = new Gearbox();
  mix.hear(heardAs(engine));
  mix.hear({ run: true, crank: true });
  const seconds = PARTS.off[1];
  const [left, right] = [new Float32Array(seconds * RATE), new Float32Array(seconds * RATE)];
  const frames = [];
  let [speed, next, off, busy] = [0, 0, false, 0];
  for (let i = 0; i + BLOCK <= left.length; i += BLOCK) {
    const t = i / RATE;
    if (t >= next) {
      next += FRAME;
      const part = partAt(t);
      const foot = part === 'pull' || part === 'boost' ? 1 : 0;
      const top = engine.gears.at(-1) / 2.237;
      const push = foot ? (part === 'boost' ? 12 : 8) * (1 - (speed / top) ** 2) : part === 'coast' ? -(speed * 0.14 + 0.9) : -12;
      speed = Math.max(0, speed + push * FRAME);
      const { rpm, load, gear } = box.update(FRAME, engine, speed, foot);
      frames.push({ t, part, speed, rpm, load, gear });
      if (part === 'off' && !off) mix.hear({ run: false });
      off = part === 'off';
      if (!off) mix.hear({ rpm, load, nitro: part === 'boost' });
    }
    const from = performance.now();
    mix.fill(left.subarray(i, i + BLOCK), right.subarray(i, i + BLOCK));
    busy += performance.now() - from;
  }
  return { left, right, frames, busy: busy / 1000 / seconds };
}

/** How loud a stretch is, without the low notes that a phone cannot play, or without everything below `hz`. */
function loud(wave, [from, to], hz = 350) {
  let [sum, a, b] = [0, 0, 0];
  const keep = Math.exp((-2 * Math.PI * hz) / RATE);
  for (let i = Math.floor(from * RATE); i < to * RATE; i++) {
    a = keep * (a + wave[i] - (b ?? 0));
    b = wave[i];
    sum += a * a;
  }
  return db(Math.sqrt(sum / ((to - from) * RATE)));
}

/** How strong the note is that `times` a turn makes at a steady speed, against one that has no reason to be there. */
function note(engine, times) {
  const mix = new EngineMix(RATE);
  mix.hear(heardAs(engine));
  mix.hear({ run: true, crank: false });
  const rpm = engine.redline * 0.6;
  mix.hear({ rpm, load: 0.8, nitro: false });
  const wave = new Float32Array(RATE * 2);
  const other = new Float32Array(BLOCK);
  for (let i = 0; i + BLOCK <= wave.length; i += BLOCK) mix.fill(wave.subarray(i, i + BLOCK), other);
  const at = (hz) => {
    let [re, im] = [0, 0];
    for (let i = RATE; i < wave.length; i++) {
      re += wave[i] * Math.cos((2 * Math.PI * hz * i) / RATE);
      im += wave[i] * Math.sin((2 * Math.PI * hz * i) / RATE);
    }
    return Math.hypot(re, im);
  };
  return db(at((rpm / 60) * times)) - db(at((rpm / 60) * (times + 0.27)));
}

/** How strong each note is in a stretch, on average: power for each of `SIZE / 2` steps up to half the rate. */
const SIZE = 8192;
function spectrum(wave, [from, to]) {
  const power = new Float64Array(SIZE / 2);
  const [re, im] = [new Float64Array(SIZE), new Float64Array(SIZE)];
  for (let start = Math.floor(from * RATE); start + SIZE <= to * RATE; start += SIZE / 2) {
    for (let i = 0, j = 0; i < SIZE; i++) {
      re[j] = wave[start + i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / SIZE));
      im[j] = 0;
      for (let bit = SIZE >> 1; (j ^= bit) < bit && bit > 0; ) bit >>= 1;
    }
    for (let half = 1; half < SIZE; half *= 2) {
      for (let k = 0; k < half; k++) {
        const [c, s] = [Math.cos((Math.PI * k) / half), -Math.sin((Math.PI * k) / half)];
        for (let a = k; a < SIZE; a += half * 2) {
          const b = a + half;
          const [x, y] = [re[b] * c - im[b] * s, re[b] * s + im[b] * c];
          [re[b], im[b], re[a], im[a]] = [re[a] - x, im[a] - y, re[a] + x, im[a] + y];
        }
      }
    }
    for (let i = 0; i < power.length; i++) power[i] += re[i] ** 2 + im[i] ** 2;
  }
  return power;
}

/**
 * What makes an engine shrill. `bands` is how loud 1 to 2, 2 to 3.5, 3.5 to 6 and 6 to 11 kHz are next to the middle (300 to
 * 1,000 Hz): the ear is sharpest between 2 and 5 kHz, and so are phones. `note` is how far the worst single note above 1.2 kHz
 * sticks out of what is around it, as a whistle does, `at` where that is. What nobody can hear next to the rest does not count.
 */
function shrill(wave, stretch) {
  const power = spectrum(wave, stretch);
  const sum = (a, b) => {
    let all = 0;
    for (let i = Math.ceil((a * SIZE) / RATE); i < (b * SIZE) / RATE; i++) all += power[i];
    return all;
  };
  const level = (a, b) => 10 * Math.log10(sum(a, b) + 1e-12);
  const middle = level(300, 1000);
  const bands = [[1000, 2000], [2000, 3500], [3500, 6000], [6000, 11000]].map(([a, b]) => level(a, b) - middle);
  // In steps of a 24th of an octave: a 12th of an octave, against two thirds of an octave around it
  const steps = Array.from({ length: 95 }, (_, i) => 950 * 2 ** (i / 24)).map((hz) => [hz, level(hz * 2 ** (-1 / 24), hz * 2 ** (1 / 24)) - 10 * Math.log10(hz) + 30]);
  let [note, at] = [0, 0];
  for (let i = 8; i < steps.length - 8; i++) {
    const around = steps.slice(i - 8, i + 9).map(([, v]) => v).sort((a, b) => a - b)[8];
    if (around > middle - 62 && steps[i][1] - around > note) [note, at] = [steps[i][1] - around, steps[i][0]];
  }
  return { bands, note, at };
}

/** How often it changes gear once it holds a speed, at the worst speed there is for it. */
function restless(engine) {
  let most = 0;
  for (const pedal of [0, 0.2, 0.5, 1]) {
    for (let mph = 4; mph < 100; mph += 2) {
      const box = new Gearbox();
      let [speed, gear, times] = [0, 0, 0];
      for (let t = 0; t < 20; t += FRAME) {
        const foot = speed < mph / 2.237 ? 1 : pedal;
        speed = Math.min(mph / 2.237, speed + 8 * FRAME);
        const now = box.update(FRAME, engine, speed, foot).gear;
        if (t > 15 && now !== gear) times++;
        gear = now;
      }
      most = Math.max(most, times);
    }
  }
  return most;
}

function writeWav(id, left, right) {
  const body = new Int16Array(left.length * 2);
  left.forEach((l, i) => body.set([l * 32767, right[i] * 32767], i * 2));
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + body.byteLength, 4); head.write('WAVEfmt ', 8);
  head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22); head.writeUInt32LE(RATE, 24);
  head.writeUInt32LE(RATE * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(body.byteLength, 40);
  writeFileSync(join(wav, `${id.replace(' ', '-')}.wav`), Buffer.concat([head, Buffer.from(body.buffer)]));
}

/** The ones that are bought for their noise. Everything else is for getting around. */
const SPORTY = ['supra', 'motorcycle', 'porsche911', 'amggt', 'ferrari458', 'aventador', 'mclarenp1', 'shelbygt500', 'jaguarftype'];
/** Next to the middle, how loud 2 to 3.5, 3.5 to 6 and 6 to 11 kHz may be (dB). */
const TREBLE = { idle: [-17, -31, -45], pull: [-12.5, -21, -32], boost: [-11.5, -20, -32], coast: [-15, -26, -36] };
const all = [...new Set([...Object.keys(CAR_BODIES), ...SPORTY])].filter((id) => id !== 'bicycle').map((id) => [id, engineOf(id)]);
// Teslas from the street have a motor as well
for (const id of ['sedan_model3', 'suv_modely']) all.push([id, engineOf('camry', id)]);
check(all.slice(-2).every(([, engine]) => engine.electric), 'a Tesla is electric');
const vehicles = all.filter(([, engine]) => !engine.electric);
for (const car of ['sedan_corolla', 'hatchback_prius', 'suv_crv', 'minivan_odyssey', 'van_promaster', 'pickup_ranger']) vehicles.push([car.split('_')[0], engineOf('camry', car)]);
check(engineOf('bicycle') === null, 'a bicycle has no engine');
const levels = {};
for (const [id, engine] of vehicles) {
  console.log(`\n${id}: ${engine.fires.length} cylinders, ${engine.gears.length} gears, ${engine.redline} rpm`);
  const { left, right, frames, busy } = drive(engine);
  if (wav) writeWav(id, left, right);
  const of = (...parts) => frames.filter(({ part }) => parts.includes(part));
  const shifts = (list) => list.flatMap((f, i) => (i > 0 && list[i - 1].gear !== f.gear ? [f.gear - list[i - 1].gear] : []));

  check(frames.every(({ rpm, load }) => rpm > engine.idle * 0.85 && rpm <= engine.redline * 1.02 && load >= 0 && load <= 1), 'the revs stay between idle and the redline', `${Math.max(...frames.map((f) => f.rpm)).toFixed(0)} at most`);
  const up = shifts(of('pull', 'boost'));
  check(up.length >= 2 && up.every((s) => s > 0), 'it shifts up while it gains speed', `to gear ${of('boost').at(-1).gear}`);
  const down = shifts(of('brake'));
  check(down.length > 0 && down.every((s) => s < 0), 'and down again while it brakes', `${down.length} times`);
  check(shifts(of('coast')).every((s) => s <= 0), 'and does not change its mind when the foot comes off');
  check(restless(engine) === 0, 'at a steady speed it stays in one gear');
  check(of('rest').slice(30).every(({ gear, rpm }) => gear === 0 && Math.abs(rpm - engine.idle) < engine.idle * 0.2), 'at rest it idles in neutral');

  let [peak, broken, jump] = [0, false, 0];
  for (let i = 0; i < left.length; i++) {
    if (!Number.isFinite(left[i]) || !Number.isFinite(right[i])) broken = true;
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
    if (i > 0) jump = Math.max(jump, Math.abs(left[i] - left[i - 1]));
  }
  check(!broken && peak > 0.2 && peak < 0.98, 'the sound is whole and never overdriven', `peak ${peak.toFixed(2)}`);
  check(jump < 0.7, 'without a click', `largest step ${jump.toFixed(2)}`);
  const [idle, pull, coast, gone] = [[1.8, 2.9], [4, 6.9], [9.6, 11.3], [18, 19]].map((s) => loud(left, s));
  levels[id] = { idle, pull, edge: loud(left, [4, 6.9], 2500), most: Math.max(...of('pull', 'boost').map(({ rpm }) => rpm)) };
  check(pull - idle > 8 && pull - idle < 24 && pull > coast, 'loud at work, quieter off the gas, and still there at rest', `${pull.toFixed(0)}, ${coast.toFixed(0)} and ${idle.toFixed(0)} dB`);
  check(gone < -90, 'silent once it is switched off', `${gone.toFixed(0)} dB`);
  if (!synth) {
    const edges = Object.fromEntries(Object.entries({ idle: [1.7, 2.9], pull: [4, 6.9], boost: [7.3, 8.9], coast: [9.6, 11.4] }).map(([name, s]) => [name, shrill(left, s)]));
    const text = Object.entries(edges).map(([name, { bands }]) => `${name} ${bands.map((v) => v.toFixed(0)).join(' ')}`).join(', ');
    check(Object.entries(edges).every(([name, { bands: [, ...high] }]) => high.every((v, i) => v < TREBLE[name][i] && (i === 0 || v < high[i - 1]))), 'nothing about it is shrill: the higher, the fainter', `${text} dB`);
    const worst = Object.entries(edges).sort(([, a], [, b]) => b.note - a.note)[0];
    check(worst[1].note < 4, 'and no single note whistles above the rest', `${worst[1].note.toFixed(1)} dB at ${worst[1].at.toFixed(0)} Hz (${worst[0]})`);
    if (SPORTY.includes(id)) check(edges.pull.bands[1] > -20 && edges.pull.bands[1] > edges.idle.bands[1] + 1.5 && edges.pull.bands[1] > edges.coast.bands[1] + 1, 'but it opens up with the foot down');
  }
  const fires = engine.fires.length / 2;
  const heard = Math.max(note(engine, fires), note(engine, fires * 2));
  check(heard > 15, 'its note is that of its cylinders', `${heard.toFixed(0)} dB above what is next to it`);
  check(busy < 0.12, 'easy to work out', `${(busy * 100).toFixed(1)}% of the time it plays`);
}

console.log('\nTogether');
const pulls = Object.values(levels).map(({ pull }) => pull);
check(Math.max(...pulls) - Math.min(...pulls) < 10, 'the quietest can still be heard next to the loudest', `${(Math.max(...pulls) - Math.min(...pulls)).toFixed(1)} dB apart`);

// Tuned to go faster, they get longer gears: the first stays as it is, and the last is enough for the new top speed
for (const [id, engine] of all.filter(([id]) => id in CAR_BODIES)) {
  const { gears } = engineOf(id, undefined, 250);
  const rises = gears.every((mph, i) => i === 0 || mph > gears[i - 1] * 1.12);
  check(gears.length === engine.gears.length && rises && gears.at(-1) > 250 && (gears.length === 1 || gears[0] === engine.gears[0]) && engineOf(id, undefined, 250) === engineOf(id, undefined, 250) && engineOf(id, undefined, 90) === engine, `${id} has the gears for 250 mph`, gears.map((mph) => Math.round(mph)).join(' '));
}

// Electric cars: nothing fires, idles or shifts
for (const [id, motor] of all.filter(([, engine]) => engine.electric)) {
  console.log(`\n${id}: electric, ${motor.redline} rpm`);
  const { left, right, frames, busy } = drive(motor);
  if (wav) writeWav(id, left, right);
  const of = (...parts) => frames.filter(({ part }) => parts.includes(part));
  check(of('pull', 'boost').slice(3).every(({ gear }) => gear === 1) && of('coast', 'brake').every(({ gear }) => gear <= 1), 'one gear is enough');
  check(of('pull', 'boost').every(({ rpm }, i, list) => i === 0 || rpm >= list[i - 1].rpm - 1), 'it turns with the wheels: faster and faster, without a break', `${Math.max(...frames.map((f) => f.rpm)).toFixed(0)} rpm at most`);
  let [peak, broken, jump] = [0, false, 0];
  for (let i = 0; i < left.length; i++) {
    if (!Number.isFinite(left[i]) || !Number.isFinite(right[i])) broken = true;
    peak = Math.max(peak, Math.abs(left[i]), Math.abs(right[i]));
    if (i > 0) jump = Math.max(jump, Math.abs(left[i] - left[i - 1]));
  }
  check(!broken && peak > 0.1 && peak < 0.98 && jump < 0.4, 'the sound is whole, never overdriven and without a click', `peak ${peak.toFixed(2)}, largest step ${jump.toFixed(2)}`);
  const [idle, pull, coast, gone] = [[1.8, 2.9], [4, 6.9], [9.6, 11.3], [18, 19]].map((s) => loud(left, s));
  check(idle < pull - 24 && pull > coast + 2, 'next to nothing at rest, and quieter off the pedal', `${pull.toFixed(0)}, ${coast.toFixed(0)} and ${idle.toFixed(0)} dB`);
  check(gone < -90, 'silent once it is switched off', `${gone.toFixed(0)} dB`);
  check(pull > levels.camry.pull - 3 && pull < Math.min(...SPORTY.map((sporty) => levels[sporty].pull)), 'about as loud as a Camry, not as a sports car', `${pull.toFixed(1)} against ${levels.camry.pull.toFixed(1)} dB`);
  const edges = [[4, 6.9], [7.3, 8.9]].map((s) => shrill(left, s).bands);
  check(edges.every(([, ...high]) => high.every((v, i) => v < [-12, -20, -30][i])), 'and nothing about it is shrill', `${edges.map((bands) => bands.map((v) => v.toFixed(0)).join(' ')).join(', ')} dB`);
  check(busy < 0.12, 'easy to work out', `${(busy * 100).toFixed(1)}% of the time it plays`);
}

// The sound has to fit the car: a Camry is not a sports car
const everyday = Object.keys(levels).filter((id) => !SPORTY.includes(id));
const [calm, wild] = [everyday, SPORTY].map((ids) => ids.map((id) => levels[id]));
const [quiet, noisy] = [Math.max(...calm.map((l) => l.pull)), Math.min(...wild.map((l) => l.pull))];
check(quiet < noisy - 1.5, 'every everyday car is quieter than any sports car', `${quiet.toFixed(1)} against ${noisy.toFixed(1)} dB`);
const [dull, sharp] = [Math.max(...calm.map((l) => l.edge)), Math.min(...wild.map((l) => l.edge))];
check(dull < sharp - 4, 'and has less of an edge', `${dull.toFixed(1)} against ${sharp.toFixed(1)} dB above 2,500 Hz`);
check(calm.every((l) => l.most < 4800) && wild.every((l) => l.most > 6000), 'and shifts long before', `by ${Math.max(...calm.map((l) => l.most)).toFixed(0)} against ${Math.min(...wild.map((l) => l.most)).toFixed(0)} rpm and up`);
const [camry, sports] = [levels.camry, noisy];
check(camry.pull < sports - 4 && camry.most < 4000, 'a Camry sounds like a Camry', `${camry.pull.toFixed(1)} dB, ${camry.most.toFixed(0)} rpm at most`);

// A friend's vehicle only tells its speed
const box = new Gearbox();
const far = engineOf('amggt');
let speed = 0;
let [worked, eased] = [0, 0];
for (let t = 0; t < 12; t += FRAME) {
  speed = Math.max(0, speed + (t < 5 ? 7 : t < 8 ? 0 : -8) * FRAME);
  const { load } = box.update(FRAME, far, Math.round(speed * 20) / 20, null);
  if (t > 1 && t < 5) worked = Math.max(worked, load);
  if (t > 9 && t < 10) eased = Math.max(eased, load);
}
check(worked > 0.7 && eased < 0.6, "a friend's car is heard to work and to ease off from its speed alone", `${worked.toFixed(2)} and ${eased.toFixed(2)}`);

console.log(failed ? `\n${failed} failed` : '\nAll good');
process.exit(failed ? 1 : 0);
