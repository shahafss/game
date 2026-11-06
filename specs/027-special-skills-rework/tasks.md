---

description: "Task list for feature 027: special skills rework"
---

# Tasks: Special Skills Rework (Void Blink, Arrow Storm, Titan's Cleave)

**Input**: Design documents from `specs/027-special-skills-rework/`

**Prerequisites**: plan.md, spec.md, research.md (R1–R16), data-model.md, contracts/special-skills.md, contracts/hero-rig.md, contracts/art-builds.md, quickstart.md

**Tests**: required by the constitution (Principle III, test-first). Each task writes or updates its tests first and sees them fail for the right reason. A test that encodes old behaviour (three volleys of 12, `crit: false`, the 0.55×/3.5×/4.0× multipliers, `time.delayedCall` volleys, the aura tween, per-cast `Graphics`, a 40-label pool, a tween per damage number) is updated in the task that changes the behaviour, with the reason in the test ("feature 027: ..."). The Void Blink targeting cases (2 s limit, auto-blink, aim state, obstacles, disable/destroy) keep their assertions and must keep passing.

**Gates for every task**: `npm run lint && npm run build && npm test`, then `npm run typecheck:tests && npm run typecheck:cypress`, and `npm run verify:server` when the task touches `src/data/` or `src/types/`. Run them one after another, each with a timeout; never start a watch-mode or dev-server command. The art builds (T009, T010) read the packs from `~/Downloads` and are run by hand once, with a timeout. No Cypress spec changes; CI runs the E2E suite. Agents change no git state; the user commits.

**Tuning values**: every number in data-model.md §1 is a starting value in `src/data/specialSkills.config.ts`. Use the values there exactly; the user tunes them at T024.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: can run in parallel (different files, no dependency on unfinished tasks)
- **[Story]**: the user story the task belongs to (US1–US4 in spec.md)
- **[USER]**: a step only the user can do; the coordinator asks the user and records the answer

---

## Phase 1: Setup

- [X] T001 Baseline before any change: run the gate commands (see "Gates") and record the test counts in the task report. Nothing to change.

---

## Phase 2: Foundational (blocks all stories)

**Purpose**: pure rules and config, the damage-number pool, and one skill class per skill behind `SpecialSkillSystem`, with no change in behaviour yet.

- [X] T002 [P] Skill config and pure rules (research R7, R9–R11; data-model §1, §2). **Tests first**: `tests/unit/data/specialSkills.rules.spec.ts` covers every function in data-model §2.
  - `skillHitDamage(10, 12, false, 1.5) === 120`, `(10, 12, true, 1.5) === 180`, and at least 1 for atk 0.
  - `isInsideRadius` is true on the edge.
  - `stormOrbitOffset` has radius 70 at t 0 and 2400, 170 at t 1200, and 3 full turns over 2400 ms.
  - `stormArrowTimeMs(k) === 50 × k` for k 0–47; `stormArrowsDue` never exceeds 48, fires arrow 0 on the first orbit update (orbit time 0) and fires several arrows on one long step.
  - `cleaveJumpHeight`: 0 at 0 and 600, 55 at 400, monotonic in each part.
  - `cleaveShadowScale(55) === 0.5`.
  - `crackFrame(ms, 8)` / `crackAlpha(ms, 8)`, `spikeFrame(ms, 12)` (rise 0→11 at 30 fps, hold, sink 11→0 at 40 fps, −1 after; the frame count is a parameter, round 2 W5) and `spikeRingPoint` (8 at 110 px, 12 at 190 px, outer offset by half a step).
  - `blinkCircleScale` (1 at share 0, 0.25 at share 1), `blinkCirclePulseAlpha` (0.35 at 0, 1 at 480 ms).
  - `blinkCoreFrame(0, 10) === 9`, `blinkCoreFrame(1, 10) === 0`, and `blinkCoreFrame(0.95, 10) === 0` (SC-004 ±1 frame).

  Then create `src/data/specialSkills.config.ts` (every value in data-model §1, with a one-line comment each) and `src/data/specialSkills.rules.ts` (pure, no Phaser/Vue/DOM; point functions write into `out`). Nothing imports them yet.

- [X] T003 [P] Damage numbers: 100 labels, no tweens (FR-008; research R6; contracts/special-skills.md "DamageNumberSystem"). **Tests first**: new `tests/unit/systems/DamageNumberSystem.spec.ts`:
  - The constructor creates exactly 100 texts.
  - `spawn` never calls `scene.tweens.add`.
  - `update` moves a label 44 px up and to alpha 0 over 720 ms (normal) / 800 ms (crit), with `ease = 1 − (1 − t)³`. Crits start at scale 2 and end at 1.2; normal labels go 1 → 0.85. The label is free again after its duration.
  - The 101st `spawn` with all labels busy is skipped.
  - `reset` frees all labels.
  - A RunScene probe (extend `tests/unit/game/runSceneDeath.spec.ts` or the nearest RunScene probe spec) checks that `damageNumbers.update` runs in the main update, in `updateDying` and in `updateVictoryCollect` with the raw `delta`.

  Plan review W2: the RunScene probes whose `damageNumbers` stubs lack `update` must gain it (additively, with the reason): `tests/unit/game/runSceneStageLook.spec.ts`, `tests/unit/game/runSceneObstacles.spec.ts` and `tests/unit/game/RunSceneCapture.spec.ts` (and any other probe that calls `scene.update`).
  Then change `src/game/systems/DamageNumberSystem.ts` (`POOL_SIZE` 100, per-label `elapsedMs` / `durationMs` / `startY` / `crit`, `update(deltaMs)`) and `src/game/scenes/RunScene.ts` (the three `update` calls).

