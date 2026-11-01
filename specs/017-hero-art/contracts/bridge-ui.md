# Contract: bridge events, lobby components and data attributes

All events are declared in `BridgeEventMap` (`src/types/events.ts`).

## Changed event (Phaser → Vue)

```ts
"run:ended": {
  // …existing fields unchanged (stageTimeMs, bossesKilled, kills, rewards, victory, stageId, killGold)
  /**
   * How long the hero's Died animation plays before the result screen may appear (FR-029, R13).
   * The time from death to the result screen, `DEATH_SCREEN_DELAY_MS` (1500, research R19.11; the Died clip itself is 500 ms, then its end pose is held) when the hero died; 0 for victory and for quitting.
   */
  deathAnimMs: number
}
```

Emitted at the same moment as today (the frame HP reaches 0, or victory, or quit). Consumers:
`useRunSync.handleRunEnded` copies it into `lastRunResult.revealDelayMs`; `RunResultModal`
becomes visible `revealDelayMs` after a new `lastRunResult` (timer cleared on unmount and when a
newer result arrives); `HudLayer` and `PauseOverlay` behave as today.

## New command (Vue → Phaser, DEV only)

```ts
/** Sets the hero's HP to 0 so the death flow runs (E2E, dev panel). Ignored before the run starts or after it ended. */
"cmd:debug-kill-hero": Record<string, never>
```

Registered only under `import.meta.env.DEV`, like the other `cmd:debug-*` commands. The dev panel
gets a `Kill hero` button next to `Invulnerable`.

## Lobby components

### `HeroRigCanvas` (`src/components/meta/HeroRigCanvas.tsx`)

| Prop | Type | Notes |
|------|------|-------|
| `heroId` | `string` | `warrior`, `archer`, `mage`. |
| `inventory` | `readonly Item[]` | |
| `equipped` | `Partial<Record<EquipSlot, ItemId>>` | The shown hero's equipment. |

Root element attributes:

| Attribute | Value |
|-----------|-------|
| `data-testid` | `hero-rig-canvas` |
| `data-hero` | the hero id |
| `data-look-weapon` | `sword`, `bow`, `staff` or `none` (research R17) |
| `data-look-helmet`, `data-look-armor`, `data-look-gloves`, `data-look-boots` | a `LookId` (e.g. `knight2`, research R19.3) or `none` |
| `data-glow-weapon`, `data-glow-armor` | the glow step (6–15); absent below +6 or when empty |
| `data-art-status` | `loading`, `ready` or `failed` |
| `data-aura-step` | not on this element: the aura step stays on the CSS aura layer beside it (exactly one element carries it, as Cypress expects) |

The aura stays the CSS layer in `PaperDollView` with its existing `data-aura-step`.

### `HeroPortrait` (`src/components/meta/HeroPortrait.tsx`)

Props as `HeroRigCanvas`. Root: `data-testid="hero-portrait-<heroId>"`, `data-hero`,
`data-look-key` (the five looks joined, e.g. `sword|none|knight2|none|none`). Draws the whole
hero with the held weapon (no crop) scaled down to fit the portrait box (research R17). Redraws only when
`data-look-key` changes, the art finishes loading, or the canvas is resized (resizing the backing store clears it).

### `useHeroArt` (`src/composables/useHeroArt.ts`)

```ts
interface HeroArt {
  status: Readonly<Ref<"loading" | "ready" | "failed">>
  /** Present when ready. */
  lobbyAtlas: Readonly<ShallowRef<{ image: HTMLImageElement; frames: AtlasFile } | null>>  // whole file: meta.scale travels with the frames
  rigs: Readonly<ShallowRef<Record<string, HeroRigFile> | null>>
  /** parts.json: every character's placement per slot (research R19.2); part of the same load. */
  parts: Readonly<ShallowRef<PartsFile | null>>
  /** The three weapon PNGs (research R17); part of the same load (ready only when all loaded). */
  weaponImages: Readonly<ShallowRef<Record<WeaponArtId, HTMLImageElement> | null>>
}
export const useHeroArt: () => HeroArt   // loads once per app; later calls share the promise
```

## Removed

- `PaperDollPart` component (and `tests/unit/components/PaperDollPart.spec.ts`); the
  `data-part-type` and `hero-item-glow` hooks it carried.
- `HeroComposite`'s SVG body (the component keeps the aura and hosts `HeroRigCanvas`).
- The glyph `portrait` field of the carousel's hero themes.
