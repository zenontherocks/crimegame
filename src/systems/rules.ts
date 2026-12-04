// Shared rules for approaches: requirements, costs, check odds, minigame difficulty, payouts and rep
// (GDD B.7, B.10, B.12, B.14, B.15). Pure functions of the career, party and district wherever possible.
import { DATA } from '../data';
import type { Approach, AttrId, DistrictDef, MinigameId, Requirement, RoleId } from '../data';
import type { Career, CrewMember } from '../game/career';
import { crewBonus, has, tierIndex } from '../game/career';
import { clamp, hourOf } from '../core/math';
import { districtTier } from './heat';

/** What the rules need to know about the moment an approach is attempted. */
export interface RuleCtx {
  career: Career;
  /** Party crew present and standing (not downed, not sent home). */
  party: CrewMember[];
  district: DistrictDef;
  /** Minutes since 21:00. */
  minutes: number;
  inVehicle: boolean;
  /** Owning faction of the encounter's district (null when neutral). */
  owner: string | null;
  /** A second faction involved (turf brawls). */
  other: string | null;
  /** Building the encounter sits on (for racket / cooldown checks). */
  building: number | null;
  /** Victim's wealth class for systemic pickpocketing. */
  wealth: number;
  vehicleHotwireLevel: number;
}

export function heatTierIndex(c: Career, districtId: string): number {
  const h = c.districts[districtId]?.heat ?? 0;
  let i = 0;
  DATA.heat.districtTiers.forEach((t, k) => { if (h >= t.min) i = k; });
  return i;
}

/** Best party member for a role (highest level), if present. */
export function partyRole(ctx: RuleCtx, role: RoleId): CrewMember | null {
  let best: CrewMember | null = null;
  for (const m of ctx.party) if (m.role === role && (!best || crewBonus(m) > crewBonus(best))) best = m;
  return best;
}

/** Cost multiplier for bribes, fees and recruit costs: Face −20 %, Velvet Hand perk −20 %. */
export function costMult(ctx: Pick<RuleCtx, 'career' | 'party'>): number {
  let m = 1;
  if (ctx.party.some((p) => p.role === 'face')) m *= DATA.role.face.mods.costMult ?? 1;
  for (const f of DATA.factions.factions) if (ctx.career.factions[f.id]?.defeated && f.perk.costMult) m *= f.perk.costMult;
  return m;
}

/** Shop prices: −2 % per point of Charm (outfit Charm included). */
export function priceMult(c: Career): number {
  return clamp(1 - DATA.progression.attributeEffects.charmPrice * effectiveAttr(c, 'charm'), 0.6, 1);
}

/** Player attribute including outfit and tool bonuses (Sharp Suit +1 Charm, Hacking Rig +1 Tech). */
export function effectiveAttr(c: Career, a: AttrId): number {
  let v = c.player.attrs[a];
  const outfit = DATA.item[c.player.outfit];
  if (a === 'charm' && outfit?.charm) v += outfit.charm;
  if (a === 'tech' && has(c, 'hacking_rig')) v += DATA.item.hacking_rig.tech ?? 0;
  return v;
}

export function approachCost(ctx: RuleCtx, a: Approach): number {
  let cost = a.cost ?? 0;
  if (a.costPerHeatTier) cost += a.costPerHeatTier * Math.max(1, heatTierIndex(ctx.career, ctx.district.id));
  return Math.round(cost * costMult(ctx));
}

/** Total cash the player can spend (carried first, then banked). */
export function canAfford(career: Career, carried: number, amount: number): boolean {
  return carried + career.player.banked >= amount;
}

const REQ_TEXT: Record<string, (r: Requirement) => string> = {
  item: (r) => `Needs ${DATA.item[(r as { id: string }).id]?.name ?? (r as { id: string }).id}`,
  noItem: () => 'Already have it',
  itemOrRole: (r) => { const x = r as { item: string; role: RoleId }; return `Needs ${DATA.item[x.item].name} or a ${DATA.role[x.role].name}`; },
  inVehicle: () => 'You must be driving',
  onFoot: () => 'Get out of the car',
  tier: (r) => `Needs rep tier ${DATA.progression.tiers[(r as { min: number }).min].name}`,
  factionAlive: () => 'Their gang is gone',
  otherFactionAlive: () => 'No rival faction left',
  crewInjured: () => 'No crew are injured',
  crewJailed: () => 'No crew are in jail',
  flag: () => 'Not available',
  noRacket: () => 'Already paying you',
  ownerControlBelow: (r) => `A rival holds ≥ ${(r as { value: number }).value} % here`,
  ownerControlAtMost: (r) => `Control must be ≤ ${(r as { value: number }).value} %`,
};

