// npm run smoke — plays the production build in headless Chromium (GDD B.21).
//
// Builds dist/ if it is missing (or with --build), serves it under /crimegame/ the way GitHub Pages does, then plays:
// title → new game → walk → a parked car's card → the hotwire minigame → drive → punch an officer (wanted) → hide in a
// dumpster until the escape meter clears it → save in the safehouse → reload → Continue. It fails on any console
// error, page error, failed request or HTTP error, and when the gzipped first load is over the A.4 budget.
// Screenshots land in smoke-output/. Needs Playwright and its Chromium (README: "Smoke test").
//
// The page is opened with ?debug, which exposes window.__gc for reading game state. Input goes through the real
// keyboard; the script only moves the player (teleports) to skip walking across the city.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const DIST = join(ROOT, 'dist');
const OUT = join(ROOT, 'smoke-output');
const BASE = '/crimegame/';
const BUDGET_KB = 350; // GDD A.4: first load ≤ 350 KB gzipped

// ------------------------------------------------------------------ build and budget

if (process.argv.includes('--build') || !existsSync(join(DIST, 'index.html'))) {
  const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
  const r = spawnSync(npm, ['run', 'build'], { cwd: ROOT, stdio: 'inherit', shell: process.platform === 'win32' });
  if (r.status !== 0) process.exit(r.status ?? 1);
}

function files(dir) {
  return readdirSync(dir).flatMap((f) => (statSync(join(dir, f)).isDirectory() ? files(join(dir, f)) : [join(dir, f)]));
}
const shipped = files(DIST).filter((f) => ['.html', '.js', '.css', '.json', '.svg'].includes(extname(f)));
const gzKb = shipped.reduce((n, f) => n + gzipSync(readFileSync(f), { level: 9 }).length, 0) / 1024;

// ------------------------------------------------------------------ static server (dist/ under /crimegame/)

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.txt': 'text/plain' };
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
  if (!path.startsWith(BASE)) { res.writeHead(404).end('not found'); return; }
  const file = resolve(DIST, path.slice(BASE.length) || 'index.html');
  if (!file.startsWith(DIST + sep) || !existsSync(file) || statSync(file).isDirectory()) { res.writeHead(404).end('not found'); return; }
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const url = `http://127.0.0.1:${server.address().port}${BASE}?debug`;

// ------------------------------------------------------------------ browser

let chromium;
try {
  ({ chromium } = createRequire(import.meta.url)('playwright'));
} catch {
  console.error('Playwright is not installed: run `npm install`, then `npx playwright install chromium`.');
  server.close();
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
// --cpu-throttle=N slows the page's main thread N times (Chrome DevTools throttling) to mimic a slow machine
const THROTTLE = Number(process.argv.find((a) => a.startsWith('--cpu-throttle='))?.split('=')[1] ?? 1);
if (THROTTLE > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: THROTTLE });
const problems = [];
page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') problems.push(`console error: ${m.text()}`); });
page.on('requestfailed', (r) => problems.push(`request failed: ${r.url()} (${r.failure()?.errorText})`));
page.on('response', (r) => { if (r.status() >= 400) problems.push(`HTTP ${r.status()}: ${r.url()}`); });
// the game ships everything it needs: any request to another origin is a regression (fonts, CDNs, analytics)
const origin = new URL(url).origin;
page.on('request', (r) => { if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== origin) problems.push(`request to another origin: ${r.url()}`); });

const state = (fn, arg) => page.evaluate(fn, arg);
const wait = (ms) => page.waitForTimeout(ms);
async function until(what, fn, arg, timeout = 10_000) {
  try { await page.waitForFunction(fn, arg, { timeout, polling: 100 }); }
  catch { throw new Error(`timed out waiting for ${what}`); }
}
async function shot(name) { await page.screenshot({ path: join(OUT, `${name}.png`) }); }
async function hold(key, ms) { await page.keyboard.down(key); await wait(ms); await page.keyboard.up(key); }

const VERBOSE = process.argv.includes('--verbose');
let fps = null;
const results = [];
let failed = false;
async function step(name, fn) {
  if (failed) { results.push(`- ${name}: skipped`); return; }
  const t0 = Date.now();
  try {
    const note = await fn();
    // nothing in this run should get the player arrested or knocked out
    const setback = await state(() => window.__gc?.g.setback?.kind ?? null);
    if (setback) throw new Error(`unexpected setback: ${setback}`);
    results.push(`✓ ${name}${note ? ` — ${note}` : ''} (${((Date.now() - t0) / 1000).toFixed(1)} s)`);
    if (VERBOSE) results.push(`    toasts: ${JSON.stringify(await state(() => window.__gc?.g.toasts.map((t) => t.text) ?? []))}`);
  } catch (e) {
    failed = true;
    results.push(`✗ ${name}: ${e.message}`);
    await shot(`failed-${name.replace(/[^a-z0-9]+/gi, '-')}`).catch(() => {});
  }
}

