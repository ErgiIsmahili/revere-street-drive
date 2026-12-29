import '../styles/garage.css';
import { PAINTS } from '../data/paints';
import { TUNED_TOP, TUNES } from '../data/tuning';
import { VEHICLES, vehicleInfo, type VehicleInfo } from '../data/vehicles';
import { CAR_SPECS, takesPaint, type CarModelId } from './carController';
import { dollars, h, icon } from './dom';
import { driveOf } from './drive';
import type { ProfileStore } from './profile';
import { Purse } from './purse';
import { type Words, askTuneWords, askWords, fareWords, offerFor, offerWords, seatWords, sentence, shelf, skills, tuneFor, tuneWords } from './shopRules';
import { pictureWidth } from './showroom';

export const ICONS = {
  close: 'M6 6l12 12M18 6L6 18',
  gear: 'M10.1 5.3L10.4 2.7L13.6 2.7L13.9 5.3L15.5 5.9L17.4 4.3L19.7 6.6L18.1 8.5L18.7 10.1L21.3 10.4L21.3 13.6L18.7 13.9L18.1 15.5L19.7 17.4L17.4 19.7L15.5 18.1L13.9 18.7L13.6 21.3L10.4 21.3L10.1 18.7L8.5 18.1L6.6 19.7L4.3 17.4L5.9 15.5L5.3 13.9L2.7 13.6L2.7 10.4L5.3 10.1L5.9 8.5L4.3 6.6L6.6 4.3L8.5 5.9zM9.1 12a2.9 2.9 0 1 0 5.8 0a2.9 2.9 0 1 0 -5.8 0z',
  left: 'M15 5l-7 7 7 7',
  right: 'M9 5l7 7-7 7',
  check: 'M5 12.5l4.5 4.5L19 7.5',
};

/** The best there is, which the bars are drawn against. */
const MOST = {
  fare: Math.max(...VEHICLES.map((v) => v.fare)),
  mph: TUNED_TOP,
  /** The quickest one to 60 mph, once it is tuned. */
  quick: 1 / Math.min(...VEHICLES.map((v) => skills(v, TUNES).sixty)),
  holds: Math.max(...VEHICLES.map((v) => skills(v, 0).holds)),
  boost: Math.max(...VEHICLES.map((v) => driveOf(v.id).boost?.lasts ?? 0)),
};

/** Set for players who asked their device for less motion. */
export const calm = window.matchMedia('(prefers-reduced-motion: reduce)');

const hash = (hex: number): string => `#${hex.toString(16).padStart(6, '0')}`;

const thumb = (id: CarModelId): HTMLImageElement =>
  h('img', { src: `./models/garage/thumbs/${id}.webp`, alt: '', width: 256, height: 144, decoding: 'async', draggable: false });

/** Scrolls a row so that one thing in it is in the middle. */
export function center(row: HTMLElement, el: HTMLElement, behavior: ScrollBehavior): void {
  row.scrollTo({ left: el.offsetLeft - row.offsetLeft - (row.clientWidth - el.offsetWidth) / 2, behavior });
}

/** One thing that matters about a vehicle, or a gun: in words, and as a bar with a mark where the one they have now stands. */
export class Fact {
  private readonly words = h('span', { class: 'fact-words' });
  private readonly bar = h('i');
  private readonly mark = h('b');
  /** What the next step of tuning would add. */
  private readonly more = h('u');
  public readonly el = h('div', { class: 'fact' }, this.words, h('span', { class: 'fact-bar', aria: { hidden: 'true' } }, this.more, this.bar, this.mark));

  public set(words: string, value: number, now: number, most: number, next = 0): void {
    this.more.style.transform = `scaleX(${(next / most).toFixed(3)})`;
    this.words.textContent = words;
    this.bar.style.transform = `scaleX(${(value / most).toFixed(3)})`;
    this.mark.style.left = `${((now / most) * 100).toFixed(1)}%`;
    this.el.classList.toggle('better', value > now);
  }
}

