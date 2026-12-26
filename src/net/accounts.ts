/**
 * Players who keep their game on the server: a name and a PIN of four digits, nothing else. What the game asks and
 * what the server answers. Both use this file, so it needs no browser.
 */
import { cleanName } from './protocol';

export const PIN_LENGTH = 4;
/** Real saves are about a thousand letters. */
export const LARGEST_SAVE = 20_000;

/** Every page that is open has one of its own, made up anew each time it loads. A player can only be on one at a time. */
export type PageId = string;
/** Each version of a save that is sent has one, to tell whether it has arrived. */
export type Stamp = string;

export type AccountAsk =
  /** A new player with a PIN. */
  | { do: 'make'; name: string; pin: string; page: PageId; save: object; stamp: Stamp }
  /** The same player on another device. */
  | { do: 'enter'; name: string; pin: string }
  /** The game is starting on a device that has been let in before. From now on this page may save, and no other. */
  | { do: 'open'; name: string; token: string; page: PageId; /** Versions this device sent or was given. Each has everything it knows that counts. */ last: Stamp[] }
  | { do: 'save'; name: string; token: string; page: PageId; save: object; stamp: Stamp }
  | { do: 'rename'; name: string; token: string; to: string }
  /** A new PIN. Every other device has to ask again. */
  | { do: 'pin'; name: string; token: string; pin: string }
  /** This device forgets the player, the server does not. */
  | { do: 'leave'; name: string; token: string }
  /** Nothing of the player stays. */
  | { do: 'erase'; name: string; token: string };

/** What went wrong, for the game to put into words. */
export type AccountProblem =
  /** Somebody else has that name. */
  | 'taken'
  | 'unknown'
  | 'wrong'
  /** Too many wrong PINs: nobody new is let in for a while. */
  | 'wait'
  /** The device is not let in any longer. */
  | 'out'
  /** The player has gone on somewhere else since. */
  | 'elsewhere'
  /** A name or a PIN that cannot be one. */
  | 'odd';

export interface AccountFacts {
  /** As the player writes it. */
  name: string;
  save?: object;
  stamp?: Stamp;
  /** On opening: it was this device that sent it. */
  yours?: boolean;
  /** On opening: what this device sent last has arrived, whatever came after it. */
  had?: boolean;
  /** Lets this device in from now on, without the PIN. */
  token?: string;
}
export type AccountAnswer = ({ ok: true } & AccountFacts) | { ok: false; why: AccountProblem; /** Seconds. */ wait?: number };

/**
 * What a name comes down to when two are compared: "Roast Beef", "roast beef" and "Róast-Beef" are the same player, however a
 * phone or a hurry spells it. Null when nothing is left of it.
 */
export function nameKey(name: unknown): string | null {
  const key = cleanName(name)
    .normalize('NFKD')
    .replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
    .toLowerCase()
    .replace(/[ ._'-]/g, '')
    .normalize('NFKC');
  return key || null;
}

export const isPin = (pin: unknown): pin is string => typeof pin === 'string' && /^\d{4}$/.test(pin);

/** The ones everybody tries first: 1111, 1212, 1234, 4321, 2580 down the middle of the keys, and the game's own 0215 and 2151. */
export function isEasyPin(pin: string): boolean {
  const [a, b, c, d] = [...pin].map(Number);
  const step = b - a;
  const steady = c - b === step && d - c === step && Math.abs(step) <= 1;
  return steady || (a === c && b === d) || ['2580', '0852', '0215', '2151'].includes(pin);
}
