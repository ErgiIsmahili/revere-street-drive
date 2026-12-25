import '../styles/tutorial.css';
import { FIRST_GAME } from '../data/firstGame';
import { MONEY } from '../data/money';
import { VEHICLES } from '../data/vehicles';
import type { Feature, GameContext } from './context';
import { dollars, h, icon } from './dom';
import { setText } from './frameSavers';
import type { GpsPlace } from './gpsGuide';
import { portraitOf } from './looks';
import { loadPerson } from './people';
import type { ParkFeature } from './park';
import type { Challenger } from './parkWords';
import { openGarage } from './rideApp';
import { LANTERN } from './rideMarks';

/** Driving this far is all there is to learn at first (m). */
const FIRST_METERS = 25;
/** Somebody who comes back is welcomed first (s). */
const WELCOME = 4;
/** The taunt that starts it all stays up for this long, and each one face to face (s). */
const TAUNT = 6;
const FACE_TO_FACE = 3.2;
/** The courts are in sight from here (m). */
const IN_SIGHT = 80;
/** Coming up to the first turns they hear how to take one, this far before it (m). */
const TURN = { from: 110, to: 12, times: 2 };
/** On a straight street with this much room ahead (m), once they drive this fast (m/s), they hear about Boost. */
const STRAIGHT = 260;
const CRUISING = 9;
/** A line that is not about something to do right now stays up for this long (s). */
const LINE = 7;
/** What there is to do next stays up for this long, or until they drive off this far (s, m). */
const NEXT = { seconds: 60, meters: 60 };

/** Buttons that a line can be about, as classes of the page. */
type Button = 'gas' | 'turn' | 'boost' | 'brake' | 'walk';
interface Line {
  text: string;
  /** The button that is meant. */
  button?: Button;
  /** Jason says it. */
  said?: boolean;
  /** Something to tap besides Skip. */
  offers?: string;
}

/**
 * The first game: Jason at the Hill Park courts taunts the player, who learns to drive on the way there and to shoot
 * while playing him one on one. He has to be beaten, and gets easier to beat. Can be skipped at any time, and played
 * again from the Park app. Where the player is says what comes next, so that it goes on wherever they come back.
 */
