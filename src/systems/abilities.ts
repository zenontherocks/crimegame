// Crew abilities (GDD B.13; crew.json → roles[].ability). Party slots 1–3 fire on Z / X / C.
// Each ability has a cooldown in seconds; the crew member must be in tonight's party and standing.
import { DATA } from '../data';
import type { RoleDef } from '../data';
import type { Game } from '../game/game';
import type { CrewMember } from '../game/career';
import type { Character } from '../entities/character';
import { Vehicle } from '../entities/vehicle';
import { laneOut, nearestNode } from '../world/city';
import { roadSeek } from '../ai/drive';
import { cancelCall, clearWanted } from './heat';
import { enemies } from './combat';

export interface AbilitySlot {
  slot: number;
  member: CrewMember;
  ability: RoleDef['ability'];
  /** Seconds of cooldown left. */
  cd: number;
  /** Why it cannot fire now (null when ready). */
  reason: string | null;
}

const KEYS = ['ability1', 'ability2', 'ability3'] as const;
export const ABILITY_KEY_LABELS = ['Z', 'X', 'C'];

function crewChar(g: Game, m: CrewMember): Character | undefined {
  return g.party.find((c) => c.crewId === m.id && !c.despawn && c.state !== 'home');
}

/** Party slots with ability state, in Z / X / C order. */
export function abilitySlots(g: Game): AbilitySlot[] {
  const out: AbilitySlot[] = [];
  g.career.party.slice(0, 3).forEach((id, slot) => {
    const m = g.career.crew.find((x) => x.id === id);
    if (!m) return;
    const ab = DATA.role[m.role].ability;
    const cd = g.abilityCd[m.id] ?? 0;
    const ch = crewChar(g, m);
    let reason: string | null = null;
    if (m.status !== 'ready') reason = m.status === 'jailed' ? 'Jailed' : 'Injured';
    else if (!ch) reason = 'Not with you';
    else if (ch.isDown) reason = 'Down';
    else if (cd > 0) reason = `${Math.ceil(cd)} s`;
    out.push({ slot, member: m, ability: ab, cd, reason });
  });
  return out;
}

export function updateAbilities(g: Game, dt: number) {
  for (const k of Object.keys(g.abilityCd)) {
    g.abilityCd[k] -= dt;
    if (g.abilityCd[k] <= 0) delete g.abilityCd[k];
  }
  if (g.scanT > 0) g.scanT -= dt;
  updateGetawayCars(g, dt);
  if (g.run?.waiting || g.modalOpen()) return;
  KEYS.forEach((key, i) => { if (g.input.wasPressed(key)) useAbility(g, i); });
}

/** Fire the ability in party slot i (0..2). Returns true if it fired. */
export function useAbility(g: Game, i: number): boolean {
  const s = abilitySlots(g).find((x) => x.slot === i);
  if (!s) { g.toast(`No crew in slot ${i + 1}.`, 'info'); return false; }
  if (s.reason) { g.toast(`${s.ability.name}: ${s.reason}`, 'bad'); return false; }
  const ok = fire(g, s.member, s.ability);
  if (ok) {
    g.abilityCd[s.member.id] = s.ability.cooldown;
    crewChar(g, s.member)?.say(s.ability.name + '!', 1.6);
    g.sound('ability');
  }
  return ok;
}

