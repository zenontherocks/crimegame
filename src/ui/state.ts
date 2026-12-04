// UI state shared by the Preact screens: which screen and modal are up, plus the running Game.
import { useEffect, useState } from 'preact/hooks';
import type { Game, MinigameResult } from '../game/game';
import type { Career, CrewMember } from '../game/career';
import type { Building } from '../world/city';
import type { MinigameSetup } from '../systems/rules';
import type { NightReport } from '../systems/report';
import type { Setback } from '../systems/night';
import type { AudioEngine } from '../audio/audio';
import { Store } from './store';

export type Screen = 'title' | 'newgame' | 'load' | 'play' | 'report' | 'day';
export type Modal =
  | { kind: 'pause' }
  | { kind: 'map'; back?: Modal | null }
  | { kind: 'settings'; back?: Modal | null }
  | { kind: 'controls'; back?: Modal | null; firstNight?: boolean }
  | { kind: 'crew' }
  | { kind: 'minigame'; setup: MinigameSetup; resolve: (r: MinigameResult) => void }
  | { kind: 'shop'; building: Building }
  | { kind: 'safehouse'; building: Building }
  | { kind: 'recruit'; member: CrewMember; fee: number }
  | { kind: 'setback'; setback: Setback }
  | { kind: 'crowned' };

export interface UiState {
  screen: Screen;
  modal: Modal | null;
  report: NightReport | null;
  reason: string;
  /** Bumped to re-render screens that read the career directly. */
  rev: number;
}

export const ui = new Store<UiState>({ screen: 'title', modal: null, report: null, reason: '', rev: 0 });

let gameRef: Game | null = null;
let audioRef: AudioEngine | null = null;
export function setGame(g: Game, a: AudioEngine) { gameRef = g; audioRef = a; }
export function game(): Game { return gameRef!; }
export function audio(): AudioEngine { return audioRef!; }
export function career(): Career { return gameRef!.career; }

/** Subscribe a component to the UI store. */
export function useUi(): UiState {
  const [, set] = useState(0);
  useEffect(() => ui.subscribe(() => set((n) => n + 1)), []);
  return ui.get();
}

/** Re-render at a fixed rate while mounted (HUD reads the simulation directly). */
export function useTicker(hz = 15) {
  const [, set] = useState(0);
  useEffect(() => {
    const id = setInterval(() => set((n) => n + 1), 1000 / hz);
    return () => clearInterval(id);
  }, [hz]);
}

/** Force screens that show career data to refresh after a change. */
export function bump() { ui.set({ rev: ui.get().rev + 1 }); }

/** Open a modal over the night: pauses the simulation and hands the keyboard to the menu. */
export function openModal(m: Modal) {
  const g = game();
  g.modal = m.kind;
  g.paused = true;
  g.input.enabled = false;
  g.input.clearAll();
  ui.set({ modal: m });
}

/** Modals raised by the simulation wait their turn if another one is up (a recruit offer during a setback...). */
const queue: Modal[] = [];
export function queueModal(m: Modal) {
  if (ui.get().modal) queue.push(m);
  else openModal(m);
}

export function closeModal() {
  const g = game();
  const s = ui.get();
  ui.set({ modal: null });
  g.modal = null;
  g.input.clearAll();
  const next = queue.shift();
  if (next) { openModal(next); return; }
  if (s.screen === 'play' && !g.setback && !g.nightFlags.ending) { g.paused = false; g.input.enabled = true; }
}

/** Drop every open and waiting modal (leaving the night; the night's run is discarded with the street). */
export function clearModals() {
  queue.splice(0);
  game().modal = null;
  ui.set({ modal: null });
}

export function sfx(name: string) { audioRef?.play(name); }
