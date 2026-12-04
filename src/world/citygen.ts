// Seeded procedural assembly of Port Calder (GDD B.4).
import { DATA } from '../data';
import type { DistrictDef } from '../data';
import { Rng } from '../core/rng';
import { TILE, FLAG, SOLID, DIR_X, DIR_Y } from './tiles';
import type { City, Building, RoadNode, ParkingSpot, Site, WallSpot, Prop, Door } from './city';

// ---------------------------------------------------------------- configuration

interface StyleSpec { lot: [number, number]; band: 'hedge' | 'plaza' | 'alley' | 'court' | 'yard'; minDepth: number; mergeFactor: number }
const STYLE: Record<string, StyleSpec> = {
  estates: { lot: [8, 12], band: 'hedge', minDepth: 6, mergeFactor: 0.8 },
  financial: { lot: [6, 10], band: 'plaza', minDepth: 5, mergeFactor: 0.5 },
  nightlife: { lot: [4, 8], band: 'alley', minDepth: 4, mergeFactor: 0.6 },
  projects: { lot: [5, 8], band: 'court', minDepth: 5, mergeFactor: 0.7 },
  market: { lot: [3, 6], band: 'alley', minDepth: 3, mergeFactor: 0.5 },
  docks: { lot: [5, 9], band: 'yard', minDepth: 4, mergeFactor: 1 },
};

/** Special (non-building) blocks per style. */
const SPECIALS: Record<string, string[]> = {
  estates: ['park'],
  financial: ['plaza', 'construction'],
  nightlife: ['parking'],
  projects: ['court', 'construction'],
  market: ['construction', 'parking'],
  docks: ['containers', 'basin', 'construction', 'containers'],
};

interface KindSpec {
  minW: number; minD: number; setback: number; margin: number; maxDepth: number;
  yard: number; height: [number, number];
  apron?: boolean; hedge?: boolean; driveway?: boolean;
}
const L = TILE.LOT, P = TILE.PLAZA, G = TILE.GRASS, D = TILE.DIRT;
const KIND: Record<string, KindSpec> = {
  safehouse: { minW: 4, minD: 4, setback: 1, margin: 0, maxDepth: 5, yard: L, height: [2, 3] },
  hq: { minW: 6, minD: 5, setback: 1, margin: 0, maxDepth: 7, yard: L, height: [3, 4] },
  police: { minW: 6, minD: 5, setback: 2, margin: 0, maxDepth: 6, yard: L, height: [2, 3], apron: true },
  bank: { minW: 6, minD: 5, setback: 1, margin: 0, maxDepth: 7, yard: P, height: [3, 5] },
  clinic: { minW: 5, minD: 4, setback: 1, margin: 0, maxDepth: 6, yard: P, height: [2, 3] },
  casino: { minW: 7, minD: 5, setback: 1, margin: 0, maxDepth: 8, yard: P, height: [3, 4] },
  club: { minW: 5, minD: 4, setback: 0, margin: 0, maxDepth: 7, yard: L, height: [2, 3] },
  chop_shop: { minW: 5, minD: 4, setback: 2, margin: 0, maxDepth: 5, yard: L, height: [1, 2], apron: true },
  paint_shop: { minW: 5, minD: 4, setback: 2, margin: 0, maxDepth: 5, yard: L, height: [1, 2], apron: true },
  diner: { minW: 4, minD: 3, setback: 0, margin: 0, maxDepth: 4, yard: L, height: [1, 1] },
  arcade: { minW: 4, minD: 3, setback: 0, margin: 0, maxDepth: 5, yard: L, height: [1, 2] },
  jewelry: { minW: 3, minD: 3, setback: 0, margin: 0, maxDepth: 5, yard: L, height: [1, 2] },
  armory: { minW: 3, minD: 3, setback: 0, margin: 0, maxDepth: 5, yard: L, height: [1, 2] },
  hardware: { minW: 3, minD: 3, setback: 0, margin: 0, maxDepth: 5, yard: L, height: [1, 2] },
  outfitter: { minW: 3, minD: 3, setback: 0, margin: 0, maxDepth: 5, yard: L, height: [1, 2] },
  bar: { minW: 3, minD: 3, setback: 0, margin: 0, maxDepth: 5, yard: L, height: [1, 2] },
  corner_store: { minW: 3, minD: 3, setback: 0, margin: 0, maxDepth: 4, yard: L, height: [1, 2] },
  liquor: { minW: 3, minD: 3, setback: 0, margin: 0, maxDepth: 4, yard: L, height: [1, 2] },
  shop: { minW: 3, minD: 3, setback: 0, margin: 0, maxDepth: 5, yard: L, height: [1, 3] },
  house: { minW: 5, minD: 4, setback: 1, margin: 1, maxDepth: 4, yard: G, height: [1, 2] },
  mansion: { minW: 7, minD: 6, setback: 2, margin: 1, maxDepth: 6, yard: G, height: [2, 2], hedge: true, driveway: true },
  apartment: { minW: 4, minD: 4, setback: 1, margin: 0, maxDepth: 6, yard: D, height: [3, 5] },
  tower: { minW: 6, minD: 5, setback: 1, margin: 1, maxDepth: 9, yard: P, height: [6, 9] },
  office: { minW: 4, minD: 4, setback: 1, margin: 0, maxDepth: 7, yard: P, height: [4, 6] },
  warehouse: { minW: 6, minD: 4, setback: 2, margin: 0, maxDepth: 8, yard: L, height: [2, 3], apron: true },
};

const SHOP_FOR_KIND: Record<string, string> = {
  armory: 'armory', hardware: 'hardware', clinic: 'clinic', outfitter: 'outfitter',
  chop_shop: 'chop_shop', paint_shop: 'paint_shop', bar: 'bar',
};

