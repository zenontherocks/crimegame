// Dawn: wages, loyalty, rackets, tribute, hustles, heat decay, faction regeneration (GDD B.12, B.13, B.16).
// Pure with respect to the browser: takes the career and the night log, mutates the career, returns a report.
import { DATA } from '../data';
import type { Rng } from '../core/rng';
import type { Career, CrewMember } from '../game/career';
import { crewLevel, crewWage, playerMaxHp, upgrade } from '../game/career';
import type { NightLog } from '../game/session';
import { clamp } from '../core/math';

export interface ReportLine { label: string; amount: number; note?: string }
export interface NightReport {
  night: number;
  scores: ReportLine[];
  rackets: ReportLine[];
  tribute: ReportLine[];
  hustles: ReportLine[];
  wages: ReportLine[];
  crew: { name: string; notes: string[] }[];
  walkouts: string[];
  heat: { district: string; before: number; after: number }[];
  factions: { name: string; control: number; aggression: number; note: string }[];
  headlines: string[];
  bankedAtDawn: number;
  totals: { income: number; wages: number; net: number; banked: number };
  points: number;
}

export function guardsCover(c: Career): number {
  const g = DATA.crew.assignments.find((a) => a.id === 'guard')!;
  return c.crew.filter((m) => m.status === 'ready' && m.assignment === 'guard' && !c.party.includes(m.id)).length * (g.covers ?? 3);
}

function perk(c: Career, key: 'racketMult' | 'chopMult' | 'costMult' | 'heatDecayBonus'): number | undefined {
  for (const f of DATA.factions.factions) if (c.factions[f.id].defeated && f.perk[key] !== undefined) return f.perk[key];
  return undefined;
}

