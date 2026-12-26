import { MONEY } from '../data/money';
import { afterGame, climbOf } from '../data/parkRanks';
import { PARK_RULES, winnerWith } from '../data/parkRules';
import type { CourtKey, GameNews } from '../net/matches';
import type { LookChoice } from '../net/protocol';
import { askHowItEnded } from '../net/visit';
import type { CameraTargetOverride } from './cameraRig';
import type { Feature, GameContext } from './context';
import { besideCourt, isInTheWay } from './courtCar';
import type { CastInfo } from './courtCast';
import { CourtShows } from './courtShows';
import { Crew, setupOf, type CrewGame, type Invite } from './crew';
import { dollars, h } from './dom';
import { setText } from './frameSavers';
import { isShortcut, isTyping } from './inputManager';
import { CHARACTERS } from './looks';
import { linkMatch } from './matchLink';
import { mountParkApp, type Story } from './parkApp';
import { NameTags } from './nameTags';
import { ParkCamera } from './parkCamera';
import { CARD_KEY, ParkCards, type CardAction, type CardView } from './parkCards';
import { ParkHint } from './parkHint';
import { ParkLocal } from './parkLocal';
import { ParkMarks } from './parkMarks';
import { ParkNews } from './parkNews';
import { ParkSeat, isGone, type GameEnd } from './parkSeat';
import { isAtCourt, isOnSpot, parkCourts, type ParkCourt } from './parkSpots';
import { PATIENCE, ParkWords, howItEnded, prizeOf, type Challenger, type Ended, type Playing } from './parkWords';
import { kingName } from '../data/kings';
import { readChoice, saveChoice } from './savedChoice';
import type { MadeUp, MatchCallbacks, MatchSetup } from './sportMatch';
export type { StoryRow } from './parkApp';

/** Seconds on the spot before it counts, so that nobody calls next by walking over it. */
const STEP_ON = 0.35;
/** Seconds away from the court that take a player out of the line. */
const OUT_OF_LINE = 4;
/** The engines show the last point for about 3 seconds. The result does not wait longer than this for them (s). */
const LAST_POINT = 6;
/** Walking on for this long puts a result away (s). */
const WALKS_ON = 0.8;
/** Spots further away than this do not matter (m). */
const AROUND = 60;
/** Asks whether the player wants out of the game, on devices with a keyboard. */
const EXIT_KEY = 'KeyX';
/** A result does not let anybody get into the car this soon: they were still pressing the button to jump (s). */
const LETS_GO = 1;
/** A challenger waits this far from the middle of the court, towards its spot and along it (m), with whoever is with them on both sides. The player's own people stand next to those. */
const WAITS = { across: 4.4, along: 1.5, partners: [2.4, 0.6], mates: [-0.7, -1.6] };
/** While others play there, they stand next to the spot instead: this far outside the line, that far from the spot along it, and from one another (m). */
const ASIDE = { out: 1.4, along: 2.4, apart: 0.95 };
/** Over the heads in a game with teammates. */
const NAMES = { ours: '#7cc4ff', theirs: '#ff9c8f' };
/** And is an orange dot on the map. */
const DOT = '#ffa245';

export interface ParkFeature extends Feature {
  /** Where the camera should be while a card is up, or null to follow the player as usual. */
  view(): CameraTargetOverride | null;
  /** Has somebody wait at a court to play this player, in place of the court's bot. Null sends them home. */
  challenge(who: Challenger | null): void;
  /** Where a challenger waits at a court. */
  waitsAt(court: CourtKey): { x: number; z: number };
  /** What the player is doing with the challenger: 'away' from the spot, 'facing' them on it, 'next' there while others play, in a 'game', or looking at a 'result'. */
  readonly stage: 'away' | 'facing' | 'next' | 'game' | 'result';
  /** Something else explains things right now, so nothing is said about the spots. */
  quiet: boolean;
  /** What the Park app says about the story. */
  tellStory(story: Story): void;
  /** The player wants to get into the car. In the middle of a game this asks them whether they want to forfeit, and says true. */
  holdsBack(): boolean;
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
  private readonly words: ParkWords;
  private readonly news: ParkNews;
  private readonly hint: ParkHint;
  private readonly camera: ParkCamera;
  private readonly cards = new ParkCards((action) => this.act(action));
  private readonly app: ReturnType<typeof mountParkApp>;
  /** The way out of a game, on screen for as long as it lasts. */
  private readonly exitWord = h('span', {});
  private readonly exit = h('button', { class: 'hud-pill park-exit hidden', on: { click: () => this.askToLeave() } }, this.exitWord);
  /** The court whose spot the player has stepped on, until they leave it. */
  private at: ParkCourt | null = null;
  /** The spot closest to them, if any is close at all. */
  private near: ParkCourt | null = null;
  private playing: Playing | null = null;
  private ended: Ended | null = null;
  /** They chose to leave while still standing on the spot. */
  private declined = false;
  /** Seconds on the spot, away from the court, and walking since the result came up. */
  private onSpot = 0;
  private outside = 0;
  private walking = 0;
  private sinceEnd = 0;
  /** They have let go of the controls since the game ended. */
  private handsOff = false;
  private sinceLook = 9;
  private sinceDraw = 9;
  private games = 0;
  private pot: HTMLElement | null = null;
  private challenger: Challenger | null = null;
  /** The challenger on the court, and whoever is with them. */
  private locals: ParkLocal[] = [];
  /** Where each of them waits, along the court (m). */
  private places: number[] = [];
  /** The court is somebody else's right now, so they wait at the side. */
  private taken = false;
  /** The player is on the spot of that court, and next. */
  private waits = false;
  /** Friends in the same team, and what everybody sees of games against people made up. */
  private readonly shows: CourtShows;
  private readonly crew: Crew;
  /** Seconds until friends hear that the player has walked away from the final. */
  private offering = 0;
  /** An invitation is on the card. */
  private invite: Invite | null = null;
  /** Everybody made up in the final of a friend, while the player waits there for it to start. */
  private hosts: { key: string; locals: ParkLocal[] } = { key: '', locals: [] };
  /** The score of a friend's game, while the player stands next to it. */
  private readonly watch = h('div', { class: 'hud-pill park-watch tabular hidden' });
  /** The player wants to play somebody else there, until they step off the spot. */
  private passed = false;
  /** The player is at this court for the challenger, and not for the others in line. */
  private own = false;
  /** The player is on the spot of the court where the challenger waits. */
  private faced = false;
  private story: Story | null = null;
  /** Who is who, in a game with teammates. */
  private names: NameTags | null = null;
  public quiet = false;

