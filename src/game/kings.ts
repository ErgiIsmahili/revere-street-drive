import { keepWithPin } from './accountCards';
import { gunInfo } from '../data/guns';
import { KINGS, kingName, type Hooper, type King, type Text } from '../data/kings';
import { VEHICLES, vehicleInfo } from '../data/vehicles';
import type { CourtKey } from '../net/matches';
import type { LookChoice } from '../net/protocol';
import type { Feature, GameContext } from './context';
import { dollars, h, icon } from './dom';
import { pictureOf } from './gunPicture';
import { characterOf, portraitOf } from './looks';
import type { Messages, Sender, Thread } from './messages';
import { NextUp, faceOf, type NextRow } from './nextUp';
import { OnTheWay, THERE } from './onTheWay';
import type { ParkFeature, StoryRow } from './park';
import type { Challenger } from './parkWords';
import { loadPerson } from './people';
import { openGarage } from './rideApp';
import { LANTERN } from './rideMarks';
import { inWords, type MadeUp } from './sportMatch';
import { StoryGuide, type StoryNow } from './storyGuide';
import type { Tutorial } from './tutorial';

/** Each line face to face stays up for this long (s). */
const FACE_TO_FACE = 3.4;

/** Of the two ways somebody can look, the one the player does not. */
export function lookOf({ looks: [usual, other] }: Hooper, mine: LookChoice): LookChoice {
  return mine.person === usual.person && mine.shirt !== other.shirt ? other : usual;
}

export function courtOf({ court }: King, courts: readonly { id: string }[]): CourtKey {
  return `basketball-${courts.findIndex((c) => c.id === court)}`;
}

/** Sock has everybody's number. */
const SOCK = KINGS.find((king) => king.name === 'Sock')!;

/** Whose name and picture a message comes with. */
function senderOf(king: King, { from = king }: Text, mine: LookChoice): Sender {
  return { name: from.name, face: portraitOf(lookOf(from, mine)) };
}

/** As the park and the engine need them. */
function madeUp(who: Hooper, mine: LookChoice, easier = 0): MadeUp {
  const { name, height, style, level } = who;
  return { name, look: lookOf(who, mine), height, style, level: level - easier };
}

/** What a game against somebody of the story is about. `pays` is left out when it is just for fun. */
export function challengerFor(king: King, court: CourtKey, mine: LookChoice, pays: boolean): Omit<Challenger, 'played' | 'settled' | 'skip'> {
  const { team, stop, hello, target } = king;
  return {
    court,
    place: stop.name,
    name: kingName(king),
    many: Boolean(team),
    who: madeUp(king, mine),
    team: team && { mates: team.mates.map((who) => madeUp(who, mine)), partners: team.partners.map((who) => madeUp(who, mine)) },
    says: hello[0],
    target,
    pays: pays ? king.pays : 0,
  };
}

/**
 * The story after the first game: whoever comes next in src/data/kings.ts waits at their court, for as long as it takes.
 * Nobody has to go there, and there is nothing to skip. In the Park app are all of them, with the way there, and those
 * who have been beaten can be played again, just for fun.
 */
