import '../styles/tennis.css';
import { h } from './dom';
import { setText } from './frameSavers';
import type { InputManager } from './inputManager';
import type { OnFootInputs } from './playerOnFoot';
import type { TennisHudState } from './tennisEngine';

type Key = 'hit' | 'slice' | 'dive' | 'sprint';

/**
 * The tennis part of the screen: the score of a match or the rally while practicing, the calls, and on phones the
 * buttons to hit, slice, dive and run.
 */
export class TennisHud {
  private readonly myName = h('span', { class: 'tennis-name' });
  private readonly myPoints = h('b', { class: 'tabular' }, '0');
  private readonly theirName = h('span', { class: 'tennis-name' });
  private readonly theirPoints = h('b', { class: 'tabular' }, '0');
  private readonly mySide = h('div', { class: 'tennis-side' }, this.myName, h('i'), this.myPoints);
  private readonly theirSide = h('div', { class: 'tennis-side them' }, this.theirPoints, h('i'), this.theirName);
  private readonly score = h('div', { class: 'tennis-score' }, this.mySide, this.theirSide);
  private readonly rally = h('div', { class: 'tennis-rally tabular' });
  private readonly call = h('div', { class: 'tennis-call hidden', aria: { live: 'polite' } });
  private readonly big = h('div', { class: 'tennis-big hidden' });

  private readonly keys: Record<Key, HTMLButtonElement> = {
    hit: h('button', { class: 'touch-btn tennis-hit' }),
    slice: h('button', { class: 'touch-btn tennis-small' }, 'Slice'),
    dive: h('button', { class: 'touch-btn tennis-small' }, 'Dive'),
    sprint: h('button', { class: 'touch-btn tennis-sprint' }, 'Sprint'),
  };
  private readonly pressed: Record<Key, boolean> = { hit: false, slice: false, dive: false, sprint: false };
  private readonly was = new Map<string, unknown>();

  constructor(
    private readonly root: HTMLElement,
    private readonly input: InputManager,
    private readonly me: () => string
  ) {
    root.append(this.score, this.rally, this.call, this.big);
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
      this.rally.classList.toggle('hidden', on);
    });
    if (!state) return;
    if (against !== null) {
      setText(this.myName, this.me());
      setText(this.theirName, against);
      setText(this.myPoints, String(state.mine));
      setText(this.theirPoints, String(state.theirs));
      this.set('serves', state.serves, (who) => {
        this.mySide.classList.toggle('serves', who === 'me');
        this.theirSide.classList.toggle('serves', who === 'them');
      });
    } else setText(this.rally, state.best > 0 ? `Rally ${state.rally} · Best ${state.best}` : `Rally ${state.rally}`);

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
