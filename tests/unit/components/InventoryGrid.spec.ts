import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { InventoryGrid } from "@/components/meta/InventoryGrid"
import { useGameState } from "@/composables/useGameState"
import { usePlayerActions } from "@/composables/usePlayerActions"
import { playerMessageFor } from "@/data/playerMessages"
import { createItem } from "@/data/itemFactory"
import { itemArtKey } from "@/itemArt/art"
import { toItemId } from "@/types/ids"
import type { ApiResult } from "@/api/client"
import type { PlayerActionResponse } from "@/types/api"
import type { Item } from "@/types/item"
import {
  buildPlayerStateDto,
  resetPlayerState,
  seedPlayerState,
} from "../../helpers/playerStateFixture"

// Feature 007 T070 (FR-028): while an equipment request is in flight the inventory looks disabled,
// not only marked with an attribute.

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

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  sendActionMock.mockReset()
  resetPlayerState()
  seedPlayerState({ inventory: [sword] })
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

describe("InventoryGrid while an equipment request is pending", () => {
  it("looks disabled while the request is in flight and normal afterwards", async () => {
    let answerRequest: (value: ApiResult<PlayerActionResponse>) => void = () => undefined
    sendActionMock.mockReturnValue(
      new Promise<ApiResult<PlayerActionResponse>>((resolve) => {
        answerRequest = resolve
      })
    )
    mountedWrapper = mount(InventoryGrid, { props: { showControls: true } })
    const root = mountedWrapper.get('[data-component="inventory-grid"]')
    const tiles = mountedWrapper.get('[data-component="inventory-tiles"]')
    const controls = mountedWrapper.findAll("button")[0]
    expect(tiles.attributes("aria-disabled")).toBe("false")
    const classIdle = tiles.attributes("class")
    const rootClassIdle = root.attributes("class")
    const controlsClassIdle = controls.attributes("class")

    const pending = usePlayerActions().equip(sword.id, "warrior")
    await flushPromises()

    expect(tiles.attributes("aria-disabled")).toBe("true")
    expect(tiles.attributes("data-pending")).toBe("true")
    expect(tiles.attributes("class")).not.toBe(classIdle)
    // The filter and sort controls are not dimmed.
    expect(root.attributes("class")).toBe(rootClassIdle)
    expect(controls.attributes("class")).toBe(controlsClassIdle)

    answerRequest({
      ok: true,
      data: {
        state: buildPlayerStateDto({
          inventory: [sword],
          heroEquipment: { warrior: { weapon: sword.id } },
        }),
        result: { kind: "ok" },
      },
    })
    await pending
    await flushPromises()

    expect(tiles.attributes("aria-disabled")).toBe("false")
    expect(tiles.attributes("class")).toBe(classIdle)
  })
})

