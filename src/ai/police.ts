// Police: patrol pairs, cruisers on the lane graph, wanted-level dispatch, pursuit on foot and by car,
// roadblocks, tactical vans and the 5★ helicopter (GDD B.5, B.8).
import { DATA } from '../data';
import type { Game } from '../game/game';
import { Character, policeLook } from '../entities/character';
import { Vehicle } from '../entities/vehicle';
import { roadPath } from '../world/nav';
import { nearestNode } from '../world/city';
import { SOLID } from '../world/tiles';
import { rayClear } from '../world/collision';
import { tryAttack, weaponStats } from '../systems/combat';
import { canSee, districtTier, sightRange } from '../systems/heat';
import { spawnLaneCar, driveLanes, type AiCar } from './traffic';
import { steerTo, whiskers, unstick, obstacleAhead } from './drive';
import { initWalker, resumeWalk, sidewalkSpot, walk } from './peds';
import { clamp } from '../core/math';

const H = DATA.heat;
const DISPATCH_RADIUS = 950;

export function policeWeaponNow(g: Game): string {
  return g.wanted.level > 0 ? H.wanted[g.wanted.level - 1].weapon : 'baton';
}

export function makeOfficer(g: Game, x: number, y: number, tactical = false): Character {
  const c = new Character('police', tactical ? 'tactical' : 'officer', x, y, policeLook(Math.random, tactical));
  const mult = g.policeMult();
  c.hp = c.maxHp = Math.round((tactical ? 90 : 60) * mult);
  if (tactical) { c.armor = c.maxArmor = 40; }
  c.walk = 62; c.run = tactical ? 140 : 150;
  c.faction = 'police';
  c.brain = 'cop'; c.state = 'patrol';
  c.weapon = tactical ? 'smg' : policeWeaponNow(g);
  c.mag = weaponStats(c).magazine;
  return g.addChar(c);
}

/** Is there room in the police budget (GDD A.4) for this many more officers and vehicles? */
export function policeRoom(g: Game, officers: number, vehicles: number): boolean {
  let o = 0, v = 0;
  for (const c of g.chars) if (c.kind === 'police' && !c.despawn) o++;
  for (const x of g.vehicles) if (x.owner === 'police' && !x.despawn) v++;
  return o + officers <= H.budget.officers && v + vehicles <= H.budget.vehicles;
}

/** A pair of patrol officers on a sidewalk. */
function spawnPatrolPair(g: Game, initial: boolean) {
  if (!policeRoom(g, 2, 0)) return;
  const p = g.player;
  const s = sidewalkSpot(g, p.x, p.y, initial ? 250 : 480, initial ? 850 : 900, initial);
  if (!s) return;
  const T = g.city.T;
  const a = makeOfficer(g, (s.tx + 0.5) * T, (s.ty + 0.5) * T);
  initWalker(g, a, s.tx, s.ty);
  const b = makeOfficer(g, a.x + 8, a.y + 8);
  b.leader = a;
}

/** A cruiser with a driver (and a partner) on a lane. */
export function spawnCruiser(g: Game, near: { x: number; y: number }, r0: number, r1: number, brain: 'patrol' | 'pursue' | 'tactical', model = 'cpd_interceptor'): AiCar | null {
  const crewSize = brain === 'tactical' ? Math.max(2, H.wanted[Math.max(0, g.wanted.level - 1)].tactical) : 2;
  if (!policeRoom(g, crewSize, 1)) return null;
  const nodes = g.city.nodes;
  for (let tries = 0; tries < 12; tries++) {
    const n = nodes[Math.floor(Math.random() * nodes.length)];
    const d = Math.hypot(n.x - near.x, n.y - near.y);
    if (d < r0 || d > r1) continue;
    if (g.cam.visible(n.x, n.y, 80) && g.time > 1) continue;
    const dirs = [0, 1, 2, 3].filter((k) => n.arms[k] >= 0);
    const v = spawnLaneCar(g, n.id, dirs[Math.floor(Math.random() * dirs.length)], 0.3 + Math.random() * 0.4, model, 'police');
    if (!v) continue;
    if (brain === 'tactical') { v.color = '#1d2733'; v.state = 'tactical'; }
    v.brain = brain;
    v.siren = brain !== 'patrol';
    v.locked = true;
    for (let i = 0; i < crewSize; i++) {
      const o = makeOfficer(g, v.x, v.y, brain === 'tactical');
      o.vehicle = v; o.car = v; o.state = brain === 'patrol' ? 'patrol' : 'pursue';
      o.dispatched = brain !== 'patrol';
      if (i === 0) v.driver = o; else v.riders.push(o);
    }
    return v;
  }
  return null;
}