const FIRST = ['Sal', 'Rosa', 'Benny', 'Ida', 'Gus', 'Nora', 'Lou', 'Vic', 'Dot', 'Manny', 'Ruth', 'Ike', 'Fran', 'Mae', 'Hal', 'Bea', 'Moe', 'Lena', 'Otto', 'June'];
const NAMES: Record<string, string[]> = {
  corner_store: ["{n}'s Corner", "{n}'s Market", 'Quik-Stop', 'Corner Pantry', 'Night & Day Grocery', '24/7 Deli', 'Lucky Mart'],
  liquor: ["{n}'s Liquor", 'Bottle Shop', 'Top Shelf Liquor', 'Last Round Spirits', 'Corkscrew'],
  diner: ["{n}'s Diner", 'Blue Plate Diner', 'Moonlight Grill', 'The Griddle'],
  bar: ['The Rusty Nail', 'Low Tide', 'The Anchor', "{n}'s Tavern", 'Copper Pot', 'The Night Owl', 'Brass Rail', 'Last Stop', 'The Drowned Rat', 'Fog Bell'],
  club: ['Club Voltage', 'Velvet Room', 'Mirage', 'Pulse', 'Afterglow', 'Neon Garden', 'Static'],
  casino: ['The Gilded Ace', 'Lucky Seven'],
  arcade: ['Pixel Palace', 'Hi-Score Arcade'],
  jewelry: ['{n} & Sons Jewelers', 'Sterling Fine Jewelry', 'Gem Vault', 'Calder Diamonds'],
  bank: ['Calder Savings & Trust', 'Harbor Savings & Loan', 'Calder Trust'],
  police: ['CPD 1st Precinct', 'CPD 4th Precinct', 'CPD 6th Precinct'],
  clinic: ['St. Brigid Clinic', 'All-Night Clinic', 'Calder Free Clinic'],
  shop: ['Pawn', 'Laundromat', 'Pharmacy', 'Bakery', 'Tailor', 'Records', 'Barber', 'Electronics', 'Shoes', 'Florist', 'Butcher', 'Noodles', 'Pizza', 'Phones', 'Tattoo', 'Video', 'Thrift', 'Bodega', 'Dry Cleaning', 'Bookmaker'],
};
const NEON = ['#ff4fa3', '#4fd8ff', '#c58cff', '#ffd24f', '#5dff8a', '#ff6a3d'];

// ---------------------------------------------------------------- helpers

interface Lot {
  d: number; block: number; strip: number; order: number;
  x: number; y: number; w: number; h: number;
  front: number; // direction the frontage faces
  kind: string | null; service: boolean; dead: boolean;
}
interface Block { d: number; x: number; y: number; w: number; h: number; special: string | null }

function splitSpan(a: number, b: number, size: [number, number], rng: Rng): number[] {
  const span = b - a;
  const avg = (size[0] + size[1]) / 2;
  const n = Math.max(1, Math.round(span / avg));
  const pitch = span / n;
  const jitter = pitch <= 13 ? 1 : 2;
  const out: number[] = [];
  for (let i = 1; i < n; i++) out.push(Math.round(a + pitch * i) + rng.int(-jitter, jitter));
  return out;
}

/** Snap positions in `list` to any position in `ref` within 3 tiles, keeping a minimum pitch of 9 to neighbours. */
function snapLines(list: number[], ref: number[], lo: number, hi: number) {
  for (let k = 0; k < list.length; k++) {
    for (const r of ref) {
      if (r === list[k] || Math.abs(r - list[k]) > 3) continue;
      const prev = k > 0 ? list[k - 1] : lo, next = k < list.length - 1 ? list[k + 1] : hi;
      if (r - prev >= 9 && next - r >= 9) list[k] = r;
      else {
        // cannot snap: push away so the two T-junctions are at least 4 apart
        const away = list[k] < r ? r - 4 : r + 4;
        if (away - prev >= 9 && next - away >= 9) list[k] = away;
      }
    }
  }
}

// ---------------------------------------------------------------- generator

