import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { HERO_NAME_BANNER_HEIGHT, PaperDollView } from "@/components/meta/PaperDollView"
import { getGlowStyle } from "@/styles/tokens"
import { useGameState } from "@/composables/useGameState"
import { createItem } from "@/data/itemFactory"
import { itemIconUrl } from "@/assets/items"
import { itemArtKey } from "@/itemArt/art"
import { toItemId } from "@/types/ids"
import type { ItemId } from "@/types/ids"
import type { EquipSlot, Item } from "@/types/item"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

// Feature 007 T083 (R17): while a run is on another device, the paper doll shows the hero browsed
// in the hero carousel (its slots and theme). Without view-only it shows the server's hero.

const sendActionMock = vi.hoisted(() => vi.fn())
vi.mock("@/api/player", () => ({ sendAction: sendActionMock, getPlayerState: vi.fn() }))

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
  sendActionMock.mockReset()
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

// Feature 017 T025 (research R12, R16, FR-026): the hero picture is one HeroRigCanvas fed with the
// shown hero's inventory and equipment. The SVG paper doll and its parts are gone.
describe("PaperDollView hero canvas", () => {
  const rigCanvas = (wrapper: VueWrapper) => wrapper.findAll('[data-testid="hero-rig-canvas"]')

  it("holds one hero canvas with the shown hero's id and looks", () => {
    const dexSword = createItem({
      id: toItemId("dex-sword-1"),
      baseId: "dex_sword",
      rarity: "common",
    })
    seedPlayerState({
      inventory: [dexSword],
      heroEquipment: { warrior: { weapon: dexSword.id } },
    })
    mountedWrapper = mount(PaperDollView)

    const canvases = rigCanvas(mountedWrapper)
    expect(canvases).toHaveLength(1)
    expect(canvases[0].attributes("data-hero")).toBe("warrior")
    expect(canvases[0].attributes("data-look-weapon")).toBe("sword")
    expect(canvases[0].attributes("data-look-armor")).toBe("none")
  })

  it("switches the canvas to the browsed hero's id and looks", async () => {
    seedPlayerState({
      inventory: [sword],
      heroEquipment: { warrior: { weapon: sword.id } },
      activeRunRef: RUN_ON_OTHER_DEVICE,
    })
    mountedWrapper = mount(PaperDollView)

    useGameState().browseHero("mage")
    await flushPromises()

    const canvases = rigCanvas(mountedWrapper)
    expect(canvases).toHaveLength(1)
    expect(canvases[0].attributes("data-hero")).toBe("mage")
    expect(canvases[0].attributes("data-look-weapon")).toBe("none")
  })

  // Feature 017 T038 (research R17, plan review W4): happy-dom has no layout, so the style values
  // are asserted. The hero's box ends above the name banner: the composite's bottom inset is the
  // banner's height, from one shared constant.
  it("keeps the whole hero above the name banner through one shared height", () => {
    mountedWrapper = mount(PaperDollView)

    const composite = mountedWrapper.get('[data-testid="hero-composite"]')
    const banner = mountedWrapper.get('[data-testid="hero-name-banner"]')
    expect(HERO_NAME_BANNER_HEIGHT).toMatch(/rem$/)
    expect((composite.element as HTMLElement).style.paddingBottom).toBe(HERO_NAME_BANNER_HEIGHT)
    expect((banner.element as HTMLElement).style.height).toBe(HERO_NAME_BANNER_HEIGHT)
  })

  it("has no SVG paper doll parts left", () => {
    mountedWrapper = mount(PaperDollView)

    expect(mountedWrapper.find("[data-part-type]").exists()).toBe(false)
    expect(mountedWrapper.find('[data-testid="hero-item-glow"]').exists()).toBe(false)
  })
})

