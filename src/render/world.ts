// The dynamic world layer (drawn over the cached city): props and markers, cars, people, shots, tree canopies and
// cranes, particles, night lighting, then readable overlays — police vision cones, encounter markers with danger
// pips, alerts, witness phone rings, Scan pings, speech, floating text, the helicopter and edge-of-screen arrows.
import { DATA } from '../data';
import type { Game } from '../game/game';
import type { Character } from '../entities/character';
import type { Light } from './lighting';
import { drawCharacter, drawVehicle } from './sprites';
import { drawShots } from '../systems/combat';
import { drawHeli } from '../ai/police';
import { sightRange } from '../systems/heat';
import { fixedAt, focusOf, type ActiveEncounter } from '../systems/encounters';
import { getawayCar } from '../systems/abilities';
import { CATEGORY_COLOR, iconPath } from './icons';
import { ihash } from './cityRender';
import { DIR_ANGLE } from '../world/tiles';
import type { Building } from '../world/city';

const TAU = Math.PI * 2;
let fixedCache: { t: number; list: { b: Building; icon: string; color: string; danger: number }[] } = { t: -1, list: [] };

export function renderWorld(g: Game, ctx: CanvasRenderingContext2D) {
  const cam = g.cam, time = g.realTime;
  g.fx.drawGround(ctx);
  const playing = !!g.player && g.mode === 'play';
  if (playing) { drawEncounterProps(g, ctx); drawGroundMarkers(g, ctx); }
  for (const v of g.vehicles) if (!v.despawn && cam.visible(v.x, v.y, 60)) drawVehicle(ctx, v, time, g.settings.reducedFlashing);
  // people: knocked-down first so standing people draw over them
  for (let pass = 0; pass < 2; pass++) {
    for (const c of g.chars) {
      if (c.despawn || c.vehicle || c.isDown !== (pass === 0) || !cam.visible(c.x, c.y, 30)) continue;
      if (c.hidden && c === g.player) continue;
      drawCharacter(ctx, c, time);
    }
  }
  drawShots(g, ctx);
  drawCanopies(g, ctx);
  g.fx.draw(ctx);
  // night lighting
  const W = g.wanted;
  g.lighting.render(ctx, cam, collectLights(g), W.blackout > 0 ? [{ x: W.bx, y: W.by, r: blackoutRadius() }] : []);
  cam.apply(ctx);
  if (playing) {
    drawVisionCones(g, ctx);
    drawEncounterMarkers(g, ctx);
    drawPeopleOverlays(g, ctx);
    drawRunOverlays(g, ctx);
  }
  g.fx.drawTexts(ctx);
  drawHeli(g, ctx);
  if (playing) drawEdgeArrows(g, ctx);
}

function blackoutRadius(): number { return DATA.role.hacker.ability.radius ?? 300; }

// ------------------------------------------------------------------ props and ground markers

function drawEncounterProps(g: Game, ctx: CanvasRenderingContext2D) {
  for (const e of g.encounters) {
    if (e.status === 'over') continue;
    for (const p of e.props) {
      if (!g.cam.visible(p.x, p.y, 40)) continue;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.angle);
      switch (p.kind) {
        case 'atm':
          ctx.fillStyle = '#2d3a4a'; ctx.fillRect(-7, -9, 14, 18);
          ctx.fillStyle = '#5fd3ff'; ctx.fillRect(-5, -6, 10, 6);
          ctx.fillStyle = '#c9d6e3'; ctx.fillRect(-4, 2, 8, 2);
          break;
        case 'door':
          ctx.fillStyle = '#6b4a2b'; ctx.fillRect(-3, -9, 6, 18);
          ctx.fillStyle = '#ffd166'; ctx.fillRect(1, -1, 1.5, 2);
          break;
        case 'copper':
          ctx.fillStyle = '#b87333';
          for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(-6 + k * 6, 0, 4.5, 0, TAU); ctx.fill(); }
          ctx.strokeStyle = '#7a4a1e'; ctx.lineWidth = 1;
          for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.arc(-6 + k * 6, 0, 2, 0, TAU); ctx.stroke(); }
          break;
        case 'tag':
          ctx.fillStyle = 'rgba(255,90,200,0.75)'; ctx.font = '900 11px system-ui, sans-serif'; ctx.textAlign = 'center';
          ctx.fillText('≋', 0, 4);
          break;
        case 'table':
          ctx.fillStyle = '#2f5a3a'; ctx.beginPath(); ctx.arc(0, 0, 11, 0, TAU); ctx.fill();
          ctx.fillStyle = '#e8e3d6';
          for (let k = 0; k < 4; k++) ctx.fillRect(-6 + k * 3.5, -2 + (k % 2) * 2, 2.5, 3.5);
          break;
        case 'duffel':
          ctx.fillStyle = '#1f2a1f'; ctx.fillRect(-8, -4, 16, 8);
          ctx.fillStyle = '#3e5a3e'; ctx.fillRect(-7, -1, 14, 2);
          break;
      }
      ctx.restore();
    }
  }
}

