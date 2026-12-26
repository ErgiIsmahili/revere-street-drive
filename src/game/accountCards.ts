import { PIN_LENGTH, isEasyPin, isPin, nameKey } from '../net/accounts';
import { NAME_LENGTH, cleanName } from '../net/protocol';
import type { Account, Opened, Trouble } from './account';
import type { GameContext } from './context';
import { h } from './dom';
import { keepInView } from './keyboardRoom';
import { readProfile, type ProfileStore } from './profile';
import { askCard, showCard, who } from './saveCard';

/** What went wrong, for the player. */
export function inWords({ why, wait = 0 }: Trouble, name: string, pin: string): string {
  switch (why) {
    case 'taken':
      return `${name} is taken. If that is you, sign in. If not, pick another name.`;
    case 'unknown':
      return `Nobody plays as ${name} yet. Is it spelled right?`;
    case 'wrong':
      return 'That PIN is not right.';
    case 'wait': {
      const minutes = Math.ceil(wait / 60);
      return `Too many tries. Wait ${minutes === 1 ? 'a minute' : `${minutes} minutes`}.`;
    }
    case 'odd':
      if (nameKey(name) === null) return 'A name needs a letter or a number in it.';
      return isPin(pin) && isEasyPin(pin) ? 'That PIN is too easy to guess. Pick another one.' : `A PIN has ${PIN_LENGTH} digits.`;
    case 'out':
      return 'You are not signed in here any more.';
    default:
      return 'The server cannot be reached right now. Try again in a moment.';
  }
}

/** A field for four digits. A phone shows its number keys for it. */
export function pinField(label: string, hidden = false): HTMLInputElement {
  const field = h('input', {
    class: `ph-input pin${hidden ? ' secret' : ''}`,
    type: 'text',
    inputMode: 'numeric',
    pattern: '[0-9]*',
    maxLength: PIN_LENGTH,
    placeholder: 'PIN',
    autocomplete: 'off' as const,
    aria: { label },
    on: { input: () => (field.value = field.value.replace(/\D/g, '')) },
  });
  return field;
}

function nameField(value: string): HTMLInputElement {
  const field = h('input', { class: 'ph-input', type: 'text', value, maxLength: NAME_LENGTH, placeholder: 'Name', autocomplete: 'off', spellcheck: false, enterKeyHint: 'next', aria: { label: 'Name' } });
  field.setAttribute('autocorrect', 'off');
  field.setAttribute('autocapitalize', 'words');
  return field;
}

interface Form {
  title: string;
  line: string;
  /** What to start with, or null to ask for a PIN only. */
  name: string | null;
  /** A new PIN can be read while it is typed, a known one cannot. */
  pin: 'new' | 'known';
  button: string;
  /** Offers to sign in after all, with that name. */
  other?: (name: string) => void;
  /** Resolves to what went wrong, or to null when all is done. */
  send(name: string, pin: string): Promise<string | null>;
}

/** Asks for a name and a PIN. Resolves to whether it worked, or false when the player closed it. */
function formCard({ title, line, name, pin, button, other, send }: Form): Promise<boolean> {
  return new Promise((resolve) => {
    const nameBox = name === null ? null : nameField(name);
    const pinBox = pinField(pin === 'new' ? 'New PIN' : 'PIN', pin === 'known');
    pinBox.enterKeyHint = 'go';
    const said = h('p', { class: 'account-said', aria: { live: 'polite' } });
    const go = h('button', { class: 'ph-btn main wide', type: 'submit' }, button);
    const cancel = h('button', { class: 'ph-btn wide', on: { click: () => done(false) } }, 'Cancel');
    const instead = other && h('button', { class: 'account-link', on: { click: () => (done(false), other(nameBox?.value ?? '')) } }, 'I have a PIN already: sign in');
    let busy = false;
    const submit = async (e: Event): Promise<void> => {
      e.preventDefault();
      if (busy) return;
      const typed = nameBox ? nameBox.value.trim() : '';
      if (nameBox && !typed) return nameBox.focus();
      if (!isPin(pinBox.value)) {
        said.textContent = pinBox.value ? `A PIN has ${PIN_LENGTH} digits.` : '';
        return pinBox.focus();
      }
      busy = go.disabled = true;
      go.textContent = 'One moment…';
      said.textContent = '';
      const problem = await send(nameBox ? cleanName(typed) : '', pinBox.value);
      if (problem === null) return done(true);
      busy = go.disabled = false;
      go.textContent = button;
      said.textContent = problem;
    };
    const form = h('form', { class: 'account-form', on: { submit: (e: Event) => void submit(e) } }, h('div', { class: 'account-fields' }, nameBox, pinBox), said, go, cancel, instead);
    // The keyboard of the screen below
    (document.activeElement as HTMLElement | null)?.blur();
    const card = showCard(title, h('h2', {}, title), h('p', {}, line), form);
    const end = keepInView(card, nameBox ? [nameBox, pinBox] : [pinBox]);
    const done = (worked: boolean): void => {
      end();
      card.remove();
      resolve(worked);
    };
    card.addEventListener('keydown', (e) => e.code === 'Escape' && !busy && done(false));
    // On a phone the keyboard would cover half of it before anybody has read it
    if (window.matchMedia('(pointer: fine)').matches) (nameBox && !nameBox.value ? nameBox : pinBox).focus();
  });
}

