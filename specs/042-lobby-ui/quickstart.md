# Quickstart: validating feature 042 (lobby UI)

## Automated

```bash
npm run lint && npm run build && npm test
npm run verify:server
npm run typecheck:tests && npm run typecheck:cypress
npm run test:e2e:ci   # server with DEV_TOOLS=1, RATE_LIMIT_PROFILE=test, STARTER_WEAPONS=0, NODE_ENV=development (README.md#e2e-tests)
```

After E2E, check the dev Postgres is still up (`pg_isready`), and restart it if not.

Key specs: `tests/unit/data/hardLock.rules.spec.ts`, `tests/unit/components/heroCardLayout.spec.ts`,
`tests/unit/components/StagePickerModal.spec.ts`, `StageCard.spec.ts`, `HomeView.spec.ts`; server
`runs.spec.ts`, `runEnd.spec.ts`, `playerActions.spec.ts`; Cypress `stage-lock.cy.ts`, `stage-picker.cy.ts`,
`hard-lock.cy.ts`, `lobby-layout.cy.ts`.

## Manual (phone, 390 × 844 and the user's iPhone)

1. **Hard lock (US1)** — fresh guest: stage 1 card shows Hard with 🔒 and "Win on Normal first"; tapping it changes
   nothing. Win stage 1 on Normal (DEV: finish a dev run with victory) → back in the lobby Hard is choosable on stage
   1, still locked on stage 2. Choose Hard on stage 1, open the picker, select stage 2 → the lobby shows Normal.
2. **Picker (US2)** — the lobby shows one stage card and no dots, arrows or chips. Tap it → the picker opens on the
   selected stage. Swipe → one stage per swipe, the lobby selection does not change. Tap a jump chip → jumps, no
   selection. Tap Select on an unlocked stage → the picker closes and the lobby shows it; START starts it. Open again,
   swipe, tap ✕ (or Escape on desktop) → nothing changed. A locked stage in view → Select disabled.
3. **Hero cards (US3)** — the centre hero card is taller than wide, the hero picture about three times the old size;
   swipe, tap a side card and the looping work; hero carousel, stage card and START fit with no scroll at 390 × 844.
   At 375 × 667 the content scrolls and START stays pinned.
4. **Tabs (US4)** — BLACKSMITH | CHARACTER | BATTLE | SKILLS | SHOP; BATTLE active on launch and after a run.
5. **Header (US5)** — gold and diamond icons with counts, no letters, no pills; 12,345 gold reads "12.3K".
6. **Smoothness (SC-006)** — on the iPhone, open/close the picker and swipe through it: no visible stutter.

**Revision 1 (2026-12-03)** — step 2 changes: the picker has no chips; neighbours peek at both sides with a gap; a
slow drag settles on the nearest stage, a fast flick moves up to 10 stages; on desktop a mouse drag released outside
the carousel settles instead of sticking to the cursor, and the trackpad, wheel and ← / → keys move it.

**Revision 2 (2026-12-04)** — on desktop, a strong mouse swipe from the middle of the picker carousel that ends well
outside it moves about 10 stages; the cards speed up once the mouse leaves the carousel's sides.
