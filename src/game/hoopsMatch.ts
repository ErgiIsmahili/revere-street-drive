import type { HalfCourt } from './halfCourt';
import { flightAt, foresee, type Fate, type Throw, type Timing, type V3 } from './hoopsFlight';
import type { DunkStyle } from './humanCharacter';

/**
 * A game of one-on-one from the first check to the last basket: whose ball it is, the score, the clocks, and what two
 * devices tell each other to agree on all of it. It knows nothing of pictures or controls: the engine
 * (playerOnFoot.ts) says what the players do and hears what comes of it. No three.js here, so it runs in plain Node.
 *
 * How two devices stay in step: only one of them at a time decides what happens to the ball. That is the device of
 * whoever has it, and after a shot the shooter's until somebody has the rebound. What it decides is numbered, and
 * giving away the ball gives away the deciding. The other device can only ask, for a steal, a block or a rebound.
 * Twice a second both say how far they are and what the score is. That confirms baskets, shows when somebody has gone
 * quiet, and brings out a lost message; then player 0 calls for a check at the top of the key.
 *
 * Against the bot there is no other device, and this one decides everything. When friends play together against the bot,
 * that is still so on the device of the one whose game it is. The others follow it: what it decides comes true there as
 * well, and what their players try is only a question to it. Their own shots do not wait for the answer.
 */
export type Side = 0 | 1;
export type Score = readonly [number, number];
export const otherSide = (side: Side): Side => (side === 0 ? 1 : 0);

/** All in seconds. */
export const HOOPS = {
  /** Before the first ball, and before every other one. */
  countdown: 3.2,
  check: 1.3,
  shotClock: 15,
  /** From a basket to the next check, and from the last basket to the end of the game. */
  afterBasket: 1.2,
  afterLast: 3,
  /** Whoever scored and celebrates gets up to this much longer. */
  party: 1.9,
  /** A ball that nobody picks up goes to the defense after this long. */
  loose: 2.2,
  /** Nobody can poke the ball away right after it changed hands. */
  safe: 0.9,
  /** How long the shooter's device waits for word of an earlier hand on a rebound. */
  word: 0.25,
  /** The same, when the one whose game it is waits for word of a friend's hand. */
  friends: 0.2,
  /** They see everything a moment late, so their hand counts this much sooner. */
  behind: 0.07,
  /** How long a hand on a rebound waits for another one that was there just as early. */
  settle: 0.07,
  /** Two hands on the ball this close together: the defense gets it. */
  tie: 0.02,
  beat: 0.5,
  /** After this long without a word from the other device the game waits for it. */
  quiet: 2,
  /** How long the other device may be behind before something must have been lost. */
  lost: 3,
} as const;

const KINDS = ['jumper', 'fadeaway', 'layup', 'dunk'] as const;
const TIMINGS = ['green', 'early', 'late', 'miss'] as const;
const DUNKS: readonly DunkStyle[] = ['tomahawk', 'twohand', 'windmill'];
const WHYS = ['start', 'basket', 'out', 'dead', 'clock', 'again'] as const;
const TRIES = ['steal', 'block', 'board'] as const;
const MOVES = ['cross', 'stepback', 'rise', 'fake'] as const;

export type ShotKind = (typeof KINDS)[number];
/** Why there is a check: the start, a basket, out of bounds, nobody took it, the shot clock, or a lost message. */
export type CheckReason = (typeof WHYS)[number];
/** What the player without the ball can try. */
export type Try = (typeof TRIES)[number];
/** What the player with the ball does that the other one has to feel at once. */
export type Move = (typeof MOVES)[number];

/** Everything needed to draw the same shot on both devices. */
export interface HoopsShot extends Throw {
  kind: ShotKind;
  points: 1 | 2;
  timing: Timing;
  /** Seconds the ball stays in the hand first: a dunk takes it all the way up. */
  hold: number;
  style?: DunkStyle;
}

