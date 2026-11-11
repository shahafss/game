# Brief 10: Performance and limits

Source: `inventory/10-performance-limits.md` (commit 5d6c15c). Constants are copyable from `src/data/crowd.config.ts`, `enemyTypes.config.ts`, `effectArt.config.ts`, `activeSkills.config.ts`, `specialSkills.config.ts`, `stageLooks.config.ts`, `groundLoot.config.ts` (area file, "Data").

## Ground rule (constitution V)

Hot loops allocate nothing. Every entity, projectile and effect is pooled. A pool may grow during a run only in bounded chunks toward a fixed data-defined cap, and frames between growth steps stay allocation-free. Feature 029 added this growth exception because a full prewarm of about 12,000 objects cost seconds on the iPhone. The iPhone, about 6× slower than the Mac, was the profiling target.

## Engine settings to replace consciously

- **Renderer:** WebGL is required for per-object Glow filters: 60 ground drops plus the hero's weapon and armor outline. The hero aura uses a baked glow texture. Antialias is on, with `pixelArt` and `roundPixels` off.
- **View:** RESIZE scale mode with no camera zoom, so 1 world px = 1 CSS px. The visible world equals the CSS viewport, so a portrait phone sees far less than a desktop. There is no device-pixel-ratio handling: a 3× iPhone renders at 1/3 resolution per axis, upscaled.
- **Frame loop:** `fps.target 120`, rAF, no frame limit.
  - Delta is the mean of the last 10 frames, and a raw delta above 200 ms is replaced by a history value of at most 200 ms.
  - The panic clamp limits delta to 8.33 ms for 120 frames after start, focus or tab return, and for the whole time the window is unfocused. On 60 Hz screens that is half speed.
  - No other delta cap exists, though comments claim one.
- **Physics:**
  - Arcade runs at a fixed 60 Hz step from an accumulator, while systems tick per frame. At 120 Hz, about every second frame has no physics step.
  - The broad phase is an RTree rebuilt every step from all bodies ever built, because pooled bodies are only disabled. Physics cost therefore scales with the pools' peak size, not the live count.
  - Four overlap pairs: projectiles and the hero, each against enemies and against bosses.
- **Time bases:** gameplay uses `delta × devSpeed × blinkScale` (blink scale 0.2 during Void Blink). Damage numbers, the run clock, UI throttles and the heartbeat use real time. The full mapping is in area file B.11.
- **Lifetime:** the engine boots once and never dies, and each run restarts the one scene, rebuilding all pools. In the lobby the canvas is only CSS-hidden, so the loop keeps rendering an idle or paused scene.
- **Batching:** the ground is one tileSprite for the 3,000 × 3,000 field, the edge is 4 tileSprites, and all props are one GPU sprite layer filled once.

## Pools

Generic pool behaviour:

- `acquire()` scans from index 0 for the first item that is not alive (O(n)).
- When none is free and the pool is below its cap, it synchronously builds `min(32, cap − size)` items, about 1–2.5 ms per 32 on the iPhone.
- At the cap it returns null.
- Pools never shrink within a run.
- Update loops walk the whole built array; there is no alive list.

| Pool | Cap | Built at start | Grows | When full |
|---|---|---|---|---|
| Enemies (regular, elite, splitter copies) | 3,000 | 128 | +32 | spawn dropped, not queued |
| XP gems (no physics body) | 6,000 (2 × enemy cap) | 256 | +32 | XP granted at once |
| Projectiles (hero, actives, Arrow Storm) | 3,000 (`max(1024, enemy cap)`) | 128 | +32 | shot not fired |
| Ground drops | 60 | all | no | drop and its claim index lost |
| Bosses / boss chests / skill chests | 5 / 20 / 2 | all | no | not spawned |
| Shield arcs | 300 | all | no | no arc drawn (block still works) |
| Shaman bolts | 200 | all | no | shot skipped |
| Blast rings / block sparks | 16 / 16 | all | no | skipped |
| Splitter queue (3 copies each) | 256 | — | no | split and its XP/gold lost; copies not fitting the enemy pool skipped |
| Damage numbers (Text) | 100 | all | no | number skipped |
| Blood splash / beam / halo / slash | 32 / 16 / 16 / 4 | all, for every class | no | skipped |
| Blink bolts / Cleave spikes | 6 / 20 | all (own hero) | no | skipped / fixed |
| Fireball explosions / Meteors | 16 / 8 | on first pick / at L5 | no | picture skipped / meteor and its damage skipped |
| Toxic puddles / bloom queue | 16 (≤4 per cast) / 8 | on first pick | no | skipped |
| Typhoons / shuriken split queue | 5 / 16 | at L5 / — | no | skipped |
| Golden Ward / Divine Halo sprites | 70 / 37 | lazy | no | fixed sets |
| Ambient specks | min(48, look) | all | no | — |
| Kill / boss-death particles | 6 / 32 per event | engine | unlimited | — |

