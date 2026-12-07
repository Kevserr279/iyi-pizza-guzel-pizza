// Oyun döngüsü, ekonomi, gün sistemi, puanlama ve tüm UI bağlantıları.
import {
  BAKE,
  CUSTOMER_AVATARS,
  CUSTOMER_NAMES,
  FOOD_TOPPINGS,
  GAME,
  MOOD_INFO,
  PERSONALITIES,
  TOPPINGS,
  TOPPING_MAP,
  UPGRADES,
} from "./config.js";
import {
  choice,
  clamp,
  formatMoney,
  loadJSON,
  pickWeighted,
  pulse,
  rand,
  randInt,
  removeKey,
  sample,
  saveJSON,
} from "./utils.js";
import { Pizza } from "./pizza.js";
import { VoiceSystem } from "./voice.js";
import { VisionManager } from "./vision.js";

const DEFAULT_SETTINGS = {
  tts: true,
  sfx: true,
  voiceURI: "",
  ai: { provider: "off", enabled: false, endpoint: "", model: "", apiKey: "" },
};

const STAGE_LABELS = {
  build: "HAMUR AÇMA",
  bake: "FIRIN",
  cut: "DİLİMLEME",
  done: "SERVİS",
};

const GESTURE_LABELS = {
  none: "—",
  point: "İşaret",
  pinch: "Pinch",
  open: "Açık El",
  fist: "Yumruk",
  thumbsUp: "Başparmak 👍",
  wave: "El Sallama 👋",
};

