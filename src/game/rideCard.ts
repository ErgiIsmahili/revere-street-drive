import { dollars, h, icon } from './dom';
import { setText } from './frameSavers';
import { sayDistance } from './gpsGuide';
import { LANTERN } from './rideMarks';
import { ANSWER, type RideShift } from './rideShift';

const CHEVRON = 'M9 5l7 7-7 7';
/** Seconds the receipt stays up, unless the next request comes first. */
export const RECEIPT = 6.5;

/** What whoever shows the player around puts on the card. */
export interface Coach {
  /** A line of advice, in place of what the card would say. */
  advice: string;
  /** A clock in place of the fare: what it is for, and the time. */
  clock: readonly [label: string, time: string] | null;
  /** A way out of the ride, there the whole time. */
  skip: (() => void) | null;
}

/** "Rosa" or "Rosa + 2" */
export const partyName = (name: string, size: number): string => (size > 1 ? `${name} + ${size - 1}` : name);

/** "the library" in the middle of a sentence. */
export const midSentence = (place: string): string => place.replace(/^The /, 'the ');

/** The small card above the driving controls: a request to answer, who is next, what they say, and what they paid. */
export class RideCard {
  public readonly el: HTMLElement;
  public readonly coach: Coach = { advice: '', clock: null, skip: null };
  private readonly name = h('b', { class: 'ride-name' });
  private readonly where = h('span', { class: 'ride-where' });
  private readonly facts = h('span', { class: 'ride-facts' });
  private readonly label = h('span', { class: 'ride-label' });
  private readonly pay = h('b', { class: 'ride-pay' });
  private readonly timer = h('i');
  private readonly clock: HTMLElement;
  private readonly pass: HTMLButtonElement;
  private shown = '';
  private receiptLeft = 0;
  private age = 0;

  constructor(
    private readonly shift: RideShift,
    open: () => void,
    /** Whether to name the keys on the buttons. */
    private readonly keys: boolean
  ) {
    this.pass = h('button', { class: 'ph-btn', on: { click: () => (this.coach.skip ? this.coach.skip() : shift.pass()) } });
    this.clock = h('div', { class: 'ride-timer' }, this.timer);
    this.el = h(
      'section',
      { class: 'hud-card ride-card hidden', aria: { live: 'polite', label: 'Midnight Ride' } },
      h(
        'div',
        { class: 'ride-row' },
        h(
          'button',
          { class: 'ride-top', aria: { label: 'Open Midnight Ride' }, on: { click: open } },
          h('span', { class: 'ride-badge' }, icon(LANTERN, 24)),
          h('span', { class: 'ride-words' }, this.name, this.where, this.facts),
          h('span', { class: 'ride-sum' }, this.label, this.pay),
          h('span', { class: 'ride-more' }, icon(CHEVRON, 18))
        ),
        h('button', { class: 'ph-btn ride-skip', on: { click: () => this.coach.skip?.() } }, 'Skip')
      ),
      this.clock,
      h('div', { class: 'ride-answers' }, this.pass, h('button', { class: 'ph-btn main', on: { click: () => shift.accept() } }, 'Accept', keys && h('kbd', {}, 'Y')))
    );
  }

  public update(dt: number): void {
    const { shift, coach } = this;
    const { stage, receipt } = shift;
    if (this.shown === 'receipt' && stage !== 'offer') {
      if ((this.receiptLeft -= dt) > 0 && !shift.busy) return;
      shift.receipt = null;
    }
    const show = stage === 'offer' ? 'offer' : shift.busy ? 'ride' : receipt ? 'receipt' : '';
    // Ten times a second is plenty for words
    this.age += dt;
    if (show !== this.shown) this.change(show);
    else if (this.age < 0.1) return;
    this.age = 0;
    if (show === 'offer') this.timer.style.transform = `scaleX(${Math.max(0, Math.min(1, shift.answer / ANSWER)).toFixed(3)})`;
    if (show !== 'ride') return;
    const { ride, line } = shift;
    const stop = shift.next!;
    const picking = stage === 'pickup';
    const who = partyName(ride!.name, ride!.party.length);
    setText(this.name, picking ? `Pick up ${who}` : `${who} to ${midSentence(stop.name)}`);
    const coming = picking && shift.party!.people.some((p) => p.state === 'coming');
    const pullOver = !shift.atCurb ? '' : picking ? `Stop next to ${ride!.name}` : 'Pull over here';
    const todo = coming ? 'Getting in. Hold still.' : coach.advice || pullOver || (picking ? `At ${midSentence(stop.name)}` : '');
    // What they say goes before everything but what the driver has to do right now
    const says = line && !(picking && pullOver);
    setText(this.where, says ? `“${line}”` : todo);
    this.where.classList.toggle('says', Boolean(says));
    this.where.classList.toggle('hidden', !says && !todo);
    this.sum(coach.clock?.[0] ?? '', coach.clock?.[1] ?? dollars(shift.fare));
    this.el.classList.toggle('coached', coach.skip !== null);
  }

  private sum(label: string, amount: string): void {
    setText(this.label, label);
    setText(this.pay, amount);
  }

  private change(show: string): void {
    const { shift } = this;
    const { ride, receipt } = shift;
    this.shown = show;
    this.el.classList.toggle('hidden', !show);
    this.el.classList.remove('coached');
    this.el.dataset.show = show;
    this.where.classList.remove('says', 'hidden');
    if (show === 'offer' && ride) {
      setText(this.name, partyName(ride.name, ride.party.length));
      setText(this.where, `${ride.from.name} to ${midSentence(ride.to[ride.to.length - 1].name)}`);
      setText(this.facts, `${sayDistance(ride.away)} away · ${sayDistance(ride.length)} trip`);
      this.sum('', dollars(shift.fare));
      this.clock.classList.toggle('hidden', shift.answer === Infinity);
      this.pass.replaceChildren(this.coach.skip ? 'Skip' : 'Pass', ...(this.keys && !this.coach.skip ? [h('kbd', {}, 'X')] : []));
    } else if (show === 'receipt' && receipt) {
      this.receiptLeft = RECEIPT;
      const { name, fare, tip, gift } = receipt;
      setText(this.name, `“${receipt.goodbye}”`);
      setText(this.where, `${name} paid ${dollars(fare)}${tip > 0 ? ` and a ${dollars(tip)} tip` : gift ? '' : ', no tip'}`);
      this.sum('', `+${dollars(fare + tip)}`);
    }
  }
}