export function computeDawn(c: Career, log: NightLog, rng: Rng): NightReport {
  const crewD = DATA.crew, L = crewD.loyalty;
  const rep: NightReport = {
    night: c.night, scores: log.lines.map((l) => ({ label: l.label, amount: l.amount })), rackets: [], tribute: [], hustles: [], wages: [],
    crew: [], walkouts: [], heat: [], factions: [], headlines: [...log.headlines], bankedAtDawn: log.carried,
    totals: { income: 0, wages: 0, net: 0, banked: 0 }, points: 0,
  };
  // 1. carried cash is banked at dawn
  c.player.banked += log.carried;
  let income = log.carried + log.bankedTonight;
  // 2. rackets (rival hits need aggression >= racketHitAt; guards protect 3 rackets each)
  let guarded = guardsCover(c);
  const racketMult = perk(c, 'racketMult') ?? 1;
  const agg = DATA.factions.rules.aggression;
  for (const r of c.rackets) {
    const owner = DATA.factions.factions.find((f) => f.district === r.district);
    const fs = owner ? c.factions[owner.id] : null;
    const threatened = !!fs && !fs.defeated && fs.aggression >= agg.racketHitAt;
    let hit = false;
    if (threatened) {
      if (guarded > 0) guarded--;
      else hit = rng.chance(agg.racketHitChance);
    }
    if (hit) { rep.rackets.push({ label: r.name, amount: 0, note: `hit by ${owner!.short}` }); continue; }
    const amt = Math.round(rng.int(r.income[0], r.income[1]) * racketMult);
    c.player.banked += amt; income += amt;
    rep.rackets.push({ label: r.name, amount: amt });
  }
  // 3. tribute from captured districts
  for (const f of DATA.factions.factions) {
    if (!c.factions[f.id].defeated) continue;
    c.player.banked += f.tribute; income += f.tribute;
    rep.tribute.push({ label: `${DATA.district[f.district].name} tribute`, amount: f.tribute });
  }
  // 4. hustles by crew left at home
  const home = DATA.districts.districts.find((d) => d.home) ?? DATA.districts.districts[0];
  const hustle = crewD.assignments.find((a) => a.id === 'hustle')!;
  for (const m of c.crew) {
    if (m.status !== 'ready' || c.party.includes(m.id) || m.assignment !== 'hustle') continue;
    const amt = Math.round(rng.int(hustle.income![0], hustle.income![1]) * home.wealth);
    c.player.banked += amt; income += amt;
    let note: string | undefined;
    if (rng.chance(hustle.heatChance ?? 0)) { c.districts[home.id].heat = clamp(c.districts[home.id].heat + (hustle.heat ?? 0), 0, 100); note = `+${hustle.heat} heat`; }
    rep.hustles.push({ label: `${m.nick} hustled`, amount: amt, note });
  }
  // 5. wages and loyalty
  let wages = 0;
  const notes = new Map<string, string[]>();
  const note = (m: CrewMember, s: string) => { const a = notes.get(m.id) ?? []; a.push(s); notes.set(m.id, a); };
  const lossMult = (m: CrewMember) => (m.traits.includes('loyal') ? DATA.trait.loyal.mods.loyaltyLossMult ?? 0.5 : 1);
  const changeLoyalty = (m: CrewMember, d: number) => { m.loyalty = clamp(m.loyalty + (d < 0 ? d * lossMult(m) : d), 0, 100); };
  for (const m of c.crew) {
    const w = crewWage(m);
    if (c.player.banked >= w) {
      c.player.banked -= w; wages += w;
      rep.wages.push({ label: `${m.name} (${DATA.role[m.role].name})`, amount: -w });
      changeLoyalty(m, L.paid);
    } else {
      rep.wages.push({ label: `${m.name} (${DATA.role[m.role].name})`, amount: 0, note: 'UNPAID' });
      changeLoyalty(m, L.unpaid); note(m, `unpaid: loyalty ${L.unpaid}`);
    }
    for (const t of m.traits) { const per = DATA.trait[t]?.mods.loyaltyPerNight; if (per) { changeLoyalty(m, per); note(m, `${DATA.trait[t].name}: loyalty ${per}`); } }
    if (m.status === 'ready' && !c.party.includes(m.id) && m.assignment === 'rest') changeLoyalty(m, L.rest);
  }
  // 6. XP: rep earned with them in the party, or training
  const train = crewD.assignments.find((a) => a.id === 'train')!;
  for (const m of c.crew) {
    const before = crewLevel(m);
    const earned = log.partyRep[m.id] ?? 0;
    if (earned > 0) m.xp += earned;
    if (m.status === 'ready' && !c.party.includes(m.id) && m.assignment === 'train') { m.xp += train.xp ?? 40; note(m, `trained +${train.xp} XP`); }
    if (earned > 0) note(m, `+${earned} XP`);
    if (crewLevel(m) > before) note(m, `reached level ${crewLevel(m)}!`);
    if (log.bigScores > 0 && earned > 0) { changeLoyalty(m, L.bigScore * log.bigScores); note(m, `big score: loyalty +${L.bigScore * log.bigScores}`); }
  }
  // 7. injuries and jail count down
  for (const m of c.crew) {
    if (m.status === 'injured') {
      let heal = 1;
      if (upgrade(c, 'med_bay')) heal *= 2;
      if (m.assignment === 'rest') heal += 1;
      m.nights = Math.max(0, m.nights - heal);
      if (m.nights === 0) { m.status = 'ready'; note(m, 'back on their feet'); } else note(m, `injured (${m.nights} more night${m.nights > 1 ? 's' : ''})`);
    } else if (m.status === 'jailed') {
      m.nights = Math.max(0, m.nights - 1);
      if (m.nights === 0) { m.status = 'ready'; note(m, 'released from jail'); } else note(m, `in jail (${m.nights} more)`);
    }
  }
  // 8. walkouts
  for (const m of [...c.crew]) {
    if (m.loyalty < L.leaveBelow && !m.traits.some((t) => DATA.trait[t]?.mods.neverLeaves)) {
      c.crew = c.crew.filter((x) => x.id !== m.id);
      c.party = c.party.filter((id) => id !== m.id);
      rep.walkouts.push(`${m.name} "${m.nick}" walked out (loyalty ${Math.round(m.loyalty)}).`);
    }
  }
  for (const m of c.crew) rep.crew.push({ name: `${m.name} "${m.nick}"`, notes: notes.get(m.id) ?? [] });
  // 9. loose lips
  for (const m of c.crew) for (const t of m.traits) {
    const mods = DATA.trait[t]?.mods;
    if (mods?.leakChance && rng.chance(mods.leakChance)) {
      const d = rng.pick(DATA.districts.districts);
      c.districts[d.id].heat = clamp(c.districts[d.id].heat + (mods.leakHeat ?? 0), 0, 100);
      rep.headlines.push(`Loose lips: word of your crew spreads in ${d.name} (+${mods.leakHeat} heat).`);
    }
  }
  // 10. heat decay
  const quiet = DATA.heat.decay.quietBonus;
  const lawyer = upgrade(c, 'lawyer') ? DATA.heat.decay.lawyerMult : 1;
  const bonus = perk(c, 'heatDecayBonus') ?? 0;
  for (const d of DATA.districts.districts) {
    const s = c.districts[d.id];
    const before = s.heat;
    const decay = (d.heatDecay + (log.crimeDistricts.has(d.id) ? 0 : quiet)) * lawyer + bonus;
    s.heat = clamp(Math.round((s.heat - decay) * 10) / 10, 0, 100);
    rep.heat.push({ district: d.name, before: Math.round(before), after: Math.round(s.heat) });
  }
  // 11. factions: control regenerates if untouched; aggression cools
  const rules = DATA.factions.rules;
  for (const f of DATA.factions.factions) {
    const s = c.factions[f.id];
    if (s.defeated) { rep.factions.push({ name: f.name, control: 0, aggression: 0, note: 'yours' }); continue; }
    let n = '';
    if (!s.touched) { s.control = Math.min(f.startControl, s.control + rules.regenPerNight); n = `control +${rules.regenPerNight}`; }
    s.aggression = Math.max(0, s.aggression - agg.decayPerNight);
    s.downedTonight = 0; s.touched = false;
    rep.factions.push({ name: f.name, control: Math.round(s.control), aggression: Math.round(s.aggression), note: n });
  }
  // 12. a day's rest: the player starts the next night at full health
  c.player.hp = playerMaxHp(c);
  // totals
  rep.totals = { income, wages, net: income - wages, banked: c.player.banked };
  c.stats.nights++;
  c.stats.earned += income;
  c.night++;
  c.resume = null;
  rep.points = c.player.points;
  rep.headlines = headlines(c, log, rep.headlines, rng);
  return rep;
}

