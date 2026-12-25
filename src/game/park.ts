import * as THREE from 'three';
import { MONEY } from '../data/money';
import { HOT_STREAK, afterGame, climbOf } from '../data/parkRanks';
import type { CardNews, CourtKey, CourtNews, GameNews, GameResult } from '../net/matches';
import { PLAYER_COLORS, type LookChoice, type PlayerId } from '../net/protocol';
import { askHowItEnded } from '../net/visit';
import type { CameraTargetOverride } from './cameraRig';
import type { Feature, GameContext } from './context';
import { dollars, h } from './dom';
import { isShortcut, isTyping } from './inputManager';
import { CHARACTERS } from './looks';
import { linkMatch } from './matchLink';
import { mountParkApp } from './parkApp';
import { ParkCards, hintCard, lineCard, type CardAction, type CardView, type InfoView, type PlayerView, type ResultView } from './parkCards';
import { ParkMarks, type SignText } from './parkMarks';
import { ParkSeat, type GameEnd } from './parkSeat';
import { courtName, isAtCourt, isOnSpot, parkCourts, type ParkCourt } from './parkSpots';
import { readChoice, saveChoice } from './savedChoice';
import type { MatchCallbacks, Sport } from './sportMatch';

const TARGET: Record<Sport, number> = { basketball: 11, tennis: 7 };
const RULES: Record<Sport, string> = { basketball: 'First to 11', tennis: 'Tiebreak to 7' };

/** Seconds on the spot before it counts, so that nobody calls next by walking over it. */
const STEP_ON = 0.35;
/** Seconds away from the court that take a player out of the line, and that lose a game. */
const OUT_OF_LINE = 4;
const WALKED_AWAY = 10;
/** Seconds the room waits for somebody who has lost the connection. */
const ROOM_WAITS = 25;
/** Somebody this close to a spot, on foot and for the first time, is shown the way to it (m). */
const SHOW_WAY = 24;
/** The sport's own show after the last point, before the court is free again (s). */
const AFTERMATH = 4;
/** How long a line about somebody else stays, and how long until the next one about the same person (s). */
const LINE_STAYS = 12;
const LINE_AGAIN = 90;

const NOTES_KEY = 'revere_park';
const SHOWN_KEY = 'revere_park_shown';

/** The game this player is in. */
interface Playing {
  kind: 'bot' | 'friend';
  id: string;
  court: ParkCourt;
  opponent: string;
  stake: number;
  /** Against the bot, for nothing, until somebody comes. */
  warmUp: boolean;
  /** The engine has the ball. */
  started: boolean;
  score: [number, number];
  /** Seconds since the player left the court, and since the connection was lost. */
  away: number;
  lost: number;
  /** Seconds since the engine said it is over. Negative before that. */
  over: number;
  /** Somebody waits, but the player wants to finish the game against the bot. */
  finishing: boolean;
  /** Rank before the game. */
  rank: number;
}

/** What the result card shows, apart from what others do meanwhile. */
type Result = Omit<ResultView, 'kind' | 'note' | 'main' | 'second'> & { id: string; opponent: string; bot: boolean; note: string };

const scratch = new THREE.Vector3();

/** A picture of the player standing still, with room for the card. */
interface Pose {
  of: 'spot' | 'result';
  /** From the camera to the player. */
  dx: number;
  dz: number;
  /** Where there is more to see: 1 to the right of the player, -1 to the left. */
  side: 1 | -1;
}
const POSE = { far: 6.4, fov: 50, after: 0.4 };

export interface ParkFeature extends Feature {
  /** Where the camera should be while a card is up, or null to follow the player as usual. */
  view(): CameraTargetOverride | null;
}

/**
 * Challenges at the basketball and tennis courts, as in the park of a big basketball game: step on the light at
 * the side of a court to call next, play the bot or a friend, for money if both want, and stay on while winning.
 *
 * The games themselves are played by the sports engines (ctx.sports). Who plays whom, for what and who won is up
 * to the referee in the room (src/net/matches.ts), which ParkSeat talks to.
 */
