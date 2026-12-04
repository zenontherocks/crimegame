// In-night HUD (GDD B.17): cash, health, armor, weapon and ammo (top-left); clock, wanted stars and escape meter,
// minimap with district, owner, control and heat (top-right); party cards with ability keys (bottom-left);
// the opportunity card (bottom-centre); objective tracker (bottom-right); toasts and banners.
import { useEffect, useRef } from 'preact/hooks';
import { DATA } from '../data';
import type { Game } from '../game/game';
import { has } from '../game/career';
import { fmtClock } from '../core/math';
import { MAP_PX } from '../render/minimap';
import { CATEGORY_COLOR } from '../render/icons';
import { districtTier, escapeProgress } from '../systems/heat';
import { abilitySlots, ABILITY_KEY_LABELS, getawayCar } from '../systems/abilities';
import { runObjective } from '../systems/runner';
import { NIGHT_MINUTES } from '../systems/night';
import { focusOf } from '../systems/encounters';
import { Bar, Icon, Key, Pips, Stars, money } from './components';
import { game, useTicker } from './state';

export function Hud() {
  useTicker(15);
  const g = game();
  if (!g.player) return null;
  return (
    <div class="hud">
      <TopLeft g={g} />
      <TopRight g={g} />
      <Party g={g} />
      <CardView g={g} />
      <Objective g={g} />
      <Banner g={g} />
    </div>
  );
}

function TopLeft({ g }: { g: Game }) {
  const p = g.player, c = g.career;
  const w = DATA.weapon[p.weapon];
  const reserve = w?.ammo ? c.player.ammo[w.ammo] ?? 0 : 0;
  const v = p.vehicle;
  return (
    <div class="hud-tl">
      <div class="cash">
        <span class="carried" title="Carried (lost if you are Pinched)">{money(g.log.carried)}</span>
        <span class="banked" title="Banked (safe)"><Icon name="home" size={13} /> {money(c.player.banked)}</span>
      </div>
      <div class="row"><Icon name="heart" size={14} color="#ff5d5d" /><Bar value={p.hp} max={p.maxHp} color="#ff5d5d" label="Health" /><span class="num">{Math.ceil(p.hp)}</span></div>
      {p.armor > 0 && <div class="row"><Icon name="shield" size={14} color="#7aa2ff" /><Bar value={p.armor} max={p.maxArmor} color="#7aa2ff" label="Armor" /><span class="num">{Math.ceil(p.armor)}</span></div>}
      {!v && <div class="row thin"><Icon name="bolt" size={12} color="#ffd166" /><Bar value={p.stamina} max={DATA.progression.player.stamina} color="#ffd166" h={4} label="Stamina" /></div>}
      <div class="weapon">
        <Icon name={w?.type === 'ranged' ? 'gun' : 'fist'} size={16} />
        <span>{w?.name ?? 'Fists'}</span>
        {w?.type === 'ranged' && <span class="ammo">{p.reloadT > 0 ? 'reloading…' : `${p.mag} / ${reserve}`}</span>}
        <span class="dim"><Key k="Q" /> swap</span>
      </div>
      {v && (
        <div class="row"><Icon name="car" size={14} color="#c9d1e0" /><Bar value={v.hp} max={v.def.hp} color={v.healthPct < 0.3 ? '#ff9f43' : '#c9d1e0'} label="Car" />
          <span class="num">{v.hot ? <span class="hot">HOT</span> : v.def.name}</span></div>
      )}
      <div class="items">
        {(c.player.items.bandages ?? 0) + (c.player.items.medkit ?? 0) > 0 && <span><Key k="T" /> heal ×{(c.player.items.bandages ?? 0) + (c.player.items.medkit ?? 0)}</span>}
        {has(c, 'disguise_kit') && <span><Key k="G" /> disguise ×{c.player.items.disguise_kit}</span>}
      </div>
    </div>
  );
}

