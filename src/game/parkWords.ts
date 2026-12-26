import { KINGS } from '../data/kings';
import { MONEY } from '../data/money';
import { HOT_STREAK, type Climb } from '../data/parkRanks';
import { PARK_RULES, type Points } from '../data/parkRules';
import type { CardNews, CourtKey, CourtNews, GameResult } from '../net/matches';
import { PLAYER_COLORS, type PlayerId } from '../net/protocol';
import type { GameContext } from './context';
import type { CastInfo } from './courtCast';
import { rivalsOf, seatFor, type Crew, type CrewGame, type Invite } from './crew';
import { dollars } from './dom';
import type { CardView, InfoView, PlayerView, ResultView } from './parkCards';
import type { SignText } from './parkMarks';
import type { ParkSeat } from './parkSeat';
import { courtName, type ParkCourt } from './parkSpots';
import { sizeOf, type MadeUp, type Sides, type Sport } from './sportMatch';

/** The game this player is in, or that is about to start. */
export interface Playing {
  id: string;
  court: ParkCourt;
  /** `id` is null for the bot. */
  opponent: { id: PlayerId | null; name: string };
  stake: number;
  /** Against the bot, for nothing, until somebody comes. */
  warmUp: boolean;
  /** Which leg of the game the engine plays, or -1 until it has started. */
  leg: number;
  /** Their own points first. */
  score: Points;
  /** Seconds the player has been away from the court, without a connection, and playing without the other one. */
  away: number;
  lost: number;
  alone: number;
  /** Seconds since the last point, or since somebody gave up. Null while the game is on. */
  over: number | null;
  /** How it ended, as soon as that is known. Comes up on screen once the engine has shown the last point. */
  end: Ended | null;
  shown: boolean;
  /** They have to decide whether they really want to forfeit. */
  asks: boolean;
  /** Somebody else has come to play, and they want to finish the game against the bot first. */
  finishing: boolean;
  /** Rank before the game. */
  rank: number;
  /** Who the player is up against, when it is neither a friend nor the bot of the court. */
  challenger: Challenger | null;
  /** Friends are in the same team. */
  crew: CrewGame | null;
  /** Everybody in it, for friends who watch. */
  cast: CastInfo[];
}

/**
 * Somebody who waits at a court to play this player, as at the start of the game (tutorial.ts). Made up, like the bot.
 * What they say and how good they are may change from one game to the next.
 */
export interface Challenger {
  court: CourtKey;
  /** What people call the place. */
  place: string;
  name: string;
  /** There are more of them than one. */
  many: boolean;
  /** Who it is, as the engine needs them. */
  who: MadeUp;
  /** Who plays with the player, and who with them, when it is not one on one. */
  team?: Sides;
  /** What they say to the player, before a game and about the last one. */
  says: string;
  /** Points to win. */
  target: number;
  /** What beating them pays. */
  pays: number;
  /** They stay where they are whatever the player does, and leave the court to others. */
  patient?: boolean;
  /** Which game of the story it is, by its place in KINGS. */
  king?: number;
  /** A game against them is over. Not when the player walked away from it. */
  played(won: boolean): void;
  /** They lost, and the player has seen the result. */
  settled(): void;
  /** The player does not want to play them. */
  skip(): void;
}

/** A game that has just ended. */
export interface Ended {
  id: string;
  sport: Sport;
  /** Null after a game against the bot. */
  opponent: PlayerId | null;
  won: boolean | null;
  title: string;
  score: Points;
  /** What they got or lost, in words. */
  money: string;
  streak: number;
  climb: Climb;
  promoted: boolean;
  /** How it ended, when it was not by playing. */
  note: string;
  challenger: Challenger | null;
  crew: CrewGame | null;
}

/**
 * Walking away from a game loses it after this long, and the room waits this long for somebody who is gone. Friends who
 * are in for the final hear this much later that the player has stepped away from it (s).
 */
export const PATIENCE = { walkedAway: 10, gone: 25, offer: 4 };

