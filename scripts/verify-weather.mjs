/**
 * Checks the seasons and the real weather without a browser and without asking anybody: which season it is by the date, what
 * comes out of answers of the National Weather Service, whole, odd and broken ones, how often the server
 * (server/cloudflare/worker.js) asks for them, what the game does with what the server says, and what a player can pick.
 *
 *     npm run verify:weather
 */
import { createRequire } from 'node:module';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { WORKER } from '../server/build.mjs';
import { Cloudflare } from '../server/stand-in.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const { build } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-weather-'));
await build({
  stdin: { contents: "export * from './src/net/weather'; export * from './src/net/sky'; export * from './src/game/season'; export * from './src/game/realWeather'; export * from './src/game/ownSky'; export * from './src/game/weatherWords';", resolveDir: ROOT, loader: 'ts' },
  bundle: true, format: 'esm', platform: 'node', outfile: join(tmp, 'weather.mjs'), logLevel: 'error',
});
const W = await import(pathToFileURL(join(tmp, 'weather.mjs')).href);
rmSync(tmp, { recursive: true, force: true });

const failures = [];
const check = (ok, what) => {
  if (!ok) failures.push(what);
};
const same = (got, want, what) => check(JSON.stringify(got) === JSON.stringify(want), `${what}: ${JSON.stringify(got)} instead of ${JSON.stringify(want)}`);

// ---------------------------------------------------------------- seasons by the calendar in Revere
for (const [at, want] of [
  ['2026-01-01T12:00Z', 'winter'], ['2026-04-14T20:00Z', 'winter'], ['2026-04-15T12:00Z', 'spring'], ['2026-05-31T20:00Z', 'spring'], ['2026-06-01T12:00Z', 'summer'],
  ['2026-09-30T20:00Z', 'summer'], ['2026-10-01T12:00Z', 'fall'], ['2026-11-14T20:00Z', 'fall'], ['2026-11-15T12:00Z', 'winter'], ['2028-02-29T12:00Z', 'winter'],
  // Still the evening before in Revere
  ['2026-06-01T03:30Z', 'spring'], ['2026-11-15T04:30Z', 'fall'],
]) same(W.seasonOn(new Date(at)), want, `the season at ${at}`);

// ---------------------------------------------------------------- what the weather service says
const NOW = Date.parse('2026-12-27T17:10:00Z');
const value = (n, unit) => ({ unitCode: `wmoUnit:${unit}`, value: n, qualityControl: 'V' });
/** One observation the way api.weather.gov writes it, `hours` ago. */
const seen = (hours, { text = 'Clear', now = [], sky = ['CLR'], t = 5, wind = 18, far = 16093, metar = '' } = {}) => ({
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [-71.03, 42.36] },
  properties: {
    station: 'https://api.weather.gov/stations/KBOS',
    timestamp: new Date(NOW - hours * 3600e3).toISOString().replace('.000Z', '+00:00'),
    rawMessage: metar,
    textDescription: text,
    presentWeather: now.map(([weather, intensity = null, modifier = null, inVicinity = false]) => ({ intensity, modifier, weather, rawString: '', inVicinity })),
    temperature: value(t, 'degC'),
    windSpeed: value(wind, 'km_h-1'),
    windGust: value(null, 'km_h-1'),
    visibility: value(far, 'm'),
    cloudLayers: sky.map((amount, i) => ({ base: value(600 + i * 900, 'm'), amount })),
  },
});
const all = (...list) => ({ type: 'FeatureCollection', features: list });
/** Without the time of the measurement, which has a check of its own. */
const read = (latest, before = null) => {
  const answer = W.readStation(latest, before, NOW);
  if (answer) delete answer.at;
  return answer;
};
const kind = (latest) => read(latest)?.kind;

