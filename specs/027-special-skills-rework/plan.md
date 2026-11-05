# Implementation Plan: Special Skills Rework (Void Blink, Arrow Storm, Titan's Cleave)

**Branch**: `027-special-skills-rework` (created by the user) | **Date**: 2026-11-05 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/027-special-skills-rework/spec.md`

## Summary

The three hero special skills get stronger damage that can crit, hit bosses, and show a damage
number on every hit. They also get new art cut from the CraftPix packs. Damage is
`skillHitDamage(atk, mult, crit, critDmg)` (pure, `src/data/specialSkills.rules.ts`) with
Cleave 12×, Blink 10× and Storm 4× per arrow. The crit is rolled per target (per arrow for the
Storm) from the run's `skills` stream. A shared area hit (`skillHits.ts`) covers
`enemies.all` and `BossDirector.allBosses`, pushes only regular enemies, and reports every hit to
`damageNumbers.spawn`. That pool grows to 100 labels and is stepped in `update` without tweens.

`SpecialSkillSystem` keeps the command, cooldown, time scale and getters. Each skill moves into
its own class under `src/game/systems/skills/`, which owns fixed pools built once and steps a pure
timeline in `update`, with no tweens or timers:

- **Titan's Cleave**: the Jump Start and Jump Loop clips, a 55 px lift of the rig with a
  shrinking shadow, and the damage at the 600 ms landing. Then a screen shake, Ground Hit cracks
  that fade, a dust ring, and two rings of Earth Spikes that rise and sink.
- **Arrow Storm**: the Throwing clip, then the held bow hides and a thrown `dex_bow` (with its
  item glow) orbits 3 times in 2.4 s at 70 → 170 → 70 px. It fires 48 arrows straight outward,
  then flies back. Basic attacks are suppressed while the bow is out.
- **Void Blink**: today's targeting, plus a dome (Explosion_6 frame), a reversed Explosion_5
  core and lightning bolts from a second, small `LightningEffectSystem`. All of it runs on the
  raw delta, under the purple circle, which is drawn once now. The landing plays Explosion_5
  forward.

Art: the effects build gets four entries (`voidBlast`, `voidDome`, `groundHit`, `earthSpike`).
The effects budget goes from 256 KB to **512 KB**, one atlas, about 430 KB expected (research R1).
The hero-art build gets the `Throwing`, `JumpStart` and `JumpLoop` clips for the Archer and
Warrior looks; the 1 MB hero budget is unchanged (R2). No Vue, bridge, server or player-state
change. Details: [research.md](./research.md).

## Technical Context

**Language/Version**: TypeScript ~6.0 (strict), Node 22 (type stripping for the build scripts)

**Primary Dependencies**: Phaser 4.0.0 (WebGL, Arcade physics, Glow filter), Vite 8; `sharp`
(existing dev dependency, builds only). No new dependency.

**Storage**: Generated art committed under `src/assets/effects/` and `src/assets/heroes/`; no
save, server or player-state change

**Testing**: Vitest + happy-dom (`tests/helpers/phaserStub`, the existing
`SpecialSkillSystem.spec.ts`, RunScene prototype probes such as `runSceneDeath.spec.ts`); the
Cypress suite is unchanged

**Target Platform**: Mobile web and Capacitor (iPhone 11 floor), desktop web

**Project Type**: Web game client (Vue + Phaser). `src/data` changes reach the server through
`sync-shared.mjs`, so tasks that touch `src/data` also run `npm run verify:server`.

**Performance Goals**: with 3,000 enemies, the average frame time during a cast stays within 5% of
the build before the feature, and no frame goes over 50 ms because of a skill (SC-008). 100 casts
of each skill create zero game objects, tweens or textures after `create()` (SC-007).

**Constraints**: effects assets ≤ 512 KB (WebP + gzipped JSON), one atlas page ≤ 2048 px; hero
assets ≤ 1 MB; raw packs never in the repo; cooldowns stay 5 s (FR-006); the Blink targeting
rules stay as today (FR-009); basic-attack and enemy balance and the weapon cards are untouched

**Scale/Scope**: 4 new effects (31 frames), 3 new hero clips; about 7 new and 20 changed
source/test files

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-checked after Phase 1 design: PASS.*

| Principle | Check | Status |
|-----------|-------|--------|
| I. Bridge-Only Boundary | Phaser-only change; no bridge event added or changed (`run:special-cooldown` and `cmd:use-special-skill` unchanged). The new `src/data/specialSkills.config.ts` and `specialSkills.rules.ts` are pure numbers and maths (no Phaser/Vue/DOM), as is the `combatBalance.rules.ts` addition. | PASS |
| II. Server-Owned Player State | No player state touched; kills and drops go through the existing run handlers. | PASS |
| III. Test-First | Every task starts with a failing Vitest spec. The existing `SpecialSkillSystem.spec.ts` cases that encode the old behaviour (3 volleys of 12, `crit: false`, 0.55×, `delayedCall`, aura tween, per-cast `Graphics`) are rewritten in the task that changes the behaviour, with the reason stated. The Blink targeting cases (2 s limit, auto-blink, aim state, obstacles, disable) are kept and must still pass. Gates per task (`verify:server` for `src/data`). | PASS |
| IV. Strict TS & Style | No `any`; descriptive names; no semicolons; `import type`; English comments. | PASS |
| V. Mobile-First Performance | All skill art in fixed pools built once (R5, R15); stepped from `update`, with no per-cast tweens, timers or `Graphics`. The damage numbers stop creating a tween per hit (R6). Area hits use member scratch arrays. Only the hero's own skill builds its pools. | PASS |
| VI. Simplicity & Small Systems | Three focused skill classes plus one hit helper under `src/game/systems/skills/`, instead of a 1,500-line `SpecialSkillSystem` (R5). One atlas, not two (R1). No generic effect-pool layer. The second `LightningEffectSystem` instance reuses the existing class, with one optional pool-size argument. Removed: the volley `delayedCall`s, the drawn Cleave ring, the drawn arrival rings, the aura tween and the old skill constants. | PASS |
| VII. Security | No secrets; the packs stay outside the repo. | PASS |
| VIII. Fair Economy | Kill rewards unchanged (FR-005); no currency or drop change. | PASS |
| IX. Portable Run Logic | The new rules (damage formula, crit per target, area membership, the Storm's orbit, arrow times and directions, the Cleave's landing time) are pure in `src/data/specialSkills.rules.ts`. The skills' old inline constants move to `src/data/specialSkills.config.ts`. Crits come from the seeded `skills` stream. | PASS |

## Project Structure

### Documentation (this feature)

```text
specs/027-special-skills-rework/
├── plan.md
├── research.md                 # R1–R16
├── data-model.md               # tuning values, timelines, pools, states
├── quickstart.md               # validation + play-test + device check
├── contracts/
│   ├── special-skills.md       # SpecialSkillSystem, skill classes, skillHits, RunScene wiring
│   ├── hero-rig.md             # skill clips, weapon hide, lift, thrown bow + glow
│   └── art-builds.md           # effects entries + budget, hero clips, SOURCES files
├── checklists/requirements.md
└── tasks.md                    # /speckit-tasks
```

### Source Code (repository root)

```text
scripts/
├── effect-art/config.ts                    # CHANGED: 4 EFFECTS entries, budget 512 KB
└── hero-art/config.ts                      # CHANGED: CLIP_ANIMATIONS + SKILL_CLIPS_OF_HERO, heroOfCharacter, clipsOf

