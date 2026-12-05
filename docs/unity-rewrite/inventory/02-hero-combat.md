# 02 — Hero and combat

## Overview

This area covers everything the hero is and does in a fight: the three hero classes (Warrior,
Mage, Archer) and their permanent stats (base + class bonus + hero level + gear + passive tree +
item options), the always-on basic attack per weapon type (sword cleave, bow arrows, staff
lightning, fist), the six in-run active skills and their level 5 "Mega" forms, the seven in-run
passive cards, the level-up offer and its fallback cards, the boss skill chest, the three special
skills (Titan's Cleave, Void Blink, Arrow Storm) with their cooldown, the run XP curve and XP gems,
damage / crit / hero-damage-intake rules (Defense reduces hits on the hero since 036: see Oddities #1), floating
damage numbers, the hero aura (+11..+15 gear), the meta passive skill tree and hero levels, and the
test-only balance model.

All gameplay maths lives in pure files under `src/data/` (shared byte-for-byte with the server in
`server/src/shared/data/`); the Phaser side (`src/game/`) owns timing, pools and hit tests. RunScene
(area 01) owns the frame loop, the physics overlaps and the kill handlers; this file documents what
those call into and how.

Pointers: frame loop, pause reasons, RNG streams, PhaserBridge table → 01-run-loop. Enemy and boss
stats, damage values, shields, freeze/knockback internals, splitter → 03-enemies. Item options
(lifesteal, freeze, gold, skill cooldown values), item level scaling inputs, gear catalog → 04-loot-items.
Skill/effect art, atlas frames, hero rig and swing animations, depths → 05-stages-visuals. HUD,
level-up modal, skill chest screen, special button → 06-in-run-ui. Character screen, skill tree
view, stat breakdown panel → 07-meta-ui. Server endpoints (rank-up, run start/finish) → 08-server-contract.
Mid-run snapshot (activeUpgrades, level, xp, pending offer, skill chests) → 09-state-persistence.
Pool sizes and caps → 10-performance-limits.

## Behaviours

### A. Heroes, classes and permanent stats

1. Three hero classes exist, `warrior`, `mage`, `archer`; the default hero is `warrior`. Each has a
   flat stat bonus (`baseStats`), a per-level gain (`levelGrowth`) and one special skill with a
   5000 ms base cooldown. — src/data/heroes.config.ts:25, src/data/heroes.config.ts:69-107
2. Every hero starts from the same base stats: atk 10, hp 100, def 0, moveSpeed 220, attackSpeed 1,
   critChance 0.05, critDmg 1.5, pickupRadius 80. — src/types/character.ts:23-32
3. Permanent stats are the base plus the sum of: class `baseStats`, hero level bonus, each equipped
   item's scaled stats (one per slot), and the passive tree bonus; all are plain additions per stat.
   Item options are applied last as percentages/points of that total (unless `ignoreItemOptions`).
   — src/data/characterStats.rules.ts:48-73, src/types/character.ts:42-67
4. An item's stats scale linearly with its level: `baseStat × (1 + level × 0.1)`, rounded to 2
   decimals per stat. — src/data/characterStats.rules.ts:15-27
5. The hero level bonus is `(clamp(level,1,50) − 1) × levelGrowth`, rounded to 2 decimals per stat,
   zero entries omitted; a non-finite level counts as 1. The level comes from the hero's
   accumulated hero XP. — src/data/heroes.config.ts:143-158
6. The same `computeCharacterStats` is used by the lobby (`useCharacterStats`), by the loadout Vue
   sends to the run (`useGameState.toSnapshot`), by the server's run-start loadout snapshot and by
   the balance model. — src/composables/useCharacterStats.ts:103-112, src/composables/useGameState.ts:149-158,
   server/src/runs/runs.service.ts:504-512
7. The lobby stat breakdown is built from four `computeCharacterStats` calls (no level/no tree/no
   options; no tree/no options; no options; full) and reports per stat `base`, `fromGear` (class
   bonus + gear), `fromLevel`, `fromPassiveTree`, `fromOptions`, `total` as consecutive differences.
   — src/composables/useCharacterStats.ts:42-69
8. The run hero (`Player`) is created with the loadout's stats and hero id. It copies every stat into
   live fields; `maxHp = round(stats.hp)`, `hp = maxHp`. `permanentStats` keeps the stats without
   in-run passives. — src/game/entities/Player.ts:151-170
9. While the run waits for start (and is not a resume), a `cmd:sync-loadout` re-applies the stats via
   `applyStats`, which keeps the current HP ratio: `hp = min(maxHp, round(newMax × hp/oldMax))`. After
   the run has started, loadout re-sends change only the hero's appearance.
   **Changed by 038:** while a run is in progress Vue sends no `cmd:sync-loadout`, so no re-send can change a running hero (stats, effects or appearance); only the idle lobby scene still applies it.
   — src/game/scenes/RunScene.ts:646-657, src/game/entities/Player.ts:368-371, src/game/entities/Player.ts:383-403
10. On a resume, the saved HP is restored as `min(savedHp, maxHp)`. — src/game/scenes/RunScene.ts:704
11. Hero movement: when the input vector is non-zero, the aim direction becomes the normalised
    vector, and the position moves by `vector × moveSpeed × delta/1000` (the vector's length is
    ≤ 1, so a partial joystick moves slower), clamped to `[worldMin + 13, worldMax − 13]` on both
    axes, then resolved against obstacles (every call, also standing still). Standing still keeps the
    last aim; a new run aims right (1, 0). — src/game/entities/Player.ts:89-90, src/game/entities/Player.ts:222-275
12. The hero body is an arcade circle of radius 13 px (HERO_BODY_RADIUS), immovable, no gravity,
    centred on the container; the container is never flipped. — src/game/entities/Player.ts:37-51, src/data/crowd.config.ts:87

### B. Basic attack (always on, per weapon type)

13. The weapon type comes from the equipped weapon's catalog base (`weaponType`), else the item's own
    `weaponType`, else `"none"` (fist). Vue sends `{weaponType, damage, cooldown, range}` with
    `cmd:start-run`; `cooldown` and `range` are the per-type config values, `damage` is the weapon's
    base atk (unused). — src/composables/useEquippedWeapon.ts:16-34, src/composables/useRunSync.ts:1040
14. If Phaser has no weapon info at all, it falls back to `{none, damage 0, cooldown 1000, range 260}`
    (not the config's none values 600 / 70). A resume's saved `equippedWeapon` overrides the info.
    — src/game/scenes/RunScene.ts:699-701, src/game/scenes/RunScene.ts:745-750
15. `BasicAttackSystem` clones the type's config, then overwrites `cooldownMs` and `range` with the
    bridge values, and picks the strategy: bow → ProjectileAttack, staff → HitscanLightning,
    sword → MeleeCleave("sword"), none → MeleeCleave("none"). — src/game/systems/BasicAttackSystem.ts:72-82,
    src/game/systems/BasicAttackSystem.ts:150-161
16. Cooldown: every frame the accumulator gains the (slowed) delta; the effective period is
    `cooldownMs / max(0.1, player.attackSpeed)`. When the accumulator reaches it, one period is
    subtracted, the remainder is capped at one period, and the strategy executes — whether or not
    it finds a target (the period is spent either way). — src/game/systems/BasicAttackSystem.ts:84-125
    **Changed by 036:** the bow and staff keep a ready attack when no target is in range (at most one held, `cooldownAfterAttempt`); `execute` returns whether it attacked (oddity #8).
17. While suppressed (Archer's bow is out during Arrow Storm) no attack starts; on the first
    suppressed frame queued bow shots are cancelled; the accumulator is capped at one period so the
    first attack fires as soon as the bow is back. — src/game/systems/BasicAttackSystem.ts:90-98
18. `disable()` (victory, death) cancels queued shots and stops all further attacks.
    — src/game/systems/BasicAttackSystem.ts:136-139, src/game/scenes/RunScene.ts:1743-1757
19. Bow (ProjectileAttack): nearest alive enemy or boss within range (520 px). Crit is rolled once
    per attack; damage = `max(1, round(atk × damageMultiplier × (crit ? critDmg : 1)))`. The swing
    animation starts at once; the arrows are released 80 ms later (BOW_KICK_TIMING.releaseMs) through
    a fixed set of 16 reusable timer records (a 17th concurrent shot allocates a fallback timer that
    cannot be cancelled). — src/game/systems/attacks/ProjectileAttack.ts:66-109, src/data/heroArt.config.ts:118
    **Changed by 036:** no crit is rolled at the attack; the shot carries `atk × damageMultiplier` unrounded and each arrow hit rolls its own crit (per enemy hit, combat stream), capped at 50%.
    **Changed by 043 (feature 043):** the bow and the staff (behaviour 21) pick their target only among enemies and bosses inside the visible view (behaviour 25).
20. Bow release: target position is the one captured at the attack; arrows start at the bow's drawn
    arrow point if available and ≥ 1 px from the target, else 18 px ahead of the hero along the
    direction. `count` arrows fan over 14° (count is always 1 today). Each arrow: speed 540 px/s,
    lifetime 1400 ms, look "arrow", pierce budget = `piercing` (0). A full projectile pool stops the
    volley. A cancelled or disabled shot fires nothing. — src/game/systems/attacks/ProjectileAttack.ts:154-209
21. Staff (HitscanLightning): nearest target within range (480 px); damage resolved the same frame;
    one crit roll per attack shared by every bolt; chain hops (only when count > 1, never today) to
    the nearest unhit alive regular enemy within `0.7 × range` of the previous target (bosses never
    chained to). The first beam starts at the staff crystal and follows it. Kills are handed over
    after the loop; `playAttack` runs after damage. — src/game/systems/attacks/HitscanLightning.ts:34-113,
    src/game/systems/attacks/HitscanLightning.ts:118-140
    **Changed by 036:** the crit is rolled once per target hit, not once per attack, capped at 50% (oddity #2).
22. Sword / fist (MeleeCleave): aims along the hero's last movement direction (not at an enemy).
    Every alive regular enemy whose sprite centre is within `range` and whose bearing is within
    `arcDeg/2` of the aim (dot ≥ cos(half arc)) takes the damage (one crit roll per swing); enemies
    closer than 1 px are hit regardless of angle. Bosses use the same wedge test on their centre
    (no body radius). — src/game/systems/attacks/MeleeCleave.ts:37-117
    **Changed by 036:** the crit is rolled once per target hit, not once per swing, capped at 50% (oddity #2).
23. Sword knockback: each hit regular enemy gets `applyKnockback(dx, dy, 24)` — a 24 px slide over
    120 ms of game time during which it neither chases nor attacks (ignored while frozen). For
    in-arc enemies the knockback is applied before the damage; for the < 1 px case after it (the
    offset is normalised, so it is ignored only when shorter than 1e-6 px). Bosses are never pushed.
    The fist has knockback 0.
    — src/game/systems/attacks/MeleeCleave.ts:69-88, src/data/basicAttack.config.ts:31-33,
    src/game/entities/Enemy.ts:558-570
24. The sword plays a pooled fire slash fitted to range and arc and a blood splash per target hit;
    the fist draws a 220 ms fading wedge (fill alpha 0.22, 3 px stroke, colour 0xffd6b0, scales to
    1.12). Both run every cooldown even with nothing in the arc. — src/game/systems/attacks/MeleeCleave.ts:119-131,
    src/game/systems/attacks/MeleeCleave.ts:138-168, src/data/swordSlash.rules.ts:26-46
25. Targeting helper: `nearest` keeps the candidate with the strictly smallest squared distance, so a
    target exactly at the range edge is out of range; `nearestTarget` compares the nearest enemy and
    nearest boss, ties go to the regular enemy (no boss priority). — src/game/util/math.ts:28-84
    **Changed by 043 (feature 043):** every helper that chooses a target (the internal `nearestInView`, `nearestTarget`, `nearestUnhitTarget`, `nearestUnchosenInto`, `nearestTargetsInto`, `nextChainTarget`, `densestCells`) takes the visible view (`ViewRect`, the camera's `worldView`) and skips an enemy or boss whose centre is outside it (`isInView`, edges inclusive); range rules are unchanged. Attacks that choose no target (swing, orbit, area) and shots in flight are unchanged.

### C. Projectiles and hit resolution

26. One pooled `Projectile` class serves basic arrows, Arrow Storm arrows and the projectile-based
    active skills. `fire()` sets every field; `rangeMs` is a lifetime in ms (not a distance);
    boomerangs always get MAX_FLIGHT_MS (2500 ms) as their lifetime. — src/game/entities/Projectile.ts:312-355
27. Looks: "arrow" — drawn ARROW_LENGTH_PX (36 px) long; its arcade body is a circle enclosing the
    drawn arrow at any angle (`ceil(√(halfLength² + halfWidth²))` world px), and a hit also needs the
    oriented-rectangle test (`arrowTouchesCircle`, the trimmed opaque frame as the rectangle) against
    the target body's circle. Skill looks — drawn `sizePx` along the frame's longest side, body radius
    per look (dagger 12, daggerMega 13.5, shuriken/shurikenMega 12, fireball 42, wind 30 px), turned
    by flight angle minus the art's own tilt. "dot" — 10 px golden bolt, radius 5 (unused by live code).
    — src/game/entities/Projectile.ts:365-444, src/data/arrowHitbox.rules.ts:21-45, src/data/skillArt.config.ts:103-107
28. `update(delta)` lowers the lifetime; ≤ 0 ends the projectile; animates frames; spins by
    `spinRadPerS`; boomerangs steer. An expired projectile that belongs to an active skill first
    calls the skill's `onExpired` (only Fireball uses it), then is released.
    — src/game/entities/Projectile.ts:450-460, src/game/pools/ProjectilePool.ts:59-68
29. Basic (non-skill) projectile hits a regular enemy (RunScene overlap): ignored if the projectile or
    enemy is dead or the sprite is already in `hitSprites`; arrows need the narrow-phase test; a
    shieldbearer's front arc releases it with a spark (no damage, no hit effects). Otherwise the
    sprite is added to `hitSprites`, `applyDamage(projectile.damage)` (damage and crit fixed at fire
    time; **Changed by 036:** bow and Storm arrows carry the damage before the crit and roll it here, per enemy hit, on the combat stream), a damage number spawns, the pierce budget is spent (0 → release, >0 → decrement, −1 →
    never), the kill is handled, and an arrow plays a hit spark at the contact point.
    — src/game/scenes/RunScene.ts:1401-1443
30. Basic projectile hits a boss: the same without the shield step. — src/game/scenes/RunScene.ts:1452-1486
31. Active-skill projectile hits (enemy or boss): unblocked hits are added to `hitSprites` first;
    the owning skill's `resolveHit(projectile, target, isBoss, blocked)` decides damage and returns
    whether to release; a blocked projectile always plays a spark and is always released (bosses are
    never "blocked"). — src/game/scenes/RunScene.ts:1520-1531, src/game/systems/ActiveSkillSystem.ts:135-144
32. Every applied hit on an enemy or boss calls its hit listener with `min(amount, hpLeft)`:
    lifesteal adds `damageDealt × lifesteal` to a carry and heals the whole points of it (epsilon
    1e-9); a regular enemy (never a boss) is frozen when `effects() < freezeChance` (no draw when the
    chance is 0). — src/game/systems/HitEffects.ts:49-66, src/game/entities/HitListener.ts:10-14,
    src/data/itemOptions.rules.ts:139-146
33. Enemy damage taken is the raw hit amount; enemies have no defence. `applyDamage` returns
    `hp ≤ 0` (only for an alive target) and flashes the target for 80 ms.
    — src/game/entities/Enemy.ts:538-547, src/game/entities/Boss.ts:162-170

### D. Active skills (in-run, from level-up cards)

34. `ActiveSkillSystem` holds the owned actives in pick order; `addSkill` builds the skill's class
    once (with its pools) at level 1; `setSkillLevel` clamps to 1..5. Every frame each skill gets
    `(delta, cooldownFactor, elapsedMs)`; the cooldown factor is the Focus factor; attack speed never
    affects actives. — src/game/systems/ActiveSkillSystem.ts:101-128
35. Shared cooldown (`ActiveCooldown`): the accumulator gains delta; a cast is due at `acc ≥ period`
    (`period = levelCooldown × cooldownFactor`, read every frame); a cast pays one period keeping the
    overshoot capped at one period; with no target the skill waits ready (`acc = period`).
    — src/game/systems/actives/activeHelpers.ts:23-45
36. Aimed actives target the nearest alive enemy or boss within 520 px of the hero; volleys spawn
    18 px out from the hero along each direction; fan angles follow `fanAngle`. A full projectile
    pool skips that projectile only. — src/game/systems/actives/activeHelpers.ts:48-88, src/data/activeSkills.rules.ts:23-33
    **Changed by 043 (feature 043):** the nearest target must also be inside the visible view (behaviour 25).
37. Projectile skill damage per hit: one crit roll per target hit, damage
    `max(1, round(atk × multiplier × (crit ? critDmg : 1)))`, one damage number, kill handed over at
    once. — src/game/systems/actives/activeHelpers.ts:94-110, src/data/specialSkills.rules.ts:49-56
38. Area hits (`SkillHits.hitArea`, used by Fireball, Toxic Pool, Typhoon, and the three special
    skills): every alive enemy, then every alive boss, whose sprite centre is inside the circle (or
    the ellipse with y radius `radius × yScale`; edge inclusive) takes the hit with its own crit
    roll; optional knockback sets the enemy body velocity to `knockback` px/s away from the centre
    (enemies only); optional per-target sets skip targets already hit; kills are handed over after
    both loops. Shields never block area hits. — src/game/systems/skills/skillHits.ts:71-120,
    src/data/specialSkills.rules.ts:59-72
39. Twin Fang (L1–4) / Blade Fury (L5): a fan of daggers at the nearest target ("pierce" mode). A
    hit deals damage, then releases when the pierce budget is 0, else spends one pierce. A shield
    block releases with no damage. L5 has 2 pierces, so one dagger hits up to 3 targets.
    — src/game/systems/actives/TwinFang.ts:47-94
40. Fireball (L1–4): fireballs in "explode" mode. A hit explodes centred on the struck target; a
    shield block explodes at `ball centre + flight dir × 42 px`; the end of the lifetime explodes at
    the ball. The explosion is one area hit of the level's radius (bosses included, no knockback)
    plus a pooled flame burst. The radius travels on the projectile's `skillTag`.
    — src/game/systems/actives/Fireball.ts:214-268, src/game/systems/actives/Fireball.ts:305-323
41. Meteor Strike (Fireball L5): no projectile. Each cast finds the 4 fullest cells of a 10 × 10 grid
    of 96 px cells centred on the hero (±480 px), weighting enemies 1 and bosses 10, ties to the cell
    nearest the hero; with an empty grid it falls back to the nearest target in 520 px (one cell);
    with nothing, the cast waits ready. Meteor k starts `k × 120 ms` late, falls 600 ms from
    (−260, −420) px offset to the cell centre, then explodes (radius 110 px, multiplier 4.0). With
    fewer cells than meteors, the extra ones land on the fullest cell shifted 24 px on a ring. A
    full meteor pool (8) skips the meteor and its damage; a full explosion pool (16) skips only the
    picture. — src/game/systems/actives/Fireball.ts:228-240, src/game/systems/actives/Fireball.ts:355-488,
    src/data/activeSkills.rules.ts:104-177
42. Shuriken (L1–4) / Storm Star (L5): "ricochet" projectiles spinning at 14 rad/s; first lifetime
    2200 ms. A hit deals damage; with bounces left it turns to the nearest alive unhit enemy or boss
    within the level's bounce range of the shuriken, at the level speed, with a fresh 700 ms
    lifetime; otherwise it is released. At L5, the last hit of a throw (tag 0) queues a split: on the
    next update, 4 small shurikens (look shurikenMega, 24 px, multiplier 0.8, 1 bounce, 600 ms
    lifetime, speed 620) fire in an even ring from that point, each excluding the last target. A
    split never splits; queue of 16, full queue skips. A shield block releases without damage or
    split. — src/game/systems/actives/Shuriken.ts:96-204, src/data/activeSkills.config.ts:253-271
43. Toxic Pool (L1–4) / Venom Bloom (L5): every cooldown, pool k lands on the k-th nearest alive
    enemy or boss within 520 px (≤ 4 per cast); with fewer targets than pools the extra ones sit
    15 px from the nearest target on a ring; with no target at all, a pool lands 140 px from the hero
    at a random angle (combat stream). It always casts (no ready-wait). A pool ticks an elliptical
    area hit (y scale 0.42, no knockback) at ages tickMs, 2·tickMs, … up to and including its
    duration; every regular enemy a tick hits is "poisoned" until `elapsed + 1000 ms`.
    — src/game/systems/actives/ToxicPool.ts:141-150, src/game/systems/actives/ToxicPool.ts:177-329,
    src/data/skillArt.config.ts:50
44. Venom Bloom: at L5, when a poisoned regular enemy dies, a bloom is queued at its position (at
    most one per 250 ms, queue of 8) and started at the next update as a pool of radius 55, 2000 ms,
    tick 450 ms, multiplier 0.5. Blooms can come from any kill source. A full pool sprite set (16)
    skips the pool. — src/game/systems/actives/ToxicPool.ts:153-162, src/game/systems/actives/ToxicPool.ts:247-298,
    src/game/scenes/RunScene.ts:1660
45. Wind Boomerang (L1–4): "boomerang" crescents at the nearest target that pass through everything.
    Out phase: along the throw direction, speed falling linearly from `speed` to `0.3 × speed` over
    `outMs`; back phase: straight at the hero's live position at `1.1 × speed`, caught (released)
    within 24 px or after 2500 ms total. `hitSprites` is cleared at the turn, so each target is hit
    once out and once back. A shield block ends the throw. — src/game/systems/actives/WindBoomerang.ts:118-172,
    src/game/entities/Projectile.ts:490-516, src/data/activeSkills.rules.ts:50-85
46. Typhoon (Wind Boomerang L5): no crescents. Every `750 ms × cooldownFactor` one typhoon leaves the
    hero's position in a random direction (combat stream), with or without enemies, moving 110 px/s
    for 1500 ms; it ticks a circular area hit (radius 60, multiplier 1.4, no knockback) at ages 0,
    250, …, 1250 ms (6 ticks), each at its end-of-frame position. A full pool (5) skips the send but
    the timer is still spent. — src/game/systems/actives/WindBoomerang.ts:217-279, src/data/activeSkills.rules.ts:255-277
47. Golden Ward (L1–4): `sparkCount` sparks evenly spaced on a 48 px circle around the hero's drawn
    middle (`container.y + visualCentreOffsetY`), turning at `spinRadPerS / cooldownFactor`. Always
    on (no cooldown). A spark hits a target when the target's centre is within `7.2 + bodyRadius`
    of the spark (exact circle overlap via the law of cosines); each spark may hit the same target
    again only after 0.9 of a full turn (`wardSparkRehitMs`); no knockback; bosses use body radius
    50 px. — src/game/systems/actives/GoldenWard.ts:130-158, src/game/systems/actives/GoldenWard.ts:312-362,
    src/data/activeSkills.rules.ts:202-250
48. Divine Halo (Golden Ward L5): 3 sparks at 3.0 rad/s (multiplier 1.0) plus a band on the 48 px
    ring: any target whose centre is within `9 + bodyRadius` of the ring takes 0.7 × atk at most
    once per `250 ms × cooldownFactor` (its own memory slot), then the spark test runs too. A target
    killed by the band skips the spark test. Look only: 36 orbs and a shade ring.
    — src/game/systems/actives/GoldenWard.ts:328-347, src/data/activeSkills.config.ts:436-450
49. Reaching level 5 of an active emits `run:skill-mega { weaponId: skillId }`.
    — src/game/systems/LevelUpDirector.ts:324

### E. Level-up offers, passive cards, fallbacks and the skill chest

50. The run level curve: leaving level L needs `round((30 + 15 × (L − 1)) × stageXpScale)` XP, where
    the stage XP scale is the expected XP of the stage/difficulty divided by that of stage 1 normal.
    — src/data/runLevel.rules.ts:12-23, src/data/runLevel.rules.ts:43-70
51. `addXp` is ignored while an offer waits or the chest screen is open. When XP reaches the
    requirement, the level-up triggers: XP is set to `required − 1` (overflow is discarded), an offer
    of 3 cards is rolled, a snapshot is saved, the scene pauses with reason "levelUp" and
    `run:levelup-offer {cards, build}` is emitted. Only one level-up per threshold crossing.
    **Changed by 036:** the overflow is not discarded: XP above the need, and XP collected before the pick, carries over (`carriedXp`, `isLevelUpDue`); see oddity #5.
    — src/game/systems/LevelUpDirector.ts:156-164, src/game/systems/LevelUpDirector.ts:264-281
52. Offer rules: a skill is offerable when below level 5; a new skill also needs a free slot (6
    actives, 6 passives); an active at level 4 needs its paired passive at level ≥ 1 for its Mega
    card. Cards are drawn by weight without repeats (one rng draw per card, pool order kept); empty
    places are filled with fallback cards in the order heal, gold, heal. — src/data/skillOffers.rules.ts:54-111
53. Picking (`cmd:select-levelup-card`) only counts while an offer waits and for a key of the shown
    offer. The pick is applied, the level rises by 1, XP resets to 0, the next requirement is
    computed, `run:levelup-applied {cardKey}` and `run:xp-changed` are emitted and the "levelUp"
    pause reason is cleared. Every pick, fallbacks included, advances the run level.
    — src/game/systems/LevelUpDirector.ts:283-300
54. Applying a pick: fallback_heal heals `maxHp × 0.3` (unrounded; HUD told only if the integer HP
    changed); fallback_gold grants `goldForKill(40, stage, stageTime, goldBonus)` run gold; an active
    goes up one level (added at level 1) and is pushed to the active system; a passive goes up one
    level, then the player recomputes its stats from the permanent stats and all passive levels, and
    `run:stats-changed` is emitted. — src/game/systems/LevelUpDirector.ts:303-332, src/game/scenes/RunScene.ts:2077-2084
55. In-run passive effects (applied from the owned levels in one go, so pick order never matters):
    atk ×(1 + Σ), attackSpeed ×(1 + Σ), moveSpeed ×(1 + Σ), hp `round(× (1 + Σ))`, critChance + Σ,
    critDmg + Σ (Σ = perLevel × level). def and pickupRadius are untouched. A maxHp rise from a
    passive adds the gained amount to current HP; a fall never heals. — src/data/runStats.rules.ts:15-47,
    src/game/entities/Player.ts:378-403
56. Focus lowers the active cooldown factor: `max(0.5, 1 − 0.06 × level)`; it is cached when a level
    changes. — src/data/runStats.rules.ts:50-51, src/game/systems/LevelUpDirector.ts:358-362
57. Card view: title is the skill title at level 1, `"<title> Lv.<n>"` for levels 2–4 (2–5 for a
    passive), the Mega name at an active's level 5; description is the level's text; rarity is the definition's, "legendary"
    for a Mega; each built card gets a fresh `nanoid(8)` id; weight 0 for fallbacks.
    — src/data/skillOffers.rules.ts:131-162, src/game/systems/LevelUpDirector.ts:384-419
58. Passive card texts are generated from `perLevel`: gain "+X%", "+X.X×" (Deadly Strikes) or "−X%"
    (Focus, U+2212 minus) plus a noun; summary `"<gain> per level."`; level n text
    `"<gain> (<total at n> total)."` (level 1 has no total). — src/data/skills.catalog.ts:126-168
59. The offer's `build` lists owned actives and passives with levels, in first-pick order.
    — src/game/systems/LevelUpDirector.ts:422-431
60. Skill chest: bosses 1 and 2 (not 3) drop a skill chest 48 px to the right of the death point
    (obstacle-resolved; pool of 2). A chest opens when the hero's centre is within `pickupRadius` and
    no offer is waiting and no chest screen is open: the chest is freed first, then 3 upgrades of
    owned skills are rolled (`rollChestUpgrades`: owned and offerable only; fallbacks fill), each is
    applied like a pick without changing run level or XP, `run:levelup-applied` is emitted per
    upgrade, a snapshot is saved, the scene pauses with reason "skillChest" and
    `run:skill-chest-opened {upgrades, build}` is emitted; `cmd:close-skill-chest` clears the reason.
    — src/game/systems/SkillChestSystem.ts:56-76, src/game/systems/LevelUpDirector.ts:237-257,
    src/game/systems/LevelUpDirector.ts:127-131, src/data/skillChest.config.ts:4-10
61. On resume, owned skills are replayed from the flat key list (one key per level; unknown and
    fallback keys skipped; levels above 5 ignored; no slot or pair checks); passives applied once at
    the end; the saved level and XP are restored; a pending offer is restored only if every key
    still exists. — src/game/systems/LevelUpDirector.ts:103-121, src/game/systems/LevelUpDirector.ts:338-355

### F. Special skills

62. One special skill per hero: Warrior → Titan's Cleave, Archer → Arrow Storm, Mage → Void Blink.
    Only the hero's own class is built. — src/game/systems/SpecialSkillSystem.ts:63-80
63. Cooldown = `round(5000 × (1 − skillCooldownReduction))` ms (item option, area 04); rebuilt from
    the loadout's effects before the run starts. `SkillCooldown`: Ready → `tryActivate` → cooling →
    0 → Ready; a hold freezes the countdown. — src/game/systems/SpecialSkillSystem.ts:115-122,
    src/game/systems/SkillCooldown.ts:9-62, src/data/itemOptions.rules.ts:149-150
64. `cmd:use-special-skill` (HUD button or SPACE) is rejected when the system is disabled, the scene
    is not active, the Blink is aiming, or the cooldown is running/held. On accept: Cleave/Storm start;
    the Mage's cooldown is set full and held, then the Blink opens; one `run:special-cooldown` is
    emitted. — src/game/systems/SpecialSkillSystem.ts:130-147, src/game/scenes/RunScene.ts:1165-1176
65. The special cooldown counts raw play time (`simDelta`, not slowed by the Blink); it emits
    `run:special-cooldown {remainingMs, cooldownMs}` at most every 100 ms of progress and exactly once
    on reaching 0; the Blink steps on the raw delta, Cleave and Storm on `delta × timeScale`.
    — src/game/systems/SpecialSkillSystem.ts:172-189
66. Skill damage of every special hit: `max(1, round(atk × multiplier × (crit ? critDmg : 1)))`, one
    crit roll per target (skills RNG stream). — src/data/specialSkills.rules.ts:49-56, src/game/scenes/RunScene.ts:619
    **Changed by 036:** the crit chance is capped at 50% (oddity #2); Storm arrows no longer roll on the skills stream (behaviour 68).
67. Titan's Cleave: a 600 ms jump (JumpStart then JumpLoop clips; lift `55 × sin(π/2 × t/400)` while
    rising, `55 × (1 − f²)` while falling over the last 200 ms; a shadow ellipse 34 × 12 px at y + 22,
    scale 1 → 0.5 at apex). Nothing is dealt at the tap. At the landing: camera shake (250 ms,
    0.004), crack, dust ring, 8 + 12 earth spikes, then one area hit at the hero position: radius
    220 px, 12 × atk, knockback velocity 500 px/s on regular enemies (bosses not pushed). The hero
    keeps moving during the jump; the landing point is where he is at 600 ms.
    — src/game/systems/skills/TitansCleave.ts:152-226, src/data/specialSkills.rules.ts:111-123
68. Arrow Storm: Throwing clip; at 200 ms the bow leaves the hand (weapon hidden, basic attacks
    suppressed), flies 150 ms to the orbit start (right of the hero, or left when facing left),
    orbits 2400 ms (3 clockwise turns, radius fixed 50 px, relative to the hero's live position),
    then returns 200 ms to the hand. During the orbit it fires 48 arrows (one every 50 ms, from the
    orbit offset of each arrow's own time, straight outward): speed 400 px/s, lifetime 1600 ms, 2
    pierces, 4 × atk, crit rolled per arrow at fire time; a full projectile pool skips an arrow.
    The spinning bow (4π rad/s) also hits every enemy and boss whose centre is within 35 px of it
    for 8 × atk, each target at most once per orbit turn (3 per cast). A long frame carries into the
    next phase. — src/game/systems/skills/ArrowStorm.ts:110-283, src/data/specialSkills.rules.ts:78-108
    **Changed by 036:** the arrow carries pre-crit damage and the crit is rolled at each arrow hit, on the combat stream (moved from the skills stream); the Storm has no `random` parameter.
69. Void Blink, aiming: world time scale 0.2 (all systems that take `effectiveDelta`), and every frame
    every alive regular enemy's and every alive projectile's body velocity is multiplied by 0.2. A
    cyan circle (radius 52, scale 1 → 0.25 over the window, alpha pulse 960 ms) and a lightning bolt
    every 110 ms (raw time) show the charge. The next `pointerdown` anywhere on the game canvas
    picks the world point; after 2000 ms of raw play time without one, an automatic target is picked.
    — src/game/systems/skills/VoidBlink.ts:220-264, src/game/systems/skills/VoidBlink.ts:284-321
70. Void Blink, auto target: up to 16 points uniformly sampled (skills stream, x then y) inside the
    camera view inset by 24 px and clamped to ±1450; the first ≥ 200 px from the hero wins, else the
    last sample; empty inset → un-inset view; both empty → hero position clamped.
    — src/game/systems/skills/VoidBlink.ts:418-428, src/game/util/pickAutoBlinkTarget.ts:53-77
71. Void Blink, execute: if the run ended, targeting is only torn down. Otherwise the point is clamped
    to ±1450 px, pushed out of obstacles (hero radius 13), a departure flash plays at the old place
    (260 ms), the hero teleports there with zero velocity, the landing art starts, a 2000 ms damage
    shield starts, then one area hit: radius 200 px, 10 × atk, no knockback; then time scale returns
    to 1 and the cooldown hold is released (the 5000 ms countdown starts only now).
    — src/game/systems/skills/VoidBlink.ts:443-497
72. Blink shield: while up (2000 ms of game time after each landing) the Mage takes no touch, swing,
    bolt or blast damage and the touch window is not spent. — src/game/systems/skills/VoidBlink.ts:198-200,
    src/game/scenes/RunScene.ts:1550-1620
73. `clear()` (run end, victory, final boss kill) stops every special mid-way: no damage, arrow or art
    after it; an open Blink restores time scale 1 and releases the hold; a Storm brings the bow back.
    — src/game/systems/SpecialSkillSystem.ts:196-200

### G. Hero damage intake (Defense since 036)

74. Every hit on the hero goes through `takeDamage(amount)`: `hp = max(0, hp − amount)`, 90 ms of
    alpha 0.55, camera shake 60 ms at 0.002, a 100 ms white flash (restarted by overlapping hits).
    `def` is never read. — src/game/entities/Player.ts:346-352, src/game/scenes/RunScene.ts:1559-1562
    **Changed by 036:** `def` is read: every hit goes through `damageTaken(raw, def) = max(1, round(raw × 100 / (100 + def)))` (`heroCombat.rules.ts`, `DEFENSE_K = 100`) before `takeDamage`; a raw hit of 0 or less costs no HP. Blocked hits deal nothing, as before.
75. Touch damage: one 400 ms window shared by all enemies and bosses; a dead or frozen enemy, or the
    victory collection, never hits nor starts it; the window counts raw play time. Only melee
    regular enemies touch or swing: non-melee ones (`traits.melee` false: shaman, bomber) never do
    (added in verification).
    — src/game/util/touchDamage.ts:4-35, src/game/scenes/RunScene.ts:1581-1620, src/game/scenes/RunScene.ts:1249
    **Changed by 036:** touch damage is reduced by Defense (behaviour 74).
76. Axe swing damage (melee regular enemies only): once per swing while the swing window is active
    and the hero is in the axe circle, then a 50 ms hero hurt cooldown; both touch and swing can land
    in the same frame. Bolts and blasts apply raw damage with no window or cooldown.
    — src/game/scenes/RunScene.ts:1600-1629, src/game/scenes/RunScene.ts:1550-1557
    **Changed by 036:** swing, bolt and blast damage are reduced by Defense (behaviour 74).
77. Heal: `hp = min(maxHp, hp + amount)`; returns whether the rounded HP changed (drives the throttled
    `run:hp-changed`). — src/game/entities/Player.ts:358-362
78. Death is checked at the end of each active frame: `hp ≤ 0` ends the run. — src/game/scenes/RunScene.ts:1276-1278

### H. XP gems

79. A killed enemy (not a splitter) or boss drops one gem worth its `xpValue`. A full gem pool grants
    the XP at once. Gem tier by value: green < 3, blue 3–4, gold ≥ 5 (gold drawn 12 px, others 10 px).
    — src/game/systems/XpSystem.ts:62-73, src/data/xpGems.rules.ts:6-14, src/game/entities/XpGem.ts:5-6,
    src/game/entities/XpGem.ts:86-93
80. Every gem flies toward the hero from the moment it spawns at 320 px/s (no pickup-radius gate,
    flies over obstacles) and is collected within 18 px of the hero's centre.
    — src/game/systems/XpSystem.ts:12-19, src/game/systems/XpSystem.ts:102-127

### I. Hero aura

81. The aura step is the lowest item level among the 5 class slots (weapon, armor, helmet, gloves,
    boots) if all are filled and the lowest is ≥ 11, else none; amulet and ring never count.
    — src/data/heroAura.rules.ts:7-36, src/data/items.catalog.ts:169
82. In the run, one additive `glow_mask` sprite at local (0, −4) behind every hero layer, tinted the
    step colour, base scale `(44/64) × runScale`, tweened from 0.9 × base scale and `runAlphaMin` to
    base scale and `runAlphaMax`, `runPulseMs` per half, Sine.InOut, yoyo, forever. Rebuilt only when
    the step changes. — src/game/entities/Player.ts:418-487, src/styles/tokens.ts:322-332
83. Weapon and armor outlines (+6 and up) are rebuilt only when their glow step key changes (art:
    area 05). — src/game/entities/Player.ts:437-443

### J. Passive skill tree (meta, per hero)

84. 28 nodes: root Vitality (4 ranks) → 3 mutually exclusive branches (Might, Guard, Swiftness; 3
    nodes × 5 ranks each) → each ends in an exclusive fork of 2 specializations (3 nodes × 10 ranks).
    Every root-to-leaf path is 4 + 15 + 30 = 49 ranks = the points of levels 2..50.
    — src/data/passiveSkills.config.ts:3-13
85. Points: one per hero level above 1; unspent = `max(0, level − 1 − Σ ranks)` (derived, never
    stored). — src/data/passiveSkills.rules.ts:21-29
86. A rank-up is allowed when (checked in order) the node exists, is below max rank, is not
    fork-locked (no ancestor-or-self has a ranked sibling), its parent is at max rank, and ≥ 1 point
    is unspent. — src/data/passiveSkills.rules.ts:35-74
87. Tree bonus = Σ over nodes of `effectPerRank × min(rank, maxRank)`, each stat rounded to 6
    decimals before summing. — src/data/passiveSkills.rules.ts:85-100
88. The client checks the same rule before asking the server; the server re-checks
    (`actions.service.ts`) and derives points. View states: available / maxed / forkLocked /
    waiting (prerequisites or unknown) / noPoints; the first rank of a fork node asks for
    confirmation (which branches it locks). — src/composables/usePassiveSkillTree.ts:56-120,
    server/src/player/actions.service.ts:268-269, server/src/player-core/player-state.service.ts:235-239

### K. Hero levels (meta)

89. Hero level 1..50 from accumulated hero XP via a cumulative table; XP keeps accumulating past 50.
    Progress ratio is 1 at the cap. Bad XP (non-finite or ≤ 0) counts as 0.
    — src/data/heroes.config.ts:57-67, src/data/heroes.config.ts:119-140
90. Hero XP for a run (server-side at finish): `round(154.6 × stageTimeMs / 60000) × (victory ? 2 : 1)`,
    then × the run's `xpFactor` (decided at run start) and rounded. Surrender = not a victory.
    — src/data/heroes.config.ts:164-165, server/src/runs/runs.service.ts:322-333
91. XP factor: 1 if the hero cleared nothing; else `max(0.1, 0.75^max(0, highestCleared − stage − 2))`.
    — src/data/heroes.config.ts:171-180, server/src/runs/runs.service.ts:463-466

### L. Damage numbers

92. A pool of 100 text labels; a hit with all busy shows no number. Normal: "N", 13 px, #ffe566,
    720 ms, scale 1 → 0.85. Crit: "N!", 20 px, #ff5522, 800 ms, scale 2 → 1.2. Spawn at
    (x ± up to 14 px random jitter, y − 8); rises 44 px; alpha 1 → 0; ease-out cubic; stepped on the
    raw frame delta. Stroke black 3 px, font "Arial Black". — src/game/systems/DamageNumberSystem.ts:4-121

### M. Balance model (test and report only; the game never calls it)

93. `combatBalance.rules.ts` builds reference heroes (base: level 1, common +0 class weapon; band-geared:
    full 7-slot set of the stage's balance tier at +0, points spent along each class's damage order),
    and computes expected hit `round(atk × weaponMult) × (1 + min(0.5, max(0, crit)) × (critDmg − 1))` (**Changed by 036:** was `clamp(crit,0,1)`),
    attacks/s `attackSpeed × 1000 / cooldownMs`, time to kill `enemyHp / (expectedHit × attacks/s)`,
    hits to kill, and a text report. — src/data/combatBalance.rules.ts:21-388

## Formulas and constants

### Stats

- Base stats: atk 10, hp 100, def 0, moveSpeed 220 px/s, attackSpeed 1 (multiplier), critChance 0.05
  (fraction), critDmg 1.5 (multiplier), pickupRadius 80 px. — src/types/character.ts:23-32
- Permanent: `stat = base + classBase + levelBonus + Σ scaledItem + treeBonus`, then options:
  percentage stats `round2(stat × (1 + pct/100))` (atk, hp, def, moveSpeed, attackSpeed,
  pickupRadius), point stats `round2(stat + points/100)` (critChance, critDmg); an option total of
  0 leaves the stat unrounded. — src/data/characterStats.rules.ts:48-73, src/data/itemOptions.rules.ts:110-128
- Item scaling: `round2(baseStat × (1 + 0.1 × itemLevel))`. LEVEL_SCALE_PER_LEVEL = 0.1.
- Hero level bonus: `round2((clamp(L,1,50) − 1) × growth)`. At level 50: Warrior hp +392, def +24.5;
  Mage hp +98, atk +49, critChance +0.49, critDmg +2.45; Archer hp +98, moveSpeed +147, attackSpeed +2.45.
- In-run passives (Σ = perLevel × level, unrounded): `atk × (1+Σatk)`, `attackSpeed × (1+Σas)`,
  `moveSpeed × (1+Σms)`, `round(hp × (1+Σhp))`, `critChance + Σcc`, `critDmg + Σcd`.
- Active cooldown factor: `max(0.5, 1 − 0.06 × focusLevel)` (ACTIVE_COOLDOWN_FLOOR = 0.5).
- Player maxHp = `round(stats.hp)`.

### Damage, crit

- Crit: `rng() < critChance` (critChance can exceed 1 → always crit; no clamp in game code). **Changed by 036:** `rng() < critRollChance(critChance)`, kept between 0 and 0.5; crit damage unchanged; one roll per target hit.
- Basic attack hit: `max(1, round(atk × damageMultiplier × (crit ? critDmg : 1)))`.
- Skill hit (actives and specials): `max(1, round(atk × multiplier × (crit ? critDmg : 1)))`.
- Enemy defence: none. Hero defence: none (def is never read). **Changed by 036:** hero defence: `taken = max(1, round(raw × 100 / (100 + def)))`.
- Lifesteal heal per hit: `damageDealt × lifesteal` accumulated; heal `floor(carry + 1e-9)` whole points.
- Freeze: `rng(effects) < freezeChance`, regular enemies only, duration FREEZE_DURATION_MS = 1500 ms.

### Basic attack config (src/data/basicAttack.config.ts:40-77)

| type | cooldownMs | damageMultiplier | range px | count | piercing | arcDeg | knockback px |
|---|---|---|---|---|---|---|---|
| sword | 700 | 1.5 | 90 | 1 | 0 | 90 | 24 |
| bow | 1000 | 1.0 | 520 | 1 | 0 | 0 | 0 |
| staff | 1100 | 1.7 | 480 | 1 | 0 | 0 | 0 |
| none | 600 | 0.6 | 70 | 1 | 0 | 90 | 0 |

- Effective period: `cooldownMs / max(0.1, attackSpeed)`.
- SWORD_KNOCKBACK_DISTANCE_PX = 24, SWORD_KNOCKBACK_DURATION_MS = 120 (slide speed 0.2 px/ms).
- Bow: PROJECTILE_SPEED 540 px/s, PROJECTILE_RANGE_MS 1400 ms (≈ 756 px), SPREAD_DEG 14,
  MIN_START_TO_TARGET_PX 1, PENDING_SLOTS 16, fallback start offset 18 px, release delay 80 ms.
- Staff chain reach: `0.7 × range` (336 px).
- Fist VFX: 220 ms, depth 12, tint 0xffd6b0.
- Missing weapon info fallback: none / cooldown 1000 / range 260.
- Sword slash placement: `reachScale = range / (0.4525 × frameWidth)`,
  `acrossScale = reachScale × arcDeg / 90`; facing right: rotation `aim + 3.37 rad`, scaleY −across;
  facing left: `aim − 3.37 rad`, scaleY +across. — src/data/swordSlash.rules.ts:26-46

### Projectiles

- Arrow drawn length 36 px; scale `36 / sourceWidth`; hit half length/width = opaque size × scale / 2;
  body radius `ceil(√(hl² + hw²)) / scale` texture px.
- Skill body radii: dagger 12, daggerMega 13.5, shuriken 12, fireball 42, wind 30 px.
- Fireball drawn size 102 px. Dot: 10 px, radius 5, scale crit ? 1.35 : 1 (**Changed by 036:** the projectile has no crit flag; the scale is `opts.scale ?? 1`).
- Boomerang: out speed `speed × (1 − 0.7 × t/outMs)`; return speed `1.1 × speed`; catch 24 px;
  max flight 2500 ms.

### Active skills (src/data/activeSkills.config.ts)

- ACTIVE_TARGET_RANGE_PX 520, ACTIVE_SPAWN_OFFSET_PX 18.
- Fan angle: count ≤ 1 → base; spread ≥ 360 → `index/count × 2π` (ignores base); else
  `base − spread/2 + spread/(count−1) × index`.
- Meteor: METEOR_STRIKE {cooldownMs 1800, multiplier 4.0, count 4, explosionRadius 110}; fall 600 ms;
  offset (−260, −420) px; stagger 120 ms; repeat offset 24 px; grid half 480 px, cell 96 px (10 × 10);
  boss weight 10; shadow scale 0.2 → 1, alpha 0.15 → 0.45 (linear); pools: explosions 16, meteors 8.
  Fall point `target + offset × (1 − clamp(p,0,1))`.
- Shuriken: spin 14 rad/s; throw lifetime 2200 ms; bounce lifetime 700 ms; split {count 4, bounces 1,
  multiplier 0.8, sizePx 24, rangeMs 600}; split speed = L5 speed (620); split queue 16.
- Toxic: stack offset 15 px; fallback distance 140 px; poison memory 1000 ms; sprite pool 16; ≤ 4 pools
  per cast; hit ellipse y scale 0.42; Venom Bloom {radius 55, durationMs 2000, tickMs 450, multiplier 0.5};
  bloom min interval 250 ms; bloom queue 8. Ticks per pool = `floor(duration / tick)`: L1 6, L2 7, L3 7,
  L4 8, L5 10, bloom 4. `ticksDue = max(0, floor(t/tick) − floor(max(0, t − step)/tick))`.
- Typhoon {intervalMs 750, lifeMs 1500, speedPxPerS 110, radiusPx 60, tickMs 250, multiplier 1.4};
  6 ticks (ages 0..1250 ms); pool 5. Position `start + dir × 110 × age/1000`.
- Golden Ward: spark hit radius 7.2 px; re-hit after 0.9 turn:
  `rehitMs = 0.9 × 2π × 1000 × cooldownFactor / spinRadPerS` (L1 3534.292 ms, L2 2976.246, L3 2570.394,
  L4 2261.947, L5 1884.956 at factor 1); band half width 9 px; band multiplier 0.7; band re-hit
  `250 ms × cooldownFactor`; orb spin 0.96 rad/s (look); 36 orbs; boss body radius 50 px; max sparks 5
  (`wardHitMs` has 6 slots, slot 5 = band).
- Ward touch half angle: `acos((R² + d² − r²) / (2Rd))` with R = orbit, d = target distance,
  r = reach; −1 when cosine > 1; π when cosine ≤ −1; at d = 0 → π if r ≥ R else −1. Band test
  `|d − R| ≤ reach`.

### Special skills (src/data/specialSkills.config.ts)

- Damage multipliers: Cleave 12, Blink 10, Storm arrow 4, Storm bow 8.
- Cleave radius 220 px, knockback 500 px/s; jump 600 ms (rise 400), height 55 px; shadow min scale
  0.5; shake 250 ms × 0.004; crack 8 frames @ 24 fps + hold 200 + fade 500 ms; dust ring 400 ms
  (scale 0.2 → 1, alpha 0.6 → 0); spikes 8 at 110 px + 12 at 190 px (outer delayed 100 ms, half-step
  turned), rise 12 frames @ 30 fps, hold 250 ms, sink @ 40 fps. Impact art ends at 1050 ms.
- Blink: time scale 0.2; window 2000 ms; auto min distance 200 px; view margin 24 px; world clamp
  ±1450 px; blast radius 200 px; circle radius 52 px, scale `max(0.25, 0.25 + 0.75 × (1 − share))`,
  alpha `0.35 + 0.65 × (0.5 − 0.5 cos(2π ms / 960))`; bolt every 110 ms reaching circle radius + 40 px;
  departure 260 ms (scale `1 + 0.6e`, alpha `1 − e`, e = 1 − (1 − t)³); landing 10 frames @ 24 fps
  (≈ 416.67 ms); shield 2000 ms, fades over its last 300 ms (alpha 0.85 × fade).
- Storm: release at 200 ms; fly-out 150 ms; orbit 2400 ms; 3 turns; radius 50 px (min = max = 50);
  clockwise; 16 arrows per turn (48; step 50 ms); arrow speed 400 px/s; lifetime 1600 ms; pierce 2;
  return 200 ms; bow hit radius 35 px; bow spin 4π rad/s. Orbit offset
  `angle = start + 2π × 3 × t/2400`, `radius = 50 + 0 × sin(πt/2400)`.
- Special cooldown: `round(5000 × (1 − reduction))` ms; DEFAULT_COOLDOWN_MS 5000; emit interval 100 ms.

### Level-up, offers, XP

- MAX_SKILL_LEVEL 5, ACTIVE_SLOTS 6, PASSIVE_SLOTS 6, OFFER_SIZE 3, CHEST_UPGRADES 3.
- Run XP: RUN_XP_BASE 30, RUN_XP_STEP 15; `required(L) = round((30 + 15(L−1)) × scale)`
  (unscaled L1..10: 30, 45, 60, 75, 90, 105, 120, 135, 150, 165).
- Stage XP scale: `expectedStageXp(stage, diff) / expectedStageXp(1, normal)`; expectedStageXp sums,
  per second 1..floor(stageLength/1000), `(newScheduledSpawns) × meanSlotXp(t)` plus every timeline
  event except mini-bosses (`count × xp`, "mix"/"elite" events use meanSlotXp at their start);
  bosses not counted; cached per stage+difficulty. — src/data/runLevel.rules.ts:26-66
- Fallbacks: FALLBACK_HEAL_SHARE 0.3 of maxHp; FALLBACK_GOLD_BASE 40 (through goldForKill).
- XP gem: collect radius 18 px, magnet 320 px/s, step `d/(|d| + 0.001) × 320 × dt`.
  Tiers: blue ≥ 3, gold ≥ 5.
- Skill chest: bosses [1, 2], offset +48 px x, tint 0x7fe3ff, pool 2, pop-in 340 ms Back.Out from
  scale 0.15, pulse to 1.12 every 700 ms half-period.

### Hero touch/damage intake

- TOUCH_HURT_COOLDOWN_MS 400 (shared window); PLAYER_HURT_COOLDOWN_MS 50 (after an axe hit).
- Hurt feedback: alpha 0.55 for 90 ms; shake 60 ms × 0.002; white flash 100 ms.

### Hero levels (meta)

- MAX_HERO_LEVEL 50; HERO_XP_PER_STAGE_MINUTE 154.6.
- Cost of level L → L+1: `100 + 10 × round(10.05 × L^2.76 × e^(−L/18) / 10)`.
  L1..49: 110, 160, 280, 470, 750, 1110, 1560, 2100, 2720, 3420, 4180, 5010, 5890, 6830, 7800, 8800,
  9830, 10880, 11930, 13000, 14060, 15110, 16150, 17180, 18180, 19160, 20110, 21030, 21910, 22760,
  23560, 24330, 25050, 25730, 26360, 26950, 27500, 27990, 28450, 28860, 29220, 29540, 29820, 30060,
  30250, 30400, 30520, 30600, 30640.
- Cumulative XP to reach L1..50: 0, 110, 270, 550, 1020, 1770, 2880, 4440, 6540, 9260, 12680, 16860,
  21870, 27760, 34590, 42390, 51190, 61020, 71900, 83830, 96830, 110890, 126000, 142150, 159330,
  177510, 196670, 216780, 237810, 259720, 282480, 306040, 330370, 355420, 381150, 407510, 434460,
  461960, 489950, 518400, 547260, 576480, 606020, 635840, 665900, 696150, 726550, 757070, 787670,
  818310.
- Run hero XP: `round(154.6 × ms/60000) × (win ? 2 : 1)`; a full 15-minute stage = 2319 (loss/surrender)
  or 4638 (win), before the factor.
- XP factor: MATERIAL_FACTOR_FULL_STAGES 2, MATERIAL_FACTOR_STEP 0.75, MATERIAL_FACTOR_FLOOR 0.1.

### Aura

- AURA_FIRST_LEVEL 11; GLOW_TEXTURE_SIZE 64; HERO_AURA_BASE_SIZE 44; HERO_AURA_Y −4.
- AURA_STEPS (step: colour, runScale, alphaMin, alphaMax, runPulseMs): 11 #CC44FF 1.6 0.25 0.4 1600;
  12 #FF44CC 1.8 0.3 0.48 1400; 13 #FF8833 2.0 0.35 0.56 1200; 14 #FFCC22 2.2 0.42 0.65 1000;
  15 #FFF2A0 2.5 0.5 0.78 800. — src/styles/tokens.ts:322-328

### Damage numbers

- POOL_SIZE 100, rise 44 px, normal 720 ms / crit 800 ms, depth 22, normal end scale 0.85, crit
  2 → 1.2, sizes 13 px / 20 px, colours #ffe566 / #ff5522, jitter ±14 px, spawn y − 8,
  ease `1 − (1 − t)³`.

## Data

- **src/data/heroes.config.ts — HERO_CONFIGS** (3 rows): `{id, name, description, baseStats: StatBlock,
  levelGrowth: StatBlock, specialSkill: {id, name, cooldownMs}}`.
  - warrior: baseStats {hp 60, def 5}, growth {hp 8, def 0.5}, titans_cleave "Titan's Cleave" 5000 ms.
  - mage: baseStats {atk 10, critChance 0.1, critDmg 0.5}, growth {hp 2, atk 1, critChance 0.01,
    critDmg 0.05}, void_blink "Void Blink" 5000 ms.
  - archer: baseStats {moveSpeed 30, attackSpeed 0.5}, growth {hp 2, moveSpeed 3, attackSpeed 0.05},
    arrow_storm "Arrow Storm" 5000 ms.
- **src/data/activeSkills.config.ts** — per-level tables, row index = level − 1:
  - TWIN_FANG_LEVELS (5 rows): cooldownMs 900→500, multiplier 0.6→1.2, count 3/3/5/5/7, spreadDeg
    28/28/44/44/24, speed 650→800 px/s, rangeMs 900→1100, pierces 0 (L1–4) / 2 (L5), lengthPx 45–57,
    look "dagger" / "daggerMega".
  - FIREBALL_LEVELS (4 rows, L1–4): cooldownMs 2000→1400, multiplier 1.6→2.5, count 1/1/2/2, spreadDeg
    0/0/16/16, speed 380→440, rangeMs 1400→1700, explosionRadius 60/70/75/85. L5 = METEOR_STRIKE object.
  - SHURIKEN_LEVELS (5 rows): cooldownMs 1400→900, multiplier 0.9→1.5, count 1/1/2/2/3, spreadDeg
    0/0/12/12/16, bounces 2/3/3/4/7, bounceRangePx 220→320, speed 520→620, sizePx 28–36.
  - TOXIC_POOL_LEVELS (5 rows): cooldownMs 3000→2200, tickMultiplier 0.35→0.6, tickMs 500/500/500/450/450,
    durationMs 3000→4500, radius 30/32.5/35/40/90, poolsPerCast 1/1/2/2/2.
  - WIND_BOOMERANG_LEVELS (4 rows, L1–4): cooldownMs 1800→1350, multiplier 0.8→1.1, count 1/1/2/2,
    spreadDeg 0/0/20/20, outMs 450→520, speed 600→660, sizePx 72→81. L5 = TYPHOON object.
  - GOLDEN_WARD_LEVELS (5 rows): sparkCount 2/3/4/5/3, multiplier 1.05/0.88/0.83/0.78/1.0,
    orbitRadiusPx 48 (all), spinRadPerS 1.6/1.9/2.2/2.5/3.0.
- **src/data/skills.catalog.ts — SKILL_DEFINITIONS** (15): 6 actives `{kind "active", cardKey, title,
  megaName, description, pairKey, rarity "epic", weight 10, levelDescriptions[5]}`; 7 passives
  `{kind "passive", cardKey, title, stat, perLevel, pairKey, rarity, weight, description,
  levelDescriptions[5]}`; 2 fallbacks `{kind "fallback", cardKey, title, description, rarity "common"}`.
  - Actives (pair, Mega): twin_fang ↔ swift_feet (Blade Fury), fireball ↔ might (Meteor Strike),
    shuriken ↔ critical_eye (Storm Star), toxic_pool ↔ deadly_strikes (Venom Bloom), wind_boomerang ↔
    haste (Typhoon), golden_ward ↔ vitality (Divine Halo).
  - Passives (stat, perLevel, rarity, weight): might atk 0.06 common 10; haste attackSpeed 0.05
    uncommon 10; swift_feet moveSpeed 0.06 common 10; vitality hp 0.1 common 10; critical_eye
    critChance 0.03 rare 10; deadly_strikes critDmg 0.2 rare 10; focus activeCooldown 0.06 rare 8
    (pair null).
  - Fallbacks: fallback_heal "Recovery" ("Restore 30% of your max HP."), fallback_gold "Gold Purse".
- **src/data/passiveSkills.config.ts — PASSIVE_SKILL_NODES** (28): `{id, name, description,
  effectPerRank: StatBlock, maxRank 4|5|10, parent: id|null, branch, tier 0..6, icon (emoji),
  pos {x, y} on a 300 × 760 canvas}`. Structure: vitality (root, Core) → Might: strength → precision →
  ferocity → {Berserker: fury → frenzy → rampage | Assassin: deadeye → lethality → flurry}; Guard:
  toughness → iron_skin → endurance → {Juggernaut: colossus → bulwark → titan | Warden: fortress →
  vigor → retaliation}; Swiftness: quickstep → magnetism → tempo → {Ranger: fleet_foot → rapid_fire →
  keen_eye | Scavenger: wide_reach → momentum → fortunes_edge}. Effects are small flat StatBlocks
  (e.g. +2 atk, +0.01 critChance, +8 hp, +1 def, +6 pickupRadius per rank). Also PASSIVE_NODE_MAP,
  getPassiveNode, TREE_CANVAS {300, 760}.
- **src/data/specialSkills.config.ts / activeSkills.config.ts** — scalar tuning constants (listed above).
- **src/data/combatBalance.rules.ts** — DAMAGE_PASSIVE_ORDER (warrior: vitality 4, strength 5,
  precision 5, ferocity 5, fury 10, frenzy 10, rampage 10; archer and mage: same trunk then deadeye 10,
  lethality 10, flurry 10); REFERENCE_CARD_BUILDS at minutes 3/6/9/12; CARD_BUILD_TOLERANCE 0.05.
- **src/styles/tokens.ts — AURA_STEPS** (5 rows, listed above; lobby fields belong to area 07).
- Types: StatKey/StatBlock/CharacterStats/RunEffects (src/types/character.ts); PassiveSkillNode,
  SkillCard, SkillEffect, RunBuild, ActiveSkillId, PassiveSkillId, card definitions (src/types/skills.ts).

## Inputs and outputs

Inputs (into this area):
- `cmd:start-run.equippedWeapon` → BasicAttackSystem seed; loadout (`phaserBridge.getLoadout()`:
  heroId, stats, inventory, equipped, effects) → Player, HitEffects, special cooldown.
- `cmd:sync-loadout` → stats (before start only), effects (before start), appearance (always).
  **Changed by 038:** the loadout now rides `cmd:start-run` (`data.loadout`, from the server's start answer or the saved run) and the run reads only that; `cmd:sync-loadout` reaches the idle lobby scene only, and Vue does not send it while a run is in progress.
- `cmd:use-special-skill` (HUD button; SPACE key in RunScene) → SpecialSkillSystem.
- Phaser `pointerdown` (once, while the Blink aims) → Blink target (pointer.worldX/Y, downTime).
- `cmd:select-levelup-card {cardKey}` → LevelUpDirector pick.
- `cmd:close-skill-chest` → clears the "skillChest" pause reason.
- `cmd:debug-grant-xp {amount?}` (dev) → `grantXp` (missing XP when omitted; ignores ≤ 0 / non-finite).
- Kill handler → `ActiveSkillSystem.onEnemyKilled` (Venom Bloom), `XpSystem.spawnGem`,
  `SkillChestSystem.dropForBoss`.
- RNG streams: `combat` (basic crits, active crits, toxic fallback angle, typhoon direction), `skills`
  (special crits, Storm arrow crits, auto-blink; **Changed by 036:** Storm arrow crits moved to `combat`, and basic-attack crits there are rolled per target hit), `levelup` (offers, chest), `effects` (freeze). Visual
  jitter / blink bolts use `Math.random`.

Outputs:
- `run:special-cooldown {remainingMs, cooldownMs}` (≤ 10 Hz + on ready + on cast + run start).
- `run:levelup-offer {cards: SkillCard[], build: RunBuild}`, `run:levelup-applied {cardKey}`,
  `run:skill-chest-opened {upgrades, build}`, `run:skill-mega {weaponId}`.
- `run:xp-changed {xp, needed, level}`, `run:stats-changed {stats}` (hp = maxHp), `run:hp-changed
  {hp, max}` (via RunScene, throttled 100 ms for heals; also sent at once on every hero hit and
  re-sent every 100 ms of frame time, HP_EMIT_INTERVAL_MS, src/game/scenes/RunScene.ts:158-159,
  src/game/scenes/RunScene.ts:1251-1262 (added in verification)).
- `run:enemy-killed {x, y, xp}` (RunScene; splitter reports xp 0).
- Pause reasons "levelUp" / "skillChest" (PauseReasons, area 01); snapshot hook on offer build and on
  chest open.
- Kill callbacks `onEnemyKilled(enemy)`, `onBossKilled(boss)`, `onDamageDealt(x, y, amount, isCrit)`
  (damage numbers) from every damage source.
- Server contract (area 08): rank-up request (`rankUpSkillNode(nodeId)`), server re-checks
  `canRankUpNode`; server snapshots the loadout stats at run start; server awards hero XP at finish.

## Timings and order

Per active frame (RunScene.update, src/game/scenes/RunScene.ts:1192-1278), with
`simDelta = delta × debugSpeed`, `effectiveDelta = simDelta × timeScale` (0.2 while the Blink aims):
1. `player.move(input, effectiveDelta)` (aim, position, obstacles, hurt-alpha countdown).
2. Arena constrain; `enemies.update(effectiveDelta)` (sets enemy velocities, knockback slides).
3. Enemy bolts, abilities, `projectiles.update(effectiveDelta)` (lifetimes; Fireball `onExpired`).
4. `specialSkills.update(simDelta)`: cooldown → Blink (raw delta; scales enemy and projectile
   velocities while aiming) → Cleave and Storm (`simDelta × timeScale`).
5. Damage numbers (raw delta), lightning, hit sparks, sword slashes.
6. `basicAttack.update(effectiveDelta)`, then `activeSkills.update(effectiveDelta)` (pick order).
7. `xpSystem.update` (gem homing/collection → level-up may trigger and pause mid-frame),
   gear drops, `skillChests.update()` (may open a chest), boss director, stage director.
8. Hurt cooldown and touch window tick on `simDelta`; HP/combat emits; death check last.

Physics overlaps (projectile hits, hero contact) run inside the Arcade step, which Phaser runs before
`scene.update` each frame; velocities set during step N apply in step N+1.

Within a skill:
- Basic attack: cooldown check → strategy executes (bow: animation now, arrows +80 ms; staff/melee:
  damage → visuals → `playAttack` → kills).
- Area hits: enemies loop → bosses loop → kills handed over (enemies first, then bosses).
- Titan's Cleave landing: lift/clip end → shadow hidden → impact art starts → area hit LAST (a final
  boss kill may call `clear()` synchronously).
- Void Blink execute: clamp → obstacle push-out → departure flash → teleport → landing art → shield →
  area hit → tear down (time scale 1, cooldown released).
- Arrow Storm orbit step: bow placed → due arrows fired → bow hit (after the arrows) → phase change.
- Shuriken splits and Venom Blooms are queued during hits and started at the start of the skill's
  next `update` (never inside a physics overlap or another kill loop).
- Level-up: XP set to `required − 1` → cards built → snapshot → pause → offer emitted. Pick: apply →
  level++ → XP 0 → new requirement → applied emitted → XP emitted → resume.
- Skill chest: chest freed → upgrades rolled → each built then applied (+ applied event) → snapshot →
  pause → chest-opened emitted.
- Kill handover order in RunScene: `activeSkills.onEnemyKilled` (bloom check) before `enemy.die()`.

## Edge cases

- Bow/staff with no target in range: the cooldown period is spent and nothing fires (unlike actives,
  which wait ready).
- Melee with nothing in the arc still plays the slash/fist VFX and the swing every period.
- Enemy closer than 1 px to the hero is always hit by melee; a boss closer than 1 px too.
- A target exactly at the range edge is not "nearest" (strict `<`), but Toxic Pool's own search uses
  `>` to skip, so a target exactly at 520 px is accepted there, and later candidates win ties
  (bosses win ties against enemies).
- Bow shots queued when combat ends never fire (`isDisabled` guard, timers removed). A 17th
  concurrent shot uses an uncancellable timer but still respects `isDisabled`.
- Projectile pool full: basic volley stops; active volley skips the missing projectile; Storm skips
  the arrow (still counted as fired).
- Fireball explodes on a shield block (at the contact point) and at its lifetime end; other skill
  projectiles end silently on a block.
- Meteor Strike: the crowd grid is the square ±480 px around the hero, but the aim range is a 520 px
  circle; a target within 520 px yet outside the square (e.g. 500 px straight right) is reached only
  through the fallback, which fires when the grid is empty (one meteor cell = that target).
- Toxic Pool always casts, even with no enemy (random spot 140 px away).
- Typhoon sends with or without enemies; full pool skips but the timer is spent.
- Golden Ward with Focus: spin speeds up and the re-hit windows shrink by the same factor.
- A target killed by the Divine Halo band is not also tested by the sparks; a spark kill stops further
  sparks on that target.
- `rollOffer` with nothing offerable returns [heal, gold, heal]; chest with no owned skills likewise.
- A Mega card for an active is only offered when its paired passive is owned; replaying a save skips
  that check.
- Restored offers with a now-unknown key are dropped whole; `restoreOffer` also drops it if no card  **Changed by 038:** a new or restarted run starts with the special skill ready; a resume restores the saved remaining cooldown (the full cooldown while a Void Blink target is held).
  can be built.
- The special skill is "ready" at every new, restarted or resumed run (cooldown not persisted).
- Arrow Storm `start()` while running first clears the previous cast.
- Void Blink after the hero died (scene still running the Died clip): the tap only tears targeting
  down.
- Void Blink landing inside an obstacle is pushed out; the blast follows the pushed point.
- A Blink tap is any `pointerdown` the Phaser canvas receives (`scene.input.once`).
- Blink shield is started before the blast so a final-boss kill that clears the skill also ends it.
- Hero HP can be fractional (fallback heal is `maxHp × 0.3`, lifesteal heals whole points); the HUD
  is told only when the rounded value changes.
- Gems collected after a level-up triggered in the same frame give no XP (see Oddities).
- Passive tree: `rankOf` treats non-finite / ≤ 0 ranks as 0; `computePassiveBonus` caps rank at
  maxRank; points never go negative.
- Hero level from XP: non-finite or ≤ 0 XP → level 1; level clamped to 50.

## Oddities

1. **Defence does nothing.** `def` is summed, displayed and sent in `run:stats-changed`, but no
   damage path reads it (touch, swing, bolts and blasts all apply raw damage). Warrior class bonus
   (def 5, +0.5/level), Guard/Juggernaut/Warden tree nodes and the def% item option have no combat
   effect. Already noted in specs/028-in-run-skills-rework/spec.md:17. — src/game/scenes/RunScene.ts:1546-1562,
   src/game/entities/Player.ts:78
   **Changed by 036:** fixed in the browser: Defense reduces every hit on the hero (behaviour 74); the stats panel shows the reduction.
2. **Crit chance is not clamped**: `rng() < critChance` means ≥ 1 always crits, so further crit
   chance is worthless (Mage reaches 100% around stage 30 per the 028 spec). Only the balance model
   clamps. — src/game/systems/attacks/ProjectileAttack.ts:74, src/data/combatBalance.rules.ts:256
   **Changed by 036:** the crit chance is capped at 50% everywhere it is rolled and shown, with no compensation (crit damage unchanged; the Mage hits less hard: mean hit about −14% on stage 10, −37% on stage 50; user decision 2026-11-16). The roll is per target hit for every attack, and the projectile `crit` flag is gone.
3. **Void Blink velocity scaling compounds on projectiles.** Each aiming frame multiplies every
   alive projectile's body velocity by 0.2, but projectile velocity is only set at fire (and at a
   ricochet turn / boomerang steer). Basic arrows, daggers, fireballs and shurikens in flight
   therefore almost stop (0.2ⁿ) and stay nearly still after the Blink ends until their lifetime runs
   out. Enemies are re-set each frame (correct 0.2× speed). — src/game/systems/skills/VoidBlink.ts:257-263
   **Changed by 039:** fixed; the Blink no longer touches any body velocity. Its 0.2 scale reaches projectiles through the game time the physics world is stepped on, so nothing stays slowed after the Blink ends.
4. **Bosses are not slowed by Void Blink**: the override only walks `enemies.all`; bosses set full
   velocity every frame, so they move at full speed while the world is at 0.2×. — src/game/systems/skills/VoidBlink.ts:250-255,
   src/game/entities/Boss.ts:159
   **Changed by 039:** fixed; the slow motion applies to the whole game time, so bosses move at 0.2× too.
5. **XP overflow is discarded**: reaching the threshold sets XP to `required − 1` and the pick resets
   it to 0; gems collected in the same frame after the trigger (and any XP while the offer or chest
   screen is open) are released without granting XP. — src/game/systems/LevelUpDirector.ts:156-164,
   src/game/systems/LevelUpDirector.ts:266
   **Changed by 036:** XP above the level's need, and XP collected after the trigger and before the pick, carries over (`carriedXp`, `isLevelUpDue` in `runLevel.rules.ts`); carried XP that fills the next level gives the next offer right after the pick.
6. **Focus floor 0.5 is unreachable**: one Focus at max level gives `1 − 0.3 = 0.7`; the
   TYPHOON_POOL_SIZE comment assumes 0.5. — src/data/runStats.rules.ts:10, src/data/activeSkills.config.ts:405
7. **Cleave knockback lasts about one physics step**: SkillHits sets body velocity 500 px/s, but the
   enemy's next `trackTarget` overwrites it (≈ 8 px at a 60 Hz step), unlike the sword's 120 ms slide.
   The comment calls it a knockback speed. — src/game/systems/skills/skillHits.ts:88-92
8. **Basic attack wastes its period with no target** (bow/staff), while actives wait ready; an enemy
   entering range can wait up to a full period. — src/game/systems/BasicAttackSystem.ts:100-124
   **Changed by 036:** the bow and staff keep a ready attack with no target and fire on the first step an enemy is in range, at most one attack held (`cooldownAfterAttempt` in `basicAttack.rules.ts`; `AttackStrategy.execute` returns whether it attacked).
9. **Two different "vitality"**: the in-run passive card key `vitality` (+10% max HP) and the passive
   tree root node id `vitality` (+5 HP/rank) share an id in different systems.
   — src/data/skills.catalog.ts:212, src/data/passiveSkills.config.ts:16
10. **Weapon info fallback differs from config**: Phaser's missing-info fallback uses none/1000 ms/260
    px; the config's none is 600 ms/70 px. `EquippedWeaponInfo.damage` is never used. — src/game/scenes/RunScene.ts:745-750
11. **Dead paths**: basic `count` and `piercing` are always 1 / 0, so the bow spread and staff chain
    never run and a basic arrow never pierces (RunScene's pierce-decrement branch does run, for Arrow
    Storm arrows with pierce 2); "dot" projectile look, `scale`, `tint`, pierce −1 ("Arcane Orb") are
    unused. — src/data/basicAttack.config.ts:40-77, src/game/entities/Projectile.ts:183-195
12. **Storm orbit radius "grows" by 0**: STORM_ORBIT_MIN_PX = STORM_ORBIT_MAX_PX = 50, so the sine
    term is dead. — src/data/specialSkills.config.ts:72-74
13. **Melee knockback ordering**: in-arc enemies are pushed before damage, the < 1 px case after
    damage (its sub-pixel offset is normalised, so it still pushes unless shorter than 1e-6 px).
    — src/game/systems/attacks/MeleeCleave.ts:69-88, src/game/entities/Enemy.ts:558-561
14. **MeleeCleave allocates** a `killedEnemies`/`killedBosses` array per swing (other strategies
    reuse members). — src/game/systems/attacks/MeleeCleave.ts:59, src/game/systems/attacks/MeleeCleave.ts:93
15. **Toxic Pool target search ties differ** from `nearestTarget` (edge inclusive, later/boss wins
    ties). — src/game/systems/actives/ToxicPool.ts:211-238
16. **Golden Ward spark memory slots are by spark index**, so after a level change (2 → 3 sparks …)
    the re-hit timers map to different sparks. — src/game/systems/actives/GoldenWard.ts:341-346
17. **Shield-blocked active projectiles**: the Fireball comment says "area damage ignores shields",
    true for the explosion; blocked daggers/shurikens/crescents end with no damage.
18. **Typhoon ticks within one frame all hit at the end-of-frame point** (a frame spanning two tick
    times hits twice at the same place). — src/game/systems/actives/WindBoomerang.ts:271-279
19. **VoidBlink's class comment says the Blink "multiplies every live physics body"**; the code only
    touches regular enemies and projectiles (see 3–4). — src/game/systems/skills/VoidBlink.ts:62-68
20. **`heroes.config.ts` comment "10% of baseStats + 2 HP"** matches the values but is not computed;
    the growth table is hand-written. — src/data/heroes.config.ts:20
21. **Hero XP factor reuses material-drop constants** (MATERIAL_FACTOR_*) rather than its own.
    — src/data/heroes.config.ts:1-5
22. **The cooldown "hold" for the Mage** means the 5 s cooldown starts only after the blink lands
    (up to 2 s of targeting), so the Mage's effective cycle is up to 7 s. — src/game/systems/SpecialSkillSystem.ts:139-143

## Files covered

- src/types/character.ts
- src/types/skills.ts
- src/data/heroes.config.ts
- src/data/basicAttack.config.ts
- src/data/activeSkills.config.ts
- src/data/activeSkills.rules.ts
- src/data/specialSkills.config.ts
- src/data/specialSkills.rules.ts
- src/data/passiveSkills.config.ts
- src/data/passiveSkills.rules.ts
- src/data/fallbackCards.config.ts
- src/data/skillOffers.rules.ts
- src/data/skills.catalog.ts
- src/data/skillChest.config.ts
- src/data/characterStats.rules.ts
- src/data/combatBalance.rules.ts
- src/data/heroAura.rules.ts
- src/data/runLevel.rules.ts
- src/data/runStats.rules.ts
- src/data/xpGems.rules.ts
- src/data/arrowHitbox.rules.ts
- src/data/swordSlash.rules.ts
- src/game/entities/Player.ts
- src/game/entities/Projectile.ts
- src/game/entities/HitListener.ts
- src/game/entities/XpGem.ts
- src/game/systems/ActiveSkillSystem.ts
- src/game/systems/BasicAttackSystem.ts
- src/game/systems/SpecialSkillSystem.ts
- src/game/systems/SkillCooldown.ts
- src/game/systems/LevelUpDirector.ts
- src/game/systems/XpSystem.ts
- src/game/systems/DamageNumberSystem.ts
- src/game/systems/SkillChestSystem.ts
- src/game/systems/HitEffects.ts
- src/game/systems/actives/activeHelpers.ts
- src/game/systems/actives/Fireball.ts
- src/game/systems/actives/GoldenWard.ts
- src/game/systems/actives/Shuriken.ts
- src/game/systems/actives/ToxicPool.ts
- src/game/systems/actives/TwinFang.ts
- src/game/systems/actives/WindBoomerang.ts
- src/game/systems/attacks/AttackStrategy.ts
- src/game/systems/attacks/HitscanLightning.ts
- src/game/systems/attacks/MeleeCleave.ts
- src/game/systems/attacks/ProjectileAttack.ts
- src/game/systems/skills/ArrowStorm.ts
- src/game/systems/skills/SkillRunner.ts
- src/game/systems/skills/TitansCleave.ts
- src/game/systems/skills/VoidBlink.ts
- src/game/systems/skills/skillHits.ts
- src/game/util/pickAutoBlinkTarget.ts
- src/game/util/touchDamage.ts
- src/game/util/math.ts
- src/composables/useCharacterStats.ts
- src/composables/usePassiveSkillTree.ts
- src/composables/useEquippedWeapon.ts