/** Returns null when met, or the reason it is not. */
export function requirementFails(ctx: RuleCtx, r: Requirement): string | null {
  const c = ctx.career;
  const fs = ctx.owner ? c.factions[ctx.owner] : null;
  let ok = true;
  switch (r.type) {
    case 'item': ok = has(c, r.id); break;
    case 'noItem': ok = !has(c, r.id); break;
    case 'itemOrRole': ok = has(c, r.item) || !!partyRole(ctx, r.role); break;
    case 'inVehicle': ok = ctx.inVehicle; break;
    case 'onFoot': ok = !ctx.inVehicle; break;
    case 'tier': ok = tierIndex(c.player.rep) >= r.min; break;
    case 'factionAlive': ok = !!fs && !fs.defeated; break;
    case 'otherFactionAlive': ok = !!ctx.other && !c.factions[ctx.other].defeated; break;
    case 'crewInjured': ok = c.crew.some((m) => m.status === 'injured'); break;
    case 'crewJailed': ok = c.crew.some((m) => m.status === 'jailed'); break;
    case 'flag': ok = !!c.flags[r.flag]; break;
    case 'noRacket': ok = ctx.building === null || !c.rackets.some((x) => x.building === ctx.building); break;
    case 'ownerControlBelow': ok = !fs || fs.defeated || fs.control < r.value; break;
    case 'ownerControlAtMost': ok = !!fs && !fs.defeated && fs.control <= r.value; break;
  }
  return ok ? null : REQ_TEXT[r.type](r);
}

export function requirementsFail(ctx: RuleCtx, reqs: Requirement[] | undefined): string | null {
  for (const r of reqs ?? []) { const f = requirementFails(ctx, r); if (f) return f; }
  return null;
}

// ------------------------------------------------------------------ checks

/** Skill for a check: attribute + party role bonus + item/outfit/trait bonuses − Lockdown penalty. */
export function checkSkill(ctx: RuleCtx, attr: AttrId, weaponBonus?: string): number {
  const c = ctx.career;
  let s = effectiveAttr(c, attr);
  let roleBonus = 0;
  for (const m of ctx.party) {
    if (DATA.role[m.role].helps.checks.includes(attr)) roleBonus = Math.max(roleBonus, crewBonus(m));
    for (const t of m.traits) {
      const mods = DATA.trait[t]?.mods;
      if (mods?.checkBonus?.[attr]) s += mods.checkBonus[attr]!;
      if (mods?.lateCheckBonus && hourOf(ctx.minutes) >= 1 && hourOf(ctx.minutes) < 12) s += mods.lateCheckBonus;
    }
  }
  s += roleBonus;
  if (weaponBonus && c.player.weapons.includes(weaponBonus)) s += DATA.weapon[weaponBonus].breakInBonus ?? 0;
  s -= districtTier(c.districts[ctx.district.id]?.heat ?? 0).checkPenalty;
  return s;
}

/** p = clamp(0.5 + 0.12 × (skill − DC), 5 %, 95 %). */
export function checkChance(skill: number, dc: number): number {
  const k = DATA.progression.check;
  return clamp(k.base + k.perPoint * (skill - dc), k.min, k.max);
}

// ------------------------------------------------------------------ minigames

export interface MinigameSetup { id: MinigameId; level: number; params: Record<string, number>; notes: string[]; instant: boolean }