describe("InventoryGrid with an item from a running run", () => {
  const seedLocked = (): void => {
    seedPlayerState({
      inventory: [sword],
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [sword.id] },
    })
  }

  afterEach(() => {
    vi.useRealTimers()
  })

  it("greys a locked tile out", async () => {
    mountedWrapper = mount(InventoryGrid, { props: { showControls: true } })
    const tile = mountedWrapper.get('[role="button"]')
    const classFree = tile.attributes("class")
    expect(tile.attributes("aria-disabled")).toBeUndefined()

    seedLocked()
    await flushPromises()

    expect(tile.attributes("aria-disabled")).toBe("true")
    expect(tile.attributes("data-locked")).toBe("true")
    expect(tile.attributes("class")).not.toBe(classFree)
  })

  it("does not select the tile on a tap and shows the message beside it", async () => {
    seedLocked()
    mountedWrapper = mount(InventoryGrid, {
      props: { showControls: true },
      attachTo: document.body,
    })

    await mountedWrapper.get('[role="button"]').trigger("click")

    expect(mountedWrapper.emitted("select")).toBeUndefined()
    expect(document.body.textContent).toContain(playerMessageFor("ITEM_IN_RUN"))
  })

  const tapLockedTileAt = async (tileTop: number, tileHeight: number): Promise<HTMLElement> => {
    seedLocked()
    mountedWrapper = mount(InventoryGrid, {
      props: { showControls: true },
      attachTo: document.body,
    })
    const tile = mountedWrapper.get('[role="button"]')
    vi.spyOn(tile.element, "getBoundingClientRect").mockReturnValue({
      left: 20,
      right: 80,
      top: tileTop,
      bottom: tileTop + tileHeight,
      width: 60,
      height: tileHeight,
      x: 20,
      y: tileTop,
      toJSON: () => ({}),
    })
    await tile.trigger("click")
    const bubble = document.body.querySelector<HTMLElement>(
      '[data-component="locked-item-message"]'
    )
    if (!bubble) throw new Error("locked item message not shown")
    return bubble
  }

  it("puts the message above a tile near the bottom of the screen", async () => {
    const tileTop = window.innerHeight - 70
    const bubble = await tapLockedTileAt(tileTop, 60)

    expect(parseFloat(bubble.style.top)).toBeLessThan(tileTop)
  })

  it("keeps the message below a tile that has room underneath", async () => {
    const bubble = await tapLockedTileAt(100, 60)

    expect(parseFloat(bubble.style.top)).toBeGreaterThanOrEqual(160)
  })

  it("closes the message when the player taps elsewhere", async () => {
    seedLocked()
    mountedWrapper = mount(InventoryGrid, {
      props: { showControls: true },
      attachTo: document.body,
    })
    await mountedWrapper.get('[role="button"]').trigger("click")

    document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
    await flushPromises()

    expect(document.body.textContent).not.toContain(playerMessageFor("ITEM_IN_RUN"))
  })

  it("closes the message by itself after a few seconds", async () => {
    vi.useFakeTimers()
    seedLocked()
    mountedWrapper = mount(InventoryGrid, {
      props: { showControls: true },
      attachTo: document.body,
    })
    await mountedWrapper.get('[role="button"]').trigger("click")
    expect(document.body.textContent).toContain(playerMessageFor("ITEM_IN_RUN"))

    await vi.advanceTimersByTimeAsync(5000)

    expect(document.body.textContent).not.toContain(playerMessageFor("ITEM_IN_RUN"))
  })

  // The Blacksmith's inventory panel has a backdrop filter, which traps fixed descendants under
  // the tab bar; the message lives under <body> instead.
  it("renders the message under document.body, outside the grid", async () => {
    const bubble = await tapLockedTileAt(100, 60)

    expect(mountedWrapper?.element.contains(bubble)).toBe(false)
    expect(bubble.parentElement).toBe(document.body)
  })

  it("still selects an item that isn't locked", async () => {
    seedPlayerState({ inventory: [sword] })
    mountedWrapper = mount(InventoryGrid, { props: { showControls: true } })

    await mountedWrapper.get('[role="button"]').trigger("click")

    expect(mountedWrapper.emitted("select")).toHaveLength(1)
  })
})

describe("InventoryGrid while a run is on another device (view-only)", () => {
  it("marks an item as in use by another hero relative to the browsed hero", async () => {
    seedPlayerState({
      inventory: [sword],
      heroEquipment: { warrior: { weapon: sword.id } },
      activeRunRef: { runId: "run-1", sameDevice: false, lockedItemIds: [] },
    })
    mountedWrapper = mount(InventoryGrid, { props: { showControls: true } })
    expect(mountedWrapper.text()).not.toContain("In Use")

    useGameState().browseHero("mage")
    await flushPromises()

    expect(mountedWrapper.text()).toContain("In Use")
  })
})

describe("InventoryGrid item tooltip", () => {
  const equipButton = (): HTMLButtonElement | undefined =>
    Array.from(document.body.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Equip"
    )

  // Same trap as the locked-item message: the tooltip must not render inside the grid's panel.
  it("renders the tooltip under document.body, outside the grid", async () => {
    mountedWrapper = mount(InventoryGrid, {
      props: { showControls: true },
      attachTo: document.body,
    })
    await mountedWrapper.get('[role="button"]').trigger("click")

    const tooltipButton = equipButton()
    expect(tooltipButton).toBeDefined()
    expect(mountedWrapper.element.contains(tooltipButton ?? null)).toBe(false)
  })

  it("keeps the tooltip open when the player taps inside it", async () => {
    mountedWrapper = mount(InventoryGrid, {
      props: { showControls: true },
      attachTo: document.body,
    })
    await mountedWrapper.get('[role="button"]').trigger("click")
    equipButton()?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
    await flushPromises()

    expect(equipButton()).toBeDefined()
  })
})