function pulse(t: number, speed = 3) { return 0.5 + 0.5 * Math.sin(t * speed); }

function drawGroundMarkers(g: Game, ctx: CanvasRenderingContext2D) {
  const run = g.run, t = g.realTime;
  if (run?.dest) {
    const d = run.dest;
    ctx.strokeStyle = `rgba(255,209,102,${0.5 + 0.4 * pulse(t)})`; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(d.x, d.y, 34 + 6 * pulse(t), 0, TAU); ctx.stroke();
    ctx.fillStyle = 'rgba(255,209,102,0.15)'; ctx.beginPath(); ctx.arc(d.x, d.y, 34, 0, TAU); ctx.fill();
  }
  // the opportunity card's target
  const card = g.card;
  if (card && card.id !== 'prompt' && card.id !== 'hidden') {
    ctx.strokeStyle = 'rgba(255,255,255,0.55)'; ctx.lineWidth = 1.5; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.arc(card.x, card.y, 16 + 2 * pulse(t, 5), 0, TAU); ctx.stroke(); ctx.setLineDash([]);
  }
}

// ------------------------------------------------------------------ canopies and cranes (over people and cars)

function drawCanopies(g: Game, ctx: CanvasRenderingContext2D) {
  const cam = g.cam;
  for (const p of g.city.props) {
    if (p.kind !== 'tree' && p.kind !== 'crane') continue;
    if (!cam.visible(p.x, p.y, p.kind === 'crane' ? 320 : 40)) continue;
    if (p.kind === 'tree') {
      const h = ihash(Math.round(p.x), Math.round(p.y), 5);
      ctx.fillStyle = 'rgba(0,0,0,0.25)';
      ctx.beginPath(); ctx.arc(p.x + 5, p.y + 6, p.r, 0, TAU); ctx.fill();
      ctx.fillStyle = h < 0.5 ? '#25472a' : '#2c5230';
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, TAU); ctx.fill();
      ctx.fillStyle = h < 0.5 ? '#30603a' : '#386b3a';
      ctx.beginPath(); ctx.arc(p.x - p.r * 0.25, p.y - p.r * 0.25, p.r * 0.6, 0, TAU); ctx.fill();
    } else {
      ctx.save(); ctx.translate(p.x, p.y);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.save(); ctx.translate(14, 18); ctx.rotate(p.angle); ctx.fillRect(-60, -4, 280, 8); ctx.restore();
      ctx.fillStyle = '#3a3a3a'; ctx.fillRect(-9, -9, 18, 18);
      ctx.rotate(p.angle);
      ctx.fillStyle = '#d9a527'; ctx.fillRect(-60, -4, 280, 8);
      ctx.strokeStyle = '#8a6614'; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = -60; x < 220; x += 10) { ctx.moveTo(x, -4); ctx.lineTo(x + 10, 4); }
      ctx.stroke();
      ctx.fillStyle = '#555'; ctx.fillRect(-58, -7, 16, 14);
      ctx.fillStyle = '#2b2b2b'; ctx.fillRect(-6, -6, 12, 12);
      ctx.fillStyle = '#ff4040'; ctx.beginPath(); ctx.arc(216, 0, 2, 0, TAU); ctx.fill();
      ctx.restore();
    }
  }
}

