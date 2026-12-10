# Deadlock Build Optimizer

A phone-first web app that generates item builds and an ability level-up order for any Deadlock hero from deadlock-api.com aggregate data. It opens on Infernus. For Infernus it also checks its own builds against what the top player Zergggy actually buys, as a held-out test.

React 18 + Vite + TypeScript. Static: no backend, database, login or paid service.

## Run it

```
npm install
npm run fetch-data   # snapshots the API into public/data (about 18 minutes, see below)
npm run dev          # http://localhost:5173
```

Other commands:

| Command | What it does |
| --- | --- |
| `npm run build` | Type-checks and builds the static site into `dist/` (works with no network) |
| `npm run preview` | Serves `dist/` |
| `npm run generate` | Prints the Infernus builds, a build hash and the Zergggy agreement |
| `npm run generate -- Haze` / `-- 13` / `-- all` | Same for another hero (name or id), or one line per hero |
| `npm test` | Offline checks of the snapshots, the generator on all heroes, determinism, and the generator/validation separation |

A snapshot taken on Dec 10, 2026 at 11:36 AM ET is included in `public/data`, so the app runs without fetching.

**`npm run fetch-data` is slow on purpose.** The API's match-metadata endpoint has a small request budget. The script reads the `ratelimit-remaining` header and waits 30 seconds whenever the budget is empty, which is most of the 30 Zergggy matches. Everything else takes about three minutes. It retries on 429/503 and honours `Retry-After`.

## What gets snapshotted

All under `public/data/` (17 MB), read by the app at runtime; the app makes no other requests.

| File | Source |
| --- | --- |
| `items.json` | `/v1/assets/items/by-type/upgrade`: 250 items, 173 shopable |
| `heroes.json` | `/v1/assets/heroes` + `/v1/assets/items/by-type/ability`: 42 active heroes with weapon, stat growth and their four abilities |
| `analytics/hero-<id>.json` | per hero: `item-stats` (all ranks, and again for average badge >= 91), `ability-order-stats`, `item-permutation-stats` (pairs) |
| `img/` | item, hero and ability images, downloaded so the app works offline |
| `validation/zergggy-infernus-matches.json` | Zergggy's full Infernus match list (496 matches, 403 of them real matchmaking) |
| `validation/zergggy-infernus-purchases.json` | item purchases with timestamps from his 30 most recent real-matchmaking Infernus matches |
| `user/match-history.json` | 702 standard-mode matches of account 267836488 |
| `meta.json` | fetch time and counts |

## Scoring function

Code: `src/generator/` (`config.ts` holds every number, `kit.ts` the hero kit profile, `index.ts` the scoring and build assembly, `abilityOrder.ts` the level-up order). It is a pure function of the item catalog, hero data and one hero's aggregate analytics. No randomness, no clock, ties broken by item id, so the same snapshot always gives the same builds.

Each hero gets two builds: **Gun Damage** (weapon slot first) and **Spirit** (spirit slot first; named after the hero's damage-over-time ability when it has one, so Infernus gets "Spirit / Afterburn").

An item's score is a weighted sum of nine terms, each scaled to 0..1:

| Term | Weight | Input | How it is computed |
| --- | --- | --- | --- |
| Win rate | 0.20 | item-stats | Win rate minus the usage-weighted average win rate of the same tier. +4 points = full score, -4 = zero. High-rank win rate is used, pulled toward the all-rank rate with 400 pseudo-matches. |
| Usage | 0.18 | item-stats | Square root of the item's match share on this hero (average of all-rank and high-rank share). |
| Stats per soul | 0.16 | assets item stats | Each stat line is priced in souls (table in `config.ts`), weighted by how much the build type wants that kind of stat, multiplied by the kit multiplier, then divided by what you pay. Conditional stats count half. Scaled against the 90th percentile item. |
| Kit synergy | 0.12 | assets hero data | How much the hero's kit raises or lowers the item's stat value (see below), plus a small bonus for on-hit bullet effects on fast-firing guns. |
| Build-type fit | 0.08 | assets | Item's shop slot against the build type (own slot 1, vitality 0.6, other 0.25). |
| Passive / active | 0.05 | assets | 0.4 base, +0.3 for a passive, +0.3 for an active (only +0.1 once two actives are owned; at most 4 actives). |
| Investment bonus | 0.06 | assets hero data | Value of the slot's soul-investment bonus this purchase reaches (the hero's own threshold table), per soul paid. |
| Game phase | 0.08 | item-stats | 1 when the item's average buy time is inside the phase window, falling to 0 over 7 minutes outside it. |
| Pairing | 0.07 | item-permutation-stats | With the items already picked: half is whether the pair wins more than the two items alone (+3 points = full), half is how often they are bought together. |

