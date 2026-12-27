import { WEATHERS, type Weather, type WeatherNow } from '../net/weather';
import { readChoice, saveChoice } from './savedChoice';
import { onSeason, pickSeason, pickedSeason, seasonOn, SEASONS, type Season } from './season';

/** Buttons of which one is lit. `now` is read again whenever the function it returns is called. */
function choice(id: string, name: string, now: () => string, pick: (value: string) => void): () => void {
  const buttons = [...document.querySelectorAll<HTMLElement>(`#${id} .chip-btn`)];
  const show = (): void => buttons.forEach((b) => b.classList.toggle('active', b.dataset[name] === now()));
  for (const b of buttons) b.addEventListener('click', () => {
    pick(b.dataset[name]!);
    show();
  });
  show();
  return show;
}

const SEASON_TOAST: Record<Season, string> = {
  spring: '🌱 Spring in Revere',
  summer: '☀️ Summer in Revere',
  fall: '🍂 Fall in Revere',
  winter: '❄️ Winter in Revere',
};

/** The season under Sky in the settings. It changes at once, and only for this player. */
export function mountSeasonChoice(toast: (text: string, seconds?: number) => void): void {
  const show = choice('season-picker', 'season', () => pickedSeason() ?? 'auto', (value) => {
    const to = SEASONS.find((s) => s === value) ?? null;
    pickSeason(to);
    toast(SEASON_TOAST[to ?? seasonOn()], 2);
  });
  onSeason(show);
}

/** 'auto' is the real weather in Revere. */
export type WeatherChoice = 'auto' | Weather;

const WEATHER_KEY = 'revere_weather';
/** What the player picked last time, on this device. */
export const savedWeather = (): WeatherChoice => WEATHERS.find((w) => w === readChoice(WEATHER_KEY)) ?? 'auto';

const WEATHER_TOAST: Record<Weather, string> = {
  clear: '☀️ Clear Revere skies!',
  cloudy: '☁️ Clouds over Revere',
  mist: '🌫️ Atlantic Coastal Mist rolled in!',
  rain: '🌧️ Coastal Rain — Mirror-wet Revere roads & rain audio!',
  snow: '❄️ Snow over Revere. The plows are out',
};

/** The weather in a few words, as on a sign: "light snow, 28°F". */
export function weatherWords({ kind, amount, clouds, lying, temperature }: WeatherNow): string {
  const hard = kind === 'rain' || kind === 'snow' ? (amount < 0.5 ? 'light ' : amount > 0.85 ? 'heavy ' : '') : '';
  const what = kind === 'clear' && clouds >= 0.2 ? 'a few clouds' : `${hard}${kind}`;
  return [what, lying > 0.15 ? 'snow on the ground' : '', temperature === null ? '' : `${Math.round(temperature * 1.8 + 32)}°F`].filter(Boolean).join(', ');
}

/** The weather under Sky in the settings. Call what it returns when the weather changed some other way. */
export function mountWeatherChoice(
  sky: () => { now: WeatherNow; real: boolean; known: boolean },
  pick: (to: WeatherChoice) => void,
  toast: (text: string, seconds?: number) => void,
  forgets: boolean
): () => void {
  const note = document.getElementById('weather-note')!;
  const light = choice('weather-picker', 'weather', () => (sky().real ? 'auto' : sky().now.kind), (value) => {
    const to = value === 'auto' ? 'auto' : WEATHERS.find((w) => w === value)!;
    if (!forgets) saveChoice(WEATHER_KEY, to);
    pick(to);
    toast(to !== 'auto' ? WEATHER_TOAST[to] : sky().known ? `In Revere right now: ${weatherWords(sky().now)}` : 'The real weather in Revere, as soon as it can be reached', 2.2);
  });
  const show = (): void => {
    light();
    const { now, real, known } = sky();
    note.textContent = real && known ? `In Revere right now: ${weatherWords(now)}.` : 'Auto is the real weather in Revere.';
  };
  show();
  return show;
}
