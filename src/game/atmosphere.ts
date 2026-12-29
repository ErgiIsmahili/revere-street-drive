import type { Weather } from '../net/weather';
import type { TimeOfDay } from './cityBuilder';
import { sunAt } from './sunOverRevere';
import { isGray } from './weatherLook';

/** The light and the sky. Colors are 0xRRGGBB; +x is east and +z is south. */
export interface AtmospherePreset {
  skyTop: number;
  skyMid: number;
  skyHorizon: number;
  /** The middle and the horizon of the sky away from the sun, where they differ. */
  farMid?: number;
  farHorizon?: number;
  cloudColor: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  /** Where the light comes from. */
  sunPos: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  envIntensity: number;
  /** What the reflected sky adds to every side of a thing. Given as plain light where the graphics go without reflections. */
  fillColor: number;
  fillIntensity: number;
  headlightOpacity: number;
  /** How bright the street lamps are, 0 to 1. */
  lamps: number;
  nightFactor: number;
  exposure: number;
  useHdriBackground: boolean;
  /** Where the sun is seen in the sky, when that is not where the light comes from. */
  seenSun?: [number, number, number];
  /** Whether the sky gets the same finish as everything under it where there is no post-processing, as on phones. */
  finish?: boolean;
}

/** The three looks made by hand. The game starts in one of them, as the loading film ends in it. */
export const ATMOSPHERES: Record<TimeOfDay, AtmospherePreset> = {
  golden: {
    // The last sun over the hills in the west: warm where it shines, cool blue in the shade
    skyTop: 0x29518a,
    skyMid: 0xb59eae,
    skyHorizon: 0xffb070,
    farMid: 0x778db6,
    farHorizon: 0xd6b4be,
    cloudColor: 0xffc6a4,
    fogColor: 0xb9a5a6,
    fogDensity: 0.00056,
    sunColor: 0xffb078,
    sunIntensity: 3.4,
    sunPos: [-209, 84, 56],
    seenSun: [-477, 38, 128],
    hemiSky: 0x9fabc9,
    hemiGround: 0x393633,
    hemiIntensity: 1.0, // so that the street does not go black between glowing walls
    envIntensity: 0.45,
    fillColor: 0xefdce6,
    fillIntensity: 0.4,
    headlightOpacity: 0.3,
    lamps: 0.15,
    nightFactor: 0.0,
    exposure: 1.28,
    useHdriBackground: false,
    finish: true,
  },
  day: {
    // A clear morning by the sea. The sun gives about four times the light of the sky, which is all that shadows get,
    // and pale streets send a warm glow back up at the walls
    skyTop: 0x134a94,
    skyMid: 0x4b93d6,
    skyHorizon: 0xcbe4f7,
    cloudColor: 0xf8fbff,
    fogColor: 0xa6bfd8,
    fogDensity: 0.00048,
    sunColor: 0xffecca,
    sunIntensity: 9,
    sunPos: [275, 345, 189],
    seenSun: [255, 343, 175],
    hemiSky: 0x8a8f98,
    hemiGround: 0x9c9384,
    hemiIntensity: 1.8,
    envIntensity: 0.65,
    fillColor: 0xd1ddff,
    fillIntensity: 1.0,
    headlightOpacity: 0.0,
    lamps: 0,
    nightFactor: 0.0,
    exposure: 1.4,
    useHdriBackground: true,
    finish: true,
  },
  night: {
    // Moody true PS5 midnight drive: deep navy skies, glowing streetlamps & neon reflections
    skyTop: 0x02050c,
    skyMid: 0x071124,
    skyHorizon: 0x13203a,
    cloudColor: 0x1c2c4a,
    fogColor: 0x060b17,
    fogDensity: 0.00086,
    sunColor: 0x628ed4,
    sunIntensity: 0.56,
    sunPos: [-99, 210, -81],
    seenSun: [-220, 210, -180],
    hemiSky: 0x1b3054,
    hemiGround: 0x05080f,
    hemiIntensity: 0.24,
    envIntensity: 0.07,
    fillColor: 0x1b3054,
    fillIntensity: 0,
    headlightOpacity: 0.82,
    lamps: 1,
    nightFactor: 1.0,
    exposure: 1.16,
    useHdriBackground: false,
  },
};

type Look = AtmospherePreset;