/** Effective minigame difficulty after crew, attribute and item modifiers (GDD B.10, minigames.json). */
export function minigameSetup(ctx: RuleCtx, id: MinigameId, baseLevel: number, quickHands = false): MinigameSetup {
  const def = DATA.minigame[id];
  const level = clamp(baseLevel, 0, def.levels.length - 1);
  const p: Record<string, number> = { ...def.levels[level] };
  const m = def.mods as Record<string, number>;
  const notes: string[] = [];
  const crew = partyRole(ctx, def.role);
  const b = crew ? crewBonus(crew) : 0;
  const attr = effectiveAttr(ctx.career, def.attribute);
  const item = def.item && has(ctx.career, def.item);
  if (crew) notes.push(`${DATA.role[def.role].name} helps`);
  if (item) notes.push(DATA.item[def.item!].name);
  switch (id) {
    case 'lockpick':
      if (crew) { p.zone *= 1 + m.roleZonePerBonus * b; p.picks += m.roleExtraPicks; }
      p.zone *= 1 + m.attrZonePerPoint * attr;
      if (item) p.picks += m.itemExtraPicks;
      p.zone = Math.min(0.6, p.zone);
      break;
    case 'safecrack':
      if (crew) { p.tolerance += m.roleTolerance; p.time += m.roleTimePerBonus * b; }
      p.time += m.attrTimePerPoint * attr;
      if (item) p.tolerance += m.itemTolerance;
      break;
    case 'pickpocket': {
      let red = m.attrSuspicionPerPoint * attr;
      if (crew) red += m.roleSuspicionPerBonus * b;
      p.suspicionRate *= Math.max(0.25, 1 - red);
      break;
    }
    case 'hack':
      if (crew) { p.time *= 1 + m.roleTimePerBonus * b; p.length -= m.roleLengthMinus; }
      p.time *= 1 + m.attrTimePerPoint * attr;
      p.length = Math.max(3, p.length);
      break;
    case 'hotwire': {
      if (crew) { p.length -= m.roleLengthMinus; p.flash *= 1 + m.roleFlashPerBonus * b; }
      p.flash *= 1 + m.attrFlashPerPoint * attr;
      if (item) p.length -= m.itemLengthMinus;
      for (const cm of ctx.party) for (const t of cm.traits) p.length -= DATA.trait[t]?.mods.hotwireMinus ?? 0;
      p.length = Math.max(m.minLength, p.length);
      break;
    }
    case 'intimidate': {
      let grow = m.attrBandPerPoint * attr;
      if (crew) grow += m.roleBandPerBonus * b;
      p.band *= 1 + grow;
      p.band = Math.min(0.5, p.band);
      break;
    }
  }
  const instant = quickHands && (id === 'lockpick' || id === 'safecrack' || id === 'hotwire');
  if (instant) notes.push('Quick Hands');
  return { id, level, params: p, notes, instant };
}

/** Level for systemic pickpocketing scales with how wealthy the district is. */
export function wealthLevel(base: number, wealth: number): number {
  return clamp(base + Math.round((wealth - 0.7) * 2), 0, 4);
}

export function approachLevel(ctx: RuleCtx, a: Approach & { levelByWealth?: boolean; levelFromVehicle?: boolean }): number {
  if (a.levelFromVehicle) return ctx.vehicleHotwireLevel;
  if (a.levelByWealth) return wealthLevel(a.level ?? 0, ctx.wealth);
  return a.level ?? 0;
}

// ------------------------------------------------------------------ payouts and rep

/** Payout multiplier: district wealth × Fingers bonus for burglary/heist × critical. */
export function payoutMult(ctx: RuleCtx, category: string, crit: boolean): number {
  let m = ctx.district.wealth;
  const fingers = partyRole(ctx, 'fingers');
  const mods = DATA.role.fingers.mods;
  if (fingers && mods.payoutCategories?.includes(category)) m *= mods.payoutMult ?? 1;
  if (crit) m *= DATA.progression.critPayoutMult;
  return m;
}

export function payoutRange(ctx: RuleCtx, range: [number, number], category: string, crit = false): [number, number] {
  const m = payoutMult(ctx, category, crit);
  return [Math.round(range[0] * m), Math.round(range[1] * m)];
}

/** Rep tier transitions caused by adding rep: returns the number of tiers gained. */
export function tiersGained(before: number, after: number): number {
  return Math.max(0, tierIndex(after) - tierIndex(before));
}
