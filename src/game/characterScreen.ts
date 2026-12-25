import '../styles/intro.css';
import { NAME_LENGTH, cleanName, type LookChoice } from '../net/protocol';
import type { CharacterStage } from './characterStage';
import { h, icon } from './dom';
import { isShortcut } from './inputManager';
import { CHARACTERS, characterOf, portraitOf } from './looks';

export interface CharacterChoice {
  name: string;
  look: LookChoice;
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
  from: { look: LookChoice; /** Null for a new player, who gets an idea. */ name: string | null; /** One line under the title. */ line?: string }
): Promise<CharacterChoice | null> {
  const isNew = from.name === null;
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
  const faces = CHARACTERS.map((c, i) =>
    h(
      'button',
      { class: 'who-face', role: 'radio', aria: { label: `Person ${i + 1} of ${CHARACTERS.length}` }, on: { click: () => go(i, i > at ? 1 : -1) } },
      h('img', { src: portraitOf(lookAt(i)), alt: '', width: 118, height: 148, decoding: 'async', draggable: false })
    )
  );
  const strip = h('div', { class: 'who-faces', role: 'radiogroup', aria: { label: 'People' } }, ...faces);
  const colors = h('div', { class: 'who-shirts', role: 'radiogroup', aria: { label: 'Shirt color' } });
  const start = h('button', { class: 'ph-btn main wide who-start', on: { click: () => finish(true) } }, isNew ? 'Start driving' : 'Done');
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
      h('div', { class: 'who-name' }, input, another),
      h('div', { class: 'who-go' }, isNew ? null : h('button', { class: 'ph-btn', on: { click: () => finish(false) } }, 'Cancel'), start)
    )
  );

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

  let finish: (take: boolean) => void = () => {};
  return new Promise((resolve) => {
    const letGo = listen();
    finish = (take) => {
      letGo();
      input.blur();
      root.classList.add('leaving');
      root.inert = true;
      setTimeout(() => root.remove(), 450);
      const typed = input.value.trim() ? cleanName(input.value) : '';
      resolve(take ? { name: typed || suggested, look: lookAt(at) } : null);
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
      e.stopPropagation();
      const typing = e.target === input;
      if (e.code === 'Escape') {
        if (typing) input.blur();
        else if (!isNew) finish(false);
      } else if (e.code === 'Enter' && typing && !e.isComposing) {
        input.blur();
        start.focus({ preventScroll: true });
        e.preventDefault();
      } else if (!typing && (e.code === 'ArrowRight' || e.code === 'KeyD')) go(at + 1, 1);
      else if (!typing && (e.code === 'ArrowLeft' || e.code === 'KeyA')) go(at - 1, -1);
      else if (!typing && e.code === 'Enter' && !(e.target as Element).closest?.('button')) finish(true);
    };
    window.addEventListener('keydown', key, true);
    const letKeyboardIn = keepInView(root, input);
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

/**
 * Keeps a text field above the on-screen keyboard without the page moving. An iPhone otherwise pushes the whole
 * page up to show the field, unless it thinks the field is in view already, so for the moment of tapping it that
 * is where it is. After that the keyboard tells how tall it is, and the panel sits on top of it.
 */
function keepInView(root: HTMLElement, input: HTMLInputElement): () => void {
  const screen = window.visualViewport;
  const sit = (): void => {
    const typing = document.activeElement === input;
    const covered = screen ? Math.max(0, window.innerHeight - screen.height - screen.offsetTop) : 0;
    root.classList.toggle('typing', typing && (covered > 80 || window.matchMedia('(pointer: coarse)').matches));
    root.style.setProperty('--keyboard', `${Math.round(covered)}px`);
    if (window.scrollY !== 0) window.scrollTo(0, 0);
  };
  const tap = (e: TouchEvent): void => {
    if (document.activeElement === input) return;
    e.preventDefault();
    input.style.transform = 'translateY(-2000px)';
    input.focus({ preventScroll: true });
    requestAnimationFrame(() => (input.style.transform = ''));
  };
  const focus = (): void => {
    input.select();
    sit();
  };
  input.addEventListener('touchend', tap);
  input.addEventListener('focus', focus);
  input.addEventListener('blur', sit);
  screen?.addEventListener('resize', sit);
  screen?.addEventListener('scroll', sit);
  return () => {
    screen?.removeEventListener('resize', sit);
    screen?.removeEventListener('scroll', sit);
  };
}
