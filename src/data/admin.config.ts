import { MATERIAL_IDS } from "@/data/materials.config"
import type { AdminCurrency } from "@/types/admin"
import type { MaterialId } from "@/types/material"

// Admin panel limits (feature 024, data-model.md "Shared limits"). The server checks them; the
// panel shows them. Pure data: no imports besides the material table and types.

const MATERIAL_MAX_AMOUNT = 1_000

/** Largest amount of one currency in one admin change. */
export const ADMIN_MAX_AMOUNT: Record<AdminCurrency, number> = {
  gold: 1_000_000,
  diamonds: 10_000,
  ...(Object.fromEntries(
    MATERIAL_IDS.map((materialId) => [materialId, MATERIAL_MAX_AMOUNT])
  ) as Record<MaterialId, number>),
}

/** Copies of one item in one grant line. */
export const ADMIN_MAX_COPIES = 10
/** Grant lines in one change. */
export const ADMIN_MAX_GRANT_LINES = 10
/** Items removed in one change. */
export const ADMIN_MAX_REMOVALS = 50
/** Longest reason text, after trimming. */
export const ADMIN_NOTE_MAX_LENGTH = 500
/** The largest number a Postgres integer column holds. */
export const MAX_STORED_BALANCE = 2_147_483_647

/** gold, diamonds, then the materials in their display order. */
export const ADMIN_CURRENCIES: readonly AdminCurrency[] = ["gold", "diamonds", ...MATERIAL_IDS]
