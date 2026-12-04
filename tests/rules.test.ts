import { describe, expect, it } from 'vitest';
import './helpers/headless';
import { testCareer } from './helpers/headless';
import { DATA } from '../src/data';
import type { RoleId } from '../src/data';
import { Rng } from '../src/core/rng';
import { makeRecruit, type Career, type CrewMember } from '../src/game/career';
import {
  approachCost, checkChance, checkSkill, costMult, minigameSetup, payoutRange, priceMult, requirementFails,
  tiersGained, wealthLevel, type RuleCtx,
} from '../src/systems/rules';

function member(role: RoleId, opts: { xp?: number; traits?: string[] } = {}): CrewMember {
  const m = makeRecruit(new Rng(`crew-${role}`), role, 0, 1, `c-${role}-${opts.xp ?? 0}`);
  m.traits = opts.traits ?? [];
  m.xp = opts.xp ?? 0;
  return m;
}

function ctx(edit?: (c: Career) => void, o: Partial<RuleCtx> = {}): RuleCtx {
  const district = o.district ?? DATA.district.flats;
  return {
    career: testCareer(edit), party: [], district, minutes: 0, inVehicle: false, owner: null, other: null,
    building: null, wealth: district.wealth, vehicleHotwireLevel: 0, ...o,
  };
}

describe('checks (GDD B.7)', () => {
  it('p = clamp(0.5 + 0.12 × (skill − DC), 5 %, 95 %)', () => {
    expect(checkChance(4, 4)).toBeCloseTo(0.5);
    expect(checkChance(6, 4)).toBeCloseTo(0.74);
    expect(checkChance(3, 4)).toBeCloseTo(0.38);
    expect(checkChance(10, 4)).toBe(0.95);
    expect(checkChance(0, 6)).toBe(0.05);
  });

  it('skill = attribute + best party role bonus + item/outfit/trait bonuses − Lockdown penalty', () => {
    expect(checkSkill(ctx(), 'charm')).toBe(2);
    // a level-1 Face adds +1 to Charm checks; at level 3 (+2); two helpers do not stack
    expect(checkSkill(ctx(undefined, { party: [member('face')] }), 'charm')).toBe(3);
    expect(checkSkill(ctx(undefined, { party: [member('face', { xp: 250 }), member('face')] }), 'charm')).toBe(4);
    // roles only help their own checks
    expect(checkSkill(ctx(undefined, { party: [member('muscle')] }), 'charm')).toBe(2);
    expect(checkSkill(ctx(undefined, { party: [member('muscle')] }), 'nerve')).toBe(3);
    // Sharp Suit: +1 Charm
    expect(checkSkill(ctx((c) => { c.player.outfit = 'outfit_suit'; }), 'charm')).toBe(3);
    // Crowbar: +2 on break-in checks that name it, only when owned
    expect(checkSkill(ctx(), 'brawn', 'crowbar')).toBe(2);
    expect(checkSkill(ctx((c) => { c.player.weapons.push('crowbar'); }), 'brawn', 'crowbar')).toBe(4);
    // Lightfoot: +1 Stealth
    expect(checkSkill(ctx(undefined, { party: [member('wheelman', { traits: ['lightfoot'] })] }), 'stealth')).toBe(3);
    // Lockdown (75+ heat): −1
    expect(checkSkill(ctx((c) => { c.districts.flats.heat = 80; }), 'charm')).toBe(1);
  });

  it('Night Owl adds +1 to every check after 01:00 only', () => {
    const party = [member('wheelman', { traits: ['night_owl'] })];
    expect(checkSkill(ctx(undefined, { party, minutes: 120 }), 'tech')).toBe(1); // 23:00
    expect(checkSkill(ctx(undefined, { party, minutes: 250 }), 'tech')).toBe(2); // 01:10
  });
});

describe('costs and prices (GDD B.12, B.13, B.14)', () => {
  it('Face and the Velvet Hand perk each cut bribes, fees and recruit costs by 20 %', () => {
    expect(costMult(ctx())).toBe(1);
    expect(costMult(ctx(undefined, { party: [member('face')] }))).toBeCloseTo(0.8);
    expect(costMult(ctx((c) => { c.factions.velvet_hand.defeated = true; }))).toBeCloseTo(0.8);
    expect(costMult(ctx((c) => { c.factions.velvet_hand.defeated = true; }, { party: [member('face')] }))).toBeCloseTo(0.64);
  });

  it('shop prices drop 2 % per point of Charm (outfit included), never below 60 %', () => {
    expect(priceMult(testCareer())).toBeCloseTo(0.96);
    expect(priceMult(testCareer((c) => { c.player.outfit = 'outfit_suit'; }))).toBeCloseTo(0.94);
    expect(priceMult(testCareer((c) => { c.player.attrs.charm = 40; }))).toBe(0.6);
  });

  it('Crooked Cop paperwork costs $120 × heat tier (at least one tier), less with a Face', () => {
    const paperwork = DATA.encounter.crooked_cop.approaches.find((a) => a.id === 'paperwork')!;
    expect(approachCost(ctx(), paperwork)).toBe(120);
    expect(approachCost(ctx((c) => { c.districts.flats.heat = 60; }), paperwork)).toBe(240);
    expect(approachCost(ctx((c) => { c.districts.flats.heat = 60; }, { party: [member('face')] }), paperwork)).toBe(192);
  });
});

