import { MONEY } from '../data/money';
import { FIRST_RIDE } from '../data/rideStories';
import { VEHICLES, vehicleInfo } from '../data/vehicles';
import { BandstandShow, WAY_UP } from './bandstandShow';
import type { Feature, GameContext } from './context';
import { dollars, h } from './dom';
import { setText } from './frameSavers';
import type { MidnightRide } from './midnightRide';
import { loadPerson } from './people';
import { openGarage } from './rideApp';
import { RECEIPT } from './rideCard';
import { roomIn } from './rideRequests';

/** Driving this far is all there is to learn at first (m). */
const FIRST_METERS = 25;
/** Somebody who comes back is welcomed first (s). */
const WELCOME = 4;
/** Before the first stop they hear about the brakes this early (m). */
const BRAKE_FROM = 75;

type Step = 'drive' | 'offer' | 'pickup' | 'aboard' | 'food' | 'over';

/** A first ride that shows new players around and earns them their first money. Can be skipped. */
export function mountTutorial(ctx: GameContext, rides: MidnightRide): Feature {
  const { profile, gps } = ctx;
  const say = ctx.touch
    ? { gas: 'Hold GAS to drive. Steer with the arrows.', brake: 'Hold REV to brake.', car: 'Tap Drive to go on.' }
    : { gas: 'Hold W to drive. Steer with A and D.', brake: 'Hold S to brake.', car: 'Press E at the car to go on.' };
  const show = new BandstandShow(ctx);
  /** What she says on the way, so many seconds into it. */
  const talk: Partial<Record<Step, readonly (readonly [at: number, line: string])[]>> = {
    aboard: FIRST_RIDE.afterHello,
    food: [...FIRST_RIDE.afterFood, [FIRST_RIDE.boost.at, ctx.touch ? FIRST_RIDE.boost.touch : FIRST_RIDE.boost.keys]],
  };

  const text = h('span', { class: 'coach-text' });
  const button = h('button', { class: 'ph-btn coach-btn' });
  const card = h('section', { class: 'hud-card coach hidden', aria: { live: 'polite', label: 'First ride' } }, text, button);
  ctx.hud.add('cards', 10, card);
  /** Until she is on stage. */
  const clock = h('div', { class: 'hud-pill hidden' });
  ctx.hud.add('side', 20, clock);

  let step: Step | null = null;
  /** Seconds in this step. */
  let since = 0;
  let sinceAdvice = 0;
  let driven = 0;
  let showIn: number = FIRST_RIDE.showIn;
  let last = { x: 0, z: 0 };
  /** Seconds until it starts by itself. */
  let wait = profile.me.intro === 'done' ? WELCOME : 0;

  const go = (to: Step | null) => {
    step = to;
    since = 0;
    card.classList.toggle('hidden', to !== 'drive');
    const { classList } = document.body;
    classList.toggle('learn-gas', to === 'drive');
    classList.toggle('learn-accept', to === 'offer');
    classList.remove('learn-brake');
    rides.coach.skip = to && to !== 'drive' && to !== 'over' ? skip : null;
    rides.coach.advice = '';
    clock.classList.toggle('hidden', to !== 'aboard' && to !== 'food');
  };

  const start = () => {
    driven = 0;
    rides.prepare();
    // She is only a corner away
    void loadPerson(FIRST_RIDE.rider.person);
    show.leave();
    button.textContent = 'Skip';
    go('drive');
  };

  const ask = () => {
    go('offer');
    const first = profile.me.tutorial === 'todo';
    void rides
      .guide({
        rider: FIRST_RIDE.rider,
        from: FIRST_RIDE.from,
        to: [FIRST_RIDE.food, { ...FIRST_RIDE.show, goes: WAY_UP }],
        hello: FIRST_RIDE.hello,
        pays: first ? MONEY.tutorial : undefined,
        onStep: (done) => {
          if (done === 'accepted') go('pickup');
          else if (done === 'aboard') {
            showIn = FIRST_RIDE.showIn;
            go('aboard');
          } else if (done === 0) go('food');
        },
      })
      .then((paid) => {
        if (paid) finish(first);
        // Called off some other way than with Skip: she is still at Wonderland
        else if (step && step !== 'over') go('drive');
      });
  };

  const finish = (first: boolean) => {
    if (first) profile.change({ tutorial: 'done' });
    show.play();
    go('over');
    const next = VEHICLES.filter((v) => v.price > 0 && !profile.owns(v.id)).sort((a, b) => a.price - b.price)[0];
    setText(text, next ? `The ${next.kind === 'motorcycle' ? 'motorcycle' : next.name} is ${dollars(next.price)}.` : '');
    button.textContent = 'Garage';
  };

  const skip = () => {
    go(null);
    show.leave();
    rides.stopGuiding();
    if (profile.me.tutorial !== 'todo') return;
    profile.change({ tutorial: 'skipped' });
    profile.earn(MONEY.tutorialSkipped, 'tutorial');
    ctx.toast(`${dollars(MONEY.tutorialSkipped)} to start with. Midnight Ride is on your phone.`, 4);
  };

  button.addEventListener('click', () => {
    if (step !== 'over') skip();
    else {
      card.classList.add('hidden');
      openGarage();
    }
  });
  rides.onReplay(start);
  // New players need it right away, so it belongs to loading
  if (profile.me.tutorial === 'todo') rides.prepare();

  /** Before the request: driving a few meters is all there is to learn. */
  const teachDriving = () => {
    const { car } = ctx;
    const inCar = ctx.focus().on === 'car';
    const seat = roomIn(vehicleInfo(car.getModelId()), ctx.others.along.passengers.size) > 0;
    const moved = Math.hypot(car.x - last.x, car.z - last.z);
    if (inCar && moved < 3) driven += moved;
    last = { x: car.x, z: car.z };
    setText(text, !inCar ? say.car : seat ? say.gas : 'There is no seat for her in this one.');
    if (driven > FIRST_METERS && since > 1.5 && seat && inCar) ask();
  };

  /** During the ride: one line of advice when there is something to do, and the time. */
  const advise = (dt: number) => {
    if ((sinceAdvice += dt) < 0.2) return;
    sinceAdvice = 0;
    const { coach } = rides;
    const inCar = ctx.focus().on === 'car';
    const { left, autopilot } = gps.state();
    const learns = step === 'pickup' && !autopilot;
    const braking = learns && inCar && left < BRAKE_FROM;
    // Right next to her the card itself says to stop
    coach.advice = !inCar ? say.car : !learns || left === 0 ? '' : braking ? say.brake : 'Follow the blue line.';
    document.body.classList.toggle('learn-brake', braking && ctx.car.speed > 2);
    if (step === 'pickup') return;
    const seconds = Math.max(0, Math.floor(showIn));
    setText(clock, seconds > 0 ? `On stage in ${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : 'The band is stalling');
  };

  const update = (dt: number) => {
    const { me } = profile;
    if (!step) {
      if (me.intro === 'done' && me.tutorial === 'todo' && ctx.focus().on === 'car' && (wait -= dt) <= 0) start();
      return;
    }
    const before = since;
    since += dt;
    show.update(dt);
    const { x, z } = ctx.focus();
    const toShow = Math.hypot(x - FIRST_RIDE.show.x, z - FIRST_RIDE.show.z);
    if (step === 'drive') teachDriving();
    else if (step === 'over') {
      // Something to want, once she has said her goodbye
      card.classList.toggle('hidden', !text.textContent || since < RECEIPT || since > RECEIPT + 12);
      // They pack up when the player drives off
      if (toShow > 130) go(null), show.leave();
    } else if (step !== 'offer') {
      advise(dt);
      if (step === 'pickup') return;
      showIn -= dt;
      for (const [at, line] of talk[step] ?? []) if (since >= at && before < at) rides.say(line);
      if (step === 'food' && toShow < 420) show.gather();
      if (step === 'food' && toShow < 85) show.play();
    }
  };

  return { update };
}