// Feature 008 T010 (research R7): seven slot cards. Left Weapon, Amulet, Gloves; right Armor,
// Ring, Boots; Helmet centred above the hero portrait; no locked placeholders.
describe("PaperDollView with seven slots", () => {
  const helmet = createItem({ id: toItemId("helmet-1"), baseId: "plate_helm", rarity: "common" })
  const gloves = createItem({
    id: toItemId("gloves-1"),
    baseId: "leather_gloves",
    rarity: "common",
  })

  const columnText = (wrapper: VueWrapper, column: "left" | "center" | "right"): string =>
    wrapper.get(`[data-testid="slot-column-${column}"]`).text()

  it("shows the seven slot cards with their labels", () => {
    mountedWrapper = mount(PaperDollView)

    for (const label of ["Weapon", "Armor", "Helmet", "Gloves", "Boots", "Amulet", "Ring"]) {
      expect(mountedWrapper.find(`button[title="Equip ${label}"]`).exists(), label).toBe(true)
    }
  })

  it("puts Weapon, Amulet and Gloves on the left, in that order", () => {
    mountedWrapper = mount(PaperDollView)

    const left = columnText(mountedWrapper, "left")
    expect(left.indexOf("Weapon")).toBeGreaterThanOrEqual(0)
    expect(left.indexOf("Amulet")).toBeGreaterThan(left.indexOf("Weapon"))
    expect(left.indexOf("Gloves")).toBeGreaterThan(left.indexOf("Amulet"))
    expect(left).not.toMatch(/Armor|Ring|Boots|Helmet/)
  })

  it("puts Armor, Ring and Boots on the right, in that order", () => {
    mountedWrapper = mount(PaperDollView)

    const right = columnText(mountedWrapper, "right")
    expect(right.indexOf("Armor")).toBeGreaterThanOrEqual(0)
    expect(right.indexOf("Ring")).toBeGreaterThan(right.indexOf("Armor"))
    expect(right.indexOf("Boots")).toBeGreaterThan(right.indexOf("Ring"))
    expect(right).not.toMatch(/Weapon|Amulet|Gloves|Helmet/)
  })

  it("centres the Helmet above the hero portrait", () => {
    mountedWrapper = mount(PaperDollView)

    const center = columnText(mountedWrapper, "center")
    expect(center).toContain("Helmet")
    expect(center.indexOf("Helmet")).toBeLessThan(center.indexOf("Warrior"))
    expect(columnText(mountedWrapper, "left")).not.toContain("Helmet")
    expect(columnText(mountedWrapper, "right")).not.toContain("Helmet")
  })

  it("has no locked slot cards", () => {
    mountedWrapper = mount(PaperDollView)

    expect(mountedWrapper.text()).not.toContain("🔒")
  })

  const mountAttached = (): VueWrapper => {
    mountedWrapper = mount(PaperDollView, { attachTo: document.body })
    return mountedWrapper
  }

  const pickerText = (): string => document.body.textContent ?? ""

  const pickerRowNamed = (name: string): HTMLElement | undefined =>
    Array.from(document.body.querySelectorAll<HTMLElement>("span")).find(
      (span) => span.textContent === name
    )

  it("opens the slot picker for the Helmet card and lists only helmets", async () => {
    seedPlayerState({ inventory: [helmet, gloves, sword] })
    const wrapper = mountAttached()

    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    expect(pickerText()).toContain("Select Helmet")
    expect(pickerText()).toContain("Plate Helm")
    expect(pickerText()).not.toContain("Leather Gloves")
    expect(pickerText()).not.toContain("iron_sword")
  })

  // Feature 008 T021 (FR-009): the picker is teleported to <body>, outside NavigationShell's
  // stacking context, so its backdrop covers the bottom tab bar and every row is tappable.
  it("renders the open slot picker under document.body, not inside the component root", async () => {
    seedPlayerState({ inventory: [helmet] })
    const wrapper = mountAttached()

    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    expect(pickerText()).toContain("Select Helmet")
    expect(wrapper.text()).not.toContain("Select Helmet")
    expect(wrapper.element.contains(pickerRowNamed("Select Helmet") ?? null)).toBe(false)
    expect(document.body.contains(pickerRowNamed("Select Helmet") ?? null)).toBe(true)
  })

  it("removes the teleported picker when it is closed", async () => {
    seedPlayerState({ inventory: [helmet] })
    const wrapper = mountAttached()
    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    const closeButton = Array.from(document.body.querySelectorAll("button")).find(
      (button) => button.textContent === "✕"
    )
    closeButton?.click()
    await flushPromises()

    expect(pickerText()).not.toContain("Select Helmet")
  })

  // Feature 008 T023 (US5/AC2): picker rows show the catalog display name and the item's icon.
  it("shows the catalog display name in picker rows, not the base id", async () => {
    seedPlayerState({ inventory: [helmet] })
    const wrapper = mountAttached()

    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    expect(pickerRowNamed("Plate Helm")).toBeDefined()
    expect(pickerText()).not.toContain("plate helm")
  })

  it("falls back to the base id for an item the catalog does not know", async () => {
    const unknown: Item = { ...helmet, id: toItemId("mystery-1"), baseId: "mystery_helm" }
    seedPlayerState({ inventory: [unknown] })
    const wrapper = mountAttached()

    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    expect(pickerRowNamed("mystery_helm")).toBeDefined()
  })

  // Feature 025 T011: every base has a picture; the picker shows the same one as the tile.
  const pickerImageSrc = (): string | null =>
    document.body.querySelector('[data-testid="picker-item-icon"] img')?.getAttribute("src") ?? null

  it("shows the tile's picture for a helmet in the picker, and no slot outline", async () => {
    seedPlayerState({ inventory: [helmet] })
    const wrapper = mountAttached()

    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    expect(pickerImageSrc()).toBe(itemIconUrl(itemArtKey(helmet.baseId, helmet.rarity)))
    expect(document.body.querySelector('[data-slot-icon="helmet"]')).toBeNull()
    expect(document.body.querySelector('[data-testid="picker-item-icon"] svg')).toBeNull()
    expect(pickerText()).not.toContain("⚙")
  })

  it("shows the rarity's picture on each picker row, as the tile does", async () => {
    const rare: Item = { ...helmet, id: toItemId("helm-rare"), rarity: "rare" }
    const epic: Item = { ...helmet, id: toItemId("helm-epic"), rarity: "epic" }
    seedPlayerState({ inventory: [rare, epic] })
    const wrapper = mountAttached()

    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    const sources = Array.from(
      document.body.querySelectorAll('[data-testid="picker-item-icon"] img')
    ).map((image) => image.getAttribute("src"))
    expect(sources).toEqual([
      itemIconUrl(itemArtKey("plate_helm", "rare")),
      itemIconUrl(itemArtKey("plate_helm", "epic")),
    ])
    expect(sources[0]).not.toBe(sources[1])
  })

  it("falls back to the fallback picture when a picker picture fails", async () => {
    seedPlayerState({ inventory: [helmet] })
    const wrapper = mountAttached()

    await wrapper.get('button[title="Equip Helmet"]').trigger("click")
    const image = document.body.querySelector('[data-testid="picker-item-icon"] img')
    image?.dispatchEvent(new Event("error"))

    expect(image?.getAttribute("src")).toBe(itemIconUrl("fallback"))
  })

  it("shows the weapon picture for a catalog weapon in the picker", async () => {
    const dexSword = createItem({
      id: toItemId("dex-sword-1"),
      baseId: "dex_sword",
      rarity: "common",
    })
    seedPlayerState({ inventory: [dexSword] })
    const wrapper = mountAttached()

    await wrapper.get('button[title="Equip Weapon"]').trigger("click")

    expect(pickerRowNamed("Sword of Dexterity")).toBeDefined()
    expect(pickerImageSrc()).toBe(itemIconUrl("dex_sword"))
  })

  it("shows the fallback picture for an unknown base in the picker", async () => {
    const unknown: Item = { ...helmet, id: toItemId("mystery-2"), baseId: "mystery_helm" }
    seedPlayerState({ inventory: [unknown] })
    const wrapper = mountAttached()

    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    expect(pickerImageSrc()).toBe(itemIconUrl("fallback"))
  })

  it("equips the helmet that is tapped in the picker", async () => {
    seedPlayerState({ inventory: [helmet, gloves, sword] })
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({
          inventory: [helmet, gloves, sword],
          heroEquipment: { warrior: { helmet: helmet.id } },
        }),
        result: { kind: "ok" },
      },
    })
    const wrapper = mountAttached()
    await wrapper.get('button[title="Equip Helmet"]').trigger("click")

    pickerRowNamed("Plate Helm")?.click()
    await flushPromises()

    expect(sendActionMock).toHaveBeenCalledTimes(1)
    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "equip",
      itemId: helmet.id,
      heroId: "warrior",
    })
  })
})

