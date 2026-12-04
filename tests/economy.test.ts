import { describe, expect, it } from 'vitest';
import { clearStreet, headlessGame, regrid } from './helpers/headless';
import { DATA } from '../src/data';
import type { RoleId } from '../src/data';
import type { Game } from '../src/game/game';
import { Rng } from '../src/core/rng';
import { makeRecruit, playerMaxHp, type CrewMember } from '../src/game/career';
import { Vehicle } from '../src/entities/vehicle';
import {
  addRep, buy, buyBlocked, captureDistrict, changeControl, chopCar, chopQuote, hire, itemPrice, lose, memberDowned,
  respray, spend, wallet,
} from '../src/systems/economy';
import { applyOutcome, type Target } from '../src/systems/runner';
import {
  bail, bailCost, buyUpgrade, dismiss, garageCandidate, giveWeapon, midNightSnapshot, partyBlocked, spendPoint,
  storeInGarage, toggleParty, upgradeBlocked,
} from '../src/systems/safehouse';
import { homeSafehouse } from '../src/systems/spawn';
import { setWanted } from '../src/systems/heat';

function recruit(role: RoleId, id: string, edit?: (m: CrewMember) => void): CrewMember {
  const m = makeRecruit(new Rng(`e-${id}`), role, 0, 1, id);
  m.traits = [];
  edit?.(m);
  return m;
}

function carNear(g: Game, model: string, dx = 60) {
  const p = g.player;
  const v = new Vehicle(DATA.vehicle[model], p.x + Math.cos(p.facing) * dx, p.y + Math.sin(p.facing) * dx, 0, DATA.vehicle[model].colors[0], 'player');
  g.vehicles.push(v);
  return v;
}

const here = (g: Game): Target => ({
  kind: 'encounter', enc: null, person: null, vehicle: null, x: g.player.x, y: g.player.y,
  district: g.district(g.player.x, g.player.y), building: null,
});

describe('cash (GDD B.2, B.14)', () => {
  it('spends carried cash before banked cash and refuses when short', () => {
    const g = headlessGame();
    g.log.carried = 100;
    expect(wallet(g)).toBe(350);
    expect(spend(g, 150, 'Test')).toBe(true);
    expect([g.log.carried, g.career.player.banked]).toEqual([0, 200]);
    expect(spend(g, 201, 'Too much')).toBe(false);
    expect([g.log.carried, g.career.player.banked]).toEqual([0, 200]);
    lose(g, 500);
    expect(g.career.player.banked).toBe(0);
  });

  it('a score pays the base range × district wealth and adds rep and heat where it happened', () => {
    const g = headlessGame();
    clearStreet(g);
    regrid(g);
    const heat0 = g.career.districts.flats.heat;
    applyOutcome(g, { text: '', cash: [100, 100], rep: 12, heat: 6 }, here(g), 'street', false, 'Test score');
    expect(g.log.carried).toBe(70); // The Flats: wealth 0.7
    expect(g.career.player.rep).toBe(12);
    expect(g.career.districts.flats.heat).toBeCloseTo(heat0 + 6);
    applyOutcome(g, { text: '', cash: [100, 100] }, here(g), 'street', true, 'Flawless');
    expect(g.log.carried).toBe(70 + Math.round(70 * 1.25));
  });

  it('a new rep tier grants an attribute point; party crew earn the rep as XP', () => {
    const g = headlessGame((c) => { c.crew.push(recruit('muscle', 'm1')); c.party = ['m1']; });
    addRep(g, 149);
    expect(g.career.player.points).toBe(0);
    addRep(g, 1);
    expect(g.career.player.points).toBe(1);
    expect(g.log.partyRep.m1).toBe(150);
    addRep(g, 2000);
    expect(g.career.player.points).toBe(4);
  });
});

describe('shops (GDD B.14)', () => {
  it('prices include the Charm discount; tier, ownership and ammo rules apply', () => {
    const g = headlessGame((c) => { c.player.banked = 5000; });
    expect(itemPrice(g, 'lockpick_set')).toBe(Math.round(200 * 0.96));
    expect(buyBlocked(g, 'pistol')).toBe('Needs Hustler');
    expect(buyBlocked(g, 'ammo_pistol')).toBe('Needs Hustler');
    expect(buy(g, 'bat')).toBe(true);
    expect(g.player.weapon).toBe('bat');
    expect(buyBlocked(g, 'bat')).toBe('Owned');
    g.career.player.rep = 150;
    expect(buyBlocked(g, 'ammo_pistol')).toBe('Needs the Snub Pistol');
    expect(buy(g, 'pistol')).toBe(true);
    expect(g.player.mag).toBe(DATA.weapon.pistol.magazine);
    expect(buy(g, 'lockpick_set')).toBe(true);
    expect(g.career.player.items.lockpick_set).toBe(1);
    expect(g.career.player.banked).toBe(5000 - itemPrice(g, 'bat') - itemPrice(g, 'pistol') - itemPrice(g, 'lockpick_set'));
  });

  it('hiring needs a free bunk (3 at the start) and the signing fee', () => {
    const g = headlessGame((c) => { c.player.banked = 2000; });
    for (let i = 0; i < 3; i++) expect(hire(g, recruit('lookout', `l${i}`), 200)).toBe(true);
    expect(hire(g, recruit('lookout', 'l3'), 200)).toBe(false);
    expect(g.career.crew).toHaveLength(3);
    expect(g.career.player.banked).toBe(1400);
  });
});

