import { defineComponent, onBeforeUnmount, onMounted, ref, watchEffect } from "vue"
import { css } from "@emotion/css"
import { useJoystick } from "@/composables/useJoystick"
import { useBridge } from "@/composables/useBridge"
import { colors, zIndex } from "@/styles/tokens"

const BASE_SIZE = 128
const THUMB_SIZE = 56
const MAX_RADIUS = BASE_SIZE / 2 - THUMB_SIZE / 2
const DEAD_ZONE = 8

/**
 * Floating virtual joystick (Vampire Survivors style).
 *
 * Renders two fixed elements:
 *  1. A full-screen transparent capture zone (z-index below HUD) that receives
 *     pointer events everywhere the HUD is not.
 *  2. A joystick visual that pops up centered on the first touch point and
 *     tracks the drag. pointer-events:none so it never blocks anything.
 *
 * HUD buttons sit at zIndex.hud (10) — above the capture zone (5) — so they
 * intercept their own touches before this component ever sees them.
 */
export const JoystickOverlay = defineComponent({
  name: "JoystickOverlay",
  setup() {
    const joystick = useJoystick()
    const bridge = useBridge()
    const captureRef = ref<HTMLDivElement | null>(null)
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

    watchEffect(() => {
      if (thumbRef.value) writeThumbTransform(0, 0)
    })

    const onPointerDown = (event: PointerEvent): void => {
      if (activePointerId !== null) return
      const capture = captureRef.value
      if (!capture) return
      capture.setPointerCapture(event.pointerId)
      activePointerId = event.pointerId
      originX.value = event.clientX
      originY.value = event.clientY
      isVisible.value = true
      writeThumbTransform(0, 0)
    }

    const onPointerMove = (event: PointerEvent): void => {
      if (event.pointerId !== activePointerId) return
      const dx = event.clientX - originX.value
      const dy = event.clientY - originY.value
      const magnitude = Math.hypot(dx, dy)
      const clamped = Math.min(magnitude, MAX_RADIUS)
      const ratio = magnitude === 0 ? 0 : clamped / magnitude
      const ox = dx * ratio
      const oy = dy * ratio
      writeThumbTransform(ox, oy)
      if (magnitude < DEAD_ZONE) {
        joystick.setVector(0, 0)
      } else {
        joystick.setVector(ox / MAX_RADIUS, oy / MAX_RADIUS)
      }
    }

    const release = (event: PointerEvent): void => {
      if (event.pointerId !== activePointerId) return
      const capture = captureRef.value
      if (capture?.hasPointerCapture(event.pointerId)) {
        capture.releasePointerCapture(event.pointerId)
      }
      activePointerId = null
      isVisible.value = false
      writeThumbTransform(0, 0)
      joystick.reset()
    }

    const resetAll = (): void => {
      activePointerId = null
      isVisible.value = false
      writeThumbTransform(0, 0)
      joystick.reset()
    }

    onMounted(() => {
      bridge.on("run:input-reset", resetAll)
    })

    onBeforeUnmount(() => {
      joystick.reset()
    })

    return () => (
      <>
        <div
          ref={captureRef}
          class={captureStyle}
          onPointerdown={onPointerDown}
          onPointermove={onPointerMove}
          onPointerup={release}
          onPointercancel={release}
        />
        {isVisible.value && (
          <div
            class={baseStyle}
            style={{ left: `${originX.value}px`, top: `${originY.value}px` }}
          >
            <div class={ringStyle} />
            <div ref={thumbRef} class={thumbStyle} />
          </div>
        )}
      </>
    )
  },
})

/** Full-screen touch target. Sits below HUD (zIndex.hud = 10) so HUD buttons intercept their own events. */
const captureStyle = css({
  position: "fixed",
  inset: 0,
  zIndex: zIndex.hud - 5,
  touchAction: "none",
  userSelect: "none",
})

/** Joystick base — centered on the touch origin via translate(-50%, -50%). */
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
