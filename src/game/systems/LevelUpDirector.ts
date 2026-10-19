import type * as Phaser from "phaser"
import { nanoid } from "nanoid"
import { phaserBridge } from "@/game/PhaserBridge"
import { SKILL_CATALOG } from "@/data/skills.catalog"
import { toSkillCardId } from "@/types/ids"
import type { Player } from "@/game/entities/Player"
import type { SkillCard } from "@/types/skills"
import type { Rng } from "@/data/rng"
import type { WeaponRegistry } from "@/game/systems/CombatSystem"
import { PauseReasons } from "@/game/systems/PauseReasons"

/** XP required = XP_BASE × XP_GROWTH^(level-1)  (level 1 → 10 xp) */
const XP_BASE = 10
const XP_GROWTH = 1.2

/** Number of skill cards offered per level-up. */
const OFFER_COUNT = 3

/**
 * LevelUpDirector — owns the XP curve, the pause/resume handshake, and
 * the in-run skill progression system (M11 + M12).
 *
 * Flow:
 *   XpSystem.collectGem → addXp(n) → threshold met → triggerLevelUp()
 *   → pause reason "levelUp" + run:levelup-offer
 *   → Vue LevelUpModal → cmd:select-levelup-card
 *   → applySkill() → level++ → clears "levelUp" (the scene resumes only if no other pause
 *     reason is set) + run:levelup-applied
 *
 * Skill levelling (M11):
 *   pickedSkills tracks which cardKeys have been picked and at what level.
 *   pickCards() offers upgrades for already-picked multi-level skills.
 *   Weapons use `new-weapon` on first pick, then `weapon-upgrade` for Lvl 2-4.
 *   Reaching Lvl 4 on a weapon triggers a Mega Evolution:
 *   emits run:skill-mega + run:weapons-changed.
 */
export class LevelUpDirector {
  private readonly pauseReasons: PauseReasons
  private readonly player: Player
  private readonly weaponRegistry: WeaponRegistry
  private readonly random: Rng
  private readonly onBeforeResume: () => void
  private readonly onLevelUpTriggered?: () => void

  private xp = 0
  private level = 1
  private xpRequired: number
  private waitingForChoice = false
  /** cardKeys for the currently displayed offer; non-null while modal is open. */
  private pendingChoiceKeys: string[] | null = null

  /**
   * cardKey → current level (1..maxLevel) for all skills picked this run.
   */
  private readonly pickedSkills = new Map<string, number>()

  private readonly unsubCard: () => void

  constructor(
    scene: Phaser.Scene,
    player: Player,
    weaponRegistry: WeaponRegistry,
    random: Rng,
    onBeforeResume: () => void,
    initialState?: {
      level: number
      xp: number
      upgrades: ReadonlyArray<string>
      pendingChoiceKeys?: ReadonlyArray<string> | null
    },
    onLevelUpTriggered?: () => void,
    pauseReasons?: PauseReasons
  ) {
    this.pauseReasons = pauseReasons ?? new PauseReasons(scene)
    this.player = player
    this.weaponRegistry = weaponRegistry
    this.random = random
    this.onBeforeResume = onBeforeResume
    this.onLevelUpTriggered = onLevelUpTriggered

    if (initialState) {
      console.log(
        "[Persistence] Restoring Skills:",
        initialState.upgrades,
        `level=${initialState.level} xp=${initialState.xp}`
      )
      // Restore prior-run progression silently before the first UI emit.
      for (const key of initialState.upgrades) {
        this.applySkill(key, true)
      }
      this.level = initialState.level
      this.xp = initialState.xp
      this.xpRequired = this.calcRequired(initialState.level)
      // Restore a pending level-up offer so the modal re-appears on resume.
      if (initialState.pendingChoiceKeys && initialState.pendingChoiceKeys.length > 0) {
        this.pendingChoiceKeys = [...initialState.pendingChoiceKeys]
        this.waitingForChoice = true
      }
      // Broadcast restored weapon loadout so the HUD is accurate from frame 1.
      this.emitWeaponsChanged()
    } else {
      this.xpRequired = this.calcRequired(1)
    }

    this.unsubCard = phaserBridge.on("cmd:select-levelup-card", (event) => {
      this.onCardSelected(event.cardKey)
    })

    this.emitXpNow()
  }

  addXp(amount: number): void {
    if (this.waitingForChoice) return
    this.xp += amount
    if (this.xp >= this.xpRequired) {
      this.triggerLevelUp()
    } else {
      this.emitXpNow()
    }
  }

