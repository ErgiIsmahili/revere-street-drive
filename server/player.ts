import { DurableObject } from 'cloudflare:workers';
import { LARGEST_SAVE, isEasyPin, isPin, nameKey, type AccountAnswer, type AccountAsk, type AccountProblem } from '../src/net/accounts';
import { cleanName } from '../src/net/protocol';

/**
 * One player who keeps their game here, as an object of its own: the name, the PIN and the last save. It is found by
 * the name (nameKey), so a name belongs to whoever takes it first.
 *
 * Four digits are quickly tried out, so after a few wrong ones the object makes everybody wait, however many devices
 * they use. Whoever has been let in before has a token and notices nothing of that.
 */

/** Wrong PINs that cost nothing, and how long to wait after each one that follows (s). */
const FREE_TRIES = 5;
const WAITS = [60, 300, 900, 3600];
/** The device that was let in longest ago has to ask again when there are more. */
const MOST_DEVICES = 8;
/** So many versions of the save are remembered, by their stamps only. */
const MOST_STAMPS = 12;
const ROUNDS = 50_000;

export interface PlayerRecord {
  name: string;
  salt: string;
  /** The PIN, scrambled. */
  pin: string;
  /** The tokens of the devices that were let in, scrambled, the newest last. */
  devices: string[];
  /** The page that may save. */
  page: string | null;
  save: object;
  /** The device that sent it. */
  from: string;
  /** This version of the save and those before it, the newest last. */
  stamps: string[];
  /** Wrong PINs since the last right one, and until when nobody new is let in (s). */
  wrong: number;
  until: number;
}

const no = (why: AccountProblem, wait?: number): AccountAnswer => ({ ok: false, why, wait });
const now = (): number => Date.now() / 1000;
const isId = (text: unknown): text is string => typeof text === 'string' && /^[a-z0-9]{8,40}$/.test(text);

const hex = (bytes: ArrayBuffer | Uint8Array): string => Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('');
const random = (bytes: number): string => hex(crypto.getRandomValues(new Uint8Array(bytes)));
const text = (from: string): BufferSource => new TextEncoder().encode(from) as BufferSource;

/** Constant-time string comparison for fixed-length hex digests so hash checks do not leak timing. */
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length || a.length === 0) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function hasDevice(devices: string[], candidate: string): boolean {
  let found = 0;
  for (let i = 0; i < devices.length; i++) found |= sameHex(devices[i], candidate) ? 1 : 0;
  return found === 1;
}

/** A PIN that cannot be read back by looking at it. Four digits stay easy to try out for whoever has the whole record. */
async function scramble(pin: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', text(pin), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: text(salt), iterations: ROUNDS }, key, 256));
}
const digest = async (token: string): Promise<string> => hex(await crypto.subtle.digest('SHA-256', text(token)));

export class Player extends DurableObject {
  private known: PlayerRecord | null = null;

  constructor(ctx: DurableObjectState, env: unknown) {
    super(ctx, env);
    void ctx.blockConcurrencyWhile(async () => {
      this.known = (await ctx.storage.get<PlayerRecord>('player')) ?? null;
    });
  }

  /** Everything but a new name, which takes two of these objects (accounts.ts). One at a time, so that nobody can try two PINs at once. */
  public ask(ask: AccountAsk): Promise<AccountAnswer> {
    return this.ctx.blockConcurrencyWhile(() => this.answer(ask));
  }

  private async answer(ask: AccountAsk): Promise<AccountAnswer> {
    if (ask.do === 'make') return this.make(ask);
    const me = this.known;
    if (!me) return no(ask.do === 'enter' ? 'unknown' : 'out');
    if (ask.do === 'enter') return this.enter(me, ask.pin);

    const device = isId(ask.token) ? await digest(ask.token) : '';
    if (!hasDevice(me.devices, device)) return no('out');
    switch (ask.do) {
      case 'open':
        if (!isId(ask.page)) return no('odd');
        await this.keep({ ...me, page: ask.page });
        return { ok: true, name: me.name, save: me.save, stamp: newest(me), yours: sameHex(me.from, device), had: Array.isArray(ask.last) && me.stamps.some((stamp) => ask.last.includes(stamp)) };
      case 'save':
        if (me.page !== ask.page) return no('elsewhere');
        if (!isSave(ask.save) || !isId(ask.stamp)) return no('odd');
        await this.keep({ ...me, save: ask.save, from: device, stamps: [...me.stamps, ask.stamp].slice(-MOST_STAMPS) });
        return { ok: true, name: me.name, stamp: ask.stamp };
      case 'pin':
        if (!isPin(ask.pin) || isEasyPin(ask.pin)) return no('odd');
        await this.keep({ ...me, ...(await newPin(ask.pin)), devices: [device], wrong: 0, until: 0 });
        return { ok: true, name: me.name };
      case 'leave':
        await this.keep({ ...me, devices: me.devices.filter((d) => !sameHex(d, device)) });
        return { ok: true, name: me.name };
      case 'erase':
        await this.forget();
        return { ok: true, name: me.name };
      default:
        return no('odd');
    }
  }

