# Gem Survivor — Multi-Phase Testing Suite Plan

## Context

The project is suffering frequent **nuclear regressions**: a fix to one system (e.g. enemy sprites) breaks another (e.g. persistence, weapon attack logic). The codebase currently has **zero automated tests** — no `vitest`, no `cypress`, no `__tests__/`, no `*.spec.ts`. There are also no `data-testid` attributes anywhere.

The Vue 3 + Phaser 4 architecture (single `PhaserBridge` event seam, strict ownership split between Vue meta-state and Phaser ephemeral run-state) is well-suited to layered testing — but only if we respect the seam. This plan delivers a **three-phase suite** that locks down the highest-risk seams first (Cypress smoke), then drives down deeper into pure logic (Vitest unit), then closes the loop on serialization (persistence round-trip).

**Goal:** Catch the next regression in CI before it ships.

---

## Phase 0 — Tooling & Conventions (foundation)

**Files to add / modify:**

- `package.json` — add devDeps: `vitest`, `@vitest/ui`, `@vue/test-utils`, `happy-dom`, `cypress`, `start-server-and-test`. Add scripts: `test`, `test:unit`, `test:unit:watch`, `test:e2e`, `test:e2e:ci`, `test:all`.
- `vitest.config.ts` (new) — Vue + JSX plugins, `environment: "happy-dom"`, alias `@` → `./src`, `globals: true`, `setupFiles: ["tests/setup.ts"]`. Coverage with `v8` provider, exclude `src/game/scenes/RunScene.ts` and entity files (covered by Cypress).
- `cypress.config.ts` (new) — `e2e.baseUrl: "http://localhost:5173"`, `viewportWidth: 390`, `viewportHeight: 844` (mobile-first per CLAUDE.md), `video: false`, `defaultCommandTimeout: 8000`.
- `tests/setup.ts` (new) — global `beforeEach`/`afterEach` hooks: `phaserBridge.clear()` between tests; mock `nanoid` to deterministic counter; mock `@capacitor/preferences` to in-memory map.
- `tests/helpers/phaserStub.ts` (new) — see Phase 2 for shape.
- `tests/helpers/bridgeHelpers.ts` (new) — `expectEmitted(event)`, `flushBridge()`, `withSpy(event)`.
- `cypress/support/commands.ts` (new) — custom commands: `cy.bootApp()`, `cy.startRun(opts)`, `cy.killEnemyViaBridge()`, `cy.forceLevelUp()`, `cy.waitForHeartbeat()`, `cy.reloadAndResume()`.
- `tsconfig.test.json` (new) — extends base, includes `tests/**` and `cypress/**`.
- `.gitignore` — add `cypress/screenshots`, `cypress/videos`, `coverage/`.

**Test-hook surface (one-time UI changes):**

Add `data-testid` to these files (selectors decided up-front so tests are stable):

| File                                         | testid                                     | Purpose                    |
| -------------------------------------------- | ------------------------------------------ | -------------------------- |
| `src/components/meta/HomeView.tsx`           | `start-battle`                             | Cypress START BATTLE click |
| `src/components/meta/HomeView.tsx`           | `home-root`                                | Lobby presence check       |
| `src/components/meta/HeroSelectCarousel.tsx` | `hero-card-${id}`                          | Hero selection             |
| `src/components/meta/ResumeRunModal.tsx`     | `resume-run-modal`, `resume-run-confirm`   | Resume flow                |
| `src/components/game/GameCanvas.tsx`         | `game-canvas`                              | "In run" assertion         |
| `src/components/game/HudLayer.tsx`           | `hud-hp`, `hud-pause`, `hud-special`       | HP read, pause, skill      |
| `src/components/game/LevelUpModal.tsx`       | `levelup-modal`, `levelup-card-${cardKey}` | Card pick                  |
| `src/components/game/PauseOverlay.tsx`       | `pause-resume`, `pause-surrender`          | Pause buttons              |
| `src/components/game/RunResultModal.tsx`     | `run-result-modal`, `run-result-return`    | End-of-run                 |

**Test-only bridge handle (single dev/E2E hook):**

