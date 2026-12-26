import type { PlayerId } from '../net/protocol';
import { BasketballView } from './basketballView';
import type { GameContext } from './context';
import { CourtCast, CourtTeller, type CastInfo, type CastMember, type LooseBall } from './courtCast';
import { FriendOnFoot } from './friendOnFoot';
import { HalfCourt } from './halfCourt';
import { BallFlight, TOUCH, type V3 } from './hoopsFlight';
import type { RiggedHumanActor } from './humanCharacter';
import { inWords } from './sportMatch';
import { loadPerson } from './people';
import { characterOf } from './looks';
import { readPass } from './playerOnFoot';

/** People in a friend's game are drawn within this distance, and let go of a little further away (m). */
const SEEN = 150;
const LET_GO = 180;
/** A friend this close may be watching (m). */
const WATCHING = 130;
/** Nothing was said about a game for this long, so it is over, or the connection is gone (s). */
const SILENT = 6;
/** The score is up while the player is this close to the court (m). */
const NEAR = 45;
/** The light around somebody who appears. */
const GLOW = '#ff9c8f';
const HEARD_M = 40;
/** How high a pass flies (m). */
const CHEST = 1.28;

const _shown: V3 = [0, 0, 0];

/** The game the player's own device plays, for the others to see. */
export interface OwnGame {
  match: string;
  court: number;
  score: readonly [number, number];
  cast: readonly CastInfo[];
  /** Friends play along, so they have to see it wherever they are. */
  together: boolean;
}

interface Body {
  foot: FriendOnFoot;
  member: CastMember;
}

/** One friend's game, as it is drawn here. */
interface Stage {
  cast: CourtCast;
  bodies: Map<number, Body>;
  view: BasketballView | null;
  half: HalfCourt | null;
  /** What was said about the ball, until it is time to show it: bodies are drawn a moment late, too. */
  news: { ball: LooseBall | null; at: number }[];
  now: { ball: LooseBall | null; at: number };
  flight: BallFlight | null;
  count: number;
}

/** Games that friends play against people made up: draws those of the others, and shows them the player's own. */
export class CourtShows {
  private readonly stages = new Map<PlayerId, Stage>();
  private teller: { match: string; it: CourtTeller } | null = null;

  constructor(private readonly ctx: GameContext) {
    ctx.room.onShow('court', (what, from, at) => {
      const now = ctx.clock();
      const match = typeof what.m === 'string' ? what.m : '';
      let stage = this.stages.get(from);
      if (what.c === null) {
        if (stage?.cast.match === match) this.close(from);
        return;
      }
      if (stage && stage.cast.match !== match) this.close(from);
      stage = this.stages.get(from);
      if (!stage) {
        stage = { cast: new CourtCast(match, now, readPass), bodies: new Map(), view: null, half: null, news: [], now: { ball: null, at: 0 }, flight: null, count: -1 };
        this.stages.set(from, stage);
      }
      stage.cast.hear(what, at, now);
      stage.news.push({ ball: stage.cast.ball, at });
      if (stage.news.length > 40) stage.news.shift();
    });
    ctx.room.onChange((change) => {
      if (change.type === 'left') this.close(change.player.id);
      else if (change.type === 'joined') this.teller?.it.again();
      else if (change.type === 'state' && change.state === 'solo') for (const id of [...this.stages.keys()]) this.close(id);
    });
  }

  /** What is known about a friend's game, for whoever plays along in it. */
  public castOf(id: PlayerId): CourtCast | null {
    return this.stages.get(id)?.cast ?? null;
  }

  public actorOf(id: PlayerId, seat: number): RiggedHumanActor | null {
    return this.stages.get(id)?.bodies.get(seat)?.foot.actor ?? null;
  }

  /** The people in a game of the player's have changed. */
  public again(): void {
    this.teller?.it.again();
  }

  /** Every frame, after the player and the friends have moved. `along`: whose game the player is in. */
  public update(dt: number, own: OwnGame | null, along: PlayerId | null): void {
    this.tell(dt, own);
    const now = this.ctx.clock();
    for (const [id, stage] of this.stages) {
      const { cast } = stage;
      if (now - cast.heardAt > SILENT && id !== along) {
        this.close(id);
        continue;
      }
      cast.update(now);
      this.drawPeople(dt, stage, id === along);
      this.drawBall(dt, stage, id !== along, now);
    }
  }

  /** Everybody made up near the player, for the names over their heads. */
  public names(along: PlayerId | null): { id: string; name: string; ours: boolean; x: number; y: number; z: number }[] {
    const all: ReturnType<CourtShows['names']> = [];
    for (const [id, { cast, bodies }] of this.stages) {
      // Whoever plays along sees them as the engine has them
      if (id === along) continue;
      const half = cast.size;
      for (const [seat, { member, foot }] of bodies) {
        const pose = cast.poseOf(seat);
        if (pose && foot.presence.shown > 0.3) all.push({ id: `${id} ${seat}`, name: member.name, ours: seat < half, x: pose.x, y: pose.y + pose.jump + foot.height + 0.2, z: pose.z });
      }
    }
    return all;
  }

  /** The friend's game that the player is standing next to: whose it is, and how it stands. */
  public watching(along: PlayerId | null): { who: string; against: string; score: readonly [number, number] } | null {
    const { x, z } = this.ctx.focus();
    const { others } = this.ctx.room;
    for (const [id, { cast }] of this.stages) {
      const court = this.ctx.world.basketballCourts[cast.court];
      if (id === along || !court || Math.hypot(court.x - x, court.z - z) > NEAR || !cast.people.size) continue;
      const who = [...cast.players.values()].flatMap((player) => others.get(player)?.card.name ?? []);
      return { who: inWords(who), against: inWords([...cast.people.values()].filter((p) => p.seat >= cast.size).map((p) => p.name)), score: cast.score };
    }
    return null;
  }

