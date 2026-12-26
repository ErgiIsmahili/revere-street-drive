import { Vector3 } from 'three';
import { EmotePace } from '../net/emotes';
import { EMOTES, type EmoteId, type PlayerId } from '../net/protocol';
import type { GameContext } from './context';
import { h, icon } from './dom';
import { setText } from './frameSavers';
import { isShortcut, isTyping } from './inputManager';

const BUBBLE = 'M4.5 4.5h15A1.5 1.5 0 0 1 21 6v9.5a1.5 1.5 0 0 1-1.5 1.5H12l-4.5 4v-4h-3A1.5 1.5 0 0 1 3 15.5V6a1.5 1.5 0 0 1 1.5-1.5z';
/** The row goes away by itself when nothing is picked (s). */
const PATIENCE = 8;
/** Further away than this, nobody can read what is over a head (m). */
const READABLE = 70;

/** The button for quick words, the row it opens, and what the others say. */
export function mountEmotes(ctx: GameContext): { changed(): void; update(dt: number): void } {
  const { room } = ctx;
  const count = h('span', { class: 'tabular' });
  const button = h(
    'button',
    { class: 'hud-pill friends-pill hidden', title: 'Say something (B)', on: { click: () => toggle() } },
    icon(BUBBLE, 16),
    count,
    h('span', { class: 'friends-light' })
  );
  const picks = EMOTES.map(({ id, text }, i) => h('button', { class: 'friends-emote', on: { click: () => say(id) } }, text, h('kbd', {}, String((i + 1) % 10))));
  const row = h('div', { class: 'hud-card friends-emotes hidden', aria: { label: 'Say something' } }, ...picks);
  ctx.hud.add('side', 30, button);
  ctx.hud.add('cards', 90, row);

  const pace = new EmotePace();
  let openFor = 0;
  const isOpen = (): boolean => !row.classList.contains('hidden');
  const toggle = (open = !isOpen()): void => {
    row.classList.toggle('hidden', !open);
    button.classList.toggle('active', open);
    openFor = 0;
  };

  const say = (id: EmoteId): void => {
    toggle(false);
    if (room.state !== 'online') return ctx.toast('No connection right now', 1.8);
    if (!pace.take(performance.now() / 1000)) return ctx.toast('Give them a second to read it', 1.8);
    room.send({ part: 'emote', type: 'say', id });
    ctx.others.say(room.me, EMOTES.find((e) => e.id === id)!.text);
  };

  room.on('emote', (msg, from) => {
    const text = EMOTES.find((e) => e.id === msg.id)?.text;
    const who = room.others.get(String(msg.by));
    if (from !== null || !text || !who) return;
    ctx.others.say(who.id, text);
    if (!inSight(ctx, who.id)) ctx.toast(`${who.card.name}: ${text}`, 2.6);
  });

  window.addEventListener('keydown', (e) => {
    if (e.repeat || isShortcut(e) || isTyping(e) || button.classList.contains('hidden') || ctx.input.held) return;
    const digit = /^Digit(\d)$/.exec(e.code)?.[1];
    if (e.code === 'KeyB') toggle();
    // J opens the row of celebrations, which has the same digits
    else if ((e.code === 'Escape' || e.code === 'KeyJ') && isOpen()) toggle(false);
    else if (digit && isOpen()) say(EMOTES[(Number(digit) + 9) % 10].id);
  });

  return {
    changed: () => {
      const { size } = room.others;
      const shown = size > 0 && (room.state === 'online' || room.state === 'lost');
      button.classList.toggle('hidden', !shown);
      button.classList.toggle('lost', room.state === 'lost');
      setText(count, String(size + 1));
      button.setAttribute('aria-label', `Say something to the ${size} other${size === 1 ? '' : 's'} here`);
      if (!shown) toggle(false);
    },
    update: (dt) => {
      if (isOpen() && (openFor += dt) > PATIENCE) toggle(false);
    },
  };
}

const spot = new Vector3();

/** Whether the player can see what is over somebody's head right now. */
function inSight(ctx: GameContext, id: PlayerId): boolean {
  const at = ctx.others.positionOf(id);
  if (!at) return false;
  spot.set(at.x, at.y + 2.4, at.z);
  if (spot.distanceTo(ctx.camera.position) > READABLE) return false;
  spot.project(ctx.camera);
  return spot.z < 1 && Math.abs(spot.x) < 0.95 && Math.abs(spot.y) < 0.95;
}
