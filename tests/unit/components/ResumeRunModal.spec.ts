import { describe, it, expect, beforeEach, afterEach, vi } from "vitest"
import { flushPromises, mount } from "@vue/test-utils"
import type { VueWrapper } from "@vue/test-utils"
import { ResumeRunModal } from "@/components/meta/ResumeRunModal"
import { setActiveRun, useGameState } from "@/composables/useGameState"
import { resetPlayerState } from "../../helpers/playerStateFixture"
import { phaserBridge } from "@/game/PhaserBridge"
import { toStageId, toItemId } from "@/types/ids"
import { nanoid } from "nanoid"
import { createItem } from "@/data/itemFactory"
import { ITEM_CATALOG } from "@/data/items.catalog"
import { getSkillDefinitionByKey } from "@/data/skills.catalog"
import type { MidRunSnapshot } from "@/types/save"
import { buildRunRandomFields } from "../../helpers/runRandomFixture"

const makeSnapshot = (): MidRunSnapshot => ({
  stageId: toStageId("stage_1"),
  difficulty: "normal",
  elapsedTime: 12000,
  heroPosition: { x: 5, y: 7 },
  currentHp: 80,
  currentXp: 3,
  currentLevel: 2,
  collectedGold: 100,
  activeUpgrades: [],
  stageTimeMs: 432_000,
  phase: { kind: "playing" },
  bossIndex: 1,
  bossesKilled: 1,
  kills: 120,
  firedEventCount: 0,
  spawnedRegular: 300,
  forcedEntryCount: 0,
  enemies: [],
  loot: [],
  pendingLevelUpChoices: null,
  ...buildRunRandomFields(),
})

const runSyncMock = vi.hoisted(() => ({ resumeRun: vi.fn(), surrenderRun: vi.fn() }))
vi.mock("@/composables/useRunSync", () => runSyncMock)

let mountedWrapper: VueWrapper | null = null

beforeEach(() => {
  resetPlayerState()
  runSyncMock.resumeRun.mockReset()
  runSyncMock.resumeRun.mockResolvedValue({ ok: true })
  runSyncMock.surrenderRun.mockReset()
  runSyncMock.surrenderRun.mockResolvedValue({ ok: true, saved: true })
})

afterEach(() => {
  mountedWrapper?.unmount()
  mountedWrapper = null
})

describe("ResumeRunModal resume and surrender", () => {
  it("resumes through useRunSync and emits nothing itself", async () => {
    setActiveRun(makeSnapshot())
    const startRunListener = vi.fn()
    const unsubscribe = phaserBridge.on("cmd:start-run", startRunListener)
    mountedWrapper = mount(ResumeRunModal)

    await mountedWrapper.get('[data-testid="resume-run-confirm"]').trigger("click")
    await flushPromises()
    unsubscribe()

    expect(runSyncMock.resumeRun).toHaveBeenCalledTimes(1)
    expect(startRunListener).not.toHaveBeenCalled()
  })

  it("shows why the run could not be resumed and offers the dialog again", async () => {
    runSyncMock.resumeRun.mockResolvedValue({ ok: false, kind: "connection", message: "No connection." })
    setActiveRun(makeSnapshot())
    mountedWrapper = mount(ResumeRunModal)

    await mountedWrapper.get('[data-testid="resume-run-confirm"]').trigger("click")
    await flushPromises()

    expect(mountedWrapper.get('[data-testid="resume-run-error"]').text()).toBe("No connection.")
    expect(mountedWrapper.find('[data-testid="resume-run-confirm"]').exists()).toBe(true)
  })

  it("surrenders through useRunSync: the server grants the gold and XP, nothing is granted here", async () => {
    const game = useGameState()
    setActiveRun(makeSnapshot())
    const goldBefore = game.state.gold
    const startRunListener = vi.fn()
    const unsubscribe = phaserBridge.on("cmd:start-run", startRunListener)
    mountedWrapper = mount(ResumeRunModal)

    await mountedWrapper.get('[data-testid="resume-run-surrender"]').trigger("click")
    await flushPromises()
    unsubscribe()

    expect(runSyncMock.surrenderRun).toHaveBeenCalledTimes(1)
    expect(game.state.gold).toBe(goldBefore)
    expect(startRunListener).not.toHaveBeenCalled()
  })

  it("ignores a second tap while an answer is on its way", async () => {
    runSyncMock.resumeRun.mockReturnValue(new Promise(() => undefined))
    setActiveRun(makeSnapshot())
    mountedWrapper = mount(ResumeRunModal)
    const button = mountedWrapper.get('[data-testid="resume-run-confirm"]')

    await button.trigger("click")
    await button.trigger("click")
    await mountedWrapper.get('[data-testid="resume-run-surrender"]').trigger("click")

    expect(runSyncMock.resumeRun).toHaveBeenCalledTimes(1)
    expect(runSyncMock.surrenderRun).not.toHaveBeenCalled()
  })
})

