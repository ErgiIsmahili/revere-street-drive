import type { GunId } from '../data/guns';
import { CitySound } from './citySound';
import type { CityWord } from './cityVoice';
import { EngineSound } from './engineSound';
import type { Engine, Motor } from './engines';
import type { Revs } from './gearbox';
import { isPhoneMode } from './phoneMode';

export type RadioStation = 'off' | 'synthwave' | 'lofi' | 'beats';

export const RADIO_LABELS: Record<RadioStation, string> = {
  off: 'Radio Off',
  synthwave: '🌊 104.5 Coastal Synth',
  lofi: '🌆 98.3 Midnight Lo-Fi',
  beats: '⚡ 107.9 Broadway Beats',
};

const RADIO_ORDER: RadioStation[] = ['off', 'synthwave', 'lofi', 'beats'];

/** How loud the engine is next to everything else, and what is left of that while the radio plays. */
const ENGINE = 0.5;
const UNDER_RADIO = 0.55;
/** What is left of the city while the radio plays. Crashes go the same way. */
const CITY_UNDER_RADIO = 0.7;

type Layer = readonly [from: number, to: number, loud: number, seconds: number];
/** What a shot sounds like: how its crack, its body, what comes back from the houses and the thump under it sweep (Hz), and for how long. */
const SHOTS: Readonly<Record<GunId, { crack: Layer; body: Layer; tail: Layer; thump: Layer }>> = {
  pistol: { crack: [1800, 900, 0.2, 0.05], body: [5200, 420, 0.5, 0.16], tail: [900, 260, 0.1, 0.75], thump: [165, 48, 0.42, 0.14] },
  heavy: { crack: [1600, 800, 0.21, 0.055], body: [4600, 340, 0.55, 0.19], tail: [820, 220, 0.12, 0.8], thump: [142, 42, 0.5, 0.17] },
  magnum: { crack: [1500, 700, 0.26, 0.07], body: [4900, 240, 0.64, 0.27], tail: [760, 170, 0.18, 1.05], thump: [118, 34, 0.64, 0.24] },
  smg: { crack: [2400, 1200, 0.15, 0.035], body: [4600, 620, 0.34, 0.1], tail: [900, 320, 0.045, 0.34], thump: [190, 70, 0.26, 0.08] },
  shotgun: { crack: [1400, 700, 0.2, 0.07], body: [3800, 220, 0.6, 0.3], tail: [700, 180, 0.16, 0.95], thump: [120, 36, 0.58, 0.24] },
  assault: { crack: [2100, 950, 0.25, 0.055], body: [5200, 300, 0.54, 0.19], tail: [880, 200, 0.13, 0.9], thump: [132, 42, 0.46, 0.15] },
  rifle: { crack: [2900, 1400, 0.22, 0.045], body: [6400, 430, 0.42, 0.14], tail: [1150, 260, 0.1, 0.75], thump: [160, 52, 0.33, 0.11] },
  battle: { crack: [2500, 1100, 0.26, 0.055], body: [5700, 300, 0.54, 0.2], tail: [950, 200, 0.15, 0.95], thump: [134, 40, 0.47, 0.16] },
  hunter: { crack: [2300, 900, 0.28, 0.07], body: [5400, 230, 0.58, 0.28], tail: [820, 150, 0.2, 1.3], thump: [112, 34, 0.56, 0.24] },
  // Hardly more than the bolt and the air
  silent: { crack: [3400, 2100, 0.045, 0.03], body: [1700, 380, 0.13, 0.09], tail: [600, 260, 0.012, 0.2], thump: [170, 80, 0.12, 0.06] },
  sniper: { crack: [2500, 800, 0.32, 0.09], body: [5600, 170, 0.68, 0.36], tail: [760, 120, 0.26, 1.6], thump: [96, 28, 0.7, 0.32] },
};

