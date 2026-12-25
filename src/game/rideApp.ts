import { MONEY } from '../data/money';
import { vehicleInfo } from '../data/vehicles';
import type { GameContext } from './context';
import { dollars, h, icon } from './dom';
import { setText } from './frameSavers';
import { sayDistance } from './gpsGuide';
import type { PhoneApp } from './phone';
import { partyName } from './rideCard';
import { LANTERN } from './rideMarks';
import { roomIn } from './rideRequests';
import type { RideShift } from './rideShift';

/** Midnight Ride on the phone: going online, the ride under way, and what the car can take. */
export class RideApp {
  private readonly app: PhoneApp;
  private readonly hero = h('section', { class: 'ride-hero' });
  private readonly title = h('b');
  private readonly note = h('span');
  private readonly main = h('button', { class: 'ph-btn main wide', on: { click: () => this.press() } });
  private readonly rideBox: HTMLElement;
  private readonly from = h('b');
  private readonly to = h('b');
  private readonly pays = h('b');
  private readonly keepGoing = h('input', { type: 'checkbox', role: 'switch', on: { change: () => this.switched() } });
  private readonly car = h('b');
  private readonly takes = h('span', { class: 'ph-note' });
  private readonly count = h('b');
  private readonly earned = h('b');
  private readonly first = h('button', { class: 'ph-btn wide', on: { click: () => (this.ctx.phone.close(), this.replay()) } }, 'Play the first ride again');
  private age = 0;
  private asked = false;

  constructor(
    private readonly ctx: GameContext,
    private readonly shift: RideShift,
    /** Starts the first ride once more. */
    private readonly replay: () => void
  ) {
    this.app = ctx.phone.add({
      id: 'rides',
      name: 'Midnight Ride',
      icon: LANTERN,
      color: 'linear-gradient(165deg, #2f4a7d, #111b33)',
      order: 10,
      onOpen: () => this.refresh(),
    });
    const line = (label: string, value: HTMLElement) => h('div', { class: 'ride-line' }, h('span', {}, label), value);
    this.hero.append(h('span', { class: 'ride-lamp' }, icon(LANTERN, 40)), h('div', { class: 'ride-status' }, this.title, this.note));
    this.rideBox = h(
      'section',
      { class: 'ph-card ride-box' },
      line('From', this.from),
      line('To', this.to),
      line('Pays', this.pays),
      h('button', { class: 'ph-btn danger wide', on: { click: () => shift.giveUp() } }, 'Give up this ride')
    );
    this.app.page.append(
      this.hero,
      this.main,
      this.rideBox,
      h(
        'label',
        { class: 'ph-card ph-row ride-switch' },
        h('span', { class: 'grow' }, h('b', {}, 'Keep accepting rides'), h('span', { class: 'ph-note' }, 'Turn on Autopilot during a ride and the car earns by itself.')),
        this.keepGoing
      ),
      h(
        'section',
        { class: 'ph-card ph-row' },
        h('span', { class: 'grow ride-car' }, this.car, this.takes),
        h('button', { class: 'ph-btn', on: { click: openGarage } }, 'Garage')
      ),
      h('section', { class: 'ride-totals' }, h('div', {}, this.count, h('span', {}, 'rides')), h('div', {}, this.earned, h('span', {}, 'earned'))),
      this.first
    );
  }

  /** Call every frame. */
  public update(dt: number): void {
    const asked = this.shift.stage === 'offer';
    if (asked !== this.asked) this.app.badge(asked ? '1' : null);
    this.asked = asked;
    if (!this.app.showing) return;
    this.age += dt;
    if (this.age > 0.25) this.refresh();
  }

  public open(): void {
    this.app.open();
  }

  private press(): void {
    const { shift } = this;
    if (shift.stage === 'offer') shift.accept();
    else if (shift.online) shift.goOffline();
    else shift.goOnline();
    this.refresh();
  }

  private switched(): void {
    this.shift.keepGoing = this.keepGoing.checked;
    if (this.keepGoing.checked) this.shift.goOnline();
    this.refresh();
  }

  private refresh(): void {
    this.age = 0;
    const { shift, ctx } = this;
    const { stage, ride, busy, online } = shift;
    const vehicle = vehicleInfo(ctx.car.getModelId());
    const friends = ctx.others.along.passengers.size;
    const room = roomIn(vehicle, friends);
    const on = ctx.focus().on;
    const who = ride ? partyName(ride.name, ride.party.length) : '';
    const last = ride?.to[ride.to.length - 1];

    this.hero.dataset.stage = busy ? 'busy' : stage;
    setText(
      this.title,
      stage === 'offer' ? `${who} needs a ride` : stage === 'pickup' ? `${who} is waiting` : stage === 'riding' ? `${who}, aboard` : stage === 'looking' ? 'Looking for riders' : 'You are offline'
    );
    setText(
      this.note,
      ride && stage === 'offer'
        ? `${sayDistance(ride.away)} away · ${sayDistance(ride.length)} trip`
        : busy
          ? online ? 'Follow the blue line.' : 'You go offline after this ride.'
          : stage === 'looking'
            ? room === 0
              ? friends > 0 ? 'Your friends have all the seats.' : 'Nobody fits on this one. Take a car.'
              : on === 'car' ? 'The next request is on its way.' : 'Requests come once you are in the car.'
            : 'Go online to get requests.'
    );
    setText(this.main, stage === 'offer' ? `Accept for ${dollars(shift.fare)}` : online ? (busy ? 'Go offline after this ride' : 'Go offline') : busy ? 'Stay online' : 'Go online');
    this.main.classList.toggle('main', stage === 'offer' || !online);
    this.rideBox.classList.toggle('hidden', !ride || (!busy && stage !== 'offer'));
    this.rideBox.lastElementChild!.classList.toggle('hidden', !busy);
    if (ride && last) {
      setText(this.from, ride.from.name);
      setText(this.to, last.name);
      setText(this.pays, shift.guided || !vehicle ? dollars(shift.fare) : `${dollars(shift.fare)}, up to ${dollars(shift.fare * MONEY.ride.tip)} tip`);
    }
    this.keepGoing.checked = shift.keepGoing;
    setText(this.car, vehicle?.name ?? 'Your car');
    setText(this.takes, room === 0 ? 'No seat for a passenger' : `${room === 1 ? 'Takes 1 person' : `Takes up to ${room} people`}${vehicle!.fare === 1 ? '' : ` · pays ${vehicle!.fare} times the fare`}`);
    const { count, earned } = ctx.profile.me.rides;
    setText(this.count, String(count));
    setText(this.earned, dollars(earned));
    this.first.classList.toggle('hidden', busy || stage === 'offer');
  }
}

/** The Garage is behind its button at the top of the screen. */
export function openGarage(): void {
  document.getElementById('btn-settings')?.click();
}