  constructor(private readonly ctx: GameContext) {
    const { world, profile, room, hud, scene, input } = ctx;
    this.courts = parkCourts(world.basketballCourts, world.tennisCourts);
    this.byKey = new Map(this.courts.map((c) => [c.key, c]));
    this.marks = new ParkMarks(scene, this.courts, (x, z) => world.getWalkSurfaceY(x, z));
    this.seat = new ParkSeat({
      room,
      wallet: profile,
      clock: () => performance.now() / 1000,
      notes: { read: () => readChoice('revere_park'), write: (text) => saveChoice('revere_park', text) },
      ask: (code, match) => askHowItEnded(profile, code, match),
      canPlay: () => hud.visible && !input.held,
      ended: (end) => this.gameEnded(end),
    });
    this.words = new ParkWords(ctx, this.seat);
    this.news = new ParkNews(ctx, this.seat, this.words, this.byKey, (court) => this.goTo(court));
    this.hint = new ParkHint(ctx, this.marks);
    this.camera = new ParkCamera(ctx);
    this.shows = new CourtShows(ctx);
    this.crew = new Crew(ctx, this.shows, {
      starts: (game) => this.playAlong(game),
      stops: (text) => {
        ctx.toast(text, 3.5);
        this.sinceDraw = 9;
        if (!this.playing?.crew) return;
        this.finish();
        this.leave();
      },
    });
    room.onChange((change) => change.type !== 'card' && (this.sinceDraw = 9));
    profile.on(({ money }) => money?.why === 'bet' && money.amount > 0 && ctx.audio.playCash());
    ctx.onJump(() => !this.playing && this.leave());
    document.addEventListener('visibilitychange', () => document.hidden || this.seat.wake());
    window.addEventListener('keydown', (e) => {
      if (e.repeat || isShortcut(e) || isTyping(e) || input.held) return;
      if (e.code === CARD_KEY) this.cards.press();
      else if (e.code === EXIT_KEY) this.askToLeave();
    });
    hud.add('cards', 40, this.cards.el);
    if (!ctx.touch) this.exit.append(h('kbd', {}, EXIT_KEY.slice(3)));
    hud.add('side', 30, this.exit);
    hud.add('side', 31, this.watch);
    this.app = mountParkApp(ctx, {
      courts: this.courts,
      whoIsAt: (court) => this.words.whoIsAt(court, this.playing),
      goTo: (court) => this.goTo(court),
      story: () => this.story,
      game: () => this.gameInWords(),
      giveUp: () => {
        ctx.phone.close();
        if (this.playing) this.giveUp(this.playing);
      },
      waiting: () => this.seat.pending.filter((s) => s.stake).map(({ stake, opponent }) => ({ stake, name: opponent.name })),
    });
  }

