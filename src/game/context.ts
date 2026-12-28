import type * as THREE from 'three';
import type { RoomClient } from '../net/room';
import type { RoomSky } from '../net/sky';
import type { WeatherNow } from '../net/weather';
import type { Account } from './account';
import type { DrivingAudio } from './audio';
import type { CarController } from './carController';
import type { CityWorld, TimeOfDay } from './cityBuilder';
import type { mountGps } from './gps';
import type { Hud } from './hud';
import type { InputManager } from './inputManager';
import type { NpcSystem } from './npcs';
import type { OtherPlayers } from './otherPlayers';
import type { Phone } from './phone';
import type { PlayerOnFoot } from './playerOnFoot';
import type { ProfileStore } from './profile';
import type { Sport, SportEngine } from './sportMatch';
import type { TennisEngine } from './tennisEngine';
import type { TrafficSystem } from './traffic';
import type { WeatherMode } from './weather';

/** A part of the game that main.ts starts once and then calls every frame. */
export interface Feature {
  /** `elapsed` is the game's own clock: seconds played, without the time the page was hidden. */
  update(dt: number, elapsed: number): void;
}

/** Where the player is, however they are getting around. */
export interface Focus {
  x: number;
  y: number;
  z: number;
  heading: number;
  /** 'passenger' is riding along in a friend's car. */
  on: 'car' | 'foot' | 'train' | 'passenger';
}

/** The time of day and the weather. Everyone in a room has the same. */
export interface Sky {
  readonly time: TimeOfDay;
  /** The hour on the clock when somebody set it, or null for one of the three looks made by hand. */
  readonly hour: number | null;
  readonly weather: WeatherMode;
  /** All about the weather while it is the real one in Revere, or null when somebody picked it. */
  readonly real: WeatherNow | null;
  set(sky: Omit<RoomSky, 'real'> & Partial<RoomSky>): void;
  /** Hears about changes the player made, and about news of the real weather, not about those made with set(). */
  onPick(hear: (sky: RoomSky, how: 'pick' | 'real') => void): void;
}

/** What the parts of the game share. main.ts puts it together. */
export interface GameContext {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly world: CityWorld;
  readonly car: CarController;
  readonly player: PlayerOnFoot;
  readonly tennis: TennisEngine;
  /** For games at the courts. The same objects as `player` and `tennis`. */
  readonly sports: Readonly<Record<Sport, SportEngine>>;
  readonly traffic: TrafficSystem;
  readonly npcs: NpcSystem;
  readonly audio: DrivingAudio;
  readonly input: InputManager;
  readonly gps: ReturnType<typeof mountGps>;
  readonly profile: ProfileStore;
  /** Keeps the profile on the server, for whoever has picked a PIN. */
  readonly account: Account;
  readonly room: RoomClient;
  readonly others: OtherPlayers;
  readonly phone: Phone;
  readonly hud: Hud;
  readonly dots: MapDots;
  readonly sky: Sky;
  readonly touch: boolean;
  /** Opened with ?bench=1 by a test. */
  readonly bench: boolean;

  focus(): Readonly<Focus>;
  /** Seconds, the same for everyone in the room, so that lights and traffic agree. Alone, the game's own clock. */
  clock(): number;
  toast(message: string, seconds?: number): void;
  /** Puts the player in their car somewhere else. */
  jumpTo(place: { x: number; z: number; heading: number }): void;
  /** Gets out of the car, or back into it. Does nothing if that is already so. */
  setOnFoot(onFoot: boolean): void;
  /** While `why` is set, the Jump list, the race and the Garage only say why not. Null allows them again. */
  blockJump(why: string | null): void;
  /** Why the player cannot be moved or change vehicles right now, in words for them: the train, a race, or blockJump(). Null when they can. */
  whyStay(): string | null;
  /** Hears when the player is moved somewhere else all at once: Jump, a race, or jumpTo(). */
  onJump(hear: () => void): void;
  /** The timed race around the city is on. */
  racing(): boolean;
  /** Gets something ready to be drawn, a little at a time, so that adding it to the scene causes no pause. */
  prepare(root: THREE.Object3D): Promise<void>;
}

/** Something to show on the small map and the GPS map. */
export interface MapDot {
  x: number;
  z: number;
  color: string;
  /** Written next to it on the GPS map. */
  label?: string;
  /** Points an arrow this way instead of drawing a dot. */
  heading?: number;
  /** Shown at the rim of the small map, in the right direction, while it is further away than the map reaches. */
  rim?: boolean;
}

export class MapDots {
  private readonly dots = new Map<string, MapDot>();

  /** Adds, moves or, with null, removes a dot. */
  public set(id: string, dot: MapDot | null): void {
    if (dot) this.dots.set(id, dot);
    else this.dots.delete(id);
  }

  public list(): Iterable<MapDot> {
    return this.dots.values();
  }
}
