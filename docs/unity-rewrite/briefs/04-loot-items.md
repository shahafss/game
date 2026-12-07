# Brief 04: Loot and items

Source: `docs/unity-rewrite/inventory/04-loot-items.md`. Section letters (A–N) refer to its Behaviours.

## Systems and who owns what

- **Server owns every item and material.** The client never creates a real item. It rolls loot only so it can show it, using the same seeded rules the server uses. The server re-derives each drop from the run seed when the client claims it, and then grants it. Client item ids are throw-away. Only server items (UUIDs) enter the inventory.
- **Pure rules shared with the server.** Today the `src/data/*` rule files (catalog, rarity, loot rolls, material budget, options, upgrades, equipment, stats, run limits, `sfc32` + `deriveSeed`) are copied verbatim to the server. Unity cannot share that code. The C# port must give bit-for-bit identical results, so it needs golden-vector tests against the TS functions.
- **In-run pieces:**
  - Drop roller: per kill, see C and D.
  - Chest system: boss and mini chests, see E.
  - Ground-drop pool: spawn, bob, magnet pull, collect, cull, see F.
  - Victory collector: see H.
  - Run loot ledger: everything collected this run, see G.
  - Ground tooltip: mouse only.
- **Flow:**
  1. Kill or chest open: roll, then spawn the ground visuals.
  2. Pickup or chest open: the loot handler records the loot in the ledger, builds the mid-run snapshot (which already counts this pickup) and emits `run:loot-collected {claims, snapshot, debugItems, …}`.
  3. The meta layer (today Vue `useRunSync`) adds the claims to a pending list, saves the record and active run locally, and a claim pump sends `POST /runs/:id/claims`.
  4. The claim response changes the player state.
  The meta layer ignores the event's `items/gold/diamonds/materials` and the whole `run:ended.rewards`.
- **Lobby actions** (equip, unequip, upgrade, dismantle, enhance, Purity reset) are decided by the server with crypto rolls, in one transaction each.
  - The client only previews: cost, chances, and what is missing.
  - Equip and unequip are optimistic, with a rollback when the server refuses.
  - The client computes hero stats and run effects for the lobby. The server computes them into the run's stored loadout at run start.

## Data shapes and sizes

- **Item:** `{id, baseId, slot, rarity, level 0..15, baseStats (rarity-scaled at creation, stored per row), investedDiamonds, weaponType?, options? (stone, 1–3), dropOptions? (chest, 1–3)}`.
  - The server stores `baseStats` on the row, so catalog changes do not touch existing items.
  - Item `source` is one of gear_drop, chest, dev, starter or admin.
- **Catalog:** 21 bases, 3 in each of 7 slots (weapon, armor, helmet, gloves, boots, amulet, ring).
  - Class gear is the 5 `CLASS_SLOTS`, locked to a hero by `weaponType` or `theme`. Amulets and rings are classless.
  - `CLASS_SLOTS` is also the set of slots that can be enhanced.
  - Set bonuses no longer exist.
- **Option table:** 12 kinds with min, max, step and cap, split into stat and effect groups.
- **Upgrade table:** 15 rows.
- **Materials:** 6 (4 scroll ranks, Enhancement Stone, Purity Stone). Their order is the display order and the server's ledger order.
- **Drop identity:** `{dropKind: gear|stone|purity|scroll|chestSpill|debug, dropIndex, stageTimeMs}`.
- **Claim:** `(run, kind ∈ gear|stone|purity|scroll|chest|miniChest, index, stageTimeMs)`. The server keeps one grant per (run, kind, index) in `run_claims.granted {itemIds, gold, diamonds, materials}`. A repeat claim gets the stored grant back with `repeat: true`.
- **Caps:**
  - 60 ground drops (pool, all built up front).
  - 20 chests.
  - Up to 3 drops per chest.
  - The area file documents no inventory size cap.
- **Art:** one 512² loot atlas with 52 frames. Some drops have a coloured glow by rarity or material, some none.

## Ordering and randomness (must match the server)

- **Run streams** come from the run seed: `dropChance`, `stoneDrops` and `scrollDrops`. They are consumed in kill order.
  - Elites, bosses and splitters draw nothing.
  - Every other kill draws exactly: gear chance, stone, purity, scroll. All four draws happen whatever the outcome (C14–C18).
