import '../styles/garage.css';
import '../styles/armory.css';
import { GUNS, gunInfo, type GunId, type GunInfo } from '../data/guns';
import { GUN_FACTS, askGun, gunWords } from './armoryRules';
import { dollars, h, icon } from './dom';
import { Fact, ICONS, calm, center } from './garagePage';
import { pictureOf } from './gunPicture';
import type { ProfileStore } from './profile';
import { Purse } from './purse';

/** The best there is of everything, which the bars are drawn against. */
const MOST = GUN_FACTS.map(({ value }) => Math.max(...GUNS.map(value)));

export interface ArmoryState {
  /** The gun being looked at. */
  shown: GunInfo;
  /** Looking around, asked whether they are sure, or happy with a new one. */
  step: 'look' | 'sure' | 'yours';
  /** Why it cannot be taken out right here, or null. */
  whyNot: string | null;
  /** How to take it out later, in words. */
  how: string;
}

/** What the main button and the one beside it do. */
export type Deed = 'take' | 'carry' | 'range' | 'buy' | 'no';

export function deedsFor(profile: ProfileStore, { shown, step, whyNot }: ArmoryState): { main: Deed; beside: Deed | null } {
  if (step === 'sure') return { main: 'buy', beside: 'no' };
  if (!profile.has(shown.id)) return { main: 'buy', beside: null };
  if (!whyNot) return { main: 'take', beside: 'range' };
  return profile.me.gun === shown.id ? { main: 'range', beside: null } : { main: 'carry', beside: 'range' };
}
const SAYS: Readonly<Record<Deed, string>> = { take: 'Take it out', carry: 'Carry this one', range: 'To the range', buy: 'Buy it', no: 'Not now' };

export interface ArmoryActions {
  look(gun: GunId): void;
  /** To the one before (-1) or after (1). */
  go(by: number): void;
  act(): void;
  beside(): void;
  close(): void;
}

/** What the Armory looks like: the Garage's page (garagePage.ts) with guns in it. What happens in it is in armory.ts, and the gun itself in gunRoom.ts. */
export class ArmoryPage {
  /** The part of the screen the gun hangs in. */
  public readonly stage: HTMLElement;
  public readonly go: HTMLButtonElement;
  public readonly purse: Purse;
  private readonly root: HTMLElement;
  private readonly cards: Map<GunId, HTMLButtonElement>;
  private readonly strip: HTMLElement;
  /** There until the gun itself is, and all there is on devices that only get pictures. */
  private readonly picture = h('div', { class: 'armory-picture', aria: { hidden: 'true' } });
  private readonly hello = h('p', { class: 'garage-hello hidden' });
  private readonly prev: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly name = h('h3', { class: 'garage-name' });
  private readonly price = h('span', { class: 'garage-price' });
  private readonly note = h('p', { class: 'garage-note' });
  private readonly facts = GUN_FACTS.map(() => new Fact());
  private readonly question = h('div', { class: 'garage-question', aria: { live: 'polite' } });
  private readonly line = h('p', { class: 'garage-line', aria: { live: 'polite' } });
  private readonly beside: HTMLButtonElement;

  constructor(
    private readonly profile: ProfileStore,
    actions: ArmoryActions
  ) {
    const button = (cls: string, label: string, path: string, click: () => void, size = 21): HTMLButtonElement =>
      h('button', { class: cls, title: label, aria: { label }, on: { click } }, icon(path, size));
    this.prev = button('garage-arrow prev', 'Previous gun', ICONS.left, () => actions.go(-1), 24);
    this.next = button('garage-arrow next', 'Next gun', ICONS.right, () => actions.go(1), 24);
    this.stage = h('div', { class: 'garage-stage' }, this.picture, this.hello, this.prev, this.next);
    this.purse = new Purse(profile);
    this.cards = new Map(
      GUNS.map(({ id, name }) => [id, h('button', { class: 'garage-card gun', data: { gun: id }, aria: { label: name }, on: { click: () => actions.look(id) } }, pictureOf(id), h('span', { class: 'garage-tag' }))])
    );
    this.strip = h('div', { class: 'garage-strip' }, ...this.cards.values());
    this.go = h('button', { id: 'armory-go', class: 'garage-go', on: { click: () => actions.act() } });
    this.beside = h('button', { class: 'garage-go plain', on: { click: () => actions.beside() } });
    this.root = h(
      'section',
      { id: 'armory', class: 'garage armory hidden', role: 'dialog', aria: { label: 'Armory' } },
      this.stage,
      h('header', { class: 'garage-top' }, h('h2', {}, 'Armory'), this.purse.el, button('garage-round close', 'Close the Armory', ICONS.close, () => actions.close())),
      this.strip,
      h(
        'div',
        { class: 'garage-sheet' },
        h('div', { class: 'garage-title' }, this.name, this.price),
        this.note,
        h('div', { class: 'garage-facts' }, ...this.facts.map((f) => f.el)),
        this.question,
        h('div', { class: 'garage-foot' }, this.line, h('div', { class: 'garage-buttons' }, this.beside, this.go))
      )
    );
    document.getElementById('app')!.append(this.root);
  }

