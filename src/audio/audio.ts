// Runtime-synthesized audio (GDD B.18): every sound is built from oscillators and filtered noise with WebAudio —
// no audio files. Positional effects pan and fade with distance from the camera. A generative night-music loop
// adds drums while you are wanted. The engine follows your car's speed; sirens grow louder as cruisers close in.

type Pos = { x: number; y: number } | null;

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private noise!: AudioBuffer;
  private engine: { osc: OscillatorNode; osc2: OscillatorNode; gain: GainNode; filter: BiquadFilterNode } | null = null;
  private siren: { osc: OscillatorNode; gain: GainNode } | null = null;
  private music = { next: 0, step: 0, bar: 0, on: false, intense: 0 };
  private lastPlay = new Map<string, number>();
  volumes = { master: 0.8, music: 0.5, sfx: 0.8 };
  listener: { x: number; y: number } = { x: 0, y: 0 };
  /** World units at which positional sounds fade out. */
  range = 900;

  /** Must be called from a user gesture (browsers block audio until then). */
  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') void this.ctx.resume(); return; }
    const AC = (window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext }).AudioContext
      ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = new AC();
    this.ctx = ctx;
    this.master = ctx.createGain(); this.master.connect(ctx.destination);
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    comp.connect(this.master);
    this.sfxBus = ctx.createGain(); this.sfxBus.connect(comp);
    this.musicBus = ctx.createGain(); this.musicBus.connect(comp);
    const len = ctx.sampleRate * 1.5;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    this.applyVolumes();
  }

  get ready() { return !!this.ctx && this.ctx.state === 'running'; }

  setVolumes(v: { master: number; music: number; sfx: number }) { this.volumes = { ...v }; this.applyVolumes(); }
  private applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(this.volumes.master, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(this.volumes.sfx, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.volumes.music * 0.55, t, 0.05);
  }

  // ------------------------------------------------------------------ one-shots

  play(name: string, x?: number, y?: number, vol = 1) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    // rate-limit identical sounds (crowds of gunshots, ticks)
    const now = ctx.currentTime, last = this.lastPlay.get(name) ?? -1;
    if (now - last < 0.03) return;
    this.lastPlay.set(name, now);
    let gain = vol, pan = 0;
    if (x !== undefined && y !== undefined) {
      const dx = x - this.listener.x, dy = y - this.listener.y;
      const d = Math.hypot(dx, dy);
      if (d > this.range) return;
      gain *= 1 - d / this.range;
      pan = Math.max(-1, Math.min(1, dx / 500));
    }
    if (gain < 0.02) return;
    const out = ctx.createGain(); out.gain.value = gain;
    const panner = ctx.createStereoPanner(); panner.pan.value = pan;
    out.connect(panner); panner.connect(this.sfxBus);
    const t = now + 0.005;
    const S = SOUNDS[name];
    if (S) S(this, out, t); else SOUNDS.ui(this, out, t);
  }

  // building blocks used by SOUNDS
  tone(out: AudioNode, t: number, type: OscillatorType, f0: number, f1: number, dur: number, peak = 0.3, attack = 0.005) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(out);
    o.start(t); o.stop(t + dur + 0.05);
  }
  burst(out: AudioNode, t: number, dur: number, peak: number, type: BiquadFilterType, f0: number, f1 = f0, q = 1) {
    const ctx = this.ctx!;
    const s = ctx.createBufferSource(); s.buffer = this.noise;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) f.frequency.exponentialRampToValueAtTime(Math.max(30, f1), t + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(peak, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(out);
    s.start(t, Math.random() * 1); s.stop(t + dur + 0.05);
  }

  // ------------------------------------------------------------------ loops

  /** Engine drone for the player's car: speed 0..1 (null = on foot). */
  setEngine(speed: number | null) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (speed === null) {
      if (this.engine) {
        const e = this.engine; this.engine = null;
        e.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.08);
        e.osc.stop(ctx.currentTime + 0.4); e.osc2.stop(ctx.currentTime + 0.4);
      }
      return;
    }
    if (!this.engine) {
      const osc = ctx.createOscillator(); osc.type = 'sawtooth';
      const osc2 = ctx.createOscillator(); osc2.type = 'square';
      const filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 400;
      const gain = ctx.createGain(); gain.gain.value = 0;
      osc.connect(filter); osc2.connect(filter); filter.connect(gain); gain.connect(this.sfxBus);
      osc.start(); osc2.start();
      this.engine = { osc, osc2, gain, filter };
    }
    const e = this.engine, t = ctx.currentTime;
    const f = 38 + speed * 95;
    e.osc.frequency.setTargetAtTime(f, t, 0.08);
    e.osc2.frequency.setTargetAtTime(f * 0.5, t, 0.08);
    e.filter.frequency.setTargetAtTime(300 + speed * 900, t, 0.1);
    e.gain.gain.setTargetAtTime(0.05 + speed * 0.05, t, 0.1);
  }

  /** Two-tone siren: loudness 0..1 from the nearest cruiser with its siren on. */
  setSiren(level: number) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    if (level <= 0.01) {
      if (this.siren) { const s = this.siren; this.siren = null; s.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.1); s.osc.stop(ctx.currentTime + 0.5); }
      return;
    }
    if (!this.siren) {
      const osc = ctx.createOscillator(); osc.type = 'triangle';
      const gain = ctx.createGain(); gain.gain.value = 0;
      osc.connect(gain); gain.connect(this.sfxBus); osc.start();
      this.siren = { osc, gain };
    }
    const t = ctx.currentTime;
    const hi = Math.floor(t * 1.6) % 2 === 0;
    this.siren.osc.frequency.setTargetAtTime(hi ? 960 : 720, t, 0.02);
    this.siren.gain.gain.setTargetAtTime(0.07 * level, t, 0.1);
  }

  /** Generative music: call every frame; intensity 0 (calm) .. 1 (wanted). */
  updateMusic(on: boolean, intensity: number) {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    const m = this.music;
    m.intense = intensity;
    if (!on) { m.on = false; return; }
    if (!m.on) { m.on = true; m.next = ctx.currentTime + 0.1; }
    const spb = 60 / (86 + intensity * 24) / 2; // eighth notes
    while (m.next < ctx.currentTime + 0.25) {
      this.musicStep(m.next, m.step, m.bar, intensity);
      m.next += spb;
      m.step = (m.step + 1) % 16;
      if (m.step === 0) m.bar = (m.bar + 1) % 8;
    }
  }

  private musicStep(t: number, step: number, bar: number, k: number) {
    const out = this.musicBus;
    // A natural minor, progression i – VI – III – VII
    const roots = [45, 41, 48, 43];
    const root = roots[Math.floor(bar / 2) % 4];
    const hz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
    if (step % 4 === 0) this.tone(out, t, 'triangle', hz(root - 12), hz(root - 12), 0.42, 0.22, 0.01);
    if (step === 0) for (const iv of [0, 3, 7]) this.tone(out, t, 'sine', hz(root + 12 + iv), hz(root + 12 + iv), 1.6, 0.035, 0.3);
    const scale = [0, 3, 5, 7, 10, 12];
    if ((step === 6 || step === 11) && (bar + step) % 3 !== 0) {
      const n = root + 24 + scale[(bar * 3 + step) % scale.length];
      this.tone(out, t, 'square', hz(n), hz(n), 0.18, 0.025, 0.01);
    }
    if (step % 2 === 1) this.burst(out, t, 0.04, 0.05 + k * 0.04, 'highpass', 7000);
    if (k > 0.05) {
      if (step % 8 === 0) this.tone(out, t, 'sine', 120, 45, 0.18, 0.5 * k, 0.002);
      if (step % 8 === 4) this.burst(out, t, 0.12, 0.25 * k, 'bandpass', 1800, 900, 0.8);
    }
  }
}

