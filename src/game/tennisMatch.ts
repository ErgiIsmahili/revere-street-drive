import type { MatchEvent, MatchLink } from './sportMatch';
import { BASELINE, DOUBLES_LINE, Flight, newBall, type Ball, type Touch } from './tennisBall';

/**
 * A game of tennis from the first serve to match point: whose serve it is and from where, which ball is in the air,
 * how a point ended, and what two devices tell each other about it. Knows nothing about drawing or controls, so two
 * copies can play each other in plain Node (scripts/verify-tennis.mjs).
 *
 * Between friends, each device decides about its own player only:
 * - Whoever hits the ball sends it the moment they let go of the button, a little before the strings get there. The
 *   other device works out the same flight from it, bounce for bounce.
 * - Whoever should have hit it back says so when they did not: missed, out or in the net. The other one compares that
 *   with its own copy of the ball and answers 'ok'. Only then does the point count, on both.
 * - If something does not add up, or one of them is silent for 2 seconds, both go back to the last score they agree on
 *   and play the point again.
 */

export type Who = 'me' | 'them';

const COUNTDOWN = 3;
/** Between points, and before a second serve or a serve played again. */
const REST = 1.65;
const SHORT_REST = 1.1;
const CHEER = 2.8;
/** How much faster than life a ball that started late may fly, to make up for some of it. */
const HURRY = 0.08;
const SIGN_OF_LIFE = 0.5;
/** Silent for longer than this, and play waits. */
const QUIET = 2;
/** An answer usually takes less than this, and nobody has to hear that we wait for it. */
const PATIENCE = 0.8;
/** If nothing happens for this long, although both are there, something went wrong: the server has time, a ball has not. */
const STUCK_SERVE = 40;
const STUCK_BALL = 12;

type Score = readonly [number, number];

/** What both devices agree on before a serve. Every serve is a new turn. */
interface Standing {
  turn: number;
  /** Points of side 0 and side 1. */
  score: Score;
  second: boolean;
}

/** How a ball ended: 'missed' is a good ball that nobody got to. */
type How = 'missed' | 'out' | 'net' | 'let';

interface Shot {
  /** 1 is the serve. */
  n: number;
  by: Who;
  flight: Flight;
}

/** A shot whose swing has begun. */
interface Coming {
  shot: Shot;
  /** How long the ball before it will have been flying when it is hit. Null for a serve. */
  at: number | null;
  /** Seconds since the strings met the ball, less than 0 until they do. */
  since: number;
}

/** What the match has to say while it goes on. */
export interface TennisNews {
  /** The countdown is over. */
  play(): void;
  /** Somebody's strings meet the ball. */
  hit(by: Who): void;
  /** The ball touches the ground or the net. `by` hit it. */
  touch(touch: Touch, by: Who): void;
  /** How it ended, in a word or two, and who gets the point. Null when nobody does. */
  call(words: string, point: Who | null): void;
  score(mine: number, theirs: number): void;
  over(won: boolean): void;
}

export interface TennisRules {
  /** Side 0 serves first. */
  side: 0 | 1;
  /** Points to win, by two. Null for knocking about: nobody counts, and I always serve. */
  target: number | null;
  /** Points they start with, if any. */
  score?: Score;
  /** Null when both players are played on this device: me and the bot. */
  link: MatchLink | null;
  /** Seconds on this device's clock, which goes on while the game does not. */
  now(): number;
}

/** In a tiebreak the first server serves once, then each serves twice. */
export const serverAt = (points: number): 0 | 1 => (Math.floor((points + 1) / 2) % 2 === 0 ? 0 : 1);

/** Every other point is served from the left. */
export const courtAt = (points: number): 1 | -1 => (points % 2 === 0 ? 1 : -1);

/** The side that has won, by two points, or null. */
export function winnerOf([a, b]: Score, target: number): 0 | 1 | null {
  if (Math.max(a, b) < target || Math.abs(a - b) < 2) return null;
  return a > b ? 0 : 1;
}

/** Where both stand for a serve, as each sees it. The server is behind the line, the other one stands to cover the box. */
export const standX = (serves: boolean): number => (serves ? -(BASELINE + 0.12) : -(BASELINE - 0.55));
export const standZ = (serves: boolean, court: 1 | -1): number => court * (serves ? 1.35 : 2.2);

const other = (who: Who): Who => (who === 'me' ? 'them' : 'me');
const inRange = (v: unknown, least: number, most: number): v is number => typeof v === 'number' && v >= least && v <= most;

