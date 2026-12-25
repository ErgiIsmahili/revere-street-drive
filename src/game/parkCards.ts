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
  sport: Sport;
  won: boolean | null;
  title: string;
  score: string;
  /** What the player has more or less than before. 0 for nothing. */
  money: number;
  streak: number;
  climb: Climb;
  /** They have just moved up. */
  promoted: boolean;
  note: string;
  main: string;
  second: string;
}

export type CardView = InfoView | MatchView | ResultView;

/** What the player tapped. */
export type CardAction = 'main' | 'second' | { bet: number };

/** "4 in a row" next to a flame, from three wins on. */
export function streakMark(streak: number): HTMLElement | null {
  if (streak < HOT_STREAK) return null;
  return h('span', { class: 'park-streak', aria: { label: `${streak} wins in a row` } }, icon(FLAME, 14), String(streak));
}

/** The badge of a rank: its step on the ladder, in its color. */
export function rankBadge(rank: number, size = 22): HTMLElement {
  const { color } = PARK_RANKS[rank];
  return h('span', { class: 'park-badge', style: `--rank: ${color}; --size: ${size}px`, aria: { hidden: 'true' } }, String(rank + 1));
}

/** How far it is to the next rank, as a bar and in words. */
export function climbBar({ rank, part, wins, botWins }: Climb): HTMLElement {
  const next = PARK_RANKS[rank + 1];
  const toGo = `${wins} ${wins === 1 ? 'win' : 'wins'} to ${next?.name}`;
  // Wins against the bot are worth less, so it takes more of them
  const way = !next ? 'Nobody is above you' : botWins === wins ? toGo : `${toGo}${botWins === null ? ', against players' : `, or ${botWins} against the bot`}`;
  return h(
    'div',
    { class: 'park-climb', style: `--rank: ${PARK_RANKS[rank].color}` },
    rankBadge(rank, 30),
    h(
      'div',
      { class: 'grow' },
      h('strong', {}, PARK_RANKS[rank].name),
      h('div', { class: 'park-bar' }, h('i', { style: `width: ${Math.round(part * 100)}%` })),
      h('span', { class: 'park-small' }, way)
    )
  );
}

interface Card<V extends CardView> {
  readonly el: HTMLElement;
  update(view: V): void;
}

type Act = (action: CardAction) => void;

/** A button that lets go of the keyboard again, so that the space bar shoots instead of pressing it once more. */
function button(cls: string, act: () => void, ...inside: (Node | string)[]): HTMLButtonElement {
  const el = h('button', { class: `ph-btn ${cls}`, on: { click: () => { el.blur(); act(); } } }, ...inside);
  return el;
}

function head(sport: Sport, court: string, right = ''): { el: HTMLElement; right: HTMLElement } {
  const note = h('span', { class: 'park-rules' }, right);
  return { el: h('header', { class: 'park-head' }, icon(BALLS[sport], 15), h('span', { class: 'grow' }, court), note), right: note };
}

const frame = (kind: string, sport: Sport, ...inside: (Node | null)[]): HTMLElement =>
  h('section', { class: `hud-card park-card ${kind} ${sport}`, aria: { live: 'polite' } }, ...inside);

/** Shows an element only while it has something to say. */
function fill(el: HTMLElement, text: string | undefined): void {
  setText(el, text ?? '');
  el.classList.toggle('hidden', !text);
}

/** Keeps the key that does the same on the button, on devices with a keyboard. */
const KEY = window.matchMedia('(pointer: coarse)').matches ? '' : 'X';

function mainButton(act: () => void): { el: HTMLButtonElement; text: HTMLElement } {
  const text = h('span', {});
  const el = button('main park-main', act, text, ...(KEY ? [h('kbd', {}, KEY)] : []));
  return { el, text };
}

function infoCard(first: InfoView, act: Act): Card<InfoView> {
  const top = head(first.sport, first.court);
  const title = h('strong', { class: 'park-title' });
  const sub = h('p', { class: 'park-sub' });
  const seconds = h('span', { class: 'park-seconds tabular' });
  const main = mainButton(() => act('main'));
  const second = button('', () => act('second'));
  const row = h('div', { class: 'park-buttons' }, main.el, second);
  return {
    el: frame('info', first.sport, top.el, h('div', { class: 'ph-row' }, h('div', { class: 'grow' }, title, sub), seconds), row),
    update: (view) => {
      setText(title, view.title);
      fill(sub, view.sub);
      fill(seconds, view.countdown === undefined ? undefined : String(view.countdown));
      setText(main.text, view.main ?? '');
      main.el.classList.toggle('hidden', !view.main);
      fill(second, view.second);
      row.classList.toggle('hidden', !view.main && !view.second);
    },
  };
}

function playerSide(view: PlayerView): { el: HTMLElement; update(view: PlayerView): void } {
  const name = h('strong', { class: 'park-name' });
  const streak = h('span', {});
  const rank = h('span', { class: 'park-rank' });
  const tick = h('span', { class: 'park-tick' }, icon(CHECK, 14));
  const el = h('div', { class: 'park-player', style: `--player: ${view.color}` }, h('div', { class: 'park-who' }, name, streak), rank, tick);
  let shown = -1;
  return {
    el,
    update: (now) => {
      setText(name, now.name);
      setText(rank, PARK_RANKS[now.rank].name);
      if (now.streak !== shown) streak.replaceChildren(...[streakMark(now.streak)].filter((mark) => mark !== null));
      shown = now.streak;
      el.classList.toggle('ready', now.ready);
    },
  };
}

