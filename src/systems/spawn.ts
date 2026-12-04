// Starting a night (GDD B.16): reset the session, put the player at a safehouse door with the garage car and the
// party, and keep the world around the player populated (ambient parked cars) and navigable (flow fields).
import { DATA } from '../data';
import type { Game } from '../game/game';
import { Vehicle } from '../entities/vehicle';
import type { Building } from '../world/city';
import { DIR_ANGLE } from '../world/tiles';
import { newHeli, newNightLog, newWanted } from '../game/session';
import { upgrade } from '../game/career';
import { createPlayer } from '../game/player';
import { spawnParty } from '../ai/crew';
import { pickModel } from '../ai/traffic';
import { Fx } from '../render/fx';
import { newDirector } from './encounters';
import { ihash } from '../render/cityRender';

/** The safehouse to start from: the saved one, else the last used, else the first one the gang owns. */
export function homeSafehouse(g: Game, preferred?: number | null): Building {
  const c = g.career;
  const owned = (b: Building) => b.kind === 'safehouse' && !!c.districts[g.city.districts[b.district].id]?.safehouse;
  const byId = (id: number | null | undefined) => (id === null || id === undefined ? undefined : g.city.buildings.find((b) => b.id === id && owned(b)));
  return byId(preferred) ?? byId(c.flags.lastSafehouse) ?? g.city.buildings.find(owned) ?? g.city.buildings.find((b) => b.kind === 'safehouse')!;
}

/** Reset all per-night state and start the night (fresh at 21:00, or resumed from a mid-night safehouse save). */
export function startNight(g: Game) {
  const c = g.career;
  g.loadCity(c.seed);
  g.chars = []; g.vehicles = []; g.shots = []; g.taserArcs = []; g.party = [];
  g.fx = new Fx();
  g.wanted = newWanted(); g.heli = newHeli();
  g.nightFlags = { warned: false, overtime: false, ending: false };
  g.setback = null; g.lastReport = null;
  g.director = newDirector(); g.encounters = []; g.run = null; g.card = null; g.chopOrder = null;
  g.quickHands = false; g.revealPolice = false; g.wavedThrough = false;
  g.abilityCd = {}; g.scanT = 0; g.banners = []; g.toasts = [];
  g.parked.clear(); takenSpots.clear(); g.lastCar = null;
  g.flowT = 0; g.copFlowT = 0;
  const resume = c.resume;
  g.log = newNightLog(resume?.carried ?? 0);
  g.time = resume?.time ?? 0;
  const home = homeSafehouse(g, resume?.safehouse);
  createPlayer(g, home.door.x, home.door.y);
  if (resume) g.player.hp = Math.min(g.player.maxHp, Math.max(1, resume.hp));
  c.resume = null;
  c.flags.lastSafehouse = home.id;
  placeAtDoor(g, home);
  spawnGarageCar(g, home);
  spawnParty(g);
  g.cam.viewH = g.cam.viewTarget = 620;
  g.cam.zoom = g.cam.h / g.cam.viewH;
  g.cam.snap(g.player.x, g.player.y);
  updateFlows(g, 1);
  updateParked(g, 1, true);
  g.mode = 'play';
  g.modal = null;
  g.paused = false;
}

/** Put the player (and standing party crew) outside a building's door. */
export function placeAtDoor(g: Game, b: Building) {
  const p = g.player;
  if (p.vehicle) g.exitVehicle(p);
  p.hidden = false; g.wanted.hidden = false;
  p.x = b.door.x; p.y = b.door.y; p.vx = 0; p.vy = 0;
  p.facing = DIR_ANGLE[b.door.dir];
  const T = g.city.T;
  // step one tile out from the wall so the player is clear of the door
  p.x += Math.cos(p.facing) * T * 0.4; p.y += Math.sin(p.facing) * T * 0.4;
  g.party.forEach((ch, i) => {
    if (ch.isDown || ch.despawn || ch.state === 'home') return;
    if (ch.vehicle) g.exitVehicle(ch);
    const a = p.facing + Math.PI + (i - 1) * 0.7;
    ch.x = p.x + Math.cos(a) * 26; ch.y = p.y + Math.sin(a) * 26; ch.vx = 0; ch.vy = 0;
  });
  g.cam.snap(p.x, p.y);
}

