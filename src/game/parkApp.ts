import { HOT_STREAK, climbOf } from '../data/parkRanks';
import type { GameContext } from './context';
import { dollars, h, icon } from './dom';
import { sayDistance } from './gpsGuide';
import { climbBar, streakMark } from './parkCards';
import { BALLS } from './parkIcons';
import { courtName, type ParkCourt } from './parkSpots';
import type { PhoneApp } from './phone';

const NEAREST = 7;

export interface ParkAppDeps {
  courts: readonly ParkCourt[];
  /** Who is at a court, in a few words, and whether that is somebody. */
  whoIsAt(court: ParkCourt): { text: string; busy: boolean };
  goTo(court: ParkCourt): void;
  /** Plays the first game again, which shows how it is done. */
  again(): void;
  /** The game that is on and what forfeiting it costs, or null. */
  game(): { text: string; costs: string } | null;
  giveUp(): void;
  /** Stakes that wait for the referee's word on a game that was cut off. */
  waiting(): { stake: number; name: string }[];
}

/** The Park app: how good the player is, and the courts nearby with who is there. */
export function mountParkApp(ctx: GameContext, deps: ParkAppDeps): { app: PhoneApp; refresh(): void } {
  const app = ctx.phone.add({
    id: 'park',
    name: 'Park',
    icon: BALLS.basketball,
    color: 'linear-gradient(150deg, #ffb35c, #d9541e)',
    order: 50,
    onOpen: () => {
      shown = '';
      refresh();
    },
  });
  /** What the page is showing, to leave it alone while nothing changes. */
  let shown = '';

  const record = (name: string, { won, lost, streak, bestStreak }: { won: number; lost: number; streak: number; bestStreak: number }) =>
    h(
      'div',
      { class: 'ph-card' },
      h('span', { class: 'park-small' }, name),
      h('strong', {}, `${won} – ${lost} `, streakMark(streak)),
      h('span', { class: 'park-small' }, bestStreak >= HOT_STREAK ? `Best streak ${bestStreak}` : 'Won and lost')
    );

  const courtRow = (court: ParkCourt, far: number) => {
    const { text, busy } = deps.whoIsAt(court);
    return h(
      'div',
      { class: `park-court for-${court.sport}${busy ? ' busy' : ''}` },
      icon(BALLS[court.sport], 20),
      h('div', {}, h('strong', {}, courtName(court)), h('span', {}, `${sayDistance(far)} · ${text}`)),
      h('button', { class: 'ph-btn', aria: { label: `Set the GPS to ${courtName(court)}` }, on: { click: () => deps.goTo(court) } }, 'GPS')
    );
  };

  const gameCard = (): HTMLElement | null => {
    const game = deps.game();
    if (!game) return null;
    let sure = !game.costs;
    const quit = h('button', { class: 'ph-btn danger', on: { click: () => (sure ? deps.giveUp() : ask()) } }, sure ? 'Stop' : 'Forfeit');
    const ask = () => {
      sure = true;
      quit.textContent = `Really? Then ${game.costs}`;
    };
    return h('div', { class: 'ph-card' }, h('p', {}, h('strong', {}, game.text)), quit);
  };

  const refresh = () => {
    if (!app.showing) return;
    const { x, z } = ctx.focus();
    const { me } = ctx.profile;
    const near = deps.courts
      .map((court) => ({ court, far: Math.hypot(court.x - x, court.z - z) }))
      .sort((a, b) => a.far - b.far)
      .slice(0, NEAREST);
    const waiting = deps.waiting();
    const now = JSON.stringify([
      me.hoops,
      me.tennis,
      deps.game()?.text,
      waiting,
      near.map(({ court, far }) => [court.key, sayDistance(far), deps.whoIsAt(court).text]),
    ]);
    if (now === shown) return;
    shown = now;
    const { scrollTop } = app.page;
    app.page.replaceChildren(
      ...[
        gameCard(),
        ...waiting.map(({ stake, name }) => h('p', { class: 'ph-card ph-note' }, `${dollars(stake)} is waiting until the room can say who won against ${name}.`)),
        h('div', { class: 'ph-card' }, climbBar(climbOf(me))),
        h('div', { class: 'park-record' }, record('Basketball', me.hoops), record('Tennis', me.tennis)),
        h('div', { class: 'ph-label' }, 'Courts near you'),
        h('div', {}, ...near.map(({ court, far }) => courtRow(court, far))),
        h('p', { class: 'ph-note' }, 'Step on the light next to a court to play.'),
        !deps.game() && h('button', { class: 'ph-btn wide', on: { click: () => deps.again() } }, 'Play the first game again'),
      ].filter((el) => el !== null && el !== false)
    );
    app.page.scrollTop = scrollTop;
  };
  return { app, refresh };
}
