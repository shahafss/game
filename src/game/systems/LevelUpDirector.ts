import type * as Phaser from "phaser"
import { nanoid } from "nanoid"
import { phaserBridge } from "@/game/PhaserBridge"
import { MAX_SKILL_LEVEL, getSkillDefinitionByKey, isBasicCardId } from "@/data/skills.catalog"
import { FALLBACK_HEAL_SHARE } from "@/data/fallbackCards.config"
import { cardLevelOf, nextCardFor, rollChestUpgrades, rollOffer } from "@/data/skillOffers.rules"
import type { RunSkillLevels } from "@/data/skillOffers.rules"
import { carriedXp, isLevelUpDue, runXpRequired } from "@/data/runLevel.rules"
import { activeCooldownFactor } from "@/data/runStats.rules"
import { toSkillCardId } from "@/types/ids"
import type { Player } from "@/game/entities/Player"
import type {
  BasicCardId,
  RunBuild,
  RunBuildSlot,
  SkillCard,
  SkillEffect,
} from "@/types/skills"
import type { Rng } from "@/data/rng"
import type { ActiveSkillRegistry } from "@/game/systems/ActiveSkillSystem"
import { PauseReasons } from "@/game/systems/PauseReasons"

/**
 * LevelUpDirector — owns the run level curve, the pause/resume handshake, and the in-run skill
 * progression (features M11/M12, reworked in feature 028).
 *
 * Flow:
 *   XpSystem.collectGem → addXp(n) → threshold met → triggerLevelUp()
 *   → pause reason "levelUp" + run:levelup-offer (cards from `rollOffer`)
 *   → Vue LevelUpModal → cmd:select-levelup-card
 *   → applyPick() → xp = carriedXp(xp, need) → level++ → run:levelup-applied
 *   → the carried XP fills the next level too ? the next offer at once ("levelUp" stays set)
 *     : clears "levelUp" (the scene resumes only if no other pause reason is set)
 *
 * XP carry-over (feature 036, FR-006–FR-008; research R6): `xp` is the XP collected toward the
 * current level and may exceed its need. XP collected while an offer waits or the chest screen is
 * open is added too; the level-up it makes due follows the pick or the close. A pick spends
 * exactly the level's need, so no XP is ever lost (SC-003).
 *
 * Skills (feature 028): `pickedSkills` holds the level (1..5) of every owned active and passive;
 * `runLevels` is its read-only copy, rebuilt only when a level changes. Actives go to the
 * registry; passives go to `player.setRunPassives(runLevels)` (the player recomputes from its
 * permanent stats, so the order of the picks never matters). A fallback card heals or grants
 * gold and changes no skill. Every pick, fallbacks included, advances the run level.
 *
 * Skill chest (feature 028, research R9): `openSkillChest()` applies 3 upgrades of owned skills
 * at once (no XP, no run level change), saves a snapshot, pauses with reason "skillChest" and
 * emits `run:skill-chest-opened`; `cmd:close-skill-chest` resumes. XP collected while it is open
 * counts and waits for the close: if it makes a level-up due, the close opens the offer instead of
 * resuming (feature 036). A Mega the chest reaches is held and announced (`run:skill-mega`) when
 * the chest screen closes (feature 032, research R4), so its flash is not hidden behind the chest
 * screen.
 *
 * Basic-attack card (feature 040, research R2/R7): the run's card (`basicCardKey`, from the
 * hero and its weapon; null for fists) is offered and chest-upgraded like an active, but nothing
 * is added to the registry: the basic attack reads `basicCardLevel` itself. Its level 1 is the
 * plain attack and is not stored (no slot, no snapshot entry); each pick raises it by one, so the
 * snapshot lists it once per pick and a replay starts from 1. Another hero's card is never
 * applied, replayed or restored in an offer.
 */
export class LevelUpDirector {
  private readonly pauseReasons: PauseReasons
  private readonly player: Player
  private readonly registry: ActiveSkillRegistry
  private readonly random: Rng
  private readonly xpScale: number
  private readonly onGoldGranted: () => void
  private readonly onHealed: () => void
  private readonly onBeforeResume: () => void
  /** Snapshot hook: called when a level-up offer is built and when a skill chest applies its upgrades. */
  private readonly onLevelUpTriggered?: () => void

