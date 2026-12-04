// Combat: melee arcs, projectiles, damage, armor and knockdowns (GDD B.9).
import { DATA } from '../data';
import type { Game } from '../game/game';
import type { Character } from '../entities/character';
import { angleDiff, clamp } from '../core/math';
import { OPAQUE } from '../world/tiles';
import { damageVehicle } from '../game/physics';

export interface Shot {
  x: number; y: number; vx: number; vy: number; life: number;
  dmg: number; owner: Character; team: string; stun: number; color: string;
}

export interface WeaponStats {
  id: string; kind: 'melee' | 'ranged' | 'taser';
  damage: number; cooldown: number; range: number; arc: number; knockback: number;
  pellets: number; spread: number; speed: number; magazine: number; reload: number; stun: number; ammo: string | null;
}

export function team(c: Character): string {
  if (c.kind === 'player' || c.kind === 'crew') return 'player';
  if (c.kind === 'police') return 'police';
  if (c.kind === 'gang') return 'gang:' + c.faction;
  if (c.hostile) return 'hostile:' + (c.enc ? (c.enc as { id: number }).id : 0);
  return 'civ';
}

export function weaponStats(c: Character): WeaponStats {
  if (c.kind === 'police' || c.weapon === 'baton' || c.weapon === 'taser') {
    const id = c.weapon in DATA.heat.policeWeapons ? c.weapon : 'baton';
    const p = DATA.heat.policeWeapons[id];
    const ranged = id === 'pistol' || id === 'smg';
    return {
      id, kind: id === 'taser' ? 'taser' : ranged ? 'ranged' : 'melee', damage: p.damage, cooldown: p.cooldown, range: p.range,
      arc: 90, knockback: 50, pellets: 1, spread: id === 'smg' ? 8 : 4, speed: 850, magazine: id === 'smg' ? 30 : 8,
      reload: 1.6, stun: p.stun, ammo: null,
    };
  }
  const w = DATA.weapon[c.weapon] ?? DATA.weapon.fists;
  return {
    id: w.id, kind: w.type, damage: w.damage, cooldown: w.cooldown, range: w.range, arc: w.arc ?? 90,
    knockback: w.knockback ?? 60, pellets: w.pellets ?? 1, spread: w.spread ?? 0, speed: w.projectileSpeed ?? 900,
    magazine: w.magazine ?? 0, reload: w.reload ?? 1.5, stun: 0, ammo: w.ammo ?? null,
  };
}

/** Is `b` a legitimate target for `a` (used for aim assist and AI target selection)? */
export function enemies(g: Game, a: Character, b: Character): boolean {
  if (a === b || b.isDown || b.despawn || b.vehicle) return false;
  const ta = team(a), tb = team(b);
  if (ta === tb) return false;
  if (ta === 'player') return b.hostile || (tb === 'police' && g.wanted.level > 0) || (b.kind === 'gang' && b.hostile);
  if (tb === 'player') return a.hostile || (ta === 'police' && g.wanted.level > 0);
  if (ta.startsWith('gang:') && tb.startsWith('gang:')) return a.target === b || b.target === a;
  return a.target === b;
}

/** Damage multiplier for the attacker's melee (Brawn, Muscle in party, traits). */
function meleeMult(g: Game, c: Character): number {
  let m = 1;
  if (c.kind === 'player') m *= 1 + DATA.progression.attributeEffects.brawnMelee * g.career.player.attrs.brawn;
  if (c.kind === 'crew' && c.crewId) {
    const mem = g.career.crew.find((x) => x.id === c.crewId);
    if (mem) {
      m *= 1 + DATA.progression.attributeEffects.brawnMelee * mem.attrs.brawn;
      for (const t of mem.traits) m *= DATA.trait[t]?.mods.meleeMult ?? 1;
    }
  }
  if ((c.kind === 'player' || c.kind === 'crew') && g.partyHasRole('muscle')) m *= DATA.role.muscle.mods.partyMeleeMult ?? 1;
  if (c.kind === 'gang') m *= g.rivalMult();
  return m;
}

