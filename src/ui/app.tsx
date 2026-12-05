// App shell (GDD B.17): screens and modals, the hooks the simulation calls into the UI, global keys (Esc/P, M,
// Tab), audio each frame (listener, engine, siren, music) and settings.
import { render } from 'preact';
import { DATA, validateData } from '../data';
import { Game } from '../game/game';
import type { Character } from '../entities/character';
import { newCareer, type Career, type Settings } from '../game/career';
import { latestSlot, loadSettings, saveCareer, saveSettings } from '../game/save';
import { newNightLog, newWanted } from '../game/session';
import { installSystems } from '../systems';
import { startNight } from '../systems/spawn';
import { focusOf, spawnSpecific } from '../systems/encounters';
import { clearWanted, policeSeePlayer } from '../systems/heat';
import { SOLID, TILE } from '../world/tiles';
import { AudioEngine } from '../audio/audio';
import { Fx } from '../render/fx';
import { Hud, Toasts } from './hud';
import { MinigameModal } from './minigame';
import { CrewModal, DayScreen, RecruitModal, SafehouseModal, ShopModal } from './manage';
import { ReportScreen } from './report';
import { CityMapModal, ControlsPanel, CrownedModal, NewGameScreen, PauseMenu, SavesScreen, SettingsPanel, SetbackModal, TitleScreen } from './menus';
import { audio, bump, clearModals, closeModal, game, openModal, queueModal, setGame, ui, useTicker, useUi, type Modal, type Screen } from './state';

// ------------------------------------------------------------------ flow

function applySettings(s: Settings) {
  const g = game();
  g.settings = { ...s };
  g.cam.shakeEnabled = s.shake;
  audio().setVolumes({ master: s.master, music: s.music, sfx: s.sfx });
  saveSettings(s);
  bump();
}

/** Clear the street and let the camera drift over the city (title, report and day screens). */
function toAttract(seed: string) {
  const g = game();
  g.mode = 'attract';
  g.paused = true;
  g.input.enabled = false;
  g.input.clearAll();
  g.loadCity(seed);
  g.chars = []; g.vehicles = []; g.shots = []; g.taserArcs = []; g.party = []; g.encounters = [];
  g.run = null; g.card = null; g.toasts = []; g.banners = [];
  g.fx = new Fx();
  g.wanted = newWanted();
  g.player = undefined as unknown as Character;
}

function show(screen: Screen) {
  clearModals();
  ui.set({ screen });
}

/** Start (or resume) a night with this career. */
function beginNight(c: Career, firstNight: boolean) {
  const g = game();
  clearModals();
  g.career = c;
  startNight(g);
  g.input.enabled = true;
  g.input.clearAll();
  ui.set({ screen: 'play', report: null });
  if (firstNight) openModal({ kind: 'controls', firstNight: true });
}

/** Load a career: resume a mid-night safehouse save on the street, otherwise open the day phase. */
function loadGame(c: Career) {
  const g = game();
  if (c.resume) { beginNight(c, false); return; }
  g.career = c;
  g.log = newNightLog();
  toAttract(c.seed);
  show('day');
}

function quitToTitle() {
  const g = game();
  toAttract(g.career?.seed ?? DATA.districts.map.defaultSeed);
  show('title');
}

function save(c: Career, label = 'Saved') {
  const ok = saveCareer(c);
  game().toast(ok ? `${label} (slot ${c.slot + 1}).` : 'Could not save — browser storage is full or blocked.', ok ? 'good' : 'bad');
  bump();
}

// ------------------------------------------------------------------ hooks from the simulation