  private xp = 0
  private level = 1
  private xpRequired: number
  private waitingForChoice = false
  /** True from `openSkillChest()` until the player closes the chest screen. */
  private chestScreenOpen = false
  /** Skill ids of the Megas the open chest reached, in the order reached; emitted on close. */
  private pendingChestMegas: string[] = []
  /** True only while `openSkillChest()` applies its upgrades: a Mega is held, not emitted. */
  private collectingChestMegas = false
  /** cardKeys for the currently displayed offer; non-null while modal is open. */
  private pendingChoiceKeys: string[] | null = null

  /**
   * cardKey to level for the skills owned this run, in first-pick order: 1..5 for actives and
   * passives, 2..5 for the basic-attack card (absent = its free level 1).
   */
  private readonly pickedSkills = new Map<string, number>()
  /** Read-only copy of `pickedSkills`; replaced (never mutated) when a level changes. */
  private runLevels: RunSkillLevels = {}
  private cachedCooldownFactor = 1
  /** The run's basic-attack card (feature 040); null when the hero fights with its fists. */
  private readonly basicCardKey: BasicCardId | null

  private readonly unsubCard: () => void
  private readonly unsubCloseChest: () => void

  constructor(
    scene: Phaser.Scene,
    player: Player,
    registry: ActiveSkillRegistry,
    random: Rng,
    /** The stage's XP scale (`stageXpScale`): 1 on stage 1 normal. */
    xpScale: number,
    /** Called once for a `fallback_gold` pick; RunScene adds the gold. */
    onGoldGranted: () => void,
    /** Called when a `fallback_heal` pick changed the hero's HP, so RunScene refreshes the HP bar. */
    onHealed: () => void,
    onBeforeResume: () => void,
    initialState?: {
      level: number
      xp: number
      upgrades: ReadonlyArray<string>
      pendingChoiceKeys?: ReadonlyArray<string> | null
    },
    onLevelUpTriggered?: () => void,
    pauseReasons?: PauseReasons,
    /** Feature 040: the run's basic-attack card (`runBasicCardKey`); absent or null: none. */
    options?: { basicCardKey?: BasicCardId | null }
  ) {
    this.pauseReasons = pauseReasons ?? new PauseReasons(scene)
    // Set before the replay below, which skips any other basic card.
    this.basicCardKey = options?.basicCardKey ?? null
    this.player = player
    this.registry = registry
    this.random = random
    this.xpScale = xpScale
    this.onGoldGranted = onGoldGranted
    this.onHealed = onHealed
    this.onBeforeResume = onBeforeResume
    this.onLevelUpTriggered = onLevelUpTriggered

    if (initialState) {
      console.log(
        "[Persistence] Restoring Skills:",
        initialState.upgrades,
        `level=${initialState.level} xp=${initialState.xp}`
      )
      // Restore prior-run progression silently before the first UI emit.
      this.replayUpgrades(initialState.upgrades)
      this.level = initialState.level
      this.xp = initialState.xp
      this.xpRequired = runXpRequired(initialState.level, xpScale)
      // Restore a pending level-up offer so the modal re-appears on resume. An offer with a key
      // that no longer exists (an old save) is dropped whole (research R14).
      const pending = initialState.pendingChoiceKeys
      if (pending && pending.length > 0 && pending.every((key) => this.isOfferKey(key))) {
        this.pendingChoiceKeys = [...pending]
        this.waitingForChoice = true
      }
      // Broadcast the restored stats so the HUD is accurate from frame 1.
      this.emitStatsChanged()
    } else {
      this.xpRequired = runXpRequired(1, xpScale)
    }

    this.unsubCard = phaserBridge.on("cmd:select-levelup-card", (event) => {
      this.onCardSelected(event.cardKey)
    })

    this.unsubCloseChest = phaserBridge.on("cmd:close-skill-chest", () => {
      this.onChestClosed()
    })

    this.emitXpNow()
  }

  /** True while a level-up offer waits for the player's pick. */
  get isWaitingForChoice(): boolean {
    return this.waitingForChoice
  }

  /** False while a level-up offer waits or the chest screen is open (FR-022). */
  get canOpenSkillChest(): boolean {
    return !this.waitingForChoice && !this.chestScreenOpen
  }

  /** The factor the active skill cooldowns are multiplied by; cached, no allocation per read. */
  get cooldownFactor(): number {
    return this.cachedCooldownFactor
  }

  /**
   * The basic-attack card's level (feature 040): 1 until it is picked (and always 1 in a run
   * without a card), then 2..5. Read by the basic attack on every attack; allocates nothing.
   */
  get basicCardLevel(): number {
    if (this.basicCardKey === null) return 1
    return this.pickedSkills.get(this.basicCardKey) ?? 1
  }

