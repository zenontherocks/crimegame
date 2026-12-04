// Installs every simulation system on a Game: per-frame steps in order, event reactions, hooks and the world renderer.
import type { Game } from '../game/game';
import { updatePlayer, updateCamera, exitVehicle } from '../game/player';
import { updatePeds } from '../ai/peds';
import { updateTraffic } from '../ai/traffic';
import { updatePolice } from '../ai/police';
import { updateGangs } from '../ai/gangs';
import { updateCrew } from '../ai/crew';
import { updateCombat } from './combat';
import { updateHeat } from './heat';
import { updateNight } from './night';
import { updateActors, updateDirector } from './encounters';
import { applyOutcome, startApproach, updateRun } from './runner';
import { updateInteract } from './interact';
import { updateAbilities } from './abilities';
import { installReactions } from './reactions';
import { addRep } from './economy';
import { addDistrictHeat } from './heat';
import { placeAtDoor, updateFlows, updateParked } from './spawn';
import { renderWorld } from '../render/world';
import type { Target } from './runner';

export function installSystems(g: Game) {
  installReactions(g);
  g.applyOutcome = (o, t, category, crit, name) => applyOutcome(g, o, t, category, crit, name);
  g.exitVehicle = (c) => exitVehicle(g, c);
  g.placePlayerAtDoor = (b) => placeAtDoor(g, b);
  g.listen('exitVehicle', ({ c, v }) => { if (c === g.player) g.lastCar = v; });
  g.listen('enterVehicle', ({ c, v }) => { if (c === g.player && g.lastCar !== v) g.lastCar = null; });
  // forced encounters (ambushes) start their fight at once; getting clear is the other way out (runner.ts)
  g.onForcedEncounter = (e) => {
    g.banner(e.def.name.toUpperCase(), e.def.description);
    if (g.run) { e.status = 'idle'; return; }
    const a = e.def.approaches.find((x) => x.type === 'combat');
    if (!a) return;
    const f = e.actors[0];
    const t: Target = { kind: 'encounter', enc: e, person: null, vehicle: null, x: f?.x ?? e.x, y: f?.y ?? e.y, district: e.district, building: e.building };
    e.status = 'idle';
    startApproach(g, t, a);
  };

  // Chop Shop Order: the payout multiplier is applied by chopQuote; filling it also pays the order's rep and heat
  g.onChopOrderFilled = () => {
    const o = g.chopOrder;
    if (!o) return;
    g.chopOrder = null;
    addRep(g, o.rep);
    addDistrictHeat(g, g.city.districts[o.district].id, o.heat);
    g.toast(`Chop order filled: ${o.mult}× payout.`, 'good');
  };

  g.on('think', (dt) => {
    if (!g.player) return;
    updateNight(g, dt);
    updateFlows(g, dt);
    updatePlayer(g, dt);
    updateAbilities(g, dt);
    updateParked(g, dt);
    updatePeds(g, dt);
    updateTraffic(g, dt);
    updatePolice(g, dt);
    updateGangs(g, dt);
    updateCrew(g, dt);
    updateActors(g, dt);
  });
  g.on('post', (dt) => {
    if (!g.player) return;
    updateCombat(g, dt);
    updateHeat(g, dt);
    updateDirector(g, dt);
    updateRun(g, dt);
    updateInteract(g, dt);
    updateCamera(g, dt);
    // timers the AI modules don't own (peds, police, gangs and crew count down their own speech and alerts)
    for (const c of g.chars) {
      if (c.kind === 'actor') { if (c.speechT > 0) c.speechT -= dt; if (c.alert > 0) c.alert -= dt; }
      if (c.pinged > 0) c.pinged -= dt;
    }
  });
  g.draw((ctx) => renderWorld(g, ctx));
}
