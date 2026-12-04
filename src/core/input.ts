// Keyboard input keyed by physical key position (KeyboardEvent.code), so WASD stays WASD on AZERTY/QWERTZ.

export const BINDINGS = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  attack: ['Space'],
  handbrake: ['Space'],
  interact: ['KeyE'],
  alt1: ['Digit1', 'Numpad1'],
  alt2: ['Digit2', 'Numpad2'],
  alt3: ['Digit3', 'Numpad3'],
  alt4: ['Digit4', 'Numpad4'],
  vehicle: ['KeyF'],
  cycle: ['KeyQ'],
  reload: ['KeyR'],
  heal: ['KeyT'],
  disguise: ['KeyG'],
  ability1: ['KeyZ'],
  ability2: ['KeyX'],
  ability3: ['KeyC'],
  horn: ['KeyH'],
  map: ['KeyM'],
  overview: ['Tab'],
  pause: ['Escape', 'KeyP'],
} as const;
export type Action = keyof typeof BINDINGS;

const PREVENT = new Set(['Space', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

export class Input {
  private down = new Set<string>();
  private pressed = new Set<string>();
  private released = new Set<string>();
  /** When false (a menu has focus), gameplay queries return nothing. */
  enabled = true;
  /** Raw key listeners (used by minigames and menus). */
  onKey: ((code: string, down: boolean, repeat: boolean) => boolean | void) | null = null;

  attach(target: Window) {
    target.addEventListener('keydown', (e) => {
      if (isTyping(e)) return;
      if (this.onKey && this.onKey(e.code, true, e.repeat) === true) { e.preventDefault(); return; }
      if (PREVENT.has(e.code) && this.enabled) e.preventDefault();
      if (!e.repeat) this.pressed.add(e.code);
      this.down.add(e.code);
    });
    target.addEventListener('keyup', (e) => {
      if (this.onKey) this.onKey(e.code, false, false);
      this.down.delete(e.code);
      this.released.add(e.code);
    });
    target.addEventListener('blur', () => this.clearAll());
  }

  clearAll() { this.down.clear(); this.pressed.clear(); this.released.clear(); }

  /** Call once per frame after the simulation has read input. */
  endFrame() { this.pressed.clear(); this.released.clear(); }

  isDown(a: Action): boolean { return this.enabled && BINDINGS[a].some((c) => this.down.has(c)); }
  wasPressed(a: Action): boolean { return this.enabled && BINDINGS[a].some((c) => this.pressed.has(c)); }
  wasReleased(a: Action): boolean { return this.enabled && BINDINGS[a].some((c) => this.released.has(c)); }
  codeDown(code: string): boolean { return this.down.has(code); }
  codePressed(code: string): boolean { return this.pressed.has(code); }
  /** Consume a press so later readers in the same frame ignore it. */
  consume(a: Action) { for (const c of BINDINGS[a]) this.pressed.delete(c); }

  /** Simulated input for automated tests (window.__gc.press / hold). */
  inject(code: string, down: boolean) {
    if (down) { if (!this.down.has(code)) this.pressed.add(code); this.down.add(code); }
    else { this.down.delete(code); this.released.add(code); }
  }
}

function isTyping(e: KeyboardEvent): boolean {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  const tag = t.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || t.isContentEditable;
}
