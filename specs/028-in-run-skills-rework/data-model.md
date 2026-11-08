# Data Model: In-Run Skills Rework (feature 028)

All values are **start values** for the play test (tuning lives in `src/data/`, Principle VI).
Times in ms, distances in game px, multipliers × hero attack.

## 1. Skill catalog (`src/data/skills.catalog.ts`)

```ts
type SkillKind = "active" | "passive" | "fallback"
type PassiveStat =
  | "atk" | "attackSpeed" | "moveSpeed" | "hp"
  | "critChance" | "critDmg" | "activeCooldown"

interface ActiveCardDefinition {
  kind: "active"; cardKey: ActiveSkillId; title: string; megaName: string
  description: string   // one-line summary for the pause and resume screens
  pairKey: PassiveSkillId; rarity: Rarity; weight: number
  levelDescriptions: readonly [string, string, string, string, string]
}
interface PassiveCardDefinition {
  kind: "passive"; cardKey: PassiveSkillId; title: string; stat: PassiveStat
  description: string   // one-line summary, e.g. "+6% attack per level."
  perLevel: number; pairKey: ActiveSkillId | null; rarity: Rarity; weight: number
  levelDescriptions: readonly [string, string, string, string, string]
}
interface FallbackCardDefinition {
  kind: "fallback"; cardKey: "fallback_heal" | "fallback_gold"; title: string
  description: string; rarity: Rarity
}
```

Constants: `MAX_SKILL_LEVEL = 5`, `ACTIVE_SLOTS = 6`, `PASSIVE_SLOTS = 6`, `OFFER_SIZE = 3`,
`CHEST_UPGRADES = 3`.

### Actives

| cardKey | title | megaName | pairKey | rarity | weight |
|---|---|---|---|---|---|
| `twin_fang` | Twin Fang | Blade Fury | `swift_feet` | epic | 10 |
| `fireball` | Fireball | Meteor Strike | `might` | epic | 10 |
| `shuriken` | Shuriken | Storm Star | `critical_eye` | epic | 10 |
| `toxic_pool` | Toxic Pool | Venom Bloom | `deadly_strikes` | epic | 10 |
| `wind_boomerang` | Wind Boomerang | Typhoon (was Cyclone; Revision 2) | `haste` | epic | 10 |
| `golden_ward` | Golden Ward | Divine Halo | `vitality` | epic | 10 |

A Mega card has rarity `legendary`, `isMega: true` and the title of its `megaName`.

### Passives (`perLevel`; FR-013)

| cardKey | title | stat | perLevel | pairKey | rarity | weight |
|---|---|---|---|---|---|---|
| `might` | Might | atk | 0.06 | `fireball` | common | 10 |
| `haste` | Haste | attackSpeed | 0.05 | `wind_boomerang` | uncommon | 10 |
| `swift_feet` | Swift Feet | moveSpeed | 0.06 | `twin_fang` | common | 10 |
| `vitality` | Vitality | hp | 0.10 | `golden_ward` | common | 10 |
| `critical_eye` | Critical Eye | critChance | 0.03 (fixed) | `shuriken` | rare | 10 |
| `deadly_strikes` | Deadly Strikes | critDmg | 0.2 (fixed) | `toxic_pool` | rare | 10 |
| `focus` | Focus | activeCooldown | 0.06 | null | rare | 8 |

Level text pattern: level 1 "+6% attack."; level n "+6% attack (+{6n}% total)."; Critical Eye
"+3% crit chance (+{3n}% total)."; Deadly Strikes "+0.2× crit damage (+{0.2n}× total)."; Focus
"−6% active skill cooldown (−{6n}% total)."; Haste "+5% basic attack speed …".

### Fallbacks (`src/data/fallbackCards.config.ts`)

| cardKey | effect | value |
|---|---|---|
| `fallback_heal` | heal `FALLBACK_HEAL_SHARE × maxHp` | 0.3 |
| `fallback_gold` | `goldForKill(FALLBACK_GOLD_BASE, stage, t, goldBonus)` added by RunScene (`onGoldGranted()`) | 40 |

## 2. Run skill state

- `RunSkillLevels`: `Readonly<Record<string, number>>`, owned skills only, levels 1..5.
  Built by `LevelUpDirector` from its `pickedSkills` map.
- Slot counts are derived (`kind` of each owned key), never stored.
- Persisted as `MidRunSnapshot.activeUpgrades` (flat list, key repeated per level; unchanged
  format). Fallback keys are never written. Restore filters only unknown keys and levels above 5
  (no slot or pair check).
- The director caches the levels object and `activeCooldownFactor`; both are rebuilt only when a
  level changes (no allocation per frame).

### Offer rules (`src/data/skillOffers.rules.ts`)

| Rule | Behaviour |
|---|---|
| `canOffer(levels, def)` | level < 5; not owned → its kind has a free slot; active at level 4 → `levels[pairKey] ≥ 1` |
| `rollOffer(levels, rng, 3)` | weighted, without repeats, one draw per card, catalog order; fill with `fallback_heal`, `fallback_gold`, then heal |
| `rollChestUpgrades(levels, rng, 3)` | as `rollOffer` over owned skills only (distinct); missing places → fallback rewards |
| `nextCardFor(levels, key)` | next level, `isMega`, title, description, rarity |

## 3. Passive stats (`src/data/runStats.rules.ts`)

```
total(stat) = Σ perLevel × level  over owned passives of that stat
atk, attackSpeed, moveSpeed = permanent × (1 + total); pickupRadius = permanent
hp = round(permanent.hp × (1 + total(hp)))
critChance = permanent + total ; critDmg = permanent + total ; def = permanent
activeCooldownFactor = max(0.5, 1 − total(activeCooldown))
```

`Player.permanentStats: CharacterStats` (constructor, `applyStats`);
`Player.setRunPassives(levels)` recomputes every stat; a `maxHp` rise adds the same to `hp`.

