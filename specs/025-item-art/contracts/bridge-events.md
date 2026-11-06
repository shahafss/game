# Contract: ground tooltip bridge events and the chest spill option

All three events are declared in `BridgeEventMap` (`src/types/events.ts`), emitted by Phaser
(`GroundTooltipSystem`) and handled by Vue (`GroundTooltip.tsx`) only through `PhaserBridge`
(Constitution I, FR-023). No `cmd:` event is added: the click is read by Phaser from its own input.

```ts
"run:ground-tooltip-opened": { art: GroundDropArt; x: number; y: number }
"run:ground-tooltip-moved": { x: number; y: number }
"run:ground-tooltip-closed": Record<string, never>
```

- `x`, `y`: the drop's centre in CSS px from the game canvas's top-left (`sprite - camera.worldView`;
  `Scale.RESIZE`, no zoom, so game px are CSS px).
- **Invariants**:
  - (T1) at most one tooltip is open: an `opened` while open replaces the label (FR-021);
  - (T2) `moved` is only emitted between an `opened` and the next `closed`, at most once per frame,
    only when x or y changed by ≥ 0.5 px; its payload object is reused, so a handler must read it
    synchronously and never keep it;
  - (T3) `closed` is emitted within the frame in which the drop is collected, released, re-used or
    hidden off screen,
    (SC-006), on a click that hits no drop, on entering any pause reason, at run end or hero death,
    and on teardown; it is never emitted when nothing is open;
  - (T4) never emitted before `run:started` or after `run:ended` of the same run (`endRun` closes
    the tooltip before it emits `run:ended`; clicks during the dying phase are ignored).
- Vue side: subscribes in `onMounted`, unsubscribes in `onBeforeUnmount` (Constitution V); also
  hides on `run:paused`, `run:levelup-offer` and `run:ended`; writes the position with
  `translate3d` directly on its element (no reactive write per frame); clamps on screen (8 px
  margin) and flips below the drop near the top edge (FR-022). `pointer-events: none`, so the label
  never takes a click from the canvas or a touch from the joystick.

## Click input (Phaser only, mouse only)

- `GroundTooltipSystem` subscribes to the scene's `pointerdown` and `render` in its constructor
  and removes both in `destroy()` (called from `RunScene.teardown`).
- A `pointerdown` acts only for a mouse (`!pointer.wasTouch`) with the left button; every touch is
  ignored, so on touch screens no tooltip ever opens and the joystick works as today (FR-018,
  research R10).
- A press while the Void Blink is aiming (`isAimingBlink`), or the press that aimed it
  (`pointer.downTime === blinkAimDownTime`), is ignored.
- A click is ignored while the scene is paused or the run is not live (also in the dying phase).
- `opened` carries a copy of the drop's art; `moved` is emitted from the scene's `render` event.

## Chest material spill (`BossDirectorOptions`)

```ts
/** Spawns a chest material as a visual-only ground drop at (x, y); false when the pool is full. */
spawnSpilledMaterial: (x: number, y: number, material: MaterialId, identity: GearDropIdentity) => boolean
```

Called once per material unit of `chestMaterials(rewards)` in `grantChestRewards`, after the item
spills and before the chest's `onLootCollected` report, with the identity `{ dropKind:
"chestSpill", dropIndex: chestIndex, stageTimeMs }`. The report itself is unchanged.
