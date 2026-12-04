// Party crew in the world: follow in formation, fight hostiles, ride in the player's car, catch up (GDD B.12).
import { DATA } from '../data';
import type { Game } from '../game/game';
import { Character } from '../entities/character';
import type { Vehicle } from '../entities/vehicle';
import { crewMaxHp, partyMembers, type CrewMember } from '../game/career';
import { enemies, weaponStats } from '../systems/combat';
import { SOLID } from '../world/tiles';
import { rayClear } from '../world/collision';
import { fight } from './gangs';
import { sidewalkSpot } from './peds';

const SLOTS: [number, number][] = [[-26, -18], [-26, 18], [-46, 0]];

export function crewCharacter(g: Game, m: CrewMember, x: number, y: number): Character {
  const look = {
    skin: m.look.skin, top: m.look.jacket, bottom: '#23252b', hair: '#1c1410',
    hat: (m.look.hat as Character['look']['hat']) ?? 'none', hatColor: g.career.gang.color,
  };
  const c = new Character('crew', m.role, x, y, look);
  c.crewId = m.id; c.faction = 'player';
  c.name = m.nick;
  c.hp = c.maxHp = crewMaxHp(m);
  let speed = 1;
  for (const t of m.traits) speed *= DATA.trait[t]?.mods.speedMult ?? 1;
  c.walk = 95 * speed; c.run = 165 * speed;
  c.weapon = m.weapon || 'fists';
  c.mag = weaponStats(c).magazine;
  c.ring = '#4aa3ff';
  c.badge = m.role; // role icon above the head (render/world.ts)
  c.brain = 'crew'; c.state = 'follow';
  return c;
}

/** Put tonight's party into the world around the player. */
export function spawnParty(g: Game) {
  for (const c of g.party) c.despawn = true;
  g.party = [];
  const p = g.player;
  partyMembers(g.career).forEach((m, i) => {
    const [ox, oy] = SLOTS[i % SLOTS.length];
    const c = crewCharacter(g, m, p.x + ox * 0.6, p.y + oy * 0.6);
    g.addChar(c);
    g.party.push(c);
  });
}

/** Crew get in when the player enters a car; extra crew make their own way home. */
export function boardParty(g: Game, v: Vehicle) {
  for (const c of g.party) {
    if (c.despawn || c.isDown || c.vehicle) continue;
    const d = Math.hypot(c.x - v.x, c.y - v.y);
    if (d > 240) continue;
    if (v.seatsFree > 0) { c.vehicle = v; v.riders.push(c); c.vx = 0; c.vy = 0; c.state = 'ride'; }
    else if (v.def.seats < 3) { c.state = 'home'; c.say('I’ll make my own way.'); }
  }
}

/** Riders get out with the player; crew left far behind catch up. */
export function unboardParty(g: Game, v: Vehicle) {
  const ca = Math.cos(v.angle), sa = Math.sin(v.angle);
  let i = 0;
  for (const c of g.party) {
    if (c.vehicle !== v) continue;
    v.riders = v.riders.filter((r) => r !== c);
    c.vehicle = null;
    const side = i % 2 ? 1 : -1;
    const tryX = v.x - ca * (8 + i * 10) - sa * side * (v.def.width / 2 + 10);
    const tryY = v.y - sa * (8 + i * 10) + ca * side * (v.def.width / 2 + 10);
    const T = g.city.T;
    const free = !SOLID[g.city.tiles[Math.floor(tryY / T) * g.city.W + Math.floor(tryX / T)]];
    c.x = free ? tryX : g.player.x; c.y = free ? tryY : g.player.y;
    c.state = 'follow';
    i++;
  }
  for (const c of g.party) if (!c.vehicle && c.state !== 'home' && Math.hypot(c.x - g.player.x, c.y - g.player.y) > 500) catchUp(g, c);
}

function catchUp(g: Game, c: Character) {
  const p = g.player, T = g.city.T;
  const s = sidewalkSpot(g, p.x, p.y, 120, 300, false) ?? sidewalkSpot(g, p.x, p.y, 40, 160, true);
  if (!s) return;
  c.x = (s.tx + 0.5) * T; c.y = (s.ty + 0.5) * T; c.vx = 0; c.vy = 0;
}

