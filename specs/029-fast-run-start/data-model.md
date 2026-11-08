# Data Model: Fast Run Start and Return (029)

No player state, save or server data changes. The only "data" is pool sizing configuration and the
in-memory state of a pool during a run.

## Pool sizing (src/data/crowd.config.ts)

| Constant | Value | Status |
|---|---|---|
| `ENEMY_POOL_CAPACITY` | 3,000 | unchanged (cap) |
| `GEM_POOL_CAPACITY` | 6,000 | unchanged (cap) |
| `PROJECTILE_POOL_CAPACITY` | `max(1,024, ENEMY_CAP)` = 3,000 | unchanged (cap) |
| `ENEMY_POOL_INITIAL` | 128 | new: items built when the scene is created |
| `GEM_POOL_INITIAL` | 256 | new |
| `PROJECTILE_POOL_INITIAL` | 128 | new |
| `POOL_GROWTH_CHUNK` | 32 | new: items added when a pool has no free item and is below its cap |

Validation (unit test on the config): every initial size is ≥ 1 and ≤ its capacity, and the chunk
is ≥ 1. The values are tuning, not rules: the server never reads them (they live in `src/data/`
because tuning lives there, constitution VI).

## Pool state (ObjectPool, in memory, per run)

| Field | Meaning |
|---|---|
| `capacity` | the most items the pool may ever hold (the cap); fixed at construction |
| `size` (`all.length`) | items built so far; starts at `initialSize`, only grows, never above `capacity` |
| `alive` (`countAlive()`) | items currently in use |
| `free` | `size − alive` items ready to hand out without building |
| `room` (`freeSlots()` on EnemyPool) | `capacity − alive`: how many more items the run may use |

Transitions:

- `acquire()` with a free item → that item becomes alive (no building).
- `acquire()` with no free item and `size < capacity` → builds `max(1, min(chunk, capacity − size))`
  items (each one dead and reset, as prewarmed items are today), returns the first one alive.
- `acquire()` with `size = capacity` and no free item → `null` (unchanged behaviour at the cap).
- `release()` / `releaseAll()` → unchanged.
- The pool and all its items are destroyed with the scene at the end of the run (unchanged); the
  next run builds a new pool at `initialSize`.
