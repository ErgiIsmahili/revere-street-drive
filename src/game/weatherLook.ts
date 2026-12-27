/** How each kind of weather looks, beyond the light of the hour in atmosphere.ts. */
import type { Weather } from '../net/weather';

/** The sky is closed: no sun, no blue, and the light comes from everywhere. */
export const isGray = (weather: Weather): boolean => weather === 'rain' || weather === 'cloudy' || weather === 'snow';

/** How much sooner things fade into the distance. Snow closes in the harder it falls. */
export function fogIn(weather: Weather, amount: number): number {
  if (weather === 'snow') return 1.7 + 2.2 * amount;
  return { clear: 1, cloudy: 1.15, mist: 2.35, rain: 1.88 }[weather];
}

/** How wet and wound up the painted clouds look, from 0 to 1. */
export const cloudsIn = (weather: Weather): number => ({ clear: 0, cloudy: 0.72, mist: 0.35, rain: 1, snow: 0.8 })[weather];

/** The air on a day when it snows is nearly white. `daylight` is 0 at dusk. */
export function snowAir(daylight: number): number {
  const by = (dusk: number, day: number): number => Math.round(dusk + (day - dusk) * daylight);
  return (by(0x6d, 0xb8) << 16) | (by(0x75, 0xbf) << 8) | by(0x82, 0xc7);
}
