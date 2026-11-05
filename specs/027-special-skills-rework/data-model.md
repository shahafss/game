# Data Model: Special Skills Rework (feature 027)

There is no persisted data. The entities are tuning values (pure, `src/data/`), pure timeline
functions, and in-run pooled objects with small state machines. All numbers below are starting
values, tuned by eye at the play-test with the user unless the spec fixes them (marked
**spec**).

## 1. Tuning values: `src/data/specialSkills.config.ts` (NEW, pure)

The constants at the top of today's `SpecialSkillSystem.ts` move here, and the old ones that no
longer apply are deleted (`STORM_ARROWS_PER_VOLLEY`, `STORM_VOLLEYS`, `STORM_VOLLEY_DELAY_MS`,
`CLEAVE_VFX_DURATION`).

### Damage profile (FR-001 – FR-004)

| Name | Value | Note |
|------|-------|------|
| `CLEAVE_DAMAGE_MULT` | 12 | **spec**, tuning value (was 3.5) |
| `BLINK_DAMAGE_MULT` | 10 | **spec**, tuning value (was 4.0) |
| `STORM_DAMAGE_MULT` | 4 | **spec**, per arrow, tuning value (was 0.55) |
| `CLEAVE_RADIUS` | 220 | **spec**, unchanged |
| `BLINK_BLAST_RADIUS` | 200 | **spec**, unchanged |
| `CLEAVE_KNOCKBACK` | 500 | unchanged; regular enemies only |

### Void Blink (FR-009 – FR-015)

