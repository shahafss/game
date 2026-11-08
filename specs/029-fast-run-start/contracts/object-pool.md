# Contract: ObjectPool growth (src/game/pools/ObjectPool.ts)

Internal module contract. Existing callers that pass no new arguments keep today's behaviour.

```ts
new ObjectPool<T>(factory, capacity, label?, options?: { initialSize?: number; growthChunk?: number })
```

- `initialSize` defaults to `capacity` (full prewarm, today's behaviour; GearDropSystem and
  BossDirector keep it). It is clamped to `min(capacity, max(1, initialSize))`, so a pool with capacity 0 builds nothing.
- `growthChunk` defaults to `POOL_GROWTH_CHUNK`; only used when `initialSize < capacity`.
- `capacity` (read-only getter): the cap.
- `all`: the built items, `length` = current size. The same array instance for the pool's life
  (grown with `push`), so references held by callers stay valid.
- `acquire()`: first dead item; if none and `size < capacity`, builds one chunk (see data-model.md)
  and returns the first new item; `null` only at the cap.
- The dev leak warning keeps measuring against `capacity` (unchanged threshold).
- Items built by growth go through the same factory and the same `alive = false; reset()` step as
  prewarmed items.

Wrappers:

- `EnemyPool(scene, capacity, camera, spacing, shieldArcs, initialSize?)`, `ProjectilePool(scene,
  capacity, initialSize?)`, `XpGemPool(scene, capacity, initialSize?)`, `XpSystem(scene, player,
  director, capacity, initialSize?)` pass `initialSize` through. RunScene passes the
  `*_POOL_INITIAL` constants.
- `EnemyPool.freeSlots()` returns `capacity − countAlive()`.
- `EnemyPool` crowd buffers stay sized to `capacity` (typed arrays, cheap).
