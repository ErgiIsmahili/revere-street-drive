import { GUNS } from '../data/guns';
import { KINGS, kingName } from '../data/kings';
import { MONEY } from '../data/money';
import { STARTERS, VEHICLES } from '../data/vehicles';
import { dollars } from './dom';
import { readProfile, type Profile, type ProfileStore } from './profile';

/** What the commands in testPage.ts do, without the screen, so that scripts/verify-money.mjs can check it. */

export interface Command {
  /** As it can be typed, with an example of what comes after. */
  example: string;
  /** What it does, in a few words. */
  does: string;
}

export const COMMANDS: readonly Command[] = [
  { example: '/money 5000', does: 'Gives you money. A minus takes it away.' },
  { example: '/unlock all', does: 'Puts every vehicle in your Garage, or just one: /unlock ferrari' },
  { example: '/unlock guns', does: 'Puts every gun in your Armory, or just one: /unlock shotgun' },
  { example: `/rides ${MONEY.ridesBeforeBets}`, does: `Sets your finished rides. Betting opens at ${MONEY.ridesBeforeBets}.` },
  { example: '/go hill park', does: 'Takes you to any place, street or corner.' },
  { example: `/story ${KINGS.length}`, does: `Skips ahead in the story: ${KINGS.map((k, i) => `${i + 1} ${kingName(k)}`).join(', ')}.` },
  { example: '/reset tutorial', does: 'Starts the story over, with its prizes.' },
  { example: '/reset money', does: 'Back to $0.' },
  { example: '/reset vehicles', does: 'Leaves you the Camry and the bicycle.' },
  { example: '/reset guns', does: 'Leaves you only what you have won.' },
  { example: '/reset records', does: 'Rides, basketball and tennis start from zero.' },
  { example: '/reset everything', does: 'Starts over as a new player.' },
  { example: '/restore', does: 'Brings back your save from before your first command.' },
  { example: '/off', does: 'Puts these commands away.' },
];

/** What only the running game can do. */
export interface Game {
  profile: ProfileStore;
  /** Why the player cannot be moved right now, or null. */
  whyStay(): string | null;
  /** Takes them to the best match and returns its name, or null when there is none. */
  go(place: string): string | null;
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

/** Does what was typed, with or without the slash, and says what happened. */
export function runCommand(typed: string, game: Game): Answer {
  const [name = '', ...rest] = typed.trim().toLowerCase().replace(/^\//, '').trim().split(/\s+/);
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
        return done(`${guns.length > 1 ? 'Every gun' : `The ${guns[0].name}`} is in your Armory.`);
      }
      const wanted = what === 'all' ? VEHICLES : VEHICLES.filter((v) => plain(v.name).includes(plain(what)) || v.id.includes(plain(what))).slice(0, 1);
      if (wanted.length === 0) return sorry(`There is no “${what}” in the Garage.`);
      game.keep();
      for (const { id } of wanted) profile.unlock(id);
      return done(`${wanted.length > 1 ? 'Every vehicle' : `The ${wanted[0].name}`} is in your Garage.`);
    }
    case 'rides': {
      const count = amount(what);
      if (count === null || count < 0) return sorry(`How many? For example: /rides ${MONEY.ridesBeforeBets}`);
      game.keep();
      profile.change({ rides: { count, earned: profile.me.rides.earned } });
      return done(`${count} rides finished. Betting is ${count >= MONEY.ridesBeforeBets ? 'open' : 'closed'}.`);
    }
    case 'go': {
      if (!what) return sorry('Where to? For example: /go hill park');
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
      profile.replace({ ...profile.me, owned: STARTERS, paints: {}, vehicle: fresh.vehicle });
      return done('You have the Camry and the bicycle now.');
    case 'guns':
    case 'armory':
      game.keep();
      profile.replace({ ...profile.me, guns: [], gun: null });
      return done(profile.me.gun ? 'You have what you have won now.' : 'You have no gun now.');
    case 'records':
      game.keep();
      profile.change({ rides: fresh.rides, hoops: fresh.hoops, tennis: fresh.tennis });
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
