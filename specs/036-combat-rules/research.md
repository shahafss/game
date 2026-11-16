# Research: Combat rules (feature 036)

All facts below were checked against the code on branch `036-combat-rules` (cut from `dev` after 035).

## R1. Where Defense is applied

**Decision**: apply Defense once, inside `RunScene.hurtHero(amount)` (`src/game/scenes/RunScene.ts` ~line 1570), through
the pure rule `damageTaken(raw, defense)`. `hurtHero` then calls `player.takeDamage(taken)` and records `taken` in the
DEV combat readout.

**Rationale**: every hit on the hero already funnels through `hurtHero`: `onEnemyContact` (touch and axe swing),
`onBossContact` (boss touch) and `damageHeroRaw` (shaman bolt via `EnemyBoltSystem`, bomber blast via the ability
listener). The blocking checks (DEV invulnerable, Blink landing shield `isHeroShielded`, victory collection, the touch
window in `tryTouchHit`, frozen enemies) all run before `hurtHero` is called, so a blocked hit is never reduced and
still deals nothing (FR-004). One call site satisfies FR-003 (no path skips it, none applies it twice).

**Alternatives considered**: applying Defense in `Player.takeDamage` (rejected: `takeDamage` is an entity method with no
rule knowledge, and the DEV readout in `hurtHero` would then see the raw amount); applying it at each of the four call
sites (rejected: four places to keep in sync, against FR-003).

The comment on `damageHeroRaw` ("like touch and swing damage it skips the defense") becomes wrong and is updated.

## R2. The Defense rule and K

**Decision**: `damageTaken(raw, defense) = max(1, round(raw × K / (K + max(0, defense))))` with `DEFENSE_K = 100` in
`src/data/heroCombat.config.ts`. A raw hit of 0 or less returns 0 (no hit), so the rule never turns "no damage" into 1.
`damageTakenReduction(defense) = 1 − K / (K + max(0, defense))` feeds the stats panel.

**Rationale**: matches decision #1 and architecture D11 exactly. `Math.round` is JavaScript's half-up rounding, the
same rounding the hit damage already uses. The `raw ≤ 0 → 0` guard only protects the "no damage" edge case: today no
caller passes 0 (`tryTouchHit` returns 0 and the caller returns early), but the rule stays safe on its own.

Worked values (spec tables): Defense 27, raw 37 → round(37 × 100 / 127) = round(29.13) = 29. Defense 43, raw 2,204 →
round(1,541.3) = 1,541. Defense 147.5, raw 1 → max(1, round(0.40)) = 1.

## R3. Crit cap (no compensation)

**Decision**: one pure function in `src/data/heroCombat.rules.ts`:
`critRollChance(critChance) = min(CRIT_CHANCE_CAP, max(0, critChance))`, with `CRIT_CHANCE_CAP = 0.5` in
`heroCombat.config.ts`. Crit damage is not touched (spec FR-012, user decision 2026-11-16).

**Rationale**: decision #12 and D12 say "capped at 50%". The planned crit-to-crit-damage conversion (option A) was
dropped by the user at the plan gate: the Mage was already too strong. Effect on the balance-model Mage
(`heroStats("mage", bandGearedPower(stage, bandGearedLevel(stage)))`), mean hit versus today:

| Stage (level) | crit chance | crit damage | mean hit |
|---|---|---|---|
| 1 (1) | 0.410 | 2.20 | same |
| 10 (15) | 0.670 | 2.96 | −14.4% |
| 25 (21) | 0.815 | 3.57 | −26.2% |
| 50 (27) | 1.035 | 3.97 | −37.4% |

Measured 2026-11-16 by running `tests/unit/data/combatBalance.spec.ts` against a temporarily capped model (file
restored): every time-to-kill test passes (the three-hero mean for a stage's grunt at 00:00 stays 2.19 to 2.83 s,
target 2.0–3.0 s, the maximum on a stage below the cap; boss 1 at most 51 s, on stage 1 where the cap does not apply,
target 22.5–67.5 s). Three tests fail because they encode the uncapped chance (R8).

**Alternatives considered**: the conversion rule (dropped by the user); applying the cap in the shared stat rule
(rejected by D12 and FR-015: the lobby stats and the server loadout stay uncapped).

## R4. Where the cap is applied in the run

**Decision**: `Player` keeps `critChance` and `critDmg` as today (the uncapped stats, still emitted by
`run:stats-changed`) and gains one read-only-by-convention field, `critRollChance`, set in the constructor and in `Player.applyLiveStats`
(`applyStats` / `setRunPassives`) from the rule. The eight crit sites compare against it instead of `critChance`; the
crit damage they multiply by stays `player.critDmg`:

