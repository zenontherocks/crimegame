// Opportunity cards (GDD B.7): finds the nearest interactable in front of the player — encounters, fixed
// encounters on doors, systemic targets, cars, shops and safehouses — and maps E/1, 2, 3, 4 and F to actions.
import { DATA } from '../data';
import type { Approach, EncounterDef, SystemicAction } from '../data';
import type { Game } from '../game/game';
import type { Character } from '../entities/character';
import type { Vehicle } from '../entities/vehicle';
import type { Building } from '../world/city';
import { TILE } from '../world/tiles';
import { angleDiff } from '../core/math';
import { has, tierIndex } from '../game/career';
import { enterVehicle } from '../game/player';
import { canSee, districtTier, sightRange } from './heat';
import { approachCost, approachLevel, checkChance, checkSkill, minigameSetup, partyRole, payoutRange } from './rules';
import { approachBlocked, ruleCtxFor, startApproach, type Target, type TargetKind } from './runner';
import { fixedAt, focusOf, openFixed, type ActiveEncounter } from './encounters';
import {
  buySafehouse, chopCar, chopQuote, clinicPrice, respray, safehouseOwned, safehousePrice, spend,
} from './economy';
import { spawnSpecific } from './encounters';

export interface CardOption { key: string; label: string; detail: string; blocked: string | null; alarm: boolean; act: () => void }
export interface Card {
  id: string;
  title: string; icon: string; danger: number; desc: string;
  payout: string; heat: string;
  witnesses: { total: number; cops: number } | null;
  options: CardOption[];
  x: number; y: number;
}

const KEYS = ['E', '2', '3', '4'];
const SYSTEMIC = DATA.encounters.systemic;
let scanT = 0;
let cached: { card: Card | null } = { card: null };
let witnessT = 0;
let witnessCache = { total: 0, cops: 0 };

function systemic(on: SystemicAction['on']): SystemicAction[] { return SYSTEMIC.filter((s) => s.on === on); }

// ------------------------------------------------------------------ descriptions

function resolutionText(g: Game, t: Target, a: Approach & { levelByWealth?: boolean; levelFromVehicle?: boolean }): string {
  const ctx = ruleCtxFor(g, t);
  const shown = (t.enc?.def.detect && !t.enc.detected && a.displayAs) ? { ...a, ...a.displayAs } : a;
  switch (shown.type) {
    case 'minigame': {
      const s = minigameSetup(ctx, shown.minigame!, approachLevel(ctx, shown), g.quickHands);
      return `${DATA.minigame[s.id].name} L${s.level}${s.notes.length ? ' · ' + s.notes.join(' · ') : ''}`;
    }
    case 'check': {
      const ck = shown.check!;
      const p = checkChance(checkSkill(ctx, ck.attr, ck.weaponBonus), ck.dc);
      return `${DATA.progression.attributes.find((x) => x.id === ck.attr)!.name} DC${ck.dc} · ${Math.round(p * 100)} %`;
    }
    case 'combat': {
      const n = t.enc ? t.enc.actors.filter((c) => !c.isDown && !c.despawn && (c.archetype !== 'contact' && c.archetype !== 'civilian')).length : 0;
      return shown.duel ? 'Fist duel' : `Fight${n ? ` (${n})` : ''}`;
    }
    case 'channel': return `Hold ${shown.duration} s`;
    case 'chase': return `Chase · ${shown.duration} s`;
    case 'delivery': return shown.destination === 'chop_shop' ? 'Delivery · until dawn' : 'Delivery';
    case 'race': return 'Street race';
    case 'escape': return shown.setWanted ? `Escape ★${shown.setWanted}${shown.duration ? ` in ${shown.duration} s` : ''}` : 'Escape';
    case 'evade': return `Get ${shown.distance} units clear`;
    case 'stages': return (shown.stages ?? []).map((s) => s.type === 'minigame' ? `${DATA.minigame[s.minigame!].name} L${s.level}` : s.type === 'escape' ? `escape ★${s.setWanted ?? ''}` : s.type).join(' → ');
    case 'breach': return 'Breaching charge';
    default: return 'Instant';
  }
}

function heatText(g: Game, t: Target, a: Approach): string {
  const o = a.success;
  const parts: string[] = [];
  if (o.heat) parts.push(`${o.heat > 0 ? '+' : ''}${o.heat} heat`);
  const tier = districtTier(g.career.districts[g.city.districts[t.district].id].heat);
  if (o.wanted) parts.push(`★${o.wanted}`);
  else if (o.crime) parts.push(`★${DATA.heat.crimes[o.crime].wanted + tier.bonusStars} if seen`);
  if (o.turf) parts.push(`turf ${o.turf}`);
  return parts.join(' · ');
}

