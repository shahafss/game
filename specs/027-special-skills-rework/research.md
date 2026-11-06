# Research: Special Skills Rework (feature 027)

All unknowns from the Technical Context are resolved here. The measurements were taken on
2026-11-05 from the packs in `~/Downloads` with the project's own `sharp` and WebP settings
(`WEBP_OPTIONS`: quality 90, alphaQuality 100, effort 6), by a scratch script outside the repo.

## R1. Effects art budget: raise it to 512 KB, one atlas

**Decision**: keep one effects atlas and raise its budget from 256 KB (262,144 bytes) to
**512 KB (524,288 bytes)**: `EFFECTS_BUDGET_BYTES` in `scripts/effect-art/config.ts` and
`BUDGET_BYTES` in `tests/unit/effectArt/effectAssetsBudget.spec.ts`. Four new effects:

| Key | Pack (id) | Files | Frames | Build scale | Largest trimmed frame | Measured WebP |
|-----|-----------|-------|--------|-------------|------------------------|---------------|
| `voidBlast` | 840730 | `PNG/Explosion_5/Explosion_1.png` … `Explosion_10.png` | 10 | 0.5 | 318×299 | ~160 KB |
| `voidDome` | 840730 | `PNG/Explosion_6/Explosion_8.png` (the hollow dome) | 1 | 0.3 | 207×118 | ~14 KB |
| `groundHit` | 153715 | `Ground Hit/PNG/Ground Hit_Frame_01.png` … `_08.png` | 8 | 0.35 | ~366×212 | ~60 KB |
| `earthSpike` | 153715 | `Earth Spike/PNG/Earth Spike_Frame_01.png` … `_12.png` | 12 | 0.16 | 89×70 | ~26 KB |

Expected atlas after the feature: about **430 KB** (171 KB today + about 260 KB), so the 512 KB
budget leaves about 80 KB of headroom. The numbers are the sum of the frames encoded one by one;
the packed page usually comes out a little smaller. The page grows from 1024×1024 to
2048×1024 (about 1.45 Mpx of frames), or 2048×2048 if the shelf packer needs it. That stays
within `ATLAS_MAX_SIZE` (2048), so the build keeps one page. Expect 2048×2048 (about 16 MB of
GPU texture, against 4 MB today); T025 watches for a hitch or memory warning at run start.

Scales follow FR-030 ("about their drawn size") where the budget allows:
- `voidBlast` is drawn at the 400 px blast diameter (landing, scale about 1.25 over its 320 px
  source canvas) and at about 110 px as the core. A full-size build (0.65) would cost about
  222 KB. 0.5 is the compromise: the landing burst is magnified by about 1.25×, which a
  fast-fading glow hides.
- `groundHit` is drawn about 440 px wide (the Cleave diameter). 0.42 would match it exactly
  (about 80 KB). 0.35 is magnified about 1.2×. These frames cost mostly alpha (lossless), so a
  lower WebP quality would not help (measured: same size at quality 80).
- `voidDome` and `earthSpike` are built at their drawn size.

If the real build reports more than the budget, the scales are lowered in this order:
`groundHit` 0.35 → 0.3 (about −8 KB), then `voidBlast` 0.5 → 0.45. The build already refuses to
write over budget (exit code 2).

**Rationale**: one atlas keeps one loader key, one budget test and one build output (Principle
VI). A second atlas would add a second set of files, URLs, a second Phaser load and a second
budget test, with no gain: both atlases load at the same moment (run start) and would take the
same GPU memory. The game ships about 0.6 MB of hero art and 0.2 MB of item art today, so
+260 KB is acceptable for a mobile web game.

**Alternatives considered**: a second `skills-atlas` (rejected, see above); a lower WebP quality
only for the new frames (needs a second atlas; does not help the alpha-heavy cracks); a
full-size `voidBlast` build at 0.65 (about 222 KB, total about 500 KB, no headroom).

### R1a. The Explosion_6 landing fallback (FR-015)

**Decision**: the Explosion_6 forward frames are **not** shipped. The landing art is chosen by
the tuning value `BLINK_LANDING_EFFECT` (`"voidBlast"` today) in `src/data/specialSkills.config.ts`,
and the landing code reads its frames by that key. The swap, if Explosion_5 looks bad at the
play-test, is a small config change plus an art rebuild:
1. Add a `voidBlast6` entry (`PNG/Explosion_6/Explosion_1.png` … `Explosion_10.png`, scale 0.4,
   about 103 KB) to `EFFECTS` and its frame list to `effectAssets.ts`.
