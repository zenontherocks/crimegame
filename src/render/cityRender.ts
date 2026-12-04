// Static city layer: ground, markings, buildings and small props, pre-rendered into cached chunks.
import type { City, Building, Prop } from '../world/city';
import { TILE, FLAG } from '../world/tiles';
import type { Camera } from '../core/camera';

const CHUNK = 16; // tiles per chunk side
const MAX_CACHE = 28;

export function ihash(x: number, y: number, s = 0): number {
  let h = (x * 374761393 + y * 668265263 + s * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
  else { r *= 1 + f; g *= 1 + f; b *= 1 + f; }
  return `rgb(${r | 0},${g | 0},${b | 0})`;
}

const GROUND: Record<number, string> = {
  [TILE.ROAD]: '#34363b', [TILE.SIDEWALK]: '#6a6c70', [TILE.ALLEY]: '#3d3b38', [TILE.LOT]: '#404246',
  [TILE.PLAZA]: '#76716a', [TILE.GRASS]: '#2e4a2b', [TILE.DIRT]: '#5a4936', [TILE.PIER]: '#6b5236',
  [TILE.WATER]: '#11314a', [TILE.RAIL]: '#4a4540', [TILE.WALL]: '#595856', [TILE.CONTAINER]: '#404246',
  [TILE.FENCE]: '#4f4a40', [TILE.HEDGE]: '#2e4a2b', [TILE.DUMPSTER]: '#3d3b38', [TILE.BUILDING]: '#2a2a2a', [TILE.VOID]: '#1a1a1a',
};
const CONTAINER_COLORS = ['#a9452e', '#2f68a8', '#3a8048', '#b88f28', '#6f3a80', '#7d8288'];

interface Chunk { canvas: HTMLCanvasElement; scale: number; used: number }

export class CityRenderer {
  private cache = new Map<number, Chunk>();
  private frame = 0;
  private marks: { x0: number; y0: number; x1: number; y1: number; v: boolean }[] = [];
  private stops: { x: number; y: number; w: number; h: number }[] = [];
  private bByChunk = new Map<number, Building[]>();
  private pByChunk = new Map<number, Prop[]>();
  readonly cw: number; readonly ch: number;
  scale = 1.5;

  constructor(private city: City) {
    const T = city.T;
    this.cw = Math.ceil(city.W / CHUNK); this.ch = Math.ceil(city.H / CHUNK);
    // lane markings between consecutive nodes (E and S arms only, to avoid duplicates)
    for (const a of city.nodes) {
      const e = a.arms[1];
      if (e >= 0) {
        const b = city.nodes[e];
        this.marks.push({ x0: (a.tx + 3) * T, y0: (a.ty + 1) * T, x1: (b.tx - 1) * T, y1: (a.ty + 1) * T, v: false });
        this.stops.push({ x: (b.tx - 1) * T - 3, y: (a.ty + 1) * T, w: 3, h: T });      // eastbound into b
        this.stops.push({ x: (a.tx + 3) * T, y: a.ty * T, w: 3, h: T });                // westbound into a
      }
      const s = a.arms[2];
      if (s >= 0) {
        const b = city.nodes[s];
        this.marks.push({ x0: (a.tx + 1) * T, y0: (a.ty + 3) * T, x1: (a.tx + 1) * T, y1: (b.ty - 1) * T, v: true });
        this.stops.push({ x: a.tx * T, y: (b.ty - 1) * T - 3, w: T, h: 3 });            // southbound into b
        this.stops.push({ x: (a.tx + 1) * T, y: (a.ty + 3) * T, w: T, h: 3 });          // northbound into a
      }
    }
    const key = (cx: number, cy: number) => cy * this.cw + cx;
    for (const b of city.buildings) {
      const cx0 = Math.floor((b.x - 2) / CHUNK), cx1 = Math.floor((b.x + b.w + 2) / CHUNK);
      const cy0 = Math.floor((b.y - 2) / CHUNK), cy1 = Math.floor((b.y + b.h + 2) / CHUNK);
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
        const k = key(cx, cy); const a = this.bByChunk.get(k) ?? []; a.push(b); this.bByChunk.set(k, a);
      }
    }
    for (const p of city.props) {
      if (p.kind === 'tree' || p.kind === 'crane') continue; // drawn in the dynamic layer
      const cx0 = Math.floor((p.x / T - 1) / CHUNK), cx1 = Math.floor((p.x / T + 1) / CHUNK);
      const cy0 = Math.floor((p.y / T - 1) / CHUNK), cy1 = Math.floor((p.y / T + 1) / CHUNK);
      for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
        const k = key(cx, cy); const a = this.pByChunk.get(k) ?? []; a.push(p); this.pByChunk.set(k, a);
      }
    }
  }

  /** Draw cached chunks covering the camera view (world transform must already be applied). */
  draw(ctx: CanvasRenderingContext2D, cam: Camera, budget = 2) {
    this.frame++;
    const want = Math.min(2, Math.max(0.75, cam.h / 620 * cam.dpr));
    if (Math.abs(want - this.scale) / this.scale > 0.25) { this.scale = want; this.cache.clear(); }
    const span = CHUNK * this.city.T;
    const cx0 = Math.max(0, Math.floor(cam.left / span)), cx1 = Math.min(this.cw - 1, Math.floor(cam.right / span));
    const cy0 = Math.max(0, Math.floor(cam.top / span)), cy1 = Math.min(this.ch - 1, Math.floor(cam.bottom / span));
    let built = 0;
    for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) {
      const k = cy * this.cw + cx;
      let c = this.cache.get(k);
      if (!c) { c = this.build(cx, cy); this.cache.set(k, c); built++; }
      c.used = this.frame;
      ctx.drawImage(c.canvas, cx * span, cy * span, span, span);
    }
    // pre-build one neighbouring chunk per frame to avoid hitches when moving
    if (built < budget) {
      outer: for (let cy = cy0 - 1; cy <= cy1 + 1; cy++) for (let cx = cx0 - 1; cx <= cx1 + 1; cx++) {
        if (cx < 0 || cy < 0 || cx >= this.cw || cy >= this.ch) continue;
        const k = cy * this.cw + cx;
        if (!this.cache.has(k)) { const c = this.build(cx, cy); c.used = this.frame; this.cache.set(k, c); break outer; }
      }
    }
    if (this.cache.size > MAX_CACHE) {
      const old = [...this.cache.entries()].sort((a, b) => a[1].used - b[1].used);
      for (let i = 0; i < old.length - MAX_CACHE; i++) this.cache.delete(old[i][0]);
    }
  }

  /** Areas outside the map: rail yard (W), freeway (N), bay and harbor (E, S). */
  drawOutside(ctx: CanvasRenderingContext2D, cam: Camera) {
    const c = this.city, Wd = c.W * c.T, Hd = c.H * c.T;
    const l = cam.left - 10, r = cam.right + 10, t = cam.top - 10, b = cam.bottom + 10;
    ctx.fillStyle = GROUND[TILE.RAIL];
    if (l < 0) ctx.fillRect(l, Math.max(t, 0), -l, Math.min(b, Hd) - Math.max(t, 0));
    ctx.fillStyle = '#3f3f3e';
    if (t < 0) ctx.fillRect(l, t, r - l, -t);
    ctx.fillStyle = GROUND[TILE.WATER];
    if (r > Wd) ctx.fillRect(Wd, t, r - Wd, b - t);
    if (b > Hd) ctx.fillRect(l, Hd, r - l, b - Hd);
  }

  private build(cx: number, cy: number): Chunk {
    const c = this.city, T = c.T, span = CHUNK * T;
    const canvas = document.createElement('canvas');
    canvas.width = Math.ceil(span * this.scale); canvas.height = Math.ceil(span * this.scale);
    const g = canvas.getContext('2d')!;
    g.setTransform(this.scale, 0, 0, this.scale, -cx * span * this.scale, -cy * span * this.scale);
    const x0 = cx * CHUNK, y0 = cy * CHUNK;
    for (let ty = y0; ty < y0 + CHUNK && ty < c.H; ty++) for (let tx = x0; tx < x0 + CHUNK && tx < c.W; tx++) this.tile(g, tx, ty);
    const rx0 = x0 * T, ry0 = y0 * T, rx1 = rx0 + span, ry1 = ry0 + span;
    // lane markings and stop lines
    g.strokeStyle = 'rgba(214,176,58,0.75)'; g.lineWidth = 2; g.setLineDash([14, 10]);
    g.beginPath();
    for (const m of this.marks) {
      if (Math.max(m.x0, m.x1) < rx0 || Math.min(m.x0, m.x1) > rx1 || Math.max(m.y0, m.y1) < ry0 || Math.min(m.y0, m.y1) > ry1) continue;
      g.moveTo(m.x0, m.y0); g.lineTo(m.x1, m.y1);
    }
    g.stroke(); g.setLineDash([]);
    g.fillStyle = 'rgba(220,220,214,0.55)';
    for (const s of this.stops) if (s.x < rx1 && s.x + s.w > rx0 && s.y < ry1 && s.y + s.h > ry0) g.fillRect(s.x, s.y, s.w, s.h);
    const list = this.bByChunk.get(cy * this.cw + cx) ?? [];
    for (const b of list) this.shadow(g, b);
    for (const b of list) this.building(g, b);
    for (const p of this.pByChunk.get(cy * this.cw + cx) ?? []) this.prop(g, p);
    return { canvas, scale: this.scale, used: 0 };
  }

  private tile(g: CanvasRenderingContext2D, tx: number, ty: number) {
    const c = this.city, T = c.T, i = ty * c.W + tx, t = c.tiles[i], x = tx * T, y = ty * T;
    const h = ihash(tx, ty);
    const at = (dx: number, dy: number) => {
      const nx = tx + dx, ny = ty + dy;
      return nx < 0 || ny < 0 || nx >= c.W || ny >= c.H ? TILE.WALL : c.tiles[ny * c.W + nx];
    };
    let base = GROUND[t] ?? '#222';
    if (t === TILE.FENCE || t === TILE.DUMPSTER || t === TILE.HEDGE) {
      // draw the ground the object stands on
      const n = [at(0, -1), at(1, 0), at(0, 1), at(-1, 0)].find((v) => v === TILE.DIRT || v === TILE.GRASS || v === TILE.LOT || v === TILE.ALLEY || v === TILE.SIDEWALK);
      base = GROUND[n ?? TILE.DIRT];
    }
    g.fillStyle = shade(base, (h - 0.5) * 0.08);
    g.fillRect(x, y, T + 0.5, T + 0.5);
    switch (t) {
      case TILE.SIDEWALK: {
        g.fillStyle = 'rgba(0,0,0,0.12)';
        g.fillRect(x + 15.5, y, 1, T); g.fillRect(x, y + 15.5, T, 1);
        g.fillStyle = '#8d8f92';
        if (at(0, -1) === TILE.ROAD) g.fillRect(x, y, T, 2.5);
        if (at(0, 1) === TILE.ROAD) g.fillRect(x, y + T - 2.5, T, 2.5);
        if (at(-1, 0) === TILE.ROAD) g.fillRect(x, y, 2.5, T);
        if (at(1, 0) === TILE.ROAD) g.fillRect(x + T - 2.5, y, 2.5, T);
        break;
      }
      case TILE.ROAD: {
        if (h > 0.82) { g.fillStyle = 'rgba(0,0,0,0.18)'; g.beginPath(); g.ellipse(x + h * 20 + 4, y + ((h * 97) % 1) * 20 + 6, 6, 3, h * 3, 0, 6.3); g.fill(); }
        if (c.flags[i] & FLAG.CROSSWALK) {
          g.fillStyle = 'rgba(225,225,218,0.7)';
          const horizontalCrossing = at(-1, 0) !== TILE.ROAD || at(1, 0) !== TILE.ROAD;
          if (horizontalCrossing) for (let k = 2; k < T; k += 8) g.fillRect(x + k, y + 3, 4, T - 6);
          else for (let k = 2; k < T; k += 8) g.fillRect(x + 3, y + k, T - 6, 4);
        }
        break;
      }
      case TILE.ALLEY:
        if (h > 0.7) { g.fillStyle = 'rgba(0,0,0,0.2)'; g.fillRect(x + h * 18, y + 6, 8, 5); }
        break;
      case TILE.LOT:
        if (c.flags[i] & FLAG.DRIVEWAY) { g.fillStyle = '#4a4b4e'; g.fillRect(x + 2, y, T - 4, T); }
        break;
      case TILE.PLAZA:
        g.fillStyle = 'rgba(0,0,0,0.08)';
        if ((tx + ty) % 2 === 0) g.fillRect(x, y, T, T);
        g.fillStyle = 'rgba(255,255,255,0.05)'; g.fillRect(x, y, T, 1);
        break;
      case TILE.GRASS:
        g.fillStyle = 'rgba(80,130,60,0.25)';
        for (let k = 0; k < 4; k++) g.fillRect(x + ihash(tx, ty, k) * 28, y + ihash(ty, tx, k) * 28, 3, 3);
        break;
      case TILE.DIRT:
        g.fillStyle = 'rgba(0,0,0,0.15)';
        for (let k = 0; k < 3; k++) g.fillRect(x + ihash(tx, ty, k) * 26, y + ihash(ty, tx, k) * 26, 5, 3);
        break;
      case TILE.PIER:
        g.fillStyle = 'rgba(0,0,0,0.25)';
        for (let k = 0; k < T; k += 8) g.fillRect(x, y + k, T, 1);
        break;
      case TILE.WATER:
        g.strokeStyle = 'rgba(120,170,210,0.12)'; g.lineWidth = 1.2;
        g.beginPath(); g.moveTo(x + 4, y + 10 + h * 8); g.quadraticCurveTo(x + 12, y + 6 + h * 8, x + 20, y + 10 + h * 8); g.stroke();
        break;
      case TILE.RAIL:
        g.fillStyle = '#3b2f25';
        for (let k = 2; k < T; k += 8) g.fillRect(x + 4, y + k, T - 8, 3);
        g.fillStyle = '#8d8f93'; g.fillRect(x + 8, y, 2, T); g.fillRect(x + 22, y, 2, T);
        break;
      case TILE.WALL: {
        if (ty < 3) { // freeway embankment
          g.fillStyle = ty === 2 ? '#6a6965' : '#47474a'; g.fillRect(x, y, T, T);
          if (ty === 0) { g.fillStyle = 'rgba(230,200,90,0.35)'; g.fillRect(x, y + 14, T, 2); }
          if (ty === 2) { g.fillStyle = '#7d7c77'; g.fillRect(x, y + T - 4, T, 4); }
        } else if (tx >= c.W - 3 || ty >= c.H - 3) { // seawall
          g.fillStyle = '#7f7a6e'; g.fillRect(x, y, T, T);
          g.fillStyle = '#9b968a'; g.fillRect(tx >= c.W - 3 && ty < c.H - 3 ? x + T - 5 : x, ty >= c.H - 3 && tx < c.W - 3 ? y + T - 5 : y, tx >= c.W - 3 && ty < c.H - 3 ? 5 : T, ty >= c.H - 3 && tx < c.W - 3 ? 5 : T);
        } else {
          g.fillStyle = '#5c5a56'; g.fillRect(x, y, T, T);
        }
        break;
      }
      case TILE.CONTAINER: {
        let s = tx; while (at(s - tx - 1, 0) === TILE.CONTAINER) s--;
        g.fillStyle = CONTAINER_COLORS[Math.floor(ihash(s, ty, 3) * CONTAINER_COLORS.length)];
        g.fillRect(x, y + 3, T, T - 6);
        g.fillStyle = 'rgba(0,0,0,0.22)';
        for (let k = 3; k < T; k += 5) g.fillRect(x + k, y + 3, 1.2, T - 6);
        if (at(-1, 0) !== TILE.CONTAINER) g.fillRect(x, y + 3, 2, T - 6);
        if (at(1, 0) !== TILE.CONTAINER) g.fillRect(x + T - 2, y + 3, 2, T - 6);
        break;
      }
      case TILE.FENCE: {
        g.strokeStyle = 'rgba(170,176,182,0.85)'; g.lineWidth = 1.5;
        const vert = at(0, -1) === TILE.FENCE || at(0, 1) === TILE.FENCE;
        const horiz = at(-1, 0) === TILE.FENCE || at(1, 0) === TILE.FENCE || !vert;
        g.beginPath();
        if (horiz) { g.moveTo(at(-1, 0) === TILE.FENCE ? x : x + 16, y + 16); g.lineTo(at(1, 0) === TILE.FENCE ? x + T : x + 16, y + 16); }
        if (vert) { g.moveTo(x + 16, at(0, -1) === TILE.FENCE ? y : y + 16); g.lineTo(x + 16, at(0, 1) === TILE.FENCE ? y + T : y + 16); }
        g.stroke();
        g.fillStyle = '#8b9096'; g.fillRect(x + 14, y + 14, 4, 4);
        break;
      }
      case TILE.HEDGE: {
        g.fillStyle = '#21391d';
        g.beginPath(); g.roundRect(x + 1, y + 1, T - 2, T - 2, 9); g.fill();
        g.fillStyle = '#2f5428';
        g.beginPath(); g.arc(x + 11, y + 11, 7, 0, 6.3); g.arc(x + 21, y + 20, 6, 0, 6.3); g.fill();
        break;
      }
      case TILE.DUMPSTER: {
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(x + 6, y + 9, 24, 18);
        g.fillStyle = '#2d5e3c'; g.fillRect(x + 4, y + 7, 24, 18);
        g.fillStyle = '#244b30'; g.fillRect(x + 4, y + 7, 24, 5);
        g.fillStyle = 'rgba(255,255,255,0.15)'; g.fillRect(x + 4, y + 13, 24, 1);
        break;
      }
    }
  }

  private shadow(g: CanvasRenderingContext2D, b: Building) {
    const T = this.city.T, s = 3 + b.height * 4.5;
    g.fillStyle = 'rgba(0,0,0,0.33)';
    g.beginPath();
    const x = b.x * T, y = b.y * T, w = b.w * T, h = b.h * T;
    g.moveTo(x + w, y); g.lineTo(x + w + s, y + s); g.lineTo(x + w + s, y + h + s); g.lineTo(x + s, y + h + s); g.lineTo(x, y + h); g.lineTo(x + w, y + h);
    g.closePath(); g.fill();
  }

  private building(g: CanvasRenderingContext2D, b: Building) {
    const T = this.city.T;
    const x = b.x * T, y = b.y * T, w = b.w * T, h = b.h * T;
    const r = (k: number) => ihash(b.id, k, 7);
    let roof = b.roof;
    if (b.kind === 'bank') roof = '#b9b2a0';
    if (b.kind === 'police') roof = '#3b4a66';
    if (b.kind === 'casino') roof = '#5a3b2a';
    if (b.kind === 'safehouse') roof = '#4a4038';
    g.fillStyle = roof;
    g.fillRect(x, y, w, h);
    const pitched = b.kind === 'house' || b.kind === 'mansion';
    if (pitched) {
      // ridge along the long axis, two shaded halves
      g.fillStyle = 'rgba(0,0,0,0.22)';
      if (w >= h) g.fillRect(x, y + h / 2, w, h / 2); else g.fillRect(x + w / 2, y, w / 2, h);
      g.strokeStyle = shade(roof, 0.25); g.lineWidth = 2;
      g.beginPath();
      if (w >= h) { g.moveTo(x + h / 2, y + h / 2); g.lineTo(x + w - h / 2, y + h / 2); g.moveTo(x, y); g.lineTo(x + h / 2, y + h / 2); g.lineTo(x, y + h); g.moveTo(x + w, y); g.lineTo(x + w - h / 2, y + h / 2); g.lineTo(x + w, y + h); }
      else { g.moveTo(x + w / 2, y + w / 2); g.lineTo(x + w / 2, y + h - w / 2); g.moveTo(x, y); g.lineTo(x + w / 2, y + w / 2); g.lineTo(x + w, y); g.moveTo(x, y + h); g.lineTo(x + w / 2, y + h - w / 2); g.lineTo(x + w, y + h); }
      g.stroke();
    } else {
      // parapet
      g.strokeStyle = shade(roof, 0.18); g.lineWidth = 3;
      g.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
      g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 1;
      g.strokeRect(x + 4, y + 4, w - 8, h - 8);
      if (b.kind === 'warehouse') {
        g.strokeStyle = 'rgba(0,0,0,0.18)'; g.lineWidth = 1;
        g.beginPath();
        if (w >= h) for (let k = x + 8; k < x + w - 4; k += 7) { g.moveTo(k, y + 4); g.lineTo(k, y + h - 4); }
        else for (let k = y + 8; k < y + h - 4; k += 7) { g.moveTo(x + 4, k); g.lineTo(x + w - 4, k); }
        g.stroke();
      }
      // rooftop details
      const n = Math.floor((w * h) / 2400) + 1;
      for (let k = 0; k < n; k++) {
        const dx = x + 8 + r(k) * (w - 30), dy = y + 8 + r(k + 50) * (h - 30);
        const kind = r(k + 100);
        if (kind < 0.45) { g.fillStyle = '#6d7175'; g.fillRect(dx, dy, 12, 9); g.fillStyle = '#4b4f53'; g.beginPath(); g.arc(dx + 6, dy + 4.5, 3, 0, 6.3); g.fill(); }
        else if (kind < 0.7) { g.fillStyle = '#7d8a96'; g.fillRect(dx, dy, 14, 10); g.fillStyle = 'rgba(160,200,230,0.35)'; g.fillRect(dx + 2, dy + 2, 10, 6); }
        else if (kind < 0.85 && (b.kind === 'apartment' || b.kind === 'tower' || b.kind === 'office')) { g.fillStyle = '#5b4c3e'; g.beginPath(); g.arc(dx + 8, dy + 8, 8, 0, 6.3); g.fill(); g.strokeStyle = '#3e3329'; g.stroke(); }
        else { g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(dx, dy, 18, 14); }
      }
      if (b.kind === 'tower' && w >= 6 * T && h >= 5 * T) {
        const hx = x + w / 2, hy = y + h / 2;
        g.strokeStyle = 'rgba(230,220,120,0.6)'; g.lineWidth = 2.5;
        g.beginPath(); g.arc(hx, hy, 26, 0, 6.3); g.stroke();
        g.fillStyle = 'rgba(230,220,120,0.6)'; g.font = 'bold 26px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.fillText('H', hx, hy + 1);
      }
      if (b.kind === 'police') { g.fillStyle = '#5b8cff'; g.fillRect(x + 4, y + 4, w - 8, 6); }
      if (b.kind === 'casino') { g.strokeStyle = '#e1b94a'; g.lineWidth = 2; g.strokeRect(x + 7, y + 7, w - 14, h - 14); }
    }
    // front facade: awning for street-level shops, door
    const d = b.door, fx = [0, 1, 0, -1][d.dir], fy = [-1, 0, 1, 0][d.dir];
    const shopfront = ['corner_store', 'liquor', 'diner', 'bar', 'shop', 'jewelry', 'armory', 'hardware', 'outfitter', 'arcade', 'club'].includes(b.kind);
    if (shopfront) {
      const awn = b.neon ?? ['#a33a2e', '#2e6aa3', '#2e8a5c', '#b8862e', '#7a3a8a'][Math.floor(r(9) * 5)];
      g.fillStyle = awn;
      if (d.dir === 0) g.fillRect(x + 4, y - 6, w - 8, 6);
      if (d.dir === 2) g.fillRect(x + 4, y + h, w - 8, 6);
      if (d.dir === 3) g.fillRect(x - 6, y + 4, 6, h - 8);
      if (d.dir === 1) g.fillRect(x + w, y + 4, 6, h - 8);
      g.fillStyle = 'rgba(255,255,255,0.35)';
      if (d.dir === 0 || d.dir === 2) for (let k = x + 8; k < x + w - 8; k += 8) g.fillRect(k, d.dir === 0 ? y - 6 : y + h, 3, 6);
      else for (let k = y + 8; k < y + h - 8; k += 8) g.fillRect(d.dir === 3 ? x - 6 : x + w, k, 6, 3);
    }
    const dcx = (d.tx + 0.5) * T + fx * (T / 2), dcy = (d.ty + 0.5) * T + fy * (T / 2);
    g.fillStyle = '#1a1512';
    if (fx === 0) g.fillRect(dcx - 8, dcy - (fy < 0 ? 0 : 4), 16, 4); else g.fillRect(dcx - (fx < 0 ? 0 : 4), dcy - 8, 4, 16);
    g.fillStyle = b.kind === 'safehouse' ? '#f2c94c' : 'rgba(255,214,140,0.8)';
    if (fx === 0) g.fillRect(dcx - 7, dcy - (fy < 0 ? -1 : 2), 14, 1.5); else g.fillRect(dcx - (fx < 0 ? -1 : 2), dcy - 7, 1.5, 14);
    // sign
    if (b.name && b.kind !== 'safehouse') {
      const fs = Math.min(13, Math.max(8, (Math.max(w, h) / Math.max(4, b.name.length)) * 1.35));
      g.font = `bold ${fs}px system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const sx = x + w / 2 - fx * 0, sy = y + h / 2;
      const tx = d.dir === 0 ? sx : d.dir === 2 ? sx : sx, ty = d.dir === 0 ? y + 14 : d.dir === 2 ? y + h - 14 : sy;
      g.fillStyle = 'rgba(0,0,0,0.55)';
      const tw = g.measureText(b.name).width;
      if (d.dir === 1 || d.dir === 3) {
        g.save(); g.translate(d.dir === 3 ? x + 14 : x + w - 14, sy); g.rotate(-Math.PI / 2);
        g.fillRect(-tw / 2 - 3, -fs / 2 - 2, tw + 6, fs + 4);
        g.fillStyle = b.neon ?? '#efe6c8'; g.fillText(b.name, 0, 0.5); g.restore();
      } else {
        g.fillRect(tx - tw / 2 - 3, ty - fs / 2 - 2, tw + 6, fs + 4);
        g.fillStyle = b.neon ?? '#efe6c8'; g.fillText(b.name, tx, ty + 0.5);
      }
    }
  }

  private prop(g: CanvasRenderingContext2D, p: Prop) {
    switch (p.kind) {
      case 'streetlight': {
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.beginPath(); g.arc(p.x + 2, p.y + 2, 3.5, 0, 6.3); g.fill();
        g.strokeStyle = '#2b2d30'; g.lineWidth = 2;
        g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x + Math.cos(p.angle) * 9, p.y + Math.sin(p.angle) * 9); g.stroke();
        g.fillStyle = '#3a3c40'; g.beginPath(); g.arc(p.x, p.y, 3, 0, 6.3); g.fill();
        g.fillStyle = '#ffe9b0'; g.beginPath(); g.arc(p.x + Math.cos(p.angle) * 9, p.y + Math.sin(p.angle) * 9, 2.5, 0, 6.3); g.fill();
        break;
      }
      case 'bench':
        g.fillStyle = '#5b4632'; g.fillRect(p.x - 10, p.y - 3, 20, 6);
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(p.x - 10, p.y, 20, 1);
        break;
      case 'planter':
        g.fillStyle = '#5c5750'; g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.3); g.fill();
        g.fillStyle = '#35602e'; g.beginPath(); g.arc(p.x, p.y, p.r - 3, 0, 6.3); g.fill();
        break;
      case 'hoop':
        g.fillStyle = '#ddd'; g.fillRect(p.x - 1, p.y - 8, 2, 16);
        g.strokeStyle = '#e06a2a'; g.lineWidth = 1.5; g.beginPath(); g.arc(p.x + Math.cos(p.angle) * 5, p.y, 4, 0, 6.3); g.stroke();
        break;
      case 'bollard':
        g.fillStyle = '#2a2a2a'; g.beginPath(); g.arc(p.x, p.y, 3, 0, 6.3); g.fill();
        break;
      case 'pallet':
        g.save(); g.translate(p.x, p.y); g.rotate(p.angle);
        g.fillStyle = '#8a6a3e'; g.fillRect(-11, -8, 22, 16);
        g.fillStyle = '#b87333'; for (let k = -9; k < 9; k += 4) g.fillRect(-9, k, 18, 2);
        g.restore();
        break;
      case 'hydrant':
        g.fillStyle = '#b8322a'; g.beginPath(); g.arc(p.x, p.y, 3.5, 0, 6.3); g.fill();
        break;
      default: break;
    }
  }
}
