// Night lighting: a half-resolution darkness layer with light sprites cut out of it, plus additive glows.
import type { Camera } from '../core/camera';

export interface Light { x: number; y: number; r: number; color?: string; glow?: number; cone?: { angle: number; len: number } }

function radial(size: number, inner = 0): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(size / 2, size / 2, size * inner * 0.5, size / 2, size / 2, size / 2);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.45, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, size, size);
  return c;
}

function cone(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d')!;
  const grd = g.createLinearGradient(0, 0, w, 0);
  grd.addColorStop(0, 'rgba(255,255,255,0.95)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.beginPath(); g.moveTo(0, h / 2 - 6); g.lineTo(w, 0); g.lineTo(w, h); g.lineTo(0, h / 2 + 6); g.closePath(); g.fill();
  // soften edges
  g.globalCompositeOperation = 'destination-in';
  const v = g.createLinearGradient(0, 0, 0, h);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(0.3, 'rgba(0,0,0,1)'); v.addColorStop(0.7, 'rgba(0,0,0,1)'); v.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = v; g.fillRect(0, 0, w, h);
  return c;
}

const tintCache = new Map<string, HTMLCanvasElement>();
function tinted(color: string): HTMLCanvasElement {
  let c = tintCache.get(color);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, color); grd.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 128, 128);
  tintCache.set(color, c);
  return c;
}

export class Lighting {
  private canvas = document.createElement('canvas');
  private g = this.canvas.getContext('2d')!;
  private spot = radial(128);
  private beam = cone(256, 128);
  /** Darkness 0..1 applied to unlit areas. */
  darkness = 0.5;
  color = 'rgb(6,10,26)';

  render(main: CanvasRenderingContext2D, cam: Camera, lights: Light[], blackouts: { x: number; y: number; r: number }[]) {
    const scale = 0.5;
    const w = Math.max(1, Math.floor(cam.w * cam.dpr * scale)), h = Math.max(1, Math.floor(cam.h * cam.dpr * scale));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    const g = this.g;
    g.globalCompositeOperation = 'source-over';
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = this.color;
    g.fillRect(0, 0, w, h);
    const s = cam.zoom * cam.dpr * scale;
    g.setTransform(s, 0, 0, s, w / 2 - (cam.x + cam.ox) * s, h / 2 - (cam.y + cam.oy) * s);
    g.globalCompositeOperation = 'destination-out';
    for (const l of lights) {
      if (blackouts.length && blackouts.some((b) => (l.x - b.x) ** 2 + (l.y - b.y) ** 2 < b.r * b.r)) continue;
      if (l.cone) {
        g.save(); g.translate(l.x, l.y); g.rotate(l.cone.angle);
        g.globalAlpha = 0.9;
        g.drawImage(this.beam, 0, -l.r / 2, l.cone.len, l.r);
        g.restore();
      } else {
        g.globalAlpha = 1;
        g.drawImage(this.spot, l.x - l.r, l.y - l.r, l.r * 2, l.r * 2);
      }
    }
    g.globalAlpha = 1;
    // blackout zones get extra darkness back
    if (blackouts.length) {
      g.globalCompositeOperation = 'source-over';
      g.fillStyle = 'rgba(0,0,8,0.55)';
      for (const b of blackouts) { g.beginPath(); g.arc(b.x, b.y, b.r, 0, Math.PI * 2); g.fill(); }
    }
    main.save();
    main.setTransform(1, 0, 0, 1, 0, 0);
    main.globalAlpha = this.darkness;
    main.imageSmoothingEnabled = true;
    main.drawImage(this.canvas, 0, 0, cam.w * cam.dpr, cam.h * cam.dpr);
    main.restore();
    // additive colour glows
    main.save();
    cam.apply(main);
    main.globalCompositeOperation = 'lighter';
    for (const l of lights) {
      if (!l.color || l.cone) continue;
      if (blackouts.length && blackouts.some((b) => (l.x - b.x) ** 2 + (l.y - b.y) ** 2 < b.r * b.r)) continue;
      main.globalAlpha = l.glow ?? 0.35;
      const r = l.r * 0.8;
      main.drawImage(tinted(l.color), l.x - r, l.y - r, r * 2, r * 2);
    }
    main.restore();
  }
}