| Site | Today |
|---|---|
| `src/game/systems/attacks/ProjectileAttack.ts:74/77` | bow |
| `src/game/systems/attacks/HitscanLightning.ts:58/61` | staff |
| `src/game/systems/attacks/MeleeCleave.ts:48/51` | sword, fists |
| `src/game/systems/actives/activeHelpers.ts:101/102` | actives that use the shared helper |
| `src/game/systems/actives/GoldenWard.ts:353/354` | Golden Ward |
| `src/game/systems/skills/skillHits.ts:86/87` and `:106/107` | special skills (Cleave, Blink) |
| `src/game/systems/skills/ArrowStorm.ts:256/262` | Arrow Storm |

Each roll stays one `random()` call on the same stream; the cap changes only the compared threshold. Where the roll
happens per target (sword, staff, arrows) is R11.

**Rationale**: the cap must follow in-run changes (Critical Eye), which all go through
`applyLiveStats`; computing there costs nothing per hit (no work in the hot path, constitution V). Keeping
`critChance` uncapped keeps `run:stats-changed` equal to the lobby stats, which `cypress/e2e/gear-slots.cy.ts`
compares with the panel's gear parts (FR-015). An explicit new name makes each site's change reviewable and testable.

**Alternatives considered**: redefining `Player.critChance` as the capped value and adding `raw*` fields (fewer mock
changes in tests, but the stat field would silently change meaning and the stats event would need the raw fields);
capping inside `skillHitDamage` (rejected: the crit decision is the `random() < chance` comparison at each site, not in
the damage helper, and three basic-attack sites do not use the helper).

Test players built as plain objects in the eight sites' unit tests gain `critRollChance`; tests that set `critChance: 1`
to force crits set `critRollChance: 1` instead (the reason is stated in the task).

## R5. Stats panel display

**Decision**: `CharacterStatsPanel.tsx` gets a `computed` view of the two changed rows, from the pure helpers:

- **Defense**: the total stays as it is (`stat-total-def` unchanged); a new span `data-testid="stat-def-reduction"`
  shows `−21% damage taken` (`Math.round(damageTakenReduction(def) × 100)`, typographic minus as in the other parts).
  Shown only when Defense is above 0, so the Mage's row is unchanged.
- **Crit Chance**: the total shows `critRollChance(c)` (50% at most); when the raw chance is above 50% a marker
  `data-testid="stat-crit-max"` reads `max`. The gear, level, tree and option parts stay the raw contributions, so the
  player still sees where the chance comes from.
- **Crit Dmg**: unchanged.

**Rationale**: FR-005 and FR-014 with the spec's example (67% / 296% → 50% max, crit damage 296% unchanged).
The totals' test ids for Attack, HP, Speed etc. are untouched; `gear-slots.cy.ts` compares only parts and totals of a
hero whose crit chance stays below 50%, so it keeps passing (checked in T018).