The crowd buffers are sized once for the full cap, about 364 KB including a 256×256 cell grid.

## Other hard caps

- **Spawning:**
  - At most 5 scheduled regular slots per frame. A swarmer group of 8–12 may overshoot, giving ≤16 enemies per frame, and the rest carries over.
  - Throughput depends on frame rate: 600 slots/s at 120 fps, 300/s at 60 fps.
  - Timeline events spawn `min(count, freeSlots)`, and a mini-boss is skipped when the pool is full.
- **Shaman bolts:** at most one bolt hits the hero per frame.
- **Void Blink auto-target:** ≤16 sampled points, with two RNG draws each.
- **Snapshot:** keeps ≤2,000 regular enemies (the nearest, by quickselect), all elites and bosses, and ≤500 gems. The XP of the gems left out is summed into the last saved gem.
- **Area hits and Meteor search:** walk every built enemy (O(n)).

## Culling, bounded work, throttles

- **Crowd separation:**
  - Runs only on a grid covering the view plus 96 px, in 30 px cells, clamped to ≤256×256.
  - Off-grid enemies get no push.
  - Each enemy stops after 10 neighbours or 24 candidates. Hold logic is off.
- **Ground-drop Glow:** drops more than 32 px outside the view are hidden so their Glow filter doesn't run.
- **Specks:** wrap into the view plus 32 px, so the same ≤48 fill any view, spread thinner on large views.
- **Obstacles:** a static 128 px grid, ≤2 push passes and 10 px sub-steps. Resolution runs once per frame after physics.
- **Phaser→Vue throttles (real time):**

  | Event | Rate |
  |---|---|
  | HP, heal, run counters (on change) | ≤100 ms |
  | Cooldown | per 100 ms of progress |
  | Stage clock | on change |
  | Combat stats (two O(n) counts, also in production, read only by the dev overlay) | 500 ms |
  | Heartbeat | 3 s real time |

  Not throttled: XP changed (once per gem), enemy killed (no listener), loot collected (builds a full snapshot).

## Measured costs and budgets

- **Feature 029 baseline on the iPhone, before the fix:**

  | Action | Before | Breakdown |
  |---|---|---|
  | Return to Camp | 2.5–2.7 s, frozen | mostly teardown |
  | First Start Battle | 4.4 s | 2.5 s teardown of the idle scene, 0.8 s build, 0.9 s first frame |
  | Later starts | 1.0–1.1 s | — |

- **Feature 029 goals (met):**
  - SC-001: lobby drawn within 0.5 s of Return to Camp.
  - SC-002: first fight frame within 0.5 s of client work, server time excluded.
  - Both hold for any crowd size and after 10 runs in a row.
- **Fixes:**
  - Small initial pools (128 / 256 / 128).
  - Engine animation-listener purge before scene stop (teardown was quadratic).
  - Teardown deferred two frames after the lobby is drawn.
- **Memory:** nine orc sheets (480 px frames drawn at 40 px) are ≈114 MiB of decoded RGBA, loaded at app start. This is the dominant texture cost.
- **Per-system frame times:** none are recorded. Only the DEV probe exists.

## Build and loading