/** Attempt an attack in the facing direction (with auto-aim). Returns true if it fired/swung. */
export function tryAttack(g: Game, c: Character, aim: Character | null = null): boolean {
  if (c.cd > 0 || c.reloadT > 0 || c.isDown || c.stun > 0 || c.vehicle) return false;
  const w = weaponStats(c);
  if (aim) c.facing = Math.atan2(aim.y - c.y, aim.x - c.x);
  else if (c.kind === 'player') {
    const assist = autoAim(g, c, w.kind === 'melee' ? w.range + 30 : w.range);
    if (assist) c.facing = Math.atan2(assist.y - c.y, assist.x - c.x);
  }
  if (w.kind === 'melee') {
    c.cd = w.cooldown; c.attackT = 0.25;
    const reach = w.range + c.r + 7;
    const half = ((w.arc / 2) * Math.PI) / 180;
    let hits = 0;
    for (const t of g.near(c.x, c.y, reach + 8)) {
      if (t === c || t.isDown || t.vehicle || team(t) === team(c)) continue;
      const a = Math.atan2(t.y - c.y, t.x - c.x);
      if (Math.abs(angleDiff(c.facing, a)) > half && Math.hypot(t.x - c.x, t.y - c.y) > c.r + t.r + 2) continue;
      if (!g.los(c.x, c.y, t.x, t.y)) continue;
      const dmg = w.damage * meleeMult(g, c);
      damage(g, t, dmg, c, { knock: w.knockback, angle: a, ranged: false });
      hits++;
    }
    g.sound(hits ? 'punch' : 'whoosh', c.x, c.y, hits ? 0.8 : 0.35);
    return true;
  }
  if (w.kind === 'taser') {
    c.cd = w.cooldown; c.attackT = 0.2;
    const t = aim ?? autoAim(g, c, w.range);
    if (t && Math.hypot(t.x - c.x, t.y - c.y) <= w.range && g.los(c.x, c.y, t.x, t.y)) {
      g.fx.flash(t.x, t.y, 40, '#9fd8ff', 0.15);
      g.taserArcs.push({ x0: c.x, y0: c.y, x1: t.x, y1: t.y, life: 0.18 });
      if (Math.random() < 0.7) { damage(g, t, w.damage, c, { ranged: true, stun: w.stun }); g.sound('taser', t.x, t.y, 0.7); }
    }
    return true;
  }
  // ranged
  if (c.mag <= 0) { startReload(g, c); return false; }
  c.cd = w.cooldown; c.attackT = 0.12; c.recoil = 1;
  c.mag--;
  const t = team(c);
  const inacc = c.kind === 'player' ? 0 : c.kind === 'police' ? 0.06 : 0.09;
  for (let i = 0; i < w.pellets; i++) {
    const spread = ((w.spread * Math.PI) / 180) * (Math.random() - 0.5) + (Math.random() - 0.5) * inacc * 2;
    const a = c.facing + spread;
    const sp = w.speed * (w.pellets > 1 ? 0.85 + Math.random() * 0.3 : 1);
    const dmg = c.kind === 'gang' ? w.damage * g.rivalMult() : w.damage;
    g.shots.push({
      x: c.x + Math.cos(a) * 10, y: c.y + Math.sin(a) * 10, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
      life: w.range / sp, dmg, owner: c, team: t, stun: 0, color: c.kind === 'police' ? '180,220,255' : '255,230,150',
    });
  }
  g.fx.flash(c.x + Math.cos(c.facing) * 14, c.y + Math.sin(c.facing) * 14, 70, '#ffd27a', 0.06);
  g.sound(w.id === 'shotgun' ? 'shotgun' : w.id === 'smg' ? 'smg' : 'gun', c.x, c.y, 1);
  g.emit('gunshot', { by: c, x: c.x, y: c.y });
  if (c.mag <= 0) startReload(g, c);
  return true;
}

