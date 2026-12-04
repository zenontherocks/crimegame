import { describe, expect, it } from 'vitest';
import { clearStreet, headlessGame, regrid, run } from './helpers/headless';
import { DATA } from '../src/data';
import type { Game } from '../src/game/game';
import { makeRecruit } from '../src/game/career';
import { Rng } from '../src/core/rng';
import { makeOfficer } from '../src/ai/police';
import { spawnPed } from '../src/ai/peds';
import { crime, districtTier, setWanted, updateHeat } from '../src/systems/heat';
import { endNightBy, NIGHT_MINUTES, updateNight } from '../src/systems/night';
import { encounterEligible, pickEncounter } from '../src/systems/encounters';

const H = DATA.heat;

/** A point `d` units in front of the player (they start facing away from the safehouse door, onto open ground). */
function ahead(g: Game, d: number) {
  const p = g.player;
  return { x: p.x + Math.cos(p.facing) * d, y: p.y + Math.sin(p.facing) * d };
}

function officerFacingPlayer(g: Game, d: number) {
  const at = ahead(g, d);
  const cop = makeOfficer(g, at.x, at.y);
  cop.facing = g.player.facing + Math.PI;
  regrid(g);
  return cop;
}

/** Step only the heat system (no AI moving people around, no new spawns). */
function heatFor(g: Game, seconds: number, dt = 0.05) {
  for (let t = 0; t < seconds - 1e-9; t += dt) { g.realTime += dt; regrid(g); updateHeat(g, dt); }
}

describe('district heat tiers (GDD B.8)', () => {
  it('maps 0–24 / 25–49 / 50–74 / 75–100 to Calm / Watchful / Hot / Lockdown', () => {
    expect([0, 24, 25, 49, 50, 74, 75, 100].map((h) => districtTier(h).id))
      .toEqual(['calm', 'calm', 'watchful', 'watchful', 'hot', 'hot', 'lockdown', 'lockdown']);
  });
});

describe('witnesses and wanted levels (GDD B.8)', () => {
  it('an officer who sees a crime raises wanted at once and the district takes the full heat', () => {
    const g = headlessGame();
    clearStreet(g);
    officerFacingPlayer(g, 40);
    const heat0 = g.career.districts.flats.heat;
    expect(crime(g, 'mugging', g.player.x, g.player.y)).toBe(true);
    expect(g.wanted.level).toBe(H.crimes.mugging.wanted);
    expect(g.career.districts.flats.heat).toBeCloseTo(heat0 + H.crimes.mugging.heat);
  });

  it('a crime nobody sees adds half the heat and no stars', () => {
    const g = headlessGame();
    clearStreet(g);
    regrid(g);
    const heat0 = g.career.districts.flats.heat;
    expect(crime(g, 'mugging', g.player.x, g.player.y)).toBe(false);
    expect(g.wanted.level).toBe(0);
    expect(g.career.districts.flats.heat).toBeCloseTo(heat0 + H.crimes.mugging.heat * H.unwitnessedHeatMult);
  });

  it('seen crimes in a Lockdown district start one star higher', () => {
    const g = headlessGame((c) => { c.districts.flats.heat = 80; });
    clearStreet(g);
    officerFacingPlayer(g, 40);
    crime(g, 'pickpocket', g.player.x, g.player.y);
    expect(g.wanted.level).toBe(H.crimes.pickpocket.wanted + 1);
  });

  it('a civilian witness flees, phones it in within 1.5 + 4–7 s, and the report sets wanted', () => {
    const g = headlessGame();
    clearStreet(g);
    const at = ahead(g, 40);
    const w = spawnPed(g, Math.floor(at.x / g.city.T), Math.floor(at.y / g.city.T));
    regrid(g);
    expect(crime(g, 'mugging', g.player.x, g.player.y)).toBe(true);
    expect(w.state).toBe('witness');
    expect(w.callTotal).toBeGreaterThanOrEqual(H.witness.callSeconds[0]);
    expect(w.callTotal).toBeLessThanOrEqual(H.witness.callSeconds[1]);
    expect(g.wanted.level).toBe(0);
    run(g, H.witness.fleeSeconds + w.callTotal + 0.3);
    expect(g.wanted.level).toBeGreaterThanOrEqual(1);
    expect(g.wanted.reason).toContain('reported');
  });

  it('witness calls are faster in hot districts and slower in a Hoodie', () => {
    const calls = (edit: Parameters<typeof headlessGame>[0]) => {
      const g = headlessGame(edit);
      clearStreet(g);
      const at = ahead(g, 40);
      const w = spawnPed(g, Math.floor(at.x / g.city.T), Math.floor(at.y / g.city.T));
      regrid(g);
      crime(g, 'pickpocket', g.player.x, g.player.y);
      return w.callTotal;
    };
    const [lo, hi] = H.witness.callSeconds;
    const hot = calls((c) => { c.districts.flats.heat = 55; });
    expect(hot).toBeGreaterThanOrEqual(lo / 1.3 - 1e-9);
    expect(hot).toBeLessThanOrEqual(hi / 1.3 + 1e-9);
    const hoodie = calls((c) => { c.player.outfit = 'outfit_hoodie'; });
    expect(hoodie).toBeGreaterThanOrEqual(lo * 1.3 - 1e-9);
    expect(hoodie).toBeLessThanOrEqual(hi * 1.3 + 1e-9);
  });

  it('knocking the caller down stops the report', () => {
    const g = headlessGame();
    clearStreet(g);
    const at = ahead(g, 40);
    const w = spawnPed(g, Math.floor(at.x / g.city.T), Math.floor(at.y / g.city.T));
    regrid(g);
    crime(g, 'mugging', g.player.x, g.player.y);
    w.down = 30;
    heatFor(g, 10);
    expect(w.call).toBe(-1);
    expect(g.wanted.level).toBe(0);
  });
});