2. Lower `voidBlast` to scale 0.2 (about 35 KB): only the core uses it then.
3. Set `BLINK_LANDING_EFFECT = "voidBlast6"` and rebuild (`npm run effect-art:build`).

The result is about 410 KB, inside the 512 KB budget. Shipping both now would cost about
100 KB for art that is probably never shown, and Principle VI says unused config and art are
removed.

## R2. Hero art: the Throwing, Jump Start and Jump Loop clips

**Findings** (checked 2026-11-05):
- Every Warrior look (`knight1`–`knight3` and the bare `barbarian`) and every Archer look
  (`archer1`–`archer3` and the bare `archerGuy`) has `Throwing` (400 ms), `Jump Start`
  (200 ms) and `Jump Loop` (200 ms) in its `Animations.scml`.
- The bake's per-character placement check (`bakePlacements`: every part stays fixed in its
  bone) **passes** for all eight characters with the new clips. This was tried with a scratch
  copy of `scripts/hero-art` (Jump Start + Jump Loop for the four Warrior characters; Throwing
  and Run Throwing for the four Archer characters).
- Only the base look's rig gives a hero's animation tables (`bakeHero` reads
  `BASE_LOOK_OF_HERO`). Every other look is drawn by swapping its part images into the same
  bones (`parts.json`). So a clip baked from `knight1` / `archer1` covers every look, and the
  placement check proves that each look's parts sit in those bones in the new clips too.

