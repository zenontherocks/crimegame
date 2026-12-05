// The player: on-foot and driving controls, items, weapons, getting in and out of cars, camera (GDD B.3, B.6).
import { DATA } from '../data';
import type { Game } from './game';
import { Character } from '../entities/character';
import type { Vehicle } from '../entities/vehicle';
import { addItem, has, playerMaxHp } from './career';
import { crime, policeSeePlayer, reduceWanted } from '../systems/heat';
import { startReload, tryAttack, weaponStats } from '../systems/combat';
import { stashPlayerMag } from '../systems/night';
import { boardParty, unboardParty } from '../ai/crew';
import { panic } from '../ai/peds';
import { SOLID } from '../world/tiles';
import { approach, clamp } from '../core/math';

const PP = DATA.progression.player;
let lastGunCrime = -10;
let exhausted = false;

export function outfitLook(g: Game) {
  const o = DATA.item[g.career.player.outfit];
  const [top, bottom] = o?.colors ?? ['#3b4252', '#8a8f99'];
  return { top, bottom };
}

export function createPlayer(g: Game, x: number, y: number): Character {
  const o = outfitLook(g);
  const p = new Character('player', 'player', x, y, {
    skin: '#c68863', top: o.top, bottom: '#23252b', hair: '#1c1410', hat: 'none', hatColor: g.career.gang.color,
  });
  p.look.vest = false;
  p.faction = 'player';
  p.ring = '#ffffff';
  p.r = PP.radius;
  p.maxHp = playerMaxHp(g.career);
  p.hp = Math.min(p.maxHp, Math.max(1, g.career.player.hp));
  p.armor = g.career.player.armor; p.maxArmor = Math.max(p.armor, 70);
  p.walk = PP.walk; p.run = PP.sprint;
  p.stamina = PP.stamina;
  p.weapon = g.career.player.weapons.includes(g.career.player.equipped) ? g.career.player.equipped : 'fists';
  loadMag(g, p);
  g.player = p;
  g.addChar(p);
  return p;
}

/** Refresh the player's look after an outfit change. */
export function applyOutfit(g: Game) {
  const o = outfitLook(g);
  g.player.look.top = o.top;
  g.player.look.hatColor = g.career.gang.color;
}

function loadMag(g: Game, p: Character) {
  const w = DATA.weapon[p.weapon];
  if (!w || w.type !== 'ranged' || !w.ammo) { p.mag = 0; return; }
  const reserve = g.career.player.ammo[w.ammo] ?? 0;
  const take = Math.min(reserve, w.magazine ?? 0);
  p.mag = take;
  g.career.player.ammo[w.ammo] = reserve - take;
}

export function equipWeapon(g: Game, id: string) {
  const p = g.player;
  if (!g.career.player.weapons.includes(id) || p.weapon === id) return;
  stashPlayerMag(g);
  p.weapon = id; p.reloadT = 0;
  g.career.player.equipped = id;
  loadMag(g, p);
}