  private async make(ask: AccountAsk & { do: 'make' }): Promise<AccountAnswer> {
    if (this.known) return no('taken');
    if (!isPin(ask.pin) || isEasyPin(ask.pin) || !isId(ask.page) || !isId(ask.stamp) || !isSave(ask.save)) return no('odd');
    const token = random(20);
    const name = cleanName(ask.name);
    const from = await digest(token);
    await this.keep({ name, ...(await newPin(ask.pin)), devices: [from], page: ask.page, save: ask.save, from, stamps: [ask.stamp], wrong: 0, until: 0 });
    return { ok: true, name, token, stamp: ask.stamp };
  }

  private async enter(me: PlayerRecord, pin: unknown): Promise<AccountAnswer> {
    if (now() < me.until) return no('wait', Math.ceil(me.until - now()));
    if (!isPin(pin)) return no('odd');
    if (!sameHex(await scramble(pin, me.salt), me.pin)) {
      const wrong = me.wrong + 1;
      const wait = wrong < FREE_TRIES ? 0 : WAITS[Math.min(wrong - FREE_TRIES, WAITS.length - 1)];
      await this.keep({ ...me, wrong, until: wait ? now() + wait : 0 });
      return wait ? no('wait', wait) : no('wrong');
    }
    const token = random(20);
    await this.keep({ ...me, devices: [...me.devices, await digest(token)].slice(-MOST_DEVICES), wrong: 0, until: 0 });
    return { ok: true, name: me.name, token, save: me.save, stamp: newest(me) };
  }

  /** Whoever has this token takes another name: the whole record, to be put under that one. Null when they may not. */
  public async handOver(token: unknown): Promise<PlayerRecord | null> {
    const me = this.known;
    return me && isId(token) && hasDevice(me.devices, await digest(token)) ? me : null;
  }

  /** Moves in under this name, unless somebody else has it. The same player may write it another way. */
  public async moveIn(record: PlayerRecord, name: string): Promise<boolean> {
    if (this.known && !sameHex(this.known.salt, record.salt)) return false;
    await this.keep({ ...record, name });
    return true;
  }

  public async forget(): Promise<void> {
    this.known = null;
    await this.ctx.storage.deleteAll();
  }

  private async keep(record: PlayerRecord): Promise<void> {
    this.known = record;
    await this.ctx.storage.put('player', record);
  }
}

const newest = ({ stamps }: PlayerRecord): string => stamps[stamps.length - 1];

async function newPin(pin: string): Promise<Pick<PlayerRecord, 'salt' | 'pin'>> {
  const salt = random(16);
  return { salt, pin: await scramble(pin, salt) };
}

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
function hasForbiddenKey(value: unknown, depth = 0): boolean {
  if (depth > 10 || typeof value !== 'object' || value === null) return depth > 10;
  if (Array.isArray(value)) return value.some((item) => hasForbiddenKey(item, depth + 1));
  for (const key of Object.keys(value)) {
    if (FORBIDDEN_KEYS.has(key) || hasForbiddenKey((value as Record<string, unknown>)[key], depth + 1)) return true;
  }
  return false;
}

const isSave = (save: unknown): save is object =>
  typeof save === 'object' && save !== null && !Array.isArray(save) && !hasForbiddenKey(save) && JSON.stringify(save).length <= LARGEST_SAVE;

export interface Players {
  PLAYERS: DurableObjectNamespace<Player>;
}

/** Answers one question of the game. `ask` is whatever came in. */
export async function askPlayer(ask: AccountAsk, env: Players): Promise<AccountAnswer> {
  const find = (name: unknown) => {
    const key = nameKey(name);
    return key === null ? null : env.PLAYERS.get(env.PLAYERS.idFromName(key));
  };
  const player = find(ask.name);
  if (!player) return no('odd');
  if (ask.do !== 'rename') return player.ask(ask);

  const other = find(ask.to);
  if (!other) return no('odd');
  const record = await player.handOver(ask.token);
  if (!record) return no('out');
  const name = cleanName(ask.to);
  if (!(await other.moveIn(record, name))) return no('taken');
  if (nameKey(ask.name) !== nameKey(ask.to)) await player.forget();
  return { ok: true, name };
}
