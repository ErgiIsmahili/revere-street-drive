import { GUNS, gunInfo, type GunId } from '../data/guns';
import { KINGS } from '../data/kings';
import { isMedal, type MedalCase } from '../data/raceMedals';
import { TUNES, type Tunes, canTune } from '../data/tuning';
import { STARTERS, VEHICLES, vehicleInfo } from '../data/vehicles';
import { cleanName, type LookChoice, type PlayerCard, type PlayerId, type VehicleChoice } from '../net/protocol';
import type { CarModelId } from './carModels';
import { DEFAULT_LOOK, cleanLook } from './looks';
import { readChoice, saveChoice } from './savedChoice';

/** Where money comes from and goes to. */
export type MoneyReason = 'tutorial' | 'ride' | 'tip' | 'dispatch' | 'bot' | 'bet' | 'race' | 'car' | 'paint' | 'tune' | 'gun' | 'refund' | 'test';

export interface DispatchRecord {
  busts: number;
  earned: number;
  bestStreak: number;
}

export interface CourtRecord {
  won: number;
  lost: number;
  streak: number;
  bestStreak: number;
  /** Of the games won, those against other players. The rest were against the bot. */
  friends: number;
}

/** A player's save. All money is in-game credit: it is never sold for real money or paid out as it. */
export interface Profile {
  /** Others see it. */
  readonly id: PlayerId;
  /** Proves to the room server that this is the same player. Never sent to other players. */
  readonly key: string;
  name: string;
  look: LookChoice;
  /** Whole dollars, never below 0. */
  cash: number;
  owned: CarModelId[];
  /** What they drive, and the color it is in. */
  vehicle: VehicleChoice & { car: CarModelId };
  /** Paid colors. They stay on a vehicle until its next paint job, whatever else is driven meanwhile. */
  paints: Partial<Record<CarModelId, number>>;
  /** How many steps their vehicles are tuned. Those without any are not in it. */
  tunes: Tunes;
  /** Their guns, in the order of the Armory, and the one they take out. Null while they have none. */
  guns: GunId[];
  gun: GunId | null;
  /** Where they left off, or null to start on Shawmut Street. */
  spot: { x: number; z: number; heading: number } | null;
  /** 'new' until they have made a character. */
  intro: 'new' | 'made' | 'done';
  tutorial: 'todo' | 'done' | 'skipped';
  /** How many of those in kings.ts they have beaten, one after the other. */
  kings: number;
  rides: { count: number; earned: number };
  dispatch: DispatchRecord;
  hoops: CourtRecord;
  tennis: CourtRecord;
  /** The best medal they have won on each race course. */
  medals: MedalCase;
}

/** What may be changed directly. Money, vehicles, their colors and tuning, and guns go through earn(), spend(), unlock(), paint(), tune() and arm(). */
export type ProfileChange = Partial<
  Pick<Profile, 'name' | 'look' | 'vehicle' | 'gun' | 'spot' | 'intro' | 'tutorial' | 'kings' | 'rides' | 'dispatch' | 'hoops' | 'tennis' | 'medals'>
>;

export interface ProfileNews {
  profile: Readonly<Profile>;
  /** What changed. */
  changed: ReadonlySet<keyof Profile>;
  /** Set when money moved: how much, and why. */
  money?: { amount: number; why: MoneyReason };
}

const SAVE_KEY = 'revere_player';
/** Far more than anyone can earn. Keeps a damaged save from breaking the numbers on screen. */
const MOST_CASH = 99_999_999;

const LETTERS = 'abcdefghijkmnpqrstuvwxyz23456789';
function randomId(length: number): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => LETTERS[b % LETTERS.length]).join('');
}

const whole = (n: unknown, most = MOST_CASH): number =>
  typeof n === 'number' && Number.isFinite(n) ? Math.min(most, Math.max(0, Math.round(n))) : 0;

const color = (n: unknown): number | null => (Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 0xffffff ? (n as number) : null);

function record(from: unknown): CourtRecord {
  const r = (from ?? {}) as Partial<CourtRecord>;
  const won = whole(r.won);
  return { won, lost: whole(r.lost), streak: whole(r.streak), bestStreak: whole(r.bestStreak), friends: whole(r.friends, won) };
}

function medals(from: unknown): MedalCase {
  const won = from && typeof from === 'object' ? Object.entries(from) : [];
  // Also those of courses this version does not know, up to a point
  return Object.fromEntries(won.filter(([course, medal]) => /^[a-z]+(-[a-z]+)*$/.test(course) && course.length <= 24 && isMedal(medal)).slice(0, 40));
}

