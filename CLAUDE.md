# CLAUDE.md — Gem Survivor Dev Guide

## Commands

- **Build:** `npm run build`
- **Dev:** `npm run dev`
- **Lint:** `npm run lint`
- **Unit tests:** `npm test` (Vitest, `tests/unit/**/*.spec.ts`); coverage: `npm run test:coverage`
- **E2E tests:** `npm run test:e2e:ci` (Cypress, headless; needs the binary: `npx cypress install`). It needs the server running with `DEV_TOOLS=1` (and `RATE_LIMIT_PROFILE=test`, `STARTER_WEAPONS=0`, `NODE_ENV=development`) on a Postgres; see README.md#e2e-tests.
- **Verification (must pass before a task is done):** `npm run lint && npm run build && npm test`
- **Server verification:** `npm run verify:server` (server lint, typecheck, build, tests). Server tasks must pass it too. `npm --prefix server run test:pg` (real-Postgres lock tests, needs Docker) runs in CI as `server-test-pg`.
- **Type checks:** `npm run typecheck:tests` (`tests/`), `npm run typecheck:cypress` (`cypress/`)
- **CI:** Only pull requests into `master` run CI (three jobs: `checks`, `e2e`, `server-checks`; docs-only changes are skipped) to save Actions minutes on the private repo; merge into `master` only when `ci-ok` is green, and run the checks locally before merging into `dev`. See README.md#continuous-integration.

## Spec Kit

- Features are built with GitHub Spec Kit (`.specify/`, skills `/speckit-*`). The constitution at `.specify/memory/constitution.md` overrides this file where they conflict.
- Feature artifacts live in `specs/<NNN-feature>/`; the current feature is recorded in `.specify/feature.json`.

## Project Structure & Architecture

- **Vue (Meta-Game & UI):** Located in `src/components/meta/` (lobby) and `src/components/game/` (in-run UI). Uses **TSX** and **useGameState** for persistence.
- **Phaser (Gameplay Engine):** Located in `src/game/`. Scene logic in `RunScene.ts`. Systems in `src/game/systems/`.
- **Server:** `server/` is an independent NestJS project (own `package.json`; see README.md#server). It shares only types from `src/types` (type-only imports through `@/types`); no value imports from the game, Vue or Phaser.
- **The Bridge:** `src/game/PhaserBridge.ts` is the **only** communication channel. Vue emits `cmd:*`, Phaser emits `run:*`.

## Code Style & Standards

- **General:** No semicolons; 2-space indentation; **English comments only**.
- **TypeScript:**
  - **Strict Typing:** No `any`. Use interfaces from `src/types/`.
  - **Immutability:** Use `const` by default.
  - **Readability:** Use meaningfull variable names -
    instead of:
    for (let i = 0; i < all.length; i++) {
    const p = all[i]
    if (!p.alive) continue
    if (!p.update(deltaMs)) this.pool.release(p)
    }

    do:
    for (let i = 0; i < all.length; i++) {
    const projectile = all[i]
    if (!projectile.alive) continue
    if (!projectile.update(deltaMs)) this.pool.release(p)
    }

- **Styling:** Emotion CSS-in-JS using **Object Notation only**.

## TSX & Vue Rendering Rules

- **No Template Directives:** Standard Vue template directives (**v-if, v-for, v-show, v-memo, v-model**) do not work in TSX and must not be used as attributes.
  - Use `.map()` for list rendering.
  - Use ternaries or `&&` for conditional rendering.
  - Use `computed()` or standard JS variables for optimization; never use `v-memo` in TSX.
- **Reactivity Hygiene:**
  - **Cleanup:** Every `gameState.subscribe()` or `bridge.on()` must have a corresponding cleanup/unsubscribe in `onUnmounted` (Vue) or `shutdown` (Phaser).
  - **Idempotency:** Handlers must check if data actually changed (`newVal === oldVal`) before triggering updates to prevent infinite loops.
- **Inventory & Lists:** For small lists (~20 items), use standard rendering. Avoid complex virtualization or libraries unless explicitly requested.

## Core Rules

1. **No Cross-Imports:** Phaser logic must not import Vue components/composables. Vue must not import Phaser scenes/systems directly.
2. **State Ownership:** The server owns player state; Vue (`useGameState`) holds a copy filled from server responses; Phaser owns ephemeral run state.
3. **Mobile First:** All UI must be optimized for touch. Forced GPU acceleration for animations using `translate3d` or `translateZ(0)`.
4. **Performance:** Heavy calculations (stats, sorting) belong in `computed` properties or debounced actions, never directly in the render/return block.