const FILLER = [
  'Harbor fog delays the morning ferries again.',
  'Neon Mile club owners petition for later licences.',
  'City council argues over the Dockside rezoning plan.',
  'Hillcrest residents demand more patrols “before it spreads”.',
  'Port Calder Transit promises the night buses will run on time.',
  'Market Row vendors brace for another rent hike.',
  'Local diner wins “Best Coffee After Midnight”.',
  'Police union asks for overtime pay as night shifts stretch.',
];

/** Three headlines for the Night Report: the night's own news first, then generated ones (GDD B.16). */
export function headlines(c: Career, log: NightLog, events: string[], rng: Rng): string[] {
  const out = [...events];
  const best = [...log.lines].filter((l) => l.kind === 'score').sort((a, b) => b.amount - a.amount)[0];
  if (best && best.amount >= 300) out.push(`“${best.label}”: $${best.amount.toLocaleString()} gone overnight, no suspects named.`);
  if (log.carsStolen > 0) out.push(`Car thefts up: ${log.carsStolen} vehicle${log.carsStolen > 1 ? 's' : ''} reported missing overnight.`);
  const hot = Object.entries(log.heatAdded).sort((a, b) => b[1] - a[1])[0];
  if (hot && hot[1] >= 8) out.push(`Residents of ${DATA.district[hot[0]]?.name ?? hot[0]} complain of a crime wave.`);
  if (log.lightsOut) out.push('Clinic treats a mystery patient found out cold.');
  if (log.encounters >= 3) out.push(`${c.gang.name}? Police deny a new crew is running the night.`);
  const pool = rng.shuffle([...FILLER]);
  while (out.length < 3 && pool.length) out.push(pool.pop()!);
  return out.slice(0, 3);
}
