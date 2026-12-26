import { cleanName } from '../net/protocol';
import '../styles/hoops.css';
import { CELEBRATE } from './celebrations';
import { h, icon } from './dom';
import { setText } from './frameSavers';
import { HeldButtons } from './heldButtons';
import type { InputManager } from './inputManager';
import type { Advice, HoopsHudState, OnFootInputs } from './playerOnFoot';
import { inWords } from './sportMatch';

const BALL = 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M3 12h18M12 3v18M5.8 5.8c3.4 3.6 3.4 8.8 0 12.4M18.2 5.8c-3.4 3.6-3.4 8.8 0 12.4';

type Key = 'shoot' | 'special' | 'turbo' | 'pass';
const KEYS = ['shoot', 'special', 'turbo', 'pass'] as const;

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
  box: { words: 'Hold Box out to keep them away', keys: 'Hold Shift to box them out', tone: 'guard' },
  sealed: { words: 'Boxed out', tone: 'guard' },
  spin: { words: 'Boxed out. Spin past', keys: 'Boxed out. Spin past with Q', tone: 'bad' },
  rebound: { words: 'Get to the ring, jump when it closes', tone: 'good' },
  jump: { words: 'Jump', keys: 'Jump with Space', tone: 'good' },
  putback: { words: 'Put it back', keys: 'Put it back with Space', tone: 'good' },
  clear: { words: 'Take it back', tone: 'bad' },
  open: { words: 'Open', tone: 'good' },
  contested: { words: 'Contested', tone: 'bad' },
  covered: { words: 'Covered', tone: 'bad' },
  'get-open': { words: 'Get open and call for it', keys: 'Get open and call for it with Z', tone: 'plain' },
  pass: { words: 'He is open, pass it', keys: 'He is open, pass it with Z', tone: 'good' },
  stay: { words: 'Stay with your man', tone: 'guard' },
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

/** How long a thumb takes from the turbo button to the one to shoot with (ms). */
const ROLL_MS = 350;

/**
 * The basketball part of the screen while a game is on: the score, a line that says what happened or what to do, and
 * on phones the buttons to shoot, make a move and run.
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
    pass: h('button', { class: 'touch-btn hoops-pass hidden' }),
  };
  private readonly held = new HeldButtons(this.keys);
  /** The turbo button is for running right now. */
  private runs = true;
  /** When turbo was last held (ms, as performance.now()). */
  private turboAt = -Infinity;

  constructor(
    private readonly root: HTMLElement,
    private readonly input: InputManager,
    private readonly me: () => string,
    /** There are buttons on the screen. */
    private readonly touch: boolean
  ) {
    root.append(h('div', { class: 'hoops-top' }, this.game, this.meters), this.line, this.big);
    const { special, turbo, shoot, pass } = this.keys;
    document.querySelector('.touch-walking .touch-right-col')!.prepend(h('div', { class: 'hoops-keys' }, pass, special), h('div', { class: 'hoops-keys' }, turbo, shoot));
  }

  /** When a button here last went down or up (ms, as performance.now()). */
  public get changedAt(): number {
    return this.held.changedAt;
  }

  /** Adds what is pressed on the buttons here to the other controls. */
  public addPresses(inputs: OnFootInputs): void {
    const { held } = this;
    const [shoot, special, turbo, pass] = [held.has('shoot'), held.has('special'), held.has('turbo'), held.has('pass')];
    held.looked();
    if (this.input.held || !(shoot || special || turbo || pass)) return;
    inputs.shoot ||= shoot;
    inputs.special ||= special;
    inputs.pass ||= pass;
    // The thumb that runs also shoots, so a run lasts while it rolls from one button onto the other
    const now = performance.now();
    if (turbo) this.turboAt = now;
    inputs.sprint ||= turbo || (shoot && now - this.turboAt < ROLL_MS);
    // One thumb is enough to run at the basket. The same button also guards and boxes out, which goes its own way
    if (turbo && this.runs && !inputs.stick && !inputs.backward) inputs.forward = true;
  }

  /** Call every frame. Null while no game is on. */
  public show(state: HoopsHudState | null): void {
    const { changes } = this;
    changes.set('shown', state !== null, (on) => {
      this.root.classList.toggle('hidden', !on);
      document.body.classList.toggle('on-hoops', on);
      document.body.classList.toggle('in-match', on);
      if (!on) this.held.letGo();
    });
    if (!state?.match) return;
    this.showScore(state.match);
    this.showLine(state);
    this.showKeys(state);
    changes.set('turbo', Math.round(state.stamina * 50) * 2, (percent) => {
      this.turbo.style.transform = `scaleX(${percent / 100})`;
      this.keys.turbo.style.setProperty('--left', `${percent}%`);
    });
    changes.set('takeover', Math.round(state.takeover * 50) / 50, (share) => (this.takeover.style.transform = `scaleX(${share})`));
    changes.set('takes over', state.takeoverActive, (on) => this.meters.classList.toggle('on-fire', on));
  }

  private showScore(match: NonNullable<HoopsHudState['match']>): void {
    const { changes } = this;
    const count = match.countdown;
    changes.set('big', match.waiting ? `Waiting for ${match.name}` : count, (what) => {
      this.big.classList.toggle('hidden', !what);
      this.big.classList.toggle('words', what !== count);
      // A new element, so that each number plays the animation again
      this.big.replaceChildren(h('span', {}, String(what)));
    });
    const name = this.me();
    // Nobody has given themselves a name yet
    const mine = name === cleanName('') ? 'You' : name;
    changes.set('team', match.mates.length > 0, (on) => this.game.classList.toggle('team', on));
    setText(this.myName, inWords([mine, ...match.mates], '&'));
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
  private showLine({ callout, calloutTone, advice, buttons }: HoopsHudState): void {
    const { changes, line, touch } = this;
    const hint = callout || !advice ? null : HINTS[advice];
    // With a keyboard no button lights up for it
    const cheers = !touch && callout !== '' && buttons.now === 'special' && buttons.special === CELEBRATE;
    const words = cheers ? `${callout} · Q to celebrate` : callout || (hint ? (!touch && hint.keys) || hint.words : '');
    if (words) setText(line, words);
    changes.set('line', words !== '', (on) => line.classList.toggle('hidden', !on));
    changes.set('hint', hint !== null, (on) => line.classList.toggle('hint', on));
    changes.set('tone', hint ? hint.tone : calloutTone, (tone) => (line.dataset.tone = tone));
  }

  private showKeys({ buttons, defending }: HoopsHudState): void {
    const { changes, keys } = this;
    this.runs = buttons.turbo === 'Turbo';
    for (const key of KEYS) setText(keys[key], buttons[key]);
    changes.set('passes', buttons.pass !== '', (on) => keys.pass.classList.toggle('hidden', !on));
    changes.set('now', buttons.now, (now) => {
      for (const key of KEYS) keys[key].classList.toggle('now', key === now);
    });
    changes.set('defends', defending, (on) => document.body.classList.toggle('on-defense', on));
  }
}
