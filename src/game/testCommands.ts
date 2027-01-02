import { GUNS } from '../data/guns';
import { KINGS, kingName } from '../data/kings';
import { MONEY } from '../data/money';
import { TUNES, canTune, topAt } from '../data/tuning';
import { STARTERS, VEHICLES, vehicleInfo, type VehicleInfo } from '../data/vehicles';
import { WEATHERS } from '../net/weather';
import { dollars } from './dom';
import type { TimeChoice, WeatherChoice } from './ownSky';
import { readProfile, type Profile, type ProfileStore } from './profile';
import { SEASONS, type Season } from './season';

/** What the commands in testPage.ts do, without the screen, so that scripts/verify-money.mjs can check it. */

/** What can be on or off. All but the guns are off again the next time the game starts. */
export type Switch = 'guns' | 'ammo' | 'boost' | 'fps';

export interface Command {
  /** As it can be typed, with an example of what comes after. */
  example: string;
  /** What it does, in a few words. */
  does: string;
  /** What it turns on, or off again with "off", and what that does. */
  turns?: Switch;
  undoes?: string;
}

/** All of them, as they are listed in the Test app. */
export const GROUPS: readonly { title: string; list: readonly Command[] }[] = [
  {
    title: 'Guns',
    list: [
      { example: '/guns on', does: 'Puts guns and the Armory in the game, on this device.', turns: 'guns', undoes: 'Takes guns and the Armory out of the game again.' },
      { example: '/unlock guns', does: 'Puts every gun in your Armory, or just one: /unlock shotgun' },
      { example: '/ammo on', does: 'You never have to load.', turns: 'ammo', undoes: 'You have to load again.' },
      { example: '/go range', does: 'Takes you to the targets at Suffolk Downs.' },
      { example: '/reset guns', does: 'Leaves you only what you have won.' },
    ],
  },
  {
    title: 'Money and vehicles',
    list: [
      { example: '/money 5000', does: 'Gives you money. A minus takes it away.' },
      { example: '/unlock all', does: 'Puts every vehicle in your Garage, or just one: /unlock ferrari' },
      { example: '/car ferrari', does: 'Puts you in any vehicle right away, and it stays yours.' },
      { example: '/tune max', does: `Tunes what you drive, for free: 0 to ${TUNES}, or max.` },
      { example: '/boost on', does: 'Your boost never runs out.', turns: 'boost', undoes: 'Your boost runs out again.' },
      { example: '/reset money', does: 'Back to $0.' },
      { example: '/reset vehicles', does: 'Leaves you the Camry and the bicycle.' },
    ],
  },
  {
    title: 'The city',
    list: [
      { example: '/go hill park', does: 'Takes you to any place, street or corner.' },
      { example: '/time 9 pm', does: 'Any hour, or day, sunset, night or real.' },
      { example: '/weather snow', does: 'Clear, cloudy, mist, rain, snow or real.' },
      { example: '/season fall', does: 'Spring, summer, fall, winter or real.' },
      { example: '/where', does: 'Says exactly where you are, to report something that is wrong there.' },
    ],
  },
  {
    title: 'Story and rides',
    list: [
      { example: `/story ${KINGS.length}`, does: `Skips ahead in the story: ${KINGS.map((k, i) => `${i + 1} ${kingName(k)}`).join(', ')}.` },
      { example: `/rides ${MONEY.ridesBeforeBets}`, does: `Sets your finished rides. Betting opens at ${MONEY.ridesBeforeBets}.` },
      { example: '/reset tutorial', does: 'Starts the story over, with its prizes.' },
      { example: '/reset records', does: 'Rides, basketball, tennis and race medals start from zero.' },
    ],
  },
  {
    title: 'The screen',
    list: [
      { example: '/clean', does: 'Hides every button for a picture or a video, until you tap the screen.' },
      { example: '/fps on', does: 'Shows how smoothly the game runs, in a corner.', turns: 'fps', undoes: 'Takes the numbers away again.' },
    ],
  },
  {
    title: 'Your save',
    list: [
      { example: '/restore', does: 'Brings back your save from before your first command.' },
      { example: '/reset everything', does: 'Starts over as a new player.' },
      { example: '/off', does: 'Puts these commands away.' },
    ],
  },
];
export const COMMANDS: readonly Command[] = GROUPS.flatMap((g) => g.list);

