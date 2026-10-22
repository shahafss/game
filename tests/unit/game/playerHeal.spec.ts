import { describe, expect, it } from "vitest"
import { Player } from "@/game/entities/Player"

// Feature 011 T012: Player.heal raises hp up to maxHp and says whether the integer HP changed.
// A full Player needs a rendering scene, so heal() runs against the two fields it touches.

const heal = (hp: number, maxHp: number, amount: number) => {
  const subject = { hp, maxHp }
  const changed = Player.prototype.heal.call(subject, amount)
  return { hp: subject.hp, changed }
}

describe("Player.heal", () => {
  it("raises hp and reports the change", () => {
    expect(heal(50, 100, 7)).toEqual({ hp: 57, changed: true })
  })

  it("never goes above maxHp", () => {
    expect(heal(98, 100, 10)).toEqual({ hp: 100, changed: true })
  })

  it("reports no change at full hp", () => {
    expect(heal(100, 100, 5)).toEqual({ hp: 100, changed: false })
  })

  it("reports no change for a zero heal", () => {
    expect(heal(40, 100, 0)).toEqual({ hp: 40, changed: false })
  })
})
