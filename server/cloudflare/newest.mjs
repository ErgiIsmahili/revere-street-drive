/**
 * Runs before the server goes out: gets the newest one from the game's own repository. That way "Retry build" in
 * Cloudflare is all it takes to bring the server up to date. If it cannot be had, the one in this folder goes out.
 */
import { readFile, writeFile } from 'node:fs/promises';

const NEWEST = 'https://raw.githubusercontent.com/ErgiIsmahili/revere-street-drive/main/server/cloudflare/';
const here = (file) => new URL(file, import.meta.url);
const get = async (file) => {
  const answer = await fetch(NEWEST + file).catch(() => null);
  return answer?.ok ? answer.text() : '';
};

const [server, settings] = await Promise.all(['worker.js', 'wrangler.jsonc'].map(get));
try {
  // Only a whole one: it begins and ends the way build.mjs writes it. The settings say what it needs, so they go together
  if (!/^\/\/ Room server [0-9a-f]{12}\n/.test(server) || !server.endsWith('// The end\n')) throw new Error('no server');
  const now = JSON.parse(await readFile(here('wrangler.jsonc'), 'utf8'));
  // It may have been given another name when it was set up, and its address and its players hang on that
  const next = { ...JSON.parse(settings), name: now.name };
  await writeFile(here('worker.js'), server);
  await writeFile(here('wrangler.jsonc'), `${JSON.stringify(next, null, 2)}\n`);
  console.log(`Using the newest server: ${server.slice(15, 27)}`);
} catch (error) {
  console.log(`Using the server in this folder (${error.message})`);
}