/** Other words for the same. */
const ALSO: Readonly<Record<string, string>> = { gun: 'guns', cash: 'money', drive: 'car', vehicle: 'car', tp: 'go', teleport: 'go', pos: 'where', hide: 'clean' };

/** What only the running game can do. */
export interface Game {
  profile: ProfileStore;
  /** Why the player cannot be moved right now, or null. */
  whyStay(): string | null;
  /** Takes them to the best match and returns its name, or null when there is none. */
  go(place: string): string | null;
  toRange(): void;
  /** Puts them behind the wheel of what is theirs, wherever they are. */
  getIn(): void;
  isOn(what: Switch): boolean;
  turn(what: Switch, on: boolean): void;
  time(to: TimeChoice): void;
  weather(to: WeatherChoice): void;
  /** Null is the one on the calendar. */
  season(to: Season | null): void;
  /** In words and numbers. */
  where(): string;
  clean(): void;
  startOver(): void;
  /** The save from before the first command. */
  before(): Profile | null;
  /** Keeps a copy of the save, unless there is one. */
  keep(): void;
  restore(): void;
  off(): void;
}

export interface Answer {
  text: string;
  ok: boolean;
}
const done = (text: string): Answer => ({ text, ok: true });
const sorry = (text: string): Answer => ({ text, ok: false });

/** "5000", "$5,000" or "5k". Null when it is no amount. */
function amount(text: string): number | null {
  const m = /^([-–—−]?)\$?(\d[\d,]*)(k?)$/.exec(text.replace(/\s/g, ''));
  return m && (m[1] ? -1 : 1) * Number(m[2].replace(/,/g, '')) * (m[3] ? 1000 : 1);
}
const plain = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]/g, '');
/** The vehicle somebody means. An exact name goes first. */
function vehicleNamed(text: string): VehicleInfo | undefined {
  const name = plain(text);
  return name ? (VEHICLES.find((v) => plain(v.name) === name || v.id === name) ?? VEHICLES.find((v) => plain(v.name).includes(name) || v.id.includes(name))) : undefined;
}

const REAL = ['real', 'auto', 'now'];
/** "9 pm", "21:30", "noon" or "sunset". Null when it is no time. */
function timeIn(text: string): { to: TimeChoice; words: string } | null {
  if (REAL.includes(text)) return { to: { by: 'sun' }, words: 'It is as late as in the real Revere now.' };
  const look = ({ day: 'day', sunset: 'golden', golden: 'golden', night: 'night' } as const)[text];
  if (look) return { to: { by: 'look', time: look }, words: `It is ${look === 'golden' ? 'sunset' : look} now.` };
  const named = ({ noon: '12pm', midnight: '12am' } as Record<string, string>)[text] ?? text.replace(/[\s.]/g, '');
  const m = /^(\d{1,2})(?::(\d{2}))?(am|pm)?$/.exec(named);
  if (!m) return null;
  const [hour, minute] = [Number(m[1]), Number(m[2] ?? 0)];
  if (minute > 59 || (m[3] ? hour < 1 || hour > 12 : hour > 23)) return null;
  const h = m[3] ? (hour % 12) + (m[3] === 'pm' ? 12 : 0) : hour;
  return { to: { by: 'clock', hour: h + minute / 60 }, words: `It is ${h % 12 || 12}:${String(minute).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'} now.` };
}

const SAYS: Readonly<Record<Switch, readonly [on: string, off: string]>> = {
  guns: ['Guns are on. The Armory is on your phone, and /go range takes you to the targets.', 'Guns are off. The game starts again without them…'],
  ammo: ['You never have to load now.', 'You have to load again.'],
  boost: ['Your boost never runs out now. Electric cars still have none.', 'Your boost runs out again.'],
  fps: ['It is in the top left corner.', 'It is gone.'],
};
const NO_GUNS = sorry('Guns are off. Type /guns on first.');