/** What a racket can do to a ball, and then some: x, y, z, then the speeds, then the spin. */
const BALL_LIMITS = [[-17, 0], [0.1, 3.4], [-14, 14], [0.5, 30], [-20, 20], [-18, 18], [-3, 3]] as const;

function readBall(from: unknown): Ball | null {
  if (!Array.isArray(from) || from.length !== BALL_LIMITS.length) return null;
  if (!BALL_LIMITS.every(([least, most], i) => inRange(from[i], least, most))) return null;
  const [x, y, z, vx, vy, vz, spin] = from as number[];
  return { x, y, z, vx, vy, vz, spin };
}

const howItEnded = ({ ending }: Flight): How => (ending === 'in' ? 'missed' : ending);

export class TennisMatch {
  /** 'meeting' until the other device has answered for the first time. */
  public stage: 'meeting' | 'countdown' | 'serve' | 'rally' | 'between' | 'over' = 'countdown';
  /** Seconds left of the countdown, of the break between two points, or of the cheering, which takes `cheer`. */
  public left = COUNTDOWN;
  public readonly cheer = CHEER;
  /** The points as shown. */
  public readonly points = { me: 0, them: 0 };
  public server: Who;
  /** 1 when the serve comes from the right side of the baseline, -1 from the left. */
  public court: 1 | -1 = 1;
  /** This is a second serve. */
  public second = false;
  /** Seconds since the ball went up for a serve, and where the server stands, counted to their right. */
  public toss: number | null = null;
  public tossZ = 0;
  /** The ball in the air, and for how long it has been flying. */
  public shown: Shot | null = null;
  public t = 0;
  /** How far behind life their ball is shown, in seconds. It starts as late as their body is drawn. */
  private late = 0;
  private coming: Coming | null = null;

  /** The turn on screen. */
  private turn = 0;
  private agreed: Standing = { turn: 1, score: [0, 0], second: false };
  /** What I called, until the other one agrees. */
  private mine: Standing | null = null;
  private how: How | null = null;
  private called = false;
  private counted = false;
  private finished = false;

  private readonly stopHearing: () => void = () => {};
  private readonly inbox: { event: MatchEvent; age: number; at: number }[] = [];
  private heardAt = -Infinity;
  private saidAt = -Infinity;
  private movedAt: number;
  /** I asked to play the point again, and wait for the answer. */
  private asked = false;
  /** Since when I have been waiting, at the start or for an answer. */
  private askedAt: number;
  private repeatedAt = 0;
  /** How often both have gone back to play a point again. */
  private round = 0;

  constructor(
    private readonly rules: TennisRules,
    private readonly news: TennisNews
  ) {
    this.movedAt = this.askedAt = rules.now();
    const { score } = rules;
    if (score) {
      this.agreed.score = score;
      Object.assign(this.points, { me: score[rules.side], them: score[1 - rules.side] });
    }
    this.server = this.serverFor(this.agreed.score);
    if (rules.target === null) this.begin(this.agreed);
    if (!rules.link) return;
    this.stage = 'meeting';
    this.stopHearing = rules.link.on((event, age) => {
      this.heardAt = rules.now();
      if (event.type !== 'here') this.inbox.push({ event, age, at: this.heardAt });
    });
    this.say('here');
  }

  public dispose(): void {
    this.stopHearing();
  }

  /** The newest ball there is, even if it has not left the strings yet. */
  private get last(): Shot | null {
    return this.coming?.shot ?? this.shown;
  }

  /** Who has to hit next. */
  public get turnOf(): Who {
    return this.last ? other(this.last.by) : this.server;
  }

  /** Shots since the serve. */
  public get rally(): number {
    return Math.max(0, (this.shown?.n ?? 1) - 1);
  }

  /** Nothing moves until the other one is there, or back. */
  public get waiting(): boolean {
    return (this.stage === 'meeting' || this.asked) && this.rules.now() - this.askedAt > PATIENCE;
  }

  /** Who serves after the break, and from where. */
  public get upNext(): { server: Who; court: 1 | -1 } {
    const { score } = this.mine ?? this.agreed;
    return { server: this.serverFor(score), court: courtAt(score[0] + score[1]) };
  }

  public get won(): boolean {
    return this.points.me > this.points.them;
  }

