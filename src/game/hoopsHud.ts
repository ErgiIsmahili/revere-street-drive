import { cleanName } from '../net/protocol';
import '../styles/hoops.css';
import { h, icon } from './dom';
import { setText } from './frameSavers';
import type { InputManager } from './inputManager';
import type { Advice, HoopsHudState, OnFootInputs } from './playerOnFoot';

const BALL = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3v18M5.8 5.8c3.4 3.6 3.4 8.8 0 12.4M18.2 5.8c-3.4 3.6-3.4 8.8 0 12.4';

type Key = 'shoot' | 'special' | 'turbo';
const KEYS = ['shoot', 'special', 'turbo'] as const;

interface Hint {
  words: string;
  /** With a keyboard, where the buttons have no names. */
  keys?: string;
  tone: 'good' | 'bad' | 'guard' | 'plain';
}
const HINTS: Record<Advice, Hint> = {
  shoot: { words: 'Hold Shoot, let go in the green', keys: 'Hold Space, let go in the green', tone: 'plain' },
  guard: { words: 'Hold Guard to stay in front', keys: 'Hold Shift to stay in front', tone: 'guard' },
  front: { words: 'Get in front', tone: 'guard' },
  locked: { words: 'Locked in', tone: 'guard' },
  block: { words: 'Block it', keys: 'Block it with Space', tone: 'bad' },
  steal: { words: 'Steal it', keys: 'Steal it with Q', tone: 'good' },
  rebound: { words: 'Get the rebound', tone: 'good' },
  clear: { words: 'Take it back', tone: 'bad' },
  open: { words: 'Open', tone: 'good' },
  contested: { words: 'Contested', tone: 'bad' },
  covered: { words: 'Covered', tone: 'bad' },
};

/** Sets a class or a style only when it changes, since this runs every frame. */
class Changes {
  private readonly was = new Map<string, unknown>();
  public set<T>(key: string, value: T, apply: (value: T) => void): void {
    if (this.was.get(key) === value) return;
    this.was.set(key, value);
    apply(value);
  }
}

/**
 * The basketball part of the screen: the score of a game or how the shooting goes, a line that says what happened or
 * what to do, and on phones the buttons to shoot, make a move and run.
 */
export class HoopsHud {
  private readonly changes = new Changes();

  // The score of a game
  private readonly myName = h('span', { class: 'hoops-name' });
  private readonly myScore = h('b', { class: 'tabular' }, '0');
  private readonly theirName = h('span', { class: 'hoops-name' });
  private readonly theirScore = h('b', { class: 'tabular' }, '0');
  private readonly clock = h('span', { class: 'hoops-clock tabular', title: 'Seconds left to shoot' });
  private readonly mySide = h('div', { class: 'hoops-side' }, this.myName, icon(BALL, 17), this.myScore);
  private readonly theirSide = h('div', { class: 'hoops-side them' }, this.theirScore, icon(BALL, 17), this.theirName);
  private readonly game = h('div', { class: 'hoops-score' }, this.mySide, this.clock, this.theirSide);

  // Shooting around
  private readonly points = h('b', { class: 'tabular' });
  private readonly made = h('b', { class: 'tabular' });
  private readonly streak = h('b', { class: 'tabular' });
  private readonly practice = h(
    'div',
    { class: 'hoops-score alone' },
    h('span', {}, 'Points ', this.points),
    h('span', {}, 'Made ', this.made),
    h('span', {}, 'In a row ', this.streak)
  );

  private readonly turbo = h('i', { class: 'turbo' });
  private readonly takeover = h('i', { class: 'takeover' });
  private readonly meters = h(
    'div',
    { class: 'hoops-meters' },
    h('span', { title: 'Turbo: how much running is left' }, this.turbo),
    h('span', { title: 'Takeover: fills with good plays, then you are faster and shoot better' }, this.takeover)
  );
  private readonly line = h('div', { class: 'hoops-line hidden', aria: { live: 'polite' } });
  private readonly big = h('div', { class: 'hoops-big hidden' });

