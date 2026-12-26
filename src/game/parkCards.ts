import '../styles/park.css';
import { HOT_STREAK, PARK_RANKS, type Climb } from '../data/parkRanks';
import { dollars, h, icon } from './dom';
import { setText } from './frameSavers';
import { ARROW, BALLS, CHECK, FLAME } from './parkIcons';
import type { Sport } from './sportMatch';

/** A line or two about what goes on at a court, and up to two things to do. */
export interface InfoView {
  kind: 'info';
  sport: Sport;
  court: string;
  title: string;
  sub: string;
  /** Something smaller to know about it. */
  note?: string;
  main?: string;
  second?: string;
  /** Something is about to be lost: the seconds left. */
  countdown?: number;
}

export interface PlayerView {
  name: string;
  /** Their color in the room. */
  color: string;
  rank: number;
  streak: number;
  ready: boolean;
}

/** Before a game between two players. */
export interface MatchView {
  kind: 'match';
  sport: Sport;
  court: string;
  rules: string;
  /** The player themselves first. */
  players: [PlayerView, PlayerView];
  stake: number;
  bets: number[];
  /** About the bet, such as who named the amount. */
  note: string;
  /** Seconds to get ready while others wait, or null. */
  left: number | null;
}

/** After a game. */
export interface ResultView {
  kind: 'result';
  id: string;
  sport: Sport;
  won: boolean | null;
  title: string;
  score: string;
  /** What they got or lost, in words. Empty when nothing was at stake. */
  money: string;
  streak: number;
  climb: Climb;
  /** They have just moved up. */
  promoted: boolean;
  note: string;
  main: string;
  /** Empty when there is only one thing to do. */
  second: string;
}

export type CardView = InfoView | MatchView | ResultView;

/** What the player tapped. */
export type CardAction = 'main' | 'second' | { bet: number };

/** Presses the main button, on devices with a keyboard. Next to the keys for walking, and free. */
export const CARD_KEY = 'KeyV';

/** A flame and how many wins in a row, from three on. */
export function streakMark(streak: number): HTMLElement | null {
  if (streak < HOT_STREAK) return null;
  return h('span', { class: 'park-streak', aria: { label: `${streak} wins in a row` } }, icon(FLAME, 14), String(streak));
}

/** The badge of a rank: its step on the ladder, in its color. */
function rankBadge(rank: number): HTMLElement {
  return h('span', { class: 'park-badge', aria: { hidden: 'true' } }, String(rank + 1));
}

/** How far it is to the next rank, as a bar and in words. */
export function climbBar({ rank, part, wins, botWins }: Climb): HTMLElement {
  const { name, color } = PARK_RANKS[rank];
  const next = PARK_RANKS[rank + 1];
  const toGo = `${wins} ${wins === 1 ? 'win' : 'wins'} to ${next?.name}`;
  // Wins against the bot are worth less, so it takes more of them
  const way = !next ? 'Nobody is above you' : botWins === wins ? toGo : `${toGo}${botWins === null ? ', against players' : `, or ${botWins} against the bot`}`;
  return h(
    'div',
    { class: 'park-climb', style: `--rank: ${color}` },
    rankBadge(rank),
    h('div', {}, h('strong', {}, name), h('div', { class: 'park-bar' }, h('i', { style: `width: ${Math.round(part * 100)}%` })), h('span', { class: 'park-small' }, way))
  );
}

interface Card<V extends CardView> {
  readonly el: HTMLElement;
  update(view: V): void;
}

type Act = (action: CardAction) => void;

/** A button that lets go of the keyboard again, so that the space bar shoots instead of pressing it once more. */
function button(cls: string, act: () => void, ...inside: (Node | string)[]): HTMLButtonElement {
  const el = h('button', { class: `ph-btn ${cls}` }, ...inside);
  el.addEventListener('click', () => {
    el.blur();
    act();
  });
  return el;
}

function mainButton(act: Act): { el: HTMLButtonElement; text: HTMLElement } {
  const text = h('span', {});
  const keys = !window.matchMedia('(pointer: coarse)').matches;
  return { el: button('main park-main', () => act('main'), text, ...(keys ? [h('kbd', {}, CARD_KEY.slice(3))] : [])), text };
}

