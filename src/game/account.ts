import {
  isEasyPin,
  isPin,
  nameKey,
  type AccountAnswer,
  type AccountAsk,
  type AccountFacts,
  type AccountProblem,
  type PageId,
  type Stamp,
} from '../net/accounts';
import { cleanName } from '../net/protocol';
import type { Profile, ProfileChange, ProfileStore } from './profile';
import { forgetChoice, readChoice, saveChoice } from './savedChoice';

/** What this device knows of the player's account. */
interface Ticket {
  name: string;
  token: string;
  /** The version of the save that this device was given or sent, and those it sent since then without anything new that counts. */
  last: Stamp[];
  /** Something that counts, such as money, has changed since. */
  ahead: boolean;
  /** Something that counts was in them, and nobody has said yet that it arrived. */
  open: boolean;
}

/** 'offline': the server cannot be reached, or its free use for today is over. */
export type Trouble = { why: AccountProblem | 'offline'; wait?: number };
export type Reply = ({ ok: true } & AccountFacts) | ({ ok: false } & Trouble);

/** What the server had when the game started. 'newer': the player has been somewhere else since. */
export type Opened = { is: 'guest' | 'same' | 'offline' | 'out' } | { is: 'newer'; save: object; /** Both have something the other does not. */ apart: boolean };

/** 'saved' also while something is on its way. 'behind': not for a while now. 'elsewhere': another page has the player. */
export type AccountState = 'guest' | 'saved' | 'behind' | 'elsewhere';

const KEY = 'revere_account';
/** Seconds the server may take to answer. */
const PATIENCE = 12;
/** What counts is sent this soon, but no more often than that. Where the car is can wait (s). */
const SOON = 4;
const APART = 20;
const PLACE = 120;
/** After no answer: longer each time (s). */
const AGAIN = [15, 30, 60, 180, 300];
/** A phone that was away for this long may have been overtaken by another one (s). */
const AWAY = 45;
const MOST_STAMPS = 8;
/** Not worth a question, or a hurry. */
const TRIVIAL: ReadonlySet<keyof Profile> = new Set<keyof Profile>(['spot', 'vehicle', 'gun']);

const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';
const newId = (): string => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => LETTERS[b % LETTERS.length]).join('');
const seconds = (): number => performance.now() / 1000;

/**
 * The player's account: a name and a PIN, under which the server keeps a copy of their save. The game always plays
 * from the save on this device (profile.ts) and sends it along now and then, so it goes on without a connection. A
 * player can only be on one page at a time: whoever opened the game last has them, and the others hear about it.
 */
export class Account {
  private readonly address: string | null;
  private readonly page: PageId = newId();
  private ticket: Ticket | null = null;
  /** This page has the player, so it may save. */
  private has = false;
  private lost = false;
  private savedAt: number | null = null;
  /** Something changed since the last save was sent. */
  private changed = false;
  /** The version of the save the server had when the game started. */
  private theirs: Stamp = '';
  private sentAt = -Infinity;
  private failures = 0;
  private timer = 0;
  private due = Infinity;
  private hiddenAt: number | null = null;
  /** Questions go one after the other. */
  private line: Promise<unknown> = Promise.resolve();
  /** Whoever was made last without an answer. They may well be there. */
  private unsure: { key: string | null; pin: string } | null = null;
  private readonly ears = new Set<(state: AccountState, why?: 'out') => void>();

  /** `server` is the address of the room server, or null while there is none. */
  constructor(
    private readonly profile: ProfileStore,
    server: string | null
  ) {
    this.address = server && `${server.replace(/^ws/, 'http')}/player`;
    if (!this.address) return;
    this.ticket = readTicket();
    profile.on(({ changed }) => this.note(changed));
    document.addEventListener('visibilitychange', () => (document.hidden ? this.hide() : this.show()));
    window.addEventListener('pagehide', () => this.hide());
    window.addEventListener('online', () => this.ticket && this.changed && this.plan(1));
  }

  /** There is a server to keep players on. */
  public get available(): boolean {
    return this.address !== null;
  }

  /** The name they are signed in with on this device, or null. */
  public get name(): string | null {
    return this.ticket?.name ?? null;
  }

  public get state(): AccountState {
    if (!this.ticket) return 'guest';
    return this.lost ? 'elsewhere' : this.failures > 0 || (!this.has && this.savedAt === null) ? 'behind' : 'saved';
  }

