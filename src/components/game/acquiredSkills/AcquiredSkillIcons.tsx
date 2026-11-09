import { Transition, computed, defineComponent, nextTick, onBeforeUnmount, ref, watch } from "vue"
import type { PropType } from "vue"
import { css, keyframes } from "@emotion/css"
import { colors, fontSize, radius, spacing } from "@/styles/tokens"
import { cardIconSheetClass, cardIconStyle } from "@/components/game/levelUp/cardIcon"
import { reducedMotion } from "@/components/game/levelUp/levelUpMotion"
import type { AcquiredSkill } from "@/components/game/acquiredSkills/acquiredSkills"

/** The tooltip's fade-in (research R12: at most 150 ms). */
const TOOLTIP_FADE_MS = 150

/** Feature 030 Revision 2 (FR-030, research R12b): the tooltip closes by itself after this long. */
export const TOOLTIP_AUTO_CLOSE_MS = 1000

/** Feature 030 Revision 3 (FR-030, research R12c): the tooltip's fade-out when it closes. */
export const TOOLTIP_EXIT_MS = 150

/** The gap between the bottom of the tapped icon and the bubble, in px (an inline dynamic position). */
const TOOLTIP_GAP_PX = 8

let nextInstanceId = 0

/**
 * Feature 030 Revision 1 (FR-028, FR-030, FR-031, research R12): one small square icon button per
 * acquired skill and one tooltip for the open one. Revision 2 (R12b): the tooltip floats (absolute,
 * across the row's width) so it never changes the panel's height, and it closes by itself after
 * TOOLTIP_AUTO_CLOSE_MS (the timer is cleared on every close and on unmount). Revision 3 (R12c): the
 * bubble sits under the tapped icon's own row (it may cover later rows; a tap on a covered icon lands
 * on the bubble and closes it), fades out over TOOLTIP_EXIT_MS through a Vue Transition (moving to
 * another icon swaps the content in place, with no leave), and the open icon has no selected look.
 * Outside the icons it closes on a document `click` (capture). The floating bubble no longer moves
 * anything, so there is no iOS ghost-tap risk; `click` is kept because it still delivers the tap to
 * its target (iOS also needs the overlay roots' no-op onClick for taps on non-interactive areas).
 * The document listeners exist only while a tooltip is open and are removed on close and on unmount.
 */
