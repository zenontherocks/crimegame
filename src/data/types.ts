// Typed views of the machine-readable tables in src/data/*.json.

export type AttrId = 'brawn' | 'nerve' | 'charm' | 'stealth' | 'tech';
export const ATTRS: AttrId[] = ['brawn', 'nerve', 'charm', 'stealth', 'tech'];
export type Attrs = Record<AttrId, number>;

export type RoleId = 'muscle' | 'wheelman' | 'hacker' | 'lookout' | 'face' | 'fingers';
export type MinigameId = 'lockpick' | 'safecrack' | 'pickpocket' | 'hack' | 'hotwire' | 'intimidate';
export type CrimeId = string;

// ---------- items ----------
export interface WeaponDef {
  id: string; name: string; type: 'melee' | 'ranged';
  damage: number; cooldown: number; range: number;
  arc?: number; knockback?: number; breakInBonus?: number;
  pellets?: number; magazine?: number; reload?: number; spread?: number; projectileSpeed?: number;
  ammo?: string; startAmmo?: number;
  price: number; tier: number; default?: boolean;
}
export interface ItemDef {
  id: string; name: string; category: 'ammo' | 'armor' | 'tool' | 'consumable' | 'outfit' | 'intel';
  effect: string; price: number; tier: number;
  weapon?: string; amount?: number; armor?: number; uses?: number; tech?: number; heal?: number;
  consumable?: boolean; wantedReduce?: number; witnessCallMult?: number; sprintMult?: number;
  staminaRegenMult?: number; charm?: number; damageTakenMult?: number; colors?: string[]; source?: string;
}
export interface ShopDef {
  id: string; name: string; label: string; stock: string[];
  services: { id: string; name: string; price: number }[];
}
export interface ItemsData { weapons: WeaponDef[]; items: ItemDef[]; shops: ShopDef[] }

// ---------- crew ----------
export interface RoleDef {
  id: RoleId; name: string; color: string; icon: string;
  attrs: Partial<Attrs>; passive: string;
  mods: {
    partyMeleeMult?: number; selfHpBonus?: number; carSpeedMult?: number; carDamageMult?: number;
    atmWithoutRig?: boolean; showAlarms?: boolean; noticeMult?: number; showCones?: boolean; detectStings?: boolean;
    costMult?: number; payoutMult?: number; payoutCategories?: string[];
  };
  ability: { id: string; name: string; cooldown: number; desc: string; radius?: number; duration?: number; vehicle?: string; clearWantedMax?: number };
  helps: { minigames: MinigameId[]; checks: AttrId[] };
  wage: number; signing: number;
}
export interface TraitDef {
  id: string; name: string; effect: string;
  mods: {
    meleeMult?: number; partyHeatMult?: number; wageMult?: number; loyaltyPerNight?: number; neverLeaves?: boolean;
    loyaltyLossMult?: number; speedMult?: number; checkBonus?: Partial<Attrs>; handlingMult?: number; hotwireMinus?: number;
    lateCheckBonus?: number; leakChance?: number; leakHeat?: number; hpBonus?: number; injuryMinus?: number; escapeMult?: number;
  };
}
export interface CrewData {
  roles: RoleDef[]; traits: TraitDef[];
  levels: { level: number; xp: number; bonus: number }[];
  perLevel: { hp: number; wagePct: number };
  baseHp: number; attributeBase: number;
  loyalty: { start: number; paid: number; bigScore: number; bigScoreThreshold: number; unpaid: number; jailed: number; injured: number; leaveBelow: number; rest: number };
  status: { injuredNights: number; jailNights: number; bailPerNight: number };
  assignments: { id: 'rest' | 'hustle' | 'guard' | 'train'; name: string; desc: string; income?: [number, number]; heatChance?: number; heat?: number; covers?: number; xp?: number }[];
  names: { first: string[]; last: string[]; nick: string[] };
  appearance: { hats: string[]; jackets: string[]; skins: string[] };
  gangColors: string[];
}

// ---------- districts ----------
export type DistrictStyle = 'estates' | 'financial' | 'nightlife' | 'projects' | 'market' | 'docks';
export interface DistrictDef {
  id: string; name: string; cell: [number, number]; position: string; style: DistrictStyle; styleLabel: string;
  wealth: number; police: number; heatDecay: number; startHeat: number; faction: string | null; home?: boolean;
  blockSize: [number, number]; pedDensity: number; trafficDensity: number;
  safehouse: { unlock: 'start' | 'capture' | 'purchase'; cost?: number; tier?: number };
  services: Record<string, number>; mix: Record<string, number>;
  palette: { ground: string; roofs: string[]; accent: string; tint: string };
  blurb: string;
}
export interface DistrictsData {
  map: { width: number; height: number; tile: number; border: number; defaultSeed: string };
  districts: DistrictDef[];
}