/** The Garage upgrade: the stored car waits at the nearest parking spot to the safehouse. */
export function spawnGarageCar(g: Game, home: Building): Vehicle | null {
  const c = g.career;
  if (!c.garage || !upgrade(c, 'garage')) return null;
  const def = DATA.vehicle[c.garage.model];
  if (!def) return null;
  let best = -1, bd = Infinity;
  g.city.parking.forEach((s, i) => {
    if (s.kind === 'police') return;
    const d = Math.hypot(s.x - home.door.x, s.y - home.door.y);
    if (d < bd && d < 500) { bd = d; best = i; }
  });
  let x: number, y: number, angle: number;
  if (best >= 0) {
    const s = g.city.parking[best];
    x = s.x; y = s.y; angle = s.angle;
    takenSpots.add(best);
  } else {
    const a = DIR_ANGLE[home.door.dir];
    x = home.door.x + Math.cos(a) * 60; y = home.door.y + Math.sin(a) * 60; angle = a + Math.PI / 2;
  }
  const v = new Vehicle(def, x, y, angle, c.garage.color, 'player');
  v.garage = true; v.locked = false; v.sleep = true;
  v.hp = Math.max(1, Math.min(def.hp, c.garage.hp));
  g.addVehicle(v);
  return v;
}

// ------------------------------------------------------------------ ambient parked cars

/** Spots whose car was taken (stolen, smashed, moved) this night: they stay empty. */
const takenSpots = new Set<number>();
let parkT = 0;

const FILL: Record<string, number> = { lot: 0.45, driveway: 0.6, police: 0.8, apron: 0.5 };

/** Keep parked cars on the parking spots around the player (deterministic per seed, night and spot). */
export function updateParked(g: Game, dt: number, initial = false) {
  parkT -= dt;
  if (parkT > 0 && !initial) return;
  parkT = 0.5;
  const p = g.player, city = g.city;
  const seed = hashSeed(g.career.seed) + g.career.night * 7919;
  city.parking.forEach((s, i) => {
    const v = g.parked.get(i);
    const d = Math.hypot(s.x - p.x, s.y - p.y);
    if (v) {
      const moved = Math.hypot(v.x - s.x, v.y - s.y) > 24;
      if (v.despawn || v.driver || v.owner === 'player' || v.wrecked || moved || v.state === 'smashed') {
        g.parked.delete(i); takenSpots.add(i);
        v.ambient = false;
        return;
      }
      if (d > 1500 && !g.cam.visible(v.x, v.y, 80)) { v.despawn = true; g.parked.delete(i); }
      return;
    }
    if (takenSpots.has(i) || d > 1100) return;
    if (!initial && g.cam.visible(s.x, s.y, 60)) return;
    const r = ihash(i, seed, 11);
    if (r >= (FILL[s.kind] ?? 0.4)) return;
    if (g.nearVehicles(s.x, s.y, 26).some((o) => Math.hypot(o.x - s.x, o.y - s.y) < 30)) return;
    const district = city.districts[s.district].id;
    const model = s.kind === 'police' ? 'cpd_interceptor'
      : s.kind === 'apron' ? (ihash(i, seed, 12) < 0.5 ? 'haul_van' : 'teamster_pickup')
      : pickModel(g, district, seededRnd(i, seed));
    const def = DATA.vehicle[model];
    const color = def.colors[Math.floor(ihash(i, seed, 13) * def.colors.length)];
    const car = new Vehicle(def, s.x, s.y, s.angle, color, s.kind === 'police' ? 'police' : 'civ');
    car.ambient = true; car.locked = true; car.sleep = true;
    g.addVehicle(car);
    g.parked.set(i, car);
  });
}

function seededRnd(i: number, seed: number): () => number {
  let k = 0;
  return () => ihash(i, seed, 20 + k++);
}

function hashSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 100000;
}

// ------------------------------------------------------------------ flow fields

/** Rebuild the flow fields used by people chasing the player (g.flow) and by police searching (g.copFlow). */
export function updateFlows(g: Game, dt: number) {
  const T = g.city.T, p = g.player;
  g.flowT -= dt;
  if (g.flowT <= 0) {
    g.flowT = 0.35;
    const tx = Math.floor(p.x / T), ty = Math.floor(p.y / T);
    if (tx !== g.flow.tx || ty !== g.flow.ty) g.flow.build(tx, ty);
  }
  g.copFlowT -= dt;
  if (g.copFlowT <= 0 && g.wanted.level > 0) {
    g.copFlowT = 0.5;
    const tx = Math.floor(g.wanted.lastX / T), ty = Math.floor(g.wanted.lastY / T);
    if (tx !== g.copFlow.tx || ty !== g.copFlow.ty) g.copFlow.build(tx, ty);
  }
}
