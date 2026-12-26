import '../styles/story.css';
import type { King } from '../data/kings';
import type { GameContext } from './context';
import { dollars, h } from './dom';
import { setText } from './frameSavers';
import { sayDistance } from './gpsGuide';
import type { ParkFeature } from './park';
import { StoryBeacon } from './storyBeacon';

/** One of the games of the story, for the row of faces. */
export interface StoryFace {
  name: string;
  /** A picture. */
  face: string;
  state: 'beaten' | 'now' | 'later';
}

/** Whoever waits at a court right now. */
export interface StoryNow {
  index: number;
  king: King;
  name: string;
  face: string;
  prize: string;
  /** Where they wait. */
  x: number;
  z: number;
  /** Only to play them once more. */
  again: boolean;
}

interface Line {
  text: string;
  /** Something to tap, and what it does. */
  offers?: [words: string, go: () => void];
}

/** On foot, or once the GPS has led there, whoever waits is close from here (m). Driving past, it has to be closer. */
const THERE = 80;
const PASSING = 45;
/** "Follow the blue line" has been read by then (s). */
const READ = 9;
/** Somebody who comes back to the game hears where they were in the story after this long (s). */
const WELCOME = 5;
/** Stopped, more or less (m/s). */
const STOPPED = 1.5;

/**
 * Keeps the story in sight: a pill with whoever comes next and how far away they are, a card with everybody in it and a
 * ride there, a light in the sky over their court, and a line at a time that says what to do on the way.
 */
export class StoryGuide {
  private readonly beacon: StoryBeacon;
  // The pill
  private readonly face = h('span', { class: 'story-face' });
  private readonly who = h('b', {});
  private readonly where = h('span', {});
  private readonly pill = h('button', { class: 'story-pill hidden', title: 'King of the Courts', on: { click: () => (this.card ? this.close() : this.open()) } }, this.face, h('span', { class: 'story-words' }, this.who, this.where));
  // What to do now
  private readonly text = h('span', { class: 'coach-text' });
  private readonly offer = h('button', { class: 'ph-btn main hidden', on: { click: () => this.line?.offers?.[1]() } });
  private readonly coach = h(
    'section',
    { class: 'hud-card coach hidden', aria: { live: 'polite', label: 'King of the Courts' } },
    this.text,
    this.offer,
    h('button', { class: 'next-close', aria: { label: 'Close' }, on: { click: () => (this.hushed = this.now?.index ?? null) } }, '×')
  );
  private card: HTMLElement | null = null;
  private line: Line | null = null;
  private now: StoryNow | null = null;
  /** They do not want to be told about this one. */
  private hushed: number | null = null;
  /** The GPS leads there, or has. */
  private led = false;
  private leading = 0;
  private sinceLook = 9;
  /** Seconds until the welcome, or null when there is none. */
  private welcome: number | null;

  constructor(
    private readonly ctx: GameContext,
    private readonly park: ParkFeature,
    private readonly faces: () => readonly StoryFace[],
    /** Sets the GPS to one of them, and has the car drive there if it should. */
    private readonly goTo: (index: number, autopilot: boolean) => void
  ) {
    this.beacon = new StoryBeacon(ctx.scene);
    ctx.hud.add('side', 14, this.pill);
    ctx.hud.add('cards', 11, this.coach);
    const { intro, tutorial } = ctx.profile.me;
    this.welcome = intro === 'done' && tutorial !== 'todo' && !ctx.bench ? WELCOME : null;
  }

  /** `calm`: nothing else is on the screen that wants an answer. */
  public update(dt: number, now: StoryNow | null, calm: boolean): void {
    const { ctx, park } = this;
    if (now?.index !== this.now?.index || now?.again !== this.now?.again) this.change(now);
    this.now = now;
    const shown = now !== null && park.stage === 'away' && !ctx.racing();
    const { x, z } = ctx.focus();
    const far = now ? Math.hypot(now.x - x, now.z - z) : Infinity;
    this.pill.classList.toggle('hidden', !shown || now.again);
    this.beacon.put(shown ? { x: now.x, y: ctx.world.getWalkSurfaceY(now.x, now.z), z: now.z } : null);
    this.beacon.update(dt, ctx.camera);
    if (!shown || !calm) {
      if (!shown) this.close();
      return this.say(null);
    }
    if (this.welcome !== null && ctx.hud.visible && !now.again && (this.welcome -= dt) <= 0) {
      this.welcome = null;
      if (far > THERE) this.open();
    }
    const place = ctx.gps.place();
    const heading = place !== null && Math.hypot(place.x - now.king.stop.x, place.z - now.king.stop.z) < 1;
    if (heading) this.led = true;
    this.leading = heading ? this.leading + dt : 0;
    if ((this.sinceLook += dt) > 0.4) {
      this.sinceLook = 0;
      setText(this.where, heading ? `${sayDistance(ctx.gps.state().left)} to go` : `${sayDistance(far)} away`);
    }
    this.say(this.card || this.hushed === now.index ? null : this.next(now, far, heading));
  }

