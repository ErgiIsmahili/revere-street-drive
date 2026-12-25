/**
 * Downloads that are not given up (src/game/downloads.ts), without a browser and in made-up time: a signal that comes
 * and goes, files the server does not have, and pictures that get lost.
 *
 *   npm run verify:downloads
 */
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { buildSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
const tmp = mkdtempSync(join(tmpdir(), 'revere-downloads-'));
const out = join(tmp, 'downloads.mjs');
buildSync({ entryPoints: [join(root, 'src/game/downloads.ts')], bundle: true, format: 'esm', platform: 'node', outfile: out, logLevel: 'error' });

// Time that only passes when told to
let now = 0;
let timers = [];
let ids = 0;
globalThis.setTimeout = (run, ms = 0) => (timers.push({ id: ++ids, at: now + ms, run }), ids);
globalThis.clearTimeout = (id) => (timers = timers.filter((t) => t.id !== id));
const settle = async () => {
  for (let i = 0; i < 40; i++) await Promise.resolve();
};
const pass = async (seconds) => {
  const end = now + seconds * 1000;
  for (await settle(); ; await settle()) {
    const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
    if (!next) break;
    now = next.at;
    timers = timers.filter((t) => t !== next);
    next.run();
  }
  now = end;
};
const ears = {};
const listen = (type, hear) => (ears[type] ??= []).push(hear);
const tell = (type) => ears[type].forEach((hear) => hear());
const browser = { onLine: true };
Object.defineProperty(globalThis, 'navigator', { value: browser, configurable: true });
globalThis.window = { addEventListener: listen };
globalThis.document = { addEventListener: listen, hidden: false };

const D = await import(pathToFileURL(out).href);
rmSync(tmp, { recursive: true, force: true });

/** A server and a signal. `answer` says what comes of the next download. */
function site(answer) {
  const asked = [];
  const loader = {
    loadAsync: async (url) => {
      asked.push(now / 1000);
      const got = answer(asked.length);
      if (got instanceof Error) throw got;
      return { url, parser: { getDependencies: async () => got } };
    },
  };
  return { asked, loader };
}
const LOST = () => new TypeError('Load failed');
const WHOLE = ['paint', 'glass'];
/** Starts a download and keeps an eye on it. */
function start(loader, ...how) {
  const it = { state: 'waiting', at: null, model: null };
  D.loadModel(loader, 'car.glb', ...how).then(
    (model) => Object.assign(it, { state: 'here', at: now / 1000, model }),
    (error) => Object.assign(it, { state: 'given up', at: now / 1000, error })
  );
  return it;
}

let failed = 0;
async function check(what, run) {
  now = 0;
  timers = [];
  browser.onLine = true;
  let problem;
  try {
    problem = await run();
  } catch (e) {
    problem = e.stack;
  }
  console.log(`${problem ? 'FAIL' : 'ok  '} ${what}${problem ? `: ${problem}` : ''}`);
  if (problem) failed++;
}
const say = (it, asked) => `${it.state} at ${it.at} s, asked at ${asked.join(', ')} s`;

await check('a good connection is asked once', async () => {
  const { loader, asked } = site(() => WHOLE);
  const it = start(loader);
  await pass(300);
  return (it.state !== 'here' || it.at !== 0 || asked.length !== 1) && say(it, asked);
});
await check('a moment without signal costs about a second', async () => {
  const { loader, asked } = site((n) => (n < 2 ? LOST() : WHOLE));
  const it = start(loader);
  await pass(300);
  return (it.state !== 'here' || it.at > 1.5) && say(it, asked);
});
await check('a minute without signal is no reason to give up', async () => {
  const { loader, asked } = site(() => (now < 60_000 ? LOST() : WHOLE));
  const it = start(loader);
  await pass(300);
  return (it.state !== 'here' || it.at > 100) && say(it, asked);
});
await check('a server that never answers is left alone after some minutes', async () => {
  const { loader, asked } = site(LOST);
  const it = start(loader);
  await pass(3600);
  return (it.state !== 'given up' || asked.length > 8 || it.at > 300) && say(it, asked);
});
await check('ten minutes in a tunnel: nothing is asked for, and all of it comes right after', async () => {
  const { loader, asked } = site(() => (browser.onLine ? WHOLE : LOST()));
  browser.onLine = false;
  const many = Array.from({ length: 5 }, () => start(loader));
  await pass(600);
  const inside = asked.length;
  browser.onLine = true;
  tell('online');
  await pass(3);
  return (many.some((it) => it.state !== 'here') || inside > 5) && `${say(many[0], asked)}, ${inside} asked for inside`;
});
await check('coming back from another app does not wait for the next try, but for the connection to settle', async () => {
  const { loader, asked } = site(() => (now < 35_000 ? LOST() : WHOLE));
  const it = start(loader);
  await pass(40);
  if (it.state !== 'waiting') return say(it, asked);
  tell('visibilitychange');
  await pass(0.5);
  if (it.state !== 'waiting') return `too soon: ${say(it, asked)}`;
  await pass(1);
  return it.state !== 'here' && say(it, asked);
});
await check('somebody who waits for it hears soon that it does not work, with a connection and without', async () => {
  for (const onLine of [true, false]) {
    now = 0;
    browser.onLine = onLine;
    const { loader, asked } = site(LOST);
    const it = start(loader, D.WAITING);
    await pass(300);
    if (it.state !== 'given up' || it.at > 4 || asked.length !== 3) return say(it, asked);
  }
});
await check('somebody who needs it now ends the wait', async () => {
  const { loader, asked } = site(() => (now < 20_000 ? LOST() : WHOLE));
  let wake = null;
  const it = start(loader, D.BACKGROUND, { onNap: (go) => (wake = go) });
  await pass(21);
  if (it.state !== 'waiting') return say(it, asked);
  wake();
  await pass(0.1);
  return it.state !== 'here' && say(it, asked);
});
await check('a file the server does not have is asked for once, and one it is too busy for again', async () => {
  const answer = (status) => Object.assign(new Error(`responded with ${status}`), { response: { status } });
  const missing = site(() => answer(404));
  const busy = site((n) => (n < 3 ? answer(503) : WHOLE));
  const [a, b] = [start(missing.loader), start(busy.loader)];
  await pass(300);
  return (a.state !== 'given up' || missing.asked.length !== 1 || b.state !== 'here') && `${say(a, missing.asked)}; ${say(b, busy.asked)}`;
});
await check('what is left out on purpose is not asked for again', async () => {
  const { loader, asked } = site(() => new D.Skipped('Skipped in light mode'));
  const it = start(loader);
  await pass(300);
  return (it.state !== 'given up' || asked.length !== 1) && say(it, asked);
});
await check('a model that lost a picture on the way is loaded again', async () => {
  const { loader, asked } = site((n) => (n < 2 ? ['paint', null] : WHOLE));
  const it = start(loader);
  await pass(300);
  return (it.state !== 'here' || asked.length !== 2) && say(it, asked);
});
await check('one whose picture never comes is shown without it, and not loaded over and over', async () => {
  const { loader, asked } = site(() => ['paint', null]);
  const it = start(loader);
  await pass(300);
  return (it.state !== 'here' || asked.length !== 3) && say(it, asked);
});
await check('and so is one whose signal is gone after that', async () => {
  const { loader, asked } = site((n) => (n < 2 ? ['paint', null] : LOST()));
  const it = start(loader);
  await pass(3600);
  return it.state !== 'here' && say(it, asked);
});
if (timers.length) console.log(`FAIL ${timers.length} timers left over`, failed++);
console.log(failed ? 'verify:downloads FAILED' : 'verify:downloads PASSED');
process.exitCode = failed ? 1 : 0;
