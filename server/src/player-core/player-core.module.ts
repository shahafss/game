import { Module } from "@nestjs/common"
import { IdempotencyService } from "../player/idempotency.service"
import { LedgerService } from "./ledger.service"
import { DEFAULT_STARTER_WEAPONS, PlayerStateService, STARTER_WEAPONS } from "./player-state.service"

// The player's server-owned state services. It depends on nothing but the database and the clock
// (both global), so AuthModule (which creates the starting state) and the player and run
// controllers (which use AccessTokenGuard) can both import it without a module cycle (research
// R4).
@Module({
  providers: [
    LedgerService,
    IdempotencyService,
    PlayerStateService,
    { provide: STARTER_WEAPONS, useValue: DEFAULT_STARTER_WEAPONS },
  ],
  exports: [LedgerService, IdempotencyService, PlayerStateService],
})
export class PlayerCoreModule {}
