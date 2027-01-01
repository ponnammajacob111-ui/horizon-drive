// Synthesised engine, wind, tyre and ambient sounds. No audio files are used.
export class GameAudio {
  constructor(muted = false) {
    this.muted = !!muted;
    this.ctx = null;
    this.nodes = null;
    this.chirpTimer = 3;
  }

  start() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.build();
    } catch (err) {
      this.ctx = null;
      this.nodes = null;
    }
  }

  build() {
    const ctx = this.ctx;
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.72;
    master.connect(ctx.destination);

    // Looping noise buffer shared by wind, skid and ambience.
    const len = Math.floor(ctx.sampleRate * 2);
    const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = last * 0.55 + white * 0.45;
      data[i] = last;
    }
    const makeNoise = (offset) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.start(0, offset);
      return src;
    };

    // ---- Engine -------------------------------------------------------------
    const engineGain = ctx.createGain();
    engineGain.gain.value = 0;
    const engineFilter = ctx.createBiquadFilter();
    engineFilter.type = 'lowpass';
    engineFilter.frequency.value = 700;
    engineFilter.Q.value = 1.1;
    engineGain.connect(engineFilter);
    engineFilter.connect(master);

    const mkOsc = (type, gain, detune = 0) => {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = 60;
      osc.detune.value = detune;
      const g = ctx.createGain();
      g.gain.value = gain;
      osc.connect(g);
      g.connect(engineGain);
      osc.start(now);
      return osc;
    };
    const osc1 = mkOsc('sawtooth', 0.5, 0);
    const osc2 = mkOsc('sawtooth', 0.34, 9);
    const osc3 = mkOsc('square', 0.26, 0);
    const osc4 = mkOsc('sawtooth', 0.12, 1204);

    // ---- Wind / road noise ---------------------------------------------------
    const windGain = ctx.createGain();
    windGain.gain.value = 0;
    const windFilter = ctx.createBiquadFilter();
    windFilter.type = 'bandpass';
    windFilter.frequency.value = 500;
    windFilter.Q.value = 0.7;
    windGain.connect(windFilter);
    windFilter.connect(master);
    makeNoise(0.2).connect(windGain);

    // ---- Tyre scrub ----------------------------------------------------------
    const skidGain = ctx.createGain();
    skidGain.gain.value = 0;
    const skidFilter = ctx.createBiquadFilter();
    skidFilter.type = 'bandpass';
    skidFilter.frequency.value = 1250;
    skidFilter.Q.value = 0.9;
    skidGain.connect(skidFilter);
    skidFilter.connect(master);
    makeNoise(0.9).connect(skidGain);

    // ---- Soft surf / breeze ambience ----------------------------------------
    const ambGain = ctx.createGain();
    ambGain.gain.value = 0.04;
    const ambFilter = ctx.createBiquadFilter();
    ambFilter.type = 'lowpass';
    ambFilter.frequency.value = 380;
    ambFilter.Q.value = 0.4;
    ambGain.connect(ambFilter);
    ambFilter.connect(master);
    makeNoise(1.3).connect(ambGain);

    this.nodes = {
      master, engineGain, engineFilter, osc1, osc2, osc3, osc4,
      windGain, windFilter, skidGain, skidFilter, ambGain, ambFilter,
    };
  }

  setMuted(muted) {
    this.muted = !!muted;
    if (this.ctx && this.nodes) {
      const t = this.ctx.currentTime;
      this.nodes.master.gain.cancelScheduledValues(t);
      this.nodes.master.gain.setTargetAtTime(this.muted ? 0 : 0.72, t, 0.04);
    }
  }

  chirp() {
    const ctx = this.ctx;
    if (!ctx || !this.nodes) return;
    const t = ctx.currentTime;
    const base = 2300 + Math.random() * 900;
    for (let k = 0; k < 2 + Math.floor(Math.random() * 2); k++) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      const st = t + k * 0.13;
      osc.frequency.setValueAtTime(base * (0.9 + Math.random() * 0.3), st);
      osc.frequency.exponentialRampToValueAtTime(base * (1.2 + Math.random() * 0.3), st + 0.07);
      g.gain.setValueAtTime(0, st);
      g.gain.linearRampToValueAtTime(0.018, st + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, st + 0.11);
      osc.connect(g);
      g.connect(this.nodes.master);
      osc.start(st);
      osc.stop(st + 0.14);
    }
  }

  update(dt, car, params) {
    if (!this.ctx || !this.nodes) return;
    const n = this.nodes;
    const t = this.ctx.currentTime;
    const { active, gas, brake, handbrake, paused } = params;
    const driving = active && !paused;
    const speed = Math.abs(car.vLong);
    const rpm = car.rpm;
    const load = driving ? (gas ? 1 : brake ? 0.12 : 0.32) : 0.16;
    const offroad = !car.onRoad;

    // Engine pitch follows smoothed RPM; a little extra when revving at standstill.
    const base = 38 + rpm * 168 + (driving && gas && car.gearLabel === 'N' ? 22 : 0);
    const tc = 0.045;
    n.osc1.frequency.setTargetAtTime(base, t, tc);
    n.osc2.frequency.setTargetAtTime(base * 1.006, t, tc);
    n.osc3.frequency.setTargetAtTime(base * 0.5, t, tc);
    n.osc4.frequency.setTargetAtTime(base * 2.02, t, 0.03);

    const eg = driving ? 0.045 + 0.045 * load + 0.022 * rpm : 0;
    n.engineGain.gain.setTargetAtTime(eg, t, 0.07);
    n.engineFilter.frequency.setTargetAtTime(430 + rpm * 1700 + load * 520, t, 0.08);

    const sf = Math.min(1, speed / 58);
    const wg = driving ? sf * sf * 0.14 + (offroad ? Math.min(speed / 30, 1) * 0.035 : 0) : 0;
    n.windGain.gain.setTargetAtTime(wg, t, 0.12);
    n.windFilter.frequency.setTargetAtTime(offroad ? 340 : 470 + sf * 450, t, 0.15);

    const scrubbing = driving && car.onRoad && (handbrake || (car.slip > 2.6 && speed > 3));
    const sg = scrubbing ? Math.min(0.15, 0.035 + car.slip * 0.016) : 0;
    n.skidGain.gain.setTargetAtTime(sg, t, 0.05);
    n.skidFilter.frequency.setTargetAtTime(1100 + Math.min(car.slip, 12) * 45, t, 0.1);

    const amb = paused ? 0.018 : 0.04;
    n.ambGain.gain.setTargetAtTime(amb, t, 0.3);
    n.ambFilter.frequency.setTargetAtTime(360 + Math.sin(t * 0.23) * 70, t, 0.4);

    if (driving) {
      this.chirpTimer -= dt;
      if (this.chirpTimer <= 0) {
        this.chirpTimer = 4.5 + Math.random() * 6;
        this.chirp();
      }
    }
  }
}
