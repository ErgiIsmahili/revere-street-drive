import { MONEY } from '../data/money';
import { RACE_COURSES, type RaceCourse } from '../data/raceCourses';
import { MEDAL_TIMES, medalFor, medalMoney, medalName, newMedals, type Medal } from '../data/raceMedals';
import { PLAYER_COLORS, isCity, type PlayerCard, type PlayerId } from '../net/protocol';
import { CALL, raceDirector, standings, type FromRace, type RaceNews, type Racer, type ToRace } from '../net/race';
import type { RoomPart } from '../net/referee';
import type { Feature, GameContext } from './context';
import { dollars } from './dom';
import type { GpsOnMinimap } from './gps';
import { sayDistance } from './gpsGuide';
import { mountRaceApp } from './raceApp';
import { RaceHud, type CardView, type PlaceView } from './raceHud';
import { RaceMarks } from './raceMarks';
import { RaceWay, ordinal, raceTime, through, wholeTime } from './raceWay';
import { readChoice, saveChoice } from './savedChoice';

const TIMES = 'revere_race_times';
const WHY = 'Finish the race first, or tap Roam to leave it.';
/** Seconds between looking who is where. */
const LOOK = 0.2;
/** Longer than this in one frame is no driving (m). */
const JUMP = 40;
/** Going the wrong way for this long, faster than this, is worth a word (s, m/s). */
const WRONG = 2.2;
const WRONG_SPEED = 6;
/** Past a gate by this much without having gone through (m). */
const MISSED = 45;
/** Around the grid there is no traffic (m), until this long after the start (s). */
const FREE = 75;
const FREE_FOR = 4;
/** How long "Go!" stays (s). */
const GO = 0.9;

/** In a room with others, or on this device against the clock. */
type Where = 'room' | 'alone';

/** The race the player is driving in. */
interface Run {
  race: RaceNews;
  where: Where;
  way: RaceWay;
  /** Gates they are through. */
  through: number;
  along: number;
  /** Where the car was in the last frame. On the grid, where it has to stay. */
  x: number;
  z: number;
  /** The countdown is over. */
  off: boolean;
  /** Their time, once they are there. */
  time: number | null;
  best: number | null;
  wrong: number;
  missed: boolean;
  /** The second of the countdown that was heard last. */
  said: number;
}

export interface Races extends Feature {
  /** From the grid to the finish. */
  readonly on: boolean;
  /** The next gate. */
  next(): { x: number; z: number } | null;
  /** They missed a gate or go the wrong way, so an arrow over the car would help. */
  readonly lost: boolean;
  onMinimap(): GpsOnMinimap | null;
  /** Gives up. Does nothing when there is no race. */
  leave(): void;
  /** Back onto the course at the last gate. False when there is no race. */
  reset(): boolean;
  /** The page with all courses. */
  open(): void;
}

/** Best times by course (s). */
function bestTimes(): Record<string, number> {
  try {
    const saved: unknown = JSON.parse(readChoice(TIMES) ?? '{}');
    return saved && typeof saved === 'object' ? Object.fromEntries(Object.entries(saved).filter(([, time]) => typeof time === 'number' && time > 0)) : {};
  } catch {
    return {};
  }
}

/** What coming in at this place pays, against so many others. */
export function prize(place: number, racers: number): number {
  const { each, most, finished } = MONEY.race;
  const slower = racers - place;
  return racers < 2 ? 0 : slower > 0 ? Math.min(most, each * slower) : finished;
}

/**
 * Races: up to six in a row on the grid, one start for all of them, and through the gates of a course to the finish. The room's race
 * director (src/net/race.ts) says who is in it, when it starts and who won. Alone it runs on this device, against the best time. `tour` starts
 * the old one: all landmarks of the city, one after the other.
 */
