// The approach runner (GDD B.7, B.11): executes every resolution type — minigame, check, combat, instant, channel,
// chase, delivery, race, escape, evade, stages and breach — for encounters and systemic actions, then applies the
// data-defined outcome (cash, rep, heat, crimes, wanted, turf, recruits, vehicles, items, rackets, captures...).
import { DATA } from '../data';
import type { ActorSpec, Approach, AttrId, MinigameId, Outcome, ResolutionType, SystemicAction } from '../data';
import type { Game } from '../game/game';
import type { Character } from '../entities/character';
import { policeLook } from '../entities/character';
import type { Vehicle } from '../entities/vehicle';
import type { Building } from '../world/city';
import { nearestNode } from '../world/city';
import { roadPath } from '../world/nav';
import { addItem, has, makeRecruit, tierIndex } from '../game/career';
import { enterVehicle } from '../game/player';
import { addDistrictHeat, cancelCall, crime, partyHeatMult, setWanted } from './heat';
import {
  approachCost, approachLevel, checkChance, checkSkill, costMult, minigameSetup, payoutRange, requirementsFail,
  type MinigameSetup, type RuleCtx,
} from './rules';
import {
  addCash, addRacket, addRep, captureDistrict, changeAggression, changeControl, lose, presentParty, spend,
} from './economy';
import {
  combatTargets, endEncounter, focusOf, makeHostile, maybeSnitch, spawnFor, spawnSpecific, type ActiveEncounter,
} from './encounters';
import { makeOfficer, policeRoom } from '../ai/police';
import { sidewalkSpot } from '../ai/peds';
import { steerTo, whiskers, unstick } from '../ai/drive';
import { clamp } from '../core/math';

export type TargetKind = 'encounter' | 'civilian' | 'downed' | 'parked_car' | 'occupied_car' | 'witness' | 'hiding_spot';
export interface Target {
  kind: TargetKind;
  enc: ActiveEncounter | null;
  person: Character | null;
  vehicle: Vehicle | null;
  x: number; y: number;
  district: number;
  building: Building | null;
}

type AnyApproach = Approach & Partial<Pick<SystemicAction, 'levelByWealth' | 'levelFromVehicle' | 'key' | 'on'>>;
interface Step {
  label: string; type: ResolutionType;
  minigame?: MinigameId; level?: number; levelByWealth?: boolean; levelFromVehicle?: boolean;
  check?: { attr: AttrId; dc: number; weaponBonus?: string };
  target?: 'all' | 'focus' | 'boss' | 'other' | 'debtor'; duel?: boolean;
  setWanted?: number; duration?: number; destination?: string; breachable?: boolean; spawn?: ActorSpec[];
  distance?: number | [number, number]; noise?: number;
}

export interface Run {
  target: Target;
  approach: AnyApproach;
  name: string;
  category: string;
  steps: Step[];
  step: number;
  t: number;
  timer: number;
  progress: number;
  tick: number;
  targets: Character[];
  dest: { x: number; y: number; label: string } | null;
  played: number;
  crit: boolean;
  waiting: boolean;
  away: number;
  racer: Vehicle | null;
  countdown: number;
  path: number[];
  done: boolean;
  duel: boolean;
  prompt: { title: string; options: { key: string; label: string; act: () => void }[] } | null;
}

/** Rule context for a target. */
export function ruleCtxFor(g: Game, t: Target): RuleCtx {
  const d = g.city.districts[t.district];
  const enc = t.enc;
  return {
    career: g.career, party: presentParty(g), district: d, minutes: g.minutes, inVehicle: !!g.player.vehicle,
    owner: enc ? enc.owner : d.faction && !g.career.factions[d.faction]?.defeated ? d.faction : null,
    other: enc?.other ?? null, building: (enc?.building ?? t.building)?.id ?? null,
    wealth: d.wealth, vehicleHotwireLevel: t.vehicle?.def.hotwireLevel ?? 0,
  };
}

/** Why an approach cannot be started right now (null when it can). */
export function approachBlocked(g: Game, t: Target, a: AnyApproach): string | null {
  const ctx = ruleCtxFor(g, t);
  const req = requirementsFail(ctx, a.requires);
  if (req) return req;
  if (t.enc) { const r = requirementsFail(ctx, t.enc.def.requires); if (r) return r; }
  const cost = approachCost(ctx, a);
  if (cost > 0 && g.log.carried + g.career.player.banked < cost) return `Needs $${cost}`;
  if (g.run && !g.run.done) return 'Finish what you started first';
  return null;
}

