# Brief 02: Hero and combat

Source: `docs/unity-rewrite/inventory/02-hero-combat.md`. This brief covers only what shapes the architecture. Numbers and per-level tables are in that file under "Formulas and constants" and "Data".

## Systems and who owns what

**Pure rules and data** (`src/data/`, partly copied byte for byte to `server/src/shared/data/`):
- Stat assembly (`computeCharacterStats`): base + class + hero level + scaled gear + tree, then item options. Used by the lobby, the run loadout, the server's run-start snapshot and the balance model.
- Hero level from hero XP (cap 50), hero XP per run, `xpFactor`: **computed by the server.**
- Passive tree rules (rank-up check, derived points, bonus): **the server re-checks every rank-up.**
- Client-only: run level curve (scaled by the stage's expected XP, from the spawn schedule and timeline of areas 03/04), offer and chest rolling, in-run passives, Focus factor, damage/crit formula, aura step, skill geometry helpers. The balance model (tests only) clamps crit to 1.

**Engine side:** `Player` (circle body r=13, immovable, clamped and pushed out of obstacles), `BasicAttackSystem` (bow projectile, staff hitscan, sword/fist wedge), `ActiveSkillSystem` (6 skills, own pools), `SpecialSkillSystem` + `SkillCooldown`, `LevelUpDirector` (run XP, offers, picks, chest upgrades, build save/restore), `SkillChestSystem`, `XpSystem` (homing gems), `HitEffects` (lifesteal, freeze), `DamageNumberSystem`, the shared `Projectile` pool.

**RunScene (area 01) owns** the frame loop, the physics overlaps (projectile→enemy/boss, enemy touch/swing→hero), kill handlers and pause reasons, and calls into this area. Basic projectile hits resolve in RunScene; skill projectile hits go to the skill's `resolveHit(projectile, target, isBoss, blocked)`, which says whether to release. Area hits loop all alive enemies, then bosses, and hand kills over after both loops. Every damage source feeds damage numbers, the hit listener (lifesteal, freeze) and kill callbacks; the bloom check runs before `enemy.die()`.

Gameplay timers hidden in visuals: the bow releases 80 ms after the swing (16 cancellable slots); Cleave deals damage on landing at 600 ms, where the hero is then; Storm's arrows and bow hits follow an orbit around the hero's live position; Meteors land 600 ms after a staggered start. They must run on the game clock and be cancellable by `clear()`/`disable()`, not be tweens.

## Data shapes and sizes

- **Heroes** (3, shared with server): `{id, baseStats, levelGrowth: StatBlock, specialSkill {id, cooldownMs}}`. StatBlock: atk, hp, def, moveSpeed, attackSpeed, critChance, critDmg, pickupRadius.
- **Basic attacks:** 4 types `{cooldownMs, damageMultiplier, range, count, piercing, arcDeg, knockback}`; count/piercing are always 1/0 (spread and chain never run).
- **Actives:** 6 × 5 levels; Fireball and Wind Boomerang switch mechanic at L5 (Meteor Strike, Typhoon).
- **Skill catalog:** 15: 6 actives (each paired with a passive that unlocks its Mega), 7 in-run passives, 2 fallbacks. 6 + 6 slots, max level 5, offers of 3, chests of 3.
- **Passive tree** (shared with server): 28 nodes `{id, effectPerRank, maxRank, parent, branch, tier, icon, pos}`, exclusive branches and forks, 49 points over levels 2–50. Hero XP table: 50 levels. Aura: 5 steps.
- The card `vitality` and the tree node `vitality` share an id (oddity 9): keep separate namespaces.

## Events in and out

In: start-run (weapon info, loadout: heroId, stats, effects); sync-loadout (stats before start only); use-special (HUD button, SPACE); one pointer-down while the Blink aims; select card; close chest; debug grant XP; kill callbacks.

Out: `special-cooldown` (≤ 10 Hz), `levelup-offer {cards, build}`, `levelup-applied`, `skill-chest-opened`, `skill-mega`, `xp-changed`, `stats-changed`, `hp-changed` (at once on a hit, throttled for heals), `enemy-killed`; pause reasons "levelUp"/"skillChest"; a snapshot on offer build and chest open. Server (area 08): rank-up, run-start stats snapshot, hero XP at finish.

## Ordering and timing rules

Frame order (inventory "Timings and order"): hero → enemies → projectiles → specials → visuals → basic attack → actives (pick order) → XP gems (a level-up may pause mid-frame) → chests → directors → hurt/touch windows → death check last. Overlaps run in the physics step before update; a velocity set in step N acts in N+1. The kept Cleave knockback relies on this: next-step steering overwrites it.

Clocks today: **raw** (special cooldown, Blink aim window, touch window, hurt cooldowns, damage numbers); **scaled** ×0.2 while the Blink aims (movement, enemies, projectiles, basic attack, actives, Cleave, Storm); **tweens**, which ignore the scale.

Cooldowns: basic `cooldown / max(0.1, attackSpeed)`, overshoot kept up to one period; actives `period × Focus factor`, re-read every frame, wait ready with no target (Toxic Pool and Typhoon always cast); specials 5 s minus an item option, and the Mage's is *held* until the Blink lands (oddity 22).

Hit order inside each skill is in the inventory ("Within a skill"); e.g. Blink: teleport → shield → blast, so a final-boss kill can `clear()` safely. Shuriken splits and Venom Blooms are queued during hits and started on the skill's next update, never inside an overlap or kill loop.

RNG streams (area 01): `combat` (basic/active crits, Toxic fallback angle, Typhoon direction), `skills` (special crits, Storm crits, Blink auto-target), `levelup` (offers, chests), `effects` (freeze); one crit roll per basic attack, one per target for skills; cosmetics use unseeded random. The inventory doesn't say the server re-derives these four (it does for loot/spawns/drops); keep them apart from loot streams regardless.

## State to save or sync

- **Server-owned:** hero XP (the level is derived), passive ranks per hero (points are derived, never stored), and the loadout stats snapshot. Per decision 3, the run uses the stats and `xpFactor` the server returns at start, and saves them with the run.
- **Mid-run save** (area 09): owned skills as a flat key list (one key per level, replayed without slot or pair checks), run level, XP, a pending offer, skill chests, HP. Today the special cooldown, active cooldowns, in-flight projectiles, bow timers, Blink state and queued splits or blooms are lost.

## Performance limits

- One projectile pool shared by basic, skill and Storm arrows (Storm alone fires 48 per cast); full pool skips the shot. Damage numbers: pool of 100, overflow shows nothing. Small fixed pools for Meteor, Typhoon, Toxic, bloom/split queues, chests (inventory "Formulas").
- Area hits, Golden Ward sparks (every frame), the Meteor grid and Toxic k-nearest scan **all** alive enemies; at 800–3,000 enemies they need the spatial lookup of areas 03/10. Arrows add a narrow-phase rectangle-vs-circle test.

## Platform and input assumptions

- Auto-aim: bow, staff and aimed actives hit the nearest target; sword and fist aim along the last movement direction. Fine on any input.
- **Void Blink** takes the next pointer-down anywhere on the canvas, else a random point in the camera view after 2 s. A mouse works; a gamepad needs a cursor, stick aim or auto only. The view follows screen size (decision 10), so bigger screens get a wider auto-target area.
- Special via HUD button or SPACE. Decision 14: keyboard and joystick combine, joystick only in a run. Partial stick = slower hero; keys give full speed.

## Oddity decisions that touch this area

1. **DEF reduces damage taken** (formula to design). All intake (touch, axe swing, bolts, blasts) goes through `takeDamage`; the Blink shield bypasses it. Warrior, Guard tree, plate and def% start to matter; the balance model needs it too.
2. **One clock:** no 60 Hz slowdown; physics and systems share one step; the Blink slow ends with the Blink and covers bosses. So the slow must be a time scale on movement, not repeated velocity multiplication (0.2ⁿ, oddities 3–4). Tweens and gameplay timers follow whatever policy is chosen.
3. **Server loadout and `xpFactor` are the truth** (see State).
4. **Both Surrenders report the same outcome** (likely `surrender`): no victory ×2 hero XP.
7. **Resume restores the run, starting with the special cooldown** (today ready on every resume); planning decides the rest.
12. **XP carries over** (also gems collected while an offer or chest is open; one gem may cross several levels). **Crit capped at 50%.** **Bow and staff wait ready** for a target. **Cleave knockback** and **Focus floor** stay.
17. Sword slash fit and bow coverage are re-checked in play-testing.

## Open points for the architect

- **C# parity with the TS server** for stat assembly, item scaling, hero level/XP, `xpFactor`, tree rules: shared test vectors. **Rounding:** JS `Math.round` rounds .5 up; C# `Math.Round` defaults to banker's. `round2`/`round6` must match.
- **DEF formula** as a pure shared rule beside the stat rules (client, balance model, future server checks agree); does it cover boss bolts and blasts?
- **Crit cap** in the roll or in the stat block the lobby shows; align the balance model's clamp.
- **Several level-ups at once:** queue offers; what the save holds.
- **One time-scale mechanism** (movement, projectiles, gameplay timers, Blink); which things stay on raw time.
- **Blink on gamepad** (Steam): cursor, stick aim or auto only.
- **Fixed step vs frame** for overlaps, one-step knockback and frame-spanning ticks (Typhoon, oddity 18).
- **Resume save layout:** cooldowns, held Mage cooldown, Blink shield, in-flight skill state.
- **Spatial queries** at crowd size.
- **Dead or odd paths** to drop: the weapon-info fallback (oddity 10), unused count/piercing, the duplicate `vitality` id.