- **Per-drop generators** are fresh: `deriveSeed(runSeed, "gear:"+k | "scroll:"+k | "chest:"+i | "miniChest:"+i)`.
  - Each kind has its own counter: gear, stone, purity, scroll, boss chest, mini chest. That counter is the claim index.
  - Stone and purity claims carry no content.
- **Fixed draw orders** (exact rules in B10–B12, E37–E40, K81): every roll draws a fixed sequence, including draws whose result goes unused (the chest drop-option draw, the chest slot's scroll-rank draw). Options take `1 + 2 × count` draws.
- **Key order is load-bearing.**
  - The base pick is `floor(draw × 21)` over the catalog's key order.
  - The option kind pick goes through the option table in order.
  - Reordering, adding or removing a base or option changes every roll, and the server would grant something different from what was shown.
  - In C# both tables must be ordered arrays that match the TS order exactly. Do not use dictionary iteration.
- **Client-only randomness:** the ±12 px drop scatter and the 40–80 px chest-spill angle and distance use `Math.random`. They are visual only and must stay off the seeded streams.
- **Server checks on a claim:**
  - The run must be active, or have ended less than 24 h ago. This lets offline loot arrive later.
  - The claim's stage time must be ≤ the result's time.
  - Non-dev runs only: stage time ≤ stage length and ≤ `maxStageTimeFor(elapsed)`, and `index < limit`.
  - Limits (`src/data/runLimits.ts`): `dropLimit(maxRegularKills(t), p)` for gear and materials; mini-bosses started by `t`; bosses reached by `t`.
  - The server makes no per-kill check.
  - A refusal answers 409 `CLAIM_REFUSED` and writes a review flag.
  - Chest claims use the run's stored `materialFactor` and the gold bonus from the stored loadout.
- **Material factor:** the server decides it at run start and stores it on the run. The client receives it in `cmd:start-run`. Kill-chance scales are built once per run from it.
- **Kill gold:** summed by the client and sent once in the end report. The server caps it with `maxKillGold × (1 + goldBonus)`.
- **Run lock:** items granted by an active run refuse equip, upgrade, dismantle, enhance and reset with `ITEM_IN_RUN`. Unequip is not checked.

## Events and calls

- **In:** kills (regular, mini-boss, boss); `cmd:start-run {stageId, difficulty, seed, materialFactor, resumeSnapshot?}`; loadout effects; arena obstacles given back (re-pushes drops and chests); dev `cmd:debug-spawn-loot`; mouse click for the tooltip.
- **Out:** `run:loot-collected` (one per pickup, chest open, or victory force-credit); `run:ground-tooltip-opened/moved/closed` (screen px); `run:ended.killGold`; heartbeat snapshot loot entries and counters.
- **Server:** `POST /runs/:id/claims`; lobby action endpoints; dev `POST /dev/runs/:runId/claim-debug-item` (fire-and-forget, `baseId` + `rarity` only).

## Timing rules

- **Per kill:** kill gold → XP gem → four draws → spawns in the order gear, stone, purity, scroll → mini chest if elite.
- **Chest:** opens when the hero's `pickupRadius` reaches it, with no rest delay. Rewards are granted when the 380 ms open tween ends. The chest is released before the spills, so the snapshot holds the spills, not the chest.
- **Spilled drops:** 350 ms flight, then a 1000 ms rest in game time before the magnet can pull them.
- **Victory:**
  - Everything is pulled regardless of radius; chests open.
  - Victory frames use the unscaled delta.
  - At a 2500 ms cap: finish the chests, credit every remaining drop in one report, then end the run.
- **Clock:** drops update on the same scaled delta as the rest of the run, so oddity #2's single-clock decision applies here too.

## Saved and synced state

- **Mid-run snapshot (loot part):**
  - The ledger (`collectedLoot`: items, gold, diamonds, materials).
  - The six counters.
  - Grounded and flying drops with identity and position (flying drops at their landing point).
  - Unopened chests (index, kind, stage time, position).
  - Scrolls keep only their index; the rank is re-rolled.
- **On resume:**
  - The ledger is seeded before the systems are built.
  - Counters are restored.
  - Drops are re-spawned after the hero is placed. Chests come back closed.
- **Legacy naming:** stone snapshots use `enhancementStone`/`purityStone`, while everything else uses `enhancement_stone`/`purity_stone`.
- **Pending claims:** they live in the meta layer's saved run record until the server confirms them. A claim must survive an app restart to reach the server within the 24 h window.

## Performance

- Drops and chests are pooled and updated every frame without allocating; drops off-camera are hidden; one glow per drop is the main GPU cost on phones.
- The material budget fit (a Simpson sum over 1-s cells) and the rarity odds are memoized per stage and difficulty; keep them cached or precomputed in C#.

## Platform and input

- **Pickup is by proximity** (`pickupRadius`, magnet 320 px/s, collect at 18 px). There is no tap to pick up.
- **Ground tooltip is mouse only.** It ignores touch and the click that aims the Void Blink. Phones have no way to see a drop's name in-run. Steam players may also use controllers, which have no pointer.
- **Lobby item tooltips open on tap or click** (area 07, behaviours 66 and 71). Corrected after review 1: this line first said "mouse only", which is true only of the ground tooltip above (settled decision #239).
- **Distances are screen pixels.** All distances are world px tied to the Phaser camera. Unity must pick a world-unit mapping. The server's limits don't depend on distances.
- **Culling follows the view.** The view grows with the screen (oddity #10), so the cull margin must follow the camera, not fixed sizes.

## Oddity decisions that touch this area

- **#8 Owned but never seen; full ground pool (fix both).**
  - What the player owns must match what the in-run lists show.
  - Chest gear is granted at chest open but recorded in the ledger only at pickup. The ledger, snapshot and death screen must count it from the open, or the grant must move to pickup (a server change).
  - No drop may be lost when 60 are on the ground. Today the index advances and the drop is never spawned or claimed. The chest path already falls back to "put it in the report".
- **#9 Drop design kept.** Kill drops stay classless, so the player can farm gear for other heroes, and hard keeps its lower per-kill gear factor. The roll must not gain a hero bias.
- **#7 Resume restores the run as it was.** Saved drops must keep their exact positions with no new scatter. Planning decides whether to save rest timers, pull state and flight state.
- **#3 The server's loadout is the truth.** In-run gold bonus (kill gold and chest gold display), lifesteal, freeze and cooldown come from the loadout the server returns at start. It is saved with the run for resume. Then the chest gold shown matches the server's grant.
- **#1, #2, #12, #11.** DEF (and the `defPct` option) must reduce damage; crit chance is capped at 50%, in client and server stats code alike; loot timers follow the single-clock policy; dev runs keep skipping claim caps and the dev loot hooks stay.

## Open points for the architect

1. **"Never lost when the ground is full."** Pick a mechanism:
   - an overflow queue that spawns drops as slots free up (it must be saved in the snapshot);
   - a larger or growing pool (the constitution allows only bounded growth);
   - auto-credit to the ledger with an immediate claim.
   The server needs no change for the kill-drop part, since the claim stays the same; it only needs an index within the limit. Chests have the same problem: a full chest pool silently skips the chest without advancing the counter.
2. **Chest gear: grant at open or at pickup?** Keeping the server as it is means the client ledger records at open. Moving the grant to pickup needs a new claim kind on the server.
3. **The C# port of the shared rules.** It must reproduce `sfc32`, `deriveSeed`, float rounding (`round(x × 100) / 100`, 10-decimal thresholds) and table order exactly, checked by golden-vector tests against the TS. Decide where those tests live and how changes to the server's `src/data` are kept in step with the C# copy.
4. **Snapshot format.** Decide whether Unity reads the Phaser snapshot (with its legacy stone names and pre-011/012 fields) or starts a new versioned format. The sole player's data may be wiped.
5. **Pending-claim persistence on device.** Decide where the claims live (mobile background kill, Steam offline) so that they reach the server within 24 h.
6. **Tooltip on touch and controller.** Phones and controllers can't show a ground drop's name today. Decide whether that is acceptable, or add a long-press or focus alternative. Lobby tooltips have the same gap.
7. **Glow cost on low-end phones.** It may need to tie into the planned graphics quality setting.