- [X] T004 Split the skills into classes, behaviour unchanged (research R5; contracts/special-skills.md "Skill classes").
  - **Tests first**: move the Arrow Storm and Void Blink cases of `tests/unit/systems/SpecialSkillSystem.spec.ts` that test one skill into `tests/unit/systems/skills/ArrowStorm.spec.ts` and `tests/unit/systems/skills/VoidBlink.spec.ts`, with their assertions unchanged (the shared stub builder goes into `tests/helpers/` if both need it). The cooldown and command cases stay in `SpecialSkillSystem.spec.ts`.
  - Add cases: an archer run builds no Cleave or Blink objects, a warrior run builds no Blink objects; `specialSkills.clear()` tears an open Blink down (time scale 1, hold released, pointer handler off) and stops queued Storm volleys; `clear()` is safe to call twice.
  - Extend `tests/unit/game/runSceneDeath.spec.ts`: `handleVictory` and every `endRun` ending call `specialSkills.clear()`, the `died` branch before `playDied`; `shutdown` still calls `destroy()`. Plan review W2: its `specialSkills` stub (about line 137) gains `clear`, and the case that asserts `destroy` after `disable` (about line 226) is rewritten to assert `clear`, with the reason. Round 2 W2: the `specialSkills` stubs of `tests/unit/game/RunSceneCapture.spec.ts` (the `handleVictory` probes at about lines 405 and 1430, the `endRun` probe at about line 965) gain `clear` too, as does any other RunScene probe that reaches `handleVictory` or `endRun`.
  - Then create `src/game/systems/skills/TitansCleave.ts`, `ArrowStorm.ts` and `VoidBlink.ts`. Each has `start()`, `update(deltaMs)`, `clear()` and `destroy()`, and takes today's code for its skill (old art and timers stay for now).
  - Slim `src/game/systems/SpecialSkillSystem.ts` to the command, cooldown, time scale, getters, `clear()` and `destroy()`. It builds only the hero's own skill. Plan review round 2 C1: the skill classes read from `src/data/specialSkills.config.ts` **only the constants whose values do not change** (the radii, `CLEAVE_KNOCKBACK`, the Blink targeting values, `BLINK_AURA_*`, `WORLD_CLAMP`, `STORM_RANGE_MS`, `STORM_PIERCE`) and delete those duplicates. Today's multipliers (3.5 / 4.0 / 0.55), `STORM_SPEED` 480, the volley constants and `CLEAVE_VFX_DURATION` stay inline in the skill classes, each marked with the task that removes it: T006 switches to the config multipliers, T016 to `STORM_ARROW_SPEED` and drops the volley constants, and T019 drops `CLEAVE_VFX_DURATION`. Add the `isWeaponOut` getter to `SpecialSkillSystem` here (always false until T016; round 2 W1).
  - In `src/game/scenes/RunScene.ts`, `handleVictory` and `endRun` call `clear()` instead of `destroy()`.

**Checkpoint**: same behaviour as before the feature, all old tests green, the skills live in `src/game/systems/skills/`.

---

## Phase 3: User Story 1 - Skills hit hard, crit, hit bosses, show numbers (Priority: P1) 🎯 MVP

**Goal**: Cleave 12×, Blink 10×, Storm 4× per arrow; crits per target (per arrow for the Storm); Cleave and Blink hit bosses without pushing them; one damage number per hit; kills handled as basic-attack kills.

**Independent Test**: with today's art, use each skill on a crowd and a boss. The numbers match 12/10/4 × atk (× crit damage on orange numbers), and the boss takes damage and is not pushed. Unit tests: T005–T007.

- [X] T005 [US1] Area hit and new seams (FR-002, FR-003, FR-004, FR-005, FR-007; research R8; contracts/special-skills.md "Area hit").
  - **Tests first**: new `tests/unit/systems/skills/skillHits.spec.ts`:
    - Enemies and bosses inside the radius are hit, and the edge counts. Dead or outside targets are not.
    - The crit is rolled once per target from the given `random`, and two targets of one call can differ.
    - The damage equals `skillHitDamage(atk, mult, crit, critDmg)`.
    - `onDamageDealt` is called once per hit target, at its sprite centre, with the full damage even on overkill.
    - Knockback is applied to enemies only when > 0, never to bosses.
    - Kills go to `onEnemyKilled` / `onBossKilled` after both loops.
    - No new arrays per call: the same scratch arrays are reused.
  - Then create `src/game/systems/skills/skillHits.ts`.
  - Change the `SpecialSkillSystem` constructor (the `bosses` seam and the callbacks `onBossKilled` and `onDamageDealt`; contracts/special-skills.md) and update the stub builders in `tests/helpers/` and the specs from T004.
  - Wire it in `src/game/scenes/RunScene.ts` (`bossDir`; the callbacks as arrow wrappers, e.g. `onDamageDealt: (x, y, amount, isCrit) => this.damageNumbers.spawn(x, y, amount, isCrit)`, never an unbound method). Covers SC-002 and SC-003.

