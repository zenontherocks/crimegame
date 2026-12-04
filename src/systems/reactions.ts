// Reactions to simulation events (GDD B.6, B.8, B.9, B.13): what hitting, downing, running over and shooting people
// means — crimes, faction losses, encounters turning into fights, wrecks, and the player's own knockout
// (Pinched with police near, Lights Out otherwise).
import { DATA } from '../data';
import type { Game } from '../game/game';
import type { Character } from '../entities/character';
import type { Vehicle } from '../entities/vehicle';
import { crime } from './heat';
import { damage } from './combat';
import { memberDowned } from './economy';
import { endNightBy } from './night';
import { combatTargets, makeHostile, maybeSnitch, type ActiveEncounter } from './encounters';
import { approachBlocked, startApproach, type Target } from './runner';
import { provoke } from '../ai/gangs';
import { panic } from '../ai/peds';

const ours = (c: Character | null | undefined): c is Character => !!c && (c.kind === 'player' || c.kind === 'crew');
let carHit = false;
let crewGunT = -10;

export function installReactions(g: Game) {
  g.listen('hit', ({ target, by }) => { if (ours(by)) hitByUs(g, target, by); });
  g.listen('downed', ({ target, by }) => onDowned(g, target, by));
  g.listen('gunshot', ({ by, x, y }) => {
    if (by.kind === 'player') return; // the player's own shots are handled in player.ts
    panic(g, x, y, 380, 5);
    if (by.kind === 'crew' && g.realTime - crewGunT > 2) {
      crewGunT = g.realTime;
      crime(g, 'gunfire', x, y, { noise: DATA.heat.witness.gunshotAlertRadius });
    }
  });
  // a witnessed ★2+ crime can send a snitch to the precinct (encounter 20)
  g.listen('crime', ({ seen, stars }) => { if (seen && stars >= 2) maybeSnitch(g, stars); });
  g.hitByCar = (c, v, dmg) => hitByCar(g, c, v, dmg);
  g.onVehicleDamaged = (v, dmg, by) => vehicleDamaged(g, v, dmg, by);
  g.onVehicleWrecked = (v) => vehicleWrecked(g, v);
}

// ------------------------------------------------------------------ hits

function encOf(c: Character): ActiveEncounter | null { return (c.enc as ActiveEncounter | null) ?? null; }

/** The player or crew hurt someone. */
function hitByUs(g: Game, t: Character, by: Character) {
  if (t.kind === 'player' || t.kind === 'crew') return;
  const crimeType = carHit ? 'vehicular_assault' : 'assault';
  if (t.kind === 'police') {
    crime(g, 'assault_police', t.x, t.y, { known: true });
    t.alert = 2; t.sawPlayer = g.realTime;
    return;
  }
  const e = encOf(t);
  if (e) {
    if (t.hostile) return;
    // swinging at an idle encounter starts its fight approach when it has one
    if (e.status === 'idle' && !g.run && startFightApproach(g, e)) return;
    const gangish = t.kind === 'gang' || !!t.faction;
    if (gangish || e.status === 'running') makeHostile(g, combatTargets(e, 'all'));
    else { t.fleeT = Math.max(t.fleeT, 3); t.fleeX = by.x; t.fleeY = by.y; t.alert = 2; }
    if (!gangish) crime(g, crimeType, t.x, t.y, { victim: t, report: true });
    return;
  }
  if (t.kind === 'gang') {
    if (t.hostile) return;
    // gangs don't call the police, but anyone watching might
    crime(g, crimeType, t.x, t.y, { victim: t });
    provoke(t, by);
    for (const o of g.near(t.x, t.y, 220)) if (o.kind === 'gang' && o.faction === t.faction && !o.isDown) provoke(o, by);
    return;
  }
  // pedestrians, shopkeepers and other civilians
  if (t.hostile) return;
  t.alert = 2;
  if (!crime(g, crimeType, t.x, t.y, { victim: t, report: true })) { t.fleeT = Math.max(t.fleeT, 3); t.fleeX = by.x; t.fleeY = by.y; }
}

function startFightApproach(g: Game, e: ActiveEncounter): boolean {
  const a = e.def.approaches.find((x) => x.type === 'combat' || (x.type === 'stages' && x.stages?.[0]?.type === 'combat'));
  if (!a) return false;
  const f = e.actors.find((c) => c.focus) ?? e.actors[0];
  const t: Target = { kind: 'encounter', enc: e, person: null, vehicle: null, x: f?.x ?? e.x, y: f?.y ?? e.y, district: e.district, building: e.building };
  if (approachBlocked(g, t, a)) return false;
  g.toast(`${e.def.name}: ${a.label}!`, 'heat');
  startApproach(g, t, a);
  return true;
}

// ------------------------------------------------------------------ knockdowns

function onDowned(g: Game, t: Character, by: Character | null) {
  if (t === g.player) {
    const r = DATA.heat.arrest.koPoliceRadius;
    const copNear = g.chars.some((c) => c.kind === 'police' && !c.isDown && !c.despawn && Math.hypot(c.x - t.x, c.y - t.y) < r);
    endNightBy(g, copNear ? 'pinched' : 'lightsOut');
    return;
  }
  if (t.kind === 'crew') {
    const m = g.career.crew.find((x) => x.id === t.crewId);
    g.toast(`${m ? `${m.name} “${m.nick}”` : 'A crew member'} is down — they’ll be injured.`, 'bad');
    return;
  }
  if (!ours(by)) return;
  if (t.kind === 'gang' && t.faction) memberDowned(g, t.faction);
  else if (t.kind === 'police') crime(g, 'down_police', t.x, t.y, { known: true });
}

// ------------------------------------------------------------------ cars

function hitByCar(g: Game, c: Character, v: Vehicle, dmg: number) {
  const driver = v.driver;
  g.sound('thud', c.x, c.y, 0.8);
  g.fx.dust(c.x, c.y);
  if (c === g.player && driver?.kind === 'police') g.cam.shake(6);
  carHit = true;
  try { damage(g, c, dmg, driver, { stun: 0.6 }); } finally { carHit = false; }
  if (!c.isDown && c.kind === 'ped') { c.fleeT = Math.max(c.fleeT, 3); c.fleeX = v.x; c.fleeY = v.y; }
}

function vehicleDamaged(g: Game, v: Vehicle, dmg: number, by: Vehicle | null) {
  const p = g.player;
  if (!by || by.driver !== p || dmg < 3) return;
  // the player rammed someone (and was the faster car)
  if (by.speed < v.speed) return;
  if (v.owner === 'police' && v.driver?.kind === 'police') { crime(g, 'assault_police', v.x, v.y, { known: true }); return; }
  if (v.driver && v.driver.kind === 'ped' && v.brain === 'traffic') {
    v.honk = 0.6;
    if (dmg > 8) { v.brain = 'flee'; v.t = 0; }
  }
}

function vehicleWrecked(g: Game, v: Vehicle) {
  const p = g.player;
  const people = [...(v.driver ? [v.driver] : []), ...v.riders];
  for (const c of people) {
    g.exitVehicle(c);
    damage(g, c, 12, null, { stun: 1 });
  }
  if (people.includes(p)) g.toast('The car is wrecked — get clear!', 'bad');
  if (v.garage && g.career.garage) {
    g.career.garage = null;
    g.toast(`Your ${v.def.name} is wrecked. The garage is empty.`, 'bad');
  }
  v.brain = ''; v.siren = false;
}
