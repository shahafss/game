# 10 — Performance and limits (pools, caps, frame time, iPhone tuning, build)

_Complete draft (2026-11-10); values read from the code at commit 5d6c15c (dev)._

## Overview

This area is everything that bounds the cost of a run: the Phaser engine and renderer settings,
how frame time reaches the simulation (Phaser's delta smoothing, the Arcade fixed step, the
blink slow-motion and the dev speed), every object pool (capacity, how much is built up front,
how it grows, what happens when it is full), the hard caps on live objects (enemies, gems,
projectiles, bolts, effects, particles), the work that is cut by the camera view (crowd grid,
loot glow culling, ambient specks), the throttled Phaser→Vue events, the run start / teardown
costs measured on the iPhone (feature 029), the snapshot size caps, the DEV-only timing probes,
and the Vite build settings that change what the player downloads.

The ground rule of the code base (constitution principle V) is: hot loops allocate nothing, every
entity / projectile / effect comes from a pool, and a pool may grow only in bounded chunks toward
a fixed cap whose numbers live in `src/data/`. The iPhone was the profiling target for feature
029 (it measured about 6× slower than the Mac).

## Behaviours

### A. Engine, renderer and page

1. The Phaser game is created once (`bootEngine`) and never destroyed; a second call is a no-op.
   Runs restart the one scene `RunScene` (`scene.stop` then `scene.start`), so WebGL is never
   re-initialised. — src/game/PhaserBridge.ts:104-151, 158-200
2. Game config: `type: Phaser.WEBGL` (comment: WebGL is required for the per-object Glow filters;
   Canvas has none), parent = the Vue div `phaser-container`, `backgroundColor: "#14100a"`,
   `scale.mode: Phaser.Scale.RESIZE`, `scale.autoCenter: Phaser.Scale.CENTER_BOTH`,
   `physics.default: "arcade"`, `arcade: { debug: false, gravity: { x: 0, y: 0 } }`,
   `render: { pixelArt: false, antialias: true, roundPixels: false }`,
   `fps: { target: 120, forceSetTimeOut: false }`, `scene: [RunScene]`.
   — src/game/PhaserBridge.ts:107-127
3. No `resolution` / devicePixelRatio handling exists anywhere (Phaser 4.0.0's ScaleManager has
   none either): in RESIZE mode the canvas backing store is the parent's CSS pixel size, so on a
   3× iPhone the game renders at 1/3 of the native resolution per axis and the browser upscales
   it. The camera has no zoom anywhere, so one world px = one CSS px and the visible world area is
   exactly the device viewport in CSS px (a portrait phone sees far less world than a desktop).
   — src/game/PhaserBridge.ts:111-114 (no `setZoom` in src/game)
4. Before `new Phaser.Game`, `globalThis.Phaser` is set to the imported module when undefined
   (Phaser 4.0.0 ESM bug: `SpriteGPULayer`, `Texture.setSmoothPixelArt`, the `ImageLight` and
   `CombineColorMatrix` filters read a bare global). — src/game/PhaserBridge.ts:129-134
5. The canvas host div fills its parent (`position: absolute; inset: 0`), `overflow: hidden`,
   `touchAction: "none"`; the `<canvas>` is `display: block; width: 100%; height: 100%`.
   — src/components/game/GameCanvas.tsx:28-41
6. The Battlefield (canvas + HUD + joystick) stays mounted for the whole app; the lobby only hides
   it with CSS (`visibility: hidden; opacity: 0; pointer-events: none`, 200 ms opacity transition).
   Phaser's loop therefore keeps running in the lobby. On the cold boot the idle RunScene
   (`waitingForStart`) is created and drawn (fallback look) under the hidden canvas; after a run
   the scene is paused (still drawn) until Return to Camp stops it. — src/App.tsx:93-103,
   src/App.tsx:170-178, src/game/scenes/RunScene.ts:1192-1197
7. The page viewport is `width=device-width, initial-scale=1.0, maximum-scale=1.0,
   user-scalable=no, viewport-fit=cover`, with `apple-mobile-web-app-capable` and
   `black-translucent` status bar. — index.html:6-12

7a. Vue-side iPhone choices (pointers only; the screens are 06-in-run-ui / 07-meta-ui): UI layers
   carry `translateZ(0)` / `translate3d` compositor hints (constitution V), and the level-up
   modal deliberately has no backdrop blur ("the most expensive thing on this screen in WebKit")
   while lobby panels such as the navigation shell and Blacksmith do use `backdropFilter: blur`.
   — src/components/game/LevelUpModal.tsx:261-262, src/components/meta/NavigationShell.tsx:149,
   src/components/meta/BlacksmithView.tsx:392, 451

### B. Frame time

8. The scene's `update(time, delta)` receives Phaser's smoothed delta (Phaser defaults, not set in
   the config): `smoothStep: true`, `deltaHistory: 10`, `panicMax: 120`, `min: 5` fps. Phaser's
   `smoothDelta`: (a) while `_coolDown > 0` (the first 120 frames after the loop starts, after a
   window focus and after a tab becomes visible again) or while the window is not focused, the raw
   delta is clamped to `min(delta, 1000 / 120)` = 8.333… ms; (b) a delta above `1000 / 5` = 200 ms
   is replaced by the history entry at the current index, clamped to 200 ms; (c) the result is the
   mean of the last 10 entries. — node_modules/phaser/src/core/TimeStep.js:99, 113, 379, 392, 435,
   494-514, 563-611 (config at src/game/PhaserBridge.ts:125)
9. Consequence of `target: 120` with the panic clamp: on a 60 Hz display the first 120 frames after
   start / focus / tab-return advance the game at 8.333 ms per 16.67 ms frame (half speed for about
   2 s), and an unfocused (blurred but visible) window runs at half speed permanently. On a 120 Hz
   iPhone the clamp changes nothing. — node_modules/phaser/src/core/TimeStep.js:569-574
10. There is no other delta clamp in the game: a hitch of up to 200 ms raw delta goes into the
    10-frame average unchanged. Comments in RunScene and EnemyBoltSystem speak of a "(capped)
    frame delta"; the only cap is Phaser's. — src/game/scenes/RunScene.ts:1224-1225,
    src/game/systems/EnemyBoltSystem.ts:7-10
11. Three time bases per frame: `delta` (raw smoothed), `simDelta = delta × debugSpeed` (DEV speed,
    1 outside the dev panel) and `effectiveDelta = simDelta × specialSkills.timeScale` (Void Blink
    slow motion). Movement, enemies, bolts, abilities, projectiles, effects, attacks, actives, XP,
    gear drops, bosses and the stage clock use `effectiveDelta`; the special skill, the hurt
    cooldown and the touch window use `simDelta`; damage numbers, the run clock (`runElapsedMs`),
    HP / heal / counter / combat-stat throttles and the DEV emits use raw `delta`. Pointer: 01-run-loop
    for the full order. — src/game/scenes/RunScene.ts:1192-1278
12. The dying phase and the victory-collect phase step their systems with the raw `delta`.
    — src/game/scenes/RunScene.ts:1289-1321
13. Arcade physics runs at its default fixed step (not configured): `fps: 60` (16.666… ms per step),
    `fixedStep: true`. `world.update(time, delta)` adds the scene delta to an accumulator; while it
    holds at least `16.666… × world.timeScale` ms one step runs. On a 120 Hz device about every
    second frame runs no physics step (bodies still get `preUpdate`). — node_modules/phaser/src/physics/arcade/World.js:162, 173, 193-203, 939-1009
14. The DEV speed sets `physics.world.timeScale = 1 / speed`, `time.timeScale = speed`,
    `tweens.timeScale = speed`, and restarts the heartbeat timer with `delay = 3000 × speed` so the
    heartbeat stays 3 s of real time. — src/game/scenes/RunScene.ts:1105-1127
15. Arcade's broad phase is its default dynamic RTree (`useTree: true`, `maxEntries: 16`), bulk
    re-loaded every physics step from **every** body in the world. Pooled entities disable their
    body with `body.enable = false` (never `world.disableBody`), so dead pooled bodies stay in the
    tree; the overlap checks skip them (`!bodyB.enable`). Since feature 029 the body count is the
    number of entities built so far, not the caps. — node_modules/phaser/src/physics/arcade/World.js:333, 357, 979-983, 2052-2083; src/game/entities/Enemy.ts:275, src/game/entities/Projectile.ts:297
16. Four overlap pairs are wired once per run: projectiles×enemies, projectiles×bosses,
    hero container×enemies, hero container×bosses. A group-vs-group overlap walks every child of
    the first group and queries the tree for each enabled one. — src/game/scenes/RunScene.ts:1328-1395, node_modules/phaser/src/physics/arcade/World.js:2392-2405

### C. The generic pool (ObjectPool)