/** Made by the device that has the say. `n` counts them. */
export type Decision =
  | { type: 'check'; n: number; ball: Side; wait: number; why: CheckReason; score: Score }
  | { type: 'shot'; n: number; shot: HoopsShot }
  | ({ type: 'block'; n: number; at: number } & Throw)
  | { type: 'take'; n: number; ball: Side; how: 'steal' | 'board' }
  | { type: 'cleared'; n: number }
  | { type: 'basket'; n: number; score: Score };

/** Anything else they say. In an `ask`, `n` is the decision it is about, and `at` the seconds into the flight. */
type Word =
  | { type: 'ask'; n: number; what: Try; at: number }
  | { type: 'no'; n: number; what: Try }
  | { type: 'beat'; n: number; score: Score }
  | { type: 'lost'; n: number }
  | { type: 'move'; n: number; move: Move };

export type HoopsEvent = Decision | Word;

/** What the engine shows and plays. The state itself is already up to date when it hears this. */
export type HoopsNews =
  | { type: 'check'; why: CheckReason }
  | { type: 'play'; why: CheckReason }
  | { type: 'shot'; by: Side }
  | { type: 'block'; by: Side }
  | { type: 'take'; by: Side; how: 'steal' | 'board' }
  | { type: 'cleared' }
  | { type: 'basket'; by: Side; points: number }
  /** Both agree on this score. */
  | { type: 'score' }
  /** Somebody has won, and a moment later the game is over. */
  | { type: 'won'; by: Side }
  | { type: 'over'; by: Side }
  | { type: 'refused'; what: Try }
  | { type: 'move'; move: Move };

export interface HoopsTies {
  court: HalfCourt;
  /** Which of the two plays on this device. */
  me: Side;
  target: number;
  /** Points they start with, if any. */
  score?: Score;
  /** Tells the other device. Null against the bot. */
  send: ((event: HoopsEvent) => void) | null;
  tell(news: HoopsNews): void;
  /** The other player says they got to the ball. Could they have, from where they are seen here? */
  inReach(what: Try, at: number): boolean;
  random?: () => number;
  /** Friends play along, and hear from here what has just come true. `ago`: that was so many seconds ago. */
  decided?(decision: Decision, ago: number): void;
  /** Another device decides everything, and says it with follow(). Here is whether it has gone quiet. */
  follows?(): boolean;
}

const lower = (a: Score, b: Score, least: Score): Score => [
  Math.max(least[0], Math.min(a[0], b[0])),
  Math.max(least[1], Math.min(a[1], b[1])),
];
const same = (a: Score, b: Score): boolean => a[0] === b[0] && a[1] === b[1];

export class HoopsMatch {
  public phase: 'meet' | 'check' | 'live' | 'air' | 'basket' | 'over' = 'meet';
  /** Who has the ball, or null while it is in the air or loose. */
  public ball: Side | null = null;
  /** Whoever has it took it from the other one, and has to go back behind the arc before shooting. */
  public mustClear = false;
  public score: Score = [0, 0];
  /** Seconds left to shoot, and until a check is over. */
  public clock: number = HOOPS.shotClock;
  public wait = 0;
  /** The last shot: how it was taken, where the ball goes, and seconds since it started. */
  public shot: HoopsShot | null = null;
  public shooter: Side = 0;
  public flight: Throw | null = null;
  public flightT = 0;
  public blocked = false;

  private n = 0;
  /** The number of the last decision that changed who can do what with the ball. */
  private turn = 0;
  /** Whose device decides. */
  private keeper: Side = 0;
  private why: CheckReason = 'start';
  private fate: Fate | null = null;
  private touchedLast: Side = 0;
  /** When each of them got a hand on the rebound, in seconds into the flight, and when the first hand was reported here. */
  private readonly hands: [number | null, number | null] = [null, null];
  private firstHand = Infinity;
  private asked: { what: Try; left: number } | null = null;
  /** What this device has already made come true before the one that decides has said so. */
  private ahead: Decision[] = [];
  private safe = 0;
  private sinceBasket = 0;
  /** The last score both agreed on. It never goes down. */
  private agreed: Score = [0, 0];
  private ended = false;

