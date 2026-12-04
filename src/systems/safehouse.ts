// Safehouse management (GDD B.12, B.14, B.16): party, assignments, bail, dismissals, customization, upgrades,
// attribute points, the garage and mid-night saves. The safehouse screens call only these functions.
import { DATA } from '../data';
import type { AttrId } from '../data';
import type { Game } from '../game/game';
import type { Career, CrewMember } from '../game/career';
import { partyMembers, partySize, upgrade } from '../game/career';
import type { Building } from '../world/city';
import type { Vehicle } from '../entities/vehicle';
import { costMult } from './rules';
import { spend, wallet } from './economy';
import { equipWeapon, applyOutfit } from '../game/player';

export type Assignment = CrewMember['assignment'];

// ------------------------------------------------------------------ party

/** Why this member cannot join the party right now (null when they can). */
export function partyBlocked(c: Career, m: CrewMember): string | null {
  if (c.party.includes(m.id)) return null;
  if (m.status === 'injured') return `Injured (${m.nights} night${m.nights > 1 ? 's' : ''})`;
  if (m.status === 'jailed') return `In jail (${m.nights} night${m.nights > 1 ? 's' : ''})`;
  if (partyMembers(c).length >= partySize(c)) return `Party full (${partySize(c)} at this tier)`;
  return null;
}

/** Add or remove a member from the party. Returns false when blocked. */
export function toggleParty(c: Career, id: string): boolean {
  const m = c.crew.find((x) => x.id === id);
  if (!m) return false;
  if (c.party.includes(id)) { c.party = c.party.filter((x) => x !== id); return true; }
  if (partyBlocked(c, m)) return false;
  // drop stale entries (injured or jailed members still listed) before adding
  c.party = c.party.filter((x) => c.crew.some((y) => y.id === x && y.status === 'ready'));
  c.party.push(id);
  return true;
}

export function setAssignment(c: Career, id: string, a: Assignment) {
  const m = c.crew.find((x) => x.id === id);
  if (m && DATA.crew.assignments.some((x) => x.id === a)) m.assignment = a;
}

// ------------------------------------------------------------------ bail and dismissal

/** Bail for a jailed member: $200 × nights left, with the Face / Velvet Hand cost reductions. */
export function bailCost(c: Career, m: CrewMember): number {
  if (m.status !== 'jailed') return 0;
  return Math.round(DATA.crew.status.bailPerNight * m.nights * costMult({ career: c, party: partyMembers(c) }));
}

export function bail(g: Game, id: string): boolean {
  const m = g.career.crew.find((x) => x.id === id);
  if (!m || m.status !== 'jailed') return false;
  if (!spend(g, bailCost(g.career, m), `Bail for ${m.name}`)) return false;
  m.status = 'ready'; m.nights = 0;
  g.toast(`${m.name} is out on bail.`, 'good');
  g.sound('cash');
  return true;
}

export function dismiss(g: Game, id: string): boolean {
  const c = g.career;
  const m = c.crew.find((x) => x.id === id);
  if (!m) return false;
  c.crew = c.crew.filter((x) => x.id !== id);
  c.party = c.party.filter((x) => x !== id);
  g.toast(`${m.name} "${m.nick}" is no longer with ${c.gang.name}.`, 'info');
  return true;
}

// ------------------------------------------------------------------ customization

const HEX = /^#[0-9a-f]{6}$/i;

export function renameMember(c: Career, id: string, name: string, nick: string) {
  const m = c.crew.find((x) => x.id === id);
  if (!m) return;
  const n = name.trim().slice(0, 24), k = nick.trim().slice(0, 16);
  if (n) m.name = n;
  if (k) m.nick = k;
}

export function setLook(c: Career, id: string, look: { jacket?: string; hat?: string }) {
  const m = c.crew.find((x) => x.id === id);
  if (!m) return;
  if (look.jacket && HEX.test(look.jacket)) m.look.jacket = look.jacket;
  if (look.hat && DATA.crew.appearance.hats.includes(look.hat)) m.look.hat = look.hat;
}

/** Crew carry any weapon type the gang owns (GDD B.12: "weapon from your stash"). */
export function giveWeapon(c: Career, id: string, weapon: string): boolean {
  const m = c.crew.find((x) => x.id === id);
  if (!m || !DATA.weapon[weapon]) return false;
  if (weapon !== 'fists' && !c.player.weapons.includes(weapon)) return false;
  m.weapon = weapon;
  return true;
}

export function setGang(c: Career, name: string, color: string) {
  const n = name.trim().slice(0, 28);
  if (n) c.gang.name = n;
  if (HEX.test(color)) c.gang.color = color;
}

/**
 * Apply crew and gang changes to the people already on the street (mid-night): names, looks, weapons and gang
 * colour. Safe to call in the day phase too (there is nobody on the street then).
 */
