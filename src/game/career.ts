// Persistent career state (what a save slot holds) and derived rules.
import { DATA } from '../data';
import type { Attrs, AttrId, RoleId, TierDef } from '../data';
import { Rng } from '../core/rng';

export const SAVE_VERSION = 2;

export interface CrewLook { jacket: string; hat: string; skin: string }
export interface CrewMember {
  id: string; name: string; nick: string; role: RoleId;
  attrs: Attrs; traits: string[];
  xp: number; loyalty: number;
  status: 'ready' | 'injured' | 'jailed'; nights: number;
  assignment: 'rest' | 'hustle' | 'guard' | 'train';
  look: CrewLook; weapon: string;
  joined: number;
}
export interface Racket { id: string; district: string; building: number; name: string; income: [number, number]; since: number }
export interface DistrictState { heat: number; safehouse: boolean }
export interface FactionState { control: number; aggression: number; defeated: boolean; downedTonight: number; touched: boolean }
export interface Stats {
  nights: number; earned: number; scores: number; carsStolen: number; carsChopped: number; pinched: number; lightsOut: number;
  encounters: number; recruits: number; biggestScore: number; heistsDone: number; bossesBeaten: number;
}

export interface Career {
  version: number;
  slot: number;
  seed: string;
  night: number;
  gang: { name: string; color: string };
  player: {
    attrs: Attrs; points: number; hp: number; banked: number; rep: number;
    weapons: string[]; ammo: Record<string, number>; items: Record<string, number>;
    outfit: string; outfits: string[]; equipped: string; armor: number;
  };
  crew: CrewMember[];
  party: string[];
  districts: Record<string, DistrictState>;
  factions: Record<string, FactionState>;
  rackets: Racket[];
  upgrades: string[];
  flags: Record<string, number>;
  garage: { model: string; color: string; hp: number } | null;
  stats: Stats;
  crowned: boolean;
  createdAt: number; savedAt: number;
  /** Present when saved mid-night in a safehouse. */
  resume: { time: number; carried: number; safehouse: number; hp: number } | null;
  /** Per-building fixed-encounter cooldown: building id -> night it is available again. */
  cooldowns: Record<string, number>;
  counter: number;
}

export interface Settings {
  master: number; music: number; sfx: number;
  shake: boolean; reducedFlashing: boolean; fps: boolean;
}
export const DEFAULT_SETTINGS: Settings = { master: 0.8, music: 0.5, sfx: 0.8, shake: true, reducedFlashing: false, fps: false };

export function newCareer(opts: { slot: number; seed: string; gangName: string; color: string }): Career {
  const p = DATA.progression;
  const districts: Record<string, DistrictState> = {};
  for (const d of DATA.districts.districts) districts[d.id] = { heat: d.startHeat, safehouse: d.safehouse.unlock === 'start' };
  const factions: Record<string, FactionState> = {};
  for (const f of DATA.factions.factions) factions[f.id] = { control: f.startControl, aggression: 0, defeated: false, downedTonight: 0, touched: false };
  return {
    version: SAVE_VERSION, slot: opts.slot, seed: opts.seed, night: 1,
    gang: { name: opts.gangName.trim() || 'The Nobodies', color: opts.color },
    player: {
      attrs: { ...p.startingAttributes }, points: 0, hp: p.player.baseHp + p.attributeEffects.brawnHp * p.startingAttributes.brawn, banked: p.economy.startingCash, rep: 0,
      weapons: ['fists'], ammo: {}, items: { ...p.economy.startingItems },
      outfit: 'outfit_street', outfits: ['outfit_street'], equipped: 'fists', armor: 0,
    },
    crew: [], party: [], districts, factions, rackets: [], upgrades: [], flags: {}, garage: null,
    stats: { nights: 0, earned: 0, scores: 0, carsStolen: 0, carsChopped: 0, pinched: 0, lightsOut: 0, encounters: 0, recruits: 0, biggestScore: 0, heistsDone: 0, bossesBeaten: 0 },
    crowned: false, createdAt: Date.now(), savedAt: Date.now(), resume: null, cooldowns: {}, counter: 0,
  };
}

// ---------- tiers and attributes

