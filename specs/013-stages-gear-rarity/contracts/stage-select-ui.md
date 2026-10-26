# Contract: Stage Selection with 50 Stages (FR-018)

Lobby stage selection, phone portrait first (390×844 in Cypress).

## Jump bar (NEW, above the carousel)

- Six chips in one row that fits 390 px: **Frontier**, **1–10**, **11–20**, **21–30**, **31–40**, **41–50** (the row may scroll horizontally if a narrow phone needs it).
- **Frontier** scrolls the carousel to the highest unlocked stage.
- A block chip scrolls to the block's first stage; a block whose stages are all locked is dimmed (`aria-disabled` is not set: the player may still look at locked stages).
- The chip of the block that holds the card in view is highlighted.
- Chips are `button`s at least 2.75 rem tall, with `data-testid="stage-jump-frontier"` and `data-testid="stage-jump-<first>"` (for example `stage-jump-11`).
- Scrolling by a chip follows the carousel's existing rule: the selection is sent when the scroll settles, and only for an unlocked stage.

## Stage card

- Line 1: "Stage N" (small), line 2: the stage name ("Cursed Crypt II").
- Wave pill "N Waves"; "Best: Wave N" as today.
- Locked: lock icon and "Clear <previous stage name>" (replaces "Reach wave N" / "Complete previous stage").
- Unlocked below the frontier: 012's "Material drops N%" line.
- Existing test hooks stay (`stage-material-factor`); the card gets `data-testid="stage-card-<stageId>"` (NEW).

## Behaviour

- On open, the carousel shows the selected stage (unchanged).
- START is disabled on a locked stage (unchanged, `stage-lock.cy.ts`).
- After a victory unlocks stage N+1, the lobby lands on it (unchanged: the server's newest unlocked stage).
