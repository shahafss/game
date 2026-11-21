# Contract: run loadout and resume state (feature 038)

Internal contracts only. The server API is unchanged (FR-014): `POST /runs` already answers `loadout` and `xpFactor`;
`POST /runs/:runId/resume` stays `{ seed, materialFactor, … }` without a loadout.

## Bridge: `cmd:start-run` (Vue → Phaser)

```ts
"cmd:start-run": {
  stageId: StageId
  difficulty: Difficulty
  seed: string
  materialFactor?: number
  resumeSnapshot?: MidRunSnapshot
  equippedWeapon: EquippedWeaponInfo
  /** Feature 038: the loadout the run plays with: the server's start answer, or the one saved with the run. */
  loadout: HeroLoadout
}
```

- Sender rules (`useRunSync`):
  - `startRun`: `loadout = result.data.loadout` after `isHeroLoadout` passes, else a start failure and no event (R3);
    `equippedWeapon = resolveEquippedWeapon(loadout.inventory, loadout.equipped)`.
  - `resumeRun`: `loadout = record.loadout ?? lobbyLoadout()` (pre-038 record only);
    `equippedWeapon = snapshot.equippedWeapon ?? resolveEquippedWeapon(loadout.inventory, loadout.equipped)`.
- Receiver rules (`PhaserBridge.startRun` → `RunScene.init/create/beginRun`): the player's stats, hero id, look and the
  run effects (gold bonus, lifesteal, freeze, skill cooldown reduction) come from `loadout` only. A run never reads
  `PhaserBridge.getLoadout()`; a run boot without `loadout` stays idle with a `console.error` (never the bridge cache).

## Bridge: `cmd:sync-loadout` (Vue → Phaser)

- Payload unchanged. Sent only while no run is active (`useRunSession().inRun === false`).
- `RunScene` applies it only while `waitingForStart` (idle lobby scene). During a run it is ignored: no stats, effects or
  appearance change, no redraw (FR-004).

## Device record (`ActiveRunRecordV1`)

- `loadout?: HeroLoadout`, `xpFactor?: number` (data-model.md §1). Written at the start, never changed afterwards.

## Run save (`MidRunSnapshot`)

- `specialCooldownMs?`, `activeCooldowns?`, `EnemySnapshot.maxHp?/damage?/moveSpeed?` (data-model.md §2–3).
- Restore order in `RunScene`: `create()` applies the run loadout (player, effects, gold bonus) → LevelUpDirector
  rebuilds skills from `activeUpgrades` → `beginRun()` sets HP (`min(saved, maxHp)`), restores enemies with saved
  strength, hydrates loot at exact positions, restores active cooldowns and the special cooldown → `emitCooldownNow()`.
