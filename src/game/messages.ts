import '../styles/messages.css';
import type { Feature, GameContext } from './context';
import { h, icon } from './dom';
import type { PhoneApp } from './phone';

const BUBBLE = 'M12 4c5 0 9 3.1 9 7s-4 7-9 7c-1 0-2-.1-2.9-.4L4.5 20l1.3-3.6C4.1 15.1 3 13.2 3 11c0-3.9 4-7 9-7z';

/** How long a message stays on the screen (s). */
const STAYS = 7.5;

/** Who a message is from. */
export interface Sender {
  name: string;
  /** Their picture. */
  face: string;
}

/** One person's messages, the latest last. */
export interface Thread extends Sender {
  says: string[];
}

/** Text messages: they come up on the screen for a moment, and stay in the Messages app on the phone. */
export class Messages implements Feature {
  /** In this visit, the latest person last. */
  private readonly threads: Thread[] = [];
  private readonly app: PhoneApp;
  private note: { el: HTMLElement; left: number } | null = null;
  private unread = 0;
  /** What people wrote before this visit. */
  public before: () => Thread[] = () => [];

  constructor(private readonly ctx: GameContext) {
    this.app = ctx.phone.add({
      id: 'messages',
      name: 'Messages',
      icon: BUBBLE,
      color: 'linear-gradient(160deg, #63d471, #1f9d4c)',
      order: 20,
      onOpen: () => {
        this.unread = 0;
        this.app.badge(null);
        this.clear();
        this.refresh();
      },
    });
  }

  /** A message is on the screen right now. */
  public get showing(): boolean {
    return this.note !== null;
  }

  /** Somebody writes. `quietly` is for words that are on the screen anyway. */
  public send({ name, face }: Sender, says: string, quietly = false): void {
    const at = this.threads.findIndex((t) => t.name === name);
    const [thread] = at < 0 ? [{ name, face, says: [] as string[] }] : this.threads.splice(at, 1);
    thread.face = face;
    if (thread.says[thread.says.length - 1] !== says) thread.says.push(says);
    this.threads.push(thread);
    if (this.app.showing) return this.refresh();
    if (quietly) return;
    const { ctx } = this;
    this.app.badge(String(++this.unread));
    this.clear();
    const el = h(
      'button',
      { class: 'hud-card text-note', aria: { label: `Message from ${name}: ${says}`, live: 'polite' }, on: { click: () => ctx.phone.open('messages') } },
      h('span', { class: 'text-face', style: `background-image: url("${face}")` }, h('span', { class: 'text-mark' }, icon(BUBBLE, 11))),
      h('span', { class: 'text-body' }, h('span', { class: 'text-from' }, h('b', {}, name), h('i', {}, 'now')), h('span', {}, says))
    );
    ctx.hud.add('cards', 5, el);
    this.note = { el, left: STAYS };
    ctx.phone.buzz();
    ctx.audio.playPing();
  }

  /** Takes the message off the screen. It is still on the phone. */
  public clear(): void {
    this.note?.el.remove();
    this.note = null;
  }

  public update(dt: number): void {
    if (this.note && (this.note.left -= dt) < 0) this.clear();
  }

  private refresh(): void {
    const all = new Map<string, Thread>();
    for (const { name, face, says } of [...this.before(), ...this.threads]) {
      const known = all.get(name);
      all.delete(name);
      // What came in this visit may be the same as before, when somebody is played again
      all.set(name, { name, face, says: [...new Set([...(known?.says ?? []), ...says])] });
    }
    const people = [...all.values()].reverse();
    this.app.page.replaceChildren(
      ...people.map(({ name, face, says }) =>
        h('section', { class: 'text-thread', aria: { label: name } }, h('header', {}, h('span', { class: 'text-face', style: `background-image: url("${face}")` }), h('b', {}, name)), ...says.map((words) => h('p', { class: 'text-bubble' }, words)))
      ),
      ...(people.length ? [] : [h('p', { class: 'ph-note' }, 'Nobody has written yet. Head to a court, and somebody will.')])
    );
    this.app.page.scrollTop = 0;
  }
}
