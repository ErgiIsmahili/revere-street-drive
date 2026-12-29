import { DurableObject } from 'cloudflare:workers';
import { Hub, type Crowd, type HubEar, type SavedRoom } from '../src/net/hub';
import { ROOM_PARTS } from '../src/net/parts';
import { CITIES, CODE_LENGTH, CODE_LETTERS, MAX_PLAYERS, cityCode, isCity } from '../src/net/protocol';
import { CLOSED } from '../src/net/wire';
import { answerGame } from './answers';
import { frontPage } from './frontPage';
import { Player, type Players } from './player';
import { welcome } from './visits';
import { weatherNow } from './weather';

export { Player };

/**
 * The game's server on Cloudflare's free plan. The game itself is only files, which Cloudflare hands out without asking
 * here (wrangler.jsonc). Players who keep their game here are in player.ts. Each room is an object of its own that runs the
 * same room as everywhere else (src/net/hub.ts).
 *
 * The plan counts messages, and the time an object has to stay in memory. While nothing but messages wakes it, an
 * object only counts for the moment it takes to pass each one on, and is forgotten after ten seconds of
 * silence while its connections stay open. So there is no timer here unless something is really going on, and what
 * the room has to remember is written down soon after it changes.
 */

interface Env extends Players {
  ROOMS: DurableObjectNamespace<Room>;
}

/**
 * Only the game's own page may use this server, which has the same address. So may the page at GitHub, where the game was
 * before, and local dev/CI servers (localhost / 127.0.0.1, used by npm run dev and scripts/try-server.py).
 */
const PAGES = [/^https:\/\/ergiismahili\.github\.io$/, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/];
const ROOM = new RegExp(`^/room/([${CODE_LETTERS}]{${CODE_LENGTH}})$`);
const SAFE_HEADERS = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' } as const;

const allowedPage = (page: string, origin: string): boolean => page === origin || PAGES.some((known) => known.test(page));

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname, host, origin } = new URL(request.url);
    if (pathname === '/server') return frontPage(host);
    if (pathname === '/weather') return tellWeather(request, origin);
    if (pathname === '/city') return tellCity(request, origin, env);
    const code = ROOM.exec(pathname)?.[1];
    if (!code && pathname !== '/player') return new Response('There is nothing here.', { status: 404, headers: SAFE_HEADERS });
    if (code && request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Only for the game.', { status: 426, headers: SAFE_HEADERS });
    const page = request.headers.get('Origin') ?? '';
    if (!allowedPage(page, origin)) return new Response('Only for the game.', { status: 403, headers: SAFE_HEADERS });
    const address = request.headers.get('CF-Connecting-IP') ?? '';
    if (!code) return answerGame(request, page, address, env);
    if (!welcome(address, makes(request) ? 'newRoom' : 'room', now())) return new Response('Too often. Wait a few minutes.', { status: 429, headers: SAFE_HEADERS });
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
  },
};

/** The real weather. The page itself asks without saying where from, and may keep the answer until the next one is due. */
async function tellWeather(request: Request, origin: string): Promise<Response> {
  const page = request.headers.get('Origin') ?? origin;
  if (!allowedPage(page, origin)) return new Response('Only for the game.', { status: 403, headers: SAFE_HEADERS });
  if (!welcome(request.headers.get('CF-Connecting-IP') ?? '', 'ask', now())) return new Response('Too often. Wait a few minutes.', { status: 429, headers: SAFE_HEADERS });
  const { weather, left } = await weatherNow(now());
  return new Response(JSON.stringify(weather), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': `public, max-age=${Math.round(left)}`,
      'Access-Control-Allow-Origin': page,
      Vary: 'Origin',
      ...SAFE_HEADERS,
    },
  });
}

/** A room of the open city that is full is not asked again for this long (s). */
const FULL_FOR = 15;
/** After so many empty ones in a row there is nobody further on either. */
const QUIET = 3;
/** The full ones, and until when. Only this copy of the server knows, which is good enough. */
const full = new Map<number, number>();

/** Where to go in the open city: where somebody is playing already, or else the first room that is empty. */
async function tellCity(request: Request, origin: string, env: Env): Promise<Response> {
  const page = request.headers.get('Origin') ?? origin;
  if (!allowedPage(page, origin)) return new Response('Only for the game.', { status: 403, headers: SAFE_HEADERS });
  if (!welcome(request.headers.get('CF-Connecting-IP') ?? '', 'room', now())) return new Response('Too often. Wait a few minutes.', { status: 429, headers: SAFE_HEADERS });
  const say = (code: string | null, status: number): Response =>
    new Response(JSON.stringify({ code }), {
      status,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': page,
        Vary: 'Origin',
        ...SAFE_HEADERS,
      },
    });
  try {
    const code = await findCity(env);
    return say(code, code ? 200 : 503);
  } catch {
    // The day's free use is over, or a room broke down
    return say(null, 503);
  }
}

async function findCity(env: Env): Promise<string | null> {
  let empty: string | null = null;
  let quiet = 0;
  for (let n = 0; n < CITIES && quiet < QUIET; n++) {
    if (now() < (full.get(n) ?? 0)) continue;
    const code = cityCode(n);
    const { playing, free } = await env.ROOMS.get(env.ROOMS.idFromName(code)).crowd();
    if (!free) full.set(n, now() + FULL_FOR);
    else if (playing > 0) return code;
    else {
      empty ??= code;
      quiet++;
    }
  }
  return empty;
}