// ------------------------------------------------------------------ the run

await step('boot to the title screen', async () => {
  await page.goto(url);
  await until('the title screen', () => window.__gc?.ui.get().screen === 'title');
  await shot('01-title');
});

await step('start a new game', async () => {
  await page.keyboard.press('Enter'); // "New game" has focus when there is no save
  await until('the new game screen', () => __gc.ui.get().screen === 'newgame');
  await page.keyboard.press('Enter'); // "Start the first night"
  await until('the first night', () => __gc.ui.get().screen === 'play' && __gc.g.mode === 'play');
  await until('the controls card of the first night', () => __gc.ui.get().modal?.kind === 'controls');
  await page.keyboard.press('Escape');
  await until('the street', () => !__gc.ui.get().modal && !__gc.g.paused);
  await shot('02-street');
  // frames actually drawn in one second on the street (the game clamps each step to 50 ms, so below 20 fps it runs slow)
  fps = await page.evaluate(() => new Promise((done) => {
    let n = 0; const t0 = performance.now();
    const tick = () => { n++; if (performance.now() - t0 < 1000) requestAnimationFrame(tick); else done(n); };
    requestAnimationFrame(tick);
  }));
  return state(() => `night ${__gc.g.career.night}, ${__gc.g.career.gang.name}`);
});

await step('walk', async () => {
  const from = await state(() => ({ x: __gc.g.player.x, y: __gc.g.player.y }));
  for (const key of ['KeyW', 'KeyD', 'KeyS', 'KeyA']) {
    await hold(key, 700);
    const d = await state((f) => Math.hypot(__gc.g.player.x - f.x, __gc.g.player.y - f.y), from);
    if (d > 30) return `${Math.round(d)} units`;
  }
  throw new Error('the player did not move');
});

await step('read a parked car’s card and hotwire it', async () => {
  let card = null;
  for (let i = 0; i < 12 && !card; i++) {
    const car = await state((i) => {
      const { g, walkable } = __gc, p = g.player;
      const all = g.vehicles.filter((v) => v.owner === 'civ' && !v.driver && !v.wrecked && !v.enc && v.locked && v.state !== 'prop' && v.brain !== 'block');
      // a hotwired car is hot: pick one well away from police so a passing cruiser does not turn the drive into a chase
      const police = [...g.chars.filter((c) => c.kind === 'police' && !c.despawn), ...g.vehicles.filter((v) => v.owner === 'police')];
      const quiet = all.filter((v) => police.every((c) => Math.hypot(c.x - v.x, c.y - v.y) > 900));
      const cars = (quiet.length ? quiet : all).sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
      const v = cars[i];
      if (!v) return null;
      for (const side of [1, -1]) {
        const a = v.angle + (side * Math.PI) / 2, r = v.def.width / 2 + 12;
        const x = v.x + Math.cos(a) * r, y = v.y + Math.sin(a) * r;
        if (!walkable(x, y)) continue;
        p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.facing = Math.atan2(v.y - y, v.x - x);
        g.cam.snap(x, y);
        return v.def.name;
      }
      return 'no room';
    }, i);
    if (car === null) break;
    await wait(400);
    card = await state((name) => {
      const c = __gc.g.card;
      return c && c.title === name && c.options.some((o) => o.key === 'F' && !o.blocked) ? { title: c.title, options: c.options.map((o) => `${o.key} ${o.label}`) } : null;
    }, car);
  }
  if (!card) throw new Error('no parked car card with a hotwire option');
  await shot('03-card');
  await page.keyboard.press('KeyF');
  await until('the hotwire minigame', () => __gc.ui.get().modal?.kind === 'minigame' && __gc.mg?.id === 'hotwire');
  await until('the input phase', () => __gc.mg.phase === 'input', undefined, 15_000);
  await shot('04-hotwire');
  const seq = await state(() => __gc.mg.seq);
  for (const k of seq) { await page.keyboard.press(`Digit${k + 1}`); await wait(120); }
  await until('the engine to catch', () => __gc.mg.state === 'success');
  await until('the car', () => !__gc.ui.get().modal && !!__gc.g.player.vehicle);
  return `${card.title}: ${card.options.join(' · ')}; ${seq.length} wires`;
});

