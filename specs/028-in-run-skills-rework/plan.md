# Implementation Plan: In-Run Skills Rework

**Branch**: `028-in-run-skills-rework` (from `dev`, confirmed by the user) | **Date**: 2026-11-06 | **Status**: approved by the user 2026-11-06 (Phase B gate, no third review round) | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/028-in-run-skills-rework/spec.md` (approved 2026-11-05)

## Summary

The in-run skill set is replaced: 6 actives and 7 passives, 5 levels each, 6 + 6 slots, and a
Mega (level 5) offered only once the active's paired passive is owned. All offer, chest, passive,
XP-curve and gold-limit rules are pure in `src/data/` (research R2, R3, R8, R10), so the game,
the balance model and the server share them.

- **Passives** apply once to the permanent stat: `final = permanent × (1 + Σ%)`, crit cards add
  (R3). `Player.addRunBonus/addRunMultiplier` go; `Player.setRunPassives(levels)` recomputes.
- **Actives**: `CombatSystem` becomes `ActiveSkillSystem` with one class per skill under
  `src/game/systems/actives/` (R4, R5). Cooldowns ignore attack speed; only Focus shortens them.
  Damage = `skillHitDamage(atk, mult, crit, critDmg)` with one crit roll per enemy hit. Moving
  actives (daggers, shuriken, fireball, wind crescent) reuse `ProjectilePool` with new looks and
  hit modes (`ricochet`, `explode`, `boomerang`); area actives (explosions, meteors, toxic pools,
  the ward ring) reuse 027's `SkillHits.hitArea`.
- **Pace**: XP per level = `round((30 + 15 × (level − 1)) × stageXpScale)`, the scale being the
  stage's expected XP over stage 1's (R8). A pace model test pins first pick 25–35 s and 17–20
  picks per 15 minutes on stages 1, 10, 30 and 50.
- **Boss skill chests** after the 05:00 and 10:00 bosses: walking over one applies 3 upgrades of
  owned skills at once (seeded), shown on one screen (`LevelUpModal` chest mode) (R9).
- **Fallbacks**: heal 30% max HP or gold `40 × goldTimeScale`; the shared `maxKillGold` makes room
  for it, so the server needs no source change (R10).
- **Art**: a second atlas `skills-atlas` (65 frames, own 512 KB budget) built by the effect-art
  script with `--atlas skills` (R11). The effects atlas is not rebuilt.
- **Balance model**: cards through `applyRunPassives`, new reference builds, 5% tolerance (R15).

Details: [research.md](./research.md), [data-model.md](./data-model.md),
[contracts/](./contracts/), [quickstart.md](./quickstart.md).

## Technical Context

**Language/Version**: TypeScript ~6.0 (strict), Node 22 (type stripping for the build scripts)

**Primary Dependencies**: Phaser 4.0.0 (WebGL, Arcade), Vue 3 (TSX), Vite 8; `sharp` (dev
dependency, builds only). No new dependency.

**Storage**: generated art committed under `src/assets/skills/`; `MidRunSnapshot` keeps its
shape (`activeUpgrades` with new keys) plus one `LootSnapshot` member (`skillChest`). No player
state or server schema change.

**Testing**: Vitest + happy-dom (`tests/helpers/phaserStub`), server Vitest via
`npm run verify:server`; Cypress suite kept green (card keys change only in fixtures).

**Target Platform**: mobile web and Capacitor (iPhone 11 floor), desktop web

**Project Type**: web game client (Vue + Phaser) with the NestJS server sharing `src/data`
through `sync-shared.mjs`. Tasks touching `src/data` run `npm run verify:server` too.

**Performance Goals**: all six Megas on a late stage hold today's frame rate (SC-007); zero game
objects, tweens or textures created after a skill's first cast (allocation test per active, as
027's SC-007 test).

**Constraints**: skills atlas ≤ 512 KB, one page ≤ 2048 px; effects atlas bytes unchanged;
fixed pools; no per-frame allocation; enemy HP/damage and basic attacks untouched; level-up card
look unchanged except pips, titles and subtitle.

**Scale/Scope**: 6 actives, 7 passives, 2 fallbacks; about 20 new and 25 changed source/test
files.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| Principle | Check | Status |
|-----------|-------|--------|
| I. Bridge-Only Boundary | Two new events (`run:skill-chest-opened`, `cmd:close-skill-chest`) declared in `BridgeEventMap`; `LevelUpModal`/`HudLayer`/`PauseOverlay` read only `src/data/skills.catalog.ts` and bridge payloads. New `src/data` files are pure (no Phaser/Vue/DOM). | PASS |
| II. Server-Owned Player State | Run level and skills stay ephemeral run state (Phaser). Gold cards only add to `killGold`, which the server still caps by the shared `maxKillGold`, now with room for them (FR-005a). No client-sent player state. | PASS |
| III. Test-First | Every task starts with a failing Vitest spec. Specs that encode old behaviour (`CombatSystem.spec.ts`, `skillsCatalog.spec.ts`, `LevelUpDirector.spec.ts` XP curve and 4-level weapons, `combatBalance.spec.ts` builds and the strict FR-025 check, `LevelUpModal.spec.ts` subtitle and weapon-only pips, run-bonus cases in `BasicAttackSystem`/`ProjectileAttack`/`strategyContract`/`RunScenePauseReasons` specs) are rewritten in the task that changes the behaviour, with the reason stated. | PASS |
| IV. Strict TS & Style | No `any`; discriminated unions for card kinds and projectile modes; `import type`; TSX without directives; Emotion object styles. | PASS |
| V. Mobile-First Performance | Projectile reuse (Arcade broad phase), fixed sprite pools per active built on first add, scratch typed arrays for the meteor grid, member `AreaHit`s, allocation-free `nearestUnhitTarget`; `Enemy.poisonedUntilMs` instead of a map. Listener cleanups for both new events. | PASS |
| VI. Simplicity & Small Systems | `ActiveSkillSystem` + six focused classes (R4) instead of a growing table; `SkillChestSystem` apart from `BossDirector`'s server-claimed chests; one build script with a target flag, not a second script. Removed: `CombatSystem`, `WEAPON_LEVELS`, `WeaponLevelConfig`, old card kinds, run-bonus methods, inline XP constants. | PASS |
| VII. Security | No secrets; packs stay outside the repo. | PASS |
| VIII. Fair Economy | Gold cards are earned in play, capped by the server's limit and recorded like kill gold; no purchase path. | PASS |
| IX. Portable Run Logic | Offers, chest picks, passive maths, XP curve and scale, fan angles, the boomerang step, the pool tick schedule, meteor fall and targeting, and gold limits are pure in `src/data/` (the bounce target search is an allocation-free helper in `src/game/util/math.ts`); random choices come from the seeded `levelup` and `combat` streams. | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/028-in-run-skills-rework/
├── plan.md
├── research.md                 # R1–R17
├── data-model.md               # catalog, tuning tables, pools, entity changes
├── quickstart.md               # automated checks, art build, play test, device check
├── contracts/
│   ├── active-skills.md        # ActiveSkillSystem, ActiveSkill classes, projectile seam, wiring, events
│   ├── skill-progression.md    # pure rules, LevelUpDirector, SkillChestSystem, gold limit
│   └── skills-atlas.md         # build target, shipped files, tests
├── checklists/requirements.md
└── tasks.md                    # /speckit-tasks
```

