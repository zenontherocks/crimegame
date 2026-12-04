import { describe, expect, it } from 'vitest';
import { headlessGame, run } from './helpers/headless';
import { DATA } from '../src/data';
import type { EncounterDef } from '../src/data';
import type { Game } from '../src/game/game';
import { Rng } from '../src/core/rng';
import { fixedAt, spawnEncounter } from '../src/systems/encounters';
import { setWanted } from '../src/systems/heat';

/** Districts an encounter can appear in, by its data. */
function homes(g: Game, def: EncounterDef): number[] {
  return g.city.districts.map((d, i) => ({ d, i }))
    .filter(({ d }) => (def.districts ? (def.districts[d.id] ?? 0) > 0 : def.anyDistrict || (def.rivalTurf ? !!d.faction : true)))
    .map(({ i }) => i);
}

/** Stand on a sidewalk in the middle of a district. */
function moveInto(g: Game, district: number, k: number) {
  const pool = g.city.sidewalks[district];
  const t = pool[Math.floor(((k + 1) / 7) * pool.length) % pool.length];
  g.player.x = ((t % g.city.W) + 0.5) * g.city.T;
  g.player.y = (Math.floor(t / g.city.W) + 0.5) * g.city.T;
  g.cam.snap(g.player.x, g.player.y);
}

describe('every encounter can happen in the generated city (GDD B.11)', () => {
  const g = headlessGame((c) => { c.player.rep = 2000; });
  g.onForcedEncounter = null; // place ambushes without starting the fight

  for (const def of DATA.encounters.encounters.filter((e) => e.kind !== 'fixed')) {
    it(`${def.id}: finds a place (${def.location ?? 'sidewalk'}) and its actors behave for a few seconds`, () => {
      let placed = null as ReturnType<typeof spawnEncounter>;
      for (const d of homes(g, def)) {
        for (let k = 0; k < 6 && !placed; k++) {
          moveInto(g, d, k);
          g.encounters = [];
          placed = spawnEncounter(g, def, d, new Rng(`${def.id}/${d}/${k}`), { maxDist: 1300, owner: def.special === 'ambush' ? 'rust_saints' : undefined });
        }
        if (placed) break;
      }
      expect(placed, `${def.id} could not be placed in any of its districts`).not.toBeNull();
      expect(placed!.actors.length + placed!.vehicles.length + placed!.props.length).toBeGreaterThan(0);
      g.paused = false;
      run(g, 2);
      expect(g.player.hp).toBeGreaterThanOrEqual(0);
    });
  }

  it('every fixed encounter has at least one building to live on (when its conditions hold)', () => {
    g.time = (180 * DATA.progression.night.lengthSeconds) / 480; // midnight: inside every hour window
    for (const f of Object.values(g.career.factions)) f.control = 20; // weakened rivals: HQs open, pitches possible
    for (const def of DATA.encounters.encounters.filter((e) => e.kind === 'fixed')) {
      const at = g.city.buildings.filter((b) => fixedAt(g, b).some((d) => d.id === def.id));
      expect(at.length, def.id).toBeGreaterThan(0);
    }
  });
});

describe('the police checkpoint (encounter 19)', () => {
  function atCheckpoint(edit?: (g: Game) => void) {
    const g = headlessGame((c) => { c.player.rep = 2000; });
    g.onForcedEncounter = null;
    const def = DATA.encounter.checkpoint;
    let placed = null as ReturnType<typeof spawnEncounter>;
    for (let d = 0; d < g.city.districts.length && !placed; d++) {
      for (let k = 0; k < 6 && !placed; k++) { moveInto(g, d, k); g.encounters = []; placed = spawnEncounter(g, def, d, new Rng(`cp/${d}/${k}`), { maxDist: 1300 }); }
    }
    expect(placed).not.toBeNull();
    const cop = placed!.actors[0];
    g.player.x = cop.x; g.player.y = cop.y; // right next to the sergeant: in range and in sight
    edit?.(g);
    g.paused = false;
    run(g, 0.2);
    return g;
  }

  it('flags you when you pass it wanted: the wanted level comes from its failure outcome', () => {
    const g = atCheckpoint((g) => setWanted(g, 1, 'test'));
    expect(DATA.encounter.checkpoint.failure?.wanted).toBe(2);
    expect(g.wanted.level).toBe(DATA.encounter.checkpoint.failure!.wanted);
    expect(g.wanted.reason).toBe(DATA.encounter.checkpoint.failure!.text);
  });

  it('lets a clean player through, and a greased sergeant waves a wanted one through', () => {
    expect(atCheckpoint().wanted.level).toBe(0);
    expect(atCheckpoint((g) => { setWanted(g, 1, 'test'); g.wavedThrough = true; }).wanted.level).toBe(1);
  });
});
