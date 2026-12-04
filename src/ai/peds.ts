// Pedestrians and shopkeepers: walk the sidewalk graph, cross at crosswalks, flee, phone in crimes, recover.
import type { Game } from '../game/game';
import { Character, randomLook } from '../entities/character';
import { PED_TILE, FLAG, TILE, DIR_X, DIR_Y } from '../world/tiles';
import { clamp } from '../core/math';

const MAX_PEDS = 70;
const KEEPER_KINDS = new Set(['corner_store', 'liquor', 'diner', 'jewelry', 'shop', 'hardware', 'armory', 'outfitter']);

export function pedTile(g: Game, tx: number, ty: number): boolean {
  const c = g.city;
  if (tx < 0 || ty < 0 || tx >= c.W || ty >= c.H) return false;
  const i = ty * c.W + tx;
  return PED_TILE[c.tiles[i]] === 1 || (c.tiles[i] === TILE.ROAD && (c.flags[i] & FLAG.CROSSWALK) !== 0);
}

export function spawnPed(g: Game, tx: number, ty: number): Character {
  const T = g.city.T;
  const d = g.city.districts[g.city.district[ty * g.city.W + tx]];
  const rich = Math.random() < (d.wealth - 0.6) * 0.35;
  const drunk = !rich && g.minutes > 120 && (d.style === 'nightlife' || d.style === 'projects') && Math.random() < 0.12;
  const look = randomLook(Math.random, rich ? 'rich' : 'civ');
  const c = new Character('ped', rich ? 'wealthy' : drunk ? 'drunk' : 'civilian', (tx + 0.5) * T, (ty + 0.5) * T, look);
  c.walk = drunk ? 38 : 48 + Math.random() * 22;
  c.run = 130 + Math.random() * 25;
  c.hp = c.maxHp = 50;
  c.brain = 'ped'; c.state = 'walk';
  initWalker(g, c, tx, ty);
  return g.addChar(c);
}

/** Prepare a character to walk the sidewalk graph from tile (tx, ty). */
export function initWalker(g: Game, c: Character, tx: number, ty: number) {
  const dirs = [0, 1, 2, 3].filter((k) => pedTile(g, tx + DIR_X[k], ty + DIR_Y[k]));
  c.t2 = dirs.length ? dirs[Math.floor(Math.random() * dirs.length)] : 0;
  c.tile = ty * g.city.W + tx;
  c.gx = c.x; c.gy = c.y;
}

/** A random sidewalk tile (not a crosswalk) at distance [r0, r1] from (x, y); off-screen unless allowVisible. */
export function sidewalkSpot(g: Game, x: number, y: number, r0: number, r1: number, allowVisible = false, district = -1, tries = 40): { tx: number; ty: number } | null {
  const city = g.city, T = city.T;
  for (let k = 0; k < tries; k++) {
    const a = Math.random() * Math.PI * 2, r = r0 + Math.random() * (r1 - r0);
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    const tx = Math.floor(px / T), ty = Math.floor(py / T);
    if (!pedTile(g, tx, ty) || city.tiles[ty * city.W + tx] === TILE.ROAD) continue;
    if (district >= 0 && city.district[ty * city.W + tx] !== district) continue;
    if (!allowVisible && g.cam.visible(px, py, 30)) continue;
    return { tx, ty };
  }
  return null;
}

export function updatePeds(g: Game, dt: number) {
  const p = g.player, city = g.city, T = city.T;
  // despawn far ambient peds
  let live = 0;
  for (const c of g.chars) {
    if (c.kind !== 'ped' || c.despawn || c.vehicle || c.brain === 'driver') continue;
    const d2 = (c.x - p.x) ** 2 + (c.y - p.y) ** 2;
    if (c.keeper) { if (d2 > 1100 * 1100) c.despawn = true; continue; }
    if (d2 > 1200 * 1200 && !g.cam.visible(c.x, c.y, 40)) { c.despawn = true; continue; }
    live++;
  }
  const dens = g.districtDef(p.x, p.y).pedDensity;
  const target = Math.min(MAX_PEDS, Math.round(46 * dens));
  const initial = g.time < 1;
  for (let k = 0; k < (initial ? 200 : 8) && live < target; k++) {
    const a = Math.random() * Math.PI * 2, r = initial ? 80 + Math.random() * 820 : 450 + Math.random() * 450;
    const x = p.x + Math.cos(a) * r, y = p.y + Math.sin(a) * r;
    const tx = Math.floor(x / T), ty = Math.floor(y / T);
    if (!pedTile(g, tx, ty) || city.tiles[ty * city.W + tx] === TILE.ROAD) continue;
    if (!initial && g.cam.visible(x, y, 30)) continue;
    spawnPed(g, tx, ty); live++;
  }
  updateKeepers(g);
  for (const c of g.chars) if (c.brain === 'ped' && !c.despawn) thinkPed(g, c, dt);
}