function payoutText(g: Game, t: Target, a: Approach, category: string): string {
  const o = a.success;
  if (o.cash) {
    const [lo, hi] = payoutRange(ruleCtxFor(g, t), o.cash, category);
    return `$${lo}–${hi}`;
  }
  if (o.recruit) return `${DATA.role[o.recruit].name} recruit`;
  if (o.vehicle) return 'car';
  if (o.racket) return 'racket';
  if (o.capture) return 'district';
  return '';
}

function optionFor(g: Game, t: Target, a: Approach & Partial<SystemicAction>, key: string, category: string): CardOption {
  const ctx = ruleCtxFor(g, t);
  const cost = approachCost(ctx, a);
  const hacker = !!partyRole(ctx, 'hacker');
  const alarm = hacker && !!(a.fail?.crime === 'alarm' || a.success.crime === 'alarm');
  let detail = resolutionText(g, t, a);
  if (cost) detail += ` · $${cost}`;
  const pay = payoutText(g, t, a, category);
  if (pay) detail += ` · ${pay}`;
  return { key, label: a.label, detail, blocked: approachBlocked(g, t, a), alarm, act: () => startApproach(g, t, a) };
}

function witnesses(g: Game): { total: number; cops: number } {
  if (g.realTime - witnessT < 0.25) return witnessCache;
  witnessT = g.realTime;
  const p = g.player;
  const r = sightRange(g, p);
  let total = 0, cops = 0;
  for (const c of g.near(p.x, p.y, r)) {
    if (c === p || c.kind === 'crew' || c.isDown || c.hostile || c.kind === 'gang') continue;
    if (!canSee(g, c, p.x, p.y, r, c.kind === 'police')) continue;
    total++;
    if (c.kind === 'police') cops++;
  }
  witnessCache = { total, cops };
  return witnessCache;
}

// ------------------------------------------------------------------ cards

function encounterCard(g: Game, e: ActiveEncounter): Card {
  const def = e.def;
  const f = focusOf(e);
  const t: Target = { kind: 'encounter', enc: e, person: e.actors.find((c) => c.focus) ?? null, vehicle: e.vehicles.find((v) => v.focus) ?? null, x: f.x, y: f.y, district: e.district, building: e.building };
  const disguised = !!def.detect && !e.detected && !!def.disguise;
  let approaches = def.approaches.filter((a) => (disguised ? !a.detectedOnly : !a.hiddenWhenDetected));
  approaches = approaches.slice(0, 4);
  const options = approaches.map((a, i) => optionFor(g, t, a, KEYS[i], def.category));
  let desc = disguised ? def.disguise!.description : def.description;
  if (def.special === 'chop_order' && e.data.model) desc += ` Wanted: a ${DATA.vehicle[e.data.model].name}.`;
  const lead = approaches[0];
  return {
    id: `enc${e.uid}`, title: disguised ? def.disguise!.name : def.name, icon: def.icon, danger: disguised ? def.disguise!.danger : def.danger, desc,
    payout: def.payoutText ?? (lead ? payoutText(g, t, lead, def.category) : ''), heat: lead ? heatText(g, t, lead) : '',
    witnesses: witnesses(g), options, x: f.x, y: f.y,
  };
}

function fixedCard(g: Game, b: Building, defs: EncounterDef[]): Card {
  const options: CardOption[] = [];
  let k = 0;
  for (const def of defs) {
    const e = openFixedLazy(g, def, b);
    for (const a of def.approaches) {
      if (k >= 4) break;
      const t: Target = { kind: 'encounter', enc: e, person: null, vehicle: null, x: b.door.x, y: b.door.y, district: b.district, building: b };
      const opt = optionFor(g, t, a, KEYS[k++], def.category);
      opt.act = () => { const live = openFixed(g, def, b); startApproach(g, { ...t, enc: live }, a); };
      options.push(opt);
    }
  }
  const def = defs[0];
  const t0: Target = { kind: 'encounter', enc: openFixedLazy(g, def, b), person: null, vehicle: null, x: b.door.x, y: b.door.y, district: b.district, building: b };
  return {
    id: `fix${b.id}`, title: defs.map((d) => d.name).join(' / '), icon: def.icon, danger: Math.max(...defs.map((d) => d.danger)),
    desc: `${b.name}. ${def.description}`, payout: def.payoutText ?? payoutText(g, t0, def.approaches[0], def.category), heat: heatText(g, t0, def.approaches[0]),
    witnesses: witnesses(g), options, x: b.door.x, y: b.door.y,
  };
}

