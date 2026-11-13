# Research: Small screen fixes (feature 032)

Every item below was read in the code on 2026-11-12 (branch `032-small-screen-fixes`, on top of `02b6561`). R1 was
also measured in the running game (built-in browser, 375 × 812, local server, dev build, 21 items).

## R1. Why the Blacksmith tab is unusable on a phone (FR-001, FR-002, FR-003)

**Measured at 375 × 812 (portrait):** the tab's area between the currency bar and the tab bar is 700 px. The
Blacksmith body is 470 px tall. Under 54rem the body grid is `gridTemplateRows: "1fr auto"`
(`src/components/meta/BlacksmithView.tsx:376-379`), so the anvil takes its full height (309 px) and the inventory
panel gets the rest (146 px). After the panel's padding (12 px × 2) and its header, the tile scroll area is **0 px in
a dev build** (the DEV grant buttons take the rest) and about **84 px in a production build**, less than one tile
(96 px). The root has `overflow: hidden` and `maxHeight: 100vh` (`BlacksmithView.tsx:298-309`), so nothing else can
scroll. The second currency bar in the header (`BlacksmithView.tsx:169`) takes another ~50 px.

**Tile size:** `InventoryGrid` uses `repeat(auto-fill, minmax(5rem, 1fr))` (`InventoryGrid.tsx:545`), so the tile
size depends on the grid's width. On the Character tab the grid is the full content width (343 px at 375 wide, root
padding 16 px, no panel padding) → 3 columns of **109 px**. On the Blacksmith tab the grid sits inside a framed
panel (root padding 16 + panel padding 12 + border 2 + scroll gutter 4) → 3 columns of **96 px**.

