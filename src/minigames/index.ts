// The six minigames (GDD B.10; minigames.json). Each is a small state machine driven by update(dt) and key events,
// so the rules are unit-testable; draw() renders it on a canvas inside the minigame modal.
// Outcomes: 'fail', 'success', or 'crit' (a flawless run, +25 % payout). Esc backs out (counts as a failure).
import { DATA } from '../data';
import type { MinigameId } from '../data';
import type { MinigameSetup } from '../systems/rules';
import { Rng } from '../core/rng';
import { clamp } from '../core/math';

export type MgState = 'play' | 'success' | 'fail';
export type MgResult = 'fail' | 'success' | 'crit';
export type Sfx = (name: string) => void;

export abstract class Minigame {
  abstract readonly id: MinigameId;
  state: MgState = 'play';
  flawless = true;
  /** Seconds since start. */
  t = 0;
  /** Short status line under the board. */
  message = '';
  protected sfx: Sfx;
  constructor(protected p: Record<string, number>, protected rng: Rng, sfx?: Sfx) { this.sfx = sfx ?? (() => {}); }
  get name(): string { return DATA.minigame[this.id].name; }
  get goal(): string { return DATA.minigame[this.id].goal; }
  get controls(): string { return DATA.minigame[this.id].controls; }
  get result(): MgResult | null { return this.state === 'play' ? null : this.state === 'fail' ? 'fail' : this.flawless ? 'crit' : 'success'; }
  update(dt: number) { if (this.state !== 'play') return; this.t += dt; this.step(dt); }
  /** Handle a key; returns true if it was used. */
  key(code: string, down: boolean): boolean {
    if (this.state !== 'play') return false;
    if (down && code === 'Escape') { this.lose('You backed out.'); return true; }
    return this.onKey(code, down);
  }
  protected abstract step(dt: number): void;
  protected abstract onKey(code: string, down: boolean): boolean;
  abstract draw(g: CanvasRenderingContext2D, w: number, h: number): void;
  /** 0..1 time pressure for the shared timer bar (or -1 when untimed). */
  abstract timeLeft(): number;
  protected win(msg = 'Done!') { this.state = 'success'; this.message = msg; this.sfx('mg_success'); }
  protected lose(msg: string) { this.state = 'fail'; this.message = msg; this.sfx('mg_fail'); }
}

const isAction = (c: string) => c === 'Space' || c === 'KeyE' || c === 'Enter';
/** Triangle wave 0..1..0 with the given sweeps per second (one sweep = one end to the other). */
const tri = (t: number, sweepsPerSec: number) => { const x = (t * sweepsPerSec) % 2; return x < 1 ? x : 2 - x; };

// ------------------------------------------------------------------ Pin Tumbler (lockpick)

