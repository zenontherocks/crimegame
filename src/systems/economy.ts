// Cash, rep and tiers, turf control and capture, shops, chop shops, paint shops and safehouses
// (GDD B.12–B.15). Everything that moves money or rep goes through here.
import { DATA } from '../data';
import type { Game } from '../game/game';
import type { Vehicle } from '../entities/vehicle';
import type { Building } from '../world/city';
import { addItem, capturedCount, crewCapacity, partyMembers, playerMaxHp, tierIndex, upgrade, type CrewMember } from '../game/career';
import { clamp } from '../core/math';
import { clearWanted, policeSeePlayer } from './heat';
import { priceMult } from './rules';
import { applyOutfit, equipWeapon } from '../game/player';

const RULES = DATA.factions.rules;

// ------------------------------------------------------------------ cash

export function addCash(g: Game, amount: number, label: string, kind: 'score' | 'car' | 'other' = 'score') {
  if (amount <= 0) return;
  g.log.carried += amount;
  g.log.lines.push({ label, amount, kind });
  g.career.stats.scores++;
  g.career.stats.biggestScore = Math.max(g.career.stats.biggestScore, amount);
  if (amount >= DATA.crew.loyalty.bigScoreThreshold) g.log.bigScores++;
  g.fx.cash(g.player.x, g.player.y);
  g.fx.text(g.player.x, g.player.y - 18, `+$${amount.toLocaleString()}`, '#7dff9b', 13, 1.4);
  g.sound('cash');
}

/** Total spendable cash: carried first, then banked. */
export function wallet(g: Game): number { return g.log.carried + g.career.player.banked; }

/** Pay from carried cash first, then banked. Returns false (and pays nothing) when short. */
export function spend(g: Game, amount: number, label: string): boolean {
  amount = Math.round(amount);
  if (amount <= 0) return true;
  if (wallet(g) < amount) { g.toast(`Not enough cash ($${amount.toLocaleString()} needed).`, 'bad'); return false; }
  const fromCarried = Math.min(g.log.carried, amount);
  g.log.carried -= fromCarried;
  g.career.player.banked -= amount - fromCarried;
  g.log.spent.push({ label, amount });
  return true;
}

/** Lose cash (hustled, fines): carried first, then banked, never below zero. */
export function lose(g: Game, amount: number) {
  const a = Math.min(g.log.carried, amount);
  g.log.carried -= a;
  g.career.player.banked = Math.max(0, g.career.player.banked - (amount - a));
}

// ------------------------------------------------------------------ rep and tiers

export function addRep(g: Game, amount: number) {
  if (!amount) return;
  const c = g.career;
  const before = c.player.rep;
  c.player.rep = Math.max(0, c.player.rep + amount);
  g.log.repEarned += amount;
  if (amount > 0) {
    for (const ch of g.party) {
      if (!ch.crewId || ch.despawn || ch.state === 'home') continue;
      g.log.partyRep[ch.crewId] = (g.log.partyRep[ch.crewId] ?? 0) + amount;
    }
  }
  const gained = tierIndex(c.player.rep) - tierIndex(before);
  if (gained > 0) {
    c.player.points += gained * DATA.progression.attributePointsPerTier;
    const t = DATA.progression.tiers[tierIndex(c.player.rep)];
    g.banner(t.name.toUpperCase(), `Rep tier ${t.tier}: ${t.unlocks}`);
    g.toast(`New tier: ${t.name}. +${gained} attribute point${gained > 1 ? 's' : ''} (spend in the Night Report).`, 'good');
    g.sound('tier');
  }
}

// ------------------------------------------------------------------ turf

export function changeControl(g: Game, faction: string | null, delta: number) {
  if (!faction || !delta) return;
  const fs = g.career.factions[faction];
  if (!fs || fs.defeated) return;
  const before = fs.control;
  fs.control = clamp(fs.control + delta, 0, 100);
  if (delta < 0) fs.touched = true;
  const f = DATA.faction[faction];
  if (before > RULES.showdownAt && fs.control <= RULES.showdownAt) {
    g.banner('SHOWDOWN', `${f.name} are on the ropes — their HQ is open.`);
    g.toast(`${f.short} control ${Math.round(fs.control)} %: storm their HQ in ${DATA.district[f.district].name}.`, 'good');
  }
}

export function changeAggression(g: Game, faction: string | null, delta: number) {
  if (!faction || !delta) return;
  const fs = g.career.factions[faction];
  if (!fs || fs.defeated) return;
  const before = fs.aggression;
  fs.aggression = clamp(fs.aggression + delta, 0, 100);
  const f = DATA.faction[faction];
  const A = RULES.aggression;
  if (before < A.hostileAt && fs.aggression >= A.hostileAt) g.toast(`${f.short} attack you on sight now.`, 'heat');
  else if (before < A.ambushAt && fs.aggression >= A.ambushAt) g.toast(`${f.short} are out for blood — watch for ambushes.`, 'heat');
}

