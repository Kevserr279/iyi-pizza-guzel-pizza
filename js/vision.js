// MediaPipe Tasks Vision ile el ve yüz(mimik) algılama.
// CDN'den yüklenir; internet yoksa kamera özelliği nazikçe devre dışı kalır.
//
// v2: yüz ifadeleri (gülümseme, kaş çatma, şaşkınlık, ağız açıklığı, duygu),
// yumuşatılmış el imleci ve daha verimli algılama döngüsü.

const VISION_VERSION = "0.10.14";
const CDN_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VISION_VERSION}`;
const HAND_MODEL =
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const FACE_MODEL =
  "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task";

const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

const d2 = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (v) => Math.min(1, Math.max(0, v));

const emptyHand = () => ({ present: false, x: 0.5, y: 0.5, pinch: false, gesture: "none" });
const emptyFace = () => ({
  present: false,
  smile: 0,
  frown: 0,
  mouthOpen: 0,
  surprise: 0,
  browUp: 0,
  eyeWide: 0,
  emotion: "neutral",
  confidence: 0,
});

export class VisionManager {
  constructor({ video, overlay, onHand, onFace, onStatus }) {
    this.video = video;
    this.overlay = overlay;
    this.octx = overlay ? overlay.getContext("2d") : null;
    this.onHand = onHand || (() => {});
    this.onFace = onFace || (() => {});
    this.onStatus = onStatus || (() => {});

    this.running = false;
    this.starting = false;
    this.error = null;
    this.stream = null;
    this._generation = 0;

    // Telefon/düşük güç: daha düşük çözünürlük ve daha seyrek algılama.
    const coarse = typeof window !== "undefined" && window.matchMedia?.("(pointer: coarse)")?.matches;
    const cores = typeof navigator !== "undefined" ? navigator.hardwareConcurrency || 8 : 8;
    this.lowPower = Boolean(coarse || cores <= 4 || (typeof window !== "undefined" && window.innerWidth < 820));
    this._handInterval = this.lowPower ? 85 : 50;
    this._faceInterval = this.lowPower ? 130 : 75;
    this._overlayInterval = this.lowPower ? 85 : 40;

    this.handLandmarker = null;
    this.faceLandmarker = null;
    this._modelsPromise = null;

    this.hand = emptyHand();
    this.face = emptyFace();

    this._lastDetect = 0;
    this._lastFace = 0;
    this._lastOverlay = 0;
    this._raf = null;
    this._lastVideoTime = -1;
    this._palmHistory = [];
    this._cursorX = 0.5;
    this._cursorY = 0.5;
    this._smooth = { smile: 0, frown: 0, surprise: 0, mouthOpen: 0, browUp: 0, eyeWide: 0 };
    this._emotion = "neutral";
    this._emotionCandidate = "neutral";
    this._emotionStreak = 0;
  }

  get enabled() {
    return this.running;
  }

  setStatus(state, detail = "") {
    this.onStatus(state, detail);
  }

  async enable() {
    if (this.running || this.starting) return this.running;
    const gen = ++this._generation;
    this.starting = true;
    this.error = null;
    this.setStatus("loading");

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Bu tarayıcı kamera erişimini desteklemiyor.");
      }
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: "user",
          width: { ideal: this.lowPower ? 480 : 640 },
          height: { ideal: this.lowPower ? 360 : 480 },
          frameRate: { ideal: this.lowPower ? 20 : 30, max: this.lowPower ? 24 : 30 },
        },
        audio: false,
      });
      if (gen !== this._generation) {
        stream.getTracks().forEach((t) => t.stop());
        return false;
      }
      this.stream = stream;
      this.video.srcObject = this.stream;
      await this.video.play().catch(() => {});
      await this._loadModels();
      if (gen !== this._generation) {
        stream.getTracks().forEach((t) => t.stop());
        if (this.stream === stream) this.stream = null;
        if (this.video.srcObject === stream) this.video.srcObject = null;
        return false;
      }
      this.running = true;
      this.starting = false;
      this.setStatus("on");
      this._loop();
      return true;
    } catch (err) {
      if (gen !== this._generation) return false;
      this.starting = false;
      this.error = err;
      this.setStatus("error", err?.message || String(err));
      this.disable();
      return false;
    }
  }

  _loadModels() {
    if (!this._modelsPromise) {
      this._modelsPromise = this._doLoadModels().finally(() => {
        this._modelsPromise = null;
      });
    }
    return this._modelsPromise;
  }

  async _doLoadModels() {
    const { FilesetResolver, HandLandmarker, FaceLandmarker } = await import(
      `${CDN_BASE}/vision_bundle.mjs`
    );
    const fileset = await FilesetResolver.forVisionTasks(`${CDN_BASE}/wasm`);
    const jobs = [];

    if (!this.handLandmarker) {
      jobs.push(
        this._createWithFallback((delegate) =>
          HandLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: HAND_MODEL, delegate },
            numHands: 1,
            runningMode: "VIDEO",
            minHandDetectionConfidence: 0.5,
            minTrackingConfidence: 0.5,
          })
        ).then((instance) => {
          this.handLandmarker = instance;
        })
      );
    }
    if (!this.faceLandmarker) {
      jobs.push(
        this._createWithFallback((delegate) =>
          FaceLandmarker.createFromOptions(fileset, {
            baseOptions: { modelAssetPath: FACE_MODEL, delegate },
            numFaces: 1,
            runningMode: "VIDEO",
            outputFaceBlendshapes: true,
            outputFacialTransformationMatrixes: false,
            minFaceDetectionConfidence: 0.5,
            minFacePresenceConfidence: 0.5,
            minTrackingConfidence: 0.5,
          })
        ).then((instance) => {
          this.faceLandmarker = instance;
        })
      );
    }
    const results = await Promise.allSettled(jobs);
    if (!this.handLandmarker && !this.faceLandmarker) {
      const first = results.find((r) => r.status === "rejected");
      throw first?.reason || new Error("Görüntü modelleri yüklenemedi.");
    }
    if (results.some((r) => r.status === "rejected")) {
      console.warn("Bazı görüntü modelleri yüklenemedi; diğerleriyle devam ediliyor.");
    }
  }

  async _createWithFallback(factory) {
    try {
      return await factory("GPU");
    } catch {
      return await factory("CPU");
    }
  }

  disable() {
    this._generation++;
    this.running = false;
    this.starting = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.video) this.video.srcObject = null;
    this.hand = emptyHand();
    this.face = emptyFace();
    this._cursorX = 0.5;
    this._cursorY = 0.5;
    this._palmHistory = [];
    this._smooth = { smile: 0, frown: 0, surprise: 0, mouthOpen: 0, browUp: 0, eyeWide: 0 };
    this._emotion = "neutral";
    this._emotionStreak = 0;
    this.onHand(this.hand);
    this.onFace(this.face);
    if (this.octx) this.octx.clearRect(0, 0, this.overlay.width, this.overlay.height);
    this.setStatus("off");
  }

  toggle() {
    if (this.running || this.starting) {
      this.disable();
      return Promise.resolve(false);
    }
    return this.enable();
  }

  _loop() {
    if (!this.running) return;
    this._raf = requestAnimationFrame(() => this._loop());
    if (document.hidden) return;
    const now = performance.now();
    if (!this.video || this.video.readyState < 2) return;

    try {
      if (this.handLandmarker && now - this._lastDetect >= this._handInterval) {
        this._lastDetect = now;
        if (this.video.currentTime !== this._lastVideoTime) {
          this._lastVideoTime = this.video.currentTime;
          this._detectHand(now);
        }
      }
      if (this.faceLandmarker && now - this._lastFace >= this._faceInterval) {
        this._lastFace = now;
        this._detectFace(now);
      }
      if (now - this._lastOverlay >= this._overlayInterval) {
        this._lastOverlay = now;
        this._drawOverlay();
      }
    } catch (err) {
      // Tek karelik hata tüm döngüyü durdurmasın.
      console.warn("Vision detect error", err);
    }
  }

  _detectHand(now) {
    const res = this.handLandmarker.detectForVideo(this.video, now);
    const lm = res?.landmarks?.[0];
    if (!lm) {
      if (this.hand.present) {
        this.hand = emptyHand();
        this.onHand(this.hand);
      }
      this._palmHistory = [];
      return;
    }

    const wrist = lm[0];
    const indexTip = lm[8];
    const thumbTip = lm[4];
    const middleMcp = lm[9];
    const handScale = Math.max(0.02, d2(wrist, middleMcp));

    const pinchDist = d2(thumbTip, indexTip) / handScale;
    const pinch = pinchDist < 0.62;

    const extended = this._extendedFingers(lm, wrist);
    const thumbUp =
      extended.thumb && !extended.index && !extended.middle && !extended.ring && !extended.pinky
        ? thumbTip.y < wrist.y - handScale * 0.4
        : false;

    const openCount = [extended.index, extended.middle, extended.ring, extended.pinky].filter(Boolean).length;

    // Dalga: açık el + yatay hareket geçmişi
    const xMirrored = 1 - indexTip.x;
    this._palmHistory.push({ x: xMirrored, t: now });
    while (this._palmHistory.length && now - this._palmHistory[0].t > 900) this._palmHistory.shift();
    let wave = false;
    if (openCount >= 4 && this._palmHistory.length > 6) {
      const xs = this._palmHistory.map((p) => p.x);
      const min = Math.min(...xs);
      const max = Math.max(...xs);
      wave = max - min > 0.16;
    }

    let gesture = "none";
    if (pinch) gesture = "pinch";
    else if (thumbUp) gesture = "thumbsUp";
    else if (wave) gesture = "wave";
    else if (openCount >= 4) gesture = "open";
    else if (openCount === 0) gesture = "fist";
    else if (extended.index) gesture = "point";

    // İmleci yumuşat: işaret parmağı titremesin.
    this._cursorX = lerp(this._cursorX, xMirrored, 0.58);
    this._cursorY = lerp(this._cursorY, indexTip.y, 0.58);

    this.hand = {
      present: true,
      x: this._cursorX,
      y: this._cursorY,
      rawX: xMirrored,
      rawY: indexTip.y,
      pinch,
      gesture,
      landmarks: lm,
      thumbUp,
      wave,
    };
    this.onHand(this.hand);
  }

  _extendedFingers(lm, wrist) {
    const finger = (tip, pip) => d2(wrist, lm[tip]) > d2(wrist, lm[pip]) * 1.06;
    return {
      thumb: d2(wrist, lm[4]) > d2(wrist, lm[2]) * 1.12,
      index: finger(8, 6),
      middle: finger(12, 10),
      ring: finger(16, 14),
      pinky: finger(20, 18),
    };
  }

  _detectFace(now) {
    const res = this.faceLandmarker.detectForVideo(this.video, now);
    const shapes = res?.faceBlendshapes?.[0]?.categories;
    const lm = res?.faceLandmarks?.[0];

    if (!shapes) {
      this.face = emptyFace();
      this._smooth = { smile: 0, frown: 0, surprise: 0, mouthOpen: 0, browUp: 0, eyeWide: 0 };
      this.onFace(this.face);
      return;
    }

    const map = {};
    for (const s of shapes) map[s.categoryName] = s.score;
    const get = (name) => map[name] || 0;

    const rawSmile = (get("mouthSmileLeft") + get("mouthSmileRight")) / 2;
    const rawFrown = (get("browDownLeft") + get("browDownRight")) / 2;
    const rawBrowUp = (get("browInnerUp") + get("browOuterUpLeft") + get("browOuterUpRight")) / 3;
    const rawEyeWide = (get("eyeWideLeft") + get("eyeWideRight")) / 2;
    const jawOpen = get("jawOpen");
    const rawMouthFrown = (get("mouthFrownLeft") + get("mouthFrownRight")) / 2;
    const cheekSquint = (get("cheekSquintLeft") + get("cheekSquintRight")) / 2;
    const noseSneer = (get("noseSneerLeft") + get("noseSneerRight")) / 2;
    const rawSurprise = clamp01(rawBrowUp * 0.42 + rawEyeWide * 0.3 + jawOpen * 0.5);

    const smooth = this._smooth;
    const s = (key, raw, up = 0.45, down = 0.18) => {
      smooth[key] = smooth[key] + (raw - smooth[key]) * (raw > smooth[key] ? up : down);
      return smooth[key];
    };
    const smile = clamp01(s("smile", rawSmile) * 1.55);
    const frown = clamp01(s("frown", rawFrown) * 1.5);
    const surprise = clamp01(s("surprise", rawSurprise) * 1.2);
    const mouthOpen = clamp01(s("mouthOpen", jawOpen) * 1.35);
    const browUp = clamp01(s("browUp", rawBrowUp) * 1.2);
    const eyeWide = clamp01(s("eyeWide", rawEyeWide) * 1.25);

    const scores = {
      happy: smile * 0.84 + cheekSquint * 0.22,
      surprised: surprise,
      angry: frown * 0.72 + noseSneer * 0.25,
      sad: rawMouthFrown * 0.62 + rawBrowUp * 0.25,
    };
    let emotion = "neutral";
    let confidence = 0;
    for (const [key, value] of Object.entries(scores)) {
      if (value > confidence) {
        confidence = value;
        emotion = key;
      }
    }
    if (confidence < 0.24) {
      emotion = "neutral";
      confidence = 0;
    }

    if (emotion === this._emotion) {
      this._emotionStreak = 0;
    } else {
      this._emotionCandidate = emotion;
      this._emotionStreak++;
      if (this._emotionStreak >= 3) {
        this._emotion = emotion;
        this._emotionStreak = 0;
      } else {
        emotion = this._emotion;
      }
    }

    this.face = {
      present: true,
      smile,
      frown,
      mouthOpen,
      surprise,
      browUp,
      eyeWide,
      cheekSquint,
      noseSneer,
      mouthFrown: rawMouthFrown,
      emotion,
      confidence,
      landmarks: lm,
    };
    this.onFace(this.face);
  }

  _drawOverlay() {
    const ctx = this.octx;
    if (!ctx || !this.overlay) return;
    const w = this.overlay.width;
    const h = this.overlay.height;
    ctx.clearRect(0, 0, w, h);

    // El iskeleti (aynalı)
    if (this.hand.present && this.hand.landmarks) {
      const lm = this.hand.landmarks;
      const px = (p) => (1 - p.x) * w;
      const py = (p) => p.y * h;

      ctx.lineWidth = 2;
      ctx.strokeStyle = "rgba(255, 214, 102, 0.85)";
      for (const [a, b] of HAND_CONNECTIONS) {
        ctx.beginPath();
        ctx.moveTo(px(lm[a]), py(lm[a]));
        ctx.lineTo(px(lm[b]), py(lm[b]));
        ctx.stroke();
      }
      ctx.fillStyle = this.hand.pinch ? "#ff6b6b" : "#ffe066";
      for (const p of lm) {
        ctx.beginPath();
        ctx.arc(px(p), py(p), 2.4, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.beginPath();
      ctx.arc(px(lm[8]), py(lm[8]), 9, 0, Math.PI * 2);
      ctx.strokeStyle = this.hand.pinch ? "#ff6b6b" : "#6ee7a8";
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Yüz ifadesi rozeti
    if (this.face.present) {
      const { smile, frown, surprise, emotion } = this.face;
      let label = "😐";
      if (emotion === "happy" || smile > 0.5) label = "😄";
      else if (emotion === "surprised" || surprise > 0.55) label = "😮";
      else if (smile > 0.25) label = "🙂";
      else if (emotion === "angry" || frown > 0.45) label = "😠";
      else if (emotion === "sad") label = "🙁";
      ctx.font = `${Math.round(h * 0.11)}px system-ui, sans-serif`;
      ctx.textAlign = "right";
      ctx.textBaseline = "top";
      ctx.fillText(label, w - 8, 6);

      const barW = w * 0.38;
      const bx = w - barW - 10;
      const drawBar = (value, color, y) => {
        ctx.fillStyle = "rgba(0,0,0,0.38)";
        ctx.fillRect(bx, y, barW, 7);
        ctx.fillStyle = color;
        ctx.fillRect(bx, y, barW * clamp01(value), 7);
        ctx.strokeStyle = "rgba(255,255,255,0.42)";
        ctx.lineWidth = 1;
        ctx.strokeRect(bx, y, barW, 7);
      };
      drawBar(Math.max(smile, frown), smile >= frown ? "#6ee7a8" : "#f06a6a", h - 32);
      drawBar(surprise, "#b49bff", h - 20);
    }
  }
}
