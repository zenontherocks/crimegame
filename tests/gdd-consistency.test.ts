// docs/GDD.md against the data (GDD intro, B.20, B.21). The generated tables must equal what tests/helpers/gdd-tables.ts
// builds from src/data/*.json, and the numbers the prose quotes must be the numbers in the data.
// `npm run docs:gen` runs this file with UPDATE_GDD=1, which rewrites the generated tables before checking.
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { DATA } from '../src/data';
import type { Approach } from '../src/data';
import { GDD_TABLES, blocks, regenerate } from './helpers/gdd-tables';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const PATH = `${ROOT}docs/GDD.md`;
let doc = readFileSync(PATH, 'utf8');
if (process.env.UPDATE_GDD) {
  const next = regenerate(doc);
  if (next !== doc) writeFileSync(PATH, next);
  doc = next;
}

/** One section's text, from its heading to the next heading of the same level. */
function section(id: string): string {
  const start = doc.indexOf(`\n## ${id} `);
  if (start < 0) throw new Error(`GDD has no section ${id}`);
  const end = doc.indexOf('\n## ', start + 1);
  return doc.slice(start, end < 0 ? undefined : end).replace(/\s*\n\s*/g, ' '); // prose wraps; compare unwrapped
}
const WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const word = (n: number) => WORDS[n];
const Word = (n: number) => word(n).charAt(0).toUpperCase() + word(n).slice(1);
const pct = (x: number) => `${Math.round(x * 1000) / 10} %`;
const minus = (n: number) => `−${Math.abs(n)}`;
const minMax = (xs: number[]) => `${Math.min(...xs)}–${Math.max(...xs)}`;
const usd = (n: number) => `$${n.toLocaleString('en-US')}`;

const P = DATA.progression, H = DATA.heat, C = DATA.crew, F = DATA.factions.rules, DIR = DATA.encounters.director;
const MG = Object.fromEntries(DATA.minigames.minigames.map((m) => [m.id, m]));
const assignment = (id: string) => C.assignments.find((a) => a.id === id)!;

describe('GDD tables are generated from the data', () => {
  const found = blocks(doc);

  it('has exactly one block per generator', () => {
    expect(Object.keys(found).sort()).toEqual(Object.keys(GDD_TABLES).sort());
    for (const name of Object.keys(GDD_TABLES)) expect(doc.split(`<!-- generated:${name} -->`).length - 1, name).toBe(1);
  });

  for (const [name, gen] of Object.entries(GDD_TABLES)) {
    it(`${name} matches the data (run npm run docs:gen after changing data)`, () => {
      expect(found[name]).toBe(gen());
    });
  }

  it('lists every ID of the tabled data, and only those', () => {
    const ids = (name: string) => [...found[name].matchAll(/^\| (?:\d+ \| )?`([a-z0-9_]+)`/gm)].map((m) => m[1]);
    const cases: [string, string[]][] = [
      ['districts', DATA.districts.districts.map((x) => x.id)],
      ['vehicles', DATA.vehicles.vehicles.map((x) => x.id)],
      ['crimes', Object.keys(H.crimes)],
      ['weapons', DATA.items.weapons.map((x) => x.id)],
      ['minigames', DATA.minigames.minigames.map((x) => x.id)],
      ['encounters', DATA.encounters.encounters.map((x) => x.id)],
      ['roles', C.roles.map((x) => x.id)],
      ['traits', C.traits.map((x) => x.id)],
      ['factions', DATA.factions.factions.map((x) => x.id)],
      ['items', DATA.items.items.map((x) => x.id)],
      ['upgrades', P.upgrades.map((x) => x.id)],
    ];
    for (const [name, want] of cases) expect(ids(name), name).toEqual(want);
  });

  it('the encounter table has at least 25 entries (the brief)', () => {
    expect(DATA.encounters.encounters.length).toBeGreaterThanOrEqual(25);
    expect(found.encounters.split('\n').length - 2).toBe(DATA.encounters.encounters.length);
  });
});

