# GUTTER CROWN — Game Design Document

*A top-down, free-roam crime sandbox for the desktop browser.*
Version 1.0 · 2026-12-04 · Status: **approved for implementation** (the requester chose "keep going").

> Rise from a two-room safehouse in The Flats to the crown of Port Calder: work the streets, steal and drive
> anything with wheels, build a crew that changes how every job can be done, and take the city district by
> district from four rival outfits while the police push back harder with every score.

Balance numbers live in the machine-readable tables in `src/data/*.json`. The tables between
`<!-- generated:NAME -->` markers are generated from those files by `npm run docs:gen`, and
`tests/gdd-consistency.test.ts` fails when a generated table no longer matches the data or a number quoted in the
prose differs from the data.

---

## 0. Decisions, assumptions and plan

### 0.1 Answers to the clarifying questions

| # | Question | Answer | Consequence |
|---|---|---|---|
| Q1 | Can the player steal and drive cars? | **Full drivable cars** | Arcade driving model, traffic on a lane graph, police cruiser pursuits, roadblocks, chop shops, resprays. |
| Q2 | Deploy publicly? | **Yes — GitHub Pages** | Actions workflow tests, builds and deploys `dist/` from the default branch; Pages enabled via the API. |
| Q3 | Pause for GDD sign-off? | **Keep going** | This GDD is treated as approved; later changes are follow-ups. |

### 0.2 Assumptions (non-architectural defaults)

- **ASSUMPTION — Tone and violence:** stylized and non-graphic. No blood or gore; anyone reduced to 0 health is
  *knocked out* ("down") and recovers later. Firearms exist but outcomes are knockouts and arrests. Illegal goods
  are called "product" or "goods". Target feel: a teen-rated crime caper.
- **ASSUMPTION — Platform:** latest desktop Chrome, Edge, Firefox and Safari; minimum 1280×720 viewport.
  Keyboard is primary; the mouse works in menus. No touch or mobile layout in v1.
- **ASSUMPTION — Original IP:** title *Gutter Crown*, city *Port Calder*, all factions, characters and vehicle
  models are original. All art is procedural vector drawing at runtime, all audio is synthesized with WebAudio,
  and text uses the system font stack. No licensed or downloaded assets.
- **ASSUMPTION — Career, not permadeath:** getting arrested ("Pinched") or knocked out ("Lights Out") costs carried
  cash, fees, crew availability and time; it never deletes the save.
- **ASSUMPTION — Session shape:** each night lasts about 9 real minutes plus a 1–2 minute day phase, so a 15–30
  minute sitting covers 2–3 nights and always ends on an autosave.
- **ASSUMPTION — City:** procedurally assembled from a seed with fixed district placement. New games use a curated
  default seed; a custom or random seed can be entered.
- **ASSUMPTION — Traffic:** right-hand traffic, two-lane streets (one lane per direction).
- **ASSUMPTION — Saves:** three local save slots in `localStorage`, autosave at dawn and when saving in a safehouse,
  plus JSON export/import.
- **ASSUMPTION — Language:** English only; single player; no backend, accounts, telemetry or ads.

### 0.3 Implementation plan

Gutter Crown is a TypeScript single-page app bundled by Vite. A custom Canvas 2D engine renders a seeded,
procedurally assembled city (tile grid plus road and sidewalk graphs) with vector-drawn characters and cars and a
half-resolution lighting pass, while Preact (React-compatible, ~4 KB) drives DOM overlays for the HUD, opportunity
cards, minigames and management screens. Every tunable (items, crew roles and traits, districts, factions,
vehicles, heat, minigames, encounters, progression) lives in typed JSON tables validated at boot and in tests; game
systems (AI, driving, witnesses and heat, the encounter director, crew, turf, economy, night cycle) read only from
those tables, and the GDD tables are generated from and cross-checked against them. Progress persists to
versioned, migratable `localStorage` slots. Vitest covers the deterministic systems (RNG, city generation, heat,
director, economy, saves, minigame logic) and a Playwright script smoke-tests the production build in headless
Chromium. A GitHub Actions workflow type-checks, tests, builds and deploys `dist/` to GitHub Pages on every push to
the default branch, giving the public URL; the same static bundle deploys unchanged to Netlify, Cloudflare Pages or
Vercel.

---

# Part A — Product and technical proposal

## A.1 Product summary

| | |
|---|---|
| Genre | Top-down crime sandbox with light management |
| Session | 15–30 minutes (2–3 nights), resumable indefinitely |
| Player fantasy | Street hustler → crew boss → Kingpin of Port Calder |
| Core verbs | Walk, drive, steal, fight, flee, hide, talk, intimidate, recruit, manage |
| Win state | Capture all four rival districts → "Crowned" ending, then endless Kingpin play |
| Distribution | Static web app at a public URL; about 132 KB gzipped first load (measured by `npm run smoke`); no install |

## A.2 Stack recommendation

**Recommendation: Option 1's architecture — TypeScript + a component UI + Canvas — built with Vite, Canvas 2D for
the world, and Preact as a React-API-compatible UI runtime.**

| Option | Fit | Verdict |
|---|---|---|
| 1. TypeScript + React + Canvas | Canvas renders the world; components handle text-heavy UI (crew, shops, reports). | **Chosen**, with Preact (same API, ~4 KB vs ~45 KB gzipped for React DOM) to keep the first load small. |
| 2. TypeScript + PixiJS | Fast WebGL batching, but the world is a few hundred flat vector shapes per frame; Canvas 2D handles that well under budget, and menus would still need a DOM layer. | Not needed at this entity count; adds ~120 KB. |
| 3. TypeScript + Phaser | Batteries included (scenes, arcade physics, tweens), but ~1 MB minified, we would use little of it, its UI story is weak, and logic coupled to Phaser is harder to unit-test. | Too heavy for the benefit. |
| 4. Three.js / WebGL | 3D offers no gameplay advantage for a readable top-down crime sandbox. | Rejected. |
| 5. Plain HTML/CSS/JS | Lightest, but untyped data-driven systems with 9 interlocking tables are where TypeScript pays for itself. | Rejected for maintainability; we keep its spirit (no engine, tiny runtime). |

Why this wins: tiny download, no engine lock-in, every system is plain TypeScript that runs in Node for tests,
and Canvas 2D gives crisp vector rendering at any zoom and device pixel ratio.

## A.3 Architecture

```
index.html ─ main.tsx
  ├─ ui/ (Preact)            App, HUD (15 Hz), opportunity card, screens, minigame modal, observable store
  ├─ game/                   Game: owns the Career (persistent) and the night's state, the loop, a spatial grid
  │                          and an event bus; career, saves, player control, car physics
  ├─ core/                   rng (seeded streams), math, input (KeyboardEvent.code), camera
  ├─ world/                  citygen (tiles, roads, sidewalks, buildings, POIs, props), collision, line of sight, nav
  ├─ entities/               Character, Vehicle (shots live in Game, props in the city)
  ├─ ai/                     pedestrians, traffic and shared driving (cruisers, racers), police, gangs, crew
  ├─ systems/                combat and reactions, witnesses & heat, the encounter director, the approach runner,
  │                          interaction cards, rules, crew abilities, economy & turf, safehouse, night & report
  ├─ minigames/              6 minigames: pure logic + canvas draw
  ├─ render/                 city, sprites, lighting, FX, icons, minimap
  ├─ audio/                  WebAudio synthesis
  └─ data/                   *.json tables + types + loader + validation (at boot and in tests)
```

- **Loop:** `requestAnimationFrame`, variable timestep clamped to 50 ms; car physics runs two substeps per frame.
  AI thinks every frame; sight checks only look at characters the spatial grid returns near the target.
- **Simulation bubble:** pedestrians and traffic exist only within about 1,200–1,350 units of the player (or on
  screen) and are recycled;
  parked cars, gang hangouts and encounters are anchored to the map and spawn when the player approaches.