| Name | Value | Note |
|------|-------|------|
| `BLINK_TIME_SCALE` | 0.2 | **spec**, unchanged |
| `BLINK_TARGETING_LIMIT_MS` | 2,000 | **spec**, unchanged |
| `BLINK_AUTO_MIN_DISTANCE`, `BLINK_AUTO_VIEW_MARGIN`, `WORLD_CLAMP` | 200, 24, 1,450 | unchanged |
| `BLINK_AURA_RADIUS`, `BLINK_AURA_MIN_SCALE` | 52, 0.25 | unchanged |
| `BLINK_CIRCLE_TINT` | `0x3fe0ff` | **spec**: cyan since the play-test (FR-013); was purple `0xa560ff` |
| `BLINK_CIRCLE_PULSE_MS` | 960 | one full pulse (today's 480 ms yoyo) |
| `BLINK_CIRCLE_DEPTH` | 13 | above all charge art |
| `BLINK_BOLT_INTERVAL_MS` | 110 | raw time between bolts |
| `BLINK_BOLT_OUTSIDE_PX` | 40 | beyond the circle's current radius |
| `BLINK_BOLT_POOL_SIZE` | 6 | beams of the charge lightning instance (0 halos) |
| `BLINK_DEPARTURE_MS` | 260 | today's flash |
| `BLINK_LANDING_EFFECT` | `"voidBlast"` | the swap key (research R1a) |
| `BLINK_LANDING_FPS` | 24 | 10 frames ≈ 417 ms |
| `BLINK_LANDING_DEPTH` | 12 | |

### Arrow Storm (FR-016 – FR-021)

| Name | Value | Note |
|------|-------|------|
| `STORM_RELEASE_MS` | 200 | release moment in the 400 ms Throwing clip |
| `STORM_FLY_OUT_MS` | 150 | hand → orbit start |
| `STORM_ORBIT_MS` | 2,400 | **spec** |
| `STORM_ORBITS` | 3 | **spec** |
| `STORM_ORBIT_MIN_PX`, `STORM_ORBIT_MAX_PX` | 50, 50 | **spec**: fixed 50 px since the play-test (was 70, 170) |
| `STORM_BOW_DAMAGE_MULT` | 8 | **spec** FR-021a: × atk per bow hit |
| `STORM_BOW_HIT_RADIUS_PX` | 35 | bow contact radius around the bow's centre (tuning) |
| `STORM_ORBIT_DIRECTION` | 1 | 1 = clockwise on screen (y down), −1 = counter-clockwise |
| `STORM_ARROWS_PER_ORBIT` | 16 | **spec** (48 in all) |
| `STORM_ARROW_SPEED` | 400 | px/s, slower than the basic arrow's 540 (**spec**: slower) |
| `STORM_RANGE_MS` | 1,600 | unchanged |
| `STORM_PIERCE` | 2 | **spec** |
| `STORM_RETURN_MS` | 200 | orbit end → hand |
| `STORM_SPIN_RAD_PER_S` | 4π | the thrown bow's spin |
| `THROWN_BOW_HEIGHT_PX` | 42 | as the held bow (`WEAPON_ART.bow.heightPx`) |
| `THROWN_BOW_DEPTH` | — | inside the Player container, last child (drawn above the hero) |

### Titan's Cleave (FR-022 – FR-025)

| Name | Value | Note |
|------|-------|------|
| `CLEAVE_JUMP_MS` | 600 | **spec**: about 0.6 s |
| `CLEAVE_RISE_MS` | 400 | rise part; the fall is the rest |
| `CLEAVE_JUMP_HEIGHT_PX` | 55 | **spec**: about 55 px |
| `CLEAVE_SHADOW_MIN_SCALE` | 0.5 | at the apex |
| `CLEAVE_SHADOW_WIDTH_PX`, `CLEAVE_SHADOW_OFFSET_Y` | 34, 22 | ellipse at the feet |
| `CLEAVE_SHADOW_DEPTH` | 5 | |
| `CLEAVE_SHAKE_MS`, `CLEAVE_SHAKE_INTENSITY` | 250, 0.004 | about 3 px |
| `CRACK_FPS`, `CRACK_HOLD_MS`, `CRACK_FADE_MS` | 24, 200, 500 | 8 frames (**spec**) |
| `CRACK_WIDTH_PX` | 440 | about the Cleave diameter |
| `CRACK_DEPTH` | −72 | above obstacle shadows (−75), below obstacles (−70) |
| `DUST_RING_MS`, `DUST_RING_START_SCALE`, `DUST_RING_ALPHA` | 400, 0.2, 0.6 | spreads to `CLEAVE_RADIUS` |
| `DUST_RING_TINT`, `DUST_RING_DEPTH` | `0xc8a878`, 5 | drawn texture, built once |
| `SPIKE_INNER_COUNT`, `SPIKE_INNER_RADIUS` | 8, 110 | |
| `SPIKE_OUTER_COUNT`, `SPIKE_OUTER_RADIUS` | 12, 190 | outer ring offset half a step |
| `SPIKE_OUTER_DELAY_MS` | 100 | inner ring first (**spec**) |
| `SPIKE_RISE_FPS`, `SPIKE_HOLD_MS`, `SPIKE_SINK_FPS` | 30, 250, 40 | 12 frames each way (**spec**) |
| `SPIKE_WIDTH_PX` | 70 | |
| `SPIKE_DEPTH` | 11 | above the enemies (spec Assumptions) |

## 2. Pure rules: `src/data/specialSkills.rules.ts` (NEW)

All functions are pure and allocation-free (the ones that return points write into `out`). The
frame functions take the frame count as a parameter (callers pass the `effectArt.config.ts`
counts added in T008), so the rules do not depend on the art build.

| Function | Result | Used by |
|----------|--------|---------|
| `skillHitDamage(atk, multiplier, crit, critDmg)` | `max(1, round(atk × multiplier × (crit ? critDmg : 1)))` | all three |
| `isInsideRadius(dx, dy, radius)` | `dx² + dy² ≤ radius²` | `hitArea` |
| `stormOrbitOffset(orbitMs, startAngle, out)` | `{ x, y }`: radius `70 + 100 × sin(π t / 2400)`, angle `start + dir × 2π × 3 × t / 2400`; t clamped to [0, 2400] | ArrowStorm |
| `stormArrowTimeMs(index)` | `index × STORM_ORBIT_MS / (STORM_ARROWS_PER_ORBIT × STORM_ORBITS)` (0, 50, …, 2350) | ArrowStorm |
| `stormArrowsDue(fromMs, toMs, firedSoFar)` | the number of arrows with `t_k ≤ toMs` not yet fired (≤ 48 in all) | ArrowStorm |
| `cleaveJumpHeight(ms)` | 0 → 55 (sine ease-out to 400 ms) → 0 (quadratic ease-in to 600 ms); 0 outside | TitansCleave |
| `cleaveShadowScale(height)` | `1 − (1 − CLEAVE_SHADOW_MIN_SCALE) × height / 55` | TitansCleave |
| `crackFrame(ms, frameCount)` / `crackAlpha(ms, frameCount)` | frame 0 … frameCount−1 (0–7) at 24 fps, then the last; alpha 1 until frames + hold, then linear to 0; −1 when done | TitansCleave |
| `spikeFrame(ms, frameCount)` | −1 before 0; rise 0 … frameCount−1 (0–11) at 30 fps; the last during the hold; sink back to 0 at 40 fps; −1 after | TitansCleave |
| `spikeRingPoint(ring, index, out)` | position on the inner/outer ring (outer offset half a step) | TitansCleave |
| `blinkCircleScale(share)` | today's rule: `max(0.25, 0.25 + 0.75 × (1 − share))` | VoidBlink |
| `blinkCirclePulseAlpha(ms)` | `0.35 + 0.65 × (0.5 − 0.5 cos(2π ms / 960))` | VoidBlink |
| `blinkCoreFrame(share, frameCount)` | `frameCount − 1 − min(frameCount − 1, floor(share × frameCount))` (9 → 0) | VoidBlink |

`combatBalance.rules.ts` gains `expectedSkillHit(heroId, power, multiplier)`: the hero's
`atk × multiplier × (1 + critChance × (critDmg − 1))`, using the existing internal
`heroStats` (SC-001).

## 3. Effects art: frames and counts

`src/data/effectArt.config.ts` gains `VOID_BLAST_FRAME_COUNT` 10, `GROUND_HIT_FRAME_COUNT` 8 and
`EARTH_SPIKE_FRAME_COUNT` 12. `src/game/effects/effectAssets.ts` gains `VOID_BLAST_FRAMES`
(`voidBlast/0` … `/9`), `VOID_DOME_FRAME` (`voidDome/0`), `GROUND_HIT_FRAMES` and
`EARTH_SPIKE_FRAMES`, built once. Builds and budget: [contracts/art-builds.md](./contracts/art-builds.md).

## 4. Hero clips

```ts
type BaseClip = "Idle" | "Walk" | "Run" | "Died" | "IdleBlinking"
type SkillClip = "Throwing" | "JumpStart" | "JumpLoop"
type HeroClip = BaseClip | SkillClip
// HeroRigFile.clips: Record<BaseClip, ClipData> & Partial<Record<SkillClip, ClipData>>
```

| Hero | Skill clips in its rig | Pack animation | Length | Loop |
|------|------------------------|----------------|--------|------|
| warrior (base look knight1) | `JumpStart`, `JumpLoop` | Jump Start, Jump Loop | 200 ms, 200 ms | no, yes |
| archer (base look archer1) | `Throwing` | Throwing | 400 ms | no |
| mage | none | — | — | — |

`SKILL_CLIP_HOLDS_WEAPON_ARM` (`src/data/heroArt.config.ts`): Throwing `false`, JumpStart
`true`, JumpLoop `true`.

## 5. Runtime entities and states

### Skill hit (US1)

`hitArea({ centreX, centreY, radius, multiplier, knockback })` →
for each alive enemy, then each alive boss, inside the radius: `crit = random() < critChance`,
`damage = skillHitDamage(...)`, `applyDamage`, `onDamageDealt(x, y, damage, crit)`, knockback
(enemies only, if > 0). Then the kill callbacks. Scratch arrays: `killedEnemies`,
`killedBosses` (members, `length = 0` per call).

### Titan's Cleave

```text
idle ──start()──▶ jumping(t: 0→600) ──t ≥ 600──▶ impact(t: 0→~1.3 s) ──art done──▶ idle
   jumping: lift = cleaveJumpHeight(t), shadow scale, clip JumpStart→JumpLoop
   at landing: setLift(0), endSkillClip(), shake, start cracks/ring/spikes, then hitArea(hero position) last
   (a final-boss kill inside hitArea may call clear() synchronously; it must find the art already started)
   clear(): any state → idle, no damage, every sprite hidden, lift 0, clip ended
```

Pools (warrior only): 1 shadow image, 1 crack sprite, 1 dust ring image, 20 spike sprites; 2
textures drawn once (shadow ellipse, dust ring).

### Arrow Storm

```text
idle ─start()─▶ throwing(0→200) ─▶ flyOut(0→150) ─▶ orbit(0→2400, fires 48) ─▶ return(0→200) ─▶ idle
   isWeaponOut = true from release (end of throwing) until the end of return
   held bow hidden over the same span; thrown bow shown over the same span
   clear(): any state → idle, no further arrows, thrown bow hidden, held bow shown, clip ended
```

Pools (archer only): the Player's `thrownWeapon` sprite (with its glow filter from
`HeroItemGlow`). Arrows are the existing `ProjectilePool`.