await step('drive', async () => {
  const from = await state(() => ({ x: __gc.g.player.x, y: __gc.g.player.y }));
  let best = 0, top = 0;
  for (const key of ['KeyW', 'KeyS']) {
    await page.keyboard.down(key);
    for (let t = 0; t < 12; t++) { await wait(100); top = Math.max(top, await state(() => __gc.g.player.vehicle?.speed ?? 0)); }
    await page.keyboard.up(key);
    best = Math.max(best, await state((f) => Math.hypot(__gc.g.player.x - f.x, __gc.g.player.y - f.y), from));
    if (best > 40) break;
  }
  await shot('05-driving');
  if (best <= 40) throw new Error(`the car only moved ${Math.round(best)} units`);
  // brake against the direction of travel, checking every frame: held past a stop, the brake key reverses the car
  // (and the handbrake would leave it sliding), so let go as soon as it is nearly stopped
  const dir = Math.sign(await state(() => __gc.g.player.vehicle?.forwardSpeed ?? 0));
  if (dir !== 0) {
    const key = dir > 0 ? 'KeyS' : 'KeyW';
    await page.keyboard.down(key);
    try { await page.waitForFunction((d) => d * (__gc.g.player.vehicle?.forwardSpeed ?? 0) < 10, dir, { polling: 'raf', timeout: 5_000 }); }
    catch { throw new Error('timed out braking'); }
    finally { await page.keyboard.up(key); }
  }
  await until('the car to stand still', () => (__gc.g.player.vehicle?.speed ?? 0) < 25, undefined, 5_000);
  await page.keyboard.press('KeyF');
  await until('the player on foot', () => !__gc.g.player.vehicle);
  return `${Math.round(best)} units, top speed ${Math.round(top)}`;
});

await step('raise a wanted level (punch an officer)', async () => {
  await until('a patrol officer on foot', () => __gc.g.chars.some((c) => c.kind === 'police' && !c.vehicle && !c.isDown && !c.despawn), undefined, 30_000);
  // count the player's hits so a failure says whether the swing happened and what it struck
  await state(() => {
    const log = (window.__punch = []);
    __gc.g.listen('hit', ({ target, by }) => { if (by === __gc.g.player) log.push(target.kind); });
  });
  const tries = [];
  for (let i = 0; i < 6; i++) {
    // each try: the nearest officers in turn, approached from a different side, with a clear line to them
    const placed = await state((i) => {
      const { g, walkable } = __gc, p = g.player;
      const cops = g.chars.filter((c) => c.kind === 'police' && !c.vehicle && !c.isDown && !c.despawn)
        .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y));
      const cop = cops[Math.floor(i / 2) % cops.length];
      for (let k = 0; k < 8; k++) {
        const a = (((k + i * 3) % 8) * Math.PI) / 4, x = cop.x + Math.cos(a) * 15, y = cop.y + Math.sin(a) * 15;
        if (!walkable(x, y) || !g.los(x, y, cop.x, cop.y)) continue;
        p.x = x; p.y = y; p.vx = 0; p.vy = 0; p.facing = Math.atan2(cop.y - y, cop.x - x);
        g.cam.snap(x, y);
        return true;
      }
      return false;
    }, i);
    const hitsBefore = await state(() => window.__punch.length);
    await page.keyboard.press('Space');
    await wait(60);
    const swung = await state(() => __gc.g.player.attackT > 0 || __gc.g.player.cd > 0);
    await wait(390);
    const after = await state((n) => ({ wanted: __gc.g.wanted.level, hits: window.__punch.slice(n), stun: __gc.g.player.stun }), hitsBefore);
    tries.push(`${placed ? 'placed' : 'no room by the officer'}, ${swung ? 'swung' : 'no swing'}, hit [${after.hits.join(', ')}]${after.stun > 0 ? ', stunned' : ''}`);
    if (after.wanted > 0) break;
  }
  const w = await state(() => ({ level: __gc.g.wanted.level, reason: __gc.g.wanted.reason }));
  if (w.level < 1) throw new Error(`no wanted level after hitting an officer (${tries.join('; ')})`);
  await shot('06-wanted');
  return `★${w.level} (${w.reason})${tries.length > 1 ? `; tries: ${tries.join('; ')}` : ''}`;
});