**Alternatives considered**: showing `−0% damage taken` for Defense 0 (noise on every Mage); scaling the crit-chance
parts down to sum to 50% (hides real sources and breaks the item-text rule in the spec's Assumptions).

## R6. XP carry-over

**Decision**: `LevelUpDirector` keeps `xp` as the XP collected toward the current level, now allowed to exceed
`xpRequired`:

- `addXp(amount)` always adds (also while an offer waits or the chest screen is open, FR-007) and calls
  `triggerLevelUp()` only when no offer waits, the chest screen is closed and `isLevelUpDue(xp, required)`.
- `triggerLevelUp()` no longer sets `xp = required − 1`.
- `onCardSelected` sets `xp = carriedXp(xp, required)` (= `max(0, xp − required)`), raises the level and the need, emits
  `run:levelup-applied` and the XP, then: if `isLevelUpDue` again, calls `triggerLevelUp()` without clearing the
  `levelUp` pause reason (the next offer follows at once, FR-008); otherwise clears it as today.
- `cmd:close-skill-chest`: after clearing `skillChest`, if a level-up is due, trigger it.
- `restoreOffer()` (first tick after a resume) is unchanged: the scene calls it only for a saved offer. In normal play
  a snapshot with no offer cannot hold a due level-up (the Cypress seed in `cypress/support/storage.ts` can; there the
  next gem triggers the offer, and a DEV `grantXp()` with no amount grants nothing, as before) (`addXp` triggers first; the heartbeat does not run while paused); after a saved
  offer dropped for invalid keys, the next `addXp` triggers the due level-up.
- Chest close with a level-up due: `levelUp` is set before `skillChest` is cleared, so the scene never resumes between
  the two screens; the held Megas are announced, then the offer (its cards appear after the modal's entrance flash).
- `grantXp()` (DEV) defaults to `max(0, required − xp)`.

The pure helpers `carriedXp` and `isLevelUpDue` live in `src/data/runLevel.rules.ts` next to `runXpRequired`.

**Rationale**: the snapshot already stores `currentXp` (`buildHeartbeatSnapshot.ts:329`, validated as a finite number in
`usePersistence.ts`), and the pending offer is saved with it in `triggerLevelUp`'s snapshot hook, so a resume restores
the carried XP with no format change (FR-009). The HUD bar already clamps `xp / needed` to 1 (`HudLayer.tsx:250`), so a
bar holding more than its need while an offer waits shows full, and after the pick it shows the carried part (FR-010).
Chaining while still paused avoids one resumed frame between two offers; `LevelUpModal` already handles an offer that
arrives right after a pick (it restarts its entrance timer); `LevelUpModal.spec.ts` gets a test for it. The chained
offer's snapshot is taken while the scene is paused; `saveHeartbeatSnapshot` (`RunScene.ts` ~940) checks only
`isActive`, `waitingForStart` and `runEnded`, so it saves normally.

SC-003 holds by construction: XP is only added (`addXp`) or subtracted by exactly the need of the level left
(`carriedXp`).

**Server**: `maxRunLevelUpsBy` (`src/data/runLimits.ts:58`) runs the maximum XP through the full curve with no loss, so
it is already an upper bound for carried XP (SC-008). No server change.

**Alternatives considered**: a separate "carried" counter beside `xp` (rejected: two numbers for one quantity, and a
snapshot field change); emitting a clamped XP to the HUD (not needed, the HUD clamps).

## R7. Bow and staff wait ready

**Decision**: `AttackStrategy.execute(ctx)` returns `boolean`: `true` when an attack was made. `ProjectileAttack` and
`HitscanLightning` return `false` when `nearestTarget` finds nothing (before any random draw, as today) and `true`
otherwise; `MeleeCleave` always returns `true`. `BasicAttackSystem.update` computes the new accumulator with the pure
rule `cooldownAfterAttempt(accMs, effectiveMs, attacked)` in `src/data/basicAttack.rules.ts`:

- attacked: `min(accMs − effectiveMs, effectiveMs)` (today's carry and cap);
- not attacked: `min(accMs, effectiveMs)` (stays ready, at most one attack held, FR-019).

The `AttackContext` object that `update` builds today on every attack becomes one field built once in the constructor
(its members never change), so a ready bow that tries every frame allocates nothing (constitution V).

**Rationale**: the strategy is the only place that knows whether it found a target. The suppression branch (Arrow Storm)
is untouched and runs before the attempt, so FR-020 holds. Enemies always in range: every attempt attacks and the
accumulator math is today's, so the rate is unchanged (SC-007).

**Cost**: while waiting, the bow or staff runs `nearestTarget` every frame instead of once per cooldown. It is one
squared-distance pass over the live enemies with an early range check; in a crowd an enemy is almost always in range,
so the extra passes happen when few enemies are near. Accepted; checked on the dev perf readout in quickstart.

**Alternatives considered**: a separate "has target in range" query before `execute` (rejected: two target scans per
attack); making melee wait too (rejected by FR-020).

## R8. Balance model

**Decision**: `heroCombatStats` and `expectedSkillHit` in `src/data/combatBalance.rules.ts` (lines ~256 and ~274) use
`critRollChance(stats.critChance)` instead of `Math.min(1, Math.max(0, stats.critChance))`; crit damage stays
`stats.critDmg`. Every time-to-kill test passes unchanged (R3). Three tests encode the uncapped chance and are updated
in the same task, with the reason (FR-016):

- "expectedHit uses min(1, critChance)" (~line 71): becomes the cap at 0.5 (its 108 becomes 81).
- "applies the cards as the catalog's perLevel numbers say" (~line 258): its expected crit factor uses the capped
  chance (the Mage's 3-minute ratio becomes 1.06).
- "gives about 1,683 for the mage's Blink at 10x" (~line 397): the expected value becomes the capped model's value
  (about 14% lower, about 1,440); recompute it in the test, don't guess.

New tests: the Warrior's and the Archer's crit chance stays at or below 0.5 on every stage 1–50 (their numbers are
unchanged), and the Mage's mean hit equals `nonCritHit × (1 + min(0.5, c) × (d − 1))` (SC-005).

## R9. Shared rules reach the server

The new files sit in `src/data/`, which `server/scripts/sync-shared.mjs` copies whole into `server/src/shared` for the
server build and typecheck. The server does not import them (no server code change), but the server's DOM-free
typecheck and build must still pass, so the final gate runs `npm run verify:server` (constitution III).

## R10. Docs (FR-024)

- `docs/unity-rewrite/inventory/12-changes-since-inventory.md`: the draft 036 entry loses "(draft, Phase A)", names the
  files, and replaces the conversion bullet with the plain cap (crit damage untouched, the Mage hits less hard; user
  decision 2026-11-16).
- `docs/unity-rewrite/inventory/02-hero-combat.md`: "Changed by 036" notes on oddities #1, #2, #5, #8 and the hero
  defence formula line / behaviours that change.
- `docs/unity-rewrite/inventory/03-enemies.md`: "Changed by 036" note on #4 (hero damage intake), as the draft entry
  lists 03.
- `docs/unity-rewrite/inventory/07-meta-ui.md`: "Changed by 036" note on the stats panel lines.
- The 12 entry and the 02 notes also record the per-enemy crit roll (R11).
- `docs/vision.md` section 11: one decision-log row for the feature's balance changes.
- `docs/unity-rewrite/inventory/00-index.md` decision #12 and `docs/unity-rewrite/architecture.md` D12 already say
  "capped at 50%": add only that nothing compensates the cap (the Mage hits less hard; user decision 2026-11-16).

## R11. Crit rolled for each enemy hit (FR-025)

**Finding**: the six active skills (`activeHelpers.dealProjectileDamage`, `GoldenWard.strikeTarget`) and the special
skills' area hits (`SkillHits.hitArea`, which Fireball, Toxic Pool, Titan's Cleave, Void Blink and the thrown bow use)
already roll once per target. Four attacks share one roll across targets:

| Attack | Today | Change |
|---|---|---|
| Sword, fists (`MeleeCleave.execute`) | one roll per swing, used for every enemy and boss in the arc | roll inside both loops, once per target hit |
| Staff (`HitscanLightning.execute`) | one roll per attack, used for every bolt of the chain | roll once per bolt, for the target it hits |
| Bow (`ProjectileAttack`) | one roll at the attack, stored in the shot and copied to every arrow (`fire({ crit })`), so all arrows and every pierced enemy share it | no roll at the attack; each arrow hit rolls when it lands |
| Arrow Storm arrows (`ArrowStorm.fireArrow`) | one roll per arrow at fire, shared by every enemy it pierces | no roll at fire; each hit rolls when it lands |

**Decision**: for the arrows, `Projectile.damage` (fire option `damage`) becomes the damage before the crit roll,
`player.atk × multiplier` unrounded (doc comment says so). `RunScene.onProjectileHitEnemy` and `onProjectileHitBoss`
(the non-active path, after the shield check) roll `this.runRandom.streams.combat() < this.player.critRollChance` and
deal `skillHitDamage(projectile.damage, 1, isCrit, this.player.critDmg)`, the same formula as today's
`max(1, round(atk × multiplier × (crit ? critDmg : 1)))`; the damage number gets the dealt amount and the roll. The
`crit` fire option and the `Projectile.crit` field are removed (no reader is left; constitution VI), so the six
`crit: false` fire options in the actives and the Storm go too, and the dot look's default scale becomes 1 (no hero
projectile uses the dot look; arrows are drawn the same size whether they crit or not).

The bow and the staff draw from the run's combat stream (`RunScene.ts` ~765), as do the active skills (~2042); the
special skills (`SpecialSkillSystem`, `RunScene.ts` ~614–626) draw from the skills stream. The arrow hits in the scene
use the combat stream, so the bow's draws move from the attack to the hit on the same stream, and the Arrow Storm
arrows' draws move from the skills stream to the combat stream (both seeded and saved; recorded in the docs). The
special skills' area hits stay on the skills stream. Multi-target attacks draw once per target (FR-022 as revised).
`ArrowStorm` no longer reads its `random`, so the field and the constructor parameter are removed (the build has
`noUnusedLocals`), with its construction in `SpecialSkillSystem.ts` ~line 70. The crit reads the hero's chance and crit damage at the hit (spec FR-025).

**Alternatives considered**: rolling each arrow at fire and keeping one roll per arrow (rejected: a piercing arrow would
still crit every enemy it passes, which is what the user wants gone); storing a pre-rolled list per arrow (complex, no
gain).