export class DrivingAudio {
  private ctx: AudioContext | null = null;
  private engine: EngineSound | null = null;
  private driven = false;
  private engineGain: GainNode | null = null;
  private city: CitySound | null = null;
  private cityGain: GainNode | null = null;
  private driftGain: GainNode | null = null;
  private driftBand: BiquadFilterNode | null = null;
  private surfGain: GainNode | null = null;
  private surfFilter: BiquadFilterNode | null = null;
  private rainGain: GainNode | null = null;
  private jetGain: GainNode | null = null;
  private jetFilter: BiquadFilterNode | null = null;
  private railGain: GainNode | null = null;
  private nextGullAt = 6.0;
  private enabled = false;
  private radioStation: RadioStation = 'off';
  private radioInterval: number | null = null;
  private radioStep = 0;
  /** Noise for shots, made with the first one. */
  private gunNoise: AudioBuffer | null = null;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setRadioStation(station: RadioStation): void {
    this.radioStation = station;
    if (station !== 'off' && !this.enabled) {
      this.toggle();
    }
    this.syncRadioTimer();
    if (this.ctx) this.cityGain?.gain.setTargetAtTime(station === 'off' ? 1 : CITY_UNDER_RADIO, this.ctx.currentTime, 0.2);
  }

  public cycleRadioStation(): RadioStation {
    const next = RADIO_ORDER[(RADIO_ORDER.indexOf(this.radioStation) + 1) % RADIO_ORDER.length];
    this.setRadioStation(next);
    return next;
  }

  private pageHidden = false;

  private syncRadioTimer(): void {
    if (this.radioInterval !== null) {
      window.clearInterval(this.radioInterval);
      this.radioInterval = null;
    }
    if (!this.enabled || this.pageHidden || this.radioStation === 'off') return;
    const stepMs = this.radioStation === 'lofi' ? 290 : this.radioStation === 'beats' ? 215 : 235;
    this.radioInterval = window.setInterval(() => this.playRadioStep(), stepMs);
  }

