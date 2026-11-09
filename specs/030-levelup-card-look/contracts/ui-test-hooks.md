# Contract: UI test hooks (feature 030)

FR-025: the existing hooks keep their names and meaning; new hooks are added for the new parts.

## Kept (unchanged meaning)

| Hook | Where | Notes |
|---|---|---|
| `data-testid="levelup-modal"` | level-up screen root | present from the end of the flash until the pick timer ends |
| `data-testid="levelup-card-<cardKey>"` / `levelup-card-<cardKey>-<index>` | each offer card (a `<button>`) | a repeated key gets its index, as today |
| `data-testid="skill-chest-modal"` | chest screen root | |
| `data-testid="skill-chest-card-<cardKey>-<index>"` | each chest card (not a button) | |
| `data-testid="skill-chest-continue"` | Continue button | |
| `data-testid="card-pip"` + `data-filled="true\|false"` | each pip | `data-filled` = `index < card.level` (offered/gained pip counts as filled, as today) |
| `data-testid="card-pairs-with"` | the pair socket | now on active and passive cards (FR-011); `aria-label="Pairs with <name>"`; no visible text |

## New

| Hook | Where | Values |
|---|---|---|
| `data-look` | each card | `skill` \| `mega` \| `fallback` |
| `data-state` | each `card-pip` | `filled` \| `offered` \| `gained` \| `empty` |
| `data-owned` | `card-pairs-with` | `true` \| `false` |
| `data-testid="card-new-tag"` | New tag | |
| `data-testid="card-mega-needs"` | lock line | text "Mega needs <passive>" |
| `data-testid="card-reward-footer"` | fallback footer | text "Reward" |
| `data-testid="card-name"` / `card-subline` | name plate | |
| `data-testid="build-strip"` | strip root | |
| `data-testid="build-slot-active-<i>"` / `build-slot-passive-<i>` | each of the 12 slots (i = 0..5) | `data-card-key` (empty when blank), `data-level`, `data-offered="true\|false"`, `data-mega="true\|false"` |
| `data-picking="true"` | screen root during the pick animation | |
| `data-pick` | each offer card during the pick | `picked` \| `dropped` (absent before a pick) |
| `data-sweep="true"` | Mega card root (the sweep itself is a `::after`) | |
| `data-testid="levelup-card-row"` | the card row (both screens) | `data-card-count` = 1 \| 2 \| 3 |
| `data-pop-index` | the `gained` pip of a chest card | the card's index, 0..2 left to right |
| `data-closing="true"` | chest screen root during the exit fade (data-model.md §6 `closing`) | |
| `data-testid="levelup-title"` / `levelup-hint` | title plate / hint below the cards | |
| `data-testid="card-text"` | the card's level text | |
| `data-testid="card-icon"` + `data-icon-key` | the card's icon | the `CardIconKey` shown |
| `data-icon-key` | the icon inside `card-pairs-with` | the paired skill's key |
| `data-testid="card-lock-mark"` | the lock shape in `card-mega-needs` | |
| `data-testid="build-divider"` | the line between the active and passive slots | |
| `data-testid="build-icon"` | the icon inside a filled strip slot | named outside `build-slot-*` so slot selectors do not match it |

Note: `levelup-card-row` shares the `levelup-card-` prefix with the cards; prefix selectors for cards exclude it (`LEVEL_UP_CARD_SELECTOR` in `cypress/support/commands.ts`).

## Revision 1 (2026-11-09)

| Hook | Where | Values |
|---|---|---|
| `data-animated-border="true"` | `levelup-title` (both screens) | the title text stays inside it |
| `data-testid="acquired-skills"` | the icon row root (Pause and Run in Progress screens) | |
| `data-testid="acquired-skill-icon"` + `data-acquired-icon` | each icon `<button>` | `data-card-key`, `data-level` (1..5), `data-mega="true\|false"`, `data-icon-key`, `aria-expanded` |
| `data-testid="acquired-skill-level"` | the corner badge | the level number, or "Mega" for a Mega |
| `data-testid="acquired-skill-tooltip"` | present while open and for `TOOLTIP_EXIT_MS` (150 ms) of its fade after closing (Revision 3); the icon's `aria-expanded` / `aria-controls` follow the open state, so tests wait for `not.exist` | `data-card-key` of its skill; `role="tooltip"`; the open icon's `aria-controls` points to its id |
| `data-testid="acquired-skill-tooltip-name"` / `-level` / `-text` | inside the tooltip | name, "Level N" or "Mega", description |

Revision 2 (2026-11-09): `data-testid="card-icon-area"` on the icon frame's wrapper (the "New" tag and the pair socket sit inside it); the open tooltip carries an inline `top` from the tapped icon's bottom (`offsetTop + offsetHeight` plus a gap; Revision 3, was the grid's bottom in Revision 2) and `data-testid="acquired-skill-tooltip-arrow"` with an inline `left` at the tapped icon's centre.

Removed: `resume-skill-chip`, `resume-skill-title`, `resume-skill-desc` (unit tests only; replaced by
the rows above, FR-025). The Pause screen's empty line keeps its text "No skills yet — keep fighting!".
