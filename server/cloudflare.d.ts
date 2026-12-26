/**
 * The few things of Cloudflare that the room server uses. Its own types cannot be installed where the game is
 * built. The documentation is at developers.cloudflare.com/durable-objects.
 */
declare module 'cloudflare:workers' {
  export abstract class DurableObject<Env = unknown> {
    protected readonly ctx: DurableObjectState;
    protected readonly env: Env;
    constructor(ctx: DurableObjectState, env: Env);
  }
}

interface DurableObjectState {
  readonly storage: DurableObjectStorage;
  /** Holds back everything else until `work` is done. */
  blockConcurrencyWhile<T>(work: () => Promise<T>): Promise<T>;
  /** From here on the object may be forgotten while the connection stays open. */
  acceptWebSocket(socket: RoomSocket): void;
  getWebSockets(): RoomSocket[];
}

interface DurableObjectStorage {
  get<T>(key: string): Promise<T | undefined>;
  /** Everything said afterward waits until the write is safe, unless `allowUnconfirmed` is set. */
  put(key: string, value: unknown, options?: { allowUnconfirmed?: boolean }): Promise<void>;
  /** Deletes the alarm too. */
  deleteAll(): Promise<void>;
  /** In milliseconds since 1970. */
  getAlarm(): Promise<number | null>;
  setAlarm(at: number, options?: { allowUnconfirmed?: boolean }): Promise<void>;
}

/** The server's end of a connection. */
interface RoomSocket extends WebSocket {
  /** Stays with the connection while the object is forgotten. */
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}

interface DurableObjectNamespace<T> {
  idFromName(name: string): DurableObjectId;
  /** Its public methods can be called from outside, if they return promises. */
  get(id: DurableObjectId): Pick<T, { [K in keyof T]: T[K] extends (...args: never[]) => Promise<unknown> ? K : never }[keyof T]>;
}
interface DurableObjectId {
  readonly name?: string;
}

declare class WebSocketPair {
  readonly 0: WebSocket;
  readonly 1: RoomSocket;
}

interface ResponseInit {
  /** Hands the visitor's end of a WebSocketPair to the visitor. With status 101. */
  webSocket?: WebSocket;
}