  /** The owned skill levels. The same object is returned until a level changes. */
  getRunSkillLevels(): RunSkillLevels {
    return this.runLevels
  }

  /**
   * Adds collected XP. It always counts (feature 036, FR-007): while an offer waits or the chest
   * screen is open it is only added, and the level-up it makes due follows the pick or the close.
   */
  addXp(amount: number): void {
    this.xp += amount
    if (!this.waitingForChoice && !this.chestScreenOpen && isLevelUpDue(this.xp, this.xpRequired)) {
      this.triggerLevelUp()
    } else {
      this.emitXpNow()
    }
  }

  /**
   * Grants XP through the normal `addXp` flow so the usual level-up offer applies: while an offer
   * waits the XP is added and the next offer follows the pick. Backs the dev-only
   * `cmd:debug-grant-xp` command. With no amount it grants exactly the XP missing for the next
   * level (nothing when a level-up is already due). Non-finite values and values <= 0 are ignored.
   */
  grantXp(amount?: number): void {
    const grantedAmount = amount ?? Math.max(0, this.xpRequired - this.xp)
    if (!Number.isFinite(grantedAmount) || grantedAmount <= 0) return
    this.addXp(grantedAmount)
  }

  getCurrentXp(): number {
    return this.xp
  }

  getCurrentLevel(): number {
    return this.level
  }

  /**
   * Returns a flat ordered list of cardKeys picked this run: a key once per pick, so a skill at
   * level n appears n times and the basic-attack card (free level 1) n - 1 times.
   */
  getActiveUpgradesSnapshot(): string[] {
    const result: string[] = []
    for (const [key, level] of this.pickedSkills) {
      const picks = isBasicCardId(key) ? level - 1 : level
      for (let i = 0; i < picks; i++) {
        result.push(key)
      }
    }
    return result
  }

  /** Re-broadcasts current XP to the HUD without changing any state. */
  forceEmitCurrentState(): void {
    this.emitXpNow()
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
    phaserBridge.emit("run:levelup-offer", { cards, build: this.buildSnapshot() })
  }

  /**
   * Applies the 3 upgrades of a boss skill chest (research R9). The caller freed the chest first
   * (plan review C1), so the snapshot taken here never lists it. Each upgrade is applied like a
   * pick, without a run level change; a missing place gets a fallback reward. The cards are built
   * before each apply, so they show the level the skill reaches.
   */
  openSkillChest(): void {
    if (!this.canOpenSkillChest) return
    this.chestScreenOpen = true

    const upgrades: SkillCard[] = []
    this.collectingChestMegas = true
    for (const cardKey of rollChestUpgrades(this.runLevels, this.random, this.basicCardKey)) {
      const card = this.buildCard(cardKey)
      if (card) upgrades.push(card)
      this.applyPick(cardKey)
      phaserBridge.emit("run:levelup-applied", { cardKey })
    }
    this.collectingChestMegas = false

    // The upgrades are in activeUpgrades and the chest is off the ground: a resume cannot lose
    // them or apply them twice.
    this.onLevelUpTriggered?.()

    this.pauseReasons.set("skillChest")
    phaserBridge.emit("run:skill-chest-opened", { upgrades, build: this.buildSnapshot() })
  }

  destroy(): void {
    this.unsubCard()
    this.unsubCloseChest()
    // A run that ends with the chest open never announces its held Megas.
    this.pendingChestMegas = []
  }

  // ─── private ────────────────────────────────────────────────────────────────

  /**
   * Opens a level-up offer. The XP is left as it is (feature 036): the part above the need is
   * carried over at the pick.
   */
  private triggerLevelUp(): void {
    this.waitingForChoice = true
    this.emitXpNow()

    const cards: SkillCard[] = []
    for (const cardKey of rollOffer(this.runLevels, this.random, this.basicCardKey)) {
      const card = this.buildCard(cardKey)
      if (card) cards.push(card)
    }
    this.pendingChoiceKeys = cards.map((c) => c.cardKey)
    // Save a snapshot with the pending offer and the XP (carried XP included, FR-009). The first
    // offer is saved while the scene is still running; a chained offer or one opened by the chest
    // close is saved while the scene stays paused (the save does not need a running scene).
    this.onLevelUpTriggered?.()

    this.pauseReasons.set("levelUp")
    phaserBridge.emit("run:levelup-offer", { cards, build: this.buildSnapshot() })
  }

