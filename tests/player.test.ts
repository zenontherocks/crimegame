import { describe, expect, it } from 'vitest';
import { headlessGame, press, run } from './helpers/headless';
import { enterVehicle } from '../src/game/player';

describe('getting in and out of cars (GDD B.3, B.6)', () => {
  it('F gets you out of a car, and the same press never puts you straight back in', () => {
    const g = headlessGame();
    const p = g.player;
    const v = g.vehicles.filter((x) => x.owner === 'civ' && !x.driver && !x.wrecked)
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0];
    expect(v).toBeTruthy();
    g.paused = false;
    // the card under the player is rebuilt every 0.1 s; try the press at every phase of that cycle
    for (let phase = 0; phase < 4; phase++) {
      p.x = v.x; p.y = v.y;
      enterVehicle(g, v, 'steal');
      v.vx = 0; v.vy = 0;
      run(g, 0.2 + phase * 0.05);
      expect(p.vehicle).toBe(v);
      press(g, 'KeyF');
      expect(p.vehicle, `phase ${phase}`).toBeNull();
      run(g, 0.2);
      expect(p.vehicle, `phase ${phase}: back in the car without a new press`).toBeNull();
    }
  });
});
