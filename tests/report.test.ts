import { describe, expect, it } from 'vitest';
import { testCareer } from './helpers/headless';
import { DATA } from '../src/data';
import type { RoleId } from '../src/data';
import { Rng } from '../src/core/rng';
import { crewWage, makeRecruit, playerMaxHp, type Career, type CrewMember } from '../src/game/career';
import { newNightLog, type NightLog } from '../src/game/session';
import { computeDawn } from '../src/systems/report';

let n = 0;
function hire(c: Career, role: RoleId, edit?: (m: CrewMember) => void, id = `c${++n}`): CrewMember {
  const m = makeRecruit(new Rng(`recruit-${id}`), role, 0, 1, id);
  m.traits = [];
  edit?.(m);
  c.crew.push(m);
  return m;
}
const dawn = (c: Career, log: NightLog = newNightLog(), seed = 'dawn') => computeDawn(c, log, new Rng(seed));
const racket = (c: Career, district: string, i: number) =>
  c.rackets.push({ id: `r${i}`, district, building: 1000 + i, name: `Shop ${i}`, income: [40, 80], since: 1 });

describe('night report maths (GDD B.12, B.13, B.16)', () => {
  it('banks the carried cash, pays wages from the bank and totals the night', () => {
    const c = testCareer();
    hire(c, 'muscle');
    const log = newNightLog(500);
    log.bankedTonight = 120; // brought to a safehouse earlier (already in the bank)
    const r = dawn(c, log);
    expect(c.player.banked).toBe(250 + 500 - 60);
    expect(r.totals).toEqual({ income: 620, wages: 60, net: 560, banked: 690 });
    expect(r.wages).toEqual([{ label: expect.stringContaining('(Muscle)'), amount: -60 }]);
  });

  it('wages rise 15 % per level and with Greedy (+30 %)', () => {
    const c = testCareer();
    const m = hire(c, 'muscle', (x) => { x.xp = 250; x.traits = ['greedy']; });
    expect(crewWage(m)).toBe(Math.round(60 * 1.3 * 1.3));
  });

  it('paid crew gain loyalty (+3, +3 more resting at home); unpaid crew lose 25, Loyal crew half that', () => {
    const paid = testCareer();
    const a = hire(paid, 'muscle'), b = hire(paid, 'lookout', (x) => { x.assignment = 'rest'; });
    paid.party = [a.id];
    dawn(paid);
    expect(a.loyalty).toBe(63);
    expect(b.loyalty).toBe(66);

    const broke = testCareer((c) => { c.player.banked = 0; });
    const x = hire(broke, 'muscle'), y = hire(broke, 'face', (m) => { m.traits = ['loyal']; });
    broke.party = [x.id, y.id];
    const r = dawn(broke);
    expect(x.loyalty).toBe(35);
    expect(y.loyalty).toBe(47.5);
    expect(r.wages.every((w) => w.note === 'UNPAID' && w.amount === 0)).toBe(true);
  });

  it('crew below 15 loyalty walk out at dawn, except Loyal crew', () => {
    const c = testCareer((x) => { x.player.banked = 0; });
    const quitter = hire(c, 'muscle', (m) => { m.loyalty = 20; });
    const stayer = hire(c, 'face', (m) => { m.loyalty = 20; m.traits = ['loyal']; });
    c.party = [quitter.id];
    const r = dawn(c);
    expect(c.crew.map((m) => m.id)).toEqual([stayer.id]);
    expect(c.party).toEqual([]);
    expect(r.walkouts).toHaveLength(1);
    expect(r.walkouts[0]).toContain(quitter.nick);
  });

  it('crew earn XP from rep earned with them (or 40 when training) and report level-ups and big scores', () => {
    const c = testCareer((x) => { x.player.banked = 5000; });
    const a = hire(c, 'muscle'), t = hire(c, 'hacker', (m) => { m.assignment = 'train'; });
    c.party = [a.id];
    const log = newNightLog();
    log.partyRep[a.id] = 120;
    log.bigScores = 1;
    const r = dawn(c, log);
    expect(a.xp).toBe(120);
    expect(t.xp).toBe(40);
    const notes = r.crew.find((x) => x.name.includes(a.nick))!.notes;
    expect(notes).toContain('reached level 2!');
    expect(a.loyalty).toBe(60 + 3 + 5);
  });

  it('injuries heal a night per dawn (Med Bay doubles it, resting adds one); jail counts down', () => {
    const c = testCareer();
    const hurt = hire(c, 'muscle', (m) => { m.status = 'injured'; m.nights = 2; m.assignment = 'hustle'; });
    const jailed = hire(c, 'face', (m) => { m.status = 'jailed'; m.nights = 2; });
    dawn(c);
    expect([hurt.status, hurt.nights]).toEqual(['injured', 1]);
    expect([jailed.status, jailed.nights]).toEqual(['jailed', 1]);

    const bay = testCareer((x) => { x.upgrades.push('med_bay'); });
    const h2 = hire(bay, 'muscle', (m) => { m.status = 'injured'; m.nights = 3; m.assignment = 'rest'; });
    dawn(bay);
    expect([h2.status, h2.nights]).toEqual(['ready', 0]);
  });

  it('rackets pay nightly; aggressive rivals (≥ 40) hit unguarded ones; each guard protects three', () => {
    const calm = testCareer();
    racket(calm, 'market_row', 1);
    const r1 = dawn(calm);
    expect(r1.rackets[0].amount).toBeGreaterThanOrEqual(40);
    expect(r1.rackets[0].amount).toBeLessThanOrEqual(80);

    const guarded = testCareer((x) => { x.factions.copper_dogs.aggression = 80; });
    for (let i = 0; i < 3; i++) racket(guarded, 'market_row', i);
    hire(guarded, 'muscle', (m) => { m.assignment = 'guard'; });
    expect(dawn(guarded).rackets.every((l) => l.amount > 0)).toBe(true);

    const exposed = testCareer((x) => { x.factions.copper_dogs.aggression = 80; });
    for (let i = 0; i < 60; i++) racket(exposed, 'market_row', i);
    const hits = dawn(exposed).rackets.filter((l) => l.note?.startsWith('hit')).length;
    expect(hits).toBeGreaterThan(5);   // 25 % of 60 = 15 expected
    expect(hits).toBeLessThan(28);
  });

  it('captured districts pay tribute and the Copper Dogs perk raises racket income', () => {
    const c = testCareer((x) => { x.factions.rust_saints.defeated = true; x.factions.copper_dogs.defeated = true; });
    racket(c, 'flats', 1);
    const r = dawn(c);
    expect(r.tribute.map((t) => t.amount).sort()).toEqual([200, 220]);
    expect(r.rackets[0].amount).toBeGreaterThanOrEqual(50);
    expect(r.rackets[0].amount).toBeLessThanOrEqual(100);
  });

  it('heat decays by the district rate, +8 where you did no crime, ×1.5 with the Lawyer, +5 once the Ivory Ledger falls', () => {
    const decay = (edit: (c: Career) => void, crimeHere: boolean) => {
      const c = testCareer((x) => { x.districts.dockside.heat = 50; edit(x); });
      const log = newNightLog();
      if (crimeHere) log.crimeDistricts.add('dockside');
      dawn(c, log);
      return c.districts.dockside.heat;
    };
    const rate = DATA.district.dockside.heatDecay;
    expect(decay(() => {}, true)).toBe(50 - rate);
    expect(decay(() => {}, false)).toBe(50 - rate - 8);
    expect(decay((c) => { c.upgrades.push('lawyer'); }, false)).toBe(50 - (rate + 8) * 1.5);
    expect(decay((c) => { c.factions.ivory_ledger.defeated = true; }, false)).toBe(50 - rate - 8 - 5);
    const floor = testCareer();
    dawn(floor);
    expect(floor.districts.flats.heat).toBe(0);
  });

  it('untouched rivals regain 3 control (up to their start), and every rival cools off 15 aggression', () => {
    const c = testCareer((x) => {
      x.factions.copper_dogs.control = 40; x.factions.copper_dogs.aggression = 50;
      x.factions.rust_saints.control = 40; x.factions.rust_saints.touched = true; x.factions.rust_saints.downedTonight = -4;
    });
    dawn(c);
    expect(c.factions.copper_dogs.control).toBe(43);
    expect(c.factions.copper_dogs.aggression).toBe(35);
    expect(c.factions.rust_saints.control).toBe(40);
    expect(c.factions.rust_saints).toMatchObject({ touched: false, downedTonight: 0 });
    expect(c.factions.ivory_ledger.control).toBe(DATA.faction.ivory_ledger.startControl);
  });

  it('advances the career: next night, full health, no resume point, three headlines', () => {
    const c = testCareer((x) => { x.player.hp = 12; x.resume = { time: 100, carried: 0, safehouse: 1, hp: 12 }; });
    const log = newNightLog();
    log.headlines.push('Police make an arrest in The Flats.');
    const r = dawn(c, log);
    expect(c.night).toBe(2);
    expect(c.stats.nights).toBe(1);
    expect(c.player.hp).toBe(playerMaxHp(c));
    expect(c.resume).toBeNull();
    expect(r.headlines).toHaveLength(3);
    expect(r.headlines[0]).toBe('Police make an arrest in The Flats.');
  });

  it('is deterministic for the same night stream', () => {
    const make = () => {
      const c = testCareer((x) => { x.factions.copper_dogs.aggression = 70; });
      for (let i = 0; i < 8; i++) racket(c, 'market_row', i);
      hire(c, 'muscle', (m) => { m.assignment = 'hustle'; m.traits = ['loose_lips']; }, 'fixed');
      return c;
    };
    expect(dawn(make(), newNightLog(300), 's1')).toEqual(dawn(make(), newNightLog(300), 's1'));
  });
});
