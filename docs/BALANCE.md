# Balance notes

*Gutter Crown v1.0 · 2026-12-04*

Every number the game uses lives in `src/data/*.json`. This document explains the main levers, what the current
values imply, what has been **measured** (by the automated tests and the smoke test), and what still needs **human
playtests**. Three kinds of statement appear below, and they are labelled:

- **Data:** a value copied from the tables.
- **Arithmetic:** derived from the data with no assumptions beyond those stated.
- **Measured:** observed in an automated run (headless simulation in Node, or headless Chromium), with the setup
  named.

Nothing here comes from a human playtest yet. The pacing targets in GDD B.2 are targets, not results.

## How to tune

1. Change the value in `src/data/*.json`.
2. Run `npm test`. Data validation catches broken references; `tests/gdd-consistency.test.ts` names any GDD
   sentence whose quoted number no longer matches.
3. Run `npm run docs:gen` to regenerate the GDD tables, then fix the prose the test pointed at.
4. Run `npm run smoke` before shipping.

## Pacing: rep and tiers

**Data:** tiers need 150 (Hustler), 450 (Crook), 1,000 (Made) and 2,000 (Boss) rep. Party size is 1, 1, 2, 3, 3.

**Data:** rep per successful approach. Tier-0 encounters pay 3–15 (mean 8.1 over 23 approaches). Tier-1
encounters pay 4–30 (mean 14.9 over 19). Tier-2 heists pay 35–60, the bank job 180–200, and a boss capture 250 (150
for a buyout). Systemic crimes pay 1–3 (pickpocket 1, shakedown 2, hotwire 2, smash a window 1, carjack 3).

**Arithmetic:** at the mean rates, reaching Hustler takes about 19 tier-0 jobs. Crook takes about 20 more tier-1
jobs, and Made about 37 more tier-1 jobs, or fewer with heists and a capture.

**Needs playtests:** how many jobs a player finishes in a 9-minute night, including travel and police trouble. That
number turns these job counts into nights. The GDD target is Hustler in nights 1–2, the first capture by nights
3–5 and Crowned around nights 12–16. If players finish about 10 jobs a night, Hustler lands in night 2.

## Check odds

**Data:** p = clamp(0.5 + 0.12 × (skill − DC), 5 %, 95 %). Skill is attribute + party role bonus (+1 at crew levels
1–2, +2 at 3–4, +3 at 5) + items/outfit/traits, −1 in Lockdown districts. Starting attributes are 2 / 2 / 2 / 2 / 1.

| DC | skill 1 | 2 | 3 | 4 | 5 | 6 | 8 |
|---|---|---|---|---|---|---|---|
| 2 | 38 % | 50 % | 62 % | 74 % | 86 % | 95 % | 95 % |
| 3 | 26 % | 38 % | 50 % | 62 % | 74 % | 86 % | 95 % |
| 4 | 14 % | 26 % | 38 % | 50 % | 62 % | 74 % | 95 % |
| 5 | 5 % | 14 % | 26 % | 38 % | 50 % | 62 % | 86 % |
| 6 | 5 % | 5 % | 14 % | 26 % | 38 % | 50 % | 74 % |

**Arithmetic:** a new player has 26 % on tier-0 DC 4 checks (Guided tour, Stare them down). With a Face in the party
(+1) and the Sharp Suit (+1 Charm) the same Charm check is 50 %. On DC 3 checks the new player has 38 %; the Crowbar
gives +2 on Kick it in. This is deliberate: early on, minigames and crew are the reliable route and checks are the
gamble.

**Concern:** 26 % may feel punishing on the first night. If testers avoid checks entirely, lower the tier-0 DC 4
checks to DC 3 (38 %), or start Charm at 3.

## Economy

**Data:** start with $250 banked, fists, Street Clothes, 2 Bandages and a 5-use Spray Can. Payouts are a base range ×
district wealth (The Flats 0.7 to Hillcrest 1.8; a critical adds 25 %). Tier-0 street jobs have base midpoints of $60–180,
so $42–126 in The Flats. Wages are $50–80 a night per crew member at level 1 (+15 % per level), signing fees
$200–350, upgrades $800–2,500. A clinic's full heal is $60; resting in a safehouse is free but costs a game hour.