/** Sound recipes by name (keep in step with g.sound(...) calls). */
const SOUNDS: Record<string, (a: AudioEngine, out: AudioNode, t: number) => void> = {
  punch: (a, o, t) => { a.burst(o, t, 0.09, 0.7, 'lowpass', 900, 200); a.tone(o, t, 'sine', 140, 60, 0.1, 0.4); },
  whoosh: (a, o, t) => a.burst(o, t, 0.12, 0.25, 'bandpass', 600, 2400, 1.5),
  gun: (a, o, t) => { a.burst(o, t, 0.16, 0.9, 'lowpass', 4000, 300); a.tone(o, t, 'square', 180, 50, 0.08, 0.3); },
  shotgun: (a, o, t) => { a.burst(o, t, 0.3, 1, 'lowpass', 3000, 150); a.tone(o, t, 'sine', 120, 40, 0.2, 0.5); },
  smg: (a, o, t) => a.burst(o, t, 0.07, 0.6, 'lowpass', 5000, 600),
  taser: (a, o, t) => { a.tone(o, t, 'sawtooth', 1400, 1100, 0.25, 0.12); a.burst(o, t, 0.25, 0.2, 'highpass', 3000); },
  crash: (a, o, t) => { a.burst(o, t, 0.45, 0.9, 'lowpass', 2500, 120); a.tone(o, t, 'sine', 90, 40, 0.3, 0.4); },
  wreck: (a, o, t) => { a.burst(o, t, 0.9, 1, 'lowpass', 1800, 80); a.tone(o, t, 'sawtooth', 70, 30, 0.6, 0.3); },
  explosion: (a, o, t) => { a.burst(o, t, 1.2, 1, 'lowpass', 1200, 60); a.tone(o, t, 'sine', 80, 25, 0.9, 0.7); },
  thud: (a, o, t) => { a.tone(o, t, 'sine', 110, 45, 0.18, 0.6); a.burst(o, t, 0.12, 0.4, 'lowpass', 600, 150); },
  down: (a, o, t) => a.tone(o, t, 'sine', 240, 90, 0.25, 0.25),
  horn: (a, o, t) => { a.tone(o, t, 'square', 392, 392, 0.4, 0.12, 0.01); a.tone(o, t, 'square', 494, 494, 0.4, 0.1, 0.01); },
  siren_start: (a, o, t) => { a.tone(o, t, 'triangle', 700, 980, 0.35, 0.18); a.tone(o, t + 0.35, 'triangle', 980, 700, 0.35, 0.18); },
  escape: (a, o, t) => { [660, 523, 440].forEach((f, i) => a.tone(o, t + i * 0.09, 'triangle', f, f, 0.18, 0.2)); },
  cash: (a, o, t) => { a.tone(o, t, 'sine', 1318, 1318, 0.08, 0.25); a.tone(o, t + 0.07, 'sine', 1760, 1760, 0.16, 0.25); },
  heal: (a, o, t) => a.tone(o, t, 'sine', 440, 880, 0.35, 0.2, 0.03),
  door: (a, o, t) => { a.burst(o, t, 0.05, 0.4, 'bandpass', 1500, 1500, 2); a.tone(o, t + 0.04, 'square', 160, 120, 0.05, 0.1); },
  cloth: (a, o, t) => a.burst(o, t, 0.3, 0.25, 'bandpass', 2500, 1200, 0.7),
  reload: (a, o, t) => { a.burst(o, t, 0.04, 0.4, 'highpass', 2500); a.burst(o, t + 0.14, 0.05, 0.5, 'highpass', 1800); },
  spray: (a, o, t) => a.burst(o, t, 0.9, 0.3, 'highpass', 3500, 5000),
  alarm: (a, o, t) => { for (let i = 0; i < 4; i++) a.tone(o, t + i * 0.18, 'square', i % 2 ? 880 : 660, i % 2 ? 880 : 660, 0.16, 0.1); },
  banner: (a, o, t) => { [523, 659, 784].forEach((f) => a.tone(o, t, 'triangle', f, f, 0.6, 0.08, 0.02)); },
  tier: (a, o, t) => { [523, 659, 784, 1046].forEach((f, i) => a.tone(o, t + i * 0.08, 'triangle', f, f, 0.4, 0.14)); },
  ability: (a, o, t) => { a.burst(o, t, 0.25, 0.3, 'bandpass', 400, 2200, 2); a.tone(o, t, 'sine', 520, 1040, 0.2, 0.12); },
  ui: (a, o, t) => a.tone(o, t, 'triangle', 880, 880, 0.06, 0.12),
  ui_back: (a, o, t) => a.tone(o, t, 'triangle', 600, 440, 0.08, 0.12),
  ui_confirm: (a, o, t) => { a.tone(o, t, 'triangle', 660, 660, 0.06, 0.14); a.tone(o, t + 0.06, 'triangle', 990, 990, 0.1, 0.14); },
  mg_tick: (a, o, t) => a.tone(o, t, 'square', 1200, 1200, 0.025, 0.06),
  mg_click: (a, o, t) => { a.burst(o, t, 0.04, 0.5, 'bandpass', 2600, 2600, 4); a.tone(o, t, 'square', 1800, 1800, 0.03, 0.1); },
  mg_lock: (a, o, t) => { a.burst(o, t, 0.08, 0.6, 'bandpass', 900, 900, 3); a.tone(o, t, 'sine', 300, 200, 0.12, 0.3); },
  mg_spark: (a, o, t) => { a.burst(o, t, 0.1, 0.35, 'highpass', 4000); a.tone(o, t, 'sawtooth', 1600, 900, 0.08, 0.08); },
  mg_bad: (a, o, t) => a.tone(o, t, 'sawtooth', 220, 110, 0.22, 0.18),
  mg_success: (a, o, t) => { [523, 659, 784, 1046].forEach((f, i) => a.tone(o, t + i * 0.06, 'triangle', f, f, 0.25, 0.16)); },
  mg_fail: (a, o, t) => { [392, 311, 233].forEach((f, i) => a.tone(o, t + i * 0.1, 'triangle', f, f, 0.25, 0.16)); },
};

export const SOUND_NAMES = Object.keys(SOUNDS);
export type { Pos };