**Decision**:
- `src/types/heroArt.ts`: `BaseClip = "Idle" | "Walk" | "Run" | "Died" | "IdleBlinking"`
  (today's five), `SkillClip = "Throwing" | "JumpStart" | "JumpLoop"`,
  `HeroClip = BaseClip | SkillClip`. `HeroRigFile.clips` becomes
  `Record<BaseClip, ClipData> & Partial<Record<SkillClip, ClipData>>`. A hero's rig carries only
  its own skill clips.
- `scripts/hero-art/config.ts`: `CLIP_ANIMATIONS` gains `Throwing: { animation: "Throwing",
  loop: false }`, `JumpStart: { animation: "Jump Start", loop: false }`, `JumpLoop: {
  animation: "Jump Loop", loop: true }`. New `SKILL_CLIPS_OF_HERO: Record<HeroId, readonly
  SkillClip[]>` = warrior `["JumpStart", "JumpLoop"]`, archer `["Throwing"]`, mage `[]`. New
  `heroOfCharacter(character)` (knight*/barbarian → warrior, archer*/archerGuy → archer,
  shaman*/magician2 → mage). `clipsOf(character)` appends `SKILL_CLIPS_OF_HERO[heroOfCharacter(character)]`,
  so the placement check covers every look (including the bare Archer Guy and Barbarian).
- `scripts/hero-art/bake.ts` (plan review C1): `bakeHeroTable` bakes a fixed list of five clips
  today (in the bake loop and in the bounds loop) and `validateRig` throws unless `Died` is the
  only non-looping clip. Both change:
  - `bakeHeroTable` bakes `clipsOf(input.baseLook)` in both loops.
  - `validateRig` allows as non-looping only `Died` plus the hero's non-looping skill clips
    (`Throwing`, `JumpStart`); any other non-looping clip is still refused.
  - Bounds: the skill clips count toward `bounds` and `armorBounds`. They play in the run, and
    `armorBounds` sizes the armor glow copy, so the outline must not clip during the throw or
    the jump. `idleBounds` (Idle and Idle Blinking only, the lobby fit) does not change.
  - The 2026-11-05 scratch check covered the placement check only; the full bake (composition
    checks, bounds) is proven by T009's build run.
- `Run Throwing` is **not** baked. The spec allows it only if Throwing looks wrong in motion.
  That is a play-test decision, and adding it later is one more `CLIP_ANIMATIONS` entry.
- The hero-art budget stays at **1 MB**. Today's total is about 0.43 MB. Each new clip adds
  3–7 frames × 9 slots × 8 arrays to two rig JSONs, about +2–3 KB gzipped in all. No raise is
  needed, and the budget test keeps its 8 files.
- `src/assets/heroes/SOURCES.md` names the three new animations.

**Alternatives considered**: bake all three clips for all three heroes, so `clips` stays a full
`Record`. This was rejected: it bakes unused tables (the Mage's) and runs the placement check on
clips no one plays. The Shaman rigs do have the clips, so it would work, but it ships dead data.

## R3. Thrown bow glow (FR-020): yes, by reusing the weapon outline

**Decision**: the thrown bow **shows the same glow**. `Player` builds one extra sprite for the
Archer only, `thrownWeapon` (texture `weaponTextureKey("bow")`, i.e. `dex_bow`), once in its
constructor. The sprite is hidden and added last to the Player container, outside the mirrored
`parts`. `HeroItemGlow` takes it as an optional second weapon target. `apply()` (called only on
a loadout change, never per cast) adds the same Glow filter and pulse tween to it, with
`glowScale = 1 / THROWN_BOW_SCALE`, as it does for the held weapon with `1 / weaponBaseScale`.
`tearDown()` removes both.

**Rationale**: the glow already is a Phaser 4 Glow filter on a sprite (feature 017 R11). A second
filter on a second sprite is a few lines in the class that owns the filters. It is built at
loadout time, so a cast creates nothing (FR-027). A hidden sprite's filter does not render. The
extra cost is one pulse tween per run for an Archer with a +6 bow or higher.

**User decision (Phase B gate, 2026-11-05)**: the Archer throws only a bow, never another
weapon type. For now the thrown bow is always `dex_bow`, whatever he holds (it is the only bow
base). When more bow bases are added, the thrown bow must show the **equipped** bow's art. That
is a later change: set `thrownWeapon`'s texture from the equipped bow on a loadout change, where
the glow is applied. It is not built in this feature.

**Alternatives considered**: moving the held `weaponSprite` out of the rig for the throw
(rejected: the rig mirrors and reorders it every frame); plain art without glow (allowed by the
spec, but not needed since reuse is simple).

## R4. Slow-motion: the Blink charge art runs on the raw delta

**Findings**: `RunScene.update` computes `simDelta = delta × debugSpeed` and
`effectiveDelta = simDelta × specialSkills.timeScale`. Every effect system gets
`effectiveDelta` (`lightning.update(effectiveDelta)`), but `specialSkills.update(simDelta)`
already gets the unslowed play time (it counts the 2 s window today). While the scene is paused,
`update` is not called at all.

**Decision**:
- All three skills' art is stepped inside `SpecialSkillSystem.update(deltaMs)` (called with
  `simDelta`) by skill classes that own their pools. No Phaser tweens or timers are used.
- The Blink charge art (circle, dome, core, bolts) advances with the raw `deltaMs`, so it keeps
  normal speed while the world runs at 0.2× (FR-014) and freezes on pause (no update).
- The charge bolts reuse the lightning art through a **second `LightningEffectSystem`
  instance** owned by the Void Blink, built with a small pool (6 beams, 0 halos; the constructor
  gains an optional `{ beams, halos }` pool size). It is updated from the Blink's update with the
  raw delta. The scene's own lightning instance (basic-attack beams) keeps `effectiveDelta`.
- Everything else (Cleave jump and impact, Storm orbit and firing, Blink departure flash and
  landing) advances with `deltaMs × timeScale`. That equals `simDelta` whenever those play (the
  time scale is only below 1 during Blink targeting, a Mage-only state). So they follow the game
  speed (FR-026).

**Alternatives considered**: a second `lightning.update(simDelta)` call for "charge" beams in
the shared instance (rejected: one instance cannot step two clocks); Phaser tweens with
`timeScale` (rejected: FR-027 forbids creating tweens per cast, and tweens are not tied to the
dev speed).

## R5. Skill structure: three skill classes behind SpecialSkillSystem

**Decision**: `SpecialSkillSystem` keeps the command, the cooldown, the time scale, `disable`
and the public getters. The three skills move into `src/game/systems/skills/`:
`TitansCleave.ts`, `ArrowStorm.ts` and `VoidBlink.ts`, plus `skillHits.ts` (the shared area
hit). Each class:
- builds its pools once in its constructor; only the hero's own skill is built (an Archer run
  builds no Cleave or Blink objects);
- has `start()`, `update(deltaMs)`, `clear()` (hide everything, cancel what is pending; no
  damage or arrows after it) and `destroy()`;
- steps its timeline from accumulated deltas. The maths are pure functions in
  `src/data/specialSkills.rules.ts` (orbit point, arrow schedule, jump height, core frame, spike
  frame, crack alpha, skill damage).

