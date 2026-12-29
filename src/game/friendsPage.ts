import { getDistrictName, snapToNearestRoad } from '../data/revereCity';
import { vehicleInfo } from '../data/vehicles';
import { CODE_LENGTH, MAX_PLAYERS, PLAYER_COLORS, readCode } from '../net/protocol';
import type { OtherPlayer } from '../net/room';
import type { GameContext } from './context';
import { h, icon } from './dom';
import { setText } from './frameSavers';
import { sayDistance } from './gpsGuide';
import { NPC_CAR_FLEET } from './npcVehicleFleet';
import type { OpenCity } from './openCity';

const PERSON = 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.5 20.5a7.5 7.5 0 0 1 15 0';
const SHARE = 'M12 15V3M8 7l4-4 4 4M5 12v7a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7';
/** This near to the middle of a court, somebody is at it (m). */
const AT_COURT = 22;
/** Further from the middle of a street than this, they are not on it (m). */
const ON_STREET = 26;

/** Something to tell the player on the Friends page, and what they can do about it. */
export interface Notice {
  text: string;
  button?: { label: string; press: () => void };
}

/** What the page shows and what its buttons do, which friends.ts looks after. */
interface Does {
  /** Meeting whoever else is playing. Null where there is no such thing. */
  city: OpenCity | null;
  notice(): Notice | null;
  waiting(): string;
  lastRoom(): string | null;
  start(): void;
  join(code: string): void;
  leave(): void;
  meet(player: OtherPlayer): void;
  drive(player: OtherPlayer): void;
}

interface Row {
  player: OtherPlayer;
  box: HTMLElement;
  doing: HTMLElement;
  far: HTMLElement;
  buttons: HTMLElement;
}

export interface FriendsPage {
  /** When something about the room has changed. */
  draw(): void;
  /** Once a second, for where everybody is. */
  refresh(): void;
}