**Kit profile (the hero-specific part).** From the hero's assets data, each compared with the median of all 42 heroes: bullets per second, seconds to empty a clip, bullet damage growth per level, spirit growth per level, total spirit scaling on the four abilities, number of duration- and range-scaled ability effects, average cooldown, ability charges, and whether an ability builds up from weapon hits and scales with spirit. These become multipliers on eight stat groups (weapon damage, fire rate, ammo, spirit power, duration, range, cooldown, charges), each clamped so no one stat dominates. For Infernus this comes out as: fire rate +54% and ammo +38% (Afterburn builds from bullet hits, and his gun fires 9.5 bullets/s against a median 5.4), weapon damage -15% (low damage growth per level), spirit power +2%. In the spirit build, fire rate and ammo also count as spirit stats because they apply Afterburn.

**Assembling the build.** Greedy, one phase at a time, re-scoring after every pick:

| Phase | Picks | Tiers | Soul budget | Buy-time window |
| --- | --- | --- | --- | --- |
| Early | 5 | 1-2 | 5,600 | 0-9 min |
| Mid | 5 | 2-3 | 14,400 | 9-22 min |
| Late | 6 | 3-4 | 32,000 | 22 min+ |

Rules: at least 6 items from the build's own slot and 3 vitality items; at least one vitality item in mid and in late; a pick must leave enough budget for the remaining picks of the phase; an item that upgrades from an owned component costs the difference, and the component is never bought after its upgrade. Inside a phase items are ordered by when players actually buy them. With 16 purchases and 12 slots, purchases past the 12th mark an early item "Sell later" (the one players sell most often).

**Ability order.** From ability-order-stats. Exact 16-step sequences are fragmented, so the order is built step by step: at each step, look at all recorded sequences that have the same points in each ability so far and take the next ability with the most win-weighted support. Close calls tilt (factor 0.2) toward abilities that fit the build type. The app shows unlock order, max order and every upgrade tier (1, 2 and 5 ability points).

## Zergggy validation (held-out)

Code: `src/validation/zergggy.ts`, the only module that reads his snapshot. It runs after the builds exist and only measures them. The generator folder never mentions his data (`grep -rniE "zergggy|35187362|validation" src/generator` prints nothing, and `npm test` checks it).

- **Sample:** his 30 most recent Infernus matches in real matchmaking (16 wins).
- **Core set:** an item is core when it appears in **at least 30%** of sampled matches, with a won match counting 1.5 and a lost match 1. Items below 30% are treated as experiments and ignored. Current core set: 22 items; 40 experiments excluded.
- **Item overlap:** F1 of "share of the build that is core" and "share of the core set the build contains".
- **Buy-order agreement:** for every pair of shared items, does the build buy them in the same order as his median buy times.
- **Agreement = 0.7 x overlap + 0.3 x order.**

Result on the included snapshot:

| Build | Agreement | Overlap | Order | Core items in build |
| --- | --- | --- | --- | --- |
| Gun Damage | 42.1% | 31.6% | 66.7% | 6 of 16 |
| Spirit / Afterburn | 62.2% | 52.6% | 84.4% | 10 of 16 |