  /** How long ago the server got the last save, in seconds. Null when it has not yet, in this visit. */
  public get savedAgo(): number | null {
    return this.savedAt === null ? null : seconds() - this.savedAt;
  }

  /** Hears whenever the state may have changed. */
  public on(hear: (state: AccountState, why?: 'out') => void): void {
    this.ears.add(hear);
  }

  /** Keeps the player on the server from now on. `changes` come with it, and are made here too if it works. */
  public async make(name: string, pin: string, changes: ProfileChange = {}): Promise<Reply> {
    const problem = oddPin(pin) ?? oddName(name);
    if (problem) return problem;
    const key = nameKey(name);
    const stamp = newId();
    const save = { ...this.profile.save(), ...changes, name: cleanName(name) };
    const reply = await this.tell({ do: 'make', name, pin, page: this.page, save, stamp });
    if (!reply.ok && reply.why === 'offline') this.unsure = { key, pin };
    // Nobody else took it: the answer to the last try got lost
    if (!reply.ok && reply.why === 'taken' && this.unsure?.key === key && this.unsure.pin === pin) {
      const again = await this.tell({ do: 'enter', name, pin });
      if (again.ok) return this.moveIn(again, { ...changes, name });
    }
    return reply.ok ? this.moveIn(reply, { ...changes, name }) : reply;
  }

  /** Asks for a player that is on the server. Nothing changes here before `accept`. */
  public async enter(name: string, pin: string): Promise<Reply> {
    return oddName(name) ?? (isPin(pin) ? this.tell({ do: 'enter', name, pin }) : { ok: false, why: 'odd' });
  }

  /** Puts that player in place of the one on this device. The page has to load again after this. */
  public accept({ name, token, save, stamp }: AccountFacts): void {
    this.has = false;
    this.ticket = null;
    this.profile.replace(save!);
    this.profile.close();
    keepTicket({ name, token: token!, last: [stamp!], ahead: false, open: false });
  }

  /** After all not: the server lets go of this device again. */
  public decline({ name, token }: AccountFacts): void {
    void this.tell({ do: 'leave', name, token: token! });
  }

  /** The game starts: gets the player onto this page, and says whether the server has a newer save. */
  public async open(): Promise<Opened> {
    const { ticket } = this;
    if (!ticket) return { is: 'guest' };
    const reply = await this.tell(() => ({ do: 'open', name: ticket.name, token: ticket.token, page: this.page, last: ticket.last }));
    if (this.ticket !== ticket) return { is: 'guest' };
    if (!reply.ok) {
      if (reply.why === 'out') return this.dropOut(), { is: 'out' };
      this.fail();
      return { is: 'offline' };
    }
    this.failures = 0;
    this.has = true;
    ticket.name = reply.name;
    const { me } = this.profile;
    const isNew = me.intro === 'new';
    // The last save of the visit before may not have made it
    const ahead = !isNew && (ticket.ahead || (ticket.open && !reply.had));
    if (!isNew && (reply.yours || ticket.last.includes(reply.stamp!))) {
      ticket.ahead = ahead;
      ticket.open = false;
      this.savedAt = seconds();
      this.update();
      if (ahead) this.plan(SOON);
      return { is: 'same' };
    }
    this.theirs = reply.stamp!;
    return { is: 'newer', save: reply.save!, apart: ahead && !sameWorth(me, reply.save!) };
  }

  /** As open(), but the game waits no longer than this for an answer (s). One that comes later only counts if the player was elsewhere. */
  public async start(patience: number): Promise<Opened> {
    let waiting = true;
    const opening = this.open().then((opened) => {
      if (!waiting && opened.is === 'newer') this.lose();
      return opened;
    });
    const enough = new Promise<Opened>((resolve) => window.setTimeout(() => resolve({ is: 'offline' }), patience * 1000));
    const first = await Promise.race([opening, enough]);
    waiting = false;
    return first;
  }

  /** Plays on with the save the server had, or with the one on this device, which then takes its place. */
  public choose(save: object | null): void {
    const { ticket } = this;
    if (!ticket) return;
    if (!save) {
      ticket.ahead = true;
      this.plan(SOON);
      return this.update();
    }
    this.profile.replace(save);
    ticket.last = [this.theirs];
    this.allSaved();
  }