// ---------- factions ----------
export interface FactionDef {
  id: string; name: string; short: string; district: string; color: string;
  startControl: number; tribute: number;
  boss: { name: string; hp: number; weapon: string; guards: number };
  perk: { id: string; desc: string; chopMult?: number; racketMult?: number; costMult?: number; heatDecayBonus?: number };
  memberWeapons: string[][];
  blurb: string;
}
export interface FactionsData {
  factions: FactionDef[];
  rules: {
    memberDowned: number; memberDownedNightCap: number; regenPerNight: number; showdownAt: number; kingpinPoliceMult: number;
    aggression: { memberDowned: number; decayPerNight: number; ambushAt: number; hostileAt: number; racketHitAt: number; racketHitChance: number };
  };
}

// ---------- heat ----------
export interface WantedLevelDef {
  level: number; name: string; footUnits: number; cruisers: number; tactical: number; roadblocks: number;
  helicopter: boolean; weapon: string; escapeSeconds: number; spawnInterval: number;
}
export interface DistrictTierDef {
  id: string; name: string; min: number; patrolMult: number; callSpeedMult: number; stings: number; checkpoints: number;
  bonusStars: number; checkPenalty: number; effects: string;
}
export interface HeatData {
  wanted: WantedLevelDef[];
  policeWeapons: Record<string, { damage: number; range: number; cooldown: number; stun: number }>;
  districtTiers: DistrictTierDef[];
  decay: { quietBonus: number; lawyerMult: number };
  unwitnessedHeatMult: number;
  witness: { sightRange: number; litMult: number; darkMult: number; stealthPerPoint: number; fleeSeconds: number; callSeconds: [number, number]; silenceDC: number; gunshotAlertRadius: number };
  escape: { hidingMult: number; overtimeMult: number; searchRadius: number };
  arrest: { cuffSeconds: number; cuffRange: number; carStopSeconds: number; carStopSpeed: number; koPoliceRadius: number };
  pinched: { bankedFeePct: number; minFee: number; jailNights: number; heatRelief: number; hours: number; releaseHealthPct: number };
  lightsOut: { carriedLossPct: number; wakeHealthPct: number; hours: number; crewInjuredNights: number };
  /** Most police officers and police vehicles alive at once (GDD A.4 entity budget). */
  budget: { officers: number; vehicles: number };
  crimes: Record<string, { wanted: number; heat: number; label: string }>;
}

// ---------- vehicles ----------
export interface VehicleDef {
  id: string; name: string; class: string; maxSpeed: number; accel: number; brake: number; reverse: number;
  handling: number; grip: number; mass: number; hp: number; seats: number; value: number;
  length: number; width: number; hotwireLevel: number; shape: string; colors: string[];
  choppable?: boolean; spawn: Record<string, number>;
}
export interface VehiclesData { vehicles: VehicleDef[] }

// ---------- progression ----------
export interface TierDef { tier: number; id: string; name: string; rep: number; partySize: number; policeMult: number; rivalMult: number; unlocks: string }
export interface UpgradeDef { id: string; name: string; effect: string; cost: number; capacity?: number; requires?: string }
export interface ProgressionData {
  tiers: TierDef[];
  attributes: { id: AttrId; name: string; effect: string }[];
  startingAttributes: Attrs; attributeMax: number; attributePointsPerTier: number;
  /** Brawn and Charm effects; Stealth and Tech act through heat.json (sight) and minigames.json (modifiers). */
  attributeEffects: { brawnMelee: number; brawnHp: number; charmPrice: number };
  player: { baseHp: number; walk: number; sprint: number; stamina: number; staminaDrain: number; staminaRegen: number; radius: number };
  upgrades: UpgradeDef[];
  crewCapacityBase: number;
  night: { startHour: number; endHour: number; lengthSeconds: number; dawnWarningMinutes: number; darkness: [number, number][] };
  economy: { startingCash: number; startingItems: Record<string, number>; respray: number; askAround: number; clinicHeal: number; carConditionMin: number; hotCarChopMult: number };
  check: { base: number; perPoint: number; min: number; max: number };
  critPayoutMult: number;
  safehouseRestHours: number;
}

// ---------- minigames ----------
export interface MinigameDef {
  id: MinigameId; name: string; controls: string; goal: string;
  role: RoleId; attribute: AttrId; item: string | null; itemText: string;
  levels: Record<string, number>[];
  mods: Record<string, number | number[]>;
}
export interface MinigamesData { minigames: MinigameDef[] }

// ---------- encounters ----------
export type ResolutionType = 'minigame' | 'check' | 'combat' | 'instant' | 'channel' | 'chase' | 'delivery' | 'race' | 'escape' | 'evade' | 'stages' | 'breach';

export type Requirement =
  | { type: 'item'; id: string }
  | { type: 'noItem'; id: string }
  | { type: 'itemOrRole'; item: string; role: RoleId }
  | { type: 'inVehicle' }
  | { type: 'onFoot' }
  | { type: 'tier'; min: number }
  | { type: 'factionAlive' }
  | { type: 'otherFactionAlive' }
  | { type: 'crewInjured' }
  | { type: 'crewJailed' }
  | { type: 'flag'; flag: string }
  | { type: 'noRacket' }
  | { type: 'ownerControlBelow'; value: number }
  | { type: 'ownerControlAtMost'; value: number };

