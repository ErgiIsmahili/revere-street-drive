import { roomServer } from '../net/server';
import { readWeather, type WeatherNow } from '../net/weather';

/** The server has a new answer about as often (ms). */
const EVERY = 15 * 60e3;
const PATIENCE = 8000;

/** Where to ask, or null. Somebody working on the game has only the weather of a server on the same computer (server/local.mjs). */
export function weatherServer(): string | null {
  const own = /^(localhost|127\.0\.0\.1)?$/.test(window.location.hostname);
  return own && !new URLSearchParams(window.location.search).has('rooms') ? null : roomServer();
}

/**
 * The weather in Revere right now, from the game's server (server/weather.ts). Asks when the game starts and then every quarter of
 * an hour while it is being looked at. Nothing waits for it, and without an answer nothing changes.
 */
export class RealWeather {
  /** The last answer, or null when there has been none yet. */
  public now: WeatherNow | null = null;
  private due = 0;
  private hear: (now: WeatherNow) => void = () => {};

  /** `server` is the address of the room server, or null to never ask. */
  constructor(private readonly server: string | null) {
    if (server) this.ask();
  }

  /** Calls back with every answer from now on. */
  public onAnswer(hear: (now: WeatherNow) => void): void {
    this.hear = hear;
    if (!this.server) return;
    setInterval(() => {
      if (!document.hidden && Date.now() >= this.due) this.ask();
    }, 20_000);
  }

  private ask(): void {
    this.due = Date.now() + EVERY;
    const quit = new AbortController();
    const enough = setTimeout(() => quit.abort(), PATIENCE);
    fetch(`${this.server!.replace(/^ws/, 'http')}/weather`, { signal: quit.signal })
      .then((answer) => (answer.ok ? answer.json() : null))
      .then((said: unknown) => {
        const now = readWeather(said);
        if (!now) return;
        this.now = now;
        this.hear(now);
      })
      .catch(() => {
        // Offline, or a server that does not know about the weather yet: it stays as it is
      })
      .finally(() => clearTimeout(enough));
  }
}
