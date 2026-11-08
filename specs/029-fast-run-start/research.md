# Research: Fast Run Start and Return (029)

All measurements below were taken on 2026-11-08 in the in-app browser (Chromium, Mac) against the
local dev server, unless marked "iPhone". The iPhone profile of 2026-11-07 ran about 6× slower
than the Mac (Mac teardown 430 ms vs iPhone 2.5 s; Mac pool build 125 ms vs iPhone 0.8 s), so
iPhone estimates below are Mac × 6.

## Baseline facts

- The idle RunScene built at app boot already holds **12,815 display objects**, **6,006 arcade
  bodies** and **12,179 update-list entries** (3,000 enemies + 6,000 gems + 3,000 projectiles,
  plus about 800 other objects).
- Mac: `game.scene.stop("RunScene")` takes **414–430 ms**. Building the idle scene again
  (`game.scene.start("RunScene")`, cold-boot path, every pool at its cap) takes **125 ms**.
- Phaser's own SHUTDOWN listeners (display list, update list, physics) were registered at boot,
  before `RunScene.create()` registers its own `shutdown`, so the whole object teardown runs
  before `RunScene.shutdown()`. That matches the iPhone marks: 2.5 s between `scene.stop` and the
  first line of `RunScene.shutdown()`.

## R1. What makes the teardown slow

**Finding**: `Sprite.preDestroy` took **322 of the 414 ms** (12,173 calls). It calls
`AnimationState.destroy()`, which removes the sprite's `REMOVE_ANIMATION` listener from the
**game-wide** animation manager (`game.anims`). That manager held **12,175** listeners (one per
animated sprite), and each removal scans and rebuilds the listener list, so the teardown grows
with the square of the sprite count.

**Experiment**: `game.anims.removeAllListeners(Phaser.Animations.Events.REMOVE_ANIMATION)` (0.1
ms) right before `game.scene.stop("RunScene")` cut the stop from **430 ms to 79 ms** on the Mac
(5.4×). The remaining cost is spread evenly across objects (display list and update list removal,
event emitters, bodies): about **6 µs per object on the Mac, about 37 µs on the iPhone**.

**Decision**: before every stop of RunScene, PhaserBridge drops all `REMOVE_ANIMATION` listeners of
the game's animation manager in one call (one private helper used by both `startRun` and
`endRun`).

**Why it is safe**: that event fires only when an animation is removed from the manager. The game
never removes animations (`registerOrcAnimations` only creates them, guarded by
`anims.exists`), every listener belongs to a sprite of RunScene (the lobby is Vue), and the
sprites that hold them are destroyed in the same synchronous call. Sprites created by the next run
register their listeners again.

**Alternatives considered**: removing the listener in RunScene's own SHUTDOWN handler (too late:
Phaser's handlers run first); patching Phaser (no: a vendored patch is a maintenance burden and
the fix is one call).

## R2. Keep pools across runs, or build them only as needed

**Decision**: pools **start small and grow in chunks** up to the unchanged caps. RunScene keeps
its stop/start life cycle (every run starts from a freshly created scene).

| Pool | Cap (unchanged) | Initial size | Growth chunk |
|---|---|---|---|
| Enemies | 3,000 (`ENEMY_POOL_CAPACITY`) | 128 | 32 |
| XP gems | 6,000 (`GEM_POOL_CAPACITY`) | 256 | 32 |
| Projectiles | 3,000 (`PROJECTILE_POOL_CAPACITY`) | 128 | 32 |

- Start cost becomes about 512 pool objects instead of 12,000: about 5 ms on the Mac, about 30
  ms on the iPhone.
- Teardown cost becomes proportional to what the run actually used. A short run tears down a few
  hundred objects. A run whose pools grew to every cap tears down about 12,800 objects: about 80
  ms on the Mac, about 0.45 s on the iPhone with R1. R3 keeps that cost off the "lobby is drawn"
  moment.
- Growth: `acquire()` with no free item and room left under the cap creates
  `max(1, min(chunk, cap − size))` new items synchronously and returns the first one. At about
  33–77 µs per object on the iPhone (enemies 33, projectiles 48, gems 77), one chunk of 32 costs
  about 1–2.5 ms. It happens only when the pool's peak grows: at most `cap ÷ 32` times per pool
  per run (94 for enemies, 188 for gems), never in steady state.
- At the cap, `acquire()` returns `null` exactly as today (spawner waits; gem value is granted
  directly, FR-029 of feature 015).
- `ObjectPool` gets an optional `initialSize` (default = capacity, so GearDropSystem and
  BossDirector keep full prewarming) and an optional growth chunk. The items array is mutated in
  place (`push`), so every holder of `pool.all` keeps a valid reference.
- `EnemyPool.freeSlots()` must count against the **capacity**, not the current size:
  `capacity − countAlive()`. Today it is `all.length − countAlive()`, which would wrongly report
  a full pool once growth exists.
- Anything applied to "every pooled item" must reach items created later. Checked: the enemy hit
  listener is applied in the factory (already handles "current and future"); the ability listener
  and the obstacle field live on the pool or system, not the items; shield arcs are passed in the
  factory. The implementer re-checks every loop over `pool.all` that configures items (not
  per-frame work) and moves any such setup into the factory.

**Alternatives considered**:

- **Keep RunScene alive and reset runs in place (persistent pools)**: zero build and teardown
  cost, but it replaces the scene's "fresh boot" contract with a manual reset of everything a
  restart cleans today: about 30 systems, timers, tweens, colliders, cameras and camera filters,
  input keys, scene event listeners, and the physics world that Phaser recreates on each start.
  Any missed item leaks state into the next run (FR-003), and the scene-reuse path is where an
  earlier black-canvas bug came from (comment in `PhaserBridge.bootEngine`). Rejected: much larger
  change, much higher regression risk, for a gain the chosen design mostly reaches.
- **Detach pooled objects before a stop and re-attach them after the start**: Phaser creates a
  new arcade `World` on every scene start (`ArcadePhysics.start`), so bodies would have to be
  moved between worlds through internals. Rejected as fragile.
- **Smaller caps**: forbidden (FR-004).
- **Background per-frame top-up to keep headroom**: not needed at these costs (a chunk is 1–2.5 ms
  on the iPhone); adds a per-frame call and a budget to tune. Can be added later if the phone
  profile shows growth hitches.

## R3. Return to Camp draws the lobby first

**Decision**: the results screen's **Return to Camp** switches Vue to the lobby first (as today:
`runSession.endRun()`), then waits until the lobby has been drawn (two animation frames), and only
then emits `cmd:return-to-lobby`, which stops RunScene. If a new run has started in the meantime
(`inRun` is true again), the delayed emit is skipped, so it can never stop the new run.

- The lobby appears in 0.05–0.16 s (iPhone, measured), so SC-001 holds whatever the teardown costs.
- The teardown that follows (up to about 0.45 s on the iPhone for a run that filled every pool, a
  few ms for a short run) happens while the lobby is already on screen. A tap in that window is
  delayed, not lost.
- RunScene staying alive for two more frames is harmless: the run has ended (results screen
  shown), the battlefield layer is hidden by CSS as soon as `inRun` is false, and nothing listens
  to player input then.
- A second tap on Return to Camp: the modal hides on the first tap (`visible = false`), so the
  button cannot be pressed twice; the deferred emit is guarded by one pending handle.
- Start Battle tapped within those two frames: `startRunOnServer` waits for the server first, and
  `PhaserBridge.startRun` stops the scene itself before starting it, so the order stays correct;
  the deferred emit sees `inRun` true and does nothing.

**Alternatives considered**: a loading overlay during the freeze (FR-008 says only if the target
cannot be met; it can); time-slicing the teardown across lobby frames (more code for the same
visible result).

## R4. Start Battle loading state

**Decision**: the button uses HomeView's existing `starting` ref: while it is true the button is
disabled, shows a spinner and the label "STARTING…", and keeps its size. The tap handler already
ignores taps while `starting` is true. The start is network-bound before any heavy work, so the
loading state is drawn during the server wait. The spinner animates with `transform` only
(constitution V).

## R5. First start after opening the app: the 0.9 s first frame

On the iPhone, the first start's first frame took 0.86 s; later starts took 0.04–0.11 s. Two
likely causes, both one-time per session:

1. **Garbage collection** after the 2.5 s teardown of 12,800 objects that ran just before it (later
   starts had no teardown right before them: Return had already happened in the lobby). With R1
   and R2 that teardown is a few hundred objects, so this cause goes away.
2. **One-time GPU work** on the first frame that shows run objects (shader programs compiled on
   first use).

**Decision**: no warm-up code now. The phone re-profile at Phase D measures the first start again.
If its first frame is still above 0.2 s, a follow-up task adds a warm-up during app load (the
idle scene draws one instance of each run look for a frame behind the loading screen). This keeps
code that may not be needed out of the feature (constitution VI).

## R6. CORS preflight caching

**Decision**: `enableCors` gets `maxAge: 600` (seconds), which sends `Access-Control-Max-Age: 600`
on preflight responses. 600 is the most WebKit honours (Chromium caps at 7,200, Firefox at
86,400), so one value works for the iPhone too. Origins, methods, headers and credentials stay as
they are. A server test checks the header on a preflight from an allowed origin and that a
disallowed origin still gets no `Access-Control-Allow-Origin`.

**Note**: the browser caches a preflight per origin, URL and method, so the saving applies to
repeated calls to the same endpoint (heartbeats, claims, player actions), not to the first call
of each kind.

## R7. Railway region (out of scope)

`/health` (no database work) answers in about 0.4 s from Israel, of which about 0.25–0.3 s is
between Railway's Amsterdam edge (`x-railway-edge: ams1`) and the server. Moving the service to
Railway's EU West region would roughly halve every server call. It is a manual change in Railway's
service settings; the user decides whether to make it.

## R8. How the result is measured

- **Unit tests** cover the logic: pool growth and caps, `freeSlots`, the listener drop before a
  stop, the deferred return and its guard, the button's loading state, and the CORS header.
- **Mac check (coordinator, T009)**: in the in-app browser against the local dev server, the idle
  scene's display-object count after app load is about 1,300 (not 12,800), and `scene.stop` plus
  `scene.start` of the idle scene take a few ms each.
- **iPhone (user, Phase D)**: the same method as the 2026-11-07 profile: temporary timing marks
  in a production build served to the phone from the Mac, three runs, then the marks are removed.
  The marks are not committed.
