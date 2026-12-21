import { setOptions, importLibrary } from '@googlemaps/js-api-loader';
import { CarModelId, DriveInputs } from './carController';
import { REVERE_LANDMARKS } from '../data/revereCity';

export type GoogleViewKind = 'streetview' | 'google3d';
export type Google3DCamPreset = 'chase' | 'closeup' | 'aerial';

export interface GoogleDriveCallbacks {
  onStatus: (street: string, detail: string) => void;
  onError: (msg: string) => void;
  onClearError: () => void;
  onToast: (msg: string, sec?: number) => void;
  onCheckpointChime: () => void;
  onRaceUpdate: (active: boolean, cpLabel: string, targetName: string, timerSec: number, distMeters: number) => void;
}

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function angleDiffDeg(a: number, b: number): number {
  let d = normalizeDeg(a) - normalizeDeg(b);
  if (d > 180) d -= 360;
  if (d < -180) d += 360;
  return d;
}

function haversineMeters(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371000;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

const CAM3D_PRESETS: Record<Google3DCamPreset, { range: number; tilt: number; label: string }> = {
  chase: { range: 24, tilt: 78, label: 'CHASE' },
  closeup: { range: 14, tilt: 82, label: 'CLOSE' },
  aerial: { range: 76, tilt: 66, label: 'WIDE' },
};

const CAR_GLB_PATHS: Record<CarModelId, string> = {
  coupe: './cars/coupe.glb',
  muscle: './cars/muscle.glb',
  van: './cars/van.glb',
  police: './cars/police.glb',
};

/**
 * Manages live Google Maps Platform driving views:
 * 1) Photorealistic 3D Drive (Map3DElement + Model3DElement 3D car + Marker3DElement checkpoints)
 * 2) Real Street View Drive (StreetViewPanorama + StreetViewService)
 */
export class GoogleMapsDriveEngine {
  private svContainer: HTMLElement;
  private map3dContainer: HTMLElement;
  private cb: GoogleDriveCallbacks;

  private apiKey: string;
  private loaderConfigured = false;
  private authFailed = false;

  private svLib: google.maps.StreetViewLibrary | null = null;
  private svService: google.maps.StreetViewService | null = null;
  private panorama: google.maps.StreetViewPanorama | null = null;

  private maps3dLib: google.maps.Maps3DLibrary | null = null;
  private map3d: google.maps.maps3d.Map3DElement | null = null;
  private carModel: google.maps.maps3d.Model3DElement | null = null;
  private checkpointMarker: google.maps.maps3d.Marker3DElement | null = null;

  public activeKind: GoogleViewKind | null = null;
  public lat = 42.4071;
  public lng = -70.9911;
  public headingDeg = 12;
  public camHeadingDeg = 12;
  public speedMph = 0;
  public autoCruise = false;
  public cam3dPreset: Google3DCamPreset = 'chase';
  public labels3dEnabled = true;
  public carModelId: CarModelId = 'coupe';
  public isDrifting = false;

  // Photorealistic 3D Checkpoint Race state
  public raceActive = false;
  private raceCpIndex = 1;
  private raceTimer = 0;

  private svStepCooldown = 0;
  private svStepping = false;
  private velMps = 0;
  private steerVisual = 0;
  private driftSlipDeg = 0;
  private lastPanoDescription = 'Revere Beach Blvd';

  constructor(
    svContainer: HTMLElement,
    map3dContainer: HTMLElement,
    cb: GoogleDriveCallbacks
  ) {
    this.svContainer = svContainer;
    this.map3dContainer = map3dContainer;
    this.cb = cb;
    this.apiKey = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';

    (window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
      this.authFailed = true;
      this.autoCruise = false;
      this.cb.onError(
        'Google Maps authentication failed (gm_authFailure). Check that billing is linked on revere-ma-drive-2026, Maps JavaScript API is enabled, and your key allows this site.'
      );
    };
  }

  public hasApiKey(): boolean {
    return this.apiKey.trim().length > 0;
  }

  public getSteerVisual(): number {
    return this.steerVisual;
  }

  private resolveCarSrc(id: CarModelId): string {
    return new URL(CAR_GLB_PATHS[id], window.location.href).toString();
  }

  private ensureLoader(): boolean {
    if (!this.hasApiKey()) {
      this.cb.onError(
        'Missing VITE_GOOGLE_MAPS_API_KEY. Configure your restricted Maps JavaScript API key to enable Photorealistic 3D Drive & Real Street View.'
      );
      return false;
    }
    if (this.authFailed) return false;
    if (!this.loaderConfigured) {
      setOptions({
        key: this.apiKey,
        v: 'weekly',
        language: 'en',
        region: 'US',
      });
      this.loaderConfigured = true;
    }
    return true;
  }

  public async activate(
    kind: GoogleViewKind,
    lat: number,
    lng: number,
    headingDeg: number
  ): Promise<boolean> {
    if (!this.ensureLoader()) return false;
    this.cb.onClearError();

    this.lat = lat;
    this.lng = lng;
    this.headingDeg = normalizeDeg(headingDeg);
    this.camHeadingDeg = this.headingDeg;
    this.velMps = 0;
    this.speedMph = 0;
    this.driftSlipDeg = 0;
    this.activeKind = kind;

    if (kind === 'streetview') {
      this.map3dContainer.classList.add('hidden');
      this.svContainer.classList.remove('hidden');
      return this.initOrMoveStreetView(lat, lng, this.headingDeg);
    } else {
      this.svContainer.classList.add('hidden');
      this.map3dContainer.classList.remove('hidden');
      return this.initOrMove3D(lat, lng, this.headingDeg);
    }
  }

  public deactivate(): void {
    this.activeKind = null;
    this.autoCruise = false;
    this.velMps = 0;
    this.speedMph = 0;
    this.svContainer.classList.add('hidden');
    this.map3dContainer.classList.add('hidden');
  }

  private async initOrMoveStreetView(
    lat: number,
    lng: number,
    headingDeg: number
  ): Promise<boolean> {
    try {
      if (!this.svLib) {
        this.svLib = (await importLibrary('streetView')) as google.maps.StreetViewLibrary;
        this.svService = new this.svLib.StreetViewService();
      }

      const panoData = await this.findNearestPano(lat, lng, 90);
      const startPos = panoData?.location?.latLng
        ? { lat: panoData.location.latLng.lat(), lng: panoData.location.latLng.lng() }
        : { lat, lng };
      const startPanoId = panoData?.location?.pano;

      if (!this.panorama) {
        this.panorama = new this.svLib.StreetViewPanorama(this.svContainer, {
          position: startPos,
          ...(startPanoId ? { pano: startPanoId } : {}),
          pov: { heading: headingDeg, pitch: 2 },
          zoom: 0.6,
          addressControl: true,
          linksControl: true,
          panControl: false,
          zoomControl: false,
          fullscreenControl: false,
          enableCloseButton: false,
          motionTracking: false,
          motionTrackingControl: false,
          showRoadLabels: true,
        });

        this.panorama.addListener('position_changed', () => {
          const pos = this.panorama?.getPosition();
          if (pos) {
            this.lat = pos.lat();
            this.lng = pos.lng();
          }
          const loc = this.panorama?.getLocation();
          const desc = loc?.description || loc?.shortDescription || 'Revere, MA';
          this.lastPanoDescription = desc;
          if (this.activeKind === 'streetview') {
            this.cb.onStatus(desc, 'Google Street View');
          }
        });

        this.panorama.addListener('pov_changed', () => {
          const pov = this.panorama?.getPov();
          if (pov && Number.isFinite(pov.heading)) {
            this.headingDeg = normalizeDeg(pov.heading);
          }
        });
      } else {
        if (startPanoId) {
          this.panorama.setPano(startPanoId);
        } else {
          this.panorama.setPosition(startPos);
        }
        this.panorama.setPov({ heading: headingDeg, pitch: 2 });
        google.maps.event.trigger(this.panorama, 'resize');
      }

      if (panoData?.location?.description) {
        this.lastPanoDescription = panoData.location.description;
      }
      this.cb.onStatus(this.lastPanoDescription, 'Google Street View');
      return true;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to load Google Street View.';
      this.cb.onError(`Google Street View error: ${msg}`);
      return false;
    }
  }

  private async findNearestPano(
    lat: number,
    lng: number,
    radius: number
  ): Promise<google.maps.StreetViewPanoramaData | null> {
    if (!this.svService || !this.svLib) return null;
    try {
      const resp = await this.svService.getPanorama({
        location: { lat, lng },
        radius,
        preference: this.svLib.StreetViewPreference.NEAREST,
        source: this.svLib.StreetViewSource.OUTDOOR,
      });
      return resp.data ?? null;
    } catch {
      return null;
    }
  }

  private async initOrMove3D(
    lat: number,
    lng: number,
    headingDeg: number
  ): Promise<boolean> {
    try {
      if (!this.maps3dLib) {
        this.maps3dLib = (await importLibrary('maps3d')) as google.maps.Maps3DLibrary;
      }

      const preset = CAM3D_PRESETS[this.cam3dPreset];
      if (!this.map3d) {
        this.map3dContainer.innerHTML = '';
        const el = new this.maps3dLib.Map3DElement({
          center: { lat, lng, altitude: 2 },
          range: preset.range,
          tilt: preset.tilt,
          heading: headingDeg,
          mode: this.labels3dEnabled
            ? this.maps3dLib.MapMode.HYBRID
            : this.maps3dLib.MapMode.SATELLITE,
          defaultUIHidden: true,
          internalUsageAttributionIds: ['gmp_git_agentskills_v1'],
        });
        el.style.display = 'block';
        el.style.width = '100%';
        el.style.height = '100%';
        this.map3dContainer.appendChild(el);
        this.map3d = el;

        // Mount real 3D glTF car model clamped right onto Revere's photorealistic 3D streets!
        this.mountCarModel(lat, lng, headingDeg);
      } else {
        this.syncCarAndCamera(lat, lng, headingDeg, preset.range, preset.tilt);
      }

      this.cb.onStatus('Revere, Massachusetts', 'Photorealistic 3D Car');
      return true;
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Photorealistic 3D Maps requires WebGL 2 and an active Maps JavaScript API key.';
      this.cb.onError(`Google Photorealistic 3D error: ${msg}`);
      return false;
    }
  }

  private mountCarModel(lat: number, lng: number, headingDeg: number): void {
    if (!this.map3d || !this.maps3dLib) return;
    if (this.carModel && this.carModel.parentNode === this.map3d) {
      this.map3d.removeChild(this.carModel);
    }
    const { Model3DElement, AltitudeMode } = this.maps3dLib;
    const model = new Model3DElement({
      src: this.resolveCarSrc(this.carModelId),
      position: { lat, lng, altitude: 0 },
      orientation: { heading: headingDeg, tilt: 0, roll: 0 },
      scale: 1.18,
      altitudeMode: AltitudeMode.CLAMP_TO_GROUND,
    });
    this.map3d.append(model);
    this.carModel = model;
  }

  public setCarModel(id: CarModelId): void {
    this.carModelId = id;
    if (this.map3d && this.maps3dLib) {
      this.mountCarModel(this.lat, this.lng, this.headingDeg);
    }
  }

  public setRaceActive(active: boolean): void {
    this.raceActive = active;
    if (!this.map3d || !this.maps3dLib) {
      this.cb.onRaceUpdate(false, '', '', 0, 0);
      return;
    }
    if (active) {
      const start = REVERE_LANDMARKS[0];
      this.lat = start.lat;
      this.lng = start.lng;
      this.headingDeg = normalizeDeg((start.heading * 180) / Math.PI);
      this.camHeadingDeg = this.headingDeg;
      this.velMps = 0;
      this.raceCpIndex = 1;
      this.raceTimer = 0;
      this.placeCheckpointMarker(REVERE_LANDMARKS[this.raceCpIndex]);
      const preset = CAM3D_PRESETS[this.cam3dPreset];
      this.syncCarAndCamera(this.lat, this.lng, this.headingDeg, preset.range, preset.tilt);
      this.cb.onToast(`3D Revere Race! Drive to ${REVERE_LANDMARKS[this.raceCpIndex].name}`, 3.0);
    } else {
      if (this.checkpointMarker && this.checkpointMarker.parentNode === this.map3d) {
        this.map3d.removeChild(this.checkpointMarker);
      }
      this.checkpointMarker = null;
      this.cb.onRaceUpdate(false, '', '', 0, 0);
    }
  }

  private placeCheckpointMarker(stop: { name: string; lat: number; lng: number }): void {
    if (!this.map3d || !this.maps3dLib) return;
    if (this.checkpointMarker && this.checkpointMarker.parentNode === this.map3d) {
      this.map3d.removeChild(this.checkpointMarker);
    }
    const { Marker3DElement, AltitudeMode } = this.maps3dLib;
    const marker = new Marker3DElement({
      position: { lat: stop.lat, lng: stop.lng, altitude: 32 },
      altitudeMode: AltitudeMode.RELATIVE_TO_GROUND,
      extruded: true,
      label: `★ ${stop.name}`,
    });
    this.map3d.append(marker);
    this.checkpointMarker = marker;
  }

  private syncCarAndCamera(
    lat: number,
    lng: number,
    headingDeg: number,
    range: number,
    tilt: number
  ): void {
    if (!this.map3d) return;
    const visualHeading = normalizeDeg(headingDeg + this.driftSlipDeg);
    if (this.carModel) {
      this.carModel.position = { lat, lng, altitude: 0 };
      this.carModel.orientation = { heading: visualHeading, tilt: 0, roll: 0 };
    }
    // Look slightly ahead of the car so your 3D car sits cleanly in the lower-center road view!
    const rad = (this.camHeadingDeg * Math.PI) / 180;
    const lookAheadM = this.cam3dPreset === 'closeup' ? 4 : this.cam3dPreset === 'chase' ? 6.5 : 10;
    const lookLat = lat + (Math.cos(rad) * lookAheadM) / 111320;
    const lookLng = lng + (Math.sin(rad) * lookAheadM) / (111320 * Math.cos((lat * Math.PI) / 180));

    this.map3d.center = { lat: lookLat, lng: lookLng, altitude: 2 };
    this.map3d.heading = this.camHeadingDeg;
    this.map3d.range = range;
    this.map3d.tilt = tilt;
  }

  public async jumpTo(lat: number, lng: number, headingDeg: number, label: string): Promise<void> {
    this.lat = lat;
    this.lng = lng;
    this.headingDeg = normalizeDeg(headingDeg);
    this.camHeadingDeg = this.headingDeg;
    this.velMps = 0;
    this.driftSlipDeg = 0;

    if (this.activeKind === 'streetview') {
      await this.initOrMoveStreetView(lat, lng, this.headingDeg);
      this.cb.onToast(`Street View · ${label}`, 2.0);
    } else if (this.activeKind === 'google3d') {
      await this.initOrMove3D(lat, lng, this.headingDeg);
      this.cb.onToast(`3D Drive · ${label}`, 2.0);
    }
  }

  public cycle3DCamera(): string {
    const order: Google3DCamPreset[] = ['chase', 'closeup', 'aerial'];
    this.cam3dPreset = order[(order.indexOf(this.cam3dPreset) + 1) % order.length];
    const preset = CAM3D_PRESETS[this.cam3dPreset];
    if (this.map3d) {
      this.syncCarAndCamera(this.lat, this.lng, this.headingDeg, preset.range, preset.tilt);
    }
    return preset.label;
  }

  public set3DLabels(enabled: boolean): void {
    this.labels3dEnabled = enabled;
    if (this.map3d && this.maps3dLib) {
      this.map3d.mode = enabled
        ? this.maps3dLib.MapMode.HYBRID
        : this.maps3dLib.MapMode.SATELLITE;
    }
  }

  public toggleAutoCruise(): boolean {
    this.autoCruise = !this.autoCruise;
    return this.autoCruise;
  }

  public lookSide(deltaDeg: number): void {
    if (this.activeKind === 'streetview' && this.panorama) {
      const pov = this.panorama.getPov();
      this.headingDeg = normalizeDeg((pov.heading ?? this.headingDeg) + deltaDeg);
      this.panorama.setPov({ heading: this.headingDeg, pitch: pov.pitch ?? 2 });
    } else if (this.activeKind === 'google3d' && this.map3d) {
      this.camHeadingDeg = normalizeDeg(this.camHeadingDeg + deltaDeg);
      this.map3d.heading = this.camHeadingDeg;
    }
  }

  public update(dt: number, inputs: DriveInputs): void {
    if (!this.activeKind || this.authFailed) return;

    const steerInput = (inputs.left ? -1 : 0) + (inputs.right ? 1 : 0);
    this.steerVisual += (steerInput - this.steerVisual) * Math.min(1, dt * 10);

    if (this.activeKind === 'streetview') {
      this.isDrifting = false;
      this.updateStreetViewDrive(dt, inputs, steerInput);
    } else if (this.activeKind === 'google3d') {
      this.updateGoogle3DDrive(dt, inputs, steerInput);
    }
  }

  private updateStreetViewDrive(dt: number, inputs: DriveInputs, steerInput: number): void {
    if (!this.panorama) return;

    if (steerInput !== 0) {
      const pov = this.panorama.getPov();
      const nextHeading = normalizeDeg((pov.heading ?? this.headingDeg) + steerInput * 74 * dt);
      this.headingDeg = nextHeading;
      this.panorama.setPov({ heading: nextHeading, pitch: pov.pitch ?? 2 });
    }

    const drivingFwd = inputs.forward || this.autoCruise;
    const drivingRev = inputs.backward && !inputs.forward;
    if (inputs.backward && this.autoCruise) this.autoCruise = false;

    const targetSpeed = drivingFwd ? (inputs.boost ? 44 : 28) : drivingRev ? 14 : 0;
    this.speedMph += (targetSpeed - this.speedMph) * Math.min(1, dt * 5);

    this.svStepCooldown = Math.max(0, this.svStepCooldown - dt);
    if ((drivingFwd || drivingRev) && this.svStepCooldown <= 0 && !this.svStepping) {
      const links = this.panorama.getLinks() ?? [];
      if (links.length > 0) {
        const desiredHeading = drivingRev
          ? normalizeDeg(this.headingDeg + 180)
          : this.headingDeg;
        let bestLink: google.maps.StreetViewLink | null = null;
        let bestDiff = 82;

        for (const link of links) {
          if (!link || !link.pano || link.heading === null || link.heading === undefined) continue;
          const diff = Math.abs(angleDiffDeg(link.heading, desiredHeading));
          if (diff < bestDiff) {
            bestDiff = diff;
            bestLink = link;
          }
        }

        if (bestLink && bestLink.pano) {
          this.svStepping = true;
          this.svStepCooldown = inputs.boost ? 0.48 : 0.82;
          this.panorama.setPano(bestLink.pano);

          if (
            drivingFwd &&
            steerInput === 0 &&
            bestLink.heading !== null &&
            bestLink.heading !== undefined
          ) {
            const diff = angleDiffDeg(bestLink.heading, this.headingDeg);
            const blended = normalizeDeg(this.headingDeg + diff * 0.42);
            this.headingDeg = blended;
            const pov = this.panorama.getPov();
            this.panorama.setPov({ heading: blended, pitch: pov.pitch ?? 2 });
          }

          setTimeout(() => {
            this.svStepping = false;
          }, 120);
        } else if (this.autoCruise) {
          this.autoCruise = false;
          this.cb.onToast('End of street — steer ◀ ▶ to turn around!', 2.2);
        }
      }
    }
  }

  private updateGoogle3DDrive(dt: number, inputs: DriveInputs, steerInput: number): void {
    if (!this.map3d) return;

    const maxMps = inputs.boost ? 34 : 21;
    if (inputs.forward || this.autoCruise) {
      const accelRate = inputs.boost ? 4.4 : 3.2;
      this.velMps += (maxMps - this.velMps) * Math.min(1, dt * accelRate);
    } else if (inputs.backward) {
      this.autoCruise = false;
      this.velMps += (-10 - this.velMps) * Math.min(1, dt * 4.8);
    } else {
      this.velMps *= Math.max(0, 1 - dt * 3.1);
      if (Math.abs(this.velMps) < 0.08) this.velMps = 0;
    }

    if (inputs.handbrake) {
      this.velMps *= Math.max(0, 1 - dt * 2.2);
    }

    // Arcade drift feel: car carves harder with handbrake and visibly kicks tail out!
    const speedRatio = Math.min(1, Math.abs(this.velMps) / 4.0);
    const turnSpeed = (inputs.handbrake ? 102 : 76) * Math.max(0.45, speedRatio);
    if (steerInput !== 0) {
      const dirSign = this.velMps >= -0.3 ? 1 : -1;
      this.headingDeg = normalizeDeg(this.headingDeg + steerInput * turnSpeed * dirSign * dt);
    }

    this.isDrifting = inputs.handbrake && Math.abs(this.velMps) > 7 && steerInput !== 0;
    const targetSlip = this.isDrifting ? steerInput * 22 : steerInput * 5 * speedRatio;
    this.driftSlipDeg += (targetSlip - this.driftSlipDeg) * Math.min(1, dt * 8);

    // Smooth spring-lag chase camera behind the 3D car!
    const camDiff = angleDiffDeg(this.headingDeg, this.camHeadingDeg);
    this.camHeadingDeg = normalizeDeg(this.camHeadingDeg + camDiff * Math.min(1, dt * 5.2));

    if (Math.abs(this.velMps) > 0.05) {
      const rad = (this.headingDeg * Math.PI) / 180;
      const dNorthMeters = Math.cos(rad) * this.velMps * dt;
      const dEastMeters = Math.sin(rad) * this.velMps * dt;
      const metersPerDegLat = 111320;
      const metersPerDegLng = 111320 * Math.cos((this.lat * Math.PI) / 180);

      // Greater Revere, MA bounds (Beachmont to Point of Pines & Route 1!)
      this.lat = Math.max(42.388, Math.min(42.448, this.lat + dNorthMeters / metersPerDegLat));
      this.lng = Math.max(-71.032, Math.min(-70.962, this.lng + dEastMeters / metersPerDegLng));
    }

    this.speedMph = Math.round(Math.abs(this.velMps) * 2.23694);
    const preset = CAM3D_PRESETS[this.cam3dPreset];
    // Dynamic speed zoom-out for exhilarating arcade speed sense!
    const dynamicRange = preset.range + Math.min(6, Math.abs(this.velMps) * 0.16);
    this.syncCarAndCamera(this.lat, this.lng, this.headingDeg, dynamicRange, preset.tilt);

    // 3D Checkpoint Race progress
    if (this.raceActive) {
      this.raceTimer += dt;
      const target = REVERE_LANDMARKS[this.raceCpIndex];
      const dist = haversineMeters(this.lat, this.lng, target.lat, target.lng);
      this.cb.onRaceUpdate(
        true,
        `${this.raceCpIndex} / ${REVERE_LANDMARKS.length}`,
        target.name,
        this.raceTimer,
        Math.round(dist)
      );
      if (dist < 28) {
        this.cb.onCheckpointChime();
        this.raceCpIndex++;
        if (this.raceCpIndex >= REVERE_LANDMARKS.length) {
          this.cb.onToast(
            `Revere 3D Tour Complete in ${this.raceTimer.toFixed(1)}s!`,
            5.0
          );
          this.raceCpIndex = 0;
          this.raceTimer = 0;
        } else {
          this.cb.onToast(`Reached ${target.name}! Next → ${REVERE_LANDMARKS[this.raceCpIndex].name}`, 2.5);
        }
        this.placeCheckpointMarker(REVERE_LANDMARKS[this.raceCpIndex]);
      }
    }
  }
}
