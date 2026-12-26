import { changePin, keepWithPin, signIn } from './accountCards';
import type { Feature, GameContext } from './context';
import { dollars, h } from './dom';
import { setText } from './frameSavers';
import { portraitOf } from './looks';
import type { CourtRecord } from './profile';
import { belongings } from './saveCard';
import { linkTo } from './saveLink';

const PERSON = 'M12 12a4.2 4.2 0 1 0 0-8.4 4.2 4.2 0 0 0 0 8.4zM4 20.4c.7-3.9 3.9-6 8-6s7.3 2.1 8 6';
/** Seconds the button has to be held before everything is erased. */
const HOLD = 2;

/** "5 won, 3 lost" */
const record = ({ won, lost }: CourtRecord): string => (won + lost > 0 ? `${won} won, ${lost} lost` : 'No games yet');

/** Why they cannot change who they are right now, or null when they can. */
function whyNot({ whyStay, focus, player, tennis, car }: GameContext): string | null {
  if (player.activeCourt || tennis.activeCourt) return 'Finish your game first.';
  if (focus().on === 'passenger') return 'Get out of the car first.';
  return whyStay() ?? (!player.active && Math.abs(car.speed) > 0.7 ? 'Stop the car first.' : null);
}

/** "Me" on the phone: who the player is, what they have done, and where their save can go. */
export function mountPlayerApp(ctx: GameContext, does: { changeCharacter(): void; startOver(): void }): Feature {
  const { profile, phone, account } = ctx;
  const picture = h('img', { alt: '', width: 96, height: 120 });
  const name = h('strong', { class: 'me-name' });
  const owns = h('span', {});
  const change = h('button', { class: 'ph-btn wide', on: { click: () => (whyNot(ctx) ? sync() : does.changeCharacter()) } }, 'Change character');
  const why = h('p', { class: 'ph-note me-why hidden' });

  const line = (label: string): { row: HTMLElement; value: HTMLElement; extra: HTMLElement } => {
    const value = h('span', { class: 'tabular' });
    const extra = h('small', { class: 'tabular' });
    return { row: h('div', { class: 'me-line' }, h('span', { class: 'grow' }, label), h('div', {}, value, extra)), value, extra };
  };
  const rides = line('Midnight Rides');
  const hoops = line('Basketball');
  const tennis = line('Tennis');

  const kept = account.available ? accountCard(ctx, does.startOver) : null;
  const erase = eraseAll(() => void eraseEverywhere());
  const eraseEverywhere = async (): Promise<void> => {
    const reply = await account.erase();
    if (reply.ok) return does.startOver();
    ctx.toast('The server cannot be reached, so nothing was erased. Try again later.', 3.5);
    erase.again();
  };
  const app = phone.add({ id: 'me', name: 'Me', icon: PERSON, color: 'linear-gradient(160deg, #6f8bff, #3a4fc4)', order: 60, onOpen: () => sync() });

  const show = (l: ReturnType<typeof line>, value: string, extra: string): void => {
    setText(l.value, value);
    setText(l.extra, extra);
  };
  const best = ({ bestStreak }: CourtRecord): string => (bestStreak > 1 ? `Best run: ${bestStreak} in a row` : '');

  function sync(): void {
    const { me } = profile;
    const src = portraitOf(me.look);
    if (picture.getAttribute('src') !== src) picture.src = src;
    setText(name, me.name);
    setText(owns, belongings(me));
    show(rides, String(me.rides.count), me.rides.earned > 0 ? `${dollars(me.rides.earned)} earned` : '');
    show(hoops, record(me.hoops), best(me.hoops));
    show(tennis, record(me.tennis), best(me.tennis));
    const reason = whyNot(ctx);
    change.disabled = reason !== null;
    setText(why, reason ?? '');
    why.classList.toggle('hidden', reason === null);
    kept?.sync();
    erase.says(account.name);
  }

  app.page.append(
    h('div', { class: 'me-card' }, h('div', { class: 'me-picture' }, picture), h('div', { class: 'grow' }, name, owns)),
    change,
    why,
    kept?.body ?? '',
    h('div', { class: 'ph-card me-lines' }, rides.row, hoops.row, tennis.row),
    kept ? '' : fold('Move to another device', moveAway(ctx)),
    fold('Start over', erase)
  );
  profile.on(() => app.showing && sync());
  account.on(() => app.showing && sync());

  let age = 0;
  return {
    update: (dt) => {
      // Stopping the car or finishing a game makes the button work again
      age += dt;
      if (age < 0.4 || !app.showing) return;
      age = 0;
      sync();
    },
  };
}

/** A line that opens to show more. */
function fold(title: string, { body, onOpen }: { body: HTMLElement; onOpen?: () => void }): HTMLElement {
  const box = h('details', { class: 'me-fold' }, h('summary', {}, title), body);
  box.addEventListener('toggle', () => {
    if (!box.open) return;
    onOpen?.();
    box.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  });
  return box;
}

/** "a moment ago", "5 minutes ago" */
function ago(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return minutes < 1 ? 'a moment ago' : minutes === 1 ? 'a minute ago' : `${minutes} minutes ago`;
}

