import { BADGE_ICON } from './dispatchCar';
import { DISPATCH_ANSWER, type DispatchShift } from './dispatchShift';
import { dollars, h, icon } from './dom';
import { setText } from './frameSavers';
import { sayDistance } from './gpsGuide';

const CHEVRON = 'M9 5l7 7-7 7';
/** Seconds a bust/escape receipt stays up unless a new call arrives first. */
const RECEIPT_HOLD = 6.5;

/**
 * The Open Road HUD card above driving controls for Revere PD Dispatch:
 * incoming radio callout (Respond Y / Ignore X), live pursuit tracker with bust meter,
 * and post-chase bust/escape receipt.
 */
export class DispatchCard {
  public readonly el: HTMLElement;
  private readonly name = h('b', { class: 'dispatch-name' });
  private readonly where = h('span', { class: 'dispatch-where' });
  private readonly facts = h('span', { class: 'dispatch-facts' });
  private readonly pay = h('b', { class: 'dispatch-pay' });
  private readonly timerBar = h('i');
  private readonly bustBar = h('i');
  private readonly timerWrap: HTMLElement;
  private readonly bustWrap: HTMLElement;
  private shown = '';
  private receiptLeft = 0;
  private age = 0;

  constructor(
    private readonly shift: DispatchShift,
    open: () => void,
    keys: boolean
  ) {
    this.timerWrap = h('div', { class: 'dispatch-meter dispatch-timer' }, this.timerBar);
    this.bustWrap = h('div', { class: 'dispatch-meter dispatch-bust' }, this.bustBar);

    this.el = h(
      'section',
      { class: 'hud-card dispatch-card hidden', aria: { live: 'polite', label: 'Revere PD Dispatch' } },
      h(
        'button',
        { class: 'dispatch-top', aria: { label: 'Open Dispatch' }, on: { click: open } },
        h('span', { class: 'dispatch-badge' }, icon(BADGE_ICON, 24)),
        h('span', { class: 'dispatch-words' }, this.name, this.where, this.facts),
        this.pay,
        h('span', { class: 'dispatch-more' }, icon(CHEVRON, 18))
      ),
      this.timerWrap,
      this.bustWrap,
      h(
        'div',
        { class: 'dispatch-answers' },
        h('button', { class: 'ph-btn', on: { click: () => shift.pass() } }, 'Ignore', keys && h('kbd', {}, 'X')),
        h('button', { class: 'ph-btn main', on: { click: () => shift.accept() } }, 'Respond', keys && h('kbd', {}, 'Y'))
      )
    );
  }

  public update(dt: number): void {
    const { shift } = this;
    const { stage, receipt } = shift;
    if (this.shown === 'receipt' && stage !== 'offer') {
      if ((this.receiptLeft -= dt) > 0 && !shift.pursuing) return;
      shift.receipt = null;
    }

    const show = stage === 'offer' ? 'offer' : shift.pursuing ? 'pursuit' : receipt ? 'receipt' : '';
    this.age += dt;
    if (show !== this.shown) this.change(show);
    else if (this.age < 0.08) return;
    this.age = 0;

    if (show === 'offer') {
      this.timerBar.style.transform = `scaleX(${Math.max(0, Math.min(1, shift.answer / DISPATCH_ANSWER)).toFixed(3)})`;
      return;
    }
    if (show !== 'pursuit' || !shift.suspect || !shift.call) return;

    const { suspect, call, radio, lastStep } = shift;
    const pct = Math.round(suspect.bust * 100);
    this.bustBar.style.transform = `scaleX(${Math.max(0.02, Math.min(1, suspect.bust)).toFixed(3)})`;
    this.el.classList.toggle('danger', suspect.escapeProgress > 0.28);
    this.el.classList.toggle('boxing', lastStep.boxing);

    const distStr = sayDistance(lastStep.distance);
    const hasRadio = radio !== '';
    this.el.classList.toggle('says', hasRadio);
    if (hasRadio) {
      setText(this.where, `“${radio}”`);
    } else {
      const hint =
        suspect.escapeProgress > 0.28
          ? `Losing suspect! ${distStr} away`
          : lastStep.distance < 18
            ? `Boxing in · ${pct}% stopped`
            : `${suspect.street} · PIT or box in`;
      setText(this.name, `${call.vehicleLabel} · ${distStr}`);
      setText(this.where, hint);
    }
    setText(this.pay, pct > 0 ? `${pct}%` : `${Math.ceil(suspect.timeLeft)}s`);
  }

  private change(show: string): void {
    const { shift } = this;
    const { call, receipt } = shift;
    this.shown = show;
    this.el.classList.toggle('hidden', !show);
    this.el.classList.remove('says', 'danger', 'boxing', 'busted', 'escaped');
    this.el.dataset.show = show;
    document.body.classList.toggle('on-dispatch', show === 'pursuit');

    if (show === 'offer' && call) {
      setText(this.name, `${call.spec.code} · ${call.spec.title}`);
      setText(this.where, `${call.vehicleLabel} on ${call.spawn.street}`);
      setText(this.facts, `${sayDistance(call.away)} away · ${call.line}`);
      setText(this.pay, dollars(call.basePay));
    } else if (show === 'receipt' && receipt) {
      this.receiptLeft = RECEIPT_HOLD;
      this.el.classList.add(receipt.outcome);
      if (receipt.outcome === 'busted') {
        const extras: string[] = [];
        if (receipt.quick > 0) extras.push(`Quick +${dollars(receipt.quick)}`);
        if (receipt.streak > 1) extras.push(`Streak ×${receipt.streak}`);
        const detail = extras.length > 0 ? ` · ${extras.join(' · ')}` : '';
        setText(this.name, `Suspect in custody · ${receipt.elapsed}s`);
        setText(this.where, `${receipt.vehicleLabel} stopped on ${receipt.street}${detail}`);
        setText(this.pay, `+${dollars(receipt.total)}`);
      } else {
        setText(this.name, 'Suspect escaped');
        setText(this.where, `${receipt.vehicleLabel} slipped away near ${receipt.street}`);
        setText(this.pay, 'Lost');
      }
    }
  }
}
