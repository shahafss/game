# Research: Ranked Upgrade Scrolls and Materials as Inventory Items (feature 012)

The spec has no open NEEDS CLARIFICATION. Each entry records a design decision taken from the code as it stands after 011 (`dev` at 8cab8b7). Numbers marked "measured" come from the real wave table (`buildWaveDefinition`/`effectiveWaveDefinition`) and the real `UPGRADE_STEPS`, run in scratch models during planning; the drop-model task (T012) turns them into committed tests.

Revised 2026-10-22 for the stage-based drop model (spec Clarifications 2026-10-22, including the Phase B redo answer A: boss-chest scrolls join the budget). R7, R8, R9, R10 and R13 are rewritten; R17 (below-frontier factor) and R18 (pacing) are new. R1–R5, R11, R12, R14, R15 are unchanged except where they name the rank roll.

Words: **material** = one of the six kinds a player can hold (four scroll ranks, Enhancement Stone, Purity Stone). **Stack** = one inventory tile of 1–5 units of one material.

## R1. Material ids, ranks and the rank–rarity map

- **Decision**: a new type file `src/types/material.ts`:
  - `ScrollRank = "low" | "medium" | "high" | "highest"`.
  - `MaterialId = "scroll_low" | "scroll_medium" | "scroll_high" | "scroll_highest" | "enhancement_stone" | "purity_stone"` (the same strings on the server, in the database and in the ledger).
  - `MaterialCounts = Partial<Record<MaterialId, number>>` (missing = 0).
  - `MaterialStack = { material: MaterialId; count: number; key: string }` (`key` = `${material}#${position}`, stable for Vue lists).
- A new pure config `src/data/materials.config.ts` holds `MATERIALS` (one row per id, in the FR-010 display order: scrolls Low → Highest, then Enhancement Stone, then Purity Stone) with `{ id, kind: "scroll" | "stone", rank?, name, icon, description, uses, sources }`, `SCROLL_RANK_BY_RARITY` (common, uncommon → low; rare → medium; epic → high; legendary → highest) and `MATERIAL_STACK_SIZE = 5`. The rank odds depend on the stage and live with the drop model (R7).
- A new pure rules file `src/data/materials.rules.ts`: `scrollMaterialFor(rarity)`, `toMaterialStacks(counts)`, `materialCount(counts, id)`, `addMaterials(a, b)`.
- **Rationale**: one table drives the tooltip (FR-011), the anvil's "needs" line (FR-004), the server's checks (FR-002) and the results list (FR-007). The ids are plain strings so a later trading feature can name a material without a lookup table.
- **Alternatives**: a `{ kind, rank }` pair everywhere was rejected: two fields to compare in every check and two columns in every table, for no gain.

## R2. Storage: one count per material; stacks are a view (FR-008, FR-009)

- **Decision**: the server stores **one row per (account, material)** in a new table `player_materials (account_id, material, count)`, `count >= 0`. The inventory's stacks are computed by the pure `toMaterialStacks(counts)`: `floor(count / 5)` full stacks, then one stack of `count % 5` if it is not 0, in `MATERIALS` order. The same function runs on the client (Materials tab) and in tests.
- **Why this satisfies FR-009 exactly**: FR-009's rules (gain fills the partial stack first, spend takes from the partial stack first, at most one partial stack, an empty stack disappears) describe precisely the chunking of one number into fives. Storing the count makes those rules true by construction; storing stack rows would store a derived value and need code (and tests) to keep it from drifting, inside every grant and spend.
- **What the player sees** is unchanged by this choice: tiles of 5, 5 and 2 for 12 Low scrolls, each with icon, name, rank and count (FR-008, US2 AC1).
- **Later trading (FR-015)**: materials are account-level, never hero-bound; a trade moves a count between two accounts in one ledger transaction. Nothing in this feature needs stack identities.
- **Alternatives**:
  - Stack rows (one row per tile with a 1–5 count): rejected for the reason above.
  - Six more columns on `player_states` (four scroll ranks + the two existing stones): rejected. Every new material would need a migration, two code paths (stones on the state row, items elsewhere) would remain, and FR-013 asks for the counters to go.

## R3. The ledger and the never-negative guard (FR-014)

