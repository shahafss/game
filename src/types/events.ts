import type { RunBuild, SkillCard } from "@/types/skills"
import type { EquipSlot, Item, WeaponType } from "@/types/item"
import type { CurrencyDelta } from "@/types/currency"
import type { ItemId, StageId } from "@/types/ids"
import type { ClockDisplay, DebugSpeed, Difficulty } from "@/types/stages"
import type { CharacterStats, RunEffects } from "@/types/character"
import type { MaterialCounts, MaterialId } from "@/types/material"
import type { GroundDropArt } from "@/types/itemArt"
import type { MidRunSnapshot } from "@/types/save"
import type { DevClaimDebugItemRequest, RunClaim, RunEndOutcome } from "@/types/api"
import type { RegularArchetype } from "@/data/enemies.config"

/**
 * Resolved equipped-weapon snapshot piped through cmd:start-run.
 * Vue computes this from the active hero's equipped slot + the per-type
 * defaults in basicAttack.config; Phaser reads it to seed BasicAttackSystem.
 */
export interface EquippedWeaponInfo {
  weaponType: WeaponType
  /** Flat base damage from the equipped weapon's baseStats.atk (0 when none). */
  damage: number
  /** Base cooldown in ms (per-weapon-type default — modulated by player.attackSpeed at runtime). */
  cooldown: number
  /** Attack range in pixels (per-weapon-type default). */
  range: number
}

export interface RunRewards {
  currency: CurrencyDelta
  items: Item[]
  xp: number
}

/**
 * Hero data Phaser needs (Constitution I: Phaser never reads useGameState). A run's loadout rides
 * cmd:start-run (feature 038); cmd:sync-loadout carries the lobby's copy for the idle scene.
 */
export interface HeroLoadout {
  heroId: string
  stats: CharacterStats
  inventory: readonly Item[]
  equipped: Partial<Record<EquipSlot, ItemId>>
  /** What the equipped items' options do in the run (feature 011); `stats` already has the rest. */
  effects: RunEffects
}

/**
 * Maps every bridge event name to its payload shape.
 * The payload never includes the event name itself — that lives in the key.
 */
