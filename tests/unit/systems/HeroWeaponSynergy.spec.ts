import { describe, it, expect } from "vitest"
import { applyHeroWeaponSynergy } from "@/game/systems/HeroWeaponSynergy"
import { BASIC_ATTACK_CONFIG, cloneBasicAttackStats } from "@/data/basicAttack.config"

describe("applyHeroWeaponSynergy", () => {
  it("warrior + sword widens the sword hit radius by 30% (140 -> 182)", () => {
    const stats = cloneBasicAttackStats("sword")
    const label = applyHeroWeaponSynergy("warrior", "sword", stats)
    expect(label).not.toBeNull()
    expect(stats.range).toBeCloseTo(182, 6)
    expect(stats.cooldownMs).toBe(BASIC_ATTACK_CONFIG.sword.cooldownMs)
    expect(stats.count).toBe(BASIC_ATTACK_CONFIG.sword.count)
  })

  it("archer + bow adds one pierce", () => {
    const stats = cloneBasicAttackStats("bow")
    expect(applyHeroWeaponSynergy("archer", "bow", stats)).not.toBeNull()
    expect(stats.piercing).toBe(BASIC_ATTACK_CONFIG.bow.piercing + 1)
  })

  it("archer + bow keeps infinite pierce infinite", () => {
    const stats = { ...cloneBasicAttackStats("bow"), piercing: -1 }
    applyHeroWeaponSynergy("archer", "bow", stats)
    expect(stats.piercing).toBe(-1)
  })

  it("mage + staff adds one bolt", () => {
    const stats = cloneBasicAttackStats("staff")
    expect(applyHeroWeaponSynergy("mage", "staff", stats)).not.toBeNull()
    expect(stats.count).toBe(BASIC_ATTACK_CONFIG.staff.count + 1)
  })

  it("returns null and leaves the stats alone without a match", () => {
    const stats = cloneBasicAttackStats("sword")
    expect(applyHeroWeaponSynergy("mage", "sword", stats)).toBeNull()
    expect(stats).toEqual(BASIC_ATTACK_CONFIG.sword)
  })
})
