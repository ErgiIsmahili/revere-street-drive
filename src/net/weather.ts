/**
 * The weather, for the game and for its server: what there is, and what the National Weather Service says about Logan airport,
 * put into a few words and numbers.
 */

export const WEATHERS = ['clear', 'cloudy', 'mist', 'rain', 'snow'] as const;
export type Weather = (typeof WEATHERS)[number];

export interface WeatherNow {
  kind: Weather;
  /** How hard it rains or snows, how much of the sky is covered, and how much snow lies on the ground, from 0 to 1. */
  amount: number;
  clouds: number;
  lying: number;
  /** In m/s. */
  wind: number;
  /** In °C, or null when nobody measured it. */
  temperature: number | null;
  /** When it was measured (ms since 1970). Only real weather has this. */
  at?: number;
}

/** Whether one answer about the real weather was measured later than another. Without a time nobody knows, so then it is. */
export const isLater = (now: WeatherNow, before: WeatherNow): boolean => now.at === undefined || before.at === undefined || now.at > before.at;

/** What it is like when somebody picks a kind of weather by hand. */
export const PICKED: Record<Weather, WeatherNow> = {
  clear: { kind: 'clear', amount: 0, clouds: 0.3, lying: 0, wind: 4, temperature: null },
  cloudy: { kind: 'cloudy', amount: 0, clouds: 1, lying: 0, wind: 5, temperature: null },
  mist: { kind: 'mist', amount: 0, clouds: 0.8, lying: 0, wind: 2, temperature: null },
  rain: { kind: 'rain', amount: 1, clouds: 1, lying: 0, wind: 7, temperature: null },
  snow: { kind: 'snow', amount: 0.7, clouds: 1, lying: 1, wind: 5, temperature: null },
};

type Loose = Record<string, unknown>;
const thing = (v: unknown): Loose => (v && typeof v === 'object' ? (v as Loose) : {});
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): string => (typeof v === 'string' ? v : '');
const number = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const clamp = (v: number, low = 0, high = 1): number => Math.max(low, Math.min(high, v));
const short = (v: number): number => Math.round(v * 100) / 100;

/** Weather in a message or an answer, or null when it is none. Numbers that make no sense are brought back into range. */
export function readWeather(from: unknown): WeatherNow | null {
  const w = thing(from);
  const kind = WEATHERS.find((k) => k === w.kind);
  if (!kind) return null;
  const share = (v: unknown): number => clamp(number(v) ?? 0);
  const temperature = number(w.temperature);
  const at = number(w.at);
  return {
    kind,
    amount: share(w.amount),
    clouds: share(w.clouds),
    lying: share(w.lying),
    wind: clamp(number(w.wind) ?? 0, 0, 40),
    temperature: temperature === null ? null : clamp(temperature, -40, 45),
    ...(at !== null && { at }),
  };
}

// ---------------------------------------------------------------- in the words of api.weather.gov

/** An observation older than this says nothing about now (ms). */
const OLDEST = 3 * 3600e3;
/** How much of the sky each kind of cloud layer covers. VV is a sky that cannot be seen. */
const COVER: Record<string, number> = { CLR: 0, SKC: 0, FEW: 0.2, SCT: 0.4, BKN: 0.75, OVC: 1, VV: 1 };
/** Clouds above 12,000 feet are thin and let the sun through. Only the hourly reports list them, so the sky would turn gray for a moment every hour (m). */
const HIGH = 3700;
const covers = (amount: string, base: number | null): number => (base !== null && base > HIGH ? Math.min(0.4, COVER[amount] ?? 0) : (COVER[amount] ?? 0));
const HARD: Record<string, number> = { light: 0.35, moderate: 0.65, heavy: 1 };
/** Fog that lets one see farther than this is not worth drawing (m). */
const FOGGY = 5000;

/** What falls or hangs in the air, in the short words of an airport: how hard, how, and what. "VC" is only somewhere near. */
const IN_SHORT = /^([-+]|VC)?(MI|BC|PR|DR|BL|SH|TS|FZ)*((?:DZ|RA|SN|SG|IC|PL|GR|GS|UP|BR|FG|FU|HZ|DU|SA)*)$/;
/** The same in the words of `presentWeather`. */
const LONG: [RegExp, string][] = [[/SN|SG|IC|PL/, 'snow'], [/DZ/, 'drizzle'], [/RA|GR|GS|UP/, 'rain'], [/BR|FG|FU|HZ|DU|SA/, 'fog']];

/** One measured value with its unit, in the unit the game wants. */
function measured(v: unknown): number | null {
  const { value, unitCode } = thing(v);
  const n = number(value);
  if (n === null) return null;
  const unit = text(unitCode);
  if (unit.endsWith('degF')) return (n - 32) / 1.8;
  return unit.endsWith('km_h-1') ? n / 3.6 : n;
}

interface Observation {
  at: number;
  temperature: number | null;
  wind: number | null;
  sight: number | null;
  clouds: number;
  snow: number;
  rain: number;
  fog: boolean;
  /** Whether it says anything about the sky. Some only have the temperature and the wind. */
  tells: boolean;
  /** Snow on the ground in inches, which the airport adds every six hours while there is some. */
  depth: number | null;
}