  private onCardSelected(cardKey: string): void {
    if (!this.waitingForChoice) return
    // Only a card of the shown offer counts (a stale or forged key is ignored).
    if (!this.pendingChoiceKeys || !this.pendingChoiceKeys.includes(cardKey)) return

    this.applyPick(cardKey)
    this.pendingChoiceKeys = null

    // Feature 036 (FR-006): the level spends exactly its need; the XP above it is carried over.
    this.xp = carriedXp(this.xp, this.xpRequired)
    this.level++
    this.xpRequired = runXpRequired(this.level, this.xpScale)
    this.waitingForChoice = false

    phaserBridge.emit("run:levelup-applied", { cardKey })
    if (isLevelUpDue(this.xp, this.xpRequired)) {
      // FR-008: the carried XP fills the next level too, so its offer follows at once. "levelUp"
      // stays set and the scene does not resume between the two offers (no onBeforeResume).
      // triggerLevelUp emits the XP itself, so a pick emits it once.
      this.triggerLevelUp()
      return
    }
    this.emitXpNow()
    this.onBeforeResume()
    this.pauseReasons.clear("levelUp")
  }

  /**
   * The chest screen closed. When the XP collected while it was open made a level-up due (feature
   * 036, FR-007), "levelUp" is set before "skillChest" is cleared, so the scene never resumes
   * between the two screens; the held Megas are announced first, then the offer (the modal shows
   * its cards after its entrance flash, so the Mega flash starts first). Otherwise the scene
   * resumes as before. Idempotent: a second close finds no reason to clear, no Mega to announce
   * and no level-up to open.
   */
  private onChestClosed(): void {
    const wasOpen = this.chestScreenOpen
    this.chestScreenOpen = false
    const levelUpDue = wasOpen && !this.waitingForChoice && isLevelUpDue(this.xp, this.xpRequired)
    if (levelUpDue) this.pauseReasons.set("levelUp")
    this.pauseReasons.clear("skillChest")
    this.emitHeldChestMegas()
    if (levelUpDue) this.triggerLevelUp()
  }

  /** Applies a pick from an offer: a skill level, or a fallback reward. Emits what changed. */
  private applyPick(cardKey: string): void {
    const definition = getSkillDefinitionByKey(cardKey)
    if (!definition) return

    if (definition.kind === "fallback") {
      if (cardKey === "fallback_heal") {
        // Player.heal says whether the integer HP changed; the HUD hears of it only then.
        if (this.player.heal(this.player.maxHp * FALLBACK_HEAL_SHARE)) this.onHealed()
      } else {
        this.onGoldGranted()
      }
      return
    }
    // Only the run's own basic-attack card counts (feature 040).
    if (definition.kind === "basic" && definition.cardKey !== this.basicCardKey) return

    // From the current level: 0 for a new active or passive, 1 for the basic card's plain attack.
    const nextLevel = Math.min(cardLevelOf(this.runLevels, definition) + 1, MAX_SKILL_LEVEL)
    this.setLevel(cardKey, nextLevel)

    if (definition.kind === "basic") {
      // The basic attack reads `basicCardLevel` itself: no registry call.
      if (nextLevel === MAX_SKILL_LEVEL) this.announceMega(definition.cardKey)
      return
    }

    if (definition.kind === "active") {
      const skillId = definition.cardKey
      if (nextLevel === 1) this.registry.addSkill(skillId)
      this.registry.setSkillLevel(skillId, nextLevel)
      if (nextLevel === MAX_SKILL_LEVEL) this.announceMega(skillId)
      return
    }

    this.player.setRunPassives(this.runLevels)
    this.emitStatsChanged()
  }

  /** A Mega reached: held while a chest applies its upgrades, otherwise announced at once. */
  private announceMega(weaponId: string): void {
    if (this.collectingChestMegas) this.pendingChestMegas.push(weaponId)
    else phaserBridge.emit("run:skill-mega", { weaponId })
  }

