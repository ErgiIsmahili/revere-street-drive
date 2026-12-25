/**
 * A room server on this computer, for tests and for trying things out:
 *
 *   node server/local.mjs [--port 8787]
 *
 * Then open the game with ?rooms=ws://127.0.0.1:8787. It runs the same room code as the real server on
 * Cloudflare (src/net/hub.ts), and forgets everything when it stops.
 */
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const { WebSocketServer } = require('ws');
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

async function load() {
  const { buildSync } = require('esbuild'); // comes with vite
  const tmp = mkdtempSync(join(tmpdir(), 'revere-rooms-'));
  const out = join(tmp, 'hub.mjs');
  buildSync({
    stdin: { contents: `export * from './src/net/hub'; export * from './src/net/parts';`, resolveDir: root, loader: 'ts' },
    bundle: true,
    format: 'esm',
    platform: 'node',
    outfile: out,
    logLevel: 'error',
  });
  const code = await import(pathToFileURL(out).href);
  rmSync(tmp, { recursive: true, force: true });
  return code;
}

/** Starts the server and returns its port and a way to stop it. */
export async function startRooms(port = 0) {
  const { Hub, ROOM_PARTS } = await load();
  const rooms = new Map();
  const now = () => Date.now() / 1000;
  const http = createServer((_, res) => res.writeHead(404).end());
  const sockets = new WebSocketServer({ server: http, maxPayload: 16_384 });
  sockets.on('connection', (socket, request) => {
    const code = /^\/room\/([A-Z]{5})$/.exec(request.url ?? '')?.[1];
    if (!code) return socket.close(4000, 'no such page');
    if (!rooms.has(code)) rooms.set(code, new Hub(now, ROOM_PARTS));
    const ear = rooms.get(code).connect({ send: (text) => socket.send(text), close: (why, text) => socket.close(why, text) });
    socket.on('message', (data) => ear.hear(String(data)));
    socket.on('close', () => ear.closed());
    socket.on('error', () => socket.terminate());
  });
  const clock = setInterval(() => {
    for (const [code, room] of rooms) {
      room.tick();
      if (!room.size) rooms.delete(code);
    }
  }, 1000);
  await new Promise((resolve) => http.listen(port, '127.0.0.1', resolve));
  return {
    port: http.address().port,
    rooms,
    stop: () => {
      clearInterval(clock);
      for (const socket of sockets.clients) socket.terminate();
      http.close();
    },
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { port } = await startRooms(Number(process.argv[process.argv.indexOf('--port') + 1]) || 0);
  console.log(`rooms on ws://127.0.0.1:${port}`);
}
