import { snapToNearestRoad } from '../data/revereCity';
import { STARTERS, vehicleInfo, type VehicleInfo } from '../data/vehicles';
import { CAR_SPECS, type CarModelId } from './carController';
import type { GameContext } from './context';
import { h } from './dom';
import { hasGarageFile, loadGarageCar } from './garageCars';
import { GaragePage, type Step, calm } from './garagePage';
import { isShortcut } from './inputManager';
import type { PhoneApp } from './phone';
import { isLightMode } from './phoneMode';
import { readChoice, saveChoice } from './savedChoice';
import { firstWish, newlyAffordable, offerFor, oldPick, pay, payTune, skills, tuneFor } from './shopRules';
import { Showroom } from './showroom';
import { onSwipe } from './swipe';

/** What was picked in the Garage of old, when everything in it was free. Nothing writes these any more. */
const OLD_CAR = 'revere_garage_pick';
const OLD_PAINT = 'revere_paint';

/** How long the player rests on a vehicle before its model is downloaded, so that swiping past costs nothing. */
const REST_MS = 320;
/** How long a button does nothing after it has changed what it does, so that a double tap cannot buy or drive off. */
const SETTLE_MS = 450;
/** How long a bought vehicle is celebrated before the player drives it. */
const JOY_MS = 1700;
/** On foot, the vehicle is brought to the player when it stands further away than this (m). */
const NEAR = 30;
/** Seconds after a payment before saying what it is enough for. The payment itself comes first. */
const NEWS_AFTER = 4.5;