export const AcquiredSkillIcons = defineComponent({
  name: "AcquiredSkillIcons",
  props: {
    skills: { type: Object as PropType<ReadonlyArray<AcquiredSkill>>, required: true },
  },
  setup(props) {
    nextInstanceId += 1
    const tooltipId = `acquired-skill-tooltip-${nextInstanceId}`
    const openKey = ref<string | null>(null)

    const openSkill = computed(
      () => props.skills.find((skill) => skill.cardKey === openKey.value) ?? null
    )

    const onDocumentClick = (event: MouseEvent) => {
      const target = event.target
      // The icons' own click handlers toggle or move the tooltip
      if (target instanceof Element && target.closest("[data-acquired-icon]") !== null) return
      setOpenKey(null)
    }

    const onDocumentKeydown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpenKey(null)
    }

    let listening = false
    const addListeners = () => {
      if (listening) return
      listening = true
      document.addEventListener("click", onDocumentClick, true)
      document.addEventListener("keydown", onDocumentKeydown)
    }
    const removeListeners = () => {
      if (!listening) return
      listening = false
      document.removeEventListener("click", onDocumentClick, true)
      document.removeEventListener("keydown", onDocumentKeydown)
    }

    const bubble = ref<HTMLElement | null>(null)
    const bubbleTop = ref(0)
    const arrowLeft = ref(0)

    let closeTimer: ReturnType<typeof setTimeout> | null = null
    const clearCloseTimer = () => {
      if (closeTimer === null) return
      clearTimeout(closeTimer)
      closeTimer = null
    }

    const setOpenKey = (key: string | null) => {
      if (openKey.value === key && key === null) return
      clearCloseTimer()
      openKey.value = key
      if (key === null) {
        removeListeners()
        return
      }
      addListeners()
      closeTimer = setTimeout(() => {
        closeTimer = null
        setOpenKey(null)
      }, TOOLTIP_AUTO_CLOSE_MS)
      // Both panels scroll: bring the bubble into view once it is in the DOM (R12)
      void nextTick(() => {
        const element = bubble.value
        if (element !== null && typeof element.scrollIntoView === "function") {
          element.scrollIntoView({ block: "nearest" })
        }
      })
    }

    const onIconClick = (cardKey: string, event: MouseEvent) => {
      if (openKey.value === cardKey) {
        setOpenKey(null)
        return
      }
      // Read once on the click: the bottom of the tapped icon and its centre, in the (relative) root
      const icon = event.currentTarget
      if (icon instanceof HTMLElement) {
        bubbleTop.value = icon.offsetTop + icon.offsetHeight + TOOLTIP_GAP_PX
        arrowLeft.value = icon.offsetLeft + icon.offsetWidth / 2
      }
      setOpenKey(cardKey)
    }

    // A skill list that no longer holds the open skill closes its tooltip
    watch(
      () => props.skills,
      () => {
        if (openKey.value !== null && openSkill.value === null) setOpenKey(null)
      }
    )

    onBeforeUnmount(() => {
      clearCloseTimer()
      removeListeners()
    })

    return () => {
      const open = openSkill.value
      return (
        <div class={rootStyle} data-testid="acquired-skills">
          <div class={rowStyle}>
            {props.skills.map((skill) => {
              const isOpen = open !== null && open.cardKey === skill.cardKey
              return (
                <button
                  key={skill.cardKey}
                  type="button"
                  class={iconStyle}
                  data-testid="acquired-skill-icon"
                  data-acquired-icon=""
                  data-card-key={skill.cardKey}
                  data-level={String(skill.level)}
                  data-mega={skill.isMega ? "true" : "false"}
                  data-icon-key={skill.iconKey}
                  aria-label={`${skill.name}, ${skill.isMega ? "Mega" : `level ${skill.level}`}`}
                  aria-expanded={isOpen ? "true" : "false"}
                  aria-controls={isOpen ? tooltipId : undefined}
                  onClick={(event: MouseEvent) => onIconClick(skill.cardKey, event)}
                >
                  <span class={frameStyleOf(skill.frameColor)}>
                    <span
                      class={cardIconSheetClass}
                      style={cardIconStyle(skill.iconKey)}
                      aria-hidden="true"
                    />
                  </span>
                  <span class={badgeStyle} data-testid="acquired-skill-level">
                    {skill.isMega ? "Mega" : skill.level}
                  </span>
                </button>
              )
            })}
          </div>
          <Transition
            enterActiveClass={tooltipEnterActiveStyle}
            leaveActiveClass={tooltipLeaveActiveStyle}
            leaveToClass={tooltipLeaveToStyle}
            duration={{ enter: TOOLTIP_FADE_MS, leave: TOOLTIP_EXIT_MS }}
          >
            {open !== null && (
              <div
                ref={bubble}
                id={tooltipId}
                class={tooltipStyle}
                role="tooltip"
                data-testid="acquired-skill-tooltip"
                data-card-key={open.cardKey}
                style={bubbleTopStyle(bubbleTop.value)}
              >
                <span
                  class={arrowStyle}
                  data-testid="acquired-skill-tooltip-arrow"
                  style={arrowLeftStyle(arrowLeft.value)}
                  aria-hidden="true"
                />
                <span class={tooltipNameStyle} data-testid="acquired-skill-tooltip-name">
                  {open.name}
                </span>
                <span class={tooltipLevelStyle} data-testid="acquired-skill-tooltip-level">
                  {open.levelLabel}
                </span>
                <span class={tooltipTextStyle} data-testid="acquired-skill-tooltip-text">
                  {open.description}
                </span>
              </div>
            )}
          </Transition>
        </div>
      )
    }
  },
})

// ─── Styles ──────────────────────────────────────────────────────────────────

// Dynamic positions read on the click (Principle IV allows inline styles for these)
const bubbleTopStyle = (top: number) => ({ top: `${top}px` })
const arrowLeftStyle = (left: number) => ({ left: `${left}px` })

const tooltipFadeKeyframes = keyframes({
  from: { opacity: 0, transform: "translate3d(0, -0.25rem, 0)" },
  to: { opacity: 1, transform: "translate3d(0, 0, 0)" },
})

const rootStyle = css({
  position: "relative",
  display: "flex",
  flexDirection: "column",
  gap: spacing.sm,
  width: "100%",
})