describe('GDD prose quotes the data', () => {
  const says = (id: string, ...parts: string[]) => {
    const text = section(id);
    for (const p of parts) expect(text, `GDD ${id} should say “${p}”`).toContain(p);
  };

  it('counts', () => {
    const n = DATA.encounters.encounters.length;
    says('B.1', `seeds ${n} data-defined encounter types`, `${Word(DATA.minigames.minigames.length)} short minigames`,
      `${Word(C.roles.length)} roles`, `${P.night.lengthSeconds / 60}-minute nights`);
    says('B.4', `of ${word(DATA.districts.districts.length)} districts`);
    says('B.20', `${n} encounters`, `${word(DATA.districts.districts.length)} districts`, `${word(DATA.factions.factions.length)} rival factions`,
      `${word(DATA.minigames.minigames.length)} minigames`, `${word(DATA.vehicles.vehicles.length)} vehicle models`);
    says('A.1', `Capture all ${word(DATA.factions.factions.length)} rival districts`);
  });

  it('the resolution types (A.3, B.7) are the ones the data uses', () => {
    const used = new Set<string>();
    const walk = (a: Partial<Approach> & { type: string }) => { used.add(a.type); for (const s of a.stages ?? []) walk(s as Approach); };
    for (const e of DATA.encounters.encounters) e.approaches.forEach(walk);
    DATA.encounters.systemic.forEach(walk);
    const para = section('B.7').split('**Resolution types:**')[1].split('**Systemic crimes**')[0];
    const b7 = [...para.matchAll(/`([a-z]+)`/g)].map((m) => m[1]);
    expect(new Set(b7)).toEqual(used);
    const a3 = section('A.3').match(/\*resolution types\* \(([^)]+)\)/)![1].split(', ');
    expect(new Set(a3)).toEqual(used);
  });

  it('map and perception (B.3, B.4, B.5)', () => {
    const m = DATA.districts.map, W = H.witness;
    says('B.3', `notice radius (${DIR.noticeRadius} units; +${pct(DATA.role.lookout.mods.noticeMult! - 1)} with a Lookout)`);
    says('B.4', `${m.width}×${m.height}-tile city (tile = ${m.tile} world units; ${(m.width * m.tile).toLocaleString('en-US')} × ${(m.height * m.tile).toLocaleString('en-US')} units)`);
    says('B.5', `sight range ${W.sightRange} units at night, ×${W.litMult} in streetlight, ×${W.darkMult} in darkness, minus ${pct(W.stealthPerPoint)} per point of your Stealth`);
  });

  it('cars and checks (B.6, B.7)', () => {
    const E = P.economy, k = P.check;
    says('B.6', `value × condition (never below ${pct(E.carConditionMin)})`, `hot cars fetch ×${E.hotCarChopMult}`, `respray for $${E.respray}`);
    says('B.7', `p = clamp(${k.base} + ${k.perPoint} × (skill − DC), ${pct(k.min)}, ${pct(k.max)})`);
    expect(DATA.vehicles.vehicles.filter((v) => v.choppable === false).map((v) => v.class).sort()).toEqual(['armored', 'police']);
  });

  it('witnesses, wanted, arrest and decay (B.8)', () => {
    const W = H.witness, A = H.arrest, Pn = H.pinched, LO = H.lightsOut, D = H.decay;
    says('B.8',
      `(half if unwitnessed)`,
      `flee for ${W.fleeSeconds} s, then make a ${W.callSeconds[0]}–${W.callSeconds[1]} s call`,
      `Nerve check, DC ${W.silenceDC}`,
      `alert all police within ${W.gunshotAlertRadius} units`,
      `At most ${H.budget.officers} officers and ${H.budget.vehicles} police vehicles`,
      `Hiding spots fill it ${H.escape.hidingMult}× faster`,
      `a disguise kit removes ${DATA.item.disguise_kit.wantedReduce}★ if unseen`,
      `within ${A.cuffRange} units fills a cuff meter over ${A.cuffSeconds} s`,
      `below ${A.carStopSpeed} units/s for ${A.carStopSeconds} s`,
      `police within ${A.koPoliceRadius} units`,
      `pay ${pct(Pn.bankedFeePct)} of banked cash (min $${Pn.minFee}; Lawyer halves it)`,
      `jailed ${Pn.jailNights} nights (Lawyer −1)`,
      `district heat ${minus(Pn.heatRelief)}`,
      `released at the precinct ${word(Pn.hours)} hour later with at least ${pct(Pn.releaseHealthPct)} health`,
      `${word(LO.hours)} hour later with ${pct(LO.wakeHealthPct)} health and half your carried cash gone`,
      `escape meters fill ${H.escape.overtimeMult}× slower`,
      `district decay (${minMax(DATA.districts.districts.map((d) => d.heatDecay))}) + ${D.quietBonus} if you committed no crime there`,
      `×${D.lawyerMult} with the Lawyer, +${DATA.faction.ivory_ledger.perk.heatDecayBonus} everywhere once the Ivory Ledger falls`,
    );
    expect(LO.carriedLossPct).toBe(0.5);
    expect(H.unwitnessedHeatMult).toBe(0.5);
    expect(DATA.upgrade.lawyer.effect).toContain('jail −1 night');
    expect(DATA.upgrade.lawyer.effect).toContain('Pinched fee −50 %');
  });

  it('combat and minigames (B.9, B.10)', () => {
    const melee = DATA.items.weapons.filter((w) => w.type === 'melee').map((w) => w.arc!);
    says('B.9', `(${minMax(melee)}° by weapon)`);
    const lock = MG.lockpick, safe = MG.safecrack, hack = MG.hack, wire = MG.hotwire;
    const lim = (m: typeof lock, k: string) => minMax(m.levels.map((l) => (l as Record<string, number>)[k]));
    const mod = (m: typeof lock, k: string) => m.mods[k] as number;
    says('B.10',
      `a lock allows ${lim(lock, 'time').replace(/^(\d+)–\1$/, '$1')} s`, `a safe ${lim(safe, 'time')} s`,
      `a hack's trace runs ${lim(hack, 'time')} s`, `a hotwire's input ${lim(wire, 'inputTime')} s`,
      `Stealth widens the lockpick zone ${pct(mod(lock, 'attrZonePerPoint'))} per point and slows the mark's suspicion ${pct(mod(MG.pickpocket, 'attrSuspicionPerPoint'))} per point`,
      `Tech adds ${mod(safe, 'attrTimePerPoint')} s per point to a safe's time, ${pct(mod(hack, 'attrTimePerPoint'))} per point to a hack's trace and ${pct(mod(wire, 'attrFlashPerPoint'))} per point to a hotwire's flash`,
      `Nerve widens the intimidate band ${pct(mod(MG.intimidate, 'attrBandPerPoint'))} per point`,
      `adds ${pct(P.critPayoutMult - 1)} payout`,
    );
    const timed = [...lock.levels.map((l) => l.time), ...safe.levels.map((l) => l.time), ...hack.levels.map((l) => l.time), ...wire.levels.map((l) => l.inputTime)];
    says('B.1', `the timed ones allow ${minMax(timed)} s`);
    expect(new Set(DATA.minigames.minigames.map((m) => m.levels.length))).toEqual(new Set([5]));
  });

  it('the director (B.11)', () => {
    const dyn = DATA.encounters.encounters.filter((e) => e.kind === 'dynamic').map((e) => e.expiry!);
    says('B.11', `every ${DIR.interval} s the director may spawn one encounter if fewer than ${DIR.maxActive} are active`,
      `${DIR.minDist}–${DIR.maxDist} units away`, `Idle encounters expire (${minMax(dyn)} s)`);
  });

  it('crew (B.12)', () => {
    const L = C.loyalty, S = C.status, hustle = assignment('hustle');
    const home = DATA.districts.districts.find((d) => d.home)!;
    says('B.12',
      `b by level 1–${C.levels.length}: ${C.levels.map((l) => l.bonus).join(', ')} (XP thresholds ${C.levels.map((l) => l.xp).join(', ')})`,
      `each level adds ${C.perLevel.hp} max HP and ${pct(C.perLevel.wagePct)} to wage`,
      `or ${assignment('train').xp} XP per night on the Train assignment`,
      `take ${minMax(P.tiers.map((t) => t.partySize))} crew into the night`,
      `start ${L.start}):** +${L.paid} per paid night, +${L.bigScore} per score ≥ ${usd(L.bigScoreThreshold)} with them; −${-L.unpaid} if unpaid, −${-L.jailed} if jailed, −${-L.injured} if injured. Below ${L.leaveBelow} at dawn they walk out`,
      `injured (${S.injuredNights} nights`, `jailed (${S.jailNights} nights, Lawyer −1; bail at the safehouse for $${S.bailPerNight} × nights left)`,
      `Rest (loyalty +${L.rest}`,
      `Hustle ($${hustle.income![0]}–${hustle.income![1]} × ${home.name} wealth, ${pct(hustle.heatChance!)} chance of +${hustle.heat} heat there)`,
      `each guard protects ${assignment('guard').covers} rackets`, `Train (+${assignment('train').xp} XP)`,
      `hat (${C.appearance.hats.join(', ')})`,
    );
    expect(hustle.desc).toContain(`× ${home.name} wealth`);
  });

  it('factions and turf (B.13)', () => {
    const A = F.aggression;
    const turf = (enc: string, i = 0) => DATA.encounter[enc].approaches[i].success.turf!;
    says('B.13',
      `${minus(F.memberDowned)} per member downed (max ${minus(F.memberDownedNightCap)} per night from street fights)`,
      `(tags ${minus(turf('rival_tag'))}, patrols ${minus(turf('rival_patrol'))}, handoffs ${minus(turf('alley_handoff'))}, stash houses ${minus(turf('rival_stash'))}…)`,
      `regenerates +${F.regenPerNight} per night`,
      `+${A.memberDowned} per member downed`, `falls ${A.decayPerNight} per night`, `At ≥ ${A.ambushAt} they send ambushes`,
      `at ≥ ${A.hostileAt} members attack you on sight`, `(${pct(A.racketHitChance)} per racket per night`, `need aggression ≥ ${A.racketHitAt}`,
      `at ≤ ${F.showdownAt} % control`, `+${DATA.encounter.boss_showdown.approaches[0].success.rep} rep`, `police ×${F.kingpinPoliceMult}`,
    );
    expect(DATA.encounter.boss_showdown.where).toContain(`≤ ${F.showdownAt} %`);
  });

  it('economy and progression (B.14, B.15, B.16)', () => {
    const E = P.economy, a = P.startingAttributes;
    says('B.14', `Start: $${E.startingCash} banked, fists, Street Clothes, ${E.startingItems.bandages} Bandages, a Spray Can (${E.startingItems.spray_can} uses)`,
      `(healing, $${E.clinicHeal} full heal)`, `(respray $${E.respray})`, `(Ask around: $${E.askAround}`);
    says('B.15', `grants +${P.attributePointsPerTier} attribute point`, `start ${a.brawn}/${a.nerve}/${a.charm}/${a.stealth}/${a.tech}, max ${P.attributeMax}`,
      `Brawn (+${pct(P.attributeEffects.brawnMelee)} melee damage and +${P.attributeEffects.brawnHp} max HP per point)`,
      `shop prices −${pct(P.attributeEffects.charmPrice)} per point`, `Stealth (being seen −${pct(H.witness.stealthPerPoint)} per point`);
    const N = P.night, hours = (N.endHour + 24 - N.startHour) % 24;
    const warn = N.endHour * 60 - N.dawnWarningMinutes;
    says('B.16', `${N.startHour}:00 → 0${N.endHour}:00 over ${N.lengthSeconds} real seconds (≈${N.lengthSeconds / hours} s per game hour)`,
      `0${Math.floor(warn / 60)}:${String(warn % 60).padStart(2, '0')} "Dawn is coming" warning`, `heal to full (${word(P.safehouseRestHours)} game hour)`);
    expect(DATA.item.spray_can.effect).toContain(`(${E.startingItems.spray_can} uses)`);
  });
});

describe('what the GDD points at exists', () => {
  it('npm scripts', () => {
    const scripts = JSON.parse(readFileSync(`${ROOT}package.json`, 'utf8')).scripts as Record<string, string>;
    for (const m of doc.matchAll(/`npm (?:run )?([a-z:]+)`/g)) expect(scripts[m[1]], `npm script ${m[1]}`).toBeTruthy();
  });

  it('files and folders', () => {
    const paths = [...doc.matchAll(/`((?:src|docs|tests|scripts|\.github)\/[^`*<>]+?)`/g)].map((m) => m[1]);
    expect(paths.length).toBeGreaterThan(10);
    for (const p of paths) expect(existsSync(`${ROOT}${p}`), p).toBe(true);
  });

  it('save keys', () => {
    const src = readFileSync(`${ROOT}src/game/save.ts`, 'utf8');
    expect(src).toContain("const PREFIX = 'gutter-crown';");
    expect(src).toContain('`${PREFIX}/save/${slot}`');
    expect(src).toContain('`${PREFIX}/settings`');
    expect(src).toContain('export const SLOTS = 3;');
    expect(section('A.5')).toContain('`gutter-crown/save/<n>` for slots 1–3, stored as n = 0–2, plus `gutter-crown/settings`');
  });
});
