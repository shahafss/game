# Implementation Plan: Chest and Gear Drop Redesign

**Branch**: none yet (the user creates it; `.specify/feature.json` points to `specs/026-chest-loot-redesign`) | **Date**: 2026-11-04 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/026-chest-loot-redesign/spec.md`

## Summary

The drop rules in `src/data/` are rewritten; the game and the server keep calling the same pure
seeded rules (Principles II, IX), so the server needs only its call sites and ledger details
changed.

- **Rarity** ([research R1](research.md#r1-rarity-odds-the-unlock-bands)): one odds builder for
  three sources (kill, mini chest, boss chest): legendary and the boss chest's early tier first,
  then the band's newest tier takes 10 → 60% (+15 mini, +30 boss) of the remainder, and the older
  unlocked tiers split the rest by halving. Today's entry-stage table moves to `enemies.config`
  as the HP/balance table, unchanged (FR-019, R2).
- **Upgraded drops** (R3): one extra draw per gear piece gives level 0 or +1..+5
  (30 / 50 / 80% upgraded, 16 / 8 / 4 / 2 / 1 split).
- **Chests** (R4, R8): a drop-count draw (1–3 by chest), drop 1 gear, drops 2–3 one slot draw each
  that decides scroll / stone / purity / empty (the below-frontier cut) / gear. `ChestRoll`
  becomes a list of drops.
- **Materials** (R5): scroll budget unchanged, stone and purity budget halved. The chest weights
  become per-slot weights (mini 1200, boss 1500), read on normal at full factor so chests are
  identical on hard and on replays; kills take the rest of the budget on each difficulty. The
  budget per full run holds exactly by construction.
- **Hard** (R6): the kill gear factor is derived from the new chest gear: 0.758 on stage 1 →
  0.663 on stage 50 (today 0.620 → 0.608).
- **Client**: `BossDirector` and `GearDropSystem` use the new rules and spill every drop as 025
  does; the ground tooltip shows `+N` (FR-016). The 013 dev `forceGear` switch goes (FR-015).
- **Docs**: `docs/vision.md` 4.2 / 4.3 / 4.4 and the decision log (FR-017).

### Fitted numbers the spec asked the plan for

**FR-010 per-drop material chances** ([research R5](research.md#r5-the-material-model-refit)):
mini chest slot weight **1200**, boss chest slot weight **1500**, stone budget **0.009855**, purity
**0.001971** per stage-1 minute (scroll 0.03226 unchanged). Result per chest:

| Stage | Mini chest: scroll per chest | Boss chest: material share of drops 2–3 (boss 1 / 2 / 3) | Kills' share of the scroll budget (today) |
|-------|------------------------------|------------------------------------------------------------|-------------------------------------------|
| 1 | 1.7–1.9% | 8 / 8 / 9% | 27% (35%) |
| 15 | 7.5–8.8% | 35 / 37 / 40% | 37% (47%) |
| 30 | 10.0–11.7% | 47 / 50 / 53% | 45% (56%) |
| 50 | 11.6–13.5% | 55 / 58 / 62% | 48% (60%) |

Scrolls per full normal run equal today's budget (0.48 on stage 1 … 5.69 on stage 50), stones are
half of today's, purity is a fifth of stones: exact by construction, pinned by tests within 0.1%.
Order scroll > stone > purity holds in every slot (1 : 0.31 : 0.06).

**FR-011 hard kill gear factor**: `(1.5 x (N_kill + N_chest) - N_chest) / H_kill` per stage,
derived and memoised: 0.758 (stage 1), 0.731 (5), 0.704 (10), 0.694 (15), 0.682 (20), 0.668
(30), 0.660 (40), 0.663 (50).

**FR-013 draw order**: [contracts/shared-rules.md](contracts/shared-rules.md#draw-order--boss-chest-rollchestloot)
(kill gear: base, rarity, level; chests: count, gold, diamonds, then per drop: slot draw for
drops 2–3, then rank for a scroll or base, rarity, level, option chance, options for a gear piece).

**SC-007 information** ([research R12](research.md#r12-sc-007-information-not-targets)): gear per
full run 43.5 / 49.2 / 58.3 / 63.0 / 75.6 / 87.9 / 88.6 on stages 1 / 8 / 15 / 20 / 30 / 41 / 50
(today 26.3 … 69.7, +65% on stage 1, +27% on stage 50); upgraded 18.6 → 32.0 and +5 0.60 → 1.03
per run (today 0); hours to a full 7-slot set of the newest tier 0.65 / 0.24 / 0.56 / 0.25 / 0.47 /
0.14 / 0.09 (today: no Uncommon on stage 1, then 1.09 / 0.92 / 0.27 / 0.71 / 0.14 / 0.08).

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3 (TSX) + `@emotion/css`; Phaser 4; NestJS 11 + Drizzle (server).
No new dependency.

**Storage**: Postgres (server): no schema change, no migration (FR-018); ledger `details` JSON
gains `level`.

**Testing**: Vitest (client `tests/unit`, server `server/test` with PGlite); Cypress E2E
unchanged in scope (must still pass).

**Target Platform**: mobile-first web client; NestJS server on Railway.

**Project Type**: web game with a server (shared pure rules in `src/data`, `src/types`).

**Performance Goals**: no allocation per drop in the game's hot paths: odds memoised and frozen
per (source, stage), slot chances computed per chest open (a few per minute), `GearDrop`'s art
object reused (Constitution V).

**Constraints**: game and server rolls identical for the same seed (SC-006); budgets exact
(SC-004); enemy HP and the reference TTK unchanged (FR-019).

**Scale/Scope**: shared rules: 6 files changed (`gearRarity.config/.rules`, `loot.config/.rules`,
`materialDrops.config/.rules`, plus `enemies.config`, `combatBalance.rules`, `runLimits` call
sites); client systems: `BossDirector`, `GearDropSystem`, `GearDrop`, `buildRunRandomWiring`,
`RunScene` wiring, `GroundTooltip`; server: `claims.service.ts`; tests: about 15 spec files
updated; `docs/vision.md`.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: pass.*

| Principle | Check |
|-----------|-------|
| I. Bridge-only boundary | Rules stay in `src/data` (pure, no Vue/Phaser/DOM). The ground tooltip level travels in the existing `run:ground-tooltip-opened` payload (type in `BridgeEventMap`). The server imports only `@/data`, `@/types` via `sync-shared.mjs`. ✅ |
| II. Server-owned state | The server decides every drop from the run seed (claims); the game shows the same roll. Kill gear, chest gear, levels, options and materials are granted only by claims. ✅ |
| III. Test-first | Every task starts with failing tests: odds, level roll, chest roll + draw order, budget, hard ratio, server parity. Outdated 013/015 tests are rewritten in the task that changes the behaviour, with the reason (bands replaced, stones halved). ✅ |
| IV. Strict TS & style | Discriminated `ChestDrop` union, no `any`, house style. ✅ |
| V. Mobile performance | Memoised frozen odds, no per-frame allocation; chest roll happens on open only. ✅ |
| VI. Simplicity | No new layer; dead constants removed (`chestGearChance`, `ELITE_SHARE_BONUS`, `GEAR_DROP_CHANCE_ELITE`, `forceGear`, old chest chance helpers). The HP table moves next to its only users. ✅ |
| VII. Security | Claims stay atomic and idempotent per (run, kind, index); plausibility limits follow the new rules; no new endpoint. ✅ |
| VIII. Fair economy | Every item and material is recorded in the ledger (one row per item, one for currencies/materials). Nothing purchasable. ✅ |
| IX. Portable logic, seeded | All randomness from the server seed via `deriveSeed`; rules pure and shared. ✅ |

One recorded deviation (Complexity Tracking): the T007–T014 batch.

## Project Structure

### Documentation (this feature)

```text
specs/026-chest-loot-redesign/
├── spec.md
├── plan.md              # this file
├── research.md          # R1–R12: odds, HP table, levels, chests, material fit, hard factor, draw order, SC-007
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── shared-rules.md       # rule signatures and draw orders
│   └── claims-and-bridge.md  # server claim grants, bridge payload, UI
├── checklists/requirements.md
└── tasks.md             # /speckit-tasks
```

### Source Code (repository root)

```text
src/data/
├── gearRarity.config.ts      # new band, share, early, legendary, upgrade constants (013's removed)
├── gearRarity.rules.ts       # gearRarityOdds(kill|mini|boss), dropNewestTier, rollDropLevel
├── enemies.config.ts         # + BALANCE_TIER_ENTRY_STAGE, balanceTier (moved, FR-019)
├── combatBalance.rules.ts    # imports balanceTier
├── loot.config.ts            # + CHEST_DROP_COUNT_ODDS
├── loot.rules.ts             # ItemRoll.level, ChestDrop/ChestRoll, rollChestLoot, rollMiniChestLoot, gear amounts, hard factor
├── materialDrops.config.ts   # budget halved for stones, slot weights, archetype table regular-only
├── materialDrops.rules.ts    # kill scales, chestSlotMaterialChances
└── runLimits.ts              # call-site update (gearDropChance signature)
src/types/itemArt.ts          # GroundDropArt item variant + level
src/game/
├── systems/BossDirector.ts   # new chest rolls, factor, spills, no forceGear
├── systems/GearDropSystem.ts # kill gear with level; gearDropChance signature
├── entities/GearDrop.ts      # art.level
├── util/buildRunRandomWiring.ts / scenes/RunScene.ts  # pass materialFactor to BossDirector
src/components/game/GroundTooltip.tsx  # "+N" after the name
server/src/runs/claims.service.ts      # new rolls, ledger level, no forceGear
docs/vision.md
tests/unit/data/        # gearRarity, lootRules, materialDrops, stoneDrops, materialPacing, gearScarcity, runLimits, enemies, combatBalance, helpers/frontierModel
tests/unit/systems/     # BossDirector, GearDropSystem, GroundTooltipSystem
tests/unit/components/GroundTooltip.spec.ts
server/test/runClaims.spec.ts
```

**Structure Decision**: the existing layout; no new module.

## Phases (for /speckit-tasks)

1. **Shared rules: rarity and levels** — HP table move (FR-019), new odds (FR-001–FR-005), drop
   level roll (FR-009).
2. **Shared rules: materials and chests** — material refit (FR-010), chest roll (FR-006–FR-008,
   FR-013), gear amounts and hard factor (FR-011, FR-012), run limits (FR-014 part).
3. **Game client** — kill gear level, chest rolls and spills, factor wiring, `forceGear` removal
   (FR-015), ground tooltip `+N` (FR-016).
4. **Server** — claims and ledger (FR-014), parity tests (SC-006).
5. **Models, pacing and information** — frontier model rewire, pacing/scarcity tests (SC-004,
   SC-005), SC-007 print.
6. **Docs and polish** — `docs/vision.md` (FR-017), full gates, E2E.

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
|-----------|------------|--------------------------------------|
| Principle III "a task is done only when the gates pass": T007–T013 cannot pass the gates on their own; the gates run at the end of T014, and T007–T013 are marked `[X]` only after T014's gates pass | The chest roll, material scales and hard factor change shared signatures used by the game, the server and the test model at once (`ChestRoll` shape, `rollChestLoot` / `rollMiniChestLoot` parameters, removed chest chance helpers) | Keeping the old signatures alive beside the new ones for one task would add throw-away adapters (Principle VI) and an intermediate economy nobody plays |