const channels = (hex: number): number[] => [16, 8, 0].map((s) => (((hex >> s) & 255) / 255) ** 2.2);

/** Colors are mixed as light, so that the way between two of them does not turn muddy. */
function mixColor(a: number, b: number, t: number): number {
  const [x, y] = [channels(a), channels(b)];
  return x.reduce((hex, v, i) => (hex << 8) | Math.round((v + (y[i] - v) * t) ** (1 / 2.2) * 255), 0);
}

const COLORS = ['skyTop', 'skyMid', 'skyHorizon', 'cloudColor', 'fogColor', 'sunColor', 'hemiSky', 'hemiGround', 'fillColor'] as const;
const AMOUNTS = ['fogDensity', 'sunIntensity', 'hemiIntensity', 'envIntensity', 'fillIntensity', 'headlightOpacity', 'lamps', 'nightFactor', 'exposure'] as const;

export function mixLooks(a: Look, b: Look, t: number): Look {
  const out = { ...(t < 0.5 ? a : b) };
  for (const k of COLORS) out[k] = mixColor(a[k], b[k], t);
  for (const k of AMOUNTS) out[k] = a[k] + (b[k] - a[k]) * t;
  out.farMid = mixColor(a.farMid ?? a.skyMid, b.farMid ?? b.skyMid, t);
  out.farHorizon = mixColor(a.farHorizon ?? a.skyHorizon, b.farHorizon ?? b.skyHorizon, t);
  return out;
}

const { day, golden, night } = ATMOSPHERES;
/** An hour or two before sunset: the sky is still blue, the light already warm. */
const late: Look = {
  ...day,
  skyTop: 0x1b4f97, skyMid: 0x6ba0d4, skyHorizon: 0xf7dcb4, farMid: 0x5a93cf, farHorizon: 0xd3dfec, cloudColor: 0xfff0da, fogColor: 0xb3c0ca,
  sunColor: 0xffdca6, sunIntensity: 6.6, hemiSky: 0x98a0ac, hemiGround: 0x766b5e, hemiIntensity: 2.0, envIntensity: 0.6,
  fillColor: 0xe0dcf2, fillIntensity: 0.75, exposure: 1.4,
};
/** The sun touching the horizon. */
const setting: Look = {
  ...golden,
  skyTop: 0x22447a, skyMid: 0x9c8c9e, skyHorizon: 0xffb072, farMid: 0x66779f, farHorizon: 0xb9a0b0, cloudColor: 0xf3b69c, fogColor: 0x9c8b92,
  sunColor: 0xffa066, sunIntensity: 2.1, hemiSky: 0x8f97b8, hemiIntensity: 0.9, fillIntensity: 0.3, exposure: 1.2, lamps: 0.5, headlightOpacity: 0.45,
};
/** The sun just gone: the sky still glows where it went, and the street lamps are on. */
const dusk: Look = {
  ...golden,
  skyTop: 0x16294f, skyMid: 0x5f5a86, skyHorizon: 0xe08a5c, farMid: 0x3c4a78, farHorizon: 0x6f6a8e, cloudColor: 0x8d7190, fogColor: 0x5c5670, fogDensity: 0.00062,
  sunColor: 0xc06a44, sunIntensity: 0.6, hemiSky: 0x6f7bb0, hemiGround: 0x1d2334, hemiIntensity: 0.62, envIntensity: 0.25, fillIntensity: 0.12, exposure: 1.08,
  headlightOpacity: 0.65, lamps: 0.85, nightFactor: 0.08,
};
/** Neither sun nor moon in the sky, so that one can take over from the other unseen. */
const BETWEEN = -8.5;
const between: Look = { ...mixLooks(dusk, night, 0.6), sunColor: 0x000000, nightFactor: 0.35 };

/** What the light is like by how many degrees the sun is above the horizon. */
const BY_HEIGHT: [number, Look][] = [
  [-12, night],
  [BETWEEN, between],
  [-4, dusk],
  [0, setting],
  [4.5, golden],
  [9.5, late],
  [16, day],
];

