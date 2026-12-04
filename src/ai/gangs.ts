// Rival gangs: members hang out and patrol their turf, turn hostile through aggression, provocation or HQ
// proximity, and brawl with rival factions near the borders (GDD B.5, B.13).
import { DATA } from '../data';
import type { Game } from '../game/game';
import { Character, gangLook } from '../entities/character';
import { enemies, tryAttack, weaponStats } from '../systems/combat';
import { canSee } from '../systems/heat';
import { initWalker, resumeWalk, sidewalkSpot, walk } from './peds';
import { tierIndex } from '../game/career';
import { SOLID } from '../world/tiles';
import { rayClear } from '../world/collision';

const R = DATA.factions.rules;
const HOSTILE_RING = '#ff3b3b';
let spawnTimer = 0;

export function makeGangMember(g: Game, faction: string, x: number, y: number, weapon?: string): Character {
  const f = DATA.faction[faction];
  const c = new Character('gang', 'gang', x, y, gangLook(Math.random, f.color));
  c.faction = faction;
  c.hp = c.maxHp = Math.round(70 * g.rivalMult());
  c.walk = 58; c.run = 145;
  const tier = tierIndex(g.career.player.rep);
  const pool = f.memberWeapons[Math.min(tier, f.memberWeapons.length - 1)];
  c.weapon = weapon ?? pool[Math.floor(Math.random() * pool.length)];
  c.mag = weaponStats(c).magazine;
  c.brain = 'gang'; c.state = 'hang';
  return g.addChar(c);
}

/** Make a member hostile to the player (red ring). */
export function provoke(c: Character, target: Character | null) {
  c.hostile = true; c.ring = HOSTILE_RING;
  if (target && !c.target) c.target = target;
  c.alert = 1.5;
}

export function updateGangs(g: Game, dt: number) {
  const p = g.player, city = g.city, T = city.T;
  spawnTimer -= dt;
  if (spawnTimer <= 0) {
    spawnTimer = g.time < 1 ? 0 : 1;
    const seen = new Set<number>();
    const samples: [number, number][] = [[p.x, p.y]];
    for (let k = 0; k < 8; k++) samples.push([p.x + Math.cos((k * Math.PI) / 4) * 650, p.y + Math.sin((k * Math.PI) / 4) * 650]);
    for (const [x, y] of samples) {
      const tx = Math.floor(x / T), ty = Math.floor(y / T);
      if (tx < 0 || ty < 0 || tx >= city.W || ty >= city.H) continue;
      seen.add(city.district[ty * city.W + tx]);
    }
    for (const di of seen) {
      const d = city.districts[di];
      if (!d.faction) continue;
      const fs = g.career.factions[d.faction];
      if (!fs || fs.defeated) continue;
      const target = Math.round(2 + fs.control / 20);
      let live = 0;
      for (const c of g.chars) if (c.kind === 'gang' && c.faction === d.faction && !c.despawn && !c.enc && (c.x - p.x) ** 2 + (c.y - p.y) ** 2 < 1400 * 1400) live++;
      if (live >= target) continue;
      const hq = city.buildings.find((b) => b.kind === 'hq' && b.faction === d.faction);
      const guards = g.chars.filter((c) => c.kind === 'gang' && c.faction === d.faction && c.state === 'guard' && !c.despawn).length;
      if (hq && Math.hypot(hq.door.x - p.x, hq.door.y - p.y) < 950 && guards < 3) {
        const ox = (Math.random() - 0.5) * 50, oy = (Math.random() - 0.5) * 50;
        const fx = hq.door.x + Math.cos([-Math.PI / 2, 0, Math.PI / 2, Math.PI][hq.door.dir]) * 26 + ox;
        const fy = hq.door.y + Math.sin([-Math.PI / 2, 0, Math.PI / 2, Math.PI][hq.door.dir]) * 26 + oy;
        if (!SOLID[city.tiles[Math.floor(fy / T) * city.W + Math.floor(fx / T)]] && (g.time < 1 || !g.cam.visible(fx, fy, 30))) {
          const m = makeGangMember(g, d.faction, fx, fy);
          m.state = 'guard'; m.home = { x: fx, y: fy };
        }
        continue;
      }
      const s = sidewalkSpot(g, p.x, p.y, g.time < 1 ? 250 : 460, 900, g.time < 1, di);
      if (!s) continue;
      const n = Math.min(target - live, 1 + Math.floor(Math.random() * 3));
      let leader: Character | null = null;
      for (let i = 0; i < n; i++) {
        const m = makeGangMember(g, d.faction, (s.tx + 0.5) * T + i * 9, (s.ty + 0.5) * T + (i % 2) * 9);
        if (Math.random() < 0.5 || leader) {
          if (!leader) { leader = m; m.state = 'patrol'; initWalker(g, m, s.tx, s.ty); }
          else { m.state = 'patrol'; m.leader = leader; }
        } else { m.state = 'hang'; m.home = { x: m.x, y: m.y }; }
      }
    }
  }
  for (const c of g.chars) {
    if (c.kind !== 'gang' || c.despawn || c.enc) continue;
    if (g.career.factions[c.faction!]?.defeated) { c.despawn = !g.cam.visible(c.x, c.y, 30); }
    if ((c.x - p.x) ** 2 + (c.y - p.y) ** 2 > 1450 * 1450 && !g.cam.visible(c.x, c.y, 40)) c.despawn = true;
  }
  for (const c of g.chars) if (c.brain === 'gang' && !c.despawn) thinkGang(g, c, dt);
}

