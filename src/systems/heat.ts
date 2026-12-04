// Witnesses, wanted levels, escaping, arrests and district heat (GDD B.8).
import { DATA } from '../data';
import type { Game } from '../game/game';
import type { Character } from '../entities/character';
import { angleDiff, clamp, lerp } from '../core/math';
import { partyMembers } from '../game/career';
import { endNightBy } from './night';

const H = DATA.heat;

export function districtTier(heat: number) {
  let t = H.districtTiers[0];
  for (const d of H.districtTiers) if (heat >= d.min) t = d;
  return t;
}
export function tierIndexForHeat(heat: number): number {
  let i = 0;
  H.districtTiers.forEach((d, k) => { if (heat >= d.min) i = k; });
  return i;
}
export function heatOf(g: Game, x: number, y: number): number {
  return g.career.districts[g.districtDef(x, y).id].heat;
}

/** Heat multiplier from traits of crew in the party (Hothead +15 %, Cool Head −15 %). */
export function partyHeatMult(g: Game): number {
  let m = 1;
  for (const mem of partyMembers(g.career)) {
    if (!g.party.some((c) => c.crewId === mem.id && !c.despawn)) continue;
    for (const t of mem.traits) m *= DATA.trait[t]?.mods.partyHeatMult ?? 1;
  }
  return m;
}

export function addDistrictHeat(g: Game, districtId: string, amount: number) {
  const d = g.career.districts[districtId];
  if (!d) return;
  const before = districtTier(d.heat);
  d.heat = clamp(d.heat + amount, 0, 100);
  if (amount > 0) g.log.heatAdded[districtId] = (g.log.heatAdded[districtId] ?? 0) + amount;
  const after = districtTier(d.heat);
  if (after.min > before.min) g.toast(`${DATA.district[districtId].name} is now ${after.name.toUpperCase()}`, 'heat');
}

/** Effective sight range of an observer looking at a target (lighting, darkness, Stealth, Blackout). */
export function sightRange(g: Game, target: Character): number {
  const w = H.witness;
  let r = w.sightRange;
  if (g.lit(target.x, target.y)) r *= w.litMult;
  else r *= lerp(1, w.darkMult, clamp((g.lighting.darkness - 0.4) / 0.26, 0, 1));
  if (target.kind === 'player') r *= 1 - w.stealthPerPoint * g.career.player.attrs.stealth;
  if (g.wanted.blackout > 0 && Math.hypot(target.x - g.wanted.bx, target.y - g.wanted.by) < 300) r *= 0.5;
  return r;
}

/** Can observer o see point/target t? Police use a 120° cone plus close awareness; others see all around. */
export function canSee(g: Game, o: Character, tx: number, ty: number, range: number, cone = o.kind === 'police'): boolean {
  if (o.isDown || o.despawn || o.stun > 0.5) return false;
  const dx = tx - o.x, dy = ty - o.y;
  const d2 = dx * dx + dy * dy;
  if (d2 > range * range) return false;
  if (cone && d2 > 60 * 60) {
    const a = Math.atan2(dy, dx);
    if (Math.abs(angleDiff(o.facing, a)) > Math.PI / 3) return false;
  }
  return g.los(o.x, o.y, tx, ty);
}

/** Is the player currently seen by any police unit? */
export function policeSeePlayer(g: Game): boolean {
  const p = g.player;
  if (g.wanted.hidden) return false;
  if (g.wanted.blackout > 0 && Math.hypot(p.x - g.wanted.bx, p.y - g.wanted.by) < 300) return false;
  const range = sightRange(g, p);
  for (const c of g.near(p.x, p.y, range * 1.25)) {
    if (c.kind !== 'police') continue;
    if (c.vehicle) { if (canSee(g, c, p.x, p.y, range * 1.25, false)) return true; continue; }
    if (canSee(g, c, p.x, p.y, range)) return true;
  }
  // cruisers whose driver is inside (characters in vehicles are not in the grid)
  for (const v of g.nearVehicles(p.x, p.y, range * 1.25)) {
    if (v.owner !== 'police' || !v.driver || v.driver.kind !== 'police' || v.wrecked) continue;
    if (g.los(v.x, v.y, p.x, p.y)) return true;
  }
  if (g.heli && g.heli.active && Math.hypot(g.heli.sx - p.x, g.heli.sy - p.y) < 130) return true;
  return false;
}

