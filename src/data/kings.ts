import type { CarModelId } from '../game/carModels';
import { inWords, type PlayStyle, type Sides } from '../game/sportMatch';
import type { LookChoice } from '../net/protocol';
import { COURT_STOPS } from './courts';
import type { GunId } from './guns';
import { MONEY } from './money';

/** Somebody who plays basketball in the story. They are made up. */
export interface Hooper {
  name: string;
  /** The second one is for players who look like the first. */
  looks: readonly [LookChoice, LookChoice];
  /** Meters, for those who are not as tall as people who look like them. */
  height?: number;
  /** What they are good at, in a few words and for the bot (hoopsBot.ts). */
  plays: string;
  style: PlayStyle;
  /** How good they are at first. */
  level: number;
}

/** A text message. It is from whoever is to be beaten, unless it says otherwise. */
export interface Text {
  from?: Hooper;
  says: string;
}

/** One of the games of the story. */
export interface King extends Hooper {
  /** Their basketball court, by its id in courts.ts. */
  court: string;
  /** What people call the place, and where the GPS goes. */
  stop: { name: string; x: number; z: number };
  /** Points to win. */
  target: number;
  /** How much easier it gets with every game they win. */
  easier: number;
  /** What beating them for the first time pays, and what they hand over on top of it. */
  pays: number;
  gives?: CarModelId;
  /** A gun of theirs, for the Armory. */
  arms?: GunId;
  /** Three on three: who plays with the player, and who with them. */
  team?: Sides<Hooper>;
  /** A message as soon as the one before is beaten, where that is not said already. */
  text?: string;
  /** Messages while the player is on the way to them, the last one when they are nearly there. */
  texts: readonly Text[];
  /** The only one when they are played again. */
  back: string;
  /** Face to face, one after the other. */
  hello: readonly string[];
  /** After they have won, one after the other. */
  won: readonly string[];
  /** After they have lost. It says where to go next. */
  lost: string;
}

/** Whoever is to be beaten in one of the games, in words. */
export const kingName = ({ name, team }: King): string => inWords([name, ...(team?.partners ?? []).map((who) => who.name)]);

const at = (court: string, name: string): Pick<King, 'court' | 'stop'> => {
  const [x, z] = COURT_STOPS[court];
  return { court, stop: { name, x, z } };
};

const JASON: Hooper = {
  name: 'Jason',
  looks: [{ person: 'ped_m5' }, { person: 'ped_m5', shirt: '#2b4a78' }],
  plays: 'Takes the craziest shots in Revere',
  style: { threes: 1, midrange: 0.9, drives: -0.4, outside: 0.6, trigger: 0.75, wild: 0.85 },
  level: -0.1,
};

const MICHAEL: Hooper = {
  name: 'Michael',
  looks: [{ person: 'ped_m2' }, { person: 'ped_m2', shirt: '#7a2430' }],
  height: 2.03,
  plays: 'Tall, locks you up, hits from midrange',
  style: { defense: 0.35, midrange: 0.3, threes: -0.5, handles: 0.15, outside: 0, trigger: 0.6 },
  level: -0.15,
};

const CRIS: Hooper = {
  name: 'Cris',
  looks: [{ person: 'ped_m7' }, { person: 'ped_m7', shirt: '#5b3a2e' }],
  plays: 'Blocks everything, rains threes',
  style: { defense: 0.35, blocks: 1, threes: 0.35, drives: -0.3, outside: 0.85, trigger: 0.65 },
  level: 0.03,
};

const WILLIAM: Hooper = {
  name: 'William',
  looks: [{ person: 'ped_m4', shirt: '#a8442f' }, { person: 'ped_m4', shirt: '#3c5a80' }],
  height: 1.88,
  plays: 'Strong, goes right through you',
  style: { drives: 0.8, handles: 0.3, defense: -0.3, outside: 0, trigger: 0.05, strong: true },
  level: -0.15,
};

const SOCK: Hooper = {
  name: 'Sock',
  looks: [{ person: 'ped_m6' }, { person: 'ped_m8' }],
  height: 1.71,
  plays: 'Small, shifty, does everything',
  style: { handles: 0.8, drives: 0.22, midrange: 0.1, defense: 0.08, outside: 0.35, trigger: 0.25 },
  level: 0.48,
};

/**
 * King of the Courts: five players at five courts, each to be beaten one on one before the next one bothers to show
 * up, and then a game of three on three for everything. Jason is the first game of all, in which new players learn to
 * drive and to shoot (src/game/tutorial.ts). The others wait for whoever has beaten him (src/game/kings.ts).
 */