const inOrder = (n: number): string => `${n}${n === 2 ? 'nd' : n === 3 ? 'rd' : 'th'}`;
const secondsLeft = (n: number): number => Math.max(0, Math.ceil(n));
const capital = (text: string): string => text[0].toUpperCase() + text.slice(1);
const wantsRides = (n: number): string => `${n} more ${n === 1 ? 'ride' : 'rides'}`;
const upright = ([a, b]: Points): string => `${a} – ${b}`;

/** What beating them brings, or nothing when it is just for fun. */
export const prizeOf = ({ pays }: Challenger): string => (pays ? dollars(pays) : '');

/** Why a game ended without the last point. */
export function howItEnded(why: GameResult['why'], won: boolean | null, stake: number, other: string): string {
  if (why === 'played') return '';
  if (won !== null) return won ? `${other} left the game.` : 'You left the game.';
  return `${why === 'left' ? 'You were both gone' : 'Your games did not agree on the score'}${stake ? ', so you both get your stake back' : ''}.`;
}

/** Everything the park says: on its cards, on the signs over the spots, and in the app. */
export class ParkWords {
  constructor(
    private readonly ctx: GameContext,
    private readonly seat: ParkSeat
  ) {}

  /** The player themselves is "You". */
  public nameOf(id: PlayerId): string {
    const { room } = this.ctx;
    return id === room.me ? 'You' : (room.others.get(id)?.card.name ?? 'Somebody');
  }

  /** The other one of the first two in line. */
  public otherInLine(): PlayerId | null {
    const line = this.seat.table?.line;
    if (!line || line.length < 2) return null;
    return line[0].id === this.ctx.room.me ? line[1].id : line[0].id;
  }

  /** On the spot, or in line. `on` is false when they have stepped off it while they wait. */
  public atSpot(at: ParkCourt, on: boolean, company: boolean): CardView | null {
    const { ctx, seat } = this;
    const about = { kind: 'info', sport: at.sport, court: courtName(at) } as const;
    const bot = `Play the bot, win ${dollars(MONEY.bot[at.sport])}`;
    const stay = ctx.whyStay();
    if (stay) return { ...about, title: 'Not right now', sub: stay };
    if (!company) {
      const alone = ctx.room.state === 'lost' ? 'No connection to your friends right now.' : 'Nobody else is here.';
      return { ...about, title: 'Your court', sub: `${PARK_RULES[at.sport].words}. ${alone}`, main: bot };
    }
    const { table, card } = seat;
    if (card && table) return this.matchCard(at, table, card);
    if (table?.turn && table.turn.id !== ctx.room.me) return { ...about, title: `${this.nameOf(table.turn.id)} is up`, sub: 'The court is free after that.' };
    const line = table?.line ?? [];
    const place = line.findIndex((w) => w.id === ctx.room.me);
    if (place <= 0) {
      const waiting = { ...about, title: 'You have next', sub: 'Waiting for a challenger. Everyone in the room can see it.' };
      return on ? { ...waiting, main: bot, second: 'Warm up' } : waiting;
    }
    return { ...about, ...this.whileWaiting(table!, place) };
  }

  /** Somebody waits here for the player, but others are playing. */
  public nextUp(who: Challenger, at: ParkCourt): InfoView {
    const news = this.seat.courts.get(at.key);
    const on = news ? this.whatIsOn(news) : '';
    return { kind: 'info', sport: at.sport, court: who.place, title: `You’re next against ${who.name}`, sub: `${on && `${on}. `}The court is yours after that.`, second: 'Someone else' };
  }

  /** "Sam 5 – 3 Cris", or who is about to play. */
  private whatIsOn({ line, game, bot, turn }: CourtNews): string {
    if (game) return `${this.nameOf(game.players[0])} ${upright(game.score)} ${this.nameOf(game.players[1])}`;
    if (bot && line.length) return `${this.nameOf(line[0].id)} ${bot.mine} – ${bot.theirs} ${bot.who ?? 'Bot'}`;
    if (turn) return `${this.nameOf(turn.id)} is up`;
    return line.length > 1 ? `${this.nameOf(line[0].id)} and ${this.nameOf(line[1].id)} are up` : '';
  }

