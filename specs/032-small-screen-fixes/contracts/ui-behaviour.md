# UI behaviour contract: Small screen fixes (feature 032)

What tests (unit and Cypress) and the reviewer can rely on. Existing test ids keep their names and meaning unless
stated.

## Bridge

| Event | Change |
|---|---|
| `run:skill-mega` `{ weaponId }` | Payload unchanged. **Timing:** a Mega reached through a skill chest is emitted when `cmd:close-skill-chest` arrives (one event per skill, in the order reached), not during `openSkillChest()`. A Mega reached through a level-up card is emitted at the pick, as today. A run that ends with the chest open never emits its held Megas. The doc comment in `src/types/events.ts` says so. |

No new events. No other event changes.

## Blacksmith tab (below 54rem wide)

| Element | Contract |
|---|---|
| Root (`BlacksmithView`) | Does not scroll (`overflow: hidden`, `maxHeight: 100vh`, background kept); holds the result banner, the transfer confirmation and the material tooltip. Its padding moves to the wrapper. |
| Scroll wrapper (new, `data-testid="blacksmith-scroll"`) | Holds the header, mode switch, body and equipment notice; carries the old root padding and gap; is **not** positioned (the anvils' `ConfirmDialog`s keep filling the root). The equipment notice is after the body at 54rem and wider (today) and between the mode switch and the body below 54rem. Scrolls vertically below 54rem (`overflowY: auto`); at 54rem and wider it does not scroll and the layout is today's. |
| Inventory panel | Below 54rem: no side padding, border, background, shadow or backdrop filter. |
| Blacksmith tile area (`inventoryScrollStyle`, new `data-testid="blacksmith-inventory-scroll"`) | Below 54rem: no fixed height and no scroll of its own (`flex: none`, `overflowY: visible`, no right gutter). `InventoryGrid`'s tile container (`data-component="inventory-tiles"`, max 312 px) is the only inner scroller, as on the Character tab. |
| Currency bar | None in the Blacksmith header (the shell's bar is the only one on the tab). |
| Notices | `action-notice-upgrade` inside `upgrade-anvil`, `action-notice-enhancement` inside `enhance-anvil`, each just above the anvil's action buttons. `action-notice-equipment` stays where it is. Both scopes are cleared on a mode switch, when the anvil's item changes (each anvil its own scope), and when the Blacksmith tab unmounts. |
| Anvil header | At +15: "Max level" (no percentage). Below +15: `Success: N%` as today. |
| Refusal shown once | When an upgrade/dismantle/enhance/reset returns an error whose text equals the scope's notice, the anvil shows no error banner and no `enhance-error` line for it; the notice shows the text. Errors without a notice still use the banner / `enhance-error`, and clear the scope's notice first. |

Measured targets (`cypress/e2e/blacksmith-phone.cy.ts` and quickstart §1): at 375 × 812 and 390 × 844 the tile
width equals the Character tab's (±1 px); at scroll position 0 every tile of the first two rows lies fully inside
the rects of `inventory-tiles`, `blacksmith-inventory-scroll`, `blacksmith-scroll` and the window; `upgrade-button` and `enhance-button` can be scrolled into view and clicked without
`force`.

## Pause menu

| Element | Contract |
|---|---|
| `pause-restart` | While the restart request runs: `disabled`, `aria-busy="true"`, spinner `data-testid="pause-restart-spinner"` in place of ↺, label "Restarting…". After success or error: back to normal (on error `pause-restart-error` shows as today). Five quick taps send one request. |
| `pause-surrender` | Opens the confirmation; ends nothing by itself. |
| `pause-surrender-confirm` (new wrapper) | Holds a `ConfirmDialog`: message "Surrender this run?", `confirm-accept` "Surrender", `confirm-cancel` "Cancel". Accept → today's Surrender (`cmd:end-run`, overlay hides). Cancel or Escape → wrapper gone, pause menu unchanged, run still paused. Gone whenever the overlay hides. |
| Escape | With the confirmation open: closes it only. Otherwise: resumes, as today. |

## Resume dialog

| Element | Contract |
|---|---|
| `resume-run-confirm`, `resume-run-surrender` | While either request runs, both are `disabled`; the pressed one has `aria-busy="true"`, a spinner (`resume-run-confirm-spinner` / `resume-run-surrender-spinner`) in place of its icon, and the label "Resuming…" / "Surrendering…". After the request: back to normal (on error `resume-run-error` shows as today). Five quick taps send one request. |

## HUD

| Element | Contract |
|---|---|
| Cooldown circle (inside `hud-special`) | `conic-gradient(from 0deg at center, transparent Edeg, rgba(0,0,0,0.75) Edeg)` with `E = round(elapsed share × 360)`: fully dark at the start, clear part growing clockwise from 12 o'clock, nothing left at the end. Shown only while not ready (unchanged). |
| `hud-mega-flash` | One flash per `run:skill-mega`, 1,800 ms each; a Mega that arrives during a flash plays after it; none after `run:ended`. Look unchanged. |

## Lobby

| Element | Contract |
|---|---|
| `stage-jump-frontier` | `data-active="true"` and the active chip style when the carousel shows the frontier stage; `"false"` otherwise. |
| `material-tooltip` (scrolls) | The "On <stage>:" line and odds use the last stage shown in the Home carousel; before Home has shown one (or after an account change), the selected stage. |
| Slot picker rows | Amulet and ring rows get the same level-glow class as other rows for the same level. |

## Shared

`src/components/shared/busySpinner.ts` exports the spinner style used by `start-battle-spinner` (unchanged look) and
the three new spinners.

## Cypress

New command `cy.surrenderFromPause()`: clicks `pause-surrender`, then
`[data-testid="pause-surrender-confirm"] [data-testid="confirm-accept"]`. Declared in the `Chainable` interface in
`cypress/support/commands.ts`.
