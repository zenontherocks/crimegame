// Encounters (GDD B.11): the director, anchoring and spawning, actor behaviour, fixed encounters on buildings and
// triggered ones (ambush, snitch, tip-offs). The approach runner lives in runner.ts.
import { DATA } from '../data';
import type { ActorSpec, EncounterDef, VehicleSpec } from '../data';
import type { Game } from '../game/game';
import type { Rng } from '../core/rng';
import { Character, gangLook, policeLook, randomLook, type Look } from '../entities/character';
import { Vehicle } from '../entities/vehicle';
import type { Building, WallSpot } from '../world/city';
import { laneOut } from '../world/city';
import { FlowField, roadPath } from '../world/nav';
import { SOLID, TILE } from '../world/tiles';
import { tierIndex } from '../game/career';
import { hourOf, inHourWindow } from '../core/math';
import { weaponStats } from './combat';
import { districtTier, setWanted } from './heat';
import { requirementsFail, partyRole, checkSkill, checkChance, type RuleCtx } from './rules';
import { presentParty } from './economy';
import { fight } from '../ai/gangs';
import { initWalker, sidewalkSpot, walk } from '../ai/peds';
import { makeOfficer } from '../ai/police';
import { steerTo, whiskers, unstick } from '../ai/drive';

const D = DATA.encounters.director;

export interface EncProp { key: string; kind: string; x: number; y: number; angle: number; focus: boolean }

export interface ActiveEncounter {
  uid: number;
  def: EncounterDef;
  x: number; y: number;
  district: number;
  owner: string | null;
  other: string | null;
  building: Building | null;
  actors: Character[];
  vehicles: Vehicle[];
  props: EncProp[];
  age: number;
  status: 'idle' | 'running' | 'over';
  /** Undercover detection: null until rolled. */
  detected: boolean | null;
  noticed: boolean;
  pinged: number;
  fixed: boolean;
  data: { model?: string; flow?: FlowField; dest?: { x: number; y: number }; triggered?: boolean; flagged?: boolean; spoken?: number };
}

let uid = 1;
const COMBATANTS = new Set(['thug', 'gang', 'lieutenant', 'boss', 'guard', 'police']);

export interface DirectorState { t: number; tick: number; ambushT: number; last: Record<string, number> }
export function newDirector(): DirectorState { return { t: 3, tick: 0, ambushT: D.ambushCheckEvery, last: {} }; }

// ------------------------------------------------------------------ eligibility

export function encRuleCtx(g: Game, district: number, owner: string | null, other: string | null, building: Building | null): RuleCtx {
  const d = g.city.districts[district];
  return {
    career: g.career, party: presentParty(g), district: d, minutes: g.minutes, inVehicle: !!g.player.vehicle,
    owner, other, building: building?.id ?? null, wealth: d.wealth, vehicleHotwireLevel: 0,
  };
}

function adjacent(a: { cell: [number, number] }, b: { cell: [number, number] }): boolean {
  return Math.abs(a.cell[0] - b.cell[0]) + Math.abs(a.cell[1] - b.cell[1]) === 1;
}

function aliveFaction(g: Game, f: string | null | undefined): string | null {
  return f && g.career.factions[f] && !g.career.factions[f].defeated ? f : null;
}

/** Shared filters: tier, hour window, district heat window, encounter requirements. */
export function encounterEligible(g: Game, def: EncounterDef, district: number, owner: string | null, other: string | null, building: Building | null): boolean {
  if (tierIndex(g.career.player.rep) < def.tier) return false;
  if (def.hours && !inHourWindow(hourOf(g.minutes), def.hours[0], def.hours[1])) return false;
  const d = g.city.districts[district];
  if (def.heat) {
    const h = g.career.districts[d.id].heat;
    if (h < def.heat[0] || h > def.heat[1]) return false;
  }
  return !requirementsFail(encRuleCtx(g, district, owner, other, building), def.requires);
}

function otherFaction(g: Game, owner: string | null, rng: Rng): string | null {
  const list = DATA.factions.factions.map((f) => f.id).filter((id) => id !== owner && aliveFaction(g, id));
  return list.length ? rng.pick(list) : null;
}

/** Weighted pick of a dynamic encounter for the current and adjacent districts (seeded per tick). */
export function pickEncounter(g: Game, rng: Rng, active: ActiveEncounter[], now: number, last: Record<string, number>): { def: EncounterDef; district: number } | undefined {
  const here = g.district(g.player.x, g.player.y);
  const hereD = g.city.districts[here];
  const entries: [{ def: EncounterDef; district: number }, number][] = [];
  g.city.districts.forEach((d, i) => {
    const rel = i === here ? 1 : adjacent(hereD, d) ? D.adjacentWeight : 0;
    if (!rel) return;
    const owner = aliveFaction(g, d.faction);
    for (const def of DATA.encounters.encounters) {
      if (def.kind === 'fixed') continue;
      if (def.kind === 'triggered' && !def.dynamicWeight) continue;
      const base = def.kind === 'triggered' ? def.dynamicWeight! : def.weight ?? 1;
      const dw = def.districts?.[d.id] ?? (def.anyDistrict ? 1 : def.rivalTurf ? (owner ? 1 : 0) : 0);
      if (!dw) continue;
      if (active.some((e) => e.def.id === def.id && e.status !== 'over')) continue;
      if (now - (last[def.id] ?? -1e9) < (def.cooldown ?? 0)) continue;
      const other = def.special === 'brawl' ? otherFaction(g, owner, rng) : null;
      if (!encounterEligible(g, def, i, owner, other, null)) continue;
      entries.push([{ def, district: i }, base * dw * rel]);
    }
  });
  return rng.weighted(entries);
}

