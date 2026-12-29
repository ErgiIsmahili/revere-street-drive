import type { Weather } from '../net/weather';
import type { TimeOfDay } from './cityBuilder';
import type { Season } from './season';

/** Drawn with icon() from dom.ts, in the color of the words next to them. */
export const SKY_ICONS: Record<TimeOfDay, string> = {
  day: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  golden: 'M2.5 18.5h19M7 18.5a5 5 0 0 1 10 0M12 6v3.5M4.6 11l1.7 1.7M19.4 11l-1.7 1.7',
  night: 'M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z',
};
const SPEAKER = 'M4 9.5v5h3.5l4.5 4v-13l-4.5 4z';
export const SOUND_ON = `${SPEAKER}M15.5 9a4.2 4.2 0 0 1 0 6M18.3 6.5a8 8 0 0 1 0 11`;
export const SOUND_OFF = `${SPEAKER}M16 9.5l5 5M21 9.5l-5 5`;

const CLOUD = 'M7.2 14.5a3.9 3.9 0 0 1-.3-7.8 5.6 5.6 0 0 1 10.7-.9 4.4 4.4 0 0 1-.4 8.7z';
/** For the Weather app. `sunny` is the app itself: the sun behind a cloud. */
export const WEATHER_ICONS: Record<Weather | 'sunny', string> = {
  sunny: 'M9.5 19.5a3.6 3.6 0 0 1-.3-7.2 5 5 0 0 1 9.5-.7 4 4 0 0 1-.3 7.9zM5.7 12.3a4.3 4.3 0 0 1 6.7-5.2M9 2.2v1.6M2.3 9h1.6M4.2 4.2l1.2 1.2M13.9 4.2l-1.2 1.2',
  clear: SKY_ICONS.day,
  cloudy: 'M8.2 19a4.1 4.1 0 0 1-.4-8.2 5.9 5.9 0 0 1 11.2-.8 4.6 4.6 0 0 1-.4 9zM3.3 11.5A3.4 3.4 0 0 1 5.2 6a4.8 4.8 0 0 1 7.3-2',
  mist: 'M3 8h11M17.5 8H21M3 12h3.5M10 12h11M3 16h9M15.5 16H21M6 20h11M7 4h10',
  rain: `${CLOUD}M8 17.5l-1.3 3M12.5 17.5l-1.3 3M17 17.5l-1.3 3`,
  snow: `${CLOUD}M7.5 18h.01M12 18h.01M16.5 18h.01M9.7 21h.01M14.3 21h.01`,
};
export const SEASON_ICONS: Record<Season | 'auto', string> = {
  auto: 'M5.5 5.5h13A1.5 1.5 0 0 1 20 7v11.5a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5V7a1.5 1.5 0 0 1 1.5-1.5zM4 10.2h16M8.5 3.5v3.5M15.5 3.5v3.5',
  spring: 'M12 21v-9.5M12 13c0-4.5 2.8-7.3 8-7.3 0 4.5-2.8 7.3-8 7.3zM12 16c0-3.5-2.4-5.8-7-5.8 0 3.5 2.4 5.8 7 5.8z',
  summer: 'M4 12.6a8.4 8.4 0 0 1 15.4-6.6zM11.7 9.3l4.6 10.7M3 20.5h18',
  fall: 'M4.5 20C4 11 8.5 4.5 19.5 4.5 19.5 15.5 13 20 4.5 20zM4.5 20L14 10.5M9.5 15V10.8M9.5 15H13.7',
  winter: 'M12 2.8v18.4M4 7.4l16 9.2M20 7.4L4 16.6M9.6 4.3L12 6.7l2.4-2.4M9.6 19.7L12 17.3l2.4 2.4M4 11l3.3-.9L6.4 6.8M20 13l-3.3.9.9 3.3M20 11l-3.3-.9.9-3.3M4 13l3.3.9-.9 3.3',
};
