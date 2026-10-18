import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { PaperDollView } from "@/components/meta/PaperDollView"
import { useGameState } from "@/composables/useGameState"
import { toItemId } from "@/types/ids"
import type { Item } from "@/types/item"
import { resetPlayerState, seedPlayerState } from "../../helpers/playerStateFixture"

// Feature 007 T083 (R17): while a run is on another device, the paper doll shows the hero browsed
// in the hero carousel (its slots and theme). Without view-only it shows the server's hero.

vi.mock("@/api/player", () => ({ sendAction: vi.fn(), getPlayerState: vi.fn() }))

const sword: Item = {
  id: toItemId("sword-1"),
  baseId: "iron_sword",
  slot: "weapon",
  rarity: "common",
  level: 1,
  baseStats: { atk: 10, def: 0, moveSpeed: 0, hp: 0, attackSpeed: 0, critChance: 0, critDmg: 0 },
  investedDiamonds: 0,
  weaponType: "sword",
}

const RUN_ON_OTHER_DEVICE = { runId: "run-1", sameDevice: false, lockedItemIds: [] }

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  resetPlayerState()
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

const hasEmptyWeaponSlot = (wrapper: VueWrapper): boolean =>
  wrapper.find('button[title="Equip Weapon"]').exists()

describe("PaperDollView", () => {
  it("shows the server's hero: its theme and its equipped weapon", () => {
    seedPlayerState({
      inventory: [sword],
      heroEquipment: { warrior: { weapon: sword.id } },
    })
    mountedWrapper = mount(PaperDollView)

    expect(mountedWrapper.text()).toContain("Warrior")
    expect(hasEmptyWeaponSlot(mountedWrapper)).toBe(false)
  })

  it("shows the browsed hero's slots and theme while view-only", async () => {
    seedPlayerState({
      inventory: [sword],
      heroEquipment: { warrior: { weapon: sword.id } },
      activeRunRef: RUN_ON_OTHER_DEVICE,
    })
    mountedWrapper = mount(PaperDollView)

    useGameState().browseHero("mage")
    await flushPromises()

    expect(mountedWrapper.text()).toContain("Mage")
    expect(mountedWrapper.text()).not.toContain("Warrior")
    expect(hasEmptyWeaponSlot(mountedWrapper)).toBe(true)
  })
})
