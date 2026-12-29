import '../styles/races.css';
import { medalName, type Medal } from '../data/raceMedals';
import { dollars, h } from './dom';
import { setText } from './frameSavers';

/** One line of who is where. */
export interface PlaceView {
  place: number;
  name: string;
  color: string;
  me: boolean;
  /** Their time once they are there, or why there is none. */
  note: string;
  gone: boolean;
}

export interface CardView {
  /** What it is about. Another one is drawn anew, even with the same words. */
  id: string;
  title: string;
  sub: string;
  places?: PlaceView[];
  /** The part of the time to answer that is left, from 0 to 1. */
  left?: number;
  /** What it paid (dollars). */
  won?: number;
  /** The medal the time was good for, and what the next one takes. */
  medal?: Medal | null;
  next?: string;
  second?: { label: string; press: () => void };
  main?: { label: string; press: () => void };
}

const row = ({ place, name, color, me, note, gone }: PlaceView): HTMLElement =>
  h(
    'li',
    { class: `race-row${me ? ' me' : ''}${gone ? ' gone' : ''}` },
    h('b', { class: 'race-place' }, gone ? '–' : String(place)),
    h('i', { style: `background: ${color}` }),
    h('span', { class: 'race-name' }, name),
    note !== '' && h('span', { class: 'race-note tabular' }, note)
  );

/** A medal on its ribbon. One that is not won yet is only an outline. */
export const medalSign = (medal: Medal, won = true): HTMLElement => h('i', { class: `medal ${medal}${won ? '' : ' open'}`, aria: { hidden: 'true' } });

/** What a race shows on the screen: the board at the top, who is where, the countdown, and a card to answer or to read how it went. */
export class RaceHud {
  private readonly place = h('b', { class: 'race-value' });
  private readonly of = h('small');
  private readonly lapName = h('span', { class: 'race-label' });
  private readonly lap = h('span', { class: 'race-value' });
  private readonly time = h('span', { class: 'race-value race-clock tabular' });
  private readonly placeName = h('span', { class: 'race-label' });
  /** The best medal that can still be had, and until when. */
  private readonly goal = h('p', { class: 'race-goal hidden' });
  private goalNow = '';
  private readonly warning = h('p', { class: 'race-warn hidden', role: 'status' });
  private readonly order = h('ol', { class: 'race-order race-field hidden' });
  private readonly board: HTMLElement;
  private readonly count = h('div', { class: 'race-count hidden', role: 'status' });
  private readonly card = h('section', { class: 'hud-card race-card hidden', aria: { live: 'polite', label: 'Race' } });
  private readonly bar = h('i');
  private rows = '';
  private drawn = '';

  constructor(hud: { add(where: 'cards', order: number, el: HTMLElement): void }, leave: () => void) {
    const stat = (...parts: HTMLElement[]) => h('div', { class: 'race-stat' }, ...parts);
    this.board = h(
      'div',
      { class: 'race-board hidden' },
      h(
        'div',
        { class: 'race-hud' },
        stat(this.placeName, h('span', { class: 'race-value' }, this.place, this.of)),
        h('div', { class: 'race-divider' }),
        stat(this.lapName, this.lap),
        h('div', { class: 'race-divider' }),
        stat(h('span', { class: 'race-label' }, 'TIME'), this.time),
        h('button', { class: 'race-leave', title: 'Leave the race', aria: { label: 'Leave the race' }, on: { click: leave } }, '×')
      ),
      this.goal,
      this.warning
    );
    document.getElementById('app')!.append(this.board, this.order, this.count);
    hud.add('cards', 5, this.card);
  }

  public showBoard(on: boolean): void {
    this.board.classList.toggle('hidden', !on);
    this.order.classList.toggle('hidden', !on);
    if (!on) this.say('');
  }

  /** `place` is in words: a rank, or for a race against the clock the best time. */
  public tell(what: { placeName: string; place: string; of: string; lapName: string; lap: string; time: string }): void {
    setText(this.placeName, what.placeName);
    setText(this.place, what.place);
    setText(this.of, what.of);
    setText(this.lapName, what.lapName);
    setText(this.lap, what.lap);
    setText(this.time, what.time);
  }

  public aim(goal: { medal: Medal; words: string } | null): void {
    const now = goal ? goal.medal + goal.words : '';
    if (now === this.goalNow) return;
    this.goalNow = now;
    this.goal.replaceChildren(...(goal ? [medalSign(goal.medal), goal.words] : []));
    this.goal.classList.toggle('hidden', !goal);
  }

  /** Something is wrong, or pressing. */
  public say(words: string): void {
    setText(this.warning, words);
    this.warning.classList.toggle('hidden', words === '');
  }

  public rank(places: PlaceView[]): void {
    const now = JSON.stringify(places);
    if (now === this.rows) return;
    this.rows = now;
    this.order.replaceChildren(...places.map(row));
  }

  /** Three, two, one. Null takes it away. */
  public countdown(words: string | null): void {
    if (words !== null && this.count.textContent !== words) {
      this.count.textContent = words;
      // Each number comes in anew
      this.count.classList.remove('in');
      void this.count.offsetWidth;
      this.count.classList.add('in');
    }
    this.count.classList.toggle('hidden', words === null);
  }

  public show(view: CardView | null): void {
    this.card.classList.toggle('hidden', view === null);
    if (!view) return void (this.drawn = '');
    if (view.left !== undefined) this.bar.style.transform = `scaleX(${Math.max(0, Math.min(1, view.left)).toFixed(3)})`;
    const { left, main, second, ...rest } = view;
    const now = JSON.stringify([rest, left === undefined, main?.label, second?.label]);
    if (now === this.drawn) return;
    this.drawn = now;
    const button = (what: CardView['main'], kind: string) => what && h('button', { class: `ph-btn${kind}`, on: { click: what.press } }, what.label);
    const parts = [
      view.medal && h('div', { class: 'race-medal' }, medalSign(view.medal), h('b', {}, `${medalName(view.medal)} medal`)),
      h('b', { class: 'race-title' }, view.title),
      h('span', { class: 'race-sub' }, view.sub),
      view.places && h('ol', { class: 'race-order' }, ...view.places.map(row)),
      view.won ? h('span', { class: 'race-won' }, `+${dollars(view.won)}`) : null,
      view.next && h('span', { class: 'race-next' }, view.next),
      left !== undefined && h('div', { class: 'ride-timer' }, this.bar),
      h('div', { class: 'race-answers' }, button(second, ''), button(main, ' main')),
    ];
    this.card.replaceChildren(...parts.filter((part): part is HTMLElement => part instanceof HTMLElement));
  }
}