function matchCard(first: MatchView, act: Act): Card<MatchView> {
  const top = head(first.sport, first.court, first.rules);
  const sides = first.players.map(playerSide);
  const stake = h('strong', { class: 'grow' });
  const note = h('span', { class: 'park-small' });
  const bets = h('div', { class: 'park-bets' });
  const ready = mainButton(() => act('main'));
  let offered = '';
  /** A new amount must not slip under a finger that is on its way to Ready. */
  let stakeSince = 0;
  let shown = -1;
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
      if (view.stake !== shown) {
        if (shown >= 0) stakeSince = performance.now();
        shown = view.stake;
      }
      ready.el.disabled = !me.ready && performance.now() - stakeSince < 700;
      ready.el.classList.toggle('done', me.ready);
      setText(ready.text, me.ready ? `Ready. Waiting for ${them.name}` : view.stake ? `Ready for ${dollars(view.stake)}` : 'Ready');
    },
  };
}

function resultCard(view: ResultView, act: Act): Card<ResultView> {
  const { won, sport, money, streak } = view;
  const main = mainButton(() => act('main'));
  const second = button('', () => act('second'), view.second);
  const note = h('p', { class: 'park-sub' });
  const el = frame(
    `result ${won === null ? 'even' : won ? 'won' : 'lost'}`,
    sport,
    h('div', { class: 'park-final' }, h('strong', { class: 'park-title grow' }, view.title), h('span', { class: 'park-score tabular' }, view.score)),
    h(
      'div',
      { class: 'park-gains' },
      money ? h('span', { class: `park-money ${money > 0 ? 'more' : 'less'} tabular` }, `${money > 0 ? '+' : '−'}${dollars(Math.abs(money))}`) : null,
      streak >= HOT_STREAK ? h('span', { class: 'park-hot' }, icon(FLAME, 17), `${streak} in a row`) : null,
      view.promoted ? h('span', { class: 'park-new' }, 'New rank') : null
    ),
    climbBar(view.climb),
    note,
    h('div', { class: 'park-buttons' }, main.el, second)
  );
  return {
    el,
    update: (now) => {
      setText(main.text, now.main);
      fill(note, now.note);
    },
  };
}

/**
 * The one card the park shows at a time, above the driving controls. It changes in place, so that a button never
 * goes away under a finger, and slides in when something new comes up.
 */
export class ParkCards {
  public readonly el = h('div', { class: 'park-cards hidden' });
  private card: { kind: string; update(view: CardView): void } | null = null;

  constructor(private readonly act: Act) {}

  /** `id` tells cards of the same kind apart, such as two results. Null takes the card away. */
  public show(view: CardView | null, id = ''): void {
    if (!view) {
      if (!this.card) return;
      this.card = null;
      this.el.classList.add('hidden');
      this.el.replaceChildren();
      return;
    }
    const kind = `${view.kind} ${view.kind === 'result' ? '' : view.court} ${id}`;
    if (this.card?.kind !== kind) {
      const card = view.kind === 'info' ? infoCard(view, this.act) : view.kind === 'match' ? matchCard(view, this.act) : resultCard(view, this.act);
      this.card = { kind, update: card.update as (view: CardView) => void };
      this.el.className = `park-cards ${view.kind}`;
      this.el.replaceChildren(card.el);
    }
    this.card.update(view);
  }

  /** Presses the main button, for the X key. False when there is none to press. */
  public press(): boolean {
    const main = this.el.querySelector<HTMLButtonElement>('.park-main:not(.hidden):not(:disabled)');
    main?.click();
    return main !== null;
  }
}

/** A short line with one thing to do about it, such as somebody calling next on the other side of town. */
export function lineCard(sport: Sport, text: string, button: { text: string; act: () => void } | null): HTMLElement {
  return h(
    'section',
    { class: `hud-card park-card line ${sport}`, aria: { live: 'polite' } },
    h('span', { class: 'park-dot' }, icon(BALLS[sport], 18)),
    h('span', { class: 'grow' }, text),
    button && h('button', { class: 'ph-btn', on: { click: button.act } }, button.text)
  );
}

/** The first time somebody walks onto a court: where to go. The arrow turns with the camera. */
export function hintCard(sport: Sport, text: string): { el: HTMLElement; turn(angle: number): void } {
  const arrow = h('span', { class: 'park-arrow' }, icon(ARROW, 24));
  let shown = 999;
  return {
    el: h('section', { class: `hud-card park-card line hint ${sport}`, aria: { live: 'polite' } }, arrow, h('span', { class: 'grow' }, text)),
    turn: (angle) => {
      const degrees = Math.round((angle * 180) / Math.PI / 5) * 5;
      if (degrees === shown) return;
      shown = degrees;
      arrow.style.transform = `rotate(${degrees}deg)`;
    },
  };
}