// ------------------------------------------------------------------ lights

function collectLights(g: Game): Light[] {
  const cam = g.cam, out: Light[] = [];
  const m = 220;
  for (const p of g.city.props) {
    if (p.kind !== 'streetlight' || !cam.visible(p.x, p.y, m)) continue;
    out.push({ x: p.x + Math.cos(p.angle) * 9, y: p.y + Math.sin(p.angle) * 9, r: 150, color: '#ffd9a0', glow: 0.18 });
  }
  for (const b of g.city.buildings) {
    if (!b.neon || !cam.visible(b.door.x, b.door.y, m)) continue;
    out.push({ x: b.door.x, y: b.door.y, r: 110, color: b.neon, glow: 0.5 });
  }
  const flashOn = Math.floor(g.realTime * (g.settings.reducedFlashing ? 1.5 : 6)) % 2 === 0;
  for (const v of g.vehicles) {
    if (v.despawn || v.wrecked || !cam.visible(v.x, v.y, m)) continue;
    const ca = Math.cos(v.angle), sa = Math.sin(v.angle);
    if (v.driver) {
      out.push({ x: v.x + ca * v.def.length * 0.45, y: v.y + sa * v.def.length * 0.45, r: 120, cone: { angle: v.angle, len: 230 } });
      if (v.braking) out.push({ x: v.x - ca * v.def.length * 0.5, y: v.y - sa * v.def.length * 0.5, r: 28, color: '#ff3030', glow: 0.35 });
    }
    if (v.siren) out.push({ x: v.x, y: v.y, r: 80, color: flashOn ? '#ff2a2a' : '#2a6bff', glow: g.settings.reducedFlashing ? 0.25 : 0.55 });
    if (v.alarm > 0 && flashOn) out.push({ x: v.x, y: v.y, r: 50, color: '#ffb347', glow: 0.4 });
  }
  if (g.player) out.push({ x: g.player.x, y: g.player.y, r: 95 });
  for (const f of g.fx.flashes) out.push({ x: f.x, y: f.y, r: f.r, color: f.color, glow: Math.max(0, f.life / f.max) });
  if (g.heli.active) out.push({ x: g.heli.sx, y: g.heli.sy, r: 140, color: '#e8f4ff', glow: 0.3 });
  return out;
}

// ------------------------------------------------------------------ overlays

function lookoutInParty(g: Game): boolean {
  return !!DATA.role.lookout.mods.showCones && g.partyHasRole('lookout');
}

function drawVisionCones(g: Game, ctx: CanvasRenderingContext2D) {
  if (g.wanted.level <= 0 && !lookoutInParty(g)) return;
  const range = sightRange(g, g.player);
  const half = Math.PI / 3;
  for (const c of g.chars) {
    if (c.kind !== 'police' || c.isDown || c.vehicle || c.despawn || !g.cam.visible(c.x, c.y, range)) continue;
    const alerted = c.alert > 0 || g.wanted.level > 0;
    ctx.fillStyle = alerted ? 'rgba(255,90,90,0.09)' : 'rgba(120,170,255,0.08)';
    ctx.strokeStyle = alerted ? 'rgba(255,90,90,0.28)' : 'rgba(120,170,255,0.25)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.arc(c.x, c.y, range, c.facing - half, c.facing + half); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(c.x, c.y, 60, 0, TAU); ctx.stroke();
  }
}

