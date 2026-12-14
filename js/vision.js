// MediaPipe Tasks Vision ile el ve yüz(mimik) algılama.
// CDN'den yüklenir; internet yoksa kamera özelliği nazikçe devre dışı kalır.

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

    this.handLandmarker = null;
    this.faceLandmarker = null;

    this.hand = { present: false, x: 0.5, y: 0.5, pinch: false, gesture: "none" };
    this.face = { present: false, smile: 0, frown: 0, mouthOpen: 0, surprise: 0, browUp: 0, eyeWide: 0, emotion: "neutral" };

    this._lastDetect = 0;
    this._raf = null;
    this._lastVideoTime = -1;
    this._palmHistory = [];
    this._lastSmile = 0;
    this._lastFrown = 0;
    this._lastSurprise = 0;
  }

  get enabled() {
    return this.running;
  }

  setStatus(state, detail = "") {
    this.onStatus(state, detail);
  }

  async enable() {
    if (this.running || this.starting) return this.running;
    this.starting = true;
    this.error = null;
    this.setStatus("loading");

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error("Bu tarayıcı kamera erişimini desteklemiyor.");
      }
      this.stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      this.video.srcObject = this.stream;
      await this.video.play().catch(() => {});
      await this._loadModels();
      this.running = true;
      this.starting = false;
      this.setStatus("on");
      this._loop();
      return true;
    } catch (err) {
      this.starting = false;
      this.error = err;
      this.setStatus("error", err?.message || String(err));
      this.disable();
      return false;
    }
  }

  async _loadModels() {
    const { FilesetResolver, HandLandmarker, FaceLandmarker } = await import(
      `${CDN_BASE}/vision_bundle.mjs`
    );
    const fileset = await FilesetResolver.forVisionTasks(`${CDN_BASE}/wasm`);

    if (!this.handLandmarker) {
      this.handLandmarker = await this._createWithFallback((delegate) =>
        HandLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: HAND_MODEL, delegate },
          numHands: 1,
          runningMode: "VIDEO",
          minHandDetectionConfidence: 0.5,
          minTrackingConfidence: 0.5,
        })
      );
    }
    if (!this.faceLandmarker) {
      this.faceLandmarker = await this._createWithFallback((delegate) =>
        FaceLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: FACE_MODEL, delegate },
          numFaces: 1,
          runningMode: "VIDEO",
          outputFaceBlendshapes: true,
          outputFacialTransformationMatrixes: false,
        })
      );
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
    this.running = false;
    this.starting = false;
    if (this._raf) cancelAnimationFrame(this._raf);
    this._raf = null;
    if (this.stream) {
      this.stream.getTracks().forEach((t) => t.stop());
      this.stream = null;
    }
    if (this.video) this.video.srcObject = null;
    this.hand = { present: false, x: 0.5, y: 0.5, pinch: false, gesture: "none" };
    this.face = { present: false, smile: 0, frown: 0, mouthOpen: 0, surprise: 0, browUp: 0, eyeWide: 0, emotion: "neutral" };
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
    const now = performance.now();
    if (now - this._lastDetect < 45) return; // ~22 fps yeterli
    if (!this.video || this.video.readyState < 2) return;
    if (this.video.currentTime === this._lastVideoTime) return;
    this._lastDetect = now;
    this._lastVideoTime = this.video.currentTime;

    try {
      if (this.handLandmarker) this._detectHand(now);
      if (this.faceLandmarker) this._detectFace(now);
      this._drawOverlay();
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
        this.hand = { present: false, x: 0.5, y: 0.5, pinch: false, gesture: "none" };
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
    const thumbUp = extended.thumb && !extended.index && !extended.middle && !extended.ring && !extended.pinky
      && thumbTip.y < wrist.y - handScale * 0.4;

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

    this.hand = {
      present: true,
      x: xMirrored,
      y: indexTip.y,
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
      this.face = { present: false, smile: 0, frown: 0, mouthOpen: 0, surprise: 0, browUp: 0, eyeWide: 0, emotion: "neutral" };
      this._lastSmile *= 0.9;
      this._lastFrown *= 0.9;
      this._lastSurprise *= 0.9;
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
    const rawSurprise = Math.min(1, rawBrowUp * 0.45 + rawEyeWide * 0.35 + jawOpen * 0.55);

    // Yumuşatma
    this._lastSmile = this._lastSmile * 0.7 + rawSmile * 0.3;
    this._lastFrown = this._lastFrown * 0.7 + rawFrown * 0.3;
    this._lastSurprise = this._lastSurprise * 0.68 + rawSurprise * 0.32;

    const smile = Math.min(1, this._lastSmile * 1.6);
    const frown = Math.min(1, this._lastFrown * 1.5);
    const surprise = Math.min(1, this._lastSurprise * 1.25);

    let emotion = "neutral";
    if (smile > 0.45) emotion = "happy";
    else if (surprise > 0.5) emotion = "surprised";
    else if (frown > 0.45) emotion = "angry";

    this.face = {
      present: true,
      smile,
      frown,
      mouthOpen: jawOpen,
      surprise,
      browUp: rawBrowUp,
      eyeWide: rawEyeWide,
      emotion,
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
      // İşaret parmağı vurgusu
      ctx.beginPath();
      ctx.arc(px(lm[8]), py(lm[8]), 9, 0, Math.PI * 2);
      ctx.strokeStyle = this.hand.pinch ? "#ff6b6b" : "#6ee7a8";
      ctx.lineWidth = 3;
      ctx.stroke();
    }

    // Yüz ifadesi rozeti
    if (this.face.present) {
      const smile = this.face.smile;
      const frown = this.face.frown;
      const surprise = this.face.surprise || 0;
      let label = "😐";
      if (smile > 0.5) label = "😄";
      else if (surprise > 0.55) label = "😮";
      else if (smile > 0.25) label = "🙂";
      else if (frown > 0.45) label = "😠";
      ctx.font = `${Math.round(h * 0.11)}px system-ui, sans-serif`;
      ctx.textAlign = "right";
      ctx.textBaseline = "top";
      ctx.fillText(label, w - 8, 6);

      // Gülümseme çubuğu
      const barW = w * 0.4;
      const bx = w - barW - 10;
      const by = h - 22;
      ctx.fillStyle = "rgba(0,0,0,0.35)";
      ctx.fillRect(bx, by, barW, 9);
      ctx.fillStyle = smile > frown ? "#6ee7a8" : "#f06a6a";
      ctx.fillRect(bx, by, barW * Math.max(smile, frown), 9);
      ctx.strokeStyle = "rgba(255,255,255,0.5)";
      ctx.lineWidth = 1;
      ctx.strokeRect(bx, by, barW, 9);
    }
  }
}
