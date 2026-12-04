import { describe, expect, it } from 'vitest';
import './helpers/headless';
import { testCareer } from './helpers/headless';
import { DATA } from '../src/data';
import type { MinigameId } from '../src/data';
import { createMinigame, Hack, Hotwire, Intimidate, Lockpick, Pickpocket, Safecrack, type Minigame } from '../src/minigames';
import { minigameSetup, type RuleCtx } from '../src/systems/rules';

const IDS: MinigameId[] = ['lockpick', 'safecrack', 'pickpocket', 'hack', 'hotwire', 'intimidate'];
const DT = 0.004;

/** The starting career with no crew or items: the hardest the game gets at each level. */
function setup(id: MinigameId, level: number) {
  const ctx: RuleCtx = {
    career: testCareer(), party: [], district: DATA.district.flats, minutes: 0, inVehicle: false, owner: null, other: null,
    building: null, wealth: 0.7, vehicleHotwireLevel: 0,
  };
  return minigameSetup(ctx, id, level);
}

const ARROW = ['ArrowUp', 'ArrowRight', 'ArrowDown', 'ArrowLeft'];

/** A flawless player: reads the board and acts at the right moment. Returns seconds played. */
function playPerfect(mg: Minigame): number {
  let guard = 0;
  const tap = (code: string) => { mg.key(code, true); mg.key(code, false); };
  while (mg.state === 'play' && guard++ < 200000) {
    if (mg instanceof Lockpick || mg instanceof Pickpocket) {
      if (mg.inZone()) tap('Space'); else mg.update(DT);
    } else if (mg instanceof Safecrack) {
      if (mg.clicking) tap('Space');
      else {
        const target = mg.combo[mg.index];
        const up = (target - mg.dial + Safecrack.TICKS) % Safecrack.TICKS;
        tap(up <= Safecrack.TICKS / 2 ? 'KeyD' : 'KeyA');
        mg.update(0.08); // a person needs a moment per tick
      }
    } else if (mg instanceof Hack) {
      tap(ARROW[mg.seq[mg.index]]); mg.update(0.25);
    } else if (mg instanceof Hotwire) {
      if (mg.phase === 'show') mg.update(DT);
      else { tap(`Digit${mg.seq[mg.index] + 1}`); mg.update(0.3); }
    } else if (mg instanceof Intimidate) {
      if (!mg.holding) mg.key('Space', true);
      mg.update(DT);
      if (mg.pressure >= (mg.lo + mg.hi) / 2) mg.key('Space', false);
    }
  }
  return mg.t;
}