  private readonly inbox: { event: HoopsEvent; age: number }[] = [];
  private silence = 0;
  private beatIn = 0;
  /** How far the other device said it is, and how long this one has been where it is. */
  private theirN = -1;
  private sinceDecision = 0;
  private sinceLost: number = HOOPS.lost;

  private readonly them: Side;
  private readonly random: () => number;

  constructor(private readonly ties: HoopsTies) {
    this.them = otherSide(ties.me);
    this.random = ties.random ?? Math.random;
    if (ties.score) this.score = this.agreed = ties.score;
  }

  /** The other device has gone quiet, so everything stands still until it is back. */
  public get waiting(): boolean {
    if (this.ties.follows) return this.phase !== 'over' && this.ties.follows();
    return this.ties.send !== null && this.silence > HOOPS.quiet && this.phase !== 'over';
  }

  /** Seconds more before the game goes on after a basket of the player's, who is celebrating it. The other device just waits. */
  public lingers = 0;

  /** The player, or somebody on their side, has just scored. Nothing they do now matters for the game. */
  public get scored(): boolean {
    return (this.phase === 'basket' || this.phase === 'over') && this.shooter === this.ties.me;
  }

  /** Seconds since the last basket. */
  public get sinceScored(): number {
    return this.sinceBasket;
  }

  /** Nobody may move. */
  public get still(): boolean {
    return this.phase === 'meet' || this.phase === 'check' || this.waiting;
  }

  /** 3, 2, 1 before the first ball, otherwise 0. */
  public get countdown(): number {
    return this.phase === 'check' && this.why === 'start' ? Math.min(3, Math.ceil(this.wait)) : 0;
  }

  /**
   * Who has the ball as far as this player can see, before the other device has agreed. Against the bot that is settled
   * within a moment, so nobody is shown with a ball that then turns out to be the other one's.
   */
  public get seenBall(): Side | null {
    return this.ball ?? (this.ties.send && this.hands[this.ties.me] !== null ? this.ties.me : null);
  }

  /** Somebody has a hand on the rebound, and it is not settled yet whose it is. */
  public get touched(): boolean {
    return this.phase === 'air' && this.firstHand !== Infinity;
  }

  /** The player on this device has the ball for certain and may shoot it. */
  public get canShoot(): boolean {
    return this.phase === 'live' && this.ball === this.ties.me && !this.mustClear && !this.waiting;
  }

  /** The game is over if the shot that is in the air drops. */
  public get decides(): boolean {
    return this.phase === 'air' && this.shot !== null && !this.blocked && this.score[this.shooter] + this.shot.points >= this.ties.target;
  }

  /** Seconds until that shot is at the rim, and less than 0 from then on. */
  public get toRim(): number {
    return this.fate ? Math.min(this.fate.inAt ?? Infinity, this.fate.looseAt) - this.flightT : Infinity;
  }

  /** The ball has missed and can be picked up. */
  public get loose(): boolean {
    return this.phase === 'air' && this.fate !== null && this.fate.inAt === null && this.flightT >= this.fate.looseAt;
  }

  /** From the other device, `age` seconds after it was sent. It is dealt with in the next update(). */
  public hear(raw: unknown, age: number): void {
    const event = readEvent(raw);
    if (event && this.inbox.length < 400) this.inbox.push({ event, age: Number.isFinite(age) ? Math.max(0, age) : 0 });
  }