  /** A friend needs somebody for their final, or the player is in and waits for it to start. */
  public invited(invite: Invite, isIn: boolean): InfoView {
    const { from, king, fun, people } = invite;
    const name = this.nameOf(from);
    const { pays, stop } = KINGS[king];
    const about = { kind: 'info', sport: 'basketball', court: fun ? stop.name : `${stop.name} · win ${dollars(pays)}` } as const;
    const mine = invite.in.indexOf(this.ctx.room.me);
    const instead = people[seatFor(mine >= 0 ? mine : invite.in.length)]?.name ?? '';
    if (isIn) return { ...about, title: 'You’re in', sub: `You play for ${instead}. ${name} starts the game.`, second: 'Leave' };
    return { ...about, title: `${name} needs you for the final`, sub: `Three on three against ${rivalsOf(invite)}. You play for ${instead}.`, main: 'I’m in', second: 'Not now' };
  }

  /** Who plays along, or that somebody could. */
  private aboutFriends({ team }: Challenger, crew: Crew): string {
    if (!team || !crew.offers) return '';
    const { places } = crew;
    const left = team.mates.slice(places.length).map((mate) => mate.name);
    if (!places.length) return `Friends in your room can play for ${left.join(' or ')}.`;
    return `${places.map(({ name, instead }) => `${name} plays for ${instead}`).join(', ')}.${left.length ? ' One spot left.' : ''}`;
  }

  /** Somebody at this court taunts the player, who can answer with a game. */
  public challenge(who: Challenger, at: ParkCourt, crew: Crew): InfoView {
    const { name, many, says, target, patient, team, place } = who;
    const prize = prizeOf(who);
    return {
      kind: 'info',
      sport: at.sport,
      court: prize ? `${place} · win ${prize}` : place,
      title: `${name} ${many ? 'are' : 'is'} calling you out`,
      sub: `“${says}”`,
      note: this.aboutFriends(who, crew),
      main: `${sizeOf(team)} to ${target}`,
      second: patient ? 'Someone else' : 'Skip',
    };
  }

  private whileWaiting({ line, game, bot }: CourtNews, place: number): { title: string; sub: string } {
    const [a, b] = line.map((w) => this.nameOf(w.id));
    if (bot) return { title: `${a} ${bot.mine} – ${bot.theirs} ${bot.who ?? 'Bot'}`, sub: place > 1 ? `You are ${inOrder(place)} in line.` : bot.who ? 'You have next.' : `You play ${a} after this.` };
    const title = game ? `${this.nameOf(game.players[0])} ${upright(game.score)} ${this.nameOf(game.players[1])}` : `${a} and ${b} are up`;
    return { title, sub: place === 2 ? 'You have next. The winner stays on.' : `You are ${inOrder(place - 1)} in line. The winner stays on.` };
  }

  private matchCard(at: ParkCourt, table: CourtNews, card: CardNews): CardView {
    const { room, profile, clock } = this.ctx;
    const mine = table.line[0].id === room.me ? 0 : 1;
    const player = (i: number): PlayerView => {
      const { id, rank } = table.line[i];
      const { slot, streak } = this.about(id);
      return { name: id === room.me ? profile.me.name : this.nameOf(id), color: PLAYER_COLORS[slot], rank, streak, ready: card.ready.includes(id) };
    };
    return {
      kind: 'match',
      sport: at.sport,
      court: courtName(at),
      rules: PARK_RULES[at.sport].words,
      players: [player(mine), player(1 - mine)],
      stake: card.stake,
      bets: card.bets,
      note: this.aboutBet(card, this.nameOf(table.line[1 - mine].id), card.rides[mine], card.rides[1 - mine]),
      left: card.until === null ? null : secondsLeft(card.until - clock()),
    };
  }

  private aboutBet({ bets, by, stake }: CardNews, them: string, mineToGo: number, theirsToGo: number): string {
    if (mineToGo) return `Bets open after ${wantsRides(mineToGo)}`;
    if (theirsToGo) return `${them} can bet after ${wantsRides(theirsToGo)}`;
    if (bets.length < 2) return 'Not enough cash for a bet';
    if (!by) return '';
    return `${by === this.ctx.room.me ? 'Your' : `${them}’s`} ${stake ? 'offer' : 'choice'}`;
  }