export const KINGS: readonly King[] = [
  {
    ...JASON,
    ...at('hill-park-east', 'Hill Park'),
    target: 5,
    easier: 0.25,
    pays: MONEY.tutorial,
    arms: 'pistol',
    texts: [{ says: "Beat me at Hill Park and I'll give you $1,000." }, { says: 'You coming, or did you stop for a roast beef?' }, { says: "I see you. Hurry up, I'm getting hot." }],
    back: 'Again? Bring snacks this time.',
    hello: ['You really came. Bold.', "One on one, right now. I'll try not to embarrass you."],
    won: ['Too easy. I stopped watching them go in.', 'Closer. I almost had to run.', 'My knee is acting up. Go now, while it hurts.', "I skipped lunch. You didn't hear that from me."],
    lost: "Beginner's luck. Michael's at Susan B. He won't be this nice.",
  },
  {
    ...MICHAEL,
    ...at('whelan-sba-park', 'Susan B. Anthony'),
    target: 5,
    easier: 0.15,
    pays: 2000,
    gives: 'yangwangu9',
    texts: [{ says: 'Jason says you got lucky. He says that about everybody.' }, { says: "Hope you have a jump shot. You're not getting inside." }, { says: "Warm up in the car. I'm not waiting." }],
    back: 'You got me once. Not twice.',
    hello: ['Jason sent you? Jason sends everybody.'],
    won: ['Told you nothing. Learned nothing.'],
    lost: "Huh. Take my BYD, I never fit in it anyway. Cris is next. Don't let him shoot.",
  },
  {
    ...CRIS,
    ...at('central-broadway', 'Lincoln School'),
    target: 7,
    easier: 0.12,
    pays: 3000,
    texts: [{ says: 'Michael told you not to let me shoot. Good luck with that.' }, { says: "I've hit nine in a row waiting for you." }, { says: 'Almost here? Hope you play defense.' }],
    back: 'I knew you would write. Still open. Always open.',
    hello: ['I called this one before you parked.'],
    won: ["I wasn't even looking at the rim."],
    lost: 'Fine, you run West Revere. William runs the other side.',
  },
  {
    ...WILLIAM,
    ...at('garfield-school', 'Garfield School'),
    target: 7,
    easier: 0.22,
    pays: 4000,
    texts: [{ says: 'Who gave you my number? Cris. Of course.' }, { says: "I'm coming right at you. Every play." }, { says: "Get loose. It's going to be physical." }],
    back: 'Good. I owe you one.',
    hello: ["Never heard of you. That's not a good sign."],
    won: ['Long ride home, huh?'],
    lost: "Okay. I'm texting Sock. Don't be late.",
  },
  {
    ...SOCK,
    ...at('gibson-park', 'Gibson Park'),
    target: 11,
    easier: 0.2,
    pays: 5000,
    texts: [{ says: 'So you beat William. Now you get me.' }, { says: "Tip: don't watch the ball. Don't watch my feet either." }, { says: "I'm at Gibson. Watch your ankles." }],
    back: "You got the Supra. You're not getting another win.",
    gives: 'supra',
    hello: ["Everybody asks about the name. Win, and I'll tell you."],
    won: ['Still a secret.'],
    lost: 'Take the keys. The name? Lost one in fourth grade. Never lived it down.',
  },
  {
    ...CRIS,
    level: 0.28,
    team: {
      mates: [{ ...JASON, level: 0.45 }, { ...SOCK, level: 0.5 }],
      partners: [{ ...MICHAEL, name: 'Mike', level: 0.1 }, { ...WILLIAM, name: 'Will', level: 0.2 }],
    },
    ...at('gibson-park', 'Gibson Park'),
    target: 11,
    easier: 0.15,
    pays: 10000,
    texts: [{ from: JASON, says: "You, me and Sock. They're in trouble." }, { from: MICHAEL, says: 'You beat us one by one. Try all three.' }, { from: WILLIAM, says: "We're all here. You're the one who's late." }],
    back: 'Same teams. We win this one.',
    text: 'Cris, Mike and Will want another one. Three on three: you, me and Jason.',
    hello: ['Mike says you got lucky. Three times.', 'Three on three. You get Jason and Sock. Good luck with that.'],
    won: ['Told you. Lucky.', "Pass them the ball next time. Actually, don't."],
    lost: 'All right, all right. The courts are yours. All three of you.',
  },
];