/** Reads a save from any version of the game, or from another device, and repairs what is missing or wrong. */
export function readProfile(from: unknown): Profile {
  const p = (from && typeof from === 'object' ? from : {}) as Partial<Profile>;
  const id = typeof p.id === 'string' && /^[a-z2-9]{8,24}$/.test(p.id) ? p.id : randomId(10);
  const key = typeof p.key === 'string' && /^[a-z2-9]{16,64}$/.test(p.key) ? p.key : randomId(32);
  const tutorial = p.tutorial === 'done' || p.tutorial === 'skipped' ? p.tutorial : 'todo';
  // Whoever finished the tutorial before there was more to it has beaten the first one
  const kings = tutorial === 'todo' ? 0 : Math.max(tutorial === 'done' ? 1 : 0, whole(p.kings, KINGS.length));
  const known = new Set<CarModelId>(STARTERS);
  if (Array.isArray(p.owned)) for (const car of p.owned) if (vehicleInfo(car)) known.add(car);
  for (const { gives } of KINGS.slice(0, kings)) if (gives) known.add(gives); // what has been won stays
  const owned = VEHICLES.map((v) => v.id).filter((car) => known.has(car));
  const car = p.vehicle && owned.includes(p.vehicle.car) ? p.vehicle.car : STARTERS[0];
  const paints: Profile['paints'] = {};
  for (const id of owned) {
    const paid = color(p.paints?.[id]);
    if (paid !== null) paints[id] = paid;
  }
  const tunes: Partial<Record<CarModelId, number>> = {};
  for (const id of owned) {
    const steps = whole(p.tunes?.[id], TUNES);
    if (steps && canTune(id)) tunes[id] = steps;
  }
  const armed = new Set<GunId>();
  if (Array.isArray(p.guns)) for (const gun of p.guns) if (gunInfo(gun)) armed.add(gun);
  // Also for those who have beaten him before he had one to give
  for (const { arms } of KINGS.slice(0, kings)) if (arms) armed.add(arms);
  const guns = GUNS.map((g) => g.id).filter((gun) => armed.has(gun));
  const s = p.spot;
  const spot = s && [s.x, s.z, s.heading].every((n) => Number.isFinite(n)) ? { x: s.x, z: s.z, heading: s.heading } : null;
  return {
    id,
    key,
    name: cleanName(p.name),
    look: p.look ? cleanLook(p.look) : DEFAULT_LOOK,
    cash: whole(p.cash),
    owned,
    vehicle: { car, paint: paints[car] ?? null },
    paints,
    tunes,
    guns,
    gun: p.gun && guns.includes(p.gun) ? p.gun : (guns[0] ?? null),
    spot,
    intro: p.intro === 'made' || p.intro === 'done' ? p.intro : 'new',
    tutorial,
    kings,
    rides: { count: whole(p.rides?.count), earned: whole(p.rides?.earned) },
    dispatch: {
      busts: whole(p.dispatch?.busts),
      earned: whole(p.dispatch?.earned),
      bestStreak: whole(p.dispatch?.bestStreak, whole(p.dispatch?.busts)),
    },
    hoops: record(p.hoops),
    tennis: record(p.tennis),
    medals: medals(p.medals),
  };
}

/** The player's save: who they are, what they own, and where they left off. Kept on this device, and by account.ts on the server too. */
export class ProfileStore {
  private profile: Profile;
  /** What they drive of their own, also while they are in a car taken off the street. */
  private ownCar: CarModelId;
  private readonly ears = new Set<(news: ProfileNews) => void>();
  private saving = 0;
  private closed = false;

  /** `temporary` starts from scratch and saves nothing, for tests. */
  constructor(private readonly temporary = false) {
    let saved: unknown = null;
    if (!temporary) {
      try {
        saved = JSON.parse(readChoice(SAVE_KEY) ?? 'null');
      } catch {
        // Damaged: start again
      }
    }
    this.profile = readProfile(saved);
    this.ownCar = this.profile.vehicle.car;
    // A phone may close the page without a word, but it hides it first
    window.addEventListener('pagehide', () => this.write());
    document.addEventListener('visibilitychange', () => document.hidden && this.write());
  }

  public get me(): Readonly<Profile> {
    return this.profile;
  }

  /** The vehicle of theirs they drove last. A car taken off the street is only borrowed, so the next visit starts in this one. */
  public get own(): CarModelId {
    return this.ownCar;
  }

  /** What is kept of all this. The car taken off the street stays behind. */
  public save(): Profile {
    return { ...this.profile, vehicle: { car: this.ownCar, paint: this.paintOf(this.ownCar) } };
  }

  /** What other players see. */
  public card(): PlayerCard {
    const { id, name, look, vehicle, hoops, tennis } = this.profile;
    return { id, name, look, vehicle, park: { won: hoops.won + tennis.won, streak: Math.max(hoops.streak, tennis.streak) } };
  }