// ------------------------------------------------------------------ start

export function startApproach(g: Game, t: Target, a: AnyApproach) {
  const blocked = approachBlocked(g, t, a);
  if (blocked) { g.toast(blocked, 'bad'); return; }
  const ctx = ruleCtxFor(g, t);
  const cost = approachCost(ctx, a);
  const name = t.enc ? t.enc.def.name : a.label;
  if (cost > 0 && !spend(g, cost, `${name}: ${a.label}`)) return;
  if (a.consumeOnStart) addItem(g.career, a.consumeOnStart, -1);
  const enc = t.enc;
  // a chop shop order is a standing order until dawn, not a timed run
  if (a.type === 'delivery' && a.destination === 'chop_shop' && enc) {
    g.chopOrder = { model: enc.data.model ?? 'corva_sedan', mult: a.success.chopMult ?? 2, rep: a.success.rep ?? 0, heat: a.success.heat ?? 0, district: enc.district };
    g.toast(`Order taken: bring a ${DATA.vehicle[g.chopOrder.model].name} to any chop shop before dawn.`, 'good');
    endEncounter(g, enc, true);
    return;
  }
  const steps: Step[] = a.type === 'stages' && a.stages ? a.stages.map((s) => ({ ...s })) : [{ ...a, label: a.label }];
  const run: Run = {
    target: t, approach: a, name, category: enc?.def.category ?? 'systemic', steps, step: 0, t: 0, timer: -1, progress: 0, tick: 0,
    targets: [], dest: null, played: 0, crit: true, waiting: false, away: 0, racer: null, countdown: 0, path: [], done: false, duel: false, prompt: null,
  };
  g.run = run;
  if (enc) enc.status = 'running';
  beginStep(g, run);
}

function current(run: Run): Step { return run.steps[run.step]; }

function beginStep(g: Game, run: Run) {
  const s = current(run);
  run.t = 0; run.timer = -1; run.progress = 0; run.away = 0; run.prompt = null; run.tick = 0;
  const enc = run.target.enc;
  if (s.spawn && enc) spawnFor(g, enc, s.spawn);
  if (run.steps.length > 1) g.toast(`${run.step + 1}/${run.steps.length}: ${s.label}`, 'info');
  switch (s.type) {
    case 'instant': return stepDone(g, run);
    case 'check': return doCheck(g, run, s);
    case 'minigame': {
      if (s.breachable && has(g.career, 'breaching_charge')) {
        run.prompt = {
          title: s.label,
          options: [
            { key: 'E', label: `${DATA.minigame[s.minigame!].name} (L${s.level})`, act: () => { run.prompt = null; openMinigame(g, run, s); } },
            { key: '2', label: 'Use a Breaching Charge (loud)', act: () => { run.prompt = null; breach(g, run); } },
          ],
        };
        return;
      }
      return openMinigame(g, run, s);
    }
    case 'breach': return breach(g, run);
    case 'combat': {
      if (!enc) return stepDone(g, run);
      const targets = combatTargets(enc, s.target);
      if (!targets.length) return stepDone(g, run);
      run.targets = targets;
      const hostile = s.target === 'other' || s.target === 'focus' ? targets : combatTargets(enc, 'all');
      makeHostile(g, hostile);
      if (s.target === 'other') {
        // back the locals: they fight the outsiders, not you
        const locals = enc.actors.filter((c) => c.faction === enc.owner && !c.isDown);
        locals.forEach((c, i) => { c.hostile = false; c.ring = null; c.target = targets[i % targets.length]; });
      }
      if (s.duel) {
        run.duel = true;
        for (const c of targets) { c.weapon = 'fists'; c.say('Let’s see what you got.'); }
      }
      return;
    }
    case 'chase': {
      if (!enc) return fail(g, run);
      run.targets = combatTargets(enc, 'debtor');
      if (!run.targets.length) return fail(g, run);
      for (const c of run.targets) { c.state = 'chased'; c.say('Not today!'); }
      run.timer = s.duration ?? 60;
      return;
    }
    case 'channel': run.timer = -1; return;
    case 'delivery': {
      const far = s.destination === 'dropoff' ? [800, 1400] : [500, 900];
      const spot = sidewalkSpot(g, g.player.x, g.player.y, far[0], far[1], true, -1, 80);
      if (!spot) return fail(g, run, 'No route found.');
      run.dest = { x: (spot.tx + 0.5) * g.city.T, y: (spot.ty + 0.5) * g.city.T, label: s.destination === 'dropoff' ? 'Drop-off' : 'Pickup' };
      run.timer = s.duration && s.duration > 0 ? s.duration : -1;
      return;
    }
    case 'race': return setupRace(g, run, s);
    case 'escape': {
      if (s.setWanted) setWanted(g, Math.max(g.wanted.level, s.setWanted), run.name);
      run.timer = s.duration ?? -1;
      return;
    }
    case 'evade': run.timer = -1; return;
    case 'stages': return stepDone(g, run);
  }
}

