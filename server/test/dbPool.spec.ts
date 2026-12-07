import { describe, expect, it } from "vitest"
import { createDatabasePool } from "../src/db/db.module"

describe("database pool", () => {
  it("survives an idle connection that drops instead of crashing the process", async () => {
    const pool = createDatabasePool("postgres://user:password@localhost:1/none")
    const dropped = Object.assign(
      new Error("terminating connection due to administrator command"),
      {
        code: "57P01",
      }
    )

    // An EventEmitter "error" event with no listener throws; the pool's own listener absorbs it.
    expect(() => pool.emit("error", dropped)).not.toThrow()
    await pool.end()
  })
})
