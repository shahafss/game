import { randomUUID } from "node:crypto"
import { Inject, Injectable } from "@nestjs/common"
import { eq } from "drizzle-orm"
import { apiError } from "../common/api-error"
import { CLOCK } from "../common/clock"
import type { Clock } from "../common/clock"
import { DB } from "../db/db.module"
import type { Database } from "../db/db.module"
import { items, playerStates, runClaims, runs } from "../db/schema"
import { LedgerService } from "../player-core/ledger.service"
import { PlayerStateService, itemRowToDto } from "../player-core/player-state.service"
import { DEV_MAX_AMOUNT } from "./dev.dto"
import type { DevClaimDebugItemRequestDto, DevGrantRequestDto } from "./dev.dto"
import { createItem } from "@/data/itemFactory"
import { ENHANCEABLE_SLOTS, ITEM_OPTIONS } from "@/data/itemOptions.config"
import { getHeroConfig } from "@/data/heroes.config"
import { MATERIAL_IDS } from "@/data/materials.config"
import { getItemBase } from "@/data/items.catalog"
import { getStageById } from "@/data/stages.config"
import type { PlayerStateDto, RunClaimResponse } from "@/types/api"
import { toItemId } from "@/types/ids"
import type { StageId } from "@/types/ids"
import type { Item, ItemOption, Rarity } from "@/types/item"
import type { MaterialCounts, MaterialId } from "@/types/material"

// The development tools (research R13). Every write goes through the ledger with reason `dev` and
// increases `player_states.version` by 1, like any other write of the player's state. Reset never
// deletes or updates ledger rows: it writes reversing entries.
@Injectable()
export class DevService {
  constructor(
    @Inject(DB) private readonly db: Database,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(PlayerStateService) private readonly playerState: PlayerStateService,
    @Inject(LedgerService) private readonly ledger: LedgerService
  ) {}

  async grant(accountId: string, deviceKey: string | undefined, body: DevGrantRequestDto) {
    const heroXp = this.validatedHeroXp(body.heroXp)
    const unlockStages = (body.unlockStages ?? []).map((stageId) => {
      const stage = getStageById(stageId)
      if (!stage) return this.invalid("unlockStages", "contains an unknown stage")
      return stage.id
    })
    const winStagesOnNormal = (body.winStagesOnNormal ?? []).map((stageId) => {
      const stage = getStageById(stageId)
      if (!stage) return this.invalid("winStagesOnNormal", "contains an unknown stage")
      return stage.id
    })
    const materials = this.validatedMaterials(body.materials)
    const itemOptions = (body.items ?? []).map((spec) => {
      this.assertItemExists(spec.baseId)
      const options = this.validatedOptions(spec.baseId, spec.options)
      const dropOptions = this.validatedOptions(spec.baseId, spec.dropOptions, "dropOptions")
      const stoneKinds = new Set(options.map((option) => option.kind))
      if (dropOptions.some((option) => stoneKinds.has(option.kind))) {
        this.invalid("dropOptions", "can't share a kind with the stone options")
      }
      return { options, dropOptions }
    })

    return this.db.transaction(async (tx) => {
      const state = await this.playerState.lock(tx, accountId)

      const { gold = 0, diamonds = 0 } = body
      if (gold !== 0 || diamonds !== 0 || Object.keys(materials).length > 0) {
        await this.ledger.record(tx, [
          {
            accountId,
            reason: "dev",
            goldDelta: gold,
            diamondsDelta: diamonds,
            materials,
          },
        ])
      }
      const specs = body.items ?? []
      for (let index = 0; index < specs.length; index++) {
        const spec = specs[index]
        await this.createDevItem(
          tx,
          accountId,
          spec.baseId,
          spec.rarity,
          spec.level ?? 0,
          undefined,
          itemOptions[index].options,
          itemOptions[index].dropOptions
        )
      }

      const heroProgression = { ...state.heroProgression }
      for (const [heroId, xp] of Object.entries(heroXp)) {
        heroProgression[heroId] = { ...heroProgression[heroId], xp: (heroProgression[heroId]?.xp ?? 0) + xp }
      }
      // A stage won on Normal is unlocked too (feature 042, contract C6).
      const unlockedStages: StageId[] = [...state.unlockedStages]
      for (const stageId of [...unlockStages, ...winStagesOnNormal]) {
        if (!unlockedStages.includes(stageId)) unlockedStages.push(stageId)
      }
      const normalWonStages: StageId[] = [...state.normalWonStages]
      for (const stageId of winStagesOnNormal) {
        if (!normalWonStages.includes(stageId)) normalWonStages.push(stageId)
      }
      await tx
        .update(playerStates)
        .set({ heroProgression, unlockedStages, normalWonStages, updatedAt: this.clock() })
        .where(eq(playerStates.accountId, accountId))

      await this.playerState.bumpVersion(tx, accountId)
      return this.playerState.toDto(accountId, deviceKey, tx)
    })
  }