src/
├── assets/effects/                         # REGENERATED: effects-atlas.webp|json; SOURCES.md CHANGED
├── assets/heroes/                          # REGENERATED: warrior/archer.rig.json (+ any rewritten outputs); SOURCES.md CHANGED
├── types/heroArt.ts                        # CHANGED: BaseClip, SkillClip, HeroClip, clips type
├── data/
│   ├── specialSkills.config.ts             # NEW: all skill tuning values
│   ├── specialSkills.rules.ts              # NEW: pure damage + timeline maths
│   ├── combatBalance.rules.ts              # CHANGED: expectedSkillHit (SC-001)
│   ├── effectArt.config.ts                 # CHANGED: new frame counts
│   └── heroArt.config.ts                   # CHANGED: SKILL_CLIP_HOLDS_WEAPON_ARM
├── game/
│   ├── effects/effectAssets.ts             # CHANGED: VOID_BLAST_FRAMES, VOID_DOME_FRAME, GROUND_HIT_FRAMES, EARTH_SPIKE_FRAMES
│   ├── entities/Player.ts                  # CHANGED: skill clip, weapon hide, lift, thrownWeapon
│   ├── entities/player/HeroRig.ts          # CHANGED: playSkillClip/endSkillClip, setWeaponHidden, setLift
│   ├── entities/player/HeroItemGlow.ts     # CHANGED: optional second weapon target
│   ├── systems/SpecialSkillSystem.ts       # CHANGED: orchestrator only; clear(); isWeaponOut
│   ├── systems/skills/skillHits.ts         # NEW: hitArea (enemies + bosses, crit per target)
│   ├── systems/skills/TitansCleave.ts      # NEW
│   ├── systems/skills/ArrowStorm.ts        # NEW
│   ├── systems/skills/VoidBlink.ts         # NEW (targeting moved from SpecialSkillSystem)
│   ├── systems/LightningEffectSystem.ts    # CHANGED: optional pool sizes
│   ├── systems/DamageNumberSystem.ts       # CHANGED: 100 labels, update-driven
│   ├── systems/BasicAttackSystem.ts        # CHANGED: isSuppressed seam
│   └── scenes/RunScene.ts                  # CHANGED: wiring, damageNumbers.update, clear() at run end