function thinkGang(g: Game, c: Character, dt: number) {
  if (c.vehicle) return;
  if (c.alert > 0) c.alert -= dt;
  if (c.speechT > 0) c.speechT -= dt;
  if (c.isDown) { c.vx = 0; c.vy = 0; return; }
  if (c.stun > 0) { c.vx *= 0.85; c.vy *= 0.85; return; }
  const p = g.player;
  const fs = g.career.factions[c.faction!];
  if (c.state === 'recovered') { c.state = 'hang'; c.home = { x: c.x, y: c.y }; }
  // hostility rules: aggression, HQ proximity (provocation is applied by the reactions system)
  if (!c.hostile && fs) {
    if (fs.aggression >= R.aggression.hostileAt) provoke(c, null);
    else if (c.state === 'guard' && Math.hypot(p.x - c.x, p.y - c.y) < 160) { provoke(c, p); c.say('Wrong door.'); }
  }
  if (c.target && (c.target.isDown || c.target.despawn || Math.hypot(c.target.x - c.x, c.target.y - c.y) > 520)) c.target = null;
  if (!c.target) c.target = pickTarget(g, c);
  if (c.target) { fight(g, c, c.target, dt); return; }
  switch (c.state) {
    case 'patrol': {
      const L = c.leader;
      if (L && !L.despawn && !L.isDown) {
        const d = Math.hypot(L.x - c.x, L.y - c.y);
        if (d > 18) { const sp = d > 60 ? c.run : c.walk + 10; c.vx = ((L.x - c.x) / d) * sp; c.vy = ((L.y - c.y) / d) * sp; c.facing = Math.atan2(c.vy, c.vx); }
        else { c.vx = 0; c.vy = 0; }
      } else {
        if (L) { c.leader = null; resumeWalk(g, c); }
        walk(g, c, dt);
      }
      return;
    }
    case 'guard':
    case 'hang': {
      // idle near home with a small wander
      const h = c.home ?? { x: c.x, y: c.y };
      c.t -= dt;
      if (c.t <= 0) { c.t = 2 + Math.random() * 4; c.gx = h.x + (Math.random() - 0.5) * 40; c.gy = h.y + (Math.random() - 0.5) * 40; }
      const d = Math.hypot(c.gx - c.x, c.gy - c.y);
      if (d > 4 && !SOLID[g.city.tiles[Math.floor(c.gy / g.city.T) * g.city.W + Math.floor(c.gx / g.city.T)]]) {
        c.vx = ((c.gx - c.x) / d) * 30; c.vy = ((c.gy - c.y) / d) * 30; c.facing = Math.atan2(c.vy, c.vx);
      } else { c.vx = 0; c.vy = 0; if (Math.random() < dt * 0.3) c.facing = Math.atan2(p.y - c.y, p.x - c.x); }
      return;
    }
    default:
      c.state = 'hang'; c.home = { x: c.x, y: c.y };
  }
}

