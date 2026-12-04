// Menus (GDD B.17): Title, New Game, Save/Load (with export and import), Settings, Controls, Pause, City Map,
// Pinched / Lights Out and Crowned.
import { useEffect, useRef, useState } from 'preact/hooks';
import { DATA } from '../data';
import type { Career, Settings } from '../game/career';
import { capturedCount, tierDef } from '../game/career';
import { deleteSlot, exportText, importText, listSlots, persistent, SLOTS, type SlotInfo } from '../game/save';
import type { Setback } from '../systems/night';
import { MAP_PX } from '../render/minimap';
import { CATEGORY_COLOR, iconPath } from '../render/icons';
import { focusOf } from '../systems/encounters';
import { getawayCar } from '../systems/abilities';
import { Btn, Icon, Key, Panel, money } from './components';
import { game } from './state';

// ================================================================== title

export function TitleScreen({ latest, onContinue, onNew, onLoad, onSettings, onControls }: {
  latest: Career | null; onContinue: () => void; onNew: () => void; onLoad: () => void; onSettings: () => void; onControls: () => void;
}) {
  return (
    <Panel cls="title-panel">
      <div class="logo" aria-label="Gutter Crown">
        <span class="logo-crown"><Icon name="crown" size={44} color="#ffd166" /></span>
        <h1>GUTTER<span>CROWN</span></h1>
        <p class="tagline">Port Calder after dark. Take it one block at a time.</p>
      </div>
      <div class="menu">
        {latest && (
          <Btn primary autofocus onClick={onContinue}>
            Continue <span class="dim small">· {latest.gang.name}, {latest.resume ? `night ${latest.night} (in a safehouse)` : `before night ${latest.night}`}</span>
          </Btn>
        )}
        <Btn primary={!latest} autofocus={!latest} onClick={onNew}>New game</Btn>
        <Btn onClick={onLoad}>Load game</Btn>
        <Btn onClick={onSettings}>Settings</Btn>
        <Btn onClick={onControls}>Controls</Btn>
      </div>
      <p class="dim small center">Keyboard: arrows and Enter, <Key k="Esc" /> to go back. Saves stay in this browser.</p>
      {!persistent && <p class="warn small center">This browser is blocking storage: saves will last only until you close the tab. Export them from Load game.</p>}
    </Panel>
  );
}

// ================================================================== new game

const NAMES = ['The Nobodies', 'Gutter Kings', 'Night Shift', 'The Loose Change', 'Low Tide Crew', 'Back Alley Saints'];

export function NewGameScreen({ onStart, onBack }: { onStart: (o: { slot: number; seed: string; gangName: string; color: string }) => void; onBack: () => void }) {
  const slots = listSlots();
  const firstEmpty = slots.find((s) => !s.career && !s.error)?.slot ?? 0;
  const [name, setName] = useState(() => NAMES[Math.floor(Math.random() * NAMES.length)]);
  const [color, setColor] = useState(DATA.crew.gangColors[0]);
  const [seed, setSeed] = useState(DATA.districts.map.defaultSeed);
  const [slot, setSlot] = useState(firstEmpty);
  const taken = slots[slot]?.career;
  return (
    <Panel title="New game" onBack={onBack} cls="newgame">
      <label class="field block">Gang name
        <input value={name} maxLength={28} onInput={(e) => setName((e.target as HTMLInputElement).value)} />
      </label>
      <div class="field block">Gang colour
        <div class="row swatches">
          {DATA.crew.gangColors.map((c) => (
            <button class={`swatch ${color === c ? 'on' : ''}`} style={{ background: c }} aria-label={`Colour ${c}`} aria-pressed={color === c} onClick={() => setColor(c)} />
          ))}
        </div>
      </div>
      <label class="field block">City seed <span class="dim small">(the same seed builds the same Port Calder)</span>
        <div class="row">
          <input value={seed} maxLength={40} onInput={(e) => setSeed((e.target as HTMLInputElement).value)} />
          <Btn onClick={() => setSeed(`calder-${Math.floor(Math.random() * 1e6).toString(36)}`)}>Random</Btn>
        </div>
      </label>
      <div class="field block">Save slot
        <div class="row">
          {slots.map((s) => (
            <button class={`opt ${slot === s.slot ? 'on' : ''}`} aria-pressed={slot === s.slot} onClick={() => setSlot(s.slot)}>
              Slot {s.slot + 1} <span class="dim small">{s.career ? `${s.career.gang.name}, night ${s.career.night}` : s.error ? 'damaged' : 'empty'}</span>
            </button>
          ))}
        </div>
        {taken && <div class="warn small">Starting here overwrites {taken.gang.name} (night {taken.night}).</div>}
      </div>
      <div class="row">
        <Btn primary autofocus onClick={() => onStart({ slot, seed: seed.trim() || DATA.districts.map.defaultSeed, gangName: name, color })}>Start the first night</Btn>
      </div>
    </Panel>
  );
}

