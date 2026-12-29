import '../styles/weather.css';
import { WEATHERS } from '../net/weather';
import { madeSky, skyAt } from './atmosphere';
import type { GameContext } from './context';
import { h, icon } from './dom';
import { setText } from './frameSavers';
import { SEASON_ICONS, WEATHER_ICONS } from './hudIcons';
import type { OwnSky, WeatherChoice } from './ownSky';
import { onSeason, pickedSeason, season, SEASONS, type Season } from './season';
import { SkyPicture } from './skyPicture';
import { clockText, hourInRevere, sunAt, sunTimes } from './sunOverRevere';
import { daySlider, paintDay, pressTime, timeOnButton } from './timeControl';
import { degrees, usualTemperature, weatherWords } from './weatherWords';

const PIN = 'M12 21.2s6.6-6.1 6.6-11.2a6.6 6.6 0 0 0-13.2 0c0 5.1 6.6 11.2 6.6 11.2zM12 12.3a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6z';
const TIMES = [['auto', 'Auto'], ['day', 'Day'], ['golden', 'Sunset'], ['night', 'Night']] as const;
const MPH = 2.237;
/** The drawing of the day: its size, the horizon in it, and how far the sun gets above and below that. */
const DAY = { wide: 288, high: 64, horizon: 42, up: 32, down: 14 };

const capital = (word: string): string => word[0].toUpperCase() + word.slice(1);

/** Buttons of which one is on. */
function choices<T extends string>(group: HTMLElement, buttons: readonly (readonly [T, HTMLButtonElement])[], pick: (value: T) => void): { group: HTMLElement; show(on: T | ''): void } {
  for (const [value, button] of buttons) button.addEventListener('click', () => pick(value));
  return {
    group,
    show: (on) => {
      for (const [value, button] of buttons) {
        button.classList.toggle('active', value === on);
        button.setAttribute('aria-pressed', String(value === on));
      }
    },
  };
}

/** The way of the sun over the day: gold while it is up, and a dot where it is at the time on the clock. */
function dayArc(): { el: SVGElement; show(hour: number): void } {
  const { wide, high, horizon, up, down } = DAY;
  const { rise, set } = sunTimes();
  const heights = Array.from({ length: 97 }, (_, i) => sunAt(i / 4).height);
  const [top, bottom] = [Math.max(...heights), Math.min(...heights)];
  const at = (hour: number): [number, number] => {
    const { height } = sunAt(hour);
    return [(hour / 24) * wide, horizon - (height > 0 ? (height / top) * up : (-height / bottom) * down)];
  };
  const line = (from: number, to: number): string => Array.from({ length: 49 }, (_, i) => at(from + ((to - from) * i) / 48).map((v) => v.toFixed(1)).join(' ')).join('L');
  const [dawn, dusk] = [at(rise)[0], at(set)[0]];
  const svg = icon('', 0);
  svg.setAttribute('viewBox', `0 0 ${wide} ${high}`);
  svg.setAttribute('class', 'wx-arc');
  svg.removeAttribute('width');
  svg.removeAttribute('height');
  const part = (look: string, d: string): SVGElement => {
    const path = svg.firstElementChild!.cloneNode() as SVGElement;
    path.setAttribute('class', look);
    path.setAttribute('d', d);
    return path;
  };
  const drop = part('wx-arc-now', '');
  const dot = part('wx-arc-dot', 'M0 0h.01');
  svg.replaceChildren(
    part('wx-arc-day', `M${line(rise, set)}L${dusk} ${horizon}H${dawn}z`),
    part('wx-arc-road', `M0 ${horizon}H${wide}`),
    part('wx-arc-night', `M${line(0, rise)}M${line(set, 24)}`),
    part('wx-arc-sun', `M${line(rise, set)}`),
    drop,
    dot
  );
  return {
    el: svg,
    show: (hour) => {
      const [x, y] = at(hour);
      drop.setAttribute('d', `M${x} ${y}V${high}`);
      dot.setAttribute('transform', `translate(${x} ${y})`);
      dot.classList.toggle('up', hour > rise && hour < set);
    },
  };
}

/**
 * The Weather app: what it is like in Revere right now, and a sky of the player's own, with the weather, the time of day and the
 * season they want. Only they see it (ownSky.ts).
 */
