import { describe, expect, it } from "vitest"
import { playerMessageFor, wrongClassMessage } from "@/data/playerMessages"
import type { ActionErrorKind } from "@/data/playerMessages"

// Feature 007 T023: the only place where a refused or failed player action becomes player text.
// Raw server text is never displayed.

describe("playerMessageFor", () => {
  const REFUSALS: ActionErrorKind[] = [
    "ITEM_NOT_FOUND",
    "NOT_ENOUGH_GOLD",
    "NOT_ENOUGH_DIAMONDS",
    "NOT_ENOUGH_SCROLLS",
    "NOT_ENOUGH_POINTS",
    "NODE_LOCKED",
    "NODE_MAXED",
    "NODE_FORK_LOCKED",
    "STAGE_LOCKED",
    "HARD_LOCKED", // feature 042
    "MAX_LEVEL",
    "INVALID_ACTION",
    "RATE_LIMITED",
  ]

  it.each(REFUSALS)("has its own text for %s", (kind) => {
    const message = playerMessageFor(kind)

    expect(message.length).toBeGreaterThan(0)
    expect(message).not.toBe(playerMessageFor("INTERNAL"))
    expect(message).not.toContain(kind)
  })

  it("words the two new currency refusals (feature 010)", () => {
    expect(playerMessageFor("NOT_ENOUGH_GOLD")).toBe("Not enough gold.")
    expect(playerMessageFor("NOT_ENOUGH_SCROLLS")).toBe(
      "You don't have enough scrolls of the rank this item needs."
    )
  })

  // Feature 011 T005 (contracts/player-api.md "New error codes")
  it("words the five enhancement refusals", () => {
    expect(playerMessageFor("ITEM_NOT_ENHANCEABLE")).toBe("Jewelry can't be enhanced.")
    expect(playerMessageFor("ITEM_ALREADY_ENHANCED")).toBe(
      "This item already has options. Reset it with a Purity Stone first."
    )
    expect(playerMessageFor("ITEM_NOT_ENHANCED")).toBe("This item has no options to reset.")
    expect(playerMessageFor("NOT_ENOUGH_STONES")).toBe("You need an Enhancement Stone.")
    expect(playerMessageFor("NOT_ENOUGH_PURITY_STONES")).toBe("You need a Purity Stone.")
  })

  it("uses a different text for each refusal", () => {
    const messages = REFUSALS.map((kind) => playerMessageFor(kind))

    expect(new Set(messages).size).toBe(messages.length)
  })

  it("tells the player to reconnect when the server can't be reached", () => {
    expect(playerMessageFor("unreachable")).toMatch(/connection/i)
    expect(playerMessageFor("timeout")).toBe(playerMessageFor("unreachable"))
    expect(playerMessageFor("offline")).toMatch(/offline/i)
  })

  it("says so when the game has no server", () => {
    expect(playerMessageFor("disabled")).toBe("This version can't connect to the game server.")
  })

  it("falls back to a generic text for a code it has no text for", () => {
    expect(playerMessageFor("EMAIL_TAKEN")).toBe(playerMessageFor("INTERNAL"))
    expect(playerMessageFor("INTERNAL")).toBe("Something went wrong. Try again.")
  })

  it("has texts for the two local refusals", () => {
    expect(playerMessageFor("busy")).toMatch(/wait/i)
    expect(playerMessageFor("not-ready")).toMatch(/loading/i)
  })
})

// Feature 031 T003 (research R3, R4)
describe("class-locked equipment texts", () => {
  it("words the wrong-class refusal", () => {
    expect(playerMessageFor("ITEM_WRONG_CLASS")).toBe("This hero can't wear that item.")
  })

  it("names the class in the specific message", () => {
    expect(wrongClassMessage("Archer")).toBe("Only the Archer can wear this.")
  })
})