function fire(g: Game, m: CrewMember, ab: RoleDef['ability']): boolean {
  const p = g.player;
  switch (ab.id) {
    case 'back_off': {
      const r = ab.radius ?? 90;
      let n = 0;
      for (const c of g.near(p.x, p.y, r)) {
        if (c === p || c.kind === 'crew' || c.isDown || c.vehicle || !enemies(g, p, c)) continue;
        const a = Math.atan2(c.y - p.y, c.x - p.x);
        c.vx += Math.cos(a) * 320; c.vy += Math.sin(a) * 320;
        c.stun = Math.max(c.stun, 1.4);
        n++;
      }
      g.fx.ring(p.x, p.y, '255,120,100', r);
      g.cam.shake(4);
      if (!n) g.toast('Back Off: nobody close enough.', 'info');
      return true;
    }
    case 'getaway': return callGetaway(g, ab.vehicle ?? 'brawler_gt');
    case 'blackout': {
      const W = g.wanted;
      W.blackout = ab.duration ?? 15; W.bx = p.x; W.by = p.y;
      g.fx.ring(p.x, p.y, '60,200,255', ab.radius ?? 300);
      g.toast('Blackout: the lights die around you.', 'good');
      return true;
    }
    case 'scan': {
      const r = ab.radius ?? 700, t = ab.duration ?? 10;
      g.scanT = t; g.scanR = r; g.scanX = p.x; g.scanY = p.y;
      for (const c of g.chars) {
        if (Math.hypot(c.x - p.x, c.y - p.y) > r) continue;
        if (c.kind === 'police' || c.call >= 0 || c.enc) c.pinged = t;
      }
      for (const e of g.encounters) if (Math.hypot(e.x - p.x, e.y - p.y) <= r) e.pinged = t;
      g.fx.ring(p.x, p.y, '140,230,110', 120);
      return true;
    }
    case 'smooth_talk': {
      const r = ab.radius ?? 220;
      let n = 0;
      for (const c of g.near(p.x, p.y, r)) if (c.call >= 0) { cancelCall(g, c); c.say('…never mind.', 1.6); n++; }
      const cleared = g.wanted.level > 0 && g.wanted.level <= (ab.clearWantedMax ?? 1);
      if (cleared) clearWanted(g, 'Smooth Talk: just a misunderstanding.');
      else if (n) g.toast(`Smooth Talk: ${n} call${n > 1 ? 's' : ''} cancelled.`, 'good');
      else g.toast('Smooth Talk: nobody to talk round.', 'info');
      return true;
    }
    case 'quick_hands': {
      if (g.quickHands) { g.toast('Quick Hands is already primed.', 'info'); return false; }
      g.quickHands = true;
      g.toast('Quick Hands: your next lock, safe or hotwire is instant.', 'good');
      return true;
    }
  }
  void m;
  return false;
}

// ------------------------------------------------------------------ the Wheelman's Getaway car

function callGetaway(g: Game, model: string): boolean {
  const p = g.player;
  if (p.vehicle) { g.toast('You are already in a car.', 'info'); return false; }
  const c = g.city;
  // a lane 350–700 units away by road, preferably off-screen, so the car pulls up rather than appearing
  let best: { x: number; y: number; angle: number } | null = null, bestScore = Infinity;
  for (const n of c.nodes) {
    const d = Math.hypot(n.x - p.x, n.y - p.y);
    if (d < 300 || d > 800) continue;
    for (let dir = 0; dir < 4; dir++) {
      if (n.arms[dir] < 0) continue;
      const L = laneOut(c, n, dir);
      const x = (L.ax + L.bx) / 2, y = (L.ay + L.by) / 2;
      if (g.nearVehicles(x, y, 40).length) continue;
      const score = Math.abs(d - 450) + (g.cam.visible(x, y, 40) ? 400 : 0);
      if (score < bestScore) { bestScore = score; best = { x, y, angle: [-Math.PI / 2, 0, Math.PI / 2, Math.PI][dir] }; }
    }
  }
  if (!best) {
    const n = nearestNode(c, p.x, p.y);
    best = { x: n.x, y: n.y, angle: 0 };
  }
  const def = DATA.vehicle[model];
  const v = new Vehicle(def, best.x, best.y, best.angle, def.colors[0], 'player');
  v.locked = false; v.sleep = false; v.brain = 'getaway'; v.state = 'getaway'; v.t2 = 0; v.t = 45;
  g.addVehicle(v);
  g.toast(`Getaway: a ${def.name} is on its way — get in to drop 1★.`, 'good');
  return true;
}

function updateGetawayCars(g: Game, dt: number) {
  const p = g.player;
  for (const v of g.vehicles) {
    if (v.brain !== 'getaway' || v.despawn) continue;
    if (v.driver || v.wrecked) { v.brain = ''; continue; }
    v.t -= dt;
    if (v.t <= 0 && !g.cam.visible(v.x, v.y, 60)) { v.despawn = true; continue; }
    const there = roadSeek(g, v, p.x, p.y, dt, 300, 70);
    if (there) { v.brain = 'parked_getaway'; v.input.handbrake = true; v.honk = 0.4; g.sound('horn', v.x, v.y, 0.5); }
  }
}

/** Is any getaway car still on its way (for the HUD marker)? */
export function getawayCar(g: Game): Vehicle | null {
  return g.vehicles.find((v) => !v.despawn && !v.driver && v.state === 'getaway' && v.t2 === 0 && (v.brain === 'getaway' || v.brain === 'parked_getaway')) ?? null;
}
