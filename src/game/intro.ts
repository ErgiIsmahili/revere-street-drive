import { snapToNearestRoad, getDistrictName } from '../data/revereCity';
import { readCode, type LookChoice } from '../net/protocol';
import { inWords, signIn, watchAccount } from './accountCards';
import { chooseCharacter, type CharacterChoice, type Keeper } from './characterScreen';
import { CharacterStage, type Studio } from './characterStage';
import type { Feature, GameContext } from './context';
import { hurryHumanAssets } from './humanCharacter';
import { CHARACTERS, DEFAULT_LOOK } from './looks';
import { mountPlayerApp } from './playerApp';
import { forgetChoice } from './savedChoice';
import type { Spot } from './stagePlace';
import { mountTestPage } from './testPage';

export interface Intro extends Feature {
  /**
   * Shown over the game once it has loaded: a new player makes a character, others carry on. Settles when they
   * play, with a line to greet them with, or null when there is nothing to say.
   */
  welcome(): Promise<string | null>;
}

/** The time of day the player chose. The loading film reads it too. */
const TIME_KEY = 'revere_time';
/** Best scores, which belong to the player as much as their save does. */
const BESTS = ['revere_race_best', 'revere_hoops_best', 'revere_tennis_best_rally'];
/** Seconds the picture holds still while the loading film fades into it. */
const FILM_FADES = 0.7;
/** On Shawmut Street the picture is composed by hand: the front of the car and the street behind the person, no pole over their head. */
const FIRST_SPOT: Spot = { ahead: 3.5, left: 1.6, toCamera: 0.31 };

/** The street they are on, or the part of town when they are off the streets. */
function placeName(x: number, z: number): string {
  const street = snapToNearestRoad(x, z);
  return street.distSq < 900 ? street.roadName : getDistrictName(x, z).split(' · ')[0];
}

export function mountIntro(ctx: GameContext, studio: Studio): Intro {
  const { profile, account, input, car, phone } = ctx;
  const stage = new CharacterStage(ctx, studio);
  const isNew = profile.me.intro === 'new';
  const room = ctx.room.available ? readCode(new URLSearchParams(window.location.search).get('room') ?? '') : null;
  // Friends who come in together should not all look the same, even if nobody touches anything
  const first: LookChoice = room ? { person: CHARACTERS[Math.floor(Math.random() * CHARACTERS.length)].person } : DEFAULT_LOOK;

  if (isNew) {
    // The rest of the game is still being prepared, so there is time to fetch who is seen first
    void hurryHumanAssets();
    stage.expect([first]);
  }

  const keeper = (asksPin: boolean): Keeper => ({
    signIn: asksPin ? (name) => void signIn(account, profile, name) : null,
    keep: async ({ name, look }: CharacterChoice, pin) => {
      const same = name === account.name;
      const reply = pin ? await account.make(name, pin, { look, intro: 'done' }) : account.name && !same ? await account.rename(name) : null;
      if (!reply || reply.ok) return null;
      const taken = reply.why === 'taken';
      const offline = reply.why === 'offline';
      if (offline && asksPin) return { offline, words: 'The server cannot be reached. Start without a PIN and add it later.' };
      return { taken, offline, words: taken && !asksPin ? `${name} is taken.` : inWords(reply, name, pin ?? '') };
    },
  });

  /** Shows the character screen where the player is, and puts them back exactly there. */
  const choose = async (from: Parameters<typeof chooseCharacter>[1], pause = 0, spot?: Spot): Promise<void> => {
    input.hold('intro', true);
    document.body.classList.add('close-up');
    stage.enter(from.look, pause, spot);
    const choice = await chooseCharacter(stage, from);
    if (choice) profile.change({ ...choice, intro: 'done' });
    await stage.leave(() => ctx.audio.playDoor());
    input.hold('intro', false);
    // By then the driving controls are there, and fade in together
    requestAnimationFrame(() => requestAnimationFrame(() => document.body.classList.remove('close-up')));
  };

  /** From scratch, as somebody new. An account stays as it is, unless it was erased before. */
  const startOver = (): void => {
    account.forget();
    profile.replace(null);
    for (const key of [TIME_KEY, ...BESTS]) forgetChoice(key);
    profile.close();
    window.location.reload();
  };
  const app = mountPlayerApp(ctx, {
    changeCharacter: () => {
      phone.close();
      void choose({ look: profile.me.look, name: profile.me.name, keeper: account.name ? keeper(false) : null });
    },
    startOver,
  });
  mountTestPage(ctx, startOver);
  watchAccount(ctx);

  return {
    update: (dt, elapsed) => {
      stage.update(dt);
      app.update(dt, elapsed);
    },
    welcome: async () => {
      if (!isNew) return `Welcome back, ${profile.me.name}. ${placeName(car.x, car.z)}.`;
      const line = room ? `Joining room ${room}` : undefined;
      await choose({ look: first, name: null, line, keeper: account.available ? keeper(true) : null }, FILM_FADES, FIRST_SPOT);
      return null;
    },
  };
}