function doCheck(g: Game, run: Run, s: Step) {
  const ctx = ruleCtxFor(g, run.target);
  const ck = s.check!;
  const p = checkChance(checkSkill(ctx, ck.attr, ck.weaponBonus), ck.dc);
  const ok = g.stream('check', run.name, Math.floor(g.realTime * 1000)).chance(p);
  g.toast(`${DATA.progression.attributes.find((a) => a.id === ck.attr)!.name} check (${Math.round(p * 100)} %): ${ok ? 'success' : 'failed'}`, ok ? 'good' : 'bad');
  if (ok) stepDone(g, run); else fail(g, run);
}

function openMinigame(g: Game, run: Run, s: Step) {
  const ctx = ruleCtxFor(g, run.target);
  const level = approachLevel(ctx, s as Approach & { levelByWealth?: boolean; levelFromVehicle?: boolean });
  const setup: MinigameSetup = minigameSetup(ctx, s.minigame!, level, g.quickHands);
  run.played++;
  if (setup.instant) {
    g.quickHands = false;
    g.toast('Quick Hands: done in a blink.', 'good');
    run.crit = false;
    return stepDone(g, run);
  }
  run.waiting = true;
  g.openMinigame(setup).then((res) => {
    run.waiting = false;
    if (run.done) return;
    if (res === 'fail') fail(g, run);
    else { if (res !== 'crit') run.crit = false; stepDone(g, run); }
  });
}

function breach(g: Game, run: Run) {
  if (!has(g.career, 'breaching_charge')) return fail(g, run, 'Needs a Breaching Charge.');
  addItem(g.career, 'breaching_charge', -1);
  const p = g.player;
  g.fx.flash(p.x, p.y, 220, '#ffcf6b', 0.35);
  g.fx.smoke(p.x, p.y, 1, 10);
  g.fx.debris(p.x, p.y, '200,190,170', 14);
  g.cam.shake(10);
  g.sound('explosion', p.x, p.y, 1);
  crime(g, 'alarm', p.x, p.y, { noise: 600, heat: 0 });
  stepDone(g, run);
}

function stepDone(g: Game, run: Run) {
  if (run.done) return;
  run.step++;
  if (run.step >= run.steps.length) return succeed(g, run);
  beginStep(g, run);
}

// ------------------------------------------------------------------ per-frame