  public update(dt: number): void {
    const { ctx, seat, near } = this;
    const { x, z, on } = ctx.focus();
    const onFoot = on === 'foot';
    this.sinceLook += dt;
    this.sinceDraw += dt;
    if (this.sinceLook > 0.25) {
      this.sinceLook = 0;
      this.near = this.closest(x, z);
      this.marks.around(x, z, (court) => this.words.sign(court, this.playing, this.challenger?.court === court.key ? this.challenger : null));
    }
    seat.update();
    const { game } = seat;
    if (game && this.playing?.id !== game.id) this.meet(game);
    this.onSpot = onFoot && !this.playing && near && isOnSpot(near, x, z) ? this.onSpot + dt : 0;
    this.watchChallenger(dt, onFoot, x, z);
    if (this.playing) {
      if (this.playing.opponent.id === null) this.getInLine(this.playing.court);
      this.watchGame(this.playing, dt, onFoot && isAtCourt(this.playing.court, x, z));
    } else if (this.faced) this.getInLine(this.at!);
    else this.watchSpot(dt, onFoot && this.at !== null && isAtCourt(this.at, x, z));
    if (this.ended) this.watchResult(dt);
    const { challenger } = this;
    const theirs = challenger && (!challenger.patient || challenger.court === near?.key);
    this.hint.update(dt, onFoot && !this.at && !this.playing && !theirs && !this.quiet && !this.crew.isIn && near && !this.seat.taken(near.key) ? near : null);
    // Also while the two of them wait for the first ball
    const stands = (this.onSpot > 0 && !this.faced) || this.playing?.leg === -1;
    this.watchCrew(dt);
    this.camera.update(dt, this.ended ? 'result' : this.faced ? 'face' : stands ? 'spot' : null, this.at, this.locals[0] ?? null);
    this.news.update(dt);
    this.showNames(dt);
    if (this.sinceDraw > 0.2) this.draw();
    this.marks.update(dt, ctx.camera, this.at?.key ?? null);
  }

  public view(): CameraTargetOverride | null {
    return this.camera.view();
  }

  public get stage(): ParkFeature['stage'] {
    return this.playing ? 'game' : this.ended ? 'result' : this.faced ? 'facing' : this.waits || this.crew.isIn ? 'next' : 'away';
  }

  public tellStory(story: Story): void {
    this.story = story;
  }

  public waitsAt(key: CourtKey, along: number = WAITS.along): { x: number; z: number } {
    const { x, z, mid } = this.byKey.get(key)!;
    const [dx, dz] = [x - mid.x, z - mid.z];
    const far = Math.hypot(dx, dz);
    return { x: mid.x + (dx / far) * WAITS.across + mid.cos * along, z: mid.z + (dz / far) * WAITS.across + mid.sin * along };
  }

  public challenge(who: Challenger | null): void {
    if (this.playing?.challenger) this.finish();
    if (this.at?.key === (who ?? this.challenger)?.court && !this.playing) this.leave();
    for (const local of this.locals) local.dispose();
    this.locals = [];
    this.places = [];
    this.challenger = who;
    this.passed = this.taken = this.waits = false;
    const at = who && this.waitsAt(who.court);
    const put = (person: MadeUp, along: number, loud: boolean) => {
      const { x, z } = this.waitsAt(who!.court, along);
      this.locals.push(new ParkLocal(this.ctx, person, x, z, loud, Boolean(who!.team)));
      this.places.push(along);
    };
    if (who) put(who.who, WAITS.along, true);
    if (who?.team) {
      who.team.partners.forEach((partner, i) => put(partner, WAITS.partners[i], false));
      who.team.mates.forEach((mate, i) => put(mate, WAITS.mates[i], false));
    }
    this.ctx.dots.set('challenger', at && { ...at, color: DOT, label: who!.name, rim: true });
    this.sinceDraw = 9;
  }

  /** Next to the spot, outside the lines. */
  private asideAt(key: CourtKey, i: number): { x: number; z: number } {
    const { x, z, mid } = this.byKey.get(key)!;
    const [dx, dz] = [x - mid.x, z - mid.z];
    const [along, across] = [dx * mid.cos + dz * mid.sin, dz * mid.cos - dx * mid.sin];
    // Toward the middle of the court, where there is ground on any of them
    const to = along + (along > 0 ? -1 : 1) * (ASIDE.along + i * ASIDE.apart);
    const out = Math.sign(across) * (mid.halfWidth + ASIDE.out);
    return { x: mid.x + to * mid.cos - out * mid.sin, z: mid.z + to * mid.sin + out * mid.cos };
  }

  private showNames(dt: number): void {
    const { ctx, crew } = this;
    const others = this.playing?.challenger?.team ? ctx.player.others().map((other) => ({ ...other, id: other.name })) : [];
    others.push(...this.shows.names(crew.along));
    if (others.length) this.names ??= new NameTags(ctx.camera, ctx.renderer);
    for (const { id, name, ours, x, y, z } of others) this.names!.place(id, name, ours ? NAMES.ours : NAMES.theirs, x, y, z, false, false, 1);
    this.names?.update(dt);
  }

  // Friends in the same team

  /** Asks friends to play along while the player stands before the final, and shows the others what is going on. */
  private watchCrew(dt: number): void {
    const { crew, challenger, playing, ended } = this;
    const again = ended?.challenger === challenger && ended?.won === false;
    if (challenger?.team && challenger.king !== undefined && this.hasCompany && (this.faced || again)) {
      this.offering = PATIENCE.offer;
      crew.offer(challenger.king, challenger.pays === 0, challenger.court, challenger.who, challenger.team);
    } else if (!playing && ((this.offering -= dt) < 0 || ended?.won)) crew.withdraw(ended?.won === true);
    crew.update(dt);
    const { along } = crew;
    const shown = this.playing;
    const own = shown && shown.opponent.id === null && shown.court.sport === 'basketball' && !along ? shown : null;
    this.shows.update(dt, own && { match: own.id, court: own.court.index, score: own.score, cast: own.crew ? crew.cast : own.cast, together: own.crew !== null }, along);
    this.standWith(dt, crew.isIn && !this.playing ? crew.invite : null);
    const watching = this.playing || this.waits ? null : this.shows.watching(along);
    this.watch.classList.toggle('hidden', !watching);
    if (watching) setText(this.watch, `${watching.who} ${watching.score[0]} – ${watching.score[1]} ${watching.against}`);
  }