function head(sport: Sport, court: string): { el: HTMLElement; right: HTMLElement } {
  const right = h('span', { class: 'park-rules' });
  return { el: h('header', { class: 'park-head' }, icon(BALLS[sport], 15), h('span', { class: 'grow' }, court), right), right };
}

const frame = (kind: string, sport: Sport, ...inside: (Node | null)[]): HTMLElement =>
  h('section', { class: `hud-card park-card ${kind} for-${sport}`, aria: { live: 'polite' } }, ...inside);

/** Shows an element only while it has something to say. */
function fill(el: HTMLElement, text: string | undefined): void {
  setText(el, text ?? '');
  el.classList.toggle('hidden', !text);
}

function infoCard(first: InfoView, act: Act): Card<InfoView> {
  const title = h('strong', { class: 'park-title' });
  const sub = h('p', { class: 'park-sub' });
  const note = h('p', { class: 'park-small park-note' });
  const seconds = h('span', { class: 'park-seconds tabular' });
  const main = mainButton(act);
  const second = button('', () => act('second'));
  const row = h('div', { class: 'park-buttons' }, main.el, second);
  return {
    el: frame('info', first.sport, head(first.sport, first.court).el, h('div', { class: 'ph-row' }, h('div', { class: 'grow' }, title, sub, note), seconds), row),
    update: (view) => {
      setText(title, view.title);
      fill(sub, view.sub);
      fill(note, view.note);
      fill(seconds, view.countdown === undefined ? undefined : String(view.countdown));
      setText(main.text, view.main ?? '');
      main.el.classList.toggle('hidden', !view.main);
      fill(second, view.second);
      row.classList.toggle('hidden', !view.main && !view.second);
    },
  };
}

function playerSide(first: PlayerView): { el: HTMLElement; update(view: PlayerView): void } {
  const name = h('strong', { class: 'park-name' });
  const streak = h('span', {});
  const rank = h('span', { class: 'park-rank' });
  const el = h(
    'div',
    { class: 'park-player', style: `--player: ${first.color}` },
    h('div', { class: 'park-who' }, name, streak),
    rank,
    h('span', { class: 'park-tick' }, icon(CHECK, 14))
  );
  let shown = -1;
  return {
    el,
    update: (now) => {
      setText(name, now.name);
      setText(rank, PARK_RANKS[Math.min(now.rank, PARK_RANKS.length - 1)].name);
      if (now.streak !== shown) streak.replaceChildren(...[streakMark(now.streak)].filter((mark) => mark !== null));
      shown = now.streak;
      el.classList.toggle('ready', now.ready);
    },
  };
}

/** After the amount has changed, Ready does nothing for this long: a finger may already have been on its way (ms). */
const LOOK_AGAIN = 700;

function matchCard(first: MatchView, act: Act): Card<MatchView> {
  const top = head(first.sport, first.court);
  const sides = first.players.map(playerSide);
  const stake = h('strong', { class: 'grow' });
  const note = h('span', { class: 'park-small' });
  const bets = h('div', { class: 'park-bets' });
  const ready = mainButton(act);
  let offered = '';
  let shown = first.stake;
  let since = -Infinity;
  return {
    el: frame(
      'match',
      first.sport,
      top.el,
      h('div', { class: 'park-players' }, sides[0].el, h('span', { class: 'park-vs' }, 'VS'), sides[1].el),
      h('div', { class: 'park-stake' }, h('div', { class: 'ph-row' }, stake, note), bets),
      h('div', { class: 'park-buttons' }, ready.el)
    ),
    update: (view) => {
      sides.forEach((side, i) => side.update(view.players[i]));
      const [me, them] = view.players;
      setText(stake, view.stake ? `${dollars(view.stake)} each, winner takes ${dollars(2 * view.stake)}` : 'Just for fun');
      setText(note, view.note);
      setText(top.right, view.left === null ? view.rules : `${view.left} s to get ready`);
      top.right.classList.toggle('hurry', view.left !== null);
      if (offered !== view.bets.join()) {
        offered = view.bets.join();
        bets.replaceChildren(...view.bets.map((bet) => button('park-bet', () => act({ bet }), bet ? dollars(bet) : 'No bet')));
        bets.classList.toggle('hidden', view.bets.length < 2);
      }
      view.bets.forEach((bet, i) => bets.children[i].classList.toggle('on', bet === view.stake));
      if (view.stake !== shown) since = performance.now();
      shown = view.stake;
      ready.el.disabled = !me.ready && performance.now() - since < LOOK_AGAIN;
      ready.el.classList.toggle('done', me.ready);
      const waits = them.ready ? 'Here we go' : `Ready. Waiting for ${them.name}`;
      setText(ready.text, me.ready ? waits : view.stake ? `Ready for ${dollars(view.stake)}` : 'Ready');
    },
  };
}

