# Implementation Plan: Loot

**Branch**: `037-loot` | **Date**: 2026-11-17 | **Status**: Approved by the user 2026-11-17 (chest pieces keep today's auto-pull after the 1 s rest). Revision 2 (2026-11-17, user play test): kill coins + DEV "Spawn chest" button, see "Revision 2" below | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/037-loot/spec.md`

## Summary

Chest loot becomes owned only when picked up, piece by piece, and chest gold and diamonds spill as ground pickups; a
drop with no room on a full ground is credited at once with a pickup line. Technical approach: one shared pure rule
lists a chest's pieces in a fixed order (R1, R2); the server grants one piece per claim, keyed by a new `piece` field
(R3); the game's chest spill becomes a claimable `chestPiece` ground drop holding an item, a material or a currency
(R4); the drop pool reports refused drops directly with a `direct` flag (R5) that a new Vue `PickupLines` component
shows (R6); saves keep chest pieces by identity (R7); two new icons join the loot atlas (R8).

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict), Node 22

**Primary Dependencies**: Vue 3 (TSX), Phaser 4.0.0, NestJS 11, Drizzle ORM; no new dependency

**Storage**: Postgres (`run_claims` gets a `piece` column, migration 0012); device run-resume snapshot

**Testing**: Vitest (client and server, PGlite), Cypress (`run-loot.cy.ts`)

**Target Platform**: browser (desktop + mobile web), Railway server

**Project Type**: web game (client + server)

**Performance Goals**: 60 fps unchanged; per-frame drop update stays allocation-free

**Constraints**: draw order and chest contents bit-for-bit unchanged (SC-005); claims idempotent

**Scale/Scope**: ~15 source files client, ~4 server files, 1 migration, 2 art keys, 1 new component

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I Bridge-only | Phaser reports through `run:loot-collected` (one optional field added, declared in `BridgeEventMap`); `PickupLines` lives in Vue and reads only the bridge | Pass |
| II Server-owned state | Chest pieces granted by the server from the seed per claim; the client never sends content; a chest's pieces are pinned to one stage time (R9) | Pass |
| III Test-first | Every task starts with failing tests (rule, system, server service, composable, component, e2e) | Pass |
| IV Style | TSX, emotion objects, no `any` | Pass |
| V Performance | `update()` unchanged and allocation-free; direct credit allocates only when the pool is full (rare) | Pass |
| VI Simplicity | Reuses the claim path, ledger and event; removes `chestSpill`/visual-only spill code; no new layer | Pass |
| VII Security | Claim stays atomic and retry-safe (key includes piece); refusals flagged; rate limits unchanged | Pass |
| VIII Fair economy | Every grant writes a ledger row (with `piece` in details) | Pass |
| IX Portable logic | `chestPieces` and `rollChestByIdentity` are pure in `src/data/`, shared with the server | Pass |

Post-design re-check: pass; no Complexity Tracking entries.

## Project Structure

### Documentation (this feature)

```text
specs/037-loot/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/loot-claims.md
└── tasks.md
```

### Source Code (repository root)

```text
src/data/loot.rules.ts                 # chestPieces, rollChestByIdentity (new, shared with server)
src/types/api.ts, save.ts, events.ts   # RunClaim.piece, chestPiece kind/identity, snapshot, direct flag
src/game/entities/GearDrop.ts          # currency content (gold/diamonds + amount)
src/game/systems/GearDropSystem.ts     # chestPiece drops, direct credit on a full pool, display kind
src/game/systems/BossDirector.ts       # open = spill pieces only, no report
src/game/util/buildHeartbeatSnapshot.ts, hydrateRunLoot.ts   # chest piece save/restore
src/types/itemArt.ts, src/itemArt/art.ts, aura.ts, src/styles/tokens.ts   # gold_pile, diamond keys (lobby icon + atlas frame), colours
src/game/systems/GroundTooltipSystem.ts / src/components/game/GroundTooltip.tsx  # "Gold ×N" label
src/components/game/PickupLines.tsx (new), run HUD mount
src/composables/useRunSync.ts, usePersistence.ts   # claim key with piece, saved-claim check
scripts/item-art/config.ts, build.ts   # two new sources; icons + atlas rebuilt (src/assets/items/)
server/src/runs/claims.service.ts, dto/run.dto.ts, db/schema.ts, drizzle/0012_*.sql
docs/unity-rewrite/                    # 12 entry, 04/06/08/09/10 notes, architecture 4.6 + pool table
tests/unit/**, server/test/** (runClaims, runEnd, schema), cypress/e2e/run-loot|connection|multi-device.cy.ts, cypress/support/commands.ts
```

**Structure Decision**: existing client + `server/` layout; no new folders except the one component file.

## Complexity Tracking

None.

## Revision 2 (2026-11-17): kill coins and the DEV chest button

**Summary**: kill gold drops as coin piles (spec User Story 4, FR-021 to FR-028). A pure purse rule in `src/data/`
decides when a pile drops and how much it holds (R12); a new small `KillCoinSystem` with its own pool lands each pile,
rests it 1 s and homes it to the hero like an XP gem, crediting run gold on arrival (R13); saves, victory and run end
follow FR-024 to FR-026 (R14); the server is untouched (R15). The DEV controls get a "Spawn chest" button (R16).

**Constitution re-check (Revision 2)**

| Principle | Check | Status |
|---|---|---|
| I Bridge-only | Coins live in Phaser; the HUD keeps reading `run:run-counters`; the dev button emits the existing `cmd:debug-spawn-loot` | Pass |
| II / VIII Server-owned state, economy | Kill gold is still reported once at the run end within today's caps; counted gold never exceeds earned gold | Pass |
| III Test-first | Rule, system, scene wiring (snapshot, victory, run end), DEV button and e2e start with failing tests | Pass |
| V Performance | Own bounded, fully prewarmed pool of 48 plain sprites (no Glow filter; constants in `src/data/`), `update()` allocation-free, a full pool credits directly | Pass |
| VI Simplicity | One focused system modelled on `XpSystem`; DEV button gated by `import.meta.env.DEV` | Pass |
| IV Style / VII Security | Not affected beyond house style (TSX, no `any`); no server or auth change | Pass |
| IX Portable logic / seed | The pile rule is pure in `src/data/killCoins.rules.ts`; no random draw (every 10th gold-giving kill), so no stream changes | Pass |

**Source code (Revision 2)**

```text
src/data/killCoins.rules.ts (new)          # purse rule + constants (pile every 10 kills, 1,000 ms rest, pool cap, speed, scale)
src/game/entities/KillCoin.ts (new), src/game/pools/KillCoinPool.ts (new)
src/game/systems/KillCoinSystem.ts (new)   # spawn, rest, home, collect, full pool, victory, snapshot total
src/game/scenes/RunScene.ts                # kills -> purse -> coins; runGold on arrival; snapshot; resume; end
src/game/systems/VictoryCollector.ts       # coins skip the rest; early finish waits for coins; finish() credits coins + purse
src/game/util/buildHeartbeatSnapshot.ts    # collectedGold = runGold + coinGold + purseGold
src/components/game/DevControls.tsx        # "Spawn chest" button (DEV)
tests/unit/data/killCoins.rules.spec.ts, tests/unit/systems/KillCoinSystem.spec.ts, tests/unit/game/RunSceneCapture.spec.ts,
  VictoryCollector/heartbeat specs, DevControls.spec.ts
cypress/e2e/run-loot.cy.ts (kill coins), run-end-flow.cy.ts if it asserts kill gold at the kill
docs/unity-rewrite/ (12 entry, 04/10/01 notes, architecture 4.6 + pool table)
```
