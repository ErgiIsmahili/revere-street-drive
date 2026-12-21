import { setOptions, importLibrary } from '@googlemaps/js-api-loader';
import { DriveInputs } from './carController';

export type GoogleViewKind = 'streetview' | 'google3d';
export type Google3DCamPreset = 'closeup' | 'chase' | 'aerial';

export interface GoogleDriveCallbacks {
  onStatus: (street: string, detail: string) => void;
  onError: (msg: string) => void;
  onClearError: () => void;
  onToast: (msg: string, sec?: number) => void;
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

const CAM3D_PRESETS: Record<Google3DCamPreset, { range: number; tilt: number; label: string }> = {
  closeup: { range: 36, tilt: 78, label: 'HOUSE' },
  chase: { range: 78, tilt: 70, label: 'CHASE' },
  aerial: { range: 230, tilt: 56, label: 'AERIAL' },
};

/**
 * Manages live Google Maps Platform driving views:
 * 1) Real Street View Drive (StreetViewPanorama + StreetViewService) — actual photography of every house & storefront
 * 2) Photorealistic 3D Drive (Map3DElement / maps3d) — real 3D photogrammetry of Revere houses & streets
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

  public activeKind: GoogleViewKind | null = null;
  public lat = 42.4071;
  public lng = -70.9911;
  public headingDeg = 12;
  public speedMph = 0;
  public autoCruise = false;
  public cam3dPreset: Google3DCamPreset = 'closeup';
  public labels3dEnabled = true;

  private svStepCooldown = 0;
  private svStepping = false;
  private velMps = 0;
  private steerVisual = 0;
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

    // Listen for Maps JS authentication/billing errors
    (window as unknown as { gm_authFailure?: () => void }).gm_authFailure = () => {
      this.authFailed = true;
      this.autoCruise = false;
      this.cb.onError(
        'Google Maps authentication failed (gm_authFailure). Check that billing is linked on revere-ma-drive-2026, Maps JavaScript API is enabled, and your API key HTTP referrer allows this site.'
      );
    };
  }

  public hasApiKey(): boolean {
    return this.apiKey.trim().length > 0;
  }

  public getSteerVisual(): number {
    return this.steerVisual;
  }

  private ensureLoader(): boolean {
    if (!this.hasApiKey()) {
      this.cb.onError(
        'Missing VITE_GOOGLE_MAPS_API_KEY. Configure your restricted Maps JavaScript API key to enable Real Street View & Photorealistic 3D.'
      );
      return false;
    }
    if (this.authFailed) {
      return false;
    }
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
    this.velMps = 0;
    this.speedMph = 0;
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

      // Free/unbilled StreetViewService lookup snaps to the nearest outdoor road panorama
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
          center: { lat, lng, altitude: 6 },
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
      } else {
        this.map3d.center = { lat, lng, altitude: 6 };
        this.map3d.heading = headingDeg;
        this.map3d.range = preset.range;
        this.map3d.tilt = preset.tilt;
      }

      this.cb.onStatus('Revere, Massachusetts', 'Photorealistic 3D');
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

  public async jumpTo(lat: number, lng: number, headingDeg: number, label: string): Promise<void> {
    this.lat = lat;
    this.lng = lng;
    this.headingDeg = normalizeDeg(headingDeg);
    this.velMps = 0;

    if (this.activeKind === 'streetview') {
      await this.initOrMoveStreetView(lat, lng, this.headingDeg);
      this.cb.onToast(`Street View · ${label}`, 2.0);
    } else if (this.activeKind === 'google3d') {
      await this.initOrMove3D(lat, lng, this.headingDeg);
      this.cb.onToast(`Photorealistic 3D · ${label}`, 2.0);
    }
  }

  public cycle3DCamera(): string {
    const order: Google3DCamPreset[] = ['closeup', 'chase', 'aerial'];
    this.cam3dPreset = order[(order.indexOf(this.cam3dPreset) + 1) % order.length];
    const preset = CAM3D_PRESETS[this.cam3dPreset];
    if (this.map3d) {
      this.map3d.range = preset.range;
      this.map3d.tilt = preset.tilt;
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
      this.headingDeg = normalizeDeg(this.headingDeg + deltaDeg);
      this.map3d.heading = this.headingDeg;
    }
  }

  public update(dt: number, inputs: DriveInputs): void {
    if (!this.activeKind || this.authFailed) return;

    const steerInput = (inputs.left ? -1 : 0) + (inputs.right ? 1 : 0);
    this.steerVisual += (steerInput - this.steerVisual) * Math.min(1, dt * 10);

    if (this.activeKind === 'streetview') {
      this.updateStreetViewDrive(dt, inputs, steerInput);
    } else if (this.activeKind === 'google3d') {
      this.updateGoogle3DDrive(dt, inputs, steerInput);
    }
  }

  private updateStreetViewDrive(dt: number, inputs: DriveInputs, steerInput: number): void {
    if (!this.panorama) return;

    // Smooth steering rotation (lets you turn onto any Revere side street or inspect houses!)
    if (steerInput !== 0) {
      const pov = this.panorama.getPov();
      const nextHeading = normalizeDeg((pov.heading ?? this.headingDeg) + steerInput * 74 * dt);
      this.headingDeg = nextHeading;
      this.panorama.setPov({ heading: nextHeading, pitch: pov.pitch ?? 2 });
    }

    const drivingFwd = inputs.forward || this.autoCruise;
    const drivingRev = inputs.backward && !inputs.forward;
    if (inputs.backward && this.autoCruise) {
      this.autoCruise = false;
    }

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
        let bestDiff = 82; // max angle cone to pick a forward/reverse street link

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

          // Gently align heading along curved roads when user isn't actively turning
          if (drivingFwd && steerInput === 0 && bestLink.heading !== null && bestLink.heading !== undefined) {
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
          // Dead end reached — gently stop cruise and notify user
          this.autoCruise = false;
          this.cb.onToast('End of street — steer ◀ ▶ to turn around!', 2.2);
        }
      }
    }
  }

  private updateGoogle3DDrive(dt: number, inputs: DriveInputs, steerInput: number): void {
    if (!this.map3d) return;

    const maxMps = inputs.boost ? 34 : 20;
    if (inputs.forward || this.autoCruise) {
      this.velMps += (maxMps - this.velMps) * Math.min(1, dt * 3.4);
    } else if (inputs.backward) {
      this.autoCruise = false;
      this.velMps += (-11 - this.velMps) * Math.min(1, dt * 4.5);
    } else {
      this.velMps *= Math.max(0, 1 - dt * 3.5);
      if (Math.abs(this.velMps) < 0.08) this.velMps = 0;
    }

    if (inputs.handbrake) {
      this.velMps *= Math.max(0, 1 - dt * 6);
    }

    // Smooth steering (works even while stopped so you can look around houses!)
    const turnSpeed = Math.abs(this.velMps) > 1 ? 68 : 54;
    if (steerInput !== 0) {
      const dirSign = this.velMps >= -0.3 ? 1 : -1;
      this.headingDeg = normalizeDeg(this.headingDeg + steerInput * turnSpeed * dirSign * dt);
    }

    if (Math.abs(this.velMps) > 0.05) {
      const rad = (this.headingDeg * Math.PI) / 180;
      const dNorthMeters = Math.cos(rad) * this.velMps * dt;
      const dEastMeters = Math.sin(rad) * this.velMps * dt;
      const metersPerDegLat = 111320;
      const metersPerDegLng = 111320 * Math.cos((this.lat * Math.PI) / 180);

      // Keep inside greater Revere, MA bounds (covers Beachmont to Point of Pines & Route 1!)
      this.lat = Math.max(42.388, Math.min(42.448, this.lat + dNorthMeters / metersPerDegLat));
      this.lng = Math.max(-71.032, Math.min(-70.962, this.lng + dEastMeters / metersPerDegLng));
    }

    this.speedMph = Math.round(Math.abs(this.velMps) * 2.23694);
    this.map3d.center = { lat: this.lat, lng: this.lng, altitude: 6 };
    this.map3d.heading = this.headingDeg;
  }
}