  public update(dt: number): void {
    const { send, me, target, follows } = this.ties;
    if (this.ended) return;
    if (follows) {
      if (this.waiting) return;
    } else if (send) {
      this.silence += dt;
      this.sinceLost += dt;
      if (this.inbox.length) for (const { event, age } of this.inbox.splice(0)) this.receive(event, age);
      this.beatIn -= dt;
      if (this.beatIn <= 0) this.beat();
      if (this.waiting) return;
    } else if (this.phase === 'meet') this.start();
    this.sinceDecision += dt;
    this.safe = Math.max(0, this.safe - dt);
    if (this.asked && (this.asked.left -= dt) <= 0) this.refuse(this.asked.what);

    const decides = !follows && (!send || this.keeper === me);
    switch (this.phase) {
      case 'check':
        this.wait -= dt;
        if (this.wait > 0) return;
        this.phase = 'live';
        return this.ties.tell({ type: 'play', why: this.why });
      case 'live':
        this.clock = Math.max(0, this.clock - dt);
        if (decides && this.clock === 0) this.callCheck(otherSide(this.ball!), 'clock');
        return;
      case 'air':
        this.flightT += dt;
        if (decides) this.followShot();
        return;
      case 'basket': {
        // The ball still drops out of the net and bounces
        this.flightT += dt;
        this.sinceBasket += dt;
        const { shooter } = this;
        if (this.agreed[shooter] >= target) {
          this.phase = 'over';
          this.ties.tell({ type: 'won', by: shooter });
        } else if (decides && this.sinceBasket >= HOOPS.afterBasket + this.lingers && (!send || this.theirN === this.n)) {
          this.callCheck(shooter, 'basket');
        }
        return;
      }
      case 'over':
        this.flightT += dt;
        this.sinceBasket += dt;
        if (this.sinceBasket < HOOPS.afterLast + this.lingers) return;
        this.ended = true;
        this.ties.tell({ type: 'over', by: this.shooter });
    }
  }

  // What the players do. Against a friend, `by` is always the player on this device.

  /** `ago`: a friend's shot, which left their hands so many seconds ago. */
  public shoot(by: Side, shot: HoopsShot, ago = 0): void {
    if (this.phase !== 'live' || this.ball !== by || this.mustClear || this.waiting) return;
    this.decide({ type: 'shot', n: this.n + 1, shot }, by, ago);
  }

  /** Somebody on this side has a hand on the rebound already. */
  public reached(by: Side): boolean {
    return this.hands[by] !== null;
  }

  /** They have gone back behind the arc with the ball. */
  public takeBack(by: Side): void {
    if (this.phase === 'live' && this.ball === by && this.mustClear) this.decide({ type: 'cleared', n: this.n + 1 }, by);
  }

  /** Somebody got to the rebound. `edge`: how much earlier it counts, because the ball came to them, see rebound.ts. */
  public grab(by: Side, edge = 0): void {
    if (!this.loose || this.hands[by] !== null || this.waiting) return;
    this.hands[by] = Math.max(this.fate!.looseAt, this.flightT - edge);
    this.firstHand = Math.min(this.firstHand, this.flightT);
    if (this.ties.send && (this.ties.follows || this.keeper !== by)) this.ask('board', this.hands[by]);
    else this.followShot();
  }

  /** A friend says when they got to the rebound. Whether nobody on their side was there before. */
  public grabAt(by: Side, at: number): boolean {
    if (!this.loose || this.waiting) return false;
    const hand = Math.max(this.fate!.looseAt, at - HOOPS.behind);
    const before = this.hands[by];
    if (before !== null && before <= hand) return false;
    this.hands[by] = hand;
    this.firstHand = Math.min(this.firstHand, this.flightT);
    return true;
  }

  /** What was decided last, and the last time that changed who can do what with the ball. A friend's try is about one of them. */
  public get count(): { n: number; turn: number } {
    return { n: this.n, turn: this.turn };
  }

  public steal(by: Side): void {
    if (this.phase !== 'live' || this.ball === by || this.safe > 0 || this.waiting) return;
    if (this.ties.send) this.ask('steal', 0);
    else this.give(by, 'steal');
  }

  /** Swats the shot `at` seconds into its flight. */
  public block(by: Side, at: number): void {
    if (!this.canBlock(at) || this.shooter === by || this.waiting) return;
    if (this.ties.send) this.ask('block', at);
    else this.swat(at);
  }

  /** Tells the other player's device about a move with the ball that it should not hear of late. */
  public show(move: Move): void {
    if (this.phase === 'live' && this.ball === this.ties.me) this.ties.send?.({ type: 'move', n: this.n, move });
  }