function drawIcon(ctx: CanvasRenderingContext2D, name: string, x: number, y: number, size: number, color: string, danger: number, alpha = 1) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(x, y);
  ctx.fillStyle = 'rgba(10,12,20,0.85)';
  ctx.strokeStyle = color; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.arc(0, 0, size, 0, TAU); ctx.fill(); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(-4, size - 1); ctx.lineTo(0, size + 5); ctx.lineTo(4, size - 1); ctx.fill();
  const s = (size * 1.25) / 24;
  ctx.save(); ctx.translate(-12 * s, -12 * s); ctx.scale(s, s);
  ctx.strokeStyle = color; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.stroke(iconPath(name));
  ctx.restore();
  // danger pips
  for (let k = 0; k < danger; k++) {
    ctx.fillStyle = danger >= 4 ? '#ff5d5d' : danger >= 3 ? '#ffb347' : '#ffd166';
    ctx.fillRect(-danger * 3 + k * 6 + 0.5, -size - 7, 4, 4);
  }
  ctx.restore();
}

function drawEncounterMarkers(g: Game, ctx: CanvasRenderingContext2D) {
  const t = g.realTime, p = g.player;
  for (const e of g.encounters) {
    if (e.fixed || e.status === 'over') continue;
    const running = g.run?.target.enc === e;
    if (e.status !== 'idle' && !running) continue;
    if (!e.noticed && e.pinged <= 0) continue;
    const f = focusOf(e);
    if (!g.cam.visible(f.x, f.y, 40)) continue;
    const bob = Math.sin(t * 3 + e.uid) * 2;
    const color = CATEGORY_COLOR[e.def.category] ?? '#fff';
    const near = Math.hypot(f.x - p.x, f.y - p.y);
    drawIcon(ctx, e.def.icon, f.x, f.y - 30 + bob, running ? 9 : 11, color, running ? 0 : e.def.danger, near > 900 ? 0.6 : 1);
  }
  // fixed encounters on doors within the notice radius
  if (t - fixedCache.t > 0.5) {
    fixedCache = { t, list: [] };
    const r = noticeRadius(g) * 1.6;
    for (const b of g.city.buildings) {
      if (Math.abs(b.door.x - p.x) > r || Math.abs(b.door.y - p.y) > r) continue;
      const defs = fixedAt(g, b);
      if (!defs.length) continue;
      fixedCache.list.push({ b, icon: defs[0].icon, color: CATEGORY_COLOR[defs[0].category] ?? '#fff', danger: Math.max(...defs.map((d) => d.danger)) });
    }
  }
  for (const f of fixedCache.list) {
    const a = DIR_ANGLE[f.b.door.dir];
    const x = f.b.door.x + Math.cos(a) * 4, y = f.b.door.y + Math.sin(a) * 4 - 26 + Math.sin(t * 2.5 + f.b.id) * 2;
    drawIcon(ctx, f.icon, x, y, 10, f.color, f.danger, 0.95);
  }
}

function noticeRadius(g: Game): number {
  return DATA.encounters.director.noticeRadius * (g.partyHasRole('lookout') ? DATA.role.lookout.mods.noticeMult ?? 1 : 1);
}