export function updatePlayer(g: Game, dt: number) {
  const p = g.player, inp = g.input;
  if (p.speechT > 0) p.speechT -= dt;
  if (p.vehicle) { drive(g, p.vehicle, dt); return; }
  if (g.wanted.hidden) {
    p.vx = 0; p.vy = 0;
    if (inp.wasPressed('interact') || inp.wasPressed('up') || inp.wasPressed('down') || inp.wasPressed('left') || inp.wasPressed('right')) {
      g.wanted.hidden = false; p.hidden = false; inp.consume('interact');
      g.toast('You climb out.', 'info');
    }
    return;
  }
  if (p.isDown) { p.vx = 0; p.vy = 0; return; }
  let mx = 0, my = 0;
  if (p.stun <= 0) {
    if (inp.isDown('left')) mx -= 1;
    if (inp.isDown('right')) mx += 1;
    if (inp.isDown('up')) my -= 1;
    if (inp.isDown('down')) my += 1;
  }
  const moving = mx !== 0 || my !== 0;
  if (moving) { const l = Math.hypot(mx, my); mx /= l; my /= l; }
  const outfit = DATA.item[g.career.player.outfit];
  const wantSprint = inp.isDown('sprint') && moving && !exhausted;
  if (wantSprint) {
    p.stamina = Math.max(0, p.stamina - PP.staminaDrain * dt);
    if (p.stamina <= 0) exhausted = true;
  } else {
    p.stamina = Math.min(PP.stamina, p.stamina + PP.staminaRegen * (outfit?.staminaRegenMult ?? 1) * dt);
    if (p.stamina > 20) exhausted = false;
  }
  const speed = wantSprint ? PP.sprint * (outfit?.sprintMult ?? 1) : PP.walk;
  const accel = 1300 * dt;
  if (p.stun > 0) { p.vx *= 0.85; p.vy *= 0.85; }
  else {
    p.vx = approach(p.vx, mx * speed, accel);
    p.vy = approach(p.vy, my * speed, accel);
  }
  if (moving && p.attackT <= 0) p.facing = Math.atan2(my, mx);
  // weapons
  // held to keep swinging or firing; wasPressed also catches a tap that began and ended between two frames
  if ((inp.isDown('attack') || inp.wasPressed('attack')) && p.stun <= 0) {
    const w = weaponStats(p);
    if (tryAttack(g, p) && w.kind === 'ranged') {
      panic(g, p.x, p.y, 420, 6);
      if (g.realTime - lastGunCrime > 2) { lastGunCrime = g.realTime; crime(g, 'gunfire', p.x, p.y, { noise: DATA.heat.witness.gunshotAlertRadius }); }
    }
  }
  if (inp.wasPressed('cycle')) {
    const list = g.career.player.weapons;
    const i = list.indexOf(p.weapon);
    equipWeapon(g, list[(i + 1) % list.length]);
    g.toast(DATA.weapon[p.weapon].name, 'info');
  }
  if (inp.wasPressed('reload')) startReload(g, p);
  if (inp.wasPressed('heal')) useHeal(g);
  if (inp.wasPressed('disguise')) useDisguise(g);
}

export function useHeal(g: Game) {
  const p = g.player;
  if (p.hp >= p.maxHp) { g.toast('Already at full health.', 'info'); return; }
  const missing = p.maxHp - p.hp;
  const hasB = has(g.career, 'bandages'), hasM = has(g.career, 'medkit');
  const id = hasB && (missing <= 45 || !hasM) ? 'bandages' : hasM ? 'medkit' : null;
  if (!id) { g.toast('No bandages or medkits.', 'bad'); return; }
  addItem(g.career, id, -1);
  p.hp = Math.min(p.maxHp, p.hp + (DATA.item[id].heal ?? 0));
  g.toast(`${DATA.item[id].name}: +${DATA.item[id].heal} health`, 'good');
  g.sound('heal');
}

export function useDisguise(g: Game) {
  if (!has(g.career, 'disguise_kit')) { g.toast('No disguise kit.', 'bad'); return; }
  if (g.wanted.level <= 0) { g.toast('Nothing to hide from.', 'info'); return; }
  if (policeSeePlayer(g)) { g.toast('An officer is watching you — get out of sight first.', 'bad'); return; }
  addItem(g.career, 'disguise_kit', -1);
  reduceWanted(g, DATA.item.disguise_kit.wantedReduce ?? 2, 'New look');
  g.sound('cloth');
}

// ------------------------------------------------------------------ driving

function drive(g: Game, v: Vehicle, dt: number) {
  const inp = g.input, p = g.player;
  if (v.driver !== p) {
    // riding as a passenger
    if (inp.wasPressed('vehicle')) { inp.consume('vehicle'); exitVehicle(g, p); }
    return;
  }
  const up = inp.isDown('up') ? 1 : 0, down = inp.isDown('down') ? 1 : 0;
  const steer = (inp.isDown('right') ? 1 : 0) - (inp.isDown('left') ? 1 : 0);
  v.input.throttle = up;
  v.input.brake = down;
  v.input.steer = approach(v.input.steer, steer, dt * 7);
  v.input.handbrake = inp.isDown('handbrake');
  if (inp.wasPressed('horn')) {
    g.sound('horn', v.x, v.y, 0.8);
    const ca = Math.cos(v.angle), sa = Math.sin(v.angle);
    for (const c of g.near(v.x + ca * 60, v.y + sa * 60, 70)) {
      if (c.kind !== 'ped' || c.isDown || c.keeper) continue;
      c.fleeT = Math.max(c.fleeT, 1.2); c.fleeX = v.x; c.fleeY = v.y;
    }
  }
  if (inp.wasPressed('vehicle')) {
    inp.consume('vehicle'); // the same press must not reach the card of the car you just left (interact runs later)
    if (v.speed > 80) g.toast('Slow down to get out.', 'info');
    else exitVehicle(g, p);
  }
}