describe("ResumeRunModal items and skills", () => {
  const EMPTY_TEXT = "No items yet — keep exploring!"
  const buildItem = (catalogIndex: number) =>
    createItem({
      id: toItemId(nanoid(10)),
      baseId: Object.keys(ITEM_CATALOG)[catalogIndex],
      rarity: "common",
    })

  it("lists the items of the saved ledger", () => {
    const first = buildItem(0)
    const second = buildItem(1)
    setActiveRun({
      ...makeSnapshot(),
      collectedLoot: { items: [first, second], gold: 0, diamonds: 0 },
    })
    mountedWrapper = mount(ResumeRunModal)

    const rows = mountedWrapper.findAll('[data-testid="run-item"]')
    expect(rows.map((row) => row.attributes("data-item-id"))).toEqual([first.id, second.id])
  })

  // T034 (lock): the dialog shows the stage time, the kill gold so far and the ledger's items together.
  it("shows the stage time, the gold collected so far and the ledger's items", () => {
    const first = buildItem(0)
    setActiveRun({
      ...makeSnapshot(),
      collectedLoot: { items: [first], gold: 40, diamonds: 2 },
    })
    mountedWrapper = mount(ResumeRunModal)

    const text = mountedWrapper.text()
    expect(text).toContain("Time07:12")
    expect(text).not.toContain("Wave")
    expect(text).toContain("Gold100")
    expect(
      mountedWrapper.findAll('[data-testid="run-item"]').map((row) => row.attributes("data-item-id"))
    ).toEqual([first.id])
  })

  // The snapshot has no `collectedLoot` (optional since 005). The save normalizer that used to fill
  // it in is retired with SaveFileV1 (T026); the modal itself must cope.
  it("shows the empty text for a snapshot without a ledger", () => {
    setActiveRun(makeSnapshot())
    mountedWrapper = mount(ResumeRunModal)

    expect(mountedWrapper.findAll('[data-testid="run-item"]')).toHaveLength(0)
    expect(mountedWrapper.text()).toContain(EMPTY_TEXT)
  })

  // Feature 028 (T014): the saved upgrades are the new keys (a key repeats per level); one chip per
  // skill, titled by the definition and carrying its description. Old keys and fallbacks add none.
  it("still renders the skill chips from the saved upgrades", () => {
    setActiveRun({ ...makeSnapshot(), activeUpgrades: ["fireball", "might", "might"] })
    mountedWrapper = mount(ResumeRunModal)

    expect(mountedWrapper.text()).toContain("Skills Acquired")
    const chips = mountedWrapper.findAll('[data-testid="resume-skill-chip"]')
    expect(
      chips.map((chip) => chip.get('[data-testid="resume-skill-title"]').text())
    ).toEqual(["Fireball", "Might"])
    // R12: the description is visible text (phones have no hover), not only a title attribute.
    expect(chips[1].get('[data-testid="resume-skill-desc"]').text()).toBe("+6% attack per level.")
    expect(chips[0].get('[data-testid="resume-skill-desc"]').text()).toBe(
      getSkillDefinitionByKey("fireball")?.description
    )
  })

  it("shows no chip for an old key or a fallback key", () => {
    setActiveRun({
      ...makeSnapshot(),
      activeUpgrades: ["arcane_orb", "sharper_strikes", "fallback_heal"],
    })
    mountedWrapper = mount(ResumeRunModal)

    expect(mountedWrapper.find('[data-testid="resume-skill-chip"]').exists()).toBe(false)
    expect(mountedWrapper.text()).not.toContain("Skills Acquired")
  })
})

describe("ResumeRunModal stats (feature 015 T027)", () => {
  it("shows the stage time and the kills of the snapshot", async () => {
    setActiveRun(makeSnapshot())
    mountedWrapper = mount(ResumeRunModal)

    const text = mountedWrapper.get('[data-testid="resume-run-modal"]').text()
    expect(text).toContain("Time07:12")
    expect(text).toContain("Kills120")
    expect(text).not.toMatch(/wave/i)
  })
})