// ================================================================== save slots

function slotLine(s: SlotInfo): string {
  const c = s.career;
  if (!c) return s.error ? `Damaged: ${s.error}` : 'Empty';
  const when = new Date(c.savedAt).toLocaleString();
  return `${c.gang.name} · ${c.resume ? `night ${c.night}, in a safehouse` : `before night ${c.night}`} · ${tierDef(c).name} · ${money(c.player.banked)} banked · ${capturedCount(c)}/4 districts · ${when}`;
}

function download(name: string, text: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url; a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function SavesScreen({ onLoad, onBack }: { onLoad: (c: Career) => void; onBack: () => void }) {
  const [rev, setRev] = useState(0);
  const [msg, setMsg] = useState<{ text: string; bad: boolean } | null>(null);
  const [confirmDel, setConfirmDel] = useState<number | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const importSlot = useRef(0);
  const slots = listSlots();
  void rev;
  const pickFile = (slot: number) => { importSlot.current = slot; fileRef.current?.click(); };
  const onFile = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    const f = input.files?.[0];
    input.value = '';
    if (!f) return;
    try {
      const c = importText(await f.text(), importSlot.current);
      setMsg({ text: `Imported ${c.gang.name} (night ${c.night}) into slot ${importSlot.current + 1}.`, bad: false });
    } catch (err) { setMsg({ text: (err as Error).message, bad: true }); }
    setRev((n) => n + 1);
  };
  return (
    <Panel title="Load game" onBack={onBack} wide cls="saves">
      <div class="list">
        {slots.map((s) => (
          <div class="slot-row">
            <div class="grow"><b>Slot {s.slot + 1}</b> <span class={s.error ? 'warn small' : 'dim small'}>{slotLine(s)}</span></div>
            <div class="row">
              {s.career && <Btn primary onClick={() => onLoad(s.career!)}>Load</Btn>}
              {s.career && <Btn onClick={() => download(`gutter-crown-slot${s.slot + 1}-night${s.career!.night}.json`, exportText(s.career!))}>Export</Btn>}
              <Btn onClick={() => pickFile(s.slot)}>Import…</Btn>
              {(s.career || s.error) && (confirmDel === s.slot
                ? <><Btn cls="danger" onClick={() => { deleteSlot(s.slot); setConfirmDel(null); setRev((n) => n + 1); setMsg({ text: `Slot ${s.slot + 1} deleted.`, bad: false }); }}>Delete for good</Btn><Btn onClick={() => setConfirmDel(null)}>Keep</Btn></>
                : <Btn cls="danger" onClick={() => setConfirmDel(s.slot)}>Delete…</Btn>)}
            </div>
          </div>
        ))}
      </div>
      <input ref={fileRef} type="file" accept=".json,application/json" style={{ display: 'none' }} onChange={onFile} />
      {msg && <p class={msg.bad ? 'warn' : 'good'}>{msg.text}</p>}
      <p class="dim small">{SLOTS} slots. The game saves at every dawn; mid-night saves are made in a safehouse. Export writes a JSON file you can import on another browser.</p>
    </Panel>
  );
}

// ================================================================== settings