export function updateCrew(g: Game, dt: number) {
  const p = g.player;
  g.party = g.party.filter((c) => !c.despawn);
  g.party.forEach((c, i) => {
    if (c.speechT > 0) c.speechT -= dt;
    if (c.vehicle || c.isDown) { if (c.isDown) { c.vx = 0; c.vy = 0; } return; }
    if (c.stun > 0) { c.vx *= 0.85; c.vy *= 0.85; return; }
    if (c.state === 'recovered') c.state = 'follow';
    if (c.state === 'home') {
      const dx = c.x - p.x, dy = c.y - p.y, l = Math.hypot(dx, dy) || 1;
      c.vx = (dx / l) * c.walk; c.vy = (dy / l) * c.walk;
      if (l > 500 && !g.cam.visible(c.x, c.y, 40)) c.despawn = true;
      return;
    }
    // fight anything hostile near the player
    if (c.target && (c.target.isDown || c.target.despawn || !enemies(g, c, c.target) || Math.hypot(c.target.x - p.x, c.target.y - p.y) > 320)) c.target = null;
    if (!c.target) c.target = findEnemy(g, c);
    if (c.target) { fight(g, c, c.target, dt); return; }
    const d = Math.hypot(p.x - c.x, p.y - c.y);
    if (d > 900 && !p.vehicle) { catchUp(g, c); return; }
    // formation slot behind the player (or near the car while the player drives)
    const [ox, oy] = SLOTS[i % SLOTS.length];
    const fa = p.vehicle ? p.vehicle.angle : p.facing;
    const ca = Math.cos(fa), sa = Math.sin(fa);
    let sx = p.x + ca * ox - sa * oy, sy = p.y + sa * ox + ca * oy;
    const T = g.city.T;
    if (SOLID[g.city.tiles[Math.floor(sy / T) * g.city.W + Math.floor(sx / T)]]) { sx = p.x; sy = p.y; }
    const ds = Math.hypot(sx - c.x, sy - c.y);
    if (ds < 6) { c.vx = 0; c.vy = 0; if (p.speed < 5) c.facing = p.facing; return; }
    let wx = sx, wy = sy;
    if (ds > 30 && !rayClear(g.city, c.x, c.y, sx, sy, SOLID)) {
      const n = g.flow.next(c.x, c.y);
      if (n) { wx = n.x; wy = n.y; }
    }
    const sp = ds > 70 || p.speed > 100 ? c.run : Math.max(c.walk * 0.6, Math.min(c.walk, ds * 3));
    const mx = wx - c.x, my = wy - c.y, l = Math.hypot(mx, my) || 1;
    c.vx = (mx / l) * sp; c.vy = (my / l) * sp;
    c.facing = Math.atan2(my, mx);
  });
}

function findEnemy(g: Game, c: Character): Character | null {
  const p = g.player;
  let best: Character | null = null, bd = Infinity;
  for (const t of g.near(p.x, p.y, 260)) {
    if (!enemies(g, c, t)) continue;
    // police are only fought when they are already fighting us
    if (t.kind === 'police' && t.target !== p && t.target !== c && g.wanted.level < 2) continue;
    const d = Math.hypot(t.x - c.x, t.y - c.y);
    const bonus = t.target === p ? -80 : 0;
    if (d + bonus < bd && g.los(c.x, c.y, t.x, t.y)) { bd = d + bonus; best = t; }
  }
  return best;
}

/**
 * Mid-night party swap at a safehouse (GDD B.16): crew no longer in the party go home (a downed one is injured),
 * new party members join at the player's side.
 */
export function refreshParty(g: Game, injure: (id: string) => void) {
  const want = new Set(partyMembers(g.career).map((m) => m.id));
  for (const c of g.party) {
    if (c.crewId && want.has(c.crewId) && !c.despawn && c.state !== 'home') continue;
    if (c.isDown && c.crewId) injure(c.crewId);
    if (c.vehicle) g.exitVehicle(c);
    c.despawn = true;
  }
  g.party = g.party.filter((c) => !c.despawn);
  const p = g.player;
  partyMembers(g.career).forEach((m, i) => {
    if (g.party.some((c) => c.crewId === m.id)) return;
    const [ox, oy] = SLOTS[i % SLOTS.length];
    const c = crewCharacter(g, m, p.x + ox * 0.6, p.y + oy * 0.6);
    g.addChar(c);
    g.party.push(c);
  });
}
