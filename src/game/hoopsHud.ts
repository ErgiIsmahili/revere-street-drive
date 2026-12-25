import { cleanName } from '../net/protocol';
import '../styles/hoops.css';
import { h, icon } from './dom';
import { setText } from './frameSavers';
import type { InputManager } from './inputManager';
import type { HoopsHudState, OnFootInputs } from './playerOnFoot';

const BALL = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3v18M5.8 5.8c3.4 3.6 3.4 8.8 0 12.4M18.2 5.8c-3.4 3.6-3.4 8.8 0 12.4';

type Key = 'shoot' | 'special' | 'turbo';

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
  private readonly mySide = h('div', { class: 'hoops-side' }, h('i', { class: 'hoops-me' }), this.myName, icon(BALL, 17), this.myScore);
  private readonly theirSide = h('div', { class: 'hoops-side them' }, this.theirScore, icon(BALL, 17), this.theirName, h('i', { class: 'hoops-them' }));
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
    giveBall: () => void
  ) {
    root.append(h('div', { class: 'hoops-top' }, this.game, this.practice, this.meters), this.line, this.big);
    for (const key of ['shoot', 'special', 'turbo'] as const) this.holdable(key);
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
    const share = (of: number) => `scaleX(${Math.round(of * 50) / 50})`;
    changes.set('turbo', share(state.stamina), (scale) => {
      this.turbo.style.transform = scale;
      this.keys.turbo.style.setProperty('--left', `${Math.round(state.stamina * 100)}%`);
    });
    changes.set('takeover', share(state.takeover), (scale) => (this.takeover.style.transform = scale));
    changes.set('takes over', state.takeoverActive, (on) => this.meters.classList.toggle('on-fire', on));
  }

  private showScore({ match, points, makes, attempts, streak }: HoopsHudState): void {
    if (!match) {
      setText(this.points, String(points));
      setText(this.made, `${makes}/${attempts}`);
      setText(this.streak, String(streak));
      return;
    }
    const { changes } = this;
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
    const big = match.waiting ? `Waiting for ${match.name}` : match.countdown ? String(match.countdown) : '';
    changes.set('big', big, (text) => {
      this.big.classList.toggle('hidden', !text);
      this.big.classList.toggle('words', match.waiting);
      // A new element, so that each number plays the animation again
      this.big.replaceChildren(h('span', {}, text));
    });
  }

  /** What just happened, and otherwise what to do. */
  private showLine({ callout, calloutColor, status, statusTone, match }: HoopsHudState): void {
    const text = callout || status;
    const { changes, line } = this;
    if (text) setText(line, text);
    changes.set('line', text !== '', (on) => line.classList.toggle('hidden', !on));
    changes.set('line color', callout ? calloutColor : '', (color) => (line.style.color = color));
    changes.set('tone', callout ? '' : statusTone, (tone) => (line.dataset.tone = tone));
    if (!match) changes.set('big', '', () => this.big.classList.add('hidden'));
  }

  private showKeys({ buttons, defending, match }: HoopsHudState): void {
    const { changes, keys } = this;
    this.defending = defending;
    for (const key of ['shoot', 'special', 'turbo'] as const) {
      setText(keys[key], buttons[key]);
      changes.set(`now ${key}`, buttons.now === key, (on) => keys[key].classList.toggle('now', on));
    }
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
    for (const key of ['shoot', 'special', 'turbo'] as const) {
      this.pressed[key] = false;
      this.keys[key].classList.remove('pressed');
    }
  }
}