export class Lockpick extends Minigame {
  readonly id = 'lockpick' as const;
  pin = 0;
  picks: number;
  zones: number[] = [];
  phase = 0;
  time: number;
  constructor(p: Record<string, number>, rng: Rng, sfx?: Sfx) {
    super(p, rng, sfx);
    this.picks = p.picks; this.time = p.time;
    for (let i = 0; i < p.pins; i++) this.zones.push(rng.range(0.2 + p.zone / 2, 0.8 - p.zone / 2));
    this.message = 'Space / E when the marker is in the gold band.';
  }
  /** Marker position 0..1 (one sweep per 1/speed seconds). */
  get marker() { return tri(this.phase, this.p.speed); }
  inZone(): boolean { return Math.abs(this.marker - this.zones[this.pin]) <= this.p.zone / 2; }
  protected step(dt: number) {
    this.phase += dt;
    this.time -= dt;
    if (this.time <= 0) this.lose('Too slow — someone’s coming.');
  }
  protected onKey(code: string, down: boolean) {
    if (!down || !isAction(code)) return false;
    if (this.inZone()) {
      this.pin++; this.sfx('mg_click');
      if (this.pin >= this.p.pins) this.win('The lock turns.');
      else { this.phase = this.rng.range(0, 2); this.message = `Pin ${this.pin} set.`; }
    } else {
      this.picks--; this.flawless = false; this.sfx('mg_bad');
      if (this.picks <= 0) this.lose('Your last pick snapped.');
      else this.message = `Snapped a pick — ${this.picks} left.`;
    }
    return true;
  }
  timeLeft() { return clamp(this.time / this.p.time, 0, 1); }
  draw(g: CanvasRenderingContext2D, w: number, h: number) {
    const n = this.p.pins, colW = Math.min(70, (w - 40) / n), x0 = w / 2 - (colW * n) / 2, top = 30, bh = h - 90;
    for (let i = 0; i < n; i++) {
      const x = x0 + i * colW + 8, cw = colW - 16;
      g.fillStyle = '#1a1d26'; g.fillRect(x, top, cw, bh);
      const zy = top + (1 - this.zones[i]) * bh;
      const zh = this.p.zone * bh;
      g.fillStyle = i < this.pin ? 'rgba(139,227,106,0.35)' : i === this.pin ? 'rgba(255,209,102,0.45)' : 'rgba(255,209,102,0.12)';
      g.fillRect(x, zy - zh / 2, cw, zh);
      if (i < this.pin) { g.fillStyle = '#8be36a'; g.fillRect(x + 4, zy - 4, cw - 8, 8); }
      if (i === this.pin && this.state === 'play') {
        const my = top + (1 - this.marker) * bh;
        g.fillStyle = this.inZone() ? '#ffffff' : '#ff9f43';
        g.fillRect(x - 4, my - 3, cw + 8, 6);
      }
    }
    g.fillStyle = '#c9d1e0'; g.font = '600 13px system-ui, sans-serif'; g.textAlign = 'left';
    g.fillText(`Picks: ${'▮'.repeat(Math.max(0, this.picks))}`, 16, h - 40);
    g.textAlign = 'right'; g.fillText(`Pin ${Math.min(this.pin + 1, n)} / ${n}`, w - 16, h - 40);
  }
}

// ------------------------------------------------------------------ Dial Work (safecrack)

