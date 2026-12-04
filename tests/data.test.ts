import { describe, it, expect } from 'vitest';
import { DATA, validateData } from '../src/data';

describe('data tables', () => {
  it('have no broken cross-references', () => {
    expect(validateData()).toEqual([]);
  });
  it('define at least 25 encounters, 6 roles, 6 districts, 6 minigames', () => {
    expect(DATA.encounters.encounters.length).toBeGreaterThanOrEqual(25);
    expect(DATA.crew.roles).toHaveLength(6);
    expect(DATA.districts.districts).toHaveLength(6);
    expect(DATA.minigames.minigames).toHaveLength(6);
    expect(DATA.factions.factions).toHaveLength(4);
  });
  it('gives every crew role at least one approach it improves', () => {
    for (const r of DATA.crew.roles) {
      const helped = DATA.encounters.encounters.some((e) => e.crewEdge.includes(r.id));
      expect(helped, r.id).toBe(true);
    }
  });
  it('uses every minigame in at least one encounter', () => {
    const used = new Set<string>();
    for (const e of DATA.encounters.encounters) for (const a of e.approaches) {
      if (a.minigame) used.add(a.minigame);
      for (const s of a.stages ?? []) if (s.minigame) used.add(s.minigame);
    }
    for (const m of DATA.minigames.minigames) expect(used.has(m.id), m.id).toBe(true);
  });
});
