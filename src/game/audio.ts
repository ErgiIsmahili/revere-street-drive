/** One note of a tune: its pitch (60 is middle C), the beat it starts on, how many beats it lasts, and how loud it is, 0 to 1. */
export type BarNote = readonly [pitch: number, at: number, beats: number, loud: number];

export type RadioStation = 'off' | 'synthwave' | 'lofi' | 'beats';

export const RADIO_LABELS: Record<RadioStation, string> = {
  off: 'Radio Off',
  synthwave: '🌊 104.5 Coastal Synth',
  lofi: '🌆 98.3 Midnight Lo-Fi',
  beats: '⚡ 107.9 Broadway Beats',
};

const RADIO_ORDER: RadioStation[] = ['off', 'synthwave', 'lofi', 'beats'];

export class DrivingAudio {
  private ctx: AudioContext | null = null;
  private engineOsc: OscillatorNode | null = null;
  private engineSubOsc: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private driftGain: GainNode | null = null;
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
  private lastGear = 0;
  private shiftPopTimer = 0;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public setRadioStation(station: RadioStation): void {
    this.radioStation = station;
    if (station !== 'off' && !this.enabled) {
      this.toggle();
    }
    this.syncRadioTimer();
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
      if (this.ctx?.state === 'suspended') {
        void this.ctx.resume();
      }
      this.syncRadioTimer();
    } else {
      this.enabled = false;
      this.syncRadioTimer();
      if (this.ctx) {
        const now = this.ctx.currentTime;
        this.engineGain?.gain.setTargetAtTime(0, now, 0.08);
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

    // Warm dual-oscillator engine synth
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 260;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0;

    this.engineOsc = this.ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineOsc.frequency.value = 62;

    this.engineSubOsc = this.ctx.createOscillator();
    this.engineSubOsc.type = 'triangle';
    this.engineSubOsc.frequency.value = 31;

    this.engineOsc.connect(filter);
    this.engineSubOsc.connect(filter);
    filter.connect(this.engineGain);
    this.engineGain.connect(this.ctx.destination);

    this.engineOsc.start();
    this.engineSubOsc.start();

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

  public update(
    speedMph: number,
    isDrifting: boolean,
    isBoosting: boolean,
    vehicleKind: 'car' | 'motorcycle' | 'bicycle' = 'car'
  ): void {
    if (!this.enabled || !this.ctx || !this.engineOsc || !this.engineSubOsc || !this.engineGain || !this.driftGain) {
      return;
    }
    const now = this.ctx.currentTime;
    if (vehicleKind === 'bicycle') {
      this.engineGain.gain.setTargetAtTime(0, now, 0.06);
      this.driftGain.gain.setTargetAtTime(0, now, 0.06);
      return;
    }
    const mph = Math.abs(speedMph);
    // Simulate 6-speed gear shifts so engine note climbs realistically up to 185+ mph
    const gearBounds = [0, 32, 60, 92, 128, 162, 220];
    let gear = 0;
    while (gear < 5 && mph >= gearBounds[gear + 1]) gear++;
    const lo = gearBounds[gear];
    const hi = gearBounds[gear + 1];
    const gearRpm = mph < 2 ? 0 : 0.25 + 0.75 * Math.min(1, (mph - lo) / Math.max(1, hi - lo));
    const overall = Math.min(mph / 185, 1.15);

    if (gear > this.lastGear && mph > 28) {
      // Brief ignition-cut dip + subtle exhaust burble pop on upshifts!
      this.shiftPopTimer = 0.09;
      const popOsc = this.ctx.createOscillator();
      const popGain = this.ctx.createGain();
      popOsc.type = 'triangle';
      popOsc.frequency.setValueAtTime(vehicleKind === 'motorcycle' ? 135 : 95, now);
      popOsc.frequency.exponentialRampToValueAtTime(vehicleKind === 'motorcycle' ? 75 : 55, now + 0.085);
      popGain.gain.setValueAtTime(0.04, now);
      popGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      popOsc.connect(popGain);
      popGain.connect(this.ctx.destination);
      popOsc.start(now);
      popOsc.stop(now + 0.095);
    }
    this.lastGear = gear;
    if (this.shiftPopTimer > 0) {
      this.shiftPopTimer = Math.max(0, this.shiftPopTimer - 0.016);
    }
    const shiftDip = this.shiftPopTimer > 0 ? 0.62 : 1.0;

    const pitchMult = vehicleKind === 'motorcycle' ? 1.55 : 1.0;
    const baseFreq = (52 + gearRpm * 130 + overall * 45 + (isBoosting ? 28 : 0)) * pitchMult * (this.shiftPopTimer > 0 ? 0.92 : 1.0);
    this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.05);
    this.engineSubOsc.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.05);
    this.engineGain.gain.setTargetAtTime(
      ((vehicleKind === 'motorcycle' ? 0.026 : 0.03) + overall * 0.038 + gearRpm * 0.012) * shiftDip,
      now,
      0.045
    );
    this.driftGain.gain.setTargetAtTime(isDrifting && mph > 14 ? 0.055 : 0, now, 0.06);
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

  public silenceEngine(): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.engineGain) this.engineGain.gain.setTargetAtTime(0, now, 0.08);
    if (this.driftGain) this.driftGain.gain.setTargetAtTime(0, now, 0.06);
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

  /** A few bars of music, with `beat` seconds to a beat. */
  public playBars(notes: readonly BarNote[], beat: number): void {
    if (!this.enabled || !this.ctx) return;
    const start = this.ctx.currentTime + 0.05;
    const warm = this.ctx.createBiquadFilter();
    warm.type = 'lowpass';
    warm.frequency.value = 1900;
    warm.connect(this.ctx.destination);
    for (const [pitch, at, beats, loud] of notes) {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const from = start + at * beat;
      const to = from + beats * beat * 0.92;
      osc.type = pitch < 50 ? 'triangle' : 'sawtooth';
      osc.frequency.value = 440 * 2 ** ((pitch - 69) / 12);
      gain.gain.setValueAtTime(0.0001, from);
      gain.gain.linearRampToValueAtTime(loud * 0.09, from + 0.02);
      gain.gain.exponentialRampToValueAtTime(loud * 0.045, Math.max(from + 0.03, to - 0.05));
      gain.gain.exponentialRampToValueAtTime(0.0001, to + 0.06);
      osc.connect(gain).connect(warm);
      osc.start(from);
      osc.stop(to + 0.08);
    }
  }

  /** Notes one after the other, `gap` seconds apart, each ringing for `ring` seconds. */
  private notes(type: OscillatorType, pitches: readonly number[], gap: number, ring: number, loud: number): void {
    if (!this.enabled || !this.ctx) return;
    pitches.forEach((pitch, i) => {
      const at = this.ctx!.currentTime + i * gap;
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
