import type { PlayerId } from './protocol';
import type { RoomPartMaker } from './referee';
import { WEATHERS, isLater, readWeather, type Weather, type WeatherNow } from './weather';

/** What the sky can be, as in GameContext.sky. */
export const TIMES = ['day', 'golden', 'night'] as const;

export interface RoomSky {
  time: (typeof TIMES)[number];
  /** The hour on the clock, 0 to 24, or null for the usual look of that time of day. */
  hour: number | null;
  weather: Weather;
  /** All about it while the sky follows the real weather in Revere, or null when somebody picked it. */
  real: WeatherNow | null;
}

/** What a game from before there were clouds and snow shows instead. */
const BEFORE: Record<Weather, 'clear' | 'mist' | 'rain'> = { clear: 'clear', cloudy: 'clear', mist: 'mist', rain: 'rain', snow: 'mist' };

/** The sky as it goes into a message. Older games read `weather`, and newer ones `kind`. */
export const tellSky = ({ time, hour, weather, real }: RoomSky): Record<string, unknown> => ({ time, hour, weather: BEFORE[weather], kind: weather, real });

/** The sky in a message or a save, or null when it is not one. */
export function readSky(from: unknown): RoomSky | null {
  const { time, hour, weather: old, kind, real } = (from ?? {}) as Partial<RoomSky> & { kind?: unknown };
  const weather = WEATHERS.find((w) => w === kind) ?? WEATHERS.find((w) => w === old);
  if (!TIMES.includes(time!) || !weather) return null;
  const now = readWeather(real);
  return { time: time!, hour: typeof hour === 'number' && hour >= 0 && hour < 24 ? hour : null, weather, real: now?.kind === weather ? now : null };
}

/**
 * Keeps the time of day and the weather the same for everyone. Whoever comes says what they have ('hello'): the
 * first one in the room sets it, and the others get what is there. After that, 'pick' changes it for all. While the sky
 * follows the real weather, whoever hears about a change first tells the others ('real'). Several copies of the server can hold
 * answers of different age, so only a later one counts.
 */
export const skyKeeper: RoomPartMaker = (room) => {
  let sky: RoomSky | null = null;
  return {
    part: 'sky',
    hear: (from: PlayerId, msg) => {
      const wanted = readSky(msg);
      if (!wanted) return;
      if (msg.type === 'real') {
        if (!sky?.real || !wanted.real || !isLater(wanted.real, sky.real) || JSON.stringify(sky.real) === JSON.stringify(wanted.real)) return;
        sky = { ...sky, weather: wanted.weather, real: wanted.real };
        room.sendAll({ part: 'sky', type: 'real', ...tellSky(sky) }, from);
      } else if (sky && msg.type === 'hello') room.send(from, { part: 'sky', type: 'now', ...tellSky(sky) });
      else {
        sky = wanted;
        if (msg.type === 'pick') room.sendAll({ part: 'sky', type: 'pick', by: from, ...tellSky(sky) }, from);
      }
    },
    save: () => sky,
    restore: (saved) => {
      sky = readSky(saved);
    },
  };
};