  /** Back to the starting state. Ledger rows are only added, never deleted or updated. */
  async reset(accountId: string, deviceKey: string | undefined): Promise<PlayerStateDto> {
    return this.db.transaction(async (tx) => {
      const state = await this.playerState.lock(tx, accountId)

      const owned = await tx
        .select({ id: items.id, baseId: items.baseId })
        .from(items)
        .where(eq(items.accountId, accountId))
      await this.ledger.record(
        tx,
        owned.map((item) => ({
          accountId,
          reason: "dev" as const,
          itemId: item.id,
          itemChange: "removed" as const,
          details: { baseId: item.baseId },
        }))
      )
      // Every material is zeroed by the same entry, with the negated counts.
      const materialCounts = await this.playerState.materialCounts(tx, accountId)
      const reversedMaterials: MaterialCounts = {}
      for (const [material, owned] of Object.entries(materialCounts)) {
        reversedMaterials[material as MaterialId] = -owned
      }
      if (state.gold !== 0 || state.diamonds !== 0 || Object.keys(reversedMaterials).length > 0) {
        await this.ledger.record(tx, [
          {
            accountId,
            reason: "dev",
            goldDelta: -state.gold,
            diamondsDelta: -state.diamonds,
            materials: reversedMaterials,
          },
        ])
      }

      await tx.delete(items).where(eq(items.accountId, accountId))
      await tx.delete(runClaims).where(eq(runClaims.accountId, accountId))
      await tx.delete(runs).where(eq(runs.accountId, accountId))
      await tx
        .update(playerStates)
        .set(this.playerState.startingValues())
        .where(eq(playerStates.accountId, accountId))
      await this.playerState.grantStarterWeapons(tx, accountId, "dev")

      await this.playerState.bumpVersion(tx, accountId)
      return this.playerState.toDto(accountId, deviceKey, tx)
    })
  }

  /** Creates exactly the given item for a dev run (`cmd:debug-spawn-loot` with an item). */
  async claimDebugItem(
    accountId: string,
    runId: string,
    body: DevClaimDebugItemRequestDto
  ): Promise<RunClaimResponse> {
    this.assertItemExists(body.baseId)
    return this.db.transaction(async (tx) => {
      await this.playerState.lock(tx, accountId)
      const [run] = await tx.select().from(runs).where(eq(runs.id, runId))
      if (!run || run.accountId !== accountId || !run.dev || run.status !== "active") {
        return apiError(409, "RUN_NOT_ACTIVE", "The run is not an active dev run.")
      }
      const item = await this.createDevItem(tx, accountId, body.baseId, body.rarity, 0, runId)
      await tx.update(runs).set({ lastActivityAt: this.clock() }).where(eq(runs.id, runId))
      await this.playerState.bumpVersion(tx, accountId)
      return {
        items: [item],
        gold: 0,
        diamonds: 0,
        materials: {},
        repeat: false,
      }
    })
  }

