import { MONEY } from '../data/money';
import type { RaceCourse } from '../data/raceCourses';
import { MEDALS, MEDAL_TIMES, medalName, newMedals } from '../data/raceMedals';
import type { RaceNews } from '../net/race';
import type { GameContext } from './context';
import { dollars, h } from './dom';
import { sayDistance } from './gpsGuide';
import { medalSign } from './raceHud';
import { raceTime, wholeTime, type RaceWay } from './raceWay';

/** A checkered flag. */
const FLAG = 'M5 21V4M5 4c4-2 6 2 10 1 1.6-.3 3-1 4-1.5v10c-1 .5-2.4 1.2-4 1.5-4 1-6-3-10-1M9.5 3.8v9.5M14.5 5v9.6M5 9c4-2 6 2 10 1 1.6-.3 3-1 4-1.5';
const MAP = 64;

interface Does {
  ways: readonly RaceWay[];
  best(course: string): number | null;
  /** The race others can still come along to. */
  called(): RaceNews | null;
  call(course: RaceCourse, where: 'room' | 'alone'): void;
  join(race: RaceNews): void;
  tour(): void;
  /** The player is in one right now. */
  on(): boolean;
}

export interface RaceApp {
  open(): void;
  draw(): void;
}

/** The shape of a course, north up, with a dot where it starts. */
function drawing({ course }: RaceWay): SVGSVGElement {
  const xs = course.line.map(([x]) => x);
  const zs = course.line.map(([, z]) => z);
  const [left, top] = [Math.min(...xs), Math.min(...zs)];
  const [wide, high] = [Math.max(...xs) - left, Math.max(...zs) - top];
  const scale = (MAP - 14) / Math.max(wide, high, 1);
  const at = ([x, z]: readonly [number, number]): string => `${((x - left - wide / 2) * scale + MAP / 2).toFixed(1)} ${((z - top - high / 2) * scale + MAP / 2).toFixed(1)}`;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${MAP} ${MAP}`);
  svg.setAttribute('class', 'race-map');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', `M${course.line.map(at).join('L')}`);
  const [x, y] = at(course.line[0]).split(' ');
  const dot = document.createElementNS('http://www.w3.org/2000/svg', 'circle');
  for (const [key, value] of Object.entries({ cx: x, cy: y, r: '4' })) dot.setAttribute(key, value);
  svg.append(path, dot);
  return svg;
}

/** The Races app: every course, to race the others or the clock on. */
export function mountRaceApp(ctx: GameContext, does: Does): RaceApp {
  const { room, phone } = ctx;
  const app = phone.add({ id: 'races', name: 'Races', icon: FLAG, color: 'linear-gradient(160deg, #3f4650, #17191c)', order: 25, onOpen: () => draw() });
  let drawn = '';

  /** The three medals of a course: the time each takes, and what it pays or that they have it. */
  const medals = (course: string): HTMLElement | null => {
    const times = MEDAL_TIMES[course];
    if (!times) return null;
    const toGet = newMedals(ctx.profile.me.medals[course], 'gold');
    return h(
      'ul',
      { class: 'race-medals' },
      ...MEDALS.map((medal) => {
        const won = !toGet.includes(medal);
        const pays = dollars(MONEY.race.medals[medal]);
        const words = `${medalName(medal)}: ${wholeTime(times[medal])}, ${won ? 'won' : `pays ${pays}`}`;
        return h('li', { class: won ? 'won' : '', aria: { label: words } }, medalSign(medal, won), h('b', { class: 'tabular' }, wholeTime(times[medal])), h('span', {}, won ? 'Won' : pays));
      })
    );
  };

  const course = (way: RaceWay, together: boolean): HTMLElement => {
    const { course } = way;
    const best = does.best(course.id);
    const facts = [sayDistance(way.length), course.laps > 1 && `${course.laps} laps`, best !== null && `Best ${raceTime(best)}`].filter(Boolean).join(' · ');
    const button = (label: string, where: 'room' | 'alone', main: boolean) => h('button', { class: `ph-btn${main ? ' main' : ''}`, aria: { label: `${label}: ${course.name}` }, on: { click: () => does.call(course, where) } }, label);
    return h(
      'section',
      { class: 'ph-card race-course', data: { course: course.id } },
      h('div', { class: 'race-about' }, drawing(way), h('div', { class: 'grow' }, h('strong', { class: 'race-course-name' }, course.name), h('span', { class: 'race-blurb' }, course.blurb), h('span', { class: 'race-facts tabular' }, facts))),
      medals(course.id),
      h('div', { class: `race-ways${together ? '' : ' one'}` }, together && button('Race the others', 'room', true), button('Beat the clock', 'alone', !together))
    );
  };

  const draw = (): void => {
    const called = does.called();
    const { size } = room.others;
    const together = size > 0 && room.state === 'online';
    app.badge(called && !called.racers.some((r) => r.id === room.me) ? '!' : null);
    const now = JSON.stringify([together, size, called?.id, called?.racers.length, does.on(), does.ways.map((way) => does.best(way.course.id)), ctx.profile.me.medals]);
    if (now === drawn) return;
    drawn = now;
    const words = together
      ? `${size === 1 ? 'Somebody else is' : `${size} others are`} here. Pick a course, and they are asked to come along.`
      : 'Nobody else is around right now, so it is you against the clock. When others are here, you can race them.';
    const mine = called?.racers.some((r) => r.id === room.me);
    const who = called && (room.others.get(called.by)?.card.name ?? 'Somebody');
    app.page.replaceChildren(
      ...(called && !mine ? [h('div', { class: 'ph-card race-called' }, h('strong', {}, `${who} wants to race`), h('button', { class: 'ph-btn main', on: { click: () => does.join(called) } }, 'I’m in'))] : []),
      h('p', { class: 'ph-note race-lead' }, words),
      ...does.ways.map((way) => course(way, together)),
      h('section', { class: 'ph-card race-course' }, h('strong', { class: 'race-course-name' }, 'Revere Tour'), h('span', { class: 'race-blurb' }, 'All the sights of the city, one after the other, by yourself. Drifting earns points.'), h('button', { class: 'ph-btn race-tour', on: { click: () => (phone.close(), does.tour()) } }, 'Start the tour'))
    );
  };
  return { open: () => app.open(), draw };
}
