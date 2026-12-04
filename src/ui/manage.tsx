// Management screens (GDD B.12, B.14, B.16, B.17): the safehouse visited mid-night, the day phase, the Crew &
// Stash overview (Tab), shops and recruit offers. The rules live in systems/safehouse.ts and systems/economy.ts.
import { useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { ATTRS, DATA } from '../data';
import type { Building } from '../world/city';
import type { CrewMember } from '../game/career';
import { crewCapacity, crewLevel, crewMaxHp, crewWage, partyMembers, partySize, playerMaxHp, tierDef, tierIndex, upgrade } from '../game/career';
import {
  bail, bailCost, buyUpgrade, dismiss, equip, garageCandidate, giveWeapon, midNightSnapshot, partyBlocked, refreshLooks,
  renameMember, setAssignment, setGang, setLook, storeInGarage, toggleParty, upgradeBlocked, wearOutfit, type Assignment,
} from '../systems/safehouse';
import { buy, buyBlocked, clinicHeal, clinicPrice, crewRoom, hire, itemPrice, wallet } from '../systems/economy';
import { bankCarried, endNightBy, injure, restInSafehouse } from '../systems/night';
import { districtTier } from '../systems/heat';
import { abilitySlots, ABILITY_KEY_LABELS } from '../systems/abilities';
import { refreshParty } from '../ai/crew';
import { saveCareer } from '../game/save';
import { fmtClock } from '../core/math';
import { Bar, Btn, Icon, Key, Panel, money, type TabDef } from './components';
import { bump, closeModal, game, useUi } from './state';

/** Where a management screen is open: in a safehouse mid-night, in the day phase, or on the street (Tab). */
export type Where = 'safehouse' | 'day' | 'field';

/** Run a career change, then refresh the screens that show it. */
function act(fn: () => unknown) { fn(); bump(); }

/** Mid-night party changes take effect on the street at once. */
function syncStreet(where: Where) {
  const g = game();
  if (where === 'safehouse') { refreshParty(g, (id) => injure(g, id)); refreshLooks(g); }
}

function Wallet() {
  const g = game();
  return (
    <span class="wallet">
      <Icon name="cash" size={14} /> {money(wallet(g))}
      {g.log.carried > 0 && <span class="dim"> ({money(g.log.carried)} carried + {money(g.career.player.banked)} banked)</span>}
    </span>
  );
}

function Section({ title, children, aside }: { title: string; children: ComponentChildren; aside?: ComponentChildren }) {
  return (
    <section class="section">
      <div class="section-head"><h3>{title}</h3>{aside}</div>
      {children}
    </section>
  );
}

// ================================================================== safehouse (mid-night)

type ShTab = 'home' | 'crew' | 'stash' | 'upgrades' | 'turf';
const SH_TABS: TabDef<ShTab>[] = [
  { id: 'home', label: 'Safehouse' }, { id: 'crew', label: 'Crew' }, { id: 'stash', label: 'Stash' },
  { id: 'upgrades', label: 'Upgrades' }, { id: 'turf', label: 'Turf' },
];

export function SafehouseModal({ building }: { building: Building }) {
  useUi();
  const g = game();
  const [tab, setTab] = useState<ShTab>('home');
  return (
    <Panel title={<><Icon name="home" /> Safehouse · {g.city.districts[building.district].name}</>} onBack={closeModal} backLabel="Leave"
      wide tabs={SH_TABS} tab={tab} onTab={setTab} cls="manage">
      <div class="manage-bar"><span><Icon name="clock" size={14} /> {fmtClock(g.minutes)}</span><Wallet /></div>
      {tab === 'home' && <HomeTab b={building} />}
      {tab === 'crew' && <CrewTab where="safehouse" />}
      {tab === 'stash' && <StashTab where="safehouse" />}
      {tab === 'upgrades' && <UpgradesTab />}
      {tab === 'turf' && <TurfTab />}
    </Panel>
  );
}

function HomeTab({ b }: { b: Building }) {
  const g = game(), c = g.career, p = g.player;
  const [confirmEnd, setConfirmEnd] = useState(false);
  const hurt = p.hp < p.maxHp || g.party.some((x) => !x.isDown && !x.despawn && x.hp < x.maxHp);
  const gc = garageCandidate(g, b);
  const save = () => {
    const ok = saveCareer(midNightSnapshot(g, b));
    g.toast(ok ? `Saved in slot ${c.slot + 1}: resumes here at ${fmtClock(g.minutes)}.` : 'Could not save — browser storage is full or blocked.', ok ? 'good' : 'bad');
  };
  return (
    <div class="home-tab">
      <div class="action-grid">
        <ActionCard icon="cash" title="Bank your cash" desc={g.log.carried > 0 ? `Put ${money(g.log.carried)} carried somewhere safe.` : 'Nothing carried right now.'}>
          <Btn primary disabled={g.log.carried <= 0} onClick={() => act(() => bankCarried(g))}>Bank {money(g.log.carried)}</Btn>
        </ActionCard>
        <ActionCard icon="heart" title="Rest" desc={`Heal yourself and your party to full. One game hour passes. Health ${Math.round(p.hp)}/${p.maxHp}.`}>
          <Btn disabled={!hurt} onClick={() => act(() => restInSafehouse(g))}>{hurt ? 'Rest one hour' : 'Everyone is fine'}</Btn>
        </ActionCard>
        <ActionCard icon="car" title="Garage" desc={c.garage ? `Stored: ${DATA.vehicle[c.garage.model]?.name ?? c.garage.model}. It waits outside at the start of each night.` : upgrade(c, 'garage') ? 'Empty.' : 'Buy the Garage upgrade to keep a car.'}>
          <Btn disabled={!gc.car} title={gc.reason ?? undefined} onClick={() => act(() => storeInGarage(g, b))}>
            {gc.car ? `Keep the ${gc.car.def.name}` : gc.reason ?? 'No car'}
          </Btn>
        </ActionCard>
        <ActionCard icon="lock" title="Save" desc="Save here. Loading resumes in this safehouse at this time with the cash you carry.">
          <Btn onClick={save}>Save to slot {c.slot + 1}</Btn>
        </ActionCard>
        <ActionCard icon="clock" title="Call it a night" desc="End the night now: carried cash is banked, then the Night Report.">
          {confirmEnd ? (
            <div class="row">
              <Btn primary autofocus onClick={() => endNightBy(g, 'safehouse')}>End the night</Btn>
              <Btn onClick={() => setConfirmEnd(false)}>Not yet</Btn>
            </div>
          ) : <Btn onClick={() => setConfirmEnd(true)}>Call it a night…</Btn>}
        </ActionCard>
      </div>
      <p class="dim small">Party swaps, assignments and bail are on the Crew tab; weapons and outfits on Stash. <Key k="Esc" /> leaves.</p>
    </div>
  );
}

function ActionCard({ icon, title, desc, children }: { icon: string; title: string; desc: string; children: ComponentChildren }) {
  return (
    <div class="action-card">
      <div class="action-head"><Icon name={icon} /> <b>{title}</b></div>
      <p class="dim small">{desc}</p>
      {children}
    </div>
  );
}

// ================================================================== day phase

type DayTab = 'crew' | 'stash' | 'upgrades' | 'turf';
const DAY_TABS: TabDef<DayTab>[] = [
  { id: 'crew', label: 'Crew' }, { id: 'stash', label: 'Stash' }, { id: 'upgrades', label: 'Upgrades' }, { id: 'turf', label: 'Turf' },
];

export function DayScreen({ onStart, onSave, onMenu }: { onStart: () => void; onSave: () => void; onMenu: () => void }) {
  useUi();
  const g = game(), c = g.career;
  const [tab, setTab] = useState<DayTab>('crew');
  const t = tierDef(c);
  const next = DATA.progression.tiers[t.tier + 1];
  return (
    <Panel title={<><Icon name="home" /> {c.gang.name} · before night {c.night}</>} wide tabs={DAY_TABS} tab={tab} onTab={setTab} cls="manage day" onBack={onMenu} backLabel="Menu">
      <div class="manage-bar">
        <span><Icon name="cash" size={14} /> {money(c.player.banked)} banked</span>
        <span><Icon name="star" size={14} /> {t.name} · rep {c.player.rep}{next ? ` / ${next.rep}` : ''}</span>
        <span><Icon name="fist" size={14} /> crew {c.crew.length}/{crewCapacity(c)} · party {partyMembers(c).length}/{partySize(c)}</span>
      </div>
      {tab === 'crew' && <CrewTab where="day" />}
      {tab === 'stash' && <StashTab where="day" />}
      {tab === 'upgrades' && <UpgradesTab />}
      {tab === 'turf' && <TurfTab />}
      <div class="day-foot">
        <Btn primary autofocus onClick={onStart}><Icon name="bolt" /> Hit the streets (night {c.night})</Btn>
        <Btn onClick={onSave}>Save</Btn>
      </div>
    </Panel>
  );
}

// ================================================================== Crew & Stash on the street (Tab)

type FieldTab = 'crew' | 'stash';
const FIELD_TABS: TabDef<FieldTab>[] = [{ id: 'crew', label: 'Crew' }, { id: 'stash', label: 'Stash' }];

export function CrewModal() {
  useUi();
  const [tab, setTab] = useState<FieldTab>('crew');
  return (
    <Panel title="Crew & Stash" onBack={closeModal} wide tabs={FIELD_TABS} tab={tab} onTab={setTab} cls="manage">
      <div class="manage-bar"><Wallet /></div>
      {tab === 'crew' && <CrewTab where="field" />}
      {tab === 'stash' && <StashTab where="field" />}
    </Panel>
  );
}

// ================================================================== crew

function CrewTab({ where }: { where: Where }) {
  const g = game(), c = g.career;
  const [sel, setSel] = useState<string | null>(null);
  const m = c.crew.find((x) => x.id === sel) ?? c.crew[0] ?? null;
  const atHome = where !== 'field';
  return (
    <div class="crew-tab">
      <GangEditor enabled={atHome} where={where} />
      <div class="dim small">
        Crew {c.crew.length}/{crewCapacity(c)} (bunks) · party {partyMembers(c).length}/{partySize(c)} at {tierDef(c).name}
        {!atHome && ' · party, assignments, bail and looks change at a safehouse'}
      </div>
      {c.crew.length === 0 ? (
        <p class="empty">No crew yet. Recruits show up on the street as <Icon name="star" size={14} color="#ffd166" /> markers, or pay to ask around at a bar.</p>
      ) : (
        <div class="split">
          <div class="roster" role="listbox" aria-label="Crew">
            {c.crew.map((x) => <MemberRow m={x} on={x === m} onClick={() => setSel(x.id)} />)}
          </div>
          {m && <MemberDetail key={m.id} m={m} where={where} />}
        </div>
      )}
    </div>
  );
}

function statusText(m: CrewMember): string {
  if (m.status === 'injured') return `injured · ${m.nights} night${m.nights > 1 ? 's' : ''}`;
  if (m.status === 'jailed') return `jailed · ${m.nights} night${m.nights > 1 ? 's' : ''}`;
  return 'ready';
}

function MemberRow({ m, on, onClick }: { m: CrewMember; on: boolean; onClick: () => void }) {
  const c = game().career;
  const role = DATA.role[m.role];
  const inParty = partyMembers(c).some((x) => x.id === m.id);
  return (
    <button class={`member-row ${on ? 'on' : ''}`} role="option" aria-selected={on} onClick={onClick}>
      <span class="role-dot" style={{ background: role.color }}><Icon name={role.icon} size={14} color="#111" /></span>
      <span class="member-name">{m.name} <span class="dim">“{m.nick}”</span></span>
      <span class="dim small">{role.name} · Lv {crewLevel(m)}</span>
      <span class={`chip ${m.status}`}>{inParty ? 'party' : statusText(m)}</span>
    </button>
  );
}

function nextLevelXp(m: CrewMember): number | null {
  const lv = crewLevel(m);
  return DATA.crew.levels[lv]?.xp ?? null;
}

function MemberDetail({ m, where }: { m: CrewMember; where: Where }) {
  const g = game(), c = g.career;
  const role = DATA.role[m.role];
  const atHome = where !== 'field';
  const inParty = c.party.includes(m.id);
  const blocked = partyBlocked(c, m);
  const [name, setName] = useState(m.name);
  const [nick, setNick] = useState(m.nick);
  const [confirmDismiss, setConfirmDismiss] = useState(false);
  const nx = nextLevelXp(m);
  const slot = where === 'day' ? -1 : abilitySlots(g).find((s) => s.member.id === m.id)?.slot ?? -1;
  const weapons = ['fists', ...c.player.weapons.filter((w) => w !== 'fists')];
  return (
    <div class="member-detail">
      <div class="member-head">
        <span class="role-dot big" style={{ background: role.color }}><Icon name={role.icon} size={20} color="#111" /></span>
        <div>
          <h3>{m.name} “{m.nick}”</h3>
          <div class="dim small">{role.name} · level {crewLevel(m)} · {statusText(m)} · wage {money(crewWage(m))}/night · {crewMaxHp(m)} HP</div>
        </div>
      </div>
      <p class="small"><b>Passive:</b> {role.passive}</p>
      <p class="small"><b>Ability{slot >= 0 ? <> (<Key k={ABILITY_KEY_LABELS[slot]} />)</> : ''}:</b> {role.ability.name} — {role.ability.desc} ({role.ability.cooldown} s)</p>
      <div class="kv-grid">
        <span>XP</span><span>{m.xp}{nx !== null ? ` / ${nx}` : ' (max level)'}</span>
        <span>Loyalty</span><span class="bar-cell"><Bar value={m.loyalty} max={100} color={m.loyalty < 30 ? '#ff5d5d' : m.loyalty < 50 ? '#ffd166' : '#7dff9b'} label="Loyalty" /> {Math.round(m.loyalty)}</span>
        {ATTRS.map((a) => <><span>{DATA.progression.attributes.find((x) => x.id === a)?.name}</span><span class="bar-cell"><Bar value={m.attrs[a]} max={10} color="#5fd3ff" label={a} /> {m.attrs[a]}</span></>)}
      </div>
      <div class="traits">
        {m.traits.map((t) => <span class="trait" title={DATA.trait[t]?.effect}><b>{DATA.trait[t]?.name ?? t}</b> <span class="dim">{DATA.trait[t]?.effect}</span></span>)}
      </div>
      {m.loyalty < DATA.crew.loyalty.leaveBelow + 10 && <p class="warn small">Loyalty is low — below {DATA.crew.loyalty.leaveBelow} at dawn they walk out. Pay wages, rest and big scores raise it.</p>}

      {atHome && (
        <>
          <Section title="Tonight">
            <div class="row wrap">
              {inParty
                ? <Btn onClick={() => act(() => { toggleParty(c, m.id); syncStreet(where); })}>Leave at home</Btn>
                : <Btn primary disabled={!!blocked} title={blocked ?? undefined} onClick={() => act(() => { toggleParty(c, m.id); syncStreet(where); })}>{blocked ?? 'Take in the party'}</Btn>}
              {m.status === 'jailed' && (
                <Btn disabled={wallet(g) < bailCost(c, m)} onClick={() => act(() => bail(g, m.id))}>Bail {money(bailCost(c, m))}</Btn>
              )}
            </div>
            {!inParty && (
              <>
                <div class="dim small">At home they:</div>
                <div class="row wrap">
                  {DATA.crew.assignments.map((a) => (
                    <button class={`opt ${m.assignment === a.id ? 'on' : ''}`} title={a.desc} aria-pressed={m.assignment === a.id}
                      onClick={() => act(() => setAssignment(c, m.id, a.id as Assignment))}>{a.name}</button>
                  ))}
                </div>
                <div class="dim small">{DATA.crew.assignments.find((a) => a.id === m.assignment)?.desc}</div>
              </>
            )}
          </Section>
          <Section title="Weapon">
            <div class="row wrap">
              {weapons.map((w) => (
                <button class={`opt ${m.weapon === w ? 'on' : ''}`} aria-pressed={m.weapon === w}
                  onClick={() => act(() => { giveWeapon(c, m.id, w); syncStreet(where); })}>{DATA.weapon[w].name}</button>
              ))}
            </div>
            <div class="dim small">Crew can carry any weapon type you own. Their guns don’t use your ammo.</div>
          </Section>
          <Section title="Look">
            <div class="row wrap">
              <label class="field">Name <input value={name} maxLength={24} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
              <label class="field">Nickname <input value={nick} maxLength={16} onInput={(e) => setNick((e.target as HTMLInputElement).value)} /></label>
              <Btn onClick={() => act(() => { renameMember(c, m.id, name, nick); syncStreet(where); })}>Rename</Btn>
            </div>
            <div class="row wrap swatches" aria-label="Jacket colour">
              {DATA.crew.appearance.jackets.map((j) => (
                <button class={`swatch ${m.look.jacket === j ? 'on' : ''}`} style={{ background: j }} aria-label={`Jacket ${j}`} aria-pressed={m.look.jacket === j}
                  onClick={() => act(() => { setLook(c, m.id, { jacket: j }); syncStreet(where); })} />
              ))}
            </div>
            <div class="row wrap">
              {DATA.crew.appearance.hats.map((h) => (
                <button class={`opt ${m.look.hat === h ? 'on' : ''}`} aria-pressed={m.look.hat === h}
                  onClick={() => act(() => { setLook(c, m.id, { hat: h }); syncStreet(where); })}>{h === 'none' ? 'No hat' : h}</button>
              ))}
            </div>
          </Section>
          <div class="row">
            {confirmDismiss ? (
              <>
                <span class="warn small">Let {m.nick} go for good?</span>
                <Btn onClick={() => act(() => { dismiss(g, m.id); syncStreet(where); })}>Yes, let go</Btn>
                <Btn onClick={() => setConfirmDismiss(false)}>Keep</Btn>
              </>
            ) : <Btn cls="danger" onClick={() => setConfirmDismiss(true)}>Let go…</Btn>}
          </div>
        </>
      )}
    </div>
  );
}

function GangEditor({ enabled, where }: { enabled: boolean; where: Where }) {
  const c = game().career;
  const [name, setName] = useState(c.gang.name);
  if (!enabled) return <div class="gang-line"><span class="swatch small" style={{ background: c.gang.color }} /> <b>{c.gang.name}</b></div>;
  return (
    <div class="gang-line">
      <label class="field">Gang <input value={name} maxLength={28} onInput={(e) => setName((e.target as HTMLInputElement).value)} /></label>
      <Btn onClick={() => act(() => { setGang(c, name, c.gang.color); syncStreet(where); })}>Rename</Btn>
      <span class="row swatches" aria-label="Gang colour">
        {DATA.crew.gangColors.map((col) => (
          <button class={`swatch ${c.gang.color === col ? 'on' : ''}`} style={{ background: col }} aria-label={`Gang colour ${col}`} aria-pressed={c.gang.color === col}
            onClick={() => act(() => { setGang(c, c.gang.name, col); syncStreet(where); })} />
        ))}
      </span>
    </div>
  );
}

// ================================================================== stash

function StashTab({ where }: { where: Where }) {
  const g = game(), c = g.career;
  const live = where !== 'day';
  const hp = live ? Math.round(g.player.hp) : c.player.hp;
  const maxHp = live ? g.player.maxHp : playerMaxHp(c);
  const armor = live ? Math.round(g.player.armor) : c.player.armor;
  const t = tierDef(c);
  const next = DATA.progression.tiers[t.tier + 1];
  const items = Object.entries(c.player.items).filter(([, n]) => n > 0);
  return (
    <div class="stash-tab">
      <Section title="You">
        <div class="kv-grid">
          <span>Health</span><span class="bar-cell"><Bar value={hp} max={maxHp} color="#ff6b6b" label="Health" /> {hp}/{maxHp}</span>
          <span>Armor</span><span class="bar-cell"><Bar value={armor} max={70} color="#5fd3ff" label="Armor" /> {armor}</span>
          <span>Rep</span><span class="bar-cell"><Bar value={next ? c.player.rep - t.rep : 1} max={next ? next.rep - t.rep : 1} color="#ffd166" label="Rep" /> {c.player.rep} · {t.name}{next ? ` → ${next.name} at ${next.rep}` : ''}</span>
          {ATTRS.map((a) => {
            const def = DATA.progression.attributes.find((x) => x.id === a)!;
            return <><span>{def.name}</span><span class="bar-cell" title={def.effect}><Bar value={c.player.attrs[a]} max={DATA.progression.attributeMax} color="#b9a3ff" label={def.name} /> {c.player.attrs[a]}</span></>;
          })}
        </div>
        {c.player.points > 0 && <p class="good small">{c.player.points} unspent attribute point{c.player.points > 1 ? 's' : ''}: spend them in the Night Report at dawn.</p>}
      </Section>
      <Section title="Weapons">
        <div class="list">
          {c.player.weapons.map((id) => {
            const w = DATA.weapon[id];
            const reserve = w.ammo ? c.player.ammo[w.ammo] ?? 0 : 0;
            const loaded = live && g.player.weapon === id ? g.player.mag : 0;
            const on = (live ? g.player.weapon : c.player.equipped) === id;
            return (
              <div class="list-row">
                <span><b>{w.name}</b> <span class="dim small">{w.type} · {w.damage} dmg{w.ammo ? ` · ${loaded ? `${loaded} loaded + ` : ''}${reserve} rounds` : ''}</span></span>
                <Btn disabled={on} onClick={() => act(() => equip(g, live, id))}>{on ? 'Equipped' : 'Equip'}</Btn>
              </div>
            );
          })}
        </div>
      </Section>
      <Section title="Outfits">
        <div class="list">
          {c.player.outfits.map((id) => {
            const o = DATA.item[id];
            const on = c.player.outfit === id;
            return (
              <div class="list-row">
                <span><span class="swatch small" style={{ background: o.colors?.[0] ?? '#555' }} /> <b>{o.name}</b> <span class="dim small">{o.effect}</span></span>
                <Btn disabled={on || where === 'field'} title={where === 'field' ? 'Change clothes at a safehouse' : undefined} onClick={() => act(() => wearOutfit(g, live, id))}>{on ? 'Wearing' : 'Wear'}</Btn>
              </div>
            );
          })}
        </div>
      </Section>
      <Section title="Items">
        {items.length === 0 ? <p class="dim small">Nothing in your pockets.</p> : (
          <div class="list">
            {items.map(([id, n]) => (
              <div class="list-row">
                <span><b>{DATA.item[id]?.name ?? id}</b> ×{n} <span class="dim small">{DATA.item[id]?.effect}</span></span>
              </div>
            ))}
          </div>
        )}
        <p class="dim small">Use bandages or a medkit with <Key k="T" />, a disguise kit with <Key k="G" />. Tools work on their own when an approach needs them.</p>
      </Section>
      {upgrade(c, 'garage') && (
        <Section title="Garage">
          <p class="small">{c.garage ? `${DATA.vehicle[c.garage.model]?.name ?? c.garage.model} · ${Math.round((c.garage.hp / (DATA.vehicle[c.garage.model]?.hp ?? 100)) * 100)} % condition` : 'Empty — park a car by a safehouse door and keep it from the Safehouse tab.'}</p>
        </Section>
      )}
    </div>
  );
}

// ================================================================== upgrades

function UpgradesTab() {
  const g = game(), c = g.career;
  return (
    <div class="list">
      {DATA.progression.upgrades.map((u) => {
        const owned = c.upgrades.includes(u.id);
        const blocked = upgradeBlocked(g, u.id);
        return (
          <div class={`list-row ${owned ? 'owned' : ''}`}>
            <span>
              <b>{u.name}</b> <span class="dim small">{u.effect}</span>
              {u.requires && !owned && <span class="dim small"> · needs {DATA.upgrade[u.requires].name}</span>}
            </span>
            {owned ? <span class="chip ready">owned</span>
              : <Btn disabled={!!blocked} title={blocked ?? undefined} onClick={() => act(() => buyUpgrade(g, u.id))}>{blocked && blocked !== 'Not enough cash' ? blocked : `Buy ${money(u.cost)}`}</Btn>}
          </div>
        );
      })}
    </div>
  );
}

// ================================================================== turf

function TurfTab() {
  const g = game(), c = g.career;
  const R = DATA.factions.rules;
  return (
    <div class="turf-tab">
      <Section title="Rival factions">
        <div class="list">
          {DATA.factions.factions.map((f) => {
            const s = c.factions[f.id];
            const d = DATA.district[f.district];
            return (
              <div class="faction-row">
                <span class="swatch" style={{ background: s.defeated ? c.gang.color : f.color }} />
                <div class="grow">
                  <div><b>{f.name}</b> <span class="dim small">· {d.name}{s.defeated ? ' · yours' : ` · boss ${f.boss.name}`}</span></div>
                  {s.defeated ? (
                    <div class="small good">Captured: {f.perk.desc}. Tribute {money(f.tribute)}/night.</div>
                  ) : (
                    <>
                      <div class="bar-cell small"><span class="lbl">Control</span> <Bar value={s.control} max={100} color={f.color} label={`${f.short} control`} /> {Math.round(s.control)} %
                        {s.control <= R.showdownAt ? <b class="warn"> · showdown: their HQ is open</b> : <span class="dim"> · showdown at {R.showdownAt} %</span>}</div>
                      <div class="bar-cell small"><span class="lbl">Aggression</span> <Bar value={s.aggression} max={100} color="#ff6b3d" label={`${f.short} aggression`} /> {Math.round(s.aggression)}
                        <span class="dim"> · {s.aggression >= R.aggression.hostileAt ? 'attack on sight' : s.aggression >= R.aggression.ambushAt ? 'ambushes' : s.aggression >= R.aggression.racketHitAt ? 'hitting rackets' : 'watching'}</span></div>
                      <div class="dim small">Take it: {f.perk.desc}; tribute {money(f.tribute)}/night.</div>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </Section>
      <Section title="Districts">
        <div class="list">
          {DATA.districts.districts.map((d) => {
            const s = c.districts[d.id];
            const tier = districtTier(s.heat);
            return (
              <div class="list-row">
                <span><b>{d.name}</b> <span class="dim small">{d.styleLabel} · {s.safehouse ? 'your safehouse' : d.safehouse.unlock === 'purchase' ? `safehouse for sale ${money(d.safehouse.cost ?? 0)} (${DATA.progression.tiers[d.safehouse.tier ?? 0].name})` : 'safehouse once captured'}</span></span>
                <span class="bar-cell small" title={tier.effects}><span class="lbl short">Heat</span> <Bar value={s.heat} max={100} color={s.heat >= 60 ? '#ff5d5d' : s.heat >= 30 ? '#ffd166' : '#7dff9b'} label={`${d.name} heat`} /> {Math.round(s.heat)} · {tier.name}</span>
              </div>
            );
          })}
        </div>
      </Section>
      <Section title="Rackets" aside={<span class="dim small">{c.rackets.length} paying</span>}>
        {c.rackets.length === 0 ? <p class="dim small">No rackets yet. Shake down shops and clubs to put them on the payroll.</p> : (
          <div class="list">
            {c.rackets.map((r) => (
              <div class="list-row"><span><b>{r.name}</b> <span class="dim small">{DATA.district[r.district]?.name} · since night {r.since}</span></span><span>{money(r.income[0])}–{money(r.income[1])}</span></div>
            ))}
          </div>
        )}
      </Section>
    </div>
  );
}

// ================================================================== shops

export function ShopModal({ building }: { building: Building }) {
  useUi();
  const g = game(), c = g.career;
  const shop = DATA.shop[building.shop ?? ''];
  if (!shop) return null;
  const tier = tierIndex(c.player.rep);
  return (
    <Panel title={<><Icon name="bag" /> {building.name}</>} onBack={closeModal} backLabel="Leave" cls="shop">
      <div class="manage-bar"><span class="dim">{shop.label}</span><Wallet /></div>
      {shop.id === 'clinic' && (
        <div class="list-row">
          <span><b>Full treatment</b> <span class="dim small">Health {Math.round(g.player.hp)}/{g.player.maxHp}{upgrade(c, 'med_bay') ? ' · Med Bay discount' : ''}</span></span>
          <Btn primary disabled={g.player.hp >= g.player.maxHp || wallet(g) < clinicPrice(g)} onClick={() => act(() => clinicHeal(g))}>
            {g.player.hp >= g.player.maxHp ? 'You’re fine' : `Heal ${money(clinicPrice(g))}`}
          </Btn>
        </div>
      )}
      <div class="list">
        {shop.stock.map((id) => {
          const w = DATA.weapon[id], it = DATA.item[id];
          const blocked = buyBlocked(g, id);
          const needTier = (w?.tier ?? it?.tier ?? 0) > tier;
          const desc = w ? `${w.type} · ${w.damage} dmg${w.ammo ? ` · ${w.magazine}-round magazine` : ''}` : it?.effect ?? '';
          const owned = it?.category === 'ammo' || it?.category === 'consumable' || it?.category === 'tool' ? c.player.items[id] ?? (it?.category === 'ammo' ? c.player.ammo[id] : 0) : 0;
          return (
            <div class={`list-row ${needTier ? 'locked' : ''}`}>
              <span>
                <b>{w?.name ?? it?.name ?? id}</b> <span class="dim small">{desc}</span>
                {owned ? <span class="dim small"> · have {owned}</span> : null}
              </span>
              <Btn disabled={!!blocked} title={blocked ?? undefined} onClick={() => act(() => buy(g, id))}>
                {blocked === 'Owned' || blocked === 'Already armored' || (blocked && blocked.startsWith('Needs')) ? blocked : money(itemPrice(g, id))}
              </Btn>
            </div>
          );
        })}
      </div>
      <p class="dim small">Prices drop 2 % per point of Charm. Cash comes from what you carry first, then the bank.</p>
    </Panel>
  );
}

// ================================================================== recruits

export function RecruitModal({ member: m, fee }: { member: CrewMember; fee: number }) {
  useUi();
  const g = game(), c = g.career;
  const role = DATA.role[m.role];
  const room = crewRoom(g);
  const afford = wallet(g) >= fee;
  const joinsNow = partyMembers(c).length < partySize(c);
  const hireNow = () => {
    if (!hire(g, m, fee)) { bump(); return; }
    if (joinsNow) {
      c.party.push(m.id);
      refreshParty(g, (id) => injure(g, id));
      // the recruit standing in the street becomes the crew member
      const actor = g.chars.find((x) => x.kind === 'actor' && x.archetype === 'recruit' && !x.despawn && Math.hypot(x.x - g.player.x, x.y - g.player.y) < 260);
      const mine = g.party.find((x) => x.crewId === m.id);
      if (actor && mine) { mine.x = actor.x; mine.y = actor.y; actor.despawn = true; }
      g.toast(`${m.nick} joins you tonight.`, 'good');
    } else g.toast(`${m.nick} will wait at the safehouse.`, 'info');
    closeModal();
  };
  const pass = () => { g.toast(`${m.nick} shrugs and walks off.`, 'info'); closeModal(); };
  return (
    <Panel title={<><Icon name="star" color="#ffd166" /> Recruit: {m.name} “{m.nick}”</>} onBack={pass} backLabel="Pass" cls="recruit">
      <div class="member-head">
        <span class="role-dot big" style={{ background: role.color }}><Icon name={role.icon} size={20} color="#111" /></span>
        <div>
          <h3>{role.name} · level {crewLevel(m)}</h3>
          <div class="dim small">Signing fee {money(fee)} · wage {money(crewWage(m))}/night · {crewMaxHp(m)} HP</div>
        </div>
      </div>
      <p class="small"><b>Passive:</b> {role.passive}</p>
      <p class="small"><b>Ability:</b> {role.ability.name} — {role.ability.desc} ({role.ability.cooldown} s)</p>
      <div class="kv-grid">
        {ATTRS.map((a) => <><span>{DATA.progression.attributes.find((x) => x.id === a)?.name}</span><span class="bar-cell"><Bar value={m.attrs[a]} max={10} color="#5fd3ff" label={a} /> {m.attrs[a]}</span></>)}
      </div>
      <div class="traits">{m.traits.map((t) => <span class="trait"><b>{DATA.trait[t]?.name}</b> <span class="dim">{DATA.trait[t]?.effect}</span></span>)}</div>
      <div class="row">
        <Btn primary autofocus disabled={!room || !afford} onClick={hireNow}>
          {!room ? `No bunk free (${c.crew.length}/${crewCapacity(c)})` : !afford ? `Need ${money(fee)}` : `Hire for ${money(fee)}`}
        </Btn>
        <Btn onClick={pass}>Pass</Btn>
      </div>
      <p class="dim small">{!room ? 'Buy Extra Bunks at a safehouse or let someone go to make room. ' : ''}{joinsNow ? 'There’s room in your party: they join you right away.' : 'Your party is full: they wait at the safehouse.'}</p>
    </Panel>
  );
}