same(read(seen(0.3, { sky: ['FEW', 'SCT'] })), { kind: 'clear', amount: 0, clouds: 0.4, lying: 0, wind: 5, temperature: 5 }, 'a few clouds');
same(kind(seen(0.3, { text: 'Cloudy', sky: ['SCT', 'OVC'] })), 'cloudy', 'an overcast sky');
same(kind(seen(0.3, { text: 'Mostly Cloudy', sky: ['BKN'] })), 'cloudy', 'a mostly cloudy sky');
const snows = read(seen(0.3, { text: 'Light Snow and Fog/Mist', now: [['snow', 'light'], ['fog_mist']], sky: ['OVC'], t: -2, far: 2400 }));
same([snows.kind, snows.amount, snows.temperature], ['snow', 0.35, -2], 'light snow');
same(read(seen(0.3, { now: [['snow', 'heavy']], sky: ['VV'], t: -1 })).amount, 1, 'heavy snow');
same(kind(seen(0.3, { now: [['snow', null, 'blowing']], t: -5 })), 'clear', 'snow that only blows around');
same(kind(seen(0.3, { now: [['rain', 'light'], ['snow', 'light']], t: 0.5 })), 'snow', 'rain and snow near freezing');
same(kind(seen(0.3, { now: [['rain', 'moderate'], ['snow', 'light']], t: 3 })), 'rain', 'mostly rain at three degrees');
same(read(seen(0.3, { now: [['drizzle', 'light']], sky: ['OVC'] })).amount, 0.21, 'drizzle is less than rain');
same(kind(seen(0.3, { now: [['thunderstorms', null, null, true]], sky: ['SCT'] })), 'clear', 'a thunderstorm somewhere near');
same(kind(seen(0.3, { now: [['fog']], far: 400 })), 'mist', 'fog');
same(kind(seen(0.3, { now: [['fog_mist']], far: 9000, sky: ['OVC'] })), 'cloudy', 'haze one can see through');
same(kind(seen(0.3, { text: 'Heavy Rain', now: [] })), 'rain', 'only the words are there');
const fahrenheit = seen(0.3);
fahrenheit.properties.temperature = value(50, 'degF');
same(read(fahrenheit).temperature, 10, 'degrees Fahrenheit');

// Broken ones: no weather, but never an error
const without = (...names) => {
  const o = seen(0.3, { sky: ['OVC'] });
  for (const n of names) delete o.properties[n];
  return o;
};
for (const [what, answer] of Object.entries({ nothing: null, 'a word': 'closed', 'an empty object': {}, 'no properties': { properties: null }, 'an error of theirs': { title: 'Not Found', status: 404 }, 'no time': without('timestamp'), 'from this morning': seen(5), 'a time that is none': { properties: { timestamp: 'soon' } } }))
  same(read(answer), null, what);
const bare = read(without('temperature', 'windSpeed', 'presentWeather', 'textDescription', 'visibility'));
same(bare, { kind: 'cloudy', amount: 0, clouds: 1, lying: 0, wind: 3, temperature: null }, 'values that are missing');
same(W.readStation(seen(0.5), null, NOW).at, NOW - 0.5 * 3600e3, 'when it was measured');
const nulls = seen(0.3);
for (const k of ['temperature', 'windSpeed', 'visibility']) nulls.properties[k].value = null;
Object.assign(nulls.properties, { cloudLayers: [null, { amount: 7 }], presentWeather: [null, 3, { weather: null }] });
same(read(nulls)?.kind, 'clear', 'values that are null');