// Feature 031 T009 (US1 AS4, US2 AS2/AS5, FR-007/FR-008): the selected tile's tooltip shows a
// class-lock line in place of the Equip button when the shown hero cannot wear the item.
describe("InventoryGrid class lock line", () => {
  const plateHelm = createItem({
    id: toItemId("lock-plate"),
    baseId: "plate_helm",
    rarity: "common",
  })
  const clothHood = createItem({
    id: toItemId("lock-cloth"),
    baseId: "cloth_hood",
    rarity: "common",
  })
  const leatherCap = createItem({
    id: toItemId("lock-cap"),
    baseId: "leather_cap",
    rarity: "common",
  })
  const ring = createItem({ id: toItemId("lock-ring"), baseId: "might_ring", rarity: "common" })

  const lockTexts = (): string[] =>
    Array.from(document.body.querySelectorAll('[data-testid="item-class-lock"]')).map(
      (node) => node.textContent?.trim() ?? ""
    )
  const buttonLabels = (): string[] =>
    Array.from(document.body.querySelectorAll("button"))
      .map((button) => button.textContent?.trim() ?? "")
      .filter((label) => label === "Equip" || label === "✓ Unequip")

  const mountGrid = (props: Record<string, unknown> = {}): VueWrapper =>
    mount(InventoryGrid, {
      props: { showControls: true, ...props },
      attachTo: document.body,
    })

  const tapTile = async (wrapper: VueWrapper, baseId: string): Promise<void> => {
    const tile = wrapper
      .findAll('[role="button"]')
      .find((node) => node.get("img").attributes("data-art-key") === itemArtKey(baseId, "common"))
    if (!tile) throw new Error(`no tile for ${baseId}`)
    await tile.trigger("click")
  }

  it("shows the lock line and no Equip button for a Cloth item with the Warrior shown", async () => {
    seedPlayerState({ inventory: [clothHood] })
    mountedWrapper = mountGrid()

    await mountedWrapper.get('[role="button"]').trigger("click")

    expect(lockTexts()).toEqual(["Can be equipped by Mage only"])
    expect(buttonLabels()).toEqual([])
  })

  it("shows Equip for a Plate item and for a ring with the Warrior shown", async () => {
    seedPlayerState({ inventory: [plateHelm] })
    mountedWrapper = mountGrid()
    await mountedWrapper.get('[role="button"]').trigger("click")
    expect(buttonLabels()).toEqual(["Equip"])
    expect(lockTexts()).toEqual([])
    mountedWrapper.unmount()

    seedPlayerState({ inventory: [ring] })
    mountedWrapper = mountGrid()
    await mountedWrapper.get('[role="button"]').trigger("click")
    expect(buttonLabels()).toEqual(["Equip"])
    expect(lockTexts()).toEqual([])
  })

  it("keeps Unequip and no lock line for a legacy wrong-class item the hero wears", async () => {
    seedPlayerState({
      inventory: [leatherCap],
      heroEquipment: { warrior: { helmet: leatherCap.id } },
    })
    mountedWrapper = mountGrid({ equipped: { helmet: leatherCap.id } })

    await mountedWrapper.get('[role="button"]').trigger("click")

    expect(buttonLabels()).toEqual(["✓ Unequip"])
    expect(lockTexts()).toEqual([])
  })

  it("re-evaluates for the shown hero at once", async () => {
    seedPlayerState({ inventory: [clothHood] })
    mountedWrapper = mountGrid()
    await mountedWrapper.get('[role="button"]').trigger("click")
    expect(lockTexts()).toEqual(["Can be equipped by Mage only"])

    seedPlayerState({ inventory: [clothHood], selectedHeroId: "mage" })
    await flushPromises()

    expect(lockTexts()).toEqual([])
    expect(buttonLabels()).toEqual(["Equip"])
  })

  it("flips a Plate item from Equip to the Warrior lock when the Mage is shown (US2 AS5)", async () => {
    seedPlayerState({ inventory: [plateHelm] })
    mountedWrapper = mountGrid()
    await mountedWrapper.get('[role="button"]').trigger("click")
    expect(lockTexts()).toEqual([])
    expect(buttonLabels()).toEqual(["Equip"])

    seedPlayerState({ inventory: [plateHelm], selectedHeroId: "mage" })
    await flushPromises()

    expect(lockTexts()).toEqual(["Can be equipped by Warrior only"])
    expect(buttonLabels()).toEqual([])
  })

  it("shows the Warrior lock on a Plate item once the Mage is shown", async () => {
    seedPlayerState({ inventory: [plateHelm], selectedHeroId: "mage" })
    mountedWrapper = mountGrid()

    await mountedWrapper.get('[role="button"]').trigger("click")

    expect(lockTexts()).toEqual(["Can be equipped by Warrior only"])
    expect(buttonLabels()).toEqual([])
  })

  it("keeps the equipped peer's tooltip without an action in the compare view", async () => {
    seedPlayerState({
      inventory: [plateHelm, clothHood],
      heroEquipment: { warrior: { helmet: plateHelm.id } },
    })
    mountedWrapper = mountGrid({ equipped: { helmet: plateHelm.id } })

    await tapTile(mountedWrapper, "cloth_hood")

    expect(document.body.textContent).toContain("EQUIPPED")
    expect(lockTexts()).toEqual(["Can be equipped by Mage only"])
    expect(buttonLabels()).toEqual([])
  })

  it("locks a leather cap another hero wears when the Warrior is shown (US1 AS4)", async () => {
    seedPlayerState({
      inventory: [leatherCap],
      heroEquipment: { archer: { helmet: leatherCap.id } },
    })
    mountedWrapper = mountGrid()

    await mountedWrapper.get('[role="button"]').trigger("click")

    expect(lockTexts()).toEqual(["Can be equipped by Archer only"])
    expect(buttonLabels()).toEqual([])
  })
})