  /** Everybody made up in a friend's final, on the court until it starts. */
  private standWith(dt: number, invite: Invite | null): void {
    const { ctx, hosts } = this;
    const key = invite ? `${invite.game} ${invite.in.length}` : '';
    if (key !== hosts.key) {
      for (const local of hosts.locals) local.dispose();
      hosts.key = key;
      hosts.locals = [];
      if (invite) {
        const half = invite.people.length / 2;
        const places = [0, ...WAITS.mates, WAITS.along, ...WAITS.partners];
        invite.people.forEach((person, seat) => {
          if (!person || (seat < half && seat <= invite.in.length)) return;
          const { x, z } = this.waitsAt(invite.court, places[seat]);
          hosts.locals.push(new ParkLocal(ctx, person, x, z, false, true));
        });
      }
    }
    for (const local of hosts.locals) local.update(dt, true, false);
  }

  /** The player says yes to a friend, and is taken there. */
  private accept(invite: Invite): void {
    const stay = this.ctx.whyStay();
    if (stay) return this.ctx.toast(stay, 2.6);
    this.crew.join(invite);
    this.goToCourt(invite.court, WAITS.mates[Math.min(invite.in.length, 1)]);
  }

  /** On foot and onto a court, from wherever they are. */
  private goToCourt(key: CourtKey, along: number): void {
    const { ctx } = this;
    const { stop, mid } = this.byKey.get(key)!;
    const { x, z, on } = ctx.focus();
    if (on !== 'foot' || Math.hypot(mid.x - x, mid.z - z) > AROUND) {
      ctx.jumpTo({ ...stop, heading: Math.atan2(mid.x - stop.x, -(mid.z - stop.z)) });
      ctx.setOnFoot(true);
    }
    const to = this.waitsAt(key, along);
    ctx.player.placeAt(to.x, ctx.world.getWalkSurfaceY(to.x, to.z), to.z, Math.atan2(mid.x - to.x, -(mid.z - to.z)));
  }

  /** A friend has started their final, with this player in it. */
  private playAlong(game: CrewGame): void {
    const court = this.byKey.get(game.court);
    if (!court || this.playing || this.ctx.whyStay()) return this.crew.over(true);
    const { king, fun, people } = game;
    this.goToCourt(game.court, WAITS.mates[Math.min(game.seat, WAITS.mates.length) - 1]);
    const [who, ...partners] = people.slice(people.length / 2);
    const challenger: Challenger = {
      ...{ court: game.court, place: king.stop.name, name: kingName(king), many: true, who, target: king.target, patient: true, says: king.lost },
      team: { mates: people.slice(0, people.length / 2).filter((_, seat) => seat !== game.seat), partners },
      pays: fun ? 0 : king.pays,
      ...{ played: () => {}, settled: () => {}, skip: () => {} },
    };
    const playing = this.begin({ id: game.match, court, opponent: { id: null, name: challenger.name }, stake: 0, warmUp: false, challenger, crew: game, cast: [] });
    playing.leg = 0;
    this.ctx.sports.basketball.startMatch(setupOf(game, court.index), null, this.listen(playing, 0));
  }

  /** They wait on the court, and speak up as soon as the player has stepped on its spot. */
  private watchChallenger(dt: number, onFoot: boolean, x: number, z: number): void {
    const { challenger, locals, places, playing, ended, marks, ctx, near, crew } = this;
    const court = challenger && this.byKey.get(challenger.court)!;
    // Others may be playing there. Then they wait at the side
    const taken = Boolean(court && challenger.patient && this.seat.taken(court.key));
    if (taken !== this.taken) {
      this.taken = taken;
      this.sinceDraw = 9;
      locals.forEach((local, i) => {
        const { x, z } = taken ? this.asideAt(court!.key, i) : this.waitsAt(court!.key, places[i]);
        local.goTo(x, z);
      });
    }
    if (this.onSpot === 0) this.passed = false;
    // In the final of a friend the same people are somewhere else
    const away = crew.isIn && challenger?.court === crew.invite?.court;
    for (const local of locals) local.update(dt, !away && playing?.court !== court, this.faced);
    const before = this.faced;
    const stands = Boolean(court && near === court && !ended && !this.passed && !crew.isIn && this.onSpot > STEP_ON && !(challenger.patient && ctx.whyStay()));
    this.faced = stands && !taken;
    this.waits = stands && taken;
    if (this.faced !== before) {
      if (this.faced) this.stepOn(court!);
      else if (!playing && !ended && !this.passed && !this.waits) this.leave();
    }
    if (this.waits && this.at !== court) this.stepOn(court!);
    if (stands) this.own = true;
    const [local] = locals;
    if (!court || !local) return;
    const comes = onFoot && !this.at && !playing && !crew.isIn && Math.hypot(court.x - x, court.z - z) < AROUND;
    marks.point(comes ? ctx.player : null, court);
    const { forward, backward, left, right } = ctx.input.drive;
    // Face to face, once they stand still
    if (this.faced && !(forward || backward || left || right)) this.camera.lookAt(dt, local);
  }