function drawPeopleOverlays(g: Game, ctx: CanvasRenderingContext2D) {
  const t = g.realTime;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const c of g.chars) {
    if (c.despawn || c.vehicle || !g.cam.visible(c.x, c.y, 60)) continue;
    // Scan pings show through darkness
    if (c.pinged > 0) {
      const col = c.kind === 'police' ? '120,170,255' : c.call >= 0 ? '255,170,60' : '255,209,102';
      ctx.strokeStyle = `rgba(${col},${0.5 + 0.4 * pulse(t, 6)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(c.x, c.y, c.r + 8, 0, TAU); ctx.stroke();
    }
    // witness phoning it in: a filling ring and a phone glyph
    if (c.call >= 0 && c.callTotal > 0 && !c.isDown) {
      const k = 1 - c.call / c.callTotal;
      ctx.strokeStyle = 'rgba(0,0,0,0.6)'; ctx.lineWidth = 4;
      ctx.beginPath(); ctx.arc(c.x, c.y - 22, 8, 0, TAU); ctx.stroke();
      ctx.strokeStyle = c.fleeT > 0 ? '#ffd166' : '#ff9f43'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(c.x, c.y - 22, 8, -Math.PI / 2, -Math.PI / 2 + TAU * k); ctx.stroke();
      ctx.save(); ctx.translate(c.x - 5, c.y - 27); ctx.scale(10 / 24, 10 / 24);
      ctx.fillStyle = '#fff'; ctx.fill(iconPath('phone')); ctx.restore();
    } else if (c.alert > 0 && !c.isDown) {
      const hostile = c.kind === 'police' || c.hostile;
      ctx.font = '900 15px system-ui, sans-serif';
      ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
      ctx.strokeText('!', c.x, c.y - 20);
      ctx.fillStyle = hostile ? '#ff5d5d' : '#ffd166';
      ctx.fillText('!', c.x, c.y - 20);
    }
    if (c.speechT > 0 && c.speech) drawSpeech(ctx, c);
    // crew: role badge above the head and the nickname below
    const role = c.badge ? DATA.role[c.badge] : undefined;
    if (role && !c.isDown) {
      const bx = c.x, by = c.y - 18;
      ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.beginPath(); ctx.arc(bx, by, 7.5, 0, TAU); ctx.fill();
      ctx.fillStyle = role.color; ctx.beginPath(); ctx.arc(bx, by, 6.3, 0, TAU); ctx.fill();
      ctx.save(); ctx.translate(bx - 4.5, by - 4.5); ctx.scale(9 / 24, 9 / 24);
      ctx.strokeStyle = '#111'; ctx.lineWidth = 2.6; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(iconPath(role.icon));
      ctx.restore();
      if (c.name) {
        ctx.font = '700 8px system-ui, sans-serif';
        const w = ctx.measureText(c.name).width + 6;
        ctx.fillStyle = 'rgba(0,0,0,0.6)'; ctx.fillRect(c.x - w / 2, c.y + 11, w, 10);
        ctx.fillStyle = '#cfe3ff'; ctx.fillText(c.name, c.x, c.y + 16.5);
      }
    }
  }
}

function drawSpeech(ctx: CanvasRenderingContext2D, c: Character) {
  ctx.font = '600 10px system-ui, sans-serif';
  const w = Math.min(180, ctx.measureText(c.speech).width + 10), h = 16;
  const x = c.x - w / 2, y = c.y - 44;
  ctx.globalAlpha = Math.min(1, c.speechT * 3);
  ctx.fillStyle = 'rgba(245,245,240,0.95)';
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 5); ctx.fill();
  ctx.beginPath(); ctx.moveTo(c.x - 4, y + h); ctx.lineTo(c.x, y + h + 5); ctx.lineTo(c.x + 4, y + h); ctx.fill();
  ctx.fillStyle = '#15171c'; ctx.fillText(c.speech, c.x, y + h / 2 + 0.5, 170);
  ctx.globalAlpha = 1;
}

function drawRunOverlays(g: Game, ctx: CanvasRenderingContext2D) {
  const run = g.run, t = g.realTime;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  if (run?.dest) {
    ctx.font = '800 11px system-ui, sans-serif';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    ctx.strokeText(run.dest.label.toUpperCase(), run.dest.x, run.dest.y - 46);
    ctx.fillStyle = '#ffd166'; ctx.fillText(run.dest.label.toUpperCase(), run.dest.x, run.dest.y - 46);
  }
  if (run && !run.done) {
    for (const c of run.targets) {
      if (c.isDown || c.despawn) continue;
      const x = c.vehicle ? c.vehicle.x : c.x, y = c.vehicle ? c.vehicle.y : c.y;
      ctx.fillStyle = '#ff5d5d';
      const b = 4 * pulse(t, 6);
      ctx.beginPath(); ctx.moveTo(x, y - 18 - b); ctx.lineTo(x - 5, y - 26 - b); ctx.lineTo(x + 5, y - 26 - b); ctx.fill();
    }
    if (run.racer && !run.racer.despawn) {
      const v = run.racer;
      ctx.strokeStyle = '#ff5d5d'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(v.x, v.y, 30, 0, TAU); ctx.stroke();
    }
  }
  const gw = getawayCar(g);
  if (gw) {
    ctx.fillStyle = '#8be36a';
    const b = 4 * pulse(t, 5);
    ctx.beginPath(); ctx.moveTo(gw.x, gw.y - 24 - b); ctx.lineTo(gw.x - 6, gw.y - 33 - b); ctx.lineTo(gw.x + 6, gw.y - 33 - b); ctx.fill();
  }
  if (g.scanT > 0) {
    ctx.strokeStyle = `rgba(140,230,110,${Math.min(0.35, g.scanT / 10)})`; ctx.lineWidth = 2; ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.arc(g.scanX, g.scanY, g.scanR, 0, TAU); ctx.stroke(); ctx.setLineDash([]);
  }
}

// ------------------------------------------------------------------ edge arrows (screen space)

interface Pointer { x: number; y: number; color: string; label: string }

function pointers(g: Game): Pointer[] {
  const out: Pointer[] = [];
  const run = g.run;
  if (run && !run.done) {
    if (run.dest) out.push({ x: run.dest.x, y: run.dest.y, color: '#ffd166', label: run.dest.label });
    const live = run.targets.filter((c) => !c.isDown && !c.despawn);
    if (live.length && (run.steps[run.step]?.type === 'chase' || live.length === 1)) {
      const c = live[0];
      out.push({ x: c.vehicle?.x ?? c.x, y: c.vehicle?.y ?? c.y, color: '#ff5d5d', label: 'Target' });
    }
    if (run.racer) out.push({ x: run.racer.x, y: run.racer.y, color: '#ff5d5d', label: 'Rival' });
  }
  const gw = getawayCar(g);
  if (gw) out.push({ x: gw.x, y: gw.y, color: '#8be36a', label: 'Getaway' });
  for (const e of g.encounters) if (e.pinged > 0 && e.status === 'idle' && !e.fixed) { const f = focusOf(e as ActiveEncounter); out.push({ x: f.x, y: f.y, color: CATEGORY_COLOR[e.def.category] ?? '#fff', label: e.def.name }); }
  return out;
}

function drawEdgeArrows(g: Game, ctx: CanvasRenderingContext2D) {
  const cam = g.cam, p = g.player;
  const list = pointers(g);
  if (!list.length) return;
  ctx.save();
  ctx.setTransform(cam.dpr, 0, 0, cam.dpr, 0, 0);
  const W = cam.w, H = cam.h, m = 34;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const o of list) {
    if (cam.visible(o.x, o.y, -20)) continue;
    const [sx, sy] = cam.toScreen(o.x, o.y);
    const cx = W / 2, cy = H / 2;
    const dx = sx - cx, dy = sy - cy;
    const k = Math.min((W / 2 - m) / Math.abs(dx || 1e-6), (H / 2 - m) / Math.abs(dy || 1e-6));
    const x = cx + dx * k, y = cy + dy * k, a = Math.atan2(dy, dx);
    ctx.save(); ctx.translate(x, y); ctx.rotate(a);
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -10); ctx.lineTo(-8, 10); ctx.closePath(); ctx.fill();
    ctx.fillStyle = o.color;
    ctx.beginPath(); ctx.moveTo(11, 0); ctx.lineTo(-6, -7); ctx.lineTo(-6, 7); ctx.closePath(); ctx.fill();
    ctx.restore();
    const dist = Math.round(Math.hypot(o.x - p.x, o.y - p.y) / 10) * 10;
    ctx.font = '700 10px system-ui, sans-serif';
    const lx = x - Math.cos(a) * 26, ly = y - Math.sin(a) * 18;
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(0,0,0,0.8)';
    const text = `${o.label} · ${dist}`;
    ctx.strokeText(text, lx, ly); ctx.fillStyle = o.color; ctx.fillText(text, lx, ly);
  }
  ctx.restore();
}