### Void Blink

```text
idle ─start()─▶ targeting(raw t: 0→2000; tap or auto) ─blink─▶ landing(t: 0→~420) ─▶ idle
   targeting: circle (scale, pulse), dome, core frame by share, bolts every 110 ms (raw clock)
   blink: charge art hidden, departure flash, teleport, landing art, then hitArea(landing point) last
   clear(): tearDownBlink (time scale 1, hold released, pointer off) + every sprite hidden
```

Pools (mage only): 1 circle `Graphics` (drawn once), 1 dome image, 1 core sprite, 1 departure
`Graphics` (drawn once), 1 landing sprite, a `LightningEffectSystem` with 6 beams and 0 halos.

### Damage-number label

`{ text, inUse, elapsedMs, durationMs, startY, crit }`, 100 of them. `spawn` claims a free label
or skips. `update(deltaMs)` steps y (`startY − 44 × ease`), alpha (`1 − ease`) and scale
(normal 1 → 0.85, crit 2 → 1.2), with `ease = 1 − (1 − t)³`, and frees the label at t = 1.


> Play-test 2026-11-05: the Blink dome and core (`BLINK_DOME_*`, `BLINK_CORE_*`, `blinkCoreFrame`, `voidDome`) are removed; see plan.md "Play-test changes". Mentions of them above in §2 and §5 are superseded.
