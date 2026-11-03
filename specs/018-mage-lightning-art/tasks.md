---

description: "Task list for feature 018: lightning art for the staff's basic attack"
---

# Tasks: Lightning Art for the Staff's Basic Attack

**Input**: Design documents from `specs/018-mage-lightning-art/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R10), data-model.md, contracts/effects-build.md, contracts/lightning-effects.md, quickstart.md

**Tests**: required by the constitution (Principle III, test-first).
- Each task first writes or updates its tests and sees them fail for the right reason.
- The existing `tests/unit/systems/attacks/HitscanLightning.spec.ts` test stays and keeps passing; a test that encodes superseded behaviour is updated in the task that changes the behaviour, with the reason ("feature 018: …").
- No test is weakened or skipped to make a change pass.

**Gates**:
- `npm run lint && npm run build && npm test` for every task.
- Tasks that change `src/data/` also run `npm run verify:server` (the server receives `src/data` through `sync-shared.mjs`).
- Tasks that change a type or signature used by tests also run `npm run typecheck:tests`.
- Run the gates one after another, never in parallel.

**Pack**: `~/Downloads/craftpix-net-840730-free-animated-explosion-sprite-pack`. Never copy it, or any file from it, into the repo; only the build output under `src/assets/effects/` is written.

**Allocation**: nothing in `LightningEffectSystem.update/playBeam/playHalo`, `HitscanLightning.execute`, `HeroRig.writeWeaponPoint`, `HeroRig.writeBeamStart` or `Player.writeBeamStart` may allocate or create game objects, tweens or textures (Principle V, spec FR-013). Pools, scratch points and collections are created once.

**Style**: no semicolons, English comments, `import type` for types, descriptive names (CLAUDE.md).

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

- [X] T001 Run the baseline gates before any change (`npm run lint && npm run build && npm test`, then `npm run verify:server`, then `npm run typecheck:tests`) and record the test counts in the task report. Nothing to edit.

## Phase 2: Foundational (blocking for US1–US3)

**Purpose**: the committed effects atlas and its loading; the beam cannot be drawn without it. (This is also the core of US4; the build's failure modes and determinism are finished in Phase 6.)

- [X] T002 Move the trimming helpers into a shared module (research R9): move `RawImage`, `alphaBox` and `readRaw` unchanged from `scripts/hero-art/build.ts` into a new `scripts/hero-art/raw.ts` (exported), and import them in `scripts/hero-art/build.ts`. No behaviour change: the existing `tests/unit/heroArt/*` stay green. Add a small unit test `tests/unit/heroArt/raw.spec.ts` for `alphaBox` (fully transparent → null; a single opaque pixel → 1×1 box at its position; box of an L shape).
- [X] T003 Effects build config, pure (contracts/effects-build.md "Inputs", "Pure check"; data-model.md "EffectDefinition"). Tests first in `tests/unit/effectArt/buildConfig.spec.ts` (`@vitest-environment node`): `checkEffectInputs` with `EFFECT_PACKS_DIR` set, with only `HOME` set (default `$HOME/Downloads`), with neither (error), a missing pack folder (reported once, not per frame), a missing frame file (named in the error); `effectFrameName("lightning", 0) === "lightning/0"`; the `EFFECTS` list has exactly one entry `{ key: "lightning", packFolder: "craftpix-net-840730-free-animated-explosion-sprite-pack", frameDir: "PNG/Explosion_7/3", frames: ["Explosion_2_1.png", …, "Explosion_2_6.png"], scale: 0.7 }` with unique keys, "≥ 1" frames and scale "> 0". Then write `scripts/effect-art/config.ts` (exports `EFFECTS`, `EffectDefinition`, `EFFECTS_OUTPUT_DIR = "src/assets/effects"`, `EFFECTS_BUDGET_BYTES = 262_144`, `effectFrameName`, `checkEffectInputs(env, exists)`), reusing `WEBP_OPTIONS` and `ATLAS_MAX_SIZE` from `scripts/hero-art/config.ts`.
- [X] T004 Effects build script (contracts/effects-build.md "Steps", "Outputs"; research R9; depends on T002, T003): write `scripts/effect-art/build.ts` (sharp: resize each frame uniformly by its effect's `scale` with lanczos3, trim with `alphaBox`, error on a fully transparent frame; `packAtlas(entries, ATLAS_MAX_SIZE, "effects-atlas")` and `toPhaserJsonHash("effects-atlas.webp", page, entries, scale)` (the build scale, per the contract) from `scripts/hero-art/atlas.ts`; WebP with `WEBP_OPTIONS`; report page size, frames, WebP bytes, gzipped JSON bytes and total vs 262,144; input error → message, exit 1, nothing written; over budget → `OVER BUDGET` message, exit 2, nothing written). Add `"effect-art:build": "node scripts/effect-art/build.ts"` to `package.json`. Run `npm run effect-art:build` with the pack in `~/Downloads`, commit-ready output `src/assets/effects/effects-atlas.webp` and `effects-atlas.json`; record the report in the task report. Write `src/assets/effects/SOURCES.md` by hand (pack name, CraftPix id 840730, `PNG/Explosion_7/3/Explosion_2_1.png` … `Explosion_2_6.png`, licence `https://craftpix.net/file-licenses/`, the readme's font credit not used), following `src/assets/heroes/SOURCES.md`.
- [X] T005 Effects budget test (spec FR-022, SC-006; depends on T004): `tests/unit/effectArt/effectAssetsBudget.spec.ts`, modelled on `tests/unit/heroArt/heroAssetsBudget.spec.ts`: the two expected files exist; no other `.webp`/`.json` file in `src/assets/effects`; total (WebP bytes + gzipped JSON) "≤ 262,144 bytes"; `effects-atlas.json` has frames `lightning/0` … `lightning/5` and `meta.image === "effects-atlas.webp"`.
- [X] T006 Load the effects atlas (spec FR-016, FR-024; research R9; depends on T004): `src/game/effects/effectAssets.ts` (Vite URLs for the WebP and the JSON `?url`, like `src/heroArt/assets.ts`; exports `EFFECTS_ATLAS_KEY = "effects_atlas"`, `EFFECTS_ATLAS_URLS`, and `LIGHTNING_FRAMES` = the six frame names built once); `RunScene.preload` (`src/game/scenes/RunScene.ts`) loads the atlas when `!this.textures.exists(EFFECTS_ATLAS_KEY)`. Test first: extend `tests/unit/game/runSceneHeroArt.spec.ts` ("RunScene.preload hero art") so it expects `load.atlas(EFFECTS_ATLAS_KEY, …)` once, and not when the texture is cached. Two existing tests there break and are updated in this task (reason "feature 018: effects atlas"): the one expecting `load.atlas` exactly once (about line 49) asserts `toHaveBeenCalledWith(RUN_ATLAS_KEY, …)` instead of the call count, and the cached case (about line 70) also caches `EFFECTS_ATLAS_KEY`.

**Checkpoint**: the atlas is built, committed, budget-checked and loaded; nothing draws it yet.

## Phase 3: User Story 1 - The staff fires a real lightning beam (P1) 🎯 MVP

**Goal**: beams from the lightning frames for every bolt and hop, cyan halos, unchanged damage.

**Independent Test**: quickstart.md §1 and §3 (first four bullets).

- [X] T007 [US1] Tuning values (data-model.md "Tuning values"; research R5, R6): `src/data/effectArt.config.ts` with `BEAM_WIDTH_PX = 24`, `BEAM_FPS = 30`, `BEAM_FRAME_COUNT = 6`, `BEAM_MIN_LENGTH_PX = 8`, `BEAM_DEPTH = 12`, `BEAM_BLEND_ADD = false`, `HALO_TINT = 0x6fd6ff`, `HALO_RADIUS_PX = 22`, `HALO_CORE_RATIO = 0.45`, `HALO_OUTER_ALPHA = 0.45`, `HALO_CORE_ALPHA = 0.7`, `HALO_DURATION_MS = 180`, `HALO_DEPTH = 11`, `BEAM_POOL_SIZE = 16`, `HALO_POOL_SIZE = 16`, each with a one-line comment (start values, tuned by eye). Pure numbers only (Constitution I for `src/data`). A short test in `tests/unit/data/effectArtConfig.spec.ts` asserts the frame count matches the effect list (6), pool sizes ≥ 4 (research R5) and `HALO_TINT !== 0xb37bff`.
- [X] T008 [US1] `LightningEffectSystem` (contracts/lightning-effects.md; data-model.md "BeamEntry", "HaloEntry"; research R2, R3, R5; depends on T006, T007). Tests first in `tests/unit/systems/LightningEffectSystem.spec.ts` with the scene stub (`tests/helpers/phaserStub`; extend the stub only as needed: `add.sprite`, `add.image`, `make.graphics` + `generateTexture`, `textures.exists`, `textures.getFrame` with a source size): (a) the constructor creates exactly `BEAM_POOL_SIZE` sprites (depth `BEAM_DEPTH`) and `HALO_POOL_SIZE` images (depth `HALO_DEPTH`), all hidden, and draws the `lightning_halo` texture only if missing, with an outer disc in `HALO_TINT` (radius `HALO_RADIUS_PX`, alpha `HALO_OUTER_ALPHA`) and a white core (radius × `HALO_CORE_RATIO`, alpha `HALO_CORE_ALPHA`) (spec FR-010); (b) 1,000 `playBeam`/`playHalo` calls interleaved with `update(16)` create no further objects, textures or tweens (SC-004); (c) `playBeam` sets position = start, `rotation = atan2(dy, dx) − π/2`, `scaleX = BEAM_WIDTH_PX / sourceWidth`, `scaleY = distance / sourceHeight`, frame `lightning/0`, no tint is set on the beam (spec FR-004), and returns false for a distance < `BEAM_MIN_LENGTH_PX`; (d) with all beams playing, `playBeam` returns false and changes nothing (same for halos); (e) `update` steps frames at 30 fps (frame k at k × 33.3 ms), sets a frame only when the index changes, fades the beam's alpha linearly to 0 during the last frame, frees it after 200 ms; halo alpha = `(1 − t)^3`, freed after 180 ms; (f) `update(0)` changes nothing; (g) `clear()` hides and frees all. Then implement `src/game/systems/LightningEffectSystem.ts` implementing the `LightningEffects` interface (declare the interface in `src/game/systems/attacks/AttackStrategy.ts` in this task: `playBeam(x1, y1, x2, y2): boolean`, `playHalo(x, y): boolean`). Origin (0.5, 0) for beams, depths from the config, `BlendModes.ADD` when `BEAM_BLEND_ADD`. Active lists are fixed arrays with a count and swap-remove; no allocation in `playBeam`, `playHalo`, `update`, `clear`.
- [X] T009 [US1] Wire the effects into the attack context (contracts/lightning-effects.md "LightningEffects"; research R8; depends on T008): add optional `lightning?: LightningEffects` to `AttackContext` (`src/game/systems/attacks/AttackStrategy.ts`) and `BasicAttackContext` (`src/game/systems/BasicAttackSystem.ts`); `BasicAttackSystem.update` forwards it. Test first in `tests/unit/systems/BasicAttackSystem.spec.ts`: the strategy receives the same `lightning` object it was constructed with.
- [X] T010 [US1] `HitscanLightning` uses the effects and stops allocating (spec FR-001–FR-006, FR-009–FR-014; contracts/lightning-effects.md "HitscanLightning"; research R7; depends on T009). Tests first, extending `tests/unit/systems/attacks/HitscanLightning.spec.ts` with a `LightningEffects` stub (`vi.fn` returning true): (a) one bolt → `playBeam` once from the hero position (until US2) to the target and `playHalo` once at the target; (b) two bolts → second `playBeam` from the first target to the second, two halos; (c) `scene.add.graphics` and `scene.tweens.add` are never called (spy on the stub); (d) with `playBeam`/`playHalo` returning false, damage, `onDamageDealt` and kill callbacks are identical; (e) without `ctx.lightning`, no throw and same damage; (f) the existing "closer target first" test still passes unchanged; (g) call order per bolt: `applyDamage` → `onDamageDealt` → `playBeam` → `playHalo`. Then change `src/game/systems/attacks/HitscanLightning.ts`: remove `playBoltVfx`, `BOLT_*` and `HALO_RADIUS` constants (moved to the config) and the Graphics/tween code; read the hero position from `player.container.x/y` (not `getWorldPosition()`); keep a member `Set`, two member arrays (cleared at the start of `execute`) and `from` as two numbers; keep targeting, crit roll, damage, chain reach and kill-callback order exactly as today. `createPlayerStub` in `tests/helpers/phaserStub.ts` already has `container: { x: 0, y: 0 }`; existing tests that override `getWorldPosition` must also set `container` to the same point (update them, reason "feature 018: targeting reads the container").
- [X] T011 [US1] RunScene wiring (spec FR-015; research R3; contracts/lightning-effects.md "Called by RunScene"; depends on T010): in `src/game/scenes/RunScene.ts` add a field `private lightning: LightningEffectSystem | null = null`, create it in `create()` next to `ShieldArcPool`, pass it as `lightning` in the `BasicAttackSystem` context, and call it only with optional chaining (`this.lightning?.…`, as `basicAttack?.` is called) so the existing RunScene test stubs (`runSceneDeath.spec.ts`, `RunSceneCapture.spec.ts`, `debugCommandWiring.spec.ts`) keep working unchanged. Tick it with `effectiveDelta` in the normal update branch **before** `basicAttack.update` (so a beam played this frame is first drawn at frame 0), and with the raw `delta` in the dying (`updateDying`) and victory-collect (`updateVictoryCollect`) branches. Call `clear()` in `shutdown()` and in `endRun` on every path except death (a quit from the pause overlay ends the run while the scene is paused, so a frozen beam would otherwise stay behind the result screen; a death keeps ticking in `updateDying` so beams finish). No clear at run set-up: each run restarts the scene and `create()` builds a new system. Tests first in `tests/unit/game/RunSceneCapture.spec.ts`, next to the "RunScene debug speed" block that already stubs `basicAttack.update` and calls `scene.update(0, 16)`: the system is ticked with the effective delta (Void Blink time scale applied), ticked with the raw delta while dying, not ticked while paused (no update), ticked before `basicAttack.update`, cleared on shutdown, and cleared when the run ends by a quit while a beam is playing.

**Checkpoint**: US1 complete; beams start at the hero's position until US2.

## Phase 4: User Story 2 - The beam leaves from the staff's crystal (P1)

**Goal**: the first beam starts at the staff's crystal as drawn.

**Independent Test**: quickstart.md §3 second bullet; `tests/unit/heroArt/weaponPoint.spec.ts`.

- [X] T012 [P] [US2] Pure weapon point helper and the beam start point per weapon art (spec FR-007, FR-008; research R4; contracts/lightning-effects.md "Beam start point"). Tests first in `tests/unit/heroArt/weaponPoint.spec.ts`: `weaponImagePointToParts` with identity transform and the handle point → (x, y); a point 0.25 image widths right of the handle at scale 0.5 → 32 px right; rotation by π/2 turns it down; negative `scaleX` (flipX) mirrors the local x; with the staff's `WEAPON_ART` values and its `beamStart`, the result lies inside the transformed opaque box. In `tests/unit/heroArt/weaponArtConfig.spec.ts`: `WEAPON_ART.staff.beamStart` is defined, and every weapon art that has a `beamStart` has it inside its `opaque` box. Then add the optional field `beamStart?: { x: number; y: number }` (0–1 in the weapon image, y down; comment: the beam's start, one per weapon image) to `WeaponArt` in `src/types/heroArt.ts`, set `beamStart: { x: 0.604, y: 0.309 }` on `WEAPON_ART.staff` in `src/data/heroArt.config.ts` with a comment (crystal centroid of `dex_staff.png`, research R4; a future staff image gets its own entry and point), and add `weaponImagePointToParts(transform, art, u, v, out)` to `src/heroArt/frames.ts` (no allocation). Run `npm run verify:server` and `npm run typecheck:tests` (`src/types` changed).
- [X] T013 [US2] `HeroRig.writeWeaponPoint`, `HeroRig.writeBeamStart` and `Player.writeBeamStart` (research R4; depends on T012). Tests first in `tests/unit/game/heroRig.spec.ts` (HeroRig) and `tests/unit/game/playerHero.spec.ts` (Player), using `tests/helpers/heroArtStub.ts`: with a staff equipped, after an update `Player.writeBeamStart` writes `container + facing × weaponImagePointToParts(weapon sprite transform, staff art, staff beamStart)` for facing 1 and −1, standing and walking, and during a staff pulse (scaleMul ≠ 1); returns false with no weapon shown and when the held art has no `beamStart` (sword, bow); for both facings the point is within 3 px of the weapon sprite's transformed `beamStart` (SC-003); no allocation (the same `out` object, no new objects: assert the return reuses `out`). Then implement `writeWeaponPoint(u, v, out): boolean` in `src/game/entities/player/HeroRig.ts` (reads `weaponSprite.x, y, rotation, scaleX, scaleY` and `parts.scaleX`; writes the point relative to the Player container, facing applied; member scratch only; HeroRig does not store the container) and `writeBeamStart(out): boolean` in HeroRig (uses the held art's `beamStart`, false if none), plus `writeBeamStart(out): boolean` in `src/game/entities/Player.ts`, which adds `this.container.x/y`.
- [X] T014 [US2] First beam from the beam start point (spec FR-007, FR-009, US2 scenarios; depends on T010, T013). Tests first in `tests/unit/systems/attacks/HitscanLightning.spec.ts`: with a player stub whose `writeBeamStart` writes (5, −30) and returns true, the first `playBeam` starts at (5, −30) while targeting still picks the nearest target from the hero position (a target nearer the tip than the hero but farther from the hero is not preferred); chain hops still start at the previous target; with `writeBeamStart` returning false the beam starts at the hero position. Then change `src/game/systems/attacks/HitscanLightning.ts` to use a member scratch point and `player.writeBeamStart`. Add `writeBeamStart: vi.fn(() => false)` to `createPlayerStub` and the `PlayerStub` interface in `tests/helpers/phaserStub.ts`, so the existing test and T010's tests keep working.

**Checkpoint**: US1 + US2 complete; the feature is visible as designed.

## Phase 5: User Story 3 - No slowdown in big crowds (P1)

**Goal**: prove the allocation-free behaviour and the frame rate.

**Independent Test**: quickstart.md §3 last bullet; the SC-004 tests from T008/T010.

- [X] T015 [US3] Allocation guard for the whole attack path (spec FR-013, SC-004; depends on T014): in `tests/unit/systems/attacks/HitscanLightning.spec.ts`, run `execute` 1,000 times with a real `LightningEffectSystem` on the scene stub (2 bolts per attack, `update(16)` between attacks) and assert no `scene.add.*`, `scene.make.*`, `scene.tweens.add` or `textures` creation call after construction, and that the `Set`/array members are the same objects after the run (identity check). No source change expected; if the test finds an allocation, fix it in the file it points to and say so.
- [X] T016 [US3] Frame-rate check on device (spec SC-005; quickstart.md §3): with the dev crowd spawn (3,000) and a Mage holding a staff, compare the dev timings (`run:dev-timings` / `emitDevTimings`) for 30 s against the same scene on the commit before this feature, on the slowest device available (iPhone 11 class if possible, otherwise desktop Chrome with 4× CPU throttling). Record both averages in the task report. Pass: the new average frame time is within 2% of the old one (or the frame rate within 1 fps). Nothing to edit unless it is outside that tolerance.

## Phase 6: User Story 4 - Rebuilding the effects art (P2)

**Goal**: the build is reproducible and fails safely.

**Independent Test**: quickstart.md §2.

- [X] T017 [US4] Build failure modes and determinism (spec FR-019, SC-007; contracts/effects-build.md "Steps" 1, 5; depends on T004): run `EFFECT_PACKS_DIR=/nonexistent npm run effect-art:build` (expect the missing folder message, exit 1, `git status src/assets/effects` unchanged) and run the real build twice (expect byte-identical output: `git status` clean after the second run). Temporarily lower the budget only in a local, uncommitted edit to see the `OVER BUDGET` path exit 2 without writing, then revert it. Record the outputs in the task report. Nothing to commit unless a failure mode is wrong (then fix `scripts/effect-art/build.ts` and add a `checkEffectInputs` test for it).

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T018 Remove leftovers (Constitution VI): no references to the old purple bolt constants or `playBoltVfx` remain (`grep -rn "b37bff\|playBoltVfx\|BOLT_TINT" src tests`); `Player.getWorldPosition` stays only if it still has callers. Update `CLAUDE.md` "Commands" with `npm run effect-art:build` (hand-run, needs the pack) next to the hero build if the hero build is listed there; otherwise add nothing.
- [X] T019 Final gates and the check with the user: run `npm run lint && npm run build && npm test`, `npm run verify:server`, `npm run typecheck:tests`; then hand over quickstart.md §3 to the user for the by-eye check (beam width, blending, halo cyan, tip point). Tuning changes from that check are applied in `src/data/effectArt.config.ts` / `WEAPON_ART.staff.beamStart` as follow-up tasks.

## Dependencies & Execution Order

- Phase 1 → Phase 2 (T002 → T003 → T004 → T005, T006) → Phase 3 (T007 → T008 → T009 → T010 → T011) → Phase 4 (T012 [P with Phase 3] → T013 → T014, which needs T010) → Phase 5 (T015 → T016) → Phase 6 (T017, any time after T004) → Phase 7.
- US2 depends on US1's attack change (T010) for T014 only; T012–T013 can be built alongside Phase 3.
- US3 verifies US1 + US2; US4 only needs Phase 2.

## Parallel Opportunities

- T012 (pure helper in `src/heroArt/frames.ts`, `src/data/heroArt.config.ts`) touches no Phase 3 file and can run alongside T007–T011.
- T005 and T006 both follow T004 and touch different files.
- Per the coordinator workflow, batches still run one at a time.

## Implementation Strategy

- **MVP**: Phases 1–3 (US1): the lightning beam and cyan halo, with beams from the hero position.
- **Then** US2 (staff tip), US3 (performance proof), US4 (build robustness), Polish.
- Suggested batches: A = T001–T006; B = T007–T011; C = T012–T014; D = T015–T019 (T016 and the user check need a person).

## Phase 8: Play-test fixes (user check, 2026-11-01)

T016 passed and the by-eye check (T019) passed with two notes from the user.

- [X] T020 [US2] The first beam follows the staff's crystal while it plays (user note 1: when the attack fires while moving, the start stays behind and looks detached; spec FR-007 "as drawn on that frame" now applies on every frame the beam plays, not only the cast frame). Tests first in `tests/unit/systems/LightningEffectSystem.spec.ts` and `tests/unit/systems/attacks/HitscanLightning.spec.ts`: `playBeam` takes an optional anchor (`BeamAnchor` with `writeBeamStart(out): boolean`, declared next to `LightningEffects` in `src/game/systems/attacks/AttackStrategy.ts`; `Player` satisfies it); on each `update` a beam with an anchor re-reads its start through the anchor and re-applies position, rotation and length toward its fixed end point (the target's position at the hit, unchanged); if the anchor returns false the beam keeps its last start; chain-hop beams get no anchor and stay fixed; `clear()` and the release drop the anchor reference; `HitscanLightning` passes `player` as the anchor for the first beam only, and only when `writeBeamStart` succeeded; `update(0)` still changes nothing; no allocation (the allocation guard from T015 stays green with anchored beams). A beam whose followed length drops below `BEAM_MIN_LENGTH_PX` is hidden for that frame rather than released early or flipped. RunScene already calls `player.move` before `lightning.update`, so no wiring change is expected; confirm it with the existing tick-order test.
- [X] T021 [US1] Make the impact halo easier to see (user note 2: too transparent; spec FR-010 shade/visibility by eye): in `src/data/effectArt.config.ts` raise `HALO_OUTER_ALPHA` 0.45 → 0.8 and `HALO_CORE_ALPHA` 0.7 → 1, keeping size, tint, duration and fade curve; update any test that pins the old values (reason "feature 018: play-test, halo too faint"). Run `npm run verify:server` (`src/data` changed).