  public holdsBack(): boolean {
    if (this.ended && this.sinceEnd < LETS_GO) return true;
    return this.askToLeave();
  }

  /** Asks whether they want to forfeit. Warming up costs nothing, so that just stops. Says whether there is something to decide. */
  private askToLeave(): boolean {
    const { playing } = this;
    this.exit.blur();
    if (playing?.warmUp) this.finish();
    if (!playing || playing.warmUp || playing.over !== null || playing.leg < 0) return false;
    playing.asks = true;
    this.sinceDraw = 9;
    return true;
  }

  // Stepping on the spot, and leaving again

  private closest(x: number, z: number): ParkCourt | null {
    let best: ParkCourt | null = null;
    let far = AROUND;
    for (const court of this.courts) {
      const d = Math.hypot(court.x - x, court.z - z);
      if (d < far) [best, far] = [court, d];
    }
    return best;
  }

  private watchSpot(dt: number, there: boolean): void {
    const { at, near, seat, ctx } = this;
    if (this.onSpot === 0) this.declined = false;
    else if (near && near !== at && !this.declined && this.onSpot > STEP_ON) return this.stepOn(near);
    if (!at) return;
    this.outside = there ? 0 : this.outside + dt;
    if (this.outside > OUT_OF_LINE) {
      if (seat.court) ctx.toast(`You left the line at ${at.place}`, 2.6);
      return this.leave();
    }
    this.getInLine(at);
  }

  /** The line is for when somebody else is in the room. Those who play with a friend are there with the friend. */
  private getInLine(court: ParkCourt): void {
    const { seat, ctx, playing, crew } = this;
    const own = playing ? playing.challenger !== null : this.own;
    if (this.hasCompany && !crew.along && (playing || !ctx.whyStay())) seat.come(court.key, own);
    else if (ctx.room.state !== 'lost') seat.go();
  }

  private stepOn(court: ParkCourt): void {
    this.at = court;
    this.ended = null;
    this.outside = 0;
    this.hint.learned();
    this.news.clear();
    this.ctx.audio.playPing();
    this.sinceDraw = 9;
  }

  private leave(): void {
    if (!this.at) return;
    const beaten = this.ended?.won ? this.ended.challenger : null;
    this.at = null;
    this.ended = null;
    this.declined = true;
    this.own = false;
    this.outside = 0;
    this.seat.go();
    this.sinceDraw = 9;
    beaten?.settled();
  }

  private get hasCompany(): boolean {
    const { room } = this.ctx;
    return room.state === 'online' && room.others.size > 0;
  }

  // Playing

  private playBot(court: ParkCourt, warmUp: boolean): void {
    // Somebody else was faster
    if (this.seat.taken(court.key)) return;
    this.start(court, warmUp, null, { name: 'Bot', look: regularAt(court, this.ctx.profile.me.look) });
  }

  private playChallenger(who: Challenger): void {
    // Friends who are in take the places of teammates
    this.start(this.byKey.get(who.court)!, false, who, who.who, who.team, who.team && !this.crew.along ? this.crew.start() : null);
  }

  /** A game against somebody made up. */
  private start(court: ParkCourt, warmUp: boolean, challenger: Challenger | null, who: MadeUp, team?: MatchSetup['team'], crew: CrewGame | null = null): void {
    const { sport, index } = court;
    const { profile } = this.ctx;
    const everybody: (MadeUp & { id?: string })[] = [{ name: profile.me.name, look: profile.me.look, id: profile.me.id }, ...(team?.mates ?? []), who, ...(team?.partners ?? [])];
    const cast: CastInfo[] = everybody.map(({ name, look, height, id }, seat) => ({ seat, name, look, height, id }));
    const id = crew?.match ?? `bot-${++this.games}-${Math.floor(Math.random() * 1e6)}`;
    const playing = this.begin({ id, court, opponent: { id: null, name: challenger?.name ?? who.name }, stake: 0, warmUp, challenger, crew, cast });
    playing.leg = 0;
    this.tellBotScore(playing);
    const target = challenger?.target ?? PARK_RULES[sport].target;
    const setup: MatchSetup = crew ? setupOf(crew, index, target) : { id, sport, court: index, side: 0, target, opponent: { ...who, id: null }, team };
    this.ctx.sports[sport].startMatch(setup, null, this.listen(playing, 0));
  }

  /** The stakes are being put up, so a game against somebody is about to start. Or to go on, after the page was loaded again. */
  private meet({ id, players, stake }: GameNews): void {
    const court = this.byKey.get(this.seat.gameCourt ?? '');
    if (!court) return;
    const other = players[players[0] === this.ctx.room.me ? 1 : 0];
    this.begin({ id, court, opponent: { id: other, name: this.words.nameOf(other) }, stake, warmUp: false, challenger: null, crew: null, cast: [] });
    this.seat.come(court.key);
  }