describe('chop and paint shops (GDD B.6)', () => {
  it('pays value × condition (min 30 %), less for hot cars, refuses police cars and hot cars while wanted', () => {
    const g = headlessGame();
    const v = carNear(g, 'brawler_gt');
    expect(chopQuote(g, v).amount).toBe(900);
    v.hp = v.def.hp * 0.5;
    expect(chopQuote(g, v).amount).toBe(450);
    v.hp = 1;
    expect(chopQuote(g, v).amount).toBe(270);
    v.hp = v.def.hp; v.hot = true;
    expect(chopQuote(g, v).amount).toBe(720);
    setWanted(g, 1, 'test');
    expect(chopQuote(g, v).reason).toMatch(/lose the cops/);
    expect(chopQuote(g, carNear(g, 'cpd_interceptor')).reason).toMatch(/police or armored/);
    expect(chopQuote(g, carNear(g, 'vault_hauler')).reason).toMatch(/police or armored/);
  });

  it('the Rust Saints perk adds 20 %; a chop order doubles the payout and pays its rep and heat', () => {
    const g = headlessGame((c) => { c.factions.rust_saints.defeated = true; });
    const v = carNear(g, 'corva_sedan');
    expect(chopQuote(g, v).amount).toBe(Math.round(450 * 1.2));
    const flats = g.city.districts.findIndex((d) => d.id === 'flats');
    g.chopOrder = { model: 'corva_sedan', mult: 2, rep: 9, heat: 2, district: flats };
    const heat0 = g.career.districts.flats.heat;
    expect(chopQuote(g, v)).toMatchObject({ amount: Math.round(450 * 1.2 * 2), order: true });
    expect(chopCar(g, v)).toBe(true);
    expect(g.chopOrder).toBeNull();
    expect(g.career.player.rep).toBe(9);
    expect(g.career.districts.flats.heat).toBeCloseTo(heat0 + 2);
    expect(g.log.carried).toBe(Math.round(450 * 1.2 * 2));
  });

  it('a $250 respray clears the hot flag, and the wanted level if no officer sees it', () => {
    const g = headlessGame();
    clearStreet(g);
    regrid(g);
    const v = carNear(g, 'corva_sedan');
    v.hot = true;
    setWanted(g, 2, 'test');
    expect(respray(g, v)).toBe(true);
    expect(v.hot).toBe(false);
    expect(g.wanted.level).toBe(0);
    expect(g.career.player.banked).toBe(0);
  });
});

describe('turf (GDD B.13)', () => {
  it('each rival downed costs them 1 control (10 a night at most) and adds 5 aggression', () => {
    const g = headlessGame();
    const start = g.career.factions.copper_dogs.control;
    for (let i = 0; i < 15; i++) memberDowned(g, 'copper_dogs');
    expect(g.career.factions.copper_dogs.control).toBe(start - 10);
    expect(g.career.factions.copper_dogs.aggression).toBe(75);
    expect(g.career.factions.copper_dogs.touched).toBe(true);
  });

  it('opens the showdown at 25 % and capturing all four districts crowns you', () => {
    const g = headlessGame();
    changeControl(g, 'rust_saints', -60);
    expect(g.banners.some((b) => b.title === 'SHOWDOWN')).toBe(true);
    let crowned = 0;
    g.onCrowned = () => { crowned++; };
    captureDistrict(g, 'rust_saints');
    expect(g.career.factions.rust_saints).toMatchObject({ defeated: true, control: 0 });
    expect(g.career.districts.dockside.safehouse).toBe(true);
    expect(crowned).toBe(0);
    for (const f of ['copper_dogs', 'velvet_hand', 'ivory_ledger']) captureDistrict(g, f);
    expect(crowned).toBe(1);
    expect(g.career.crowned).toBe(true);
    expect(g.policeMult()).toBeCloseTo(DATA.progression.tiers[0].policeMult * DATA.factions.rules.kingpinPoliceMult);
  });
});