export interface ActorSpec {
  key: string;
  archetype: 'civilian' | 'wealthy' | 'drunk' | 'tourist' | 'contact' | 'thug' | 'gang' | 'lieutenant' | 'boss' | 'guard' | 'police' | 'crooked_cop' | 'undercover' | 'recruit';
  behavior: 'idle' | 'wander' | 'stagger' | 'patrol' | 'guard' | 'brawl' | 'ambush' | 'debtor' | 'snitch' | 'racer' | 'checkpoint' | 'wave';
  count?: number | [number, number];
  focus?: boolean; faction?: 'owner' | 'other'; weapon?: string; offset?: number; role?: RoleId;
}
export interface VehicleSpec { key: string; model: string; state: 'parked' | 'locked' | 'running' | 'prop' | 'block' | 'ambush' | 'racer'; focus?: boolean; offset?: number }
export interface PropSpec { key: string; kind: 'atm' | 'door' | 'copper' | 'tag' | 'table' | 'duffel'; focus?: boolean }

export interface Outcome {
  text: string;
  cash?: [number, number]; rep?: number; heat?: number; crime?: CrimeId; wanted?: number;
  report?: boolean; noise?: number; hostile?: boolean;
  escalate?: { target: 'all' | 'focus' | 'boss' | 'other'; spawnFrom?: string; success: Outcome };
  turf?: number; turfOther?: number; aggression?: number; aggressionOther?: number;
  recruit?: RoleId; feeMult?: number;
  vehicle?: string; cargo?: [number, number];
  item?: string; consume?: string; racket?: [number, number];
  heal?: 'player' | 'crew'; revealPolice?: boolean; capture?: boolean;
  spawnEncounter?: string; waveThrough?: boolean; cancel?: boolean; bolt?: boolean; sting?: boolean;
  lose?: number; refund?: number; despawn?: boolean; chopMult?: number;
  cancelReport?: boolean; hide?: boolean;
}
export interface Stage {
  label: string; type: ResolutionType;
  minigame?: MinigameId; level?: number; target?: 'all' | 'focus' | 'boss' | 'other';
  setWanted?: number; duration?: number; destination?: string; breachable?: boolean; spawn?: ActorSpec[];
}
export interface Approach {
  id: string; label: string; type: ResolutionType;
  minigame?: MinigameId; level?: number;
  check?: { attr: AttrId; dc: number; weaponBonus?: string };
  cost?: number; costPerHeatTier?: number;
  requires?: Requirement[];
  duration?: number; noise?: number; target?: 'all' | 'focus' | 'boss' | 'other' | 'debtor'; duel?: boolean;
  destination?: string; vehicleModel?: string; distance?: number | [number, number]; setWanted?: number;
  stages?: Stage[]; spawn?: ActorSpec[]; consumeOnStart?: string;
  hiddenWhenDetected?: boolean; detectedOnly?: boolean;
  displayAs?: { type: ResolutionType; minigame?: MinigameId; level?: number };
  success: Outcome; fail?: Outcome;
}
export interface EncounterDef {
  id: string; name: string; category: string; kind: 'dynamic' | 'fixed' | 'triggered'; trigger?: 'aggression' | 'bigCrime' | 'tip';
  tier: number; where: string;
  districts?: Record<string, number>; anyDistrict?: boolean; rivalTurf?: boolean; dynamicWeight?: number;
  hours?: [number, number]; heat?: [number, number]; requires?: Requirement[];
  weight?: number; cooldown?: number; expiry?: number; danger: number; icon: string;
  location?: 'sidewalk' | 'alley' | 'lot' | 'road' | 'door' | 'construction' | 'wall';
  doors?: string[]; mainBankOnly?: boolean;
  special?: string; forced?: boolean; recruitRole?: RoleId;
  disguise?: { name: string; description: string; danger: number };
  detect?: { attr: AttrId; dc: number; role: RoleId };
  description: string;
  actors?: ActorSpec[]; vehicles?: VehicleSpec[]; props?: PropSpec[];
  payoutText?: string; crewEdge: RoleId[];
  /** What happens if the player lets it run its course (the snitch reaches the precinct, a checkpoint flags you). */
  failure?: Outcome;
  /** When `failure` applies, in words (the GDD encounter table shows it). */
  failureWhen?: string;
  approaches: Approach[];
}
export interface SystemicAction extends Approach {
  on: 'civilian' | 'downed' | 'parked_car' | 'occupied_car' | 'witness' | 'hiding_spot';
  key?: string; levelByWealth?: boolean; levelFromVehicle?: boolean;
}
export interface EncountersData {
  director: { interval: number; maxActive: number; minDist: number; maxDist: number; adjacentWeight: number; noticeRadius: number; snitchChance: number; ambushCheckEvery: number };
  encounters: EncounterDef[];
  systemic: SystemicAction[];
}