// As they really came from Logan at Christmas 2026: the hourly ones often have empty lists and only the airport's own message
const hourly = (hours, metar, { t = 5, far = 16090 } = {}) => {
  const o = seen(hours, { text: '', sky: [], metar, t, far });
  return Object.assign(o, { properties: { ...o.properties, icon: null, provider: 'ASOS' } });
};
const inShort = (metar, more) => { const w = read(hourly(0.3, metar, more)); return w && [w.kind, w.amount, w.clouds]; };
same(inShort('KBOS 251154Z 28010KT 230V290 5SM RA BR BKN009 OVC013 12/12 A2950 RMK AO2 SLP989 P0011 60058 70231 T01220117 $'), ['rain', 0.65, 1], 'rain in the airport\'s own words');
same(inShort('KBOS 261154Z 22012KT 10SM CLR 01/M07 A3021 RMK AO2 SLP230 70014 $'), ['clear', 0, 0], 'a clear sky in its words');
same(inShort('KBOS 231154Z 13009KT 10SM FEW028 BKN055 BKN250 04/00 A3043 RMK AO2 SLP302'), ['cloudy', 0, 0.75], 'clouds in its words');
same(inShort('KBOS 272154Z 06005KT 10SM BKN140 BKN250 07/03 A3032 RMK AO2 SLP267 T00720028'), ['clear', 0, 0.4], 'thin clouds high up, which the report a minute later calls clear');
same(inShort('KBOS 241154Z 11014KT 10SM FEW026 BKN040 OVC050 11/10 A3011 RMK AO2'), ['cloudy', 0, 1], 'a closed sky in its words');
same(inShort('KBOS 271154Z 02015G25KT 1/2SM -SN FG VV008 M02/M03 A2990 RMK AO2 SNB12', { t: -2 }), ['snow', 0.35, 1], 'light snow in its words');
same(inShort('KBOS 271154Z 02015KT 1/4SM +SNRA VV004 00/M01 A2990', { t: 0 }), ['snow', 1, 1], 'heavy snow and rain in its words');
same(inShort('KBOS 271154Z 02025KT 6SM BLSN SCT040 M05/M09 A2990', { t: -5 })?.[0], 'clear', 'blowing snow in its words');
same(inShort('KBOS 271154Z 18010KT 10SM VCTS SCT040CB 20/15 A2990')?.[0], 'clear', 'a thunderstorm near by in its words');
same(inShort('KBOS 271154Z 18010KT 2SM TSRA OVC020CB 20/15 A2990')?.[0], 'rain', 'a thunderstorm in its words');
same(inShort('KBOS 271154Z 00000KT 1/8SM FZFG VV001 M01/M01 A2990', { far: 200 })?.[0], 'mist', 'freezing fog in its words');
same(inShort(''), null, 'one that says nothing about the sky');
same(read(hourly(0.1, ''), all(hourly(0.1, ''), seen(0.2, { text: 'Cloudy', sky: ['OVC'] }), seen(1, { sky: ['CLR'] }))).kind, 'cloudy', 'then the one before it counts');
same(read(hourly(0.1, ''), all(hourly(0.1, ''), seen(4, { sky: ['CLR'] }))), null, 'unless that is too old');
check(!W.needsMore(seen(0.1, { t: 15 })) && W.needsMore(hourly(0.1, '', { t: 15 })) && W.needsMore(seen(0.1, { t: 2 })), 'when the ones before are asked for');

// ---------------------------------------------------------------- snow on the ground
const left = (...list) => W.snowLeft(all(...list), NOW);
const hours = (from, to, what) => Array.from({ length: from - to }, (_, i) => seen(from - i, what));
const snowing = { now: [['snow', 'moderate']], sky: ['OVC'], t: -3 };
check(left(...hours(30, 24, snowing), ...hours(24, 0, { t: -4 })) > 0.8, 'six hours of snow yesterday, and freezing since: it is gone');
check(left(...hours(30, 24, snowing), ...hours(24, 0, { t: 9 })) === 0, 'six hours of snow yesterday, and nine degrees since: it is still there');
check(left(...hours(3, 0, { ...snowing, t: 4 })) === 0, 'snow at four degrees lies');
check(left(...hours(20, 14, snowing), ...hours(14, 6, { now: [['rain', 'heavy']], t: 5 })) < 0.35, 'heavy rain leaves the snow alone');
check(left(...hours(24, 0, { t: -10 })) === 0, 'it lies without having fallen');
same(left(...hours(12, 4, { t: -2 }), seen(4, { t: -2, metar: 'KBOS 271154Z 31012KT 10SM CLR M02/M09 A3012 RMK AO2 4/004' })), 1, 'four inches measured');
same(left(...hours(12, 4, snowing), seen(4, { t: -2, metar: 'KBOS 271154Z RMK AO2 4/000' })), 0, 'none measured');
const everyOther = Array.from({ length: 36 }, (_, i) => (i % 2 ? hourly(3 - i / 12, '', { t: -3 }) : seen(3 - i / 12, snowing)));
check(left(...everyOther) > 0.6, 'three hours of snow, with every other report empty: hardly any lies');
for (const odd of [null, {}, { features: 'none' }, all(null, {}, { properties: {} })]) same(W.snowLeft(odd, NOW), 0, 'no list of hours');