function updateKeepers(g: Game) {
  const p = g.player;
  let count = g.chars.filter((c) => c.keeper && !c.despawn).length;
  if (count >= 8) return;
  for (const b of g.city.buildings) {
    if (!KEEPER_KINDS.has(b.kind)) continue;
    const d2 = (b.door.x - p.x) ** 2 + (b.door.y - p.y) ** 2;
    if (d2 > 650 * 650 || d2 < 200 * 200) continue;
    if (g.chars.some((c) => c.keeper && c.home && c.home.x === b.door.x && c.home.y === b.door.y && !c.despawn)) continue;
    const look = randomLook(Math.random); look.apron = true;
    const c = new Character('ped', 'shopkeeper', b.door.x, b.door.y, look);
    c.keeper = true; c.brain = 'ped'; c.state = 'keep'; c.home = { x: b.door.x, y: b.door.y };
    c.facing = [-Math.PI / 2, 0, Math.PI / 2, Math.PI][b.door.dir];
    c.hp = c.maxHp = 60; c.walk = 0; c.run = 130;
    c.name = b.name;
    g.addChar(c);
    if (++count >= 8) break;
  }
}

function thinkPed(g: Game, c: Character, dt: number) {
  if (c.vehicle) return;
  if (c.alert > 0) c.alert -= dt;
  if (c.speechT > 0) c.speechT -= dt;
  if (c.isDown) { c.vx = 0; c.vy = 0; return; }
  if (c.state === 'recovered') { c.state = 'flee'; c.fleeT = 6; c.fleeX = g.player.x; c.fleeY = g.player.y; }
  if (c.stun > 0) { c.vx *= 0.8; c.vy *= 0.8; return; }
  // fleeing (before a call, or panicking)
  if (c.fleeT > 0) {
    c.fleeT -= dt;
    const dx = c.x - c.fleeX, dy = c.y - c.fleeY;
    const d = Math.hypot(dx, dy) || 1;
    // keep to walkable ground: blend the away-vector with free directions
    let ax = dx / d, ay = dy / d;
    const T = g.city.T, tx = Math.floor((c.x + ax * 20) / T), ty = Math.floor((c.y + ay * 20) / T);
    const t = g.city.tiles[ty * g.city.W + tx];
    if (t === undefined || t >= 10) { const s = c.id % 2 ? 1 : -1; [ax, ay] = [-ay * s, ax * s]; }
    c.vx = ax * c.run; c.vy = ay * c.run;
    c.facing = Math.atan2(c.vy, c.vx);
    if (c.fleeT <= 0 && c.state !== 'witness') resumeWalk(g, c);
    return;
  }
  if (c.call >= 0) {
    // on the phone: stand still, face the player
    c.vx = 0; c.vy = 0;
    c.facing = Math.atan2(g.player.y - c.y, g.player.x - c.x);
    return;
  }
  if (c.state === 'witness') { resumeWalk(g, c); return; }
  if (c.state === 'keep') {
    if (c.home) {
      const dx = c.home.x - c.x, dy = c.home.y - c.y;
      const d = Math.hypot(dx, dy);
      if (d > 4) { c.vx = (dx / d) * 50; c.vy = (dy / d) * 50; } else { c.vx = 0; c.vy = 0; }
    }
    return;
  }
  if (c.state === 'cower') { c.vx = 0; c.vy = 0; c.t -= dt; if (c.t <= 0) c.state = c.keeper ? 'keep' : 'walk'; return; }
  if (c.state === 'idle') {
    c.vx = 0; c.vy = 0; c.t -= dt;
    if (c.t <= 0) c.state = 'walk';
    return;
  }
  walk(g, c, dt);
}