class Park implements ParkFeature {
  private readonly courts: readonly ParkCourt[];
  private readonly byKey: ReadonlyMap<CourtKey, ParkCourt>;
  private readonly marks: ParkMarks;
  private readonly seat: ParkSeat;
  private readonly cards = new ParkCards((action) => this.act(action));
  private readonly app: ReturnType<typeof mountParkApp>;
  /** The court whose spot the player has stepped on, until they leave it. */
  private at: ParkCourt | null = null;
  /** The spot closest to them, if it is close at all. */
  private near: ParkCourt | null = null;
  private playing: Playing | null = null;
  private result: Result | null = null;
  /** They chose to leave while still standing on the spot. */
  private declined = false;
  private onSpot = 0;
  private outside = 0;
  private sinceLook = 9;
  private sinceDraw = 9;
  private games = 0;
  /** An engine that is still showing the end of a game. */
  private ending: { sport: Sport; id: string; left: number } | null = null;
  private pot: HTMLElement | null = null;
  private news: ReadonlyMap<CourtKey, CourtNews> = new Map();
  private line: { el: HTMLElement; left: number } | null = null;
  private readonly told = new Map<string, number>();
  private hint: { card: ReturnType<typeof hintCard>; sport: Sport; shown: number } | null = null;
  private knowsWay = readChoice(SHOWN_KEY) !== null;
  private pose: Pose | null = null;
  private still = 0;
  private readonly picture: CameraTargetOverride = { camX: 0, camY: 0, camZ: 0, lookX: 0, lookY: 0, lookZ: 0, fov: POSE.fov };
  private time = 0;

  constructor(private readonly ctx: GameContext) {
    const { world, profile, room, hud, scene } = ctx;
    this.courts = parkCourts(world.basketballCourts, world.tennisCourts);
    this.byKey = new Map(this.courts.map((c) => [c.key, c]));
    this.marks = new ParkMarks(scene, this.courts, (x, z) => world.getWalkSurfaceY(x, z));
    this.seat = new ParkSeat({
      room,
      wallet: profile,
      clock: () => performance.now() / 1000,
      notes: { read: () => readChoice(NOTES_KEY), write: (text) => saveChoice(NOTES_KEY, text) },
      ask: (code, match) => askHowItEnded(profile, code, match),
      ended: (end) => this.gameEnded(end),
    });
    room.on('match', (msg, from) => from === null && msg.type === 'result' && this.hearResult(msg as unknown as GameResult));
    room.onChange((change) => change.type !== 'card' && (this.sinceDraw = 9));
    ctx.onJump(() => this.at && !this.playing && this.leave());
    window.addEventListener('pagehide', () => this.seat.pageCloses(true));
    window.addEventListener('pageshow', (e) => e.persisted && this.seat.pageCloses(false));
    window.addEventListener('keydown', (e) => {
      if (e.code === 'KeyX' && !e.repeat && !isShortcut(e) && !isTyping(e) && !ctx.input.held) this.cards.press();
    });
    hud.add('cards', 40, this.cards.el);
    this.app = mountParkApp(ctx, {
      courts: this.courts,
      whoIsAt: (court) => this.whoIsAt(court),
      goTo: (court) => this.goTo(court),
      game: () => this.gameInWords(),
      giveUp: () => {
        ctx.phone.close();
        this.giveUp();
      },
      waiting: () => this.seat.pending.filter((s) => s.stake).map(({ stake, opponent }) => ({ stake, name: opponent.name })),
    });
  }

  public update(dt: number): void {
    const { ctx, seat } = this;
    const { x, z, on } = ctx.focus();
    const onFoot = on === 'foot';
    this.time += dt;
    this.sinceLook += dt;
    this.sinceDraw += dt;
    if (this.sinceLook > 0.25) {
      this.sinceLook = 0;
      this.near = this.closest(x, z);
      this.marks.around(x, z, (court) => this.sign(court));
    }
    seat.update();
    if (seat.game && this.playing?.id !== seat.game.id) this.meet(seat.game);
    if (this.playing) this.watchGame(this.playing, dt, onFoot, x, z);
    else this.watchSpot(dt, onFoot, x, z);
    if (this.ending && (this.ending.left -= dt) < 0) this.stopEngine();
    this.showWay(dt, onFoot);
    this.strikePose(dt, onFoot);
    if (this.line && (this.line.left -= dt) < 0) this.setLine(null);
    if (this.sinceDraw > 0.2) this.draw();
    this.marks.update(dt, ctx.camera, this.at?.key ?? null);
  }

  // Stepping on the spot, and leaving again

  private closest(x: number, z: number): ParkCourt | null {
    let best: ParkCourt | null = null;
    let far = 60;
    for (const court of this.courts) {
      const d = Math.hypot(court.x - x, court.z - z);
      if (d < far) [best, far] = [court, d];
    }
    return best;
  }

  private watchSpot(dt: number, onFoot: boolean, x: number, z: number): void {
    const { at, near } = this;
    const on = onFoot && near !== null && isOnSpot(near, x, z);
    this.onSpot = on ? this.onSpot + dt : 0;
    if (!on) this.declined = false;
    else if (near !== at && !this.declined && this.onSpot > STEP_ON) return this.stepOn(near);
    if (!at) return;
    this.outside = onFoot && isAtCourt(at, x, z) ? 0 : this.outside + dt;
    if (this.outside > OUT_OF_LINE) {
      if (this.seat.court) this.ctx.toast(`You left the line at ${at.place}`, 2.6);
      return this.leave();
    }
    // The line is for when somebody else is in the room
    if (this.hasCompany) this.seat.come(at.key);
    else if (this.ctx.room.state !== 'lost') this.seat.go();
  }

