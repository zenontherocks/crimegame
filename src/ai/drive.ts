// Shared driving behaviour: lane following for traffic and patrols, pursuit steering and obstacle sensing.
import type { Game } from '../game/game';
import type { Vehicle } from '../entities/vehicle';
import { laneOut, nearestNode } from '../world/city';
import { roadPath } from '../world/nav';
import { angleDiff, clamp } from '../core/math';
import { SOLID } from '../world/tiles';

export interface Waypoint { x: number; y: number; node: number; dir: number; stop: boolean }

const opposite = (d: number) => (d + 2) & 3;

/** Queue the lane from `from` in direction `dir`, then a turn into a chosen next lane. */
export function planLane(g: Game, v: Vehicle & { wps?: Waypoint[] }, from: number, dir: number, choose?: (node: number, options: number[], incoming: number) => number) {
  const c = g.city;
  const n = c.nodes[from];
  if (n.arms[dir] < 0) return;
  const L = laneOut(c, n, dir);
  const wps = (v.wps ??= []);
  wps.push({ x: L.bx, y: L.by, node: L.to, dir, stop: true });
  const m = c.nodes[L.to];
  let options = [0, 1, 2, 3].filter((d) => m.arms[d] >= 0 && d !== opposite(dir));
  if (!options.length) options = [opposite(dir)];
  const d2 = choose ? choose(m.id, options, dir) : pickTurn(options, dir);
  const N = laneOut(c, m, d2);
  // turn curve through the box
  const straight = d2 === dir;
  const cx = straight ? (L.bx + N.ax) / 2 : dir === 1 || dir === 3 ? N.ax : L.bx;
  const cy = straight ? (L.by + N.ay) / 2 : dir === 1 || dir === 3 ? L.by : N.ay;
  for (const t of [0.4, 0.75]) {
    const u = 1 - t;
    wps.push({ x: u * u * L.bx + 2 * u * t * cx + t * t * N.ax, y: u * u * L.by + 2 * u * t * cy + t * t * N.ay, node: m.id, dir: d2, stop: false });
  }
  wps.push({ x: N.ax, y: N.ay, node: m.id, dir: d2, stop: false });
  v.lane = { from: m.id, to: N.to, dir: d2 };
}

function pickTurn(options: number[], dir: number): number {
  if (options.includes(dir) && Math.random() < 0.55) return dir;
  return options[Math.floor(Math.random() * options.length)];
}

/** Distance to the nearest obstacle in the box ahead of the car (Infinity if clear). */
export function obstacleAhead(g: Game, v: Vehicle, look: number, ignore?: (x: unknown) => boolean): number {
  const ca = Math.cos(v.angle), sa = Math.sin(v.angle);
  let best = Infinity;
  const half = v.def.length / 2;
  for (const o of g.nearVehicles(v.x, v.y, look + 40)) {
    if (o === v || (ignore && ignore(o))) continue;
    const dx = o.x - v.x, dy = o.y - v.y;
    const lx = dx * ca + dy * sa, ly = -dx * sa + dy * ca;
    if (lx <= 0 || lx > look + half + o.def.length / 2) continue;
    if (Math.abs(ly) > (v.def.width + o.def.width) / 2 + 3) continue;
    best = Math.min(best, lx - half - o.def.length / 2);
  }
  for (const c of g.near(v.x + ca * (half + look / 2), v.y + sa * (half + look / 2), look / 2 + 20)) {
    if (c.vehicle || (ignore && ignore(c))) continue;
    const dx = c.x - v.x, dy = c.y - v.y;
    const lx = dx * ca + dy * sa, ly = -dx * sa + dy * ca;
    if (lx <= 0 || lx > look + half) continue;
    if (Math.abs(ly) > v.def.width / 2 + 9) continue;
    best = Math.min(best, lx - half - 8);
  }
  return best;
}

/** True when another car occupies the intersection box of node id. */
export function boxBusy(g: Game, v: Vehicle, node: number): boolean {
  const n = g.city.nodes[node], T = g.city.T;
  const x0 = n.tx * T - 4, y0 = n.ty * T - 4, x1 = (n.tx + 2) * T + 4, y1 = (n.ty + 2) * T + 4;
  for (const o of g.nearVehicles(n.x, n.y, T * 1.6)) {
    if (o === v || o.sleep) continue;
    if (o.x > x0 && o.x < x1 && o.y > y0 && o.y < y1) return true;
  }
  return false;
}

