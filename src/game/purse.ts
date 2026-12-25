import '../styles/purse.css';
import { dollars, h } from './dom';
import { setText } from './frameSavers';
import type { ProfileStore } from './profile';
import { MoneyLine } from './shopRules';

/** Seconds the amount takes to count to the new one. */
const COUNTING = 0.9;
/** Seconds it stays on screen what the money was for. Changes in that time join the line. */
const SAYING = 3.6;

/**
 * The player's money: an amount that counts up or down to the new one, and under it for a moment what for.
 * Both the pill on the road and the top of the Garage show one.
 */
export class Purse {
  public readonly el: HTMLElement;
  private readonly amount = h('span');
  /** Invisible, and as wide as the longer amount while it counts, so that nothing moves while the digits do. */
  private readonly widest = h('span', { class: 'purse-widest', aria: { hidden: 'true' } });
  private readonly news = h('span', { class: 'purse-news' });
  private readonly line = new MoneyLine();
  private from: number;
  private to: number;
  private counted = COUNTING;
  private left = 0;

  /** `onTap` makes it a button. */
  constructor(profile: ProfileStore, onTap?: () => void) {
    const parts = [h('span', { class: 'purse-amount' }, this.widest, this.amount), h('span', { class: 'purse-room', aria: { live: 'polite' } }, this.news)];
    this.el = onTap ? h('button', { class: 'purse', title: 'Garage', on: { click: onTap } }, ...parts) : h('div', { class: 'purse' }, ...parts);
    this.from = this.to = profile.me.cash;
    this.write(this.to);
    setText(this.widest, dollars(this.to));
    profile.on(({ profile: { cash }, changed, money }) => {
      if (!changed.has('cash')) return;
      this.from = money ? this.shown() : cash;
      this.to = cash;
      this.counted = 0;
      setText(this.widest, dollars(Math.max(this.from, cash)));
      if (!money) return;
      setText(this.news, this.line.add(money.amount, money.why));
      this.el.classList.toggle('out', money.amount < 0);
      this.el.classList.add('saying');
      this.left = SAYING;
    });
  }

  public update(dt: number): void {
    if (this.counted < COUNTING) {
      this.counted += dt;
      this.write(this.shown());
      if (this.counted >= COUNTING) setText(this.widest, dollars(this.to));
    }
    if (this.left > 0) {
      this.left -= dt;
      if (this.left <= 0) {
        this.line.end();
        this.el.classList.remove('saying');
      }
    }
  }

  private shown(): number {
    const part = Math.min(1, this.counted / COUNTING);
    return Math.round(this.to + (this.from - this.to) * (1 - part) ** 3);
  }

  private write(cash: number): void {
    setText(this.amount, dollars(cash));
  }
}
