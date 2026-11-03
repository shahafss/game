import { defineComponent, onBeforeUnmount, onMounted, ref } from "vue"
import { css } from "@emotion/css"
import { useBridge } from "@/composables/useBridge"
import { useGameState } from "@/composables/useGameState"
import { DevCombatPanel } from "@/components/game/DevCombatPanel"
import type { BridgeEventMap } from "@/types/events"
import { colors, fontSize, radius, spacing, zIndex } from "@/styles/tokens"

/** Dev probe poll interval — slow enough to be cheap, fast enough to spot a leak. */
const SUBSCRIBER_POLL_MS = 1_000

// Ambient type for the non-standard performance.memory API (Chrome-only).
interface PerformanceMemory {
  usedJSHeapSize: number
  totalJSHeapSize: number
}

const getHeapMb = (): number | null => {
  const mem = (performance as unknown as { memory?: PerformanceMemory }).memory
  if (!mem) return null
  return Math.round(mem.usedJSHeapSize / 1_048_576)
}

/**
 * PerformanceOverlay — dev-only HUD that covers all views (Battlefield,
 * Character tab, Main Menu) because it is mounted once in App.tsx above both
 * the Phaser canvas and the lobby shell.
 *
 * Metrics displayed:
 *   FPS  — Phaser reported frame rate (from run:combat-stats bridge event)
 *   ENM  — Active enemy count
 *   PRJ  — Active projectile count
 *   SEP / ENL / PHY / FRM — rolling ms per frame of the crowd separation, the enemy loop,
 *          the physics step and the whole frame (run:dev-timings, DEV only)
 *   TTK / kills/min / dmg taken/min / bolts — combat numbers (run:dev-combat, DevCombatPanel, DEV only)
 *   HLD  — Enemies holding their place (blocked, FR-027a; always 0 while HOLD_ENABLED is false)
 *   SUB  — Reactive subscriber count (leak detector)
 *   DOM  — Live DOM node count (Vue UI layer health)
 *   HEAP — JS heap in MB (Chrome only; omitted on Safari/Firefox)
 *
 * Visibility:
 *   - Off in production builds.
 *   - Persistent "Stats" toggle button always visible in dev so mobile users
 *     can restore the panel after hiding it.
 *   - Backtick (`) key also toggles the panel on desktop.
 */