/** A rival member was downed by the player or crew in a street fight: −1 control (night cap), +5 aggression. */
export function memberDowned(g: Game, faction: string) {
  const fs = g.career.factions[faction];
  if (!fs || fs.defeated) return;
  if (fs.downedTonight > RULES.memberDownedNightCap) {
    fs.downedTonight += RULES.memberDowned;
    changeControl(g, faction, RULES.memberDowned);
  }
  changeAggression(g, faction, RULES.aggression.memberDowned);
}

export function captureDistrict(g: Game, faction: string) {
  const c = g.career;
  const fs = c.factions[faction];
  if (!fs || fs.defeated) return;
  fs.defeated = true; fs.control = 0; fs.aggression = 0;
  const f = DATA.faction[faction];
  c.districts[f.district].safehouse = true;
  c.stats.bossesBeaten++;
  g.log.headlines.unshift(`${f.name} fall — ${DATA.district[f.district].name} belongs to ${c.gang.name}.`);
  g.banner(`${DATA.district[f.district].name.toUpperCase()} IS YOURS`, `${f.perk.desc}. Tribute $${f.tribute}/night. Safehouse unlocked.`);
  g.sound('tier');
  // the gang leaves the streets
  for (const ch of g.chars) if (ch.kind === 'gang' && ch.faction === faction && !ch.enc) { ch.hostile = false; ch.target = null; ch.state = 'hang'; }
  if (capturedCount(c) >= DATA.factions.factions.length && !c.crowned) {
    c.crowned = true;
    g.onCrowned?.();
  }
}

export function addRacket(g: Game, b: Building, income: [number, number]) {
  const c = g.career;
  if (c.rackets.some((r) => r.building === b.id)) return;
  c.rackets.push({ id: `r${++c.counter}`, district: g.city.districts[b.district].id, building: b.id, name: b.name, income, since: c.night });
  g.toast(`New racket: ${b.name} pays $${income[0]}–${income[1]} a night.`, 'cash');
}

// ------------------------------------------------------------------ crew

export function crewRoom(g: Game): boolean { return g.career.crew.length < crewCapacity(g.career); }

export function hire(g: Game, m: CrewMember, fee: number): boolean {
  if (!crewRoom(g)) { g.toast('No bunk free — buy an upgrade or let someone go.', 'bad'); return false; }
  if (fee > 0 && !spend(g, fee, `Signing ${m.name}`)) return false;
  g.career.crew.push(m);
  g.career.stats.recruits++;
  g.toast(`${m.name} "${m.nick}" joined ${g.career.gang.name} as ${DATA.role[m.role].name}.`, 'good');
  return true;
}

// ------------------------------------------------------------------ shops

export function itemPrice(g: Game, id: string): number {
  const base = DATA.weapon[id]?.price ?? DATA.item[id]?.price ?? 0;
  return Math.round(base * priceMult(g.career));
}

/** Can this be bought now: returns a reason when not. */
export function buyBlocked(g: Game, id: string): string | null {
  const c = g.career;
  const w = DATA.weapon[id], it = DATA.item[id];
  const tier = w?.tier ?? it?.tier ?? 0;
  if (tierIndex(c.player.rep) < tier) return `Needs ${DATA.progression.tiers[tier].name}`;
  if (w && c.player.weapons.includes(id)) return 'Owned';
  if (it?.category === 'outfit' && c.player.outfits.includes(id)) return 'Owned';
  if (it?.category === 'armor' && c.player.armor >= (it.armor ?? 0) && g.player.armor >= (it.armor ?? 0)) return 'Already armored';
  if (it?.category === 'ammo' && !c.player.weapons.includes(it.weapon!)) return `Needs the ${DATA.weapon[it.weapon!].name}`;
  if (wallet(g) < itemPrice(g, id)) return 'Not enough cash';
  return null;
}

export function buy(g: Game, id: string): boolean {
  const blocked = buyBlocked(g, id);
  if (blocked) { g.toast(blocked, 'bad'); return false; }
  const c = g.career, price = itemPrice(g, id);
  if (!spend(g, price, DATA.weapon[id]?.name ?? DATA.item[id].name)) return false;
  const w = DATA.weapon[id];
  if (w) {
    c.player.weapons.push(id);
    if (w.ammo && w.startAmmo) c.player.ammo[w.ammo] = (c.player.ammo[w.ammo] ?? 0) + w.startAmmo;
    equipWeapon(g, id);
  } else {
    const it = DATA.item[id];
    switch (it.category) {
      case 'ammo': c.player.ammo[it.id] = (c.player.ammo[it.id] ?? 0) + (it.amount ?? 0); break;
      case 'armor': c.player.armor = Math.max(c.player.armor, it.armor ?? 0); g.player.armor = Math.max(g.player.armor, it.armor ?? 0); g.player.maxArmor = Math.max(g.player.maxArmor, g.player.armor); break;
      case 'outfit': c.player.outfits.push(it.id); c.player.outfit = it.id; applyOutfit(g); break;
      default: addItem(c, it.id, it.uses ?? 1);
    }
  }
  g.sound('cash');
  g.toast(`Bought ${DATA.weapon[id]?.name ?? DATA.item[id].name} for $${price}.`, 'cash');
  return true;
}