/** A throwaway encounter shell for displaying a fixed encounter before it starts. */
function openFixedLazy(g: Game, def: EncounterDef, b: Building): ActiveEncounter {
  const live = g.encounters.find((e) => e.fixed && e.building === b && e.def === def && e.status !== 'over');
  if (live) return live;
  const owner = b.faction ?? (g.city.districts[b.district].faction && !g.career.factions[g.city.districts[b.district].faction!]?.defeated ? g.city.districts[b.district].faction : null);
  return { uid: -1, def, x: b.door.x, y: b.door.y, district: b.district, owner, other: null, building: b, actors: [], vehicles: [], props: [], age: 0, status: 'idle', detected: null, noticed: true, pinged: 0, fixed: true, data: {} };
}

function systemicCard(g: Game, kind: TargetKind, actions: SystemicAction[], t: Target, title: string, desc: string, icon: string, danger: number): Card {
  const options = actions.map((a, i) => optionFor(g, t, a, a.key === 'F' ? 'F' : KEYS[i], 'systemic'));
  const lead = actions[0];
  return { id: `${kind}${t.person?.id ?? t.vehicle?.id ?? Math.round(t.x) + ':' + Math.round(t.y)}`, title, icon, danger, desc, payout: payoutText(g, t, lead, 'systemic'), heat: heatText(g, t, lead), witnesses: witnesses(g), options, x: t.x, y: t.y };
}

function simpleCard(id: string, title: string, desc: string, icon: string, x: number, y: number, options: CardOption[]): Card {
  return { id, title, icon, danger: 0, desc, payout: '', heat: '', witnesses: null, options, x, y };
}

function opt(key: string, label: string, detail: string, act: () => void, blocked: string | null = null): CardOption {
  return { key, label, detail, blocked, alarm: false, act };
}

function doorCard(g: Game, b: Building): Card | null {
  const p = g.player;
  const inCar = !!p.vehicle;
  if (b.kind === 'safehouse') {
    if (inCar) return null;
    if (safehouseOwned(g, b)) return simpleCard(`sh${b.id}`, 'Safehouse', `Your place in ${g.city.districts[b.district].name}. Bank cash, rest, swap crew, save.`, 'home', b.door.x, b.door.y,
      [opt('E', 'Go inside', 'Entering unseen clears your wanted level', () => g.openSafehouse(b))]);
    const price = safehousePrice(g, b);
    if (price) return simpleCard(`sh${b.id}`, 'Safehouse for sale', `A quiet place in ${g.city.districts[b.district].name}.`, 'home', b.door.x, b.door.y,
      [opt('E', `Buy it ($${price.cost.toLocaleString()})`, `Needs ${DATA.progression.tiers[price.tier].name}`, () => buySafehouse(g, b),
        tierIndex(g.career.player.rep) < price.tier ? `Needs ${DATA.progression.tiers[price.tier].name}` : g.log.carried + g.career.player.banked < price.cost ? `Needs $${price.cost}` : null)]);
    return simpleCard(`sh${b.id}`, 'Rival safehouse', 'Take this district to use it.', 'home', b.door.x, b.door.y, []);
  }
  if (!b.shop) return null;
  const shop = DATA.shop[b.shop];
  switch (b.shop) {
    case 'chop_shop': {
      if (!inCar) return simpleCard(`shop${b.id}`, b.name, 'They buy cars: value × condition. Drive one in.', 'key', b.door.x, b.door.y, []);
      const q = chopQuote(g, p.vehicle!);
      return simpleCard(`shop${b.id}`, b.name, q.order ? 'Your chop order: double payout.' : 'Sell the car for parts.', 'key', b.door.x, b.door.y,
        [opt('E', `Sell the ${p.vehicle!.def.name}`, q.reason ? '' : `$${q.amount.toLocaleString()}`, () => chopCar(g, p.vehicle!), q.reason)]);
    }
    case 'paint_shop': {
      if (!inCar) return simpleCard(`shop${b.id}`, b.name, 'Respray: clears the hot flag, and your wanted level if no cop can see you.', 'key', b.door.x, b.door.y, []);
      const price = DATA.progression.economy.respray;
      return simpleCard(`shop${b.id}`, b.name, 'New colour, new plates.', 'key', b.door.x, b.door.y,
        [opt('E', 'Respray', `$${price}`, () => respray(g, p.vehicle!), g.log.carried + g.career.player.banked < price ? `Needs $${price}` : null)]);
    }
    case 'bar': {
      if (inCar) return null;
      const price = DATA.progression.economy.askAround;
      return simpleCard(`shop${b.id}`, b.name, 'Ask around and someone looking for work turns up nearby.', 'eye', b.door.x, b.door.y,
        [opt('E', 'Ask around for talent', `$${price}`, () => { if (spend(g, price, 'Ask around')) { if (!spawnSpecific(g, 'recruit')) g.toast('Nobody’s looking tonight.', 'info'); else g.toast('Word is someone’s looking for work nearby — check the map.', 'good'); } },
          g.log.carried + g.career.player.banked < price ? `Needs $${price}` : null)]);
    }
    default: {
      if (inCar) return null;
      const extra = b.shop === 'clinic' ? ` Full treatment $${clinicPrice(g)}.` : '';
      return simpleCard(`shop${b.id}`, b.name, `${shop.label}.${extra}`, 'eye', b.door.x, b.door.y, [opt('E', 'Browse', '', () => g.openShop(b))]);
    }
  }
}