export function SettingsPanel({ settings, onChange, onBack }: { settings: Settings; onChange: (s: Settings) => void; onBack: () => void }) {
  const set = (patch: Partial<Settings>) => onChange({ ...settings, ...patch });
  const slider = (key: 'master' | 'music' | 'sfx', label: string) => (
    <label class="field slider">{label}
      <input type="range" min={0} max={100} step={5} value={Math.round(settings[key] * 100)} aria-label={label}
        onInput={(e) => set({ [key]: Number((e.target as HTMLInputElement).value) / 100 } as Partial<Settings>)} />
      <span class="dim">{Math.round(settings[key] * 100)}</span>
    </label>
  );
  const toggle = (key: 'shake' | 'reducedFlashing' | 'fps', label: string, hint: string) => (
    <button class={`opt toggle ${settings[key] ? 'on' : ''}`} role="switch" aria-checked={settings[key]} onClick={() => set({ [key]: !settings[key] } as Partial<Settings>)}>
      <span>{label}</span> <b>{settings[key] ? 'On' : 'Off'}</b> <span class="dim small">{hint}</span>
    </button>
  );
  return (
    <Panel title="Settings" onBack={onBack} cls="settings">
      {slider('master', 'Master volume')}
      {slider('music', 'Music')}
      {slider('sfx', 'Sound effects')}
      <div class="col">
        {toggle('shake', 'Screen shake', 'on impacts and crashes')}
        {toggle('reducedFlashing', 'Reduced flashing', 'steady police lights instead of strobing')}
        {toggle('fps', 'FPS meter', 'frame rate and frame time, top centre')}
      </div>
      <p class="dim small">Settings are saved in this browser. Sliders: focus with arrows or Tab, then ←/→.</p>
    </Panel>
  );
}

// ================================================================== controls

const CONTROLS: [string, string, string][] = [
  ['Move / drive', 'WASD or arrows', 'W/↑ throttle · S/↓ brake, reverse · A/D, ←/→ steer'],
  ['Sprint / handbrake', 'Shift (uses stamina)', 'Space'],
  ['Attack / fire', 'Space', '—'],
  ['Main approach / interact', 'E (or 1)', 'E (or 1)'],
  ['Other approaches', '2 / 3 / 4', '2 / 3 / 4'],
  ['Enter or exit a car', 'F (hotwire or carjack)', 'F'],
  ['Cycle weapon / reload', 'Q / R', '—'],
  ['Bandages or medkit / disguise kit', 'T / G', '—'],
  ['Crew abilities (party slots 1–3)', 'Z / X / C', 'Z / X / C'],
  ['Horn', '—', 'H'],
  ['City map / Crew & Stash', 'M / Tab', 'M / Tab'],
  ['Pause', 'Esc or P', 'Esc or P'],
];

export function ControlsPanel({ onBack, firstNight = false }: { onBack: () => void; firstNight?: boolean }) {
  return (
    <Panel title={firstNight ? 'Your first night' : 'Controls'} onBack={onBack} backLabel={firstNight ? 'Hit the streets' : 'Back'} wide cls="controls">
      {firstNight && (
        <ul class="tips">
          <li><b>Look for gold rings.</b> Walk up to a marked person, car or door to see its card: <Key k="E" /> takes the main approach, <Key k="2" />–<Key k="4" /> the others. Danger pips say how rough it gets.</li>
          <li><b>Cash you earn is carried</b> until you bank it at a safehouse (white square on the minimap) or dawn. Pinched: you lose all of it. Lights Out: half.</li>
          <li><b>Witnesses phone it in.</b> A phone ring over someone’s head means a call is coming: stop them, get out of sight, or expect stars.</li>
          <li><b>Losing the cops:</b> break line of sight and the escape meter fills; dumpsters and Blackout help. Your safehouse door clears your wanted level if no cop sees you go in.</li>
          <li><b>Hire a crew.</b> Recruits are <Icon name="star" size={13} color="#ffd166" /> markers; a bar will find you one. Crew abilities fire on <Key k="Z" /> <Key k="X" /> <Key k="C" />.</li>
          <li><b>The night ends at 05:00.</b> A safehouse lets you bank, rest, swap crew, save or call it a night early.</li>
        </ul>
      )}
      <table class="controls-table">
        <thead><tr><th>Action</th><th>On foot</th><th>In a car</th></tr></thead>
        <tbody>{CONTROLS.map(([a, f, c]) => <tr><td>{a}</td><td>{f}</td><td>{c}</td></tr>)}</tbody>
      </table>
      <p class="dim small">Keys follow physical positions, so AZERTY and QWERTZ keyboards use the same layout. Minigames show their own keys; <Key k="Esc" /> backs out of one (it counts as a fail).</p>
    </Panel>
  );
}