  /** Sends the save now. Says whether the server has everything. */
  public async save(): Promise<boolean> {
    await this.send();
    return this.state === 'saved' && !this.changed;
  }

  public async rename(to: string): Promise<Reply> {
    const { ticket } = this;
    if (!ticket) return { ok: false, why: 'out' };
    const problem = oddName(to);
    if (problem) return problem;
    // By then a save on its way has arrived, and none is lost between the two names
    const reply = await this.tell(() => ({ do: 'rename', name: ticket.name, token: ticket.token, to }));
    if (reply.ok) {
      ticket.name = reply.name;
      this.update();
    } else if (reply.why === 'out') this.dropOut();
    return reply;
  }

  public async changePin(pin: string): Promise<Reply> {
    const { ticket } = this;
    if (!ticket) return { ok: false, why: 'out' };
    const reply = oddPin(pin) ?? (await this.tell({ do: 'pin', name: ticket.name, token: ticket.token, pin }));
    if (!reply.ok && reply.why === 'out') this.dropOut();
    return reply;
  }

  /** Takes the player off the server for good. */
  public async erase(): Promise<Reply> {
    const { ticket } = this;
    if (!ticket) return { ok: true, name: '' };
    const reply = await this.tell({ do: 'erase', name: ticket.name, token: ticket.token });
    if (!reply.ok && reply.why !== 'out') return reply;
    this.forget();
    return { ok: true, name: ticket.name };
  }

  /** This device is no longer signed in. The server keeps the player. */
  public forget(): void {
    const { ticket } = this;
    if (!ticket) return;
    this.drop();
    void this.tell({ do: 'leave', name: ticket.name, token: ticket.token }, true);
    this.say();
  }

  private moveIn({ name, token, stamp }: AccountFacts, changes: ProfileChange): Reply {
    this.unsure = null;
    this.ticket = { name, token: token!, last: [stamp!], ahead: false, open: false };
    this.has = true;
    this.profile.change({ ...changes, name });
    this.allSaved();
    return { ok: true, name };
  }

  /** What is here is what the server has. */
  private allSaved(): void {
    const { ticket } = this;
    if (!ticket) return;
    ticket.ahead = ticket.open = this.changed = false;
    this.savedAt = seconds();
    this.rest();
    this.update();
  }

  private rest(): void {
    window.clearTimeout(this.timer);
    this.timer = 0;
  }

  /** Everything that is not where the car stands is worth sending soon. */
  private note(changed: ReadonlySet<keyof Profile>): void {
    const { ticket } = this;
    if (!ticket || this.lost) return;
    this.changed = true;
    const counts = [...changed].some((key) => !TRIVIAL.has(key));
    if (counts && !ticket.ahead) {
      ticket.ahead = true;
      keepTicket(ticket);
    }
    this.plan(counts ? Math.max(SOON, this.sentAt + APART - seconds()) : Math.max(SOON, this.sentAt + PLACE - seconds()));
  }