  /**
   * Grants XP through the normal `addXp` flow so the usual level-up offer and the
   * pending-choice guard apply. Backs the dev-only `cmd:debug-grant-xp` command.
   * With no amount it grants exactly the XP missing for the next level. Non-finite values and values <= 0 are ignored.
   */
  grantXp(amount?: number): void {
    const grantedAmount = amount ?? this.xpRequired - this.xp
    if (!Number.isFinite(grantedAmount) || grantedAmount <= 0) return
    this.addXp(grantedAmount)
  }

  getCurrentXp(): number {
    return this.xp
  }

  getCurrentLevel(): number {
    return this.level
  }

  /** Returns a flat ordered list of cardKeys picked this run (multi-level picks repeat the key). */
  getActiveUpgradesSnapshot(): string[] {
    const result: string[] = []
    for (const [key, count] of this.pickedSkills) {
      for (let i = 0; i < count; i++) {
        result.push(key)
      }
    }
    return result
  }

  /**
   * Silently re-applies a set of upgrades from a persisted snapshot without
   * triggering any bridge events or the level-up UI. Called on run resume.
   */
  restoreState(level: number, xp: number, upgrades: ReadonlyArray<string>): void {
    console.log("[Persistence] Restoring Skills:", upgrades, `level=${level} xp=${xp}`)
    this.pickedSkills.clear()
    for (const key of upgrades) {
      this.applySkill(key, true)
    }
    this.level = level
    this.xp = xp
    this.xpRequired = this.calcRequired(level)
  }

  /** Re-broadcasts current XP and active weapons to the HUD without changing any state. */
  forceEmitCurrentState(): void {
    this.emitXpNow()
    this.emitWeaponsChanged()
  }

  getPendingChoiceKeys(): string[] | null {
    return this.pendingChoiceKeys
  }

  /**
   * Re-shows the level-up offer that was active when the run was saved.
   * Called from syncHudState() on the first update tick after a resume so
   * Vue components are mounted before the modal fires.
   * No-op when no pending offer exists.
   */
  restoreOffer(): void {
    if (!this.pendingChoiceKeys || this.pendingChoiceKeys.length === 0) return

    const cards: SkillCard[] = []
    for (const cardKey of this.pendingChoiceKeys) {
      const card = this.buildCard(cardKey)
      if (card) cards.push(card)
    }

    if (cards.length === 0) {
      // Keys from old save are no longer valid — discard and let run continue.
      this.pendingChoiceKeys = null
      this.waitingForChoice = false
      return
    }

    this.pauseReasons.set("levelUp")
    phaserBridge.emit("run:levelup-offer", { cards })
  }

  destroy(): void {
    this.unsubCard()
  }

  // ─── private ────────────────────────────────────────────────────────────────

  private triggerLevelUp(): void {
    this.waitingForChoice = true
    this.xp = this.xpRequired - 1
    this.emitXpNow()

    const cards = this.pickCards(OFFER_COUNT)
    this.pendingChoiceKeys = cards.map((c) => c.cardKey)
    // Save a snapshot while the scene is still running so the pending offer
    // is persisted atomically with the correct game state.
    this.onLevelUpTriggered?.()

    this.pauseReasons.set("levelUp")
    phaserBridge.emit("run:levelup-offer", { cards })
  }

  private onCardSelected(cardKey: string): void {
    if (!this.waitingForChoice) return

    this.applySkill(cardKey)
    this.pendingChoiceKeys = null

    this.level++
    this.xp = 0
    this.xpRequired = this.calcRequired(this.level)
    this.waitingForChoice = false

    phaserBridge.emit("run:stats-changed", {
      stats: {
        atk: this.player.atk,
        hp: this.player.maxHp,
        def: this.player.def,
        moveSpeed: this.player.moveSpeed,
        attackSpeed: this.player.attackSpeed,
        critChance: this.player.critChance,
        critDmg: this.player.critDmg,
        pickupRadius: this.player.pickupRadius,
      },
    })

    phaserBridge.emit("run:levelup-applied", { cardKey })
    this.emitXpNow()
    this.onBeforeResume()
    this.pauseReasons.clear("levelUp")
  }