17. `ObjectPool<T extends Poolable>` holds `items[]`, a `factory(index)`, a capacity (`maxItems`),
    a growth chunk (`options.growthChunk ?? POOL_GROWTH_CHUNK`, at least 1) and builds
    `min(capacity, max(1, options.initialSize ?? capacity))` items in the constructor: without
    `initialSize` the pool is fully prewarmed. Each built item gets `alive = false` and `reset()`.
    — src/game/pools/ObjectPool.ts:37-65
18. `acquire()` scans `items` from index 0 and returns the first item with `alive === false`
    (O(n) per call). With none free and `items.length < capacity` it builds
    `max(1, min(growthChunk, capacity - size))` items synchronously and returns the first new one;
    at capacity it returns `null`. Growth happens only when the peak rises, never shrinks within
    a run. — src/game/pools/ObjectPool.ts:85-94
19. `release(item)`: no-op for an item already `alive === false`; else `alive = false` and
    `reset()`. `releaseAll()` releases every alive item, catching and logging a `reset()` that
    throws so teardown continues. — src/game/pools/ObjectPool.ts:96-129
20. DEV only: the first time `countAlive()` exceeds `floor(capacity × 0.9)` after an acquire, one
    `console.warn("[perf] <label> active count exceeded …")`. `countAlive()` is an O(n) scan, so
    in DEV every acquire costs an extra O(n) until the warning fired. — src/game/pools/ObjectPool.ts:17-18, 67-79, 110-116
21. `all` exposes the backing array; every per-frame loop walks the whole built array and skips
    `!alive` items (no alive list). — src/game/pools/ObjectPool.ts:102-108, src/game/pools/EnemyPool.ts:130-204

### D. Pool catalogue

22. Every pool, cap and fixed set of display objects in a run (built in `RunScene.create` unless
    noted; "lazy" = built on first use):

    | Pool | Capacity | Built up front | Growth | When full | Source |
    |---|---|---|---|---|---|
    | Enemies (`EnemyPool`, regular + elites + splitter copies) | 3,000 | 128 | +32 | spawn skipped (see 27) | src/game/scenes/RunScene.ts:474-481, src/data/crowd.config.ts:6-19 |
    | XP gems (`XpGemPool` via `XpSystem`) | 6,000 | 256 | +32 | XP granted at once (see 29) | src/game/scenes/RunScene.ts:568-574, src/game/systems/XpSystem.ts:62-73 |
    | Kill coin piles (`KillCoinPool` via `KillCoinSystem`; **added by 037 Revision 2**) | 48 (`KILL_COIN_POOL_CAP`) | 48 (`KILL_COIN_POOL_INITIAL`) | none | the pile's gold is counted at once (no pickup line); it takes none of the 60 ground places | src/data/killCoins.rules.ts, src/game/pools/KillCoinPool.ts, src/game/systems/KillCoinSystem.ts |
    | Projectiles (`ProjectilePool`: hero shots, active-skill shots, Arrow Storm arrows) | 3,000 | 128 | +32 | that shot is not fired | src/game/scenes/RunScene.ts:482, src/game/systems/attacks/ProjectileAttack.ts:193-194, src/game/systems/actives/activeHelpers.ts:76-77, src/game/systems/skills/ArrowStorm.ts:252-253 |
    | Gear / stone / scroll / chest-piece drops (`GearDropSystem`) | 60 | 60 | none | **Changed by 037:** the drop is credited at once with a pickup line (see 30); before 037 it was not spawned | src/game/systems/GearDropSystem.ts:40, 194-198 |
    | Corpses (`CorpsePool`, view-only death clips; added by 034) | 1,024 | 32 | +32 | the oldest corpse is restarted | src/game/pools/CorpsePool.ts:99-110, src/data/crowd.config.ts:24-28, src/game/scenes/RunScene.ts:487 |
    | Bosses (`BossDirector`) | 5 | 5 | none | boss not spawned | src/game/systems/BossDirector.ts:57, 112-116, 191-192 |
    | Boss / mini-boss chests | 20 | 20 | none | chest not dropped | src/game/systems/BossDirector.ts:58, 116, 152-153, 342-343, 456-457 |
    | Shieldbearer arcs (`ShieldArcPool`, free stack) | 300 | 300 | none | shieldbearer has no arc (visual only) | src/game/pools/ShieldArcPool.ts:34-57, src/data/enemyTypes.config.ts:42 |
    | Shaman bolts (`EnemyBoltSystem`, typed arrays + images) | 200 | 200 | none | shot skipped (timer already reset) | src/data/enemyTypes.config.ts:19, src/game/systems/EnemyBoltSystem.ts:37-58, src/game/scenes/RunScene.ts:1570 |
    | Bomber blast rings (`FlashPool`) | 16 | 16 | none | picture skipped | src/data/enemyTypes.config.ts:43, src/game/systems/EnemyAbilitySystem.ts:69-82 |
    | Shield block sparks (`FlashPool`) | 16 | 16 | none | picture skipped | src/data/enemyTypes.config.ts:44 |
    | Splitter split queue (typed arrays) | 256 pending splits | — | none | split dropped (see 31) | src/game/systems/EnemyAbilitySystem.ts:18, 191-200 |
    | Damage numbers (`Text` objects) | 100 | 100 | none | number skipped (damage still lands) | src/game/systems/DamageNumberSystem.ts:4, 52-66, 73-75 |
    | Arrow blood splashes (`HitSparkSystem`) | 32 | 32 | none | `play` returns false | src/data/effectArt.config.ts:69, src/game/systems/HitSparkSystem.ts:40-66 |
    | Lightning beams / halos (`LightningEffectSystem`) | 16 / 16 | 16 / 16 | none | `play*` returns false | src/data/effectArt.config.ts:42-43, src/game/systems/LightningEffectSystem.ts:87-163 |
    | Sword slashes (`SwordSlashSystem`) | 4 | 4 | none | `play` returns false (skipped) | src/data/effectArt.config.ts:99, src/game/systems/SwordSlashSystem.ts:53-75 |
    | Void Blink charge bolts (own `LightningEffectSystem`) | 6 beams, 0 halos | 6 | none | bolt skipped | src/data/specialSkills.config.ts:51, src/game/systems/skills/VoidBlink.ts:174 |
    | Titan's Cleave earth spikes | 20 (8 inner + 12 outer) | 20 | none | — (fixed set) | src/data/specialSkills.config.ts:145-149, src/game/systems/skills/TitansCleave.ts:52, 134 |
    | Fireball explosions | 16 | 16, when the skill is first picked | none | picture skipped (damage dealt) | src/data/activeSkills.config.ts:180, src/game/systems/actives/Fireball.ts:201-211, 492-501 |
    | Meteor Strike meteors (+1 shadow each) | 8 | lazy, on the first level 5 | none | meteor and its damage skipped | src/data/activeSkills.config.ts:181, src/game/systems/actives/Fireball.ts:327-354, 355-387 |
    | Toxic Pool puddles (casts + blooms) | 16 | 16, when the skill is first picked | none | puddle skipped | src/data/activeSkills.config.ts:337, src/game/systems/actives/ToxicPool.ts:118-135, 265-283 |
    | Venom Bloom queue | 8 | — | none | bloom skipped (also ≥ 250 ms apart) | src/data/activeSkills.config.ts:348-350, src/game/systems/actives/ToxicPool.ts:151-162 |
    | Typhoons (Wind Boomerang L5) | 5 | lazy, on the first level 5 | none | send skipped | src/data/activeSkills.config.ts:405-406, src/game/systems/actives/WindBoomerang.ts:118-123, 185-214 |
    | Shuriken split rings queue | 16 | — | none | split ring skipped | src/game/systems/actives/Shuriken.ts:28, 177-185 |
    | Golden Ward spark sprites | 5 sparks × 14 sprites (head, glow, 12 trail dots) = 70 | 70, when the skill is first picked | none | — (fixed set; unused sparks hidden) | src/data/activeSkills.config.ts:433, 444, src/game/systems/actives/GoldenWard.ts:53-55, 103-119 |
    | Divine Halo orbs + shade band | 36 + 1 | lazy, on the first level 5 | none | — | src/data/activeSkills.config.ts:450, src/game/systems/actives/GoldenWard.ts:179-196 |
    | Boss skill chests (`SkillChestSystem`) | 2 | 2 | none | — | src/data/skillChest.config.ts:10, src/game/systems/SkillChestSystem.ts:45-51 |
    | Ambient specks (`AmbientParticles`) | `min(48, art.particleCount)` | all | none | — | src/data/stageLooks.config.ts:81, src/game/systems/StageLookSystem.ts:281-291 |
    | Kill burst emitter | 1 emitter, `explode(6)` per kill | — | Phaser particle pool (no `maxParticles` / `maxAliveParticles` set: Phaser default 0 = unlimited; 380 ms lifespan; added in verification) | — | src/game/scenes/RunScene.ts:1657, 1906-1918, node_modules/phaser/src/gameobjects/particles/ParticleEmitter.js:536, 549 |
    | Boss death emitter | 1 emitter, `explode(32)` per boss | — | Phaser particle pool (unlimited, as above; 700 ms lifespan; added in verification) | — | src/game/systems/BossDirector.ts:122-133, 225 |