// ------------------------------------------------------------------ main update

export function updatePolice(g: Game, dt: number) {
  const p = g.player, W = g.wanted;
  const wanted = W.level > 0;
  const weapon = policeWeaponNow(g);
  // weapons follow the wanted level (tactical units keep SMGs)
  for (const c of g.chars) {
    if (c.kind !== 'police' || c.archetype === 'tactical' || c.weapon === weapon) continue;
    c.weapon = weapon; c.mag = weaponStats(c).magazine;
  }
  maintainPatrols(g);
  if (wanted) dispatch(g, dt);
  else W.spawnT = 2;
  updateHeli(g, dt);
  for (const c of g.chars) if (c.brain === 'cop' && !c.despawn) thinkOfficer(g, c, dt);
  for (const v of g.vehicles as AiCar[]) {
    if (v.owner !== 'police' || v.despawn) continue;
    driveCruiser(g, v, dt);
  }
  // despawn far police that are not part of the action
  for (const c of g.chars) {
    if (c.kind !== 'police' || c.vehicle || c.despawn || c.enc) continue;
    const d2 = (c.x - p.x) ** 2 + (c.y - p.y) ** 2;
    if (d2 > 1400 * 1400 && !g.cam.visible(c.x, c.y, 40) && (!wanted || d2 > 2000 * 2000)) c.despawn = true;
  }
  for (const v of g.vehicles) {
    if (v.owner !== 'police' || v.despawn || v.enc || v.stolenBy) continue;
    const d2 = (v.x - p.x) ** 2 + (v.y - p.y) ** 2;
    if (d2 > 1600 * 1600 && !g.cam.visible(v.x, v.y, 80) && (!wanted || d2 > 2200 * 2200 || v.brain === 'block')) {
      v.despawn = true;
      if (v.driver) v.driver.despawn = true;
      for (const r of v.riders) r.despawn = true;
    }
  }
}

function maintainPatrols(g: Game) {
  const p = g.player;
  const d = g.districtDef(p.x, p.y);
  const tier = districtTier(g.career.districts[d.id].heat);
  const scale = d.police * tier.patrolMult * g.policeMult();
  const pairs = Math.min(7, Math.max(1, Math.round(1.2 * scale)));
  const cruisers = Math.min(5, Math.max(1, Math.round(1.0 * scale)));
  let leaders = 0;
  for (const c of g.chars) if (c.kind === 'police' && !c.dispatched && !c.leader && !c.vehicle && !c.despawn && !c.enc) leaders++;
  const initial = g.time < 1;
  for (let k = 0; k < (initial ? pairs : 1) && leaders < pairs; k++, leaders++) spawnPatrolPair(g, initial);
  const live = g.vehicles.filter((v) => v.owner === 'police' && v.brain === 'patrol' && !v.despawn).length;
  if (live < cruisers && Math.random() < (initial ? 1 : 0.05)) spawnCruiser(g, p, initial ? 400 : 650, 1100, 'patrol');
}

