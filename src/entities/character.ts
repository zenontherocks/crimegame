// People: the player, crew, pedestrians, police, gang members and encounter actors.
import type { Vehicle } from './vehicle';

export type CharKind = 'player' | 'crew' | 'ped' | 'police' | 'gang' | 'actor';

export interface Look {
  skin: string; top: string; bottom: string; hair: string;
  hat: 'none' | 'cap' | 'beanie' | 'fedora' | 'bandana' | 'police' | 'helmet';
  hatColor: string;
  apron?: boolean;
  vest?: boolean;
}

let nextId = 1;

export class Character {
  id = nextId++;
  kind: CharKind;
  archetype: string;
  x = 0; y = 0; vx = 0; vy = 0; facing = 0;
  r = 7;
  hp = 100; maxHp = 100; armor = 0; maxArmor = 0;
  walk = 70; run = 140;
  /** Rival faction id for gang members; 'player' for the player and crew. */
  faction: string | null = null;
  /** Hostile to the player and crew. */
  hostile = false;
  target: Character | null = null;
  /** Seconds left knocked down (0 = standing). */
  down = 0;
  downTotal = 0;
  stun = 0; flash = 0; attackT = 0; recoil = 0;
  weapon = 'fists';
  mag = 0; cd = 0; reloadT = 0;
  vehicle: Vehicle | null = null;
  // AI scratch state (owned by the active brain)
  brain: string = 'idle';
  state = '';
  t = 0; t2 = 0;
  gx = 0; gy = 0;
  path: number[] = [];
  tile = -1; prevTile = -1;
  look: Look;
  ring: string | null = null;
  badge: string | null = null;
  /** Seconds showing the "!" alert. */
  alert = 0;
  /** Witness: seconds left on the phone call (-1 = not calling). */
  call = -1; callTotal = 0;
  fleeT = 0;
  fleeX = 0; fleeY = 0;
  /** Encounter this actor belongs to. */
  enc: unknown = null;
  encKey = '';
  focus = false;
  despawn = false;
  name = '';
  crewId: string | null = null;
  stamina = 100;
  hidden = false;
  /** Lit by the "Scan" ability or similar reveal effects. */
  pinged = 0;
  /** Has this person seen the current wanted suspect (police only). */
  sawPlayer = 0;
  speech = ''; speechT = 0;
  /** Behaviour tag from encounter data (idle, wander, patrol...). */
  behavior = '';
  anim = 0;
  /** Is a shopkeeper standing at a door. */
  keeper = false;
  home: { x: number; y: number } | null = null;
  invulnerable = false;
  /** Patrol partner this officer follows. */
  leader: Character | null = null;
  /** Police: the cruiser this officer arrived in. */
  car: Vehicle | null = null;
  /** Spawned for a pursuit (leaves when wanted clears). */
  dispatched = false;
  /** Already pickpocketed / rummaged. */
  looted = false;

  constructor(kind: CharKind, archetype: string, x: number, y: number, look: Look) {
    this.kind = kind; this.archetype = archetype; this.x = x; this.y = y; this.look = look;
  }

  get isDown() { return this.down > 0; }
  get alive() { return !this.despawn; }
  get speed() { return Math.hypot(this.vx, this.vy); }
  say(text: string, seconds = 2.2) { this.speech = text; this.speechT = seconds; }
}

export const SKINS = ['#f1c9a5', '#e0ac85', '#c68863', '#a86b47', '#8a5434', '#6b3f26', '#4e2d1b'];
const CLOTHES = ['#5b6b7a', '#7a5b4f', '#4f6b55', '#6b4f6b', '#8a7a5b', '#4a4f5a', '#7a4a4a', '#556b7a', '#8a8a80', '#3e4a5e', '#6e6252', '#5a7d6e'];
const RICH = ['#2b2d3a', '#3a2b2b', '#e8e3d6', '#26343a', '#4a3a2a'];
const HAIR = ['#1c1410', '#3b2a1c', '#6a4a2a', '#a88a5a', '#d8c8a0', '#8a8a8a', '#5a2a1a'];

export function randomLook(rnd: () => number, kind: 'civ' | 'rich' | 'drunk' | 'tourist' = 'civ'): Look {
  const pick = <T>(a: T[]) => a[Math.floor(rnd() * a.length)];
  const top = kind === 'rich' ? pick(RICH) : kind === 'tourist' ? pick(['#e8b84a', '#4ab8e8', '#e85a8a', '#8ae84a']) : pick(CLOTHES);
  return {
    skin: pick(SKINS), top, bottom: kind === 'rich' ? '#1e1f26' : pick(['#2e3440', '#3b3b3b', '#4a4035', '#2a3a4a', '#555']),
    hair: pick(HAIR),
    hat: kind === 'tourist' ? 'cap' : rnd() < 0.18 ? pick(['cap', 'beanie', 'fedora'] as const) : 'none',
    hatColor: pick(CLOTHES),
  };
}

export function policeLook(rnd: () => number, tactical = false): Look {
  return {
    skin: SKINS[Math.floor(rnd() * SKINS.length)], top: tactical ? '#1c2430' : '#23324f', bottom: '#1a2133',
    hair: HAIR[Math.floor(rnd() * 3)], hat: tactical ? 'helmet' : 'police', hatColor: tactical ? '#2a3240' : '#7fb2ff', vest: tactical,
  };
}

export function gangLook(rnd: () => number, color: string): Look {
  return {
    skin: SKINS[Math.floor(rnd() * SKINS.length)], top: shadeHex(color, -0.35), bottom: '#22242a',
    hair: HAIR[Math.floor(rnd() * HAIR.length)], hat: 'bandana', hatColor: color,
  };
}

export function shadeHex(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  if (f >= 0) { r += (255 - r) * f; g += (255 - g) * f; b += (255 - b) * f; }
  else { r *= 1 + f; g *= 1 + f; b *= 1 + f; }
  return '#' + ((1 << 24) | ((r | 0) << 16) | ((g | 0) << 8) | (b | 0)).toString(16).slice(1);
}
