import { describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import { BuildStrip } from "@/components/game/levelUp/BuildStrip"
import type { ActiveSkillId, PassiveSkillId, RunBuild } from "@/types/skills"

// Feature 030 (T010, FR-004 to FR-007, data-model.md section 5): the build strip shows 6 active
// and 6 passive slots; owned skills fill them in build order.

const ACTIVE_KEYS = [
  "twin_fang",
  "fireball",
  "shuriken",
  "toxic_pool",
  "wind_boomerang",
  "golden_ward",
]
const PASSIVE_KEYS = ["might", "haste", "swift_feet", "vitality", "critical_eye", "deadly_strikes"]

const buildOf = (
  actives: Array<[string, number]>,
  passives: Array<[string, number]>
): RunBuild => ({
  actives: actives.map(([cardKey, level]) => ({ cardKey: cardKey as ActiveSkillId, level })),
  passives: passives.map(([cardKey, level]) => ({ cardKey: cardKey as PassiveSkillId, level })),
  basicCardKey: null,
})

const mountStrip = (build: RunBuild, offered: string[] = []) =>
  mount(BuildStrip, { props: { build, offeredKeys: new Set(offered) } })

const slot = (wrapper: ReturnType<typeof mountStrip>, kind: "active" | "passive", index: number) =>
  wrapper.get(`[data-testid="build-slot-${kind}-${index}"]`)

describe("BuildStrip basic-attack card", () => {
  it("shows the owned basic card in the active row, with the Mega icon at level 5", () => {
    const plain = mountStrip(buildOf([["cleave", 3]], []))
    expect(slot(plain, "active", 0).attributes("data-card-key")).toBe("cleave")
    expect(slot(plain, "active", 0).get("[data-icon-key]").attributes("data-icon-key")).toBe(
      "cleave"
    )
    const mega = mountStrip(
      buildOf(
        [
          ["fireball", 1],
          ["chain_lightning", 5],
        ],
        []
      )
    )
    expect(slot(mega, "active", 1).attributes("data-mega")).toBe("true")
    expect(slot(mega, "active", 1).get("[data-icon-key]").attributes("data-icon-key")).toBe(
      "chain_lightning_mega"
    )
  })
})

describe("BuildStrip", () => {
  it("renders 6 active and 6 passive slots with a divider between", () => {
    const wrapper = mountStrip({ actives: [], passives: [], basicCardKey: null })
    expect(wrapper.find('[data-testid="build-strip"]').exists()).toBe(true)
    for (let index = 0; index < 6; index++) {
      expect(wrapper.find(`[data-testid="build-slot-active-${index}"]`).exists()).toBe(true)
      expect(wrapper.find(`[data-testid="build-slot-passive-${index}"]`).exists()).toBe(true)
    }
    expect(wrapper.findAll('[data-testid^="build-slot-"]')).toHaveLength(12)
    expect(wrapper.find('[data-testid="build-divider"]').exists()).toBe(true)
  })

  it("puts the divider between the active and the passive slots", () => {
    const wrapper = mountStrip({ actives: [], passives: [], basicCardKey: null })
    const order = Array.from(wrapper.get('[data-testid="build-strip"]').element.children).map(
      (child) => child.getAttribute("data-testid")
    )
    expect(order.indexOf("build-divider")).toBe(6)
    expect(order[5]).toBe("build-slot-active-5")
    expect(order[7]).toBe("build-slot-passive-0")
  })

  it("fills slots in build order with key, level and a visible level number", () => {
    const wrapper = mountStrip(
      buildOf(
        [
          ["fireball", 2],
          ["twin_fang", 3],
        ],
        [["might", 4]]
      )
    )
    expect(slot(wrapper, "active", 0).attributes("data-card-key")).toBe("fireball")
    expect(slot(wrapper, "active", 0).attributes("data-level")).toBe("2")
    expect(slot(wrapper, "active", 0).text()).toBe("2")
    expect(slot(wrapper, "active", 1).attributes("data-card-key")).toBe("twin_fang")
    expect(slot(wrapper, "active", 1).text()).toBe("3")
    expect(slot(wrapper, "passive", 0).attributes("data-card-key")).toBe("might")
    expect(slot(wrapper, "passive", 0).attributes("data-level")).toBe("4")
    expect(slot(wrapper, "passive", 0).text()).toBe("4")
  })

  it("leaves empty slots without a key and without an icon", () => {
    const wrapper = mountStrip(buildOf([["fireball", 1]], []))
    for (const [kind, index] of [
      ["active", 1],
      ["active", 5],
      ["passive", 0],
    ] as const) {
      const empty = slot(wrapper, kind, index)
      expect(empty.attributes("data-card-key")).toBe("")
      expect(empty.find('[data-testid="build-icon"]').exists()).toBe(false)
      expect(empty.text()).toBe("")
      expect(empty.attributes("data-offered")).toBe("false")
      expect(empty.attributes("data-mega")).toBe("false")
    }
    expect(slot(wrapper, "active", 0).find('[data-testid="build-icon"]').exists()).toBe(true)
  })

  it("marks only the owned slots whose keys are offered", () => {
    const wrapper = mountStrip(
      buildOf(
        [
          ["fireball", 1],
          ["twin_fang", 1],
        ],
        [["might", 1]]
      ),
      ["fireball", "might", "shuriken"]
    )
    expect(slot(wrapper, "active", 0).attributes("data-offered")).toBe("true")
    expect(slot(wrapper, "active", 1).attributes("data-offered")).toBe("false")
    expect(slot(wrapper, "passive", 0).attributes("data-offered")).toBe("true")
    // An offered key that is not owned (shuriken) lights no empty slot
    expect(wrapper.findAll('[data-offered="true"]')).toHaveLength(2)
  })

  it("shows an active at level 5 as a Mega with the mega icon", () => {
    const wrapper = mountStrip(
      buildOf(
        [
          ["fireball", 5],
          ["twin_fang", 4],
        ],
        [["might", 5]]
      )
    )
    const mega = slot(wrapper, "active", 0)
    expect(mega.attributes("data-mega")).toBe("true")
    expect(mega.get('[data-testid="build-icon"]').attributes("data-icon-key")).toBe("fireball_mega")
    expect(slot(wrapper, "active", 1).attributes("data-mega")).toBe("false")
    expect(
      slot(wrapper, "active", 1).get('[data-testid="build-icon"]').attributes("data-icon-key")
    ).toBe("twin_fang")
    // A passive at level 5 is not a Mega
    expect(slot(wrapper, "passive", 0).attributes("data-mega")).toBe("false")
    expect(
      slot(wrapper, "passive", 0).get('[data-testid="build-icon"]').attributes("data-icon-key")
    ).toBe("might")
  })

  it("fills every slot when 12 skills are owned", () => {
    const wrapper = mountStrip(
      buildOf(
        ACTIVE_KEYS.map((key): [string, number] => [key, 1]),
        PASSIVE_KEYS.map((key): [string, number] => [key, 2])
      )
    )
    for (let index = 0; index < 6; index++) {
      expect(slot(wrapper, "active", index).attributes("data-card-key")).toBe(ACTIVE_KEYS[index])
      expect(slot(wrapper, "passive", index).attributes("data-card-key")).toBe(PASSIVE_KEYS[index])
    }
    expect(wrapper.findAll('[data-testid="build-icon"]')).toHaveLength(12)
  })

  it("updates when the build prop changes", async () => {
    const wrapper = mountStrip({ actives: [], passives: [], basicCardKey: null })
    expect(slot(wrapper, "active", 0).attributes("data-card-key")).toBe("")
    await wrapper.setProps({ build: buildOf([["fireball", 1]], []) })
    expect(slot(wrapper, "active", 0).attributes("data-card-key")).toBe("fireball")
  })
})