// ================================================================== pause

/** The pause menu on the street, or the menu of the day phase (day: saving first, no Crew & Stash). */
export function PauseMenu({ day = false, onResume, onMap, onCrew, onControls, onSettings, onQuit }: {
  day?: boolean; onResume: () => void; onMap: () => void; onCrew?: () => void; onControls: () => void; onSettings: () => void; onQuit: () => void;
}) {
  const [confirmQuit, setConfirmQuit] = useState(false);
  return (
    <Panel title={day ? 'Menu' : 'Paused'} onBack={onResume} backLabel={day ? 'Back' : 'Resume'} cls="pause">
      <div class="menu">
        <Btn primary autofocus onClick={onResume}>{day ? 'Back to the safehouse' : 'Resume'}</Btn>
        <Btn onClick={onMap}>City map{!day && <> <Key k="M" /></>}</Btn>
        {onCrew && <Btn onClick={onCrew}>Crew & Stash <Key k="Tab" /></Btn>}
        <Btn onClick={onControls}>Controls</Btn>
        <Btn onClick={onSettings}>Settings</Btn>
        {day ? <Btn onClick={onQuit}>Save and quit to title</Btn> : confirmQuit ? (
          <div class="col">
            <span class="warn small">Anything since your last save (dawn or a safehouse save) is lost.</span>
            <div class="row"><Btn cls="danger" onClick={onQuit}>Quit to title</Btn><Btn onClick={() => setConfirmQuit(false)}>Stay</Btn></div>
          </div>
        ) : <Btn onClick={() => setConfirmQuit(true)}>Quit to title…</Btn>}
      </div>
      {!day && <p class="dim small">Saving happens at dawn or at a safehouse door.</p>}
    </Panel>
  );
}

// ================================================================== city map

const SHOP_GLYPH: Record<string, [string, string]> = {
  armory: ['gun', '#ff8a5c'], hardware: ['key', '#c9a0ff'], clinic: ['heart', '#7dff9b'], outfitter: ['mask', '#ff7ad9'],
  chop_shop: ['car', '#ffd166'], paint_shop: ['car', '#5fd3ff'], bar: ['star', '#ffd166'],
};

