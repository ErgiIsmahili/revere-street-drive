import { PICKED, WEATHERS, isLater, type Weather, type WeatherNow } from '../net/weather';
import { skyAt } from './atmosphere';
import type { TimeOfDay } from './cityBuilder';
import { readChoice, saveChoice } from './savedChoice';
import { pickSeason, pickedSeason, type Season } from './season';
import { hourInRevere, lookNow, sunTimes } from './sunOverRevere';

const WEATHER_KEY = 'revere_weather';
/** public/loading/film.js reads it too, so that the film ends at the same time of day. */
const TIME_KEY = 'revere_time';
/** A time of day lasts for as long as it feels like the same day. After that the game follows the real sun again. */
const KEEP_MS = 12 * 36e5;
const LOOKS: TimeOfDay[] = ['golden', 'day', 'night'];

/** 'auto' is the real weather in Revere. */
export type WeatherChoice = 'auto' | Weather;
/** Following the real sun, one of the three looks made by hand, or an hour on the clock. */
export type TimeChoice = { by: 'sun' } | { by: 'look'; time: TimeOfDay } | { by: 'clock'; hour: number };
/** What is new. With 'words' there is nothing to draw: the minute went on, or the real weather did while another one is picked. */
export type SkyNews = 'time' | 'weather' | 'words';
/** Where it starts: with what was picked last, at the time in the address (?time=), or for a test always clear and at the given time. */
export type SkyStart = 'saved' | 'address' | 'test';

const savedWeather = (): WeatherChoice => WEATHERS.find((w) => w === readChoice(WEATHER_KEY)) ?? 'auto';

function savedTime(): TimeChoice | null {
  try {
    const last = JSON.parse(readChoice(TIME_KEY) ?? 'null') as { time?: string; at?: number; hour?: number } | null;
    if (!last || !(Date.now() - (last.at ?? 0) < KEEP_MS)) return null;
    if (typeof last.hour === 'number' && last.hour >= 0 && last.hour < 24) return { by: 'clock', hour: last.hour };
    return LOOKS.includes(last.time as TimeOfDay) ? { by: 'look', time: last.time as TimeOfDay } : null;
  } catch {
    return null;
  }
}

/**
 * The weather, the time of day and the season as this player wants them: the real ones in Revere, or what they picked. The
 * Weather app and the clock at the top show it and change it, and main.ts draws it. It is theirs alone: nobody else in
 * the room hears of it, and nothing the others do changes it. Whoever has picked nothing sees the real Revere, which is
 * the same for everybody anyway.
 */
export class OwnSky {
  private weatherIs: WeatherChoice;
  private timeIs: TimeChoice;
  private look: TimeOfDay;
  private measured: WeatherNow | null = null;
  private readonly ears: ((news: SkyNews, settled: boolean) => void)[] = [];

  /** `time` is the one the loading film ended with. */
  constructor(time: TimeOfDay, private readonly start: SkyStart = 'saved') {
    this.weatherIs = start === 'test' ? 'clear' : savedWeather();
    this.timeIs = start === 'saved' ? (savedTime() ?? { by: 'sun' }) : { by: 'look', time };
    this.look = this.timeIs.by === 'sun' ? time : this.lookOf(this.timeIs);
  }

  /** Calls back after every change, first those who asked first. While the clock is being dragged it is not `settled`. */
  public on(hear: (news: SkyNews, settled: boolean) => void): void {
    this.ears.push(hear);
  }

  // ---------------------------------------------------------------- what it is
  public get weather(): WeatherChoice {
    return this.weatherIs;
  }

  public get time(): TimeChoice {
    return this.timeIs;
  }

  /** The weather to draw. Until there is an answer about the real one, a clear sky with a few clouds. */
  public get now(): WeatherNow {
    return this.weatherIs === 'auto' ? (this.measured ?? PICKED.clear) : PICKED[this.weatherIs];
  }

  /** What it is really like in Revere, or null while nobody has said. */
  public get real(): WeatherNow | null {
    return this.measured;
  }

  /** The nearest of the three times of day. */
  public get timeOfDay(): TimeOfDay {
    return this.look;
  }

  /** The hour to draw the sky at, or null for the look made by hand. That one has the sun in the west, where it sets, so a real sunrise is drawn by the clock. */
  public get hour(): number | null {
    if (this.timeIs.by === 'clock') return this.timeIs.hour;
    return this.timeIs.by === 'sun' && this.look === 'golden' && hourInRevere() < 12 ? hourInRevere() : null;
  }

  /** The time a clock shows: the real one, the one that was set, or about when each of the three looks is seen. */
  public get clock(): number {
    if (this.timeIs.by === 'sun') return hourInRevere();
    if (this.timeIs.by === 'clock') return this.timeIs.hour;
    return this.timeIs.time === 'day' ? 10 : this.timeIs.time === 'golden' ? sunTimes().set - 0.25 : 23;
  }

  /** Nothing is picked: the weather, the time and the season are those of the real Revere. */
  public get isReal(): boolean {
    return this.weatherIs === 'auto' && this.timeIs.by === 'sun' && pickedSeason() === null;
  }

  // ---------------------------------------------------------------- what the player wants
  public pickWeather(to: WeatherChoice): void {
    this.weatherIs = to;
    this.save(WEATHER_KEY, to);
    this.tell('weather');
  }

  public pickTime(to: TimeChoice, settled = true): void {
    this.timeIs = to;
    this.look = this.lookOf(to);
    this.tell('time', settled);
    if (settled) this.save(TIME_KEY, to.by === 'sun' ? 'null' : JSON.stringify({ time: this.look, at: Date.now(), ...(to.by === 'clock' && { hour: to.hour }) }));
  }

  /** On to the next of the three looks, which it returns. */
  public nextTime(): TimeOfDay {
    const time = LOOKS[(LOOKS.indexOf(this.look) + 1) % LOOKS.length];
    this.pickTime({ by: 'look', time });
    return time;
  }

  public pickSeason(to: Season | null): void {
    pickSeason(to, this.start !== 'test');
    this.tell('words');
  }

  public backToReal(): void {
    this.pickSeason(null);
    this.pickTime({ by: 'sun' });
    this.pickWeather('auto');
  }

  // ---------------------------------------------------------------- what happens outside
  /** An answer about the real weather. The server may be running twice, and one of the two may know less than the other. */
  public hear(real: WeatherNow): void {
    if (this.measured && !isLater(real, this.measured)) return;
    this.measured = real;
    this.tell(this.weatherIs === 'auto' ? 'weather' : 'words');
  }

  /** To be called every now and then: the sun went on while the player was driving. */
  public tick(): void {
    if (this.timeIs.by !== 'sun') return;
    if (lookNow() !== this.look) this.pickTime({ by: 'sun' });
    else this.tell('words');
  }

  private lookOf(time: TimeChoice): TimeOfDay {
    return time.by === 'clock' ? skyAt(time.hour).time : time.by === 'look' ? time.time : lookNow();
  }

  private save(key: string, value: string): void {
    if (this.start !== 'test') saveChoice(key, value);
  }

  private tell(news: SkyNews, settled = true): void {
    for (const hear of this.ears) hear(news, settled);
  }
}