export function clinicPrice(g: Game): number {
  const base = DATA.shop.clinic.services[0].price;
  return upgrade(g.career, 'med_bay') ? Math.round(base * 0.5) : base;
}

export function clinicHeal(g: Game): boolean {
  if (g.player.hp >= g.player.maxHp) { g.toast('You are fine.', 'info'); return false; }
  if (!spend(g, clinicPrice(g), 'Clinic')) return false;
  g.player.hp = g.player.maxHp = playerMaxHp(g.career);
  g.toast('Patched up at the clinic.', 'good');
  g.sound('heal');
  return true;
}

/** Chop shop quote for the current car (null with the reason when refused). */
export function chopQuote(g: Game, v: Vehicle): { amount: number; reason: string | null; order: boolean } {
  const def = v.def;
  if (def.choppable === false) return { amount: 0, reason: 'They won’t touch police or armored vehicles.', order: false };
  if (v.hot && g.wanted.level > 0) return { amount: 0, reason: 'Hot car and you’re wanted — lose the cops first.', order: false };
  const E = DATA.progression.economy;
  let amt = def.value * Math.max(E.carConditionMin, v.healthPct);
  if (v.hot) amt *= E.hotCarChopMult;
  for (const f of DATA.factions.factions) if (g.career.factions[f.id].defeated && f.perk.chopMult) amt *= f.perk.chopMult;
  const order = g.chopOrder && g.chopOrder.model === def.id;
  if (order) amt *= g.chopOrder!.mult;
  amt += v.cargo;
  return { amount: Math.round(amt), reason: null, order: !!order };
}

export function chopCar(g: Game, v: Vehicle): boolean {
  const q = chopQuote(g, v);
  if (q.reason) { g.toast(q.reason, 'bad'); return false; }
  g.exitVehicle(g.player);
  v.despawn = true;
  for (const r of v.riders) g.exitVehicle(r);
  addCash(g, q.amount, `Chopped ${v.def.name}${v.cargo ? ' + cargo' : ''}`, 'car');
  g.career.stats.carsChopped++;
  if (v.garage && g.career.garage) { g.career.garage = null; g.toast('That was your garage car — the garage is empty now.', 'info'); }
  if (q.order) g.onChopOrderFilled?.();
  return true;
}

export function respray(g: Game, v: Vehicle): boolean {
  const price = Math.round(DATA.progression.economy.respray);
  if (!spend(g, price, 'Respray')) return false;
  const seen = policeSeePlayer(g);
  v.hot = false;
  const colors = v.def.colors.filter((x) => x !== v.color);
  v.color = colors.length ? colors[Math.floor(Math.random() * colors.length)] : v.color;
  if (g.wanted.level > 0) {
    if (!seen) clearWanted(g, 'Fresh paint — they lost you.');
    else g.toast('The cops watched you drive in — wanted level stays.', 'bad');
  }
  g.toast('Resprayed: the car is clean.', 'good');
  g.sound('spray');
  return true;
}

// ------------------------------------------------------------------ safehouse

export function safehouseOwned(g: Game, b: Building): boolean {
  return g.career.districts[g.city.districts[b.district].id]?.safehouse ?? false;
}

export function safehousePrice(g: Game, b: Building): { cost: number; tier: number } | null {
  const d = g.city.districts[b.district];
  if (d.safehouse.unlock !== 'purchase') return null;
  return { cost: d.safehouse.cost ?? 0, tier: d.safehouse.tier ?? 0 };
}

export function buySafehouse(g: Game, b: Building): boolean {
  const p = safehousePrice(g, b);
  if (!p) return false;
  if (tierIndex(g.career.player.rep) < p.tier) { g.toast(`Needs ${DATA.progression.tiers[p.tier].name}.`, 'bad'); return false; }
  if (!spend(g, p.cost, 'Safehouse')) return false;
  g.career.districts[g.city.districts[b.district].id].safehouse = true;
  g.toast(`Safehouse in ${g.city.districts[b.district].name} is yours.`, 'good');
  return true;
}

/** Party crew present and standing. */
export function presentParty(g: Game): CrewMember[] {
  return partyMembers(g.career).filter((m) => g.party.some((c) => c.crewId === m.id && !c.despawn && !c.isDown && c.state !== 'home'));
}