  private readonly keys: Record<Key, HTMLButtonElement> = {
    shoot: h('button', { class: 'touch-btn hoops-shoot' }),
    special: h('button', { class: 'touch-btn hoops-special' }),
    turbo: h('button', { class: 'touch-btn hoops-turbo' }),
  };
  private readonly pressed: Record<Key, boolean> = { shoot: false, special: false, turbo: false };
  private readonly freshBall = h('button', { class: 'touch-btn hoops-ball', aria: { label: 'New ball' } }, icon(BALL, 24));
  private defending = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly input: InputManager,
    private readonly me: () => string,
    /** There are buttons on the screen. */
    private readonly touch: boolean,
    giveBall: () => void
  ) {
    root.append(h('div', { class: 'hoops-top' }, this.game, this.practice, this.meters), this.line, this.big);
    for (const key of KEYS) this.holdable(key);
    this.freshBall.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (!input.held) giveBall();
    });
    document.querySelector('.touch-left-col')!.prepend(h('div', { class: 'hoops-keys' }, this.keys.special, this.freshBall));
    document.querySelector('.touch-right-col')!.prepend(h('div', { class: 'hoops-keys' }, this.keys.turbo, this.keys.shoot));
  }

  /** Adds what is pressed on the buttons here to the other controls. */
  public addPresses(inputs: OnFootInputs): void {
    const { shoot, special, turbo } = this.pressed;
    if (this.input.held || !(shoot || special || turbo)) return;
    inputs.shoot ||= shoot;
    inputs.special ||= special;
    inputs.sprint ||= turbo;
    // One thumb is enough to run at the basket
    if (turbo && !this.defending && !inputs.backward) inputs.forward = true;
  }

  /** Call every frame. Null while the player is not at a basketball court. */
  public show(state: HoopsHudState | null): void {
    const { changes } = this;
    changes.set('shown', state !== null, (on) => {
      this.root.classList.toggle('hidden', !on);
      document.body.classList.toggle('on-hoops', on);
      if (!on) this.letGo();
    });
    changes.set('playing', Boolean(state?.match), (on) => {
      document.body.classList.toggle('in-match', on);
      this.game.classList.toggle('hidden', !on);
      this.practice.classList.toggle('hidden', on);
    });
    if (!state) return;
    this.showScore(state);
    this.showLine(state);
    this.showKeys(state);
    changes.set('turbo', Math.round(state.stamina * 50) * 2, (percent) => {
      this.turbo.style.transform = `scaleX(${percent / 100})`;
      this.keys.turbo.style.setProperty('--left', `${percent}%`);
    });
    changes.set('takeover', Math.round(state.takeover * 50) / 50, (share) => (this.takeover.style.transform = `scaleX(${share})`));
    changes.set('takes over', state.takeoverActive, (on) => this.meters.classList.toggle('on-fire', on));
  }

  private showScore({ match, points, makes, attempts, streak }: HoopsHudState): void {
    const { changes } = this;
    const count = match?.countdown ?? 0;
    changes.set('big', match?.waiting ? `Waiting for ${match.name}` : count, (what) => {
      this.big.classList.toggle('hidden', !what);
      this.big.classList.toggle('words', what !== count);
      // A new element, so that each number plays the animation again
      this.big.replaceChildren(h('span', {}, String(what)));
    });
    if (!match) {
      setText(this.points, String(points));
      setText(this.made, `${makes}/${attempts}`);
      setText(this.streak, String(streak));
      return;
    }
    const name = this.me();
    // Nobody has given themselves a name yet
    setText(this.myName, name === cleanName('') ? 'You' : name);
    setText(this.theirName, match.name);
    setText(this.myScore, String(match.mine));
    setText(this.theirScore, String(match.theirs));
    setText(this.clock, String(match.clock));
    changes.set('hurry', match.clock <= 5, (on) => this.clock.classList.toggle('hurry', on));
    changes.set('ball', match.ball, (ball) => {
      this.mySide.classList.toggle('has-ball', ball === 'me');
      this.theirSide.classList.toggle('has-ball', ball === 'them');
    });
  }

  /** What just happened, and otherwise what to do. */
  private showLine({ callout, calloutTone, advice }: HoopsHudState): void {
    const { changes, line, touch } = this;
    const hint = callout || !advice ? null : HINTS[advice];
    const words = callout || (hint ? (!touch && hint.keys) || hint.words : '');
    if (words) setText(line, words);
    changes.set('line', words !== '', (on) => line.classList.toggle('hidden', !on));
    changes.set('hint', hint !== null, (on) => line.classList.toggle('hint', on));
    changes.set('tone', hint ? hint.tone : calloutTone, (tone) => (line.dataset.tone = tone));
  }

  private showKeys({ buttons, defending, match }: HoopsHudState): void {
    const { changes, keys } = this;
    this.defending = defending;
    for (const key of KEYS) setText(keys[key], buttons[key]);
    changes.set('now', buttons.now, (now) => {
      for (const key of KEYS) keys[key].classList.toggle('now', key === now);
    });
    changes.set('defends', defending, (on) => document.body.classList.toggle('on-defense', on));
    changes.set('one ball', match !== null, (on) => this.freshBall.classList.toggle('hidden', on));
  }

  private holdable(key: Key): void {
    const el = this.keys[key];
    const set = (e: PointerEvent, on: boolean) => {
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
    for (const key of KEYS) {
      this.pressed[key] = false;
      this.keys[key].classList.remove('pressed');
    }
  }
}
