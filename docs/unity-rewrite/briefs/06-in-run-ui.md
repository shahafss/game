# Brief 06: In-run UI

Source: `inventory/06-in-run-ui.md`. Today this is a Vue DOM layer over the Phaser canvas. It never reads game state: it receives `run:*` events and sends `cmd:*` commands through one synchronous bridge. The full event and command tables are in "Inputs and outputs".

## Screens and layers

Layers, bottom to top: canvas, HUD, ground label, joystick, run screens, reconnecting overlay, perf overlay. The Mega flash sits inside the HUD layer.

**HUD** (only the pause and special buttons take input):
- **XP bar** with `Lv.N`, from `run:xp-changed`. Flashes for 250 ms on each offer.
- **Timer badge**: `mm:ss`, a pulsing red `mm:ss ⚠ BOSS`, or `BOSS n/3`. From `run:stage-clock`.
- **Kill and gold badges**, from `run:run-counters`.
- **Pause button**: sends `cmd:pause`.
- **HP bar**, from `run:hp-changed`.
- **Special skill button** (bottom right, shown only during a run): pulses when ready; shows a radial cooldown pie and the seconds left while cooling. From `run:special-cooldown`. Sends `cmd:use-special-skill` on pointer *down*, so a second finger works while steering.
- **Mega flash**: full-screen, 1.8 s, on `run:skill-mega`. Does not block input.

**Joystick**: floating, touch only (see Input).

**Ground label** (mouse only, does not pause): the clicked drop's name in rarity colour, following the drop. From `run:ground-tooltip-opened/moved/closed`. The game picks the drop.

**Level-up / chest screen** (blocks input, run paused):
- Contents: a title plate, a build strip (6 active and 6 passive slots), up to 3 cards (name, icon, "New" tag, pair socket, text, an optional "Mega needs X" line, level pips), then a hint (offer) or Continue (chest).
- In: `run:levelup-offer {cards, build}` and `run:skill-chest-opened {upgrades, build}`.
- Out: `cmd:select-levelup-card {cardKey}` 450 ms after the tap, or `cmd:close-skill-chest` 250 ms after Continue.

**Pause overlay** (blocks input, run paused):
- Acquired-skill icons with a tap tooltip. Built from `run:levelup-applied` and replaced by `run:skills-restored`.
- Items and materials collected, read from the run sync's mid-run snapshot, not from the game.
- Buttons: Resume (`cmd:resume`), Restart (a server call through the run sync), Surrender (`cmd:end-run`).
- Shown on `run:paused`; hidden on resumed, started and ended.

**Reconnecting overlay**: no controls. Driven by the session's `connectionLost` flag; the run is paused for the reason "connection".

**Run result** (blocks input):
- Driven by the run sync's `lastRunResult`, not by the game.
- While "saving": a badge and a "Saving" line, no button.
- When "saved": time, kills, XP with the replay factor, a hero level-up box, currencies and material chips, an item grid, an unverified note, unlocked stages, and "Return to Camp".
- Return to Camp draws the lobby first, then sends `cmd:return-to-lobby` two frames later.

**DEV**: the HUD dev controls and the perf overlay (see below).

## Data flow and rates

All updates are pushes. HP, counters and cooldown arrive at most every 100 ms (HP also at once on damage). The clock arrives once per second or on a phase change. The ground label moves each frame, when it moved at least 0.5 px. Combat stats arrive every 500 ms, even in production. Everything else arrives on change.

The HUD keeps no timers and drops unchanged payloads. Bar widths, the joystick thumb and the label position are written straight to the elements, with no per-frame reactive state. This is a deliberate cost choice.

## Input model

- **Joystick (touch only)**: floating; it starts on any touch that does not begin on a button. It listens on the whole document, so no full-screen element blocks multi-touch. One finger at a time. 128 px base, 36 px maximum travel, 8 px dead zone. The output is analog (about 0.22 to 1, length at most 1), sent on every move and reset on release. The base is not clamped to the screen.
- **Keyboard (PC)**:
  - Arrows and WASD steer. Today each held key *replaces* its axis.
  - Esc pauses; Esc resumes on the pause screen; Esc does nothing on the cards.
  - Space fires the special skill.
  - Arrows and Space are captured only during a run.
  - Keys are reset on blur, tab hide and the context menu.
- **Mouse**: left clicks only. The ground pick is mouse only. Hover is cosmetic.
- **Cards and menus**: tap or click only. There is no keyboard or gamepad navigation, and no gamepad support at all.
- **Merging**: each frame the game reads the last joystick vector together with the keyboard, then normalises it if its length is above 1.
- **Pause transitions**: every one cancels the joystick finger and resets the keys (`run:input-reset`). After a pick or Resume, the player must touch again to steer.

## Effects the UI toolkit must support

