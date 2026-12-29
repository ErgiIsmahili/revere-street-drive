import '../styles/guns.css';
import type { GunInfo } from '../data/guns';
import { h } from './dom';
import type { InputManager } from './inputManager';

/** What the screen shows with a gun in hand, and the buttons for thumbs. What they do is up to gunplay.ts. */

export interface GunPresses {
  look(dx: number, dy: number): void;
  /** The trigger goes down, or is let go of. */
  trigger(down: boolean): void;
  aim(): void;
  reload(): void;
  /** Changes to the next gun. */
  next(): void;
  away(): void;
}

export interface GunView {
  /** How far shots may stray, in pixels on this screen. */
  gap: number;
  /** The crosshair is on something that can be hit. */
  onTarget: boolean;
  zoomed: boolean;
  rounds: number;
  /** 0 to 1 while it is being loaded, otherwise null. */
  loaded: number | null;
  /** The round at the range, or null away from it. */
  round: { big: string; small: string; best: boolean } | null;
  /** What to do, for whoever has a mouse and keys. */
  words: readonly (string | { key: string })[] | null;
}

export class GunHud {
  private readonly cross = h('div', { class: 'gun-cross' }, h('i'), h('i'), h('i'), h('i'), h('b'));
  private readonly mark = h('div', { class: 'gun-hit' }, h('i'), h('i'), h('i'), h('i'));
  private readonly big = h('strong');
  private readonly small = h('span');
  private readonly round = h('div', { class: 'gun-round hidden' }, this.big, this.small);
  private readonly left = h('strong');
  private readonly all = h('span');
  private readonly which = h('div', { class: 'gun-which' });
  private readonly ammo: HTMLElement;
  private readonly words = h('div', { class: 'gun-words hidden' });
  private readonly page: HTMLElement;
  private readonly aimKey: HTMLButtonElement;
  private readonly swapKey: HTMLButtonElement;
  /** Where the right thumb looks around. It covers the picture there, so a mouse has to be listened to here too. */
  public readonly look = h('div', { class: 'gun-look', aria: { hidden: 'true' } });
  /** Lets go of everything the thumbs hold. */
  private readonly letGos: (() => void)[] = [];
  /** So many rounds left are few. */
  private few = 3;
  private said = '';
  private on = false;

  constructor(input: InputManager, presses: GunPresses) {
    this.ammo = h('div', { class: 'gun-ammo', aria: { label: 'Rounds left' } }, this.which, this.left, this.all, h('u'));
    this.page = h('div', { class: 'guns hidden' }, this.cross, this.mark, this.round, this.ammo, this.words);

    this.drag(this.look, input, presses);
    const fire = h('button', { class: 'touch-btn gun-fire', aria: { label: 'Shoot' } }, 'Fire');
    // The thumb that shoots also aims
    this.drag(fire, input, presses, (down) => {
      fire.classList.toggle('pressed', down);
      presses.trigger(down);
    });
    const key = (name: string, cls: string, act: () => void): HTMLButtonElement =>
      h('button', { class: cls, on: { pointerdown: (e) => (e.preventDefault(), input.held || act()) } }, name);
    this.aimKey = key('Aim', 'touch-btn gun-aim', () => presses.aim());
    this.swapKey = key('Swap', 'touch-btn gun-swap hidden', () => presses.next());
    const keys = h('div', { class: 'gun-keys' }, fire, this.aimKey, this.swapKey, key('Load', 'touch-btn gun-load', () => presses.reload()), key('Put away', 'touch-pill gun-away', () => presses.away()));
    document.querySelector('.touch-walking')!.append(keys);
    document.getElementById('app')!.append(this.look, this.page);
  }

  /** What is in hand, and what it looks like. */
  public setGun({ name, rounds }: GunInfo, picture: HTMLElement): void {
    this.all.textContent = ` / ${rounds}`;
    this.few = Math.ceil(rounds / 4);
    this.which.title = name;
    picture.firstElementChild!.setAttribute('preserveAspectRatio', 'xMaxYMax meet');
    this.which.replaceChildren(picture);
  }

  /** Whether there is another one to change to. */
  public setSwap(more: boolean): void {
    this.swapKey.classList.toggle('hidden', !more);
  }

  public setOn(on: boolean): void {
    if (this.on === on) return;
    this.on = on;
    this.page.classList.toggle('hidden', !on);
    document.body.classList.toggle('gun-out', on);
    if (!on) for (const letGo of this.letGos) letGo();
  }

  public hit(down: boolean): void {
    const { mark } = this;
    mark.classList.remove('hit', 'down');
    void mark.offsetWidth; // starts the animation over
    mark.classList.add(down ? 'down' : 'hit');
  }

  public show({ gap, onTarget, zoomed, rounds, loaded, round, words }: GunView): void {
    this.cross.style.setProperty('--gap', `${Math.max(3, gap).toFixed(1)}px`);
    this.cross.classList.toggle('on', onTarget);
    this.aimKey.classList.toggle('on', zoomed);
    write(this.left, String(rounds));
    this.ammo.classList.toggle('low', rounds <= this.few && loaded === null);
    this.ammo.classList.toggle('loading', loaded !== null);
    if (loaded !== null) this.ammo.style.setProperty('--loaded', `${Math.round(loaded * 100)}%`);
    this.round.classList.toggle('hidden', !round);
    if (round) {
      write(this.big, round.big);
      write(this.small, round.small);
      this.round.classList.toggle('best', round.best);
    }
    const said = JSON.stringify(words);
    if (said === this.said) return;
    this.said = said;
    this.words.classList.toggle('hidden', !words);
    this.words.replaceChildren(...(words ?? []).map((w) => (typeof w === 'string' ? w : h('kbd', {}, w.key))));
  }

  /** One thumb on an element: every move looks around, wherever it slides to. */
  private drag(el: HTMLElement, input: InputManager, presses: GunPresses, hold?: (down: boolean) => void): void {
    let finger: number | null = null;
    let [x, y] = [0, 0];
    const letGo = (): void => {
      if (finger === null) return;
      finger = null;
      hold?.(false);
    };
    this.letGos.push(letGo);
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (finger !== null || input.held || (!hold && e.pointerType === 'mouse')) return;
      finger = e.pointerId;
      [x, y] = [e.clientX, e.clientY];
      // Not every browser can keep a touch that slides out
      try {
        el.setPointerCapture(e.pointerId);
      } catch {}
      hold?.(true);
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== finger) return;
      presses.look(e.clientX - x, e.clientY - y);
      [x, y] = [e.clientX, e.clientY];
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(end, (e) => e.pointerId === finger && letGo());
  }
}

function write(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
