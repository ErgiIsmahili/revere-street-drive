import './style.css';
import * as THREE from 'three';
import {
  REVERE_LANDMARKS,
  getDistrictName,
  latLngToWorld,
  snapToNearestRoad,
  worldToLatLng,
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
import { GoogleMapsDriveEngine } from './game/googleDrive';

type AppView = 'google3d' | 'streetview' | 'arcade';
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

function compassCardinalDeg(deg: number): string {
  const norm = ((deg % 360) + 360) % 360;
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(norm / 45) % 8];
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${s < 10 ? '0' : ''}${s.toFixed(1)}`;
}

interface ArcadeRuntime {
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  skyDome: ReturnType<typeof createSkyDome>;
  hemiLight: THREE.HemisphereLight;
  sunLight: THREE.DirectionalLight;
  world: CityWorld;
  car: CarController;
  traffic: TrafficSystem;
  minimap: MinimapRenderer;
  camPos: THREE.Vector3;
  camTarget: THREE.Vector3;
}

async function bootstrap(): Promise<void> {
  const canvas = document.getElementById('revere-canvas') as HTMLCanvasElement;
  const svContainer = document.getElementById('streetview-container')!;
  const g3dContainer = document.getElementById('google3d-container')!;
  const cockpitOverlay = document.getElementById('cockpit-overlay')!;
  const steeringWheelEl = document.getElementById('steering-wheel')!;
  const mapsErrorBanner = document.getElementById('maps-error-banner')!;
  const mapsErrorText = document.getElementById('maps-error-text')!;

  const loadingOverlay = document.getElementById('loading-overlay')!;
  const loadingBar = document.getElementById('loading-bar')!;
  const loadingStatus = document.getElementById('loading-status')!;
  const webglError = document.getElementById('webgl-error')!;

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
  const minimapShell = document.getElementById('minimap-shell')!;
  const googleCompassPill = document.getElementById('google-compass-pill')!;
  const googleCompassDir = document.getElementById('google-compass-dir')!;
  const googleCompassDeg = document.getElementById('google-compass-deg')!;
  const arcadeAttribution = document.getElementById('arcade-attribution')!;

  const raceHud = document.getElementById('race-hud')!;
  const raceCpEl = document.getElementById('race-cp')!;
  const raceTargetEl = document.getElementById('race-target')!;
  const raceTimerEl = document.getElementById('race-timer')!;
  const raceMetricLabel = document.getElementById('race-metric-label')!;
  const raceScoreEl = document.getElementById('race-score')!;
  const toastEl = document.getElementById('toast-banner')!;
  const travelPanel = document.getElementById('travel-panel')!;
  const settingsPanel = document.getElementById('settings-panel')!;
  const travelList = document.getElementById('travel-list')!;
  const googleOptionsSection = document.getElementById('google-options-section')!;
  const arcadeOptionsSection = document.getElementById('arcade-options-section')!;

  const btnViewSv = document.getElementById('btn-view-sv')!;
  const btnViewG3d = document.getElementById('btn-view-g3d')!;
  const btnViewArcade = document.getElementById('btn-view-arcade')!;
  const btnCruise = document.getElementById('btn-cruise')!;
  const btnCamCycle = document.getElementById('btn-cam-cycle')!;
  const btnModeRoam = document.getElementById('btn-mode-roam')!;
  const btnModeRun = document.getElementById('btn-mode-run')!;
  const btnAudio = document.getElementById('btn-audio')!;
  const touchControls = document.getElementById('touch-controls')!;
  const toggleTouchInput = document.getElementById('toggle-touch') as HTMLInputElement;

  const isTouchDevice =
    'ontouchstart' in window ||
    navigator.maxTouchPoints > 0 ||
    window.matchMedia('(pointer: coarse)').matches ||
    window.innerWidth <= 860;

  const audio = new DrivingAudio();

  let toastTimer = 0;
  const showToast = (msg: string, duration = 2.8) => {
    toastEl.textContent = msg;
    toastEl.classList.remove('hidden');
    toastTimer = duration;
  };

  const setProgress = (pct: number, msg: string) => {
    loadingBar.style.width = `${pct}%`;
    loadingStatus.textContent = msg;
  };

  const googleDrive = new GoogleMapsDriveEngine(svContainer, g3dContainer, {
    onStatus: (street, detail) => {
      streetEl.textContent = street;
      districtEl.textContent = detail;
    },
    onError: (msg) => {
      mapsErrorText.textContent = msg;
      mapsErrorBanner.classList.remove('hidden');
    },
    onClearError: () => {
      mapsErrorBanner.classList.add('hidden');
    },
    onToast: (msg, sec) => showToast(msg, sec ?? 2.4),
    onCheckpointChime: () => audio.playCheckpoint(),
    onRaceUpdate: (active, cpLabel, targetName, timerSec, distMeters) => {
      if (activeView !== 'google3d') return;
      raceHud.classList.toggle('hidden', !active);
      if (active) {
        raceCpEl.textContent = cpLabel;
        raceTargetEl.textContent = targetName;
        raceTimerEl.textContent = formatTime(timerSec);
        raceMetricLabel.textContent = 'DIST';
        raceScoreEl.textContent = `${distMeters}m`;
      }
    },
  });

  // Shared state
  let activeView: AppView = 'google3d';
  let cameraMode: CameraMode = 'chase';
  let timeOfDay: TimeOfDay = 'golden';
  let mapLayer: MapLayerMode = 'hybrid';
  let gameMode: GameMode = 'roam';

  const runCourse = REVERE_LANDMARKS;
  let cpIndex = 0;
  let runTimer = 0;
  let runScore = 0;
  let bestRunTime: number | null = null;
  const discoveredIds = new Set<string>([REVERE_LANDMARKS[0].id]);

  // Lazy-loaded Offline Arcade Runtime
  let arcade: ArcadeRuntime | null = null;
  let arcadeInitPromise: Promise<ArcadeRuntime | null> | null = null;

  const applyArcadeAtmosphere = (t: TimeOfDay) => {
    timeOfDay = t;
    document
      .querySelectorAll('#time-picker .chip-btn')
      .forEach((b) => b.classList.toggle('active', b.getAttribute('data-time') === t));
    if (!arcade) return;
    const p = ATMOSPHERES[t];
    arcade.skyDome.uniforms.topColor.value.setHex(p.skyTop);
    arcade.skyDome.uniforms.midColor.value.setHex(p.skyMid);
    arcade.skyDome.uniforms.horizonColor.value.setHex(p.skyHorizon);
    arcade.skyDome.uniforms.sunDir.value.set(p.sunPos[0], p.sunPos[1], p.sunPos[2]).normalize();
    arcade.skyDome.uniforms.sunColor.value.setHex(p.sunColor);
    arcade.scene.fog = new THREE.Fog(p.fogColor, p.fogNear, p.fogFar);
    arcade.sunLight.color.setHex(p.sunColor);
    arcade.sunLight.intensity = p.sunIntensity;
    arcade.hemiLight.color.setHex(p.hemiSky);
    arcade.hemiLight.groundColor.setHex(p.hemiGround);
    arcade.hemiLight.intensity = p.hemiIntensity;
    arcade.world.setTimeAtmosphere(t);
    arcade.car.setHeadlightsIntensity(p.headlightOpacity);
    arcade.traffic.setNightOpacity(p.headlightOpacity * 0.75);
  };

  const applyArcadeMapLayer = (m: MapLayerMode) => {
    mapLayer = m;
    document
      .querySelectorAll('#map-layer-picker .chip-btn')
      .forEach((b) => b.classList.toggle('active', b.getAttribute('data-layer') === m));
    arcade?.world.setMapLayer(m);
  };

  const applyArcadeCamera = (c: CameraMode) => {
    cameraMode = c;
    if (activeView === 'arcade') {
      camBadge.textContent = c === 'chase' ? 'CHASE' : c === 'hood' ? 'HOOD' : 'AERIAL';
    }
    document
      .querySelectorAll('#camera-picker .chip-btn')
      .forEach((b) => b.classList.toggle('active', b.getAttribute('data-cam') === c));
  };

  const ensureArcadeRuntime = async (): Promise<ArcadeRuntime | null> => {
    if (arcade) return arcade;
    if (arcadeInitPromise) return arcadeInitPromise;

    arcadeInitPromise = (async () => {
      loadingOverlay.classList.remove('hidden');
      setProgress(12, 'Loading Offline 3D Revere…');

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
        return null;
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

      const skyDome = createSkyDome();
      scene.add(skyDome.mesh);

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

      const world = await buildRevereWorld(renderer, setProgress);
      scene.add(world.group);

      const car = new CarController(scene);
      car.setCarModel(googleDrive.carModelId);
      const start = REVERE_LANDMARKS[0];
      car.teleport(start.x, start.z, start.heading);

      const traffic = new TrafficSystem(scene);
      const minimap = new MinimapRenderer(
        document.getElementById('minimap-canvas') as HTMLCanvasElement
      );

      arcade = {
        renderer,
        scene,
        camera,
        skyDome,
        hemiLight,
        sunLight,
        world,
        car,
        traffic,
        minimap,
        camPos: new THREE.Vector3(car.x, 12, car.z + 22),
        camTarget: new THREE.Vector3(car.x, 2, car.z),
      };

      applyArcadeAtmosphere(timeOfDay);
      applyArcadeMapLayer(mapLayer);
      setProgress(100, 'Offline 3D ready!');
      setTimeout(() => loadingOverlay.classList.add('hidden'), 180);
      return arcade;
    })();

    return arcadeInitPromise;
  };

  const getCurrentLatLngHeading = (): { lat: number; lng: number; headingDeg: number } => {
    if (activeView === 'arcade' && arcade) {
      const { lat, lng } = worldToLatLng(arcade.car.x, arcade.car.z);
      return { lat, lng, headingDeg: (arcade.car.heading * 180) / Math.PI };
    }
    if (googleDrive.activeKind) {
      return { lat: googleDrive.lat, lng: googleDrive.lng, headingDeg: googleDrive.headingDeg };
    }
    const start = REVERE_LANDMARKS[0];
    return { lat: start.lat, lng: start.lng, headingDeg: (start.heading * 180) / Math.PI };
  };

  const switchView = async (view: AppView) => {
    const pos = getCurrentLatLngHeading();
    activeView = view;

    btnViewG3d.classList.toggle('active', view === 'google3d');
    btnViewSv.classList.toggle('active', view === 'streetview');
    btnViewArcade.classList.toggle('active', view === 'arcade');

    const isGoogle = view === 'streetview' || view === 'google3d';
    googleOptionsSection.classList.toggle('hidden', !isGoogle);
    arcadeOptionsSection.classList.toggle('hidden', isGoogle);
    btnCruise.classList.toggle('hidden', !isGoogle);
    googleCompassPill.classList.toggle('hidden', !isGoogle);
    minimapShell.classList.toggle('hidden', isGoogle);
    arcadeAttribution.classList.toggle('hidden', isGoogle);

    if (isGoogle) {
      canvas.classList.add('hidden');
      // Show steering wheel cockpit only in Street View (in 3D Drive you see your actual 3D car!)
      cockpitOverlay.classList.toggle('hidden', view !== 'streetview');
      camBadge.textContent =
        view === 'streetview' ? 'STREET' : googleDrive.cam3dPreset.toUpperCase();
      btnCruise.classList.toggle('active', googleDrive.autoCruise);
      if (view !== 'google3d') {
        raceHud.classList.add('hidden');
      }

      const ok = await googleDrive.activate(view, pos.lat, pos.lng, pos.headingDeg);
      if (ok) {
        showToast(
          view === 'google3d'
            ? '3D Car on Photorealistic Revere · Hold GAS & ◀ ▶ · Tap Street View at any house!'
            : 'Real Street View · Hold GAS to drive, drag 360° to inspect every house',
          3.6
        );
      }
    } else {
      googleDrive.deactivate();
      mapsErrorBanner.classList.add('hidden');
      cockpitOverlay.classList.add('hidden');
      btnCruise.classList.remove('active');
      raceHud.classList.toggle('hidden', gameMode !== 'run');
      canvas.classList.remove('hidden');
      const rt = await ensureArcadeRuntime();
      if (rt) {
        const w = latLngToWorld(pos.lat, pos.lng);
        const snapped = snapToNearestRoad(w.x, w.z, false);
        rt.car.teleport(snapped.x, snapped.z, snapped.heading);
        applyArcadeCamera(cameraMode);
        showToast('Offline 3D Arcade · AI Traffic & Drift Mode', 2.6);
      }
    }
  };

  // Populate Fast Travel landmarks (works across ALL 3 views!)
  for (const lm of REVERE_LANDMARKS) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'travel-item';
    btn.innerHTML = `<span class="travel-item-title">${lm.name}</span><span class="travel-item-sub">${lm.blurb}</span>`;
    btn.addEventListener('click', () => {
      travelPanel.classList.add('hidden');
      if (activeView === 'arcade' && arcade) {
        arcade.car.teleport(lm.x, lm.z, lm.heading);
        showToast(`Jumped to ${lm.name}`);
      } else {
        void googleDrive.jumpTo(lm.lat, lm.lng, (lm.heading * 180) / Math.PI, lm.name);
      }
    });
    travelList.appendChild(btn);
  }

  // Wire Topbar & Garage buttons
  btnViewG3d.addEventListener('click', () => void switchView('google3d'));
  btnViewSv.addEventListener('click', () => void switchView('streetview'));
  btnViewArcade.addEventListener('click', () => void switchView('arcade'));
  document.getElementById('btn-fallback-arcade')!.addEventListener('click', () => {
    void switchView('arcade');
  });

  btnCruise.addEventListener('click', () => {
    const on = googleDrive.toggleAutoCruise();
    btnCruise.classList.toggle('active', on);
    showToast(on ? 'Auto-Cruise ON · Steer ◀ ▶ to turn' : 'Auto-Cruise paused', 2.0);
  });

  const cycleCamera = () => {
    if (activeView === 'google3d') {
      const label = googleDrive.cycle3DCamera();
      camBadge.textContent = label;
      showToast(`3D Camera: ${label}`, 1.5);
    } else if (activeView === 'streetview') {
      googleDrive.lookSide(45);
      showToast('Turned view +45° to inspect houses', 1.4);
    } else {
      const order: CameraMode[] = ['chase', 'hood', 'aerial'];
      const next = order[(order.indexOf(cameraMode) + 1) % order.length];
      applyArcadeCamera(next);
      showToast(`Camera: ${next.toUpperCase()}`, 1.4);
    }
  };
  btnCamCycle.addEventListener('click', cycleCamera);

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
    showToast(on ? 'Engine audio enabled' : 'Audio muted', 1.5);
  });

  document.getElementById('btn-look-left')!.addEventListener('click', () => googleDrive.lookSide(-45));
  document.getElementById('btn-look-right')!.addEventListener('click', () => googleDrive.lookSide(45));
  (document.getElementById('toggle-3d-labels') as HTMLInputElement).addEventListener('change', (e) => {
    googleDrive.set3DLabels((e.target as HTMLInputElement).checked);
  });

  const setDriveGameMode = (mode: GameMode) => {
    gameMode = mode;
    btnModeRoam.classList.toggle('active', mode === 'roam');
    btnModeRun.classList.toggle('active', mode === 'run');
    settingsPanel.classList.add('hidden');

    if (activeView === 'google3d') {
      googleDrive.setRaceActive(mode === 'run');
      return;
    }
    if (activeView === 'streetview') {
      if (mode === 'run') {
        void switchView('google3d').then(() => googleDrive.setRaceActive(true));
      }
      return;
    }

    if (!arcade) return;
    if (mode === 'run') {
      cpIndex = 1;
      runTimer = 0;
      runScore = 0;
      arcade.car.teleport(runCourse[0].x, runCourse[0].z, runCourse[0].heading);
      arcade.world.checkpointMesh.position.set(runCourse[cpIndex].x, 0, runCourse[cpIndex].z);
      arcade.world.checkpointMesh.visible = true;
      raceHud.classList.remove('hidden');
      raceCpEl.textContent = `${cpIndex} / ${runCourse.length}`;
      raceTargetEl.textContent = runCourse[cpIndex].name;
      raceMetricLabel.textContent = 'PTS';
      raceScoreEl.textContent = '0';
      showToast(`Race started! Head to ${runCourse[cpIndex].name}`, 3.0);
    } else {
      arcade.world.checkpointMesh.visible = false;
      raceHud.classList.add('hidden');
      showToast('Free Roam — Explore Revere, MA');
    }
  };
  btnModeRoam.addEventListener('click', () => setDriveGameMode('roam'));
  btnModeRun.addEventListener('click', () => setDriveGameMode('run'));

  // Shared 3D Vehicle picker (updates BOTH Photorealistic 3D Car AND Offline 3D Car!)
  document.querySelectorAll('#car-picker .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.getAttribute('data-car') as CarModelId;
      googleDrive.setCarModel(id);
      arcade?.car.setCarModel(id);
      arcade?.car.setHeadlightsIntensity(ATMOSPHERES[timeOfDay].headlightOpacity);
      document
        .querySelectorAll('#car-picker .chip-btn')
        .forEach((b) => b.classList.toggle('active', b === btn));
      showToast(`Switched to ${btn.textContent}`, 1.8);
    });
  });

  document.querySelectorAll('#map-layer-picker .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyArcadeMapLayer(btn.getAttribute('data-layer') as MapLayerMode);
    });
  });

  document.querySelectorAll('#time-picker .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyArcadeAtmosphere(btn.getAttribute('data-time') as TimeOfDay);
    });
  });

  document.querySelectorAll('#camera-picker .chip-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      applyArcadeCamera(btn.getAttribute('data-cam') as CameraMode);
    });
  });

  (document.getElementById('toggle-buildings') as HTMLInputElement).addEventListener('change', (e) => {
    if (arcade) arcade.world.buildingsGroup.visible = (e.target as HTMLInputElement).checked;
  });

  (document.getElementById('toggle-beacons') as HTMLInputElement).addEventListener('change', (e) => {
    if (arcade) arcade.world.beaconsGroup.visible = (e.target as HTMLInputElement).checked;
  });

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
    } else if (e.code === 'KeyT' && activeView === 'arcade') {
      const order: TimeOfDay[] = ['golden', 'day', 'night'];
      applyArcadeAtmosphere(order[(order.indexOf(timeOfDay) + 1) % order.length]);
    } else if (e.code === 'KeyM' && activeView === 'arcade') {
      const order: MapLayerMode[] = ['hybrid', 'satellite', 'street'];
      applyArcadeMapLayer(order[(order.indexOf(mapLayer) + 1) % order.length]);
    } else if (e.code === 'KeyH') {
      audio.playHorn();
    } else if (e.code === 'KeyU') {
      const on = audio.toggle();
      btnAudio.textContent = on ? '🔊' : '🔇';
    } else if (e.code === 'KeyR') {
      const start = REVERE_LANDMARKS[0];
      if (activeView === 'arcade' && arcade) {
        const snapped = snapToNearestRoad(arcade.car.x, arcade.car.z, false);
        arcade.car.teleport(snapped.x, snapped.z, snapped.heading);
        showToast(`Reset onto ${snapped.roadName}`, 1.8);
      } else {
        void googleDrive.jumpTo(start.lat, start.lng, (start.heading * 180) / Math.PI, start.name);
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

  // Multi-Touch Phone Pedals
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
        // Ignore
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
    if (activeView === 'arcade' && arcade) {
      const snapped = snapToNearestRoad(arcade.car.x, arcade.car.z, false);
      arcade.car.teleport(snapped.x, snapped.z, snapped.heading);
      showToast(`Reset onto ${snapped.roadName}`, 1.8);
    } else {
      const start = REVERE_LANDMARKS[0];
      void googleDrive.jumpTo(start.lat, start.lng, (start.heading * 180) / Math.PI, start.name);
    }
  });

  window.addEventListener('resize', () => {
    if (arcade) {
      arcade.camera.aspect = window.innerWidth / window.innerHeight;
      arcade.camera.updateProjectionMatrix();
      arcade.renderer.setSize(window.innerWidth, window.innerHeight);
    }
  });

  // Boot straight into 3D Car Drive on Google Photorealistic 3D Revere!
  const canUseGoogle =
    googleDrive.hasApiKey() && window.location.protocol.startsWith('http');

  topbar.classList.remove('hidden');
  bottomHud.classList.remove('hidden');

  if (canUseGoogle) {
    setProgress(70, 'Spawning your 3D car on Photorealistic Revere Beach Blvd…');
    await switchView('google3d');
    setProgress(100, 'Ready!');
    loadingOverlay.classList.add('hidden');
  } else {
    await switchView('arcade');
  }

  // Main animation loop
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

    if (toastTimer > 0) {
      toastTimer -= dt;
      if (toastTimer <= 0) toastEl.classList.add('hidden');
    }

    if (activeView === 'streetview' || activeView === 'google3d') {
      googleDrive.update(dt, inputs);
      btnCruise.classList.toggle('active', googleDrive.autoCruise);

      const mph = Math.round(googleDrive.speedMph);
      speedEl.textContent = String(mph);
      gearEl.textContent = inputs.backward ? 'R' : mph > 0 ? 'D' : 'P';
      boostBar.style.width = inputs.boost ? '100%' : '65%';
      driftPill.classList.toggle('hidden', !googleDrive.isDrifting);

      const deg = Math.round(googleDrive.headingDeg);
      googleCompassDir.textContent = compassCardinalDeg(deg);
      googleCompassDeg.textContent = `${deg}°`;
      steeringWheelEl.style.transform = `rotate(${Math.round(googleDrive.getSteerVisual() * 52)}deg)`;

      audio.update(mph, googleDrive.isDrifting, inputs.boost);
      return;
    }

    if (!arcade) return;
    const { car, world, traffic, skyDome, sunLight, scene, camera, renderer, minimap, camPos, camTarget } =
      arcade;

    const activeCheckpoint =
      gameMode === 'run' ? { x: runCourse[cpIndex].x, z: runCourse[cpIndex].z } : null;

    car.update(dt, elapsed, inputs, world.collider, activeCheckpoint);
    const trafficHit = traffic.update(dt, car.x, car.z);
    if (trafficHit.hit) {
      car.x += trafficHit.pushX * 0.65;
      car.z += trafficHit.pushZ * 0.65;
      car.vx *= 0.65;
      car.vz *= 0.65;
    }
    world.update(dt, elapsed);

    skyDome.mesh.position.set(car.x, 0, car.z);
    const sunOff = ATMOSPHERES[timeOfDay].sunPos;
    sunLight.position.set(car.x + sunOff[0] * 0.45, sunOff[1], car.z + sunOff[2] * 0.45);
    sunLight.target.position.set(car.x, 0, car.z);
    sunLight.target.updateMatrixWorld();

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

    if (gameMode === 'run') {
      runTimer += dt;
      if (car.isDrifting) runScore += Math.round(dt * 120);
      raceTimerEl.textContent = formatTime(runTimer);
      raceMetricLabel.textContent = 'PTS';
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
        if (!discoveredIds.has(lm.id) && Math.hypot(car.x - lm.x, car.z - lm.z) < 26) {
          discoveredIds.add(lm.id);
          audio.playCheckpoint();
          showToast(`Discovered ${lm.name} (${discoveredIds.size}/${REVERE_LANDMARKS.length})`, 3.0);
        }
      }
    }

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
    compassEl.textContent = compassCardinalDeg((car.heading * 180) / Math.PI);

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

    audio.update(mph, car.isDrifting, car.isBoosting);
    minimap.render(car.x, car.z, car.heading, activeCheckpoint);
    renderer.render(scene, camera);
  };

  requestAnimationFrame(tick);
}

void bootstrap();