/** Players who asked their browser to save data only download what they drive. */
function savesData(): boolean {
  return (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;
}

export interface Garage {
  open(): void;
  update(dt: number): void;
  /** Draws it in place of the city. False while it is closed. */
  draw(): boolean;
}

/**
 * The Garage: one vehicle at a time on a turntable, what is good about it, and one button to drive or buy it.
 * Everything in it comes from src/data/vehicles.ts, in that order.
 */
export function mountGarage(
  ctx: GameContext,
  settings: PhoneApp,
  /** Told when the player has enough money for something new, and when they have seen it. */
  onNews: (news: boolean) => void
): Garage {
  const { car, profile } = ctx;
  let opened = false;
  let shown = vehicleInfo(profile.own)!;
  let paint: number | null = null;
  let step: Step = 'look';
  /** What they are being asked is whether to tune it. */
  let tuning = false;
  let room: Showroom | null = null;
  let rest = 0;
  let joy = 0;
  /** What the button does, and since when. */
  let does = '';
  let settled = 0;
  /** Cash at the last visit. What costs more than that and can be paid now is news. */
  let seen = profile.me.cash;
  let news: VehicleInfo | null = null;
  let newsIn = 0;
  /** What they have won and not looked at yet. */
  let gift: VehicleInfo | null = null;
  let had = new Set(profile.me.owned);
  /** What they drove when everything was free, until they have been told. */
  let formerCar = oldPick(readChoice(OLD_CAR));

  /** In a vehicle of their own: not on foot, not riding along, and not in a car taken off the street. */
  const seated = (): boolean => ctx.focus().on === 'car' && !car.onLoan();
  const render = (): void => {
    page.render({ shown, paint, step, tuning, seated: seated() });
    if (does === page.go.textContent) return;
    does = page.go.textContent!;
    settled = performance.now() + SETTLE_MS;
  };
  const to = (next: Step, tune = false): void => {
    step = next;
    tuning = tune;
    render();
  };
  /** Says why something did not happen, where the player is looking. */
  const sorry = (why: string): void => {
    to('look');
    page.say(why, true);
  };

  /** Puts the model of the vehicle being looked at on the turntable. Its small picture is there until then. */
  const bring = async (): Promise<void> => {
    if (!room) return;
    const { id } = shown;
    page.loading(id, 0);
    const there = await room.show(id, paint, (part) => page.loading(id, part));
    page.loading(id, null);
    if (!there || shown.id !== id || !room) return;
    room.setPaint(paint);
    page.showReal();
  };

  /** Tells the room which part of the screen is its own. */
  const place = (): void => {
    const { left, top, width, height } = page.stage.getBoundingClientRect();
    if (!width) return;
    room?.setStage({ left, top, width, height });
    page.setScale(Showroom.scale(CAR_SPECS[shown.id].body, { width, height }));
  };

  /** Turns to a vehicle, which comes in from the side it is on. */
  const look = (id: CarModelId): void => {
    if (step === 'yours') return;
    const from = page.sideOf(id, shown.id);
    shown = vehicleInfo(id)!;
    paint = profile.paintOf(id);
    room?.clear(id);
    page.turnTo(id, paint, from);
    place();
    to('look');
    window.clearTimeout(rest);
    rest = window.setTimeout(() => void bring(), from ? REST_MS : 0);
  };

  /** Fetches a model before anything is paid or taken away for it. False when it cannot be had. */
  const fetched = async (id: CarModelId): Promise<boolean> => {
    if (!hasGarageFile(id)) return true;
    page.waiting(0);
    return (await loadGarageCar(id, (part) => page.waiting(part))) !== null;
  };
  /** They closed the Garage while something was on its way, or went on looking. */
  const gone = (id: CarModelId): boolean => !opened || shown.id !== id || step !== 'busy';
  /** Says why they cannot change vehicles right now, if so: somebody is in the back seat, for example. */
  const stuck = (): boolean => {
    const why = ctx.whyStay();
    if (why) sorry(why);
    return why !== null;
  };
  /** Whether they can have the vehicle right away. If not, says why, or `failed` when it could not be downloaded. */
  const ready = async (id: CarModelId, failed: string): Promise<boolean> => {
    if (stuck()) return false;
    to('busy');
    const here = await fetched(id);
    if (gone(id)) return false;
    if (!here) sorry(failed);
    return here && !stuck();
  };

  /** Where they get in: by the vehicle if it stands close, or else on the nearest street. */
  const besideThem = (): { x: number; z: number; heading: number } => {
    const { x, z } = ctx.focus();
    return Math.hypot(car.x - x, car.z - z) < NEAR ? { x: car.x, z: car.z, heading: car.heading } : snapToNearestRoad(x, z);
  };

  const drive = async (): Promise<void> => {
    const { id } = shown;
    const other = id !== car.getModelId() || car.onLoan();
    if (!other && ctx.focus().on === 'car') return close();
    if (!(other ? await ready(id, "Couldn't load it. Check your connection.") : !stuck())) return;
    if (other) await car.pickCar(id, profile.paintOf(id) ?? undefined);
    profile.change({ vehicle: { car: id, paint: null } });
    // On foot, or in a friend's car
    if (ctx.focus().on !== 'car') ctx.jumpTo(besideThem());
    close();
    if (car.hasSiren()) ctx.toast(`${ctx.touch ? 'Siren' : 'H'} turns the siren on.`, 3);
  };

  const buy = async (): Promise<void> => {
    const { id } = shown;
    if (!(await ready(id, "Couldn't load it, so you haven't paid. Try again."))) return;
    if (!pay(profile, id, paint)) return to('look');
    ctx.audio.playWin();
    to('yours');
    room?.greet();
    joy = window.setTimeout(enjoy, JOY_MS);
  };

  /** Off they go, in a moment by itself or with the button. */
  const enjoy = (): void => {
    window.clearTimeout(joy);
    if (!opened || step !== 'yours') return;
    to('look');
    void drive();
  };

  const tuneIt = (): void => {
    if (!payTune(profile, shown.id)) return to('look');
    ctx.audio.playCash();
    room?.greet();
    to('look');
    page.say(`Done. It goes up to ${skills(shown, profile.tuneOf(shown.id)).mph} mph now.`);
  };

  const act = (): void => {
    if (performance.now() < settled) return;
    if (step === 'sure') return tuning ? tuneIt() : void buy();
    if (step === 'yours') return enjoy();
    const offer = offerFor(profile.me, shown, paint);
    if (offer.do === 'drive') void drive();
    // Whoever buys a vehicle drives off in it, so there is no sale while they cannot
    else if (offer.do === 'buy') stuck() || to('sure');
    else if (offer.do === 'paint' && pay(profile, shown.id, paint)) {
      ctx.audio.playCash();
      to('look');
      if (offer.price) page.say('Looks good. It stays that way.');
    }
  };

  const go = (by: number): void => {
    const id = page.beside(shown.id, by);
    if (id) look(id);
  };

  const page = new GaragePage(profile, {
    look,
    go,
    act,
    tryOn: (hex) => {
      if (step === 'busy' || step === 'yours') return;
      paint = hex;
      room?.setPaint(hex);
      to('look');
    },
    notNow: () => to('look'),
    tune: () => {
      if (performance.now() < settled || step !== 'look') return;
      const next = tuneFor(profile.me, shown);
      if (next && !next.missing) to('sure', true);
    },
    settings: () => {
      close();
      settings.open();
    },
    close: () => close(),
  });
  /** Covers the change between the city and the Garage. */
  const curtain = h('div', { class: 'garage-curtain' });
  document.getElementById('app')!.append(curtain);
  const lift = (): void => void curtain.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 420, easing: 'ease-out' });
  new ResizeObserver(place).observe(page.stage);
  const swipe = onSwipe(page.stage, {
    slide: (pixels) => {
      page.slide(pixels);
      room?.slide(pixels);
    },
    go,
    has: (by) => page.beside(shown.id, by) !== null,
  });

  const open = (): void => {
    if (opened) return;
    opened = true;
    ctx.phone.close();
    ctx.gps.close();
    document.getElementById('travel-panel')!.classList.add('hidden');
    ctx.input.hold('garage', true);

    // The page first, so that the tap is answered at once. The room takes a moment
    const flat = isLightMode() || savesData();
    page.open(formerCar ? `Everyone starts with the ${vehicleInfo(STARTERS[0])!.name} now. Your ${formerCar.name} is waiting right here.` : gift ? `Straight from ${gift.from}, and yours for good.` : '', flat);
    // Whoever is not in their own vehicle has most likely come to get it back
    shown = formerCar ?? gift ?? news ?? (seated() ? firstWish(profile.me) : null) ?? vehicleInfo(profile.own)!;
    does = '';
    step = 'look';
    look(shown.id);
    visited();
    gift = null;
    forgetOldPick();
    curtain.classList.add('down');
    requestAnimationFrame(() =>
      setTimeout(() => {
        curtain.classList.remove('down');
        if (!opened || room) return;
        if (!flat) room = new Showroom(ctx.renderer, shown.id, () => car.getModelId());
        place();
        void bring();
        lift();
      })
    );
  };

  const close = (): void => {
    if (!opened) return;
    opened = false;
    window.clearTimeout(rest);
    window.clearTimeout(joy);
    room?.dispose();
    room = null;
    page.close();
    ctx.input.hold('garage', false);
    visited();
    lift();
  };

  // While it is open the keys are the Garage's, before anything else hears them
  window.addEventListener(
    'keydown',
    (e) => {
      if (!opened || isShortcut(e)) return;
      e.stopImmediatePropagation();
      if (e.code === 'ArrowLeft') go(-1);
      else if (e.code === 'ArrowRight') go(1);
      else if (e.repeat) return;
      else if (e.code === 'Escape') step === 'sure' ? to('look') : close();
      else if (e.code === 'Enter' && !(e.target instanceof HTMLButtonElement)) page.go.click();
    },
    true
  );

  const app = ctx.phone.add({
    id: 'garage',
    name: 'Garage',
    icon: 'M3 21V9.5L12 4l9 5.5V21M7 21v-8h10v8M7 17h10',
    color: 'linear-gradient(160deg, #f0b155, #c8741c)',
    order: 26,
    instead: open,
  });
  document.getElementById('btn-settings')!.addEventListener('click', open);

  const tell = (what: VehicleInfo | null): void => {
    if (what === news) return;
    news = what;
    newsIn = news ? NEWS_AFTER : 0;
    app.badge(news ? '!' : null);
    onNews(news !== null);
  };
  const visited = (): void => {
    seen = profile.me.cash;
    tell(null);
  };
  const forgetOldPick = (): void => {
    formerCar = null;
    for (const key of [OLD_CAR, OLD_PAINT]) if (readChoice(key)) saveChoice(key, '');
  };
  if (!formerCar) forgetOldPick();

  /** Keeps the car on the street in the color it was given, and in step with a save from another device. */
  const follow = (): void => {
    car.setTunes(profile.me.tunes);
    if (car.onLoan()) return;
    const { car: id, paint: color } = profile.me.vehicle;
    if (id !== car.getModelId()) void car.pickCar(id, color ?? undefined);
    else if (car.canPaint()) car.setPaintColor(color ?? car.getFactoryColor());
  };
  follow();
  profile.on(({ changed }) => {
    if (changed.has('vehicle') || changed.has('tunes')) follow();
    if (changed.has('owned')) {
      const { owned } = profile.me;
      const won = owned.map(vehicleInfo).find((v) => v?.from && !had.has(v.id));
      if (won && !opened) gift = won;
      had = new Set(owned);
    }
    if (!changed.has('cash') && !changed.has('owned') && !changed.has('paints') && !changed.has('tunes')) return;
    if (!opened) tell(newlyAffordable(profile.me, seen));
    else if (step === 'look') render();
  });

  return {
    open,
    update: (dt) => {
      page.purse.update(dt);
      // Not in the middle of a game at a court
      if (newsIn > 0 && !document.body.classList.contains('on-court') && (newsIn -= dt) <= 0) ctx.toast(`You have enough for the ${news!.name} now.`, 4);
      if (!opened) return;
      room?.update(dt, calm.matches);
      swipe.update(dt);
      // Outside, the car rolls to a stop, unless the autopilot has the wheel
      if (ctx.focus().on === 'car' && !ctx.gps.onAutopilot()) {
        const slower = Math.exp(-2.5 * dt);
        car.vx *= slower;
        car.vz *= slower;
      }
    },
    draw: () => {
      if (opened) room?.draw();
      return opened;
    },
  };
}