  private stepOn(court: ParkCourt): void {
    this.at = court;
    this.result = null;
    this.outside = 0;
    this.rememberWay();
    this.ctx.audio.playPing();
    this.sinceDraw = 9;
  }

  private leave(): void {
    this.at = null;
    this.result = null;
    this.declined = true;
    this.outside = 0;
    this.seat.go();
    this.sinceDraw = 9;
  }

  private get hasCompany(): boolean {
    const { room } = this.ctx;
    return room.state === 'online' && room.others.size > 0;
  }

  // Playing

  private playBot(court: ParkCourt, warmUp: boolean): void {
    const id = `bot-${++this.games}`;
    this.begin({ kind: 'bot', id, court, opponent: 'the bot', stake: 0, warmUp, started: true });
    this.tellBotScore();
    const opponent = { id: null, name: 'Bot', look: botLook(court, this.ctx.profile.me.look) };
    const { sport, index } = court;
    this.ctx.sports[sport].startMatch({ id, sport, court: index, side: 0, target: TARGET[sport], opponent }, null, this.listen(id));
  }

  /** The stakes are being put up: the game is about to start. */
  private meet(game: GameNews): void {
    const court = this.at ?? this.byKey.get(this.seat.court ?? '');
    if (!court) return;
    if (this.playing) this.finish(true);
    const { stake, players } = game;
    this.begin({ kind: 'friend', id: game.id, court, opponent: this.nameOf(players[0] === this.ctx.room.me ? players[1] : players[0]), stake, warmUp: false, started: false });
  }

  private begin(what: Pick<Playing, 'kind' | 'id' | 'court' | 'opponent' | 'stake' | 'warmUp' | 'started'>): void {
    this.stopEngine();
    this.result = null;
    this.outside = 0;
    this.playing = { ...what, score: [0, 0], away: 0, lost: 0, over: -1, finishing: false, rank: climbOf(this.ctx.profile.me).rank };
    this.ctx.blockJump('Finish your game first');
    this.showPot();
    this.sinceDraw = 9;
  }

  private startFriend(playing: Playing, game: GameNews): void {
    const { ctx } = this;
    const { id, court } = playing;
    const side = game.players[0] === ctx.room.me ? 0 : 1;
    const opponentId = game.players[1 - side];
    const look = ctx.room.others.get(opponentId)?.card.look ?? CHARACTERS[0];
    playing.started = true;
    ctx.setOnFoot(true);
    ctx.audio.playWhistle();
    ctx.sports[court.sport].startMatch(
      { id, sport: court.sport, court: court.index, side, target: TARGET[court.sport], opponent: { id: opponentId, name: playing.opponent, look } },
      linkMatch(ctx, id, opponentId),
      this.listen(id)
    );
  }

  private listen(id: string): MatchCallbacks {
    return {
      score: (mine, theirs) => {
        const { playing } = this;
        if (playing?.id !== id) return;
        playing.score = [mine, theirs];
        if (playing.kind === 'bot') this.tellBotScore();
        else this.seat.score(id, mine, theirs);
      },
      over: (won) => {
        const { playing } = this;
        if (playing?.id !== id) return;
        playing.over = Math.max(0, playing.over);
        if (playing.kind === 'bot') this.botGameOver(won);
        else this.seat.over(id, won, ...playing.score);
      },
    };
  }

  private watchGame(playing: Playing, dt: number, onFoot: boolean, x: number, z: number): void {
    const { ctx, seat } = this;
    if (playing.kind === 'friend') {
      if (!seat.plays(playing.id)) return this.cutOff(playing);
      playing.lost = ctx.room.state === 'lost' ? playing.lost + dt : 0;
      const { game } = seat;
      if (!playing.started) {
        if (game && game.at !== null && ctx.clock() >= game.at) this.startFriend(playing, game);
        return;
      }
    } else if (playing.warmUp && seat.card) {
      // Somebody came to play
      this.finish(true);
      return ctx.audio.playPing();
    }
    if (playing.over >= 0) playing.over += dt;
    playing.away = onFoot && isAtCourt(playing.court, x, z) ? 0 : playing.away + dt;
    if (playing.away > WALKED_AWAY) this.giveUp();
  }

  /** Walking away, or the button in the Park app. */
  private giveUp(): void {
    const { playing } = this;
    if (!playing) return;
    if (playing.kind === 'friend') {
      // How that ends is up to the referee
      this.ctx.sports[playing.court.sport].endMatch();
      this.seat.quit(playing.id);
      playing.away = 0;
      playing.over = Math.max(0, playing.over);
    } else if (playing.warmUp) this.finish(true);
    else this.botGameOver(false, 'You left the court.');
  }