export function startReload(g: Game, c: Character) {
  const w = weaponStats(c);
  if (w.kind !== 'ranged' || c.reloadT > 0 || c.mag >= w.magazine) return;
  if (c.kind === 'player') {
    const reserve = g.career.player.ammo[w.ammo!] ?? 0;
    if (reserve <= 0) { if (c.mag <= 0) g.toast(`Out of ammo for the ${DATA.weapon[w.id].name}`, 'bad'); return; }
  }
  c.reloadT = w.reload;
  g.sound('reload', c.x, c.y, 0.5);
}

function finishReload(g: Game, c: Character) {
  const w = weaponStats(c);
  if (c.kind === 'player') {
    const key = w.ammo!;
    const reserve = g.career.player.ammo[key] ?? 0;
    const take = Math.min(reserve, w.magazine - c.mag);
    c.mag += take;
    g.career.player.ammo[key] = reserve - take;
  } else c.mag = w.magazine;
}

/** Nearest valid target within ±25° of facing (for the player), preferring hostiles. */
export function autoAim(g: Game, c: Character, range: number): Character | null {
  let best: Character | null = null, bestScore = Infinity;
  const cone = (25 * Math.PI) / 180;
  for (const t of g.near(c.x, c.y, range)) {
    if (t === c || t.isDown || t.vehicle || team(t) === team(c)) continue;
    const a = Math.atan2(t.y - c.y, t.x - c.x);
    const da = Math.abs(angleDiff(c.facing, a));
    if (da > cone) continue;
    const d = Math.hypot(t.x - c.x, t.y - c.y);
    const hostileBonus = enemies(g, c, t) ? 0 : 400;
    const score = d + da * 200 + hostileBonus;
    if (score < bestScore && g.los(c.x, c.y, t.x, t.y)) { bestScore = score; best = t; }
  }
  return best;
}

export interface DamageOpts { knock?: number; angle?: number; ranged?: boolean; stun?: number }

export function damage(g: Game, t: Character, amount: number, by: Character | null, o: DamageOpts = {}) {
  if (t.isDown || t.despawn || t.invulnerable) return;
  let dmg = amount;
  if (t.kind === 'player') {
    const outfit = DATA.item[g.career.player.outfit];
    if (outfit?.damageTakenMult) dmg *= outfit.damageTakenMult;
  }
  if (t.armor > 0) {
    const a = Math.min(t.armor, dmg);
    t.armor -= a; dmg -= a;
  }
  t.hp -= dmg;
  t.flash = 0.12;
  if (o.stun) t.stun = Math.max(t.stun, o.stun);
  if (o.knock && o.angle !== undefined) {
    t.vx += Math.cos(o.angle) * o.knock; t.vy += Math.sin(o.angle) * o.knock;
    t.stun = Math.max(t.stun, 0.18);
  }
  if (by) t.target = t.target ?? by;
  g.fx.debris(t.x, t.y, '230,230,230', 3);
  g.emit('hit', { target: t, by, dmg: amount, ranged: !!o.ranged });
  if (t.hp <= 0) {
    t.hp = 0;
    knockDown(g, t, by);
  }
}

export function knockDown(g: Game, t: Character, by: Character | null) {
  const secs = t.kind === 'ped' ? 28 : t.kind === 'police' ? 30 : t.kind === 'gang' ? 35 : t.kind === 'actor' ? 9999 : t.kind === 'crew' ? 9999 : 9999;
  t.down = secs; t.downTotal = secs;
  t.vx *= 0.3; t.vy *= 0.3;
  t.call = -1;
  t.target = null;
  g.sound('down', t.x, t.y, 0.7);
  g.emit('downed', { target: t, by });
}

