---

description: "Tasks for feature 035: lobby fixes and best time per stage"
---

# Tasks: Lobby fixes and best time per stage

**Input**: Design documents from `specs/035-lobby-fixes-best-time/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/api-rules-ui.md, quickstart.md

**Tests**: Required (constitution III, test-first). Test tasks come before the code they cover; tests for removed
behaviour are deleted in the same task as the code, with the reason in the task notes.

**Organization**: Phase 3 = US1 (P1, best time per stage; the only server change), Phase 4 = US2 (P2, stat units),
Phase 5 = US3 (P2, texts), Phase 6 = US4 (P3, dead account screen parts). US2–US4 do not depend on US1. US3 and US4 both
edit `src/components/meta/AccountView.tsx` and `tests/unit/components/AccountView.spec.ts`, so US4 runs after US3.

## Format: `[ID] [P?] [Story] Description`

## Phase 1: Setup

None: no new dependency or configuration.

---

## Phase 2: Foundational

None: the stories share no prerequisite.

---

## Phase 3: User Story 1 - Each stage card shows its own best time (Priority: P1) 🎯 MVP

**Goal**: the server keeps a best time per stage and difficulty and each unlocked stage card shows the one for the
selected difficulty (spec FR-001–FR-005; research R1–R4; contract C1–C3; data-model).

**Independent Test**: server tests show a run end raises only its own stage and difficulty; a carousel test shows two
cards with two different best times and none on unplayed stages or the other difficulty.

**Gate unit**: T002–T005 change one DTO field that client and server both read, so build and `verify:server` are red
between them. Implement T002–T005 together and run the gates once at the end of T005 (T001, T006 and T007 each pass the
gates on their own).

- [X] T001 [US1] Tests first in a new `tests/unit/data/bestStageTimes.rules.spec.ts` for contract C1, then add `export type BestStageTimes = Record<string, Partial<Record<Difficulty, number>>>` to `src/types/stages.ts` (doc comment: "stage id → difficulty → best accepted stage time in ms; only positive times are stored, a missing key = no best time (feature 035); the key is a plain string because `StageId` is branded") and the new pure `src/data/bestStageTimes.rules.ts` with `bestStageTimeFor(times, stageId, difficulty): number` (stored value or 0) and `withBestStageTime(times, stageId, difficulty, stageTimeMs): BestStageTimes` ("if `stageTimeMs <= 0` or not above the stored time, returns `times` itself (same reference); otherwise a new object where only `[stageId][difficulty]` is `stageTimeMs`, other stages and the other difficulty kept; never mutates `times`"). Cover: empty map, missing difficulty, raise, no raise (equal and lower), zero and negative time, other difficulty kept, other stage kept, input not mutated (frozen input), same reference when unchanged. No `vue`, `phaser`, DOM or `@/api` imports.
- [X] T002 [US1] In `src/types/api.ts` replace `PlayerStateDto.bestStageTimeMs: number` with `bestStageTimes: BestStageTimes` (doc: "best time per stage and difficulty, `{}` when none (feature 035)"). Update `tests/unit/api/apiTypes.spec.ts`, `tests/helpers/playerStateFixture.ts` (`bestStageTimes: {}`) and the DTO fixture in `tests/unit/composables/useAuth.spec.ts` (~line 2555). Then run `node server/scripts/sync-shared.mjs` (or any server `pre*` script) so `server/src/shared/` gets the new type and rule; update `server/test/sharedTypes.spec.ts` to assert `bestStageTimes` has type `BestStageTimes` and `bestStageTimeMs` is gone.
- [X] T003 [US1] Server tests first: in `server/test/runEnd.spec.ts` (and `server/test/runs.spec.ts` where it asserts the best time) replace the `bestStageTimeMs` assertions with per-stage ones: a death on stage 1 Normal sets `bestStageTimes.stage_1.normal`; a shorter later run leaves it; a longer one raises it; a run on stage 1 Hard sets `stage_1.hard` and leaves `normal`; a run on stage 2 leaves stage 1; surrender and victory update like a death (the time the server accepted, including a capped or adjusted time); a new account's state has `bestStageTimes: {}`. Update `server/test/playerState.spec.ts` and `server/test/playerActions.spec.ts` fixtures/assertions. These fail before T004.
- [X] T004 [US1] Migration test first, in the replay block of `server/test/schema.spec.ts` (next to the "0008 deletes every run…" test, which stays UNCHANGED — it checks migration 0008's own result, including that `player_states_best_stage_time_check` exists after 0008): a new test "0011 replaces the best stage time with an empty per-stage map" that loads `before0008`, applies `0008`, `0009`, `0010` with `applyMigration`, inserts a `player_states` row with `best_stage_time_ms = 123456`, applies `0011`, and asserts `best_stage_times` is `{}`, the column `best_stage_time_ms` and the check `player_states_best_stage_time_check` are gone, and `best_stage_times` is NOT NULL with a default (`information_schema.columns`: `is_nullable = 'NO'`, `column_default` not null). It fails before the migration exists. Then the server change: in `server/src/db/schema.ts` drop `bestStageTimeMs` (`best_stage_time_ms`) and its check `player_states_best_stage_time_check`, add `bestStageTimes: jsonb("best_stage_times").$type<BestStageTimes>().notNull().default(sql`'{}'::jsonb`)` (the schema's existing jsonb default style, as at line 81) (comment: "best time per stage and difficulty in ms, `{}` = none (feature 035)"); run `npm --prefix server run db:generate` to create `server/drizzle/0011_*.sql` plus its meta snapshot and journal entry, and check the SQL drops the column and check and adds the column with `DEFAULT '{}'::jsonb NOT NULL` (no data step). In `server/src/player-core/player-state.service.ts` start new accounts with `bestStageTimes: {}` and map `bestStageTimes: state.bestStageTimes` into the DTO. In `server/src/runs/runs.service.ts` replace `Math.max(state.bestStageTimeMs, stageTimeMs)` with `withBestStageTime(state.bestStageTimes, run.stageId, run.difficulty, stageTimeMs)` (import from `@/data/bestStageTimes.rules` the way other shared rules are imported) and write `bestStageTimes` in the same `update(playerStates)`; update the comment above the rewards block. Update the rest of `server/test/schema.spec.ts` for the current schema: `insertState` (~lines 187–203) and the raw inserts at ~326 and ~343 drop `best_stage_time_ms`, and the `it.each` check case `["best_stage_time_ms", { bestStageTimeMs: -1 }]` (~line 283) is removed (reason: the column and its check are dropped by feature 035). Leave the 0008 replay test as it is. Must pass `npm run verify:server` and `npm --prefix server run test:pg` (Docker).
- [X] T005 [US1] Client state, tests first in `tests/unit/composables/useGameState.spec.ts`: `applyServerState` applies `bestStageTimes`; applying an equal map again keeps the same object reference and notifies no subscriber (the function's "a repeat of the same state notifies nobody" contract); a changed map is applied; the blank state and `clearState` give `{}`; the snapshot no longer has `bestStageTimeMs`. Then in `src/composables/useGameState.ts` replace `state.bestStageTimeMs` with `state.bestStageTimes: BestStageTimes` (blank `{}`), applied in `applyServerState` with `reconcileRecord(state.bestStageTimes, dto.bestStageTimes)` (~lines 256–266, as `skillTree` uses it), drop `bestStageTimeMs` from `GameStateSnapshot` and `toSnapshot` (no reader; confirm with a grep of `src/` for `bestStageTimeMs` returning only `StageCard`/`StageCarousel` props).
- [X] T006 [US1] Carousel, tests first in `tests/unit/components/StageCarousel.spec.ts`: with `bestStageTimes = { stage_1: { normal: 130_000 }, stage_2: { hard: 240_000 } }` and stages 1–2 unlocked, Normal selected → card 1 "Best: 02:10", card 2 no best; Hard selected → card 1 none, card 2 "Best: 04:00"; locked cards none. Then in `src/components/meta/StageCarousel.tsx` pass `bestStageTimeMs={bestStageTimeFor(game.state.bestStageTimes, stage.id, selectedDifficulty.value)}`. `StageCard.tsx` and `tests/unit/components/StageCard.spec.ts` stay as they are (prop unchanged); fix only the prop's doc comment in `StageCard.tsx` to say "this stage's best time at the selected difficulty".
- [X] T007 [US1] Update `cypress/e2e/run-end-flow.cy.ts` (lines ~90 and ~116): read `state.bestStageTimes` and assert `{}` for a fresh guest and `bestStageTimes[<run stage id>][<run difficulty>]` for the run's time (no other key). Run `npm run typecheck:cypress`; run the spec against the API server per README.md#e2e-tests (server restarted so migration 0011 applies).

**Checkpoint**: US1 complete; `npm run lint && npm run build && npm test` and `npm run verify:server` pass.

---

## Phase 4: User Story 2 - Stats read the same everywhere (Priority: P2)

**Goal**: attack speed and crit damage read as percentages in the Character stats panel and on skill-tree nodes, using
the same rounding as the item tooltip and card (spec FR-009, FR-010; research R6; contract C4).

**Independent Test**: panel tests show "125%" totals and "+25%" parts for the two stats; skill-tree tests show
"+5% Atk Spd"; tooltip and card tests unchanged.

- [X] T008 [P] [US2] Tests first in a new `tests/unit/data/statFormat.spec.ts`, then the new pure `src/data/statFormat.ts`: `formatPercent(value)` → `${Math.round(value * 100)}%` (1.25 → "125%", 0.12 → "12%"); `formatSignedPercent(value)` → "+" for results ≥ 0, "-" for negative (0.25 → "+25%", -0.05 → "-5%", 0 → "+0%"), same rounding. In `src/components/meta/ItemTooltip.tsx` make `formatStatValue` use `formatSignedPercent` and `formatDeltaAbs` use `formatPercent` for `critChance`, `critDmg` and `attackSpeed`, and do the same in `src/components/meta/ItemCard.tsx`'s own `formatStatValue` (~lines 194–202), so one rounding rule serves all three; `tests/unit/components/ItemTooltip.spec.ts` and the ItemCard tests must pass unchanged (outputs are identical).
- [X] T009 [US2] Tests first in `tests/unit/components/CharacterStatsPanel.spec.ts`: attack speed total 1.25 → `stat-total-attackSpeed` "125%", gear part 0.25 → "+25%", a level/tree/options part shows "+N%" with its suffix (" Lv", "✦", "✧"), a negative part shows "-5%"; crit damage total 1.5 → "150%", parts "+25%"; crit chance and every other row read exactly as before (pin today's output for atk, hp, def, moveSpeed, critChance, pickupRadius totals and parts). Then in `src/components/meta/CharacterStatsPanel.tsx` give `StatRow` a total formatter and a part formatter (part default = today's sign prefix plus the total formatter, so other rows are unchanged); attack speed and crit damage use `formatPercent` / `formatSignedPercent`; remove the inline `fromX > 0 ? "+" : ""` duplication in favour of the part formatter. In the same task update `cypress/e2e/gear-slots.cy.ts`: `parsePanelValue` (~lines 123–127) must divide by 100 for `attackSpeed` and `critDmg` as well as `critChance`, and its doc comment examples change ("125%" -> 1.25, "5%" -> 0.05, "220" -> 220); the comparisons against `PANEL_HALF_STEP` stay. Run `npm run typecheck:cypress`.
- [X] T009a [US2] Skill tree, tests first in `tests/unit/components/SkillTreeView.spec.ts`: `formatPassiveEffect({ attackSpeed: 0.05 })` is "+5% Atk Spd", `{ critDmg: 0.1 }` is "+10% Crit Dmg", a fractional value keeps `trimNumber`'s decimals ("+2.5% Atk Spd" for 0.025), and every other stat's text is unchanged. Then in `src/components/meta/SkillTreeView.tsx` (~lines 32, 34) write those two parts as `+${trimNumber(value * 100)}%`, the way the crit chance part already is. Update any existing test or Cypress assertion that expects "× Atk Spd" or "× Crit Dmg" (grep `tests/` and `cypress/`).

---

## Phase 5: User Story 3 - Texts tell the truth (Priority: P2)

**Goal**: Shop, delete-account and Blacksmith banner texts are correct (spec FR-011–FR-013; research R7, R8; contract
C5, C6).

**Independent Test**: component tests read each new text and find no raw id, "M11" or "Progress on this device stays".

- [X] T010 [P] [US3] Tests first in a new `tests/unit/data/displayNames.spec.ts`, then the new pure `src/data/displayNames.ts`: `itemDisplayName(baseId)` (catalog `displayName` via the existing item-base lookup, else `baseId`), `slotDisplayName(slot: EquipSlot)` (the table `weapon: "Weapon", armor: "Armor", helmet: "Helmet", gloves: "Gloves", boots: "Boots", amulet: "Amulet", ring: "Ring"`, moved out of `src/components/meta/PaperDollView.tsx`, which then uses `slotDisplayName` instead of its own `SLOT_LABELS`), `heroDisplayName(heroId)` (`getHeroConfig(heroId)?.name`, else `heroId`). Cover a known item, an unknown id, all seven slots, all three heroes and an unknown hero.
- [X] T011 [US3] Banners, tests first in `tests/unit/components/BlacksmithView.spec.ts` and `tests/unit/components/UpgradeAnvil.spec.ts`: with a "dex_sword" item the subtitles read exactly "Sword of Dexterity now in Weapon slot.", "Sword of Dexterity returned to inventory.", "Sword of Dexterity moved to Warrior." (selected hero warrior) and "Sword of Dexterity ascended to +6."; no subtitle contains "dex_sword". Existing banner tests that use `iron_sword` (not in the catalog; `UpgradeAnvil.spec.ts` ~155, `BlacksmithView.spec.ts` ~281) stay as the id-fallback case. Then change the four template strings in `src/components/meta/BlacksmithView.tsx` (~lines 106, 115, 289) and `src/components/meta/UpgradeAnvil.tsx` (~line 124) to use `itemDisplayName`, `slotDisplayName` and `heroDisplayName`.
- [X] T012 [P] [US3] Shop and delete texts, tests first: a new `tests/unit/components/ShopView.spec.ts` asserting the title "Coming soon" and the line "Cosmetics and extra inventory space will be sold here." and that "M11", "Gold and Diamonds" promise text is absent; in `tests/unit/components/AccountView.spec.ts` the delete question reads exactly "Permanently delete your account? All your progress is deleted and you start again as a new guest." Then change `src/components/meta/ShopView.tsx` (~lines 32–35; nothing else on the page) and `DELETE_MESSAGE` in `src/components/meta/AccountView.tsx` (~line 25). Update any other test or Cypress spec that asserts the old texts (grep `cypress/` and `tests/` for "Progress on this device" and "Coming in M11").

---

## Phase 6: User Story 4 - No dead account screen parts (Priority: P3)

**Goal**: remove the unreachable "no account" parts and the client's dead register path; every reachable account flow
behaves as before (spec FR-006–FR-008; research R5; contract C7).

**Independent Test**: account component and composable tests for guest, email, sign-out, delete and ended sessions pass
unchanged; no test id `account-guest` or `account-register` renders in any state.

- [X] T013 [US4] `src/components/meta/AccountView.tsx` (after T012): add a test in `tests/unit/components/AccountView.spec.ts` that with `status === "none"` (available or not, ended reason "expired" or none) none of `account-guest`, `account-register`, the register form, `EXPIRED_TEXT` or `UNAVAILABLE_TEXT` render. Then remove the `status === "none"` branches, the register form and its state (`registerFormOpen` and every line that sets it, ~161 and ~180, `openRegisterForm`, `showRegisterForm`, the register submit handler and its use of `register`), the "No account" text of `statusLabel` (~line 302; it returns `""` for `none`, with the comment "the connection screen always covers the lobby while the device has no account"), `handleGuest`, the `continueAsGuest`/`register`/`endedReason` destructuring if no longer used, `EXPIRED_TEXT`, `UNAVAILABLE_TEXT` and the stale "Reachable: …" comment. Delete the existing tests that drive the removed parts ("calls continueAsGuest from account-guest in the no-account state", "disables account-guest while busy", "hides account-guest when no server is configured", register-form tests, expired-text tests) with the reason "removed: unreachable no-account screen (feature 035, architecture 6.4)". The guest, email, unknown, upgrade, sign-in, sign-out, delete and verification tests stay green unchanged.
- [X] T014 [US4] `src/components/meta/AccountButton.tsx`: tests first in `tests/unit/components/AccountButton.spec.ts` (no svg icon for `none`, empty label; "Guest", the email initial and "Signed in" unchanged); remove `CloudOffIcon` and the `null` branch (label becomes `""` for `none`, with a comment: "the connection screen always covers the lobby while the device has no account"). Delete the cloud-icon test with the same reason as T013.
- [X] T015 [US4] Dead register path: remove `register` from `src/composables/useAuth.ts` (function and export), the `"register"` busy kind from `src/types/auth.ts`, and `register` from `src/api/auth.ts` (the server's `POST /auth/register` route is NOT touched). First grep `src/`, `tests/` and `cypress/` for each name to confirm no other caller (`cypress` uses `cy.registerEmailAccount`, which calls the server route directly, and `tests/unit/api/client.spec.ts` calls `apiRequest("POST", "/auth/register", …)` directly; both stay). Also remove the now-dead `"register"` mode of `src/components/meta/AccountCredentialsForm.tsx` (`CredentialsFormMode` and the `SUBMIT_LABELS`/`BUSY_LABELS` entries, ~lines 18–29) and the `register` mock in `tests/helpers/authStateMock.ts` (~lines 27, 68–69). Remove `register: vi.fn()` from the `authApi` mock in `tests/unit/composables/useAuth.spec.ts` (~line 40). Delete the `register` tests in `tests/unit/composables/useAuth.spec.ts`, `tests/unit/api/auth.spec.ts` and the register-mode cases in `tests/unit/components/AccountCredentialsForm.spec.ts` (~lines 14, 59, 165) with the reason "removed: no caller after the unreachable register form was removed (feature 035)". `npm run typecheck:tests` and `npm run typecheck:cypress` must pass.

---

## Phase 7: Polish & Cross-Cutting Concerns

- [X] T016 [P] Docs: finalise the 035 entry in `docs/unity-rewrite/inventory/12-changes-since-inventory.md` (remove "(draft)" and the draft line; list the migration `0011`, the new pure modules, the removed client register path, and "Rules pack: changed — new `bestStageTimes.rules.ts`; or unchanged" as it turned out); mark as changed by 035, in the style feature 033 used, every line that describes the single best time or the fixed oddities: grep `docs/unity-rewrite/inventory/07-meta-ui.md`, `08-server-contract.md` and `09-state-persistence.md` for both `bestStageTimeMs` and the prose "best stage time"/"best time" (known: 07 ~214, ~931 and oddities #1–#5, #7; 08 ~291, ~325, ~431, ~468; 09 ~39, ~260); in `docs/unity-rewrite/inventory/00-index.md` item 15 (~lines 108–115) add after the decision "Done in the browser game by feature 035." and change the note "the server stores only one best time per account today" to past tense; in `docs/unity-rewrite/architecture.md` section on server work items, the S1 row: replace "The old single field stays for the browser game." with "The browser game moved to the map too (feature 035); the old single field is gone."
- [X] T017 Gates: `npm run lint && npm run build && npm test`, `npm run verify:server`, `npm --prefix server run test:pg`, `npm run typecheck:tests`, `npm run typecheck:cypress`, and Cypress `run-end-flow.cy.ts`, `accounts.cy.ts` and `gear-slots.cy.ts` against the API server (README.md#e2e-tests). Grep `src/` and `server/src/` for `bestStageTimeMs`, `best_stage_time_ms` (only migrations and the 0008/0011 replay tests may contain it), "Coming in M11", "Progress on this device stays", `CloudOffIcon`, "× Atk Spd" and "× Crit Dmg": none left.
- [ ] T018 User's manual check (quickstart.md "Manual checks"): best times per stage and difficulty, stats panel units, Shop, delete text, Blacksmith banners, sign-out/delete flow.

---

## Dependencies & Execution Order

- US1: T001 → T002 → T003 → T004 → T005 → T006 → T007 (T005/T006 need T002; T004 needs T001–T003).
- US2: T008 → T009; T009a independent of T008/T009. Independent of US1.
- US3: T010 → T011; T012 independent of T010/T011. Independent of US1/US2.
- US4: T013 after T012 (same files); T014 any time; T015 after T013 (removes the last caller of `register`).
- Polish: T016 after all stories; T017 after T016; T018 last (user).

## Parallel Opportunities

- T008 (US2), T010 and T012 (US3) touch different files from US1 and from each other.
- Batches still run one at a time (coordinator rule); [P] marks files that do not overlap.

## Implementation Strategy

1. MVP = US1 (T001–T007): the one server change and the main player-visible fix.
2. Then US2, US3, US4 in order; each leaves all gates green.
3. Docs and gates (T016–T017), then the user's check (T018).

Suggested batches for the implementer: (a) T001–T007 (Opus: server and logic that must match the server); (b) T008–T012 incl. T009a
(Sonnet); (c) T013–T015 (Opus: auth client); (d) T016–T017 (Sonnet).