/** Signs in with a name and a PIN, asks before it replaces somebody here, and loads the page again with that player. */
export async function signIn(account: Account, profile: ProfileStore, name = ''): Promise<void> {
  const { me } = profile;
  let found: Parameters<Account['accept']>[0] | null = null;
  const worked = await formCard({
    title: 'Sign in',
    line: 'With the name and the PIN you picked.',
    name,
    pin: 'known',
    button: 'Sign in',
    send: async (typed, pin) => {
      const reply = await account.enter(typed, pin);
      if (!reply.ok) return inWords(reply, typed, pin);
      found = reply;
      return null;
    },
  });
  if (!worked || !found) return;
  const { save } = (found as Parameters<Account['accept']>[0]);
  const theirs = readProfile(save);
  const sure =
    me.intro === 'new' ||
    (await askCard(
      `Play as ${theirs.name}?`,
      [who('In your account', theirs), who('On this device now', me), h('p', {}, `This replaces ${me.name} here for good.`)],
      [
        [`Play as ${theirs.name}`, true],
        [`Stay ${me.name}`, false],
      ]
    ));
  if (!sure) return account.decline(found);
  account.accept(found);
  showCard('Loading', h('h2', {}, `Welcome back, ${theirs.name}`), h('p', {}, 'Loading your game…'));
  window.location.reload();
}

/** Puts whoever plays here on the server, with a PIN. */
export function keepWithPin(account: Account, profile: ProfileStore): Promise<boolean> {
  const { name } = profile.me;
  return formCard({
    title: `Keep ${name} with a PIN`,
    line: 'Then you can go on as the same player on any phone or computer. Do not use the PIN of your phone or your bank.',
    name,
    pin: 'new',
    button: 'Save',
    other: (typed) => void signIn(account, profile, typed),
    send: async (typed, pin) => {
      const reply = await account.make(typed, pin);
      return reply.ok ? null : inWords(reply, typed, pin);
    },
  });
}

export function changePin(account: Account): Promise<boolean> {
  return formCard({
    title: `New PIN for ${account.name}`,
    line: 'Your other devices have to sign in again with it.',
    name: null,
    pin: 'new',
    button: 'Change PIN',
    send: async (_, pin) => {
      const reply = await account.changePin(pin);
      return reply.ok ? null : inWords(reply, account.name ?? '', pin);
    },
  });
}

/**
 * Goes on with the save from the server if the player has been somewhere else since. Call before the city is built, like
 * useSaveFromLink(). They are only asked when both have something to lose.
 */
export async function useSaveFromServer(opened: Opened, account: Account, profile: ProfileStore, hold: (on: boolean) => void): Promise<void> {
  if (opened.is !== 'newer' || !account.name) return;
  const answer = opened.apart ? await whichOne(opened.save, profile, hold) : opened.save;
  account.choose(answer);
  if (!answer) return;
  // The loading film is on its way to where this device left off, and the game must start where the film ends
  profile.close();
  window.location.reload();
  await new Promise(() => {});
}

/** Both have something to lose. Resolves to the save from the server, or to null for the one on this device. */
async function whichOne(save: object, profile: ProfileStore, hold: (on: boolean) => void): Promise<object | null> {
  hold(true);
  const answer = await askCard(
    'Which game do you want to keep?',
    [who('In your account', readProfile(save)), who('On this device', profile.me), h('p', {}, 'You played in two places at once. The one you do not keep is lost.')],
    [
      ['Keep the one in my account', save],
      ['Keep the one on this device', null],
    ]
  );
  hold(false);
  return answer;
}

/** Says so when the player has gone on somewhere else, or was signed out from there. */
export function watchAccount({ account, input, toast }: GameContext): void {
  let told = false;
  const look = (): void => {
    if (told || account.state !== 'elsewhere') return;
    told = true;
    input.hold('account', true);
    void askCard(
      `${account.name} is playing somewhere else`,
      [h('p', {}, 'You can only play in one place at a time. If you go on here, the other game stops.')],
      [['Go on here', null]]
    ).then(() => window.location.reload());
  };
  account.on((_, why) => {
    if (why === 'out') toast('You were signed out. Sign in again under Me on your phone.', 5);
    look();
  });
  look();
}
