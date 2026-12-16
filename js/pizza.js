// Canvas tabanlı pizza tezgahı: hamur, sos, peynir, malzeme, fırın ve dilimleme.
import { GAME } from "./config.js";
import { clamp, dist, distToSegment, lerp, rand } from "./utils.js";

const W = 640;
const H = 640;
const CX = W / 2;
const CY = H / 2;
const R = 252;
const INNER = R * 0.9;
const TOPPING_SPRITE = 64;

export class Pizza {
  constructor(canvas, sfx, hooks = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.sfx = sfx;
    this.hooks = hooks; // { onChange, onStage, onBakeMax }

    this.W = W;
    this.H = H;
    this.cx = CX;
    this.cy = CY;
    this.R = R;
    this.innerR = INNER;

    this.stage = "build"; // build | bake | cut | done
    this.tool = "sauce";
    this.model = this._freshModel();
    this.undoStack = [];
    this.handCursor = null;

    // Hamur açma
    this.doughReady = false;
    this.stretching = false;
    this._stretchT = 0;

    this._painting = false;
    this._lastPaint = null;
    this._cutStart = null;
    this._cutPreview = null;
    this._activePointer = null;
    this._lastSfx = 0;
    this._needsRender = true;

    this._doughSpots = this._makeSpots(64, INNER * 0.98, 1.5, 5);
    this._charSpots = this._makeSpots(48, INNER * 0.95, 2, 9);
    this._cheeseBits = [];

    // Statik katman önbelleği: hamur + sos + peynir + malzemeler.
    this._layer = document.createElement("canvas");
    this._layer.width = W;
    this._layer.height = H;
    this._lctx = this._layer.getContext("2d");
    this._layerDirty = true;
    this._toppingSprites = new Map();

    this._bindPointer();
    this.render(0);
  }

  _makeSpots(count, radius, minR, maxR) {
    const spots = [];
    for (let best = 0; best < count; best++) {
      const a = Math.random() * Math.PI * 2;
      const rr = Math.sqrt(Math.random()) * radius;
      spots.push({
        x: CX + Math.cos(a) * rr,
        y: CY + Math.sin(a) * rr,
        r: rand(minR, maxR),
        a: rand(0, Math.PI * 2),
      });
    }
    return spots;
  }

  _freshModel() {
    return { sauce: [], cheese: [], toppings: [], cuts: [], bake: 0, burnt: false };
  }

  /* ---------------- durum ---------------- */

  get needsRender() {
    return this._needsRender;
  }

  /** Sürekli animasyon gerektiren durumlar (fırın, hamur açma, kesim, el imleci). */
  get animating() {
    return (
      this.stretching ||
      this.stage === "bake" ||
      Boolean(this._cutPreview) ||
      Boolean(this.handCursor) ||
      this._painting
    );
  }

  markDirty() {
    this._needsRender = true;
  }

  get bakeValue() {
    return this.model.bake;
  }

  setStage(stage) {
    if (this.stage === stage) return;
    this.stage = stage;
    this._needsRender = true;
    this.hooks.onStage?.(stage);
  }

  setTool(tool) {
    this.tool = tool;
    this.hooks.onChange?.();
  }

  reset(keepTool = true) {
    this.model = this._freshModel();
    this.undoStack = [];
    this._painting = false;
    this._lastPaint = null;
    this._cutStart = null;
    this._cutPreview = null;
    this.doughReady = false;
    this.stretching = false;
    this._stretchT = 0;
    this._layerDirty = true;
    this._needsRender = true;
    this.setStage("build");
    if (!keepTool) this.tool = "sauce";
    this.hooks.onChange?.();
    this.render(0);
  }

  startStretch() {
    if (this.stage !== "build" || this.doughReady || this.stretching) return false;
    this.stretching = true;
    this._stretchT = 0;
    this._needsRender = true;
    this.sfx?.whoosh();
    return true;
  }

  get doughScale() {
    if (this.doughReady) return 1;
    return 0.58 + 0.42 * (1 - Math.pow(1 - this._stretchT, 3));
  }

  pushUndo() {
    this.undoStack.push({
      sauce: this.model.sauce.slice(),
      cheese: this.model.cheese.slice(),
      toppings: this.model.toppings.slice(),
      cuts: this.model.cuts.slice(),
      bake: this.model.bake,
    });
    if (this.undoStack.length > 50) this.undoStack.shift();
  }

