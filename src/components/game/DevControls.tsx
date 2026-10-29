import { computed, defineComponent, ref } from "vue"
import type { PropType } from "vue"
import { css } from "@emotion/css"
import { useBridge } from "@/composables/useBridge"
import { ENEMY_CAP } from "@/data/crowd.config"
import { DEBUG_SPEEDS, minuteJumpTarget, nextBossJumpTarget } from "@/data/stageClock.rules"
import { colors, fontSize, radius, spacing } from "@/styles/tokens"
import type { ClockDisplay, DebugSpeed } from "@/types/stages"

// Feature 015 T032 (research R14; contracts/bridge-ui.md "Dev controls panel"; FR-047a): DEV-only
// controls to judge a 15-minute stage quickly. Mounted by HudLayer under import.meta.env.DEV. It
// holds no run state beyond the shown speed and the invulnerable flag, and sends only commands.

const MIN_TOUCH_TARGET = "2.75rem"

/**
 * Collapsed to one small `DEV` button so it does not cover play. The jump targets come from the
 * pure rules and the stage time from `run:stage-clock`.
 */
export const DevControls = defineComponent({
  name: "DevControls",
  props: {
    stageNumber: { type: Number as PropType<number>, required: true },
  },
  setup(props) {
    const bridge = useBridge()

    const expanded = ref(false)
    const stageTimeMs = ref(0)
    const display = ref<ClockDisplay>("playing")
    const paused = ref(false)
    const speed = ref<DebugSpeed>(1)
    const invulnerable = ref(false)

    bridge.on("run:started", () => {
      speed.value = 1
      invulnerable.value = false
      paused.value = false
    })
    bridge.on("run:stage-clock", (event) => {
      if (stageTimeMs.value !== event.stageTimeMs) stageTimeMs.value = event.stageTimeMs
      if (display.value !== event.display) display.value = event.display
    })
    bridge.on("run:paused", () => {
      if (!paused.value) paused.value = true
    })
    bridge.on("run:resumed", () => {
      if (paused.value) paused.value = false
    })

    const jumpsBlocked = computed(() => paused.value || display.value === "bossFight")
    const minuteTarget = computed(() => minuteJumpTarget(props.stageNumber, stageTimeMs.value))
    const bossTarget = computed(() => nextBossJumpTarget(props.stageNumber, stageTimeMs.value))
    const minuteDisabled = computed(() => jumpsBlocked.value || minuteTarget.value === null)
    const bossDisabled = computed(() => jumpsBlocked.value || bossTarget.value === null)

    const jumpTo = (target: number | null): void => {
      if (target === null || jumpsBlocked.value) return
      bridge.emit("cmd:debug-jump-to-time", { stageTimeMs: target })
    }

    const cycleSpeed = (): void => {
      const index = DEBUG_SPEEDS.indexOf(speed.value)
      speed.value = DEBUG_SPEEDS[(index + 1) % DEBUG_SPEEDS.length]
      bridge.emit("cmd:debug-set-speed", { speed: speed.value })
    }

    // The scene ignores the command only while paused, so a boss fight stays allowed (crowd stress test).
    const spawnCrowd = (): void => {
      if (paused.value) return
      bridge.emit("cmd:debug-spawn-crowd", { count: ENEMY_CAP })
    }

    const makeInvulnerable = (): void => {
      invulnerable.value = true
      bridge.emit("cmd:debug-invulnerable", {})
    }

    return () => (
      <div class={rootStyle}>
        <button
          type="button"
          class={toggleStyle}
          data-testid="dev-controls-toggle"
          onClick={() => {
            expanded.value = !expanded.value
          }}
        >
          DEV
        </button>
        {expanded.value && (
          <div class={panelStyle}>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-jump-minute"
              disabled={minuteDisabled.value}
              onClick={() => jumpTo(minuteTarget.value)}
            >
              +1:00
            </button>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-jump-boss"
              disabled={bossDisabled.value}
              onClick={() => jumpTo(bossTarget.value)}
            >
              Next boss
            </button>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-speed"
              onClick={cycleSpeed}
            >
              {`Speed ×${speed.value}`}
            </button>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-spawn-crowd"
              disabled={paused.value}
              onClick={spawnCrowd}
            >
              Spawn crowd
            </button>
            <button
              type="button"
              class={buttonStyle}
              data-testid="dev-invulnerable"
              onClick={makeInvulnerable}
            >
              {invulnerable.value ? "Invulnerable ON" : "Invulnerable"}
            </button>
          </div>
        )}
      </div>
    )
  },
})

const rootStyle = css({
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-start",
  gap: spacing.xs,
  // The root can be as wide as the HUD column and would cover the play field: only the button and
  // the panel take touches.
  pointerEvents: "none",
  transform: "translateZ(0)",
})

const toggleStyle = css({
  minWidth: MIN_TOUCH_TARGET,
  minHeight: MIN_TOUCH_TARGET,
  padding: `0 ${spacing.sm}`,
  fontSize: "0.625rem",
  fontWeight: 900,
  letterSpacing: "0.18em",
  color: colors.text,
  background: "rgba(59, 47, 34, 0.78)",
  border: `0.125rem solid ${colors.stone}`,
  borderRadius: radius.md,
  touchAction: "manipulation",
  pointerEvents: "auto",
})

const panelStyle = css({
  display: "flex",
  flexWrap: "wrap",
  gap: spacing.xs,
  padding: spacing.xs,
  background: "rgba(59, 47, 34, 0.78)",
  border: `0.125rem solid rgba(107, 94, 75, 0.38)`,
  borderRadius: radius.md,
  pointerEvents: "auto",
})

const buttonStyle = css({
  minWidth: MIN_TOUCH_TARGET,
  minHeight: MIN_TOUCH_TARGET,
  padding: `0 ${spacing.sm}`,
  fontSize: fontSize.xs,
  fontWeight: 800,
  color: colors.text,
  background: colors.stoneDark,
  border: `0.125rem solid ${colors.stone}`,
  borderRadius: radius.md,
  touchAction: "manipulation",
  "&:disabled": { opacity: 0.4 },
})
