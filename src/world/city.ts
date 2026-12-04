// The generated city: tile grid, buildings, road graph, lanes and location pools.
import type { DistrictDef } from '../data';
import { SOLID, OPAQUE, TILE, DIR_X, DIR_Y } from './tiles';

export interface Door {
  /** Door tile (part of the building) and the direction it faces. */
  tx: number; ty: number; dir: number;
  /** Walkable tile in front of the door. */
  fx: number; fy: number;
  /** World point where a person stands to use the door (centre of the front tile, nudged to the wall). */
  x: number; y: number;
}

export interface Building {
  id: number;
  kind: string;
  district: number;
  x: number; y: number; w: number; h: number;
  door: Door;
  name: string;
  roof: string;
  height: number;
  /** Shop id from items.json → shops, when the building is a shop. */
  shop: string | null;
  /** Placed to satisfy a district's guaranteed services. */
  service: boolean;
  neon: string | null;
  /** Faction id for HQs. */
  faction: string | null;
}

export interface RoadNode {
  id: number;
  /** Top-left tile of the 2×2 intersection box. */
  tx: number; ty: number;
  /** World centre of the box. */
  x: number; y: number;
  /** Neighbour node id per direction N, E, S, W (or -1). */
  arms: [number, number, number, number];
  district: number;
}

export interface ParkingSpot {
  x: number; y: number; angle: number;
  district: number;
  kind: 'lot' | 'driveway' | 'police' | 'apron';
  building: number;
}

export interface Site {
  id: number; district: number;
  x0: number; y0: number; x1: number; y1: number;
  gate: { tx: number; ty: number };
  copper: { x: number; y: number };
  truck: ParkingSpot;
}

export interface WallSpot { tx: number; ty: number; dir: number; x: number; y: number; district: number; building: number }

export type PropKind = 'streetlight' | 'tree' | 'bench' | 'crane' | 'bollard' | 'planter' | 'hoop' | 'hydrant' | 'pallet';
export interface Prop { kind: PropKind; x: number; y: number; r: number; angle: number; color?: string }

export interface City {
  seed: string;
  W: number; H: number; T: number;
  tiles: Uint8Array;
  flags: Uint8Array;
  district: Uint8Array;
  /** Building id per tile, -1 when none. */
  buildingAt: Int16Array;
  buildings: Building[];
  nodes: RoadNode[];
  parking: ParkingSpot[];
  sites: Site[];
  walls: WallSpot[];
  props: Prop[];
  /** Tile indices per district index. */
  sidewalks: number[][];
  alleys: number[][];
  districts: DistrictDef[];
  /** Vertical and horizontal street line positions (for minimap labels and debugging). */
  lines: { v: number[]; h: number[] };
}

export const idx = (c: City, tx: number, ty: number) => ty * c.W + tx;
export const inBounds = (c: City, tx: number, ty: number) => tx >= 0 && ty >= 0 && tx < c.W && ty < c.H;

export function tileAt(c: City, tx: number, ty: number): number {
  if (tx < 0 || ty < 0 || tx >= c.W || ty >= c.H) return TILE.WALL;
  return c.tiles[ty * c.W + tx];
}
export function solidAt(c: City, tx: number, ty: number): boolean { return SOLID[tileAt(c, tx, ty)] === 1; }
export function opaqueAt(c: City, tx: number, ty: number): boolean { return OPAQUE[tileAt(c, tx, ty)] === 1; }
export function solidWorld(c: City, x: number, y: number): boolean { return solidAt(c, Math.floor(x / c.T), Math.floor(y / c.T)); }

export function districtIndexAt(c: City, x: number, y: number): number {
  const tx = Math.max(0, Math.min(c.W - 1, Math.floor(x / c.T)));
  const ty = Math.max(0, Math.min(c.H - 1, Math.floor(y / c.T)));
  return c.district[ty * c.W + tx];
}

export function tileCenter(c: City, i: number): { x: number; y: number } {
  return { x: ((i % c.W) + 0.5) * c.T, y: (Math.floor(i / c.W) + 0.5) * c.T };
}

// ---------- lanes (right-hand traffic) ----------
// For an intersection box at (tx, ty): southbound lane is column tx, northbound tx+1,
// eastbound row ty+1, westbound row ty.

export interface Lane { from: number; to: number; dir: number; ax: number; ay: number; bx: number; by: number }

/** Lane leaving node n in direction dir (must have an arm there). */
export function laneOut(c: City, n: RoadNode, dir: number): Lane {
  const T = c.T;
  const m = c.nodes[n.arms[dir]];
  switch (dir) {
    case 0: return { from: n.id, to: m.id, dir, ax: (n.tx + 1.5) * T, ay: n.ty * T, bx: (n.tx + 1.5) * T, by: (m.ty + 2) * T };
    case 1: return { from: n.id, to: m.id, dir, ax: (n.tx + 2) * T, ay: (n.ty + 1.5) * T, bx: m.tx * T, by: (n.ty + 1.5) * T };
    case 2: return { from: n.id, to: m.id, dir, ax: (n.tx + 0.5) * T, ay: (n.ty + 2) * T, bx: (n.tx + 0.5) * T, by: m.ty * T };
    default: return { from: n.id, to: m.id, dir, ax: n.tx * T, ay: (n.ty + 0.5) * T, bx: (m.tx + 2) * T, by: (n.ty + 0.5) * T };
  }
}

/** Point on the lane centreline for a heading `dir` at the given tile row/column of a street line. */
export function laneCoord(T: number, lineTile: number, dir: number): number {
  // N: column tx+1; S: column tx; E: row ty+1; W: row ty.
  return (lineTile + (dir === 0 || dir === 1 ? 1.5 : 0.5)) * T;
}

/** Nearest road node to a world point (linear scan; nodes are few hundred). */
export function nearestNode(c: City, x: number, y: number, filter?: (n: RoadNode) => boolean): RoadNode {
  let best = c.nodes[0], bd = Infinity;
  for (const n of c.nodes) {
    if (filter && !filter(n)) continue;
    const d = (n.x - x) ** 2 + (n.y - y) ** 2;
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

/** Find which lane a world point lies on (if it is on a road segment), returning the lane and progress 0..1. */
export function laneAt(c: City, x: number, y: number): { lane: Lane; t: number } | null {
  const T = c.T;
  const tx = Math.floor(x / T), ty = Math.floor(y / T);
  if (tileAt(c, tx, ty) !== TILE.ROAD) return null;
  let best: { lane: Lane; t: number } | null = null, bd = T * 0.75;
  for (const n of c.nodes) {
    if (Math.abs(n.x - x) > T * 40 && Math.abs(n.y - y) > T * 40) continue;
    for (let d = 0; d < 4; d++) {
      if (n.arms[d] < 0) continue;
      const L = laneOut(c, n, d);
      const horizontal = d === 1 || d === 3;
      const along = horizontal ? x : y;
      const a = horizontal ? L.ax : L.ay, b = horizontal ? L.bx : L.by;
      const lo = Math.min(a, b), hi = Math.max(a, b);
      if (along < lo || along > hi) continue;
      const off = horizontal ? Math.abs(y - L.ay) : Math.abs(x - L.ax);
      if (off < bd) { bd = off; best = { lane: L, t: (along - a) / (b - a) }; }
    }
  }
  return best;
}

export function neighbours4(c: City, tx: number, ty: number): [number, number][] {
  const out: [number, number][] = [];
  for (let d = 0; d < 4; d++) {
    const nx = tx + DIR_X[d], ny = ty + DIR_Y[d];
    if (inBounds(c, nx, ny)) out.push([nx, ny]);
  }
  return out;
}