export interface BridgeEventMap {
  "run:hp-changed": { hp: number; max: number }
  "run:xp-changed": { xp: number; needed: number; level: number }
  /** Whole-second stage time or display phase changed (feature 015, at most 1 Hz + phase edges). */
  "run:stage-clock": {
    /** Floored to whole seconds. */
    stageTimeMs: number
    display: ClockDisplay
    /** The coming boss during playing and bossWarning (1..3), the current one in bossFight. */
    bossIndex: number
  }
  /**
   * Kills and counted kill gold of the run; at most every 100 ms, and only when a value changed.
   * Kill gold counts when its coin pile reaches the hero, not at the kill (feature 037 Revision 2).
   */
  "run:run-counters": { kills: number; killGold: number }
  "run:combat-stats": { fps: number; enemyCount: number; projectileCount: number }
  /**
   * DEV only (feature 015 T041): rolling frame timings in ms and enemy counts for the dev Performance
   * overlay, at most every 250 ms. Never emitted in a production build.
   */
  "run:dev-timings": {
    separationMs: number
    enemyLoopMs: number
    physicsMs: number
    frameMs: number
    holdingEnemies: number
  }
  /**
   * DEV only (feature 016 T025, FR-029): combat numbers for the dev Performance overlay, at most once a
   * second of real time and only while the run is active. Never emitted in a production build.
   */
  "run:dev-combat": {
    /** Mean ms from an enemy's first hit to its death, by type, over the kills of the last 60 s of stage time. Types with no kill are absent. */
    ttkMsByType: Partial<Record<RegularArchetype | "splitterCopy" | "elite", number>>
    /** Kills in the last 60 s of stage time. */
    killsPerMinute: number
    /** Damage after Defense, passed to Player.takeDamage in the last 60 s of stage time. */
    damageTakenPerMinute: number
    boltsAlive: number
  }
  "run:enemy-killed": { x: number; y: number; xp: number }
  /** Feature 030: `build` is the run build before the pick (a fresh object per emit). */
  "run:levelup-offer": { cards: SkillCard[]; build: RunBuild }
  "run:levelup-applied": { cardKey: string }
  /**
   * Feature 028: a boss skill chest was opened; the upgrades it applied, each at its new level.
   * Feature 030: `build` is the run build after the chest's upgrades were applied.
   */
  "run:skill-chest-opened": { upgrades: SkillCard[]; build: RunBuild }
  "run:paused": Record<string, never>
  /**
   * Ground tooltip (feature 025, contracts/bridge-events.md). `x`, `y` are the drop's centre in CSS
   * px from the game canvas's top-left. `moved` reuses one payload object: read it synchronously.
   */
  "run:ground-tooltip-opened": { art: GroundDropArt; x: number; y: number }
  "run:ground-tooltip-moved": { x: number; y: number }
  "run:ground-tooltip-closed": Record<string, never>
  "run:resumed": Record<string, never>
  /**
   * Emitted once when the run becomes active.
   * `isResume: true` means the player is continuing a saved run — HUD consumers
   * should skip their default-value resets so the pre-populated state (stage time,
   * level, weapons) is preserved without a visual jump.
   * `stageNumber` is the stage of the run being played (a resumed run may differ from the lobby's
   * selected stage), so the dev controls can compute the right jump targets.
   */
  "run:started": { isResume?: boolean; stageNumber?: number }
  /**
   * Emitted after run:started when resuming a saved run.
   * Carries the flat list of acquired skill cardKeys (duplicated for multi-level
   * picks, matching the getActiveUpgradesSnapshot() format) so the PauseOverlay
   * can rebuild its skill list without replaying individual levelup events.
   */
  "run:skills-restored": { cardKeys: ReadonlyArray<string> }
  /**
   * Whether the touch joystick may steer (feature 033). `enabled` is true while the scene has a
   * live run (started, not ended) and no pause reason is set (player, level-up, skill chest,
   * connection). Emitted right after `run:started` (when not paused), on every pause transition
   * during a live run, and with `false` before `run:ended` and on scene shutdown.
   * Never per frame. The same value may arrive twice; treat it as a level, not a toggle.
   */
  "run:joystick-enabled": { enabled: boolean }
  /**
   * The run is over. `outcome` says why (feature 033): `death` (hero HP 0), `victory` (last boss
   * collected) or `surrender` (the pause menu's confirmed Surrender, `cmd:end-run`).
   */
  "run:ended": {
    stageTimeMs: number
    bossesKilled: number
    /** Display only. */
    kills: number
    rewards: RunRewards
    outcome: RunEndOutcome
    stageId: StageId | null
    /**
     * Gold from enemy kills this run (incl. a resumed snapshot's collectedGold). Applied by Vue
     * at run end; chest and drop gold were already granted mid-run via run:loot-collected, so
     * rewards.currency.gold is display-only. Only counted kill gold: piles that reached the hero
     * (a victory also counts the rest); at a death or surrender, piles on the ground or flying and
     * the gold of kills since the last pile are not counted (feature 037 Revision 2, FR-024).
     */
    killGold: number
    /**
     * How long after this event the result screen may appear (feature 017, FR-029, research R13 and
     * R19.11): DEATH_SCREEN_DELAY_MS when the hero died, so the Died animation (500 ms, then the
     * end pose) is seen; 0 for victory and for quitting, which show the screen at once. The result
     * itself is fixed and reported now either way.
     */
    deathAnimMs: number
  }
  "run:stats-changed": { stats: CharacterStats }
  /**
   * An active skill reached level 5 (its Mega form). A Mega reached through a level-up card is
   * emitted at the pick. A Mega reached through a skill chest is emitted when the chest screen
   * closes (`cmd:close-skill-chest`), one event per skill in the order reached (feature 032); a run
   * that ends with the chest open never emits it.
   */
  "run:skill-mega": { weaponId: string }
  "run:input-reset": Record<string, never>
  /**
   * Emitted by RunScene.saveHeartbeatSnapshot() on every mid-run save, carrying the
   * MidRunSnapshot that useRunSync keeps in the run record and in `state.activeRun`.
   */
  "run:heartbeat": { snapshot: MidRunSnapshot }
  /**
   * Special skill cooldown progress, emitted by SpecialSkillSystem: on activation
   * (remainingMs === cooldownMs), at most every 100 ms while cooling, once when it
   * reaches 0, and on cmd:debug-emit-cooldown. The start-of-run emit (remainingMs 0) is
   * triggered by RunScene.beginRun() via specialSkills.emitCooldownNow(), right after
   * run:started. No progress events are emitted during the Mage Void Blink hold (the
   * cooldown stays full) or while paused, except on request via cmd:debug-emit-cooldown.
   * Invariants: 0 <= remainingMs <= cooldownMs and cooldownMs > 0.
   */
  "run:special-cooldown": { remainingMs: number; cooldownMs: number }
  /**
   * Loot just collected mid-run (a ground drop or a chest piece picked up, or a victory
   * force-credit).
   * `claims` names what the server must be asked to grant: one claim per gear, stone, Purity
   * Stone or scroll drop, and one per chest piece. A chest opening emits nothing; a chest piece
   * pickup emits one claim with its `piece` and its content (feature 037): the item in `items`,
   * the material in `materials`, or the amount in `gold` or `diamonds`. `items` is the display
   * copy of the collected items. `snapshot` is taken AFTER the scene applied this collection, so
   * `snapshot.collectedLoot` includes it and `snapshot.loot` no longer holds the collected drop.
   * `debugItems` is set only in DEV, for debug-spawned loot. `direct` (feature 037) is set only
   * when the game credited loot that had no room on the ground (a kill drop or a chest piece on a
   * full ground): credited without a ground pickup, so Vue names it with a pickup line. Never set by
   * a ground pickup or the victory force-credit.
   * Invariants: (I1) the Vue sync applies the grant and stores `snapshot` as the active run in one
   * synchronous handler, so the in-memory copy never shows the grant without the run that counts
   * it; (I2) every claim is reported once, with the content it names; (I3) never emitted before
   * run:started or after run:ended for the same run.
   */
  "run:loot-collected": {
    claims: RunClaim[]
    items: Item[]
    gold: number
    diamonds: number
    /** Scrolls (by rank) and stones just collected (feature 012); set only when not empty. */
    materials?: MaterialCounts
    snapshot: MidRunSnapshot
    debugItems?: DevClaimDebugItemRequest[]
    /** Credited without a ground pickup because the ground was full (feature 037). */
    direct?: true
  }
  "cmd:pause": Record<string, never>
  "cmd:resume": Record<string, never>
  /** The run lost its connection: pause until `cmd:connection-restored` (RunScene pause reason). */
  "cmd:connection-lost": Record<string, never>
  /** The connection is back: lift the connection pause; other pause reasons stay. */
  "cmd:connection-restored": Record<string, never>
  "cmd:start-run": {
    stageId: StageId
    difficulty: Difficulty
    /** The run's seed (32 hex characters). Every random draw that affects the result comes from it. */
    seed: string
    /** Share of the material drops the run keeps (feature 012, research R17). Missing: 1. */
    materialFactor?: number
    resumeSnapshot?: MidRunSnapshot
    equippedWeapon: EquippedWeaponInfo
    /**
     * Feature 038: the loadout the run plays with: the server's start answer, or the one saved with
     * the run.
     */
    loadout: HeroLoadout
  }
  "cmd:sync-loadout": HeroLoadout
  "cmd:return-to-lobby": Record<string, never>
  /** Sent only by the pause menu's confirmed Surrender; ends the run as `surrender`. */
  "cmd:end-run": Record<string, never>
  "cmd:select-levelup-card": { cardKey: string }
  /** Feature 028: the player closed the skill chest screen. */
  "cmd:close-skill-chest": Record<string, never>
  "cmd:apply-joystick": { x: number; y: number }
  "cmd:use-special-skill": Record<string, never>
  /**
   * Dev builds only: registered by RunScene.wireCommands() under import.meta.env.DEV.
   * Grants XP through LevelUpDirector.grantXp(): amount omitted grants exactly the XP
   * missing for the next level. A given amount must be finite and > 0 and acts like
   * collecting that much XP; non-finite, zero and negative amounts are ignored. Also ignored
   * while waiting for start, after the run ended, while paused, or during a pending level-up.
   */
  "cmd:debug-grant-xp": { amount?: number }
  /**
   * Dev builds only: registered by RunScene.wireCommands() under import.meta.env.DEV.
   * Spawns a gear drop (the given `item`, or the run's next regular drop), the run's next stone or
   * Purity drop (`kind` "stone" or "purity", feature 011) or a closed chest at the hero position plus
   * (dx, dy), with no random scatter. The kind `material` (feature 025, the dev loot showcase)
   * spawns a display-only drop of `material` (a stone or a scroll of a rank): picked up with the
   * flash, never reported or granted, and it advances no drop counter. Ignored while waiting for
   * start, after the run ended, or while paused.
   */
  "cmd:debug-spawn-loot": {
    kind: "gear" | "chest" | "stone" | "purity" | "scroll" | "material"
    dx: number
    dy: number
    item?: Item
    /** Only for the kind `material`. */
    material?: MaterialId
  }
  /**
   * Dev builds only: registered by RunScene.wireCommands() under import.meta.env.DEV.
   * Releases every enemy and boss, then runs the same path as SpawnDirector's onVictory.
   * Ignored while waiting for start, after the run ended, or while paused.
   */
  "cmd:debug-trigger-victory": Record<string, never>
  /**
   * Dev builds only: registered by RunScene.wireCommands() under import.meta.env.DEV.
   * The hero takes no damage (touch, axe swing or boss contact) for the rest of this scene
   * instance; a resumed run starts vulnerable again.
   */
  "cmd:debug-invulnerable": Record<string, never>
  /**
   * Dev builds only: registered by RunScene.wireCommands() under import.meta.env.DEV. Sets the
   * hero's HP to 0 so the death flow runs (feature 017; E2E, dev panel). Ignored before the run
   * starts or after it ended.
   */
  "cmd:debug-kill-hero": Record<string, never>
  /**
   * Dev builds only: jumps the stage clock to `stageTimeMs` (feature 015, research R14). A real
   * boss kill count is not changed by a jump.
   */
  "cmd:debug-jump-to-time": { stageTimeMs: number }
  /**
   * Dev builds only: runs the simulation at `speed` times normal (feature 015, FR-047a). Starts
   * at 1 on every run and is not saved.
   */
  "cmd:debug-set-speed": { speed: DebugSpeed }
  /** Dev builds only: spawns `count` regular enemies around the hero (stress test, FR-028). */
  "cmd:debug-spawn-crowd": { count: number }
  /**
   * Dev builds only (feature 016 T025, FR-027): spawns `count` enemies of `archetype` at edge spawn
   * points with the current stage-time stats, as many as fit. Registered by
   * RunScene.wireCommands() under import.meta.env.DEV.
   */
  "cmd:debug-spawn-type": { archetype: RegularArchetype | "splitterCopy"; count: 1 | 10 | 50 }
  /**
   * Dev builds only (feature 016 T025, FR-028): forces every stream draw and every rush, ring and
   * swarm event slot to `archetype`; null clears it. Counts are unchanged. Registered by
   * RunScene.wireCommands() under import.meta.env.DEV.
   */
  "cmd:debug-feature-override": { archetype: RegularArchetype | null }
  /**
   * Dev builds only: registered by RunScene.wireCommands() under import.meta.env.DEV.
   * Makes SpecialSkillSystem.emitCooldownNow() emit one run:special-cooldown with the
   * current state, even while paused. Ignored while waiting for start. Changes no state.
   */
  "cmd:debug-emit-cooldown": Record<string, never>
  /**
   * Dev builds only (feature 021 T019): shows or hides the outlines of the blocking obstacle
   * shapes, for tuning them by eye. Registered by RunScene.wireCommands() under
   * import.meta.env.DEV; changes no run state.
   */
  "cmd:debug-obstacle-outlines": { visible: boolean }
}

export type BridgeEventKey = keyof BridgeEventMap
export type BridgeEventHandler<K extends BridgeEventKey> = (payload: BridgeEventMap[K]) => void