  private async createDevItem(
    tx: Database,
    accountId: string,
    baseId: string,
    rarity: Rarity,
    level: number,
    runId?: string,
    options: readonly ItemOption[] = [],
    dropOptions: readonly ItemOption[] = []
  ): Promise<Item> {
    const item = createItem({ id: toItemId(randomUUID()), baseId, rarity, level })
    const [row] = await tx
      .insert(items)
      .values({
        id: item.id,
        accountId,
        baseId: item.baseId,
        slot: item.slot,
        rarity: item.rarity,
        level: item.level,
        investedDiamonds: item.investedDiamonds,
        baseStats: item.baseStats,
        weaponType: item.weaponType ?? null,
        options: [...options],
        dropOptions: [...dropOptions],
        equippedHeroId: null,
        createdAt: this.clock(),
        source: "dev",
      })
      .returning()
    await this.ledger.record(tx, [
      {
        accountId,
        reason: "dev",
        itemId: item.id,
        itemChange: "created",
        details: {
          baseId: item.baseId,
          rarity: item.rarity,
          ...(options.length > 0 ? { options } : {}),
          ...(dropOptions.length > 0 ? { dropOptions } : {}),
        },
        ...(runId ? { runId } : {}),
      },
    ])
    return itemRowToDto(row)
  }

  private validatedHeroXp(raw: Record<string, unknown> | undefined): Record<string, number> {
    const heroXp: Record<string, number> = {}
    for (const [heroId, xp] of Object.entries(raw ?? {})) {
      if (!getHeroConfig(heroId)) return this.invalid("heroXp", "contains an unknown hero")
      if (typeof xp !== "number" || !Number.isInteger(xp) || xp < 0 || xp > DEV_MAX_AMOUNT) {
        return this.invalid("heroXp", "must hold non-negative whole numbers")
      }
      heroXp[heroId] = xp
    }
    return heroXp
  }

  /** Only the six material ids, each a whole number from 0 to the cap (feature 012, R15). */
  private validatedMaterials(raw: Record<string, unknown> | undefined): MaterialCounts {
    const materials: MaterialCounts = {}
    for (const [material, amount] of Object.entries(raw ?? {})) {
      if (!(MATERIAL_IDS as readonly string[]).includes(material)) {
        return this.invalid("materials", "contains an unknown material")
      }
      if (
        typeof amount !== "number" ||
        !Number.isInteger(amount) ||
        amount < 0 ||
        amount > DEV_MAX_AMOUNT
      ) {
        return this.invalid("materials", "must hold whole numbers from 0 to the maximum")
      }
      if (amount > 0) materials[material as MaterialId] = amount
    }
    return materials
  }

  /** Known kinds only once each, 0 < value <= cap, and only on a slot a stone can enhance. */
  private validatedOptions(
    baseId: string,
    raw: readonly ItemOption[] | undefined,
    field: "options" | "dropOptions" = "options"
  ): readonly ItemOption[] {
    const options = raw ?? []
    if (options.length === 0) return []
    const base = getItemBase(baseId)
    if (!base || !ENHANCEABLE_SLOTS.includes(base.slot)) {
      return this.invalid(field, "can't be set on this item")
    }
    const seen = new Set<string>()
    for (const option of options) {
      const definition = ITEM_OPTIONS.find((candidate) => candidate.kind === option.kind)
      if (!definition) return this.invalid(field, "contains an unknown option")
      if (seen.has(option.kind)) return this.invalid(field, "contains a repeated option")
      seen.add(option.kind)
      if (option.value <= 0 || option.value > definition.cap) {
        return this.invalid(field, "contains a value outside its range")
      }
    }
    return options.map(({ kind, value }) => ({ kind, value }))
  }

  private assertItemExists(baseId: string): void {
    if (!getItemBase(baseId)) this.invalid("baseId", "is not a known item")
  }

  private invalid(field: string, message: string): never {
    return apiError(400, "VALIDATION_FAILED", "The request is not valid.", { [field]: message })
  }
}