// Feature 031 T010 (US2 AS1, AS3, AS4, AS5, research R6): the slot picker lists only what the
// shown hero can wear, plus the item it already wears in the slot.
describe("PaperDollView slot picker class filter", () => {
  const item = (id: string, baseId: string): Item =>
    createItem({ id: toItemId(id), baseId, rarity: "common" })
  const plateHelm = item("pf-plate", "plate_helm")
  const leatherCap = item("pf-cap", "leather_cap")
  const clothHood = item("pf-hood", "cloth_hood")

  const mountAttached = (): VueWrapper => {
    mountedWrapper = mount(PaperDollView, { attachTo: document.body })
    return mountedWrapper
  }
  const pickerText = (): string => document.body.textContent ?? ""
  const rowCount = (): number =>
    document.body.querySelectorAll('[data-testid="picker-item-icon"]').length
  const emptyClassText = (): string | undefined =>
    document.body.querySelector('[data-testid="picker-empty-class"]')?.textContent?.trim()
  const openPicker = async (wrapper: VueWrapper, label: string): Promise<void> => {
    await wrapper.get(`button[title="Equip ${label}"]`).trigger("click")
  }

  it("lists only the Plate helm for the Warrior", async () => {
    seedPlayerState({ inventory: [plateHelm, leatherCap, clothHood] })
    const wrapper = mountAttached()

    await openPicker(wrapper, "Helmet")

    expect(rowCount()).toBe(1)
    expect(pickerText()).toContain("Plate Helm")
    expect(pickerText()).not.toContain("Leather Cap")
    expect(pickerText()).not.toContain("Cloth Hood")
  })

  it("says no helmets fit when the slot has items but none for this hero", async () => {
    seedPlayerState({ inventory: [leatherCap, clothHood] })
    const wrapper = mountAttached()

    await openPicker(wrapper, "Helmet")

    expect(rowCount()).toBe(0)
    expect(emptyClassText()).toBe("No helmets this hero can wear.")
  })

  it("keeps the existing empty text when the inventory has no helmet at all", async () => {
    seedPlayerState({ inventory: [] })
    const wrapper = mountAttached()

    await openPicker(wrapper, "Helmet")

    expect(pickerText()).toContain("No helmet items in inventory.")
    expect(emptyClassText()).toBeUndefined()
  })

  it("lists a legacy wrong-class item the hero wears, marked equipped, and unequips on tap", async () => {
    seedPlayerState({
      inventory: [leatherCap, plateHelm],
      heroEquipment: { warrior: { helmet: leatherCap.id } },
    })
    sendActionMock.mockResolvedValue({
      ok: true,
      data: {
        state: buildPlayerStateDto({
          inventory: [leatherCap, plateHelm],
          heroEquipment: { warrior: {} },
        }),
        result: { kind: "ok" },
      },
    })
    const wrapper = mountAttached()

    // The helmet slot is filled, so the worn item's tile opens the picker.
    await wrapper.get('[data-testid="slot-column-center"] img').trigger("click")

    expect(rowCount()).toBe(2)
    expect(pickerText()).toContain("Leather Cap")
    expect(pickerText()).toContain("Equipped ✓")
    const capRow = Array.from(document.body.querySelectorAll<HTMLElement>("span")).find(
      (span) => span.textContent === "Leather Cap"
    )
    capRow?.click()
    await flushPromises()

    expect(sendActionMock.mock.calls[0][1]).toEqual({
      type: "unequip",
      heroId: "warrior",
      slot: "helmet",
    })
  })

  it("lists every ring and amulet for each hero", async () => {
    const ring = item("pf-ring", "might_ring")
    const dexRing = item("pf-ring2", "dex_ring")
    const amulet = item("pf-amulet", "dex_amulet")
    for (const heroId of ["warrior", "archer", "mage"]) {
      seedPlayerState({ inventory: [ring, dexRing, amulet], selectedHeroId: heroId })
      const wrapper = mountAttached()

      await openPicker(wrapper, "Ring")
      expect(rowCount(), `${heroId} rings`).toBe(2)
      wrapper.unmount()

      const amuletWrapper = mountAttached()
      await openPicker(amuletWrapper, "Amulet")
      expect(rowCount(), `${heroId} amulets`).toBe(1)
      amuletWrapper.unmount()
    }
  })

  it("re-filters at once when the shown hero changes", async () => {
    seedPlayerState({ inventory: [plateHelm, clothHood] })
    const wrapper = mountAttached()
    await openPicker(wrapper, "Helmet")
    expect(pickerText()).toContain("Plate Helm")

    seedPlayerState({ inventory: [plateHelm, clothHood], selectedHeroId: "mage" })
    await flushPromises()

    expect(pickerText()).toContain("Cloth Hood")
    expect(pickerText()).not.toContain("Plate Helm")
  })

  it.each<[string, string, string]>([
    ["Weapon", "dex_bow", "No weapons this hero can wear."],
    ["Armor", "cloth_robe", "No armor this hero can wear."],
    ["Helmet", "cloth_hood", "No helmets this hero can wear."],
    ["Gloves", "cloth_wraps", "No gloves this hero can wear."],
    ["Boots", "cloth_sandals", "No boots this hero can wear."],
  ])("uses the plural noun for the %s slot", async (label, baseId, expectedText) => {
    seedPlayerState({ inventory: [item(`pf-${baseId}`, baseId)] })
    const wrapper = mountAttached()

    await openPicker(wrapper, label)

    expect(emptyClassText()).toBe(expectedText)
  })
})

