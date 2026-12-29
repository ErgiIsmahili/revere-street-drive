/**
 * Just enough of Cloudflare to run the server in Node, for server/local.mjs, `npm run verify:rooms` and `npm run verify:accounts`. Where the
 * documentation of Durable Objects is strict, so is this: an object that hears nothing for ten seconds and has no
 * timer running is forgotten, sending to a closed connection throws, and whatever is not in the storage or attached
 * to a connection is gone.
 */
import { createRequire } from 'node:module';
import vm from 'node:vm';

/** An idle object is forgotten after this long (ms). */
const DOZE = 10_000;
const MOST_ATTACHED = 16_384;
const OPEN = 1;
const CLOSING = 2;
const CLOSED = 3;

/** Timers that do not keep the program running by themselves. */
const realTime = { now: () => Date.now(), setTimeout: (f, ms) => setTimeout(f, ms).unref(), clearTimeout: (id) => clearTimeout(id) };

/** The server's end of a connection. `visitor` is the other one. */
class RoomSocket {
  readyState = OPEN;
  host = null;
  #attached = 'null';

  constructor(visitor) {
    this.visitor = visitor;
  }

  send(text) {
    if (!this.host) throw new TypeError('This WebSocket was not accepted');
    if (this.readyState !== OPEN) throw new TypeError("Can't call WebSocket send() after close()");
    this.visitor.onmessage?.(String(text));
  }

  close(code, reason) {
    if (code !== undefined && (code < 1000 || code > 4999 || [1004, 1005, 1006, 1015].includes(code))) throw new Error('InvalidAccessError');
    if (reason !== undefined && code === undefined) throw new Error('InvalidAccessError');
    if (this.readyState === CLOSED) return;
    const answers = this.readyState === CLOSING;
    this.readyState = CLOSED;
    this.host.sockets.delete(this);
    if (answers) return;
    this.visitor.end(code ?? 1005);
    // The browser answers, and the object hears that it is over
    this.host.deliver((room) => room.webSocketClose(this, code ?? 1005, '', true));
  }

