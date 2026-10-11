# Session Handoff: 001-rebaseline-bugfixes (session 3)

**Written**: 2026-10-11. Delete this file once Phase 9–10 are implemented and reviewed.

## Where we are

Workflow: `~/.claude/CLAUDE.md` (Spec Kit coordinator mode, phases A–D).

- **T001–T033 are done**: implemented, reviewed (all batch reviews clean), and converged. The user tested the game manually.
- **Amendment approved by the user on 2026-10-11** (Phase B gate passed): FR-020 / SC-007, the Void Blink targeting time limit.
  - Tasks: Phase 9 (T034–T038) and Phase 10 (T039–T042) in `tasks.md`.
  - Design: `research.md` R12 and the `data-model.md` section "Void Blink auto-target".
- **Next step: Phase C** for T034–T042 only.
  - Batch **B9 = T034–T038**, then **B10 = T039–T042**.
  - Implementer → reviewer for each batch.
- Then Phase D: `/speckit-converge`, then the final gate (the user tests again).
- **Nothing is committed.** The user commits after testing.
  - `git status` shows `AD specs/001-rebaseline-bugfixes/HANDOFF.md`. That is an old staged copy of a previous handoff note, which the user will sort out at commit time. Ignore it.

## User decisions for FR-020 (already in the spec; do not re-ask)

- **Targeting window**: 3 s, counted from the game's frame time (the raw `update(deltaMs)`). It freezes while paused.
- **Auto-blink spot**: a random spot inside the camera view (24 px margin) and the world clamp, at least 200 px from the hero.
  - Up to 16 samples. If none qualifies, use the last random sample, even if it is closer than 200 px.
  - HUD areas are not excluded.
- **Aura ring**: shrinks steadily from 1 to 0.25 over the window: `0.25 + 0.75 * (1 - elapsed/limit)`.
- **Constants**: the new `BLINK_*` constants stay in `SpecialSkillSystem.ts`. This is recorded in Complexity Tracking.

## Process rules learned in session 2 (pass them in every subagent prompt)

- **Hard timeouts**: wrap every long command in `perl -e 'alarm N; exec @ARGV' sh -c "..."`, the verification command included. Vite and Vitest occasionally hang at startup on this machine; retry once on a timeout. A separate session is investigating the hang.
- **Repeat runs**: flakiness loops run at most 5 times, on a single spec file. The exception is T042, which runs the E2E suite exactly 3 times (SC-001).
- **Reviewers**: they do not run Cypress; implementers do. Implementers stop any dev server they start and leave no background processes.
- **Batches**: run implementer and reviewer batches in the background, one at a time.
- **Shared E2E helpers**: `cy.startRun({ heroId })`, `cy.selectHero`, `cy.restartRun`, `cy.reloadAndResume`, `cy.forceLevelUp`, `cy.requestCooldown`, `cy.waitForHeartbeat`, plus `seedSave` / `buildSeedSave` / `buildWeaponItem` / `buildSeedRunSnapshot` (`cypress/support/storage.ts`) and `getBridge` (`cypress/support/bridge.ts`). Use them; see the tasks.md header notes.

## How to resume

1. Read this file, then `tasks.md` (Phase 9–10 and the header notes), `research.md` R12 and `data-model.md` "Void Blink auto-target".
2. Run `/speckit-implement` for T034–T042 (B9, then B10), following the workflow.
