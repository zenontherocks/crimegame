// Minigame modal (GDD B.10): runs over the paused world, shows the goal, controls, modifiers in play and a timer.
import { useEffect, useRef, useState } from 'preact/hooks';
import type { MinigameSetup } from '../systems/rules';
import type { MinigameResult } from '../game/game';
import { createMinigame, type Minigame } from '../minigames';
import { Key } from './components';
import { audio, closeModal, game } from './state';

const W = 560, H = 300;

export function MinigameModal({ setup, resolve }: { setup: MinigameSetup; resolve: (r: MinigameResult) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [mg] = useState<Minigame>(() => createMinigame(setup, `mg-${setup.id}-${Date.now()}`, (n) => audio().play(n)));
  const [, setTick] = useState(0);
  const done = useRef(false);
  useEffect(() => {
    const g = game();
    // automated tests (?debug=1) can read the running minigame
    const dbg = (window as unknown as { __gc?: { mg?: Minigame | null } }).__gc;
    if (dbg) dbg.mg = mg;
    const prev = g.input.onKey;
    const SCROLL = ['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
    g.input.onKey = (code, down, repeat) => (repeat ? SCROLL.includes(code) : mg.key(code, down) || SCROLL.includes(code));
    let raf = 0, last = performance.now(), endAt = 0;
    const loop = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      mg.update(dt);
      const cv = ref.current;
      if (cv) {
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
        const ctx = cv.getContext('2d')!;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.fillStyle = '#10131a'; ctx.fillRect(0, 0, W, H);
        mg.draw(ctx, W, H);
        const tl = mg.timeLeft();
        if (tl >= 0) { ctx.fillStyle = '#2a2f3b'; ctx.fillRect(0, H - 6, W, 6); ctx.fillStyle = tl < 0.25 ? '#ff5d5d' : '#5fd3ff'; ctx.fillRect(0, H - 6, W * tl, 6); }
      }
      setTick((n) => (n + 1) % 1000000);
      if (mg.state !== 'play' && !done.current) { done.current = true; endAt = now + 900; }
      if (done.current && now >= endAt) { finish(); return; }
      raf = requestAnimationFrame(loop);
    };
    const finish = () => {
      g.input.onKey = prev;
      closeModal();
      resolve(mg.result ?? 'fail');
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); if (g.input.onKey !== prev) g.input.onKey = prev; };
  }, []);
  const res = mg.result;
  return (
    <div class="modal-back">
      <div class="panel minigame" role="dialog" aria-label={mg.name}>
        <div class="panel-head">
          <h2>{mg.name} <span class="dim">· level {setup.level + 1}</span></h2>
          <span class="dim"><Key k="Esc" /> back out (fails)</span>
        </div>
        <div class="mg-goal">{mg.goal}</div>
        <canvas ref={ref} style={{ width: `${W}px`, height: `${H}px` }} />
        <div class={`mg-msg ${res ? res : ''}`}>
          {res === 'crit' ? 'FLAWLESS!' : res === 'success' ? 'SUCCESS' : res === 'fail' ? 'FAILED' : mg.message}
          {res && <span class="dim"> — {mg.message}</span>}
        </div>
        <div class="mg-foot">
          <span><b>Controls:</b> {mg.controls}</span>
          {setup.notes.length > 0 && <span class="mods">Helping: {setup.notes.join(' · ')}</span>}
        </div>
      </div>
    </div>
  );
}
