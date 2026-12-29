import type { Weather, WeatherNow } from '../net/weather';
import type { TimeOfDay } from './cityBuilder';
import type { Season } from './season';

/** "41°", from °C. */
export const degrees = (celsius: number): string => `${Math.round(celsius * 1.8 + 32)}°`;

/** The weather in a few words, as on a sign: "Light snow". */
export function weatherWords({ kind, amount, clouds }: WeatherNow): string {
  const hard = kind === 'rain' || kind === 'snow' ? (amount < 0.5 ? 'light ' : amount > 0.85 ? 'heavy ' : '') : '';
  const what = kind === 'clear' && clouds >= 0.2 ? 'a few clouds' : `${hard}${kind}`;
  return what[0].toUpperCase() + what.slice(1);
}

/** What a thermometer in Revere shows on most days, at night and by day (°C). */
const USUAL: Record<Season, readonly [night: number, day: number]> = { winter: [-2, 5], spring: [8, 17], summer: [18, 26], fall: [8, 16] };

/** About how warm it is under a sky that somebody picked, in °C. Snow is always cold enough to stay. */
export function usualTemperature(kind: Weather, season: Season, time: TimeOfDay): number {
  const [night, day] = USUAL[season];
  const dry = time === 'day' ? day : time === 'night' ? night : (day + night) / 2;
  if (kind === 'snow') return Math.min(dry, time === 'night' ? -4 : -2);
  if (kind === 'clear') return dry;
  // Clouds keep the sun off by day and the warmth in at night
  const cloudy = dry + (time === 'day' ? -2 : time === 'night' ? 2 : 0);
  return kind === 'rain' ? Math.max(2, cloudy) : cloudy;
}
