import '../styles/intro.css';
import { h, dollars } from './dom';
import { portraitOf } from './looks';
import type { Profile, ProfileStore } from './profile';
import { saveIn, type SaveInLink } from './saveLink';

const PROBLEMS = {
  cut: 'Part of this link is missing. On your other device, open Me on the phone and copy the link again.',
  newer: 'This link is from a newer version of the game. Reload the page and open the link once more.',
  broken: 'There is no save in this link. On your other device, open Me on the phone and copy the link again.',
};

/** "$4,210, 3 vehicles" */
export function belongings({ cash, owned }: Pick<Profile, 'cash' | 'owned'>): string {
  return `${dollars(cash)}, ${owned.length} vehicle${owned.length === 1 ? '' : 's'}`;
}

const who = (title: string, save: Readonly<Profile>): HTMLElement =>
  h(
    'div',
    { class: 'save-who' },
    h('img', { src: portraitOf(save.look), alt: '', width: 56, height: 70 }),
    h('div', {}, h('small', {}, title), h('strong', {}, save.name), h('span', {}, belongings(save)))
  );

/** Asks before anything on this device is replaced. */
function ask(found: SaveInLink, here: Readonly<Profile>): Promise<boolean> {
  return new Promise((resolve) => {
    const answer = (yes: boolean): void => {
      card.remove();
      resolve(yes);
    };
    const button = (text: string, yes: boolean, main = false): HTMLElement =>
      h('button', { class: `ph-btn wide${main ? ' main' : ''}`, on: { click: () => answer(yes) } }, text);
    const isNew = here.intro === 'new';
    const box =
      'wrong' in found
        ? [h('h2', {}, 'This link does not work'), h('p', {}, PROBLEMS[found.wrong]), button('Play without it', false, true)]
        : [
            h('h2', {}, `Play as ${found.save.name}?`),
            who('In this link', found.save),
            isNew ? null : who('On this device now', here),
            h('p', {}, isNew ? 'It will be saved on this device.' : `This replaces ${here.name} here for good.`),
            button(`Play as ${found.save.name}`, true, true),
            button(isNew ? 'Start new' : `Stay ${here.name}`, false),
          ];
    const card = h('div', { class: 'save-card', role: 'dialog', aria: { label: 'Save from another device', modal: 'true' } }, h('div', {}, ...box));
    // Nothing pressed here may reach the game behind
    card.addEventListener('keydown', (e) => e.stopPropagation());
    document.getElementById('app')!.append(card);
    card.querySelector('button')!.focus();
  });
}

/**
 * Looks for a save from another device in the address, and uses it if the player says so. Call before the city
 * is built, since that starts where the save left off. `hold` stops the loading film while there is a question.
 */
export async function useSaveFromLink(profile: ProfileStore, hold: (on: boolean) => void): Promise<void> {
  if (await readLink(profile, hold)) return;
  // A link opened in the page that is playing already only changes the part after the #
  window.addEventListener('hashchange', () => {
    void readLink(profile, () => {}).then((replaced) => {
      if (!replaced) return;
      profile.close();
      window.location.reload();
    });
  });
}

async function readLink(profile: ProfileStore, hold: (on: boolean) => void): Promise<boolean> {
  const found = await saveIn(window.location.href);
  if (!found) return false;
  // Not in the address any longer than it has to be, where it could be bookmarked or shared by mistake
  history.replaceState(null, '', window.location.pathname + window.location.search);
  if ('save' in found && JSON.stringify(found.save) === JSON.stringify(profile.me)) return false;
  hold(true);
  const yes = await ask(found, profile.me);
  hold(false);
  if (yes && 'save' in found) profile.replace(found.save);
  return yes;
}
