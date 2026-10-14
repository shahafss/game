import { describe, expectTypeOf, it } from "vitest"
import type { SaveFileV1 } from "@/types/save"
import type { AccountDto } from "@/types/api"

// Compile-time check (FR-030): the server can type its code with the client's shared types.
// The real assertions run in `npm run typecheck`; at run time this only has to not throw.
describe("shared client types", () => {
  it("SaveFileV1 is usable from the server project", () => {
    expectTypeOf<SaveFileV1>().toHaveProperty("version").toEqualTypeOf<1>()
    expectTypeOf<SaveFileV1>().toHaveProperty("gold").toEqualTypeOf<number>()
    expectTypeOf<SaveFileV1>().toHaveProperty("inventory").toBeArray()
    expectTypeOf<SaveFileV1>().toHaveProperty("activeRun").toBeNullable()
  })

  it("AccountDto is usable from the server project", () => {
    const account: AccountDto = {
      id: "00000000-0000-0000-0000-000000000000",
      kind: "guest",
      email: null,
      emailVerified: false,
      createdAt: "2026-01-01T00:00:00.000Z",
    }
    expectTypeOf(account.kind).toEqualTypeOf<"guest" | "email">()
    expectTypeOf(account.email).toEqualTypeOf<string | null>()
  })
})