- **Decision**: `ledger_entries` gains `material_deltas jsonb NOT NULL DEFAULT '{}'` (`MaterialCounts`, signed). `LedgerService.record` applies an entry's material deltas to `player_materials` in the caller's transaction, in `MATERIALS` order:
  - a positive delta: `INSERT … ON CONFLICT (account_id, material) DO UPDATE SET count = player_materials.count + delta`;
  - a negative delta: `UPDATE … SET count = count + delta WHERE account_id = … AND material = … AND count + delta >= 0 RETURNING`; no row back = refusal, which throws, so the whole transaction (gold, diamonds and every other delta of the entry) rolls back.
- Refusal codes keep 010/011's names and stay in `KNOWN_ERROR_CODES`: `NOT_ENOUGH_SCROLLS` (message names the rank, "You need 2 Medium scrolls."), `NOT_ENOUGH_STONES`, `NOT_ENOUGH_PURITY_STONES`.
- `CurrencyChange`, `LedgerEntryInput` and `Balances` lose `rareScrolls`, `enhancementStones`, `purityStones` and gain `materials?: MaterialCounts`. Gold, diamonds and passive points keep their columns and their single conditional update.
- The three old delta columns (`rare_scrolls_delta`, `enhancement_stones_delta`, `purity_stones_delta`) **stay** on `ledger_entries` (default 0, never written after 012) so the history written before this feature still explains itself (Principle VIII "balances must be explainable"). The Drizzle schema keeps them with a comment.
- **Rationale**: one place applies every balance change, as today; atomicity and the retry-safety of each caller (locked player row + `action_requests`/`run_claims` idempotency) are unchanged.
- **Alternatives**: one ledger row per material change was rejected: a boss chest grants up to three materials in one claim, and per-row writes would split one event into several entries.

## R4. Migration 0004 and the reset (FR-013)

- **Decision**: one migration `0004`, generated with `npm --prefix server run db:generate` and then edited so the statements run in this order:
  1. create `player_materials` (PK `(account_id, material)`, FK to `accounts` on delete cascade, `count >= 0` check, `material IN (…six ids…)` check);
  2. add `ledger_entries.material_deltas`; extend the `reason` check with `'materials_reset'`;
  3. **reset entry**: for every `player_states` row with a non-zero `rare_scrolls`, `enhancement_stones` or `purity_stones`, insert one ledger entry `reason = 'materials_reset'` with the negated old balances in the old delta columns (gold, diamonds, passive points 0, `details = {"feature": "012"}`), so the dropped balances net to zero in the ledger;
  4. drop the three `player_states` columns and their checks;
  5. extend `run_claims_kind_check` with `'scroll'`.
- No conversion into items (Clarifications Q5). Every account starts with no material rows. `progressed_at` is not touched by the migration.
- A `schema.spec.ts` case runs the migration on PGlite over a state with old balances and checks: columns gone, one reset entry with the negated values, `player_materials` empty.
- **Alternatives**: dropping the ledger's old delta columns too was rejected (history loss, Principle VIII); a silent column drop without the reset entry was rejected for the same reason. The reset entry costs one SQL statement.

## R5. Upgrade cost: ranked scrolls from +1 (FR-001–FR-004)

- **Decision**: `UpgradeStep.rareScrolls` becomes `scrolls`: 1 for targets +1 to +5, 2 for +6 to +10, 3 for +11 to +15. Gold, diamonds, `successChance` and `levelDropChance` are unchanged (010 FR-002). A helper `upgradeScrollCost(step, rarity) → { material, count }` returns the item's material via `scrollMaterialFor(rarity)`.
- `UpgradeCost` (`upgrade.rules.ts`, the `spent` of `applyUpgradeRoll`) becomes `{ gold, diamonds, scrolls, scrollMaterial }`, with `scrollMaterial = scrollMaterialFor(item.rarity)`. The client's `useUpgrade` preview (`UpgradeMaterial` "rareScrolls" → "scrolls") adds the player's count of that material and, when short, the missing scrolls with the rank named ("1 more Medium scroll" / "You need a Highest scroll").
- Server `upgradeItem`: the refusal order stays gold, diamonds, then scrolls, all **before** the roll; the scroll check reads the account's `player_materials` count of `scrollMaterial` (new `PlayerStateService.materialCounts(tx, accountId)`) and refuses `NOT_ENOUGH_SCROLLS` naming the rank. Then one ledger entry with `goldDelta`, `diamondsDelta` and `materials: { [scrollMaterial]: -scrolls }` (success or failure, as 010); the ledger's own guard (R3) backs the check up. `ActionResultDto` upgrade `spent` becomes `{ gold, diamonds, scrolls, scrollMaterial }`.
- `enhanceItem` / `resetItemOptions` (011) read the same counts for `enhancement_stone` / `purity_stone` and spend through `materials`; their refusal order and codes are unchanged.
- A level drop across a step boundary (+11 → +10) needs no code: the next attempt reads the step of its new level (spec Edge Cases).
- **Rationale**: the rank follows the item's rarity, which never changes, so the cost stays a pure function of `(level, rarity)`; the anvil, the server and the tests all call it.