/** Put a character into a vehicle as its driver. Ejects a current (civilian) driver. */
export function enterVehicle(g: Game, v: Vehicle, how: 'own' | 'steal' | 'carjack') {
  const p = g.player;
  if (v.driver && v.driver !== p) {
    const d = v.driver;
    v.driver = null; d.vehicle = null;
    const side = placeBeside(g, v, 1) ?? { x: v.x, y: v.y };
    d.x = side.x; d.y = side.y; d.brain = d.kind === 'ped' ? 'ped' : d.brain;
    d.state = 'flee'; d.fleeT = 6; d.fleeX = v.x; d.fleeY = v.y; d.alert = 2;
    d.say(Math.random() < 0.5 ? 'My car!' : 'Hey!');
  }
  v.driver = p; p.vehicle = v;
  v.sleep = false; v.locked = false; v.brain = ''; v.path = []; (v as Vehicle & { wps?: unknown }).wps = undefined;
  v.input.throttle = 0; v.input.brake = 0;
  p.vx = 0; p.vy = 0;
  const stolen = how !== 'own' && v.owner !== 'player';
  if (stolen) {
    v.stolenBy = 'player';
    if (v.owner === 'police') crime(g, 'police_car_theft', v.x, v.y, { car: v });
    v.owner = 'player';
    g.log.carsStolen++; g.career.stats.carsStolen++;
  }
  if (v.state === 'getaway' && v.t2 === 0) {
    v.t2 = 1;
    reduceWanted(g, 1, 'Getaway driver');
  }
  boardParty(g, v);
  g.sound('door', v.x, v.y, 0.7);
  g.emit('enterVehicle', { c: p, v, stolen });
}

/** A free spot next to a car (side 1 = driver/left, -1 = right). */
function placeBeside(g: Game, v: Vehicle, side: number): { x: number; y: number } | null {
  const ca = Math.cos(v.angle), sa = Math.sin(v.angle);
  const T = g.city.T;
  const cand: [number, number][] = [
    [0, -side * (v.def.width / 2 + 10)], [0, side * (v.def.width / 2 + 10)],
    [-(v.def.length / 2 + 10), 0], [v.def.length / 2 + 10, 0],
  ];
  for (const [ax, ay] of cand) {
    const x = v.x + ca * ax - sa * ay, y = v.y + sa * ax + ca * ay;
    const tx = Math.floor(x / T), ty = Math.floor(y / T);
    if (tx < 0 || ty < 0 || tx >= g.city.W || ty >= g.city.H) continue;
    if (!SOLID[g.city.tiles[ty * g.city.W + tx]]) return { x, y };
  }
  return null;
}

export function exitVehicle(g: Game, c: Character) {
  const v = c.vehicle;
  if (!v) return;
  if (v.driver === c) v.driver = null;
  else v.riders = v.riders.filter((r) => r !== c);
  c.vehicle = null;
  const spot = placeBeside(g, v, 1) ?? { x: v.x, y: v.y };
  c.x = spot.x; c.y = spot.y;
  c.vx = v.vx * 0.3; c.vy = v.vy * 0.3;
  if (!v.driver) { v.input.throttle = 0; v.input.brake = 0; v.input.steer = 0; v.input.handbrake = true; }
  if (c === g.player) {
    c.facing = v.angle;
    unboardParty(g, v);
    g.sound('door', v.x, v.y, 0.6);
    g.emit('exitVehicle', { c, v });
  }
}

// ------------------------------------------------------------------ camera

export function updateCamera(g: Game, dt: number) {
  const p = g.player, cam = g.cam;
  if (p.vehicle) {
    const v = p.vehicle;
    cam.viewTarget = 620 + 280 * clamp(v.speed / 300, 0, 1);
    cam.follow(dt, v.x, v.y, v.vx * 0.35, v.vy * 0.35, 5);
  } else {
    cam.viewTarget = 620;
    cam.follow(dt, p.x, p.y, Math.cos(p.facing) * 30, Math.sin(p.facing) * 30, 6);
  }
}