/** A sky full of rain clouds, from the edge of the night (0) to the middle of the day (1). */
export function rainSky(daylight: number): Pick<Look, 'skyTop' | 'skyMid' | 'skyHorizon' | 'cloudColor' | 'fogColor' | 'hemiSky' | 'hemiGround'> {
  const by = (dark: number, day: number): number => mixColor(dark, day, daylight);
  return {
    skyTop: by(0x2c3747, 0x87929c),
    skyMid: by(0x455264, 0xa3adb5),
    skyHorizon: by(0x708094, 0xc0c7cc),
    cloudColor: by(0x768394, 0xb4bcc3),
    fogColor: by(0x627285, 0xa4adb5),
    hemiSky: by(0x6b7c92, 0xa3a9af),
    hemiGround: by(0x393633, 0x6a6a6a),
  };
}

/** The pale sky behind mist. After dark the mist is only in the air. */
export function mistSky(p: Look, daylight: number): Pick<Look, 'skyTop' | 'skyMid' | 'skyHorizon' | 'cloudColor'> {
  const by = (without: number, day: number): number => mixColor(without, day, daylight);
  return { skyTop: by(p.skyTop, 0x93aabf), skyMid: by(p.skyMid, 0xafc2d1), skyHorizon: by(p.skyHorizon, 0xc6d4de), cloudColor: by(p.cloudColor, 0xdce4ea) };
}

export interface Sky {
  /** The nearest of the three times of day, which street lamps, windows and the sea go by. */
  time: TimeOfDay;
  look: Look;
  /** The two times of day it lies between, and how far along it is to the second. */
  from: TimeOfDay;
  to: TimeOfDay;
  mix: number;
}

/** 0 from sunset to sunrise, 1 once the sun is well up. */
export const daylightOf = ({ time, from, to, mix }: Sky): number => (time === from && mix === 0 ? Number(time === 'day') : to === 'day' ? mix : 0);

/** The same under rain clouds, which hide the colors of a sunset but not all of its light. */
export const rainLightOf = (sky: Sky): number => Math.max(daylightOf(sky), 0.75 * (1 - sky.look.lamps));

/** The light and the colors of the sky in a kind of weather. At night the clouds only hide the stars. */
export function skyIn(sky: Sky, weather: Weather): Look {
  const { look, time } = sky;
  if (time === 'night') return look;
  if (isGray(weather)) return { ...mixLooks(look, day, rainLightOf(sky)), ...rainSky(rainLightOf(sky)) };
  return weather === 'mist' ? { ...look, ...mistSky(look, daylightOf(sky)) } : look;
}

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

/**
 * Light never comes in flatter than this, or whole streets would lie in shade for hours. A high sun hardly notices: on a
 * winter noon the light comes from 30 degrees while the sun stands at 24, and in June the two agree.
 */
const LOWEST_LIGHT = 18;
const FAR = 480;

function toward(height: number, bearing: number): [number, number, number] {
  const [h, b] = [(height * Math.PI) / 180, (bearing * Math.PI) / 180];
  return [Math.cos(h) * Math.sin(b) * FAR, Math.sin(h) * FAR, -Math.cos(h) * Math.cos(b) * FAR];
}

/** One of the three looks made by hand. */
export const madeSky = (time: TimeOfDay): Sky => ({ time, look: ATMOSPHERES[time], from: time, to: time, mix: 0 });

/** The sky over Revere at an hour of the clock there, on that day. */
export function skyAt(hour: number, on = new Date()): Sky {
  const { height, bearing } = sunAt(hour, on);
  const next = BY_HEIGHT.findIndex(([h]) => h > height);
  let look: Look;
  if (next === 0) look = { ...night };
  else if (next < 0) look = { ...day };
  else {
    const [[h0, a], [h1, b]] = [BY_HEIGHT[next - 1], BY_HEIGHT[next]];
    look = mixLooks(a, b, (height - h0) / (h1 - h0));
  }
  if (height > BETWEEN) {
    look.sunPos = toward(Math.hypot(LOWEST_LIGHT, Math.max(0, height)), bearing);
    look.seenSun = toward(height, bearing);
  } else {
    look.sunPos = night.sunPos;
  }
  // The photo of a midday sky fits only once the light is that of midday
  look.useHdriBackground = height >= 12;
  look.finish = true;
  const time: TimeOfDay = height >= 8 ? 'day' : height > -4.5 ? 'golden' : 'night';
  if (height >= 3) return { time, look, from: 'golden', to: 'day', mix: clamp01((height - 3) / 7) };
  return { time, look, from: 'golden', to: 'night', mix: clamp01(-height / 11) };
}