// ---------------------------------------------------------------- the server
let clock = NOW;
const cloud = new Cloudflare(readFileSync(WORKER, 'utf8'), { now: () => clock, setTimeout, clearTimeout });
const asked = [];
let answers = {};
cloud.outside = async (url, init) => {
  asked.push(url);
  check(Boolean(init.headers['User-Agent']), 'the weather service is asked without a name');
  const said = answers[url.endsWith('/latest') ? 'latest' : 'before'];
  if (said instanceof Error) throw said;
  return { ok: said !== 503, status: said === 503 ? 503 : 200, json: async () => (said === 'broken' ? JSON.parse('<html>') : said) };
};
const SITE = 'https://revere.example';
const get = async (origin) => {
  const { status, headers, body } = await cloud.fetch(`${SITE}/weather`, origin ? { Origin: origin } : {});
  return { status, weather: status === 200 ? JSON.parse(body) : null, keep: headers.get('Cache-Control'), page: headers.get('Access-Control-Allow-Origin') };
};
answers = { latest: seen(0.2, { ...snowing }), before: all(...hours(8, 0, snowing)) };
const first = await get();
same([first.status, first.weather.kind, first.weather.lying, first.keep], [200, 'snow', 1, 'public, max-age=900'], 'the first answer');
same(Object.keys(first.weather), ['kind', 'amount', 'clouds', 'lying', 'wind', 'temperature', 'at'], 'what is passed on');
same(asked.length, 2, 'questions for the first answer');
for (let i = 0; i < 50; i++) await get();
clock += 890e3;
await get();
same(asked.length, 2, 'questions within a quarter of an hour');
clock += 20e3;
answers = { latest: seen(-0.25, { t: 15 }), before: new Error('not asked for') };
same([(await get()).weather.kind, asked.length], ['clear', 3], 'on a warm day nobody asks for the snow of the days before');
clock += 901e3;
answers = { latest: 503 };
same([(await get()).weather.kind, asked.length], ['clear', 4], 'the old answer while there is no new one');
await get();
same(asked.length, 4, 'questions right after a failure');
for (const wrong of [new Error('no route'), 'broken', null, { properties: {} }]) {
  clock += 130e3;
  answers = { latest: wrong };
  same((await get()).status, 200, 'an answer although theirs is broken');
}
clock += 3 * 3600e3;
same((await get()).weather, null, 'after three hours without news');
clock += 130e3;
answers = { latest: seen((NOW - clock) / 3600e3 + 0.1, { now: [['rain', 'light']], t: 3 }), before: 'broken' };
same([(await get()).weather.kind, (await get()).weather.lying], ['rain', 0], 'without the hours before it');
same([(await get('https://elsewhere.example')).status, (await get('http://localhost:5173')).page], [403, 'http://localhost:5173'], 'who may ask');
same(cloud.errors.length, 0, 'errors on the server');

