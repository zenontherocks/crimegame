// Particles, floating text, skid marks and transient lights.

export interface Particle {
  x: number; y: number; vx: number; vy: number; life: number; max: number;
  size: number; grow: number; color: string; kind: 'smoke' | 'spark' | 'debris' | 'dust' | 'cash' | 'ring';
  drag: number;
}
export interface FloatText { x: number; y: number; text: string; color: string; life: number; max: number; size: number }
export interface Skid { x0: number; y0: number; x1: number; y1: number; life: number }
export interface Flash { x: number; y: number; r: number; color: string; life: number; max: number }

export class Fx {
  particles: Particle[] = [];
  texts: FloatText[] = [];
  skids: Skid[] = [];
  flashes: Flash[] = [];

  update(dt: number) {
    for (const p of this.particles) {
      p.life -= dt;
      p.x += p.vx * dt; p.y += p.vy * dt;
      const k = Math.max(0, 1 - p.drag * dt);
      p.vx *= k; p.vy *= k;
      p.size += p.grow * dt;
    }
    this.particles = this.particles.filter((p) => p.life > 0);
    for (const t of this.texts) { t.life -= dt; t.y -= 22 * dt; }
    this.texts = this.texts.filter((t) => t.life > 0);
    for (const s of this.skids) s.life -= dt;
    this.skids = this.skids.filter((s) => s.life > 0);
    if (this.skids.length > 600) this.skids.splice(0, this.skids.length - 600);
    for (const f of this.flashes) f.life -= dt;
    this.flashes = this.flashes.filter((f) => f.life > 0);
    if (this.particles.length > 900) this.particles.splice(0, this.particles.length - 900);
  }

  smoke(x: number, y: number, dark = 0.5, n = 1) {
    for (let i = 0; i < n; i++) {
      const g = Math.round(60 + (1 - dark) * 120);
      this.particles.push({ x: x + rnd(-3, 3), y: y + rnd(-3, 3), vx: rnd(-8, 8), vy: rnd(-14, -4), life: 1.4, max: 1.4, size: rnd(4, 7), grow: 9, color: `${g},${g},${g}`, kind: 'smoke', drag: 0.6 });
    }
  }
  sparks(x: number, y: number, n = 6, color = '255,210,120') {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = rnd(60, 220);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.15, 0.4), max: 0.4, size: 1.6, grow: 0, color, kind: 'spark', drag: 5 });
    }
  }
  debris(x: number, y: number, color: string, n = 5) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = rnd(40, 140);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: rnd(0.4, 0.9), max: 0.9, size: rnd(1.5, 3), grow: 0, color, kind: 'debris', drag: 4 });
    }
  }
  dust(x: number, y: number) {
    this.particles.push({ x: x + rnd(-4, 4), y: y + rnd(-4, 4), vx: rnd(-10, 10), vy: rnd(-10, 10), life: 0.6, max: 0.6, size: 3, grow: 10, color: '150,140,120', kind: 'dust', drag: 2 });
  }
  cash(x: number, y: number) {
    for (let i = 0; i < 8; i++) {
      const a = Math.random() * Math.PI * 2, s = rnd(30, 90);
      this.particles.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 30, life: 0.8, max: 0.8, size: 2.6, grow: 0, color: '110,220,120', kind: 'cash', drag: 3 });
    }
  }
  ring(x: number, y: number, color: string, size = 30) {
    this.particles.push({ x, y, vx: 0, vy: 0, life: 0.5, max: 0.5, size: 4, grow: size * 2, color, kind: 'ring', drag: 0 });
  }
  text(x: number, y: number, text: string, color = '#fff', size = 13, life = 1.4) {
    this.texts.push({ x, y, text, color, life, max: life, size });
  }
  flash(x: number, y: number, r: number, color: string, life = 0.08) {
    this.flashes.push({ x, y, r, color, life, max: life });
  }
  skid(x0: number, y0: number, x1: number, y1: number) {
    this.skids.push({ x0, y0, x1, y1, life: 8 });
  }

  drawGround(g: CanvasRenderingContext2D) {
    if (!this.skids.length) return;
    g.lineWidth = 3; g.lineCap = 'round';
    for (const s of this.skids) {
      g.strokeStyle = `rgba(10,10,10,${0.35 * Math.min(1, s.life / 3)})`;
      g.beginPath(); g.moveTo(s.x0, s.y0); g.lineTo(s.x1, s.y1); g.stroke();
    }
    g.lineCap = 'butt';
  }

  draw(g: CanvasRenderingContext2D) {
    for (const p of this.particles) {
      const a = Math.max(0, p.life / p.max);
      switch (p.kind) {
        case 'smoke': case 'dust':
          g.fillStyle = `rgba(${p.color},${0.35 * a})`;
          g.beginPath(); g.arc(p.x, p.y, p.size, 0, Math.PI * 2); g.fill();
          break;
        case 'ring':
          g.strokeStyle = `rgba(${p.color},${a})`; g.lineWidth = 2;
          g.beginPath(); g.arc(p.x, p.y, p.size, 0, Math.PI * 2); g.stroke();
          break;
        default:
          g.fillStyle = `rgba(${p.color},${a})`;
          g.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
      }
    }
  }

  drawTexts(g: CanvasRenderingContext2D) {
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const t of this.texts) {
      const a = Math.min(1, t.life / (t.max * 0.4));
      g.font = `800 ${t.size}px system-ui, sans-serif`;
      g.globalAlpha = a;
      g.lineWidth = 3; g.strokeStyle = 'rgba(0,0,0,0.75)'; g.strokeText(t.text, t.x, t.y);
      g.fillStyle = t.color; g.fillText(t.text, t.x, t.y);
      g.globalAlpha = 1;
    }
  }
}

function rnd(a: number, b: number) { return a + Math.random() * (b - a); }