describe('escaping (GDD B.8)', () => {
  const escapeAt = (edit: (g: Game) => void, stars = 2) => {
    const g = headlessGame();
    clearStreet(g);
    setWanted(g, stars, 'test');
    edit(g);
    let t = 0;
    while (g.wanted.level > 0 && t < 60) { heatFor(g, 0.05); t += 0.05; }
    return t;
  };

  it('unseen, the meter fills in the level’s escape time; hiding is 2.5× faster; overtime 1.5× slower', () => {
    const need = H.wanted[1].escapeSeconds;
    expect(escapeAt(() => {})).toBeCloseTo(need, 0);
    expect(escapeAt((g) => { g.wanted.hidden = true; })).toBeCloseTo(need / H.escape.hidingMult, 0);
    expect(escapeAt((g) => { g.time = (NIGHT_MINUTES * DATA.progression.night.lengthSeconds) / 480; })).toBeCloseTo(need * H.escape.overtimeMult, 0);
    expect(escapeAt(() => {}, 5)).toBeCloseTo(H.wanted[4].escapeSeconds, 0);
  });

  it('an Ex-Cop in the party fills the meter 15 % faster', () => {
    const g = headlessGame((c) => {
      const m = makeRecruit(new Rng('excop'), 'lookout', 0, 1, 'x1');
      m.traits = ['ex_cop'];
      c.crew.push(m); c.party = ['x1'];
    });
    expect(g.party).toHaveLength(1);
    clearStreet(g);
    setWanted(g, 2, 'test');
    let t = 0;
    while (g.wanted.level > 0 && t < 60) { heatFor(g, 0.05); t += 0.05; }
    expect(t).toBeCloseTo(H.wanted[1].escapeSeconds / 1.15, 0);
  });

  it('being seen by an officer resets the meter', () => {
    const g = headlessGame();
    clearStreet(g);
    setWanted(g, 2, 'test');
    heatFor(g, 5);
    expect(g.wanted.escape).toBeGreaterThan(4);
    officerFacingPlayer(g, 60);
    heatFor(g, 3);
    expect(g.wanted.escape).toBe(0);
    expect(g.wanted.level).toBe(2);
  });
});

