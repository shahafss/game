# Contract: bridge events, HUD and dev commands

All events are declared in `BridgeEventMap` (`src/types/events.ts`).

## Removed

- `run:wave-changed`, `run:wave-break`.
- `RunScene` `cmd:start-run` data `waveCount`. It becomes `stageLengthMs`, through `PhaserBridge`.

## Changed

```ts
"run:ended": {
  stageTimeMs: number          // replaces survivedWaves
  bossesKilled: number
  kills: number                // display only
  rewards: RunRewards
  victory: boolean
  stageId: StageId | null
  killGold: number
}
```

## New (Phaser → Vue)

```ts
/** Emitted when the whole second of stage time changes or the display phase changes (≤ 1 Hz + phase edges). */
"run:stage-clock": {
  stageTimeMs: number          // floored to whole seconds
  display: "playing" | "bossWarning" | "bossFight"
  bossIndex: number            // the coming boss during playing/bossWarning (1..3), the current one in bossFight
}
/** Kills and kill gold of the run; at most every 100 ms, and only when a value changed (FR-032). */
"run:run-counters": { kills: number; killGold: number }
```

On a resume both are emitted right after `run:started` with the restored values. On a fresh run, they are emitted with zeros.

## New dev commands (Vue/Cypress → Phaser, handled only when `import.meta.env.DEV`)

```ts
"cmd:debug-jump-to-time": { stageTimeMs: number }   // research R14
"cmd:debug-spawn-crowd": { count: number }          // stress test (FR-028, SC-004)
"cmd:debug-set-speed": { speed: 1 | 2 | 4 }         // dev panel (FR-047a, research R14)
```

### Dev controls panel (`DevControls.tsx`, DEV only, FR-047a)

- Mounted by `HudLayer` next to the DEV STATS panel, inside the same `import.meta.env.DEV` guard; collapsed to one small `DEV` button by default so it does not cover play.
- Buttons (touch targets ≥ 44 px): `dev-jump-minute` (+1:00), `dev-jump-boss` (Next boss), `dev-speed` (cycles ×1 → ×2 → ×4 → ×1 and shows the current speed), `dev-spawn-crowd` (Spawn crowd; sends `cmd:debug-spawn-crowd { count: ENEMY_CAP }` for the Phase D stress test), `dev-invulnerable` (shows ON once pressed).
- The jump buttons are disabled when `run:stage-clock.display` is `"bossFight"`, while paused, or when the target rule returns null. `dev-spawn-crowd` is disabled only while paused (the scene ignores the command only then), so it still works in a boss fight.
- The panel keeps no run state of its own beyond the shown speed and the invulnerable flag, both reset on `run:started`.
- `run:started` carries an optional `stageNumber` (the stage actually running), so the panel computes its jump targets for that stage, not the stage selected in the lobby.

## HUD (`HudLayer.tsx`)

Top block, from the top down:

1. **XP bar**: full width (edge to edge inside the safe area), height ≈ 0.75 rem, with the run level `Lv.N` at its left end inside the bar. It is filled imperatively, as today. When `run:levelup-offer` arrives, the bar plays a one-time 250 ms flash (CSS keyframes on `opacity`/`filter`, `translateZ(0)`). The level-up modal (`LevelUpModal`) shows its cards after a `LEVEL_UP_FLASH_MS = 250` entrance delay, so the flash is seen first (FR-030).
2. **Row**:
   - The timer badge `mm:ss` (`data-testid="hud-timer"`). `bossWarning` shows `⚠ BOSS` next to the time with a pulsing style. `bossFight` shows `BOSS k/3`.
   - The kill counter `☠ N` (`data-testid="hud-kills"`).
   - The gold counter `● N` (`data-testid="hud-gold"`).
   - The pause button (unchanged).
3. HP bar and the rest unchanged. The old XP row and the wave break banner are removed.

Kill and gold values come only from `run:run-counters`. The timer comes only from `run:stage-clock`. Each handler ignores an unchanged value (idempotency). All `bridge.on` calls are cleaned up as today.

## Screens

- `RunResultModal`: the wave badge becomes "Time Survived" with `mm:ss` (from `RunResultDto.stageTimeMs`) and a "Kills" value (from the `run:ended` kills). The title is unchanged.
- `StageCard`: the pill shows `15:00` (from `stageLengthMs`) instead of `N Waves`. "Best: Wave N" becomes "Best: mm:ss" from `bestStageTimeMs` (shown when > 0).
- `ResumeRunModal`: the "Wave" stat becomes "Time" (`mm:ss` of `snapshot.stageTimeMs`), and the real-time elapsed tile becomes a "Kills" stat (from the snapshot).
- A shared pure helper `formatStageTime(ms)` → `mm:ss` lives in `src/data/stageClock.rules.ts`.

## XP gems

`XpGem` has three baked textures (`xp_gem_green`, `xp_gem_blue`, `xp_gem_gold`; the same 10 px design as today, gold 12 px). `spawn(x, y, value)` sets the texture from `gemTier(value)`. Homing is unchanged.
