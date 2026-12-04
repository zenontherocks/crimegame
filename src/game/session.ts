// Per-night (session) state that is not part of the persistent career.

export interface WantedState {
  level: number;
  /** Seconds accumulated unseen towards escaping. */
  escape: number;
  seen: boolean;
  seenT: number;
  lastX: number; lastY: number;
  hidden: boolean;
  cuff: number;
  carStop: number;
  spawnT: number;
  reason: string;
  /** Remaining Blackout seconds and its centre. */
  blackout: number; bx: number; by: number;
  /** Seconds since wanted was last raised. */
  sinceRaise: number;
}

export function newWanted(): WantedState {
  return { level: 0, escape: 0, seen: false, seenT: 0, lastX: 0, lastY: 0, hidden: false, cuff: 0, carStop: 0, spawnT: 0, reason: '', blackout: 0, bx: 0, by: 0, sinceRaise: 0 };
}

export interface IncomeLine { label: string; amount: number; kind: 'score' | 'car' | 'other' }

export interface NightLog {
  carried: number;
  /** Cash banked this night (street earnings brought to a safehouse). */
  bankedTonight: number;
  lines: IncomeLine[];
  spent: { label: string; amount: number }[];
  crimeDistricts: Set<string>;
  heatAdded: Record<string, number>;
  repEarned: number;
  /** Rep earned per party member (crew XP). */
  partyRep: Record<string, number>;
  bigScores: number;
  headlines: string[];
  carsStolen: number;
  pinched: boolean;
  lightsOut: boolean;
  /** Crew members injured or jailed tonight. */
  injured: string[];
  jailed: string[];
  encounters: number;
}

export function newNightLog(carried = 0): NightLog {
  return {
    carried, bankedTonight: 0, lines: [], spent: [], crimeDistricts: new Set(), heatAdded: {}, repEarned: 0, partyRep: {},
    bigScores: 0, headlines: [], carsStolen: 0, pinched: false, lightsOut: false, injured: [], jailed: [], encounters: 0,
  };
}

/** 5★ police helicopter: body position and spotlight centre. */
export interface Heli { active: boolean; x: number; y: number; sx: number; sy: number; t: number; leaving: boolean }
export function newHeli(): Heli { return { active: false, x: 0, y: 0, sx: 0, sy: 0, t: 0, leaving: false }; }