- **Data-driven:** encounters, crimes, items, roles, traits, vehicles and heat rules are JSON. Code implements a
  small set of *resolution types* (minigame, check, combat, instant, channel, chase, delivery, race, escape,
  evade, breach, stages) and *actor behaviours*; content is data.
- **Determinism:** a seeded PRNG (sfc32) with named sub-streams: the city uses `seed`, each night uses
  `(seed, night)`, and the encounter director uses `(seed, night, tick)`. Same seed and context → same city and
  same encounter picks (tested).
- **UI bridge:** a tiny observable store. The HUD re-reads the game state 15 times a second; modal screens pause the
  simulation.

## A.4 Performance budget

| Item | Budget |
|---|---|
| First load | ≤ 350 KB gzipped (JS + CSS + data); no images, fonts or audio files |
| Frame time | ≤ 8 ms simulation + render on a mid-range laptop at 1080p |
| Entities | ≤ 70 pedestrians, ≤ 28 traffic cars, ≤ 90 parked cars (sleeping), ≤ 24 police officers and ≤ 10 police vehicles (`heat.json → budget`), ≤ 30 gang members |
| Rendering | View-culled vector drawing with batched paths; lighting at half resolution with pre-rendered light sprites; canvas backing store capped at ~2560×1440 |

## A.5 Persistence

Versioned JSON in `localStorage` (`gutter-crown/save/<n>` for slots 1–3, stored as n = 0–2, plus `gutter-crown/settings`). The city
is regenerated from the seed, so saves stay small (a few KB). A `migrate()` step upgrades older versions;
corrupt saves are detected and reported instead of crashing. Export/import as a JSON file.

## A.6 Build, hosting and public access

- `npm run dev` (Vite dev server), `npm test` (Vitest), `npm run build` (type-check + production bundle in
  `dist/`), `npm run preview`, `npm run smoke` (Playwright run against the production build).
- Vite uses a relative base (`./`), so the same `dist/` works at a domain root or a sub-path such as
  `https://<user>.github.io/crimegame/`.
- **Primary host: GitHub Pages.** `.github/workflows/deploy.yml` runs type-check, tests, build and the smoke test on
  every push and pull request; on the default branch it then uploads `dist/`, deploys it with
  `actions/deploy-pages` and checks that the live page and its assets load.
- **Alternatives:** Netlify, Cloudflare Pages and Vercel need only "build command `npm run build`, output
  directory `dist`" (see `docs/DEPLOY.md`).

---

# Part B — Game design

## B.1 Pillars

| Brief goal | How Gutter Crown delivers it |
|---|---|
| A living city | Pedestrians walk sidewalks and cross at crosswalks, traffic drives a lane graph, gangs loiter and patrol their turf and brawl at borders, police patrol on foot and in cruisers, shopkeepers mind their doors. |
| Improvised opportunities | The encounter director seeds 36 data-defined encounter types around the player; every person, parked car and shop door is also a systemic target. Nothing is mandatory. |
| Readable risk and reward | Every target shows payout, danger, heat cost, live witness count and per-approach odds before you commit. |
| Lightweight minigames | Six short minigames (the timed ones allow 6–35 s), each tied to a crew role; Esc always backs out. |
| A useful crew | Six roles with passives, a hotkey ability and approach unlocks (e.g., hack an ATM only with a rig or a Hacker). |
| Escalating consequences | Rep tiers raise police strength and rival toughness; district heat brings stings, checkpoints and lockdowns; hit rivals retaliate. |
| Fast, repeatable play | 9-minute nights, a quick day phase, autosave every dawn. |

## B.2 Core loops and session structure

- **Moment (seconds):** spot a marker → read its card → pick an approach (or walk away) → resolve
  (minigame, check, fight, drive) → deal with witnesses and police → bank or keep pushing.
- **Night (≈9 min):** 21:00–05:00 in Port Calder. Cash earned on the street is **carried** and at risk until
  you reach a safehouse or the night ends. Pinched = lose all carried cash; Lights Out = lose half.
- **Day phase (1–2 min):** Night Report (earnings, wages, rackets, heat decay, rival moves, crew changes) → safehouse
  management (crew, party, assignments, stash and loadout, upgrades, turf) → autosave → next night.
- **Career (2–3 hours to the crown):** rep tiers unlock bigger crimes, crew slots and weapons; weaken each rival's
  control, beat its boss, take the district; capture all four → Crowned, then free play continues.

Target pacing (playtest goal): Hustler during night 1–2, first district captured by night 3–5, Crowned around night
12–16.

## B.3 Perspective, camera and controls

**Perspective:** strict top-down (orthographic). Buildings are drawn as roofs with drop shadows; nothing
occludes the street except tree canopies, which turn translucent over the player.

**Camera:** follows the player continuously with critically damped smoothing and look-ahead (30 units in the facing
direction on foot; 0.35 s of velocity when driving). Zoom adapts to framing: on foot the view shows ≈620 world
units vertically; in a car it eases out to ≈900 units as speed rises, so you can see what is coming. The visible
area is the same on any screen size because zoom is derived from viewport height. Optional screen shake on
impacts (toggle in Settings).

**Reveal model:** the whole city is visible and mapped; what is *revealed by proximity* is opportunity. Encounter
markers fade in inside the notice radius (260 units; +40 % with a Lookout). Police vision cones are drawn while
you are wanted (or always with a Lookout). Off-screen objectives get edge-of-screen arrows.

**Boundaries without invisible walls:** Port Calder ends at physical, visible features: the bay (east) and harbor
(south) behind a seawall with railings, an elevated freeway embankment along the north, and a fenced rail yard on
the west. Every blocking surface in the game is a drawn object (building, fence, wall, water, container). A ring
road hugs the edge, and the minimap and city map show the coastline and fences.

**Identifying people and opportunities:**

| Who | Read at a glance |
|---|---|
| You | Your gang colour, white ring, facing notch |
| Your crew | Gang colour, blue ring, role badge above the head |
| Civilians | Muted varied clothing, no ring |
| Marks / encounter actors | Gold ring at the feet plus a floating category icon with danger pips |
| Shopkeepers | White apron, stand at shop doors |
| Police | Navy uniform, light-blue cap; "!" when alerted; vision cone while you are wanted |
| Gang members | Jacket and bandana in faction colour; red ring when hostile |
| Witnesses | "!" then a phone icon with a progress ring while they call it in |

Category icons: `$` money/theft · fist = fight/gang · key = vehicle/burglary · star = recruit · eye = contact/service ·
badge = police · crown = boss/heist. Danger is shown as 1–5 pips and a green→red tint, so the code does not rely on
colour alone.

**Controls** (physical key positions via `KeyboardEvent.code`, so AZERTY and QWERTZ players get the same layout):

| Action | On foot | In a car |
|---|---|---|
| Move / drive | WASD or arrow keys | W/↑ throttle, S/↓ brake and reverse, A/D or ←/→ steer |
| Sprint / handbrake | Shift (uses stamina) | Space |
| Attack / fire | Space | — |
| Interact / primary approach | E (or 1) | E (or 1) |
| Alternative approaches | 2 / 3 / 4 | 2 / 3 / 4 |
| Enter or exit vehicle (hotwire / carjack) | F | F |
| Cycle weapon / reload | Q / R | — |
| Use bandages or medkit / disguise kit | T / G | — |
| Crew abilities (party slots 1–3) | Z / X / C | Z / X / C |
| Horn | — | H |
| City map / Crew & stash | M / Tab | M / Tab |
| Pause | Esc or P | Esc or P |

Minigames use Space/E, arrows/WASD or 1–4 as noted in B.10; Esc backs out. All menus are keyboard-navigable
(arrows/Tab, Enter, Esc).

## B.4 The city of Port Calder

