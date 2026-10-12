<!--
Sync Impact Report
- Version change: 1.0.0 → 1.1.0 (MINOR: materially changed guidance — the legacy exemption is
  gone and the boundary is now enforced automatically)
- Modified principles:
  I. Bridge-Only Boundary (NON-NEGOTIABLE): "Legacy debt" bullet removed (feature 004
  cleared every violation; SkillTreeSystem was deleted as dead code); the import rule now
  matches the enforced lint rule (Vue code may import nothing under src/game/ except
  PhaserBridge; src/game/ may not import vue or @vue/*); shared modules src/data/ and src/types/
  MUST stay free of vue, phaser and either side's code; enforcement by eslint.config.js +
  boundaryGuard.spec.ts added.
- Added sections: none
- Removed sections: none
- Templates: plan-template.md, spec-template.md, tasks-template.md read the constitution at
  runtime; no template edits required (✅ compatible)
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
- Enforced by the `no-restricted-imports` rules in `eslint.config.js` (all three directions) and
  `tests/unit/ci/boundaryGuard.spec.ts`; there are no exemptions (the rule's known blind spots,
  such as dynamic `import()`, are listed in `eslint.config.js`).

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
- The game MUST remain fully playable offline; network features are opportunistic add-ons.

Rationale: players' progress is the product. Silent save loss is the worst possible bug.

### III. Test-First & Regression Safety (NON-NEGOTIABLE)

- Every behaviour change starts with a test that fails for the right reason: Vitest for
  systems, composables, persistence, and pure helpers; Cypress for Vue↔Phaser seams and user
  flows.
- A task is done only when the verification gate passes:
  `npm run lint && npm run build && npm test`.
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

## Technology & Platform Constraints

- Stack: Vue 3 (TSX) + `@emotion/css` for UI; Phaser 4 (Arcade Physics, WebGL) for gameplay;
  Vite; TypeScript strict; Vitest + happy-dom; Cypress (390×844 mobile viewport).
- Persistence: Capacitor Preferences with a `localStorage` fallback. Mobile packaging targets
  Capacitor (iOS/Android, portrait).
- One persistent `Phaser.Game` instance, owned by `PhaserBridge`; runs start and stop through
  the SceneManager, never by recreating the game.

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

**Version**: 1.1.0 | **Ratified**: 2026-10-10 | **Last Amended**: 2026-10-12
