# Research: Healing Pickups and Screen-Fair Combat

Feature 043. Each decision lists what was chosen, why, and what else was weighed. Code facts were checked against `dev`
at 0b96cf6 on 2026-12-04.

## Findings that shape the design

- **No camera zoom.** `PhaserBridge` uses `Scale.RESIZE` with no zoom, so 1 world px = 1 CSS px. On a phone in portrait
  the camera's `worldView` is about 390 x 844; half its width (195 px) is less than `MIN_SPAWN_DIST_PX` (220).
- **Targeting** is 13 straight loops over `EnemyPool.all` and `BossDirector.allBosses`; no spatial grid and no camera
  read. Helpers: `src/data/basicAttackTargeting.rules.ts` (`collectNearest`, `nearestTargetsInto`, `nextChainTarget`) and
  `src/game/util/math.ts` (`nearestTarget`, `nearestUnhitTarget`). `AttackContext` and `ActiveSkillContext` both carry
  `scene`, so `scene.cameras.main.worldView` is reachable without new wiring.
- **Spawns** all go through `StageDirector` on the seeded `spawn` stream, from `fittedWorldView()` (the camera view moved
  back inside the field). The ring (`ringPositions`) ignores the view: a fixed 360 px circle. The boss is placed by
  `bossSpawnPoint` 280 px from the hero towards the arena centre, which is 280 px to the right when the hero stands on the
  centre (the usual case), so it starts off screen on a phone. The server imports none of these rules.
- **Pickups:** `SkillChestSystem` (fixed sprites, `place()` out of obstacles, `snapshot()`/`restore()`, `clear()` on
  victory) is the closest template. Ground loot is drawn from the loot atlas (`item_loot`, 56 px frames shown at 28 px).
  `Player.heal(amount)` clamps to max HP. No heal feedback exists today. HP reaches the HUD through `emitHpNow()`
  (`run:hp-changed`).
- **Snapshot:** `MidRunSnapshot.loot` is a union over `type`; `hydrateRunLoot` skips unknown types and the persistence
  validator only checks that `loot` is an array, so a new loot type needs no load change and no server change.
- **Obstacles** are seeded by stage (not by run), disjoint convex shapes at least 96 px apart and from the field edge, so
  no open spot is walled off. Props are walk-over; `buildPropLayout` is pure but its placements are not kept after the
  props are drawn.