  // Deciding

  private decide(decision: Decision, by: Side, ago = 0): void {
    const { send, follows, decided } = this.ties;
    if (follows) this.ahead.push(decision);
    send?.(decision);
    this.enact(decision, by, ago);
    decided?.(decision, ago);
  }

  /**
   * What the device that decides says has happened, `age` seconds ago. `mine`: it was this player who did it, and may
   * have seen it already.
   */
  public follow(raw: unknown, by: Side, mine: boolean, age: number): void {
    const decision = readEvent(raw);
    if (this.ended || !decision || !isDecision(decision)) return;
    const known = mine ? this.ahead.findIndex(({ n, type }) => n === decision.n && type === decision.type) : -1;
    if (known >= 0) {
      this.ahead.splice(0, known + 1);
      return;
    }
    // Something else has come first, so what this device thought did not happen
    this.ahead.length = 0;
    this.enact(decision, by, Math.min(2, Math.max(0, age)));
  }

  /** On the device that decides they are playing already. This one waited for it, and is a moment behind. */
  public hurry(): void {
    if (this.phase !== 'check') return;
    this.phase = 'live';
    this.ties.tell({ type: 'play', why: this.why });
  }

  /** A friend thinks something has happened that could not. So that everybody sees the same again, the ball goes back to the top of the key. */
  public checkAgain(ball: Side): void {
    if (this.phase === 'live' || this.phase === 'air') this.callCheck(ball, 'again');
  }

  /** The device that decides says no. */
  public denied(what: Try): void {
    if (this.asked?.what === what) this.refuse(what);
  }

  private start(): void {
    this.decide({ type: 'check', n: this.n + 1, ball: 0, wait: HOOPS.countdown, why: 'start', score: this.score }, 0);
  }

  private callCheck(ball: Side, why: CheckReason): void {
    this.decide({ type: 'check', n: this.n + 1, ball, wait: HOOPS.check, why, score: this.score }, this.keeper);
  }

  private give(ball: Side, how: 'steal' | 'board'): void {
    this.decide({ type: 'take', n: this.n + 1, ball, how }, this.keeper);
  }

  /** The shooter's device sees the shot through: into the hoop, into somebody's hands, or out. */
  private followShot(): void {
    const { inAt, looseAt, outAt } = this.fate!;
    const { shooter, flightT } = this;
    if (inAt !== null) {
      if (flightT < inAt) return;
      const score: [number, number] = [...this.score];
      score[shooter] += this.shot!.points;
      return this.decide({ type: 'basket', n: this.n + 1, score }, shooter);
    }
    const defender = otherSide(shooter);
    const [own, theirs] = [this.hands[shooter], this.hands[defender]];
    // Word of an earlier hand may still be on its way
    const friends = this.ties.decided !== undefined;
    const word = friends ? HOOPS.friends : this.ties.send ? HOOPS.word : HOOPS.settle;
    if (own !== null && theirs !== null) this.give(theirs <= own + HOOPS.tie ? defender : shooter, 'board');
    else if (theirs !== null) return flightT >= this.firstHand + (friends ? HOOPS.friends : HOOPS.settle) ? this.give(defender, 'board') : undefined;
    else if (own !== null) return flightT >= this.firstHand + word ? this.give(shooter, 'board') : undefined;
    else if (outAt !== null && flightT >= outAt + word) this.callCheck(otherSide(this.touchedLast), 'out');
    else if (flightT >= looseAt + HOOPS.loose + word) this.callCheck(defender, 'dead');
  }

  private canBlock(at: number): boolean {
    if (this.phase !== 'air' || this.blocked || !this.fate) return false;
    const until = Math.min(this.fate.inAt ?? Infinity, this.fate.looseAt) - 0.05;
    return at >= 0 && at < until && this.flightT < until;
  }

