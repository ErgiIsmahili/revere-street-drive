import { skyAt } from './atmosphere';
import type { TimeOfDay } from './cityBuilder';
import { icon } from './dom';
import { SKY_ICONS } from './hudIcons';
import type { OwnSky } from './ownSky';
import { clockText, sunTimes } from './sunOverRevere';

const NAMES: Record<TimeOfDay, string> = { day: 'Day', golden: 'Sunset', night: 'Night' };

export interface TimeControl {
  /** On to the next of the three looks. */
  next(): void;
  close(): void;
}

/** Which of the buttons Auto, Day, Sunset and Night is on, or none of them when it is an hour on the clock. */
export const timeOnButton = ({ time }: OwnSky): string => (time.by === 'sun' ? 'auto' : time.by === 'look' ? time.time : '');

/** What one of those buttons does. */
export const pressTime = (own: OwnSky, name: string): void => own.pickTime(name === 'auto' ? { by: 'sun' } : { by: 'look', time: name as TimeOfDay });

/** A slider over the whole day, in minutes. The sky follows the finger, once per frame at most. Call what it returns to bring it up to date. */
export function daySlider(slider: HTMLInputElement, own: OwnSky): () => void {
  let waiting = 0;
  const pick = (settled: boolean): void => own.pickTime({ by: 'clock', hour: Number(slider.value) / 60 }, settled);
  slider.addEventListener('input', () => {
    waiting ||= requestAnimationFrame(() => {
      waiting = 0;
      pick(false);
    });
  });
  slider.addEventListener('change', () => {
    cancelAnimationFrame(waiting);
    waiting = 0;
    pick(true);
  });
  // Arrow keys on the slider set the time, and drive again once it is let go
  slider.addEventListener('keydown', (e) => {
    if (/^(Arrow|Page|Home|End)/.test(e.code)) e.stopPropagation();
  });
  slider.addEventListener('pointerup', () => slider.blur());
  return () => {
    slider.value = String(Math.round(own.clock * 60));
    slider.setAttribute('aria-valuetext', clockText(own.clock));
  };
}

/** The slider shows the color of today's sky at each hour. */
export function paintDay(slider: HTMLInputElement): void {
  const sky = Array.from({ length: 25 }, (_, h) => `#${skyAt(Math.min(h, 23.99)).look.skyMid.toString(16).padStart(6, '0')}`);
  slider.style.setProperty('--sky', `linear-gradient(90deg, ${sky.join(', ')})`);
}

/** The clock at the top of the screen, and the panel behind it where the player sets the time of day. The Weather app has the same and more. */
export function mountTimeControl(own: OwnSky, options: { showToast: (msg: string, duration?: number) => void; closeOthers: () => void }): TimeControl {
  const el = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
  const [button, panel, slider] = [el<HTMLButtonElement>('btn-clock'), el('time-panel'), el<HTMLInputElement>('time-slider')];
  const chips = document.querySelectorAll<HTMLButtonElement>('#time-picker .chip-btn');
  const slide = daySlider(slider, own);

  const show = (): void => {
    for (const id of ['clock-now', 'time-now']) el(id).textContent = clockText(own.clock);
    el('clock-icon').replaceChildren(icon(SKY_ICONS[own.timeOfDay], 15));
    el('time-note').textContent = own.time.by === 'sun' ? 'Real time in Revere' : 'Set by you';
    slide();
    chips.forEach((b) => b.classList.toggle('active', b.dataset.time === timeOnButton(own)));
  };
  chips.forEach((b) => b.addEventListener('click', () => pressTime(own, b.dataset.time!)));

  const open = (on: boolean): void => {
    panel.classList.toggle('hidden', !on);
    if (!on) return;
    options.closeOthers();
    const { rise, set } = sunTimes();
    el('time-rise').textContent = `Sunrise ${clockText(rise)}`;
    el('time-set').textContent = `Sunset ${clockText(set)}`;
    paintDay(slider);
    show();
  };
  button.addEventListener('click', () => open(panel.classList.contains('hidden')));

  own.on(show);
  setInterval(() => own.tick(), 15_000);
  show();
  return {
    next: () => options.showToast(`Time of day: ${NAMES[own.nextTime()]}`, 1.6),
    close: () => open(false),
  };
}