export function updateCombat(g: Game, dt: number) {
  for (const c of g.chars) {
    if (c.cd > 0) c.cd -= dt;
    if (c.attackT > 0) c.attackT -= dt;
    if (c.flash > 0) c.flash -= dt;
    if (c.stun > 0) c.stun -= dt;
    if (c.recoil > 0) c.recoil = Math.max(0, c.recoil - dt * 8);
    if (c.reloadT > 0) { c.reloadT -= dt; if (c.reloadT <= 0) { c.reloadT = 0; finishReload(g, c); } }
    if (c.down > 0 && c.down < 9000) {
      c.down -= dt;
      if (c.down <= 0) { c.down = 0; c.hp = Math.max(1, Math.round(c.maxHp * 0.4)); c.state = 'recovered'; }
    }
  }
  for (const a of g.taserArcs) a.life -= dt;
  g.taserArcs = g.taserArcs.filter((a) => a.life > 0);
  updateShots(g, dt);
}

function updateShots(g: Game, dt: number) {
  const city = g.city, T = city.T;
  for (const s of g.shots) {
    const dist = Math.hypot(s.vx, s.vy) * dt;
    const steps = Math.max(1, Math.ceil(dist / 10));
    const sx = (s.vx * dt) / steps, sy = (s.vy * dt) / steps;
    for (let i = 0; i < steps && s.life > 0; i++) {
      s.x += sx; s.y += sy;
      const tx = Math.floor(s.x / T), ty = Math.floor(s.y / T);
      if (tx < 0 || ty < 0 || tx >= city.W || ty >= city.H || OPAQUE[city.tiles[ty * city.W + tx]]) {
        g.fx.sparks(s.x - sx, s.y - sy, 3); s.life = 0; break;
      }
      let hit = false;
      for (const c of g.near(s.x, s.y, 12)) {
        if (c === s.owner || c.isDown || c.vehicle || team(c) === s.team) continue;
        if ((c.x - s.x) ** 2 + (c.y - s.y) ** 2 > (c.r + 2) ** 2) continue;
        damage(g, c, s.dmg, s.owner, { knock: 40, angle: Math.atan2(s.vy, s.vx), ranged: true, stun: s.stun });
        hit = true; break;
      }
      if (!hit) {
        for (const v of g.nearVehicles(s.x, s.y, 30)) {
          if (s.owner.vehicle === v) continue;
          if (v.circles().some(([cx, cy, r]) => (cx - s.x) ** 2 + (cy - s.y) ** 2 < r * r)) {
            damageVehicle(g, v, s.dmg * 0.4, null);
            g.fx.sparks(s.x, s.y, 4);
            if (s.owner.kind === 'player' || s.owner.kind === 'crew') v.lastHitBy = null;
            hit = true; break;
          }
        }
      }
      if (hit) { s.life = 0; break; }
    }
    s.life -= dt;
  }
  g.shots = g.shots.filter((s) => s.life > 0);
}

export function drawShots(g: Game, ctx: CanvasRenderingContext2D) {
  ctx.lineWidth = 2; ctx.lineCap = 'round';
  for (const s of g.shots) {
    const l = Math.hypot(s.vx, s.vy) || 1;
    ctx.strokeStyle = `rgba(${s.color},0.95)`;
    ctx.beginPath(); ctx.moveTo(s.x, s.y); ctx.lineTo(s.x - (s.vx / l) * 14, s.y - (s.vy / l) * 14); ctx.stroke();
  }
  ctx.lineCap = 'butt';
  for (const a of g.taserArcs) {
    ctx.strokeStyle = 'rgba(170,220,255,0.9)'; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(a.x0, a.y0);
    for (let k = 1; k <= 5; k++) {
      const t = k / 5;
      ctx.lineTo(a.x0 + (a.x1 - a.x0) * t + (Math.random() - 0.5) * 8, a.y0 + (a.y1 - a.y0) * t + (Math.random() - 0.5) * 8);
    }
    ctx.stroke();
  }
}

/** Heal a character (bandages, medkits, clinics). */
export function heal(c: Character, amount: number) { c.hp = clamp(c.hp + amount, 0, c.maxHp); }
