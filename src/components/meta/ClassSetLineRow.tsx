import { defineComponent, onMounted, onUnmounted, ref, watch } from "vue"
import { css } from "@emotion/css"
import { formatClassSetLine, formatClassSetTiers } from "@/components/meta/classSetLine"
import { colors, fontSize, radius, shadow, spacing, zIndex } from "@/styles/tokens"

/**
 * The class set line under the paper doll: a button showing the set name, pieces worn and an info
 * mark. A tap toggles a small "Gear stats bonus" chart with every tier, the highest reached one
 * highlighted. A second tap, a press outside or a change of hero closes it.
 */
export const ClassSetLine = defineComponent({
  name: "ClassSetLine",
  props: {
    heroId: { type: String, required: true },
    count: { type: Number, required: true },
  },
  setup(props) {
    const rootRef = ref<HTMLElement | null>(null)
    const open = ref(false)

    const handleDocPress = (event: Event) => {
      if (!open.value) return
      if (rootRef.value?.contains(event.target as Node)) return
      open.value = false
    }

    watch(
      () => props.heroId,
      () => {
        open.value = false
      }
    )

    onMounted(() => {
      document.addEventListener("mousedown", handleDocPress)
      document.addEventListener("touchstart", handleDocPress, { passive: true })
    })

    onUnmounted(() => {
      document.removeEventListener("mousedown", handleDocPress)
      document.removeEventListener("touchstart", handleDocPress)
    })

    return () => {
      const text = formatClassSetLine(props.heroId, props.count)
      if (!text) return null

      return (
        <div class={rootStyle} ref={rootRef}>
          <button
            type="button"
            class={lineStyle}
            data-testid="class-set-line"
            aria-expanded={open.value ? "true" : "false"}
            onClick={() => {
              open.value = !open.value
            }}
          >
            {text} <span aria-hidden="true">ⓘ</span>
          </button>
          {open.value ? (
            <div class={tooltipStyle} data-testid="class-set-tooltip" role="tooltip">
              <div class={titleStyle}>Gear stats bonus</div>
              {formatClassSetTiers(props.count).map((row) => (
                <div
                  key={row.text}
                  class={row.current ? currentRowStyle : rowStyle}
                  data-testid="class-set-tier"
                  data-current={row.current ? "true" : undefined}
                >
                  {row.text}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )
    }
  },
})

const rootStyle = css({
  position: "relative",
  // As wide as the button only, centred; a tap beside the line counts as outside. The tooltip is
  // absolutely positioned, so it does not widen the root.
  width: "fit-content",
  margin: "0 auto",
})

const lineStyle = css({
  display: "block",
  minHeight: "2.75rem",
  padding: `${spacing.xs} ${spacing.md}`,
  background: "transparent",
  border: "none",
  textAlign: "center",
  fontSize: fontSize.xs,
  fontWeight: 700,
  letterSpacing: "0.04em",
  color: colors.textMuted,
  cursor: "pointer",
  touchAction: "manipulation",
})

const tooltipStyle = css({
  position: "absolute",
  top: "100%",
  left: "50%",
  transform: "translate3d(-50%, 0, 0)",
  zIndex: zIndex.hud,
  width: "max-content",
  minWidth: "11rem",
  maxWidth: "calc(100vw - 2rem)",
  padding: spacing.sm,
  background: colors.bgElevated,
  border: `1px solid ${colors.borderStrong}`,
  borderRadius: radius.md,
  boxShadow: shadow.floating,
  fontSize: fontSize.xs,
  color: colors.textMuted,
})

const titleStyle = css({
  marginBottom: spacing.xs,
  fontWeight: 700,
  color: colors.text,
})

const rowStyle = css({
  padding: `${spacing.xxs} ${spacing.xs}`,
  borderRadius: radius.sm,
})

const currentRowStyle = css(rowStyle, {
  fontWeight: 700,
  color: colors.gold,
  background: colors.accentSoft,
})
