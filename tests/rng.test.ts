import { describe, expect, it } from 'vitest';
import { Rng, hashInt, stream } from '../src/core/rng';

const draw = (r: Rng, n = 20) => Array.from({ length: n }, () => r.next());

describe('seeded RNG', () => {
  it('repeats the same sequence for the same seed and differs between seeds', () => {
    expect(draw(new Rng('port-calder-1'))).toEqual(draw(new Rng('port-calder-1')));
    expect(draw(new Rng('port-calder-1'))).not.toEqual(draw(new Rng('port-calder-2')));
    expect(hashInt('a', 1)).toBe(hashInt('a', 1));
    expect(hashInt('a', 1)).not.toBe(hashInt('a', 2));
  });

  it('stays in range: next() in [0, 1), int() inclusive at both ends', () => {
    const r = new Rng('range');
    const seen = new Set<number>();
    for (let i = 0; i < 5000; i++) {
      const x = r.next();
      expect(x).toBeGreaterThanOrEqual(0);
      expect(x).toBeLessThan(1);
      const k = r.int(3, 7);
      expect(Number.isInteger(k)).toBe(true);
      seen.add(k);
    }
    expect([...seen].sort()).toEqual([3, 4, 5, 6, 7]);
  });

  it('weighted() skips zero weights, returns undefined with no weight, and follows the weights', () => {
    const r = new Rng('weights');
    expect(r.weighted([['a', 0], ['b', -1]])).toBeUndefined();
    const counts: Record<string, number> = { a: 0, b: 0, c: 0 };
    for (let i = 0; i < 20000; i++) counts[r.weighted([['a', 1], ['b', 3], ['c', 0]])!]++;
    expect(counts.c).toBe(0);
    expect(counts.b / counts.a).toBeGreaterThan(2.6);
    expect(counts.b / counts.a).toBeLessThan(3.4);
  });

  it('forks independent, reproducible streams', () => {
    const a = new Rng('root').fork('traffic'), b = new Rng('root').fork('traffic'), c = new Rng('root').fork('peds');
    expect(draw(a)).toEqual(draw(b));
    expect(draw(new Rng('root').fork('traffic'))).not.toEqual(draw(c));
    expect(stream('seed', 'night', 3)).toBe('seed|night|3');
  });

  it('shuffles deterministically without losing elements', () => {
    const a = new Rng('s').shuffle([1, 2, 3, 4, 5, 6]), b = new Rng('s').shuffle([1, 2, 3, 4, 5, 6]);
    expect(a).toEqual(b);
    expect([...a].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
