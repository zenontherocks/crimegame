// Local saves (GDD B.19): three career slots and the settings in localStorage, with a version field, migrations,
// validation, and export / import as JSON. Falls back to memory when storage is unavailable (private browsing).
import { DATA } from '../data';
import type { Career, Settings } from './career';
import { DEFAULT_SETTINGS, newCareer, SAVE_VERSION } from './career';

export const SLOTS = 3;
const PREFIX = 'gutter-crown';
const slotKey = (slot: number) => `${PREFIX}/save/${slot}`;
const SETTINGS_KEY = `${PREFIX}/settings`;

/** Minimal storage interface (localStorage or an in-memory stand-in). */
export interface KV { getItem(k: string): string | null; setItem(k: string, v: string): void; removeItem(k: string): void }

class MemoryKV implements KV {
  private m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
  removeItem(k: string) { this.m.delete(k); }
}

let kv: KV = pickStorage();
/** Whether saves persist across reloads (false when the browser blocks storage). */
export let persistent = kv !== null && !(kv instanceof MemoryKV);

function pickStorage(): KV {
  try {
    const ls = globalThis.localStorage;
    if (ls) { const k = `${PREFIX}/probe`; ls.setItem(k, '1'); ls.removeItem(k); return ls; }
  } catch { /* storage blocked */ }
  return new MemoryKV();
}

/** Swap the storage backend (tests). */
export function useStorage(s: KV) { kv = s; persistent = !(s instanceof MemoryKV); }

// ------------------------------------------------------------------ migrations

type Raw = Record<string, unknown> & { version?: number };

/**
 * Upgrade a parsed save to the current version. v1 (pre-release) lacked the per-building cooldowns, the id counter
 * and the mid-night resume point; missing fields are filled from a fresh career.
 */
export function migrate(raw: Raw): Career {
  const v = typeof raw.version === 'number' ? raw.version : 1;
  if (v > SAVE_VERSION) throw new Error(`Save is from a newer version (${v}).`);
  const seed = typeof raw.seed === 'string' ? raw.seed : 'port-calder-1';
  const base = newCareer({ slot: Number(raw.slot ?? 0), seed, gangName: 'The Nobodies', color: '#f2c94c' }) as unknown as Raw;
  const out = fill(base, raw) as unknown as Career;
  if (v < 2) {
    out.cooldowns = out.cooldowns ?? {};
    out.counter = Math.max(out.counter ?? 0, out.crew.length + 1);
    out.resume = null;
  }
  // keep tables in step with the data (new districts or factions in a later data version)
  for (const d of DATA.districts.districts) out.districts[d.id] ??= { heat: d.startHeat, safehouse: d.safehouse.unlock === 'start' };
  for (const f of DATA.factions.factions) out.factions[f.id] ??= { control: f.startControl, aggression: 0, defeated: false, downedTonight: 0, touched: false };
  delete (out as unknown as Raw).pending; // a pre-release field that is no longer used
  out.version = SAVE_VERSION;
  return out;
}

/** Deep-fill missing keys of `raw` from `base` (arrays and primitives in raw win). */
function fill(base: unknown, raw: unknown): unknown {
  if (raw === undefined || raw === null) return base;
  if (Array.isArray(base) || typeof base !== 'object' || base === null) return raw;
  if (typeof raw !== 'object' || Array.isArray(raw)) return base;
  const out: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  for (const [k, bv] of Object.entries(base as Record<string, unknown>)) out[k] = fill(bv, (raw as Record<string, unknown>)[k]);
  return out;
}

/** Structural checks on a migrated career; returns problems (empty when valid). */
export function validateCareer(c: Career): string[] {
  const errs: string[] = [];
  if (typeof c.seed !== 'string' || !c.seed) errs.push('missing seed');
  if (!Number.isInteger(c.night) || c.night < 1) errs.push('bad night number');
  if (!c.player || typeof c.player.banked !== 'number' || !Number.isFinite(c.player.banked)) errs.push('bad player cash');
  if (!Array.isArray(c.crew)) errs.push('crew is not a list');
  else for (const m of c.crew) if (!DATA.role[m.role]) errs.push(`unknown crew role ${m.role}`);
  if (!Array.isArray(c.party) || c.party.some((id) => !c.crew.some((m) => m.id === id))) errs.push('party lists unknown crew');
  for (const w of c.player?.weapons ?? []) if (!DATA.weapon[w]) errs.push(`unknown weapon ${w}`);
  if (c.player && !DATA.item[c.player.outfit]) errs.push(`unknown outfit ${c.player.outfit}`);
  return errs;
}

// ------------------------------------------------------------------ slots

export interface SlotInfo { slot: number; career: Career | null; error: string | null }

export function saveCareer(c: Career): boolean {
  c.savedAt = Date.now();
  try { kv.setItem(slotKey(c.slot), JSON.stringify(c)); return true; } catch { return false; }
}

export function loadCareer(slot: number): Career | null {
  const text = kv.getItem(slotKey(slot));
  if (!text) return null;
  const c = parseCareer(text);
  c.slot = slot;
  return c;
}

/** Parse, migrate and validate a save text; throws with a readable message when it is unusable. */
export function parseCareer(text: string): Career {
  let raw: Raw;
  try { raw = JSON.parse(text) as Raw; } catch { throw new Error('Not a valid save file (JSON could not be read).'); }
  if (!raw || typeof raw !== 'object') throw new Error('Not a valid save file.');
  const c = migrate(raw);
  const errs = validateCareer(c);
  if (errs.length) throw new Error(`Save looks damaged: ${errs.slice(0, 3).join(', ')}.`);
  return c;
}

export function listSlots(): SlotInfo[] {
  const out: SlotInfo[] = [];
  for (let s = 0; s < SLOTS; s++) {
    try { out.push({ slot: s, career: loadCareer(s), error: null }); }
    catch (e) { out.push({ slot: s, career: null, error: (e as Error).message }); }
  }
  return out;
}

export function deleteSlot(slot: number) { kv.removeItem(slotKey(slot)); }

/** Most recently saved slot (for "Continue"). */
export function latestSlot(): Career | null {
  let best: Career | null = null;
  for (const s of listSlots()) if (s.career && (!best || s.career.savedAt > best.savedAt)) best = s.career;
  return best;
}

export function exportText(c: Career): string { return JSON.stringify(c, null, 1); }

/** Import a save text into a slot (overwrites it). */
export function importText(text: string, slot: number): Career {
  const c = parseCareer(text);
  c.slot = slot;
  saveCareer(c);
  return c;
}

// ------------------------------------------------------------------ settings

export function loadSettings(): Settings {
  try {
    const t = kv.getItem(SETTINGS_KEY);
    if (!t) return { ...DEFAULT_SETTINGS };
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(t) as Partial<Settings>) };
  } catch { return { ...DEFAULT_SETTINGS }; }
}

export function saveSettings(s: Settings) {
  try { kv.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}