  /** What there is to say during a game. Most of the time nothing. */
  public inGame(playing: Playing): InfoView | null {
    const { court, opponent, away, warmUp, challenger } = playing;
    const about = { kind: 'info', sport: court.sport, court: challenger?.place ?? courtName(court) } as const;
    if (playing.asks) return { ...about, title: 'Forfeit the game?', sub: `${capital(this.costs(playing))}.`, main: 'Keep playing', second: 'Forfeit' };
    if (away > 1 && playing.over === null) {
      const sub = warmUp ? '' : `Or ${this.costs(playing)}.`;
      return { ...about, title: 'Back to the court', sub, countdown: secondsLeft(PATIENCE.walkedAway - away) };
    }
    if (opponent.id !== null) return this.withFriend(playing, opponent.id, about);
    const next = this.seat.table?.line[1];
    // Whoever has an opponent of their own waits for the court, and not for the player
    if (!next || next.own || challenger || playing.finishing || warmUp || playing.over !== null) return null;
    const name = this.nameOf(next.id);
    return { ...about, title: `${name} wants to play you`, sub: 'The bot can wait.', main: `Play ${name} now`, second: 'Finish first' };
  }

  private withFriend(playing: Playing, id: PlayerId, about: Pick<InfoView, 'kind' | 'sport' | 'court'>): InfoView | null {
    const { opponent, stake, lost, alone, leg, score, over } = playing;
    const { game } = this.seat;
    const { room, clock } = this.ctx;
    if (game && game.leg !== leg) {
      if (game.leg > 0) return { ...about, title: `You ${upright(score)} ${opponent.name}`, sub: 'The game goes on from here.' };
      const sub = stake ? `${dollars(stake)} each. The winner takes ${dollars(2 * stake)}.` : `${PARK_RULES[about.sport].words}, just for fun.`;
      return { ...about, title: `You against ${opponent.name}`, sub };
    }
    if (over !== null) {
      if (over < 1.5 || playing.end) return null;
      return { ...about, title: 'Checking the score', sub: lost ? 'No connection right now.' : `Waiting for word from ${opponent.name}.` };
    }
    const forIt = stake ? ` ${dollars(2 * stake)}` : '';
    if (lost > 1) return { ...about, title: 'No connection', sub: `${opponent.name} wins${forIt} if it is not back in time.`, countdown: secondsLeft(PATIENCE.gone - lost) };
    const wins = `You win${forIt} if they are not back in time.`;
    if (game?.pause) return { ...about, title: `${opponent.name} is coming back`, sub: wins, countdown: secondsLeft(game.pause.until - clock()) };
    const other = room.others.get(id);
    if (alone < 1.5 || !other) return null;
    const gone = other.lost ? `${opponent.name} lost the connection` : `${opponent.name} has put the phone away`;
    return { ...about, title: gone, sub: wins, countdown: secondsLeft(PATIENCE.gone - alone) };
  }

  /** What forfeiting a game costs: "Sam wins the $500". */
  public costs({ opponent, stake, challenger, crew }: Playing): string {
    if (crew?.seat) return `${crew.people[0].name} plays on without you`;
    if (crew?.people.some((person, seat) => seat > 0 && person.id)) return 'the game is over for your friends, too';
    if (challenger) return `${opponent.name} ${challenger.many ? 'wait' : 'waits'} for you here`;
    return stake ? `${opponent.name} wins the ${dollars(2 * stake)}` : 'it counts as a loss';
  }

