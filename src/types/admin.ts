// Shared with server/ (type-only, feature 024 data-model.md "Shared types"). No runtime code here.
import type { AccountKind } from "@/types/api"
import type { Item, ItemSource, Rarity } from "@/types/item"
import type { MaterialId } from "@/types/material"

export type AdminCurrency = "gold" | "diamonds" | MaterialId
export type AdminDirection = "grant" | "remove"

export interface AdminStatusResponse {
  isAdmin: boolean
}

export interface AdminFindRequest {
  /** An account id (UUID) or an email address. */
  query: string
}

export interface AdminItemDto extends Item {
  /** The hero wearing the item, or null. */
  equippedHeroId: string | null
  source: ItemSource
}

export interface AdminPlayerView {
  account: { id: string; kind: AccountKind; email: string | null }
  gold: number
  diamonds: number
  /** All six material ids, zeros included. */
  materials: Record<MaterialId, number>
  items: AdminItemDto[]
  version: number
}

export interface AdminCurrencyChange {
  currency: AdminCurrency
  direction: AdminDirection
  amount: number
}

export interface AdminItemGrant {
  baseId: string
  rarity: Rarity
  level: number
  copies: number
}

export interface AdminChangeRequest {
  requestId: string
  note: string
  currencies?: AdminCurrencyChange[]
  grantItems?: AdminItemGrant[]
  removeItemIds?: string[]
}

export interface AdminItemRef {
  itemId: string
  baseId: string
  rarity: Rarity
  level: number
}

export interface AdminChangeDto {
  requestId: string
  /** ISO 8601 */
  at: string
  adminAccountId: string
  note: string
  /** Signed amounts; only currencies the change touched. */
  currencies: Partial<Record<AdminCurrency, number>>
  itemsGranted: AdminItemRef[]
  itemsRemoved: AdminItemRef[]
}

export interface AdminHistoryResponse {
  changes: AdminChangeDto[]
  nextBefore: number | null
}