  private begin(what: Pick<Playing, 'id' | 'court' | 'opponent' | 'stake' | 'warmUp' | 'challenger' | 'crew' | 'cast'>): Playing {
    this.finish();
    const { rank } = climbOf(this.ctx.profile.me);
    const playing: Playing = { ...what, rank, leg: -1, score: [0, 0], away: 0, lost: 0, alone: 0, over: null, end: null, shown: false, asks: false, finishing: false };
    this.playing = playing;
    this.at = what.court;
    this.ended = null;
    this.outside = 0;
    this.news.clear();
    this.ctx.blockJump('Finish your game first');
    this.clearCar(what.court);
    this.showPot(playing);
    this.sinceDraw = 9;
    return playing;
  }

  /** A car that the player left on the court would stand in the middle of the game. */
  private clearCar(court: ParkCourt): void {
    const { car, world } = this.ctx;
    if (!isInTheWay(court, car.x, car.z)) return;
    const { x, z, heading } = besideCourt(court, this.courts, car, world.collider);
    car.teleport(x, z, heading);
    this.ctx.toast('Your car is next to the court', 2.6);
  }

  /** Off they go, or on from the score so far if somebody had to load the page again. */
  private startLeg(playing: Playing, { players, leg, score, at }: GameNews): void {
    const { ctx } = this;
    const { id, court, opponent } = playing;
    const { sport, index } = court;
    const them = opponent.id!;
    const side = players[0] === ctx.room.me ? 0 : 1;
    Object.assign(playing, { leg, score: side === 0 ? score : [score[1], score[0]], away: 0, alone: 0, over: null, asks: false });
    if (!ctx.player.active) {
      ctx.setOnFoot(true);
      ctx.toast(`Back to your game against ${opponent.name}`, 2.6);
    }
    const look = ctx.room.others.get(them)?.card.look ?? CHARACTERS[0];
    const match = `${id}/${leg}`;
    ctx.sports[sport].startMatch(
      { id: match, sport, court: index, side, target: PARK_RULES[sport].target, score, opponent: { ...opponent, look } },
      linkMatch(ctx, match, them),
      this.listen(playing, leg)
    );
  }

  /** What the engine says about one leg of the game. After that, it has nothing to say any more. */
  private listen(playing: Playing, leg: number): MatchCallbacks {
    const isOn = () => this.playing === playing && playing.leg === leg;
    return {
      score: (mine, theirs) => {
        if (!isOn()) return;
        playing.score = [mine, theirs];
        if (playing.opponent.id === null) this.tellBotScore(playing);
        else this.seat.score(playing.id, leg, mine, theirs);
        const winner = winnerWith(playing.court.sport, playing.score, playing.challenger?.target);
        if (winner !== null && playing.over === null) this.lastPoint(playing, winner === 0);
      },
      over: (won) => {
        if (!isOn()) return;
        if (playing.over === null) this.lastPoint(playing, won);
        playing.shown = true;
      },
    };
  }

  /** It is decided. The engine still shows the last point, and the result comes up after that. */
  private lastPoint(playing: Playing, won: boolean): void {
    const { court, opponent, warmUp } = playing;
    playing.over = 0;
    playing.asks = false;
    // The basketball engine has its own fanfare
    if (won && court.sport === 'tennis' && !warmUp) this.ctx.audio.playWin();
    if (opponent.id !== null) this.seat.over(playing.id, playing.leg, won, ...playing.score);
    else if (!warmUp) this.endWithBot(playing, won);
  }

  private watchGame(playing: Playing, dt: number, there: boolean): void {
    const { ctx, seat } = this;
    if (playing.opponent.id !== null && !playing.end) {
      if (!seat.plays(playing.id)) return this.cutOff(playing);
      const other = ctx.room.others.get(playing.opponent.id);
      playing.lost = ctx.room.state === 'lost' ? playing.lost + dt : 0;
      playing.alone = other && !isGone(other) ? 0 : playing.alone + dt;
      if (playing.lost > PATIENCE.gone) {
        seat.putAway(playing.id);
        return this.cutOff(playing);
      }
      const { game } = seat;
      if (game && game.leg !== playing.leg && !game.pause && game.at !== null && ctx.clock() >= game.at) this.startLeg(playing, game);
      if (playing.leg < 0) return;
    } else if (playing.warmUp && seat.card) {
      // Somebody came to play
      ctx.audio.playPing();
      return this.finish();
    }
    if (playing.over !== null) {
      playing.over += dt;
      if (!playing.shown && playing.over < LAST_POINT) return;
      if (playing.end) this.showResult(playing, playing.end);
      else if (playing.warmUp) this.finish();
      return;
    }
    playing.away = there ? 0 : playing.away + dt;
    if (playing.away > PATIENCE.walkedAway) this.giveUp(playing);
  }

  /** Walked away, or chose to forfeit. */
  private giveUp(playing: Playing): void {
    if (playing.warmUp) return this.finish();
    if (playing.challenger) {
      if (playing.crew?.seat) this.ctx.toast('You left the game', 2.6);
      // They go on waiting there
      this.finish();
      return this.leave();
    }
    playing.over = 0;
    playing.shown = true;
    playing.asks = false;
    this.ctx.sports[playing.court.sport].endMatch();
    // How a game between two players ends is up to the referee
    if (playing.opponent.id !== null) this.seat.quit(playing.id);
    else this.endWithBot(playing, false);
  }