export function mountRaces(ctx: GameContext, tour: () => void): Races {
  const { room, car, profile } = ctx;
  const ways = new Map(RACE_COURSES.map((course) => [course.id, new RaceWay(course)]));
  const best = bestTimes();
  const news: Record<Where, RaceNews | null> = { room: null, alone: null };
  /** Calls the player has said no to, and results they have put away. */
  const closed = new Set<string>();
  /** Those the player was on the grid of. */
  const begun = new Set<string>();
  /** Results that were paid out. */
  const paid = new Map<string, number>();
  /** The medals the player drove for, by race, and what they paid. */
  const medals = new Map<string, { medal: Medal; money: number }>();
  let marks: RaceMarks | null = null;
  let run: Run | null = null;
  let sinceLook = 0;

  // ---------------------------------------------------------------- the two directors
  const ownClock = (): number => performance.now() / 1000;
  const clockOf = (where: Where): number => (where === 'room' ? (room.now() ?? ownClock()) : ownClock());
  let own: RoomPart | null = null;
  const atHome = (): RoomPart =>
    (own ??= raceDirector({
      now: ownClock,
      players: () => new Map<PlayerId, PlayerCard>([[room.me, profile.card()]]),
      send: (_, msg) => hear(msg as unknown as FromRace, 'alone'),
      sendAll: (msg) => hear(msg as unknown as FromRace, 'alone'),
      bank: null,
    }));
  const post = (where: Where, msg: ToRace): void => {
    if (where === 'room') room.send({ part: 'race', ...msg });
    else atHome().hear(room.me, { part: 'race', ...msg });
  };

  const hear = (msg: FromRace, where: Where): void => {
    if (msg.type === 'no') return ctx.toast(msg.why === 'busy' ? 'There is a race on already. You can come along next time.' : 'That course is not raced here. Load the page again.', 3.2);
    // The one at home goes on changing its own
    const race = msg.race && (JSON.parse(JSON.stringify(msg.race)) as RaceNews);
    const before = news[where];
    news[where] = race;
    const me = race?.racers.find((r) => r.id === room.me);
    if (race?.stage === 'call' && !me && before?.id !== race.id && where === 'room') {
      if (mayCall(race)) ctx.audio.playPing();
      // In the middle of something else. The others need not wait for an answer
      else if (!closed.has(race.id)) {
        closed.add(race.id);
        post(where, { type: 'out', race: race.id });
      }
    }
    if (race && run?.race.id === race.id && run.where === where) run.race = race;
    else if (run?.where === where) end();
    if (race?.stage === 'race' && me && !me.out && !begun.has(race.id)) begin(race, where);
    if (race?.stage === 'over' && me) settle(race, where);
    app.draw();
    draw();
  };

  // ---------------------------------------------------------------- calling and joining
  /** The player could come along, and has not said anything yet. */
  const mayCall = (race: RaceNews): boolean =>
    race.stage === 'call' && ways.get(race.course)?.gates === race.gates && !closed.has(race.id) && !run && profile.me.intro === 'done';

  const call = (course: RaceCourse, where: Where): void => {
    const stay = ctx.whyStay();
    if (stay) return ctx.toast(stay, 2.6);
    const way = ways.get(course.id)!;
    const on = news.room;
    if (where === 'room' && on?.stage === 'call') return join(on);
    post(where, { type: 'call', course: course.id, gates: way.gates, length: Math.round(way.length) });
    if (where === 'alone') post(where, { type: 'go', race: news.alone!.id });
    else ctx.phone.close();
  };

  const join = (race: RaceNews): void => {
    const stay = ctx.whyStay();
    if (stay) return ctx.toast(stay, 2.6);
    ctx.phone.close();
    post('room', { type: 'in', race: race.id });
  };

  // ---------------------------------------------------------------- the race
  const begin = (race: RaceNews, where: Where): void => {
    begun.add(race.id);
    const way = ways.get(race.course);
    // Something else has begun since they said yes, such as a game at a court
    const stay = run ? null : ctx.whyStay();
    if (!way || stay) {
      post(where, { type: 'out', race: race.id });
      return ctx.toast(`${stay ?? 'That course is not raced here.'} The race goes on without you.`, 3.2);
    }
    if (run) quit(run);
    const { grid } = way.course;
    const place = grid[race.racers.findIndex((r) => r.id === room.me) % grid.length];
    ctx.phone.close();
    ctx.gps.stop();
    ctx.setOnFoot(false);
    ctx.jumpTo(place);
    ctx.input.hold('race', true);
    ctx.blockJump(WHY);
    ctx.traffic.close({ x: grid[0].x, z: grid[0].z, reach: FREE });
    marks ??= new RaceMarks(ctx.scene);
    run = { race, where, way, through: 0, along: 0, x: car.x, z: car.z, off: false, time: null, best: best[race.course] ?? null, wrong: 0, missed: false, said: 0 };
    marks.update(way, 0, 0, car.y);
    hud.showBoard(true);
    sinceLook = LOOK;
    if (where === 'room' && race.racers.length === 1) ctx.toast('Nobody came along this time. Set a time to beat!', 3);
  };

  /** The controls are the player's own again. */
  const letGo = (): void => {
    ctx.traffic.close(null);
    ctx.input.hold('race', false);
    ctx.blockJump(null);
    marks?.hide();
  };

  /** Off the board, for whatever reason. */
  const end = (): void => {
    if (!run) return;
    if (run.time === null) letGo();
    run = null;
    hud.showBoard(false);
    hud.countdown(null);
  };

  /** Gives up. No results, then. */
  const quit = ({ race, where }: Run): void => {
    closed.add(race.id);
    post(where, { type: 'out', race: race.id });
    end();
  };

  const leave = (): void => {
    if (!run) return;
    if (run.time === null) {
      quit(run);
      ctx.toast('You left the race', 2);
    } else end();
    draw();
  };

  /** There are results: what it pays, once. */
  const settle = (race: RaceNews, where: Where): void => {
    if (paid.has(race.id)) return;
    const order = standings(race);
    const place = order.findIndex((r) => r.id === room.me) + 1;
    const there = order[place - 1].gates >= race.gates;
    const money = where === 'room' && there ? prize(place, order.length) : 0;
    paid.set(race.id, money);
    if (money) profile.earn(money, 'race');
    if (there && order.length > 1 && place === 1) ctx.audio.playWin();
    if (run?.race.id === race.id) end();
  };

  /** A time may be good for a medal. Each pays once, with those below it that they do not have yet. Returns whether it is a new one. */
  const award = (r: Run): boolean => {
    const { id } = r.way.course;
    // An older best time counts too, from before there were medals
    const medal = medalFor(id, Math.min(r.time!, best[id] ?? Infinity));
    if (!medal) return false;
    const fresh = newMedals(profile.me.medals[id], medal);
    const money = medalMoney(fresh);
    const driven = fresh.length ? medal : medalFor(id, r.time!);
    if (driven) medals.set(r.race.id, { medal: driven, money });
    if (!fresh.length) return false;
    profile.change({ medals: { ...profile.me.medals, [id]: medal } });
    profile.earn(money, 'race');
    return true;
  };

  const finish = (r: Run, at: number): void => {
    r.time = at - r.race.start!;
    letGo();
    const { id } = r.way.course;
    const record = best[id] === undefined || r.time < best[id];
    if (record) {
      best[id] = r.time;
      saveChoice(TIMES, JSON.stringify(best));
    }
    ctx.audio.playWhistle();
    const got = award(r) ? medals.get(r.race.id)! : null;
    if (got) ctx.audio.playWin();
    const news = got ? `. ${medalName(got.medal)} medal: +${dollars(got.money)}` : record && r.best !== null ? ', your best yet' : '';
    ctx.toast(raceTime(r.time) + news, got ? 4 : 3);
    // Against the clock the results are up already, without the medal
    app.draw();
    draw();
  };

  const countDown = (r: Run, left: number): void => {
    const second = Math.ceil(left);
    hud.countdown(second > 3 ? 'Get ready' : String(second));
    if (second > 3 || second === r.said) return;
    r.said = second;
    ctx.audio.playPing();
  };

  const drive = (r: Run, dt: number, now: number): void => {
    const { way, race } = r;
    const [ax, az] = [r.x, r.z];
    r.x = car.x;
    r.z = car.z;
    if (r.time !== null) return;
    const gate = way.gate(r.through);
    const t = Math.hypot(car.x - ax, car.z - az) < JUMP ? through(gate, ax, az, car.x, car.z) : null;
    if (t !== null) {
      const at = Math.max(race.start! + 0.01, now - dt * (1 - t));
      r.through++;
      post(r.where, { type: 'gate', race: race.id, gates: r.through, at });
      // The answer of the director at home has come already, and may have ended it
      if (r.through >= way.gates) finish(r, at);
      else ctx.audio.playCheckpoint();
      if (run !== r) return;
    }
    r.along = way.along(car.x, car.z, r.through);
    if (r.time === null) marks!.update(way, r.through, r.along, car.y);
    const { heading } = way.spot(r.along);
    const against = Math.abs(car.speed) > WRONG_SPEED && car.vx * Math.sin(heading) - car.vz * Math.cos(heading) < -WRONG_SPEED / 2;
    r.wrong = against ? r.wrong + dt : 0;
  };

  // ---------------------------------------------------------------- what is on the screen
  const nameOf = (id: PlayerId): string => (id === room.me ? 'You' : (room.others.get(id)?.card.name ?? 'Somebody'));
  const colorOf = (id: PlayerId): string => PLAYER_COLORS[(id === room.me ? room.slot : (room.others.get(id)?.slot ?? 0)) % PLAYER_COLORS.length];

  const view = (racer: Racer, i: number, race: RaceNews): PlaceView => {
    const there = racer.gates >= race.gates;
    const note = there ? raceTime(racer.at - race.start!) : racer.out ? 'Out' : '';
    return { place: i + 1, name: nameOf(racer.id), color: colorOf(racer.id), me: racer.id === room.me, note, gone: racer.out && !there };
  };

  /** Everybody by how far they are. Those who are there already stay in front, by their time. */
  const order = (r: Run): Racer[] => {
    const far = new Map<PlayerId, number>();
    for (const racer of r.race.racers) {
      const { id } = racer;
      const at = ctx.others.positionOf(id);
      far.set(id, id === room.me ? (r.time === null ? r.along : r.way.length) : at ? r.way.along(at.x, at.z, racer.gates) : r.way.gateAt(racer.gates - 1));
    }
    const isIn = (racer: Racer) => racer.gates < r.race.gates && !racer.out;
    return standings(r.race).sort((a, b) => (isIn(a) && isIn(b) ? far.get(b.id)! - far.get(a.id)! : 0));
  };

  /** The best medal that can still be had this time. */
  const goal = (r: Run, now: number): { medal: Medal; words: string } | null => {
    const { id } = r.way.course;
    const time = r.time ?? Math.max(0, now - r.race.start!);
    const medal = medalFor(id, time);
    if (!medal) return null;
    return { medal, words: r.time === null ? `${medalName(medal)} until ${wholeTime(MEDAL_TIMES[id][medal])}` : `${medalName(medal)} medal` };
  };

  const board = (r: Run, now: number): void => {
    const { race, way } = r;
    const places = order(r);
    const place = places.findIndex((racer) => racer.id === room.me) + 1;
    const alone = race.racers.length < 2;
    const { laps } = way.course;
    hud.tell({
      placeName: alone ? 'BEST' : 'PLACE',
      place: alone ? (r.best === null ? '–' : raceTime(r.best)) : ordinal(place),
      of: alone ? '' : ` / ${places.length}`,
      lapName: laps > 1 ? 'LAP' : 'GATE',
      lap: laps > 1 ? `${way.lapOf(r.through)} / ${laps}` : `${Math.min(way.gates, r.through + 1)} / ${way.gates}`,
      time: raceTime(r.time ?? Math.max(0, now - race.start!)),
    });
    hud.rank(alone ? [] : places.map((racer, i) => view(racer, i, race)));
    hud.aim(goal(r, now));
    const first = places[0];
    const left = Math.ceil(race.until - now);
    const gate = r.time === null ? way.gate(r.through) : null;
    r.missed = gate !== null && r.along >= way.gateAt(r.through) - 1 && Math.hypot(car.x - gate.x, car.z - gate.z) > MISSED;
    if (r.missed) hud.say('You missed the gate. Turn around, or press Reset.');
    else if (r.wrong > WRONG) hud.say('Wrong way');
    else if (!alone && first.id !== room.me && first.gates >= race.gates && r.time === null) hud.say(`${nameOf(first.id)} is there. ${left} s left`);
    else if (r.time !== null) hud.say('Waiting for the others…');
    else hud.say('');
  };

  const results = (race: RaceNews, where: Where): CardView => {
    const places = standings(race);
    const place = places.findIndex((r) => r.id === room.me);
    const there = places[place].gates >= race.gates;
    const course = ways.get(race.course)?.course;
    const alone = places.length < 2;
    const time = places[place].at - race.start!;
    const medal = there ? medals.get(race.id) : undefined;
    // How much was missing for the next one they do not have
    const wanted = there ? newMedals(profile.me.medals[race.course], 'gold')[0] : undefined;
    const missing = wanted && MEDAL_TIMES[race.course] ? time - MEDAL_TIMES[race.course][wanted] : 0;
    const again = (): void => {
      closed.add(race.id);
      if (course) call(course, where === 'room' && room.others.size ? 'room' : 'alone');
      draw();
    };
    return {
      id: race.id,
      title: !there ? 'You did not finish' : alone ? raceTime(places[0].at - race.start!) : place === 0 ? 'You won!' : `You came in ${ordinal(place + 1)}`,
      sub: `${course?.name ?? 'Race'}${alone && best[race.course] ? ` · Best ${raceTime(best[race.course])}` : ''}`,
      ...(!alone && { places: places.map((r, i) => view(r, i, race)) }),
      medal: medal?.medal ?? null,
      won: (paid.get(race.id) ?? 0) + (medal?.money ?? 0),
      ...(wanted && missing > 0 && { next: `${medalName(wanted)} takes ${wholeTime(MEDAL_TIMES[race.course][wanted])}, ${missing.toFixed(1)} s faster` }),
      second: {
        label: 'Done',
        press: () => {
          closed.add(race.id);
          draw();
        },
      },
      main: { label: 'Race again', press: again },
    };
  };

  const card = (): CardView | null => {
    if (run) return null;
    const { room: here, alone } = news;
    if (here?.stage === 'call' && !closed.has(here.id)) {
      const way = ways.get(here.course);
      const isIn = here.racers.some((r) => r.id === room.me);
      const left = (here.until - clockOf('room')) / CALL;
      const names = here.racers.filter((r) => r.id !== room.me).map((r) => nameOf(r.id));
      const facts = way ? `${sayDistance(way.length)}${way.course.laps > 1 ? ` · ${way.course.laps} laps` : ''}` : '';
      if (isIn) {
        const waits = names.length ? `With ${names.join(', ')}` : isCity(room.code) ? 'Asking whoever is around…' : 'Asking your friends…';
        const out = (): void => post('room', { type: 'out', race: here.id });
        const go = here.by === room.me && names.length > 0;
        return { id: here.id, title: way?.course.name ?? 'Race', sub: `${waits} · ${facts}`, left, second: { label: 'Leave', press: out }, ...(go && { main: { label: 'Start now', press: () => post('room', { type: 'go', race: here.id }) } }) };
      }
      if (mayCall(here)) {
        const no = (): void => {
          closed.add(here.id);
          post('room', { type: 'out', race: here.id });
          draw();
        };
        const others = names.length > 1 ? ` · ${names.length} are in` : '';
        return { id: here.id, title: `${nameOf(here.by)} wants to race`, sub: `${way!.course.name} · ${facts}${others}`, left, second: { label: 'Not now', press: no }, main: { label: 'I’m in', press: () => join(here) } };
      }
    }
    for (const where of ['room', 'alone'] as const) {
      const race = where === 'room' ? here : alone;
      if (race?.stage === 'over' && !closed.has(race.id) && race.racers.some((r) => r.id === room.me)) return results(race, where);
    }
    return null;
  };
  const draw = (): void => hud.show(ctx.hud.visible ? card() : null);

  const hud = new RaceHud(ctx.hud, () => leave());
  const app = mountRaceApp(ctx, { ways: [...ways.values()], best: (id) => best[id] ?? null, called: () => (news.room?.stage === 'call' ? news.room : null), call, join, tour, on: () => run !== null });

  room.on('race', (msg, from) => from === null && hear(msg as unknown as FromRace, 'room'));
  room.onChange((change) => {
    if (change.type === 'state' && change.state === 'solo') {
      if (run?.where === 'room' && run.time === null) ctx.toast('The race is over: the connection is gone', 3);
      if (run?.where === 'room') end();
      news.room = null;
    }
    app.draw();
    draw();
  });
  // Driving into the city by train or to a court ends it like Roam does
  let jumping = false;
  ctx.onJump(() => !jumping && run?.off && leave());

  return {
    get on() {
      return run !== null && run.time === null;
    },
    get lost() {
      return run !== null && run.time === null && (run.missed || run.wrong > WRONG);
    },
    next: () => (run?.time === null ? run.way.gate(run.through) : null),
    onMinimap: () => {
      if (!run || run.time !== null) return null;
      const { x, z } = run.way.gate(run.through);
      const points = run.way.course.line as [number, number][];
      return { points, next: run.way.ahead(run.along), place: { name: run.way.course.name, x, z }, color: '#ffd23f' };
    },
    leave,
    reset: () => {
      if (!run?.off || run.time !== null) return false;
      jumping = true;
      ctx.jumpTo(run.way.spot(run.way.gateAt(run.through - 1)));
      jumping = false;
      run.x = car.x;
      run.z = car.z;
      return true;
    },
    open: () => app.open(),
    update: (dt) => {
      own?.tick?.();
      if (run) {
        const now = clockOf(run.where);
        const left = run.race.start! - now;
        if (left > 0) {
          countDown(run, left);
          // The street is not closed: whoever drives by must not push anybody off their place
          Object.assign(car, { x: run.x, z: run.z, vx: 0, vz: 0, speed: 0 });
        } else {
          if (!run.off) {
            run.off = true;
            ctx.input.hold('race', false);
            hud.countdown('Go!');
            ctx.audio.playCheckpoint();
          } else if (left < -GO) hud.countdown(null);
          if (left < -FREE_FOR) ctx.traffic.close(null);
          drive(run, dt, now);
        }
      }
      sinceLook += dt;
      if (sinceLook < LOOK) return;
      sinceLook = 0;
      if (run) board(run, clockOf(run.where));
      else if (news.room || news.alone) draw();
    },
  };
}
