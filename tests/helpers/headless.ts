// Minimal browser stand-ins so the real simulation runs in Node: a window, a document that makes canvases, and a 2D
// context whose drawing calls do nothing. These tests exercise rules and simulation, not pixels; the browser smoke
// test (scripts/smoke.mjs) covers rendering in real Chromium.
import { DATA } from '../../src/data';
import { Game } from '../../src/game/game';
import { newCareer, type Career } from '../../src/game/career';
import { installSystems } from '../../src/systems';
import { startNight } from '../../src/systems/spawn';

function makeCtx(canvas: object): CanvasRenderingContext2D {
  const store: Record<string | symbol, unknown> = { canvas };
  let proxy: CanvasRenderingContext2D;
  const chain = () => proxy;
  const special: Record<string, unknown> = {
    measureText: (s: string) => ({ width: String(s).length * 6, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 }),
    getImageData: (_x: number, _y: number, w = 1, h = 1) => ({ width: w, height: h, data: new Uint8ClampedArray(Math.max(4, w * h * 4)) }),
    getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
    isPointInPath: () => false,
    isPointInStroke: () => false,
  };
  proxy = new Proxy(store, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k === 'symbol' || k === 'then') return undefined;
      return special[k] ?? chain;
    },
    set(t, k, v) { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
  return proxy;
}

class FakeCanvas {
  width = 300;
  height = 150;
  style: Record<string, string> = {};
  private ctx = makeCtx(this);
  getContext() { return this.ctx; }
  addEventListener() {}
  removeEventListener() {}
  toDataURL() { return ''; }
}

const g = globalThis as Record<string, unknown>;
if (!g.window) {
  g.window = {
    devicePixelRatio: 1, innerWidth: 1366, innerHeight: 768,
    addEventListener() {}, removeEventListener() {},
    location: { search: '' },
  };
}
if (!g.document) g.document = { createElement: (tag: string) => (tag === 'canvas' ? new FakeCanvas() : { style: {} }) };
if (!g.Path2D) g.Path2D = class { addPath() {} };

export const SEED = DATA.districts.map.defaultSeed;

/** A career with sensible test defaults; `edit` can change anything before the night starts. */
export function testCareer(edit?: (c: Career) => void, seed = SEED): Career {
  const c = newCareer({ slot: 0, seed, gangName: 'Test Crew', color: '#f2c94c' });
  edit?.(c);
  return c;
}

/** A running game with every system installed and a night started (player at the home safehouse, 21:00). */
export function headlessGame(edit?: (c: Career) => void, seed = SEED): Game {
  const game = new Game(new FakeCanvas() as unknown as HTMLCanvasElement);
  installSystems(game);
  game.career = testCareer(edit, seed);
  startNight(game);
  return game;
}

/** Advance the simulation like the real loop does (default 50 ms steps, the engine's clamp); paused games only age. */
export function run(game: Game, seconds: number, step = 0.05) {
  for (let t = 0; t < seconds - 1e-9; t += step) {
    game.realTime += step;
    if (!game.paused) game.update(step);
    game.input.endFrame(); // as Game.frame does after rendering: a key press lasts one frame
  }
}

/** Press a key the way the keyboard does: down before the next frame, up after it. */
export function press(game: Game, code: string, step = 0.05) {
  game.input.inject(code, true);
  run(game, step, step);
  game.input.inject(code, false);
}

/** Rebuild the spatial grid that `near()` reads (the engine does this inside `update`). */
export function regrid(game: Game) {
  (game as unknown as { rebuildGrid(): void }).rebuildGrid();
}

/** Remove everyone but the player and their party, so a test controls who can see what. */
export function clearStreet(game: Game) {
  game.chars = game.chars.filter((c) => c === game.player || c.kind === 'crew');
  game.vehicles = game.vehicles.filter((v) => v === game.player.vehicle);
  game.encounters = [];
  game.parked.clear();
}