  private applySkill(cardKey: string, silent = false): void {
    const def = SKILL_CATALOG.find((c) => c.cardKey === cardKey)
    if (!def) return

    const currentLevel = this.pickedSkills.get(cardKey) ?? 0
    const nextLevel = currentLevel + 1
    this.pickedSkills.set(cardKey, nextLevel)

    const isWeaponCard = def.effect.kind === "new-weapon" || def.effect.kind === "weapon-upgrade"

    if (isWeaponCard) {
      const weaponId =
        def.effect.kind === "new-weapon"
          ? def.effect.weaponId
          : def.effect.kind === "weapon-upgrade"
            ? def.effect.weaponId
            : ""

      if (nextLevel === 1) {
        // First pick — register the weapon
        this.weaponRegistry.registerWeapon(weaponId)
      } else {
        // Upgrade — level it up in the combat system
        this.weaponRegistry.upgradeWeapon(weaponId)

        if (nextLevel === def.maxLevel && !silent) {
          phaserBridge.emit("run:skill-mega", { weaponId })
        }
      }

      if (!silent) {
        this.emitWeaponsChanged()
      }
      return
    }

    // Stat-based effects — apply each time the card is picked (stacking)
    switch (def.effect.kind) {
      case "stat-bonus":
        this.player.addRunBonus(def.effect.bonuses)
        break
      case "stat-multiplier":
        this.player.addRunMultiplier(def.effect.multipliers)
        break
      default:
        break
    }
  }

  /**
   * Emit the current active-weapons list to the HUD.
   * The basic attack lives in BasicAttackSystem now and is intentionally
   * absent from this list — only skill-card-acquired weapons appear.
   */
  private emitWeaponsChanged(): void {
    const weapons: Array<{ weaponId: string; level: number; isMega: boolean }> = []
    for (const [weaponId, level] of this.weaponRegistry.getActiveWeapons()) {
      const def = SKILL_CATALOG.find(
        (c) =>
          (c.effect.kind === "new-weapon" || c.effect.kind === "weapon-upgrade") &&
          "weaponId" in c.effect &&
          c.effect.weaponId === weaponId
      )
      const isMega = !!def && level >= def.maxLevel
      weapons.push({ weaponId, level, isMega })
    }
    phaserBridge.emit("run:weapons-changed", { weapons })
  }

  /**
   * Builds a SkillCard for a given cardKey at the next level determined by
   * the current pickedSkills map. Used by both pickCards() and restoreOffer().
   */
  private buildCard(cardKey: string): SkillCard | null {
    const def = SKILL_CATALOG.find((c) => c.cardKey === cardKey)
    if (!def) return null

    const currentLevel = this.pickedSkills.get(cardKey) ?? 0
    const nextLevel = currentLevel + 1
    const isMega = nextLevel === def.maxLevel && nextLevel === 4

    let title = def.title
    const description =
      def.levelDescriptions[nextLevel - 1] ??
      def.levelDescriptions[def.levelDescriptions.length - 1] ??
      def.description
    let effect = def.effect

    if (def.effect.kind === "new-weapon" && nextLevel > 1) {
      effect = {
        kind: "weapon-upgrade",
        weaponId: def.effect.weaponId,
        nextLevel,
      }
      title = isMega ? `✦ MEGA — ${def.title}` : `${def.title} Lv.${nextLevel}`
    } else if (nextLevel > 1 && def.effect.kind !== "new-weapon") {
      title = `${def.title} Lv.${nextLevel}`
    }

    return {
      id: toSkillCardId(nanoid(8)),
      cardKey: def.cardKey,
      title,
      description,
      rarity: isMega ? "legendary" : def.rarity,
      effect,
      weight: def.weight,
      level: nextLevel,
      maxLevel: def.maxLevel,
      isMega,
    }
  }

  /**
   * Weighted-random sampling without replacement from the eligible skill pool.
   *
   * Eligibility rules:
   *   - Skills already at maxLevel are excluded.
   *   - Weapons offer an upgraded title/description when currentLevel > 0.
   *   - Stat-boost skills reuse the same effect at each level pick (stacking).
   */
  private pickCards(count: number): SkillCard[] {
    // Build eligible pool
    const eligibleDefs = SKILL_CATALOG.filter((def) => {
      const currentLevel = this.pickedSkills.get(def.cardKey) ?? 0
      return currentLevel < def.maxLevel
    })

    const result: SkillCard[] = []
    const pool = [...eligibleDefs]

    for (let i = 0; i < count && pool.length > 0; i++) {
      const totalWeight = pool.reduce((sum, c) => sum + c.weight, 0)
      let roll = this.random() * totalWeight

      for (let j = 0; j < pool.length; j++) {
        roll -= pool[j].weight
        if (roll <= 0) {
          const def = pool.splice(j, 1)[0]
          const card = this.buildCard(def.cardKey)
          if (card) result.push(card)
          break
        }
      }
    }

    return result
  }

  private calcRequired(level: number): number {
    return Math.round(XP_BASE * Math.pow(XP_GROWTH, level - 1))
  }

  private emitXpNow(): void {
    phaserBridge.emit("run:xp-changed", {
      xp: this.xp,
      needed: this.xpRequired,
      level: this.level,
    })
  }
}
