import './style.css';
import * as THREE from 'three';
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
import { createSkyDome } from './game/textures';
import { DrivingAudio } from './game/audio';
import { MinimapRenderer } from './game/minimap';

type CameraMode = 'chase' | 'hood' | 'aerial';
type GameMode = 'roam' | 'run';

interface AtmospherePreset {
  skyTop: number;
  skyMid: number;
  skyHorizon: number;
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
}

const ATMOSPHERES: Record<TimeOfDay, AtmospherePreset> = {
  golden: {
    skyTop: 0x28456c,
    skyMid: 0xa4716d,
    skyHorizon: 0xf4b277,
    fogColor: 0xdfa783,
    fogNear: 360,
    fogFar: 1750,
    sunColor: 0xffc78c,
    sunIntensity: 2.4,
    sunPos: [420, 165, -240],
    hemiSky: 0xffe4c8,
    hemiGround: 0x3b4856,
    hemiIntensity: 1.0,
    headlightOpacity: 0.16,
  },
  day: {
    skyTop: 0x2f7ec4,
    skyMid: 0x7cb9e4,
    skyHorizon: 0xd4eaf7,
    fogColor: 0xc2e2f4,
    fogNear: 440,
    fogFar: 1950,
    sunColor: 0xfff8eb,
    sunIntensity: 2.5,
    sunPos: [260, 420, 180],
    hemiSky: 0xdcf0ff,
    hemiGround: 0x4d5952,
    hemiIntensity: 1.08,
    headlightOpacity: 0.0,
  },
  night: {
    skyTop: 0x060b16,
    skyMid: 0x0e1a30,
    skyHorizon: 0x1b2c47,
    fogColor: 0x101c31,
    fogNear: 210,
    fogFar: 1200,
    sunColor: 0x89b2e6,
    sunIntensity: 0.58,
    sunPos: [-200, 280, -160],
    hemiSky: 0x2c456b,
    hemiGround: 0x0e141c,
    hemiIntensity: 0.62,
    headlightOpacity: 0.36,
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
  const canvas = document.getElementById('revere-canvas') as HTMLCanvasElement;
  const loadingOverlay = document.getElementById('loading-overlay')!;
  const loadingBar = document.getElementById('loading-bar')!;
  const loadingStatus = document.getElementById('loading-status')!;
  const webglError = document.getElementById('webgl-error')!;

  const isTouchDevice =
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    window.matchMedia('(pointer: coarse)').matches ||
    window.innerWidth <= 820;

  const setProgress = (pct: number, msg: string) => {
    loadingBar.style.width = `${pct}%`;
    loadingStatus.textContent = msg;
  };

  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !isTouchDevice,
      powerPreference: 'high-performance',
    });
  } catch {
    loadingOverlay.classList.add('hidden');
    webglError.classList.remove('hidden');
    return;
  }

  renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouchDevice ? 1.5 : 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    62,
    window.innerWidth / window.innerHeight,
    0.4,
    2800
  );

  // Gradient atmospheric sky dome
  const skyDome = createSkyDome();
  scene.add(skyDome.mesh);

  // Lights
  const hemiLight = new THREE.HemisphereLight(0xffe4c8, 0x3b4856, 1.0);
  scene.add(hemiLight);

  const sunLight = new THREE.DirectionalLight(0xffc78c, 2.4);
  sunLight.castShadow = true;
  sunLight.shadow.mapSize.set(isTouchDevice ? 512 : 1024, isTouchDevice ? 512 : 1024);
  sunLight.shadow.camera.near = 20;
  sunLight.shadow.camera.far = 900;
  const d = 140;
  sunLight.shadow.camera.left = -d;
  sunLight.shadow.camera.right = d;
  sunLight.shadow.camera.top = d;
  sunLight.shadow.camera.bottom = -d;
  scene.add(sunLight);
  scene.add(sunLight.target);

  // Build real Revere, Massachusetts 3D world
  const world: CityWorld = await buildRevereWorld(renderer, setProgress);
  scene.add(world.group);

  // Build car + AI traffic + minimap + audio
  const car = new CarController(scene);
  const startStop = REVERE_LANDMARKS[0];
  car.teleport(startStop.x, startStop.z, startStop.heading);

  const traffic = new TrafficSystem(scene);

  const minimap = new MinimapRenderer(
    document.getElementById('minimap-canvas') as HTMLCanvasElement
  );
  const audio = new DrivingAudio();

  // State
  let cameraMode: CameraMode = 'chase';
  let timeOfDay: TimeOfDay = 'golden';
  let mapLayer: MapLayerMode = 'hybrid';
  let gameMode: GameMode = 'roam';

  // Checkpoint Run state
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
  const btnCamCycle = document.getElementById('btn-cam-cycle')!;
  const btnAudio = document.getElementById('btn-audio')!;
  const touchControls = document.getElementById('touch-controls')!;
  const toggleTouchInput = document.getElementById('toggle-touch') as HTMLInputElement;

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
    skyDome.uniforms.sunDir.value.set(p.sunPos[0], p.sunPos[1], p.sunPos[2]).normalize();
    skyDome.uniforms.sunColor.value.setHex(p.sunColor);

    scene.fog = new THREE.Fog(p.fogColor, p.fogNear, p.fogFar);
    sunLight.color.setHex(p.sunColor);
    sunLight.intensity = p.sunIntensity;
    hemiLight.color.setHex(p.hemiSky);
    hemiLight.groundColor.setHex(p.hemiGround);
    hemiLight.intensity = p.hemiIntensity;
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

  const applyCameraMode = (c: CameraMode) => {
    cameraMode = c;
    camBadge.textContent = c === 'chase' ? 'CHASE' : c === 'hood' ? 'HOOD' : 'AERIAL';
    document
      .querySelectorAll('#camera-picker .chip-btn')
      .forEach((b) => b.classList.toggle('active', b.getAttribute('data-cam') === c));
  };

  const cycleCamera = () => {
    const order: CameraMode[] = ['chase', 'hood', 'aerial'];
    const next = order[(order.indexOf(cameraMode) + 1) % order.length];
    applyCameraMode(next);
    showToast(
      `Camera: ${next === 'chase' ? 'Chase Cam' : next === 'hood' ? 'Street Hood' : 'Aerial Map'}`,
      1.4
    );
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

  // Populate Fast Travel landmarks
  for (const lm of REVERE_LANDMARKS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'travel-item';
    btn.innerHTML = `<span class="travel-item-title">${lm.name}</span><span class="travel-item-sub">${lm.blurb}</span>`;
    btn.addEventListener('click', () => {
      car.teleport(lm.x, lm.z, lm.heading);
      travelPanel.classList.add('hidden');
      showToast(`Jumped to ${lm.name}`);
    });
    travelList.appendChild(btn);
  }

  // Wire HUD Buttons
  btnRoam.addEventListener('click', () => setGameMode('roam'));
  btnRun.addEventListener('click', () => setGameMode('run'));
  btnCamCycle.addEventListener('click', () => cycleCamera());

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
    showToast(on ? 'Engine audio enabled' : 'Audio muted', 1.6);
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
      const layer = btn.getAttribute('data-layer') as MapLayerMode;
      applyMapLayer(layer);
    });
  });

  document.querySelectorAll('#time-picker .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const t = btn.getAttribute('data-time') as TimeOfDay;
      applyAtmosphere(t);
    });
  });

  document.querySelectorAll('#camera-picker .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const c = btn.getAttribute('data-cam') as CameraMode;
      applyCameraMode(c);
    });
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

  // Inputs (Keyboard + Multi-Touch)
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

    if (e.code === 'KeyC') {
      cycleCamera();
    } else if (e.code === 'KeyT') {
      const order: TimeOfDay[] = ['golden', 'day', 'night'];
      applyAtmosphere(order[(order.indexOf(timeOfDay) + 1) % order.length]);
    } else if (e.code === 'KeyM') {
      const order: MapLayerMode[] = ['hybrid', 'satellite', 'street'];
      applyMapLayer(order[(order.indexOf(mapLayer) + 1) % order.length]);
    } else if (e.code === 'KeyH') {
      audio.playHorn();
    } else if (e.code === 'KeyU') {
      const on = audio.toggle();
      btnAudio.textContent = on ? '🔊' : '🔇';
    } else if (e.code === 'KeyR') {
      const snapped = snapToNearestRoad(car.x, car.z, false);
      car.teleport(snapped.x, snapped.z, snapped.heading);
      showToast(`Reset onto ${snapped.roadName}`, 1.8);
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

  // Multi-Touch Controls
  const setTouchVisible = (show: boolean) => {
    touchControls.classList.toggle('hidden', !show);
    toggleTouchInput.checked = show;
  };
  setTouchVisible(isTouchDevice);
  toggleTouchInput.addEventListener('change', () => setTouchVisible(toggleTouchInput.checked));

  const bindHoldButton = (id: string, key: keyof DriveInputs) => {
    const el = document.getElementById(id)!;
    const on = (e: PointerEvent) => {
      e.preventDefault();
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        // Ignore capture failures
      }
      inputs[key] = true;
      el.classList.add('pressed');
    };
    const off = (e: PointerEvent) => {
      e.preventDefault();
      inputs[key] = false;
      el.classList.remove('pressed');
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
    if (!audio.isEnabled()) {
      audio.toggle();
      btnAudio.textContent = '🔊';
    }
    audio.playHorn();
  });

  document.getElementById('touch-reset')!.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const snapped = snapToNearestRoad(car.x, car.z, false);
    car.teleport(snapped.x, snapped.z, snapped.heading);
    showToast(`Reset onto ${snapped.roadName}`, 1.8);
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // Apply initial atmosphere & finish loading
  applyAtmosphere('golden');
  setProgress(100, 'Ready to drive Revere!');
  setTimeout(() => {
    loadingOverlay.classList.add('hidden');
    topbar.classList.remove('hidden');
    bottomHud.classList.remove('hidden');
    showToast(
      isTouchDevice
        ? 'Revere Beach Blvd · Hold GAS & steer with ◀ ▶ · Try Cam → Street Hood!'
        : 'Welcome to Revere Beach Blvd! Try Street Hood view (C) to see storefronts up close',
      4.0
    );
  }, 240);

  const camPos = new THREE.Vector3(car.x, 12, car.z + 22);
  const camTarget = new THREE.Vector3(car.x, 2, car.z);
  const desiredCamPos = new THREE.Vector3();
  const desiredLook = new THREE.Vector3();

  let lastTime = performance.now();
  let elapsed = 0;
  let streetPollTimer = 0;

  const tick = (now: number) => {
    requestAnimationFrame(tick);
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;
    elapsed += dt;

    const activeCheckpoint =
      gameMode === 'run' ? { x: runCourse[cpIndex].x, z: runCourse[cpIndex].z } : null;

    car.update(dt, elapsed, inputs, world.collider, activeCheckpoint);

    // Update living AI traffic & soft collision push
    const trafficHit = traffic.update(dt, car.x, car.z);
    if (trafficHit.hit) {
      car.x += trafficHit.pushX * 0.65;
      car.z += trafficHit.pushZ * 0.65;
      car.vx *= 0.65;
      car.vz *= 0.65;
    }

    world.update(dt, elapsed);

    // Keep sky dome & sun shadow centered around car
    skyDome.mesh.position.set(car.x, 0, car.z);
    const sunOff = ATMOSPHERES[timeOfDay].sunPos;
    sunLight.position.set(car.x + sunOff[0] * 0.45, sunOff[1], car.z + sunOff[2] * 0.45);
    sunLight.target.position.set(car.x, 0, car.z);
    sunLight.target.updateMatrixWorld();

    // Camera tracking
    const fwdX = Math.sin(car.heading);
    const fwdZ = -Math.cos(car.heading);

    if (cameraMode === 'chase') {
      const dist = 11.2 + Math.abs(car.speed) * 0.14;
      const height = 5.1 + Math.abs(car.speed) * 0.04;
      desiredCamPos.set(car.x - fwdX * dist, height, car.z - fwdZ * dist);
      desiredLook.set(car.x + fwdX * 15, 2.0, car.z + fwdZ * 15);
      camPos.lerp(desiredCamPos, Math.min(1, dt * 6.5));
      camTarget.lerp(desiredLook, Math.min(1, dt * 9.5));
      const targetFov = 62 + Math.min(14, Math.abs(car.speed) * 0.32) + (car.isBoosting ? 6 : 0);
      camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
      camera.updateProjectionMatrix();
    } else if (cameraMode === 'hood') {
      desiredCamPos.set(car.x + fwdX * 0.55, 1.62, car.z + fwdZ * 0.55);
      desiredLook.set(car.x + fwdX * 38, 1.55, car.z + fwdZ * 38);
      camPos.copy(desiredCamPos);
      camTarget.lerp(desiredLook, Math.min(1, dt * 18));
      const targetFov = 72 + (car.isBoosting ? 5 : 0);
      if (Math.abs(camera.fov - targetFov) > 0.1) {
        camera.fov += (targetFov - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
    } else {
      desiredCamPos.set(car.x - fwdX * 36, 92, car.z - fwdZ * 36);
      desiredLook.set(car.x + fwdX * 18, 0, car.z + fwdZ * 18);
      camPos.lerp(desiredCamPos, Math.min(1, dt * 4.5));
      camTarget.lerp(desiredLook, Math.min(1, dt * 6.5));
      if (Math.abs(camera.fov - 54) > 0.1) {
        camera.fov += (54 - camera.fov) * Math.min(1, dt * 6);
        camera.updateProjectionMatrix();
      }
    }

    camera.position.copy(camPos);
    camera.lookAt(camTarget);

    // Checkpoint Run & Landmark Discovery
    if (gameMode === 'run') {
      runTimer += dt;
      if (car.isDrifting) {
        runScore += Math.round(dt * 120);
      }
      raceTimerEl.textContent = formatTime(runTimer);
      raceScoreEl.textContent = String(runScore);

      const cp = runCourse[cpIndex];
      const distToCp = Math.hypot(car.x - cp.x, car.z - cp.z);
      if (distToCp < 16.5) {
        audio.playCheckpoint();
        runScore += 500;
        cpIndex++;
        if (cpIndex >= runCourse.length) {
          if (bestRunTime === null || runTimer < bestRunTime) {
            bestRunTime = runTimer;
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
        world.checkpointMesh.position.set(runCourse[cpIndex].x, 0, runCourse[cpIndex].z);
        raceCpEl.textContent = `${cpIndex === 0 ? runCourse.length : cpIndex} / ${runCourse.length}`;
        raceTargetEl.textContent = runCourse[cpIndex].name;
      }
    } else {
      for (const lm of REVERE_LANDMARKS) {
        if (!discoveredIds.has(lm.id)) {
          if (Math.hypot(car.x - lm.x, car.z - lm.z) < 26) {
            discoveredIds.add(lm.id);
            audio.playCheckpoint();
            showToast(`Discovered ${lm.name} (${discoveredIds.size}/${REVERE_LANDMARKS.length})`, 3.0);
          }
        }
      }
    }

    // Update HUD readouts
    const mph = car.getSpeedMph();
    speedEl.textContent = String(mph);
    gearEl.textContent =
      car.speed < -0.6
        ? 'R'
        : mph < 2
        ? 'N'
        : mph < 18
        ? '1'
        : mph < 34
        ? '2'
        : mph < 52
        ? '3'
        : mph < 68
        ? '4'
        : '5';
    boostBar.style.width = `${Math.round(car.boostEnergy * 100)}%`;
    driftPill.classList.toggle('hidden', !car.isDrifting);
    compassEl.textContent = compassCardinal(car.heading);

    streetPollTimer += dt;
    if (streetPollTimer > 0.25) {
      streetPollTimer = 0;
      const nearest = snapToNearestRoad(car.x, car.z, false);
      streetEl.textContent = car.inWater
        ? 'Massachusetts Bay Surf'
        : nearest.distSq < 900
        ? nearest.roadName
        : 'Off-Road · Revere';
      districtEl.textContent = getDistrictName(car.x, car.z);
    }

    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) {
        toastEl.classList.add('hidden');
      }
    }

    audio.update(mph, car.isDrifting, car.isBoosting);
    minimap.render(car.x, car.z, car.heading, activeCheckpoint);

    renderer.render(scene, camera);
  };

  requestAnimationFrame(tick);
}

void bootstrap();