  /**
   * Replays a persisted flat list of keys (a key repeated per pick). Only these filters apply:
   * an unknown key (and a fallback key) is skipped, a basic-attack card other than the run's is
   * skipped (feature 040), and a level above 5 is ignored. No slot or pair check, so [twin_fang
   * x5, swift_feet] restores Blade Fury (research R14). The basic card starts from its free level
   * 1. The passives are applied once at the end. Emits nothing.
   */
  private replayUpgrades(upgrades: ReadonlyArray<string>): void {
    let anyPassive = false
    for (const cardKey of upgrades) {
      const definition = getSkillDefinitionByKey(cardKey)
      if (!definition || definition.kind === "fallback") continue
      if (definition.kind === "basic" && definition.cardKey !== this.basicCardKey) continue
      const currentLevel = cardLevelOf(this.runLevels, definition)
      if (currentLevel >= MAX_SKILL_LEVEL) continue
      const nextLevel = currentLevel + 1
      this.setLevel(cardKey, nextLevel)
      if (definition.kind === "basic") continue
      if (definition.kind === "active") {
        if (nextLevel === 1) this.registry.addSkill(definition.cardKey)
        this.registry.setSkillLevel(definition.cardKey, nextLevel)
      } else {
        anyPassive = true
      }
    }
    if (anyPassive) this.player.setRunPassives(this.runLevels)
  }

  /** Records a skill level and rebuilds the cached levels and cooldown factor. */
  private setLevel(cardKey: string, level: number): void {
    this.pickedSkills.set(cardKey, level)
    this.runLevels = { ...this.runLevels, [cardKey]: level }
    this.cachedCooldownFactor = activeCooldownFactor(this.runLevels)
  }

  /** Emits `run:skill-mega` for each Mega the last chest reached, in order, and empties the list. */
  private emitHeldChestMegas(): void {
    if (this.pendingChestMegas.length === 0) return
    const heldMegas = this.pendingChestMegas
    // Emptied before emitting, so a listener that closes the chest again cannot repeat them.
    this.pendingChestMegas = []
    for (const skillId of heldMegas) phaserBridge.emit("run:skill-mega", { weaponId: skillId })
  }

  /** A key a saved offer may hold: a known card, and no other hero's basic-attack card. */
  private isOfferKey(cardKey: string): boolean {
    const definition = getSkillDefinitionByKey(cardKey)
    if (!definition) return false
    return definition.kind !== "basic" || definition.cardKey === this.basicCardKey
  }

  private emitStatsChanged(): void {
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
  }

  /** Builds the SkillCard a pick of `cardKey` would give, from the pure card rules. */
  private buildCard(cardKey: string): SkillCard | null {
    const view = nextCardFor(this.runLevels, cardKey)
    const definition = getSkillDefinitionByKey(cardKey)
    if (!view || !definition) return null

    let effect: SkillEffect
    if (definition.kind === "active") {
      effect = {
        kind: "active-skill",
        skillId: definition.cardKey,
        level: view.level ?? 1,
      }
    } else if (definition.kind === "passive") {
      effect = {
        kind: "passive-skill",
        skillId: definition.cardKey,
        level: view.level ?? 1,
      }
    } else if (definition.kind === "basic") {
      // Shown as an active (view.kind), applied to the basic attack (feature 040, research R11).
      effect = {
        kind: "basic-attack",
        cardKey: definition.cardKey,
        level: view.level ?? 2,
      }
    } else {
      effect = { kind: "fallback", reward: cardKey === "fallback_heal" ? "heal" : "gold" }
    }

    return {
      id: toSkillCardId(nanoid(8)),
      cardKey,
      title: view.title,
      description: view.description,
      rarity: view.rarity,
      effect,
      weight: definition.kind === "fallback" ? 0 : definition.weight,
      level: view.level ?? 1,
      maxLevel: view.level === null ? 1 : view.maxLevel,
      isMega: view.isMega,
      skillKind: view.kind,
    }
  }

  /**
   * The owned actives (the owned basic-attack card among them) and passives with their levels, in
   * first-pick order, and the run's basic card (a fresh object).
   */
  private buildSnapshot(): RunBuild {
    const actives: RunBuildSlot[] = []
    const passives: RunBuildSlot[] = []
    for (const [cardKey, level] of this.pickedSkills) {
      const definition = getSkillDefinitionByKey(cardKey)
      if (definition?.kind === "active" || definition?.kind === "basic") {
        actives.push({ cardKey: definition.cardKey, level })
      } else if (definition?.kind === "passive") {
        passives.push({ cardKey: definition.cardKey, level })
      }
    }
    return { actives, passives, basicCardKey: this.basicCardKey }
  }

  private emitXpNow(): void {
    phaserBridge.emit("run:xp-changed", {
      xp: this.xp,
      needed: this.xpRequired,
      level: this.level,
    })
  }
}