export function updateRun(g: Game, dt: number) {
  const run = g.run;
  if (!run || run.done || run.waiting || run.prompt) return;
  const s = current(run);
  const p = g.player;
  const enc = run.target.enc;
  run.t += dt;
  if (run.timer > 0) {
    run.timer -= dt;
    if (run.timer <= 0) { run.timer = 0; return fail(g, run, s.type === 'escape' ? 'Too slow.' : 'Out of time.'); }
  }
  switch (s.type) {
    case 'combat': {
      run.targets = run.targets.filter((c) => !c.despawn);
      if (run.duel) {
        const t = run.targets[0];
        if (!t || t.isDown || t.hp <= t.maxHp * 0.25) { endDuel(t); return succeed(g, run); }
        if (p.hp <= p.maxHp * 0.25) { endDuel(t); return fail(g, run); }
      }
      if (!run.targets.some((c) => !c.isDown)) return stepDone(g, run);
      // a forced fight (ambush) has a second way out: get clear of them (its evade approach)
      const ev = enc?.def.forced ? enc.def.approaches.find((a) => a.type === 'evade') : undefined;
      if (ev) {
        const dist = Array.isArray(ev.distance) ? ev.distance[0] : ev.distance ?? 500;
        const near = Math.min(...run.targets.filter((c) => !c.isDown).map((c) => Math.hypot(c.x - p.x, c.y - p.y)));
        if (near >= dist) run.progress += dt; else run.progress = 0;
        if (run.progress >= (ev.duration ?? 5)) { run.approach = ev; return succeed(g, run); }
        return;
      }
      const ax = enc ? enc.x : run.target.x, ay = enc ? enc.y : run.target.y;
      if (Math.hypot(p.x - ax, p.y - ay) > 900) { run.away += dt; if (run.away > 8) return fail(g, run, 'You left the fight.'); }
      else run.away = 0;
      return;
    }
    case 'chase': {
      const t = run.targets[0];
      if (!t || t.despawn) return fail(g, run);
      if (t.isDown || (!p.vehicle && Math.hypot(t.x - p.x, t.y - p.y) < t.r + p.r + 8)) {
        t.state = 'idle'; t.vx = 0; t.vy = 0; t.say('Okay! Okay!');
        return stepDone(g, run);
      }
      return;
    }
    case 'channel': {
      const f = enc ? focusOf(enc) : run.target;
      if (p.vehicle || Math.hypot(p.x - f.x, p.y - f.y) > 52) return fail(g, run, 'Interrupted.');
      run.progress += dt;
      if (Math.floor(run.progress) > run.tick) {
        run.tick = Math.floor(run.progress);
        // each second is a witness check
        const cr = run.approach.success.crime;
        if (cr) crime(g, cr, p.x, p.y, { heat: 0, noise: s.noise });
      }
      if (run.progress >= (s.duration ?? 3)) stepDone(g, run);
      return;
    }
    case 'delivery': {
      const d = run.dest;
      if (d && Math.hypot(p.x - d.x, p.y - d.y) < 80 && (!p.vehicle || p.vehicle.speed < 150)) {
        g.toast(d.label === 'Pickup' ? 'The crew piles in. Floor it!' : 'They jump out and vanish into the night.', 'good');
        return stepDone(g, run);
      }
      return;
    }
    case 'race': return updateRace(g, run, dt);
    case 'escape':
      if (g.wanted.level <= 0 && run.t > 0.3) return stepDone(g, run);
      return;
    case 'evade': {
      const dist = Array.isArray(s.distance) ? s.distance[0] : s.distance ?? 500;
      const threats = enc ? enc.actors.filter((c) => c.hostile && !c.isDown && !c.despawn) : [];
      const near = threats.length ? Math.min(...threats.map((c) => Math.hypot(c.x - p.x, c.y - p.y))) : Math.hypot(p.x - (enc?.x ?? 0), p.y - (enc?.y ?? 0));
      if (near >= dist) run.progress += dt; else run.progress = 0;
      if (run.progress >= (s.duration ?? 5)) stepDone(g, run);
      return;
    }
  }
}

function endDuel(t: Character | undefined) {
  if (!t) return;
  t.hostile = false; t.target = null; t.ring = null; t.vx = 0; t.vy = 0;
  if (!t.isDown) t.say('Enough!');
}

// ------------------------------------------------------------------ race

function setupRace(g: Game, run: Run, s: Step) {
  const enc = run.target.enc;
  const racer = enc?.vehicles.find((v) => v.state === 'racer') ?? null;
  if (!racer || !racer.driver) return fail(g, run, 'The racer left.');
  const [d0, d1] = Array.isArray(s.distance) ? s.distance : [s.distance ?? 1500, (s.distance ?? 1500) + 300];
  const want = g.stream('race', run.name, Math.floor(g.time)).range(d0, d1);
  let best = g.city.nodes[0], bd = Infinity;
  for (const n of g.city.nodes) {
    const d = Math.abs(Math.hypot(n.x - racer.x, n.y - racer.y) - want);
    if (d < bd) { bd = d; best = n; }
  }
  run.dest = { x: best.x, y: best.y, label: 'Finish line' };
  run.path = roadPath(g.city, nearestNode(g.city, racer.x, racer.y).id, best.id) ?? [best.id];
  run.racer = racer;
  racer.sleep = false; racer.locked = true;
  run.countdown = 3;
  run.timer = 150;
  g.banner('RACE', 'First to the flag. 3… 2… 1…');
}

