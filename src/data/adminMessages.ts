// The only place where the admin panel's texts and refusals become player text (feature 024,
// contracts/admin-ui.md). Raw server text is never displayed. Pure: no Vue, no browser.
import { ADMIN_CURRENCIES } from "@/data/admin.config"
import { getHeroConfig } from "@/data/heroes.config"
import { getItemBase } from "@/data/items.catalog"
import { MATERIALS } from "@/data/materials.config"
import { playerMessageFor } from "@/data/playerMessages"
import { RARITY_CONFIG } from "@/data/rarity.config"
import type {
  AdminChangeDto,
  AdminCurrency,
  AdminCurrencyChange,
  AdminItemGrant,
  AdminItemRef,
} from "@/types/admin"
import type { ApiErrorBody } from "@/types/api"
import type { EquipSlot, Rarity } from "@/types/item"

export const ADMIN_TEXTS = {
  title: "Admin panel",
  /** The button on the Account screen. */
  entry: "Admin panel",
  adminsOnly: "Admins only.",
  closeLabel: "Close",
  queryLabel: "Account id or email",
  find: "Find",
  finding: "Finding…",
  notFound: "No account was found.",
  guest: "Guest",
  adminTag: "Admin",
  copyHint: "Tap to copy the account id",
  copied: "Copied",
  goldLabel: "Gold",
  diamondsLabel: "Diamonds",
  materialsHeading: "Materials",
  itemsHeading: "Items",
  noItems: "No items.",
  changeHeading: "Change",
  grant: "Grant",
  remove: "Remove",
  noteLabel: "Reason",
  notePlaceholder: "Why is this change made?",
  review: "Review",
  confirmTitle: "Apply this change?",
  confirmReason: "Reason",
  apply: "Apply",
  applying: "Applying…",
  back: "Back",
  applied: "Change applied.",
  noAnswer: "No answer from the server. Apply again to retry.",
  applyAgain: "Apply again",
  discard: "Discard",
  grantHeading: "Grant item",
  slotLabel: "Slot",
  itemLabel: "Item",
  rarityLabel: "Rarity",
  levelLabel: "Level",
  copiesLabel: "Copies",
  add: "Add",
  removeLine: "Remove",
  noGrantLines: "No items added yet.",
  removeItemsHeading: "Remove items",
  removeItemsHint: "Tap an item in the list above to mark it for removal.",
  markedForRemoval: "Marked for removal",
  takenOff: "Will be taken off",
  historyHeading: "History",
  historyEmpty: "No admin changes yet.",
  historyYou: "You",
  historyLoading: "Loading…",
  historyOlder: "Load older",
  historyFailed: "The history could not be loaded.",
  historyRetry: "Try again",
} as const

const GENERIC_REFUSAL = "Something went wrong. Nothing was changed."

const CURRENCY_NAMES: Record<string, string> = Object.fromEntries([
  ["gold", "Gold"],
  ["diamonds", "Diamonds"],
  ...MATERIALS.map((material) => [material.id, material.name]),
])

export const adminCurrencyName = (currency: AdminCurrency): string =>
  CURRENCY_NAMES[currency] ?? currency

/** "+500 Gold" for a grant, "\u22122 Purity Stone" for a removal (a real minus sign). */
export const adminCurrencyPartText = (change: AdminCurrencyChange): string =>
  `${change.direction === "grant" ? "+" : "\u2212"}${change.amount} ${adminCurrencyName(change.currency)}`

/** The placeholder of an amount field: the largest amount one change may carry. */
export const adminAmountPlaceholder = (maxAmount: number): string => `max ${maxAmount}`

/** The reason counter, "12/500". */
export const adminNoteCounterText = (length: number, maxLength: number): string =>
  `${length}/${maxLength}`

/** "weapon" becomes "Weapon". */
export const adminSlotLabel = (slot: EquipSlot): string =>
  `${slot.charAt(0).toUpperCase()}${slot.slice(1)}`

const itemName = (baseId: string): string => getItemBase(baseId)?.displayName ?? baseId