23. Default constructor parameters differ from the run values and are only used by tests:
    `EnemyPool` capacity 500, `ProjectilePool` 1024, `XpGemPool` 1000, `XpSystem` 1000.
    — src/game/pools/EnemyPool.ts:55, src/game/pools/ProjectilePool.ts:21, src/game/pools/XpGemPool.ts:13, src/game/systems/XpSystem.ts:50
24. The enemy pool's crowd buffers (`createCrowdBuffers(capacity)`) are allocated once for the full
    capacity (3,000 slots: x, y, radius, mass, speed, outX, outY as Float32; hold, holdAllowed as
    Uint8; next as Int32) plus a fixed `cellHead` Int32Array of 256 × 256 = 65,536 cells.
    — src/game/pools/EnemyPool.ts:63, src/data/crowdSeparation.rules.ts:74-87
25. Anything applied to every pooled item reaches items built later: the enemy factory sets the
    current hit listener and shield-arc pool and adds the sprite to the physics group; the
    projectile factory adds to its group; the boss factory sets the hit listener.
    — src/game/pools/EnemyPool.ts:65-87, src/game/pools/ProjectilePool.ts:34-43, src/game/systems/BossDirector.ts:107-116
26. Lazily built pools stay built for the rest of the run (Meteor, Typhoon, Divine Halo); a new run
    rebuilds every pool from scratch because the whole scene is recreated. — src/game/systems/actives/Fireball.ts:327-329, src/game/systems/actives/WindBoomerang.ts:186-187

### E. Caps on live objects

27. Enemy cap: `ENEMY_CAP = 3_000` regular enemies alive at once (bosses live in their own pool of 5
    and do not count). The regular stream draws while fewer than `MAX_BATCH = 5` scheduled slots
    of this frame are filled (`batchEnd = min(dueTotal, regularSpawned + 5)`); a swarmer draw
    fills its whole group of 8–12 slots and may overshoot, so one frame can spawn up to
    4 + 12 = 16 enemies; the rest of the due count carries to the next frame. When `acquire()` returns null the
    stream marks everything due as spawned (`regularSpawned = max(regularSpawned, dueTotal)`): the
    missed enemies are dropped, never queued. Timeline events spawn `min(event.count, freeSlots())`
    and drop the rest; a mini-boss is skipped when the pool is full. — src/data/crowd.config.ts:5-6,
    src/data/spawnSchedule.rules.ts:24-25, 180-181, src/game/systems/StageDirector.ts:300-315, 338-345, 402-404, 419-422, 446-467
28. `freeSlots() = capacity − countAlive()` counts dying enemies (alive = false, death animation
    playing) as free, and `acquire()` can hand out a dying enemy (see Oddities).
    — src/game/pools/EnemyPool.ts:283-286, src/game/pools/ObjectPool.ts:85-89
    **Changed by 034:** dying enemies are no longer counted or handed out again; a killed enemy frees its slot at once and its death plays on a separate corpse (cap 1,024, see the pool table).
29. Gem cap: `GEM_POOL_CAPACITY = 2 × ENEMY_CAP` = 6,000. With the pool full the gem's XP is added
    to the level-up director at once instead (no gem drawn). Gems have no physics body (plain
    sprites moved by hand). — src/data/crowd.config.ts:9, src/game/systems/XpSystem.ts:58-73,
    src/game/entities/XpGem.ts:65-84
30. Ground drop cap: 60 drops (gear, stone, Purity Stone, scroll, chest piece, display, debug). **Changed by 037:** a regular kill rolls all four draws (gear chance, stone, Purity Stone, scroll) and takes every drop index first; a drop the full pool refuses is credited at once (ledger and claim at its in-order index, `direct: true`) and the HUD shows a pickup line, so nothing is lost. A chest piece the pool refuses is credited at once the same way. The DEV hooks (`spawnNextRegularDropAt`, `spawnNextStoneDropAt`, `spawnNextScrollDropAt`) advance their counter before placing and credit directly. The chest pool (20) is unchanged (a run cannot have 20 unopened chests). Pointer: 04-loot-items.
    Before 037: the drops were lost after their indices advanced; a chest item went into the report's `items` and a chest material was not shown. — src/game/systems/GearDropSystem.ts:296-333, 497-540, 561-580, 705-750, 764-806, src/game/systems/BossDirector.ts:415-455, 485-492
31. Splitter: a killed splitter pays nothing itself; its split goes to a queue of 256. A full queue
    drops the split (its XP and gold are lost). Each queued split spawns 3 copies on the next
    ability update; a copy that does not fit in the enemy pool is skipped.
    — src/game/systems/EnemyAbilitySystem.ts:186-235, src/game/scenes/RunScene.ts:1664-1667
32. Shaman bolts: 200 at once; `fireBolt` scans for a dead slot, returns -1 when all 200 fly.
    `stepBolts` lets at most one bolt hit the hero per frame (the first in slot order; the others
    keep flying and can hit on a later frame). — src/data/enemyBolts.rules.ts:29-90,
    src/game/systems/EnemyBoltSystem.ts:59-83
33. Projectile cap: `PROJECTILE_POOL_CAPACITY = max(1_024, ENEMY_CAP)` = 3,000. A projectile ends
    by its own range timer (`rangeMs`; a boomerang `MAX_FLIGHT_MS = 2_500`) or its pierce count;
    an expiring active-skill projectile calls the expired listener before release. Pointer:
    02-hero-combat. — src/data/crowd.config.ts:10, src/game/pools/ProjectilePool.ts:59-70,
    src/game/entities/Projectile.ts:316, 334, src/data/activeSkills.config.ts:13

### F. View-bounded and bounded-work rules

34. Crowd separation runs only over a grid that covers the camera's `worldView` plus
    `GRID_VIEW_MARGIN_PX = 96` on every side, cut into `GRID_CELL_PX = 30` px cells, at most 256
    columns and 256 rows. An enemy outside the grid gets no push and `hold = 0`. Each enemy scans its
    own cell, then the 4 side cells, then the 4 corners (odd-index enemies scan sides and corners in
    reverse order), and stops after 10 neighbours inside its personal space or 24 candidates,
    whichever comes first. Pointer: 03-enemies for the push itself. — src/data/crowd.config.ts:36-50, 82-83,
    src/data/crowdSeparation.rules.ts:24-46, 130-158, 185-271
35. With `HOLD_ENABLED = false` (as shipped) the whole hold / slide / wedge work is skipped.
    — src/data/crowd.config.ts:56, src/data/crowdSeparation.rules.ts:171
36. Ground drops: a grounded drop farther than `LOOT_CULL_MARGIN_PX = 32` outside the camera view
    is hidden (`setVisible(false)`) so its Glow filter does not run; it is shown again when it
    comes back, starts its pull, or is pulled. Every pooled drop owns one Glow filter created once
    in the constructor (quality 6, distance 4 fixed). — src/game/systems/GearDropSystem.ts:198-232,
    src/data/groundLoot.config.ts:10-25, src/game/entities/GearDrop.ts:99-115
37. Ambient specks live in world space and wrap (modulo) into the camera view grown by
    `POLLEN_VIEW_MARGIN_PX = 32`, so the same ≤ 48 images always fill the view; they stay hidden
    until the first frame with a non-empty view. — src/game/systems/AmbientParticles.ts:114-151,
    src/data/stageLooks.config.ts:81-83
38. The stage ground is one `tileSprite` of the whole 3,000 × 3,000 px field; the edge band is four
    `tileSprite`s; all props are one `SpriteGPULayer` filled once (no per-prop CPU work per frame).
    Pointer: 05-stages-visuals. — src/game/systems/StageLookSystem.ts:146-188, 207-254,
    src/data/world.config.ts:4-7
39. Obstacle queries use a static grid of `OBSTACLE_GRID_CELL_PX = 128` px cells (obstacles listed
    in every cell their bounds plus `OBSTACLE_QUERY_MARGIN_PX = 48` touch), at most 2 push passes,
    and a move longer than `OBSTACLE_MIN_HALF_THICKNESS_PX = 10` px is cut into ⌈length / 10⌉ parts.
    The segment walk's dedupe stamp is a Uint32 that is cleared when it reaches `0xfffffffe`.
    Pointer: 03-enemies / 05-stages-visuals. — src/data/obstacleCollision.rules.ts:46-57, 180, 435-449, 480-512,
    src/data/stageLooks.config.ts:38, 50-54
40. Enemy obstacle resolution runs once per frame in the scene's `POST_UPDATE` (after Arcade wrote
    bodies back, before render), only while the run is active, only for alive non-dying enemies,
    and only when the stage has an obstacle field. — src/game/scenes/RunScene.ts:2195-2216, 2229-2240,
    src/game/pools/EnemyPool.ts:232-277
