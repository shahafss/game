import { Inject, Injectable } from "@nestjs/common"
import { and, eq } from "drizzle-orm"
import { apiError, apiErrorWithDetails } from "../common/api-error"
import { DB } from "../db/db.module"
import type { Database } from "../db/db.module"
import { items, playerStates, runs } from "../db/schema"
import type { LedgerItemChange } from "../db/schema"
import { LedgerService } from "../player-core/ledger.service"
import { notEnoughScrollsMessage } from "../player-core/material-messages"
import { PlayerStateService, itemRowToDto } from "../player-core/player-state.service"
import { IdempotencyService } from "./idempotency.service"
import type { PlayerActionDto } from "./dto/player-action.dto"
import { ROLL_SOURCE } from "./roll-source"
import type { RollSource } from "./roll-source"
import { applyEquip, applyUnequip, canHeroEquip } from "@/data/equipment.rules"
import type { HeroEquipment } from "@/data/equipment.rules"
import { isHardUnlocked } from "@/data/hardLock.rules"
import { getHeroConfig, heroLevelFromXp } from "@/data/heroes.config"
import { scrollMaterialFor } from "@/data/materials.rules"
import { availablePassivePoints, canRankUpNode } from "@/data/passiveSkills.rules"
import { getStageById } from "@/data/stages.config"
import { getUpgradeStep } from "@/data/upgrade.config"
import {
  hasDropOptions,
  hasOptions,
  isEnhanceable,
  rollItemOptions,
} from "@/data/itemOptions.rules"
import { applyTutorialEvent, applyTutorialToursEvent, isTutorialEvent } from "@/data/tutorial.rules"
import { applyUpgradeRoll, dismantle } from "@/data/upgrade.rules"
import type { ActionResultDto, PlayerActionResponse } from "@/types/api"
import { toItemId } from "@/types/ids"
import { EQUIP_SLOTS } from "@/types/item"
import type { EquipSlot } from "@/types/item"
import type { Difficulty } from "@/types/stages"

type ItemRow = typeof items.$inferSelect
type StateRow = typeof playerStates.$inferSelect

const DIFFICULTIES: readonly Difficulty[] = ["normal", "hard"]

const isEquipSlot = (value: string): value is EquipSlot =>
  (EQUIP_SLOTS as readonly string[]).includes(value)

const isDifficulty = (value: string): value is Difficulty =>
  (DIFFICULTIES as readonly string[]).includes(value)