In `src/game/PhaserBridge.ts`, expose the singleton on `window` only when `import.meta.env.DEV || import.meta.env.MODE === "test"`:

```ts
if (import.meta.env.DEV || import.meta.env.MODE === "test") {
  ;(window as unknown as { __bridge__: PhaserBridge }).__bridge__ = phaserBridge
}
```

This lets Cypress force events (`run:enemy-killed`, `run:levelup-offer`) deterministically without playing the game.

---

## Phase 1 — E2E Smoke Tests (Cypress)

**Goal:** lock the Phaser ↔ Vue seam against regressions. One golden-path test catches 80% of nuclear breaks because every system participates.

**File:** `cypress/e2e/happy-path.cy.ts`

**The Happy Path (single spec, six acts):**

1. **Boot** — `cy.visit("/")`. Assert `[data-testid="home-root"]` visible. Assert `window.__bridge__` exposed.
2. **Run Start** — Click `[data-testid="hero-card-warrior"]`, then `[data-testid="start-battle"]`. Listen for `run:started` via `cy.window().its("__bridge__").invoke("on", "run:started", ...)` (registered before click). Assert `[data-testid="game-canvas"]` visible and `<canvas>` painted (size > 0).
3. **Enemy Kill** — `cy.killEnemyViaBridge()` custom command emits a synthetic `run:enemy-killed` to confirm the HUD updates the kill counter. Then drive a _real_ gameplay tick: wait for `run:hp-changed` or `run:wave-changed` to fire naturally within 5s, proving the actual update loop runs.
4. **Level Up** — `cy.forceLevelUp()` posts `cmd:set-xp` (test-only command, see Phase 0 hook) OR drives the bridge to mock `run:levelup-offer`. Assert `[data-testid="levelup-modal"]` visible. Click first card. Assert modal closes and run resumes (listen for `run:resumed`).
5. **Heartbeat Save** — `cy.waitForHeartbeat()` waits up to 4s for the next heartbeat tick (RunScene fires every 3000ms; first fires immediately). Assert `localStorage.getItem("gem-survivor.save.v1")` parses to JSON with non-null `activeRun.currentLevel >= 2` and `activeRun.activeUpgrades.length > 0`.
6. **Reload & Resume** — `cy.reload()`. Assert `[data-testid="resume-run-modal"]` appears. Click `[data-testid="resume-run-confirm"]`. Assert `run:started` fires with `resumeSnapshot` payload, level matches pre-reload, `activeUpgrades` carry over.

**Anti-flake rules:**

- All waits use bridge events or testid visibility — never `cy.wait(ms)` for game logic.
- One spec, run serially. Never parallelize against shared `localStorage`.
- `beforeEach`: `cy.clearLocalStorage()` and stub `@capacitor/preferences` to in-memory shim via `cy.window().then(...)` shim.

**Secondary smoke specs (smaller, same file or split):**

- `cypress/e2e/lobby-only.cy.ts` — hero swap persists synchronously across reload (validates `gem-survivor.hero` quick-sync key).
- `cypress/e2e/run-end-flow.cy.ts` — surrender from PauseOverlay → RunResultModal → "Return to Camp" → back to HomeView with `activeRun: null` in localStorage.

---

## Phase 2 — Logic Unit Testing (Vitest)