describe('payouts (GDD B.7, B.10, B.12)', () => {
  it('scale with district wealth, the Fingers bonus on burglary and heists, and critical runs', () => {
    expect(payoutRange(ctx(), [60, 140], 'street')).toEqual([42, 98]);
    const spire = ctx(undefined, { district: DATA.district.the_spire });
    expect(payoutRange(spire, [100, 200], 'street')).toEqual([160, 320]);
    const fingers = ctx(undefined, { district: DATA.district.the_spire, party: [member('fingers')] });
    expect(payoutRange(fingers, [100, 200], 'burglary')).toEqual([176, 352]);
    expect(payoutRange(fingers, [100, 200], 'street')).toEqual([160, 320]);
    expect(payoutRange(spire, [100, 200], 'street', true)).toEqual([200, 400]);
  });

  it('systemic pickpocket difficulty rises with district wealth', () => {
    expect(wealthLevel(1, 0.7)).toBe(1);
    expect(wealthLevel(1, 1.25)).toBe(2);
    expect(wealthLevel(1, 1.8)).toBe(3);
    expect(wealthLevel(3, 1.8)).toBe(4);
  });
});

describe('minigame difficulty after crew, attributes and items (GDD B.10)', () => {
  it('lockpick: Lockpick Set adds a pick; Fingers widens the zone and adds a pick; Stealth widens the zone', () => {
    const base = minigameSetup(ctx(), 'lockpick', 2);
    const L = DATA.minigame.lockpick.levels[2];
    expect(base.params.picks).toBe(L.picks);
    expect(base.params.zone).toBeCloseTo(L.zone * (1 + 0.02 * 2));
    expect(minigameSetup(ctx((c) => { c.player.items.lockpick_set = 1; }), 'lockpick', 2).params.picks).toBe(L.picks + 1);
    const f = minigameSetup(ctx(undefined, { party: [member('fingers')] }), 'lockpick', 2);
    expect(f.params.picks).toBe(L.picks + 1);
    expect(f.params.zone).toBeCloseTo(L.zone * 1.12 * 1.04);
    expect(f.notes).toContain('Fingers helps');
  });

  it('hotwire: Slim Jim, Wheelman and Gearhead each remove a wire, down to the minimum', () => {
    const L = DATA.minigame.hotwire.levels[3];
    expect(minigameSetup(ctx(), 'hotwire', 3).params.length).toBe(L.length);
    expect(minigameSetup(ctx((c) => { c.player.items.slim_jim = 1; }), 'hotwire', 3).params.length).toBe(L.length - 1);
    const all = minigameSetup(ctx((c) => { c.player.items.slim_jim = 1; }, { party: [member('wheelman', { traits: ['gearhead'] })] }), 'hotwire', 3);
    expect(all.params.length).toBe(L.length - 3);
    const floor = minigameSetup(ctx((c) => { c.player.items.slim_jim = 1; }, { party: [member('wheelman', { traits: ['gearhead'] })] }), 'hotwire', 0);
    expect(floor.params.length).toBe(DATA.minigame.hotwire.mods.minLength);
  });

  it('hack: a Hacker shortens the sequence and adds time; Tech adds time', () => {
    const L = DATA.minigame.hack.levels[2];
    const h = minigameSetup(ctx(undefined, { party: [member('hacker')] }), 'hack', 2);
    expect(h.params.length).toBe(L.length - 1);
    expect(h.params.time).toBeCloseTo(L.time * 1.15 * (1 + 0.06 * 1));
  });

  it('intimidate: Nerve and a Muscle widen the band, capped at 50 %', () => {
    const L = DATA.minigame.intimidate.levels[1];
    expect(minigameSetup(ctx(), 'intimidate', 1).params.band).toBeCloseTo(L.band * (1 + 0.05 * 2));
    expect(minigameSetup(ctx(undefined, { party: [member('muscle')] }), 'intimidate', 1).params.band).toBeCloseTo(L.band * (1 + 0.1 + 0.12));
    expect(minigameSetup(ctx((c) => { c.player.attrs.nerve = 10; }, { party: [member('muscle', { xp: 900 })] }), 'intimidate', 0).params.band).toBe(0.5);
  });

  it('levels clamp to 0–4 and Quick Hands only makes locks, safes and hotwires instant', () => {
    expect(minigameSetup(ctx(), 'pickpocket', 9).level).toBe(4);
    for (const id of ['lockpick', 'safecrack', 'hotwire'] as const) expect(minigameSetup(ctx(), id, 1, true).instant).toBe(true);
    for (const id of ['hack', 'pickpocket', 'intimidate'] as const) expect(minigameSetup(ctx(), id, 1, true).instant).toBe(false);
  });
});

describe('requirements and tiers', () => {
  it('explain why an approach is unavailable', () => {
    const atm = { type: 'itemOrRole' as const, item: 'hacking_rig', role: 'hacker' as const };
    expect(requirementFails(ctx(), atm)).toBe('Needs Hacking Rig or a Hacker');
    expect(requirementFails(ctx((c) => { c.player.items.hacking_rig = 1; }), atm)).toBeNull();
    expect(requirementFails(ctx(undefined, { party: [member('hacker')] }), atm)).toBeNull();
    expect(requirementFails(ctx(), { type: 'tier', min: 2 })).toBe('Needs rep tier Crook');
    expect(requirementFails(ctx((c) => { c.player.rep = 450; }), { type: 'tier', min: 2 })).toBeNull();
    expect(requirementFails(ctx(), { type: 'inVehicle' })).toBe('You must be driving');
    expect(requirementFails(ctx(), { type: 'item', id: 'lockpick_set' })).toBe('Needs Lockpick Set');
  });

  it('counts the tiers crossed by a rep gain', () => {
    expect(tiersGained(0, 149)).toBe(0);
    expect(tiersGained(0, 150)).toBe(1);
    expect(tiersGained(100, 1000)).toBe(3);
  });
});