export function tierIndex(rep: number): number {
  const tiers = DATA.progression.tiers;
  let t = 0;
  for (const d of tiers) if (rep >= d.rep) t = d.tier;
  return t;
}
export function tierDef(c: Career): TierDef { return DATA.progression.tiers[tierIndex(c.player.rep)]; }
export function partySize(c: Career): number { return tierDef(c).partySize; }
export function crewCapacity(c: Career): number {
  let cap = DATA.progression.crewCapacityBase;
  for (const u of DATA.progression.upgrades) if (u.capacity && c.upgrades.includes(u.id)) cap = Math.max(cap, u.capacity);
  return cap;
}
export function playerMaxHp(c: Career): number {
  return DATA.progression.player.baseHp + DATA.progression.attributeEffects.brawnHp * c.player.attrs.brawn;
}
export function capturedCount(c: Career): number { return Object.values(c.factions).filter((f) => f.defeated).length; }
export function isKingpin(c: Career): boolean { return capturedCount(c) >= DATA.factions.factions.length; }
export function has(c: Career, item: string, n = 1): boolean { return (c.player.items[item] ?? 0) >= n; }
export function addItem(c: Career, item: string, n = 1) {
  c.player.items[item] = Math.max(0, (c.player.items[item] ?? 0) + n);
  if (c.player.items[item] === 0) delete c.player.items[item];
}
export function upgrade(c: Career, id: string): boolean { return c.upgrades.includes(id); }

// ---------- crew

export function crewLevel(m: CrewMember): number {
  let lv = 1;
  for (const l of DATA.crew.levels) if (m.xp >= l.xp) lv = l.level;
  return lv;
}
export function crewBonus(m: CrewMember): number { return DATA.crew.levels[crewLevel(m) - 1].bonus; }
export function traitMods(m: CrewMember) { return m.traits.map((t) => DATA.trait[t]?.mods ?? {}); }
export function crewMaxHp(m: CrewMember): number {
  let hp = DATA.crew.baseHp + DATA.crew.perLevel.hp * (crewLevel(m) - 1);
  const role = DATA.role[m.role];
  if (role.mods.selfHpBonus) hp += role.mods.selfHpBonus;
  for (const t of traitMods(m)) if (t.hpBonus) hp += t.hpBonus;
  return hp;
}
export function crewWage(m: CrewMember): number {
  let w = DATA.role[m.role].wage * (1 + DATA.crew.perLevel.wagePct * (crewLevel(m) - 1));
  for (const t of traitMods(m)) if (t.wageMult) w *= t.wageMult;
  return Math.round(w);
}
/** Tonight's party: listed, ready crew, at most the tier's party size. */
export function partyMembers(c: Career): CrewMember[] {
  return c.party.map((id) => c.crew.find((m) => m.id === id)).filter((m): m is CrewMember => !!m && m.status === 'ready').slice(0, partySize(c));
}

/** Generate a recruit for a role. Attributes skew to the role; tier adds a little. */
export function makeRecruit(rng: Rng, role: RoleId, tier: number, night: number, id: string): CrewMember {
  const cd = DATA.crew;
  const attrs: Attrs = { brawn: cd.attributeBase, nerve: cd.attributeBase, charm: cd.attributeBase, stealth: cd.attributeBase, tech: cd.attributeBase };
  const roleDef = DATA.role[role];
  for (const [k, v] of Object.entries(roleDef.attrs)) attrs[k as AttrId] += v ?? 0;
  const spread = 2 + Math.min(3, tier);
  for (let i = 0; i < spread; i++) attrs[rng.pick(Object.keys(attrs) as AttrId[])] += 1;
  for (const k of Object.keys(attrs) as AttrId[]) attrs[k] = Math.min(10, attrs[k]);
  const traits: string[] = [rng.pick(cd.traits).id];
  if (rng.chance(0.35)) {
    const t2 = rng.pick(cd.traits).id;
    if (!traits.includes(t2)) traits.push(t2);
  }
  const xp = tier >= 3 ? cd.levels[2].xp : tier >= 2 ? cd.levels[1].xp : 0;
  return {
    id, name: `${rng.pick(cd.names.first)} ${rng.pick(cd.names.last)}`, nick: rng.pick(cd.names.nick), role,
    attrs, traits, xp, loyalty: cd.loyalty.start, status: 'ready', nights: 0, assignment: 'rest',
    look: { jacket: rng.pick(cd.appearance.jackets), hat: rng.pick(cd.appearance.hats), skin: rng.pick(cd.appearance.skins) },
    weapon: 'fists', joined: night,
  };
}

/** Signing fee for a recruit (Face: −20 %; Velvet Hand perk: −20 %; encounter fee multiplier). */
export function signingFee(c: Career, role: RoleId, feeMult = 1, costMult = 1): number {
  return Math.round(DATA.role[role].signing * feeMult * costMult);
}