  /** Shows the others the game that this device plays. */
  private tell(dt: number, own: OwnGame | null): void {
    const { ctx } = this;
    if (this.teller && this.teller.match !== own?.match) {
      ctx.room.show(this.teller.it.over());
      this.teller = null;
    }
    if (!own) return;
    const court = ctx.world.basketballCourts[own.court];
    const away = this.nearest(court.x, court.z);
    if (away === null || (away > WATCHING && !own.together)) return;
    this.teller ??= { match: own.match, it: new CourtTeller(own.match, own.court) };
    const view = ctx.player.onView();
    const what = view && this.teller.it.tell(dt, view, own.cast, own.score, own.together ? 0 : away);
    if (what) ctx.room.show(what);
  }

  /** How far the nearest friend is who may be looking (m). */
  private nearest(x: number, z: number): number | null {
    const { room, others } = this.ctx;
    let least: number | null = null;
    for (const [id, friend] of room.others) {
      const at = friend.away || friend.lost ? null : others.positionOf(id);
      if (at) least = Math.min(least ?? Infinity, Math.hypot(at.x - x, at.z - z));
    }
    return least;
  }

  private drawPeople(dt: number, stage: Stage, along: boolean): void {
    const { ctx } = this;
    const { x, z } = ctx.focus();
    for (const [seat, member] of stage.cast.people) {
      let body = stage.bodies.get(seat);
      const pose = stage.cast.poseOf(seat);
      const far = pose ? Math.hypot(pose.x - x, pose.z - z) : Infinity;
      if (body && (body.member !== member || far > LET_GO)) {
        body.foot.dispose();
        stage.bodies.delete(seat);
        body = undefined;
      }
      if (!body && pose && far < SEEN) {
        void loadPerson(characterOf(member.look).person);
        body = { member, foot: new FriendOnFoot(ctx, member.look, GLOW, false, { height: member.height }) };
        body.foot.actor.hurry();
        stage.bodies.set(seat, body);
      }
      if (body && pose) body.foot.update(dt, pose, far, 1, along || stage.now.ball !== null);
    }
  }

  /** The ball in the air. In somebody's hands it is drawn with them. */
  private drawBall(dt: number, stage: Stage, draws: boolean, now: number): void {
    const { cast, news } = stage;
    const court = this.ctx.world.basketballCourts[cast.court];
    const [someone] = cast.people.values();
    const shownAt = now - (someone?.friend.behind ?? 0.1);
    while (news.length && news[0].at <= shownAt) stage.now = news.shift()!;
    const { ball, at } = stage.now;
    if (!draws || !court || !ball) {
      stage.view?.hide();
      stage.flight = null;
      return;
    }
    const [hoop] = court.hoops;
    const floorY = court.y + 0.11;
    const view = (stage.view ??= new BasketballView(this.ctx.scene));
    const half = (stage.half ??= new HalfCourt(hoop.rimPos, hoop.inwardX, hoop.inwardZ, court.length, court.width));
    const gone = ball.t + shownAt - at;
    if ('pass' in ball) {
      const [from, to] = [this.handsOf(stage, ball.pass.from), this.handsOf(stage, ball.pass.to)];
      if (!from || !to) return view.hide();
      const u = Math.min(1, gone / ball.pass.seconds);
      view.at.set(from.x + (to.x - from.x) * u, floorY + CHEST + Math.sin(u * Math.PI) * 0.22, from.z + (to.z - from.z) * u);
      view.glide(dt, 'pass', 'pass');
      return view.show(floorY, dt * -9);
    }
    if (ball.count !== stage.count || !stage.flight) {
      stage.count = ball.count;
      stage.flight = new BallFlight(ball.flight);
    }
    // A dunk takes it up in the hands first
    if (gone < ball.hold) return view.hide();
    const { flight } = stage;
    const touched = flight.advance(Math.max(0, gone - ball.hold - flight.t));
    const [out, side, up] = flight.shown(_shown);
    view.at.set(half.x(out, side), hoop.rimPos.y + up, half.z(out, side));
    view.glide(dt, ball.count, 'flight', 4.5);
    view.show(floorY, dt * -11.5, dt * 0.4);
    if (!touched) return;
    const { x, z } = this.ctx.focus();
    const heard = Math.hypot(court.x - x, court.z - z) < HEARD_M;
    if (touched & TOUCH.net) {
      hoop.swishTimer = 0.96;
      if (heard) this.ctx.audio.playSwish();
    } else if (heard && touched & TOUCH.rim) this.ctx.audio.playRimClank();
    else if (heard && touched & (TOUCH.floor | TOUCH.board)) this.ctx.audio.playDribble();
  }

  /** Where somebody in a friend's game stands: the friend, or somebody made up. */
  private handsOf({ cast }: Stage, seat: number): { x: number; z: number } | null {
    const id = cast.players.get(seat);
    return id === undefined ? cast.poseOf(seat) : this.ctx.others.positionOf(id);
  }

  private close(id: PlayerId): void {
    const stage = this.stages.get(id);
    if (!stage) return;
    this.stages.delete(id);
    stage.view?.dispose();
    for (const { foot } of stage.bodies.values()) foot.dispose();
  }
}
