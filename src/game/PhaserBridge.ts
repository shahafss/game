import * as Phaser from "phaser"
import { RunScene } from "@/game/scenes/RunScene"
import { getStageById } from "@/data/stages.config"
import type {
  BridgeEventMap,
  BridgeEventKey,
  BridgeEventHandler,
  EquippedWeaponInfo,
  HeroLoadout,
} from "@/types/events"
import type { StageId } from "@/types/ids"
import type { Difficulty } from "@/types/stages"
import type { MidRunSnapshot } from "@/types/save"

// Internal type used to store handlers in a heterogeneous Map bucket.
// The cast in on()/off()/emit() is the only place variance is bridged.
type AnyPayload = BridgeEventMap[BridgeEventKey]
type AnyHandler = (payload: AnyPayload) => void

/**
 * Strictly-typed, Vue/Phaser-agnostic event bus AND persistent engine host.
 *
 * The ONE allowed channel between the Vue (UI) and Phaser (simulation) halves
 * of the app. Also owns the single Phaser.Game instance, which is booted once
 * via bootEngine() and never destroyed — runs are started/stopped by driving
 * the SceneManager directly.
 *
 * Usage:
 *   phaserBridge.bootEngine('phaser-container')   // call once on mount
 *   phaserBridge.on("run:hp-changed", (p) => ...)
 *   phaserBridge.emit("cmd:pause", {})
 */
class PhaserBridge {
  private readonly handlers = new Map<BridgeEventKey, Set<AnyHandler>>()
  // Private, but cypress/e2e/run-loot.cy.ts (camera on resume) reads it at runtime through the
  // dev-exposed window.__bridge__; keep the field name in sync with that spec.
  private game: Phaser.Game | null = null
  private latestLoadout: HeroLoadout | null = null

  // ─── Event bus ───────────────────────────────────────────────────────────

  on<K extends BridgeEventKey>(event: K, handler: BridgeEventHandler<K>): () => void {
    let bucket = this.handlers.get(event)
    if (!bucket) {
      bucket = new Set()
      this.handlers.set(event, bucket)
    }
    bucket.add(handler as AnyHandler)
    const captured = bucket
    return () => {
      captured.delete(handler as AnyHandler)
    }
  }

  off<K extends BridgeEventKey>(event: K, handler: BridgeEventHandler<K>): void {
    this.handlers.get(event)?.delete(handler as AnyHandler)
  }

  emit<K extends BridgeEventKey>(event: K, payload: BridgeEventMap[K]): void {
    // Cached before the bucket early return so a loadout sent while nobody listens is not lost.
    if (event === "cmd:sync-loadout") this.latestLoadout = payload as HeroLoadout
    const bucket = this.handlers.get(event)
    if (!bucket || bucket.size === 0) return
    for (const handler of bucket) handler(payload as AnyPayload)
  }

  once<K extends BridgeEventKey>(event: K, handler: BridgeEventHandler<K>): () => void {
    const unsub = this.on(event, (payload) => {
      unsub()
      handler(payload)
    })
    return unsub
  }

  clear(event?: BridgeEventKey): void {
    if (event) {
      this.handlers.delete(event)
    } else {
      this.handlers.clear()
      this.latestLoadout = null
    }
  }

  /**
   * Latest hero loadout pushed by Vue (cmd:sync-loadout). Read only by RunScene's idle cold boot,
   * whose create() runs synchronously and cannot wait for an event; a run gets its loadout on
   * cmd:start-run (feature 038). Survives scene restarts and clear(event); only clear() with no
   * argument resets it.
   */
  getLoadout(): HeroLoadout | null {
    return this.latestLoadout
  }

  // ─── Engine lifecycle ─────────────────────────────────────────────────────