export function resumeWalk(g: Game, c: Character) {
  const T = g.city.T;
  c.state = c.keeper ? 'keep' : 'walk';
  const tx = Math.floor(c.x / T), ty = Math.floor(c.y / T);
  if (!c.keeper) {
    // find a nearby walkable tile to rejoin the sidewalk graph
    let best = -1, bd = Infinity;
    for (let y = ty - 3; y <= ty + 3; y++) for (let x = tx - 3; x <= tx + 3; x++) {
      if (!pedTile(g, x, y)) continue;
      const d = (x - tx) ** 2 + (y - ty) ** 2;
      if (d < bd) { bd = d; best = y * g.city.W + x; }
    }
    if (best < 0) { c.state = 'lost'; c.t = 0; return; }
    c.tile = best;
    c.gx = ((best % g.city.W) + 0.5) * T; c.gy = (Math.floor(best / g.city.W) + 0.5) * T;
  }
}

/** Walk the sidewalk graph (used by pedestrians, patrol officers and gang patrols). */
export function walk(g: Game, c: Character, dt: number) {
  const city = g.city, T = city.T, W = city.W;
  if (c.state === 'lost') {
    // wander towards the nearest sidewalk; despawn if hopeless
    c.t += dt;
    if (c.t > 10) c.despawn = true;
    resumeWalk(g, c);
    if (c.state === 'lost') { c.vx *= 0.9; c.vy *= 0.9; return; }
  }
  const dx = c.gx - c.x, dy = c.gy - c.y;
  const d = Math.hypot(dx, dy);
  if (d < 4) {
    // choose the next tile
    const tx = c.tile % W, ty = (c.tile - tx) / W;
    const dir = c.t2;
    const left = (dir + 3) & 3, right = (dir + 1) & 3, back = (dir + 2) & 3;
    const order = Math.random() < 0.75 ? [dir, Math.random() < 0.5 ? left : right, Math.random() < 0.5 ? right : left] : [Math.random() < 0.5 ? left : right, dir, Math.random() < 0.5 ? right : left];
    let next = -1;
    for (const k of order) if (pedTile(g, tx + DIR_X[k], ty + DIR_Y[k])) { next = k; break; }
    if (next < 0) next = pedTile(g, tx + DIR_X[back], ty + DIR_Y[back]) ? back : -1;
    if (next < 0) { c.state = 'idle'; c.t = 1; return; }
    const nx = tx + DIR_X[next], ny = ty + DIR_Y[next];
    // wait at a crosswalk while traffic is close
    if (city.tiles[ny * W + nx] === TILE.ROAD && city.tiles[c.tile] !== TILE.ROAD) {
      const cx = (nx + 0.5) * T, cy = (ny + 0.5) * T;
      if (g.nearVehicles(cx, cy, 70).some((v) => v.speed > 25)) { c.state = 'idle'; c.t = 0.6; return; }
    }
    c.t2 = next;
    c.tile = ny * W + nx;
    // keep to the right of the walking direction
    const off = 6 + (c.id % 3) * 1.5;
    c.gx = (nx + 0.5) * T - DIR_Y[next] * off;
    c.gy = (ny + 0.5) * T + DIR_X[next] * off;
    if (Math.random() < 0.015 && city.tiles[c.tile] !== TILE.ROAD) { c.state = 'idle'; c.t = 1.5 + Math.random() * 3; }
    return;
  }
  const sp = c.archetype === 'drunk' ? c.walk * (0.8 + Math.sin(g.realTime * 2 + c.id) * 0.3) : c.walk;
  let vx = (dx / d) * sp, vy = (dy / d) * sp;
  if (c.archetype === 'drunk') { const s = Math.sin(g.realTime * 3 + c.id) * 0.5; [vx, vy] = [vx - vy * s * 0.5, vy + vx * s * 0.5]; }
  c.vx = vx; c.vy = vy;
  c.facing = Math.atan2(vy, vx);
}

/** React to violence nearby: panic and flee. */
export function panic(g: Game, x: number, y: number, radius: number, seconds = 5) {
  for (const c of g.near(x, y, radius)) {
    if (c.kind !== 'ped' || c.isDown || c.vehicle) continue;
    if (c.call >= 0) continue;
    c.fleeT = Math.max(c.fleeT, seconds * (0.7 + Math.random() * 0.6));
    c.fleeX = x; c.fleeY = y;
    if (c.state !== 'witness') c.state = 'flee';
    c.alert = 1;
  }
}

export function pedClamp(v: number) { return clamp(v, 0, 1); }
