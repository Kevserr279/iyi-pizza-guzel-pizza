// Oyun döngüsü, ekonomi, gün sistemi, puanlama ve tüm UI bağlantıları.
import {
  BAKE,
  CUSTOMER_AVATARS,
  CUSTOMER_NAMES,
  FOOD_TOPPINGS,
  GAME,
  GEMINI_VOICES,
  MISSION_TEMPLATES,
  MOOD_INFO,
  PERSONALITIES,
  PERSONALITY_GEMINI_VOICE,
  TOPPINGS,
  TOPPING_MAP,
  TTS_ENGINES,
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
import { AIBrain } from "./ai.js";

const DEFAULT_SETTINGS = {
  tts: true,
  sfx: true,
  voiceURI: "",
  ttsEngine: "auto",
  geminiVoice: "auto",
  bargeIn: true,
  geminiKey: "",
  aiModel: "auto",
  aiProxy: "",
  showTech: false,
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

// Telefonda çizim ve UI güncellemelerini sınırlayarak ısınmayı/kasmayı azalt.
const IS_MOBILE = typeof window !== "undefined" && (window.matchMedia?.("(pointer: coarse)")?.matches || window.innerWidth < 820);
const RENDER_FPS = IS_MOBILE ? 30 : 60;
const UI_INTERVAL = IS_MOBILE ? 0.12 : 0.08;
const STATUS_INTERVAL = IS_MOBILE ? 160 : 100;

export class Game {
  constructor({ sfx }) {
    this.sfx = sfx;

    const savedSettings = loadJSON(GAME.settingsKey, {}) || {};
    this.settings = {
      tts: savedSettings.tts !== false,
      sfx: savedSettings.sfx !== false,
      voiceURI: savedSettings.voiceURI || DEFAULT_SETTINGS.voiceURI,
      ttsEngine: savedSettings.ttsEngine || DEFAULT_SETTINGS.ttsEngine,
      geminiVoice: savedSettings.geminiVoice || DEFAULT_SETTINGS.geminiVoice,
      bargeIn: savedSettings.bargeIn !== false,
      geminiKey: savedSettings.geminiKey || "",
      aiModel: savedSettings.aiModel || DEFAULT_SETTINGS.aiModel,
      aiProxy: savedSettings.aiProxy || "",
      showTech: savedSettings.showTech === true,
    };

    const save = loadJSON(GAME.saveKey, null);
    this._hasSave = Boolean(save);
    this.money = save?.money ?? GAME.startMoney;
    this.day = save?.day ?? 1;
    this.reputation = save?.reputation ?? GAME.startReputation;
    this.upgrades = { oven: 0, charm: 0, patience: 0, marketing: 0, prep: 0, ...(save?.upgrades || {}) };
    this.seed = Number(save?.seed) || randInt(1, 999999999);
    this.missions = this._normalizeMissions(save?.missions);
    this.missionsDay = Number(save?.missionsDay) || 0;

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
    this._aiInFlight = 0;
    this._aiSpeakSeq = 0;
    this._lastSaid = "";
    this._lastSaidAt = 0;
    this._lastCmd = null;
    this._playerReplyCooldown = 0;
    this._uiTimer = 0;
    this._faceUiAt = 0;
    this._handUiAt = 0;
    this._renderAccum = 0;
    this._wasTalking = false;
    this._convincedTimer = null;

    this._cacheDom();
    this._applyTechVisibility();
    this._initPizza();
    this._buildTray();
    this.ai = new AIBrain({ settings: this.settings });
    this._initVoice();
    this._initVision();
    this._bindUI();

    this.sfx.setMuted(this.settings.sfx === false);
    this._updateHUD();
    this._renderMissions();
    this._updateAIBadge();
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
      faceStatus: $("face-status"),
      smileFill: $("smile-fill"),
      surpriseFill: $("surprise-fill"),
      sttStatus: $("stt-status"),
      voiceInterim: $("voice-interim"),
      voiceEngine: $("voice-engine"),
      micFill: $("mic-fill"),
      micWave: document.querySelector(".mic-wave"),
      missionList: $("mission-list"),
      missionCount: $("mission-count"),
      voiceLog: $("voice-log"),
      btnCam: $("btn-cam-toggle"),
      btnCamHud: $("btn-hud-camera"),
      btnMic: $("btn-mic-toggle"),
      btnMicHud: $("btn-hud-mic"),
      btnTts: $("btn-tts-toggle"),
      aiBadge: $("hud-ai"),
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
      ai: this.ai,
      onLog: (who, text) => this._voiceLog(who, text),
      onStatus: (state, detail) => {
        if (state === "stt-on") {
          this.dom.sttStatus.textContent = "🎙️ Dinliyorum...";
          this.dom.sttStatus.classList.add("is-listening");
          this._updateMicUI();
        } else if (state === "stt-off") {
          this.dom.sttStatus.textContent = "Mikrofon kapalı";
          this.dom.sttStatus.classList.remove("is-listening");
          if (this.dom.voiceInterim) this.dom.voiceInterim.textContent = "";
          this._updateMicUI();
        } else if (state === "stt-error" || state === "stt-unsupported" || state === "tts-unsupported") {
          this.dom.sttStatus.textContent = detail;
          this.dom.sttStatus.classList.remove("is-listening");
          if (this.dom.voiceInterim) this.dom.voiceInterim.textContent = "";
          this._toast(detail, "error");
          this._updateMicUI();
        } else if (state === "tts-fallback") {
          this._voiceLog("system", detail);
          this._updateVoiceEngineUI();
          this._updateTtsButton();
        } else if (state === "ai-error") {
          this._toast(detail, "error");
        }
      },
      onCommand: (cmd, text) => this._handleVoiceCommand(cmd, text),
      onInterim: (text) => {
        if (this.dom.voiceInterim) this.dom.voiceInterim.textContent = text ? `“${text}”` : "";
        this.dom.sttStatus.textContent = text ? "🎙️ Dinliyorum..." : this.voice.sttActive ? "🎙️ Dinliyorum..." : "Mikrofon kapalı";
      },
      onBargeIn: () => {
        this._toast("🎙️ Sözünü kestin — müşteri seni dinliyor.", "info");
      },
      onLevel: (level) => {
        if (this.dom.micFill) this.dom.micFill.style.width = `${Math.round(clamp(level, 0, 1) * 100)}%`;
      },
    });
    this._updateVoiceEngineUI();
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
    $("btn-ai-settings")?.addEventListener("click", () => this._openSettings());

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
    this._maybeAutoMic();
  }

  _maybeAutoMic() {
    if (this.voice.sttEnabled || !VoiceSystem.sttSupported()) return;
    // Başlat düğmesi bir kullanıcı hareketi olduğu için tarayıcı izin istemini
    // burada açabiliriz; böylece sohbet ChatGPT'deki gibi doğrudan başlar.
    try {
      if (this.voice.startSTT()) {
        this._toast("🎙️ Mikrofon açıldı — müşterinle konuşmaya başla.", "info");
      }
    } catch {
      /* tarayıcı desteklemiyorsa düğme kullanılır */
    }
    this._updateMicUI();
  }

  beginDay(day) {
    this.day = day;
    this.servedCount = 0;
    this.dayStats = { earned: 0, starsSum: 0 };
    this.phase = "play";
    const freshMissions = this._setupMissions(day);
    this._updateHUD();
    this._save();
    this.spawnCustomer();
    if (freshMissions) this._toast("🎯 Günün 3 yeni görevi belirdi!", "info");
  }

  /* ===================== GÜNLÜK GÖREVLER ===================== */

  _normalizeMissions(list) {
    if (!Array.isArray(list)) return [];
    return list
      .filter((m) => m && m.id && Number(m.target) > 0)
      .map((m) => ({
        ...m,
        target: Math.max(1, Math.round(Number(m.target))),
        progress: clamp(Number(m.progress) || 0, 0, Math.max(1, Math.round(Number(m.target)))),
        rewardMoney: Math.max(0, Math.round(Number(m.rewardMoney) || 0)),
        rewardRep: Math.max(0, Math.round(Number(m.rewardRep) || 0)),
        done: Boolean(m.done),
      }));
  }

  _generateMissions(day) {
    const pool = MISSION_TEMPLATES.slice();
    for (let i = pool.length - 1; i > 0; i--) {
      const j = randInt(0, i);
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }

    const picks = [];
    for (const template of pool) {
      if (picks.length >= 3) break;
      const mission = this._instantiateMission(template, day);
      // Aynı türden iki görev gelmesin.
      if (picks.some((m) => m.type === mission.type)) continue;
      picks.push(mission);
    }
    while (picks.length < 3) {
      const template = choice(MISSION_TEMPLATES);
      if (!picks.some((m) => m.type === template.type)) picks.push(this._instantiateMission(template, day));
    }
    return picks;
  }

  _instantiateMission(template, day) {
    const target = Math.max(1, Math.min(template.cap || 99, Math.round(template.base + (day - 1) * template.step)));
    const rewardMoney = Math.round(template.money * (1 + (day - 1) * 0.08));
    const mission = {
      id: template.id,
      icon: template.icon,
      title: template.title,
      desc: template.desc,
      type: template.type,
      target,
      progress: 0,
      done: false,
      rewardMoney,
      rewardRep: template.rep || 0,
    };

    if (template.topping) {
      const top = choice(FOOD_TOPPINGS);
      mission.id = `${template.id}:${top.id}`;
      mission.icon = top.icon;
      mission.meta = { topping: top.id };
      mission.title = template.title.replace("{topping}", top.name);
      mission.desc = template.desc.replace("{topping}", top.name);
    }
    mission.desc = mission.desc.replace("{target}", target);
    return mission;
  }

  _setupMissions(day) {
    if (this.missionsDay === day && this.missions.length === 3) {
      this._renderMissions();
      return false;
    }
    this.missionsDay = day;
    this.missions = this._generateMissions(day);
    this._renderMissions();
    return true;
  }

  _renderMissions() {
    if (!this.dom?.missionList) return;
    if (!this.missions.length) {
      this.dom.missionList.innerHTML = "";
      if (this.dom.missionCount) this.dom.missionCount.textContent = "0/0";
      return;
    }
    this.dom.missionList.innerHTML = this.missions
      .map((m) => {
        const progress = Math.min(m.progress, m.target);
        const pct = Math.round((progress / m.target) * 100);
        return `<li class="mission-item ${m.done ? "is-done" : ""}">
          <div class="mission-head">
            <span class="mission-ico">${m.icon}</span>
            <span class="mission-title">${esc(m.title)}</span>
            <span class="mission-reward">+${formatMoney(m.rewardMoney)}</span>
          </div>
          <div class="mission-desc">${esc(m.desc)}</div>
          <div class="mission-bar"><div style="width:${pct}%"></div></div>
          <div class="mission-progress">${m.done ? "Tamamlandı ✓" : `${progress}/${m.target}`}</div>
        </li>`;
      })
      .join("");
    if (this.dom.missionCount) {
      const done = this.missions.filter((m) => m.done).length;
      this.dom.missionCount.textContent = `${done}/${this.missions.length}`;
    }
  }

  _missionsSummaryHTML() {
    return this.missions
      .map(
        (m) => `<li class="mission-item ${m.done ? "is-done" : ""}">
          <div class="mission-head">
            <span class="mission-ico">${m.icon}</span>
            <span class="mission-title">${esc(m.title)}</span>
            <span class="mission-reward">${m.done ? "✓" : `${Math.min(m.progress, m.target)}/${m.target}`}</span>
          </div>
        </li>`
      )
      .join("");
  }

  _progressPersuade() {
    const mission = this.missions.find((m) => m.type === "persuade" && !m.done);
    if (!mission) return;
    mission.progress = Math.min(mission.target, mission.progress + 1);
    this._checkMissionCompletion([mission]);
    this._renderMissions();
  }

  _progressMissions(detail) {
    const touched = [];
    const c = this.customer;

    for (const m of this.missions) {
      if (m.done) continue;
      let inc = 0;
      switch (m.type) {
        case "serve":
          inc = 1;
          break;
        case "stars":
          inc = Number(detail.stars) || 0;
          break;
        case "fiveStar":
          inc = detail.stars === 5 ? 1 : 0;
          break;
        case "payout":
          inc = Number(detail.payout) || 0;
          break;
        case "smileServe":
          inc = !detail.timedOut && (Number(detail.charmBonus) || 0) > 0 ? 1 : 0;
          break;
        case "bakeOk":
          inc = !detail.timedOut && detail.bakeOk ? 1 : 0;
          break;
        case "noExtra":
          inc = !detail.timedOut && (detail.extra || []).length === 0 ? 1 : 0;
          break;
        case "cutsOk":
          inc = !detail.timedOut && detail.cutsOk ? 1 : 0;
          break;
        case "fast":
          inc = !detail.timedOut && (c?.patience || 0) >= 60 ? 1 : 0;
          break;
        case "noBurn":
          inc = !detail.timedOut && !detail.burnt ? 1 : 0;
          break;
        case "topping":
          inc = !detail.timedOut && this.pizza.countTopping(m.meta?.topping) > 0 ? 1 : 0;
          break;
        default:
          break;
      }
      if (inc > 0) {
        m.progress = Math.min(m.target, m.progress + inc);
        touched.push(m);
      }
    }

    this._checkMissionCompletion(touched);
    this._renderMissions();
  }

  _checkMissionCompletion(missions) {
    const completed = missions.filter((m) => !m.done && m.progress >= m.target);
    if (!completed.length) return;
    for (const m of completed) {
      m.done = true;
      this.money += m.rewardMoney;
      this.reputation = clamp(this.reputation + m.rewardRep, 0, 100);
      this._toast(`🎯 Görev tamam: ${m.title} · +${formatMoney(m.rewardMoney)} · +${m.rewardRep} itibar`, "success");
    }
    this.sfx.success();
    this._renderMissions();
    this._updateHUD();
    this._updateQueue();
    this._save();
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
    this._lastSaid = "";
    this._lastCmd = null;

    this.pizza.reset();
    this._orderSig = null;
    if (this._convincedTimer) {
      clearTimeout(this._convincedTimer);
      this._convincedTimer = null;
    }
    this._wasTalking = false;
    this.dom.avatar.classList.remove("is-convinced", "is-talking");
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
      orderPending: false,
      aiHistory: [],
      dialog: [],
      voice: {
        pitch: clamp(pit.pitch + rand(-0.05, 0.05), 0.5, 1.6),
        rate: clamp(pit.rate + rand(-0.04, 0.04), 0.7, 1.3),
        geminiVoice: PERSONALITY_GEMINI_VOICE[personality.id] || "Kore",
      },
    };
  }

  async _speakOrder({ repeat = false } = {}) {
    const c = this.customer;
    if (!c) return;
    const seq = ++this._aiSpeakSeq;
    if (repeat && c.orderText) {
      this._setSpeech(c.orderText);
      this._voiceLog("ai", c.orderText);
      this.voice.sayCustomer(c, c.orderText, true);
      return;
    }
    if (c.orderPending) return;
    c.orderPending = true;
    const token = this.customerToken;
    if (!c.orderText) this._setSpeech("…");
    try {
      const line = await this._aiLine("order");
      if (!line || this.customerToken !== token || this.phase !== "play" || seq !== this._aiSpeakSeq) {
        if (this.customerToken === token && this.phase === "play" && seq === this._aiSpeakSeq && !c.orderText) {
          this._setSpeech("Sipariş fişini okuyabilirsin.");
        }
        return;
      }
      c.orderText = line;
      this._setSpeech(line);
      this._voiceLog("ai", line);
      this.voice.sayCustomer(c, line, true);
    } finally {
      c.orderPending = false;
    }
  }

  _recentSaid() {
    return performance.now() - this._lastSaidAt < 15000 ? this._lastSaid : "";
  }

  _aiPayload(kind, extra = {}) {
    const c = this.customer;
    if (!c) return null;
    const o = c.order;
    return {
      kind,
      ...extra,
      customer: {
        name: c.name,
        personality: c.personalityLabel,
        personalityId: c.personalityId,
        mood: c.mood,
        patience: c.patience,
        order: o,
      },
      counter: {
        stage: this.pizza.stage,
        doughReady: this.pizza.doughReady,
        sauce: this.pizza.model.sauce.length,
        cheese: this.pizza.model.cheese.length,
        toppings: TOPPINGS.filter((t) => t.kind === "topping")
          .map((t) => ({ id: t.id, count: this.pizza.countTopping(t.id) }))
          .filter((t) => t.count > 0),
        bake: this.pizza.model.bake,
        target: BAKE[o.bake]?.target ?? 0.82,
        tolerance: 0.17 + (this.upgrades.oven || 0) * 0.075,
        cuts: this.pizza.model.cuts.length,
        requiredCuts: c.requiredCuts,
        burnt: Boolean(this.pizza.model.burnt),
      },
      player: {
        said: this._recentSaid(),
        command: this._lastCmd,
        face: { ...this.face },
        gesture: this.hand?.present ? this.hand.gesture : "none",
        smileMeter: this.smileMeter,
      },
      game: {
        day: this.day,
        money: this.money,
        reputation: this.reputation,
        served: this.servedCount,
        customersPerDay: this.customersPerDay,
        missions: this.missions.map((m) => ({ title: m.title, done: m.done })),
      },
      history: (c.aiHistory || []).slice(-5),
      dialog: (c.dialog || []).slice(-16),
    };
  }

  async _aiLine(kind, extra = {}) {
    const c = this.customer;
    if (!c) return null;
    const token = this.customerToken;
    const payload = this._aiPayload(kind, extra);
    if (!payload) return null;
    const said = String(payload.player?.said || "").trim();
    if (said) {
      c.dialog.push({ role: "user", text: said });
      if (c.dialog.length > 20) c.dialog.splice(0, c.dialog.length - 20);
    }
    this._aiInFlight++;
    try {
      const res = await this.voice.chat(payload);
      if (this.customerToken !== token) return null;
      const line = typeof res === "string" ? res : res?.say;
      const patch = res && typeof res === "object" ? res.order : null;
      if (patch && kind === "player") {
        this._applyOrderPatch(patch);
      }
      if (!line) return null;
      c.aiHistory.push(line);
      if (c.aiHistory.length > 8) c.aiHistory.shift();
      c.dialog.push({ role: "model", text: line });
      if (c.dialog.length > 20) c.dialog.splice(0, c.dialog.length - 20);
      this._updateAIBadge();
      return line;
    } finally {
      this._aiInFlight = Math.max(0, this._aiInFlight - 1);
    }
  }

  _applyOrderPatch(patch) {
    const c = this.customer;
    if (!c || !patch || typeof patch !== "object") return false;
    const o = c.order;
    let changed = false;

    if (typeof patch.sauce === "boolean" && patch.sauce !== o.sauce) {
      o.sauce = patch.sauce;
      changed = true;
    }
    if (typeof patch.cheese === "boolean" && patch.cheese !== o.cheese) {
      o.cheese = patch.cheese;
      changed = true;
    }
    if (Array.isArray(patch.toppings)) {
      const valid = [...new Set(patch.toppings.filter((id) => TOPPING_MAP[id]?.kind === "topping"))].slice(0, 5);
      if (valid.join("|") !== o.toppings.join("|")) {
        o.toppings = valid;
        changed = true;
      }
    }
    if (patch.bake && BAKE[patch.bake] && patch.bake !== o.bake) {
      o.bake = patch.bake;
      changed = true;
    }
    if (Number.isFinite(Number(patch.slices))) {
      let s = Math.round(Number(patch.slices));
      if (s % 2) s += 1;
      s = clamp(s, 4, 16);
      if (s !== o.slices) {
        o.slices = s;
        c.requiredCuts = s / 2;
        changed = true;
      }
    }

    if (!changed) return false;
    this._orderSig = null;
    this._updateCustomerUI();
    this._renderOrderList(true);
    this.dom.avatar.classList.remove("is-convinced");
    void this.dom.avatar.offsetWidth;
    this.dom.avatar.classList.add("is-convinced");
    if (this._convincedTimer) clearTimeout(this._convincedTimer);
    this._convincedTimer = setTimeout(() => {
      this.dom.avatar.classList.remove("is-convinced");
      this._convincedTimer = null;
    }, 2200);
    this.sfx?.click?.();
    this._toast("📝 Müşteri siparişini güncelledi!", "info");
    this._progressPersuade();
    return true;
  }

  async _aiSay(kind, { extra = {}, thinking = false, forceSpeak = false } = {}) {
    const c = this.customer;
    if (!c) return null;
    const token = this.customerToken;
    const seq = ++this._aiSpeakSeq;
    if (thinking) this._setSpeech("…");
    const line = await this._aiLine(kind, extra);
    if (!line || this.customerToken !== token || this.phase !== "play" || seq !== this._aiSpeakSeq) {
      return null;
    }
    this._setSpeech(line);
    this._voiceLog("ai", line);
    if (forceSpeak || !this.voice.speaking) this.voice.sayCustomer(c, line, forceSpeak);
    return line;
  }

  _requestResultLine(detail, kind) {
    const c = this.customer;
    if (!c) return;
    const token = this.customerToken;
    const result = {
      stars: detail.stars,
      payout: detail.payout,
      missing: detail.missing,
      extra: detail.extra,
      burnt: detail.burnt,
      bakeOk: detail.bakeOk,
      cuts: detail.cuts,
      cutsReq: detail.cutsReq,
      slices: c.order.slices,
      timedOut: detail.timedOut,
    };
    this._aiLine(kind, { result }).then((line) => {
      if (this.customerToken !== token) return;
      if (!line) {
        const el = $("result-line");
        if (el) el.textContent = "“…”";
        return;
      }
      detail.line = line;
      const el = $("result-line");
      if (el) el.textContent = `“${line}”`;
      this.voice.sayCustomer(c, line, true);
      this._voiceLog("ai", line);
    });
  }

  _hashString(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  _customerCharacterHTML(c) {
    const seed = this._hashString(`${c?.name || "musteri"}|${c?.personalityId || ""}|${c?.avatar || ""}`);
    const pick = (arr, salt) => arr[(seed + salt * 7919) % arr.length];
    const skins = [
      { skin: "#f2c39a", shade: "#d79b6d" },
      { skin: "#e2a878", shade: "#be8053" },
      { skin: "#c98b5c", shade: "#a26a42" },
      { skin: "#f6d2b4", shade: "#d9a988" },
      { skin: "#9a6444", shade: "#7a4a30" },
    ];
    const hairColors = ["#2f1c14", "#4a2c1a", "#7a4a25", "#1b1310", "#b56a2c", "#5a3a2a"];
    const shirtColors = ["#4f7fa8", "#c5543f", "#6c8f4f", "#d79a3e", "#8a5fa8", "#3d8b83", "#b85a7c"];
    const accentColors = ["#f2c14e", "#e86a3a", "#7bbf7a", "#f3e3c2", "#c3a6ff"];
    const sk = pick(skins, 1);
    const hairColor = pick(hairColors, 2);
    const shirt = pick(shirtColors, 3);
    const accent = pick(accentColors, 4);
    const hairStyle = pick(["short", "bun", "long", "curly", "cap", "beanie"], 5);
    const collar = pick(["apron", "scarf", "plain"], 6);
    const glasses = pick([false, true, false, true], 7);
    const freckles = pick([false, true, false], 8);

    const capHair = `<path d="M43 78 C41 48 59 30 80 30 C102 30 120 48 117 78 C108 62 96 54 80 54 C64 54 52 62 43 78 Z" fill="${hairColor}" stroke="#2b170e" stroke-width="4" stroke-linejoin="round"/>`;
    let hairSvg = capHair;
    if (hairStyle === "bun") {
      hairSvg = `<circle cx="80" cy="22" r="15" fill="${hairColor}" stroke="#2b170e" stroke-width="4"/>${capHair}`;
    } else if (hairStyle === "long") {
      hairSvg = `${capHair}
        <path d="M44 76 C35 96 37 118 46 133 L60 127 C53 112 51 94 55 78 Z" fill="${hairColor}" stroke="#2b170e" stroke-width="4" stroke-linejoin="round"/>
        <path d="M116 76 C125 96 123 118 114 133 L100 127 C107 112 109 94 105 78 Z" fill="${hairColor}" stroke="#2b170e" stroke-width="4" stroke-linejoin="round"/>`;
    } else if (hairStyle === "curly") {
      hairSvg = `<g fill="${hairColor}" stroke="#2b170e" stroke-width="4"><circle cx="58" cy="44" r="14"/><circle cx="80" cy="35" r="16"/><circle cx="102" cy="44" r="14"/><circle cx="47" cy="64" r="11"/><circle cx="113" cy="64" r="11"/></g>`;
    } else if (hairStyle === "cap") {
      hairSvg = `${capHair}
        <path d="M50 55 C53 32 68 23 84 25 C102 27 114 42 112 57 Z" fill="${accent}" stroke="#2b170e" stroke-width="4" stroke-linejoin="round"/>
        <path d="M102 55 Q130 55 138 66 Q122 70 96 64 Z" fill="${accent}" stroke="#2b170e" stroke-width="4" stroke-linejoin="round"/>
        <circle cx="82" cy="25" r="4" fill="#fff5e0" stroke="#2b170e" stroke-width="2"/>`;
    } else if (hairStyle === "beanie") {
      hairSvg = `<path d="M45 68 C46 38 64 26 80 26 C98 26 115 38 116 68 Z" fill="${accent}" stroke="#2b170e" stroke-width="4" stroke-linejoin="round"/>
        <rect x="42" y="62" width="76" height="16" rx="8" fill="#f7e8c9" stroke="#2b170e" stroke-width="4"/>
        <circle cx="80" cy="20" r="10" fill="#f7e8c9" stroke="#2b170e" stroke-width="4"/>`;
    }

    let collarSvg = `<path d="M68 143 Q80 154 92 143" fill="none" stroke="rgba(255,255,255,.28)" stroke-width="4" stroke-linecap="round"/>`;
    if (collar === "apron") {
      collarSvg = `<path d="M58 152 H102 L109 210 H51 Z" fill="#f3e3c2" stroke="#2f1a10" stroke-width="3" stroke-linejoin="round"/>
        <path d="M58 152 L52 142 M102 152 L108 142" fill="none" stroke="#2f1a10" stroke-width="3" stroke-linecap="round"/>
        <rect x="70" y="178" width="20" height="14" rx="4" fill="none" stroke="#b59064" stroke-width="2.5"/>`;
    } else if (collar === "scarf") {
      collarSvg = `<path d="M62 144 Q80 160 98 144 L94 160 Q80 170 66 160 Z" fill="${accent}" stroke="#2f1a10" stroke-width="3" stroke-linejoin="round"/>`;
    }

    const glassesSvg = glasses
      ? `<g fill="none" stroke="#2f1a10" stroke-width="2.6"><circle cx="65" cy="82" r="12"/><circle cx="95" cy="82" r="12"/><path d="M77 82 Q80 79 83 82"/><path d="M53 78 L44 74 M107 78 L116 74"/></g>`
      : "";
    const frecklesSvg = freckles
      ? `<g fill="${sk.shade}" opacity=".8"><circle cx="58" cy="96" r="1.7"/><circle cx="63" cy="99" r="1.5"/><circle cx="102" cy="96" r="1.7"/><circle cx="97" cy="99" r="1.5"/></g>`
      : "";

    return `<svg class="char-svg" viewBox="0 0 160 210" role="img" aria-label="Müşteri karakteri">
      <ellipse cx="80" cy="204" rx="52" ry="7" fill="rgba(30,14,7,.22)"/>
      <rect x="70" y="116" width="20" height="30" rx="8" fill="${sk.shade}" stroke="#2f1a10" stroke-width="3"/>
      <path d="M30 210 C30 166 46 140 80 140 C114 140 130 166 130 210 Z" fill="${shirt}" stroke="#2f1a10" stroke-width="4" stroke-linejoin="round"/>
      ${collarSvg}
      <circle cx="44" cy="84" r="8" fill="${sk.skin}" stroke="#2f1a10" stroke-width="3"/>
      <circle cx="116" cy="84" r="8" fill="${sk.skin}" stroke="#2f1a10" stroke-width="3"/>
      <ellipse cx="80" cy="82" rx="37" ry="40" fill="${sk.skin}" stroke="#2f1a10" stroke-width="4"/>
      ${hairSvg}
      <path d="M55 69 Q65 65 73 69" fill="none" stroke="#3a2216" stroke-width="3" stroke-linecap="round"/>
      <path d="M87 69 Q95 65 105 69" fill="none" stroke="#3a2216" stroke-width="3" stroke-linecap="round"/>
      <g class="char-eye"><ellipse cx="65" cy="82" rx="8" ry="9.5" fill="#fffdf5" stroke="#2f1a10" stroke-width="2.6"/><circle cx="66.5" cy="83" r="4.2" fill="#2a1a12"/><circle cx="68" cy="81.5" r="1.5" fill="#fff"/></g>
      <g class="char-eye"><ellipse cx="95" cy="82" rx="8" ry="9.5" fill="#fffdf5" stroke="#2f1a10" stroke-width="2.6"/><circle cx="96.5" cy="83" r="4.2" fill="#2a1a12"/><circle cx="98" cy="81.5" r="1.5" fill="#fff"/></g>
      ${glassesSvg}
      <path d="M80 86 Q76 94 82 96" fill="none" stroke="${sk.shade}" stroke-width="2.6" stroke-linecap="round"/>
      ${frecklesSvg}
      <g class="char-mouth mouth-happy"><path d="M64 102 Q80 122 96 102 Q80 111 64 102 Z" fill="#6b2e22" stroke="#2f1a10" stroke-width="3" stroke-linejoin="round"/></g>
      <g class="char-mouth mouth-neutral"><path d="M68 106 Q80 112 92 106" fill="none" stroke="#2f1a10" stroke-width="3.5" stroke-linecap="round"/></g>
      <g class="char-mouth mouth-impatient"><path d="M65 108 Q73 100 80 108 Q87 116 95 106" fill="none" stroke="#2f1a10" stroke-width="3.5" stroke-linecap="round"/></g>
      <g class="char-mouth mouth-angry"><path d="M65 113 Q80 99 95 113" fill="none" stroke="#2f1a10" stroke-width="4" stroke-linecap="round"/></g>
      <g class="char-sparkle" fill="#ffe08a" stroke="#c07a2a" stroke-width="1.6" stroke-linejoin="round">
        <path d="M22 36 l3.5 8.5 8.5 3.5 -8.5 3.5 -3.5 8.5 -3.5 -8.5 -8.5 -3.5 8.5 -3.5z"/>
        <path d="M138 62 l2.8 6.8 6.8 2.8 -6.8 2.8 -2.8 6.8 -2.8 -6.8 -6.8 -2.8 6.8 -2.8z"/>
      </g>
    </svg>`;
  }

  _updateCustomerUI() {
    const c = this.customer;
    if (!c) return;
    this.dom.avatar.innerHTML = this._customerCharacterHTML(c);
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
    const frameTime = 1 / RENDER_FPS;
    const tick = (ts) => {
      const dt = this._lastTs ? Math.min(0.05, (ts - this._lastTs) / 1000) : 0.016;
      this._lastTs = ts;
      this.update(dt);

      // Sabit 60 FPS yerine sadece gerektiğinde ve mobilde 30 FPS çiz.
      this._renderAccum += dt;
      if (this._renderAccum >= frameTime) {
        this._renderAccum = 0;
        if (this.pizza.animating || this.pizza.needsRender) this.pizza.render(ts);
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  update(dt) {
    this.pizza.update(dt);

    this._uiTimer += dt;
    const uiDue = this._uiTimer >= UI_INTERVAL;
    if (uiDue) this._uiTimer = 0;

    // Gülümseme enerjisi (sayısal olarak her karede, çizim seyrek).
    const mouth = this.vision.running && this.face.present ? this.face.smile : 0;
    if (mouth > 0.3) {
      this.smileMeter = clamp(this.smileMeter + mouth * 24 * dt, 0, 100);
    } else {
      this.smileMeter = clamp(this.smileMeter - 7 * dt, 0, 100);
    }
    if (uiDue) {
      this.dom.hudSmile.style.width = `${this.smileMeter}%`;
      this.dom.smileFill.style.width = `${Math.round((this.face.present ? this.face.smile : 0) * 100)}%`;
      const talking = Boolean(this.voice?.speaking);
      if (talking !== this._wasTalking) {
        this._wasTalking = talking;
        this.dom.avatar.classList.toggle("is-talking", talking);
      }
    }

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
      if (uiDue) {
        this.dom.patienceFill.style.width = `${c.patience}%`;
        this.dom.patienceText.textContent = `%${Math.round(c.patience)}`;
        this.dom.patienceFill.classList.toggle("is-low", c.patience < 30);
      }

      if (c.patience < 34 && !this._warned && !this.voice.speaking && this._aiInFlight === 0) {
        this._warned = true;
        this._aiSay("patience");
      }

      // Kamera mimiklerine müşteri tepkisi
      this._reactToPlayerFace(c, dt);

      // Rastgele gevezelik
      this._ambientTimer -= dt;
      if (this._ambientTimer <= 0) {
        this._ambientTimer = rand(14, 24);
        if (!this.voice.speaking && this._aiInFlight === 0) {
          this._aiSay("ambient");
        }
      }

      // Sipariş kontrol listesini canlı tut (sadece ihtiyaç olduğunda DOM'a dokun).
      if (uiDue) this._renderOrderList();

      if (c.patience <= 0) {
        this._customerTimeout();
        return;
      }
    }

    // Fırın zaman aşımı
    if (stage === "bake") {
      if (uiDue) this._updateBakeOverlay();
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

    const ready = !this.voice.speaking && this._aiInFlight === 0;
    if (ready && this.face.smile > 0.62 && !this._smileThanked && now > this._frownCooldown) {
      this._smileThanked = true;
      this._frownCooldown = now + 14000;
      this._aiSay("face", { extra: { trigger: "smile" } });
    } else if (ready && (this.face.surprise || 0) > 0.6 && now > this._frownCooldown) {
      this._frownCooldown = now + 18000;
      this._aiSay("face", { extra: { trigger: "surprise" } });
    } else if (ready && this.face.frown > 0.55 && now > this._frownCooldown) {
      this._frownCooldown = now + 16000;
      this._aiSay("face", { extra: { trigger: "frown" } });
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
    this.dom.screenGame.classList.toggle("is-baking", stage === "bake");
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

    detail.line = "…";

    this._updateHUD();
    this._updateQueue();
    this._progressMissions(detail);
    this._save();

    if (detail.stars >= 4) this.sfx.success();
    else if (detail.stars <= 2) this.sfx.fail();
    else this.sfx.coin();

    this._showResult(detail);
    this._requestResultLine(detail, "reaction");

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

    const sauceOk = o.sauce ? m.sauce.length > 0 : m.sauce.length === 0;
    if (sauceOk) points += 10;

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
    const detail = {
      stars: 0,
      score: 0,
      payout: 0,
      charmBonus: 0,
      repDelta: -8,
      timedOut: true,
      line: "…",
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
    this._progressMissions(detail);
    this._save();
    this._showResult(detail);
    this._requestResultLine(detail, "timeout");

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
        <div class="customer-avatar result-avatar ${`mood--${c.mood}`}">${this._customerCharacterHTML(c)}</div>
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
      <h3 class="shop-title">🎯 Günün Görevleri <span class="pill">${this.missions.filter((m) => m.done).length}/${this.missions.length}</span></h3>
      <ul class="mission-list mission-list--summary">${this._missionsSummaryHTML()}</ul>
      <p class="settings-note">Yarın yeni görevler seni bekliyor. Tamamlanan görev ödülleri kasaya ve itibara eklendi.</p>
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
    this._aiSpeakSeq++;
    this.customerToken++;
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
          <strong>🎙️ Sesli Sohbet</strong>
          <p>Mikrofonu aç ve konuş: “sos”, “mantar”, “fırına ver”, “dilimle”, “servis et”. Müşteri siparişini sesli okur, seninle gerçekten sohbet eder. Müşteri konuşurken mikrofon otomatik susar; sen söze başlayınca müşteriyi kesebilirsin.</p>
        </div>
        <div class="howto-box">
          <strong>🤖 AI & İkna</strong>
          <p>Ayarlardan kendi Gemini anahtarını girersen müşteri gerçek bir AI olur; yoksa dahili yaratıcı beyin çalışır. Mikrofonla ikna edebilirsin: “Sucuğumuz çok taze, sucuklu yapalım mı?” dersen belki siparişini değiştirir. Yüz ifaden, el jestlerin ve tezgâhın durumu da tepkilere yansır.</p>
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
    const html = `
      <div class="modal-head">
        <h2>Ses Ayarları</h2>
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
        <label class="field-row">
          <span>Ses motoru</span>
          <select id="set-tts-engine">
            ${TTS_ENGINES.map((e) => `<option value="${e.id}" ${this.settings.ttsEngine === e.id ? "selected" : ""}>${esc(e.label)}</option>`).join("")}
          </select>
        </label>
        <label class="field-row">
          <span>Gemini ses tonu</span>
          <select id="set-gemini-voice">
            <option value="auto" ${this.settings.geminiVoice === "auto" ? "selected" : ""}>Otomatik (kişiliğe göre)</option>
            ${GEMINI_VOICES.map((v) => `<option value="${v.id}" ${this.settings.geminiVoice === v.id ? "selected" : ""}>${esc(v.label)}</option>`).join("")}
          </select>
        </label>
        <label class="switch-row">
          <span>Oyuncu söze girince müşteriyi sustur (barge-in)</span>
          <input type="checkbox" id="set-barge-in" ${this.settings.bargeIn !== false ? "checked" : ""} />
        </label>
        <p class="settings-note">Gemini anahtarı varsa doğal ses üretilir; olmazsa tarayıcı sesi kullanılır. Türkçe ses yoksa tarayıcı varsayılan sesi devreye girer. Chrome/Edge önerilir.</p>
      </div>

      <div class="settings-group">
        <h3>🤖 Müşteri AI</h3>
        <p class="settings-note">
          Gerçek, dinamik diyalog için kendi Google Gemini anahtarını gir. Anahtar yalnızca bu tarayıcıda saklanır ve
          doğrudan Google'a gönderilir; GitHub'a veya bir sunucuya yüklenmez. Anahtar yoksa oyun dahili yaratıcı
          beyinle çalışmaya devam eder.
        </p>
        <label class="field-row">
          <span>Gemini API anahtarı</span>
          <input type="password" id="set-gemini-key" value="${esc(this.settings.geminiKey || "")}" placeholder="AIza... (isteğe bağlı)" autocomplete="off" spellcheck="false" />
        </label>
        <label class="field-row">
          <span>Model</span>
          <select id="set-ai-model">
            <option value="auto" ${this.settings.aiModel === "auto" ? "selected" : ""}>Otomatik (anahtarındaki en iyi model)</option>
            <option value="gemini-3.5-flash-lite" ${this.settings.aiModel === "gemini-3.5-flash-lite" ? "selected" : ""}>Gemini 3.5 Flash Lite</option>
            <option value="gemini-3.1-flash-lite" ${this.settings.aiModel === "gemini-3.1-flash-lite" ? "selected" : ""}>Gemini 3.1 Flash Lite</option>
            <option value="gemini-2.5-flash-lite" ${this.settings.aiModel === "gemini-2.5-flash-lite" ? "selected" : ""}>Gemini 2.5 Flash Lite</option>
            <option value="gemini-3.5-flash" ${this.settings.aiModel === "gemini-3.5-flash" ? "selected" : ""}>Gemini 3.5 Flash (daha güçlü)</option>
          </select>
        </label>
        <label class="field-row">
          <span>Proxy adresi (isteğe bağlı)</span>
          <input type="url" id="set-ai-proxy" value="${esc(this.settings.aiProxy || "")}" placeholder="https://... (anahtarı sunucuda saklamak için)" autocomplete="off" spellcheck="false" />
        </label>
        <p class="settings-note">
          Anahtarını paylaşmak istersen bir Cloudflare Worker proxy adresi ekleyebilirsin; oyun önce proxy'yi dener.
        </p>
        <div class="settings-actions">
          <button class="btn btn--ghost btn--sm" id="btn-test-ai">AI'yı Test Et</button>
          <span id="ai-test-result" class="status-line"></span>
        </div>
      </div>

      <div class="settings-group">
        <h3>🛠️ Geliştirici</h3>
        <label class="switch-row">
          <span>Teknik sensör panelini göster (test modu)</span>
          <input type="checkbox" id="set-show-tech" ${this.settings.showTech ? "checked" : ""} />
        </label>
        <p class="settings-note">El, jest, mimik ve ses kayıtlarını canlı görmek için aç. Normal oyunda kapalı kalır.</p>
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
    return {
      tts: $("set-tts").checked,
      sfx: $("set-sfx").checked,
      voiceURI: $("set-voice").value,
      ttsEngine: $("set-tts-engine").value,
      geminiVoice: $("set-gemini-voice").value,
      bargeIn: $("set-barge-in").checked,
      geminiKey: $("set-gemini-key").value.trim(),
      aiModel: $("set-ai-model").value,
      aiProxy: $("set-ai-proxy").value.trim(),
      showTech: $("set-show-tech").checked,
    };
  }

  _saveSettings() {
    const next = this._readSettingsForm();
    const discoveryChanged =
      next.geminiKey !== this.settings.geminiKey ||
      next.aiProxy !== this.settings.aiProxy ||
      next.aiModel !== this.settings.aiModel;
    this.settings = { ...this.settings, ...next };
    this.voice.settings = this.settings;
    this.voice.refreshVoice();
    this.voice.resetTtsFallback();
    this.ai.settings = this.settings;
    if (discoveryChanged) this.ai.resetDiscovery();
    this.sfx.setMuted(this.settings.sfx === false);
    if (!this.settings.tts) this.voice.stopSpeaking();
    saveJSON(GAME.settingsKey, this.settings);
    this._updateTtsButton();
    this._updateAIBadge();
    this._updateVoiceEngineUI();
    this._applyTechVisibility();
    if (this.ai.hasKey) this.ai.listModels({ force: true }).catch(() => {});
    this._toast("Ayarlar kaydedildi.", "success");
    this.closeModal();
  }

  async _testAI() {
    const el = $("ai-test-result");
    if (el) {
      el.textContent = "Kontrol ediliyor...";
      el.classList.remove("is-good");
    }
    const key = $("set-gemini-key")?.value.trim() ?? this.settings.geminiKey;
    const model = $("set-ai-model")?.value || this.settings.aiModel;
    const proxy = $("set-ai-proxy")?.value.trim() ?? this.settings.aiProxy;
    if (!proxy && key.length < 20) {
      if (el) el.textContent = "ℹ️ Anahtar yok — dahili yaratıcı beyin kullanılıyor (sorun değil).";
      return;
    }
    const probe = new AIBrain({ settings: { ...this.settings, geminiKey: key, aiModel: model, aiProxy: proxy } });
    const res = await probe.ping();
    if (!el) return;
    const remote = res.mode === "gemini" || res.mode === "proxy";
    if (res.ok && remote) {
      el.textContent = `✓ Hazır: ${probe.modeLabel}${probe.model ? ` · ${probe.model}` : ""}`;
      el.classList.add("is-good");
    } else {
      const reason = remote ? res.reason : probe.lastError || "Gemini'ye ulaşılamadı; yerel beyin devrede.";
      el.textContent = `✕ Bağlanamadı: ${String(reason || "bilinmeyen hata").slice(0, 110)}`;
      el.classList.remove("is-good");
    }
  }

  _updateAIBadge() {
    const el = this.dom.aiBadge;
    if (!el) return;
    const online = this.ai.online;
    el.textContent = online ? (this.settings.aiProxy ? "AI · Proxy" : "AI · Gemini") : "AI · Yerel";
    el.classList.toggle("is-online", online);
    el.title = online
      ? `${this.ai.modeLabel} — model: ${this.ai.activeModel || this.settings.aiModel} — ses: ${this.voice.ttsEngineLabel}`
      : "Anahtar yok; dahili yaratıcı beyin çalışıyor. Ayarlardan Gemini anahtarı ekleyebilirsin.";
  }

  _applyTechVisibility() {
    document.body.classList.toggle("show-tech", Boolean(this.settings.showTech));
  }

  _updateVoiceEngineUI() {
    const el = this.dom.voiceEngine;
    if (!el) return;
    const label = this.voice.ttsEngineLabel;
    el.textContent = label;
    el.classList.toggle("is-gemini", this.voice.ttsEngineMode === "gemini");
  }

  _updateTtsButton() {
    const on = this.settings.tts !== false;
    const natural = on && this.voice.ttsEngineMode === "gemini";
    this.dom.btnTts.textContent = on ? (natural ? "🔊 Doğal Ses" : "🔊 Müşteri Sesi") : "🔇 Müşteri Sesi";
    this.dom.btnTts.classList.toggle("is-off", !on);
    this.dom.btnTts.title = on
      ? `Ses motoru: ${this.voice.ttsEngineLabel}`
      : "Müşteri sesi kapalı";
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
      if (this.vision.error) {
        this._toast(
          "Kamera açılamadı. Tarayıcı izinlerini ve HTTPS bağlantısını kontrol et. " + (this.vision.error?.message || ""),
          "error"
        );
      }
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
      this.dom.faceStatus.textContent = "—";
      this.dom.smileFill.style.width = "0%";
      this.dom.surpriseFill.style.width = "0%";
      this._updateCamUI();
    } else if (state === "error") {
      this.dom.btnCam.textContent = "Kamerayı Aç";
      this.dom.camOff.classList.remove("hidden");
      this.dom.camOff.textContent = "Kamera açılamadı";
      this.dom.camBadge.classList.add("hidden");
      this.dom.handStatus.textContent = "—";
      this.dom.gestureStatus.textContent = "—";
      this.dom.faceStatus.textContent = "—";
      this.dom.smileFill.style.width = "0%";
      this.dom.surpriseFill.style.width = "0%";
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
    this.dom.micWave?.classList.toggle("is-listening", on);
    this._updateVoiceEngineUI();
  }

  _onHand(hand) {
    this.hand = hand;
    const now = performance.now();
    if (now - this._handUiAt >= STATUS_INTERVAL) {
      this._handUiAt = now;
      this.dom.handStatus.textContent = hand.present ? (hand.pinch ? "Pinch ✊" : "Algılandı") : "—";
      this.dom.gestureStatus.textContent = hand.present ? GESTURE_LABELS[hand.gesture] || "—" : "—";
    }

    const modalOpen = Boolean(this.dom.modalRoot.querySelector(".modal"));
    const active = this.vision.running && this.phase === "play" && this.customer && !modalOpen;
    if (!active || !hand.present) {
      if (this._prevPinch) {
        this.pizza.endAt();
        this._prevPinch = false;
      }
      this.pizza.handCursor = null;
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

    if (hand.gesture === "thumbsUp" && this._prevGesture !== "thumbsUp" && now > this._gestureCooldown) {
      this._gestureCooldown = now + 1200;
      this.sfx.toggleOn();
      this.triggerPrimaryAction();
    } else if (hand.gesture === "wave" && this._prevGesture !== "wave" && now > this._gestureCooldown) {
      this._gestureCooldown = now + 2600;
      if (this.customer) {
        this._speakOrder({ repeat: true });
        this._toast("👋 El sallama algılandı — sipariş tekrarlandı.", "info");
      }
    }
    this._prevGesture = hand.gesture;
  }

  _onFace(face) {
    this.face = face;
    const now = performance.now();
    if (now - this._faceUiAt < STATUS_INTERVAL) return;
    this._faceUiAt = now;

    if (!face.present) {
      if (this.dom.faceStatus) this.dom.faceStatus.textContent = "—";
      this.dom.smileFill.style.width = "0%";
      if (this.dom.surpriseFill) this.dom.surpriseFill.style.width = "0%";
      return;
    }
    this.dom.smileFill.style.width = `${Math.round(face.smile * 100)}%`;
    if (this.dom.surpriseFill) this.dom.surpriseFill.style.width = `${Math.round((face.surprise || 0) * 100)}%`;
    if (this.dom.faceStatus) {
      const map = {
        happy: "😄 Mutlu",
        surprised: "😮 Şaşkın",
        angry: "😠 Gergin",
        sad: "🙁 Üzgün",
        neutral: "😐 Sakin",
      };
      this.dom.faceStatus.textContent = map[face.emotion] || "—";
    }
  }

  /* ===================== SES KOMUTLARI ===================== */

  _handleVoiceCommand(cmd, text) {
    if (this.dom.voiceInterim) this.dom.voiceInterim.textContent = "";
    this._voiceLog("you", text);
    this._lastSaid = text;
    this._lastSaidAt = performance.now();
    this._lastCmd = cmd || null;

    if (!cmd) {
      this._aiPlayerReply(text, null);
      return;
    }

    let reply = true;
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
      this._aiPlayerReply(text, cmd);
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
        if (this.pizza.stage === "cut") {
          this.serve();
          reply = false;
        }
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
        reply = false;
        break;
      case "repeat":
        this._speakOrder({ repeat: true });
        reply = false;
        break;
      default:
        break;
    }

    if (reply) this._aiPlayerReply(text, cmd);
  }

  _aiPlayerReply(text, cmd) {
    if (this.phase !== "play" || !this.customer || this.customer.orderPending) return;
    const now = performance.now();
    if (now < this._playerReplyCooldown) return;
    // Doğal sohbet akışı için kısa bekleme; müşteri aynı anda konuşuyorsa kesilir.
    this._playerReplyCooldown = now + 900;
    this._aiSay("player", { extra: { said: text, command: cmd }, forceSpeak: true });
  }

  _onKeyDown(e) {
    if (["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
    const key = e.key.toLowerCase();
    const modalOpen = Boolean(this.dom.modalRoot.querySelector(".modal"));
    if (modalOpen && key !== "escape") return;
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
      seed: this.seed,
      missions: this.missions,
      missionsDay: this.missionsDay,
    });
  }
}