/** "+1 Rare Sword +7": copies, rarity, item name and level of one grant line. */
export const adminGrantPartText = (grant: AdminItemGrant): string =>
  `+${grant.copies} ${RARITY_CONFIG[grant.rarity].label} ${itemName(grant.baseId)} +${grant.level}`

/** "Remove Epic Ring +3 (worn by Archer)": one item marked for removal. */
export const adminRemovalPartText = (item: {
  baseId: string
  rarity: Rarity
  level: number
  equippedHeroId: string | null
}): string => {
  const base = `Remove ${RARITY_CONFIG[item.rarity].label} ${itemName(item.baseId)} +${item.level}`
  if (item.equippedHeroId === null) return base
  const heroName = getHeroConfig(item.equippedHeroId)?.name ?? item.equippedHeroId
  return `${base} (worn by ${heroName})`
}

/** The part of a history entry the texts need (readonly, so a readonly store value fits). */
export interface HistoryChangeParts {
  readonly currencies: Readonly<AdminChangeDto["currencies"]>
  readonly itemsGranted: readonly Readonly<AdminItemRef>[]
  readonly itemsRemoved: readonly Readonly<AdminItemRef>[]
}

/**
 * The parts of one history entry, worded like the confirm step: currencies in display order with
 * their sign, then the granted items (copies of the same item merged into one line), then every
 * removed item on its own line.
 */
export const adminHistoryPartTexts = (change: HistoryChangeParts): string[] => {
  const parts: string[] = []
  for (const currency of ADMIN_CURRENCIES) {
    const delta = change.currencies[currency] ?? 0
    if (delta === 0) continue
    parts.push(
      adminCurrencyPartText({
        currency,
        direction: delta > 0 ? "grant" : "remove",
        amount: Math.abs(delta),
      })
    )
  }
  const grantLines = new Map<string, AdminItemGrant>()
  for (const item of change.itemsGranted) {
    const key = `${item.baseId}|${item.rarity}|${item.level}`
    const line = grantLines.get(key)
    if (line) line.copies += 1
    else
      grantLines.set(key, {
        baseId: item.baseId,
        rarity: item.rarity,
        level: item.level,
        copies: 1,
      })
  }
  for (const line of grantLines.values()) parts.push(adminGrantPartText(line))
  for (const item of change.itemsRemoved) {
    parts.push(adminRemovalPartText({ ...item, equippedHeroId: null }))
  }
  return parts
}

export const adminWornByText = (heroName: string): string => `Worn by ${heroName}`

/** The part of an `ApiFailure` the texts need (src/data must not import the API layer). */
export type AdminFailure =
  | { kind: "api"; body: ApiErrorBody }
  | { kind: "disabled" | "offline" | "timeout" | "unreachable" }

const apiErrorText = (body: ApiErrorBody): string => {
  const { code, details, fields } = body
  switch (code) {
    case "ADMIN_ONLY":
      return ADMIN_TEXTS.adminsOnly
    case "PLAYER_NOT_FOUND":
      return ADMIN_TEXTS.notFound
    case "BALANCE_TOO_LOW":
      if (details && "requested" in details) {
        return `Can't remove ${details.requested} ${adminCurrencyName(details.currency)}: the player has ${details.owned}. Nothing was changed.`
      }
      return GENERIC_REFUSAL
    case "BALANCE_TOO_HIGH":
      if (details && "max" in details) {
        return `Can't add that much ${adminCurrencyName(details.currency)}: the player has ${details.owned} (max ${details.max}). Nothing was changed.`
      }
      return GENERIC_REFUSAL
    case "ITEM_NOT_FOUND":
      return "An item to remove is no longer in the player's inventory. Find the player again."
    case "VALIDATION_FAILED": {
      const names = Object.keys(fields ?? {})
      const base = "Check the highlighted fields."
      return names.length > 0 ? `${base} (${names.join(", ")})` : base
    }
    case "RATE_LIMITED":
      return "Too many changes. Wait a moment."
    default:
      return GENERIC_REFUSAL
  }
}

/** The text for a failed admin call: the refusal table for server answers, player texts otherwise. */
export const adminErrorText = (failure: AdminFailure): string =>
  failure.kind === "api" ? apiErrorText(failure.body) : playerMessageFor(failure.kind)
