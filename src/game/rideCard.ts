import { dollars, h, icon } from './dom';
import { setText } from './frameSavers';
import { sayDistance } from './gpsGuide';
import { LANTERN } from './rideMarks';
import { ANSWER, type RideShift } from './rideShift';

const CHEVRON = 'M9 5l7 7-7 7';
/** Seconds the receipt stays up, unless the next request comes first. */
const RECEIPT = 6.5;

/** "Rosa" or "Rosa + 2" */
export const partyName = (name: string, size: number): string => (size > 1 ? `${name} + ${size - 1}` : name);

/** "the library" in the middle of a sentence. */
export const midSentence = (place: string): string => place.replace(/^The /, 'the ');

/**
 * The small card above the driving controls: a request to answer, who is next, what they say, and what they paid.
 * On the way it is a slim one beside the Autopilot button.
 */
export class RideCard {
  public readonly el: HTMLElement;
  private readonly name = h('b', { class: 'ride-name' });
  private readonly where = h('span', { class: 'ride-where' });
  private readonly facts = h('span', { class: 'ride-facts' });
  private readonly pay = h('b', { class: 'ride-pay' });
  private readonly timer = h('i');
  private readonly clock: HTMLElement;
  private shown = '';
  private receiptLeft = 0;
  private age = 0;

  constructor(
    private readonly shift: RideShift,
    open: () => void,
    /** Whether to name the keys on the buttons. */
    keys: boolean
  ) {
    this.clock = h('div', { class: 'ride-timer' }, this.timer);
    this.el = h(
      'section',
      { class: 'hud-card ride-card hidden', aria: { live: 'polite', label: 'Midnight Ride' } },
      h(
        'button',
        { class: 'ride-top', aria: { label: 'Open Midnight Ride' }, on: { click: open } },
        h('span', { class: 'ride-badge' }, icon(LANTERN, 24)),
        h('span', { class: 'ride-words' }, this.name, this.where, this.facts),
        this.pay,
        h('span', { class: 'ride-more' }, icon(CHEVRON, 18))
      ),
      this.clock,
      h(
        'div',
        { class: 'ride-answers' },
        h('button', { class: 'ph-btn', on: { click: () => shift.pass() } }, 'Pass', keys && h('kbd', {}, 'X')),
        h('button', { class: 'ph-btn main', on: { click: () => shift.accept() } }, 'Accept', keys && h('kbd', {}, 'Y'))
      )
    );
  }

  public update(dt: number): void {
    const { shift } = this;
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
    setText(this.name, picking ? `Pick up ${who}` : who);
    const coming = picking && shift.party!.people.some((p) => p.state === 'coming');
    const pullOver = !shift.atCurb ? '' : picking ? `Stop next to ${ride!.name}` : 'Pull over here';
    const todo = coming ? 'Getting in. Hold still.' : pullOver || `${picking ? 'At' : 'To'} ${midSentence(stop.name)}`;
    // What they say goes before everything but what the driver has to do right now
    const says = line !== '' && !(picking && pullOver);
    setText(this.where, says ? `“${line}”` : todo);
    setText(this.pay, dollars(shift.fare));
    this.el.classList.toggle('says', says);
  }

  private change(show: string): void {
    const { shift } = this;
    const { ride, receipt } = shift;
    this.shown = show;
    this.el.classList.toggle('hidden', !show);
    this.el.classList.remove('says');
    this.el.dataset.show = show;
    document.body.classList.toggle('on-ride', show === 'ride');
    if (show === 'offer' && ride) {
      setText(this.name, partyName(ride.name, ride.party.length));
      setText(this.where, `${ride.from.name} to ${midSentence(ride.to.name)}`);
      setText(this.facts, `${sayDistance(ride.away)} away · ${sayDistance(ride.length)} trip`);
      setText(this.pay, dollars(shift.fare));
    } else if (show === 'receipt' && receipt) {
      this.receiptLeft = RECEIPT;
      const { name, fare, tip } = receipt;
      setText(this.name, `“${receipt.goodbye}”`);
      setText(this.where, `${name} paid ${dollars(fare)}${tip > 0 ? ` and a ${dollars(tip)} tip` : ', no tip'}`);
      setText(this.pay, `+${dollars(fare + tip)}`);
    }
  }
}