// ---------------------------------------------------------------- the game
const told = [];
let said = null;
let ticks = [];
let asks = 0;
Object.assign(globalThis, { document: { hidden: false } });
const real = { fetch: globalThis.fetch, setInterval: globalThis.setInterval, now: Date.now };
globalThis.setInterval = (work) => ticks.push(work);
Date.now = () => clock;
globalThis.fetch = async (url) => {
  asks++;
  same(url, 'https://rooms.example/weather', 'the address');
  if (said instanceof Error) throw said;
  return { ok: said !== 404, json: async () => said };
};
const settle = () => new Promise(setImmediate);
const quiet = new W.RealWeather(null);
quiet.onAnswer(() => told.push('never'));
same([asks, ticks.length], [0, 0], 'a game without a server asks');
said = new Error('offline');
const weather = new W.RealWeather('wss://rooms.example');
weather.onAnswer((now) => told.push(`${now.kind} ${now.lying}`));
await settle();
const minutes = async (n) => {
  for (let i = 0; i < n * 3; i++) {
    clock += 20e3;
    ticks.forEach((tick) => tick());
    await settle();
  }
};
same([told.length, weather.now], [0, null], 'offline');
const asksIn = async (n) => {
  const before = asks;
  await minutes(n);
  return asks - before;
};
// After 1, 2, 4 and 8 minutes, and then every quarter of an hour
same(await asksIn(16), 4, 'questions in the first quarter of an hour without an answer');
for (const nonsense of [404, null, 'sunny', { kind: 'tornado' }, []]) {
  said = nonsense;
  same(await asksIn(15), 1, `questions in a quarter of an hour of ${JSON.stringify(nonsense)}`);
}
same(told.length, 0, 'nonsense from the server');
said = { kind: 'snow', amount: 7, clouds: 'all', lying: -3, wind: 1e9, temperature: 'cold', extra: 1 };
await minutes(15);
same([told.splice(0), weather.now], [['snow 0'], { kind: 'snow', amount: 1, clouds: 0, lying: 0, wind: 40, temperature: null }], 'numbers out of range');
globalThis.document.hidden = true;
same(await asksIn(60), 0, 'questions while nobody looks');
globalThis.document.hidden = false;
const often = await asksIn(60);
check(often <= 5, `${often} questions in an hour`);
said = new Error('offline');
await minutes(15);
said = { kind: 'rain', amount: 1 };
same([await asksIn(2), told.at(-1)], [1, 'rain 0'], 'back online after a moment');
Object.assign(globalThis, { fetch: real.fetch, setInterval: real.setInterval });
Date.now = real.now;