A 150×110-tile city (tile = 32 world units; 4,800 × 3,520 units) of six districts on a 3×2 layout, cut by a
grid of two-lane streets with 1-tile sidewalks, alleys inside blocks, and district borders running along streets.

<!-- generated:districts -->
| ID | District | Position | Style | Wealth ×payout | Police ×presence | Heat decay / dawn | Start heat | Controlled by |
|---|---|---|---|---|---|---|---|---|
| `hillcrest` | Hillcrest | NW | Estates: mansions, driveways, gardens | 1.8 | 1.4 | 12 | 15 | — (neutral) |
| `the_spire` | The Spire | N | Financial: towers, plazas, the bank | 1.6 | 1.6 | 10 | 20 | The Ivory Ledger |
| `neon_mile` | Neon Mile | NE | Nightlife: clubs, bars, casino, arcade | 1.25 | 1.1 | 14 | 12 | The Velvet Hand |
| `flats` | The Flats | SW | Projects: apartment slabs, courts, houses | 0.7 | 0.6 | 18 | 5 | — (your home turf) |
| `market_row` | Market Row | S | Market: rows of small shops, diners, pawn | 1.0 | 1.0 | 15 | 10 | The Copper Dogs |
| `dockside` | Dockside | SE | Docks: warehouses, container yards, piers | 0.95 | 0.75 | 15 | 8 | The Rust Saints |
<!-- /generated:districts -->

**Generation rules (seeded, tested):**
1. Boundary bands: rail yard (W), freeway embankment (N), bay (E), harbor (S); a ring road runs inside them.
2. Street lines are jittered per district style (blocks of 11–22 tiles); district borders and the ring road
   always exist; up to 18 % of interior street segments are removed to create T-junctions and large blocks,
   never disconnecting the road graph.
3. Blocks are filled by district style: towers and plazas (Spire), mansions with driveways (Hillcrest), slabs and
   courts (Flats), shop rows with a rear alley (Market Row), clubs, bars and lots (Neon Mile), warehouses,
   container stacks and piers (Dockside). Some blocks become parks or construction sites.
4. Guaranteed points of interest: player safehouse in every district (owned in The Flats at start), one rival HQ per
   rival district, two police stations, three clinics, two armories, two hardware stores, two outfitters, two chop
   shops, two paint shops, a bank in The Spire, jewelry stores, bars, an arcade and a diner.
5. Props: streetlights along sidewalks, dumpsters (hiding spots) in alleys, trees in parks and Hillcrest, neon
   signs on Neon Mile. Parked cars wait in parking lots, driveways, and on the aprons in front of police stations,
   chop and paint shops and warehouses.

Validation (tests): every district exists, every required POI exists, the road graph is connected, all edge tiles
are solid boundary, every door touches a walkable tile, every safehouse is reachable by road.

## B.5 People and AI

| Archetype | Behaviour summary |
|---|---|
| Civilian | Walks the sidewalk graph, crosses at crosswalks, idles at doors. Sees a crime → flees, then phones it in (witness). Downed → recovers after ~30 s and runs off. |
| Shopkeeper | Minds the door. Robbed → cowers, then reports unless silenced. |
| Gang member | Loiters at hangouts and patrols its district. Neutral unless the faction's aggression ≥ 60, you attacked one of them, or you are at their HQ. Fights rival factions at borders. |
| Police officer | Patrols in pairs (count scales with district police × heat tier × rep tier). Sees a crime → instant wanted. Chases via a flow field, arrests on contact, uses baton → taser → pistol → SMG by wanted level. |
| Police cruiser | Patrols the lane graph; responds via road-graph A*; pursues the player car (seek + whisker avoidance), rams at 3★+, forms roadblocks, drops officers near an on-foot suspect. |
| Tactical unit / helicopter | 4★ armored officers with SMGs from a van; 5★ helicopter whose spotlight tracks your last known position. |
| Crew member | Follows in formation, engages hostiles, rides in your car, uses role abilities on Z/X/C. Downed → injured. |
| Contact / recruit | Encounter actors (informant, doc, loan shark, recruits) who stand and wait or behave per encounter. |
| Traffic driver | Drives lanes, yields at intersections, brakes for obstacles, honks; carjacked → flees and reports. |

Perception: sight range 260 units at night, ×1.35 in streetlight, ×0.75 in darkness, minus 4 % per point of your
Stealth; line of sight is ray-cast on the tile grid (buildings block, people and cars do not).

## B.6 Vehicles and driving

**Driving model (arcade):** throttle accelerates along the heading up to top speed; steering rate scales with speed
(none when stopped, inverted in reverse); lateral velocity bleeds off by grip (handbrake cuts rear grip for drifts);
drag and braking. Cars collide with the world as three circles along their length (no tunnelling at top speed,
tested), bounce with damage proportional to impact speed, push each other by mass, and knock pedestrians down.
At 30 % durability a car smokes; at 0 it is wrecked and must be abandoned.

**Getting a car:**
- *Parked car:* F → Hotwire minigame (difficulty by class) or 2 → smash the window for the glovebox.
- *Occupied car (stopped or slow):* F → carjack (witnessed crime; the driver flees and reports).
- *Encounters:* idling vans, luxury cars, the foreman's pickup, the Wheelman's Getaway car.
- Stolen cars are **hot** once reported: police who see you in one raise you to 1★.

**Car economy:** chop shops buy cars at value × condition (never below 30 %); hot cars fetch ×0.8 and are refused
while you are wanted. Paint shops respray for $250: clears wanted if no officer can see you, and removes the hot
flag. Police cruisers and armored trucks cannot be chopped. The Garage upgrade stores one car (B.14).

**Traffic:** cars follow lanes between intersections, take Bezier turns, wait if an intersection is occupied
(3 s timeout), and brake for anything in a speed-scaled sensor box.

<!-- generated:vehicles -->
| ID | Model | Class | Top speed | Accel | Handling | Durability | Seats | Chop value |
|---|---|---|---|---|---|---|---|---|
| `pell_hatch` | Pell Hatch | compact | 290 | 230 | 3.1 | 80 | 4 | $300 |
| `corva_sedan` | Corva Sedan | sedan | 320 | 250 | 2.8 | 100 | 4 | $450 |
| `metro_cab` | Metro Cab | taxi | 315 | 245 | 2.8 | 100 | 4 | $380 |
| `brawler_gt` | Brawler GT | muscle | 380 | 320 | 2.5 | 110 | 4 | $900 |
| `vantage_s` | Vantage S | sports | 420 | 360 | 3.2 | 85 | 2 | $1600 |
| `haul_van` | Haul-Van | van | 260 | 190 | 2.3 | 150 | 4 | $500 |
| `teamster_pickup` | Teamster Pickup | pickup | 290 | 230 | 2.5 | 130 | 4 | $550 |
| `cpd_interceptor` | CPD Interceptor | police | 400 | 340 | 2.9 | 160 | 4 | not accepted |
| `vault_hauler` | Vault Hauler | armored | 240 | 160 | 2.0 | 400 | 2 | not accepted |
<!-- /generated:vehicles -->

## B.7 Crimes, opportunities and readouts

**Opportunity card** (bottom-centre, shown for the nearest interactable in front of you, never pauses the game):

```
┌ FAT WALLET ··························· [$] ●●○○○ ┐
│ A banker counting a thick fold of cash.            │
│ Payout $84–196   Heat +2 ★ if seen   Witnesses 3 (1 cop) │
│ [E] Lift the wallet   Pickpocket · Face helps · 78 % │
│ [2] Shake down        Intimidate · Muscle helps · 64 % │
└────────────────────────────────────────────────────┘
```

- **Payout** = base range × district wealth (× role/trait bonuses where listed).
- **Danger** 1–5 from data (combat cards also show enemy count).
- **Heat** = district heat points; **★ if seen** = wanted stars if a witness reports or an officer sees it.
- **Witnesses** = live count of people with line of sight inside sight range; cops highlighted.
- **Odds:** checks show exact percent; minigames show the effective difficulty after crew and items; missing
  requirements are greyed with the reason ("Needs Lockpick Set").