## R6. Expected scroll totals per item (FR-003, vision §4.2) (measured)

Expected cost from +0, including retries and level drops, with 010's ladder. Analytic: `T(L) = (cost(L) + (1 − p) × d × T(L−1)) / p`, summed; a 20,000-item Monte Carlo per target confirms it.

| From +0 to | Attempts | Gold | Diamonds | Scrolls (012: 1/2/3) | Rare scrolls (010) | Median / 90th percentile scrolls |
|---|---|---|---|---|---|---|
| +5 | 5.4 | 1,186 | 0 | **5.4** | 0 | 5 / 6 |
| +10 | 15.8 | 11,455 | 70 | **26.3** | 0 | 25 / 38 |
| +15 | 84.1 | 166,983 | 1,457 | **224.7** | 100.8 | 174 / 447 |

- Scrolls to +15 are **2.2× 010's 100** rare scrolls, all of the item's rank. How long that takes is the pacing of R18; per rank at the stage-5 frontier (1 h/day, R18 assumptions):

| Item rarity (rank) | Rank share on stage 5 | Scrolls of that rank per hour | Days to +10 | Days to +15 |
|---|---|---|---|---|
| common / uncommon (Low) | 76.8% | 2.19 | **12.0** | **102.6** |

*Phase D (2026-10-22): the table above uses 30 s per wave. At the measured 22 s every "per hour" value is ×1.36 and every day count ×0.73 (Low: 2.99 per hour, 8.8 / 75 days). The same scaling applies to R18's "Other stages" and to the first Low scroll (about 32 minutes instead of 44).*
| rare (Medium) | 14.4% | 0.41 | 64 | 548 |
| epic (High) | 6.5% | 0.19 | 142 | ≈1,200 |
| legendary (Highest) | 2.2% | 0.06 | 420 | ≈3,600 |

- Higher ranks are meant to come from later stages (FR-005b): on a stage-50 frontier (synthetic 30-wave table) Highest scrolls arrive at about 1.1 per hour, +15 legendary ≈ 206 days. With only 5 stages today, epic and legendary +15 are out of reach for years; this is the approved direction (slow, months to max) and is shown at the gate.
- A later retune changes only the drop constants (R7) or the per-step costs in `UPGRADE_STEPS`; the pacing test (R18) re-checks it.

## R7. Stage material budget and per-kill chances (FR-005, FR-005a, SC-002) (measured)

- **Decision**: one pure model in new `src/data/materialDrops.config.ts` (constants) and `src/data/materialDrops.rules.ts` (functions), for three drop kinds `DropMaterialKind = "scroll" | "stone" | "purity"` (scroll = any rank; the rank is drawn separately, R8).
- **Budget per full normal run** (expected drops of a kind, kills and boss chests together):
  - `materialBudget(kind, stageNumber, difficulty) = MATERIAL_BUDGET_STAGE_1[kind] × stageCurve(stageNumber) × (difficulty === "hard" ? HARD_MATERIAL_MULTIPLIER : 1)`
  - `stageCurve(s) = (1 − e^(−s/MATERIAL_CURVE_LEVELLING)) / (1 − e^(−1/MATERIAL_CURVE_LEVELLING))`, `MATERIAL_CURVE_LEVELLING = 20`: `stageCurve(1) = 1`, almost linear for the first stages (stage 5: 4.54), half-way to its ceiling by stage 14, levels off at ≈ 20.5 (stage 100: 20.4, stage 200: 20.5). Bounded for every stage number, no code change for new stages.
  - `MATERIAL_BUDGET_STAGE_1 = { scroll: 0.18, stone: 0.11, purity: 0.022 }`. Scroll: tuned to the pacing target (R18). Stone: keeps 011's stage-5 value (0.5 per full normal run; stage 1 rises from 011's 0.05 to 0.11). Purity: stone / `PURITY_CHANCE_DIVISOR` (5), as in 011.
  - `HARD_MATERIAL_MULTIPLIER = 1.5`: hard gives 1.5× per run; with hard waves taking about twice as long (5× enemies spawned 2.5× faster), that is 0.75× per minute of the same normal stage, below the next normal stage (FR-005a). This replaces 011's implicit 5× (5× enemies at the same per-kill chance) for stones; gear drops are unchanged.