  /** Whether the ball that is coming to `who` can still be hit when it has been flying for `at` seconds. */
  public canHit(who: Who, at: number): boolean {
    const { shown } = this;
    return shown !== null && shown.by !== who && !this.coming && !this.how && at >= shown.flight.openAt && at < shown.flight.closedAt;
  }

  /** The ball goes up for a serve. `z` is how far to the right of the middle the server stands. */
  public throwUp(who: Who, z: number): void {
    this.toss = 0;
    this.tossZ = z;
    if (who === 'me') this.say('toss', { z });
  }

  /** The strings will meet the tossed ball in `wait` seconds. */
  public serve(who: Who, ball: Ball, wait: number): void {
    this.swing(who, new Flight(ball, this.court), null, wait);
  }

  /** The strings will meet the ball that is coming when it has been flying for `at` seconds. */
  public strike(who: Who, ball: Ball, at: number): void {
    this.swing(who, new Flight(ball), at, at - this.t);
  }

  private swing(by: Who, flight: Flight, at: number | null, wait: number): void {
    const n = (this.last?.n ?? 0) + 1;
    this.coming = { shot: { n, by, flight }, at, since: -wait };
    this.movedAt = this.rules.now();
    if (by !== 'me') return;
    const { x, y, z, vx, vy, vz, spin } = flight.start;
    this.say('hit', { shot: n, at, wait, ball: [x, y, z, vx, vy, vz, spin] });
  }

  public update(dt: number): void {
    if (this.rules.link) this.listen();
    if (this.asked || this.stage === 'meeting') return;
    this.left = Math.max(0, this.left - dt);
    if (this.stage === 'countdown') {
      if (this.left > 0) return;
      this.news.play();
      this.begin(this.agreed);
    }
    this.moveBall(dt);
    this.judge();
    this.settle();
  }

  private moveBall(dt: number): void {
    if (this.toss !== null) this.toss += dt;
    const { shown, coming } = this;
    if (coming) coming.since += dt;
    if (shown) {
      const from = this.t;
      this.t += dt * this.pace(dt);
      this.tellTouches(shown, from, Math.min(this.t, coming?.at ?? Infinity));
    }
    if (!coming) return;
    const past = coming.at !== null ? this.t - coming.at : coming.since - (this.remote(coming.shot) ? this.behind : 0);
    if (past >= 0) this.launch(Math.min(past, dt));
  }

  /** The strings meet the ball: from here on it flies the other way. */
  private launch(t: number): void {
    const { shot, since } = this.coming!;
    this.coming = null;
    this.toss = null;
    this.shown = shot;
    this.t = t;
    this.late = this.remote(shot) ? Math.max(0, since - t) : 0;
    this.stage = 'rally';
    this.movedAt = this.rules.now();
    this.news.hit(shot.by);
    this.tellTouches(shot, 0, t);
  }

  private tellTouches({ flight, by }: Shot, from: number, until: number): void {
    for (const touch of flight.touches) if (touch.at > from && touch.at <= until) this.news.touch(touch, by);
  }

  private remote(shot: Shot): boolean {
    return this.rules.link !== null && shot.by === 'them';
  }

  /** How late the other end of the court is shown. */
  private get behind(): number {
    return this.rules.link?.behind() ?? 0;
  }

  /**
   * How fast to show the ball. Against a friend, their end of the court is seen a moment late, so my ball takes a
   * little longer to get there, and arrives just when they are seen hitting it.
   */
  private pace(dt: number): number {
    const { shown, coming, t, behind } = this;
    if (!this.rules.link || !shown) return 1;
    if (shown.by === 'them') {
      // Not while I swing: then the ball and my strings have to keep the same time
      if (coming || this.late <= behind / 2) return 1;
      this.late -= dt * HURRY;
      return 1 + HURRY;
    }
    if (coming?.at) return Math.min(1.6, Math.max(0.5, (coming.at - t) / Math.max(dt, behind - coming.since)));
    // About when they could be hitting it
    const there = (shown.flight.touches[0]?.at ?? 0) + 0.2;
    return shown.flight.closedAt > 0 && t < there ? there / (there + 1.5 * behind) : 1;
  }

  /** Once nobody can get to the ball any more, the one who should have says how it ended. */
  private judge(): void {
    const { last } = this;
    if (!last || this.how || (this.rules.link && last.by === 'me')) return;
    const { closedAt } = last.flight;
    // A ball that nobody may hit, such as one into the net, is settled before it gets there
    if (closedAt > 0 && (this.shown !== last || this.t < closedAt)) return;
    this.how = howItEnded(last.flight);
    const next = this.after(last, this.how);
    if (!this.rules.link) this.agreed = next;
    else {
      this.say('call', { shot: last.n, how: this.how });
      this.mine = next;
    }
  }