### Source Code (repository root)

```text
scripts/effect-art/
├── config.ts                               # CHANGED: SKILL_EFFECTS, SKILLS_OUTPUT_DIR, SKILLS_BUDGET_BYTES, checkEffectInputs(list)
└── build.ts                                # CHANGED: --atlas effects|skills
package.json                                # CHANGED: skill-art:build

src/
├── assets/skills/                          # NEW: skills-atlas.webp|json (by hand), SOURCES.md
├── types/skills.ts                         # CHANGED: card effect union, SkillCard.skillKind; WeaponLevelConfig removed
├── types/save.ts                           # CHANGED: SkillChestLootSnapshot in LootSnapshot
├── types/events.ts                         # CHANGED: run:skill-chest-opened, cmd:close-skill-chest
├── data/
│   ├── skills.catalog.ts                   # REWRITTEN: 6 actives, 7 passives, 2 fallbacks, constants
│   ├── skillOffers.rules.ts                # NEW
│   ├── runStats.rules.ts                   # NEW
│   ├── runLevel.rules.ts                   # NEW
│   ├── activeSkills.config.ts              # NEW: per-level tuning
│   ├── activeSkills.rules.ts               # NEW: fan, bounce order, boomerang, meteor fall, densest cells
│   ├── skillArt.config.ts                  # NEW: frame counts, sizes, fps, depths, body radii
│   ├── skillChest.config.ts                # NEW
│   ├── fallbackCards.config.ts             # NEW
│   ├── runLimits.ts                        # CHANGED: maxRunLevelUpsBy, maxFallbackGold, maxKillGold
│   ├── heroes.config.ts                    # CHANGED: unread startingWeaponId removed
│   └── combatBalance.rules.ts              # CHANGED: builds, tolerance, applyRunPassives
├── game/
│   ├── effects/skillAssets.ts              # NEW
│   ├── entities/Player.ts                  # CHANGED: permanentStats, setRunPassives; run-bonus methods removed
│   ├── entities/Projectile.ts              # CHANGED: skill looks, modes, spin, frames, return path
│   ├── entities/Enemy.ts                   # CHANGED: poisonedUntilMs
│   ├── pools/ProjectilePool.ts             # CHANGED: expired listener
│   ├── util/math.ts                        # CHANGED: nearestUnhitTarget; Targetable moved here
│   ├── systems/BasicAttackSystem.ts, systems/attacks/{AttackStrategy,HitscanLightning,ProjectileAttack}.ts  # CHANGED: Targetable import
│   ├── systems/PauseReasons.ts             # CHANGED: skillChest reason
│   ├── systems/ActiveSkillSystem.ts        # NEW (replaces CombatSystem.ts, deleted)
│   ├── systems/actives/                    # NEW: TwinFang, Fireball, Shuriken, ToxicPool, WindBoomerang, GoldenWard
│   ├── systems/SkillChestSystem.ts         # NEW
│   ├── util/buildHeartbeatSnapshot.ts      # CHANGED: skill chests in the loot list
│   ├── util/hydrateRunLoot.ts              # CHANGED: skillChest restore target
│   ├── systems/LevelUpDirector.ts          # CHANGED: rules, scale, chest, fallbacks, passives
│   └── scenes/RunScene.ts                  # CHANGED: preload, wiring, hit seam, chest drop, snapshot, clear
└── components/game/
    ├── LevelUpModal.tsx                    # CHANGED: pips for all, subtitle, chest mode
    ├── HudLayer.tsx                        # CHANGED: active titles from the new catalog
    ├── GroundTooltip.tsx                   # CHANGED: hide on run:skill-chest-opened
    └── PauseOverlay.tsx                    # CHANGED: getSkillDefinitionByKey, description
src/components/meta/ResumeRunModal.tsx      # CHANGED: getSkillDefinitionByKey, description
docs/vision.md                              # CHANGED: skill set, chests, curve, 5% tolerance (R17)

tests/
├── unit/data/skillOffers.rules.spec.ts, runStats.rules.spec.ts, runLevel.rules.spec.ts,
│   activeSkills.rules.spec.ts                                   # NEW
├── unit/data/skillsCatalog.spec.ts, combatBalance.spec.ts, runLimits*.spec.ts  # REWRITTEN / EXTENDED
├── unit/systems/ActiveSkillSystem.spec.ts, actives/*.spec.ts, SkillChestSystem.spec.ts  # NEW
├── unit/systems/CombatSystem.spec.ts                            # DELETED (replaced)
├── unit/systems/LevelUpDirector.spec.ts                         # REWRITTEN in parts
├── unit/game/ (Player, Projectile, RunScene probes)             # EXTENDED
├── unit/components/LevelUpModal.spec.ts, HudLayer.spec.ts, PauseOverlay.spec.ts, ResumeRunModal.spec.ts, GroundTooltip.spec.ts  # UPDATED
├── unit/effectArt/buildConfig.spec.ts                           # EXTENDED
└── unit/effectArt/skillAssetsBudget.spec.ts                     # NEW
cypress/support/storage.ts                                       # CHANGED: activeUpgrades fixture key
server/test/ (end-cap gold case)                                 # EXTENDED
```