  private swat(at: number): void {
    const { hold, from } = this.shot!;
    // A dunk is met in front of the rim
    const hit: Throw = at < hold ? { from: [0.5, from[1], -0.12], v: [-2.4, 0, 0] } : flightAt(this.flight!, at - hold);
    const jitter = () => (this.random() - 0.5) * 3.5;
    const knocked = (): Throw => ({ from: hit.from, v: [jitter() - hit.v[0] * 0.95, jitter() - hit.v[1] * 0.95, 2.6] });
    let away = knocked();
    // Never into the hoop by accident
    for (let i = 0; i < 9 && foresee(away, this.ties.court).inAt !== null; i++) away = knocked();
    this.decide({ type: 'block', n: this.n + 1, at, ...away }, this.shooter);
  }

  /** Makes a decision come true, on the device that took it and on the one that hears of it `age` seconds later. */
  private enact(e: Decision, by: Side, age: number): void {
    this.n = e.n;
    this.sinceDecision = 0;
    if (e.type !== 'cleared' && e.type !== 'basket') this.turn = e.n;
    const { tell } = this.ties;
    switch (e.type) {
      case 'check':
        this.clear();
        this.score = this.ties.follows ? e.score : lower(this.score, e.score, this.agreed);
        this.phase = 'check';
        this.why = e.why;
        this.wait = Math.max(0.05, e.wait - age);
        this.hold(e.ball, false, 0);
        return tell({ type: 'check', why: e.why });
      case 'shot':
        this.clear();
        this.phase = 'air';
        this.ball = null;
        this.shot = e.shot;
        this.shooter = this.touchedLast = by;
        this.fly(e.shot, e.shot.hold, age);
        return tell({ type: 'shot', by });
      case 'block': {
        const since = this.flightT - e.at;
        this.clear();
        this.blocked = true;
        this.touchedLast = otherSide(this.shooter);
        this.fly({ from: e.from, v: e.v }, 0, Math.max(0, since));
        return tell({ type: 'block', by: this.touchedLast });
      }
      case 'take': {
        const { shooter } = this;
        this.clear();
        this.phase = 'live';
        this.hold(e.ball, e.how === 'steal' || e.ball !== shooter, age);
        this.safe = HOOPS.safe;
        return tell({ type: 'take', by: e.ball, how: e.how });
      }
      case 'cleared':
        this.mustClear = false;
        return tell({ type: 'cleared' });
      case 'basket': {
        this.phase = 'basket';
        this.lingers = 0;
        this.sinceBasket = age;
        const points = this.shot?.points ?? 0;
        const alone = !this.ties.send || this.ties.follows !== undefined;
        if (by === this.ties.me || alone) {
          this.score = e.score;
          tell({ type: 'basket', by, points });
          if (alone) this.agree(e.score);
          return;
        }
        // Counted here as well, and the lower count holds
        const counted: [number, number] = [...this.score];
        if (this.fate?.inAt != null) counted[by] += points;
        this.score = counted;
        this.agree(e.score);
        tell({ type: 'basket', by, points });
        return this.beat();
      }
    }
  }

  private hold(ball: Side, mustClear: boolean, age: number): void {
    this.ball = this.keeper = ball;
    this.mustClear = mustClear;
    this.clock = HOOPS.shotClock - age;
  }

  private fly(thrown: Throw, hold: number, age: number): void {
    const { inAt, looseAt, outAt } = foresee(thrown, this.ties.court);
    this.flight = thrown;
    this.flightT = age;
    this.fate = { inAt: inAt && inAt + hold, looseAt: looseAt + hold, outAt: outAt && outAt + hold };
  }

  private clear(): void {
    this.hands[0] = this.hands[1] = null;
    this.firstHand = Infinity;
    this.asked = null;
    this.blocked = false;
  }

  // Talking to the other device