**Resolution types:** `minigame`, `check` (p = clamp(0.5 + 0.12 × (skill − DC), 5 %, 95 %), skill = your attribute +
party role bonus + item/outfit/trait bonuses − 1 in Lockdown districts), `combat` (down the targets; duels end at
low health instead of a knockout), `instant`, `channel` (hold position for N seconds; each second is a witness
check), `chase` (catch a fleeing target), `delivery` (bring yourself or a car to a marker), `race` (beat an AI
driver to a finish), `escape` (lose your wanted level), `evade` (get a set distance clear of the attackers and stay
clear for a few seconds), `breach` (blow an armored door with a Breaching Charge), `stages` (a sequence of the
above).

**Systemic crimes** (available on any matching target, defined in `encounters.json → systemic`): pickpocket or shake
down any pedestrian; rummage a downed person; hotwire or smash a parked car; carjack an occupied car; silence a
reporting witness; hide in a dumpster; chop or respray a car.

**Carried vs banked cash:** everything you earn is carried until you step into a safehouse or dawn arrives.

## B.8 Witnesses, heat and police

Three layers of heat:

1. **Wanted (0–5★, this night):** set when an officer sees a crime or when a witness finishes a report.
2. **District heat (0–100, persistent):** every crime adds heat to its district (half if unwitnessed); decays at dawn.
3. **Rep tier (persistent):** raises baseline police strength and rival toughness as you rise (B.15).

**Witnesses:** a crime emits an event with severity (stars), heat and a noise radius. Officers with line of sight
→ instant wanted. Civilians with line of sight flee for 1.5 s, then make a 4–7 s call (faster in hot districts).
Stop a call by knocking the caller down (another crime), silencing them (E: Nerve check, DC 2), or the Face's
Smooth Talk. Gunshots alert all police within 500 units. At most 24 officers and 10 police vehicles are on the
streets at once; dispatch, patrols and roadblocks wait for room.

<!-- generated:wanted -->
| ★ | Name | Foot officers | Cruisers | Tactical | Roadblocks | Helicopter | Police weapon | Escape (unseen) |
|---|---|---|---|---|---|---|---|---|
| 1 | Suspect | 2 | 1 | 0 | 0 | no | baton | 8 s |
| 2 | Pursuit | 4 | 2 | 0 | 0 | no | taser | 11 s |
| 3 | Manhunt | 5 | 3 | 0 | 1 | no | pistol | 15 s |
| 4 | Tactical | 6 | 3 | 2 | 2 | no | pistol | 19 s |
| 5 | Citywide | 7 | 4 | 3 | 2 | yes | smg | 24 s |
<!-- /generated:wanted -->

**Escaping:** while no officer, cruiser or spotlight sees you, the escape meter fills; when full, wanted drops to
0. Being seen resets it. Hiding spots fill it 2.5× faster; Blackout counts as unseen; entering your safehouse unseen
clears wanted at once (the door opens while wanted only when no officer sees you); a paint shop respray clears it
if unseen; a disguise kit removes 2★ if unseen; the Wheelman's
Getaway drops 1★. Police search around your last known position (shown on the minimap).

**Arrest ("Pinched"):** an officer within 22 units fills a cuff meter over 1.4 s unless you sprint away or fight;
in a car, staying below 40 units/s for 2 s next to an officer ends the chase; 0 health with police within
300 units also ends it. Consequences: lose all carried cash, pay 10 % of banked cash (min $100; Lawyer halves it),
party crew jailed 2 nights (Lawyer −1), district heat −25, released at the precinct one hour later with at least
50 % health.

**Knocked out ("Lights Out"):** 0 health with no police near → wake at the nearest clinic one hour later with 50 %
health and half your carried cash gone; crew downed in that fight are injured.

**Dawn and overtime:** dawn ends the night only when you are not wanted. After 05:00 escape meters fill 1.5× slower
(OVERTIME).

<!-- generated:heat-tiers -->
| District heat | Tier | Patrol × | Witness call speed × | Effects |
|---|---|---|---|---|
| 0–24 | Calm | 1.0 | 1.0 | — |
| 25–49 | Watchful | 1.3 | 1.15 | Crooked Cop encounters appear |
| 50–74 | Hot | 1.7 | 1.3 | Undercover stings and checkpoints appear |
| 75–100 | Lockdown | 2.2 | 1.45 | Stings and checkpoints double; seen crimes start at +1★; checks −1 |
<!-- /generated:heat-tiers -->

Dawn decay per district = district decay (10–18) + 8 if you committed no crime there that night, ×1.5 with the
Lawyer, +5 everywhere once the Ivory Ledger falls.

<!-- generated:crimes -->
| Systemic crime | Wanted if seen | District heat |
|---|---|---|
| `assault` | 1 | 4 |
| `assault_police` | 2 | 10 |
| `down_police` | 3 | 15 |
| `gunfire` | 2 | 6 |
| `carjack` | 1 | 5 |
| `car_theft` | 1 | 4 |
| `vehicular_assault` | 1 | 5 |
| `police_car_theft` | 3 | 15 |
| `pickpocket` | 1 | 2 |
| `mugging` | 1 | 5 |
| `rummage` | 1 | 2 |
| `theft` | 1 | 3 |
| `burglary` | 1 | 6 |
| `robbery` | 1 | 7 |
| `alarm` | 1 | 4 |
<!-- /generated:crimes -->

## B.9 Combat

Stylized and non-lethal: hits knock people back and flash them; at 0 health they go **down** (stars spin) and
recover later. Melee hits everything in an arc in front of you (100–120° by weapon). Guns fire projectiles with
travel time, aim
along your facing with a 25° auto-aim assist to the nearest hostile, and are loud (gunfire crime). Armor absorbs
damage first. Crew and gangs scale with rep tier (B.15).

<!-- generated:weapons -->
| ID | Weapon | Type | Damage | Cooldown | Magazine | Range | Arc / spread | Price | Tier |
|---|---|---|---|---|---|---|---|---|---|
| `fists` | Fists | melee | 10 | 0.4 s | — | 20 | 100° arc | — | 0 |
| `brass_knuckles` | Brass Knuckles | melee | 14 | 0.36 s | — | 20 | 100° arc | $120 | 0 |
| `bat` | Baseball Bat | melee | 20 | 0.55 s | — | 26 | 120° arc | $180 | 0 |
| `crowbar` | Crowbar | melee | 16 | 0.5 s | — | 24 | 110° arc | $150 | 0 |
| `pistol` | Snub Pistol | ranged | 24 | 0.33 s | 6 | 420 | 3° spread | $650 | 1 |
| `shotgun` | Street Sweeper | ranged | 6×9 | 0.85 s | 5 | 220 | 18° spread | $1600 | 2 |
| `smg` | Typewriter SMG | ranged | 11 | 0.09 s | 30 | 360 | 7° spread | $2600 | 3 |
<!-- /generated:weapons -->

## B.10 Minigames

Each minigame runs in a modal over a paused world and lasts seconds, not minutes: a lock allows 25 s, a safe
25–35 s, a hack's trace runs 8–10 s and a hotwire's input 6–8 s; the lift ends when the mark's suspicion fills and
Pressure when the tries run out. Each has five difficulty levels (0–4) and is modified by one crew role, an
attribute and sometimes an item. Esc backs out (counts as a failed attempt).