export function updateDirector(g: Game, dt: number) {
  const st = g.director;
  for (const e of g.encounters) {
    e.age += dt;
    if (e.pinged > 0) e.pinged -= dt;
    if (e.status === 'idle' && e.age > (e.def.expiry ?? 120) && !e.fixed) endEncounter(g, e);
  }
  g.encounters = g.encounters.filter((e) => e.status !== 'over' || e.actors.some((a) => !a.despawn && a.enc === e));
  st.t -= dt;
  if (st.t <= 0) {
    st.t = D.interval;
    st.tick++;
    const live = g.encounters.filter((e) => !e.fixed && e.status !== 'over');
    if (live.length < D.maxActive) {
      const rng = g.stream('director', st.tick);
      const pick = pickEncounter(g, rng, g.encounters, g.time, st.last);
      if (pick) {
        const e = spawnEncounter(g, pick.def, pick.district, rng);
        if (e) st.last[pick.def.id] = g.time;
      }
    }
  }
  // triggered: ambushes from aggressive factions
  st.ambushT -= dt;
  if (st.ambushT <= 0) {
    st.ambushT = D.ambushCheckEvery;
    const def = DATA.encounter.rival_ambush;
    if (!g.encounters.some((e) => e.def.id === def.id && e.status !== 'over') && g.time - (st.last[def.id] ?? -1e9) >= (def.cooldown ?? 0) && tierIndex(g.career.player.rep) >= def.tier) {
      const rng = g.stream('ambush', st.tick);
      const angry = DATA.factions.factions.filter((f) => aliveFaction(g, f.id) && g.career.factions[f.id].aggression >= DATA.factions.rules.aggression.ambushAt);
      const entries = angry.map((f) => [f.id, g.career.factions[f.id].aggression] as const);
      const fid = rng.weighted(entries);
      if (fid && rng.chance(0.3 + (g.career.factions[fid].aggression - 40) / 150)) {
        const e = spawnEncounter(g, def, g.district(g.player.x, g.player.y), rng, { owner: fid, near: true });
        if (e) st.last[def.id] = g.time;
      }
    }
  }
}

/** After a seen ★2+ crime, a witness may head for the precinct (The Snitch). */
export function maybeSnitch(g: Game, stars: number) {
  if (stars < 2) return;
  const def = DATA.encounter.snitch;
  const st = g.director;
  if (tierIndex(g.career.player.rep) < def.tier) return;
  if (g.encounters.some((e) => e.def.id === 'snitch' && e.status !== 'over')) return;
  if (g.time - (st.last.snitch ?? -1e9) < (def.cooldown ?? 0)) return;
  const rng = g.stream('snitch', Math.floor(g.time));
  if (!rng.chance(D.snitchChance)) return;
  const e = spawnEncounter(g, def, g.district(g.player.x, g.player.y), rng, { near: true });
  if (e) { st.last.snitch = g.time; g.toast('Someone saw that and is heading for the precinct…', 'heat'); }
}

/** Spawn a specific encounter near the player (Informant tips, "Who's hiring?", Bar "Ask around"). */
export function spawnSpecific(g: Game, what: string): ActiveEncounter | null {
  const rng = g.stream('special', what, Math.floor(g.time * 10));
  let defs: EncounterDef[];
  if (what === 'recruit') defs = DATA.encounters.encounters.filter((d) => d.category === 'recruit' && d.tier <= tierIndex(g.career.player.rep) && !d.requires?.some((r) => r.type === 'inVehicle'));
  else defs = [DATA.encounter[what]].filter(Boolean);
  rng.shuffle(defs);
  const here = g.district(g.player.x, g.player.y);
  for (const def of defs) {
    const order = [here, ...g.city.districts.map((_, i) => i).filter((i) => i !== here && adjacent(g.city.districts[here], g.city.districts[i]))];
    for (const di of order) {
      const e = spawnEncounter(g, def, di, rng, { owner: aliveFaction(g, g.city.districts[di].faction), maxDist: 1300, ignoreDistrictFilter: true });
      if (e) { e.pinged = 30; g.director.last[def.id] = g.time; return e; }
    }
  }
  return null;
}

// ------------------------------------------------------------------ anchoring

interface Anchor { x: number; y: number; angle: number; building?: Building; wall?: WallSpot; lane?: { dir: number }; tx?: number; ty?: number }

function inRange(g: Game, x: number, y: number, r0: number, r1: number): boolean {
  const d = Math.hypot(x - g.player.x, y - g.player.y);
  return d >= r0 && d <= r1;
}

