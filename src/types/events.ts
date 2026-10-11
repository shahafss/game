import type { SkillCard } from "@/types/skills"
import type { Item, WeaponType } from "@/types/item"
import type { CurrencyDelta } from "@/types/currency"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import type { CharacterStats } from "@/types/character"
import type { MidRunSnapshot } from "@/types/save"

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
 * Maps every bridge event name to its payload shape.
 * The payload never includes the event name itself — that lives in the key.
 */
export interface BridgeEventMap {
  "run:hp-changed": { hp: number; max: number }
  "run:xp-changed": { xp: number; needed: number; level: number }
  "run:wave-changed": { wave: number; isBossWave: boolean }
  "run:wave-break": { wave: number }
  "run:combat-stats": { fps: number; enemyCount: number; projectileCount: number }
  "run:enemy-killed": { x: number; y: number; xp: number }
  "run:levelup-offer": { cards: SkillCard[] }
  "run:levelup-applied": { cardKey: string }
  "run:paused": Record<string, never>
  "run:resumed": Record<string, never>
  /**
   * Emitted once when the run becomes active.
   * `isResume: true` means the player is continuing a saved run — HUD consumers
   * should skip their default-value resets so the pre-populated state (wave,
   * level, weapons) is preserved without a visual jump.
   */
  "run:started": { isResume?: boolean }
  /**
   * Emitted after run:started when resuming a saved run.
   * Carries the flat list of acquired skill cardKeys (duplicated for multi-level
   * picks, matching the getActiveUpgradesSnapshot() format) so the PauseOverlay
   * can rebuild its skill list without replaying individual levelup events.
   */
  "run:skills-restored": { cardKeys: ReadonlyArray<string> }
  "run:ended": {
    survivedWaves: number
    rewards: RunRewards
    victory: boolean
    stageId: StageId | null
  }
  "run:stats-changed": { stats: CharacterStats }
  "run:weapons-changed": {
    weapons: ReadonlyArray<{ weaponId: string; level: number; isMega: boolean }>
  }
  "run:skill-mega": { weaponId: string }
  "run:input-reset": Record<string, never>
  /**
   * Emitted by RunScene.saveHeartbeatSnapshot() after every save, carrying the
   * exact MidRunSnapshot that was handed to setActiveRun().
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
  "meta:chest-opened": { rewards: RunRewards }
  "meta:loot-granted": { items: Item[]; gold: number; diamonds: number }
  "meta:item-upgraded": { itemBaseId: string; newLevel: number; success: boolean }
  "meta:item-dismantled": { baseId: string; refunded: CurrencyDelta }
  "cmd:pause": Record<string, never>
  "cmd:resume": Record<string, never>
  "cmd:start-run": {
    stageId: StageId
    difficulty: Difficulty
    resumeSnapshot?: MidRunSnapshot
    equippedWeapon: EquippedWeaponInfo
  }
  "cmd:restart-run": Record<string, never>
  "cmd:return-to-lobby": Record<string, never>
  "cmd:end-run": Record<string, never>
  "cmd:select-levelup-card": { cardKey: string }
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
   * Makes SpecialSkillSystem.emitCooldownNow() emit one run:special-cooldown with the
   * current state, even while paused. Ignored while waiting for start. Changes no state.
   */
  "cmd:debug-emit-cooldown": Record<string, never>
}

export type BridgeEventKey = keyof BridgeEventMap
export type BridgeEventHandler<K extends BridgeEventKey> = (payload: BridgeEventMap[K]) => void
