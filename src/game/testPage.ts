import '../styles/test.css';
import { REVERE_LANDMARKS, snapToNearestRoad } from '../data/revereCity';
import type { GameContext } from './context';
import { h } from './dom';
import { stopName } from './gpsMap';
import { GpsSearch } from './gpsSearch';
import { isShortcut, isTyping } from './inputManager';
import type { PhoneApp } from './phone';
import { readProfile } from './profile';
import { forgetChoice, readChoice, saveChoice } from './savedChoice';
import { COMMANDS, runCommand, type Game } from './testCommands';

const PROMPT = 'M5 7l5 5-5 5M12.5 17.5H19.5';
/** Set on devices where the commands have been turned on. */
const ON = 'revere_test';
/** The save from before the first command, and when that was. */
const BEFORE = 'revere_before_test';
/** This many taps on the first heading in Settings turn them on, each this soon after the last (ms). */
const TAPS = 5;
const QUICK = 700;

/**
 * Commands for trying things out: money, vehicles, resets. They are not for players, so they stay out of sight until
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
  const { profile, phone, input } = ctx;
  let search: GpsSearch | null = null;
  const before = (): { save: unknown; at: number } | null => JSON.parse(readChoice(BEFORE) ?? 'null');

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
      profile.close();
      window.location.reload();
    },
    off: () => {
      forgetChoice(ON);
      window.location.reload();
    },
  };

  const box = h('input', {
    class: 'ph-input',
    placeholder: COMMANDS[0].example,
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

  // A tap only fills the command in, so that nothing is reset by mistake
  const rows = COMMANDS.map(({ example, does }) => {
    const note = h('span', {}, does);
    const row = h('button', { class: 'test-row', on: { click: () => ((box.value = example), say(''), (app.page.scrollTop = 0)) } }, h('b', {}, example), note);
    return { example, does, note, row };
  });
  const bringUp = (): void => {
    const kept = before();
    const when = kept && new Date(kept.at).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
    for (const { example, does, note } of rows) if (example === '/restore') note.textContent = when ? `Brings back your save from ${when}, before your first command.` : does;
  };

  const app = phone.add({ id: 'test', name: 'Test', icon: PROMPT, color: 'linear-gradient(160deg, #3b444e, #171c22)', order: 80, onOpen: bringUp });
  app.page.append(form, answer, h('div', { class: 'test-rows' }, ...rows.map((r) => r.row)));

  window.addEventListener('keydown', (e) => {
    if (e.key !== '/' || e.repeat || isShortcut(e) || isTyping(e) || input.held || !phone.ready) return;
    e.preventDefault();
    app.open();
    box.value = '/';
    box.focus();
  });
  return app;
}
