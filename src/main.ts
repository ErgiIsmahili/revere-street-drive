import './style.css';
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  REVERE_LANDMARKS,
  getDistrictName,
  snapToNearestRoad,
} from './data/revereCity';
import {
  buildRevereWorld,
  CityWorld,
  MapLayerMode,
  TimeOfDay,
} from './game/cityBuilder';
import { CarController, CarModelId, DriveInputs } from './game/carController';
import { TrafficSystem } from './game/traffic';
import { NpcSystem } from './game/npcs';
import { createSkyDome } from './game/textures';
import { DrivingAudio } from './game/audio';
import { MinimapRenderer } from './game/minimap';
import { PlayerOnFoot } from './game/playerOnFoot';
import { BenchTelemetry } from './game/bench';

type CameraMode = 'chase' | 'chase_far' | 'bumper' | 'hood' | 'cockpit' | 'orbit' | 'aerial';
type GameMode = 'roam' | 'run';

interface AtmospherePreset {
  skyTop: number;
  skyMid: number;
  skyHorizon: number;
  cloudColor: number;
  fogColor: number;
  fogNear: number;
  fogFar: number;
  sunColor: number;
  sunIntensity: number;
  sunPos: [number, number, number];
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  headlightOpacity: number;
  nightFactor: number;
  bloomStrength: number;
  bloomThreshold: number;
  exposure: number;
}