- **Art:** the CraftPix "100 RPG Game Icons" pack (606038), already licensed and used for the gold pile, has red potion
  flasks (#60, #62) but no meat. The item-art build already draws one picture (the grey pouch) from an inline SVG.

## R1 — Heal schedule as stage data

**Decision**: `src/data/healing.config.ts` holds the tuning: `MEAT_HEAL_SHARE = FALLBACK_HEAL_SHARE` (imported, so the two
cannot drift), `MAX_WAITING_MEAT = 3`, `DEFAULT_HEAL_SCHEDULE` (meat at 120, 240, 420, 540, 720 and 840 s, frozen).
`StageConfig` gains `healSchedule: readonly HealEntry[]`, filled with the default list for all 50 stages in
`buildStage`. Difficulty does not enter (hard uses the same list). `src/data/healing.rules.ts` holds the pure rules:
`healScheduleIsValid(schedule, bossTimes)` (FR-005, FR-006), `healAmount(kind, maxHp, hp)`, and the cursor step
(R3).

**Rationale**: stage data is where later stage scripts (041 part B) will write; a field on `StageConfig` keeps one
source. The shared constant satisfies FR-003.

**Alternatives**: a per-stage override map next to the default (more code with no user today); computing the list from
the boss times (the user fixed the times, so a plain list is clearer).

## R2 — Where a meat lands (FR-007, FR-008)

**Decision**: a pure `pickHealSpot(rng, input, out)` in `src/data/healPlacement.rules.ts`. The rng is derived per entry,
`createRng(deriveSeed(runSeed, "heal:" + entryIndex))`, the same per-index pattern the gear drops use, so a spot depends
only on the seed, the entry, and the inputs, never on what else drew before it, and no stream state is saved. Each try
draws x and y uniformly in the field shrunk by `HEAL_FIELD_PAD_PX` (48, the spawn pad). A try is rejected when it is:

1. within `HEAL_MIN_HERO_DIST_PX` (100) of the hero;
2. within `HEAL_OBSTACLE_CLEARANCE_PX` of any obstacle, checked with `obstacleOverlapsCircle` over every obstacle (the
   active flag is ignored, so a closed arena changes nothing);
3. overlapping a prop box (props are stored as boxes, R9);
4. within `HEAL_OBJECT_CLEARANCE_PX` (40) of an object on the ground: a chest, a skill chest, a gear drop, a coin pile
   or another healing pickup, given as a flat list of points.

Up to `HEAL_PLACEMENT_TRIES` (64) tries; if all fail (never seen on the real layouts), the last try is pushed out of
obstacles with `resolveDropPoint`. XP gems are not "objects" (they fly to the hero at once).

**Rationale**: uniform over the field matches "anywhere on the map"; per-entry seeding keeps replay simple; rejection
keeps the rule short. The 3000 x 3000 field with 32 obstacles and walk-over props leaves well over half the area free,
so 64 tries fail with negligible chance; SC-003 checks 1,000 seeds per look.

**Alternatives**: the run's `spawn` or a new named stream (state to save and order to keep); a precomputed list of free
spots per stage (bigger, and still needs the dynamic object check).

## R3 — Schedule progress, skips and resume (FR-009, FR-017, dev jump)

**Decision**: the progress is a cursor: the index of the next entry. Each frame while playing,
`nextDueEntry(schedule, cursor, stageTimeMs)` returns the entry when `stageTimeMs >= atMs`; the system drops it (or
skips a meat when `MAX_WAITING_MEAT` meats wait) and advances the cursor. The cursor is never saved: on resume it is
rebuilt as the number of entries with `atMs <= stageTimeMs` (`healCursorAt`), because an entry is always handled in the
frame its time is reached and stage time only grows. This holds only if the schedule step runs right after
`stageDir.update` in the same frame, before any heartbeat save (plan review W4); T006 fixes that order with a test.
A dev jump passes the clamped time the stage director actually jumped to (`stageDir.stageTimeMs` after `jumpTo`). A dev jump to `target` sets the cursor to the number of entries
with `atMs < target`, mirroring `StageDirector.jumpTo` for timeline events, so skipped entries never drop and an entry
exactly at the target drops normally. Pickups on the ground go into the snapshot as `{ type: "heal", kind, x, y }`
loot entries and are restored by `hydrateRunLoot`. A run saved before this feature has no such entries and continues
from its stage time (FR-018).

**Rationale**: no new snapshot field, no migration, and resume cannot double-drop.

**Alternatives**: save the cursor (works, but it is derivable, and a stored copy can disagree with the stage time).

## R4 — Picking up (FR-013 to FR-016)

**Decision**: a new `HealPickupSystem` (`src/game/systems/HealPickupSystem.ts`) modelled on `SkillChestSystem`: a fixed
array of `HEAL_PICKUP_SLOTS` (8) loot-atlas sprites created at run start (no pool growth), depth as other ground loot.
The schedule step runs only while the stage clock plays; the touch step runs on every frame that is not paused, a level-up or the victory collect, boss fights included. It tests touch with the pure `touchesPickup(heroX, heroY, x, y)`:
distance <= `HERO_BODY_RADIUS` (13) + `HEAL_TOUCH_RADIUS_PX` (12). The pickup radius, its bonuses and the magnet are
never read. A touched pickup is always consumed (FR-014): the system calls `player.heal(healAmount(...))`, then
`onHealed(amount)`, which RunScene wires to `emitHpNow()` and a heal number at the hero's position. 8 slots cover 3 meats + 2 boss elixirs + up
to 3 scheduled elixirs; `healScheduleIsValid` rejects a schedule with more than 3 elixirs. On victory and teardown the
system's `clear()` hides everything (as skill chests do); it is not part of the victory pull.

**Rationale**: the template already has obstacles, snapshot and victory handling; a fixed small array satisfies
constitution V without a pool class.

## R5 — Boss elixir (FR-011, FR-012)

**Decision**: in `RunScene.onBossKilled`, for boss index 1 and 2 only, `healPickups.dropElixir(x, y, heroX, heroY)` (first spot `x - ELIXIR_OFFSET_PX, y`)
with `ELIXIR_OFFSET_PX = 48`: the boss chest sits at (x, y) and the skill chest at (x + 48, y), so the elixir mirrors the
skill chest on the other side. The spot is pushed out of obstacles like the skill chest. Enemy and mini-boss deaths are
untouched.

Revised (plan review W8): so the elixir is never eaten by accident at the moment it drops, the spot is the first of
`(x - 48, y)`, `(x, y + 48)`, `(x, y - 48)` that is at least `ELIXIR_HERO_CLEARANCE_PX` (60) from the hero (else the
first), then pushed out of obstacles. This follows the meat's "never under the hero" rule.

## R6 — Heal feedback (FR-015)

**Decision**: `DamageNumberSystem.spawnHeal(x, y, amount)` shows a green `+N` from the same text pool (no new pool),
only when `amount >= 1`. The HP bar rises through the immediate `emitHpNow()`. No sound (the game has none yet).

## R7 — Attacks choose targets only inside the visible view (FR-019 to FR-021)

**Decision**: a pure `isInView(x, y, view)` in `src/data/visibleView.rules.ts` (edges inclusive; `ViewRect` is moved
here from `eventShapes.rules.ts`, no re-export). The visible view is the camera's own `worldView`, read once per
attack (not the spawn view moved inside the field). A `view` parameter is added to every choosing helper, tested next to
the `alive` check:

| Choice point | Change |
|---|---|
| `collectNearest` / `nearestTargetsInto` (Archer and Multishot targets, Mage later bolts) | `view` param |
| `nextChainTarget` (Chain Lightning bounces) | `view` param |
| `math.ts` `nearestTarget` (Mage first bolt, `findAimTarget`: Twin Fang, Fireball 1-4, Shuriken throw, Wind Boomerang) | `view` param |
| `math.ts` `nearestUnhitTarget` (Shuriken bounce: a new choice mid-flight) | `view` param |
| `ToxicPool.nearestNotChosen` | moved into the pure `nearestUnchosenInto` in `basicAttackTargeting.rules.ts` with a `view` param (constitution IX) |
| Fireball meteor | `densestCells` (`activeSkills.rules.ts`, already pure) gains a `view` param and skips points outside it |

Unchanged: Warrior Cleave (aims along movement), Golden Ward, Typhoon, split rings, Arrow Storm, special-skill radius
hits, arrows in flight and volley lock-ons (chosen at fire time). Void Blink already uses the view.

**Rationale**: one pure test at the choice points; ranges stay as they are, so the view can only remove targets. Edge
inclusion keeps today's tests that place targets exactly on the stub view's edge valid; tests that prove the 520 px range
get a wider stub view.

**Alternatives**: shrinking weapon ranges on phones (changes desktop play and the balance model); filtering the enemy
list once per frame into a view list (an extra array pass and a second list to keep in sync).

**Constitution IX note**: `nearestTarget` and `nearestUnhitTarget` stay in `src/game/util/math.ts` (pure, no Phaser
import); the new rule itself (`isInView`) is in `src/data`. Moving the generic nearest helpers is not needed for the
rule to run on a server, so it is left out of scope. The two choice loops that live inside Phaser systems (Toxic Pool,
meteor binning) do move into `src/data` as above, because this feature touches them.

`ViewRect` moves to `visibleView.rules.ts` and its three importers (`StageDirector.ts`, `spawnView.rules.ts`,
`spawnPoints.rules.ts`) and their specs are updated; no compatibility re-export (constitution VI).

## R8 — Enemies start in view or just off it (FR-022 to FR-025)

**Decision** (revised after plan review round 1, findings C1, C2, W1, W3, W9): the **spawn area** is the fitted view
grown by `SPAWN_OUTER_MARGIN_PX` (100), minus a disc of `MIN_SPAWN_DIST_PX` (220) around the hero, kept inside the world
pad. Its two parts are the **screen** (the fitted view itself) and the **band** (the grown view minus the view).

- **Regular stream, mini-boss, DEV spawns**: `edgeSpawnPoint` is replaced by `areaSpawnPoint(view, rng, heroX, heroY,
  min, max, keepOut, out)`. One draw picks the part: the screen with probability `ON_SCREEN_SPAWN_SHARE` (0.25), else
  the band. Then up to `SPAWN_AREA_TRIES` (8) tries of 2 draws each: uniform in the screen, or uniform in the band
  (pick one of the four band strips by area, then a point in it, using the 2 draws as one stratified sample). A try
  wins when it is at least `MIN_SPAWN_DIST_PX + keepOut` from the hero and, for the band, at most
  `SPAWN_OUTER_MARGIN_PX - keepOut` beyond the view. `keepOut` is 0 for a single enemy and `SWARMER_GROUP_RADIUS_PX`
  (40) for a swarmer group, so every group member also obeys the area (W1). If no try wins, the last try is pushed out
  radially to that minimum and clamped, as today. Draws: 1 + 2 per try. The 0.25 share is a tuning value; the plan
  review asked how many enemies should appear on screen, so the user confirms it at the Phase B gate (pure uniform
  sampling would put about 40% on screen on a phone and 75% on a desktop).
- **Ring**: `ringPositions` takes the view: point i sits at angle `2*pi*i/count` on an ellipse centred on the hero with
  semi-axes `max(MIN_SPAWN_DIST_PX, halfWidth + RING_VIEW_MARGIN_PX)` and the same for height (`RING_VIEW_MARGIN_PX` =
  40), then clamped to the world. 0 draws. `RING_RADIUS_PX` is removed.
- **Rush** (C2): the side and along-edge shift are drawn as today (2 draws). If `count` fits one row at
  `RUSH_SPACING_PX` (40) along the grown edge, it is today's single line 60 px outside the edge (centre clamped so the
  line stays within the grown span). Otherwise the rush becomes rows: spacing `RUSH_PACKED_SPACING_PX` (28) along and
  across, `floor(span / 28) + 1` enemies per row, the first row at the outer limit (100 px beyond the edge) and further
  rows stepping towards the hero; any point that would come closer than `MIN_SPAWN_DIST_PX` is pushed out radially to
  it (a guard for the largest rushes on a narrow side). Heading as today (towards the hero from the formation's middle).
  This keeps every enemy inside the area at the real counts (16 to 32 on stage 1 normal, up to 200 on stage 50 hard).
- **Swarm** (C1): the side, shift and rotation are drawn as today (3 draws); the centre sits `SWARM_CENTRE_OUTSIDE_PX`
  (20) outside the edge. If the centre is closer than `MIN_SPAWN_DIST_PX + SWARM_RADIUS_PX` (300) to the hero, it slides
  along the edge, away from the hero's projection, until it is 300 px away (deterministic, no draw), clamped to the
  grown span less the radius; a final guard pushes any single point closer than 220 px out radially. On a phone side
  edge the needed slide is about 210 px, well within the 442 px half span.
- **Boss** (W3): `bossSpawnPoint` takes the visible view shrunk by `BOSS_VIEW_INSET_PX` (48). Candidates in order:
  today's direction (towards the arena centre, or +x when on it), then up, down, left; the first point at 280 px that
  lies in the shrunk view and within the arena (<= radius - 60 from its centre) wins; if none, today's point is clamped
  into the shrunk view. When the view is empty (the camera has not rendered yet, as on the resume fallback), the same
  390 x 844 stand-in view centred on the hero as the spawn rules use is taken, so the boss still starts on screen on a
  phone. On a phone in the usual case this puts the boss 280 px above the hero.
- **Empty view guard**: `areaSpawnPoint`, `ringPositions`, `rushPositions` and `swarmPositions` treat a zero-size view as
  a view of `FALLBACK_VIEW_WIDTH_PX` x `FALLBACK_VIEW_HEIGHT_PX` (390 x 844) centred on the hero (spawning starts after
  the first render, so this only protects tests and the first frame).

**Rationale**: matches the user's rule (some enemies on screen, a minimum distance from the hero, the rest slightly off
screen) with the smallest change per shape; enemy counts, times and strength are untouched (FR-025), so feature 041's
checks hold.

