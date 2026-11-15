# Contract: run end and run screens (UI behaviour)

**Feature**: 033-run-end-screens | **Date**: 2026-11-14

The observable behaviour the tests check. Existing test ids keep their names.

## C1. Bridge events

| Event | Direction | Payload | Contract |
|---|---|---|---|
| `cmd:end-run` | Vue → Phaser | `{}` | Sent only by the pause menu's confirmed Surrender. It ends a live run as `surrender`; it is ignored during victory collection, before the start and after the end (as today). |
| `run:ended` | Phaser → Vue | `outcome: RunEndOutcome` replaces `victory: boolean` | Emitted once per run. `outcome` follows data-model §1. |
| `run:joystick-enabled` | Phaser → Vue | `{ enabled: boolean }` | data-model §2. It is never emitted per frame. |

Order at a run end: `run:joystick-enabled { enabled: false }`, then `run:ended`.

## C2. End report

| How the run ended | `POST /runs/:id/end` body `outcome` |
|---|---|
| Hero HP 0 | `death` |
| Victory collection finished | `victory` |
| Pause menu → Surrender → confirm | `surrender` (was `death`) |
| Resume dialog → Surrender & Collect | `surrender` (unchanged) |

Server handling (revised 2026-11-15): `death` and `surrender` are processed identically (best time, XP, kill gold,
items kept, `run_end` ledger row); the response's `outcome` echoes `surrender`. Only `victory` unlocks a stage.

## C3. Result screen (`data-testid="run-result-modal"`)

| Phase | Badge (`data-testid="run-result-badge"`, new) | Title (`h2`, `data-testid="run-result-title"`, new) |
|---|---|---|
| `saving` | `⏳ SAVING` | none; `run-result-saving` line as today |
| `saved`, server `outcome: victory` | `★ VICTORY!` | `Stage Cleared` |
| `saved`, server `outcome: death` (including a victory the server refused) | `☠ RUN ENDED` | `Battle Report` |
| `saved`, server `outcome: surrender` | `🏳 SURRENDERED` | `Battle Report` |

- The badge element carries `data-tone="saving" | "victory" | "defeat" | "surrender"` for tests and styling.
- The `saving` → `saved` switch updates the open panel; it doesn't hide and reopen it.
- Everything else on the screen is unchanged (FR-006).

## C4. Joystick (touch only)

- A `pointerdown` of type `touch` that doesn't start on a button, a link or a `role="button"` element starts a joystick
  only when the last `run:joystick-enabled` was `true` **and** `inRun` is true. Otherwise nothing is shown and no
  `cmd:apply-joystick` is sent.
- `run:joystick-enabled { enabled: false }` hides a live joystick, releases its pointer and sends
  `cmd:apply-joystick { x: 0, y: 0 }` (once per reset; `run:input-reset` on the same pause also resets it, which is
  harmless).
- A touch that began while disabled stays ignored until it is lifted (no listeners were attached for it).

## C5. Move vector (`InputAdapter.readVector`)

`v = joystick + keys`, where keys contribute `(right − left, down − up)` with each key 0 or 1. If `|v| > 1`,
`v ← v / |v|`.

| Input | Vector |
|---|---|
| joystick `(0.5, 0)` alone | `(0.5, 0)` |
| Right alone | `(1, 0)` |
| Left + Right | `(0, 0)` |
| Right + Down | `(0.7071, 0.7071)` |
| joystick `(0.6, -0.6)` + Left | `(-0.4, -0.6)` |
| joystick `(1, 0)` + Up | `(0.7071, -0.7071)` |

## C6. Run screens close on run over

"Run over" means `run:ended`, or `inRun` changes from true to false. On run over:

| Screen | Test id | After run over |
|---|---|---|
| Pause menu | its root and `pause-surrender-confirm` | gone; the next pause in a later run shows no old `pause-restart-error` |
| Level-up offer / skill chest | `levelup-*`, `skill-chest-*` | gone; no `cmd:select-levelup-card` or `cmd:close-skill-chest` is sent afterwards for that run |
| Connection lost | `reconnecting-overlay` | gone once the game is back in the lobby (unchanged code) |

The lobby notice after a failed restart or a run ended elsewhere is shown as today.
