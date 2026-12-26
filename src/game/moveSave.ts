import type { Account } from './account';
import { h } from './dom';
import type { Profile, ProfileStore } from './profile';
import { askCard, who } from './saveCard';
import { saveIn, type SaveInLink } from './saveLink';

const PROBLEMS = {
  cut: 'Part of this link is missing. On your other device, open Me on the phone and copy the link again.',
  newer: 'This link is from a newer version of the game. Reload the page and open the link once more.',
  broken: 'There is no save in this link. On your other device, open Me on the phone and copy the link again.',
};

/** Asks before anything on this device is replaced. */
function ask(found: SaveInLink, here: Readonly<Profile>, account: Account): Promise<boolean> {
  if ('wrong' in found) return askCard('This link does not work', [h('p', {}, PROBLEMS[found.wrong])], [['Play without it', false]]);
  const isNew = here.intro === 'new';
  const { name } = found.save;
  const after = isNew ? 'It will be saved on this device.' : account.name ? `${here.name} stays in your account. Sign in to go back.` : `This replaces ${here.name} here for good.`;
  return askCard(
    `Play as ${name}?`,
    [who('In this link', found.save), isNew ? null : who('On this device now', here), h('p', {}, after)],
    [
      [`Play as ${name}`, true],
      [isNew ? 'Start new' : `Stay ${here.name}`, false],
    ]
  );
}

/**
 * Looks for a save from another device in the address, and uses it if the player says so. Call before the city
 * is built, since that starts where the save left off. `hold` stops the loading film while there is a question.
 */
export async function useSaveFromLink(profile: ProfileStore, account: Account, hold: (on: boolean) => void): Promise<void> {
  if (await readLink(profile, account, hold)) return;
  // A link opened in the page that is playing already only changes the part after the #
  window.addEventListener('hashchange', () => {
    void readLink(profile, account, () => {}).then((replaced) => {
      if (!replaced) return;
      profile.close();
      window.location.reload();
    });
  });
}

async function readLink(profile: ProfileStore, account: Account, hold: (on: boolean) => void): Promise<boolean> {
  const found = await saveIn(window.location.href);
  if (!found) return false;
  // Not in the address any longer than it has to be, where it could be bookmarked or shared by mistake
  history.replaceState(null, '', window.location.pathname + window.location.search);
  if ('save' in found && JSON.stringify(found.save) === JSON.stringify(profile.me)) return false;
  hold(true);
  const yes = await ask(found, profile.me, account);
  hold(false);
  if (!yes || !('save' in found)) return false;
  // Somebody else must not end up in this account
  if (account.name && found.save.id !== profile.me.id) {
    await account.save();
    account.forget();
  }
  profile.replace(found.save);
  return true;
}