/** Looking around, asked whether they are sure, waiting for a download, or happy with a new vehicle. */
export type Step = 'look' | 'sure' | 'busy' | 'yours';

export interface GarageState {
  /** The vehicle being looked at. */
  shown: VehicleInfo;
  /** The color it is shown in, which may be one that is only being tried. Null for its own. */
  paint: number | null;
  step: Step;
  /** They were asked whether to tune it, not whether to buy it. */
  tuning: boolean;
  /** They sit in a vehicle of their own right now. */
  seated: boolean;
}

export interface GarageActions {
  look(car: CarModelId): void;
  /** To the one before (-1) or after (1). */
  go(by: number): void;
  tryOn(paint: number | null): void;
  /** The one main button. */
  act(): void;
  notNow(): void;
  tune(): void;
  settings(): void;
  close(): void;
}

/** What the Garage looks like. What happens in it is in garageMenu.ts, and the vehicle itself in showroom.ts. */
export class GaragePage {
  /** The part of the screen the vehicle stands in. */
  public readonly stage: HTMLElement;
  public readonly go: HTMLButtonElement;
  public readonly purse: Purse;
  private readonly root: HTMLElement;
  private readonly cards = new Map<CarModelId, HTMLButtonElement>();
  private readonly strip = h('div', { id: 'car-picker', class: 'garage-strip' });
  private readonly picture = h('div', { class: 'garage-picture', aria: { hidden: 'true' } });
  private readonly hello = h('p', { class: 'garage-hello hidden' });
  private readonly prev: HTMLButtonElement;
  private readonly next: HTMLButtonElement;
  private readonly name = h('h3', { class: 'garage-name' });
  private readonly price = h('span', { class: 'garage-price' });
  private readonly note = h('p', { class: 'garage-note' });
  private readonly facts = { fare: new Fact(), speed: new Fact(), takeoff: new Fact(), turns: new Fact(), boost: new Fact() };
  private readonly tune: HTMLButtonElement;
  private readonly swatches: Map<number | null, HTMLButtonElement>;
  private readonly colors: HTMLElement;
  private readonly question = h('div', { class: 'garage-question', aria: { live: 'polite' } });
  private readonly line = h('p', { class: 'garage-line', aria: { live: 'polite' } });

  constructor(
    private readonly profile: ProfileStore,
    private readonly actions: GarageActions
  ) {
    const button = (cls: string, label: string, path: string, click: () => void, size = 21): HTMLButtonElement =>
      h('button', { class: cls, title: label, aria: { label }, on: { click } }, icon(path, size));
    this.prev = button('garage-arrow prev', 'Previous vehicle', ICONS.left, () => actions.go(-1), 24);
    this.next = button('garage-arrow next', 'Next vehicle', ICONS.right, () => actions.go(1), 24);
    this.stage = h('div', { class: 'garage-stage' }, this.picture, this.hello, this.prev, this.next);
    this.purse = new Purse(profile);
    const swatch = (hex: number | null, label: string): [number | null, HTMLButtonElement] => {
      const el = h('button', { class: 'paint-swatch', title: label, aria: { label }, data: { color: hex === null ? 'factory' : hash(hex) }, on: { click: () => actions.tryOn(hex) } }, icon(ICONS.check, 18));
      if (hex !== null) el.style.setProperty('--paint', hash(hex));
      return [hex, el];
    };
    this.swatches = new Map([swatch(null, 'Its own color'), ...PAINTS.map((p) => swatch(p.color, sentence(p.name)))]);
    this.colors = h('div', { id: 'paint-picker', class: 'garage-colors' }, ...this.swatches.values());
    this.go = h('button', { id: 'garage-go', class: 'garage-go', on: { click: () => actions.act() } });

    this.tune = h('button', { id: 'garage-tune', class: 'garage-go tune', on: { click: () => actions.tune() } });

    this.root = h(
      'section',
      { id: 'garage', class: 'garage hidden', role: 'dialog', aria: { label: 'Garage' } },
      this.stage,
      h(
        'header',
        { class: 'garage-top' },
        h('h2', {}, 'Garage'),
        this.purse.el,
        button('garage-round settings', 'Settings', ICONS.gear, () => actions.settings()),
        button('garage-round close', 'Close the Garage', ICONS.close, () => actions.close())
      ),
      this.strip,
      h(
        'div',
        { class: 'garage-sheet' },
        h('div', { class: 'garage-title' }, this.name, this.price),
        this.note,
        h('div', { class: 'garage-facts' }, ...Object.values(this.facts).map((fact) => fact.el)),
        this.colors,
        this.question,
        h('div', { class: 'garage-foot' }, this.line, h('div', { class: 'garage-buttons' }, h('button', { class: 'garage-go plain', on: { click: () => actions.notNow() } }, 'Not now'), this.tune, this.go))
      )
    );
    document.getElementById('app')!.append(this.root);
    // A mouse wheel goes along the row
    this.strip.addEventListener('wheel', (e) => (this.strip.scrollLeft += e.deltaY), { passive: true });
  }