/** Whether the player is kept on the server, and what they can do about it. */
function accountCard(ctx: GameContext, startOver: () => void): { body: HTMLElement; sync(): void } {
  const { account, profile, toast } = ctx;
  const why = h('p', {});
  const guest = h(
    'div',
    {},
    h('strong', {}, 'Keep your player'),
    why,
    h(
      'div',
      { class: 'me-buttons' },
      h('button', { class: 'ph-btn main', on: { click: () => void keepWithPin(account, profile).then((yes) => yes && toast('Saved. Your name and PIN work on any device.', 4)) } }, 'Pick a PIN'),
      h('button', { class: 'ph-btn', on: { click: () => void signIn(account, profile) } }, 'Sign in')
    )
  );
  const title = h('strong', {});
  const when = h('p', {});
  const leave = h(
    'button',
    {
      class: 'ph-btn',
      on: {
        click: async () => {
          leave.disabled = true;
          const saved = await account.save();
          leave.disabled = false;
          if (saved) startOver();
          else toast('Not everything is saved yet. Try again when you are online.', 3.5);
        },
      },
    },
    'Sign out'
  );
  const member = h(
    'div',
    {},
    title,
    when,
    h(
      'div',
      { class: 'me-buttons' },
      h('button', { class: 'ph-btn', on: { click: () => void changePin(account).then((yes) => yes && toast('Your new PIN works from now on.', 3)) } }, 'Change PIN'),
      leave
    )
  );
  return {
    body: h('div', { class: 'ph-card me-account' }, guest, member),
    sync: () => {
      const { name, state, savedAgo } = account;
      guest.classList.toggle('hidden', name !== null);
      member.classList.toggle('hidden', name === null);
      setText(why, `With a PIN you can go on as ${profile.me.name} on any phone or computer.`);
      setText(title, state === 'behind' ? 'Waiting for a connection' : 'Your player is saved');
      const last = savedAgo === null ? '' : ` Last saved ${ago(savedAgo)}.`;
      setText(when, state === 'behind' ? `Everything is on this device, and goes along later.${last}` : `Sign in as ${name} with your PIN on any device.${last}`);
    },
  };
}

function moveAway({ profile, toast }: GameContext): { body: HTMLElement; onOpen: () => void } {
  // Worked out ahead of time, since a phone only shares something right after a tap
  let link = '';
  const byHand = h('input', { class: 'ph-input hidden', readOnly: true, aria: { label: 'The link' }, on: { focus: () => byHand.select() } });
  const copy = h(
    'button',
    {
      class: 'ph-btn',
      on: {
        click: () => {
          navigator.clipboard.writeText(link).then(
            () => {
              copy.textContent = 'Copied';
              setTimeout(() => (copy.textContent = 'Copy link'), 2000);
            },
            () => {
              // Not allowed to copy: they can still do it themselves
              byHand.value = link;
              byHand.classList.remove('hidden');
              byHand.select();
            }
          );
        },
      },
    },
    'Copy link'
  );
  const share = h(
    'button',
    {
      class: 'ph-btn main',
      on: {
        click: () => {
          navigator.share({ title: `${profile.me.name}'s game`, url: link }).catch((e: Error) => {
            if (e.name !== 'AbortError') toast('Sharing did not work. Copy the link instead.', 2.6);
          });
        },
      },
    },
    'Send link'
  );
  const buttons = h('div', { class: 'me-buttons' }, typeof navigator.share === 'function' ? share : null, copy);
  const body = h(
    'div',
    {},
    h('p', {}, 'Open this link on the other device and you go on there, with your money and your vehicles.'),
    h('p', { class: 'ph-note' }, 'Whoever opens the link can play as you, so only send it to yourself.'),
    buttons,
    byHand
  );
  const onOpen = (): void => {
    share.disabled = copy.disabled = true;
    void linkTo(profile.me, window.location.origin + window.location.pathname).then((made) => {
      link = made;
      share.disabled = copy.disabled = false;
    });
  };
  // The link always holds what they have now
  profile.on(({ money, changed }) => (money || changed.has('owned') || changed.has('name') || changed.has('look')) && body.closest('details')?.open && onOpen());
  return { body, onOpen };
}

/** Erasing takes holding the button, which nobody does by accident. */
function eraseAll(erase: () => void): { body: HTMLElement; says(account: string | null): void; again(): void } {
  let timer = 0;
  const stop = (): void => {
    window.clearTimeout(timer);
    timer = 0;
    button.classList.remove('holding');
  };
  const start = (e: Event): void => {
    e.preventDefault();
    if (timer) return;
    button.classList.add('holding');
    timer = window.setTimeout(() => {
      stop();
      button.disabled = true;
      erase();
    }, HOLD * 1000);
  };
  const isPress = (e: KeyboardEvent): boolean => e.code === 'Space' || e.code === 'Enter';
  const button = h(
    'button',
    {
      class: 'ph-btn danger wide me-erase',
      style: `--hold: ${HOLD}s`,
      on: {
        pointerdown: start,
        pointerup: stop,
        pointerleave: stop,
        pointercancel: stop,
        contextmenu: (e) => e.preventDefault(),
        keydown: (e) => isPress(e) && !e.repeat && start(e),
        keyup: stop,
        blur: stop,
      },
    },
    h('span', {}, 'Hold to erase everything')
  );
  const what = h('p', {});
  return {
    body: h('div', {}, what, button),
    says: (account) =>
      setText(what, `This erases your character, your money, your vehicles and your records ${account ? `on every device, and the name ${account} is free again` : 'on this device'}. It cannot be undone.`),
    again: () => (button.disabled = false),
  };
}