41. Area skill hits (`SkillHits.hitArea`) and the Meteor crowd search walk every built enemy and
    boss (O(n)); the Meteor point buffers grow to the built enemy count plus bosses and are then
    reused. — src/game/systems/skills/skillHits.ts:71-117, src/game/systems/actives/Fireball.ts:164-170, 388-431
42. Void Blink's automatic landing samples at most 16 candidate points (two `random()` draws each).
    Pointer: 02-hero-combat. — src/game/util/pickAutoBlinkTarget.ts:25-77

### G. Throttled and per-event bridge traffic (Phaser → Vue)

43. Throttles in the main update (accumulated on raw `delta`): `run:hp-changed` every 100 ms;
    a lifesteal heal sends `run:hp-changed` at most every 100 ms (`healEmitCooldownMs`);
    `run:run-counters` at most every 100 ms and only when kills or gold changed;
    `run:combat-stats` every 500 ms with `fps = Math.round(game.loop.actualFps)`,
    `enemyCount = enemies.countAlive()`, `projectileCount = projectiles.countAlive()`.
    — src/game/scenes/RunScene.ts:156-162, 1251-1270, 1643-1649, 2086-2115
44. `run:special-cooldown`: at most once per 100 ms of cooldown progress, and once on reaching 0.
    — src/game/systems/SpecialSkillSystem.ts:19-20, 172-189
45. `run:stage-clock`: only when the whole second, the display or the boss index changes.
    — src/game/systems/StageDirector.ts:470-487
46. Not throttled: `run:xp-changed` on every `addXp` (one per collected gem), `run:enemy-killed`
    on every kill (no listener in `src/` outside the type map; tests and Cypress use it),
    `run:loot-collected` (each one builds a full snapshot). — src/game/systems/LevelUpDirector.ts:156-163, 433-438,
    src/game/scenes/RunScene.ts:1681, 1710, 510-516
47. Heartbeat: `run:heartbeat` every 3,000 ms of real time (Phaser timer, loop), plus at run
    start, when a level-up offer is built and when a skill chest applies. Pointer: 01-run-loop /
    09-state-persistence. — src/game/scenes/RunScene.ts:173, 774-776, 1104-1112, 2065-2068

### H. Snapshot size caps

48. A snapshot keeps at most `SNAPSHOT_MAX_REGULAR_ENEMIES = 2_000` regular enemies (nearest to the
    hero, chosen by in-place quickselect only when more are alive), every elite and boss, and at
    most `SNAPSHOT_MAX_GEMS = 500` gems (the XP of the rest is summed into the last saved gem). The
    selection buffers (`sharedScratch`, module-level, so kept across runs) start at length 0 and
    are reallocated to the built enemy count whenever a selection is needed and the pool has been
    built larger than they are. — src/data/crowd.config.ts:114-117,
    src/game/util/buildHeartbeatSnapshot.ts:153-302

### I. Run start and teardown cost (feature 029, iPhone)

49. Pools build only 128 enemies, 256 gems and 128 projectiles at `create()` and grow by 32
    (replacing the full prewarm of 3,000 + 6,000 + 3,000). — src/data/crowd.config.ts:11-19
50. Stopping RunScene first removes every `REMOVE_ANIMATION` listener from the game-wide animation
    manager (`game.anims.removeAllListeners(...)`), then calls `game.scene.stop("RunScene")`: each
    animated sprite's destroy would otherwise remove its own listener from a list rebuilt on every
    removal (quadratic). — src/game/PhaserBridge.ts:203-212
51. Return to Camp: the results modal hides, `runSession.endRun()` switches Vue to the lobby, and
    `cmd:return-to-lobby` (which stops the scene) is emitted only after two
    `requestAnimationFrame`s, so the teardown runs after the lobby has been drawn; skipped when a
    new run has started meanwhile; a pending one is cancelled on a new tap or unmount.
    — src/components/game/RunResultModal.tsx:67-102
52. `cmd:start-run` always stops the scene first, then starts it with the run data; the engine
    stays up. — src/game/PhaserBridge.ts:158-191