  /** `hello` is said once, over the vehicle. `flat` is for devices that only get pictures. */
  public open(hello: string, flat: boolean): void {
    this.cards.clear();
    for (const { id, name } of shelf(this.profile.me)) {
      this.cards.set(id, h('button', { class: `garage-card${CAR_SPECS[id].body.isTwoWheeler ? ' bike' : ''}`, data: { car: id }, aria: { label: name }, on: { click: () => this.actions.look(id) } }, thumb(id), h('span', { class: 'garage-tag' })));
    }
    this.strip.replaceChildren(...this.cards.values());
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

  /** The vehicle so many places before or after another, or null past the end. */
  public beside(car: CarModelId, by: number): CarModelId | null {
    const list = [...this.cards.keys()];
    return list[list.indexOf(car) + by] ?? null;
  }

  /** Where one vehicle is from another: -1 before it, 1 after it. */
  public sideOf(car: CarModelId, from: CarModelId): number {
    const list = [...this.cards.keys()];
    return Math.sign(list.indexOf(car) - list.indexOf(from));
  }

  /** Shows a vehicle's small picture, coming in from a side, until showReal(). */
  public turnTo(car: CarModelId, paint: number | null, from: number): void {
    if (from) this.hello.classList.add('hidden');
    this.root.classList.remove('real');
    const big = thumb(car);
    if (from && !calm.matches) big.animate([{ transform: `translateX(${from * 45}%)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 260, easing: 'cubic-bezier(.2,.8,.3,1)' });
    this.picture.style.setProperty('--meters', pictureWidth(CAR_SPECS[car].body).toFixed(2));
    this.picture.replaceChildren(big);
    center(this.strip, this.cards.get(car)!, from && !calm.matches ? 'smooth' : 'instant');
    center(this.colors, this.swatches.get(paint) ?? this.swatches.get(null)!, 'instant');
  }

  /** The model itself is on the turntable now. */
  public showReal(): void {
    this.root.classList.add('real');
  }

  /** Pixels a meter takes up, so that the picture is as large as the model will be. */
  public setScale(scale: number): void {
    this.picture.style.setProperty('--scale', scale.toFixed(2));
  }

  public slide(pixels: number): void {
    this.picture.style.setProperty('--slide', `${pixels.toFixed(1)}px`);
  }

  /** How far a vehicle's download is, from 0 to 1. Null when there is none. */
  public loading(car: CarModelId, part: number | null): void {
    const card = this.cards.get(car);
    card?.classList.toggle('loading', part !== null);
    card?.style.setProperty('--loaded', (part ?? 0).toFixed(3));
  }

  /** Fills the button while a download is awaited there. */
  public waiting(part: number): void {
    this.go.style.setProperty('--saved', part.toFixed(3));
  }

  /** Says something above the button, until the next render(). */
  public say(words: string, sorry = false): void {
    this.line.textContent = words;
    this.line.classList.toggle('sorry', sorry);
  }

  public render(state: GarageState): void {
    this.root.dataset.step = state.step;
    this.renderCards(state);
    this.renderVehicle(state);
    this.renderButton(state);
  }

  private renderCards({ shown, seated }: GarageState): void {
    const { me } = this.profile;
    for (const [id, el] of this.cards) {
      const { price, from } = vehicleInfo(id)!;
      const mine = this.profile.owns(id);
      el.classList.toggle('on', id === shown.id);
      el.classList.toggle('mine', mine);
      el.classList.toggle('can', !mine && !from && price <= me.cash);
      el.lastElementChild!.textContent = !mine ? (from ? 'Win it' : dollars(price)) : id === this.profile.own && seated ? 'Driving' : 'Yours';
    }
    this.prev.disabled = !this.beside(shown.id, -1);
    this.next.disabled = !this.beside(shown.id, 1);
  }

  private renderVehicle({ shown, paint, step }: GarageState): void {
    const mine = this.profile.owns(shown.id);
    this.name.textContent = shown.name;
    this.name.style.setProperty('--letters', String(shown.name.length));
    this.price.textContent = mine ? 'Yours' : shown.from ? 'Not for sale' : dollars(shown.price);
    this.price.classList.toggle('mine', mine);
    this.note.textContent = `${shown.note} · ${seatWords(shown)}`;

    const now = vehicleInfo(this.profile.own)!;
    const { fare, speed, takeoff, turns, boost } = this.facts;
    const is = skills(shown, this.profile.tuneOf(shown.id));
    const mineIs = skills(now, this.profile.tuneOf(now.id));
    const next = tuneFor(this.profile.me, shown);
    const could = next && step !== 'yours' ? skills(shown, next.tune) : null;
    const lasts = (car: VehicleInfo): number => driveOf(car.id).boost?.lasts ?? 0;
    fare.set(fareWords(shown), shown.fare, now.fare, MOST.fare);
    speed.set(is.words.speed, is.mph, mineIs.mph, MOST.mph, could?.mph);
    takeoff.set(is.words.takeoff, 1 / is.sixty, 1 / mineIs.sixty, MOST.quick, could ? 1 / could.sixty : 0);
    turns.set(is.words.turns, is.holds, mineIs.holds, MOST.holds);
    boost.set(is.words.boost, lasts(shown), lasts(now), MOST.boost);

    this.swatches.get(null)!.style.setProperty('--paint', hash(CAR_SPECS[shown.id].bodyColor));
    for (const [hex, el] of this.swatches) el.classList.toggle('active', hex === paint);
    this.colors.classList.toggle('fixed', !takesPaint(shown.id));
  }

  private renderButton({ shown, paint, step, tuning, seated }: GarageState): void {
    const { me } = this.profile;
    const { button, line, saved }: Words = offerWords(me, shown, paint);
    const { question, after } = step === 'sure' ? (tuning ? askTuneWords(me, shown) : askWords(me, shown, paint)) : { question: "It's yours", after: `The ${shown.name} is in your Garage for good.` };
    this.question.replaceChildren(...(step === 'sure' || step === 'yours' ? [h('strong', {}, question), h('span', {}, after)] : []));
    this.go.textContent = { look: button, sure: tuning ? 'Tune it' : 'Buy it', busy: 'Getting it ready', yours: 'Take it for a drive' }[step];
    this.go.disabled = step === 'busy' || (step === 'look' && saved < 1);
    this.waiting(saved);
    // Not while they try a color on, which is for sale then
    const tune = step === 'look' && offerFor(me, shown, paint).do === 'drive' ? tuneWords(me, shown) : null;
    this.tune.classList.toggle('hidden', !tune?.button);
    this.tune.textContent = tune?.button ?? '';
    this.tune.disabled = (tune?.saved ?? 1) < 1;
    this.tune.style.setProperty('--saved', (tune?.saved ?? 1).toFixed(3));
    this.say(step !== 'look' ? '' : line || tune?.line || (shown.id === this.profile.own && seated ? "You're driving this one." : ''));
  }
}