// The lobby actions of a player (contracts/player-api.md "POST /player/actions"). Each request is
// one transaction: it locks the account's player_states row (so one account's requests run one at
// a time, research R4), lets IdempotencyService decide whether this request id already ran, applies
// the action with the shared rules from `@/data/*.rules`, and writes the ledger.
@Injectable()
export class ActionsService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(LedgerService) private readonly ledger: LedgerService,
    @Inject(IdempotencyService) private readonly idempotency: IdempotencyService,
    @Inject(PlayerStateService) private readonly playerState: PlayerStateService,
    @Inject(ROLL_SOURCE) private readonly rollSource: RollSource
  ) {}

  /**
   * Runs `action` once per `requestId`. A repeat answers with the stored result and the current
   * state. A refusal throws an ApiError and leaves nothing behind (the transaction rolls back).
   */
  async execute(
    accountId: string,
    requestId: string,
    action: PlayerActionDto,
    deviceKey: string | undefined
  ): Promise<PlayerActionResponse> {
    return this.db.transaction(async (tx) => {
      const state = await this.playerState.lock(tx, accountId)

      const result = await this.idempotency.run<ActionResultDto>(
        tx,
        accountId,
        requestId,
        "action",
        async () => {
          await this.requireRunDevice(tx, accountId, deviceKey)
          const outcome = await this.apply(tx, state, requestId, action)
          // One bump per successful action; the row is locked, so versions follow real order.
          await this.playerState.bumpVersion(tx, accountId)
          return outcome
        }
      )
      return { state: await this.playerState.toDto(accountId, deviceKey, tx), result }
    })
  }

  // One active device at a time (FR-014b, research R17): while the account has an active run, only
  // the run's device may change the account. A missing key counts as another device. This runs
  // first in the action's work closure, so a stored repeat is answered before it.
  private async requireRunDevice(
    tx: Database,
    accountId: string,
    deviceKey: string | undefined
  ): Promise<void> {
    const [active] = await tx
      .select({ id: runs.id, deviceKey: runs.deviceKey })
      .from(runs)
      .where(and(eq(runs.accountId, accountId), eq(runs.status, "active")))
    if (!active || active.deviceKey === deviceKey) return
    return apiErrorWithDetails(409, "RUN_ACTIVE", "A run is in progress on another device.", {
      runId: active.id,
      sameDevice: false,
    })
  }

  private apply(
    tx: Database,
    state: StateRow,
    requestId: string,
    action: PlayerActionDto
  ): Promise<ActionResultDto> {
    switch (action.type) {
      case "equip":
        return this.equip(tx, state.accountId, action.itemId, action.heroId)
      case "unequip":
        return this.unequip(tx, state.accountId, action.heroId, action.slot)
      case "selectHero":
        return this.selectHero(tx, state.accountId, action.heroId)
      case "selectStage":
        return this.selectStage(tx, state, action.stageId)
      case "selectDifficulty":
        return this.selectDifficulty(tx, state, action.difficulty)
      case "rankUpSkillNode":
        return this.rankUpSkillNode(tx, state, requestId, action.heroId, action.nodeId)
      case "upgradeItem":
        return this.upgradeItem(tx, state, requestId, action.itemId)
      case "dismantleItem":
        return this.dismantleItem(tx, state.accountId, requestId, action.itemId)
      case "enhanceItem":
        return this.enhanceItem(tx, state, requestId, action.itemId)
      case "resetItemOptions":
        return this.resetItemOptions(tx, state, requestId, action.itemId)
      case "tutorial":
        return this.tutorial(tx, state, action.event)
    }
  }

  // ── Equipment ────────────────────────────────────────────────────────────────────────────────

  private async equip(
    tx: Database,
    accountId: string,
    itemId: string,
    heroId: string
  ): Promise<ActionResultDto> {
    if (!getHeroConfig(heroId)) return apiError(400, "INVALID_ACTION", "Unknown hero.")
    const rows = await this.loadItems(tx, accountId)
    const target = rows.find((row) => row.id === itemId)
    if (!target) return apiError(409, "ITEM_NOT_FOUND", "The item was not found.")
    await this.requireNotInRun(tx, accountId, itemId)
    // Class lock (feature 031): class gear is worn only by its own hero. Unequip is never checked.
    if (!canHeroEquip(heroId, target.baseId)) {
      return apiError(409, "ITEM_WRONG_CLASS", "The item belongs to another class.")
    }

    const next = applyEquip(equipmentOf(rows), toItemId(target.id), heroId, target.slot)
    await this.writeEquipment(tx, accountId, rows, next)
    return { kind: "ok" }
  }

  private async unequip(
    tx: Database,
    accountId: string,
    heroId: string,
    slot: string
  ): Promise<ActionResultDto> {
    if (!getHeroConfig(heroId)) return apiError(400, "INVALID_ACTION", "Unknown hero.")
    if (!isEquipSlot(slot)) return apiError(400, "INVALID_ACTION", "Unknown slot.")
    const rows = await this.loadItems(tx, accountId)

    const next = applyUnequip(equipmentOf(rows), heroId, slot)
    await this.writeEquipment(tx, accountId, rows, next)
    return { kind: "ok" }
  }

  private loadItems(tx: Database, accountId: string): Promise<ItemRow[]> {
    return tx.select().from(items).where(eq(items.accountId, accountId))
  }

  // Writes the items whose wearer differs from `next`. Items that become unequipped go first, so
  // the unique (account, hero, slot) index is never violated while an item takes another's place.
  private async writeEquipment(
    tx: Database,
    accountId: string,
    rows: readonly ItemRow[],
    next: HeroEquipment
  ): Promise<void> {
    const wearerByItem = new Map<string, string>()
    for (const [heroId, slots] of Object.entries(next)) {
      for (const itemId of Object.values(slots)) wearerByItem.set(itemId, heroId)
    }
    const changes = rows
      .map((row) => ({
        id: row.id,
        from: row.equippedHeroId,
        to: wearerByItem.get(row.id) ?? null,
      }))
      .filter((change) => change.from !== change.to)
    const ordered = [
      ...changes.filter((change) => change.to === null),
      ...changes.filter((change) => change.to !== null),
    ]
    for (const change of ordered) {
      await tx
        .update(items)
        .set({ equippedHeroId: change.to })
        .where(and(eq(items.id, change.id), eq(items.accountId, accountId)))
    }
  }

  // ── Selections ───────────────────────────────────────────────────────────────────────────────

  private async selectHero(
    tx: Database,
    accountId: string,
    heroId: string
  ): Promise<ActionResultDto> {
    if (!getHeroConfig(heroId)) return apiError(400, "INVALID_ACTION", "Unknown hero.")
    await tx
      .update(playerStates)
      .set({ selectedHeroId: heroId })
      .where(eq(playerStates.accountId, accountId))
    return { kind: "ok" }
  }

  private async selectStage(
    tx: Database,
    state: StateRow,
    stageId: string
  ): Promise<ActionResultDto> {
    const stage = getStageById(stageId)
    if (!stage) return apiError(400, "INVALID_ACTION", "Unknown stage.")
    if (!state.unlockedStages.includes(stage.id)) {
      return apiError(409, "STAGE_LOCKED", "The stage is locked.")
    }
    // Feature 042 (FR-003, contract C4): a stored Hard stays only on a stage won on Normal; on any
    // other stage the same write moves it back to Normal.
    const dropsHard =
      state.selectedDifficulty === "hard" && !isHardUnlocked(state.normalWonStages, stage.id)
    await tx
      .update(playerStates)
      .set({
        selectedStageId: stage.id,
        ...(dropsHard ? { selectedDifficulty: "normal" as const } : {}),
      })
      .where(eq(playerStates.accountId, state.accountId))
    return { kind: "ok" }
  }

  private async selectDifficulty(
    tx: Database,
    state: StateRow,
    difficulty: string
  ): Promise<ActionResultDto> {
    if (!isDifficulty(difficulty)) return apiError(400, "INVALID_ACTION", "Unknown difficulty.")
    // Feature 042 (FR-001, contract C4): Hard is choosable only on a selected stage won on Normal.
    // Normal is always accepted.
    if (difficulty === "hard" && !isHardUnlocked(state.normalWonStages, state.selectedStageId)) {
      return apiError(409, "HARD_LOCKED", "Win this stage on Normal first.")
    }
    await tx
      .update(playerStates)
      .set({ selectedDifficulty: difficulty })
      .where(eq(playerStates.accountId, state.accountId))
    return { kind: "ok" }
  }

  // ── Tutorial ─────────────────────────────────────────────────────────────────────────────────

  // Feature 044 (contracts/server-api.md S2, S2a): moves the tutorial step and the done side tours
  // with the shared rules, in one update. Neither grants anything (FR-039), so there is no ledger
  // entry; the version still rises by 1 like every successful action, also when nothing changes.
  private async tutorial(tx: Database, state: StateRow, event: string): Promise<ActionResultDto> {
    if (!isTutorialEvent(event)) return apiError(400, "INVALID_ACTION", "Unknown tutorial event.")
    await tx
      .update(playerStates)
      .set({
        tutorialStep: applyTutorialEvent(state.tutorialStep, event),
        tutorialToursDone: applyTutorialToursEvent(state.tutorialToursDone, event),
      })
      .where(eq(playerStates.accountId, state.accountId))
    return { kind: "ok" }
  }

  // ── Passive skill tree ───────────────────────────────────────────────────────────────────────

  private async rankUpSkillNode(
    tx: Database,
    state: StateRow,
    requestId: string,
    heroId: string,
    nodeId: string
  ): Promise<ActionResultDto> {
    if (!getHeroConfig(heroId)) return apiError(400, "INVALID_ACTION", "Unknown hero.")
    const heroTree = state.skillTree[heroId] ?? {}
    const level = heroLevelFromXp(state.heroProgression[heroId]?.xp ?? 0)
    const check = canRankUpNode(heroTree, availablePassivePoints(level, heroTree), nodeId)
    if (!check.ok) {
      switch (check.reason) {
        case "unknown":
          return apiError(400, "INVALID_ACTION", "Unknown skill node.")
        case "maxed":
          return apiError(409, "NODE_MAXED", "The skill node is already at max rank.")
        case "fork_locked":
          return apiError(409, "NODE_FORK_LOCKED", "The skill node is locked by an earlier choice.")
        case "prerequisites":
          return apiError(409, "NODE_LOCKED", "The skill node cannot be ranked up yet.")
        case "points":
          return apiError(409, "NOT_ENOUGH_POINTS", "Not enough passive points.")
      }
    }

    const rank = (heroTree[nodeId] ?? 0) + 1
    // No balance changes: a hero's points are derived from level and ranks (feature 014, R7).
    await this.ledger.record(tx, [
      {
        accountId: state.accountId,
        reason: "skill_node",
        requestId,
        details: { heroId, nodeId, rank },
      },
    ])
    await tx
      .update(playerStates)
      .set({ skillTree: { ...state.skillTree, [heroId]: { ...heroTree, [nodeId]: rank } } })
      .where(eq(playerStates.accountId, state.accountId))
    return { kind: "ok" }
  }

  // ── Upgrade and dismantle ────────────────────────────────────────────────────────────────────

  private async findItem(tx: Database, accountId: string, itemId: string): Promise<ItemRow> {
    const [row] = await tx
      .select()
      .from(items)
      .where(and(eq(items.id, itemId), eq(items.accountId, accountId)))
    if (!row) return apiError(409, "ITEM_NOT_FOUND", "The item was not found.")
    return row
  }

  // An item the account's active run granted can't be equipped, upgraded or dismantled (FR-010a).
  // Checked inside the locked transaction, so a claim can't slip in between check and write.
  private async requireNotInRun(tx: Database, accountId: string, itemId: string): Promise<void> {
    const locked = await this.playerState.lockedItemIds(tx, accountId)
    if (locked.some((lockedId) => lockedId === itemId)) {
      apiError(409, "ITEM_IN_RUN", "The item was found in a run that is still going.")
    }
  }

  private async upgradeItem(
    tx: Database,
    state: StateRow,
    requestId: string,
    itemId: string
  ): Promise<ActionResultDto> {
    const { accountId } = state
    const row = await this.findItem(tx, accountId, itemId)
    await this.requireNotInRun(tx, accountId, itemId)
    const item = itemRowToDto(row)
    const step = getUpgradeStep(item.level)
    if (!step) {
      return apiError(409, "MAX_LEVEL", "The item is at its maximum level.")
    }
    // Refuse before rolling, so only an attempt that is paid for draws (and records) its rolls.
    // The order matches the contract: gold, diamonds, then the scrolls of the item's rank.
    if (state.gold < step.gold) {
      return apiError(409, "NOT_ENOUGH_GOLD", "Not enough gold.")
    }
    if (state.diamonds < step.diamonds) {
      return apiError(409, "NOT_ENOUGH_DIAMONDS", "Not enough diamonds.")
    }
    // Scrolls of any other rank never count (feature 012 FR-002). The count is read here, before
    // the rolls; the ledger's own guard backs it up.
    const scrollMaterial = scrollMaterialFor(item.rarity)
    const owned = await this.playerState.materialCounts(tx, accountId)
    if ((owned[scrollMaterial] ?? 0) < step.scrolls) {
      return apiError(
        409,
        "NOT_ENOUGH_SCROLLS",
        notEnoughScrollsMessage(scrollMaterial, step.scrolls)
      )
    }

    // Both rolls are drawn for every attempt: the success roll first, then the level-drop roll.
    const successRoll = this.rollSource()
    const dropRoll = this.rollSource()
    const outcome = applyUpgradeRoll(item, successRoll, dropRoll)
    let itemChange: LedgerItemChange = "upgrade_failed"
    if (outcome.success) itemChange = "upgraded"
    else if (outcome.leveledDown) itemChange = "downgraded"

    // The cost is spent whatever the rolls say. The ledger's own check backs up the ones above.
    await this.ledger.record(tx, [
      {
        accountId,
        reason: "upgrade",
        goldDelta: -outcome.spent.gold,
        diamondsDelta: -outcome.spent.diamonds,
        materials:
          outcome.spent.scrolls > 0
            ? { [outcome.spent.scrollMaterial]: -outcome.spent.scrolls }
            : {},
        itemId: row.id,
        itemChange,
        requestId,
        details: {
          fromLevel: item.level,
          toLevel: outcome.item.level,
          successRoll,
          dropRoll,
        },
      },
    ])
    await tx
      .update(items)
      .set({ level: outcome.item.level, investedDiamonds: outcome.item.investedDiamonds })
      .where(eq(items.id, row.id))
    return {
      kind: "upgrade",
      success: outcome.success,
      previousLevel: item.level,
      newLevel: outcome.item.level,
      leveledDown: outcome.leveledDown,
      spent: outcome.spent,
    }
  }

  private async dismantleItem(
    tx: Database,
    accountId: string,
    requestId: string,
    itemId: string
  ): Promise<ActionResultDto> {
    const row = await this.findItem(tx, accountId, itemId)
    await this.requireNotInRun(tx, accountId, itemId)
    const item = itemRowToDto(row)
    // No roll is drawn and no scroll or stone is granted (FR-019a); only gold and diamonds.
    const refund = dismantle(item)

    await this.ledger.record(tx, [
      {
        accountId,
        reason: "dismantle",
        goldDelta: refund.gold,
        diamondsDelta: refund.diamonds,
        itemId: row.id,
        itemChange: "dismantled",
        requestId,
        details: {
          baseId: row.baseId,
          rarity: row.rarity,
          level: row.level,
          ...(hasOptions(item) ? { options: item.options } : {}),
          ...(hasDropOptions(item) ? { dropOptions: item.dropOptions } : {}),
        },
      },
    ])
    // Deleting the row also takes the item off the hero that wore it.
    await tx.delete(items).where(eq(items.id, row.id))
    return { kind: "dismantle", refund }
  }

  // ── Enhancement stones ───────────────────────────────────────────────────────────────────────

  // Rolls the item's options with one Enhancement Stone (contracts/player-api.md "enhanceItem").
  // Every refusal comes before the first roll, so only a paid-for enhancement draws and records.
  private async enhanceItem(
    tx: Database,
    state: StateRow,
    requestId: string,
    itemId: string
  ): Promise<ActionResultDto> {
    const { accountId } = state
    const row = await this.findItem(tx, accountId, itemId)
    await this.requireNotInRun(tx, accountId, itemId)
    const item = itemRowToDto(row)
    if (!isEnhanceable(item)) {
      return apiError(409, "ITEM_NOT_ENHANCEABLE", "Jewelry can't be enhanced.")
    }
    if (hasOptions(item)) {
      return apiError(
        409,
        "ITEM_ALREADY_ENHANCED",
        "This item already has options. Reset it with a Purity Stone first."
      )
    }
    const owned = await this.playerState.materialCounts(tx, accountId)
    if ((owned.enhancement_stone ?? 0) < 1) {
      return apiError(409, "NOT_ENOUGH_STONES", "You need an Enhancement Stone.")
    }

    // A stone never rolls a kind the item's drop options already have (feature 014).
    const { options, rolls } = rollItemOptions(
      this.rollSource,
      (item.dropOptions ?? []).map((option) => option.kind)
    )
    await this.ledger.record(tx, [
      {
        accountId,
        reason: "enhance",
        materials: { enhancement_stone: -1 },
        itemId: row.id,
        itemChange: "enhanced",
        requestId,
        details: { options, rolls },
      },
    ])
    await tx.update(items).set({ options }).where(eq(items.id, row.id))
    return { kind: "enhance", options }
  }

  // Removes all of the item's options with one Purity Stone (contracts/player-api.md
  // "resetItemOptions"). The refusals mirror enhanceItem's order and write nothing.
  private async resetItemOptions(
    tx: Database,
    state: StateRow,
    requestId: string,
    itemId: string
  ): Promise<ActionResultDto> {
    const { accountId } = state
    const row = await this.findItem(tx, accountId, itemId)
    await this.requireNotInRun(tx, accountId, itemId)
    const item = itemRowToDto(row)
    if (!isEnhanceable(item)) {
      return apiError(409, "ITEM_NOT_ENHANCEABLE", "Jewelry can't be enhanced.")
    }
    if (!hasOptions(item)) {
      return apiError(409, "ITEM_NOT_ENHANCED", "This item has no options to reset.")
    }
    const owned = await this.playerState.materialCounts(tx, accountId)
    if ((owned.purity_stone ?? 0) < 1) {
      return apiError(409, "NOT_ENOUGH_PURITY_STONES", "You need a Purity Stone.")
    }

    await this.ledger.record(tx, [
      {
        accountId,
        reason: "reset_options",
        materials: { purity_stone: -1 },
        itemId: row.id,
        itemChange: "options_reset",
        requestId,
        details: { removed: item.options },
      },
    ])
    await tx.update(items).set({ options: [] }).where(eq(items.id, row.id))
    return { kind: "resetOptions" }
  }
}

// heroId -> slot -> itemId, from the items that are worn.
const equipmentOf = (rows: readonly ItemRow[]): HeroEquipment => {
  const equipment: HeroEquipment = {}
  for (const row of rows) {
    if (!row.equippedHeroId) continue
    equipment[row.equippedHeroId] = {
      ...equipment[row.equippedHeroId],
      [row.slot]: toItemId(row.id),
    }
  }
  return equipment
}
