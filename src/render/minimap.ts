// Pre-rendered city map used by the HUD minimap and the City Map screen.
import type { City } from '../world/city';
import { TILE } from '../world/tiles';

export const MAP_PX = 3; // pixels per tile in the pre-render

const COLORS: Record<number, string> = {
  [TILE.ROAD]: '#5d6168', [TILE.SIDEWALK]: '#3d4046', [TILE.ALLEY]: '#34363a', [TILE.LOT]: '#2e3034',
  [TILE.PLAZA]: '#4a4744', [TILE.GRASS]: '#22381f', [TILE.DIRT]: '#3a3024', [TILE.PIER]: '#4a3a28',
  [TILE.WATER]: '#0f2a40', [TILE.RAIL]: '#2e2a26', [TILE.WALL]: '#34342f', [TILE.CONTAINER]: '#4b3a33',
  [TILE.FENCE]: '#3a3024', [TILE.HEDGE]: '#1c2e1a', [TILE.DUMPSTER]: '#34363a', [TILE.BUILDING]: '#191a1e',
};

export function prerenderMap(city: City): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = city.W * MAP_PX; c.height = city.H * MAP_PX;
  const g = c.getContext('2d')!;
  for (let y = 0; y < city.H; y++) for (let x = 0; x < city.W; x++) {
    const t = city.tiles[y * city.W + x];
    g.fillStyle = COLORS[t] ?? '#000';
    g.fillRect(x * MAP_PX, y * MAP_PX, MAP_PX, MAP_PX);
  }
  // buildings tinted by district
  for (const b of city.buildings) {
    const d = city.districts[b.district];
    g.fillStyle = d.palette.roofs[0];
    g.globalAlpha = 0.55;
    g.fillRect(b.x * MAP_PX + 0.5, b.y * MAP_PX + 0.5, b.w * MAP_PX - 1, b.h * MAP_PX - 1);
    g.globalAlpha = 1;
  }
  return c;
}
