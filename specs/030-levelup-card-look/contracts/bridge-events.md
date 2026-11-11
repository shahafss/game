# Contract: Bridge events (feature 030)

Only two existing payloads change. No new events, no new commands, no change to who emits what.

## `run:levelup-offer` (Phaser → Vue)

```ts
"run:levelup-offer": { cards: SkillCard[]; build: RunBuild }
```

- `build`: the run build before the pick ([data-model.md](../data-model.md) §1).
- Emitted by `LevelUpDirector.triggerLevelUp()` and `LevelUpDirector.restoreOffer()` (resumed run;
  the build is the restored one, in the saved order).

## `run:skill-chest-opened` (Phaser → Vue)

```ts
"run:skill-chest-opened": { upgrades: SkillCard[]; build: RunBuild }
```

- `build`: the run build after the chest's upgrades were applied (FR-007).

## Unchanged

- `cmd:select-levelup-card { cardKey }`: same payload; Vue now emits it when the pick animation
  ends (≤ 700 ms after the tap, research R5) instead of on the tap. The director's checks
  (waiting for a choice, key in the shown offer) are unchanged.
- `cmd:close-skill-chest {}`: same payload; emitted after the 250 ms exit fade.
- `run:levelup-applied`, `run:skills-restored`, `run:weapons-changed`, `run:skill-mega`: unchanged.

## `SkillCard` change

`pairedActiveTitle?: string` is removed from `SkillCard` (`src/types/skills.ts`) and from
`LevelUpDirector.buildCard()`. No other field changes.

## Consumers to update (type only)

`GroundTooltip.tsx` and `HudLayer.tsx` subscribe without reading the payload: no change. Test
emitters that build these payloads add `build`: `tests/unit/components/GroundTooltip.spec.ts`,
`tests/unit/components/HudLayer.spec.ts`, `tests/unit/components/LevelUpModal.spec.ts`. The server's
synced copy of `src/types` picks up the change through `server/scripts/sync-shared.mjs`
(the server does not use these events); `npm run verify:server` must stay green.