The implementer extends the existing spec for a file where there is one and creates a new one
where there is none; spec names follow the files that exist.

**Structure Decision**: the existing single client layout plus the shared-rules server. The
actives follow 027's `skills/` folder pattern with a sibling `actives/` folder.

## Phases

- **Phase 0 (research.md)**: R1–R17, no open unknowns. One open non-blocking item: Lior's pack
  licence (R11).
- **Phase 1 (design)**: [data-model.md](./data-model.md), [contracts/](./contracts/),
  [quickstart.md](./quickstart.md).
- **Implementation order** (for tasks):
  1. Pure rules and data: catalog, `skillOffers`, `runStats`, `runLevel`, fallback and chest
     config, `runLimits` gold, balance model (FR-025 5%). Server verification.
  2. Skills atlas: build target, config, budget test; the user runs the build once (packs by
     hand). Asset module and preload. Done early so the actives have their frames.
  3. Player passives (`setRunPassives`), the `ActiveSkillSystem` skeleton (registry, per-skill
     cooldown loop, no skill classes yet), `LevelUpDirector` on the new rules (curve, scale,
     offers, pairing, fallbacks, resume), RunScene wiring; delete `CombatSystem`. This is the MVP
     of US1, US3 and US4 (actives can be picked; they attack from step 5).
  4. Projectile seam (looks, modes, expired listener), `nearestUnhitTarget`, the RunScene hit
     hand-over.
  5. The six actives, one task each (US2): Twin Fang, Fireball + Meteor Strike, Shuriken + Storm
     Star, Toxic Pool + Venom Bloom, Wind Boomerang, Golden Ward. Independent after step 4.
  6. Skill chests (US5): `SkillChestSystem`, director `openSkillChest`, snapshot, modal chest
     mode, events.
  7. Vue (US6): modal pips/titles/subtitle, HUD, pause screen, tooltip; Cypress fixture.
  8. Allocation test across all actives, teardown at run end, full verification.
  9. Play test with the user (tuning by eye, pace) and the device check (SC-007).

