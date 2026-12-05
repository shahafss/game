import { eq } from "drizzle-orm"
import type { Database } from "../../src/db/db.module"
import { playerStates } from "../../src/db/schema"
import type { StageId } from "@/types/ids"

// Feature 042 (research R10): Hard opens on a stage only after a server-accepted Normal victory on
// it. A spec that starts or selects Hard marks the stage won with this helper instead of playing a
// 15-minute Normal run first. It writes only the Normal-wins list (no duplicates, nothing removed)
// and unlocks nothing, so a spec can set up a won stage whose next stage is still locked.
export async function markNormalWon(
  db: Database,
  accountId: string,
  stageIds: readonly StageId[]
): Promise<void> {
  const [row] = await db
    .select({ normalWonStages: playerStates.normalWonStages })
    .from(playerStates)
    .where(eq(playerStates.accountId, accountId))
  if (!row) throw new Error("markNormalWon: the account has no player state")
  const normalWonStages = [...row.normalWonStages]
  for (const stageId of stageIds) {
    if (!normalWonStages.includes(stageId)) normalWonStages.push(stageId)
  }
  await db
    .update(playerStates)
    .set({ normalWonStages })
    .where(eq(playerStates.accountId, accountId))
}