- **Single JS chunk:** ≈2.07 MB, with no code splitting.
- **Loaded at boot:** the hero atlas and rig, the effects, skills and loot atlases, weapons and the orc sheets.
- **Lazy:** stage art (ground, edge, props), never inlined, loads when a stage of that look first starts. Item icons are never inlined.
- **Caching:** textures stay cached across runs, and baked textures are made once per app.
- **Budget:** feature 027 records the skills atlas at 96.8% of 512 KB (project records, not this file).

## DEV tools to reproduce

- **DevTimings:** 30-frame means of the separation pass, the enemy loop, physics (upper bound) and frame delta, plus the holding count. Sent at most every 250 ms and compiled out of production.
- **PerformanceOverlay (DEV only, backtick or Stats button):**
  - FPS, coloured at ≥55 and ≥40.
  - Enemy and projectile counts.
  - Subscriber count, DOM node count and JS heap, polled every 1 s.
  - The timings above.
- **Pool warning:** one-time warning at 90% of a pool's cap.
- **Stress tools:** spawn N grunts, spawn 1/10/50 of a type, and dev speed ×1/2/4. Dev speed scales physics, timers and tweens; the heartbeat stays 3 s real.

## Platform assumptions

- **Page:** touch-first, with no zoom and `touch-action: none`. DPR and view size are covered under Engine settings.
- **Hidden tab:** stops the loop. On return there is no catch-up and the clamp runs.
- **Hitches:** a hitch longer than 200 ms makes game time fall behind real time, and the spawn backlog then drains at 5 slots per frame.

## Oddity decisions affecting this area

- **#2 (one clock):** no slowdown on 60 Hz screens, and physics and systems advance on the same step. The plan picks one policy (a fixed step, or a variable delta with a clamp). Tweens, scenery and damage numbers follow it. Restate the per-frame limits (spawn batch, one bolt hit) per step or per second so they stop depending on the device's frame rate.
- **#6 (no recycling mid-death):** an enemy returns to the pool only after its 1,000 ms death clip. Dying enemies stop counting as free, so decide whether the pool has headroom above the 3,000 alive cap or the cap includes the dying. Also state the full-pool rule: drop (the code) versus wait (a stale comment).
- **#7 (resume as it was):** the richer snapshot must fit the snapshot caps and the per-heartbeat cost.
- **#8 (never lose a drop):** a full 60-slot ground pool may no longer lose a drop or its claim index. Options are a queue, merging, or a growing pool, and Glow cost must stay bounded.
- **#10 (render size):** render sharp at native resolution where performance allows, with the view still tied to screen size. Today's 1/3-res iPhone render hid the fill-rate cost, so a per-device resolution-scale policy is needed.
## Open points for the architect

1. **Wide PC / 4K views (several times a phone's area):** decide whether these scale or stay fixed. Off-grid enemies getting no push becomes visible on large views.
   - the enemy cap
   - the 256-cell separation grid (≈7.7k px wide)
   - the 48 specks
   - drop culling
   - spawn distances
   - the snapshot caps
2. **Projectile cap:** keep it tied to the enemy cap or make it independent.
3. **Spatial model:** choose one whose cost tracks live, not peak, counts: a custom hash, ECS/Jobs, or Unity 2D physics with thousands of bodies.
4. **Pool policy:** bounded growth (128 initial, +32 chunks) versus prewarm behind a loading screen. Use alive lists or swap-remove instead of O(n) scans.
5. **Particle caps:** cap the kill and boss-death bursts, which are unbounded today.
6. **Texture budget:** shrink the orc sheets for mobile memory, and build only the current class's effects.
7. **Frame-rate targets:**
   - Lobby versus run: decide whether the run scene keeps rendering in the lobby.
   - 60 vs 120 Hz on iPhone.
   - Steam: vsync or uncapped.
   - Reference point: the Unity spike held 60 fps at 800 enemies on an iPhone 13 in Low Power Mode.
8. **Suspend and focus:** define pause rules for mobile suspend and PC focus loss, and how the heartbeat behaves.
9. **Start and return budgets:** carry SC-001/SC-002 (≤0.5 s on the reference phone) over as targets.
10. **Throttles:** the Vue throttles become UI-update throttles. Decide which matter, and drop dead traffic.
