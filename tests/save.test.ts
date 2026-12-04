import { beforeEach, describe, expect, it } from 'vitest';
import { testCareer } from './helpers/headless';
import { makeRecruit, SAVE_VERSION } from '../src/game/career';
import { Rng } from '../src/core/rng';
import {
  deleteSlot, exportText, importText, latestSlot, listSlots, loadCareer, loadSettings, migrate, parseCareer,
  saveCareer, saveSettings, useStorage, type KV,
} from '../src/game/save';

class Store implements KV {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

let store: Store;
beforeEach(() => { store = new Store(); useStorage(store); });

describe('saves (GDD A.5, B.19)', () => {
  it('round-trips a career through a slot', () => {
    const c = testCareer((x) => {
      x.night = 4; x.player.banked = 1234; x.player.rep = 480; x.player.weapons.push('bat');
      x.districts.dockside.heat = 42; x.factions.rust_saints.control = 51; x.upgrades.push('garage');
      x.garage = { model: 'brawler_gt', color: '#aa2233', hp: 90 };
      x.flags.lastSafehouse = 7;
    });
    expect(saveCareer(c)).toBe(true);
    expect(store.m.has('gutter-crown/save/0')).toBe(true);
    expect(loadCareer(0)).toEqual(c);
    expect(loadCareer(1)).toBeNull();
  });

  it('keeps a mid-night resume point', () => {
    const c = testCareer((x) => { x.resume = { time: 200, carried: 340, safehouse: 3, hp: 61 }; });
    saveCareer(c);
    expect(loadCareer(0)!.resume).toEqual({ time: 200, carried: 340, safehouse: 3, hp: 61 });
  });

  it('migrates a version-1 save: fills new fields and drops retired ones', () => {
    const career = testCareer((x) => { x.crew.push(makeRecruit(new Rng('v1'), 'muscle', 0, 1, 'c1')); x.party = ['c1']; });
    const v1 = JSON.parse(JSON.stringify(career)) as Record<string, unknown>;
    v1.version = 1;
    delete v1.cooldowns; delete v1.counter; delete v1.resume;
    (v1 as { pending?: unknown }).pending = [];
    const c = migrate(v1);
    expect(c.version).toBe(SAVE_VERSION);
    expect(c.cooldowns).toEqual({});
    expect(c.resume).toBeNull();
    expect(c.counter).toBe(2); // new crew ids must not collide with the one already hired
    expect(c.crew[0].name).toBe(career.crew[0].name);
    expect((c as unknown as { pending?: unknown }).pending).toBeUndefined();
  });

  it('fills districts and factions missing from an old save and keeps what it has', () => {
    const raw = JSON.parse(JSON.stringify(testCareer())) as { districts: Record<string, unknown>; factions: Record<string, unknown>; player: { banked: number } };
    delete raw.districts.dockside;
    delete raw.factions.ivory_ledger;
    raw.player.banked = 999;
    const c = migrate(raw as unknown as Record<string, unknown>);
    expect(c.districts.dockside).toBeDefined();
    expect(c.factions.ivory_ledger.control).toBeGreaterThan(0);
    expect(c.player.banked).toBe(999);
  });

  it('refuses saves from a newer version, broken JSON and damaged careers with a readable message', () => {
    expect(() => parseCareer(JSON.stringify({ ...testCareer(), version: SAVE_VERSION + 1 }))).toThrow(/newer version/);
    expect(() => parseCareer('{not json')).toThrow(/JSON could not be read/);
    expect(() => parseCareer('42')).toThrow(/Not a valid save/);
    const bad = testCareer();
    (bad.player as { weapons: string[] }).weapons.push('laser_rifle');
    bad.party = ['ghost'];
    expect(() => parseCareer(JSON.stringify(bad))).toThrow(/damaged: .*party lists unknown crew/);
  });

  it('lists a corrupt slot as an error without hiding the good ones', () => {
    saveCareer(testCareer());
    store.setItem('gutter-crown/save/1', '{"version": 2, "seed": ');
    const slots = listSlots();
    expect(slots[0].career).not.toBeNull();
    expect(slots[1].career).toBeNull();
    expect(slots[1].error).toMatch(/JSON/);
    expect(slots[2]).toEqual({ slot: 2, career: null, error: null });
  });

  it('continues from the most recently saved slot', async () => {
    const a = testCareer((x) => { x.slot = 0; x.night = 2; });
    const b = testCareer((x) => { x.slot = 2; x.night = 9; });
    saveCareer(a);
    await new Promise((r) => setTimeout(r, 5));
    saveCareer(b);
    expect(latestSlot()!.night).toBe(9);
    deleteSlot(2);
    expect(latestSlot()!.night).toBe(2);
  });

  it('exports and imports into another slot', () => {
    const c = testCareer((x) => { x.night = 6; x.gang.name = 'Harbor Rats'; });
    const text = exportText(c);
    const imported = importText(text, 2);
    expect(imported.slot).toBe(2);
    expect(loadCareer(2)!.gang.name).toBe('Harbor Rats');
    expect(() => importText('nonsense', 1)).toThrow();
    expect(loadCareer(1)).toBeNull();
  });

  it('reports a failed write instead of throwing (storage full)', () => {
    useStorage({ getItem: () => null, setItem: () => { throw new Error('QuotaExceededError'); }, removeItem: () => {} });
    expect(saveCareer(testCareer())).toBe(false);
  });

  it('merges stored settings over the defaults and survives garbage', () => {
    expect(loadSettings().master).toBe(0.8);
    saveSettings({ ...loadSettings(), music: 0.1, reducedFlashing: true });
    expect(loadSettings()).toMatchObject({ music: 0.1, reducedFlashing: true, sfx: 0.8 });
    store.setItem('gutter-crown/settings', '{oops');
    expect(loadSettings().music).toBe(0.5);
  });
});
