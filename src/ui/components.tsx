// Small shared UI pieces: icons, key caps, bars, stars, money, panels with keyboard navigation and tabs.
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { ICONS } from '../render/icons';
import { sfx } from './state';

export function Icon({ name, size = 18, color = 'currentColor', fill = false }: { name: string; size?: number; color?: string; fill?: boolean }) {
  return (
    <svg class="icon" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true"
      fill={fill ? color : 'none'} stroke={fill ? 'none' : color} stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
      <path d={ICONS[name] ?? ICONS.star} />
    </svg>
  );
}

export function Key({ k }: { k: string }) { return <kbd class="key">{k}</kbd>; }

export function Bar({ value, max, color, label, h = 8 }: { value: number; max: number; color: string; label?: string; h?: number }) {
  const pct = Math.max(0, Math.min(100, (value / Math.max(1, max)) * 100));
  return (
    <div class="bar" style={{ height: `${h}px` }} role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={Math.round(value)} aria-label={label}>
      <div class="bar-fill" style={{ width: `${pct}%`, background: color }} />
    </div>
  );
}

export function Stars({ n, max = 5 }: { n: number; max?: number }) {
  return (
    <span class="stars" aria-label={`Wanted ${n} of ${max}`}>
      {Array.from({ length: max }, (_, i) => <span class={i < n ? 'star on' : 'star'}>★</span>)}
    </span>
  );
}

export function Pips({ n, max = 5, color = '#ffd166' }: { n: number; max?: number; color?: string }) {
  return (
    <span class="pips" aria-label={`Danger ${n} of ${max}`}>
      {Array.from({ length: max }, (_, i) => <span class="pip" style={{ background: i < n ? color : 'rgba(255,255,255,0.12)' }} />)}
    </span>
  );
}

export const money = (n: number) => `${n < 0 ? '−' : ''}$${Math.abs(Math.round(n)).toLocaleString()}`;

const FOCUSABLE = 'button:not([disabled]), [tabindex="0"], input, select, textarea';

/** Open panels, innermost last: only the top one handles keys. */
const stack: object[] = [];

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'SELECT' || el.tagName === 'TEXTAREA');
};

export interface TabDef<T extends string> { id: T; label: string }

/**
 * A modal panel. Arrow keys move focus between its controls (Tab works too), Enter/Space activate, Esc calls
 * onBack (in a text field, Esc leaves the field first) and number keys 1–9 switch tabs. Keys are read at the
 * window, so they work even when focus has left the panel; only the topmost panel listens.
 */
export function Panel<T extends string = string>({ title, children, onBack, wide = false, cls = '', backLabel = 'Back', tabs, tab, onTab }: {
  title?: ComponentChildren; children: ComponentChildren; onBack?: () => void; wide?: boolean; cls?: string; backLabel?: string;
  tabs?: TabDef<T>[]; tab?: T; onTab?: (t: T) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const props = useRef({ onBack, tabs, onTab });
  props.current = { onBack, tabs, onTab };
  useEffect(() => {
    const me = {};
    stack.push(me);
    const el = ref.current;
    const first = el?.querySelector<HTMLElement>('[data-autofocus]') ?? el?.querySelector<HTMLElement>('.panel-body button:not([disabled])')
      ?? el?.querySelector<HTMLElement>('button:not([disabled])') ?? el;
    first?.focus();
    const h = (e: KeyboardEvent) => {
      const root = ref.current;
      if (!root || stack[stack.length - 1] !== me) return;
      const { onBack: back, tabs: tl, onTab: ot } = props.current;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (typing(e.target)) { (e.target as HTMLElement).blur(); root.focus(); return; }
        if (back) { sfx('ui_back'); back(); }
        return;
      }
      if (typing(e.target)) return;
      const n = Number(e.key);
      if (tl && ot && Number.isInteger(n) && n >= 1 && n <= tl.length && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault(); sfx('ui'); ot(tl[n - 1].id); return;
      }
      const dir = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
      if (!dir) return;
      const list = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((x) => x.offsetParent !== null);
      if (!list.length) return;
      e.preventDefault();
      const i = list.indexOf(document.activeElement as HTMLElement);
      const next = i < 0 ? list[0] : list[(i + dir + list.length) % list.length];
      next.focus();
      next.scrollIntoView({ block: 'nearest' });
    };
    window.addEventListener('keydown', h);
    return () => {
      window.removeEventListener('keydown', h);
      const i = stack.indexOf(me);
      if (i >= 0) stack.splice(i, 1);
    };
  }, []);
  return (
    <div class="modal-back">
      <div ref={ref} tabIndex={-1} class={`panel ${wide ? 'wide' : ''} ${cls}`} role="dialog" aria-label={typeof title === 'string' ? title : undefined}>
        {(title || onBack) && (
          <div class="panel-head">
            <h2>{title}</h2>
            {onBack && <button class="ghost" onClick={() => { sfx('ui_back'); onBack(); }}><Key k="Esc" /> {backLabel}</button>}
          </div>
        )}
        {tabs && tab && onTab && <Tabs tabs={tabs} active={tab} onChange={onTab} />}
        <div class="panel-body">{children}</div>
      </div>
    </div>
  );
}

export function Btn({ onClick, children, disabled = false, primary = false, title, autofocus = false, cls = '' }: {
  onClick: () => void; children: ComponentChildren; disabled?: boolean; primary?: boolean; title?: string; autofocus?: boolean; cls?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  // a button that appears later (a confirm step) takes focus when it mounts, so Enter answers it
  useEffect(() => { if (autofocus) ref.current?.focus(); }, []);
  return (
    <button ref={ref} class={`${primary ? 'primary' : ''} ${cls}`} disabled={disabled} title={title} data-autofocus={autofocus ? '' : undefined}
      onClick={() => { sfx(primary ? 'ui_confirm' : 'ui'); onClick(); }}>
      {children}
    </button>
  );
}

export function Tabs<T extends string>({ tabs, active, onChange }: { tabs: TabDef<T>[]; active: T; onChange: (t: T) => void }) {
  return (
    <div class="tabs" role="tablist">
      {tabs.map((t, i) => (
        <button role="tab" aria-selected={t.id === active} class={t.id === active ? 'tab on' : 'tab'} onClick={() => { sfx('ui'); onChange(t.id); }}>
          <Key k={String(i + 1)} /> {t.label}
        </button>
      ))}
    </div>
  );
}