- [X] T006 [US1] New damage on today's timing (FR-001, FR-002, FR-004, FR-006, SC-002, SC-003).
  - **Tests first**, in the skill specs from T004:
    - Cleave: every enemy and boss within 220 px takes `skillHitDamage(atk, 12, crit, critDmg)`, crit per target, with one number each. Enemies are pushed; bosses are not (US1 AS1, AS5).
    - Blink: the same at 10× within 200 px of the landing point, with no push (AS2).
    - Each Storm arrow is fired with `damage = skillHitDamage(atk, 4, crit, critDmg)` and its own `crit` from one roll per arrow (AS3). Replace the case "keeps the storm's speed, damage, range, pierce and non-crit" and give the reason.
    - Cooldowns stay 5 s with the item reduction (FR-006; the existing cooldown cases).
  - Then change `src/game/systems/skills/TitansCleave.ts` and `VoidBlink.ts` to call `hitArea`. Change `ArrowStorm.ts` to roll the crit and use 4× per arrow. Switch all three to the config multipliers (`CLEAVE_DAMAGE_MULT`, `BLINK_DAMAGE_MULT`, `STORM_DAMAGE_MULT`) and delete the inline old ones. The Cleave still hits at the tap here; T018 moves it to the landing.

- [X] T007 [P] [US1] Balance reference (SC-001; research R7). **Tests first**: extend `tests/unit/data/combatBalance.spec.ts`. At `bandGearedPower(10, 15)`, `expectedSkillHit` gives about 571 for the warrior at 12×, about 2,037 for the mage at 10× and about 178 for the archer at 4×, each within 5%. With the old multipliers and no crit it gives about 149, 325 and 22. Read the multipliers from `specialSkills.config.ts`. Then add the exported `expectedSkillHit(heroId, power, multiplier)` to `src/data/combatBalance.rules.ts`, using the internal `heroStats`.

**Checkpoint**: US1 is complete and shippable on today's art.

---

## Phase 4: Shared art and rig (blocks US2–US4)

- [X] T008 [P] Effects art: four entries, 512 KB budget (FR-029, FR-030, FR-031, SC-009; research R1; contracts/art-builds.md "Effects build").
  - **Tests first**:
    - `tests/unit/effectArt/buildConfig.spec.ts`: the four entries with their exact `frameDir`, frame lists (numeric order) and scales (`voidBlast` 0.5, `voidDome` 0.3, `groundHit` 0.35, `earthSpike` 0.16). `checkEffectInputs` reports the missing 153715 pack folder once.
    - `tests/unit/effectArt/effectAssetsBudget.spec.ts`: `BUDGET_BYTES` 524,288 and the frame list plus `voidBlast/0-9`, `voidDome/0`, `groundHit/0-7` and `earthSpike/0-11` (58 frames). Give the reason (feature 027).
    - `tests/unit/game/effectAssets.spec.ts` and `tests/unit/data/effectArtConfig.spec.ts`: the new frame arrays and counts.
  - Then change `scripts/effect-art/config.ts` (`EFFECTS` + `EFFECTS_BUDGET_BYTES` 524,288), `src/data/effectArt.config.ts` (counts) and `src/game/effects/effectAssets.ts` (frame arrays).
  - Run `EFFECT_PACKS_DIR=~/Downloads npm run effect-art:build`, which regenerates `src/assets/effects/effects-atlas.webp|json`, and report its printed size. If it is over budget, lower the scales in research R1's order and report it. Never raise the budget.
  - Update `src/assets/effects/SOURCES.md` by hand (pack 153715, the four rows, the frame count).