function findAnchor(g: Game, def: EncounterDef, district: number, rng: Rng, r0: number, r1: number): Anchor | null {
  const city = g.city, T = city.T, p = g.player;
  const offscreen = (x: number, y: number) => !g.cam.visible(x, y, 40);
  switch (def.location ?? 'sidewalk') {
    case 'sidewalk': {
      const pool = city.sidewalks[district];
      for (let k = 0; k < 60; k++) {
        const i = rng.pick(pool);
        const x = ((i % city.W) + 0.5) * T, y = (Math.floor(i / city.W) + 0.5) * T;
        if (!inRange(g, x, y, r0, r1) || (k < 40 && !offscreen(x, y))) continue;
        return { x, y, angle: 0, tx: i % city.W, ty: Math.floor(i / city.W) };
      }
      return null;
    }
    case 'alley': {
      const pool = city.alleys[district].length ? city.alleys[district] : city.sidewalks[district];
      for (let k = 0; k < 60; k++) {
        const i = rng.pick(pool);
        const x = ((i % city.W) + 0.5) * T, y = (Math.floor(i / city.W) + 0.5) * T;
        if (inRange(g, x, y, r0, r1) && (k > 40 || offscreen(x, y))) return { x, y, angle: 0, tx: i % city.W, ty: Math.floor(i / city.W) };
      }
      return null;
    }
    case 'lot': {
      const spots = city.parking.filter((s) => s.district === district && (s.kind === 'lot' || s.kind === 'driveway') && inRange(g, s.x, s.y, r0, r1));
      for (let k = 0; k < 20 && spots.length; k++) {
        const s = rng.pick(spots);
        if (g.nearVehicles(s.x, s.y, 30).length) continue;
        return { x: s.x, y: s.y, angle: s.angle };
      }
      return null;
    }
    case 'door': {
      const list = city.buildings.filter((b) => b.district === district && (!def.doors || def.doors.includes(b.kind)) && inRange(g, b.door.x, b.door.y, r0, r1));
      if (!list.length) return null;
      const b = rng.pick(list);
      return { x: b.door.x, y: b.door.y, angle: [-Math.PI / 2, 0, Math.PI / 2, Math.PI][b.door.dir], building: b };
    }
    case 'construction': {
      const sites = city.sites.filter((s) => s.district === district && inRange(g, s.copper.x, s.copper.y, r0, r1));
      if (!sites.length) return null;
      const s = rng.pick(sites);
      return { x: s.copper.x, y: s.copper.y, angle: s.truck.angle, tx: Math.floor(s.truck.x), ty: Math.floor(s.truck.y) };
    }
    case 'wall': {
      const walls = city.walls.filter((w) => w.district === district && inRange(g, w.x, w.y, r0, r1));
      if (!walls.length) return null;
      const w = rng.pick(walls);
      return { x: w.x, y: w.y, angle: [-Math.PI / 2, 0, Math.PI / 2, Math.PI][w.dir], wall: w };
    }
    case 'road': {
      const nodes = city.nodes.filter((n) => (def.special === 'ambush' || n.district === district) && inRange(g, n.x, n.y, r0, r1));
      for (let k = 0; k < 20 && nodes.length; k++) {
        const n = rng.pick(nodes);
        const dirs = [0, 1, 2, 3].filter((d) => n.arms[d] >= 0);
        const dir = rng.pick(dirs);
        const L = laneOut(city, n, dir);
        const x = (L.ax + L.bx) / 2, y = (L.ay + L.by) / 2;
        if (Math.hypot(L.bx - L.ax, L.by - L.ay) < 120) continue;
        if (g.nearVehicles(x, y, 70).length) continue;
        return { x, y, angle: [-Math.PI / 2, 0, Math.PI / 2, Math.PI][dir], lane: { dir } };
      }
      return null;
    }
  }
  void p;
  return null;
}

function walkable(g: Game, x: number, y: number): boolean {
  const T = g.city.T, tx = Math.floor(x / T), ty = Math.floor(y / T);
  if (tx < 0 || ty < 0 || tx >= g.city.W || ty >= g.city.H) return false;
  return !SOLID[g.city.tiles[ty * g.city.W + tx]];
}

/** A walkable point around (x, y) at roughly distance r. */
function around(g: Game, x: number, y: number, r: number, rng: Rng, prefer?: number): { x: number; y: number } {
  for (let k = 0; k < 16; k++) {
    const a = (prefer ?? rng.range(0, Math.PI * 2)) + (k ? rng.range(-1.2, 1.2) * Math.min(1, k / 4) * Math.PI : 0);
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    if (walkable(g, px, py) && g.los(x, y, px, py)) return { x: px, y: py };
  }
  return { x, y };
}

// ------------------------------------------------------------------ spawning

interface SpawnOpts { owner?: string | null; near?: boolean; maxDist?: number; ignoreDistrictFilter?: boolean; building?: Building }