function updateRace(g: Game, run: Run, dt: number) {
  const v = run.racer!, d = run.dest!, p = g.player;
  if (run.countdown > 0) {
    run.countdown -= dt;
    v.input.throttle = 0; v.input.brake = 1;
    if (run.countdown <= 0) g.toast('GO!', 'good');
    return;
  }
  if (Math.hypot(p.x - d.x, p.y - d.y) < 90) {
    v.brain = 'leave'; v.siren = false;
    return stepDone(g, run);
  }
  if (!v.driver || v.wrecked || Math.hypot(v.x - d.x, v.y - d.y) < 70) {
    if (v.wrecked || !v.driver) return stepDone(g, run);
    v.brain = 'leave';
    return fail(g, run);
  }
  while (run.path.length && Math.hypot(g.city.nodes[run.path[0]].x - v.x, g.city.nodes[run.path[0]].y - v.y) < 50) run.path.shift();
  const n = run.path.length ? g.city.nodes[run.path[0]] : d;
  let want = v.def.maxSpeed * 0.86;
  if (run.path.length > 1) {
    const n2 = g.city.nodes[run.path[1]];
    const h1 = Math.atan2(n.y - v.y, n.x - v.x), h2 = Math.atan2(n2.y - n.y, n2.x - n.x);
    if (Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1))) > 0.5 && Math.hypot(n.x - v.x, n.y - v.y) < 150) want = 150;
  }
  steerTo(v, n.x, n.y, want);
  v.input.steer = clamp(v.input.steer + whiskers(g, v) * 0.6, -1, 1);
  unstick(v, dt, true);
}

// ------------------------------------------------------------------ finish

function finishCommon(g: Game, run: Run) {
  run.done = true;
  if (g.run === run) g.run = null;
  const enc = run.target.enc;
  if (enc?.fixed && enc.building) g.career.cooldowns[String(enc.building.id)] = g.career.night + 1;
}

function succeed(g: Game, run: Run) {
  finishCommon(g, run);
  const enc = run.target.enc;
  const crit = run.played > 0 && run.crit;
  if (crit) g.toast(run.approach.success.cash ? `Flawless! +${Math.round((DATA.progression.critPayoutMult - 1) * 100)} % payout.` : 'Flawless!', 'good');
  applyOutcome(g, run.approach.success, run.target, run.category, crit, run.name);
  if (enc) {
    g.log.encounters++; g.career.stats.encounters++;
    if (enc.def.category === 'heist') g.career.stats.heistsDone++;
    if (enc.status !== 'over') endEncounter(g, enc);
  }
}

function fail(g: Game, run: Run, reason?: string) {
  finishCommon(g, run);
  const enc = run.target.enc;
  const f = run.approach.fail;
  if (f) {
    applyOutcome(g, f, run.target, run.category, false, run.name);
    if (f.escalate && enc) return escalate(g, run, f.escalate);
  } else g.toast(reason ?? 'It didn’t work out.', 'bad');
  if (enc && enc.status !== 'over') endEncounter(g, enc);
}

/** A failed approach that turns into a fight (escalate → combat → its own success outcome). */
function escalate(g: Game, prev: Run, esc: NonNullable<Outcome['escalate']>) {
  const enc = prev.target.enc!;
  if (esc.spawnFrom) {
    const from = enc.def.approaches.find((a) => a.id === esc.spawnFrom);
    spawnFor(g, enc, from?.spawn);
  }
  const a: AnyApproach = { id: 'escalate', label: 'Fight!', type: 'combat', target: esc.target, success: esc.success };
  const run: Run = { ...prev, approach: a, steps: [{ label: 'Fight!', type: 'combat', target: esc.target }], step: 0, done: false, played: 0, crit: true, waiting: false, duel: false, prompt: null };
  g.run = run;
  enc.status = 'running';
  beginStep(g, run);
}

// ------------------------------------------------------------------ outcomes