function readObservation(from: unknown): Observation | null {
  const p = thing(thing(from).properties);
  const at = Date.parse(text(p.timestamp));
  if (Number.isNaN(at)) return null;
  const words = text(p.textDescription).toLowerCase();
  const seen = { snow: 0, rain: 0, fog: false };
  const note = (what: string, hard: number): void => {
    if (/snow|ice_pellets|ice pellets/.test(what)) seen.snow = Math.max(seen.snow, hard);
    else if (/drizzle/.test(what)) seen.rain = Math.max(seen.rain, hard * 0.6);
    else if (/rain|thunder|hail|showers/.test(what)) seen.rain = Math.max(seen.rain, hard);
    else if (/fog|mist|haze|smoke|dust/.test(what)) seen.fog = true;
  };
  const present = list(p.presentWeather).map(thing).filter((w) => text(w.weather) && w.inVicinity !== true);
  for (const w of present) {
    // Snow that the wind picks up again is not falling
    if (/blowing|drifting/.test(text(w.modifier))) continue;
    note(text(w.weather).toLowerCase(), HARD[text(w.intensity)] ?? HARD.moderate);
  }
  // Many an hourly report has nothing but the airport's own message: "KBOS 251154Z 28010KT 5SM RA BR BKN009 OVC013 12/12 A2950 RMK ..."
  const short = text(p.rawMessage).split(' RMK')[0].split(' ').slice(2);
  let found = present.length > 0;
  if (!found) for (const word of short) {
    const [, hard, how, what] = IN_SHORT.exec(word) ?? [];
    if (hard === 'VC' || !(what || how === 'TS') || how === 'BL' || how === 'DR') continue;
    for (const [is, long] of LONG) if (is.test(what || 'RA')) note(long, hard === '-' ? HARD.light : hard === '+' ? HARD.heavy : HARD.moderate);
    found = true;
  }
  if (!found) for (const part of words.split(/ and |,|\//)) note(part, /light/.test(part) ? HARD.light : /heavy/.test(part) ? HARD.heavy : HARD.moderate);
  const layers = list(p.cloudLayers).map((l) => covers(text(thing(l).amount), measured(thing(l).base)));
  if (!layers.length) for (const word of short) {
    const [, amount, feet] = /^(CLR|SKC|FEW|SCT|BKN|OVC|VV)(\d{3})?/.exec(word) ?? [];
    if (amount) layers.push(covers(amount, feet ? Number(feet) * 30.48 : null));
  }
  const clouds = layers.length ? Math.max(...layers) : /partly|scattered/.test(words) ? 0.4 : /mostly cloudy|broken/.test(words) ? 0.75 : /cloudy|overcast/.test(words) ? 1 : 0;
  const deep = /\b4\/(\d{3})\b/.exec(text(p.rawMessage));
  return { at, ...seen, tells: found || layers.length > 0 || words !== '', clouds, temperature: measured(p.temperature), wind: measured(p.windSpeed), sight: measured(p.visibility), depth: deep ? Number(deep[1]) : null };
}

/** Those of a list that say something about the sky, the oldest first. */
const readAll = (observations: unknown, now: number): Observation[] =>
  list(thing(observations).features).map(readObservation).filter((o): o is Observation => o !== null && o.tells && o.at <= now + 600e3).sort((a, b) => a.at - b.at);

/**
 * How much snow lies, worked out from what fell and how warm it has been since, unless the airport measured it. Careful: rather
 * a little too little than white streets on a green day.
 */
export function snowLeft(observations: unknown, now: number): number {
  const known = readAll(observations, now);
  let lies = 0;
  known.forEach((o, i) => {
    const hours = Math.min(1.5, Math.max(0, ((known[i + 1]?.at ?? now) - o.at) / 3600e3));
    if (o.depth !== null) lies = clamp(o.depth / 4);
    const t = o.temperature;
    if (o.snow > 0 && (t === null || t < 1.5)) lies += o.snow * 0.45 * hours;
    if (t !== null && t > 1) lies -= (t - 1) * 0.02 * hours;
    if (o.rain > 0) lies -= 0.12 * o.rain * hours;
    lies = clamp(lies);
  });
  return lies < 0.05 ? 0 : lies;
}

/** Whether the ones before are worth asking for: it is cold enough for snow to lie, or nobody knows, or this one does not say what the sky is like. */
export function needsMore(latest: unknown): boolean {
  const o = readObservation(latest);
  return !o?.tells || (o.temperature ?? 0) < 7;
}

/** `stations/KBOS/observations/latest`, and the ones before it if there are any. Null when none of them says anything that can be used. */
export function readStation(latest: unknown, before: unknown, now: number): WeatherNow | null {
  const newest = readObservation(latest);
  const o = newest?.tells ? newest : readAll(before, now).at(-1);
  if (!o || now - o.at > OLDEST) return null;
  const cold = o.temperature !== null && o.temperature < 1;
  const snows = o.snow > 0 && (cold || o.snow >= o.rain);
  const kind: Weather = snows ? 'snow' : o.rain > 0 ? 'rain' : o.fog && (o.sight === null || o.sight < FOGGY) ? 'mist' : o.clouds >= 0.75 ? 'cloudy' : 'clear';
  return {
    kind,
    amount: short(snows ? o.snow : o.rain),
    clouds: short(kind === 'rain' || kind === 'snow' ? Math.max(0.75, o.clouds) : o.clouds),
    lying: short(snowLeft(before, now)),
    wind: Math.round(clamp(o.wind ?? 3, 0, 40)),
    temperature: o.temperature === null ? null : Math.round(o.temperature),
    at: o.at,
  };
}
