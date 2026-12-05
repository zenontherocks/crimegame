# Playtest checklist

*Gutter Crown v1.0 · 2026-12-04*

Use this list for manual playtests of the deployed build (<https://zenontherocks.github.io/crimegame/>) or a local
`npm run preview`. The automated tests and `npm run smoke` already cover the basic flow in headless Chromium; this
list is for what only a person at a real keyboard and screen can judge: feel, clarity, pacing and performance.
Record results in the tables (✓ works, ✗ broken, ~ works but feels off) and note the browser, OS and hardware.

Tip: open the game with `?debug` to read the game state in the console as `window.__gc` (for example
`__gc.g.wanted`, `__gc.g.career.player.rep`). Turn on the FPS meter in Settings.

## 1. Setup

- [ ] Fresh profile or cleared site data (no saves): the title screen offers **New game**, and Enter starts it.
- [ ] Window at 1280×720, then 1920×1080: the HUD fits, nothing overlaps, and the visible area of the city is the
      same at both sizes.
- [ ] Settings: master, music and SFX volume sliders, screen shake, reduced flashing and the FPS meter all take
      effect at once and survive a reload.

## 2. First ten minutes

- [ ] The controls card on the first night is readable, and Esc closes it.
- [ ] Without reading the GDD: can the tester find a first job, read its card, pick an approach and get paid within
      2 minutes? Note where they hesitated.
- [ ] Carried versus banked cash is understood (the tester banks at the safehouse before risking more).
- [ ] The tester notices witnesses phoning it in (phone icon and ring) and understands why a wanted level came.

## 3. Controls and camera

- [ ] Walk (WASD and arrows), sprint (Shift, stamina drains and refills), attack (Space), weapon switch (Q),
      reload (R), heal (T), disguise (G), map (M), crew and stash (Tab), pause (Esc and P).
- [ ] E and 1 both trigger a card's main approach; 2, 3 and 4 trigger the others.
- [ ] A quick tap of Space always swings, also on a slow machine; holding it keeps swinging (or firing).
- [ ] AZERTY or QWERTZ layout: movement keys sit in the same physical place.
- [ ] Camera: smooth follow, looks ahead on foot and eases out with speed in a car; screen shake can be turned off.
- [ ] Menus work from the keyboard alone (arrows or Tab, Enter, Esc).

## 4. City and people

- [ ] Every district has its own look (towers, mansions, slabs, shop rows, clubs, docks) and its name and owner
      show on the minimap panel.
- [ ] Edges of the city are visible features (rail yard, freeway, bay, harbour); there are no invisible walls.
- [ ] Pedestrians walk sidewalks and use crosswalks; traffic keeps lanes, waits at junctions and brakes for
      obstacles.
- [ ] Shopkeepers stand at their doors; gangs loiter on their turf and brawl at borders.
- [ ] Lighting: streetlights pool, darkness deepens towards 01:00 and lifts towards dawn.

## 5. Driving

- [ ] Hotwire a parked car (F), smash a window (2), carjack a slow car (F); the driver flees and reports.
- [ ] Handling differs between a hatchback, a muscle car, a van and a sports car; handbrake drifts work.
- [ ] Crashes damage the car; it smokes when badly damaged and is wrecked at zero.
- [ ] No car ever passes through a building or wall at top speed.
- [ ] Getting out with F leaves you on foot (it must not put you straight back in).
- [ ] Chop shop: quote, sale, a hot car refused while wanted. Paint shop: respray for $250.
- [ ] Garage upgrade: park by the safehouse door, keep it, find it outside the next night.

## 6. Witnesses, heat and police

- [ ] A crime in front of an officer sets wanted at once; one seen only by civilians sets it when a call
      finishes; knocking out or silencing the caller (E, Nerve check) stops the call.
- [ ] Each wanted level from 1 to 5: more foot officers and cruisers; a roadblock at 3★; tactical units at 4★; the
      helicopter and spotlight at 5★.
- [ ] Escape: out of sight the meter fills and wanted clears; being seen resets it. Hiding in a dumpster is faster.
      The safehouse door clears wanted only when no officer sees you. Respray, disguise kit and Getaway work.
- [ ] Pinched (cuffed on foot, or stopped in a car next to an officer): the setback screen lists the losses, and
      you wake at the precinct an hour later.
- [ ] Lights Out (0 health, no police near): you wake at a clinic an hour later with half your health.
- [ ] District heat tiers: Watchful brings the Crooked Cop; Hot brings stings and checkpoints; Lockdown adds +1★
      and −1 on checks.
- [ ] Police vision cones show while wanted (always with a Lookout); the minimap shows the last known position.

## 7. Minigames

For each, play levels 0 and 4 at least once and note whether it was fair, too easy or too hard.

| Minigame | Level 0 | Level 4 | Notes |
|---|---|---|---|
| Pin Tumbler (lockpick) | | | |
| Dial Work (safecrack) | | | |
| The Lift (pickpocket) | | | |
| Packet Sync (hack) | | | |
| Spark & Wire (hotwire) | | | |
| Pressure (intimidate) | | | |

- [ ] Esc backs out of every minigame and counts as a failure.
- [ ] The help from crew, attributes and items shows on the minigame screen and is noticeable in play.

## 8. Encounters

Trigger each at least once (normal play, the encounter's district and hours, or `?debug` and
`__gc.spawnSpecific('<id>')`). Check that the card's payout, danger and heat match what happens.

| # | Encounter | Tier | Where / when | Approaches | Result | Notes |
|---|---|---|---|---|---|---|
| 1 | Fat Wallet (`fat_wallet`) | 0 | Sidewalks, any district (rich districts weighted) | Lift the wallet / Shake down | | |
| 2 | Last Call Stumbler (`last_call_stumbler`) | 0 | Bar doors, 23:00–04:00 | Lift the wallet / Pour them into a cab | | |
| 3 | Lost Tourist (`lost_tourist`) | 0 | Sidewalks | Guided tour / Lift the wallet / Point the way | | |
| 4 | Idling Delivery Van (`idling_van`) | 0 | Lots and alleys | Take the van / Swipe a package | | |
| 5 | Unattended Luxury Car (`unattended_luxury`) | 1 | Lots and driveways (Hillcrest, Spire, Neon Mile) | Hotwire / Smash & grab | | |
| 6 | ATM Service Window (`atm_service`) | 1 | ATM walls (Market Row, Spire, Neon Mile) | Jack the ATM / Grab the cassette | | |
| 7 | Dark House (`dark_house`) | 1 | House doors, 22:00–04:00 | Pick the back door / Kick it in | | |
| 8 | Copper at the Site (`construction_copper`) | 0 | Construction sites | Strip the copper / Hotwire the foreman's pickup | | |
| 9 | Back-Room Card Game (`card_game`) | 1 | Bar and club doors, 22:00–04:00 | Play crooked / Rob the table | | |
| 10 | Loan Shark's Errand (`loan_shark_job`) | 0 | Sidewalks (Flats, Market Row, Dockside) | Collect the debt | | |
| 11 | Rival Patrol (`rival_patrol`) | 0 | Rival turf sidewalks | Jump them / Stare them down | | |
| 12 | Rival Stash House (`rival_stash`) | 1 | Rival turf buildings | Raid it / Slip in the back | | |
| 13 | Rival Tag (`rival_tag`) | 0 | Rival turf walls | Paint over it | | |
| 14 | Back-Alley Handoff (`alley_handoff`) | 1 | Alleys in rival turf | Rip them off / Call it in | | |
| 15 | Turf War Brawl (`turf_brawl`) | 1 | Rival turf sidewalks | Wade in / Back the locals | | |
| 16 | Ambush! (`rival_ambush`) | 1 | Near you when a faction's aggression ≥ 40 | Fight back / Get clear | | |
| 17 | Crooked Cop (`crooked_cop`) | 0 | Lots and roads, district heat ≥ 25 | Lose the paperwork / Buy patrol routes | | |
| 18 | Too-Good Mark (`undercover_sting`) | 1 | Sidewalks, district heat ≥ 50 | Lift the wallet / Shake down / Out the cop | | |
| 19 | Police Checkpoint (`checkpoint`) | 1 | Roads, district heat ≥ 50 | Grease the sergeant | | |
| 20 | The Snitch (`snitch`) | 1 | After a ★2+ crime: a witness walks to the precinct | Lean on them / Hush money | | |
| 21 | Barroom Brawler (`barroom_brawler`) | 0 | Bar doors (Flats, Dockside, Market Row) | Square up / Buy a round | | |
| 22 | Street Racer (`street_racer`) | 0 | Roads; you must be driving | Race to the finish / Make an offer | | |
| 23 | Arcade Hacker (`arcade_hacker`) | 1 | Arcade and club doors (Neon Mile, Spire) | Beat their high score / Pay their rate | | |
| 24 | Rooftop Watcher (`rooftop_watcher`) | 0 | Sidewalks (Flats, Market Row, Dockside) | Lose a patrol / Hire them | | |
| 25 | Smooth Operator (`smooth_operator`) | 1 | Sidewalks and club doors | Out-hustle them / Make an offer | | |
| 26 | Retired Safecracker (`old_safecracker`) | 2 | Diner and bar doors | Show your touch / Pay the retainer | | |
| 27 | Informant (`informant`) | 1 | Alleys and sidewalks | Truck schedule / Bank blueprints / Who's hiring? | | |
| 28 | Street Doc (`street_doc`) | 0 | Alleys | Patch me up / Treat the crew | | |
| 29 | Chop Shop Order (`chop_order`) | 0 | Sidewalks near shops | Take the order | | |
| 30 | Getaway Gig (`getaway_gig`) | 1 | Roads; you must be driving | Take the gig | | |
| 31 | Armored Truck (`armored_truck`) | 2 | Banks and shopfronts (tip or rare) | Hit it / Inside man | | |
| 32 | The Calder Bank Job (`bank_job`) | 3 | The Spire bank; needs Bank Blueprints | Quiet job / Loud job | | |
| 33 | Jewelry Store After Hours (`jewelry_job`) | 2 | Jewelry stores, 23:00–04:00 | Quiet entry / Smash & grab | | |
| 34 | Hold-Up (`rob_store`) | 0 | Corner stores, liquor stores, diners | Hold up the register / Five-finger discount | | |
| 35 | Protection Pitch (`extort_store`) | 0 | Small shops where no rival holds > 50 % | Lean on them / Sell them insurance | | |
| 36 | Boss Showdown (`boss_showdown`) | 0 | Rival HQ when its control ≤ 25 % | Storm the HQ / Buy them out | | |

## 9. Crew

- [ ] Recruit through an encounter and through the bar's Ask around; a street hire joins the party if there is
      room.
- [ ] Each role's ability (Z/X/C) works and its cooldown shows: Back Off, Getaway, Blackout, Scan, Smooth Talk,
      Quick Hands.
- [ ] Crew follow, fight, ride along and find their way home when the car has too few seats.
- [ ] Night Report: wages paid or unpaid, loyalty changes, XP and level-ups, injuries and jail countdowns,
      walk-outs.
- [ ] Assignments for crew left home: Rest, Hustle, Guard rackets, Train.
- [ ] Customize: name, nickname, jacket colour, hat, weapon.

## 10. Rival factions and turf

- [ ] Hitting a faction lowers its control (map and minimap) and raises its aggression; at 40 it sends ambushes;
      at 60 its members attack on sight.
- [ ] An ambush can be fought or escaped by getting clear.
- [ ] At 25 % or less the HQ offers the Boss Showdown; winning captures the district (safehouse, tribute, perk,
      its gang leaves the streets).
- [ ] Capturing all four ends in the Crowned screen, then Kingpin play continues.

## 11. Night cycle, day phase and saves

- [ ] 04:30 warning; at 05:00 the night ends if you are not wanted (overtime otherwise).
- [ ] Night Report, then the day phase (crew, stash, upgrades, turf, save and quit), then the next night.
- [ ] Save in a safehouse mid-night, quit to title, Continue: same time, place, carried cash and health.
- [ ] Three slots; export a slot to a file and import it into another; a hand-damaged save file is reported, not
      loaded.

## 12. Audio

- [ ] No sound until the first key press or click (browsers require a gesture), then effects (punches, shots, the
      car engine, sirens, cash) and the night music, which adds drums and speeds up while wanted.
- [ ] The volume sliders work; nothing clips or drones on.

## 13. Performance

Record with the FPS meter on, at 1920×1080, during a 5★ chase downtown:

| Machine (CPU, GPU) | Browser | FPS on foot, calm | FPS in a 5★ chase | Notes |
|---|---|---|---|---|
| | | | | |

The design budget is a frame in 8 ms or less (simulation and rendering) on a mid-range laptop. This has not been
measured on real hardware yet.

## 14. Browsers

| Browser | Loads | Plays a night | Saves and resumes | Audio | Notes |
|---|---|---|---|---|---|
| Chrome (latest) | | | | | |
| Edge (latest) | | | | | |
| Firefox (latest) | | | | | |
| Safari (latest) | | | | | |

## 15. Pacing to record

| Measure | GDD target | Result |
|---|---|---|
| Night when Hustler is reached | 1–2 | |
| Jobs finished in night 1 | — | |
| Night of the first district capture | 3–5 | |
| Night of Crowned | 12–16 | |
| Times pinched / knocked out in the first three nights | — | |

## 16. Bug report

Title, build (date or commit), browser and OS, steps to reproduce, what happened, what you expected, a screenshot,
and the console output (F12) if anything is red. If the bug is in a saved game, attach the exported save.
