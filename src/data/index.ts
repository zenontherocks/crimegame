import itemsJson from './items.json';
import crewJson from './crew.json';
import districtsJson from './districts.json';
import factionsJson from './factions.json';
import heatJson from './heat.json';
import vehiclesJson from './vehicles.json';
import progressionJson from './progression.json';
import minigamesJson from './minigames.json';
import encountersJson from './encounters.json';
import type {
  ItemsData, CrewData, DistrictsData, FactionsData, HeatData, VehiclesData, ProgressionData, MinigamesData,
  EncountersData, WeaponDef, ItemDef, RoleDef, TraitDef, DistrictDef, FactionDef, VehicleDef, MinigameDef,
  EncounterDef, UpgradeDef, Requirement, Outcome, Approach, ActorSpec,
} from './types';

export * from './types';

const items = itemsJson as unknown as ItemsData;
const crew = crewJson as unknown as CrewData;
const districts = districtsJson as unknown as DistrictsData;
const factions = factionsJson as unknown as FactionsData;
const heat = heatJson as unknown as HeatData;
const vehicles = vehiclesJson as unknown as VehiclesData;
const progression = progressionJson as unknown as ProgressionData;
const minigames = minigamesJson as unknown as MinigamesData;
const encounters = encountersJson as unknown as EncountersData;

function index<T extends { id: string }>(list: T[]): Record<string, T> {
  const out: Record<string, T> = {};
  for (const x of list) out[x.id] = x;
  return out;
}

export const DATA = {
  items, crew, districts, factions, heat, vehicles, progression, minigames, encounters,
  weapon: index<WeaponDef>(items.weapons),
  item: index<ItemDef>(items.items),
  shop: index(items.shops),
  role: index<RoleDef>(crew.roles),
  trait: index<TraitDef>(crew.traits),
  district: index<DistrictDef>(districts.districts),
  faction: index<FactionDef>(factions.factions),
  vehicle: index<VehicleDef>(vehicles.vehicles),
  minigame: index<MinigameDef>(minigames.minigames),
  encounter: index<EncounterDef>(encounters.encounters),
  upgrade: index<UpgradeDef>(progression.upgrades),
  T: districts.map.tile,
};
export type GameData = typeof DATA;

/** Display name for any weapon or item id. */
export function itemName(id: string): string {
  return DATA.weapon[id]?.name ?? DATA.item[id]?.name ?? id;
}

/** Building kinds that the city generator can produce (used to validate encounter door lists). */
export const BUILDING_KINDS = [
  'safehouse', 'hq', 'police', 'clinic', 'armory', 'hardware', 'outfitter', 'chop_shop', 'paint_shop', 'bank',
  'jewelry', 'bar', 'club', 'casino', 'arcade', 'diner', 'corner_store', 'liquor', 'shop', 'house', 'mansion',
  'apartment', 'tower', 'office', 'warehouse',
];

const RESOLUTIONS = ['minigame', 'check', 'combat', 'instant', 'channel', 'chase', 'delivery', 'race', 'escape', 'evade', 'stages', 'breach'];

