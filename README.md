# Gutter Crown

A top-down, free-roam crime sandbox for the desktop browser. Work the streets of Port Calder at night: pick
pockets, steal and drive cars, rob shops, crack safes, recruit a crew, take turf from four rival outfits, and stay
ahead of police who push back harder with every score. No install, no engine, keyboard-first, saves in your browser.

**Play:** <https://zenontherocks.github.io/crimegame/>. `.github/workflows/deploy.yml` publishes every push to the
default branch that passes the checks to GitHub Pages. Pages has to be turned on once in the repository settings;
until then the deploy job fails and the link returns 404 (see [`docs/DEPLOY.md`](docs/DEPLOY.md)).

| Document | What it covers |
|---|---|
| [`docs/GDD.md`](docs/GDD.md) | Product and technical proposal (Part A) and game design (Part B), including the 36-entry encounter table |
| [`src/data/`](src/data) | The machine-readable tables: items, crew, districts, factions, heat, minigames, encounters, vehicles, progression |
| [`docs/DEPLOY.md`](docs/DEPLOY.md) | Public deployment: GitHub Pages, other static hosts |
| [`docs/BALANCE.md`](docs/BALANCE.md) | Balance notes: the levers, what was measured, open concerns |
| [`docs/PLAYTEST.md`](docs/PLAYTEST.md) | Manual playtest checklist |
| [`docs/BACKLOG.md`](docs/BACKLOG.md) | Stretch backlog |

## Controls

| Action | On foot | In a car |
|---|---|---|
| Move / drive | WASD or arrow keys | W/↑ throttle, S/↓ brake and reverse, A/D or ←/→ steer |
| Sprint / handbrake | Shift | Space |
| Attack | Space | — |
| Main approach on a card / other approaches | E (or 1) / 2, 3, 4 | same |
| Get in or out (hotwire, carjack) | F | F |
| Weapon / reload | Q / R | — |
| Heal / disguise kit | T / G | — |
| Crew abilities | Z / X / C | Z / X / C |
| Horn | — | H |
| City map / crew and stash | M / Tab | M / Tab |
| Pause | Esc or P | Esc or P |

Keys are read by physical position, so AZERTY and QWERTZ keyboards get the same layout. Minigames show their own
keys; Esc backs out of one (it counts as a failure).

## Run it locally

Needs [Node.js](https://nodejs.org/) 22.12 or newer (22, 24 or 26; Vitest does not support odd-numbered releases).
`.nvmrc` names 22, so `nvm use` picks it, and CI uses the same file.

```bash
npm ci
```

```bash
npm run dev
```

Then open <http://localhost:5173>. Vite reloads the page as you edit.

Add `?debug` to the URL (`http://localhost:5173/?debug`) to expose the game state as `window.__gc` in the browser
console; the smoke test uses it.

## Production build

```bash
npm run build
```

This type-checks the project and writes a static bundle to `dist/` (one HTML file, one JS and one CSS asset, a
favicon; about 132 KB gzipped). The bundle uses relative paths, so it works at a domain root or under a sub-path.
To try the built bundle locally:

```bash
npm run preview
```

Then open <http://localhost:4173>.

## Tests

```bash
npm test
```

Runs the Vitest suites in `tests/` (about 230 tests, under 10 s). They cover the data tables, city generation,
rules, minigames, heat and police, the director, economy, crew and the night report, saves, car physics, and run
the real game loop headless in Node for whole nights, every encounter, and a sustained 5★ chase.
`tests/gdd-consistency.test.ts` also checks `docs/GDD.md` against the data: the generated tables, the numbers the
prose quotes, and the files and scripts it names.

```bash
npm run typecheck
```

### Smoke test (the production build in a real browser)

The first time, install Playwright's Chromium:

```bash
npx playwright install chromium
```

Then:

```bash
npm run smoke
```

`scripts/smoke.mjs` builds `dist/` if needed (pass `-- --build` to force a fresh build), serves it under
`/crimegame/` like GitHub Pages, and plays it in headless Chromium: title → new game → walk → a parked car's card →
the hotwire minigame → drive → punch an officer for a wanted level → hide in a dumpster until it clears → save in
the safehouse → reload → Continue. It fails on any console error, page error or failed request, or if the gzipped
first load is over the 350 KB budget. Screenshots go to `smoke-output/`. The report ends with the frame rate it
measured on the street; `-- --cpu-throttle=N` slows the page's CPU N times to mimic a slow machine (the steps
wait in real time, and below 20 fps the game itself runs slower than real time, so expect failures from about 4×).

### Regenerating the GDD tables

The tables in `docs/GDD.md` between `<!-- generated:NAME -->` markers are built from `src/data/*.json`. After
changing data, run:

```bash
npm run docs:gen
```

It rewrites those tables and then runs the consistency test, which still fails if prose numbers no longer match.

## Project layout

```
src/
  main.tsx        entry point: styles, the world canvas and the UI root (src/ui/app.tsx starts the game)
  core/           seeded RNG, input (physical keys), camera, math
  world/          city generation (tiles, roads, sidewalks, buildings, points of interest), collision, navigation
  entities/       characters and vehicles
  game/           Game (the loop and the night's state), career, saves, player control, car physics
  ai/             pedestrians, traffic and driving, police, gangs, crew
  systems/        heat and witnesses, the encounter director, the approach runner, interaction cards, combat and
                  reactions, crew abilities, rules (checks, payouts, minigame setup), economy and turf, safehouse,
                  night and dawn report, spawning
  minigames/      six minigames: logic and canvas drawing
  render/         city, sprites, lighting, effects, icons, minimap
  audio/          WebAudio synthesis (no audio files)
  ui/             Preact screens, HUD, cards, menus
  data/           JSON tables, TypeScript types, loader and validation
tests/            Vitest suites; helpers/ holds the headless game harness and the GDD table generator
scripts/          smoke.mjs (Playwright), docs-gen.mjs
docs/             GDD and the documents listed above
```

Every tunable lives in `src/data/*.json` and is validated at boot and in the tests. Game code reads the tables;
content (encounters, items, roles, traits, vehicles, heat rules) is data.

## Saves

Progress is stored in the browser's `localStorage`: three career slots (`gutter-crown/save/0`–`2`, shown as slots
1–3) and `gutter-crown/settings`. The game autosaves after every Night Report; you can also save in a safehouse
mid-night. The Load screen exports a slot to a JSON file and imports one back. Clearing the site's data in the
browser deletes the saves.

## What has and has not been verified

- Verified by automated tests: everything listed under Tests and the smoke test above, in Node and in headless
  Chromium on Linux.
- Not yet verified: human playtests (pacing targets in the GDD are design targets, see `docs/BALANCE.md`), frame
  time on real mid-range hardware, and Firefox and Safari. `docs/PLAYTEST.md` is the checklist for that.