  /**
   * Boots the Phaser engine exactly once. Safe to call multiple times —
   * subsequent calls are no-ops when the game is already running.
   *
   * Wires the persistent cmd:start-run and cmd:return-to-lobby listeners here
   * so they survive scene shutdown/restart cycles and are never accidentally
   * removed when RunScene tears down.
   */
  bootEngine(containerId: string): void {
    if (this.game) return

    const config: Phaser.Types.Core.GameConfig = {
      // WebGL is required for per-object filter effects (Glow). Canvas has no `filters` pipeline.
      type: Phaser.WEBGL,
      parent: containerId,
      backgroundColor: "#14100a",
      scale: {
        mode: Phaser.Scale.RESIZE,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      physics: {
        default: "arcade",
        // Feature 039: RunScene steps the world itself, on the same game time as its systems.
        // `customUpdate` stops the plugin's own per-frame step; `fixedStep: false` makes one call
        // to `world.update` one step of the time it is given.
        arcade: { debug: false, gravity: { x: 0, y: 0 }, fixedStep: false, customUpdate: true },
      },
      render: {
        pixelArt: false,
        antialias: true,
        roundPixels: false,
      },
      // Feature 039: `smoothStep: false` hands scenes the raw frame time, with no 120-frame clamp or
      // smoothing. RunScene caps it (`capFrameTime`) and steps the physics world itself.
      fps: { smoothStep: false, forceSetTimeOut: false },
      scene: [RunScene],
    }

    // Phaser 4.0.0's ESM build does not define the global `Phaser`, but several of its classes read
    // it as a bare global: `SpriteGPULayer` (`new Phaser.Structs.Map()`), `Texture.setSmoothPixelArt`,
    // and the `ImageLight` and `CombineColorMatrix` filters. Provide it before the game is created.
    // Remove this once Phaser fixes it upstream.
    const phaserGlobal = globalThis as { Phaser?: typeof Phaser }
    if (phaserGlobal.Phaser === undefined) phaserGlobal.Phaser = Phaser

    this.game = new Phaser.Game(config)

    // Eagerly stop RunScene when the user returns to the lobby so the
    // subsequent startRun() always starts from a clean STOPPED state instead
    // of a PAUSED one (which caused a black-canvas bug in a prior version).
    this.on("cmd:return-to-lobby", () => {
      console.log("PHASER: Bridge received cmd:return-to-lobby — stopping RunScene")
      this.endRun()
    })

    // Drives the SceneManager directly — must outlive RunScene instances so it
    // is never removed when a scene tears down.
    this.on("cmd:start-run", (event) => {
      this.startRun(event)
    })
  }

  /**
   * Tells the active Phaser instance to start a new run, or resume one from
   * a MidRunSnapshot. Stops any running scene first to flush the old instance
   * completely before booting the new one.
   */
  startRun(event: {
    stageId: StageId
    difficulty: Difficulty
    seed: string
    materialFactor?: number
    resumeSnapshot?: MidRunSnapshot
    equippedWeapon: EquippedWeaponInfo
    loadout: HeroLoadout
  }): void {
    if (!this.game) return
    const stage = getStageById(event.stageId)
    const data = {
      stageId: event.stageId,
      difficulty: event.difficulty,
      seed: event.seed,
      materialFactor: event.materialFactor,
      stageLengthMs: stage?.stageLengthMs,
      resumeSnapshot: event.resumeSnapshot,
      equippedWeapon: event.equippedWeapon,
      loadout: event.loadout,
    }

    console.log("PHASER: Bridge startRun", {
      stageId: data.stageId,
      difficulty: data.difficulty,
      stageLengthMs: data.stageLengthMs,
      stageFound: !!stage,
      isResume: !!data.resumeSnapshot,
    })

    // Stop the old instance first (fires SHUTDOWN → full pool/bridge cleanup
    // inside RunScene.shutdown()), then start fresh.
    // If cmd:return-to-lobby already stopped it, this is a safe no-op.
    this.stopRunScene(this.game)
    this.game.scene.start("RunScene", data)
  }

  /**
   * Stops the active RunScene. The Phaser.Game instance stays alive so the
   * next startRun() call can boot immediately without re-initialising WebGL.
   */
  endRun(): void {
    if (!this.game) return
    this.stopRunScene(this.game)
  }

  /**
   * Stops RunScene. Each animated sprite's destroy removes its own REMOVE_ANIMATION listener from
   * the game-wide animation manager, which rebuilds the listener list on every removal: quadratic
   * for thousands of sprites (feature 029, research R1). The game never removes animations, so
   * the event has no other users and dropping all its listeners first makes the teardown linear.
   */
  private stopRunScene(game: Phaser.Game): void {
    game.anims.removeAllListeners(Phaser.Animations.Events.REMOVE_ANIMATION)
    game.scene.stop("RunScene")
  }
}

export const phaserBridge = new PhaserBridge()
export type PhaserBridgeApi = PhaserBridge

// Expose the bridge on window in dev/test so Cypress custom commands can
// drive bridge events without playing the game through to completion.
if (import.meta.env.DEV || import.meta.env.MODE === "test") {
  ;(window as unknown as { __bridge__: PhaserBridge }).__bridge__ = phaserBridge
}