Read this as "how well did the generator do". The weights were fixed before any agreement number was computed and have not been changed since. The main misses are his defensive and anti-heal picks (Healbane, Spirit Shielding, Grit, Toxic Bullets, Escalating Exposure, Warp Stone), which the stat-price model undervalues. The app shows a core / not-core badge on every Infernus item, the agreement per build, and the full core list with hits and misses.

## Personalization

Code: `src/personal/insight.ts`. From the user's own match history it takes the median match length and final soul count on the selected hero (all heroes if fewer than 10 matches on it) and shows a "Your games" card: how many of the build's purchases a typical game of yours pays for, with a marker in the buy list where the money usually runs out. It annotates the build; it does not change the picks.

## Judgment calls

1. **Assets host.** The spec's `assets.deadlock-api.com` does not resolve. The same data is served at `https://api.deadlock-api.com/v1/assets/...`, which is what the script uses.
2. **Shopable item count is 173, not 200+.** The live catalog has 250 upgrade items, of which 173 are shopable (156 in tiers 1-4 plus 17 tier-5 items). The spec's ">= 200 shopable items" cannot be met with current game data; `npm test` reports this one check as failing rather than hiding it.
3. **Tier-5 items are left out of builds.** They are listed at cost 9,999 and are not normal shop purchases.
4. **Active heroes** = `player_selectable`, not disabled, not in development: 42 heroes.
5. **Analytics window** = API default (last 30 days, normal mode). "High rank" = average badge >= 91, blended with all ranks as described above because high-rank samples are small.
6. **Snapshot trimming.** Per hero, the top 300 ability sequences and the top 3,000 item pairs by match count are kept to hold the snapshot at 17 MB.
7. **Real matchmaking** = normal game mode with match mode unranked (1) or ranked (4). Private lobbies (2) and bot matches (3) are excluded.
8. **30 matches** sampled for Zergggy, the size the spec suggests; more would cost about 30 seconds each.
9. **Win weighting** in the core set is 1.5 for a win. The spec asks to weight wins but gives no number.
10. **Agreement formula** (F1 overlap, 70/30 with order) is my choice; the spec asks only for overlap plus order.
11. **Two build types for every hero** (gun and spirit) rather than hand-written per-hero archetypes, so the same code covers all heroes.
12. **Stat prices, phase budgets, phase windows and the kit clamps** are hand-set estimates from shop prices and normal game pacing. None were tuned against any player's matches.
13. **16 purchases per build** (5 + 5 + 6), above the required 12, so the late game is covered.
14. **Validation is Infernus-only.** Other heroes show "Infernus only" instead of badges.
15. **Personalization annotates only**, to keep it light and keep the generator's inputs purely aggregate.
16. **Images are stored locally** (2 of 457 failed to download; the app falls back to the remote URL for those when online).
17. **Statlocker** was not accessed.
18. **Clock times** in the app are shown in US Eastern time.
19. **Look.** Styled after the in-game shop and build browser: teal title bar, parchment body, item tiles coloured by slot with the tier numeral in the corner, and a navy "Ability Point Order" chart with unlock and 1/2/5-point chips. It uses system fonts and CSS only, because the app has to work offline and ships no game fonts or textures. Each tile also carries cost, running total and the core badge, which the game's tiles do not show.

## Verification done

- `npm run fetch-data`: completed (exit 0), wrote all files above; 42 of 42 heroes have analytics; 30 Zergggy matches with 16-20 purchases each.
- `npm test`: all checks pass except the 200-item count (173).
- `npm run build` passes, also with the network namespace disabled.
- Built app served locally with every outside request blocked, in headless Chromium at 390x844: opens on Infernus, 2 builds of 16 items in three phases, cost and correct running total on every row, each row and detail card shows that item's own image, detail card cost/tier/slot/stat lines/descriptions match `items.json` (4 items checked), badges and agreement % present, ability order shows the 4 Infernus abilities with unlock and tiers, Haze, Abrams, Lady Geist and Seven render builds and ability order, no horizontal scroll, no tap target under 40px, no console errors, no failed or outside requests. Desktop at 1440px shows a centered 500px column. All of these were re-run after the shop restyle.
- `npm run generate` twice gives the same build hash.