**Test impact (stated reasons go into the changed tests)**: `spawnPoints.spec.ts` exact points and the 2-draw rule;
`eventShapes.spec.ts` ring radius and the rush and swarm golden values; `StageDirector.spec.ts` "outside the view"
asserts, the ring radius assert and the per-frame draw count; the sha1 spawn fixture `stageDirectorSpawns034.json` is
regenerated (`UPDATE_FIXTURE=1`); `arenaRules.spec.ts` gains view cases; `runSceneObstacles.spec.ts` and
`RunSceneCapture.spec.ts` probes gain a camera.

**Alternatives**: keep spawning only outside the view (the user asked for in-view spawns too); pure uniform sampling
(about 75% on screen on desktop, see above); a single long rush line (its ends start far off screen, against FR-022).

## R9 — Props as objects for placement

**Decision** (revised, W6): a pure `buildPropBoxes(placements, art, frameSizes): Float32Array` is exported from
`src/data/stageLayout.rules.ts` (4 numbers per prop: centre x, y, half width, half height, using the same box the
layout's private obstacle-overlap test uses), so the placement tests and the game build identical boxes.
`StageLookSystem.buildProps` calls it once per run and exposes the result as `propBoxes`; the fallback look has none.

## R10 — Art (FR-026, FR-027)

**Decision**: two new `ItemArtKey`s in the loot atlas: `elixir` from CraftPix 606038 `PNG/without background/62.png`
(red round flask; same pack and licence as the gold pile), and `meat` drawn by the item-art build from an inline SVG
(a roast drumstick: brown meat with highlight, bone end), like the existing grey pouch. `src/assets/items/SOURCES.md`
records both. The atlas stays within its size budget (the build's budget check). The play-test (SC-008) confirms they
read well on every look; if the SVG meat reads poorly, swapping in another licensed picture is a one-line config change.

**Alternatives**: Shikashi's pack has a chicken leg, but it is 32 px pixel art (style clash) and parts derive from
CC BY 3.0 designs (attribution); Lior's pack licence is still unconfirmed.

## R11 — Model choice for the implementer (project rule)

Spawn shapes, the boss rule and targeting (crowd and spatial logic) go to Opus at xhigh; the heal rules, system, art,
snapshot and docs go to Sonnet.