/** The page of the Friends app: alone, on the way in, or with everyone who is there. */
export function friendsPage(ctx: GameContext, page: HTMLElement, does: Does): FriendsPage {
  const { room } = ctx;
  let rows: Row[] = [];

  const notice = (): HTMLElement | null => {
    const now = does.notice();
    if (!now) return null;
    const { text, button } = now;
    const press = button && h('button', { class: 'ph-btn main wide', on: { click: button.press } }, button.label);
    return h('div', { class: 'ph-card friends-notice', role: 'status' }, h('p', {}, text), press);
  };

  /** The switch for the open city, and how it is going there. */
  const cityCard = (): HTMLElement | null => {
    const { city } = does;
    if (!city) return null;
    const box = h('input', { type: 'checkbox', checked: city.on, on: { change: () => city.set(box.checked) } });
    const { size } = room.others;
    let words = 'Switch it on to drive around with whoever else is playing.';
    if (city.here) words = size ? `${size === 1 ? 'Somebody else is' : `${size} others are`} driving around right now.` : 'Nobody else is driving right now. Whoever starts the game turns up here.';
    else if (city.on) words = 'Looking for others…';
    return h('div', { class: 'ph-card friends-city' }, h('label', { class: 'toggle-row' }, 'Open city', box), h('p', { class: 'ph-note', role: 'status' }, words));
  };

  /** Everything for being only with friends. */
  const withFriends = (): (HTMLElement | null | false)[] => {
    const last = does.lastRoom();
    return [
      h('button', { class: 'ph-btn main wide friends-start', on: { click: does.start } }, 'Start a room'),
      h('div', { class: 'ph-label' }, 'Or type the code of a friend’s room'),
      codeField(does.join),
      last !== null && h('button', { class: 'ph-btn wide friends-last', on: { click: () => does.join(last) } }, `Back to ${last}`),
    ];
  };

  const alone = (): (HTMLElement | null | false)[] => [
    h('div', { class: 'friends-crowd', aria: { hidden: 'true' } }, ...PLAYER_COLORS.map((color) => face(color, icon(PERSON, 22)))),
    h('p', { class: 'friends-lead' }, `Up to ${MAX_PLAYERS} of you, each driving on your own, all in the same Revere.`),
    notice(),
    cityCard(),
    does.city && h('div', { class: 'ph-label friends-only' }, 'Only you and your friends'),
    ...withFriends(),
  ];

  /** In the open city. */
  const amongOthers = (): (HTMLElement | null | false)[] => {
    rows = [...room.others.values()].sort((a, b) => a.slot - b.slot).map(friend);
    const { hidden } = room;
    return [
      notice(),
      cityCard(),
      h('div', { class: 'ph-label' }, `${room.others.size + 1} of ${MAX_PLAYERS} here`),
      h('div', { class: 'ph-card' }, person(room.slot, ctx.profile.me.name, h('span', { class: 'friends-doing' }, 'You')), ctx.others.along.welcomeSwitch()),
      ...rows.map((row) => row.box),
      hidden > 0 && h('button', { class: 'ph-btn wide friends-more', on: { click: () => room.hideNobody() } }, hidden === 1 ? 'Show the one you have hidden' : `Show the ${hidden} you have hidden`),
      shareButton(ctx, null),
      h('div', { class: 'ph-label friends-only' }, 'Only you and your friends'),
      ...withFriends(),
    ];
  };

  const joining = (): HTMLElement[] => [
    h('div', { class: 'friends-wait', role: 'status' }, h('span', { class: 'friends-spin' }), h('p', {}, does.waiting())),
    h('button', { class: 'ph-btn wide', on: { click: does.leave } }, 'Cancel'),
  ];

  const together = (): (HTMLElement | null | false)[] => {
    const code = room.code ?? '';
    rows = [...room.others.values()].sort((a, b) => a.slot - b.slot).map(friend);
    return [
      room.state === 'lost' && h('div', { class: 'ph-card friends-notice', role: 'status' }, h('p', {}, 'Connection lost. Getting back in…')),
      h(
        'div',
        { class: 'ph-card friends-room' },
        h('div', { class: 'ph-label' }, 'Room code'),
        h('div', { class: 'friends-letters', role: 'img', aria: { label: [...code].join(' ') } }, ...[...code].map((letter) => h('span', {}, letter))),
        shareButton(ctx, code)
      ),
      h('div', { class: 'ph-label' }, `${room.others.size + 1} of ${MAX_PLAYERS} here`),
      h('div', { class: 'ph-card' }, person(room.slot, ctx.profile.me.name, h('span', { class: 'friends-doing' }, 'You')), ctx.others.along.welcomeSwitch()),
      ...rows.map((row) => row.box),
      room.others.size === 0 && h('p', { class: 'ph-note friends-empty' }, 'Nobody else is here yet. Whoever opens your link lands right in this room.'),
      h('button', { class: 'ph-btn danger wide friends-leave', on: { click: does.leave } }, 'Leave the room'),
      h('p', { class: 'ph-note' }, 'The code works for a day after everyone has left.'),
    ];
  };

  const friend = (player: OtherPlayer): Row => {
    const doing = h('span', { class: 'friends-doing' });
    const far = h('span', { class: 'friends-far tabular' });
    const inCity = does.city?.here === true;
    const buttons = h(
      'div',
      { class: `friends-buttons hidden${inCity ? ' three' : ''}` },
      h('button', { class: 'ph-btn', on: { click: () => does.meet(player) } }, 'Meet up'),
      h('button', { class: 'ph-btn', on: { click: () => does.drive(player) } }, 'Drive there'),
      inCity && h('button', { class: 'ph-btn', aria: { label: `Hide ${player.card.name}` }, on: { click: () => room.hide(player.id) } }, 'Hide')
    );
    return { player, doing, far, buttons, box: h('div', { class: 'ph-card' }, person(player.slot, player.card.name, doing, far), buttons) };
  };

  const refresh = (): void => {
    const me = ctx.focus();
    for (const { player, box, doing, far, buttons } of rows) {
      const at = whereIs(ctx, player);
      box.classList.toggle('friends-gone', player.away || player.lost);
      const riding = player.pose?.kind === 'passenger' && player.pose.driver === room.me;
      setText(doing, whatTheyDo(ctx, player));
      setText(far, at && !riding ? sayDistance(Math.hypot(at.x - me.x, at.z - me.z)) : '');
      buttons.classList.toggle('hidden', !at || riding);
    }
  };

  /** The page as it was last put together, to leave it alone while somebody is typing in it. */
  let drawn = '';
  const draw = (): void => {
    const people = [...room.others.values()].map((o) => `${o.id} ${o.slot} ${o.card.name}`).join();
    const now = JSON.stringify([room.state, room.code, room.slot, people, ctx.profile.me.name, does.notice()?.text, does.city?.on, does.city?.looking, room.hidden]);
    if (now !== drawn) {
      drawn = now;
      rows = [];
      const isAlone = room.state === 'solo' || (room.state === 'joining' && does.city?.looking);
      const parts = isAlone ? alone() : room.state === 'joining' ? joining() : does.city?.here ? amongOthers() : together();
      page.replaceChildren(...parts.filter((part): part is HTMLElement => part instanceof HTMLElement));
    }
    refresh();
  };
  return { draw, refresh };
}

