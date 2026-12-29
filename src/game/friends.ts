import '../styles/friends.css';
import { snapToNearestRoad } from '../data/revereCity';
import { findCity, hasCity } from '../net/city';
import { isCity, readCode, type PlayerId } from '../net/protocol';
import { RoomError, type JoinResult, type LeaveReason, type OtherPlayer } from '../net/room';
import { readSky, tellSky, type RoomSky } from '../net/sky';
import type { Feature, GameContext } from './context';
import { h } from './dom';
import { mountEmotes } from './emoteRow';
import { friendsPage, whereIs, type FriendsPage, type Notice } from './friendsPage';
import { OpenCity } from './openCity';
import { readChoice, saveChoice } from './savedChoice';
import { clockText } from './sunOverRevere';

const PEOPLE = 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M16 4.3a3.5 3.5 0 0 1 0 6.4M18 14.2a6.5 6.5 0 0 1 3.5 5.8';
const LAST_ROOM = 'revere_last_room';
/** A room can be joined for a day after everybody has left (s). */
const DAY = 86_400;
/** Losing the connection for less than this is not worth a word (ms). */
const HICCUP = 4000;
/** Nor is looking in for less than this, as the game does to ask how one at a court ended (ms). */
const LOOKING_IN = 1200;
/** What was said on the Friends page is gone when it is opened again after this long (ms). */
const OLD_NEWS = 60_000;
/** Who is in the open city is said once the greeting at the start has been read (ms). */
const GREET = 5000;
/** Meeting somebody ends up this far behind them, and a little to the right, as on the street (m). */
const BEHIND = 11;
const ASIDE = 1.5;
/** The GPS follows a friend who has moved this far since it last looked, or this part of the way there (m). */
const MOVED = 60;
const MOVED_PART = 0.15;

/**
 * Playing together: the Friends app, joining by link, and everything that is the same for everyone in a room. The
 * page is in friendsPage.ts, the quick words are in emoteRow.ts, and meeting whoever else is playing is in openCity.ts. While there is no room server, it only says
 * that this is coming.
 */
