// Night clock, darkness, dawn, Pinched / Lights Out and the safehouse (GDD B.2, B.8, B.16).
import { DATA } from '../data';
import type { Game } from '../game/game';
import { clamp, lerp } from '../core/math';
import { partyMembers, playerMaxHp, upgrade } from '../game/career';
import { addDistrictHeat, clearWanted } from './heat';
import { computeDawn, type NightReport } from './report';
import { syncGarage } from './safehouse';
import { newNightLog } from '../game/session';

const N = DATA.progression.night;

export function darknessAt(minutes: number): number {
  const pts = N.darkness;
  if (minutes <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (minutes <= pts[i][0]) {
      const [m0, d0] = pts[i - 1], [m1, d1] = pts[i];
      return lerp(d0, d1, (minutes - m0) / (m1 - m0));
    }
  }
  return pts[pts.length - 1][1];
}

/** Minutes in a night (21:00 → 05:00). */
export const NIGHT_MINUTES = ((N.endHour + 24 - N.startHour) % 24) * 60;

export interface NightFlags { warned: boolean; overtime: boolean; ending: boolean }

export function updateNight(g: Game, dt: number) {
  g.time += dt;
  const m = g.minutes;
  g.lighting.darkness = darknessAt(m);
  if (!g.nightFlags.warned && m >= NIGHT_MINUTES - N.dawnWarningMinutes) {
    g.nightFlags.warned = true;
    g.toast('Dawn is coming — get to a safehouse or lie low.', 'info');
    g.banner('04:30', 'Dawn is coming');
  }
  if (m >= NIGHT_MINUTES && !g.nightFlags.ending) {
    if (g.wanted.level > 0) {
      if (!g.nightFlags.overtime) { g.nightFlags.overtime = true; g.toast('OVERTIME — lose the cops to end the night.', 'heat'); }
    } else if (!g.modalOpen()) {
      endNightBy(g, 'dawn');
    }
  }
}

/**
 * End the night (dawn or "call it a night" at a safehouse), or handle an arrest (which only costs time).
 * 'pinched' and 'lightsOut' do not end the night: the player is released/wakes an hour later.
 */
export function endNightBy(g: Game, reason: 'dawn' | 'safehouse' | 'pinched' | 'lightsOut') {
  if (reason === 'pinched') return pinched(g);
  if (reason === 'lightsOut') return lightsOut(g);
  if (g.nightFlags.ending) return;
  g.nightFlags.ending = true;
  // party crew still standing come home; anyone downed is injured
  finishPartyForNight(g);
  g.career.player.hp = Math.max(1, Math.round(g.player.hp));
  g.career.player.armor = Math.round(g.player.armor);
  stashPlayerMag(g);
  syncGarage(g);
  const report: NightReport = computeDawn(g.career, g.log, g.stream('dawn'));
  // the night's cash is banked now: start a clean log so day-phase spending cannot draw on it twice
  g.log = newNightLog();
  g.lastReport = report;
  g.paused = true;
  g.onNightEnd?.(report, reason);
}

/** Put the loaded magazine back into the reserve so ammo survives between nights. */
export function stashPlayerMag(g: Game) {
  const w = DATA.weapon[g.player.weapon];
  if (w?.ammo && g.player.mag > 0) {
    g.career.player.ammo[w.ammo] = (g.career.player.ammo[w.ammo] ?? 0) + g.player.mag;
    g.player.mag = 0;
  }
}

function finishPartyForNight(g: Game) {
  for (const c of g.party) {
    const m = g.career.crew.find((x) => x.id === c.crewId);
    if (!m) continue;
    if (c.isDown && m.status === 'ready') injure(g, m.id);
  }
}

export function injure(g: Game, crewId: string) {
  const m = g.career.crew.find((x) => x.id === crewId);
  if (!m || m.status !== 'ready') return;
  m.status = 'injured';
  let nights = DATA.heat.lightsOut.crewInjuredNights;
  for (const t of m.traits) nights -= DATA.trait[t]?.mods.injuryMinus ?? 0;
  m.nights = Math.max(1, nights);
  m.loyalty = clamp(m.loyalty + DATA.crew.loyalty.injured * (m.traits.includes('loyal') ? 0.5 : 1), 0, 100);
  if (!g.log.injured.includes(m.id)) g.log.injured.push(m.id);
}

function jail(g: Game, crewId: string) {
  const m = g.career.crew.find((x) => x.id === crewId);
  if (!m || m.status === 'jailed') return;
  m.status = 'jailed';
  m.nights = Math.max(1, DATA.heat.pinched.jailNights - (upgrade(g.career, 'lawyer') ? 1 : 0));
  m.loyalty = clamp(m.loyalty + DATA.crew.loyalty.jailed * (m.traits.includes('loyal') ? 0.5 : 1), 0, 100);
  if (!g.log.jailed.includes(m.id)) g.log.jailed.push(m.id);
}