  undo() {
    if (this.stage !== "build") return false;
    const snap = this.undoStack.pop();
    if (!snap) return false;
    this.model.sauce = snap.sauce;
    this.model.cheese = snap.cheese;
    this.model.toppings = snap.toppings;
    this.model.cuts = snap.cuts;
    this.model.bake = snap.bake;
    this._layerDirty = true;
    this._needsRender = true;
    this.hooks.onChange?.();
    return true;
  }

  /** Game tarafından otomatik sos/peynir (Yardımcı Şef yükseltmesi). */
  autoPrep(level) {
    if (this.stage !== "build" || level < 1 || !this.doughReady) return;
    if (level >= 1 && this.model.sauce.length === 0) {
      for (let r = 0.25; r <= 0.82; r += 0.14) {
        const count = Math.max(8, Math.round(r * 22));
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2 + r * 3;
          this.model.sauce.push({
            x: CX + Math.cos(a) * r * INNER,
            y: CY + Math.sin(a) * r * INNER,
            r: rand(15, 24),
          });
        }
      }
    }
    if (level >= 2 && this.model.cheese.length === 0) {
      for (let i = 0; i < 140; i++) {
        const a = Math.random() * Math.PI * 2;
        const rr = Math.sqrt(Math.random()) * INNER * 0.92;
        this.model.cheese.push({ x: CX + Math.cos(a) * rr, y: CY + Math.sin(a) * rr, r: rand(4, 8) });
      }
    }
    this._layerDirty = true;
    this._needsRender = true;
    this.hooks.onChange?.();
  }

  /* ---------------- giriş ---------------- */

  _bindPointer() {
    this.canvas.style.touchAction = "none";
    this.canvas.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      const p = this._toLogical(e);
      this._activePointer = e.pointerId;
      this.canvas.setPointerCapture?.(e.pointerId);
      this.beginAt(p.x, p.y, "pointer");
    });
    window.addEventListener("pointermove", (e) => {
      if (this._activePointer !== e.pointerId) return;
      const p = this._toLogical(e);
      this.moveTo(p.x, p.y);
    });
    const end = (e) => {
      if (this._activePointer !== e.pointerId) return;
      this._activePointer = null;
      this.endAt();
    };
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
  }

  _toLogical(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * W,
      y: ((e.clientY - rect.top) / rect.height) * H,
    };
  }

  /** Kamera (el) veya pointer için ortak giriş noktaları. */
  beginAt(x, y, source = "pointer") {
    if (this.stage === "build") {
      if (!this.doughReady) return;
      this.pushUndo();
      this._painting = true;
      this._lastPaint = { x, y };
      this._applyBetween(x, y, source);
      this.hooks.onChange?.();
    } else if (this.stage === "cut") {
      this._cutStart = { x, y };
      this._cutPreview = { x1: x, y1: y, x2: x, y2: y };
    }
  }

  moveTo(x, y) {
    if (this.stage === "build" && this._painting) {
      this._applyBetween(x, y, "pointer");
    } else if (this.stage === "cut" && this._cutPreview) {
      this._cutPreview.x2 = x;
      this._cutPreview.y2 = y;
    }
  }

  endAt() {
    if (this.stage === "build" && this._painting) {
      this._painting = false;
      this._lastPaint = null;
      this.hooks.onChange?.();
    } else if (this.stage === "cut" && this._cutPreview) {
      this._finalizeCut(this._cutPreview);
      this._cutPreview = null;
      this._cutStart = null;
    }
  }

  isInside(x, y, factor = 0.9) {
    return dist(x, y, CX, CY) <= INNER * factor;
  }

  _applyBetween(x, y, source) {
    const last = this._lastPaint || { x, y };
    const spacing = this.tool === "cheese" ? 9 : this.tool === "sauce" ? 15 : 26;
    const dx = x - last.x;
    const dy = y - last.y;
    const distance = Math.hypot(dx, dy);
    const steps = Math.max(1, Math.floor(distance / spacing));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps;
      this._applyAt(lerp(last.x, x, t), lerp(last.y, y, t), source);
    }
    if (distance === 0) this._applyAt(x, y, source);
    this._lastPaint = { x, y };
  }

  _applyAt(x, y, source) {
    if (!this.doughReady) return;
    if (!this.isInside(x, y, 0.94)) return;
    const now = performance.now();
    const canSound = now - this._lastSfx > 70;

    if (this.tool === "sauce") {
      const exists = this.model.sauce.some((s) => dist(s.x, s.y, x, y) < 14);
      if (exists || this.model.sauce.length > 120) return;
      this.model.sauce.push({ x, y, r: rand(15, 25) });
      if (canSound && this.sfx) {
        this.sfx.sauce();
        this._lastSfx = now;
      }
    } else if (this.tool === "cheese") {
      const exists = this.model.cheese.some((s) => dist(s.x, s.y, x, y) < 8);
      if (exists || this.model.cheese.length > 220) return;
      this.model.cheese.push({ x, y, r: rand(4, 8) });
      if (canSound && this.sfx) {
        this.sfx.sprinkle();
        this._lastSfx = now;
      }
    } else {
      const same = this.model.toppings.filter((t) => t.type === this.tool);
      if (same.length >= GAME.maxToppingsPerType) return;
      if (same.some((t) => dist(t.x, t.y, x, y) < 25)) return;
      this.model.toppings.push({
        type: this.tool,
        x,
        y,
        rot: rand(0, Math.PI * 2),
        scale: rand(0.82, 1.15),
      });
      if (canSound && this.sfx) {
        this.sfx.place();
        this._lastSfx = now;
      }
    }
    this._layerDirty = true;
    this._needsRender = true;
  }

  /* ---------------- fırın ---------------- */

  startBake() {
    if (this.stage !== "build") return false;
    this.model.bake = 0;
    this.model.burnt = false;
    this._needsRender = true;
    this.setStage("bake");
    this.sfx?.oven();
    return true;
  }

  update(dt) {
    if (this.stretching) {
      this._stretchT = Math.min(1, this._stretchT + dt / 0.75);
      if (this._stretchT >= 1) {
        this.stretching = false;
        this.doughReady = true;
        this._needsRender = true;
        this.hooks.onDoughReady?.();
        this.hooks.onChange?.();
      }
    }
    if (this.stage !== "bake") return;
    this.model.bake = Math.min(GAME.bakeMax, this.model.bake + GAME.bakeRate * dt);
    if (this.model.bake >= GAME.bakeMax) {
      this.model.burnt = true;
      this.hooks.onBakeMax?.();
    }
  }

  takeOut() {
    if (this.stage !== "bake") return false;
    if (this.model.bake > 1.18) this.model.burnt = true;
    this._needsRender = true;
    this.setStage("cut");
    this.sfx?.ding();
    return true;
  }

  /* ---------------- dilimleme ---------------- */

  _finalizeCut(line) {
    const len = dist(line.x1, line.y1, line.x2, line.y2);
    if (len < R * 1.15) return false;
    const passesCenter = distToSegment(CX, CY, line.x1, line.y1, line.x2, line.y2) < R * 0.5;
    if (!passesCenter) return false;
    this.model.cuts.push({ ...line });
    this._needsRender = true;
    this.sfx?.cut();
    this.hooks.onChange?.();
    return true;
  }

  autoCut(count) {
    if (this.stage !== "cut") return;
    this.model.cuts = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI + Math.PI / 2;
      const dx = Math.cos(a) * R * 0.96;
      const dy = Math.sin(a) * R * 0.96;
      this.model.cuts.push({ x1: CX - dx, y1: CY - dy, x2: CX + dx, y2: CY + dy });
    }
    this._needsRender = true;
    this.sfx?.cut();
    this.hooks.onChange?.();
  }

  /* ---------------- puanlama verisi ---------------- */

  countTopping(type) {
    return this.model.toppings.filter((t) => t.type === type).length;
  }

  toppingTypes() {
    return [...new Set(this.model.toppings.map((t) => t.type))];
  }

  /* ---------------- çizim ---------------- */

  render(time = 0) {
    this._needsRender = false;
    const ctx = this.ctx;
    ctx.clearRect(0, 0, W, H);

    if (this._layerDirty || this.stretching) {
      this._renderStatic();
      this._layerDirty = false;
    }
    ctx.drawImage(this._layer, 0, 0);

    // Pişme tonu her karede (statik katmanı yeniden çizmeden) uygulanır.
    ctx.save();
    ctx.beginPath();
    ctx.arc(CX, CY, R * this.doughScale, 0, Math.PI * 2);
    ctx.clip();
    this._drawBakeTint(ctx);
    ctx.restore();

    this._drawCuts(ctx, time);
    this._drawCutPreview(ctx);
    this._drawHandCursor(ctx, time);
    this._drawStageHint(ctx);
  }

  _renderStatic() {
    const ctx = this._lctx;
    ctx.clearRect(0, 0, W, H);
    this._drawBoard(ctx);
    this._drawDough(ctx);
    ctx.save();
    ctx.beginPath();
    ctx.arc(CX, CY, INNER * this.doughScale, 0, Math.PI * 2);
    ctx.clip();
    this._drawSauce(ctx);
    this._drawCheese(ctx);
    this._drawToppings(ctx);
    ctx.restore();
  }

  _drawBoard(ctx) {
    const g = ctx.createRadialGradient(CX - 40, CY - 50, 30, CX, CY, R + 44);
    g.addColorStop(0, "#5a3a24");
    g.addColorStop(0.7, "#3a2416");
    g.addColorStop(1, "#21120a");
    ctx.beginPath();
    ctx.arc(CX, CY, R + 40, 0, Math.PI * 2);
    ctx.fillStyle = g;
    ctx.fill();

    ctx.save();
    ctx.beginPath();
    ctx.arc(CX, CY, R + 40, 0, Math.PI * 2);
    ctx.clip();
    ctx.strokeStyle = "rgba(0,0,0,0.18)";
    ctx.lineWidth = 2;
    for (let i = 0; i < 14; i++) {
      ctx.beginPath();
      ctx.arc(CX, CY, R + 6 + i * 3, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();

    ctx.beginPath();
    ctx.arc(CX, CY, R + 16, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,220,160,0.10)";
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  _drawDough(ctx) {
    const bake = clamp(this.model.bake / 1.15, 0, 1);
    const s = this.doughScale;
    ctx.save();
    ctx.translate(CX, CY);
    ctx.scale(s, s);
    ctx.translate(-CX, -CY);

    // Gölge (mobilde blur yerine düz halka)
    ctx.save();
    ctx.beginPath();
    ctx.arc(CX + 5, CY + 11, R + 5, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(0,0,0,0.28)";
    ctx.fill();
    ctx.restore();

    // Kenar (crust)
    const crust = ctx.createRadialGradient(CX - 50, CY - 60, 40, CX, CY, R);
    const edge = lerp(0, 1, bake);
    crust.addColorStop(0, `rgb(${lerp(244, 190, edge)},${lerp(206, 130, edge)},${lerp(148, 78, edge)})`);
    crust.addColorStop(0.72, `rgb(${lerp(232, 168, edge)},${lerp(186, 108, edge)},${lerp(120, 58, edge)})`);
    crust.addColorStop(1, `rgb(${lerp(210, 130, edge)},${lerp(160, 82, edge)},${lerp(96, 40, edge)})`);
    ctx.beginPath();
    ctx.arc(CX, CY, R, 0, Math.PI * 2);
    ctx.fillStyle = crust;
    ctx.fill();

    // İç taban
    const base = ctx.createRadialGradient(CX - 40, CY - 50, 30, CX, CY, INNER);
    base.addColorStop(0, `rgb(${lerp(250, 226, edge)},${lerp(226, 188, edge)},${lerp(178, 132, edge)})`);
    base.addColorStop(1, `rgb(${lerp(238, 206, edge)},${lerp(206, 160, edge)},${lerp(150, 100, edge)})`);
    ctx.beginPath();
    ctx.arc(CX, CY, INNER, 0, Math.PI * 2);
    ctx.fillStyle = base;
    ctx.fill();

    // Hamur kabarcıkları
    ctx.save();
    ctx.beginPath();
    ctx.arc(CX, CY, INNER, 0, Math.PI * 2);
    ctx.clip();
    for (const s of this._doughSpots) {
      ctx.beginPath();
      ctx.ellipse(s.x, s.y, s.r, s.r * 0.8, s.a, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(190,140,80,${0.13 + bake * 0.1})`;
      ctx.fill();
    }
    ctx.restore();

    // Dış kenar parlaması
    ctx.beginPath();
    ctx.arc(CX, CY, R - 5, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(255,235,190,0.35)";
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.restore();
  }

  _drawSauce(ctx) {
    if (!this.model.sauce.length) return;
    ctx.fillStyle = "rgba(183,40,31,0.92)";
    for (const s of this.model.sauce) {
      ctx.beginPath();
      ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = "rgba(212,64,45,0.5)";
    for (let i = 0; i < this.model.sauce.length; i += 2) {
      const s = this.model.sauce[i];
      ctx.beginPath();
      ctx.arc(s.x - s.r * 0.22, s.y - s.r * 0.24, s.r * 0.55, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawCheese(ctx) {
    if (!this.model.cheese.length) return;
    const melt = clamp(this.model.bake / 1.0, 0, 1);
    ctx.fillStyle = `rgba(255,240,196,${0.95 - melt * 0.08})`;
    for (const c of this.model.cheese) {
      const r = c.r * (1 + melt * 0.5);
      ctx.beginPath();
      ctx.ellipse(c.x, c.y, r, r * 0.86, c.x * 0.01, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = `rgba(255,252,240,${0.7 - melt * 0.1})`;
    for (let i = 0; i < this.model.cheese.length; i += 2) {
      const c = this.model.cheese[i];
      const r = c.r * (1 + melt * 0.5);
      ctx.beginPath();
      ctx.ellipse(c.x - r * 0.2, c.y - r * 0.25, r * 0.45, r * 0.38, c.x * 0.01, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  _drawToppings(ctx) {
    for (const t of this.model.toppings) {
      const sprite = this._toppingSprite(t.type);
      ctx.save();
      ctx.translate(t.x, t.y);
      ctx.rotate(t.rot || 0);
      const s = t.scale || 1;
      ctx.scale(s, s);
      ctx.drawImage(sprite, -TOPPING_SPRITE / 2, -TOPPING_SPRITE / 2);
      ctx.restore();
    }
  }

  // Malzeme görselini bir kez küçük tuvale çizip tekrar kullan (gradient maliyeti yok).
  _toppingSprite(type) {
    let sprite = this._toppingSprites.get(type);
    if (sprite) return sprite;
    const size = TOPPING_SPRITE;
    sprite = document.createElement("canvas");
    sprite.width = size;
    sprite.height = size;
    const sctx = sprite.getContext("2d");
    sctx.translate(size / 2, size / 2);
    this._drawToppingArt(sctx, type);
    this._toppingSprites.set(type, sprite);
    return sprite;
  }

  _drawToppingArt(ctx, type) {
    switch (type) {
      case "pepperoni": {
        ctx.beginPath();
        ctx.arc(0, 0, 16, 0, Math.PI * 2);
        const g = ctx.createRadialGradient(-4, -5, 1, 0, 0, 16);
        g.addColorStop(0, "#d94b3a");
        g.addColorStop(1, "#9e2119");
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = "rgba(90,15,12,0.8)";
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.fillStyle = "rgba(120,20,16,0.55)";
        for (const [dx, dy] of [[-5, -3], [4, 2], [1, -6], [6, 6], [-6, 6]]) {
          ctx.beginPath();
          ctx.arc(dx, dy, 1.4, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case "mushroom": {
        ctx.fillStyle = "#efe3cd";
        ctx.strokeStyle = "#c9b593";
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.roundRect ? ctx.roundRect(-4, -2, 8, 14, 3) : ctx.rect(-4, -2, 8, 14);
        ctx.fill();
        ctx.stroke();
        const g = ctx.createLinearGradient(0, -14, 0, 4);
        g.addColorStop(0, "#e3cdad");
        g.addColorStop(1, "#c3a37b");
        ctx.beginPath();
        ctx.ellipse(0, -4, 16, 11, 0, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = "#a9875f";
        ctx.stroke();
        ctx.strokeStyle = "rgba(150,115,75,0.5)";
        ctx.lineWidth = 1;
        for (let i = -2; i <= 2; i++) {
          ctx.beginPath();
          ctx.moveTo(i * 4, -9);
          ctx.lineTo(i * 5, 2);
          ctx.stroke();
        }
        break;
      }
      case "olive": {
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0, Math.PI * 2);
        ctx.fillStyle = "#26262e";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 0, 6.5, 0, Math.PI * 2);
        ctx.fillStyle = "#4c3b2a";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 0, 3, 0, Math.PI * 2);
        ctx.fillStyle = "#6b5030";
        ctx.fill();
        break;
      }
      case "onion": {
        ctx.strokeStyle = "#b47cc4";
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.arc(0, 0, 12, 0.3, Math.PI * 1.7);
        ctx.stroke();
        ctx.strokeStyle = "#d6a8e0";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, 7.5, -0.2, Math.PI * 1.5);
        ctx.stroke();
        break;
      }
      case "pepper": {
        const g = ctx.createLinearGradient(-12, 0, 12, 0);
        g.addColorStop(0, "#3c8c3a");
        g.addColorStop(1, "#63b85b");
        ctx.beginPath();
        ctx.moveTo(-13, 4);
        ctx.quadraticCurveTo(0, -14, 13, 4);
        ctx.quadraticCurveTo(0, 0, -13, 4);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = "#2e6f2c";
        ctx.lineWidth = 1.2;
        ctx.stroke();
        break;
      }
      case "basil": {
        const g = ctx.createLinearGradient(-8, -8, 8, 8);
        g.addColorStop(0, "#4fae55");
        g.addColorStop(1, "#2f7d38");
        ctx.beginPath();
        ctx.moveTo(0, -13);
        ctx.bezierCurveTo(12, -6, 10, 6, 0, 12);
        ctx.bezierCurveTo(-10, 6, -12, -6, 0, -13);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = "rgba(20,70,25,0.6)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(0, -11);
        ctx.lineTo(0, 10);
        ctx.stroke();
        break;
      }
      case "pineapple": {
        ctx.beginPath();
        ctx.moveTo(0, -13);
        ctx.lineTo(12, 9);
        ctx.lineTo(-12, 9);
        ctx.closePath();
        ctx.fillStyle = "#f5c744";
        ctx.fill();
        ctx.strokeStyle = "#d9a01c";
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.strokeStyle = "rgba(200,140,20,0.6)";
        ctx.beginPath();
        ctx.moveTo(-6, 4);
        ctx.lineTo(6, 4);
        ctx.moveTo(-3, -3);
        ctx.lineTo(3, -3);
        ctx.stroke();
        break;
      }
      case "sausage": {
        const g = ctx.createRadialGradient(-3, -4, 1, 0, 0, 15);
        g.addColorStop(0, "#a86a43");
        g.addColorStop(1, "#6f3f24");
        ctx.beginPath();
        ctx.ellipse(0, 0, 15, 13, 0.4, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.fillStyle = "rgba(60,30,15,0.5)";
        for (const [dx, dy] of [[-4, -2], [3, 3], [5, -4], [-6, 5]]) {
          ctx.beginPath();
          ctx.arc(dx, dy, 1.3, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case "sucuk": {
        const g = ctx.createRadialGradient(-4, -5, 1, 0, 0, 16);
        g.addColorStop(0, "#8f2b22");
        g.addColorStop(0.65, "#6d1c17");
        g.addColorStop(1, "#4a100d");
        ctx.beginPath();
        ctx.ellipse(0, 0, 15, 13, 0.2, 0, Math.PI * 2);
        ctx.fillStyle = g;
        ctx.fill();
        ctx.strokeStyle = "rgba(40,8,6,0.85)";
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.fillStyle = "rgba(240,222,196,0.8)";
        for (const [dx, dy, r] of [[-4, -3, 1.5], [3, 2, 1.3], [6, -4, 1.1], [-6, 4, 1.2], [0, 5, 1.4], [-2, 1, 0.9]]) {
          ctx.beginPath();
          ctx.arc(dx, dy, r, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case "tomato": {
        ctx.beginPath();
        ctx.arc(0, 0, 13, 0, Math.PI * 2);
        ctx.fillStyle = "#d9433a";
        ctx.fill();
        ctx.beginPath();
        ctx.arc(0, 0, 9.5, 0, Math.PI * 2);
        ctx.fillStyle = "#e86a5c";
        ctx.fill();
        ctx.fillStyle = "#f6d98a";
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          ctx.beginPath();
          ctx.ellipse(Math.cos(a) * 4.5, Math.sin(a) * 4.5, 1.5, 1, a, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      case "jalapeno": {
        ctx.beginPath();
        ctx.arc(0, 0, 11, 0, Math.PI * 2);
        ctx.strokeStyle = "#4e9b3a";
        ctx.lineWidth = 5;
        ctx.stroke();
        ctx.fillStyle = "#d9e8a0";
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2 + 0.5;
          ctx.beginPath();
          ctx.ellipse(Math.cos(a) * 6, Math.sin(a) * 6, 1.3, 1, a, 0, Math.PI * 2);
          ctx.fill();
        }
        break;
      }
      default:
        break;
    }
  }

  _drawBakeTint(ctx) {
    const bake = this.model.bake;
    if (bake <= 0.01) return;
    const f = clamp(bake / 1.15, 0, 1);
    ctx.save();
    ctx.globalAlpha = 0.32 * f;
    ctx.fillStyle = "rgb(120,64,22)";
    ctx.beginPath();
    ctx.arc(CX, CY, R, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    if (bake > 1.02) {
      const burn = clamp((bake - 1.02) / 0.33, 0, 1);
      ctx.save();
      ctx.globalAlpha = burn * 0.55;
      for (const s of this._charSpots) {
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r * (0.6 + burn), 0, Math.PI * 2);
        ctx.fillStyle = "rgba(45,20,8,0.9)";
        ctx.fill();
      }
      ctx.restore();
    }

    // Peynir erime parlaması
    if (bake > 0.25) {
      ctx.save();
      ctx.globalAlpha = 0.08 * clamp((bake - 0.25) / 0.6, 0, 1);
      ctx.fillStyle = "#fff2c4";
      ctx.beginPath();
      ctx.arc(CX - 20, CY - 30, INNER * 0.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  _drawCuts(ctx, time) {
    if (!this.model.cuts.length) return;
    ctx.save();
    ctx.beginPath();
    ctx.arc(CX, CY, R * 0.97, 0, Math.PI * 2);
    ctx.clip();
    for (const c of this.model.cuts) {
      ctx.beginPath();
      ctx.moveTo(c.x1, c.y1);
      ctx.lineTo(c.x2, c.y2);
      ctx.strokeStyle = "rgba(30,15,6,0.85)";
      ctx.lineWidth = 5;
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(c.x1, c.y1);
      ctx.lineTo(c.x2, c.y2);
      ctx.strokeStyle = "rgba(255,230,180,0.25)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawCutPreview(ctx) {
    if (!this._cutPreview) return;
    const p = this._cutPreview;
    ctx.save();
    ctx.setLineDash([10, 9]);
    ctx.lineDashOffset = -performance.now() / 40;
    ctx.beginPath();
    ctx.moveTo(p.x1, p.y1);
    ctx.lineTo(p.x2, p.y2);
    ctx.strokeStyle = "rgba(255,230,160,0.9)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.restore();
  }

  _drawHandCursor(ctx, time) {
    if (!this.handCursor) return;
    const { x, y, active, pinch } = this.handCursor;
    const pulse = 1 + Math.sin(time / 180) * 0.08;
    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, (pinch ? 13 : 18) * pulse, 0, Math.PI * 2);
    ctx.strokeStyle = pinch ? "#ff6b6b" : active ? "#ffe066" : "rgba(255,224,102,0.85)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = pinch ? "#ff6b6b" : "#ffe066";
    ctx.fill();
    if (pinch) {
      ctx.beginPath();
      ctx.arc(x, y, 22 * pulse, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,107,107,0.45)";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.restore();
  }

  _drawStageHint(ctx) {
    if (this.stage !== "bake") return;
    const bake = clamp(this.model.bake / 1.15, 0, 1);
    if (bake < 0.25) return;
    ctx.save();
    ctx.globalAlpha = 0.12 + bake * 0.12;
    const g = ctx.createRadialGradient(CX, CY, INNER * 0.6, CX, CY, R + 30);
    g.addColorStop(0, "rgba(255,140,40,0)");
    g.addColorStop(1, "rgba(255,120,30,1)");
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(CX, CY, R + 30, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}
