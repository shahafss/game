# Contract: bridge events and dev UI

All events are declared in `BridgeEventMap` (`src/types/events.ts`). Every new command and event is DEV only: it is registered and emitted only under `import.meta.env.DEV` (Principle VI, FR-030). No production event changes.

## New commands (Vue → Phaser, DEV)

```ts
/** Spawns `count` enemies of `archetype` at edge spawn points with the current stage-time stats, as many as fit (FR-027). */
"cmd:debug-spawn-type": { archetype: RegularArchetype | "splitterCopy"; count: 1 | 10 | 50 }
/** Forces every stream draw and every rush/ring/swarm event slot to `archetype`; null clears it. Counts are unchanged (FR-028). */
"cmd:debug-feature-override": { archetype: RegularArchetype | null }
```

`cmd:debug-spawn-crowd` (fill with grunts, stress test) is unchanged.

## New event (Phaser → Vue, DEV)

```ts
/** At most once a second of real time, only while the run is active (FR-029). */
"run:dev-combat": {
  /** Mean ms from an enemy's first hit to its death, by type, over the kills of the last 60 s of stage time. Types with no kill are absent. */
  ttkMsByType: Partial<Record<RegularArchetype | "splitterCopy" | "elite", number>>
  killsPerMinute: number        // kills in the last 60 s of stage time
  damageTakenPerMinute: number  // raw damage passed to Player.takeDamage, last 60 s of stage time
  boltsAlive: number
}
```

## Dev panel (`src/components/game/DevControls.tsx`)

The existing buttons (jumps, speed, crowd, invulnerable) stay. New:

| Control | Behaviour |
|---|---|
| `Type: <name>` | cycles grunt → runner → brute → swarmer → shaman → bomber → shieldbearer → splitter → splitterCopy |
| `×1`, `×10`, `×50` | `cmd:debug-spawn-type` with the selected type |
| `Force type` | `cmd:debug-feature-override { archetype: selected }`; its label shows `Forced: <name>` while active. A splitterCopy selection is not allowed (the button is disabled) |
| `Clear force` | `cmd:debug-feature-override { archetype: null }` |

The panel holds its selection in local component state; there is no persistence. The forced state resets on `run:started`.

## DEV STATS (`src/components/game/DevCombatPanel.tsx`, new)

A child component mounted under a plain `import.meta.env.DEV && <DevCombatPanel />` next to the DEV STATS timings (so a production build drops it). It subscribes to `run:dev-combat` (cleanup in `onUnmounted`) and shows:
- `TTK <type> <s>`, one line per type present;
- `kills/min`;
- `dmg taken/min`;
- `bolts <n>/200`.

## Data attributes for Cypress

- `data-testid="dev-type-cycle"`, `dev-spawn-1`, `dev-spawn-10`, `dev-spawn-50`, `dev-force-type`, `dev-clear-force`.
- `data-testid="dev-combat-bolts"` and `dev-combat-kpm` on the DEV STATS lines.