export function mountKings(ctx: GameContext, park: ParkFeature, tutorial: Tutorial, messages: Messages): Feature {
  const { profile, world } = ctx;
  const next = new NextUp(ctx);
  /** Whoever waits at a court right now. */
  let out: { index: number; again: boolean; challenger: Challenger; way: OnTheWay } | null = null;
  /** Somebody who was beaten before and is to be played again, until that game is over. */
  let again: number | null = null;
  let faced = 0;
  let lost = 0;

  const put = (index: number, forFun: boolean) => {
    const king = KINGS[index];
    const challenger: Challenger = {
      ...challengerFor(king, courtOf(king, world.basketballCourts), profile.me.look, !forFun),
      patient: true,
      king: index,
      played: (won) => {
        if (!won) {
          challenger.says = king.won[Math.min(lost++, king.won.length - 1)];
          challenger.who.level! -= king.easier;
          for (const partner of challenger.team?.partners ?? []) partner.level! -= king.easier;
          return;
        }
        challenger.says = king.lost;
        if (forFun) return;
        profile.change({ kings: index + 1 });
        if (king.gives) profile.unlock(king.gives);
      },
      settled: () => {
        putAway();
        if (!forFun) showNext(ctx, next, KINGS[index], goTo);
      },
      skip: () => {},
    };
    faced = lost = 0;
    out = { index, again: forFun, challenger, way: new OnTheWay(forFun ? 1 : king.texts.length) };
    park.challenge(challenger);
    void loadPerson(characterOf(challenger.who.look).person);
  };
  const putAway = () => {
    out = null;
    again = null;
    park.challenge(null);
  };

  /** Everything that those who have been beaten wrote on the way to them. */
  messages.before = () => {
    const threads: Thread[] = [];
    for (const king of KINGS.slice(0, profile.me.kings)) {
      const all = king.text ? [{ from: SOCK, says: king.text }, ...king.texts] : king.texts;
      for (const text of all) threads.push({ ...senderOf(king, text, profile.me.look), says: [text.says] });
    }
    return threads;
  };

  /** Whoever waits writes to the player, as long as that is where they are going. */
  const write = (dt: number, { index, again: forFun, way }: NonNullable<typeof out>) => {
    const king = KINGS[index];
    const { x, z } = ctx.focus();
    const { stop } = king;
    const far = Math.hypot(x - stop.x, z - stop.z);
    // Now it matters more what to do
    if (far < THERE) messages.clear();
    const place = ctx.gps.place();
    const going = place !== null && Math.hypot(place.x - stop.x, place.z - stop.z) < 5;
    // On the way to somewhere else, or to somebody's door
    if (place && !going) return;
    const due = way.next(dt, far, going);
    if (due === null) return;
    const text = forFun ? { says: king.back } : king.texts[due];
    messages.send(senderOf(king, text, profile.me.look), text.says);
  };

  /** The way to one of them, who waits there from now on. */
  const goTo = (index: number, autopilot = false) => {
    const beaten = index < profile.me.kings;
    // The first one shows how it is done once more
    if (index === 0 && beaten) return tutorial.start();
    if (tutorial.on) return;
    again = beaten ? index : null;
    // The guide says what to do, so the GPS does not
    ctx.gps.goToPlace({ ...KINGS[index].stop }, autopilot, true);
  };

  const rows = (): StoryRow[] => {
    const { kings, look } = profile.me;
    // The last one comes as a surprise
    const known = kings >= KINGS.length - 1 ? KINGS : KINGS.slice(0, -1);
    return known.map((king, i): StoryRow => {
      const state = i < kings ? 'beaten' : i === kings ? 'now' : 'later';
      const text = state === 'beaten' ? `${king.stop.name} · beaten` : state === 'now' ? `${king.stop.name} · ${dollars(king.pays)}` : `Beat ${kingName(KINGS[i - 1])} first`;
      return { name: kingName(king), face: portraitOf(lookOf(king, look)), plays: king.team ? `Three on three, with ${inWords(king.team.mates.map((who) => who.name))}` : king.plays, text, state, button: state === 'beaten' ? 'Again' : 'GPS' };
    });
  };
  park.tellStory({ rows, go: (i) => (ctx.phone.close(), goTo(i)) });
  const guide = new StoryGuide(ctx, park, () => rows().map((row, i) => (KINGS[i].team ? { ...row, name: 'The final' } : row)), goTo);
  /** Whoever waits, for the guide. */
  let shown: StoryNow | null = null;
  const whoWaits = (): StoryNow | null => {
    if (!out || tutorial.on) return null;
    if (shown?.index === out.index && shown.again === out.again) return shown;
    const { index, again: forFun } = out;
    const king = KINGS[index];
    const { face } = rows()[index];
    return (shown = { index, king, name: kingName(king), face, prize: dollars(king.pays), again: forFun, ...park.waitsAt(courtOf(king, world.basketballCourts)) });
  };

  // Another save, or a test command
  profile.on(({ changed }) => {
    if (changed.has('kings') && out && !out.again && park.stage !== 'game' && park.stage !== 'result' && out.index !== profile.me.kings) putAway();
  });

  const update = (dt: number) => {
    next.update(dt);
    // One thing at a time
    guide.update(dt, whoWaits(), !next.open && !park.quiet && !messages.showing);
    // Not in front of a game
    if (park.stage === 'game') next.close();
    const { intro, tutorial: first, kings } = profile.me;
    if (tutorial.on || intro !== 'done' || first === 'todo') {
      // The first game sends everybody else home by itself
      if (out && !tutorial.on) putAway();
      out = null;
      return;
    }
    if (park.stage === 'game' || park.stage === 'result') return;
    const wanted = again ?? (kings < KINGS.length ? kings : null);
    if (wanted === null) out && putAway();
    else if (out?.index !== wanted) put(wanted, again !== null);
    if (out && park.stage === 'away' && !ctx.racing()) write(dt, out);
    if (!out || park.stage !== 'facing' || lost > 0) return;
    const { hello } = KINGS[out.index];
    out.challenger.says = hello[Math.min(Math.floor((faced += dt) / FACE_TO_FACE), hello.length - 1)];
  };
  return { update };
}

