import '../styles/intro.css';
import { PIN_LENGTH, isPin } from '../net/accounts';
import { NAME_LENGTH, cleanName, type LookChoice } from '../net/protocol';
import { pinField } from './accountCards';
import type { CharacterStage } from './characterStage';
import { h, icon } from './dom';
import { isShortcut } from './inputManager';
import { keepInView } from './keyboardRoom';
import { CHARACTERS, characterOf, portraitOf } from './looks';

export interface CharacterChoice {
  name: string;
  look: LookChoice;
}

/** For players whose game is kept on the server. */
export interface Keeper {
  /** Called before the choice counts, with the PIN of a new player or null. Resolves to what is in the way, or to null. */
  keep(choice: CharacterChoice, pin: string | null): Promise<{ taken?: boolean; offline?: boolean; words: string } | null>;
  /** Somebody who has a name and a PIN already. Null when no PIN is asked for. */
  signIn: ((name: string) => void) | null;
}

/** Names to start from, so that nobody has to think of one. All Revere, and all short enough. */
const NAME_IDEAS = [
  'Roast Beef', 'Fried Clam', 'Chowder', 'Sandcastle', 'Big Dipper', 'Cyclone', 'High Tide', 'Low Tide', "Nor'easter",
  'Triple Decker', 'Seagull', 'Sea Breeze', 'Salt Water', 'Blue Liner', 'Wonderland', 'Night Owl', 'Boardwalk', 'Sand Dollar',
  'Beach Day', 'Lighthouse', 'Onion Rings', 'Cannoli', 'Rip Tide', 'Sunscreen', 'Flip Flop', 'Space Saver', 'Bell Circle',
  'Extra Sauce', 'Curbside', 'Slush', 'Beachcomber',
];

const LEFT = 'M15 5l-7 7 7 7';
const RIGHT = 'M9 5l7 7-7 7';
const DICE = 'M5.5 3.5h13a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2zM8.2 8.2h.01M15.8 8.2h.01M12 12h.01M8.2 15.8h.01M15.8 15.8h.01';

/** Radians the person turns for each pixel dragged. */
const TURN = 0.011;
/** A quick stroke, in milliseconds and pixels, is a swipe to the next person. Anything slower turns the one who is there. */
const SWIPE = { within: 350, atLeast: 36 };

/** "Roast Beef 47": the same name with a number after it. */
function numbered(name: string): string {
  const base = [...name.replace(/ \d+$/, '')].slice(0, NAME_LENGTH - 3).join('').trim();
  return `${base} ${10 + Math.floor(Math.random() * 90)}`;
}

/** A name nobody was offered yet in this visit. */
function nameIdeas(): () => string {
  let left: string[] = [];
  return () => {
    if (left.length === 0) left = [...NAME_IDEAS];
    return left.splice(Math.floor(Math.random() * left.length), 1)[0];
  };
}

/**
 * Who do you want to be? The person stands in the street (characterStage.ts); this is everything on top of
 * them: going through people, shirt colors, the name and one button. Settles with the choice, or with null
 * when somebody who already has a character changed their mind.
 */