export function generateCity(seed: string): City {
  const map = DATA.districts.map;
  const W = map.width, H = map.height, T = map.tile, B = map.border;
  const rng = new Rng(`city|${seed}`);
  const districts = DATA.districts.districts;
  const tiles = new Uint8Array(W * H);
  const flags = new Uint8Array(W * H);
  const dist = new Uint8Array(W * H);
  const buildingAt = new Int16Array(W * H).fill(-1);
  const I = (x: number, y: number) => y * W + x;
  const get = (x: number, y: number) => (x < 0 || y < 0 || x >= W || y >= H ? TILE.WALL : tiles[I(x, y)]);
  const set = (x: number, y: number, t: number) => { if (x >= 0 && y >= 0 && x < W && y < H) tiles[I(x, y)] = t; };

  // ---- 1. boundary bands: rail yard (W), freeway (N), bay (E), harbor (S)
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (x >= W - B || y >= H - B) {
      const seawall = (x === W - B && y <= H - B) || (y === H - B && x <= W - B);
      set(x, y, seawall ? TILE.WALL : TILE.WATER);
    } else if (y < B) set(x, y, TILE.WALL);
    else if (x < B) set(x, y, x === B - 1 ? TILE.FENCE : TILE.RAIL);
  }

  // ---- 2. street lines
  const RW = B + 1, RN = B + 1, RE = W - B - 3, RS = H - B - 3; // ring road line positions
  const X1 = RW + Math.round((RE - RW) / 3), X2 = RW + Math.round((2 * (RE - RW)) / 3);
  const YB = RN + Math.round((RS - RN) / 2);
  const colX = [[RW, X1], [X1, X2], [X2, RE]];
  const rowY = [[RN, YB], [YB, RS]];

  const dIndex: number[][] = [[], []]; // [row][col] -> district index
  districts.forEach((d, i) => { dIndex[d.cell[1]][d.cell[0]] = i; });

  const grids = districts.map((d) => {
    const [c, r] = d.cell;
    return {
      xs: [colX[c][0], ...splitSpan(colX[c][0], colX[c][1], d.blockSize, rng), colX[c][1]],
      ys: [rowY[r][0], ...splitSpan(rowY[r][0], rowY[r][1], d.blockSize, rng), rowY[r][1]],
    };
  });
  // align T-junctions across district borders into 4-way junctions where they nearly meet
  for (let c = 0; c < 3; c++) {
    const top = grids[dIndex[0][c]], bot = grids[dIndex[1][c]];
    const inner = bot.xs.slice(1, -1);
    snapLines(inner, top.xs.slice(1, -1), bot.xs[0], bot.xs[bot.xs.length - 1]);
    bot.xs.splice(1, inner.length, ...inner);
  }
  for (let r = 0; r < 2; r++) for (let c = 1; c < 3; c++) {
    const left = grids[dIndex[r][c - 1]], right = grids[dIndex[r][c]];
    const inner = right.ys.slice(1, -1);
    snapLines(inner, left.ys.slice(1, -1), right.ys[0], right.ys[right.ys.length - 1]);
    right.ys.splice(1, inner.length, ...inner);
  }

  // ---- 3. merges (remove interior street segments, ≤ 18 % per district, never disconnecting)
  type VRun = { x: number; y0: number; y1: number };
  type HRun = { y: number; x0: number; x1: number };
  const vruns: VRun[] = [
    { x: RW, y0: RN, y1: RS }, { x: X1, y0: RN, y1: RS }, { x: X2, y0: RN, y1: RS }, { x: RE, y0: RN, y1: RS },
  ];
  const hruns: HRun[] = [{ y: RN, x0: RW, x1: RE }, { y: YB, x0: RW, x1: RE }, { y: RS, x0: RW, x1: RE }];
  const blocks: Block[] = [];

  districts.forEach((def, di) => {
    const { xs, ys } = grids[di];
    const nx = xs.length - 1, ny = ys.length - 1;
    const mergedWith = new Int32Array(nx * ny).fill(-1);
    const vRemoved = new Set<string>(), hRemoved = new Set<string>();
    const interiorSegs = (nx - 1) * ny + nx * (ny - 1);
    const maxMerges = Math.floor(interiorSegs * 0.18 * STYLE[def.style].mergeFactor);
    const cands: [number, number, 'r' | 'd'][] = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      if (i < nx - 1) cands.push([i, j, 'r']);
      if (j < ny - 1) cands.push([i, j, 'd']);
    }
    rng.shuffle(cands);
    let merges = 0;
    for (const [i, j, dir] of cands) {
      if (merges >= maxMerges) break;
      const a = j * nx + i, b = dir === 'r' ? a + 1 : a + nx;
      if (mergedWith[a] >= 0 || mergedWith[b] >= 0) continue;
      mergedWith[a] = b; mergedWith[b] = a;
      if (dir === 'r') vRemoved.add(`${i + 1},${j}`); else hRemoved.add(`${i},${j + 1}`);
      merges++;
    }
    // runs for interior lines
    for (let i = 1; i < nx; i++) {
      let start = -1;
      for (let j = 0; j <= ny; j++) {
        const exists = j < ny && !vRemoved.has(`${i},${j}`);
        if (exists && start < 0) start = j;
        if (!exists && start >= 0) { vruns.push({ x: xs[i], y0: ys[start], y1: ys[j] }); start = -1; }
      }
    }
    for (let j = 1; j < ny; j++) {
      let start = -1;
      for (let i = 0; i <= nx; i++) {
        const exists = i < nx && !hRemoved.has(`${i},${j}`);
        if (exists && start < 0) start = i;
        if (!exists && start >= 0) { hruns.push({ y: ys[j], x0: xs[start], x1: xs[i] }); start = -1; }
      }
    }
    // blocks (interior rects, excluding sidewalks)
    const done = new Uint8Array(nx * ny);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = j * nx + i;
      if (done[a]) continue;
      done[a] = 1;
      let x0 = xs[i] + 3, x1 = xs[i + 1] - 2, y0 = ys[j] + 3, y1 = ys[j + 1] - 2;
      const m = mergedWith[a];
      if (m >= 0) {
        done[m] = 1;
        if (m === a + 1) x1 = xs[i + 2] - 2;
        else if (m === a + nx) y1 = ys[j + 2] - 2;
      }
      blocks.push({ d: di, x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, special: null });
    }
  });

  // ---- 4. paint roads, then sidewalks
  for (const r of vruns) for (let y = r.y0; y <= r.y1 + 1; y++) { set(r.x, y, TILE.ROAD); set(r.x + 1, y, TILE.ROAD); }
  for (const r of hruns) for (let x = r.x0; x <= r.x1 + 1; x++) { set(x, r.y, TILE.ROAD); set(x, r.y + 1, TILE.ROAD); }
  const sidewalk = (x: number, y: number) => { if (get(x, y) === TILE.VOID) set(x, y, TILE.SIDEWALK); };
  for (const r of vruns) for (let y = r.y0 - 1; y <= r.y1 + 2; y++) { sidewalk(r.x - 1, y); sidewalk(r.x + 2, y); }
  for (const r of hruns) for (let x = r.x0 - 1; x <= r.x1 + 2; x++) { sidewalk(x, r.y - 1); sidewalk(x, r.y + 2); }

  // ---- 5. road graph
  const nodeKey = new Map<string, number>();
  const nodes: RoadNode[] = [];
  const nodeAt = (x: number, y: number) => {
    const k = `${x},${y}`;
    let id = nodeKey.get(k);
    if (id === undefined) {
      id = nodes.length;
      nodeKey.set(k, id);
      nodes.push({ id, tx: x, ty: y, x: (x + 1) * T, y: (y + 1) * T, arms: [-1, -1, -1, -1], district: 0 });
    }
    return id;
  };
  const vNodes: number[][] = vruns.map(() => []), hNodes: number[][] = hruns.map(() => []);
  vruns.forEach((v, vi) => hruns.forEach((h, hi) => {
    if (v.x >= h.x0 && v.x <= h.x1 && h.y >= v.y0 && h.y <= v.y1) {
      const id = nodeAt(v.x, h.y);
      vNodes[vi].push(id); hNodes[hi].push(id);
    }
  }));
  vNodes.forEach((list) => {
    const u = [...new Set(list)].sort((a, b) => nodes[a].ty - nodes[b].ty);
    for (let k = 0; k + 1 < u.length; k++) { nodes[u[k]].arms[2] = u[k + 1]; nodes[u[k + 1]].arms[0] = u[k]; }
  });
  hNodes.forEach((list) => {
    const u = [...new Set(list)].sort((a, b) => nodes[a].tx - nodes[b].tx);
    for (let k = 0; k + 1 < u.length; k++) { nodes[u[k]].arms[1] = u[k + 1]; nodes[u[k + 1]].arms[3] = u[k]; }
  });
  // crosswalks on every arm
  for (const n of nodes) {
    for (let d = 0; d < 4; d++) {
      if (n.arms[d] < 0) continue;
      const cells: [number, number][] =
        d === 0 ? [[n.tx, n.ty - 1], [n.tx + 1, n.ty - 1]] :
        d === 1 ? [[n.tx + 2, n.ty], [n.tx + 2, n.ty + 1]] :
        d === 2 ? [[n.tx, n.ty + 2], [n.tx + 1, n.ty + 2]] :
        [[n.tx - 1, n.ty], [n.tx - 1, n.ty + 1]];
      for (const [x, y] of cells) if (get(x, y) === TILE.ROAD) flags[I(x, y)] |= FLAG.CROSSWALK;
    }
  }

  // ---- 6. district map
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const c = x <= X1 ? 0 : x <= X2 ? 1 : 2; // a border road's west lane belongs to the west district
    const r = y <= YB ? 0 : 1;
    dist[I(x, y)] = dIndex[r][c];
  }
  for (const n of nodes) n.district = dist[I(n.tx, n.ty)];

  // ---- 7. specials
  const byDistrict: Block[][] = districts.map(() => []);
  blocks.forEach((b) => byDistrict[b.d].push(b));
  const lotEstimate = (b: Block, st: StyleSpec) => {
    const depth = Math.min(b.w, b.h), length = Math.max(b.w, b.h);
    return (depth >= 2 * st.minDepth + 1 ? 2 : 1) * Math.max(1, Math.floor(length / ((st.lot[0] + st.lot[1]) / 2)));
  };
  districts.forEach((def, di) => {
    const st = STYLE[def.style];
    const need = Math.ceil(Object.values(def.services).reduce((a, n) => a + n, 0) * 1.4) + 2;
    let capacity = byDistrict[di].reduce((a, b) => a + lotEstimate(b, st), 0);
    const pool = rng.shuffle(byDistrict[di].filter((b) => b.w >= 6 && b.h >= 6));
    pool.sort((a, b) => a.w * a.h - b.w * b.h); // smallest suitable first, keep big blocks for buildings
    for (const sp of SPECIALS[def.style]) {
      if (sp === 'parking' && byDistrict[di].length < 9) continue;
      const k = rng.int(0, Math.min(2, pool.length - 1));
      const pick = pool[k];
      if (!pick || capacity - lotEstimate(pick, st) < need) continue;
      pool.splice(k, 1);
      pick.special = sp;
      capacity -= lotEstimate(pick, st);
    }
  });

  // ---- 8. lots
  const lots: Lot[] = [];
  let stripId = 0;
  blocks.forEach((b, bi) => {
    if (b.special) return;
    const def = districts[b.d];
    const st = STYLE[def.style];
    const horizontal = b.w >= b.h; // strips run along the long side
    const depth = horizontal ? b.h : b.w;
    const length = horizontal ? b.w : b.h;
    const minD = st.minDepth;
    let bandW = 0;
    if (depth >= 2 * minD + 2 && (st.band === 'alley' || st.band === 'court' || st.band === 'yard' || st.band === 'plaza')) bandW = 2;
    else if (depth >= 2 * minD + 1) bandW = 1;
    const strips: { off: number; d: number; front: number }[] = [];
    if (bandW > 0) {
      const d1 = Math.floor((depth - bandW) / 2), d2 = depth - bandW - d1;
      strips.push({ off: 0, d: d1, front: horizontal ? 0 : 3 });
      strips.push({ off: d1 + bandW, d: d2, front: horizontal ? 2 : 1 });
      // paint the band
      const bandTile = st.band === 'alley' ? TILE.ALLEY : st.band === 'plaza' ? TILE.PLAZA : st.band === 'hedge' ? TILE.HEDGE : st.band === 'court' ? TILE.DIRT : TILE.LOT;
      for (let k = 0; k < bandW; k++) for (let s = 0; s < length; s++) {
        const x = horizontal ? b.x + s : b.x + d1 + k, y = horizontal ? b.y + d1 + k : b.y + s;
        set(x, y, bandTile);
      }
      if (st.band === 'hedge') {
        // leave gaps so back yards are not sealed off
        for (let s = 2; s < length - 2; s += 5) {
          const x = horizontal ? b.x + s : b.x + d1, y = horizontal ? b.y + d1 : b.y + s;
          set(x, y, TILE.GRASS);
        }
      }
    } else {
      strips.push({ off: 0, d: depth, front: horizontal ? (rng.chance(0.5) ? 0 : 2) : (rng.chance(0.5) ? 3 : 1) });
    }
    for (const s of strips) {
      const sid = stripId++;
      let pos = 0, order = 0;
      while (pos < length) {
        let w = rng.int(st.lot[0], st.lot[1]);
        if (length - pos - w < st.lot[0]) w = length - pos;
        const lx = horizontal ? b.x + pos : b.x + s.off;
        const ly = horizontal ? b.y + s.off : b.y + pos;
        lots.push({
          d: b.d, block: bi, strip: sid, order: order++,
          x: lx, y: ly, w: horizontal ? w : s.d, h: horizontal ? s.d : w,
          front: s.front, kind: null, service: false, dead: false,
        });
        pos += w;
      }
    }
  });

  const frontage = (l: Lot) => (l.front === 0 || l.front === 2 ? l.w : l.h);
  const lotDepth = (l: Lot) => (l.front === 0 || l.front === 2 ? l.h : l.w);
  const fits = (l: Lot, k: string) => frontage(l) >= KIND[k].minW && lotDepth(l) >= KIND[k].minD;

  function mergeForWidth(cands: Lot[], k: string): Lot | null {
    // merge consecutive unassigned lots in the same strip until the frontage fits
    const byStrip = new Map<number, Lot[]>();
    for (const l of cands) { const a = byStrip.get(l.strip) ?? []; a.push(l); byStrip.set(l.strip, a); }
    const strips = rng.shuffle([...byStrip.values()]);
    for (const s of strips) {
      s.sort((a, b) => a.order - b.order);
      for (let i = 0; i < s.length; i++) {
        let fw = 0; const group: Lot[] = [];
        for (let j = i; j < s.length; j++) {
          if (j > i && s[j].order !== s[j - 1].order + 1) break;
          group.push(s[j]); fw += frontage(s[j]);
          if (fw >= KIND[k].minW && lotDepth(s[j]) >= KIND[k].minD) {
            const first = group[0];
            for (const g of group.slice(1)) {
              g.dead = true;
              if (first.front === 0 || first.front === 2) first.w += g.w; else first.h += g.h;
            }
            return first;
          }
        }
      }
    }
    return null;
  }

  // services first (largest footprint first), then the district mix
  districts.forEach((def, di) => {
    const wanted: string[] = [];
    for (const [k, n] of Object.entries(def.services)) for (let i = 0; i < n; i++) wanted.push(k);
    wanted.sort((a, b) => KIND[b].minW - KIND[a].minW);
    for (const k of wanted) {
      const free = lots.filter((l) => l.d === di && !l.kind && !l.dead);
      const fitting = free.filter((l) => fits(l, k));
      let lot: Lot | null | undefined = fitting.length
        ? rng.weighted(fitting.map((l) => [l, 1 / (1 + frontage(l) - KIND[k].minW)] as const))
        : mergeForWidth(free, k);
      if (!lot) lot = free.sort((a, b) => frontage(b) * lotDepth(b) - frontage(a) * lotDepth(a))[0];
      if (!lot) throw new Error(`citygen: no lot for ${k} in ${def.id}`);
      lot.kind = k; lot.service = true;
    }
    const mix = Object.entries(def.mix);
    for (const l of lots) {
      if (l.d !== di || l.kind || l.dead) continue;
      const k = rng.weighted(mix.filter(([kind]) => fits(l, kind)));
      l.kind = k ?? (fits(l, 'shop') && def.style !== 'estates' ? 'shop' : 'garden');
    }
  });

  // ---- 9. build lots
  const buildings: Building[] = [];
  const parking: ParkingSpot[] = [];
  const props: Prop[] = [];
  const nameUse = new Map<string, number>();
  const pickName = (kind: string, style: string): string => {
    if (kind === 'bank') return style === 'financial' ? NAMES.bank[0] : NAMES.bank[1];
    const shop = SHOP_FOR_KIND[kind];
    if (shop && kind !== 'bar') return DATA.shop[shop].name;
    if (kind === 'safehouse') return 'Safehouse';
    const pool = NAMES[kind];
    if (!pool) return '';
    const n = nameUse.get(kind) ?? 0;
    nameUse.set(kind, n + 1);
    const base = pool[(n + rng.int(0, pool.length - 1)) % pool.length];
    return base.replace('{n}', rng.pick(FIRST));
  };

  /** Local lot coordinates: u along the frontage (0..fw-1), v inward from the front (0..ld-1). */
  const lotTile = (l: Lot, u: number, v: number): [number, number] => {
    switch (l.front) {
      case 0: return [l.x + u, l.y + v];
      case 2: return [l.x + u, l.y + l.h - 1 - v];
      case 3: return [l.x + v, l.y + u];
      default: return [l.x + l.w - 1 - v, l.y + u];
    }
  };
  const frontAngle = (front: number) => [-Math.PI / 2, 0, Math.PI / 2, Math.PI][front];

  for (const l of lots) {
    if (l.dead) continue;
    const def = districts[l.d];
    const fw = frontage(l), ld = lotDepth(l);
    if (l.kind === 'garden' || !l.kind) {
      for (let v = 0; v < ld; v++) for (let u = 0; u < fw; u++) { const [x, y] = lotTile(l, u, v); set(x, y, TILE.GRASS); }
      for (let k = 0; k < Math.max(1, Math.floor((fw * ld) / 6)); k++) {
        const [x, y] = lotTile(l, rng.int(0, fw - 1), rng.int(0, ld - 1));
        props.push({ kind: 'tree', x: (x + 0.5) * T + rng.range(-6, 6), y: (y + 0.5) * T + rng.range(-6, 6), r: rng.range(13, 20), angle: rng.range(0, 6.28) });
      }
      continue;
    }
    const spec = KIND[l.kind];
    let setback = Math.min(spec.setback, Math.max(0, ld - 2));
    const margin = fw - 2 * spec.margin >= 2 ? spec.margin : 0;
    const bd = Math.max(2, Math.min(spec.maxDepth, ld - setback));
    if (setback + bd > ld) setback = Math.max(0, ld - bd);
    // yard
    for (let v = 0; v < ld; v++) for (let u = 0; u < fw; u++) {
      const [x, y] = lotTile(l, u, v);
      set(x, y, spec.yard);
      flags[I(x, y)] |= FLAG.YARD;
    }
    // building footprint
    const u0 = margin, u1 = fw - 1 - margin, v0 = setback, v1 = setback + bd - 1;
    const [ax, ay] = lotTile(l, u0, v0), [bx, by] = lotTile(l, u1, v1);
    const rx = Math.min(ax, bx), ry = Math.min(ay, by), rw = Math.abs(bx - ax) + 1, rh = Math.abs(by - ay) + 1;
    const id = buildings.length;
    for (let y = ry; y < ry + rh; y++) for (let x = rx; x < rx + rw; x++) { set(x, y, TILE.BUILDING); buildingAt[I(x, y)] = id; }
    // door on the front wall
    const du = rng.int(u0 + (u1 - u0 >= 2 ? 1 : 0), u1 - (u1 - u0 >= 2 ? 1 : 0));
    const [dtx, dty] = lotTile(l, du, v0);
    const fdx = DIR_X[l.front], fdy = DIR_Y[l.front];
    const door: Door = {
      tx: dtx, ty: dty, dir: l.front, fx: dtx + fdx, fy: dty + fdy,
      x: (dtx + 0.5 + fdx * 0.5) * T + fdx * 9, y: (dty + 0.5 + fdy * 0.5) * T + fdy * 9,
    };
    const neonKinds = ['club', 'bar', 'casino', 'arcade', 'diner', 'liquor'];
    const b: Building = {
      id, kind: l.kind, district: l.d, x: rx, y: ry, w: rw, h: rh, door,
      name: pickName(l.kind, def.style), roof: rng.pick(def.palette.roofs),
      height: rng.int(spec.height[0], spec.height[1]),
      shop: SHOP_FOR_KIND[l.kind] ?? null, service: l.service,
      neon: neonKinds.includes(l.kind) && (def.style === 'nightlife' || rng.chance(0.5)) ? rng.pick(NEON) : null,
      faction: l.kind === 'hq' ? def.faction : null,
    };
    buildings.push(b);
    // hedges along side and back lot edges (mansions)
    if (spec.hedge) {
      for (let v = 0; v < ld; v++) for (const u of [0, fw - 1]) {
        const [x, y] = lotTile(l, u, v);
        if (get(x, y) !== TILE.BUILDING && v > 0) set(x, y, TILE.HEDGE);
      }
      for (let u = 0; u < fw; u++) { const [x, y] = lotTile(l, u, ld - 1); if (get(x, y) !== TILE.BUILDING) set(x, y, TILE.HEDGE); }
    }
    // driveway and parked spot
    if (spec.driveway && setback >= 2) {
      const du2 = du === u1 - 1 || du === u1 ? u0 : u1;
      for (let v = 0; v < setback; v++) { const [x, y] = lotTile(l, du2, v); set(x, y, TILE.LOT); flags[I(x, y)] |= FLAG.DRIVEWAY; }
      const [px, py] = lotTile(l, du2, 0), [qx, qy] = lotTile(l, du2, setback - 1);
      parking.push({ x: ((px + qx) / 2 + 0.5) * T, y: ((py + qy) / 2 + 0.5) * T, angle: frontAngle(l.front) + Math.PI, district: l.d, kind: 'driveway', building: id });
    }
    // apron parking in front (police, chop and paint shops, warehouses)
    if (spec.apron && setback >= 2) {
      let n = 0;
      for (let u = u0; u <= u1 && n < 3; u += 2) {
        if (Math.abs(u - du) < 1) continue;
        const [px, py] = lotTile(l, u, 0), [qx, qy] = lotTile(l, u, 1);
        parking.push({
          x: ((px + qx) / 2 + 0.5) * T, y: ((py + qy) / 2 + 0.5) * T, angle: frontAngle(l.front) + Math.PI,
          district: l.d, kind: l.kind === 'police' ? 'police' : 'apron', building: id,
        });
        n++;
      }
    }
    // trees in grass yards
    if (spec.yard === TILE.GRASS) {
      for (let v = 0; v < ld; v++) for (let u = 0; u < fw; u++) {
        const [x, y] = lotTile(l, u, v);
        if (get(x, y) === TILE.GRASS && rng.chance(0.12)) {
          props.push({ kind: 'tree', x: (x + 0.5) * T + rng.range(-5, 5), y: (y + 0.5) * T + rng.range(-5, 5), r: rng.range(12, 19), angle: rng.range(0, 6.28) });
        }
      }
    }
    if (spec.yard === TILE.PLAZA && rng.chance(0.6)) {
      const [x, y] = lotTile(l, u0 === 0 ? 0 : u0 - 1, Math.max(0, setback - 1));
      if (get(x, y) === TILE.PLAZA) props.push({ kind: 'planter', x: (x + 0.5) * T, y: (y + 0.5) * T, r: 9, angle: 0 });
    }
  }

  // ---- 10. special blocks
  const sites: Site[] = [];
  for (const b of blocks) {
    if (!b.special) continue;
    const fill = (t: number) => { for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) set(x, y, t); };
    const cx = b.x + Math.floor(b.w / 2), cy = b.y + Math.floor(b.h / 2);
    switch (b.special) {
      case 'park': {
        fill(TILE.GRASS);
        for (let x = b.x; x < b.x + b.w; x++) set(x, cy, TILE.PLAZA);
        for (let y = b.y; y < b.y + b.h; y++) set(cx, y, TILE.PLAZA);
        for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
          if (get(x, y) === TILE.GRASS && Math.abs(x - cx) > 1 && Math.abs(y - cy) > 1 && rng.chance(0.16)) {
            props.push({ kind: 'tree', x: (x + 0.5) * T + rng.range(-6, 6), y: (y + 0.5) * T + rng.range(-6, 6), r: rng.range(14, 22), angle: rng.range(0, 6.28) });
          }
        }
        props.push({ kind: 'bench', x: (cx - 1.5) * T, y: (cy + 0.5) * T, r: 8, angle: 0 });
        props.push({ kind: 'bench', x: (cx + 2.5) * T, y: (cy + 0.5) * T, r: 8, angle: 0 });
        break;
      }
      case 'plaza': {
        fill(TILE.PLAZA);
        set(cx, cy, TILE.WATER); set(cx - 1, cy, TILE.WATER); set(cx, cy - 1, TILE.WATER); set(cx - 1, cy - 1, TILE.WATER);
        for (const [dx, dy] of [[-3, -3], [2, -3], [-3, 2], [2, 2]]) {
          const x = cx + dx, y = cy + dy;
          if (x > b.x && y > b.y && x < b.x + b.w - 1 && y < b.y + b.h - 1) props.push({ kind: 'planter', x: (x + 0.5) * T, y: (y + 0.5) * T, r: 10, angle: 0 });
        }
        for (let k = 0; k < 6; k++) {
          const x = b.x + rng.int(0, b.w - 1), y = b.y + rng.int(0, b.h - 1);
          if (Math.abs(x - cx) > 2 || Math.abs(y - cy) > 2) props.push({ kind: 'tree', x: (x + 0.5) * T, y: (y + 0.5) * T, r: rng.range(12, 16), angle: rng.range(0, 6.28) });
        }
        break;
      }
      case 'court': {
        fill(TILE.GRASS);
        const cw = Math.min(b.w - 2, 9), ch = Math.min(b.h - 2, 6);
        const x0 = b.x + Math.floor((b.w - cw) / 2), y0 = b.y + Math.floor((b.h - ch) / 2);
        for (let y = y0; y < y0 + ch; y++) for (let x = x0; x < x0 + cw; x++) {
          const edge = x === x0 || y === y0 || x === x0 + cw - 1 || y === y0 + ch - 1;
          set(x, y, edge ? TILE.FENCE : TILE.LOT);
        }
        set(x0 + Math.floor(cw / 2), y0 + ch - 1, TILE.LOT); // gate
        set(x0 + Math.floor(cw / 2), y0, TILE.LOT);
        props.push({ kind: 'hoop', x: (x0 + 1.5) * T, y: (y0 + ch / 2) * T, r: 6, angle: 0 });
        props.push({ kind: 'hoop', x: (x0 + cw - 1.5) * T, y: (y0 + ch / 2) * T, r: 6, angle: Math.PI });
        break;
      }
      case 'construction': {
        fill(TILE.DIRT);
        const horizontalGate = b.w >= b.h;
        // fence ring with a two-tile gate on a long side
        for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
          if (x === b.x || y === b.y || x === b.x + b.w - 1 || y === b.y + b.h - 1) set(x, y, TILE.FENCE);
        }
        const gx = horizontalGate ? cx : b.x, gy = horizontalGate ? b.y + b.h - 1 : cy;
        set(gx, gy, TILE.DIRT);
        if (horizontalGate) set(gx + 1, gy, TILE.DIRT); else set(gx, gy + 1, TILE.DIRT);
        // material stacks
        for (let k = 0; k < 3; k++) {
          const x = b.x + 2 + rng.int(0, Math.max(0, b.w - 6)), y = b.y + 2 + rng.int(0, Math.max(0, b.h - 6));
          if (Math.abs(x - gx) + Math.abs(y - gy) > 3) props.push({ kind: 'pallet', x: (x + 0.5) * T, y: (y + 0.5) * T, r: 10, angle: rng.range(0, 3) });
        }
        props.push({ kind: 'crane', x: (b.x + 2) * T, y: (b.y + 2) * T, r: 20, angle: rng.range(0, 6.28) });
        const truck: ParkingSpot = horizontalGate
          ? { x: (gx + 1) * T, y: (gy - 1.5) * T, angle: Math.PI / 2, district: b.d, kind: 'lot', building: -1 }
          : { x: (gx + 1.5) * T, y: (gy + 1) * T, angle: Math.PI, district: b.d, kind: 'lot', building: -1 };
        sites.push({
          id: sites.length, district: b.d, x0: b.x, y0: b.y, x1: b.x + b.w - 1, y1: b.y + b.h - 1,
          gate: { tx: gx, ty: gy },
          copper: { x: (b.x + b.w - 2.5) * T, y: (b.y + 2.5) * T },
          truck,
        });
        break;
      }
      case 'parking': {
        fill(TILE.LOT);
        // double rows of bays facing north/south with an aisle between
        for (let y = b.y; y + 1 < b.y + b.h; y += 5) {
          for (let x = b.x + 1; x < b.x + b.w - 1; x++) {
            parking.push({ x: (x + 0.5) * T, y: (y + 1) * T, angle: Math.PI / 2, district: b.d, kind: 'lot', building: -1 });
            if (y + 3 < b.y + b.h - 1) parking.push({ x: (x + 0.5) * T, y: (y + 4) * T, angle: -Math.PI / 2, district: b.d, kind: 'lot', building: -1 });
          }
        }
        break;
      }
      case 'containers': {
        fill(TILE.LOT);
        for (let y = b.y + 1; y < b.y + b.h - 3; y += 3) {
          for (let x = b.x + 1; x + 2 < b.x + b.w - 1; x += 5) {
            if (rng.chance(0.75)) { set(x, y, TILE.CONTAINER); set(x + 1, y, TILE.CONTAINER); set(x + 2, y, TILE.CONTAINER); }
          }
        }
        for (let x = b.x + 1; x < b.x + b.w - 1; x += 3) {
          parking.push({ x: (x + 0.5) * T, y: (b.y + b.h - 1) * T, angle: -Math.PI / 2, district: b.d, kind: 'lot', building: -1 });
        }
        props.push({ kind: 'crane', x: (b.x + b.w - 3) * T, y: (b.y + 2) * T, r: 26, angle: rng.range(0, 6.28) });
        break;
      }
      case 'basin': {
        fill(TILE.WATER);
        for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) {
          if (x === b.x || y === b.y || x === b.x + b.w - 1 || y === b.y + b.h - 1) set(x, y, TILE.PIER);
        }
        for (let y = b.y + 1; y < b.y + Math.floor(b.h * 0.6); y++) set(cx, y, TILE.PIER);
        for (let x = b.x + 1; x < b.x + b.w - 1; x += 3) {
          props.push({ kind: 'bollard', x: (x + 0.5) * T, y: (b.y + 0.8) * T, r: 3, angle: 0 });
        }
        break;
      }
    }
  }

  // leftover voids inside the city become dirt
  for (let i = 0; i < W * H; i++) if (tiles[i] === TILE.VOID) tiles[i] = TILE.DIRT;

  // ---- 11. dumpsters (hiding spots) in wide alleys and yards, only where they never cut a path
  const walkable = (x: number, y: number) => !SOLID[get(x, y)];
  const isSimple = (x: number, y: number) => {
    const ring: [number, number][] = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
    const w = ring.map(([dx, dy]) => walkable(x + dx, y + dy));
    let arcsWithEdge = 0;
    for (let k = 0; k < 8; k++) {
      if (!w[k] || w[(k + 7) % 8]) continue; // start of an arc
      let hasEdge = false;
      for (let j = k; w[j % 8] && j < k + 8; j++) if ((j % 8) % 2 === 0) hasEdge = true;
      if (hasEdge) arcsWithEdge++;
    }
    if (w.every(Boolean)) return false;
    return arcsWithEdge <= 1;
  };
  const doorFront = new Set(buildings.map((b) => I(b.door.fx, b.door.fy)));
  const parkedTiles = new Set(parking.map((p) => I(Math.floor(p.x / T), Math.floor(p.y / T))));
  for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) {
    const t = get(x, y);
    if (t !== TILE.ALLEY && !(t === TILE.LOT && flags[I(x, y)] & FLAG.YARD)) continue;
    if (doorFront.has(I(x, y)) || parkedTiles.has(I(x, y))) continue;
    const touchesBuilding = [0, 1, 2, 3].some((d) => get(x + DIR_X[d], y + DIR_Y[d]) === TILE.BUILDING);
    if (!touchesBuilding || !rng.chance(t === TILE.ALLEY ? 0.12 : 0.06)) continue;
    if (isSimple(x, y)) set(x, y, TILE.DUMPSTER);
  }

  // ---- 12. streetlights along every run, staggered on both sides
  const light = (x: number, y: number, ox: number, oy: number) => {
    if (get(x, y) !== TILE.SIDEWALK) return;
    props.push({ kind: 'streetlight', x: (x + 0.5) * T + ox, y: (y + 0.5) * T + oy, r: 4, angle: Math.atan2(oy, ox) });
  };
  for (const r of vruns) for (let y = r.y0 + 3; y <= r.y1 - 1; y += 6) { light(r.x - 1, y, 11, 0); light(r.x + 2, y + 3, -11, 0); }
  for (const r of hruns) for (let x = r.x0 + 3; x <= r.x1 - 1; x += 6) { light(x, r.y - 1, 0, 11); light(x + 3, r.y + 2, 0, -11); }
  for (const b of blocks) if (b.special === 'parking' || b.special === 'park' || b.special === 'plaza') {
    props.push({ kind: 'streetlight', x: (b.x + b.w / 2) * T, y: (b.y + b.h / 2 + (b.special === 'plaza' ? 2.5 : 0)) * T, r: 4, angle: 0 });
  }
  // lit tiles near lights and active doorways
  const lightPoints: [number, number, number][] = props.filter((p) => p.kind === 'streetlight').map((p) => [p.x, p.y, 3.2]);
  for (const b of buildings) if (b.shop || b.neon || ['corner_store', 'liquor', 'diner', 'bank', 'police', 'clinic', 'jewelry', 'club', 'casino'].includes(b.kind)) {
    lightPoints.push([b.door.x, b.door.y, 2.2]);
  }
  for (const [px, py, rad] of lightPoints) {
    const tx = Math.floor(px / T), ty = Math.floor(py / T), R = Math.ceil(rad);
    for (let y = ty - R; y <= ty + R; y++) for (let x = tx - R; x <= tx + R; x++) {
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      if ((x + 0.5 - px / T) ** 2 + (y + 0.5 - py / T) ** 2 <= rad * rad) flags[I(x, y)] |= FLAG.LIT;
    }
  }

  // ---- 12b. side-lot parking: a car-sized pair of lot tiles away from other bays becomes a parking spot
  {
    const claimed = new Uint8Array(W * H);
    const near = (x: number, y: number) => parking.some((s) => Math.abs(s.x / T - x - 0.5) < 2.5 && Math.abs(s.y / T - y - 0.5) < 2.5);
    const free = (x: number, y: number) => get(x, y) === TILE.LOT && !(flags[I(x, y)] & FLAG.DRIVEWAY) && !claimed[I(x, y)];
    const claim = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) if (x >= 0 && y >= 0 && x < W && y < H) claimed[I(x, y)] = 1;
    };
    const opensOnStreet = (x0: number, y0: number, x1: number, y1: number) => {
      for (let y = y0 - 1; y <= y1 + 1; y++) for (let x = x0 - 1; x <= x1 + 1; x++) {
        const t = get(x, y);
        if (t === TILE.SIDEWALK || t === TILE.ROAD) return true;
      }
      return false;
    };
    for (let y = 1; y < H - 2; y++) for (let x = 1; x < W - 2; x++) {
      if (!free(x, y) || near(x, y)) continue;
      if (free(x, y + 1) && opensOnStreet(x, y, x, y + 1)) {
        parking.push({ x: (x + 0.5) * T, y: (y + 1) * T, angle: rng.chance(0.5) ? Math.PI / 2 : -Math.PI / 2, district: dist[I(x, y)], kind: 'lot', building: -1 });
        claim(x, y, x, y + 1);
      } else if (free(x + 1, y) && opensOnStreet(x, y, x + 1, y)) {
        parking.push({ x: (x + 1) * T, y: (y + 0.5) * T, angle: rng.chance(0.5) ? 0 : Math.PI, district: dist[I(x, y)], kind: 'lot', building: -1 });
        claim(x, y, x + 1, y);
      }
    }
  }

  // ---- 13. location pools
  const sidewalks: number[][] = districts.map(() => []);
  const alleys: number[][] = districts.map(() => []);
  const walls: WallSpot[] = [];
  const doorTiles = new Set(buildings.map((b) => I(b.door.tx, b.door.ty)));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = I(x, y), t = tiles[i];
    if (t === TILE.SIDEWALK) {
      sidewalks[dist[i]].push(i);
      for (let d = 0; d < 4; d++) {
        const nx = x + DIR_X[d], ny = y + DIR_Y[d];
        if (get(nx, ny) === TILE.BUILDING && !doorTiles.has(I(nx, ny))) {
          walls.push({
            tx: x, ty: y, dir: d,
            x: (x + 0.5 + DIR_X[d] * 0.5) * T, y: (y + 0.5 + DIR_Y[d] * 0.5) * T,
            district: dist[i], building: buildingAt[I(nx, ny)],
          });
          break;
        }
      }
    } else if (t === TILE.ALLEY) alleys[dist[i]].push(i);
  }

  return {
    seed, W, H, T, tiles, flags, district: dist, buildingAt, buildings, nodes, parking, sites, walls, props,
    sidewalks, alleys, districts: districts as DistrictDef[],
    lines: { v: [...new Set(vruns.map((r) => r.x))].sort((a, b) => a - b), h: [...new Set(hruns.map((r) => r.y))].sort((a, b) => a - b) },
  };
}

export { STYLE, KIND };