// The row gap leaves room for the corner badges that overhang an icon
const rowStyle = css({
  display: "flex",
  flexWrap: "wrap",
  gap: "0.5rem 0.375rem",
  justifyContent: "flex-start",
})

// No selected look for the open icon (Revision 3); only the keyboard focus ring stays
const iconStyle = css({
  position: "relative",
  flexShrink: 0,
  boxSizing: "border-box",
  width: "2.75rem",
  height: "2.75rem",
  padding: 0,
  margin: 0,
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  background: "transparent",
  border: "none",
  borderRadius: radius.md,
  cursor: "pointer",
  lineHeight: 0,
  touchAction: "manipulation",
  outline: "none",
  "&:focus-visible": { outline: `0.125rem solid ${colors.gold}`, outlineOffset: "0.0625rem" },
})

const frameStyles = new Map<string, string>()

// 2.75 rem button: a 0.125 rem frame around the 2.25 rem sprite leaves a 0.125 rem margin. One class
// per frame colour (the rarity colours plus gold), so no inline style is needed for the colour.
const frameStyleOf = (frameColor: string): string => {
  const cached = frameStyles.get(frameColor)
  if (cached !== undefined) return cached
  const created = css({
    "--icon-size": "2.25rem",
    boxSizing: "border-box",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "100%",
    height: "100%",
    background: colors.inkDeep,
    border: `0.125rem solid ${frameColor}`,
    borderRadius: radius.md,
  })
  frameStyles.set(frameColor, created)
  return created
}

const badgeStyle = css({
  position: "absolute",
  right: "-0.25rem",
  bottom: "-0.375rem",
  minWidth: "0.875rem",
  padding: "0 0.25rem",
  boxSizing: "border-box",
  background: colors.inkDeep,
  color: colors.parchment,
  border: `0.0625rem solid ${colors.iron}`,
  borderRadius: radius.sm,
  fontSize: "0.6875rem",
  fontWeight: 800,
  lineHeight: 1.25,
  textAlign: "center",
  whiteSpace: "nowrap",
})

const tooltipStyle = css({
  position: "absolute",
  left: 0,
  right: 0,
  zIndex: 10,
  boxSizing: "border-box",
  display: "flex",
  flexWrap: "wrap",
  alignItems: "baseline",
  gap: "0.125rem 0.5rem",
  padding: `${spacing.sm} ${spacing.md}`,
  background: colors.ironDeep,
  border: `0.0625rem solid ${colors.accent}`,
  borderRadius: radius.md,
  color: colors.parchment,
  textAlign: "left",
})

// Enter: the fade-in keyframes (a Transition enter-active class)
const tooltipEnterActiveStyle = css({
  animation: `${tooltipFadeKeyframes} ${TOOLTIP_FADE_MS}ms ease-out`,
  ...reducedMotion,
})

// Leave: opacity plus a small upward translate3d; under reduced motion a plain short opacity fade
const tooltipLeaveActiveStyle = css({
  // A closed, fading bubble must not swallow taps on the icons it covers
  pointerEvents: "none",
  transition: `opacity ${TOOLTIP_EXIT_MS}ms ease-in, transform ${TOOLTIP_EXIT_MS}ms ease-in`,
  "@media (prefers-reduced-motion: reduce)": {
    transition: `opacity ${TOOLTIP_EXIT_MS}ms linear`,
  },
})

const tooltipLeaveToStyle = css({
  opacity: 0,
  transform: "translate3d(0, -0.25rem, 0)",
  "@media (prefers-reduced-motion: reduce)": { transform: "none" },
})

const tooltipNameStyle = css({
  fontSize: fontSize.sm,
  fontWeight: 700,
  color: colors.gold,
})

const tooltipLevelStyle = css({
  fontSize: fontSize.xs,
  fontWeight: 600,
  color: colors.accent,
})

const tooltipTextStyle = css({
  flexBasis: "100%",
  fontSize: fontSize.xs,
  lineHeight: 1.4,
})

// A small square turned 45 deg that points at the icon; its inline `left` is the icon's centre
const arrowStyle = css({
  position: "absolute",
  top: "-0.3125rem",
  width: "0.5rem",
  height: "0.5rem",
  marginLeft: "-0.25rem",
  background: colors.ironDeep,
  borderTop: `0.0625rem solid ${colors.accent}`,
  borderLeft: `0.0625rem solid ${colors.accent}`,
  transform: "rotate(45deg)",
  pointerEvents: "none",
})