**Arithmetic:** a full three-person party of level-1 crew costs $180–220 a night in wages, which is about two or
three tier-0 jobs in The Flats. Each crew member must earn their keep through role help (odds, minigame modifiers, passives) or the
player stalls. Hustle (crew left home) earns $30–90 × 0.7 = $21–63, $42 on average, below every role's wage.
It offsets wages; it does not make money.

**Risk:** Pinched costs all carried cash plus 10 % of banked (minimum $100) and jails the party for 2 nights. Lights
Out costs half the carried cash. Banking at a safehouse during the night is the main risk lever.

**Needs playtests:** whether cash runs dry when the first crew member is hired (signing $200–350 against $250 at
start), and whether upgrades arrive at a satisfying pace.

## Weapons

**Arithmetic** (all pellets hitting; sustained includes reloads):

| Weapon | Price, tier | Burst damage/s | Sustained damage/s |
|---|---|---|---|
| Fists | —, 0 | 25 | 25 |
| Brass Knuckles | $120, 0 | 39 | 39 |
| Baseball Bat | $180, 0 | 36 | 36 (120° arc, big knockback) |
| Crowbar | $150, 0 | 32 | 32 (+2 on break-in checks) |
| Snub Pistol | $650, 1 | 73 | 45 |
| Street Sweeper (shotgun) | $1,600, 2 | 64 | 45 |
| Typewriter SMG | $2,600, 3 | 122 | 77 |

**Concern:** the shotgun's sustained damage equals the pistol's, and its burst is lower. Its case is the 18° spread
(several targets, forgiving aim) and 220 range. If testers find it not worth $1,600 at tier 2, raise its damage 9 → 11
(burst 78/s, sustained 55/s).

## Heat and police

**Data:** wanted levels escape in 8 / 11 / 15 / 19 / 24 s unseen. Hiding fills the meter 2.5× faster (3.2–9.6 s), and
after 05:00 it fills 1.5× slower. Seen crimes give 1–3★. Unwitnessed crimes add half heat.

**Measured** (smoke test, headless Chromium): after punching an officer (★2), hiding in a dumpster far from police
cleared the wanted level in about 3.8 s of hiding. That matches 11 s ÷ 2.5 = 4.4 s, less the meter already filled.

**Data:** district decay at dawn is 10–18, +8 for a night with no crime there. **Arithmetic:** one quiet night drops
a district by 18–26, so Lockdown (75) falls to Watchful (< 50) in 1–2 quiet nights and to Calm (< 25) in 2–3. The
Spire starts at 20 and is at 2 after one quiet night.

**Concern:** heat is forgiving. A player can rotate districts and rarely see Hot or Lockdown effects (stings,
checkpoints, +1★). If playtests confirm this, lower `heat.json → decay.quietBonus` from 8 to 4, or the per-district
`heatDecay`.

**Measured** (headless simulation in Node: 2 simulated minutes at each wanted level, the player standing at the
start safehouse, rep tier Boss):

| | Pedestrians | Traffic | Parked | Police officers | Police vehicles | Gang members |
|---|---|---|---|---|---|---|
| Not wanted | 54 | 18 | 3 | 5 | 1 | 5 |
| ★3 held | 69 | 22 | 19 | 24 | 10 | 17 |
| ★5 held | 70 | 22 | 20 | 24 | 10 | 17 |

The police cap (`heat.json → budget`: 24 officers, 10 police vehicles) is reached at ★3 and holds at ★5, where the
helicopter adds pressure instead. Before the cap existed, holding ★3 for two minutes produced 126 officers and 62
cruisers in the same simulation. The simulation (no rendering) took about 0.3 ms per 50 ms step in Node in this
container, including the ★5 chase. Frame time with rendering on real hardware has **not** been measured; see
`docs/PLAYTEST.md`.

