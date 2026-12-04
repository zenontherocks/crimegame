// Movement integration for people and cars, and their collisions.
import type { Game } from './game';
import type { Character } from '../entities/character';
import { stepVehicle, collideVehicles, type Vehicle } from '../entities/vehicle';
import { collideCircle } from '../world/collision';

/** Integrate a character's velocity and resolve collisions with the world and parked/slow cars. */
export function moveChar(g: Game, c: Character, dt: number) {
  if (c.vehicle) { c.x = c.vehicle.x; c.y = c.vehicle.y; return; }
  if (c.isDown) { c.vx *= Math.max(0, 1 - 6 * dt); c.vy *= Math.max(0, 1 - 6 * dt); }
  c.x += c.vx * dt; c.y += c.vy * dt;
  const h = collideCircle(g.city, c.x, c.y, c.r);
  if (h.hit) {
    c.x = h.x; c.y = h.y;
    const vn = c.vx * h.nx + c.vy * h.ny;
    if (vn < 0) { c.vx -= vn * h.nx; c.vy -= vn * h.ny; }
  }
  // stand clear of car bodies
  for (const v of g.nearVehicles(c.x, c.y, 40)) {
    for (const [cx, cy, r] of v.circles()) {
      const dx = c.x - cx, dy = c.y - cy, rr = r + c.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr || d2 < 1e-6) continue;
      const d = Math.sqrt(d2), push = rr - d;
      c.x += (dx / d) * push; c.y += (dy / d) * push;
    }
  }
  if (c.speed > 4) c.anim += dt;
}

/** Soft separation so crowds do not stack. */
export function separate(g: Game) {
  for (const a of g.chars) {
    if (a.vehicle || a.despawn) continue;
    for (const b of g.near(a.x, a.y, 18)) {
      if (b.id <= a.id || b.vehicle || b.despawn) continue;
      const dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rr * rr) continue;
      const d = Math.sqrt(d2) || 0.01, push = (rr - d) / 2;
      const nx = dx / d, ny = dy / d;
      const wa = a.isDown ? 0.2 : 1, wb = b.isDown ? 0.2 : 1;
      a.x -= nx * push * wa; a.y -= ny * push * wa;
      b.x += nx * push * wb; b.y += ny * push * wb;
    }
  }
}

export function updateVehicles(g: Game, dt: number) {
  const subs = 2, h = dt / subs;
  const active = g.vehicles.filter((v) => !v.despawn && (!v.sleep || v.driver || v.speed > 1));
  for (let s = 0; s < subs; s++) {
    for (const v of active) {
      const mods = g.vehicleMods(v);
      const before = v.speed;
      const r = stepVehicle(g.city, v, h, mods);
      if (r.impact > 60) onImpact(g, v, r.impact, null);
      if (v.skid > 0.4 && v.speed > 120 && s === 0) {
        const c = Math.cos(v.angle), sn = Math.sin(v.angle);
        const bx = v.x - c * v.def.length * 0.35, by = v.y - sn * v.def.length * 0.35;
        g.fx.skid(bx - sn * 6, by + c * 6, bx - sn * 6 - v.vx * h, by + c * 6 - v.vy * h);
        g.fx.skid(bx + sn * 6, by - c * 6, bx + sn * 6 - v.vx * h, by - c * 6 - v.vy * h);
      }
      void before;
    }
    // car vs car
    for (let i = 0; i < active.length; i++) {
      const a = active[i];
      for (const b of g.nearVehicles(a.x, a.y, 60)) {
        if (b === a) continue;
        if (active.includes(b) && b.id < a.id) continue;
        const imp = collideVehicles(a, b);
        if (imp > 40) { onImpact(g, a, imp, b); onImpact(g, b, imp, a); }
      }
    }
  }
  for (const v of active) {
    v.impactT += dt;
    if (!v.driver && v.speed < 2 && !v.wrecked) { v.vx = 0; v.vy = 0; v.sleep = true; }
    if (v.hp < v.def.hp * 0.3 || v.wrecked) {
      v.smoke -= dt;
      if (v.smoke <= 0) { v.smoke = v.wrecked ? 0.06 : 0.14; g.fx.smoke(v.x + Math.cos(v.angle) * v.def.length * 0.35, v.y + Math.sin(v.angle) * v.def.length * 0.35, v.wrecked ? 0.9 : 0.5); }
    }
  }
  carVsPeople(g, active);
}

function onImpact(g: Game, v: Vehicle, impact: number, other: Vehicle | null) {
  if (v.impactT < 0.15) return;
  v.impactT = 0;
  const dmgMult = g.vehicleMods(v).damageMult;
  const dmg = Math.max(0, (impact - 60) * 0.12) * dmgMult;
  damageVehicle(g, v, dmg, other);
  if (impact > 90) {
    g.fx.sparks(v.x + Math.cos(v.angle) * v.def.length * 0.45, v.y + Math.sin(v.angle) * v.def.length * 0.45, Math.min(12, impact / 25));
    g.sound('crash', v.x, v.y, Math.min(1, impact / 300));
    if (v.driver === g.player || other?.driver === g.player) g.cam.shake(Math.min(9, impact / 45));
  }
  if (other) v.lastHitBy = other;
}

export function damageVehicle(g: Game, v: Vehicle, dmg: number, by: Vehicle | null) {
  if (v.wrecked || dmg <= 0) return;
  v.hp -= dmg;
  g.onVehicleDamaged(v, dmg, by);
  if (v.hp <= 0) {
    v.hp = 0; v.wrecked = true;
    g.fx.smoke(v.x, v.y, 1, 8);
    g.fx.sparks(v.x, v.y, 16);
    g.sound('wreck', v.x, v.y, 1);
    g.onVehicleWrecked(v);
  }
}

function carVsPeople(g: Game, active: Vehicle[]) {
  for (const v of active) {
    const sp = v.speed;
    if (sp < 25) continue;
    for (const c of g.near(v.x, v.y, v.def.length / 2 + 12)) {
      if (c.vehicle || c.despawn) continue;
      for (const [cx, cy, r] of v.circles()) {
        const dx = c.x - cx, dy = c.y - cy, rr = r + c.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr) continue;
        const d = Math.sqrt(d2) || 0.01;
        c.x = cx + (dx / d) * rr; c.y = cy + (dy / d) * rr;
        if (sp > 70 && !c.isDown && !c.invulnerable) {
          const dmg = sp * 0.11;
          c.vx = v.vx * 0.7 + (dx / d) * 80; c.vy = v.vy * 0.7 + (dy / d) * 80;
          g.hitByCar(c, v, dmg);
          v.vx *= 0.93; v.vy *= 0.93;
        } else {
          c.vx += (dx / d) * 40; c.vy += (dy / d) * 40;
        }
        break;
      }
    }
  }
}