// Feature 031 (reason: feature 031 removes the set line and the star marker): the grid never draws
// a class match marker.
describe("InventoryGrid has no class match markers", () => {
  const warriorHelm = createItem({ id: toItemId("helm-1"), baseId: "plate_helm", rarity: "common" })
  const archerCap = createItem({ id: toItemId("cap-1"), baseId: "leather_cap", rarity: "common" })
  const amulet = createItem({ id: toItemId("amulet-1"), baseId: "dex_amulet", rarity: "common" })

  it("shows no marker on any tile", () => {
    seedPlayerState({ inventory: [warriorHelm, archerCap, amulet] })
    mountedWrapper = mount(InventoryGrid, { props: { showControls: true } })

    expect(mountedWrapper.findAll('[role="button"]')).toHaveLength(3)
    expect(mountedWrapper.findAll('[data-testid="class-match"]')).toHaveLength(0)
  })
})

// Feature 011 T011 (FR-018): in Enhance mode the tiles that can't take a stone are dimmed.
describe("InventoryGrid enhance mode", () => {
  const helm = createItem({
    id: toItemId("e-helm"),
    baseId: "plate_helm",
    rarity: "common",
    level: 0,
  })
  const ring = createItem({
    id: toItemId("e-ring"),
    baseId: "dex_ring",
    rarity: "common",
    level: 0,
  })
  const amulet = createItem({
    id: toItemId("e-amulet"),
    baseId: "dex_amulet",
    rarity: "common",
    level: 0,
  })

  it("marks amulet and ring tiles data-enhanceable=false and the rest true", () => {
    seedPlayerState({ inventory: [helm, ring, amulet] })
    mountedWrapper = mount(InventoryGrid, { props: { showControls: true, enhanceMode: true } })

    const tiles = mountedWrapper.findAll("[data-enhanceable]")
    expect(tiles).toHaveLength(3)
    expect(tiles.filter((tile) => tile.attributes("data-enhanceable") === "false")).toHaveLength(2)
    expect(tiles.filter((tile) => tile.attributes("data-enhanceable") === "true")).toHaveLength(1)
  })

  // Review follow-up (T011): a tile's own opacity ("In Use" is 0.72) must not hide the dim.
  it("dims a jewelry tile to 0.4 even when another hero wears it", () => {
    seedPlayerState({ inventory: [helm, ring], heroEquipment: { mage: { ring: ring.id } } })
    mountedWrapper = mount(InventoryGrid, { props: { showControls: true, enhanceMode: true } })

    const ringTile = mountedWrapper.get('[data-enhanceable="false"]')
    expect(ringTile.text()).toContain("In Use")
    // jsdom does not resolve the cascade for `!important`, so the injected rule is read directly:
    // the class the grid adds must beat the tile's own opacity.
    const rules = [...document.styleSheets].flatMap((sheet) =>
      [...sheet.cssRules].map((rule) => rule.cssText)
    )
    const dimClasses = ringTile
      .classes()
      .filter((name) =>
        rules.some(
          (rule) => rule.startsWith(`.${name}`) && /opacity:\s*0\.4\s*!important/.test(rule)
        )
      )
    expect(dimClasses).toHaveLength(1)
  })

  it("adds no marker outside enhance mode", () => {
    seedPlayerState({ inventory: [helm, ring, amulet] })
    mountedWrapper = mount(InventoryGrid, { props: { showControls: true } })

    expect(mountedWrapper.find("[data-enhanceable]").exists()).toBe(false)
  })
})

