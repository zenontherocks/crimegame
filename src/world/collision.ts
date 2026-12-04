// Circle-vs-tile collision and grid ray casts.
import type { City } from './city';
import { SOLID, OPAQUE, TILE } from './tiles';

export interface Hit { x: number; y: number; hit: boolean; nx: number; ny: number }

const INSET_X = new Float32Array(32), INSET_Y = new Float32Array(32);
INSET_X[TILE.DUMPSTER] = 4; INSET_Y[TILE.DUMPSTER] = 6;
INSET_X[TILE.FENCE] = 6; INSET_Y[TILE.FENCE] = 6;
INSET_X[TILE.HEDGE] = 1; INSET_Y[TILE.HEDGE] = 1;

/** Push a circle out of solid tiles. Returns the corrected centre and the summed contact normal. */
export function collideCircle(c: City, x: number, y: number, r: number, solid: Uint8Array = SOLID): Hit {
  const T = c.T;
  let nx = 0, ny = 0, hit = false;
  for (let pass = 0; pass < 2; pass++) {
    const tx0 = Math.floor((x - r) / T), tx1 = Math.floor((x + r) / T);
    const ty0 = Math.floor((y - r) / T), ty1 = Math.floor((y + r) / T);
    let moved = false;
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) {
      const t = tx < 0 || ty < 0 || tx >= c.W || ty >= c.H ? TILE.WALL : c.tiles[ty * c.W + tx];
      if (!solid[t]) continue;
      const ix = INSET_X[t], iy = INSET_Y[t];
      const rx = tx * T + ix, ry = ty * T + iy, rw = T - 2 * ix, rh = T - 2 * iy;
      // closest point on the rect
      const cx = x < rx ? rx : x > rx + rw ? rx + rw : x;
      const cy = y < ry ? ry : y > ry + rh ? ry + rh : y;
      let dx = x - cx, dy = y - cy;
      const d2 = dx * dx + dy * dy;
      if (d2 >= r * r) continue;
      let px: number, py: number;
      if (d2 > 1e-9) {
        const d = Math.sqrt(d2);
        dx /= d; dy /= d;
        px = dx * (r - d); py = dy * (r - d);
      } else {
        const left = x - rx, right = rx + rw - x, top = y - ry, bottom = ry + rh - y;
        const m = Math.min(left, right, top, bottom);
        if (m === left) { dx = -1; dy = 0; px = -(left + r); py = 0; }
        else if (m === right) { dx = 1; dy = 0; px = right + r; py = 0; }
        else if (m === top) { dx = 0; dy = -1; px = 0; py = -(top + r); }
        else { dx = 0; dy = 1; px = 0; py = bottom + r; }
      }
      x += px; y += py; nx += dx; ny += dy; hit = true; moved = true;
    }
    if (!moved) break;
  }
  const l = Math.hypot(nx, ny);
  if (l > 0) { nx /= l; ny /= l; }
  return { x, y, hit, nx, ny };
}

/** True when the straight segment crosses no tile of the given table (DDA traversal). */
export function rayClear(c: City, x0: number, y0: number, x1: number, y1: number, block: Uint8Array = OPAQUE): boolean {
  const T = c.T;
  let tx = Math.floor(x0 / T), ty = Math.floor(y0 / T);
  const ex = Math.floor(x1 / T), ey = Math.floor(y1 / T);
  const dx = x1 - x0, dy = y1 - y0;
  const sx = dx > 0 ? 1 : -1, sy = dy > 0 ? 1 : -1;
  const tdx = dx !== 0 ? Math.abs(T / dx) : Infinity, tdy = dy !== 0 ? Math.abs(T / dy) : Infinity;
  let tmx = dx !== 0 ? ((sx > 0 ? (tx + 1) * T - x0 : x0 - tx * T) / Math.abs(dx)) : Infinity;
  let tmy = dy !== 0 ? ((sy > 0 ? (ty + 1) * T - y0 : y0 - ty * T) / Math.abs(dy)) : Infinity;
  for (let guard = 0; guard < 512; guard++) {
    if (tx === ex && ty === ey) return true;
    if (tmx < tmy) { tmx += tdx; tx += sx; } else { tmy += tdy; ty += sy; }
    if (tx < 0 || ty < 0 || tx >= c.W || ty >= c.H) return false;
    if (tx === ex && ty === ey) return true; // the target's own tile never blocks
    if (block[c.tiles[ty * c.W + tx]]) return false;
  }
  return true;
}

/** Distance along a ray until it hits a blocking tile (capped at maxDist). */
export function rayDistance(c: City, x0: number, y0: number, ang: number, maxDist: number, block: Uint8Array = OPAQUE): number {
  const step = c.T / 4;
  const cx = Math.cos(ang), cy = Math.sin(ang);
  for (let d = step; d < maxDist; d += step) {
    const x = x0 + cx * d, y = y0 + cy * d;
    const tx = Math.floor(x / c.T), ty = Math.floor(y / c.T);
    if (tx < 0 || ty < 0 || tx >= c.W || ty >= c.H || block[c.tiles[ty * c.W + tx]]) return d;
  }
  return maxDist;
}
