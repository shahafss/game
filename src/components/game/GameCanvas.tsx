import { defineComponent, onBeforeUnmount, onMounted, ref } from "vue";
import { css } from "@emotion/css";
import type * as Phaser from "phaser";
import { createGame, destroyGame } from "@/game/GameRoot";
import { zIndex } from "@/styles/tokens";

/**
 * Mount point for the Phaser.Game instance. Vue owns the DOM node; Phaser
 * paints inside it. No game logic lives here.
 */
export const GameCanvas = defineComponent({
  name: "GameCanvas",
  setup() {
    const host = ref<HTMLDivElement | null>(null);
    let game: Phaser.Game | null = null;

    onMounted(() => {
      if (!host.value) return;
      game = createGame({ parent: host.value });
    });

    onBeforeUnmount(() => {
      if (game) {
        destroyGame(game);
        game = null;
      }
    });

    return () => <div ref={host} class={hostStyle} />;
  },
});

const hostStyle = css({
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  zIndex: zIndex.canvas,
  overflow: "hidden",
  touchAction: "none",
  "& canvas": {
    display: "block",
    width: "100%",
    height: "100%",
  },
});