function wireHooks(g: Game, a: AudioEngine) {
  g.soundHook = (name, x, y, vol) => a.play(name, x, y, vol);
  g.openMinigame = (setup) => new Promise((resolve) => queueModal({ kind: 'minigame', setup, resolve }));
  g.openShop = (b) => openModal({ kind: 'shop', building: b });
  g.offerRecruit = (member, fee) => queueModal({ kind: 'recruit', member, fee });
  g.openSafehouse = (b) => {
    if (g.wanted.level > 0) {
      if (policeSeePlayer(g)) { g.toast('Not with a cop watching — lose them first.', 'bad'); return; }
      clearWanted(g, 'Inside and out of sight: they lost you.');
    }
    g.career.flags.lastSafehouse = b.id;
    g.sound('door');
    openModal({ kind: 'safehouse', building: b });
  };
  g.onNightEnd = (report, reason) => {
    clearModals();
    g.input.enabled = false;
    const ok = saveCareer(g.career); // autosave after every report
    if (!ok) g.toast('Autosave failed — browser storage is full or blocked.', 'bad');
    ui.set({ screen: 'report', report, reason });
  };
  g.onSetback = (setback) => queueModal({ kind: 'setback', setback });
  g.onCrowned = () => queueModal({ kind: 'crowned' });
  // global keys while playing (read in the simulation step, so they only fire when no menu is open)
  g.on('think', () => {
    if (ui.get().screen !== 'play' || ui.get().modal) return;
    if (g.input.wasPressed('pause')) openModal({ kind: 'pause' });
    else if (g.input.wasPressed('map')) openModal({ kind: 'map' });
    else if (g.input.wasPressed('overview')) openModal({ kind: 'crew' });
  });
  g.onFrame = () => frameAudio(g, a);
}

let attractT = 0;
function frameAudio(g: Game, a: AudioEngine) {
  const s = ui.get();
  const p = g.player;
  if (s.screen === 'play' && p && g.mode === 'play') {
    a.listener = { x: p.x, y: p.y };
    const v = p.vehicle;
    a.setEngine(v && !g.paused ? Math.min(1, Math.abs(v.speed) / v.def.maxSpeed) : null);
    let siren = 0;
    if (!g.paused) {
      for (const c of g.vehicles) {
        if (!c.siren || c.wrecked || c.despawn) continue;
        const d = Math.hypot(c.x - p.x, c.y - p.y);
        if (d < 900) siren = Math.max(siren, 1 - d / 900);
      }
    }
    a.setSiren(siren);
    a.updateMusic(true, g.wanted.level > 0 ? Math.min(1, 0.3 + g.wanted.level * 0.14) : 0);
    return;
  }
  a.setEngine(null);
  a.setSiren(0);
  a.updateMusic(true, 0);
  // attract camera: a slow drift over the city behind the menus
  if (g.mode === 'attract' && g.city) {
    attractT += 1 / 60;
    const T = g.city.T, W = g.city.W * T, H = g.city.H * T;
    const t = attractT * 0.018;
    g.cam.viewH = g.cam.viewTarget = 980;
    g.cam.zoom = g.cam.h / g.cam.viewH;
    g.cam.snap(W / 2 + Math.cos(t) * W * 0.3, H / 2 + Math.sin(t * 1.37) * H * 0.28);
    g.lighting.darkness = 0.62;
  }
}

// ------------------------------------------------------------------ components

function ToastLayer() {
  useTicker(10);
  const g = game();
  return <Toasts g={g} />;
}

function FpsMeter() {
  useTicker(4);
  const g = game();
  return <div class="fps" aria-hidden="true">{Math.round(g.fps)} fps · {g.frameMs.toFixed(1)} ms</div>;
}

function ModalView({ m }: { m: Modal }) {
  const g = game();
  const back = (to?: Modal | null) => (to ? openModal(to) : closeModal());
  switch (m.kind) {
    case 'pause': {
      const day = ui.get().screen !== 'play';
      return <PauseMenu day={day} onResume={closeModal} onMap={() => openModal({ kind: 'map', back: m })} onCrew={day ? undefined : () => openModal({ kind: 'crew' })}
        onControls={() => openModal({ kind: 'controls', back: m })} onSettings={() => openModal({ kind: 'settings', back: m })}
        onQuit={() => { if (day) saveCareer(g.career); quitToTitle(); }} />;
    }
    case 'map': return <CityMapModal onBack={() => back(m.back)} />;
    case 'crew': return <CrewModal />;
    case 'settings': return <SettingsPanel settings={g.settings} onChange={applySettings} onBack={() => back(m.back)} />;
    case 'controls': return <ControlsPanel firstNight={m.firstNight} onBack={() => back(m.back)} />;
    case 'minigame': return <MinigameModal setup={m.setup} resolve={m.resolve} />;
    case 'shop': return <ShopModal building={m.building} />;
    case 'safehouse': return <SafehouseModal building={m.building} />;
    case 'recruit': return <RecruitModal member={m.member} fee={m.fee} />;
    case 'setback': return <SetbackModal setback={m.setback} onContinue={() => { g.setback = null; closeModal(); }} />;
    case 'crowned': return <CrownedModal onContinue={closeModal} />;
  }
}

