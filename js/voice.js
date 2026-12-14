// Sesli müşteri: doğal TTS + kesintisiz STT ve istemci taraflı AI köprüsü.
// Müşteri konuşurken mikrofon askıya alınır; böylece TTS kendi sesini duymaz.
import { STT_COMMANDS } from "./config.js";
import { clamp } from "./utils.js";

export class VoiceSystem {
  constructor({ settings, ai, onLog, onStatus, onCommand, onInterim }) {
    this.settings = settings;
    this.ai = ai || null;
    this.onLog = onLog || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onCommand = onCommand || (() => {});
    this.onInterim = onInterim || (() => {});

    this.voices = [];
    this._selectedVoice = null;
    this._speaking = false;
    this._currentUtterance = null;

    this.recognition = null;
    this._sttWanted = false; // Kullanıcı dinlemek istiyor mu?
    this._sttActive = false; // Mikrofon gerçekten açık mı?
    this._manualStop = true;
    this._sttRestartTimer = null;
    this._suspended = false; // TTS nedeniyle geçici olarak durdu mu?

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

  setAI(ai) {
    this.ai = ai;
  }

  /* ---------------- TTS ---------------- */

  _loadVoices() {
    if (!("speechSynthesis" in window)) {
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

  stopSpeaking() {
    if (!("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    this._speaking = false;
    this._currentUtterance = null;
  }

  speak(text, opts = {}) {
    if (!this.ttsEnabled || !text) return Promise.resolve();
    if (!("speechSynthesis" in window)) return Promise.resolve();

    const { pitch = 1, rate = 1, volume = 1, interrupt = true, onEnd = null } = opts;
    if (interrupt) this.stopSpeaking();

    // Müşteri konuşurken mikrofonu kapat ki TTS kendi sesini duymasın.
    this._suspendSTT();

    return new Promise((resolve) => {
      const u = new SpeechSynthesisUtterance(text);
      if (this._selectedVoice) u.voice = this._selectedVoice;
      u.lang = this._selectedVoice?.lang || "tr-TR";
      u.pitch = clamp(pitch, 0.4, 1.8);
      u.rate = clamp(rate, 0.6, 1.6);
      u.volume = clamp(volume, 0, 1);

      this._currentUtterance = u;
      this._speaking = true;
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        this._speaking = false;
        this._currentUtterance = null;
        this._resumeSTT();
        onEnd?.();
        resolve();
      };
      u.onend = finish;
      u.onerror = finish;
      // Bazı tarayıcılar onend'i tetiklemez; güvenlik zaman aşımı.
      const safety = Math.max(2500, text.length * 95);
      setTimeout(finish, safety);

      try {
        window.speechSynthesis.speak(u);
      } catch {
        finish();
      }
    });
  }

  sayCustomer(customer, text, emphasis = false) {
    return this.speak(text, {
      pitch: customer?.voice?.pitch ?? 1,
      rate: customer?.voice?.rate ?? 1,
      interrupt: true,
      volume: emphasis ? 1 : 0.95,
    });
  }

  /* ---------------- STT ---------------- */

  static sttSupported() {
    return "SpeechRecognition" in window || "webkitSpeechRecognition" in window;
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
    }, 200);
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
        // Chrome bazen kendiliğinden durur; kullanıcı kapatmadıysa yeniden başlat.
        clearTimeout(this._sttRestartTimer);
        this._sttRestartTimer = setTimeout(() => {
          if (this._sttWanted && !this._suspended) this._restartSTT();
        }, 450);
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
        // Söz kesme: oyuncu konuşmaya başladıysa müşteriyi sustur.
        if (this._speaking) this.stopSpeaking();
        const text = final.trim();
        const cmd = this.parseCommand(text);
        this.onCommand(cmd, text);
      }
    };

    this._sttWanted = true;
    this._manualStop = false;
    this._suspended = false;
    try {
      this.recognition.start();
      return true;
    } catch {
      return false;
    }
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
    if (!this.ai) return { aiReady: false, online: false, mode: "local" };
    return {
      aiReady: true,
      online: this.ai.online,
      mode: this.ai.mode,
      model: this.ai.model,
      lastError: this.ai.lastError,
    };
  }

  log(who, text) {
    this.onLog?.(who, text);
  }
}