export function mountFriends(ctx: GameContext): Feature {
  const { room } = ctx;
  let page: FriendsPage | null = null;
  let notice: Notice | null = null;
  let saidAt = 0;
  const app = ctx.phone.add({
    id: 'friends',
    name: 'Friends',
    icon: PEOPLE,
    color: 'linear-gradient(160deg, #38bdf8, #2563eb)',
    order: 30,
    onOpen: () => {
      if (Date.now() - saidAt > OLD_NEWS) notice = null;
      page?.draw();
    },
  });
  if (!room.available) {
    app.page.append(h('p', { class: 'friends-soon' }, 'Driving around with friends is coming soon.'));
    return { update: () => {} };
  }

  /** What the player is waiting for, or nothing once they have thought better of it. */
  let waiting = '';
  const city = hasCity(ctx.bench) ? new OpenCity({ room, find: findCity, ready: () => ctx.profile.me.intro === 'done' && !ctx.racing(), changed: () => page?.draw() }) : null;
  page = friendsPage(ctx, app.page, {
    city,
    notice: () => notice,
    waiting: () => waiting,
    lastRoom,
    start: () => void start(),
    join: (code) => void join(code),
    leave: () => {
      waiting = '';
      room.leave();
    },
    meet: (player) => meet(player),
    drive: (player) => drive(player),
  });
  const emotes = mountEmotes(ctx);

  const say = (text: string, button?: Notice['button']): void => {
    notice = { text, button };
    saidAt = Date.now();
    page?.draw();
  };

  const start = async (): Promise<void> => {
    notice = null;
    waiting = 'Opening a room…';
    try {
      await room.create();
    } catch (error) {
      if (waiting) explain(error instanceof RoomError ? error.why : 'unreachable', null);
    }
  };

  const join = async (code: string): Promise<boolean> => {
    notice = null;
    waiting = `Getting into ${code}…`;
    const result = await room.join(code);
    if (result !== 'joined' && waiting) explain(result, code);
    return result === 'joined';
  };

  /** Why it did not work, in words, with what to do next. */
  const explain = (why: Exclude<JoinResult, 'joined'> | 'elsewhere', code: string | null): void => {
    const again = code === null ? undefined : { label: 'Try again', press: () => void join(code) };
    const inCity = isCity(code);
    switch (why) {
      case 'full':
        if (inCity) return say('No room next to your friend any more: six people is the most. Start a room of your own to be together.');
        return say(`${code} is full. Six people is the most.`, again);
      case 'missing':
        return say(`There is no room ${code}. Check the letters, or ask for a new code.`);
      case 'outdated':
        return say('There is a newer version of the game.', {
          label: 'Get the new version',
          press: () => {
            keepInAddress(code);
            window.location.reload();
          },
        });
      case 'updating':
        return say('Rooms are being updated. Try again in a few minutes.', again);
      case 'elsewhere':
        if (inCity) return say('You went on playing in another tab or on another phone.', {
            label: 'Play here instead',
            press: () => {
              notice = null;
              city?.start();
            },
          });
        return say('You joined from another tab or phone, so you left the room here.', again && { ...again, label: 'Play here instead' });
      case 'unreachable':
        return say('Rooms cannot be reached right now. Check your connection, or try again later.', again);
    }
  };

  /** Whose connection is gone: a timer for those who may be back in a moment, and those the player was told about. */
  const quiet = new Map<PlayerId, number>();
  const missed = new Set<PlayerId>();
  const watch = (player: OtherPlayer): void => {
    window.clearTimeout(quiet.get(player.id));
    quiet.delete(player.id);
    if (player.lost) {
      if (missed.has(player.id) || isCity(room.code)) return;
      const tell = () => {
        missed.add(player.id);
        ctx.toast(`${player.card.name} lost the connection`, 2.6);
      };
      quiet.set(player.id, window.setTimeout(tell, HICCUP));
    } else if (!player.away && missed.delete(player.id)) ctx.toast(`${player.card.name} is back`, 2.2);
  };

  /** Those who have just come in, until that is said. */
  const newcomers = new Map<PlayerId, number>();
  const welcome = ({ id, card }: OtherPlayer): void => {
    const tell = () => {
      newcomers.delete(id);
      ctx.toast(isCity(room.code) ? `${card.name} is driving around too` : `${card.name} joined`, 2.4);
    };
    newcomers.set(id, window.setTimeout(tell, LOOKING_IN));
  };
  const farewell = ({ id, card }: OtherPlayer): void => {
    window.clearTimeout(quiet.get(id));
    window.clearTimeout(newcomers.get(id));
    quiet.delete(id);
    missed.delete(id);
    // Leaving a room is not everybody else leaving
    if (!newcomers.delete(id) && room.state === 'online' && !isCity(room.code)) ctx.toast(`${card.name} left`, 2.4);
  };

  let was = room.state;
  let lost = 0;
  let saidLost = false;
  let code: string | null = null;
  const skyHere = (): RoomSky => ({ time: ctx.sky.time, hour: ctx.sky.hour, weather: ctx.sky.weather, real: ctx.sky.real });
  const stateChanged = (why?: LeaveReason): void => {
    window.clearTimeout(lost);
    if (room.state === 'online') {
      code = room.code;
      const inCity = isCity(code);
      keepInAddress(inCity ? null : code);
      if (!inCity) saveChoice(LAST_ROOM, JSON.stringify({ code, at: Date.now() / 1000 }));
      else if (was === 'joining') window.setTimeout(greet, GREET);
      // Why the player is not with friends is still worth reading in the open city
      if (!inCity) notice = null;
      // The room says what the sky is like there, or takes it from the first one in it
      room.send({ part: 'sky', type: 'hello', ...tellSky(skyHere()) });
      if (saidLost) ctx.toast('Back in the room', 2);
      saidLost = false;
    } else if (room.state === 'lost') {
      // Driving on alone needs no word
      if (isCity(code) && !room.others.size) return void (was = room.state);
      lost = window.setTimeout(() => {
        saidLost = true;
        ctx.toast('Connection lost. Getting back in…', 3);
      }, HICCUP / 2);
    } else if (room.state === 'solo') {
      const inRoom = was === 'online' || was === 'lost';
      saidLost = false;
      following = null;
      // Loading the page again goes back into a room that could not be reached, but not into one that was left
      if (why === 'left' || why === 'missing' || (inRoom && (why === 'elsewhere' || why === 'full'))) keepInAddress(null);
      if (inRoom && why && why !== 'left' && (!isCity(code) || why === 'elsewhere')) {
        explain(why, code);
        ctx.toast(notice!.text, 5);
      }
    }
    was = room.state;
  };

  /** Whoever was in the open city before the player. The others are said as they come. */
  const greet = (): void => {
    const { size } = room.others;
    if (room.state === 'online' && isCity(room.code) && size) ctx.toast(size === 1 ? `${[...room.others.values()][0].card.name} is driving around too` : `${size} others are driving around Revere`, 3.2);
  };

  const showSignal = (): void => {
    const { state, others } = room;
    if (isCity(room.code)) return ctx.phone.setSignal(others.size ? `${others.size + 1} here` : '');
    ctx.phone.setSignal(state === 'online' ? `${room.code} · ${others.size + 1}` : state === 'lost' ? 'Connecting…' : '');
  };

  room.onChange((change) => {
    if (change.type === 'state') stateChanged(change.why);
    else if (change.type === 'joined' && !change.already) welcome(change.player);
    else if (change.type === 'left') farewell(change.player);
    else if (change.type === 'away') watch(change.player);
    showSignal();
    emotes.changed();
    page?.draw();
  });

  // The sky is the same for everyone
  const words = (now: RoomSky, before: RoomSky): string => {
    if (now.real && !before.real) return 'brought in the real weather';
    if (now.weather !== before.weather || before.real) return { clear: 'cleared the sky', cloudy: 'brought in the clouds', mist: 'brought in the fog', rain: 'made it rain', snow: 'made it snow' }[now.weather];
    if (now.hour !== null) return `set the clock to ${clockText(now.hour)}`;
    return { day: 'made it day', golden: 'made the sun go down', night: 'made it night' }[now.time];
  };
  ctx.sky.onPick((sky, how) => room.send({ part: 'sky', type: how, ...tellSky(sky) }));
  room.on('sky', (msg, from) => {
    const sky = from === null ? readSky(msg) : null;
    if (!sky) return;
    const before = skyHere();
    ctx.sky.set(sky);
    const who = msg.type === 'pick' ? room.others.get(String(msg.by)) : undefined;
    if (who && (before.time !== sky.time || before.hour !== sky.hour || before.weather !== sky.weather || !before.real !== !sky.real)) ctx.toast(`${who.card.name} ${words(sky, before)}`, 2.6);
  });

  /** Moves the player onto the street next to somebody. */
  const meet = (player: OtherPlayer): void => {
    const at = whereIs(ctx, player);
    if (!at) return;
    const stay = ctx.whyStay();
    if (stay) return ctx.toast(stay, 2.6);
    const { x, z, heading } = snapToNearestRoad(at.x - Math.sin(at.heading) * BEHIND, at.z + Math.cos(at.heading) * BEHIND);
    const facing = Math.cos(heading - at.heading) < 0 ? heading + Math.PI : heading;
    ctx.phone.close();
    ctx.jumpTo({ x: x + Math.cos(facing) * ASIDE, z: z + Math.sin(facing) * ASIDE, heading: facing });
    ctx.toast(`${player.card.name} is right here`, 2.2);
  };

  /** Who the GPS leads to, and where they were when it last looked. */
  let following: { id: PlayerId; name: string; x: number; z: number } | null = null;
  const drive = (player: OtherPlayer): void => {
    const at = whereIs(ctx, player);
    if (!at) return;
    const stay = ctx.whyStay();
    if (stay) return ctx.toast(stay, 2.6);
    ctx.setOnFoot(false);
    ctx.phone.close();
    const { name } = player.card;
    following = ctx.gps.goToPlace({ name, x: at.x, z: at.z }) ? { id: player.id, name, x: at.x, z: at.z } : null;
  };
  const follow = (): void => {
    if (!following) return;
    const player = room.others.get(following.id);
    if (!player || ctx.gps.place()?.name !== following.name) return void (following = null);
    const at = whereIs(ctx, player);
    const me = ctx.focus();
    if (!at || Math.hypot(at.x - following.x, at.z - following.z) < Math.max(MOVED, Math.hypot(at.x - me.x, at.z - me.z) * MOVED_PART)) return;
    Object.assign(following, { x: at.x, z: at.z });
    ctx.gps.placeMoved(at.x, at.z);
  };

  joinFromLink(ctx, async (asked) => {
    if (asked === null) return;
    if (!(await join(asked))) app.open();
  });
  if (!new URLSearchParams(window.location.search).has('room')) city?.start();

  let sinceLook = 0;
  return {
    update: (dt) => {
      emotes.update(dt);
      city?.update(dt);
      sinceLook += dt;
      if (sinceLook < 1) return;
      sinceLook = 0;
      follow();
      if (app.showing) page?.refresh();
    },
  };
}

/** The code stays in the address, so that loading the page again leads back into the room. */
function keepInAddress(code: string | null): void {
  const address = new URL(window.location.href);
  if (code) address.searchParams.set('room', code);
  else address.searchParams.delete('room');
  window.history.replaceState(window.history.state, '', address);
}

/** The room the player was in last, while it can still be joined. */
function lastRoom(): string | null {
  try {
    const { code, at } = JSON.parse(readChoice(LAST_ROOM) ?? 'null') ?? {};
    return typeof at === 'number' && Date.now() / 1000 - at < DAY ? readCode(String(code)) : null;
  } catch {
    return null;
  }
}

/** Somebody sent the player a link. New players make their character first. */
function joinFromLink(ctx: GameContext, join: (code: string | null) => void): void {
  const asked = new URLSearchParams(window.location.search).get('room');
  if (asked === null) return;
  const code = readCode(asked);
  if (ctx.profile.me.intro === 'done') return join(code);
  const stop = ctx.profile.on(({ profile }) => {
    if (profile.intro !== 'done') return;
    stop();
    join(code);
  });
}