function dispatch(g: Game, dt: number) {
  const W = g.wanted, p = g.player;
  const def = H.wanted[W.level - 1];
  const mult = g.policeMult();
  // patrols close by join the pursuit at once
  for (const c of g.chars) {
    if (c.kind !== 'police' || c.vehicle || c.isDown || c.enc) continue;
    if ((c.state === 'patrol' || c.state === 'investigate') && Math.hypot(c.x - p.x, c.y - p.y) < DISPATCH_RADIUS) { c.state = 'pursue'; c.alert = 1.5; }
  }
  for (const v of g.vehicles) {
    if (v.owner === 'police' && v.brain === 'patrol' && v.driver && Math.hypot(v.x - p.x, v.y - p.y) < 1500) { v.brain = 'pursue'; v.siren = true; v.path = []; }
  }
  W.spawnT -= dt;
  if (W.spawnT > 0) return;
  W.spawnT = def.spawnInterval;
  let foot = 0, tactical = 0, cars = 0, vans = 0, blocks = 0;
  for (const c of g.chars) {
    if (c.kind !== 'police' || c.isDown || c.despawn) continue;
    if (Math.hypot(c.x - p.x, c.y - p.y) > 1500) continue;
    if (c.archetype === 'tactical') tactical++; else if (!c.vehicle) foot++;
  }
  for (const v of g.vehicles) {
    if (v.owner !== 'police' || v.despawn || v.wrecked) continue;
    if (v.brain === 'block') { blocks++; continue; }
    if (Math.hypot(v.x - p.x, v.y - p.y) > 1700) continue;
    if (v.state === 'tactical') vans++;
    // a cruiser that has pulled up and let its officers out is still part of the response
    else if (v.brain === 'pursue' || v.brain === 'parked') cars++;
  }
  const want = (n: number) => Math.round(n * mult);
  if (cars < want(def.cruisers)) { spawnCruiser(g, p, 650, 1100, 'pursue'); return; }
  if (def.tactical > 0 && tactical + vans * 2 < want(def.tactical) && vans === 0) { spawnCruiser(g, p, 650, 1100, 'tactical', 'haul_van'); return; }
  if (def.roadblocks > 0 && blocks / 2 < def.roadblocks && p.vehicle && p.vehicle.speed > 120) { if (placeRoadblock(g)) return; }
  if (foot < want(def.footUnits) && policeRoom(g, 2, 0)) {
    const s = sidewalkSpot(g, W.lastX, W.lastY, 420, 760);
    if (!s) return;
    const T = g.city.T;
    for (let i = 0; i < 2; i++) {
      const o = makeOfficer(g, (s.tx + 0.5) * T + i * 8, (s.ty + 0.5) * T);
      o.dispatched = true; o.state = 'pursue';
    }
  }
}

/** Block an intersection ahead of a fast-moving player car. */
function placeRoadblock(g: Game): boolean {
  if (!policeRoom(g, 2, 2)) return false;
  const pv = g.player.vehicle!;
  const hx = pv.vx / (pv.speed || 1), hy = pv.vy / (pv.speed || 1);
  let best = null as null | (typeof g.city.nodes)[number], bs = -Infinity;
  for (const n of g.city.nodes) {
    const dx = n.x - pv.x, dy = n.y - pv.y;
    const d = Math.hypot(dx, dy);
    if (d < 450 || d > 950) continue;
    const cos = (dx * hx + dy * hy) / d;
    if (cos < 0.85) continue;
    const score = cos * 2 - (g.cam.visible(n.x, n.y, 60) ? 1 : 0) - Math.abs(d - 650) / 600;
    if (score > bs) { bs = score; best = n; }
  }
  if (!best) return false;
  if (g.nearVehicles(best.x, best.y, 60).length) return false;
  const horizontal = Math.abs(hx) > Math.abs(hy);
  const angle = horizontal ? Math.PI / 2 : 0;
  const def = DATA.vehicle.cpd_interceptor;
  for (const s of [-1, 1]) {
    const ox = horizontal ? s * 12 : s * 15, oy = horizontal ? s * 15 : s * 12;
    const v = new Vehicle(def, best.x + ox, best.y + oy, angle + (s > 0 ? Math.PI : 0), def.colors[0], 'police');
    v.brain = 'block'; v.siren = true; v.locked = true; v.sleep = true;
    g.addVehicle(v);
    // an officer stands behind each car
    const back = horizontal ? { x: best.x + Math.sign(hx) * 44, y: best.y + oy } : { x: best.x + ox, y: best.y + Math.sign(hy) * 44 };
    const T = g.city.T;
    if (!SOLID[g.city.tiles[Math.floor(back.y / T) * g.city.W + Math.floor(back.x / T)]]) {
      const o = makeOfficer(g, back.x, back.y);
      o.state = 'hold'; o.dispatched = true; o.car = v; o.home = { x: back.x, y: back.y };
      o.facing = Math.atan2(pv.y - o.y, pv.x - o.x);
    }
  }
  g.toast('Roadblock ahead!', 'heat');
  return true;
}

