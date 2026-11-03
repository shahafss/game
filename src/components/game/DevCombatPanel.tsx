import { defineComponent, ref } from "vue"
import { css } from "@emotion/css"
import { useBridge } from "@/composables/useBridge"
import { ENEMY_BOLT_POOL_SIZE } from "@/data/enemyTypes.config"
import { colors, fontSize } from "@/styles/tokens"
import type { BridgeEventMap } from "@/types/events"

// Feature 016 T028 (research R13; contracts/bridge-ui.md "DEV STATS"; FR-029): the DEV combat
// numbers. PerformanceOverlay mounts it under a plain `import.meta.env.DEV &&`, so a production
// build drops it. It only listens to `run:dev-combat` (unsubscribed on unmount by useBridge).

const MS_PER_SECOND = 1_000

type DevCombat = BridgeEventMap["run:dev-combat"]

const EMPTY_COMBAT: DevCombat = {
  ttkMsByType: {},
  killsPerMinute: 0,
  damageTakenPerMinute: 0,
  boltsAlive: 0,
}

export const DevCombatPanel = defineComponent({
  name: "DevCombatPanel",
  setup() {
    const bridge = useBridge()
    const combat = ref<DevCombat>(EMPTY_COMBAT)

    bridge.on("run:dev-combat", (event) => {
      combat.value = event
    })

    return () => {
      const ttkLines = Object.entries(combat.value.ttkMsByType).map(([typeName, ttkMs]) => (
        <span key={typeName} class={lineStyle} data-testid={`dev-combat-ttk-${typeName}`}>
          {`TTK ${typeName} ${(ttkMs / MS_PER_SECOND).toFixed(1)}s`}
        </span>
      ))
      return (
        <div class={panelStyle} data-testid="dev-combat-panel">
          {ttkLines}
          <span class={lineStyle} data-testid="dev-combat-kpm">
            {`kills/min ${combat.value.killsPerMinute}`}
          </span>
          <span class={lineStyle} data-testid="dev-combat-dpm">
            {`dmg taken/min ${Math.round(combat.value.damageTakenPerMinute)}`}
          </span>
          <span class={lineStyle} data-testid="dev-combat-bolts">
            {`bolts ${combat.value.boltsAlive}/${ENEMY_BOLT_POOL_SIZE}`}
          </span>
        </div>
      )
    }
  },
})

const panelStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: "0.125rem",
  fontFamily: "ui-monospace, Menlo, monospace",
  pointerEvents: "none",
})

const lineStyle = css({
  color: colors.gold,
  fontSize: fontSize.xs,
  fontWeight: 800,
  fontVariantNumeric: "tabular-nums",
  whiteSpace: "nowrap",
})
