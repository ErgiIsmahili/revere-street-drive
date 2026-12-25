import type { PlayerId } from './protocol';
import type { RoomPartMaker } from './referee';

/** What the sky can be, as in GameContext.sky. */
export const TIMES = ['day', 'golden', 'night'] as const;
export const WEATHERS = ['clear', 'mist', 'rain'] as const;

export interface RoomSky {
  time: (typeof TIMES)[number];
  /** The hour on the clock, 0 to 24, or null for the usual look of that time of day. */
  hour: number | null;
  weather: (typeof WEATHERS)[number];
}

/** The sky in a message or a save, or null when it is not one. */
export function readSky(from: unknown): RoomSky | null {
  const { time, hour, weather } = (from ?? {}) as Partial<RoomSky>;
  if (!TIMES.includes(time!) || !WEATHERS.includes(weather!)) return null;
  return { time: time!, hour: typeof hour === 'number' && hour >= 0 && hour < 24 ? hour : null, weather: weather! };
}

/**
 * Keeps the time of day and the weather the same for everyone. Whoever comes says what they have ('hello'): the
 * first one in the room sets it, and the others get what is there. After that, 'pick' changes it for all.
 */
export const skyKeeper: RoomPartMaker = (room) => {
  let sky: RoomSky | null = null;
  return {
    part: 'sky',
    hear: (from: PlayerId, msg) => {
      const wanted = readSky(msg);
      if (!wanted) return;
      if (sky && msg.type === 'hello') room.send(from, { part: 'sky', type: 'now', ...sky });
      else {
        sky = wanted;
        if (msg.type === 'pick') room.sendAll({ part: 'sky', type: 'pick', by: from, ...sky }, from);
      }
    },
    save: () => sky,
    restore: (saved) => {
      sky = readSky(saved);
    },
  };
};