  private receive(e: HoopsEvent, age: number): void {
    this.silence = 0;
    if (this.phase === 'meet' && this.ties.me === 0 && this.n === 0) this.start();
    switch (e.type) {
      case 'beat':
        return this.compare(e.n, e.score);
      case 'lost':
        return this.notInStep();
      case 'ask':
        return this.answer(e.n, e.what, e.at);
      case 'no':
        if (this.asked?.what === e.what) this.refuse(e.what);
        return;
      case 'move':
        if (this.ball === this.them) this.ties.tell({ type: 'move', move: e.move });
        return;
      default:
        if (this.isTheirs(e)) this.enact(e, this.them, age);
    }
  }

  /** Whether a decision from the other device is the next one, theirs to take, and possible as things stand. */
  private isTheirs(e: Decision): boolean {
    const { them, phase } = this;
    if (e.type === 'check' && e.why === 'again') return them === 0 && e.n > this.n && phase !== 'over';
    if (e.n !== this.n + 1 || this.keeper !== them) return false;
    switch (e.type) {
      case 'check':
        if (e.why === 'start') return phase === 'meet' && e.ball === 0;
        if (e.why === 'basket') return phase === 'basket' && e.ball === this.shooter;
        if (e.why === 'clock') return phase === 'live' && e.ball === this.ties.me;
        return phase === 'air' && e.ball === otherSide(e.why === 'out' ? this.touchedLast : this.shooter);
      case 'shot':
        // Their countdown may have ended a moment before the one here
        return (phase === 'live' || phase === 'check') && !this.mustClear;
      case 'block':
        return phase === 'air' && !this.blocked;
      case 'take':
        return e.how === 'steal' ? phase === 'live' && e.ball === this.ties.me : phase === 'air';
      case 'cleared':
        return phase === 'live' && this.mustClear;
      case 'basket':
        return phase === 'air';
    }
  }

  private ask(what: Try, at: number): void {
    // Whoever went for the block may be after the rebound before the answer is there
    if (this.asked?.what === what) return;
    this.asked = { what, left: 1.2 };
    this.ties.send!({ type: 'ask', n: this.turn, what, at });
  }

  private refuse(what: Try): void {
    this.asked = null;
    if (what === 'board') {
      this.hands[this.ties.me] = null;
      if (this.ties.follows) this.firstHand = Infinity;
    }
    this.ties.tell({ type: 'refused', what });
  }

  private answer(n: number, what: Try, at: number): void {
    const { me, inReach } = this.ties;
    const { them } = this;
    if (n === this.turn && this.keeper === me && at <= this.flightT + 0.3) {
      if (what === 'steal' && this.phase === 'live' && this.safe <= 0 && inReach(what, 0)) return this.give(them, 'steal');
      if (what === 'block' && this.shooter === me && this.canBlock(at) && inReach(what, at)) return this.swat(at);
      if (what === 'board' && this.loose && this.hands[them] === null && inReach(what, at)) {
        this.hands[them] = Math.max(at, this.fate!.looseAt);
        this.firstHand = Math.min(this.firstHand, this.flightT);
        return this.followShot();
      }
    }
    this.ties.send!({ type: 'no', n: this.n, what });
  }

  private beat(): void {
    this.beatIn = HOOPS.beat;
    this.ties.send?.({ type: 'beat', n: this.n, score: this.score });
  }

  /** The other device says how far it is and what it counts. */
  private compare(n: number, score: Score): void {
    this.theirN = n;
    const winner = lower(this.score, score, this.agreed).findIndex((points) => points >= this.ties.target);
    if (winner >= 0 && this.phase !== 'over') {
      // Both count enough for the same player, so it is over even if they lost step
      this.agree(score);
      if (this.phase !== 'basket') this.sinceBasket = 0;
      this.phase = 'basket';
      this.shooter = winner as Side;
    } else if (n === this.n) this.agree(score);
    // Messages arrive in order, so if they are ahead, one never came
    else if (n > this.n || this.sinceDecision > HOOPS.lost) this.notInStep();
  }

  private agree(theirs: Score): void {
    this.score = lower(this.score, theirs, this.agreed);
    if (same(this.score, this.agreed)) return;
    this.agreed = this.score;
    this.ties.tell({ type: 'score' });
  }