  /** After a game, with what to do next. */
  public after(ended: Ended): ResultView {
    const { card, table } = this.seat;
    const { me } = this.ctx.room;
    const { score, opponent, challenger, crew, ...rest } = ended;
    const view = { ...rest, kind: 'result', score: upright(score), second: 'Leave' } as const;
    const turn = table?.turn && table.turn.id !== me ? this.nameOf(table.turn.id) : null;
    if (crew?.seat) {
      const leader = crew.people[0].name;
      return { ...view, note: ended.won ? `“${challenger!.says}”` : `${leader} can start another one.`, main: ended.won ? 'Shake hands' : 'Stay in', second: ended.won ? '' : 'Leave' };
    }
    if (turn && !ended.won) return { ...view, note: `${turn} is next. Step on the spot to go after that.`, main: 'OK', second: '' };
    if (challenger) return { ...view, note: `“${challenger.says}”`, main: ended.won ? 'Shake hands' : 'Run it back', second: ended.won ? '' : challenger.patient ? 'Later' : 'Skip' };
    if (card) {
      const other = this.otherInLine()!;
      const name = this.nameOf(other);
      if (other !== opponent) return { ...view, main: `Play ${name}`, note: view.note || `${name} has next.` };
      if (card.ready.includes(me)) return { ...view, main: card.ready.length > 1 ? 'Here we go' : `Waiting for ${name}` };
      return {
        ...view,
        main: `Run it back${card.stake ? ` for ${dollars(card.stake)}` : ''}`,
        note: card.ready.includes(other) ? `${name} wants to run it back.` : view.note,
      };
    }
    const place = table?.line.findIndex((w) => w.id === me) ?? -1;
    if (place > 0) return { ...view, main: 'Stay in line', note: view.note || `${place} ahead of you.` };
    return { ...view, main: opponent === null ? 'Run it back' : 'Play the bot' };
  }

  /** The sign over a spot, seen from the street. */
  public sign(court: ParkCourt, playing: Playing | null, challenger: Challenger | null): SignText {
    const news = this.seat.courts.get(court.key);
    const { words } = PARK_RULES[court.sport];
    if (news?.game) {
      const { players, score, stake } = news.game;
      return { title: players.map((id) => this.nameOf(id)).join('|'), score, sub: stake ? `Winner takes ${dollars(2 * stake)}` : words };
    }
    const own = playing?.court === court && playing.opponent.id === null ? playing : null;
    if (challenger && !own && !this.seat.taken(court.key)) {
      const prize = prizeOf(challenger);
      return { title: `${challenger.name} ${challenger.many ? 'are' : 'is'} waiting`, sub: `${challenger.team ? `${sizeOf(challenger.team)}, first` : 'First'} to ${challenger.target}${prize ? `, win ${prize}` : ''}` };
    }
    if (own) return { title: `You|${own.opponent.name}`, score: own.score, sub: own.warmUp ? 'Warming up' : own.challenger ? `First to ${own.challenger.target}` : words };
    const [first, second] = news?.line ?? [];
    if (news?.bot) return { title: `${this.nameOf(first.id)}|${news.bot.who ?? 'Bot'}`, score: [news.bot.mine, news.bot.theirs], sub: news.bot.warmUp ? 'Step up and play' : words };
    if (news?.turn) return { title: `${this.nameOf(news.turn.id)} ${news.turn.id === this.ctx.room.me ? 'are' : 'is'} up`, sub: 'About to play' };
    if (second && !second.own) return { title: `${this.nameOf(first.id)} and ${this.nameOf(second.id)}`, sub: news!.card?.stake ? `${dollars(news!.card.stake)} each` : 'About to play' };
    if (first && !first.own) return { title: `${this.nameOf(first.id)} ${first.id === this.ctx.room.me ? 'have' : 'has'} next`, sub: 'Step up and play', hot: this.about(first.id).streak >= HOT_STREAK };
    return { title: 'Step up', sub: `Beat the bot, win ${dollars(MONEY.bot[court.sport])}` };
  }

  /** The same in a few words, for the app. */
  public whoIsAt(court: ParkCourt, playing: Playing | null): { text: string; busy: boolean } {
    if (!this.seat.courts.get(court.key)?.line.length && playing?.court !== court) return { text: 'Free', busy: false };
    const { title, score } = this.sign(court, playing, null);
    const [left, right] = title.split('|');
    return { text: score ? `${left} ${upright(score)} ${right}` : title, busy: true };
  }

  private about(id: PlayerId): { slot: number; streak: number } {
    const { room, profile } = this.ctx;
    if (id === room.me) return { slot: room.slot, streak: profile.card().park.streak };
    const other = room.others.get(id);
    return { slot: other?.slot ?? 0, streak: other?.card.park.streak ?? 0 };
  }
}
