import * as Phaser from "phaser";
import { RunScene } from "@/game/scenes/RunScene";
import { phaserBridge } from "@/game/PhaserBridge";
import { getStageById } from "@/data/stages.config";

export interface CreateGameOptions {
  parent: HTMLElement;
}

/**
 * Module-level unsubs for bridge listeners that must outlive RunScene.
 * Lives outside the scene so they survive scene shutdown/restart cycles.
 */
let _startRunUnsub: (() => void) | null = null;
let _returnToLobbyUnsub: (() => void) | null = null;

/**
 * Functional factory for the Phaser.Game instance. Keeps Phaser config in
 * one place so RunScene / Vue never touch the constructor directly.
 *
 * The cmd:start-run listener is registered here — NOT inside RunScene —
 * so it survives scene shutdown and is never accidentally removed when the
 * old scene tears down.  It drives the scene manager directly via
 * game.scene.stop() + game.scene.start() which fully flushes the old
 * instance before booting the new one.
 */
export const createGame = ({ parent }: CreateGameOptions): Phaser.Game => {
  const config: Phaser.Types.Core.GameConfig = {
    // WebGL is required for per-object filter effects (Glow). Canvas has no `filters` pipeline.
    type: Phaser.WEBGL,
    parent,
    backgroundColor: "#14100a",
    scale: {
      mode: Phaser.Scale.RESIZE,
      autoCenter: Phaser.Scale.CENTER_BOTH,
      width: parent.clientWidth || window.innerWidth,
      height: parent.clientHeight || window.innerHeight,
    },
    physics: {
      default: "arcade",
      arcade: { debug: false, gravity: { x: 0, y: 0 } },
    },
    render: {
      pixelArt: false,
      antialias: true,
      roundPixels: false,
    },
    fps: { target: 120, forceSetTimeOut: false },
    scene: [RunScene],
  };

  const game = new Phaser.Game(config);

  // Clean up any listeners left over from a previous game instance.
  _startRunUnsub?.();
  _returnToLobbyUnsub?.();

  // Eagerly stop the RunScene the moment the user returns to the lobby.
  // This transitions the scene from PAUSED → STOPPED immediately, so that
  // the subsequent cmd:start-run always starts from a clean STOPPED state
  // instead of a PAUSED one (which caused the black-canvas bug).
  _returnToLobbyUnsub = phaserBridge.on("cmd:return-to-lobby", () => {
    console.log("PHASER: GameRoot received cmd:return-to-lobby — stopping RunScene");
    game.scene.stop("RunScene");
  });

  // This listener must outlive the RunScene instances it controls.
  // Using game.scene (SceneManager) bypasses any paused/sleeping state
  // that would prevent a same-scene restart from working correctly.
  _startRunUnsub = phaserBridge.on("cmd:start-run", (event) => {
    const stage = getStageById(event.stageId);
    const data = {
      stageId: event.stageId,
      difficulty: event.difficulty,
      waveCount: stage?.waveCount,
    };

    // Validate that stage data resolved correctly — undefined waveCount
    // causes init() to fall through to lobby-idle mode (no auto-start).
    console.log("PHASER: GameRoot cmd:start-run", {
      stageId: data.stageId,
      difficulty: data.difficulty,
      waveCount: data.waveCount,
      stageFound: !!stage,
    });

    // Stop the old instance first (fires SHUTDOWN → full pool/bridge
    // cleanup inside RunScene.shutdown()), then start fresh.
    // If cmd:return-to-lobby already stopped it, this is a safe no-op.
    game.scene.stop("RunScene");
    game.scene.start("RunScene", data);
  });

  return game;
};

export const destroyGame = (game: Phaser.Game): void => {
  _startRunUnsub?.();
  _startRunUnsub = null;
  _returnToLobbyUnsub?.();
  _returnToLobbyUnsub = null;
  game.destroy(true);
};
