import '../styles/celebrations.css';
import { CELEBRATIONS, celebration, type CelebrationId } from './celebrations';
import type { Feature, GameContext } from './context';
import { h, icon } from './dom';
import { isShortcut, isTyping } from './inputManager';
import { readChoice, saveChoice } from './savedChoice';

/** Both arms up. */
const ARMS_UP = 'M12 3.2a2 2 0 1 0 0 4 2 2 0 0 0 0-4M4.5 3.5l4 6.2h7l4-6.2M8.8 9.7v5.8L7.5 21M15.2 9.7v5.8L16.5 21M8.8 15.5h6.4';
const CHOICE = 'revere.celebration';
const OPEN_KEY = 'KeyJ';
/** The row goes away by itself when nothing is picked (s). */
const PATIENCE = 8;

/**
 * Celebrations on foot: a button, and a row with all of them. Whatever is picked there is also what the button does in a
 * game after a basket, and Q on a keyboard. How they look is in celebrations.ts.
 */
export function mountCelebrations(ctx: GameContext): Feature {
  const { player } = ctx;
  let favorite: CelebrationId | null = celebration(readChoice(CHOICE) ?? '')?.id ?? null;
  player.favoriteParty = () => favorite;

  const button = h(
    'button',
    { class: 'hud-pill party-pill hidden', title: 'Celebrate (Q, all of them with J)', aria: { label: 'Celebrate' }, on: { click: () => toggle() } },
    icon(ARMS_UP, 17)
  );
  const pick = (id: CelebrationId | null): void => {
    favorite = id;
    saveChoice(CHOICE, id ?? '');
    show();
    toggle(false);
    player.celebrate(id);
  };
  const chip = (name: string, key: string, id: CelebrationId | null): HTMLButtonElement =>
    h('button', { class: 'party-pick', on: { click: () => pick(id) } }, name, key ? h('kbd', {}, key) : '');
  const chips = new Map<CelebrationId | null, HTMLButtonElement>(CELEBRATIONS.map(({ id, name }, i) => [id, chip(name, String((i + 1) % 10), id)]));
  chips.set(null, chip('Surprise me', '', null));
  const row = h('div', { class: 'hud-card party-row hidden', aria: { label: 'Celebrations' } }, ...chips.values());
  ctx.hud.add('side', 32, button);
  ctx.hud.add('cards', 91, row);

  const show = (): void => {
    for (const [id, el] of chips) {
      el.classList.toggle('on', id === favorite);
      el.setAttribute('aria-pressed', String(id === favorite));
    }
  };
  show();

  let openFor = 0;
  let offered = false;
  const isOpen = (): boolean => !row.classList.contains('hidden');
  const toggle = (open = !isOpen()): void => {
    row.classList.toggle('hidden', !open);
    button.classList.toggle('active', open);
    openFor = 0;
  };

  window.addEventListener('keydown', (e) => {
    if (e.repeat || isShortcut(e) || isTyping(e) || !offered || ctx.input.held) return;
    const digit = /^Digit(\d)$/.exec(e.code)?.[1];
    if (e.code === OPEN_KEY) toggle();
    else if (!isOpen()) return;
    else if (digit) pick(CELEBRATIONS[(Number(digit) + 9) % 10].id);
    // The other row with numbers takes over
    else if (e.code === 'Escape' || e.code === 'KeyB' || e.code === 'KeyQ') toggle(false);
  });

  return {
    update: (dt) => {
      // In a game the button for it is with the others
      const now = player.canCelebrate && !player.match;
      if (now !== offered) {
        offered = now;
        button.classList.toggle('hidden', !now);
        if (!now) toggle(false);
      }
      if (isOpen() && (openFor += dt) > PATIENCE) toggle(false);
    },
  };
}
