// The game: owns the persistent career, the night session, the systems and the render loop.
import { DATA } from '../data';
import { Rng, stream } from '../core/rng';
import { Camera } from '../core/camera';
import { Input } from '../core/input';
import { generateCity } from '../world/citygen';
import type { City } from '../world/city';
import { districtIndexAt } from '../world/city';
import { FLAG } from '../world/tiles';
import { rayClear } from '../world/collision';
import { FlowField } from '../world/nav';
import { CityRenderer } from '../render/cityRender';
import { Fx } from '../render/fx';
import { Lighting } from '../render/lighting';
import { prerenderMap } from '../render/minimap';
import { Character } from '../entities/character';
import type { Vehicle } from '../entities/vehicle';
import type { Career, Settings } from './career';
import { DEFAULT_SETTINGS, partyMembers, traitMods } from './career';
import { moveChar, separate, updateVehicles } from './physics';
import { newHeli, newNightLog, newWanted, type Heli, type NightLog, type WantedState } from './session';
import type { Shot } from '../systems/combat';
import { tierDef } from './career';
import type { CrewMember } from './career';
import type { Outcome } from '../data';
import type { Building } from '../world/city';
import type { NightFlags, Setback } from '../systems/night';
import type { NightReport } from '../systems/report';
import type { ActiveEncounter, DirectorState } from '../systems/encounters';
import type { Run, Target } from '../systems/runner';
import type { Card } from '../systems/interact';
import type { MinigameSetup } from '../systems/rules';

export interface GameEvents {
  hit: { target: Character; by: Character | null; dmg: number; ranged: boolean };
  downed: { target: Character; by: Character | null };
  enterVehicle: { c: Character; v: Vehicle; stolen: boolean };
  exitVehicle: { c: Character; v: Vehicle };
  gunshot: { by: Character; x: number; y: number };
  crime: { type: string; x: number; y: number; seen: boolean; district: number; stars: number };
}

export interface Toast { id: number; text: string; kind: 'info' | 'good' | 'bad' | 'heat' | 'cash'; t: number }
export interface Banner { id: number; title: string; sub: string; t: number }
export type MinigameResult = 'fail' | 'success' | 'crit';
/** A chop shop order taken from the Chop Order encounter: bring this model to any chop shop before dawn. */
export interface ChopOrder { model: string; mult: number; rep: number; heat: number; district: number }

let toastId = 1;
const GRID = 96;

export class Game {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  cam = new Camera();
  input = new Input();
  settings: Settings = { ...DEFAULT_SETTINGS };
  career!: Career;
  city!: City;
  cityR!: CityRenderer;
  mapImage!: HTMLCanvasElement;
  lighting = new Lighting();
  fx = new Fx();
  rng = new Rng('boot');
  flow!: FlowField;
  flowT = 0;

  chars: Character[] = [];
  vehicles: Vehicle[] = [];
  shots: Shot[] = [];
  taserArcs: { x0: number; y0: number; x1: number; y1: number; life: number }[] = [];
  player!: Character;
  wanted: WantedState = newWanted();
  log: NightLog = newNightLog();
  /** Party crew characters in the world this night. */
  party: Character[] = [];

  // ---- per-night session state (reset by startNight in systems/session.ts)
  heli: Heli = newHeli();
  /** Flow field towards the player's last known position (police searching). */
  copFlow!: FlowField;
  copFlowT = 0;
  nightFlags: NightFlags = { warned: false, overtime: false, ending: false };
  lastReport: NightReport | null = null;
  setback: Setback | null = null;
  director!: DirectorState;
  encounters: ActiveEncounter[] = [];
  run: Run | null = null;
  /** The opportunity card currently offered (bottom centre). */
  card: Card | null = null;
  chopOrder: ChopOrder | null = null;
  /** Fingers' Quick Hands is primed. */
  quickHands = false;
  /** Crooked Cop tip: police shown on the minimap for the rest of the night. */
  revealPolice = false;
  /** Bribed a checkpoint: checkpoints wave you through for the rest of the night. */
  wavedThrough = false;
  /** Ability cooldowns by crew id (seconds). */
  abilityCd: Record<string, number> = {};
  /** Lookout's Scan: seconds left, radius and centre. */
  scanT = 0; scanR = 0; scanX = 0; scanY = 0;
  banners: Banner[] = [];
  /** Ambient parked cars by parking spot index. */
  parked = new Map<number, Vehicle>();
  /** The car the player last got out of (for the garage). */
  lastCar: Vehicle | null = null;
  /** Name of the open modal screen (minigame, shop, safehouse, report...), null while playing. */
  modal: string | null = null;

  // ---- hooks wired by systems/index.ts and the UI
  applyOutcome: (o: Outcome, t: Target, category: string, crit: boolean, name?: string) => void = () => {};
  exitVehicle: (c: Character) => void = () => {};
  placePlayerAtDoor: (b: Building) => void = () => {};
  openMinigame: (s: MinigameSetup) => Promise<MinigameResult> = () => Promise.resolve('fail');
  offerRecruit: (m: CrewMember, fee: number) => void = () => {};
  openShop: (b: Building) => void = () => {};
  openSafehouse: (b: Building) => void = () => {};
  onNightEnd: ((r: NightReport, reason: string) => void) | null = null;
  onSetback: ((s: Setback) => void) | null = null;
  onCrowned: (() => void) | null = null;
  onChopOrderFilled: (() => void) | null = null;
  onForcedEncounter: ((e: ActiveEncounter) => void) | null = null;