export function setWanted(g: Game, level: number, reason = '') {
  const lv = clamp(Math.round(level), 0, 5);
  if (lv <= g.wanted.level) {
    if (lv > 0) { g.wanted.escape = 0; }
    return;
  }
  const was = g.wanted.level;
  g.wanted.level = lv; g.wanted.escape = 0; g.wanted.reason = reason; g.wanted.sinceRaise = 0;
  g.wanted.lastX = g.player.x; g.wanted.lastY = g.player.y;
  if (was === 0) g.sound('siren_start');
  g.toast(`${'★'.repeat(lv)} ${H.wanted[lv - 1].name}${reason ? ' — ' + reason : ''}`, 'heat');
}

export function clearWanted(g: Game, by: string) {
  if (g.wanted.level <= 0) return;
  g.wanted.level = 0; g.wanted.escape = 0; g.wanted.cuff = 0; g.wanted.carStop = 0;
  g.toast(by, 'good');
  g.sound('escape');
  if (g.player.vehicle?.stolenBy === 'player') { /* the car stays hot until resprayed */ }
}

export function reduceWanted(g: Game, by: number, why: string) {
  if (g.wanted.level <= 0) return;
  const lv = Math.max(0, g.wanted.level - by);
  if (lv === 0) { clearWanted(g, why); return; }
  g.wanted.level = lv; g.wanted.escape = 0;
  g.toast(`${why} — ${'★'.repeat(lv)}`, 'good');
}

export interface CrimeOpts {
  victim?: Character | null; report?: boolean; noise?: number; heat?: number; stars?: number;
  car?: import('../entities/vehicle').Vehicle | null;
  /** The police already know (the victim is an officer). */
  known?: boolean;
}

/** Repeated blows in one fight count as one crime (per type, 3 s). */
const THROTTLED = new Set(['assault', 'assault_police', 'vehicular_assault']);
const lastOfByGame = new WeakMap<Game, Map<string, number>>();

/**
 * Commit a crime at (x, y). Officers who see it raise wanted at once; civilians who see it flee and phone it in.
 * Returns true if anyone saw it.
 */
export function crime(g: Game, type: string, x: number, y: number, o: CrimeOpts = {}): boolean {
  const def = H.crimes[type];
  if (!def) return false;
  if (THROTTLED.has(type)) {
    let lastOf = lastOfByGame.get(g);
    if (!lastOf) { lastOf = new Map(); lastOfByGame.set(g, lastOf); }
    if (g.realTime - (lastOf.get(type) ?? -10) < 3) return false;
    lastOf.set(type, g.realTime);
  }
  const dIdx = g.district(x, y);
  const dDef = g.city.districts[dIdx];
  const dState = g.career.districts[dDef.id];
  const tier = districtTier(dState.heat);
  const stars = (o.stars ?? def.wanted) + tier.bonusStars;
  let heat = (o.heat ?? def.heat) * partyHeatMult(g);
  g.log.crimeDistricts.add(dDef.id);
  const p = g.player;
  const range = sightRange(g, p) * 1.1;
  const noise = o.noise ?? 0;
  let copSaw = !!o.known;
  const witnesses: Character[] = [];
  for (const c of g.near(x, y, Math.max(range, noise))) {
    if (c === p || c.kind === 'crew' || c.isDown || c.despawn || c === o.victim) continue;
    if (c.kind === 'police') {
      if (canSee(g, c, x, y, range) || canSee(g, c, p.x, p.y, range)) { copSaw = true; c.alert = 2; c.sawPlayer = g.realTime; }
      else if (noise > 0 && Math.hypot(c.x - x, c.y - y) < noise) { c.alert = 1.5; c.state = 'investigate'; c.gx = x; c.gy = y; c.t = 8; }
      continue;
    }
    if (c.kind === 'gang' || c.hostile || c.keeper === false && c.kind === 'actor' && c.archetype !== 'civilian' && c.archetype !== 'wealthy' && c.archetype !== 'tourist' && c.archetype !== 'drunk') continue;
    if (canSee(g, c, x, y, range, false)) witnesses.push(c);
  }
  // police cruisers passing by
  for (const v of g.nearVehicles(x, y, range)) {
    if (v.owner === 'police' && v.driver?.kind === 'police' && !v.wrecked && g.los(v.x, v.y, x, y)) copSaw = true;
  }
  const seen = copSaw || witnesses.length > 0 || !!o.report;
  if (!seen) heat *= H.unwitnessedHeatMult;
  addDistrictHeat(g, dDef.id, heat);
  if (copSaw) setWanted(g, stars, def.label);
  for (const w of witnesses) startWitness(g, w, stars, x, y, def.label);
  if (o.report && o.victim && !copSaw && !o.victim.isDown) startWitness(g, o.victim, stars, x, y, def.label, true);
  if (o.car && seen) o.car.hot = true;
  g.emit('crime', { type, x, y, seen, district: dIdx, stars });
  return seen;
}

