// Night Report (GDD B.16): street takings, rackets, tribute, hustles, wages, crew news (XP, level-ups, injuries,
// jail), walkouts, heat per district, faction control, attribute points to spend and three headlines.
import { ATTRS, DATA } from '../data';
import type { NightReport, ReportLine } from '../systems/report';
import { spendPoint } from '../systems/safehouse';
import { Btn, Icon, Panel, money } from './components';
import { bump, game, useUi } from './state';

/** Group repeated street lines ("Lifted a wallet" ×4). */
function grouped(lines: ReportLine[]): { label: string; amount: number; n: number }[] {
  const out = new Map<string, { label: string; amount: number; n: number }>();
  for (const l of lines) {
    const e = out.get(l.label) ?? { label: l.label, amount: 0, n: 0 };
    e.amount += l.amount; e.n++;
    out.set(l.label, e);
  }
  return [...out.values()].sort((a, b) => b.amount - a.amount);
}

function Lines({ lines, empty }: { lines: ReportLine[]; empty: string }) {
  if (!lines.length) return <div class="dim small">{empty}</div>;
  return (
    <div class="lines">
      {lines.map((l) => (
        <div class="line">
          <span>{l.label}{l.note && <span class={l.note === 'UNPAID' || l.note.startsWith('hit') ? 'warn' : 'dim'}> · {l.note}</span>}</span>
          <span class={l.amount < 0 ? 'neg' : l.amount > 0 ? 'pos' : 'dim'}>{l.amount === 0 ? '—' : money(l.amount)}</span>
        </div>
      ))}
    </div>
  );
}

export function ReportScreen({ report: r, reason, onContinue }: { report: NightReport; reason: string; onContinue: () => void }) {
  useUi();
  const c = game().career;
  const street = grouped(r.scores);
  const gross = street.reduce((s, l) => s + l.amount, 0);
  const other = [...r.rackets, ...r.tribute, ...r.hustles].reduce((s, l) => s + l.amount, 0);
  const kept = Math.max(0, r.totals.income - other);
  return (
    <Panel title={<><Icon name="clock" /> Night {r.night} report</>} wide cls="report">
      <div class="report-sub dim">{reason === 'safehouse' ? 'You called it a night early.' : 'Dawn breaks over Port Calder.'}</div>
      <div class="headlines" aria-label="Headlines">
        {r.headlines.map((h) => <div class="headline"><Icon name="map" size={14} /> {h}</div>)}
      </div>
      <div class="report-grid">
        <section class="section">
          <h3>Money</h3>
          <div class="sub dim small">On the street</div>
          {street.length ? (
            <div class="lines">
              {street.map((l) => <div class="line"><span>{l.label}{l.n > 1 && <span class="dim"> ×{l.n}</span>}</span><span class="pos">{money(l.amount)}</span></div>)}
            </div>
          ) : <div class="dim small">No scores tonight.</div>}
          <div class="line total"><span>Brought home{gross > kept ? <span class="dim"> (the rest was spent or lost)</span> : ''}</span><span>{money(kept)}</span></div>
          <div class="sub dim small">Rackets, tribute and hustles</div>
          <Lines lines={[...r.rackets, ...r.tribute, ...r.hustles]} empty="Nothing yet: take rackets, capture districts or leave crew hustling." />
          <div class="sub dim small">Wages</div>
          <Lines lines={r.wages} empty="No crew on the payroll." />
          <div class="line total"><span>Income</span><span class="pos">{money(r.totals.income)}</span></div>
          <div class="line total"><span>Wages</span><span class="neg">{money(-r.totals.wages)}</span></div>
          <div class="line total big"><span>Net</span><span class={r.totals.net >= 0 ? 'pos' : 'neg'}>{money(r.totals.net)}</span></div>
          <div class="line"><span>In the bank</span><span>{money(r.totals.banked)}</span></div>
        </section>
        <section class="section">
          <h3>Crew</h3>
          {r.crew.length === 0 && r.walkouts.length === 0 ? <div class="dim small">No crew yet.</div> : (
            <div class="lines">
              {r.crew.map((m) => <div class="line col"><b>{m.name}</b><span class="dim small">{m.notes.length ? m.notes.join(' · ') : 'quiet night'}</span></div>)}
              {r.walkouts.map((w) => <div class="line warn">{w}</div>)}
            </div>
          )}
          <h3>Heat</h3>
          <div class="lines">
            {r.heat.map((h) => (
              <div class="line"><span>{h.district}</span><span class={h.after > h.before ? 'warn' : 'dim'}>{h.before} → {h.after}</span></div>
            ))}
          </div>
          <h3>Rivals</h3>
          <div class="lines">
            {r.factions.map((f) => (
              <div class="line"><span>{f.name}</span><span class="dim small">{f.note === 'yours' ? 'yours' : `control ${f.control} % · aggression ${f.aggression}${f.note ? ` · ${f.note}` : ''}`}</span></div>
            ))}
          </div>
        </section>
      </div>
      {c.player.points > 0 && (
        <section class="section points">
          <h3><Icon name="star" color="#ffd166" /> {c.player.points} attribute point{c.player.points > 1 ? 's' : ''} to spend</h3>
          <div class="row wrap">
            {ATTRS.map((a) => {
              const def = DATA.progression.attributes.find((x) => x.id === a)!;
              const v = c.player.attrs[a];
              const max = v >= DATA.progression.attributeMax;
              return (
                <Btn disabled={max} title={def.effect} onClick={() => {
                  spendPoint(c, a); bump();
                  // the buttons go away with the last point: hand focus to Continue
                  if (c.player.points === 0) setTimeout(() => document.querySelector<HTMLElement>('.report .day-foot button')?.focus(), 0);
                }}>
                  + {def.name} <span class="dim">{v}{max ? ' (max)' : ` → ${v + 1}`}</span>
                </Btn>
              );
            })}
          </div>
          <div class="dim small">{DATA.progression.attributes.map((x) => `${x.name}: ${x.effect}`).join(' · ')}</div>
        </section>
      )}
      <div class="day-foot">
        <Btn primary autofocus onClick={onContinue}>Continue to the safehouse</Btn>
      </div>
    </Panel>
  );
}
