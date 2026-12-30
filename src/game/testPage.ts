import '../styles/test.css';
import { REVERE_LANDMARKS, snapToNearestRoad } from '../data/revereCity';
import { vehicleInfo } from '../data/vehicles';
import type { GameContext } from './context';
import { h } from './dom';
import { stopName } from './gpsMap';
import { GpsSearch } from './gpsSearch';
import { isShortcut, isTyping } from './inputManager';
import type { PhoneApp } from './phone';
import { readProfile } from './profile';
import { forgetChoice, readChoice, saveChoice } from './savedChoice';
import { GROUPS, runCommand, type Game } from './testCommands';

const PROMPT = 'M5 7l5 5-5 5M12.5 17.5H19.5';
/** Set on devices where the commands have been turned on. */
const ON = 'revere_test';
/** The save from before the first command, and when that was. */
const BEFORE = 'revere_before_test';
/** Set on devices where guns have been turned on. main.ts reads it. */
export const GUNS_ON = 'revere_guns';
/** This many taps on the first heading in Settings turn them on, each this soon after the last (ms). */
const TAPS = 5;
const QUICK = 700;

/**
 * Commands for trying things out: guns, money, vehicles, the weather, resets. They are not for players, so they stay out of sight until
 * somebody taps "Driving" in Settings five times. Then they are an app on the phone, and the / key opens it.
 */
export function mountTestPage(ctx: GameContext, startOver: () => void): void {
  let app: PhoneApp | null = null;
  const turnOn = (): PhoneApp => (app ??= testApp(ctx, startOver));
  if (readChoice(ON)) turnOn();

  let taps = 0;
  let last = 0;
  document.querySelector('#settings h3')!.addEventListener('click', () => {
    const now = performance.now();
    taps = now - last < QUICK ? taps + 1 : 1;
    last = now;
    if (taps < TAPS) return;
    taps = 0;
    saveChoice(ON, '1');
    turnOn().open();
  });
}

