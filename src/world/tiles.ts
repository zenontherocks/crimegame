// Tile ids and per-type lookups. Tiles are 32×32 world units (districts.json → map.tile).

export const TILE = {
  VOID: 0,
  ROAD: 1,
  SIDEWALK: 2,
  ALLEY: 3,
  LOT: 4,
  PLAZA: 5,
  GRASS: 6,
  DIRT: 7,
  PIER: 8,
  BUILDING: 10,
  WALL: 11,
  WATER: 12,
  RAIL: 13,
  CONTAINER: 14,
  FENCE: 15,
  HEDGE: 16,
  DUMPSTER: 17,
} as const;
export type TileId = (typeof TILE)[keyof typeof TILE];

function table(ids: number[]): Uint8Array {
  const t = new Uint8Array(32);
  for (const id of ids) t[id] = 1;
  return t;
}

/** Blocks movement (people and cars). */
export const SOLID = table([TILE.VOID, TILE.BUILDING, TILE.WALL, TILE.WATER, TILE.RAIL, TILE.CONTAINER, TILE.FENCE, TILE.HEDGE, TILE.DUMPSTER]);
/** Blocks line of sight. */
export const OPAQUE = table([TILE.BUILDING, TILE.WALL, TILE.CONTAINER, TILE.HEDGE]);
/** Ambient pedestrians walk only on these (plus crosswalk road tiles). */
export const PED_TILE = table([TILE.SIDEWALK, TILE.PLAZA, TILE.PIER]);

/** Tile flag bits (City.flags). */
export const FLAG = {
  CROSSWALK: 1,
  LIT: 2,
  DRIVEWAY: 4,
  YARD: 8,
} as const;

/** Directions: 0 = N, 1 = E, 2 = S, 3 = W. */
export const DIR_X = [0, 1, 0, -1] as const;
export const DIR_Y = [-1, 0, 1, 0] as const;
export const DIR_ANGLE = [-Math.PI / 2, 0, Math.PI / 2, Math.PI] as const;
export const opposite = (d: number) => (d + 2) & 3;