  private after({ by, n }: Shot, how: How): Standing {
    const { score, second, turn } = this.agreed;
    if (how === 'let') return { turn: turn + 1, score, second };
    if (n === 1 && how !== 'missed' && !second) return { turn: turn + 1, score, second: true };
    const [a, b] = score;
    const mine = (how === 'missed') === (by === 'me');
    return { turn: turn + 1, score: mine === (this.rules.side === 0) ? [a + 1, b] : [a, b + 1], second: false };
  }

  /** Calls the ball when it can be seen how it ended, counts the point once both agree, and goes on after a break. */
  private settle(): void {
    const { shown, how, stage } = this;
    if (stage === 'over') {
      if (this.left > 0 || this.finished) return;
      this.finished = true;
      this.news.over(this.won);
      return;
    }
    if (how && !this.called && shown && shown === this.last && this.t >= shown.flight.endsAt) {
      const fault = shown.n === 1 && how !== 'missed' && how !== 'let' && !this.second;
      const point = fault || how === 'let' ? null : how === 'missed' ? shown.by : other(shown.by);
      this.rest(point ? REST : SHORT_REST);
      this.news.call(this.words(shown, how, fault), point);
    }
    if (!this.called || this.agreed.turn === this.turn) return;
    this.count();
    if (this.stage === 'between' && this.left === 0) this.begin(this.agreed);
  }

  private words({ n }: Shot, how: How, fault: boolean): string {
    if (how === 'let') return 'Let';
    if (how === 'missed') return n === 1 ? 'Ace' : 'Winner';
    if (n === 1) return fault ? 'Fault' : 'Double fault';
    return how === 'net' ? 'Net' : 'Out';
  }

  private rest(seconds: number): void {
    this.called = true;
    this.stage = 'between';
    this.left = seconds;
  }

  private count(): void {
    if (this.counted) return;
    this.counted = true;
    const { side, target } = this.rules;
    const { score } = this.agreed;
    const [mine, theirs] = [score[side], score[1 - side]];
    if (target === null) return;
    if (mine !== this.points.me || theirs !== this.points.them) {
      Object.assign(this.points, { me: mine, them: theirs });
      this.news.score(mine, theirs);
    }
    if (winnerOf(score, target) === null) return;
    this.stage = 'over';
    this.left = CHEER;
  }

  private begin(standing: Standing): void {
    this.turn = standing.turn;
    this.second = standing.second;
    this.server = this.serverFor(standing.score);
    this.court = courtAt(standing.score[0] + standing.score[1]);
    this.clear();
    this.stage = 'serve';
    this.movedAt = this.rules.now();
  }

  private clear(): void {
    this.shown = null;
    this.coming = null;
    this.toss = null;
    this.how = null;
    this.called = false;
    this.counted = false;
  }

  private serverFor([a, b]: Score): Who {
    if (this.rules.target === null) return 'me';
    return serverAt(a + b) === this.rules.side ? 'me' : 'them';
  }

  private get isWon(): boolean {
    const { target } = this.rules;
    return target !== null && winnerOf(this.agreed.score, target) !== null;
  }

  private say(type: string, what: Record<string, unknown> = {}): void {
    this.saidAt = this.rules.now();
    this.rules.link?.send({ type, turn: this.agreed.turn, ...what });
  }

  /** Takes in what the other device sent, and notices when it stops. */
  private listen(): void {
    const now = this.rules.now();
    if (this.stage === 'meeting' && this.heardAt > -Infinity) {
      // Answered at once, so that both count down together
      this.say('here');
      this.stage = 'countdown';
      this.left = COUNTDOWN;
      this.movedAt = now;
    }
    if (this.inbox.length) for (const { event, age, at } of this.inbox.splice(0)) this.hear(event, Math.min(QUIET, age + now - at));
    if (now - this.saidAt > SIGN_OF_LIFE) this.say('here');
    if (this.stage === 'meeting' || this.stage === 'over') return;
    const stuck = now - this.movedAt > (this.stage === 'serve' || this.stage === 'countdown' ? STUCK_SERVE : STUCK_BALL);
    if (this.asked ? now - this.repeatedAt > QUIET : now - this.heardAt > QUIET || stuck) this.askAgain();
  }

