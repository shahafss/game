# Quickstart: Validating the Re-baseline and Bug-Fix Pass

## Prerequisites

- `npm install` already done.
- Cypress binary installed once per machine: `npx cypress install`.

## 1. Verification gate (FR-001 to FR-003, SC-001)

```bash
npm run lint && npm run build && npm test
```

Expected: all three succeed. Lint reports 0 problems, the build reports 0 TypeScript errors
(the existing chunk-size warning is acceptable), and every Vitest file passes, including the new
specs listed in [plan.md](plan.md).

## 2. E2E suite (FR-004 to FR-008, SC-001, SC-002)

```bash
npm run test:e2e:ci
```

Expected: `happy-path.cy.ts`, `lobby-only.cy.ts`, `run-end-flow.cy.ts`, `restart-weapon.cy.ts` and
`special-cooldown.cy.ts` pass. Run the suite 3 times; 3 out of 3 must pass. The happy-path spec takes
under 60 s and contains no `cy.wait(<number>)`:

```bash
grep -n "cy.wait(" cypress/e2e/*.cy.ts
```

Expected: the only numeric waits are the documented paused-time stimulus (`PAUSED_REAL_TIME_MS`) in `special-cooldown.cy.ts`, used for FR-011 and FR-020 (see plan.md Implementation Notes). The Cypress sources type-check:

```bash
npx tsc -p cypress/tsconfig.json --noEmit
```

Note: on the web, the save is stored under `CapacitorStorage.gem-survivor.save.v1`.

## 3. Manual gameplay checks (dev server: `npm run dev`)

| Check | Steps | Expected |
| --- | --- | --- |
| Restart keeps weapon (FR-009, SC-003; automated in `restart-weapon.cy.ts`) | Blacksmith → "+ Random Item" until you get a bow; equip it; start a run; pause → Restart | Hero keeps firing arrows after the restart. Repeat with sword and staff. With no weapon equipped, the restart uses fists. |
| Restart after resume (FR-009) | Start a run with a bow; reload the page; Resume; pause → Restart | Still a bow. |
| Cooldown gate (FR-010, SC-004) | In a run, tap the special skill, then tap it again repeatedly | Fires once; the button shows the countdown; further taps do nothing until ready. |
| Cooldown freezes (FR-011) | Use the skill, pause immediately, wait 10 s, resume | The countdown continues from where it was paused, not ready. The same happens while a level-up offer is open. |
| Void Blink hold (FR-011) | As the Mage, tap the skill, then tap a destination within 2 s | The button stays "not ready" with a full cooldown until the blink; the countdown starts only after it. |
| Void Blink time limit (FR-020) | As the Mage, tap the skill and do not tap a destination | The aura ring shrinks; after about 2 s the Mage blinks on their own to a spot on screen clearly away from where they stood, the blast lands, and the cooldown starts. Pause during targeting: the ring stops shrinking until you resume. |
| Fresh/resumed run ready (FR-013) | Use the skill, surrender, start a new run; also reload mid-cooldown and resume | Skill ready at run start in both cases. |
| Balance (FR-016, FR-017) | Pick Sharper Strikes three times; watch DEV STATS ATK | +3 per pick (+9 total); card text matches. |

## 4. Production bundle has no developer tools (FR-007, FR-014, FR-015, FR-019, SC-005)

```bash
npm run build
grep -l -e "debug-grant-xp" -e "debug-emit-cooldown" -e "DEV STATS" -e "+ Random Item" -e "+ 25 Diamonds" -e "+ 500 Gold" dist/assets/*.js
```

Expected: no files listed (grep exits with status 1). Optionally run `npm run preview` and
confirm the Blacksmith shows no grant buttons and the HUD shows no DEV STATS panel.

## 5. Old saves still load (FR-018)

Covered by the unit tests (`LevelUpDirector.spec.ts`: resume with `sharper_strikes` applies +3 ATK).
To check manually: keep a dev save with an active run from before the change, reload, and
Resume. The run loads, and the picked cards apply their new values.