describe('Pinched and Lights Out (GDD B.8)', () => {
  it('an officer next to a player who stands still cuffs them in 1.4 s; sprinting away prevents it', () => {
    const runner = headlessGame();
    clearStreet(runner);
    setWanted(runner, 1, 'test');
    officerFacingPlayer(runner, 15);
    runner.player.vx = 200;
    heatFor(runner, 3);
    expect(runner.setback).toBeNull();

    const g = headlessGame((c) => { c.districts.flats.heat = 40; c.player.banked = 3000; });
    g.log.carried = 420;
    clearStreet(g);
    setWanted(g, 1, 'test');
    officerFacingPlayer(g, 15);
    const t0 = g.time;
    heatFor(g, H.arrest.cuffSeconds - 0.1);
    expect(g.setback).toBeNull();
    heatFor(g, 0.2);
    expect(g.setback?.kind).toBe('pinched');
    expect(g.setback).toMatchObject({ lost: 420, fee: 300 });
    expect(g.log.carried).toBe(0);
    expect(g.career.player.banked).toBe(2700);
    expect(g.career.districts.flats.heat).toBe(40 + H.pinched.heatRelief);
    expect(g.wanted.level).toBe(0);
    expect(g.paused).toBe(true);
    expect(g.time - t0).toBeCloseTo((60 * DATA.progression.night.lengthSeconds) / NIGHT_MINUTES, 0);
    const station = g.city.buildings.find((b) => b.kind === 'police' && Math.hypot(b.door.x - g.player.x, b.door.y - g.player.y) < 40);
    expect(station).toBeDefined();
  });

  it('Pinched: the fee is 10 % of the bank (min $100, halved by the Lawyer) and party crew are jailed', () => {
    const g = headlessGame((c) => {
      c.upgrades.push('lawyer');
      const m = makeRecruit(new Rng('jail'), 'muscle', 0, 1, 'j1');
      c.crew.push(m); c.party = ['j1'];
    });
    endNightBy(g, 'pinched');
    expect(g.setback!.fee).toBe(50);
    const m = g.career.crew[0];
    expect([m.status, m.nights]).toEqual(['jailed', H.pinched.jailNights - 1]);
    expect(m.loyalty).toBe(DATA.crew.loyalty.start + DATA.crew.loyalty.jailed);
  });

  it('Lights Out: half the carried cash is gone and you wake at a clinic at half health', () => {
    const g = headlessGame();
    g.log.carried = 301;
    g.player.hp = 0;
    endNightBy(g, 'lightsOut');
    expect(g.setback?.kind).toBe('lightsOut');
    expect(g.log.carried).toBe(150);
    expect(g.player.hp).toBe(Math.round(g.player.maxHp * 0.5));
    expect(g.city.buildings.some((b) => b.kind === 'clinic' && Math.hypot(b.door.x - g.player.x, b.door.y - g.player.y) < 40)).toBe(true);
  });

  it('dawn ends the night only once you are unwanted (overtime until then)', () => {
    const g = headlessGame();
    let report = null as unknown;
    g.onNightEnd = (r) => { report = r; };
    g.time = DATA.progression.night.lengthSeconds - 0.01;
    g.wanted.level = 1;
    updateNight(g, 0.05);
    expect(g.nightFlags.overtime).toBe(true);
    expect(report).toBeNull();
    g.wanted.level = 0;
    updateNight(g, 0.05);
    expect(report).not.toBeNull();
    expect(g.career.night).toBe(2);
  });
});

describe('encounter director (GDD B.11)', () => {
  const picks = (g: Game, n = 60) => Array.from({ length: n }, (_, i) => pickEncounter(g, g.stream('director', i + 1), [], 0, {})?.def.id ?? '-');

  it('makes the same picks for the same seed and night, and different picks on another night', () => {
    const a = picks(headlessGame()), b = picks(headlessGame());
    expect(a).toEqual(b);
    expect(picks(headlessGame((c) => { c.night = 2; }))).not.toEqual(a);
  });

  it('only offers encounters at or below your rep tier', () => {
    const tier = (id: string) => DATA.encounter[id]?.tier ?? 0;
    expect(picks(headlessGame(), 200).every((id) => tier(id) === 0)).toBe(true);
    expect(picks(headlessGame((c) => { c.player.rep = 2000; }), 200).some((id) => tier(id) >= 1)).toBe(true);
  });

  it('respects heat windows and hour windows', () => {
    expect(picks(headlessGame(), 300)).not.toContain('crooked_cop');
    const hot = headlessGame((c) => { for (const d of Object.values(c.districts)) d.heat = 30; });
    expect(picks(hot, 300)).toContain('crooked_cop');

    const g = headlessGame((c) => { c.player.rep = 150; });
    const flats = g.city.districts.findIndex((d) => d.id === 'flats');
    expect(encounterEligible(g, DATA.encounter.dark_house, flats, null, null, null)).toBe(false); // 21:00
    g.time = (120 * DATA.progression.night.lengthSeconds) / 480;                                    // 23:00
    expect(encounterEligible(g, DATA.encounter.dark_house, flats, null, null, null)).toBe(true);
  });

  it('keeps at most four dynamic encounters alive while the night runs', () => {
    const g = headlessGame((c) => { c.player.rep = 1000; });
    let most = 0;
    for (let s = 0; s < 150; s++) {
      run(g, 1);
      most = Math.max(most, g.encounters.filter((e) => !e.fixed && e.status !== 'over').length);
    }
    expect(most).toBeGreaterThan(0);
    expect(most).toBeLessThanOrEqual(DATA.encounters.director.maxActive);
  });
});
