import { patrolRankOf } from '../data/dispatchCalls';
import { vehicleInfo } from '../data/vehicles';
import type { GameContext } from './context';
import { BADGE_ICON } from './dispatchCar';
import type { DispatchShift } from './dispatchShift';
import { dollars, h, icon } from './dom';
import { setText } from './frameSavers';
import { sayDistance } from './gpsGuide';
import type { PhoneApp } from './phone';
import { openGarage } from './rideApp';

/** Revere PD Dispatch on the phone: patrol duty toggle, cruiser switch, active callout, rank & shift totals. */
export class DispatchApp {
  private readonly app: PhoneApp;
  private readonly hero = h('section', { class: 'dispatch-hero' });
  private readonly title = h('b');
  private readonly note = h('span');
  private readonly main = h('button', { class: 'ph-btn main wide', on: { click: () => this.press() } });
  private readonly callBox: HTMLElement;
  private readonly callCode = h('b');
  private readonly callCar = h('b');
  private readonly callStreet = h('b');
  private readonly callPay = h('b');
  private readonly rankBadge = h('span', { class: 'dispatch-rank-pill' });
  private readonly rankNext = h('span', { class: 'ph-note' });
  private readonly rankFill = h('i');
  private readonly cruiserNote = h('span', { class: 'ph-note' });
  private readonly cruiserBtn = h('button', { class: 'ph-btn', on: { click: () => void this.handleCruiser() } });
  private readonly busts = h('b');
  private readonly bestStreak = h('b');
  private readonly earned = h('b');
  private age = 0;
  private offered = false;
  private switching = false;

  constructor(
    private readonly ctx: GameContext,
    private readonly shift: DispatchShift,
    private readonly switchToCruiser: () => Promise<void>
  ) {
    this.app = ctx.phone.add({
      id: 'dispatch',
      name: 'Dispatch',
      icon: BADGE_ICON,
      color: 'linear-gradient(165deg, #2563eb, #0f172a)',
      order: 15,
      onOpen: () => this.refresh(),
    });

    const line = (label: string, value: HTMLElement) => h('div', { class: 'dispatch-line' }, h('span', {}, label), value);
    this.hero.append(h('span', { class: 'dispatch-shield' }, icon(BADGE_ICON, 38)), h('div', { class: 'dispatch-status' }, this.title, this.note));

    this.callBox = h(
      'section',
      { class: 'ph-card dispatch-box' },
      line('Callout', this.callCode),
      line('Suspect', this.callCar),
      line('Location', this.callStreet),
      line('Reward', this.callPay),
      h('button', { class: 'ph-btn danger wide', on: { click: () => this.abort() } }, 'Call off pursuit')
    );

    const rankCard = h(
      'section',
      { class: 'ph-card dispatch-rank' },
      h('div', { class: 'dispatch-rank-head' }, h('b', {}, 'Revere PD Rank'), this.rankBadge),
      h('div', { class: 'dispatch-rank-bar' }, this.rankFill),
      this.rankNext
    );

    const cruiserCard = h(
      'section',
      { class: 'ph-card ph-row' },
      h('span', { class: 'grow dispatch-cruiser' }, h('b', {}, 'Police cruiser'), this.cruiserNote),
      this.cruiserBtn
    );

    const totals = h(
      'section',
      { class: 'dispatch-totals' },
      h('div', {}, this.busts, h('span', {}, 'busts')),
      h('div', {}, this.bestStreak, h('span', {}, 'best streak')),
      h('div', {}, this.earned, h('span', {}, 'earned'))
    );

    this.app.page.append(this.hero, this.main, this.callBox, rankCard, cruiserCard, totals);
  }

  public update(dt: number): void {
    const offered = this.shift.stage === 'offer';
    if (offered !== this.offered) this.app.badge(offered ? '!' : null);
    this.offered = offered;
    if (!this.app.showing) return;
    this.age += dt;
    if (this.age > 0.25) this.refresh();
  }

  public open(): void {
    this.app.open();
  }

  private abort(): void {
    this.shift.abort();
    this.refresh();
  }

  private async handleCruiser(): Promise<void> {
    if (!this.ctx.profile.owns('cruiser')) {
      this.ctx.phone.close();
      openGarage();
      return;
    }
    if (this.switching) return;
    this.switching = true;
    this.refresh();
    try {
      await this.switchToCruiser();
    } finally {
      this.switching = false;
      this.refresh();
    }
  }

  private press(): void {
    const { shift, ctx } = this;
    const owns = ctx.profile.owns('cruiser');
    const inCruiser = ctx.car.getModelId() === 'cruiser' && ctx.focus().on === 'car';
    if (!owns) {
      ctx.phone.close();
      openGarage();
      return;
    }
    if (shift.stage === 'offer') {
      shift.accept();
      ctx.phone.close();
    } else if (shift.online) {
      shift.goOffDuty();
    } else {
      shift.goOnDuty();
      if (!inCruiser) void this.handleCruiser();
    }
    this.refresh();
  }