  private notInStep(): void {
    if (this.sinceLost < HOOPS.lost / 2 || this.phase === 'over') return;
    this.sinceLost = 0;
    if (this.ties.me === 1) return this.ties.send?.({ type: 'lost', n: this.n });
    // Well past anything the other device may have decided meanwhile
    const n = Math.max(this.n, this.theirN) + 10;
    this.decide({ type: 'check', n, ball: this.keeper, wait: HOOPS.check, why: 'again', score: this.score }, 0);
  }
}

// Reading what another device sent. Anything unexpected is dropped.

/** With the feet behind the arc, the ball leaves the hands at least this far from the rim. */
const DEEP_HANDS_M = 5.2;

const isNumber = (v: unknown, least: number, most: number): v is number => typeof v === 'number' && v >= least && v <= most;
const isOne = <T extends string>(v: unknown, of: readonly T[]): v is T => (of as readonly unknown[]).includes(v);
const isSide = (v: unknown): v is Side => v === 0 || v === 1;
const isV3 = (v: unknown, most: number): v is V3 => Array.isArray(v) && v.length === 3 && v.every((n) => isNumber(n, -most, most));

function readScore(v: unknown): Score | null {
  return Array.isArray(v) && v.length === 2 && v.every((n) => Number.isInteger(n) && isNumber(n, 0, 999)) ? [v[0], v[1]] : null;
}

function readShot(raw: unknown): HoopsShot | null {
  const s = (raw ?? {}) as Partial<HoopsShot>;
  if (!isOne(s.kind, KINDS) || !isOne(s.timing, TIMINGS) || (s.points !== 1 && s.points !== 2)) return null;
  if (!isV3(s.from, 40) || !isV3(s.v, 40) || !isNumber(s.hold, 0, 1.5)) return null;
  // Nobody gets two for a shot from under the basket
  if (s.points === 2 && s.from[0] ** 2 + s.from[1] ** 2 < DEEP_HANDS_M ** 2) return null;
  const style = isOne(s.style, DUNKS) ? s.style : undefined;
  return { kind: s.kind, points: s.points, timing: s.timing, from: s.from, v: s.v, hold: s.hold, style };
}

const DECISIONS: readonly string[] = ['check', 'shot', 'block', 'take', 'cleared', 'basket'] satisfies Decision['type'][];
const isDecision = (e: HoopsEvent): e is Decision => DECISIONS.includes(e.type);

export function readEvent(raw: unknown): HoopsEvent | null {
  const e = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const { n, at } = e;
  if (!Number.isInteger(n) || !isNumber(n, 0, 1e6)) return null;
  switch (e.type) {
    case 'check': {
      const score = readScore(e.score);
      if (!isSide(e.ball) || !isOne(e.why, WHYS) || !isNumber(e.wait, 0, 5) || !score) return null;
      return { type: 'check', n, ball: e.ball, wait: e.wait, why: e.why, score };
    }
    case 'shot': {
      const shot = readShot(e.shot);
      return shot && { type: 'shot', n, shot };
    }
    case 'block':
      if (!isNumber(at, 0, 9) || !isV3(e.from, 40) || !isV3(e.v, 40)) return null;
      return { type: 'block', n, at, from: e.from, v: e.v };
    case 'take':
      return isSide(e.ball) && (e.how === 'steal' || e.how === 'board') ? { type: 'take', n, ball: e.ball, how: e.how } : null;
    case 'cleared':
    case 'lost':
      return { type: e.type, n };
    case 'basket':
    case 'beat': {
      const score = readScore(e.score);
      return score && { type: e.type, n, score };
    }
    case 'ask':
      return isOne(e.what, TRIES) && isNumber(at, 0, 9) ? { type: 'ask', n, what: e.what, at } : null;
    case 'no':
      return isOne(e.what, TRIES) ? { type: 'no', n, what: e.what } : null;
    case 'move':
      return isOne(e.move, MOVES) ? { type: 'move', n, move: e.move } : null;
    default:
      return null;
  }
}