// ---------------------------------------------------------------- a sky of the player's own
const kept = new Map();
globalThis.localStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, value) => kept.set(key, value), removeItem: (key) => kept.delete(key) };
/** Half past two in the afternoon in Revere, and other times of that day. */
let late = Date.parse('2026-12-28T19:30:00Z');
const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...at) {
    super(...(at.length ? at : [late]));
  }
  static now = () => late;
};
const own = (start, time = 'day') => {
  const it = new W.OwnSky(time, start);
  const news = [];
  it.on((what, settled) => news.push(settled ? what : `${what}...`));
  return { it, news, is: () => [it.weather, it.now.kind, it.timeOfDay, it.hour, Math.round(it.clock * 60) / 60, it.isReal] };
};
const drizzle = { kind: 'rain', amount: 0.2, clouds: 1, lying: 0, wind: 6, temperature: 8, at: late - 600e3 };
{
  const { it, news, is } = own();
  same(is(), ['auto', 'clear', 'day', null, 14.5, true], 'nothing picked, and no answer yet');
  it.hear(drizzle);
  it.hear({ ...drizzle, kind: 'snow', at: late - 1200e3 });
  same([is(), news.splice(0)], [['auto', 'rain', 'day', null, 14.5, true], ['weather']], 'the real weather, and an older answer');
  it.pickWeather('snow');
  it.hear({ ...drizzle, kind: 'mist', at: late });
  same([is(), it.real.kind, news.splice(0)], [['snow', 'snow', 'day', null, 14.5, false], 'mist', ['weather', 'words']], 'snow stays, whatever it is like outside');
  it.pickTime({ by: 'clock', hour: 22 }, false);
  same([is(), kept.has('revere_time'), news.splice(0)], [['snow', 'snow', 'night', 22, 22, false], false, ['time...']], 'dragging the clock is not remembered');
  it.pickTime({ by: 'clock', hour: 22.5 });
  it.pickSeason('fall');
  same([is(), news.splice(0), W.pickedSeason(), W.season()], [['snow', 'snow', 'night', 22.5, 22.5, false], ['time', 'words'], 'fall', 'fall'], 'letting it go, and the fall');
  same([own().is(), own('address', 'golden').is().slice(0, 4), own('test').is().slice(0, 4)], [['snow', 'snow', 'night', 22.5, 22.5, false], ['snow', 'snow', 'golden', null], ['clear', 'clear', 'day', null]], 'the next visit, one with ?time=sunset, and a test');
  late += 12.1 * 3600e3;
  same(own('saved', 'night').is(), ['snow', 'snow', 'night', null, 2.6, false], 'the time only for half a day');
  late -= 12.1 * 3600e3;
  it.backToReal();
  same([is(), W.pickedSeason(), W.season(), own().is()[5], [...kept.values()]], [['auto', 'mist', 'day', null, 14.5, true], null, W.seasonOn(new RealDate()), true, ['auto', 'null', 'auto']], 'back to the real Revere');
  news.length = 0;
  it.tick();
  late += 90 * 60e3;
  it.tick();
  same([is(), news.splice(0)], [['auto', 'mist', 'golden', null, 16, true], ['words', 'time']], 'the sun goes on by itself');
  same([it.nextTime(), it.nextTime(), it.nextTime()], ['day', 'night', 'golden'], 'T goes through the looks');
  late += 6 * 3600e3;
  news.length = 0;
  it.tick();
  same([it.timeOfDay, news], ['golden', []], 'and there it stays');
  const test = own('test').it;
  test.backToReal();
  test.pickWeather('rain');
  same([test.hour, test.isReal, kept.get('revere_weather')], [null, false, 'auto'], 'a test leaves no trace');
}
globalThis.Date = RealDate;
same([W.weatherWords(drizzle), W.weatherWords(W.PICKED.clear), W.weatherWords({ ...W.PICKED.clear, clouds: 0, lying: 0.5 }), W.weatherWords({ ...W.PICKED.snow, amount: 1 }), W.degrees(-2), W.degrees(-17.8)], ['Light rain', 'A few clouds', 'Clear', 'Heavy snow', '28°', '0°'], 'in words');
for (const season of W.SEASONS) for (const kind of W.WEATHERS) {
  const [night, golden, day] = ['night', 'golden', 'day'].map((time) => W.usualTemperature(kind, season, time));
  check(night <= golden && golden <= day && night > -10 && day < 30, `${kind} in ${season}: ${night}, ${golden} and ${day} degrees`);
  check(kind === 'snow' ? day < 0 : kind !== 'rain' || night > 0, `${kind} in ${season} at ${night} to ${day} degrees`);
}

// ---------------------------------------------------------------- the sky in a message, for games from before everybody had their own
const now = { kind: 'snow', amount: 0.35, clouds: 1, lying: 0.6, wind: 5, temperature: -2 };
const sky = { time: 'night', hour: 21.5, weather: 'snow', real: now };
same(W.readSky(JSON.parse(JSON.stringify(W.tellSky(sky)))), sky, 'there and back');
same(W.tellSky(sky).weather, 'mist', 'what a game that knows no snow is told');
same(W.readSky({ time: 'day', hour: null, weather: 'rain' }), { time: 'day', hour: null, weather: 'rain', real: null }, 'from such a game');
same(W.readSky({ time: 'day', weather: 'clear', kind: 'hail' })?.weather, 'clear', 'a kind from the future');
same(W.readSky({ ...W.tellSky(sky), real: { kind: 'rain' } })?.real, null, 'details of other weather');
for (const wrong of [null, 'snow', {}, { time: 'day' }, { time: 'day', weather: 'snowy' }, { time: 'day', kind: ['snow'] }]) same(W.readSky(wrong), null, `the sky ${JSON.stringify(wrong)}`);

for (const f of failures) console.error(`✗ ${f}`);
console.log(failures.length ? 'verify:weather FAILED' : 'verify:weather PASSED');
process.exit(failures.length ? 1 : 0);