const ATMOSPHERES: Record<TimeOfDay, AtmospherePreset> = {
  golden: {
    skyTop: 0x1e355e,
    skyMid: 0xc26c76,
    skyHorizon: 0xffb36b,
    cloudColor: 0xffcfa0,
    fogColor: 0xe69f7d,
    fogNear: 340,
    fogFar: 1750,
    sunColor: 0xffc684,
    sunIntensity: 2.65,
    sunPos: [460, 125, -240],
    hemiSky: 0xffd7b5,
    hemiGround: 0x344354,
    hemiIntensity: 1.05,
    headlightOpacity: 0.22,
    nightFactor: 0.0,
    bloomStrength: 0.46,
    bloomThreshold: 0.86,
    exposure: 1.14,
  },
  day: {
    // Crisp Forza Horizon / GTA V coastal daylight!
    skyTop: 0x1a68c4,
    skyMid: 0x62b2ec,
    skyHorizon: 0xdcf0fe,
    cloudColor: 0xffffff,
    fogColor: 0xcbe4f7,
    fogNear: 520,
    fogFar: 2450,
    sunColor: 0xfff7e6,
    sunIntensity: 2.85,
    sunPos: [280, 390, 210],
    hemiSky: 0xdbf0ff,
    hemiGround: 0x4b5c4f,
    hemiIntensity: 1.15,
    headlightOpacity: 0.0,
    nightFactor: 0.0,
    bloomStrength: 0.22,
    bloomThreshold: 0.92,
    exposure: 1.1,
  },
  night: {
    skyTop: 0x050914,
    skyMid: 0x0d1b34,
    skyHorizon: 0x1e2b4a,
    cloudColor: 0x2b3e63,
    fogColor: 0x0e182e,
    fogNear: 200,
    fogFar: 1200,
    sunColor: 0x89b8f2,
    sunIntensity: 0.65,
    sunPos: [-200, 240, -160],
    hemiSky: 0x2e4c78,
    hemiGround: 0x0d131d,
    hemiIntensity: 0.68,
    headlightOpacity: 0.44,
    nightFactor: 1.0,
    bloomStrength: 0.58,
    bloomThreshold: 0.8,
    exposure: 1.16,
  },
};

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
  const loadingBar = document.getElementById('loading-bar')!;
  const loadingStatus = document.getElementById('loading-status')!;
  const webglError = document.getElementById('webgl-error')!;

  const isTouchDevice =
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    window.matchMedia('(pointer: coarse)').matches ||
    window.innerWidth <= 860;

  const setProgress = (pct: number, msg: string) => {
    loadingBar.style.width = `${pct}%`;
    loadingStatus.textContent = msg;
  };

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
  } catch {
    loadingOverlay.classList.add('hidden');
    webglError.classList.remove('hidden');
    return;
  }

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
    const dpr = Math.min(window.devicePixelRatio || 1, isTouchDevice ? 1.85 : 2.0);
    return { w, h, dpr };
  };

  const initView = getViewportSize();
  renderer.setPixelRatio(initView.dpr);
  renderer.setSize(initView.w, initView.h, false);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.14;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    62,
    initView.w / initView.h,
    0.4,
    3800
  );

  // Cinematic GTA-style post-processing pipeline (half-res bloom for smooth phone FPS!)
  const composer = new EffectComposer(renderer);
  composer.setPixelRatio(initView.dpr);
  composer.setSize(initView.w, initView.h);
  composer.addPass(new RenderPass(scene, camera));
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(
      Math.max(1, Math.floor((initView.w * initView.dpr) / 2)),
      Math.max(1, Math.floor((initView.h * initView.dpr) / 2))
    ),
    0.46,
    0.55,
    0.86
  );
  composer.addPass(bloomPass);
  composer.addPass(new OutputPass());
  let bloomEnabled = true;

  let lastViewW = initView.w;
  let lastViewH = initView.h;
  let lastViewDpr = initView.dpr;

  const syncViewportSize = () => {
    const { w, h, dpr } = getViewportSize();
    if (w === lastViewW && h === lastViewH && Math.abs(dpr - lastViewDpr) < 0.01) {
      return;
    }
    lastViewW = w;
    lastViewH = h;
    lastViewDpr = dpr;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(dpr);
    composer.setSize(w, h);
    bloomPass.setSize(
      Math.max(1, Math.floor((w * dpr) / 2)),
      Math.max(1, Math.floor((h * dpr) / 2))
    );
  };

  // Live PMREMGenerator sky reflection cubemap (powers clearcoat cars, wet asphalt & glossy glass!)
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  const envSky = createSkyDome();
  envSky.mesh.scale.setScalar(0.05);
  envScene.add(envSky.mesh);
  let currentEnvRT: THREE.WebGLRenderTarget | null = null;

  const rebuildEnvMap = (p: AtmospherePreset) => {
    envSky.uniforms.topColor.value.setHex(p.skyTop);
    envSky.uniforms.midColor.value.setHex(p.skyMid);
    envSky.uniforms.horizonColor.value.setHex(p.skyHorizon);
    envSky.uniforms.cloudColor.value.setHex(p.cloudColor);
    envSky.uniforms.sunDir.value.set(p.sunPos[0], p.sunPos[1], p.sunPos[2]).normalize();
    envSky.uniforms.sunColor.value.setHex(p.sunColor);
    envSky.uniforms.uNightFactor.value = p.nightFactor;
    const nextRT = pmrem.fromScene(envScene, 0.02);
    scene.environment = nextRT.texture;
    if (currentEnvRT) currentEnvRT.dispose();
    currentEnvRT = nextRT;
  };

  const skyDome = createSkyDome();
  scene.add(skyDome.mesh);

  const hemiLight = new THREE.HemisphereLight(0xffd7b5, 0x344354, 1.05);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xfff7e6, 2.85);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(isTouchDevice ? 1024 : 1536, isTouchDevice ? 1024 : 1536);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 950;
  const d = 96;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  sunLight.shadow.bias = -0.0004;
  sunLight.shadow.normalBias = 0.04;
  scene.add(sunLight);
  scene.add(sunLight.target);

  const world: CityWorld = await buildRevereWorld(renderer, setProgress);
  scene.add(world.group);

  const car = new CarController(scene);
  const startStop = REVERE_LANDMARKS[0];
  car.teleport(startStop.x, startStop.z, startStop.heading);
  world.update(0, 0, startStop.x, startStop.z);

  const traffic = new TrafficSystem(scene);
  const npcs = new NpcSystem(scene, isTouchDevice ? 58 : 80, world.getWalkSurfaceY);
  npcs.initAround(startStop.x, startStop.z);
  const minimap = new MinimapRenderer(
    document.getElementById('minimap-canvas') as HTMLCanvasElement
  );
  const audio = new DrivingAudio();
  const player = new PlayerOnFoot(scene, world.basketballCourts, world.getWalkSurfaceY, audio);

  let cameraMode: CameraMode = 'chase';
  let timeOfDay: TimeOfDay = 'day';
  let mapLayer: MapLayerMode = 'hybrid';
  let gameMode: GameMode = 'roam';

  const runCourse = REVERE_LANDMARKS;
  let cpIndex = 0;
  let runTimer = 0;
  let runScore = 0;
  let bestRunTime: number | null = null;
  const discoveredIds = new Set<string>([startStop.id]);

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
  const settingsPanel = document.getElementById('settings-panel')!;
  const travelList = document.getElementById('travel-list')!;
  const btnRoam = document.getElementById('btn-mode-roam')!;
  const btnRun = document.getElementById('btn-mode-run')!;
  const btnExitCar = document.getElementById('btn-exit-car')!;
  const btnCamCycle = document.getElementById('btn-cam-cycle')!;
  const btnAudio = document.getElementById('btn-audio')!;
  const touchControls = document.getElementById('touch-controls')!;
  const toggleTouchInput = document.getElementById('toggle-touch') as HTMLInputElement;
  const touchGasBtn = document.getElementById('touch-gas')!;
  const touchBrakeBtn = document.getElementById('touch-brake')!;
  const touchDriftBtn = document.getElementById('touch-drift')!;
  const touchBoostBtn = document.getElementById('touch-boost')!;
  const touchHornBtn = document.getElementById('touch-horn')!;
  const touchResetBtn = document.getElementById('touch-reset')!;

  // Basketball Court HUD Elements
  const hoopsHud = document.getElementById('hoops-hud')!;
  const hoopsCourtNameEl = document.getElementById('hoops-court-name')!;
  const hoopsScoreEl = document.getElementById('hoops-score')!;
  const hoopsFgEl = document.getElementById('hoops-fg')!;
  const hoopsStreakEl = document.getElementById('hoops-streak')!;
  const hoopsTimerWrap = document.getElementById('hoops-timer-wrap')!;
  const hoopsTimerEl = document.getElementById('hoops-timer')!;
  const btnShootout = document.getElementById('btn-shootout')!;
  const shotMeterWrap = document.getElementById('shot-meter-wrap')!;
  const shotRangeTag = document.getElementById('shot-range-tag')!;
  const shotMeterGreen = document.getElementById('shot-meter-green')!;
  const shotMeterNeedle = document.getElementById('shot-meter-needle')!;
  const hoopsCalloutEl = document.getElementById('hoops-callout')!;

  let toastTimer = 0;
  const showToast = (msg: string, duration = 2.8) => {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    toastTimer = duration;
  };

  const applyAtmosphere = (t: TimeOfDay) => {
    timeOfDay = t;
    const p = ATMOSPHERES[t];
    skyDome.uniforms.topColor.value.setHex(p.skyTop);
    skyDome.uniforms.midColor.value.setHex(p.skyMid);
    skyDome.uniforms.horizonColor.value.setHex(p.skyHorizon);
    skyDome.uniforms.cloudColor.value.setHex(p.cloudColor);
    skyDome.uniforms.sunDir.value.set(p.sunPos[0], p.sunPos[1], p.sunPos[2]).normalize();
    skyDome.uniforms.sunColor.value.setHex(p.sunColor);
    skyDome.uniforms.uNightFactor.value = p.nightFactor;

    rebuildEnvMap(p);

    scene.fog = new THREE.Fog(p.fogColor, p.fogNear, p.fogFar);
    sunLight.color.setHex(p.sunColor);
    sunLight.intensity = p.sunIntensity;
    hemiLight.color.setHex(p.hemiSky);
    hemiLight.groundColor.setHex(p.hemiGround);
    hemiLight.intensity = p.hemiIntensity;
    renderer.toneMappingExposure = p.exposure;
    bloomPass.strength = p.bloomStrength;
    bloomPass.threshold = p.bloomThreshold;

    world.setTimeAtmosphere(t);
    car.setHeadlightsIntensity(p.headlightOpacity);
    traffic.setNightOpacity(p.headlightOpacity * 0.75);
    document
      .querySelectorAll('#time-picker .chip-btn')
      .forEach((b) => b.classList.toggle('active', b.getAttribute('data-time') === t));
  };

  const applyMapLayer = (m: MapLayerMode) => {
    mapLayer = m;
    world.setMapLayer(m);
    document
      .querySelectorAll('#map-layer-picker .chip-btn')
      .forEach((b) => b.classList.toggle('active', b.getAttribute('data-layer') === m));
  };

  const CAMERA_ORDER: CameraMode[] = ['chase', 'chase_far', 'bumper', 'hood', 'cockpit', 'orbit', 'aerial'];
  const CAMERA_META: Record<CameraMode, { badge: string; label: string }> = {
    chase: { badge: 'CHASE', label: 'Chase Near' },
    chase_far: { badge: 'FAR', label: 'Chase Far (Wide)' },
    bumper: { badge: 'BUMPER', label: 'Bumper Cam' },
    hood: { badge: 'HOOD', label: 'Street Hood' },
    cockpit: { badge: 'DRIVER', label: 'Driver View' },
    orbit: { badge: '360°', label: 'Cinematic 360°' },
    aerial: { badge: 'AERIAL', label: 'Aerial Map' },
  };

  const applyCameraMode = (c: CameraMode) => {
    cameraMode = c;
    camBadge.textContent = CAMERA_META[c].badge;
    document
      .querySelectorAll('#camera-picker .chip-btn')
      .forEach((b) => b.classList.toggle('active', b.getAttribute('data-cam') === c));
  };

  const cycleCamera = () => {
    const next = CAMERA_ORDER[(CAMERA_ORDER.indexOf(cameraMode) + 1) % CAMERA_ORDER.length];
    applyCameraMode(next);
    showToast(`Camera: ${CAMERA_META[next].label}`, 1.4);
  };

  const setGameMode = (mode: GameMode) => {
    gameMode = mode;
    btnRoam.classList.toggle('active', mode === 'roam');
    btnRun.classList.toggle('active', mode === 'run');
    if (mode === 'run') {
      cpIndex = 1;
      runTimer = 0;
      runScore = 0;
      car.teleport(runCourse[0].x, runCourse[0].z, runCourse[0].heading);
      world.checkpointMesh.position.set(runCourse[cpIndex].x, 0, runCourse[cpIndex].z);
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

  const syncOnFootUi = (onCourt = false) => {
    const onFoot = player.active;
    document.body.classList.toggle('on-foot', onFoot);
    document.body.classList.toggle('on-court', onFoot && onCourt);
    btnExitCar.classList.toggle('on-foot', onFoot);
    btnExitCar.textContent = onFoot ? 'Enter Car' : 'Walk';
    touchGasBtn.textContent = onFoot ? 'WALK' : 'GAS';
    touchBrakeBtn.textContent = onFoot ? 'BACK' : 'REV';
    touchBoostBtn.textContent = onFoot ? 'Sprint' : 'Boost';
    touchHornBtn.textContent = onFoot ? 'Car' : 'Horn';
    touchResetBtn.textContent = onFoot ? (onCourt ? 'Ball' : 'Car') : 'Reset';
    touchDriftBtn.textContent = onFoot ? (onCourt ? '🏀 SHOOT' : 'Jump') : 'Drift';
    touchDriftBtn.classList.toggle('touch-shoot-btn', onFoot && onCourt);
    if (onFoot) {
      desktopHintsEl.innerHTML = onCourt
        ? '<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Dribble</span><span><kbd>Space</kbd> Hold &amp; Shoot</span><span><kbd>Shift</kbd> Sprint</span><span><kbd>R</kbd> Fresh Ball</span><span><kbd>E</kbd> Enter Car</span>'
        : '<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Walk</span><span><kbd>Shift</kbd> Sprint</span><span><kbd>Space</kbd> Jump</span><span><kbd>E</kbd> Enter Car</span>';
    } else {
      desktopHintsEl.innerHTML =
        '<span><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> Drive</span><span><kbd>Space</kbd> Drift</span><span><kbd>Shift</kbd> Boost</span><span><kbd>E</kbd> Walk</span><span><kbd>C</kbd> Camera</span><span><kbd>T</kbd> Time</span><span><kbd>H</kbd> Horn</span>';
    }
  };

  const toggleOnFoot = () => {
    if (player.active) {
      player.enterCar();
      hoopsHud.classList.add('hidden');
      syncOnFootUi(false);
      showToast('Back in the driver seat!', 1.8);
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
    player.exitCar(car.x, car.z, car.heading, world.collider);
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
    syncOnFootUi(Boolean(player.activeCourt));
    if (player.activeCourt) {
      showToast(`🏀 On ${player.activeCourt.name}! Hold SPACE or 🏀 SHOOT to shoot!`, 3.2);
    } else if (nearestCourtDist < 90) {
      showToast(`On foot! Walk ${Math.round(nearestCourtDist)}m to ${nearestCourtName} to play basketball!`, 3.2);
    } else {
      showToast('On foot! Explore Revere or Jump ▾ to a 🏀 basketball court!', 2.8);
    }
  };

  for (const lm of REVERE_LANDMARKS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'travel-item';
    btn.innerHTML = `<span class="travel-item-title">${lm.name}</span><span class="travel-item-sub">${lm.blurb}</span>`;
    btn.addEventListener('click', () => {
      if (player.active) {
        player.enterCar();
        hoopsHud.classList.add('hidden');
        syncOnFootUi(false);
      }
      car.teleport(lm.x, lm.z, lm.heading);
      npcs.initAround(lm.x, lm.z);
      streetEl.textContent = lm.name;
      travelPanel.classList.add('hidden');
      if (lm.name.includes('🏀')) {
        showToast(`${lm.name} — Tap "Walk" (or press E) to step out & hoop!`, 3.4);
      } else {
        showToast(`Jumped to ${lm.name}`);
      }
    });
    travelList.appendChild(btn);
  }

  btnRoam.addEventListener('click', () => setGameMode('roam'));
  btnRun.addEventListener('click', () => setGameMode('run'));
  btnExitCar.addEventListener('click', toggleOnFoot);
  btnCamCycle.addEventListener('click', cycleCamera);
  btnShootout.addEventListener('click', () => {
    const active = player.toggleShootout();
    btnShootout.classList.toggle('active', active);
    btnShootout.textContent = active ? 'Stop Game' : '60s Game';
  });

  document.getElementById('btn-fast-travel')!.addEventListener('click', () => {
    settingsPanel.classList.add('hidden');
    travelPanel.classList.toggle('hidden');
  });

  document.getElementById('btn-settings')!.addEventListener('click', () => {
    travelPanel.classList.add('hidden');
    settingsPanel.classList.toggle('hidden');
  });

  document.querySelectorAll('[data-close]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.getAttribute('data-close');
      if (target) document.getElementById(target)?.classList.add('hidden');
    });
  });

  btnAudio.addEventListener('click', () => {
    const on = audio.toggle();
    btnAudio.textContent = on ? '🔊' : '🔇';
    showToast(on ? 'Audio enabled' : 'Audio muted', 1.5);
  });

  document.querySelectorAll('#car-picker .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-car') as CarModelId;
      car.setCarModel(id);
      car.setHeadlightsIntensity(ATMOSPHERES[timeOfDay].headlightOpacity);
      document
        .querySelectorAll('#car-picker .chip-btn')
        .forEach((b) => b.classList.toggle('active', b === btn));
      showToast(`Switched to ${btn.textContent}`, 1.8);
    });
  });

  document.querySelectorAll('#map-layer-picker .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyMapLayer(btn.getAttribute('data-layer') as MapLayerMode);
    });
  });

  document.querySelectorAll('#time-picker .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyAtmosphere(btn.getAttribute('data-time') as TimeOfDay);
    });
  });

  document.querySelectorAll('#camera-picker .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyCameraMode(btn.getAttribute('data-cam') as CameraMode);
    });
  });

  (document.getElementById('toggle-bloom') as HTMLInputElement).addEventListener(
    'change',
    (e) => {
      bloomEnabled = (e.target as HTMLInputElement).checked;
      scene.environment = bloomEnabled && currentEnvRT ? currentEnvRT.texture : null;
      showToast(bloomEnabled ? 'Bloom & Reflections ON' : 'Performance Mode (Bloom OFF)', 1.6);
    }
  );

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

  const inputs: DriveInputs = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    handbrake: false,
    boost: false,
  };

  const setKey = (code: string, down: boolean) => {
    if (code === 'KeyW' || code === 'ArrowUp') inputs.forward = down;
    if (code === 'KeyS' || code === 'ArrowDown') inputs.backward = down;
    if (code === 'KeyA' || code === 'ArrowLeft') inputs.left = down;
    if (code === 'KeyD' || code === 'ArrowRight') inputs.right = down;
    if (code === 'Space') inputs.handbrake = down;
    if (code === 'ShiftLeft' || code === 'ShiftRight') inputs.boost = down;
  };

  window.addEventListener('keydown', (e) => {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
      e.preventDefault();
    }
    setKey(e.code, true);
    if (e.repeat) return;

    if (e.code === 'Escape') {
      travelPanel.classList.add('hidden');
      settingsPanel.classList.add('hidden');
      return;
    }

    if (e.code === 'KeyE' || e.code === 'KeyF') {
      toggleOnFoot();
    } else if (e.code === 'KeyC') {
      cycleCamera();
    } else if (e.code === 'KeyT') {
      const order: TimeOfDay[] = ['golden', 'day', 'night'];
      applyAtmosphere(order[(order.indexOf(timeOfDay) + 1) % order.length]);
    } else if (e.code === 'KeyM') {
      const order: MapLayerMode[] = ['hybrid', 'satellite', 'street'];
      applyMapLayer(order[(order.indexOf(mapLayer) + 1) % order.length]);
    } else if (e.code === 'KeyH') {
      if (!player.active) {
        audio.playHorn();
        npcs.reactToHorn(car.x, car.z);
      }
    } else if (e.code === 'KeyU') {
      const on = audio.toggle();
      btnAudio.textContent = on ? '🔊' : '🔇';
    } else if (e.code === 'KeyR') {
      if (player.active && player.activeCourt) {
        player.giveBall();
        showToast('Fresh basketball!', 1.2);
      } else if (!player.active) {
        const snapped = snapToNearestRoad(car.x, car.z, false);
        car.teleport(snapped.x, snapped.z, snapped.heading);
        showToast(`Reset onto ${snapped.roadName}`, 1.8);
      }
    }
  });

  window.addEventListener('keyup', (e) => setKey(e.code, false));
  window.addEventListener('blur', () => {
    inputs.forward = false;
    inputs.backward = false;
    inputs.left = false;
    inputs.right = false;
    inputs.handbrake = false;
    inputs.boost = false;
  });

  const setTouchVisible = (show: boolean) => {
    touchControls.classList.toggle('hidden', !show);
    toggleTouchInput.checked = show;
  };
  setTouchVisible(isTouchDevice);
  toggleTouchInput.addEventListener('change', () => setTouchVisible(toggleTouchInput.checked));

  // Block accidental iOS Safari pinch/double-tap zoom on the driving HUD
  const blockZoomGesture = (e: Event) => e.preventDefault();
  document.addEventListener('gesturestart', blockZoomGesture, { passive: false });
  document.addEventListener('gesturechange', blockZoomGesture, { passive: false });
  document.addEventListener('gestureend', blockZoomGesture, { passive: false });

  const bindHoldButton = (id: string, key: keyof DriveInputs) => {
    const el = document.getElementById(id)!;
    const activePointers = new Set<number>();
    const sync = () => {
      const held = activePointers.size > 0;
      inputs[key] = held;
      el.classList.toggle('pressed', held);
    };
    const on = (e: PointerEvent) => {
      e.preventDefault();
      activePointers.add(e.pointerId);
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore
      }
      sync();
    };
    const off = (e: PointerEvent) => {
      e.preventDefault();
      activePointers.delete(e.pointerId);
      sync();
    };
    el.addEventListener('pointerdown', on);
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('lostpointercapture', off);
  };

  bindHoldButton('touch-left', 'left');
  bindHoldButton('touch-right', 'right');
  bindHoldButton('touch-gas', 'forward');
  bindHoldButton('touch-brake', 'backward');
  bindHoldButton('touch-drift', 'handbrake');
  bindHoldButton('touch-boost', 'boost');

  document.getElementById('touch-horn')!.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (player.active) {
      toggleOnFoot();
      return;
    }
    if (!audio.isEnabled()) {
      audio.toggle();
      btnAudio.textContent = '🔊';
    }
    audio.playHorn();
    npcs.reactToHorn(car.x, car.z);
  });

  document.getElementById('touch-reset')!.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (player.active) {
      if (player.activeCourt) {
        player.giveBall();
        showToast('Fresh basketball!', 1.2);
      } else {
        toggleOnFoot();
      }
      return;
    }
    const snapped = snapToNearestRoad(car.x, car.z, false);
    car.teleport(snapped.x, snapped.z, snapped.heading);
    showToast(`Reset onto ${snapped.roadName}`, 1.8);
  });

  const scheduleViewportSync = () => {
    syncViewportSize();
    // Mobile browsers (especially iOS Safari) animate viewport dimensions across several frames on rotation
    requestAnimationFrame(syncViewportSize);
    setTimeout(syncViewportSize, 120);
    setTimeout(syncViewportSize, 320);
    setTimeout(syncViewportSize, 650);
  };

  window.addEventListener('resize', scheduleViewportSync);
  window.addEventListener('orientationchange', scheduleViewportSync);
  window.visualViewport?.addEventListener('resize', scheduleViewportSync);
  if (typeof ResizeObserver !== 'undefined') {
    const ro = new ResizeObserver(() => syncViewportSize());
    ro.observe(document.getElementById('app')!);
  }

  applyAtmosphere('day');
  setProgress(100, 'Ready to drive Revere!');
  setTimeout(() => {
    loadingOverlay.classList.add('hidden');
    topbar.classList.remove('hidden');
    bottomHud.classList.remove('hidden');
    showToast(
      isTouchDevice
        ? 'Revere Beach Blvd · Hold GAS & steer ◀ ▶ · Try Jump ▾ to Point of Pines or Beach St!'
        : 'Welcome to Street Level · Revere! Try Jump ▾ to Point of Pines or Shift for Nitro',
      3.8
    );
  }, 220);

  const initFwdX = Math.sin(car.heading);
  const initFwdZ = -Math.cos(car.heading);
  const camPos = new THREE.Vector3(car.x - initFwdX * 6.2, 2.2, car.z - initFwdZ * 6.2);
  const camTarget = new THREE.Vector3(car.x + initFwdX * 14, 1.18, car.z + initFwdZ * 14);
  const desiredCamPos = new THREE.Vector3();
  const desiredLook = new THREE.Vector3();
  let camRoll = 0;

  let lastTime = performance.now();
  let elapsed = 0;
  let streetPollTimer = 0;
  let prevOnCourt = false;
  const idleDriveInputs: DriveInputs = {
    forward: false,
    backward: false,
    left: false,
    right: false,
    handbrake: true,
    boost: false,
  };

  bench.attach(renderer, {
    teleportToLandmark: (id: string) => {
      const lm = REVERE_LANDMARKS.find((l) => l.id === id);
      if (!lm) return false;
      if (player.active) {
        player.enterCar();
        hoopsHud.classList.add('hidden');
        syncOnFootUi(false);
      }
      car.teleport(lm.x, lm.z, lm.heading);
      npcs.initAround(lm.x, lm.z);
      streetEl.textContent = lm.name;
      const fx = Math.sin(lm.heading);
      const fz = -Math.cos(lm.heading);
      camPos.set(lm.x - fx * 6.2, 2.2, lm.z - fz * 6.2);
      camTarget.set(lm.x + fx * 14, 1.18, lm.z + fz * 14);
      return true;
    },
    teleportTo: (x: number, z: number, heading = 0) => {
      if (player.active) {
        player.enterCar();
        hoopsHud.classList.add('hidden');
        syncOnFootUi(false);
      }
      car.teleport(x, z, heading);
      npcs.initAround(x, z);
      const fx = Math.sin(heading);
      const fz = -Math.cos(heading);
      camPos.set(x - fx * 6.2, 2.2, z - fz * 6.2);
      camTarget.set(x + fx * 14, 1.18, z + fz * 14);
    },
    setTimeOfDay: (t) => applyAtmosphere(t),
    setCameraMode: (c) => {
      if (CAMERA_ORDER.includes(c as CameraMode)) {
        applyCameraMode(c as CameraMode);
      }
    },
    enterOnFootAt: (x: number, z: number, heading = 0) => {
      car.vx = 0;
      car.vz = 0;
      car.speed = 0;
      car.teleport(x - 4, z - 4, heading);
      if (!player.active) {
        player.exitCar(x, z, heading, world.collider);
      }
      player.x = x;
      player.z = z;
      player.heading = heading;
      syncOnFootUi(Boolean(player.activeCourt));
    },
    exitOnFoot: () => {
      if (player.active) {
        player.enterCar();
        hoopsHud.classList.add('hidden');
        syncOnFootUi(false);
      }
    },
    getPosition: () => ({
      x: Math.round((player.active ? player.x : car.x) * 10) / 10,
      z: Math.round((player.active ? player.z : car.z) * 10) / 10,
      heading: Math.round((player.active ? player.heading : car.heading) * 1000) / 1000,
      onFoot: player.active,
    }),
  });

  const tick = (now: number) => {
    requestAnimationFrame(tick);
    if (document.hidden) {
      lastTime = now;
      return;
    }
    bench.beginFrame();
    syncViewportSize();
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    elapsed += dt;

    const activeCheckpoint =
      gameMode === 'run' && !player.active
        ? { x: runCourse[cpIndex].x, z: runCourse[cpIndex].z }
        : null;

    if (player.active) {
      car.update(dt, elapsed, idleDriveInputs, world.collider, null);
      const hoops = player.update(
        dt,
        {
          forward: inputs.forward,
          backward: inputs.backward,
          left: inputs.left,
          right: inputs.right,
          sprint: inputs.boost,
          shoot: inputs.handbrake,
        },
        world.collider,
        car.x,
        car.z
      );

      if (hoops.onCourt !== prevOnCourt) {
        prevOnCourt = hoops.onCourt;
        syncOnFootUi(hoops.onCourt);
      }

      // Live Basketball Court HUD & Shot Timing Meter
      hoopsHud.classList.toggle('hidden', !hoops.onCourt);
      if (hoops.onCourt) {
        hoopsCourtNameEl.textContent = `🏀 ${hoops.courtName}`;
        hoopsScoreEl.textContent = String(hoops.score);
        hoopsFgEl.textContent = `${hoops.makes}/${hoops.attempts}`;
        hoopsStreakEl.textContent = hoops.streak >= 3 ? `🔥${hoops.streak}` : String(hoops.streak);
        hoopsTimerWrap.classList.toggle('hidden', !hoops.shootoutActive);
        if (hoops.shootoutActive) {
          hoopsTimerEl.textContent = hoops.shootoutTime.toFixed(1);
        }
        btnShootout.classList.toggle('active', hoops.shootoutActive);
        btnShootout.textContent = hoops.shootoutActive ? 'Stop' : '60s Game';

        shotMeterWrap.classList.toggle('hidden', !hoops.charging);
        if (hoops.charging) {
          shotRangeTag.textContent = hoops.isThreeRange ? '3PT' : '2PT';
          shotRangeTag.classList.toggle('three', hoops.isThreeRange);
          shotMeterGreen.style.left = `${(hoops.greenMin * 100).toFixed(1)}%`;
          shotMeterGreen.style.width = `${((hoops.greenMax - hoops.greenMin) * 100).toFixed(1)}%`;
          shotMeterNeedle.style.left = `${(hoops.shotMeter * 100).toFixed(1)}%`;
        }

        if (hoops.callout) {
          hoopsCalloutEl.textContent = hoops.callout;
          hoopsCalloutEl.style.color = hoops.calloutColor;
          hoopsCalloutEl.classList.remove('hidden');
        } else {
          hoopsCalloutEl.classList.add('hidden');
        }
      }
    } else {
      prevOnCourt = false;
      car.update(dt, elapsed, inputs, world.collider, activeCheckpoint);
      const trafficHit = traffic.update(dt, car.x, car.z);
      if (trafficHit.hit) {
        car.x += trafficHit.pushX * 0.65;
        car.z += trafficHit.pushZ * 0.65;
        car.vx *= 0.65;
        car.vz *= 0.65;
      }
    }

    const focusX = player.active ? player.x : car.x;
    const focusZ = player.active ? player.z : car.z;
    const focusHeading = player.active ? player.heading : car.heading;

    if (player.active) {
      traffic.update(dt, focusX, focusZ);
    }
    npcs.update(dt, focusX, focusZ);

    world.update(dt, elapsed, focusX, focusZ);

    skyDome.uniforms.uTime.value = elapsed;
    skyDome.mesh.position.set(focusX, 0, focusZ);
    const sunOff = ATMOSPHERES[timeOfDay].sunPos;
    sunLight.position.set(focusX + sunOff[0] * 0.45, sunOff[1], focusZ + sunOff[2] * 0.45);
    sunLight.target.position.set(focusX, 0, focusZ);
    sunLight.target.updateMatrixWorld();

    const fwdX = Math.sin(focusHeading);
    const fwdZ = -Math.cos(focusHeading);
    const rightX = Math.cos(focusHeading);
    const rightZ = Math.sin(focusHeading);
    const absSpeed = Math.abs(player.active ? player.speed : car.speed);
    let targetRoll = 0;
    const portraitFovBoost = camera.aspect < 1 ? Math.min(16, (1 - camera.aspect) * 24) : 0;

    if (player.active) {
      // Smooth 3rd-person On-Foot & Basketball Court camera (wide enough to frame full jump-shot arc + hoop!)
      const onCourt = Boolean(player.activeCourt);
      const dist = onCourt ? 5.6 : 4.5;
      const height = onCourt ? 2.85 : 2.35;
      const lookY = onCourt ? 2.15 : 1.55;
      const lookAhead = onCourt ? 7.5 : 5.5;
      desiredCamPos.set(player.x - fwdX * dist, player.y + height, player.z - fwdZ * dist);
      desiredLook.set(player.x + fwdX * lookAhead, player.y + lookY, player.z + fwdZ * lookAhead);
      if (camPos.distanceToSquared(desiredCamPos) > 1200) {
        camPos.copy(desiredCamPos);
        camTarget.copy(desiredLook);
      } else {
        camPos.lerp(desiredCamPos, Math.min(1, dt * 8.5));
        camTarget.lerp(desiredLook, Math.min(1, dt * 11.5));
      }
      const targetFov = (onCourt ? 62 : 58) + portraitFovBoost * 0.85;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
    } else if (cameraMode === 'chase') {
      // Authentic Forza Horizon low-slung chase camera for realistic car-to-street proportions & speed feel
      const dist = 6.15 + Math.min(2.15, absSpeed * 0.026);
      const height = 2.18 + Math.min(0.45, absSpeed * 0.006);
      const lookAhead = 13.5 + Math.min(9.0, absSpeed * 0.11);
      desiredCamPos.set(car.x - fwdX * dist, height, car.z - fwdZ * dist);
      desiredLook.set(car.x + fwdX * lookAhead, 1.18, car.z + fwdZ * lookAhead);
      if (camPos.distanceToSquared(desiredCamPos) > 1600) {
        camPos.copy(desiredCamPos);
        camTarget.copy(desiredLook);
      } else {
        camPos.lerp(desiredCamPos, Math.min(1, dt * 8.5));
        camTarget.lerp(desiredLook, Math.min(1, dt * 12.5));
      }
      const targetFov = 60 + portraitFovBoost + Math.min(14, absSpeed * 0.17) + (car.isBoosting ? 5 : 0);
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 5.0);
      camera.updateProjectionMatrix();
      targetRoll = THREE.MathUtils.clamp(
        -car.steerAngle * Math.min(1, absSpeed / 26) * (car.isDrifting ? 0.075 : 0.038),
        -0.06,
        0.06
      );
    } else if (cameraMode === 'chase_far') {
      // Classic GTA wide high chase view — great visibility of both sides of Revere streets & houses!
      const dist = 9.4 + Math.min(2.8, absSpeed * 0.032);
      const height = 3.7 + Math.min(0.7, absSpeed * 0.008);
      const lookAhead = 15.0 + Math.min(10.0, absSpeed * 0.12);
      desiredCamPos.set(car.x - fwdX * dist, height, car.z - fwdZ * dist);
      desiredLook.set(car.x + fwdX * lookAhead, 1.35, car.z + fwdZ * lookAhead);
      if (camPos.distanceToSquared(desiredCamPos) > 1800) {
        camPos.copy(desiredCamPos);
        camTarget.copy(desiredLook);
      } else {
        camPos.lerp(desiredCamPos, Math.min(1, dt * 7.5));
        camTarget.lerp(desiredLook, Math.min(1, dt * 11.5));
      }
      const targetFov = 58 + portraitFovBoost + Math.min(12, absSpeed * 0.14) + (car.isBoosting ? 4 : 0);
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 5.0);
      camera.updateProjectionMatrix();
      targetRoll = THREE.MathUtils.clamp(-car.steerAngle * Math.min(1, absSpeed / 30) * 0.032, -0.045, 0.045);
    } else if (cameraMode === 'bumper') {
      // Intense low road-level bumper cam right ahead of the front splitter
      desiredCamPos.set(car.x + fwdX * 2.38, 0.68, car.z + fwdZ * 2.38);
      desiredLook.set(car.x + fwdX * 42, 0.72, car.z + fwdZ * 42);
      camPos.copy(desiredCamPos);
      camTarget.lerp(desiredLook, Math.min(1, dt * 22));
      const targetFov = 72 + portraitFovBoost * 0.6 + Math.min(13, absSpeed * 0.16) + (car.isBoosting ? 6 : 0);
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
      targetRoll = THREE.MathUtils.clamp(-car.steerAngle * Math.min(1, absSpeed / 26) * 0.03, -0.04, 0.04);
    } else if (cameraMode === 'hood') {
      // Clean over-the-hood driving cam clear of both Porsche & Camry windshield cowls and fenders
      desiredCamPos.set(car.x + fwdX * 1.12, 1.22, car.z + fwdZ * 1.12);
      desiredLook.set(car.x + fwdX * 38, 1.08, car.z + fwdZ * 38);
      camPos.copy(desiredCamPos);
      camTarget.lerp(desiredLook, Math.min(1, dt * 18));
      const targetFov = 68 + portraitFovBoost * 0.65 + Math.min(12, absSpeed * 0.15) + (car.isBoosting ? 5 : 0);
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
    } else if (cameraMode === 'cockpit') {
      // US left-hand driver roof-line POV clear of both Porsche & Camry canopies looking over the left hood
      desiredCamPos.set(
        car.x + fwdX * 0.36 - rightX * 0.34,
        1.58,
        car.z + fwdZ * 0.36 - rightZ * 0.34
      );
      desiredLook.set(
        car.x + fwdX * 34 - rightX * 0.18 + rightX * car.steerAngle * 2.2,
        1.22,
        car.z + fwdZ * 34 - rightZ * 0.18 + rightZ * car.steerAngle * 2.2
      );
      camPos.copy(desiredCamPos);
      camTarget.lerp(desiredLook, Math.min(1, dt * 20));
      const targetFov = 66 + portraitFovBoost * 0.65 + Math.min(10, absSpeed * 0.12) + (car.isBoosting ? 4 : 0);
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
      targetRoll = THREE.MathUtils.clamp(-car.steerAngle * Math.min(1, absSpeed / 28) * 0.025, -0.035, 0.035);
    } else if (cameraMode === 'orbit') {
      // Smooth 360° cinematic showcase & drift cam — great for admiring cars, houses & addresses!
      const orbitAng = car.heading + Math.PI * 0.78 + elapsed * 0.36;
      const radius = 7.4 + Math.min(2.0, absSpeed * 0.025);
      desiredCamPos.set(
        car.x + Math.sin(orbitAng) * radius,
        2.35 + Math.sin(elapsed * 0.55) * 0.25,
        car.z - Math.cos(orbitAng) * radius
      );
      desiredLook.set(car.x + fwdX * 1.4, 1.05, car.z + fwdZ * 1.4);
      if (camPos.distanceToSquared(desiredCamPos) > 1600) {
        camPos.copy(desiredCamPos);
        camTarget.copy(desiredLook);
      } else {
        camPos.lerp(desiredCamPos, Math.min(1, dt * 7.0));
        camTarget.lerp(desiredLook, Math.min(1, dt * 11.0));
      }
      const targetFov = 54 + portraitFovBoost * 0.7;
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 5);
        camera.updateProjectionMatrix();
      }
    } else {
      desiredCamPos.set(car.x - fwdX * 36, 92, car.z - fwdZ * 36);
      desiredLook.set(car.x + fwdX * 18, 0, car.z + fwdZ * 18);
      camPos.lerp(desiredCamPos, Math.min(1, dt * 4.5));
      camTarget.lerp(desiredLook, Math.min(1, dt * 6.5));
      const aerialFov = 54 + portraitFovBoost * 0.5;
      if (Math.abs(camera.fov - aerialFov) > 0.1) {
        camera.fov += (aerialFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
    }

    camRoll += (targetRoll - camRoll) * Math.min(1, dt * 7);
    camera.position.copy(camPos);
    if (!player.active && car.isBoosting && cameraMode !== 'aerial') {
      camera.position.x += (Math.random() - 0.5) * 0.08;
      camera.position.y += (Math.random() - 0.5) * 0.06;
    }
    camera.lookAt(camTarget);
    if (Math.abs(camRoll) > 0.0005) {
      camera.rotateZ(camRoll);
    }

    if (gameMode === 'run' && !player.active) {
      runTimer += dt;
      if (car.isDrifting) runScore += Math.round(dt * 120);
      raceTimerEl.textContent = formatTime(runTimer);
      raceScoreEl.textContent = String(runScore);

      const cp = runCourse[cpIndex];
      if (Math.hypot(car.x - cp.x, car.z - cp.z) < 16.5) {
        audio.playCheckpoint();
        runScore += 500;
        cpIndex++;
        if (cpIndex >= runCourse.length) {
          if (bestRunTime === null || runTimer < bestRunTime) bestRunTime = runTimer;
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
        world.checkpointMesh.position.set(runCourse[cpIndex].x, 0, runCourse[cpIndex].z);
        raceCpEl.textContent = `${cpIndex === 0 ? runCourse.length : cpIndex} / ${runCourse.length}`;
        raceTargetEl.textContent = runCourse[cpIndex].name;
      }
    } else {
      for (const lm of REVERE_LANDMARKS) {
        if (!discoveredIds.has(lm.id) && Math.hypot(focusX - lm.x, focusZ - lm.z) < 26) {
          discoveredIds.add(lm.id);
          audio.playCheckpoint();
          showToast(`Discovered ${lm.name} (${discoveredIds.size}/${REVERE_LANDMARKS.length})`, 3.0);
        }
      }
    }

    if (player.active) {
      const walkMph = Math.round(Math.abs(player.speed) * 2.237);
      speedEl.textContent = String(walkMph);
      gearEl.textContent = player.activeCourt ? '🏀' : '🚶';
      boostBar.style.width = player.activeCourt ? '100%' : '0%';
      driftPill.classList.add('hidden');
      camBadge.textContent = player.activeCourt ? 'COURT' : 'WALK';
    } else {
      const mph = car.getSpeedMph();
      speedEl.textContent = String(mph);
      gearEl.textContent =
        car.speed < -0.6
          ? 'R'
          : mph < 2
          ? 'N'
          : mph < 32
          ? '1'
          : mph < 60
          ? '2'
          : mph < 92
          ? '3'
          : mph < 128
          ? '4'
          : mph < 162
          ? '5'
          : '6';
      boostBar.style.width = `${Math.round(car.boostEnergy * 100)}%`;
      driftPill.classList.toggle('hidden', !car.isDrifting);
      audio.update(mph, car.isDrifting, car.isBoosting);
    }
    compassEl.textContent = compassCardinal(focusHeading);

    streetPollTimer += dt;
    if (streetPollTimer > 0.25) {
      streetPollTimer = 0;
      if (player.active && player.activeCourt) {
        streetEl.textContent = player.activeCourt.name;
        districtEl.textContent = player.activeCourt.neighborhood;
      } else {
        const nearest = snapToNearestRoad(focusX, focusZ, false);
        const nearAddr = world.collider.getNearestAddress(focusX, focusZ);
        streetEl.textContent =
          !player.active && car.inWater
            ? 'Massachusetts Bay Surf'
            : nearAddr
            ? nearAddr
            : nearest.distSq < 900
            ? nearest.roadName
            : 'Revere Park · Off-Road';
        districtEl.textContent = getDistrictName(focusX, focusZ);
      }
    }

    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) toastEl.classList.add('hidden');
    }

    minimap.render(
      focusX,
      focusZ,
      focusHeading,
      activeCheckpoint,
      player.active ? { x: car.x, z: car.z } : null
    );
    if (bloomEnabled) {
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
    bench.endFrame(performance.now());
  };

  requestAnimationFrame(tick);
}

void bootstrap();