export function mountTutorial(ctx: GameContext, park: ParkFeature): Feature {
  const { profile, gps, car, hud } = ctx;
  const { stop, court: courtId } = FIRST_GAME;
  const court = `basketball-${ctx.world.basketballCourts.findIndex((c) => c.id === courtId)}` as const;
  const at = park.waitsAt(court);
  const say = ctx.touch
    ? { gas: 'Hold GAS to drive. Steer with the arrows.', turn: 'Hold an arrow to turn at the corner.', boost: 'Straight street. That is what Boost is for.', brake: 'This is it. Hold REV to brake.', out: 'Tap Walk at the top to get out.', back: 'Tap Drive at the top to get back in.', walk: 'Hold MOVE to walk over.' }
    : { gas: 'Hold W to drive. Steer with A and D.', turn: 'Hold A or D to turn at the corner.', boost: 'Straight street. That is what Shift is for.', brake: 'This is it. Hold S to brake.', out: 'Press E to get out.', back: 'Press E at the car to get back in.', walk: 'Hold W to walk over.' };

  /** Not somebody who looks just like the player. */
  const lookOf = () => {
    const [usual, other] = FIRST_GAME.looks;
    const { person, shirt } = profile.me.look;
    return person === usual.person && shirt !== other.shirt ? other : usual;
  };
  const face = h('span', { class: 'coach-face hidden' });
  const text = h('span', { class: 'coach-text' });
  const offer = h('button', { class: 'ph-btn main hidden', on: { click: () => showTheWay() } });
  const card = h('section', { class: 'hud-card coach hidden', aria: { live: 'polite', label: 'First game' } }, face, text, offer, h('button', { class: 'ph-btn', on: { click: () => skip() } }, 'Skip'));
  const out = h('button', { class: 'hud-pill coach-out hidden', on: { click: () => skip() } }, 'Skip');
  hud.add('cards', 10, card);
  hud.add('side', 30, out);

  /** Jason, from his first line until he has been beaten. */
  let rival: Challenger | null = null;
  let lost = 0;
  /** For the money and the news. Again is just for fun. */
  let first = false;
  /** Seconds since his message came, and that they have stood face to face. */
  let taunted = 0;
  let faced = 0;
  /** Seconds until it starts by itself. */
  let wait = profile.me.intro === 'done' ? WELCOME : 0;
  let driven = 0;
  let last = { x: car.x, z: car.z };
  /** Where the GPS was sent. */
  let going: GpsPlace | null = null;
  let turned = 0;
  let turning = false;
  let boosted = false;
  /** Lines that are only worth saying once, and how long the one on screen still stays (s). */
  let news: Line[] = [];
  let newsLeft = 0;
  let texted = false;
  let button: Button | undefined;
  let nextUp: { el: HTMLElement; left: number; x: number; z: number } | null = null;

  const start = () => {
    first = profile.me.tutorial === 'todo';
    const look = lookOf();
    void loadPerson(look.person);
    face.style.backgroundImage = `url("${portraitOf(look)}")`;
    ctx.audio.playPing();
    taunted = faced = 0;
    driven = lost = turned = 0;
    going = null;
    boosted = texted = turning = false;
    news = [];
    newsLeft = LINE;
    nextUp?.el.remove();
    nextUp = null;
    rival = {
      name: FIRST_GAME.name,
      look,
      court,
      says: FIRST_GAME.hello[0],
      target: FIRST_GAME.target,
      level: FIRST_GAME.level,
      pays: first ? MONEY.tutorial : 0,
      played: (won) => {
        if (!won) {
          rival!.says = FIRST_GAME.won[Math.min(lost++, FIRST_GAME.won.length - 1)];
          rival!.level -= FIRST_GAME.easier;
          return;
        }
        rival!.says = FIRST_GAME.lost;
        if (first) profile.change({ tutorial: 'done' });
      },
      settled: () => {
        end();
        if (first) showNext();
      },
      skip: () => skip(),
    };
    park.challenge(rival);
  };

  const end = () => {
    rival = null;
    park.challenge(null);
    stopGuiding();
    out.classList.add('hidden');
    show(null);
  };

  const stopGuiding = () => {
    if (going && gps.place() === going) gps.stop();
    going = null;
  };

  const skip = () => {
    end();
    if (profile.me.tutorial !== 'todo') return;
    profile.change({ tutorial: 'skipped' });
    profile.earn(MONEY.tutorialSkipped, 'tutorial');
    ctx.toast(`${dollars(MONEY.tutorialSkipped)} to start with. Midnight Ride is on your phone.`, 4);
  };

  const showTheWay = () => {
    const place = { ...stop };
    going = gps.goToPlace(place, false, true) ? place : null;
  };

  /** Something to want, and how to get there. */
  const showNext = () => {
    const dear = VEHICLES.filter((v) => v.price > 0 && !profile.owns(v.id)).sort((a, b) => a.price - b.price)[0];
    const close = () => {
      nextUp?.el.remove();
      nextUp = null;
      park.quiet = false;
    };
    const row = (picture: Node, title: string, sub: string, go: () => void) =>
      h('button', { class: 'next-row', on: { click: () => (close(), go()) } }, picture, h('span', { class: 'grow' }, h('b', {}, title), h('span', {}, sub)));
    const el = h(
      'section',
      { class: 'hud-card next-up', aria: { label: 'What to do next' } },
      h('header', {}, 'What now?', h('button', { class: 'next-close', aria: { label: 'Close' }, on: { click: close } }, '×')),
      dear && row(h('img', { src: `./models/garage/thumbs/${dear.id}.webp`, alt: '' }), `${dear.name}: ${dollars(dear.price)}`, 'In the Garage. Look at all of them.', openGarage),
      row(h('span', { class: 'lamp' }, icon(LANTERN, 34)), 'Midnight Ride', 'Drive people around and get paid.', () => ctx.phone.open('rides'))
    );
    hud.add('cards', 10, el);
    const { x, z } = ctx.focus();
    nextUp = { el, left: NEXT.seconds, x, z };
    park.quiet = true;
  };

  const said = (words: string): Line => ({ text: `${rival!.name}: “${words}”`, said: true });

  /** What there is to know right now, or null when there is nothing. */
  const line = (dt: number): Line | null => {
    const { on, x, z } = ctx.focus();
    const far = Math.hypot(x - at.x, z - at.z);
    if ((taunted += dt) < TAUNT) return said(FIRST_GAME.taunt);
    if (on === 'foot' && far < IN_SIGHT && going) stopGuiding();
    if (on === 'foot') return far < IN_SIGHT ? { text: far > 28 ? `${rival!.name} is on the court. ${say.walk}` : `${rival!.name} is right there. Step on the light to play him.` } : { text: say.back };
    if (on !== 'car') return null;
    if (far < IN_SIGHT) return Math.abs(car.speed) > 1.5 ? { text: say.brake, button: 'brake' } : { text: say.out, button: 'walk' };
    if (driven < FIRST_METERS) return { text: say.gas, button: 'gas' };
    if (!going) showTheWay();
    if (!going || gps.place() !== going) return { text: `${rival!.name} is waiting at Hill Park.`, offers: 'GPS' };
    return onTheWay(dt);
  };

  const onTheWay = (dt: number): Line => {
    const { left, toTurn, autopilot } = gps.state();
    const corner = !autopilot && toTurn < TURN.from && toTurn > TURN.to && turned < TURN.times;
    if (turning && !corner) turned++;
    turning = corner;
    if (corner) return { text: say.turn, button: 'turn' };
    if (!texted && left < FIRST_GAME.text.left) {
      texted = true;
      ctx.audio.playPing();
      news.push(said(FIRST_GAME.text.says));
    }
    if (!boosted && !autopilot && toTurn > STRAIGHT && car.speed > CRUISING && turned > 0) {
      boosted = true;
      news.push({ text: say.boost, button: 'boost' });
    }
    if (news.length === 0) return { text: 'Follow the blue line to Hill Park.' };
    if ((newsLeft -= dt) > 0) return news[0];
    news.shift();
    newsLeft = LINE;
    return news[0] ?? { text: 'Follow the blue line to Hill Park.' };
  };

  const show = (now: Line | null) => {
    card.classList.toggle('hidden', !now);
    if (now) setText(text, now.text);
    if (now) setText(offer, now.offers ?? '');
    offer.classList.toggle('hidden', !now?.offers);
    text.classList.toggle('said', Boolean(now?.said));
    face.classList.toggle('hidden', !now?.said);
    if (button === now?.button) return;
    if (button) document.body.classList.remove(`learn-${button}`);
    button = now?.button;
    if (button) document.body.classList.add(`learn-${button}`);
  };

  park.onAgain(() => {
    ctx.phone.close();
    if (!rival) start();
  });
  // Started over by a test command in the middle of it
  profile.on(({ changed, profile: me }) => rival && changed.has('tutorial') && me.tutorial === 'todo' && end());
  // New players meet him soon, so his face belongs to loading
  if (profile.me.tutorial === 'todo') void loadPerson(FIRST_GAME.looks[0].person);

  const update = (dt: number) => {
    const { me } = profile;
    if (nextUp) {
      const { x, z } = ctx.focus();
      nextUp.left -= dt;
      if (nextUp.left < 0 || Math.hypot(x - nextUp.x, z - nextUp.z) > NEXT.meters) nextUp.el.querySelector<HTMLButtonElement>('.next-close')!.click();
    }
    if (!rival) {
      if (me.intro === 'done' && me.tutorial === 'todo' && ctx.focus().on === 'car' && (wait -= dt) <= 0) start();
      return;
    }
    const moved = Math.hypot(car.x - last.x, car.z - last.z);
    if (ctx.focus().on === 'car' && moved < 8) driven += moved;
    last = { x: car.x, z: car.z };
    out.classList.toggle('hidden', park.stage !== 'game');
    // He keeps at it until the first game
    if (park.stage === 'facing' && lost === 0) rival.says = FIRST_GAME.hello[Math.min(Math.floor((faced += dt) / FACE_TO_FACE), FIRST_GAME.hello.length - 1)];
    // On the light his own card says everything
    show(park.stage !== 'away' || ctx.racing() ? null : line(dt));
  };

  return { update };
}
