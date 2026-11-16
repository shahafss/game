# Implementation Plan: Combat rules

**Branch**: `036-combat-rules` | **Date**: 2026-11-16 | **Spec**: [spec.md](spec.md)

**Input**: Feature specification from `specs/036-combat-rules/spec.md`

**Status**: Approved by the user 2026-11-16 (revised scope: crit cap without compensation, one crit roll per enemy hit)

## Summary

Four combat rules from Unity decisions #1 and #12, each as a pure rule in `src/data/` with Phaser only feeding it.
(1) Defense: `RunScene.hurtHero`, the one funnel for every hit on the hero, applies
`damageTaken = max(1, round(raw × 100 / (100 + DEF)))`; blocked hits never reach it. (2) XP carry-over:
`LevelUpDirector` keeps XP above the need (and XP collected while an offer or the chest screen is open) and chains
offers one at a time; the snapshot already stores the XP. (3) Crit cap: `Player` gains `critRollChance` (≤ 50%), which
the eight crit sites compare against with the same random draws; crit damage is untouched, so the Mage hits less hard
(user decision 2026-11-16, no compensation); the lobby stats, run stats event and server loadout stay uncapped; the
balance model uses the cap (time-to-kill targets still hold); the stats panel shows the capped chance marked `max` and
"−X% damage taken". Every enemy or boss a hit lands on gets its own crit roll: the sword and staff roll inside their
target loops, and the bow and Arrow Storm arrows roll when they hit (the projectile's `crit` flag is removed; user
request 2026-11-16). (4) Bow and staff: strategies report whether
they attacked, and a ready attack with no target stays ready (at most one held).

## Technical Context

**Language/Version**: TypeScript (strict); Vue 3 TSX lobby; Phaser 4.0.0 run

**Primary Dependencies**: none new

**Storage**: none changed (snapshot `currentXp` already holds the XP; no server column)

**Testing**: Vitest (rules, systems, scene, panel); existing Cypress `gear-slots`, `happy-path`, `special-cooldown`, `levelup-cards`

**Target Platform**: browser (desktop and phones)

**Project Type**: web game client (+ NestJS server that receives `src/data` through `sync-shared`, unchanged)

**Performance Goals**: 60 fps unchanged; no allocation in hot paths (crit values computed when stats change, attack
context built once)

**Constraints**: crit rolls on the seeded combat stream, one per target hit (FR-022, FR-025); uncapped stats at the lobby/run/server seams
(FR-015, D12); TTK tests pass with no other value changed (FR-016; measured, research R3)

**Scale/Scope**: 3 new pure modules + 1 extended; ~14 game/UI files; ~25 test files; 8 docs files

## Constitution Check

| Principle | Check |
|---|---|
| I Bridge-only boundary | No bridge change. New `src/data/` modules are pure; the panel imports them from `@/data` (allowed); Phaser imports them from `@/data`. Pass. |
| II Server-owned state | No player state changes; XP is ephemeral run state saved only in the resume snapshot, as today. The server's level-up limit already covers carried XP. Pass. |
| III Test-first | Every task starts with failing tests (rule values, site thresholds, director flow, strategy return values, panel text). Tests encoding old behaviour (`xp = required − 1`, `xp = 0` after a pick, cooldown spent with no target, mocks with `critChance` forcing crits) are updated in the task that changes the behaviour, reason stated. Final gate runs `verify:server` because `src/data` reaches the server build. Pass. |
| IV Strict TS & style | No `any`; new constants and functions typed; house style; emotion object styles for the new panel spans. Pass. |
| V Mobile performance | Crit values computed in `applyLiveStats` (on stat change), not per hit; `AttackContext` hoisted to a field, so a ready bow trying every frame allocates nothing; the extra `nearestTarget` pass while waiting is accepted (research R7). Panel values in a `computed`. Pass. |
| VI Simplicity | Small functions in existing layers; one new config file for two constants; no new abstraction. The stale "skips the defense" comment is updated. Pass. |
| VII Security | No server, auth or endpoint change. Pass. |
| VIII Fair economy | No currency or item change. Pass. |
| IX Portable logic | Damage taken, crit cap, XP carry-over and the basic-attack readiness rule are pure in `src/data/`; Phaser feeds them. Draws stay on the seeded combat stream. Pass. |

Re-check after design: pass, no Complexity Tracking entries.

## Project Structure

### Documentation (this feature)