export function chooseCharacter(
  stage: CharacterStage,
  from: { look: LookChoice; /** Null for a new player, who gets an idea. */ name: string | null; /** One line under the title. */ line?: string; keeper?: Keeper | null }
): Promise<CharacterChoice | null> {
  const isNew = from.name === null;
  const keeper = from.keeper ?? null;
  const signIn = keeper?.signIn;
  const idea = nameIdeas();
  let suggested = idea();
  let at = CHARACTERS.indexOf(characterOf(from.look));
  /** The shirt picked for each person, kept while going through the others. */
  const shirts = new Map<string, string>();
  if (from.look.shirt) shirts.set(from.look.person, from.look.shirt);
  const lookAt = (i: number): LookChoice => {
    const { person } = CHARACTERS[(i + CHARACTERS.length) % CHARACTERS.length];
    const shirt = shirts.get(person);
    return shirt ? { person, shirt } : { person };
  };

  const input = h('input', {
    id: 'who-name',
    class: 'ph-input',
    type: 'text',
    value: from.name ?? suggested,
    maxLength: NAME_LENGTH,
    autocomplete: 'off',
    spellcheck: false,
    enterKeyHint: 'done',
    aria: { label: 'Your name' },
  });
  input.setAttribute('autocorrect', 'off');
  input.setAttribute('autocapitalize', 'words');
  const another = h(
    'button',
    {
      class: 'who-dice',
      title: 'Another name',
      aria: { label: 'Another name' },
      on: {
        click: () => {
          suggested = idea();
          input.value = suggested;
        },
      },
    },
    icon(DICE, 22)
  );
  const pin = signIn ? pinField('PIN, four digits') : null;
  if (pin) pin.enterKeyHint = 'done';
  const HINT = 'Pick a PIN to play on any device.';
  const note = h('p', { aria: { live: 'polite' } }, HINT);
  const say = (words: string | null): void => {
    note.textContent = words ?? HINT;
    note.classList.toggle('problem', words !== null);
    notes.classList.toggle('hidden', !signIn && words === null);
  };
  const notes = h(
    'div',
    { class: `who-note${signIn ? '' : ' hidden'}` },
    note,
    signIn ? h('button', { class: 'account-link', on: { click: () => signIn(input.value === suggested ? '' : input.value) } }, 'Sign in') : null
  );
  const faces = CHARACTERS.map((c, i) =>
    h(
      'button',
      { class: 'who-face', role: 'radio', aria: { label: `Person ${i + 1} of ${CHARACTERS.length}` }, on: { click: () => go(i, i > at ? 1 : -1) } },
      h('img', { src: portraitOf(lookAt(i)), alt: '', width: 118, height: 148, decoding: 'async', draggable: false })
    )
  );
  const strip = h('div', { class: 'who-faces', role: 'radiogroup', aria: { label: 'People' } }, ...faces);
  const colors = h('div', { class: 'who-shirts', role: 'radiogroup', aria: { label: 'Shirt color' } });
  const start = h('button', { class: 'ph-btn main wide who-start', on: { click: () => void take() } });
  const starts = (text = isNew ? 'Start driving' : 'Done'): void => void (start.textContent = text);
  starts();
  const busy = h('span', { class: 'who-busy hidden', aria: { label: 'Loading' } });
  const free = h(
    'div',
    { class: 'who-stage' },
    h('button', { class: 'who-arrow', aria: { label: 'Previous person' }, on: { click: () => go(at - 1, -1) } }, icon(LEFT, 26)),
    busy,
    h('button', { class: 'who-arrow', aria: { label: 'Next person' }, on: { click: () => go(at + 1, 1) } }, icon(RIGHT, 26))
  );
  const root = h(
    'section',
    { id: 'who', class: 'who', aria: { label: isNew ? "Who's driving?" : 'Change character' } },
    free,
    h('div', { class: 'who-words' }, h('h2', {}, isNew ? "Who's driving?" : 'Change character'), from.line ? h('p', {}, from.line) : null),
    h(
      'div',
      { class: 'who-panel' },
      colors,
      strip,
      h('div', { class: 'who-names' }, h('div', { class: 'who-name' }, input, another), pin),
      notes,
      h('div', { class: 'who-go' }, isNew ? null : h('button', { class: 'ph-btn', on: { click: () => finish(null) } }, 'Cancel'), start)
    )
  );

  /** Done, once the server has nothing against it. */
  let asking = false;
  async function take(): Promise<void> {
    if (asking) return;
    const digits = pin?.value ?? '';
    if (digits && !isPin(digits)) {
      say(`A PIN has ${PIN_LENGTH} digits.`);
      return pin!.focus();
    }
    const typed = input.value.trim() ? cleanName(input.value) : '';
    const choice = { name: typed || suggested, look: lookAt(at) };
    if (keeper) {
      asking = root.inert = true;
      starts('One moment…');
      const problem = await keeper.keep(choice, digits || null);
      asking = root.inert = false;
      starts();
      if (problem) {
        const own = choice.name !== suggested;
        if (problem.taken && isNew && !own) input.value = suggested = numbered(suggested);
        say(problem.taken && isNew && !own ? `${choice.name} is taken. How about ${suggested}?` : problem.words);
        // They can start without, and pick one later
        if (problem.offline && pin) pin.value = '';
        return;
      }
    }
    finish(choice);
  }

  /** Brings somebody else in, and has the ones next to them ready. */
  function go(to: number, way: -1 | 1): void {
    const next = (to + CHARACTERS.length) % CHARACTERS.length;
    if (next === at) return;
    at = next;
    stage.show(lookAt(at), way);
    stage.expect([lookAt(at), lookAt(at + way), lookAt(at - way), lookAt(at + 2 * way)]);
    mark();
  }

  function mark(smooth = true): void {
    faces.forEach((face, i) => face.setAttribute('aria-checked', String(i === at)));
    const face = faces[at];
    strip.scrollTo({ left: face.offsetLeft - (strip.clientWidth - face.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'instant' });
    const { person, shirts: dyes } = CHARACTERS[at];
    const worn = shirts.get(person) ?? dyes[0];
    colors.replaceChildren(
      ...dyes.map((hex, i) =>
        h('button', {
          class: 'who-shirt',
          role: 'radio',
          style: `--shirt: ${hex}`,
          aria: { label: `Shirt ${i + 1} of ${dyes.length}`, checked: String(hex === worn) },
          on: {
            click: () => {
              if (i === 0) shirts.delete(person);
              else shirts.set(person, hex);
              stage.show(lookAt(at), 1);
              face.querySelector('img')!.src = portraitOf(lookAt(at));
              mark();
            },
          },
        })
      )
    );
  }

  /** Tells the stage which part of the screen is free for the person. */
  function fit(): void {
    const { left, right, top, bottom } = free.getBoundingClientRect();
    const [w, hgt] = [window.innerWidth, window.innerHeight];
    const upright = hgt > w;
    stage.frame = upright
      ? { left: 0, right: 1, top: 0.1, bottom: (bottom + 34) / hgt, from: 0.36 }
      : { left: left / w, right: right / w, top: top / hgt + 0.05, bottom: 1, from: hgt < 520 ? 0.42 : 0.24 };
  }

  let finish: (choice: CharacterChoice | null) => void = () => {};
  return new Promise((resolve) => {
    const letGo = listen();
    finish = (choice) => {
      letGo();
      input.blur();
      root.classList.add('leaving');
      root.inert = true;
      setTimeout(() => root.remove(), 450);
      resolve(choice);
    };
    document.getElementById('app')!.append(root);
    fit();
    mark(false);
    stage.expect([lookAt(at), lookAt(at + 1), lookAt(at - 1)]);
    // Comes up when the camera is there
    const come = window.setInterval(() => {
      if (stage.arrived) root.classList.add('on');
      busy.classList.toggle('hidden', !stage.waiting);
      if (!root.isConnected) window.clearInterval(come);
    }, 60);
  });

  /** Dragging, swiping and keys. Returns a function that ends it. */
  function listen(): () => void {
    let hold: { id: number; x: number; from: number; since: number; at: number } | null = null;
    const down = (e: PointerEvent): void => {
      if (hold || (e.target as Element).closest('button, input')) return;
      input.blur();
      hold = { id: e.pointerId, x: e.clientX, from: e.clientX, since: e.timeStamp, at: e.timeStamp };
      free.setPointerCapture(e.pointerId);
    };
    const move = (e: PointerEvent): void => {
      if (hold?.id !== e.pointerId) return;
      stage.turn(-(e.clientX - hold.x) * TURN, Math.max(0.008, (e.timeStamp - hold.at) / 1000));
      hold.x = e.clientX;
      hold.at = e.timeStamp;
    };
    const up = (e: PointerEvent): void => {
      if (hold?.id !== e.pointerId) return;
      const across = e.clientX - hold.from;
      const quick = e.timeStamp - hold.since < SWIPE.within;
      hold = null;
      if (e.type === 'pointerup' && quick && Math.abs(across) > SWIPE.atLeast) go(at + (across < 0 ? 1 : -1), across < 0 ? 1 : -1);
    };
    free.addEventListener('pointerdown', down);
    free.addEventListener('pointermove', move);
    free.addEventListener('pointerup', up);
    free.addEventListener('pointercancel', up);

    // Nothing pressed here may reach the game behind: N would open the map, F change the station
    const key = (e: KeyboardEvent): void => {
      if (isShortcut(e)) return;
      // A card on top has its own keys
      if (!root.contains(e.target as Node) && (e.target as Element).closest?.('.save-card')) return;
      e.stopPropagation();
      if (asking) return;
      const typing = e.target === input || e.target === pin;
      if (e.code === 'Escape') {
        if (typing) (e.target as HTMLElement).blur();
        else if (!isNew) finish(null);
      } else if (e.code === 'Enter' && typing && !e.isComposing) {
        (e.target as HTMLElement).blur();
        start.focus({ preventScroll: true });
        e.preventDefault();
      } else if (!typing && (e.code === 'ArrowRight' || e.code === 'KeyD')) go(at + 1, 1);
      else if (!typing && (e.code === 'ArrowLeft' || e.code === 'KeyA')) go(at - 1, -1);
      else if (!typing && e.code === 'Enter' && !(e.target as Element).closest?.('button')) void take();
    };
    window.addEventListener('keydown', key, true);
    const letKeyboardIn = keepInView(root, pin ? [input, pin] : [input]);
    input.addEventListener('blur', () => {
      // What others will see
      if (input.value.trim()) input.value = cleanName(input.value);
      else input.value = suggested;
    });
    const resize = (): void => {
      fit();
      mark(false);
    };
    window.addEventListener('resize', resize);
    return () => {
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', resize);
      letKeyboardIn();
    };
  }
}