- [X] T009 [P] Hero art: skill clips (FR-022, FR-029, FR-031; research R2; contracts/art-builds.md "Hero-art build").
  - **Tests first**:
    - `tests/unit/heroArt/buildConfig.spec.ts`: `heroOfCharacter` for all 12 characters; `clipsOf` gives `knight1–3` and `barbarian` the jump clips, `archer1–3` and `archerGuy` Throwing, and the shaman looks and `magician2` none. knight3 still has no IdleBlinking.
    - `tests/unit/heroArt/heroAssetsBudget.spec.ts` (or `frames.spec.ts`): the shipped `warrior.rig.json` has `JumpStart` (not looping) and `JumpLoop` (looping), `archer.rig.json` has `Throwing` (not looping), `mage.rig.json` has neither, and the 1 MB budget is unchanged.
    - `tests/unit/heroArt/bake.spec.ts` (plan review C1): the `chibiRig` fixture gains Jump Start, Jump Loop and Throwing animations. Each hero's baked clip list is today's five plus its own skill clips (the mage none), with `JumpStart` and `Throwing` non-looping and `JumpLoop` looping. The skill clips' frames count toward `bounds` and `armorBounds` but not `idleBounds`. `validateRig` still refuses a rig with any other non-looping clip. Update the case that expects exactly five clips and give the reason.
  - Then change `src/types/heroArt.ts` (`BaseClip`, `SkillClip`, `HeroClip`, the `clips` type; fix the type errors this causes in `HeroRig.ts`, `heroCanvasDraw.ts`, `HeroRigCanvas.tsx`, `tests/helpers/heroArtStub.ts` and `tests/unit/heroArt/packComparison.spec.ts` without changing behaviour), `scripts/hero-art/config.ts` (`CLIP_ANIMATIONS`, `SKILL_CLIPS_OF_HERO`, `heroOfCharacter`, `clipsOf`) and `scripts/hero-art/bake.ts`:
    - `bakeHeroTable` bakes `clipsOf(input.baseLook)` instead of its fixed five-clip list, in both the clip loop and the bounds loop.
    - `validateRig` allows as non-looping only `Died` plus the hero's non-looping `SKILL_CLIPS_OF_HERO`.
  - Run `HERO_PACKS_DIR=~/Downloads npm run hero-art:build` and report which files changed. Expected: `warrior.rig.json` and `archer.rig.json`.
  - Update `src/assets/heroes/SOURCES.md` by hand.