  private refresh(): void {
    this.age = 0;
    const { shift, ctx } = this;
    const { stage, call, suspect, online, pursuing } = shift;
    const owns = ctx.profile.owns('cruiser');
    const inCruiser = ctx.car.getModelId() === 'cruiser';
    const onCar = ctx.focus().on === 'car';
    const cruiserPrice = vehicleInfo('cruiser')?.price ?? 16000;

    this.hero.dataset.stage = !owns ? 'locked' : pursuing ? 'pursuit' : stage;

    if (!owns) {
      setText(this.title, 'Revere PD Dispatch');
      setText(this.note, `Requires the Police cruiser (${dollars(cruiserPrice)} in the Garage).`);
      setText(this.main, `Open Garage (${dollars(cruiserPrice)})`);
      this.main.classList.add('main');
    } else {
      setText(
        this.title,
        stage === 'offer' && call
          ? `${call.spec.code} · ${call.spec.title}`
          : pursuing && suspect
            ? `Chasing ${call?.vehicleLabel ?? 'suspect'}`
            : stage === 'looking'
              ? inCruiser && onCar
                ? 'Patrolling 02151'
                : 'On duty · cruiser needed'
              : 'Off duty'
      );
      setText(
        this.note,
        stage === 'offer' && call
          ? `${call.vehicleLabel} · ${sayDistance(call.away)} away on ${call.spawn.street}`
          : pursuing && suspect
            ? `${suspect.street} · ${sayDistance(shift.lastStep.distance)} · ${Math.round(suspect.bust * 100)}% stopped`
            : stage === 'looking'
              ? inCruiser && onCar
                ? shift.streak > 0
                  ? `Channel 1 open · ${shift.streak} bust streak active.`
                  : 'Channel 1 open. Standby for callouts.'
                : 'Hop in your Police cruiser to receive calls.'
              : 'Go on duty to chase speeders and runners across Revere.'
      );
      setText(
        this.main,
        stage === 'offer' && call
          ? `Respond for ${dollars(call.basePay)}`
          : online
            ? pursuing
              ? 'Go off duty after chase'
              : 'Go off duty'
            : pursuing
              ? 'Stay on duty'
              : inCruiser && onCar
                ? 'Go on duty'
                : 'Take Cruiser & Go on duty'
      );
      this.main.classList.toggle('main', stage === 'offer' || !online);
    }

    this.callBox.classList.toggle('hidden', !call || (stage !== 'offer' && !pursuing));
    this.callBox.lastElementChild!.classList.toggle('hidden', !pursuing);
    if (call) {
      setText(this.callCode, `${call.spec.code} · ${call.spec.title}`);
      setText(this.callCar, call.vehicleLabel);
      setText(this.callStreet, suspect ? suspect.street : call.spawn.street);
      const streakNote = shift.streak > 0 ? ` · Streak ×${shift.streak + 1}` : '';
      setText(this.callPay, `${dollars(call.basePay)} + bonus${streakNote}`);
    }

    // Patrol rank progress
    const { busts, earned, bestStreak } = ctx.profile.me.dispatch;
    const { rank, next } = patrolRankOf(busts);
    setText(this.rankBadge, rank.name);
    this.rankBadge.style.color = rank.color;
    const frac = next ? Math.min(1, (busts - rank.from) / Math.max(1, next.from - rank.from)) : 1;
    this.rankFill.style.transform = `scaleX(${frac.toFixed(3)})`;
    this.rankFill.style.background = rank.color;
    setText(this.rankNext, next ? `${next.from - busts} more ${next.from - busts === 1 ? 'bust' : 'busts'} to ${next.name}` : 'Top rank in Revere PD');

    // Cruiser helper row
    if (!owns) {
      setText(this.cruiserNote, `${dollars(cruiserPrice)} in the Garage · Siren included`);
      setText(this.cruiserBtn, 'Garage');
      this.cruiserBtn.disabled = false;
    } else if (inCruiser && onCar) {
      setText(this.cruiserNote, `${ctx.touch ? 'Siren' : 'H'} toggles lightbar & siren`);
      setText(this.cruiserBtn, 'Active');
      this.cruiserBtn.disabled = true;
    } else {
      setText(this.cruiserNote, 'Owned · Ready for patrol');
      setText(this.cruiserBtn, this.switching ? 'Loading…' : 'Drive');
      this.cruiserBtn.disabled = this.switching;
    }

    setText(this.busts, String(busts));
    setText(this.bestStreak, String(bestStreak));
    setText(this.earned, dollars(earned));
  }
}
