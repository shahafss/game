# Data model: Spawns and dying enemies (034)

Runtime objects only; nothing is saved or sent to the server.

## Enemy (changed)

| Field / method | Before | After |
|---|---|---|
| `alive` | `false` from the kill on | unchanged |
| `isDying` | `true` for the 1,000 ms clip | removed |
| `deathCleanup`, per-death `animationcomplete` listener | set in `die()` | removed |
| `die(onComplete)` | plays the death clip, releases on completion | `die()`: ends gameplay, hides the sprite, stops the animation; no callback, no `reset()` (research R1) |
| Fields after the kill (`archetypeId`, stats, position) | kept until the clip ends | kept until the slot is taken again (`spawn()`); a never-reused enemy is not reset (hidden, body off, destroyed with the scene) |

State transitions: `free → alive (spawn) → free (die)`. There is no dying state.

## Corpse (new)

| Field | Meaning |
|---|---|
| `sprite` | plain sprite (no physics), depth `CORPSE_DEPTH` 5.9 |
| `alive` | the clip is playing |
| `serial` | increasing number given at start; the lowest live one is the oldest |
| `baseTint` | the enemy's base tint at the kill (`null` = no tint); includes the elite tint |
| `flashRemainingMs` | the enemy's remaining hit flash at the kill; counts down in `update` |

Rules:

- Start: position, `scaleX/scaleY` and tint copied from the enemy; plays `ORC_TEXTURES.death` from frame 0; visible.
- End: the sprite's `animationcomplete` for the death key → released (hidden, inactive, tint cleared, scale reset).
- Cap: `CORPSE_CAP` 1,024; initial 32; grows by `POOL_GROWTH_CHUNK`. At the cap the oldest live corpse is restarted.
- `clearAll()`: boss start, DEV trigger victory, teardown.

## Spawn area (new pure rules, `src/data/spawnPoints.rules.ts`)

| Constant | Value | Was |
|---|---|---|
| `SPAWN_WORLD_PAD_PX` | 48 | `WORLD_PAD` in StageDirector |
| `SPAWN_VIEW_MARGIN_PX` | 60 | `VIEW_MARGIN` in StageDirector |
| `MIN_SPAWN_DIST_PX` | 220 | `MIN_SPAWN_DIST` in StageDirector |

Spawn area = `[WORLD_MIN_PX + 48, WORLD_MAX_PX − 48]` on each axis = `[−1452, 1452]`. Every enemy start position is in it.
