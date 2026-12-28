import { needsMore, readStation, type WeatherNow } from '../src/net/weather';

/**
 * What the weather in Revere is right now, from the National Weather Service, which measures it at Logan airport. It is asked
 * here and not by every player, at most every quarter of an hour, and passed on as a few words and numbers. Nothing about
 * players goes there.
 */

const STATION = 'https://api.weather.gov/stations/KBOS/observations';
/** An answer is good for this long, may still be used for this long when no new one comes, and a failure is not repeated sooner (s). */
const FRESH = 900;
const USABLE = 7200;
const PAUSE = 120;
/** Nobody waits longer than this (ms). */
const PATIENCE = 6000;

/** Kept in memory. Cloudflare may run a few copies of the server, and then each of them asks for itself. */
let known: { weather: WeatherNow; at: number } | null = null;
let failedAt = -Infinity;

async function ask(path: string): Promise<unknown> {
  const answer = await fetch(STATION + path, {
    headers: { 'User-Agent': 'browser-game-weather/1.0', Accept: 'application/geo+json' },
    signal: AbortSignal.timeout(PATIENCE),
  });
  if (!answer.ok) throw new Error(`The weather service says ${answer.status}`);
  return answer.json();
}

async function look(now: number): Promise<WeatherNow | null> {
  const latest = await ask('/latest');
  // The airport measures the snow every six hours, and this many reach back further even with one every five minutes. Without
  // them there is just no snow on the ground
  const before = needsMore(latest) ? await ask('?limit=100').catch(() => null) : null;
  return readStation(latest, before, now * 1000);
}

/** The weather for the game, or null when there is no telling. `now` is in seconds. */
export async function weatherNow(now: number): Promise<{ weather: WeatherNow | null; left: number }> {
  if (!(known && now - known.at < FRESH) && now - failedAt >= PAUSE) {
    try {
      const weather = await look(now);
      if (weather) known = { weather, at: now };
      failedAt = weather ? -Infinity : now;
    } catch {
      failedAt = now;
    }
  }
  const age = known ? now - known.at : Infinity;
  return age < USABLE ? { weather: known!.weather, left: Math.max(60, FRESH - age) } : { weather: null, left: 60 };
}