// Feature 031 (reason: feature 031 removes the set line and the star marker).
describe("PaperDollView has no set line and no class match markers", () => {
  it("draws no set row", () => {
    seedPlayerState()
    mountedWrapper = mount(PaperDollView)

    expect(mountedWrapper.find('[data-testid="class-set-row"]').exists()).toBe(false)
    expect(mountedWrapper.find('[data-testid="class-set-line"]').exists()).toBe(false)
  })

  it("draws no marker on worn slots", () => {
    const helm = createItem({ id: toItemId("own-helm"), baseId: "plate_helm", rarity: "common" })
    const amulet = createItem({ id: toItemId("amulet-1"), baseId: "dex_amulet", rarity: "common" })
    seedPlayerState({
      inventory: [helm, amulet],
      heroEquipment: { warrior: { helmet: helm.id, amulet: amulet.id } },
    })
    mountedWrapper = mount(PaperDollView)

    expect(mountedWrapper.findAll('[data-testid="class-match"]')).toHaveLength(0)
  })

  it("draws no marker on slot picker rows", async () => {
    const ownHelm = createItem({ id: toItemId("own-helm"), baseId: "plate_helm", rarity: "common" })
    const otherHelm = createItem({
      id: toItemId("other-helm"),
      baseId: "cloth_hood",
      rarity: "common",
    })
    seedPlayerState({ inventory: [ownHelm, otherHelm] })
    mountedWrapper = mount(PaperDollView, { attachTo: document.body })

    await mountedWrapper.get('button[title="Equip Helmet"]').trigger("click")

    expect(document.body.textContent).toContain("Plate Helm")
    expect(document.body.querySelectorAll('[data-testid="class-match"]')).toHaveLength(0)
  })
})

