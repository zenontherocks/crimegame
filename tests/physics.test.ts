import { describe, expect, it } from 'vitest';
import { SEED } from './helpers/headless';
import { DATA } from '../src/data';
import { generateCity } from '../src/world/citygen';
import { SOLID } from '../src/world/tiles';
import { stepVehicle, Vehicle } from '../src/entities/vehicle';

const city = generateCity(SEED);
const { W, H, T } = city;
const solid = (tx: number, ty: number) => tx < 0 || ty < 0 || tx >= W || ty >= H || SOLID[city.tiles[ty * W + tx]] === 1;
const solidAt = (x: number, y: number) => solid(Math.floor(x / T), Math.floor(y / T));

/** An east-west corridor three tiles tall with no solid tiles; optionally ending at a wall. */
function corridor(minLen: number, endsAtWall: boolean): { ty: number; x0: number; x1: number } {
  let best: { ty: number; x0: number; x1: number } | null = null;
  for (let ty = 2; ty < H - 2; ty++) {
    let start = -1;
    for (let tx = 0; tx < W; tx++) {
      const open = !solid(tx, ty - 1) && !solid(tx, ty) && !solid(tx, ty + 1);
      if (open && start < 0) start = tx;
      if (!open && start >= 0) {
        const len = tx - start;
        if (len >= minLen && (!endsAtWall || solid(tx, ty))) {
          if (endsAtWall) return { ty, x0: start, x1: tx };
          if (!best || len > best.x1 - best.x0) best = { ty, x0: start, x1: tx };
        }
        start = -1;
      }
    }
  }
  if (!best) throw new Error('no corridor found');
  return best;
}

function car(model: string, x: number, y: number, angle = 0) {
  const v = new Vehicle(DATA.vehicle[model], x, y, angle, '#ffffff', 'player');
  v.sleep = false;
  return v;
}

/** The engine runs two physics substeps per frame and clamps a frame to 50 ms: 25 ms is the worst substep. */
const SUB = 0.025;

describe('driving model (GDD B.6)', () => {
  it('accelerates to, and never beyond, each model’s top speed (Wheelman: +8 %)', () => {
    const c = corridor(80, false);
    for (const def of DATA.vehicles.vehicles) {
      for (const speedMult of [1, DATA.role.wheelman.mods.carSpeedMult!]) {
        const v = car(def.id, (c.x0 + 2) * T, (c.ty + 0.5) * T);
        v.input.throttle = 1;
        let top = 0;
        for (let t = 0; t < 14 && v.x < (c.x1 - 6) * T; t += SUB) {
          stepVehicle(city, v, SUB, { speedMult, handlingMult: 1 });
          top = Math.max(top, v.speed);
        }
        expect(top, `${def.id} ×${speedMult}`).toBeLessThanOrEqual(def.maxSpeed * speedMult + 1e-6);
        expect(top, `${def.id} ×${speedMult}`).toBeGreaterThan(def.maxSpeed * speedMult * 0.9);
      }
    }
  });

  it('never tunnels through a wall, even at top speed with the largest timestep', () => {
    const c = corridor(24, true);
    const wallX = c.x1 * T;
    for (const def of DATA.vehicles.vehicles) {
      const v = car(def.id, wallX - 12 * T, (c.ty + 0.5) * T);
      v.vx = def.maxSpeed * DATA.role.wheelman.mods.carSpeedMult!;
      v.input.throttle = 1;
      let hit = 0;
      for (let t = 0; t < 3; t += SUB) {
        const r = stepVehicle(city, v, SUB, { speedMult: DATA.role.wheelman.mods.carSpeedMult!, handlingMult: 1 });
        hit = Math.max(hit, r.impact);
        for (const [cx, cy] of v.circles()) expect(solidAt(cx, cy), `${def.id} circle inside the wall`).toBe(false);
        expect(v.x + def.length / 2, def.id).toBeLessThan(wallX + 4);
      }
      expect(hit, `${def.id} should have hit the wall`).toBeGreaterThan(100);
    }
  });

  it('does not turn while stopped and steers the other way in reverse', () => {
    const c = corridor(40, false);
    const y = (c.ty + 0.5) * T, x = (c.x0 + 20) * T;
    const still = car('corva_sedan', x, y);
    still.input.steer = 1;
    for (let i = 0; i < 40; i++) stepVehicle(city, still, SUB);
    expect(still.angle).toBe(0);

    const fwd = car('corva_sedan', x, y), rev = car('corva_sedan', x, y);
    fwd.vx = 150; rev.vx = -100;
    fwd.input.steer = 1; rev.input.steer = 1;
    for (let i = 0; i < 4; i++) { stepVehicle(city, fwd, SUB); stepVehicle(city, rev, SUB); }
    expect(fwd.angle).toBeGreaterThan(0);
    expect(rev.angle).toBeLessThan(0);
  });

  it('brakes to a stop and then reverses slower than it drives', () => {
    const c = corridor(60, false);
    const v = car('brawler_gt', (c.x0 + 30) * T, (c.ty + 0.5) * T);
    v.vx = 300;
    v.input.brake = 1;
    let stopped = -1;
    for (let t = 0; t < 6; t += SUB) {
      stepVehicle(city, v, SUB);
      if (stopped < 0 && v.forwardSpeed <= 0) stopped = t;
    }
    expect(stopped).toBeGreaterThan(0);
    expect(stopped).toBeLessThan(1.5);
    expect(v.forwardSpeed).toBeLessThan(0);
    expect(-v.forwardSpeed).toBeLessThanOrEqual(v.def.reverse + 1e-6);
  });
});