  private endWithBot(playing: Playing, won: boolean): void {
    const { profile, audio } = this.ctx;
    const { court: { sport }, challenger } = playing;
    const which = sport === 'tennis' ? 'tennis' : 'hoops';
    const pays = won ? (challenger?.pays ?? MONEY.bot[sport]) : 0;
    // Learning how to play does not go on anybody's record
    if (won || !challenger) profile.change({ [which]: afterGame(profile.me[which], won, false) });
    if (pays) {
      profile.earn(pays, challenger && !challenger.patient ? 'tutorial' : 'bot');
      audio.playCash();
    }
    challenger?.played(won);
    playing.end = this.sumUp(playing, won, pays ? `+${dollars(pays)}` : '', playing.shown ? 'You left the game.' : '');
  }

  /** The referee has said how a game between two players ended. */
  private gameEnded(end: GameEnd): void {
    const { playing, ctx } = this;
    if (playing?.id !== end.match) return this.news.tellLate(end);
    const { won, why, stake, score, opponent } = end;
    if (why === 'off') {
      ctx.toast(`The game against ${opponent.name} is off${stake ? `. You keep your ${dollars(stake)}` : ''}`, 3);
      return this.finish();
    }
    if (score) playing.score = score;
    const money = !stake ? '' : won === null ? `Your ${dollars(stake)} is back` : won ? `You take ${dollars(2 * stake)}` : `−${dollars(stake)}`;
    playing.end = this.sumUp(playing, won, money, howItEnded(why, won, stake, opponent.name));
    if (playing.over !== null) return;
    // Cut short: the other one is gone
    playing.over = 0;
    playing.shown = true;
    if (won) ctx.audio.playWin();
  }

  private sumUp({ id, court, opponent, score, rank, challenger, crew }: Playing, won: boolean | null, money: string, note: string): Ended {
    const { me } = this.ctx.profile;
    const climb = climbOf(me);
    const title = won === null ? 'No winner' : won ? 'You win' : `${opponent.id === null && !challenger ? 'The bot' : opponent.name} ${challenger?.many ? 'win' : 'wins'}`;
    const { streak } = court.sport === 'tennis' ? me.tennis : me.hoops;
    return { id, sport: court.sport, opponent: opponent.id, won, title, score, money, streak, climb, promoted: climb.rank > rank, note, challenger, crew };
  }

  private showResult({ id }: Playing, end: Ended): void {
    this.finish();
    this.ended = end;
    this.handsOff = false;
    this.walking = this.sinceEnd = 0;
    if (end.promoted) this.ctx.audio.playCheckpoint();
  }

  /** A result goes away when the player walks on. */
  private watchResult(dt: number): void {
    this.sinceEnd += dt;
    const { forward, backward, left, right } = this.ctx.input.drive;
    const moves = forward || backward || left || right;
    this.handsOff ||= !moves;
    this.walking = moves && this.handsOff ? this.walking + dt : 0;
    if (this.walking >= WALKS_ON) this.putAway();
  }

  private putAway(): void {
    // A challenger has either been beaten, or waits for the player to step on the spot again
    if (this.ended?.challenger) return this.leave();
    this.ended = null;
    this.sinceDraw = 9;
  }

  /** The game is over, one way or another, and the player walks around again. */
  private finish(): void {
    const { playing } = this;
    if (!playing) return;
    this.playing = null;
    this.outside = 0;
    this.ctx.sports[playing.court.sport].endMatch();
    if (playing.crew) this.crew.over(playing.over === null);
    if (playing.opponent.id === null) this.seat.playsBot(null);
    this.ctx.blockJump(null);
    this.pot?.remove();
    this.sinceDraw = 9;
  }

  /** The player has left the room, or there has been no connection for too long. */
  private cutOff(playing: Playing): void {
    const slip = this.seat.pending.find((s) => s.match === playing.id);
    this.finish();
    this.leave();
    const { stake, opponent, court } = playing;
    const text = slip?.left
      ? `You left the game, so ${opponent.name} wins${stake ? ` the ${dollars(2 * stake)}` : ''}.`
      : `No connection, so the game is over.${stake ? ` Your ${dollars(stake)} waits until the room can say who won.` : ''}`;
    this.news.say(court.sport, text);
  }

  private tellBotScore({ score: [mine, theirs], warmUp, challenger, crew }: Playing): void {
    if (!crew?.seat) this.seat.playsBot({ mine, theirs, warmUp, ...(challenger && { who: challenger.name }) });
  }

  // On screen

