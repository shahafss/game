<!--
Sync Impact Report
- Version change: 2.0.0 → 2.1.0 (MINOR: materially expanded guidance in Principle I. The server
  may import run-time values from the shared pure folders `src/types` and `src/data`, so it can
  apply the game's own rules. User decision 2026-10-15, feature 007 plan review Q1.)
- Previous amendment, same day: 1.2.1 → 2.0.0 (MAJOR: Principle II redefined to server-owned
  player state; new principles VIII Fair Economy and IX Server-Run Multiplayer & Portable Run
  Logic; see docs/vision.md sections 6, 7 and 11).
- Modified principles:
  I. Bridge-Only Boundary: server value imports allowed from `@/types/*` and `@/data/*`, which
  must stay pure; enforcement now names `server/scripts/sync-shared.mjs` and the server's
  DOM-free typecheck.
- Added sections: none
- Removed sections: none
- Templates: plan-template.md, spec-template.md, tasks-template.md read the constitution at
  runtime; no template edits required (✅ compatible)
- Follow-up TODOs (from 2.0.0, still open; feature 007 tasks cover them):
  - CLAUDE.md "Core Rules" 2 and plan.md section 16 are outdated (007 T059).
  - The stopped whole-save sync spec was replaced by specs/007-server-owned-state.
-->

# Gem Survivor Constitution

## Core Principles

### I. Bridge-Only Boundary (NON-NEGOTIABLE)

- Vue (UI and meta game) and Phaser (gameplay) MUST communicate only through
  `src/game/PhaserBridge.ts`. Vue emits `cmd:*`; Phaser emits `run:*` and `meta:*`. Every event
  and payload MUST be declared in `BridgeEventMap` (`src/types/events.ts`).
- Code under `src/game/` MUST NOT import from `src/components/`, `src/composables/`, `src/App`,
  or `vue` (including `@vue/*`). Vue code (`src/components/`, `src/composables/`, `src/App.tsx`,
  `src/main.ts`) MUST NOT import anything under `src/game/` except `PhaserBridge`.
- Shared pure modules (`src/types/`, `src/data/`, and pure helpers with no Vue or Phaser
  dependency, such as `src/styles/tokens`) MAY be imported by both sides. `src/data/` and
  `src/types/` MUST NOT import `vue` (including `@vue/*`), `phaser`, or either side's code.
- `src/api/` (the client's HTTP layer) is a pure client module: it MUST NOT import `vue`
  (including `@vue/*`), `phaser`, composables, components, or anything under `src/game/`.
  Components MUST NOT import `@/api` directly (they go through composables), and `src/data/` and
  `src/types/` MUST NOT import `@/api`.
- Server code (`server/`) MAY import from the game's source tree only from `@/types/*` and
  `@/data/*` (values and types). No other folders. Those two folders are the shared rules layer
  and MUST stay pure: no `vue`/`@vue/*`, `phaser`, DOM or browser globals, no `@/api`,
  `@/composables`, `@/components` or `@/game`, and no npm dependencies. The server receives them
  through `server/scripts/sync-shared.mjs`, never through relative imports into `src/`.
- Enforced by the `no-restricted-imports` rules in `eslint.config.js` (all directions) and
  `tests/unit/ci/boundaryGuard.spec.ts` for the client, and by `server/eslint.config.mjs` and
  `server/test/boundary.spec.ts` plus the server's DOM-free typecheck for the server; there are
  no exemptions (the rules' known blind
  spots, such as dynamic `import()`, are listed in the ESLint configs).

Rationale: a single typed seam keeps the engine replaceable and testable, and it gives
server-owned player state one path for every action the player takes.

### II. Server-Owned Player State

- The game requires a connection. The server is the only source of truth for player state:
  currencies, inventory, gear, upgrades and enhancements, hero levels and XP, skill trees,
  unlocked stages, and leaderboard scores.
- The client changes player state only by sending actions (for example "upgrade item X", "equip
  Y", "run finished with this result"). The server validates each action against the current
  state (ownership, costs, limits) and applies it or refuses it; the response carries the
  resulting state. The client MUST NOT send player state for the server to store as given (no
  whole-save upload).
- Random outcomes that change player state (drops, upgrade success, enhancement rolls) MUST be
  decided on the server.
- The server starts every rewarded run (stage, difficulty, hero, loadout, random seed) and grants
  its rewards from the reported result, within limits it computes from the stage, the time played
  and the drop tables. A result outside those limits is refused.
- Vue (`useGameState`) holds the client's copy of player state, filled from server responses;
  Phaser owns ephemeral run state (HP, XP, waves, entities) and reports outcomes through bridge
  events.
- Local storage on the device holds only a display cache, settings, auth state, and what is
  needed to resume a run in progress. It is never trusted by the server and never a source of
  progress.
- Without a connection the game says a connection is required. A solo run in progress pauses
  until the connection returns; nothing earned offline counts.
- Account credentials and auth state are not game progress: they MUST stay out of player state
  and are persisted only through `usePersistence` (the auth record and the `TokenStore`
  interface).
- Transition: until the server-owned player state feature ships, the existing local save
  (`SaveFileV1`, `useGameState`, `usePersistence`) keeps its rules: changes stay backward
  compatible, new fields get defaults in `normalizeSave`, and changes ship with round-trip tests.
  The beta starts fresh, so the server-owned feature MAY retire `SaveFileV1` without migrating
  local saves into accounts.

Rationale: paid currency, trading and leaderboards make cheating hurt other players. Only state
the server owns and checks can be trusted, and players' progress is still the product: losing or
duplicating it is the worst possible bug.

### III. Test-First & Regression Safety (NON-NEGOTIABLE)

- Every behaviour change starts with a test that fails for the right reason: Vitest for
  systems, composables, persistence, and pure helpers; Cypress for Vue↔Phaser seams and user
  flows.
- A task is done only when the verification gate passes:
  `npm run lint && npm run build && npm test`. A task that changes anything under `server/` MUST
  also pass `npm run verify:server` (server lint, typecheck, build and tests).
- Tests MUST NOT be weakened, skipped, or deleted to make a change pass. A test that encodes
  outdated behaviour is updated in the same task that changes the behaviour, with the reason
  stated.
- Bug fixes include a regression test that reproduces the bug.

Rationale: the project has a history of fixes in one system breaking another.

### IV. Strict TypeScript & House Style

- No `any`. Use `const` by default, descriptive names, English comments only, and `import type`
  for type-only imports. No semicolons; 2-space indent (Prettier).
- Vue components are TSX `defineComponent` with `setup()` returning a render function, and use
  named exports. Template directives (`v-if`, `v-for`, `v-show`, `v-model`, `v-memo`) MUST NOT
  appear in TSX; use `.map()`, ternaries, and `computed()`.
- Styling uses `@emotion/css` object notation, with style constants at the bottom of the file
  and `rem` over `px`. Inline `style` is allowed only for dynamic positional or size values.

Rationale: one consistent style keeps human and agent contributions interchangeable.

### V. Mobile-First Performance

- UI is designed for touch and portrait first. Animations use GPU-friendly transforms
  (`translate3d`/`translateZ(0)`).
- Phaser hot paths (`update` loops, collision callbacks) MUST be allocation-free and use object
  pools for entities, projectiles, and effects.
- Heavy calculations (stats, sorting, filtering) live in `computed` or debounced code, never in
  a render function.
- Every `bridge.on` / `gameState.subscribe` has a matching cleanup (`onBeforeUnmount`/
  `onUnmounted` in Vue, `shutdown` in Phaser), and handlers are idempotent.

Rationale: the target is mid-range phones running hundreds of entities at 60+ fps.

### VI. Simplicity & Small Systems

- `RunScene` orchestrates; behaviour lives in focused systems under `src/game/systems/`.
  Configuration and tuning live in `src/data/`; shared types in `src/types/`.
- No new dependency, abstraction, or configuration layer without a stated need in the plan.
- Debug and dev-only UI, cheats, and verbose logging MUST be gated behind
  `import.meta.env.DEV`.
- Dead code, unused events, and unused config fields are removed rather than left in place.

Rationale: a solo project stays maintainable only if every file earns its place.

### VII. Server & Account Security

- No secrets or real credentials in the repository, in test fixtures, or in agent actions; the
  server reads secrets only from environment variables, and agents never create external
  accounts or handle real keys.
- Passwords MUST be hashed with a memory-hard KDF (scrypt or stronger). Session and email tokens
  MUST be stored only as hashes; raw tokens never reach the database.
- Logs MUST NOT contain passwords, tokens, token hashes, or email addresses. The only exception is
  a development/test-only console email sender.
- Sign-in and password-reset responses (status, body and timing) MUST NOT reveal whether an
  email has an account. Registration and adding an email to a guest MAY report that an email is
  already in use, because the player needs to know; those endpoints MUST be rate-limited.

- Every state-changing action MUST be atomic (it applies fully or not at all) and safe to retry:
  a repeated or concurrent request never loses or duplicates items or currency.
- Every client-facing action MUST be rate-limited per account, with limits that normal play stays
  well under.
- Admin and moderation actions (freezing or banning accounts, removing leaderboard entries,
  correcting balances) MUST be authenticated as admin-only and recorded with who did them and
  why.

Rationale: player accounts are the project's first stored personal data, and server-owned state
makes every endpoint a target; one leak, log line or duplication bug can expose players or break
the economy, so the baseline is fixed before the code is written.

### VIII. Fair Economy

- Nothing in the game can be cashed out: premium currency, items and other currencies MUST NOT be
  convertible to real money or to anything outside the game.
- Every currency and item change MUST happen on the server and be recorded in an append-only
  ledger (account, change, reason, related action, time). Balances must be explainable from it.
- Real-money purchases MUST be credited only after the server verifies the payment with the store
  or payment provider.
- Real money and premium currency MUST NOT buy: combat power that counts in competition
  (leaderboards, events, PvP); upgrade or enhancement odds or protection; upgrade materials; or
  diamonds or gold from the game.
- The odds of every random outcome the player spends currency or materials on (upgrades,
  enhancements, any random item) MUST be shown before the player commits.
- The game MUST NOT add daily login rewards, energy or stamina systems, or a battle pass. Timed
  events are allowed.
- Leaderboards and competitive rewards MUST rank only runs that the server started and checked.

Rationale: the game is meant to be fair and not pay-to-win; once players trade and spend real
money, one unchecked path breaks trust in the whole economy.

### IX. Server-Run Multiplayer & Portable Run Logic

- Real-time multiplayer (co-op and PvP) MUST be simulated on the server. No player's device may
  host a match or decide its outcome.
- New gameplay rules (damage, targeting, scoring, drop and upgrade rules) MUST be written as pure
  logic with no Phaser dependency, in `src/data/` or pure helpers, with Phaser only rendering
  and feeding input, so the rules can later run on the server. Existing Phaser-bound logic is
  moved out when a feature touches it, not in bulk.
- Randomness that affects a server-started run's result MUST come from the seed the server
  provided.

Rationale: co-op and PvP are planned; a device-hosted design would have to be rewritten for PvP,
and logic that only runs inside Phaser can never be checked or run by the server.

## Technology & Platform Constraints

- Stack: Vue 3 (TSX) + `@emotion/css` for UI; Phaser 4 (Arcade Physics, WebGL) for gameplay;
  Vite; TypeScript strict; Vitest + happy-dom; Cypress (390×844 mobile viewport).
- Persistence on the device: Capacitor Preferences with a `localStorage` fallback; after the
  server-owned player state feature it holds only cache, settings, auth and run-resume data
  (Principle II). Mobile packaging targets Capacitor (iOS/Android, portrait), alongside the web
  build.
- The client requires a connection to the server; there is no offline mode.
- One persistent `Phaser.Game` instance, owned by `PhaserBridge`; runs start and stop through
  the SceneManager, never by recreating the game.
- Client API layer: `src/api/` with `axios`.
- Backend: `server/`, an independent npm project (NestJS 11, TypeScript ~5.9, Node 22, CommonJS,
  SWC build, Vitest), Postgres via Drizzle ORM (PGlite in tests), deployed on Railway as a single
  instance. Netlify hosts only the client.

## Development Workflow & Quality Gates

- Features follow Spec Kit: specify → (clarify) → plan → tasks → analyze → plan review →
  implement → change review → converge, with user approval gates after the spec, after the
  plan review, and at the end.
- The planner/coordinator writes and revises specs, plans, and tasks; the `implementer` agent
  writes code and tests only for the task IDs it is given; the `plan-reviewer` and `reviewer`
  agents review read-only against this constitution.
- Critical review findings block progress until fixed. Two failed fix rounds escalate to the
  user. Spec ambiguities are always escalated, never guessed.
- The user commits after testing; agents do not change git state.

## Governance

- This constitution supersedes `CLAUDE.md`, `ARCHITECTURE.md`, `.cursor/rules/`, and plan
  documents where they conflict. `CLAUDE.md` holds commands, the verification command, and
  day-to-day guidance.
- `docs/vision.md` is the product north star: features are scoped from it, and a feature that
  changes one of its decisions updates it. This constitution wins where they conflict.
- Every plan's Constitution Check and every review MUST verify compliance with each principle;
  deviations are recorded in Complexity Tracking with justification.
- Amendments are made with `/speckit-constitution`, include a Sync Impact Report, and bump the
  version: MAJOR for removed or redefined principles, MINOR for new principles or materially
  expanded guidance, PATCH for clarifications.

**Version**: 2.1.0 | **Ratified**: 2026-10-10 | **Last Amended**: 2026-10-15
