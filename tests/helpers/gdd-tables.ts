// The GDD tables, generated from the data files. tests/gdd-consistency.test.ts compares them with docs/GDD.md, and
// `npm run docs:gen` writes them into the document between the <!-- generated:NAME --> markers.
import { DATA } from '../../src/data';
import type { Approach, EncounterDef, Outcome, Requirement } from '../../src/data';

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const money = (n: number) => `$${n}`;
const range = (r: [number, number]) => `$${r[0]}–${r[1]}`;
const signed = (n: number) => (n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0');
/** 1 → "1.0", 1.25 → "1.25": multipliers always show a decimal point. */
const mult = (n: number) => (Number.isInteger(n) ? n.toFixed(1) : String(n));
const id = (s: string) => `\`${s}\``;

function table(head: string[], rows: (string | number)[][]): string {
  const line = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
  return [line(head), `|${head.map(() => '---').join('|')}|`, ...rows.map(line)].join('\n');
}

// ------------------------------------------------------------------ world

function districts() {
  return table(
    ['ID', 'District', 'Position', 'Style', 'Wealth ×payout', 'Police ×presence', 'Heat decay / dawn', 'Start heat', 'Controlled by'],
    DATA.districts.districts.map((d) => [
      id(d.id), d.name, d.position, d.styleLabel, mult(d.wealth), mult(d.police), d.heatDecay, d.startHeat,
      d.faction ? DATA.faction[d.faction].name : d.home ? '— (your home turf)' : '— (neutral)',
    ]),
  );
}

function vehicles() {
  return table(
    ['ID', 'Model', 'Class', 'Top speed', 'Accel', 'Handling', 'Durability', 'Seats', 'Chop value'],
    DATA.vehicles.vehicles.map((v) => [
      id(v.id), v.name, v.class, v.maxSpeed, v.accel, mult(v.handling), v.hp, v.seats, v.choppable === false ? 'not accepted' : money(v.value),
    ]),
  );
}

// ------------------------------------------------------------------ heat

function wanted() {
  return table(
    ['★', 'Name', 'Foot officers', 'Cruisers', 'Tactical', 'Roadblocks', 'Helicopter', 'Police weapon', 'Escape (unseen)'],
    DATA.heat.wanted.map((w) => [w.level, w.name, w.footUnits, w.cruisers, w.tactical, w.roadblocks, w.helicopter ? 'yes' : 'no', w.weapon, `${w.escapeSeconds} s`]),
  );
}

function heatTiers() {
  const t = DATA.heat.districtTiers;
  return table(
    ['District heat', 'Tier', 'Patrol ×', 'Witness call speed ×', 'Effects'],
    t.map((x, i) => [`${x.min}–${i + 1 < t.length ? t[i + 1].min - 1 : 100}`, x.name, mult(x.patrolMult), mult(x.callSpeedMult), x.effects]),
  );
}

function crimes() {
  return table(['Systemic crime', 'Wanted if seen', 'District heat'], Object.entries(DATA.heat.crimes).map(([k, c]) => [id(k), c.wanted, c.heat]));
}

// ------------------------------------------------------------------ combat, minigames

function weapons() {
  return table(
    ['ID', 'Weapon', 'Type', 'Damage', 'Cooldown', 'Magazine', 'Range', 'Arc / spread', 'Price', 'Tier'],
    DATA.items.weapons.map((w) => [
      id(w.id), w.name, w.type, (w.pellets ?? 1) > 1 ? `${w.pellets}×${w.damage}` : w.damage, `${w.cooldown} s`, w.magazine ?? '—', w.range,
      w.type === 'melee' ? `${w.arc}° arc` : `${w.spread}° spread`, w.price ? money(w.price) : '—', w.tier,
    ]),
  );
}

function minigames() {
  return table(
    ['ID', 'Name', 'Controls', 'Goal', 'Crew role', 'Attribute', 'Item'],
    DATA.minigames.minigames.map((m) => [id(m.id), m.name, m.controls, m.goal, DATA.role[m.role].name, cap(m.attribute), m.itemText ?? '—']),
  );
}

// ------------------------------------------------------------------ encounters

type Step = Partial<Approach> & { type: string; breachable?: boolean };

function requirement(r: Requirement): string | null {
  switch (r.type) {
    case 'item': return DATA.item[r.id].name;
    case 'itemOrRole': return `${DATA.item[r.item].name} or ${DATA.role[r.role].name}`;
    case 'tier': return `tier ${r.min}`;
    case 'inVehicle': return 'driving';
    case 'crewInjured': return 'crew injured';
    default: return null; // onFoot, noItem and the like are shown on the card, not worth a column note
  }
}

function resolution(s: Step): string {
  switch (s.type) {
    case 'minigame': return `minigame ${s.minigame} L${s.level ?? 0}${s.breachable ? ' (or a Breaching Charge)' : ''}`;
    case 'check': {
      const c = s.check!;
      const bonus = c.weaponBonus ? ` (${DATA.weapon[c.weaponBonus].name} +${DATA.weapon[c.weaponBonus].breakInBonus})` : '';
      return `check ${cap(c.attr)} DC${c.dc}${bonus}`;
    }
    case 'combat': return `combat${s.duel ? ' (fist duel)' : s.target === 'boss' ? ' (boss)' : s.target === 'other' ? ' (outsiders only)' : s.target === 'all' ? ' (both sides)' : ''}`;
    case 'channel': return `channel ${s.duration} s`;
    case 'chase': return `chase ${s.duration} s`;
    case 'delivery': return s.destination === 'chop_shop' ? 'delivery (the requested model to any chop shop before dawn)' : `delivery (${s.destination}, ${s.duration} s)`;
    case 'race': return 'race';
    case 'escape': return `escape ★${s.setWanted ?? 0}${s.duration ? ` within ${s.duration} s` : ''}`;
    case 'evade': return `evade (${s.distance} units clear for ${s.duration} s)`;
    case 'breach': return 'breach (Breaching Charge)';
    case 'stages': return `stages: ${(s.stages ?? []).map((x) => resolution(x as Step)).join(' → ')}`;
    default: return s.type;
  }
}

function approachText(e: EncounterDef, a: Approach): string {
  const notes: string[] = [];
  if (a.cost) notes.push(money(a.cost));
  if (a.costPerHeatTier) notes.push(`${money(a.costPerHeatTier)} × heat tier`);
  for (const r of a.requires ?? []) { const t = requirement(r); if (t) notes.push(t); }
  const fail = a.fail as (Outcome & { escalate?: unknown }) | undefined;
  if (fail?.escalate) notes.push('fail → fight');
  if (fail?.lose) notes.push(`fail −${money(fail.lose)}`);
  if (a.success.recruit) {
    const f = a.success.feeMult ?? 1;
    notes.push(f === 0 ? 'joins free' : f === 1 ? 'signing fee' : `signing fee ×${f}`);
  }
  if (a.detectedOnly && e.detect) notes.push(`only once detected: ${DATA.role[e.detect.role].name} or ${cap(e.detect.attr)} DC${e.detect.dc}`);
  const how = a.displayAs ? `sting (looks like minigame ${a.displayAs.minigame} L${a.displayAs.level ?? 0})` : resolution(a as Step);
  return `${a.label} → ${how}${notes.length ? ` (${notes.join('; ')})` : ''}`;
}

/** What letting the encounter run its course costs you. */
function failure(e: EncounterDef): string | null {
  if (!e.failure || !e.failureWhen) return null;
  const parts = [e.failure.heat ? `heat ${signed(e.failure.heat)}` : '', e.failure.wanted ? `★${e.failure.wanted}` : ''].filter(Boolean);
  return `${e.failureWhen} → ${parts.join(', ')}`;
}

function payout(e: EncounterDef): string {
  if (e.payoutText) return e.payoutText;
  const cash = e.approaches.map((a) => a.success.cash).filter((c): c is [number, number] => !!c);
  return cash.length ? cash.map(range).join(' / ') : '—';
}

function heat(a: Approach): string {
  const s = a.success;
  let out = signed(s.heat ?? 0);
  if (s.wanted) out += ` (★${s.wanted})`;
  else if (s.crime) out += ` (★${DATA.heat.crimes[s.crime].wanted} if seen${s.report ? ' or reported' : ''})`;
  if (s.turf) out += `, turf ${signed(s.turf)}`;
  if (s.turfOther) out += `, rival turf ${signed(s.turfOther)}`;
  return out;
}

function encounters() {
  return table(
    ['#', 'ID', 'Encounter', 'Type', 'Tier', 'Where / when', 'Approaches → resolution', 'Base payout', 'Danger', 'Heat', 'Crew edge'],
    DATA.encounters.encounters.map((e, i) => [
      i + 1, id(e.id), e.name, `${e.category} · ${e.kind}`, e.tier, e.where, [...e.approaches.map((a) => approachText(e, a)), failure(e)].filter(Boolean).join(' · '),
      payout(e), e.danger, e.approaches.map(heat).join(' / '), e.crewEdge.length ? e.crewEdge.map((r) => DATA.role[r].name).join(', ') : '—',
    ]),
  );
}

// ------------------------------------------------------------------ crew, factions, economy, progression

function roles() {
  return table(
    ['ID', 'Role', 'Passive', 'Ability (cooldown)', 'Minigames / checks helped', 'Wage', 'Signing fee'],
    DATA.crew.roles.map((r) => {
      const helps = [r.helps.minigames.join(', '), r.helps.checks.length ? `${r.helps.checks.map(cap).join(', ')} checks` : ''].filter(Boolean).join('; ');
      return [id(r.id), r.name, r.passive, `${r.ability.name} (${r.ability.cooldown} s): ${r.ability.desc}`, helps, money(r.wage), money(r.signing)];
    }),
  );
}

function traits() {
  return table(['ID', 'Trait', 'Effect'], DATA.crew.traits.map((t) => [id(t.id), t.name, t.effect]));
}

function factions() {
  return table(
    ['ID', 'Faction', 'Home district', 'Colour', 'Start control', 'Boss', 'Tribute / night after capture', 'Capture perk'],
    DATA.factions.factions.map((f) => [id(f.id), f.name, DATA.district[f.district].name, f.color, `${f.startControl} %`, f.boss.name, money(f.tribute), f.perk.desc]),
  );
}

function soldAt(itemId: string): string {
  const shops = DATA.items.shops.filter((s) => s.stock.includes(itemId)).map((s) => s.label);
  if (shops.length) return shops.join(', ');
  const enc = DATA.encounters.encounters.find((e) => e.approaches.some((a) => a.success.item === itemId));
  return enc ? enc.name : '—';
}

function items() {
  return table(
    ['ID', 'Item', 'Category', 'Effect', 'Price', 'Tier', 'Sold at'],
    DATA.items.items.map((it) => [id(it.id), it.name, it.category, it.effect, it.price ? money(it.price) : '—', it.tier, soldAt(it.id)]),
  );
}

function upgrades() {
  return table(['ID', 'Upgrade', 'Effect', 'Cost', 'Requires'], DATA.progression.upgrades.map((u) => [id(u.id), u.name, u.effect, money(u.cost), u.requires ? id(u.requires) : '—']));
}

function tiers() {
  return table(
    ['Tier', 'Title', 'Rep needed', 'Party size', 'Police ×', 'Rival toughness ×', 'Unlocks'],
    DATA.progression.tiers.map((t) => [t.tier, t.name, t.rep, t.partySize, mult(t.policeMult), mult(t.rivalMult), t.unlocks]),
  );
}

export const GDD_TABLES: Record<string, () => string> = {
  districts, vehicles, wanted, 'heat-tiers': heatTiers, crimes, weapons, minigames, encounters, roles, traits, factions, items,
  upgrades, tiers,
};

/** Replace every generated block in a document with freshly generated tables. */
export function regenerate(doc: string): string {
  return doc.replace(/<!-- generated:([a-z-]+) -->\n[\s\S]*?\n<!-- \/generated:\1 -->/g, (_m, name: string) => {
    const gen = GDD_TABLES[name];
    if (!gen) throw new Error(`Unknown generated block: ${name}`);
    return `<!-- generated:${name} -->\n${gen()}\n<!-- /generated:${name} -->`;
  });
}

/** The generated blocks present in a document, by name. */
export function blocks(doc: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of doc.matchAll(/<!-- generated:([a-z-]+) -->\n([\s\S]*?)\n<!-- \/generated:\1 -->/g)) out[m[1]] = m[2];
  return out;
}
