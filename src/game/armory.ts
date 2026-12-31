import { GUNS, gunInfo, type GunId, type GunInfo } from '../data/guns';
import { ArmoryPage, deedsFor, type ArmoryState } from './armoryPage';
import { newGun, payGun } from './armoryRules';
import type { GameContext } from './context';
import { h } from './dom';
import { calm } from './garagePage';
import { GunRoom } from './gunRoom';
import { isShortcut } from './inputManager';
import { isLightMode } from './phoneMode';
import { readChoice, saveChoice } from './savedChoice';
import { onSwipe } from './swipe';

/** Set once the player has been here. */
const BEEN = 'revere_armory';
/** So long nobody has turned to another one before a gun is downloaded. */
const REST_MS = 160;
/** How long a button does nothing after it has changed what it does, so that a double tap cannot buy. */
const SETTLE_MS = 450;

export interface Armory {
  open(gun?: GunId): void;
  update(dt: number): void;
  /** Draws it in place of the city. False while it is closed. */
  draw(): boolean;
}

/** What the player's hands do, which is up to gunplay.ts. */
export interface Hands {
  /** Why no gun can be taken out here, or null. */
  whyNot(): string | null;
  /** How to take a gun out, in words. */
  how(gun: GunInfo): string;
  take(on: boolean): void;
  toRange(): void;
}

/**
 * The Armory: one gun at a time under the lamps, what is good about it, and one button to buy it or take it out. It works like the Garage
 * (garageMenu.ts). Everything in it comes from src/data/guns.ts, in that order.
 */
export function mountArmory(ctx: GameContext, hands: Hands): Armory {
  const { profile, car } = ctx;
  let opened = false;
  let shown: GunInfo = GUNS[0];
  let step: ArmoryState['step'] = 'look';
  let room: GunRoom | null = null;
  /** What the button does, and since when. */
  let does = '';
  let settled = 0;
  /** Cash at the last visit. What costs more than that and can be paid now is news. */
  let seen = profile.me.cash;
  let news: GunInfo | null = null;

  const state = (): ArmoryState => ({ shown, step, whyNot: hands.whyNot(), how: hands.how(shown) });
  const render = (): void => {
    page.render(state());
    if (does === page.go.textContent) return;
    does = page.go.textContent!;
    settled = performance.now() + SETTLE_MS;
  };
  const to = (next: ArmoryState['step']): void => {
    step = next;
    render();
  };

  /** Tells the room which part of the screen is its own. */
  const place = (): void => {
    const { left, top, width, height } = page.stage.getBoundingClientRect();
    if (!width) return;
    room?.setStage({ left, top, width, height });
    page.setPixels(GunRoom.pixels(shown.id, { width, height }));
  };
  /** Hangs up the gun being looked at. Its small picture is there until then. */
  const bring = async (): Promise<void> => {
    if (!room) return;
    const { id } = shown;
    page.loading(id, 0);
    const there = await room.show(id, (part) => page.loading(id, part));
    page.loading(id, null);
    if (there && shown.id === id && room) page.showReal();
  };
  let rest = 0;
  const beside = (by: number): GunInfo | undefined => GUNS[GUNS.indexOf(shown) + by];
  const look = (id: GunId, from = Math.sign(GUNS.findIndex((g) => g.id === id) - GUNS.indexOf(shown))): void => {
    shown = gunInfo(id)!;
    page.turnTo(id, from);
    place();
    to('look');
    // Whoever flips through them quickly only downloads the one they stay with
    window.clearTimeout(rest);
    rest = window.setTimeout(() => void bring(), from ? REST_MS : 0);
  };
  const go = (by: number): void => {
    const next = beside(by);
    if (next) look(next.id);
  };

  const buy = (): void => {
    if (!payGun(profile, shown.id)) return to('look');
    ctx.audio.playWin();
    room?.greet();
    to('yours');
  };
  const toRange = (): void => {
    const why = ctx.whyStay();
    if (why) return page.say(why, true);
    profile.change({ gun: shown.id });
    close();
    hands.toRange();
  };

  const act = (): void => {
    if (performance.now() < settled) return;
    const { main } = deedsFor(profile, state());
    if (main === 'range') return toRange();
    if (main === 'buy') return step === 'sure' ? buy() : to('sure');
    profile.change({ gun: shown.id });
    close();
    if (main === 'take') hands.take(true);
    else ctx.toast(hands.how(shown), 4);
  };

  const page = new ArmoryPage(profile, {
    look,
    go,
    act,
    beside: () => (step === 'sure' ? to('look') : toRange()),
    close: () => close(),
  });
  /** Covers the change between the city and the Armory. */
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
    has: (by) => beside(by) !== undefined,
  });

  const open = (gun?: GunId): void => {
    if (opened) return;
    opened = true;
    hands.take(false);
    ctx.phone.close();
    ctx.gps.close();
    document.getElementById('travel-panel')!.classList.add('hidden');
    ctx.input.hold('armory', true);
    // Whoever has beaten Jason has his, and may not know it yet
    const gift = !readChoice(BEEN) && profile.me.kings > 0 && profile.has('pistol');
    saveChoice(BEEN, '1');
    const flat = isLightMode();
    page.open(gift && !gun ? 'Jason’s pistol. You beat him, so it’s yours.' : '', flat);
    does = '';
    look(gun ?? (gift ? 'pistol' : (news?.id ?? profile.me.gun ?? 'pistol')), 0);
    visited();
    curtain.classList.add('down');
    requestAnimationFrame(() =>
      setTimeout(() => {
        curtain.classList.remove('down');
        if (!opened || room) return;
        if (!flat) {
          room = new GunRoom(ctx.renderer);
          void bring();
        }
        place();
        lift();
      })
    );
  };

  const close = (): void => {
    if (!opened) return;
    opened = false;
    room?.dispose();
    room = null;
    page.close();
    ctx.input.hold('armory', false);
    visited();
    lift();
  };

  // While it is open the keys are the Armory's, before anything else hears them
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
    id: 'armory',
    name: 'Armory',
    icon: 'M2.5 7.5h18.5v4.2h-7.6l-1 2.8h-3.6L7.2 19.5H3.4l1.7-7.8H2.5zM9.6 11.7l-.8 2.8',
    color: 'linear-gradient(160deg, #8d9aa8, #39434e)',
    order: 27,
    instead: () => open(),
  });
  // At the top of the screen too, right after the Garage
  const button = h('button', { id: 'btn-armory', class: 'hud-btn', title: 'Your guns, and more to buy', on: { click: () => (button.blur(), open()) } }, 'Armory');
  button.type = 'button';
  document.getElementById('btn-settings')!.after(button);
  const visited = (): void => {
    seen = profile.me.cash;
    news = null;
    app.badge(null);
  };
  profile.on(({ changed }) => {
    if (!changed.has('cash') && !changed.has('guns')) return;
    if (opened) {
      if (step === 'look') render();
      return;
    }
    news = newGun(profile.me, seen);
    app.badge(news ? '!' : null);
  });

  return {
    open,
    update: (dt) => {
      page.purse.update(dt);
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