- [X] T010 Rig and Player skill controls (research R13; contracts/hero-rig.md "HeroRig", "Player"). Depends on T009.
  - **Tests first**, in `tests/unit/game/heroRig.spec.ts` and `tests/unit/game/playerHero.spec.ts`:
    - `playSkillClip("JumpStart", "JumpLoop")` switches to JumpLoop when JumpStart ends and keeps looping until `endSkillClip()`.
    - `playSkillClip("Throwing", null)` returns to locomotion by itself.
    - `setMovement` keeps the facing rule but does not replace a skill clip; `playDied` ends it.
    - The weapon arm is not held still during Throwing and is held during the jumps (`SKILL_CLIP_HOLDS_WEAPON_ARM`).
    - `setWeaponHidden(true)` keeps the weapon sprite hidden across updates and makes `writeWeaponPoint` return false.
    - `setLift(30)` sets `parts.y` to −30 and leaves the container and body alone.
    - A rig file without the clip does nothing (no throw).
    - The Player forwards all of these (`writeWeaponLocalPoint` forwards the rig's `writeWeaponPoint`, relative to the container).
  - Then change `src/data/heroArt.config.ts` (`SKILL_CLIP_HOLDS_WEAPON_ARM`), `src/game/entities/player/HeroRig.ts` and `src/game/entities/Player.ts`.

- [X] T011 Thrown bow sprite and its glow (FR-020; research R3; contracts/hero-rig.md "Player", "HeroItemGlow"). Depends on T010.
  - **Tests first**, in `tests/unit/game/playerGlow.spec.ts` and `tests/unit/game/playerConstructor.spec.ts`:
    - The Archer's Player builds one hidden `thrownWeapon` (texture `weaponTextureKey("bow")`, scale `THROWN_BOW_HEIGHT_PX / WEAPON_IMAGE_PX`, last child of the container, outside `parts`). The Warrior and the Mage have `null`.
    - A +6 bow adds the Glow filter and tween to both the held and the thrown bow, with the thrown bow's glow scale `1 / its scale`. Below +6, neither gets one.
    - `apply` again removes the old filters first. `destroy` removes both and destroys the sprite.
  - Then change `src/game/entities/player/HeroItemGlow.ts` (the optional `extraWeapon`) and `src/game/entities/Player.ts`.

**Checkpoint**: the atlas holds the new frames, the rigs hold the new clips, and the Player can play them.

---

## Phase 5: User Story 2 - Void Blink charge and blast (Priority: P2)

**Goal**: under the purple circle, bolts snap in, the dome shrinks and the core gathers, all on the raw clock. Then the departure flash and the Explosion_5 blast at the landing.

**Independent Test**: activate the Blink and wait out the window, then tap; repeat at a lower dev speed and with a pause. Unit tests: T012–T014.

- [X] T012 [P] [US2] Lightning pool sizes (research R4; contracts/special-skills.md "LightningEffectSystem"). **Tests first**, in `tests/unit/systems/LightningEffectSystem.spec.ts`: `new LightningEffectSystem(scene, { beams: 6, halos: 0 })` creates 6 beam sprites and 0 halo images, and `playHalo` returns false. The default constructor still makes `BEAM_POOL_SIZE` / `HALO_POOL_SIZE`. Then change `src/game/systems/LightningEffectSystem.ts`.

- [X] T013 [US2] Charge art (FR-009, FR-010, FR-011, FR-012, FR-013, FR-014, SC-004; research R4, R11; data-model §5 "Void Blink"). Depends on T008 and T012.
  - **Tests first**, in `tests/unit/systems/skills/VoidBlink.spec.ts`:
    - The circle `Graphics` is drawn once at construction in `BLINK_CIRCLE_TINT` and shown at activation. No `tweens.add` or `add.graphics` happens at activation (replace the old aura-tween expectations and give the reason).
    - Its alpha follows `blinkCirclePulseAlpha` and its scale `blinkCircleScale`, with depth 13 above the dome (12.4), the core (12.6) and the bolts (12).
    - The dome width is `BLINK_DOME_WIDTH_PX ×` the circle scale.
    - The core frame is `voidBlast/` + `blinkCoreFrame(share, 10)`: frame 9 at the start and frame 0 by 1,990 ms of raw time (SC-004). Plan review W4: at 2,000 ms the auto-blink hides the core in the same update, so assert at 1,990 ms.
    - A bolt starts every 110 ms of raw time, ending 40 px outside the circle's current radius. It is anchored to a VoidBlink member `BeamAnchor` that writes the Mage's container position, not to the `Player` (plan review W5: the Player's `writeBeamStart` is the staff crystal).
    - With `timeScale` 0.2, the charge still advances by the raw delta (FR-014). With no update (pause), nothing moves.
    - The existing targeting cases still pass.
  - Then change `src/game/systems/skills/VoidBlink.ts`: build the circle, dome, core and its own `LightningEffectSystem` (`{ beams: BLINK_BOLT_POOL_SIZE, halos: 0 }`) once, and step them in `update` on the raw delta.

- [X] T014 [US2] Departure, landing and teardown (FR-015, FR-026, FR-027; US2 AS6, AS7). Depends on T013.
  - **Tests first**, in `tests/unit/systems/skills/VoidBlink.spec.ts`:
    - On a tap or an auto-blink, every charge sprite and bolt hides.
    - The pooled departure flash plays 260 ms at the old position (scale 1 → 1.6, alpha 1 → 0).
    - The landing sprite plays the `BLINK_LANDING_EFFECT` frames forward at 24 fps at the pushed-out landing point, scaled so its source width spans 400 px, then hides.
    - The blast `hitArea` uses that same point (keep the obstacle case).
    - `clear()` during targeting or the landing hides everything and releases the hold and the time scale.
    - No `add.*` or `tweens.add` happens per blink.
    - Plan review W1: the landing art starts before `hitArea`, which is the blink's last damage step. When the `onBossKilled` callback calls `clear()` synchronously, nothing stays visible and the time scale is 1.
  - Then change `src/game/systems/skills/VoidBlink.ts`. Remove the drawn arrival rings and the per-cast `Graphics` and tweens.

**Checkpoint**: US2 complete.

---

## Phase 6: User Story 3 - Arrow Storm throws the bow (Priority: P2)

**Goal**: Throwing clip, held bow hidden, thrown bow (with glow) orbiting 3× in 2.4 s at 70 → 170 → 70 px, 48 outward arrows, return. No basic attacks while the bow is out.

**Independent Test**: activate the Storm in a crowd and watch the throw, orbit, spiral, return and the pause in basic attacks. Unit tests: T015–T017.

- [X] T015 [P] [US3] Basic-attack suppression (FR-021; research R12; contracts/special-skills.md "BasicAttackSystem"). **Tests first**, in `tests/unit/systems/BasicAttackSystem.spec.ts`: with `isSuppressed` returning true, `update` starts no attack and the cooldown fills only up to one attack's worth. When it returns false, the next update attacks at once if the cooldown is full. Plan review W3: a bow shot queued (the strategy's ~80 ms deferred release) just before suppression starts is cancelled (`cancelPending` on the first suppressed update) and never fires. Without `isSuppressed`, nothing changes. Then change `src/game/systems/BasicAttackSystem.ts` (the `BasicAttackContext.isSuppressed?: () => boolean` seam) and `src/game/scenes/RunScene.ts` (`isSuppressed: () => this.specialSkills.isWeaponOut`).

- [X] T016 [US3] Throw, orbit and spiral fire (FR-016, FR-017, FR-018, FR-019, SC-005; research R9; data-model §5 "Arrow Storm"). Depends on T010, T011 and T015.
  - **Tests first**, in `tests/unit/systems/skills/ArrowStorm.spec.ts`. Replace the volley cases and give the reason:
    - `start()` calls `playSkillClip("Throwing", null)`. At 200 ms, the release point is read with `writeWeaponLocalPoint`, then `setWeaponHidden(true)`, the thrown bow shows there, and `isWeaponOut` turns true.
    - The bow reaches the orbit start (70 px) after 150 ms.
    - During the 2,400 ms orbit, its offset equals `stormOrbitOffset` around the hero's current position, so it follows a moving hero. It spins at 4π rad/s.
    - Exactly 48 arrows fire at 50 ms steps (several on one long frame), each at hero + offset(t_k), with the direction equal to the offset's unit vector (SC-005, to 1e-6), speed 400, range 1,600, pierce 2 and look `"arrow"`, with one crit roll per arrow.
    - A `null` from `projectiles.acquire()` skips only that arrow.
    - `fire` gets the same member options object for every arrow (no literal per arrow; Principle V).
    - With no weapon equipped (`writeWeaponLocalPoint` returns false), the bow is released from the hero's centre.
    - After the 200 ms return, the thrown bow hides, `setWeaponHidden(false)` and `isWeaponOut` is false.
    - No `time.delayedCall`, `tweens.add` or `add.*` per cast.
  - Then rewrite `src/game/systems/skills/ArrowStorm.ts`, make `SpecialSkillSystem.isWeaponOut` (added in T004) return the Storm's state, switch to `STORM_ARROW_SPEED`, and delete the volley code, `STORM_SPEED` and the volley constants.

- [X] T017 [US3] Storm teardown (FR-026; US3 AS7). Depends on T016. **Tests first**, in `tests/unit/systems/skills/ArrowStorm.spec.ts` and `tests/unit/game/runSceneDeath.spec.ts`: `clear()` in each phase (throw, fly-out, orbit, return) hides the thrown bow, calls `setWeaponHidden(false)` and `endSkillClip()`, sets `isWeaponOut` false, and fires no further arrow on later updates. A victory or death mid-orbit leaves no thrown bow and fires no arrow after `run:ended`. Then change `src/game/systems/skills/ArrowStorm.ts` as needed.

**Checkpoint**: US3 complete.

---

## Phase 7: User Story 4 - Titan's Cleave jump and earthquake (Priority: P2)

**Goal**: Jump Start → Jump Loop, a 55 px lift with a shrinking shadow, and the damage at the 0.6 s landing. Then the shake, the fading cracks, the dust ring and two spike rings.

**Independent Test**: activate the Cleave in a crowd and watch the jump, the landing timing and the impact. Unit tests: T018–T020.

- [X] T018 [US4] Jump and landing damage (FR-022, FR-003, SC-006; research R10). Depends on T010.
  - **Tests first**, in `tests/unit/systems/skills/TitansCleave.spec.ts`:
    - `start()` calls `playSkillClip("JumpStart", "JumpLoop")` and deals no damage at the tap.
    - `setLift` follows `cleaveJumpHeight`: 55 at 400 ms, 0 at 600.
    - The shadow is shown with `cleaveShadowScale` during the jump only.
    - At 600 ms (±1 frame of 16.7 ms), lift returns to 0, `endSkillClip()` runs and `hitArea` runs once, centred on the hero's position at that frame (move the hero during the jump to prove it).
    - A cooldown is running during the jump, so a second use is rejected (FR-028).
  - Then change `src/game/systems/skills/TitansCleave.ts` (the shadow texture is drawn once at construction).

- [X] T019 [US4] Impact art (FR-023, FR-024, FR-025; research R10; data-model §1 "Titan's Cleave"). Depends on T008 and T018.
  - **Tests first**, in `tests/unit/systems/skills/TitansCleave.spec.ts`:
    - On landing, `cameras.main.shake(250, 0.004)` is called once.
    - The crack sprite (`groundHit/`, depth −72, 440 px wide) steps `crackFrame` and fades with `crackAlpha`, then hides.
    - The dust ring (texture drawn once) grows to `CLEAVE_RADIUS` and fades over 400 ms.
    - 8 inner spikes start at once and 12 outer ones 100 ms later, at `spikeRingPoint`, every other one mirrored, depth 11. Each follows `spikeFrame` and hides after sinking.
    - The drawn orange ring, its tween and the inline `CLEAVE_VFX_DURATION` are gone (replace the old expectation and give the reason).
    - No `add.*`, `make.*` or `tweens.add` per cast.
    - Plan review W1: the impact art starts before `hitArea`, which is the landing's last step. When the `onBossKilled` callback calls `specialSkills.clear()` synchronously (a final-boss kill reaches `handleVictory`), nothing stays visible afterwards.
  - Then change `src/game/systems/skills/TitansCleave.ts`.

- [X] T020 [US4] Cleave teardown (FR-026; US4 AS5). Depends on T019. **Tests first**, in `tests/unit/systems/skills/TitansCleave.spec.ts` and `tests/unit/game/runSceneDeath.spec.ts`: `clear()` during the jump means no damage on later updates, lift 0, `endSkillClip()` and the shadow hidden. During the impact it hides the cracks, ring and spikes. A death mid-jump deals no damage after `run:ended`, and the Died clip plays. Then change `src/game/systems/skills/TitansCleave.ts` as needed.

**Checkpoint**: US4 complete.

---

## Phase 8: Polish & cross-cutting

- [X] T021 No allocation per cast (FR-027, SC-007; research R15). **Tests first**: new `tests/unit/systems/skills/skillAllocation.spec.ts`, with a counting scene stub added to `tests/helpers/phaserStub.ts` (additive). For each hero, build `SpecialSkillSystem`, record the counts of `add.*`, `make.*`, `tweens.add`, `time.delayedCall` and texture-creation calls, then run 100 casts (each cast plus updates until its art ends and the cooldown is ready). Expect zero new calls. Fix any call it finds in the skill classes.

- [X] T022 Cleanup (Principle VI). Remove skill constants, helpers and imports left unused in `src/game/systems/SpecialSkillSystem.ts` and `src/game/systems/skills/*`. Fix comments that still describe volleys, the drawn ring or the aura tween. Confirm `grep -n "delayedCall\|tweens.add\|add.graphics" src/game/systems/skills src/game/systems/SpecialSkillSystem.ts` finds nothing outside constructors. Run all gates.

- [X] T023 Quickstart automated checks: run quickstart.md §2. Check that each SC listed there maps to a passing test, and list them in the report.

- [ ] T024 [USER] Play-test with the user (quickstart.md §3). The user checks the three skills in every look, the run endings mid-skill, and tunes the values in `src/data/specialSkills.config.ts` by eye: core size, bolt rate, dome alpha, spike size, circle colour, and the Explosion_6 landing swap (research R1a; it costs a small task: build entry, frame list, rebuild). Also look at: the hero aura and a basic sword slash during the jump stay at ground level (only `parts` lifts), and the Cleave push is today's one-frame velocity, which may look weak (`Enemy.applyKnockback` gives a real slide). Both are kept as in the spec unless the user asks. The coordinator records the answers; tuning changes become fix tasks.

- [ ] T025 [USER] Device check (SC-008, quickstart.md §4): iPhone 11-class, 3,000 enemies, the dev timing panel. The user reports the average frame time against the build before the feature, any frame over 50 ms at a cast, and any hitch or memory warning at run start (the effects atlas page is likely 2048×2048, about 16 MB of GPU texture, against 4 MB today). A hitch from the 100 damage numbers leads to a fix task (research R6 fallback).

---

## Dependencies & execution order

- **Phase 1 → Phase 2**: T001 first. T002 and T003 are independent ([P]). T004 follows T002 (it reads the config). T003 and T004 both touch `RunScene.ts`, so run them one after the other.
- **Phase 3 (US1)** needs Phase 2. T005 → T006. T007 is independent of both (only `src/data`).
- **Phase 4** needs Phase 2, not US1. T008 and T009 are independent ([P]). T010 needs T009; T011 needs T010.
- **US2** needs T008 and T005 (hit seam). T012 [P] → T013 → T014.
- **US3** needs T005, T010 and T011. T015 [P] → T016 → T017.
- **US4** needs T005, T008 and T010. T018 → T019 → T020.
- US2, US3 and US4 touch different skill files and can go in any order after Phase 4. Batches still run one at a time (coordinator rule).
- **Phase 8** needs all stories. T021 → T022 → T023 → T024 → T025.

## Parallel examples

- Phase 2: T002 (data files) beside T003 (`DamageNumberSystem`).
- Phase 3/4: T007 (`combatBalance.rules.ts`) beside T008 (effects build) beside T009 (hero build).
- Stories: T012 (lightning pools) and T015 (basic-attack seam) are small, independent prep tasks.

## Implementation strategy

1. **MVP = Phases 1–3 (US1)**: stronger skills, crits, bosses and numbers on today's art. It can ship alone.
2. Phase 4 (art and rig), then US4 (Cleave), US3 (Storm) and US2 (Blink) in any order. Each is a visible increment.
3. Phase 8: the allocation proof, cleanup, then the user's play-test and device check.

## Suggested batches (coordinator)

1. T001–T004 · 2. T005–T007 · 3. T008–T011 · 4. T012–T014 · 5. T015–T017 · 6. T018–T020 · 7. T021–T023 · then T024, T025 with the user.

## Phase 9: Convergence

- [X] T026 Add `cleaveImpactEndMs` test cases in `tests/unit/data/specialSkills.rules.spec.ts` where the crack ends last (e.g. `vi.doMock` with `CRACK_FADE_MS: 1500`: `crackFrame(end - 1) >= 0`, `crackFrame(end) === -1`) and where the dust ring ends last (e.g. `DUST_RING_MS: 3000`), and read the frame counts from `GROUND_HIT_FRAME_COUNT` / `EARTH_SPIKE_FRAME_COUNT` instead of literals, per FR-024 / Constitution III (partial)

## Phase 10: Play-test fixes (T024, 2026-11-05)

Source: spec.md "Play-test 2026-11-05", plan.md "Play-test changes". Light path (user, 2026-11-05). The Cleave was accepted as built.

- [X] T027 [US2] Remove the Void Blink charge dome and core (FR-011, FR-012 removed; FR-013 cyan; SC-004). **Tests first**: update `tests/unit/systems/skills/VoidBlink.spec.ts` (no dome image or core sprite is built or shown; the bolts and the circle keep their behaviour and raw-clock tests; the circle is drawn in `BLINK_CIRCLE_TINT`) and the rules spec (drop the `blinkCoreFrame` cases, with the reason). Then remove the dome and core from `src/game/systems/skills/VoidBlink.ts`, `BLINK_DOME_*`/`BLINK_CORE_*` from `src/data/specialSkills.config.ts`, `blinkCoreFrame` from `src/data/specialSkills.rules.ts`, and set `BLINK_CIRCLE_TINT = 0x3fe0ff`. Keep the departure flash and the forward `voidBlast` landing unchanged.
- [X] T028 Drop the `voidDome` effects entry (plan "Play-test changes"). Remove it from `scripts/effect-art/config.ts`, `VOID_DOME_FRAME` and its count from `effectAssets.ts` / `effectArt.config.ts`, the budget test frame list and `src/assets/effects/SOURCES.md`; update the effect specs. Rebuild by hand once: `EFFECT_PACKS_DIR=~/Downloads npm run effect-art:build`, and report the printed atlas size.
- [X] T029 [US3] Fixed 50 px orbit and bow contact damage (FR-018, FR-021a, SC-001, SC-005; plan "Play-test changes"). **Tests first**, in `tests/unit/systems/skills/ArrowStorm.spec.ts` (and `skillHits.spec.ts` for any new seam):
  - The bow stays at 50 px from the hero over the whole orbit; the 48 arrows keep their timing and outward directions.
  - During the orbit, an enemy and a boss within `STORM_BOW_HIT_RADIUS_PX` (35) of the bow take `skillHitDamage(atk, 8, crit, critDamage)`, with a crit roll per hit, a damage number per hit, kills routed as in FR-005, and no knockback.
  - A target standing still next to the hero is hit by the bow exactly once per orbit (3 times per cast), and not during the throw, fly-out or return.
  - A target outside the radius is not hit by the bow.
  - `clear()` mid-orbit: no bow hits afterwards; a new cast starts with empty hit sets.
  - No allocation per cast (the `skillAllocation.spec.ts` archer case stays at zero).
  - `combatBalance.spec.ts`: `expectedSkillHit` for the bow multiplier.
  Then set `STORM_ORBIT_MIN_PX = STORM_ORBIT_MAX_PX = 50`, add `STORM_BOW_DAMAGE_MULT = 8` and `STORM_BOW_HIT_RADIUS_PX = 35` to `src/data/specialSkills.config.ts`, build a `SkillHits` for the archer in `SpecialSkillSystem`, and add the bow hits to `src/game/systems/skills/ArrowStorm.ts`.

## Phase 11: Play-test fixes, round 2 (2026-11-05)

Source: spec.md "Play-test 2026-11-05, round 2", FR-015a; plan.md "Round 2: blink landing shield". Light path.

- [X] T030 Shield art (FR-015a, FR-029, FR-030, FR-031; plan "Round 2"). **Tests first**: the effect build-config, frame-constant and budget specs expect a `manaShield` entry with 12 frames (`manaShield/0` … `/11`). Then add the entry to `scripts/effect-art/config.ts`, the frame constants to `src/data/effectArt.config.ts` / `src/game/effects/effectAssets.ts`, and the pack (CraftPix id 207889, files, scale, licence) to `src/assets/effects/SOURCES.md`. Rebuild by hand once: `EFFECT_PACKS_DIR=~/Downloads npm run effect-art:build`, and report the printed atlas size.
- [X] T031 [US2] Landing shield (FR-015a, FR-026, FR-027). Depends on T030. **Tests first**:
  - `tests/unit/systems/skills/VoidBlink.spec.ts`: a tap blink and an automatic blink each start the shield; `isHeroShielded` is true until `BLINK_SHIELD_MS` of game delta and false after; the shield sprite loops `manaShield/` at 24 fps at the Mage's position (move him), alpha `BLINK_SHIELD_ALPHA` until the last `BLINK_SHIELD_FADE_MS`, then fading to 0 and hidden; `clear()` ends the shield and hides the sprite; a final-boss kill in `hitArea` that calls `clear()` leaves nothing shielded or visible; no new game objects per cast (the `skillAllocation.spec.ts` mage case stays at zero).
  - A RunScene probe: while `specialSkills.isHeroShielded` is true, enemy contact, boss contact and enemy/boss projectile hits deal no damage to the hero (every path that reaches `hurtHero`); they do once it is false.
  Then add the `BLINK_SHIELD_*` values to `src/data/specialSkills.config.ts`, the shield to `src/game/systems/skills/VoidBlink.ts`, `isHeroShielded` to `SpecialSkillSystem`, and the checks to `src/game/scenes/RunScene.ts`.

## Phase 12: Play-test fixes, round 3 (2026-11-05)

- [X] T032 [US2] Draw the landing shield on the ground layer (FR-015a, round 3: it covered the Mage). **Tests first**: in `tests/unit/systems/skills/VoidBlink.spec.ts` (or a config spec), assert `BLINK_SHIELD_DEPTH` is below `OBSTACLE_DEPTH`, `CLEAVE_SHADOW_DEPTH` and every effect depth, and above `OBSTACLE_SHADOW_DEPTH`. Then set `BLINK_SHIELD_DEPTH = -73` in `src/data/specialSkills.config.ts` with its comment updated.