  serializeAttachment(value) {
    this.#attached = JSON.stringify(value);
    if (this.#attached.length > MOST_ATTACHED) throw new Error('The attachment is too large');
  }

  deserializeAttachment() {
    return JSON.parse(this.#attached);
  }
}

/** The visitor's end. Whoever stands in for the browser sets `onmessage` and `onclose`. */
class VisitorSocket {
  onmessage = null;
  onclose = null;
  server = new RoomSocket(this);
  over = false;

  /** Hands a message to the server. */
  send(text) {
    const { server } = this;
    if (this.over) return;
    server.host.cloud.used.messages++;
    server.host.deliver((room) => server.readyState === OPEN && room.webSocketMessage(server, text));
  }

  /** `code` 1006 is a connection that broke. */
  close(code = 1000) {
    const { server } = this;
    if (this.over) return;
    this.over = true;
    server.readyState = code === 1006 ? CLOSED : CLOSING;
    if (code === 1006) server.host.sockets.delete(server);
    server.host.deliver((room) => room.webSocketClose(server, code, '', code !== 1006));
  }

  /** The server hung up. */
  end(code) {
    if (this.over) return;
    this.over = true;
    this.onclose?.(code);
  }
}

/** One object of the class `Kind`, whether it is in memory or not. */
class Host {
  storage = new Map();
  sockets = new Set();
  timers = new Set();
  alarmAt = null;
  #alarm = null;
  #object = null;
  #ready = null;
  #queue = Promise.resolve();
  #heardAt = 0;
  #busySince = 0;
  /** How often it had to start from what it had written down. */
  woken = 0;

  constructor(cloud, name, Kind) {
    this.cloud = cloud;
    this.name = name;
    this.Kind = Kind;
  }

  get awake() {
    return this.#object !== null;
  }

  /** Everything reaches the object one at a time, and wakes it up if need be. */
  deliver(work) {
    const { cloud } = this;
    this.#queue = this.#queue.then(async () => {
      if (cloud.time.now() - this.#heardAt >= DOZE && !this.timers.size) this.#object = null;
      if (!this.#object) this.run(() => this.#start());
      await this.#ready;
      this.#heardAt = cloud.time.now();
      const result = this.run(() => work(this.#object));
      return result instanceof Object && 'then' in result ? await result.catch((e) => cloud.errors.push(e)) : result;
    });
    return this.#queue;
  }

  /** Whatever the code starts now belongs to this object. */
  run(work) {
    const before = this.cloud.current;
    this.cloud.current = this;
    try {
      return work();
    } catch (error) {
      this.cloud.errors.push(error);
    } finally {
      this.cloud.current = before;
    }
  }

  /** Cloudflare restarts the object, for a new version or because the machine failed: every connection is gone. */
  crash() {
    for (const id of this.timers) this.cloud.time.clearTimeout(id);
    this.timers.clear();
    this.#object = null;
    for (const socket of this.sockets) {
      socket.readyState = CLOSED;
      socket.visitor.end(1006);
    }
    this.sockets.clear();
  }

  /** The object may not doze while one of its timers runs, and that time counts. */
  startTimer(work, ms) {
    const { time, used } = this.cloud;
    if (!this.timers.size) this.#busySince = time.now();
    const id = time.setTimeout(() => {
      this.stopTimer(id);
      this.#heardAt = time.now();
      this.run(work);
    }, ms);
    this.timers.add(id);
    used.timers++;
    return id;
  }

  stopTimer(id) {
    if (this.timers.delete(id) && !this.timers.size) this.cloud.used.busy += (this.cloud.time.now() - this.#busySince) / 1000;
  }

  #start() {
    const { cloud } = this;
    this.woken++;
    this.#ready = null;
    const ctx = {
      storage: this.#storage(),
      blockConcurrencyWhile: (work) => {
        const done = this.run(work);
        this.#ready ??= done;
        return done;
      },
      acceptWebSocket: (socket) => {
        socket.host = this;
        this.sockets.add(socket);
      },
      getWebSockets: () => [...this.sockets],
    };
    this.#object = new this.Kind(ctx, cloud.env);
  }

  #storage() {
    const { cloud, storage } = this;
    const { time, used } = cloud;
    const setAlarm = (at) => {
      if (this.#alarm) time.clearTimeout(this.#alarm);
      this.alarmAt = at;
      this.#alarm = at === null ? null : time.setTimeout(() => this.#ring(), Math.max(0, at - time.now()));
    };
    return {
      get: async (key) => (used.rowsRead++, structuredClone(storage.get(key))),
      put: async (key, value) => {
        if (cloud.usedUp) throw new Error('Exceeded allowed rows written in Durable Objects free tier.');
        used.rowsWritten++;
        storage.set(key, structuredClone(value));
      },
      deleteAll: async () => {
        used.rowsWritten += storage.size;
        storage.clear();
        setAlarm(null);
      },
      getAlarm: async () => this.alarmAt,
      setAlarm: async (at) => {
        used.rowsWritten++;
        setAlarm(at);
      },
    };
  }

  #ring() {
    this.alarmAt = null;
    this.#alarm = null;
    this.cloud.used.requests++;
    this.deliver((room) => room.alarm());
  }
}

export class Cloudflare {
  /** Every room that was asked for, by its code, and every player, by what their name comes down to. */
  rooms = new Map();
  players = new Map();
  /** What the free plan would count. `busy` is the seconds an object was kept in memory by a timer. */
  used = { requests: 0, messages: 0, rowsRead: 0, rowsWritten: 0, timers: 0, busy: 0 };
  /** The day's free writes are over. */
  usedUp = false;
  /** Whatever the code threw. */
  errors = [];
  /** What the server gets when it asks another one, for example for the weather. Nothing, unless a test or local.mjs sets it. */
  outside = async () => {
    throw new TypeError('fetch failed');
  };
  current = null;

  /** `code` is server/cloudflare/worker.js. `time` can be a clock that runs faster than the real one. */
  constructor(code, time = realTime) {
    this.time = time;
    const { transformSync } = createRequire(import.meta.url)('esbuild'); // comes with vite
    class DurableObject {
      constructor(ctx, env) {
        Object.assign(this, { ctx, env });
      }
    }
    class Answer {
      constructor(body, { status = 200, headers = {}, webSocket = null } = {}) {
        if ((status === 101) !== Boolean(webSocket)) throw new RangeError('Status 101 goes with a WebSocket');
        Object.assign(this, { body, status, headers: new Headers(headers), webSocket });
      }
    }
    const pair = function () {
      const visitor = new VisitorSocket();
      return { 0: visitor, 1: visitor.server };
    };
    const module = { exports: {} };
    const context = vm.createContext({
      ...{ module, exports: module.exports, URL, console, Response: Answer, WebSocketPair: pair, crypto, TextEncoder, AbortSignal },
      fetch: (url, init) => this.outside(url, init),
      require: () => ({ DurableObject }),
      setTimeout: (work, ms) => this.current.startTimer(work, ms),
      clearTimeout: (id) => this.current.stopTimer(id),
      now: () => time.now(),
    });
    vm.runInContext('Date.now = now', context);
    vm.runInContext(transformSync(code, { format: 'cjs' }).code, context);
    this.worker = module.exports.default;
    const { Room, Player } = module.exports;
    // Whatever is called on one of these is called on the object
    const objects = (find) => ({
      idFromName: (name) => ({ name }),
      get: ({ name }) => new Proxy({}, { get: (_, method) => (...args) => this.#call(find(name), method, args) }),
    });
    const host = (hosts, name, Kind) => (hosts.has(name) || hosts.set(name, new Host(this, name, Kind)), hosts.get(name));
    this.room = (name) => host(this.rooms, name, Room);
    this.env = { ROOMS: objects(this.room), PLAYERS: objects((name) => host(this.players, name, Player)) };
  }

  /** Calls a method of an object. Whoever calls hears when it fails, as they would at Cloudflare. */
  async #call(host, method, args) {
    this.used.requests++;
    let failed = null;
    const result = await host.deliver((object) => Promise.resolve(object[method](...args)).catch((error) => ((failed = error), Promise.reject(error))));
    if (failed) throw failed;
    return result;
  }

  /** Somebody opens an address, or sends something there. Resolves to `status`, `headers` and `body`, and for a connection to `socket`. */
  async fetch(url, headers, sentBody) {
    const request = { url, headers: new Headers(headers), method: sentBody === undefined ? 'GET' : 'POST', text: async () => sentBody ?? '' };
    const { status, headers: sent, body, webSocket } = await this.worker.fetch(request, this.env);
    return { status, headers: sent, body, socket: webSocket };
  }
}