describe('safehouse management (GDD B.12, B.14)', () => {
  it('limits the party by rep tier and keeps injured and jailed crew home', () => {
    const g = headlessGame((c) => {
      c.crew.push(recruit('muscle', 'a'), recruit('face', 'b'), recruit('hacker', 'h', (m) => { m.status = 'injured'; m.nights = 2; }));
    });
    const c = g.career;
    expect(toggleParty(c, 'a')).toBe(true);
    expect(partyBlocked(c, c.crew[1])).toBe('Party full (1 at this tier)');
    expect(toggleParty(c, 'b')).toBe(false);
    c.player.rep = 450;
    expect(toggleParty(c, 'b')).toBe(true);
    expect(partyBlocked(c, c.crew[2])).toBe('Injured (2 nights)');
    expect(toggleParty(c, 'a')).toBe(true);
    expect(c.party).toEqual(['b']);
  });

  it('bail costs $200 per night left (less with a Face) and frees the member', () => {
    const g = headlessGame((c) => {
      c.player.banked = 1000;
      c.crew.push(recruit('muscle', 'j', (m) => { m.status = 'jailed'; m.nights = 2; }), recruit('face', 'f'));
    });
    const c = g.career;
    expect(bailCost(c, c.crew[0])).toBe(400);
    c.party = ['f'];
    expect(bailCost(c, c.crew[0])).toBe(320);
    expect(bail(g, 'j')).toBe(true);
    expect(c.crew[0]).toMatchObject({ status: 'ready', nights: 0 });
    expect(c.player.banked).toBe(680);
    expect(dismiss(g, 'f')).toBe(true);
    expect(c.party).toEqual([]);
  });

  it('crew can carry only weapon types the gang owns', () => {
    const g = headlessGame((c) => { c.crew.push(recruit('muscle', 'w')); });
    expect(giveWeapon(g.career, 'w', 'bat')).toBe(false);
    g.career.player.weapons.push('bat');
    expect(giveWeapon(g.career, 'w', 'bat')).toBe(true);
    expect(giveWeapon(g.career, 'w', 'fists')).toBe(true);
    expect(giveWeapon(g.career, 'w', 'laser')).toBe(false);
  });

  it('attribute points cap at 10; Brawn also raises current health', () => {
    const g = headlessGame((c) => { c.player.points = 2; c.player.attrs.tech = 10; });
    const c = g.career;
    const hp = c.player.hp;
    expect(spendPoint(c, 'tech')).toBe(false);
    expect(spendPoint(c, 'brawn')).toBe(true);
    expect(c.player.hp).toBe(hp + DATA.progression.attributeEffects.brawnHp);
    expect(c.player.hp).toBe(playerMaxHp(c));
    expect(spendPoint(c, 'charm')).toBe(true);
    expect(spendPoint(c, 'charm')).toBe(false);
  });

  it('upgrades need cash and their prerequisite', () => {
    const g = headlessGame((c) => { c.player.banked = 3000; });
    expect(upgradeBlocked(g, 'bunks_2')).toBe('Needs Extra Bunks');
    expect(buyUpgrade(g, 'bunks_1')).toBe(true);
    expect(buyUpgrade(g, 'bunks_2')).toBe(true);
    expect(upgradeBlocked(g, 'bunks_2')).toBe('Owned');
    expect(upgradeBlocked(g, 'lawyer')).toBe('Not enough cash');
    expect(g.career.player.banked).toBe(200);
  });

  it('the garage keeps the last car you drove if it is parked by the door, clean and not a police car', () => {
    const g = headlessGame();
    const home = homeSafehouse(g);
    const v = carNear(g, 'brawler_gt', 50);
    g.lastCar = v;
    expect(garageCandidate(g, home).reason).toMatch(/Buy the Garage/);
    g.career.upgrades.push('garage');
    v.hot = true;
    expect(garageCandidate(g, home).reason).toMatch(/hot/);
    v.hot = false;
    const cop = carNear(g, 'cpd_interceptor', 50);
    g.lastCar = cop;
    expect(garageCandidate(g, home).reason).toMatch(/Police and armored/);
    g.lastCar = v;
    v.x += 600;
    expect(garageCandidate(g, home).reason).toMatch(/closer/);
    v.x -= 600;
    expect(storeInGarage(g, home)).toBe(true);
    expect(g.career.garage).toEqual({ model: 'brawler_gt', color: v.color, hp: v.def.hp });
    expect(garageCandidate(g, home).reason).toMatch(/already/);
  });

  it('a mid-night save copies the career with the loaded magazine back in the reserve and a resume point', () => {
    const g = headlessGame((c) => { c.player.weapons.push('pistol'); c.player.ammo.ammo_pistol = 10; c.player.equipped = 'pistol'; });
    g.log.carried = 75;
    g.player.hp = 40;
    const home = homeSafehouse(g);
    const mag = g.player.mag;
    expect(mag).toBeGreaterThan(0);
    const snap = midNightSnapshot(g, home);
    expect(snap.player.ammo.ammo_pistol).toBe(g.career.player.ammo.ammo_pistol + mag);
    expect(snap.resume).toEqual({ time: g.time, carried: 75, safehouse: home.id, hp: 40 });
    expect(g.career.resume).toBeNull();
  });
});
