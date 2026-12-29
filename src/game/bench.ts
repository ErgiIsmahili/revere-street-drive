import * as THREE from 'three';
import type { GameContext } from './context';
import { parkCourts, type ParkCourt } from './parkSpots';
import type { Season } from './season';

export interface BenchSnapshot {
  startupMs: number;
  sampleCount: number;
  avgFps: number;
  onePercentLowFps: number;
  avgFrameMs: number;
  p99FrameMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  textures: number;
  programs: number;
  jsHeapMb: number | null;
  webglErrorCount: number;
  position: { x: number; z: number; heading: number; onFoot: boolean };
  quality?: string;
}

export interface BenchCameraPose {
  x: number;
  y?: number;
  z: number;
  yaw: number;
  pitch?: number;
  fov?: number;
  relativeY?: boolean;
  /** Leaves the player's car where it is, to take a picture of it. */
  keepCar?: boolean;
}

/** What the checks use of the GPS. */
export interface GpsControls {
  goTo: (stopId: string) => boolean;
  stop: () => void;
  open: () => void;
  close: () => void;
  toggleAutopilot: () => void;
  state: () => { place: string | null; left: number; autopilot: string | null; turns: string[]; open: boolean };
}

/** What happened while the game ran ahead without drawing. */
export interface FastForward {
  bumps: number;
  walls: number;
  parkedCars: number;
  /** Where the parked cars were brushed. */
  brushedAt: string[];
  topMph: number;
  driven: number;
}

export interface BenchHooks {
  teleportToLandmark: (id: string) => boolean;
  teleportTo: (x: number, z: number, heading?: number) => void;
  setCameraPose?: (pose: BenchCameraPose | null) => void;
  setHudVisible?: (visible: boolean) => void;
  setTimeOfDay: (t: 'day' | 'golden' | 'night') => void;
  setClock?: (hour: number) => void;
  setSeason?: (season: Season) => void;
  setWeather?: (weather: string) => void;
  setCameraMode: (c: string) => void;
  setQuality?: (q: string) => void;
  getQuality?: () => string;
  setCarModel?: (id: string) => void;
  enterOnFootAt: (x: number, z: number, heading?: number) => void;
  exitOnFoot: () => void;
  getPosition: () => { x: number; z: number; heading: number; onFoot: boolean };
  clothes?: () => 'kit' | 'street' | null;
  nearestParkedCar?: () => { x: number; z: number; name: string } | null;
  boardBlueLine?: (trainIdx?: number) => boolean;
  cycleBlueLineCam?: () => string;
  exitBlueLine?: () => void;
  getBlueLineRideState?: () => unknown;
  gps?: () => GpsControls;
  fastForward?: (seconds: number) => FastForward;
  step?: (seconds: number, dt?: number) => void;
  game?: () => GameContext;
  setDrawing?: (on: boolean, live?: boolean) => void;
}

export interface RevereBenchApi {
  enabled: boolean;
  ready: boolean;
  startupMs: number;
  resetSamples: () => void;
  getSnapshot: () => BenchSnapshot;
  teleportToLandmark: (id: string) => boolean;
  teleportTo: (x: number, z: number, heading?: number) => void;
  setCameraPose: (pose: BenchCameraPose | null) => void;
  setHudVisible: (visible: boolean) => void;
  setTimeOfDay: (t: 'day' | 'golden' | 'night') => void;
  /** The sky at an hour of the clock in Revere, 0 to 24. */
  setClock: (hour: number) => void;
  setSeason: (season: Season) => void;
  /** A kind of weather, or 'snowy' for snow on the ground under a clear sky. */
  setWeather: (weather: string) => void;
  setCameraMode: (c: string) => void;
  setQuality: (q: string) => void;
  setCarModel: (id: string) => void;
  enterOnFootAt: (x: number, z: number, heading?: number) => void;
  exitOnFoot: () => void;
  /** What the player has on. */
  clothes: () => 'kit' | 'street' | null;
  nearestParkedCar: () => { x: number; z: number; name: string } | null;
  boardBlueLine: (trainIdx?: number) => boolean;
  cycleBlueLineCam: () => string;
  exitBlueLine: () => void;
  getBlueLineRideState: () => unknown;
  gps: () => GpsControls | null;
  fastForward: (seconds: number) => FastForward | null;
  /** Runs the whole game ahead by so many seconds without drawing, much faster than in real time. */
  step: (seconds: number, dt?: number) => void;
  /** Everything the parts of the game share, to look at or change. */
  game: () => GameContext;
  /** Every basketball and tennis court, with the light where its games start. */
  courts: () => ParkCourt[];
  /** Stops the game and its pictures, or starts them again. With `live` only the pictures stop. step() works either way. */
  setDrawing: (on: boolean, live?: boolean) => void;
}

declare global {
  interface Window {
    __revereBench?: RevereBenchApi;
  }
}

export function isBenchMode(): boolean {
  try {
    const params = new URLSearchParams(window.location.search);
    return params.get('bench') === '1' || params.get('bench') === 'true';
  } catch {
    return false;
  }
}

export class BenchTelemetry {
  public readonly enabled: boolean;
  /** Off with `?errors=0`, because asking the graphics chip about errors skews timings. */
  public readonly looksForErrors: boolean;
  private readonly startPerfMs: number;
  private startupMs = 0;
  private firstFrameRecorded = false;
  private frameTimes: number[] = [];
  private readonly maxSamples = 180;
  private lastFrameMs = 0;
  private lastDrawCalls = 0;
  private lastTriangles = 0;
  private webglErrorCount = 0;
  private renderer: THREE.WebGLRenderer | null = null;
  private hooks: BenchHooks | null = null;

