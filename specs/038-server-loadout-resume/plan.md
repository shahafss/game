# Implementation Plan: Server loadout and true resume

**Branch**: `038-server-loadout-resume` | **Date**: 2026-11-19 | **Status**: Approved by the user 2026-11-20 (all planner defaults; no third review round) | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/038-server-loadout-resume/spec.md`

## Summary

A run plays with the loadout of the server's start answer and keeps it, with the hero XP share, in the device's
active-run record; a resume plays with that saved loadout. The loadout rides `cmd:start-run` (R1), so `RunScene` never
reads the lobby's copy during a run, the gold bonus is the run's (R5) and the lobby's re-push stops (R4). The run save
gains the special skill's remaining cooldown (R6), the active skills' cooldown progress (R7) and each enemy's spawn
strength (R8); restored drops land exactly where they were saved (R9). No server change.

## Technical Context

**Language/Version**: TypeScript ~5.9 (strict)

**Primary Dependencies**: Vue 3 (TSX), Phaser 4.0.0; no new dependency

**Storage**: device active-run record (Capacitor Preferences / localStorage); no server storage change

**Testing**: Vitest + happy-dom (composables, systems, pure rules, persistence), Cypress (`special-cooldown.cy.ts`,
`run-loot.cy.ts`, `boss-resume.cy.ts`)

**Target Platform**: browser (desktop + mobile web)

**Project Type**: web game (client; server untouched)

**Performance Goals**: 60 fps unchanged; per-frame paths stay allocation-free (the new getters are read only by the 3 s
snapshot)

**Constraints**: no change to seeded draws (FR-012); records without the new fields resume as today; no server change

**Scale/Scope**: ~14 client source files, 1 new pure helper, ~12 spec files, 3 Cypress specs, docs

## Constitution Check

| Principle | Check | Status |
|---|---|---|
| I Bridge-only | The loadout reaches Phaser only through `cmd:start-run` (field declared in `BridgeEventMap`); Vue gates `cmd:sync-loadout` with `useRunSession`; no new cross-import | Pass |
| II Server-owned state | The run plays with the server's copy; the device record holds only resume data (loadout, xpFactor, save) — allowed "what is needed to resume a run" | Pass |
| III Test-first | Every task starts with failing tests; tests encoding old behaviour (R11) are updated in the task that changes it, with the reason | Pass |
| IV Style | No `any`; optional fields typed; house style | Pass |
| V Performance | `update()` paths untouched except reading existing fields; save-time iterators allocation-free; restore runs once | Pass |
| VI Simplicity | Removes the second loadout read and the `nextTick` ordering hack; one optional field per new saved value; no new layer; `xpFactor` stored unread (Complexity Tracking) | Pass (justified) |
| VII Security | No endpoint, log or credential change | Pass |
| VIII Fair economy | Gold amounts now equal the server's grant (closes the 037 gap); no new grant path | Pass |
| IX Portable logic | `restoredEnemyStats` is pure in `src/data/`; no randomness added or moved | Pass |

Post-design re-check: pass; one Complexity Tracking entry (Principle VI, `xpFactor`).

## Project Structure

### Documentation (this feature)

```text
specs/038-server-loadout-resume/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/run-loadout.md
└── tasks.md
```

### Source Code (repository root)

```text
src/types/events.ts                       # cmd:start-run.loadout
src/types/save.ts                         # record loadout/xpFactor; snapshot specialCooldownMs, activeCooldowns; EnemySnapshot strength
src/composables/usePersistence.ts         # isHeroLoadout, record + snapshot validation of the new fields
src/composables/useRunSync.ts             # startRun/resumeRun: record fields, start-run payload, equippedWeapon from the loadout
src/composables/useGameplaySync.ts        # no cmd:sync-loadout while inRun
src/game/PhaserBridge.ts                  # startRun passes loadout to the scene data
src/game/scenes/RunScene.ts               # currentLoadout; listener idle-only; one applyRunEffects; restores (HP, enemies, cooldowns)
src/game/systems/SkillCooldown.ts, SpecialSkillSystem.ts      # restore / savedCooldownMs
src/game/systems/actives/activeHelpers.ts + 5 actives, ActiveSkillSystem.ts   # cooldown progress save/restore
src/data/enemies.config.ts                # restoredEnemyStats (pure)
src/game/util/buildHeartbeatSnapshot.ts   # new snapshot fields
src/game/systems/GearDropSystem.ts        # *FromSave: no scatter
docs/unity-rewrite/inventory/*.md         # 038 entry final + inline notes
```

**Structure Decision**: existing single client tree; `server/` untouched.

## Implementation notes

- Restore order in `beginRun` (contracts/run-loadout.md): HP → enemies → loot → victory resume → basic attack →
  heartbeat; active cooldowns and the special cooldown are restored before the first `emitCooldownNow()` and before the
  first heartbeat, so the first save after a resume already carries them.
- The HP clamp `min(saved, maxHp)` stays as a guard; with the saved loadout the max is the saved max, so the saved HP
  comes back unchanged (FR-006).
- `cmd:sync-loadout` is still needed for the idle scene (the cold boot reads `getLoadout()`), so the event and the
  bridge cache stay.

## Planner defaults (reported at the gate)

1. Golden Ward has no cast cooldown; nothing is saved for it (its spin is an effect in progress). Toxic Pool's minimum
   gap between blooms is not saved either.
2. Bosses save nothing new: their strength depends only on which boss they are, so it already comes back exact.
3. A restored drop is placed exactly at its saved point (no new scatter); the push out of rocks stays, and it does not
   move a point that was already pushed out.
4. A start answer without a usable loadout shows the normal start failure (cannot happen with today's server).

## Complexity Tracking

| Deviation | Why needed | Simpler alternative rejected because |
|---|---|---|
| `ActiveRunRecordV1.xpFactor` is stored but not read (Principle VI: unused fields are removed) | FR-002 requires it, matching the Unity run record (architecture 4.8) | Leaving it out breaks FR-002 and the Unity alignment this feature exists for |
