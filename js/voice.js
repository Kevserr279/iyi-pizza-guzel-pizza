// Sesli müşteri: Web Speech TTS + STT ve opsiyonel LLM adaptörü (Ollama / OpenAI uyumlu).
import {
  BAKE,
  ORDER_LINES,
  PERSONALITIES,
  REACTIONS,
  STT_COMMANDS,
  TOPPING_MAP,
  WARNINGS,
} from "./config.js";
import { choice, clamp } from "./utils.js";

export class VoiceSystem {
  constructor({ settings, onLog, onStatus, onCommand, onInterim }) {
    this.settings = settings;
    this.onLog = onLog || (() => {});
    this.onStatus = onStatus || (() => {});
    this.onCommand = onCommand || (() => {});
    this.onInterim = onInterim || (() => {});

    this.voices = [];
    this._selectedVoice = null;
    this._speaking = false;
    this._currentUtterance = null;

    this.recognition = null;
    this._sttEnabled = false;
    this._sttRestartTimer = null;
    this._manualStop = false;

    this._loadVoices();
  }

  get ttsEnabled() {
    return this.settings.tts !== false;
  }

  get speaking() {
    return this._speaking;
  }

  get sttEnabled() {
    return this._sttEnabled;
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
      const preferred = tr.find((v) => /google|microsoft|seda|yelda|tolga|natural/i.test(v.name + v.voiceURI));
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

  startSTT() {
    if (!VoiceSystem.sttSupported()) {
      this.onStatus("stt-unsupported", "Bu tarayıcı mikrofonla konuşma tanımayı desteklemiyor (Chrome/Edge dene).");
      return false;
    }
    if (this._sttEnabled) return true;

    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    this.recognition = new SR();
    this.recognition.lang = "tr-TR";
    this.recognition.continuous = true;
    this.recognition.interimResults = true;
    this.recognition.maxAlternatives = 1;

    this.recognition.onstart = () => {
      this._sttEnabled = true;
      this.onStatus("stt-on", "Dinliyorum...");
    };
    this.recognition.onend = () => {
      this._sttEnabled = false;
      if (!this._manualStop) {
        // Chrome bazen kendiliğinden durur; kullanıcı kapatmadıysa yeniden başlat.
        clearTimeout(this._sttRestartTimer);
        this._sttRestartTimer = setTimeout(() => {
          if (!this._manualStop) this._restartSTT();
        }, 450);
      } else {
        this.onStatus("stt-off", "Mikrofon kapalı");
      }
    };
    this.recognition.onerror = (ev) => {
      if (ev.error === "no-speech" || ev.error === "aborted") return;
      const msgs = {
        "not-allowed": "Mikrofon izni verilmedi.",
        "service-not-allowed": "Mikrofon izni verilmedi.",
        "audio-capture": "Mikrofon bulunamadı.",
        network: "Konuşma tanıma için internet gerekli.",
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
        const text = final.trim();
        const cmd = this.parseCommand(text);
        this.onCommand(cmd, text);
      }
    };

    this._manualStop = false;
    try {
      this.recognition.start();
      return true;
    } catch {
      return false;
    }
  }

  _restartSTT() {
    if (this._manualStop) return;
    try {
      this.recognition?.start();
    } catch {
      /* zaten çalışıyor olabilir */
    }
  }

  stopSTT() {
    this._manualStop = true;
    clearTimeout(this._sttRestartTimer);
    try {
      this.recognition?.stop();
    } catch {
      /* ignore */
    }
    this._sttEnabled = false;
    this.onStatus("stt-off", "Mikrofon kapalı");
  }

  toggleSTT() {
    if (this._sttEnabled || (!this._manualStop && this.recognition)) {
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

  /* ---------------- Diyalog üretimi ---------------- */

  makeOrderLine(customer) {
    const o = customer.order;
    const name = customer.name;
    let line = choice(ORDER_LINES.intro).replace("{name}", name) + " ";

    if (o.sauce) line += choice(ORDER_LINES.sauce) + " ";
    else line += choice(ORDER_LINES.sauceOff) + " ";

    if (o.cheese) line += choice(ORDER_LINES.cheese) + " ";
    else line += choice(ORDER_LINES.cheeseOff) + " ";

    if (o.toppings.length) {
      const names = o.toppings.map((t) => TOPPING_MAP[t]?.name || t);
      line += names.join(ORDER_LINES.toppingJoin) + " " + ORDER_LINES.toppingEnd + " ";
    }

    line += ORDER_LINES.bake[o.bake] + " ";
    line += choice(ORDER_LINES.slices).replace("{n}", o.slices);
    return line.replace(/\s+/g, " ").trim();
  }

  makeReaction(stars, customer, context = {}) {
    const pool = REACTIONS[clamp(stars, 1, 5)] || REACTIONS[3];
    let line = choice(pool);

    if (context.smileBonus > 0 && stars >= 3) {
      line += " " + choice(WARNINGS.smile);
    } else if (context.smileBonus < 0 || stars <= 2) {
      if (Math.random() < 0.5) line += " " + choice(WARNINGS.frown);
    }

    if (context.burnt && stars <= 3) line += " Biraz yanık kokusu var ama...";
    if (context.missing?.length && stars <= 3) {
      const missing = context.missing.map((t) => TOPPING_MAP[t]?.name || t).join(", ");
      line += ` ${missing} eksikti sanki.`;
    }
    return line;
  }

  makeAmbient(customer, mood) {
    const p = PERSONALITIES.find((x) => x.id === customer.personalityId) || PERSONALITIES[0];
    const pool = p.moodLines[mood] || p.moodLines.neutral;
    return choice(pool);
  }

  makeWarning(customer, kind) {
    return choice(WARNINGS[kind] || WARNINGS.patience);
  }

  /* ---------------- opsiyonel LLM ---------------- */

  get aiEnabled() {
    return Boolean(this.settings.ai?.enabled && this.settings.ai?.provider !== "off");
  }

  buildPrompt(ctx) {
    const o = ctx.customer?.order;
    const orderText = o
      ? `${o.sauce ? "domates soslu" : "sossuz"}, ${o.cheese ? "peynirli" : "peynirsiz"}, ` +
        `${o.toppings.map((t) => TOPPING_MAP[t]?.name || t).join(", ") || "malzemesiz"}, ` +
        `${BAKE[o.bake]?.label || o.bake} pişmiş, ${o.slices} dilim`
      : "bilinmiyor";
    return [
      "Sen bir pizzacıda müşterisin. Aşağıdaki duruma göre TEK cümlelik, doğal, Türkçe bir tepki ver.",
      "Kısa konuş (en fazla 18 kelime). Emoji ve tırnak kullanma. Rolünü asla bozma.",
      `Müşteri adı: ${ctx.customer?.name || "Müşteri"}`,
      `Kişilik: ${ctx.customer?.personalityLabel || "normal"}`,
      `Sipariş: ${orderText}`,
      `Verilen puan: ${ctx.stars}/5`,
      `Oyuncunun gülümsemesi: ${Math.round((ctx.smile || 0) * 100)}/100`,
      `Yanık: ${ctx.burnt ? "evet" : "hayır"}`,
      `Eksik malzemeler: ${(ctx.missing || []).join(", ") || "yok"}`,
      `Fazla malzemeler: ${(ctx.extra || []).join(", ") || "yok"}`,
      `Gün: ${ctx.day || 1}`,
      "Tepkin:",
    ].join("\n");
  }

  async aiComplete(prompt) {
    const ai = this.settings.ai || {};
    if (!this.aiEnabled) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);

    try {
      if (ai.provider === "ollama") {
        const base = (ai.endpoint || "http://localhost:11434").replace(/\/+$/, "");
        const res = await fetch(`${base}/api/generate`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model: ai.model || "llama3.1",
            prompt,
            stream: false,
            options: { temperature: 0.9, num_predict: 80 },
          }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`Ollama ${res.status}`);
        const data = await res.json();
        return (data.response || "").trim() || null;
      }

      if (ai.provider === "openai") {
        const endpoint = ai.endpoint || "https://api.openai.com/v1/chat/completions";
        const headers = { "Content-Type": "application/json" };
        if (ai.apiKey) headers.Authorization = `Bearer ${ai.apiKey}`;
        const res = await fetch(endpoint, {
          method: "POST",
          headers,
          body: JSON.stringify({
            model: ai.model || "gpt-4o-mini",
            messages: [
              { role: "system", content: "Kısa, doğal Türkçe müşteri replikleri üretirsin." },
              { role: "user", content: prompt },
            ],
            temperature: 0.9,
            max_tokens: 80,
          }),
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`API ${res.status}`);
        const data = await res.json();
        return (data.choices?.[0]?.message?.content || "").trim() || null;
      }
    } catch (err) {
      this.onStatus("ai-error", `AI yanıtı alınamadı: ${err.message}`);
      return null;
    } finally {
      clearTimeout(timer);
    }
    return null;
  }

  async generateReaction(ctx) {
    const fallback = this.makeReaction(ctx.stars, ctx.customer, ctx);
    if (!this.aiEnabled) return fallback;
    const raw = await this.aiComplete(this.buildPrompt(ctx));
    if (!raw) return fallback;
    const clean = raw
      .replace(/^["'“”]+|["'“”]+$/g, "")
      .replace(/\s+/g, " ")
      .split("\n")[0]
      .slice(0, 220)
      .trim();
    return clean || fallback;
  }

  async testAI() {
    if (!this.aiEnabled) return { ok: false, message: "AI kapalı." };
    const out = await this.aiComplete("Tek kelimeyle cevap ver: merhaba");
    return out ? { ok: true, message: out.slice(0, 80) } : { ok: false, message: "Yanıt yok." };
  }

  log(who, text) {
    this.onLog?.(who, text);
  }
}