const now = (): number => Date.now() / 1000;
/** Whether they want to open a new room, which is counted. */
const makes = (request: Request): boolean => new URL(request.url).search === '?make';
/** While things keep changing, they are written down this often (s). A crash loses no more than that. */
const WRITE_EVERY = 3;
/** Nothing is ever due sooner than this, so that a mistake cannot use up the day's free requests (s). */
const SOONEST = 5;
/** Connections that have not said who they are yet. */
const MOST_STRANGERS = MAX_PLAYERS;

export class Room extends DurableObject<Env> {
  private hub = new Hub(now, ROOM_PARTS);
  private readonly ears = new Map<RoomSocket, HubEar>();
  /** What the storage holds, when it was put there, and when the alarm goes off (ms, null for never). */
  private written = '';
  private writtenAt = 0;
  private alarmAt: number | null = null;
  private tickedAt = 0;
  private beat: ReturnType<typeof setTimeout> | null = null;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(() => this.remember());
  }

  /** A visitor. The Worker above has checked where they come from. */
  public async fetch(request: Request): Promise<Response> {
    const strangers = [...this.ears].filter(([, ear]) => ear.id() === null);
    if (strangers.length >= MOST_STRANGERS) {
      this.ears.delete(strangers[0][0]);
      hangUp(strangers[0][0], CLOSED.tooMuch);
    }
    const { 0: theirs, 1: ours } = new WebSocketPair();
    this.ctx.acceptWebSocket(ours);
    this.listen(ours, null, makes(request), isCity(ROOM.exec(new URL(request.url).pathname)?.[1] ?? null));
    return new Response(null, { status: 101, webSocket: theirs });
  }

  /** For the open city: whether somebody else could play here. */
  public async crowd(): Promise<Crowd> {
    this.after();
    return this.hub.crowd;
  }

  public webSocketMessage(socket: RoomSocket, message: string | ArrayBuffer): void {
    const ear = this.ears.get(socket);
    if (!ear) return hangUp(socket, CLOSED.silent);
    const stranger = ear.id() === null;
    ear.hear(typeof message === 'string' ? message : '');
    if (stranger && ear.id() !== null) socket.serializeAttachment(ear.id());
    this.after();
  }

  public webSocketClose(socket: RoomSocket, code: number): void {
    this.ears.get(socket)?.closed(code);
    this.ears.delete(socket);
    hangUp(socket);
    this.after();
  }

  public webSocketError(socket: RoomSocket): void {
    this.webSocketClose(socket, 1006);
  }

  /** Something is due although nobody says anything. */
  public async alarm(): Promise<void> {
    this.alarmAt = null;
    this.tick();
    if (this.hub.over) {
      this.hub = new Hub(now, ROOM_PARTS);
      this.written = '';
      for (const socket of [...this.ears.keys()]) this.listen(socket, null, false);
      return this.ctx.storage.deleteAll();
    }
    this.write();
    this.plan();
  }

  /** The object may have been forgotten in the middle of a game: who was in the room, and who is still connected. */
  private async remember(): Promise<void> {
    try {
      this.written = (await this.ctx.storage.get<string>('room')) ?? '';
      this.alarmAt = await this.ctx.storage.getAlarm();
      if (this.written) this.hub = new Hub(now, ROOM_PARTS, JSON.parse(this.written) as SavedRoom);
    } catch {
      // Written by another version of the server. The game opens the room again under the same code
      this.written = '';
    }
    for (const socket of this.ctx.getWebSockets()) this.listen(socket, socket.deserializeAttachment() as string | null, false);
    this.tick();
  }

  private listen(socket: RoomSocket, whose: string | null, mayOpen: boolean, city = false): void {
    const line = {
      send: (text: string) => {
        try {
          socket.send(text);
        } catch {
          // Closed a moment ago, which the room hears about next
        }
      },
      close: (code: number) => hangUp(socket, code),
    };
    this.ears.set(socket, this.hub.connect(line, whose, mayOpen, city));
  }

  /** Whatever was said may have to be written down, or start something that needs the clock. */
  private after(): void {
    if (now() - this.tickedAt >= 1) this.tick();
    if (!this.beat && (this.hub.unsaved || this.hub.busy)) this.beat = setTimeout(() => this.next(), 1000);
  }

  private next(): void {
    this.beat = null;
    this.tick();
    if (now() - this.writtenAt >= WRITE_EVERY) this.write();
    this.plan();
    this.after();
  }

  private tick(): void {
    this.tickedAt = now();
    this.hub.tick();
  }

  private write(): void {
    if (!this.hub.unsaved) return;
    const text = JSON.stringify(this.hub.save());
    this.hub.unsaved = false;
    this.writtenAt = now();
    if (text === this.written) return;
    this.written = text;
    void quietly(() => this.ctx.storage.put('room', text, { allowUnconfirmed: true }));
  }

  /** Sets the alarm for whatever is due next. One that goes off too early does no harm. */
  private plan(): void {
    const { due } = this.hub;
    if (due === null) return;
    const at = Math.max(due, now() + SOONEST) * 1000;
    // One that is long overdue went missing
    if (this.alarmAt !== null && this.alarmAt <= at && this.alarmAt > Date.now() - 60_000) return;
    this.alarmAt = at;
    void quietly(() => this.ctx.storage.setAlarm(at, { allowUnconfirmed: true }));
  }
}

/** Nobody has to wait for a write, and when the day's free ones are used up, play goes on without. */
async function quietly(write: () => Promise<void>): Promise<void> {
  try {
    await write();
  } catch {
    // Only matters if the object is forgotten before the next write
  }
}

function hangUp(socket: RoomSocket, code: number = CLOSED.left): void {
  try {
    socket.close(code);
  } catch {
    // Gone already
  }
}