  private playRadioStep(): void {
    if (!this.enabled || !this.ctx || this.radioStation === 'off') return;
    const now = this.ctx.currentTime;
    const step = this.radioStep++ % 16;

    if (this.radioStation === 'synthwave') {
      // Lush 80s coastal synthwave arpeggio + warm sub bass
      const arp = [220, 261.63, 329.63, 392, 329.63, 261.63, 246.94, 329.63];
      const bass = [110, 110, 87.31, 98.0];
      const osc = this.ctx.createOscillator();
      const flt = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = arp[step % arp.length];
      flt.type = 'lowpass';
      flt.frequency.setValueAtTime(1400, now);
      flt.frequency.exponentialRampToValueAtTime(420, now + 0.19);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.026, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
      osc.connect(flt);
      flt.connect(g);
      g.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.22);

      if (step % 4 === 0) {
        const b = this.ctx.createOscillator();
        const bg = this.ctx.createGain();
        b.type = 'triangle';
        b.frequency.value = bass[Math.floor(step / 4) % bass.length];
        bg.gain.setValueAtTime(0.042, now);
        bg.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
        b.connect(bg);
        bg.connect(this.ctx.destination);
        b.start(now);
        b.stop(now + 0.44);
      }
    } else if (this.radioStation === 'lofi') {
      // Warm midnight jazz/lo-fi Rhodes triad on beats 0 and 8
      if (step === 0 || step === 8) {
        const chord = step === 0 ? [261.63, 329.63, 392, 493.88] : [220, 261.63, 329.63, 392];
        for (const f of chord) {
          const osc = this.ctx.createOscillator();
          const g = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = f;
          g.gain.setValueAtTime(0.001, now);
          g.gain.linearRampToValueAtTime(0.016, now + 0.04);
          g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
          osc.connect(g);
          g.connect(this.ctx.destination);
          osc.start(now);
          osc.stop(now + 0.98);
        }
      }
    } else if (this.radioStation === 'beats') {
      // Punchy driving bass kick + crisp off-beat synth lead
      if (step % 4 === 0) {
        const k = this.ctx.createOscillator();
        const kg = this.ctx.createGain();
        k.type = 'sine';
        k.frequency.setValueAtTime(125, now);
        k.frequency.exponentialRampToValueAtTime(42, now + 0.14);
        kg.gain.setValueAtTime(0.065, now);
        kg.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        k.connect(kg);
        kg.connect(this.ctx.destination);
        k.start(now);
        k.stop(now + 0.17);
      }
      if (step % 2 === 1) {
        const lead = [196, 233.08, 261.63, 293.66];
        const s = this.ctx.createOscillator();
        const sg = this.ctx.createGain();
        s.type = 'square';
        s.frequency.value = lead[(step >> 1) % lead.length];
        const flt = this.ctx.createBiquadFilter();
        flt.type = 'lowpass';
        flt.frequency.value = 820;
        sg.gain.setValueAtTime(0.015, now);
        sg.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
        s.connect(flt);
        flt.connect(sg);
        sg.connect(this.ctx.destination);
        s.start(now);
        s.stop(now + 0.13);
      }
    }
  }

  /** Goes quiet while the page is in the background, and picks up again after. */
  public setPageHidden(hidden: boolean): void {
    this.pageHidden = hidden;
    this.syncRadioTimer();
    if (!this.ctx || !this.enabled) return;
    (hidden ? this.ctx.suspend() : this.ctx.resume()).catch(() => {
      // Some phones only bring sound back after a tap on the sound button
    });
  }

  public toggle(): boolean {
    if (!this.enabled) {
      this.init();
      this.enabled = true;
      this.city?.say({ on: true });
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      this.syncRadioTimer();
    } else {
      this.enabled = false;
      this.syncRadioTimer();
      if (this.ctx) {
        const now = this.ctx.currentTime;
        this.engine?.stop(false);
        this.city?.say({ on: false });
        this.driftGain?.gain.setTargetAtTime(0, now, 0.06);
        this.surfGain?.gain.setTargetAtTime(0, now, 0.12);
        this.rainGain?.gain.setTargetAtTime(0, now, 0.12);
        this.jetGain?.gain.setTargetAtTime(0, now, 0.15);
        this.railGain?.gain.setTargetAtTime(0, now, 0.12);
      }
    }
    return this.enabled;
  }

  private init(): void {
    if (this.ctx) return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    this.ctx = new AudioCtx();

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = ENGINE;
    this.engineGain.connect(this.ctx.destination);
    this.engine = new EngineSound(this.ctx, this.engineGain);

    this.cityGain = this.ctx.createGain();
    this.cityGain.connect(this.ctx.destination);
    this.city = new CitySound(this.ctx, this.cityGain, isPhoneMode());

    // Shared looped white-noise source for tire drift, ocean surf, rain, Logan jets & MBTA rail clatter
    const bufferSize = this.ctx.sampleRate * 2.0;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    noise.loop = true;

    const band = this.ctx.createBiquadFilter();
    band.type = 'bandpass';
    band.frequency.value = 1150;
    band.Q.value = 3.2;
    this.driftBand = band;

    this.driftGain = this.ctx.createGain();
    this.driftGain.gain.value = 0;

    noise.connect(band);
    band.connect(this.driftGain);
    this.driftGain.connect(this.ctx.destination);

    // Spatial Atlantic Ocean surf (low-passed rolling wave bed)
    this.surfFilter = this.ctx.createBiquadFilter();
    this.surfFilter.type = 'lowpass';
    this.surfFilter.frequency.value = 380;
    this.surfGain = this.ctx.createGain();
    this.surfGain.gain.value = 0;
    noise.connect(this.surfFilter);
    this.surfFilter.connect(this.surfGain);
    this.surfGain.connect(this.ctx.destination);

    // Coastal Rain patter bed
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'highpass';
    rainFilter.frequency.value = 2100;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    noise.connect(rainFilter);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.ctx.destination);

    // Logan Airport overhead commercial jet turbine rumble
    this.jetFilter = this.ctx.createBiquadFilter();
    this.jetFilter.type = 'lowpass';
    this.jetFilter.frequency.value = 210;
    this.jetGain = this.ctx.createGain();
    this.jetGain.gain.value = 0;
    noise.connect(this.jetFilter);
    this.jetFilter.connect(this.jetGain);
    this.jetGain.connect(this.ctx.destination);

    // MBTA Blue Line steel-wheel rail clatter near Beachmont / Revere Beach / Wonderland tracks
    const railFilter = this.ctx.createBiquadFilter();
    railFilter.type = 'bandpass';
    railFilter.frequency.value = 540;
    railFilter.Q.value = 2.4;
    this.railGain = this.ctx.createGain();
    this.railGain.gain.value = 0;
    noise.connect(railFilter);
    railFilter.connect(this.railGain);
    this.railGain.connect(this.ctx.destination);

    noise.start();
  }

  /** Crashes, steps, and what is to be heard of the city. See cityVoice.ts. */
  public say(word: CityWord): void {
    if (this.enabled) this.city?.say(word);
  }

  private playSeagullCall(): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const flt = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    // Natural two-syllable coastal herring gull cry
    osc.frequency.setValueAtTime(1680, now);
    osc.frequency.exponentialRampToValueAtTime(1180, now + 0.24);
    osc.frequency.setValueAtTime(1520, now + 0.30);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.56);
    flt.type = 'bandpass';
    flt.frequency.value = 1450;
    flt.Q.value = 2.8;
    g.gain.setValueAtTime(0.0005, now);
    g.gain.linearRampToValueAtTime(0.014, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    g.gain.linearRampToValueAtTime(0.011, now + 0.34);
    g.gain.exponentialRampToValueAtTime(0.0005, now + 0.60);
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.62);
  }

  public updateSpatialAmbience(
    distToCoastM: number,
    elapsed: number,
    rainIntensity = 0,
    nearestJetDistM = 9999,
    nearestTrainDistM = 9999,
    trainMoving = false,
    nearestSeagullDistM = 9999
  ): void {
    if (!this.enabled || !this.ctx || !this.surfGain || !this.surfFilter || !this.rainGain) return;
    const now = this.ctx.currentTime;
    const coastProx = Math.max(0, 1 - Math.abs(distToCoastM) / 210);
    const waveSwell = 0.65 + Math.sin(elapsed * 0.72) * 0.35;
    this.surfGain.gain.setTargetAtTime(coastProx * coastProx * 0.045 * waveSwell, now, 0.25);
    this.surfFilter.frequency.setTargetAtTime(240 + waveSwell * 260, now, 0.25);
    this.rainGain.gain.setTargetAtTime(rainIntensity * 0.032, now, 0.25);

    // Overhead Logan Airport jet rumble (smooth low-end turbine swell when plane passes within 720m)
    if (this.jetGain && this.jetFilter) {
      const jetProx = Math.max(0, 1 - nearestJetDistM / 720);
      this.jetGain.gain.setTargetAtTime(jetProx * jetProx * 0.055, now, 0.35);
      this.jetFilter.frequency.setTargetAtTime(160 + jetProx * 230, now, 0.35);
    }

    // Rhythmic MBTA Blue Line steel-rail clatter when a moving train passes within 220m
    if (this.railGain) {
      const trainProx = trainMoving ? Math.max(0, 1 - nearestTrainDistM / 220) : 0;
      const clackPulse = 0.55 + 0.45 * Math.pow(Math.abs(Math.sin(elapsed * 7.8)), 3);
      this.railGain.gain.setTargetAtTime(trainProx * trainProx * 0.042 * clackPulse, now, 0.12);
    }

    // Occasional coastal seagull calls near Revere Beach
    if (nearestSeagullDistM < 260 && elapsed >= this.nextGullAt) {
      this.nextGullAt = elapsed + 8.5 + Math.random() * 8.0;
      this.playSeagullCall();
    }
  }

  /** Authentic MBTA Blue Line 3-tone door / station arrival chime. */
  public playMbtaChime(): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const freqs = [659.25, 523.25, 392.0]; // E5 -> C5 -> G4
    freqs.forEach((f, i) => {
      const osc = this.ctx!.createOscillator();
      const g = this.ctx!.createGain();
      osc.type = 'sine';
      const t0 = now + i * 0.22;
      osc.frequency.setValueAtTime(f, t0);
      g.gain.setValueAtTime(0.0005, t0);
      g.gain.linearRampToValueAtTime(0.065, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.34);
      osc.connect(g);
      g.connect(this.ctx!.destination);
      osc.start(t0);
      osc.stop(t0 + 0.36);
    });
  }

  public playSirenChirp(): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(620, now);
    osc.frequency.exponentialRampToValueAtTime(1420, now + 0.24);
    osc.frequency.exponentialRampToValueAtTime(680, now + 0.52);
    const flt = this.ctx.createBiquadFilter();
    flt.type = 'bandpass';
    flt.frequency.value = 1050;
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.055, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.54);
    osc.connect(flt);
    flt.connect(g);
    g.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.56);
  }

  /** Call each frame while somebody drives. A bicycle has no `engine`. `scrubs`: how much the tires slip under the brakes, 0 to 1. */
  public drive(engine: Engine | Motor | null, revs: Revs, { mph, drifting, scrubs = 0, nitro }: { mph: number; drifting: boolean; scrubs?: number; nitro: boolean }): void {
    this.driven = true;
    if (!this.enabled || !this.ctx || !this.engineGain || !this.driftGain) return;
    const now = this.ctx.currentTime;
    if (engine) this.engine?.drive(engine, revs, nitro);
    else this.engine?.stop(true);
    this.engineGain.gain.setTargetAtTime(this.radioStation === 'off' ? ENGINE : ENGINE * UNDER_RADIO, now, 0.2);
    // Tires that slide sideways hiss. Under the brakes they rub on the road, lower and more quietly
    const slides = drifting && Math.abs(mph) > 14;
    this.driftGain.gain.setTargetAtTime(!engine ? 0 : slides ? 0.055 : scrubs * 0.032, now, 0.06);
    if (slides || scrubs > 0) this.driftBand?.frequency.setTargetAtTime(slides ? 1150 : 640, now, 0.05);
  }

  public playHorn(vehicleKind: 'car' | 'motorcycle' | 'bicycle' = 'car'): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    if (vehicleKind === 'bicycle') {
      // Classic brass double-ring bicycle bell ("ding-ding!")
      for (const offset of [0, 0.13]) {
        const t0 = now + offset;
        for (const [freq, amp] of [[2637, 0.065], [5274, 0.028]]) {
          const osc = this.ctx.createOscillator();
          const gain = this.ctx.createGain();
          osc.type = 'sine';
          osc.frequency.value = freq;
          gain.gain.setValueAtTime(0.001, t0);
          gain.gain.linearRampToValueAtTime(amp, t0 + 0.006);
          gain.gain.exponentialRampToValueAtTime(0.0008, t0 + 0.42);
          osc.connect(gain);
          gain.connect(this.ctx.destination);
          osc.start(t0);
          osc.stop(t0 + 0.44);
        }
      }
      return;
    }
    const freqs = vehicleKind === 'motorcycle' ? [493.88, 622.25] : [392, 493.88];
    for (const freq of freqs) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;

      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = vehicleKind === 'motorcycle' ? 1050 : 780;

      gain.gain.setValueAtTime(0.001, now);
      gain.gain.exponentialRampToValueAtTime(0.065, now + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.3);
    }
  }

  /** Nobody drives. */
  public silenceEngine(): void {
    if (!this.driven) return;
    this.driven = false;
    this.engine?.stop(true);
    if (this.ctx) this.driftGain?.gain.setTargetAtTime(0, this.ctx.currentTime, 0.06);
  }

  public playDribble(): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.085);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.09, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.12);
  }

  public playSwish(): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Crisp white-noise net swish
    const len = Math.floor(this.ctx.sampleRate * 0.24);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.setValueAtTime(2800, now);
    filt.frequency.exponentialRampToValueAtTime(1400, now + 0.2);
    filt.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.11, now + 0.03);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);

    // Subtle uplifting make chime
    for (const [idx, freq] of [587.33, 880].entries()) {
      const osc = this.ctx.createOscillator();
      const og = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const t = now + idx * 0.055;
      og.gain.setValueAtTime(0.001, t);
      og.gain.linearRampToValueAtTime(0.055, t + 0.015);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(og);
      og.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    }
  }

  public playRimClank(): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (const freq of [310, 465]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.exponentialRampToValueAtTime(freq * 0.65, now + 0.14);
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.value = 620;
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.06, now + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
      osc.connect(filt);
      filt.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.18);
    }
  }

  public playBuzzer(): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (const freq of [146.8, 155.6]) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.value = freq;
      const filt = this.ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.value = 650;
      gain.gain.setValueAtTime(0.001, now);
      gain.gain.linearRampToValueAtTime(0.075, now + 0.03);
      gain.gain.setValueAtTime(0.075, now + 0.52);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.68);
      osc.connect(filt);
      filt.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.7);
    }
  }

  public playCheckpoint(): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, idx) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      const t = now + idx * 0.07;
      gain.gain.setValueAtTime(0.001, t);
      gain.gain.exponentialRampToValueAtTime(0.08, t + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.28);
    });
  }

  /** Money coming in: a till drawer and two coins. */
  public playCash(): void {
    this.hiss(0.05, 5200, 0.09);
    this.notes('triangle', [1318.5, 1975.5, 2637], 0.07, 0.3, 0.07);
  }

  /** Something on the phone: a ride request, a friend joining, a turn coming up. */
  public playPing(): void {
    this.notes('sine', [880, 1174.7], 0.1, 0.32, 0.09);
  }

  /** Two hands on a rebound: a slap, harder when it was snatched out of the air. */
  public playBoard(hard: boolean): void {
    this.hiss(0.06, hard ? 1500 : 1000, hard ? 0.3 : 0.18);
    this.notes('sine', hard ? [170, 96] : [130], 0.03, 0.12, hard ? 0.26 : 0.16);
  }

  /** A car door shutting. */
  public playDoor(): void {
    this.hiss(0.07, 420, 0.3);
    this.notes('sine', [92], 0, 0.14, 0.28);
  }

  /** The start and the end of a game at the courts. */
  public playWhistle(): void {
    this.notes('square', [2350, 2480, 2350, 2480, 2350], 0.055, 0.1, 0.025);
  }

  /** Winning something. */
  public playWin(): void {
    this.notes('triangle', [523.3, 659.3, 784, 1046.5], 0.11, 0.42, 0.09);
  }

  /** A shot: the crack, the thump under it, and what comes back from the houses. */
  public playShot(gun: GunId): void {
    if (!this.enabled || !this.ctx) return;
    const { ctx } = this;
    const { crack, body, tail, thump: deep } = SHOTS[gun];
    const at = ctx.currentTime;
    this.gunNoise ??= noiseOf(ctx, 1.8);
    const layer = (type: BiquadFilterType, from: number, to: number, loud: number, seconds: number, late = 0): void => {
      const source = ctx.createBufferSource();
      source.buffer = this.gunNoise;
      source.playbackRate.value = 0.94 + Math.random() * 0.12;
      const filter = ctx.createBiquadFilter();
      filter.type = type;
      filter.frequency.setValueAtTime(from, at + late);
      filter.frequency.exponentialRampToValueAtTime(to, at + late + seconds);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, at + late);
      gain.gain.linearRampToValueAtTime(loud, at + late + (late ? 0.03 : 0.0015));
      gain.gain.exponentialRampToValueAtTime(0.0001, at + late + seconds);
      source.connect(filter).connect(gain).connect(ctx.destination);
      source.start(at + late, Math.random() * 0.05);
      source.stop(at + late + seconds + 0.02);
    };
    layer('highpass', ...crack);
    layer('lowpass', ...body);
    layer('lowpass', ...tail, 0.07);
    const [from, to, loud, seconds] = deep;
    const thump = ctx.createOscillator();
    const gain = ctx.createGain();
    thump.frequency.setValueAtTime(from, at);
    thump.frequency.exponentialRampToValueAtTime(to, at + seconds * 0.86);
    gain.gain.setValueAtTime(loud, at);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + seconds);
    thump.connect(gain).connect(ctx.destination);
    thump.start(at);
    thump.stop(at + seconds + 0.02);
  }

  /** A bullet on a steel plate, or on a board, so many seconds later. */
  public playTarget(steel: boolean, late: number): void {
    if (steel) {
      const pitch = 1180 + Math.random() * 90;
      this.notes('sine', [pitch], 0, 0.7, 0.075, late);
      this.notes('sine', [pitch * 2.76], 0, 0.34, 0.04, late);
      this.notes('triangle', [pitch * 5.4], 0, 0.1, 0.03, late);
    } else this.notes('triangle', [240, 150], 0.012, 0.07, 0.13, late);
  }

  /** Metal on metal: an empty gun, or one of the steps of loading it. */
  public playGunClick(heavy: boolean): void {
    this.hiss(heavy ? 0.045 : 0.02, heavy ? 2100 : 3600, heavy ? 0.22 : 0.13);
    if (heavy) this.notes('square', [320], 0, 0.03, 0.03);
  }

  /** Notes one after the other, `gap` seconds apart, each ringing for `ring` seconds. */
  private notes(type: OscillatorType, pitches: readonly number[], gap: number, ring: number, loud: number, late = 0): void {
    if (!this.enabled || !this.ctx) return;
    pitches.forEach((pitch, i) => {
      const at = this.ctx!.currentTime + late + i * gap;
      const osc = this.ctx!.createOscillator();
      const gain = this.ctx!.createGain();
      osc.type = type;
      osc.frequency.value = pitch;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(loud, at + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + ring);
      osc.connect(gain).connect(this.ctx!.destination);
      osc.start(at);
      osc.stop(at + ring + 0.02);
    });
  }

  /** A short breath of noise around `pitch`. */
  private hiss(seconds: number, pitch: number, loud: number): void {
    if (!this.enabled || !this.ctx) return;
    const buffer = this.ctx.createBuffer(1, Math.ceil(this.ctx.sampleRate * seconds), this.ctx.sampleRate);
    const wave = buffer.getChannelData(0);
    for (let i = 0; i < wave.length; i++) wave[i] = (Math.random() * 2 - 1) * (1 - i / wave.length);
    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = pitch;
    const gain = this.ctx.createGain();
    gain.gain.value = loud;
    source.connect(filter).connect(gain).connect(this.ctx.destination);
    source.start();
  }

  public playTennisHit(power = 0.75): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.075);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < len; i++) {
      ch[i] = (Math.random() * 2 - 1) * Math.exp((-i / len) * 6.5);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const filt = this.ctx.createBiquadFilter();
    filt.type = 'bandpass';
    filt.frequency.value = 1150 + power * 700;
    filt.Q.value = 1.9;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11 + power * 0.07, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
    src.connect(filt);
    filt.connect(g);
    g.connect(this.ctx.destination);
    src.start(now);

    const osc = this.ctx.createOscillator();
    const og = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(280 + power * 130, now);
    osc.frequency.exponentialRampToValueAtTime(110, now + 0.065);
    og.gain.setValueAtTime(0.09 + power * 0.05, now);
    og.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(og);
    og.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  public playTennisBounce(): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(215, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.055);
    gain.gain.setValueAtTime(0.07, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  public playTennisNet(): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(48, now + 0.11);
    gain.gain.setValueAtTime(0.085, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  public playTennisPoint(playerWon: boolean): void {
    if (!this.enabled || !this.ctx) return;
    const now = this.ctx.currentTime;
    const notes = playerWon ? [523.25, 659.25, 783.99] : [330, 246.94];
    for (let i = 0; i < notes.length; i++) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = notes[i];
      const t = now + i * 0.075;
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.06, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(g);
      g.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    }
  }
}

/** So many seconds of noise. */
function noiseOf(ctx: AudioContext, seconds: number): AudioBuffer {
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * seconds), ctx.sampleRate);
  const wave = buffer.getChannelData(0);
  for (let i = 0; i < wave.length; i++) wave[i] = Math.random() * 2 - 1;
  return buffer;
}