  /** What to do right now, or null when they know. */
  private next({ name, king }: StoryNow, far: number, heading: boolean): Line | null {
    const { ctx } = this;
    const { touch, gps, car } = ctx;
    const { on } = ctx.focus();
    const there = far < (this.led ? THERE : PASSING);
    const them = king.team ? 'them' : name;
    const [is, waits] = king.team ? ['are', 'wait'] : ['is', 'waits'];
    if (on === 'foot') {
      if (there) return { text: far > 26 ? `${name} ${is} on the court over there. Walk over.` : `Step on the light to play ${them}.` };
      return heading ? { text: `${name} ${waits} at ${king.stop.name}. ${touch ? 'Get in your car.' : 'Press E to get in your car.'}`, offers: ['Get in', () => ctx.setOnFoot(false)] } : null;
    }
    if (on !== 'car') return null;
    if (there) {
      if (Math.abs(car.speed) > STOPPED) return { text: `${name} ${is} at this court. Stop here.` };
      return { text: `${name} ${is} right here. ${touch ? 'Get out and play.' : 'Press E to get out.'}`, offers: ['Get out', () => ctx.setOnFoot(true)] };
    }
    if (!heading || this.leading > READ) return null;
    if (gps.onAutopilot()) return { text: `The Autopilot is taking you to ${name}. Steer or brake to take over.` };
    return { text: `Follow the blue line to ${name}, or ${touch ? 'tap Autopilot' : 'press P for the Autopilot'}.` };
  }

  private say(line: Line | null): void {
    this.line = line;
    this.coach.classList.toggle('hidden', !line);
    if (!line) return;
    setText(this.text, line.text);
    setText(this.offer, line.offers?.[0] ?? '');
    this.offer.classList.toggle('hidden', !line.offers);
  }

  private change(now: StoryNow | null): void {
    this.close();
    this.led = false;
    this.leading = 0;
    this.sinceLook = 9;
    this.hushed = null;
    if (!now) return;
    this.face.style.backgroundImage = `url("${now.face}")`;
    setText(this.who, `Next: ${now.king.team ? '3 on 3' : now.name}`);
    this.pill.setAttribute('aria-label', `King of the Courts. Next: ${now.name}`);
    // Somebody new: it catches the eye once
    this.pill.classList.remove('fresh');
    void this.pill.offsetWidth;
    this.pill.classList.add('fresh');
  }

  /** Everybody in the story, who is next, and a ride there. */
  public open(): void {
    const { now, ctx } = this;
    if (!now) return;
    this.close();
    const faces = this.faces();
    const beaten = faces.filter(({ state }) => state === 'beaten').length;
    const { x, z } = ctx.focus();
    const far = Math.hypot(now.x - x, now.z - z);
    const drive = (autopilot: boolean) => () => {
      const why = ctx.whyStay();
      if (why) return ctx.toast(why, 2.6);
      this.close();
      this.hushed = null;
      this.leading = 0;
      ctx.setOnFoot(false);
      this.goTo(now.index, autopilot);
    };
    const { king } = now;
    this.card = h(
      'section',
      { class: 'hud-card next-up story-card', aria: { label: 'King of the Courts' } },
      h('header', {}, h('span', {}, 'King of the Courts ', h('small', {}, `${beaten} of ${faces.length} beaten`)), h('button', { class: 'next-close', aria: { label: 'Close' }, on: { click: () => this.close() } }, '×')),
      h('div', { class: 'story-row' }, ...faces.map(({ name, face, state }) => h('span', { class: `story-step ${state}`, title: name }, h('i', { style: `background-image: url("${face}")` }), h('span', {}, state === 'beaten' ? '✓' : name)))),
      h('p', {}, h('b', {}, `Next: ${now.name}`), ` ${king.team ? 'Three on three.' : `${king.plays}.`} First to ${king.target} for ${now.prize}, at ${king.stop.name}.`),
      far > THERE && h('div', { class: 'story-go' }, h('button', { class: 'ph-btn main', on: { click: drive(true) } }, 'Drive me there'), h('button', { class: 'ph-btn', on: { click: drive(false) } }, 'I’ll drive'))
    );
    ctx.hud.add('cards', 12, this.card);
    this.pill.classList.add('active');
  }

  public close(): void {
    this.card?.remove();
    this.card = null;
    this.pill.classList.remove('active');
  }
}

/** "$5,000 and a Toyota Supra" */
export const prizeOf = ({ pays }: King, gives: string | undefined): string => `${dollars(pays)}${gives ? ` and a ${gives}` : ''}`;