/** After one has been beaten: the prize, whoever comes next, and what else there is to do. */
export function showNext(ctx: GameContext, next: NextUp, beaten: King, goTo: (index: number) => void, more: readonly NextRow[] = [], closed?: () => void): void {
  const { me } = ctx.profile;
  const rows: NextRow[] = [];
  const prize = beaten.gives && vehicleInfo(beaten.gives);
  if (prize) {
    rows.push({ picture: thumbOf(prize.id), title: `${prize.name}: yours`, sub: `It was ${beaten.name}’s. Now it is in your Garage.`, go: () => openGarage() });
    ctx.audio.playWin();
  }
  const index = me.kings;
  const king = KINGS[index];
  if (king) {
    // Sock has everybody's number
    const from = king.team?.mates[king.team.mates.length - 1] ?? king;
    rows.push({
      picture: faceOf(portraitOf(lookOf(from, me.look))),
      title: king.text ? `${from.name}: “${king.text}”` : `${kingName(king)}: ${dollars(king.pays)}`,
      sub: `${king.stop.name}, first to ${king.target}${king.text ? `, ${dollars(king.pays)}` : ''}`,
      go: () => goTo(index),
    });
  }
  rows.push(...more, ...keepIt(ctx));
  if (rows.length === 0) return ctx.toast('You run every court in Revere. Play anybody again in the Park app.', 5);
  const all = KINGS.length - 1;
  next.show(prize ? `${beaten.name} left you something` : index < all ? `${beaten.name} beaten. ${all - index} to go` : 'What now?', rows, closed);
}

const PADLOCK = 'M6.5 11h11a1.5 1.5 0 0 1 1.5 1.5v6a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 18.5v-6A1.5 1.5 0 0 1 6.5 11zM8 11V8a4 4 0 0 1 8 0v3';

/** A PIN, for whoever has something to lose by now and has not picked one. */
function keepIt({ account, profile }: GameContext): NextRow[] {
  if (!account.available || account.name) return [];
  const go = (): void => void keepWithPin(account, profile);
  return [{ picture: h('span', { class: 'lamp' }, icon(PADLOCK, 30)), title: `Keep your ${dollars(profile.me.cash)}`, sub: 'Pick a PIN, and go on from any device.', go }];
}

const thumbOf = (id: string): HTMLElement => h('img', { src: `./models/garage/thumbs/${id}.webp`, alt: '' });

/** The gun that somebody hands over, once there are guns in the game. */
export function armsOf({ guns }: GameContext, { name, arms }: King): NextRow[] {
  if (!guns || !arms) return [];
  return [{ picture: h('span', { class: 'lamp' }, pictureOf(arms, true)), title: `${gunInfo(arms)!.name}: yours`, sub: `From ${name}. It is in your Armory.`, go: () => guns.armory.open(arms) }];
}

/** Something to buy, and how to earn it. */
export function wishes(ctx: GameContext): NextRow[] {
  const { profile, phone } = ctx;
  const dear = VEHICLES.filter((v) => v.price > 0 && !profile.owns(v.id)).sort((a, b) => a.price - b.price)[0];
  const rides: NextRow = { picture: h('span', { class: 'lamp' }, icon(LANTERN, 34)), title: 'Midnight Ride', sub: 'Drive people around and get paid.', go: () => phone.open('rides') };
  return dear ? [{ picture: thumbOf(dear.id), title: `${dear.name}: ${dollars(dear.price)}`, sub: 'In the Garage. Look at all of them.', go: openGarage }, rides] : [rides];
}
