import '../styles/hud.css';
import { h } from './dom';

/**
 * Where the parts of the game put things on screen, so that they line up instead of covering each other.
 *
 * `side` is for small things that stay up, such as the player's money. `cards` is for things that want an
 * answer or say what to do next, such as a ride request: they sit above the driving controls, where a
 * thumb reaches them, and cover the road, so keep them small and take them away soon.
 *
 * Elements can use the classes `hud-pill` and `hud-card` from src/styles/hud.css, and the buttons from
 * src/styles/phone.css.
 */
export class Hud {
  private readonly stacks = {
    side: h('div', { id: 'hud-side', class: 'hud-side' }),
    cards: h('div', { id: 'hud-cards', class: 'hud-cards' }),
  };

  /** The game is on screen, and nothing covers it like the loading film does. */
  public visible = false;

  constructor() {
    this.setVisible(false);
    document.getElementById('app')!.append(this.stacks.side, this.stacks.cards);
  }

  /** Lower `order` comes first. Take the element off with its own remove(), or hide it with the class `hidden`. */
  public add(where: 'side' | 'cards', order: number, el: HTMLElement): void {
    el.style.order = String(order);
    this.stacks[where].append(el);
  }

  /** Hidden until the game is on screen. */
  public setVisible(visible: boolean): void {
    this.visible = visible;
    for (const stack of Object.values(this.stacks)) stack.classList.toggle('hidden', !visible);
  }
}
