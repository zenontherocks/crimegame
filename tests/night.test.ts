import { describe, expect, it } from 'vitest';
import { headlessGame, run } from './helpers/headless';
import { DATA } from '../src/data';
import type { NightReport } from '../src/systems/report';
import { setWanted } from '../src/systems/heat';
import { NIGHT_MINUTES } from '../src/systems/night';

describe('a whole night in the simulation (GDD B.16)', () => {
  it('runs from 21:00 to dawn, warns at 04:30 and hands over a report', () => {
    const g = headlessGame();
    let report: NightReport | null = null, reason = '';
    g.onNightEnd = (r, why) => { report = r; reason = why; };
    const L = DATA.progression.night.lengthSeconds;
    const warnAt = L * (1 - DATA.progression.night.dawnWarningMinutes / NIGHT_MINUTES); // 04:30
    run(g, warnAt - 1);
    expect(g.nightFlags.warned).toBe(false);
    run(g, 2);
    expect(g.nightFlags.warned).toBe(true);
    expect(report).toBeNull();
    run(g, L - warnAt + 1);
    expect(reason).toBe('dawn');
    expect(report!.night).toBe(1);
    expect(report!.headlines).toHaveLength(3);
    expect(g.career.night).toBe(2);
    expect(g.minutes).toBeGreaterThanOrEqual(NIGHT_MINUTES);
  });

  it('keeps the entity budgets (GDD A.4) through a sustained 5★ chase with the helicopter up', () => {
    const g = headlessGame((c) => { c.player.rep = 2000; });
    const most = { peds: 0, traffic: 0, parked: 0, police: 0, policeCars: 0, gang: 0 };
    let heli = false, broken = 0;
    for (let s = 0; s < 240; s++) {
      g.wanted.escape = 0;
      if (g.wanted.level < 5) setWanted(g, 5, 'test');
      if (g.setback) { g.setback = null; g.paused = false; } // keep the chase going after an arrest
      run(g, 0.5);
      heli ||= g.heli.active;
      const people = g.chars.filter((c) => !c.despawn), cars = g.vehicles.filter((v) => !v.despawn);
      most.peds = Math.max(most.peds, people.filter((c) => c.kind === 'ped' && !c.vehicle).length);
      most.police = Math.max(most.police, people.filter((c) => c.kind === 'police').length);
      most.gang = Math.max(most.gang, people.filter((c) => c.kind === 'gang').length);
      most.traffic = Math.max(most.traffic, cars.filter((v) => v.owner === 'civ' && v.driver).length);
      most.parked = Math.max(most.parked, cars.filter((v) => v.owner === 'civ' && !v.driver).length);
      most.policeCars = Math.max(most.policeCars, cars.filter((v) => v.owner === 'police').length);
      broken += people.filter((c) => !Number.isFinite(c.x + c.y + c.hp)).length + cars.filter((v) => !Number.isFinite(v.x + v.y + v.hp)).length;
    }
    expect(heli).toBe(true);
    expect(broken).toBe(0);
    expect(most.peds).toBeLessThanOrEqual(70);
    expect(most.traffic).toBeLessThanOrEqual(28);
    expect(most.parked).toBeLessThanOrEqual(90);
    expect(most.police).toBeLessThanOrEqual(DATA.heat.budget.officers);
    expect(most.policeCars).toBeLessThanOrEqual(DATA.heat.budget.vehicles);
    expect(most.gang).toBeLessThanOrEqual(30);
    expect(most.police).toBeGreaterThan(8); // the chase did happen
  });
});