function resultCard(view: ResultView, act: Act): Card<ResultView> {
  const { won, sport, money, streak } = view;
  const main = mainButton(act);
  const second = view.second ? button('', () => act('second'), view.second) : null;
  const note = h('p', { class: 'park-sub' });
  return {
    el: frame(
      `result ${won === null ? 'even' : won ? 'won' : 'lost'}`,
      sport,
      h('div', { class: 'park-final' }, h('strong', { class: 'park-title grow' }, view.title), h('span', { class: 'park-score tabular' }, view.score)),
      h(
        'div',
        { class: 'park-gains' },
        money ? h('span', { class: 'park-money tabular' }, money) : null,
        streak >= HOT_STREAK ? h('span', { class: 'park-hot' }, icon(FLAME, 17), `${streak} in a row`) : null,
        view.promoted ? h('span', { class: 'park-new' }, 'New rank') : null
      ),
      climbBar(view.climb),
      note,
      h('div', { class: 'park-buttons' }, main.el, second)
    ),
    update: (now) => {
      setText(main.text, now.main);
      fill(note, now.note);
    },
  };
}

/** What tells one card from the next. As long as this stays the same, it changes in place. */
const cardId = (view: CardView): string => `${view.kind} ${view.kind === 'result' ? view.id : view.court}`;

/**
 * The one card the park shows at a time, above the driving controls. It changes in place, so that a button never
 * goes away under a finger, and slides in when something new comes up.
 */
export class ParkCards {
  public readonly el = h('div', { class: 'park-cards hidden' });
  private card: { id: string; update(view: CardView): void } | null = null;

  constructor(private readonly act: Act) {}

  /** Null takes the card away. */
  public show(view: CardView | null): void {
    if (!view) {
      if (!this.card) return;
      this.card = null;
      this.el.className = 'park-cards hidden';
      this.el.replaceChildren();
      return;
    }
    const id = cardId(view);
    if (this.card?.id !== id) {
      const card = view.kind === 'info' ? infoCard(view, this.act) : view.kind === 'match' ? matchCard(view, this.act) : resultCard(view, this.act);
      this.card = { id, update: card.update as (view: CardView) => void };
      this.el.className = `park-cards ${view.kind}`;
      this.el.replaceChildren(card.el);
    }
    this.card.update(view);
  }

  /** Presses the main button, if there is one. */
  public press(): void {
    this.el.querySelector<HTMLButtonElement>('.park-main:not(.hidden):not(:disabled)')?.click();
  }
}

/** A short line with one thing to do about it, such as somebody calling next on the other side of town. */
export function lineCard(sport: Sport, text: string, press: { text: string; act: () => void } | null): HTMLElement {
  return h(
    'section',
    { class: `hud-card park-card line for-${sport}`, aria: { live: 'polite' } },
    h('span', { class: 'park-dot' }, icon(BALLS[sport], 18)),
    h('span', { class: 'grow' }, text),
    press && h('button', { class: 'ph-btn', on: { click: press.act } }, press.text)
  );
}

/** The first time somebody walks onto a court: where to go. The arrow turns with the camera. */
export function hintCard(sport: Sport, text: string): { el: HTMLElement; turn(angle: number): void } {
  const arrow = h('span', { class: 'park-arrow' }, icon(ARROW, 24));
  let shown: number | null = null;
  return {
    el: h('section', { class: `hud-card park-card line hint for-${sport}`, aria: { live: 'polite' } }, arrow, h('span', { class: 'grow' }, text)),
    turn: (angle) => {
      const degrees = Math.round((angle * 180) / Math.PI / 5) * 5;
      if (degrees === shown) return;
      shown = degrees;
      arrow.style.transform = `rotate(${degrees}deg)`;
    },
  };
}