  private botGameOver(won: boolean, note = ''): void {
    const { ctx } = this;
    const playing = this.playing!;
    const { sport } = playing.court;
    if (playing.warmUp) return this.finish();
    const which = sport === 'tennis' ? 'tennis' : 'hoops';
    ctx.profile.change({ [which]: afterGame(ctx.profile.me[which], won, false) });
    const pays = won ? MONEY.bot[sport] : 0;
    if (pays) ctx.profile.earn(pays, 'bot');
    this.showResult(playing, won, pays, note);
    this.finish(note !== '');
  }

  private gameEnded(end: GameEnd): void {
    const { playing } = this;
    if (end.late || playing?.id !== end.match) return this.tellLate(end);
    const { won, why, stake, score, opponent } = end;
    if (score) playing.score = score;
    if (why === 'off') {
      this.ctx.toast(`No game: ${opponent.name} was not ready after all`, 3);
      return this.finish(true);
    }
    const note =
      why === 'played'
        ? ''
        : won
          ? `${opponent.name} left the game.`
          : won === false
            ? 'You left the game.'
            : `${why === 'left' ? 'You were both gone' : 'The two games did not agree on the score'}${stake ? ', so you both get your stake back' : ''}.`;
    this.showResult(playing, won, won === null ? 0 : won ? stake : -stake, note);
    this.finish(why !== 'played');
  }

  private showResult(playing: Playing, won: boolean | null, money: number, note: string): void {
    const { profile, audio } = this.ctx;
    const { court, opponent, score, kind, id, rank } = playing;
    const { hoops, tennis } = profile.me;
    const climb = climbOf(profile.me);
    this.result = {
      id,
      bot: kind === 'bot',
      opponent,
      sport: court.sport,
      won,
      title: won === null ? 'No winner' : won ? 'You win' : `${kind === 'bot' ? 'The bot' : opponent} wins`,
      score: `${score[0]} – ${score[1]}`,
      money,
      streak: (court.sport === 'tennis' ? tennis : hoops).streak,
      climb,
      promoted: climb.rank > rank,
      note,
    };
    if (won) audio.playWin();
    else audio.playBuzzer();
    if (money > 0) audio.playCash();
    this.sinceDraw = 9;
  }

  /** The game is over, one way or another. `now` also takes the ball away at once. */
  private finish(now = false): void {
    const { playing } = this;
    if (!playing) return;
    const { id, court, kind } = playing;
    this.playing = null;
    this.outside = 0;
    this.ending = { sport: court.sport, id, left: now ? 0 : AFTERMATH };
    if (now) this.stopEngine();
    if (kind === 'bot') this.seat.playsBot(null);
    this.ctx.blockJump(null);
    this.showPot();
    this.sinceDraw = 9;
  }

  private stopEngine(): void {
    const { ending } = this;
    this.ending = null;
    if (!ending) return;
    const engine = this.ctx.sports[ending.sport];
    // It may have ended the game by itself
    if (engine.match?.id === ending.id) engine.endMatch();
  }

  /** The player has left the room, or the room could not be reached any more. */
  private cutOff(playing: Playing): void {
    const slip = this.seat.pending.find((s) => s.match === playing.id);
    this.finish(true);
    this.leave();
    const { stake, opponent, court } = playing;
    if (slip?.left) {
      this.told.set(playing.id, this.time);
      this.say(court.sport, `You left the game, so ${opponent} wins${stake ? ` the ${dollars(2 * stake)}` : ''}.`);
    } else this.say(court.sport, `No connection, so the game is off.${stake ? ` Your ${dollars(stake)} waits until the room can say who won.` : ''}`);
  }

  /** A game from before has been settled. */
  private tellLate({ court, match, won, stake, opponent: { name } }: GameEnd): void {
    if (!stake || (won === false && this.told.has(match))) return;
    const text = won
      ? `You won your last game against ${name}: ${dollars(2 * stake)}`
      : won === false
        ? `You left your last game against ${name}, who won the ${dollars(2 * stake)}.`
        : `Your last game against ${name} had no winner. Your ${dollars(stake)} is back.`;
    this.say(this.byKey.get(court)?.sport ?? 'basketball', text);
  }

  // The card

  private act(action: CardAction): void {
    const { at, playing, result, seat } = this;
    this.sinceDraw = 9;
    if (typeof action === 'object') return seat.bet(action.bet);
    const main = action === 'main';
    if (playing) {
      // Only offered while somebody waits for the end of a game against the bot
      if (main) this.finish(true);
      else playing.finishing = true;
      return;
    }
    if (!at) return;
    if (result) {
      if (!main) return this.leave();
      this.result = null;
      const { card } = seat;
      if (card && this.nameOf(this.otherOnCard()) === result.opponent) seat.ready(true);
      else if (!card && result.bot && this.botIsFree()) this.playBot(at, false);
      return;
    }
    if (seat.card) return seat.ready(!seat.card.ready.includes(this.ctx.room.me));
    this.playBot(at, !main);
  }