**Strategy validated by exploration:** stub helpers + the real `PhaserBridge` (it's a pure event bus). **No headless Phaser** — its 5x slower boot and WebGL fragility aren't worth the coverage. **Skip direct unit tests of `RunScene`** — Cypress owns it.

**`tests/helpers/phaserStub.ts` shape:**

```ts
export const createSceneStub = () => {
  const events = new Map<string, Set<Function>>()
  const timers: { delay: number; cb: () => void; loop: boolean; remove: () => void }[] = []
  return {
    scene: { pause: vi.fn(), resume: vi.fn(), restart: vi.fn(), isActive: vi.fn(() => true) },
    time: {
      addEvent: vi.fn((cfg) => {
        const t = { delay: cfg.delay, cb: cfg.callback, loop: !!cfg.loop, remove: () => {} }
        timers.push(t)
        return t
      }),
      // test-only:
      __tick: (ms: number) => timers.forEach((t) => { /* invoke if delay <= ms */ }),
    },
    tweens: { add: vi.fn((cfg) => { cfg.onComplete?.() }) },
    physics: { add: { group: () => createGroupStub() } },
    events: { on: ..., off: ..., emit: ... },
    add: { container: vi.fn(), graphics: vi.fn(), sprite: vi.fn() },
    cameras: { main: { width: 800, height: 600 } },
  }
}
export const createPlayerStub = (overrides = {}) => ({ x: 0, y: 0, hp: 100, maxHp: 100, level: 1, xp: 0, attackSpeed: 1, ...overrides })
export const createEnemyStub = (x = 0, y = 0) => ({ alive: true, sprite: { x, y }, hp: 10, takeDamage: vi.fn() })
```

### 2.1 `LevelUpDirector` (`src/game/systems/LevelUpDirector.ts`)

**`tests/unit/systems/LevelUpDirector.spec.ts`** — covers:

- `trigger()` pauses the scene and emits `run:levelup-offer` with three deterministic cards (mock `Math.random` + `nanoid`).
- `applySkill(cardKey)` resolves to `weaponRegistry.upgrade(...)` and calls `onBeforeResume()` **before** `scene.scene.resume()` (assert call order via `expect(onBeforeResume).toHaveBeenCalledBefore(resumeSpy)`).
- `restoreOffer()` with stale keys not in `SKILL_CATALOG` clears state silently — does **not** emit a broken offer.
- `restoreOffer()` with valid `pendingChoiceKeys` re-emits `run:levelup-offer` with the originally-offered cards (heartbeat-during-modal-open edge case).
- `getActiveUpgradesSnapshot()` returns the picked card keys in pick order, including duplicates for multi-picks.
- Initial-state hydration (`new LevelUpDirector(... , initialState)`) restores `pickedSkills` and re-applies stat effects via `weaponRegistry`.

### 2.2 `BasicAttackSystem` + Strategies (`src/game/systems/BasicAttackSystem.ts`, `src/game/systems/attacks/*`)

**`tests/unit/systems/BasicAttackSystem.spec.ts`:**

- Cooldown: with `weaponInfo.cooldown=1000` and `player.attackSpeed=2`, fires every 500ms. Drive `update(deltaMs)` manually.
- Strategy selection: `WeaponType.BOW` → `ProjectileAttack` instance; `SWORD`/`NONE` → `MeleeCleave`; `STAFF` → `HitscanLightning`. Spy on each strategy's `execute()`.
- No-target case: empty `enemies` pool → strategy returns without error, no callback fired.

**`tests/unit/systems/attacks/ProjectileAttack.spec.ts`:**

- Targets nearest by squared distance (use simple `Targetable[]`, not real `Enemy`).
- Fires `weaponInfo.projectileCount` projectiles in a fan when count > 1.
- `pool.acquire()` returning `null` aborts gracefully (covers the untested branch around line 67).
- Pierce stat passes through to projectile state.

**`tests/unit/systems/attacks/MeleeCleave.spec.ts`:**

- Hits all enemies inside the wedge; ignores enemies outside arc angle or beyond range.
- Sword vs. Punch (`NONE`) range/arc differences match config.
- Knockback vector points away from player.

**`tests/unit/systems/attacks/HitscanLightning.spec.ts`:**

- Single-target hit when `count = 1`.
- Chain to next-closest (excluding primary) when `count > 1`. Build a triangle of enemies; assert chain order.
- Damage applied to all chained targets.

### 2.3 `SpawnDirector` (`src/game/systems/SpawnDirector.ts`)

**`tests/unit/systems/SpawnDirector.spec.ts`:**

- `update(deltaMs)` advances wave timer; transitions to next wave on schedule.
- `onVictory()` fires after final wave clear.
- `restoreMode: true` skips initial spawn delay (resume path).
- `stop()` is idempotent — calling twice doesn't double-emit.

### 2.4 `useCharacterStats` (`src/composables/useCharacterStats.ts`)

**`tests/unit/composables/useCharacterStats.spec.ts`:**

- `scaleItemStats({level: 3, ...})` applies the level multiplier deterministically.
- `computePassiveBonus(skillTree)` sums only unlocked nodes.
- `computeCharacterStats({inventory, equipped, skillTree, heroBaseStats})` — golden-table tests for: hero base only, hero + one item, hero + item + passive, full stack. Verify composition order.
- Reactive integration: equip an item via `useGameState().equipItem` → `stats` recomputes within one `nextTick`.
- Breakdown invariant: `sum(breakdown[stat])` equals `stats[stat]` for every stat.

### 2.5 `useGameState` (`src/composables/useGameState.ts`)

**`tests/unit/composables/useGameState.spec.ts`:**

- `addCurrency({gold: 50})` adds; `addCurrency({gold: -1000})` clamps at zero.
- `equipItem(itemId)` swaps slot conflict resolution (un-equips previous owner).
- `addItem` then `addCurrency` triggers exactly **one** debounced save (use `vi.useFakeTimers()` and assert `persistSave` mock called once after `vi.advanceTimersByTime(300)`).
- `setActiveRun(snapshot)` writes to state and persists.
- Hero quick-sync: `selectedHeroId` change writes to `gem-survivor.hero` synchronously (mock `localStorage.setItem`, assert called immediately, not on debounce flush).
- `subscribe()` listener fires on mutation; unsubscribe stops further calls.

---

## Phase 3 — Persistence & Serialization Validation

**Goal:** zero data loss across `JSON.stringify/parse`. This is the highest-frequency regression class per the prompt.

### 3.1 Pure schema round-trips

**`tests/unit/persistence/saveSchema.spec.ts`:**

- **Empty save round-trip:** `createEmptySave()` → JSON.stringify → JSON.parse → `isSaveFileV1` true → `normalizeSave` returns deep-equal object.
- **Full populated save round-trip:** hand-build a `SaveFileV1` with: every currency non-zero, 5 inventory items (mix of weapons + armor + consumables), 3 hero progressions, partial skillTree, two unlocked stages, and a fully-populated `activeRun: MidRunSnapshot`. Round-trip and `expect(parsed).toEqual(original)`.
- **Backward compatibility:** feed a partial save (missing `activeRun`, missing `unlockedStages`, missing `heroEquipment` for one hero) into `normalizeSave`. Assert it returns a valid `SaveFileV1` with sensible defaults — no crashes.
- **`activeRun` partial:** snapshot missing `pendingLevelUpChoices`, `enemies`, or `loot` → `normalizeSave` fills with `null` / `[]`.
- **Unknown future field tolerance:** save with an extra `experimentalFlag` key parses and is dropped or preserved per `isSaveFileV1` contract — assert behavior matches the implementation.
- **Version mismatch:** `version: 0` or `version: 2` → falls back to `createEmptySave()` via `loadSave()`.

### 3.2 `MidRunSnapshot` integrity (the heartbeat target)

**`tests/unit/persistence/heartbeatSnapshot.spec.ts`:**

- **Snapshot builder isolation:** if `saveHeartbeatSnapshot` in `RunScene.ts:529-578` is not already a pure helper, **extract it** to `src/game/util/buildHeartbeatSnapshot.ts` taking `(player, levelUpDir, spawner, enemies, gearDrops, currentWeaponInfo, runGold)` → `MidRunSnapshot`. Then test the pure builder directly.
- Asserts: enemy positions/hp/archetypes/elite flags survive round-trip; gear-drop positions and item references survive; `activeUpgrades` matches `levelUpDir.getActiveUpgradesSnapshot()` order; `pendingLevelUpChoices` is `null` when no modal is open and an array when one is.
- **Hydration test:** feed the snapshot back through `RunScene.hydrateEnemies()` / `hydrateLoot()` (extract these to pure helpers if needed) — assert pool counts and positions match.

### 3.3 Persistence pipeline

**`tests/unit/persistence/persistence.spec.ts`:**

- `createDebouncedSaver(250)` with `vi.useFakeTimers()`: 5 `schedule` calls in 100ms → exactly one `persistSave` call after 250ms. The build thunk runs once (assert via spy).
- `flush()` forces immediate write even mid-debounce.
- `cancel()` discards pending write.
- `loadSave()` with corrupt JSON in storage → returns `createEmptySave()`, no throw.
- Capacitor → localStorage fallback: when `Preferences.get` rejects, falls through to `localStorage`. Mock `Preferences` to throw and assert `localStorage.getItem` is called.
- `wipeSave()` clears both Preferences and localStorage.

---

## Weapon System Integration (cross-cutting)

A new weapon must not break the base `RunScene`. Strategy:

1. **Strategy registry contract test** (`tests/unit/systems/attacks/strategyContract.spec.ts`) — every `WeaponType` enum value has a registered strategy via `makeStrategy`. Use a parameterized test:

   ```ts
   it.each(Object.values(WeaponType))("has a strategy for %s", (wt) => {
     expect(makeStrategy(wt, ctx)).toBeDefined()
   })
   ```

   This fails the moment a new `WeaponType` is added without a strategy.

2. **Cypress smoke per weapon** — parameterize the happy path over each `WeaponType` (start the run with each weapon equipped). Lightweight (just confirms the run boots and the first attack fires); catches "new sword breaks bow" type breaks.

3. **`cmd:start-run` payload contract** (`tests/unit/types/events.spec.ts`) — TypeScript-only test: `equippedWeapon: EquippedWeaponInfo` is required (not optional) on the payload. Compile-fail catches schema drift.

---

## Verification

End-to-end self-test of the suite:

1. `npm install` then `npm run test:unit` — Vitest runs in <10s, ≥85% coverage on `src/composables/`, `src/game/systems/`, `src/types/`, `src/game/util/`.
2. `npm run test:e2e:ci` — uses `start-server-and-test` to boot `vite preview` on `:5173`, runs the happy-path spec headless. Should complete in <60s.
3. `npm run test:all` — both, in sequence. Add to the README/CLAUDE.md.
4. **Regression-rehearsal:** intentionally break one of the seams and confirm the suite catches it:
   - Comment out `setActiveRun(snapshot)` in `RunScene.saveHeartbeatSnapshot` → Cypress Phase 1 step 5 fails.
   - Break `normalizeSave` to drop `activeUpgrades` → `saveSchema.spec.ts` fails.
   - Add a new `WeaponType.AXE` to the enum without a strategy → `strategyContract.spec.ts` fails.
5. **CI hookup (optional follow-up):** GitHub Actions workflow running both suites on PR. Out of scope for this plan but the scripts are ready.

---

## Critical Files to Modify

- `package.json` — scripts + devDeps
- `vite.config.ts` — keep current (already has `host: true`)
- `vitest.config.ts` (new)
- `cypress.config.ts` (new)
- `tests/setup.ts` (new)
- `tests/helpers/phaserStub.ts` (new)
- `tests/helpers/bridgeHelpers.ts` (new)
- `cypress/support/commands.ts` (new)
- `src/game/PhaserBridge.ts` — add dev/test `window.__bridge__` hook
- `src/game/scenes/RunScene.ts` — extract `buildHeartbeatSnapshot()` to a pure helper if not already (Phase 3.2)
- `src/components/meta/HomeView.tsx`, `HeroSelectCarousel.tsx`, `ResumeRunModal.tsx` — add `data-testid`
- `src/components/game/GameCanvas.tsx`, `HudLayer.tsx`, `LevelUpModal.tsx`, `PauseOverlay.tsx`, `RunResultModal.tsx` — add `data-testid`

## Files Reused (no changes — depend on these as-is)

- `src/composables/usePersistence.ts` — `loadSave`, `persistSave`, `createDebouncedSaver` already pure-testable
- `src/composables/useGameState.ts` — already exposes `subscribe`, `setActiveRun`, `addCurrency` cleanly
- `src/composables/useCharacterStats.ts` — pure functions `scaleItemStats`, `computePassiveBonus`, `computeCharacterStats`
- `src/types/save.ts` — `createEmptySave`, `normalizeSave`, `isSaveFileV1`, `SAVE_VERSION`
- `src/game/PhaserBridge.ts` — already provides `clear()` (`afterEach` hook)
- `src/game/systems/attacks/*.ts` — already split as Strategy pattern; trivial to instantiate with stub context