  /** Sends the save in this many seconds, or earlier if that was planned. */
  private plan(within: number): void {
    const at = seconds() + (this.failures > 0 ? Math.max(within, AGAIN[Math.min(this.failures, AGAIN.length) - 1]) : within);
    if (this.timer && this.due <= at) return;
    window.clearTimeout(this.timer);
    this.due = at;
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      void this.send();
    }, (at - seconds()) * 1000);
  }

  private async send(): Promise<void> {
    if (!this.ticket || this.lost) return;
    this.rest();
    // There was no connection when the game started
    if (!this.has) {
      const opened = await this.open();
      if (opened.is === 'newer') return this.lose();
      if (opened.is !== 'same') return;
    }
    let sent: Ticket | null = null;
    const reply = await this.tell(() => {
      sent = this.lost ? null : this.ticket;
      return sent && this.packed(sent);
    });
    if (sent) this.heard(reply, sent);
  }

  private packed(ticket: Ticket): AccountAsk {
    const stamp = newId();
    ticket.last = ticket.ahead ? [stamp] : [...ticket.last, stamp].slice(-MOST_STAMPS);
    ticket.open ||= ticket.ahead;
    ticket.ahead = this.changed = false;
    this.sentAt = seconds();
    keepTicket(ticket);
    return { do: 'save', name: ticket.name, token: ticket.token, page: this.page, save: this.profile.save(), stamp };
  }

  private heard(reply: Reply, ticket: Ticket): void {
    if (this.ticket !== ticket) return;
    if (reply.ok) {
      this.failures = 0;
      this.savedAt = seconds();
      if (ticket.last.includes(reply.stamp!)) ticket.open = false;
      this.update();
      return;
    }
    this.changed = true;
    if (reply.why === 'elsewhere') this.lose();
    else if (reply.why === 'out') this.dropOut();
    else this.fail();
  }

  /** No answer. Everything is still on this device, and goes along with the next try. */
  private fail(): void {
    this.failures++;
    this.plan(0);
    this.say();
  }

  /** Another page has the player. This one stops, so that what it does from here on is not mistaken for theirs. */
  private lose(): void {
    if (this.lost) return;
    this.lost = true;
    this.rest();
    this.profile.close();
    this.say();
  }

  /** The PIN was changed, or the player erased, on another device. What is here stays here. */
  private dropOut(): void {
    this.drop();
    for (const hear of [...this.ears]) hear('guest', 'out');
  }

  private drop(): void {
    this.ticket = null;
    this.has = this.lost = this.changed = false;
    this.savedAt = null;
    this.failures = 0;
    this.rest();
    forgetChoice(KEY);
  }

  /** The page may be gone in a moment, and then this is the last chance. It does not wait its turn. */
  private hide(): void {
    this.hiddenAt ??= seconds();
    const { ticket } = this;
    if (!ticket || !this.has || this.lost || !this.changed) return;
    void this.ask(this.packed(ticket), true).then((reply) => this.heard(reply, ticket));
  }

  private show(): void {
    const away = this.hiddenAt === null ? 0 : seconds() - this.hiddenAt;
    this.hiddenAt = null;
    if (this.ticket && !this.lost && away > AWAY) void this.send();
  }

  private update(): void {
    if (this.ticket) keepTicket(this.ticket);
    this.say();
  }

  private say(): void {
    for (const hear of [...this.ears]) hear(this.state);
  }

  /** One question after the other. A function makes up its question when it is its turn, or thinks better of it. */
  private tell(ask: AccountAsk | (() => AccountAsk | null), leaving = false): Promise<Reply> {
    const turn = this.line.then(() => {
      const now = typeof ask === 'function' ? ask() : ask;
      return now ? this.ask(now, leaving) : ({ ok: false, why: 'offline' } as const);
    });
    this.line = turn;
    return turn;
  }

  private async ask(ask: AccountAsk, leaving: boolean): Promise<Reply> {
    const stop = new AbortController();
    const tooLong = window.setTimeout(() => stop.abort(), PATIENCE * 1000);
    try {
      const response = await fetch(this.address!, { method: 'POST', body: JSON.stringify(ask), signal: stop.signal, credentials: 'omit', cache: 'no-store', keepalive: leaving });
      return ((await response.json()) as AccountAnswer | null) ?? { ok: false, why: 'offline' };
    } catch {
      return { ok: false, why: 'offline' };
    } finally {
      window.clearTimeout(tooLong);
    }
  }
}

const oddName = (name: string): Reply | null => (nameKey(name) === null ? { ok: false, why: 'odd' } : null);
const oddPin = (pin: string): Reply | null => (!isPin(pin) || isEasyPin(pin) ? { ok: false, why: 'odd' } : null);

/** Nobody would mind losing one of the two. */
function sameWorth(here: Readonly<Profile>, there: object): boolean {
  const of = ({ cash, owned, kings }: Partial<Profile>): string => JSON.stringify([cash, [...(owned ?? [])].sort(), kings]);
  return of(here) === of(there as Partial<Profile>);
}

function readTicket(): Ticket | null {
  try {
    const t = JSON.parse(readChoice(KEY) ?? 'null') as Partial<Ticket> | null;
    if (!t || typeof t.name !== 'string' || typeof t.token !== 'string' || !Array.isArray(t.last)) return null;
    return { name: t.name, token: t.token, last: t.last, ahead: t.ahead === true, open: t.open === true };
  } catch {
    return null;
  }
}
const keepTicket = (ticket: Ticket): void => saveChoice(KEY, JSON.stringify(ticket));
