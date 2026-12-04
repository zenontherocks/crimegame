import { clamp, damp, lerp } from './math';

/** Top-down orthographic camera. Zoom is derived from the viewport height so every screen shows the same area. */
export class Camera {
  x = 0; y = 0;
  /** CSS pixels per world unit. */
  zoom = 1;
  /** World units visible vertically (eased towards viewTarget). */
  viewH = 620;
  viewTarget = 620;
  w = 1280; h = 720; dpr = 1;
  private shakeT = 0; private shakeMag = 0;
  shakeEnabled = true;
  ox = 0; oy = 0;
  bounds: { x0: number; y0: number; x1: number; y1: number } | null = null;

  resize(w: number, h: number, dpr: number) { this.w = w; this.h = h; this.dpr = dpr; this.zoom = h / this.viewH; }

  snap(x: number, y: number) { this.x = x; this.y = y; }

  /** Follow a target with smoothing and look-ahead. */
  follow(dt: number, tx: number, ty: number, lookX: number, lookY: number, rate = 6) {
    const k = damp(rate, dt);
    this.x = lerp(this.x, tx + lookX, k);
    this.y = lerp(this.y, ty + lookY, k);
    this.viewH = lerp(this.viewH, this.viewTarget, damp(2.2, dt));
    this.zoom = this.h / this.viewH;
    if (this.bounds) {
      const hw = this.w / (2 * this.zoom), hh = this.h / (2 * this.zoom);
      const b = this.bounds;
      this.x = b.x1 - b.x0 < hw * 2 ? (b.x0 + b.x1) / 2 : clamp(this.x, b.x0 + hw, b.x1 - hw);
      this.y = b.y1 - b.y0 < hh * 2 ? (b.y0 + b.y1) / 2 : clamp(this.y, b.y0 + hh, b.y1 - hh);
    }
    if (this.shakeT > 0) {
      this.shakeT = Math.max(0, this.shakeT - dt);
      const m = this.shakeEnabled ? this.shakeMag * (this.shakeT / 0.35) : 0;
      this.ox = (Math.random() * 2 - 1) * m; this.oy = (Math.random() * 2 - 1) * m;
    } else { this.ox = 0; this.oy = 0; }
  }

  shake(mag: number) { this.shakeMag = Math.max(this.shakeT > 0 ? this.shakeMag : 0, mag); this.shakeT = 0.35; }

  /** Set the canvas transform so world coordinates can be drawn directly. */
  apply(ctx: CanvasRenderingContext2D) {
    const s = this.zoom * this.dpr;
    ctx.setTransform(s, 0, 0, s, this.dpr * this.w / 2 - (this.x + this.ox) * s, this.dpr * this.h / 2 - (this.y + this.oy) * s);
  }

  get left() { return this.x - this.w / (2 * this.zoom); }
  get right() { return this.x + this.w / (2 * this.zoom); }
  get top() { return this.y - this.h / (2 * this.zoom); }
  get bottom() { return this.y + this.h / (2 * this.zoom); }

  toScreen(x: number, y: number): [number, number] {
    return [(x - this.x - this.ox) * this.zoom + this.w / 2, (y - this.y - this.oy) * this.zoom + this.h / 2];
  }
  visible(x: number, y: number, margin = 0): boolean {
    return x > this.left - margin && x < this.right + margin && y > this.top - margin && y < this.bottom + margin;
  }
}