function testApp(ctx: GameContext, startOver: () => void): PhoneApp {
  const { profile, phone, input, car, tools } = ctx;
  const meter = new Meter();
  let search: GpsSearch | null = null;
  const before = (): { save: unknown; at: number } | null => JSON.parse(readChoice(BEFORE) ?? 'null');

  const startAgain = (): void => {
    profile.close();
    window.location.reload();
  };

  const game: Game = {
    profile,
    whyStay: ctx.whyStay,
    go: (text) => {
      const { x, z } = ctx.focus();
      const place = (search ??= new GpsSearch()).find(text, x, z, 1)[0];
      if (!place) return null;
      const lot = place.kind === 'stop' && REVERE_LANDMARKS.find((lm) => stopName(lm) === place.name)?.stand;
      ctx.jumpTo(lot || snapToNearestRoad(place.x, place.z));
      return place.name;
    },
    toRange: () => ctx.guns?.toRange(false),
    getIn: () => {
      const { x, z, on } = ctx.focus();
      if (on !== 'car') ctx.jumpTo(snapToNearestRoad(x, z));
    },
    isOn: (what) => ({ guns: () => Boolean(ctx.guns), ammo: () => ctx.guns?.endless === true, boost: () => car.boost.endless, fps: () => meter.on })[what](),
    turn: (what, on) => {
      if (what === 'boost') car.boost.endless = on;
      else if (what === 'fps') meter.turn(on);
      else if (what === 'ammo') ctx.guns!.endless = on;
      else if (on) {
        saveChoice(GUNS_ON, '1');
        tools.startGuns();
      } else {
        // They are in too many places to be taken out of a running game
        const were = Boolean(ctx.guns);
        forgetChoice(GUNS_ON);
        if (were) window.setTimeout(startAgain, READ_MS);
      }
    },
    time: (to) => tools.sky.pickTime(to),
    weather: (to) => tools.sky.pickWeather(to),
    season: (to) => tools.sky.pickSeason(to),
    where: () => {
      const { x, z, heading, on } = ctx.focus();
      const degrees = Math.round(((((heading * 180) / Math.PI) % 360) + 360) % 360);
      return `${snapToNearestRoad(x, z).roadName}, x ${x.toFixed(1)}, z ${z.toFixed(1)}, looking ${degrees}°, ${on === 'car' ? `in the ${vehicleInfo(car.getModelId())?.name ?? 'car'}` : on === 'foot' ? 'on foot' : on}.`;
    },
    clean: () => {
      phone.close();
      ctx.toast('Tap the screen to bring everything back.', CLEAN_AFTER_MS / 1000);
      window.setTimeout(cleanScreen, CLEAN_AFTER_MS);
    },
    startOver,
    before: () => {
      const kept = before();
      return kept && readProfile(kept.save);
    },
    keep: () => {
      if (!before()) saveChoice(BEFORE, JSON.stringify({ save: profile.me, at: Date.now() }));
    },
    restore: () => {
      profile.replace(before()!.save);
      forgetChoice(BEFORE);
      startAgain();
    },
    off: () => {
      forgetChoice(ON);
      window.location.reload();
    },
  };

  const box = h('input', {
    class: 'ph-input',
    placeholder: '/guns on',
    autocomplete: 'off',
    autocapitalize: 'off',
    spellcheck: false,
    enterKeyHint: 'go',
    aria: { label: 'Command' },
  });
  box.setAttribute('autocorrect', 'off');
  const answer = h('p', { class: 'test-answer', aria: { live: 'polite' } });
  const say = (text: string, ok = true): void => {
    answer.textContent = text;
    answer.classList.toggle('no', !ok);
  };
  const form = h(
    'form',
    {
      class: 'ph-row',
      on: {
        submit: (e: Event) => {
          e.preventDefault();
          const { text, ok } = runCommand(box.value, game);
          say(text, ok);
          if (ok) box.value = '';
          app.page.scrollTop = 0;
          bringUp();
        },
      },
    },
    h('div', { class: 'grow' }, box),
    h('button', { class: 'ph-btn main', type: 'submit' }, 'Run')
  );

  // A tap only fills the command in, so that nothing is reset by mistake. What is on can be turned off that way
  const rows = GROUPS.map(({ title, list }) => ({
    title,
    list: list.map(({ example, does, turns, undoes }) => {
      const [name, note] = [h('b', {}, example), h('span', {}, does)];
      const row = h('button', { class: 'test-row', on: { click: () => ((box.value = name.textContent!), say(''), (app.page.scrollTop = 0)) } }, name, note);
      return { example, does, turns, undoes, name, note, row };
    }),
  }));
  const bringUp = (): void => {
    const kept = before();
    const when = kept && new Date(kept.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    for (const { example, does, turns, undoes, name, note, row } of rows.flatMap((g) => g.list)) {
      if (example === '/restore') note.textContent = when ? `Brings back your save from ${when}, before your first command.` : does;
      if (!turns) continue;
      const on = game.isOn(turns);
      name.textContent = on ? example.replace(/on$/, 'off') : example;
      note.textContent = on ? undoes! : does;
      row.classList.toggle('on', on);
    }
  };

  const app = phone.add({ id: 'test', name: 'Test', icon: PROMPT, color: 'linear-gradient(160deg, #3b444e, #171c22)', order: 80, onOpen: bringUp });
  app.page.append(form, answer, ...rows.flatMap(({ title, list }) => [h('h3', { class: 'test-title' }, title), h('div', { class: 'test-rows' }, ...list.map((r) => r.row))]));

  window.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.repeat || isShortcut(e) || isTyping(e) || input.held || !phone.ready) return;
    e.preventDefault();
    app.open();
    box.value = '/';
    box.focus();
  });
  return app;
}

/** So long an answer can be read before the game starts again, and the hint before everything is hidden (ms). */
const READ_MS = 1600;
const CLEAN_AFTER_MS = 2200;

/** Only the picture, for a photo or a video, until somebody taps it. The keys go on working. */
function cleanScreen(): void {
  const { classList } = document.body;
  classList.add('clean-screen');
  const back = (e: Event): void => {
    if (e instanceof KeyboardEvent && e.key !== 'Escape' && e.key !== '/') return;
    classList.remove('clean-screen');
    window.removeEventListener('pointerdown', back, true);
    window.removeEventListener('keydown', back, true);
  };
  window.addEventListener('pointerdown', back, true);
  window.addEventListener('keydown', back, true);
}

/** How many pictures a second the game draws, and how long the slowest one took, twice a second. */
class Meter {
  private readonly el = h('div', { class: 'test-fps hidden', aria: { hidden: 'true' } });
  private since = 0;
  private last = 0;
  private count = 0;
  private slowest = 0;

  constructor() {
    document.getElementById('app')!.append(this.el);
  }

  public get on(): boolean {
    return !this.el.classList.contains('hidden');
  }

  public turn(on: boolean): void {
    if (on === this.on) return;
    this.el.classList.toggle('hidden', !on);
    this.el.textContent = '';
    this.since = this.last = this.count = this.slowest = 0;
    if (on) requestAnimationFrame(this.tick);
  }

  private readonly tick = (now: number): void => {
    if (!this.on) return;
    requestAnimationFrame(this.tick);
    this.since ||= now;
    if (this.last) this.slowest = Math.max(this.slowest, now - this.last);
    this.last = now;
    this.count++;
    if (now - this.since < 500) return;
    this.el.textContent = `${Math.round((this.count * 1000) / (now - this.since))} fps, slowest ${Math.round(this.slowest)} ms`;
    [this.since, this.count, this.slowest] = [now, 0, 0];
  };
}
