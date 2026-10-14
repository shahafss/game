import { defineComponent, onMounted, ref } from "vue"
import { css } from "@emotion/css"
import { phaserBridge } from "@/game/PhaserBridge"
import { zIndex } from "@/styles/tokens"

const PHASER_CONTAINER_ID = "phaser-container"

/**
 * Mount point for the Phaser.Game instance. Vue owns the DOM node; Phaser
 * paints inside it. The engine boots once on mount and is never destroyed —
 * subsequent runs are driven by phaserBridge.startRun() / endRun().
 */
export const GameCanvas = defineComponent({
  name: "GameCanvas",
  setup() {
    const host = ref<HTMLDivElement | null>(null)

    onMounted(() => {
      phaserBridge.bootEngine(PHASER_CONTAINER_ID)
    })

    return () => (
      <div id={PHASER_CONTAINER_ID} ref={host} class={hostStyle} data-testid="game-canvas" />
    )
  },
})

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
})