// ------------------------------------------------------------------ officers on foot

function seek(g: Game, c: Character, tx: number, ty: number, speed: number, useCopFlow: boolean) {
  const d = Math.hypot(tx - c.x, ty - c.y);
  let wx = tx, wy = ty;
  if (d > 36 && !rayClear(g.city, c.x, c.y, tx, ty, SOLID)) {
    const field = useCopFlow ? g.copFlow : g.flow;
    const n = field.next(c.x, c.y);
    if (n) { wx = n.x; wy = n.y; }
  }
  const dx = wx - c.x, dy = wy - c.y, l = Math.hypot(dx, dy) || 1;
  c.vx = (dx / l) * speed; c.vy = (dy / l) * speed;
  c.facing = Math.atan2(dy, dx);
}

function thinkOfficer(g: Game, c: Character, dt: number) {
  if (c.vehicle) return;
  if (c.speechT > 0) c.speechT -= dt;
  if (c.alert > 0) c.alert -= dt;
  if (c.isDown) { c.vx = 0; c.vy = 0; return; }
  if (c.stun > 0) { c.vx *= 0.85; c.vy *= 0.85; return; }
  const W = g.wanted, p = g.player;
  if (c.state === 'recovered') c.state = W.level > 0 ? 'pursue' : 'patrol';
  if (W.level <= 0 && (c.state === 'pursue' || c.state === 'search' || c.state === 'hold' || c.state === 'remount')) {
    c.state = c.dispatched ? 'leave' : 'patrol';
    if (c.state === 'patrol') resumeWalk(g, c);
  }
  switch (c.state) {
    case 'patrol': {
      const L = c.leader;
      if (L && !L.despawn && !L.isDown && !L.vehicle && L.state === 'patrol') {
        const bx = L.x - Math.cos(L.facing) * 12 - Math.sin(L.facing) * 10, by = L.y - Math.sin(L.facing) * 12 + Math.cos(L.facing) * 10;
        const d = Math.hypot(bx - c.x, by - c.y);
        if (d > 4) { const sp = d > 40 ? c.run : L.speed + 8; c.vx = ((bx - c.x) / d) * sp; c.vy = ((by - c.y) / d) * sp; c.facing = Math.atan2(c.vy, c.vx); }
        else { c.vx = 0; c.vy = 0; c.facing = L.facing; }
        if (d > 200) { c.leader = null; resumeWalk(g, c); }
      } else {
        if (L) { c.leader = null; resumeWalk(g, c); }
        walk(g, c, dt);
      }
      return;
    }
    case 'investigate': {
      c.t -= dt;
      const d = Math.hypot(c.gx - c.x, c.gy - c.y);
      if (d > 28) seek(g, c, c.gx, c.gy, c.run * 0.8, false);
      else { c.vx = 0; c.vy = 0; c.facing += dt * 1.6; }
      if (c.t <= 0) { c.state = 'patrol'; resumeWalk(g, c); }
      return;
    }
    case 'leave': {
      const dx = c.x - p.x, dy = c.y - p.y, l = Math.hypot(dx, dy) || 1;
      seek(g, c, c.x + (dx / l) * 80, c.y + (dy / l) * 80, c.walk, false);
      if (l > 700 && !g.cam.visible(c.x, c.y, 40)) c.despawn = true;
      return;
    }
    case 'hold': {
      c.vx = 0; c.vy = 0;
      const d = Math.hypot(p.x - c.x, p.y - c.y);
      if (canSee(g, c, p.x, p.y, sightRange(g, p), false)) {
        c.facing = Math.atan2(p.y - c.y, p.x - c.x);
        engage(g, c, d);
        if (!p.vehicle && d < 300) c.state = 'pursue';
      }
      return;
    }
    case 'remount': {
      const v = c.car;
      if (!v || v.wrecked || v.despawn || (v.driver && v.driver !== c && v.seatsFree <= 0)) { c.state = 'pursue'; return; }
      const d = Math.hypot(v.x - c.x, v.y - c.y);
      if (d < 26) {
        c.vx = 0; c.vy = 0; c.vehicle = v;
        if (!v.driver) v.driver = c; else v.riders.push(c);
        v.brain = 'pursue'; v.sleep = false; v.path = [];
        return;
      }
      seek(g, c, v.x, v.y, c.run, false);
      if (!p.vehicle) c.state = 'pursue';
      return;
    }
    default: pursue(g, c, dt);
  }
}