  /** `hello` is said once, over the gun. `flat` is for devices that only get pictures. */
  public open(hello: string, flat: boolean): void {
    this.hello.textContent = hello;
    this.hello.classList.toggle('hidden', !hello);
    this.root.classList.toggle('flat', flat);
    this.root.classList.remove('hidden');
    document.body.classList.add('in-garage');
  }

  public close(): void {
    this.root.classList.add('hidden');
    document.body.classList.remove('in-garage');
  }

  /** Brings a gun up, from the left (-1), from the right (1) or without coming from anywhere. */
  public turnTo(id: GunId, from: number): void {
    if (from) this.hello.classList.add('hidden');
    this.root.classList.remove('real');
    const big = pictureOf(id);
    if (from && !calm.matches) big.animate([{ transform: `translateX(${from * 45}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.8,.3,1)' });
    this.picture.replaceChildren(big);
    center(this.strip, this.cards.get(id)!, from && !calm.matches ? 'smooth' : 'instant');
  }

  /** The gun itself hangs there now. */
  public showReal(): void {
    this.root.classList.add('real');
  }

  /** How wide the picture has to be so that it is as large as the gun will be. */
  public setPixels(pixels: number): void {
    this.picture.style.setProperty('--pixels', `${pixels.toFixed(0)}px`);
  }

  /** How far a gun's download is, from 0 to 1. Null when there is none. */
  public loading(gun: GunId, part: number | null): void {
    const card = this.cards.get(gun);
    card?.classList.toggle('loading', part !== null);
    card?.style.setProperty('--loaded', (part ?? 0).toFixed(3));
  }

  public slide(pixels: number): void {
    this.picture.style.setProperty('--slide', `${pixels.toFixed(1)}px`);
  }

  /** Says something above the button, until the next render(). */
  public say(words: string, sorry = false): void {
    this.line.textContent = words;
    this.line.classList.toggle('sorry', sorry);
  }

  public render(state: ArmoryState): void {
    const { shown, step, how } = state;
    const { me } = this.profile;
    this.root.dataset.step = step;
    for (const [id, el] of this.cards) {
      const { price } = gunInfo(id)!;
      const mine = this.profile.has(id);
      el.classList.toggle('on', id === shown.id);
      el.classList.toggle('mine', mine);
      el.classList.toggle('can', !mine && price <= me.cash);
      el.lastElementChild!.textContent = !mine ? dollars(price) : id === me.gun ? 'In hand' : 'Yours';
    }
    this.prev.disabled = shown === GUNS[0];
    this.next.disabled = shown === GUNS[GUNS.length - 1];

    const mine = this.profile.has(shown.id);
    this.name.textContent = shown.name;
    this.price.textContent = mine ? 'Yours' : dollars(shown.price);
    this.price.classList.toggle('mine', mine);
    this.note.textContent = shown.note;
    const now = me.gun && gunInfo(me.gun);
    this.root.classList.toggle('unarmed', !now);
    GUN_FACTS.forEach(({ value, words }, i) => this.facts[i].set(words(shown), value(shown), now ? value(now) : 0, MOST[i]));

    const { button, line, saved } = gunWords(me, shown);
    const { question, after } = step === 'yours' ? { question: `The ${shown.name} is yours`, after: how } : askGun(me, shown);
    this.question.replaceChildren(...(step === 'look' ? [] : [h('strong', {}, question), h('span', {}, after)]));
    const deeds = deedsFor(this.profile, state);
    this.go.textContent = deeds.main === 'buy' && step === 'look' ? button : SAYS[deeds.main];
    this.go.disabled = step === 'look' && saved < 1;
    this.go.style.setProperty('--saved', saved.toFixed(3));
    this.beside.textContent = deeds.beside ? SAYS[deeds.beside] : '';
    this.root.classList.toggle('two', deeds.beside !== null);
    this.say(step === 'look' ? line : '');
  }
}