/** Does what was typed, with or without the slash, and says what happened. */
export function runCommand(typed: string, game: Game): Answer {
  const [first = '', ...rest] = typed.trim().toLowerCase().replace(/^\//, '').trim().split(/\s+/);
  const name = Object.hasOwn(ALSO, first) ? ALSO[first] : first;
  const what = rest.join(' ');
  const { profile } = game;
  const stay = game.whyStay();
  const notNow = stay ? sorry(`${stay.replace(/\.$/, '')}.`) : null;

  switch (name) {
    case 'money': {
      const sum = amount(what);
      if (!sum) return sorry('How much? For example: /money 5000');
      game.keep();
      if (sum > 0) profile.earn(sum, 'test');
      else profile.spend(Math.min(-sum, profile.me.cash), 'test');
      return done(`You have ${dollars(profile.me.cash)} now.`);
    }
    case 'unlock': {
      if (!what) return sorry('Which one? For example: /unlock ferrari');
      const guns = GUNS.filter((g) => what === 'guns' || plain(g.name) === plain(what) || g.id === plain(what));
      if (guns.length) {
        game.keep();
        for (const { id } of guns) profile.arm(id);
        return done(`${guns.length > 1 ? 'Every gun' : `The ${guns[0].name}`} is in your Armory.${game.isOn('guns') ? '' : ' Type /guns on to use it.'}`);
      }
      const one = vehicleNamed(what);
      const wanted = what === 'all' ? VEHICLES : one ? [one] : [];
      if (wanted.length === 0) return sorry(`There is no “${what}” in the Garage.`);
      game.keep();
      for (const { id } of wanted) profile.unlock(id);
      return done(`${wanted.length > 1 ? 'Every vehicle' : `The ${wanted[0].name}`} is in your Garage.`);
    }
    case 'guns':
    case 'ammo':
    case 'boost':
    case 'fps': {
      if (what && what !== 'on' && what !== 'off') return sorry(`On or off? For example: /${name} on`);
      if (name === 'ammo' && !game.isOn('guns')) return NO_GUNS;
      const on = what ? what === 'on' : !game.isOn(name);
      game.turn(name, on);
      return done(SAYS[name][on ? 0 : 1]);
    }
    case 'car': {
      const car = vehicleNamed(what);
      if (!car) return sorry(what ? `There is no “${what}” in the Garage.` : 'Which one? For example: /car ferrari');
      if (notNow) return notNow;
      game.keep();
      profile.unlock(car.id);
      // The Garage puts it on the street
      profile.change({ vehicle: { car: car.id, paint: null } });
      game.getIn();
      return done(`The ${car.name} is yours, and on its way.`);
    }
    case 'tune': {
      const { car } = profile.me.vehicle;
      const { name: called } = vehicleInfo(car)!;
      const steps = !what || what === 'max' ? TUNES : amount(what);
      if (steps === null || steps < 0 || steps > TUNES) return sorry(`How far? 0 to ${TUNES}, for example: /tune ${TUNES}`);
      if (car === 'bicycle' || !canTune(car)) return sorry(`The ${called} cannot be tuned.`);
      game.keep();
      profile.replace({ ...profile.me, tunes: { ...profile.me.tunes, [car]: steps } });
      return done(`The ${called} goes up to ${topAt(car, steps)} mph now.`);
    }
    case 'time': {
      const time = timeIn(what);
      if (!time) return sorry('What time? For example: /time 9 pm, or /time sunset');
      game.time(time.to);
      return done(time.words);
    }
    case 'weather': {
      const to = REAL.includes(what) ? 'auto' : WEATHERS.find((w) => w === what || (w === 'mist' && what === 'fog') || (w === 'clear' && what === 'sunny'));
      if (!to) return sorry(`${WEATHERS.join(', ')} or real? For example: /weather snow`.replace(/^./, (c) => c.toUpperCase()));
      game.weather(to);
      return done(to === 'auto' ? 'The weather is the real one now.' : `The weather is ${to} now.`);
    }
    case 'season': {
      const to = REAL.includes(what) ? null : SEASONS.find((s) => s === what || (s === 'fall' && what === 'autumn'));
      if (to === undefined) return sorry('Spring, summer, fall, winter or real? For example: /season fall');
      game.season(to);
      return done(to ? `It is ${to} now.` : 'The season is the real one now.');
    }
    case 'where':
      return done(game.where());
    case 'clean':
      game.clean();
      return done('Tap the screen to bring everything back.');
    case 'rides': {
      const count = amount(what);
      if (count === null || count < 0) return sorry(`How many? For example: /rides ${MONEY.ridesBeforeBets}`);
      game.keep();
      profile.change({ rides: { count, earned: profile.me.rides.earned } });
      return done(`${count} rides finished. Betting is ${count >= MONEY.ridesBeforeBets ? 'open' : 'closed'}.`);
    }
    case 'go': {
      if (!what) return sorry('Where to? For example: /go hill park');
      if (/^(the )?(shooting |gun )?range$/.test(what)) {
        if (!game.isOn('guns')) return NO_GUNS;
        if (notNow) return notNow;
        game.toRange();
        return done(profile.me.gun ? 'You are at the range. Take your gun out with its button.' : 'You are at the range. For a gun, type /unlock guns');
      }
      if (notNow) return notNow;
      const place = game.go(what);
      return place ? done(`You are at ${place}.`) : sorry(`Could not find “${what}”.`);
    }
    case 'story': {
      const n = amount(what) ?? KINGS.findIndex((k) => plain(kingName(k)).includes(plain(what || '-'))) + 1;
      if (!what || !Number.isInteger(n) || n < 1 || n > KINGS.length) return sorry(`Who is next? A number from 1 to ${KINGS.length}, for example: /story 2`);
      if (notNow) return notNow;
      game.keep();
      profile.change({ tutorial: n > 1 ? 'done' : 'skipped', kings: n - 1 });
      const king = KINGS[n - 1];
      return done(`${kingName(king)} ${king.team ? 'are' : 'is'} waiting at ${king.stop.name}. Try /go ${king.stop.name.toLowerCase()}`);
    }
    case 'reset':
      return reset(what, game, notNow);
    case 'restore': {
      if (!game.before()) return sorry('There is nothing to bring back. You have not changed anything yet.');
      game.restore();
      return done('Bringing your save back…');
    }
    case 'off':
      game.off();
      return done('Putting the commands away…');
    default:
      return sorry(name ? `There is no “/${name}”. These are all of them:` : 'Type a command, or tap one below.');
  }
}

function reset(what: string, game: Game, notNow: Answer | null): Answer {
  const { profile } = game;
  const fresh = readProfile(null);
  switch (what) {
    case 'tutorial':
    case 'story':
      if (notNow) return notNow;
      game.keep();
      profile.change({ tutorial: 'todo', kings: 0 });
      return done('The story starts over, as soon as you are in your car.');
    case 'money':
      game.keep();
      profile.spend(profile.me.cash, 'test');
      return done('You have $0 now.');
    case 'vehicles':
    case 'garage':
      if (notNow) return notNow;
      game.keep();
      profile.replace({ ...profile.me, owned: STARTERS, paints: {}, tunes: {}, vehicle: fresh.vehicle });
      return done('You have the Camry and the bicycle now.');
    case 'guns':
    case 'armory':
      game.keep();
      profile.replace({ ...profile.me, guns: [], gun: null });
      return done(profile.me.gun ? 'You have what you have won now.' : 'You have no gun now.');
    case 'records':
      game.keep();
      profile.change({ rides: fresh.rides, dispatch: fresh.dispatch, hoops: fresh.hoops, tennis: fresh.tennis, medals: fresh.medals });
      return done('Your records start from zero.');
    case 'everything':
    case 'all':
      game.keep();
      game.startOver();
      return done('Starting over…');
    default:
      return sorry('Reset what? The tutorial, money, vehicles, guns, records or everything.');
  }
}
