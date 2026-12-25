import type { TimeOfDay } from './cityBuilder';
import { sunAt } from './sunOverRevere';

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
  sunPos: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  envIntensity: number;
  headlightOpacity: number;
  /** How bright the street lamps are, 0 to 1. */
  lamps: number;
  nightFactor: number;
  exposure: number;
  useHdriBackground: boolean;
  /** Where the sun is seen in the sky, when that is lower than the light comes from. */
  seenSun?: [number, number, number];
}

/** The three looks made by hand. The game starts in one of them, as the loading film ends in it. */
export const ATMOSPHERES: Record<TimeOfDay, AtmospherePreset> = {
  golden: {
    // Cinematic PS5 Golden Hour over Revere Beach & Massachusetts Bay
    skyTop: 0x0f1f42,
    skyMid: 0xb85358,
    skyHorizon: 0xff9b48,
    cloudColor: 0xffc88a,
    fogColor: 0xc97b58,
    fogDensity: 0.00056,
    sunColor: 0xffa652,
    sunIntensity: 4.55,
    sunPos: [480, 96, -240],
    hemiSky: 0xd99272,
    hemiGround: 0x262e44,
    hemiIntensity: 0.48,
    envIntensity: 0.58,
    headlightOpacity: 0.36,
    lamps: 0.15,
    nightFactor: 0.0,
    exposure: 1.02,
    useHdriBackground: false,
  },
  day: {
    // Crisp Forza Horizon / GTA VI New England coastal sunlight with rich shadow contrast
    skyTop: 0x134a94,
    skyMid: 0x4b93d6,
    skyHorizon: 0xcbe4f7,
    cloudColor: 0xf8fbff,
    fogColor: 0x9ec0de,
    fogDensity: 0.00042,
    sunColor: 0xfff2da,
    sunIntensity: 4.15,
    sunPos: [255, 210, 175],
    hemiSky: 0x94c2ed,
    hemiGround: 0x2a333c,
    hemiIntensity: 0.42,
    envIntensity: 0.50,
    headlightOpacity: 0.0,
    lamps: 0,
    nightFactor: 0.0,
    exposure: 1.0,
    useHdriBackground: true,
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
    sunPos: [-220, 210, -180],
    hemiSky: 0x1b3054,
    hemiGround: 0x05080f,
    hemiIntensity: 0.24,
    envIntensity: 0.13,
    headlightOpacity: 0.82,
    lamps: 1,
    nightFactor: 1.0,
    exposure: 1.0,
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

const COLORS = ['skyTop', 'skyMid', 'skyHorizon', 'cloudColor', 'fogColor', 'sunColor', 'hemiSky', 'hemiGround'] as const;
const AMOUNTS = ['fogDensity', 'sunIntensity', 'hemiIntensity', 'envIntensity', 'headlightOpacity', 'lamps', 'nightFactor', 'exposure'] as const;

function mixLooks(a: Look, b: Look, t: number): Look {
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
  sunColor: 0xffdca6, sunIntensity: 4.3, hemiSky: 0x9fbfe0, hemiGround: 0x39393c, hemiIntensity: 0.46,
};
/** The sun low over the roofs. */
const low: Look = {
  ...golden,
  skyTop: 0x23497f, skyMid: 0xc98a78, skyHorizon: 0xffb765, farMid: 0x7284ad, farHorizon: 0xd9b0ad, cloudColor: 0xffd0a0, fogColor: 0xc79a80,
  hemiSky: 0xb89a9c, hemiIntensity: 0.5, lamps: 0.15, headlightOpacity: 0.25,
};
/** The sun touching the horizon. */
const setting: Look = {
  ...golden,
  skyTop: 0x1d3a6b, skyMid: 0xb5686a, skyHorizon: 0xff9a4e, farMid: 0x5f6a9a, farHorizon: 0xb98f9f, cloudColor: 0xf7a985, fogColor: 0xa67772,
  sunColor: 0xff8f4a, sunIntensity: 2.4, hemiSky: 0x9a8aa6, hemiIntensity: 0.56, lamps: 0.5, headlightOpacity: 0.45,
};
/** The sun just gone: the sky still glows where it went, and the street lamps are on. */
const dusk: Look = {
  ...golden,
  skyTop: 0x16294f, skyMid: 0x5f5a86, skyHorizon: 0xe08a5c, farMid: 0x3c4a78, farHorizon: 0x6f6a8e, cloudColor: 0x8d7190, fogColor: 0x5c5670, fogDensity: 0.00062,
  sunColor: 0xc06a44, sunIntensity: 0.6, hemiSky: 0x6f7bb0, hemiGround: 0x1d2334, hemiIntensity: 0.62, envIntensity: 0.4,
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
  [4.5, low],
  [9.5, late],
  [16, day],
];

export interface Sky {
  /** The nearest of the three times of day, which street lamps, windows and the sea go by. */
  time: TimeOfDay;
  look: Look;
  /** The two times of day it lies between, and how far along it is to the second. */
  from: TimeOfDay;
  to: TimeOfDay;
  mix: number;
}

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));

/** Light never comes in flatter than this, or shadows would reach across the city. */
const LOWEST_LIGHT = 9;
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
    look.sunPos = toward(Math.max(LOWEST_LIGHT, height), bearing);
    look.seenSun = toward(height, bearing);
  } else {
    look.sunPos = night.sunPos;
  }
  // The photo of a midday sky fits only once the light is that of midday
  look.useHdriBackground = height >= 12;
  const time: TimeOfDay = height >= 8 ? 'day' : height > -4.5 ? 'golden' : 'night';
  if (height >= 3) return { time, look, from: 'golden', to: 'day', mix: clamp01((height - 3) / 7) };
  return { time, look, from: 'golden', to: 'night', mix: clamp01(-height / 11) };
}