function TopRight({ g }: { g: Game }) {
  const m = g.minutes;
  const W = g.wanted;
  const d = g.districtDef(g.player.x, g.player.y);
  const ds = g.career.districts[d.id];
  const tier = districtTier(ds.heat);
  const owner = d.faction ? DATA.faction[d.faction] : null;
  const fs = d.faction ? g.career.factions[d.faction] : null;
  const esc = escapeProgress(g);
  return (
    <div class="hud-tr">
      <div class="clock">
        <Icon name="clock" size={14} /> {fmtClock(m)}
        {m >= NIGHT_MINUTES - DATA.progression.night.dawnWarningMinutes && m < NIGHT_MINUTES && <span class="dawn">DAWN SOON</span>}
        {m >= NIGHT_MINUTES && <span class="overtime">{W.level > 0 ? 'OVERTIME' : 'DAWN'}</span>}
      </div>
      <div class={`wanted ${W.level > 0 ? 'on' : ''}`}>
        <Stars n={W.level} />
        {W.level > 0 && (
          <div class="escape">
            <span>{W.hidden ? 'Hidden' : W.seen ? 'Seen!' : 'Escaping'}</span>
            <Bar value={esc} max={1} color={W.seen ? '#ff5d5d' : '#8be36a'} h={5} label="Escape" />
          </div>
        )}
        {W.cuff > 0 && <div class="cuff">Cuffing… <Bar value={W.cuff} max={DATA.heat.arrest.cuffSeconds} color="#ff5d5d" h={4} /></div>}
        {W.carStop > 0 && <div class="cuff">Boxed in… <Bar value={W.carStop} max={DATA.heat.arrest.carStopSeconds} color="#ff5d5d" h={4} /></div>}
      </div>
      <Minimap g={g} />
      <div class="district">
        <div class="dname">{d.name}</div>
        <div class="downer">
          {owner && fs && !fs.defeated
            ? <><span class="swatch" style={{ background: owner.color }} /> {owner.short} · {Math.round(fs.control)} %</>
            : owner && fs?.defeated ? <><span class="swatch" style={{ background: g.career.gang.color }} /> Yours</> : 'Unclaimed'}
        </div>
        <div class="dheat"><span>{tier.name}</span><Bar value={ds.heat} max={100} color={HEAT_COLORS[DATA.heat.districtTiers.indexOf(tier)] ?? '#ff5d5d'} h={4} label="District heat" /></div>
      </div>
    </div>
  );
}

const HEAT_COLORS = ['#8be36a', '#ffd166', '#ff9f43', '#ff5d5d'];
const MM = 176;

export function Minimap({ g, size = MM }: { g: Game; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current;
    if (!cv || !g.mapImage) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cv.width !== size * dpr) { cv.width = size * dpr; cv.height = size * dpr; }
    const ctx = cv.getContext('2d')!;
    const T = g.city.T, p = g.player;
    const k = MAP_PX / T * 1.5; // minimap pixels per world unit
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0b0d14'; ctx.fillRect(0, 0, size, size);
    ctx.save();
    ctx.translate(size / 2, size / 2);
    ctx.scale(1.5, 1.5);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(g.mapImage, -p.x * MAP_PX / T, -p.y * MAP_PX / T);
    ctx.restore();
    const at = (x: number, y: number): [number, number] => [size / 2 + (x - p.x) * k, size / 2 + (y - p.y) * k];
    // turf tint of the current district's owner is on the City Map; here: points of interest
    const dot = (x: number, y: number, r: number, color: string) => { const [sx, sy] = at(x, y); ctx.fillStyle = color; ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill(); };
    for (const b of g.city.buildings) {
      if (b.kind === 'safehouse' && g.career.districts[g.city.districts[b.district].id]?.safehouse) {
        const [sx, sy] = at(b.door.x, b.door.y);
        ctx.fillStyle = '#ffffff'; ctx.fillRect(sx - 3, sy - 3, 6, 6);
      }
    }
    for (const e of g.encounters) {
      if (e.status !== 'idle' || e.fixed || (!e.noticed && e.pinged <= 0)) continue;
      const f = focusOf(e);
      dot(f.x, f.y, 3, CATEGORY_COLOR[e.def.category] ?? '#fff');
    }
    if (g.wanted.level > 0 && !g.wanted.seen) {
      const [sx, sy] = at(g.wanted.lastX, g.wanted.lastY);
      ctx.strokeStyle = 'rgba(255,93,93,0.8)'; ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]);
      ctx.beginPath(); ctx.arc(sx, sy, DATA.heat.escape.searchRadius * k, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    if (has(g.career, 'police_scanner') || g.revealPolice) {
      for (const c of g.chars) if (c.kind === 'police' && !c.isDown && !c.vehicle) dot(c.x, c.y, 2, '#7aa2ff');
      for (const v of g.vehicles) if (v.owner === 'police' && v.driver && !v.wrecked) dot(v.x, v.y, 3, v.siren ? '#ff5d5d' : '#7aa2ff');
    }
    const gw = getawayCar(g); if (gw) dot(gw.x, gw.y, 3.5, '#8be36a');
    const run = g.run;
    if (run?.dest) dot(run.dest.x, run.dest.y, 4, '#ffd166');
    // player arrow
    const a = p.vehicle ? p.vehicle.angle : p.facing;
    ctx.save(); ctx.translate(size / 2, size / 2); ctx.rotate(a);
    ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(6, 0); ctx.lineTo(-4, -4); ctx.lineTo(-2, 0); ctx.lineTo(-4, 4); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
    // edge pointer for an off-map destination
    if (run?.dest) {
      const [sx, sy] = at(run.dest.x, run.dest.y);
      if (sx < 0 || sy < 0 || sx > size || sy > size) {
        const ang = Math.atan2(sy - size / 2, sx - size / 2);
        const r = size / 2 - 6;
        ctx.fillStyle = '#ffd166';
        ctx.beginPath(); ctx.arc(size / 2 + Math.cos(ang) * r, size / 2 + Math.sin(ang) * r, 4, 0, Math.PI * 2); ctx.fill();
      }
    }
  });
  return <canvas ref={ref} class="minimap" style={{ width: `${size}px`, height: `${size}px` }} aria-label="Minimap" />;
}

