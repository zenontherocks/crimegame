// Cars and the arcade driving model (GDD B.6).
import type { VehicleDef } from '../data';
import type { City } from '../world/city';
import { collideCircle } from '../world/collision';
import type { Character } from './character';

export type VehicleOwner = 'civ' | 'police' | 'player' | 'gang' | 'encounter';

let nextId = 1;

export interface DriveInput { throttle: number; brake: number; steer: number; handbrake: boolean }

export class Vehicle {
  id = nextId++;
  def: VehicleDef;
  x: number; y: number; angle: number;
  vx = 0; vy = 0; av = 0;
  hp: number;
  color: string;
  driver: Character | null = null;
  riders: Character[] = [];
  owner: VehicleOwner;
  /** Parked cars need hotwiring. */
  locked = true;
  /** Reported stolen: police who see it raise wanted. */
  hot = false;
  stolenBy: 'player' | null = null;
  siren = false;
  alarm = 0;
  input: DriveInput = { throttle: 0, brake: 0, steer: 0, handbrake: false };
  /** Physics sleeps while parked and still. */
  sleep = true;
  honk = 0;
  smoke = 0;
  wrecked = false;
  despawn = false;
  /** AI scratch state. */
  brain = '';
  state = '';
  t = 0; t2 = 0;
  path: number[] = [];
  lane: { from: number; to: number; dir: number } | null = null;
  next = -1;
  stuck = 0;
  enc: unknown = null;
  encKey = '';
  focus = false;
  /** Seconds since last impact (for sound/damage throttling). */
  impactT = 0;
  lastHitBy: Vehicle | null = null;
  skid = 0;
  /** Stored in the garage / spawned as the player's own car. */
  garage = false;
  /** Parked by the city (respawns) rather than by an event. */
  ambient = false;
  /** Brake light timer for rendering. */
  braking = false;
  bodyDamage = 0;
  /** Cargo value paid on top of the car at a chop shop. */
  cargo = 0;

  constructor(def: VehicleDef, x: number, y: number, angle: number, color: string, owner: VehicleOwner) {
    this.def = def; this.x = x; this.y = y; this.angle = angle; this.color = color; this.owner = owner;
    this.hp = def.hp;
  }

  get speed() { return Math.hypot(this.vx, this.vy); }
  /** Signed speed along the heading. */
  get forwardSpeed() { return this.vx * Math.cos(this.angle) + this.vy * Math.sin(this.angle); }
  get seatsFree() { return this.def.seats - (this.driver ? 1 : 0) - this.riders.length; }
  get healthPct() { return this.hp / this.def.hp; }

  /** Centres of the three collision circles along the body. */
  circles(): [number, number, number][] {
    const r = this.def.width / 2;
    const off = this.def.length / 2 - r;
    const c = Math.cos(this.angle), s = Math.sin(this.angle);
    return [[this.x + c * off, this.y + s * off, r], [this.x, this.y, r], [this.x - c * off, this.y - s * off, r]];
  }
}

export interface StepResult { impact: number; nx: number; ny: number }

/**
 * Integrate one physics substep. Returns the speed lost against the world (for damage and sound).
 * `mods.speedMult` and `mods.handlingMult` come from crew passengers (Wheelman, Gearhead).
 */