function App() {
  const s = useUi();
  const g = game();
  const latest = s.screen === 'title' ? latestSlot() : null;
  const toTitle = () => show('title');
  return (
    <div class={`app screen-${s.screen}`}>
      {s.screen === 'play' && <Hud />}
      {s.screen === 'title' && (
        <TitleScreen latest={latest} onContinue={() => latest && loadGame(latest)} onNew={() => show('newgame')} onLoad={() => show('load')}
          onSettings={() => openModal({ kind: 'settings' })} onControls={() => openModal({ kind: 'controls' })} />
      )}
      {s.screen === 'newgame' && (
        <NewGameScreen onBack={toTitle} onStart={(o) => {
          const c = newCareer(o);
          saveCareer(c);
          beginNight(c, true);
        }} />
      )}
      {s.screen === 'load' && <SavesScreen onBack={toTitle} onLoad={loadGame} />}
      {s.screen === 'report' && s.report && (
        <ReportScreen report={s.report} reason={s.reason} onContinue={() => { saveCareer(g.career); show('day'); }} />
      )}
      {s.screen === 'day' && (
        <DayScreen onStart={() => { saveCareer(g.career); beginNight(g.career, false); }} onSave={() => save(g.career)}
          onMenu={() => openModal({ kind: 'pause' })} />
      )}
      {s.modal && <ModalView m={s.modal} />}
      {s.screen !== 'title' && s.screen !== 'newgame' && s.screen !== 'load' && <ToastLayer />}
      {g.settings.fps && <FpsMeter />}
    </div>
  );
}

// ------------------------------------------------------------------ boot

export function startApp(canvas: HTMLCanvasElement, root: HTMLElement) {
  // the tables are also checked in the tests; a broken cross-reference shows up in the console (and fails the smoke test)
  const dataProblems = validateData();
  if (dataProblems.length) console.error(`Gutter Crown data problems:\n${dataProblems.join('\n')}`);
  const g = new Game(canvas);
  installSystems(g);
  const a = new AudioEngine();
  setGame(g, a);
  applySettings(loadSettings());
  wireHooks(g, a);
  // the report and day screens show the city without the street: switch once the night's last frame is done
  const prevFrame = g.onFrame;
  g.onFrame = () => {
    prevFrame?.();
    const sc = ui.get().screen;
    if (g.mode === 'play' && (sc === 'report' || sc === 'day' || sc === 'title')) toAttract(g.career.seed);
  };
  const latest = latestSlot();
  toAttract(latest?.seed ?? DATA.districts.map.defaultSeed);
  g.start();
  render(<App />, root);
  // browsers only allow audio after a user gesture
  const unlock = () => { a.unlock(); a.setVolumes({ master: g.settings.master, music: g.settings.music, sfx: g.settings.sfx }); };
  window.addEventListener('keydown', unlock, { capture: true });
  window.addEventListener('pointerdown', unlock, { capture: true });
  if (new URLSearchParams(location.search).has('debug')) {
    (window as unknown as { __gc: unknown }).__gc = {
      g, ui, DATA, TILE, loadGame, beginNight, newCareer, saveCareer, show, spawnSpecific: (what: string) => spawnSpecific(g, what), focusOf,
      walkable: (x: number, y: number) => {
        const c = g.city, tx = Math.floor(x / c.T), ty = Math.floor(y / c.T);
        return tx >= 0 && ty >= 0 && tx < c.W && ty < c.H && !SOLID[c.tiles[ty * c.W + tx]];
      },
      press: (code: string, ms = 60) => { g.input.inject(code, true); setTimeout(() => g.input.inject(code, false), ms); },
      hold: (code: string, down: boolean) => g.input.inject(code, down),
    };
  }
  return g;
}
