<!--
Sync Impact Report
- Version change: 1.2.0 → 1.2.1 (PATCH: clarifies Principle VII's enumeration rule. Sign-in
  and password reset must not reveal accounts; registration and upgrade may report a taken email
  and must be rate-limited. User decision 2026-10-13.)
- Previous amendment, same day: 1.1.0 → 1.2.0 (MINOR: new principle VII and materially expanded
  guidance for the backend added by feature 006)
- Modified principles:
  I. Bridge-Only Boundary: adds the rules for the new `src/api/` client module and for `server/`
  (type-only imports from `@/types/*`, enforced by server/eslint.config.mjs + boundary.spec.ts).
  II. State Ownership & Save Integrity: account credentials and auth state are not game
  progress; they stay out of SaveFileV1 and are persisted only through usePersistence.
  III. Test-First & Regression Safety: changes under server/ must also pass npm run verify:server.
- Added sections: Principle VII. Server & Account Security; backend entries in Technology &
  Platform Constraints.
- Removed sections: none
- Templates: plan-template.md, spec-template.md, tasks-template.md read the constitution at
  runtime; no template edits required (✅ compatible)
- Follow-up: CLAUDE.md "Commands" should list `npm run verify:server` (feature 006 task T063).
- Deferred TODOs: none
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
- Server code (`server/`) MAY import from the game's source tree only with `import type`, and only
  from `@/types/*`. No value imports and no other folders.
- Enforced by the `no-restricted-imports` rules in `eslint.config.js` (all directions) and
  `tests/unit/ci/boundaryGuard.spec.ts` for the client, and by `server/eslint.config.mjs` and
  `server/test/boundary.spec.ts` for the server; there are no exemptions (the rules' known blind
  spots, such as dynamic `import()`, are listed in the ESLint configs).

Rationale: a single typed seam keeps the engine replaceable and testable, and it is the
prerequisite for cloud sync, where every persistent write needs one path.

### II. State Ownership & Save Integrity

- Vue (`useGameState`) owns all persistent meta state: currencies, inventory, hero equipment
  and progression, skill trees, stages, and the `activeRun` snapshot. Phaser owns ephemeral run
  state (HP, XP, waves, entities) and reports outcomes through bridge events.
- Persistence MUST go through `useGameState` and `usePersistence` only.
- Any change to `SaveFileV1` or `MidRunSnapshot` MUST stay backward compatible: new fields get
  defaults in `normalizeSave`, existing saves load without loss, and the change ships with
  round-trip tests. A breaking change requires a `SAVE_VERSION` bump with a migration.
- The game MUST remain fully playable offline, with no account and with no server reachable;
  network features are opportunistic add-ons.
- Account credentials and auth state are not game progress: they MUST stay out of `SaveFileV1`
  and are persisted only through `usePersistence` (the auth record and the `TokenStore`
  interface).

Rationale: players' progress is the product. Silent save loss is the worst possible bug.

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

Rationale: player accounts are the project's first stored personal data; one leak or log line
can expose them, so the baseline is fixed before the first server code is written.

## Technology & Platform Constraints

- Stack: Vue 3 (TSX) + `@emotion/css` for UI; Phaser 4 (Arcade Physics, WebGL) for gameplay;
  Vite; TypeScript strict; Vitest + happy-dom; Cypress (390×844 mobile viewport).
- Persistence: Capacitor Preferences with a `localStorage` fallback. Mobile packaging targets
  Capacitor (iOS/Android, portrait).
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
- Every plan's Constitution Check and every review MUST verify compliance with each principle;
  deviations are recorded in Complexity Tracking with justification.
- Amendments are made with `/speckit-constitution`, include a Sync Impact Report, and bump the
  version: MAJOR for removed or redefined principles, MINOR for new principles or materially
  expanded guidance, PATCH for clarifications.

**Version**: 1.2.1 | **Ratified**: 2026-10-10 | **Last Amended**: 2026-10-13
