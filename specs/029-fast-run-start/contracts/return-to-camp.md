# Contract: Return to Camp order and RunScene stop (Vue ↔ Phaser)

No new bridge events and no payload changes (`cmd:return-to-lobby: Record<string, never>` and
`cmd:start-run` stay as declared in `src/types/events.ts`).

## Vue side (RunResultModal "Return to Camp")

1. Hide the modal (`visible = false`).
2. `runSession.endRun()`: Vue switches to the lobby (unchanged).
3. Wait two animation frames (the lobby has been drawn).
4. If `runSession.inRun` is still false, emit `cmd:return-to-lobby`; otherwise do nothing (a new
   run started meanwhile).
5. At most one deferred emit is pending at a time; unmounting the modal cancels it.

## Phaser side (PhaserBridge)

- One private helper stops RunScene: it first calls
  `game.anims.removeAllListeners(Phaser.Animations.Events.REMOVE_ANIMATION)`, then
  `game.scene.stop("RunScene")`.
- `endRun()` (on `cmd:return-to-lobby`) and `startRun()` (before `game.scene.start`) both use it.
- Nothing else changes: `startRun` still stops then starts the scene with the run data, so every
  run begins from a freshly created RunScene.
