import { defineComponent, onBeforeUnmount, onMounted, ref, watchEffect } from "vue"
import { css } from "@emotion/css"
import { useJoystick } from "@/composables/useJoystick"
import { useBridge } from "@/composables/useBridge"
import { colors, zIndex } from "@/styles/tokens"

const BASE_SIZE = 128
const THUMB_SIZE = 56
const MAX_RADIUS = BASE_SIZE / 2 - THUMB_SIZE / 2

/**
 * Pointer-events-based virtual joystick. Works for touch and mouse, fires
 * into useJoystick which bridges to Phaser via cmd:apply-joystick.
 */
export const JoystickOverlay = defineComponent({
  name: "JoystickOverlay",
  setup() {
    const joystick = useJoystick()
    const bridge = useBridge()
    const rootRef = ref<HTMLDivElement | null>(null)
    const thumbRef = ref<HTMLDivElement | null>(null)
    const isPressed = ref(false)

    let activePointerId: number | null = null
    let originX = 0
    let originY = 0

    const writeThumbTransform = (ox: number, oy: number): void => {
      const el = thumbRef.value
      if (!el) return
      el.style.transform = `translate(-50%, -50%) translate(${ox}px, ${oy}px)`
    }

    watchEffect(() => {
      // Seed initial transform once the thumb mounts.
      if (thumbRef.value) writeThumbTransform(0, 0)
    })

    const onPointerDown = (event: PointerEvent): void => {
      if (activePointerId !== null) return
      const host = rootRef.value
      if (!host) return
      host.setPointerCapture(event.pointerId)
      activePointerId = event.pointerId
      isPressed.value = true
      const rect = host.getBoundingClientRect()
      originX = rect.left + rect.width / 2
      originY = rect.top + rect.height / 2
      updateFromEvent(event)
    }

    const onPointerMove = (event: PointerEvent): void => {
      if (event.pointerId !== activePointerId) return
      updateFromEvent(event)
    }

    const release = (event: PointerEvent): void => {
      if (event.pointerId !== activePointerId) return
      const host = rootRef.value
      if (host?.hasPointerCapture(event.pointerId)) {
        host.releasePointerCapture(event.pointerId)
      }
      activePointerId = null
      isPressed.value = false
      writeThumbTransform(0, 0)
      joystick.reset()
    }

    const updateFromEvent = (event: PointerEvent): void => {
      const dx = event.clientX - originX
      const dy = event.clientY - originY
      const magnitude = Math.hypot(dx, dy)
      const clamped = Math.min(magnitude, MAX_RADIUS)
      const ratio = magnitude === 0 ? 0 : clamped / magnitude
      const ox = dx * ratio
      const oy = dy * ratio
      writeThumbTransform(ox, oy)
      joystick.setVector(ox / MAX_RADIUS, oy / MAX_RADIUS)
    }

    onMounted(() => {
      bridge.on("run:input-reset", () => {
        activePointerId = null
        isPressed.value = false
        writeThumbTransform(0, 0)
        joystick.reset()
      })
    })

    onBeforeUnmount(() => {
      joystick.reset()
    })

    return () => (
      <div
        ref={rootRef}
        class={baseStyle(isPressed.value)}
        onPointerdown={onPointerDown}
        onPointermove={onPointerMove}
        onPointerup={release}
        onPointercancel={release}
        onPointerleave={release}
      >
        <div class={ringStyle} />
        <div ref={thumbRef} class={thumbStyle} />
      </div>
    )
  },
})

const baseStyle = (pressed: boolean) =>
  css({
    position: "fixed",
    left: "calc(env(safe-area-inset-left, 0) + 1.5rem)",
    bottom: "calc(env(safe-area-inset-bottom, 0) + 1.5rem)",
    width: `${BASE_SIZE}px`,
    height: `${BASE_SIZE}px`,
    borderRadius: "50%",
    background: pressed ? "rgba(24, 18, 10, 0.55)" : "rgba(24, 18, 10, 0.35)",
    border: `0.125rem solid ${colors.borderStrong}`,
    boxShadow: pressed
      ? "0 0 0 0.25rem rgba(242, 194, 75, 0.18), inset 0 0 1.125rem rgba(0,0,0,0.45)"
      : "inset 0 0 1.125rem rgba(0,0,0,0.45)",
    backdropFilter: "blur(0.25rem)",
    zIndex: zIndex.joystick,
    touchAction: "none",
    userSelect: "none",
    cursor: pressed ? "grabbing" : "grab",
    transition: "background 120ms ease-out, box-shadow 120ms ease-out",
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