  /** Seconds since 21:00 this night. */
  time = 0;
  realTime = 0;
  paused = true;
  running = false;
  mode: 'attract' | 'play' = 'attract';
  frameMs = 0; fps = 60;
  toasts: Toast[] = [];
  private cellsChars = new Map<number, Character[]>();
  private cellsVeh = new Map<number, Vehicle[]>();
  private last = 0;
  private phases: Record<'think' | 'post', ((dt: number) => void)[]> = { think: [], post: [] };
  private drawers: ((g: CanvasRenderingContext2D) => void)[] = [];
  onFrame: (() => void) | null = null;
  private listeners = new Map<string, ((p: any) => void)[]>();
  /** Subscribe to a simulation event. */
  listen<K extends keyof GameEvents>(name: K, fn: (p: GameEvents[K]) => void) {
    const a = this.listeners.get(name) ?? []; a.push(fn); this.listeners.set(name, a);
  }
  emit<K extends keyof GameEvents>(name: K, payload: GameEvents[K]) {
    for (const fn of this.listeners.get(name) ?? []) fn(payload);
  }
  soundHook: ((name: string, x?: number, y?: number, vol?: number) => void) | null = null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.input.attach(window);
    this.resize();
    window.addEventListener('resize', () => this.resize());
  }

  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = window.innerWidth, h = window.innerHeight;
    // cap the backing store at ~2560x1440 device pixels
    const cap = Math.min(dpr, 2560 / w, 1440 / h, 2);
    const d = Math.max(0.75, cap);
    this.canvas.width = Math.floor(w * d); this.canvas.height = Math.floor(h * d);
    this.canvas.style.width = w + 'px'; this.canvas.style.height = h + 'px';
    this.cam.resize(w, h, d);
  }

  // ------------------------------------------------------------ setup

  loadCity(seed: string) {
    if (this.city?.seed === seed) return;
    this.city = generateCity(seed);
    this.cityR = new CityRenderer(this.city);
    this.mapImage = prerenderMap(this.city);
    this.flow = new FlowField(this.city, 64);
    this.copFlow = new FlowField(this.city, 64);
    const T = this.city.T;
    this.cam.bounds = { x0: -T * 6, y0: -T * 6, x1: this.city.W * T + T * 6, y1: this.city.H * T + T * 6 };
  }

  addChar(c: Character): Character { this.chars.push(c); return c; }
  addVehicle(v: Vehicle): Vehicle { this.vehicles.push(v); return v; }
  /** Register a simulation step: 'think' runs before physics (input, AI), 'post' after (combat, heat, encounters). */
  on(phase: 'think' | 'post', fn: (dt: number) => void) { this.phases[phase].push(fn); }
  /** Register a world-space drawing pass (in order). */
  draw(fn: (g: CanvasRenderingContext2D) => void) { this.drawers.push(fn); }

  // ------------------------------------------------------------ queries

  /** Night stream RNG for a sub-system (deterministic per seed and night). */
  stream(label: string, ...parts: (string | number)[]): Rng {
    return new Rng(stream(this.career?.seed ?? 'x', 'night', this.career?.night ?? 0, label, ...parts));
  }
  get minutes() { return (this.time * 480) / DATA.progression.night.lengthSeconds; }
  district(x: number, y: number) { return districtIndexAt(this.city, x, y); }
  districtDef(x: number, y: number) { return this.city.districts[this.district(x, y)]; }
  lit(x: number, y: number): boolean {
    const T = this.city.T, tx = Math.floor(x / T), ty = Math.floor(y / T);
    if (tx < 0 || ty < 0 || tx >= this.city.W || ty >= this.city.H) return false;
    return (this.city.flags[ty * this.city.W + tx] & FLAG.LIT) !== 0;
  }
  los(ax: number, ay: number, bx: number, by: number) { return rayClear(this.city, ax, ay, bx, by); }

  private rebuildGrid() {
    this.cellsChars.clear(); this.cellsVeh.clear();
    for (const c of this.chars) {
      if (c.despawn || c.vehicle) continue;
      const k = Math.floor(c.x / GRID) * 4096 + Math.floor(c.y / GRID);
      let a = this.cellsChars.get(k); if (!a) { a = []; this.cellsChars.set(k, a); } a.push(c);
    }
    for (const v of this.vehicles) {
      if (v.despawn) continue;
      const k = Math.floor(v.x / GRID) * 4096 + Math.floor(v.y / GRID);
      let a = this.cellsVeh.get(k); if (!a) { a = []; this.cellsVeh.set(k, a); } a.push(v);
    }
  }
  near(x: number, y: number, r: number): Character[] {
    const out: Character[] = [];
    const x0 = Math.floor((x - r) / GRID), x1 = Math.floor((x + r) / GRID), y0 = Math.floor((y - r) / GRID), y1 = Math.floor((y + r) / GRID);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      const a = this.cellsChars.get(cx * 4096 + cy);
      if (!a) continue;
      for (const c of a) if ((c.x - x) ** 2 + (c.y - y) ** 2 <= r * r) out.push(c);
    }
    return out;
  }
  nearVehicles(x: number, y: number, r: number): Vehicle[] {
    const out: Vehicle[] = [];
    const rr = r + 24;
    const x0 = Math.floor((x - rr) / GRID), x1 = Math.floor((x + rr) / GRID), y0 = Math.floor((y - rr) / GRID), y1 = Math.floor((y + rr) / GRID);
    for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
      const a = this.cellsVeh.get(cx * 4096 + cy);
      if (!a) continue;
      for (const v of a) if ((v.x - x) ** 2 + (v.y - y) ** 2 <= rr * rr) out.push(v);
    }
    return out;
  }

  /** Is a ready crew member with this role in tonight's party (and still standing)? */
  partyHasRole(role: string): boolean {
    return this.party.some((c) => !c.despawn && c.down === 0 && this.career.crew.find((m) => m.id === c.crewId)?.role === role);
  }
  rivalMult(): number { return tierDef(this.career).rivalMult; }
  policeMult(): number {
    let m = tierDef(this.career).policeMult;
    if (Object.values(this.career.factions).every((f) => f.defeated)) m *= DATA.factions.rules.kingpinPoliceMult;
    return m;
  }

  /** Speed/handling/damage modifiers from crew riding in a car with the player. */
  vehicleMods(v: Vehicle) {
    let speedMult = 1, handlingMult = 1, damageMult = 1;
    if (this.career && (v.driver === this.player || v.riders.includes(this.player))) {
      for (const m of partyMembers(this.career)) {
        const inCar = v.riders.some((r) => r.crewId === m.id);
        if (!inCar) continue;
        const role = DATA.role[m.role];
        if (role.mods.carSpeedMult) speedMult *= role.mods.carSpeedMult;
        if (role.mods.carDamageMult) damageMult *= role.mods.carDamageMult;
        for (const t of traitMods(m)) if (t.handlingMult) handlingMult *= t.handlingMult;
      }
    }
    return { speedMult, handlingMult, damageMult };
  }

  // ------------------------------------------------------------ feedback

  toast(text: string, kind: Toast['kind'] = 'info') {
    this.toasts.push({ id: toastId++, text, kind, t: this.realTime });
    if (this.toasts.length > 6) this.toasts.shift();
  }
  sound(name: string, x?: number, y?: number, vol = 1) { this.soundHook?.(name, x, y, vol); }
  /** Centre-screen banner for big moments (tier up, showdown, captured district...). */
  banner(title: string, sub = '') {
    this.banners.push({ id: toastId++, title, sub, t: this.realTime });
    if (this.banners.length > 3) this.banners.shift();
    this.sound('banner');
  }
  modalOpen(): boolean { return this.modal !== null; }

  // Hooks implemented by systems (assigned in systems/index.ts)
  hitByCar: (c: Character, v: Vehicle, dmg: number) => void = () => {};
  onVehicleDamaged: (v: Vehicle, dmg: number, by: Vehicle | null) => void = () => {};
  onVehicleWrecked: (v: Vehicle) => void = () => {};

  // ------------------------------------------------------------ loop

  start() {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
      this.last = now;
      const t0 = performance.now();
      this.frame(dt);
      this.frameMs = this.frameMs * 0.95 + (performance.now() - t0) * 0.05;
      if (dt > 0) this.fps = this.fps * 0.95 + (1 / dt) * 0.05;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  /** One frame: simulate (unless paused) and render. Exposed for tests. */
  frame(dt: number) {
    this.realTime += dt;
    if (!this.paused && this.city) this.update(dt);
    if (this.city) this.render();
    this.input.endFrame();
    this.onFrame?.();
  }

  update(dt: number) {
    this.rebuildGrid();
    for (const h of this.phases.think) h(dt);
    updateVehicles(this, dt);
    for (const c of this.chars) moveChar(this, c, dt);
    separate(this);
    this.rebuildGrid();
    for (const h of this.phases.post) h(dt);
    this.fx.update(dt);
    // sweep removed entities
    if (this.chars.some((c) => c.despawn)) this.chars = this.chars.filter((c) => !c.despawn);
    if (this.vehicles.some((v) => v.despawn)) this.vehicles = this.vehicles.filter((v) => !v.despawn);
  }

  render() {
    const g = this.ctx;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#0b0d12';
    g.fillRect(0, 0, this.canvas.width, this.canvas.height);
    this.cam.apply(g);
    this.cityR.drawOutside(g, this.cam);
    this.cityR.draw(g, this.cam, this.mode === 'attract' ? 1 : 2);
    for (const d of this.drawers) d(g);
  }

  /** Make a plain character (used by spawners). */
  static person = Character;
}
