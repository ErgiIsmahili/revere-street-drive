import { CLOSED, type FromRoom, type ToRoom } from './wire';

/** How long the room may take to answer before the connection counts as broken, in seconds. */
const PATIENCE = 5;
/** Less, when it is probably broken: another network, the phone was asleep, or a friend fell silent. */
const LITTLE_PATIENCE = 2;
/** With more than this waiting to go out, the connection is slower than what there is to say (bytes). */
const JAM = 3000;

/** Seconds on this device's own clock. */
export const here = (): number => performance.now() / 1000;

/**
 * One connection to a room. A phone that changes from Wi-Fi to cellular, or wakes up, often holds a dead
 * connection for minutes without noticing, so this asks the room now and then and goes by the answers.
 */
export class Line {
  private readonly socket: WebSocket;
  private heardAt = here();
  private askedAt = -Infinity;
  private patience = PATIENCE;

  constructor(url: string, ears: { opened(): void; heard(msg: FromRoom): void; closed(code: number): void }) {
    this.socket = new WebSocket(url);
    this.socket.onopen = () => ears.opened();
    this.socket.onclose = (e) => ears.closed(e.code);
    this.socket.onmessage = (e) => {
      this.heardAt = here();
      const msg = read(e.data);
      if (msg) ears.heard(msg);
    };
  }

  public get open(): boolean {
    return this.socket.readyState === WebSocket.OPEN;
  }

  public get jammed(): boolean {
    return this.socket.bufferedAmount > JAM;
  }

  /** The room has not answered for too long. */
  public get dead(): boolean {
    return this.askedAt > this.heardAt && here() - this.askedAt > this.patience;
  }

  /** How long ago the room was last asked. */
  public get sinceAsked(): number {
    return here() - this.askedAt;
  }

  public send(text: string): void {
    if (this.open) this.socket.send(text);
  }

  /** The room answers at once, which shows that the connection works, and what time it is there. */
  public ask(got: number, hurry = false): void {
    // Still waiting for an answer: asking again does not give it more time
    if (hurry || this.askedAt <= this.heardAt) this.askedAt = here();
    this.patience = hurry ? LITTLE_PATIENCE : PATIENCE;
    this.send(JSON.stringify({ t: 'k', at: here(), got } satisfies ToRoom));
  }

  public close(code: number = CLOSED.left): void {
    this.socket.close(code);
  }
}

function read(data: unknown): FromRoom | null {
  try {
    const msg = JSON.parse(String(data));
    return msg && typeof msg === 'object' ? msg : null;
  } catch {
    return null;
  }
}