export const PerformanceOverlay = defineComponent({
  name: "PerformanceOverlay",
  setup() {
    const bridge = useBridge()
    const game = useGameState()
    const enabled = ref(import.meta.env.DEV)
    const visible = ref(import.meta.env.DEV)
    const fps = ref(0)
    const enemyCount = ref(0)
    const projectileCount = ref(0)
    const subCount = ref(game.getSubscriberCount())
    const domNodeCount = ref(0)
    const heapMb = ref<number | null>(null)
    const timings = ref<BridgeEventMap["run:dev-timings"] | null>(null)

    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "`") visible.value = !visible.value
    }

    let pollTimer: ReturnType<typeof setInterval> | null = null
    const unsubs: Array<() => void> = []

    onMounted(() => {
      unsubs.push(
        bridge.on("run:combat-stats", (e) => {
          fps.value = e.fps
          enemyCount.value = e.enemyCount
          projectileCount.value = e.projectileCount
        })
      )
      // Sent by the scene at most 4 times a second and only in DEV; copy the numbers out.
      if (enabled.value) {
        unsubs.push(
          bridge.on("run:dev-timings", (e) => {
            timings.value = { ...e }
          })
        )
      }
      if (enabled.value) {
        window.addEventListener("keydown", onKey)
        pollTimer = setInterval(() => {
          subCount.value = game.getSubscriberCount()
          // querySelectorAll('*') counts every live element — a climbing number
          // while in the lobby means Vue components are leaking DOM nodes.
          domNodeCount.value = document.querySelectorAll("*").length
          heapMb.value = getHeapMb()
        }, SUBSCRIBER_POLL_MS)
      }
    })

    onBeforeUnmount(() => {
      for (const unsub of unsubs) unsub()
      unsubs.length = 0
      if (enabled.value) window.removeEventListener("keydown", onKey)
      if (pollTimer !== null) {
        clearInterval(pollTimer)
        pollTimer = null
      }
    })

    return () => {
      if (!enabled.value) return null
      const fpsTone =
        fps.value >= 55 ? colors.success : fps.value >= 40 ? colors.gold : colors.danger

      return (
        <div class={wrapperStyle}>
          <button
            type="button"
            class={toggleBtnStyle}
            onClick={() => (visible.value = !visible.value)}
            aria-label={visible.value ? "Hide performance overlay" : "Show performance overlay"}
          >
            Stats
          </button>

          {visible.value && (
            <div class={overlayStyle}>
              <span class={rowStyle}>
                <span class={labelStyle}>FPS</span>
                <span class={valueStyle} style={{ color: fpsTone }}>
                  {fps.value}
                </span>
              </span>
              <span class={rowStyle}>
                <span class={labelStyle}>ENM</span>
                <span class={valueStyle}>{enemyCount.value}</span>
              </span>
              <span class={rowStyle}>
                <span class={labelStyle}>PRJ</span>
                <span class={valueStyle}>{projectileCount.value}</span>
              </span>
              <span class={rowStyle}>
                <span class={labelStyle}>SUB</span>
                <span class={valueStyle}>{subCount.value}</span>
              </span>
              <span class={rowStyle}>
                <span class={labelStyle}>DOM</span>
                <span class={valueStyle}>{domNodeCount.value}</span>
              </span>
              {timings.value !== null && (
                <>
                  <span class={rowStyle}>
                    <span class={labelStyle}>SEP</span>
                    <span class={valueStyle}>{timings.value.separationMs.toFixed(2)}</span>
                  </span>
                  <span class={rowStyle}>
                    <span class={labelStyle}>ENL</span>
                    <span class={valueStyle}>{timings.value.enemyLoopMs.toFixed(2)}</span>
                  </span>
                  <span class={rowStyle}>
                    <span class={labelStyle}>PHY</span>
                    <span class={valueStyle}>{timings.value.physicsMs.toFixed(2)}</span>
                  </span>
                  <span class={rowStyle}>
                    <span class={labelStyle}>FRM</span>
                    <span class={valueStyle}>{timings.value.frameMs.toFixed(1)}</span>
                  </span>
                  <span class={rowStyle}>
                    <span class={labelStyle}>HLD</span>
                    <span class={valueStyle}>{timings.value.holdingEnemies}</span>
                  </span>
                </>
              )}
              {import.meta.env.DEV && <DevCombatPanel />}
              {heapMb.value !== null && (
                <span class={rowStyle}>
                  <span class={labelStyle}>HEAP</span>
                  <span class={valueStyle}>{heapMb.value}M</span>
                </span>
              )}
            </div>
          )}
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

const wrapperStyle = css({
  position: "fixed",
  top: `calc(env(safe-area-inset-top, 0) + ${spacing.sm})`,
  right: spacing.sm,
  zIndex: zIndex.toast,
  display: "flex",
  flexDirection: "column",
  alignItems: "flex-end",
  gap: spacing.xs,
  pointerEvents: "none",
  // Compositor layer — prevents the overlay from triggering scene repaints.
  transform: "translateZ(0)",
})

const toggleBtnStyle = css({
  pointerEvents: "auto",
  padding: `0.125rem ${spacing.xs}`,
  background: "rgba(8, 5, 2, 0.65)",
  border: `0.0625rem solid ${colors.borderStrong}`,
  borderRadius: radius.md,
  color: colors.textDim,
  fontFamily: "ui-monospace, Menlo, monospace",
  fontSize: "0.5rem",
  fontWeight: 700,
  letterSpacing: "0.08em",
  cursor: "pointer",
  lineHeight: 1.4,
})

const overlayStyle = css({
  display: "flex",
  flexDirection: "column",
  gap: "0.125rem",
  padding: `${spacing.xs} ${spacing.sm}`,
  background: "rgba(8, 5, 2, 0.78)",
  border: `0.0625rem solid ${colors.borderStrong}`,
  borderRadius: radius.md,
  color: colors.parchment,
  fontFamily: "ui-monospace, Menlo, monospace",
  fontSize: "0.625rem",
  lineHeight: 1.1,
  pointerEvents: "none",
})

const rowStyle = css({
  display: "flex",
  alignItems: "center",
  justifyContent: "space-between",
  gap: spacing.sm,
  minWidth: "4.25rem",
})

const labelStyle = css({
  color: colors.textDim,
  letterSpacing: "0.08em",
  fontWeight: 700,
})

const valueStyle = css({
  color: colors.gold,
  fontWeight: 800,
  fontVariantNumeric: "tabular-nums",
  fontSize: fontSize.xs,
})
