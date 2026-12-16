// Sesli müşteri: Gemini doğal TTS + tarayıcı yedeği, kesintisiz STT ve
// gerçek karşılıklı sohbet. Oyuncu konuşmaya başlarsa müşteri susar (barge-in).
import { STT_COMMANDS } from "./config.js";
import { clamp } from "./utils.js";

const TTS_CACHE_LIMIT = 28;

export class VoiceSystem {
  constructor({ settings, ai, onLog, onStatus, onCommand, onInterim, onBargeIn, onLevel }) {
    this.settings = settings;
    this.ai = ai || null;
    this.onLog = onLog || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onCommand = onCommand || (() => {});
    this.onInterim = onInterim || (() => {});
    this.onBargeIn = onBargeIn || (() => {});
    this.onLevel = onLevel || (() => {});

    this.voices = [];
    this._selectedVoice = null;
    this._speaking = false;
    this._currentUtterance = null;
    this._finishSpeak = null;
    this._speakToken = 0;
    this._speechStartedAt = 0;
    this._bargeFired = false;
    this._bargeStart = 0;

    this._audioCtx = null;
    this._ttsGain = null;
    this._audioSource = null;
    this._ttsCache = new Map();
    this._geminiTtsRetryAt = 0;
    this._geminiTtsWarnedAt = 0;
    this.lastTtsError = "";

    this._monitor = null;
    this._monitorPromise = null;
    this._monitorTimer = null;
    this._monitorBroken = false;
    this._micLevel = 0;
    this._noiseFloor = 0.012;
    const coarse = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)")?.matches;
    this._monitorInterval = coarse || (typeof window !== "undefined" && window.innerWidth < 820) ? 90 : 55;

    this.recognition = null;
    this._sttWanted = false;
    this._sttActive = false;
    this._manualStop = true;
    this._sttRestartTimer = null;
    this._suspended = false;