  private draw(): void {
    this.sinceDraw = 0;
    const view = this.card();
    this.cards.show(view, this.result?.id);
    if (view?.kind === 'match') this.setLine(null);
    if (this.seat.courts !== this.news) this.hearNews();
    // Standing on the spot, the card says the same as the sign
    for (const court of this.courts) this.marks.setSign(court.key, court !== this.at || this.seat.courts.get(court.key)?.game != null || this.playing !== null);
    if (this.app.app.showing) this.app.refresh();
  }

  private card(): CardView | null {
    const { at, playing, result, seat } = this;
    if (playing) return this.gameView(playing);
    if (!at) return null;
    if (result) return this.resultView(result);
    const about = { kind: 'info', sport: at.sport, court: courtName(at) } as const;
    const pays = `Play the bot, win ${dollars(MONEY.bot[at.sport])}`;
    if (!this.hasCompany) {
      const sub = this.ctx.room.state === 'lost' ? 'No connection to your friends right now.' : `${RULES[at.sport]}. Nobody else is here.`;
      return { ...about, title: 'Your court', sub, main: pays };
    }
    const { table, card } = seat;
    if (card && table) return this.matchView(at, table, card);
    const line = table?.line ?? [];
    const place = line.findIndex((w) => w.id === this.ctx.room.me);
    if (place <= 0) return { ...about, title: 'You have next', sub: 'Waiting for a challenger. Everyone in the room can see it.', main: pays, second: 'Warm up' };
    const { game, bot } = table!;
    const [a, b] = line.map((w) => this.nameOf(w.id));
    const [left, right] = game ? game.players.map((id) => this.nameOf(id)) : [a, 'the bot'];
    const score = game?.score ?? (bot && [bot.mine, bot.theirs]);
    const title = score ? `${left} ${score[0]} – ${score[1]} ${right}` : `${a} and ${b} are up`;
    const ahead = place - (bot ? 1 : 2);
    const wait = ahead <= 0 ? (bot ? `You play ${a} after this.` : 'You have next. The winner stays on.') : `${ahead + 1}${ahead === 1 ? 'nd' : ahead === 2 ? 'rd' : 'th'} in line. The winner stays on.`;
    return { ...about, title, sub: wait };
  }

  /** Something to say during a game. Most of the time there is nothing. */
  private gameView(playing: Playing): InfoView | null {
    const { sport } = playing.court;
    const about = { kind: 'info', sport, court: courtName(playing.court) } as const;
    const { opponent, stake } = playing;
    const now = this.ctx.clock();
    if (playing.kind === 'bot') {
      const next = this.seat.table?.line[1];
      if (playing.away > 1) return { ...about, title: 'Back to the court', sub: 'Or the game is over.', countdown: Math.ceil(WALKED_AWAY - playing.away) };
      if (!next || playing.finishing || playing.warmUp) return null;
      const name = this.nameOf(next.id);
      return { ...about, title: `${name} wants to play you`, sub: 'Finish your game first, or leave the bot standing.', main: `Play ${name} now`, second: 'Finish first' };
    }
    const { game } = this.seat;
    if (!playing.started) {
      const at = game?.at ?? null;
      const sub = stake ? `${dollars(stake)} each. The winner takes ${dollars(2 * stake)}.` : `${RULES[sport]}, just for fun.`;
      return { ...about, title: `You against ${opponent}`, sub, countdown: at === null ? undefined : Math.max(0, Math.ceil(at - now)) };
    }
    const wins = `Or ${opponent} wins${stake ? ` ${dollars(2 * stake)}` : ''}.`;
    if (playing.away > 1) return { ...about, title: 'Back to the court', sub: wins, countdown: Math.ceil(WALKED_AWAY - playing.away) };
    if (playing.lost > 1) return { ...about, title: 'No connection', sub: `Trying to get you back. ${wins}`, countdown: Math.max(0, Math.ceil(ROOM_WAITS - playing.lost)) };
    if (game?.away && game.away.id !== this.ctx.room.me) {
      return { ...about, title: `${opponent} is not answering`, sub: 'You win if they are not back in time.', countdown: Math.max(0, Math.ceil(game.away.until - now)) };
    }
    if (playing.over > 1.5) return { ...about, title: 'Checking the score', sub: `Waiting for the word from ${opponent}.` };
    return null;
  }