// Feature 012 T010 (FR-010, US2 AC1): two tabs, Gear and Materials.
describe("InventoryGrid tabs", () => {
  const tabsOf = (wrapper: VueWrapper): string[] =>
    wrapper.findAll("button").map((button) => button.text())

  it("shows the Gear and Materials tabs and no slot filter", () => {
    mountedWrapper = mount(InventoryGrid, { props: { showControls: true } })

    const gearTab = mountedWrapper.get('[data-testid="inventory-tab-gear"]')
    const materialsTab = mountedWrapper.get('[data-testid="inventory-tab-materials"]')
    expect(gearTab.attributes("aria-pressed")).toBe("true")
    expect(materialsTab.attributes("aria-pressed")).toBe("false")
    const labels = tabsOf(mountedWrapper).join(" ")
    expect(labels).not.toMatch(/Weapon|Armor|Jewelry/)
  })

  it("keeps the tab buttons at least 2.75rem tall", () => {
    mountedWrapper = mount(InventoryGrid, { props: { showControls: true } })

    const tabClass = mountedWrapper.get('[data-testid="inventory-tab-gear"]').attributes("class")
    expect(tabClass).toBeTruthy()
    const css = Array.from(document.querySelectorAll("style"))
      .map(
        (style) =>
          style.textContent +
          Array.from((style as HTMLStyleElement).sheet?.cssRules ?? [])
            .map((rule) => rule.cssText)
            .join("")
      )
      .join("")
    expect(css).toContain("min-height:2.75rem")
  })

  it("shows the sort select on the Gear tab only", async () => {
    mountedWrapper = mount(InventoryGrid, { props: { showControls: true } })
    expect(mountedWrapper.find("select").exists()).toBe(true)

    await mountedWrapper.get('[data-testid="inventory-tab-materials"]').trigger("click")

    expect(
      mountedWrapper.get('[data-testid="inventory-tab-materials"]').attributes("aria-pressed")
    ).toBe("true")
    expect(mountedWrapper.find("select").exists()).toBe(false)
  })

  it("lists the material stacks in order on the Materials tab (AC1)", async () => {
    seedPlayerState({
      inventory: [sword],
      materials: { scroll_low: 7, scroll_highest: 1, enhancement_stone: 2 },
    })
    mountedWrapper = mount(InventoryGrid, { props: { showControls: true } })

    await mountedWrapper.get('[data-testid="inventory-tab-materials"]').trigger("click")

    const tiles = mountedWrapper.findAll('[data-testid="material-tile"]')
    expect(
      tiles.map((tile) => `${tile.attributes("data-material")} ×${tile.attributes("data-count")}`)
    ).toEqual(["scroll_low ×5", "scroll_low ×2", "scroll_highest ×1", "enhancement_stone ×2"])
    expect(mountedWrapper.find('[data-material="purity_stone"]').exists()).toBe(false)
  })

  it("says so when there are no materials", async () => {
    mountedWrapper = mount(InventoryGrid, { props: { showControls: true } })

    await mountedWrapper.get('[data-testid="inventory-tab-materials"]').trigger("click")

    expect(mountedWrapper.get('[data-testid="inventory-materials-empty"]').text()).toBe(
      "No materials yet. Scrolls and stones drop in runs."
    )
  })

  it("emits openMaterial for a tap on a tile and never select or equipToggle", async () => {
    seedPlayerState({ inventory: [sword], materials: { scroll_medium: 2 } })
    mountedWrapper = mount(InventoryGrid, { props: { showControls: true } })
    await mountedWrapper.get('[data-testid="inventory-tab-materials"]').trigger("click")

    await mountedWrapper.get('[data-testid="material-tile"]').trigger("click")

    const opened = mountedWrapper.emitted("openMaterial")
    expect(opened).toHaveLength(1)
    expect(opened?.[0][0]).toMatchObject({ material: "scroll_medium", count: 2 })
    expect(mountedWrapper.emitted("select")).toBeUndefined()
    expect(mountedWrapper.emitted("equipToggle")).toBeUndefined()
  })

  it("selects a gear tile as before on the Gear tab, amulets and rings included", async () => {
    const ring: Item = { ...sword, id: toItemId("ring-1"), baseId: "dex_ring", slot: "ring" }
    seedPlayerState({ inventory: [sword, ring] })
    mountedWrapper = mount(InventoryGrid, { props: { showControls: true } })

    const tiles = mountedWrapper.findAll('[role="button"]')
    expect(tiles).toHaveLength(2)
    await tiles[0].trigger("click")

    expect(mountedWrapper.emitted("select")).toHaveLength(1)
  })
})