tests/
├── helpers/phaserStub.ts                   # CHANGED (additive): counting scene stub, player stub skill methods
└── unit/
    ├── data/specialSkills.rules.spec.ts    # NEW
    ├── data/combatBalance.spec.ts          # EXTENDED (SC-001)
    ├── systems/SpecialSkillSystem.spec.ts  # REWRITTEN in parts (see Constitution III)
    ├── systems/skills/*.spec.ts            # NEW: skillHits, TitansCleave, ArrowStorm, VoidBlink, allocation (SC-007)
    ├── systems/DamageNumberSystem.spec.ts  # NEW
    ├── systems/LightningEffectSystem.spec.ts, systems/BasicAttackSystem.spec.ts # EXTENDED
    ├── game/heroRig.spec.ts, game/playerHero.spec.ts, game/playerGlow.spec.ts # EXTENDED
    ├── game/runSceneDeath.spec.ts (+ RunScene probes) # EXTENDED (clear at run end, numbers tick)
    ├── game/effectAssets.spec.ts, data/effectArtConfig.spec.ts # EXTENDED
    ├── effectArt/buildConfig.spec.ts, effectArt/effectAssetsBudget.spec.ts # CHANGED (entries, 512 KB)
    └── heroArt/buildConfig.spec.ts, heroArt/bake.spec.ts, heroArt/heroAssetsBudget.spec.ts # EXTENDED
```

Spec names in `tests/unit/game/` follow the files that exist. The implementer extends the
existing spec for a file where there is one and creates a new one where there is none.

**Structure Decision**: the existing single client layout. The art reuses the effects folders of
features 018/019/023 and the hero-art build of 017. The skills get one new folder,
`src/game/systems/skills/`, beside `attacks/`.

## Phases

- **Phase 0 (research.md)**: R1–R16, no open unknowns.
- **Phase 1 (design)**: [data-model.md](./data-model.md), [contracts/](./contracts/),
  [quickstart.md](./quickstart.md).
- **Implementation order** (for tasks):
  1. Pure rules and config: `specialSkills.config.ts`, `specialSkills.rules.ts`,
     `expectedSkillHit` (SC-001).
  2. Damage numbers: 100 labels, update-driven, RunScene ticks (R6).
  3. US1 (damage, crits, bosses, numbers) on today's art: `skillHits.ts`, the new callbacks and
     bosses seam, then Cleave and Blink through `hitArea` and Storm arrows at 4× with a per-arrow
     crit. This is the MVP and ships alone.
  4. Art builds: effects entries and budget (R1); hero clips (R2). The packs are needed for this,
     by hand.
  5. Rig and Player: skill clips, weapon hide, lift, thrown bow and glow (R3, R13).
  6. Skill classes and art: TitansCleave (US4), ArrowStorm (US3, with basic-attack suppression),
     VoidBlink (US2, second lightning instance, raw clock). Each is independent after step 5.
  7. Teardown and allocation: `clear()` at run end, SC-007 test, RunScene wiring.
  8. Play-test with the user (tuning by eye) and the device check (SC-008).

## Decisions the user asked the plan to state

| Topic | Decision | Where |
|-------|----------|-------|
| Effects art budget | Raise to **512 KB**, one atlas; about 430 KB expected (+260 KB). The Explosion_6 landing fallback is not shipped; the swap is a config change plus a rebuild, and it fits the budget. | R1, R1a |
| Hero clips | `Throwing` (Archer) and `JumpStart` + `JumpLoop` (Warrior) baked from the base looks. The placement check passes for every look, including the bare Archer Guy and Barbarian (checked). Hero budget stays at 1 MB (+2–3 KB). | R2 |
| Thrown bow glow | **Yes**: the thrown bow sprite is a second target of `HeroItemGlow`, built on a loadout change, not per cast. | R3 |
| Slow-motion | The charge art runs on the raw delta `specialSkills.update` already gets, through a second, small `LightningEffectSystem` instance; everything else uses delta × time scale. | R4 |

## Play-test changes (T024, 2026-11-05)

Recorded in spec.md "Play-test 2026-11-05" and FR-011/012/013/018/021a, SC-004/005. Light path:
fix tasks T027–T029 in tasks.md, no new plan-review round.

- **Void Blink charge**: the dome image and the core sprite go, with their config
  (`BLINK_DOME_*`, `BLINK_CORE_*`), the `blinkCoreFrame` rule and its tests. The `voidDome` entry
  leaves the effects build (and `VOID_DOME_FRAME`); the atlas is rebuilt by hand. `voidBlast`
  stays (the landing uses it). The bolts and the circle stay as built; `BLINK_CIRCLE_TINT` becomes
  cyan (`0x3fe0ff`, a tuning value).
- **Arrow Storm orbit**: `STORM_ORBIT_MIN_PX` = `STORM_ORBIT_MAX_PX` = 50, so the existing
  `stormOrbitOffset` gives a fixed radius. The arrow timing and directions are unchanged.
- **Bow contact damage (FR-021a)**: the Archer's `SpecialSkillSystem` also builds a `SkillHits`.
  In each orbit update, `ArrowStorm` hits the enemies and bosses within `STORM_BOW_HIT_RADIUS_PX`
  (35, tuning) of the bow's world position at `STORM_BOW_DAMAGE_MULT` (8) × atk, one crit roll
  per hit, a damage number per hit, kills as in FR-005, no knockback. Each target is hit at
  most once per orbit: `ArrowStorm` keeps member sets of the targets it hit this orbit, cleared
  when the orbit index changes and in `clear()`. `SkillHits` gains an optional skip predicate
  (or an equivalent seam) so it does not hit those again; no allocation per cast or frame. On a
  long step, the bow is checked at its position at the end of the step (sweeping is not needed at
  this radius). `expectedSkillHit` covers the new multiplier in the SC-001 test.

### Round 2: blink landing shield (FR-015a)

- **Art**: a `manaShield` entry in `scripts/effect-art/config.ts` from
  `craftpix-net-207889-magic-buff-effects-pack-for-top-down-games/Mana Recovery/PNG`, frames
  `Mana Recovery_Frame_01.png` … `_12.png` (640×800 source), built at about its drawn size (scale
  about 0.2, so about 128×160). Frame constants in `effectArt.config.ts` / `effectAssets.ts`,
  `SOURCES.md` entry with the licence, budget test frame list. Rebuilt by hand once; stays within
  the 512 KB budget.
- **Logic**: `VoidBlink` starts a shield of `BLINK_SHIELD_MS` (2,000) at every landing, after the
  landing sprite and before `hitArea` (so a final-boss kill that calls `clear()` also ends it). It
  counts down on the game delta (the time scale is 1 then), and `SpecialSkillSystem` exposes
  `isHeroShielded`. `clear()` ends it. Every hero-damage path in `RunScene` (the places that check
  `debugInvulnerable`, and any other path that reaches `hurtHero`) also returns early while
  `specialSkills.isHeroShielded`.
- **Art in play**: one pooled sprite built in the `VoidBlink` constructor, looping the 12 frames at
  `BLINK_SHIELD_FPS` (24), drawn at the Mage's container position each update with
  `BLINK_SHIELD_WIDTH_PX` (130), `BLINK_SHIELD_ORIGIN_Y` (0.72, the rune circle at his feet),
  `BLINK_SHIELD_ALPHA` (0.85) and `BLINK_SHIELD_DEPTH` (−73 since play-test round 3: on the ground layer, just under the cracks at −72 and the obstacles at −70, above the obstacle shadows at −75 and the props at −90), then fading to 0 over
  the last `BLINK_SHIELD_FADE_MS` (300). All tuning values in `specialSkills.config.ts`.

## Complexity Tracking

No constitution violations. The one structural addition (the `skills/` folder with three
classes) is justified in R5 and listed under Principle VI.