/** Steer towards a point with throttle/brake to hold a desired speed. */
export function steerTo(v: Vehicle, tx: number, ty: number, want: number) {
  const ang = Math.atan2(ty - v.y, tx - v.x);
  const d = angleDiff(v.angle, ang);
  const fwd = v.forwardSpeed;
  v.input.steer = clamp(d * 2.4, -1, 1);
  v.input.handbrake = false;
  if (fwd < want - 5) { v.input.throttle = clamp((want - fwd) / 60, 0.25, 1); v.input.brake = 0; }
  else if (fwd > want + 15) { v.input.throttle = 0; v.input.brake = clamp((fwd - want) / 80, 0.2, 1); }
  else { v.input.throttle = 0.15; v.input.brake = 0; }
}

/** Two whiskers: returns a steering correction (-1..1) away from solid tiles ahead. */
export function whiskers(g: Game, v: Vehicle): number {
  const c = g.city, T = c.T;
  const len = 30 + Math.abs(v.forwardSpeed) * 0.35;
  let out = 0;
  for (const side of [-1, 1]) {
    const a = v.angle + side * 0.38;
    const x = v.x + Math.cos(a) * (v.def.length / 2 + len), y = v.y + Math.sin(a) * (v.def.length / 2 + len);
    const tx = Math.floor(x / T), ty = Math.floor(y / T);
    const solid = tx < 0 || ty < 0 || tx >= c.W || ty >= c.H || SOLID[c.tiles[ty * c.W + tx]];
    if (solid) out -= side;
  }
  return out;
}

/** Shared stuck handling: reverse briefly when not making progress. */
export function unstick(v: Vehicle, dt: number, wantMoving: boolean): boolean {
  if (wantMoving && Math.abs(v.forwardSpeed) < 12 && v.input.throttle > 0.2) v.stuck += dt;
  else v.stuck = Math.max(0, v.stuck - dt * 0.5);
  if (v.stuck > 1.4) {
    v.input.throttle = 0; v.input.brake = 1; v.input.steer = -v.input.steer || 1;
    if (v.stuck > 2.6) v.stuck = 0;
    return true;
  }
  return false;
}

/**
 * Drive along the road graph towards a point, then straight to it; brakes to a stop within `arrive` units.
 * Returns true once stopped there. Used by the Wheelman's Getaway car and similar errands.
 */
export function roadSeek(g: Game, v: Vehicle & { seekT?: number }, tx: number, ty: number, dt: number, cruise: number, arrive = 60): boolean {
  const d = Math.hypot(tx - v.x, ty - v.y);
  if (d < arrive) {
    v.input.throttle = 0; v.input.brake = 1; v.input.steer = 0; v.input.handbrake = v.speed < 20;
    return v.speed < 15;
  }
  let ax = tx, ay = ty, want = cruise;
  if (d > 220 || !g.los(v.x, v.y, tx, ty)) {
    v.seekT = (v.seekT ?? 0) - dt;
    if (v.seekT <= 0 || !v.path.length) {
      v.seekT = 1.5;
      const a = nearestNode(g.city, v.x, v.y), b = nearestNode(g.city, tx, ty);
      v.path = roadPath(g.city, a.id, b.id) ?? [];
      if (v.path.length > 1 && Math.hypot(g.city.nodes[v.path[0]].x - v.x, g.city.nodes[v.path[0]].y - v.y) < 90) v.path.shift();
    }
    while (v.path.length) {
      const n = g.city.nodes[v.path[0]];
      if (Math.hypot(n.x - v.x, n.y - v.y) < 46) v.path.shift(); else break;
    }
    if (v.path.length) {
      const n = g.city.nodes[v.path[0]];
      ax = n.x; ay = n.y;
      if (Math.abs(angleDiff(v.angle, Math.atan2(ay - v.y, ax - v.x))) > 0.9) want = Math.min(want, 110);
      if (Math.hypot(ax - v.x, ay - v.y) < 140 && v.path.length > 1) want = Math.min(want, 150);
    }
  } else {
    want = clamp((d - arrive) * 1.4, 25, cruise);
  }
  steerTo(v, ax, ay, want);
  const ob = obstacleAhead(g, v, 50);
  if (ob < 36) { v.input.throttle *= 0.3; if (ob < 16) v.input.brake = 1; }
  v.input.steer = clamp(v.input.steer + whiskers(g, v) * 0.6, -1, 1);
  if (unstick(v, dt, want > 30)) v.path = [];
  return false;
}
