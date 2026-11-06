import { defineComponent } from "vue"
import { css } from "@emotion/css"
import { GameCanvas } from "@/components/game/GameCanvas"
import { GroundTooltip } from "@/components/game/GroundTooltip"
import { HudLayer } from "@/components/game/HudLayer"
import { JoystickOverlay } from "@/components/game/JoystickOverlay"

/**
 * First-playable container: Vue HUD chrome + Phaser canvas + virtual joystick.
 * PerformanceOverlay is mounted globally in App.tsx so it is visible across
 * all views — Battlefield, Character tab, Main Menu.
 */
export const Battlefield = defineComponent({
  name: "Battlefield",
  setup() {
    return () => (
      <div class={rootStyle}>
        <GameCanvas />
        <HudLayer />
        <GroundTooltip />
        <JoystickOverlay />
      </div>
    )
  },
})

const rootStyle = css({
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  overflow: "hidden",
})