export interface Setback { kind: 'pinched' | 'lightsOut'; lost: number; fee: number; jailed: string[]; injured: string[]; where: string; heatRelief: number }

function pinched(g: Game) {
  if (g.setback) return;
  const P = DATA.heat.pinched;
  const c = g.career;
  const lost = g.log.carried;
  g.log.carried = 0;
  let fee = Math.max(P.minFee, Math.round(c.player.banked * P.bankedFeePct));
  if (upgrade(c, 'lawyer')) fee = Math.round(fee * 0.5);
  fee = Math.min(fee, c.player.banked);
  c.player.banked -= fee;
  const jailed: string[] = [];
  for (const m of partyMembers(c)) { jail(g, m.id); jailed.push(m.name); }
  const dist = g.districtDef(g.player.x, g.player.y);
  addDistrictHeat(g, dist.id, P.heatRelief);
  c.stats.pinched++;
  g.log.pinched = true;
  g.log.headlines.push(`Police make an arrest in ${dist.name}.`);
  // released at a precinct one hour later
  const station = nearestBuilding(g, 'police');
  g.setback = { kind: 'pinched', lost, fee, jailed, injured: [], where: station?.name ?? 'the precinct', heatRelief: P.heatRelief };
  despawnParty(g);
  clearWanted(g, 'Released.');
  g.wanted.level = 0;
  if (station) g.placePlayerAtDoor(station);
  g.player.down = 0; g.player.stun = 0;
  g.player.hp = Math.max(g.player.hp, Math.round(playerMaxHp(c) * P.releaseHealthPct));
  advanceHours(g, P.hours);
  g.paused = true;
  g.onSetback?.(g.setback);
}

function lightsOut(g: Game) {
  if (g.setback) return;
  const LO = DATA.heat.lightsOut;
  const c = g.career;
  const lost = Math.round(g.log.carried * LO.carriedLossPct);
  g.log.carried -= lost;
  const injured: string[] = [];
  for (const ch of g.party) {
    if (ch.isDown && ch.crewId) {
      const m = c.crew.find((x) => x.id === ch.crewId);
      if (m) { injure(g, m.id); injured.push(m.name); }
    }
  }
  c.stats.lightsOut++;
  g.log.lightsOut = true;
  const clinic = nearestBuilding(g, 'clinic');
  g.setback = { kind: 'lightsOut', lost, fee: 0, jailed: [], injured, where: clinic?.name ?? 'a clinic', heatRelief: 0 };
  clearWanted(g, 'You came to.');
  g.wanted.level = 0;
  despawnParty(g, true);
  if (clinic) g.placePlayerAtDoor(clinic);
  g.player.down = 0; g.player.stun = 0;
  g.player.hp = Math.round(playerMaxHp(c) * LO.wakeHealthPct);
  advanceHours(g, LO.hours);
  g.paused = true;
  g.onSetback?.(g.setback);
}

function despawnParty(g: Game, keepStanding = false) {
  for (const ch of g.party) {
    if (keepStanding && !ch.isDown) continue;
    if (ch.vehicle) g.exitVehicle(ch);
    ch.despawn = true;
  }
  g.party = g.party.filter((c) => !c.despawn);
}

export function advanceHours(g: Game, hours: number) {
  g.time += (hours * 60 * N.lengthSeconds) / NIGHT_MINUTES;
}

function nearestBuilding(g: Game, kind: string) {
  let best = null as null | (typeof g.city.buildings)[number], bd = Infinity;
  for (const b of g.city.buildings) {
    if (b.kind !== kind) continue;
    const d = (b.door.x - g.player.x) ** 2 + (b.door.y - g.player.y) ** 2;
    if (d < bd) { bd = d; best = b; }
  }
  return best;
}

/** Safehouse visit: bank carried cash. */
export function bankCarried(g: Game): number {
  const amt = g.log.carried;
  if (amt <= 0) return 0;
  g.career.player.banked += amt;
  g.log.bankedTonight += amt;
  g.log.carried = 0;
  g.toast(`Banked $${amt.toLocaleString()}.`, 'cash');
  g.sound('cash');
  return amt;
}

/** Rest in a safehouse: full heal, one game hour passes. */
export function restInSafehouse(g: Game) {
  g.player.hp = g.player.maxHp;
  for (const c of g.party) if (!c.isDown) c.hp = c.maxHp;
  advanceHours(g, DATA.progression.safehouseRestHours);
  g.toast('You patch up and rest for an hour.', 'good');
}