export function spawnEncounter(g: Game, def: EncounterDef, district: number, rng: Rng, o: SpawnOpts = {}): ActiveEncounter | null {
  const r0 = o.near ? 260 : D.minDist, r1 = o.near ? 620 : o.maxDist ?? D.maxDist;
  let a: Anchor | null = null;
  if (o.building) a = { x: o.building.door.x, y: o.building.door.y, angle: [-Math.PI / 2, 0, Math.PI / 2, Math.PI][o.building.door.dir], building: o.building };
  else a = findAnchor(g, def, district, rng, r0, r1);
  if (!a) return null;
  const owner = o.owner !== undefined ? o.owner : aliveFaction(g, g.city.districts[district].faction);
  const other = def.special === 'brawl' ? otherFaction(g, owner, rng) : null;
  if (def.special === 'brawl' && !other) return null;
  const e: ActiveEncounter = {
    uid: uid++, def, x: a.x, y: a.y, district, owner, other, building: a.building ?? o.building ?? null,
    actors: [], vehicles: [], props: [], age: 0, status: 'idle', detected: null, noticed: false, pinged: 0, fixed: def.kind === 'fixed', data: {},
  };
  // vehicles first (actors may ride in them)
  for (const vs of def.vehicles ?? []) spawnVehicle(g, e, vs, a, rng);
  for (const spec of def.actors ?? []) spawnActors(g, e, spec, a, rng);
  for (const ps of def.props ?? []) {
    let px = a.x, py = a.y;
    const nx = Math.cos(a.angle), ny = Math.sin(a.angle);
    if (ps.kind === 'atm') { px = a.x - ny * 22; py = a.y + nx * 22; }
    else if (ps.kind === 'table') { px = a.x + nx * 30; py = a.y + ny * 30; }
    else if (ps.kind === 'duffel') { px = a.x + 6; py = a.y + 4; }
    e.props.push({ key: ps.key, kind: ps.kind, x: px, y: py, angle: a.angle, focus: !!ps.focus });
  }
  if (def.special === 'chop_order') e.data.model = pickOrderModel(rng);
  if (def.special === 'snitch') {
    const station = nearestOfKind(g, 'police', a.x, a.y);
    if (station) {
      const f = new FlowField(g.city, 400);
      f.build(station.door.fx, station.door.fy);
      e.data.flow = f; e.data.dest = { x: station.door.x, y: station.door.y };
    }
  }
  if (def.special === 'brawl') {
    // the two sides go at each other
    const locals = e.actors.filter((c) => c.faction === owner), outsiders = e.actors.filter((c) => c.faction === other);
    locals.forEach((c, i) => { c.target = outsiders[i % Math.max(1, outsiders.length)] ?? null; });
    outsiders.forEach((c, i) => { c.target = locals[i % Math.max(1, locals.length)] ?? null; });
  }
  if (def.forced) e.status = 'running';
  g.encounters.push(e);
  if (def.forced) g.onForcedEncounter?.(e);
  return e;
}

function pickOrderModel(rng: Rng): string {
  const list = DATA.vehicles.vehicles.filter((v) => v.choppable !== false && Object.values(v.spawn).some((w) => w > 0));
  return rng.weighted(list.map((v) => [v.id, 1 + v.value / 400] as const)) ?? 'corva_sedan';
}