  private matchView(at: ParkCourt, table: CourtNews, card: CardNews): CardView {
    const { me } = this.ctx.room;
    const mine = table.line[0].id === me ? 0 : 1;
    const player = (i: number): PlayerView => {
      const { id, rank } = table.line[i];
      const { slot, streak } = this.about(id);
      return { name: id === me ? this.ctx.profile.me.name : this.nameOf(id), color: PLAYER_COLORS[slot], rank: Math.min(rank, 7), streak, ready: card.ready.includes(id) };
    };
    const them = this.nameOf(table.line[1 - mine].id);
    const [mineToGo, theirsToGo] = [card.rides[mine], card.rides[1 - mine]];
    const rides = (n: number) => `${n} more ${n === 1 ? 'ride' : 'rides'}`;
    const note = mineToGo
      ? `Bets open after ${rides(mineToGo)}`
      : theirsToGo
        ? `${them} can bet after ${rides(theirsToGo)}`
        : card.bets.length < 2
          ? 'Not enough cash for a bet'
          : card.by
            ? `${card.by === me ? 'Your' : `${them}'s`} ${card.stake ? 'offer' : 'choice'}`
            : '';
    return {
      kind: 'match',
      sport: at.sport,
      court: courtName(at),
      rules: RULES[at.sport],
      players: [player(mine), player(1 - mine)],
      stake: card.stake,
      bets: card.bets,
      note,
      left: card.until === null ? null : Math.max(0, Math.ceil(card.until - this.ctx.clock())),
    };
  }

  private resultView(result: Result): ResultView {
    const { card, table } = this.seat;
    const { me } = this.ctx.room;
    const view = { ...result, kind: 'result', second: 'Leave' } as const;
    if (card) {
      const other = this.nameOf(this.otherOnCard());
      if (other !== result.opponent) return { ...view, main: `Play ${other}`, note: result.note || `${other} has next.` };
      const wants = card.ready.includes(this.otherOnCard()) ? `${other} wants to run it back.` : result.note;
      return { ...view, main: `Run it back${card.stake ? ` for ${dollars(card.stake)}` : ''}`, note: wants };
    }
    const place = table?.line.findIndex((w) => w.id === me) ?? -1;
    if (place > 0) return { ...view, main: 'Stay in line', note: `${place} ahead of you.` };
    if (result.bot) return { ...view, main: 'Run it back' };
    return { ...view, main: 'Wait for the next one' };
  }

  private otherOnCard(): PlayerId {
    const [a, b] = this.seat.table!.line;
    return a.id === this.ctx.room.me ? b.id : a.id;
  }

  /** Nobody else is in line, so the court is free for another game against the bot. */
  private botIsFree(): boolean {
    return (this.seat.table?.line.length ?? 1) < 2;
  }

  /** What the winner gets, under the scoreboard of the sport while its game is on. */
  private showPot(): void {
    this.pot?.remove();
    this.pot = null;
    const { playing } = this;
    if (!playing || !(playing.stake || (playing.kind === 'bot' && !playing.warmUp))) return;
    const { sport } = playing.court;
    const text = playing.kind === 'bot' ? `Win and get ${dollars(MONEY.bot[sport])}` : `Winner takes ${dollars(2 * playing.stake)}`;
    this.pot = h('div', { class: 'park-pot tabular' }, text);
    document.getElementById(sport === 'tennis' ? 'tennis-hud' : 'hoops-hud')?.append(this.pot);
  }

  // What the others are doing

  private hearNews(): void {
    const before = this.news;
    this.news = this.seat.courts;
    const { me } = this.ctx.room;
    for (const [key, { line, bot }] of this.news) {
      const court = this.byKey.get(key);
      const first = line[0];
      if (!court || !first || first.id === me) continue;
      const calls = line.length === 1 && !bot && !before.get(key)?.line.length;
      const about = `${first.id} ${key}`;
      if (!calls || this.time - (this.told.get(about) ?? -LINE_AGAIN) < LINE_AGAIN) continue;
      this.told.set(about, this.time);
      this.ctx.others.say(first.id, 'I got next');
      if (this.playing || this.at === court) continue;
      this.ctx.audio.playPing();
      this.say(court.sport, `${this.nameOf(first.id)} has next at ${court.place}`, { text: 'GPS', act: () => this.goTo(court) });
    }
    for (const court of this.courts) {
      const line = this.news.get(court.key)?.line ?? [];
      const waits = line.length === 1 && line[0].id !== me;
      this.ctx.dots.set(`park ${court.key}`, waits ? { x: court.x, z: court.z, color: '#e89b3c', label: `${this.nameOf(line[0].id)} has next` } : null);
    }
  }

  private hearResult({ players, winner, score, court }: GameResult): void {
    if (winner === null || players.includes(this.ctx.room.me) || this.playing) return;
    const won = players.indexOf(winner);
    this.ctx.toast(`${this.nameOf(winner)} beat ${this.nameOf(players[1 - won])} ${score[won]} – ${score[1 - won]} at ${this.byKey.get(court)?.place ?? 'the park'}`, 3.5);
  }

