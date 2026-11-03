import { describe, it, expect } from "vitest"
import {
  ADMIN_CURRENCIES,
  ADMIN_MAX_AMOUNT,
  ADMIN_MAX_COPIES,
  ADMIN_MAX_GRANT_LINES,
  ADMIN_MAX_REMOVALS,
  ADMIN_NOTE_MAX_LENGTH,
  MAX_STORED_BALANCE,
} from "@/data/admin.config"
import { MATERIAL_IDS } from "@/data/materials.config"

// Feature 024 T002: the limits the server checks and the admin panel shows.
describe("admin limits", () => {
  it("caps gold at 1,000,000, diamonds at 10,000 and each material at 1,000", () => {
    expect(ADMIN_MAX_AMOUNT.gold).toBe(1_000_000)
    expect(ADMIN_MAX_AMOUNT.diamonds).toBe(10_000)
    expect(MATERIAL_IDS).toHaveLength(6)
    for (const materialId of MATERIAL_IDS) expect(ADMIN_MAX_AMOUNT[materialId]).toBe(1_000)
    expect(Object.keys(ADMIN_MAX_AMOUNT)).toHaveLength(8)
  })

  it("has the fixed counts and lengths", () => {
    expect(ADMIN_MAX_COPIES).toBe(10)
    expect(ADMIN_MAX_GRANT_LINES).toBe(10)
    expect(ADMIN_MAX_REMOVALS).toBe(50)
    expect(ADMIN_NOTE_MAX_LENGTH).toBe(500)
    expect(MAX_STORED_BALANCE).toBe(2_147_483_647)
  })

  it("lists the currencies as gold, diamonds, then the materials in their order", () => {
    expect(ADMIN_CURRENCIES).toEqual(["gold", "diamonds", ...MATERIAL_IDS])
  })
})