function engage(g: Game, c: Character, d: number) {
  const p = g.player;
  const w = weaponStats(c);
  if (w.kind === 'ranged') {
    if (d < w.range * 0.85 && d > 24 && g.los(c.x, c.y, p.x, p.y)) tryAttack(g, c, p);
  } else if (w.kind === 'taser') {
    if (!p.vehicle && d < w.range && p.stun <= 0) tryAttack(g, c, p);
    else if (!p.vehicle && d < 22 + c.r + p.r && (p.attackT > 0 || c.target === p)) tryAttack(g, c, p);
  } else if (!p.vehicle && d < w.range + c.r + p.r + 4 && (p.attackT > 0 || c.target === p || p.speed > 120)) {
    tryAttack(g, c, p);
  }
}

function pursue(g: Game, c: Character, dt: number) {
  const W = g.wanted, p = g.player;
  if (W.level <= 0) { c.state = 'patrol'; return; }
  const sees = !W.hidden && canSee(g, c, p.x, p.y, sightRange(g, p)) && !(W.blackout > 0 && Math.hypot(p.x - W.bx, p.y - W.by) < 300);
  if (sees) c.sawPlayer = g.realTime;
  const fresh = g.realTime - c.sawPlayer < 1.2;
  const tx = fresh ? p.x : W.lastX, ty = fresh ? p.y : W.lastY;
  const d = Math.hypot(tx - c.x, ty - c.y);
  // the suspect drove off: get back in the car if it is close
  if (p.vehicle && p.vehicle.speed > 90 && c.car && !c.car.wrecked && !c.car.despawn && c.car.brain === 'parked' && Math.hypot(c.car.x - c.x, c.car.y - c.y) < 320 && d > 160) {
    c.state = 'remount'; return;
  }
  if (fresh) {
    c.facing = Math.atan2(p.y - c.y, p.x - c.x);
    engage(g, c, d);
    const w = weaponStats(c);
    const hold = w.kind === 'ranged' && c.id % 2 === 1 ? 130 : 0;
    if (d > hold + 6) seek(g, c, tx, ty, c.run, true);
    else { c.vx = 0; c.vy = 0; }
    if (d < c.r + p.r + 4) { c.vx = 0; c.vy = 0; }
    return;
  }
  // search around the last known position
  if (d > 50 && c.state !== 'search') { seek(g, c, tx, ty, c.run, true); return; }
  c.state = 'search';
  c.t -= dt;
  if (c.t <= 0 || Math.hypot(c.gx - c.x, c.gy - c.y) < 20) {
    const r = H.escape.searchRadius;
    c.gx = W.lastX + (Math.random() - 0.5) * 2 * r; c.gy = W.lastY + (Math.random() - 0.5) * 2 * r;
    c.t = 3 + Math.random() * 2;
  }
  seek(g, c, c.gx, c.gy, c.walk * 1.3, false);
  if (sees) c.state = 'pursue';
}

// ------------------------------------------------------------------ cruisers

function driveCruiser(g: Game, v: AiCar, dt: number) {
  if (v.wrecked) { v.siren = false; v.input.throttle = 0; v.input.brake = 1; return; }
  const W = g.wanted, p = g.player;
  switch (v.brain) {
    case 'patrol':
      driveLanes(g, v, dt);
      return;
    case 'block':
      v.input.throttle = 0; v.input.brake = 1;
      if (W.level <= 0) v.siren = false;
      return;
    case 'parked':
      v.input.throttle = 0; v.input.brake = 1; v.input.steer = 0;
      v.siren = W.level > 0;
      return;
    case 'leave': {
      v.siren = false;
      v.input.throttle = 0.7; v.input.brake = 0;
      v.input.steer = clamp(whiskers(g, v) * 0.8, -1, 1);
      unstick(v, dt, true);
      return;
    }
    case 'pursue':
    case 'tactical':
      if (!v.driver || v.driver.isDown) { v.brain = 'parked'; return; }
      if (W.level <= 0) { v.brain = 'leave'; v.siren = false; return; }
      pursueDrive(g, v, dt);
      return;
    default:
      if (v.stolenBy !== 'player' && !v.driver) { v.input.throttle = 0; v.input.brake = 1; }
  }
}