  /** A line above the driving controls, for a while. */
  private say(sport: Sport, text: string, button: { text: string; act: () => void } | null = null): void {
    this.setLine(lineCard(sport, text, button));
  }

  private setLine(el: HTMLElement | null): void {
    this.line?.el.remove();
    this.line = el && { el, left: LINE_STAYS };
    if (el) this.ctx.hud.add('cards', 41, el);
  }

  private goTo({ place, x, z }: ParkCourt): void {
    this.setLine(null);
    this.ctx.phone.close();
    if (this.ctx.gps.goToPlace({ name: place, x, z }) && this.ctx.focus().on !== 'car') this.ctx.toast(`The GPS is set to ${place}. Get in your car.`, 3);
  }

  private tellBotScore(): void {
    const { score, warmUp } = this.playing!;
    this.seat.playsBot({ mine: score[0], theirs: score[1], warmUp });
  }

  private nameOf(id: PlayerId): string {
    return id === this.ctx.room.me ? 'You' : (this.ctx.room.others.get(id)?.card.name ?? 'Somebody');
  }

  private about(id: PlayerId): { slot: number; streak: number } {
    const { room, profile } = this.ctx;
    if (id === room.me) return { slot: room.slot, streak: profile.card().park.streak };
    const other = room.others.get(id);
    return { slot: other?.slot ?? 0, streak: other?.card.park.streak ?? 0 };
  }

  private sign(court: ParkCourt): SignText {
    const { playing } = this;
    const news = this.seat.courts.get(court.key);
    const bot = MONEY.bot[court.sport];
    if (news?.game) {
      const { players, score, stake } = news.game;
      return { title: players.map((id) => this.nameOf(id)).join('|'), score, sub: stake ? `Winner takes ${dollars(2 * stake)}` : RULES[court.sport] };
    }
    const own = playing?.kind === 'bot' && playing.court === court ? { mine: playing.score[0], theirs: playing.score[1], warmUp: playing.warmUp } : null;
    const against = own ?? news?.bot;
    if (against) {
      const name = own ? 'You' : this.nameOf(news!.line[0].id);
      return { title: `${name}|Bot`, score: [against.mine, against.theirs], sub: against.warmUp ? 'Warming up' : RULES[court.sport] };
    }
    const [first, second] = news?.line ?? [];
    if (second) return { title: `${this.nameOf(first.id)} and ${this.nameOf(second.id)}`, sub: news!.card?.stake ? `${dollars(news!.card.stake)} each` : 'About to play' };
    if (first) return { title: `${this.nameOf(first.id)} ${first.id === this.ctx.room.me ? 'have' : 'has'} next`, sub: 'Step up and play', hot: this.about(first.id).streak >= HOT_STREAK };
    return { title: 'Step up', sub: `Beat the bot, win ${dollars(bot)}` };
  }

  private whoIsAt(court: ParkCourt): { text: string; busy: boolean } {
    const news = this.seat.courts.get(court.key);
    const { playing } = this;
    if (!news?.line.length && playing?.court !== court) return { text: 'Free', busy: false };
    const { title, sub, score } = this.sign(court);
    if (!score) return { text: news?.card ? `${title}, ${sub.toLowerCase()}` : title, busy: true };
    const [left, right] = title.split('|');
    return { text: `${left} ${score[0]} – ${score[1]} ${right}`, busy: true };
  }

  private gameInWords(): { text: string; costs: string } | null {
    const { playing } = this;
    if (!playing?.started) return null;
    const { opponent, score, stake, kind } = playing;
    return {
      text: `You ${score[0]} – ${score[1]} ${kind === 'bot' ? 'Bot' : opponent}`,
      costs: stake ? `${opponent} gets ${dollars(2 * stake)}` : 'It counts as a loss',
    };
  }

  // The camera

  /** Standing on the spot, or after a game, the player moves over for the card. The first step ends that. */
  private strikePose(dt: number, onFoot: boolean): void {
    const { at, ctx } = this;
    const { forward, backward, left, right, handbrake } = ctx.input.drive;
    const of = this.result ? 'result' : 'spot';
    const stands = onFoot && at !== null && !this.playing && !this.ending && !(forward || backward || left || right || handbrake);
    this.still = stands && (this.result || this.onSpot > 0) ? this.still + dt : 0;
    if (!at || this.still < POSE.after) {
      if (this.pose) document.body.classList.remove('park-pose');
      this.pose = null;
      return;
    }
    if (this.pose?.of !== of) {
      this.pose = of === 'result' ? this.faceOn() : this.alongside(at);
      document.body.classList.add('park-pose');
    }
    if (of === 'result') return;
    // Watching the court
    const wanted = Math.atan2(at.mid.x - ctx.player.x, -(at.mid.z - ctx.player.z));
    const off = Math.atan2(Math.sin(wanted - ctx.player.heading), Math.cos(wanted - ctx.player.heading));
    ctx.player.heading += off * (1 - Math.exp(-5 * dt));
  }