export function CityMapModal({ onBack }: { onBack: () => void }) {
  const g = game();
  const ref = useRef<HTMLCanvasElement>(null);
  const W = Math.min(980, window.innerWidth - 120), H = Math.min(680, window.innerHeight - 260);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const city = g.city, c = g.career, T = city.T;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = W * dpr; cv.height = H * dpr;
    const ctx = cv.getContext('2d')!;
    const k = Math.min(W / (city.W * T), H / (city.H * T));
    const ox = (W - city.W * T * k) / 2, oy = (H - city.H * T * k) / 2;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#0b0d14'; ctx.fillRect(0, 0, W, H);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(g.mapImage, ox, oy, city.W * T * k, city.H * T * k);
    const at = (x: number, y: number): [number, number] => [ox + x * k, oy + y * k];
    // turf: tint each district by who runs it
    const owner = city.districts.map((d) => {
      const f = DATA.factions.factions.find((x) => x.district === d.id);
      if (!f) return null;
      return c.factions[f.id].defeated ? c.gang.color : f.color;
    });
    // one pixel per tile, scaled up without smoothing (no seams between tiles)
    const tint = document.createElement('canvas');
    tint.width = city.W; tint.height = city.H;
    const tg = tint.getContext('2d')!;
    for (let ty = 0; ty < city.H; ty++) for (let tx = 0; tx < city.W; tx++) {
      const col = owner[city.district[ty * city.W + tx]];
      if (!col) continue;
      tg.fillStyle = col;
      tg.fillRect(tx, ty, 1, 1);
    }
    ctx.globalAlpha = 0.18;
    ctx.drawImage(tint, ox, oy, city.W * T * k, city.H * T * k);
    ctx.globalAlpha = 1;
    // district labels at the centre of their tiles
    const sums = city.districts.map(() => ({ x: 0, y: 0, n: 0 }));
    for (let i = 0; i < city.district.length; i += 7) { const s = sums[city.district[i]]; s.x += i % city.W; s.y += Math.floor(i / city.W); s.n++; }
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    city.districts.forEach((d, i) => {
      const s = sums[i];
      if (!s.n) return;
      const [x, y] = at((s.x / s.n + 0.5) * T, (s.y / s.n + 0.5) * T);
      const f = DATA.factions.factions.find((x2) => x2.district === d.id);
      const fs = f ? c.factions[f.id] : null;
      const sub = !f ? 'neutral' : fs!.defeated ? `yours` : `${f.short} · ${Math.round(fs!.control)} %`;
      ctx.font = '700 15px system-ui, sans-serif';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,0.75)';
      ctx.strokeText(d.name.toUpperCase(), x, y - 8); ctx.fillStyle = '#f2f2f2'; ctx.fillText(d.name.toUpperCase(), x, y - 8);
      ctx.font = '600 12px system-ui, sans-serif';
      ctx.strokeText(sub, x, y + 9); ctx.fillStyle = fs?.defeated ? c.gang.color : f ? f.color : '#aab'; ctx.fillText(sub, x, y + 9);
    });
    const glyph = (name: string, x: number, y: number, color: string, size = 14) => {
      ctx.save(); ctx.translate(x - size / 2, y - size / 2); ctx.scale(size / 24, size / 24);
      ctx.fillStyle = 'rgba(0,0,0,0.65)'; ctx.beginPath(); ctx.arc(12, 12, 15, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = color; ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      ctx.stroke(iconPath(name)); ctx.restore();
    };
    for (const b of city.buildings) {
      const [x, y] = at(b.door.x, b.door.y);
      if (b.kind === 'safehouse') {
        const own = c.districts[city.districts[b.district].id]?.safehouse;
        ctx.fillStyle = own ? '#ffffff' : 'rgba(255,255,255,0)'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 1.5;
        ctx.fillRect(x - 4, y - 4, 8, 8); ctx.strokeRect(x - 4, y - 4, 8, 8);
      } else if (b.kind === 'hq' && b.faction) {
        const fs = c.factions[b.faction];
        if (fs && !fs.defeated) glyph('crown', x, y, DATA.faction[b.faction].color, 16);
      } else if (b.shop && SHOP_GLYPH[b.shop]) {
        const [n, col] = SHOP_GLYPH[b.shop];
        glyph(n, x, y, col, 12);
      }
    }
    if (g.mode === 'play' && g.player) {
      for (const e of g.encounters) {
        if (e.status !== 'idle' || e.fixed || (!e.noticed && e.pinged <= 0)) continue;
        const f = focusOf(e);
        const [x, y] = at(f.x, f.y);
        ctx.fillStyle = CATEGORY_COLOR[e.def.category] ?? '#fff';
        ctx.beginPath(); ctx.arc(x, y, 3.5, 0, Math.PI * 2); ctx.fill();
      }
      const gw = getawayCar(g);
      if (gw) { const [x, y] = at(gw.x, gw.y); glyph('car', x, y, '#8be36a', 12); }
      const gc = g.vehicles.find((v) => v.garage && !v.despawn && !v.wrecked);
      if (gc) { const [x, y] = at(gc.x, gc.y); glyph('car', x, y, '#ffffff', 12); }
      if (g.run?.dest) { const [x, y] = at(g.run.dest.x, g.run.dest.y); ctx.strokeStyle = '#ffd166'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 7, 0, Math.PI * 2); ctx.stroke(); }
      const p = g.player;
      const [px, py] = at(p.x, p.y);
      const a = p.vehicle ? p.vehicle.angle : p.facing;
      ctx.save(); ctx.translate(px, py); ctx.rotate(a);
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(9, 0); ctx.lineTo(-6, -6); ctx.lineTo(-3, 0); ctx.lineTo(-6, 6); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    void MAP_PX;
  }, []);
  return (
    <Panel title={<><Icon name="map" /> Port Calder</>} onBack={onBack} wide cls="citymap">
      <canvas ref={ref} style={{ width: `${W}px`, height: `${H}px` }} aria-label="City map" />
      <div class="legend small">
        <span><i class="lg-sq own" /> your safehouse</span><span><i class="lg-sq" /> safehouse (for sale or rival turf)</span>
        <span><Icon name="crown" size={13} color="#ffd166" /> rival HQ</span>
        {Object.entries(SHOP_GLYPH).map(([id, [n, col]]) => <span><Icon name={n} size={13} color={col} /> {DATA.shop[id]?.label ?? id}</span>)}
        <span><Icon name="car" size={13} color="#ffffff" /> garage car</span>
        <span class="dim">Coloured districts belong to a rival; your colour means captured.</span>
      </div>
    </Panel>
  );
}

