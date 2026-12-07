import { defineComponent, onBeforeUnmount, onMounted, ref, watchEffect } from "vue"
import { css } from "@emotion/css"
import { useJoystick } from "@/composables/useJoystick"
import { useBridge } from "@/composables/useBridge"
import { useRunSession } from "@/composables/useRunSession"
import { colors, zIndex } from "@/styles/tokens"

const BASE_SIZE = 128
const THUMB_SIZE = 56
const MAX_RADIUS = BASE_SIZE / 2 - THUMB_SIZE / 2
const DEAD_ZONE = 8

/**
 * Floating touch-only joystick (Vampire Survivors style).
 *
 * Listens at the document level so no overlay div blocks multi-touch.
 * A second finger on the Special Skill button is entirely unaffected:
 * the document handler ignores non-joystick pointers, and there is no
 * full-screen element with touch-action:none to kill click synthesis.
 *
 * Desktop: completely inert — guards on event.pointerType === "touch".
 * Mobile:  joystick base appears centered on the first touch; subsequent
 *          touches (different pointerId) reach their own targets normally.
 */
export const JoystickOverlay = defineComponent({
  name: "JoystickOverlay",
  setup() {
    const joystick = useJoystick()
    const bridge = useBridge()
    const { inRun } = useRunSession()
    // The scene's last run:joystick-enabled value. False at mount, so the cold-boot lobby is inert.
    const enabled = ref(false)
    const thumbRef = ref<HTMLDivElement | null>(null)
    const isVisible = ref(false)
    const originX = ref(0)
    const originY = ref(0)

    let activePointerId: number | null = null

    const writeThumbTransform = (ox: number, oy: number): void => {
      const el = thumbRef.value
      if (!el) return
      el.style.transform = `translate(-50%, -50%) translate(${ox}px, ${oy}px)`
    }

    // Seed transform once thumb element mounts.
    watchEffect(() => {
      if (thumbRef.value) writeThumbTransform(0, 0)
    })

    const handleMove = (event: PointerEvent): void => {
      if (event.pointerId !== activePointerId) return
      const dx = event.clientX - originX.value
      const dy = event.clientY - originY.value
      const magnitude = Math.hypot(dx, dy)
      const clamped = Math.min(magnitude, MAX_RADIUS)
      const ratio = magnitude === 0 ? 0 : clamped / magnitude
      const ox = dx * ratio
      const oy = dy * ratio
      writeThumbTransform(ox, oy)
      const normalized = magnitude < DEAD_ZONE ? 0 : 1
      joystick.setVector((ox / MAX_RADIUS) * normalized, (oy / MAX_RADIUS) * normalized)
    }

    const handleUp = (event: PointerEvent): void => {
      if (event.pointerId !== activePointerId) return
      detachMoveListeners()
      activePointerId = null
      isVisible.value = false
      writeThumbTransform(0, 0)
      joystick.reset()
    }

    const attachMoveListeners = (): void => {
      document.addEventListener("pointermove", handleMove)
      document.addEventListener("pointerup", handleUp)
      document.addEventListener("pointercancel", handleUp)
    }

    const detachMoveListeners = (): void => {
      document.removeEventListener("pointermove", handleMove)
      document.removeEventListener("pointerup", handleUp)
      document.removeEventListener("pointercancel", handleUp)
    }

    const handleDown = (event: PointerEvent): void => {
      // Touch-only: mouse clicks on desktop are completely ignored.
      if (event.pointerType !== "touch") return
      // Only in a live, unpaused run (feature 033). A touch that started while disabled stays
      // ignored: no move listeners are attached for it.
      if (!enabled.value || !inRun.value) return
      // Only track one finger for the joystick.
      if (activePointerId !== null) return
      // Skip touches that landed on interactive HUD elements.
      const target = event.target as Element
      if (target.closest('button, [role="button"], a')) return

      activePointerId = event.pointerId
      originX.value = event.clientX
      originY.value = event.clientY
      isVisible.value = true
      writeThumbTransform(0, 0)
      attachMoveListeners()
    }

    const resetAll = (): void => {
      detachMoveListeners()
      activePointerId = null
      isVisible.value = false
      writeThumbTransform(0, 0)
      joystick.reset()
    }

    onMounted(() => {
      document.addEventListener("pointerdown", handleDown)
      bridge.on("run:input-reset", resetAll)
      bridge.on("run:joystick-enabled", (event) => {
        enabled.value = event.enabled
        if (!event.enabled) resetAll()
      })
    })

    onBeforeUnmount(() => {
      document.removeEventListener("pointerdown", handleDown)
      detachMoveListeners()
      joystick.reset()
    })

    return () =>
      isVisible.value ? (
        <div class={baseStyle} style={{ left: `${originX.value}px`, top: `${originY.value}px` }}>
          <div class={ringStyle} />
          <div ref={thumbRef} class={thumbStyle} />
        </div>
      ) : null
  },
})

const baseStyle = css({
  position: "fixed",
  transform: "translate(-50%, -50%)",
  width: `${BASE_SIZE}px`,
  height: `${BASE_SIZE}px`,
  borderRadius: "50%",
  background: "rgba(24, 18, 10, 0.55)",
  border: `0.125rem solid ${colors.borderStrong}`,
  boxShadow: "0 0 0 0.25rem rgba(242, 194, 75, 0.18), inset 0 0 1.125rem rgba(0,0,0,0.45)",
  backdropFilter: "blur(0.25rem)",
  zIndex: zIndex.joystick,
  pointerEvents: "none",
  willChange: "transform",
})

const ringStyle = css({
  position: "absolute",
  inset: "0.875rem",
  border: `0.125rem dashed ${colors.borderStrong}`,
  borderRadius: "50%",
  pointerEvents: "none",
})

const thumbStyle = css({
  position: "absolute",
  top: "50%",
  left: "50%",
  width: `${THUMB_SIZE}px`,
  height: `${THUMB_SIZE}px`,
  borderRadius: "50%",
  background: `radial-gradient(circle at 30% 30%, ${colors.gold}, #8a6322 75%)`,
  border: `0.125rem solid ${colors.stoneDark}`,
  boxShadow: "0 0.375rem 1.125rem rgba(0,0,0,0.5), inset 0 0 0.5rem rgba(255,255,255,0.2)",
  pointerEvents: "none",
  willChange: "transform",
})
