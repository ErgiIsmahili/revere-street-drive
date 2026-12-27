/**
 * Checks the sky at every minute of the clock, without a browser: the sun rises and sets when it really does in
 * Revere, the light never jumps while the player drags the clock, and the loading film agrees with the game
 * about what it looks like outside.
 *
 *     npm run verify:sky
 */
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { build } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-sky-'));
await build({
  stdin: { contents: "export * from './src/game/atmosphere'; export * from './src/game/sunOverRevere'; export { SHINE } from './src/game/lampLight'; export { getMoodForAtmosphere } from './src/game/postProcessing'; export { layFinish } from './src/game/finish'; export { layShadowFade } from './src/game/sunShadow';", resolveDir: ROOT, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: join(tmp, 'sky.mjs'), logLevel: 'error',
});
const S = await import(pathToFileURL(join(tmp, 'sky.mjs')).href);
rmSync(tmp, { recursive: true, force: true });

const failures = [];
const check = (ok, what) => {
  if (!ok) failures.push(what);
};
const at = (day, hour = 17) => new Date(Date.parse(`${day}T00:00Z`) + hour * 36e5);

// ---- sunrise and sunset in Boston as published for these days (sunrise-sunset.org, surf-life.blue), in minutes
const PUBLISHED = [
  ['2026-05-09', 5 * 60 + 27, 19 * 60 + 54],
  ['2026-06-06', 5 * 60 + 9, 20 * 60 + 19],
  ['2026-12-24', 7 * 60 + 9, 16 * 60 + 17],
];
let off = 0;
for (const [day, rise, set] of PUBLISHED) {
  const t = S.sunTimes(at(day));
  off = Math.max(off, Math.abs(t.rise * 60 - rise), Math.abs(t.set * 60 - set));
}
check(off <= 4, `sunrise or sunset is ${off.toFixed(1)} minutes off`);

// ---- white paint under a street lamp is bright, but does not glow like a lamp itself. The moon adds a little to it
for (const time of ['night', 'golden']) {
  for (const weather of ['clear', 'mist', 'rain']) {
    const { bloomThreshold } = S.getMoodForAtmosphere(time, weather);
    check(S.SHINE.most > 0.6 && S.SHINE.most + 0.08 < bloomThreshold, `${time}, ${weather}: what lamps light glows from ${bloomThreshold} on, and it gets as bright as ${S.SHINE.most}`);
  }
}

// ---- both are put into three.js by the words they replace there, which another version of it may have changed
check(S.layFinish(), 'three.js has no place for the finish of the picture');
check(S.layShadowFade(), 'three.js has no place for the soft edge around the shadows');

// ---- every minute of a winter, spring and summer day
const COLORS = ['skyTop', 'skyMid', 'skyHorizon', 'cloudColor', 'fogColor', 'hemiSky', 'hemiGround'];
const light = (l) => [16, 8, 0].map((s) => (((l.sunColor >> s) & 255) / 255) ** 2.2 * l.sunIntensity);
let [jump, brighter] = [0, 0];
for (const day of ['2026-12-24', '2026-03-20', '2026-06-21']) {
  let last = null;
  for (let m = 0; m <= 1440; m++) {
    const sky = S.skyAt((m % 1440) / 60, at(day));
    const where = `${day} ${S.clockText(m / 60)}`;
    const values = Object.values(sky.look).flat().filter((v) => typeof v === 'number');
    check(values.every(Number.isFinite), `${where}: a value is missing`);
    check(sky.look.sunPos[1] > 40, `${where}: the light comes from below`);
    if (last) {
      for (const k of COLORS) for (const s of [16, 8, 0]) jump = Math.max(jump, Math.abs(((sky.look[k] >> s) & 255) - ((last.look[k] >> s) & 255)));
      const [a, b] = [light(last.look), light(sky.look)];
      a.forEach((v, i) => (brighter = Math.max(brighter, Math.abs(v - b[i]))));
      // The moon may only take over from the sun while neither gives any light
      if (Math.hypot(...sky.look.sunPos.map((v, i) => v - last.look.sunPos[i])) > 60) check(Math.max(...a, ...b) < 0.12, `${where}: the light jumps to another side of the sky`);
    }
    last = sky;
  }
  // The light may come in steeper than the sun stands, but not from much higher, or shadows would not fit the hour
  const noon = S.skyAt(12, at(day)).look.sunPos;
  const steeper = (Math.asin(noon[1] / Math.hypot(...noon)) * 180) / Math.PI - S.sunAt(12, at(day)).height;
  check(steeper >= 0 && steeper < 7, `${day}: at noon the light comes in ${steeper.toFixed(1)} degrees steeper than the sun stands`);
  check(S.skyAt(12, at(day)).time === 'day' && S.skyAt(12, at(day)).look.lamps === 0, `${day}: noon is not day`);
  check(S.skyAt(0, at(day)).time === 'night' && S.skyAt(0, at(day)).look.lamps === 1, `${day}: midnight is not night`);
}
// Near black, a hint of light is already many steps of a color channel
check(jump <= 20, `the sky changes by ${jump} of 255 within one minute`);
check(brighter <= 0.3, `the light changes by ${brighter.toFixed(2)} within one minute`);

// ---- the loading film has the same rule written out by itself, as it starts before the game is there
const film = readFileSync(join(ROOT, 'public/loading/film.js'), 'utf8').match(/function sunOverRevere\(now\) \{[\s\S]*?\n  \}/)[0];
const sunOverRevere = new Function(`${film}; return sunOverRevere;`)();
let [differ, total] = [0, 0];
for (let d = 0; d < 365; d += 5) for (let m = 0; m < 1440; m += 5) {
  const now = new Date(Date.UTC(2026, 0, 1 + d, 0, m));
  total++;
  if (sunOverRevere(now) !== S.lookNow(now)) differ++;
}
check(differ / total < 0.01, `the loading film and the game disagree ${((100 * differ) / total).toFixed(1)}% of the time`);

console.log(`verify:sky | sunrise and sunset within ${off.toFixed(1)} min, sky within ${jump}/255 and light within ${brighter.toFixed(2)} from one minute to the next, film and game differ ${((100 * differ) / total).toFixed(2)}% of the time`);
for (const f of failures.slice(0, 12)) console.log(`  FAIL ${f}`);
console.log(`verify:sky ${failures.length ? `FAILED: ${failures.length}` : 'PASSED'}`);
process.exit(failures.length ? 1 : 0);
