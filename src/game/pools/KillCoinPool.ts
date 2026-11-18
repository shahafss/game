import type * as Phaser from "phaser"
import { ObjectPool } from "@/game/pools/ObjectPool"
import { KillCoin } from "@/game/entities/KillCoin"
import { KILL_COIN_POOL_CAP, KILL_COIN_POOL_INITIAL } from "@/data/killCoins.rules"

/**
 * Capacity-bounded pool of kill coin piles (feature 037 Revision 2, research R13). By default it
 * builds the whole cap at RunScene.create(), so it never grows during a run.
 */
export class KillCoinPool {
  readonly pool: ObjectPool<KillCoin>

  constructor(
    scene: Phaser.Scene,
    capacity = KILL_COIN_POOL_CAP,
    initialSize = KILL_COIN_POOL_INITIAL
  ) {
    this.pool = new ObjectPool<KillCoin>(() => new KillCoin(scene), capacity, "KillCoinPool", {
      initialSize,
    })
  }

  acquire(): KillCoin | null {
    return this.pool.acquire()
  }

  release(coin: KillCoin): void {
    this.pool.release(coin)
  }

  get all(): readonly KillCoin[] {
    return this.pool.all
  }

  releaseAll(): void {
    this.pool.releaseAll()
  }
}