// ================================================================== Pinched / Lights Out

export function SetbackModal({ setback: s, onContinue }: { setback: Setback; onContinue: () => void }) {
  const pinched = s.kind === 'pinched';
  return (
    <Panel title={pinched ? 'PINCHED' : 'LIGHTS OUT'} cls={`setback ${s.kind}`}>
      <p class="big">{pinched ? `Booked, fined and released from ${s.where} an hour later.` : `You wake up at ${s.where} an hour later, sore and lighter.`}</p>
      <div class="lines">
        <div class="line"><span>Carried cash lost</span><span class="neg">{money(-s.lost)}</span></div>
        {pinched && <div class="line"><span>Fine and fees from the bank</span><span class="neg">{money(-s.fee)}</span></div>}
        {pinched && s.heatRelief !== 0 && <div class="line"><span>District heat</span><span>{s.heatRelief > 0 ? '+' : ''}{s.heatRelief}</span></div>}
        {s.jailed.length > 0 && <div class="line"><span>Jailed ({DATA.heat.pinched.jailNights} nights, bail at a safehouse)</span><span class="warn">{s.jailed.join(', ')}</span></div>}
        {s.injured.length > 0 && <div class="line"><span>Injured</span><span class="warn">{s.injured.join(', ')}</span></div>}
      </div>
      <p class="dim small">{pinched ? 'Your wanted level is clear. The Lawyer on Retainer upgrade halves the fine and shortens jail time.' : `You come to with ${Math.round(DATA.heat.lightsOut.wakeHealthPct * 100)} % health and no stars.`}</p>
      <div class="row"><Btn primary autofocus onClick={onContinue}>Back on the street</Btn></div>
    </Panel>
  );
}

// ================================================================== Crowned

export function CrownedModal({ onContinue }: { onContinue: () => void }) {
  const c = game().career;
  return (
    <Panel title="CROWNED" cls="crowned">
      <div class="logo small"><Icon name="crown" size={56} color="#ffd166" /></div>
      <p class="big center">Every rival has fallen. Port Calder answers to {c.gang.name}.</p>
      <div class="lines">
        <div class="line"><span>Nights</span><span>{c.night}</span></div>
        <div class="line"><span>Earned</span><span>{money(c.stats.earned)}</span></div>
        <div class="line"><span>Bosses beaten</span><span>{c.stats.bossesBeaten}</span></div>
        <div class="line"><span>Cars stolen</span><span>{c.stats.carsStolen}</span></div>
        <div class="line"><span>Biggest score</span><span>{money(c.stats.biggestScore)}</span></div>
      </div>
      <p class="dim small center">Free play continues. The police take a kingpin seriously: their strength is ×{DATA.factions.rules.kingpinPoliceMult} from now on.</p>
      <div class="row center"><Btn primary autofocus onClick={onContinue}>Keep the crown</Btn></div>
    </Panel>
  );
}