/** Validate every cross-reference between tables. Returns a list of problems (empty = valid). */
export function validateData(d: GameData = DATA): string[] {
  const errors: string[] = [];
  const err = (m: string) => errors.push(m);
  const isItem = (id: string) => !!d.item[id] || !!d.weapon[id];
  const attrs = ['brawn', 'nerve', 'charm', 'stealth', 'tech'];

  // unique ids
  const seen = new Set<string>();
  for (const list of [d.items.weapons, d.items.items]) for (const x of list) {
    if (seen.has(x.id)) err(`duplicate item id ${x.id}`);
    seen.add(x.id);
  }
  for (const w of d.items.weapons) if (w.type === 'ranged' && (!w.ammo || !d.item[w.ammo])) err(`weapon ${w.id} has bad ammo`);
  for (const it of d.items.items) if (it.weapon && !d.weapon[it.weapon]) err(`ammo ${it.id} -> unknown weapon ${it.weapon}`);
  for (const s of d.items.shops) for (const id of s.stock) if (!isItem(id)) err(`shop ${s.id} stocks unknown ${id}`);

  for (const r of d.crew.roles) {
    for (const m of r.helps.minigames) if (!d.minigame[m]) err(`role ${r.id} helps unknown minigame ${m}`);
    for (const a of r.helps.checks) if (!attrs.includes(a)) err(`role ${r.id} helps unknown attr ${a}`);
    if (r.ability.vehicle && !d.vehicle[r.ability.vehicle]) err(`role ${r.id} ability vehicle unknown`);
  }
  if (d.crew.roles.length !== 6) err('expected 6 crew roles');

  for (const dist of d.districts.districts) {
    if (dist.faction && !d.faction[dist.faction]) err(`district ${dist.id} unknown faction ${dist.faction}`);
    for (const k of Object.keys(dist.services)) if (!BUILDING_KINDS.includes(k)) err(`district ${dist.id} unknown service ${k}`);
    for (const k of Object.keys(dist.mix)) if (!BUILDING_KINDS.includes(k)) err(`district ${dist.id} unknown mix kind ${k}`);
    if (!dist.services.safehouse) err(`district ${dist.id} lacks a safehouse`);
    if (dist.faction && !dist.services.hq) err(`district ${dist.id} lacks an hq`);
  }
  for (const f of d.factions.factions) {
    if (!d.district[f.district]) err(`faction ${f.id} unknown district`);
    else if (d.district[f.district].faction !== f.id) err(`faction ${f.id} district mismatch`);
    if (!d.weapon[f.boss.weapon]) err(`faction ${f.id} boss weapon unknown`);
    if (f.memberWeapons.length !== d.progression.tiers.length) err(`faction ${f.id} needs memberWeapons per tier`);
    for (const tierList of f.memberWeapons) for (const w of tierList) if (!d.weapon[w]) err(`faction ${f.id} weapon ${w} unknown`);
  }
  for (const v of d.vehicles.vehicles) for (const k of Object.keys(v.spawn)) if (!d.district[k]) err(`vehicle ${v.id} spawn district ${k}`);
  for (const lvl of d.heat.wanted) if (!d.heat.policeWeapons[lvl.weapon]) err(`wanted ${lvl.level} weapon ${lvl.weapon} unknown`);
  for (const m of d.minigames.minigames) {
    if (m.levels.length !== 5) err(`minigame ${m.id} needs 5 levels`);
    if (!d.role[m.role]) err(`minigame ${m.id} role unknown`);
    if (!attrs.includes(m.attribute)) err(`minigame ${m.id} attribute unknown`);
    if (m.item && !isItem(m.item)) err(`minigame ${m.id} item unknown`);
  }
  for (const u of d.progression.upgrades) if (u.requires && !d.upgrade[u.requires]) err(`upgrade ${u.id} requires unknown`);
  for (const [k] of Object.entries(d.progression.economy.startingItems)) if (!isItem(k)) err(`starting item ${k} unknown`);

  // encounters
  const checkReq = (where: string, r: Requirement) => {
    if (r.type === 'item' || r.type === 'noItem') { if (!isItem(r.id)) err(`${where}: unknown item ${r.id}`); }
    if (r.type === 'itemOrRole') { if (!isItem(r.item)) err(`${where}: unknown item ${r.item}`); if (!d.role[r.role]) err(`${where}: unknown role ${r.role}`); }
  };
  const checkActors = (where: string, list: ActorSpec[] | undefined) => {
    for (const a of list ?? []) {
      if (a.weapon && !d.weapon[a.weapon]) err(`${where}: actor weapon ${a.weapon}`);
      if (a.role && !d.role[a.role]) err(`${where}: actor role ${a.role}`);
    }
  };
  const checkOutcome = (where: string, o: Outcome | undefined) => {
    if (!o) return;
    if (!o.text) err(`${where}: outcome without text`);
    if (o.crime && !d.heat.crimes[o.crime]) err(`${where}: unknown crime ${o.crime}`);
    if (o.recruit && !d.role[o.recruit]) err(`${where}: unknown recruit role ${o.recruit}`);
    if (o.item && !isItem(o.item)) err(`${where}: unknown item ${o.item}`);
    if (o.consume && !isItem(o.consume)) err(`${where}: unknown consumed item ${o.consume}`);
    if (o.spawnEncounter && o.spawnEncounter !== 'recruit' && !d.encounter[o.spawnEncounter]) err(`${where}: unknown spawn ${o.spawnEncounter}`);
    if (o.cash && (o.cash[0] > o.cash[1] || o.cash[0] < 0)) err(`${where}: bad cash range`);
    if (o.escalate) checkOutcome(where + ' escalate', o.escalate.success);
  };
  const checkApproach = (where: string, a: Approach, enc?: EncounterDef) => {
    if (!RESOLUTIONS.includes(a.type)) err(`${where}: unknown resolution ${a.type}`);
    if (a.type === 'minigame') {
      if (!a.minigame || !d.minigame[a.minigame]) err(`${where}: unknown minigame ${a.minigame}`);
      if (a.level === undefined || a.level < 0 || a.level > 4) err(`${where}: bad minigame level`);
    }
    if (a.type === 'check') {
      if (!a.check || !attrs.includes(a.check.attr)) err(`${where}: bad check`);
      if (a.check?.weaponBonus && !d.weapon[a.check.weaponBonus]) err(`${where}: bad weapon bonus`);
    }
    if (a.type === 'stages') {
      if (!a.stages?.length) err(`${where}: stages missing`);
      for (const s of a.stages ?? []) {
        if (!RESOLUTIONS.includes(s.type)) err(`${where}: stage type ${s.type}`);
        if (s.type === 'minigame' && (!s.minigame || !d.minigame[s.minigame])) err(`${where}: stage minigame ${s.minigame}`);
        checkActors(where, s.spawn);
      }
    }
    if (a.consumeOnStart && !isItem(a.consumeOnStart)) err(`${where}: consumeOnStart unknown`);
    for (const r of a.requires ?? []) checkReq(where, r);
    checkActors(where, a.spawn);
    checkOutcome(where + ' success', a.success);
    checkOutcome(where + ' fail', a.fail);
    if (a.success.vehicle && a.success.vehicle !== 'target' && enc && !enc.vehicles?.some((v) => v.key === a.success.vehicle)) err(`${where}: vehicle key ${a.success.vehicle} missing`);
    if (a.fail?.escalate?.spawnFrom && enc && !enc.approaches.some((x) => x.id === a.fail!.escalate!.spawnFrom)) err(`${where}: spawnFrom unknown`);
  };
  const encIds = new Set<string>();
  for (const e of d.encounters.encounters) {
    const w = `encounter ${e.id}`;
    if (encIds.has(e.id)) err(`${w}: duplicate`);
    encIds.add(e.id);
    if (!e.approaches.length) err(`${w}: no approaches`);
    if (e.approaches.length > 3) err(`${w}: more than 3 approaches`);
    if (e.danger < 1 || e.danger > 5) err(`${w}: danger out of range`);
    if (e.tier < 0 || e.tier >= d.progression.tiers.length) err(`${w}: tier out of range`);
    for (const k of Object.keys(e.districts ?? {})) if (!d.district[k]) err(`${w}: unknown district ${k}`);
    for (const k of e.doors ?? []) if (!BUILDING_KINDS.includes(k)) err(`${w}: unknown door kind ${k}`);
    if (e.kind === 'fixed' && !e.doors?.length) err(`${w}: fixed encounter without doors`);
    if (e.kind !== 'fixed' && !e.location) err(`${w}: no location`);
    if (e.location === 'door' && !e.doors?.length) err(`${w}: door location without doors`);
    if (e.kind !== 'fixed' && !e.districts && !e.anyDistrict && !e.rivalTurf && e.kind !== 'triggered') err(`${w}: no districts`);
    for (const r of e.requires ?? []) checkReq(w, r);
    for (const r of e.crewEdge) if (!d.role[r]) err(`${w}: crew edge ${r}`);
    if (e.recruitRole && !d.role[e.recruitRole]) err(`${w}: recruit role`);
    checkActors(w, e.actors);
    for (const v of e.vehicles ?? []) if (!d.vehicle[v.model]) err(`${w}: vehicle model ${v.model}`);
    const focusCount = (e.actors ?? []).filter((a) => a.focus).length + (e.vehicles ?? []).filter((v) => v.focus).length + (e.props ?? []).filter((p) => p.focus).length;
    if (e.kind !== 'fixed' && focusCount !== 1) err(`${w}: needs exactly one focus (has ${focusCount})`);
    checkOutcome(w + ' failure', e.failure);
    for (const a of e.approaches) checkApproach(`${w}/${a.id}`, a, e);
  }
  if (d.encounters.encounters.length < 25) err('need at least 25 encounters');
  for (const s of d.encounters.systemic) checkApproach(`systemic ${s.id}`, s);
  return errors;
}
