// Ambient traffic: spawns on lanes around the player, follows the lane graph, yields and brakes for obstacles.
import { DATA } from '../data';
import type { Game } from '../game/game';
import { Vehicle } from '../entities/vehicle';
import { Character, randomLook } from '../entities/character';
import { laneOut } from '../world/city';
import { planLane, obstacleAhead, boxBusy, steerTo, unstick, type Waypoint } from './drive';

export type AiCar = Vehicle & { wps?: Waypoint[]; wait?: number };

const MAX_TRAFFIC = 28;

export function pickModel(g: Game, district: string, rnd: () => number): string {
  const entries = DATA.vehicles.vehicles.map((v) => [v.id, v.spawn[district] ?? 0] as const).filter(([, w]) => w > 0);
  let total = entries.reduce((a, [, w]) => a + w, 0);
  let r = rnd() * total;
  for (const [id, w] of entries) { r -= w; if (r < 0) return id; }
  total = 0;
  return entries[0]?.[0] ?? 'corva_sedan';
}

/** Spawn a car driving on a lane at progress t (0..1), with a civilian driver. */
export function spawnLaneCar(g: Game, node: number, dir: number, t: number, model?: string, owner: 'civ' | 'police' = 'civ'): AiCar | null {
  const c = g.city;
  const n = c.nodes[node];
  if (n.arms[dir] < 0) return null;
  const L = laneOut(c, n, dir);
  const x = L.ax + (L.bx - L.ax) * t, y = L.ay + (L.by - L.ay) * t;
  if (g.nearVehicles(x, y, 50).some((o) => (o.x - x) ** 2 + (o.y - y) ** 2 < 55 * 55)) return null;
  const district = c.districts[c.district[Math.floor(y / c.T) * c.W + Math.floor(x / c.T)]].id;
  const id = model ?? pickModel(g, district, Math.random);
  const def = DATA.vehicle[id];
  const color = def.colors[Math.floor(Math.random() * def.colors.length)];
  const angle = [-Math.PI / 2, 0, Math.PI / 2, Math.PI][dir];
  const v = new Vehicle(def, x, y, angle, color, owner) as AiCar;
  v.sleep = false; v.locked = false; v.brain = owner === 'police' ? 'patrol' : 'traffic';
  const sp = owner === 'police' ? 140 : 120 + Math.random() * 40;
  v.vx = Math.cos(angle) * sp * 0.6; v.vy = Math.sin(angle) * sp * 0.6;
  v.t2 = sp;
  v.wps = [];
  planLane(g, v, node, dir);
  g.addVehicle(v);
  if (owner === 'civ') {
    const d = new Character('ped', 'civilian', x, y, randomLook(Math.random));
    d.vehicle = v; v.driver = d; d.brain = 'driver';
    g.addChar(d);
  }
  return v;
}

export function updateTraffic(g: Game, dt: number) {
  const p = g.player;
  // despawn far traffic
  for (const v of g.vehicles) {
    if (v.brain !== 'traffic' || v.despawn) continue;
    const d2 = (v.x - p.x) ** 2 + (v.y - p.y) ** 2;
    if (d2 > 1350 * 1350 && !g.cam.visible(v.x, v.y, 80)) { v.despawn = true; if (v.driver) v.driver.despawn = true; }
  }
  // spawn to target density
  const live = g.vehicles.filter((v) => v.brain === 'traffic' && !v.despawn).length;
  const dens = g.districtDef(p.x, p.y).trafficDensity;
  const target = Math.min(MAX_TRAFFIC, Math.round(22 * dens));
  if (live < target) {
    for (let tries = 0; tries < 6; tries++) {
      const n = g.city.nodes[Math.floor(Math.random() * g.city.nodes.length)];
      const d = Math.hypot(n.x - p.x, n.y - p.y);
      const initial = g.time < 1;
      if (d > 1000 || (!initial && d < 420)) continue;
      if (!initial && g.cam.visible(n.x, n.y, 60)) continue;
      const dirs = [0, 1, 2, 3].filter((k) => n.arms[k] >= 0);
      const dir = dirs[Math.floor(Math.random() * dirs.length)];
      if (spawnLaneCar(g, n.id, dir, 0.2 + Math.random() * 0.6)) break;
    }
  }
  for (const v of g.vehicles as AiCar[]) {
    if (v.despawn || v.wrecked) continue;
    if (v.brain === 'traffic' || v.brain === 'patrol') driveLanes(g, v, dt);
    else if (v.brain === 'flee') fleeDrive(g, v, dt);
  }
}

/** Lane following with yielding and obstacle braking. */
export function driveLanes(g: Game, v: AiCar, dt: number) {
  if (!v.driver || v.driver.isDown) { v.input.throttle = 0; v.input.brake = 1; v.input.steer = 0; return; }
  const wps = (v.wps ??= []);
  if (wps.length < 4 && v.lane) planLane(g, v, v.lane.from, v.lane.dir);
  let w = wps[0];
  if (!w) { v.brain = 'flee'; return; }
  let dx = w.x - v.x, dy = w.y - v.y;
  // pass waypoints we have reached (or overshot along our heading)
  while (w && (dx * dx + dy * dy < 14 * 14 || (dx * Math.cos(v.angle) + dy * Math.sin(v.angle) < -4 && dx * dx + dy * dy < 60 * 60))) {
    wps.shift(); w = wps[0];
    if (!w) return;
    dx = w.x - v.x; dy = w.y - v.y;
  }
  const dist = Math.hypot(dx, dy);
  let want = v.t2;
  // slow for the turn
  const turnAhead = wps[0]?.stop && dist < 70;
  if (turnAhead) want = Math.min(want, 90);
  if (!w.stop && wps.length && dist < 40) want = Math.min(want, 85);
  // yield to a busy intersection
  if (w.stop && dist < 34) {
    if (boxBusy(g, v, w.node)) {
      v.wait = (v.wait ?? 0) + dt;
      if (v.wait < 3) want = 0;
    } else v.wait = 0;
  }
  // brake for anything ahead
  const look = 22 + Math.abs(v.forwardSpeed) * 0.55;
  const ob = obstacleAhead(g, v, look);
  if (ob < look) {
    want = Math.min(want, Math.max(0, (ob - 6) * 1.6));
    if (ob < 14) {
      v.honk = (v.honk || 0) + dt;
      if (v.honk > 1.6 && v.honk - dt <= 1.6) g.sound('horn', v.x, v.y, 0.4);
    }
  } else v.honk = 0;
  // aim a little ahead along the path for smoother turns
  let tx = w.x, ty = w.y;
  const w2 = wps[1];
  if (w2 && dist < 26) { tx = (w.x + w2.x) / 2; ty = (w.y + w2.y) / 2; }
  steerTo(v, tx, ty, want);
  if (want < 1 && v.forwardSpeed < 10) { v.input.throttle = 0; v.input.brake = 1; }
  if (unstick(v, dt, want > 20 && ob > 40)) { /* reversing out */ }
}

/** A driver who has been carjacked or spooked drives off fast and then despawns. */
function fleeDrive(g: Game, v: AiCar, dt: number) {
  if (!v.driver) { v.input.throttle = 0; v.input.brake = 1; return; }
  v.t += dt;
  v.input.throttle = 1; v.input.brake = 0; v.input.steer = Math.sin(v.t * 0.7) * 0.2;
  unstick(v, dt, true);
  if (v.t > 12 && !g.cam.visible(v.x, v.y, 60)) { v.despawn = true; v.driver.despawn = true; }
}
