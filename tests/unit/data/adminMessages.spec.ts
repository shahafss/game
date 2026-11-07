import { describe, it, expect } from "vitest"
import {
  ADMIN_TEXTS,
  adminCurrencyName,
  adminCurrencyPartText,
  adminErrorText,
  adminGrantPartText,
  adminHistoryPartTexts,
  adminRemovalPartText,
  adminSlotLabel,
  adminWornByText,
} from "@/data/adminMessages"
import type { AdminFailure } from "@/data/adminMessages"
import type { AdminChangeDto } from "@/types/admin"
import type { ApiErrorBody } from "@/types/api"

// Feature 024 T008 (contracts/admin-ui.md "Behaviour"): every refusal row, with sample details.

const apiFailure = (body: Partial<ApiErrorBody> & Pick<ApiErrorBody, "code">): AdminFailure => ({
  kind: "api",
  body: { message: "raw server text", ...body },
})

describe("adminErrorText", () => {
  it("ADMIN_ONLY", () => {
    expect(adminErrorText(apiFailure({ code: "ADMIN_ONLY" }))).toBe("Admins only.")
  })

  it("PLAYER_NOT_FOUND", () => {
    expect(adminErrorText(apiFailure({ code: "PLAYER_NOT_FOUND" }))).toBe("No account was found.")
  })

  it("BALANCE_TOO_LOW names the currency and both amounts", () => {
    const text = adminErrorText(
      apiFailure({
        code: "BALANCE_TOO_LOW",
        details: { currency: "gold", owned: 120, requested: 500 },
      })
    )
    expect(text).toBe("Can't remove 500 Gold: the player has 120. Nothing was changed.")
  })

  it("BALANCE_TOO_LOW uses the material's name", () => {
    const text = adminErrorText(
      apiFailure({
        code: "BALANCE_TOO_LOW",
        details: { currency: "purity_stone", owned: 1, requested: 2 },
      })
    )
    expect(text).toBe("Can't remove 2 Purity Stone: the player has 1. Nothing was changed.")
  })

  it("BALANCE_TOO_HIGH names the currency, the balance and the maximum", () => {
    const text = adminErrorText(
      apiFailure({
        code: "BALANCE_TOO_HIGH",
        details: { currency: "diamonds", owned: 2_147_483_000, max: 2_147_483_647 },
      })
    )
    expect(text).toBe(
      "Can't add that much Diamonds: the player has 2147483000 (max 2147483647). Nothing was changed."
    )
  })

  it("falls back to the generic text when a balance refusal has no details", () => {
    expect(adminErrorText(apiFailure({ code: "BALANCE_TOO_LOW" }))).toBe(
      "Something went wrong. Nothing was changed."
    )
  })

  it("ITEM_NOT_FOUND", () => {
    expect(adminErrorText(apiFailure({ code: "ITEM_NOT_FOUND" }))).toBe(
      "An item to remove is no longer in the player's inventory. Find the player again."
    )
  })

  it("VALIDATION_FAILED without fields", () => {
    expect(adminErrorText(apiFailure({ code: "VALIDATION_FAILED" }))).toBe(
      "Check the highlighted fields."
    )
  })

  it("VALIDATION_FAILED lists the field names the server sent", () => {
    expect(
      adminErrorText(
        apiFailure({
          code: "VALIDATION_FAILED",
          fields: { query: "must be shorter", note: "required" },
        })
      )
    ).toBe("Check the highlighted fields. (query, note)")
  })

  it("RATE_LIMITED", () => {
    expect(adminErrorText(apiFailure({ code: "RATE_LIMITED" }))).toBe(
      "Too many changes. Wait a moment."
    )
  })

  it("any other code", () => {
    expect(adminErrorText(apiFailure({ code: "INTERNAL" }))).toBe(
      "Something went wrong. Nothing was changed."
    )
    expect(adminErrorText(apiFailure({ code: "SESSION_INVALID" }))).toBe(
      "Something went wrong. Nothing was changed."
    )
  })

  it("never shows the server's own text", () => {
    expect(adminErrorText(apiFailure({ code: "INTERNAL", message: "stack trace" }))).not.toContain(
      "stack trace"
    )
  })

  it("explains a transport failure in the player texts", () => {
    expect(adminErrorText({ kind: "offline" })).toContain("offline")
    expect(adminErrorText({ kind: "unreachable" })).toContain("Can't reach the game server")
    expect(adminErrorText({ kind: "timeout" })).toContain("Can't reach the game server")
  })
})

describe("admin texts", () => {
  it("has the texts of the contract", () => {
    expect(ADMIN_TEXTS.title).toBe("Admin panel")
    expect(ADMIN_TEXTS.entry).toBe("Admin panel")
    expect(ADMIN_TEXTS.adminsOnly).toBe("Admins only.")
    expect(ADMIN_TEXTS.queryLabel).toBe("Account id or email")
    expect(ADMIN_TEXTS.find).toBe("Find")
    expect(ADMIN_TEXTS.notFound).toBe("No account was found.")
    expect(ADMIN_TEXTS.guest).toBe("Guest")
    expect(ADMIN_TEXTS.adminTag).toBe("Admin")
  })

  it("names the currencies", () => {
    expect(adminCurrencyName("gold")).toBe("Gold")
    expect(adminCurrencyName("diamonds")).toBe("Diamonds")
    expect(adminCurrencyName("scroll_low")).toBe("Low Upgrade Scroll")
    expect(adminCurrencyName("enhancement_stone")).toBe("Enhancement Stone")
  })

  it("labels a slot and a worn item", () => {
    expect(adminSlotLabel("weapon")).toBe("Weapon")
    expect(adminSlotLabel("amulet")).toBe("Amulet")
    expect(adminWornByText("Archer")).toBe("Worn by Archer")
  })
})

