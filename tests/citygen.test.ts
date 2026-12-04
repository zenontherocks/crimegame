import { describe, expect, it } from 'vitest';
import { generateCity } from '../src/world/citygen';
import { TILE, SOLID, FLAG, DIR_X, DIR_Y } from '../src/world/tiles';
import { DATA } from '../src/data';

const SEEDS = ['port-calder-1', 'alpha', 'bravo', 'charlie', '12345'];

describe('city generation', () => {
  it('is deterministic for a seed and varies between seeds', () => {
    const a = generateCity('port-calder-1'), b = generateCity('port-calder-1'), c = generateCity('another-seed');
    expect(Buffer.from(a.tiles).equals(Buffer.from(b.tiles))).toBe(true);
    expect(a.buildings.map((x) => x.kind + x.x + ',' + x.y)).toEqual(b.buildings.map((x) => x.kind + x.x + ',' + x.y));
    expect(Buffer.from(a.tiles).equals(Buffer.from(c.tiles))).toBe(false);
  });

  for (const seed of SEEDS) {
    describe(`seed ${seed}`, () => {
      const city = generateCity(seed);
      const { W, H } = city;
      const at = (x: number, y: number) => city.tiles[y * W + x];

      it('has a solid boundary on every map edge', () => {
        for (let x = 0; x < W; x++) { expect(SOLID[at(x, 0)]).toBe(1); expect(SOLID[at(x, H - 1)]).toBe(1); }
        for (let y = 0; y < H; y++) { expect(SOLID[at(0, y)]).toBe(1); expect(SOLID[at(W - 1, y)]).toBe(1); }
      });

      it('places every guaranteed service in its district', () => {
        DATA.districts.districts.forEach((d, i) => {
          for (const [kind, n] of Object.entries(d.services)) {
            const count = city.buildings.filter((b) => b.district === i && b.kind === kind).length;
            expect(count, `${d.id} ${kind}`).toBeGreaterThanOrEqual(n);
          }
        });
        for (const f of DATA.factions.factions) {
          expect(city.buildings.some((b) => b.kind === 'hq' && b.faction === f.id), f.id).toBe(true);
        }
      });

      it('has a connected road graph with symmetric arms and no dead ends', () => {
        const opp = (d: number) => (d + 2) % 4;
        for (const n of city.nodes) {
          const arms = n.arms.filter((a) => a >= 0).length;
          expect(arms).toBeGreaterThanOrEqual(2);
          n.arms.forEach((m, d) => { if (m >= 0) expect(city.nodes[m].arms[opp(d)]).toBe(n.id); });
          for (const [dx, dy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) expect(at(n.tx + dx, n.ty + dy)).toBe(TILE.ROAD);
        }
        const seen = new Set([0]); const q = [0];
        while (q.length) { const n = city.nodes[q.pop()!]; for (const m of n.arms) if (m >= 0 && !seen.has(m)) { seen.add(m); q.push(m); } }
        expect(seen.size).toBe(city.nodes.length);
      });

      it('has doors on building walls facing a walkable tile, all reachable on foot from the roads', () => {
        // flood fill over walkable tiles from a road node
        const reach = new Uint8Array(W * H);
        const start = city.nodes[0].ty * W + city.nodes[0].tx;
        const q = [start]; reach[start] = 1;
        while (q.length) {
          const i = q.pop()!; const x = i % W, y = (i / W) | 0;
          for (let d = 0; d < 4; d++) {
            const nx = x + DIR_X[d], ny = y + DIR_Y[d];
            if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
            const j = ny * W + nx;
            if (!reach[j] && !SOLID[city.tiles[j]]) { reach[j] = 1; q.push(j); }
          }
        }
        for (const b of city.buildings) {
          expect(at(b.door.tx, b.door.ty), `door tile of ${b.kind}`).toBe(TILE.BUILDING);
          expect(city.buildingAt[b.door.ty * W + b.door.tx]).toBe(b.id);
          const f = b.door.fy * W + b.door.fx;
          expect(SOLID[city.tiles[f]], `front of ${b.kind} ${b.name}`).toBe(0);
          expect(reach[f], `reachability of ${b.kind} ${b.name} in ${city.districts[b.district].id}`).toBe(1);
        }
        // every road, sidewalk and alley tile is part of the same walkable network
        for (let i = 0; i < W * H; i++) {
          const t = city.tiles[i];
          if (t === TILE.ROAD || t === TILE.SIDEWALK) expect(reach[i]).toBe(1);
        }
      });

      it('marks crosswalks only on road tiles and keeps location pools in range', () => {
        for (let i = 0; i < W * H; i++) if (city.flags[i] & FLAG.CROSSWALK) expect(city.tiles[i]).toBe(TILE.ROAD);
        city.sidewalks.forEach((list, d) => { expect(list.length).toBeGreaterThan(50); for (const i of list) expect(city.district[i]).toBe(d); });
        for (const p of city.parking) expect(SOLID[at(Math.floor(p.x / city.T), Math.floor(p.y / city.T))]).toBe(0);
        expect(city.sites.length).toBeGreaterThanOrEqual(2);
        for (const s of city.sites) expect(SOLID[at(s.gate.tx, s.gate.ty)]).toBe(0);
      });
    });
  }
});