function Party({ g }: { g: Game }) {
  const slots = abilitySlots(g);
  if (!slots.length) return null;
  return (
    <div class="hud-bl">
      {slots.map((s) => {
        const ch = g.party.find((c) => c.crewId === s.member.id && !c.despawn);
        const role = DATA.role[s.member.role];
        return (
          <div class={`crew-card ${s.reason ? 'off' : ''}`}>
            <div class="crew-top">
              <span class="role" style={{ color: role.color }}><Icon name={role.icon} size={14} /></span>
              <span class="nick">{s.member.nick}</span>
            </div>
            {ch && <Bar value={ch.isDown ? 0 : ch.hp} max={ch.maxHp} color={ch.isDown ? '#555' : '#4aa3ff'} h={4} label="Crew health" />}
            <div class="ability"><Key k={ABILITY_KEY_LABELS[s.slot]} /> {s.ability.name}
              {s.reason ? <span class="cd">{s.reason}</span> : <span class="ready">ready</span>}
            </div>
            {s.cd > 0 && <div class="cdbar" style={{ width: `${100 - (s.cd / s.ability.cooldown) * 100}%` }} />}
          </div>
        );
      })}
    </div>
  );
}

function CardView({ g }: { g: Game }) {
  const c = g.card;
  if (!c) return null;
  return (
    <div class={`hud-card ${c.danger >= 4 ? 'danger' : ''}`}>
      <div class="card-head">
        <span class="card-icon"><Icon name={c.icon} size={18} /></span>
        <span class="card-title">{c.title}</span>
        {c.danger > 0 && <Pips n={c.danger} color={c.danger >= 4 ? '#ff5d5d' : c.danger >= 3 ? '#ffb347' : '#ffd166'} />}
      </div>
      {c.desc && <div class="card-desc">{c.desc}</div>}
      {(c.payout || c.heat || c.witnesses !== null) && (
        <div class="card-meta">
          {c.payout && <span class="pay"><Icon name="cash" size={12} /> {c.payout}</span>}
          {c.heat && <span class="heat">{c.heat}</span>}
          {c.witnesses !== null && (
            <span class={c.witnesses.total > 0 ? 'wit on' : 'wit'}>
              <Icon name="eye" size={12} /> {c.witnesses.total} watching
              {c.witnesses.cops > 0 && <b class="cops"> · {c.witnesses.cops} cop{c.witnesses.cops > 1 ? 's' : ''}</b>}
            </span>
          )}
        </div>
      )}
      <div class="card-opts">
        {c.options.map((o) => (
          <div class={`opt ${o.blocked ? 'blocked' : ''}`}>
            <Key k={o.key === 'E' ? 'E' : o.key} />
            <span class="opt-label">{o.label}</span>
            {o.alarm && <span class="alarm" title="Trips an alarm">ALARM</span>}
            <span class="opt-detail">{o.blocked ?? o.detail}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Objective({ g }: { g: Game }) {
  const o = runObjective(g);
  const order = g.chopOrder;
  if (!o && !order && !g.wanted.hidden) return null;
  return (
    <div class="hud-br">
      {o && (
        <div class="objective">
          <div class="obj-title">{o.title}</div>
          <div class="obj-step">{o.step}</div>
          {o.timer > 0 && <div class="obj-timer"><Icon name="clock" size={12} /> {o.timer.toFixed(1)} s</div>}
          {o.progress >= 0 && <Bar value={o.progress} max={1} color="#ffd166" h={5} />}
        </div>
      )}
      {order && <div class="objective small"><Icon name="key" size={12} /> Chop order: {DATA.vehicle[order.model].name} → any chop shop (×{order.mult})</div>}
      {g.wanted.hidden && <div class="objective small"><Icon name="eye" size={12} /> Hidden — escape fills {DATA.heat.escape.hidingMult}× faster</div>}
    </div>
  );
}

/** Event toasts (rendered by the app above every screen and modal). */
export function Toasts({ g }: { g: Game }) {
  const now = g.realTime;
  const live = g.toasts.filter((t) => now - t.t < 4.5);
  return (
    <div class="toasts" aria-live="polite">
      {live.map((t) => <div key={t.id} class={`toast ${t.kind}`} style={{ opacity: Math.min(1, (4.5 - (now - t.t)) / 0.6) }}>{t.text}</div>)}
    </div>
  );
}

function Banner({ g }: { g: Game }) {
  const b = g.banners[g.banners.length - 1];
  if (!b) return null;
  const age = g.realTime - b.t;
  if (age > 3.6) return null;
  return (
    <div class="banner" style={{ opacity: Math.min(1, age * 4, (3.6 - age) / 0.5) }}>
      <div class="banner-title">{b.title}</div>
      {b.sub && <div class="banner-sub">{b.sub}</div>}
    </div>
  );
}