- **Per-kill chance derived from the budget and the stage's wave table**:
  - `MATERIAL_ARCHETYPE_WEIGHT = { grunt: 1, runner: 1, brute: 3, caster: 3, elite: 20, boss: 2000 }`, `MATERIAL_WAVE_GROWTH = 1.02` (011's weights and wave growth; the boss weight rises from 300 to 2000 so boss chests carry about half of a run's budget, answer A).
  - `weight(archetype, wave) = MATERIAL_ARCHETYPE_WEIGHT[archetype] × 1.02^(wave − 1)`.
  - `stageWaveTable(stageId, difficulty) = [effectiveWaveDefinition(1, difficulty) … effectiveWaveDefinition(waveCount, difficulty)]` (the stage's wave count; when stages get their own waves, only this function changes).
  - `expectedWeight(waves) = Σ over waves Σ over composition entries quantity × (entry.weight / Σ entry weights) × weight(archetype, wave)` (bosses included: a boss wave's quantity is its boss count, 5 on hard).
  - `materialDropScales(stageNumber, waves, difficulty, factor) → Record<DropMaterialKind, number>`, each `materialBudget(kind, stageNumber, difficulty) × factor / expectedWeight(waves)`. Computed **once per run** (client: at run start; server: per claim, memoised by `stageId|difficulty|factor`), so the hot path is one multiply and one `Math.pow` per kill, as in 011.
  - `materialDropChance(scales, kind, archetype, wave) = min(1, scales[kind] × weight(archetype, wave))`. The client draws it **per non-boss kill**; for a boss the same chance is the boss chest's draw (R10). A boss kill draws nothing per kill.
  - So the expected drops of a full run equal the budget **exactly**, whatever the wave table: doubling every wave's enemies halves each chance and leaves the budget (SC-002). A grunt in wave 1 of stage 1 has 0.0057% for a scroll, never zero.
- **Measured** (normal unless named; stages 50/100/200 on a synthetic 30-wave table built with `buildWaveDefinition`; minutes from R18's Phase B 30 s per wave; the per-minute ordering is the same at the Phase D 22 s):

| Stage (waves) | Scrolls / run | Stones / run | Purity / run | Hard scrolls / run | Scrolls / min (normal · hard) | Boss-chest scroll chance by boss wave |
|---|---|---|---|---|---|---|
| 1 (10) | 0.18 | 0.11 | 0.022 | 0.27 | 0.036 · 0.027 | 13.9% |
| 2 (15) | 0.35 | 0.21 | 0.043 | 0.53 | 0.047 · 0.035 | 19.1% |
| 3 (20) | 0.51 | 0.31 | 0.063 | 0.77 | 0.051 · 0.039 | 14.6 / 17.8% |
| 4 (25) | 0.67 | 0.41 | 0.082 | 1.00 | 0.054 · 0.040 | 14.6 / 17.8% |
| 5 (30) | 0.82 | 0.50 | 0.100 | 1.22 | 0.055 · 0.041 | 11.8 / 14.4 / 17.6% |
| 50 (30) | 3.39 | 2.07 | 0.41 | 5.08 | 0.226 · 0.169 | 49.0 / 59.8 / 72.9% |
| 100 (30) | 3.67 | 2.24 | 0.45 | 5.50 | 0.244 · 0.183 | 53.1 / 64.7 / 78.8% |
| 200 (30) | 3.69 | 2.26 | 0.45 | 5.54 | 0.246 · 0.185 | 53.4 / 65.1 / 79.4% |

- Per minute rises with every stage (stage 4 → 5 is the tightest step: 0.0536 → 0.0547) and hard per minute stays below the next normal stage. A boss-chest chance never reaches 1 for stages ≤ 200 (the `min(1, …)` is a guard only).
- **Alternatives**: a per-stage table of chances (rejected: breaks when waves are retuned, FR-005a); a budget proportional to run length (rejected: retuning wave counts would change the budget per run); keeping 30%/60% chests (rejected by the user at the redo: chests alone would fill the pacing target).

## R8. Scroll rank odds by stage (FR-005b) (measured)

- **Decision**: `scrollRankOdds(stageNumber)` interpolates from `SCROLL_RANK_ODDS_STAGE_1 = { low: 0.85, medium: 0.11, high: 0.035, highest: 0.005 }` to `SCROLL_RANK_ODDS_LIMIT = { low: 0.40, medium: 0.30, high: 0.20, highest: 0.10 }` with `t(s) = 1 − e^(−(s − 1)/SCROLL_RANK_LEVELLING)`, `SCROLL_RANK_LEVELLING = 20`. Both ends sum to 1, so every stage's odds do.
- `rollScrollRank(rng, stageNumber)` draws **exactly one** number against the cumulative odds (Low → Highest). Kill scrolls derive it per claim from the seed (R9); a chest draws it last (R10).

| Stage | Low | Medium | High | Highest |
|---|---|---|---|---|
| 1 | 85.0% | 11.0% | 3.5% | 0.5% |
| 2 | 82.8% | 11.9% | 4.3% | 1.0% |
| 3 | 80.7% | 12.8% | 5.1% | 1.4% |
| 4 | 78.7% | 13.6% | 5.8% | 1.8% |
| 5 | 76.8% | 14.4% | 6.5% | 2.2% |
| 50 | 43.9% | 28.4% | 18.6% | 9.2% |
| 100 | 40.3% | 29.9% | 19.9% | 9.9% |
| 200 | 40.0% | 30.0% | 20.0% | 10.0% |

- Low stays the most likely rank at every stage, matching today's gear (common is 60% of gear drops), so the pacing item (R18) is a common item using Low scrolls. The later stage-based gear rarity feature can reuse `t(s)`.
- The material tooltip shows these odds for the stage the player last selected (contracts/inventory-ui.md).

## R9. Scroll drops from kills: the claim path (FR-006)

- **Decision**: one new claim kind `scroll` on `POST /runs/:runId/claims`, beside `gear`, `elite`, `chest`, `stone`, `purity`; its own index counter (`nextScrollDropIndex`).
  - **Client**: `GearDropSystem` draws **once per non-boss kill** from a new seeded run stream `scrollDrops` against `materialDropChance(scales, "scroll", archetype, wave)`, after the existing gear and two stone draws, which use other streams. A hit spawns a pooled ground drop with kind `scroll` and no item; it is pulled and collected like a stone and reports the claim on pickup. The rank the client shows is `rollScrollRank(createRng(deriveSeed(runSeed, "scroll:" + index)).next, stageNumber)`, the same derivation the server uses.
  - **Server**: `rollScrollRank(createRng(deriveSeed(run.seed, "scroll:" + index)).next, stageNumberOf(run.stageId))` (the existing per-claim seed pattern), so the rank is the server's (Principle II).
  - **Limit**: `maxScrollDrops(stageId, difficulty, upToWave, factor)` in `runLimits.ts`, through the existing `maxMaterialDrops` (mean upper bound + 4 deviations + 3, every non-boss enemy of a wave at the wave's best chance), now fed by `materialDropScales` with the run's stored `material_factor`. `maxStoneDrops`/`maxPurityDrops` move to the same scales. The existing reachability, stage and survived-wave rules apply.
  - Grant: one `run_loot` ledger entry with `materials: { scroll_<rank>: 1 }`, details `{ kind, index, wave, material }`; `run_claims.granted` stores `materials`. A repeat answers with the stored grant.
- **Stones** keep their claim kinds and stream; only their chance changes (`materialDropChance(scales, "stone" | "purity", …)` instead of `stoneDropChance`/`purityDropChance`, which are removed with the `STONE_*` constants).

## R10. Boss chests: scroll from the budget, rank drawn last (FR-005, FR-006, SC-005)

- **Decision**: `rollChestLoot(wave, isBoss, rng, scales, stageNumber)` (the `stageNumber` argument stays for the rank; `scales` from R7 replace the stone chances). Draw order:
  1. item count, items, gold, diamonds — unchanged, so for the same seed and chest these are identical to today (golden test T002, SC-005);
  2. boss chests only: the scroll hit `rng() < materialDropChance(scales, "scroll", "boss", wave)` — at the position of today's wave-20+ scroll draw, but now for **every** boss chest (waves 10, 20, 30, …; answer A);
  3. boss chests only: the stone draw, then the Purity draw, each at the new chances;
  4. only when the scroll hit: the rank, `rollScrollRank(rng, stageNumber)`, last.
- A wave-10 boss chest draws one more number than today (the scroll hit), so its stone and Purity outcomes for a seed shift; they change anyway because their chances change (FR-005a). The golden test therefore pins items, gold and diamonds for every chest unchanged, and the scroll/stone draws as new literals captured after the change (US3 AC5, SC-005 as revised).
- `ChestRoll.rareScrolls` becomes `scrollRank: ScrollRank | null`; `enhancementStones`/`purityStones` stay as 0/1 numbers on `ChestRoll`. Both callers (`ClaimsService.grant`, `BossDirector.grantChestRewards`) map the roll with one shared helper `chestMaterials(roll) → MaterialCounts`. Non-boss chests draw no materials.
- `RARE_SCROLL_CHEST_CHANCES` is removed.

## R11. Client state and the material counts

- **Decision**: `useGameState` replaces `rareScrolls`, `enhancementStones`, `purityStones` with one reactive `materials: Record<MaterialId, number>` (all six keys, 0 default), filled from `PlayerStateDto.materials` in `applyServerState`. `CurrencyDelta` loses the three fields; `canAfford` gains an optional `materials` part. `mergeRunGrant(items, gold, diamonds, materials)`.
- `PlayerStateDto.materials: MaterialCounts` (counts, not stacks; the client derives stacks, R2). The server's `toDto` reads `player_materials` rows of the account.
- Consumers move to `state.materials[id]`: `UpgradeAnvil` (the needed rank), `EnhanceAnvil` (both stones), `useUpgrade`, `useEnhancement`, `RunResultModal`, `useRunSync`, dev tools.

## R12. Inventory UI: Gear | Materials tabs, tile and tooltip (FR-010–FR-012)

- **Decision**:
  - `useInventory`: `InventoryFilter` and `setFilter` are removed; `tab: "gear" | "materials"` (default `gear`) and `materialStacks = computed(() => toMaterialStacks(state.materials))` are added. Gear keeps the sort (power, level) and every slot, jewelry included.
  - `InventoryGrid`: the four filter buttons become a two-button tab row (`data-testid="inventory-tab-gear"`, `inventory-tab-materials`); the sort select shows on the Gear tab only. The Materials tab renders `MaterialTile`s in `MATERIALS` order; an empty Materials tab shows "No materials yet. Scrolls and stones drop in runs." Both the Character screen and the Blacksmith use the same grid, so both get the tabs.
  - New `MaterialTile.tsx`: same tile size and frame as `ItemTile` (one look for all three kinds, FR-008): icon, short name, rank colour for scrolls (Low = common colour, Medium = rare, High = epic, Highest = legendary), count badge `×N`. It never emits `select`/`equip`; tapping opens the tooltip.
  - New `MaterialTooltip.tsx`: name, rank, count (the stack's), total owned, "Used for: upgrading common and uncommon items" (scrolls) or the stone's use, "Drops from: …" from `MATERIALS`; a Close button only, no Equip (FR-011).
  - `CurrencyBar`: the 📜 pill and `data-testid="currency-rare-scrolls"` are removed (FR-012).
  - `UpgradeAnvil`: the cost chip shows "<Rank> scroll × N" with the player's count of that rank ("You have 3"); when short, the reason names the rank. `EnhanceAnvil` reads `state.materials.enhancement_stone` / `purity_stone` (text unchanged).
  - `RunResultModal`: one line per scroll rank earned ("Medium scroll ×2"), then stones (FR-007).
- **Rationale**: one grid serves both screens today, so the tab change lands once. The tile reuses the gear tile's dimensions so the grid stays uniform.

## R13. Run state, streams and resume

- `RUN_STREAM_NAMES` gains `scrollDrops` (optional on restore, like 011's streams).
- `MidRunSnapshot` gains `nextScrollDropIndex` (missing = 0). `LootSnapshot` gains a `ScrollLootSnapshot = { type: "scroll"; dropIndex; wave; x; y }`; a restored scroll drop keeps its index, so its rank is the same.
- `RunLootSnapshot` and `RunLootLedger` replace `enhancementStones`/`purityStones` with `materials: MaterialCounts`; a snapshot saved before 012 maps its two stone numbers into `materials` on restore (two lines in `RunLootLedger`'s constructor).
- The resume path must know the new kind, or a reload drops the whole active run record: `usePersistence` (`isRunClaim` + `scroll`, `isMidRunSnapshot` with optional `nextScrollDropIndex`), `buildHeartbeatSnapshot` and `hydrateRunLoot` (scroll drops with their index), `buildRunRandomWiring` (stream, index and the run's `materialFactor`, R17). The run's drop scales (R7) are built once at run start from the stage, difficulty and factor and handed to `GearDropSystem` and `BossDirector` (replacing their `stageNumber`-based stone chances); a resumed run rebuilds them from the same inputs. The dev spawn (`cmd:debug-spawn-loot`, `spawnDebugGearDrop`) gains kind `scroll` for Cypress and manual checks.
- `run:loot-collected` (`BridgeEventMap`) replaces `enhancementStones?`/`purityStones?` with `materials?: MaterialCounts`; `createLootCollectedHandler` forwards it.

## R14. Results, run end and old claim rows

- `RunClaimResponse` and `RunResultDto.loot` replace `rareScrolls`, `enhancementStones`, `purityStones` with `materials: MaterialCounts`. `lootOf` sums `granted.materials` over the claims.
- `RunClaimGrant` gains `materials?: MaterialCounts`; rows written before 012 (`rareScrolls`, `enhancementStones`, `purityStones`) are **not** summed into materials (their balances were reset, FR-013); `storedGrant` answers a repeat of such an old claim with empty materials. Only the developer's account has such rows.

## R15. Development tools (FR-016)

- `DevGrantRequest` replaces the three fields with `materials?: MaterialCounts` (each 0..`DEV_MAX_AMOUNT`, validated against the six ids). `dev reset` zeroes every material through one ledger entry. The Blacksmith's dev button grants 5 of each scroll rank and 2 of each stone; `useDevTools` and the Cypress `grant`/`spawnLoot` commands follow (`spawnLoot` gains kind `scroll`).
- All gated by `import.meta.env.DEV` on the client and `DEV_TOOLS=1` on the server, as today.

## R16. Vision document (FR-017)

- `docs/vision.md` §4.2: the cost table's "Rare scrolls" column becomes "Scrolls (item's rank)" with 1/2/3 by step; the expected totals line becomes "about 5 scrolls to +5, 26 to +10, 225 to +15"; the sources paragraph names the stage budget (R7: formula, 0.18 scrolls per stage-1 run rising to ≈ 0.82 on stage 5 and levelling off near 3.7; boss chests part of it; hard 1.5×), the rank odds by stage (R8), the below-frontier factor (R17) and the pacing target with its assumptions (R18). §5.1 (materials) names the four ranks, stacks of 5 and the Materials tab. Decision log: one row for 012 (stage-based drops, chest scrolls in the budget, frontier factor, pacing).

## R17. Below-frontier factor (FR-005c)

- **Decision**: `materialFactor(stageNumber, highestUnlockedStageNumber) = max(MATERIAL_FACTOR_FLOOR, MATERIAL_FACTOR_STEP^max(0, highest − stage − MATERIAL_FACTOR_FULL_STAGES))` with `MATERIAL_FACTOR_FULL_STAGES = 2`, `MATERIAL_FACTOR_STEP = 0.75`, `MATERIAL_FACTOR_FLOOR = 0.1`. Gap 0–2: 1; 3: 0.75; 4: 0.5625; 5: 0.4219; … ; from gap 11 on: 0.1. `highestUnlockedStageNumber` = the largest `stageNumberOf` in `player_states.unlocked_stages` (the same for both difficulties).
- **Decided at run start by the server** (`RunsService.start`, in the run's transaction, from the locked player row) and stored on the run: `runs.material_factor double precision NOT NULL DEFAULT 1` with a check `material_factor >= 0.1 AND material_factor <= 1` (migration 0004; existing rows read 1). Unlocking a stage mid-run does not change it.
- **Applied on both sides** through `materialDropScales(…, factor)`: client kill draws and chest rolls, server chest rolls and every material limit. It multiplies all three kinds, kills and chests (FR-005c).
- **Transport**: `StartRunResponse.materialFactor` and `ResumeRunResponse.materialFactor`; `cmd:start-run` carries it to Phaser (`buildRunRandomWiring` input, then `GearDropSystem`/`BossDirector` options); the active run record (`usePersistence`) stores it, a record without it reads 1.
- **Shown before the run**: `StageCard` shows "Material drops 75%" (`data-testid="stage-material-factor"`) when the factor is below 1, computed on the client with the same pure `materialFactor` from `state.unlockedStages` (display only; the server's stored value is the one applied).
- **Alternatives**: computing the factor per claim from the current unlocked list (rejected: changes mid-run when a stage unlocks, and client and server could disagree on the drops a seed gives); a daily replay limit (out of scope, its own feature).

## R18. Pacing target and simulation (FR-005d, SC-006) (measured)

- **Assumptions** (user-confirmed 2026-10-22), stated as named constants in the test:
  - About **22 s per wave** on normal (stage 1 ≈ 3.7 min, stage 5 ≈ 11 min); hard waves 2× as long. *Revised at the Phase D gate (2026-10-22): the user timed stage 1 at 3:04 for 10 waves and stage 5 at 9:07 for 25 waves (was 30 s, the Phase B assumption).*
  - On the frontier the player **wins 50%** of runs. A lost run dies in wave `d`, uniform over 1..waveCount; it keeps the expected drops of waves 1..d−1 (kills and boss chests) plus half of wave d's kill drops (a boss wave's chest never counts), and lasts `(d − 0.5) × 22 / 60` minutes. Breaks are not counted separately (they are inside the 22 s). `MATERIAL_BUDGET_STAGE_1.scroll = 0.18` was tuned under exactly this model.
  - **1 hour of play a day**, all on frontier stages (full factor, R17). The reference frontier is **stage 5**, today's last stage.
  - The item is of the rarity that is common at the frontier (common, R8), so it uses **Low** scrolls.
- **Computation** (analytic, no randomness): expected Low scrolls per hour = Low share (R8) × (expected scrolls of a won or lost run, from R7's chances and the boss-chest chances) ÷ expected minutes per run × 60. Days to +N = mean scrolls to +N (R6) ÷ Low per hour.
- **Result at stage 5** (22 s per wave, Phase D): 2.99 Low scrolls per hour → **+10 in 8.8 days, +15 in 75.1 days** (targets 9 and 75, ±15%: 7.65–10.35 and 63.75–86.25). The user kept the budget at the Phase D gate and moved the target to these values (spec Clarifications, "Q (Phase D test)"). *Phase B result at 30 s per wave, kept for history: 2.19 per hour, 12.0 / 102.6 days against 14 / 90.* The mean costs (26.3 and 224.7, ratio 8.5) are close to the target ratio (75 / 9 = 8.3), so at a constant rate about 2.61–3.44 Low scrolls per hour satisfy both; 2.99 sits in that window. *(Phase B, against 14 / 90: ratio 6.4, window 2.17–2.21.)* A retune of waves, run assumptions or costs that leaves it is caught by the test.
- **Other stages** (information, not asserted; same assumptions): at 22 s per wave: stage 1 → 14.3 / 122 days; stage 3 → 9.1 / 78; stage 10 → 5.5 / 47; stage 50 → 3.7 / 32 (Phase B at 30 s: 19.5 / 166, 12.4 / 106, 7.5 / 64, 5.1 / 43) (Low share falls but the budget rises faster). Later stages pace faster for a common item until the stage-based gear rarity feature makes a higher rarity the frontier's common one; that feature reruns this test per stage.
- **First +1 for a new player** (spec Edge Cases): stage 1 gives 0.153 Low scrolls per full run (0.18 × 85%); 14% of players have one after 1 full run, 37% after 3, 53% after 5, 78% after 10; mean about **32 minutes** of stage-1 play at 22 s per wave (44 at the Phase B 30 s) with the 50% win assumption (a new player wins stage 1 more often, which shortens it).
- **Test**: new `tests/unit/data/materialPacing.spec.ts` asserts the two day counts within ±15% of 9 and 75 (14 and 90 before the Phase D revision), and exports nothing (the assumptions stay in the test).