**What `InventoryGrid` renders inside the Blacksmith's tile area** (`InventoryGrid.tsx:28, 282-345, 475-481,
535-538`; plan review round 1, C1): with `showControls` (the Blacksmith and Character tabs both pass it) a controls
row (Gear / Materials tabs, `minHeight: 2.75rem`, and the sort select), an 8 px gap, then the tiles in their **own
scroll container** (`data-component="inventory-tiles"`, `maxHeight: 312px; overflowY: auto`). The measured content
of the Blacksmith's tile area was 364 px = ~52 px of controls + 312 px. On the Character tab the page scrolls
(`CharacterView.tsx:156-164`) and this 312 px container is the only inner scroller; 312 px holds two full rows plus
part of a third at both reference sizes (226 / 236 px for two rows).

**Decision:** below 54rem (the existing breakpoint, spec Assumptions), make the Blacksmith work like the Character
tab:

1. The tab scrolls as one page. The scrolling happens in an inner wrapper (`blacksmith-scroll`), not in the root:
   the root stays the positioned, non-scrolling box that holds the result banner (`position: absolute; top: 50%`),
   so the banner stays in the middle of the screen however far the page is scrolled. (If the root itself scrolled,
   the banner would be placed relative to the top of the scrolled content and could appear off screen after the
   player scrolls down to the Upgrade button.) The root's padding moves to the wrapper (same look above 54rem;
   below it the scrolled content reaches the edges); the root keeps `overflow: hidden`, `maxHeight: 100vh` and its
   background.
2. The body is a single column with both rows sized to their content (`auto auto`, the body itself `flex: none`);
   the anvil keeps its natural height under the inventory.
3. The inventory panel drops its frame at this width (no side padding, border, background, shadow, backdrop
   filter), like the Character tab's inventory section, so the grid gets the same width as on the Character tab and
   the tiles get the same size (109 px at 375 wide, 114 px at 390 wide).
4. The Blacksmith's own tile area (`inventoryScrollStyle`) gets **no fixed height and no scroll of its own** at this
   width (`flex: none`, `overflowY: visible`, no right gutter). `InventoryGrid`'s 312 px tile container becomes the
   single inner scroller, exactly as on the Character tab: the controls row is always visible above it, two full
   rows plus part of a third show, and the rest scroll inside it. No change to `InventoryGrid`.
5. Above 54rem nothing changes (FR-003): same grid columns, same panel frame, the wrapper does not scroll.

**Alternatives considered:**
- *Give the inventory a share of the height (for example `2fr auto` or `minmax(16rem, 1fr) auto`) and keep the root
  from scrolling.* At 375 × 812 there are 700 − header − mode switch ≈ 520 px for inventory + anvil; the anvil needs
  309 px, so the inventory could not get two full rows (226 px + header + padding) without the anvil being cut off,
  and a cut-off anvil cannot be scrolled to. Rejected.
- *Anvil above the inventory.* The player picks an item first; putting the anvil first pushes the items below the
  fold. Rejected.
- *Whole tab scrolls, inventory at full height (no inner scroll).* With 20+ items (7+ rows) the anvil ends up
  ~800 px below the item the player tapped. Rejected.
- *Keep the frame and accept 96 px tiles.* FR-001 and SC-002 ask for the Character tab's size. Rejected.

- *A fixed-height Blacksmith tile area (first draft: `17rem`).* It wraps `InventoryGrid`'s own 312 px scroller and
  its controls row, so it would add a third nested scroller and show only ~220 px of tiles at scroll 0, less than
  two rows (plan review round 1, C1). Rejected.

**Landscape / short windows (edge case):** a phone in landscape (812 × 375) is below 54rem wide, so it gets the
same single-column layout; the 312 px tile container nearly fills the visible height, and the page scroll reaches
the anvil. Usable, less comfortable, as the spec allows.

**Regression test (constitution III, plan review round 1, C2):** happy-dom does not lay out, so the bug is
reproduced in Cypress (which already runs at 390 × 844 and drives the Blacksmith in `enhancement.cy.ts`, where the
DEV grant row covering the tiles forces `click({ force: true })`). A new spec `cypress/e2e/blacksmith-phone.cy.ts`,
written first and failing on today's build, checks at 390 × 844 and 375 × 812 with 21 items: tile width equals the
Character tab's (±1 px); the tile scroller's visible height holds two tile heights plus the gap; the Upgrade and
Enhance buttons can be scrolled into view and clicked without `force`; one currency bar. The unit CSS test only
guards the wide layout and the presence of the phone rules.

## R2. One currency bar on the Blacksmith tab (FR-009, 07 #6)

The shell always shows its currency bar (`NavigationShell.tsx:81-83`); the Blacksmith header adds a second one
(`BlacksmithView.tsx:169`). **Decision:** remove the header's `CurrencyBar`; the shell's stays. The Shop's own
display is out of scope (spec). The header keeps its title block.

## R3. Cooldown circle from 12 o'clock, clockwise (FR-004, 06 #6)

Today: `conic-gradient(from -90deg at center, dark ${overlayDeg}deg, transparent ${overlayDeg}deg)` with
`overlayDeg = (1 − elapsed share) × 360` (`HudLayer.tsx:306`). `from -90deg` puts the start at 9 o'clock, and the
dark wedge spans [start, overlayDeg], so its free edge moves counter-clockwise back to 9 o'clock.

**Decision:** start at 12 o'clock (`from 0deg`) and draw the clear part first:
`conic-gradient(from 0deg at center, transparent ${elapsedDeg}deg, dark ${elapsedDeg}deg)` with
`elapsedDeg = 360 − overlayDeg`. At the start the whole circle is dark; the clear part grows clockwise from 12
o'clock, so the dark part's edge sweeps clockwise and the dark part disappears at 12 o'clock when the cooldown ends.
This matches the spec's scenario ("starts at the top and shrinks clockwise back to the top") and the usual
cooldown look. Colour, opacity, the seconds counter and the update rate are unchanged.

## R4. Mega flash after the chest screen (FR-005, 06 #7)

Today `LevelUpDirector.openSkillChest()` applies each chest upgrade through `applyPick`, which emits
`run:skill-mega` when an active skill reaches level 5 (`LevelUpDirector.ts:324`), and only then emits
`run:skill-chest-opened` (`:254`). The HUD plays the flash at once (`HudLayer.tsx:157-164`), under the chest screen's
0.88 backdrop. The HUD cannot defer it by itself: it hears the Mega before it hears that a chest opened.

**Decision:**
1. **Phaser side (`LevelUpDirector`):** while `openSkillChest()` applies its upgrades, a Mega is not emitted; its
   skill id is kept in a short list. On `cmd:close-skill-chest` the director emits `run:skill-mega` once per kept
   skill, in the order they were reached, then empties the list. `destroy()` empties it too, so a run that ends while
   the chest is open never sends them (spec edge case). Megas reached through a level-up card are emitted at once, as
   today. The payload is unchanged; only the timing of chest Megas changes (bridge contract note in
   `contracts/ui-behaviour.md`).
2. **Vue side (`HudLayer`):** a Mega that arrives while a flash is playing waits and plays when the current one ends
   (one after another, each the full 1,800 ms), instead of restarting the current one. Each play restarts the CSS
   animation (a new `key` on the flash element). The waiting count is cleared on `run:started` (as the flash is
   today) and, new, on `run:ended`, so no flash plays over the lobby or the result screen.
3. The flash keeps its look, length and z-index (spec Assumptions). Its z-index inside the HUD's stacking context
   (06 #7, first half) is not part of the approved change: after the chest screen closes there is no full-screen
   layer over the HUD, so the flash is fully visible (SC-003). The joystick ring, if the player is touching, still
   draws over it, as today.

**Two Megas in one chest (spec edge case "none hidden"):** the second flash starts 1.8 s after the chest closes.
If the player pauses, or a level-up offer opens, in that window, the pause menu or the card screen covers it, the same
exposure every card Mega has today. The edge case is read as "none hidden behind the chest screen"; the plan accepts
this and reports it at the gate (plan review round 1, W7).

**Level-up cards (FR-005, second half):** one card gives at most one Mega, and the next offer needs more XP plus the
card animation, so two card Megas within 1.8 s do not happen in play; a single Mega plays exactly as today.

**Alternatives considered:** HUD-side deferral by watching `run:skill-chest-opened` and a microtask delay (fragile,
depends on emit order); moving the flash into `LevelUpModal` (couples two components). Rejected.

**Resume:** the chest's open state is not saved; a run reloaded while the chest screen was open does not reopen it,
and the kept Megas are dropped with the director. Today they are lost behind the backdrop anyway; no change in what
the player can see.

## R5. Busy states: Restart and the Resume dialog (FR-006, FR-007, 06 #16, 07 #19)

Both components already ignore a second tap (`PauseOverlay.tsx:101-117` with `restarting`; `ResumeRunModal.tsx:16-43`
with `busy`) but show nothing. The game's existing busy look is the Start Battle button (`HomeView.tsx:113-147,
271-287`): `disabled`, `aria-busy`, `cursor: progress`, its icon replaced by a small spinner and its label by an
"-ing…" label in the same grid cell so the button keeps its size.

**Decision:** use the same look.
- **Restart:** while `restarting` the button is `disabled` and `aria-busy="true"`, its ↺ becomes the spinner and its
  label reads "Restarting…". It returns to normal when the request finishes (success or error); on error the
  existing error line shows and Restart can be pressed again. Resume and Surrender stay as they are during a
  restart (not part of FR-006).
- **Resume dialog:** one busy value names the pressed button (`"resume" | "surrender" | null`). While it is set,
  **both** buttons are `disabled`; the pressed one gets `aria-busy`, the spinner and its "-ing…" label ("Resuming…",
  "Surrendering…").
- The spinner style moves from `HomeView.tsx` to one shared style module (`src/components/shared/busySpinner.ts`),
  used by Start Battle, Restart and both Resume dialog buttons. Stated need (constitution VI): three new users of the
  same look; copying it three times would let the looks drift apart.

## R6. Surrender confirmation (FR-008, 06 #16)

**Decision:** the pause menu's Surrender opens the existing `ConfirmDialog` (spec Assumptions) inside the pause
overlay (the dialog fills its positioned parent; the overlay is `position: fixed`), in a wrapper with
`data-testid="pause-surrender-confirm"`:
- Message **"Surrender this run?"**, accept **"Surrender"**, cancel **"Cancel"**. The wording promises nothing about
  rewards, because what Surrender reports changes in feature 033.
- Accept runs today's Surrender exactly (hide, `cmd:end-run`). Cancel closes the dialog; the pause menu and the run
  are unchanged.
- The Escape key while the confirmation is open closes the confirmation only (back to the pause menu); it does not
  resume the run. With no confirmation open, Escape resumes as today.
- Whenever the overlay hides (`run:resumed`, `run:started`, `run:ended`) the confirmation closes with it (spec edge
  case "closes with the pause menu"). Inventory 06 #2 records paths where the pause menu itself is left over the
  lobby (a Restart whose new start fails, a run ended on another device, an account switch, all through
  `returnToLobby()` without `run:ended`). That bug is not in 032 (it belongs to the run-screen work of 033/038); in
  those paths the confirmation stays with the pause menu, and accepting it still runs today's Surrender, which hides
  the overlay. Reported at the gate (plan review round 1, W2).
- The Resume dialog's "Surrender & Collect" is not changed (not in the 6.4 row; the spec scopes FR-008 to the pause
  menu).

Nine Cypress steps click `pause-surrender` (accounts, enhancement, hero-art, hero-leveling, run-end-flow ×2,
run-loot ×3). They get a second click on the confirmation's accept button, through one new Cypress command
`surrenderFromPause` so the steps stay one line.

## R7. Frontier chip highlight (FR-010, 07 #16)

`StageJumpBar` renders the Frontier chip with `chipStyle(false, true)` (`StageJumpBar.tsx:44-51`). It already
receives `frontierStageId` and `viewedStageId`. **Decision:** `active = viewedStageId === frontierStageId`, used for
the chip style and a `data-active` attribute (like the block chips). When the frontier is shown, both the Frontier
chip and the chip of the frontier's block are active; that is correct (both describe the shown stage).

## R8. Scroll odds use the shown stage (FR-011, 07 #17)

The scroll tooltip (`MaterialTooltip.tsx:58-68`) uses `state.selectedStage`. It is opened only from the Character
and Blacksmith tabs, where the Home tab (and its carousel) is not mounted, and the "shown stage" is a local ref in
`HomeView.tsx:31`. The carousel selects an unlocked stage when a scroll settles, so the shown stage differs from the
selected one when the player last looked at a **locked** stage, or browsed while the lobby was view-only (run on
another device).

**Decision:** keep the last stage shown in the carousel in one shared, in-memory value owned by `useStageManager`
(`viewedStageId`, with a setter). `HomeView`'s existing viewed-stage handler writes it; it is cleared when the
player state is cleared (account change, through `onStateCleared`). The tooltip uses it and falls back to the
selected stage when it is empty. Every time the carousel mounts it reports the selected stage first (unchanged), so
the value is always the stage the carousel showed last. Not saved, not sent to the server.

**Alternative considered:** passing the stage as a prop from HomeView. Rejected: the tooltip is never inside
HomeView.

## R9. Same level glow on jewelry rows in the slot picker (FR-012, 07 #10)

`PaperDollView.tsx:287-295` adds `getGlowStyle(item.level)` to every picker row except amulet and ring rows.
**Decision:** remove the jewelry exception, so every row uses the rule the other rows already use. The inventory
tiles and paper-doll slot tiles already glow for jewelry; nothing else changes.

## R10. "Max level" on the upgrade anvil (FR-013, 07 #13)

`UpgradeAnvil.tsx:192-198` shows `Success: N%` whenever an item is on the anvil; at +15 the preview's chance is 0.
**Decision:** when `atMax` (already computed at `:187`), the header reads "Max level" instead. The action button is
already disabled and labelled "Max Level" at +15 (`:292`), so no attempt is possible. One step below max still shows
the real chance.

## R11. Showing the upgrade and enhancement notices (FR-014, 07 #8)

`usePlayerActions` writes refusal and "please wait" texts into the `upgrade` and `enhancement` notice scopes
(`usePlayerActions.ts:65-76, 274-302`), but no `PlayerActionNotice` renders them. The anvils show the same texts their
own way, from the return value: the upgrade anvil as a centred "Cannot Upgrade" / "Dismantle Failed" banner for
2.2 s (`UpgradeAnvil.tsx:97-98, 168-169`), the enhancement anvil as an inline error line (`EnhanceAnvil.tsx:283-287`).
Rendering the notice without touching the anvils would show every refusal twice.

**Decision (one text, shown once, where the player is looking):**
1. Each anvil renders `PlayerActionNotice` for its own scope (`upgrade` / `enhancement`) just above its action
   buttons, so on a phone the text is next to the button the player just pressed. It looks and behaves like every
   other lobby notice (same component: warning colour, a tap dismisses it, the next attempt in the scope clears it, a
   "please wait" clears when the wait ends).
2. When an action returns an error whose text is the notice now held for that scope, the anvil does not show its
   own copy (no error banner, no inline error line). Errors that write no notice (the anvil's own local checks:
   item not found, already at max, not ready, the unexpected-answer fallback) still show the anvil's own banner or
   line, as today. Success and failure results (upgrade succeeded, held, dropped a level; enhancement results) are
   unchanged.
3. A notice belongs to the moment it was made (plan review round 1, W5): it is cleared when switching between Upgrade
   and Enhance (as the result banner already is), when the anvil's item changes (next to the anvils' existing
   `watch(() => props.item?.id, …)`), and when the Blacksmith tab is left (`onUnmounted`). A late answer for an item
   that is no longer on the anvil shows nothing and clears the scope (as `EnhanceAnvil.tsx:133` already drops the
   error today). When the anvil shows its
   own error for a check that writes no notice, it clears the scope's notice first, so an older notice and a new
   banner never show together.

**When the player can see these notices (W1):** the anvils disable their buttons when the player is short of gold,
diamonds, scrolls or stones (`UpgradeAnvil.tsx:287`, `EnhanceAnvil.tsx:293, 310`), so "not enough gold" never
reaches the server. The notices appear when the server cannot be reached or times out, while another action is
still running ("please wait"), while a run is going on another device, and for a server refusal the client did not
predict (for example an item that a run on another device just took).

This removes the "Cannot Upgrade" / "Dismantle Failed" banner titles for server refusals and "please wait"; the
refusal text itself is the same and now stays until tapped or the next attempt. **This visible change was approved
by the user at the plan gate on 2026-11-12** (see plan.md, Decisions for the user).

**Alternatives considered:** render the notice and keep the anvils' copies (every refusal shown twice); stop writing
these scopes' notices instead (contradicts the approved "show them"); put the notice line at the bottom of the tab
like the equipment notice (off screen on a phone after scrolling to the anvil).

## R12. The changes file (FR-015, SC-006)

`docs/unity-rewrite/inventory/12-changes-since-inventory.md` does not exist yet. Its format comes from
`docs/unity-rewrite/architecture.md` section 10.5: one entry per browser feature, written at its final gate, saying
what changed, which area files it affects, and whether the rules pack changed. **Decision:** create it with a short
header (purpose, the baseline commit `5d6c15c`, the entry format) and add the 032 entry: the ten oddities by area and
number (06 #6, #7, #16; 07 #6, #8, #10, #13, #16, #17, #19) with one line each on the new behaviour, plus the
Blacksmith phone layout (area 07, not an oddity), and "Rules pack: unchanged". Add the file to the list in
`00-index.md`.

## R13. Testing approach

- **Unit (Vitest + happy-dom):** each fix gets a test that fails before the change (constitution III): cooldown
  gradient string, Mega deferral in `LevelUpDirector` and the HUD queue, Restart and Resume busy attributes and the
  single request under five taps (SC-004), the Surrender confirmation flow including Escape, the currency bar count,
  the Frontier chip's `data-active`, the tooltip's stage, the picker glow on jewelry rows, the "Max level" header, the
  notices rendered once, and the Blacksmith phone styles (the media-query rules are in the generated CSS; happy-dom
  does not lay out, so sizes are checked in the browser).
- **Existing tests updated with the reason stated:** `HudLayer.spec.ts` (gradient, flash), `LevelUpDirector.spec.ts`
  (chest Megas now arrive on close), `PauseOverlay.spec.ts` / `PauseOverlayEscape.spec.ts` (Surrender needs the
  confirmation), `BlacksmithView.spec.ts` (one currency bar), `UpgradeAnvil.spec.ts` / `EnhanceAnvil.spec.ts`
  (refusal shown as a notice), and the nine Cypress Surrender steps.
- **Cypress regression spec for the Blacksmith layout** (`blacksmith-phone.cy.ts`, R1): the automated proof of
  FR-001, FR-002 and SC-002, failing before the change.
- **Phone-size check (browser, 375 × 812 and 390 × 844, plus one landscape and one wide window):** what Cypress does
  not cover (the banner centred after scrolling, landscape, the wide layout unchanged, an empty inventory), measured
  with the built-in browser and recorded in the task. The user's own phone test follows at the final gate.
