# Research: Class Set Bonuses (feature 009)

All design questions were answered in the spec's Clarifications (2026-10-19). This file records the technical decisions that follow from them.

## R1. The set bonus lives inside `computeCharacterStats`

- **Decision**: `computeCharacterStats` (`src/data/characterStats.rules.ts`) applies the set bonus while it adds up the worn gear. `StatsContext` gets a required `heroId: string`. The three callers pass it: the stats panel (`useCharacterStats`, the shown hero), the client snapshot that becomes the run loadout (`useGameState.toSnapshot`, the selected hero) and the server run snapshot (`server/src/runs/runs.service.ts` `snapshotLoadout`).
- **Rationale**: every stat the player sees and every stat a run uses already comes from this one pure function: the panel, `cmd:sync-loadout` → `RunScene` → `Player`, and the server's loadout. Putting the bonus there keeps in-run stats equal to the panel (FR-004, SC-001) and gives the server the same rule (FR-007) through `sync-shared.mjs`, with no new event or endpoint. `heroId` is required, not optional, so the type checker finds every caller; an optional field would let a forgotten caller silently drop the bonus.
- **Alternatives**: a separate bonus step in each caller (three copies of one rule, easy to drift); a bonus applied in Phaser (breaks Principle IX and the panel match, the 008 bug again).

## R2. Item class comes from the catalog

- **Decision**: a new pure helper `getItemClassHero(baseId): string | undefined` in `src/data/items.catalog.ts`. Armor-like items use `GEAR_THEME_HERO[theme]`; weapons use a new `WEAPON_TYPE_HERO` map (`sword` → `warrior`, `bow` → `archer`, `staff` → `mage`; `none` has no class); amulets, rings and unknown bases return `undefined`. Also `HERO_GEAR_THEME` (the inverse of `GEAR_THEME_HERO`) for the set line's name.
- **Rationale**: 008 keeps `theme` in the catalog only (never stored); the weapon type is in the catalog too. Reading both from the catalog by `baseId` means nothing new is stored and no migration is needed (spec Assumptions, FR-009).
- **Alternatives**: reading `Item.weaponType` (mirrored on stored items) for weapons; equivalent today, but one source (the catalog) for both kinds is simpler to test.

## R3. Rule shape and rounding

- **Decision**: new pure module `src/data/classSet.rules.ts`:
  - `CLASS_SET_TIERS = [{ pieces: 5, bonus: 0.3 }, { pieces: 4, bonus: 0.2 }, { pieces: 2, bonus: 0.1 }]` (highest first) and `CLASS_SET_SLOTS = ["weapon", "armor", "helmet", "gloves", "boots"]`.
  - `countClassSetPieces(heroId, inventory, equipped): number` (0–5).
  - `classSetBonusFor(count): number` (0, 0.1, 0.2 or 0.3).
  - `nextClassSetTier(count): { pieces, bonus } | undefined` (originally for the set line; since the Phase D feedback the line no longer shows the next tier, and it stays as a tested shared rule).
  - `scaleItemStats(item, bonus = 0)` gets an optional bonus: `round2(value × (1 + level × 0.1) × (1 + bonus))`. One rounding per stat per piece, as today.
- **Rationale**: the tiers are data in `src/data` (Principle VI: tuning lives in `src/data`), and the count and lookup are small pure functions that are easy to test for every count and hero (SC-002). Folding the bonus into the existing multiplier keeps a single rounding step, so a bonus of 0 gives exactly today's numbers (SC-006: nothing changes for heroes without a set).
- **Alternatives**: rounding the bonus separately (two roundings, small float drift between client and server is impossible anyway since both run the same code, but one step is simpler).

## R4. Hero–weapon synergies stay untouched

