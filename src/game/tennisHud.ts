import { cleanName } from '../net/protocol';
import '../styles/hoops.css';
import '../styles/tennis.css';
import { h, icon } from './dom';
import { setText } from './frameSavers';
import type { InputManager } from './inputManager';
import type { OnFootInputs } from './playerOnFoot';
import type { TennisHudState } from './tennisEngine';

const BALL = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M5.7 5.6c3.3 3.5 3.3 9.3 0 12.8M18.3 5.6c-3.3 3.5-3.3 9.3 0 12.8';

type Key = 'hit' | 'slice' | 'dive' | 'sprint';

/**
 * The tennis part of the screen: the score of a match or the rally while practicing, the calls, and on phones the
 * buttons to hit, slice, dive and run. Made of the same pieces as the basketball part (hoopsHud.ts), so that all
 * courts feel like one place.
 */
export class TennisHud {
  // The score of a match, with a ball next to whoever serves
  private readonly myName = h('span', { class: 'hoops-name' });
  private readonly myPoints = h('b', { class: 'tabular' }, '0');
  private readonly theirName = h('span', { class: 'hoops-name' });
  private readonly theirPoints = h('b', { class: 'tabular' }, '0');
  private readonly mySide = h('div', { class: 'hoops-side' }, this.myName, icon(BALL, 17), this.myPoints);
  private readonly theirSide = h('div', { class: 'hoops-side them' }, this.theirPoints, icon(BALL, 17), this.theirName);
  private readonly score = h('div', { class: 'hoops-score tennis-score' }, this.mySide, this.theirSide);

  // Knocking about
  private readonly rally = h('b', { class: 'tabular' });
  private readonly best = h('b', { class: 'tabular' });
  private readonly practice = h('div', { class: 'hoops-score alone' }, h('span', {}, 'Rally ', this.rally), h('span', {}, 'Best ', this.best));

  private readonly call = h('div', { class: 'hoops-line tennis-call hidden', aria: { live: 'polite' } });
  private readonly big = h('div', { class: 'hoops-big hidden' });

  private readonly keys: Record<Key, HTMLButtonElement> = {
    hit: h('button', { class: 'touch-btn hoops-shoot tennis-hit' }),
    slice: h('button', { class: 'touch-btn hoops-special' }, 'Slice'),
    dive: h('button', { class: 'touch-btn hoops-special' }, 'Dive'),
    sprint: h('button', { class: 'touch-btn hoops-turbo tennis-sprint' }, 'Sprint'),
  };
  private readonly pressed: Record<Key, boolean> = { hit: false, slice: false, dive: false, sprint: false };
  private readonly was = new Map<string, unknown>();

  constructor(
    private readonly root: HTMLElement,
    private readonly input: InputManager,
    private readonly me: () => string
  ) {
    root.append(h('div', { class: 'hoops-top' }, this.score, this.practice), this.call, this.big);
    for (const key of Object.keys(this.keys) as Key[]) this.holdable(key);
    const { hit, slice, dive, sprint } = this.keys;
    document.querySelector('.touch-left-col')!.prepend(h('div', { class: 'tennis-keys' }, slice, dive));
    document.querySelector('.touch-right-col')!.prepend(h('div', { class: 'tennis-keys' }, sprint, hit));
  }

  /** Adds what is pressed on the buttons here to the other controls. */
  public addPresses(inputs: OnFootInputs): void {
    if (this.input.held) return;
    const { hit, slice, dive, sprint } = this.pressed;
    inputs.shoot ||= hit;
    inputs.special ||= slice;
    inputs.jumpBlock ||= dive;
    inputs.sprint ||= sprint;
  }

  /** Call every frame. Null while the player is not on a tennis court. */
  public show(state: TennisHudState | null): void {
    this.set('shown', state !== null, (on) => {
      this.root.classList.toggle('hidden', !on);
      document.body.classList.toggle('on-tennis', on);
      if (!on) this.letGo();
    });
    const { against = null } = state ?? {};
    this.set('playing', against !== null, (on) => {
      document.body.classList.toggle('in-match', on);
      this.score.classList.toggle('hidden', !on);
      this.practice.classList.toggle('hidden', on);
    });
    if (!state) return;
    if (against !== null) {
      const name = this.me();
      // Nobody has given themselves a name yet
      setText(this.myName, name === cleanName('') ? 'You' : name);
      setText(this.theirName, against);
      setText(this.myPoints, String(state.mine));
      setText(this.theirPoints, String(state.theirs));
      this.set('serves', state.serves, (who) => {
        this.mySide.classList.toggle('has-ball', who === 'me');
        this.theirSide.classList.toggle('has-ball', who === 'them');
      });
    } else {
      setText(this.rally, String(state.rally));
      setText(this.best, String(state.best));
    }

    this.set('call', state.callout, (words) => {
      this.call.classList.toggle('hidden', !words);
      if (words) setText(this.call, words);
    });
    this.set('tone', state.calloutTone, (tone) => (this.call.dataset.tone = tone));
    this.set('big', state.big, (words) => {
      this.big.classList.toggle('hidden', !words);
      this.big.classList.toggle('words', words.length > 1);
      // A new element, so that each number plays the animation again
      this.big.replaceChildren(h('span', {}, words));
    });
    setText(this.keys.hit, state.serving ? 'Serve' : 'Hit');
    this.set('now', state.pressNow, (on) => this.keys.hit.classList.toggle('now', on));
  }

  /** Changes the page only when something did, since this runs every frame. */
  private set<T>(what: string, value: T, apply: (value: T) => void): void {
    if (this.was.get(what) === value) return;
    this.was.set(what, value);
    apply(value);
  }

  private holdable(key: Key): void {
    const el = this.keys[key];
    const set = (e: PointerEvent, on: boolean): void => {
      e.preventDefault();
      this.pressed[key] = on;
      el.classList.toggle('pressed', on);
    };
    el.addEventListener('pointerdown', (e) => {
      set(e, true);
      // Not every browser can keep a touch that slides off the button
      try {
        el.setPointerCapture(e.pointerId);
      } catch {}
    });
    for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(end, (e) => set(e, false));
  }

  private letGo(): void {
    for (const key of Object.keys(this.keys) as Key[]) {
      this.pressed[key] = false;
      this.keys[key].classList.remove('pressed');
    }
  }
}