  constructor(startPerfMs: number) {
    this.enabled = isBenchMode();
    this.looksForErrors = this.enabled && new URLSearchParams(window.location.search).get('errors') !== '0';
    this.startPerfMs = startPerfMs;
  }

  public attach(renderer: THREE.WebGLRenderer, hooks: BenchHooks): void {
    this.renderer = renderer;
    this.hooks = hooks;

    if (!this.enabled) return;

    renderer.info.autoReset = false;

    const api: RevereBenchApi = {
      enabled: true,
      ready: false,
      startupMs: 0,
      resetSamples: () => {
        this.frameTimes.length = 0;
      },
      getSnapshot: () => this.getSnapshot(),
      teleportToLandmark: (id: string) => hooks.teleportToLandmark(id),
      teleportTo: (x: number, z: number, heading = 0) => hooks.teleportTo(x, z, heading),
      setCameraPose: (pose) => hooks.setCameraPose?.(pose),
      setHudVisible: (visible) => hooks.setHudVisible?.(visible),
      setTimeOfDay: (t) => hooks.setTimeOfDay(t),
      setClock: (hour) => hooks.setClock?.(hour),
      setSeason: (season) => hooks.setSeason?.(season),
      setWeather: (weather) => hooks.setWeather?.(weather),
      setCameraMode: (c) => hooks.setCameraMode(c),
      setQuality: (q) => hooks.setQuality?.(q),
      setCarModel: (id) => hooks.setCarModel?.(id),
      enterOnFootAt: (x, z, heading = 0) => hooks.enterOnFootAt(x, z, heading),
      exitOnFoot: () => hooks.exitOnFoot(),
      clothes: () => hooks.clothes?.() ?? null,
      nearestParkedCar: () => hooks.nearestParkedCar?.() ?? null,
      boardBlueLine: (trainIdx = 0) => hooks.boardBlueLine?.(trainIdx) ?? false,
      cycleBlueLineCam: () => hooks.cycleBlueLineCam?.() ?? 'chase',
      exitBlueLine: () => hooks.exitBlueLine?.(),
      getBlueLineRideState: () => hooks.getBlueLineRideState?.() ?? null,
      gps: () => hooks.gps?.() ?? null,
      fastForward: (seconds) => hooks.fastForward?.(seconds) ?? null,
      step: (seconds, dt) => hooks.step?.(seconds, dt),
      game: () => hooks.game!(),
      courts: () => {
        const { basketballCourts, tennisCourts } = hooks.game!().world;
        return parkCourts(basketballCourts, tennisCourts);
      },
      setDrawing: (on, live) => hooks.setDrawing?.(on, live),
    };

    window.__revereBench = api;
  }

  public beginFrame(): void {
    if (!this.enabled || !this.renderer) return;
    this.renderer.info.reset();
  }

  public endFrame(nowMs: number): void {
    if (!this.enabled || !this.renderer) return;

    if (!this.firstFrameRecorded) {
      this.firstFrameRecorded = true;
      this.startupMs = Math.round(nowMs - this.startPerfMs);
      this.lastFrameMs = nowMs;
      if (window.__revereBench) {
        window.__revereBench.startupMs = this.startupMs;
        window.__revereBench.ready = true;
      }
      return;
    }

    const deltaMs = nowMs - this.lastFrameMs;
    this.lastFrameMs = nowMs;
    if (deltaMs > 0 && deltaMs < 15000) {
      this.frameTimes.push(deltaMs);
      if (this.frameTimes.length > this.maxSamples) {
        this.frameTimes.shift();
      }
    }

    this.lastDrawCalls = this.renderer.info.render.calls;
    this.lastTriangles = this.renderer.info.render.triangles;

    // Sample WebGL error periodically (every 30 frames) to avoid pipeline stalls
    if (this.looksForErrors && this.frameTimes.length % 30 === 1) {
      const gl = this.renderer.getContext();
      if (gl) {
        const err = gl.getError();
        if (err !== gl.NO_ERROR) {
          this.webglErrorCount++;
        }
      }
    }
  }

  public getSnapshot(): BenchSnapshot {
    const samples = this.frameTimes.slice().sort((a, b) => a - b);
    const count = samples.length;
    let avgMs = 0;
    let p99Ms = 0;
    if (count > 0) {
      let sum = 0;
      for (let i = 0; i < count; i++) sum += samples[i];
      avgMs = sum / count;
      const p99Idx = Math.min(count - 1, Math.floor(count * 0.99));
      p99Ms = samples[p99Idx];
    }

    const avgFps = avgMs > 0 ? Math.round((1000 / avgMs) * 10) / 10 : 0;
    const onePercentLowFps = p99Ms > 0 ? Math.round((1000 / p99Ms) * 10) / 10 : 0;

    const perfAny = performance as Performance & {
      memory?: { usedJSHeapSize: number };
    };
    const jsHeapMb = perfAny.memory
      ? Math.round((perfAny.memory.usedJSHeapSize / (1024 * 1024)) * 10) / 10
      : null;

    const mem = this.renderer?.info.memory;
    const programs = this.renderer?.info.programs?.length ?? 0;

    return {
      startupMs: this.startupMs,
      sampleCount: count,
      avgFps,
      onePercentLowFps,
      avgFrameMs: Math.round(avgMs * 100) / 100,
      p99FrameMs: Math.round(p99Ms * 100) / 100,
      drawCalls: this.lastDrawCalls,
      triangles: this.lastTriangles,
      geometries: mem?.geometries ?? 0,
      textures: mem?.textures ?? 0,
      programs,
      jsHeapMb,
      webglErrorCount: this.webglErrorCount,
      position: this.hooks?.getPosition() ?? { x: 0, z: 0, heading: 0, onFoot: false },
      quality: this.hooks?.getQuality?.(),
    };
  }
}