// ------------------------------------------------------------------ selection

function facingScore(g: Game, x: number, y: number): number {
  const p = g.player;
  const d = Math.hypot(x - p.x, y - p.y);
  const fa = p.vehicle ? p.vehicle.angle : p.facing;
  const da = d > 4 ? Math.abs(angleDiff(fa, Math.atan2(y - p.y, x - p.x))) : 0;
  return d + da * 14;
}

function carDistance(v: Vehicle, x: number, y: number): number {
  let best = Infinity;
  for (const [cx, cy, r] of v.circles()) best = Math.min(best, Math.hypot(cx - x, cy - y) - r);
  return best;
}

function buildCard(g: Game): Card | null {
  const p = g.player;
  if (p.isDown) return null;
  if (g.wanted.hidden) return simpleCard('hidden', 'Hiding', 'Escape fills 2.5× faster while hidden.', 'eye', p.x, p.y, [opt('E', 'Climb out', '', () => { g.wanted.hidden = false; p.hidden = false; })]);
  const inCar = !!p.vehicle;
  let best: { score: number; make: () => Card | null } | null = null;
  const consider = (score: number, make: () => Card | null) => { if (!best || score < best.score) best = { score, make }; };
  // encounters
  for (const e of g.encounters) {
    if (e.status !== 'idle' || e.fixed) continue;
    const f = focusOf(e);
    const vehicleEnc = e.def.requires?.some((r) => r.type === 'inVehicle');
    const r = inCar ? (vehicleEnc ? 130 : 0) : 64;
    const d = Math.hypot(f.x - p.x, f.y - p.y);
    const near = d < r || (!inCar && e.actors.some((c) => !c.despawn && c.enc === e && Math.hypot(c.x - p.x, c.y - p.y) < 34));
    if (near) consider(facingScore(g, f.x, f.y) - 20, () => encounterCard(g, e));
  }
  // doors: fixed encounters, shops, safehouses
  for (const b of g.city.buildings) {
    const d = Math.hypot(b.door.x - p.x, b.door.y - p.y);
    if (d > (inCar ? 95 : 56)) continue;
    if (!inCar) {
      const defs = fixedAt(g, b);
      if (defs.length) { consider(facingScore(g, b.door.x, b.door.y) - 10, () => fixedCard(g, b, defs)); continue; }
    }
    consider(facingScore(g, b.door.x, b.door.y), () => doorCard(g, b));
  }
  if (!inCar) {
    for (const c of g.near(p.x, p.y, 60)) {
      if (c === p || c.vehicle || c.despawn || c.enc || c.kind === 'crew') continue;
      const d = Math.hypot(c.x - p.x, c.y - p.y);
      const t: Target = { kind: 'civilian', enc: null, person: c, vehicle: null, x: c.x, y: c.y, district: g.district(c.x, c.y), building: null };
      if (c.isDown && !c.looted && d < 34) {
        consider(facingScore(g, c.x, c.y), () => systemicCard(g, 'downed', systemic('downed'), { ...t, kind: 'downed' }, 'Out cold', 'Their pockets are right there.', 'cash', 1));
      } else if (c.call >= 0 && d < 60) {
        consider(facingScore(g, c.x, c.y) - 15, () => systemicCard(g, 'witness', systemic('witness'), { ...t, kind: 'witness' }, 'Witness on the phone', `Calling it in — ${Math.max(0, Math.ceil(c.call))} s.`, 'badge', 1));
      } else if (c.kind === 'ped' && !c.keeper && !c.looted && c.brain === 'ped' && c.fleeT <= 0 && !c.isDown && d < 30) {
        const rich = c.archetype === 'wealthy';
        consider(facingScore(g, c.x, c.y) + 6, () => systemicCard(g, 'civilian', systemic('civilian'), t, rich ? 'Well-dressed pedestrian' : 'Pedestrian', rich ? 'Expensive coat, heavy pockets.' : 'Minding their own business.', 'cash', 1));
      }
    }
    for (const v of g.nearVehicles(p.x, p.y, 70)) {
      if (v.despawn || v.wrecked) continue;
      const d = carDistance(v, p.x, p.y);
      if (d > 26) continue;
      const t: Target = { kind: 'parked_car', enc: null, person: null, vehicle: v, x: v.x, y: v.y, district: g.district(v.x, v.y), building: null };
      if (v.enc) continue; // encounter vehicles use their encounter card
      if (v.driver && v.driver !== p) {
        if (v.owner === 'civ' && v.speed < 60 && v.driver.kind === 'ped') consider(d + 4, () => systemicCard(g, 'occupied_car', systemic('occupied_car'), { ...t, kind: 'occupied_car' }, v.def.name, 'Someone’s behind the wheel.', 'key', 1));
        continue;
      }
      if (v.state === 'prop' || v.brain === 'block') continue;
      if (!v.locked || v.owner === 'player') {
        consider(d, () => simpleCard(`car${v.id}`, v.def.name, v.hot ? 'Hot — cops who see it will stop you.' : v.owner === 'player' ? 'Your ride.' : 'Unlocked.', 'key', v.x, v.y,
          [opt('F', 'Get in', `${v.def.seats} seats · ${Math.round(v.healthPct * 100)} %`, () => enterVehicle(g, v, v.owner === 'player' ? 'own' : 'steal'))]));
        continue;
      }
      const acts = systemic('parked_car').filter((a) => !(a.id === 'smash_window' && v.state === 'smashed'));
      consider(d + 2, () => systemicCard(g, 'parked_car', acts, t, v.def.name, `Parked and locked. Hotwire level ${v.def.hotwireLevel}.`, 'key', 1 + Math.floor(v.def.hotwireLevel / 2)));
    }
    // hiding spots
    const T = g.city.T, ptx = Math.floor(p.x / T), pty = Math.floor(p.y / T);
    for (let y = pty - 1; y <= pty + 1; y++) for (let x = ptx - 1; x <= ptx + 1; x++) {
      if (x < 0 || y < 0 || x >= g.city.W || y >= g.city.H) continue;
      if (g.city.tiles[y * g.city.W + x] !== TILE.DUMPSTER) continue;
      const cx = (x + 0.5) * T, cy = (y + 0.5) * T;
      const d = Math.hypot(cx - p.x, cy - p.y);
      if (d > 36) continue;
      const t: Target = { kind: 'hiding_spot', enc: null, person: null, vehicle: null, x: p.x, y: p.y, district: g.district(cx, cy), building: null };
      consider(d + 12, () => systemicCard(g, 'hiding_spot', systemic('hiding_spot'), t, 'Dumpster', 'Smells awful. Nobody looks in here.', 'eye', 0));
    }
  }
  return best ? (best as { make: () => Card | null }).make() : null;
}