function pursueDrive(g: Game, v: AiCar, dt: number) {
  const W = g.wanted, p = g.player, pv = p.vehicle;
  v.siren = true;
  const fresh = W.seen || Math.hypot(p.x - v.x, p.y - v.y) < 260;
  const tx = fresh ? p.x : W.lastX, ty = fresh ? p.y : W.lastY;
  const d = Math.hypot(tx - v.x, ty - v.y);
  const los = g.los(v.x, v.y, tx, ty);
  const tacticalVan = v.state === 'tactical';
  // on-foot suspect: pull up and get out
  if (!pv && ((d < (tacticalVan ? 260 : 190) && los) || (d < 120))) { deploy(g, v); return; }
  // suspect's car stopped: get out and make the arrest
  if (pv && pv.speed < 40 && d < 110 && v.speed < 60) { deploy(g, v); return; }
  if (tacticalVan && pv && d < 200 && los) { deploy(g, v); return; }
  let ax = tx, ay = ty, want = v.def.maxSpeed * 0.92;
  if (d > 280 || !los) {
    // follow the road graph
    v.t -= dt;
    if (v.t <= 0 || !v.path.length) {
      v.t = 1.2;
      const a = nearestNode(g.city, v.x, v.y), b = nearestNode(g.city, tx, ty);
      v.path = roadPath(g.city, a.id, b.id) ?? [];
      if (v.path.length > 1 && Math.hypot(g.city.nodes[v.path[0]].x - v.x, g.city.nodes[v.path[0]].y - v.y) < 90) v.path.shift();
    }
    while (v.path.length) {
      const n = g.city.nodes[v.path[0]];
      if (Math.hypot(n.x - v.x, n.y - v.y) < 46) v.path.shift(); else break;
    }
    if (v.path.length) {
      const n = g.city.nodes[v.path[0]];
      ax = n.x; ay = n.y;
      const turn = Math.abs(Math.atan2(Math.sin(Math.atan2(ay - v.y, ax - v.x) - v.angle), Math.cos(Math.atan2(ay - v.y, ax - v.x) - v.angle)));
      const dn = Math.hypot(ax - v.x, ay - v.y);
      if (v.path.length > 1 && dn < 140) {
        const n2 = g.city.nodes[v.path[1]];
        const h1 = Math.atan2(n.y - v.y, n.x - v.x), h2 = Math.atan2(n2.y - n.y, n2.x - n.x);
        const corner = Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1)));
        if (corner > 0.5) want = Math.min(want, 150);
      }
      if (turn > 0.9) want = Math.min(want, 120);
    }
  } else if (pv) {
    const lead = 0.35;
    ax = pv.x + pv.vx * lead; ay = pv.y + pv.vy * lead;
    if (W.level >= 3) want = v.def.maxSpeed; // ram
    else want = clamp(pv.speed + (d - 70) * 1.6, 40, v.def.maxSpeed);
  } else {
    want = clamp((d - 60) * 1.5, 30, v.def.maxSpeed * 0.8);
  }
  // avoid other traffic unless ramming the suspect
  const ob = obstacleAhead(g, v, 55, (o) => o === pv || o === p);
  steerTo(v, ax, ay, want);
  if (ob < 40) { v.input.steer = clamp(v.input.steer + 0.7, -1, 1); if (ob < 18) { v.input.throttle *= 0.4; } }
  v.input.steer = clamp(v.input.steer + whiskers(g, v) * 0.6, -1, 1);
  if (unstick(v, dt, want > 30)) v.path = [];
}