## Decisions the plan states (within the agreed design)

| Topic | Decision | Where |
|-------|----------|-------|
| "Spawn density" for the XP scale | The stage's expected XP (regular + event enemies, normal or hard) over stage 1 normal; covers the richer mix of later stages and hard's 2.5× density | R8 |
| Moving actives | Reuse `ProjectilePool` and its Arcade overlap; active projectiles resolve hits in their skill class | R4 |
| Skill chest timing | Upgrades apply when the chest opens and are saved at once; the screen is display-only and not re-shown after a resume | R9 |
| Gold card and the server | No server code change: the shared `maxKillGold` grows by the most gold cards a run could get; over-limit gold is capped as today | R10 |
| Shields vs actives | Active projectiles are blocked like basic ones; a fireball explodes on the shield | contracts/active-skills.md |

## Complexity Tracking

No constitution violations. The added structure (`actives/` with six classes, `SkillChestSystem`)
is justified in R4 and R9 and listed under Principle VI.

## Revision 1 (play test 2026-11-07)

The user's play test changed the art and Golden Ward (spec Clarifications "Session 2026-11-07"; data-model §5 "Revision 1"; tasks T031–T036). Constitution Check for the additions:

- **Build options (Principle VI, stated need)**: `cutoutCheckerboard` is needed because the user's two Gemini images are JPEGs with a painted checkerboard instead of transparency; the gold recolour is needed because the user asked for a gold Divine Halo and no gold orb exists in the packs (a runtime multiply tint turns the cyan orb green). Both run only in the hand-run atlas build.
- **Performance (Principle V)**: Golden Ward does one pass over the enemies and bosses per frame with a cheap band test first; per-target re-hit times live in a fixed array on the pooled `Enemy` / `Boss`; orb and halo sprites are fixed pools (5 + `HALO_ORB_COUNT`), replacing the single ring sprite of the fixed-pools table.
- **Shared code**: `SkillHits.hitArea` gains an optional `yScale` (default 1) for the flat Toxic Pool ellipse; 027's Titan's Cleave and the Fireball explosion keep circles.
- Budget and SC-006 unchanged.

## Revision 2 (play test 2026-11-07, the Megas)

The user's second play test reworked the Megas' art and Wind Boomerang's Mega (spec Clarifications "Session 2026-11-07 (play test, revision 2)"; data-model §5 "Revision 2"; contracts/skills-atlas.md "Revision 2"; tasks T037–T043). Constitution Check for the additions:

- **Behaviour change through the spec (Development Workflow: spec first)**: Cyclone becomes Typhoon (an area skill with random directions); FR-008, FR-011 and US2 AC10 are amended, and its single-target check uses a target at the enemies' stop distance (38 px), averaged over the random direction (data-model §5 Revision 2), as Golden Ward's does.
- **Build options (Principle VI, stated need)**: `radialMask` (the user asked for the Divine Halo orbs without their bright outline), `outerGlow` and `hueRotate.lightnessScale` (the user chose a black-purple Venom Bloom with a green glow; no such puddle exists). All run only in the hand-run atlas build; no runtime filters or shaders.
- **Performance (Principle V)**: Typhoon uses a fixed pool of 5 sprites built on the first `setLevel(5)`, one reused `hitArea` options object, no per-tick allocation; Divine Halo's pool grows from 12 to 24 sprites (built once); the hero's drawn-centre offset is computed once per hero.
- **Portable run logic (Principle IX)**: Typhoon's path and tick schedule are pure rules in `src/data/activeSkills.rules.ts` (`typhoonPointAt`, `typhoonTicksDue`); the Phaser class only applies them.
- **Test first (Principle III)**: every task in Phase 10 starts with its tests; the single-target checks cover the new Megas.
- **Tuning in data (Principle VI)**: every new number lives in `src/data/activeSkills.config.ts` or `src/data/skillArt.config.ts`.
- Budget (524,288 B, `--dry-run` first) and SC-006 unchanged.

## Revision 3 (play test 2026-11-07, round 3)

The user's third play test (spec Clarifications "Session 2026-11-07 (play test, revision 3)"; data-model §5 "Revision 3"; contracts/skills-atlas.md "Revision 3"; tasks T044–T048). The Divine Halo look was designed with the user from animated previews; the user chose to go straight on (no plan gate). Constitution Check for the additions:

- **Performance (Principle V)**: the shade band and the spark dot are textures generated once per scene (as the meteor shadow); the sparks are a fixed pool of 42 sprites moved each frame with no allocation; additive blend only on the sparks (no filters, no shaders). 36 halo orbs instead of 24.
- **Tuning in data (Principle VI)**: every new number lives in `src/data/activeSkills.config.ts` or `src/data/skillArt.config.ts`; the spark geometry is a pure function in `src/data/activeSkills.rules.ts`.
- **Test first (Principle III)**: each task starts with its tests.
- Budget (`--dry-run` first) and SC-006 unchanged.

## Revision 4 (play test 2026-11-08, Golden Ward sparks)

The user's fourth round (spec Clarifications "Session 2026-11-08 (play test, revision 4)"; data-model §5 "Revision 4"; contracts/skills-atlas.md "Revision 4"; tasks T049–T052). Golden Ward levels 1–4 become the halo's magenta running sparks (2–5, faster each level, hit radius 7.2), and the Divine Halo's 3 sparks turn faster and hit on top of the band. Designed with the user from animated previews; knockback was proposed and dropped by the user (it would make the hero untouchable); the user chose to go straight on (no plan gate).

- **Structure**: one spark pool (5 × 14 sprites) serves every level, so the Water Ball orb pool and its atlas frames go; the halo shows the pool's first 3 sparks. Spark positions come from the same pure angle rule as the old orbs (`wardSparkAngle`), and the spark hit test is the old orb test with a smaller reach, so the halo's sparks reuse it unchanged. Names that said "orb" for levels 1–4 say "spark" (config, rules, the entity hit memory, the look constants).
- **Performance (Principle V)**: 70 spark sprites instead of 5 orbs + 42 halo sparks, all built once and moved each frame with no allocation; additive blend only on the sparks; one pass over enemies and bosses per frame as today.
- **Tuning in data (Principle VI)**: speeds, multipliers, hit radius and the band multiplier live in `src/data/activeSkills.config.ts`; the look in `src/data/skillArt.config.ts`.
- **Test first (Principle III)**: each task starts with its tests; the single-target helper proves FR-011 (rates rise every level; level 5 = 4.23 ≥ 1.3 × 1.55).
- Budget (`--dry-run` first) and SC-006 unchanged; the atlas only loses frames.