export class Safecrack extends Minigame {
  readonly id = 'safecrack' as const;
  static readonly TICKS = 40;
  dial = 0;
  combo: number[] = [];
  index = 0;
  time: number;
  private hold = 0;
  private dir = 0;
  private repeat = 0;
  constructor(p: Record<string, number>, rng: Rng, sfx?: Sfx) {
    super(p, rng, sfx);
    this.time = p.time;
    let last = 0;
    for (let i = 0; i < p.numbers; i++) {
      let n = rng.int(0, Safecrack.TICKS - 1);
      while (Math.abs(n - last) < 6) n = rng.int(0, Safecrack.TICKS - 1);
      this.combo.push(n); last = n;
    }
    this.message = 'Turn with A/D or ←/→. Space locks in a number when it clicks.';
  }
  /** Shortest tick distance from the dial to the current number. */
  get offset(): number {
    const d = Math.abs(this.dial - this.combo[this.index]) % Safecrack.TICKS;
    return Math.min(d, Safecrack.TICKS - d);
  }
  get clicking(): boolean { return this.offset <= this.p.tolerance; }
  /** 0..1 how strongly the tumbler is felt (stethoscope meter). */
  get feel(): number { return clamp(1 - this.offset / (this.p.tolerance + 5), 0, 1); }
  turn(d: number) {
    const was = this.clicking;
    this.dial = (this.dial + d + Safecrack.TICKS) % Safecrack.TICKS;
    this.sfx(this.clicking && !was ? 'mg_click' : 'mg_tick');
  }
  protected step(dt: number) {
    this.time -= dt;
    if (this.time <= 0) { this.lose('Out of time.'); return; }
    if (this.dir !== 0) {
      this.hold += dt;
      if (this.hold > 0.28) {
        this.repeat += dt;
        while (this.repeat > 0.07) { this.repeat -= 0.07; this.turn(this.dir); }
      }
    }
  }
  protected onKey(code: string, down: boolean) {
    const d = code === 'KeyA' || code === 'ArrowLeft' ? -1 : code === 'KeyD' || code === 'ArrowRight' ? 1 : 0;
    if (d) {
      if (down) { if (this.dir !== d) { this.dir = d; this.hold = 0; this.repeat = 0; this.turn(d); } }
      else if (this.dir === d) this.dir = 0;
      return true;
    }
    if (!down || !isAction(code)) return false;
    if (this.clicking) {
      this.index++; this.sfx('mg_lock');
      if (this.index >= this.combo.length) this.win('The safe swings open.');
      else this.message = `Number ${this.index} locked. Now the next one.`;
    } else {
      this.flawless = false; this.time -= 3; this.sfx('mg_bad');
      this.message = 'Wrong — the tumblers reset a little (−3 s).';
    }
    return true;
  }
  timeLeft() { return clamp(this.time / this.p.time, 0, 1); }
  draw(g: CanvasRenderingContext2D, w: number, h: number) {
    const cx = w / 2 - 70, cy = h / 2 - 10, r = Math.min(90, h / 2 - 30);
    g.fillStyle = '#20242e'; g.beginPath(); g.arc(cx, cy, r + 10, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2d323e'; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
    g.save(); g.translate(cx, cy); g.rotate((-this.dial / Safecrack.TICKS) * Math.PI * 2);
    for (let i = 0; i < Safecrack.TICKS; i++) {
      const a = (i / Safecrack.TICKS) * Math.PI * 2 - Math.PI / 2;
      const big = i % 5 === 0;
      g.strokeStyle = big ? '#d7dce6' : '#7d8597'; g.lineWidth = big ? 2 : 1;
      g.beginPath(); g.moveTo(Math.cos(a) * (r - (big ? 14 : 8)), Math.sin(a) * (r - (big ? 14 : 8))); g.lineTo(Math.cos(a) * (r - 2), Math.sin(a) * (r - 2)); g.stroke();
      if (big) { g.fillStyle = '#d7dce6'; g.font = '600 10px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(i), Math.cos(a) * (r - 26), Math.sin(a) * (r - 26)); }
    }
    g.restore();
    g.fillStyle = '#ffd166'; g.beginPath(); g.moveTo(cx, cy - r - 12); g.lineTo(cx - 6, cy - r - 22); g.lineTo(cx + 6, cy - r - 22); g.fill();
    // stethoscope meter
    const mx = w / 2 + 70, my = 40, mh = h - 110;
    g.fillStyle = '#1a1d26'; g.fillRect(mx, my, 26, mh);
    const f = this.state === 'play' ? this.feel : 0;
    g.fillStyle = this.clicking && this.state === 'play' ? '#8be36a' : '#5fd3ff';
    g.fillRect(mx, my + mh * (1 - f), 26, mh * f);
    g.fillStyle = '#c9d1e0'; g.font = '600 12px system-ui'; g.textAlign = 'left';
    g.fillText(this.clicking && this.state === 'play' ? 'CLICK' : 'listen…', mx + 34, my + 14);
    for (let i = 0; i < this.combo.length; i++) {
      g.fillStyle = i < this.index ? '#8be36a' : i === this.index ? '#ffd166' : '#3a4050';
      g.fillRect(mx + 34 + i * 22, my + 30, 16, 16);
    }
    g.textAlign = 'center'; g.fillStyle = '#ffffff'; g.font = '800 20px system-ui';
    g.fillText(String(this.dial).padStart(2, '0'), cx, cy + 6);
  }
}

// ------------------------------------------------------------------ The Lift (pickpocket)

export class Pickpocket extends Minigame {
  readonly id = 'pickpocket' as const;
  grabs = 0;
  suspicion = 0;
  zoneAt: number;
  phase = 0;
  constructor(p: Record<string, number>, rng: Rng, sfx?: Sfx) {
    super(p, rng, sfx);
    this.zoneAt = rng.range(0.15 + p.zone / 2, 0.85 - p.zone / 2);
    this.message = 'Space when the cursor is in the slack.';
  }
  get cursor() { return tri(this.phase, this.p.cursorSpeed); }
  inZone() { return Math.abs(this.cursor - this.zoneAt) <= this.p.zone / 2; }
  protected step(dt: number) {
    this.phase += dt;
    this.suspicion += this.p.suspicionRate * dt;
    if (this.suspicion >= 1) this.lose('They felt it — “Hey!”');
  }
  protected onKey(code: string, down: boolean) {
    if (!down || !isAction(code)) return false;
    if (this.inZone()) {
      this.grabs++; this.sfx('mg_click');
      if (this.grabs >= this.p.grabs) this.win('Clean lift.');
      else { this.zoneAt = this.rng.range(0.15 + this.p.zone / 2, 0.85 - this.p.zone / 2); this.message = 'Got one. Again…'; }
    } else {
      this.flawless = false; this.suspicion += this.p.missPenalty; this.sfx('mg_bad');
      this.message = 'Fumbled — they shift their coat.';
      if (this.suspicion >= 1) this.lose('They felt it — “Hey!”');
    }
    return true;
  }
  timeLeft() { return clamp(1 - this.suspicion, 0, 1); }
  draw(g: CanvasRenderingContext2D, w: number, h: number) {
    const x0 = 40, bw = w - 80, y = h / 2 - 30;
    g.fillStyle = '#1a1d26'; g.fillRect(x0, y, bw, 34);
    g.fillStyle = 'rgba(139,227,106,0.45)'; g.fillRect(x0 + (this.zoneAt - this.p.zone / 2) * bw, y, this.p.zone * bw, 34);
    if (this.state === 'play') { g.fillStyle = this.inZone() ? '#ffffff' : '#ffd166'; g.fillRect(x0 + this.cursor * bw - 3, y - 6, 6, 46); }
    g.fillStyle = '#c9d1e0'; g.font = '600 12px system-ui'; g.textAlign = 'left';
    g.fillText('Suspicion', x0, y + 70);
    g.fillStyle = '#2a2f3b'; g.fillRect(x0 + 80, y + 60, bw - 80, 12);
    g.fillStyle = this.suspicion > 0.7 ? '#ff5d5d' : '#ff9f43'; g.fillRect(x0 + 80, y + 60, (bw - 80) * clamp(this.suspicion, 0, 1), 12);
    g.textAlign = 'right'; g.fillStyle = '#c9d1e0';
    g.fillText(`Lifts ${this.grabs} / ${this.p.grabs}`, x0 + bw, y - 14);
  }
}

// ------------------------------------------------------------------ Packet Sync (hack)

const ARROWS: Record<string, number> = { ArrowUp: 0, KeyW: 0, ArrowRight: 1, KeyD: 1, ArrowDown: 2, KeyS: 2, ArrowLeft: 3, KeyA: 3 };
const GLYPH = ['↑', '→', '↓', '←'];

export class Hack extends Minigame {
  readonly id = 'hack' as const;
  seq: number[] = [];
  index = 0;
  trace: number;
  constructor(p: Record<string, number>, rng: Rng, sfx?: Sfx) {
    super(p, rng, sfx);
    const n = Math.max(3, Math.round(p.length));
    for (let i = 0; i < n; i++) this.seq.push(rng.int(0, 3));
    this.trace = p.time;
    this.message = 'Enter the packets in order (arrows / WASD).';
  }
  protected step(dt: number) {
    this.trace -= dt;
    if (this.trace <= 0) this.lose('Trace complete — connection dropped.');
  }
  protected onKey(code: string, down: boolean) {
    if (!down || !(code in ARROWS)) return false;
    if (ARROWS[code] === this.seq[this.index]) {
      this.index++; this.sfx('mg_tick');
      if (this.index >= this.seq.length) this.win('Synced. You’re in.');
    } else {
      this.flawless = false; this.trace -= this.p.wrongPenalty; this.sfx('mg_bad');
      this.message = `Bad packet (−${this.p.wrongPenalty} s).`;
      if (this.trace <= 0) this.lose('Trace complete — connection dropped.');
    }
    return true;
  }
  timeLeft() { return clamp(this.trace / this.p.time, 0, 1); }
  draw(g: CanvasRenderingContext2D, w: number, h: number) {
    const n = this.seq.length, size = Math.min(52, (w - 40) / n - 8), x0 = w / 2 - (n * (size + 8) - 8) / 2, y = h / 2 - size / 2 - 20;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = 0; i < n; i++) {
      const x = x0 + i * (size + 8);
      g.fillStyle = i < this.index ? '#1f3a2a' : i === this.index ? '#2b3a55' : '#1a1d26';
      g.fillRect(x, y, size, size);
      g.strokeStyle = i === this.index ? '#5fd3ff' : '#2f3542'; g.lineWidth = 2; g.strokeRect(x, y, size, size);
      g.fillStyle = i < this.index ? '#8be36a' : '#e6edf7'; g.font = `800 ${Math.round(size * 0.55)}px system-ui`;
      g.fillText(GLYPH[this.seq[i]], x + size / 2, y + size / 2 + 1);
    }
    g.fillStyle = '#c9d1e0'; g.font = '600 12px system-ui';
    g.fillText(`TRACE ${Math.max(0, this.trace).toFixed(1)} s`, w / 2, y + size + 34);
  }
}

// ------------------------------------------------------------------ Spark & Wire (hotwire)

const WIRE_KEYS: Record<string, number> = { Digit1: 0, Numpad1: 0, Digit2: 1, Numpad2: 1, Digit3: 2, Numpad3: 2, Digit4: 3, Numpad4: 3, ArrowLeft: 0, ArrowUp: 1, ArrowDown: 2, ArrowRight: 3 };
const WIRE_COLORS = ['#ff5d5d', '#ffd166', '#5fd3ff', '#8be36a'];

export class Hotwire extends Minigame {
  readonly id = 'hotwire' as const;
  seq: number[] = [];
  phase: 'show' | 'input' = 'show';
  shown = 0;
  showT = 0;
  index = 0;
  input: number;
  mistakes: number;
  lit = -1;
  private litT = 0;
  constructor(p: Record<string, number>, rng: Rng, sfx?: Sfx) {
    super(p, rng, sfx);
    const n = Math.max(2, Math.round(p.length));
    for (let i = 0; i < n; i++) this.seq.push(rng.int(0, 3));
    this.input = p.inputTime;
    this.mistakes = p.mistakes;
    this.message = 'Watch the sparks…';
  }
  protected step(dt: number) {
    if (this.litT > 0) { this.litT -= dt; if (this.litT <= 0) this.lit = -1; }
    if (this.phase === 'show') {
      this.showT += dt;
      const slot = this.p.flash + 0.18;
      const i = Math.floor(this.showT / slot);
      if (i >= this.seq.length) { this.phase = 'input'; this.lit = -1; this.message = 'Now repeat it: 1–4 or ← ↑ ↓ →.'; return; }
      const on = this.showT - i * slot < this.p.flash;
      if (on && this.lit !== this.seq[i]) { this.lit = this.seq[i]; this.sfx('mg_spark'); }
      if (!on) this.lit = -1;
      this.shown = i;
      return;
    }
    this.input -= dt;
    if (this.input <= 0) this.lose('The ignition goes dead.');
  }
  protected onKey(code: string, down: boolean) {
    if (!down || !(code in WIRE_KEYS)) return false;
    if (this.phase !== 'input') return true;
    const k = WIRE_KEYS[code];
    this.lit = k; this.litT = 0.15;
    if (k === this.seq[this.index]) {
      this.index++; this.sfx('mg_spark');
      if (this.index >= this.seq.length) this.win('The engine catches.');
    } else {
      this.flawless = false; this.sfx('mg_bad');
      if (this.mistakes <= 0) this.lose('Sparks fly — the wires fuse.');
      else { this.mistakes--; this.message = `Wrong wire — ${this.mistakes} mistake${this.mistakes === 1 ? '' : 's'} left.`; }
    }
    return true;
  }
  timeLeft() { return this.phase === 'show' ? 1 : clamp(this.input / this.p.inputTime, 0, 1); }
  draw(g: CanvasRenderingContext2D, w: number, h: number) {
    const top = 36, bottom = h - 80;
    for (let k = 0; k < 4; k++) {
      const x = w / 2 - 150 + k * 100;
      const on = this.lit === k;
      g.strokeStyle = on ? '#ffffff' : WIRE_COLORS[k]; g.lineWidth = on ? 9 : 6; g.lineCap = 'round';
      g.beginPath(); g.moveTo(x, top); g.bezierCurveTo(x - 20, top + 60, x + 20, bottom - 60, x, bottom); g.stroke();
      if (on) { g.fillStyle = 'rgba(255,240,180,0.9)'; g.beginPath(); g.arc(x, bottom, 12, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = '#c9d1e0'; g.font = '700 14px system-ui'; g.textAlign = 'center'; g.fillText(String(k + 1), x, bottom + 24);
    }
    g.lineCap = 'butt';
    g.fillStyle = '#c9d1e0'; g.font = '600 12px system-ui'; g.textAlign = 'left';
    g.fillText(this.phase === 'show' ? `Spark ${Math.min(this.shown + 1, this.seq.length)} / ${this.seq.length}` : `Wire ${this.index + 1} / ${this.seq.length}`, 16, 20);
  }
}

// ------------------------------------------------------------------ Pressure (intimidate)

export class Intimidate extends Minigame {
  readonly id = 'intimidate' as const;
  pressure = 0;
  holding = false;
  tries: number;
  center: number;
  constructor(p: Record<string, number>, rng: Rng, sfx?: Sfx) {
    super(p, rng, sfx);
    this.tries = p.tries;
    const [a, b] = (DATA.minigame.intimidate.mods as unknown as { bandCenter: [number, number] }).bandCenter;
    this.center = clamp(rng.range(a, b), p.band / 2, 1 - p.band / 2 - 0.04);
    this.message = 'Hold Space to lean on them; release inside the band.';
  }
  get lo() { return this.center - this.p.band / 2; }
  get hi() { return this.center + this.p.band / 2; }
  protected step(dt: number) {
    if (this.holding) {
      // pressure builds faster the harder you push
      this.pressure += this.p.rise * (0.7 + this.pressure * 0.8) * dt;
      if (this.pressure >= 1) { this.pressure = 1; this.lose('Too much — they snap and swing at you.'); }
    } else this.pressure = Math.max(0, this.pressure - dt * 1.5);
  }
  protected onKey(code: string, down: boolean) {
    if (!isAction(code)) return false;
    if (down && !this.holding) { this.holding = true; this.sfx('mg_tick'); }
    else if (!down && this.holding) {
      this.holding = false;
      if (this.pressure >= this.lo && this.pressure <= this.hi) this.win('They fold.');
      else {
        this.flawless = false;
        this.tries--;
        if (this.tries <= 0) this.lose('They laugh it off.');
        else { this.message = `Not enough — ${this.tries} more try.`; this.sfx('mg_bad'); }
      }
    }
    return true;
  }
  timeLeft() { return -1; }
  draw(g: CanvasRenderingContext2D, w: number, h: number) {
    const x = w / 2 - 30, top = 30, bh = h - 100;
    g.fillStyle = '#1a1d26'; g.fillRect(x, top, 60, bh);
    g.fillStyle = 'rgba(139,227,106,0.4)'; g.fillRect(x, top + (1 - this.hi) * bh, 60, this.p.band * bh);
    g.fillStyle = 'rgba(255,93,93,0.25)'; g.fillRect(x, top, 60, bh * 0.05);
    const f = clamp(this.pressure, 0, 1);
    const inBand = f >= this.lo && f <= this.hi;
    g.fillStyle = inBand ? '#8be36a' : f > this.hi ? '#ff5d5d' : '#ffd166';
    g.fillRect(x + 8, top + (1 - f) * bh, 44, f * bh);
    g.fillStyle = '#c9d1e0'; g.font = '600 12px system-ui'; g.textAlign = 'left';
    g.fillText(`Tries: ${this.tries}`, x + 80, top + 16);
    g.fillText(this.holding ? 'Leaning…' : 'Space: hold', x + 80, top + 36);
  }
}

// ------------------------------------------------------------------ factory

export function createMinigame(setup: MinigameSetup, seed: string, sfx?: Sfx): Minigame {
  const rng = new Rng(seed);
  const p = setup.params;
  switch (setup.id) {
    case 'lockpick': return new Lockpick(p, rng, sfx);
    case 'safecrack': return new Safecrack(p, rng, sfx);
    case 'pickpocket': return new Pickpocket(p, rng, sfx);
    case 'hack': return new Hack(p, rng, sfx);
    case 'hotwire': return new Hotwire(p, rng, sfx);
    case 'intimidate': return new Intimidate(p, rng, sfx);
  }
}
