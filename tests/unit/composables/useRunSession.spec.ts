import { afterEach, describe, expect, it } from "vitest"
import { useRunSession } from "@/composables/useRunSession"

// Feature 042 (research R7, FR-016): the default tab is Battle, also after the return-to-lobby reset.

describe("useRunSession tabs", () => {
  afterEach(() => {
    useRunSession().resetRunState()
  })

  it("defaults to the battle tab", () => {
    expect(useRunSession().activeTab.value).toBe("battle")
  })

  it("returns to the battle tab when a run ends", () => {
    const session = useRunSession()
    session.setActiveTab("shop")
    session.startRun()
    session.endRun()

    expect(session.activeTab.value).toBe("battle")
  })

  it("returns to the battle tab on a reset", () => {
    const session = useRunSession()
    session.setActiveTab("skills")
    session.resetRunState()

    expect(session.activeTab.value).toBe("battle")
  })
})