<!-- generated:minigames -->
| ID | Name | Controls | Goal | Crew role | Attribute | Item |
|---|---|---|---|---|---|---|
| `lockpick` | Pin Tumbler | Space / E | Set each pin while the marker crosses the shear line; misses break picks. | Fingers | Stealth | Lockpick Set (+1 pick) |
| `safecrack` | Dial Work | A/D or ←/→, Space | Turn the dial, feel for the click, lock in each number before time runs out. | Fingers | Tech | Stethoscope (+1 tolerance) |
| `pickpocket` | The Lift | Space | Grab when the cursor is in the slack zone before the mark's suspicion fills. | Face | Stealth | — |
| `hack` | Packet Sync | Arrow keys / WASD | Enter the packet sequence before the trace completes; mistakes cost time. | Hacker | Tech | Hacking Rig (required for ATM jobs) |
| `hotwire` | Spark & Wire | 1–4 or arrows | Memorise the wire sequence as it sparks, then repeat it. | Wheelman | Tech | Slim Jim (−1 wire) |
| `intimidate` | Pressure | Hold Space, release | Build pressure and release inside the breaking band; overshoot and they snap. | Muscle | Nerve | — |
<!-- /generated:minigames -->

Difficulty tables (pins, speeds, zones, tolerances, time limits) are in `minigames.json`. Attributes: Stealth
widens the lockpick zone 2 % per point and slows the mark's suspicion 5 % per point; Tech adds 1 s per point to a
safe's time, 6 % per point to a hack's trace and 5 % per point to a hotwire's flash; Nerve widens the intimidate band
5 % per point. Outcomes: success, failure, and *critical* (a flawless run) which adds 25 % payout.

## B.11 Encounters

**Director rules:** every 6 s the director may spawn one encounter if fewer than 4 are active. It filters
definitions by district (current and adjacent), hour window, district heat range, rep tier, requirements (faction
alive, in a vehicle, crew jailed, flags) and cooldown, then makes a weighted pick from the seeded stream
`(seed, night, tick)`. It anchors the encounter at a matching location 350–900 units away (off-screen when possible).
Idle encounters expire (90–180 s). *Fixed* encounters live on buildings (shops, the bank, jewelry stores, HQs) with
per-building nightly cooldowns. *Triggered* encounters respond to the simulation (ambushes from aggression, snitches
after big crimes, tipped-off trucks). An ambush starts as a fight; getting far enough away for long enough also
ends it. A Chop Shop Order pays its rep and heat on delivery. Payouts below are base values × district wealth.

<!-- generated:encounters -->
| # | ID | Encounter | Type | Tier | Where / when | Approaches → resolution | Base payout | Danger | Heat | Crew edge |
|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `fat_wallet` | Fat Wallet | street · dynamic | 0 | Sidewalks, any district (rich districts weighted) | Lift the wallet → minigame pickpocket L1 · Shake down → minigame intimidate L1 | $60–140 / $80–170 | 1 | +2 (★1 if seen) / +5 (★1 if seen) | Face, Muscle |
| 2 | `last_call_stumbler` | Last Call Stumbler | street · dynamic | 0 | Bar doors, 23:00–04:00 | Lift the wallet → minigame pickpocket L0 · Pour them into a cab → instant | $30–90 / $10–25 | 1 | +1 (★1 if seen) / −4 | Face |
| 3 | `lost_tourist` | Lost Tourist | street · dynamic | 0 | Sidewalks | Guided tour → check Charm DC4 · Lift the wallet → minigame pickpocket L1 · Point the way → instant | $90–200 / $50–120 / $5–20 | 1 | +2 / +2 (★1 if seen) / 0 | Face |
| 4 | `idling_van` | Idling Delivery Van | vehicle · dynamic | 0 | Lots and alleys | Take the van → instant · Swipe a package → instant | car + $150–300 cargo / $30–100 | 1 | +4 (★1 if seen) / +2 (★1 if seen) | — |
| 5 | `unattended_luxury` | Unattended Luxury Car | vehicle · dynamic | 1 | Lots and driveways (Hillcrest, Spire, Neon Mile) | Hotwire → minigame hotwire L2 · Smash & grab → instant | car / $60–180 | 2 | +5 (★1 if seen) / +4 (★1 if seen) | Wheelman |
| 6 | `atm_service` | ATM Service Window | theft · dynamic | 1 | ATM walls (Market Row, Spire, Neon Mile) | Jack the ATM → minigame hack L2 (Hacking Rig or Hacker) · Grab the cassette → instant | $180–380 / $250–450 | 2 | +8 / +12 (★2) | Hacker |
| 7 | `dark_house` | Dark House | burglary · dynamic | 1 | House doors, 22:00–04:00 | Pick the back door → minigame lockpick L2 (Lockpick Set) · Kick it in → check Brawn DC3 (Crowbar +2) | $150–380 / $120–300 | 2 | +6 / +9 (★1 if seen) | Fingers, Muscle |
| 8 | `construction_copper` | Copper at the Site | theft · dynamic | 0 | Construction sites | Strip the copper → channel 5 s · Hotwire the foreman's pickup → minigame hotwire L1 | $80–180 / car + $100–200 cargo | 1 | +4 (★1 if seen) / +4 (★1 if seen) | Lookout, Wheelman |
| 9 | `card_game` | Back-Room Card Game | racket · dynamic | 1 | Bar and club doors, 22:00–04:00 | Play crooked → check Charm DC4 ($100) · Rob the table → minigame intimidate L3 (fail → fight) | $250–400 / $300–600 | 3 | 0 / +10 (★1 if seen) | Face, Muscle |
| 10 | `loan_shark_job` | Loan Shark's Errand | racket · dynamic | 0 | Sidewalks (Flats, Market Row, Dockside) | Collect the debt → chase 60 s | $120–240 | 2 | +3 | Lookout |
| 11 | `rival_patrol` | Rival Patrol | gang · dynamic | 0 | Rival turf sidewalks | Jump them → combat (both sides) · Stare them down → check Nerve DC4 (fail → fight) | $40–120 | 3 | +4, turf −6 / 0 | Muscle |
| 12 | `rival_stash` | Rival Stash House | gang · dynamic | 1 | Rival turf buildings | Raid it → combat (both sides) · Slip in the back → minigame lockpick L3 (Lockpick Set; fail → fight) | $300–650 / $200–450 | 4 | +8, turf −12 / +4, turf −8 | Muscle, Fingers |
| 13 | `rival_tag` | Rival Tag | gang · dynamic | 0 | Rival turf walls | Paint over it → channel 3 s (Spray Can) | — | 1 | +2, turf −4 | Lookout |
| 14 | `alley_handoff` | Back-Alley Handoff | gang · dynamic | 1 | Alleys in rival turf | Rip them off → combat (both sides) · Call it in → instant | $200–480 | 3 | +6, turf −6 / −10, turf −5 | Muscle |
| 15 | `turf_brawl` | Turf War Brawl | gang · dynamic | 1 | Rival turf sidewalks | Wade in → combat (both sides) · Back the locals → combat (outsiders only) | $60–160 | 3 | +6, turf −4, rival turf −4 / +4, turf +2, rival turf −6 | Muscle |
| 16 | `rival_ambush` | Ambush! | gang · triggered | 1 | Near you when a faction's aggression ≥ 40 | Fight back → combat (both sides) · Get clear → evade (520 units clear for 6 s) | $50–150 | 4 | +4, turf −6 / 0 | Muscle, Wheelman |
| 17 | `crooked_cop` | Crooked Cop | police · dynamic | 0 | Lots and roads, district heat ≥ 25 | Lose the paperwork → instant ($120 × heat tier) · Buy patrol routes → instant ($150) | — | 1 | −20 / 0 | Face |
| 18 | `undercover_sting` | Too-Good Mark | police · dynamic | 1 | Sidewalks, district heat ≥ 50 | Lift the wallet → sting (looks like minigame pickpocket L1) · Shake down → sting (looks like minigame intimidate L1) · Out the cop → instant (only once detected: Lookout or Stealth DC5) | — | 2 | +10 (★2) / +10 (★2) / −5 | Lookout |
| 19 | `checkpoint` | Police Checkpoint | police · dynamic | 1 | Roads, district heat ≥ 50 | Grease the sergeant → instant ($200) · Pass within sight in a hot car or while wanted → ★2 | — | 2 | 0 | Face |
| 20 | `snitch` | The Snitch | police · triggered | 1 | After a ★2+ crime: a witness walks to the precinct | Lean on them → minigame intimidate L2 · Hush money → instant ($150) · They reach the precinct → heat +20, ★1 | — | 1 | 0 / 0 | Muscle, Face |
| 21 | `barroom_brawler` | Barroom Brawler | recruit · dynamic | 0 | Bar doors (Flats, Dockside, Market Row) | Square up → combat (fist duel) (joins free) · Buy a round → check Charm DC3 ($60; signing fee) | Muscle recruit | 2 | 0 / 0 | — |
| 22 | `street_racer` | Street Racer | recruit · dynamic | 0 | Roads; you must be driving | Race to the finish → race (driving; joins free) · Make an offer → instant (signing fee ×1.5) | Wheelman recruit + $100–200 | 2 | 0 / 0 | — |
| 23 | `arcade_hacker` | Arcade Hacker | recruit · dynamic | 1 | Arcade and club doors (Neon Mile, Spire) | Beat their high score → minigame hack L2 (joins free) · Pay their rate → instant (signing fee ×1.2) | Hacker recruit | 1 | 0 / 0 | — |
| 24 | `rooftop_watcher` | Rooftop Watcher | recruit · dynamic | 0 | Sidewalks (Flats, Market Row, Dockside) | Lose a patrol → escape ★1 within 90 s (joins free) · Hire them → instant (signing fee) | Lookout recruit | 2 | 0 / 0 | — |
| 25 | `smooth_operator` | Smooth Operator | recruit · dynamic | 1 | Sidewalks and club doors | Out-hustle them → check Charm DC5 (fail −$50; joins free) · Make an offer → instant (signing fee ×1.2) | Face recruit | 1 | 0 / 0 | — |
| 26 | `old_safecracker` | Retired Safecracker | recruit · dynamic | 2 | Diner and bar doors | Show your touch → minigame safecrack L2 (joins free) · Pay the retainer → instant (signing fee ×1.3) | Fingers recruit | 1 | 0 / 0 | — |
| 27 | `informant` | Informant | service · dynamic | 1 | Alleys and sidewalks | Truck schedule → instant ($300; tier 2) · Bank blueprints → instant ($900; tier 3) · Who's hiring? → instant ($80) | intel | 1 | 0 / 0 / 0 | — |
| 28 | `street_doc` | Street Doc | service · dynamic | 0 | Alleys | Patch me up → instant ($60) · Treat the crew → instant ($150; crew injured) | healing | 1 | 0 / 0 | — |
| 29 | `chop_order` | Chop Shop Order | vehicle · dynamic | 0 | Sidewalks near shops | Take the order → delivery (the requested model to any chop shop before dawn) | 2× car value | 1 | +2 | Wheelman |
| 30 | `getaway_gig` | Getaway Gig | vehicle · dynamic | 1 | Roads; you must be driving | Take the gig → stages: delivery (pickup, 75 s) → escape ★2 → delivery (dropoff, 90 s) (driving) | $350–700 | 3 | +8 | Wheelman |
| 31 | `armored_truck` | Armored Truck | heist · triggered | 2 | Banks and shopfronts (tip or rare) | Hit it → stages: combat (both sides) → minigame safecrack L3 (or a Breaching Charge) · Inside man → check Charm DC6 ($500) | $1200–2600 / $900–1800 | 4 | +20 (★3) / +8 | Muscle, Fingers, Face |
| 32 | `bank_job` | The Calder Bank Job | heist · fixed | 3 | The Spire bank; needs Bank Blueprints | Quiet job → stages: minigame hack L3 → minigame safecrack L4 → escape ★4 (Bank Blueprints) · Loud job → stages: combat (both sides) → breach (Breaching Charge) → escape ★5 (Bank Blueprints; Breaching Charge) | $4000–8000 / $3500–7000 | 5 | +35 / +45 | Hacker, Fingers, Wheelman |
| 33 | `jewelry_job` | Jewelry Store After Hours | heist · fixed | 2 | Jewelry stores, 23:00–04:00 | Quiet entry → stages: minigame hack L2 → minigame lockpick L3 (Lockpick Set) · Smash & grab → instant | $600–1300 / $350–800 | 3 | +14 / +18 (★2) | Hacker, Fingers |
| 34 | `rob_store` | Hold-Up | robbery · fixed | 0 | Corner stores, liquor stores, diners | Hold up the register → minigame intimidate L1 · Five-finger discount → check Stealth DC3 | $70–180 / $20–60 | 2 | +7 (★1 if seen or reported) / +2 | Muscle |
| 35 | `extort_store` | Protection Pitch | racket · fixed | 0 | Small shops where no rival holds > 50 % | Lean on them → minigame intimidate L2 · Sell them insurance → check Charm DC4 | racket $40–80 / $30–60 per night | 2 | +5 / +1 | Muscle, Face |
| 36 | `boss_showdown` | Boss Showdown | gang · fixed | 0 | Rival HQ when its control ≤ 25 % | Storm the HQ → combat (boss) · Buy them out → check Charm DC6 ($3000; fail → fight) | district + $500–1200 | 5 | +15 / 0 | Muscle |
<!-- /generated:encounters -->

