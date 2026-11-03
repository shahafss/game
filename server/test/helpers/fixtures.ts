import { accounts } from "../../src/db/schema"
import type { AccountKind } from "@/types/api"
import type { TestDb } from "./testDb"

let accountCounter = 0

// Inserts an account row that satisfies the CHECK constraints for its kind.
export async function insertAccount(
  db: TestDb["db"],
  kind: AccountKind,
  createdAt: Date,
  id?: string
): Promise<string> {
  accountCounter += 1
  const [row] = await db
    .insert(accounts)
    .values(
      kind === "guest"
        ? { ...(id ? { id } : {}), kind, createdAt }
        : {
            ...(id ? { id } : {}),
            kind,
            email: `player${accountCounter}@example.com`,
            passwordHash: "not-a-real-hash",
            createdAt,
          }
    )
    .returning({ id: accounts.id })
  return row.id
}

// A clock the test can move.
export function createMovableClock(start: Date): {
  clock: () => Date
  set: (to: Date) => void
  advanceMs: (milliseconds: number) => void
} {
  let current = start
  return {
    clock: () => current,
    set: (to) => {
      current = to
    },
    advanceMs: (milliseconds) => {
      current = new Date(current.getTime() + milliseconds)
    },
  }
}