  private faceOn(): Pose {
    const { heading } = this.ctx.player;
    return { of: 'result', dx: -Math.sin(heading), dz: Math.cos(heading), side: 1 };
  }

  /** Along the side of the court, from whichever end there is nothing in the way. */
  private alongside({ mid, x, z, tight }: ParkCourt): Pose {
    const { player, world } = this.ctx;
    // A little from outside, so that the court is in the picture
    const lean = tight ? 0 : 0.24;
    const [outX, outZ] = [x - mid.x, z - mid.z].map((d) => d / Math.hypot(x - mid.x, z - mid.z));
    const poses = [1, -1].map((end): Pose => {
      const [dx, dz] = [mid.cos * end * 0.97 - outX * lean, mid.sin * end * 0.97 - outZ * lean];
      return { of: 'spot', dx, dz, side: -outX * -dz + -outZ * dx > 0 ? 1 : -1 };
    });
    const free = ({ dx, dz }: Pose) => [0.5, 1].every((part) => !world.collider.resolveCircle(player.x - dx * POSE.far * part, player.z - dz * POSE.far * part, 0.4).hit);
    return poses.find(free) ?? poses[0];
  }

  public view(): CameraTargetOverride | null {
    const { pose, picture, ctx } = this;
    if (!pose) return null;
    const { x, y, z } = ctx.player;
    const { aspect } = ctx.camera;
    const upright = aspect < 1;
    picture.camX = x - pose.dx * POSE.far;
    picture.camZ = z - pose.dz * POSE.far;
    picture.camY = Math.max(y + (upright ? 2.4 : 1.7), ctx.world.getWalkSurfaceY(picture.camX, picture.camZ) + 1.2);
    if (upright) {
      // Looking down a little puts the player above the card
      picture.lookX = x - pose.dx * 1.5;
      picture.lookY = y;
      picture.lookZ = z - pose.dz * 1.5;
      return picture;
    }
    // Sideways the player stands next to it
    const aside = aspect < 2 ? 0.5 : pose.of === 'result' ? 0.77 : 0.66;
    const turn = pose.side * Math.atan(aside * aspect * Math.tan((POSE.fov * Math.PI) / 360));
    picture.lookX = picture.camX + (pose.dx * Math.cos(turn) - pose.dz * Math.sin(turn)) * POSE.far;
    picture.lookZ = picture.camZ + (pose.dz * Math.cos(turn) + pose.dx * Math.sin(turn)) * POSE.far;
    picture.lookY = y + 1;
    return picture;
  }

  // The first time

  /** Shows somebody who has never been on a spot where it is. Once. */
  private showWay(dt: number, onFoot: boolean): void {
    const { ctx, near } = this;
    const lost =
      !this.knowsWay && onFoot && near !== null && !this.at && !this.playing &&
      (ctx.player.activeCourt !== null || ctx.tennis.activeCourt !== null || Math.hypot(near.x - ctx.player.x, near.z - ctx.player.z) < SHOW_WAY);
    if (this.hint && this.hint.sport !== near?.sport) this.hint.card.el.remove();
    if (!lost) {
      if (this.hint) this.marks.point(null);
      this.hint?.card.el.remove();
      this.hint = null;
      return;
    }
    if (this.hint?.sport !== near.sport) {
      const card = hintCard(near.sport, `Step on the light to play. Beat the bot and win ${dollars(MONEY.bot[near.sport])}.`);
      this.hint = { card, sport: near.sport, shown: this.hint?.shown ?? 0 };
      ctx.hud.add('cards', 39, card.el);
    }
    const { player, camera } = ctx;
    camera.getWorldDirection(scratch);
    const looking = Math.atan2(scratch.x, -scratch.z);
    this.hint.card.turn(Math.atan2(near.x - player.x, -(near.z - player.z)) - looking);
    this.marks.point(player, near);
    this.hint.shown += dt;
    if (this.hint.shown > 40) this.rememberWay();
  }

  private rememberWay(): void {
    if (this.knowsWay) return;
    this.knowsWay = true;
    saveChoice(SHOWN_KEY, '1');
  }
}

/** Every court has its own regular, who never looks like the player. */
function botLook({ index, sport }: ParkCourt, mine: LookChoice): LookChoice {
  const others = CHARACTERS.filter((c) => c.person !== mine.person);
  const { person, shirts } = others[(index * 5 + (sport === 'tennis' ? 3 : 0)) % others.length];
  return shirts.length ? { person, shirt: shirts[index % shirts.length] } : { person };
}

/** Challenges at the basketball and tennis courts: call next, bet, winner stays on. */
export function mountPark(ctx: GameContext): ParkFeature {
  return new Park(ctx);
}
