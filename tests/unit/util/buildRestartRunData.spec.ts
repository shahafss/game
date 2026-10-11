import { describe, it, expect } from "vitest"
import { buildRestartRunData } from "@/game/util/buildRestartRunData"
import { toStageId } from "@/types/ids"
import type { EquippedWeaponInfo } from "@/types/events"

const STAGE_ID = toStageId("stage_1")

const BOW_WEAPON: EquippedWeaponInfo = {
  weaponType: "bow",
  damage: 12,
  cooldown: 1000,
  range: 520,
}

describe("buildRestartRunData", () => {
  it("returns null when there is no stage", () => {
    const result = buildRestartRunData({
      stageId: null,
      difficulty: "normal",
      waveCount: 10,
      weapon: BOW_WEAPON,
    })

    expect(result).toBeNull()
  })

  it("returns null when the wave count is undefined", () => {
    const result = buildRestartRunData({
      stageId: STAGE_ID,
      difficulty: "normal",
      waveCount: undefined,
      weapon: BOW_WEAPON,
    })

    expect(result).toBeNull()
  })

  it("carries stage, difficulty, wave count and the run's weapon", () => {
    const result = buildRestartRunData({
      stageId: STAGE_ID,
      difficulty: "hard",
      waveCount: 10,
      weapon: BOW_WEAPON,
    })

    expect(result).toEqual({
      stageId: STAGE_ID,
      difficulty: "hard",
      waveCount: 10,
      equippedWeapon: BOW_WEAPON,
    })
  })

  it("omits equippedWeapon when the run had no weapon payload", () => {
    const result = buildRestartRunData({
      stageId: STAGE_ID,
      difficulty: "normal",
      waveCount: 10,
      weapon: null,
    })

    expect(result).not.toBeNull()
    expect(result).not.toHaveProperty("equippedWeapon")
  })

  it("never sets resumeSnapshot, because a restart always starts at wave 1", () => {
    const withWeapon = buildRestartRunData({
      stageId: STAGE_ID,
      difficulty: "normal",
      waveCount: 10,
      weapon: BOW_WEAPON,
    })
    const withoutWeapon = buildRestartRunData({
      stageId: STAGE_ID,
      difficulty: "normal",
      waveCount: 10,
      weapon: null,
    })

    expect(withWeapon).not.toHaveProperty("resumeSnapshot")
    expect(withoutWeapon).not.toHaveProperty("resumeSnapshot")
  })

  it("passes a bare-handed weapon through unchanged", () => {
    const bareHands: EquippedWeaponInfo = {
      weaponType: "none",
      damage: 0,
      cooldown: 1000,
      range: 260,
    }

    const result = buildRestartRunData({
      stageId: STAGE_ID,
      difficulty: "normal",
      waveCount: 10,
      weapon: bareHands,
    })

    expect(result?.equippedWeapon).toEqual(bareHands)
  })
})