function victimOf(g: Game, t: Target): Character | null {
  if (t.person) return t.person;
  const enc = t.enc;
  if (!enc) return null;
  const f = enc.actors.find((c) => c.focus && !c.isDown && !c.despawn);
  if (f) return f;
  if (enc.building) {
    // the clerk at the door
    return g.near(enc.building.door.x, enc.building.door.y, 70).find((c) => c.keeper && !c.isDown) ?? null;
  }
  return null;
}

export function applyOutcome(g: Game, o: Outcome, t: Target, category: string, crit: boolean, name = 'Score') {
  const ctx = ruleCtxFor(g, t);
  const rng = g.stream('outcome', name, Math.floor(g.realTime * 1000));
  const enc = t.enc;
  const dId = g.city.districts[t.district].id;
  if (o.text) g.toast(o.text, o.cash || o.rep && o.rep > 0 ? 'good' : o.wanted || o.crime ? 'heat' : 'info');
  if (o.cash) { const [a, b] = payoutRange(ctx, o.cash, category, crit); addCash(g, rng.int(a, b), name); }
  if (o.lose) { lose(g, o.lose); g.toast(`−$${o.lose}`, 'bad'); }
  if (o.refund) { g.log.carried += o.refund; g.toast(`$${o.refund} back.`, 'info'); }
  if (o.rep) addRep(g, o.rep);
  // vehicle first, so a seen theft marks the car the player is now driving
  let car: Vehicle | null = null;
  if (o.vehicle) {
    car = o.vehicle === 'target' ? t.vehicle : enc?.vehicles.find((v) => v.encKey === o.vehicle) ?? null;
    if (car && !car.wrecked) {
      if (o.cargo) car.cargo = Math.round(rng.int(o.cargo[0], o.cargo[1]) * ctx.district.wealth);
      if (enc) { car.enc = null; car.focus = false; }
      enterVehicle(g, car, t.kind === 'occupied_car' ? 'carjack' : 'steal');
    }
  }
  if (o.crime) {
    const def = DATA.heat.crimes[o.crime];
    const victim = t.kind === 'occupied_car' ? g.near(t.x, t.y, 60).find((c) => c.kind === 'ped' && c.fleeT > 0) ?? null : victimOf(g, t);
    crime(g, o.crime, t.x, t.y, { victim, report: o.report || t.kind === 'occupied_car', noise: o.noise, heat: o.heat, car });
    if (t.vehicle && t.kind === 'parked_car' && (o.crime === 'theft' || o.crime === 'alarm')) {
      t.vehicle.alarm = 8;
      if (o.crime === 'theft') t.vehicle.state = 'smashed';
    }
    void def;
  } else if (o.heat) {
    addDistrictHeat(g, dId, o.heat > 0 ? o.heat * partyHeatMult(g) : o.heat);
  }
  if (o.wanted) { setWanted(g, Math.max(g.wanted.level, o.wanted), name); if (o.wanted >= 2) maybeSnitch(g, o.wanted); }
  if (o.hostile && enc) makeHostile(g, combatTargets(enc, 'all'));
  if (o.turf) changeControl(g, enc?.owner ?? ctx.owner, o.turf);
  if (o.turfOther) changeControl(g, enc?.other ?? null, o.turfOther);
  if (o.aggression) changeAggression(g, enc?.owner ?? ctx.owner, o.aggression);
  if (o.aggressionOther) changeAggression(g, enc?.other ?? null, o.aggressionOther);
  if (o.item) { addItem(g.career, o.item); g.toast(`Got: ${DATA.item[o.item]?.name ?? o.item}`, 'good'); }
  if (o.consume) addItem(g.career, o.consume, -1);
  if (o.racket) {
    const b = enc?.building ?? t.building;
    if (b) addRacket(g, b, [Math.round(o.racket[0] * ctx.district.wealth), Math.round(o.racket[1] * ctx.district.wealth)]);
  }
  if (o.heal === 'player') { g.player.hp = g.player.maxHp; g.sound('heal'); }
  if (o.heal === 'crew') for (const m of g.career.crew) if (m.status === 'injured') { m.status = 'ready'; m.nights = 0; }
  if (o.revealPolice) g.revealPolice = true;
  if (o.capture && (enc?.owner ?? ctx.owner)) captureDistrict(g, (enc?.owner ?? ctx.owner)!);
  if (o.spawnEncounter) {
    const e = spawnSpecific(g, o.spawnEncounter);
    if (!e) g.toast('…but nothing turns up nearby. Try another district.', 'info');
  }
  if (o.waveThrough) g.wavedThrough = true;
  if (o.bolt && enc) for (const c of enc.actors) if (c.behavior === 'snitch') c.state = 'bolt';
  if (o.sting && enc) sting(g, enc);
  if (o.cancelReport && t.person) cancelCall(g, t.person);
  if (o.hide) hide(g, t);
  if (t.person && (t.kind === 'civilian' || t.kind === 'downed')) t.person.looted = true;
  if (o.recruit) offerRecruit(g, o.recruit, o.feeMult ?? 1, ctx);
  if (enc && (o.despawn || o.cancel)) endEncounter(g, enc, true);
}