export function nearestOfKind(g: Game, kind: string, x: number, y: number): Building | null {
  let best: Building | null = null, bd = Infinity;
  for (const b of g.city.buildings) {
    if (b.kind !== kind) continue;
    const d = (b.door.x - x) ** 2 + (b.door.y - y) ** 2;
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

function spawnVehicle(g: Game, e: ActiveEncounter, vs: VehicleSpec, a: Anchor, rng: Rng) {
  const def = DATA.vehicle[vs.model];
  let x = a.x, y = a.y, ang = a.angle;
  if (e.def.location === 'construction' && vs.offset) {
    const site = g.city.sites.find((s) => Math.hypot(s.copper.x - a.x, s.copper.y - a.y) < 1);
    if (site) { x = site.truck.x; y = site.truck.y; ang = site.truck.angle; }
  } else if (vs.state === 'block') {
    const i = e.vehicles.filter((v) => v.brain === 'block').length;
    const perp = ang + Math.PI / 2;
    x = a.x + Math.cos(perp) * (i ? 14 : -14) + Math.cos(ang) * (i ? 10 : -10);
    y = a.y + Math.sin(perp) * (i ? 14 : -14) + Math.sin(ang) * (i ? 10 : -10);
    ang = perp + (i ? Math.PI : 0);
  } else if (vs.offset) {
    const p = around(g, a.x, a.y, vs.offset, rng);
    x = p.x; y = p.y;
  }
  const color = rng.pick(def.colors);
  const owner = vs.state === 'block' || vs.model === 'cpd_interceptor' ? 'police' : vs.state === 'ambush' ? 'gang' : 'encounter';
  const v = new Vehicle(def, x, y, ang, color, owner);
  v.enc = e; v.encKey = vs.key; v.focus = !!vs.focus;
  v.locked = vs.state === 'locked' || vs.state === 'prop' || vs.state === 'block' || vs.state === 'parked';
  v.sleep = vs.state !== 'running' && vs.state !== 'ambush' && vs.state !== 'racer';
  v.state = vs.state;
  if (vs.state === 'block') { v.brain = 'block'; v.siren = true; }
  else if (vs.state === 'parked') v.brain = 'parked';
  else if (vs.state === 'ambush') v.brain = 'ambush';
  else if (vs.state === 'racer') v.brain = 'racer';
  g.addVehicle(v);
  e.vehicles.push(v);
}

function archetypeLook(arch: string, e: ActiveEncounter, rng: Rng, faction: string | null): Look {
  const rnd = () => rng.next();
  switch (arch) {
    case 'wealthy': case 'undercover': return randomLook(rnd, 'rich');
    case 'tourist': return randomLook(rnd, 'tourist');
    case 'drunk': return randomLook(rnd, 'drunk');
    case 'gang': case 'lieutenant': case 'boss': {
      const l = gangLook(rnd, DATA.faction[faction!]?.color ?? '#888888');
      if (arch !== 'gang') { l.hat = 'fedora'; l.top = '#1b1c22'; }
      return l;
    }
    case 'police': case 'crooked_cop': return policeLook(rnd);
    case 'guard': return { skin: rng.pick(['#e0ac85', '#a86b47', '#6b3f26']), top: '#59606b', bottom: '#2a2d33', hair: '#1c1410', hat: 'cap', hatColor: '#3a3f48', vest: true };
    case 'thug': { const l = randomLook(rnd); l.top = '#2b2b30'; l.hat = 'beanie'; l.hatColor = '#3a3a3a'; return l; }
    case 'contact': { const l = randomLook(rnd); l.top = '#3a3326'; l.hat = 'fedora'; l.hatColor = '#2a241a'; return l; }
    case 'recruit': { const l = randomLook(rnd); l.top = '#4a4a55'; return l; }
    default: return randomLook(rnd);
  }
  void e;
}

function spawnActors(g: Game, e: ActiveEncounter, spec: ActorSpec, a: Anchor, rng: Rng) {
  const n = Array.isArray(spec.count) ? rng.int(spec.count[0], spec.count[1]) : spec.count ?? 1;
  const faction = spec.faction === 'other' ? e.other : spec.faction === 'owner' ? e.owner : null;
  for (let i = 0; i < n; i++) spawnActor(g, e, spec, a, rng, faction, i);
}

export function spawnActor(g: Game, e: ActiveEncounter, spec: ActorSpec, a: { x: number; y: number; angle: number }, rng: Rng, faction: string | null, i = 0): Character {
  const arch = spec.archetype;
  const kind = arch === 'gang' || arch === 'lieutenant' || arch === 'boss' ? 'gang' : arch === 'police' ? 'police' : 'actor';
  let pos = { x: a.x, y: a.y };
  const nx = Math.cos(a.angle), ny = Math.sin(a.angle);
  if (e.def.location === 'door' || e.building) {
    const out = 18 + (spec.offset ? 6 : 0);
    const side = (i % 2 ? 1 : -1) * ((spec.offset ?? 0) * 0.5 + Math.floor(i / 2) * 14);
    pos = { x: a.x + nx * out - ny * side, y: a.y + ny * out + nx * side };
    if (!walkable(g, pos.x, pos.y)) pos = around(g, a.x + nx * 18, a.y + ny * 18, 12 + i * 6, rng);
  } else if (spec.offset || i > 0) {
    pos = around(g, a.x, a.y, (spec.offset ?? 0) + i * 12 + (i ? 10 : 0), rng);
  }
  const c = new Character(kind, arch, pos.x, pos.y, archetypeLook(arch, e, rng, faction));
  c.enc = e; c.encKey = spec.key; c.focus = !!spec.focus; c.behavior = spec.behavior;
  c.brain = 'actor'; c.state = 'idle';
  c.home = { x: pos.x, y: pos.y };
  c.faction = faction;
  c.facing = a.angle;
  const riv = g.rivalMult();
  switch (arch) {
    case 'gang': {
      const f = DATA.faction[faction!];
      const pool = f.memberWeapons[Math.min(tierIndex(g.career.player.rep), f.memberWeapons.length - 1)];
      c.weapon = spec.weapon ?? rng.pick(pool); c.hp = c.maxHp = Math.round(70 * riv); c.run = 145; break;
    }
    case 'lieutenant': c.weapon = spec.weapon ?? (tierIndex(g.career.player.rep) >= 1 ? 'pistol' : 'bat'); c.hp = c.maxHp = Math.round(120 * riv); c.run = 140; break;
    case 'boss': {
      const f = DATA.faction[faction!];
      c.weapon = f.boss.weapon; c.hp = c.maxHp = Math.round(f.boss.hp * riv); c.r = 8.5; c.name = f.boss.name; c.run = 135; c.armor = c.maxArmor = 30; break;
    }
    case 'thug': c.weapon = spec.weapon ?? 'bat'; c.hp = c.maxHp = Math.round(70 * riv); c.run = 140; break;
    case 'guard': c.weapon = spec.weapon ?? 'pistol'; c.hp = c.maxHp = 80; c.armor = c.maxArmor = 20; c.run = 140; break;
    case 'police': c.weapon = g.wanted.level > 0 ? DATA.heat.wanted[g.wanted.level - 1].weapon : 'baton'; c.hp = c.maxHp = 60; c.run = 150; break;
    case 'recruit': c.weapon = 'fists'; c.hp = c.maxHp = 90; c.run = 150; c.name = spec.role ? DATA.role[spec.role].name : 'Recruit'; break;
    case 'civilian': case 'wealthy': case 'tourist': case 'drunk': c.hp = c.maxHp = 50; c.run = 150; break;
    default: c.hp = c.maxHp = 60; c.run = 140;
  }
  c.walk = arch === 'drunk' ? 38 : 50;
  c.mag = weaponStats(c).magazine;
  // riders of an ambush / racer car
  const car = e.vehicles.find((v) => (v.state === 'ambush' && kind === 'gang') || (v.state === 'racer' && spec.behavior === 'racer'));
  if (car && car.seatsFree > 0) {
    c.vehicle = car;
    if (!car.driver) car.driver = c; else car.riders.push(c);
  }
  if (spec.behavior === 'patrol' && i === 0) {
    const T = g.city.T;
    initWalker(g, c, Math.floor(c.x / T), Math.floor(c.y / T));
  }
  g.addChar(c);
  e.actors.push(c);
  return c;
}

/** Spawn the `spawn` actors of an approach or stage. */
export function spawnFor(g: Game, e: ActiveEncounter, specs: ActorSpec[] | undefined) {
  if (!specs?.length) return;
  const rng = g.stream('spawn', e.uid, e.actors.length);
  const nx = e.building ? [-Math.PI / 2, 0, Math.PI / 2, Math.PI][e.building.door.dir] : 0;
  for (const s of specs) spawnActors(g, e, s, { x: e.x, y: e.y, angle: nx }, rng);
}

/** The point an encounter is interacted with: its focus actor, vehicle or prop, else the anchor. */
export function focusOf(e: ActiveEncounter): { x: number; y: number } {
  const a = e.actors.find((c) => c.focus && !c.despawn && c.enc === e);
  if (a) return a;
  const v = e.vehicles.find((x) => x.focus && !x.despawn);
  if (v) return v;
  const p = e.props.find((x) => x.focus);
  if (p) return p;
  return e;
}

/** Combatant actors of an encounter for a combat target selector. */
export function combatTargets(e: ActiveEncounter, target: 'all' | 'focus' | 'boss' | 'other' | 'debtor' | undefined): Character[] {
  const live = e.actors.filter((c) => !c.despawn && c.enc === e);
  switch (target) {
    case 'focus': return live.filter((c) => c.focus);
    case 'boss': return live.filter((c) => c.archetype === 'boss');
    case 'other': return live.filter((c) => c.faction && c.faction === e.other);
    case 'debtor': return live.filter((c) => c.behavior === 'debtor');
    default: return live.filter((c) => COMBATANTS.has(c.archetype));
  }
}

/** Make actors hostile to the player (red ring). */
export function makeHostile(g: Game, list: Character[]) {
  for (const c of list) {
    if (c.isDown) continue;
    c.hostile = true; c.ring = '#ff3b3b';
    c.target = g.player; c.alert = 1.2;
  }
}

/** The encounter is finished: release actors back into the city, leave vehicles behind. */
export function endEncounter(g: Game, e: ActiveEncounter, leave = false) {
  e.status = 'over';
  for (const c of e.actors) {
    if (c.despawn || c.enc !== e) continue;
    if (c.vehicle && c.vehicle.enc === e && c.vehicle.brain !== 'ambush') continue;
    c.enc = null; c.focus = false;
    if (c.kind === 'gang') { c.brain = 'gang'; c.state = 'hang'; }
    else if (c.kind === 'police') { c.brain = 'cop'; c.state = 'patrol'; c.dispatched = true; }
    else if (c.hostile) { c.brain = 'brawler'; }
    else { c.brain = 'leave'; }
    if (leave) c.brain = c.kind === 'gang' && !c.hostile ? 'leave' : c.brain;
  }
  for (const v of e.vehicles) {
    if (v.driver && v.driver.enc === e) continue;
    v.enc = null; v.focus = false;
    if (v.state === 'running' || v.state === 'locked') v.ambient = true;
  }
}

// ------------------------------------------------------------------ fixed encounters

export function isMainBank(g: Game, b: Building): boolean {
  return b.kind === 'bank' && g.city.districts[b.district].style === 'financial';
}

/** Fixed encounters available at a building's door right now. */
export function fixedAt(g: Game, b: Building): EncounterDef[] {
  const out: EncounterDef[] = [];
  const cd = g.career.cooldowns[String(b.id)] ?? 0;
  for (const def of DATA.encounters.encounters) {
    if (def.kind !== 'fixed' || !def.doors?.includes(b.kind)) continue;
    if (def.mainBankOnly && !isMainBank(g, b)) continue;
    if (cd > g.career.night) continue;
    const owner = b.faction ?? aliveFaction(g, g.city.districts[b.district].faction);
    if (!encounterEligible(g, def, b.district, owner, null, b)) continue;
    out.push(def);
  }
  return out;
}

/** Create (or reuse) the live encounter for a fixed encounter at a building. */
export function openFixed(g: Game, def: EncounterDef, b: Building): ActiveEncounter {
  const live = g.encounters.find((e) => e.fixed && e.building === b && e.def === def && e.status !== 'over');
  if (live) return live;
  const owner = b.faction ?? aliveFaction(g, g.city.districts[b.district].faction);
  const e: ActiveEncounter = {
    uid: uid++, def, x: b.door.x, y: b.door.y, district: b.district, owner, other: null, building: b,
    actors: [], vehicles: [], props: [], age: 0, status: 'idle', detected: null, noticed: true, pinged: 0, fixed: true, data: {},
  };
  g.encounters.push(e);
  return e;
}

// ------------------------------------------------------------------ actor behaviour

export function updateActors(g: Game, dt: number) {
  const p = g.player;
  for (const e of g.encounters) {
    if (e.status === 'over') continue;
    // notice and sting detection
    const f = focusOf(e);
    const lookout = !!partyRole(encRuleCtx(g, e.district, e.owner, e.other, e.building), 'lookout');
    const notice = D.noticeRadius * (lookout ? DATA.role.lookout.mods.noticeMult ?? 1 : 1);
    if (!e.noticed && Math.hypot(f.x - p.x, f.y - p.y) < notice) {
      e.noticed = true;
      if (e.def.detect && e.detected === null) {
        if (lookout) e.detected = true;
        else {
          const ctx = encRuleCtx(g, e.district, e.owner, e.other, e.building);
          e.detected = g.stream('detect', e.uid).chance(checkChance(checkSkill(ctx, e.def.detect.attr), e.def.detect.dc));
        }
        if (e.detected) g.toast(lookout ? 'Your Lookout spots a plainclothes cop.' : 'Something about that mark is off — a cop?', 'info');
      }
    }
    if (e.def.special === 'checkpoint') checkpoint(g, e);
    if (e.def.special === 'snitch') snitch(g, e, dt);
    if (e.def.special === 'ambush') ambushCar(g, e, dt);
  }
  for (const c of g.chars) {
    if (c.despawn) continue;
    if (c.brain === 'actor') thinkActor(g, c, dt);
    else if (c.brain === 'leave') leave(g, c);
    else if (c.brain === 'brawler') brawler(g, c, dt);
  }
}

function leave(g: Game, c: Character) {
  if (c.vehicle) return;
  if (c.isDown) { c.vx = 0; c.vy = 0; return; }
  const p = g.player;
  const dx = c.x - p.x, dy = c.y - p.y, l = Math.hypot(dx, dy) || 1;
  let ax = dx / l, ay = dy / l;
  if (!walkable(g, c.x + ax * 16, c.y + ay * 16)) { const s = c.id % 2 ? 1 : -1; [ax, ay] = [-ay * s, ax * s]; }
  c.vx = ax * c.walk; c.vy = ay * c.walk; c.facing = Math.atan2(ay, ax);
  if (l > 650 && !g.cam.visible(c.x, c.y, 40)) c.despawn = true;
}

function brawler(g: Game, c: Character, dt: number) {
  if (c.vehicle || c.isDown) { c.vx = 0; c.vy = 0; return; }
  if (c.stun > 0) { c.vx *= 0.85; c.vy *= 0.85; return; }
  const t = c.target && !c.target.isDown && !c.target.despawn ? c.target : g.player.isDown ? null : g.player;
  if (!t || Math.hypot(t.x - c.x, t.y - c.y) > 600) { c.brain = 'leave'; return; }
  fight(g, c, t, dt);
}

function thinkActor(g: Game, c: Character, dt: number) {
  if (c.speechT > 0) c.speechT -= dt;
  if (c.alert > 0) c.alert -= dt;
  if (c.vehicle) return;
  if (c.isDown) { c.vx = 0; c.vy = 0; return; }
  if (c.stun > 0) { c.vx *= 0.85; c.vy *= 0.85; return; }
  const e = c.enc as ActiveEncounter;
  const p = g.player;
  if (c.state === 'recovered') c.state = 'idle';
  // fighting
  if (c.target && (c.target.isDown || c.target.despawn)) c.target = null;
  if (c.hostile && !c.target && !p.isDown) c.target = p;
  if (c.target && (c.hostile || c.behavior === 'brawl')) { fight(g, c, c.target, dt); return; }
  if (c.state === 'flee' || c.state === 'chased') {
    const dx = c.x - p.x, dy = c.y - p.y, l = Math.hypot(dx, dy) || 1;
    let ax = dx / l, ay = dy / l;
    if (!walkable(g, c.x + ax * 18, c.y + ay * 18)) {
      const s = c.id % 2 ? 1 : -1; [ax, ay] = [-ay * s, ax * s];
      if (!walkable(g, c.x + ax * 18, c.y + ay * 18)) { ax = -ax; ay = -ay; }
    }
    const sp = c.state === 'chased' ? 150 : c.run;
    c.vx = ax * sp; c.vy = ay * sp; c.facing = Math.atan2(ay, ax);
    return;
  }
  switch (c.behavior) {
    case 'wander': case 'stagger': {
      const h = c.home ?? c;
      c.t -= dt;
      if (c.t <= 0 || Math.hypot(c.gx - c.x, c.gy - c.y) < 6) {
        c.t = 2 + Math.random() * 3;
        for (let k = 0; k < 6; k++) {
          const gx = h.x + (Math.random() - 0.5) * 160, gy = h.y + (Math.random() - 0.5) * 160;
          if (walkable(g, gx, gy) && g.los(c.x, c.y, gx, gy)) { c.gx = gx; c.gy = gy; break; }
        }
      }
      const d = Math.hypot(c.gx - c.x, c.gy - c.y);
      if (d > 6) {
        const sway = c.behavior === 'stagger' ? Math.sin(g.realTime * 3 + c.id) * 0.6 : 0;
        const ux = (c.gx - c.x) / d, uy = (c.gy - c.y) / d;
        c.vx = (ux - uy * sway) * c.walk * 0.8; c.vy = (uy + ux * sway) * c.walk * 0.8;
        c.facing = Math.atan2(c.vy, c.vx);
      } else { c.vx = 0; c.vy = 0; }
      return;
    }
    case 'patrol': {
      const lead = e.actors.find((a) => a.behavior === 'patrol' && !a.isDown && !a.despawn && a.enc === e);
      if (lead === c) walk(g, c, dt);
      else if (lead) {
        const d = Math.hypot(lead.x - c.x, lead.y - c.y);
        if (d > 16) { c.vx = ((lead.x - c.x) / d) * (d > 50 ? c.run : c.walk + 10); c.vy = ((lead.y - c.y) / d) * (d > 50 ? c.run : c.walk + 10); c.facing = Math.atan2(c.vy, c.vx); }
        else { c.vx = 0; c.vy = 0; }
      }
      return;
    }
    case 'snitch': return; // moved by snitch()
    case 'wave':
      c.vx = 0; c.vy = 0;
      if (Math.hypot(p.x - c.x, p.y - c.y) < 220 && c.speechT <= 0 && Math.random() < dt * 0.5) c.say('Need a driver!');
      c.facing = Math.atan2(p.y - c.y, p.x - c.x);
      return;
    default: {
      // idle / guard / debtor / checkpoint / recruit: hold position, face the player when close
      const h = c.home ?? c;
      const d = Math.hypot(h.x - c.x, h.y - c.y);
      if (d > 6) { c.vx = ((h.x - c.x) / d) * c.walk; c.vy = ((h.y - c.y) / d) * c.walk; c.facing = Math.atan2(c.vy, c.vx); }
      else { c.vx = 0; c.vy = 0; if (Math.hypot(p.x - c.x, p.y - c.y) < 110) c.facing = Math.atan2(p.y - c.y, p.x - c.x); }
    }
  }
}

function checkpoint(g: Game, e: ActiveEncounter) {
  if (e.data.flagged || g.wavedThrough) return;
  const p = g.player;
  if (Math.hypot(p.x - e.x, p.y - e.y) > 150) return;
  const cops = e.actors.filter((c) => !c.isDown && !c.despawn && c.enc === e);
  if (!cops.length) return;
  if (!(g.wanted.level > 0 || p.vehicle?.hot)) return;
  if (!cops.some((c) => g.los(c.x, c.y, p.x, p.y))) return;
  e.data.flagged = true;
  const f = e.def.failure ?? { text: 'Checkpoint', wanted: 2 };
  setWanted(g, Math.max(g.wanted.level, f.wanted ?? 0), f.text);
  makeHostile(g, cops);
}

function snitch(g: Game, e: ActiveEncounter, dt: number) {
  const s = e.actors.find((c) => c.behavior === 'snitch' && c.enc === e);
  if (!s || s.despawn) { endEncounter(g, e); return; }
  if (s.isDown || s.state === 'flee') return;
  const field = e.data.flow, dest = e.data.dest;
  if (!field || !dest) return;
  const sp = s.state === 'bolt' ? 125 : 62;
  const n = field.next(s.x, s.y);
  const tx = n ? n.x : dest.x, ty = n ? n.y : dest.y;
  const dx = tx - s.x, dy = ty - s.y, l = Math.hypot(dx, dy) || 1;
  s.vx = (dx / l) * sp; s.vy = (dy / l) * sp; s.facing = Math.atan2(dy, dx);
  if (Math.hypot(dest.x - s.x, dest.y - s.y) < 40) {
    if (e.def.failure) g.applyOutcome(e.def.failure, { kind: 'encounter', enc: e, person: s, vehicle: null, x: s.x, y: s.y, district: e.district, building: null }, e.def.category, false);
    s.despawn = true;
    endEncounter(g, e);
  }
  void dt;
}

/** The ambush car drives at the player; the hitters jump out close by. */
function ambushCar(g: Game, e: ActiveEncounter, dt: number) {
  const v = e.vehicles.find((x) => x.brain === 'ambush');
  if (!v) return;
  const p = g.player;
  const d = Math.hypot(p.x - v.x, p.y - v.y);
  if (!v.driver || v.wrecked || d < 130 || v.t > 25) {
    // everyone out and at them
    const people = [v.driver, ...v.riders].filter((c): c is Character => !!c);
    v.driver = null; v.riders = [];
    people.forEach((c, i) => {
      c.vehicle = null;
      const a = v.angle + Math.PI / 2 * (i % 2 ? 1 : -1);
      const px = v.x + Math.cos(a) * (v.def.width / 2 + 9), py = v.y + Math.sin(a) * (v.def.width / 2 + 9);
      if (walkable(g, px, py)) { c.x = px; c.y = py; } else { c.x = v.x; c.y = v.y; }
    });
    makeHostile(g, people);
    v.brain = 'parked'; v.input.throttle = 0; v.input.brake = 1;
    v.enc = null;
    return;
  }
  v.t += dt;
  // route along roads until close, then straight at the player
  if (d > 300) {
    v.t2 -= dt;
    if (v.t2 <= 0 || !v.path.length) {
      v.t2 = 1.5;
      const a = g.city.nodes.reduce((b, n) => ((n.x - v.x) ** 2 + (n.y - v.y) ** 2 < (b.x - v.x) ** 2 + (b.y - v.y) ** 2 ? n : b));
      const t = g.city.nodes.reduce((b, n) => ((n.x - p.x) ** 2 + (n.y - p.y) ** 2 < (b.x - p.x) ** 2 + (b.y - p.y) ** 2 ? n : b));
      v.path = roadPath(g.city, a.id, t.id) ?? [];
    }
    while (v.path.length && Math.hypot(g.city.nodes[v.path[0]].x - v.x, g.city.nodes[v.path[0]].y - v.y) < 46) v.path.shift();
    const n = v.path.length ? g.city.nodes[v.path[0]] : p;
    steerTo(v, n.x, n.y, 220);
  } else steerTo(v, p.x, p.y, 160);
  v.input.steer = Math.max(-1, Math.min(1, v.input.steer + whiskers(g, v) * 0.6));
  unstick(v, dt, true);
}

/** Lookout Scan: ping encounters within a radius. */
export function pingEncounters(g: Game, x: number, y: number, r: number, secs: number) {
  for (const e of g.encounters) {
    if (e.status === 'over') continue;
    const f = focusOf(e);
    if (Math.hypot(f.x - x, f.y - y) < r) { e.pinged = secs; e.noticed = true; }
  }
}

export function districtHeatTier(g: Game, district: number) {
  return districtTier(g.career.districts[g.city.districts[district].id].heat);
}

export { TILE };