- **Gradients and filters**: linear, radial and conic gradients (the cooldown pie, a rotating title glint); backdrop blur; glows, inset and text shadows; a brightness flash; grayscale.
- **Motion**:
  - Cards rise with overshoot and a stagger. A pick lifts and rings one card and drops the others.
  - Pips pop or blink.
  - A light band sweeps across Mega cards, clipped to the card (needs a mask).
  - Loops: the boss-warning pulse, the special glow, the title glint.
- **Reduced motion** (the OS setting): entries and exits become fades, and the loops stop.
- **Icons and text**: one sprite sheet (21 cells) drawn at 18 to 64 px. Emoji are used as icons and need replacements. Tabular numerals, ellipsis, text down to 7 px. Scroll areas with a maximum height.

Exact values are in sections B, D and F and the constants table.

## Layout

Portrait-first, orientation not locked. Fixed pixel sizes, with no breakpoints or UI scaling. Safe-area insets apply to the HUD, the level-up screen and the special button. Panels are at most 420 to 640 px wide. On wide screens the HUD block stays left-aligned, so the pause button is not at the right edge.

## Ordering and timing rules

- **Pause reasons form a set**: player, levelUp, skillChest, connection.
  - Only "player" emits `run:paused` and `run:resumed`.
  - `cmd:pause` is ignored if any reason is set, before start, after the end, or during victory collection.
  - `cmd:resume` is ignored while the connection is lost.
- **Level-up**: the game pauses, then sends the offer. The UI flashes for 250 ms and only then shows the cards, so a tap during the flash cannot pick. The pick is sent after a 450 ms animation, with the run still paused.
- **A newer offer or chest replaces the screen**, and a pick still animating is lost. The queue lives in the game (02). On resume, a pending offer is shown again 150 ms after start.
- **Result timing**: it appears 1.5 s after a death (at once for a quit or a victory) and stays "saving" until the server answers. After 15 s with no answer it hides and the lobby shows a notice.
- **Start**: a fresh `run:started` resets XP, clock and counters, and later events in the same tick refill them.

## State

The UI persists nothing. The skill list is rebuilt from events (restored on resume). The pause loot lists come from the run-sync snapshot, and the result from the server. There are no per-device settings.

## DEV and performance overlay

- **DEV controls** send `cmd:debug-*`: time jumps, game speed, spawning (crowd, loot showcase, enemy types), invulnerable, kill hero, obstacle outlines. The list is in section I.
- **Perf overlay** (backtick): FPS, entity counts, per-system ms, DOM nodes, heap, and a combat panel (time-to-kill, kills and damage per minute).
- **Unity parity**: the same commands in a panel stripped from release builds, and an overlay with UI and memory counters in place of DOM and heap. Stop sending stats in production that nobody reads.

## Oddity decisions that apply

- **#5**: the result badge and title follow the server's `outcome`. "Kills" is still the client's count; decide whether it stays.
- **#14**:
  - The joystick works only during a run.
  - Keyboard and joystick *combine* (the rule is for planning).
  - Pause, level-up and chest screens close on every run end, including restart failure, "run ended elsewhere" and an account switch. Run screens must follow the run lifecycle, not only `run:ended`.
- **#4**: the pause menu's Surrender reports the same outcome as the resume dialog's, probably `surrender`.
- **#12**: XP now carries over, so the "bar almost full at the offer, then empty" display changes, and several levels can queue offers.
- **#7**: the HUD must show a restored special cooldown on resume, not "ready".
- **#3**: the special skill's name comes from the run's server loadout, not from the lobby's selected hero.
- **#10**: the UI needs a scaling policy separate from the field's view size.
- **#16**: the icon sheet holds the Twin Fang art, which is pending a licence.

## Open points for the architect

1. **UI technology** (UI Toolkit or uGUI), judged against the effects above: conic gradients, blur, masks, text shadows, the sprite atlas.
2. **Scaling** for phone, tablet and PC: a reference resolution, safe areas, and the HUD anchoring on wide screens.
3. **Reduced motion**: Unity has no OS hook on every platform, so it probably needs an in-game setting.
4. **Steam**: gamepad and keyboard navigation of cards and menus, and a gamepad button for the special skill. Today there is none.
5. **Touch only today**: the joystick and the two-finger special skill. Decide whether PC gets mouse steering.
6. **Mouse only today**: ground labels and the card hover. Decide whether phones get a ground-label equivalent.
7. **App going to the background on phones**: today it only resets keys. Decide whether it pauses (with 01).
8. **The rule that combines keyboard and joystick**, and one owner that closes every run screen on any run end (#14).
9. **Undecided small issues** (area oddities 6, 7, 12, 15–17): Restart has no busy state and Surrender no confirmation; no button while saving; the Mega flash is hidden by the chest; the pie starts at 9 o'clock.
10. **The event and command contract**: whether Unity keeps it as the boundary between game and UI (sections "Inputs and outputs" and "Timings and order").
