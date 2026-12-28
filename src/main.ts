import './style.css';
import * as THREE from 'three';
import { FINISHED, layFinish } from './game/finish';
import { Ps5PostPipeline, getMoodForAtmosphere, mixMoods } from './game/postProcessing';
import { layShadowFade, SunShadow } from './game/sunShadow';
import {
  REVERE_LANDMARKS,
  getCoastXAtZ,
  getDistrictName,
  snapToNearestRoad,
} from './data/revereCity';
import { getStartHeight, getTerrainHeight } from './data/elevation';
import {
  buildRevereWorld,
  CityWorld,
  TimeOfDay,
} from './game/cityBuilder';
import { CarController, CarModelId, DriveInputs } from './game/carController';
import { CAR_BODIES } from './game/carModels';
import { mountHandlingToggle } from './game/handlingToggle';
import { TrafficSystem } from './game/traffic';
import { NpcSystem, mostPeople } from './game/npcs';
import { peopleAround } from './game/peopleAround';
import { createSkyDome } from './game/textures';
import { DrivingAudio, RADIO_LABELS, RadioStation } from './game/audio';
import { mountCityAround } from './game/cityAround';
import { mountCrashes } from './game/crashes';
import { MinimapRenderer } from './game/minimap';
import type { OtherCar } from './game/autopilot';
import { mountGps } from './game/gps';
import { sayDistance } from './game/gpsGuide';
import { bump } from './game/trafficStreets';
import { type HoopsHudState, PlayerOnFoot } from './game/playerOnFoot';
import { HoopsHud } from './game/hoopsHud';
import { TennisEngine, type TennisHudState } from './game/tennisEngine';
import { TennisHud } from './game/tennisHud';
import { LivingWorldSystem } from './game/livingWorld';
import { setWear } from './game/wear';
import { layGroundCover, setSnow } from './game/groundCover';
import { windForce } from './game/revereTrees';
import { pickSeason } from './game/season';
import { mountSeasonChoice, mountWeatherChoice, savedWeather, type WeatherChoice } from './game/skySettings';
import { RealWeather, weatherServer } from './game/realWeather';
import { WeatherSystem } from './game/weather';
import { cloudsIn, fogIn, isGray, snowAir } from './game/weatherLook';
import { PICKED, WEATHERS, isLater, type WeatherNow } from './net/weather';
import { BenchCameraPose, BenchTelemetry } from './game/bench';
import { CameraMode, CameraRig, CameraTargetOverride, CAMERA_META, CAMERA_ORDER } from './game/cameraRig';
import { InputManager, isShortcut, isTyping } from './game/inputManager';
import type { Stick } from './game/joystick';
import {
  QUALITY_PRESETS,
  QualityLevel,
  detectInitialQuality,
  isQualityLevel,
  saveQualityPreference,
} from './game/quality';
import { assetManager } from './game/assetManager';
import { engineOf } from './game/engines';
import { ShaderWarmUp, setText, skipHiddenObjects } from './game/frameSavers';
import { Gearbox } from './game/gearbox';
import { Rush } from './game/rush';
import { readBest, saveChoice } from './game/savedChoice';
import { breathe, markGameStarted } from './game/startup';
import { forgetCrashes, isLightMode, keepsCrashing, noteGraphicsCrash, packShapes, phoneModeReady, startPhoneMode } from './game/phoneMode';
import { loadCoastalHdri } from './game/externalModels';
import { type Feature, type Focus, type GameContext, MapDots } from './game/context';
import { ProfileStore } from './game/profile';
import { mountFriends } from './game/friends';
import { Phone } from './game/phone';
import { Hud } from './game/hud';
import { mountIntro } from './game/intro';
import { Account } from './game/account';
import { useSaveFromServer } from './game/accountCards';
import { useSaveFromLink } from './game/moveSave';
import { clearOfThings, dryLand } from './game/startSpot';
import { mountOtherPlayers } from './game/otherPlayers';
import { mountRiders } from './game/riders';
import { mountShop } from './game/shop';
import { mountMidnightRide } from './game/midnightRide';
import { mountPark } from './game/park';
import { mountKings } from './game/kings';
import { Messages } from './game/messages';
import { mountTutorial } from './game/tutorial';
import { mountRoom } from './net/room';
import { roomServer } from './net/server';
import type { RoomSky } from './net/sky';
import { ATMOSPHERES, type AtmospherePreset, madeSky, mistSky, mixLooks, rainSky, skyAt } from './game/atmosphere';
import { setLampLight } from './game/lampLight';
import { mountTimeControl } from './game/timeControl';
import { icon } from './game/dom';
import { SOUND_OFF, SOUND_ON } from './game/hudIcons';
import './styles/openRoad.css'; // the look, over all the other stylesheets, so it has to come last

// Fetched while the loading screen plays, so that the words do not change their shape once they are on screen
for (const weight of [500, 600, 700, 800]) document.fonts?.load(`${weight} 16px 'Open Road'`).catch(() => {});

type GameMode = 'roam' | 'run';

declare global {
  interface Window {
    /** The loading screen, public/loading/film.js. Missing only if that file could not be loaded. */
    revereLoading?: {
      readonly timeOfDay: TimeOfDay;
      readonly hidesGame: boolean;
      readonly clipReady: Promise<void>;
      progress(pct: number, message: string): void;
      say(message: string): void;
      hold(on: boolean): void;
      finish(): Promise<void>;
      close(): void;
    };
  }
}

/** The city is not built before the server has said whether the player was somewhere else since, unless it takes longer than this (s). */
const SERVER_PATIENCE = 3;

/** Shawmut Street, facing the beach. */
const START_SPOT = { x: 120, z: 398, heading: 1.95 };