## Turf

**Data:** factions start at 65–85 % control, and the Boss Showdown opens at ≤ 25 %. Control falls with encounters
(tag −4, patrol −6, handoff −5/−6, brawl −4, stash −8/−12, ambush −6) and −1 per member downed (at most −10 a night
from street fights). It regrows +3 a night when untouched. Tribute after capture is $200–350 a night.

**Arithmetic:** the Rust Saints (70 %) need 45 points: for example two stash raids (−24), two patrols (−12) and ten
members downed in street fights (−10, the nightly cap). Any night the faction is left alone gives 3 points back.

**Needs playtests:** whether the first capture lands in nights 3–5 as targeted.

## Minigames

**Data:** time limits are 25 s for a lock, 25–35 s for a safe, an 8–10 s hack trace and 6–8 s of hotwire input; the
lift ends when suspicion fills and Pressure when the tries run out. Five levels each. Crew role, attribute and item
modifiers are in `minigames.json`.

**Measured** (`tests/minigames.test.ts`): a scripted perfect player wins every minigame at every level (0–4) with a
critical at starting attributes, each in under 25 s. On each minigame's main difficulty parameter (pins and zone,
tolerance, suspicion rate, sequence length, flash time, band) every level is at least as hard as the one below it.
Esc always fails the attempt.

**Needs playtests:** human success rates per level, especially the hotwire at levels 3–4 (5–6 wires flashed for
0.45 and 0.4 s each, no mistakes allowed).

## Crew

**Data:** ability cooldowns are Scan 25 s, Back Off 30 s, Smooth Talk 45 s, Blackout 60 s, Quick Hands 90 s and
Getaway 150 s. Loyalty starts at 60: +3 per paid night, −25 unpaid, walk-out below 15.

**Arithmetic:** two unpaid nights in a row take a new recruit from 60 to 10 (−25 each), below the walk-out line of
15, unless something else raised their loyalty in between (Rest gives +3 a night). Missing wages is affordable
once, not twice.

## Measurement log

| Date | Run | Result |
|---|---|---|
| 2026-12-04 | entity budgets (headless simulation) | table above |
| 2026-12-05 | `npm test`, `npm run typecheck` | 227 tests across 14 files pass; no type errors |
| 2026-12-05 | `npm run smoke` (headless Chromium, Linux) | 1 failure in 5 runs: the car never read as stopped. The failure screenshot shows a cruiser that had spotted the hot car (★2) alongside it; holding brake and handbrake can also slide the car and then reverse it past the check. After picking a car away from police and braking on forward speed without the handbrake: 10 consecutive passes; no console errors, failed requests or requests to other origins; first load 131.8 KB gzipped (budget 350 KB) |
| 2026-12-05 | first CI run (GitHub Actions, `ubuntu-latest`) | type-check, tests and build pass. The smoke test failed at "punch an officer" (no wanted level after six tries), so nothing was deployed. The cause is not confirmed: the screenshot artifact could not be downloaded from the development environment. Two changes followed. (1) A tap of Space that began and ended between two frames was dropped; a unit test reproduced it and the game now catches it. In local headless Chromium, instant presses swung in 28 of 30 tries before the fix and 27 of 30 after, so this alone may not explain the CI failure. (2) Each retry now tries another officer or side with a clear line to them, and the step reports every try |
| 2026-12-05 | `npm test` | 229 tests across 14 files pass |
| 2026-12-05 | `npm run smoke`, local | 37–43 fps on the street; 8 consecutive passes. Also passes with the CPU throttled 2× (17 fps) and 3× (13 fps). At 4× (9 fps) the walk step fails: below 20 fps the game runs slower than real time and the step waits in real time |
| 2026-12-05 | second CI run (GitHub Actions, commit `54faf5c`) | type-check, 229 tests, build and smoke pass on the runner: 9 of 9 steps, 39 fps on the street, the punch landed on the first try, first load 131.8 KB. The deploy job failed with a 404 because GitHub Pages is not turned on for the repository; that is a repository setting the development environment could not change |