```text
specs/036-combat-rules/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/combat-rules.md
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
src/data/heroCombat.config.ts          # NEW: DEFENSE_K, CRIT_CHANCE_CAP
src/data/heroCombat.rules.ts           # NEW: damageTaken, damageTakenReduction, critRollChance
src/data/runLevel.rules.ts             # + carriedXp, isLevelUpDue
src/data/basicAttack.rules.ts          # NEW: cooldownAfterAttempt
src/data/combatBalance.rules.ts        # heroCombatStats, expectedSkillHit use the crit cap
src/game/scenes/RunScene.ts            # hurtHero applies damageTaken; arrow hits roll crit
src/game/entities/Player.ts            # critRollChance
src/game/systems/attacks/AttackStrategy.ts, ProjectileAttack.ts, HitscanLightning.ts, MeleeCleave.ts  # per-target roll
src/game/entities/Projectile.ts        # crit field/option removed; damage = base before the roll
src/game/systems/actives/Fireball.ts, Shuriken.ts, TwinFang.ts, WindBoomerang.ts  # `crit: false` fire option removed
src/game/systems/SpecialSkillSystem.ts # ArrowStorm built without `random`
src/game/systems/BasicAttackSystem.ts  # cooldownAfterAttempt, hoisted AttackContext
src/game/systems/actives/activeHelpers.ts, actives/GoldenWard.ts
src/game/systems/skills/skillHits.ts, skills/ArrowStorm.ts
src/game/systems/LevelUpDirector.ts    # carry-over, chained offers, chest close, resume
src/components/meta/CharacterStatsPanel.tsx  # reduction text, capped chance marked max
tests/unit/data/heroCombat.rules.spec.ts (new), runLevel.rules.spec.ts, basicAttack.rules.spec.ts (new),
  combatBalance.spec.ts
tests/unit/game/RunSceneEnemyContact.spec.ts (+ bolt/blast/boss cases), playerConstructor.spec.ts,
  playerRunPassives.spec.ts
tests/unit/systems/BasicAttackSystem.spec.ts, attacks/*.spec.ts, actives/*.spec.ts, skills/*.spec.ts,
  LevelUpDirector.spec.ts
tests/unit/components/CharacterStatsPanel.spec.ts
docs/unity-rewrite/inventory/12-changes-since-inventory.md, 02-hero-combat.md, 03-enemies.md, 07-meta-ui.md,
  00-index.md
docs/vision.md                         # section 11 decision-log row
docs/unity-rewrite/architecture.md
```

**Structure Decision**: existing client layout; rules in `src/data/`, wiring in the Phaser systems, display in the
lobby panel. No server code change (the server receives `src/data` through `sync-shared` and must still build).

## Order of work

1. Pure rules and constants with tests (all four rules): foundational, shared by every story.
2. US1 Defense: `hurtHero` + scene tests for all five hit types and the blocked cases; panel reduction text.
3. US2 XP carry-over: `LevelUpDirector` + its tests (carry, same-frame XP, chained offers, chest close, resume).
4. US3 Crit: `Player` field, eight sites, one roll per target (sword, staff, arrows at the hit), balance model (three
   tests updated), panel crit row.
5. US4 Bow/staff: strategy return value, `BasicAttackSystem`, tests.
6. Docs (FR-024) and the full gate (`lint && build && test`, `verify:server`, `typecheck:tests`, Cypress specs).

US1–US4 touch different files except the panel (US1 and US3 both edit `CharacterStatsPanel.tsx` and its spec), so
those two panel tasks run in order.

## Planner defaults (reported at the Phase B gate)

- **Crit cap without compensation** (user decision 2026-11-16, replacing the conversion): the Mage's mean hit drops
  about 14% on stage 10 and 37% on stage 50; the three-hero time-to-kill targets still hold (research R3).
- **Critical Eye** stays in the card pool; for a hero already at 50% it adds nothing (spec US3 AS5).
- **Defense 0** shows no "damage taken" text (research R5).
- **Crit Chance parts** stay the raw sources under a capped total marked `max` (research R5).
- **Chest then level-up**: when a boss chest closes with a level-up due, the scene does not resume in between; the
  level-up cards cover most of a Mega flash that starts at that moment (rare; accepted as in feature 032; spec edge case).
- **Arrow Storm arrows** roll their crit on the combat stream at the hit (they used the skills stream at fire).

## Complexity Tracking

None.