## B.12 Crew

Recruit through encounters (B.11) or the Informant's "Who's hiring?". Each recruit has a role, five attributes
(1–10, skewed to the role), one or two traits, a level (1–5), loyalty, a nightly wage and an appearance.

<!-- generated:roles -->
| ID | Role | Passive | Ability (cooldown) | Minigames / checks helped | Wage | Signing fee |
|---|---|---|---|---|---|---|
| `muscle` | Muscle | +15 % party melee damage; +40 max HP for the Muscle | Back Off (30 s): knock back and stagger hostiles within 90 units | intimidate; Brawn, Nerve checks | $60 | $250 |
| `wheelman` | Wheelman | +8 % top speed and −20 % damage to your car while they ride | Getaway (150 s): a Brawler GT pulls up on the nearest road; getting in drops 1★ | hotwire | $70 | $300 |
| `hacker` | Hacker | ATM jobs without a rig; alarms shown on cards | Blackout (60 s): 15 s of darkness within 300 units — you count as unseen, witness sight halved | hack; Tech checks | $80 | $350 |
| `lookout` | Lookout | Notice radius +40 %; police cones always visible; detects stings | Scan (25 s): ping opportunities, police and witnesses within 700 units for 10 s | Stealth checks | $50 | $200 |
| `face` | Face | Bribes, fees and recruit costs −20 % | Smooth Talk (45 s): cancel witness calls within 220 units; clears ★1 | pickpocket; Charm checks | $70 | $300 |
| `fingers` | Fingers | Burglary, safe and heist payouts +10 % | Quick Hands (90 s): the next lockpick, safecrack or hotwire succeeds instantly | lockpick, safecrack | $70 | $320 |
<!-- /generated:roles -->

**Level bonus** b by level 1–5: 1, 1, 2, 2, 3 (XP thresholds 0, 100, 250, 500, 900). Checks get +b; minigame
modifiers scale with b; each level adds 8 max HP and 15 % to wage. Crew earn XP equal to the rep of jobs done with
them in the party, or 40 XP per night on the Train assignment.

<!-- generated:traits -->
| ID | Trait | Effect |
|---|---|---|
| `hothead` | Hothead | +20 % melee damage; crimes with them in the party +15 % heat |
| `cool_head` | Cool Head | Crimes with them in the party −15 % heat |
| `greedy` | Greedy | Wage +30 %; loyalty −2 each night |
| `loyal` | Loyal | Never walks out; loyalty losses halved |
| `lightfoot` | Lightfoot | +12 % move speed; +1 Stealth on checks |
| `gearhead` | Gearhead | +10 % handling for your car while they ride; one fewer hotwire spark |
| `night_owl` | Night Owl | +1 on all checks after 01:00 |
| `loose_lips` | Loose Lips | 10 % chance each dawn: +10 heat in a random district |
| `tough` | Tough | +30 max HP; injuries heal one night sooner |
| `ex_cop` | Ex-Cop | Escape meters fill 15 % faster while they are in the party |
<!-- /generated:traits -->