- **Decision**: `src/game/systems/HeroWeaponSynergy.ts` is not changed (FR-005). It keeps its own hero/weapon pairs, which match `WEAPON_TYPE_HERO`; a unit test asserts that every synergy pair agrees with `WEAPON_TYPE_HERO`, so the two can't drift.
- **Rationale**: the user chose "keep as is, stacks". Principle IX moves Phaser-bound logic out "when a feature touches it"; this feature doesn't change the synergy, so moving it would be scope creep. The agreement test is cheap insurance.
- **Alternatives**: making the synergy table read `WEAPON_TYPE_HERO` (touches a file the user asked to keep as is, no player-visible gain).

## R5. UI

- **Set line** (FR-006): a new small component `ClassSetLine` rendered by `PaperDollView` directly under the slot/hero stage, for `game.shownHeroId`. Text from a pure formatter `formatClassSetLine(heroId, count)` in `src/components/meta/classSetLine.ts` (beside `gearThemeLine.ts`):
  - "<Theme> Set N/5" for every count, followed by an ⓘ mark (Phase D feedback 2026-10-19: no bonus or next tier on the line).
  - The line is a button (`data-testid="class-set-line"`, `aria-expanded`). A tap toggles a small tooltip (`data-testid="class-set-tooltip"`) under the line: title "Gear stats bonus", then one row per tier from `CLASS_SET_TIERS`, lowest first ("2 pieces: +10%", "4 pieces: +20%", "5 pieces: +30%", `data-testid="class-set-tier"`); the highest reached tier's row is highlighted (`data-current="true"`), none below 2. A tap on the line again or anywhere outside closes it; it also closes when the shown hero changes. The texts come from pure formatters in `classSetLine.ts` (`formatClassSetLine(heroId, count)`, `formatClassSetTiers(count)`).
  - The set's name is the hero's theme (Warrior → Plate, Archer → Leather, Mage → Cloth). Fits 390 px without horizontal scrolling.
- **Stats panel**: no change in code; it already uses `computeCharacterStats` through `useCharacterStats`, so the totals include the bonus. The bonus falls into the panel's existing "gear" contribution; no per-stat set breakdown (clarification Q5).
- **Match marker**: `ItemTile` gets a `classMatch` boolean prop that draws a small corner badge (`data-testid="class-match"`, accessible label "Matches <Hero>"). The Character screen passes it: `PaperDollView` slot cards, the slot picker list, and `InventoryGrid` tiles, all for `game.shownHeroId`. The Enhancement screen has no hero context and shows no marker.
- **Weapons' class line**: `getGearThemeLine` stays for armor-like items. Weapons don't get a new line in this feature (spec Assumptions say "may"); the marker already shows the match. Keeps the change small.

## R6. No server source change beyond passing `heroId`

- The server's only stat computation is `snapshotLoadout`; it adds `heroId` to the context. `classSet.rules.ts` and the catalog changes reach the server through `sync-shared.mjs`. No endpoint, DTO, DB column or migration changes. Existing server run tests get one new case: a Warrior with two plate pieces gets a loadout with +10% on them.

## R7. Runs active while the update ships

- A run's loadout stats are taken at run start (client and server). A run started before the update keeps them; nothing to migrate (spec Edge Cases).

## R8. Tests

- Unit (Vitest): `classSet.rules` (every count 0–5 for each hero; other-class pieces and jewelry never count; tier lookup; next tier), `computeCharacterStats` with sets (worked examples from the contract, bonus 0 = today's numbers), `getItemClassHero` for all 21 items, the synergy/`WEAPON_TYPE_HERO` agreement, `formatClassSetLine`, `ItemTile` marker, `PaperDollView` set line and markers, `InventoryGrid` markers, `useCharacterStats` and `useGameState` snapshot stats including the bonus.
- Server: `runs.spec.ts` loadout stats with a set bonus.
- E2E (Cypress): one new spec `class-sets.cy.ts`: grant a sword and a plate helmet with the dev tools, equip both on the Warrior, check the set line reads "Plate Set 2/5" and its tooltip highlights "2 pieces: +10%", and the stats panel's HP; switch to the Mage and check "Cloth Set 0/5" with no highlighted tier.