`specialSkills.update(deltaMs)` advances the cooldown, then the active skill. `clear()` (new)
clears all of them and tears the Blink down. It is called where `RunScene` calls
`specialSkills.destroy()` today at victory and death (`handleVictory`, `endRun(died)`) and in
`endRun` for a quit. `destroy()` (shutdown) also destroys the pools.

**Rationale**: the file is 572 lines today and would roughly triple with three art timelines
(Principle VI: focused systems). Pure timeline maths keep the rules unit-testable and portable
(Principle IX).

## R6. Damage numbers: pool of 100, stepped without tweens

**Findings**: `DamageNumberSystem.spawn` calls `scene.tweens.add` for every number. A Cleave in
a crowd would create up to 100 tweens in one frame. That breaks FR-027 / SC-007 ("zero new
tweens") and risks a GC hitch (SC-008).

**Decision**: `POOL_SIZE` 40 → **100** (FR-008). `spawn` no longer creates a tween. Each label
keeps `elapsedMs`, `durationMs`, `startY` and `crit`, and a new `update(deltaMs)` steps its y,
alpha and scale with the same curve as today's `Power2.Out` (1 − (1 − t)³), same distances,
durations and scales. `RunScene` calls `damageNumbers.update(delta)` (the raw frame delta, the
clock today's scene tweens run on) in the main update, in `updateDying` and in
`updateVictoryCollect`. `reset` and `destroy` stay. The look does not change.

**Risk**: 100 `Text.setText` calls in one frame re-render 100 small text canvases. This is
measured at the device check (SC-008, quickstart). If it hitches, the fallback is a per-frame
spawn cap with a small queue, as a follow-up task. It is not built up front.

## R7. Damage and crits

**Decision**: one pure helper, `skillHitDamage(atk, multiplier, crit, critDmg)` =
`max(1, round(atk × multiplier × (crit ? critDmg : 1)))`, the same formula the basic attacks
use (`MeleeCleave`, `HitscanLightning`, `ProjectileAttack`). The multipliers are tuning values:
`CLEAVE_DAMAGE_MULT = 12`, `BLINK_DAMAGE_MULT = 10`, `STORM_DAMAGE_MULT = 4`. The skill
multiplier replaces the weapon's multiplier and is not stacked on it (spec Assumptions).
- Cleave and Blink: `crit = random() < player.critChance`, rolled **per target** inside the hit
  loop.
- Storm: rolled once **per arrow** when it is fired; the projectile carries `crit` and its
  damage, so every pierced target gets the same result (the projectile overlap already does
  that).
- The random source is the run's `skills` stream (already given to the system for the
  auto-blink). That keeps skill rolls apart from the combat stream and seeded by the server's run
  seed (Principle IX). Visual-only randomness (bolt angles, number jitter) uses `Math.random`, as
  the number jitter does today.

**SC-001 check**: `combatBalance.rules.ts` gets an exported
`expectedSkillHit(heroId, power, multiplier)` (the hero's `atk × multiplier × (1 + critChance ×
(critDmg − 1))`). Measured with today's model at `bandGearedPower(10, 15)`:

| Skill | atk | crit factor | Today (old mult, no crit) | New |
|-------|-----|-------------|----------------------------|-----|
| Cleave 12× | 42.7 | 1.11 | 149 | 571 |
| Blink 10× | 81.2 | 2.51 | 325 | 2,037 |
| Storm 4× / arrow | 40.0 | 1.11 | 22 | 178 |

These match the spec's figures (570 vs 150, 2,000 vs 320, 180 vs 22).

## R8. Bosses and knockback

**Decision**: `skillHits.ts` exports `hitArea(input)`. It loops `enemies.all`, then
`bosses.allBosses` (the same `BossDirector` getter `MeleeCleave` uses), keeps the alive targets
whose sprite centre is within the radius, rolls the crit per target, applies the damage, and
calls `onDamageDealt(x, y, damage, crit)` (the scene's `damageNumbers.spawn`). Kills are
collected into two member scratch arrays and handed to `onEnemyKilled` / `onBossKilled` after
the loops (as today). Knockback (`CLEAVE_KNOCKBACK` 500, the current `body.setVelocity` push)
applies only to regular enemies and only when the caller asks (Cleave yes, Blink no). Bosses are
never pushed. `SpecialSkillSystem`'s callbacks grow to `{ onEnemyKilled, onBossKilled,
onDamageDealt }` and it takes a `bosses: { readonly allBosses: readonly Boss[] }` seam.

## R9. Arrow Storm timeline

**Decision** (all tuning values in `specialSkills.config.ts`):
1. **Throw** (`0 … STORM_RELEASE_MS` = 200 ms): `player.playSkillClip("Throwing", null)`. The
   bow is still in the hand. The rig stops holding the weapon arm still during Throwing, so the
   bow follows the throwing hand.
2. **Release** at 200 ms: the hand point is read with `player.writeWeaponLocalPoint(0.5, 0.5, out)`
   (relative to the hero; when it returns false because no weapon is equipped, the hero's centre,
   offset 0, 0, is used).
   Then `player.setWeaponHidden(true)` and the thrown bow shows at that point. From here until
   the bow is back, `isWeaponOut` is true and basic attacks are suppressed (R12).
3. **Fly out** (`STORM_FLY_OUT_MS` = 150 ms): the bow moves from the hand point to the orbit
   start (radius 70 px, at the facing's side).
4. **Orbit** (`STORM_ORBIT_MS` = 2,400 ms, `STORM_ORBITS` = 3): a pure function gives the offset
   from the hero, `radius(t) = 70 + 100 × sin(π t / 2400)` (70 → 170 → 70) and
   `angle(t) = start + direction × 2π × 3 × t / 2400`. The bow is placed at hero + offset
   every frame, so the orbit stays centred on the moving hero. It spins at
   `STORM_SPIN_RAD_PER_S` = 4π.
5. **Firing**: 48 arrows (`STORM_ARROWS_PER_ORBIT` 16 × 3) at even times
   `t_k = k × 2400 / 48 = 50k ms` (k = 0 … 47). Each update fires every arrow with
   `t_k ≤` the current orbit time that has not fired yet (`stormArrowsDue`), so arrow 0 fires on
   the first orbit update and a slow frame fires several. Each arrow starts at
   hero + offset(t_k), straight outward (the offset's unit vector), with
   `STORM_ARROW_SPEED` 400 px/s, `STORM_RANGE_MS` 1,600, pierce 2, look `"arrow"`, damage
   `skillHitDamage(atk, 4, crit, critDmg)`. No free projectile → that arrow is skipped. The fire
   options are one member scratch object refilled per arrow (Principle V).
6. **Return** (`STORM_RETURN_MS` = 200 ms): the bow flies from its last orbit offset to the
   hand point. At the end it hides, `setWeaponHidden(false)`, and `isWeaponOut` turns false.

Total ≈ 2.95 s, "about 3 s" (spec Clarifications). The 5 s cooldown starts on activation.

## R10. Titan's Cleave timeline

**Decision**:
- **Jump** (`CLEAVE_JUMP_MS` = 600): `player.playSkillClip("JumpStart", "JumpLoop")`. The rig
  plays Jump Start (200 ms), then loops Jump Loop. The lift is
  `jumpHeight(t)` = 55 × sin(π/2 × t / 400) while rising (0–400 ms, ease-out) and
  55 × (1 − ((t − 400) / 200)²) while falling (400–600 ms, ease-in), written with
  `player.setLift(px)`. That moves only the rig's `parts` container up, never the physics
  container, so the hit areas do not move. A pooled shadow ellipse (texture drawn once at
  construction) sits at the hero's feet, scaled `1 − 0.5 × h / 55`. It is shown only during the
  jump: the hero has no shadow today. The hero keeps moving and attacking (the spec does not stop
  him).
- **Landing** at 600 ms: `setLift(0)`, `endSkillClip()`, shadow hidden, then the impact art
  starts (below). `hitArea(centre = hero position now, radius 220, mult 12, knockback 500)` is the
  **last** step of the landing. A boss kill inside it can reach `handleVictory` →
  `specialSkills.clear()` synchronously (`StageDirector.notifyBossKilled`), and `clear()` must
  then find every sprite already started, so it can hide it (plan review W1). Nothing is dealt
  at the tap (SC-006).
- **Impact art** (all from pools):
  - `cameras.main.shake(CLEAVE_SHAKE_MS 250, CLEAVE_SHAKE_INTENSITY 0.004)`. That is about 3 px
    on a 390×844 view, and it moves only the camera view, not the world.
  - Cracks: one sprite of `groundHit` at the impact, depth `CRACK_DEPTH` −72 (above the obstacle
    shadows at −75, below the obstacles at −70 and the actors). 8 frames at 24 fps, hold 200 ms,
    alpha fade over 500 ms. Drawn `CRACK_WIDTH_PX` 440 wide.
  - Dust ring: one image of a ring texture drawn once at construction (like the lightning
    halo), depth 5. Its scale grows from 0.2 to 1 of `CLEAVE_RADIUS` over 400 ms while alpha
    goes 0.6 → 0.
  - Spikes: 20 pooled sprites (`SPIKE_INNER_COUNT` 8 at 110 px, `SPIKE_OUTER_COUNT` 12 at
    190 px, the outer ring offset by half a step and delayed `SPIKE_OUTER_DELAY_MS` 100).
    `SPIKE_WIDTH_PX` 70, every other spike mirrored, depth 11 (above the enemies, spec
    Assumptions). Each spike plays rise frames 0→11 at 30 fps, holds 250 ms, sinks 11→0 at
    40 fps, then hides. `spikeFrame(elapsedMs, frameCount)` is pure (−1 = hidden).
- The old drawn orange ring and its per-cast `Graphics` + tween are removed (FR-025).
- One cast at a time: the art lasts about 1.3 s, well under the 5 s cooldown, so each pool holds
  exactly one cast. A cast that finds a pool entry still busy (impossible at 5 s, possible with
  a large cooldown reduction) restarts the entry.

## R11. Void Blink charge, departure and landing

**Decision** (the targeting rules, auto-blink, obstacle push-out and cooldown hold are moved
unchanged into `VoidBlink.ts`):
- **Circle**: today's `Graphics` ring is drawn **once** at construction (colour
  `BLINK_CIRCLE_TINT`, purple `0xa560ff`, FR-013) and shown or hidden per cast. Today's pulse
  tween (alpha 0.35 ↔ 1, 480 ms yoyo) becomes `alpha = 0.35 + 0.65 × (0.5 − 0.5 cos(2π t /
  960))` from the raw targeting time. The scale rule is unchanged (1 → 0.25). Depth 13.
- **Dome**: one image of `voidDome/0`, alpha `BLINK_DOME_ALPHA` 0.35, depth 12.4, width
  `BLINK_DOME_WIDTH_PX` 150 × the circle's current scale, origin `(0.5, BLINK_DOME_ORIGIN_Y
  0.7)` so the dome's base sits at the Mage's feet.
- **Core**: one sprite of the `voidBlast` frames, depth 12.6, `BLINK_CORE_SIZE_PX` 110. The
  frame index is `blinkCoreFrame(share, frameCount)` = `frameCount − 1 − min(frameCount − 1,
  floor(share × frameCount))`, i.e. `9 − min(9, floor(share × 10))`: frame 9 (scattered
  sparks) at the start, frame 0 (the gathered point) when the window ends (SC-004). The landing
  then plays the same frames forward from that point, so the charge and the blast read as one
  motion.
- **Bolts**: every `BLINK_BOLT_INTERVAL_MS` 110 of raw time, one beam from the Mage, anchored to
  a VoidBlink member `BeamAnchor` whose `writeBeamStart` writes the Mage's container position.
  It is never the `Player` itself, whose `writeBeamStart` is the staff crystal (plan review W5).
  So the beam follows his slow drift, to a point `BLINK_BOLT_OUTSIDE_PX` 40 beyond the circle's current
  radius, at a random angle. Each beam lasts 200 ms, so 2–3 show at once (FR-010: brief, a few at
  a time). Drawn at depth 12, under the dome, the core and the circle.
- **Blink**: in this order: hide the charge art, play the departure flash, teleport, start the
  landing art, then `hitArea` **last** (as the Cleave, plan review W1), then `tearDown`. A
  final-boss kill inside `hitArea` calls `clear()`, which hides the landing art it just started.
  `clear` hides the circle, dome, core and every bolt. The departure flash (today's
  drawn ring, now one `Graphics` drawn once) plays for 260 ms (scale 1 → 1.6, alpha 1 → 0). The
  landing sprite plays `BLINK_LANDING_EFFECT` frames forward at `BLINK_LANDING_FPS` 24 at the
  (pushed-out) landing point, scaled so its source canvas spans `2 × BLINK_BLAST_RADIUS` (400 px),
  depth 12. Today's drawn arrival rings are replaced by it.
- Teardown (`clear`, `destroy`, the hero's death, the run's end) hides everything; nothing is
  left on screen (US2 AS7).

## R12. No basic attacks while the bow is out (FR-021)

**Decision**: `BasicAttackContext` gains an optional `isSuppressed?: () => boolean`. RunScene
passes `() => this.specialSkills.isWeaponOut`. While it returns true, `BasicAttackSystem.update`
only lets its cooldown fill (capped at one attack's worth, as today's carry-over cap) and starts
no attack. On the first update where it turns true, it calls `cancelPending()`. The bow strategy
queues each shot about 80 ms ahead (`ProjectileAttack`), and a shot queued just before the
release would otherwise fire while the bow is out, from the hero's centre (plan review W3). When the bow is back, the first attack fires as soon as the cooldown is full. The
hero's movement is untouched (the rig plays Throwing over the locomotion clip, and its facing
still follows the movement).

## R13. HeroRig and Player additions

**Decision** (contract: [contracts/hero-rig.md](./contracts/hero-rig.md)):
- `HeroRig.playSkillClip(first: SkillClip, then: SkillClip | null)`: plays `first` from frame 0.
  When a non-looping `first` ends, it plays `then`, or goes back to the locomotion/Idle clip if
  `then` is null. While a skill clip plays, `setMovement` updates the facing and remembers the
  locomotion clip, but does not switch clips. `endSkillClip()` returns to locomotion/Idle.
  `playDied` ends any skill clip. A hero whose rig file lacks the clip (a stale build) logs once
  in dev and keeps locomotion (no throw).
- `SKILL_CLIP_HOLDS_WEAPON_ARM: Record<SkillClip, boolean>` (in `src/data/heroArt.config.ts`):
  Throwing `false` (the clip's own arm motion carries the bow), Jump Start / Jump Loop `true`
  (the sword stays in the still hand pose).
- `HeroRig.setWeaponHidden(hidden)`: `writeWeapon` hides the weapon sprite (its glow filter
  hides with it); `writeWeaponPoint` returns false while hidden.
- `HeroRig.setLift(px)`: `parts.y = −px`.
- `Player` forwards these and exposes `thrownWeapon: Phaser.GameObjects.Sprite | null` (R3).

## R14. Run end, death, restart (FR-026)

**Decision**: `SpecialSkillSystem.clear()` calls each skill's `clear()`:
- Cleave: cancels a pending landing (no damage), `setLift(0)`, `endSkillClip()`, hides the
  shadow, cracks, ring and spikes.
- Storm: stops firing, hides the thrown bow, `setWeaponHidden(false)`, `endSkillClip()`,
  `isWeaponOut = false`.
- Blink: today's `tearDownBlink` (time scale 1, cooldown hold released, pointer handler off) and
  hides the charge, flash and landing art.

`disable()` keeps rejecting commands. RunScene calls `specialSkills.clear()` in `handleVictory`
and in `endRun` (all endings; `died` already had `destroy()` there) before `playDied`.
`shutdown()` calls `destroy()`. Nothing schedules work outside `update` (no `delayedCall`, no
tweens), so nothing can fire after the run ends. The `delayedCall` volleys of today are removed.

## R15. Allocation and SC-007

**Decision**: the pools are built in the skill constructors (inside `RunScene.create`, through
`SpecialSkillSystem`). A cast and its updates only set positions, frames, alpha, scale and
visibility. Kill lists are member arrays reset with `length = 0`. A unit test runs 100 casts of
each skill through a counting scene stub (`add.*`, `make.*`, `tweens.add`, `time.delayedCall`,
`textures.*`) and expects zero calls after construction (SC-007). The damage numbers are
covered by R6. `cameras.main.shake` reuses the camera's one shake effect and creates no game
object.

## R16. Performance (SC-008)

The new per-frame work is small: one bow and up to 48 arrows (already pooled projectiles), up to
6 bolts, 20 spikes, and up to 100 numbers. The area hits are one O(enemies + bosses) loop at
the landing, the same as today. SC-008 (iPhone 11, 3,000 enemies, average frame time within 5%,
no frame over 50 ms caused by a skill) is checked by hand at the device test with the dev timing
panel (`DevTimings`), as in features 018–023; see [quickstart.md](./quickstart.md). R6 names the
one known risk.