53. Assets are loaded in `RunScene.preload` only when their key is not cached (hero atlas, rig
    JSON, parts JSON, effects / skills / loot atlases, weapon images, the starting stage's ground,
    edge and props atlas); the nine orc sprite sheets are queued every preload without a check
    (Phaser's loader skips keys already in the texture cache). The cold boot (no stage) loads no
    stage art. — src/game/scenes/RunScene.ts:317-380
54. The orc art is nine 480 × 480-frame sheets drawn at scale 40 / 480: four walk sheets of
    1920 × 2400 px and five attack / death sheets of 2400 × 960 px. Decoded as RGBA that is
    119,808,000 bytes of texture memory (computed from the image sizes) for a 40 px enemy.
    — src/game/scenes/RunScene.ts:370-379, src/game/entities/Enemy.ts:26-31, src/assets/enemies/orc/*.png

### J. DEV probes

55. `DevTimings` (DEV only): four rolling means over the last 30 frames — `separation` (EnemyPool
    separation pass), `enemyLoop` (the whole EnemyPool update), `physics` (from the scene's
    `PRE_UPDATE` to the last `WORLD_STEP` of that frame; an upper bound, pushed at the next
    frame's start, only for frames that stepped), `frame` (raw `delta`), plus `holdingEnemies`.
    Sent as `run:dev-timings` at most every 250 ms (`tick` on raw delta; the counter resets to 0,
    not by subtraction). Payload object reused. — src/game/systems/DevTimings.ts:6-91,
    src/game/scenes/RunScene.ts:2116-2152, src/game/pools/EnemyPool.ts:139-203
56. Timing code is folded away in a production build (`import.meta.env.DEV` guards: no
    `performance.now()` reads, no counting). — src/game/pools/EnemyPool.ts:139-141, src/game/scenes/RunScene.ts:633-639, 1200, 1271-1274
57. `PerformanceOverlay` (mounted once in App, DEV builds only; renders `null` in production): a
    "Stats" toggle button (always shown in DEV) and the backtick key toggle a panel with FPS
    (green ≥ 55, gold ≥ 40, else red), ENM, PRJ (from `run:combat-stats`), SUB (gameState
    subscriber count), DOM (`document.querySelectorAll("*").length`), HEAP (Chrome-only
    `performance.memory.usedJSHeapSize / 1_048_576`, rounded), SEP / ENL / PHY (2 decimals),
    FRM (1 decimal), HLD (from `run:dev-timings`), and the DEV combat panel. SUB / DOM / HEAP are
    polled every 1,000 ms. The wrapper is `pointer-events: none` and `translateZ(0)`. Pointer:
    06-in-run-ui for the look. — src/components/game/PerformanceOverlay.tsx:9-184, 188-251, src/App.tsx:152
58. DEV stress tools: spawn N grunts at edge points up to the pool's room, spawn counts 1 / 10 / 50 of
    a chosen type, dev speed. Pointer: 06-in-run-ui (dev panels). — src/game/scenes/RunScene.ts:149-154, 1130-1138, src/game/systems/StageDirector.ts:259-276

### K. Build

59. Vite plugins: `vue()`, `vueJsx()`, and `vite-plugin-checker` with TypeScript and ESLint
    (`eslint src`, flat config). `server.host: true` (LAN access for phone testing).
    — vite.config.ts:8-17
60. `build.assetsInlineLimit` is a function: files under `/src/assets/stages/` and
    `/src/assets/items/icons/` are never inlined (return `false`); every other file keeps Vite's
    default 4 KB rule (return `undefined`). Stage art is therefore downloaded only when a stage of
    that look starts. — vite.config.ts:18-22, scripts/stage-art/inlineLimit.ts:1-15,
    src/game/stageArt/stageArtAssets.ts:1-5
61. No code splitting is configured: Phaser, RunScene and the Vue app ship in one main chunk (a local
    `dist/` build of 2026-11-10 holds `index-BTycyHNe.js` at 2,070,698 bytes; observed artifact,
    not source; the only other JS chunk there is `web-CG4gc4J3.js`, 1,192 bytes, a dependency's
    lazily imported Capacitor storage web implementation, added in verification). — vite.config.ts (no `rollupOptions`), src/components/game/GameCanvas.tsx:3


### L. Pool classes documented in full here

62. `EnemyPool` wraps `ObjectPool<Enemy>` (label "EnemyPool") and one Arcade group
    (`scene.physics.add.group()`) that holds every enemy sprite, so the scene registers its
    overlaps against one handle. `release(enemy)` of a dying enemy calls `enemy.reset()` directly
    (its `alive` is already false, so `ObjectPool.release` would do nothing); `vanish(enemy)`
    releases an alive or dying enemy with no callback (no XP, gold, kill or drop) and ignores one
    already gone; `vanishAll()` (= `releaseAll()`) first resets every dying enemy, then releases
    every alive one (boss phase start, teardown). — src/game/pools/EnemyPool.ts:29-127, 288-305
   **Changed by 034:** there are no dying enemies in the pool any more, so release, `vanish` and `vanishAll` only meet alive enemies; corpses are cleared by `CorpsePool.clearAll`.
63. `EnemyPool.update(deltaMs, targetX, targetY)` per frame: (1) when separation is on
    (`spacing > 0` and a camera), copy x, y, crowd radius, archetype mass and move speed of every
    alive enemy, in array order, into the crowd buffers (plus hold flags only when
    `HOLD_ENABLED`), then run `computeSeparation` over the camera's world view; (2) walk the array
    again: an alive enemy gets `trackTarget(target, n-th push, deltaMs / 1000, hold)` (the n-th
    alive enemy reads the n-th push), the attacker listener when it is attacking, and its shaman /
    bomber step; every alive or dying enemy gets `enemy.update(deltaMs)`. Without separation the
    push is (0, 0). — src/game/pools/EnemyPool.ts:134-220
   **Changed by 034:** only alive enemies get `enemy.update`; corpses tick in `CorpsePool.update` (hit flash countdown).
64. `ProjectilePool` wraps `ObjectPool<Projectile>` (label "ProjectilePool") and one Arcade group.
    The arrow frame's sizes (`realWidth`, `realHeight`, `cutWidth`, `cutHeight` of `ARROW_FRAME`
    in the effects atlas) and one `SkillFrameSizes` are read once and shared by every projectile.
    `update(deltaMs)`: for each alive projectile, `projectile.update(deltaMs)`; when it returns
    false, an active-skill projectile (`activeSkill !== null`) is passed to the expired listener
    first (it still holds its position and skill), then released. — src/game/pools/ProjectilePool.ts:15-79
65. `XpGemPool` wraps `ObjectPool<XpGem>` (label "XpGemPool"); the factory is `new XpGem(scene)`
    (which bakes the three gem textures the first time only: each bake is skipped when the key
    exists, and Phaser's texture cache is game-wide and never cleared, so later runs reuse them). — src/game/pools/XpGemPool.ts:10-34,
    src/game/entities/XpGem.ts:60-84
66. `ShieldArcPool`: builds the texture `"enemy_shield_arc"` once (skipped when the game-wide
    texture cache already holds it, so only the first run bakes it) (a 5 px stroke,
    colour `0xcfe8ff`, alpha 0.9, of a circle arc of radius 28 px from −π/3 to +π/3 on the +x side,
    in a 66 × 66 px texture), then `size` (300) images at depth 7, inactive and hidden, all on a
    free stack. `take()` pops the top free image (LIFO), shows it and returns it, or null when none
    is free; `give(image)` hides it and pushes it back. Built in `create()` before the enemy pool.
    The enemy rotates the image to its shield facing every update. — src/game/pools/ShieldArcPool.ts:8-74,
    src/game/scenes/RunScene.ts:470, src/game/entities/Enemy.ts:644-649
67. `DamageNumberSystem`: 100 `Text` objects built in the constructor (font size `"13px"`, colour
    `#ffe566`, `"Arial Black, sans-serif"`, stroke `#000000` thickness 3, depth 22, origin
    (0.5, 1), inactive and hidden). `spawn(x, y, amount, isCrit)` takes the first free slot (linear
    scan; none free = skipped): text `"<amount>"` or `"<amount>!"`, crit colour `#ff5522` and size
    `"20px"`, start scale 2 (crit) or 1, alpha 1, position `(x + jitter, y − 8)` with
    `jitter = (Math.random() − 0.5) × 14 × 2` px (visual-only random). `update(deltaMs)` (raw
    frame delta) per slot in use: `elapsedMs += deltaMs`; at `elapsedMs ≥ durationMs` (720 ms
    normal, 800 ms crit) the slot is freed; else `t = elapsedMs / durationMs`,
    `ease = 1 − (1 − t)³`, `y = startY − 44 × ease`, `alpha = 1 − ease`,
    `scale = start + (end − start) × ease` with normal 1 → 0.85 and crit 2 → 1.2. `reset()` frees
    every slot; `destroy()` destroys the texts (scene shutdown). — src/game/systems/DamageNumberSystem.ts:1-150,
    src/game/scenes/RunScene.ts:1231, 2331

## Formulas and constants

### Pools and caps

| Name | Value | Unit | Source |
|---|---|---|---|
| `ENEMY_CAP` | 3_000 | regular enemies alive | src/data/crowd.config.ts:6 |
| `ENEMY_POOL_CAPACITY` | `ENEMY_CAP` = 3,000 | enemies | src/data/crowd.config.ts:8 |
| `GEM_POOL_CAPACITY` | `2 × ENEMY_CAP` = 6,000 | gems | src/data/crowd.config.ts:9 |
| `PROJECTILE_POOL_CAPACITY` | `Math.max(1_024, ENEMY_CAP)` = 3,000 | projectiles | src/data/crowd.config.ts:10 |
| `ENEMY_POOL_INITIAL` | 128 | enemies built at create | src/data/crowd.config.ts:15 |
| `GEM_POOL_INITIAL` | 256 | gems built at create | src/data/crowd.config.ts:16 |
| `PROJECTILE_POOL_INITIAL` | 128 | projectiles built at create | src/data/crowd.config.ts:17 |
| `POOL_GROWTH_CHUNK` | 32 | items per growth | src/data/crowd.config.ts:19 |
| Built at construction | `min(capacity, max(1, initialSize ?? capacity))` | items | src/game/pools/ObjectPool.ts:48-49 |
| Built per growth | `max(1, min(growthChunk, capacity − size))` | items | src/game/pools/ObjectPool.ts:92 |
| Most growths per run | `⌈(capacity − initial) / 32⌉` = 90 enemies, 180 gems, 90 projectiles | growths | derived from the two rows above |
| `POOL_WARN_SHARE` | 0.9; threshold `floor(capacity × 0.9)` = 2,700 / 5,400 / 2,700 / 54 (drops) / 4 (bosses) / 18 (chests) | share | src/game/pools/ObjectPool.ts:18, 47 |
| `GEAR_DROP_POOL_CAPACITY` | 60 | drops | src/game/systems/GearDropSystem.ts:40 |
| `BOSS_POOL_CAPACITY` | 5 | bosses | src/game/systems/BossDirector.ts:57 |
| `CHEST_POOL_CAPACITY` | 20 | chests | src/game/systems/BossDirector.ts:58 |
| `SHIELD_ARC_POOL_SIZE` | 300 | images | src/data/enemyTypes.config.ts:42 |
| `ENEMY_BOLT_POOL_SIZE` | 200 | bolts | src/data/enemyTypes.config.ts:19 |
| `BLAST_RING_POOL_SIZE` / `BLOCK_SPARK_POOL_SIZE` | 16 / 16 | images | src/data/enemyTypes.config.ts:43-44 |
| `SPLIT_QUEUE_CAPACITY` | 256 | pending splits | src/game/systems/EnemyAbilitySystem.ts:18 |
| Damage number `POOL_SIZE` | 100 | `Text` objects | src/game/systems/DamageNumberSystem.ts:4 |
| `SPARK_POOL_SIZE` | 32 | blood splashes | src/data/effectArt.config.ts:69 |
| `BEAM_POOL_SIZE` / `HALO_POOL_SIZE` | 16 / 16 | beams / halos | src/data/effectArt.config.ts:42-43 |
| `SLASH_POOL_SIZE` | 4 | sword slashes | src/data/effectArt.config.ts:99 |
| `BLINK_BOLT_POOL_SIZE` | 6 | beams | src/data/specialSkills.config.ts:51 |
| `SPIKE_INNER_COUNT` + `SPIKE_OUTER_COUNT` | 8 + 12 = 20 | spike sprites | src/data/specialSkills.config.ts:145-149 |
| `EXPLOSION_POOL_SIZE` / `METEOR_POOL_SIZE` | 16 / 8 | sprites | src/data/activeSkills.config.ts:180-181 |
| `TOXIC_POOL_SIZE` / `BLOOM_QUEUE_SIZE` | 16 / 8 | puddles / queued blooms | src/data/activeSkills.config.ts:337, 350 |
| `BLOOM_MIN_INTERVAL_MS` | 250 | ms between queued blooms | src/data/activeSkills.config.ts:348 |
| `MAX_POOLS_PER_CAST` | 4 | puddles per cast | src/game/systems/actives/ToxicPool.ts:37 |
| `TYPHOON_POOL_SIZE` | 5 | sprites | src/data/activeSkills.config.ts:406 |
| Shuriken `SPLIT_QUEUE_SIZE` | 16 | queued split rings | src/game/systems/actives/Shuriken.ts:28 |
| `WARD_MAX_SPARKS` × `SPARK_SPRITE_COUNT` | 5 × (2 + 12) = 70 | sprites | src/data/activeSkills.config.ts:433, 444; src/game/systems/actives/GoldenWard.ts:55 |
| `HALO_ORB_COUNT` | 36 (+1 shade sprite) | sprites | src/data/activeSkills.config.ts:450 |
| `SKILL_CHEST_POOL_SIZE` | 2 | sprites | src/data/skillChest.config.ts:10 |
| `PARTICLE_POOL_MAX` | 48; specks = `min(48, art.particleCount)` | images | src/data/stageLooks.config.ts:81; src/game/systems/StageLookSystem.ts:282 |
| Kill burst | `explode(6, x, y)` per regular kill | particles | src/game/scenes/RunScene.ts:1657 |
| Boss death burst | `explode(32, x, y)` per boss | particles | src/game/systems/BossDirector.ts:225 |
| `MAX_BATCH` | 5 | regular spawn slots per frame (a swarmer group of up to 12 may overshoot: ≤ 4 + 12) | src/data/spawnSchedule.rules.ts:25; src/game/systems/StageDirector.ts:307 |
| `SNAPSHOT_MAX_REGULAR_ENEMIES` | 2_000 | enemies per snapshot | src/data/crowd.config.ts:115 |
| `SNAPSHOT_MAX_GEMS` | 500 | gems per snapshot | src/data/crowd.config.ts:117 |
| `MAX_CANDIDATES` (auto blink) | 16 | sampled points | src/game/util/pickAutoBlinkTarget.ts:26 |

### Bounded work and culling

| Name | Value | Unit | Source |
|---|---|---|---|
| `GRID_CELL_PX` | `Math.ceil(2 × CROWD_RADIUS_PX × ELITE_CROWD_RADIUS_MULTIPLIER × SEPARATION_SPACING_MAX)` = `ceil(2 × 20 × 1.5 × 0.5)` = 30 | px | src/data/crowd.config.ts:32-43 |
| `GRID_VIEW_MARGIN_PX` | 96 | px | src/data/crowd.config.ts:83 |
| `MAX_GRID_CELLS_PER_AXIS` | 256 (cellHead = 65,536 Int32) | cells | src/data/crowdSeparation.rules.ts:24, 85 |
| Grid columns | `min(256, ceil((viewRight − viewLeft + 2 × 96) / 30))`; rows the same on y | cells | src/data/crowdSeparation.rules.ts:132-139 |
| Grid origin | `(viewLeft − 96, viewTop − 96)` | px | src/data/crowdSeparation.rules.ts:130-131 |
| `SEPARATION_MAX_NEIGHBOURS` | 10 | neighbours | src/data/crowd.config.ts:49 |
| `SEPARATION_MAX_CANDIDATES` | 24 | candidates | src/data/crowd.config.ts:50 |
| `CELL_SCAN_ORDER` | (0,0), (−1,0), (1,0), (0,−1), (0,1), (−1,−1), (1,−1), (−1,1), (1,1); odd index: own cell, then steps 8 → 1 | cell offsets | src/data/crowdSeparation.rules.ts:43-44, 185-188 |
| `HOLD_ENABLED` | false | — | src/data/crowd.config.ts:56 |
| Crowd buffer memory | 34 bytes × 3,000 = 102,000 bytes + 262,144 bytes cellHead | bytes | src/data/crowdSeparation.rules.ts:74-87 (derived) |
| `LOOT_CULL_MARGIN_PX` | 32 | px outside the view | src/data/groundLoot.config.ts:25 |
| `POLLEN_VIEW_MARGIN_PX` | 32 | px | src/data/stageLooks.config.ts:83 |
| `OBSTACLE_GRID_CELL_PX` | 128 | px | src/data/stageLooks.config.ts:50 |
| `OBSTACLE_QUERY_MARGIN_PX` | 48 | px | src/data/stageLooks.config.ts:52 |
| `OBSTACLE_MIN_HALF_THICKNESS_PX` | 10 (sub-step length) | px | src/data/stageLooks.config.ts:38 |
| Sub-steps of a move | `ceil(length / 10)` when `length > 10` | parts | src/data/obstacleCollision.rules.ts:493-498 |
| `MAX_PUSH_PASSES` | 2 | passes | src/data/obstacleCollision.rules.ts:51 |
| `MAX_STAMP` | `0xfffffffe` (4,294,967,294) | — | src/data/obstacleCollision.rules.ts:52 |
| World field | `WORLD_HALF_PX = 1500` → field −1,500 … 1,500, size 3,000 | px | src/data/world.config.ts:4-7 |

### Frame time

| Name | Value | Unit | Source |
|---|---|---|---|
| `fps.target` (set) | 120 → `_target = 1000 / 120` = 8.333… | fps / ms | src/game/PhaserBridge.ts:125; node_modules/phaser/src/core/TimeStep.js:113, 186 |
| `fps.forceSetTimeOut` (set) | false (requestAnimationFrame) | — | src/game/PhaserBridge.ts:125 |
| `fps.min` (Phaser default) | 5 → `_min = 1000 / 5` = 200 | fps / ms | node_modules/phaser/src/core/TimeStep.js:99, 174 |
| `fps.limit` (Phaser default) | 0 (no limit: one step per rAF) | fps | node_modules/phaser/src/core/TimeStep.js:138 |
| `fps.deltaHistory` (default) | 10 | frames averaged | node_modules/phaser/src/core/TimeStep.js:379 |
| `fps.panicMax` (default) | 120 | frames clamped after a reset | node_modules/phaser/src/core/TimeStep.js:392 |
| `fps.smoothStep` (default) | true | — | node_modules/phaser/src/core/TimeStep.js:435 |
| Smoothed delta | clamp `min(raw, 8.333…)` while `_coolDown > 0` or not focused; raw > 200 → `history[idx]` clamped to 200; result = mean of the 10 history entries | ms | node_modules/phaser/src/core/TimeStep.js:563-611 |
| `actualFps` | starts at 120; every 1,000 ms `0.25 × framesThisSecond + 0.75 × actualFps` | fps | node_modules/phaser/src/core/TimeStep.js:197, 643-648 |
| Arcade `fps` (default) | 60 → step `1000 / 60` = 16.666… ms (`fixedStep: true`) | fps / ms | node_modules/phaser/src/physics/arcade/World.js:162, 173, 193-203 |
| Arcade step threshold | `16.666… × world.timeScale` (DEV: `timeScale = 1 / speed`) | ms | node_modules/phaser/src/physics/arcade/World.js:947; src/game/scenes/RunScene.ts:1120 |
| Arcade tree | `useTree: true`, `maxEntries: 16` | — | node_modules/phaser/src/physics/arcade/World.js:333, 357 |
| `simDelta` | `delta × debugSpeed`, `debugSpeed ∈ {1, 2, 4}` (1 outside DEV) | ms | src/game/scenes/RunScene.ts:1209; src/types/stages.ts:22 |
| `effectiveDelta` | `simDelta × specialSkills.timeScale` (1, or `BLINK_TIME_SCALE = 0.2` while Void Blink targets) | ms | src/game/scenes/RunScene.ts:1210; src/data/specialSkills.config.ts:23 |
| Heartbeat timer delay | `HEARTBEAT_INTERVAL_MS × debugSpeed` = 3,000 × speed (game time; 3 s real) | ms | src/game/scenes/RunScene.ts:173, 1105-1112 |

### Throttles and probes

| Name | Value | Unit | Source |
|---|---|---|---|
| `HP_EMIT_INTERVAL_MS` | 100 | ms | src/game/scenes/RunScene.ts:158 |
| `HEAL_EMIT_INTERVAL_MS` | 100 | ms | src/game/scenes/RunScene.ts:159 |
| `RUN_COUNTERS_EMIT_INTERVAL_MS` | 100 (and only on change) | ms | src/game/scenes/RunScene.ts:161 |
| `COMBAT_STATS_EMIT_INTERVAL_MS` | 500 | ms | src/game/scenes/RunScene.ts:162 |
| `COOLDOWN_EMIT_INTERVAL_MS` | 100 (of cooldown progress) | ms | src/game/systems/SpecialSkillSystem.ts:20 |
| `HEARTBEAT_INTERVAL_MS` | 3000 | ms | src/game/scenes/RunScene.ts:173 |
| `PLAYER_HURT_COOLDOWN_MS` | 50 (camera-shake gate; pointer 02-hero-combat) | ms | src/game/scenes/RunScene.ts:167 |
| `AVERAGE_WINDOW_FRAMES` | 30 | frames | src/game/systems/DevTimings.ts:7 |
| `REPORT_INTERVAL_MS` | 250 | ms | src/game/systems/DevTimings.ts:9 |
| `DEV_COMBAT_EMIT_INTERVAL_MS` | 1_000 | ms | src/game/scenes/RunScene.ts:156 |
| `SUBSCRIBER_POLL_MS` | 1_000 | ms | src/components/game/PerformanceOverlay.tsx:10 |
| FPS colour | `fps ≥ 55` success, `fps ≥ 40` gold, else danger | fps | src/components/game/PerformanceOverlay.tsx:109-110 |
| HEAP | `Math.round(usedJSHeapSize / 1_048_576)` | MB | src/components/game/PerformanceOverlay.tsx:18-22 |
| Return-to-lobby delay | 2 animation frames | frames | src/components/game/RunResultModal.tsx:97-102 |
| Orc texture memory | `4 × 1920 × 2400 × 4 + 5 × 2400 × 960 × 4` = 119,808,000 | bytes (derived) | src/assets/enemies/orc/*.png |
| `ORC_SCALE` | `ENEMY_SIZE / ORC_FRAME_SIZE` = 40 / 480 | — | src/game/entities/Enemy.ts:26-31 |
| Vite inline rule | stage art and item icons: never; others: Vite default 4,096 bytes | bytes | scripts/stage-art/inlineLimit.ts:4-15 |

## Data

No big config tables belong to this area. The numbers live in small constant files the port can
copy as constants:

- `src/data/crowd.config.ts` — the enemy cap, the three pool capacities and initial sizes, the
  growth chunk, the crowd grid and separation tuning, the snapshot caps (numbers and one
  `Record<EnemyArchetype, number>` mass table; the crowd tuning belongs to 03-enemies).
- `src/data/enemyTypes.config.ts` — bolt, shield-arc, blast-ring and block-spark pool sizes
  (plus the special-type tuning, 03-enemies).
- `src/data/effectArt.config.ts` — beam / halo / spark / slash pool sizes (art tuning: 05).
- `src/data/activeSkills.config.ts`, `src/data/specialSkills.config.ts`,
  `src/data/skillChest.config.ts` — the skill pool sizes and queues (skill tuning: 02).
- `src/data/stageLooks.config.ts` — `PARTICLE_POOL_MAX`, the speck wrap margin and the obstacle
  grid constants (look tuning: 05).
- `src/data/groundLoot.config.ts` — `LOOT_CULL_MARGIN_PX` and the Glow filter settings (04 / 05).
- `src/data/world.config.ts` — the 3,000 × 3,000 px field.

## Inputs and outputs

In (Vue → Phaser):
- `cmd:start-run` → `PhaserBridge.startRun`: stop RunScene (with the animation-listener purge),
  then `scene.start("RunScene", data)`; ignored before `bootEngine`. — src/game/PhaserBridge.ts:148-191
- `cmd:return-to-lobby` → `PhaserBridge.endRun` → the same stop. Sent by `RunResultModal` two
  animation frames after Return to Camp, and immediately by `useRunSync.returnToLobby`.
  — src/game/PhaserBridge.ts:141-144, src/components/game/RunResultModal.tsx:80-102, src/composables/useRunSync.ts:258-265
- DEV: `cmd:debug-set-speed { speed: 1 | 2 | 4 }`, `cmd:debug-spawn-crowd { count }` (ignored
  while paused), `cmd:debug-spawn-type { archetype, count: 1 | 10 | 50 }`. — src/game/scenes/RunScene.ts:1037-1074, src/types/events.ts:263-271
- `GameCanvas` mount → `phaserBridge.bootEngine("phaser-container")`. — src/components/game/GameCanvas.tsx:18-20

Out (Phaser → Vue), throttled as in behaviours 43-47:
- `run:combat-stats { fps, enemyCount, projectileCount }` every 500 ms (read by the
  PerformanceOverlay only). — src/game/scenes/RunScene.ts:2108-2114, src/types/events.ts:64
- `run:dev-timings { separationMs, enemyLoopMs, physicsMs, frameMs, holdingEnemies }`, DEV only,
  at most every 250 ms, one reused payload object (the overlay copies it with `{ ...e }`).
  — src/types/events.ts:69-75, src/components/game/PerformanceOverlay.tsx:77-84
- `run:hp-changed`, `run:run-counters`, `run:special-cooldown`, `run:stage-clock`,
  `run:xp-changed`, `run:enemy-killed`, `run:heartbeat`, `run:loot-collected` (see 43-47 for
  rates; payloads: 01-run-loop).

Internal callbacks of this area: `EnemyPool.setAttackerListener` (every attacking enemy, every
frame), `setAbilityListener` (shaman shot, bomber blast), `setHitListener` (reaches enemies
built later), `setDevTimings`; `ProjectilePool.setExpiredListener` (active-skill projectile that
ran out, before release). — src/game/pools/EnemyPool.ts:79-102, src/game/pools/ProjectilePool.ts:54-57

## Timings and order

1. App load: `GameCanvas` mounts inside the always-mounted Battlefield → `bootEngine` creates the
   game → RunScene `init` (no stage data: idle), `preload` (hero, effects, skills, loot atlases,
   weapons, nine orc sheets; no stage art), `create` (builds every pool at its initial size: 128
   enemies, 128 projectiles, 256 gems, 60 drops, 5 bosses, 20 chests, 300 arcs, 200 bolts, 100
   texts, 16 + 16 + 32 + 4 effect sprites…) and idles with `waitingForStart`. — src/game/scenes/RunScene.ts:387-680
2. Each Phaser frame (`Systems.step`): `PRE_UPDATE` (DEV: `DevTimings.markFrameStart`, which
   first pushes the previous frame's physics span) → `UPDATE` (Arcade `world.update`: body
   pre-update, then 0, 1 or more fixed 16.666… ms steps; each step rebuilds the RTree, runs the four
   overlaps and emits `WORLD_STEP`) → `RunScene.update` (systems in the order of 01-run-loop; the
   velocities set here move the bodies on the next frame's steps) → `POST_UPDATE` (Arcade
   `postUpdate` writes bodies back to sprites, registered before the scene's own listener; then
   `resolveObstaclesAfterStep`) → render. — node_modules/phaser/src/scene/Systems.js:350-360,
   node_modules/phaser/src/physics/arcade/ArcadePhysics.js:142-145, src/game/scenes/RunScene.ts:2131-2134, 2195-2240
3. Inside `RunScene.update`, the throttled emits run after every system: heal HP emit, HP emit,
   run counters, combat stats, then DEV timings and DEV combat, then the death check.
   — src/game/scenes/RunScene.ts:1248-1278
4. A pool grows inside `acquire()`, synchronously, in the middle of whatever spawn asked for it
   (32 items ≈ 1–2.5 ms on the iPhone per feature 029's research; not a code value).
   — src/game/pools/ObjectPool.ts:85-94
5. Run end: `endRun` pauses the Arcade world at once and queues `scene.pause()` (or, after a death,
   pauses all animations and lets the hero's Died clip run first). Return to Camp: lobby drawn →
   two rAFs → `cmd:return-to-lobby` → purge `REMOVE_ANIMATION` listeners → `scene.stop` →
   `shutdown()` releases every pool and destroys the damage-number texts, stage look and effect
   systems' state. — src/game/scenes/RunScene.ts:1771-1841, 2278-2334, src/game/PhaserBridge.ts:203-212
6. Next run: `cmd:start-run` → stop (no-op if already stopped) → `scene.start` → fresh `create`
   with fresh pools at their initial sizes. — src/game/PhaserBridge.ts:158-191

## Edge cases

1. Pool at capacity: `acquire()` returns null and every caller skips quietly (table in
   behaviour 22). Only the gem pool converts a miss into an immediate XP grant; only chest item
   spills fall back to a report. — src/game/systems/XpSystem.ts:62-67, src/game/systems/BossDirector.ts:461, 480
2. A gem that cannot be drawn grants its XP through `addXp`, which ignores XP while a level-up
   choice or the skill-chest screen is open (pointer 02-hero-combat). — src/game/systems/XpSystem.ts:64-66,
   src/game/systems/LevelUpDirector.ts:156-158
3. More than 300 shieldbearers alive: the extra ones have no arc image; their blocking still works
   (it reads `shieldFacingRad`, not the image). — src/game/pools/ShieldArcPool.ts:4-6, 49-57, src/game/scenes/RunScene.ts:135-143
4. The enemy pool is full when a swarmer group is drawn: the members that do not fit are skipped
   but all of the group's slots stay consumed. — src/game/systems/StageDirector.ts:414-418, 446-467
5. A hitch: Phaser replaces any raw delta above 200 ms by a history value (≤ 200 ms) and then
   averages 10 frames, so game time falls behind real time after a long stall; `MAX_BATCH` then
   spawns the backlog at 5 scheduled slots per frame (a swarmer group may overshoot). — node_modules/phaser/src/core/TimeStep.js:576-585, src/game/systems/StageDirector.ts:305-315
6. Tab hidden: the browser stops rAF; on return Phaser resets its delta (no catch-up jump) and
   runs the 120-frame clamp. Keys are reset on `visibilitychange` (hidden).
   — node_modules/phaser/src/core/TimeStep.js:479-486, src/game/input/InputAdapter.ts:37-40, 66
7. Throughput limits that depend on the frame rate: at most 5 regular stream draws per frame
   (5 scheduled slots, 600/s at 120 fps, 300/s at 60 fps; the last draw may be a swarmer group of
   up to 12 that overshoots, so ≤ 16 enemies in one frame) and at most one shaman bolt hit on the
   hero per frame.
   — src/data/spawnSchedule.rules.ts:25, src/game/systems/StageDirector.ts:305-315, src/data/enemyBolts.rules.ts:56-90
8. A run that never reaches its pools' peaks never pays for them: the scene is rebuilt each run,
   so a short run builds only the initial sizes. — src/data/crowd.config.ts:11-19
9. A snapshot with more than 2,000 regular enemies alive keeps the 2,000 nearest by quickselect
   (order among them unspecified); mini-bosses and bosses are always kept on top of the cap.
   — src/game/util/buildHeartbeatSnapshot.ts:236-282
10. DEV only: the dev Performance overlay's HEAP row is missing on Safari / Firefox (no
    `performance.memory`). — src/components/game/PerformanceOverlay.tsx:18-22, 172-177

## Oddities

1. **Dying enemies are handed out again mid-death.** `Enemy.die()` sets `alive = false` and keeps
   playing the 1,000 ms death clip; `ObjectPool.acquire()` returns the first item with
   `alive === false`, and the array is scanned from index 0, so a dying orc at a low index is
   re-spawned at the edge before its clip ends (the corpse vanishes early). `spawn()` does not
   call `deathCleanup`, so the old one-shot `animationcomplete` listener stays registered and
   fires on the enemy's next death (a second, harmless `release`). `freeSlots()` likewise counts
   dying enemies as free. A test comment (not an assertion) states that "a not-alive slot counts
   as free".
   — src/game/pools/ObjectPool.ts:85-89, src/game/entities/Enemy.ts:310-358, 591-617, 668-669,
   tests/unit/pools/EnemyPool.spec.ts:429
   **Changed by 034:** fixed; the death clip plays on a view-only corpse from the new corpse pool, and the stale `animationcomplete` listener is gone.
2. **`fps.target: 120` turns Phaser's panic clamp into slow motion on 60 Hz screens.** For 120 frames
   after the loop starts, after every window focus and after every return to a hidden tab, and
   for as long as the window is unfocused, the delta is clamped to 8.333 ms; on a 60 Hz display
   the game then runs at half speed (about 2 s after each focus). No code comment mentions it.
   — src/game/PhaserBridge.ts:125, node_modules/phaser/src/core/TimeStep.js:569-574
   **Changed by 039:** fixed; `fps.target` is removed and `smoothStep` is false (no 120-frame clamp).
3. **Comments promise a "(capped) frame delta" that the game never caps.** The only cap is
   Phaser's (200 ms + 10-frame smoothing); the dev overlay's FRM shows that smoothed delta
   averaged again over 30 frames, not the real frame time. — src/game/scenes/RunScene.ts:1224-1225,
   src/game/systems/EnemyBoltSystem.ts:7-10, src/game/systems/DevTimings.ts:53-54, src/game/scenes/RunScene.ts:1200
   **Changed by 039:** fixed; the scene caps the frame time at 100 ms and the comments name that cap. The dev overlay's frame time is the real, uncapped time (30-frame average); the physics figure is the scene's own step (`DevTimings.recordPhysics`, all slices of a stepped frame).
4. **Spawn-when-full comment contradicts the code.** `EnemyPool.freeSlots` says "the spawner waits
   for room instead of dropping one" (feature 013); `StageDirector.spawnDue` drops every due
   spawn when the pool is full ("no backlog"). — src/game/pools/EnemyPool.ts:283, src/game/systems/StageDirector.ts:300-312
5. ~~**A full drop pool loses a gear drop but not a stone or scroll drop's index.**
   `spawnNextRegularDropAt` increments `nextGearDropIndex` before `acquire()`; the stone, Purity
   and scroll paths increment only after a successful `acquire()`. The skipped gear index is never
   claimed (pointer 04-loot-items / 08-server-contract).~~ Wrong for real play: those three are
   DEV hooks; the kill path `tryDropFromEnemy` increments all four indices before `spawnDrop`'s
   `acquire()`, so a full pool skips (never claims) the index of every kind alike; only the DEV
   hooks are asymmetric. — src/game/systems/GearDropSystem.ts:296-333, 497-540, 764-806
6. **No device-pixel-ratio handling.** The canvas is rendered at CSS pixel size (1/3 of native per
   axis on a 3× iPhone) and nothing sets a camera zoom, so the world area a player sees depends on
   the device's CSS viewport. Unclear whether this is a deliberate performance choice.
   — src/game/PhaserBridge.ts:107-127
7. **The engine keeps running in the lobby.** The Battlefield is hidden with CSS only; Phaser's
   rAF loop runs and renders the idle (cold boot) or paused (after a run, before Return to Camp)
   scene behind the lobby. — src/App.tsx:93-103, 170-178
8. **"Disabled bodies cost nothing" is not quite true.** Pooled bodies are disabled with
   `body.enable = false`, so they stay in the Arcade world: every physics step bulk-loads all of
   them into the RTree and walks them in `preUpdate`. Cost grows with the pools' peak sizes, not
   the live count. — src/game/scenes/RunScene.ts:1325-1328, node_modules/phaser/src/physics/arcade/World.js:964-983
9. **Stale size comments.** `ProjectilePool` ("1024 is a safe ceiling"), `XpGemPool` and `XpGem`
   ("1 000 gems") describe old caps (the run uses 3,000 and 6,000); `XpSystem.forEachAliveGem`
   says the heartbeat runs "every 7 s" (it is 3,000 ms); `GearDropSystem.forEachAliveDrop` says
   the same "every 7 s" (added in verification). — src/game/pools/ProjectilePool.ts:11-13,
   src/game/pools/XpGemPool.ts:5-9, src/game/entities/XpGem.ts:65-68, src/game/systems/XpSystem.ts:129-133,
   src/game/systems/GearDropSystem.ts:321-324
10. **Glow comment out of date.** `buildGlowMaskTexture` explains that per-object glow filters
    "tank FPS" and a baked texture is used instead; the hero aura does use it, but every ground
    drop (60) and the hero's weapon / armor outline now use real Phaser 4 Glow filters.
    — src/game/scenes/RunScene.ts:1929-1956, src/game/entities/GearDrop.ts:99-115, src/game/entities/player/HeroItemGlow.ts:104-126
11. **Dead traffic and dead API.** `run:enemy-killed` is emitted on every kill but nothing in
    `src/` listens; `BossDirector.setParticlesEnabled` is never called. In a production build
    `run:combat-stats` still goes out every 500 ms (two O(n) `countAlive()` scans) though its only
    reader, the PerformanceOverlay, renders nothing there (added in verification).
    — src/game/scenes/RunScene.ts:1266-1270, 1681, 1710, 2108-2114,
    src/game/systems/BossDirector.ts:231-234, src/components/game/PerformanceOverlay.tsx:70-76, 107-108
12. **The projectile cap is tied to the enemy cap** (`Math.max(1_024, ENEMY_CAP)`), with no stated
    reason; raising the enemy cap raises the projectile cap. — src/data/crowd.config.ts:10
13. **Effects of every class are built for every hero.** Lightning (16 + 16), blood splashes (32) and
    sword slashes (4) are created in every run whatever the hero; the special skills, by contrast,
    build only the hero's own. — src/game/scenes/RunScene.ts:471-473, src/game/systems/SpecialSkillSystem.ts:22-26
14. **DEV-only cost in the pool.** In DEV every `acquire()` also runs an O(n) `countAlive()` until
    the 90 % warning fires (once per pool), so DEV timings of a big crowd are a little worse than
    production. — src/game/pools/ObjectPool.ts:72
15. **Orc sheets are about 114 MiB of decoded texture** for an enemy drawn 40 px tall (480 px
    frames at scale 1/12), loaded at app start by the idle scene. — src/game/scenes/RunScene.ts:370-379
16. **`DevTimings.tick` resets to 0** instead of subtracting the interval, so reports drift later
    than every 250 ms. — src/game/systems/DevTimings.ts:77-82

## Files covered

- src/game/pools/ObjectPool.ts
- src/game/pools/EnemyPool.ts
- src/game/pools/ProjectilePool.ts
- src/game/pools/ShieldArcPool.ts
- src/game/pools/XpGemPool.ts
- src/game/systems/DevTimings.ts
- src/game/systems/DamageNumberSystem.ts
- src/components/game/PerformanceOverlay.tsx
- src/components/game/GameCanvas.tsx
- src/game/PhaserBridge.ts
- src/data/crowd.config.ts
- vite.config.ts
- scripts/stage-art/inlineLimit.ts