describe("adminCurrencyPartText", () => {
  it("shows a grant with a plus sign and a removal with a minus sign", () => {
    expect(adminCurrencyPartText({ currency: "gold", direction: "grant", amount: 500 })).toBe(
      "+500 Gold"
    )
    expect(
      adminCurrencyPartText({ currency: "purity_stone", direction: "remove", amount: 2 })
    ).toBe("\u22122 Purity Stone")
  })
})

describe("the change texts", () => {
  it("has the texts the contract names", () => {
    expect(ADMIN_TEXTS.applied).toBe("Change applied.")
    expect(ADMIN_TEXTS.noAnswer).toBe("No answer from the server. Apply again to retry.")
    expect(ADMIN_TEXTS.applyAgain).toBe("Apply again")
    expect(ADMIN_TEXTS.discard).toBe("Discard")
  })
})

describe("the item part texts", () => {
  it("lists a grant as copies, rarity, name and level", () => {
    expect(adminGrantPartText({ baseId: "dex_sword", rarity: "rare", level: 7, copies: 1 })).toBe(
      "+1 Rare Sword of Dexterity +7"
    )
    expect(
      adminGrantPartText({ baseId: "dex_sword", rarity: "legendary", level: 0, copies: 3 })
    ).toBe("+3 Legendary Sword of Dexterity +0")
  })

  it("lists a removal with who wears the item", () => {
    expect(
      adminRemovalPartText({
        baseId: "dex_sword",
        rarity: "epic",
        level: 3,
        equippedHeroId: "archer",
      })
    ).toBe("Remove Epic Sword of Dexterity +3 (worn by Archer)")
    expect(
      adminRemovalPartText({ baseId: "dex_sword", rarity: "epic", level: 3, equippedHeroId: null })
    ).toBe("Remove Epic Sword of Dexterity +3")
  })

  it("falls back to the raw ids for a base or hero the client does not know", () => {
    expect(
      adminRemovalPartText({ baseId: "gone", rarity: "common", level: 1, equippedHeroId: "ghost" })
    ).toBe("Remove Common gone +1 (worn by ghost)")
  })

  it("has the item form texts", () => {
    expect(ADMIN_TEXTS.markedForRemoval).toBe("Marked for removal")
    expect(ADMIN_TEXTS.takenOff).toBe("Will be taken off")
    expect(ADMIN_TEXTS.add).toBe("Add")
  })
})

// Feature 024 T015: the parts of a history entry read like the confirm step.
describe("adminHistoryPartTexts", () => {
  const change = (overrides: Partial<AdminChangeDto> = {}): AdminChangeDto => ({
    requestId: "6f1c0b2e-8f4a-4b6e-9d1a-5c7e2f3a4b5c",
    at: "2026-11-02T10:00:00.000Z",
    adminAccountId: "9b2e5c1a-1d3f-4b7a-8c9e-2f4a6b8c0d1e",
    note: "Reason",
    currencies: {},
    itemsGranted: [],
    itemsRemoved: [],
    ...overrides,
  })
  const ref = (itemId: string, rarity: "rare" | "epic", level: number, baseId = "dex_sword") => ({
    itemId,
    baseId,
    rarity,
    level,
  })

  it("lists currencies with a sign in display order, then grants, then removals", () => {
    const parts = adminHistoryPartTexts(
      change({
        currencies: { purity_stone: -2, diamonds: 30, gold: 500 },
        itemsGranted: [ref("a", "rare", 7)],
        itemsRemoved: [ref("b", "epic", 3, "dex_vest")],
      })
    )
    expect(parts).toEqual([
      "+500 Gold",
      "+30 Diamonds",
      "\u22122 Purity Stone",
      "+1 Rare Sword of Dexterity +7",
      "Remove Epic Vest of Dexterity +3",
    ])
  })

  it("merges copies of the same grant into one line", () => {
    const parts = adminHistoryPartTexts(
      change({
        itemsGranted: [ref("a", "rare", 7), ref("b", "rare", 7), ref("c", "epic", 7)],
      })
    )
    expect(parts).toEqual(["+2 Rare Sword of Dexterity +7", "+1 Epic Sword of Dexterity +7"])
  })

  it("lists every removed item on its own line and skips a zero currency", () => {
    const parts = adminHistoryPartTexts(
      change({
        currencies: { gold: 0 },
        itemsRemoved: [ref("a", "rare", 7), ref("b", "rare", 7)],
      })
    )
    expect(parts).toEqual([
      "Remove Rare Sword of Dexterity +7",
      "Remove Rare Sword of Dexterity +7",
    ])
  })

  it("has the history texts", () => {
    expect(ADMIN_TEXTS.historyHeading).toBe("History")
    expect(ADMIN_TEXTS.historyYou).toBe("You")
    expect(ADMIN_TEXTS.historyOlder).toBe("Load older")
  })
})