await step('lose it (hide in a dumpster far from the police)', async () => {
  const spots = await state(() => {
    const { g, TILE, walkable } = __gc, c = g.city, T = c.T;
    const cops = g.chars.filter((x) => x.kind === 'police' && !x.despawn);
    const out = [];
    for (let i = 0; i < c.tiles.length && out.length < 20; i++) {
      if (c.tiles[i] !== TILE.DUMPSTER) continue;
      const cx = (i % c.W + 0.5) * T, cy = (Math.floor(i / c.W) + 0.5) * T;
      if (cops.some((o) => Math.hypot(o.x - cx, o.y - cy) < 1000)) continue;
      for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
        const x = cx + dx * T * 0.9, y = cy + dy * T * 0.9;
        if (walkable(x, y)) { out.push({ x, y, face: Math.atan2(cy - y, cx - x) }); break; }
      }
    }
    return out;
  });
  let hidden = false;
  for (const s of spots) {
    await state((s) => { const { g } = __gc, p = g.player; p.x = s.x; p.y = s.y; p.vx = 0; p.vy = 0; p.facing = s.face; g.cam.snap(s.x, s.y); }, s);
    await wait(300);
    if (!(await state(() => __gc.g.card?.title === 'Dumpster'))) continue;
    await page.keyboard.press('KeyE');
    await wait(200);
    if (await state(() => __gc.g.wanted.hidden)) { hidden = true; break; }
  }
  if (!hidden) throw new Error(`could not hide (${spots.length} dumpsters far from the police)`);
  await shot('07-hidden');
  const t0 = await state(() => __gc.g.realTime);
  await until('the escape meter to clear the wanted level', () => __gc.g.wanted.level === 0, undefined, 30_000);
  const took = await state((t0) => __gc.g.realTime - t0, t0);
  await page.keyboard.press('KeyE'); // climb out
  await until('the player out of the dumpster', () => !__gc.g.wanted.hidden);
  return `clear after ${took.toFixed(1)} s hidden`;
});

let saved = null;
await step('save in the safehouse', async () => {
  await state(() => {
    const { g } = __gc, p = g.player;
    const b = g.city.buildings.find((x) => x.id === g.career.flags.lastSafehouse);
    g.placePlayerAtDoor(b);
    p.facing += Math.PI; // face the door
    g.cam.snap(p.x, p.y);
  });
  await until('the safehouse card', () => __gc.g.card?.title === 'Safehouse');
  await page.keyboard.press('KeyE');
  await until('the safehouse screen', () => __gc.ui.get().modal?.kind === 'safehouse');
  await shot('08-safehouse');
  await page.getByRole('button', { name: 'Save to slot 1' }).click();
  await until('the save', () => !!JSON.parse(localStorage.getItem('gutter-crown/save/0') ?? 'null')?.resume);
  saved = await state(() => JSON.parse(localStorage.getItem('gutter-crown/save/0')).resume);
  await page.keyboard.press('Escape');
  await until('the street', () => !__gc.ui.get().modal);
  return `resume at game time ${saved.time.toFixed(1)} s with $${saved.carried} carried`;
});

await step('reload and continue', async () => {
  await page.reload();
  await until('the title screen', () => window.__gc?.ui.get().screen === 'title');
  await page.keyboard.press('Enter'); // "Continue" has focus when there is a save
  await until('the resumed night', () => __gc.ui.get().screen === 'play' && __gc.g.mode === 'play' && !__gc.g.paused);
  const now = await state(() => ({ time: __gc.g.time, carried: __gc.g.log.carried, night: __gc.g.career.night }));
  if (Math.abs(now.time - saved.time) > 3) throw new Error(`resumed at game time ${now.time}, saved at ${saved.time}`);
  if (now.carried !== saved.carried) throw new Error(`carried cash ${now.carried}, saved ${saved.carried}`);
  await wait(500);
  await shot('09-continued');
  return `night ${now.night}, game time ${now.time.toFixed(1)} s`;
});

await browser.close();
server.close();

// ------------------------------------------------------------------ report

console.log(`\nSmoke test against ${relative(ROOT, DIST)}/ served at ${BASE}`);
for (const r of results) console.log(r);
console.log(`First load: ${shipped.length} files, ${gzKb.toFixed(1)} KB gzipped (budget ${BUDGET_KB} KB)`);
if (fps !== null) console.log(`Frame rate on the street: ${fps} fps${THROTTLE > 1 ? ` (CPU throttled ${THROTTLE}×)` : ''}`);
if (gzKb > BUDGET_KB) { failed = true; console.log('✗ over the first-load budget'); }
if (problems.length) {
  failed = true;
  console.log(`✗ ${problems.length} console/network problem(s):`);
  for (const p of [...new Set(problems)].slice(0, 20)) console.log(`  ${p}`);
} else console.log('✓ no console errors, page errors, failed requests or requests to other origins');
console.log(`Screenshots: ${relative(ROOT, OUT)}/`);
process.exit(failed ? 1 : 0);
