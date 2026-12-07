// WebAudio ile küçük sentetik ses efektleri. Harici dosya gerektirmez.

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.noiseBuffer = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.55;
    this.master.connect(this.ctx.destination);
    this.noiseBuffer = this._makeNoise(1.2);
  }

  setMuted(v) {
    this.muted = v;
    if (this.master) this.master.gain.value = v ? 0 : 0.55;
  }

  _makeNoise(seconds) {
    const ctx = this.ctx;
    const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  }

  _tone({ freq = 440, type = "sine", dur = 0.15, gain = 0.2, slide = null, delay = 0 }) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, slide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  _noise({ dur = 0.2, gain = 0.2, filter = 1200, delay = 0, q = 1 }) {
    if (!this.ctx || !this.noiseBuffer) return;
    const t0 = this.ctx.currentTime + delay;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.value = filter;
    bp.Q.value = q;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(bp).connect(g).connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.02);
  }

  click() {
    this._tone({ freq: 620, type: "triangle", dur: 0.07, gain: 0.12, slide: 380 });
  }

  sauce() {
    this._noise({ dur: 0.16, gain: 0.12, filter: 500, q: 0.8 });
    this._tone({ freq: 180, type: "sine", dur: 0.12, gain: 0.08, slide: 120 });
  }

  sprinkle() {
    this._noise({ dur: 0.09, gain: 0.08, filter: 3200, q: 1.5 });
  }

  place() {
    this._tone({ freq: 330, type: "triangle", dur: 0.08, gain: 0.1, slide: 260 });
    this._noise({ dur: 0.05, gain: 0.05, filter: 2000 });
  }

  cut() {
    this._noise({ dur: 0.14, gain: 0.14, filter: 1800, q: 2 });
    this._tone({ freq: 900, type: "sawtooth", dur: 0.1, gain: 0.04, slide: 300 });
  }

  oven() {
    this._tone({ freq: 120, type: "sawtooth", dur: 0.5, gain: 0.06, slide: 90 });
    this._noise({ dur: 0.5, gain: 0.05, filter: 700, q: 0.5 });
  }

  ding() {
    this._tone({ freq: 880, type: "sine", dur: 0.5, gain: 0.16 });
    this._tone({ freq: 1320, type: "sine", dur: 0.6, gain: 0.1, delay: 0.05 });
  }

  coin() {
    this._tone({ freq: 1046, type: "square", dur: 0.08, gain: 0.08 });
    this._tone({ freq: 1568, type: "square", dur: 0.12, gain: 0.08, delay: 0.08 });
    this._tone({ freq: 2093, type: "triangle", dur: 0.16, gain: 0.06, delay: 0.16 });
  }

  success() {
    const notes = [523, 659, 784, 1046];
    notes.forEach((f, i) => this._tone({ freq: f, type: "triangle", dur: 0.2, gain: 0.1, delay: i * 0.09 }));
  }

  fail() {
    this._tone({ freq: 300, type: "sawtooth", dur: 0.18, gain: 0.1, slide: 240 });
    this._tone({ freq: 220, type: "sawtooth", dur: 0.24, gain: 0.1, slide: 160, delay: 0.16 });
  }

  whoosh() {
    this._noise({ dur: 0.18, gain: 0.09, filter: 900, q: 0.7 });
  }

  toggleOn() {
    this._tone({ freq: 660, type: "sine", dur: 0.12, gain: 0.12, slide: 990 });
  }

  toggleOff() {
    this._tone({ freq: 660, type: "sine", dur: 0.12, gain: 0.1, slide: 330 });
  }
}
