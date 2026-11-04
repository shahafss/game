import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { budgetReport, formatBudgetLine } from "../../../scripts/item-art/budget.ts"
import { LOBBY_BUDGET_BYTES, RUN_BUDGET_BYTES } from "../../../scripts/item-art/config.ts"

// Feature 025 (T007; contracts/build-script.md "Steps" 4): the over-budget rule of the build,
// exercised with fake sizes.

describe("budgetReport", () => {
  it("sums the WebP bytes and the gzipped JSON bytes of each output", () => {
    const report = budgetReport([
      {
        name: "lobby",
        webpBytes: [100, 200, 300],
        jsonGzipBytes: [],
        budgetBytes: LOBBY_BUDGET_BYTES,
      },
      { name: "run", webpBytes: [1000], jsonGzipBytes: [50, 25], budgetBytes: RUN_BUDGET_BYTES },
    ])
    expect(report.lines.map((line) => [line.name, line.bytes])).toEqual([
      ["lobby", 600],
      ["run", 1075],
    ])
    expect(report.over).toBe(false)
  })

  it("is not over exactly at the budget and is over one byte past it", () => {
    const at = budgetReport([
      {
        name: "run",
        webpBytes: [RUN_BUDGET_BYTES - 10],
        jsonGzipBytes: [10],
        budgetBytes: RUN_BUDGET_BYTES,
      },
    ])
    expect(at.over).toBe(false)
    const past = budgetReport([
      {
        name: "run",
        webpBytes: [RUN_BUDGET_BYTES - 10],
        jsonGzipBytes: [11],
        budgetBytes: RUN_BUDGET_BYTES,
      },
    ])
    expect(past.over).toBe(true)
    expect(past.lines[0].over).toBe(true)
  })

  it("is over when only one of the outputs is", () => {
    const report = budgetReport([
      {
        name: "lobby",
        webpBytes: [LOBBY_BUDGET_BYTES + 1],
        jsonGzipBytes: [],
        budgetBytes: LOBBY_BUDGET_BYTES,
      },
      { name: "run", webpBytes: [10], jsonGzipBytes: [10], budgetBytes: RUN_BUDGET_BYTES },
    ])
    expect(report.over).toBe(true)
    expect(report.lines.map((line) => line.over)).toEqual([true, false])
  })

  it("formats a line, with OVER BUDGET only when over", () => {
    const [under, over] = budgetReport([
      { name: "lobby", webpBytes: [307_200], jsonGzipBytes: [], budgetBytes: LOBBY_BUDGET_BYTES },
      {
        name: "run",
        webpBytes: [RUN_BUDGET_BYTES + 1],
        jsonGzipBytes: [],
        budgetBytes: RUN_BUDGET_BYTES,
      },
    ]).lines
    expect(formatBudgetLine(under)).toBe("lobby: 307200 / 614400 bytes (50 %)")
    expect(formatBudgetLine(over)).toBe("run: 153601 / 153600 bytes OVER BUDGET")
  })
})

describe("package.json", () => {
  it("has the item-art:build script", () => {
    const packageJson = JSON.parse(
      readFileSync(join(import.meta.dirname, "../../../package.json"), "utf8")
    ) as { scripts: Record<string, string> }
    expect(packageJson.scripts["item-art:build"]).toBe("node scripts/item-art/build.ts")
  })
})