  public change(what: ProfileChange): void {
    const next = { ...this.profile, ...what };
    if (what.name !== undefined) next.name = cleanName(what.name);
    if (what.look) next.look = cleanLook(what.look);
    // Only a vehicle of theirs, in the color they paid for
    if (what.vehicle) next.vehicle = this.owns(what.vehicle.car) ? { ...what.vehicle, paint: what.vehicle.street ? what.vehicle.paint : this.paintOf(what.vehicle.car) } : this.profile.vehicle;
    // Only a gun of theirs
    if (what.gun !== undefined && !(what.gun && this.has(what.gun))) next.gun = this.profile.gun;
    this.set(next, Object.keys(what) as (keyof Profile)[]);
  }

  public earn(amount: number, why: MoneyReason): void {
    const sum = whole(amount);
    if (sum > 0) this.set({ ...this.profile, cash: whole(this.profile.cash + sum) }, ['cash'], { amount: sum, why });
  }

  /** Takes the money and says true, or changes nothing and says false when there is not enough, or when it is no amount at all. */
  public spend(amount: number, why: MoneyReason): boolean {
    if (!Number.isFinite(amount) || amount < 0) return false;
    const sum = whole(amount);
    if (sum > this.profile.cash) return false;
    if (sum > 0) this.set({ ...this.profile, cash: this.profile.cash - sum }, ['cash'], { amount: -sum, why });
    return true;
  }

  public owns(car: string): boolean {
    return (this.profile.owned as string[]).includes(car);
  }

  /** Adds a vehicle to the Garage. Paying for it is up to the caller. */
  public unlock(car: CarModelId): void {
    if (this.owns(car) || !vehicleInfo(car)) return;
    const owned = VEHICLES.map((v) => v.id).filter((id) => id === car || this.owns(id));
    this.set({ ...this.profile, owned }, ['owned']);
  }

  /** The color a vehicle of theirs was last given, or null for its own. */
  public paintOf(car: CarModelId): number | null {
    return this.profile.paints[car] ?? null;
  }

  /** Gives a vehicle of theirs another color, or with null its own. Paying for it is up to the caller. */
  public paint(car: CarModelId, hex: number | null): void {
    if (!this.owns(car)) return;
    const paints = { ...this.profile.paints };
    const paint = color(hex);
    if (paint === null) delete paints[car];
    else paints[car] = paint;
    const { vehicle } = this.profile;
    if (vehicle.car === car) this.set({ ...this.profile, paints, vehicle: { ...vehicle, paint } }, ['paints', 'vehicle']);
    else this.set({ ...this.profile, paints }, ['paints']);
  }

  /** How many steps a vehicle of theirs is tuned. */
  public tuneOf(car: CarModelId): number {
    return this.profile.tunes[car] ?? 0;
  }

  /** Tunes a vehicle of theirs one step further, if there is one. Paying for it is up to the caller. */
  public tune(car: CarModelId): void {
    const steps = this.tuneOf(car) + 1;
    if (this.owns(car) && canTune(car) && steps <= TUNES) this.set({ ...this.profile, tunes: { ...this.profile.tunes, [car]: steps } }, ['tunes']);
  }

  public has(gun: GunId): boolean {
    return this.profile.guns.includes(gun);
  }

  /** Adds a gun to the Armory, which they take out from now on. Paying for it is up to the caller. */
  public arm(gun: GunId): void {
    if (this.has(gun) || !gunInfo(gun)) return;
    this.set({ ...this.profile, guns: GUNS.map((g) => g.id).filter((id) => id === gun || this.has(id)), gun }, ['guns', 'gun']);
  }

  /** Puts a save from another device, or from the server, in place of this one. */
  public replace(save: unknown): void {
    const next = readProfile(save);
    const same = (key: keyof Profile): boolean => JSON.stringify(next[key]) === JSON.stringify(this.profile[key]);
    this.set(next, (Object.keys(next) as (keyof Profile)[]).filter((key) => !same(key)));
  }

  /**
   * Writes the save, and takes no more changes: the page is about to load again with it. Until it does the game goes on,
   * and would note down where the car is now.
   */
  public close(): void {
    this.write();
    this.closed = true;
  }

  /** Calls `hear` after every change. Returns a function that stops it. */
  public on(hear: (news: ProfileNews) => void): () => void {
    this.ears.add(hear);
    return () => this.ears.delete(hear);
  }

  private set(next: Profile, changed: (keyof Profile)[], money?: ProfileNews['money']): void {
    if (this.closed) return;
    this.profile = next;
    if (!next.vehicle.street) this.ownCar = next.vehicle.car;
    // Money and what it bought is written at once. The rest can wait a moment, since it may change many times a second
    if (money || changed.includes('owned') || changed.includes('paints') || changed.includes('tunes') || changed.includes('guns')) this.write();
    else this.saving ||= window.setTimeout(() => this.write(), 800);
    const news: ProfileNews = { profile: next, changed: new Set(changed), money };
    for (const hear of [...this.ears]) hear(news);
  }

  private write(): void {
    window.clearTimeout(this.saving);
    this.saving = 0;
    if (this.temporary || this.closed) return;
    saveChoice(SAVE_KEY, JSON.stringify(this.save()));
  }
}