  private hear(event: MatchEvent, age: number): void {
    if (event.type === 'again') return this.hearAgain(event);
    if (event.type === 'ok') {
      if (!this.mine || event.turn !== this.agreed.turn) return;
      this.agreed = this.mine;
      this.mine = null;
      // That was match point, so there is nothing left to play again
      if (this.isWon) this.asked = false;
      return;
    }
    // Anything else is about the turn being played. The rest was sent before both went back to play it again
    if (this.asked || event.turn !== this.agreed.turn || this.isWon) return;
    // They are ahead of me, so skip what is left of the countdown or the break
    if (this.turn !== this.agreed.turn) {
      if (this.turn > 0) this.count();
      else this.news.play();
      this.begin(this.agreed);
    }
    if (event.type === 'toss' && this.server === 'them' && !this.last && this.toss === null && inRange(event.z, -DOUBLES_LINE, DOUBLES_LINE)) {
      this.throwUp('them', event.z);
      this.toss = age - this.behind;
      this.movedAt = this.rules.now();
    } else if (event.type === 'hit') this.hearHit(event, age);
    else if (event.type === 'call') this.hearCall(event);
  }

  private hearHit(event: MatchEvent, age: number): void {
    const { last } = this;
    if (this.turnOf !== 'them' || event.shot !== (last?.n ?? 0) + 1 || this.how) return;
    const ball = readBall(event.ball);
    const at = last ? event.at : null;
    if (!ball || !(last ? this.meets(ball, at, last.flight) : this.canServe(ball))) return this.askAgain();
    // My own ball has to leave my strings before it can come back
    if (this.coming) this.launch(0);
    const wait = inRange(event.wait, 0, 1) ? event.wait : 0;
    this.swing('them', new Flight(ball, last ? 0 : this.court), at as number | null, wait - age);
  }

  /** Whether the ball was there, in my copy of the flight, when they say they hit it. Only then do both see the same. */
  private meets(ball: Ball, at: unknown, flight: Flight): boolean {
    if (!inRange(at, flight.openAt, flight.closedAt)) return false;
    const { x, y, z } = flight.at(at, _now);
    return Math.abs(x + ball.x) + Math.abs(y - ball.y) + Math.abs(z + ball.z) < 0.01;
  }

  private canServe({ x, z }: Ball): boolean {
    return x < -9.5 && x > -14 && z * this.court > -0.6 && Math.abs(z) < DOUBLES_LINE + 0.5;
  }

  private hearCall(event: MatchEvent): void {
    const { last } = this;
    if (!last || last.by !== 'me' || event.shot !== last.n || this.how) return;
    const how = howItEnded(last.flight);
    if (event.how !== how) return this.askAgain();
    this.how = how;
    const next = this.after(last, how);
    this.say('ok');
    this.agreed = next;
    this.movedAt = this.rules.now();
  }

  /** Stops everything and asks the other one to play the point again. */
  private askAgain(): void {
    this.repeatedAt = this.rules.now();
    if (!this.asked) this.askedAt = this.repeatedAt;
    this.asked = true;
    this.say('again', { round: this.round + 1, score: this.agreed.score });
  }

  /**
   * They want to play the point again, or answer that they do too. Both say where they stand, and as an 'ok' may
   * still be on its way, one of them can be a point ahead.
   */
  private hearAgain({ round, turn, score }: MatchEvent): void {
    if (round !== this.round + 1 || typeof turn !== 'number') return;
    const { agreed, mine } = this;
    const same = (s: Standing): boolean => Array.isArray(score) && s.turn === turn && s.score[0] === score[0] && s.score[1] === score[1];
    const from = same(agreed) || turn === agreed.turn - 1 ? agreed : mine && same(mine) ? mine : null;
    // Never take over a score that nobody here has seen
    if (!from) return void (this.asked || this.askAgain());
    if (!this.asked) this.say('again', { round, score: agreed.score });
    this.round++;
    this.asked = false;
    this.mine = null;
    this.agreed = { turn: Math.max(agreed.turn, turn) + 1, score: from.score, second: false };
    if (this.stage === 'over') return;
    this.clear();
    this.rest(REST);
    this.movedAt = this.rules.now();
    this.count();
    if (!this.isWon) this.news.call('Play it again', null);
  }
}

const _now = newBall();