describe('minigames (GDD B.10)', () => {
  for (const id of IDS) {
    for (let level = 0; level <= 4; level++) {
      it(`${id} level ${level}: a flawless run wins with a critical, starting stats, no crew or items`, () => {
        const mg = createMinigame(setup(id, level), `win-${id}-${level}`);
        const secs = playPerfect(mg);
        expect(mg.state, mg.message).toBe('success');
        expect(mg.result).toBe('crit');
        expect(secs).toBeLessThan(25);
      });
    }

    it(`${id}: Esc backs out and counts as a failure`, () => {
      const mg = createMinigame(setup(id, 2), `esc-${id}`);
      expect(mg.key('Escape', true)).toBe(true);
      expect(mg.result).toBe('fail');
      // a finished minigame ignores further input
      expect(mg.key('Space', true)).toBe(false);
    });

    it(`${id}: the same seed gives the same board`, () => {
      const snap = (m: Minigame) => JSON.stringify(m, (k, v) => (k === 'sfx' || k === 'rng' ? undefined : v));
      expect(snap(createMinigame(setup(id, 3), 'same'))).toBe(snap(createMinigame(setup(id, 3), 'same')));
    });
  }

  it('lockpick: a miss snaps a pick and loses the critical; out of picks or time fails', () => {
    const mg = createMinigame(setup('lockpick', 3), 'lp') as Lockpick;
    const picks = mg.picks;
    while (mg.inZone()) mg.update(DT);
    mg.key('Space', true);
    expect(mg.picks).toBe(picks - 1);
    expect(mg.flawless).toBe(false);
    for (let i = 0; i < picks && mg.state === 'play'; i++) { while (mg.inZone()) mg.update(DT); mg.key('Space', true); }
    expect(mg.result).toBe('fail');
    const slow = createMinigame(setup('lockpick', 0), 'lp2');
    slow.update(DATA.minigame.lockpick.levels[0].time + 0.1);
    expect(slow.result).toBe('fail');
  });

  it('safecrack: a wrong lock-in costs 3 s; a solved safe without mistakes is a critical', () => {
    const mg = createMinigame(setup('safecrack', 2), 'sc') as Safecrack;
    while (mg.clicking) { mg.key('KeyD', true); mg.key('KeyD', false); }
    const t = mg.time;
    mg.key('Space', true);
    expect(mg.time).toBeCloseTo(t - 3);
    expect(mg.flawless).toBe(false);
    playPerfect(mg);
    expect(mg.result).toBe('success');
  });

  it('pickpocket: waiting lets suspicion fill; a fumble adds suspicion', () => {
    const mg = createMinigame(setup('pickpocket', 0), 'pp') as Pickpocket;
    while (mg.inZone()) mg.update(DT);
    const s = mg.suspicion;
    mg.key('Space', true);
    expect(mg.suspicion).toBeCloseTo(s + DATA.minigame.pickpocket.levels[0].missPenalty);
    for (let i = 0; i < 4000 && mg.state === 'play'; i++) mg.update(0.01);
    expect(mg.result).toBe('fail');
  });

  it('hack: wrong packets drain the trace until the connection drops', () => {
    const mg = createMinigame(setup('hack', 4), 'hk') as Hack;
    const wrong = ARROW[(mg.seq[0] + 1) % 4];
    for (let i = 0; i < 20 && mg.state === 'play'; i++) mg.key(wrong, true);
    expect(mg.result).toBe('fail');
    expect(mg.index).toBe(0);
  });

  it('hotwire: the sparks show the sequence; input is ignored until then; a wrong wire with no mistakes left fails', () => {
    const mg = createMinigame(setup('hotwire', 3), 'hw') as Hotwire;
    expect(mg.key('Digit1', true)).toBe(true);
    expect(mg.index).toBe(0);
    const shown: number[] = [];
    let prev = -1;
    while (mg.phase === 'show') { mg.update(DT); if (mg.lit !== prev && mg.lit >= 0) shown.push(mg.lit); prev = mg.lit; }
    expect(shown).toEqual(mg.seq);
    mg.key(`Digit${((mg.seq[0] + 1) % 4) + 1}`, true);
    expect(mg.result).toBe('fail');
    const idle = createMinigame(setup('hotwire', 0), 'hw2') as Hotwire;
    for (let i = 0; i < 6000 && idle.state === 'play'; i++) idle.update(0.01);
    expect(idle.result).toBe('fail');
  });

  it('intimidate: holding too long snaps; releasing short uses a try', () => {
    const mg = createMinigame(setup('intimidate', 0), 'in') as Intimidate;
    expect(mg.lo).toBeGreaterThan(0);
    expect(mg.hi).toBeLessThan(1);
    mg.key('Space', true); mg.update(0.05); mg.key('Space', false);
    expect(mg.tries).toBe(DATA.minigame.intimidate.levels[0].tries - 1);
    expect(mg.flawless).toBe(false);
    mg.key('Space', true);
    for (let i = 0; i < 2000 && mg.state === 'play'; i++) mg.update(0.01);
    expect(mg.result).toBe('fail');
    expect(mg.pressure).toBe(1);
  });

  it('every level is at least as hard as the one before it', () => {
    const L = (id: MinigameId) => DATA.minigame[id].levels as Record<string, number>[];
    for (let i = 1; i < 5; i++) {
      const a = (id: MinigameId, k: string) => L(id)[i - 1][k], b = (id: MinigameId, k: string) => L(id)[i][k];
      expect(b('lockpick', 'pins')).toBeGreaterThanOrEqual(a('lockpick', 'pins'));
      expect(b('lockpick', 'zone')).toBeLessThanOrEqual(a('lockpick', 'zone'));
      expect(b('safecrack', 'tolerance')).toBeLessThanOrEqual(a('safecrack', 'tolerance'));
      expect(b('pickpocket', 'suspicionRate')).toBeGreaterThanOrEqual(a('pickpocket', 'suspicionRate'));
      expect(b('hack', 'length')).toBeGreaterThanOrEqual(a('hack', 'length'));
      expect(b('hotwire', 'flash')).toBeLessThanOrEqual(a('hotwire', 'flash'));
      expect(b('intimidate', 'band')).toBeLessThanOrEqual(a('intimidate', 'band'));
    }
  });
});