export function mountWeatherApp(ctx: GameContext, own: OwnSky): void {
  const app = ctx.phone.add({
    id: 'weather',
    name: 'Weather',
    icon: WEATHER_ICONS.sunny,
    color: 'linear-gradient(165deg, #4b93d6, #16488c)',
    order: 65,
    onOpen: () => {
      paintDay(slider);
      draw();
    },
  });

  // ---- the sky, and what there is to say about it
  const picture = new SkyPicture();
  const mark = h('b', {});
  const source = h('span', {});
  const warm = h('strong', { class: 'wx-warm' });
  const words = h('p', { class: 'wx-words', role: 'status' });
  const ground = h('p', { class: 'wx-ground' });
  const fact = (name: string): { box: HTMLElement; value: HTMLElement } => {
    const value = h('dd', { class: 'tabular' });
    return { box: h('div', {}, h('dt', {}, name), value), value };
  };
  const [wind, rise, set] = ['Wind', 'Sunrise', 'Sunset'].map(fact);
  const top = h(
    'section',
    { class: 'wx-top', aria: { label: 'Now' } },
    h('div', { class: 'wx-view' }, picture.el, h('div', { class: 'wx-now' }, h('p', { class: 'wx-from' }, mark, source), warm, words, ground)),
    h('dl', { class: 'wx-facts' }, wind.box, rise.box, set.box)
  );

  // ---- what to choose from
  const really = h('span', { class: 'wx-really' });
  const real = h('button', { class: 'wx-tile wx-real', data: { weather: 'auto' } }, icon(PIN, 24), h('b', {}, 'Real weather'), really);
  const tile = (path: string, name: string, data: Record<string, string>): HTMLButtonElement => h('button', { class: 'wx-tile', data }, icon(path, 27), h('b', {}, name));
  const kinds = WEATHERS.map((kind) => [kind, tile(WEATHER_ICONS[kind], capital(kind), { weather: kind })] as const);
  const weather = choices<WeatherChoice>(
    h('div', { id: 'weather-picker', class: 'wx-five', role: 'group', aria: { label: 'Weather' } }, real, ...kinds.map(([, button]) => button)),
    [['auto', real], ...kinds],
    (to) => own.pickWeather(to)
  );

  const clock = h('strong', { class: 'tabular' });
  const clockNote = h('span', {});
  const slider = h('input', { class: 'time-slider', type: 'range', min: '0', max: '1435', step: '5', aria: { label: 'Time of day' } });
  const slide = daySlider(slider, own);
  const arc = dayArc();
  const looks = TIMES.map(([look, name]) => [look, h('button', { class: 'chip-btn', data: { time: look } }, name)] as const);
  const time = choices<(typeof TIMES)[number][0]>(h('div', { class: 'time-chips', role: 'group', aria: { label: 'Time of day' } }, ...looks.map(([, button]) => button)), looks, (look) => pressTime(own, look));

  const seasons = (['auto', ...SEASONS] as const).map((s) => [s, tile(SEASON_ICONS[s], capital(s), { season: s })] as const);
  const year = choices<Season | 'auto'>(
    h('div', { id: 'season-picker', class: 'wx-five', role: 'group', aria: { label: 'Season' } }, ...seasons.map(([, button]) => button)),
    seasons,
    (s) => own.pickSeason(s === 'auto' ? null : s)
  );

  const back = h(
    'div',
    { class: 'wx-back hidden' },
    h('button', {
      class: 'ph-btn main wide',
      on: {
        click: () => {
          own.backToReal();
          // The button is gone now, and the keyboard goes on from the choice it made
          real.focus({ preventScroll: true });
        },
      },
    }, 'Back to the real Revere')
  );
  app.page.append(
    top,
    h(
      'div',
      { class: 'wx-choices' },
      h('p', { class: 'ph-note' }, 'Pick a sky of your own. Only you will see it.'),
      weather.group,
      h('div', { class: 'wx-clock' }, h('span', {}, 'Time of day'), clockNote, clock),
      h('div', { class: 'wx-day' }, arc.el, slider),
      h('div', { class: 'wx-hours', aria: { hidden: 'true' } }, ...['12 AM', '6 AM', 'Noon', '6 PM', '12 AM'].map((hour) => h('span', {}, hour))),
      time.group,
      h('div', { class: 'ph-label' }, 'Season'),
      year.group
    ),
    back
  );

  // ---- the way here from the Settings
  const settings = document.getElementById('sky-now');
  document.getElementById('btn-weather')?.addEventListener('click', () => app.open());

  const draw = (): void => {
    const { now, clock: hour, isReal } = own;
    const live = own.weather === 'auto';
    const celsius = live ? now.temperature : usualTemperature(now.kind, season(), own.timeOfDay);
    const said = live ? weatherWords(now) : capital(now.kind);
    app.tag(own.real || !live ? (celsius === null ? null : degrees(celsius)) : null);
    if (settings) setText(settings, isReal ? 'As in Revere right now.' : `${live ? 'Real weather' : said}, ${clockText(hour)}, ${season()}. Only for you.`);
    if (!app.showing) return;

    picture.show(own.hour === null ? madeSky(own.timeOfDay) : skyAt(own.hour), hour, now);
    setText(mark, live ? 'Live' : 'Your sky');
    mark.classList.toggle('mine', !live);
    mark.classList.toggle('hidden', live && !own.real);
    setText(source, !live ? 'Only you see it' : own.real?.at ? `Logan Airport, ${clockText(hourInRevere(new Date(own.real.at)))}` : own.real ? 'Logan Airport' : 'No news from Logan Airport yet');
    setText(warm, celsius === null ? '– –' : degrees(celsius));
    warm.setAttribute('aria-label', celsius === null ? 'No temperature yet' : `${degrees(celsius)} Fahrenheit`);
    setText(words, said);
    setText(ground, now.lying > 0.15 && now.kind !== 'snow' ? 'Snow on the ground' : '');
    setText(wind.value, `${Math.round(now.wind * MPH)} mph`);
    const sun = sunTimes();
    setText(rise.value, clockText(sun.rise));
    setText(set.value, clockText(sun.set));

    setText(really, own.real ? `${own.real.temperature === null ? '' : `${degrees(own.real.temperature)} · `}${weatherWords(own.real)}` : 'Not known yet');
    weather.show(own.weather);
    setText(clock, clockText(hour));
    setText(clockNote, own.time.by === 'sun' ? 'Real time' : 'Set by you');
    slide();
    arc.show(hour);
    time.show(timeOnButton(own) as '');
    year.show(pickedSeason() ?? 'auto');
    back.classList.toggle('hidden', isReal);
  };
  own.on(draw);
  onSeason(draw);
  draw();
}