// Feature 010 T013 (FR-015, SC-008): the aura layer behind the hero follows the lowest level of
// the 5 class slots, from +11.
describe("PaperDollView hero aura", () => {
  const classBaseIds: Partial<Record<EquipSlot, string>> = {
    weapon: "dex_sword",
    helmet: "plate_helm",
    gloves: "plate_gauntlets",
    boots: "plate_greaves",
    armor: "plate_cuirass",
    amulet: "dex_amulet",
    ring: "dex_ring",
  }

  const seedWarriorLevels = (levels: Partial<Record<EquipSlot, number>>): Item[] => {
    const items: Item[] = []
    const equipment: Partial<Record<EquipSlot, ItemId>> = {}
    for (const [slot, level] of Object.entries(levels) as [EquipSlot, number][]) {
      const item = {
        ...createItem({
          id: toItemId(`aura-${slot}`),
          baseId: classBaseIds[slot] ?? "",
          rarity: "common",
        }),
        level,
      }
      items.push(item)
      equipment[slot] = item.id
    }
    seedPlayerState({ inventory: items, heroEquipment: { warrior: equipment } })
    return items
  }

  const allAt = (level: number): Partial<Record<EquipSlot, number>> => ({
    weapon: level,
    armor: level,
    helmet: level,
    gloves: level,
    boots: level,
  })

  const auraLayer = (wrapper: VueWrapper) => wrapper.find("[data-aura-step]")

  it.each([11, 12, 13, 14, 15])("shows the aura layer at step %i", (level) => {
    seedWarriorLevels(allAt(level))
    mountedWrapper = mount(PaperDollView)

    expect(auraLayer(mountedWrapper).attributes("data-aura-step")).toBe(String(level))
  })

  it("follows the lowest of the 5 pieces", () => {
    seedWarriorLevels({ ...allAt(15), boots: 12 })
    mountedWrapper = mount(PaperDollView)

    expect(auraLayer(mountedWrapper).attributes("data-aura-step")).toBe("12")
  })

  it("has no aura with one piece at +10", () => {
    seedWarriorLevels({ ...allAt(15), gloves: 10 })
    mountedWrapper = mount(PaperDollView)

    expect(auraLayer(mountedWrapper).exists()).toBe(false)
  })

  it("has no aura with an empty class slot", () => {
    const { boots: _boots, ...fourSlots } = allAt(15)
    seedWarriorLevels(fourSlots)
    mountedWrapper = mount(PaperDollView)

    expect(auraLayer(mountedWrapper).exists()).toBe(false)
  })

  it("ignores the amulet and the ring", () => {
    seedWarriorLevels({ ...allAt(11), amulet: 15, ring: 15 })
    mountedWrapper = mount(PaperDollView)
    expect(auraLayer(mountedWrapper).attributes("data-aura-step")).toBe("11")

    seedWarriorLevels({ ...allAt(10), amulet: 15, ring: 15 })
    mountedWrapper.unmount()
    mountedWrapper = mount(PaperDollView)
    expect(auraLayer(mountedWrapper).exists()).toBe(false)
  })

  it("removes the aura when the shown hero changes to one without it", async () => {
    const items = seedWarriorLevels(allAt(13))
    seedPlayerState({
      inventory: items,
      heroEquipment: {
        warrior: Object.fromEntries(items.map((item) => [item.slot, item.id])),
      },
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    mountedWrapper = mount(PaperDollView)
    expect(auraLayer(mountedWrapper).attributes("data-aura-step")).toBe("13")

    useGameState().browseHero("mage")
    await flushPromises()

    expect(auraLayer(mountedWrapper).exists()).toBe(false)
  })
})

// Feature 032 T014 (FR-012, research R9): jewelry rows glow in the slot picker like every other row.
describe("PaperDollView slot picker jewelry glow", () => {
  const jewel = (id: string, baseId: string, level: number): Item =>
    createItem({ id: toItemId(id), baseId, rarity: "common", level })
  const pickerRowClasses = (): string[][] =>
    Array.from(document.body.querySelectorAll('[data-testid="picker-item-icon"]')).map((icon) =>
      Array.from(icon.parentElement?.classList ?? [])
    )
  const glowClass = getGlowStyle(9)

  it.each([
    ["Amulet", "dex_amulet"],
    ["Ring", "might_ring"],
  ])("gives a +9 %s row the glow of a +9 item tile", async (label, baseId) => {
    seedPlayerState({ inventory: [jewel("jw-plus9", baseId, 9)] })
    mountedWrapper = mount(PaperDollView, { attachTo: document.body })

    await mountedWrapper.get(`button[title="Equip ${label}"]`).trigger("click")

    expect(glowClass).not.toBe("")
    expect(pickerRowClasses()[0]).toContain(glowClass)
  })

  it("gives a +0 jewelry row no glow, as other rows", async () => {
    seedPlayerState({ inventory: [jewel("jw-plus0", "dex_amulet", 0)] })
    mountedWrapper = mount(PaperDollView, { attachTo: document.body })

    await mountedWrapper.get('button[title="Equip Amulet"]').trigger("click")

    expect(pickerRowClasses()[0]).not.toContain(glowClass)
  })
})

// Feature 044 T024 (contracts/tutorial-ui.md U4a)
describe("PaperDollView tutorial markers", () => {
  it("has each target exactly once", async () => {
    seedPlayerState()
    mountedWrapper = mount(PaperDollView)
    expect(
      mountedWrapper.findAll('[data-tutorial-target="characterSlots"]'),
      "characterSlots"
    ).toHaveLength(1)
  })
})