/** A civilian saw a crime: flee briefly, then phone it in. */
export function startWitness(g: Game, w: Character, stars: number, x: number, y: number, label: string, immediate = false) {
  if (w.call >= 0 || w.isDown) return;
  const ws = H.witness;
  const tier = districtTier(heatOf(g, w.x, w.y));
  let call = (ws.callSeconds[0] + Math.random() * (ws.callSeconds[1] - ws.callSeconds[0])) / tier.callSpeedMult;
  const outfit = DATA.item[g.career.player.outfit];
  if (outfit?.witnessCallMult) call *= outfit.witnessCallMult;
  w.alert = 2;
  w.fleeT = immediate ? 0.6 : ws.fleeSeconds;
  w.fleeX = x; w.fleeY = y;
  w.call = call; w.callTotal = call;
  w.t2 = stars;
  w.state = 'witness';
  w.name = label;
}

export function cancelCall(g: Game, w: Character) {
  if (w.call < 0) return;
  w.call = -1; w.callTotal = 0;
  w.state = 'flee'; w.fleeT = 4; w.fleeX = g.player.x; w.fleeY = g.player.y;
}

export function updateHeat(g: Game, dt: number) {
  const W = g.wanted, p = g.player;
  if (W.blackout > 0) W.blackout -= dt;
  // witnesses on the phone
  for (const c of g.chars) {
    if (c.call < 0) continue;
    if (c.isDown || c.despawn) { c.call = -1; continue; }
    if (c.fleeT > 0) continue; // still fleeing before dialling
    c.call -= dt;
    if (c.call <= 0) {
      c.call = -1;
      c.state = 'flee'; c.fleeT = 6;
      setWanted(g, c.t2, `${c.name || 'Crime'} reported`);
      W.lastX = p.x; W.lastY = p.y;
      // the car the player is in is now known to be stolen
      if (p.vehicle && p.vehicle.stolenBy === 'player') p.vehicle.hot = true;
    }
  }
  W.sinceRaise += dt;
  const seen = policeSeePlayer(g);
  W.seen = seen;
  // hot stolen car spotted
  if (W.level === 0 && seen && p.vehicle?.hot) setWanted(g, 1, 'Stolen car spotted');
  if (W.level > 0) {
    if (seen) { W.escape = 0; W.seenT = 0; W.lastX = p.x; W.lastY = p.y; }
    else {
      W.seenT += dt;
      let mult = W.hidden ? H.escape.hidingMult : 1;
      if (g.minutes >= 480) mult /= H.escape.overtimeMult;
      for (const m of partyMembers(g.career)) {
        if (!g.party.some((c) => c.crewId === m.id && !c.despawn && !c.isDown)) continue;
        for (const t of m.traits) mult *= DATA.trait[t]?.mods.escapeMult ?? 1;
      }
      W.escape += dt * mult;
      const need = H.wanted[W.level - 1].escapeSeconds;
      if (W.escape >= need) clearWanted(g, 'You lost them.');
    }
    updateArrest(g, dt);
  } else { W.cuff = 0; W.carStop = 0; }
}

function updateArrest(g: Game, dt: number) {
  const W = g.wanted, p = g.player, A = H.arrest;
  if (p.vehicle) {
    W.cuff = 0;
    const v = p.vehicle;
    const copNear = g.near(p.x, p.y, 48).some((c) => c.kind === 'police' && !c.isDown && !c.vehicle);
    if (v.speed < A.carStopSpeed && copNear) {
      W.carStop += dt;
      if (W.carStop >= A.carStopSeconds) endNightBy(g, 'pinched');
    } else W.carStop = Math.max(0, W.carStop - dt * 2);
    return;
  }
  W.carStop = 0;
  const cop = g.near(p.x, p.y, A.cuffRange + p.r + 7).find((c) => c.kind === 'police' && !c.isDown && c.stun <= 0 && !c.vehicle);
  const fighting = p.attackT > 0;
  const fleeing = p.speed > DATA.progression.player.walk * 1.2;
  if (cop && !fighting && !fleeing) {
    W.cuff += dt;
    if (W.cuff >= A.cuffSeconds) endNightBy(g, 'pinched');
  } else W.cuff = Math.max(0, W.cuff - dt * 1.5);
}

/** Escape meter progress 0..1 for the HUD. */
export function escapeProgress(g: Game): number {
  if (g.wanted.level <= 0) return 0;
  return clamp(g.wanted.escape / H.wanted[g.wanted.level - 1].escapeSeconds, 0, 1);
}
