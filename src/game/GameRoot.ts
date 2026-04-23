import * as Phaser from "phaser";
import { RunScene } from "@/game/scenes/RunScene";

export interface CreateGameOptions {
  parent: HTMLElement;
}

/**
 * Functional factory for the Phaser.Game instance. Keeps Phaser config in
 * one place so RunScene / Vue never touch the constructor directly.
 */
export const createGame = ({ parent }: CreateGameOptions): Phaser.Game => {
  const config: Phaser.Types.Core.GameConfig = {
    type: Phaser.AUTO,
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
    fps: { target: 60, forceSetTimeOut: false },
    scene: [RunScene],
  };

  return new Phaser.Game(config);
};

export const destroyGame = (game: Phaser.Game): void => {
  game.destroy(true);
};