    this._loadVoices();
  }

  get ttsEnabled() {
    return this.settings.tts !== false;
  }

  get speaking() {
    return this._speaking;
  }

  get sttEnabled() {
    return this._sttWanted;
  }

  get sttActive() {
    return this._sttActive;
  }

  get micLevel() {
    return this._micLevel;
  }

  get ttsEngineMode() {
    const pref = String(this.settings.ttsEngine || "auto");
    if (pref === "browser") return "browser";
    const geminiReady = Boolean(this.ai?.hasKey) && Date.now() >= this._geminiTtsRetryAt;
    if (pref === "gemini") return geminiReady ? "gemini" : "browser";
    return geminiReady ? "gemini" : "browser";
  }

  get ttsEngineLabel() {
    return this.ttsEngineMode === "gemini" ? "Gemini doğal ses" : "Tarayıcı sesi";
  }

  setAI(ai) {
    this.ai = ai;
  }

  resetTtsFallback() {
    this._geminiTtsRetryAt = 0;
    this.lastTtsError = "";
    this._ttsCache.clear();
  }

  /* ---------------- TTS ---------------- */

  _loadVoices() {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) {
      this.onStatus("tts-unsupported", "Tarayıcı sesli okumayı desteklemiyor.");
      return;
    }
    const apply = () => {
      this.voices = window.speechSynthesis.getVoices();
      this._selectedVoice = this._pickVoice();
    };
    apply();
    window.speechSynthesis.onvoiceschanged = apply;
  }

  _pickVoice() {
    const want = this.settings.voiceURI;
    if (want) {
      const found = this.voices.find((v) => v.voiceURI === want);
      if (found) return found;
    }
    const tr = this.voices.filter((v) => /^tr/i.test(v.lang));
    if (tr.length) {
      const preferred = tr.find((v) =>
        /google|microsoft|seda|yelda|tolga|emel|natural|neural/i.test(v.name + v.voiceURI)
      );
      return preferred || tr[0];
    }
    return this.voices.find((v) => v.default) || this.voices[0] || null;
  }

  refreshVoice() {
    this._selectedVoice = this._pickVoice();
  }

  listVoices() {
    return this.voices.slice().sort((a, b) => a.lang.localeCompare(b.lang));
  }

  _ensureAudio() {
    if (!this._audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) throw new Error("Tarayıcı WebAudio desteklemiyor.");
      this._audioCtx = new AC();
      this._ttsGain = this._audioCtx.createGain();
      this._ttsGain.gain.value = 0.95;
      this._ttsGain.connect(this._audioCtx.destination);
    }
    if (this._audioCtx.state === "suspended") this._audioCtx.resume().catch(() => {});
    return this._audioCtx;
  }

  stopSpeaking(reason = "stop") {
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    if (this._audioSource) {
      try {
        this._audioSource.stop();
      } catch {
        /* ignore */
      }
      try {
        this._audioSource.disconnect();
      } catch {
        /* ignore */
      }
      this._audioSource = null;
    }
    const finish = this._finishSpeak;
    this._finishSpeak = null;
    this._speaking = false;
    this._currentUtterance = null;
    this._resumeSTT();
    finish?.(reason);
  }

  _cacheAudio(key, buffer) {
    if (this._ttsCache.size >= TTS_CACHE_LIMIT) {
      const first = this._ttsCache.keys().next().value;
      if (first) this._ttsCache.delete(first);
    }
    this._ttsCache.set(key, buffer);
  }

  _pickGeminiVoice(opts = {}) {
    const pref = String(this.settings.geminiVoice || "auto");
    if (pref && pref !== "auto") return pref;
    const fromCustomer = String(opts.voice || "");
    if (fromCustomer && fromCustomer !== "auto") return fromCustomer;
    return "Kore";
  }

  speak(text, opts = {}) {
    if (!this.ttsEnabled || !text) return Promise.resolve("skipped");
    const { interrupt = true, onEnd = null } = opts;
    if (interrupt) this.stopSpeaking("interrupt");
    if (this._speaking) return Promise.resolve("busy");

    this._suspendSTT();
    const token = ++this._speakToken;
    this._speaking = true;
    this._speechStartedAt = performance.now();
    this._bargeFired = false;
    this._bargeStart = 0;
    this._startBargeMonitor();

    return new Promise((resolve) => {
      let done = false;
      const finish = (reason) => {
        if (done) return;
        done = true;
        this._finishSpeak = null;
        this._speaking = false;
        this._currentUtterance = null;
        this._audioSource = null;
        this._resumeSTT();
        onEnd?.();
        resolve(reason);
      };
      this._finishSpeak = finish;

      const mode = opts.engine === "browser" || opts.engine === "gemini" ? opts.engine : this.ttsEngineMode;
      (async () => {
        if (token !== this._speakToken) return;
        if (mode === "gemini") {
          try {
            await this._speakGemini(text, opts, token);
            return;
          } catch (err) {
            if (token !== this._speakToken) return;
            this.lastTtsError = String(err?.message || err);
            this._noteGeminiTtsError(this.lastTtsError);
          }
        }
        if (token !== this._speakToken || !this._speaking || this._bargeFired) return;
        await this._speakBrowser(text, opts);
      })()
        .then(() => finish("done"))
        .catch((err) => {
          this.lastTtsError = String(err?.message || err);
          finish("error");
        });
    });
  }

  async _speakGemini(text, opts, token) {
    if (!this.ai?.synthesizeSpeech) throw new Error("Gemini TTS kullanılamıyor.");
    const voice = this._pickGeminiVoice(opts);
    const key = `${voice}|${String(text)}`;
    let buffer = this._ttsCache.get(key);

    if (!buffer) {
      let res;
      try {
        res = await this.ai.synthesizeSpeech(text, { voice });
      } catch (err) {
        const msg = String(err?.message || err);
        if (voice !== "Kore" && /voice|speaker|prebuilt|400|invalid/i.test(msg)) {
          res = await this.ai.synthesizeSpeech(text, { voice: "Kore" });
        } else {
          throw err;
        }
      }
      if (token !== this._speakToken || !this._speaking) return;
      const ctx = this._ensureAudio();
      buffer = await this._decodeAudio(res.data, res.mimeType, ctx);
      if (!buffer) throw new Error("Ses verisi çözülemedi.");
      this._cacheAudio(key, buffer);
    }
    if (token !== this._speakToken || !this._speaking) return;

    const ctx = this._ensureAudio();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(this._ttsGain);
    this._audioSource = src;

    await new Promise((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        src.onended = null;
        resolve();
      };
      src.onended = done;
      try {
        src.start();
      } catch {
        done();
        return;
      }
      const safety = Math.min(45000, Math.round(buffer.duration * 1000) + 1200);
      setTimeout(done, Math.max(1500, safety));
    });

    if (this._audioSource === src) this._audioSource = null;
  }

  async _decodeAudio(base64, mimeType, ctx) {
    if (!base64) return null;
    if (/wav|mpeg|mp3|ogg|webm/i.test(String(mimeType || ""))) {
      const bytes = this._base64ToBytes(base64);
      return await new Promise((resolve, reject) => {
        ctx.decodeAudioData(bytes.buffer.slice(0), resolve, reject);
      });
    }

    const rateMatch = /rate=(\d+)/i.exec(String(mimeType || ""));
    const rate = rateMatch ? clamp(Number(rateMatch[1]), 8000, 48000) : 24000;
    const bytes = this._base64ToBytes(base64);
    const frames = Math.floor(bytes.byteLength / 2);
    const buffer = ctx.createBuffer(1, frames, rate);
    const channel = buffer.getChannelData(0);
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    for (let i = 0; i < frames; i++) {
      channel[i] = view.getInt16(i * 2, true) / 32768;
    }
    return buffer;
  }

  _base64ToBytes(base64) {
    const bin = atob(String(base64));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  _speakBrowser(text, opts = {}) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return Promise.resolve();
    const { pitch = 1, rate = 1, volume = 1 } = opts;

    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      if (this._selectedVoice) u.voice = this._selectedVoice;
      u.lang = this._selectedVoice?.lang || "tr-TR";
      u.pitch = clamp(pitch, 0.4, 1.8);
      u.rate = clamp(rate, 0.6, 1.6);
      u.volume = clamp(volume, 0, 1);
      this._currentUtterance = u;

      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this._currentUtterance = null;
        resolve();
      };
      u.onend = finish;
      u.onerror = finish;
      const safety = Math.max(2500, text.length * 95);
      setTimeout(finish, safety);

      try {
        window.speechSynthesis.speak(u);
      } catch {
        finish();
      }
    });
  }

  _noteGeminiTtsError(message) {
    this._geminiTtsRetryAt = Date.now() + 2 * 60 * 1000;
    if (Date.now() - this._geminiTtsWarnedAt > 60000) {
      this._geminiTtsWarnedAt = Date.now();
      this.onStatus("tts-fallback", `Doğal ses kullanılamadı, tarayıcı sesine geçildi: ${message}`);
    }
  }

  sayCustomer(customer, text, emphasis = false) {
    return this.speak(text, {
      pitch: customer?.voice?.pitch ?? 1,
      rate: customer?.voice?.rate ?? 1,
      voice: customer?.voice?.geminiVoice,
      interrupt: true,
      volume: emphasis ? 1 : 0.95,
    });
  }

  /* ---------------- Mikrofon / barge-in ---------------- */

  async _ensureMonitor() {
    if (this._monitor || this._monitorBroken) return this._monitor;
    if (this._monitorPromise) return this._monitorPromise;

    this._monitorPromise = (async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("Mikrofon erişimi yok.");
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (!this._sttWanted) {
          stream.getTracks().forEach((t) => t.stop());
          return null;
        }
        const ctx = this._ensureAudio();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.55;
        src.connect(analyser);
        this._monitor = {
          stream,
          src,
          analyser,
          buf: new Float32Array(analyser.fftSize),
        };
        this._startMonitorLoop();
        return this._monitor;
      } catch {
        this._monitorBroken = true;
        return null;
      } finally {
        this._monitorPromise = null;
      }
    })();

    return this._monitorPromise;
  }

  _startBargeMonitor() {
    if (!this._sttWanted || this.settings.bargeIn === false) return;
    this._ensureMonitor();
  }

  _startMonitorLoop() {
    if (this._monitorTimer) return;
    this._monitorTimer = setInterval(() => this._readMonitor(), this._monitorInterval);
  }

  _readMonitor() {
    const m = this._monitor;
    if (!m) return;
    let sum = 0;
    try {
      m.analyser.getFloatTimeDomainData(m.buf);
      for (let i = 0; i < m.buf.length; i++) sum += m.buf[i] * m.buf[i];
    } catch {
      return;
    }
    const rms = Math.sqrt(sum / m.buf.length);
    this._micLevel = clamp(rms * 5.5, 0, 1);

    if (rms < this._noiseFloor) this._noiseFloor = this._noiseFloor * 0.97 + rms * 0.03;
    else this._noiseFloor = this._noiseFloor * 0.999 + rms * 0.001;

    this.onLevel?.(this._micLevel, this._sttActive || this._speaking);

    if (!this._speaking || this.settings.bargeIn === false || !this._sttWanted) {
      this._bargeStart = 0;
      return;
    }
    const now = performance.now();
    if (now - this._speechStartedAt < 480) return;
    const threshold = Math.max(0.05, this._noiseFloor * 3.2);
    if (rms > threshold) {
      if (!this._bargeStart) this._bargeStart = now;
      if (now - this._bargeStart > 145) {
        this._bargeStart = 0;
        this._bargeFired = true;
        this.onBargeIn?.();
        this.stopSpeaking("bargein");
      }
    } else {
      this._bargeStart = 0;
    }
  }

  _stopMonitor() {
    if (this._monitorTimer) {
      clearInterval(this._monitorTimer);
      this._monitorTimer = null;
    }
    const m = this._monitor;
    this._monitor = null;
    this._micLevel = 0;
    this.onLevel?.(0, false);
    if (!m) return;
    try {
      m.src.disconnect();
    } catch {
      /* ignore */
    }
    try {
      m.stream.getTracks().forEach((t) => t.stop());
    } catch {
      /* ignore */
    }
  }

  /* ---------------- STT ---------------- */

  static sttSupported() {
    return typeof window !== "undefined" && ("SpeechRecognition" in window || "webkitSpeechRecognition" in window);
  }

  _suspendSTT() {
    if (!this._sttWanted || !this.recognition) return;
    this._suspended = true;
    try {
      this.recognition.abort();
    } catch {
      /* ignore */
    }
  }

  _resumeSTT() {
    if (!this._suspended) return;
    this._suspended = false;
    if (!this._sttWanted) return;
    clearTimeout(this._sttRestartTimer);
    this._sttRestartTimer = setTimeout(() => {
      if (this._sttWanted && !this._suspended) this._restartSTT();
    }, 90);
  }

  startSTT() {
    if (!VoiceSystem.sttSupported()) {
      this.onStatus("stt-unsupported", "Bu tarayıcı mikrofonla konuşma tanımayı desteklemiyor (Chrome/Edge dene).");
      return false;
    }
    if (this._sttWanted) return true;

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.recognition = new SR();
    this.recognition.lang = "tr-TR";
    this.recognition.continuous = true;
    this.recognition.interimResults = true;
    this.recognition.maxAlternatives = 1;

    this.recognition.onstart = () => {
      this._sttActive = true;
      this.onStatus("stt-on", "Dinliyorum...");
    };
    this.recognition.onend = () => {
      this._sttActive = false;
      if (this._sttWanted && !this._suspended && !this._manualStop) {
        clearTimeout(this._sttRestartTimer);
        this._sttRestartTimer = setTimeout(() => {
          if (this._sttWanted && !this._suspended) this._restartSTT();
        }, 420);
      } else if (!this._sttWanted) {
        this.onStatus("stt-off", "Mikrofon kapalı");
      }
    };
    this.recognition.onerror = (ev) => {
      if (ev.error === "no-speech" || ev.error === "aborted") return;
      if (ev.error === "network") {
        this.onStatus("stt-error", "Konuşma tanıma için internet gerekli.");
        return;
      }
      const msgs = {
        "not-allowed": "Mikrofon izni verilmedi.",
        "service-not-allowed": "Mikrofon izni verilmedi.",
        "audio-capture": "Mikrofon bulunamadı.",
      };
      this.onStatus("stt-error", msgs[ev.error] || `Mikrofon hatası: ${ev.error}`);
    };
    this.recognition.onresult = (ev) => {
      let interim = "";
      let final = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        const txt = r[0]?.transcript || "";
        if (r.isFinal) final += txt;
        else interim += txt;
      }
      if (interim) this.onInterim(interim.trim());
      if (final.trim()) {
        if (this._speaking) this.stopSpeaking("voice");
        const text = final.trim();
        const cmd = this.parseCommand(text);
        this.onCommand(cmd, text);
      }
    };

    this._sttWanted = true;
    this._manualStop = false;
    this._suspended = false;
    this._monitorBroken = false;
    try {
      this.recognition.start();
    } catch {
      this._sttWanted = false;
      return false;
    }
    this._ensureMonitor();
    return true;
  }

  _restartSTT() {
    if (!this._sttWanted || this._suspended) return;
    try {
      this.recognition?.start();
    } catch {
      /* zaten çalışıyor olabilir */
    }
  }

  stopSTT() {
    this._sttWanted = false;
    this._manualStop = true;
    this._suspended = false;
    clearTimeout(this._sttRestartTimer);
    try {
      this.recognition?.stop();
    } catch {
      /* ignore */
    }
    this._sttActive = false;
    this._stopMonitor();
    this.onStatus("stt-off", "Mikrofon kapalı");
  }

  toggleSTT() {
    if (this._sttWanted) {
      this.stopSTT();
      return false;
    }
    return this.startSTT();
  }

  parseCommand(text) {
    const normalized = text.toLocaleLowerCase("tr");
    for (const c of STT_COMMANDS) {
      if (c.re.test(normalized)) return c.cmd;
    }
    return null;
  }

  /* ---------------- AI köprüsü ---------------- */

  async chat(payload) {
    if (!this.ai) return null;
    return this.ai.chat(payload);
  }

  aiModeLabel() {
    return this.ai?.modeLabel || "Bilinmiyor";
  }

  async health() {
    if (!this.ai) return { aiReady: false, online: false, mode: "local", ttsEngine: this.ttsEngineMode };
    return {
      aiReady: true,
      online: this.ai.online,
      mode: this.ai.mode,
      model: this.ai.activeModel || this.ai.model,
      lastError: this.ai.lastError,
      ttsEngine: this.ttsEngineMode,
      ttsModel: this.ai.activeTtsModel,
      lastTtsError: this.lastTtsError || this.ai.lastTtsError,
    };
  }

  log(who, text) {
    this.onLog?.(who, text);
  }
}
