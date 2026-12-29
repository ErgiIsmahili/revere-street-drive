/**
 * The game's server on this computer, for tests and for trying things out:
 *
 *   node server/local.mjs [--port 8787]
 *
 * Then open the game with ?rooms=ws://127.0.0.1:8787. It runs the same code as the real server on Cloudflare
 * (worker.ts), and forgets everything when it stops.
 */
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { buildWorker } from './build.mjs';
import { Cloudflare } from './stand-in.mjs';

const { WebSocketServer } = createRequire(import.meta.url)('ws');
const headersOf = ({ headers }) => Object.entries(headers).filter(([, value]) => typeof value === 'string');

/** Starts the server and returns its port and a way to stop it. */
export async function startRooms(port = 0, outside = () => Promise.reject(new TypeError('fetch failed'))) {
  const cloud = new Cloudflare(buildWorker().code);
  cloud.outside = outside;
  const ask = (request, body) => cloud.fetch(`http://${request.headers.host}${request.url}`, headersOf(request), body);
  const http = createServer(async (request, response) => {
    let sent = request.method === 'POST' ? '' : undefined;
    if (sent !== undefined) for await (const part of request.setEncoding('utf8')) sent += part;
    const { status, headers, body } = await ask(request, sent);
    response.writeHead(status, Object.fromEntries(headers)).end(body);
  });
  const sockets = new WebSocketServer({ noServer: true });
  http.on('upgrade', async (request, line, head) => {
    const { status, socket } = await ask(request);
    if (!socket) return line.end(`HTTP/1.1 ${status} No\r\n\r\n`);
    sockets.handleUpgrade(request, line, head, (visitor) => {
      socket.onmessage = (text) => visitor.send(text);
      socket.onclose = (code) => visitor.close(code === 1005 || code === 1006 ? undefined : code);
      visitor.on('message', (data) => socket.send(String(data)));
      visitor.on('close', (code) => socket.close(code === 1005 ? 1000 : code));
      visitor.on('error', () => visitor.terminate());
    });
  });
  await new Promise((resolve) => http.listen(port, '127.0.0.1', resolve));
  return {
    port: http.address().port,
    cloud,
    stop: () => {
      for (const socket of sockets.clients) socket.terminate();
      http.close();
    },
  };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  // Only started by hand does it ask for the real weather
  const { port, cloud } = await startRooms(Number(process.argv[process.argv.indexOf('--port') + 1]) || 0, fetch);
  console.log(`rooms on ws://127.0.0.1:${port}`);
  setInterval(() => cloud.errors.splice(0).forEach((error) => console.error(error)), 1000);
}