## 4. Level curve (`src/data/runLevel.rules.ts`)

| Name | Value |
|---|---|
| `RUN_XP_BASE` | 30 |
| `RUN_XP_STEP` | 15 |
| `baseXpRequired(level)` | `30 + 15 × (level − 1)` |
| `stageXpScale(stage, difficulty)` | `expectedStageXp(stage, difficulty) / expectedStageXp(1, "normal")` (cached) |
| `runXpRequired(level, scale)` | `round(baseXpRequired(level) × scale)` |
| `PACE_KILL_SHARE` (test model only) | 0.9 |

## 5. Active skill tuning (`src/data/activeSkills.config.ts`)

Shared: target range 520 (today's `TARGET_RANGE`), spawn offset 18 from the hero, cooldown
accumulator capped at one period.

### Twin Fang → Blade Fury (`pierce` mode, look `dagger` / `daggerMega`)

| Lv | cooldownMs | mult | count | spreadDeg | speed | rangeMs | pierces | lengthPx |
|---|---|---|---|---|---|---|---|---|
| 1 | 900 | 0.6 | 3 | 28 | 650 | 900 | 0 | 30 |
| 2 | 800 | 0.7 | 3 | 28 | 680 | 950 | 0 | 30 |
| 3 | 700 | 0.8 | 5 | 44 | 710 | 1000 | 0 | 32 |
| 4 | 600 | 0.95 | 5 | 44 | 740 | 1050 | 0 | 32 |
| 5 | 500 | 1.2 | 7 | 24 | 800 | 1100 | 2 | 38 |

`DAGGER_ART_ANGLE_DEG` (the icon's own tilt, rotated away so the blade points along the flight):
measured from the frame, start −45.

### Fireball → Meteor Strike (`explode` mode, look `fireball`)

| Lv | cooldownMs | mult | count | spreadDeg | speed | rangeMs | explosionRadius |
|---|---|---|---|---|---|---|---|
| 1 | 2000 | 1.6 | 1 | 0 | 380 | 1400 | 60 |
| 2 | 1800 | 1.9 | 1 | 0 | 400 | 1500 | 70 |
| 3 | 1600 | 2.2 | 2 | 16 | 420 | 1600 | 75 |
| 4 | 1400 | 2.5 | 2 | 16 | 440 | 1700 | 85 |

Meteor Strike (level 5): cooldown 1800, mult 4.0, 4 meteors a cast, radius 110,
`METEOR_FALL_MS` 600, `METEOR_FALL_OFFSET` (−260, −420), `METEOR_STAGGER_MS` 120 between the
meteors of a cast, `METEOR_REPEAT_OFFSET_PX` 24 (extra meteors on the fullest cell), `METEOR_GRID_HALF_PX` 480, `METEOR_CELL_PX` 96, `BOSS_CELL_WEIGHT` 10,
shadow scale/alpha 0.2 → 1 / 0.15 → 0.45, shadow 70 × 28. `FIREBALL_SIZE_PX` 34, meteor drawn
at 90 px long, explosion drawn at `explosionRadius × 2.2`, 10 frames at 30 fps.

### Shuriken → Storm Star (`ricochet` mode, look `shuriken`, spin 14 rad/s)

| Lv | cooldownMs | mult | count | spreadDeg | bounces | bounceRangePx | speed | sizePx |
|---|---|---|---|---|---|---|---|---|
| 1 | 1400 | 0.9 | 1 | 0 | 2 | 220 | 520 | 28 |
| 2 | 1250 | 1.0 | 1 | 0 | 3 | 240 | 540 | 28 |
| 3 | 1100 | 1.1 | 2 | 12 | 3 | 260 | 560 | 30 |
| 4 | 1000 | 1.2 | 2 | 12 | 4 | 280 | 580 | 30 |
| 5 | 900 | 1.5 | 3 | 16 | 7 | 320 | 620 | 36 |

Storm Star split: `splitCount` 4 in an even ring, each 1 bounce, mult 0.8, size 24, range 600.
Each throw's `rangeMs` budget: 2,200, reset at each bounce to `BOUNCE_RANGE_MS` 700.

### Toxic Pool → Venom Bloom (area, look `toxic`)

| Lv | cooldownMs | tickMult | tickMs | durationMs | radius | pools a cast |
|---|---|---|---|---|---|---|
| 1 | 3000 | 0.35 | 500 | 3000 | 60 | 1 |
| 2 | 2800 | 0.40 | 500 | 3500 | 65 | 1 |
| 3 | 2600 | 0.45 | 500 | 3500 | 70 | 2 |
| 4 | 2400 | 0.50 | 450 | 4000 | 80 | 2 |
| 5 | 2200 | 0.60 | 450 | 4500 | 90 | 2 |

Pool placement: the k-th pool of a cast goes to the k-th nearest enemy within the target range;
with fewer enemies than pools, the extra pools go to the nearest enemy, each shifted by
`POOL_STACK_OFFSET_PX` (30) on a fixed ring (so a lone target sits in every pool); with no enemy,
the fallback point below. `POISON_MEMORY_MS` 1,000 (against `ActiveSkillSystem.elapsedMs`); `POOL_FALLBACK_DISTANCE_PX`
140; Venom Bloom pools: radius 55, duration 2,000, tick 450 at mult 0.5,
`BLOOM_MIN_INTERVAL_MS` 250, `BLOOM_QUEUE_SIZE` 8 (blooms start on the next update). Pool art: frames 0–9 at 20
fps, then frames 7–9 looped, fade over the last 300 ms, alpha 0.85, drawn at `radius × 2.4`.

### Wind Boomerang → Cyclone (`boomerang` mode, look `wind`)

| Lv | cooldownMs | mult | count | spreadDeg | outMs | speed | sizePx |
|---|---|---|---|---|---|---|---|
| 1 | 1800 | 0.8 | 1 | 0 | 450 | 600 | 48 |
| 2 | 1650 | 0.9 | 1 | 0 | 480 | 620 | 50 |
| 3 | 1500 | 1.0 | 2 | 20 | 500 | 640 | 52 |
| 4 | 1350 | 1.1 | 2 | 20 | 520 | 660 | 54 |
| 5 | 1200 | 1.5 | 3 | 16 | 560 | 700 | 64 |

`CATCH_RADIUS_PX` 24, `MAX_FLIGHT_MS` 2,500, return speed = speed × 1.1; frames at 30 fps loop.

### Golden Ward → Divine Halo (area on the hero, look `ward`)

| Lv | tickMs (its cooldown) | mult | radius | knockback (px/s) |
|---|---|---|---|---|
| 1 | 600 | 0.30 | 70 | 120 |
| 2 | 560 | 0.35 | 80 | 140 |
| 3 | 520 | 0.40 | 90 | 160 |
| 4 | 480 | 0.45 | 100 | 180 |
| 5 | 420 | 0.60 | 125 | 240 |

Ring drawn at `radius × 2.3`, depth −1 under the hero, alpha 0.7, 12 frames at 20 fps loop;
Divine Halo tint pulse to `0xffe27a` over 400 ms on every tick.

### Body radii (Arcade circle, game px; `skillArt.config.ts`)

`dagger` 8, `daggerMega` 9, `shuriken` 12, `fireball` 14, `wind` 20.

### Single-target check (FR-011)

A test-only helper in `tests/unit/data/helpers/singleTargetRate.ts` computes each level's single-target rate: hits
on one target at `REF_DISTANCE_PX` 180 with `TARGET_RADIUS_PX` 14 (projectile offset from the fan
geometry; an explosion counts when the target is within its radius; a ricochet counts its first
hit only; pools and the ward count ticks), × multiplier ÷ cooldown. It must rise every level and
be at least 1.3 × level 4 at level 5. A side projectile hits when `180 × sin(offset angle) <
bodyRadius + 14`. Rates of the tables above (attack per second at 1 atk; checked by hand):

| Skill | Lv1 | Lv2 | Lv3 | Lv4 | Lv5 |
|---|---|---|---|---|---|
| Twin Fang (centre dagger; Lv5: 3 of 7 hit) | 0.67 | 0.88 | 1.14 | 1.58 | 7.2 |
| Fireball (each explosion covers the target; Lv5: 4 meteors) | 0.80 | 1.06 | 2.75 | 3.57 | 8.9 |
| Shuriken (first hit of each) | 0.64 | 0.80 | 2.00 | 2.40 | 5.0 |
| Toxic Pool (mult ÷ tick × duration ÷ cooldown × pools) | 0.70 | 1.00 | 2.42 | 3.70 | 5.45 |
| Wind Boomerang (2 passes each) | 0.89 | 1.09 | 2.67 | 3.26 | 7.5 |
| Golden Ward (mult ÷ tick) | 0.50 | 0.63 | 0.77 | 0.94 | 1.43 |

If a value is changed during implementation, the check must still pass; the implementer reports
the change.

### Revision 1 (play test 2026-11-07): overrides the tables above

Start values; the user tunes them in play. Where this list disagrees with a table above, this list wins.

- **Twin Fang / Blade Fury**: every `lengthPx` × 1.5 (45, 45, 48, 48, 57); body radii `dagger` 8 → 12, `daggerMega` 9 → 13.5. Single-target check with the new bodies: 0.67, 0.88, 1.14, 1.58, **12.0** (level 5: 5 of 7 daggers hit; replaces the 3-of-7 / 7.2 figure below).
- **Wind Boomerang / Cyclone**: every `sizePx` × 1.5 (72, 75, 78, 81, 96); body radius `wind` 20 → 30.
- **Toxic Pool / Venom Bloom**: every `radius` ÷ 2 (30, 32.5, 35, 40, 45; bloom 27.5); `POOL_STACK_OFFSET_PX` 30 → 15. The hit area is a flat ellipse matching the puddle (x radius = `radius`, y radius = `radius × TOXIC_Y_SCALE`, start 0.42 = the trimmed puddle frame's height ÷ width, 71 ÷ 169): `SkillHits.hitArea` gains an optional `yScale` (default 1, so Cleave and Fireball are unchanged); the inside test is a pure rule `isInsideEllipse(dx, dy, radius, yScale)` in `src/data/specialSkills.rules.ts` beside `isInsideRadius`, used for enemies and bosses. Art: one still frame (the Gemini puddle, trimmed to its content) drawn `radius × 2` wide and `radius × 2 × TOXIC_Y_SCALE` tall (its own aspect, not stretched), alpha 0.85, a gentle scale pulse (±4%, 1.2 s) and the same 300 ms fade-out. The 10-frame animation is removed.
- **Fireball** (levels 1–4): look `fireball` uses the 8 `Fire Spell` frames looped at `FIREBALL_FPS` (start 16), drawn at `FIREBALL_SIZE_PX` along the flight; `FIREBALL_ART_ANGLE_DEG` turns the frame so the head leads (the frame's head points left, start 180). The explosion uses the 12 `Flame` frames at 30 fps, scaled so the visible flame is `2 × explosionRadius` wide (`FLAME_VISIBLE_WIDTH_PER_RADIUS` 2) and centred on the hit point from the frame's trim offsets. Meteor Strike keeps the `Meteor` frames and `Explosion_1` (Mega round later).
- **Shuriken / Storm Star**: look `shuriken` uses the cut-out Gemini star (one frame, spinning as now), same sizes and body radius.
- **Golden Ward → Divine Halo** (look `wardOrb`, look `haloOrb`), replaces the Golden Ward table:

  | Lv | orbs | mult | orbitRadiusPx | orbRadiusPx (hit) | spin (rad/s) |
  |---|---|---|---|---|---|
  | 1 | 2 | 0.60 | 48 | 18 | 3.5 |
  | 2 | 3 | 0.60 | 48 | 18 | 3.5 |
  | 3 | 4 | 0.65 | 48 | 18 | 3.5 |
  | 4 | 5 | 0.70 | 48 | 18 | 3.5 |
  | 5 (Divine Halo) | ring | 0.70 | 48 | band ±18 | 1.2 (look only) |

  Orbs are evenly spaced on the orbit and turn around the hero. An orb hits an enemy or boss when their circles overlap (`orbRadiusPx` + the target's body radius). **One hit per orb per turn** (plan review C1, round 2): each orb may hit a given target again only after `WARD_ORB_REHIT_TURN` (0.9) of a full turn, i.e. `0.9 × 2π ÷ effectiveSpin` seconds since that orb last hit it, where `effectiveSpin = spin ÷ cooldownFactor` (Focus). Every pass over a resting target is shorter than a turn, so it counts once; a target in constant contact (a boss standing on the hero, body radius 50) gets at most one hit per orb per turn, so a boss in constant contact is hit about once per 0.9 turn (≈ 1.11 × the table rate, e.g. level 4 ≈ 2.17/s), still below Divine Halo's 2.8/s. Orbit 48 (review of T034): the smallest enemies (swarmers, body 10.8) stop 21.8 px from the hero, and the band must reach them (48 − 18 − 10.8 = 19.2). Hit times use the `elapsedMs` clock `ActiveSkillSystem` passes to the skills. Per-target, per-orb last-hit times live on the target in a fixed array of 5 (`wardOrbHitMs: Float64Array(5)`, built once with the pooled `Enemy` / `Boss`, reset to −∞ on spawn). No knockback. Divine Halo: the orbs are replaced by one ring; it hits every target whose body overlaps the band `orbitRadius ± orbRadius`, each at most once per `WARD_REHIT_MS` (250 ms; stored in `wardOrbHitMs[0]`). Art: each orb is the 12 `Water Ball` frames at 20 fps drawn 40 px; the ring is `HALO_ORB_COUNT` (start 12) gold orbs (`haloOrb`: the same frames recoloured gold by the build, any frame count that fits the budget) packed on the circle, turning slowly, drawn 44 px. Damage: one crit roll per hit (FR-009). Bosses are hit like enemies. Cooldown: none (contact skill). Focus (FR-016) shortens its cycle instead: the spin is divided by `cooldownFactor` (orbs turn faster) and Divine Halo's `WARD_REHIT_MS` is multiplied by it (floor 0.5 as for every active).
  - Fixed pools (replace the "GoldenWard ring sprite 1" row of the table below): 5 orb sprites + `HALO_ORB_COUNT` halo sprites, built when the skill is added; per-target re-hit times live on `Enemy` / `Boss` (`wardOrbHitMs`, above), so no map or set is allocated. Hit detection: one pass over `enemies.all` and the bosses per frame; a distance-from-hero band test first (`orbitRadius ± (orbRadius + body radius)`), then the orb-angle test only for targets in the band; the geometry and the re-hit rule are pure functions in `src/data/activeSkills.rules.ts`; kills are collected and handed over after the loop, as `SkillHits` does (plan review W2).
  - Single-target rate (one target touching the orbit; orbit period 2π ÷ 3.5 = 1.8 s): orbs × mult ÷ 1.8 → 0.67, 1.00, 1.44, 1.94; Divine Halo: mult ÷ 0.25 s = 2.8 (≥ 1.3 × 1.94 = 2.52). Rises every level.
- **Passive cards**: a paired passive's card shows a line naming its active, e.g. "Pairs with Fireball" (the active's base name); Focus shows none. The text comes from the catalog (the passive's `pairKey` → that active's `title`), carried to Vue on `SkillCard` (`src/types/skills.ts`) as a new optional field `pairedActiveTitle`.

### Revision 2 (play test 2026-11-07, the Megas): overrides the tables and Revision 1 above

Start values; the user tunes them in play. Where this list disagrees with anything above, this list wins.

- **Fireball** (levels 1–4): `FIREBALL_SIZE_PX` 34 → **102** (× 3) and body radius `fireball` 14 → **42** (what you see is what hits); the source scale of the `fireball` frames is raised so the larger drawn size stays sharp. Explosion radii unchanged (60, 70, 75, 85). **Explosion centre (plan review C1)**: a fireball that strikes a target (not shield-blocked) explodes centred on the struck target's position (damage and art), so the enemy or boss it touched is always inside its own explosion whatever the body size; a shield block explodes at the contact point on the shield (the ball's centre + its flight direction × its body radius 42; plan review round 2 W1), so the shieldbearer is inside it; the end of the range keeps the ball's own position. The single-target model's "each explosion covers the target" holds because of this rule. (Hit body ×3 with the art: the user's revision-1 answer "both scale together".)
- **Fire Explosion** (Fireball and Meteor Strike, replaces `Flame` and `Explosion_1`): look `fireExplosion`, the 12 pack-153715 `Fire Explosion` frames played once at `FIRE_EXPLOSION_FPS` (start 24, 0.5 s). Drawn at one scale for the whole animation, so the widest visible frame (frame 2, about 428 of 480 px) is `FIRE_EXPLOSION_VISIBLE_WIDTH_PER_RADIUS` (start 2) × `explosionRadius` wide; placed so the first frame's visible centre (the burst) sits on the hit point and kept there (the later smoke frames rise from it as drawn). The explosion pools stay as they are. `FLAME_*`, `EXPLOSION_SIZE_PER_RADIUS`, `EXPLOSION_FPS`, `FLAME_FRAMES` and `EXPLOSION_FRAMES` are deleted.
- **Meteor Strike**: the meteor sprite turned head first: a new `METEOR_ART_ANGLE_DEG` (start 180: today's frames fly tail first) is subtracted from the arrival angle, as `FIREBALL_ART_ANGLE_DEG` does; `METEOR_LENGTH_PX` 90 → **180**; the meteor's source scale raised to stay sharp. The rock sits near one end of its frame (about x 140 of 1024), so the sprite's centre is placed behind the fall point by `METEOR_HEAD_OFFSET_SHARE` (start 0.36) × the drawn length along the arrival direction: the rock, not the frame's centre, follows the fall path and lands on the shadow (plan review W3). Shadow, fall timing and damage unchanged; the impact is the Fire Explosion above at radius 110.
- **Golden Ward / Divine Halo**:
  - Centre: the orbit (drawing **and** hit tests) is centred on the hero's drawn centre: `Player.visualCentreOffsetY`, computed once per hero from the rig file as the middle of its `idleBounds` (y) × the px-per-unit `HeroRig` draws with (−15.48 px for the warrior and the mage, −15.14 for the archer; computed per hero, never hard-coded); the orbit centre is `(container.x, container.y + visualCentreOffsetY)`. No per-frame allocation (written into a reused point).
  - Orbs 20% smaller: `WARD_ORB_SIZE_PX` 40 → **32**, `WARD_ORB_HIT_RADIUS_PX` 18 → **14.4**. Spin 20% slower: levels 1–4 `spinRadPerS` 3.5 → **2.8**; Divine Halo's look spin 1.2 → **0.96**. Orbit 48 and multipliers unchanged.
  - Reach (a trade-off to show the user at the plan gate): measured from the new centre, an enemy resting 21.8 px from the hero's body point is 6.3 to 37.3 px from the orbit centre (about 26.7 at his side); the orbs' band starts at 48 − 14.4 − 10.8 = 22.8 for a swarmer and Divine Halo's at 48 − 12 − 10.8 = 25.2, so swarmers pressed against the hero's sides and feet are hit, ones standing on his head (inside the ring, as drawn) are not.
  - Single-target rates (period 2π ÷ 2.8 = 2.244 s; orbs × mult ÷ period): **0.53, 0.80, 1.16, 1.56**; Divine Halo 0.70 ÷ 0.25 = **2.8** (≥ 1.3 × 1.56 = 2.03). Rises every level.
  - Divine Halo: `HALO_ORB_COUNT` 12 → **24**, `HALO_ORB_SIZE_PX` 44 → **28** (spacing 2π × 48 ÷ 24 = 12.6 px, so neighbours overlap by more than half); the band is now `HALO_BAND_HALF_PX` (start **12**, about the drawn orb's visible radius after the rim is removed) instead of `WARD_ORB_HIT_RADIUS_PX`: a target is hit when its body overlaps `orbitRadius ± HALO_BAND_HALF_PX`; re-hit 250 ms × factor unchanged. Art: the `haloOrb` frames get the build's new `radialMask` option (keep alpha inside `keepFraction` × the trimmed orb's radius, feathered over a few source px; start `keepFraction` 0.8, tuned by the coordinator from a preview sheet) so the bright outer rim is gone and the overlapping orbs read as one band. The cyan level 1–4 orbs keep their rim.
- **Typhoon** (Wind Boomerang level 5, replaces Cyclone; no crescents at level 5). Levels 1–4 of the Wind Boomerang table are unchanged; the level-5 crescent row is **removed** from `WIND_BOOMERANG_LEVELS` (4 rows; the level is clamped with `MAX_SKILL_LEVEL`, and the table is read only for levels 1–4; plan review W2) and replaced by `TYPHOON` (in `activeSkills.config.ts`, like `METEOR_STRIKE`):

  | Name | Start value |
  |---|---|
  | `intervalMs` (its cooldown; × `cooldownFactor`) | 750 |
  | `lifeMs` | 1,500 |
  | `speedPxPerS` (straight line, constant) | 110 |
  | `radiusPx` (hit circle, bosses included) | 60 |
  | `tickMs` (ticks at ages 0, 250, …, 1,250 ms: 6 per typhoon, none at 1,500) | 250 |
  | `multiplier` (per tick, × atk, one crit roll per hit) | 1.4 (plan review C2) |
  | `TYPHOON_POOL_SIZE` | 5 (≥ 1,500 ÷ (750 × 0.5 Focus floor) = 4, + 1) |

  Each send: one typhoon at the hero's body point (`container.x/y`), direction `context.random() × 2π`, sent whether or not an enemy is in range (it is an area skill; with no enemy it still turns). On each tick of its schedule it damages every enemy and boss whose centre is inside its circle (what `SkillHits.hitArea` tests), through `SkillHits.hitArea` (circle, no knockback, `yScale` 1), with one reused options object. A full pool skips the send (the timer is still spent). About two typhoons are out at any moment (1,500 ÷ 750). `clear()` hides them all. Art: look `typhoon`, the 12 `Typhoon` frames looped at `TYPHOON_FPS` (start 20), drawn at one scale so the frame's visible width (about 530 of 800 px) is `TYPHOON_VISIBLE_WIDTH_PER_RADIUS` (start 2) × `radiusPx` (≈ 120 px), centred on the typhoon point from the trim offsets, depth `TYPHOON_DEPTH` 9 (above enemies, under the hero), fading in over 120 ms and out over the last 250 ms of its life.
  Pure rules (Principle IX, plan review W1) in `src/data/activeSkills.rules.ts`: `typhoonPointAt(ageMs, dirX, dirY, out)` (the offset from the start point, straight line at `speedPxPerS`) and `typhoonTicksDue(previousAgeMs, ageMs)` (how many ticks of the schedule 0, 250, …, 1,250 fall in `(previousAgeMs, ageMs]`; the spawn frame calls it with `previousAgeMs` −1 and age 0, which counts the 0 ms tick exactly once, with no separate +1); `WindBoomerang` only applies them.
  Single-target check (FR-011, revision 2; plan review C2): enemies never stand on the hero, so the check uses a target at the attack stop distance `STOP_DISTANCE` (38 px, `crowd.config.ts`), averaged over the random direction: a pure test helper integrates, over directions, how many ticks of one typhoon find the target's centre inside its 60 px circle (expected 2.40 at 38 px), × 1.4 ÷ 0.75 s = **4.48** atk/s ≥ 1.3 × level 4's 3.26 = 4.24 (1.37 ×); at a boss's 36 px it is 4.58. Catalog: `megaName` "Typhoon"; level 5 text e.g. "MEGA Typhoon: whirlwinds spin out from you and shred all around them."; the Wind Boomerang description stays.
- **Storm Star**: new look `shurikenMega`: the cut-out red fire star (`Gemini_Generated_Image_evmk2devmk2devmk.jpeg`, checkerboard cut out with the border and the centre hole as seeds), one frame, spinning at the same rate; used for level 5's throws and its splits. Sizes and body radius unchanged (36 / split 24; `shuriken` body 12). Levels 1–4 keep `shuriken`. No tail.
- **Venom Bloom**: level-5 cast pools `radius` 45 → **90**; `VENOM_BLOOM.radius` 27.5 → **55** (hit ellipse grows with them, `TOXIC_Y_SCALE` 0.42 unchanged). New look `toxicMega` for every level-5 pool (cast and bloom): the same cut-out Gemini puddle recoloured by the build to a darker, more saturated purple (the hue kept; `hueRotate` gains an optional `lightnessScale` multiplier, start about 0.45, with `saturationScale` about 1.3; `lightnessScale` is applied after `lightnessLift` and to every opaque pixel, greys included, unlike the hue turn, which skips greys) with a green outer glow (a new build option `outerGlow: { color, radiusPx, alpha }`: the alpha dilated and blurred by `radiusPx` source px, filled with the colour, drawn under the image; start colour `#5cff5c`, alpha 0.85, radius about 4% of the puddle's width). The game draws a `toxicMega` frame so its puddle body (not the glow) is `radius × 2` wide: a new `TOXIC_MEGA_BODY_WIDTH_SHARE` (the body's width ÷ the trimmed frame's width, recorded by the coordinator after the build). Levels 1–4 keep the purple `toxic` look and sizes. Pool of 16 unchanged.
- **Atlas frames** after Revision 2: delete `flame/0..11` and `explosion/0..9`; add `fireExplosion/0..11`, `typhoon/0..11`, `shurikenMega/0`, `toxicMega/0`; `haloOrb` gets the rim mask (frame count unchanged): 88 − 22 + 26 = **92** frames, within the 524,288 B budget (checked with `--dry-run`).

### Revision 3 (play test 2026-11-07, round 3): overrides everything above

Start values; the user tunes them in play.

- **Fireball explosion** (levels 1–4 only): look `fireballBurst`, pack 460474 `flame2/png` frames `00`–`13` (14 frames; `14` and `15` are empty), played once at `FIREBALL_BURST_FPS` (start 30, ≈ 0.47 s). Drawn at one scale for the whole animation, taken from the largest `cutWidth` over the 14 frames (never a frame by name): that widest trimmed frame is `FIREBALL_BURST_WIDTH_PER_RADIUS` × `explosionRadius` wide, start **3.4**, because the trimmed width includes a faint glow and the visible fire ring is only about 58% of it (T045 preview), so the fire ring itself is about 2 × radius (what you see is what hits). Every frame shares one source-canvas centre; Phaser anchors trimmed atlas frames on their source canvas (origin 0.5 = canvas centre), so the sprite is positioned **once** at the explosion point with origin 0.5 and **no per-frame offset** (plan review rev 3 W1). The meteor's Fire Explosion keeps its Revision 2 visible-centre offset; the shared slot sets or clears that offset on every start. The explosion point rule of Revision 2 (struck target / shield contact / end of range) is unchanged. Meteor Strike keeps `fireExplosion`. The shared explosion pool (16) sets the frames, rate and scale on every start.
- **Divine Halo look** (level 5):
  - `HALO_ORB_COUNT` 24 → **36**, `HALO_ORB_SIZE_PX` 28 → **18** (spacing 2π × 48 ÷ 36 = 8.4 px, so neighbours overlap by more than half). `haloOrb` is recoloured **black-purple** by the build: the Water Ball (cyan, about 190°) turned to about 290° with `saturationScale` ≈ 1.3 and `lightnessScale` ≈ 0.4 and no lift; the rim mask stays. Spin 0.96 unchanged.
  - Shade band: a ring texture generated once in code (like the meteor shadow), radius 48 (the orbit), `HALO_SHADE_WIDTH_PX` 18, colour `HALO_SHADE_COLOR` `0x23052d` at `HALO_SHADE_ALPHA` 0.45, normal blend; it follows the orbit centre. One sprite. Depths (named in `skillArt.config.ts`): hero 10, shade band `HALO_SHADE_DEPTH` 10.5, orbs `WARD_DEPTH` 11, sparks `HALO_SPARK_DEPTH` 11.5.
  - Sparks: `HALO_SPARK_COUNT` 3 sparks, evenly spaced, running around the orbit at `HALO_SPARK_SPEED_RAD_PER_S` 4 (look only: not divided by `cooldownFactor`), colour `HALO_SPARK_COLOR` `0xff5adc`, additive blend, above the orbs. Each spark: a head dot of radius 3.2 px, a soft head glow of radius 7.2 px at alpha 0.25, and a trail of `HALO_SPARK_TRAIL_DOTS` 12 dots spaced `HALO_SPARK_TRAIL_STEP_RAD` 0.055 behind it, dot `j` (1-based) of radius `max(0.64, 2.56 − 0.176 × j)` px (the previews' sizes at game scale) and alpha `0.95 × (1 − j ÷ 13)` (so the last dot is still visible). The head's position is a pure rule `haloSparkAngle(elapsedMs, sparkIndex)` in `src/data/activeSkills.rules.ts` (trail dots sit `j × 0.055` rad behind it). All drawn from the scene's existing soft white `glow_mask` texture (64 px, built by `RunScene`), tinted and scaled; a fixed pool of 3 × (1 + 1 + 12) = 42 sprites.
  - Hit band (what you see is what hits): `HALO_BAND_HALF_PX` 12 → **9** (half the drawn orb). With swarmers (body 10.8) the band starts 48 − 9 − 10.8 = 28.2 px from the orbit centre, so a swarmer pressed against the hero's side (≈ 26.7 px) is no longer touched; feet (≈ 37.3) still are. Accepted with the thinner ring. Re-hit time and the single-target rate (2.8) unchanged.
  - Fixed pools: GoldenWard = 5 orbs (built when the skill is added) + 36 halo orbs + 1 shade band + 42 spark sprites, the last three built on the first `setLevel(5)` as Typhoon and Meteor Strike do (no hidden sprites in runs that never reach the Mega); nothing is created per frame.
- **Atlas frames** after Revision 3: add `fireballBurst/0..13` (14, build scale 0.15: at 0.2 the atlas was 99.7% of the budget); `haloOrb` recoloured (count unchanged): 92 + 14 = **106** frames, 474,747 of 524,288 B (90.6%).

### Revision 4 (play test 2026-11-08, Golden Ward sparks): overrides everything above for Golden Ward

Start values; the user tunes them in play. Designed with the user from animated previews (spec Clarifications "Session 2026-11-08"). No knockback anywhere (the user's call: a push every 250 ms would make the hero untouchable).

- **Levels 1–4 = sparks** (the Water Ball orbs and their `wardOrb` frames are deleted). Each spark is drawn exactly like a Revision 3 halo spark: head dot radius 3.2 px, soft glow radius 7.2 px at alpha 0.25, 12 trail dots `j × 0.055` rad behind the head with radius `max(0.64, 2.56 − 0.176 j)` and alpha `0.95 (1 − j ÷ 13)`, colour `0xff5adc`, additive, from the scene's `glow_mask` texture, depth 11.5. Sparks are evenly spaced on the orbit (48 px around the hero's drawn centre, unchanged).
- **Table** (`GOLDEN_WARD_LEVELS`; `orbCount` is renamed `sparkCount`; `multiplier` = one spark hit; `spinRadPerS` = the sparks' turn rate, divided by `cooldownFactor` at every level, the halo's included):

  | Lv | sparkCount | spinRadPerS | multiplier (spark hit) | single-target rate (sparks × mult × spin ÷ 2π) |
  |---|---|---|---|---|
  | 1 | 2 | 1.6 | 1.05 | 0.535 |
  | 2 | 3 | 1.9 | 0.88 | 0.798 |
  | 3 | 4 | 2.2 | 0.83 | 1.162 |
  | 4 | 5 | 2.5 | 0.78 | 1.552 |
  | 5 (Divine Halo) | 3 | 3.0 | 1.0 | sparks 1.432 + band 2.8 = **4.232** |

  The multipliers keep the Revision 2 single-target rates (0.53, 0.80, 1.16, 1.56; the user's "keep today's DPS"): today's multiplier × 2.8 ÷ the new spin, rounded to 2 decimals. Level 5 is 2.73 × level 4 (FR-011 asks ≥ 1.3 ×). The halo's sparks are always faster than level 4's (both divided by the same factor).
- **Hit size** (what you see is what hits): `WARD_SPARK_HIT_RADIUS_PX` **7.2** (= the drawn glow radius; replaces `WARD_ORB_HIT_RADIUS_PX` 14.4). The trail does not hit. A spark touches a target when its circle overlaps the target's body (the same law-of-cosines angle test as the orbs: `wardTouchHalfAngle(distance, 48, 7.2 + bodyRadius)`). Re-hit: each spark hits one target at most once per `WARD_SPARK_REHIT_TURN` 0.9 of its turn (`wardSparkRehitMs(spinRadPerS, cooldownFactor)`, renamed from `wardOrbRehitMs`).
- **Reach** (plan review rev 4 W1; the user asked for the smaller hit box): for a swarmer (body 10.8) the spark band starts 48 − 7.2 − 10.8 = 30 px from the orbit centre (22.8 before), so swarmers pressed against the hero's sides (≈ 26.7 px) and on his head are no longer hit by levels 1–4; ones at his feet or at the full 38 px stop distance are. Divine Halo's band (starts at 28.2) is unchanged. Shown to the user at the Phase D gate. Frame-sampled hits can skip a target at the band's edge at very high spin (level 5 at the Focus floor ≈ 9.6 px per frame at 30 fps); accepted, as with the orbs.
- **Halo detection and orbit** (plan review rev 4 W2): the Divine Halo is `level === GOLDEN_WARD_LEVELS.length` (5), not a zero count; `orbitRadiusPx` stays in every row at 48. The `GoldenWardLevel` doc comments are updated.
- **Two turn clocks** (plan review rev 4 W3): `sparkSpinRad` advances at the row's `spinRadPerS` ÷ factor (every level's sparks); `haloOrbSpinRad` at `HALO_ORB_SPIN_RAD_PER_S` ÷ factor (the halo orbs, look only).
- **Divine Halo** (level 5): the 36 black-purple orbs, the shade band, the band hit (`HALO_BAND_HALF_PX` 9, re-hit `WARD_REHIT_MS` 250 × factor) are unchanged; the band's multiplier moves to `HALO_BAND_MULTIPLIER` **0.7**. The 3 sparks now run at the level-5 row's `spinRadPerS` (3.0 ÷ factor, so Focus speeds them up like levels 1–4) and **hit** with the level-5 row's `multiplier` 1.0 under the same spark rule as levels 1–4, on top of the band (independent re-hit memories). The halo orbs keep their own look-only turn `HALO_ORB_SPIN_RAD_PER_S` 0.96 (÷ factor, as today). `haloSparkAngle` and `HALO_SPARK_SPEED_RAD_PER_S` are deleted: every spark's head angle is `wardSparkAngle(index, count, sparkSpinRad)` (renamed from `wardOrbAngle`). In one frame a target is tested against the band first, then against each spark; it stops at a kill.
- **Hit memory**: `Enemy` / `Boss` `wardOrbHitMs` is renamed `wardHitMs`, a `Float64Array(WARD_MAX_SPARKS + 1)` (`WARD_MAX_SPARKS` 5, renamed from `WARD_MAX_ORBS`): slots 0–4 = the sparks, slot 5 = `HALO_BAND_SLOT` (the band); all reset on spawn.
- **Names**: the spark look constants in `skillArt.config.ts` (and the trail constants in `activeSkills.config.ts`) lose the `HALO_` prefix (`HALO_SPARK_*` → `WARD_SPARK_*`; the shade's stay `HALO_SHADE_*`); `HALO_SPARK_COUNT` is deleted (the table's `sparkCount`); `HALO_SPARK_TRAIL_DOTS` / `_STEP_RAD` → `WARD_SPARK_TRAIL_DOTS` / `_STEP_RAD`; `WARD_ORB_SIZE_PX` and `WARD_ORB_FRAMES` are deleted; `WARD_FPS` → `HALO_ORB_FPS` 20 (only the halo orbs animate).
- **Sprites** (fixed pools, nothing per frame): `WARD_MAX_SPARKS` × (1 head + 1 glow + 12 trail) = **70** spark sprites built when the skill is added; each level shows its first `sparkCount` sparks (the halo shows 3). The 36 halo orbs and the shade band are still built on the first `setLevel(5)`.
- **Catalog** (`skills.catalog.ts`): description "Energy sparks circle you and hit everything they touch."; levels "2 energy sparks circle you and hit what they touch.", "+1 spark, faster.", "+1 spark, faster.", "+1 spark, faster.", "MEGA Divine Halo: a dark energy ring that hurts all it touches, and its faster sparks hit too."
- **Single-target helper** (`tests/unit/data/helpers/singleTargetRate.ts`): the `ward` row becomes `{ sparkCount, multiplier, spinRadPerS, bandMultiplier, bandRehitMs }` with rate `sparkCount × multiplier × spinRadPerS ÷ 2π + bandMultiplier × 1000 ÷ bandRehitMs` (`bandMultiplier` 0 for levels 1–4).
- **Atlas**: delete `wardOrb/0..11` (the Water Ball source stays for `haloOrb`): 106 − 12 = **94** frames.

### Fixed pools (built when the skill is first added)

| Owner | Pool | Size |
|---|---|---|
| ProjectilePool (shared) | projectiles | 1,024 (today) |
| Fireball | explosion sprites | 16 |
| Fireball (Mega) | meteor + shadow sprites | 8 + 8 |
| ToxicPool | pool sprites (incl. blooms) | 16 |
| GoldenWard | spark sprites (Revision 4: 5 sparks × 14, built when the skill is added) + halo orbs + shade band (built on the first `setLevel(5)`) | 70 + `HALO_ORB_COUNT` (36) + 1 |
| WindBoomerang (Typhoon, Revision 2) | typhoon sprites, built on the first `setLevel(5)` as Meteor Strike's pools | `TYPHOON_POOL_SIZE` (5) |
| SkillChestSystem | chest sprites | 2 |

## 6. Entity changes

| Entity | Change |
|---|---|
| `Projectile` | `look` += `dagger`, `daggerMega`, `shuriken`, `fireball`, `wind`; `activeSkill`, `damageMultiplier`, `mode` (`pierce` / `ricochet` / `explode` / `boomerang`), `bouncesLeft`, `spinRadPerS`, `phase` (`out` / `back`), frame animation fields; all reset in `fire` |
| `ProjectilePool` | `setExpiredListener((projectile) => void)` |
| `Enemy` | `poisonedUntilMs: number` (0 on spawn); `wardHitMs: Float64Array(6)` (Golden Ward hit memory, Revision 4: slots 0–4 sparks, slot 5 the halo band; reset on spawn; `Boss` has the same) |
| `Player` | `permanentStats`, `setRunPassives(levels)`; removes `addRunBonus`, `addRunMultiplier` |
| `LevelUpDirector` | XP scale, rules from `skillOffers.rules`, `openSkillChest()`, `isWaitingForChoice`, fallback rewards (heal on the player, gold through a callback) |
| `ActiveSkillSystem` | replaces `CombatSystem`; `onEnemyKilled(enemy)`, `resolveProjectileHit`, `clear()` |

## 7. Snapshot and events

- `LootSnapshot` += `{ type: "skillChest"; x: number; y: number }`.
- `MidRunSnapshot`: unchanged fields; `activeUpgrades` holds the new keys.
- Pause reason `skillChest` beside `levelUp`.
- Events: see [contracts/active-skills.md](./contracts/active-skills.md#bridge-events).

## 8. Balance model (`src/data/combatBalance.rules.ts`)

`REFERENCE_CARD_BUILDS` per research R15; `CARD_BUILD_TOLERANCE = 0.05`; cards applied through
`applyRunPassives`.

## 9. Run gold limit (`src/data/runLimits.ts`)

```
maxRunLevelUpsBy(stage, difficulty, t)   // most level-ups by t from the most XP by t
skillChestsReachedBy(stage, t)          // bosses 1 and 2 reached by t (0..2)
maxFallbackGold = (maxRunLevelUpsBy + 3 × skillChestsReachedBy) × FALLBACK_GOLD_BASE × goldTimeScale(stage, ∞)
maxKillGold = (regular + mini-boss + boss + maxFallbackGold) × GOLD_TOLERANCE
```