function compassCardinal(headingRad: number): string {
  const deg = (((headingRad * 180) / Math.PI) % 360 + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

async function bootstrap(): Promise<void> {
  const bench = new BenchTelemetry(performance.now());
  const canvas = document.getElementById('revere-canvas') as HTMLCanvasElement;
  const loadingOverlay = document.getElementById('loading-overlay')!;
  const loading = window.revereLoading;
  const hideLoading = () => (loading ? loading.close() : loadingOverlay.classList.add('hidden'));
  const webglError = document.getElementById('webgl-error')!;

  const isTouchDevice =
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    window.matchMedia('(pointer: coarse)').matches ||
    window.innerWidth <= 860;

  const setProgress = (pct: number, msg: string) => loading?.progress(pct, msg);

  startPhoneMode();
  // Tests start from scratch with the starting car, unless they ask for the player's save with &save=1
  const temporary = bench.enabled && !new URLSearchParams(window.location.search).has('save');
  const profile = new ProfileStore(temporary);
  const account = new Account(profile, temporary ? null : roomServer());
  const opening = account.start(SERVER_PATIENCE);
  // Tests have clear weather unless they set it
  const realWeather = new RealWeather(bench.enabled ? null : weatherServer());
  // Building the city keeps the page too busy to download anything, so the film has to be here first
  await loading?.clipReady;
  if (keepsCrashing()) {
    await new Promise<void>((resolve) => {
      loading?.say('Revere is a big city, and this phone ran out of memory. Close other tabs, then tap here to try again.');
      loadingOverlay.addEventListener('click', () => resolve(), { once: true });
    });
  }

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isTouchDevice,
      powerPreference: 'high-performance',
    });
  } catch {
    hideLoading();
    webglError.classList.remove('hidden');
    return;
  }

  let contextLost = false;
  let currentQuality: QualityLevel = isLightMode() ? 'low' : detectInitialQuality(isTouchDevice);
  /** Set while the picture hardly moves, which leaves time to draw it finer than usual. */
  let sharp = false;

  const getViewportSize = () => {
    const rect = canvas.getBoundingClientRect();
    const w = Math.max(
      1,
      Math.round(rect.width || window.visualViewport?.width || window.innerWidth || 1)
    );
    const h = Math.max(
      1,
      Math.round(rect.height || window.visualViewport?.height || window.innerHeight || 1)
    );
    const presetDpr = QUALITY_PRESETS[currentQuality].dprCap;
    const dpr = Math.min(window.devicePixelRatio || 1, sharp ? Math.max(presetDpr, isLightMode() ? 1.5 : 2) : presetDpr);
    return { w, h, dpr };
  };

  const initView = getViewportSize();
  const initPreset = QUALITY_PRESETS[currentQuality];
  renderer.setPixelRatio(initView.dpr);
  renderer.setSize(initView.w, initView.h, false);
  renderer.shadowMap.enabled = initPreset.shadows;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  layFinish();
  layShadowFade();
  renderer.toneMapping = FINISHED;
  // Asking for a shader's error report makes the game wait for the graphics chip, so only tests do
  renderer.debug.checkShaderErrors = bench.looksForErrors || import.meta.env.DEV;

  layGroundCover();
  const scene = new THREE.Scene();
  scene.environmentIntensity = 0.5;
  skipHiddenObjects(scene);
  const camera = new THREE.PerspectiveCamera(
    60,
    initView.w / initView.h,
    0.4,
    3800
  );

  // Next-Gen PS5 HDR Post-Processing Pipeline (Depth SSAO, Sun Shafts, Aerial Haze, Calibrated Bloom, AgX Grade, SMAA)
  let postPipeline: Ps5PostPipeline | null = null;
  let bloomEnabled = initPreset.bloom;
  let timeOfDay: TimeOfDay = loading?.timeOfDay ?? 'day';
  /** The hour the player set on the clock, or null for one of the three looks made by hand. */
  let setHour: number | null = null;
  let sky = madeSky(timeOfDay);
  /** 0 from sunset to sunrise, 1 once the sun is well up. */
  const daylight = () => (sky.time === sky.from && sky.mix === 0 ? Number(sky.time === 'day') : sky.to === 'day' ? sky.mix : 0);

  /** The same under rain clouds, which hide the colors of a sunset but not all of its light. */
  const rainLight = () => Math.max(daylight(), 0.75 * (1 - sky.look.lamps));

  let postEnabled = initPreset.bloom || initPreset.ssao || initPreset.smaa;
  const _sunDirScratch = new THREE.Vector3(0.5, 0.5, 0.3).normalize();

  const disposeComposer = () => {
    if (postPipeline) {
      postPipeline.dispose();
      postPipeline = null;
    }
  };

  const syncPostMood = () => {
    if (!postPipeline) return;
    _sunDirScratch.set(...(sky.look.seenSun ?? sky.look.sunPos)).normalize();
    const [from, to] = [getMoodForAtmosphere(sky.from, currentWeather.kind), getMoodForAtmosphere(sky.to, currentWeather.kind)];
    postPipeline.applyMood(sky.mix > 0 ? mixMoods(from, to, sky.mix) : from, _sunDirScratch);
    postPipeline.setBloomEnabled(bloomEnabled);
    postPipeline.setAoEnabled(QUALITY_PRESETS[currentQuality].ssao);
  };

  const ensureComposer = (forceRebuild = false) => {
    if (forceRebuild) disposeComposer();
    if (postPipeline) {
      postPipeline.setBloomEnabled(bloomEnabled);
      postPipeline.setAoEnabled(QUALITY_PRESETS[currentQuality].ssao);
      return;
    }
    const v = getViewportSize();
    const q = QUALITY_PRESETS[currentQuality];
    postPipeline = new Ps5PostPipeline(
      renderer,
      scene,
      camera,
      v.w,
      v.h,
      v.dpr,
      q.smaa,
      q.ssao
    );
    postPipeline.setBloomEnabled(bloomEnabled);
  };

  if (postEnabled) {
    ensureComposer();
  }

  const shaders = new ShaderWarmUp(renderer, scene, camera, () => (postEnabled && postPipeline ? postPipeline.sceneTarget : null));

  let lastViewW = initView.w;
  let lastViewH = initView.h;
  let lastViewDpr = initView.dpr;

  const syncViewportSize = (force = false) => {
    const { w, h, dpr } = getViewportSize();
    if (!force && w === lastViewW && h === lastViewH && Math.abs(dpr - lastViewDpr) < 0.01) {
      return;
    }
    lastViewW = w;
    lastViewH = h;
    lastViewDpr = dpr;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    if (postPipeline) {
      postPipeline.setSize(w, h, dpr);
    }
  };

  // Live PMREMGenerator sky reflection cubemap (powers clearcoat cars, wet asphalt & glossy glass!)
  let pmrem: THREE.PMREMGenerator | null = null;
  const envScene = new THREE.Scene();
  const envSky = createSkyDome();
  envSky.mesh.scale.setScalar(0.03); // three.js sees no farther than 100 m here, and what is beyond is black in every mirror
  envScene.add(envSky.mesh);
  /** The painted sky's reflections. Unlike the photo skies, three.js cannot make these by itself. */
  let paintedEnv: THREE.WebGLRenderTarget | null = null;
  /** The photo sky in use, if any. Shown as the background and reflected in cars and windows. */
  let photoSky: THREE.DataTexture | null = null;

  const wantReflections = () => bloomEnabled || QUALITY_PRESETS[currentQuality].envMap;

  const paintReflections = (p: AtmospherePreset, rainAmt: number) => {
    const seen = rainAmt === 0 || p.nightFactor > 0.5 ? p : { ...p, ...(rainAmt > 0.5 ? rainSky(rainLight()) : mistSky(p, daylight())) };
    envSky.uniforms.topColor.value.setHex(seen.skyTop);
    envSky.uniforms.midColor.value.setHex(seen.skyMid);
    envSky.uniforms.horizonColor.value.setHex(rainAmt > 0.5 && p.nightFactor > 0.5 ? 0x0b1220 : seen.skyHorizon);
    envSky.uniforms.farMid.value.setHex(p.farMid ?? p.skyMid);
    envSky.uniforms.farHorizon.value.setHex(p.farHorizon ?? p.skyHorizon);
    if (rainAmt > 0) {
      envSky.uniforms.farMid.value.copy(envSky.uniforms.midColor.value);
      envSky.uniforms.farHorizon.value.copy(envSky.uniforms.horizonColor.value);
    }
    envSky.uniforms.cloudColor.value.setHex(seen.cloudColor);
    envSky.uniforms.sunDir.value.set(...(p.seenSun ?? p.sunPos)).normalize();
    envSky.uniforms.sunColor.value.setHex(p.sunColor);
    envSky.uniforms.uNightFactor.value = p.nightFactor;
    envSky.uniforms.uRainFactor.value = rainAmt;
    paintedEnv?.dispose();
    pmrem ??= new THREE.PMREMGenerator(renderer);
    paintedEnv = pmrem.fromScene(envScene, 0.02);
  };

  const skyDome = createSkyDome();
  scene.add(skyDome.mesh);

  // How bright each of them is comes from applyAtmosphere
  const hemiLight = new THREE.HemisphereLight();
  const fillLight = new THREE.AmbientLight();
  const sunLight = new THREE.DirectionalLight();
  const sunShadow = new SunShadow(sunLight, initPreset);
  scene.add(hemiLight, fillLight, sunLight, sunLight.target);

  const compactTextures = isTouchDevice || currentQuality === 'low';
  const holdFilm = (on: boolean) => loading?.hold(on);
  await useSaveFromLink(profile, account, holdFilm);
  await useSaveFromServer(await opening, account, profile, holdFilm);
  // New players start where the loading film lands, so its last picture turns into the game. Others carry on where they were.
  let startStop = profile.me.spot ? dryLand(profile.me.spot) : START_SPOT;
  const world: CityWorld = await buildRevereWorld(renderer, setProgress, compactTextures, {
    x: startStop.x,
    z: startStop.z,
    viewScale: initPreset.viewScale,
    shadowScale: initPreset.shadowScale,
  });
  scene.add(world.group);
  startStop = clearOfThings(startStop, world, getStartHeight(startStop.x, startStop.z, startStop.heading));

  await breathe();
  packShapes(world.group);
  await breathe();

  const car = new CarController(scene, profile.me.vehicle.car);
  car.teleport(startStop.x, startStop.z, startStop.heading);
  world.update(0, 0, startStop.x, startStop.z);

  const traffic = new TrafficSystem(scene, camera);
  const livingWorld = new LivingWorldSystem(scene);
  const weather = new WeatherSystem(scene);
  const npcs = new NpcSystem(scene, mostPeople(isTouchDevice), world.footing);
  npcs.initAround(startStop.x, startStop.z);
  const minimap = new MinimapRenderer(
    document.getElementById('minimap-canvas') as HTMLCanvasElement
  );
  const audio = new DrivingAudio();
  const gearbox = new Gearbox();
  const player = new PlayerOnFoot(
    scene,
    world.basketballCourts,
    world.getWalkSurfaceY,
    audio,
    profile.me.look,
    world.constrainWalkPosition
  );
  player.record = () => profile.me.hoops;
  profile.on(({ profile: { look }, changed }) => changed.has('look') && player.setLook(look));
  const tennis = new TennisEngine(scene, world.tennisCourts, player, audio, () => profile.me.tennis, camera, isTouchDevice);

  const cameraRig = new CameraRig(camera, startStop.x, startStop.z, startStop.heading);
  const rush = new Rush(scene, camera, car);
  let currentWeather = PICKED.clear;
  /** The sky follows the real weather, rather than what somebody picked. */
  let weatherIsReal = false;
  /** How much snow lies right now, on its way to what the weather says. Starts there. */
  let snowLies: number | null = null;
  let gameMode: GameMode = 'roam';

  const runCourse = REVERE_LANDMARKS;
  let cpIndex = 0;
  let runTimer = 0;
  let runScore = 0;
  let bestRunTime: number | null = readBest('revere_race_best') || null;
  const discoveredIds = new Set<string>();

  // HUD Elements
  const topbar = document.getElementById('hud-topbar')!;
  const bottomHud = document.getElementById('hud-bottom')!;
  const streetEl = document.getElementById('street-name')!;
  const districtEl = document.getElementById('district-name')!;
  const speedEl = document.getElementById('speed-value')!;
  const gearEl = document.getElementById('gear-value')!;
  const boostBar = document.getElementById('boost-bar')!;
  const camBadge = document.getElementById('camera-badge')!;
  const driftPill = document.getElementById('drift-pill')!;
  const compassEl = document.getElementById('compass-badge')!;
  const desktopHintsEl = document.getElementById('desktop-hints')!;
  const raceHud = document.getElementById('race-hud')!;
  const raceCpEl = document.getElementById('race-cp')!;
  const raceTargetEl = document.getElementById('race-target')!;
  const raceTimerEl = document.getElementById('race-timer')!;
  const raceScoreEl = document.getElementById('race-score')!;
  const toastEl = document.getElementById('toast-banner')!;
  const travelPanel = document.getElementById('travel-panel')!;
  const travelList = document.getElementById('travel-list')!;
  const btnRoam = document.getElementById('btn-mode-roam')!;
  const btnRun = document.getElementById('btn-mode-run')!;
  const btnExitCar = document.getElementById('btn-exit-car')!;
  const btnCamCycle = document.getElementById('btn-cam-cycle')!;
  const btnAudio = document.getElementById('btn-audio')!;
  const showSound = (on: boolean): void => btnAudio.replaceChildren(icon(on ? SOUND_ON : SOUND_OFF, 17));
  showSound(false);

  // Basketball Court HUD Elements
  const hoopsHud = document.getElementById('hoops-hud')!;

  const tennisHud = document.getElementById('tennis-hud')!;

  // NBA 2K27 / Pro Tennis curved arc meter anchored right alongside the shooter/player
  const playerArcMeter = document.getElementById('player-arc-meter')!;
  const arcMeterGreen = document.getElementById('arc-meter-green') as unknown as SVGPathElement;
  const arcMeterFull = document.getElementById('arc-meter-full') as unknown as SVGPathElement;
  const arcMeterFill = document.getElementById('arc-meter-fill') as unknown as SVGPathElement;
  const arcMeterTick = document.getElementById('arc-meter-tick') as unknown as SVGPathElement;
  const arcMeterTag = document.getElementById('arc-meter-tag')!;
  const arcMeterResult = document.getElementById('arc-meter-result')!;
  const _arcProj = new THREE.Vector3();
  const arcMeterFrame = {
    active: false,
    isTennis: false,
    isThree: false,
    contested: false,
    charging: false,
    anchorY: 1.55,
    value: 0,
    greenMin: 0.62,
    greenMax: 0.86,
    fullMin: 1,
    tag: '',
    feedback: '' as '' | 'green' | 'early' | 'late' | 'miss',
    feedbackLabel: '',
  };

  const blueLineHud = document.getElementById('blueline-hud')!;
  const blueLineTitleEl = document.getElementById('blueline-title')!;
  const blueLineSubEl = document.getElementById('blueline-sub')!;
  const btnBlueLineAction = document.getElementById('btn-blueline-action')!;
  const btnBlueLineAlt = document.getElementById('btn-blueline-alt')!;

  let toastTimer = 0;
  const showToast = (msg: string, duration = 2.8) => {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    toastTimer = duration;
  };

  /** Reflects the sky in use, when the graphics level calls for it. */
  const syncReflections = () => {
    const on = wantReflections();
    if (on && !photoSky && !paintedEnv) paintReflections(sky.look, cloudsIn(currentWeather.kind));
    scene.environment = on ? (photoSky ?? paintedEnv?.texture ?? null) : null;
    fillLight.visible = !on;
    // Even a hint of blur makes three.js prepare the same blurred copies that reflections use
    scene.backgroundBlurriness = on ? 0.008 : 0;
  };

  const layFog = () => {
    const { kind, amount } = currentWeather;
    const color =
      kind === 'snow' && timeOfDay !== 'night'
        ? snowAir(rainLight())
        : isGray(kind) && timeOfDay !== 'night'
        ? rainSky(rainLight()).fogColor
        : kind === 'mist' && timeOfDay === 'day'
        ? 0xb5cbe0
        : sky.look.fogColor;
    scene.fog = new THREE.FogExp2(color, (sky.look.fogDensity * fogIn(kind, amount)) / QUALITY_PRESETS[currentQuality].fogScale);
  };

  const corners = document.querySelector<HTMLElement>('.cinematic-vignette')!;

  /** The photo sky goes round with the sun that is set, or its sun and the shadows would disagree. */
  const turnPhotoSky = () => {
    const bearing = ([x, , z]: [number, number, number]) => Math.atan2(x, -z);
    const turn = photoSky && setHour !== null ? bearing(ATMOSPHERES.day.sunPos) - bearing(sky.look.sunPos) : 0;
    scene.backgroundRotation.y = scene.environmentRotation.y = turn;
  };

  /**
   * One of the three looks, or the sky at an hour of the clock in Revere. While the player is still dragging
   * the clock it is not `settled`, and what takes long to draw waits.
   */
  const applyAtmosphere = (t: TimeOfDay, hour: number | null = null, settled = true) => {
    setHour = hour;
    sky = hour === null ? madeSky(t) : skyAt(hour);
    timeOfDay = t = sky.time;
    const p = sky.look;
    const { kind } = currentWeather;
    // Clouds that bring snow or nothing at all give the same light as those that bring rain
    const isRain = isGray(kind);
    const isMist = kind === 'mist';
    const rainAmt = cloudsIn(kind);

    const seen = t === 'night' || !(isRain || isMist) ? p : isRain ? { ...mixLooks(p, ATMOSPHERES.day, rainLight()), ...rainSky(rainLight()) } : { ...p, ...mistSky(p, daylight()) };
    skyDome.uniforms.topColor.value.setHex(seen.skyTop);
    skyDome.uniforms.midColor.value.setHex(seen.skyMid);
    skyDome.uniforms.horizonColor.value.setHex(isRain && t === 'night' ? 0x0a1322 : seen.skyHorizon);
    // In rain and mist the sky is the same all around
    const { midColor, horizonColor, farMid, farHorizon } = skyDome.uniforms;
    if (p.farMid === undefined || p.farHorizon === undefined || isRain || isMist) {
      farMid.value.copy(midColor.value);
      farHorizon.value.copy(horizonColor.value);
    } else {
      farMid.value.setHex(p.farMid);
      farHorizon.value.setHex(p.farHorizon);
    }
    skyDome.uniforms.cloudColor.value.setHex(seen.cloudColor);
    skyDome.uniforms.sunDir.value.set(...(p.seenSun ?? p.sunPos)).normalize();
    skyDome.uniforms.sunColor.value.setHex(p.sunColor);
    skyDome.uniforms.uNightFactor.value = p.nightFactor;
    // The night goes without, so that it ends up the same as the look made by hand
    skyDome.uniforms.uFinish.value = p.finish ? 1 - p.nightFactor : 0;
    skyDome.uniforms.uRainFactor.value = rainAmt;

    const showsPhoto = () => sky.look.useHdriBackground && currentWeather.kind === 'clear' && !isLightMode();
    if (settled || !showsPhoto()) {
      scene.background = null;
      skyDome.mesh.visible = true;
    }
    if (settled) {
      photoSky = null;
      paintedEnv?.dispose();
      paintedEnv = null;
    }

    // Use real 360° Poly Haven Day HDRI for crisp daytime sky & IBL reflections;
    // Keep our cinematic physical Rayleigh/Mie volumetric Sky Dome + PMREM for Golden Hour & Night
    // (eliminates washed-out overcast golden.hdr and giant blurry Manhattan skyscraper night.hdr!)
    if (settled && showsPhoto()) {
      loadCoastalHdri('day', (photo) => {
        if (!showsPhoto()) return;
        photoSky = photo;
        turnPhotoSky();
        syncReflections();
        scene.background = photo;
        scene.backgroundIntensity = 1.3;
        skyDome.mesh.visible = false;
      });
    }
    turnPhotoSky();
    if (settled) syncReflections();

    layFog();

    // By day, clouds spread the light of the sun over the whole sky. Near the night they mostly take it away
    const byDay = (dark: number, day: number) => dark + (day - dark) * (isRain ? rainLight() : daylight());
    scene.environmentIntensity = seen.envIntensity * (isRain ? byDay(0.72, 1) : isMist ? 0.95 : 1.0);
    sunLight.color.setHex(p.sunColor);
    sunLight.intensity = p.sunIntensity * (isRain ? byDay(0.34, 0.07) : isMist ? byDay(0.68, 0.42) : 1.0);
    hemiLight.color.setHex(seen.hemiSky);
    hemiLight.groundColor.setHex(seen.hemiGround);
    hemiLight.intensity = seen.hemiIntensity * (isRain ? byDay(1.05, 1.5) : 1.0);
    fillLight.color.setHex(seen.fillColor);
    fillLight.intensity = seen.fillIntensity * (isRain ? byDay(0.6, 1.4) : 1.0);
    renderer.toneMappingExposure = seen.exposure * (isRain ? byDay(0.94, 1.15) : isMist ? byDay(1, 0.9) : 1.0);
    // Dry clouds are thinner than those that bring rain
    if (kind === 'cloudy') renderer.toneMappingExposure *= byDay(1, 1.06);
    // A sunny day has no dark corners
    corners.style.opacity = String(kind === 'rain' ? 1 : 1 - 0.65 * daylight());
    syncPostMood();

    world.setTimeAtmosphere(t, p.seenSun);
    setLampLight(p.lamps);
    weather.setTone(t);
    const hlOpacity = kind === 'rain' || kind === 'snow' ? Math.max(0.62, p.headlightOpacity) : p.headlightOpacity;
    car.setHeadlightsIntensity(hlOpacity);
    traffic.setNightOpacity(hlOpacity * 0.85);
  };

  const applyWeather = (now: WeatherNow, real: boolean) => {
    // Most answers about the real weather only change a number or two
    const looksNew = now.kind !== currentWeather.kind || Math.abs(now.amount - currentWeather.amount) > 0.2;
    currentWeather = now;
    weatherIsReal = real;
    weather.set(now);
    windForce.value = 0.5 + now.wind * 0.12;
    world.setWeather(now);
    if (looksNew) applyAtmosphere(timeOfDay, setHour);
    showWeatherChoice();
  };

  const skyNow = (): RoomSky => ({ time: timeOfDay, hour: setHour, weather: currentWeather.kind, real: weatherIsReal ? currentWeather : null });
  const skyEars: ((sky: RoomSky, how: 'pick' | 'real') => void)[] = [];
  /** The player chose another time of day or weather, which everyone in the room gets too. */
  const pickSky = ({ time, hour = null, weather: w }: { time?: TimeOfDay; hour?: number | null; weather?: WeatherChoice }) => {
    if (time) applyAtmosphere(time, hour);
    // Until there is an answer, a clear sky with a few clouds
    if (w) applyWeather(w === 'auto' ? (realWeather.now ?? PICKED.clear) : PICKED[w], w === 'auto');
    for (const hear of skyEars) hear(skyNow(), 'pick');
  };
  const showWeatherChoice = mountWeatherChoice(() => ({ now: currentWeather, real: weatherIsReal, known: realWeather.now !== null }), (w) => pickSky({ weather: w }), showToast, bench.enabled);

  const bloomToggleEl = document.getElementById('toggle-bloom') as HTMLInputElement;

  const applyQuality = (level: QualityLevel, persist = true) => {
    currentQuality = level;
    shaders.startOver();
    if (persist) saveQualityPreference(level);
    const q = QUALITY_PRESETS[level];
    setWear(level !== 'low');

    renderer.shadowMap.enabled = q.shadows;
    sunShadow.setQuality(q);
    // three.js sends each shape once per picture, and the shadows of one picture already count as the next. The first picture
    // without shadows would therefore skip shapes that were let go of and are wanted again: a car just put on lost its wheels
    renderer.info.render.frame++;

    bloomEnabled = q.bloom;
    postEnabled = q.bloom || q.ssao || q.smaa;
    bloomToggleEl.checked = q.bloom;
    if (postEnabled) {
      ensureComposer(true);
      syncPostMood();
    } else {
      disposeComposer();
    }
    syncReflections();

    world.setViewDistanceScale(q.viewScale, q.shadowScale);
    traffic.setViewDistanceScale(q.viewScale);
    npcs.setViewDistanceScale(q.viewScale);

    layFog();
    syncViewportSize(true);

    document
      .querySelectorAll('#quality-picker .chip-btn')
      .forEach((b) => b.classList.toggle('active', b.getAttribute('data-quality') === level));
  };

  const applyCameraMode = (c: CameraMode) => {
    cameraRig.setMode(c);
    camBadge.textContent = CAMERA_META[c].badge;
    document
      .querySelectorAll('#camera-picker .chip-btn')
      .forEach((b) => b.classList.toggle('active', b.getAttribute('data-cam') === c));
  };

  const cycleCamera = () => {
    if (world.blueLine.isRiding) {
      const view = world.blueLine.cycleRideCamera();
      const label =
        view === 'cab' ? 'Operator Cab View' : view === 'window' ? 'Passenger Window' : 'Rail Chase';
      showToast(`🚇 Blue Line Cam: ${label}`, 1.6);
      return;
    }
    const next = cameraRig.cycleMode();
    applyCameraMode(next);
    showToast(`Camera: ${CAMERA_META[next].label}`, 1.4);
  };

  const boardBlueLineTrain = (trainIdx: number) => {
    if (!player.active) {
      car.vx = 0;
      car.vz = 0;
      car.speed = 0;
      audio.silenceEngine();
      player.exitCar(car.x, car.z, car.heading, world.collider, car.y);
    }
    tennis.exitCourt();
    hoopsHud.classList.add('hidden');
    tennisHud.classList.add('hidden');
    if (world.blueLine.boardTrain(trainIdx)) {
      player.setAvatarVisible(false);
      audio.playMbtaChime();
      const rs = world.blueLine.getRideState();
      syncOnFootUi(false, false);
      showToast(
        `🚇 Boarded MBTA Blue Line → ${rs?.destination ?? 'WONDERLAND'}! Press C for Cab View, E at a station to exit.`,
        3.6
      );
    }
  };

  const handleBlueLineExitPress = (forceNow = false) => {
    const res = world.blueLine.requestOrExitTrain(forceNow);
    if (res.exited && res.pose) {
      player.placeAt(res.pose.x, res.pose.y, res.pose.z, res.pose.heading);
      cameraRig.snapTo(res.pose.x, res.pose.z, res.pose.heading, res.pose.y);
      audio.playMbtaChime();
      syncOnFootUi(false, false);
      showToast(`🚇 Stepped off at ${res.pose.stationName} Station!`, 2.8);
    } else if (res.stopRequested) {
      showToast('🔔 Stop Requested — Doors will open at the next Blue Line station!', 2.8);
    } else {
      showToast('Stop Request cleared — Staying onboard!', 2.0);
    }
  };

  const jumpEars: (() => void)[] = [];
  /** Why the Jump list and the race cannot be used right now, or null when they can. */
  let noJump: string | null = null;

  /** Moves the player to the driver's seat somewhere else, off the train or a court if need be. */
  const jumpTo = (stop: { x: number; z: number; heading: number }) => {
    for (const hear of jumpEars) hear();
    if (world.blueLine.isRiding) world.blueLine.forceExitSilent();
    if (player.active) {
      player.enterCar();
      tennis.exitCourt();
      hoopsHud.classList.add('hidden');
      tennisHud.classList.add('hidden');
      syncOnFootUi(false, false);
    }
    car.teleport(stop.x, stop.z, stop.heading);
    cameraRig.snapTo(stop.x, stop.z, stop.heading);
    npcs.initAround(stop.x, stop.z);
    world.update(0, 0, stop.x, stop.z);
    gps.again();
  };

  const dots = new MapDots();
  /** Traffic and the cars of friends, for the autopilot. */
  const everyCar: OtherCar[] = [];
  const carsAround = (): ArrayLike<OtherCar> => {
    const friends = ctx.others.cars;
    if (friends.length === 0) return traffic.cars;
    everyCar.length = 0;
    everyCar.push(...traffic.cars, ...friends);
    return everyCar;
  };
  const gps = mountGps({
    scene,
    car,
    marker: world.checkpointMesh,
    showToast,
    chime: () => audio.playCheckpoint(),
    world: {
      get cars() {
        return carsAround();
      },
      get sight() {
        return traffic.sight;
      },
      people: npcs.people,
      stopLines: world.queryStopLines,
    },
    honk: () => {
      audio.playHorn(car.isBicycle() ? 'bicycle' : car.isTwoWheeler() ? 'motorcycle' : 'car');
      npcs.reactToHorn(car.x, car.z);
    },
    onSetOff: () => {
      if (gameMode === 'run') setGameMode('roam');
    },
    dots: () => dots.list(),
    where: () => (focus.on === 'passenger' ? focus : car),
  });

  const setGameMode = (mode: GameMode) => {
    gameMode = mode;
    btnRoam.classList.toggle('active', mode === 'roam');
    btnRun.classList.toggle('active', mode === 'run');
    if (mode === 'run') {
      gps.stop();
      cpIndex = 1;
      runTimer = 0;
      runScore = 0;
      jumpTo(runCourse[0]);
      world.checkpointMesh.position.set(
        runCourse[cpIndex].x,
        getTerrainHeight(runCourse[cpIndex].x, runCourse[cpIndex].z),
        runCourse[cpIndex].z
      );
      world.checkpointMesh.visible = true;
      raceHud.classList.remove('hidden');
      raceCpEl.textContent = `${cpIndex} / ${runCourse.length}`;
      raceTargetEl.textContent = runCourse[cpIndex].name;
      raceScoreEl.textContent = '0';
      showToast(`Race started! Head to ${runCourse[cpIndex].name}`, 3.0);
    } else {
      world.checkpointMesh.visible = false;
      raceHud.classList.add('hidden');
      showToast('Free Roam — Explore Revere, MA');
    }
  };

  const syncOnFootUi = (onCourt = false, onTennis = false, onDefense = false) => {
    const aboard = ctx.others.along.aboard !== null;
    const onFoot = player.active && !aboard;
    const ridingT = world.blueLine.isRiding;
    // A joystick on foot, pedals in a car (src/style.css)
    if (document.body.classList.contains('on-foot') !== onFoot) inputMgr.switchControls();
    document.body.classList.toggle('on-foot', onFoot);
    document.body.classList.toggle('on-court', onFoot && (onCourt || onTennis));
    btnExitCar.classList.toggle('on-foot', onFoot);
    btnExitCar.textContent = ridingT ? 'Exit T' : aboard ? 'Get out' : onFoot ? 'Drive' : 'Walk';
    if (ridingT) {
      desktopHintsEl.innerHTML =
        '<span><kbd>C</kbd> Rail Cam (Chase / Cab / Window)</span><span><kbd>E</kbd> Request Stop / Exit at Station</span><span><kbd>T</kbd> Time</span><span><kbd>F</kbd> Radio</span>';
    } else if (aboard) {
      desktopHintsEl.innerHTML =
        '<span><kbd>E</kbd> Get out</span><span><kbd>C</kbd> Camera</span><span><kbd>N</kbd> GPS</span><span><kbd>Tab</kbd> Phone</span><span><kbd>F</kbd> Radio</span>';
    } else if (onFoot) {
      const passHint = player.match?.team ? '<span><kbd>Z</kbd> Pass / Call for it</span>' : '';
      desktopHintsEl.innerHTML = onTennis
        ? '<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Footwork &amp; Aim</span><span><kbd>Space</kbd> Serve / Drive</span><span><kbd>Q</kbd> Slice (<kbd>W</kbd>+<kbd>Q</kbd> Lob, <kbd>S</kbd>+<kbd>Q</kbd> Drop)</span><span><kbd>E</kbd> Dive</span><span><kbd>Shift</kbd> Sprint</span>'
        : onCourt && onDefense
        ? '<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Slide</span><span><kbd>Shift</kbd> Guard / Box out</span><span><kbd>E</kbd> Block / Rebound</span><span><kbd>Q</kbd> Steal</span><span><kbd>X</kbd> Forfeit</span>'
        : onCourt
        ? '<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Dribble</span><span><kbd>Space</kbd> Shoot / Dunk</span>' + passHint + '<span><kbd>Q</kbd> Cross (<kbd>S</kbd>+<kbd>Q</kbd> Step-Back)</span><span><kbd>E</kbd> Dunk / Jump</span><span><kbd>Shift</kbd> Turbo</span>'
        : '<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Walk</span><span><kbd>Shift</kbd> Sprint</span><span><kbd>Space</kbd> Jump</span><span><kbd>E</kbd> Car / Board T</span>';
    } else {
      desktopHintsEl.innerHTML =
        '<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Drive</span><span><kbd>Space</kbd> Drift</span><span><kbd>Shift</kbd> Boost</span><span><kbd>E</kbd> Walk</span><span><kbd>N</kbd> GPS</span><span><kbd>C</kbd> Camera</span><span><kbd>T</kbd> Time</span><span><kbd>F</kbd> Radio</span><span><kbd>H</kbd> Horn</span>';
    }
  };

  const toggleOnFoot = (forceFromButton = false) => {
    if (world.blueLine.isRiding) {
      handleBlueLineExitPress(false);
      return;
    }
    const { along } = ctx.others;
    if (along.aboard) {
      along.getOut();
      return;
    }
    if (!forceFromButton && player.active && (player.activeCourt || tennis.activeCourt)) {
      // In a game, E is dedicated to Jump / Block / Rebound / Lunge; use "Forfeit" or the "Drive" button to leave.
      return;
    }
    if (player.active) {
      // In the middle of a game at a court, it asks first
      if (park.holdsBack()) return;
      // If standing at a Blue Line station with a boarding train (and not right beside your car), board the T!
      const distOwnCar = Math.hypot(player.x - car.x, player.z - car.z);
      if (!forceFromButton && along.getIn(distOwnCar)) return;
      const prox = world.blueLine.getStationProximity(player.x, player.z);
      if (prox && prox.boardingTrainIdx >= 0 && distOwnCar > 4.5) {
        boardBlueLineTrain(prox.boardingTrainIdx);
        return;
      }

      let enteredParkedMsg = 'Back in the driver seat!';
      if (distOwnCar > 5.2) {
        let bestSpot: (typeof world.parkedCars)[number] | null = null;
        let bestD = 5.2;
        for (let i = 0; i < world.parkedCars.length; i++) {
          const sp = world.parkedCars[i];
          const d = Math.hypot(player.x - sp.x, player.z - sp.z);
          if (d < bestD) {
            bestD = d;
            bestSpot = sp;
          }
        }
        if (bestSpot) {
          car.setCarModel('camry', bestSpot.car.colorHex, bestSpot.car);
          car.teleport(bestSpot.x, bestSpot.z, bestSpot.heading);
          cameraRig.snapTo(bestSpot.x, bestSpot.z, bestSpot.heading);
          bestSpot.take();
          // Friends see it too
          profile.change({ vehicle: { car: 'camry', paint: null, street: bestSpot.car.id } });
          enteredParkedMsg = `You took the ${bestSpot.car.name}!`;
        }
      }
      player.enterCar();
      tennis.exitCourt();
      hoopsHud.classList.add('hidden');
      tennisHud.classList.add('hidden');
      syncOnFootUi(false, false);
      showToast(enteredParkedMsg, 2.2);
      return;
    }
    if (gameMode === 'run') {
      setGameMode('roam');
    }
    // Gently park car when stepping out
    car.vx = 0;
    car.vz = 0;
    car.speed = 0;
    audio.silenceEngine();
    player.exitCar(car.x, car.z, car.heading, world.collider, car.y);
    // Check if there is a basketball court nearby and face toward it!
    let nearestCourtDist = Infinity;
    let nearestCourtName = '';
    for (const c of world.basketballCourts) {
      const d = Math.hypot(player.x - c.x, player.z - c.z);
      if (d < nearestCourtDist) {
        nearestCourtDist = d;
        nearestCourtName = c.name;
        if (d < 85) {
          player.heading = Math.atan2(c.x - player.x, -(c.z - player.z));
        }
      }
    }
    const blProx = world.blueLine.getStationProximity(player.x, player.z);
    syncOnFootUi();
    if (blProx) {
      showToast(
        `🚇 Near ${blProx.station.name} MBTA Blue Line Station! Walk onto the platform to ride the T!`,
        3.2
      );
    } else if (nearestCourtDist < 90) {
      showToast(`${nearestCourtName} is ${sayDistance(nearestCourtDist)} away`, 3.2);
    } else {
      showToast('On foot! Explore Revere or Jump ▾ to a 🏀 basketball court or 🚇 T station!', 2.8);
    }
  };

  for (const lm of REVERE_LANDMARKS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'travel-item';
    btn.innerHTML = `<span class="travel-item-title">${lm.name}</span><span class="travel-item-sub">${lm.blurb}</span>`;
    btn.addEventListener('click', () => {
      if (noJump) {
        // The list would cover the message
        travelPanel.classList.add('hidden');
        showToast(noJump, 2.6);
        return;
      }
      jumpTo(lm.stand ?? lm);
      streetEl.textContent = lm.name;
      districtEl.textContent = lm.district;
      travelPanel.classList.add('hidden');
      if (lm.name.includes('🏀')) {
        showToast(`${lm.name} — Tap "Walk" (or press E), then step on the light to play!`, 3.4);
      } else if (lm.name.includes('🎾')) {
        showToast(`${lm.name} — Tap "Walk" (or press E), then step on the light to play!`, 3.4);
      } else if (lm.name.includes('🚇')) {
        showToast(`${lm.name} — Tap "Walk" (or press E) to walk onto the platform & ride the Blue Line!`, 3.6);
      } else {
        showToast(`Jumped to ${lm.name}`);
      }
    });
    const row = document.createElement('div');
    row.className = 'travel-row';
    const drive = document.createElement('button');
    drive.type = 'button';
    drive.className = 'travel-drive';
    drive.textContent = 'Drive';
    drive.setAttribute('aria-label', `Drive to ${lm.name}`);
    drive.addEventListener('click', () => {
      travelPanel.classList.add('hidden');
      gps.goTo(lm.id);
    });
    row.append(btn, drive);
    travelList.appendChild(row);
  }

  btnBlueLineAction.addEventListener('click', () => {
    if (world.blueLine.isRiding) {
      handleBlueLineExitPress(false);
      return;
    }
    const px = player.active ? player.x : car.x;
    const pz = player.active ? player.z : car.z;
    const prox = world.blueLine.getStationProximity(px, pz);
    if (!prox) return;
    if (prox.boardingTrainIdx >= 0) {
      boardBlueLineTrain(prox.boardingTrainIdx);
    } else {
      world.blueLine.summonTrainToStation(prox.station.id);
      showToast(`🚇 Next Blue Line train approaching ${prox.station.name} Station!`, 2.6);
    }
  });

  btnBlueLineAlt.addEventListener('click', () => {
    if (world.blueLine.isRiding) {
      cycleCamera();
      return;
    }
    const px = player.active ? player.x : car.x;
    const pz = player.active ? player.z : car.z;
    const prox = world.blueLine.getStationProximity(px, pz);
    if (prox) {
      world.blueLine.summonTrainToStation(prox.station.id);
      showToast(`🚇 Blue Line train pulling into ${prox.station.name} now!`, 2.6);
    }
  });

  btnRoam.addEventListener('click', () => setGameMode('roam'));
  btnRun.addEventListener('click', () => (noJump ? showToast(noJump, 2.6) : setGameMode('run')));
  btnExitCar.addEventListener('click', () => toggleOnFoot(true));
  btnCamCycle.addEventListener('click', cycleCamera);

  document.getElementById('btn-fast-travel')!.addEventListener('click', () => {
    timeControl.close();
    travelPanel.classList.toggle('hidden');
  });

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-close');
      if (target) document.getElementById(target)?.classList.add('hidden');
    });
  });

  document.addEventListener('visibilitychange', () => audio.setPageHidden(document.hidden));

  btnAudio.addEventListener('click', () => {
    const on = audio.toggle();
    showSound(on);
    showToast(on ? 'Audio enabled' : 'Audio muted', 1.5);
  });

  mountHandlingToggle(car, showToast);

  const syncRadioUi = (st: RadioStation) => {
    document
      .querySelectorAll('#radio-picker .chip-btn')
      .forEach((b) => b.classList.toggle('active', b.getAttribute('data-radio') === st));
    if (audio.isEnabled()) showSound(true);
  };

  document.querySelectorAll('#radio-picker .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const st = btn.getAttribute('data-radio') as RadioStation | null;
      if (!st) return;
      audio.setRadioStation(st);
      syncRadioUi(st);
      showToast(`📻 ${RADIO_LABELS[st]}`, 2.0);
    });
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyF' && !e.repeat && !isShortcut(e) && !isTyping(e)) {
      const next = audio.cycleRadioStation();
      syncRadioUi(next);
      showToast(`📻 ${RADIO_LABELS[next]}`, 2.0);
    }
  });

  const timeControl = mountTimeControl({
    start: timeOfDay,
    apply: (time, hour = null, settled = true) => (settled ? pickSky({ time, hour }) : applyAtmosphere(time, hour, false)),
    showToast,
    // Tests and pictures always start by day, and an address with ?time= in it says when
    remembers: !bench.enabled && !new URLSearchParams(location.search).has('time'),
    closeOthers: () => travelPanel.classList.add('hidden'),
  });

  mountSeasonChoice(showToast);

  document.querySelectorAll('#camera-picker .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyCameraMode(btn.getAttribute('data-cam') as CameraMode);
    });
  });

  document.querySelectorAll('#quality-picker .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const q = btn.getAttribute('data-quality');
      if (isQualityLevel(q)) {
        applyQuality(q);
        forgetCrashes();
        showToast(`Graphics Quality: ${QUALITY_PRESETS[q].label}`, 1.6);
      }
    });
  });

  (document.getElementById('toggle-bloom') as HTMLInputElement).addEventListener(
    'change',
    (e) => {
      bloomEnabled = (e.target as HTMLInputElement).checked;
      postEnabled = bloomEnabled || QUALITY_PRESETS[currentQuality].ssao || QUALITY_PRESETS[currentQuality].smaa;
      if (postEnabled) {
        ensureComposer();
        syncPostMood();
      } else {
        disposeComposer();
      }
      shaders.startOver();
      syncReflections();
      showToast(bloomEnabled ? 'PS5 Post-FX & Bloom ON' : 'Bloom OFF', 1.6);
    }
  );

  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    contextLost = true;
    noteGraphicsCrash();
    disposeComposer();
    showToast('Graphics context paused — recovering in Low mode…', 4.0);
    if (currentQuality !== 'low') {
      applyQuality('low', false);
    }
  });

  canvas.addEventListener('webglcontextrestored', () => {
    // The rest of the address stays, such as the room the player is in
    const address = new URLSearchParams(window.location.search);
    address.set('quality', 'low');
    window.location.replace(`?${address}`);
  });

  (document.getElementById('toggle-buildings') as HTMLInputElement).addEventListener(
    'change',
    (e) => {
      world.buildingsGroup.visible = (e.target as HTMLInputElement).checked;
    }
  );

  (document.getElementById('toggle-beacons') as HTMLInputElement).addEventListener(
    'change',
    (e) => {
      world.beaconsGroup.visible = (e.target as HTMLInputElement).checked;
    }
  );

  /** The horn, or the siren of a police car. */
  const honk = () => {
    if (car.hasSiren()) {
      const on = car.toggleSiren();
      if (on) audio.playSirenChirp();
      showToast(on ? '🚨 Revere PD Siren & Lightbar ON' : 'Siren OFF', 1.5);
    } else {
      audio.playHorn(car.isBicycle() ? 'bicycle' : car.isTwoWheeler() ? 'motorcycle' : 'car');
    }
    npcs.reactToHorn(car.x, car.z);
  };

  const inputMgr = new InputManager(
    {
      onEscape: () => {
        timeControl.close();
        travelPanel.classList.add('hidden');
      },
      onToggleOnFoot: toggleOnFoot,
      onCycleCamera: cycleCamera,
      onCycleTime: () => timeControl.next(),
      onHorn: () => {
        if (!player.active) honk();
      },
      onToggleAudio: () => {
        const on = audio.toggle();
        showSound(on);
      },
      onReset: () => {
        if (!player.active) {
          const snapped = snapToNearestRoad(car.x, car.z, false);
          car.teleport(snapped.x, snapped.z, snapped.heading);
          cameraRig.snapTo(snapped.x, snapped.z, snapped.heading);
          showToast(`Reset onto ${snapped.roadName}`, 1.8);
        }
      },
      onTouchHorn: () => {
        if (player.active) {
          toggleOnFoot();
          return;
        }
        if (!audio.isEnabled()) {
          audio.toggle();
          showSound(true);
        }
        honk();
      },
      onTouchReset: () => {
        if (player.active) {
          toggleOnFoot();
          return;
        }
        const snapped = snapToNearestRoad(car.x, car.z, false);
        car.teleport(snapped.x, snapped.z, snapped.heading);
        cameraRig.snapTo(snapped.x, snapped.z, snapped.heading);
        showToast(`Reset onto ${snapped.roadName}`, 1.8);
      },
    },
    isTouchDevice
  );
  const inputs = inputMgr.drive;
  const hoopsScreen = new HoopsHud(hoopsHud, inputMgr, () => profile.me.name, isTouchDevice);
  const tennisScreen = new TennisHud(tennisHud, inputMgr, () => profile.me.name);

  const scheduleViewportSync = () => {
    syncViewportSize();
    // Mobile browsers (especially iOS Safari) animate viewport dimensions across several frames on rotation
    requestAnimationFrame(() => syncViewportSize());
    setTimeout(() => syncViewportSize(), 120);
    setTimeout(() => syncViewportSize(), 320);
    setTimeout(() => syncViewportSize(), 650);
  };

  window.addEventListener('resize', scheduleViewportSync);
  window.addEventListener('orientationchange', scheduleViewportSync);
  window.visualViewport?.addEventListener('resize', scheduleViewportSync);
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => syncViewportSize());
    ro.observe(document.getElementById('app')!);
  }

  const weatherAtStart = bench.enabled ? 'clear' : savedWeather();
  applyWeather(weatherAtStart === 'auto' ? (realWeather.now ?? PICKED.clear) : PICKED[weatherAtStart], weatherAtStart === 'auto');
  realWeather.onAnswer((now) => {
    // A friend may have heard of a later one already
    if (!weatherIsReal || !isLater(now, currentWeather)) return;
    applyWeather(now, true);
    for (const hear of skyEars) hear(skyNow(), 'real');
  });
  applyAtmosphere(timeOfDay, timeControl.hour());
  applyQuality(currentQuality, false);
  void assetManager.preloadCoreModels();

  let lastTime = performance.now();
  let elapsed = 0;

  const focus: Focus = { x: startStop.x, y: car.y, z: startStop.z, heading: startStop.heading, on: 'car' };
  const phone = new Phone();
  const hud = new Hud();
  /** What the parts of the game below share. Each gets it before the ones after it are there, and uses them later. */
  const ctx = {
    scene,
    camera,
    renderer,
    world,
    car,
    player,
    tennis,
    sports: { basketball: player, tennis },
    traffic,
    npcs,
    audio,
    input: inputMgr,
    gps,
    profile,
    account,
    phone,
    hud,
    dots,
    sky: {
      get time() {
        return timeOfDay;
      },
      get hour() {
        return setHour;
      },
      get weather() {
        return currentWeather.kind;
      },
      get real() {
        return weatherIsReal ? currentWeather : null;
      },
      set: ({ time, hour, weather: w, real = null }) => {
        if (time !== timeOfDay || hour !== setHour) {
          applyAtmosphere(time, hour);
          timeControl.follow(time, hour);
        }
        if (w !== currentWeather.kind || real || weatherIsReal) applyWeather(real ?? PICKED[w], real !== null);
      },
      onPick: (hear) => skyEars.push(hear),
    },
    touch: isTouchDevice,
    bench: bench.enabled,
    focus: () => focus,
    clock: () => ctx.room.now() ?? elapsed,
    toast: showToast,
    jumpTo: (place) => jumpTo(place),
    setOnFoot: (onFoot) => {
      ctx.others.along.getOut();
      if (onFoot !== player.active) toggleOnFoot(true);
    },
    blockJump: (why) => (noJump = why),
    whyStay: () => (world.blueLine.isRiding ? 'Get off the train first.' : gameMode === 'run' ? 'Finish the race first, or tap Roam to leave it.' : noJump),
    onJump: (hear) => jumpEars.push(hear),
    racing: () => gameMode === 'run',
    prepare: (root) => shaders.prepare(root),
  } as Omit<GameContext, 'room' | 'others'> as { -readonly [K in keyof GameContext]: GameContext[K] };
  ctx.room = mountRoom(ctx);
  ctx.others = mountOtherPlayers(ctx);
  npcs.meet(peopleAround(ctx));
  const rides = mountMidnightRide(ctx);
  const shop = mountShop(ctx);
  const park = mountPark(ctx);
  const messages = new Messages(ctx);
  const tutorial = mountTutorial(ctx, park, messages);
  const crashes = mountCrashes(ctx);
  const features: Feature[] = [ctx.others, crashes, mountCityAround(ctx), mountRiders(ctx), shop, rides, park, tutorial, mountKings(ctx, park, tutorial, messages), messages, mountFriends(ctx)];
  const intro = mountIntro(ctx, { rig: cameraRig, shaders, sharpen: (on) => (sharp = on) });
  features.push(intro);

  setProgress(100, 'Ready to drive Revere!');
  const showGame = async () => {
    // Under the loading screen already when that fades
    const welcomed = bench.enabled && !new URLSearchParams(window.location.search).has('intro') ? undefined : intro.welcome();
    if (loading) await loading.finish();
    else hideLoading();
    const line = await welcomed;
    topbar.classList.remove('hidden');
    bottomHud.classList.remove('hidden');
    phone.setButtonVisible(true);
    hud.setVisible(true);
    if (isLightMode()) showToast('Light mode: the last visit ran out of memory. Open the phone, then Settings, to pick better graphics again.', 3.8);
    else if (line) showToast(line, 3.8);
  };

  /** Moves the player's car and the traffic around it. */
  const driveCar = (dt: number, checkpoint: { x: number; z: number } | null) => {
    car.update(dt, elapsed, inputs, world.collider, checkpoint);
    const trafficHit = traffic.update(dt, ctx.clock(), car, null, ctx.others.cars);
    crashes.drove(dt, trafficHit);
    if (trafficHit.hit) {
      car.x += trafficHit.pushX * 0.65;
      car.z += trafficHit.pushZ * 0.65;
      car.vx *= 0.65;
      car.vz *= 0.65;
    }
    return trafficHit.hit;
  };
  let streetPollTimer = 1; // the right street name from the first frame on
  let minimapTimer = 0.05;
  let prevOnCourt = false;
  let prevOnTennis = false;
  const idleDriveInputs: DriveInputs = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    handbrake: true,
    boost: false,
  };
  const onFootInputScratch = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    sprint: false,
    shoot: false,
    special: false,
    jumpBlock: false,
    pass: false,
    stick: null as Stick | null,
    lag: 0,
  };
  let prevOnDefense = false;
  const parkedCarPosScratch = { x: 0, z: 0 };

  if (bench.enabled) {
    markGameStarted();
    world.setInstantHouses(true);
    await Promise.race([
      car.getModelReadyPromise(),
      new Promise<void>((resolve) => window.setTimeout(resolve, 2000)),
    ]);
  }

  let benchCameraOverride: CameraTargetOverride | null = null;

  bench.attach(renderer, {
    teleportToLandmark: (id: string) => {
      benchCameraOverride = null;
      const lm = REVERE_LANDMARKS.find((l) => l.id === id);
      if (!lm) return false;
      for (const hear of jumpEars) hear();
      if (world.blueLine.isRiding) world.blueLine.forceExitSilent();
      if (player.active) {
        player.enterCar();
        tennis.exitCourt();
        hoopsHud.classList.add('hidden');
        tennisHud.classList.add('hidden');
        syncOnFootUi(false, false);
      }
      car.teleport(lm.x, lm.z, lm.heading);
      cameraRig.snapTo(lm.x, lm.z, lm.heading);
      npcs.initAround(lm.x, lm.z);
      world.update(0, 0, lm.x, lm.z);
      streetEl.textContent = lm.name;
      districtEl.textContent = lm.district;
      return true;
    },
    teleportTo: (x: number, z: number, heading = 0) => {
      benchCameraOverride = null;
      for (const hear of jumpEars) hear();
      if (world.blueLine.isRiding) world.blueLine.forceExitSilent();
      if (player.active) {
        player.enterCar();
        tennis.exitCourt();
        hoopsHud.classList.add('hidden');
        tennisHud.classList.add('hidden');
        syncOnFootUi(false, false);
      }
      car.teleport(x, z, heading);
      cameraRig.snapTo(x, z, heading);
      npcs.initAround(x, z);
      world.update(0, 0, x, z);
      districtEl.textContent = getDistrictName(x, z);
    },
    setCameraPose: (pose: BenchCameraPose | null) => {
      if (!pose) {
        benchCameraOverride = null;
        return;
      }
      const gy = getTerrainHeight(pose.x, pose.z);
      const camY = pose.relativeY === false ? (pose.y ?? gy + 2.4) : gy + (pose.y ?? 2.4);
      const pitch = pose.pitch ?? 0;
      const cosPitch = Math.cos(pitch);
      const dirX = Math.sin(pose.yaw) * cosPitch;
      const dirY = Math.sin(pitch);
      const dirZ = -Math.cos(pose.yaw) * cosPitch;
      benchCameraOverride = {
        camX: pose.x,
        camY,
        camZ: pose.z,
        lookX: pose.x + dirX * 25,
        lookY: camY + dirY * 25,
        lookZ: pose.z + dirZ * 25,
        fov: pose.fov ?? 60,
        instant: true,
      };
      // Park the car out of frame behind the camera while keeping chunk streaming centered on the anchor
      if (!pose.keepCar) car.teleport(pose.x - dirX * 14, pose.z - dirZ * 14, pose.yaw);
      world.update(0, 0, pose.x, pose.z);
      districtEl.textContent = getDistrictName(pose.x, pose.z);
    },
    setHudVisible: (visible: boolean) => {
      for (const id of ['hud-topbar', 'hud-bottom', 'touch-controls', 'toast-banner', 'gps-banner', 'btn-autopilot', 'btn-phone', 'hud-side', 'hud-cards']) {
        const el = document.getElementById(id);
        if (el) {
          el.style.visibility = visible ? '' : 'hidden';
        }
      }
    },
    setTimeOfDay: (t) => applyAtmosphere(t),
    setClock: (hour) => applyAtmosphere(timeOfDay, hour),
    setSeason: (to) => pickSeason(to, false),
    setWeather: (to) => {
      applyWeather(to === 'snowy' ? { ...PICKED.clear, lying: 1 } : PICKED[WEATHERS.find((w) => w === to) ?? 'clear'], false);
      snowLies = null;
    },
    setCameraMode: (c) => {
      if (CAMERA_ORDER.includes(c as CameraMode)) {
        applyCameraMode(c as CameraMode);
      }
    },
    setQuality: (q) => {
      if (isQualityLevel(q)) applyQuality(q, false);
    },
    getQuality: () => currentQuality,
    setCarModel: (id) => {
      if (Object.hasOwn(CAR_BODIES, id)) {
        car.setCarModel(id as CarModelId);
        audio.silenceEngine();
      }
    },
    enterOnFootAt: (x: number, z: number, heading = 0) => {
      if (world.blueLine.isRiding) world.blueLine.forceExitSilent();
      tennis.exitCourt();
      tennisHud.classList.add('hidden');
      car.vx = 0;
      car.vz = 0;
      car.speed = 0;
      car.teleport(x - 4, z - 4, heading);
      if (!player.active) {
        player.exitCar(x, z, heading, world.collider);
      }
      player.x = x;
      player.z = z;
      player.y = world.getWalkSurfaceY(x, z);
      player.heading = heading;
      syncOnFootUi();
    },
    exitOnFoot: () => {
      if (world.blueLine.isRiding) world.blueLine.forceExitSilent();
      tennis.exitCourt();
      tennisHud.classList.add('hidden');
      if (player.active) {
        player.enterCar();
        hoopsHud.classList.add('hidden');
      }
      syncOnFootUi(false, false);
    },
    clothes: () => player.humanActor.clothes,
    nearestParkedCar: () => {
      let best: { x: number; z: number; name: string } | null = null;
      let bestD = Infinity;
      for (const spot of world.parkedCars) {
        const d = Math.hypot(spot.x - car.x, spot.z - car.z);
        if (d < bestD) [bestD, best] = [d, { x: spot.x, z: spot.z, name: spot.car.name }];
      }
      return best;
    },
    getPosition: () => {
      const rs = world.blueLine.getRideState();
      if (rs) {
        return {
          x: Math.round(rs.x * 10) / 10,
          z: Math.round(rs.z * 10) / 10,
          heading: Math.round(rs.heading * 1000) / 1000,
          onFoot: true,
        };
      }
      return {
        x: Math.round((player.active ? player.x : car.x) * 10) / 10,
        z: Math.round((player.active ? player.z : car.z) * 10) / 10,
        heading: Math.round((player.active ? player.heading : car.heading) * 1000) / 1000,
        onFoot: player.active,
      };
    },
    boardBlueLine: (trainIdx = 0) => {
      boardBlueLineTrain(trainIdx);
      return world.blueLine.isRiding;
    },
    cycleBlueLineCam: () => world.blueLine.cycleRideCamera(),
    exitBlueLine: () => handleBlueLineExitPress(true),
    getBlueLineRideState: () => world.blueLine.getRideState(),
    gps: () => gps,
    fastForward: (seconds) => {
      const seen = { bumps: 0, walls: 0, parkedCars: 0, brushedAt: [] as string[], topMph: 0, driven: 0 };
      let bumpedAt = -9;
      let wallAt = -9;
      let parkedAt = -9;
      const dt = 1 / 30;
      for (let t = 0; t < seconds; t += dt) {
        elapsed += dt;
        const [x, z] = [car.x, car.z];
        const shake = car.impactShake;
        if (driveCar(dt, null)) {
          if (t - bumpedAt > 3) seen.bumps++;
          bumpedAt = t;
        }
        gps.update(dt, true, inputs);
        world.update(dt, elapsed, car.x, car.z);
        if (car.impactShake > shake) {
          if (t - wallAt > 3) seen.walls++;
          wallAt = t;
        }
        if (world.parkedCars.some((p) => Math.abs(p.x - car.x) < 6 && bump({ x: p.x, z: p.z, heading: p.heading, radius: 1.7 }, car.x, car.z, 0.9))) {
          if (t - parkedAt > 2) {
            seen.parkedCars++;
            seen.brushedAt.push(`${Math.round(car.x)},${Math.round(car.z)}`);
          }
          parkedAt = t;
        }
        seen.topMph = Math.max(seen.topMph, car.getSpeedMph());
        seen.driven += Math.hypot(car.x - x, car.z - z);
        if (!gps.state().place) break;
      }
      cameraRig.snapTo(car.x, car.z, car.heading);
      return seen;
    },
    step: (seconds, dt = 1 / 30) => {
      for (let t = 0; t < seconds - 1e-6; t += dt) simulate(dt);
    },
    game: () => ctx,
    setDrawing: (on, live = false) => ([drawing, liveAnyway] = [on, live]),
  });

  let started = false;
  /** Tests stop the pictures while they run ahead, which leaves the machine free. */
  let drawing = true;
  /** The game goes on although nothing is drawn, for tests with two players. */
  let liveAnyway = false;
  const view = new THREE.Frustum();
  const viewMatrix = new THREE.Matrix4();

  const tick = (now: number) => {
    requestAnimationFrame(tick);
    // The loading film plays on for a moment after the first picture is ready, so leave it the graphics chip
    if (document.hidden || contextLost || (started && (loading?.hidesGame || !(drawing || liveAnyway)))) {
      lastTime = now;
      return;
    }
    bench.beginFrame();
    syncViewportSize();
    const dt = Math.max(0.001, Math.min(0.05, (now - lastTime) / 1000));
    lastTime = now;
    simulate(dt);
    if (!started && !(shaders.readyForFirstFrame() && shaders.sentForFirstFrame())) return;
    if (started && !drawing) return;
    // While the Garage is open it has the screen to itself
    if (!shop.draw()) {
      shaders.beforeFrame();
      if (postEnabled && postPipeline) postPipeline.render(elapsed);
      else renderer.render(scene, camera);
    }
    if (!started) {
      started = true;
      markGameStarted();
      phoneModeReady();
      setTimeout(() => void showGame(), 60);
    }
    shaders.afterFrame();
    bench.endFrame(performance.now());
  };

  let spotAge = 0;
  let wasAboard = false;
  /** Moves everything along by `dt` seconds. Drawing it is up to tick(), so that tests can run ahead. */
  const simulate = (dt: number) => {
    elapsed += dt;
    // Where friends are now, before anything looks at them
    ctx.room.update(dt, elapsed);
    ctx.others.along.follow();
    const { aboard } = ctx.others.along;
    if ((aboard !== null) !== wasAboard) {
      wasAboard = aboard !== null;
      syncOnFootUi(false, false);
    }

    const activeCheckpoint =
      gameMode === 'run' && !player.active
        ? { x: runCourse[cpIndex].x, z: runCourse[cpIndex].z }
        : null;

    arcMeterFrame.active = false;
    let hoopsShown: HoopsHudState | null = null;
    let tennisShown: TennisHudState | null = null;
    car.occupied = !player.active && !aboard && !world.blueLine.isRiding;
    if (world.blueLine.isRiding || aboard) {
      car.update(dt, elapsed, idleDriveInputs, world.collider, null);
      tennisHud.classList.add('hidden');
    } else if (player.active) {
      car.update(dt, elapsed, idleDriveInputs, world.collider, null);
      onFootInputScratch.forward = inputs.forward;
      onFootInputScratch.backward = inputs.backward;
      onFootInputScratch.left = inputs.left;
      onFootInputScratch.right = inputs.right;
      onFootInputScratch.stick = inputMgr.stick;
      onFootInputScratch.sprint = inputs.boost;
      onFootInputScratch.shoot = inputs.handbrake;
      onFootInputScratch.special = inputMgr.specialHeld;
      onFootInputScratch.jumpBlock = inputMgr.jumpBlockHeld;
      onFootInputScratch.pass = inputMgr.passHeld;
      hoopsScreen.addPresses(onFootInputScratch);
      tennisScreen.addPresses(onFootInputScratch);
      // How long ago that was, for shots to be timed by the clock and not by the frame
      const changedAt = Math.max(inputMgr.changedAt, hoopsScreen.changedAt, tennisScreen.changedAt);
      onFootInputScratch.lag = THREE.MathUtils.clamp((lastTime - changedAt) / 1000, 0, dt);
      const hoops = player.update(
        dt,
        onFootInputScratch,
        world.collider,
        car.x,
        car.z
      );
      const tState = tennis.update(dt, player, onFootInputScratch);
      const onDefenseNow = hoops.defending && !tState.onCourt;

      if (
        hoops.onCourt !== prevOnCourt ||
        tState.onCourt !== prevOnTennis ||
        onDefenseNow !== prevOnDefense
      ) {
        prevOnCourt = hoops.onCourt;
        prevOnTennis = tState.onCourt;
        prevOnDefense = onDefenseNow;
        syncOnFootUi(hoops.onCourt, tState.onCourt, onDefenseNow);
      }

      if (hoops.onCourt && !tState.onCourt) {
        hoopsShown = hoops;
        if (hoops.charging || hoops.meterFeedbackTimer > 0) {
          arcMeterFrame.active = true;
          arcMeterFrame.isTennis = false;
          arcMeterFrame.isThree = hoops.isThreeRange;
          arcMeterFrame.contested = hoops.contested;
          arcMeterFrame.charging = hoops.charging;
          arcMeterFrame.anchorY = hoops.meterAnchorY;
          arcMeterFrame.value = hoops.meterDisplayValue;
          arcMeterFrame.greenMin = hoops.meterDisplayGreenMin;
          arcMeterFrame.greenMax = arcMeterFrame.fullMin = hoops.meterDisplayGreenMax;
          arcMeterFrame.tag = hoops.contested
            ? `${hoops.meterDisplayLabel} !`
            : hoops.meterDisplayLabel;
          arcMeterFrame.feedback = hoops.charging ? '' : hoops.meterFeedback;
          arcMeterFrame.feedbackLabel = hoops.charging ? '' : hoops.meterFeedbackLabel;
        }
      }

      if (tState.onCourt) {
        tennisShown = tState;
        if (tState.charging || tState.meterFeedbackTimer > 0) {
          arcMeterFrame.active = true;
          arcMeterFrame.isTennis = true;
          arcMeterFrame.isThree = false;
          arcMeterFrame.contested = false;
          arcMeterFrame.charging = tState.charging;
          arcMeterFrame.anchorY = tState.meterAnchorY;
          arcMeterFrame.value = tState.meterDisplayValue;
          arcMeterFrame.greenMin = tState.meterDisplayGreenMin;
          arcMeterFrame.greenMax = tState.meterDisplayGreenMax;
          arcMeterFrame.fullMin = tState.meterDisplayFullMin;
          arcMeterFrame.tag = tState.meterDisplayLabel;
          arcMeterFrame.feedback = tState.charging ? '' : tState.meterFeedback;
          arcMeterFrame.feedbackLabel = tState.charging ? '' : tState.meterFeedbackLabel;
        }
      }
    } else {
      prevOnCourt = false;
      prevOnTennis = false;
      tennisHud.classList.add('hidden');
      driveCar(dt, activeCheckpoint);
    }
    hoopsScreen.show(hoopsShown);
    tennisScreen.show(tennisShown);

    gps.update(dt, !player.active && !world.blueLine.isRiding, inputs);

    const preX = player.active ? player.x : car.x;
    const preZ = player.active ? player.z : car.z;
    const blueLineRes = world.blueLine.update(dt, preX, preZ);
    if (blueLineRes.chimeTriggered) {
      audio.playMbtaChime();
    }
    if (blueLineRes.autoDisembark) {
      const p = blueLineRes.autoDisembark;
      player.placeAt(p.x, p.y, p.z, p.heading);
      cameraRig.snapTo(p.x, p.z, p.heading);
      syncOnFootUi(false, false);
      showToast(`🚇 Arrived at ${p.stationName} Station — Stepped onto platform!`, 3.2);
    }

    const rideState = world.blueLine.getRideState();
    if (rideState) {
      player.x = rideState.x;
      player.y = rideState.y;
      player.z = rideState.z;
      player.heading = rideState.heading;
    }

    if (aboard) {
      player.x = aboard.x;
      player.y = aboard.y;
      player.z = aboard.z;
      player.heading = aboard.heading;
    }

    const focusX = rideState ? rideState.x : player.active ? player.x : car.x;
    const focusZ = rideState ? rideState.z : player.active ? player.z : car.z;
    const focusHeading = rideState ? rideState.heading : player.active ? player.heading : car.heading;

    if (rideState) {
      blueLineHud.classList.remove('hidden');
      const dirLabel = rideState.direction === 'outbound' ? 'OUTBOUND' : 'INBOUND';
      setText(blueLineTitleEl, `MBTA BLUE LINE · ${dirLabel} → ${rideState.destination}`);
      setText(blueLineSubEl, rideState.doorsOpen
        ? `DOORS OPEN · ${rideState.atStationName?.toUpperCase()} STATION`
        : `NEXT STOP: ${rideState.nextStationName.toUpperCase()} · ${rideState.nextStationDistM}m`);
      setText(btnBlueLineAction, rideState.doorsOpen
        ? 'Exit Station (E)'
        : rideState.stopRequested
        ? 'Stop Requested'
        : 'Request Stop (E)');
      btnBlueLineAction.classList.toggle('stop-req', rideState.stopRequested && !rideState.doorsOpen);
      btnBlueLineAlt.classList.remove('hidden');
      setText(btnBlueLineAlt, rideState.camView === 'cab'
          ? 'Cab View (C)'
          : rideState.camView === 'window'
          ? 'Window (C)'
          : 'Rail Cam (C)');
    } else if (!aboard && !player.activeCourt && !tennis.activeCourt) {
      const prox = world.blueLine.getStationProximity(focusX, focusZ);
      if (prox && (player.active || prox.distM < 34)) {
        blueLineHud.classList.remove('hidden');
        setText(blueLineTitleEl, `${prox.station.shortName} · MBTA BLUE LINE`);
        const outEta = prox.nextOutboundSec === 0 ? 'BOARDING' : `${prox.nextOutboundSec}s`;
        const inEta = prox.nextInboundSec === 0 ? 'BOARDING' : `${prox.nextInboundSec}s`;
        setText(blueLineSubEl, `→ WONDERLAND: ${outEta}  ·  → BOWDOIN: ${inEta}`);
        btnBlueLineAction.classList.remove('stop-req');
        if (prox.boardingTrainIdx >= 0) {
          setText(btnBlueLineAction, player.active ? 'Board Train (E)' : 'Board Train');
          btnBlueLineAlt.classList.add('hidden');
        } else {
          setText(btnBlueLineAction, 'Call Next Train');
          btnBlueLineAlt.classList.add('hidden');
        }
      } else {
        blueLineHud.classList.add('hidden');
      }
    } else {
      blueLineHud.classList.add('hidden');
    }

    if (player.active) {
      traffic.update(dt, ctx.clock(), car, { x: focusX, y: rideState ? rideState.y : player.y, z: focusZ, on: rideState || aboard ? 'other' : 'foot' }, ctx.others.cars);
    }
    npcs.update(dt, view.setFromProjectionMatrix(viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)), camera.position);
    const livingAudio = livingWorld.update(dt, elapsed, focusX, focusZ);
    const focusY = rideState ? rideState.y : player.active ? player.y : car.y;
    weather.update(dt, focusX, focusY, focusZ, lastViewH * lastViewDpr);
    // New snow takes a while to cover everything, and to melt
    snowLies = snowLies === null ? currentWeather.lying : snowLies + Math.max(-dt / 6, Math.min(dt / 15, currentWeather.lying - snowLies));
    setSnow(snowLies, sky.look.nightFactor);
    audio.updateSpatialAmbience(
      getCoastXAtZ(focusZ) - focusX,
      elapsed,
      currentWeather.kind === 'rain' ? 0.4 + 0.6 * currentWeather.amount : 0,
      livingAudio.nearestJetDistM,
      blueLineRes.nearestTrainDistM,
      blueLineRes.trainMoving,
      livingAudio.nearestSeagullDistM
    );

    world.update(dt, elapsed, focusX, focusZ, ctx.clock());

    skyDome.uniforms.uTime.value = elapsed;
    skyDome.mesh.position.set(focusX, 0, focusZ);
    sunShadow.follow(focusX, focusY, focusZ, sky.look.sunPos, camera);

    cameraRig.update({
      dt,
      elapsed,
      onFoot: player.active && !aboard,
      onCourt: Boolean(player.activeCourt || tennis.activeCourt),
      x: focusX,
      y: focusY,
      z: focusZ,
      heading: focusHeading,
      speed: rideState ? rideState.speedMps : aboard ? aboard.speed : player.active ? player.speed : car.speed,
      vx: player.active || rideState ? 0 : car.vx,
      vz: player.active || rideState ? 0 : car.vz,
      steerAngle: aboard ? aboard.steer : car.steerAngle,
      isDrifting: aboard ? aboard.drifting : car.isDrifting,
      isBoosting: aboard ? aboard.boosting : car.isBoosting,
      isTwoWheeler: aboard ? Boolean(CAR_BODIES[aboard.car].isTwoWheeler) : !player.active && !rideState && car.isTwoWheeler(),
      isBicycle: aboard ? Boolean(CAR_BODIES[aboard.car].isBicycle) : !player.active && !rideState && car.isBicycle(),
      view: CAR_BODIES[aboard?.car ?? car.getModelId()].view,
      eyeRight: CAR_BODIES[aboard?.car ?? car.getModelId()].isTwoWheeler ? 0 : aboard && (aboard.seat % 2 === 1 ? 0.34 : aboard.seat === 4 ? 0 : undefined),
      impactShake: player.active || rideState ? 0 : car.impactShake,
      override:
        benchCameraOverride ??
        world.blueLine.getRideCameraOverride() ??
        park.view() ??
        tennis.getCameraOverride() ??
        player.getCameraOverride(),
    });
    const { mode } = cameraRig;
    rush.update(dt, aboard, !player.active && !rideState, Boolean(benchCameraOverride) || mode === 'aerial' || mode === 'orbit');
    postPipeline?.setRush(rush.blur);

    focus.x = focusX;
    focus.y = focusY;
    focus.z = focusZ;
    focus.heading = focusHeading;
    focus.on = rideState ? 'train' : aboard ? 'passenger' : player.active ? 'foot' : 'car';
    camera.updateMatrixWorld();
    for (const feature of features) feature.update(dt, elapsed);
    player.placeBall(dt);

    // Project NBA 2K27 / Pro Tennis curved arc meter directly beside the shooter with zero camera lag
    if (arcMeterFrame.active && player.active) {
      camera.updateMatrixWorld();
      _arcProj.set(player.x, arcMeterFrame.anchorY, player.z).project(camera);
      if (_arcProj.z <= 1) {
        const vw = window.innerWidth;
        const vh = window.innerHeight;
        const sx = THREE.MathUtils.clamp((_arcProj.x * 0.5 + 0.5) * vw + 34, 12, Math.max(12, vw - 135));
        const sy = THREE.MathUtils.clamp((-_arcProj.y * 0.5 + 0.5) * vh - 62, 68, Math.max(68, vh - 184));
        playerArcMeter.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;

        const gMin = THREE.MathUtils.clamp(arcMeterFrame.greenMin * 100, 0, 96);
        const gMax = THREE.MathUtils.clamp(arcMeterFrame.greenMax * 100, gMin + 4, 100);
        const val = THREE.MathUtils.clamp(arcMeterFrame.value * 100, 0, 100);

        arcMeterGreen.setAttribute('stroke-dasharray', `${(gMax - gMin).toFixed(1)} 100`);
        arcMeterGreen.setAttribute('stroke-dashoffset', `${(-gMin).toFixed(1)}`);
        const full = THREE.MathUtils.clamp(gMax - arcMeterFrame.fullMin * 100, 0, 100);
        arcMeterFull.setAttribute('stroke-dasharray', `${full.toFixed(1)} 100`);
        arcMeterFull.setAttribute('stroke-dashoffset', `${(full - gMax).toFixed(1)}`);
        arcMeterFull.style.opacity = full > 0.5 ? '1' : '0';
        arcMeterFill.setAttribute('stroke-dasharray', `${val.toFixed(1)} 100`);
        arcMeterFill.style.opacity = val > 0.5 ? '1' : '0';
        arcMeterTick.setAttribute('stroke-dasharray', '2.5 100');
        arcMeterTick.setAttribute('stroke-dashoffset', `${(-Math.max(0, val - 1.25)).toFixed(1)}`);

        const inGreen = arcMeterFrame.charging && val >= gMin && val <= gMax;
        const inLate = arcMeterFrame.charging && val > gMax;
        const fb = arcMeterFrame.feedback;
        playerArcMeter.classList.toggle('in-green', inGreen);
        playerArcMeter.classList.toggle('in-late', inLate);
        playerArcMeter.classList.toggle('result-green', fb === 'green');
        playerArcMeter.classList.toggle('result-early', fb === 'early');
        playerArcMeter.classList.toggle('result-late', fb === 'late');
        playerArcMeter.classList.toggle('result-miss', fb === 'miss');

        setText(arcMeterTag, arcMeterFrame.tag);
        arcMeterTag.classList.toggle('three', !arcMeterFrame.isTennis && arcMeterFrame.isThree);
        arcMeterTag.classList.toggle('tennis', arcMeterFrame.isTennis);
        arcMeterTag.classList.toggle('contested', !arcMeterFrame.isTennis && arcMeterFrame.contested);

        if (arcMeterFrame.feedbackLabel) {
          setText(arcMeterResult, arcMeterFrame.feedbackLabel);
          arcMeterResult.classList.remove('hidden');
          arcMeterResult.classList.toggle('green', fb === 'green');
          arcMeterResult.classList.toggle('warn', fb === 'early');
          arcMeterResult.classList.toggle('bad', fb === 'late' || fb === 'miss');
        } else {
          arcMeterResult.classList.add('hidden');
        }
        playerArcMeter.classList.remove('hidden');
      } else {
        playerArcMeter.classList.add('hidden');
      }
    } else {
      playerArcMeter.classList.add('hidden');
    }

    if (gameMode === 'run' && !player.active) {
      runTimer += dt;
      if (car.isDrifting) runScore += Math.round(dt * 120);
      setText(raceTimerEl, formatTime(runTimer));
      setText(raceScoreEl, String(runScore));

      const cp = runCourse[cpIndex];
      if (Math.hypot(car.x - cp.x, car.z - cp.z) < 16.5) {
        audio.playCheckpoint();
        runScore += 500;
        cpIndex++;
        if (cpIndex >= runCourse.length) {
          if (bestRunTime === null || runTimer < bestRunTime) {
            bestRunTime = runTimer;
            saveChoice('revere_race_best', runTimer.toFixed(1));
          }
          showToast(
            `Revere Tour Complete in ${formatTime(runTimer)} · Score ${runScore}! (Best ${formatTime(bestRunTime)})`,
            5.5
          );
          cpIndex = 0;
          runTimer = 0;
          runScore = 0;
        } else {
          showToast(`Reached ${cp.name}! Next → ${runCourse[cpIndex].name}`, 2.6);
        }
        world.checkpointMesh.position.set(
          runCourse[cpIndex].x,
          getTerrainHeight(runCourse[cpIndex].x, runCourse[cpIndex].z),
          runCourse[cpIndex].z
        );
        setText(raceCpEl, `${cpIndex === 0 ? runCourse.length : cpIndex} / ${runCourse.length}`);
        setText(raceTargetEl, runCourse[cpIndex].name);
      }
    } else {
      for (const lm of REVERE_LANDMARKS) {
        if (!discoveredIds.has(lm.id) && [lm, lm.stand].some((p) => p && Math.hypot(focusX - p.x, focusZ - p.z) < 26)) {
          discoveredIds.add(lm.id);
          audio.playCheckpoint();
          showToast(`Discovered ${lm.name} (${discoveredIds.size}/${REVERE_LANDMARKS.length})`, 3.0);
        }
      }
    }

    if (rideState || (player.active && !aboard)) audio.silenceEngine();
    if (rideState) {
      const trainMph = Math.round(rideState.speedMps * 2.237);
      setText(speedEl, String(trainMph));
      setText(gearEl, 'BL');
      boostBar.style.width = `${Math.min(100, Math.round((trainMph / 45) * 100))}%`;
      driftPill.classList.add('hidden');
      setText(camBadge, rideState.camView === 'cab' ? 'CAB' : rideState.camView === 'window' ? 'WINDOW' : 'RAIL');
    } else if (aboard) {
      const mph = Math.round(Math.abs(aboard.speed) * 2.237);
      setText(speedEl, String(mph));
      setText(gearEl, aboard.speed < -0.6 ? 'R' : mph < 2 ? 'N' : 'D');
      boostBar.style.width = '0%';
      driftPill.classList.toggle('hidden', !aboard.drifting);
      setText(camBadge, CAMERA_META[cameraRig.mode].badge);
      const engine = engineOf(aboard.car);
      const revs = engine ? gearbox.update(dt, engine, aboard.speed, null, aboard.drifting) : gearbox.now;
      audio.drive(engine, revs, { mph, drifting: aboard.drifting, nitro: aboard.boosting });
    } else if (player.active) {
      const walkMph = Math.round(Math.abs(player.speed) * 2.237);
      setText(speedEl, String(walkMph));
      setText(gearEl, player.activeCourt ? '🏀' : '🚶');
      boostBar.style.width = player.activeCourt ? '100%' : '0%';
      driftPill.classList.add('hidden');
      setText(camBadge, player.activeCourt ? 'COURT' : 'WALK');
    } else {
      const mph = car.getSpeedMph();
      setText(speedEl, String(mph));
      const engine = engineOf(car.getModelId(), car.streetModel?.id);
      const revs = engine ? gearbox.update(dt, engine, car.speed, car.throttle, car.isDrifting) : gearbox.now;
      setText(gearEl, !engine ? '🚲' : revs.gear < 0 ? 'R' : mph < 2 ? 'N' : String(Math.max(1, revs.gear)));
      boostBar.style.width = `${Math.round(car.boostEnergy * 100)}%`;
      driftPill.classList.toggle('hidden', !car.isDrifting);
      audio.drive(engine, revs, { mph, drifting: car.isDrifting, nitro: car.isBoosting });
    }
    setText(compassEl, compassCardinal(focusHeading));

    streetPollTimer += dt;
    if (streetPollTimer > 0.25) {
      streetPollTimer = 0;
      if (rideState) {
        setText(streetEl, `MBTA Blue Line → ${rideState.destination}`);
        setText(districtEl, rideState.doorsOpen
          ? `${rideState.atStationName} Station`
          : `Next: ${rideState.nextStationName}`);
      } else if (player.active && player.activeCourt) {
        setText(streetEl, player.activeCourt.name);
        setText(districtEl, player.activeCourt.neighborhood);
      } else {
        const nearest = snapToNearestRoad(focusX, focusZ, false);
        const nearAddr = world.collider.getNearestAddress(focusX, focusZ);
        setText(streetEl, !player.active && car.inWater
            ? 'Massachusetts Bay Surf'
            : nearAddr
            ? nearAddr
            : nearest.distSq < 900
            ? nearest.roadName
            : 'Revere Park · Off-Road');
        setText(districtEl, getDistrictName(focusX, focusZ));
      }
    }

    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) toastEl.classList.add('hidden');
    }

    if (player.active) {
      parkedCarPosScratch.x = car.x;
      parkedCarPosScratch.z = car.z;
    }
    minimapTimer += dt;
    if (minimapTimer >= 0.05) {
      minimapTimer = 0;
      minimap.render(
        focusX,
        focusZ,
        focusHeading,
        activeCheckpoint,
        player.active ? parkedCarPosScratch : null,
        gps.onMinimap(),
        dots.list()
      );
    }

    // Where to carry on next time
    spotAge += dt;
    if (spotAge > 2 && !car.inWater) {
      spotAge = 0;
      const last = profile.me.spot;
      if (!last || Math.hypot(last.x - car.x, last.z - car.z) > 1) {
        profile.change({ spot: { x: car.x, z: car.z, heading: car.heading } });
      }
    }
  };

  requestAnimationFrame(tick);
}

bootstrap().catch((err) => {
  console.error('02151 failed to start:', err);
  const webglError = document.getElementById('webgl-error');
  window.revereLoading?.close();
  document.getElementById('loading-overlay')?.classList.add('hidden');
  if (webglError) {
    webglError.classList.remove('hidden');
    const msg = err instanceof Error ? err.message : String(err);
    const sub = webglError.querySelector('.loading-subtitle');
    if (sub) {
      sub.innerHTML = `Could not initialize 3D view (${msg.replace(/</g, '&lt;')}). <a href="?quality=low" style="color:#38bdf8;text-decoration:underline;">Reload in Low Graphics Mode</a>.`;
    }
  }
});