  private act(action: CardAction): void {
    const { at, playing, ended, seat, crew, invite } = this;
    this.sinceDraw = 9;
    if (typeof action === 'object') return seat.bet(action.bet);
    const main = action === 'main';
    if (playing?.asks) {
      playing.asks = false;
      if (!main) this.giveUp(playing);
    } else if (playing) {
      // Somebody waits for the end of a game against the bot
      if (main) this.finish();
      else playing.finishing = true;
    } else if (ended?.crew?.seat) {
      // The one whose game it was says whether there is another one
      if (!main && crew.invite && crew.isIn) crew.decline(crew.invite);
      this.leave();
    } else if (ended?.challenger) {
      if (!ended.won && seat.taken(ended.challenger.court)) return this.leave();
      if (!main) this.turnDown(ended.challenger);
      else if (ended.won) this.putAway();
      else this.playChallenger(ended.challenger);
    } else if (at && ended) {
      if (!main) return this.leave();
      const { card, table } = seat;
      // Asking for a rematch, the result stays up until the other one has answered
      if (card && this.words.otherInLine() === ended.opponent) return seat.ready(true);
      this.ended = null;
      if ((table?.line.length ?? 0) < 2) this.playBot(at, false);
    } else if (this.faced) {
      if (main) this.playChallenger(this.challenger!);
      else this.turnDown(this.challenger!);
    } else if (this.waits) {
      if (!main) this.turnDown(this.challenger!);
    } else if (invite) {
      if (main && !crew.isIn) this.accept(invite);
      else if (!main) crew.decline(invite);
    } else if (at && seat.card) seat.ready(!seat.card.ready.includes(this.ctx.room.me));
    else if (at) this.playBot(at, !main);
  }

  /** Somebody patient is still there tomorrow, and the court can be used without them. */
  private turnDown(who: Challenger): void {
    if (!who.patient) return who.skip();
    if (this.ended) return this.leave();
    this.passed = true;
    this.own = false;
  }

  private draw(): void {
    this.sinceDraw = 0;
    const view = this.card();
    this.cards.show(view);
    this.news.look(this.playing !== null, this.at);
    // Standing on the spot, the card says the same as the sign
    for (const court of this.courts) this.marks.setSign(court.key, court !== this.at || this.onSpot === 0);
    this.showExit();
    this.app.refresh();
  }

  /** In the first game, "Skip" is the way out (tutorial.ts). */
  private showExit(): void {
    const { playing } = this;
    const open = playing !== null && (!playing.challenger || playing.challenger.patient === true) && playing.leg >= 0 && playing.over === null && !playing.asks;
    this.exit.classList.toggle('hidden', !open);
    if (open) setText(this.exitWord, playing.warmUp ? 'Stop' : 'Forfeit');
  }

  private card(): CardView | null {
    const { at, playing, ended, words, hasCompany, challenger, crew, ctx } = this;
    this.invite = null;
    if (playing) return words.inGame(playing);
    if (ended) return words.after(ended);
    if (this.faced) return words.challenge(challenger!, at!, crew);
    if (this.waits) return words.nextUp(challenger!, at!);
    const on = this.onSpot > 0;
    // Alone there is nothing to wait for, so the card is only up on the spot itself
    const spot = at && (on || hasCompany) ? words.atSpot(at, on, hasCompany) : null;
    const free = !this.quiet && !ctx.whyStay() && ctx.profile.me.intro === 'done';
    const { invite } = crew;
    if (!invite || !(crew.isIn || (free && !spot))) return spot;
    this.invite = invite;
    return words.invited(invite, crew.isIn);
  }

  /** What there is to win, under the scoreboard of the sport while the game is on. */
  private showPot({ court, opponent, stake, warmUp, challenger }: Playing): void {
    if (warmUp || (opponent.id !== null && !stake) || challenger?.pays === 0) return;
    const { sport } = court;
    this.pot = h('div', { class: 'park-pot tabular' }, opponent.id === null ? `Win ${challenger ? prizeOf(challenger) : dollars(MONEY.bot[sport])}` : `Winner takes ${dollars(2 * stake)}`);
    document.getElementById(sport === 'tennis' ? 'tennis-hud' : 'hoops-hud')?.append(this.pot);
  }

  /** For the app, where a game can be forfeited too. */
  private gameInWords(): { text: string; costs: string } | null {
    const { playing } = this;
    if (!playing || playing.leg < 0 || playing.over !== null) return null;
    const { opponent, score, warmUp } = playing;
    return { text: `You ${score[0]} – ${score[1]} ${opponent.name}`, costs: warmUp ? '' : this.words.costs(playing) };
  }

  private goTo({ place, stop }: ParkCourt): void {
    const { ctx } = this;
    this.news.clear();
    ctx.phone.close();
    if (ctx.gps.goToPlace({ name: place, ...stop }) && ctx.focus().on !== 'car') ctx.toast(`The GPS is set to ${place}. Get in your car.`, 3);
  }
}

/** Every court has its own regular to play against, who never looks like the player. */
function regularAt({ index, sport }: ParkCourt, mine: LookChoice): LookChoice {
  const others = CHARACTERS.filter((c) => c.person !== mine.person);
  const { person, shirts } = others[(index * 5 + (sport === 'tennis' ? 3 : 0)) % others.length];
  return shirts.length ? { person, shirt: shirts[index % shirts.length] } : { person };
}

/** Challenges at the basketball and tennis courts: call next, bet, winner stays on. */
export function mountPark(ctx: GameContext): ParkFeature {
  return new Park(ctx);
}