/** Five big letters. They go off by themselves as soon as all are there, also from a pasted link. */
function codeField(join: (code: string) => void): HTMLElement {
  const boxes = Array.from({ length: CODE_LENGTH }, () => h('span', { class: 'friends-box' }));
  const hint = h('p', { class: 'ph-note friends-hint', role: 'status' });
  const show = (letters: string): void => {
    boxes.forEach((box, i) => {
      box.textContent = letters[i] ?? '';
      box.classList.toggle('next', i === letters.length);
    });
  };
  const input = h('input', {
    ...{ class: 'friends-input', type: 'text', autocomplete: 'off', spellcheck: false, enterKeyHint: 'go' },
    aria: { label: `Room code, ${CODE_LENGTH} letters` },
    on: {
      input: () => {
        const code = readCode(input.value);
        const link = /[/?.]/.test(input.value);
        const letters = code ?? (link ? '' : input.value.toUpperCase().replace(/[^A-Z]/g, ''));
        // Letters nobody could tell apart from numbers are never in a code
        hint.textContent = link && !code ? 'There is no room code in that link.' : /[ILO]/.test(letters) ? 'Codes have no I, L or O in them.' : '';
        input.value = letters.replace(/[ILO]/g, '').slice(0, CODE_LENGTH);
        show(input.value);
        const whole = readCode(input.value);
        if (!whole) return;
        input.blur();
        join(whole);
      },
    },
  });
  input.setAttribute('autocapitalize', 'characters');
  input.setAttribute('autocorrect', 'off');
  show('');
  return h('div', {}, h('div', { class: 'friends-code' }, ...boxes, input), hint);
}

/** Opens the phone's own sharing sheet, or copies the link where there is none. Without a code it leads to the same people in the open city. */
function shareButton(ctx: GameContext, code: string | null): HTMLElement {
  const words = code ? 'Share the link' : 'Bring a friend here';
  const label = h('span', {}, words);
  const share = async (): Promise<void> => {
    const url = ctx.room.invite();
    try {
      if (navigator.share) return await navigator.share({ title: '02151', text: `Come drive around Revere with me.${code ? ` The room is ${code}.` : ''}`, url });
      await navigator.clipboard.writeText(url);
      label.textContent = 'Link copied';
      window.setTimeout(() => (label.textContent = words), 2200);
    } catch (error) {
      // Closing the sheet without picking anybody is fine
      if ((error as Error).name !== 'AbortError') ctx.toast(`Tell your friends the code: ${ctx.room.code}`, 4);
    }
  };
  return h('button', { class: `ph-btn main wide friends-share${code ? '' : ' friends-more'}`, on: { click: () => void share() } }, icon(SHARE, 20), label);
}

const face = (color: string, inside: Node | string): HTMLElement =>
  h('span', { class: 'friends-face', style: `background: ${color}`, aria: { hidden: 'true' } }, inside);

/** Their color with a letter in it, their name, and what they are doing. */
const person = (slot: number, name: string, doing: HTMLElement, far?: HTMLElement): HTMLElement =>
  h(
    'div',
    { class: 'ph-row' },
    face(PLAYER_COLORS[slot], [...name][0].toUpperCase()),
    h('div', { class: 'grow' }, h('strong', { class: 'friends-name' }, name), doing),
    far
  );

/** Where somebody is, or whoever drives them. */
export function whereIs(ctx: GameContext, { id, pose }: OtherPlayer): { x: number; z: number; heading: number } | null {
  if (pose?.kind !== 'passenger') return ctx.others.positionOf(id) ?? pose;
  if (pose.driver === ctx.room.me) return ctx.focus();
  const driver = ctx.room.others.get(pose.driver)?.pose;
  return driver && driver.kind !== 'passenger' ? driver : null;
}

/** "At Hill Park Courts", "Riding with Dee", "Broadway · Toyota Camry" */
function whatTheyDo(ctx: GameContext, player: OtherPlayer): string {
  const { pose, card } = player;
  if (player.lost) return 'Lost the connection';
  if (player.away) return 'Away';
  if (!pose) return 'Just got here';
  switch (pose.kind) {
    case 'train':
      return 'On the Blue Line';
    case 'passenger':
      return `Riding with ${pose.driver === ctx.room.me ? 'you' : (ctx.room.others.get(pose.driver)?.card.name ?? 'somebody')}`;
    case 'foot': {
      const { basketballCourts, tennisCourts } = ctx.world;
      const court = [...basketballCourts, ...tennisCourts].find((c) => Math.hypot(c.x - pose.x, c.z - pose.z) < AT_COURT);
      return court ? `At ${court.name.split(' · ')[0]}` : `Walking · ${streetAt(pose.x, pose.z)}`;
    }
    case 'car': {
      const { car, street } = card.vehicle;
      const taken = NPC_CAR_FLEET.find((c) => c.id === street)?.name;
      return `${streetAt(pose.x, pose.z)} · ${taken ?? vehicleInfo(car)?.name ?? 'Car'}`;
    }
  }
}

function streetAt(x: number, z: number): string {
  const { roadName, distSq } = snapToNearestRoad(x, z);
  return distSq < ON_STREET ** 2 ? roadName : getDistrictName(x, z).split(' · ')[0];
}