- **Party:** take 1–3 crew into the night (party size is capped by rep tier, B.15). They follow, fight, ride with
  you (a 2-seat car leaves extra crew to make their own way home), and fire abilities on Z / X / C; every ability
  is centred on you. A recruit hired on the street joins the party at once if there is room, otherwise they wait at
  the safehouse.
- **Loyalty (0–100, start 60):** +3 per paid night, +5 per score ≥ $1,000 with them; −25 if unpaid, −10 if jailed,
  −5 if injured. Below 15 at dawn they walk out (Loyal never does).
- **Status:** ready, injured (2 nights, Tough −1, Med Bay heals twice as fast) or jailed (2 nights, Lawyer −1;
  bail at the safehouse for $200 × nights left).
- **Assignments for crew left home:** Rest (loyalty +3, injuries heal an extra night), Hustle ($30–90 × The Flats
  wealth, 10 % chance of +5 heat there), Guard rackets (each guard protects 3 rackets from rival hits), Train
  (+40 XP).
- **Customization:** gang name and colour (your outfit, crew jackets, tags and turf on the map); per member: name,
  nickname, jacket colour, hat (none, cap, beanie, fedora, bandana) and weapon: any weapon type you own (crew guns
  never run dry and do not use your ammo).

## B.13 Rival factions and turf

<!-- generated:factions -->
| ID | Faction | Home district | Colour | Start control | Boss | Tribute / night after capture | Capture perk |
|---|---|---|---|---|---|---|---|
| `rust_saints` | The Rust Saints | Dockside | #e8742a | 70 % | Margo "Saint Mags" Dunleavy | $220 | +20 % chop shop payouts |
| `copper_dogs` | The Copper Dogs | Market Row | #2fc3a8 | 65 % | Rook Halloran | $200 | +25 % racket income |
| `velvet_hand` | The Velvet Hand | Neon Mile | #b45cff | 75 % | Lucien Vale | $260 | Bribes and recruit fees −20 % |
| `ivory_ledger` | The Ivory Ledger | The Spire | #e9e2c6 | 85 % | Celia "The Accountant" Marsh | $350 | All district heat decays +5 per dawn |
<!-- /generated:factions -->

- **Control (0–100 %)** falls when you hurt a faction: −1 per member downed (max −10 per night from street fights),
  plus encounter values (tags −4, patrols −6, handoffs −6, stash houses −12…). It regenerates +3 per night if
  untouched.
- **Aggression (0–100)** rises as you hit a faction (+5 per member downed, encounter values) and falls 15 per night.
  At ≥ 40 they send ambushes (weight grows with aggression); at ≥ 60 members attack you on sight; their racket hits
  (25 % per racket per night in their district unless guarded) also need aggression ≥ 40.
- **Boss Showdown:** at ≤ 25 % control the HQ opens the boss_showdown encounter. Win → the district is yours: its
  safehouse unlocks, nightly tribute starts, the perk applies, +250 rep, and its gang leaves the streets.
- **Crowned:** capture all four → victory screen, then Kingpin free play (police ×1.2 on top of tier scaling).
- The Flats starts as your neutral home turf; Hillcrest is neutral (heavy police). Both can hold rackets.

## B.14 Economy, items, shops and safehouses

<!-- generated:items -->
| ID | Item | Category | Effect | Price | Tier | Sold at |
|---|---|---|---|---|---|---|
| `ammo_pistol` | Pistol Rounds | ammo | +18 Snub Pistol rounds | $60 | 1 | Armory |
| `ammo_shotgun` | Shells | ammo | +10 Street Sweeper shells | $90 | 2 | Armory |
| `ammo_smg` | SMG Mags | ammo | +60 Typewriter rounds | $120 | 3 | Armory |
| `vest_light` | Padded Vest | armor | Armor 35 | $300 | 0 | Armory |
| `vest_heavy` | Plated Vest | armor | Armor 70 | $900 | 2 | Armory |
| `lockpick_set` | Lockpick Set | tool | Required to pick locks; +1 pick | $200 | 0 | Hardware |
| `slim_jim` | Slim Jim | tool | Hotwire: one fewer wire | $180 | 0 | Hardware |
| `spray_can` | Spray Can | tool | Paint over rival tags (5 uses) | $25 | 0 | Hardware |
| `hacking_rig` | Hacking Rig | tool | Required for ATM jobs without a Hacker; +1 Tech | $700 | 1 | Hardware |
| `stethoscope` | Stethoscope | tool | Safecrack tolerance +1 | $350 | 1 | Hardware |
| `police_scanner` | Police Scanner | tool | Police always on the minimap | $900 | 1 | Hardware |
| `breaching_charge` | Breaching Charge | tool | Opens armored doors and vaults instantly (loud, single use) | $500 | 3 | Armory |
| `bandages` | Bandages | consumable | Heal 30 (T) | $40 | 0 | Clinic |
| `medkit` | Medkit | consumable | Heal 75 (T) | $120 | 0 | Clinic |
| `disguise_kit` | Disguise Kit | consumable | −2★ if no officer can see you (G) | $200 | 1 | Outfitter |
| `outfit_street` | Street Clothes | outfit | No modifier | — | 0 | — |
| `outfit_hoodie` | Hoodie | outfit | Witness calls take 30 % longer | $120 | 0 | Outfitter |
| `outfit_tracksuit` | Tracksuit | outfit | Sprint +8 %, stamina regen +20 % | $150 | 0 | Outfitter |
| `outfit_suit` | Sharp Suit | outfit | +1 Charm | $400 | 1 | Outfitter |
| `outfit_leather` | Leather Jacket | outfit | Damage taken −10 % | $350 | 1 | Outfitter |
| `intel_bank_blueprints` | Bank Blueprints | intel | Unlocks the Calder Bank Job | — | 3 | Informant |
<!-- /generated:items -->

Weapons are listed in B.9. Shops (field POIs): **Armory** (weapons, ammo, armor, charges), **Hardware** (tools),
**Clinic** (healing, $60 full heal), **Outfitter** (outfits, disguises), **Chop Shop** (sell cars), **Paint Shop**
(respray $250), **Bar** (Ask around: $100 → a recruit encounter nearby).

<!-- generated:upgrades -->
| ID | Upgrade | Effect | Cost | Requires |
|---|---|---|---|---|
| `bunks_1` | Extra Bunks | Crew capacity 3 → 5 | $800 | — |
| `bunks_2` | Bunk Room | Crew capacity 5 → 8 | $2000 | `bunks_1` |
| `med_bay` | Med Bay | Crew injuries heal twice as fast; clinic healing −50 % | $1200 | — |
| `garage` | Garage | Store one car; it waits outside your safehouse each night | $1500 | — |
| `lawyer` | Lawyer on Retainer | Heat decay ×1.5; jail −1 night; Pinched fee −50 % | $2500 | — |
<!-- /generated:upgrades -->

**Cash flow per night:** + street scores, cars, rackets, tribute, crew hustles; − wages, bribes, fees, purchases,
bail. Payments on the street take carried cash first, then banked. Start: $250 banked, fists, Street Clothes,
2 Bandages, a Spray Can (5 uses). Rackets pay nightly unless hit.

**Garage:** park a car by a safehouse door and keep it from the Safehouse screen (not while it is hot, and never a
police or armored vehicle). It waits outside your safehouse each night with its paint and condition; if it is
wrecked or chopped the garage is empty again.

## B.15 Progression and escalation