/** Hostile members go for the player or crew they can see; any member may start a brawl with a rival faction. */
function pickTarget(g: Game, c: Character): Character | null {
  const p = g.player;
  if (c.hostile && !p.vehicle) {
    let best: Character | null = null, bd = Infinity;
    for (const t of [p, ...g.party]) {
      if (t.isDown || t.despawn || t.vehicle) continue;
      const d = Math.hypot(t.x - c.x, t.y - c.y);
      if (d < bd && d < 260 && canSee(g, c, t.x, t.y, 260, false)) { bd = d; best = t; }
    }
    if (best) { c.alert = 1.2; return best; }
  }
  // border brawls between rival factions
  if (Math.random() < 0.02) {
    for (const o of g.near(c.x, c.y, 140)) {
      if (o.kind !== 'gang' || o.faction === c.faction || o.isDown || o.enc) continue;
      if (!g.los(c.x, c.y, o.x, o.y)) continue;
      o.target = o.target ?? c;
      c.say(Math.random() < 0.5 ? 'Off our street!' : 'You lost?');
      return o;
    }
  }
  return null;
}

/** Shared fight behaviour for gang members, hostile encounter actors and crew. */
export function fight(g: Game, c: Character, t: Character, dt: number, speedMult = 1) {
  void dt;
  const w = weaponStats(c);
  const dx = t.x - c.x, dy = t.y - c.y;
  const d = Math.hypot(dx, dy);
  c.facing = Math.atan2(dy, dx);
  const los = g.los(c.x, c.y, t.x, t.y);
  const reach = w.kind === 'melee' ? w.range + c.r + t.r : Math.min(w.range * 0.75, 200);
  if (t.vehicle) {
    // a target in a car: shoot at it if armed, otherwise keep clear
    if (w.kind === 'ranged' && d < w.range * 0.8 && los) tryAttack(g, c, t);
    c.vx *= 0.8; c.vy *= 0.8;
    return;
  }
  if (d > reach - 2 || !los) {
    let wx = t.x, wy = t.y;
    if (!rayClear(g.city, c.x, c.y, t.x, t.y, SOLID)) {
      const n = (t === g.player ? g.flow : null)?.next(c.x, c.y);
      if (n) { wx = n.x; wy = n.y; }
    }
    const mx = wx - c.x, my = wy - c.y, l = Math.hypot(mx, my) || 1;
    c.vx = (mx / l) * c.run * speedMult; c.vy = (my / l) * c.run * speedMult;
    if (w.kind === 'ranged' && los && d < w.range * 0.85) tryAttack(g, c, t);
    return;
  }
  // in range: ranged fighters keep a little distance; melee fighters close in
  if (w.kind === 'ranged') {
    if (d < 70) { c.vx = (-dx / d) * c.walk; c.vy = (-dy / d) * c.walk; }
    else { const s = c.id % 2 ? 1 : -1; c.vx = (-dy / d) * 30 * s; c.vy = (dx / d) * 30 * s; }
  } else { c.vx *= 0.5; c.vy *= 0.5; }
  if (enemies(g, c, t) || t.kind === 'player' || t.kind === 'crew' || c.target === t) tryAttack(g, c, t);
}