// ------------------------------------------------------------------ per frame

export function updateInteract(g: Game, dt: number) {
  scanT -= dt;
  const run = g.run;
  if (run?.prompt) {
    g.card = { id: 'prompt', title: run.prompt.title, icon: 'crown', danger: 0, desc: 'Choose how to do it.', payout: '', heat: '', witnesses: null, x: g.player.x, y: g.player.y,
      options: run.prompt.options.map((o) => ({ key: o.key, label: o.label, detail: '', blocked: null, alarm: false, act: o.act })) };
  } else if (scanT <= 0) {
    scanT = 0.1;
    cached = { card: buildCard(g) };
    g.card = cached.card;
  }
  const card = g.card;
  if (!card || g.paused) return;
  const inp = g.input;
  const pressed: Record<string, boolean> = {
    E: inp.wasPressed('interact') || inp.wasPressed('alt1'), '2': inp.wasPressed('alt2'), '3': inp.wasPressed('alt3'), '4': inp.wasPressed('alt4'),
    F: !g.player.vehicle && inp.wasPressed('vehicle'),
  };
  for (const o of card.options) {
    if (!pressed[o.key]) continue;
    if (o.key === 'F') inp.consume('vehicle');
    if (o.key === 'E') inp.consume('interact');
    if (o.blocked) { g.toast(o.blocked, 'bad'); return; }
    scanT = 0;
    o.act();
    return;
  }
}

/** Keys used by a card option (for drawing on the HUD). */
export function hasCard(g: Game): boolean { return !!g.card && g.card.options.length > 0; }
export type { Character };
export { has };
