import { computed, defineComponent, nextTick, ref } from "vue"
import { css } from "@emotion/css"
import { useBridge } from "@/composables/useBridge"
import { groundLabelColor, groundLabelName } from "@/itemArt/aura"
import { TOOLTIP_OFFSET_PX } from "@/data/groundLoot.config"
import { colors, fontSize, radius, spacing, zIndex } from "@/styles/tokens"
import type { GroundDropArt } from "@/types/itemArt"

/** The label stays this far inside the game container (FR-022). */
const EDGE_MARGIN_PX = 8

/**
 * The name of a clicked ground drop, in its aura colour (feature 025, US3). Phaser decides which
 * drop is selected and where it is (`run:ground-tooltip-*`); this component only shows the label.
 * The position is written straight to the element on every `moved` (no reactive state per frame).
 */
export const GroundTooltip = defineComponent({
  name: "GroundTooltip",
  setup() {
    const bridge = useBridge()
    const labelRef = ref<HTMLDivElement | null>(null)
    const art = ref<GroundDropArt | null>(null)

    // The drop's screen position and the label's size, measured once per open (plain variables).
    let pointX = 0
    let pointY = 0
    let labelWidth = 0
    let labelHeight = 0
    let containerWidth = 0

    const place = (): void => {
      const element = labelRef.value
      if (!element) return
      let left = pointX - labelWidth / 2
      // Without a measured container (before layout) there is nothing to clamp to.
      if (containerWidth > 0) {
        const maxLeft = containerWidth - labelWidth - EDGE_MARGIN_PX
        left = Math.max(EDGE_MARGIN_PX, Math.min(left, Math.max(EDGE_MARGIN_PX, maxLeft)))
      }
      const aboveTop = pointY - TOOLTIP_OFFSET_PX - labelHeight
      element.style.transform =
        aboveTop < EDGE_MARGIN_PX
          ? `translate3d(${left}px, ${pointY + TOOLTIP_OFFSET_PX}px, 0)`
          : `translate3d(${left}px, ${pointY - TOOLTIP_OFFSET_PX}px, 0) translateY(-100%)`
    }

    const hide = (): void => {
      if (art.value !== null) art.value = null
    }

    bridge.on("run:ground-tooltip-opened", (payload) => {
      // A copy: the payload belongs to Phaser's event.
      art.value = { ...payload.art }
      pointX = payload.x
      pointY = payload.y
      void nextTick(() => {
        const element = labelRef.value
        if (!element) return
        labelWidth = element.offsetWidth
        labelHeight = element.offsetHeight
        containerWidth = element.parentElement?.clientWidth ?? 0
        place()
      })
    })
    // The payload object is reused by Phaser: read it synchronously, never keep it.
    bridge.on("run:ground-tooltip-moved", (payload) => {
      if (art.value === null) return
      pointX = payload.x
      pointY = payload.y
      place()
    })
    bridge.on("run:ground-tooltip-closed", hide)
    bridge.on("run:paused", hide)
    bridge.on("run:levelup-offer", hide)
    bridge.on("run:skill-chest-opened", hide)
    bridge.on("run:ended", hide)

    // Emotion caches the class per colour, so this is one rule per aura colour at most.
    const labelColorStyle = computed(() =>
      art.value === null ? "" : css({ color: groundLabelColor(art.value) })
    )

    const labelText = computed(() => (art.value === null ? "" : groundLabelName(art.value)))

    return () => (
      <div class={rootStyle}>
        {art.value ? (
          <div
            ref={labelRef}
            class={[labelStyle, labelColorStyle.value]}
            data-testid="ground-tooltip"
          >
            {labelText.value}
          </div>
        ) : null}
      </div>
    )
  },
})

const rootStyle = css({
  position: "absolute",
  inset: 0,
  overflow: "hidden",
  pointerEvents: "none",
  zIndex: zIndex.hud + 1,
})

const labelStyle = css({
  position: "absolute",
  left: 0,
  top: 0,
  padding: `${spacing.xs} ${spacing.sm}`,
  background: colors.bgPanel,
  border: `0.0625rem solid ${colors.borderStrong}`,
  borderRadius: radius.sm,
  fontSize: fontSize.sm,
  fontWeight: 700,
  whiteSpace: "nowrap",
  pointerEvents: "none",
  willChange: "transform",
  transform: "translateZ(0)",
})