/** Officers get out of a cruiser (or van) next to it and chase on foot. */
function deploy(g: Game, v: AiCar) {
  const people = [v.driver, ...v.riders].filter((c): c is Character => !!c);
  v.driver = null; v.riders = [];
  v.brain = 'parked';
  v.input.throttle = 0; v.input.brake = 1;
  const ca = Math.cos(v.angle), sa = Math.sin(v.angle);
  people.forEach((c, i) => {
    const side = i % 2 ? 1 : -1;
    const along = (Math.floor(i / 2) - 0.5) * 14;
    c.vehicle = null;
    c.x = v.x + ca * along - sa * side * (v.def.width / 2 + 9);
    c.y = v.y + sa * along + ca * side * (v.def.width / 2 + 9);
    c.state = 'pursue'; c.dispatched = true; c.car = v; c.alert = 1;
    c.vx = 0; c.vy = 0;
  });
  g.sound('door', v.x, v.y, 0.6);
}

// ------------------------------------------------------------------ helicopter

function updateHeli(g: Game, dt: number) {
  const h = g.heli, W = g.wanted, p = g.player;
  const want = W.level > 0 && H.wanted[W.level - 1].helicopter;
  if (want && !h.active) {
    const a = Math.random() * Math.PI * 2;
    h.active = true; h.leaving = false;
    h.x = p.x + Math.cos(a) * 1100; h.y = p.y + Math.sin(a) * 1100;
    h.sx = h.x; h.sy = h.y; h.t = 0;
    g.toast('Police helicopter overhead!', 'heat');
  }
  if (!h.active) return;
  h.t += dt;
  if (!want) h.leaving = true;
  if (h.leaving) {
    const dx = h.x - p.x, dy = h.y - p.y, l = Math.hypot(dx, dy) || 1;
    h.x += (dx / l) * 260 * dt; h.y += (dy / l) * 260 * dt;
    h.sx = h.x; h.sy = h.y;
    if (l > 1500) h.active = false;
    return;
  }
  const seen = W.seen;
  const tx = seen ? p.x : W.lastX, ty = seen ? p.y : W.lastY;
  // body drifts toward the target
  const dx = tx - h.x, dy = ty - h.y, l = Math.hypot(dx, dy) || 1;
  const sp = Math.min(230, l * 1.2);
  h.x += (dx / l) * sp * dt; h.y += (dy / l) * sp * dt;
  // spotlight tracks (or sweeps around the last known position)
  const sx = seen ? p.x : W.lastX + Math.cos(h.t * 1.3) * 110, sy = seen ? p.y : W.lastY + Math.sin(h.t * 1.3) * 110;
  const ex = sx - h.sx, ey = sy - h.sy, el = Math.hypot(ex, ey) || 1;
  const ss = Math.min(el / dt, 240);
  h.sx += (ex / el) * ss * dt; h.sy += (ey / el) * ss * dt;
}

/** Draw the helicopter body (call after everything else in world space). */
export function drawHeli(g: Game, ctx: CanvasRenderingContext2D) {
  const h = g.heli;
  if (!h.active) return;
  const ang = Math.atan2(h.sy - h.y, h.sx - h.x);
  // shadow on the ground
  ctx.save();
  ctx.translate(h.x + 30, h.y + 40);
  ctx.rotate(ang);
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath(); ctx.ellipse(0, 0, 26, 11, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.translate(h.x, h.y);
  ctx.rotate(ang);
  ctx.fillStyle = '#1b2433';
  ctx.beginPath(); ctx.ellipse(0, 0, 22, 10, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillRect(-40, -2.5, 22, 5);
  ctx.fillStyle = '#9fb7d8';
  ctx.beginPath(); ctx.ellipse(10, 0, 8, 6, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(220,230,240,0.55)'; ctx.lineWidth = 3;
  const r = h.t * 30;
  for (let k = 0; k < 2; k++) {
    const a = r + (k * Math.PI) / 2;
    ctx.beginPath(); ctx.moveTo(Math.cos(a) * -34, Math.sin(a) * -34); ctx.lineTo(Math.cos(a) * 34, Math.sin(a) * 34); ctx.stroke();
  }
  ctx.fillStyle = Math.floor(h.t * 3) % 2 ? '#ff4040' : '#3070ff';
  ctx.beginPath(); ctx.arc(-38, 0, 2.5, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}