function sting(g: Game, enc: ActiveEncounter) {
  const mark = enc.actors.find((c) => c.focus && !c.despawn);
  if (mark) {
    mark.kind = 'police'; mark.look = policeLook(Math.random); mark.brain = 'cop'; mark.state = 'pursue'; mark.dispatched = true;
    mark.enc = null; mark.weapon = 'taser'; mark.say('Police! Hands where I can see them!');
  }
  for (let i = 0; i < 2; i++) {
    if (!policeRoom(g, 1, 0)) break;
    const s = sidewalkSpot(g, enc.x, enc.y, 60, 200, true);
    if (!s) continue;
    const o = makeOfficer(g, (s.tx + 0.5) * g.city.T, (s.ty + 0.5) * g.city.T);
    o.state = 'pursue'; o.dispatched = true; o.alert = 2;
  }
  endEncounter(g, enc);
}

function hide(g: Game, t: Target) {
  const p = g.player;
  g.wanted.hidden = true; p.hidden = true;
  p.x = t.x; p.y = t.y; p.vx = 0; p.vy = 0;
  g.toast('Hidden. Escape fills faster here — E or move to climb out.', 'info');
}

function offerRecruit(g: Game, role: keyof typeof DATA.role & string, feeMult: number, ctx: RuleCtx) {
  const c = g.career;
  const m = makeRecruit(g.stream('recruit', c.counter + 1), role as never, tierIndex(c.player.rep), c.night, `c${++c.counter}`);
  const fee = Math.round(DATA.role[role].signing * feeMult * costMult(ctx));
  g.offerRecruit(m, fee);
}

/** Objective text for the HUD tracker. */
export function runObjective(g: Game): { title: string; step: string; timer: number; progress: number } | null {
  const run = g.run;
  if (!run || run.done) return null;
  const s = current(run);
  let step = s.label;
  let progress = -1;
  switch (s.type) {
    case 'combat': {
      step = run.duel ? 'Win the fist fight' : `${s.label === run.approach.label ? 'Take them down' : s.label} (${run.targets.filter((c) => !c.isDown && !c.despawn).length} left)`;
      const ev = run.target.enc?.def.forced ? run.target.enc.def.approaches.find((a) => a.type === 'evade') : undefined;
      if (ev) {
        step += ` — or get ${Array.isArray(ev.distance) ? ev.distance[0] : ev.distance ?? 500} away`;
        progress = run.progress > 0 ? run.progress / (ev.duration ?? 5) : -1;
      }
      break;
    }
    case 'chase': step = 'Catch the runner'; break;
    case 'channel': step = `${s.label}: stay close`; progress = run.progress / (s.duration ?? 3); break;
    case 'delivery': step = `Get to the ${run.dest?.label.toLowerCase() ?? 'marker'}`; break;
    case 'race': step = run.countdown > 0 ? `Get ready… ${Math.ceil(run.countdown)}` : 'Beat them to the finish'; break;
    case 'escape': step = g.wanted.level > 0 ? 'Lose the cops' : 'Lose the cops'; break;
    case 'evade': step = 'Get clear of them'; progress = run.progress / (s.duration ?? 5); break;
    case 'minigame': step = run.prompt ? run.prompt.title : s.label; break;
  }
  return { title: run.name, step, timer: run.timer, progress };
}
