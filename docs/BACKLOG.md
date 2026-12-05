# Stretch backlog

*Gutter Crown v1.0 · 2026-12-04*

Nothing in this file is built. Each entry says what the game does today, what the change would be, and roughly
where it would go. Priorities: **P1** waits on playtest results or closes a known gap; **P2** is a feature that fits
the current architecture; **P3** is a large addition. GDD B.23 lists the v1 exclusions that appear here.

## P1: tuning and known gaps

| Item | Today | The change |
|---|---|---|
| Tune against playtests | Pacing targets in GDD B.2 are unmeasured with people; `docs/BALANCE.md` names the open questions | Run `docs/PLAYTEST.md`, then adjust `src/data/*.json`: tier-0 DC 4 checks (26 % for a new player), heat decay (`heat.json → decay.quietBonus`), shotgun damage (9 → 11 if it is not worth $1,600) |
| Frame time on real hardware | Only the simulation has been timed (about 0.3 ms per 50 ms step in Node); rendering has not been measured | Record the FPS meter during a 5★ downtown chase on a mid-range laptop (PLAYTEST §13). If it misses 60 fps, throttle AI perception (below) or lower the lighting resolution |
| AI perception throttling | Every character in the 1,200–1,350-unit simulation bubble thinks every frame | Only if profiling shows the need: run sight and path checks at 5–10 Hz per character, staggered across frames |
| Smoke test in Firefox and WebKit | `npm run smoke` runs headless Chromium only | Playwright can launch both; parameterise `scripts/smoke.mjs` by browser and add them to CI. Saves, audio unlock and keyboard handling are the likely differences |
| Search tell for hiding spots | Per GDD B.8, an officer within 22 units cuffs you over 1.4 s, even in a dumpster: police search around your last known position, so hiding where you were last seen is risky, and nothing warns you | Show an officer checking the spot (a short "searching" pose and sound) so the player can climb out and run, or decide that hidden players cannot be cuffed and update B.8 |
| Key rebinding | Fixed layout (`BINDINGS` in `src/core/input.ts`), read by physical key position so AZERTY and QWERTZ work | A rebinding screen in Settings, stored in `gutter-crown/settings`; the cards and the controls modal read their labels from the bindings |
| License | The repository has no license file, so others have no right to reuse the code | The owner picks one and adds `LICENSE` |
| CI action runtimes | `actions/deploy-pages@v4` and `actions/upload-artifact@v4` (also used inside `actions/upload-pages-artifact@v4`) target Node 20; GitHub's runners run them on Node 24 and log a deprecation warning. They work | Move to releases that target Node 24 once they exist, and confirm the workflow still deploys |

## P2: features that fit the current architecture

| Item | Today | The change |
|---|---|---|
| Gamepad (B.23) | Keyboard only | Map the Gamepad API onto the same actions in `src/core/input.ts`; the cards already show numbered options |
| Touch (B.23) | Menus and screens take clicks and taps; the street (moving, driving, cards) and the minigames are keyboard only | An on-screen stick and buttons, and tap targets on the cards. The minigames are designed around keys, so each needs its own touch scheme |
| Weather (B.23) | Clear nights; darkness follows a fixed curve (`progression.json → night.darkness`) | Rain as data: a darkness and grip modifier, a lighting overlay, wet-road reflections, and a witness-range modifier for the heat system |
| Mod support (B.23) | All content is JSON in `src/data/`, bundled at build time and validated at boot (`validateData`) | Load an override pack from a file at the title screen, merge it, run the same validation and refuse a pack that fails. Encounters, items, roles and traits are already data; new resolution types would still need code |
| More music (B.23) | One generative WebAudio track that adds drums and speeds up while wanted; no audio files | More progressions or per-district moods in `src/audio/audio.ts`; or recorded tracks, which would add download size against the 350 KB budget |
| Localisation | English strings in the TSX screens and in the JSON tables | Move UI strings to a table and add a language setting; the data tables would need translated name and description fields |

## P3: large additions

| Item | Today | The change |
|---|---|---|
| Interiors (B.23) | Buildings are solid; doors open cards and menus (safehouse, shops, clinic, bar, chop and paint shops) | Separate small tile maps behind doors, with their own AI and lighting; heists would gain a physical layout |
| Day-time play (B.23) | The street phase runs 21:00–05:00 (9 real minutes); the day is a menu phase | Daylight rendering, more crowds and traffic, and a reason to be out: different encounters, open shops, more police. Heat and witness rules would need daytime values |
| Boats (B.23) | Dockside has water and piers, but nothing moves on water | A water vehicle class with its own physics and collision against piers and the sea wall; smuggling encounters |
| A second city (B.23) | One generated city, Port Calder (its seed is in `src/data/districts.json`), with six districts and four factions | New district and faction data, and city-generator rules for a different layout; the career would need a way to move between cities |
| Voice (B.23) | Text only: toasts, cards, the dawn report | Recorded barks for pedestrians, police and crew; adds download size and needs a streaming plan |
| Multiplayer (B.23) | Single-player; the simulation runs in the browser with no server | Needs a server, an authoritative simulation and interest management; it conflicts with the no-backend, static-hosting constraint |
