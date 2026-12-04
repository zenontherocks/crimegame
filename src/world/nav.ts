// Navigation: BFS flow fields on the tile grid (people) and A* on the road graph (cars).
import type { City, RoadNode } from './city';
import { SOLID } from './tiles';

const N8X = [0, 1, 0, -1, 1, 1, -1, -1];
const N8Y = [-1, 0, 1, 0, -1, 1, 1, -1];

/** Distance field (in tiles) towards a target tile, limited to maxDist tiles. */
export class FlowField {
  readonly dist: Uint16Array;
  tx = -1; ty = -1;
  stamp = 0;
  private queue: Int32Array;
  constructor(private city: City, public maxDist = 70) {
    this.dist = new Uint16Array(city.W * city.H);
    this.queue = new Int32Array(city.W * city.H);
  }

  build(tx: number, ty: number) {
    const c = this.city, W = c.W, H = c.H;
    this.tx = tx; this.ty = ty; this.stamp++;
    this.dist.fill(65535);
    if (tx < 0 || ty < 0 || tx >= W || ty >= H) return;
    let head = 0, tail = 0;
    const s = ty * W + tx;
    this.dist[s] = 0; this.queue[tail++] = s;
    while (head < tail) {
      const i = this.queue[head++];
      const d = this.dist[i];
      if (d >= this.maxDist) continue;
      const x = i % W, y = (i - x) / W;
      for (let k = 0; k < 4; k++) {
        const nx = x + N8X[k], ny = y + N8Y[k];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const j = ny * W + nx;
        if (this.dist[j] !== 65535 || SOLID[c.tiles[j]]) continue;
        this.dist[j] = d + 1; this.queue[tail++] = j;
      }
    }
  }

  /** World-space waypoint one step downhill from (x, y), or null when unreachable. */
  next(x: number, y: number): { x: number; y: number } | null {
    const c = this.city, T = c.T, W = c.W;
    const tx = Math.floor(x / T), ty = Math.floor(y / T);
    if (tx < 0 || ty < 0 || tx >= W || ty >= c.H) return null;
    const here = this.dist[ty * W + tx];
    let best = here, bx = -1, by = -1;
    for (let k = 0; k < 8; k++) {
      const nx = tx + N8X[k], ny = ty + N8Y[k];
      if (nx < 0 || ny < 0 || nx >= W || ny >= c.H) continue;
      if (k >= 4) { // diagonal only when both orthogonals are open
        if (SOLID[c.tiles[ty * W + nx]] || SOLID[c.tiles[ny * W + tx]]) continue;
      }
      const d = this.dist[ny * W + nx];
      if (d < best) { best = d; bx = nx; by = ny; }
    }
    if (bx < 0) return here === 0 ? { x: (tx + 0.5) * T, y: (ty + 0.5) * T } : null;
    return { x: (bx + 0.5) * T, y: (by + 0.5) * T };
  }

  reachable(x: number, y: number): boolean {
    const T = this.city.T;
    const tx = Math.floor(x / T), ty = Math.floor(y / T);
    if (tx < 0 || ty < 0 || tx >= this.city.W || ty >= this.city.H) return false;
    return this.dist[ty * this.city.W + tx] !== 65535;
  }
}

/** A* over road nodes. Returns node ids from start to goal (inclusive) or null. */
export function roadPath(c: City, start: number, goal: number): number[] | null {
  if (start === goal) return [start];
  const n = c.nodes.length;
  const g = new Float64Array(n).fill(Infinity);
  const f = new Float64Array(n).fill(Infinity);
  const from = new Int32Array(n).fill(-1);
  const open = new Set<number>([start]);
  const goalNode = c.nodes[goal];
  const h = (a: RoadNode) => Math.abs(a.x - goalNode.x) + Math.abs(a.y - goalNode.y);
  g[start] = 0; f[start] = h(c.nodes[start]);
  while (open.size) {
    let cur = -1, bf = Infinity;
    for (const o of open) if (f[o] < bf) { bf = f[o]; cur = o; }
    if (cur === goal) {
      const path = [cur];
      while (from[path[0]] >= 0) path.unshift(from[path[0]]);
      return path;
    }
    open.delete(cur);
    const a = c.nodes[cur];
    for (let d = 0; d < 4; d++) {
      const m = a.arms[d];
      if (m < 0) continue;
      const b = c.nodes[m];
      const cost = g[cur] + Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + 20; // small penalty per junction
      if (cost < g[m]) { g[m] = cost; f[m] = cost + h(b); from[m] = cur; open.add(m); }
    }
  }
  return null;
}

/** Direction index (0 N, 1 E, 2 S, 3 W) of the arm from node a to node b, or -1. */
export function armTo(a: RoadNode, b: number): number {
  for (let d = 0; d < 4; d++) if (a.arms[d] === b) return d;
  return -1;
}
