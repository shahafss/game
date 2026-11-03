---

description: "Task list for feature 023: Fire Slash art for the sword's basic attack"
---

# Tasks: Fire Slash Art for the Sword's Basic Attack

**Input**: Design documents from `specs/023-warrior-sword-art/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R12), data-model.md, contracts/effects-build.md, contracts/sword-slash.md, quickstart.md

**Tests**: required by the constitution (Principle III, test-first).
- Each task first writes or updates its tests and sees them fail for the right reason.
- The one existing test that encodes the sword's drawn arc (`tests/unit/systems/attacks/MeleeCleave.spec.ts`, "MeleeCleave slash effect timing (T054)", case "shows the sword's arc when the slash starts and fades it until the sword is back") is replaced in T009, with the reason ("feature 023: the sword's drawn arc is replaced by the pooled fire slash"). The fist's T054 case and every other existing test keep passing unchanged.
- No test is weakened or skipped to make a change pass.

**Gates**:
- `npm run lint && npm run build && npm test` for every task.
- Tasks that change `src/data/` or `src/types/` also run `npm run verify:server` (the server receives them through `sync-shared.mjs`).
- Tasks that change a type or signature used by tests also run `npm run typecheck:tests`.
- Run the gates one after another, never in parallel, each with a timeout; never start watch-mode or dev-server commands that do not exit.

**Pack** (read only, from `EFFECT_PACKS_DIR`, default `~/Downloads`): `craftpix-net-837255-free-magic-slash-effects-asset-pack` (new), plus the three packs of 018/019 that the build already reads. Never copy a pack or any file from it into the repo; only the build output under `src/assets/effects/` is written.

**Allocation**: nothing in `SwordSlashSystem.play/update/clear`, `writeSlashPlacement`, `HeroRig.getFacing`, `Player.getFacing` or the new sword path in `MeleeCleave.execute` may create game objects, tweens or textures, or allocate (Principle V, spec FR-011). Scratch objects are members created once. MeleeCleave's existing per-attack values (`getWorldPosition()`, `getAimDirection()`, the kill lists) stay as they are (research R9).

**Unchanged rules** (spec FR-007, FR-010): targeting (reach, arc, aim), crit roll, damage, knockback, boss rules, cooldown, damage numbers, the sword swing (`WeaponSwing`, `SWORD_SLASH_TIMING` values), the fist's drawn arc, Titan's Cleave, `HitSparkSystem`.

**Shared file**: `tests/helpers/phaserStub.ts` is also changed by feature 022 on another branch. Change it only additively (one line in `PlayerStub` / `createPlayerStub`, T007).

**Style**: no semicolons, English comments, `import type` for types, descriptive names (CLAUDE.md).

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

- [X] T001 Run the baseline gates before any change (`npm run lint && npm run build && npm test`, then `npm run verify:server`, then `npm run typecheck:tests`) and record the test counts in the task report. Check that `~/Downloads/craftpix-net-837255-free-magic-slash-effects-asset-pack/Fire Slash/PNG/Fire Slash_Frame_01.png` … `_12.png` and the three packs of `scripts/effect-art/config.ts` exist. Nothing to edit.

## Phase 2: Foundational (blocking for all stories)

**Purpose**: the slash frames in the committed atlas, their frame names, the tuning values, the pure placement rule and the hero's facing.

- [X] T002 Effects build: the slash entry (contracts/effects-build.md "Inputs"; data-model.md "EffectDefinition entries"; research R7). Tests first in `tests/unit/effectArt/buildConfig.spec.ts`: the `EFFECTS` list has exactly four entries with unique keys — `lightning`, `arrow`, `blood` unchanged and `{ key: "slash", packFolder: "craftpix-net-837255-free-magic-slash-effects-asset-pack", frameDir: "Fire Slash/PNG", frames: ["Fire Slash_Frame_01.png", …, "Fire Slash_Frame_12.png"], scale: 0.5 }` (12 frames in order); `checkEffectInputs` reports a missing 837255 pack folder once and a missing `Fire Slash_Frame_07.png` by its full path (spaces kept); existing cases keep passing (update the "exactly three entries" assertion, reason "feature 023: slash effect"). Then add the entry to `scripts/effect-art/config.ts`. `scripts/effect-art/build.ts` is not changed.
- [X] T003 Rebuild the committed atlas and sources (contracts/effects-build.md "Outputs"; spec FR-014–FR-016, SC-007; depends on T002). Test first: update the frame-list assertion in `tests/unit/effectArt/effectAssetsBudget.spec.ts` to exactly `lightning/0` … `lightning/5`, `arrow/0`, `blood/0` … `blood/7`, `slash/0` … `slash/11` (reason "feature 023") and see it fail against the old atlas. Then run `npm run effect-art:build` with the packs in `~/Downloads`; record the report (page size, 27 frames, WebP bytes, gzipped JSON bytes, total vs 262,144) in the task report. Run it a second time and confirm `git status src/assets/effects` shows no further change (byte-identical). The JSON is expected to pass Vite's 4 KB inline limit (about 4.5 KB for 27 frames): after `npm run build`, check how `effects-atlas.json` is emitted (inlined or a hashed file; both load through `?url`) and update the header comment of `src/game/effects/effectAssets.ts` to match. Run `EFFECT_PACKS_DIR=/nonexistent npm run effect-art:build` and confirm the message, exit 1 and no change. If the total is over budget, lower the slash scale to 0.4 in `scripts/effect-art/config.ts` (and T002's test) and say so. Update `src/assets/effects/SOURCES.md` by hand: the intro names the four packs and the slash effect (feature 023); a row for `slash` (`craftpix-net-837255-free-magic-slash-effects-asset-pack`, CraftPix id 837255, `Fire Slash/PNG/Fire Slash_Frame_01.png` … `Fire Slash/PNG/Fire Slash_Frame_12.png`, 12 frames `slash/0` … `slash/11`, scale 0.5 or the scale used); "What is committed" says 27 frames resized per effect (0.7 / 0.3 / 0.35 / 0.5); the font note stays for 840730 and 538115 only (pack 837255 has no font credit); licence terms unchanged (pack 837255's `license.txt` links to https://craftpix.net/file-licenses/).
- [X] T004 [P] Slash tuning values (data-model.md "Tuning values"; research R1, R3, R4, R5): add to `src/data/effectArt.config.ts` under a "Fire slash (feature 023)" heading, each with a one-line comment (start values from research R1, tuned by eye): `SLASH_FPS = 40`, `SLASH_FRAME_COUNT = 12`, `SLASH_ORIGIN_X = 0.6625`, `SLASH_ORIGIN_Y = 0.558`, `SLASH_FORWARD_ANGLE_RAD = 3.37`, `SLASH_REACH_FRACTION = 0.4525`, `SLASH_ART_ARC_DEG = 90`, `SLASH_POOL_SIZE = 4`, `SLASH_DEPTH = 12`. Pure numbers only. Test in `tests/unit/data/effectArtConfig.spec.ts` (extend): `SLASH_FRAME_COUNT × 1000 / SLASH_FPS` is between 250 and 350 ms (spec FR-006: about 300 ms); `SLASH_POOL_SIZE ≥ 2`; origins in [0, 1]; `SLASH_REACH_FRACTION > 0`; `SLASH_DEPTH` above 10 (hero) and below 22 (damage numbers). Run `npm run verify:server`.
- [X] T005 Frame names (research R8; depends on T003, T004). Test first in `tests/unit/game/effectAssets.spec.ts` (extend): `SLASH_FRAMES` is `slash/0` … `slash/11` (length `SLASH_FRAME_COUNT`). Then add `SLASH_FRAMES` (built once from `SLASH_FRAME_COUNT`, like `BLOOD_FRAMES`) to `src/game/effects/effectAssets.ts`.
- [X] T006 [P] Pure placement rule (contracts/sword-slash.md "Placement rule"; data-model.md "Slash placement"; research R4; spec FR-003, FR-004, SC-003; depends on T004). Tests first in a new `tests/unit/data/swordSlash.rules.spec.ts`: for aims at 0°, 20°, 45°, 90°, 180° and −135°, in both facings, with `range = 90`, `arcDeg = 90`, `sourceWidth = 400`: (a) the art's forward maps onto the aim: for facing −1 (unmirrored) `rotation + SLASH_FORWARD_ANGLE_RAD` ≡ aim angle, for facing 1 (mirrored, `scaleY < 0`) `rotation − SLASH_FORWARD_ANGLE_RAD` ≡ aim angle (mod 2π); (b) the sweep sense: map the source directions F + 60° (the sweep's start side) and F − 40° (its end side) through the placement (a source direction β becomes `rotation + β` unmirrored, `rotation − β` mirrored); the angle from start to end goes clockwise on screen (y down, increasing angle) for facing 1 and counter-clockwise for facing −1, matching the sword (research R2); (c) `scaleX = 90 / (SLASH_REACH_FRACTION × 400)`, `scaleY = −scaleX` for facing 1 and `+scaleX` for facing −1; (d) doubling `range` doubles `|scaleX|` and `|scaleY|`; (e) `arcDeg = 120` multiplies only `|scaleY|` by 120 / `SLASH_ART_ARC_DEG`; (f) the function writes only into the given `out` object and returns nothing (no allocation). Then write `src/data/swordSlash.rules.ts` exporting `SlashPlacement` and `writeSlashPlacement(aimX, aimY, facing, range, arcDeg, sourceWidth, out): void` (imports only tuning values and `import type { Facing }`). Run `npm run verify:server`.
- [X] T007 [P] The hero's facing (contracts/sword-slash.md "Player / HeroRig"; data-model.md "Facing"; research R2, R4). Tests first in `tests/unit/game/heroRig.spec.ts` and `tests/unit/game/playerHero.spec.ts` (same helpers as the existing facing / `writeBeamStart` tests): `getFacing()` is 1 at start; −1 after moving left; stays −1 after a straight vertical move; 1 again after moving right; unchanged once dying. Then add `getFacing(): Facing` to `src/game/entities/player/HeroRig.ts` (returns the private `facing`) and to `src/game/entities/Player.ts` (returns the rig's). Add `getFacing: vi.fn(() => 1)` (typed `Facing`) to `PlayerStub` and `createPlayerStub` in `tests/helpers/phaserStub.ts` — an additive change only (shared with feature 022). Run `npm run typecheck:tests`.

**Checkpoint**: the atlas holds the slash, budget-checked; frame names, tuning, the placement rule and the facing exist; nothing uses them yet.

## Phase 3: User Story 1 - The sword swings a fire slash (P1) 🎯 MVP

**Goal**: every sword attack plays the pooled fire slash, turned to the aim, mirrored with the facing, fitted to the wedge; no drawn wedge for the sword; the fist unchanged; gameplay unchanged.

**Independent Test**: quickstart.md §1 and §3 (first, second and fourth bullets).

- [X] T008 [US1] `SwordSlashSystem` (contracts/sword-slash.md "SwordSlashSystem"; data-model.md "SlashEntry"; research R3, R5; spec FR-001–FR-006, FR-011–FR-013, SC-004, SC-005; depends on T005, T006, T007). Tests first in a new `tests/unit/systems/SwordSlashSystem.spec.ts` with the scene stub (a local `scene.textures.getFrame.mockImplementation` returning `realWidth` 400 for `SLASH_FRAMES[0]`, as in `HitSparkSystem.spec.ts`; do not edit `createSceneStub` in the shared `tests/helpers/phaserStub.ts`), pattern of `tests/unit/systems/HitSparkSystem.spec.ts`: (a) the constructor creates exactly `SLASH_POOL_SIZE` sprites of `EFFECTS_ATLAS_KEY` / `SLASH_FRAMES[0]` with origin (`SLASH_ORIGIN_X`, `SLASH_ORIGIN_Y`), depth `SLASH_DEPTH`, hidden and inactive; (b) 1,000 `play` calls interleaved with `update(16)` create no further objects, textures or tweens (SC-005); (c) `play(anchor, aimX, aimY, facing, range, arcDeg)` returns true, sets rotation and scale (x, y) equal to `writeSlashPlacement`'s for the same input (both facings: `scaleY` negative for facing 1), frame `slash/0`, position = anchor's, no tint, and the sprite stays **hidden**; (d) it stays hidden until `SWORD_SLASH_TIMING.windUpMs` of updates have passed (e.g. `update(39)` hidden, then `update(2)` visible on frame 0) (spec US2 scenario 1, SC-004); (e) frames step at `SLASH_FPS` (frame k from k × 25 ms after showing), `setFrame` only when the index changes, all 12 frames in order, and the entry is freed (hidden, inactive, slot reusable) 300 ms (± one frame) after showing; (f) `update(0)` changes nothing (paused); (g) while playing, the position follows the anchor object's current x/y on each update (the anchor is moved between updates); (h) with `SLASH_POOL_SIZE` slashes playing, `play` returns false and changes nothing (FR-012); a new play while others play does not cut them short; (i) `clear()` hides and frees all and drops the anchors. Then write `src/game/systems/SwordSlashSystem.ts` (fixed array with an active count and swap-remove, as `HitSparkSystem`; a member `SlashPlacement` scratch; imports `SWORD_SLASH_TIMING` from `src/data/heroArt.config.ts`; no allocation in `play`, `update`, `clear`). It `implements SwordSlashEffects` once T009 adds the interface (add the `implements` clause in T009).
- [X] T009 [US1] The sword plays the slash instead of the drawn wedge (contracts/sword-slash.md "Attack context", "MeleeCleave.execute flow" step 2; spec FR-001, FR-002, FR-005, FR-007, FR-009, FR-010, US1 scenarios 1–6, SC-001, SC-002; depends on T007, T008). Tests first in `tests/unit/systems/attacks/MeleeCleave.spec.ts`: (a) with `slashes: { play: vi.fn(() => true) }` in the context, a sword attack calls `slashes.play` once with `(player.container, aim.x, aim.y, player.getFacing(), stats.range, stats.arcDeg)` (also with `stats.range = 117`, the Warrior's synergy-raised reach, passed through unchanged) and calls neither `scene.add.graphics` nor `scene.tweens.add`; both facings are passed through; (b) the crit flag does not change the call (a crit and a normal attack produce identical `play` arguments) (FR-002); (c) with `play` returning false or `slashes` absent, damage, knockback, damage numbers, `playAttack` and kills are identical (FR-012); (d) the fist (`"none"`) never calls `slashes.play` and keeps its graphics arc and 220 ms tween (the existing fist T054 case stays green); (e) replace the sword T054 case ("shows the sword's arc when the slash starts…") with the tests above (reason "feature 023: the sword's drawn arc is replaced by the pooled fire slash"); every damage, knockback, aim and boss test stays green unchanged. In `tests/unit/systems/BasicAttackSystem.spec.ts`: the `slashes` and `hitSparks` given to the system are passed into the `AttackContext` its strategy receives. Then: add `SwordSlashEffects` and `HitSplashEffects` and the optional `slashes?` / `hitSparks?` fields to `AttackContext` in `src/game/systems/attacks/AttackStrategy.ts` (doc comments as for `lightning`); add both to `BasicAttackContext` and forward them in `BasicAttackSystem.update` in `src/game/systems/BasicAttackSystem.ts`; in `src/game/systems/attacks/MeleeCleave.ts` call `ctx.slashes?.play(…)` for the sword where `playSweepVfx` is called today, keep `playSweepVfx` for the fist only and delete the sword-only parts (`SWORD_TINT`, the wind-up delay, `onStart`, the `SWORD_SLASH_TIMING` import) and update the class comment; add `implements SwordSlashEffects` to `SwordSlashSystem`. Run `npm run typecheck:tests`.
- [X] T010 [US1] RunScene builds the slash pool and hands both effects to the attack (contracts/sword-slash.md "RunScene wiring" first three bullets and the normal-branch tick; research R10; depends on T009). Tests first in `tests/unit/game/RunSceneCapture.spec.ts` (next to the `hitSparks` tick tests): the slash system is ticked with the effective delta (Void Blink time scale applied) in the normal branch, not while paused. Then in `src/game/scenes/RunScene.ts`: field `private swordSlashes: SwordSlashSystem | null = null` (comment: the sword's fire slash, feature 023; always called as `swordSlashes?.`), built in `create()` right after `this.hitSparks`; `slashes: this.swordSlashes ?? undefined` and `hitSparks: this.hitSparks ?? undefined` in the `BasicAttackSystem` context; `this.swordSlashes?.update(effectiveDelta)` next to `this.hitSparks?.update(effectiveDelta)`. Add `swordSlashes` to RunScene test stubs only where a test needs it.

**Checkpoint**: US1 complete: sword attacks show the fire slash in the game.

## Phase 4: User Story 2 - The slash keeps time with the sword's swing (P1)

**Goal**: the slash shows at the slash start (covered by T008 (d)–(f)), freezes and scales with the game clock, finishes during the death clip and the victory collect, and never carries into the next run.

**Independent Test**: quickstart.md §3 fifth and sixth bullets; `tests/unit/game/runSceneDeath.spec.ts`.

- [X] T011 [US2] Slash clock on every run path and clearing (contracts/sword-slash.md "RunScene wiring" last two bullets; spec FR-006, FR-013, US2 scenarios 2–3, edge case "the run ends, the hero dies or the scene restarts"; depends on T010). Tests first in `tests/unit/game/runSceneDeath.spec.ts` (next to the `hitSparks` cases): the slash system is ticked with the raw delta while dying and in the victory collect; cleared on `endRun` for every path except a death with a Died clip; cleared in `shutdown()`. Then in `src/game/scenes/RunScene.ts`: `this.swordSlashes?.update(delta)` in `updateDying` and `updateVictoryCollect` next to `hitSparks`, and `this.swordSlashes?.clear()` wherever `this.hitSparks?.clear()` is called.

**Checkpoint**: US1 + US2 complete.

## Phase 5: User Story 3 - Sword hits show a blood splash (P2)

**Goal**: one splash per enemy or boss the sword damages, spraying away from the hero, skipped when the pool is full.

**Independent Test**: quickstart.md §3 third bullet.

- [X] T012 [US3] Splashes on sword hits (contracts/sword-slash.md "MeleeCleave.execute flow" step 1; research R6; spec FR-008, FR-009, FR-012, US3 scenarios 1–3, edge case "an enemy right on the hero's position"; depends on T009, T010). Tests first in `tests/unit/systems/attacks/MeleeCleave.spec.ts` with `hitSparks: { play: vi.fn(() => true) }`: (a) a sword attack hitting enemies at (60, 0) and (40, 30) with aim (1, 0) plays one splash each, at the enemy's sprite position, with the unit vector from the hero to it ((1, 0) and (0.8, 0.6); (40, 40) is exactly on the 45° wedge edge, which floating point puts outside the arc), each after that enemy's `applyDamage`; (b) a boss hit plays one splash the same way; (c) an enemy at distance² < 1 from the hero sprays along the aim; (d) enemies outside the wedge or range play none; an attack that hits nothing plays none; (e) the fist plays none (FR-009); (f) with `play` returning false (pool full) every hit still deals its damage, knockback, damage number and kill (FR-012); (g) with `hitSparks` absent, no error. Then in `src/game/systems/attacks/MeleeCleave.ts`, for the sword only, call `ctx.hitSparks?.play(x, y, dirX, dirY)` after each damage in the enemy and boss loops (the unit vector is already computed for the angle gate; no allocation). `HitSparkSystem` is not changed.

**Checkpoint**: all stories complete.

## Phase 6: Polish & Cross-Cutting Concerns

- [X] T013 Allocation guard for the sword path (spec FR-011, SC-005; depends on T012): in `tests/unit/systems/attacks/MeleeCleave.spec.ts`, on one scene stub with a real `SwordSlashSystem` and a real `HitSparkSystem` built first: 1,000 sword attacks hitting 3 enemies each, with `update(16)` on both systems in between, create no `scene.add.*`, `scene.make.*`, `scene.tweens.add` or texture calls after construction. No source change expected; if a creation is found, fix it in the file it points to and say so.
- [X] T014 Frame-rate check (spec SC-006; quickstart.md §4; research R9): with the dev crowd spawn (3,000) and the Warrior at a high attack speed, compare the dev timings average frame time for 30 s against the same scene on the commit before this feature, on the slowest device available (iPhone 11 class if possible, otherwise desktop Chrome with 4× CPU throttling). Record both averages. Pass: within 2%. If outside, lower the slash build scale first (T003) and re-measure; report what changed. Needs a person at the device. **Result (2026-11-03)**: accepted by the user after play-testing on mobile and desktop: no visible frame-rate drop; no averages recorded; slash scale unchanged (0.5).
- [X] T015 Remove leftovers (Constitution VI): `grep -rn "SWORD_TINT\|VFX_DEPTH" src tests` shows only what the fist still uses; `SWORD_SLASH_TIMING` is used only by `WeaponSwing` and `SwordSlashSystem` (and tests); update the comments that still say the sword's slash effect lives in `MeleeCleave` (`src/game/entities/player/WeaponSwing.ts` near the `SWORD_STEPS` comment, `src/data/heroArt.config.ts` at `SWORD_SLASH_TIMING`, `tests/unit/systems/attacks/ProjectileAttack.spec.ts` near line 179) to name `SwordSlashSystem`; remove the `SWORD_SLASH_TIMING` import from `MeleeCleave.spec.ts` if the replaced T054 case was its only user. Run `npm run verify:server` (src/data comment change). No other cleanup.
- [X] T016 Final gates and the check with the user: run `npm run lint && npm run build && npm test`, `npm run verify:server`, `npm run typecheck:tests`; then hand quickstart.md §3 to the user for the by-eye check (frames 1–2 beside the hero; fit on the Warrior at 117 px: `SLASH_ORIGIN_X/Y`, `SLASH_FORWARD_ANGLE_RAD`, `SLASH_REACH_FRACTION`, `SLASH_ART_ARC_DEG`; `SLASH_FPS`; `SLASH_DEPTH`; sweep direction in both facings; splash look). Tuning changes from that check are applied as follow-up tasks in `src/data/effectArt.config.ts`. **Result (2026-11-03)**: gates pass after merging dev (5,574 client tests, 992 server tests, typecheck clean); by-eye check accepted by the user with no tuning.

## Dependencies & Execution Order

- Phase 1 → Phase 2: T002 → T003 → T005 (needs T004); T004 first among T006; T007 independent.
- Phase 3 (US1): T008 (needs T005, T006, T007) → T009 → T010.
- Phase 4 (US2): T011 (needs T010).
- Phase 5 (US3): T012 (needs T009, T010).
- Phase 6: T013 (needs T012) → T014, T015 → T016.
- Same-file chains (run in order): `MeleeCleave.ts` / `MeleeCleave.spec.ts` T009 → T012 → T013; `RunScene.ts` T010 → T011; `effectArt.config.ts` T004 only; `phaserStub.ts` T007 only.

## Parallel Opportunities

- T004, T006 (after T004) and T007 touch no other task's files and can run alongside T002–T003.
- T011 (US2) and T012 (US3) touch different files and can run in either order after T010.
- Per the coordinator workflow, batches still run one at a time.

## Implementation Strategy

- **MVP**: Phases 1–3 (US1): the pooled fire slash in the game, ticked in the normal branch.
- **Then** US2 (death/victory clock, clearing), US3 (splashes), Polish.
- Suggested batches: A = T001–T007; B = T008–T010; C = T011–T013; D = T014–T016 (T014 and the user check need a person).

## Phase 7: Convergence

- [X] T017 Update the stale comment in `tests/unit/game/weaponSwing.spec.ts` (lines 86–87, "the value the slash effect (MeleeCleave) uses too") to name `SwordSlashSystem`, which now holds the sword's slash effect; comment-only, then run `npm run lint && npm test` per Constitution VI / T015 (partial)