export function stepVehicle(city: City, v: Vehicle, dt: number, mods = { speedMult: 1, handlingMult: 1 }): StepResult {
  const d = v.def;
  const inp = v.input;
  const fx = Math.cos(v.angle), fy = Math.sin(v.angle);
  const rx = -fy, ry = fx;
  let vf = v.vx * fx + v.vy * fy;
  let vr = v.vx * rx + v.vy * ry;
  const maxSpeed = d.maxSpeed * mods.speedMult * (v.wrecked ? 0.25 : v.hp < d.hp * 0.3 ? 0.85 : 1);
  v.braking = false;
  if (v.wrecked) { inp.throttle = 0; }
  if (inp.throttle > 0) {
    if (vf < -8) { vf += d.brake * dt * inp.throttle; v.braking = true; }
    else if (vf < maxSpeed) vf = Math.min(maxSpeed, vf + d.accel * dt * inp.throttle * (1 - 0.35 * (vf / maxSpeed)));
  }
  if (inp.brake > 0) {
    if (vf > 8) { vf = Math.max(0, vf - d.brake * dt * inp.brake); v.braking = true; }
    else if (vf > -d.reverse) vf = Math.max(-d.reverse, vf - d.accel * 0.6 * dt * inp.brake);
  }
  if (inp.throttle <= 0 && inp.brake <= 0) {
    const coast = 70 * dt;
    vf = Math.abs(vf) <= coast ? 0 : vf - Math.sign(vf) * coast;
  }
  vf -= vf * 0.12 * dt; // air drag
  if (vf > maxSpeed) vf = Math.max(maxSpeed, vf - d.brake * 0.5 * dt);
  if (inp.handbrake) { vf -= vf * 1.2 * dt; v.braking = true; }
  // lateral grip (handbrake cuts rear grip so the car slides)
  const grip = d.grip * (inp.handbrake ? 0.18 : 1);
  const slip = Math.abs(vr);
  vr -= vr * Math.min(1, grip * dt);
  v.skid = slip > 60 ? Math.min(1, slip / 160) : 0;
  v.vx = fx * vf + rx * vr;
  v.vy = fy * vf + ry * vr;
  // steering: no turning when stopped, inverted when reversing, slightly less at top speed
  const sp = Math.abs(vf);
  const steerFactor = Math.min(1, sp / 110) * (1 - 0.3 * Math.min(1, sp / d.maxSpeed));
  const turn = inp.steer * d.handling * mods.handlingMult * steerFactor * (inp.handbrake ? 1.45 : 1);
  v.av = turn * Math.sign(vf || 1);
  v.angle += v.av * dt;
  // integrate and collide with the world
  v.x += v.vx * dt; v.y += v.vy * dt;
  return collideVehicleWorld(city, v);
}

export function collideVehicleWorld(city: City, v: Vehicle): StepResult {
  let px = 0, py = 0, n = 0, nx = 0, ny = 0;
  for (const [cx, cy, r] of v.circles()) {
    const h = collideCircle(city, cx, cy, r);
    if (h.hit) { px += h.x - cx; py += h.y - cy; nx += h.nx; ny += h.ny; n++; }
  }
  if (!n) return { impact: 0, nx: 0, ny: 0 };
  // apply the largest push so the body leaves the wall
  v.x += px / n * 1.0; v.y += py / n * 1.0;
  const l = Math.hypot(nx, ny) || 1;
  nx /= l; ny /= l;
  const vn = v.vx * nx + v.vy * ny;
  let impact = 0;
  if (vn < 0) {
    impact = -vn;
    const e = 0.25;
    v.vx -= (1 + e) * vn * nx; v.vy -= (1 + e) * vn * ny;
    // scrub some tangential speed and spin the car a little
    v.vx *= 0.92; v.vy *= 0.92;
    const fx = Math.cos(v.angle), fy = Math.sin(v.angle);
    v.angle += (fx * ny - fy * nx) * Math.min(0.25, impact / 900);
  }
  return { impact, nx, ny };
}

/** Resolve overlap and exchange momentum between two cars. Returns impact speed. */
export function collideVehicles(a: Vehicle, b: Vehicle): number {
  const dx0 = a.x - b.x, dy0 = a.y - b.y;
  const reach = (a.def.length + b.def.length) / 2 + 2;
  if (dx0 * dx0 + dy0 * dy0 > reach * reach) return 0;
  let best = 0, bnx = 0, bny = 0, depth = 0;
  for (const [ax, ay, ar] of a.circles()) for (const [bx, by, br] of b.circles()) {
    const dx = ax - bx, dy = ay - by;
    const d2 = dx * dx + dy * dy, rr = ar + br;
    if (d2 >= rr * rr) continue;
    const dd = Math.sqrt(d2) || 0.01;
    const pen = rr - dd;
    if (pen > depth) { depth = pen; bnx = dx / dd; bny = dy / dd; }
  }
  if (depth <= 0) return 0;
  const ma = a.def.mass * (a.driver || !a.sleep ? 1 : 1.6), mb = b.def.mass * (b.driver || !b.sleep ? 1 : 1.6);
  const ta = mb / (ma + mb), tb = ma / (ma + mb);
  a.x += bnx * depth * ta; a.y += bny * depth * ta;
  b.x -= bnx * depth * tb; b.y -= bny * depth * tb;
  const rvx = a.vx - b.vx, rvy = a.vy - b.vy;
  const vn = rvx * bnx + rvy * bny;
  if (vn < 0) {
    const e = 0.2;
    const j = -(1 + e) * vn / (1 / ma + 1 / mb);
    a.vx += (j / ma) * bnx; a.vy += (j / ma) * bny;
    b.vx -= (j / mb) * bnx; b.vy -= (j / mb) * bny;
    best = -vn;
  }
  a.sleep = false; b.sleep = false;
  return best;
}
