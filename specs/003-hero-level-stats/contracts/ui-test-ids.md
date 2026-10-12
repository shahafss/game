# Contract: UI test ids and visible text

Stable hooks for component tests and Cypress. The carousel renders each hero three times (loop
illusion), so carousel ids match three elements with identical content. Cypress scopes queries to
the centred card, `[data-testid="hero-card-<heroId>"][aria-pressed="true"]`; unit tests may take
the first match of an id.

## HeroSelectCarousel (per card)

| Test id | Content |
| --- | --- |
| `hero-card-<heroId>` | existing card button (unchanged) |
| `hero-level-<heroId>` | level badge, text `Lv.<level>` (`Lv.1` for a new hero) |
| `hero-xp-fill-<heroId>` | XP bar fill; `data-ratio` attribute holds the ratio (e.g. `0.4`) |
| `hero-xp-max-<heroId>` | present only at level 50, text `MAX` |

No stat chips: the `hero-stat-*` and `hero-stat-level-*` ids were removed on 2026-10-12 (user
decision; stats live in the Character tab). A card contains no element whose test id starts with
`hero-stat-`.

## CharacterStatsPanel (per stat row)

| Test id | Content |
| --- | --- |
| `stat-total-<statKey>` | its own `<span>` holding only the formatted total (today the total is a bare text node next to the bonus spans) |
| `stat-level-<statKey>` | between the gear and tree spans, present only when the level contribution is non-zero, text `+<formatted value> Lv` (e.g. `+32 Lv`) |
| `stat-tree-<statKey>` | existing passive-tree bonus span, now with a test id; present only when the tree contribution is non-zero |

DEF values show one decimal when not whole (e.g. `5.5`).

## RunResultModal

| Test id | Content |
| --- | --- |
| `run-result-level-up` | present only when the run raised the hero's level; contains the text `Level up!` |
| `run-result-new-level` | inside `run-result-level-up`, text `Lv.<new level>` |