<!-- generated:tiers -->
| Tier | Title | Rep needed | Party size | Police × | Rival toughness × | Unlocks |
|---|---|---|---|---|---|---|
| 0 | Nobody | 0 | 1 | 1.0 | 1.0 | Street crime, car theft, rackets, recruits (Muscle, Wheelman, Lookout) |
| 1 | Hustler | 150 | 1 | 1.05 | 1.1 | Pistol, burglary, ATM jobs, card games, stash houses, Hacker and Face recruits |
| 2 | Crook | 450 | 2 | 1.12 | 1.25 | Shotgun, heavy vest, jewelry jobs, armored trucks, Fingers recruits |
| 3 | Made | 1000 | 3 | 1.2 | 1.4 | SMG, breaching charges, bank blueprints and the bank job |
| 4 | Boss | 2000 | 3 | 1.3 | 1.6 | Top-tier rival crews; the city expects you |
<!-- /generated:tiers -->

Each tier gained grants +1 attribute point (Brawn, Nerve, Charm, Stealth or Tech; start 2/2/2/2/1, max 10), spent
in the Night Report. Attributes: Brawn (+8 % melee damage and +5 max HP per point), Nerve (checks; the intimidate
minigame, B.10), Charm (checks; shop prices −2 % per point), Stealth (being seen −4 % per point; checks; the lockpick
and pickpocket minigames, B.10), Tech (checks; the safecrack, hack and hotwire minigames, B.10).

Escalation sources: rep tier (police and rival multipliers above), district heat tiers (B.8), faction aggression
(B.13), and encounter tiers (bigger scores need higher tiers and bring bigger wanted levels).

## B.16 Night cycle and the day phase

- 21:00 → 05:00 over 540 real seconds (≈67.5 s per game hour). Darkness deepens until 01:00 and lifts towards dawn.
- 04:30 "Dawn is coming" warning. At 05:00 the night ends once you are unwanted (overtime otherwise). Dawn heals
  you to full.
- Safehouse door (E; while wanted, only when no officer sees you, and going in clears wanted): bank carried cash,
  heal to full (one game hour), swap the party with crew who are home, save, or call it a night early.
- **Night Report:** income lines, wages (unpaid → loyalty −25), racket hits, tribute, crew XP and level-ups,
  injuries and jail countdowns, walkouts, heat decay per district, faction control regeneration, attribute points,
  three headlines: the night's own news (arrests, loose lips) first, then lines generated from the night (best
  score, cars stolen, hottest district, a Lights Out, a busy night), then filler.
- **Safehouse screen:** Crew (roster, customize, party, assignments, bail), Stash (equip weapons, outfit, items),
  Upgrades, Turf (factions, control, aggression), Save, Hit the Streets. Autosave after every report. Esc opens a
  menu with the city map, controls, settings, and save and quit.

## B.17 UI and UX

- **HUD:** top-left cash (carried / banked), health, armor, weapon and ammo; top-right night clock, wanted stars
  with escape meter, minimap with district name, owner, control and heat bar; bottom-left party cards with ability
  keys and cooldowns; bottom-centre opportunity card; bottom-right objective tracker with timer; toast feed for
  events; centre banners for big moments.
- **Screens:** Title, New Game (gang name, colour, seed), Pause, City Map (turf, POIs, legend), Safehouse
  (tabs), Shop, Recruit, Minigame, Night Report, Pinched / Lights Out, Crowned, Settings, Controls, Save/Load.
- **Crew & Stash on the street (Tab):** view the crew and equip weapons; party, assignments, bail, looks and outfits
  change only at a safehouse.
- **Readability and accessibility:** icons + pips + colour; police vision cones; witness progress rings; pause any
  time; settings for screen shake, flashing police lights (reduced mode), master/music/SFX volume and an FPS meter.

## B.18 Audio

All synthesized at runtime with WebAudio: punches, gunshots, impacts and crashes (filtered noise), engine (pitch
follows speed), sirens (two-tone, louder as cruisers approach), horn, cash, alarms, minigame clicks and ticks, UI
confirms, and a generative night-music loop that adds drums while you are wanted.

## B.19 Save data

Saved: seed, night number, gang (name, colour), player (attributes, unspent points, health, banked cash, rep,
weapons and ammo, inventory, outfit, equipped weapon), crew roster (all fields), party, district heat and rackets,
faction control, aggression and defeated flags, upgrades, flags and intel, garage car, statistics, settings.
Mid-night saves are only made in a safehouse and resume there at the saved time with your carried cash, health,
armor and ammo; the night's income lines and the crew XP earned before the save are not kept. Version field +
migrations.

## B.20 Machine-readable data

| File | Contents |
|---|---|
| `src/data/items.json` | weapons, ammo, armor, tools, consumables, outfits, intel; shop inventories |
| `src/data/crew.json` | roles, traits, level curve, loyalty rules, assignments, name pools, appearance options |
| `src/data/districts.json` | six districts: layout cell, style, wealth, police, heat, faction, services |
| `src/data/factions.json` | four rival factions, bosses, perks, tribute, turf and aggression rules |
| `src/data/heat.json` | wanted levels, district heat tiers, decay, witnesses, arrest, systemic crime table |
| `src/data/minigames.json` | six minigames: controls, five difficulty levels, role/attribute/item modifiers |
| `src/data/encounters.json` | 36 encounters + systemic actions (approaches, requirements, outcomes) |
| `src/data/vehicles.json` | nine vehicle models: handling, durability, seats, value, spawn weights |
| `src/data/progression.json` | rep tiers, attributes, upgrades, night timing, economy constants |

## B.21 Testing and quality plan

- **Unit and simulation (Vitest, `tests/`):** RNG determinism; data validation (every cross-reference resolves);
  GDD ↔ data consistency (generated tables, quoted numbers, referenced files and scripts); city generation
  invariants for several seeds (boundaries, services, road connectivity, doors, crosswalks, determinism); vehicle
  physics (top speed, no wall tunnelling, steering and braking); check odds, prices, costs and payout scaling;
  minigame logic for all six (a scripted perfect player wins every level, Esc fails, failure paths, difficulty
  rises with level); heat, witnesses, escape, arrest and the director (eligibility, determinism, the active cap);
  economy (shops, chop quotes, turf, capture, party limits, bail, garage); the night report (wages, loyalty, XP,
  rackets, decay, determinism); save round trip, migration and corruption handling. Simulation tests run the real
  game loop headless in Node (a stub canvas): every encounter is placed in the generated city and its actors run;
  the checkpoint flags a wanted player; a whole night runs from 21:00 to the report; a sustained 5★ chase stays
  inside the entity budgets (A.4).
- **Smoke (Playwright, headless Chromium, production build):** boot, start a new game, walk, open a card, play a
  minigame, enter and drive a car, raise and lose a wanted level, save, reload, continue; no console errors, failed
  requests or requests to other origins; screenshots. CI runs it before every deploy.
- **Manual:** `docs/PLAYTEST.md` checklist; balance notes in `docs/BALANCE.md`.

## B.22 Risks and mitigations

| Risk | Mitigation |
|---|---|
| Scope (driving plus every system) | Generic resolution types and data-driven encounters; vertical-slice first, then breadth |
| Janky driving | Simple arcade model, circle-based collisions, substeps, tests for tunnelling |
| AI getting stuck | Flow-field chasing, road-graph pathing for cars, stuck detection with reverse and catch-up warps for crew |
| Performance on large maps | Simulation bubble, culling, batched paths, half-resolution lighting, capped backing store |
| GDD ↔ data drift | Generated GDD tables + consistency test in CI |
| Save breakage | Versioned saves, migrations, validation, export/import |

## B.23 Out of scope for v1

See `docs/BACKLOG.md` (stretch backlog): interiors, multiplayer, gamepad and touch, full voice and music, weather,
day-time play, boats, a second city, mod support.
