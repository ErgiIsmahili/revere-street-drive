import { skyAt } from './atmosphere';
import type { TimeOfDay } from './cityBuilder';
import { icon } from './dom';
import { SKY_ICONS } from './hudIcons';
import { readChoice, saveChoice } from './savedChoice';
import { clockText, hourInRevere, lookNow, sunTimes } from './sunOverRevere';

/** What the player last chose themselves. public/loading/film.js reads it too, so that the film ends at the same time of day. */
const TIME_KEY = 'revere_time';
/** A choice lasts for as long as it feels like the same day. After that the game follows the real sun again. */
const KEEP_MS = 12 * 36e5;
const NAMES: Record<TimeOfDay, string> = { day: 'Day', golden: 'Sunset', night: 'Night' };
const ORDER: TimeOfDay[] = ['golden', 'day', 'night'];

/** Following the real sun, one of the three looks made by hand, or an hour on the clock. */
type Choice = { by: 'sun' } | { by: 'look'; time: TimeOfDay } | { by: 'clock'; hour: number };

export interface TimeControl {
  /** The hour to draw the sky at, or null for one of the looks made by hand. */
  hour(): number | null;
  /** On to the next of the three looks. */
  next(): void;
  /** A friend in the same room set the time, so the clock shows that. Not remembered for the next visit. */
  follow(time: TimeOfDay, hour: number | null): void;
  close(): void;
}

function saved(): Choice | null {
  try {
    const last = JSON.parse(readChoice(TIME_KEY) ?? 'null') as { time?: string; at?: number; hour?: number } | null;
    if (!last || !(Date.now() - (last.at ?? 0) < KEEP_MS)) return null;
    if (typeof last.hour === 'number' && last.hour >= 0 && last.hour < 24) return { by: 'clock', hour: last.hour };
    return ORDER.includes(last.time as TimeOfDay) ? { by: 'look', time: last.time as TimeOfDay } : null;
  } catch {
    return null;
  }
}

/** The clock at the top of the screen, and the panel behind it where the player sets the time of day. */
export function mountTimeControl(options: {
  start: TimeOfDay;
  apply: (time: TimeOfDay, hour?: number | null, settled?: boolean) => void;
  showToast: (msg: string, duration?: number) => void;
  /** Whether choices are remembered on this device. */
  remembers: boolean;
  closeOthers: () => void;
}): TimeControl {
  const { apply, remembers } = options;
  const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
  const [button, panel, slider] = [el<HTMLButtonElement>('btn-clock'), el('time-panel'), el<HTMLInputElement>('time-slider')];
  const chips = document.querySelectorAll<HTMLButtonElement>('#time-picker .chip-btn');

  let choice: Choice = (remembers && saved()) || (remembers ? { by: 'sun' } : { by: 'look', time: options.start });
  let look: TimeOfDay = options.start;

  /** The hour to draw, or null for the look made by hand. That one has the sun in the west, where it sets, so a real sunrise is drawn by the clock. */
  const drawnHour = (): number | null => {
    if (choice.by === 'clock') return choice.hour;
    return choice.by === 'sun' && look === 'golden' && hourInRevere() < 12 ? hourInRevere() : null;
  };

  /** The time to show: the real one, the one that was set, or about when each of the three looks is seen. */
  const shown = (): number => {
    if (choice.by === 'sun') return hourInRevere();
    if (choice.by === 'clock') return choice.hour;
    return choice.time === 'day' ? 10 : choice.time === 'golden' ? sunTimes().set - 0.25 : 23;
  };

  const show = (): void => {
    const hour = shown();
    const time = choice.by === 'clock' ? skyAt(hour).time : look;
    for (const id of ['clock-now', 'time-now']) el(id).textContent = clockText(hour);
    el('clock-icon').replaceChildren(icon(SKY_ICONS[time], 15));
    el('time-note').textContent = choice.by === 'sun' ? 'Real time in Revere' : 'Set by you';
    slider.value = String(Math.round(hour * 60));
    slider.setAttribute('aria-valuetext', clockText(hour));
    const active = choice.by === 'sun' ? 'auto' : choice.by === 'look' ? choice.time : '';
    chips.forEach((b) => b.classList.toggle('active', b.dataset.time === active));
  };

  const choose = (next: Choice, settled = true): void => {
    choice = next;
    look = next.by === 'clock' ? skyAt(next.hour).time : next.by === 'look' ? next.time : lookNow();
    apply(look, drawnHour(), settled);
    show();
    if (!settled) return;
    saveChoice(TIME_KEY, next.by === 'sun' ? 'null' : JSON.stringify({ time: look, at: Date.now(), ...(next.by === 'clock' && { hour: next.hour }) }));
  };

  // ---- the slider: the sky follows the finger, once per frame at most
  let waiting = 0;
  const hourOfSlider = (): number => Number(slider.value) / 60;
  slider.addEventListener('input', () => {
    waiting ||= requestAnimationFrame(() => {
      waiting = 0;
      choose({ by: 'clock', hour: hourOfSlider() }, false);
    });
  });
  slider.addEventListener('change', () => {
    cancelAnimationFrame(waiting);
    waiting = 0;
    choose({ by: 'clock', hour: hourOfSlider() });
  });
  // Arrow keys on the slider set the time, and drive again once it is let go
  slider.addEventListener('keydown', (e) => {
    if (/^(Arrow|Page|Home|End)/.test(e.code)) e.stopPropagation();
  });
  slider.addEventListener('pointerup', () => slider.blur());

  chips.forEach((b) =>
    b.addEventListener('click', () => {
      const time = b.dataset.time as TimeOfDay | 'auto';
      choose(time === 'auto' ? { by: 'sun' } : { by: 'look', time });
    })
  );

  // ---- the panel
  const open = (on: boolean): void => {
    panel.classList.toggle('hidden', !on);
    if (!on) return;
    options.closeOthers();
    const { rise, set } = sunTimes();
    el('time-rise').textContent = `Sunrise ${clockText(rise)}`;
    el('time-set').textContent = `Sunset ${clockText(set)}`;
    // The slider shows the color of today's sky at each hour
    const sky = Array.from({ length: 25 }, (_, h) => `#${skyAt(Math.min(h, 23.99)).look.skyMid.toString(16).padStart(6, '0')}`);
    slider.style.setProperty('--sky', `linear-gradient(90deg, ${sky.join(', ')})`);
    show();
  };
  button.addEventListener('click', () => open(panel.classList.contains('hidden')));

  setInterval(() => {
    if (choice.by !== 'sun') return;
    // The sun went on while the player was driving
    if (lookNow() !== look) choose({ by: 'sun' });
    else show();
  }, 15_000);

  show();
  return {
    hour: drawnHour,
    next: () => {
      const time = ORDER[(ORDER.indexOf(look) + 1) % ORDER.length];
      choose({ by: 'look', time });
      options.showToast(`Time of day: ${NAMES[time]}`, 1.6);
    },
    follow: (time, hour) => {
      choice = hour === null ? { by: 'look', time } : { by: 'clock', hour };
      look = time;
      show();
    },
    close: () => open(false),
  };
}
