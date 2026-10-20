import { describe, expect, it } from "vitest"
import { playerMessageFor } from "@/data/playerMessages"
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
    "STAGE_LOCKED",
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
    expect(playerMessageFor("NOT_ENOUGH_SCROLLS")).toBe("Not enough rare scrolls.")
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