export function refreshLooks(g: Game) {
  const c = g.career;
  for (const ch of g.party) {
    const m = c.crew.find((x) => x.id === ch.crewId);
    if (!m) continue;
    ch.name = m.nick;
    ch.look.top = m.look.jacket;
    ch.look.hat = (m.look.hat as typeof ch.look.hat) ?? 'none';
    ch.look.hatColor = c.gang.color;
    if (ch.weapon !== m.weapon) { ch.weapon = m.weapon || 'fists'; ch.mag = DATA.weapon[ch.weapon]?.magazine ?? 0; ch.reloadT = 0; }
  }
  if (g.player && g.mode === 'play') applyOutfit(g);
}

// ------------------------------------------------------------------ stash

/** Equip a weapon. On the street this swaps the loaded magazine back into the reserve. */
export function equip(g: Game, live: boolean, id: string) {
  const c = g.career;
  if (!c.player.weapons.includes(id)) return;
  if (live) equipWeapon(g, id);
  else c.player.equipped = id;
}

export function wearOutfit(g: Game, live: boolean, id: string) {
  const c = g.career;
  if (!c.player.outfits.includes(id)) return;
  c.player.outfit = id;
  if (live) applyOutfit(g);
}

// ------------------------------------------------------------------ upgrades

export function upgradeBlocked(g: Game, id: string): string | null {
  const u = DATA.upgrade[id];
  if (!u) return 'Unknown';
  if (upgrade(g.career, id)) return 'Owned';
  if (u.requires && !upgrade(g.career, u.requires)) return `Needs ${DATA.upgrade[u.requires].name}`;
  if (wallet(g) < u.cost) return 'Not enough cash';
  return null;
}

export function buyUpgrade(g: Game, id: string): boolean {
  const blocked = upgradeBlocked(g, id);
  if (blocked) { g.toast(blocked, 'bad'); return false; }
  const u = DATA.upgrade[id];
  if (!spend(g, u.cost, u.name)) return false;
  g.career.upgrades.push(id);
  g.toast(`${u.name}: ${u.effect}.`, 'good');
  g.sound('cash');
  return true;
}

// ------------------------------------------------------------------ attribute points

export function spendPoint(c: Career, a: AttrId): boolean {
  if (c.player.points <= 0) return false;
  if (c.player.attrs[a] >= DATA.progression.attributeMax) return false;
  c.player.attrs[a]++;
  c.player.points--;
  // Brawn raises max health: the new points arrive healed
  if (a === 'brawn') c.player.hp += DATA.progression.attributeEffects.brawnHp;
  return true;
}

// ------------------------------------------------------------------ garage

/** The car the player can store: the last one they drove, parked near this door. */
export function garageCandidate(g: Game, b: Building): { car: Vehicle | null; reason: string | null } {
  if (!upgrade(g.career, 'garage')) return { car: null, reason: 'Buy the Garage upgrade to keep a car.' };
  const v = g.lastCar;
  if (!v || v.despawn || v.owner !== 'player') return { car: null, reason: 'Park a car outside first.' };
  if (Math.hypot(v.x - b.door.x, v.y - b.door.y) > 260) return { car: null, reason: 'Park it closer to the door.' };
  if (v.wrecked) return { car: null, reason: 'That car is wrecked.' };
  if (v.def.choppable === false) return { car: null, reason: 'Police and armored vehicles draw too much attention.' };
  if (v.hot) return { car: null, reason: 'It’s hot — get it resprayed first.' };
  if (v.garage) return { car: null, reason: 'That one is already your garage car.' };
  return { car: v, reason: null };
}

/** Make the car parked outside the gang's garage car: it waits outside the safehouse at the start of each night. */
export function storeInGarage(g: Game, b: Building): boolean {
  const { car, reason } = garageCandidate(g, b);
  if (!car) { if (reason) g.toast(reason, 'bad'); return false; }
  for (const v of g.vehicles) if (v.garage) v.garage = false;
  car.garage = true; car.locked = false;
  g.career.garage = { model: car.def.id, color: car.color, hp: Math.round(car.hp) };
  g.toast(`The ${car.def.name} is your garage car now.`, 'good');
  return true;
}

/** Keep the stored record in step with the garage car on the street (paint and condition). */
export function syncGarage(g: Game) {
  if (!g.career.garage) return;
  const v = g.vehicles.find((x) => x.garage && !x.despawn && !x.wrecked);
  if (!v) return;
  g.career.garage = { model: v.def.id, color: v.color, hp: Math.max(1, Math.round(v.hp)) };
}

// ------------------------------------------------------------------ mid-night save

/**
 * A copy of the career to save mid-night in a safehouse: resumes at this safehouse and time with the carried
 * cash. The loaded magazine is counted back into the ammo reserve; health and armor are taken from the street.
 */
export function midNightSnapshot(g: Game, b: Building): Career {
  syncGarage(g);
  const c = JSON.parse(JSON.stringify(g.career)) as Career;
  const w = DATA.weapon[g.player.weapon];
  if (w?.ammo && g.player.mag > 0) c.player.ammo[w.ammo] = (c.player.ammo[w.ammo] ?? 0) + g.player.mag;
  c.player.armor = Math.round(g.player.armor);
  c.player.hp = Math.max(1, Math.round(g.player.hp));
  c.resume = { time: g.time, carried: g.log.carried, safehouse: b.id, hp: c.player.hp };
  return c;
}