const $ = (id) => document.getElementById(id);
const esc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export class Game {
  constructor({ sfx }) {
    this.sfx = sfx;

    const savedSettings = loadJSON(GAME.settingsKey, {}) || {};
    this.settings = {
      ...DEFAULT_SETTINGS,
      ...savedSettings,
      ai: { ...DEFAULT_SETTINGS.ai, ...(savedSettings.ai || {}) },
    };

    const save = loadJSON(GAME.saveKey, null);
    this._hasSave = Boolean(save);
    this.money = save?.money ?? GAME.startMoney;
    this.day = save?.day ?? 1;
    this.reputation = save?.reputation ?? GAME.startReputation;
    this.upgrades = { oven: 0, charm: 0, patience: 0, marketing: 0, prep: 0, ...(save?.upgrades || {}) };

    this.phase = "menu"; // menu | play | result | dayend
    this.customer = null;
    this.customerToken = 0;
    this.servedCount = 0;
    this.customersPerDay = GAME.customersPerDay;
    this.dayStats = { earned: 0, starsSum: 0 };

    this.smileMeter = 0;
    this.face = { present: false, smile: 0, frown: 0, mouthOpen: 0 };
    this.hand = { present: false, x: 0.5, y: 0.5, pinch: false, gesture: "none" };

    this._prevPinch = false;
    this._prevGesture = "none";
    this._gestureCooldown = 0;
    this._warned = false;
    this._smileThanked = false;
    this._frownCooldown = 0;
    this._ambientTimer = 20;
    this._lastTs = 0;
    this._isGameOver = false;

    this._cacheDom();
    this._initPizza();
    this._buildTray();
    this._initVoice();
    this._initVision();
    this._bindUI();

    this.sfx.setMuted(this.settings.sfx === false);
    this._updateHUD();
    this._updateCamUI();
    this._updateMicUI();
    this._startLoop();

    if (this._hasSave) $("btn-start").textContent = "Devam Et";
  }

  /* ===================== KURULUM ===================== */

  _cacheDom() {
    this.dom = {
      screenStart: $("screen-start"),
      screenGame: $("screen-game"),
      modalRoot: $("modal-root"),
      toastLayer: $("toast-layer"),
      hudDay: $("hud-day"),
      hudMoney: $("hud-money"),
      hudRep: $("hud-rep"),
      hudSmile: $("hud-smile-fill"),
      hudShift: $("hud-shift"),
      queue: $("queue-count"),
      avatar: $("customer-avatar"),
      name: $("customer-name"),
      mood: $("customer-mood"),
      speech: $("speech-text"),
      patienceFill: $("patience-fill"),
      patienceText: $("patience-text"),
      orderList: $("order-list"),
      orderBake: $("order-bake"),
      orderSlices: $("order-slices"),
      stageBadge: $("stage-badge"),
      actionPrimary: $("action-primary"),
      autoCut: $("action-auto-cut"),
      undo: $("btn-undo"),
      reset: $("btn-reset"),
      bakeOverlay: $("bake-overlay"),
      bakeZone: $("bake-zone"),
      bakeNeedle: $("bake-needle"),
      bakeLabel: $("bake-label"),
      ovenGlow: $("oven-glow"),
      cutHint: $("cut-hint"),
      stageFlash: $("stage-flash"),
      tray: $("topping-tray"),
      camFrame: $("cam-frame"),
      camOff: $("cam-off"),
      camBadge: $("cam-badge"),
      handStatus: $("hand-status"),
      gestureStatus: $("gesture-status"),
      smileFill: $("smile-fill"),
      sttStatus: $("stt-status"),
      voiceLog: $("voice-log"),
      btnCam: $("btn-cam-toggle"),
      btnCamHud: $("btn-hud-camera"),
      btnMic: $("btn-mic-toggle"),
      btnMicHud: $("btn-hud-mic"),
      btnTts: $("btn-tts-toggle"),
    };
  }

  _initPizza() {
    this.pizza = new Pizza($("pizza-canvas"), this.sfx, {
      onChange: () => {
        this._updateStageUI();
        this._renderOrderList();
      },
      onStage: () => this._updateStageUI(),
      onDoughReady: () => {
        this.pizza.autoPrep(this.upgrades.prep || 0);
        this._updateStageUI();
        this._toast("Hamur hazır! Şimdi malzemeleri ekle.", "info");
      },
      onBakeMax: () => this._autoTakeOut(),
    });
    this.pizza.render(0);
  }

  _initVoice() {
    this.voice = new VoiceSystem({
      settings: this.settings,
      onLog: (who, text) => this._voiceLog(who, text),
      onStatus: (state, detail) => {
        if (state === "stt-on") {
          this.dom.sttStatus.textContent = "🎙️ Dinliyorum...";
          this.dom.sttStatus.classList.add("is-listening");
          this._updateMicUI();
        } else if (state === "stt-off") {
          this.dom.sttStatus.textContent = "Mikrofon kapalı";
          this.dom.sttStatus.classList.remove("is-listening");
          this._updateMicUI();
        } else if (state === "stt-error" || state === "stt-unsupported" || state === "tts-unsupported") {
          this.dom.sttStatus.textContent = detail;
          this.dom.sttStatus.classList.remove("is-listening");
          this._toast(detail, "error");
          this._updateMicUI();
        } else if (state === "ai-error") {
          this._toast(detail, "error");
        }
      },
      onCommand: (cmd, text) => this._handleVoiceCommand(cmd, text),
      onInterim: (text) => {
        this.dom.sttStatus.textContent = `🎙️ “${text}”`;
      },
    });
  }

  _initVision() {
    this.vision = new VisionManager({
      video: $("cam-video"),
      overlay: $("cam-overlay"),
      onHand: (hand) => this._onHand(hand),
      onFace: (face) => this._onFace(face),
      onStatus: (state, detail) => this._onVisionStatus(state, detail),
    });
  }

  _bindUI() {
    $("btn-start").addEventListener("click", () => this.startGame());
    $("btn-howto").addEventListener("click", () => this._showHowTo());
    $("btn-start-camera").addEventListener("click", () => this.toggleCamera());
    $("btn-start-mic").addEventListener("click", () => this.toggleMic());
    $("btn-start-settings").addEventListener("click", () => this._openSettings());
    $("btn-hud-settings").addEventListener("click", () => this._openSettings());
    $("btn-ai-settings").addEventListener("click", () => this._openSettings());

    this.dom.btnCam.addEventListener("click", () => this.toggleCamera());
    this.dom.btnCamHud.addEventListener("click", () => this.toggleCamera());
    this.dom.btnMic.addEventListener("click", () => this.toggleMic());
    this.dom.btnMicHud.addEventListener("click", () => this.toggleMic());
    this.dom.btnTts.addEventListener("click", () => this.toggleTTS());

    this.dom.actionPrimary.addEventListener("click", () => this.triggerPrimaryAction());
    this.dom.autoCut.addEventListener("click", () => this.autoCut());
    this.dom.undo.addEventListener("click", () => {
      if (this.pizza.undo()) {
        this.sfx.click();
        this._renderOrderList();
        this._updateStageUI();
      }
    });
    this.dom.reset.addEventListener("click", () => this.resetPizza());

    this.dom.modalRoot.addEventListener("click", (e) => this._onModalClick(e));

    window.addEventListener("keydown", (e) => this._onKeyDown(e));
    window.addEventListener("resize", () => this._updateStageUI());

    this._updateTtsButton();
  }

  /* ===================== BAŞLAT ===================== */

  startGame() {
    this.sfx.init();
    this.sfx.click();
    this.voice.refreshVoice();
    this.dom.screenStart.classList.remove("screen--active");
    this.dom.screenGame.classList.add("screen--active");
    this.phase = "play";
    this.servedCount = 0;
    this.dayStats = { earned: 0, starsSum: 0 };
    this.beginDay(this.day);
    this._toast("Vardiya başladı! Müşteriyi dinle.", "info");
  }

  beginDay(day) {
    this.day = day;
    this.servedCount = 0;
    this.dayStats = { earned: 0, starsSum: 0 };
    this.phase = "play";
    this._updateHUD();
    this._save();
    this.spawnCustomer();
  }

  /* ===================== MÜŞTERİ ===================== */

  spawnCustomer() {
    if (this.servedCount >= this.customersPerDay) {
      this.endDay();
      return;
    }
    const customer = this._createCustomer();
    this.customer = customer;
    this.customerToken++;
    this.phase = "play";
    this._warned = false;
    this._smileThanked = false;
    this._ambientTimer = rand(13, 20);

    this.pizza.reset();
    this._orderSig = null;
    this._updateCustomerUI();
    this._renderOrderList(true);
    this._updateStageUI();
    this._updateHUD();
    this._updateQueue();

    const token = this.customerToken;
    setTimeout(() => {
      if (this.customerToken !== token) return;
      this._speakOrder();
    }, 500);
  }

  _createCustomer() {
    const personality = choice(PERSONALITIES);
    const toppings = sample(FOOD_TOPPINGS.map((t) => t.id), pickWeighted([
      { v: 1, w: 40 },
      { v: 2, w: 36 },
      { v: 3, w: 24 },
    ]));
    const order = {
      sauce: Math.random() < 0.9,
      cheese: Math.random() < 0.86,
      toppings,
      bake: pickWeighted([
        { v: "normal", w: 52 },
        { v: "light", w: 21 },
        { v: "well", w: 27 },
      ]),
      slices: choice([6, 8, 8]),
    };

    const pit = {
      kid: { pitch: 1.35, rate: 1.1 },
      hangry: { pitch: 0.88, rate: 1.08 },
      foodie: { pitch: 1.02, rate: 0.98 },
      polite: { pitch: 1.06, rate: 0.96 },
      chill: { pitch: 0.95, rate: 0.92 },
    }[personality.id] || { pitch: 1, rate: 1 };

    const patienceSeconds =
      GAME.patienceSeconds * personality.patience * (1 + (this.upgrades.patience || 0) * 0.2);

    return {
      name: choice(CUSTOMER_NAMES),
      avatar: choice(CUSTOMER_AVATARS),
      personalityId: personality.id,
      personalityLabel: personality.label,
      tipFactor: personality.tip,
      order,
      requiredCuts: order.slices / 2,
      patience: 100,
      patienceSeconds,
      mood: "happy",
      orderText: "",
      voice: {
        pitch: clamp(pit.pitch + rand(-0.05, 0.05), 0.5, 1.6),
        rate: clamp(pit.rate + rand(-0.04, 0.04), 0.7, 1.3),
      },
    };
  }

  _speakOrder() {
    if (!this.customer) return;
    const line = this.voice.makeOrderLine(this.customer);
    this.customer.orderText = line;
    this._setSpeech(line);
    this.voice.sayCustomer(this.customer, line, true);
    this._voiceLog("ai", line);
  }

  _updateCustomerUI() {
    const c = this.customer;
    if (!c) return;
    this.dom.avatar.textContent = c.avatar;
    this.dom.name.textContent = c.name;
    this._updateMoodUI();
    this.dom.orderBake.textContent = `Pişme: ${BAKE[c.order.bake].label}`;
    this.dom.orderSlices.textContent = `${c.order.slices} dilim`;
  }

  _updateMoodUI() {
    const c = this.customer;
    if (!c) return;
    const info = MOOD_INFO[c.mood] || MOOD_INFO.neutral;
    this.dom.mood.textContent = `${info.emoji} ${info.label}`;
    this.dom.mood.style.color = info.color;
    this.dom.avatar.classList.remove("mood--happy", "mood--neutral", "mood--impatient", "mood--angry");
    this.dom.avatar.classList.add(`mood--${c.mood}`);
  }

  _renderOrderList(force = false) {
    if (!this.customer) {
      this.dom.orderList.innerHTML = "";
      this._orderSig = null;
      return;
    }
    const o = this.customer.order;
    const sig = [
      this.pizza.model.sauce.length > 0 ? 1 : 0,
      this.pizza.model.cheese.length > 0 ? 1 : 0,
      ...o.toppings.map((t) => this.pizza.countTopping(t) > 0 ? 1 : 0),
    ].join("");
    if (!force && sig === this._orderSig) return;
    this._orderSig = sig;
    const rows = [];

    const sauceOk = o.sauce ? this.pizza.model.sauce.length > 0 : this.pizza.model.sauce.length === 0;
    rows.push(this._orderRow("sauce", o.sauce ? "Domates Sosu" : "Sossuz", sauceOk));

    const cheeseOk = o.cheese ? this.pizza.model.cheese.length > 0 : this.pizza.model.cheese.length === 0;
    rows.push(this._orderRow("cheese", o.cheese ? "Mozzarella" : "Peynirsiz", cheeseOk));

    for (const t of o.toppings) {
      const ok = this.pizza.countTopping(t) > 0;
      rows.push(this._orderRow(t, TOPPING_MAP[t]?.name || t, ok));
    }
    this.dom.orderList.innerHTML = rows.join("");
  }

  _orderRow(id, label, ok) {
    const icon = TOPPING_MAP[id]?.icon || "•";
    return `<li class="order-item ${ok ? "is-ok" : ""}">
      <span class="order-ico">${icon}</span>
      <span class="order-name">${esc(label)}</span>
      <span class="order-check">${ok ? "✓" : "○"}</span>
    </li>`;
  }

  _setSpeech(text) {
    this.dom.speech.textContent = text;
    pulse(this.dom.speech, "speech-pop");
  }

  _updateQueue() {
    const n = Math.min(this.servedCount + 1, this.customersPerDay);
    this.dom.queue.textContent = `${n}/${this.customersPerDay}`;
    this.dom.hudShift.textContent = `Vardiya ${this.day}`;
  }

  /* ===================== OYUN DÖNGÜSÜ ===================== */

  _startLoop() {
    const tick = (ts) => {
      const dt = this._lastTs ? Math.min(0.05, (ts - this._lastTs) / 1000) : 0.016;
      this._lastTs = ts;
      this.update(dt);
      this.pizza.render(ts);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  update(dt) {
    this.pizza.update(dt);

    // Gülümseme enerjisi
    const mouth = this.vision.running && this.face.present ? this.face.smile : 0;
    if (mouth > 0.3) {
      this.smileMeter = clamp(this.smileMeter + mouth * 24 * dt, 0, 100);
    } else {
      this.smileMeter = clamp(this.smileMeter - 7 * dt, 0, 100);
    }
    this.dom.hudSmile.style.width = `${this.smileMeter}%`;
    this.dom.smileFill.style.width = `${Math.round((this.face.present ? this.face.smile : 0) * 100)}%`;

    if (this.phase !== "play" || !this.customer) return;

    const c = this.customer;
    const stage = this.pizza.stage;

    if (stage === "build" || stage === "bake" || stage === "cut") {
      // Sabır
      let drain = 100 / c.patienceSeconds;
      if (stage === "bake") drain *= 1.05;
      if (this.face.present && this.face.frown > 0.45) drain *= 1.55;
      else if (this.face.present && this.face.smile > 0.4) drain *= 0.62;
      c.patience = clamp(c.patience - drain * dt, 0, 100);

      const mood = this._computeMood(c.patience);
      if (mood !== c.mood) {
        c.mood = mood;
        this._updateMoodUI();
      }
      this.dom.patienceFill.style.width = `${c.patience}%`;
      this.dom.patienceText.textContent = `%${Math.round(c.patience)}`;
      this.dom.patienceFill.classList.toggle("is-low", c.patience < 30);

      if (c.patience < 34 && !this._warned) {
        this._warned = true;
        const line = this.voice.makeWarning(c, "patience");
        this._setSpeech(line);
        this._voiceLog("ai", line);
        if (!this.voice.speaking) this.voice.sayCustomer(c, line);
      }

      // Kamera mimiklerine müşteri tepkisi
      this._reactToPlayerFace(c, dt);

      // Rastgele gevezelik
      this._ambientTimer -= dt;
      if (this._ambientTimer <= 0) {
        this._ambientTimer = rand(14, 24);
        if (this.voice.ttsEnabled && !this.voice.speaking) {
          const line = this.voice.makeAmbient(c, c.mood);
          this._setSpeech(line);
          this._voiceLog("ai", line);
          this.voice.sayCustomer(c, line);
        }
      }

      // Sipariş kontrol listesini canlı tut
      this._renderOrderList();

      if (c.patience <= 0) {
        this._customerTimeout();
        return;
      }
    }

    // Fırın zaman aşımı
    if (stage === "bake") {
      this._updateBakeOverlay();
      if (this.pizza.bakeValue >= GAME.bakeMax && !this.pizza.model.burnt) {
        this.pizza.model.burnt = true;
      }
    }
  }

  _computeMood(patience) {
    if (patience > 74) return "happy";
    if (patience > 44) return "neutral";
    if (patience > 18) return "impatient";
    return "angry";
  }

  _reactToPlayerFace(c, dt) {
    if (!this.vision.running || !this.face.present) return;
    const now = performance.now();

    if (this.face.smile > 0.62 && !this._smileThanked && now > this._frownCooldown) {
      this._smileThanked = true;
      this._frownCooldown = now + 14000;
      const line = this.voice.makeWarning(c, "smile");
      this._setSpeech(line);
      this._voiceLog("ai", line);
      if (!this.voice.speaking) this.voice.sayCustomer(c, line);
    } else if (this.face.frown > 0.55 && now > this._frownCooldown) {
      this._frownCooldown = now + 16000;
      const line = this.voice.makeWarning(c, "frown");
      this._setSpeech(line);
      this._voiceLog("ai", line);
      if (!this.voice.speaking) this.voice.sayCustomer(c, line);
    }
  }

  /* ===================== AKSİYONLAR ===================== */

  triggerPrimaryAction() {
    if (this.phase !== "play" || !this.customer) return;
    const stage = this.pizza.stage;

    if (stage === "build") {
      if (!this.pizza.doughReady) {
        this.pizza.startStretch();
        this._updateStageUI();
        return;
      }
      const m = this.pizza.model;
      if (m.sauce.length === 0 && m.cheese.length === 0 && m.toppings.length === 0) {
        this._toast("Önce pizzaya malzeme eklemelisin!", "warn");
        return;
      }
      this.pizza.startBake();
      this._updateStageUI();
    } else if (stage === "bake") {
      this._takeOut();
    } else if (stage === "cut") {
      this.serve();
    }
  }

  _takeOut() {
    if (this.pizza.stage !== "bake") return;
    this.pizza.takeOut();
    this.sfx.ding();
    this._toast("Fırından çıktı! Şimdi dilimle.", "info");
    this._updateStageUI();
  }

  _autoTakeOut() {
    if (this.pizza.stage !== "bake") return;
    this._toast("Pizza fazla pişti! 🔥", "warn");
    this._takeOut();
  }

  autoCut() {
    if (this.pizza.stage !== "cut" || !this.customer) return;
    this.pizza.autoCut(this.customer.requiredCuts);
    this._updateStageUI();
  }

  resetPizza() {
    if (this.phase !== "play") return;
    this.pizza.reset();
    this.sfx.whoosh();
    this._toast("Tezgâh temizlendi.", "info");
    this._renderOrderList();
    this._updateStageUI();
  }

  _updateStageUI() {
    const stage = this.pizza.stage;
    this.dom.stageBadge.textContent =
      stage === "build" && this.pizza.doughReady ? "MALZEME EKLE" : STAGE_LABELS[stage] || "TEZGÂH";

    const isBuild = stage === "build";
    const doughReady = this.pizza.doughReady;
    const cutCount = this.pizza.model.cuts.length;
    const requiredCuts = this.customer?.requiredCuts || 4;

    // Birincil aksiyon
    let label = "Fırına Ver";
    let disabled = false;
    if (stage === "build") {
      label = doughReady ? "🔥 Fırına Ver" : "🤲 Hamuru Aç";
    } else if (stage === "bake") {
      label = "🧤 Fırından Çıkar";
    } else if (stage === "cut") {
      label = `🍽️ Servis Et (${cutCount}/${requiredCuts} kesim)`;
    } else {
      label = "Sıradaki Müşteri";
      disabled = true;
    }
    if (!this.customer || this.phase === "menu") disabled = true;
    this.dom.actionPrimary.textContent = label;
    this.dom.actionPrimary.disabled = disabled;

    // Otomatik dilim
    this.dom.autoCut.classList.toggle("hidden", stage !== "cut");
    this.dom.undo.disabled = stage !== "build";
    this.dom.reset.disabled = !(stage === "build" || stage === "bake" || stage === "cut");

    // Katman görünürlükleri
    this.dom.bakeOverlay.classList.toggle("hidden", stage !== "bake");
    this.dom.ovenGlow.classList.toggle("hidden", stage !== "bake");
    this.dom.cutHint.classList.toggle("hidden", stage !== "cut");
    if (stage === "bake") this._updateBakeOverlay();

    // Tepsi kilidi
    const locked = !isBuild || !doughReady;
    this.dom.tray.classList.toggle("is-locked", locked);
    for (const btn of this.dom.tray.querySelectorAll("[data-tool]")) {
      btn.classList.toggle("is-active", btn.dataset.tool === this.pizza.tool);
      btn.disabled = locked;
    }
  }

  _updateBakeOverlay() {
    const c = this.customer;
    if (!c) return;
    const target = BAKE[c.order.bake].target;
    const tol = 0.17 + (this.upgrades.oven || 0) * 0.075;
    const max = GAME.bakeMax;
    const bake = this.pizza.bakeValue;

    this.dom.bakeZone.style.left = `${clamp((target - tol) / max, 0, 1) * 100}%`;
    this.dom.bakeZone.style.width = `${clamp((2 * tol) / max, 0, 1) * 100}%`;
    this.dom.bakeNeedle.style.left = `${clamp(bake / max, 0, 1) * 100}%`;

    const inZone = Math.abs(bake - target) <= tol;
    this.dom.bakeNeedle.classList.toggle("is-good", inZone);
    const pct = Math.round(clamp(bake / 1.15, 0, 1.2) * 100);
    this.dom.bakeLabel.textContent = inZone
      ? `Tam kıvamında! (%${pct}) — Çıkar!`
      : `Fırında... %${pct} • Hedef: ${BAKE[c.order.bake].label}`;
    this.dom.bakeLabel.classList.toggle("is-good", inZone);
  }

  /* ===================== PUANLAMA / SERVİS ===================== */

  serve() {
    if (this.phase !== "play" || !this.customer || this.pizza.stage !== "cut") return;
    this.phase = "result";
    this.pizza.setStage("done");

    const detail = this._scorePizza();
    this.money += detail.payout;
    this.reputation = clamp(this.reputation + detail.repDelta, 0, 100);
    this.dayStats.earned += detail.payout;
    this.dayStats.starsSum += detail.stars;
    this.servedCount++;

    detail.line = this.voice.makeReaction(detail.stars, this.customer, {
      smileBonus: detail.charmBonus,
      burnt: detail.burnt,
      missing: detail.missing,
    });

    this._updateHUD();
    this._updateQueue();
    this._save();

    if (detail.stars >= 4) this.sfx.success();
    else if (detail.stars <= 2) this.sfx.fail();
    else this.sfx.coin();

    this._showResult(detail);

    const customer = this.customer;
    const token = this.customerToken;
    if (this.voice.aiEnabled) {
      this.voice
        .generateReaction({
          customer,
          order: customer.order,
          stars: detail.stars,
          smile: this.smileMeter / 100,
          burnt: detail.burnt,
          missing: detail.missing,
          extra: detail.extra,
          day: this.day,
        })
        .then((line) => {
          if (this.customerToken !== token) return;
          const el = $("result-line");
          if (el) el.textContent = line;
          this.voice.sayCustomer(customer, line, true);
          this._voiceLog("ai", line);
        });
    } else {
      this.voice.sayCustomer(customer, detail.line, true);
      this._voiceLog("ai", detail.line);
    }

    if (this.reputation <= 0) {
      setTimeout(() => this._gameOver(), 900);
    }
  }

  _scorePizza() {
    const o = this.customer.order;
    const m = this.pizza.model;
    const required = [...new Set(o.toppings)];
    const present = this.pizza.toppingTypes();
    const missing = required.filter((t) => this.pizza.countTopping(t) === 0);
    const extra = present.filter((t) => !required.includes(t));

    let points = 0;
    let max = 100;

    const sauceOk = o.sauce === m.sauce.length > 0;
    if (o.sauce ? m.sauce.length > 0 : m.sauce.length === 0) points += 10;

    const cheeseOk = o.cheese ? m.cheese.length > 0 : m.cheese.length === 0;
    if (cheeseOk) points += 10;

    const per = required.length ? 45 / required.length : 45;
    if (!required.length) points += 45;
    else {
      for (const t of required) {
        const count = this.pizza.countTopping(t);
        if (count > 0) points += per * (0.55 + 0.45 * clamp(count / 5, 0, 1));
      }
    }
    points -= extra.length * 8;

    const target = BAKE[o.bake].target;
    const tol = 0.17 + (this.upgrades.oven || 0) * 0.075;
    const diff = Math.abs(m.bake - target);
    const bakeOk = diff <= tol;
    points += 20 * clamp(1 - diff / tol, 0, 1);
    if (m.bake > 1.2) points -= 6;

    const cutsReq = o.slices / 2;
    const cuts = m.cuts.length;
    const cutsOk = Math.abs(cuts - cutsReq) <= 0;
    points += 15 * clamp(1 - Math.abs(cuts - cutsReq) / cutsReq, 0, 1);

    const charmBonus = Math.round((this.smileMeter / 100) * (3 + (this.upgrades.charm || 0) * 2.5));
    points += (this.smileMeter / 100) * (3 + (this.upgrades.charm || 0) * 2.5);

    const score = clamp(points / max, 0, 1) * 100;
    const stars = score >= 88 ? 5 : score >= 72 ? 4 : score >= 52 ? 3 : score >= 30 ? 2 : 1;

    const base =
      (GAME.basePrice + o.toppings.length * 10 + (this.day - 1) * 3) *
      (1 + (this.upgrades.marketing || 0) * 0.14) *
      (this.customer.tipFactor || 1);
    const quality = 0.35 + 0.65 * (stars / 5);
    const payout = Math.max(0, Math.round(base * quality + charmBonus));

    const repTable = { 1: -6, 2: -3, 3: 0, 4: 3, 5: 5 };
    let repDelta = repTable[stars];
    if (stars >= 3 && this.smileMeter > 60) repDelta += 1;

    return {
      stars,
      score: Math.round(score),
      payout,
      charmBonus,
      repDelta,
      bakeOk,
      sauceOk,
      cheeseOk,
      cutsOk,
      cuts,
      cutsReq,
      toppingsOk: missing.length === 0 && extra.length === 0,
      missing,
      extra,
      burnt: m.bake > 1.18,
      bake: m.bake,
    };
  }

  _customerTimeout() {
    if (!this.customer) return;
    this.phase = "result";
    this.pizza.setStage("done");
    this.servedCount++;
    this.reputation = clamp(this.reputation - 8, 0, 100);
    this.sfx.fail();

    const c = this.customer;
    const line = this.voice.makeReaction(1, c, { smileBonus: 0, missing: c.order.toppings });
    const detail = {
      stars: 0,
      score: 0,
      payout: 0,
      charmBonus: 0,
      repDelta: -8,
      timedOut: true,
      line,
      missing: c.order.toppings,
      extra: [],
      burnt: this.pizza.model.bake > 1.18,
      cuts: this.pizza.model.cuts.length,
      cutsReq: c.requiredCuts,
      sauceOk: false,
      cheeseOk: false,
      toppingsOk: false,
      cutsOk: false,
      bakeOk: false,
    };

    this._updateHUD();
    this._updateQueue();
    this._save();
    this._showResult(detail);
    this.voice.sayCustomer(c, line, true);
    this._voiceLog("ai", line);

    if (this.reputation <= 0) setTimeout(() => this._gameOver(), 900);
  }

  /* ===================== MODALLAR ===================== */

  _showResult(detail) {
    const c = this.customer;
    if (!c) return;
    const stars = detail.stars || 0;
    const starHtml = Array.from({ length: 5 }, (_, i) => `<span class="star ${i < stars ? "is-on" : ""}">★</span>`).join("");
    const chip = (label, ok) => `<span class="chip-result ${ok ? "is-ok" : "is-bad"}">${ok ? "✓" : "✕"} ${label}</span>`;
    const chips = [
      chip("Sos", detail.sauceOk),
      chip("Peynir", detail.cheeseOk),
      chip("Malzeme", detail.toppingsOk),
      chip("Pişme", detail.bakeOk),
      chip("Dilim", detail.cutsOk),
    ].join("");

    const badge = detail.timedOut
      ? `<div class="result-badge result-badge--bad">Müşteri beklemekten sıkıldı ve gitti!</div>`
      : stars >= 4
        ? `<div class="result-badge result-badge--good">Harika iş!</div>`
        : stars === 3
          ? `<div class="result-badge">İdare eder.</div>`
          : `<div class="result-badge result-badge--bad">Biraz daha dikkat!</div>`;

    const html = `
      <div class="result-head">
        <div class="customer-avatar result-avatar ${`mood--${c.mood}`}">${c.avatar}</div>
        <div>
          <div class="result-name">${esc(c.name)}</div>
          <div class="result-sub">${esc(c.personalityLabel)} müşteri</div>
        </div>
      </div>
      ${detail.timedOut ? "" : `<div class="result-stars">${starHtml}</div>`}
      ${badge}
      <p class="result-line" id="result-line">“${esc(detail.line || "")}”</p>
      ${detail.timedOut ? "" : `<div class="result-chips">${chips}</div>`}
      <div class="result-pay">
        <div><span>Kazanç</span><strong>${formatMoney(detail.payout)}</strong></div>
        <div><span>Gülümseme Bonusu</span><strong>+${formatMoney(detail.charmBonus || 0)}</strong></div>
        <div><span>İtibar</span><strong class="${detail.repDelta >= 0 ? "pos" : "neg"}">${detail.repDelta >= 0 ? "+" : ""}${detail.repDelta}</strong></div>
      </div>
      <button class="btn btn--primary btn--block btn--lg" data-action="next">Devam ➜</button>
    `;
    this._openModal(html, { block: true, className: "modal--result" });
  }

  endDay() {
    this.phase = "dayend";
    this.sfx.success();
    this._showDayEnd();
  }

  _showDayEnd() {
    const served = Math.max(1, this.servedCount);
    const avg = (this.dayStats.starsSum / served).toFixed(1);
    const html = `
      <div class="day-head">
        <div class="day-emoji">🌙</div>
        <div>
          <h2>Gün ${this.day} tamamlandı</h2>
          <p class="muted">Yarın daha iyisini yapacaksın.</p>
        </div>
      </div>
      <div class="day-stats">
        <div class="day-stat"><span>Kazanç</span><strong>${formatMoney(this.dayStats.earned)}</strong></div>
        <div class="day-stat"><span>Ortalama Yıldız</span><strong>${avg} ★</strong></div>
        <div class="day-stat"><span>Kasa</span><strong>${formatMoney(this.money)}</strong></div>
        <div class="day-stat"><span>İtibar</span><strong>${Math.round(this.reputation)}</strong></div>
      </div>
      <h3 class="shop-title">🛠️ Dükkânı Geliştir</h3>
      <div class="shop-list">${this._shopHTML()}</div>
      <div class="modal-actions">
        <button class="btn btn--primary" data-action="newday">Yeni Güne Başla ➜</button>
      </div>
    `;
    this._openModal(html, { block: true, className: "modal--day" });
  }

  _shopHTML() {
    return UPGRADES.map((u) => {
      const lv = this.upgrades[u.id] || 0;
      const maxed = lv >= u.maxLevel;
      const cost = u.cost(lv);
      const can = this.money >= cost;
      return `<div class="shop-card">
        <div class="shop-ico">${u.icon}</div>
        <div class="shop-info">
          <div class="shop-name">${u.name} <span class="shop-level">Sv. ${lv}/${u.maxLevel}</span></div>
          <div class="shop-desc">${u.desc}</div>
          <div class="shop-pips">${Array.from({ length: u.maxLevel }, (_, i) => `<span class="pip ${i < lv ? "is-on" : ""}"></span>`).join("")}</div>
        </div>
        <button class="btn btn--sm ${maxed ? "btn--ghost" : "btn--primary"}" data-buy="${u.id}" ${maxed || !can ? "disabled" : ""}>
          ${maxed ? "MAX" : formatMoney(cost)}
        </button>
      </div>`;
    }).join("");
  }

  buyUpgrade(id) {
    const u = UPGRADES.find((x) => x.id === id);
    if (!u) return;
    const lv = this.upgrades[id] || 0;
    if (lv >= u.maxLevel) return;
    const cost = u.cost(lv);
    if (this.money < cost) {
      this._toast("Yeterli paran yok.", "warn");
      return;
    }
    this.money -= cost;
    this.upgrades[id] = lv + 1;
    this.sfx.coin();
    this._updateHUD();
    this._save();
    this._toast(`${u.name} geliştirildi!`, "success");
    if (this.phase === "dayend") this._showDayEnd();
  }

  _gameOver() {
    if (this._isGameOver) return;
    this._isGameOver = true;
    this.phase = "result";
    const html = `
      <div class="gameover">
        <div class="gameover-emoji">😵‍💫</div>
        <h2>Dükkân itibarını kaybetti!</h2>
        <p class="muted">İtibar sıfıra düştü. Ama her şef bir gün yeniden başlar.</p>
        <button class="btn btn--primary btn--block btn--lg" data-action="restart">Baştan Başla</button>
      </div>
    `;
    this._openModal(html, { block: true, className: "modal--result" });
  }

  _onModalClick(e) {
    const buy = e.target.closest("[data-buy]");
    if (buy) {
      this.buyUpgrade(buy.dataset.buy);
      return;
    }
    const action = e.target.closest("[data-action]");
    if (action) {
      this._handleModalAction(action.dataset.action);
      return;
    }
    const backdrop = e.target.closest("[data-backdrop]");
    if (backdrop && e.target === backdrop) {
      const modal = backdrop.querySelector(".modal");
      if (modal && !modal.dataset.block) this.closeModal();
    }
  }

  _handleModalAction(action) {
    switch (action) {
      case "next":
        this.closeModal();
        if (this.servedCount >= this.customersPerDay) this.endDay();
        else this.spawnCustomer();
        break;
      case "close":
        this.closeModal();
        break;
      case "newday":
        this.closeModal();
        this.day++;
        this._save();
        this.beginDay(this.day);
        break;
      case "restart":
        removeKey(GAME.saveKey);
        location.reload();
        break;
      case "howto-close":
        this.closeModal();
        break;
      default:
        break;
    }
  }

  _openModal(html, { block = false, className = "" } = {}) {
    this.dom.modalRoot.innerHTML = `<div class="modal-backdrop" data-backdrop>
      <div class="modal ${className}" role="dialog" aria-modal="true" ${block ? 'data-block="1"' : ""}>${html}</div>
    </div>`;
    requestAnimationFrame(() => {
      this.dom.modalRoot.querySelector(".modal")?.classList.add("is-open");
    });
  }

  closeModal() {
    this.dom.modalRoot.innerHTML = "";
  }

  _showHowTo() {
    this.sfx.click();
    const html = `
      <div class="modal-head">
        <h2>Nasıl Oynanır?</h2>
        <button class="modal-x" data-action="howto-close" aria-label="Kapat">✕</button>
      </div>
      <ol class="howto-list">
        <li><strong>Hamuru aç:</strong> “Hamuru Aç”a bas, tezgâhta yuvarlak açılsın.</li>
        <li><strong>Hazırla:</strong> Sos, peynir ve siparişteki malzemeleri seçip pizzaya sür/yerleştir.</li>
        <li><strong>Fırınla:</strong> “Fırına Ver” de, ibre hedef bölgeye gelince “Fırından Çıkar”.</li>
        <li><strong>Dilimle:</strong> Pizzanın üzerinde kaydırarak kes; ya da “Otomatik Dilimle”.</li>
        <li><strong>Servis et:</strong> Müşterinin tepkisini ve bahşişini al.</li>
      </ol>
      <div class="howto-extra">
        <div class="howto-box">
          <strong>🎥 El & Mimik</strong>
          <p>Kamerayı aç. İşaret parmağını imleç gibi kullan, <b>başparmak+işaret</b> pinch ile tıkla. Gülümsersen bahşiş artar, kaş çatarsan müşteri sabırsızlanır. 👍 başparmak = onay, 👋 el sallama = siparişi tekrar et.</p>
        </div>
        <div class="howto-box">
          <strong>🎙️ Sesli Komut</strong>
          <p>Mikrofonu aç ve konuş: “sos”, “mantar”, “fırına ver”, “fırından çıkar”, “dilimle”, “servis et”, “sıfırla”. Müşteri siparişini ve tepkilerini sesli okur.</p>
        </div>
        <div class="howto-box">
          <strong>🤖 AI Müşteri</strong>
          <p>Ayarlardan Ollama veya OpenAI uyumlu bir uç nokta bağlarsan müşteri her seferinde özgün tepkiler üretir. Bağlı değilse zengin şablon motoru devreye girer.</p>
        </div>
      </div>
      <button class="btn btn--primary btn--block" data-action="howto-close">Anladım</button>
    `;
    this._openModal(html, { className: "modal--howto" });
  }

  /* ===================== AYARLAR ===================== */

  _openSettings() {
    this.sfx.click();
    this.voice.refreshVoice();
    const voices = this.voice.listVoices();
    const trVoices = voices.filter((v) => /^tr/i.test(v.lang));
    const voiceOptions = (trVoices.length ? trVoices : voices)
      .map((v) => `<option value="${esc(v.voiceURI)}" ${v.voiceURI === this.settings.voiceURI ? "selected" : ""}>${esc(v.name)} (${esc(v.lang)})</option>`)
      .join("");
    const ai = this.settings.ai;
    const html = `
      <div class="modal-head">
        <h2>Ses & AI Ayarları</h2>
        <button class="modal-x" data-action="close" aria-label="Kapat">✕</button>
      </div>

      <div class="settings-group">
        <h3>🔊 Ses</h3>
        <label class="switch-row">
          <span>Müşteri sesli konuşsun (TTS)</span>
          <input type="checkbox" id="set-tts" ${this.settings.tts ? "checked" : ""} />
        </label>
        <label class="switch-row">
          <span>Oyun ses efektleri</span>
          <input type="checkbox" id="set-sfx" ${this.settings.sfx !== false ? "checked" : ""} />
        </label>
        <label class="field-row">
          <span>Müşteri sesi</span>
          <select id="set-voice">
            <option value="">Otomatik (Türkçe)</option>
            ${voiceOptions}
          </select>
        </label>
        <p class="settings-note">Türkçe ses yoksa tarayıcı varsayılan sesi kullanılır. Chrome/Edge önerilir.</p>
      </div>

      <div class="settings-group">
        <h3>🤖 Sesli AI Müşteri</h3>
        <label class="field-row">
          <span>Sağlayıcı</span>
          <select id="set-ai-provider">
            <option value="off" ${ai.provider === "off" ? "selected" : ""}>Kapalı (şablon motoru)</option>
            <option value="ollama" ${ai.provider === "ollama" ? "selected" : ""}>Ollama (yerel)</option>
            <option value="openai" ${ai.provider === "openai" ? "selected" : ""}>OpenAI uyumlu API</option>
          </select>
        </label>
        <label class="switch-row">
          <span>AI tepkilerini etkinleştir</span>
          <input type="checkbox" id="set-ai-enabled" ${ai.enabled ? "checked" : ""} />
        </label>
        <label class="field-row">
          <span>Uç nokta</span>
          <input type="text" id="set-ai-endpoint" placeholder="http://localhost:11434" value="${esc(ai.endpoint || "")}" />
        </label>
        <label class="field-row">
          <span>Model</span>
          <input type="text" id="set-ai-model" placeholder="llama3.1 / gpt-4o-mini" value="${esc(ai.model || "")}" />
        </label>
        <label class="field-row">
          <span>API anahtarı (opsiyonel)</span>
          <input type="password" id="set-ai-key" placeholder="sadece OpenAI uyumlu için" value="${esc(ai.apiKey || "")}" />
        </label>
        <div class="settings-actions">
          <button class="btn btn--ghost btn--sm" id="btn-test-ai">Bağlantıyı Test Et</button>
          <span id="ai-test-result" class="status-line"></span>
        </div>
        <p class="settings-note">
          AI kapalıyken oyun tamamen çevrimdışı çalışır. Anahtar tarayıcıda saklanır; paylaşılan bilgisayarlarda kullanma.
        </p>
      </div>

      <div class="modal-actions">
        <button class="btn btn--ghost" id="btn-reset-save">Kaydı Sıfırla</button>
        <button class="btn btn--primary" id="btn-save-settings">Kaydet</button>
      </div>
    `;
    this._openModal(html, { className: "modal--settings" });

    $("btn-save-settings").addEventListener("click", () => this._saveSettings());
    $("btn-test-ai").addEventListener("click", () => this._testAI());
    $("btn-reset-save").addEventListener("click", () => {
      removeKey(GAME.saveKey);
      this._toast("Kayıt sıfırlandı. Yeniden başlamak için sayfayı yenile.", "info");
    });
  }

  _readSettingsForm() {
    const provider = $("set-ai-provider").value;
    if (provider === "ollama" && !$("set-ai-endpoint").value) $("set-ai-endpoint").value = "http://localhost:11434";
    return {
      tts: $("set-tts").checked,
      sfx: $("set-sfx").checked,
      voiceURI: $("set-voice").value,
      ai: {
        provider,
        enabled: $("set-ai-enabled").checked && provider !== "off",
        endpoint: $("set-ai-endpoint").value.trim(),
        model: $("set-ai-model").value.trim(),
        apiKey: $("set-ai-key").value.trim(),
      },
    };
  }

  _saveSettings() {
    const next = this._readSettingsForm();
    this.settings = { ...this.settings, ...next, ai: next.ai };
    this.voice.settings = this.settings;
    this.voice.refreshVoice();
    this.sfx.setMuted(this.settings.sfx === false);
    if (!this.settings.tts) this.voice.stopSpeaking();
    saveJSON(GAME.settingsKey, this.settings);
    this._updateTtsButton();
    this._toast("Ayarlar kaydedildi.", "success");
    this.closeModal();
  }

  async _testAI() {
    const previous = this.settings;
    this.settings = { ...this.settings, ...this._readSettingsForm() };
    this.voice.settings = this.settings;
    const res = await this.voice.testAI();
    this.settings = previous;
    this.voice.settings = this.settings;
    const el = $("ai-test-result");
    if (el) {
      el.textContent = res.ok ? `✓ ${res.message}` : `✕ ${res.message}`;
      el.classList.toggle("is-good", res.ok);
    }
  }

  _updateTtsButton() {
    const on = this.settings.tts !== false;
    this.dom.btnTts.textContent = on ? "🔊 Müşteri Sesi" : "🔇 Müşteri Sesi";
    this.dom.btnTts.classList.toggle("is-off", !on);
  }

  toggleTTS() {
    this.settings.tts = !(this.settings.tts !== false);
    if (!this.settings.tts) this.voice.stopSpeaking();
    saveJSON(GAME.settingsKey, this.settings);
    this.sfx.toggleOn();
    this._updateTtsButton();
    this._toast(this.settings.tts ? "Müşteri sesi açıldı." : "Müşteri sesi kapatıldı.", "info");
  }

  /* ===================== KAMERA / MİKROFON ===================== */

  async toggleCamera() {
    this.sfx.init();
    if (this.vision.running || this.vision.starting) {
      this.vision.disable();
      this.pizza.handCursor = null;
      this.pizza.endAt();
      this._updateCamUI();
      return;
    }
    this._toast("Kamera ve modeller yükleniyor...", "info");
    const ok = await this.vision.enable();
    this._updateCamUI();
    if (!ok) {
      this._toast(
        "Kamera açılamadı. localhost/HTTPS kullan ve izin ver. " + (this.vision.error?.message || ""),
        "error"
      );
    } else {
      this._toast("Kamera açık! Elini ve yüzünü göster.", "success");
    }
  }

  toggleMic() {
    this.sfx.init();
    if (this.voice.sttEnabled) {
      this.voice.stopSTT();
      this._toast("Sesli komutlar kapandı.", "info");
    } else {
      const ok = this.voice.startSTT();
      if (ok) this._toast("Konuşmaya başla: “sos”, “mantar”, “servis et”...", "success");
    }
    this._updateMicUI();
  }

  _onVisionStatus(state, detail) {
    if (state === "loading") {
      this.dom.btnCam.textContent = "Yükleniyor...";
    } else if (state === "on") {
      this.dom.btnCam.textContent = "Kamerayı Kapat";
      this.dom.camOff.classList.add("hidden");
      this.dom.camBadge.classList.remove("hidden");
      this._updateCamUI();
    } else if (state === "off") {
      this.dom.btnCam.textContent = "Kamerayı Aç";
      this.dom.camOff.classList.remove("hidden");
      this.dom.camOff.textContent = "Kamera kapalı";
      this.dom.camBadge.classList.add("hidden");
      this.dom.handStatus.textContent = "—";
      this.dom.gestureStatus.textContent = "—";
      this._updateCamUI();
    } else if (state === "error") {
      this.dom.btnCam.textContent = "Kamerayı Aç";
      this.dom.camOff.classList.remove("hidden");
      this.dom.camOff.textContent = "Kamera açılamadı";
      this.dom.camBadge.classList.add("hidden");
      this.dom.handStatus.textContent = "—";
      this.dom.gestureStatus.textContent = "—";
      this._updateCamUI();
      if (detail) console.warn("Camera:", detail);
    }
  }

  _updateCamUI() {
    const on = this.vision.running;
    this.dom.camFrame.classList.toggle("is-on", on);
    this.dom.btnCam.textContent = on ? "Kamerayı Kapat" : this.vision.starting ? "Yükleniyor..." : "Kamerayı Aç";
    this.dom.btnCamHud.classList.toggle("is-active", on);
    this.dom.camOff.classList.toggle("hidden", on);
    this.dom.camBadge.classList.toggle("hidden", !on);
  }

  _updateMicUI() {
    const on = this.voice.sttEnabled;
    this.dom.btnMic.textContent = on ? "🎙️ Dinleniyor" : "🎙️ Sesli Komut";
    this.dom.btnMic.classList.toggle("is-active", on);
    this.dom.btnMicHud.classList.toggle("is-active", on);
  }

  _onHand(hand) {
    this.hand = hand;
    this.dom.handStatus.textContent = hand.present ? (hand.pinch ? "Pinch ✊" : "Algılandı") : "—";
    this.dom.gestureStatus.textContent = hand.present ? GESTURE_LABELS[hand.gesture] || "—" : "—";

    const active = this.vision.running && this.phase === "play" && this.customer;
    if (!active || !hand.present) {
      if (this._prevPinch) {
        this.pizza.endAt();
        this._prevPinch = false;
      }
      if (!this.vision.running) this.pizza.handCursor = null;
      if (!hand.present) this.pizza.handCursor = null;
      return;
    }

    const x = hand.x * this.pizza.W;
    const y = hand.y * this.pizza.H;
    this.pizza.handCursor = { x, y, active: true, pinch: hand.pinch };

    if (hand.pinch && !this._prevPinch) {
      this.pizza.beginAt(x, y, "hand");
    } else if (hand.pinch && this._prevPinch) {
      this.pizza.moveTo(x, y);
    } else if (!hand.pinch && this._prevPinch) {
      this.pizza.endAt();
    }
    this._prevPinch = hand.pinch;

    const now = performance.now();
    if (hand.gesture === "thumbsUp" && this._prevGesture !== "thumbsUp" && now > this._gestureCooldown) {
      this._gestureCooldown = now + 1200;
      this.sfx.toggleOn();
      this.triggerPrimaryAction();
    } else if (hand.gesture === "wave" && this._prevGesture !== "wave" && now > this._gestureCooldown) {
      this._gestureCooldown = now + 2600;
      if (this.customer) {
        this._speakOrder();
        this._toast("👋 El sallama algılandı — sipariş tekrarlandı.", "info");
      }
    }
    this._prevGesture = hand.gesture;
  }

  _onFace(face) {
    this.face = face;
    if (!face.present) return;
    // Anında görsel geri bildirim
    this.dom.smileFill.style.width = `${Math.round(face.smile * 100)}%`;
  }

  /* ===================== SES KOMUTLARI ===================== */

  _handleVoiceCommand(cmd, text) {
    this._voiceLog("you", text);
    if (!cmd) {
      this._toast(`“${text}” anlaşılmadı.`, "warn");
      return;
    }
    if (cmd.startsWith("tool:")) {
      const tool = cmd.slice(5);
      if (this.pizza.stage === "build" && this.pizza.doughReady) {
        this.pizza.setTool(tool);
        this.sfx.click();
        this._updateStageUI();
      } else if (this.pizza.stage === "build" && !this.pizza.doughReady) {
        this.pizza.startStretch();
        setTimeout(() => {
          if (this.pizza.doughReady) this.pizza.setTool(tool);
          this._updateStageUI();
        }, 800);
      } else {
        this._toast("Şu anda malzeme eklenemez.", "warn");
      }
      return;
    }
    switch (cmd) {
      case "bake":
        if (this.pizza.stage === "build") this.triggerPrimaryAction();
        else this._toast("Şu anda fırına verilemez.", "warn");
        break;
      case "takeout":
        if (this.pizza.stage === "bake") this._takeOut();
        break;
      case "cut":
        if (this.pizza.stage === "cut") this.autoCut();
        break;
      case "serve":
        if (this.pizza.stage === "cut") this.serve();
        break;
      case "reset":
        this.resetPizza();
        break;
      case "undo":
        if (this.pizza.undo()) {
          this.sfx.click();
          this._renderOrderList();
          this._updateStageUI();
        }
        break;
      case "mute":
        this.voice.stopSpeaking();
        this._toast("Ses susturuldu.", "info");
        break;
      case "repeat":
        this._speakOrder();
        break;
      default:
        break;
    }
  }

  _onKeyDown(e) {
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    const key = e.key.toLowerCase();
    if (key === " " && this.phase === "play") {
      e.preventDefault();
      this.triggerPrimaryAction();
    } else if (key === "z") {
      if (this.pizza.undo()) {
        this.sfx.click();
        this._renderOrderList();
        this._updateStageUI();
      }
    } else if (key === "r") {
      this.resetPizza();
    } else if (key === "c") {
      this.toggleCamera();
    } else if (key === "v") {
      this.toggleMic();
    } else if (key === "m") {
      this.toggleTTS();
    } else if (key === "escape") {
      const modal = this.dom.modalRoot.querySelector(".modal");
      if (modal && !modal.dataset.block) this.closeModal();
    }
  }

  /* ===================== YARDIMCI UI ===================== */

  _buildTray() {
    this.dom.tray.innerHTML = "";
    for (const t of TOPPINGS) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "tray-btn";
      btn.dataset.tool = t.id;
      btn.innerHTML = `<span class="tray-ico">${t.icon}</span><span class="tray-name">${t.name}</span>`;
      btn.title = t.name;
      btn.addEventListener("click", () => {
        if (this.pizza.stage !== "build" || !this.pizza.doughReady) return;
        this.pizza.setTool(t.id);
        this.sfx.click();
        this._updateStageUI();
      });
      this.dom.tray.appendChild(btn);
    }
    this._updateStageUI();
  }

  _updateHUD() {
    this.dom.hudDay.textContent = this.day;
    this.dom.hudMoney.textContent = formatMoney(this.money);
    this.dom.hudRep.textContent = Math.round(this.reputation);
    this.dom.hudSmile.style.width = `${this.smileMeter}%`;
    this.dom.hudShift.textContent = `Vardiya ${this.day}`;
  }

  _toast(message, type = "info") {
    const node = document.createElement("div");
    node.className = `toast toast--${type}`;
    node.textContent = message;
    this.dom.toastLayer.appendChild(node);
    requestAnimationFrame(() => node.classList.add("is-in"));
    setTimeout(() => {
      node.classList.remove("is-in");
      setTimeout(() => node.remove(), 300);
    }, 3200);
  }

  _voiceLog(who, text) {
    const row = document.createElement("div");
    row.className = `voice-row voice-row--${who}`;
    const label = who === "ai" ? "Müşteri" : who === "you" ? "Sen" : "Sistem";
    row.innerHTML = `<span class="voice-who">${label}</span><span class="voice-what"></span>`;
    row.querySelector(".voice-what").textContent = text;
    this.dom.voiceLog.prepend(row);
    while (this.dom.voiceLog.children.length > 6) {
      this.dom.voiceLog.lastElementChild.remove();
    }
  }

  _save() {
    saveJSON(GAME.saveKey, {
      money: this.money,
      day: this.day,
      reputation: this.reputation,
      upgrades: this.upgrades,
    });
  }
}
