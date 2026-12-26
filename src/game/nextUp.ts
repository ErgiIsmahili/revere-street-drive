import type { GameContext } from './context';
import { h } from './dom';

/** Stays up for this long, or until they drive off this far (s, m). */
const STAYS = { seconds: 60, meters: 60 };

/** Something to do next, and how to get there. */
export interface NextRow {
  picture: HTMLElement;
  title: string;
  sub: string;
  go(): void;
}

/** The round picture of somebody, as in a message from them. */
export const faceOf = (url: string): HTMLElement => h('span', { class: 'next-face', style: `background-image: url("${url}")` });

/** A card with what there is to do next, above the controls for a while. The next one takes its place. */
export class NextUp {
  private card: { el: HTMLElement; left: number; x: number; z: number; closed(): void } | null = null;

  constructor(private readonly ctx: GameContext) {}

  public show(title: string, rows: readonly NextRow[], closed: () => void = () => {}): void {
    this.close();
    const row = ({ picture, title: name, sub, go }: NextRow) =>
      h('button', { class: 'next-row', on: { click: () => (this.close(), go()) } }, picture, h('span', { class: 'grow' }, h('b', {}, name), h('span', {}, sub)));
    const el = h(
      'section',
      { class: 'hud-card next-up', aria: { label: title } },
      h('header', {}, title, h('button', { class: 'next-close', aria: { label: 'Close' }, on: { click: () => this.close() } }, '×')),
      ...rows.map(row)
    );
    this.ctx.hud.add('cards', 10, el);
    const { x, z } = this.ctx.focus();
    this.card = { el, left: STAYS.seconds, x, z, closed };
  }

  public get open(): boolean {
    return this.card !== null;
  }

  public close(): void {
    const { card } = this;
    this.card = null;
    card?.el.remove();
    card?.closed();
  }

  /** Every frame. */
  public update(dt: number): void {
    const { card } = this;
    if (!card) return;
    const { x, z } = this.ctx.focus();
    card.left -= dt;
    if (card.left < 0 || Math.hypot(x - card.x, z - card.z) > STAYS.meters) this.close();
  }
}
