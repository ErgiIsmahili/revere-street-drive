/**
 * Runs before the server goes out: gets the newest one from the game's own repository. That way "Retry build" in
 * Cloudflare is all it takes to bring the server up to date. If it cannot be had, the one in this folder goes out.
 */
import { writeFile } from 'node:fs/promises';

const NEWEST = 'https://raw.githubusercontent.com/ErgiIsmahili/revere-street-drive/main/server/cloudflare/worker.js';

const answer = await fetch(NEWEST).catch(() => null);
const server = answer?.ok ? await answer.text() : '';
// Only a whole one: it begins and ends the way build.mjs writes it
if (/^\/\/ Room server [0-9a-f]{12}\n/.test(server) && server.endsWith('// The end\n')) {
  await writeFile(new URL('worker.js', import.meta.url), server);
  console.log(`Using the newest server: ${server.slice(15, 27)}`);
} else console.log('Using the server in this folder');
